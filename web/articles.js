// Artículos de Articles, sin interfaz: revistas, limpieza del texto, citas, fusión entre aparatos y cifras.

export const LEVELS = ['A2', 'B1', 'B2', 'C1'];
export const DEFAULT_LEVEL = 'B1';
export const QUESTIONS = 8;
export const MAX_WORDS = 4000; // más largo se divide en partes
const SHORT_WORDS = 250;       // por debajo puede ser un texto cortado
export const MIN_WORDS = 60;

const MAGAZINES = {
  swissinfo: ['SWI swissinfo', 'https://www.swissinfo.ch/ger/'],
  netzpolitik: ['netzpolitik.org', 'https://netzpolitik.org/'],
  finanztip: ['Finanztip', 'https://www.finanztip.de/'],
  finanzfluss: ['Finanzfluss', 'https://www.finanzfluss.de/geldanlage/'],
  scinexx: ['scinexx', 'https://www.scinexx.de/'],
  srfWissen: ['SRF Wissen', 'https://www.srf.ch/wissen'],
  srfNews: ['SRF News', 'https://www.srf.ch/news'],
  ipg: ['IPG-Journal', 'https://www.ipg-journal.de/'],
  tazSport: ['taz', 'https://taz.de/Sport/!p4646/'],
  tazMode: ['taz', 'https://taz.de/Modebranche/!t5012636/'],
  leicht: ['nachrichtenleicht', 'https://www.nachrichtenleicht.de/', 'Textos cortos y fáciles, para A2 y B1'],
  sportschau: ['Sportschau', 'https://www.sportschau.de/'],
  baunetz: ['BauNetz', 'https://www.baunetz.de/meldungen/'],
  espazium: ['espazium', 'https://www.espazium.ch/de/aktuelles'],
  fashionunited: ['FashionUnited', 'https://fashionunited.de/'],
  fluter: ['fluter', 'https://www.fluter.de/'],
};
export const THEMES = [
  ['IA', ['netzpolitik', 'swissinfo']],
  ['Inversión', ['finanztip', 'finanzfluss']],
  ['Ciencia', ['scinexx', 'srfWissen']],
  ['Geopolítica', ['ipg']],
  ['Política alemana y suiza', ['srfNews', 'leicht']],
  ['Deportes', ['sportschau', 'tazSport']],
  ['Arquitectura', ['baunetz', 'espazium']],
  ['Moda', ['fashionunited', 'tazMode']],
  ['Sociedad y vida en Suiza', ['swissinfo', 'fluter']],
].map(([name, keys]) => ({ name, magazines: keys.map((k) => ({ name: MAGAZINES[k][0], url: MAGAZINES[k][1], note: MAGAZINES[k][2] || '' })) }));

const bareHost = (url) => new URL(url).hostname.replace(/^www\./, '');

/** Nombre de la revista de un enlace, o su dominio. */
export function sourceName(url) {
  const host = bareHost(url);
  return Object.values(MAGAZINES).find(([, home]) => bareHost(home) === host)?.[0].replace(/^SRF .*/, 'SRF') || host;
}

/** Enlace que se ha pegado, solo o con su título al compartir. Si es un texto, null. */
export function pastedUrl(input) {
  const text = input.trim();
  if (/^[\w-]+(\.[\w-]+)+\/\S*$/.test(text)) return `https://${text}`;
  const urls = text.match(/https?:\/\/[^\s<>"]+/g) || [];
  if (urls.length !== 1 || text.length - urls[0].length > 250) return null;
  try { return new URL(urls[0]).href; } catch { return null; }
}

// ---------- Texto ----------
//
// Se guarda como párrafos separados por una línea vacía. Los títulos interiores empiezan por «## ».

const cleanLine = (s) => s.normalize('NFC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
export const joinParagraphs = (list) => list.map(cleanLine).filter(Boolean).join('\n\n');

/** Texto pegado: si trae líneas vacías, son ellas las que separan los párrafos. */
export function cleanText(text) {
  const unix = text.replace(/\r\n?/g, '\n').trim();
  return joinParagraphs(unix.split(/\n[^\S\n]*\n/.test(unix) ? /\n[^\S\n]*\n\s*/ : /\n/));
}

export const paragraphs = (text) => text.split('\n\n').map((p) => (p.startsWith('## ') ? { heading: true, text: p.slice(3) } : { heading: false, text: p }));
export const wordCount = (text) => (text.match(/[\p{L}\p{N}]+(?:[-'’.,][\p{L}\p{N}]+)*/gu) || []).length;
export const looksCut = (text) => wordCount(text) < SHORT_WORDS;

/** Divide un texto largo en partes de tamaño parecido, por párrafos y sin pasar de `max` palabras. */
export function splitText(text, max = MAX_WORDS) {
  const total = wordCount(text);
  if (total <= max) return [text];
  // Un párrafo que él solo pasa del máximo se parte por frases.
  const pieces = text.split('\n\n').flatMap((p) => (wordCount(p) <= max / 4 ? [p] : p.split(/(?<=[.!?…]["“”»«]?) /)));
  const target = total / Math.ceil(total / (max * 0.9));
  const parts = [];
  let part = [];
  let words = 0;
  for (const p of pieces) {
    const n = wordCount(p);
    if (part.length && words + n / 2 > target) { parts.push(part.join('\n\n')); part = []; words = 0; }
    part.push(p);
    words += n;
  }
  parts.push(part.join('\n\n'));
  return parts;
}

// Mismos caracteres con otra forma; cada uno cambia por uno solo para que las posiciones valgan.
const plain = (s) => s.replace(/[„“”«»‟"]/g, '"').replace(/[‚‘’‹›`´']/g, "'").replace(/[‐‑–—]/g, '-').replace(/\s/g, ' ')
  .replace(/\p{Lu}/gu, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c));

/** Dónde está una cita: {paragraph, start, end}. Null si el artículo no la contiene. */
export function findQuote(text, quote) {
  const wanted = plain(cleanLine(quote).replace(/^["„“”«»\s]+|["„“”«»\s…]+$/g, ''));
  if (wanted.length < 8) return null;
  const list = paragraphs(text);
  for (let i = 0; i < list.length; i++) {
    const start = plain(list[i].text).indexOf(wanted);
    if (start !== -1) return { paragraph: i, start, end: start + wanted.length };
  }
  return null;
}

// ---------- Artículos ----------
//
// {id, title, source, url, text, rounds: [{level, questions, answers}], created, at, deleted}
// Una ronda son 8 preguntas: {question, options, answer, explanation, quote}. `at` es el último cambio.

const str = (v, max) => typeof v === 'string' && v.length <= max;
const validQuestion = (q) => q && str(q.question, 2000) && Array.isArray(q.options) && q.options.length === 4
  && q.options.every((o) => str(o, 2000)) && [0, 1, 2, 3].includes(q.answer) && str(q.explanation, 4000) && str(q.quote, 4000);
const validRound = (r) => r && LEVELS.includes(r.level) && Array.isArray(r.questions) && r.questions.length > 0
  && r.questions.every(validQuestion) && Array.isArray(r.answers) && r.answers.length === r.questions.length
  && r.answers.every((a) => [null, 0, 1, 2, 3].includes(a));

/** Copia de un artículo leído de la nube o de un archivo, o null si no lo es. */
export function parseArticle(a) {
  const ok = a && /^[\w-]{8,60}$/.test(a.id) && str(a.title, 500) && str(a.source, 200) && str(a.url, 2000)
    && (a.url === '' || /^https?:\/\//.test(a.url)) && str(a.text, 200_000) && Array.isArray(a.rounds) && a.rounds.every(validRound)
    && Number.isSafeInteger(a.created) && Number.isSafeInteger(a.at);
  if (!ok) return null;
  return { id: a.id, title: a.title, source: a.source, url: a.url, text: a.text, rounds: a.rounds, created: a.created, at: a.at, deleted: a.deleted === true };
}

export function newArticle({ title, source, url, text }, now = Date.now(), id = crypto.randomUUID()) {
  return { id, title: title.slice(0, 300), source: source.slice(0, 200), url, text, rounds: [], created: now, at: now, deleted: false };
}

const TRACKING = /^(utm_|fbclid|gclid|at_|wt_|xtor)/i;
function bareUrl(text) {
  const url = new URL(text);
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`;
}
/** El mismo enlace, sin contar lo que añaden al compartir. */
export const sameUrl = (a, b) => Boolean(a && b) && bareUrl(a) === bareUrl(b);

export const untouched = (r) => r.answers.every((a) => a === null);
export const finished = (r) => r.answers.every((a) => a !== null);
export const score = (r) => r.questions.filter((q, i) => r.answers[i] === q.answer).length;
export const missed = (r) => r.questions.flatMap((q, i) => (r.answers[i] === q.answer ? [] : [i]));

/** Cifras para Progreso. */
export function articleStats(list) {
  const rounds = list.flatMap((a) => a.rounds);
  const answered = rounds.reduce((n, r) => n + r.answers.filter((x) => x !== null).length, 0);
  return {
    done: list.filter((a) => a.rounds.some(finished)).length,
    answered,
    right: rounds.reduce((n, r) => n + score(r), 0),
  };
}
