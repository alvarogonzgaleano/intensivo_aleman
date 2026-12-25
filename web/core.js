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
// Es una cola de prioridad: sale la palabra de menor `space` y, si hay empate, la de menor id. El id es el
// puesto en la lista (1, 2, 3…) y es también el `space` inicial. Al acertar, `space` se cuenta desde el de la
// palabra que queda la primera: primero + 3 · aciertos². Si pasara del de la última, es último + 1. Al fallar es 1.

export const MISS_SPACE = 1;
export const hitSpace = (hits, top, last) => {
  const space = top + 3 * hits ** 2;
  return space > last ? last + 1 : space;
};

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

/** `space` inicial de la palabra que está en el puesto `i` (desde 0) de la lista. */
const byPlace = (i) => i + 1;
const spaceOf = (deck, ids, i, start) => deck.cards[ids[i]]?.space ?? start(i);

/** Id (texto) de la palabra que toca. `ids` es la lista en orden de estudio; `start`, el `space` inicial de cada una. */
export function nextId(deck, ids, start = byPlace) {
  let best = 0;
  for (let i = 1; i < ids.length; i++) {
    if (spaceOf(deck, ids, i, start) < spaceOf(deck, ids, best, start)) best = i;
  }
  return ids[best];
}

/** Anota una respuesta y devuelve el nuevo `space` de la palabra. */
export function answer(deck, ids, id, correct, device, date = new Date(), start = byPlace) {
  let top = Infinity; // menor y mayor `space` de las demás
  let last = 0;
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === id) continue;
    const space = spaceOf(deck, ids, i, start);
    top = Math.min(top, space);
    last = Math.max(last, space);
  }
  const day = dayKey(date);
  const today = ((deck.days[day] ??= {})[device] ??= { answers: 0, fresh: 0 });
  const c = (deck.cards[id] ??= { hits: 0, space: 0, seen: 0, right: 0, at: 0 });
  if (c.seen === 0) today.fresh += 1;
  today.answers += 1;
  c.seen += 1;
  if (correct) { c.hits += 1; c.right += 1; } else { c.hits = 0; }
  c.space = correct ? hitSpace(c.hits, top, last) : MISS_SPACE;
  c.at = Math.max(date.getTime(), c.at + 1);
  return c.space;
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

/** Cifras de la pantalla de progreso. `week` va de hoy hacia atrás. */
export function stats(deck, total, date = new Date()) {
  const week = Array.from({ length: 7 }, (_, back) => {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back, 12);
    return { date: d, answers: answeredOn(deck, dayKey(d)), fresh: newOn(deck, dayKey(d)) };
  });
  const cards = Object.values(deck.cards);
  const sum = (field) => cards.reduce((n, c) => n + c[field], 0);
  return { today: week[0], week, seen: startedCount(deck), total, answers: answeredTotal(deck), reviews: sum('seen'), right: sum('right') };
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

// ---------- Audio ----------

/** Nombre de la grabación de un texto: FNV-1a de 64 bits. tools/build_audio.py calcula el mismo. */
export function audioKey(text) {
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) h = ((h ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(16).padStart(16, '0');
}

export const audioFile = (text) => `audio/${audioKey(text)}.mp3`;

// ---------- Textos pulsables ----------

const TOKEN = /[\p{L}]+(?:-[\p{L}]+)*/gu;

/**
 * Formas que no salen en los textos de la lista y por eso faltan en forms.json: conjugaciones, plurales y
 * terminaciones de los adjetivos. `pairs` une un verbo separado: «an ruft» → anrufen.
 */
function derivedForms(words, verbs) {
  const forms = new Map();
  const pairs = new Map();
  const heads = new Map();
  const add = (form, id) => { if (form && !forms.has(form)) forms.set(form, id); };
  for (const w of words) {
    if (!heads.has(w.word)) heads.set(w.word, w.id);
    if (w.pos !== 'noun') continue;
    for (const p of [w.plural, ...(w.plural_alt || [])].filter(Boolean)) { add(p, w.id); if (!/[ns]$/.test(p)) add(`${p}n`, w.id); }
    if (w.article !== 'die') { add(`${w.word}s`, w.id); add(`${w.word}es`, w.id); }
  }
  for (const v of verbs) {
    const id = heads.get(v.verb);
    if (!id) continue;
    const prefix = (v.sep || '').replace(' ', '');
    for (const form of [v.pr, v.pt, v.k1, v.k2, v.im || []].flat().flatMap((f) => f.split('|'))) {
      add(prefix + form, id);
      if (prefix && !pairs.has(`${prefix} ${form}`)) pairs.set(`${prefix} ${form}`, id);
    }
    for (const form of [...v.p2.split('|'), v.p1]) add(form, id);
    if (prefix) add(`${prefix}zu${v.verb.slice(prefix.length)}`, id);
  }
  for (const w of words) {
    if (w.pos !== 'adj') continue;
    const stem = w.word.replace(/e$/, '');
    for (const step of ['', 'er', /[dtsßxz]$/.test(stem) ? 'est' : 'st']) for (const end of ['e', 'en', 'em', 'er', 'es']) add(stem + step + end, w.id);
    add(`${stem}er`, w.id);
  }
  return { forms, pairs };
}

/**
 * Función que busca la palabra de la lista a la que pertenece una forma: ging → gehen. Con `verbs`
 * (data/verbs.json) reconoce además las conjugaciones que no salen en los textos de la lista.
 * `pair(forma, partícula)` busca un verbo separado: ruft + an → anrufen.
 */
export function formIndex(words, forms = {}, verbs = []) {
  const heads = new Map();
  const byRank = [...words].sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6));
  for (const w of byRank) if (!heads.has(w.word)) heads.set(w.word, w.id);
  const derived = verbs.length ? derivedForms(byRank, verbs) : { forms: new Map(), pairs: new Map() };
  const small = (token) => token.charAt(0).toLocaleLowerCase('de') + token.slice(1);
  const find = (token) => heads.get(token) || (Object.hasOwn(forms, token) ? forms[token] : null);
  // A principio de frase, «Kommst» es «kommst». Con la ortografía suiza, «Strasse» es «Straße».
  const known = (token) => find(token) || find(small(token)) || derived.forms.get(token) || derived.forms.get(small(token)) || null;
  const lookup = (token) => known(token) || (token.includes('ss') ? known(token.replace('ss', 'ß')) : null);
  lookup.pair = (form, particle) => derived.pairs.get(`${particle} ${form}`) || derived.pairs.get(`${particle} ${small(form)}`) || null;
  return lookup;
}

// Una partícula separada cierra su frase: «Er ruft seine Mutter an.», «Komm rein und setz dich».
const CLAUSE_END = /^\s*(?:$|[.,;:!?…"“”»«)–]|-\s|(?:und|oder|aber|denn)\b)/;
const CLAUSE_BREAK = /[.,;:!?…–]/;

/** Verbos separados de una frase: posición de cada una de sus dos partes → id. */
function separated(sentence, tokens, pair) {
  const found = new Map();
  if (!pair) return found;
  tokens.forEach((m, j) => {
    if (!CLAUSE_END.test(sentence.slice(m.index + m[0].length))) return;
    for (let i = j - 1; i >= 0; i--) {
      if (CLAUSE_BREAK.test(sentence.slice(tokens[i].index + tokens[i][0].length, tokens[i + 1].index))) return;
      const id = pair(tokens[i][0], m[0]);
      if (id) { found.set(tokens[i].index, id).set(m.index, id); return; }
    }
  });
  return found;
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
  const tokens = [...sentence.matchAll(TOKEN)];
  const split = separated(sentence, tokens, lookup.pair);
  for (const m of tokens) {
    const a = m.index;
    const b = a + m[0].length;
    const id = split.get(a) || lookup(m[0]);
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
