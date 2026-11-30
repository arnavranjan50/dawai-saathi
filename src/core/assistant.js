// Follow-up assistant: STT n-best -> dialect lexicon -> red flags -> language -> intent -> drug -> grounded template answer.
import { S, NUMS } from './i18n.js';
import { normalize, matchAny, hasWord } from './text.js';
import { detectRedFlag, validateAnswer, STT_MIN } from './safety.js';
import { resolveDrug, drugById, rankCandidates } from './fuzzy.js';
import { schedText } from './explain.js';
import { parseFrequency } from './parser.js';

// Dialect lexicon layered over Hindi (Bhojpuri / Awadhi) and colloquial Kannada. [dialect, standard]
export const LEXICON = [
  ['सांझ', 'शाम'], ['saanjh', 'shaam'], ['sanjh', 'shaam'], ['भिनसारे', 'सुबह'], ['भोरे', 'सुबह'], ['bhinsare', 'subah'], ['bhore', 'subah'],
  ['दुपहरिया', 'दोपहर'], ['dupahariya', 'dopahar'], ['रतिया', 'रात'], ['ratiya', 'raat'],
  ['भुला गइनी', 'भूल गया'], ['भुला गइल', 'भूल गया'], ['bhula gaini', 'bhool gaya'], ['का करीं', 'क्या करूं'], ['ka kari', 'kya karu'],
  ['खइका', 'खाना'], ['khaika', 'khana'], ['दवइया', 'दवाई'], ['dawaiya', 'dawai'], ['खा सकीला', 'ले सकता हूं'],
  ['ಬೆಳಗ್ಗೆ', 'ಬೆಳಿಗ್ಗೆ'], ['ಸಂಜೆ', 'ರಾತ್ರಿ'], ['ಮಾತ್ರೆನ', 'ಮಾತ್ರೆ'],
];

export function applyLexicon(text) {
  let t = ' ' + normalize(text) + ' ';
  const subs = [];
  for (const [from, to] of LEXICON) {
    const f = normalize(from);
    if (t.includes(f)) { t = t.split(f).join(normalize(to)); subs.push({ from: f, to: normalize(to) }); }
  }
  return { text: t.trim(), subs };
}

const KN_LATIN = /\b(kannada|beku|illa|houdu|haudu|maadi|madbeku|yaake|yavaga|oota|tegedu|tagond|maatre|aagutta|swalpa|naanu|nanage|hotte|beda)\b/;
export function detectLang(text) {
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  const t = normalize(text);
  if (KN_LATIN.test(t)) return 'kn';
  if (/[a-z]/.test(t)) return 'hi';
  return null;
}
export function detectSwitch(text) {
  if (matchAny(text, ['kannada me', 'kannada mein', 'kannadalli', 'ಕನ್ನಡದಲ್ಲಿ', 'कन्नड़ में', 'कन्नड में'])) return 'kn';
  if (matchAny(text, ['hindi me', 'hindi mein', 'hindiyalli', 'ಹಿಂದಿಯಲ್ಲಿ', 'हिंदी में', 'हिन्दी में'])) return 'hi';
  return null;
}

export const INTENTS = [
  ['stop', ['band kar', 'chhod du', 'chod du', 'chhod sakta', 'chod sakta', 'stop', 'rok du', 'band karna', 'बंद कर', 'बंद करना', 'छोड दूं', 'छोड सकत', 'छोड़ दूँ', 'रोक दूं', 'ನಿಲ್ಲಿಸ', 'nillis', 'ಬಿಡಬಹುದ', 'bidabahuda']],
  ['dose_change', ['double', 'do goli', 'zyada lu', 'jyada lu', 'kam kar', 'badha', 'dose badh', 'दो गोली', 'ज्यादा लूं', 'ज्यादा ले सकत', 'कम कर', 'बढ़ा', 'बढा', 'ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬಹುದ', 'ಕಡಿಮೆ ಮಾಡ']],
  ['diagnosis', ['kya bimari', 'kaun si bimari', 'mujhe kya hua', 'क्या बीमारी', 'कौन सी बीमारी', 'मुझे क्या हुआ', 'ನನಗೆ ಏನಾಗಿದೆ', 'ಏನು ರೋಗ']],
  ['missed', ['bhool', 'bhul', 'miss', 'chhut', 'chut gay', 'भूल', 'भुल', 'छूट', 'छुट', 'ಮರೆತ', 'maret', 'ತಪ್ಪಿಹೋಯ']],
  ['alcohol', ['sharab', 'daaru', 'daru', 'alcohol', 'beer', 'शराब', 'दारू', 'ಮದ್ಯ', 'ಎಣ್ಣೆ']],
  ['empty_stomach', ['khali pet', 'khaali pet', 'empty stomach', 'bina khaye', 'bina khana', 'खाली पेट', 'बिना खाए', 'बिना खाना', 'ಖಾಲಿ ಹೊಟ್ಟೆ', 'khali hotte']],
  ['food_timing', ['khane se pehle', 'khane ke baad', 'before food', 'after food', 'pehle ya baad', 'खाने से पहले', 'खाने के बाद', 'पहले या बाद', 'ಊಟಕ್ಕೆ ಮೊದಲ', 'ಊಟದ ನಂತರ', 'ಊಟದ ಮೊದಲ']],
  ['side_effect', ['side effect', 'nuksan', 'nuksaan', 'dikkat', 'नुकसान', 'साइड', 'दिक्कत', 'ಅಡ್ಡ ಪರಿಣಾಮ', 'ತೊಂದರೆ']],
  ['purpose', ['kis liye', 'kisliye', 'kyon', 'kyu', 'kya kaam', 'what for', 'किस लिए', 'किसलिए', 'क्यों', 'क्या काम', 'ಯಾಕೆ', 'ಯಾವುದಕ್ಕೆ', 'yaake', 'yavudakke', 'ಏಕೆ']],
  ['when', ['kab', 'kitne baje', 'kis samay', 'कब', 'कितने बजे', 'किस समय', 'ಯಾವಾಗ', 'yavaga', 'ಎಷ್ಟು ಗಂಟೆ']],
];
export function detectIntent(text) {
  for (const [id, kws] of INTENTS) if (matchAny(text, kws)) return id;
  return 'unknown';
}

const YES = ['हाँ', 'हां', 'हा', 'जी', 'जी हाँ', 'सही', 'ठीक', 'ले ली', 'सुनाई', 'आ रही', 'आवाज आ रही', 'haan', 'han', 'haa', 'ha', 'ji', 'yes', 'yeah', 'ok', 'okay', 'sure', 'heard', 'sunai', 'sahi', 'theek', 'le li', 'ಹೌದು', 'ಹೂಂ', 'ಸರಿ', 'ತೆಗೆದುಕೊಂಡೆ', 'ಕೇಳಿಸುತ್ತಿದೆ', 'ಕೇಳಿಸ್ತಿದೆ', 'houdu', 'haudu', 'sari', 'kelisuttide', '1', 'ek'];
const NO = ['नहीं', 'नही', 'ना', 'गलत', 'nahi', 'nahin', 'na', 'no', 'galat', 'ಇಲ್ಲ', 'ಬೇಡ', 'ತಪ್ಪು', 'illa', 'beda', 'tappu'];
const LATER = ['बाद में', 'baad me', 'baad mein', 'later', 'ಆಮೇಲೆ', 'ನಂತರ', 'amele', '2', 'do'];
export function parseYesNo(text) {
  if (hasWord(text, NO)) return 'no';
  if (hasWord(text, LATER)) return 'later';
  if (hasWord(text, YES)) return 'yes';
  return null;
}

const SLOT_WORDS = {
  morning: ['सुबह', 'subah', 'morning', 'ಬೆಳಿಗ್ಗೆ', 'beligge', 'नाश्ते'],
  afternoon: ['दोपहर', 'dopahar', 'afternoon', 'ಮಧ್ಯಾಹ್ನ', 'madhyahna'],
  night: ['रात', 'raat', 'शाम', 'shaam', 'night', 'evening', 'ರಾತ್ರಿ', 'ratri'],
};
export function slotsMentioned(text) {
  return Object.keys(SLOT_WORDS).filter((k) => matchAny(text, SLOT_WORDS[k]));
}

const NUM_ALIASES = { 'पांच': 5, 'छः': 6, 'ek': 1, 'do': 2, 'teen': 3, 'char': 4, 'chaar': 4, 'paanch': 5, 'panch': 5, 'chhe': 6, 'saat': 7, 'aath': 8, 'nau': 9, 'das': 10, 'gyarah': 11, 'barah': 12, 'pandrah': 15, 'bees': 20, 'tees': 30, 'ondu': 1, 'eradu': 2, 'mooru': 3, 'naalku': 4, 'aidu': 5, 'aaru': 6, 'elu': 7, 'entu': 8, 'ombattu': 9, 'hattu': 10 };
export function wordToNum(w) {
  const k = normalize(w);
  if (/^\d+$/.test(k)) return +k;
  for (const lang of ['hi', 'kn']) { const i = NUMS[lang].findIndex((x) => normalize(x) === k); if (i >= 0) return i; }
  return NUM_ALIASES[k] ?? null;
}

/** Parse what the user says the doctor said. Returns a partial med patch (to be read back and confirmed). */
export function parseSpokenSchedule(text) {
  const t = applyLexicon(text).text;
  const patch = {};
  const f = parseFrequency(text);
  if (f) Object.assign(patch, { slots: f.slots, hs: f.hs, sos: f.sos, qty: f.qty });
  const sl = slotsMentioned(t);
  if (sl.length) patch.slots = { morning: sl.includes('morning'), afternoon: sl.includes('afternoon'), night: sl.includes('night') };
  else if (matchAny(t, ['teen baar', 'तीन बार', 'ಮೂರು ಬಾರಿ', 'thrice'])) patch.slots = { morning: true, afternoon: true, night: true };
  else if (matchAny(t, ['do baar', 'दो बार', 'ಎರಡು ಬಾರಿ', 'twice'])) patch.slots = { morning: true, afternoon: false, night: true };
  else if (matchAny(t, ['ek baar', 'एक बार', 'ಒಂದು ಬಾರಿ', 'once'])) patch.slots = { morning: true, afternoon: false, night: false };
  if (matchAny(t, ['zarurat', 'jarurat', 'जरूरत', 'ಅಗತ್ಯ', 'dard ho tab'])) patch.sos = true;
  if (matchAny(t, ['खाली पेट', 'khali pet', 'ಖಾಲಿ ಹೊಟ್ಟೆ'])) patch.food = 'empty';
  else if (matchAny(t, ['खाने से पहले', 'khane se pehle', 'before', 'ಊಟಕ್ಕೆ ಮೊದಲು', 'ootakke munche'])) patch.food = 'before';
  else if (matchAny(t, ['खाने के बाद', 'khane ke baad', 'after', 'ಊಟದ ನಂತರ', 'oota aada mele'])) patch.food = 'after';
  const words = t.split(' ');
  words.forEach((w, i) => {
    const n = wordToNum(w); const nx = words[i + 1] || '';
    if (n == null) return;
    if (matchAny(nx, ['दिन', 'din', 'day', 'ದಿನ'])) patch.durationDays = n;
    if (matchAny(nx, ['हफ्त', 'hafte', 'hafta', 'week', 'ವಾರ'])) patch.durationDays = n * 7;
  });
  return Object.keys(patch).length ? patch : null;
}

export function parseSpokenTime(text, meal) {
  const t = normalize(text);
  let h = null, m = 0;
  const dm = t.match(/(\d{1,2})\s*[: ]\s*(\d{2})\b/) || t.match(/(\d{1,2})\s+(\d{2})\b/);
  if (dm) { h = +dm[1]; m = +dm[2]; }
  else {
    const words = t.split(' ');
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (['ढाई', 'dhai'].includes(w)) { h = 2; m = 30; break; }
      if (['डेढ', 'dedh'].includes(w)) { h = 1; m = 30; break; }
      const n = wordToNum(w);
      if (n != null && n >= 1 && n <= 12) {
        h = n; const prev = words[i - 1] || '';
        if (['साढे', 'saadhe', 'sadhe'].includes(prev)) m = 30;
        if (['सवा', 'sawa', 'sava'].includes(prev)) m = 15;
        if (['पौने', 'paune'].includes(prev)) { h = n - 1; m = 45; }
        const nx = words[i + 1] || '';
        if (wordToNum(nx) === 30 || nx.includes('ವರೆ')) m = 30;
        break;
      }
    }
  }
  if (h == null || h > 23) return null;
  if (meal === 'lunch' && h <= 5) h += 12;
  if (meal === 'dinner' && h < 12) h += 12;
  return h * 60 + m;
}

const ORDS = [['पहली', 'पहला', 'pehli', 'pahli', 'first', 'ಮೊದಲ'], ['दूसरी', 'दूसरा', 'doosri', 'dusri', 'second', 'ಎರಡನೆ'], ['तीसरी', 'तीसरा', 'teesri', 'tisri', 'third', 'ಮೂರನೆ'], ['चौथी', 'chauthi', 'fourth', 'ನಾಲ್ಕನೆ'], ['पांचवी', 'paanchvi', 'fifth', 'ಐದನೆ']];

const DIGIT_WORDS = {
  '0': '0', '०': '0', '೦': '0', 'शून्य': '0', 'जीरो': '0', 'ज़ीरो': '0', 'सीफर': '0', 'shunya': '0', 'zero': '0', 'oh': '0', 'ಸೊನ್ನೆ': '0', 'sonne': '0',
  '1': '1', '१': '1', '೧': '1', 'एक': '1', 'ek': '1', 'one': '1', 'ಒಂದು': '1', 'ondu': '1',
  '2': '2', '२': '2', '೨': '2', 'दो': '2', 'do': '2', 'two': '2', 'to': '2', 'too': '2', 'ಎರಡು': '2', 'eradu': '2',
  '3': '3', '३': '3', '೩': '3', 'तीन': '3', 'teen': '3', 'three': '3', 'ಮೂರು': '3', 'mooru': '3',
  '4': '4', '४': '4', '೪': '4', 'चार': '4', 'char': '4', 'chaar': '4', 'four': '4', 'for': '4', 'ನಾಲ್ಕು': '4', 'naalku': '4',
  '5': '5', '५': '5', '೫': '5', 'पाँच': '5', 'पांच': '5', 'paanch': '5', 'panch': '5', 'five': '5', 'ಐದು': '5', 'aidu': '5',
  '6': '6', '६': '6', '೬': '6', 'छह': '6', 'छः': '6', 'छे': '6', 'chhe': '6', 'chhah': '6', 'six': '6', 'ಆರು': '6', 'aaru': '6',
  '7': '7', '७': '7', '೭': '7', 'सात': '7', 'saat': '7', 'seven': '7', 'ಏಳು': '7', 'elu': '7',
  '8': '8', '८': '8', '೮': '8', 'आठ': '8', 'aath': '8', 'eight': '8', 'ಎಂಟು': '8', 'entu': '8',
  '9': '9', '९': '9', '೯': '9', 'नौ': '9', 'nau': '9', 'nine': '9', 'ಒಂಬತ್ತು': '9', 'ombattu': '9',
};

/** Extract spoken phone digits from Hindi, Kannada, or English speech (supports "double 9", "triple 0", etc.). */
export function parseSpokenDigits(text = '') {
  const s = String(text)
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[\u0CE6-\u0CEF]/g, (c) => String(c.charCodeAt(0) - 0x0CE6));
  const tokens = normalize(s).split(' ').filter(Boolean);
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^\d+$/.test(tok)) { out += tok; continue; }
    if (['double', 'डबल', 'dabal', 'ಡಬಲ್'].includes(tok) && tokens[i + 1]) {
      const d = DIGIT_WORDS[tokens[i + 1]] ?? (/^\d$/.test(tokens[i + 1]) ? tokens[i + 1] : null);
      if (d != null) { out += d + d; i++; continue; }
    }
    if (['triple', 'ट्रिपल', 'tripal', 'ಟ್ರಿಪಲ್'].includes(tok) && tokens[i + 1]) {
      const d = DIGIT_WORDS[tokens[i + 1]] ?? (/^\d$/.test(tokens[i + 1]) ? tokens[i + 1] : null);
      if (d != null) { out += d + d + d; i++; continue; }
    }
    if (DIGIT_WORDS[tok] != null) { out += DIGIT_WORDS[tok]; continue; }
    const n = wordToNum(tok);
    if (n != null) out += String(n);
  }
  if (out.length > 10 && out.startsWith('91')) out = out.slice(2);
  if (out.length === 11 && out.startsWith('0')) out = out.slice(1);
  return out.slice(0, 10);
}

/** Extract patient's name from spoken phrase like "मेरा नाम सावित्री देवी है" or "ನನ್ನ ಹೆಸರು ರಮೇಶ್". */
export function parseSpokenName(text = '') {
  let clean = String(text)
    .replace(/[.,!?।॥"'“”‘’0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stripPatterns = [
    /^(नमस्ते|प्रणाम|हेलो|हाय|hello|hi|namaste|ನಮಸ್ಕಾರ)\s+/i,
    /^(मेरा नाम|मरीज का नाम|मरीज़ का नाम|नाम|मैं|मेरा|my name is|patient name is|name is|i am|this is|ನನ್ನ ಹೆಸರು|ರೋಗಿಯ ಹೆಸರು|ಹೆಸರು)\s+/i,
    /\s+(है|हूँ|हूं|जी है|बोल रहा हूँ|बोल रही हूँ|बोल रहा हूं|बोल रही हूं|जी|ಅವರು|ಅವರೇ|ಇದೆ|ಆಗಿದೆ)$/i,
    /\s+(है|हूँ|हूं)$/i,
  ];
  for (const re of stripPatterns) clean = clean.replace(re, '').trim();
  if (!clean || clean.length < 2) return null;
  if (parseYesNo(clean) || isSkipWord(clean)) return null;
  return clean.split(' ').slice(0, 3).map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

export function isSkipWord(text = '') {
  return hasWord(text, ['छोड़ें', 'छोडें', 'छोड़ो', 'छोडो', 'स्किप', 'skip', 'नहीं', 'नही', 'ना', 'nahi', 'no', 'बाद में', 'baad me', 'ಬೇಡ', 'ಇಲ್ಲ', 'ಮುಂದಕ್ಕೆ', 'beda', 'illa']);
}
export function pickOrdinalOrDrug(text, meds) {
  const i = ORDS.findIndex((ws) => matchAny(text, ws));
  if (i >= 0 && i < meds.length) return i;
  const ranked = rankCandidates(text, meds.map((m, idx) => ({ id: idx, names: [m.name, m.printedName].filter(Boolean) })));
  return ranked[0] && ranked[0].score >= 0.7 ? ranked[0].id : -1;
}

function mirror(text, subs) {
  let out = text;
  for (const { from, to } of subs) if (/[\u0900-\u0CFF]/.test(from)) out = out.split(to).join(from);
  return out;
}

/**
 * Handle one spoken follow-up.
 * stt: { transcripts: [{text, confidence}] } (n-best). ctx: { lang, meds, failures }
 */
export function handleUtterance(stt, ctx) {
  const meds = ctx.meds || [];
  const alts = (stt?.transcripts || []).filter((a) => a && normalize(a.text));
  // Red flags are checked on every alternative, even low-confidence ones: safety first.
  for (const a of alts) {
    const rf = detectRedFlag(applyLexicon(a.text).text) || detectRedFlag(a.text);
    if (rf) { const lang = detectLang(a.text) || ctx.lang; return { kind: 'red_flag', flag: rf, lang, text: S[lang].redFlag, failures: 0 }; }
  }
  if (!alts.length || (alts[0].confidence ?? 0) < STT_MIN) {
    const failures = (ctx.failures || 0) + 1;
    return { kind: 'noise', text: S[ctx.lang].noise, lang: ctx.lang, failures, showYesNo: failures >= 2 };
  }
  const top = alts[0].text;
  const lang = detectSwitch(top) || detectLang(top) || ctx.lang;
  const T = S[lang];
  const processed = alts.map((a) => ({ ...applyLexicon(a.text), raw: a.text }));
  const withIntent = processed.find((p) => detectIntent(p.text) !== 'unknown') || processed[0];
  const intent = detectIntent(withIntent.text);
  const userIds = meds.map((m) => m.drugId).filter(Boolean);

  let res = null;
  for (const p of [withIntent, ...processed]) { const r = resolveDrug(p.raw, userIds); if (r.drug || r.clarify) { res = r; break; } }
  const base = { lang, failures: 0, intent, transcript: top };

  if (intent === 'diagnosis') return { ...base, kind: 'answer', text: T.ans.diagnosis };
  if (intent === 'dose_change') return { ...base, kind: 'answer', text: T.ans.redirect };
  if (intent === 'unknown' && !res?.drug) return { ...base, kind: 'unknown', text: T.unknown };

  let drug = res?.drug || null;
  if (!drug && res?.clarify) {
    const names = res.clarify.map((c) => c.label);
    return { ...base, kind: 'clarify', options: res.clarify.map((c) => c.id), text: names.length === 2 ? T.clarify(names[0], names[1]) : T.clarifyOne(names[0]) };
  }
  if (!drug && meds.length === 1 && meds[0].drugId) drug = drugById(meds[0].drugId);
  if (!drug) return { ...base, kind: intent === 'stop' ? 'answer' : 'unknown', text: intent === 'stop' ? T.ans.redirect : T.unknown };

  const med = meds.find((m) => m.drugId === drug.id);
  const food = med?.food || drug.food;
  const name = drug.generic;
  let text;
  switch (intent) {
    case 'stop': text = drug.antibiotic ? T.ans.stopAntibiotic(name) : T.ans.redirect; break;
    case 'empty_stomach': text = { after: T.ans.emptyAfter, before: T.ans.emptyBefore, empty: T.ans.emptyEmpty, any: T.ans.emptyAny }[food]; break;
    case 'food_timing': case 'when':
      if (!med) { text = T.unknown; break; }
      text = T.ans.when(name, schedText({ ...med, food: null }, lang), med.food ? T.food[med.food] : ''); break;
    case 'purpose': case 'unknown': text = T.ans.purpose(name, T.purpose[drug.purpose]); break;
    case 'missed': {
      const sl = slotsMentioned(withIntent.text);
      // Use the slot word the user actually said (e.g. "शाम" from Bhojpuri "साँझ"), so mirroring can restore it.
      const said = sl.length ? SLOT_WORDS[sl[0]].map(normalize).find((w) => /[\u0900-\u0CFF]/.test(w) && withIntent.text.includes(w)) : null;
      text = (sl.length ? T.ans.slotPrefix(said && detectLang(said) === lang ? said : T.slot[sl[0]]) : '') + `${name}: ` + T.missed[drug.missed]; break;
    }
    case 'alcohol': text = drug.warnings.includes('no_alcohol') ? T.ans.alcohol(name) : T.unknown; break;
    case 'side_effect': text = drug.warnings.length ? T.ans.side(name, T.warn[drug.warnings[0]]) : T.unknown; break;
    default: text = T.unknown;
  }
  text = mirror(text, withIntent.subs);
  if (!validateAnswer(text)) text = T.unknown;
  return { ...base, kind: 'answer', drugId: drug.id, text };
}
