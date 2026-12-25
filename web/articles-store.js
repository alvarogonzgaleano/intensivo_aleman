// Artículos guardados en este aparato (IndexedDB, porque ocupan mucho más que el progreso) y su sincronización.
// TV guarda igual sus vídeos (tv-store.js): lo que cambia entre los dos va en `kind`.
//
// Cada fila es {owner, dirty, savedAt, ...artículo}. dirty: falta subirla. savedAt: cuándo se escribió aquí; lo
// escrito antes de `store.state.wipedAt` se borró con el resto del progreso.

import { parseArticle } from './articles.js';
import { LOCAL } from './store.js';
import { OVERLAP, fetchAll } from './sync.js';

const PAGE = 50;  // artículos por descarga
const CHUNK = 10; // y por subida

const request = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export class IdbBackend {
  constructor(name = 'gogoethe-articles', table = 'articles') { this.name = name; this.table = table; }

  open() {
    this.db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(this.table, { keyPath: ['owner', 'id'] }).createIndex('owner', 'owner');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this.db;
  }

  async all(owner) {
    const tx = (await this.open()).transaction(this.table);
    return request(tx.objectStore(this.table).index('owner').getAll(owner));
  }

  /** Escribe y borra filas en una sola operación. */
  async write(rows, removed = []) {
    const tx = (await this.open()).transaction(this.table, 'readwrite');
    const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); tx.onerror = () => reject(tx.error); });
    const table = tx.objectStore(this.table);
    for (const [owner, id] of removed) table.delete([owner, id]);
    for (const row of rows) table.put(row);
    return done;
  }
}

/** Sin IndexedDB (o en las pruebas) los artículos duran hasta cerrar. */
export class MemoryBackend {
  constructor() { this.rows = new Map(); }
  async all(owner) { return [...this.rows.values()].filter((r) => r.owner === owner).map((r) => structuredClone(r)); }
  async write(rows, removed = []) {
    for (const key of removed) this.rows.delete(key.join('/'));
    for (const r of rows) this.rows.set(`${r.owner}/${r.id}`, structuredClone(r));
  }
}

const toRow = (a) => ({ id: a.id, title: a.title, source: a.source, url: a.url, body: a.text, rounds: a.rounds,
  created_at: a.created, changed_at: a.at, deleted: a.deleted });
const fromRow = (r) => ({ id: r.id, title: r.title, source: r.source, url: r.url, text: r.body, rounds: r.rounds,
  created: r.created_at, at: r.changed_at, deleted: r.deleted });

/** Tabla de la nube, función que sube, marca de descarga en el estado, y cómo se lee, se convierte y se vacía una fila. */
const ARTICLES = { table: 'articles', rpc: 'push_articles', cursor: 'articlesCursor', parse: parseArticle, toRow, fromRow,
  blank: { title: '', source: '', url: '', text: '', rounds: [] } };

export class Articles {
  constructor(store, backend, kind = ARTICLES) {
    this.kind = kind;
    this.store = store;
    this.backend = backend;
    this.owner = null;
    this.rows = new Map();
    this.loaded = false;
    this.failed = false;       // este navegador no los conserva al cerrar
    this.cloudMissing = false; // falta volver a ejecutar supabase/schema.sql
  }

  list() { return [...this.rows.values()].filter((a) => !a.deleted).sort((a, b) => b.created - a.created); }
  get(id) { const a = this.rows.get(id); return a && !a.deleted ? a : null; }

  async write(rows, removed) {
    try { await this.backend.write(rows, removed); } catch (e) {
      console.error('Artículos:', e);
      if (!(this.backend instanceof MemoryBackend)) {
        this.failed = true;
        this.backend = new MemoryBackend();
        await this.backend.write([...this.rows.values()]);
      }
    }
  }

  async read(owner) {
    try { return await this.backend.all(owner); } catch (e) {
      console.error('Artículos:', e);
      this.failed = true;
      this.backend = new MemoryBackend();
      return [];
    }
  }

  /** Lee los del usuario actual. Los hechos sin usuario pasan a ser suyos, igual que el progreso. */
  async load() {
    const { owner } = this.store;
    const mine = await this.read(owner);
    const orphans = owner === LOCAL ? [] : await this.read(LOCAL);
    if (this.store.owner !== owner) return this.load();
    const wiped = this.store.state.wipedAt || 0;
    const rows = new Map();
    const removed = orphans.map((r) => [LOCAL, r.id]);
    for (const r of mine) if (r.savedAt < wiped) removed.push([owner, r.id]); else rows.set(r.id, r);
    const adopted = orphans.filter((r) => !(rows.get(r.id)?.at >= r.at)).map((r) => ({ ...r, owner, dirty: true, savedAt: Date.now() }));
    for (const r of adopted) rows.set(r.id, r);
    // Lo que se haya cambiado mientras se leía vale más que lo leído.
    if (this.owner === owner) for (const r of this.rows.values()) if (r.savedAt >= wiped && r.at > (rows.get(r.id)?.at ?? 0)) rows.set(r.id, r);
    this.owner = owner;
    this.rows = rows;
    this.loaded = true;
    if (removed.length || adopted.length) await this.write(adopted, removed);
    return undefined;
  }

  /** Guarda un artículo nuevo o cambiado. */
  async save(article, now = Date.now()) {
    article.at = Math.max(now, article.at + 1);
    const row = Object.assign(article, { owner: this.store.owner, dirty: true, savedAt: now });
    this.rows.set(row.id, row);
    await this.write([row]);
  }

  /** Lo borrado deja una marca sin texto para que se borre también en los demás aparatos. */
  remove(id) {
    const { created, at } = this.rows.get(id);
    return this.save({ ...structuredClone(this.kind.blank), id, created, at, deleted: true });
  }

  /** Lo quita solo de este aparato: con la sesión cerrada no se toca la nube, y vuelve a bajar al entrar. */
  async drop(id) {
    this.rows.delete(id);
    this.store.state[this.kind.cursor] = null;
    this.store.save();
    await this.write([], [[this.store.owner, id]]);
  }

  /** Fusiona artículos de la nube o de una copia: de cada uno vale el cambio más reciente. */
  async merge(list, dirty) {
    const changed = list.map(this.kind.parse).filter((a) => a && a.at > (this.rows.get(a.id)?.at ?? 0))
      .map((a) => ({ ...a, owner: this.store.owner, dirty, savedAt: Date.now() }));
    for (const a of changed) this.rows.set(a.id, a);
    if (changed.length) await this.write(changed);
  }

  /** Quita de este aparato los de un usuario y los hechos sin usuario. No toca la nube. */
  async forget(owner) {
    const keys = (await Promise.all([...new Set([owner, LOCAL])].map(async (o) => (await this.read(o)).map((r) => [o, r.id])))).flat();
    this.rows = new Map();
    await this.write([], keys);
  }

  exportRows() { return this.list().map(this.kind.parse); }

  // ---------- Nube ----------

  /** Va después de sincronizar el progreso, que es quien se entera de si se borró todo. */
  async sync(client) {
    const { store, kind: { table, rpc, cursor, toRow: up, fromRow: down } } = this;
    const { owner, state } = store;
    await this.load();
    try {
      const rows = await fetchAll(client, table, state[cursor], ['updated_at', 'id'], PAGE);
      if (store.owner !== owner || store.state !== state) return;
      await this.merge(rows.map(down), false);
      const latest = Math.max(0, ...rows.map((r) => Date.parse(r.updated_at) - OVERLAP));
      if (latest) { state[cursor] = new Date(Math.max(latest, state[cursor] ? Date.parse(state[cursor]) : 0)).toISOString(); store.save(); }

      const pending = [...this.rows.values()].filter((a) => a.dirty);
      for (let i = 0; i < pending.length; i += CHUNK) {
        const sent = pending.slice(i, i + CHUNK).map((a) => ({ row: a, at: a.at }));
        const { data: epoch, error } = await client.rpc(rpc, { p_epoch: state.epoch, p_rows: sent.map(({ row }) => up(row)) });
        if (error) throw error;
        if (store.owner !== owner || store.state !== state || epoch !== state.epoch) return;
        const done = sent.filter(({ row, at }) => row.at === at && this.rows.get(row.id) === row).map(({ row }) => row);
        for (const row of done) row.dirty = false;
        await this.write(done);
      }
      this.cloudMissing = false;
    } catch (e) {
      // Tabla o función que aún no existe: siguen pendientes y el progreso se sincroniza igual.
      if (!['PGRST205', 'PGRST202', '42P01', '42883'].includes(e?.code)) throw e;
      this.cloudMissing = true;
    }
  }
}
