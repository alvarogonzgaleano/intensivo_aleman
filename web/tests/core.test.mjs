import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../core.js';

const read = (file) => JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url)));
const word = (w) => ({ highlight: [], translations_en: [], ...w });
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const LIST = Array.from({ length: 300 }, (_, i) => `w${i + 1}`);

/** Contesta tarjetas y devuelve el orden en que salieron. */
function play(deck, ids, answers) {
  return answers.map((ok) => {
    const id = core.nextId(deck, ids);
    core.answer(deck, ids.length, id, ok, 'pc');
    return id;
  });
}

test('space: 3 · 2^i al acertar, como mucho el total, y 1 al fallar', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => core.hitSpace(i, 10_000)), [6, 12, 24, 48, 96]);
  assert.equal(core.hitSpace(20, 10_000), 10_000);
  const deck = core.newDeckState();
  assert.equal(core.answer(deck, 300, 'w1', true, 'pc'), 6);
  assert.equal(core.answer(deck, 300, 'w1', true, 'pc'), 12);
  assert.equal(core.answer(deck, 300, 'w1', false, 'pc'), 1);
  assert.equal(core.answer(deck, 300, 'w1', true, 'pc'), 6);
});

test('sale la de menor space y, en empate, la de menor id', () => {
  const deck = core.newDeckState();
  // w1…w5 pasan a space 6 y empatan con w6: sale antes w1, que tiene menor id.
  assert.deepEqual(play(deck, LIST, Array(12).fill(true)),
    ['w1', 'w2', 'w3', 'w4', 'w5', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w6']);
  assert.equal(core.nextId(deck, LIST), 'w7');
});

test('una palabra fallada tiene space 1 y sale otra vez', () => {
  const deck = core.newDeckState();
  assert.deepEqual(play(deck, LIST, [true, false, false, true, true]), ['w1', 'w2', 'w2', 'w2', 'w3']);
});

test('el space de una palabra no cambia mientras no se contesta', () => {
  const deck = core.newDeckState();
  play(deck, LIST, [true]);
  play(deck, LIST, Array(4).fill(true));
  assert.equal(deck.cards.w1.space, 6);
});

test('contadores del día y días seguidos', () => {
  const ids = [...'abc'];
  const deck = core.newDeckState();
  const at = (day, h = 10) => new Date(2026, 11, day, h);
  core.answer(deck, 3, 'a', false, 'pc', at(20));
  core.answer(deck, 3, 'a', true, 'pc', at(22));
  core.answer(deck, 3, 'b', true, 'movil', at(23));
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
  core.answer(base, 3, 'a', true, 'pc', new Date(1000));
  const pc = structuredClone(base);
  const phone = structuredClone(base);
  core.answer(pc, 3, 'a', true, 'pc', new Date(2000));
  core.answer(phone, 3, 'a', false, 'movil', new Date(3000));
  core.answer(phone, 3, 'b', true, 'movil', new Date(4000));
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
