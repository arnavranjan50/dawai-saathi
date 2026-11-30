// Parses spoken patient name, health condition(s)/disease(s), and medicine(s) in Hindi, Kannada, and Hinglish
// to dynamically configure the entire Dawai Saathi app around the patient!
import { normalize, matchAny, phoneticKey } from './text.js';
import { ALL_DRUGS, nameScore } from './fuzzy.js';
import { CURATED_SEARCH } from './scriptSearchShim.js';
import { parseSpokenName, parseSpokenSchedule, detectLang } from './assistant.js';
import { detectRedFlag } from './safety.js';
import { toNativeScript } from './scriptNames.js';

export const DISEASE_MAP = [
  {
    id: 'bp',
    icon: '❤️',
    theme: '#be123c',
    bg: '#fff1f2',
    hi: 'बी पी (उच्च रक्तचाप)',
    kn: 'ಬಿಪಿ (ರಕ್ತದೊತ್ತಡ)',
    careHi: 'बी पी की दवाई रोज़ एक ही समय पर लें। डॉक्टर से पूछे बिना दवाई बंद न करें।',
    careKn: 'ಬಿಪಿ ಔಷಧಿಯನ್ನು ಪ್ರತಿದಿನ ಒಂದೇ ಸಮಯಕ್ಕೆ ತೆಗೆದುಕೊಳ್ಳಿ. ವೈದ್ಯರನ್ನು ಕೇಳದೆ ನಿಲ್ಲಿಸಬೇಡಿ.',
    keywords: ['बी पी', 'बीपी', 'ब्लड प्रेशर', 'रक्तचाप', 'हाई बीपी', 'bp', 'blood pressure', 'high bp', 'hypertension', 'ಬಿಪಿ', 'ರಕ್ತದೊತ್ತಡ'],
  },
  {
    id: 'sugar',
    icon: '🩸',
    theme: '#0369a1',
    bg: '#f0f9ff',
    hi: 'शुगर (मधुमेह)',
    kn: 'ಶುಗರ್ (ಮಧುಮೇಹ)',
    careHi: 'शुगर की दवाई खाने के नियम के अनुसार समय पर लें। चक्कर या पसीना आए तो मीठा लें और डॉक्टर को बताएँ।',
    careKn: 'ಶುಗರ್ ಔಷಧಿಯನ್ನು ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ತೆಗೆದುಕೊಳ್ಳಿ. ಬೆವರು ಅಥವಾ ತಲೆ ಸುತ್ತಿದರೆ ಸಿಹಿ ತಿನ್ನಿ ಮತ್ತು ವೈದ್ಯರಿಗೆ ತಿಳಿಸಿ.',
    keywords: ['शुगर', 'शूगर', 'मधुमेह', 'डायबिटीज', 'डायबिटीज़', 'sugar', 'diabetes', 'diabetic', 'ಶುಗರ್', 'ಮಧುಮೇಹ', 'ಸಕ್ಕರೆ ಕಾಯಿಲೆ'],
  },
  {
    id: 'fever_pain',
    icon: '🌡️',
    theme: '#c2410c',
    bg: '#fff7ed',
    hi: 'बुखार और बदन दर्द',
    kn: 'ಜ್ವರ ಮತ್ತು ಮೈ ಕೈ ನೋವು',
    careHi: 'बुखार की दवाई तय अंतराल पर ही लें, तय मात्रा से ज़्यादा न लें और खूब पानी पिएँ।',
    careKn: 'ಜ್ವರದ ಔಷಧಿಯನ್ನು ನಿಗದಿತ ಸಮಯಕ್ಕೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ ಮತ್ತು ಸಾಕಷ್ಟು ನೀರು ಕುಡಿಯಿರಿ.',
    keywords: ['बुखार', 'ताप', 'फीवर', 'सिर दर्द', 'सर दर्द', 'बदन दर्द', 'fever', 'bukhar', 'bukhaar', 'headache', 'body ache', 'ಜ್ವರ', 'ತಲೆನೋವು', 'ಮೈ ಕೈ ನೋವು', 'jvara'],
  },
  {
    id: 'acidity',
    icon: '🔥',
    theme: '#b45309',
    bg: '#fffbeb',
    hi: 'एसिडिटी और गैस',
    kn: 'ಆಸಿಡಿಟಿ ಮತ್ತು ಗ್ಯಾಸ್',
    careHi: 'एसिडिटी की दवाई सुबह खाने से आधा घंटा पहले लेने पर सबसे अच्छा काम करती है।',
    careKn: 'ಆಸಿಡಿಟಿ ಔಷಧಿಯನ್ನು ಬೆಳಿಗ್ಗೆ ಊಟಕ್ಕೆ ಅರ್ಧ ಗಂಟೆ ಮೊದಲು ತೆಗೆದುಕೊಳ್ಳುವುದು ಉತ್ತಮ.',
    keywords: ['एसिडिटी', 'गैस', 'जलन', 'खट्टी डकार', 'पेट में गैस', 'acidity', 'gas', 'gastric', 'heartburn', 'ಆಸಿಡಿಟಿ', 'ಗ್ಯಾಸ್', 'ಹೊಟ್ಟೆ ಉರಿ'],
  },
  {
    id: 'infection',
    icon: '🦠',
    theme: '#0f766e',
    bg: '#f0fdfa',
    hi: 'इन्फेक्शन (संक्रमण)',
    kn: 'ಸೋಂಕು (ಇನ್ಫೆಕ್ಷನ್)',
    careHi: 'एंटीबायोटिक दवाई का पूरा कोर्स खत्म कीजिए, तबीयत ठीक लगने लगे तब भी बीच में न छोड़ें।',
    careKn: 'ಆಂಟಿಬಯೋಟಿಕ್ ಕೋರ್ಸ್ ಪೂರ್ತಿ ಮುಗಿಸಿ, ಹುಷಾರಾದರೂ ಮಧ್ಯದಲ್ಲಿ ನಿಲ್ಲಿಸಬೇಡಿ.',
    keywords: ['इन्फेक्शन', 'इंफेक्शन', 'संक्रमण', 'गले में खराश', 'infection', 'antibiotic', 'bacterial', 'throat infection', 'ಸೋಂಕು', 'ಇನ್ಫೆಕ್ಷನ್'],
  },
  {
    id: 'cold_cough',
    icon: '🍵',
    theme: '#0d9488',
    bg: '#f0fdfa',
    hi: 'सर्दी, खांसी और जुकाम',
    kn: 'ಶೀತ ಮತ್ತು ಕೆಮ್ಮು',
    careHi: 'खांसी-जुकाम की कुछ दवाइयों से हल्की नींद आ सकती है। गुनगुना पानी पिएँ।',
    careKn: 'ಶೀತ-ಕೆಮ್ಮಿನ ಔಷಧಿಯಿಂದ ಸ್ವಲ್ಪ ನಿದ್ದೆ ಬರಬಹುದು. ಬೆಚ್ಚಗಿನ ನೀರು ಕುಡಿಯಿರಿ.',
    keywords: ['खांसी', 'खाँसी', 'सर्दी', 'जुकाम', 'ज़ुकाम', 'बलगम', 'cough', 'cold', 'khansi', 'zukam', 'ಶೀತ', 'ಕೆಮ್ಮು', 'ನೆಗಡಿ', 'kemmu'],
  },
  {
    id: 'allergy',
    icon: '🤧',
    theme: '#7c3aed',
    bg: '#f5f3ff',
    hi: 'एलर्जी और छींक',
    kn: 'ಅಲರ್ಜಿ ಮತ್ತು ಸೀನು',
    careHi: 'एलर्जी की दवाई से नींद या सुस्ती आ सकती है, वाहन चलाते समय सावधानी रखें।',
    careKn: 'ಅಲರ್ಜಿ ಔಷಧಿಯಿಂದ ನಿದ್ದೆ ಬರಬಹುದು, ವಾಹನ ಚಲಾಯಿಸುವಾಗ ಎಚ್ಚರವಿರಲಿ.',
    keywords: ['एलर्जी', 'छींक', 'खुजली', 'allergy', 'sneezing', 'itching', 'ಅಲರ್ಜಿ', 'ಸೀನು', 'ತುರಿಕೆ'],
  },
  {
    id: 'thyroid',
    icon: '🦋',
    theme: '#6d28d9',
    bg: '#f5f3ff',
    hi: 'थायराइड',
    kn: 'ಥೈರಾಯ್ಡ್',
    careHi: 'थायराइड की गोली रोज़ सुबह खाली पेट लें और उसके ३० मिनट बाद ही चाय या नाश्ता करें।',
    careKn: 'ಥೈರಾಯ್ಡ್ ಮಾತ್ರೆಯನ್ನು ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ ತೆಗೆದುಕೊಳ್ಳಿ, 30 ನಿಮಿಷ ನಂತರ ತಿಂಡಿ ತಿನ್ನಿ.',
    keywords: ['थायराइड', 'थायरॉयड', 'thyroid', 'ಥೈರಾಯ್ಡ್'],
  },
  {
    id: 'pain',
    icon: '🦵',
    theme: '#9a3412',
    bg: '#fff7ed',
    hi: 'जोड़ों और मांसपेशियों का दर्द',
    kn: 'ಕೀಲು ಮತ್ತು ಸ್ನಾಯು ನೋವು',
    careHi: 'दर्द की गोली हमेशा खाने के बाद ही लें, खाली पेट लेने से पेट में जलन हो सकती है।',
    careKn: 'ನೋವಿನ ಮಾತ್ರೆಯನ್ನು ಯಾವಾಗಲೂ ಊಟದ ನಂತರವೇ ತೆಗೆದುಕೊಳ್ಳಿ, ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ ಬೇಡ.',
    keywords: ['घुटने में दर्द', 'जोड़ों का दर्द', 'कमर दर्द', 'दर्द', 'सूजन', 'joint pain', 'knee pain', 'back pain', 'arthritis', 'ಮಂಡಿ ನೋವು', 'ಕೀಲು ನೋವು', 'ಬೆನ್ನು ನೋವು', 'ನೋವು'],
  },
  {
    id: 'nerve_pain',
    icon: '⚡',
    theme: '#4338ca',
    bg: '#eef2ff',
    hi: 'नसों का दर्द और झुनझुनी',
    kn: 'ನರಗಳ ನೋವು',
    careHi: 'नसों की दवाई रात को समय पर लें; इससे हल्की नींद या चक्कर आ सकता है, धीरे उठें।',
    careKn: 'ನರಗಳ ಔಷಧಿಯನ್ನು ಸಮಯಕ್ಕೆ ತೆಗೆದುಕೊಳ್ಳಿ; ನಿಧಾನವಾಗಿ ಎದ್ದೇಳಿ.',
    keywords: ['नस', 'नसों', 'झुनझुनी', 'सुन्न', 'nerve', 'neuropathy', 'tingling', 'ನರ', 'ನರಗಳ ನೋವು'],
  },
  {
    id: 'cholesterol',
    icon: '🫀',
    theme: '#b91c1c',
    bg: '#fef2f2',
    hi: 'कोलेस्ट्रॉल',
    kn: 'ಕೊಲೆಸ್ಟ್ರಾಲ್',
    careHi: 'कोलेस्ट्रॉल की दवाई रोज़ रात को नियमित रूप से लें और तला-भुना कम खाएँ।',
    careKn: 'ಕೊಲೆಸ್ಟ್ರಾಲ್ ಔಷಧಿಯನ್ನು ಪ್ರತಿದಿನ ತಪ್ಪದೆ ತೆಗೆದುಕೊಳ್ಳಿ.',
    keywords: ['कोलेस्ट्रॉल', 'चर्बी', 'cholesterol', 'lipid', 'ಕೊಲೆಸ್ಟ್ರಾಲ್'],
  },
  {
    id: 'heart',
    icon: '❤️‍🩹',
    theme: '#9f1239',
    bg: '#fff1f2',
    hi: 'दिल की देखभाल',
    kn: 'ಹೃದಯದ ಆರೈಕೆ',
    careHi: 'दिल और खून पतला करने की दवाई कभी भी डॉक्टर से पूछे बिना बंद न करें।',
    careKn: 'ಹೃದಯದ ಔಷಧಿಯನ್ನು ವೈದ್ಯರ ಸಲಹೆಯಿಲ್ಲದೆ ಎಂದಿಗೂ ನಿಲ್ಲಿಸಬೇಡಿ.',
    keywords: ['दिल', 'हार्ट', 'heart', 'cardiac', 'ಹೃದಯ'],
  },
  {
    id: 'vitamins',
    icon: '🍊',
    theme: '#d97706',
    bg: '#fffbeb',
    hi: 'कमज़ोरी और विटामिन',
    kn: 'ಸುಸ್ತು ಮತ್ತು ವಿಟಮಿನ್',
    careHi: 'विटामिन और ताकत की गोली खाने के बाद लेने से शरीर में अच्छे से लगती है।',
    careKn: 'ವಿಟಮಿನ್ ಮಾತ್ರೆಗಳನ್ನು ಊಟದ ನಂತರ ತೆಗೆದುಕೊಳ್ಳಿ.',
    keywords: ['विटामिन', 'ताकत', 'कमज़ोरी', 'कमजोरी', 'चक्कर', 'खून की कमी', 'vitamin', 'weakness', 'iron', 'calcium', 'ವಿಟಮಿನ್', 'ಶಕ್ತಿ', 'ಸುಸ್ತು', 'ರಕ್ತಹೀನತೆ'],
  },
];

export const getDiseaseById = (id) => DISEASE_MAP.find((d) => d.id === id) || null;

/** Detect all health conditions / diseases mentioned in spoken Hindi, Kannada, or Hinglish text. */
export function extractSpokenDiseases(text = '') {
  if (!normalize(text)) return [];
  const found = [];
  for (const d of DISEASE_MAP) {
    if (matchAny(text, d.keywords)) found.push(d.id);
  }
  return found;
}

/** Extract ALL medicines mentioned in a spoken Hindi, Kannada, or Hinglish utterance across the 120+ Indian dataset. */
export function extractSpokenMedicines(text = '') {
  const norm = normalize(text);
  if (!norm) return [];
  const words = norm.replace(/[0-9]/g, ' ').split(' ').filter((w) => w.length >= 3);
  const bigrams = [];
  for (let i = 0; i < words.length - 1; i++) bigrams.push(`${words[i]} ${words[i + 1]}`);
  const tokens = [...words, ...bigrams];

  const matched = new Map();

  for (const drug of ALL_DRUGS) {
    const aliases = [drug.generic, ...drug.brands, ...(CURATED_SEARCH[drug.id] || [])];
    let bestScore = 0;
    let matchedAlias = drug.generic;

    for (const alias of aliases) {
      const cleanAlias = normalize(alias).replace(/\b\d+\b/g, '').trim();
      if (cleanAlias.length < 3) continue;
      if ((' ' + norm + ' ').includes(' ' + cleanAlias + ' ')) {
        bestScore = 0.98;
        matchedAlias = alias;
        break;
      }
      const ak = phoneticKey(cleanAlias);
      for (const tok of tokens) {
        if (ak.length <= 3) continue;
        const sc = nameScore(tok, cleanAlias);
        if (sc > bestScore) {
          bestScore = sc;
          matchedAlias = alias;
        }
      }
    }

    if (bestScore >= 0.78) {
      matched.set(drug.id, { drug, score: bestScore, matchedAlias });
    }
  }

  return [...matched.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.drug);
}

/** Build ready-to-use medicine schedule items from spoken drugs + any spoken timing (defaulting safely to morning + drug food rule). */
export function buildStartupMedItems(drugs, spokenText = '', startDayMs = Date.now()) {
  const spokenSched = parseSpokenSchedule(spokenText);
  return drugs.map((drug, idx) => {
    const defaultSlots =
      drug.food === 'empty'
        ? { morning: true, afternoon: false, night: false }
        : drug.purpose === 'cholesterol' || drug.purpose === 'nerve_pain' || drug.purpose === 'calm_sleep'
          ? { morning: false, afternoon: false, night: true }
          : { morning: true, afternoon: false, night: false };

    const slots = spokenSched?.slots || defaultSlots;
    const food = spokenSched?.food || drug.food || 'after';
    const durationDays = spokenSched?.durationDays || (drug.antibiotic ? 5 : null);
    const ongoing = !durationDays;

    return {
      id: `m${Date.now().toString(36)}${idx}`,
      drugId: drug.id,
      name: drug.generic,
      printedName: drug.brands[0] || drug.generic,
      strength: '',
      form: 'tablet',
      slots,
      hs: !!spokenSched?.hs,
      sos: !!spokenSched?.sos,
      qty: 1,
      food,
      durationDays,
      ongoing,
      startDay: startDayMs,
      raw: { frequency: '', duration: '', notes: 'spoken-startup' },
      matchConfidence: 1,
      status: 'ok',
    };
  });
}

/** High-level parser for any startup utterance: checks red flags first, detects native language, name, diseases, and medicines. */
export function analyzeStartupSpeech(text = '', fallbackLang = 'hi') {
  const redFlag = detectRedFlag(text);
  const lang = detectLang(text) || fallbackLang;
  if (redFlag) return { redFlag, lang };
  const name = parseSpokenName(text);
  const nativeName = name ? toNativeScript(name, lang) : null;
  const diseases = extractSpokenDiseases(text);
  const drugs = extractSpokenMedicines(text);
  // Also infer condition from recognized drugs if the patient only named the medicine
  const inferredDiseases = [...new Set([...diseases, ...drugs.map((d) => d.purpose).filter((p) => getDiseaseById(p))])];
  return {
    redFlag: null,
    lang,
    name: nativeName || name,
    diseases: inferredDiseases,
    drugs,
  };
}
