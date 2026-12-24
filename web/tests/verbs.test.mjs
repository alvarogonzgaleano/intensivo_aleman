import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../core.js';
import * as logic from '../verbs.js';
import { Store, parseState } from '../store.js';

const read = (file) => JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url)));
const verbs = logic.decodeVerbs(read('verbs.json'));
const verb = (name) => verbs.find((v) => v.verb === name);
const forms = (name, tense) => logic.conjugate(verb(name), logic.tenseById.get(tense)).map((r) => r.forms[0]);
const third = (name, tense) => forms(name, tense)[2];

test('tiempos simples: regulares, fuertes, separables y modales', () => {
  assert.deepEqual(forms('machen', 'praesens'), ['mache', 'machst', 'macht', 'machen', 'macht', 'machen']);
  assert.deepEqual(forms('sein', 'praesens'), ['bin', 'bist', 'ist', 'sind', 'seid', 'sind']);
  assert.deepEqual(forms('arbeiten', 'praeteritum'), ['arbeitete', 'arbeitetest', 'arbeitete', 'arbeiteten', 'arbeitetet', 'arbeiteten']);
  assert.deepEqual(forms('rechnen', 'praesens'), ['rechne', 'rechnest', 'rechnet', 'rechnen', 'rechnet', 'rechnen']);
  assert.deepEqual(forms('lernen', 'praesens')[2], 'lernt');
  assert.deepEqual(forms('sammeln', 'praesens'), ['sammle', 'sammelst', 'sammelt', 'sammeln', 'sammelt', 'sammeln']);
  assert.deepEqual(forms('können', 'praesens'), ['kann', 'kannst', 'kann', 'können', 'könnt', 'können']);
  assert.deepEqual(forms('anrufen', 'praeteritum'), ['rief an', 'riefst an', 'rief an', 'riefen an', 'rieft an', 'riefen an']);
  assert.deepEqual(forms('nehmen', 'praesens').slice(0, 3), ['nehme', 'nimmst', 'nimmt']);
  assert.equal(third('wiederherstellen', 'praesens'), 'stellt wieder her');
  assert.equal(third('gehen', 'k1'), 'gehe');
  assert.equal(third('kommen', 'k2'), 'käme');
});

test('tiempos compuestos: haben o sein, reflexivos y pasivas', () => {
  assert.deepEqual(forms('gehen', 'perfekt'), ['bin gegangen', 'bist gegangen', 'ist gegangen', 'sind gegangen', 'seid gegangen', 'sind gegangen']);
  assert.deepEqual(forms('freuen', 'perfekt').slice(0, 2), ['habe mich gefreut', 'hast dich gefreut']);
  assert.equal(third('ausdenken', 'praesens'), 'denkt sich aus');
  assert.equal(forms('ausdenken', 'praesens')[0], 'denke mir aus');
  assert.equal(third('anrufen', 'futur1'), 'wird anrufen');
  assert.equal(third('machen', 'futur2'), 'wird gemacht haben');
  assert.equal(third('kommen', 'k2-perfekt'), 'wäre gekommen');
  assert.equal(third('machen', 'p-praesens'), 'wird gemacht');
  assert.equal(third('machen', 'p-perfekt'), 'ist gemacht worden');
  assert.equal(third('machen', 'p-futur1'), 'wird gemacht werden');
  assert.equal(third('machen', 'p-futur2'), 'wird gemacht worden sein');
  assert.equal(third('öffnen', 'z-perfekt'), 'ist geöffnet gewesen');
  assert.equal(third('öffnen', 'z-k2-futur2'), 'würde geöffnet gewesen sein');
});

test('imperativo, infinitivos y participios', () => {
  assert.deepEqual(forms('sprechen', 'imperativ'), ['sprich', 'sprecht', 'sprechen Sie']);
  assert.deepEqual(forms('fahren', 'imperativ')[0], 'fahr');
  assert.deepEqual(forms('sein', 'imperativ'), ['sei', 'seid', 'seien Sie']);
  assert.deepEqual(forms('anmelden', 'imperativ'), ['melde an', 'meldet an', 'melden Sie an']);
  assert.deepEqual(forms('beeilen', 'imperativ'), ['beeil dich', 'beeilt euch', 'beeilen Sie sich']);
  assert.deepEqual(forms('anrufen', 'infinit'), ['anzurufen', 'angerufen haben', 'anrufend', 'angerufen']);
  assert.deepEqual(forms('gehen', 'infinit')[0], 'zu gehen');
});

test('no hay fichas de formas que no existen', () => {
  const has = (name, tense) => logic.applies(verb(name), logic.tenseById.get(tense));
  assert.equal(has('können', 'imperativ'), false);
  assert.equal(has('regnen', 'imperativ'), false);
  for (const name of ['gehen', 'freuen', 'helfen', 'regnen', 'wohnen']) assert.equal(has(name, 'p-praesens'), false, name);
  assert.equal(has('bauen', 'p-praesens'), true);
  assert.deepEqual(logic.conjugate(verb('regnen'), logic.tenseById.get('praesens')).map((r) => r.label), ['es', 'sie']);
});

test('corrección: ß = ss, umlauts obligatorios, variantes y pronombre de más', () => {
  const row = (name, tense, i) => logic.conjugate(verb(name), logic.tenseById.get(tense))[i];
  assert.ok(logic.checkRow(row('heißen', 'praesens', 0), 'heisse'));
  assert.ok(logic.checkRow(row('heißen', 'praesens', 0), ' Ich heiße '));
  assert.ok(logic.checkRow(row('können', 'praesens', 3), 'können'));
  assert.ok(!logic.checkRow(row('können', 'praesens', 3), 'konnen'));
  assert.ok(logic.checkRow(row('stehen', 'k2', 0), 'stände') && logic.checkRow(row('stehen', 'k2', 0), 'stünde'));
  assert.ok(logic.checkRow(row('stehen', 'perfekt', 0), 'bin gestanden')); // uso suizo
  assert.ok(logic.checkRow(row('gehen', 'praesens', 2), 'er geht') && logic.checkRow(row('gehen', 'praesens', 5), 'Sie gehen'));
  assert.ok(logic.checkRow(row('kommen', 'imperativ', 2), 'kommen Sie!'));
  assert.ok(!logic.checkRow(row('gehen', 'praesens', 2), 'gehen'));
  assert.ok(!logic.checkRow(row('gehen', 'praesens', 2), ''));
});

test('lista real: cada ficha se puede contestar y ninguna forma sale vacía o repetida', () => {
  assert.ok(verbs.length > 1800);
  assert.equal(new Set(verbs.map((v) => v.id)).size, verbs.length);
  assert.equal(new Set(logic.TENSES.map((t) => t.id)).size, logic.TENSES.length);
  const wordIds = new Set(read('words.json').words.map((w) => w.id));
  for (const v of verbs) {
    assert.ok(wordIds.has(v.id) || (v.sentence_de && v.translation_en), v.id);
    assert.ok(logic.LEVELS.includes(v.level), v.id);
    for (const t of logic.TENSES) {
      if (!logic.applies(v, t)) continue;
      assert.ok(logic.cardId(v, t).length <= 120);
      for (const row of logic.conjugate(v, t)) {
        assert.ok(row.forms.length > 0, `${v.id} ${t.id}`);
        for (const f of row.forms) assert.match(f, /^[a-zäöüß]+( ([a-zäöüß]+|Sie))*$/, `${v.id} ${t.id}: «${f}»`);
        assert.ok(logic.checkRow(row, row.forms[0]), `${v.id} ${t.id}`);
      }
    }
  }
});

test('cola: los verbos entran por nivel y los tiempos activos se alternan', () => {
  const queue = logic.buildQueue(verbs, { praesens: 1, perfekt: 1 });
  assert.deepEqual(queue.ids.slice(0, 4), ['verb_sein:praesens', 'verb_sein:perfekt', 'werden:praesens', 'werden:perfekt']);
  const levels = queue.cards.map((c) => logic.LEVELS.indexOf(c.verb.level));
  assert.deepEqual(levels, [...levels].sort());
});

test('cola: activar un tiempo más tarde lo mezcla desde ese momento', () => {
  const deck = core.newDeckState();
  let active = { praesens: 1 };
  let queue = logic.buildQueue(verbs, active);
  const play = (n) => Array.from({ length: n }, () => {
    const id = core.nextId(deck, queue.ids, queue.start);
    core.answer(deck, queue.ids, id, true, 'pc', new Date(), queue.start);
    return id;
  });
  play(300);
  active = { ...active, perfekt: logic.entryPoint(verbs, logic.tenseById.get('perfekt'), deck, queue) };
  assert.ok(active.perfekt > 1);
  queue = logic.buildQueue(verbs, active);
  const next = play(60);
  const fresh = next.filter((id) => id.endsWith(':perfekt'));
  assert.ok(fresh.length > 10 && fresh.length < 50, `${fresh.length} de 60`);
  // Al quitarlo y volver a activarlo sigue donde estaba.
  const again = logic.buildQueue(verbs, { ...active, perfekt: logic.entryPoint(verbs, logic.tenseById.get('perfekt'), deck, logic.buildQueue(verbs, { praesens: 1 })) });
  assert.ok(again.cards.filter((c) => !deck.cards[c.id]).every((c) => c.start >= 1));
  assert.ok(Object.values(deck.cards).every((c) => c.space >= 1));
});

test('se enseña la conjugación la primera vez y tras un fallo', () => {
  assert.equal(logic.showsFirst(undefined), true);
  assert.equal(logic.showsFirst({ hits: 0, seen: 3 }), true);
  assert.equal(logic.showsFirst({ hits: 1, seen: 1 }), false);
});

test('los tiempos activos se guardan con los ajustes y no se pierden al cambiar la meta', () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const store = new Store(storage, () => 'pc');
  store.setTenses({ praesens: 1, perfekt: 12 });
  store.setGoal('verbs', 20);
  const { goals } = new Store(storage).state.settings;
  assert.deepEqual(goals.tenses, { praesens: 1, perfekt: 12 });
  assert.equal(goals.verbs, 20);
  assert.deepEqual(parseState({ version: 1, decks: {}, settings: { goals: { vocabulary: 50 }, at: 1 } }).settings.goals.tenses, {});
});
