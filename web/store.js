// Progreso guardado en este aparato (localStorage). Sin interfaz ni red.

import { newDeckState, mergeDeck } from './core.js';
import { LEVELS } from './articles.js';

const PREFIX = 'gogoethe-progress-v1:';
const DEVICE_KEY = 'gogoethe-device';
const OWNER_KEY = 'gogoethe-owner';
export const LOCAL = 'local'; // progreso anterior a entrar con un usuario
export const DECKS = ['vocabulary', 'verbs', 'topics', 'speaking']; // topics: temas de Syntax y Theory; speaking: retirado de la web, se guarda lo practicado

/** `goals` lleva la meta diaria de cada cola y, en `tenses`, los tiempos activos de Verbs (ver buildQueue); `level` es el nivel de las preguntas de Articles y TV. */
const newSettings = (settings) => ({
  goals: {
    ...Object.fromEntries(DECKS.map((d) => [d, Number(settings?.goals?.[d]) || null])),
    tenses: Object.fromEntries(Object.entries(settings?.goals?.tenses || {}).filter(([, n]) => Number.isSafeInteger(n))),
    level: LEVELS.includes(settings?.goals?.level) ? settings.goals.level : null,
  },
  at: Number(settings?.at) || 0,
});

/**
 * epoch: cambia al borrar todo el progreso; lo de una época anterior ya no cuenta.
 * wipe: se borró aquí con la sesión abierta y falta subirlo. Sin esta marca nunca se borra la nube.
 * dirty: lo que aún no se ha subido. cursor: hasta dónde se ha descargado.
 * wipedAt: cuándo se borró todo aquí; los artículos y vídeos escritos antes ya no cuentan. articlesCursor y
 * videosCursor: como cursor.
 * refetch: la app ha estrenado una cola y hay que volver a descargarlo todo, porque antes se saltaba sus filas.
 */
export function newState(epoch = 0) {
  return {
    version: 1,
    epoch,
    decks: Object.fromEntries(DECKS.map((d) => [d, newDeckState()])),
    settings: newSettings(),
    dirty: { cards: {}, days: {}, settings: false },
    wipe: false,
    cursor: null,
    wipedAt: 0,
    articlesCursor: null,
    videosCursor: null,
  };
}

/** Comprueba y completa un estado leído de disco o de una copia. Devuelve null si no lo es. */
export function parseState(data) {
  if (!data || data.version !== 1 || typeof data.decks !== 'object' || !data.decks) return null;
  const s = newState(Number(data.epoch) || 0);
  if (data.refetch || DECKS.some((d) => !data.decks[d])) s.refetch = true;
  for (const d of DECKS) mergeDeck(s.decks[d], validDeck(data.decks[d]));
  s.settings = newSettings(data.settings);
  if (data.dirty) s.dirty = { ...s.dirty, ...data.dirty };
  s.wipe = data.wipe === true;
  s.cursor = data.cursor || null;
  s.wipedAt = Number(data.wipedAt) || 0;
  s.articlesCursor = data.articlesCursor || null;
  s.videosCursor = data.videosCursor || null;
  return s;
}

const count = (n) => Number.isSafeInteger(n) && n >= 0;

function validDeck(deck) {
  const out = newDeckState();
  for (const [id, c] of Object.entries(deck?.cards || {})) {
    if (c && [c.hits, c.space, c.seen, c.right, c.at].every(count)) {
      out.cards[id] = { hits: c.hits, space: c.space, seen: c.seen, right: c.right, at: c.at };
    }
  }
  for (const [day, devices] of Object.entries(deck?.days || {})) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    for (const [device, d] of Object.entries(devices || {})) {
      if (d && count(d.answers) && count(d.fresh)) {
        (out.days[day] ??= {})[device] = { answers: d.answers, fresh: d.fresh };
      }
    }
  }
  return out;
}

/** Marca para subir todo el contenido de `state`. */
export function markAllDirty(state) {
  for (const deck of DECKS) {
    for (const id of Object.keys(state.decks[deck].cards)) state.dirty.cards[`${deck}/${id}`] = 1;
    for (const day of Object.keys(state.decks[deck].days)) state.dirty.days[`${deck}/${day}`] = 1;
  }
  if (state.settings.at) state.dirty.settings = true;
}

/** Suma a `state` el progreso de otro estado (copia en archivo o progreso previo al usuario). */
export function absorb(state, other) {
  for (const d of DECKS) mergeDeck(state.decks[d], other.decks[d]);
  if (other.settings.at > state.settings.at) state.settings = { ...other.settings };
  markAllDirty(state);
  return state;
}

/**
 * Prepara lo practicado sin usuario para sumarlo al de un usuario: solo añade palabras que la nube no tenga.
 * Con la fecha mínima, cualquier repaso ya guardado del usuario vale más (`at` solo se usa para fusionar).
 */
function asOldest(state) {
  for (const d of DECKS) for (const c of Object.values(state.decks[d].cards)) c.at = 1;
  return state;
}

export class Store {
  constructor(storage, newId = () => crypto.randomUUID()) {
    this.storage = storage;
    this.failed = false;
    this.device = this.read(DEVICE_KEY);
    if (!this.device) {
      this.device = newId();
      this.write(DEVICE_KEY, this.device);
    }
    this.owner = this.read(OWNER_KEY) || LOCAL;
    this.state = this.load(this.owner) || newState();
  }

  read(key) { try { return this.storage.getItem(key); } catch { return null; } }

  write(key, value) {
    try { this.storage.setItem(key, value); this.failed = false; } catch { this.failed = true; }
  }

  load(owner) {
    try { return parseState(JSON.parse(this.read(PREFIX + owner))); } catch { return null; }
  }

  save() { this.write(PREFIX + this.owner, JSON.stringify(this.state)); }

  /** Otra pestaña ha guardado: se incorpora lo suyo. */
  reloadFromOtherTab(key) {
    if (key === OWNER_KEY) {
      this.owner = this.read(OWNER_KEY) || LOCAL;
      this.state = this.load(this.owner) || newState();
      return true;
    }
    if (key !== PREFIX + this.owner) return false;
    const other = this.load(this.owner);
    if (!other || other.epoch < this.state.epoch) return false;
    if (other.epoch > this.state.epoch) { this.state = other; return true; }
    for (const d of DECKS) mergeDeck(this.state.decks[d], other.decks[d]);
    if (other.settings.at > this.state.settings.at) this.state.settings = other.settings;
    return true;
  }

  /**
   * Pasa a usar el progreso de `userId`. El que se hizo en este aparato sin usuario se le suma una vez;
   * el de otro usuario queda guardado aparte.
   */
  switchOwner(userId) {
    if (this.owner === userId) return;
    const previous = this.owner === LOCAL ? this.state : null;
    const next = this.load(userId) || newState();
    if (previous) absorb(next, asOldest(parseState(previous)));
    this.owner = userId;
    this.state = next;
    this.save();
    if (this.failed) return;
    this.write(OWNER_KEY, userId);
    if (previous) try { this.storage.removeItem(PREFIX + LOCAL); } catch { /* sigue sin estorbar */ }
  }

  touch(deck, id, day) {
    this.state.dirty.cards[`${deck}/${id}`] = 1;
    this.state.dirty.days[`${deck}/${day}`] = 1;
    this.save();
  }

  setGoal(deck, goal, now) { this.changeGoals({ [deck]: goal }, now); }

  /** Nivel de las preguntas de Articles y TV. */
  setLevel(level, now) { this.changeGoals({ level }, now); }

  /** Tiempos activos de Verbs: { praesens: 1, perfekt: 40 }. */
  setTenses(tenses, now) { this.changeGoals({ tenses }, now); }

  changeGoals(changes, now = Date.now()) {
    this.state.settings = { goals: { ...this.state.settings.goals, ...changes }, at: now };
    this.state.dirty.settings = true;
    this.save();
  }

  /**
   * Vacía solo este aparato, que deja de estar unido a un usuario: lo guardado en la nube no cambia y se
   * vuelve a descargar al entrar.
   */
  clearDevice(now = Date.now()) {
    const { settings, epoch } = this.state;
    const previous = this.owner;
    this.owner = LOCAL;
    this.state = newState(Math.max(now, epoch + 1)); // la época avisa a otras pestañas; al entrar no cuenta
    // Las metas de un usuario se quedan a la vista, pero no sustituyen a las de quien entre después.
    this.state.settings = previous === LOCAL ? settings : { ...settings, at: 0 };
    this.save();
    if (previous === LOCAL) return;
    this.write(OWNER_KEY, LOCAL);
    try { this.storage.removeItem(PREFIX + previous); } catch { /* al entrar se fusiona con la nube */ }
  }

  /** Borra todo el progreso del usuario: en la nube y, cuando sincronicen, en los demás aparatos. */
  resetEverywhere(now = Date.now()) {
    const { settings, cursor, epoch } = this.state;
    this.state = newState(Math.max(now, epoch + 1));
    this.state.settings = settings;
    this.state.cursor = cursor; // sin él parecería un aparato nuevo y volvería a descargarlo todo
    this.state.dirty.settings = true;
    this.state.wipe = true;
    this.state.wipedAt = now;
    this.save();
  }

  exportJson(articles = [], videos = []) {
    const { version, epoch, decks, settings } = this.state;
    return JSON.stringify({ app: 'gogoethe', version, epoch, decks, settings, articles, videos });
  }

  importJson(text) {
    let other = null;
    try { other = parseState(JSON.parse(text)); } catch { /* no es JSON */ }
    if (!other) return false;
    absorb(this.state, other);
    this.save();
    return true;
  }
}
