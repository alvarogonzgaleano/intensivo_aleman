import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../core.js';

test('ejemplo de fallos del usuario', () => {
  const q = core.newQueue(['a', 'b', 'c', 'd']);
  core.answer(q, false);
  assert.deepEqual(q.order, ['b', 'a', 'c', 'd']);
  core.answer(q, false);
  assert.deepEqual(q.order, ['a', 'b', 'c', 'd']);
});

test('ejemplo de aciertos del usuario', () => {
  const q = core.newQueue([...'abcdefghi']);
  const steps = [
    [true, 'bcdae'], [false, 'cbdae'], [true, 'bdace'], [true, 'dacbe'], [true, 'acbde'],
  ];
  for (const [ok, expected] of steps) {
    core.answer(q, ok);
    assert.deepEqual(q.order.slice(0, 5), [...expected]);
  }
  core.answer(q, true); // a, segundo acierto seguido: i=2 → posición 6
  assert.equal(core.streakOf(q, 'a'), 2);
  assert.deepEqual(q.order, [...'cbdefaghi']);
});

test('intervalo tras acierto: 2^i + 2', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(core.hitPosition), [4, 6, 10, 18, 34]);
  const q = core.newQueue([...'abcdefghijklmnopqrstuvwxyz']);
  // a acierta tres veces seguidas: posiciones 4, 6 y 10.
  core.answer(q, true); assert.equal(q.order.indexOf('a'), 3);
  while (core.current(q) !== 'a') core.answer(q, true);
  core.answer(q, true); assert.equal(q.order.indexOf('a'), 5);
  while (core.current(q) !== 'a') core.answer(q, true);
  core.answer(q, true); assert.equal(q.order.indexOf('a'), 9);
  assert.equal(core.streakOf(q, 'a'), 3);
});

test('un fallo pone la racha a 0', () => {
  const q = core.newQueue(['a', 'b', 'c', 'd', 'e']);
  core.answer(q, true);
  while (core.current(q) !== 'a') core.answer(q, true);
  core.answer(q, false);
  assert.equal(core.streakOf(q, 'a'), 0);
  assert.equal(q.order[1], 'a');
});

test('contadores del día', () => {
  const d = new Date(2026, 11, 2, 10);
  const q = core.newQueue(['a', 'b', 'c']);
  core.answer(q, false, d); core.answer(q, true, d); core.answer(q, true, d);
  assert.equal(q.newWordsByDay['2026-12-02'], 2);
  assert.equal(q.answersByDay['2026-12-02'], 3);
});

test('sync conserva las empezadas', () => {
  const q = core.newQueue(['a', 'b', 'c', 'd']);
  core.answer(q, true);
  core.sync(q, ['a', 'x', 'y', 'b', 'z']);
  assert.deepEqual(q.order, ['x', 'a', 'y', 'b', 'z']);
});

test('negrita en verbos separables y formas conjugadas', () => {
  const w = { word: 'anrufen', highlight: ['rufe', 'an'] };
  const bold = core.highlightParts(w, 'Ich rufe dich morgen an.').filter((p) => p.bold).map((p) => p.text);
  assert.deepEqual(bold, ['rufe', 'an']);
  const s = { word: 'schlafen', highlight: ['schläft'] };
  assert.deepEqual(core.highlightParts(s, 'Das Baby schläft.').filter((p) => p.bold).map((p) => p.text), ['schläft']);
});

test('palabras cortas solo como palabra completa', () => {
  const der = { word: 'der', highlight: ['Der'] };
  assert.equal(core.appears(der, 'Wo ist der Bahnhof?'), true);
  assert.equal(core.appears(der, 'Wir sind wieder zu Hause.'), false);
  assert.equal(core.appears({ word: 'Haus', highlight: [] }, 'Wir fahren nach Hause.'), true);
});

test('la lista real: cada tarjeta tiene tres frases válidas', () => {
  const json = JSON.parse(readFileSync(new URL('../../IntensivoAleman/Resources/words.json', import.meta.url)));
  const words = core.decodeDeck(json);
  assert.ok(words.length > 1000);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  words.forEach((w, i) => {
    const card = core.makeCard(w, words, i, rand);
    assert.equal(card.options.length, 3, w.id);
    assert.equal(card.options[card.correctIndex], w.sentence_de);
    card.options.forEach((s, j) => { if (j !== card.correctIndex) assert.equal(core.appears(w, s), false, `${w.id}: ${s}`); });
    const bold = core.highlightParts(w, w.sentence_de).filter((p) => p.bold).length;
    assert.ok(bold >= 1, `${w.id}: sin negrita`);
  });
});

test('pantalla de uso: ejemplos de la lista, familia y notas', () => {
  const deck = core.decodeDeck({ words: [
    { id: 'fahren', word: 'fahren', definition_en: 'to drive', sentence_de: 'Wir fahren nach Berlin.',
      highlight: ['fahren'], translations_en: ['We are driving to Berlin.'], root: 'fahr',
      usage_en: 'Takes "mit" for the vehicle.', examples: [{ de: 'Ich fahre mit dem Bus.', en: 'I go by bus.' }] },
    { id: 'fahrer', word: 'Fahrer', article: 'der', definition_en: 'driver', sentence_de: 'Der Fahrer wartet.', root: 'fahr' },
    { id: 'zug', word: 'Zug', definition_en: 'train', sentence_de: 'Mit dem Zug fahren wir schneller.', translations_en: ['By train we go faster.'], root: 'zieh' },
    { id: 'x', word: 'Fahrrad', definition_en: 'bike', sentence_de: 'Das Fahrrad ist neu.', root: 'rad' },
  ] });
  const info = core.usageInfo(deck[0], deck);
  assert.equal(info.usage, 'Takes "mit" for the vehicle.');
  assert.deepEqual(info.examples.map((e) => e.de),
    ['Ich fahre mit dem Bus.', 'Wir fahren nach Berlin.', 'Mit dem Zug fahren wir schneller.']);
  assert.equal(info.examples[2].en, 'By train we go faster.');
  assert.deepEqual(info.family.map((f) => f.id), ['fahrer']);
});
