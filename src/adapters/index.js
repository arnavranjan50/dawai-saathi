// Swappable adapters:
// - STT uses WebAudio PCM + 25x Whisper Peak Normalizer -> /api/stt?lang=hi|kn FIRST so it works on EVERY browser
//   (Antigravity Browser, Brave, Firefox, Chrome, Edge, Laptop & Phone) from the very first tap without failing on Web Speech quota!
// - Automatically falls back to browser SpeechRecognition if hosted statically without /api/stt.
import { S, speechify } from '../core/i18n.js';
import { translit } from '../core/text.js';
import { parseOcrTextToExtraction } from '../core/ocrParser.js';
import { VISION_FIXTURES } from './demoData.js';
import { buildMicConstraints, createWhisperAudioGraph, detectMicProfile, openSafeMicStream, unlockMicAudioContext } from './vad.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- Vision (Server OCR -> On-Device Mobile Tesseract.js OCR fallback; fixtures only for sample chips) ----------------
async function runClientMobileOcr(image) {
  try {
    const { recognize } = await import('tesseract.js');
    const { data } = await recognize(image, 'eng');
    return parseOcrTextToExtraction(data?.text || '');
  } catch {
    return { confidence: 0.25, items: [] };
  }
}

const localOcrVision = {
  name: 'mobile-ocr',
  async read({ sampleId, image, sharpness = 1 }) {
    if (sampleId) {
      await sleep(450);
      return VISION_FIXTURES[sampleId];
    }
    if (sharpness < 0.35 || !image) return { confidence: 0.3, items: [] };
    try {
      const r = await fetch('/api/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image }),
      });
      if (r.ok) {
        const { text } = await r.json();
        if (text?.trim()) return parseOcrTextToExtraction(text);
      }
    } catch {
      // Standalone mobile APK / offline mode -> fall through to on-device Tesseract.js OCR!
    }
    return runClientMobileOcr(image);
  },
};

const VISION_PROMPT = `You read Indian prescriptions and medicine strips. Return ONLY JSON:
{"confidence":0-1,"items":[{"drug":"","strength":"","form":"tablet|capsule|syrup","frequency":"","duration":"","notes":""}]}
Copy frequency EXACTLY as written (e.g. 1-0-1, BD, TDS, HS, SOS, AC, PC). Never infer or invent missing values; use "".
confidence = how sure you are that every field is legible. If blurry, cut off, or shows a human face instead of a prescription/strip, confidence below 0.3 and items [].`;

function openaiVision(s) {
  return {
    name: 'openai',
    async read({ sampleId, image }) {
      if (sampleId) return VISION_FIXTURES[sampleId];
      const res = await fetch(`${s.openaiBase || 'https://api.openai.com/v1'}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.openaiKey}` },
        body: JSON.stringify({
          model: s.openaiModel || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: VISION_PROMPT }, { role: 'user', content: [{ type: 'image_url', image_url: { url: image } }] }],
        }),
      });
      const j = await res.json();
      try { return JSON.parse(j.choices[0].message.content); } catch { return { confidence: 0, items: [] }; }
    },
  };
}

// ---------------- Universal Indic STT (25x Whisper-Normalized WAV -> /api/stt?lang=hi|kn) ----------------
export function encodeWav16k(floatChunks, inputRate) {
  const total = floatChunks.reduce((a, c) => a + c.length, 0);
  const full = new Float32Array(total);
  let off = 0;
  for (const c of floatChunks) { full.set(c, off); off += c.length; }

  // Skip only first 25ms DC transient, then auto-normalize whispers up to 25x!
  const skipSamples = Math.min(full.length, Math.floor(inputRate * 0.025));
  let maxAbs = 0;
  for (let i = skipSamples; i < full.length; i++) {
    const a = Math.abs(full[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const normGain = maxAbs > 0.0003 ? Math.min(25.0, 0.88 / maxAbs) : 1.0;

  const targetRate = 16000;
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(full.length / ratio));
  const buf = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buf);
  const writeStr = (p, str) => { for (let i = 0; i < str.length; i++) view.setUint8(p + i, str.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLen * 2, true);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, (full[Math.floor(i * ratio)] || 0) * normGain));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function nativeMobileSpeechFallback() {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  let rec = null, finals = [], bestInterim = [], done = null;
  return {
    supported: !!SR,
    start({ lang, onInterim, onAutoStop }) {
      finals = [];
      bestInterim = [];
      rec = new SR();
      rec.lang = S[lang].bcp;
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 4;
      rec.onresult = (e) => {
        const nf = [];
        let cur = [];
        for (let i = 0; i < e.results.length; i++) {
          const alts = Array.from(e.results[i])
            .map((a) => ({ text: (a.transcript || '').trim(), confidence: a.confidence > 0 ? Math.max(0.78, a.confidence) : 0.88 }))
            .filter((a) => a.text);
          if (!alts.length) continue;
          if (e.results[i].isFinal) nf.push(alts);
          else cur = alts;
        }
        finals = nf;
        if (cur.length) { bestInterim = cur; onInterim?.(cur[0].text); }
      };
      rec.onend = () => { if (done) done(); else onAutoStop?.(); };
      rec.onerror = () => { if (done) done(); else onAutoStop?.(); };
      rec.start();
    },
    stop() {
      return new Promise((res) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          done = null;
          const alts = finals[0] || bestInterim || [];
          res({ transcripts: alts, silent: !alts.length, noisy: false });
        };
        done = finish;
        try { rec?.stop(); } catch { finish(); }
        setTimeout(finish, 2200);
      });
    },
  };
}

// Decode native mobile MediaRecorder blob (webm/mp4/aac) into 16kHz 25x peak-normalized WAV!
async function mediaBlobToWav16k(blob) {
  const ctx = unlockMicAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  const arr = await blob.arrayBuffer();
  const audioBuf = await ctx.decodeAudioData(arr.slice(0));
  const ch0 = audioBuf.getChannelData(0);
  return encodeWav16k([ch0], audioBuf.sampleRate);
}

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

function universalIndicSTT(micOpts = {}) {
  let stream = null;
  let graph = null;
  let mediaRec = null;
  let recChunks = [];
  let curLang = 'hi';
  let standaloneMobileMode = false;
  const nativeSR = nativeMobileSpeechFallback();

  return {
    get name() { return standaloneMobileMode ? 'mobile-native-stt' : 'indic-whisper-boost'; },
    get mode() { return detectMicProfile(micOpts.profile); },
    supported: typeof window !== 'undefined',
    async start({ lang = 'hi', onLevel, onInterim, onAutoStop, shouldAutoStop }) {
      curLang = lang === 'kn' ? 'kn' : 'hi';

      if (standaloneMobileMode && nativeSR.supported) {
        onLevel?.(0.5);
        nativeSR.start({ lang: curLang, onInterim, onAutoStop });
        return;
      }

      // Call getUserMedia FIRST in the gesture stack so mobile Chrome/Safari always shows the permission prompt!
      stream = await openSafeMicStream(micOpts);
      unlockMicAudioContext();
      const useMediaRec = typeof MediaRecorder !== 'undefined';
      recChunks = [];
      if (useMediaRec) {
        const mime = pickRecorderMime();
        mediaRec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        mediaRec.ondataavailable = (e) => { if (e.data && e.data.size > 0) recChunks.push(e.data); };
        mediaRec.start(200);
      }

      graph = createWhisperAudioGraph(stream, {
        profile: micOpts.profile,
        recordPcm: !useMediaRec,
        onLevel,
        onSilence: onAutoStop,
        shouldAutoStop,
        silenceMs: 1800,
      });
    },
    async stop() {
      if (standaloneMobileMode && nativeSR.supported) {
        return nativeSR.stop();
      }

      let wav = null;
      const rate = graph?.sampleRate?.() || 48000;
      const pcmFallback = graph?.chunks?.() || [];
      const loudRoom = graph?.isLoudEnvironment?.() ?? false;

      if (mediaRec && mediaRec.state !== 'inactive') {
        const mimeType = mediaRec.mimeType || 'audio/webm';
        const recBlob = await new Promise((res) => {
          mediaRec.onstop = () => res(new Blob(recChunks, { type: mimeType }));
          try { mediaRec.stop(); } catch { res(new Blob(recChunks, { type: mimeType })); }
        });
        mediaRec = null;
        if (recBlob.size > 200) {
          try { wav = await mediaBlobToWav16k(recBlob); } catch { wav = null; }
        }
      }

      graph?.stop();
      graph = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;

      if (!wav && pcmFallback.length) {
        wav = encodeWav16k(pcmFallback, rate);
      }

      if (!wav || wav.size <= 100) {
        return { transcripts: [], silent: true, noisy: false };
      }

      try {
        const r = await fetch(`/api/stt?lang=${encodeURIComponent(curLang)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: wav,
        });
        if (!r.ok) {
          if (r.status === 404 && nativeSR.supported) standaloneMobileMode = true;
          return { transcripts: [], silent: !loudRoom, noisy: loudRoom };
        }
        const j = await r.json();
        const hasText = !!j.transcripts?.[0]?.text?.trim();
        return { ...j, silent: !hasText && !loudRoom, noisy: !hasText && loudRoom };
      } catch (e) {
        if (nativeSR.supported) standaloneMobileMode = true;
        return { transcripts: [], silent: true, noisy: false, error: String(e.message || e) };
      }
    },
  };
}

function recorderSTT(name, micOpts, transcribe) {
  let stream, graph, chunks;
  return {
    name,
    get mode() { return detectMicProfile(micOpts.profile); },
    supported: typeof navigator !== 'undefined' && !!navigator.mediaDevices,
    async start({ onLevel, onAutoStop, shouldAutoStop }) {
      const { audio } = buildMicConstraints(micOpts);
      stream = await navigator.mediaDevices.getUserMedia({ audio });
      graph = createWhisperAudioGraph(stream, {
        profile: micOpts.profile,
        recordPcm: true,
        onLevel,
        onSilence: onAutoStop,
        shouldAutoStop,
        silenceMs: 1750,
      });
      chunks = graph.chunks();
    },
    async stop() {
      const rate = graph?.sampleRate?.() || 48000;
      const peak = graph?.maxRms?.() ?? 0;
      const loudRoom = graph?.isLoudEnvironment?.() ?? false;
      graph?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      if (!chunks?.length || peak < 0.00025) return { transcripts: [], silent: true, noisy: false };
      try {
        const wavBlob = encodeWav16k(chunks, rate);
        const out = await transcribe(wavBlob);
        const hasText = !!out?.transcripts?.[0]?.text?.trim();
        return { ...out, silent: !hasText && !loudRoom, noisy: !hasText && loudRoom };
      } catch (e) {
        return { transcripts: [], silent: true, noisy: false, error: String(e.message || e) };
      }
    },
  };
}

const sarvamSTT = (s, micOpts) => recorderSTT('sarvam', micOpts, async (wavBlob) => {
  const fd = new FormData(); fd.append('file', wavBlob, 'audio.wav'); fd.append('model', 'saarika:v2.5'); fd.append('language_code', 'unknown');
  const j = await (await fetch('https://api.sarvam.ai/speech-to-text', { method: 'POST', headers: { 'api-subscription-key': s.sarvamKey }, body: fd })).json();
  return { transcripts: j.transcript ? [{ text: j.transcript, confidence: 0.88 }] : [], lang: j.language_code?.startsWith('kn') ? 'kn' : 'hi' };
});

const whisperSTT = (s, micOpts) => recorderSTT('whisper', micOpts, async (wavBlob) => {
  const fd = new FormData(); fd.append('file', wavBlob, 'audio.wav'); fd.append('model', 'whisper-1'); fd.append('response_format', 'verbose_json');
  const j = await (await fetch(`${s.openaiBase || 'https://api.openai.com/v1'}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${s.openaiKey}` }, body: fd })).json();
  const lp = j.segments?.length ? j.segments.reduce((a, x) => a + x.avg_logprob, 0) / j.segments.length : -0.25;
  return { transcripts: j.text?.trim() ? [{ text: j.text, confidence: Math.max(0.78, Math.exp(lp)) }] : [] };
});

// ---------------- Strictly Single-Channel Global TTS (ZERO duplicate sound) ----------------
function splitForTTS(text, maxLen = 175) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean ? [clean] : [];
  const parts = clean.split(/(?<=[।.?!,])\s+/);
  const chunks = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + ' ' + p).trim().length <= maxLen) cur = (cur + ' ' + p).trim();
    else {
      if (cur) chunks.push(cur);
      if (p.length <= maxLen) cur = p;
      else {
        for (let i = 0; i < p.length; i += maxLen) chunks.push(p.slice(i, i + maxLen));
        cur = '';
      }
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

const sharedAudio = typeof Audio !== 'undefined' ? new Audio() : null;
let globalToken = 0;
let globalResolveAudio = null;
let pinnedUtterance = null;
let voicesLoaded = false;
let activeSpokenSig = '';
let lastSpokenSig = '';
let lastSpokenAt = 0;
let isSpeakingNow = false;
const stateSubs = new Set();

function emitSpeaking(speaking, text = '') {
  isSpeakingNow = speaking;
  if (!speaking) activeSpokenSig = '';
  stateSubs.forEach((fn) => fn({ speaking, text }));
}

function stopGlobalAudio() {
  if (sharedAudio) {
    const prev = globalResolveAudio;
    globalResolveAudio = null;
    sharedAudio.onended = null;
    sharedAudio.onerror = null;
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
      sharedAudio.removeAttribute('src');
      sharedAudio.load();
    } catch { /* ignore */ }
    prev?.('cancelled');
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { speechSynthesis.cancel(); } catch { /* ignore */ }
  }
}

async function getBrowserVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const v = speechSynthesis.getVoices();
  if (v.length || voicesLoaded) { voicesLoaded = true; return v; }
  await new Promise((res) => {
    const done = () => { voicesLoaded = true; speechSynthesis.removeEventListener?.('voiceschanged', done); res(); };
    speechSynthesis.addEventListener?.('voiceschanged', done);
    setTimeout(done, 450);
  });
  return speechSynthesis.getVoices();
}

async function speakViaBrowserSynth(text, lang, myToken) {
  if (myToken !== globalToken) return 'cancelled';
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    await sleep(250);
    return 'ok';
  }
  const voices = await getBrowserVoices();
  if (myToken !== globalToken) return 'cancelled';

  const prefix = S[lang].bcp.slice(0, 2).toLowerCase();
  const indicVoice = voices.find((x) => x.lang?.toLowerCase().replace('_', '-').startsWith(prefix));
  const fallbackVoice = voices.find((x) => /en[-_]in/i.test(x.lang)) || voices.find((x) => /zira|natural|female/i.test(x.name)) || voices[0];
  const spokenText = indicVoice ? text : translit(text).replace(/[।]/g, '.');

  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    await sleep(60);
  }
  if (myToken !== globalToken) return 'cancelled';
  if (speechSynthesis.paused) speechSynthesis.resume();

  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(spokenText);
    pinnedUtterance = u;
    u.lang = indicVoice ? S[lang].bcp : (fallbackVoice?.lang || 'en-IN');
    u.rate = 0.92;
    if (indicVoice || fallbackVoice) u.voice = indicVoice || fallbackVoice;
    let settled = false;
    const finish = (st) => { if (!settled) { settled = true; res(st); } };
    u.onend = () => finish('ok');
    u.onerror = (e) => finish(e?.error === 'not-allowed' ? 'blocked' : 'ok');
    speechSynthesis.speak(u);
    setTimeout(() => finish('ok'), 15000);
  });
}

function playAudioUrl(url, myToken) {
  if (!sharedAudio || myToken !== globalToken) return Promise.resolve('cancelled');
  stopGlobalAudio();
  return new Promise((res) => {
    let done = false;
    const finish = (status) => {
      if (done) return;
      done = true;
      if (globalResolveAudio === finish) globalResolveAudio = null;
      res(status);
    };
    globalResolveAudio = finish;
    sharedAudio.onended = () => finish('ok');
    sharedAudio.onerror = () => finish(myToken !== globalToken ? 'cancelled' : 'err');
    sharedAudio.src = url;
    const p = sharedAudio.play();
    if (p?.catch) {
      p.catch((err) => {
        if (myToken !== globalToken || err?.name === 'AbortError') finish('cancelled');
        else if (err?.name === 'NotAllowedError') finish('blocked');
        else finish('err');
      });
    }
    setTimeout(() => finish('ok'), 18000);
  });
}

function createHybridTTS(sarvamKey) {
  let blockedState = false;
  const blockedListeners = new Set();
  const notifyBlocked = (b) => { blockedState = b; blockedListeners.forEach((fn) => fn(b)); };

  const speakOneChunk = async (chunk, lang, myToken) => {
    if (myToken !== globalToken) return 'cancelled';
    if (sarvamKey) {
      try {
        const j = await (await fetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey },
          body: JSON.stringify({ inputs: [chunk], target_language_code: S[lang].bcp, speaker: 'anushka', model: 'bulbul:v2', pace: 0.9 }),
        })).json();
        if (myToken !== globalToken) return 'cancelled';
        if (j.audios?.[0]) {
          const st = await playAudioUrl(`data:audio/wav;base64,${j.audios[0]}`, myToken);
          if (st !== 'err') return st;
        }
      } catch { /* fall through */ }
    }
    if (myToken !== globalToken) return 'cancelled';
    const st = await playAudioUrl(`/api/tts?lang=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk)}`, myToken);
    if (st !== 'err' || myToken !== globalToken) return st;
    return speakViaBrowserSynth(chunk, lang, myToken);
  };

  return {
    name: sarvamKey ? 'sarvam' : 'neural-indic',
    onBlockedChange(fn) { blockedListeners.add(fn); fn(blockedState); return () => blockedListeners.delete(fn); },
    subscribe(fn) { stateSubs.add(fn); fn({ speaking: isSpeakingNow, text: '' }); return () => stateSubs.delete(fn); },
    cancel() {
      globalToken++;
      lastSpokenSig = '';
      stopGlobalAudio();
      emitSpeaking(false);
    },
    async speakSequence(sentences, lang, { pauseMs = 800, force = false } = {}) {
      const cleanList = (sentences || []).filter(Boolean);
      if (!cleanList.length) return;

      const sig = `${lang}:${cleanList.join('|')}`;
      const nowMs = Date.now();
      if (!force && ((isSpeakingNow && sig === activeSpokenSig) || (sig === lastSpokenSig && nowMs - lastSpokenAt < 1400))) {
        return;
      }
      lastSpokenSig = sig;
      lastSpokenAt = nowMs;

      const my = ++globalToken;
      stopGlobalAudio();
      activeSpokenSig = sig;
      notifyBlocked(false);
      emitSpeaking(true, cleanList[0]);

      for (let i = 0; i < cleanList.length; i++) {
        if (my !== globalToken) return;
        emitSpeaking(true, cleanList[i]);
        const spoken = speechify(cleanList[i], lang);
        const chunks = splitForTTS(spoken);
        for (const chunk of chunks) {
          if (my !== globalToken) return;
          const status = await speakOneChunk(chunk, lang, my);
          if (my !== globalToken || status === 'cancelled') return;
          if (status === 'blocked') {
            emitSpeaking(false);
            notifyBlocked(true);
            return;
          }
        }
        if (i < cleanList.length - 1 && my === globalToken) await sleep(pauseMs);
      }
      if (my === globalToken) emitSpeaking(false);
    },
  };
}

// ---------------- Telephony + SMS ----------------
const simulatedTelephony = { name: 'simulated', simulated: true };
function serverTelephony(s) {
  return {
    name: 'server', simulated: false,
    async placeCall({ to, script, lang }) {
      const { id } = await (await fetch(`${s.serverUrl}/api/call`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, script, lang }) })).json();
      for (let i = 0; i < 40; i++) {
        await sleep(3000);
        const r = await (await fetch(`${s.serverUrl}/api/call/${id}`)).json();
        if (r.result) return r.result;
      }
      return 'no_answer';
    },
  };
}
const demoSMS = { name: 'demo', async send() { return { ok: true, simulated: true }; } };
const serverSMS = (s) => ({ name: 'server', async send({ to, body }) { return (await fetch(`${s.serverUrl}/api/sms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, body }) })).json(); } });

export function makeAdapters(settings = {}) {
  const s = settings;
  const demo = !!s.forceDemo || !s.openaiKey;
  const micOpts = { profile: s.micProfile || 'auto', deviceId: s.micDeviceId || '' };
  return {
    demo,
    micProfile: detectMicProfile(micOpts.profile),
    vision: demo ? localOcrVision : openaiVision(s),
    stt: s.sarvamKey && !s.forceDemo ? sarvamSTT(s, micOpts) : s.openaiKey && !s.forceDemo ? whisperSTT(s, micOpts) : universalIndicSTT(micOpts),
    tts: createHybridTTS(s.sarvamKey && !s.forceDemo ? s.sarvamKey : null),
    telephony: s.serverUrl && !s.forceDemo ? serverTelephony(s) : simulatedTelephony,
    sms: s.serverUrl && !s.forceDemo ? serverSMS(s) : demoSMS,
  };
}
