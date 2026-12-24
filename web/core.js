// Lógica de la app, sin interfaz: cola, progreso, fusión entre aparatos, tarjetas y textos.

// ---------- Palabras ----------

/** Lee words.json: ignora palabras sin frase, normaliza campos y desduplica ids. */
export function decodeDeck(json) {
  const seen = new Set();
  const words = [];
  for (const raw of json.words || []) {
    if (!raw || !raw.word || !raw.sentence_de) continue;
    const w = { ...raw };
    w.highlight = [].concat(w.highlight || []);
    w.translations_en = [].concat(w.translations_en || []);
    const base = w.id || w.word.toLowerCase();
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}_${n}`;
    w.id = id;
    seen.add(id);
    words.push(w);
  }
  return words;
}

export const displayWord = (w) => [w.article, w.word].filter(Boolean).join(' ');

/** «die Kosten», «die Eltern»: el sustantivo de la lista ya es un plural. */
export const isPluralOnly = (w) => w.pos === 'noun' && w.article === 'die' && w.plural === w.word;

// ---------- Cola ----------
//
// Todas las palabras forman una sola cola, que empieza en el orden de la lista. Se pregunta la primera y,
// según la respuesta, vuelve a entrar en la posición `space`: la 1 al fallar y la 3 · 2^aciertos al acertar,
// como mucho la última.
//
// Para poder unir el progreso de varios aparatos no se guarda la cola entera, sino una clave `pos` por
// palabra empezada: la cola se ordena por ella. La de una palabra nueva es su puesto en la lista (00001,
// 00002…) y la de una que se recoloca se intercala entre las de sus vecinas (000013). Es texto y no un
// número porque los decimales se quedan sin hueco tras unos cientos de tarjetas.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Clave corta estrictamente entre `a` y `b` (a < b; sin `b`, cualquiera mayor que `a`). */
export function keyBetween(a, b) {
  let key = '';
  let bounded = b !== undefined;
  for (let i = 0; ; i++) {
    const low = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const high = !bounded ? DIGITS.length : i < b.length ? DIGITS.indexOf(b[i]) : 0;
    if (high - low > 1) return key + DIGITS[low + 1];
    key += DIGITS[low];
    if (high > low) bounded = false;
  }
}

export const MISS_SPACE = 1;
export const hitSpace = (hits, total) => Math.min(3 * 2 ** Math.min(hits, 30), total);

export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Progreso de una cola: `cards` por palabra y `days` por día y aparato. */
export const newDeckState = () => ({ cards: {}, days: {} });

const sumDays = (deck, field, day) => {
  let total = 0;
  for (const devices of day ? [deck.days[day] || {}] : Object.values(deck.days)) {
    for (const d of Object.values(devices)) total += d[field];
  }
  return total;
};
export const answeredTotal = (deck) => sumDays(deck, 'answers');
export const answeredOn = (deck, day) => sumDays(deck, 'answers', day);
export const newOn = (deck, day) => sumDays(deck, 'fresh', day);

/** La cola: [{id, pos, at}] de la primera a la última. `ids` es la lista en orden de estudio. */
export function queueOf(deck, ids) {
  return ids
    .map((id, i) => ({ id, pos: deck.cards[id]?.pos ?? String(i + 1).padStart(5, '0'), at: deck.cards[id]?.at ?? 0 }))
    .sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.at - b.at));
}

/** Id de la palabra que toca. */
export const nextId = (deck, ids) => queueOf(deck, ids)[0].id;

/** Anota la respuesta a la palabra que toca y la recoloca. Devuelve su nueva posición en la cola. */
export function answer(deck, ids, id, correct, device, date = new Date()) {
  const day = dayKey(date);
  const today = ((deck.days[day] ??= {})[device] ??= { answers: 0, fresh: 0 });
  const queue = queueOf(deck, ids);
  const wasFirst = queue[0].id === id;
  const [own] = queue.splice(queue.findIndex((q) => q.id === id), 1);
  const c = (deck.cards[id] ??= { hits: 0, pos: own.pos, seen: 0, right: 0, at: 0 });
  if (c.seen === 0) today.fresh += 1;
  today.answers += 1;
  c.seen += 1;
  if (correct) { c.hits += 1; c.right += 1; } else { c.hits = 0; }

  const space = correct ? hitSpace(c.hits, ids.length) : MISS_SPACE;
  if (space > 1 || !wasFirst) {
    const before = space > 1 ? queue[space - 2].pos : '';
    // Dos aparatos pueden haber creado la misma clave: se busca la siguiente distinta.
    c.pos = keyBetween(before, queue.slice(space - 1).find((q) => q.pos > before)?.pos);
  }
  c.at = Math.max(date.getTime(), c.at + 1);
  return space;
}

export const startedCount = (deck) => Object.keys(deck.cards).length;
export const countHitsAtLeast = (deck, n) => Object.values(deck.cards).filter((c) => c.hits >= n).length;

/** Días seguidos con al menos una tarjeta, contando hasta hoy (o ayer, si hoy aún no hay ninguna). */
export function dayStreak(deck, date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  if (!answeredOn(deck, dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (answeredOn(deck, dayKey(d))) { n += 1; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------- Fusión entre aparatos ----------

/**
 * Incorpora `other` a `deck`: de cada palabra vale el repaso más reciente, y las tarjetas de cada día se
 * suman por aparato (el contador de un aparato solo crece, así que vale el mayor).
 */
export function mergeDeck(deck, other) {
  for (const [id, c] of Object.entries(other.cards || {})) {
    if (!deck.cards[id] || c.at > deck.cards[id].at) deck.cards[id] = { ...c };
  }
  for (const [day, devices] of Object.entries(other.days || {})) {
    const mine = (deck.days[day] ??= {});
    for (const [device, d] of Object.entries(devices)) {
      const m = (mine[device] ??= { answers: 0, fresh: 0 });
      m.answers = Math.max(m.answers, d.answers);
      m.fresh = Math.max(m.fresh, d.fresh);
    }
  }
  return deck;
}

// ---------- Artículo y plural escritos ----------

/** Compara sin mayúsculas ni espacios de más. ß y ss valen igual; ä, ö y ü tienen que estar bien. */
export const normalize = (s) =>
  String(s).normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de').replace(/ß/g, 'ss');

/** Qué se pide escribir de un sustantivo: {article, plural} (plural solo si lo tiene). */
export function nounQuestion(w) {
  if (w.pos !== 'noun' || !w.article) return null;
  return { article: true, plural: Boolean(w.plural) && !isPluralOnly(w) };
}

export function checkNoun(w, given) {
  const asked = nounQuestion(w);
  const article = [w.article, ...(w.article_alt || [])].includes(normalize(given.article || ''));
  const typed = normalize(given.plural || '').replace(/^die /, '');
  const plural = !asked.plural || [w.plural, ...(w.plural_alt || [])].some((p) => normalize(p) === typed);
  return { article, plural, correct: article && plural };
}

// ---------- Tarjetas ----------

const isLetter = (ch) => /\p{L}/u.test(ch);
const lower = (s) => s.toLocaleLowerCase('de');

/** Primera aparición de `form` como palabra completa, sin distinguir mayúsculas. */
export function wholeWordIndex(form, sentence, from = 0) {
  const hay = lower(sentence);
  const needle = lower(form);
  if (!needle) return -1;
  let i = hay.indexOf(needle, from);
  while (i !== -1) {
    const before = i > 0 ? sentence[i - 1] : ' ';
    const after = sentence[i + needle.length] ?? ' ';
    if (!isLetter(before) && !isLetter(after)) return i;
    i = hay.indexOf(needle, i + 1);
  }
  return -1;
}

/** ¿Contiene `sentence` la palabra? Formas largas como texto, cortas (≤3) como palabra completa. */
export function appears(word, sentence) {
  const low = lower(sentence);
  return [word.word, ...word.highlight]
    .filter((n) => n && n.length >= 2)
    .some((n) => (n.length <= 3 ? wholeWordIndex(n, sentence) !== -1 : low.includes(lower(n))));
}

/** Acepciones sueltas de la definición: «ice; ice cream (food)» → ice, ice cream. */
export const glosses = (w) => (w.definition_en || '').split(' – ')[0].replace(/\([^)]*\)/g, '')
  .split(/[;,]/).map((g) => g.trim().toLowerCase().replace(/^to /, '')).filter(Boolean);

export const NEIGHBOURHOOD = 60;

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Tarjeta de `word`: su frase y dos más de otras palabras, que ni la contienen, ni son de su familia,
 * ni significan lo mismo.
 */
export function makeCard(word, deck, index, rand = Math.random, count = 2) {
  const root = lower(word.root || '');
  const meanings = new Set(glosses(word));
  const usable = (o) =>
    o.id !== word.id && o.sentence_de !== word.sentence_de && !appears(word, o.sentence_de) &&
    !(root && root === lower(o.root || '')) && !glosses(o).some((g) => meanings.has(g));
  const chosen = [];
  const take = (candidates) => {
    for (const o of shuffle([...candidates], rand)) {
      if (chosen.length >= count) break;
      if (usable(o) && !chosen.includes(o.sentence_de)) chosen.push(o.sentence_de);
    }
  };
  take(deck.slice(Math.max(0, index - NEIGHBOURHOOD), index + NEIGHBOURHOOD + 1));
  if (chosen.length < count) take(deck);
  const options = shuffle([...chosen, word.sentence_de], rand);
  return { word, options, correctIndex: options.indexOf(word.sentence_de) };
}

// ---------- Textos pulsables ----------

const TOKEN = /[\p{L}]+(?:-[\p{L}]+)*/gu;

/** Función que busca la palabra de la lista a la que pertenece una forma: ging → gehen. */
export function formIndex(words, forms = {}) {
  const heads = new Map();
  const byRank = [...words].sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6));
  for (const w of byRank) if (!heads.has(w.word)) heads.set(w.word, w.id);
  return (token) => heads.get(token) || (Object.hasOwn(forms, token) ? forms[token] : null);
}

/**
 * Trozos de una frase alemana: [{text, id, bold}]. `id` es la palabra que abre cada trozo al pulsarlo
 * y `bold` marca las formas de `word`, si se indica.
 */
export function textParts(sentence, lookup, word = null) {
  const marked = [];
  if (word) {
    let from = 0;
    for (const form of word.highlight.length ? word.highlight : [word.word]) {
      let i = wholeWordIndex(form, sentence, from);
      if (i === -1) i = wholeWordIndex(form, sentence);
      if (i === -1) i = lower(sentence).indexOf(lower(form));
      if (i === -1) continue;
      const end = i + form.length;
      if (!marked.some(([a, b]) => i < b && a < end)) marked.push([i, end]);
      from = Math.max(from, end);
    }
  }
  const pieces = marked.map(([a, b]) => ({ a, b, id: word.id, bold: true }));
  for (const m of sentence.matchAll(TOKEN)) {
    const a = m.index;
    const b = a + m[0].length;
    const id = lookup(m[0]);
    if (id && !marked.some(([x, y]) => a < y && x < b)) pieces.push({ a, b, id, bold: false });
  }
  pieces.sort((x, y) => x.a - y.a);
  const parts = [];
  let pos = 0;
  for (const { a, b, id, bold } of pieces) {
    if (a > pos) parts.push({ text: sentence.slice(pos, a), id: null, bold: false });
    parts.push({ text: sentence.slice(a, b), id, bold });
    pos = b;
  }
  if (pos < sentence.length) parts.push({ text: sentence.slice(pos), id: null, bold: false });
  return parts;
}

// ---------- Página de la palabra ----------

/** Ejemplos (los suyos, su frase y otras de la lista que la contienen) y palabras de su familia. */
export function wordPage(word, deck, maxExamples = 5, maxFamily = 12) {
  const examples = [];
  const add = (de, en) => {
    if (examples.length < maxExamples && !examples.some((e) => e.de === de)) examples.push({ de, en: en || '' });
  };
  for (const e of word.examples || []) add(e.de, e.en);
  add(word.sentence_de, word.translations_en[0]);
  const forms = [word.word, ...(word.highlight.length === 1 ? word.highlight : [])].filter((f) => f.length > 1);
  for (const o of deck) {
    if (examples.length >= maxExamples) break;
    if (o.id !== word.id && forms.some((f) => wholeWordIndex(f, o.sentence_de) !== -1)) {
      add(o.sentence_de, o.translations_en[0]);
    }
  }
  const root = lower(word.root || '');
  const family = root ? deck.filter((o) => o.id !== word.id && lower(o.root || '') === root) : [];
  return { examples, family: family.slice(0, maxFamily) };
}
