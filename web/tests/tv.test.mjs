import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as tv from '../tv.js';
import { AiError, Budget } from '../articles-ai.js';
import { Articles, MemoryBackend } from '../articles-store.js';
import { SCHEMA, buildPrompt, createTests, estimatePart } from '../tv-ai.js';
import { VIDEOS, VideoBank } from '../tv-store.js';
import { Store } from '../store.js';
import { syncOnce } from '../sync.js';
import { FakeServer, MemoryStorage } from './fake-server.mjs';

const half = () => 0.5;

// ---------- Subtítulos ----------

const SRT = `\ufeff1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Guten Morgen,</i>\r\nHerr M\u00fcller!\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,000\r\n{\\an8}- Wo ist er?\r\n- Weg.\r\n\r\n3\r\n01:00:00,000 --> 01:00:02,000\r\n\r\n`;

test('lee .srt y .vtt, y da la misma huella para el mismo subtítulo', async () => {
  const srt = tv.parseSubtitles(SRT);
  assert.deepEqual(srt, [
    { start: 1, end: 3.5, text: 'Guten Morgen,\nHerr Müller!' },
    { start: 4, end: 6, text: '- Wo ist er?\n- Weg.' },
  ]);
  const vtt = tv.parseSubtitles('WEBVTT\n\nNOTE nada\n\n00:01.000 --> 00:03.500 line:90%\nGuten Morgen,\n<c.gelb>Herr Müller!</c>\n\nzwei\n00:04.000 --> 00:06.000\n- Wo ist er?\n- Weg.\n');
  assert.deepEqual(vtt, srt);
  assert.match(await tv.subtitleId(srt), /^[0-9a-f]{32}$/);
  assert.equal(await tv.subtitleId(srt), await tv.subtitleId(vtt));
  assert.deepEqual(tv.parseSubtitles('Hola, esto no es un subtítulo'), []);
});

test('entiende los .srt que no están en UTF-8', () => {
  const latin = Uint8Array.from('Tschüss, Größe', (c) => c.charCodeAt(0));
  assert.equal(tv.decodeSubtitles(latin), 'Tschüss, Größe');
  assert.equal(tv.decodeSubtitles(new TextEncoder().encode('Tschüss')), 'Tschüss');
  assert.equal(tv.decodeSubtitles(new Uint8Array([0xff, 0xfe, 0xfc, 0])).at(-1), 'ü');
});

test('quita de lo dicho los ruidos, la música y quién habla', () => {
  assert.equal(tv.spoken('[Tür knallt]\nANNA: Komm (leise) her!\n♪ La la ♪'), 'Komm her!');
  assert.equal(tv.spoken('- Wo ist er?\n- Weg.'), 'Wo ist er? Weg.');
});

test('distingue el alemán de otros idiomas y un subtítulo de otra versión', () => {
  const cue = (text) => [{ start: 0, end: 2, text }];
  assert.ok(tv.looksGerman(cue('Ich habe dir doch gesagt, dass das nicht geht. Komm mal mit, wir müssen hier weg.')));
  assert.equal(tv.looksGerman(cue('I told you that this was not going to work. Come on, we have to leave now, he is in there.')), false);
  assert.equal(tv.looksGerman(cue('Ya te he dicho que eso no puede ser. Ven conmigo, tenemos que irnos de aquí.')), false);
  assert.equal(tv.mismatch([{ start: 5300, end: 5302, text: 'x' }], 5400), null);
  assert.equal(tv.mismatch([{ start: 5300, end: 5302, text: 'x' }], 2700), 'long');
  assert.equal(tv.mismatch([{ start: 1300, end: 1302, text: 'x' }], 5400), 'short');
});

test('lee las pistas de un .mp4 y rechaza lo que no lo es', async () => {
  const box = (type, ...inside) => {
    const body = Buffer.concat(inside.map((b) => Buffer.from(b)));
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const track = (kind, codec) => box('trak', box('mdia', box('hdlr', Buffer.alloc(8), kind, Buffer.alloc(12)),
    box('minf', box('stbl', box('stsd', Buffer.alloc(8), box(codec, Buffer.alloc(16)))))));
  const file = (...boxes) => new Blob([box('ftyp', 'isom'), ...boxes]);
  assert.deepEqual(await tv.mp4Tracks(file(box('mdat', Buffer.alloc(5000)), box('moov', track('vide', 'avc1'), track('soun', 'mp4a')))), { video: 'avc1', audio: 'mp4a' });
  assert.deepEqual(await tv.mp4Tracks(file(box('moov', track('vide', 'avc1')))), { video: 'avc1' });
  assert.equal(await tv.mp4Tracks(new Blob(['\x1aE\xdf\xa3 esto es un mkv, no un mp4'])), null);
  assert.equal(await tv.mp4Tracks(file()), null);
});

// ---------- Cortes ----------

/** Película de `minutes` minutos: una frase cada 4 segundos y un silencio cada 40. */
function film(minutes) {
  const cues = [];
  for (let t = 0, i = 0; t < minutes * 60 - 5; t += 4, i++) cues.push({ start: t, end: t + (i % 10 === 9 ? 2 : 3.5), text: `Das ist die Zeile ${i} von diesem Film.` });
  return cues;
}

test('solo para en los silencios', () => {
  const cues = film(5);
  assert.ok(tv.pauses(cues).every((i) => i % 10 === 9 || i === cues.length - 1));
  // Una frase larga que sigue sonando tapa el silencio de otra más corta.
  assert.deepEqual(tv.pauses([{ start: 0, end: 10 }, { start: 1, end: 2 }, { start: 5, end: 6 }]), [2]);
});

test('divide la película en tramos de media hora con un test cada cinco minutos', () => {
  const cues = film(90);
  const parts = tv.splitParts(cues);
  assert.equal(parts.length, 3);
  assert.equal(parts.reduce((n, p) => n + p.tests, 0), 18);
  assert.equal(parts[0].from, 0);
  assert.equal(parts.at(-1).to, cues.length - 1);
  parts.slice(1).forEach((p, i) => { assert.equal(p.from, parts[i].to + 1); assert.equal(p.start, parts[i].end); });
  assert.equal(tv.splitParts(film(3)).length, 1);
  assert.equal(tv.splitParts(film(3))[0].tests, 1);
  assert.equal(tv.splitParts([{ start: 0, end: 2, text: 'Hallo.' }])[0].tests, 0);
  assert.deepEqual(tv.splitParts([]), []);
});

const movie = (changes) => ({ ...tv.newVideo({ title: 'Film', subs: 'a'.repeat(32), duration: 5400, level: 'B1', auto: true }, 1000), ...changes });
const testAt = (at, answer = 1) => ({ at, scene: Math.max(0, at - 100), question: `Frage ${at}?`, options: ['a', 'b', 'c', 'd'], answer, explanation: 'Weil.', quote: 'Ja.' });

test('pide el tramo que se ve y el siguiente solo cuando se acerca', () => {
  const parts = tv.splitParts(film(90));
  const video = movie({});
  assert.equal(tv.neededPart(parts, video, 0).n, 0);
  assert.equal(tv.neededPart(parts, video, 4000).n, 2); // quien salta no paga lo que se ha saltado
  video.parts = [tv.newPart(0, 'B1', [testAt(300)])];
  assert.equal(tv.neededPart(parts, video, 100), null);
  assert.equal(tv.neededPart(parts, video, parts[0].end - 500).n, 1);
  video.offset = 60;
  assert.equal(tv.neededPart(parts, video, parts[0].end - 570), null);
});

// ---------- Tests ----------

const raw = (after, changes = {}) => ({ scene_line: Math.max(0, after - 30), after_line: after, question: `Frage ${after}?`, correct: 'richtig', wrong_1: 'falsch a',
  wrong_2: 'falsch b', wrong_3: 'falsch c', explanation: 'Weil es gesagt wird.', quote_from: after - 3, quote_to: after - 2, ...changes });

test('acepta solo tests con una pausa real y una respuesta ya dicha', () => {
  const cues = film(30);
  const [part] = tv.splitParts(cues);
  const [good] = tv.usableTests([raw(79)], cues, part, half);
  assert.equal(good.at, cues[79].end + 0.4);
  assert.equal(good.scene, cues[49].start - 0.5);
  assert.equal(good.options[good.answer], 'richtig');
  assert.equal(good.quote, `${cues[76].text}\n${cues[77].text}`);
  const bad = [raw(79, { wrong_1: 'Richtig.' }), raw(79, { quote_from: 80, quote_to: 81 }), raw(72), raw(79, { quote_to: 90 }),
    raw(79, { explanation: ' ' }), raw(9999), raw(79, { quote_from: 10, quote_to: 70 }), null];
  assert.deepEqual(tv.usableTests(bad, cues, part), []);
  assert.deepEqual(tv.usableTests(undefined, cues, part), []);
  // Una pausa señalada unas líneas antes pasa al silencio siguiente.
  assert.equal(tv.usableTests([raw(77)], cues, part)[0].at, cues[79].end + 0.4);
  // Dos tests nunca van a menos de dos minutos y medio.
  assert.equal(tv.usableTests([raw(79), raw(89), raw(149)], cues, part).length, 2);
});

test('la escena que se repite nunca enseña más de cinco minutos', () => {
  const cues = film(30);
  const [part] = tv.splitParts(cues);
  const [t] = tv.usableTests([raw(199, { scene_line: 0 })], cues, part);
  assert.equal(t.at - t.scene, 60);
});

test('el test sale al pasar por su pausa y solo si no se ha contestado', () => {
  const video = movie({ offset: 2, parts: [tv.newPart(1, 'B1', [testAt(2000)]), tv.newPart(0, 'B1', [testAt(300), testAt(600)])] });
  assert.equal(tv.dueTest(video, 301, 301.9), null);
  assert.equal(tv.dueTest(video, 301.9, 302.1).test.at, 300);
  video.parts[1].answers[0] = 1;
  assert.equal(tv.dueTest(video, 301.9, 302.1), null);
  assert.deepEqual(tv.allTests(video).map((t) => t.test.at), [300, 600, 2000]);
});

// ---------- Dictados ----------

test('dicta después de cada cinco tests; uno anulado no cuenta', () => {
  const video = movie({ parts: [tv.newPart(0, 'B1', [300, 600, 900, 1200, 1500].map((t) => testAt(t)))] });
  video.parts[0].answers = [1, 1, 1, 1, null];
  assert.equal(tv.dictationDue(video), false);
  video.parts[0].answers[4] = 0;
  assert.equal(tv.dictationDue(video), true);
  video.dictations = [{ start: 1, end: 2, text: 'x', given: '', ok: null }];
  assert.equal(tv.dictationDue(video), true);
  video.dictations.push({ start: 3, end: 4, text: 'x', given: '', ok: false });
  assert.equal(tv.dictationDue(video), false);
});

test('elige una frase entera, ya vista y que no se haya dictado', () => {
  const cues = [
    { start: 10, end: 13, text: '- Kommst du heute mit?\n- Nein, ich kann nicht.' },
    { start: 20, end: 23, text: 'Ich habe den Schlüssel im Auto vergessen.' },
    { start: 30, end: 33, text: 'und dann bin ich nach Hause gegangen' },
    { start: 40, end: 40.8, text: 'Das geht dich doch wirklich überhaupt nichts an.' },
    { start: 50, end: 53, text: 'Um 12 Uhr treffen wir uns vor dem Haus.' },
    { start: 60, end: 63, text: 'Morgen fahren wir alle zusammen ans Meer.' },
  ];
  const video = movie({});
  assert.equal(tv.pickDictation(cues, video, 55, half).text, 'Ich habe den Schlüssel im Auto vergessen.');
  video.dictations = [{ start: 20 }];
  assert.equal(tv.pickDictation(cues, video, 55, half).text, 'und dann bin ich nach Hause gegangen');
  video.dictations.push({ start: 30 });
  assert.equal(tv.pickDictation(cues, video, 55, half), null);
  assert.equal(tv.pickDictation(cues, video, 64, half).start, 60);
});

test('compara el dictado: ß vale como ss, la puntuación no cuenta y las mayúsculas sí', () => {
  const text = 'Du weißt, dass die Straße heute Abend gesperrt ist.';
  assert.deepEqual(tv.dictationParts(text), { before: ['Du', 'weißt,'], hidden: ['dass', 'die', 'Straße', 'heute', 'Abend'], after: ['gesperrt', 'ist.'] });
  const good = (given) => tv.compareDictation(text, given);
  assert.equal(good('dass die Strasse heute Abend').ok, true);
  assert.equal(good('Dass die Straße heute Abend').ok, false);
  assert.equal(good(' dass  die Strasse, heute Abend. ').ok, true);
  assert.equal(good(text).ok, true);
  const letters = good('dass die strasse heute Abend');
  assert.equal(letters.ok, false);
  assert.deepEqual(letters.expected.map((w) => w.letters), [false, false, true, false, false]);
  const missing = good('dass Straße jetzt heute Abend');
  assert.deepEqual(missing.expected.filter((w) => !w.good).map((w) => w.text), ['die']);
  assert.deepEqual(missing.typed.filter((w) => !w.good).map((w) => w.text), ['jetzt']);
  assert.deepEqual(good('').typed, []);
  assert.equal(good('').ok, false);
});

// ---------- IA ----------

function fakeClaude(...answers) {
  const requests = [];
  mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(JSON.parse(init.body));
    const events = [
      { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify({ tests: answers.shift() }) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1000 } },
      { type: 'message_stop' },
    ];
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  return requests;
}
afterEach(() => mock.restoreAll());

function setup(limit = 5) {
  const budget = new Budget(new MemoryStorage());
  budget.write({ key: 'sk-ant-prueba', limit });
  const cues = film(90);
  return { budget, cues, part: tv.splitParts(cues)[1], title: 'Film', level: 'B1' };
}

test('el esquema cumple lo que exigen las respuestas estructuradas', () => {
  const { items } = SCHEMA.properties.tests;
  assert.deepEqual(Object.keys(items.properties), items.required);
  assert.equal(items.additionalProperties, false);
});

test('manda a Claude solo su tramo y señala dónde se puede parar', () => {
  const { cues, part } = setup();
  const prompt = buildPrompt('Der "Film"', cues, part, 'B1');
  assert.ok(prompt.includes(`\n${part.from} [`) && prompt.includes(`\n${part.to} [`));
  assert.ok(!prompt.includes(`\n${part.from - 1} [`) && !prompt.includes(`\n${part.to + 1} [`)); // nada de lo que viene después
  assert.match(prompt, /Write exactly 6 tests/);
  assert.match(prompt, /title="Der Film"/);
});

test('crea los tests, apunta el gasto y repite una vez si casi ninguno vale', async () => {
  const s = setup();
  const stops = tv.pauses(s.cues).filter((i) => i >= s.part.from && i <= s.part.to);
  const good = [7, 14, 21, 28, 35, 42].map((k) => raw(stops[k]));
  let requests = fakeClaude(good);
  assert.equal((await createTests(s)).length, 6);
  assert.equal(requests.length, 1);
  assert.ok(Math.abs(s.budget.spent() - 0.012) < 1e-9);
  requests = fakeClaude([good[0], raw(0)], good);
  assert.equal((await createTests(s)).length, 6);
  assert.equal(requests.length, 2);
  fakeClaude([], []);
  await assert.rejects(createTests(s), (e) => e instanceof AiError && e.code === 'failed');
});

test('no llama a Claude si pasaría el límite, y una película cuesta unos céntimos', async () => {
  const s = setup(0.01);
  const requests = fakeClaude([]);
  await assert.rejects(createTests(s), (e) => e.code === 'limit');
  assert.equal(requests.length, 0);
  const cost = tv.splitParts(s.cues).reduce((n, p) => n + estimatePart(s.cues, p), 0);
  assert.ok(cost > 0.08 && cost < 0.4, `${cost}`);
  assert.equal(estimatePart(s.cues, { ...s.part, tests: 0 }), 0);
});

// ---------- Guardado y sincronización ----------

const device = () => {
  const store = new Store(new MemoryStorage());
  const videos = new Articles(store, new MemoryBackend(), VIDEOS);
  return { store, videos, bank: new VideoBank(store, videos) };
};
/** Lo mismo que hace Sync en cada vuelta. */
async function sync(server, d, user = 'ana') {
  if (d.store.owner !== user) d.store.switchOwner(user);
  const c = server.client(user);
  await syncOnce(c, d.store);
  await d.videos.sync(c);
  if (await d.bank.sync(c)) await d.videos.sync(c);
}
const watched = () => {
  const v = movie({ pos: 700, parts: [tv.newPart(0, 'B1', [testAt(300), testAt(600)])], dictations: [{ start: 20, end: 23, text: 'Ich habe den Schlüssel im Auto vergessen.', given: 'den Schlüssel im', ok: true }] });
  v.parts[0].answers = [1, 0];
  return v;
};

test('el vídeo sigue en otro aparato por el mismo minuto y con sus respuestas', async () => {
  const server = new FakeServer();
  const [pc, laptop] = [device(), device()];
  await pc.videos.load();
  const v = watched();
  await pc.videos.save(v);
  await sync(server, pc);
  await sync(server, laptop);
  const copy = laptop.videos.get(v.id);
  assert.equal(copy.pos, 700);
  assert.deepEqual(copy.parts[0].answers, [1, 0]);
  assert.deepEqual(tv.score(copy), { answered: 2, right: 1, skipped: 0, dictations: 1, dictationsRight: 1 });
  assert.ok(!JSON.stringify([...server.user('ana').videos.values()]).includes('cues'));
  await laptop.videos.remove(v.id);
  await sync(server, laptop);
  await sync(server, pc);
  assert.equal(pc.videos.get(v.id), null);
});

test('los tests se comparten sin las respuestas y sirven a quien tenga el mismo subtítulo', async () => {
  const server = new FakeServer();
  const [ana, luis] = [device(), device()];
  await ana.videos.load();
  const v = watched();
  await ana.videos.save(v);
  await sync(server, ana);
  await sync(server, ana);
  assert.equal(server.videoTests.size, 1);
  assert.deepEqual(Object.keys([...server.videoTests.values()][0]).sort(), ['created_at', 'id', 'level', 'part', 'shared_by', 'subs', 'tests']);
  await sync(server, luis, 'luis');
  assert.deepEqual(luis.videos.list(), []);
  const found = await luis.bank.find(v.subs, 'B1');
  assert.deepEqual(found.get(0).answers, [null, null]);
  assert.deepEqual(found.get(0).tests, v.parts[0].tests);
  assert.equal((await luis.bank.find(v.subs, 'C1')).size, 0);
  assert.equal((await luis.bank.find('b'.repeat(32), 'B1')).size, 0);
  // Lo que viene del banco no se vuelve a compartir.
  await luis.videos.save(movie({ parts: [found.get(0)] }));
  await sync(server, luis, 'luis');
  assert.equal(server.videoTests.size, 1);
  luis.bank.clear();
  assert.equal((await luis.bank.find(v.subs, 'B1')).size, 0);
});

test('borrar el progreso con la sesión abierta borra los vídeos; con ella cerrada, solo los de aquí', async () => {
  const server = new FakeServer();
  const [pc, laptop] = [device(), device()];
  await pc.videos.load();
  const v = watched();
  await pc.videos.save(v);
  await sync(server, pc);
  await sync(server, laptop);

  await laptop.videos.drop(v.id);
  assert.equal(laptop.videos.get(v.id), null);
  await sync(server, laptop);
  assert.equal(laptop.videos.get(v.id).pos, 700);

  await new Promise((r) => { setTimeout(r, 5); }); // lo escrito en el mismo milisegundo que el borrado se conserva
  pc.store.resetEverywhere();
  await sync(server, pc);
  assert.equal(server.user('ana').videos.size, 0);
  await sync(server, laptop);
  assert.deepEqual(laptop.videos.list(), []);
  assert.equal(server.videoTests.size, 1); // lo compartido sigue
});

test('sin las tablas nuevas, el progreso se sincroniza y los vídeos esperan', async () => {
  const server = new FakeServer();
  server.withoutVideos = true;
  const pc = device();
  await pc.videos.load();
  await pc.videos.save(watched());
  await sync(server, pc);
  assert.equal(pc.videos.cloudMissing && pc.bank.missing, true);
  server.withoutVideos = false;
  await sync(server, pc);
  assert.equal(pc.videos.cloudMissing || pc.bank.missing, false);
  assert.equal(server.user('ana').videos.size, 1);
  assert.equal(server.videoTests.size, 1);
});

test('la copia en archivo lleva los vídeos y descarta los estropeados', async () => {
  const [pc, other] = [device(), device()];
  await pc.videos.load();
  const v = watched();
  await pc.videos.save(v);
  const copy = JSON.parse(pc.store.exportJson([], pc.videos.exportRows()));
  await other.videos.load();
  await other.videos.merge([...copy.videos, { ...copy.videos[0], id: 'otro-video', parts: [{ n: 0 }] }, null], true);
  assert.deepEqual(other.videos.list().map((x) => x.id), [v.id]);
  assert.deepEqual(tv.videoStats(other.videos.list()), { done: 0, answered: 2, right: 1, dictations: 1, dictationsRight: 1 });
});
