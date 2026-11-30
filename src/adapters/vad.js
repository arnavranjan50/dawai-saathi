// Mobile- & Laptop-safe audio analyser + VAD.
// Critical mobile fix: unlocks a shared AudioContext SYNCHRONOUSLY inside the user's tap gesture
// BEFORE `await getUserMedia()`, so iOS Safari & Android Chrome never leave AudioContext suspended!

let sharedMicCtx = null;

export function unlockMicAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedMicCtx || sharedMicCtx.state === 'closed') {
    sharedMicCtx = new Ctx();
  }
  if (sharedMicCtx.state === 'suspended') {
    sharedMicCtx.resume().catch(() => {});
  }
  return sharedMicCtx;
}

export function detectMicProfile(override = 'auto') {
  if (override === 'laptop' || override === 'phone') return override;
  if (typeof navigator === 'undefined') return 'laptop';
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches;
  return isMobileUA || (coarse && navigator.maxTouchPoints > 1 && !/Windows NT/i.test(ua)) ? 'phone' : 'laptop';
}

export function buildMicConstraints({ profile = 'auto', deviceId = '' } = {}) {
  const mode = detectMicProfile(profile);
  const audio = {
    autoGainControl: { ideal: true },
    noiseSuppression: { ideal: mode === 'phone' },
    echoCancellation: { ideal: false },
  };
  if (deviceId) audio.deviceId = { exact: deviceId };
  return { mode, audio };
}

/**
 * Mobile-safe getUserMedia helper: tries tuned constraints first, and falls back to `{ audio: true }`
 * if a phone browser rejects specific constraint keys!
 */
export async function openSafeMicStream(micOpts = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(typeof window !== 'undefined' && !window.isSecureContext ? 'insecure-context' : 'audio-capture');
  }
  const { audio } = buildMicConstraints(micOpts);
  try {
    return await navigator.mediaDevices.getUserMedia({ audio });
  } catch (e) {
    if (/notallowed|denied|permission/i.test(String(e?.name || e))) throw e;
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export function createWhisperAudioGraph(stream, {
  profile = 'auto',
  recordPcm = false,
  onLevel,
  onSilence,
  shouldAutoStop = () => true,
  silenceMs = 1800,
} = {}) {
  const mode = detectMicProfile(profile);
  const ctx = unlockMicAudioContext();
  if (!ctx) {
    return {
      mode,
      sampleRate: () => 16000,
      chunks: () => [],
      heardSpeech: () => true,
      maxRms: () => 0.05,
      isLoudEnvironment: () => false,
      stop() {},
    };
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  const src = ctx.createMediaStreamSource(stream);

  const rawAn = ctx.createAnalyser();
  rawAn.fftSize = 1024;
  src.connect(rawAn);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = mode === 'laptop' ? 110 : 85;
  hp.Q.value = 0.7;

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2500;
  presence.Q.value = 0.85;
  presence.gain.value = mode === 'laptop' ? 5.5 : 3.5;

  const gain = ctx.createGain();
  gain.gain.value = mode === 'laptop' ? 3.0 : 2.2;

  const an = ctx.createAnalyser();
  an.fftSize = 1024;

  src.connect(hp);
  hp.connect(presence);
  presence.connect(gain);
  gain.connect(an);

  // Fallback PCM capture only for environments without MediaRecorder
  const pcmChunks = [];
  let proc = null;
  let muteOut = null;
  if (recordPcm && ctx.createScriptProcessor) {
    proc = ctx.createScriptProcessor(2048, 1, 1);
    muteOut = ctx.createGain();
    muteOut.gain.value = 0;
    proc.onaudioprocess = (e) => {
      if (!stopped) pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    gain.connect(proc);
    proc.connect(muteOut);
    muteOut.connect(ctx.destination);
  }

  const buf = new Float32Array(an.fftSize);
  const rawBuf = new Float32Array(rawAn.fftSize);
  const startedAt = performance.now();
  const rawHistory = [];
  let minFloor = Infinity;
  let heardVoice = false;
  let maxFilteredRms = 0;
  let lastVoice = startedAt;
  let raf = null;
  let stopped = false;

  const loop = () => {
    if (stopped) return;
    an.getFloatTimeDomainData(buf);
    rawAn.getFloatTimeDomainData(rawBuf);
    let sum = 0, rawSum = 0;
    for (let i = 0; i < buf.length; i++) {
      sum += buf[i] * buf[i];
      rawSum += rawBuf[i] * rawBuf[i];
    }
    const rms = Math.sqrt(sum / buf.length);
    const rawRms = Math.sqrt(rawSum / rawBuf.length);
    const now = performance.now();
    const elapsed = now - startedAt;

    if (elapsed > 80) {
      rawHistory.push(rawRms);
      if (rms > maxFilteredRms) maxFilteredRms = rms;
      if (rms < minFloor) minFloor = rms;
      else minFloor = minFloor * 0.995 + rms * 0.005;

      const baseFloor = Number.isFinite(minFloor) ? minFloor : 0.001;
      const trigger = Math.max(0.0018, Math.min(0.025, baseFloor * 1.7));
      if (rms > trigger) {
        heardVoice = true;
        lastVoice = now;
      } else if (heardVoice && elapsed > 1000 && shouldAutoStop() && now - lastVoice > silenceMs) {
        stopped = true;
        onSilence && onSilence();
        return;
      }
    }

    onLevel && onLevel(Math.min(1, Math.pow(Math.min(1, rms * 22), 0.6)));
    raf = requestAnimationFrame(loop);
  };
  loop();

  return {
    mode,
    audioCtx: () => ctx,
    sampleRate: () => ctx.sampleRate || 48000,
    chunks: () => pcmChunks,
    heardSpeech: () => heardVoice || maxFilteredRms > 0.001,
    maxRms: () => maxFilteredRms,
    isLoudEnvironment: () => {
      if (rawHistory.length < 6) return false;
      const sorted = [...rawHistory].sort((a, b) => a - b);
      const medianRaw = sorted[Math.floor(sorted.length * 0.5)];
      return medianRaw > 0.065;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      try {
        proc?.disconnect(); muteOut?.disconnect(); gain.disconnect();
        presence.disconnect(); hp.disconnect(); rawAn.disconnect(); src.disconnect();
      } catch { /* ignore */ }
    },
  };
}

export function startVAD(stream, opts = {}) {
  return createWhisperAudioGraph(stream, opts);
}
