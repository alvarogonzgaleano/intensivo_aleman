import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../core.js';

const read = (file) => JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url)));
const word = (w) => ({ highlight: [], translations_en: [], ...w });
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const LIST = Array.from({ length: 300 }, (_, i) => `w${i}`);
const order = (deck, ids) => core.queueOf(deck, ids).map((c) => c.id);

/** Contesta tarjetas y devuelve el orden en que salieron. */
function play(deck, ids, answers) {
  return answers.map((ok) => {
    const id = core.nextId(deck, ids);
    core.answer(deck, ids, id, ok, 'pc');
    return id;
  });
}

test('acierto: vuelve a la posición 3 · 2^i, como mucho la última', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => core.hitSpace(i, 10_000)), [6, 12, 24, 48, 96]);
  assert.equal(core.hitSpace(20, 10_000), 10_000);
  const deck = core.newDeckState();
  assert.equal(core.answer(deck, LIST, 'w0', true, 'pc'), 6);
  assert.deepEqual(order(deck, LIST).slice(0, 7), ['w1', 'w2', 'w3', 'w4', 'w5', 'w0', 'w6']);
  const few = [...'abc'];
  const small = core.newDeckState();
  assert.equal(core.answer(small, few, 'a', true, 'pc'), 3);
  assert.deepEqual(order(small, few), ['b', 'c', 'a']);
});

test('fallo: posición 1, sale otra vez, y los aciertos seguidos empiezan de cero', () => {
  const deck = core.newDeckState();
  assert.deepEqual(play(deck, LIST, [true, false, false, true]), ['w0', 'w1', 'w1', 'w1']);
  assert.equal(deck.cards.w1.hits, 1);
  assert.equal(order(deck, LIST).indexOf('w1'), 5);
  core.answer(deck, LIST, 'w2', false, 'pc');
  assert.equal(deck.cards.w2.hits, 0);
  assert.equal(core.nextId(deck, LIST), 'w2');
});

test('la cola es la misma que moviendo las palabras en una lista', () => {
  for (const accuracy of [1, 0.85, 0.5]) {
    const rand = seeded(7);
    const deck = core.newDeckState();
    const list = [...LIST];
    const hits = {};
    for (let t = 0; t < 4000; t++) {
      const id = list.shift();
      assert.equal(core.nextId(deck, LIST), id, `tarjeta ${t}`);
      const ok = rand() < accuracy;
      hits[id] = ok ? (hits[id] || 0) + 1 : 0;
      list.splice(ok ? Math.min(3 * 2 ** hits[id], LIST.length) - 1 : 0, 0, id);
      core.answer(deck, LIST, id, ok, 'pc', new Date(1e12 + t));
    }
    assert.deepEqual(order(deck, LIST), list);
  }
});

test('clave intermedia', () => {
  for (const [a, b] of [['00001', '00002'], ['00010', '000101'], ['', '00001'], ['0000z', '00010'], ['10202', undefined], ['zz', undefined]]) {
    const k = core.keyBetween(a, b);
    assert.ok(a < k && (b === undefined || k < b), `${a} < ${k} < ${b}`);
  }
});

test('se puede contestar una palabra que ya no es la primera, y con claves repetidas', () => {
  const deck = core.newDeckState();
  core.answer(deck, LIST, 'w3', false, 'pc');
  assert.equal(core.nextId(deck, LIST), 'w3');
  for (const id of ['w1', 'w2']) deck.cards[id] = { hits: 1, pos: '00006', seen: 1, right: 1, at: 1 };
  assert.equal(core.answer(deck, LIST, 'w3', true, 'pc'), 6);
  assert.ok(Math.abs(order(deck, LIST).indexOf('w3') - 5) <= 1);
});

test('contadores del día y días seguidos', () => {
  const ids = [...'abc'];
  const deck = core.newDeckState();
  const at = (day, h = 10) => new Date(2026, 11, day, h);
  core.answer(deck, ids, 'a', false, 'pc', at(20));
  core.answer(deck, ids, 'a', true, 'pc', at(22));
  core.answer(deck, ids, 'b', true, 'movil', at(23));
  assert.equal(core.answeredOn(deck, '2026-12-20'), 1);
  assert.equal(core.newOn(deck, '2026-12-22'), 0);
  assert.equal(core.answeredTotal(deck), 3);
  assert.equal(core.dayStreak(deck, at(23)), 2);
  assert.equal(core.dayStreak(deck, at(24)), 2); // hoy aún sin empezar
  assert.equal(core.dayStreak(deck, at(25)), 0);
});

test('fusión: gana el repaso más reciente y las tarjetas de cada aparato se suman', () => {
  const ids = [...'abcdef'];
  const base = core.newDeckState();
  core.answer(base, ids, 'a', true, 'pc', new Date(1000));
  const pc = structuredClone(base);
  const phone = structuredClone(base);
  core.answer(pc, ids, 'a', true, 'pc', new Date(2000));
  core.answer(phone, ids, 'a', false, 'movil', new Date(3000));
  core.answer(phone, ids, 'b', true, 'movil', new Date(4000));
  const one = core.mergeDeck(structuredClone(pc), phone);
  const two = core.mergeDeck(structuredClone(phone), pc);
  assert.deepEqual(one, two);
  assert.equal(one.cards.a.hits, 0);
  assert.equal(core.answeredTotal(one), 4);
  assert.deepEqual(core.mergeDeck(structuredClone(one), phone), one);
  assert.ok(ids.includes(core.nextId(one, ids)));
});

test('artículo y plural: ß = ss, sin mayúsculas, umlauts obligatorios', () => {
  const haus = word({ word: 'Haus', article: 'das', plural: 'Häuser', pos: 'noun' });
  assert.ok(core.checkNoun(haus, { article: 'das', plural: 'Häuser' }).correct);
  assert.ok(core.checkNoun(haus, { article: ' Das ', plural: 'die häuser' }).correct);
  assert.ok(core.checkNoun(haus, { article: 'das', plural: 'Ha\u0308user' }).correct);
  assert.deepEqual(core.checkNoun(haus, { article: 'der', plural: 'Hauser' }), { article: false, plural: false, correct: false });
  const fuss = word({ word: 'Fuß', article: 'der', plural: 'Füße', pos: 'noun' });
  assert.ok(core.checkNoun(fuss, { article: 'der', plural: 'Füsse' }).correct);
  const perron = word({ word: 'Perron', article: 'das', article_alt: ['der'], plural: 'Perrons', plural_alt: ['Perron'], pos: 'noun' });
  assert.ok(core.checkNoun(perron, { article: 'der', plural: 'Perron' }).correct);
});

test('qué se pregunta de cada palabra', () => {
  assert.equal(core.nounQuestion(word({ word: 'gehen', pos: 'verb' })), null);
  assert.equal(core.nounQuestion(word({ word: 'Milch', article: 'die', plural: null, pos: 'noun' })).plural, false);
  assert.equal(core.nounQuestion(word({ word: 'Eltern', article: 'die', plural: 'Eltern', pos: 'noun' })).plural, false);
  assert.equal(core.nounQuestion(word({ word: 'Lehrer', article: 'der', plural: 'Lehrer', pos: 'noun' })).plural, true);
});

test('palabras cortas solo como palabra completa', () => {
  const der = word({ word: 'der', highlight: ['Der'] });
  assert.equal(core.appears(der, 'Wo ist der Bahnhof?'), true);
  assert.equal(core.appears(der, 'Wir sind wieder zu Hause.'), false);
  assert.equal(core.appears(word({ word: 'Haus' }), 'Wir fahren nach Hause.'), true);
});

test('texto pulsable: verbo separable marcado y el resto enlazado', () => {
  const deck = [word({ id: 'anrufen', word: 'anrufen', highlight: ['rufe', 'an'] }), word({ id: 'ich', word: 'ich' }),
    word({ id: 'rufen', word: 'rufen' })];
  const lookup = core.formIndex(deck, { Ich: 'ich', rufe: 'rufen', dich: 'du' });
  const parts = core.textParts('Ich rufe dich morgen an.', lookup, deck[0]);
  assert.equal(parts.map((p) => p.text).join(''), 'Ich rufe dich morgen an.');
  assert.deepEqual(parts.filter((p) => p.bold).map((p) => p.text), ['rufe', 'an']);
  assert.deepEqual(parts.filter((p) => p.id).map((p) => p.id), ['ich', 'anrufen', 'du', 'anrufen']);
  assert.equal(lookup('constructor'), null);
});

const words = core.decodeDeck(read('words.json'));
const byId = new Map(words.map((w) => [w.id, w]));

test('lista real: cada tarjeta tiene tres frases y solo una sirve', () => {
  assert.ok(words.length > 10_000);
  const bySentence = Map.groupBy(words, (w) => w.sentence_de);
  const rand = seeded();
  const lookup = core.formIndex(words, read('forms.json'));
  words.forEach((w, i) => {
    const card = core.makeCard(w, words, i, rand);
    assert.equal(new Set(card.options).size, 3, w.id);
    assert.equal(card.options[card.correctIndex], w.sentence_de);
    card.options.forEach((s, j) => {
      if (j === card.correctIndex) return;
      assert.equal(core.appears(w, s), false, `${w.id}: ${s}`);
      const twin = bySentence.get(s).some((o) => core.glosses(o).some((g) => core.glosses(w).includes(g)));
      assert.ok(!twin, `${w.id}: «${s}» también sirve`);
    });
    assert.ok(core.textParts(w.sentence_de, lookup, w).some((p) => p.bold), `${w.id}: sin marcar`);
  });
});

test('lista real: todas las formas llevan a una palabra que existe', () => {
  for (const [form, id] of Object.entries(read('forms.json'))) assert.ok(byId.has(id), `${form} → ${id}`);
});

test('lista real: palabras suizas junto a su equivalente', () => {
  const at = (id) => words.findIndex((w) => w.id === id);
  assert.equal(at('velo'), at('fahrrad') + 1);
  assert.deepEqual(byId.get('fahrrad').swiss, ['das Velo']);
  assert.equal(byId.get('velo').root, byId.get('fahrrad').root);
  assert.ok(words.filter((w) => w.region === 'ch').length > 80);
});

test('página de la palabra: ejemplos y familia', () => {
  const page = core.wordPage(byId.get('fahrrad'), words);
  assert.ok(page.examples.length >= 3);
  assert.equal(new Set(page.examples.map((e) => e.de)).size, page.examples.length);
  assert.ok(page.family.length > 3 && page.family.every((w) => w.root === 'fahren'));
});
