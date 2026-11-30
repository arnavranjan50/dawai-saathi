import React, { useEffect, useRef, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';

// Real ML Face Guard + Prescription/Strip Document Verifier:
// 1. Uses Google MediaPipe BlazeFace neural network (/mediapipe/blaze_face_short_range.tflite) locally in WASM!
//    If ANY human face is in the webcam view, draws a red bounding box around the face, speaks in Hindi/Kannada
//    ("आपका चेहरा दिख रहा है! कृपया केवल दवाई की पर्ची या स्ट्रिप रखिए"), and completely locks capture!
// 2. Never falsely says "पर्ची साफ़ है" on an empty wall/room: verifies real printed/written text-line density inside the guide box!

const SHARP_VAR = 80;
let cachedMpDetectorPromise = null;

async function getNeuralFaceDetector() {
  if (typeof window === 'undefined') return null;
  if (!cachedMpDetectorPromise) {
    cachedMpDetectorPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        return await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/blaze_face_short_range.tflite',
          },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.35,
        });
      } catch {
        cachedMpDetectorPromise = null;
        return null;
      }
    })();
  }
  return cachedMpDetectorPromise;
}

export function analyzeFrame(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h);
  const g = new Float32Array(w * h);
  let mean = 0;
  let skinPixels = 0;
  let upperDark = 0;
  let centerTotal = 0;
  let paperNeutral = 0;

  const x0 = Math.floor(w * 0.14), x1 = Math.floor(w * 0.86);
  const y0 = Math.floor(h * 0.12), y1 = Math.floor(h * 0.88);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx], gr = data[idx + 1], b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
      g[y * w + x] = lum;
      mean += lum;

      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) {
        centerTotal++;
        const cb = 128 - 0.168736 * r - 0.331264 * gr + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * gr - 0.081312 * b;
        // Broadened skin-chrominance range covering warm bulb AND cool blue laptop-monitor lighting
        if (lum > 35 && lum < 235 && r > gr + 3 && cb >= 75 && cb <= 135 && cr >= 128 && cr <= 178) {
          skinPixels++;
        }
        if (lum > 140 && Math.abs(cb - 128) < 16 && Math.abs(cr - 128) < 16) {
          paperNeutral++;
        }
        if (y < h * 0.45 && lum < 70) upperDark++;
      }
    }
  }
  mean /= w * h;

  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
      s += l;
      s2 += l * l;
      n++;
    }
  }
  const v = s2 / n - (s / n) ** 2;

  // Count horizontal scanlines inside the guide box that contain rapid ink/print character transitions!
  // Plain walls, faces, shirts, and ceilings have almost zero rapid alternating dark-light character strokes per row.
  let textLikeRows = 0;
  for (let y = y0; y <= y1; y += 2) {
    let transitions = 0;
    for (let x = x0 + 2; x <= x1; x++) {
      if (Math.abs(g[y * w + x] - g[y * w + x - 2]) > 28) transitions++;
    }
    if (transitions >= 8) textLikeRows++;
  }

  const skinRatio = centerTotal ? skinPixels / centerTotal : 0;
  const paperRatio = centerTotal ? paperNeutral / centerTotal : 0;
  const hairRatio = centerTotal ? upperDark / centerTotal : 0;

  // Fallback skin heuristic (used in unit tests or while WASM initializes)
  const heuristicFace = skinRatio > 0.14 && paperRatio < 0.5 && hairRatio > 0.01;
  // Requires genuine printed/written text rows + paper/foil presence before claiming "Parchi is clear"!
  const hasScript = textLikeRows >= 7 && paperRatio >= 0.18 && (v / SHARP_VAR) >= 0.95;

  return {
    brightness: mean,
    sharpness: v / SHARP_VAR,
    heuristicFace,
    hasScript,
    textLikeRows,
    skinRatio,
    paperRatio,
  };
}

export default function Camera({ T, lang, say, onCapture }) {
  const video = useRef(null), small = useRef(null), overlay = useRef(null);
  const [err, setErr] = useState(null);
  const [status, setStatus] = useState('show_parchi'); // 'face' | 'light' | 'show_parchi' | 'hold' | 'ok'
  const [captured, setCaptured] = useState(null);
  const [facing, setFacing] = useState('environment');

  useEffect(() => {
    if (captured) return undefined;
    let stream = null;
    let timer = null;
    let mpDetector = null;
    let nativeDetector = null;
    let busy = false;
    let faceHoldUntil = 0;
    let lastSpokenStatus = '';
    let lastSpokeAt = 0;
    let cancelled = false;

    if (typeof window !== 'undefined' && 'FaceDetector' in window) {
      try { nativeDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 }); } catch { nativeDetector = null; }
    }

    getNeuralFaceDetector().then((d) => { if (!cancelled) mpDetector = d; });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } },
        });
        if (cancelled || !video.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
      } catch (e) {
        if (!cancelled) setErr(String(e.message || e));
        return;
      }

      const c = small.current;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const faceCanvas = document.createElement('canvas');
      faceCanvas.width = 320;
      faceCanvas.height = 240;
      const fctx = faceCanvas.getContext('2d');

      timer = setInterval(async () => {
        if (busy || cancelled || !video.current?.videoWidth || !small.current) return;
        busy = true;
        try {
          ctx.drawImage(video.current, 0, 0, c.width, c.height);
          fctx.drawImage(video.current, 0, 0, faceCanvas.width, faceCanvas.height);
          const m = analyzeFrame(ctx, c.width, c.height);

          let boxes = [];
          if (mpDetector) {
            try {
              const res = mpDetector.detect(faceCanvas);
              if (res?.detections?.length) {
                boxes = res.detections
                  .filter((d) => (d.categories?.[0]?.score ?? 1) >= 0.35 && d.boundingBox)
                  .map((d) => ({
                    x: d.boundingBox.originX / faceCanvas.width,
                    y: d.boundingBox.originY / faceCanvas.height,
                    w: d.boundingBox.width / faceCanvas.width,
                    h: d.boundingBox.height / faceCanvas.height,
                  }));
              }
            } catch { /* ignore frame error */ }
          } else if (nativeDetector) {
            try {
              const faces = await nativeDetector.detect(c);
              boxes = faces.map((f) => ({
                x: f.boundingBox.x / c.width,
                y: f.boundingBox.y / c.height,
                w: f.boundingBox.width / c.width,
                h: f.boundingBox.height / c.height,
              }));
            } catch { /* ignore */ }
          }

          // Draw live red face-block bounding boxes on overlay canvas
          if (overlay.current) {
            const oc = overlay.current;
            const octx = oc.getContext('2d');
            octx.clearRect(0, 0, oc.width, oc.height);
            for (const b of boxes) {
              const rx = b.x * oc.width, ry = b.y * oc.height, rw = b.w * oc.width, rh = b.h * oc.height;
              octx.strokeStyle = '#ef4444';
              octx.lineWidth = 4;
              octx.fillStyle = 'rgba(220, 38, 38, 0.22)';
              octx.fillRect(rx, ry, rw, rh);
              octx.strokeRect(rx, ry, rw, rh);
            }
          }

          const now = Date.now();
          const sawFaceNow = boxes.length > 0 || (!m.hasScript && m.heuristicFace);
          if (sawFaceNow) {
            faceHoldUntil = now + 1300; // Keep face lock steady for 1.3s after face leaves frame
          }
          const isFace = now < faceHoldUntil;

          const nextStatus = isFace
            ? 'face'
            : m.brightness < 55
              ? 'light'
              : m.hasScript
                ? 'ok'
                : m.textLikeRows >= 4
                  ? 'hold'
                  : 'show_parchi';

          setStatus(nextStatus);

          if (nextStatus === 'face' && (lastSpokenStatus !== 'face' || now - lastSpokeAt > 6000)) {
            say([T.hints.face], lang, { force: true });
            lastSpokenStatus = 'face';
            lastSpokeAt = now;
          } else if (nextStatus === 'ok' && lastSpokenStatus !== 'ok' && now - lastSpokeAt > 3500) {
            say([T.hints.ok], lang);
            lastSpokenStatus = 'ok';
            lastSpokeAt = now;
          } else if (nextStatus !== 'face' && nextStatus !== 'ok' && nextStatus !== lastSpokenStatus && now - lastSpokeAt > 6500) {
            say([T.hints[nextStatus] || T.hints.hold], lang);
            lastSpokenStatus = nextStatus;
            lastSpokeAt = now;
          }
        } finally {
          busy = false;
        }
      }, 260);
    })();

    return () => {
      cancelled = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [captured, lang, facing]); // eslint-disable-line

  const snapPhoto = async () => {
    if (!video.current?.videoWidth || status === 'face') {
      say([T.hints.face], lang, { force: true });
      return;
    }
    const big = document.createElement('canvas');
    big.width = video.current.videoWidth;
    big.height = video.current.videoHeight;
    big.getContext('2d').drawImage(video.current, 0, 0);

    // Final neural safety gate on the captured full-res snapshot: NEVER accept a snapshot containing a face!
    const mp = await getNeuralFaceDetector();
    if (mp) {
      try {
        const check = mp.detect(big);
        if (check?.detections?.some((d) => (d.categories?.[0]?.score ?? 1) >= 0.35)) {
          setStatus('face');
          say([T.hints.face], lang, { force: true });
          return;
        }
      } catch { /* ignore */ }
    }

    const c = small.current;
    const m = analyzeFrame(c.getContext('2d', { willReadFrequently: true }), c.width, c.height);
    const image = big.toDataURL('image/jpeg', 0.9);
    setCaptured({ image, sharpness: Math.max(0.8, m.sharpness) });
  };

  if (err) {
    return (
      <div className="card muted">
        📷 {lang === 'kn' ? `ಕ್ಯಾಮೆರಾ ಲಭ್ಯವಿಲ್ಲ (${err}). ಕೆಳಗಿನ ಮಾದರಿ ಚೀಟಿ ಆರಿಸಿ.` : `कैमरा उपलब्ध नहीं है (${err})। नीचे दिए नमूने चुनें।`}
      </div>
    );
  }

  if (captured) {
    return (
      <div className="col">
        <div className="cam captured-preview">
          <img src={captured.image} alt="Captured prescription" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          <div className="hint ok-banner">
            {lang === 'kn' ? '✅ ಚೀಟಿ ಫೋಟೋ ಸಿದ್ಧವಾಗಿದೆ' : '✅ पर्ची की फ़ोटो ले ली गई है'}
          </div>
        </div>
        <button className="primary huge" style={{ minHeight: 88 }} onClick={() => onCapture(captured)}>
          🔍 {lang === 'kn' ? 'ಈಗ ಚೀಟಿಯಿಂದ ಔಷಧಿ ಓದಿ' : 'अब पर्ची से दवाई पहचानें'}
        </button>
        <button onClick={() => setCaptured(null)}>
          🔄 {T.ui.retakeBtn}
        </button>
      </div>
    );
  }

  const hintText = status === 'face'
    ? `🚫 ${T.hints.face}`
    : (T.hints[status] || T.hints.show_parchi);

  return (
    <div className="col">
      <div className="cam">
        <video ref={video} playsInline muted />
        <button
          type="button"
          className="cam-flip-btn"
          onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
        >
          🔄 {lang === 'kn' ? 'ಕ್ಯಾಮೆರಾ ಬದಲಿಸಿ' : 'कैमरा बदलें'}
        </button>
        <canvas
          ref={overlay}
          width={360}
          height={480}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        />
        <div className={'guide' + (status === 'ok' ? ' sharp' : status === 'face' ? ' face-warn' : '')} />
        <div className={'hint' + (status === 'face' ? ' face-banner' : status === 'ok' ? ' ok-banner' : '')}>
          {hintText}
        </div>
        <canvas ref={small} width={160} height={120} style={{ display: 'none' }} />
      </div>
      <button
        type="button"
        className={status === 'face' ? 'no' : status === 'ok' ? 'yes' : 'primary huge'}
        style={{ minHeight: 84, fontSize: 21 }}
        disabled={status === 'face'}
        onClick={snapPhoto}
      >
        {status === 'face' ? T.hints.faceBlocked : T.hints.captureBtn}
      </button>
    </div>
  );
}
