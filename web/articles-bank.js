// Banco común de artículos y tests: lo que crea un usuario lo pueden hacer los demás sin volver a pagar.
//
// Solo se comparten el artículo y las preguntas, nunca las respuestas. Cada ronda guarda en `bank` el id de su
// test en el banco; '' significa que se retiró y no hay que volver a compartirla. `share`: compartir aunque el
// texto sea pegado.

import { newArticle, parseArticle } from './articles.js';
import { fetchAll } from './sync.js';

export async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** El mismo texto o las mismas preguntas tienen siempre el mismo id, así que no se duplican. */
const articleId = (a) => hash(a.text);
const testId = (r) => hash(JSON.stringify(r.questions.map((q) => [q.question, q.options, q.answer, q.explanation, q.quote])));

/** Rondas que faltan por compartir. Los artículos con enlace se comparten solos. */
export function pendingRounds(a) {
  if (a.rounds.some((r) => r.bank === '')) return [];
  const shared = a.url || a.rounds.some((r) => r.share || r.bank);
  return shared ? a.rounds.filter((r) => r.bank === undefined) : [];
}

const check = ({ data, error }) => { if (error) throw error; return data; };

export class Bank {
  constructor(store, articles) {
    this.store = store;
    this.articles = articles;
    this.clear();
  }

  clear() {
    this.client = null;
    this.entries = [];    // [{id, title, source, url, tests: [{id, level, shared_by}]}], sin el texto
    this.missing = false; // falta volver a ejecutar supabase/schema.sql
  }

  /** Comparte lo pendiente y descarga la lista. Devuelve true si ha marcado artículos, que hay que subir. */
  async sync(client) {
    const { owner } = this.store;
    this.client = client;
    let marked = false;
    try {
      for (const a of this.articles.list()) {
        const rounds = pendingRounds(a);
        if (!rounds.length) continue;
        const article_id = await articleId(a);
        const tests = await Promise.all(rounds.map(async (r) => ({ id: await testId(r), article_id, level: r.level, questions: r.questions })));
        const once = { onConflict: 'id', ignoreDuplicates: true };
        check(await client.from('bank_articles').upsert([{ id: article_id, title: a.title, source: a.source, url: a.url, body: a.text }], once));
        check(await client.from('bank_tests').upsert(tests, once));
        if (this.store.owner !== owner) return false;
        // Mientras se subía puede haber llegado otra versión del artículo.
        const current = this.articles.get(a.id);
        if (!current) continue;
        const ids = new Map(rounds.map((r, i) => [JSON.stringify(r.questions), tests[i].id]));
        current.rounds = current.rounds.map((r) => (r.bank === undefined && ids.has(JSON.stringify(r.questions))
          ? { ...r, bank: ids.get(JSON.stringify(r.questions)) } : r));
        await this.articles.save(current);
        marked = true;
      }
      const rows = await fetchAll(client, 'bank_articles', null, ['created_at', 'id'], undefined,
        'id, title, source, url, bank_tests(id, level, shared_by)');
      if (this.store.owner !== owner) return false;
      this.entries = rows.filter((r) => r.bank_tests.length).map(({ bank_tests: tests, ...r }) => ({ ...r, tests })).reverse();
      this.missing = false;
    } catch (e) {
      if (!['PGRST205', 'PGRST200', '42P01'].includes(e?.code)) throw e;
      this.missing = true;
    }
    return marked;
  }

  /** Lo que hay en el banco y este usuario aún no tiene. */
  list() {
    const mine = new Set(this.articles.list().flatMap((a) => a.rounds.map((r) => r.bank)));
    return this.entries.map((e) => ({ ...e, tests: e.tests.filter((t) => !mine.has(t.id)) })).filter((e) => e.tests.length);
  }

  /** Copia un artículo del banco, con sus tests sin contestar, a los del usuario. Devuelve el suyo. */
  async take(id) {
    const row = check(await this.client.from('bank_articles')
      .select('title, source, url, body, bank_tests(id, level, questions, created_at)').eq('id', id).maybeSingle());
    if (!row) return null;
    const mine = this.articles.list().find((a) => a.text === row.body) || newArticle({ ...row, text: row.body });
    const have = new Set(mine.rounds.map((r) => r.bank));
    const rounds = row.bank_tests.filter((t) => !have.has(t.id)).sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((t) => ({ level: t.level, questions: t.questions, answers: t.questions.map(() => null), bank: t.id }));
    const valid = parseArticle({ ...mine, rounds: [...mine.rounds, ...rounds] });
    if (!valid) return null;
    await this.articles.save(valid);
    return valid;
  }

  /** Los tests de un artículo que compartió este usuario. */
  sharedByMe(article) {
    const ids = new Set(article.rounds.map((r) => r.bank));
    return this.entries.flatMap((e) => e.tests.filter((t) => ids.has(t.id) && t.shared_by === this.store.owner).map((t) => t.id));
  }

  /** Retira del banco lo que compartió este usuario. Quien ya lo tenga en su lista lo conserva. */
  async withdraw(article) {
    const ids = this.sharedByMe(article);
    check(await this.client.from('bank_tests').delete().in('id', ids));
    // Si queda algún test de otra persona, la base de datos no deja borrar el artículo, y así debe ser.
    const { error } = await this.client.from('bank_articles').delete().eq('id', await articleId(article));
    if (error && error.code !== '23503') throw error;
    const current = this.articles.get(article.id);
    current.rounds = current.rounds.map((r) => (ids.includes(r.bank) || r.bank === undefined ? { ...r, bank: '' } : r));
    await this.articles.save(current);
    this.entries = this.entries.map((e) => ({ ...e, tests: e.tests.filter((t) => !ids.includes(t.id)) })).filter((e) => e.tests.length);
  }
}
