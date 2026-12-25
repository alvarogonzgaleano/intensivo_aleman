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
    core.answer(deck, ids, id, ok, 'pc');
    return id;
  });
}

test('acierto: space = primero + 3 · i², y si pasa del último, último + 1', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => core.hitSpace(i, 100, 10_000)), [103, 112, 127, 148, 175]);
  assert.equal(core.hitSpace(5, 100, 175), 175);
  assert.equal(core.hitSpace(5, 100, 174), 175);
  assert.equal(core.hitSpace(50, 100, 300), 301);
  const deck = core.newDeckState();
  assert.equal(core.answer(deck, LIST, 'w1', true, 'pc'), 5); // la primera pasa a ser w2, con space 2
  assert.equal(core.answer(deck, LIST, 'w2', true, 'pc'), 6);
});

test('en una cola corta la acertada pasa a ser la última', () => {
  const deck = core.newDeckState();
  assert.deepEqual(play(deck, [...'abc'], Array(6).fill(true)), [...'abcabc']);
  assert.equal(deck.cards.c.space, 9);
});

test('sale la de menor space y, en empate, la de menor id', () => {
  const deck = core.newDeckState();
  // Tras cuatro aciertos w1 tiene space 5 y empata con w5: sale antes w1.
  assert.deepEqual(play(deck, LIST, Array(8).fill(true)), ['w1', 'w2', 'w3', 'w4', 'w1', 'w5', 'w2', 'w6']);
});

test('fallo: space 1, sale otra vez y los aciertos vuelven a 0', () => {
  const deck = core.newDeckState();
  assert.deepEqual(play(deck, LIST, [true, false, false, true, true]), ['w1', 'w2', 'w2', 'w2', 'w3']);
  assert.equal(deck.cards.w2.hits, 1);
  core.answer(deck, LIST, 'w2', false, 'pc');
  assert.deepEqual([deck.cards.w2.space, deck.cards.w2.hits], [1, 0]);
});

test('solo se repite seguida una palabra recién fallada', () => {
  const deck = core.newDeckState();
  const rand = seeded(5);
  let previous = null;
  for (let t = 0; t < 3000; t++) {
    const id = core.nextId(deck, LIST);
    if (id === previous?.id) assert.equal(previous.ok, false, `tarjeta ${t}`);
    previous = { id, ok: rand() < 0.85 };
    core.answer(deck, LIST, id, previous.ok, 'pc');
  }
});

test('el progreso guardado con la regla anterior sigue valiendo', () => {
  const deck = core.newDeckState();
  const card = (hits, space) => ({ hits, space, seen: hits, right: hits, at: 1 });
  Object.assign(deck.cards, { w1: card(5, 96), w2: card(1, 6), w3: card(4, 48) });
  assert.equal(core.nextId(deck, LIST), 'w4');
  const order = play(deck, LIST, Array(400).fill(true));
  for (const id of ['w1', 'w2', 'w3']) assert.ok(order.includes(id), id);
  assert.ok(deck.cards.w1.hits > 5);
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

test('cifras de la pantalla de progreso', () => {
  const deck = core.newDeckState();
  const at = (day) => new Date(2027, 0, day, 10);
  core.answer(deck, LIST, 'w1', true, 'pc', at(1));
  core.answer(deck, LIST, 'w1', false, 'pc', at(3));
  core.answer(deck, LIST, 'w2', true, 'movil', at(3));
  const s = core.stats(deck, 300, at(3));
  assert.deepEqual([s.today.answers, s.today.fresh], [2, 1]);
  assert.deepEqual(s.week.map((d) => d.answers), [2, 0, 1, 0, 0, 0, 0]);
  assert.deepEqual([s.seen, s.total, s.answers, s.reviews, s.right], [2, 300, 3, 3, 2]);
});

test('nombre de la grabación: el mismo que calcula tools/build_audio.py', () => {
  assert.equal(core.audioKey(''), 'cbf29ce484222325');
  assert.equal(core.audioKey('a'), 'af63dc4c8601ec8c');
  assert.equal(core.audioFile('Schöne Grüße'), 'audio/2442ae538b6612f2.mp3');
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

test('une los verbos separados y las formas que no están en la tabla', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
  const { words } = read('words.json');
  const lookup = core.formIndex(words, read('forms.json'), read('verbs.json').verbs);
  const linked = (text) => Object.fromEntries(core.textParts(text, lookup).filter((p) => p.id).map((p) => [p.text, words.find((w) => w.id === p.id).word]));
  assert.equal(linked('Er ruft mich morgen an.').ruft, 'anrufen');
  assert.equal(linked('Steig endlich ein!').Steig, 'einsteigen');
  assert.equal(linked('Er geht an die Tür.').geht, 'gehen');
  assert.equal(linked('Das hat sie gesagt.').gesagt, 'sagen');
  assert.equal(linked('In den Strassen ist es ruhig.').Strassen, 'Straße');
});
