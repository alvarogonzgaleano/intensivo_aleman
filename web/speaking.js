// Lógica de Speaking, sin interfaz: qué frases se practican y qué palabras se han reconocido.

import { normalize } from './core.js';

export const DECK = 'speaking';
const MIN_WORDS = 3;
const REST = 5; // frases que pasan antes de volver a ver la misma

/** Oraciones de Vocabulary, en el mismo orden y sin repetir: [{ id, de, en }]. */
export function phrases(words) {
  const seen = new Set();
  return words.filter(({ sentence_de: de }) => {
    if (seen.has(de) || de.includes('…') || tokens(de).length < MIN_WORDS) return false;
    seen.add(de);
    return true;
  }).map((w) => ({ id: w.id, de: w.sentence_de, en: w.translations_en[0] || '' }));
}

/** Frases que pueden salir: todas menos las últimas vistas. Así una que no se reconoce no bloquea la práctica. */
export function available(ids, recent) {
  const resting = new Set(recent.slice(-REST));
  const rest = ids.filter((id) => !resting.has(id));
  return rest.length ? rest : ids;
}

// ---------- Números: el navegador escribe «20» o «zwanzig» según le parece ----------

const UNITS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf',
  'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const TENS = ['', '', 'zwanzig', 'dreissig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
const ORDINALS = { 1: 'erst', 3: 'dritt', 7: 'siebt', 8: 'acht' };

/** 21 → einundzwanzig. Hasta 999.999, con ss en lugar de ß. */
export function numberWord(n) {
  const before = (k) => (k === 1 ? 'ein' : numberWord(k));
  const rest = (k) => (k ? numberWord(k) : '');
  if (n < 20) return UNITS[n];
  if (n < 100) return (n % 10 ? `${before(n % 10)}und` : '') + TENS[Math.floor(n / 10)];
  if (n < 1000) return `${before(Math.floor(n / 100))}hundert${rest(n % 100)}`;
  return `${before(Math.floor(n / 1000))}tausend${rest(n % 1000)}`;
}

function cardinals(n) {
  if (n === 1) return ['eins', 'ein', 'eine', 'einen', 'einem', 'einer'];
  if (n >= 1e6) return [];
  const forms = [numberWord(n)];
  if (/^ein(hundert|tausend)/.test(forms[0])) forms.push(forms[0].slice(3)); // hundert, tausend
  if (n >= 1100 && n < 2000) forms.push(`${numberWord(Math.floor(n / 100))}hundert${n % 100 ? numberWord(n % 100) : ''}`);
  return forms;
}

function ordinals(n) {
  if (n < 1 || n >= 1e6) return [];
  const stem = ORDINALS[n] || numberWord(n) + (n % 100 > 0 && n % 100 < 20 ? 't' : 'st');
  return ['e', 'en', 'er', 'es', 'em'].map((ending) => stem + ending);
}

// ---------- Comparación ----------

/** Suenan igual, así que al oído no hay fallo. */
const SAME_SOUND = { dass: 'das', seit: 'seid', wieder: 'wider', mann: 'man', isst: 'ist', wahr: 'war', meer: 'mehr', viel: 'fiel' };

const tokens = (text) => text.split(/\s+/).filter((t) => /[\p{L}\d]/u.test(t));

/** Todas las maneras de escribir una palabra que cuentan como la misma. */
function forms(token) {
  const text = normalize(token).replace(/^[^\p{L}\d]+/u, '');
  const key = text.replace(/[^\p{L}\d]/gu, '');
  const digits = /^(\d+(?:\.\d{3})*)(\.?)[^\p{L}\d]*$/u.exec(text);
  if (digits) {
    const n = Number(digits[1].replaceAll('.', ''));
    return [key, ...cardinals(n), ...(digits[2] ? ordinals(n) : [])];
  }
  const score = /^(\d{1,2}):(\d{1,2})/.exec(text); // 1:0, eins zu null
  if (score) return [key, `${numberWord(Number(score[1]))}zu${numberWord(Number(score[2]))}`];
  return Object.hasOwn(SAME_SOUND, key) ? [key, SAME_SOUND[key]] : [key];
}

const joined = (list) => list.reduce((all, next) => all.flatMap((a) => next.map((b) => a + b)));

/** Grupos de palabras que valen lo mismo escritas juntas o separadas: zu Hause, zuhause. */
const SPANS = [[1, 1], [1, 2], [2, 1], [1, 3], [3, 1]];

/**
 * Compara la frase con lo que ha entendido el navegador. Devuelve sus palabras en orden, con los signos que
 * llevan pegados: [{ text, ok }]. Las palabras de más no cuentan.
 */
export function compare(sentence, heard) {
  const pieces = sentence.split(/\s+/).filter(Boolean);
  const said = tokens(sentence);
  const want = said.map(forms);
  const got = tokens(heard.replace(/%/g, ' Prozent ').replace(/€/g, ' Euro ')).map(forms);
  // best[i][j]: palabras reconocidas desde la i de la frase y la j de lo oído, y el paso que lleva a ellas.
  const best = Array.from({ length: want.length + 1 }, () => Array.from({ length: got.length + 1 }, () => ({ n: 0, a: 1, b: 1, hit: false })));
  for (let i = want.length - 1; i >= 0; i--) {
    for (let j = got.length - 1; j >= 0; j--) {
      const skipWord = { n: best[i + 1][j].n, a: 1, b: 0, hit: false };
      const skipHeard = { n: best[i][j + 1].n, a: 0, b: 1, hit: false };
      let top = skipWord.n >= skipHeard.n ? skipWord : skipHeard;
      for (const [a, b] of SPANS) {
        if (i + a > want.length || j + b > got.length) continue;
        const n = best[i + a][j + b].n + a;
        if (n <= top.n) continue;
        const options = joined(got.slice(j, j + b));
        if (joined(want.slice(i, i + a)).some((w) => options.includes(w))) top = { n, a, b, hit: true };
      }
      best[i][j] = top;
    }
  }
  const ok = want.map(() => false);
  for (let i = 0, j = 0; i < want.length && j < got.length;) {
    const { a, b, hit } = best[i][j];
    if (hit) ok.fill(true, i, i + a);
    i += a;
    j += b;
  }
  let word = 0;
  return pieces.map((text) => ({ text, ok: text === said[word] ? ok[word++] : true })); // una raya suelta no se dice
}

/** De las transcripciones posibles, la que más palabras acierta. */
export function bestMatch(sentence, transcripts) {
  const missed = (m) => m.words.filter((w) => !w.ok).length;
  return transcripts.map((heard) => ({ heard, words: compare(sentence, heard) }))
    .reduce((a, b) => (missed(b) < missed(a) ? b : a));
}
