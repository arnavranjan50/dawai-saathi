import React, { useEffect, useRef, useState } from 'react';
import { unlockMicAudioContext } from '../adapters/vad.js';

// Mobile-first Tap-to-Speak button with direct synchronous getUserMedia permission trigger!
export default function PTT({ ad, lang, T, onResult, demoChips = [] }) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'starting' | 'listening' | 'processing'
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [hint, setHint] = useState('');
  const [permState, setPermState] = useState('unknown'); // 'unknown' | 'prompt' | 'granted' | 'denied'

  const active = useRef(false);
  const maxTimer = useRef(null);

  useEffect(() => {
    if (!navigator.permissions?.query) return undefined;
    let permObj = null;
    const sync = () => permObj && setPermState(permObj.state);
    navigator.permissions.query({ name: 'microphone' })
      .then((p) => {
        permObj = p;
        setPermState(p.state);
        p.onchange = sync;
      })
      .catch(() => {});
    return () => { if (permObj) permObj.onchange = null; };
  }, []);

  // Direct, zero-overhead synchronous permission popup trigger for mobile Chrome & Safari
  const requestMicPermissionNow = async () => {
    setHint('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setHint(
        lang === 'kn'
          ? '🔒 ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮೈಕ್ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು Chrome ಅಥವಾ Safari ನಲ್ಲಿ HTTPS ಲಿಂಕ್ ತೆರೆಯಿರಿ.'
          : '🔒 इस ब्राउज़र में माइक उपलब्ध नहीं है। कृपया फ़ोन के Chrome या Safari में HTTPS लिंक खोलें।',
      );
      return;
    }
    try {
      // Call getUserMedia({ audio: true }) IMMEDIATELY inside the user's tap gesture!
      const testStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      testStream.getTracks().forEach((t) => t.stop());
      unlockMicAudioContext();
      setPermState('granted');
      setHint(
        lang === 'kn'
          ? '✅ ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ದೊರೆತಿದೆ! ಈಗ ಕೆಳಗಿನ ಮೈಕ್ ಬಟನ್ ಒತ್ತಿ ಮಾತನಾಡಿ.'
          : '✅ माइक चालू हो गया! अब नीचे माइक बटन दबाकर बोलिए।',
      );
    } catch (err) {
      setPermState('denied');
      const msg = String(err?.name || err?.message || err);
      if (/notallowed|denied|permission/i.test(msg)) {
        setHint(
          lang === 'kn'
            ? '⚠️ ಬ್ರೌಸರ್ ಮೈಕ್ ನಿರ್ಬಂಧಿಸಿದೆ: ಮೇಲಿನ ವಿಳಾಸ ಪಟ್ಟಿಯ 🔒 ಐಕಾನ್ ಒತ್ತಿ → Permissions → Microphone → Allow ಮಾಡಿ.'
            : '⚠️ ब्राउज़र में माइक ब्लॉक है: ऊपर पते (URL) के पास 🔒 आइकन दबाएँ → Permissions → Microphone को Allow करें।',
        );
      } else {
        setHint(`⚠️ Mic error: ${msg}`);
      }
    }
  };

  const finishRecording = async () => {
    if (!active.current) return;
    active.current = false;
    clearTimeout(maxTimer.current);
    setPhase('processing');
    setLevel(0);

    const r = await ad.stt.stop();
    setPhase('idle');
    setLive('');

    if (r?.error) {
      if (/insecure/i.test(r.error)) {
        setHint('🔒 फ़ोन पर माइक के लिए कृपया HTTPS (trycloudflare.com) वाला लिंक खोलें।');
        return;
      }
      if (/not-allowed|notallowed|denied|permission|audio-capture/i.test(r.error)) {
        setPermState('denied');
        setHint(
          lang === 'kn'
            ? '⚠️ ಮೇಲಿನ 🔒 ಐಕಾನ್ ಒತ್ತಿ → Permissions → Microphone → Allow ಮಾಡಿ.'
            : '⚠️ ऊपर URL के पास 🔒 आइकन दबाएँ → Permissions → Microphone चालू (Allow) करें।',
        );
        return;
      }
    }

    const spoken = r?.transcripts?.[0]?.text?.trim() || '';
    if (spoken) {
      setHint('');
      setLastHeard(spoken);
      onResult({ ...r, fromLiveMic: true });
      return;
    }

    if (r?.noisy) {
      setHint('');
      onResult({ ...r, fromLiveMic: true });
      return;
    }

    setHint(
      lang === 'kn'
        ? '🎤 ಧ್ವನಿ ಕೇಳಿಸಲಿಲ್ಲ — ಬಟನ್ ಕೆಂಪಾದಾಗ ಮಾತನಾಡಿ, ಮುಗಿದ ನಂತರ ಮತ್ತೆ ಒತ್ತಿ.'
        : '🎤 आवाज़ नहीं आई — बटन लाल होने पर बोलिए, और बोलने के बाद लाल बटन दबाएँ।',
    );
  };

  const finishRef = useRef(finishRecording);
  finishRef.current = finishRecording;

  useEffect(() => () => {
    clearTimeout(maxTimer.current);
    if (active.current) {
      active.current = false;
      ad.stt.stop();
    }
  }, [ad]);

  const onTapSpeak = async () => {
    if (phase === 'processing' || phase === 'starting') return;

    if (typeof window !== 'undefined' && !window.isSecureContext && location.hostname !== 'localhost') {
      setHint('🔒 फ़ोन ब्राउज़र HTTP पर माइक ब्लॉक करता है। कृपया HTTPS QR लिंक खोलें!');
      return;
    }

    if (active.current) {
      navigator.vibrate?.(18);
      await finishRecording();
      return;
    }

    active.current = true;
    setHint('');
    setLive('');
    setPhase('starting');

    try {
      // IMPORTANT FOR MOBILE: ad.stt.start calls navigator.mediaDevices.getUserMedia FIRST before anything else!
      await ad.stt.start({
        lang,
        onLevel: setLevel,
        onInterim: setLive,
        shouldAutoStop: () => true,
        onAutoStop: () => finishRef.current(),
      });
      ad.tts.cancel();
      unlockMicAudioContext();
      setPermState('granted');
      navigator.vibrate?.(25);
      if (active.current) {
        setPhase('listening');
        maxTimer.current = setTimeout(() => finishRef.current(), 14000);
      }
    } catch (err) {
      active.current = false;
      setPhase('idle');
      const msg = String(err?.name || err?.message || err);
      if (/notallowed|denied|permission/i.test(msg)) {
        setPermState('denied');
        setHint(
          lang === 'kn'
            ? '⚠️ ಮೈಕ್ ಅನುಮತಿ ಬೇಕು: ಮೇಲಿನ 🔒 ಐಕಾನ್ ಒತ್ತಿ → Permissions → Microphone → Allow ಮಾಡಿ.'
            : '⚠️ माइक अनुमति चाहिए: ऊपर URL के पास 🔒 आइकन दबाएँ → Permissions → Microphone को Allow करें।',
        );
      } else {
        setHint(`⚠️ Mic error: ${msg}`);
      }
    }
  };

  const label =
    phase === 'starting'
      ? (lang === 'kn' ? 'ಮೈಕ್ ಪ್ರಾರಂಭವಾಗುತ್ತಿದೆ…' : 'माइक चालू हो रहा है…')
      : phase === 'processing'
        ? (lang === 'kn' ? 'ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇನೆ…' : 'समझ रहा हूँ…')
        : phase === 'listening'
          ? (lang === 'kn' ? '🔴 ಈಗ ಮಾತನಾಡಿ… (ಮುಗಿದ ಮೇಲೆ ಒತ್ತಿ)' : '🔴 अब बोलिए… (बोलकर यहाँ दबाएँ)')
          : (lang === 'kn' ? 'ಮಾತನಾಡಲು ಇಲ್ಲಿ ಒತ್ತಿ' : 'बोलने के लिए यहाँ दबाएँ');

  return (
    <div className="ptt-wrap col">
      {permState !== 'granted' && phase === 'idle' && (
        <button
          type="button"
          className="unlock-audio"
          style={{ minHeight: 62, fontSize: 18, borderRadius: 18 }}
          onClick={requestMicPermissionNow}
        >
          🎙️ {lang === 'kn' ? 'ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನೀಡಿ (Allow Mic)' : 'यहाँ दबाकर फ़ोन माइक चालू करें (Allow Mic)'}
        </button>
      )}

      <button
        type="button"
        className={'ptt' + (phase === 'listening' ? ' on' : phase === 'processing' || phase === 'starting' ? ' busy' : '')}
        disabled={phase === 'processing' || phase === 'starting'}
        onClick={onTapSpeak}
      >
        <span className="ptt-mic-ring">
          {phase === 'processing' || phase === 'starting' ? '⏳' : phase === 'listening' ? '⏹️' : '🎤'}
        </span>
        <span className="ptt-text">{label}</span>
      </button>

      {phase === 'listening' && (
        <div className="eq-bar-row" aria-hidden="true">
          {[0.55, 0.9, 1.25, 1.0, 0.7, 1.15, 0.8].map((mult, idx) => (
            <span
              key={idx}
              className="eq-bar"
              style={{ height: `${Math.max(8, Math.min(42, level * 42 * mult + 6))}px` }}
            />
          ))}
        </div>
      )}

      {live && <div className="live-transcript">🎙️ “{live}…”</div>}
      {!live && lastHeard && phase === 'idle' && (
        <div className="heard-pill">
          🗣️ {lang === 'kn' ? 'ನೀವು ಹೇಳಿದ್ದು' : 'आपने कहा'}: <b>“{lastHeard}”</b>
        </div>
      )}
      {hint && <div className="say warn-say">{hint}</div>}
      {demoChips.length > 0 && (
        <div className="demo-box">
          <div className="demo-title">✨ {T.ui.canned}</div>
          <div className="chips">
            {demoChips.map((c) => (
              <button
                type="button"
                key={c.label}
                className="chip"
                onClick={() => {
                  ad.tts.cancel();
                  setHint('');
                  setLastHeard(c.stt.transcripts?.[0]?.text || '');
                  onResult(c.stt);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
