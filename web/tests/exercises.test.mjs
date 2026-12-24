import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as ex from '../exercises.js';
import { newDeckState } from '../core.js';

const dir = new URL('../../data/topics/', import.meta.url);
const TOPICS = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir))));

/** Respuesta correcta de un ejercicio, tal como la da la pantalla. */
function solve(e, answer) {
  switch (e.type) {
    case 'order': case 'blocks': return [answer];
    case 'translate': case 'transform': return answer;
    case 'gap': case 'conjugate': return e.answers.map((a) => a[0]);
    case 'wrong': return e.wrong;
    case 'match': return e.pairs.map(([, r]) => r);
    default: return Object.fromEntries(e.groups.flatMap((g) => g.items.map((i) => [i, g.name])));
  }
}

test('todas las soluciones de todos los temas se dan por buenas', () => {
  for (const t of TOPICS) {
    for (const e of t.exercises) {
      const answers = ['order', 'blocks', 'translate', 'transform'].includes(e.type) ? e.answers : [null];
      for (const a of answers) assert.ok(ex.check(e, solve(e, a)).correct, `${t.id}: ${JSON.stringify(e)}`);
    }
  }
});

test('la frase escrita admite ss y falta de puntuación, pero no una umlaut ni una mayúscula olvidada', () => {
  const answers = ['Morgen gehe ich zu Fuß nach Zürich.'];
  assert.deepEqual(ex.checkSentence('Morgen gehe ich zu Fuss nach Zürich', answers),
    { correct: true, solution: answers[0], spelling: false });
  for (const s of ['Morgen gehe ich zu fuss nach Zürich.', 'morgen gehe ich zu Fuss nach Zürich.']) {
    assert.deepEqual(ex.checkSentence(s, answers), { correct: false, solution: answers[0], spelling: true });
  }
  assert.equal(ex.checkSentence('Das schlafende Kind', ['das schlafende Kind']).correct, true);
  assert.equal(ex.checkSentence('Morgen gehe ich zu Fuß nach Zurich.', answers).correct, false);
  assert.equal(ex.checkSentence('Morgen ich gehe zu Fuß nach Zürich.', answers).correct, false);
});

test('al fallar se enseña la solución más parecida', () => {
  const answers = ['Heute arbeite ich zu Hause.', 'Ich bin heute daheim.'];
  assert.equal(ex.checkSentence('Ich heute bin daheim', answers).solution, answers[1]);
});

test('huecos: cada uno se corrige aparte', () => {
  const e = { type: 'conjugate', text: 'Gestern ___ wir Pizza ___.', answers: [['haben'], ['gegessen']] };
  assert.deepEqual(ex.check(e, ['haben', 'geesst']), {
    correct: false, solution: 'Gestern haben wir Pizza gegessen.', spelling: false, marks: [true, false],
  });
});

test('huecos: una mayúscula mal puesta es un fallo y se avisa', () => {
  const e = { type: 'gap', text: 'Ich kaufe ein ___.', answers: [['Brot']] };
  const r = ex.check(e, ['brot']);
  assert.deepEqual([r.correct, r.spelling, r.solution], [false, true, 'Ich kaufe ein Brot.']);
  assert.equal(ex.check(e, ['Brot']).correct, true);
});

test('los ejercicios fallados vuelven al final y la nota cuenta la primera respuesta', () => {
  const s = ex.newSession(5);
  for (const ok of [true, false, true, true, true]) ex.advance(s, ok);
  assert.deepEqual(s.queue, [1]);
  ex.advance(s, false);
  ex.advance(s, true);
  assert.deepEqual(s.queue, []);
  assert.equal(ex.percent(s), 80);
});

test('un tema se supera con un 80 % y conserva la mejor nota', () => {
  const deck = newDeckState();
  ex.finishTopic(deck, 'S01', 75, 'pc', new Date(2026, 11, 24));
  assert.equal(ex.passed(deck, 'S01'), false);
  ex.finishTopic(deck, 'S01', 90, 'pc', new Date(2026, 11, 25));
  ex.finishTopic(deck, 'S01', 60, 'pc', new Date(2026, 11, 26));
  assert.equal(ex.passed(deck, 'S01'), true);
  const { hits, seen, right } = deck.cards.S01;
  assert.deepEqual([hits, seen, right], [90, 3, 1]);
});

test('se sugiere el primer tema sin superar por nivel', () => {
  const topics = [['S05', 'A2'], ['S06', 'A1'], ['S01', 'A1']].map(([id, level]) => ({ id, level, exercises: [1, 2] }));
  const deck = newDeckState();
  assert.equal(ex.suggested(topics, deck).id, 'S01');
  ex.finishTopic(deck, 'S01', 100, 'pc');
  assert.equal(ex.suggested(topics, deck).id, 'S06');
  ex.finishTopic(deck, 'S06', 100, 'pc');
  ex.finishTopic(deck, 'S05', 100, 'pc');
  assert.equal(ex.suggested(topics, deck), null);
  assert.equal(ex.mixed(topics, deck, 4).length, 4);
});

test('los términos de gramática y sus formas llevan a una palabra que existe', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
  const grammar = read('grammar.json');
  const ids = new Set([...read('words.json').words, ...grammar.words].map((w) => w.id));
  assert.equal(new Set(grammar.words.map((w) => w.id)).size, grammar.words.length);
  for (const [form, id] of Object.entries(grammar.forms)) assert.ok(ids.has(id), `${form} → ${id}`);
});
