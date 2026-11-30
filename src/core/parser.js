// Deterministic prescription-shorthand decoder. Never guesses: returns null when nothing is recognised.

const SLOTS0 = () => ({ morning: false, afternoon: false, night: false });

export function parseFrequency(raw = '') {
  const s = ' ' + String(raw).toUpperCase().replace(/[.,]/g, ' ') + ' ';
  let slots = SLOTS0(), hs = false, sos = false, qty = 1, found = false, food = null;

  const m = s.match(/(\d+(?:\.\d+)?|½)\s*[-–]\s*(\d+(?:\.\d+)?|½)\s*[-–]\s*(\d+(?:\.\d+)?|½)(?:\s*[-–]\s*(\d+(?:\.\d+)?|½))?/);
  if (m) {
    const v = m.slice(1).filter((x) => x !== undefined).map((x) => (x === '½' ? 0.5 : parseFloat(x)));
    if (v.length === 3) { slots = { morning: v[0] > 0, afternoon: v[1] > 0, night: v[2] > 0 }; }
    else { slots = { morning: v[0] > 0, afternoon: v[1] > 0, night: v[2] > 0 || v[3] > 0 }; }
    qty = Math.max(...v) || 1; found = v.some((x) => x > 0);
  } else if (/\b(TDS|TID|THRICE)\b/.test(s)) { slots = { morning: true, afternoon: true, night: true }; found = true; }
  else if (/\b(BD|BID|TWICE)\b/.test(s)) { slots = { morning: true, afternoon: false, night: true }; found = true; }
  else if (/\b(OD|QD|ONCE)\b/.test(s)) { slots = { morning: true, afternoon: false, night: false }; found = true; }

  if (/\bHS\b|BEDTIME/.test(s)) { hs = true; found = true; if (!m) slots = SLOTS0(); else slots.night = false; }
  if (/\b(SOS|PRN)\b|AS NEEDED|IF NEEDED/.test(s)) { sos = true; found = true; }

  if (/\bAC\b|BEFORE FOOD|BEFORE MEAL|\bB\/F\b/.test(s)) food = 'before';
  else if (/\bPC\b|AFTER FOOD|AFTER MEAL|\bA\/F\b/.test(s)) food = 'after';
  else if (/EMPTY STOMACH/.test(s)) food = 'empty';

  if (!found) return null;
  return { slots, hs, sos, qty, food };
}

export function parseDuration(raw = '') {
  const s = String(raw).toUpperCase();
  if (/CONTINUE|DAILY|LIFELONG|ONGOING|\bCONT\b/.test(s)) return { days: null, ongoing: true };
  let m = s.match(/(\d+)\s*(D|DAY|DAYS)\b/); if (m) return { days: +m[1], ongoing: false };
  m = s.match(/(\d+)\s*(W|WK|WKS|WEEK|WEEKS)\b/); if (m) return { days: 7 * m[1], ongoing: false };
  m = s.match(/(\d+)\s*(M|MON|MONTH|MONTHS)\b/); if (m) return { days: 30 * m[1], ongoing: false };
  m = s.match(/^\s*[X×]?\s*(\d+)\s*$/); if (m) return { days: +m[1], ongoing: false };
  return { days: null, ongoing: false };
}
