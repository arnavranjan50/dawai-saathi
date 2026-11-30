// Safety layer. Everything an LLM produces passes through here before it reaches the user.
import { normalize, matchAny } from './text.js';
import { resolveDrug, drugById } from './fuzzy.js';
import { parseFrequency, parseDuration } from './parser.js';

export const OCR_MIN = 0.75;
export const STT_MIN = 0.6;

export const RED_FLAGS = {
  chest_pain: ['chest pain', 'seene me dard', 'seene mein dard', 'sine me dard', 'chhati me dard', 'chhati mein dard', 'chati', 'सीने', 'सीना', 'छाती', 'ಎದೆ ನೋವು', 'ಎದೆನೋವು', 'ede novu'],
  breathless: ['saans', 'sans phool', 'breath', 'dam ghut', 'सांस', 'दम घुट', 'ಉಸಿರಾಟ', 'ಉಸಿರು', 'usiru'],
  face_swelling: ['face swell', 'chehra sooj', 'chehre par soojan', 'chehre pe sujan', 'honth sooj', 'चेहरे पर सूजन', 'चेहरा सूज', 'चेहरे में सूजन', 'होंठ सूज', 'ಮುಖ ಊದ', 'ತುಟಿ ಊದ'],
  fainting: ['behosh', 'faint', 'chakkar kha ke gir', 'chakkar khakar gir', 'बेहोश', 'चक्कर खाकर गिर', 'ಮೂರ್ಛೆ', 'ಪ್ರಜ್ಞೆ ತಪ್ಪ'],
  rash: ['rash', 'daane', 'chakatte', 'चकत्ते', 'दाने', 'ददोरे', 'ದದ್ದು'],
  overdose: ['overdose', 'zyada le li', 'jyada le li', 'zyada kha li', 'jyada kha li', 'do baar le li', 'double le li', 'galti se zyada', 'ज्यादा ले ली', 'ज्यादा खा ली', 'दो बार ले ली', 'ज्यादा गोली', 'ಜಾಸ್ತಿ ತೆಗೆದುಕೊಂಡೆ', 'ಹೆಚ್ಚು ತೆಗೆದುಕೊಂಡೆ', 'ಎರಡು ಬಾರಿ ತೆಗೆದುಕೊಂಡೆ'],
  pregnancy: ['pregnan', 'garbh', 'गर्भ', 'प्रेग्नें', 'प्रेगनें', 'पेट से हूं', 'ಗರ್ಭ', 'basari'],
  child_dosing: ['bachch', 'baby', 'child', 'kid', 'बच्च', 'बेटे को', 'बेटी को', 'ಮಗು', 'ಮಕ್ಕಳ', 'ಮಗುವಿಗೆ', 'magu'],
  bloody_vomit: ['khoon ki ulti', 'ulti me khoon', 'ulti mein khoon', 'blood vomit', 'vomiting blood', 'खून की उल्टी', 'उल्टी में खून', 'ರಕ್ತ ವಾಂತಿ', 'ವಾಂತಿಯಲ್ಲಿ ರಕ್ತ'],
};

/** Returns the red-flag id if any is present, else null. Checked before anything else. */
export function detectRedFlag(text = '') {
  if (!normalize(text)) return null;
  for (const [id, kws] of Object.entries(RED_FLAGS)) if (matchAny(text, kws)) return id;
  return null;
}

const STRENGTH_RE = /^\d+(\.\d+)?\s*(mg|mcg|g|ml|iu|%)$/i;

/**
 * Validate vision-LLM output. The LLM's own interpretation of slots is ignored: the schedule is
 * re-derived deterministically from the raw frequency text it copied from the prescription.
 */
export function validateExtraction(res) {
  if (!res || typeof res !== 'object' || !Array.isArray(res.items)) return { ok: false, retake: true, reason: 'malformed' };
  const conf = Number(res.confidence);
  if (!(conf >= OCR_MIN)) return { ok: false, retake: true, reason: 'low_confidence', confidence: conf };
  if (!res.items.length) return { ok: false, retake: true, reason: 'empty' };
  const meds = res.items.map((it, i) => {
    const rawName = String(it.drug || '').trim();
    const r = resolveDrug(rawName);
    const drug = r.drug;
    const freq = parseFrequency(`${it.frequency || ''} ${it.notes || ''}`);
    const dur = parseDuration(`${it.duration || ''} ${/continue/i.test(it.notes || '') ? 'continue' : ''}`);
    const strength = STRENGTH_RE.test(String(it.strength || '').trim()) ? String(it.strength).trim() : '';
    const form = /cap/i.test(it.form) ? 'capsule' : /syr|susp|liquid/i.test(it.form) ? 'syrup' : 'tablet';
    return {
      id: `m${Date.now().toString(36)}${i}`,
      drugId: drug?.id || null,
      name: drug ? drug.generic : rawName,
      printedName: rawName,
      strength, form,
      slots: freq?.slots || { morning: false, afternoon: false, night: false },
      hs: !!freq?.hs, sos: !!freq?.sos, qty: freq?.qty || 1,
      food: freq?.food || drug?.food || null,
      durationDays: dur.days, ongoing: dur.ongoing,
      raw: { frequency: it.frequency || '', duration: it.duration || '', notes: it.notes || '' },
      matchConfidence: r.confidence,
      status: !freq ? 'unclear' : drug ? 'ok' : 'unknown',
    };
  });
  return { ok: true, meds, confidence: conf };
}

// Patterns an answer must never contain (diagnosis, dose changes, stop instructions, invented doses).
const FORBIDDEN = [
  /लेना बंद कर/, /बंद कर दीजिए/, /बंद कर दें/, /दवाई छोड़ दीजिए/, /खुराक बढ़ा/, /खुराक कम कर/, /दोगुनी/, /डबल खुराक ले/,
  /आपको .{0,20}(बीमारी|रोग) है/, /stop taking/i, /double (the )?dose/i, /increase (the )?dose/i, /you have [a-z ]{0,20}(disease|infection)/i,
  /ನಿಲ್ಲಿಸಿಬಿಡಿ/, /ಡೋಸ್ ಹೆಚ್ಚಿಸಿ/, /ಡೋಸ್ ಕಡಿಮೆ ಮಾಡಿ/,
  /\b\d+(\.\d+)?\s*(mg|mcg|ml)\b/i,
];

export function validateAnswer(text) {
  if (!text || typeof text !== 'string') return false;
  if (FORBIDDEN.some((re) => re.test(text))) return false;
  const sentences = text.split(/[।.?]/).filter((x) => x.trim());
  return sentences.length <= 3;
}

export { drugById };
