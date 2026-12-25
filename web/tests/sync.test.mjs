import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../core.js';
import { Store, LOCAL, parseState } from '../store.js';
import { syncOnce } from '../sync.js';
import { finishTopic } from '../exercises.js';
import { FakeServer, MemoryStorage } from './fake-server.mjs';

const LIST = ['haus', 'baum', ...Array.from({ length: 2345 }, (_, i) => `w${i}`)];
let n = 0;
let time = 1_000_000;
const device = () => { const s = new MemoryStorage(); return new Store(s, () => `aparato-${++n}`); };
function practise(store, id, ok = true) {
  const date = new Date((time += 1000));
  core.answer(store.state.decks.vocabulary, LIST, id, ok, store.device, date);
  store.touch('vocabulary', id, core.dayKey(date));
}
const cards = (store) => store.state.decks.vocabulary.cards;

test('lo practicado antes de tener usuario se conserva al entrar', async () => {
  const server = new FakeServer();
  const pc = device();
  practise(pc, 'haus');
  pc.setGoal('vocabulary', 80);
  assert.equal(pc.owner, LOCAL);
  pc.switchOwner('ana');
  await syncOnce(server.client('ana'), pc);
  assert.equal(server.user('ana').cards.size, 1);

  const phone = device();
  practise(phone, 'baum');
  phone.switchOwner('ana');
  await syncOnce(server.client('ana'), phone);
  assert.deepEqual(Object.keys(cards(phone)).sort(), ['baum', 'haus']);
  assert.equal(phone.state.settings.goals.vocabulary, 80);
  await syncOnce(server.client('ana'), pc);
  assert.deepEqual(cards(pc), cards(phone));
  assert.equal(core.answeredTotal(pc.state.decks.vocabulary), 2);
});

test('sin conexión nada se pierde y se sube después', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.switchOwner('ana');
  practise(pc, 'haus');
  server.down = true;
  await assert.rejects(syncOnce(server.client('ana'), pc));
  const reopened = new Store(pc.storage);
  assert.equal(Object.keys(reopened.state.dirty.cards).length, 1);
  server.down = false;
  await syncOnce(server.client('ana'), reopened);
  assert.equal(server.user('ana').cards.size, 1);
  assert.deepEqual(reopened.state.dirty, { cards: {}, days: {}, settings: false });
});

test('borrar solo en el aparato con la sesión cerrada no toca la nube', async () => {
  const server = new FakeServer();
  const phone = device();
  phone.switchOwner('ana');
  practise(phone, 'haus');
  await syncOnce(server.client('ana'), phone);

  phone.clearDevice(); // tras cerrar sesión
  assert.deepEqual(cards(phone), {});
  const reopened = new Store(phone.storage);
  assert.equal(reopened.owner, LOCAL);
  practise(reopened, 'baum');
  reopened.switchOwner('ana');
  await syncOnce(server.client('ana'), reopened);
  assert.deepEqual(Object.keys(cards(reopened)).sort(), ['baum', 'haus']);
  assert.equal(server.user('ana').cards.size, 2);
});

test('practicar sin sesión tras borrar el aparato no rebaja lo que la nube ya sabe', async () => {
  const server = new FakeServer();
  const phone = device();
  phone.switchOwner('ana');
  phone.setGoal('vocabulary', 80, 10);
  for (let i = 0; i < 4; i++) practise(phone, 'haus');
  await syncOnce(server.client('ana'), phone);
  const saved = { ...cards(phone).haus };
  phone.clearDevice();
  practise(phone, 'haus', false);
  practise(phone, 'baum');
  phone.switchOwner('ana');
  await syncOnce(server.client('ana'), phone);
  assert.deepEqual(cards(phone).haus, saved);
  assert.equal(server.user('ana').cards.get('vocabulary/haus').hits, 4);
  assert.ok(server.user('ana').cards.has('vocabulary/baum'));
});

test('las metas de un usuario no pasan a otro que entre después de borrar el aparato', async () => {
  const server = new FakeServer();
  const [phone, other] = [device(), device()];
  other.switchOwner('luis');
  other.setGoal('vocabulary', 20, 10);
  await syncOnce(server.client('luis'), other);
  phone.switchOwner('ana');
  phone.setGoal('vocabulary', 80, 999);
  phone.clearDevice();
  phone.switchOwner('luis');
  await syncOnce(server.client('luis'), phone);
  assert.equal(server.user('luis').profile.goals.vocabulary, 20);
  assert.equal(phone.state.settings.goals.vocabulary, 20);
});

test('un borrado hecho sin sesión en la versión anterior no borra la nube', async () => {
  const server = new FakeServer();
  const phone = device();
  phone.switchOwner('ana');
  practise(phone, 'haus');
  await syncOnce(server.client('ana'), phone);
  phone.resetEverywhere();
  delete phone.state.wipe; // así lo guardaba la versión anterior
  phone.save();
  const reopened = new Store(phone.storage);
  await syncOnce(server.client('ana'), reopened);
  assert.deepEqual(Object.keys(cards(reopened)), ['haus']);
  assert.equal(server.user('ana').cards.size, 1);
});

test('un borrado con la sesión abierta y sin conexión se aplica al volver, y solo una vez', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.switchOwner('ana');
  practise(pc, 'haus');
  await syncOnce(server.client('ana'), pc);
  pc.resetEverywhere();
  server.down = true;
  await assert.rejects(syncOnce(server.client('ana'), pc));
  server.down = false;
  const reopened = new Store(pc.storage);
  assert.equal(reopened.state.wipe, true);
  await syncOnce(server.client('ana'), reopened);
  assert.equal(server.user('ana').cards.size, 0);
  assert.equal(reopened.state.wipe, false);
});

test('una copia guardada sin conexión en otro aparato recupera lo borrado en la nube', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  for (const s of [pc, phone]) s.switchOwner('ana');
  practise(pc, 'haus');
  await syncOnce(server.client('ana'), pc);
  await syncOnce(server.client('ana'), phone);
  phone.resetEverywhere();
  await syncOnce(server.client('ana'), phone);
  const copy = pc.exportJson();
  await syncOnce(server.client('ana'), pc);
  assert.deepEqual(cards(pc), {});
  pc.importJson(copy);
  await syncOnce(server.client('ana'), pc);
  await syncOnce(server.client('ana'), phone);
  assert.deepEqual(Object.keys(cards(phone)), ['haus']);
});

test('más de 1000 tarjetas: se suben y se bajan todas', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.switchOwner('ana');
  for (let i = 0; i < 2345; i++) practise(pc, `w${i}`);
  await syncOnce(server.client('ana'), pc);
  const phone = device();
  phone.switchOwner('ana');
  await syncOnce(server.client('ana'), phone);
  assert.equal(Object.keys(cards(phone)).length, 2345);
});

test('borrar todo llega a los demás aparatos, y no al revés', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  for (const s of [pc, phone]) { s.switchOwner('ana'); }
  practise(pc, 'haus');
  await syncOnce(server.client('ana'), pc);
  await syncOnce(server.client('ana'), phone);
  practise(phone, 'baum');
  pc.resetEverywhere();
  await syncOnce(server.client('ana'), pc);
  assert.equal(server.user('ana').cards.size, 0);
  await syncOnce(server.client('ana'), phone);
  assert.deepEqual(cards(phone), {});
  assert.equal(server.user('ana').cards.size, 0);
});

test('dos usuarios en el mismo aparato no mezclan su progreso', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.switchOwner('ana');
  practise(pc, 'haus');
  await syncOnce(server.client('ana'), pc);
  pc.switchOwner('luis');
  await syncOnce(server.client('luis'), pc);
  assert.deepEqual(cards(pc), {});
  assert.equal(server.user('luis').cards.size, 0);
  pc.switchOwner('ana');
  assert.deepEqual(Object.keys(cards(pc)), ['haus']);
});

test('copia en archivo: ida y vuelta, también después de borrar', () => {
  const pc = device();
  practise(pc, 'haus');
  const copy = pc.exportJson();
  pc.clearDevice();
  practise(pc, 'baum');
  assert.equal(pc.importJson(copy), true);
  assert.deepEqual(Object.keys(cards(pc)).sort(), ['baum', 'haus']);
  assert.equal(pc.state.dirty.cards['vocabulary/haus'], 1);
  assert.equal(pc.importJson('hola'), false);
  assert.equal(pc.importJson('{"order":[],"progress":{}}'), false);
});

test('si la base de datos aún no admite los temas, lo demás se sincroniza y ellos quedan pendientes', async () => {
  const server = new FakeServer();
  const store = new Store(new MemoryStorage(), () => 'pc');
  store.switchOwner('ana');
  core.answer(store.state.decks.vocabulary, 10, 'haus', true, 'pc');
  store.touch('vocabulary', 'haus', core.dayKey());
  finishTopic(store.state.decks.topics, 'S01', 90, 'pc');
  store.touch('topics', 'S01', core.dayKey());

  const client = server.client('ana');
  const old = { ...client, async rpc(name, args) {
    if ([...args.p_cards, ...args.p_days].some((r) => r.deck === 'topics')) return { data: null, error: { code: '23514' } };
    return client.rpc(name, args);
  } };
  await syncOnce(old, store);
  assert.deepEqual([...server.user('ana').cards.keys()], ['vocabulary/haus']);
  assert.deepEqual(Object.keys(store.state.dirty.cards), ['topics/S01']);

  await syncOnce(client, store);
  assert.equal(server.user('ana').cards.get('topics/S01').hits, 90);
  assert.deepEqual(store.state.dirty.cards, {});
});

test('un aparato que estrena una cola descarga lo que su versión anterior se saltó', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  for (const s of [pc, phone]) s.switchOwner('ana');
  practise(pc, 'haus');
  await syncOnce(server.client('ana'), pc);
  core.answer(pc.state.decks.speaking, ['haus'], 'haus', true, pc.device);
  pc.touch('speaking', 'haus', core.dayKey());
  await syncOnce(server.client('ana'), pc);

  // El otro aparato, con la versión sin Speaking, ya ha descargado hasta después de esas filas.
  phone.state.cursor = new Date(Date.now() + 3600_000).toISOString();
  const saved = JSON.parse(JSON.stringify(phone.state));
  delete saved.decks.speaking;
  phone.state = parseState(saved);
  assert.equal(phone.state.refetch, true);
  await syncOnce(server.client('ana'), phone);
  assert.equal(phone.state.decks.speaking.cards.haus.hits, 1);
  assert.equal(parseState(JSON.parse(JSON.stringify(phone.state))).refetch, undefined);
});
