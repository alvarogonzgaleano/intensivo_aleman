// Vídeos de TV: sus tests y respuestas (se sincronizan como los artículos), los subtítulos de este aparato y los
// tests compartidos con los demás usuarios.

import { hash } from './articles-bank.js';
import { newPart, parseVideo, validTests } from './tv.js';

const DATA = ['duration', 'level', 'auto', 'offset', 'pos', 'done', 'parts', 'dictations'];

/** Para la clase `Articles`, que es quien los guarda y sincroniza. */
export const VIDEOS = {
  table: 'videos',
  rpc: 'push_videos',
  cursor: 'videosCursor',
  parse: parseVideo,
  toRow: (v) => ({ id: v.id, title: v.title, subs: v.subs, data: Object.fromEntries(DATA.map((k) => [k, v[k]])),
    created_at: v.created, changed_at: v.at, deleted: v.deleted }),
  fromRow: (r) => ({ ...r.data, id: r.id, title: r.title, subs: r.subs, created: r.created_at, at: r.changed_at, deleted: r.deleted }),
  blank: { title: '', subs: '', duration: 0, level: 'B1', auto: false, offset: 0, pos: 0, done: false, parts: [], dictations: [] },
};

const request = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

/**
 * Lo que no sale de este aparato, por la huella del subtítulo: {subs, cues, name, handle}. `handle` permite volver a
 * abrir el vídeo sin buscarlo (solo en Chrome y Edge). Si el navegador no guarda nada, dura hasta cerrar.
 */
export class LocalFiles {
  constructor() { this.memory = new Map(); }

  open() {
    this.db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open('gogoethe-tv-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'subs' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this.db;
  }

  async run(mode, work) {
    try { return await request(work((await this.open()).transaction('files', mode).objectStore('files'))); } catch (e) { console.error('TV:', e); return undefined; }
  }

  async get(subs) { return this.memory.get(subs) || await this.run('readonly', (t) => t.get(subs)) || null; }
  async put(entry) { this.memory.set(entry.subs, entry); await this.run('readwrite', (t) => t.put(entry)); }
  async remove(subs) { this.memory.delete(subs); await this.run('readwrite', (t) => t.delete(subs)); }
  async clear() { this.memory.clear(); await this.run('readwrite', (t) => t.clear()); }
}

const check = ({ data, error }) => { if (error) throw error; return data; };
const MISSING = ['PGRST205', '42P01'];

/** Tests compartidos. Todo lo que se crea se comparte, sin las respuestas; lo usa quien tenga el mismo subtítulo. */
export class VideoBank {
  constructor(store, videos) {
    this.store = store;
    this.videos = videos;
    this.clear();
  }

  clear() {
    this.client = null;
    this.missing = false; // falta volver a ejecutar supabase/schema.sql
  }

  /** Comparte lo pendiente. Devuelve true si ha marcado vídeos, que hay que subir. */
  async sync(client) {
    const { owner } = this.store;
    this.client = client;
    let marked = false;
    try {
      for (const v of this.videos.list()) {
        const parts = v.parts.filter((p) => !p.bank);
        if (!parts.length) continue;
        const rows = await Promise.all(parts.map(async (p) => ({ id: await hash(JSON.stringify([v.subs, p.n, p.level, p.tests])), subs: v.subs, part: p.n, level: p.level, tests: p.tests })));
        check(await client.from('bank_video_tests').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }));
        if (this.store.owner !== owner) return false;
        // Mientras se subía puede haber llegado otra versión del vídeo.
        const current = this.videos.get(v.id);
        if (!current) continue;
        for (const row of rows) {
          const p = current.parts.find((x) => !x.bank && x.n === row.part && x.level === row.level);
          if (p) p.bank = row.id;
        }
        await this.videos.save(current);
        marked = true;
      }
      this.missing = false;
    } catch (e) {
      if (!MISSING.includes(e?.code)) throw e;
      this.missing = true;
    }
    return marked;
  }

  /** Tramos ya creados para un subtítulo y un nivel: Map de número de tramo → tramo sin contestar. */
  async find(subs, level) {
    const found = new Map();
    if (!this.client) return found;
    const { data, error } = await this.client.from('bank_video_tests').select('id, part, level, tests').eq('subs', subs).eq('level', level).order('created_at');
    if (error) {
      if (MISSING.includes(error.code)) this.missing = true; else console.error('TV:', error);
      return found;
    }
    for (const r of data) if (!found.has(r.part) && validTests(r.tests)) found.set(r.part, newPart(r.part, r.level, r.tests, r.id));
    return found;
  }
}
