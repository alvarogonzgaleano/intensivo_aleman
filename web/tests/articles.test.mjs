import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as logic from '../articles.js';
import { AiError, Budget, SCHEMA, costOf, createQuestions, estimate, monthKey, usableQuestions } from '../articles-ai.js';
import { Articles, MemoryBackend } from '../articles-store.js';
import { Bank, pendingRounds } from '../articles-bank.js';
import { Store, LOCAL } from '../store.js';
import { syncOnce } from '../sync.js';
import { decode, handle, publicUrl } from '../../supabase/functions/fetch-article/index.js';
import { FakeServer, MemoryStorage } from './fake-server.mjs';

const TEXT = 'Die Stadt Zürich baut ein neues „grünes“ Quartier am See.\n\n## Der Plan\n\nIm Frühling beginnen die Arbeiten. Sie dauern drei Jahre.';

// ---------- Texto ----------

test('distingue un enlace de un texto pegado', () => {
  assert.equal(logic.pastedUrl(' https://www.srf.ch/news/a?b=1 '), 'https://www.srf.ch/news/a?b=1');
  assert.equal(logic.pastedUrl('Neues Quartier in Zürich\nhttps://www.srf.ch/news/a'), 'https://www.srf.ch/news/a');
  assert.equal(logic.pastedUrl('www.srf.ch/news/a'), 'https://www.srf.ch/news/a');
  assert.equal(logic.pastedUrl('Hallo Welt'), null);
  assert.equal(logic.pastedUrl(`${'Ein Satz. '.repeat(50)} https://www.srf.ch/news/a`), null);
});

test('limpia el texto pegado y separa sus párrafos', () => {
  assert.equal(logic.cleanText('Eins\u00ad  zwei.\r\ndrei.\r\n\r\n Vier.\n'), 'Eins zwei. drei.\n\nVier.');
  assert.equal(logic.cleanText('Eins.\nZwei.'), 'Eins.\n\nZwei.');
});

test('divide un artículo largo sin perder palabras ni pasarse del máximo', () => {
  const text = Array.from({ length: 200 }, (_, i) => `Satz ${i} hat genau sechs Wörter. `.repeat(8).trim()).join('\n\n');
  const parts = logic.splitText(text, 1000);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => logic.wordCount(p) <= 1000));
  assert.equal(parts.join('\n\n'), text);
  const block = 'Ein sehr langer Absatz ohne Ende. '.repeat(500).trim();
  assert.ok(logic.splitText(block, 1000).every((p) => logic.wordCount(p) <= 1000));
  assert.deepEqual(logic.splitText(TEXT), [TEXT]);
});

test('encuentra la cita aunque cambien las comillas, los espacios o las mayúsculas', () => {
  const at = logic.findQuote(TEXT, '"die Stadt Zürich baut ein neues "grünes" Quartier am See."');
  assert.equal(at.paragraph, 0);
  assert.equal(logic.paragraphs(TEXT)[0].text.slice(at.start, at.end), 'Die Stadt Zürich baut ein neues „grünes“ Quartier am See.');
  assert.equal(logic.findQuote(TEXT, 'Im Frühling beginnen die Arbeiten.').paragraph, 2);
  assert.equal(logic.findQuote(TEXT, 'Im Herbst beginnen die Arbeiten.'), null);
  assert.equal(logic.findQuote(TEXT, '…'), null);
});

test('el banco de revistas solo tiene enlaces https y todos los temas tienen alguna', () => {
  for (const t of logic.THEMES) {
    assert.ok(t.magazines.length);
    for (const m of t.magazines) assert.equal(new URL(m.url).protocol, 'https:');
  }
  assert.equal(logic.sourceName('https://srf.ch/news/x'), 'SRF');
  assert.equal(logic.sourceName('https://www.beispiel.de/x'), 'beispiel.de');
});

// ---------- Preguntas ----------

const raw = (n, changes = {}) => ({ question: `Frage ${n}?`, correct: `richtig ${n}`, wrong_1: `falsch a${n}`, wrong_2: `falsch b${n}`,
  wrong_3: `falsch c${n}`, explanation: 'Weil es im Text steht.', quote: 'Sie dauern drei Jahre.', ...changes });

test('descarta preguntas con opciones repetidas o con una cita inventada', () => {
  const list = [raw(1), raw(2, { wrong_1: 'Richtig 2.' }), raw(3, { quote: 'Sie dauern vier Jahre.' }), raw(4, { explanation: ' ' }), null];
  const good = usableQuestions(list, TEXT, () => 0.5);
  assert.deepEqual(good.map((q) => q.question), ['Frage 1?']);
  assert.equal(good[0].options[good[0].answer], 'richtig 1');
  assert.deepEqual(usableQuestions(undefined, TEXT), []);
});

test('el esquema cumple lo que exigen las respuestas estructuradas', () => {
  const item = SCHEMA.properties.questions.items;
  assert.deepEqual(Object.keys(item.properties), item.required);
  assert.equal(item.additionalProperties, false);
});

test('el gasto se cuenta por meses y el límite frena la siguiente llamada', () => {
  const budget = new Budget(new MemoryStorage());
  assert.equal(budget.ready, false);
  budget.write({ key: 'sk-ant-x', limit: 1 });
  assert.equal(budget.ready, true);
  const december = new Date(2026, 11, 31);
  budget.add(0.97, december);
  assert.equal(budget.allows(0.02, december), true);
  assert.equal(budget.allows(0.05, december), false);
  assert.equal(budget.allows(0.05, new Date(2027, 0, 1)), true);
  assert.equal(monthKey(december), '2026-12');
});

test('el coste suma los intentos del modelo de reserva', () => {
  assert.equal(costOf({ input_tokens: 1_000_000, output_tokens: 100_000 }), 3);
  assert.equal(costOf({ input_tokens: 1, output_tokens: 1, iterations: [{ input_tokens: 500_000, output_tokens: 0 }, { input_tokens: 500_000, output_tokens: 100_000 }] }), 3);
});

/** Contesta como la API de Claude; el SDK es el de verdad. */
function fakeClaude(...answers) {
  const requests = [];
  mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    const answer = answers.shift();
    if (answer.status) {
      return new Response(JSON.stringify({ type: 'error', error: { type: answer.type, message: 'x' } }), { status: answer.status,
        headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });
    }
    const text = JSON.stringify({ questions: answer.questions ?? [] });
    const events = [
      { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(0, 40) } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(40) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: answer.stop ?? 'end_turn' }, usage: { output_tokens: 2000 } },
      { type: 'message_stop' },
    ];
    const sent = answer.cut ? events.slice(0, 3) : events;
    return new Response(sent.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  return requests;
}
afterEach(() => mock.restoreAll());

const eight = (from = 1) => Array.from({ length: 8 }, (_, i) => raw(from + i));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
function setup(limit = 5) {
  const budget = new Budget(new MemoryStorage());
  budget.write({ key: 'sk-ant-prueba', limit });
  return { budget, article: logic.newArticle({ title: 'Quartier', source: 'x', url: '', text: TEXT }), level: 'B1' };
}
const CALL = 1000 * 2e-6 + 2000 * 10e-6;

test('crea las ocho preguntas con una llamada y apunta lo gastado', async () => {
  const requests = fakeClaude({ questions: eight() });
  const s = setup();
  const seen = [];
  const questions = await createQuestions({ ...s, previous: ['Alte Frage?'], onProgress: (n) => seen.push(n) });
  assert.equal(questions.length, 8);
  assert.equal(seen.at(-1), 8);
  near(s.budget.spent(), CALL);
  const [{ url, headers, body }] = requests;
  assert.match(url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
  assert.equal(headers.get('authorization'), 'Bearer sk-ant-prueba');
  assert.equal(body.model, 'claude-sonnet-5-6');
  assert.equal(body.output_config.effort, 'medium');
  assert.match(body.messages[0].content, /Alte Frage\?/);
});

test('pide otra vez solo las preguntas que no valen', async () => {
  const requests = fakeClaude({ questions: [...eight().slice(0, 6), raw(7, { quote: 'Erfunden, steht nirgends.' }), raw(1)] }, { questions: [raw(1), raw(20), raw(21)] });
  const s = setup();
  const questions = await createQuestions(s);
  assert.equal(questions.length, 8);
  assert.equal(new Set(questions.map((q) => q.question)).size, 8);
  assert.match(requests[1].body.messages[0].content, /Write exactly 2 questions/);
  near(s.budget.spent(), 2 * CALL);
});

test('si la segunda llamada falla, se quedan las que ya valen', async () => {
  fakeClaude({ questions: eight().slice(0, 5) }, { status: 400, type: 'invalid_request_error' });
  assert.equal((await createQuestions(setup())).length, 5);
});

test('cada fallo de Claude llega con su motivo y se apunta lo que se cobra', async () => {
  const cases = [
    [[{ status: 401, type: 'authentication_error' }], 'key', 0],
    [[{ status: 402, type: 'billing_error' }], 'credit', 0],
    [[{ status: 429, type: 'rate_limit_error' }], 'busy', 0],
    [[{ status: 529, type: 'overloaded_error' }], 'busy', 0],
    [[{ stop: 'refusal' }], 'refused', CALL],
    [[{ stop: 'schema_enforcement_failed' }, { stop: 'max_tokens' }], 'failed', 2 * CALL],
    [[{ cut: true }], null, estimate(TEXT)],
  ];
  for (const [answers, code, cost] of cases) {
    fakeClaude(...answers);
    const s = setup();
    await assert.rejects(createQuestions(s), (e) => e instanceof AiError && (!code || e.code === code));
    near(s.budget.spent(), cost);
    mock.restoreAll();
  }
});

test('al llegar al límite no se llama a Claude', async () => {
  const requests = fakeClaude({ questions: eight() });
  await assert.rejects(createQuestions(setup(0.01)), { code: 'limit' });
  assert.equal(requests.length, 0);
});

// ---------- Guardado y sincronización ----------

const device = () => {
  const store = new Store(new MemoryStorage());
  const articles = new Articles(store, new MemoryBackend());
  return { store, articles, bank: new Bank(store, articles) };
};
const sync = async (server, id, d) => {
  const c = server.client(id);
  await syncOnce(c, d.store);
  await d.articles.sync(c);
  if (await d.bank.sync(c)) await d.articles.sync(c);
};
const sample = (id = 'articulo-1', now = Date.now() - 1000) => logic.newArticle({ title: 'Quartier', source: 'SRF', url: 'https://www.srf.ch/a', text: TEXT }, now, id);
const withRound = (a) => { a.rounds = [{ level: 'B1', questions: usableQuestions([raw(1), raw(2)], TEXT), answers: [null, null] }]; return a; };

test('un artículo hecho sin usuario pasa al usuario al entrar y llega a su otro aparato', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  await pc.articles.load();
  await pc.articles.save(withRound(sample()));
  for (const d of [pc, phone]) d.store.switchOwner('ana');
  await sync(server, 'ana', pc);
  await sync(server, 'ana', phone);
  const copy = phone.articles.get('articulo-1');
  assert.equal(copy.text, TEXT);

  copy.rounds[0].answers[0] = copy.rounds[0].questions[0].answer;
  await phone.articles.save(copy);
  await sync(server, 'ana', phone);
  await sync(server, 'ana', pc);
  assert.deepEqual(logic.articleStats(pc.articles.list()), { done: 0, answered: 1, right: 1 });
  assert.equal((await pc.articles.backend.all(LOCAL)).length, 0);
});

test('borrar un artículo con la sesión abierta lo quita de los demás aparatos', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  for (const d of [pc, phone]) d.store.switchOwner('ana');
  await pc.articles.save(sample());
  await sync(server, 'ana', pc);
  await sync(server, 'ana', phone);
  await pc.articles.remove('articulo-1');
  await sync(server, 'ana', pc);
  await sync(server, 'ana', phone);
  assert.equal(phone.articles.get('articulo-1'), null);
  assert.equal(server.user('ana').articles.get('articulo-1').body, '');
});

test('con la sesión cerrada, borrar nunca toca la nube y al entrar vuelve', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.store.switchOwner('ana');
  await pc.articles.save(sample());
  await sync(server, 'ana', pc);

  await pc.articles.drop('articulo-1');
  assert.equal(pc.articles.list().length, 0);
  await sync(server, 'ana', pc);
  assert.equal(pc.articles.list().length, 1);

  await pc.articles.forget(pc.store.owner);
  pc.store.clearDevice();
  await pc.articles.load();
  assert.equal(pc.articles.list().length, 0);
  pc.store.switchOwner('ana');
  await sync(server, 'ana', pc);
  assert.equal(pc.articles.list().length, 1);
  assert.equal(server.user('ana').articles.get('articulo-1').deleted, false);
});

test('borrar todo el progreso borra los artículos en la nube y en los demás aparatos', async () => {
  const server = new FakeServer();
  const [pc, phone] = [device(), device()];
  for (const d of [pc, phone]) d.store.switchOwner('ana');
  await pc.articles.save(sample());
  await sync(server, 'ana', pc);
  await sync(server, 'ana', phone);
  await new Promise((r) => { setTimeout(r, 5); });
  pc.store.resetEverywhere();
  await pc.articles.load();
  await sync(server, 'ana', pc);
  assert.equal(server.user('ana').articles.size, 0);
  await sync(server, 'ana', phone);
  assert.equal(phone.articles.list().length, 0);
  await phone.articles.save(sample('articulo-2', Date.now()));
  await sync(server, 'ana', phone);
  assert.deepEqual([...server.user('ana').articles.keys()], ['articulo-2']);
});

test('los artículos de un usuario no pasan a otro', async () => {
  const server = new FakeServer();
  const pc = device();
  pc.store.switchOwner('ana');
  await pc.articles.save(sample());
  await sync(server, 'ana', pc);
  pc.store.switchOwner('luis');
  await sync(server, 'luis', pc);
  assert.equal(pc.articles.list().length, 0);
  assert.equal(server.user('luis').articles.size, 0);
});

test('si falta la tabla, los artículos esperan y el resto se sincroniza', async () => {
  const server = new FakeServer();
  server.withoutArticles = true;
  const pc = device();
  pc.store.switchOwner('ana');
  pc.store.setLevel('B2');
  await pc.articles.save(sample());
  await sync(server, 'ana', pc);
  assert.equal(pc.articles.cloudMissing, true);
  assert.equal(server.user('ana').profile.goals.level, 'B2');
  server.withoutArticles = false;
  await sync(server, 'ana', pc);
  assert.equal(pc.articles.cloudMissing, false);
  assert.equal(server.user('ana').articles.size, 1);
});

test('la copia en archivo lleva los artículos y descarta lo que no lo es', async () => {
  const [pc, other] = [device(), device()];
  await pc.articles.load();
  await other.articles.load();
  await pc.articles.save(withRound(sample()));
  const { articles } = JSON.parse(pc.store.exportJson(pc.articles.exportRows()));
  assert.equal('owner' in articles[0], false);
  await other.articles.merge([...articles, { id: 'mal' }, { ...articles[0], id: 'articulo-9', url: 'javascript:alert(1)' }], true);
  assert.deepEqual(other.articles.list().map((a) => a.id), ['articulo-1']);
});

// ---------- Banco común ----------

const pair = () => {
  const [ana, luis] = [device(), device()];
  ana.store.switchOwner('ana');
  luis.store.switchOwner('luis');
  return [ana, luis];
};

test('reconoce el mismo enlace aunque lleve añadidos', () => {
  assert.equal(logic.sameUrl('https://www.srf.ch/a/?utm_source=x#top', 'https://srf.ch/a'), true);
  assert.equal(logic.sameUrl('https://srf.ch/a?id=1', 'https://srf.ch/a?id=2'), false);
  assert.equal(logic.sameUrl('', ''), false);
});

test('un artículo con enlace llega al otro usuario sin las respuestas', async () => {
  const server = new FakeServer();
  const [ana, luis] = pair();
  const a = withRound(sample());
  a.rounds[0].answers = [0, 1];
  await ana.articles.save(a);
  await sync(server, 'ana', ana);
  assert.equal(JSON.stringify([...server.bank.bank_tests.values(), ...server.bank.bank_articles.values()]).includes('answers'), false);
  assert.equal(ana.bank.list().length, 0);

  await sync(server, 'luis', luis);
  const [entry] = luis.bank.list();
  const copy = await luis.bank.take(entry.id);
  assert.equal(copy.text, TEXT);
  assert.deepEqual(copy.rounds[0].answers, [null, null]);
  assert.equal(luis.bank.list().length, 0);
  await sync(server, 'luis', luis);
  assert.equal(server.bank.bank_tests.size, 1);
  assert.deepEqual(ana.articles.get('articulo-1').rounds[0].answers, [0, 1]);
});

test('un test nuevo del mismo artículo se suma al que ya se tiene', async () => {
  const server = new FakeServer();
  const [ana, luis] = pair();
  await ana.articles.save(withRound(sample()));
  await sync(server, 'ana', ana);
  await sync(server, 'luis', luis);
  const copy = await luis.bank.take(luis.bank.list()[0].id);
  copy.rounds.push({ level: 'C1', questions: usableQuestions([raw(7)], TEXT), answers: [null] });
  await luis.articles.save(copy);
  await sync(server, 'luis', luis);
  await sync(server, 'ana', ana);
  const [entry] = ana.bank.list();
  assert.deepEqual(entry.tests.map((t) => t.level), ['C1']);
  await ana.bank.take(entry.id);
  assert.deepEqual(ana.articles.list().map((a) => a.rounds.length), [2]);

  // Ana solo puede retirar lo suyo: el test de Luis y el artículo siguen.
  await ana.bank.withdraw(ana.articles.list()[0]);
  assert.deepEqual([...server.bank.bank_tests.values()].map((t) => t.shared_by), ['luis']);
  assert.equal(server.bank.bank_articles.size, 1);
});

test('un texto pegado solo se comparte si se pide, y lo retirado no vuelve solo', async () => {
  const server = new FakeServer();
  const [ana] = pair();
  const a = withRound(sample());
  a.url = '';
  await ana.articles.save(a);
  await sync(server, 'ana', ana);
  assert.equal(server.bank.bank_articles.size, 0);
  a.rounds[0].share = true;
  await ana.articles.save(ana.articles.get(a.id) && Object.assign(ana.articles.get(a.id), { rounds: a.rounds }));
  await sync(server, 'ana', ana);
  assert.equal(server.bank.bank_articles.size, 1);
  await ana.bank.withdraw(ana.articles.get(a.id));
  await sync(server, 'ana', ana);
  assert.equal(server.bank.bank_articles.size, 0);
  assert.deepEqual(pendingRounds(ana.articles.get(a.id)), []);
});

test('si falta la tabla del banco, lo demás se sincroniza y se comparte después', async () => {
  const server = new FakeServer();
  server.withoutBank = true;
  const [ana] = pair();
  await ana.articles.save(withRound(sample()));
  await sync(server, 'ana', ana);
  assert.equal(ana.bank.missing, true);
  assert.equal(server.user('ana').articles.size, 1);
  server.withoutBank = false;
  await sync(server, 'ana', ana);
  assert.equal(server.bank.bank_tests.size, 1);
});

// ---------- Función que lee los enlaces ----------

test('la función solo acepta direcciones públicas', () => {
  for (const bad of ['ftp://a.de/x', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://localhost/', 'http://srv.internal/',
    'https://a.de:8443/', 'https://u:p@a.de/', 'nada']) assert.throws(() => publicUrl(bad), { code: 'bad_url' }, bad);
  assert.equal(publicUrl('/b', 'https://www.srf.ch/a').href, 'https://www.srf.ch/b');
});

test('la función pide sesión, sigue redirecciones públicas y devuelve la página', async () => {
  const pages = {
    'https://p.supabase.co/auth/v1/user': (init) => new Response('{}', { status: init.headers.authorization === 'Bearer bien' ? 200 : 401 }),
    'https://a.de/x': () => new Response(null, { status: 301, headers: { location: 'https://www.a.de/x' } }),
    'https://www.a.de/x': () => new Response(new Uint8Array([60, 112, 62, 0xfc]), { headers: { 'content-type': 'text/html; charset=iso-8859-1' } }),
    'https://a.de/dentro': () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
    'https://a.de/pdf': () => new Response('x', { headers: { 'content-type': 'application/pdf' } }),
    'https://a.de/no': () => new Response('x', { status: 403 }),
    'https://a.de/grande': () => new Response('x'.repeat(5_000_001), { headers: { 'content-type': 'text/html' } }),
  };
  const call = async (url, token = 'bien') => {
    const req = new Request('https://p.supabase.co/functions/v1/fetch-article', { method: 'POST', body: JSON.stringify({ url }),
      headers: { authorization: `Bearer ${token}`, apikey: 'k' } });
    const res = await handle(req, 'https://p.supabase.co', async (u, init) => pages[u](init));
    return { status: res.status, ...(await res.json()) };
  };
  assert.deepEqual(await call('https://a.de/x'), { status: 200, url: 'https://www.a.de/x', html: '<p>ü' });
  assert.deepEqual(await call('https://a.de/x', 'mal'), { status: 401, error: 'signed_out' });
  for (const [path, error] of [['dentro', 'bad_url'], ['pdf', 'not_html'], ['no', 'blocked'], ['grande', 'too_large']]) {
    assert.deepEqual(await call(`https://a.de/${path}`), { status: 422, error });
  }
  assert.equal(decode(new TextEncoder().encode('<meta charset="utf-8">ß'), 'text/html').at(-1), 'ß');
});
