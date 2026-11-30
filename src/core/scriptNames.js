// Native-script medicine name localization (Hindi देवनागरी + Kannada ಕನ್ನಡ).
// Curated names for common medicines + automatic phonetic Latin -> Devanagari / Kannada script conversion
// so EVERY medicine name (generic or brand) displays in the patient's own language script!

const CURATED = {
  pantoprazole: { hi: 'पैंटोप्रेज़ोल', kn: 'ಪ್ಯಾಂಟೊಪ್ರಜೋಲ್' },
  omeprazole: { hi: 'ओमेप्रेज़ोल', kn: 'ಒಮೆಪ್ರಜೋಲ್' },
  rabeprazole: { hi: 'रेबेप्रेज़ोल', kn: 'ರಬೆಪ್ರಜೋಲ್' },
  esomeprazole: { hi: 'एसोमेप्रेज़ोल', kn: 'ಎಸೊಮೆಪ್ರಜೋಲ್' },
  famotidine: { hi: 'फैमोटिडिन', kn: 'ಫ್ಯಾಮೊಟಿಡಿನ್' },
  domperidone: { hi: 'डोमपेरिडोन', kn: 'ಡೊಂಪೆರಿಡೋನ್' },
  ondansetron: { hi: 'ओन्डेनसेट्रॉन', kn: 'ಒಂಡಾನ್ಸೆಟ್ರಾನ್' },
  paracetamol: { hi: 'पैरासिटामोल', kn: 'ಪ್ಯಾರಾಸಿಟಮಾಲ್' },
  ibuprofen: { hi: 'आइबुप्रोफेन', kn: 'ಐಬುಪ್ರೊಫೆನ್' },
  diclofenac: { hi: 'डाइक्लोफेनाक', kn: 'ಡೈಕ್ಲೋಫೆನಾಕ್' },
  aceclofenac: { hi: 'एसेक्लोफेनाक', kn: 'ಅಸೆಕ್ಲೋಫೆನಾಕ್' },
  naproxen: { hi: 'नैप्रोक्सेन', kn: 'ನ್ಯಾಪ್ರೊಕ್ಸೆನ್' },
  etoricoxib: { hi: 'एटोरिकॉक्सिब', kn: 'ಎಟೊರಿಕಾಕ್ಸಿಬ್' },
  mefenamic: { hi: 'मेफेनैमिक एसिड', kn: 'ಮೆಫೆನಾಮಿಕ್ ಆಸಿಡ್' },
  drotaverine: { hi: 'ड्रोटावेरिन', kn: 'ಡ್ರೊಟಾವೆರಿನ್' },
  dicyclomine: { hi: 'डाइसाइक्लोमीन', kn: 'ಡೈಸೈಕ್ಲೋಮೈನ್' },
  tramadol_pcm: { hi: 'ट्रामाडोल + पैरासिटामोल', kn: 'ಟ್ರಾಮಾಡಾಲ್ + ಪ್ಯಾರಾಸಿಟಮಾಲ್' },
  thiocolchicoside: { hi: 'थायोकोल्चिकोसाइड + एसेक्लोफेनाक', kn: 'ಥಯೋಕಾಲ್ಚಿಕೊಸೈಡ್ + ಅಸೆಕ್ಲೋಫೆನಾಕ್' },
  pregabalin: { hi: 'प्रीगैबलिन', kn: 'ಪ್ರಿಗಾಬಲಿನ್' },
  gabapentin: { hi: 'गैबापेंटिन', kn: 'ಗಬಾಪೆಂಟಿನ್' },
  methylcobalamin: { hi: 'मिथाइलकोबालामिन (विटामिन बी-१२)', kn: 'ಮೀಥೈಲ್ಕೊಬಾಲಮಿನ್ (ವಿಟಮಿನ್ ಬಿ-12)' },
  sumatriptan: { hi: 'सुमाट्रिप्टान', kn: 'ಸುಮಾಟ್ರಿಪ್ಟಾನ್' },
  allopurinol: { hi: 'एलोप्यूरिनॉल', kn: 'ಅಲೋಪ್ಯುರಿನಾಲ್' },
  febuxostat: { hi: 'फेबुक्सोस्टैट', kn: 'ಫೆಬುಕ್ಸೊಸ್ಟಾಟ್' },
  azithromycin: { hi: 'एज़िथ्रोमाइसिन', kn: 'ಅಜಿಥ್ರೊಮೈಸಿನ್' },
  amoxicillin: { hi: 'एमोक्सिसिलिन', kn: 'ಅಮೋಕ್ಸಿಸಿಲಿನ್' },
  amoxiclav: { hi: 'एमोक्सिसिलिन + क्लैवुलैनिक', kn: 'ಅಮೋಕ್ಸಿಸಿಲಿನ್ + ಕ್ಲಾವುಲಾನಿಕ್' },
  ciprofloxacin: { hi: 'सिप्रोफ्लोक्सासिन', kn: 'ಸಿಪ್ರೊಫ್ಲಾಕ್ಸಾಸಿನ್' },
  ofloxacin: { hi: 'ओफ्लोक्सासिन', kn: 'ಆಫ್ಲಾಕ್ಸಾಸಿನ್' },
  levofloxacin: { hi: 'लिवोफ्लोक्सासिन', kn: 'ಲಿವೊಫ್ಲಾಕ್ಸಾಸಿನ್' },
  norfloxacin: { hi: 'नॉरफ्लोक्सासिन', kn: 'ನಾರ್ಫ್ಲಾಕ್ಸಾಸಿನ್' },
  cefixime: { hi: 'सेफिक्सिम', kn: 'ಸೆಫಿಕ್ಸಿಮ್' },
  cefuroxime: { hi: 'सेफ्यूरोक्साइम', kn: 'ಸೆಫ್ಯುರೊಕ್ಸಿಮ್' },
  cefpodoxime: { hi: 'सेफपोडोक्साइम', kn: 'ಸೆಫ್ಪೊಡೊಕ್ಸಿಮ್' },
  cephalexin: { hi: 'सेफालेक्सिन', kn: 'ಸೆಫಾಲೆಕ್ಸಿನ್' },
  metronidazole: { hi: 'मेट्रोनिडाज़ोल', kn: 'ಮೆಟ್ರೊನಿಡಾಜೋಲ್' },
  doxycycline: { hi: 'डॉक्सीसाइक्लिन', kn: 'ಡಾಕ್ಸಿಸೈಕ್ಲಿನ್' },
  linezolid: { hi: 'लिनेज़ोलिड', kn: 'ಲಿನೆಜೊಲಿಡ್' },
  clindamycin: { hi: 'क्लिंडामाइसिन', kn: 'ಕ್ಲಿಂಡಾಮೈಸಿನ್' },
  nitrofurantoin: { hi: 'नाइट्रोफ्यूरैंटोइन', kn: 'ನೈಟ್ರೊಫ್ಯುರಾಂಟೊಯಿನ್' },
  fluconazole: { hi: 'फ्लुकोनाज़ोल', kn: 'ಫ್ಲುಕೊನಾಜೋಲ್' },
  itraconazole: { hi: 'इट्राकोनाज़ोल', kn: 'ಇಟ್ರಾಕೊನಾಜೋಲ್' },
  acyclovir: { hi: 'एसाइक्लोविर', kn: 'ಅಸೈಕ್ಲೋವಿರ್' },
  albendazole: { hi: 'अल्बेंडाज़ोल', kn: 'ಅಲ್ಬೆಂಡಜೋಲ್' },
  ivermectin: { hi: 'आइवरमेक्टिन', kn: 'ಐವರ್ಮೆಕ್ಟಿನ್' },
  cetirizine: { hi: 'सेटिरिज़िन', kn: 'ಸೆಟಿರಿಜಿನ್' },
  levocetirizine: { hi: 'लिवोसेटिरिज़िन', kn: 'ಲಿವೊಸೆಟಿರಿಜಿನ್' },
  fexofenadine: { hi: 'फेक्सोफेनाडिन (अलेग्रा)', kn: 'ಫೆಕ್ಸೊಫೆನಾಡಿನ್ (ಅಲೆಗ್ರಾ)' },
  chlorpheniramine: { hi: 'क्लोरफेनिरामिन', kn: 'ಕ್ಲೋರ್ಫೆನಿರಾಮೈನ್' },
  sinarest: { hi: 'सिनारेस्ट (सर्दी-ज़ुकाम)', kn: 'ಸಿನಾರೆಸ್ಟ್ (ಶೀತ-ಜ್ವರ)' },
  dextromethorphan: { hi: 'खांसी का सिरप (डेक्सट्रोमेथॉर्फन)', kn: 'ಕೆಮ್ಮಿನ ಸಿರಪ್ (ಡೆಕ್ಸ್ಟ್ರೊಮೆಥಾರ್ಫಾನ್)' },
  ambroxol_ls: { hi: 'बलगम खांसी सिरप (एम्ब्रोक्सोल)', kn: 'ಕಫ ಕೆಮ್ಮಿನ ಸಿರಪ್ (ಆಂಬ್ರಾಕ್ಸಾಲ್)' },
  montelukast: { hi: 'मोंटेलुकास्ट', kn: 'ಮಾಂಟೆಲುಕಾಸ್ಟ್' },
  salbutamol: { hi: 'साल्बुटामोल (अस्थालिन)', kn: 'ಸಾಲ್ಬುಟಮಾಲ್ (ಅಸ್ಥಾಲಿನ್)' },
  budesonide: { hi: 'ब्यूडेसोनाइड इनहेलर', kn: 'ಬುಡೆಸೊನೈಡ್ ಇನ್ಹೇಲರ್' },
  fluticasone: { hi: 'फ्लुटिकासोन नेज़ल स्प्रे', kn: 'ಫ್ಲುಟಿಕಾಸೋನ್ ನೇಸಲ್ ಸ್ಪ್ರೇ' },
  amlodipine: { hi: 'अम्लोडिपिन', kn: 'ಅಮ್ಲೊಡಿಪಿನ್' },
  cilnidipine: { hi: 'सिल्निडिपिन', kn: 'ಸಿಲ್ನಿಡಿಪಿನ್' },
  telmisartan: { hi: 'टेल्मिसार्टन', kn: 'ಟೆಲ್ಮಿಸಾರ್ಟನ್' },
  losartan: { hi: 'लोसार्टन', kn: 'ಲೊಸಾರ್ಟನ್' },
  olmesartan: { hi: 'ओल्मेसार्टन', kn: 'ಒಲ್ಮೆಸಾರ್ಟನ್' },
  ramipril: { hi: 'रैमिप्रिल', kn: 'ರಾಮಿಪ್ರಿಲ್' },
  enalapril: { hi: 'एनालाप्रिल', kn: 'ಎನಾಲಪ್ರಿಲ್' },
  atenolol: { hi: 'एटेनोलोल', kn: 'ಅಟೆನೊಲಾಲ್' },
  metoprolol: { hi: 'मेटोप्रोलोल', kn: 'ಮೆಟೊಪ್ರೊಲಾಲ್' },
  nebivolol: { hi: 'नेबिवोलोल', kn: 'ನೆಬಿವೊಲಾಲ್' },
  bisoprolol: { hi: 'बिसोप्रोलोल', kn: 'ಬಿಸೊಪ್ರೊಲಾಲ್' },
  carvedilol: { hi: 'कार्वेडिलोल', kn: 'ಕಾರ್ವೆಡಿಲಾಲ್' },
  prazosin: { hi: 'प्राज़ोसिन', kn: 'ಪ್ರಾಜೊಸಿನ್' },
  hydrochlorothiazide: { hi: 'हाइड्रोक्लोरोथायाज़ाइड', kn: 'ಹೈಡ್ರೊಕ್ಲೋರೊಥಿಯಾಜೈಡ್' },
  chlorthalidone: { hi: 'क्लोरथैलिडोन', kn: 'ಕ್ಲೋರ್ಥಾಲಿಡೋನ್' },
  furosemide: { hi: 'फ्यूरोसेमाइड (लैसिक्स)', kn: 'ಫ್ಯುರೊಸೆಮೈಡ್ (ಲಾಸಿಕ್ಸ್)' },
  torsemide: { hi: 'टॉर्सेमाइड (डायटॉर)', kn: 'ಟಾರ್ಸೆಮೈಡ್ (ಡೈಟಾರ್)' },
  spironolactone: { hi: 'स्पाइरोनोलैक्टोन', kn: 'ಸ್ಪಿರೊನೊಲ್ಯಾಕ್ಟೋನ್' },
  metformin: { hi: 'मेटफ़ॉर्मिन', kn: 'ಮೆಟ್‌ಫಾರ್ಮಿನ್' },
  glimepiride: { hi: 'ग्लिमेपिराइड', kn: 'ಗ್ಲಿಮೆಪಿರೈಡ್' },
  gliclazide: { hi: 'ग्लिक्लाज़ाइड', kn: 'ಗ್ಲಿಕ್ಲಾಜೈಡ್' },
  sitagliptin: { hi: 'सिटाग्लिप्टिन', kn: 'ಸಿಟಾಗ್ಲಿಪ್ಟಿನ್' },
  vildagliptin: { hi: 'विल्डाग्लिप्टिन', kn: 'ವಿಲ್ಡಾಗ್ಲಿಪ್ಟಿನ್' },
  teneligliptin: { hi: 'टेनेलिग्लिप्टिन', kn: 'ಟೆನೆಲಿಗ್ಲಿಪ್ಟಿನ್' },
  linagliptin: { hi: 'लिनाग्लिप्टिन', kn: 'ಲಿನಾಗ್ಲಿಪ್ಟಿನ್' },
  dapagliflozin: { hi: 'डापाग्लिफ्लोज़िन', kn: 'ಡಾಪಾಗ್ಲಿಫ್ಲೋಜಿನ್' },
  empagliflozin: { hi: 'एम्पाग्लिफ्लोज़िन', kn: 'ಎಂಪಾಗ್ಲಿಫ್ಲೋಜಿನ್' },
  voglibose: { hi: 'वोग्लिबोज़', kn: 'ವೋಗ್ಲಿಬೋಸ್' },
  pioglitazone: { hi: 'पायोग्लिटाज़ोन', kn: 'ಪಿಯೋಗ್ಲಿಟಾಜೋನ್' },
  atorvastatin: { hi: 'एटोरवास्टेटिन', kn: 'ಅಟೊರ್ವಾಸ್ಟಾಟಿನ್' },
  rosuvastatin: { hi: 'रोसुवास्टेटिन', kn: 'ರೊಸುವಾಸ್ಟಾಟಿನ್' },
  fenofibrate: { hi: 'फेनोफाइब्रेट', kn: 'ಫೆನೊಫೈಬ್ರೇಟ್' },
  aspirin: { hi: 'एस्पिरिन (इकोस्प्रिन)', kn: 'ಆಸ್ಪಿರಿನ್ (ಇಕೋಸ್ಪ್ರಿನ್)' },
  clopidogrel: { hi: 'क्लोपिडोग्रेल', kn: 'ಕ್ಲೋಪಿಡೋಗ್ರೆಲ್' },
  nitroglycerin: { hi: 'नाइट्रोग्लिसरीन (सॉर्बिट्रेट)', kn: 'ನೈಟ್ರೋಗ್ಲಿಸರಿನ್ (ಸಾರ್ಬಿಟ್ರೇಟ್)' },
  trimethazidine: { hi: 'ट्राइमेथाज़िडीन', kn: 'ಟ್ರೈಮೆಥಾಜಿಡಿನ್' },
  levothyroxine: { hi: 'लिवोथायरॉक्सिन (थायरोनॉर्म)', kn: 'ಲಿವೊಥೈರಾಕ್ಸಿನ್ (ಥೈರೊನಾರ್ಮ್)' },
  carbimazole: { hi: 'कार्बिमाज़ोल', kn: 'ಕಾರ್ಬಿಮಜೋಲ್' },
  cholecalciferol: { hi: 'विटामिन डी-३', kn: 'ವಿಟಮಿನ್ ಡಿ-3' },
  calcium_d3: { hi: 'कैल्शियम + विटामिन डी-३', kn: 'ಕ್ಯಾಲ್ಸಿಯಂ + ವಿಟಮಿನ್ ಡಿ-3' },
  ferrous: { hi: 'आयरन (खून की गोली)', kn: 'ಐರನ್ (ಕಬ್ಬಿಣದ ಮಾತ್ರೆ)' },
  folic_acid: { hi: 'फोलिक एसिड', kn: 'ಫೋಲಿಕ್ ಆಸಿಡ್' },
  b_complex: { hi: 'विटामिन बी-कॉम्प्लेक्स (बीकोस्यूल्स)', kn: 'ವಿಟಮಿನ್ ಬಿ-ಕಾಂಪ್ಲೆಕ್ಸ್ (ಬಿಕೊಸ್ಯೂಲ್ಸ್)' },
  multivitamin: { hi: 'मल्टीविटामिन (ज़िंकोविट)', kn: 'ಮಲ್ಟಿವಿಟಮಿನ್ (ಜಿಂಕೋವಿಟ್)' },
  vitamin_c: { hi: 'विटामिन सी (लिम्सी)', kn: 'ವಿಟಮಿನ್ ಸಿ (ಲಿಮ್ಸಿ)' },
  zinc: { hi: 'ज़िंक गोली', kn: 'ಜಿಂಕ್ ಮಾತ್ರೆ' },
  sucralfate: { hi: 'सुक्रालफेट', kn: 'ಸುಕ್ರಾಲ್ಫೇಟ್' },
  antacid_gel: { hi: 'एंटासिड सिरप (डाइजीन / जेलुसिल)', kn: 'ಆಂಟಾಸಿಡ್ ಸಿರಪ್ (ಡೈಜೀನ್ / ಜೆಲುಸಿಲ್)' },
  lactulose: { hi: 'लैक्टुलोज़ सिरप (ड्यूफालैक)', kn: 'ಲ್ಯಾಕ್ಟುಲೋಸ್ ಸಿರಪ್ (ಡುಫಾಲಾಕ್)' },
  bisacodyl: { hi: 'बिसाकोडिल (डलकोलैक्स)', kn: 'ಬಿಸಾಕೊಡಿಲ್ (ಡಲ್ಕೊಲ್ಯಾಕ್ಸ್)' },
  ispaghula: { hi: 'ईसबगोल', kn: 'ಇಸಬ್ಗೋಲ್' },
  loperamide: { hi: 'लोपेरामाइड (रोको)', kn: 'ಲೋಪೆರಮೈಡ್ (ರೋಕೊ)' },
  racecadotril: { hi: 'रेसेकाडोट्रिल (रेडोटिल)', kn: 'ರೇಸೆಕಡೊಟ್ರಿಲ್ (ರೆಡೊಟಿಲ್)' },
  probiotic: { hi: 'प्रोबायोटिक (स्पोरलैक / इकोनॉर्म)', kn: 'ಪ್ರೊಬಯಾಟಿಕ್ (ಸ್ಪೋರ್ಲ್ಯಾಕ್)' },
  ors: { hi: 'ओ आर एस घोल (इलेक्ट्रल)', kn: 'ಒ ಆರ್ ಎಸ್ ದ್ರಾವಣ (ಎಲೆಕ್ಟ್ರಾಲ್)' },
  ursodeoxycholic: { hi: 'उर्सोडियॉक्सीकोलिक (उडिलिव)', kn: 'ಉರ್ಸೊಡಿಯಾಕ್ಸಿಕೋಲಿಕ್ (ಉಡಿಲಿವ್)' },
  pancreatin: { hi: 'पाचन एंज़ाइम (अरिस्टोज़ाइम)', kn: 'ಜೀರ್ಣಕಾರಿ ಎಂಜೈಮ್ (ಅರಿಸ್ಟೋಜೈಮ್)' },
  tamsulosin: { hi: 'टैमसुलोसिन (यूरीमैक्स)', kn: 'ಟ್ಯಾಮ್ಸುಲೋಸಿನ್ (ಯೂರಿಮ್ಯಾಕ್ಸ್)' },
  tranexamic: { hi: 'ट्रैनेक्सामिक एसिड', kn: 'ಟ್ರಾನೆಕ್ಸಾಮಿಕ್ ಆಸಿಡ್' },
  betahistine: { hi: 'बीटाहिस्टिन (वर्टिन)', kn: 'ಬೀಟಾಹಿಸ್ಟಿನ್ (ವರ್ಟಿನ್)' },
  cinnarizine: { hi: 'सिनारिज़िन (स्टुगेरॉन)', kn: 'ಸಿನ್ನರಿಜಿನ್ (ಸ್ಟುಗೆರಾನ್)' },
  escitalopram: { hi: 'एसिटालोप्राम (नेक्सिटो)', kn: 'ಎಸ್ಸಿಟಾಲೊಪ್ರಾಮ್ (ನೆಕ್ಸಿಟೊ)' },
  clonazepam: { hi: 'क्लोनाज़ेपाम', kn: 'ಕ್ಲೋನಾಜೆಪಾಮ್' },
  alprazolam: { hi: 'अल्प्राज़ोलम', kn: 'ಅಲ್ಪ್ರಜೋಲಮ್' },
};

// Phonetic Latin -> Devanagari converter for any uncurated brand / unknown drug name.
const CONS_HI = [
  ['chh', 'छ'], ['sh', 'श'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['ck', 'क'],
  ['qu', 'क्व'], ['b', 'ब'], ['c', 'स'], ['d', 'ड'], ['f', 'फ'], ['g', 'ग'], ['h', 'ह'], ['j', 'ज'], ['k', 'क'], ['l', 'ल'],
  ['m', 'म'], ['n', 'न'], ['p', 'प'], ['r', 'र'], ['s', 'स'], ['t', 'ट'], ['v', 'व'], ['w', 'व'], ['x', 'क्स'], ['y', 'य'], ['z', 'ज़'],
];
const VOW_HI = [
  ['aa', 'आ', 'ा'], ['ee', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'], ['ou', 'औ', 'ौ'],
  ['a', 'अ', 'ा'], ['e', 'ए', 'े'], ['i', 'इ', 'ि'], ['o', 'ओ', 'ो'], ['u', 'उ', 'ु'],
];

function wordLatinToDevanagari(word) {
  if (!/[a-z]/i.test(word)) return word;
  const s = word.toLowerCase().replace(/c(?=[aouklrt])/g, 'k');
  let i = 0, out = '', prevCons = false;
  while (i < s.length) {
    if (/\d/.test(s[i])) { out += s[i++]; prevCons = false; continue; }
    const vm = VOW_HI.find(([pat]) => s.startsWith(pat, i));
    if (vm) {
      out += prevCons ? vm[2] : vm[1];
      i += vm[0].length;
      prevCons = false;
      continue;
    }
    const cm = CONS_HI.find(([pat]) => s.startsWith(pat, i));
    if (cm) {
      if (prevCons) out += '्';
      out += cm[1];
      i += cm[0].length;
      prevCons = true;
      continue;
    }
    out += s[i++];
    prevCons = false;
  }
  return out;
}

const devToKn = (str) =>
  str
    .replace(/\u093C/g, '')
    .replace(/[\u0901-\u0939\u093D-\u094D]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x380))
    .replace(/[\u0966-\u096F]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x0966 + 0x0CE6));

const knToDev = (str) =>
  str
    .replace(/[\u0C81-\u0CB9\u0CBD-\u0CCD]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x380))
    .replace(/[\u0CE6-\u0CEF]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x0CE6 + 0x0966))
    // Map Dravidian short e/o & r/n forms to standard Hindi Devanagari equivalents
    .replace(/\u090E/g, 'ए')
    .replace(/\u0912/g, 'ओ')
    .replace(/\u0946/g, 'े')
    .replace(/\u094A/g, 'ो')
    .replace(/\u0931/g, 'र')
    .replace(/\u0929/g, 'न')
    // Drop word-final virama (e.g. ರಮೇಶ್ -> रमेश) for natural Hindi spelling
    .replace(/\u094D(?=\s|$)/g, '');

export function toNativeScript(raw = '', lang = 'hi') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (lang === 'kn' && /[\u0C80-\u0CFF]/.test(s) && !/[\u0900-\u097F]/.test(s)) return s;
  const withDev = /[\u0C80-\u0CFF]/.test(s) ? knToDev(s) : s;
  const hi = withDev
    .split(/(\s+|[-+/()])/)
    .map((tok) => (/^[a-z]+$/i.test(tok) ? wordLatinToDevanagari(tok) : tok))
    .join('');
  return lang === 'kn' ? devToKn(hi) : hi;
}

/** Localized medicine name in Hindi (देवनागरी) or Kannada (ಕನ್ನಡ) script. */
export function localMedName(medOrDrug, lang = 'hi') {
  if (!medOrDrug) return '';
  if (typeof medOrDrug === 'string') return toNativeScript(medOrDrug, lang);
  const id = medOrDrug.drugId || medOrDrug.id;
  if (id && CURATED[id]?.[lang]) return CURATED[id][lang];
  return toNativeScript(medOrDrug.name || medOrDrug.generic || medOrDrug.printedName || '', lang);
}
