// Usuarios y sincronización con Supabase. El aparato es siempre la copia de trabajo: aquí solo se
// descargan los cambios de los demás aparatos, se fusionan y se suben los propios.

import { mergeDeck, newDeckState } from './core.js';
import { DECKS, newState } from './store.js';

const PAGE = 1000;       // máximo de filas por petición en Supabase
const CHUNK = 500;       // tarjetas por subida
export const OVERLAP = 60_000;  // se vuelve a pedir el último minuto, por si dos subidas se cruzaron

const splitKey = (key) => { const i = key.indexOf('/'); return [key.slice(0, i), key.slice(i + 1)]; };

export async function fetchAll(client, table, since, order, page = PAGE, columns = '*') {
  const rows = [];
  for (let from = 0; ; from += page) {
    let q = client.from(table).select(columns);
    if (since) q = q.gte('updated_at', since);
    for (const column of order) q = q.order(column);
    const { data, error } = await q.range(from, from + page - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < page) return rows;
  }
}

/** Descarga lo nuevo y lo fusiona en el estado de `store`. */
async function pull(client, store) {
  const owner = store.owner;
  const { data: profile, error } = await client.from('profiles').select('*').maybeSingle();
  if (error) throw error;
  const since = profile && !store.state.refetch && store.state.epoch === profile.epoch ? store.state.cursor : null;
  const cards = await fetchAll(client, 'card_progress', since, ['updated_at', 'deck', 'card_id']);
  const days = await fetchAll(client, 'daily_progress', since, ['updated_at', 'deck', 'day', 'device']);
  if (store.owner !== owner) return;

  const state = store.state;
  if (profile) {
    if (!state.cursor) {
      state.epoch = profile.epoch;                 // primera vez con este usuario: se suma lo local
    } else if (profile.epoch > state.epoch) {
      store.state = newState(profile.epoch);       // otro aparato borró todo el progreso
      store.state.wipedAt = Date.now();
    } else if (profile.epoch < state.epoch) {
      if (state.wipe) return;                      // borrado con la sesión abierta y aún sin subir
      state.epoch = profile.epoch;                 // borrado solo local: se recupera lo de la nube
      state.cursor = null;
      state.articlesCursor = null;
      state.videosCursor = null;
    }
    if (profile.settings_at > store.state.settings.at) {
      store.state.settings = { goals: { ...profile.goals }, at: profile.settings_at };
    }
  }
  const remote = Object.fromEntries(DECKS.map((d) => [d, newDeckState()]));
  let latest = store.state.cursor ? Date.parse(store.state.cursor) : 0;
  for (const r of cards) {
    if (!remote[r.deck]) continue; // cola de una versión más nueva de la app
    remote[r.deck].cards[r.card_id] = { hits: r.hits, space: r.space, seen: r.seen, right: r.correct, at: r.last_at };
    latest = Math.max(latest, Date.parse(r.updated_at) - OVERLAP);
  }
  for (const r of days) {
    if (!remote[r.deck]) continue;
    (remote[r.deck].days[r.day] ??= {})[r.device] = { answers: r.answers, fresh: r.fresh };
    latest = Math.max(latest, Date.parse(r.updated_at) - OVERLAP);
  }
  for (const d of DECKS) mergeDeck(store.state.decks[d], remote[d]);
  store.state.cursor = new Date(latest).toISOString();
  delete store.state.refetch;
  store.save();
}

const LATER_DECKS = ['topics', 'speaking']; // no estaban en la primera versión de supabase/schema.sql

/**
 * Sube lo pendiente. Las colas posteriores van aparte: si la base de datos aún no admite una (falta volver a
 * ejecutar supabase/schema.sql), sigue pendiente y las demás se sincronizan igual.
 */
async function push(client, store) {
  if (!(await pushDecks(client, store, DECKS.filter((d) => !LATER_DECKS.includes(d)), true))) return false;
  for (const deck of LATER_DECKS) {
    try {
      if (!(await pushDecks(client, store, [deck], false))) return false;
    } catch (e) {
      if (e?.code !== '23514') throw e; // «check constraint»: cola desconocida
    }
  }
  return true;
}

/** Sube unas colas. Lo que cambie mientras tanto sigue pendiente. Devuelve false si hay que descargar. */
async function pushDecks(client, store, decks, withSettings) {
  const { state, owner } = store;
  const mine = (key) => decks.includes(splitKey(key)[0]);
  const pending = Object.keys(state.dirty.cards).filter(mine);
  const days = Object.keys(state.dirty.days).filter(mine).flatMap((key) => {
    const [deck, day] = splitKey(key);
    return Object.entries(state.decks[deck].days[day] || {}).map(([device, d]) => ({ deck, day, device, ...d }));
  });
  const dayMarks = Object.fromEntries(Object.entries(state.dirty.days).filter(([key]) => mine(key)));
  const settings = withSettings && state.dirty.settings && state.settings.at ? { ...state.settings } : null;
  const resetPending = withSettings && state.dirty.settings; // un borrado también se sube aunque no haya tarjetas
  if (!pending.length && !days.length && !resetPending) return true;

  for (let i = 0; i === 0 || i < pending.length; i += CHUNK) {
    const keys = pending.slice(i, i + CHUNK);
    const sent = keys.map((key) => {
      const [deck, card_id] = splitKey(key);
      const c = state.decks[deck].cards[card_id];
      return c && { deck, card_id, hits: c.hits, space: c.space, seen: c.seen, correct: c.right, last_at: c.at };
    });
    const { data: epoch, error } = await client.rpc('push_progress', {
      p_epoch: state.epoch,
      p_cards: sent.filter(Boolean),
      p_days: i === 0 ? days : [],
      p_settings: i === 0 ? settings : null,
    });
    if (error) throw error;
    if (store.owner !== owner || store.state !== state) return false;
    if (epoch !== state.epoch) return false;
    keys.forEach((key, n) => {
      const [deck, id] = splitKey(key);
      if (!sent[n] || state.decks[deck].cards[id]?.at === sent[n].last_at) delete state.dirty.cards[key];
    });
    if (i === 0) {
      for (const key of Object.keys(dayMarks)) {
        const [deck, day] = splitKey(key);
        const same = days.filter((d) => d.deck === deck && d.day === day)
          .every((d) => state.decks[deck].days[day]?.[d.device]?.answers === d.answers);
        if (same) delete state.dirty.days[key];
      }
      if (withSettings && (!settings || state.settings.at === settings.at)) state.dirty.settings = false;
      if (withSettings) state.wipe = false;
    }
    store.save();
  }
  return true;
}

export async function syncOnce(client, store) {
  await pull(client, store);
  if (!(await push(client, store))) {
    await pull(client, store);
    await push(client, store);
  }
}

/**
 * Sincronización de la app. `onChange` avisa de que el progreso o el estado han cambiado. `saved` son las parejas
 * [lo guardado, su banco común] de Articles y de TV.
 * status: 'off' | 'signed-out' | 'syncing' | 'ok' | 'offline' | 'error'
 */
export class Sync {
  constructor(client, store, onChange, saved = []) {
    this.client = client;
    this.store = store;
    this.saved = saved;
    this.onChange = onChange;
    this.user = null;
    this.status = client ? 'signed-out' : 'off';
    this.timer = null;
    this.running = null;
    this.again = false;
  }

  async start() {
    if (!this.client) return;
    const { data } = await this.client.auth.getSession();
    this.setUser(data.session?.user || null);
    this.client.auth.onAuthStateChange((event, session) => {
      // Supabase pide no llamar a su API dentro de este aviso.
      setTimeout(() => {
        const user = session?.user || null;
        if (user?.id !== this.user?.id) this.setUser(user);
      });
    });
  }

  setUser(user) {
    this.user = user;
    if (user) {
      this.store.switchOwner(user.id);
      this.sync();
    } else {
      clearTimeout(this.timer);
      for (const [, bank] of this.saved) bank.clear();
      this.set('signed-out');
    }
  }

  set(status) { this.status = status; this.onChange(); }

  async signIn(email, password) {
    const { data, error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return error;
    if (this.user?.id !== data.user.id) this.setUser(data.user);
    return null;
  }

  async signOut() {
    await this.sync();
    await this.client.auth.signOut({ scope: 'local' });
    this.setUser(null);
  }

  /** Programa una subida: enseguida al terminar de contestar, sin una petición por tarjeta. */
  schedule(ms = 4000) {
    if (!this.user) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), ms);
  }

  sync() {
    if (!this.user) return Promise.resolve();
    clearTimeout(this.timer);
    if (this.running) { this.again = true; return this.running; }
    this.running = this.run().finally(() => { this.running = null; });
    return this.running;
  }

  async run() {
    do {
      this.again = false;
      if (navigator.onLine === false) { this.set('offline'); return; }
      this.set('syncing');
      try {
        await syncOnce(this.client, this.store);
        for (const [rows, bank] of this.saved) {
          await rows.sync(this.client);
          if (await bank.sync(this.client)) await rows.sync(this.client);
        }
        if (this.user) this.set('ok');
      } catch (e) {
        const offline = /fetch|network|load failed/i.test(e?.message || '');
        if (!offline) console.error('Sincronización:', e);
        if (this.user) this.set(offline ? 'offline' : 'error');
        return;
      }
    } while (this.again && this.user);
  }
}

/** Carga la biblioteca de Supabase solo si hay proyecto configurado. */
export async function createClient(url, key) {
  if (!url || !key) return null;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/supabase-2.121.0.js';
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
  return window.supabase.createClient(url, key, { auth: { storageKey: 'gogoethe-session' } });
}
