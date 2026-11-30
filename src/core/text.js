// Text utilities: normalisation, Indic -> Latin transliteration, phonetic keys, edit distance.

export function normalize(s = '') {
  return String(s)
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u093C/g, '') // nukta (ज़ -> ज)
    .replace(/\u0901/g, '\u0902') // chandrabindu -> anusvara
    .replace(/[.,!?।॥"'“”‘’()\-:;/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h' };
const V = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऎ': 'e', 'ऐ': 'ai', 'ओ': 'o', 'ऒ': 'o', 'औ': 'au' };
const M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ॆ': 'e', 'ै': 'ai', 'ो': 'o', 'ॊ': 'o', 'ौ': 'au', 'ॉ': 'o' };

// Kannada block is laid out parallel to Devanagari (offset 0x380).
const kn2dev = (s) => s.replace(/[\u0C80-\u0CFF]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x380));

export function translit(input = '') {
  const s = kn2dev(String(input).normalize('NFC')).replace(/\u093C/g, '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    if (C[ch]) {
      out += C[ch];
      if (nx === '्') i++;
      else if (M[nx]) { out += M[nx]; i++; }
      else if (nx && /[\u0900-\u097F]/.test(nx)) out += 'a'; // inherent vowel; dropped at word end
    } else if (V[ch]) out += V[ch];
    else if (ch === 'ं' || ch === 'ँ') out += 'n';
    else if (ch === 'ः') out += 'h';
    else out += ch;
  }
  return out;
}

export function phoneticKey(s = '') {
  let t = translit(s).toLowerCase().replace(/[^a-z]/g, '');
  t = t.replace(/chh/g, 'ch').replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/ai/g, 'a').replace(/au/g, 'o').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j')
    .replace(/sh/g, 's').replace(/th/g, 't').replace(/dh/g, 'd').replace(/kh/g, 'k').replace(/gh/g, 'g')
    .replace(/bh/g, 'b').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/c(?!h)/g, 'k')
    .replace(/(.)\1+/g, '$1');
  return t;
}

export function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// Keyword match: Latin keywords match at word starts, Indic keywords as substrings.
export function matchAny(text, list) {
  const t = ' ' + normalize(text) + ' ';
  return list.some((kw) => {
    const k = normalize(kw);
    if (/[a-z]/.test(k)) return t.includes(' ' + k);
    return t.includes(k);
  });
}

// Exact whole-word match.
export function hasWord(text, list) {
  const words = normalize(text).split(' ');
  const joined = ' ' + words.join(' ') + ' ';
  return list.some((w) => { const k = normalize(w); return k.includes(' ') ? joined.includes(' ' + k + ' ') : words.includes(k); });
}
