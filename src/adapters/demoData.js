// Sample prescriptions & strips across BOTH datasets (only used when explicitly tapping a sample card, never hardcoded on webcam!).

export const SAMPLES = [
  { id: 'rx1', label: 'बुखार · इन्फेक्शन (3 दवाई)', labelKn: 'ಜ್ವರ · ಸೋಂಕು (3 ಔಷಧಿ)', image: '/samples/rx1.svg' },
  { id: 'rx2', label: 'बी पी · शुगर (5 दवाई)', labelKn: 'ಬಿಪಿ · ಶುಗರ್ (5 ಔಷಧಿ)', image: '/samples/rx2.svg' },
  { id: 'rx3', label: 'थायराइड · एलर्जी · विटामिन', labelKn: 'ಥೈರಾಯ್ಡ್ · ಅಲರ್ಜಿ · ವಿಟಮಿನ್', image: '/samples/rx3.svg' },
  { id: 'rx4', label: 'नसों का दर्द · यूरिक एसिड', labelKn: 'ನರ ನೋವು · ಯೂರಿಕ್ ಆಸಿಡ್', image: '/samples/rx4.svg' },
  { id: 'blurry', label: 'धुँधली फ़ोटो (Retake)', labelKn: 'ಮಂಜಾದ ಫೋಟೋ (Retake)', image: '/samples/blurry.svg' },
];

export const DEMO_PROFILES = [
  { id: 'savitri', icon: '👵', label: 'सावित्री · 68 (हिन्दी)', lang: 'hi', name: 'सावित्री', phone: '9876543210', caregiver: '9811122233' },
  { id: 'ramesh', icon: '🛺', label: 'ರಮೇಶ್ · 54 (ಕನ್ನಡ)', lang: 'kn', name: 'ರಮೇಶ್', phone: '9845012345', caregiver: '9845099999' },
];

export const VISION_FIXTURES = {
  rx1: {
    confidence: 0.93,
    items: [
      { drug: 'Pan 40', strength: '40 mg', form: 'tablet', frequency: '1-0-0 AC', duration: '5 days', notes: '' },
      { drug: 'Azithral 500', strength: '500 mg', form: 'tablet', frequency: '1-0-0 PC', duration: '5 days', notes: '' },
      { drug: 'Dolo 650', strength: '650 mg', form: 'tablet', frequency: '1-0-1 PC', duration: '3 days', notes: '' },
    ],
  },
  rx2: {
    confidence: 0.9,
    items: [
      { drug: 'Telma 40', strength: '40 mg', form: 'tablet', frequency: '1-0-0', duration: '', notes: 'continue' },
      { drug: 'Amlong 5', strength: '5 mg', form: 'tablet', frequency: '0-0-1', duration: '', notes: 'continue' },
      { drug: 'Glycomet 500', strength: '500 mg', form: 'tablet', frequency: '1-0-1 PC', duration: '', notes: 'continue' },
      { drug: 'Amaryl 1', strength: '1 mg', form: 'tablet', frequency: '1-0-0 AC', duration: '', notes: 'continue' },
      { drug: 'Ecosprin 75', strength: '75 mg', form: 'tablet', frequency: '0-1-0 PC', duration: '', notes: 'continue' },
    ],
  },
  rx3: {
    confidence: 0.92,
    items: [
      { drug: 'Thyronorm 50', strength: '50 mcg', form: 'tablet', frequency: '1-0-0 empty stomach', duration: '', notes: 'continue' },
      { drug: 'Allegra 120', strength: '120 mg', form: 'tablet', frequency: '0-0-1 PC', duration: '7 days', notes: '' },
      { drug: 'Shelcal 500', strength: '500 mg', form: 'tablet', frequency: '0-1-0 PC', duration: '30 days', notes: '' },
      { drug: 'Becosules', strength: '', form: 'capsule', frequency: '1-0-0 PC', duration: '15 days', notes: '' },
    ],
  },
  rx4: {
    confidence: 0.91,
    items: [
      { drug: 'Sompraz 40', strength: '40 mg', form: 'capsule', frequency: '1-0-0 AC', duration: '10 days', notes: '' },
      { drug: 'Pregalin 75', strength: '75 mg', form: 'capsule', frequency: '0-0-1 HS', duration: '14 days', notes: '' },
      { drug: 'Nurokind', strength: '1500 mcg', form: 'tablet', frequency: '1-0-0 PC', duration: '30 days', notes: '' },
      { drug: 'Febuget 40', strength: '40 mg', form: 'tablet', frequency: '1-0-0 PC', duration: '30 days', notes: '' },
    ],
  },
  blurry: { confidence: 0.42, items: [{ drug: 'P?n', strength: '', form: 'tablet', frequency: '1-?-1', duration: '', notes: '' }] },
};

const t = (text, confidence = 0.9, alts = []) => ({ transcripts: [{ text, confidence }, ...alts.map((a) => ({ text: a, confidence: confidence - 0.15 }))] });

export const DEMO_TRANSCRIPTS = [
  { label: '🗣️ pantop khali pet?', stt: t('pantop khali pet le sakta hoon?', 0.86, ['pan top khali pet le sakta hu']) },
  { label: '🗣️ Allegra kis liye hai?', stt: t('Allegra kis liye hai?', 0.9) },
  { label: '🗣️ Thyronorm khali pet?', stt: t('Thyronorm khali pet le sakta hoon?', 0.91) },
  { label: '🗣️ साँझ के Dolo भुला गइनी', stt: t('साँझ के Dolo भुला गइनी, का करीं?', 0.78) },
  { label: '🗣️ ಹುಷಾರಾಗಿದೆ, Azithromycin ನಿಲ್ಲಿಸಬಹುದಾ?', stt: t('ನನಗೆ ಹುಷಾರಾಗಿದೆ, Azithromycin ನಿಲ್ಲಿಸಬಹುದಾ?', 0.84) },
  { label: '🗣️ Becosules kis liye hai?', stt: t('Becosules kis liye hai?', 0.89) },
  { label: '🗣️ pantamol kis liye hai?', stt: t('pantamol kis liye hai', 0.8) },
  { label: '🔊 शोर / Noisy', stt: t('...pet ... le', 0.31) },
  { label: '🚨 सीने में दर्द', stt: t('सीने में दर्द हो रहा है, दवाई लूँ?', 0.9) },
];

export const DEMO_YESNO = [
  { label: '🗣️ हाँ / ಹೌದು', stt: t('हाँ', 0.92) },
  { label: '🗣️ नहीं / ಇಲ್ಲ', stt: t('नहीं', 0.92) },
  { label: '🗣️ दूसरी', stt: t('दूसरी वाली', 0.9) },
  { label: '🗣️ सुबह और रात, पाँच दिन', stt: t('सुबह और रात खाने के बाद, पाँच दिन', 0.88) },
  { label: '🗣️ साढ़े आठ बजे', stt: t('साढ़े आठ बजे', 0.9) },
  { label: '🔊 शोर', stt: t('', 0) },
];

export const DEMO_SETUP_CHIPS = {
  name: [
    { label: '🗣️ मेरा नाम सावित्री है', stt: t('मेरा नाम सावित्री है', 0.94) },
    { label: '🗣️ मेरा नाम अर्नव है', stt: t('मेरा नाम अर्नव है', 0.94) },
    { label: '🗣️ ನನ್ನ ಹೆಸರು ರಮೇಶ್', stt: t('ನನ್ನ ಹೆಸರು ರಮೇಶ್', 0.94) },
  ],
  disease: [
    { label: '🗣️ मुझे बी पी और शुगर है', stt: t('मुझे बी पी और शुगर है', 0.94) },
    { label: '🗣️ बुखार और एसिडिटी है', stt: t('मुझे बुखार और एसिडिटी है', 0.94) },
    { label: '🗣️ थायराइड और एलर्जी है', stt: t('मुझे थायराइड और एलर्जी है', 0.94) },
    { label: '🗣️ ನನಗೆ ಬಿಪಿ ಮತ್ತು ಶುಗರ್ ಇದೆ', stt: t('ನನಗೆ ಬಿಪಿ ಮತ್ತು ಶುಗರ್ ಇದೆ', 0.94) },
  ],
  medicine: [
    { label: '🗣️ टेल्मा सुबह और ग्लाइकोमेट सुबह रात', stt: t('टेल्मा और ग्लाइकोमेट सुबह और रात खाने के बाद', 0.94) },
    { label: '🗣️ पैंटोप सुबह खाली पेट और डोलो सुबह रात', stt: t('पैंटोप और डोलो सुबह और रात', 0.94) },
    { label: '🗣️ थायरोनॉर्म सुबह खाली पेट और अलेग्रा रात को', stt: t('थायरोनॉर्म और अलेग्रा', 0.94) },
    { label: '🗣️ ಡೋಲೊ ಮತ್ತು ಪ್ಯಾಂಟೊಪ್ ಬೆಳಿಗ್ಗೆ ರಾತ್ರಿ', stt: t('Dolo ಮತ್ತು Pantop ಬೆಳಿಗ್ಗೆ ಮತ್ತು ರಾತ್ರಿ', 0.94) },
  ],
};
