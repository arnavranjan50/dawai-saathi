// Dynamic OCR text -> structured medicine extraction across ALL 120+ Indian generics & ~400 brands.
// Never invents a dose: if only a medicine strip name is visible without frequency, frequency stays "" ('unclear' -> asks user what doctor said).
import { ALL_DRUGS, nameScore } from './fuzzy.js';
import { normalize } from './text.js';

const FREQ_PAT = /\b(\d\s*[-–]\s*\d\s*[-–]\s*\d(?:\s*[-–]\s*\d)?|TDS|TID|BD|BID|OD|QD|HS|SOS|PRN)\b/i;
const FOOD_PAT = /\b(AC|PC|BEFORE\s+(?:FOOD|MEAL)|AFTER\s+(?:FOOD|MEAL)|EMPTY\s+STOMACH|B\/F|A\/F)\b/i;
const DUR_PAT = /\b(\d+\s*(?:DAYS?|D|WEEKS?|WKS?|MONTHS?|MON)|CONTINUE|CONT\.?|DAILY)\b/i;
const STR_PAT = /\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|%))\b/i;
const FORM_PAT = /\b(cap(?:sule)?|syr(?:up)?|susp|inhaler|spray|gel|tab(?:let)?)\b/i;

const ALL_NAMES = ALL_DRUGS.flatMap((d) =>
  [d.generic, ...d.brands].map((nm) => ({
    drug: d,
    label: nm,
    norm: normalize(nm).replace(/\b\d+\b/g, '').trim(),
  })),
).filter((x) => x.norm.length >= 3);

export function parseOcrTextToExtraction(rawText = '') {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { confidence: 0.2, items: [] };

  const found = new Map(); // drugId -> item

  for (let idx = 0; idx < lines.length; idx++) {
    const windowText = [lines[idx], lines[idx + 1] || ''].join(' ');
    const normLine = normalize(lines[idx]);
    const words = normLine.split(' ').filter((w) => w.length >= 3);

    let best = null;
    for (const entry of ALL_NAMES) {
      if (normLine.includes(entry.norm)) {
        const sc = 0.92 + Math.min(0.07, entry.norm.length / 100);
        if (!best || sc > best.score) best = { entry, score: sc };
        continue;
      }
      for (let i = 0; i < words.length; i++) {
        const w1 = words[i];
        const w2 = words[i + 1] ? `${w1} ${words[i + 1]}` : '';
        const sc = Math.max(nameScore(w1, entry.label), w2 ? nameScore(w2, entry.label) : 0);
        if (sc >= 0.82 && (!best || sc > best.score)) best = { entry, score: sc };
      }
    }

    if (best && !found.has(best.entry.drug.id)) {
      const strM = windowText.match(STR_PAT);
      const freqM = windowText.match(FREQ_PAT);
      const foodM = windowText.match(FOOD_PAT);
      const durM = windowText.match(DUR_PAT);
      const formM = windowText.match(FORM_PAT);
      const fRaw = [freqM?.[1] || '', foodM?.[1] || ''].filter(Boolean).join(' ').trim();
      found.set(best.entry.drug.id, {
        drug: best.entry.label,
        strength: strM ? strM[1] : '',
        form: formM ? formM[1].toLowerCase() : 'tablet',
        frequency: fRaw,
        duration: durM ? durM[1] : '',
        notes: /continue|cont\b/i.test(windowText) ? 'continue' : '',
      });
    }
  }

  const items = [...found.values()];
  if (!items.length) return { confidence: 0.3, items: [], rawText };
  return { confidence: 0.88, items, rawText };
}
