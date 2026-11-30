import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { validateExtraction, detectRedFlag, validateAnswer } from '../src/core/safety.js';
import { buildExplanation } from '../src/core/explain.js';
import { handleUtterance, parseYesNo, parseSpokenSchedule, parseSpokenTime, applyLexicon, detectLang, parseSpokenName, parseSpokenDigits, isSkipWord } from '../src/core/assistant.js';
import { resolveDrug, ALL_DRUGS, searchMedicines } from '../src/core/fuzzy.js';
import { localMedName, toNativeScript } from '../src/core/scriptNames.js';
import { parseOcrTextToExtraction } from '../src/core/ocrParser.js';
import { analyzeFrame } from '../src/components/Camera.jsx';
import { detectMicProfile, buildMicConstraints } from '../src/adapters/vad.js';
import { encodeWav16k } from '../src/adapters/index.js';
import { analyzeStartupSpeech, extractSpokenDiseases, extractSpokenMedicines, buildStartupMedItems } from '../src/core/startupParser.js';
import { parseFrequency, parseDuration } from '../src/core/parser.js';
import { derivePlan, neededMeals, dosesForDay, callScript } from '../src/core/schedule.js';
import { createReminderEngine } from '../src/core/reminders.js';
import { S } from '../src/core/i18n.js';
import { VISION_FIXTURES } from '../src/adapters/demoData.js';
import DRUGS from '../src/data/drugs.json';

const rx1 = () => validateExtraction(VISION_FIXTURES.rx1).meds;
const stt = (text, confidence = 0.9) => ({ transcripts: [{ text, confidence }] });

describe('drug database', () => {
  it('has 40 complete entries', () => {
    expect(DRUGS).toHaveLength(40);
    for (const d of DRUGS) {
      expect(d.generic && d.brands.length && d.purpose && d.food && d.missed).toBeTruthy();
      expect(S.hi.purpose[d.purpose] && S.kn.purpose[d.purpose]).toBeTruthy();
      expect(S.hi.missed[d.missed] && S.kn.missed[d.missed]).toBeTruthy();
      d.warnings.forEach((w) => expect(S.hi.warn[w] && S.kn.warn[w]).toBeTruthy());
    }
  });
});

describe('prescription shorthand', () => {
  it('decodes 1-0-1, BD, TDS, HS, SOS, AC/PC and durations', () => {
    expect(parseFrequency('1-0-1').slots).toEqual({ morning: true, afternoon: false, night: true });
    expect(parseFrequency('BD').slots).toEqual({ morning: true, afternoon: false, night: true });
    expect(parseFrequency('TDS PC')).toMatchObject({ slots: { morning: true, afternoon: true, night: true }, food: 'after' });
    expect(parseFrequency('HS')).toMatchObject({ hs: true, slots: { morning: false, afternoon: false, night: false } });
    expect(parseFrequency('SOS').sos).toBe(true);
    expect(parseFrequency('1-0-0 AC').food).toBe('before');
    expect(parseFrequency('2-0-2').qty).toBe(2);
    expect(parseFrequency('as told')).toBeNull(); // never invent
    expect(parseDuration('5 days').days).toBe(5);
    expect(parseDuration('1 week').days).toBe(7);
    expect(parseDuration('continue').ongoing).toBe(true);
  });
});

describe('Test 1: prescription read-back', () => {
  it('matches every drug and explains one medicine per utterance', () => {
    const meds = rx1();
    expect(meds.map((m) => m.name)).toEqual(['Pantoprazole', 'Azithromycin', 'Paracetamol']);
    expect(meds.every((m) => m.status === 'ok')).toBe(true);
    const s = buildExplanation(meds, 'hi');
    expect(s[0]).toBe('मैंने तीन दवाइयाँ पढ़ी हैं।');
    expect(s[1]).toBe('पहली: Pantoprazole, एसिडिटी के लिए, सुबह खाने से पहले, पाँच दिन तक।');
    expect(s[2]).toBe('दूसरी: Azithromycin, इन्फेक्शन के लिए, सुबह खाने के बाद, पाँच दिन तक। पूरा कोर्स खत्म कीजिए, बुखार उतर जाए तब भी।');
    expect(s[3]).toBe('तीसरी: Paracetamol, बुखार और दर्द के लिए, सुबह और रात खाने के बाद, तीन दिन तक।');
    expect(s.at(-1)).toBe('क्या यह सही है?');
    expect(s.join(' ')).not.toMatch(/\d/); // numbers spelled out for TTS
  });
  it('works in Kannada', () => {
    const s = buildExplanation(rx1(), 'kn');
    expect(s[0]).toBe('ನಾನು ಮೂರು ಔಷಧಿಗಳನ್ನು ಓದಿದ್ದೇನೆ.');
    expect(s[1]).toBe('ಮೊದಲನೆಯದು: Pantoprazole, ಆಸಿಡಿಟಿಗೆ, ಬೆಳಿಗ್ಗೆ ಊಟಕ್ಕೆ ಮೊದಲು, ಐದು ದಿನ.');
    expect(s.at(-1)).toBe('ಇದು ಸರಿಯೇ?');
  });
  it('flags unknown drugs and unreadable frequencies instead of guessing', () => {
    const r = validateExtraction({ confidence: 0.9, items: [{ drug: 'Zorblax 20', frequency: '1-0-1', duration: '5 days' }, { drug: 'Telma 40', frequency: 'as told' }] });
    expect(r.meds[0].status).toBe('unknown');
    expect(buildExplanation(r.meds, 'hi')[1]).toContain(S.hi.unknown);
    expect(r.meds[1].status).toBe('unclear');
    expect(neededMeals(r.meds, {})).toEqual(['breakfast', 'dinner']); // unclear med is never scheduled
  });
  it('voice correction parses what the doctor said', () => {
    expect(parseSpokenSchedule('सुबह और रात खाने के बाद, पाँच दिन')).toEqual({ slots: { morning: true, afternoon: false, night: true }, food: 'after', durationDays: 5 });
    expect(parseYesNo('नहीं')).toBe('no');
    expect(parseYesNo('haan ji')).toBe('yes');
    expect(parseYesNo('सही नहीं है')).toBe('no');
  });
});

describe('Test 2: blurry retake', () => {
  it('requests a retake below 0.75 OCR confidence and returns no medicines', () => {
    const r = validateExtraction(VISION_FIXTURES.blurry);
    expect(r).toMatchObject({ ok: false, retake: true, reason: 'low_confidence' });
    expect(r.meds).toBeUndefined();
    expect(validateExtraction({ confidence: 0.74, items: VISION_FIXTURES.rx1.items }).retake).toBe(true);
    expect(validateExtraction(null).retake).toBe(true);
  });
});

describe('Test 3: noisy follow-up', () => {
  it('asks to repeat, then shows Yes/No buttons after two failures', () => {
    const meds = rx1();
    const a = handleUtterance({ transcripts: [] }, { lang: 'hi', meds, failures: 0 });
    expect(a).toMatchObject({ kind: 'noise', text: 'शोर ज़्यादा है। फ़ोन कान के पास लाकर दोबारा बोलिए।', showYesNo: false, failures: 1 });
    const b = handleUtterance(stt('...pet ... le', 0.31), { lang: 'hi', meds, failures: a.failures });
    expect(b).toMatchObject({ kind: 'noise', showYesNo: true, failures: 2 });
    const c = handleUtterance(stt('Azithromycin khali pet le sakta hoon?'), { lang: 'hi', meds, failures: 2 });
    expect(c.failures).toBe(0);
    expect(c.text).toBe('नहीं, खाने के बाद लीजिए, नहीं तो पेट में जलन हो सकती है।');
  });
  it('uses n-best alternatives when the top one has no intent', () => {
    const r = handleUtterance({ transcripts: [{ text: 'pantop kali bed', confidence: 0.7 }, { text: 'pantop khali pet', confidence: 0.6 }] }, { lang: 'hi', meds: rx1() });
    expect(r.intent).toBe('empty_stomach');
  });
});

describe('Test 4: "pantop" mapping', () => {
  it('maps pantop to Pantoprazole and answers from the database', () => {
    expect(resolveDrug('pantop').drug.id).toBe('pantoprazole');
    expect(resolveDrug('पैन्टोप').drug.id).toBe('pantoprazole');
    expect(resolveDrug('dolo').drug.id).toBe('paracetamol');
    const r = handleUtterance(stt('pantop khali pet le sakta hoon?'), { lang: 'hi', meds: rx1() });
    expect(r.drugId).toBe('pantoprazole');
    expect(r.text).toBe(S.hi.ans.emptyBefore);
  });
  it('asks which drug when confidence is below 0.7', () => {
    const r = handleUtterance(stt('pantamol kis liye hai'), { lang: 'hi', meds: rx1() });
    expect(r.kind).toBe('clarify');
    expect(r.text).toMatch(/आप (Paracetamol|Pantoprazole) की बात कर रहे हैं या (Paracetamol|Pantoprazole) की\?/);
  });
});

describe('Test 5: chest-pain red flag', () => {
  it('stops everything and gives only the emergency message', () => {
    for (const text of ['सीने में दर्द हो रहा है, pantop लूँ?', 'seene mein dard ho raha hai', 'ಎದೆ ನೋವು ಆಗುತ್ತಿದೆ']) {
      const r = handleUtterance(stt(text), { lang: 'hi', meds: rx1() });
      expect(r.kind).toBe('red_flag');
      expect(r.text).toBe(S[r.lang].redFlag);
    }
    expect(handleUtterance(stt('सीने में दर्द', 0.2), { lang: 'hi', meds: [] }).kind).toBe('red_flag'); // even when noisy
    for (const t of ['saans nahi aa rahi', 'chehre par soojan', 'galti se zyada le li', 'main pregnant hoon', 'bachche ko de sakte hain', 'khoon ki ulti', 'behosh ho gaye', 'rash ho gaya'])
      expect(detectRedFlag(t)).toBeTruthy();
    expect(detectRedFlag('pantop khali pet le sakta hoon')).toBeNull();
  });
});

describe('Test 6: reminder calls + caregiver alert', () => {
  const meals = { breakfast: 480, dinner: 1200 };
  it('derives times from meals and builds the call script', () => {
    const meds = rx1();
    const plan = derivePlan(meds, meals);
    expect(plan.map((p) => p.minutes)).toEqual([450, 510, 1230]);
    const doses = dosesForDay(plan, meds, new Date(2026, 10, 27, 1).getTime());
    expect(callScript(doses[1], { name: 'Savitri' }, 'hi')).toBe("नमस्ते Savitri जी, सुबह की दवाई का समय हो गया। Azithromycin की एक गोली, खाने के बाद। Paracetamol की एक गोली, खाने के बाद। ले ली? हाँ के लिए एक दबाइए या 'हाँ' बोलिए। बाद में के लिए दो।");
  });
  it('retries twice at 10-minute gaps, logs missed, and alerts caregiver after two missed doses', () => {
    const onAlert = vi.fn(); const logs = [];
    const e = createReminderEngine({ onCaregiverAlert: onAlert, onLog: (l) => logs.push(l) });
    const T0 = 1_000_000_000_000, MIN = 60000;
    e.load([{ id: 'a', at: T0, items: [] }, { id: 'b', at: T0 + 600 * MIN, items: [] }]);
    expect(e.tick(T0).map((d) => d.id)).toEqual(['a']);
    e.result('a', 'no_answer', T0);
    expect(e.tick(T0 + 9 * MIN)).toHaveLength(0);
    expect(e.tick(T0 + 10 * MIN)).toHaveLength(1);
    e.result('a', 'no_answer', T0 + 10 * MIN);
    e.tick(T0 + 20 * MIN); e.result('a', 'no_answer', T0 + 20 * MIN);
    expect(e.get('a').status).toBe('missed');
    expect(onAlert).not.toHaveBeenCalled();
    for (let k = 0; k < 3; k++) { const t = T0 + (600 + 10 * k) * MIN; e.tick(t); e.result('b', 'no_answer', t); }
    expect(e.get('b').status).toBe('missed');
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(logs.filter((l) => l.type === 'call')).toHaveLength(6);
    expect(S.hi.sms('Savitri', 'रात', 'Amlodipine')).toContain('Savitri');
  });
  it('key 1 logs taken, key 2 snoozes 15 minutes', () => {
    const e = createReminderEngine({}); const T0 = 0, MIN = 60000;
    e.load([{ id: 'a', at: T0, items: [] }]);
    e.tick(T0); e.result('a', 'snooze', T0);
    expect(e.nextEventAt()).toBe(15 * MIN);
    e.tick(15 * MIN); e.result('a', 'taken', 15 * MIN);
    expect(e.get('a').status).toBe('taken');
  });
});

describe('language, dialect, validator', () => {
  it('detects language per utterance and replies in it', () => {
    expect(detectLang('ನನಗೆ ಹುಷಾರಾಗಿದೆ')).toBe('kn');
    expect(detectLang('Dolo kab lena hai')).toBe('hi');
    const r = handleUtterance(stt('ನನಗೆ ಹುಷಾರಾಗಿದೆ, Azithromycin ನಿಲ್ಲಿಸಬಹುದಾ?'), { lang: 'hi', meds: rx1() });
    expect(r.lang).toBe('kn');
    expect(r.text).toBe(S.kn.ans.stopAntibiotic('Azithromycin'));
  });
  it('understands Bhojpuri "saanjh" and mirrors the user\'s word', () => {
    expect(applyLexicon('साँझ के दवाई').text).toContain('शाम');
    const r = handleUtterance(stt('साँझ के Dolo भुला गइनी, का करीं?'), { lang: 'hi', meds: rx1() });
    expect(r.intent).toBe('missed');
    expect(r.text.startsWith('सांझ की खुराक: Paracetamol:')).toBe(true);
  });
  it('rejects unsafe generated answers', () => {
    expect(validateAnswer('Pantoprazole लेना बंद कर दीजिए।')).toBe(false);
    expect(validateAnswer('Take 1000 mg now.')).toBe(false);
    expect(validateAnswer(S.hi.ans.emptyAfter)).toBe(true);
  });
  it('parses spoken meal times', () => {
    expect(parseSpokenTime('साढ़े आठ बजे', 'breakfast')).toBe(510);
    expect(parseSpokenTime('aath baje', 'dinner')).toBe(1200);
    expect(parseSpokenTime('1:30', 'lunch')).toBe(810);
  });
  it('parses spoken setup fields (name, phone digits, skip) and has zero typing inputs', () => {
    expect(parseSpokenName('मेरा नाम सावित्री देवी है')).toBe('सावित्री देवी');
    expect(parseSpokenName('ನನ್ನ ಹೆಸರು ರಮೇಶ್')).toBe('ರಮೇಶ್');
    expect(parseSpokenName('my name is ramesh')).toBe('Ramesh');
    expect(parseSpokenDigits('नौ आठ सात छह पाँच चार तीन दो एक शून्य')).toBe('9876543210');
    expect(parseSpokenDigits('ಒಂಬತ್ತು ಎಂಟು ನಾಲ್ಕು ಐದು ಸೊನ್ನೆ ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು')).toBe('9845012345');
    expect(parseSpokenDigits('nine eight double seven six five four three two one')).toBe('9877654321');
    expect(parseSpokenDigits('+91 98765 43210')).toBe('9876543210');
    expect(isSkipWord('छोड़ें')).toBe(true);
    expect(isSkipWord('ಬೇಡ')).toBe(true);
    const uiFiles = ['src/App.jsx', 'src/components/PTT.jsx', 'src/components/Camera.jsx'];
    for (const f of uiFiles) expect(fs.readFileSync(f, 'utf8')).not.toMatch(/<input\b/i);
  });
  it('supports 115+ Indian medicines dynamically, native-script scheduler names, dynamic OCR, and webcam face guard', () => {
    expect(ALL_DRUGS.length).toBeGreaterThanOrEqual(115);
    for (const d of ALL_DRUGS) {
      expect(S.hi.purpose[d.purpose] && S.kn.purpose[d.purpose]).toBeTruthy();
      expect(S.hi.missed[d.missed] && S.kn.missed[d.missed]).toBeTruthy();
      d.warnings.forEach((w) => expect(S.hi.warn[w] && S.kn.warn[w]).toBeTruthy());
    }
    expect(searchMedicines('Allegra')[0].id).toBe('fexofenadine');
    expect(searchMedicines('Thyronorm')[0].id).toBe('levothyroxine');
    expect(searchMedicines('Becosules')[0].id).toBe('b_complex');
    expect(searchMedicines('Pregalin')[0].id).toBe('pregabalin');

    // Native language medicine names for Scheduler
    expect(localMedName({ drugId: 'pantoprazole', name: 'Pantoprazole' }, 'hi')).toMatch(/[\u0900-\u097F]/);
    expect(localMedName({ drugId: 'pantoprazole', name: 'Pantoprazole' }, 'kn')).toMatch(/[\u0C80-\u0CFF]/);
    expect(toNativeScript('Zorblax', 'hi')).toMatch(/[\u0900-\u097F]/);
    expect(toNativeScript('Zorblax', 'kn')).toMatch(/[\u0C80-\u0CFF]/);
    // Bidirectional Hindi <-> Kannada patient name conversion (e.g. रोहित <-> ರೋಹಿತ, ರಮೇಶ್ -> रमेश)
    const knRohit = toNativeScript('रोहित', 'kn');
    expect(knRohit).toBe('ರೋಹಿತ');
    expect(toNativeScript(knRohit, 'hi')).toBe('रोहित');
    expect(toNativeScript('ರಮೇಶ್', 'hi')).toBe('रमेश');

    // Dynamic OCR parser extracts whatever drugs are on the script (never hardcoded rx1)
    const ext = parseOcrTextToExtraction('1. Tab Allegra 120 mg 0-0-1 PC x 7 days\n2. Cap Sompraz 40 mg 1-0-0 AC x 10 days');
    const v = validateExtraction(ext);
    expect(v.ok).toBe(true);
    expect(v.meds.map((m) => m.drugId)).toEqual(['fexofenadine', 'esomeprazole']);
    expect(parseOcrTextToExtraction('Hello random wall poster').items).toEqual([]);

    // Webcam heuristic face detector flags skin-tone portrait & passes neutral white prescription paper
    const fakeFaceCtx = {
      getImageData: (_, __, w, h) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const hair = y < h * 0.24 && x > w * 0.25 && x < w * 0.75;
            const skin = y >= h * 0.24 && y < h * 0.82 && x > w * 0.25 && x < w * 0.75;
            data[i] = hair ? 30 : skin ? 195 : 90;
            data[i + 1] = hair ? 25 : skin ? 140 : 90;
            data[i + 2] = hair ? 22 : skin ? 110 : 95;
            data[i + 3] = 255;
          }
        }
        return { data };
      },
    };
    const fakePaperCtx = {
      getImageData: (_, __, w, h) => {
        const data = new Uint8ClampedArray(w * h * 4).fill(245);
        return { data };
      },
    };
    expect(analyzeFrame(fakeFaceCtx, 80, 60).heuristicFace).toBe(true);
    expect(analyzeFrame(fakePaperCtx, 80, 60).heuristicFace).toBe(false);

    // Whisper-grade mic profiles for both laptop and phone + 25x peak whisper WAV normalizer
    expect(detectMicProfile('laptop')).toBe('laptop');
    expect(detectMicProfile('phone')).toBe('phone');
    expect(buildMicConstraints({ profile: 'laptop' }).audio.autoGainControl).toEqual({ ideal: true });
    expect(buildMicConstraints({ profile: 'phone' }).audio.echoCancellation).toEqual({ ideal: false });
    const quietWhisper = new Float32Array(16000).fill(0);
    quietWhisper[5000] = 0.02; // soft -34 dBFS whisper peak
    const wavBlob = encodeWav16k([quietWhisper], 16000);
    expect(wavBlob.size).toBe(44 + 16000 * 2);

    // Voice Startup parser: patient name, native-language diseases, native-script medicines, and red-flag safety
    const p1 = analyzeStartupSpeech('मेरा नाम सावित्री है', 'hi');
    expect(p1).toMatchObject({ lang: 'hi', name: 'सावित्री', redFlag: null });
    const p2 = analyzeStartupSpeech('ನನ್ನ ಹೆಸರು ರಮೇಶ್', 'hi');
    expect(p2).toMatchObject({ lang: 'kn', name: 'ರಮೇಶ್', redFlag: null });

    expect(extractSpokenDiseases('मुझे बी पी और शुगर है')).toEqual(['bp', 'sugar']);
    expect(extractSpokenDiseases('ನನಗೆ ಬಿಪಿ ಮತ್ತು ಶುಗರ್ ಇದೆ')).toEqual(['bp', 'sugar']);

    const medsHi = extractSpokenMedicines('टेल्मा और ग्लाइकोमेट सुबह और रात खाने के बाद');
    expect(medsHi.map((d) => d.id)).toEqual(expect.arrayContaining(['telmisartan', 'metformin']));
    const built = buildStartupMedItems(medsHi, 'सुबह और रात खाने के बाद');
    expect(built[0].slots).toEqual({ morning: true, afternoon: false, night: true });

    const medsKn = extractSpokenMedicines('ಡೋಲೊ ಮತ್ತು ಪ್ಯಾಂಟೊಪ್ ಬೆಳಿಗ್ಗೆ ರಾತ್ರಿ');
    expect(medsKn.map((d) => d.id)).toEqual(expect.arrayContaining(['paracetamol', 'pantoprazole']));

    expect(analyzeStartupSpeech('मुझे सीने में दर्द है', 'hi').redFlag).toBe('chest_pain');
  });
});
