// Lógica de TV, sin interfaz: subtítulos, cortes de escena, tests, dictados y cifras.
//
// Los tiempos van en segundos desde el principio del subtítulo. `offset` es lo que hay que sumarles para que
// vayan a la par del vídeo.

import { LEVELS } from './articles.js';

export const EVERY = 300;            // segundos entre tests
const PART = 1800;                   // los tests se crean por tramos de esta duración
export const AHEAD = 600;            // el tramo siguiente se pide cuando faltan estos segundos
const GAP = 1.2;                     // silencio mínimo para poder parar
const CLOSEST = 150;                 // dos tests nunca van más juntos
export const DICTATION_EVERY = 5;    // tests entre dictados
export const MARGIN = 6;             // audio de más antes y después del dictado
const SCENE = 60;                    // lo que se repite si no se sabe dónde empieza la escena

export const clock = (s) => {
  const t = Math.max(0, Math.floor(s));
  const [h, m, sec] = [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60];
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`;
};

// ---------- Subtítulos ----------

/** Texto de un archivo. Muchos .srt alemanes antiguos no están en UTF-8. */
export function decodeSubtitles(bytes) {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})`;
const TIMING = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
const seconds = ([h, m, s, ms]) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

const cleanCue = (lines) => lines.join('\n').replace(/\\N/g, '\n').replace(/<[^>\n]*>|\{\\[^}]*\}/g, '')
  .replace(/&\w+;/g, (e) => ENTITIES[e] ?? e).normalize('NFC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

/** Lee un .srt o un .vtt: [{start, end, text}], por orden. */
export function parseSubtitles(text) {
  const cues = [];
  let cue = null;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = TIMING.exec(line);
    if (m) {
      if (cue && /^\d+$/.test(cue.lines.at(-1) ?? '') && cue.lines.length > 1) cue.lines.pop(); // sin línea vacía entre medias
      cue = { start: seconds(m.slice(1, 5)), end: seconds(m.slice(5, 9)), lines: [] };
      cues.push(cue);
    } else if (!line.trim()) cue = null;
    else cue?.lines.push(line);
  }
  return cues.map(({ start, end, lines }) => ({ start, end, text: cleanCue(lines) }))
    .filter((c) => c.text && c.end > c.start).sort((a, b) => a.start - b.start);
}

/** Lo que se dice en un subtítulo, sin quién habla, ruidos ni música. */
export function spoken(text) {
  return text.split('\n').filter((l) => !/[♪♫#]/.test(l)).join('\n')
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ')
    .split('\n').map((l) => l.trim().replace(/^[-–]\s*/, '').replace(/^\p{Lu}[\p{Lu}\d .-]{1,24}:\s*/u, '')).join(' ')
    .replace(/\s+/g, ' ').trim();
}

const words = (s) => s.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) || [];
export const wordCount = (cues) => cues.reduce((n, c) => n + words(spoken(c.text)).length, 0);

const COMMON = new Set(('ich du er wir ihr nicht das ist und ein eine einen der den dem sie es zu mit auf für von sich auch '
  + 'wie aber hab habe hat haben bin sind wenn noch nur schon mal ja nein mich mir dir dich kann muss doch dann').split(' '));
/** ¿Está en alemán? En un diálogo, una de cada tres palabras es de las más comunes. */
export function looksGerman(cues) {
  const all = cues.flatMap((c) => words(c.text.toLowerCase()));
  return all.length > 0 && all.filter((w) => COMMON.has(w)).length / all.length > 0.18;
}

/** 'long' o 'short' si el subtítulo no parece de este vídeo; null si encaja. */
export function mismatch(cues, duration) {
  const last = cues.at(-1).end;
  if (last > duration + 20) return 'long';
  return last < duration * 0.6 ? 'short' : null;
}

/** El mismo subtítulo tiene siempre la misma huella, también en .vtt o con otra codificación. */
export async function subtitleId(cues) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(cues.map((c) => [Math.round(c.start * 10), c.text]))));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Subtítulo que se ve en un momento; dos a la vez se juntan. */
export const cueAt = (cues, time) => cues.filter((c) => c.start <= time && time < c.end).map((c) => c.text).join('\n');

// ---------- Vídeo ----------

/** Pistas de un .mp4: {video, audio}, con el código de su formato ('avc1', 'mp4a'…). Null si no es un .mp4. */
export async function mp4Tracks(file) {
  const read = async (from, to) => new DataView(await file.slice(from, to).arrayBuffer());
  const name = (view, at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
  let moov = null;
  for (let at = 0; at + 8 <= file.size;) {
    const head = await read(at, at + 16);
    let size = head.getUint32(0);
    if (size === 1 && head.byteLength === 16) size = Number(head.getBigUint64(8));
    if (size === 0) size = file.size - at;
    const type = name(head, 4);
    if (at === 0 && type !== 'ftyp') return null;
    if (type === 'moov') { moov = await read(at, at + Math.min(size, 80_000_000)); break; }
    if (size < 8) return null;
    at += size;
  }
  if (!moov) return null;
  const tracks = {};
  const boxes = (from, to, visit) => {
    for (let at = from; at + 8 <= to;) {
      const size = moov.getUint32(at);
      if (size < 8 || at + size > to) return;
      visit(name(moov, at + 4), at + 8, at + size);
      at += size;
    }
  };
  let kind = '';
  const visit = (type, from, to) => {
    if (type === 'trak') kind = '';
    if (['trak', 'mdia', 'minf', 'stbl'].includes(type)) boxes(from, to, visit);
    if (type === 'hdlr') kind = { vide: 'video', soun: 'audio' }[name(moov, from + 8)] || '';
    if (type === 'stsd' && kind && !tracks[kind] && to - from >= 16) tracks[kind] = name(moov, from + 12);
  };
  boxes(8, moov.byteLength, visit);
  return tracks;
}

// ---------- Cortes ----------

/** Posiciones tras las que se puede parar: después hay un silencio. */
export function pauses(cues) {
  let end = 0;
  return cues.flatMap((c, i) => {
    end = Math.max(end, c.end);
    return i === cues.length - 1 || cues[i + 1].start - end >= GAP ? [i] : [];
  });
}

/** Segundo exacto en que se para después de un subtítulo: ha acabado la frase y aún no empieza la siguiente. */
const stopAfter = (cues, i) => Math.min(cues[i].end + 0.4, (cues[i + 1]?.start ?? Infinity) - 0.2);

/** Tramos de unos 30 minutos: [{n, from, to, start, end, tests}], con las posiciones de sus subtítulos. */
export function splitParts(cues) {
  if (!cues.length) return [];
  const total = cues.at(-1).end;
  const count = Math.max(1, Math.round(total / PART));
  const stops = pauses(cues);
  const parts = [];
  let from = 0;
  let start = 0;
  for (let n = 0; n < count; n++) {
    const goal = (total / count) * (n + 1);
    const to = n === count - 1 ? cues.length - 1
      : stops.filter((i) => i >= from).reduce((best, i) => (Math.abs(cues[i].end - goal) < Math.abs(cues[best].end - goal) ? i : best), cues.length - 1);
    if (to < from) break;
    const end = stopAfter(cues, to);
    const enough = wordCount(cues.slice(from, to + 1)) >= 60;
    parts.push({ n, from, to, start, end, tests: enough ? Math.max(1, Math.round((end - start) / EVERY)) : 0 });
    if (to === cues.length - 1) break;
    from = to + 1;
    start = end;
  }
  return parts;
}

/** Tramo que hay que crear ahora, o null. Solo el que se está viendo y, cerca de su final, el siguiente. */
export function neededPart(parts, video, time) {
  const t = time - video.offset;
  const have = new Set(video.parts.map((p) => p.n));
  const missing = (p) => p && p.tests > 0 && !have.has(p.n);
  const i = Math.max(0, parts.findLastIndex((p) => t >= p.start));
  if (missing(parts[i])) return parts[i];
  return missing(parts[i + 1]) && t >= parts[i].end - AHEAD ? parts[i + 1] : null;
}

// ---------- Tests ----------

const same = (s) => s.toLocaleLowerCase('de').replace(/[\s.!?]+/g, ' ').trim();
const int = Number.isInteger;

/**
 * Tests que valen de los que ha creado la IA: cuatro opciones distintas, una pausa que existe y una respuesta que
 * ya se ha dicho antes de esa pausa. Baraja las opciones.
 */
export function usableTests(list, cues, part, rand = Math.random) {
  if (!Array.isArray(list)) return [];
  const stops = pauses(cues).filter((i) => i >= part.from && i <= part.to);
  const good = list.flatMap((q) => {
    const fields = [q?.question, q?.correct, q?.wrong_1, q?.wrong_2, q?.wrong_3, q?.explanation];
    if (!fields.every((f) => typeof f === 'string' && f.trim() && f.length < 1500)) return [];
    const [question, correct, w1, w2, w3, explanation] = fields.map((f) => f.trim());
    const options = [correct, w1, w2, w3];
    if (new Set(options.map(same)).size !== 4) return [];
    const { quote_from: from, quote_to: to } = q;
    // Si la pausa elegida no es de las posibles, vale la siguiente que esté muy cerca.
    const stop = stops.find((i) => i >= q.after_line && i <= q.after_line + 4);
    if (![from, to, q.after_line].every(int) || stop === undefined || from < part.from || to < from || to - from > 4 || to > stop) return [];
    const at = stopAfter(cues, stop);
    const begins = int(q.scene_line) && q.scene_line >= part.from && q.scene_line <= from ? cues[q.scene_line].start - 0.5 : -Infinity;
    const scene = Math.max(0, at - begins <= EVERY ? begins : Math.min(at - SCENE, cues[from].start - 0.5));
    const order = options.map((o) => [rand(), o]).sort((a, b) => a[0] - b[0]).map(([, o]) => o);
    const quote = cues.slice(from, to + 1).map((c) => c.text).join('\n');
    return [{ at, scene, question, options: order, answer: order.indexOf(correct), explanation, quote }];
  }).sort((a, b) => a.at - b.at);
  const spaced = [];
  for (const t of good) if (!spaced.length || t.at - spaced.at(-1).at >= CLOSEST) spaced.push(t);
  return spaced;
}

export const newPart = (n, level, tests, bank) => ({ n, level, tests, answers: tests.map(() => null), ...(bank ? { bank } : {}) });

/** Todos los tests del vídeo, por orden: [{part, i, test, given}]. */
export const allTests = (video) => [...video.parts].sort((a, b) => a.n - b.n)
  .flatMap((part) => part.tests.map((test, i) => ({ part, i, test, given: part.answers[i] })));

/** Test sin contestar cuya pausa cae entre dos momentos seguidos de la reproducción. */
export const dueTest = (video, before, now) =>
  allTests(video).find((t) => t.given === null && t.test.at + video.offset > before && t.test.at + video.offset <= now) || null;

export const right = (t) => t.given === t.test.answer;

// ---------- Dictados ----------

const counted = (video) => video.dictations.filter((d) => d.ok !== null);
/** ¿Toca dictado? Uno por cada cinco tests contestados. */
export const dictationDue = (video) =>
  Math.floor(allTests(video).filter((t) => t.given !== null).length / DICTATION_EVERY) > counted(video).length;

/** Frase para dictar de lo último que se ha visto, o null si ninguna sirve. */
export function pickDictation(cues, video, time, rand = Math.random) {
  const used = new Set(video.dictations.map((d) => d.start));
  const now = time - video.offset;
  const list = cues.filter((c) => c.end <= now && c.end > now - EVERY * DICTATION_EVERY && !used.has(c.start)).flatMap((c) => {
    const text = spoken(c.text);
    const n = words(text).length;
    const voices = c.text.split('\n').filter((l) => /^[-–]/.test(l)).length;
    // Fuera carteles, cifras, créditos, dos voces a la vez y lo dicho demasiado deprisa.
    if (n < 6 || n > 14 || text.split(' ').length !== n || voices > 1 || /[♪♫#[\]()*\d]|www|untertitel/i.test(c.text)
      || !/\p{Ll}/u.test(text) || n / (c.end - c.start) > 4.5) return [];
    const whole = /^["„»]?\p{Lu}.*[.!?]["“«]?$/u.test(text) && !/\S[.!?…]+["“«]?\s/.test(text);
    return [{ start: c.start, end: c.end, text, rank: (whole ? 0 : 2) + (n >= 7 ? 0 : 1) }];
  });
  if (!list.length) return null;
  const best = Math.min(...list.map((d) => d.rank));
  const pool = list.filter((d) => d.rank === best);
  const { rank, ...chosen } = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  return { ...chosen, given: '', ok: null };
}

/** Lo que se enseña de la frase: {before, hidden, after}, en palabras. */
export function dictationParts(text) {
  const all = text.split(' ');
  return { before: all.slice(0, 2), hidden: all.slice(2, -2), after: all.slice(-2) };
}

const bare = (w) => w.normalize('NFC').replace(/ß/g, 'ss').replace(/[’`´]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const fold = (w) => bare(w).toLocaleLowerCase('de');

/**
 * Compara lo escrito con las palabras ocultas. Devuelve {ok, expected, typed}: cada palabra con `good`, y `letters`
 * si solo fallan las mayúsculas. La puntuación no cuenta y ß vale como ss.
 */
export function compareDictation(text, given) {
  const { before, hidden, after } = dictationParts(text);
  let typed = given.trim().split(/\s+/).filter(bare);
  const matches = (list, model) => list.length === model.length && list.every((w, i) => fold(w) === fold(model[i]));
  // Quien escribe también las palabras que ya se le dan no comete un fallo.
  if (typed.length > hidden.length && matches(typed.slice(0, 2), before)) typed = typed.slice(2);
  if (typed.length > hidden.length && matches(typed.slice(-2), after)) typed = typed.slice(0, -2);
  const n = hidden.length;
  const m = typed.length;
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)); // palabras en común desde i y desde j
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    best[i][j] = fold(hidden[i]) === fold(typed[j]) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  }
  const expected = hidden.map((w) => ({ text: w, good: false }));
  const written = typed.map((w) => ({ text: w, good: false }));
  for (let i = 0, j = 0; i < n && j < m;) {
    if (fold(hidden[i]) === fold(typed[j])) {
      const good = bare(hidden[i]) === bare(typed[j]);
      Object.assign(expected[i], { good, letters: !good });
      Object.assign(written[j], { good, letters: !good });
      i++; j++;
    } else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++;
  }
  return { ok: [...expected, ...written].every((w) => w.good), expected, typed: written };
}

// ---------- Vídeos guardados ----------
//
// {id, title, subs, duration, level, auto, offset, pos, done, parts, dictations, created, at, deleted}
// `subs` es la huella del subtítulo; ni él ni el vídeo salen del aparato. `auto`: crear tests con IA.
// parts: [{n, level, tests, answers, bank}]. test: {at, scene, question, options, answer, explanation, quote}.
// dictations: [{start, end, text, given, ok}]; `ok` null es uno anulado porque el subtítulo no coincidía.

const str = (v, max) => typeof v === 'string' && v.length <= max;
const num = (v) => Number.isFinite(v) && v >= 0;
const validTest = (t) => t && num(t.at) && num(t.scene) && str(t.question, 2000) && Array.isArray(t.options) && t.options.length === 4
  && t.options.every((o) => str(o, 2000)) && [0, 1, 2, 3].includes(t.answer) && str(t.explanation, 4000) && str(t.quote, 4000);
export const validTests = (list) => Array.isArray(list) && list.length > 0 && list.length <= 60 && list.every(validTest);
const validPart = (p) => p && int(p.n) && p.n >= 0 && LEVELS.includes(p.level) && validTests(p.tests)
  && Array.isArray(p.answers) && p.answers.length === p.tests.length && p.answers.every((a) => [null, 0, 1, 2, 3].includes(a));
const validDictation = (d) => d && num(d.start) && num(d.end) && str(d.text, 1000) && str(d.given, 2000) && [null, true, false].includes(d.ok);

/** Copia de un vídeo leído de la nube o de un archivo, o null si no lo es. */
export function parseVideo(v) {
  const ok = v && /^[\w-]{8,60}$/.test(v.id) && str(v.title, 500) && (v.deleted === true || /^[0-9a-f]{32}$/.test(v.subs)) && num(v.duration)
    && LEVELS.includes(v.level) && Number.isFinite(v.offset) && num(v.pos) && Array.isArray(v.parts) && v.parts.every(validPart)
    && Array.isArray(v.dictations) && v.dictations.every(validDictation) && Number.isSafeInteger(v.created) && Number.isSafeInteger(v.at);
  if (!ok) return null;
  return { id: v.id, title: v.title, subs: v.subs, duration: v.duration, level: v.level, auto: v.auto === true, offset: v.offset, pos: v.pos,
    done: v.done === true, parts: v.parts, dictations: v.dictations, created: v.created, at: v.at, deleted: v.deleted === true };
}

export const newVideo = ({ title, subs, duration, level, auto }, now = Date.now(), id = crypto.randomUUID()) => ({
  id, title: title.slice(0, 300), subs, duration, level, auto, offset: 0, pos: 0, done: false, parts: [], dictations: [],
  created: now, at: now, deleted: false });

/** Cifras de un vídeo. `skipped`: tests por los que ya se ha pasado sin contestar. */
export function score(video) {
  const tests = allTests(video);
  const done = tests.filter((t) => t.given !== null);
  const dictations = counted(video);
  return {
    answered: done.length, right: done.filter(right).length,
    skipped: tests.filter((t) => t.given === null && t.test.at + video.offset < video.pos).length,
    dictations: dictations.length, dictationsRight: dictations.filter((d) => d.ok).length,
  };
}

/** Cifras para Progreso. */
export function videoStats(list) {
  const all = list.map(score);
  const sum = (key) => all.reduce((n, s) => n + s[key], 0);
  return { done: list.filter((v) => v.done).length, answered: sum('answered'), right: sum('right'),
    dictations: sum('dictations'), dictationsRight: sum('dictationsRight') };
}
