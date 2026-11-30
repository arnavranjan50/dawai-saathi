# Dawai Saathi · दवाई साथी

A voice-first PWA that helps elderly and low-literacy patients take their medicines correctly. It is for Hindi and Kannada speakers.

```bash
# Start with one command via Docker (opens on http://localhost:3000):
docker compose up --build

# Or run locally with Node 22+:
npm install
npm run dev      # open on your phone over LAN (camera/mic need https or localhost)
npm test         # safety and flow tests
npm run build
```

**Demo mode** is on whenever no keys are set. It has sample prescriptions, canned transcripts, a simulated incoming call, and a ⏩ fast-forward button. Two browser features also work without keys: Web Speech mic input and speechSynthesis voice output.

## Flow
Disclaimer (spoken) → caregiver-assisted setup and voice test → 📷 scan (guide frame, spoken hints, auto-capture on sharpness) → validated read → one-by-one spoken explanation → Yes/No (voice or tap; correct a medicine by voice or tap) → asks only the meal times it still needs → plan read-back → reminder calls (1 = taken, 2 = snooze 15 min, no answer → 2 retries 10 min apart → missed) → caregiver SMS after 2 missed doses → 🎤 push-to-talk follow-ups.

## Safety design (`src/core`)
| Rule | Where |
|---|---|
| 40-drug grounding DB | `data/drugs.json` |
| OCR confidence < 0.75 means retake; schedule re-derived from raw shorthand, LLM slots ignored | `safety.validateExtraction`, `parser.js` |
| Unknown drug or unreadable frequency is flagged and never guessed; unclear meds are never scheduled | `explain.js`, `schedule.neededMeals` |
| Red flags checked first, on every n-best alternative, even noisy ones | `safety.detectRedFlag`, `assistant.handleUtterance` |
| Answers come only from templates plus DB fields, then pass a deterministic validator | `assistant.js`, `safety.validateAnswer` |
| No diagnosis, dose changes or "stop": redirect to doctor (antibiotics: "finish the course") | `assistant.js` |
| STT confidence < 0.6 means "Shor zyada hai…"; after 2 failures, tap-only Yes/No question tree | `assistant.js`, `Ask` |
| Fuzzy drug match against the user's own list first, then the DB; < 0.7 asks "A ya B?" | `fuzzy.js` |
| Bhojpuri/colloquial lexicon; replies mirror the user's word; language detected per utterance | `assistant.LEXICON`, `detectLang` |

## Adapters (`src/adapters/index.js`)
- **Vision**: OpenAI-compatible chat API (works with Gemini's OpenAI endpoint) or demo fixtures.
- **STT**: Sarvam `saarika` → Whisper → browser Web Speech (n-best). Mic input uses noise suppression, auto gain and energy-based VAD.
- **TTS**: Sarvam `bulbul` → browser speechSynthesis. Numbers are spelled out, with one-second pauses between sentences.
- **Telephony/SMS**: `server/index.js`, a tiny Twilio bridge (`TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`, `PUBLIC_URL`). Without it, the app shows the simulated call screen.

Known limits: Twilio `<Say>` has no Kannada voice, so real Kannada calls need pre-rendered audio. TTS is not dialect-accurate. Sarvam STT returns no confidence score, so a fixed prior is used after VAD confirms speech.
