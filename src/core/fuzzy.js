import CORE_DRUGS from '../data/drugs.json';
import EXTRA_DRUGS from '../data/indian_medicines_extra.json';
import { normalize, phoneticKey, lev } from './text.js';
import { CURATED_SEARCH } from './scriptSearchShim.js';

export const DRUG_MIN = 0.7;
export const DRUGS = CORE_DRUGS;
export const ALL_DRUGS = [...CORE_DRUGS, ...EXTRA_DRUGS];
export const drugById = (id) => ALL_DRUGS.find((d) => d.id === id) || null;

const STOP = new Set(['kya', 'yeh', 'ye', 'main', 'mai', 'mein', 'hai', 'hain', 'hoon', 'hun', 'le', 'li', 'lu', 'lun', 'lena', 'leni', 'sakta', 'sakti', 'sakte', 'khali', 'khaali', 'pet', 'khane', 'khana', 'pehle', 'baad', 'kab', 'kis', 'liye', 'dawai', 'dawa', 'goli', 'wali', 'wala', 'ki', 'ka', 'ke', 'ko', 'se', 'par', 'aur', 'ho', 'raha', 'rahi', 'nahi', 'haan', 'ji', 'mujhe', 'meri', 'mera', 'tablet', 'medicine', 'time', 'din', 'subah', 'raat', 'shaam', 'dopahar', 'bhool', 'gaya', 'gayi', 'sharab', 'doctor', 'band', 'kar', 'karu', 'what', 'for', 'can', 'take', 'empty', 'stomach', 'after', 'before', 'food', 'oota', 'hotte', 'beku', 'illa', 'yaake', 'yavaga', 'naanu', 'tegedu', 'the', 'this', 'kitne', 'baje', 'pain', 'dard', 'goliyan', 'tab', 'cap', 'syr', 'syrup', 'strip']);

function nameForms(name) {
  const raw = normalize(name).replace(/[0-9+]/g, ' ').replace(/\s+/g, ' ').trim();
  return { raw, key: phoneticKey(raw) };
}

export function nameScore(token, name) {
  const { raw, key: b } = nameForms(name);
  const a = phoneticKey(token);
  if (!a || !b) return 0;
  if (b.length <= 3) return normalize(token) === raw ? 1 : 0;
  if (a === b) return 1;
  if (a.length >= 4 && b.startsWith(a)) return 0.75 + 0.25 * (a.length / b.length);
  const full = 1 - lev(a, b) / Math.max(a.length, b.length);
  const pre = a.length >= 4 && b.length > a.length ? (1 - lev(a, b.slice(0, a.length)) / a.length) * 0.85 : 0;
  return Math.max(full, pre);
}

export function phrasesFrom(text) {
  const toks = normalize(text).replace(/[0-9]/g, ' ').split(' ').filter((t) => t.length >= 3 && !STOP.has(t));
  const out = [...toks];
  for (let i = 0; i < toks.length - 1; i++) out.push(toks[i] + toks[i + 1]);
  return out;
}

export function rankCandidates(text, candidates) {
  const phrases = phrasesFrom(text);
  return candidates
    .map((c) => ({ ...c, score: Math.max(0, ...phrases.flatMap((p) => c.names.map((n) => nameScore(p, n)))) }))
    .sort((x, y) => y.score - x.score);
}

function decide(ranked) {
  const [a, b] = ranked;
  if (!a || a.score < 0.45) return { match: null, confidence: a?.score || 0, clarify: null };
  if (a.score >= DRUG_MIN) {
    if (b && b.id !== a.id && b.score >= DRUG_MIN && a.score - b.score < 0.05) return { match: null, confidence: a.score, clarify: [a, b] };
    return { match: a, confidence: a.score, clarify: null };
  }
  return { match: null, confidence: a.score, clarify: b && b.score >= 0.45 ? [a, b] : [a] };
}

const dbCandidates = ALL_DRUGS.map((d) => ({
  id: d.id,
  label: d.generic,
  names: [d.generic, ...d.brands, ...(CURATED_SEARCH[d.id] || [])],
}));

/** Resolve a spoken / written drug name. The user's own list is searched first, then the combined 120+ Indian dataset. */
export function resolveDrug(text, userDrugIds = []) {
  const userC = dbCandidates.filter((c) => userDrugIds.includes(c.id));
  if (userC.length) {
    const r = decide(rankCandidates(text, userC));
    if (r.match || (r.clarify && r.clarify.length === 2)) return { ...r, drug: r.match ? drugById(r.match.id) : null, source: 'user' };
  }
  const r = decide(rankCandidates(text, dbCandidates));
  return { ...r, drug: r.match ? drugById(r.match.id) : null, source: 'db' };
}

/** Search medicines across both datasets by voice/text query or purpose category. */
export function searchMedicines(query = '', category = 'all', limit = 16) {
  const pool = category === 'all' ? ALL_DRUGS : ALL_DRUGS.filter((d) => d.purpose === category);
  const q = normalize(query);
  if (!q) return pool.slice(0, limit);
  const kq = phoneticKey(q);
  const scored = pool
    .map((d) => {
      const names = [d.generic, ...d.brands];
      let best = 0;
      for (const n of names) {
        const nn = normalize(n);
        const kn = phoneticKey(n);
        if (nn.includes(q) || (kq.length >= 2 && kn.includes(kq))) best = Math.max(best, 0.92);
        best = Math.max(best, nameScore(q, n));
      }
      const r = rankCandidates(q, [{ id: d.id, names }])[0]?.score || 0;
      return { drug: d, score: Math.max(best, r) };
    })
    .filter((x) => x.score >= 0.55)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.drug);
}
