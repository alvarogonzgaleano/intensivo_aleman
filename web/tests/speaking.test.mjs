import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../core.js';
import { available, bestMatch, compare, numberWord, phrases } from '../speaking.js';

const missed = (sentence, heard) => compare(sentence, heard).filter((w) => !w.ok).map((w) => w.text);
const { words } = JSON.parse(readFileSync(new URL('../../data/words.json', import.meta.url)));
const list = phrases(core.decodeDeck({ words }));

test('marca solo las palabras no reconocidas', () => {
  assert.deepEqual(missed('Der Hund schläft unter dem Tisch.', 'der Hund schläft unter dem Tisch'), []);
  assert.deepEqual(missed('Der Hund schläft unter dem Tisch.', 'der Mund schläft dem Tisch'), ['Hund', 'unter']);
  assert.deepEqual(missed('Er sucht seine Brille.', ''), ['Er', 'sucht', 'seine', 'Brille.']);
  assert.deepEqual(missed('Er sucht seine Brille.', 'äh er er sucht jetzt seine Brille ja'), []);
  assert.deepEqual(missed('Es ist schon spät.', 'es ist schön spät'), ['schon']);
  assert.deepEqual(missed('Der Mann sieht den Hund.', 'den Hund sieht der Mann'), ['Der', 'Mann', 'sieht']);
});

test('ß y ss, homófonos y palabras juntas o separadas valen igual', () => {
  assert.deepEqual(missed('Wir wohnen in derselben Straße.', 'wir wohnen in der selben Strasse'), []);
  assert.deepEqual(missed('Ich bleibe zu Hause, denn es regnet.', 'ich bleibe zuhause denn es regnet'), []);
  assert.deepEqual(missed('Ich weiß, dass er isst.', 'ich weiss das er ist'), []);
  assert.deepEqual(missed('Wir wollen uns wiedersehen.', 'wir wollen uns wieder sehen'), []);
  assert.deepEqual(missed("Hallo, wie geht's?", 'Hallo wie gehts'), []);
  assert.deepEqual(missed('Das ist – ehrlich gesagt – falsch.', 'das ist ehrlich gesagt falsch'), []);
});

test('los números valen en cifras y en letras', () => {
  assert.equal(numberWord(21), 'einundzwanzig');
  assert.equal(numberWord(2019), 'zweitausendneunzehn');
  assert.deepEqual(missed('Ich habe einen Bruder und zwei Schwestern.', 'ich habe 1 Bruder und 2 Schwestern'), []);
  assert.deepEqual(missed('Der Zug trifft um 9 Uhr ein.', 'der Zug trifft um neun Uhr ein'), []);
  assert.deepEqual(missed('Der Zweite Weltkrieg endete 1945.', 'der 2. Weltkrieg endete neunzehnhundertfünfundvierzig'), []);
  assert.deepEqual(missed('Das ist am 3. Oktober.', 'das ist am dritten Oktober'), []);
  assert.deepEqual(missed('Der Landkreis hat 200.000 Einwohner.', 'der Landkreis hat zweihunderttausend Einwohner'), []);
  assert.deepEqual(missed('Zur Halbzeit stand es 1:0.', 'zur Halbzeit stand es eins zu null'), []);
  assert.deepEqual(missed('Es sind 30 Grad.', 'es sind 13 Grad'), ['30']);
});

test('elige la mejor de las transcripciones', () => {
  assert.equal(bestMatch('Er sucht seine Brille.', ['er sucht seine Rille', 'er sucht seine Brille']).heard, 'er sucht seine Brille');
});

test('todas las frases de la lista se reconocen al decirlas tal cual', () => {
  assert.ok(list.length > 9000);
  assert.equal(new Set(list.map((p) => p.de)).size, list.length);
  assert.ok(list.every((p) => p.en));
  assert.deepEqual(list.filter((p) => missed(p.de, p.de).length).map((p) => p.de), []);
  assert.deepEqual(list.filter((p) => missed(p.de, p.de.toUpperCase().replace(/[.,!?]/g, '')).length).map((p) => p.de), []);
});

test('una frase fallada vuelve, pero no enseguida', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual(available(ids, ['a', 'b', 'c', 'd', 'e', 'f']), ['a', 'g']);
  assert.deepEqual(available(['a'], ['a']), ['a']);
});
