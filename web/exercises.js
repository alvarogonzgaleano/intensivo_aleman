// Lógica de los ejercicios de Syntax y Theory, sin interfaz: corrección, sesión y resultado de los temas.

import { dayKey } from './core.js';

export const DECK = 'topics';
export const PASS = 80; // % de aciertos a la primera para superar un tema

// ---------- Textos ----------

/** Quita la puntuación y los espacios de más. ß y ss valen igual. */
const clean = (s) => String(s).normalize('NFC').replace(/ß/g, 'ss').replace(/[’`´]/g, "'")
  .replace(/[.,;:!?¡¿…«»"“”„()–]/g, ' ').replace(/\s+/g, ' ').trim();
const fold = (s) => clean(s).toLocaleLowerCase('de');

/** Mismas mayúsculas. Se admite empezar con mayúscula una solución que no es una frase entera. */
const sameCase = (answer, given) => {
  const [a, g] = [clean(answer), clean(given)];
  return a === g || a === g.charAt(0).toLocaleLowerCase('de') + g.slice(1);
};

/** Solución más parecida a lo escrito, para enseñarla junto al error. */
function closest(given, answers) {
  const typed = new Set(fold(given).split(' '));
  const score = (a) => fold(a).split(' ').filter((t) => typed.has(t)).length;
  return answers.reduce((best, a) => (score(a) > score(best) ? a : best));
}

/** {correct, solution, spelling}: `spelling` avisa de que el único fallo son las mayúsculas. */
export function checkSentence(given, answers) {
  const hits = answers.filter((a) => fold(a) === fold(given));
  if (!hits.length) return { correct: false, solution: closest(given, answers), spelling: false };
  const exact = hits.find((a) => sameCase(a, given));
  return { correct: Boolean(exact), solution: exact || hits[0], spelling: !exact };
}

/** Texto con los huecos rellenos por orden. */
export function fillGaps(text, values) {
  let i = 0;
  return text.replace(/___/g, () => values[i++] ?? '___');
}

// ---------- Corrección ----------

/**
 * Corrige `given` (frase, lista de huecos, número de opción o lista de elecciones, según el tipo).
 * Devuelve {correct, solution, spelling, marks}; `marks` dice qué partes están bien en huecos, parejas y grupos.
 */
export function check(ex, given) {
  switch (ex.type) {
    case 'order':
    case 'blocks': {
      // Las fichas ya vienen escritas: solo cuenta el orden.
      const text = fold(given.join(' '));
      const hit = ex.answers.find((a) => fold(a) === text);
      return { correct: Boolean(hit), solution: hit || closest(text, ex.answers), spelling: false };
    }
    case 'translate':
    case 'transform':
      return checkSentence(given, ex.answers);
    case 'gap':
    case 'conjugate': {
      const typed = ex.answers.map((_, i) => given[i] ?? '');
      const hits = ex.answers.map((ok, i) => ok.find((a) => clean(a) === clean(typed[i])));
      const marks = hits.map((hit) => hit !== undefined);
      const loose = ex.answers.map((ok, i) => hits[i] ?? ok.find((a) => fold(a) === fold(typed[i])));
      return {
        correct: marks.every(Boolean),
        solution: fillGaps(ex.text, loose.map((a, i) => a ?? ex.answers[i][0])),
        spelling: !marks.every(Boolean) && loose.every((a) => a !== undefined),
        marks,
      };
    }
    case 'wrong':
      return { correct: given === ex.wrong, solution: ex.correction, spelling: false };
    case 'match': {
      const marks = ex.pairs.map(([, right], i) => given[i] === right);
      return { correct: marks.every(Boolean), solution: null, spelling: false, marks };
    }
    case 'classify': {
      const marks = Object.fromEntries(ex.groups.flatMap((g) => g.items.map((item) => [item, given[item] === g.name])));
      return { correct: Object.values(marks).every(Boolean), solution: null, spelling: false, marks };
    }
    default:
      throw new Error(`Tipo de ejercicio desconocido: ${ex.type}`);
  }
}

/** Frase alemana que se lee en voz alta tras responder, sin aclaraciones entre paréntesis. */
export function spoken(ex, result) {
  if (!result.solution) return '';
  return result.solution.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

// ---------- Sesión ----------
//
// Los ejercicios salen de fácil a difícil. El que se falla vuelve al final hasta acertarlo, pero para la nota
// solo cuenta la primera respuesta.

export const newSession = (count) => ({ queue: Array.from({ length: count }, (_, i) => i), first: {}, total: count });

export function advance(session, correct) {
  const [current, ...rest] = session.queue;
  session.first[current] ??= correct;
  session.queue = correct ? rest : [...rest, current];
  return session;
}

export const percent = (session) =>
  Math.round((Object.values(session.first).filter(Boolean).length / session.total) * 100);

/** ¿Sirve una sesión guardada para un tema de `count` ejercicios? */
export const validSession = (s, count) => Boolean(s) && s.total === count && Array.isArray(s.queue) && s.queue.length > 0
  && s.queue.every((i) => Number.isInteger(i) && i >= 0 && i < count) && typeof s.first === 'object' && s.first !== null;

// ---------- Progreso ----------
//
// Usa la misma forma que las colas para guardarse y sincronizarse igual: `hits` es la mejor nota (%),
// `space` la última + 1, `seen` las veces hechas y `right` las veces superadas.

/** Cuenta un ejercicio contestado en el día. */
export function countAnswer(deck, device, date = new Date()) {
  const today = ((deck.days[dayKey(date)] ??= {})[device] ??= { answers: 0, fresh: 0 });
  today.answers += 1;
}

export function finishTopic(deck, id, score, device, date = new Date()) {
  const c = (deck.cards[id] ??= { hits: 0, space: 1, seen: 0, right: 0, at: 0 });
  if (c.seen === 0) {
    const today = ((deck.days[dayKey(date)] ??= {})[device] ??= { answers: 0, fresh: 0 });
    today.fresh += 1;
  }
  c.hits = Math.max(c.hits, score);
  c.space = score + 1;
  c.seen += 1;
  if (score >= PASS) c.right += 1;
  c.at = Math.max(date.getTime(), c.at + 1);
}

export const passed = (deck, id) => (deck.cards[id]?.hits ?? 0) >= PASS;

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

/** Tema sugerido: el primero sin superar, por nivel y luego por número. */
export function suggested(topics, deck) {
  return [...topics].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.id.localeCompare(b.id))
    .find((t) => !passed(deck, t.id)) || null;
}

/** Ejercicios al azar de los temas superados, para el repaso mixto. */
export function mixed(topics, deck, count = 10, rand = Math.random) {
  const pool = topics.filter((t) => passed(deck, t.id)).flatMap((t) => t.exercises.map((ex) => ({ topic: t, ex })));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
