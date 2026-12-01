# Dawai Saathi · दवाई साथी · ದವಾಯಿ ಸಾಥಿ

**Dawai Saathi** is a zero-typing, voice-first mobile companion (PWA + Android Capacitor APK) that helps elderly and low-literacy patients in India take their prescribed medicines safely in **Hindi (`hi-IN`, incl. Bhojpuri phrasing)** and **Kannada (`kn-IN`)**.


📧 **Support:** [trlalic1030u@gmail.com](mailto:trlalic1030u@gmail.com)

---

## Quick Start with Docker (One Command)

A complete [`docker-compose.yml`](./docker-compose.yml) and [`Dockerfile`](./Dockerfile) are included at the repository root.

```bash
docker compose up --build
```

- **App URL:** Open **http://localhost:3000** in your browser.
- **Port Mapping:** `3000:3000` (`server/index.js` builds and serves the production `dist/` web app at `/` along with `/api/tts`, `/api/stt`, `/api/ocr`, `/api/lan`, and telephony endpoints on the same port).
- To run in the background: `docker compose up -d --build` (and `docker compose down` to stop).

📧 **Support:** [trlalic1030u@gmail.com](mailto:trlalic1030u@gmail.com)

---

## Local Development & Mobile Setup (Node.js 22+)

```bash
npm install

# Start Vite dev server (http://localhost:5173 + auto HTTPS Cloudflare mobile tunnel for phone QR)
npm run dev

# Run the 21 automated clinical safety & zero-typing invariant tests
npm test

# Build production web bundle + sync Capacitor Android project
npm run mobile:sync

# Run standalone production server on http://localhost:3000
npm run build
npm run server
```

- **Android APK:** An automated GitHub Actions workflow ([`.github/workflows/build-android-apk.yml`](./.github/workflows/build-android-apk.yml)) builds `app-debug.apk` on Node 22 + Java 21 on every push to `main`.
- **Vercel Deployment:** Configured via [`vercel.json`](./vercel.json) and serverless routes under [`api/`](./api) (`/api/tts`, `/api/stt`, `/api/ocr`, `/api/lan`).

📧 **Support:** [trlalic1030u@gmail.com](mailto:trlalic1030u@gmail.com)

---

## Key Capabilities

1. **Zero Typing (`0` `<input>` fields anywhere):** Enforced by unit test (`tests/core.test.js`). Every flow—patient onboarding, prescription scanning, schedule review, dose confirmation, and follow-up Q&A—works entirely through speech and large touch targets.
2. **Voice Startup & Multi-Patient Profiles:** Asks in Hindi or Kannada for **(1) Patient Name**, **(2) Condition**, and **(3) Medicine Name(s)**, dynamically configuring the dashboard, condition care card, native-script scheduler, and multi-patient switcher (`मरीज़ / ರೋಗಿ`) with bidirectional `देवनागरी ↔ ಕನ್ನಡ` transliteration (`src/core/scriptNames.js`).
3. **Face-Guarded Prescription Scan & Real OCR:** Runs on-device **MediaPipe BlazeFace** (`public/mediapipe/`) to block accidental face captures, verifies horizontal text-row transitions, and enforces an OCR confidence gate (`< 0.75` deterministically forces a retake).
4. **120+ Indian Generics (~400 Brands):** Grounded in `src/data/drugs.json` (40 core NLEM drugs) + `src/data/indian_medicines_extra.json` (80+ additional Indian generics & ~250 brands) with spoken Hindi/Kannada phonetic aliases (`src/core/fuzzy.js`).
5. **Bilingual Indic Speech + Whisper VAD:** Parallel `hi-IN`/`kn-IN` + `en-IN` speech recognition for seamless Hinglish/drug-brand code-switching, 25× whisper peak normalization (`src/adapters/vad.js`), single-singleton neural Hindi/Kannada MP3 TTS, and explicit mobile browser microphone permission triggering (`src/components/PTT.jsx`).
6. **Live-Timed Schedule & Reminder Calls:** Deterministically parses `1-0-1`, `BD`, `TDS`, `OD`, `HS`, `SOS`, `AC`, `PC` into Morning / Afternoon / Night / SOS native-script cards and triggers live wall-clock (`Date.now()`) spoken reminder calls.

📧 **Support:** [trlalic1030u@gmail.com](mailto:trlalic1030u@gmail.com)

---

## Non-Negotiable Clinical Safety Rules (`src/core`)

| Safety Invariant | Implementation |
|---|---|
| **Zero `<input>` tags in UI** | Enforced across `src/` by `tests/core.test.js` |
| **Curated Indian medicine grounding** | `src/data/drugs.json` + `src/data/indian_medicines_extra.json` |
| **OCR `< 0.75` → mandatory retake; shorthand re-derived deterministically** | `safety.validateExtraction`, `parser.js` |
| **Unknown drug or missing frequency is never guessed or scheduled** | `explain.js`, `schedule.neededMeals` |
| **Red flags checked first across all n-best speech alternatives → immediate `108` screen** | `safety.detectRedFlag`, `assistant.handleUtterance` |
| **Deterministic output validator blocks diagnosis, dose changes, or "stop medicine"** | `assistant.js`, `safety.validateAnswer` |
| **First-launch spoken medical disclaimer** | Spoken automatically before first use (`App.jsx`) |
