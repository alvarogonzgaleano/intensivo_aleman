// Lógica de la app (sin interfaz). Es la misma que la de la app iOS
// (IntensivoAleman/Core): cola, tarjetas y comparación de palabras.

export const MISS_POSITION = 2;
export const hitPosition = (i) => 2 ** Math.min(Math.max(i, 0), 30) + 2;
export const DAILY_GOAL = 179;

const isLetter = (ch) => /\p{L}/u.test(ch);

/** Primera aparición de `form` como palabra completa, sin distinguir mayúsculas. */
export function wholeWordIndex(form, sentence, from = 0) {
  const hay = sentence.toLocaleLowerCase('de');
  const needle = form.toLocaleLowerCase('de');
  if (!needle) return -1;
  let i = hay.indexOf(needle, from);
  while (i !== -1) {
    const before = i > 0 ? sentence[i - 1] : ' ';
    const after = i + needle.length < sentence.length ? sentence[i + needle.length] : ' ';
    if (!isLetter(before) && !isLetter(after)) return i;
    i = hay.indexOf(needle, i + 1);
  }
  return -1;
}

export function highlightForms(word) {
  const forms = (word.highlight || []).filter(Boolean);
  return forms.length ? forms : [word.word];
}

/** Trozos de `sentence` con la palabra X marcada: [{text, bold}]. */
export function highlightParts(word, sentence) {
  const ranges = [];
  let from = 0;
  for (const form of highlightForms(word)) {
    let i = wholeWordIndex(form, sentence, from);
    if (i === -1) i = wholeWordIndex(form, sentence, 0);
    if (i === -1) i = sentence.toLocaleLowerCase('de').indexOf(form.toLocaleLowerCase('de'));
    if (i === -1) continue;
    const r = [i, i + form.length];
    if (!ranges.some(([a, b]) => r[0] < b && a < r[1])) ranges.push(r);
    from = Math.max(from, r[1]);
  }
  ranges.sort((x, y) => x[0] - y[0]);
  const parts = [];
  let pos = 0;
  for (const [a, b] of ranges) {
    if (a > pos) parts.push({ text: sentence.slice(pos, a), bold: false });
    parts.push({ text: sentence.slice(a, b), bold: true });
    pos = b;
  }
  if (pos < sentence.length) parts.push({ text: sentence.slice(pos), bold: false });
  return parts;
}

/** ¿Contiene `sentence` la palabra X? Formas largas como texto, cortas (≤3) como palabra completa. */
export function appears(word, sentence) {
  const needles = [word.word, ...(word.highlight || [])].filter((n) => n && n.length >= 2);
  const low = sentence.toLocaleLowerCase('de');
  return needles.some((n) =>
    n.length <= 3 ? wholeWordIndex(n, sentence) !== -1 : low.includes(n.toLocaleLowerCase('de')));
}

/** Lee words.json: ignora palabras sin frase, normaliza campos y desduplica ids. */
export function decodeDeck(json) {
  const seen = new Set();
  const words = [];
  for (const raw of json.words || []) {
    if (!raw || !raw.word || !raw.sentence_de) continue;
    const w = { ...raw };
    if (typeof w.highlight === 'string') w.highlight = [w.highlight];
    if (!Array.isArray(w.highlight)) w.highlight = [];
    if (typeof w.translations_en === 'string') w.translations_en = [w.translations_en];
    if (!Array.isArray(w.translations_en)) w.translations_en = [];
    let id = w.id || w.word.toLowerCase();
    const base = id;
    for (let n = 2; seen.has(id); n++) id = `${base}_${n}`;
    w.id = id;
    seen.add(id);
    words.push(w);
  }
  return words;
}

export function displayWord(w) {
  return [w.article, w.word].filter(Boolean).join(' ');
}

// ---------- Cola ----------

export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

const unique = (ids) => [...new Set(ids)];

export function newQueue(ids) {
  return { order: unique(ids), progress: {}, newWordsByDay: {}, answersByDay: {} };
}

export const current = (q) => q.order[0];
export const streakOf = (q, id) => q.progress[id]?.streak ?? 0;

/**
 * Responde a la primera palabra de la cola y la recoloca.
 * Fallo: i = 0 y vuelve en la posición 2. Acierto: i += 1 y vuelve en la posición 2^i + 2 (4, 6, 10, 18…).
 */
export function answer(q, correct, date = new Date()) {
  if (!q.order.length) return null;
  const id = q.order.shift();
  const p = q.progress[id] || { streak: 0, seen: 0, correct: 0, wrong: 0 };
  const day = dayKey(date);
  if (p.seen === 0) q.newWordsByDay[day] = (q.newWordsByDay[day] || 0) + 1;
  q.answersByDay[day] = (q.answersByDay[day] || 0) + 1;
  p.seen += 1;
  p.lastSeen = date.toISOString();
  if (correct) { p.streak += 1; p.correct += 1; } else { p.streak = 0; p.wrong += 1; }
  q.progress[id] = p;
  const position = correct ? hitPosition(p.streak) : MISS_POSITION;
  q.order.splice(Math.min(position - 1, q.order.length), 0, id);
  return id;
}

/** Adapta la cola a una lista nueva: las empezadas conservan su sitio, las nuevas siguen el archivo. */
export function sync(q, ids) {
  ids = unique(ids);
  const valid = new Set(ids);
  const started = (id) => (q.progress[id]?.seen ?? 0) > 0;
  const unseen = ids.filter((id) => !started(id));
  let u = 0;
  const result = [];
  const placed = new Set();
  for (const id of q.order) {
    if (!valid.has(id)) continue;
    if (started(id)) { result.push(id); placed.add(id); }
    else if (u < unseen.length) { result.push(unseen[u]); placed.add(unseen[u]); u++; }
  }
  for (const id of ids) if (!placed.has(id)) result.push(id);
  q.order = result;
  for (const id of Object.keys(q.progress)) if (!valid.has(id)) delete q.progress[id];
  return q;
}

export const startedCount = (q) => Object.values(q.progress).filter((p) => p.seen > 0).length;
export const countStreakAtLeast = (q, n) => Object.values(q.progress).filter((p) => p.streak >= n).length;

// ---------- Tarjetas ----------

export const NEIGHBOURHOOD = 60;

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Tarjeta de `word`: Z y dos distractores (V, W) que no contienen X ni comparten raíz. */
export function makeCard(word, deck, index, rand = Math.random, count = 2) {
  const root = (word.root || '').toLowerCase();
  const usable = (o) =>
    o.id !== word.id && o.sentence_de !== word.sentence_de && !appears(word, o.sentence_de) &&
    !(root && root === (o.root || '').toLowerCase());
  const chosen = [];
  const take = (cands) => {
    for (const o of shuffle([...cands], rand)) {
      if (chosen.length >= count) break;
      if (usable(o) && !chosen.includes(o.sentence_de)) chosen.push(o.sentence_de);
    }
  };
  if (index != null && index >= 0) {
    take(deck.slice(Math.max(0, index - NEIGHBOURHOOD), index + NEIGHBOURHOOD + 1));
  }
  if (chosen.length < count) {
    take(Array.from({ length: Math.min(400, deck.length) }, () => deck[Math.floor(rand() * deck.length)]));
    if (chosen.length < count) take(deck);
  }
  const options = shuffle([...chosen, word.sentence_de], rand);
  return { word, options, correctIndex: options.indexOf(word.sentence_de) };
}

// ---------- Pantalla de uso ----------

/** ¿Aparece alguna forma de la palabra en `sentence` como palabra completa? */
export function appearsAsWord(word, sentence) {
  return [word.word, ...(word.highlight || [])]
    .filter((n) => n && n.length >= 2)
    .some((n) => wholeWordIndex(n, sentence) !== -1);
}

/**
 * Lo que enseña la pantalla de uso: notas de uso (si la lista las trae), ejemplos y familia.
 * Los ejemplos son los de la lista (`examples`), la frase de la tarjeta y otras frases
 * de la lista que contienen la palabra.
 */
export function usageInfo(word, deck, maxExamples = 6, maxFamily = 12) {
  const examples = [];
  const seen = new Set();
  const add = (de, en, w = word) => {
    if (!de || seen.has(de) || examples.length >= maxExamples) return;
    seen.add(de);
    examples.push({ de, en: en || '', parts: highlightParts(w, de) });
  };
  for (const ex of word.examples || []) add(ex.de, ex.en);
  add(word.sentence_de, (word.translations_en || [])[0]);
  for (const other of deck) {
    if (examples.length >= maxExamples) break;
    if (other.id !== word.id && appearsAsWord(word, other.sentence_de)) {
      add(other.sentence_de, (other.translations_en || [])[0]);
    }
  }
  const root = (word.root || '').toLowerCase();
  const family = root
    ? deck.filter((o) => o.id !== word.id && (o.root || '').toLowerCase() === root).slice(0, maxFamily)
    : [];
  return { usage: word.usage_en || '', examples, family };
}
