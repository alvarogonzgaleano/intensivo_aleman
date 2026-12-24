// Lógica de Verbs, sin interfaz: tiempos, conjugación, fichas y corrección.
//
// data/verbs.json trae las formas simples de cada verbo. Los tiempos compuestos se montan aquí con
// haben, sein y werden. Donde hay varias formas válidas van separadas por «|», la más usual primero.

import { normalize } from './core.js';

export const DECK = 'verbs';
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

// ---------- Tiempos ----------

// form: simple | perfect | future | future2 | imperative | infinite
// base: tiempo del verbo que se conjuga (pr Präsens, pt Präteritum, k1 y k2 Konjunktiv)
const T = (id, level, name, voice, form, base) => ({ id, level, name, voice, form, base });

/** Todos los tiempos, por nivel y en el orden en que conviene aprenderlos. El id no debe cambiar: va en el progreso. */
export const TENSES = [
  T('praesens', 'A1', 'Präsens', 'active', 'simple', 'pr'),
  T('imperativ', 'A1', 'Imperativ', 'active', 'imperative'),
  T('perfekt', 'A1', 'Perfekt', 'active', 'perfect', 'pr'),

  T('praeteritum', 'A2', 'Präteritum', 'active', 'simple', 'pt'),
  T('k2-futur1', 'A2', 'Konjunktiv II mit würde', 'active', 'future', 'k2'),

  T('k2', 'B1', 'Konjunktiv II', 'active', 'simple', 'k2'),
  T('plusquamperfekt', 'B1', 'Plusquamperfekt', 'active', 'perfect', 'pt'),
  T('futur1', 'B1', 'Futur I', 'active', 'future', 'pr'),
  T('p-praesens', 'B1', 'Passiv Präsens', 'passive', 'simple', 'pr'),
  T('p-praeteritum', 'B1', 'Passiv Präteritum', 'passive', 'simple', 'pt'),
  T('infinit', 'B1', 'Infinitiv und Partizip', 'active', 'infinite'),

  T('k2-perfekt', 'B2', 'Konjunktiv II der Vergangenheit', 'active', 'perfect', 'k2'),
  T('p-perfekt', 'B2', 'Passiv Perfekt', 'passive', 'perfect', 'pr'),
  T('p-plusquamperfekt', 'B2', 'Passiv Plusquamperfekt', 'passive', 'perfect', 'pt'),
  T('p-futur1', 'B2', 'Passiv Futur I', 'passive', 'future', 'pr'),
  T('p-k2', 'B2', 'Passiv Konjunktiv II', 'passive', 'simple', 'k2'),
  T('z-praesens', 'B2', 'Zustandspassiv Präsens', 'state', 'simple', 'pr'),
  T('z-praeteritum', 'B2', 'Zustandspassiv Präteritum', 'state', 'simple', 'pt'),
  T('k1', 'B2', 'Konjunktiv I', 'active', 'simple', 'k1'),
  T('k1-perfekt', 'B2', 'Konjunktiv I Perfekt', 'active', 'perfect', 'k1'),

  T('futur2', 'C1', 'Futur II', 'active', 'future2', 'pr'),
  T('p-k2-perfekt', 'C1', 'Passiv Konjunktiv II der Vergangenheit', 'passive', 'perfect', 'k2'),
  T('k1-futur1', 'C1', 'Konjunktiv I Futur I', 'active', 'future', 'k1'),
  T('p-k1', 'C1', 'Passiv Konjunktiv I', 'passive', 'simple', 'k1'),
  T('p-k1-perfekt', 'C1', 'Passiv Konjunktiv I Perfekt', 'passive', 'perfect', 'k1'),
  T('z-perfekt', 'C1', 'Zustandspassiv Perfekt', 'state', 'perfect', 'pr'),
  T('z-plusquamperfekt', 'C1', 'Zustandspassiv Plusquamperfekt', 'state', 'perfect', 'pt'),
  T('z-futur1', 'C1', 'Zustandspassiv Futur I', 'state', 'future', 'pr'),
  T('z-k1', 'C1', 'Zustandspassiv Konjunktiv I', 'state', 'simple', 'k1'),
  T('z-k2', 'C1', 'Zustandspassiv Konjunktiv II', 'state', 'simple', 'k2'),
  T('z-k2-perfekt', 'C1', 'Zustandspassiv Konjunktiv II der Vergangenheit', 'state', 'perfect', 'k2'),
  T('k2-futur2', 'C1', 'Konjunktiv II Futur II', 'active', 'future2', 'k2'),
  T('p-k2-futur1', 'C1', 'Passiv Konjunktiv II mit würde', 'passive', 'future', 'k2'),
  T('p-futur2', 'C1', 'Passiv Futur II', 'passive', 'future2', 'pr'),
  T('p-k1-futur1', 'C1', 'Passiv Konjunktiv I Futur I', 'passive', 'future', 'k1'),
  T('k1-futur2', 'C1', 'Konjunktiv I Futur II', 'active', 'future2', 'k1'),
  T('p-k1-futur2', 'C1', 'Passiv Konjunktiv I Futur II', 'passive', 'future2', 'k1'),
  T('p-k2-futur2', 'C1', 'Passiv Konjunktiv II Futur II', 'passive', 'future2', 'k2'),
  T('z-k2-futur1', 'C1', 'Zustandspassiv Konjunktiv II mit würde', 'state', 'future', 'k2'),
  T('z-futur2', 'C1', 'Zustandspassiv Futur II', 'state', 'future2', 'pr'),
  T('z-k1-perfekt', 'C1', 'Zustandspassiv Konjunktiv I Perfekt', 'state', 'perfect', 'k1'),
  T('z-k1-futur1', 'C1', 'Zustandspassiv Konjunktiv I Futur I', 'state', 'future', 'k1'),
  T('z-k1-futur2', 'C1', 'Zustandspassiv Konjunktiv I Futur II', 'state', 'future2', 'k1'),
  T('z-k2-futur2', 'C1', 'Zustandspassiv Konjunktiv II Futur II', 'state', 'future2', 'k2'),
];
export const tenseById = new Map(TENSES.map((t) => [t.id, t]));

/** ¿Existe este tiempo para el verbo? */
export function applies(verb, tense) {
  if (tense.voice !== 'active') return Boolean(verb.passive);
  return tense.form !== 'imperative' || Boolean(verb.imperative);
}

// ---------- Conjugación ----------

const PERSONS = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie'];
const REFLEXIVE = {
  a: ['mich', 'dich', 'sich', 'uns', 'euch', 'sich'],
  d: ['mir', 'dir', 'sich', 'uns', 'euch', 'sich'],
};
const AUX = {
  haben: {
    pr: ['habe', 'hast', 'hat', 'haben', 'habt', 'haben'],
    pt: ['hatte', 'hattest', 'hatte', 'hatten', 'hattet', 'hatten'],
    k1: ['habe', 'habest', 'habe', 'haben', 'habet', 'haben'],
    k2: ['hätte', 'hättest', 'hätte', 'hätten', 'hättet', 'hätten'],
  },
  sein: {
    pr: ['bin', 'bist', 'ist', 'sind', 'seid', 'sind'],
    pt: ['war', 'warst', 'war', 'waren', 'wart', 'waren'],
    k1: ['sei', 'seist|seiest', 'sei', 'seien', 'seiet', 'seien'],
    k2: ['wäre', 'wärst|wärest', 'wäre', 'wären', 'wärt|wäret', 'wären'],
  },
  werden: {
    pr: ['werde', 'wirst', 'wird', 'werden', 'werdet', 'werden'],
    pt: ['wurde', 'wurdest', 'wurde', 'wurden', 'wurdet', 'wurden'],
    k1: ['werde', 'werdest', 'werde', 'werden', 'werdet', 'werden'],
    k2: ['würde', 'würdest', 'würde', 'würden', 'würdet', 'würden'],
  },
};

const alternatives = (s) => s.split('|');
/** Todas las combinaciones de unas piezas con alternativas; las vacías no cuentan. */
const phrases = (...pieces) => pieces.filter(Boolean).reduce(
  (all, piece) => all.flatMap((start) => alternatives(piece).map((p) => (start ? `${start} ${p}` : p))), ['']);

/** Formas válidas de una persona (0–5), la usual primero. */
function personForms(verb, { voice, form, base }, i) {
  const p2 = verb.p2;
  if (voice === 'active') {
    const self = verb.refl ? REFLEXIVE[verb.refl][i] : '';
    if (form === 'simple') return phrases(verb[base][i], self, verb.sep);
    if (form === 'perfect') return verb.aux.flatMap((aux) => phrases(AUX[aux][base][i], self, p2));
    if (form === 'future') return phrases(AUX.werden[base][i], self, verb.verb);
    return verb.aux.flatMap((aux) => phrases(AUX.werden[base][i], self, p2, aux));
  }
  const [aux, perfect, infinitive] = voice === 'passive' ? ['werden', 'worden', 'werden'] : ['sein', 'gewesen', 'sein'];
  if (form === 'simple') return phrases(AUX[aux][base][i], p2);
  if (form === 'perfect') return phrases(AUX.sein[base][i], p2, perfect);
  if (form === 'future') return phrases(AUX.werden[base][i], p2, infinitive);
  return phrases(AUX.werden[base][i], p2, perfect, 'sein');
}

/** Filas de la ficha: [{label, forms}], con todas las formas válidas y la usual primero. */
export function conjugate(verb, tense) {
  if (tense.form === 'imperative') {
    const self = verb.refl ? REFLEXIVE[verb.refl] : null;
    return [
      { label: 'du', forms: phrases(verb.im[0], self?.[1], verb.sep) },
      { label: 'ihr', forms: phrases(verb.im[1], self?.[4], verb.sep) },
      { label: 'Sie', forms: phrases(verb.im[2], 'Sie', self?.[5], verb.sep) },
    ];
  }
  if (tense.form === 'infinite') {
    const prefix = (verb.sep || '').replace(' ', '');
    return [
      { label: 'Infinitiv mit zu', forms: [prefix ? `${prefix}zu${verb.verb.slice(prefix.length)}` : `zu ${verb.verb}`] },
      { label: 'Infinitiv Perfekt', forms: verb.aux.flatMap((aux) => phrases(verb.p2, aux)) },
      { label: 'Partizip I', forms: [verb.p1] },
      { label: 'Partizip II', forms: alternatives(verb.p2) },
    ];
  }
  const persons = verb.third ? [2, 5] : [0, 1, 2, 3, 4, 5];
  return persons.map((i) => ({
    label: verb.third ? { 2: 'es', 5: 'sie' }[i] : PERSONS[i],
    forms: [...new Set(personForms(verb, tense, i))],
  }));
}

/** Infinitivo tal como se presenta: «sich freuen». */
export const infinitive = (verb) => (verb.refl ? `sich ${verb.verb}` : verb.verb);

// ---------- Corrección ----------

/** Lo escrito, sin puntuación final ni el pronombre de la persona si se ha puesto también. */
function typedForm(text, label) {
  const typed = normalize(text).replace(/\s*[!.]+$/, '');
  const pronoun = label.split('/').map(normalize).find((p) => typed.startsWith(`${p} `));
  return { typed, bare: pronoun ? typed.slice(pronoun.length + 1) : typed };
}

export function checkRow(row, text) {
  const { typed, bare } = typedForm(text, row.label);
  return row.forms.some((f) => normalize(f) === typed || normalize(f) === bare);
}

// ---------- Fichas ----------

export function decodeVerbs(json) {
  return (json.verbs || []).filter((v) => v?.id && v.verb && v.pr && v.p2);
}

export const cardId = (verb, tense) => `${verb.id}:${tense.id}`;

/** Fichas de un tiempo, en el orden en que entran: por nivel y frecuencia del verbo. */
export const tenseCards = (verbs, tense) =>
  verbs.filter((v) => applies(v, tense)).map((verb) => ({ id: cardId(verb, tense), verb, tense }));

/**
 * Cola con las fichas de los tiempos activos. `active` dice con qué `space` entra la primera ficha de cada
 * tiempo: { praesens: 1, perfekt: 40 }. La segunda entra con uno más, y así con todas, de modo que los
 * tiempos activos se van alternando. Devuelve las fichas, sus ids y el `space` inicial de cada una.
 */
export function buildQueue(verbs, active) {
  const cards = TENSES.filter((t) => Object.hasOwn(active, t.id)).flatMap((tense, order) =>
    tenseCards(verbs, tense).map((card, n) => ({ ...card, n, order, start: Math.max(1, active[tense.id] + n) })));
  cards.sort((a, b) => a.start - b.start || a.n - b.n || a.order - b.order);
  const starts = cards.map((c) => c.start);
  return { cards, ids: cards.map((c) => c.id), start: (i) => starts[i], byId: new Map(cards.map((c) => [c.id, c])) };
}

/**
 * `space` de entrada para activar un tiempo ahora: su primera ficha sin empezar queda a la altura de la que
 * toca, así que se mezcla con el resto en vez de pasar delante de todo o quedar al final.
 */
export function entryPoint(verbs, tense, deck, queue) {
  const cards = tenseCards(verbs, tense);
  const fresh = Math.max(0, cards.findIndex((c) => !deck.cards[c.id]));
  const top = queue.ids.reduce((min, id, i) => Math.min(min, deck.cards[id]?.space ?? queue.start(i)), Infinity);
  return (Number.isFinite(top) ? top : 1) - fresh;
}

/** La conjugación se enseña antes de escribirla la primera vez y después de un fallo. */
export const showsFirst = (progress) => !progress || progress.hits === 0;

/** Cuántas fichas de cada tiempo se han empezado y cuántas llevan 3 aciertos seguidos o más. */
export function tenseProgress(verbs, tense, deck) {
  const cards = tenseCards(verbs, tense);
  const seen = cards.map((c) => deck.cards[c.id]).filter(Boolean);
  return { total: cards.length, started: seen.length, known: seen.filter((c) => c.hits >= 3).length };
}
