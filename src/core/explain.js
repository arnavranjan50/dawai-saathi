import { S } from './i18n.js';
import { drugById } from './fuzzy.js';

export function schedText(m, lang) {
  const T = S[lang];
  const parts = ['morning', 'afternoon', 'night'].filter((k) => m.slots?.[k]).map((k) => T.slot[k]);
  let s = parts.join(T.and);
  if (m.hs) s = s ? s + T.and + T.slot.hs : T.slot.hs;
  if (m.sos) s = s ? s + T.and + T.slot.sos : T.slot.sos;
  const food = m.food && !(m.sos && !parts.length) ? T.food[m.food] : '';
  return [s, food].filter(Boolean).join(' ');
}

export function durText(m, lang) {
  const T = S[lang];
  if (m.durationDays) return T.days(m.durationDays);
  if (m.ongoing) return T.ongoing;
  return '';
}

function medSentence(m, lang, prefix) {
  const T = S[lang];
  const drug = m.drugId ? drugById(m.drugId) : null;
  const bits = [m.name];
  if (drug) bits.push(T.purpose[drug.purpose]);
  if (m.status === 'unclear') return [`${prefix}${bits.join(', ')}${T.stop}`, T.unclearFreq];
  bits.push(schedText(m, lang));
  const d = durText(m, lang);
  if (d) bits.push(d);
  const out = [`${prefix}${bits.join(', ')}${T.stop}`];
  if (!d && !m.sos) out.push(T.noDuration);
  if (!drug) out.push(T.unknown);
  if (drug?.antibiotic) out.push(T.course);
  return out;
}

/** Explanation, one medicine per utterance; the TTS layer inserts one-second pauses between items. */
export function buildExplanation(meds, lang) {
  const T = S[lang];
  const out = [T.readCount(meds.length)];
  meds.forEach((m, i) => out.push(medSentence(m, lang, `${T.ord[i] || i + 1}: `).join(' ')));
  out.push(T.confirm);
  return out;
}

export function medReadback(m, lang) {
  return [medSentence(m, lang, '').join(' '), S[lang].confirm];
}
