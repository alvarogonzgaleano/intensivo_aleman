// Pantallas de TV: abrir vídeo y subtítulo, comprobarlos, y ver la película con sus tests y dictados.

import * as logic from './tv.js';
import { DEFAULT_LEVEL } from './articles.js';
import { AiError } from './articles-ai.js';
import { AI_ERRORS, budgetSetup, costNote, levelButtons, markLevel, saveBudget } from './ai-form.js';
import { createTests, estimatePart } from './tv-ai.js';

const SUBS_KEY = 'gogoethe-tv-subs';
const SAVE_EVERY = 15; // segundos vistos entre guardados
const CONVERT = 'ffmpeg -i peli.mkv -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac peli.mp4 -map 0:s:0 peli.srt';
const AUDIO = ['mp4a', 'Opus', 'fLaC'];
const PICKER = { multiple: true, types: [{ description: 'Vídeo y subtítulo', accept: { 'video/mp4': ['.mp4', '.m4v'], 'text/vtt': ['.vtt'], 'application/x-subrip': ['.srt'] } }] };
const FILE_ERRORS = {
  type: 'Solo sirven un vídeo .mp4 y un subtítulo .srt o .vtt.',
  container: 'Ese vídeo no es un .mp4 de verdad, aunque lo diga su nombre. Conviértelo con la orden de abajo.',
  audio: 'El sonido de ese vídeo no es AAC y el navegador no puede reproducirlo. Conviértelo con la orden de abajo.',
  mute: 'Ese vídeo no tiene sonido.',
  codec: 'Este navegador no puede mostrar la imagen de ese vídeo. Tiene que ser H.264.',
  cues: 'En ese subtítulo no hay ningún diálogo que se pueda leer.',
  language: 'Ese subtítulo no parece estar en alemán.',
  other: 'Ese no es el vídeo que estabas viendo: dura otra cosa.',
  otherSubs: 'Ese no es el subtítulo con el que se hicieron los tests.',
  permission: 'Sin tu permiso no se puede abrir el vídeo.',
  gone: 'El vídeo ya no está donde estaba. Elígelo otra vez.',
};
const fail = (code) => { throw Object.assign(new Error(code), { code }); };

const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  play: icon('<path d="M7 5l12 7-12 7z"/>'),
  pause: icon('<path d="M8 5v14M16 5v14"/>'),
  back: icon('<path d="M11 6l-7 6 7 6zM20 6l-7 6 7 6z"/>'),
  full: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  sound: icon('<path d="M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/>'),
};
const number = (n) => n.toLocaleString('es', { useGrouping: 'always' });
const percent = (part, total) => `${Math.round((part / total) * 100)} %`;
const plural = (n, one, many) => (n === 1 ? `1 ${one}` : `${number(n)} ${many}`);

/**
 * `videos` guarda los vídeos, `files` los subtítulos de este aparato y `bank` los tests compartidos.
 * `ui`: esc, german, silence, signedIn y changed (hay algo que sincronizar).
 */
export function createTV(root, store, videos, files, bank, budget, ui) {
  const { esc, german } = ui;
  const $ = (selector) => root.querySelector(selector);
  let shown = '';
  let chosen = { video: null, subs: null, cues: null, message: '', busy: false }; // archivos elegidos: {file, handle}
  let draft = null;        // {title, video, cues, subs, duration, parts, level, shared, fit}
  const opened = new Map(); // id → {url, cues}, mientras no se cierre la app
  let view = null;         // vídeo que se está viendo (ver watch)
  let job = null;          // tests creándose: {id, n, count, total}
  let failure = null;      // {id, n, code}
  let subsOn = true;
  try { subsOn = localStorage.getItem(SUBS_KEY) !== 'no'; } catch { /* sin guardar */ }

  // ---------- Archivos ----------

  /** Pide archivos. Chrome y Edge dan además permiso para volver a abrirlos otro día. */
  function pick(use) {
    if (window.showOpenFilePicker) {
      window.showOpenFilePicker(PICKER).then(async (handles) => use(await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })))))
        .catch((e) => { if (e.name !== 'AbortError') console.error(e); });
      return;
    }
    const input = document.createElement('input');
    Object.assign(input, { type: 'file', multiple: true, accept: '.mp4,.m4v,.srt,.vtt' });
    input.onchange = () => use([...input.files].map((file) => ({ file, handle: null })));
    input.click();
  }

  /** Reparte los archivos entre vídeo y subtítulo. */
  function sort(list) {
    const found = { video: null, subs: null };
    for (const item of list) {
      if (/\.(mp4|m4v)$/i.test(item.file.name)) found.video = item;
      else if (/\.(srt|vtt)$/i.test(item.file.name)) found.subs = item;
      else fail('type');
    }
    return found;
  }

  async function readSubtitles({ file }) {
    if (file.size > 10_000_000) fail('cues');
    const cues = logic.parseSubtitles(logic.decodeSubtitles(new Uint8Array(await file.arrayBuffer())));
    if (!cues.length) fail('cues');
    if (!logic.looksGerman(cues)) fail('language');
    return cues;
  }

  /** Comprueba que el vídeo se ve y se oye. Devuelve {url, duration}. */
  async function readVideo({ file }) {
    const tracks = await logic.mp4Tracks(file);
    if (!tracks) fail('container');
    if (!tracks.audio) fail('mute');
    if (!AUDIO.includes(tracks.audio)) fail('audio');
    const url = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    try {
      await new Promise((resolve, reject) => { probe.onloadedmetadata = resolve; probe.onerror = reject; probe.src = url; });
      if (!probe.videoWidth || !Number.isFinite(probe.duration)) throw new Error('sin imagen');
      return { url, duration: probe.duration };
    } catch { URL.revokeObjectURL(url); return fail('codec'); } finally { probe.onerror = null; probe.removeAttribute('src'); }
  }

  const explain = (e) => { if (!FILE_ERRORS[e.code]) console.error(e); return FILE_ERRORS[e.code] || 'No se ha podido leer ese archivo.'; };

  async function choose(list) {
    if (chosen.busy || !list.length) return;
    try {
      const found = sort(list);
      if (found.subs) { chosen.subs = null; chosen.cues = null; const cues = await readSubtitles(found.subs); Object.assign(chosen, { subs: found.subs, cues }); }
      if (found.video) chosen.video = found.video;
      Object.assign(chosen, { message: '', busy: Boolean(chosen.video && chosen.subs) });
      if (shown === 'home') renderHome();
      if (!chosen.busy) return;
      const { url, duration } = await readVideo(chosen.video).catch((e) => { chosen.video = null; throw e; });
      const { cues, video: { file, handle } } = chosen;
      const subs = await logic.subtitleId(cues);
      await files.put({ subs, cues, name: file.name, handle });
      chosen = { video: null, subs: null, cues: null, message: '', busy: false };
      const mine = videos.list().find((v) => v.subs === subs && Math.abs(v.duration - duration) < 2);
      if (mine) opened.set(mine.id, { url, cues });
      else {
        draft = { title: file.name.replace(/\.\w+$/, '').replace(/[._]+/g, ' ').trim(), url, cues, subs, duration, parts: logic.splitParts(cues),
          level: store.state.settings.goals.level || DEFAULT_LEVEL, shared: new Map(), fit: logic.mismatch(cues, duration) };
      }
      if (!root.hidden && shown === 'home') location.hash = mine ? `#tv/${mine.id}` : '#tv/new';
    } catch (e) {
      Object.assign(chosen, { message: explain(e), busy: false });
      if (shown === 'home') renderHome();
    }
  }

  // ---------- Inicio ----------

  function renderHome() {
    shown = 'home';
    const { video, subs, busy, message } = chosen;
    const list = videos.list();
    const missing = [!video && 'el vídeo', !subs && 'su subtítulo'].filter(Boolean).join(' y ');
    root.innerHTML = `
      <h1 class="page-title">TV</h1>
      <section class="panel drop" data-drop>
        <p>${busy ? 'Comprobando los archivos…' : `Elige ${missing || 'los archivos'}${video || subs ? '.' : ', o arrástralos aquí.'}`}</p>
        ${video ? `<p class="note">Vídeo: ${esc(video.file.name)}</p>` : ''}${subs ? `<p class="note">Subtítulo: ${esc(subs.file.name)}</p>` : ''}
        ${message ? `<p class="mistakes" role="alert">${message}</p>` : ''}
        <button type="button" class="primary" data-pick ${busy ? 'disabled' : ''}>Elegir archivos</button>
        <p class="note">Un .mp4 y su subtítulo alemán en .srt o .vtt. El vídeo no sale de tu ordenador.</p>
      </section>
      ${list.length ? `<section class="block"><h2>Tus vídeos</h2><ul>${list.map((v) => {
    const s = logic.score(v);
    return `<li><a href="#tv/${esc(v.id)}"><span class="topic-title"><span lang="de">${esc(v.title)}</span>
          <small>${v.done ? 'Visto' : `${logic.clock(v.pos)} de ${logic.clock(v.duration)}`}</small></span>
          <span class="level">${v.level}</span><span class="topic-state">${s.answered ? `${s.right} de ${s.answered}` : 'Sin tests hechos'}</span></a></li>`;
  }).join('')}</ul></section>` : ''}
      <details class="block" ${/orden de abajo/.test(message) ? 'open' : ''}><summary>Tengo un .mkv u otro formato</summary>
        <p>Conviértelo una vez con el programa gratuito <a href="https://ffmpeg.org/download.html" target="_blank" rel="noopener">ffmpeg</a>. Saca también el subtítulo que lleve dentro:</p>
        <pre><code>${CONVERT}</code></pre>
        <p class="note">Usa la primera pista de audio y la primera de subtítulos. Si las alemanas son las segundas, cambia 0:a:0 y 0:s:0 por 0:a:1 y 0:s:1.</p>
      </details>
      <details class="block"><summary>Qué subtítulos van mejor</summary>
        <p>Los que dicen lo mismo que se oye, como los de personas sordas. Los de películas dobladas suelen ser otra traducción, y entonces fallan los dictados.</p>
      </details>
      ${notes()}`;
  }

  const notes = () => [
    videos.failed && 'Este navegador no conserva los vídeos ni sus tests al cerrar la app.',
    (videos.cloudMissing || bank.missing) && 'TV aún no se guarda en la nube: falta volver a ejecutar supabase/schema.sql en Supabase.',
  ].filter(Boolean).map((t) => `<p class="note block">${t}</p>`).join('');

  // ---------- Comprobación ----------

  const unpaid = () => draft.parts.filter((p) => p.tests && !draft.shared.has(p.n));

  function renderDraft() {
    shown = 'draft';
    const { parts, cues, duration, fit, level, shared } = draft;
    const total = parts.reduce((n, p) => n + p.tests, 0);
    const cost = unpaid().reduce((n, p) => n + estimatePart(cues, p), 0);
    const free = parts.filter((p) => shared.has(p.n)).length;
    root.innerHTML = `
      <a class="back" href="#tv">TV</a>
      <form id="tv-start" class="draft">
        <h1 class="page-title">El vídeo y el subtítulo se leen bien</h1>
        <label class="field">Título<input name="title" type="text" lang="de" maxlength="300" required value="${esc(draft.title)}"></label>
        <p>${logic.clock(duration)} de vídeo, ${number(logic.wordCount(cues))} palabras de diálogo, unos ${plural(total, 'test', 'tests')} y ${plural(Math.floor(total / logic.DICTATION_EVERY), 'dictado', 'dictados')}.</p>
        ${fit ? `<p class="mistakes">${fit === 'long' ? 'El subtítulo dura más que el vídeo' : 'El subtítulo acaba mucho antes que el vídeo'}. Comprueba que sea el de esta versión.</p>` : ''}
        <div class="creator">
          <div class="level-choice"><span>Nivel de las preguntas</span>${levelButtons(level)}</div>
          ${cost ? budgetSetup(budget, esc) : ''}
          <button class="primary wide">Empezar con tests</button>
          <p class="note">${cost ? `${costNote(budget, cost)} Se crean y se pagan por tramos de media hora, según avanzas.` : 'Gratis: estos tests ya están creados.'}
            ${free && cost ? `Hay ${plural(free, 'tramo ya creado', 'tramos ya creados')}, que no se ${free === 1 ? 'paga' : 'pagan'}.` : ''}</p>
          <button type="submit" class="link" name="only" formnovalidate>Ver sin tests ni dictados</button>
          <p class="mistakes" role="alert"></p>
        </div>
      </form>`;
  }

  /** Mira si otra persona ya ha creado los tests de este vídeo. */
  async function findShared() {
    const mine = draft;
    const { level } = mine;
    const found = await bank.find(mine.subs, level).catch((e) => { console.error(e); return new Map(); });
    if (draft !== mine || mine.level !== level || !found.size) return;
    mine.shared = found;
    if (shown === 'draft') { mine.title = $('[name=title]').value; renderDraft(); }
  }

  async function start(form, auto) {
    const problem = auto ? saveBudget(budget, form) : '';
    if (problem) { form.querySelector('.creator > [role=alert]').textContent = problem; return; }
    const { url, cues, subs, duration, level } = draft;
    const video = logic.newVideo({ title: form.elements.title.value.trim() || draft.title, subs, duration, level, auto });
    draft = null;
    opened.set(video.id, { url, cues });
    if (!store.state.settings.goals.level) store.setLevel(level);
    await videos.save(video);
    ui.changed();
    location.replace(`#tv/${video.id}`);
  }

  // ---------- Volver a abrir ----------

  async function renderClosed(id, message = '') {
    shown = 'closed';
    const v = videos.get(id);
    const local = await files.get(v.subs);
    const goal = v.done ? 'para verlo otra vez' : `para seguir en ${logic.clock(v.pos)}`;
    if (location.hash !== `#tv/${id}` || root.hidden) return;
    root.innerHTML = `
      <a class="back" href="#tv">TV</a>
      <h1 class="page-title" lang="de">${esc(v.title)}</h1>
      <section class="panel drop" data-drop>
        <p>${local ? `Abre otra vez el vídeo${local.name ? ` «${esc(local.name)}»` : ''} ${goal}.`
    : `Este aparato no tiene el subtítulo guardado. Elige el mismo .mp4 y el mismo subtítulo ${goal}.`}</p>
        ${message ? `<p class="mistakes" role="alert">${message}</p>` : ''}
        <button type="button" class="primary" data-reopen="${esc(id)}">${local?.handle ? 'Abrir y seguir' : local ? 'Elegir el vídeo' : 'Elegir archivos'}</button>
        ${local?.handle ? '<button type="button" class="link" data-other>Elegir otro archivo</button>' : ''}
      </section>
      <button type="button" class="link" data-remove="${esc(id)}">Borrar vídeo</button>`;
    root.querySelector('[data-reopen]').onclick = () => (local?.handle ? reopen(id, local) : pick((list) => attach(id, list)));
    const other = root.querySelector('[data-other]');
    if (other) other.onclick = () => pick((list) => attach(id, list));
  }

  /** Vuelve a abrir el archivo de la última vez. El navegador pide permiso. */
  async function reopen(id, { handle }) {
    try {
      if (await handle.requestPermission({ mode: 'read' }) !== 'granted') fail('permission');
      const file = await handle.getFile().catch(() => fail('gone'));
      await attach(id, [{ file, handle }]);
    } catch (e) { renderClosed(id, explain(e)); }
  }

  async function attach(id, list) {
    const v = videos.get(id);
    try {
      const found = sort(list);
      const local = await files.get(v.subs);
      const cues = found.subs ? await readSubtitles(found.subs) : local?.cues;
      if (!cues || !found.video) fail('type');
      if (found.subs && await logic.subtitleId(cues) !== v.subs) fail('otherSubs');
      const { url, duration } = await readVideo(found.video);
      if (Math.abs(duration - v.duration) >= 2) { URL.revokeObjectURL(url); fail('other'); }
      await files.put({ subs: v.subs, cues, name: found.video.file.name, handle: found.video.handle });
      opened.set(id, { url, cues });
      if (location.hash === `#tv/${id}` && !root.hidden) watch(id);
    } catch (e) { renderClosed(id, explain(e)); }
  }

  // ---------- Reproductor ----------
  //
  // view.last: momento anterior de la reproducción, para saber qué pausas se cruzan. view.resume: por dónde sigue
  // la película tras un test o un dictado. view.card: lo que hay sobre el vídeo:
  //   {kind: 'test', t, given}  ·  {kind: 'dictation', d, result}. `practice` si es una repetición, que no se guarda.
  // view.replay: trozo que se está volviendo a poner; al llegar a `until` vuelve la tarjeta.
  // view.practice: {list, right, total}, lo que queda por repetir.

  const video = () => videos.get(view.id);
  const player = () => $('#tv-video');
  const now = () => player().currentTime;

  function watch(id) {
    const { url, cues } = opened.get(id);
    const v = videos.get(id);
    shown = 'watch';
    view = { id, cues, parts: logic.splitParts(cues), last: 0, saved: v.pos, resume: v.pos, card: null, replay: null, practice: null, text: null, ended: null, tail: false, idle: 0, wasPlaying: false };
    root.innerHTML = `
      <a class="back" href="#tv">TV</a>
      <h1 class="tv-title" lang="de">${esc(v.title)}</h1>
      <div id="tv-stage">
        <div class="tv-screen">
          <video id="tv-video" playsinline preload="auto" src="${esc(url)}"></video>
          <div id="tv-subs" lang="de" ${subsOn ? '' : 'hidden'}></div>
          <div id="tv-card" lang="de" hidden></div>
        </div>
        <div class="tv-controls">
          <button type="button" class="icon-btn" data-play aria-label="Reproducir">${ICONS.play}</button>
          <button type="button" class="icon-btn" data-jump="-10" aria-label="Volver 10 segundos">${ICONS.back}</button>
          <span class="tv-time" id="tv-now"></span>
          <div class="tv-seek"><input type="range" id="tv-seek" min="0" max="${v.duration}" step="0.1" aria-label="Momento del vídeo"><div id="tv-marks" aria-hidden="true"></div></div>
          <span class="tv-time">${logic.clock(v.duration)}</span>
          <label class="tv-volume">${ICONS.sound}<input type="range" id="tv-volume" min="0" max="1" step="0.05" value="1" aria-label="Volumen"></label>
          <button type="button" class="tv-cc" data-subs aria-pressed="${subsOn}">Subtítulos</button>
          <button type="button" class="icon-btn" data-full aria-label="Pantalla completa">${ICONS.full}</button>
        </div>
      </div>
      <section id="tv-below"></section>`;
    const el = player();
    // Un poco antes de donde se quedó, para que vuelva a salir el test que estuviera en pantalla.
    el.currentTime = view.last = v.done ? 0 : Math.max(0, v.pos - 3);
    el.addEventListener('timeupdate', tick);
    el.addEventListener('play', () => { renderPlay(); frame(); });
    el.addEventListener('pause', () => { renderPlay(); if (view && !view.card) savePosition(true); });
    el.addEventListener('seeking', () => { if (view) view.last = now(); });
    el.addEventListener('ended', finish);
    el.addEventListener('error', () => { if (view && el.error) renderClosed(view.id, 'El navegador ha dejado de poder leer el vídeo.'); });
    renderPlay();
    renderTime();
    renderBelow();
    prepare();
  }

  const frame = () => { if (!view || !player() || player().paused) return; tick(); requestAnimationFrame(frame); };

  /** Avanza con la reproducción: subtítulo, pausas y guardado. */
  function tick() {
    if (shown !== 'watch' || !player()) return;
    const t = now();
    const before = view.last;
    view.last = t;
    renderTime();
    if (view.replay) { if (t >= view.replay.until) endReplay(); return; }
    if (view.card || player().paused) return;
    if (t > before && t - before < 2) {
      const due = logic.dueTest(video(), before, t);
      if (due) { openTest(due); return; }
    }
    if (Math.abs(t - view.saved) >= SAVE_EVERY) { savePosition(false); prepare(); }
  }

  function savePosition(sync) {
    const v = video();
    if (!v || !player()) return;
    const t = view.card || view.replay ? view.resume : now();
    if (Math.abs(t - v.pos) < 0.5) return;
    view.saved = t;
    v.pos = t;
    videos.save(v);
    if (sync) ui.changed();
  }

  function renderPlay() {
    const button = $('[data-play]');
    if (!button) return;
    const { paused } = player();
    button.innerHTML = paused ? ICONS.play : ICONS.pause;
    button.ariaLabel = paused ? 'Reproducir' : 'Pausa';
    wake();
  }

  function renderTime() {
    const t = now();
    const v = video();
    if (!v) return;
    $('#tv-now').textContent = logic.clock(t);
    if (document.activeElement !== $('#tv-seek') || !player().paused) $('#tv-seek').value = t;
    const text = logic.cueAt(view.cues, t - v.offset);
    if (text === view.text) return;
    view.text = text;
    $('#tv-subs').innerHTML = text ? `<p>${german(text).replaceAll('\n', '<br>')}</p>` : '';
  }

  function renderMarks() {
    const v = video();
    $('#tv-marks').innerHTML = logic.allTests(v).map((t) =>
      `<i class="${t.given === null ? '' : logic.right(t) ? 'right' : 'wrong'}" style="left:${Math.min(100, ((t.test.at + v.offset) / v.duration) * 100)}%"></i>`).join('');
  }

  const play = () => player().play().catch((e) => { if (e.name !== 'AbortError') console.error(e); });
  const toggle = () => { if (view.card && !view.replay) return; if (player().paused) play(); else player().pause(); };

  function seek(t) {
    if (view.card || view.replay) return;
    player().currentTime = view.last = Math.max(0, Math.min(video().duration, t));
    view.ended = null;
    view.tail = false;
    renderTime();
    prepare();
  }

  function finish() {
    if (view.replay) { endReplay(); return; }
    const v = video();
    // Un test cuya pausa cae después del final sale al acabar, una sola vez aunque se salte.
    const due = view.tail ? null : logic.dueTest(v, v.duration, Infinity);
    if (due) { view.tail = true; openTest(due); return; }
    if (document.fullscreenElement) document.exitFullscreen();
    v.done = true;
    v.pos = v.duration;
    videos.save(v);
    ui.changed();
    view.ended = 'film';
    renderBelow();
    $('#tv-below').scrollIntoView({ block: 'nearest' });
  }

  /** Oculta los mandos a pantalla completa si no se mueve el ratón. */
  function wake() {
    clearTimeout(view?.idle);
    const stage = $('#tv-stage');
    if (!stage) return;
    stage.classList.remove('idle');
    if (document.fullscreenElement === stage && !player().paused) view.idle = setTimeout(() => stage.classList.add('idle'), 3000);
  }

  // ---------- Tarjetas ----------

  function openCard(card) {
    player().pause();
    if (!view.card) view.resume = now();
    view.card = card;
    view.replay = null;
    renderCard();
  }

  const openTest = (t, practice = false) => openCard({ kind: 'test', t, given: null, practice });

  function openDictation(d, practice = false) {
    openCard({ kind: 'dictation', d, result: null, practice });
    playDictation();
  }

  /** Vuelve a poner un trozo y, al acabar, enseña otra vez la tarjeta. */
  function replay(from, until) {
    view.replay = { until: Math.min(until, video().duration - 0.05) };
    player().currentTime = view.last = Math.max(0, from);
    renderCard();
    play();
  }

  function endReplay() {
    player().pause();
    view.replay = null;
    renderCard();
  }

  function playDictation() {
    const { d } = view.card;
    const { offset } = video();
    replay(d.start + offset - logic.MARGIN, d.end + offset + logic.MARGIN);
  }

  function renderCard() {
    const box = $('#tv-card');
    const { card } = view;
    // La escena se vuelve a ver sin la pregunta delante; el dictado se oye siempre sin imagen ni subtítulo.
    box.hidden = !card || (card.kind === 'test' && Boolean(view.replay));
    $('#tv-stage').classList.toggle('busy', Boolean(card));
    $('#tv-subs').hidden = !subsOn || !box.hidden;
    if (box.hidden) { if (!card) box.innerHTML = ''; return; }
    if (card.kind === 'dictation' && !card.result && box.querySelector('textarea')) { renderHearing(); return; } // no se pierde lo escrito
    box.innerHTML = `<div class="tv-card-body">${card.kind === 'test' ? testCard(card) : dictationCard(card)}</div>`;
    box.scrollTop = 0;
    (box.querySelector('textarea') || box.querySelector('.primary') || box).focus({ preventScroll: true });
  }

  const level = (t) => `<span class="level">${t.part.level}</span>`;

  function testCard({ t, given, practice }) {
    const { test: q } = t;
    const all = logic.allTests(video());
    const place = practice ? '' : ` ${all.findIndex((x) => x.test === q) + 1}`;
    const options = q.options.map((o, i) => {
      if (given === null) return `<button type="button" class="option" data-answer="${i}"><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`;
      const cls = i === q.answer ? ' correct' : i === given ? ' wrong' : '';
      return `<div class="option${cls}"><span class="key">${i + 1}</span><span>${german(o)}</span></div>`;
    }).join('');
    const ok = given === q.answer;
    return `
      <p class="note">Frage${place} ${level(t)}</p>
      <h2 class="question">${german(q.question)}</h2>
      <div class="options">${options}</div>
      ${given === null ? '' : `<div role="status">
        <p class="verdict ${ok ? 'ok' : 'bad'}">${ok ? 'Richtig' : 'Falsch'}</p>
        <p>${german(q.explanation)}</p>
        <blockquote>${german(q.quote).replaceAll('\n', '<br>')}</blockquote></div>`}
      <div class="form-end">
        <button type="button" class="button-link" data-scene>Szene noch einmal</button>
        ${given === null ? '<button type="button" class="link" data-skip>Überspringen</button>' : '<button type="button" class="primary" data-continue>Weiter</button>'}
      </div>`;
  }

  function dictationCard({ d, result }) {
    const { before, after } = logic.dictationParts(d.text);
    if (!result) {
      return `
        <p class="note">Diktat</p>
        <h2 class="question">Was fehlt zwischen diesen Wörtern?</h2>
        <form id="tv-dictation">
          <p class="tv-frame">${esc(before.join(' '))} …</p>
          <textarea name="given" rows="2" lang="de" aria-label="Fehlende Wörter" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
          <p class="tv-frame">… ${esc(after.join(' '))}</p>
          <div class="form-end">
            <span class="umlauts">${[...'äöü'].map((c) => `<button type="button" data-char="${c}" tabindex="-1">${c}</button>`).join('')}</span>
            <button type="button" class="button-link" data-hear></button>
            <button class="primary">Prüfen</button>
          </div>
        </form>
        <button type="button" class="link" data-skip>Überspringen</button>`;
    }
    const line = (list) => list.map((w) => `<span class="${w.good ? '' : 'miss'}">${german(w.text)}</span>`).join(' ');
    const letters = result.expected.some((w) => w.letters);
    return `
      <p class="note">Diktat</p>
      <p class="tv-label">Im Untertitel</p>
      <p class="tv-frame">${german(before.join(' '))} ${line(result.expected)} ${german(after.join(' '))}</p>
      <p class="tv-label">Von dir</p>
      <p class="tv-frame">${result.typed.length ? line(result.typed) : '–'}</p>
      <p role="status">${result.ok ? 'Alles gleich.' : `Rot ist, was nicht gleich ist.${letters ? ' Achte auch auf Groß- und Kleinschreibung.' : ''}`} War deine Antwort richtig?</p>
      <div class="form-end">
        <button type="button" class="button-link" data-hear></button>
        <button type="button" class="${result.ok ? 'button-link' : 'primary'}" data-verdict="no">Falsch</button>
        <button type="button" class="${result.ok ? 'primary' : 'button-link'}" data-verdict="yes">Richtig</button>
      </div>
      <button type="button" class="link" data-void>Der Untertitel stimmt nicht mit dem Ton überein</button>`;
  }

  function renderHearing() {
    const button = $('[data-hear]');
    if (button) button.textContent = view.replay ? 'Stopp' : 'Noch einmal hören';
  }

  function answer(i) {
    const { card } = view;
    if (card.given !== null) return;
    card.given = i;
    if (!card.practice) {
      // La sincronización puede haber traído otra copia del vídeo.
      const part = video().parts.find((p) => p.n === card.t.part.n && p.level === card.t.part.level);
      const at = part ? part.tests.findIndex((t) => t.at === card.t.test.at && t.question === card.t.test.question) : -1;
      if (at !== -1) { part.answers[at] = i; saveCard(); }
    } else if (i === card.t.test.answer) view.practice.right += 1;
    renderCard();
    renderBelow();
  }

  /** Guarda lo contestado y por dónde va la película. */
  function saveCard() {
    const v = video();
    v.pos = view.saved = view.resume;
    videos.save(v);
    ui.changed();
  }

  function decide(ok) {
    const { card } = view;
    if (card.practice) { if (ok) view.practice.right += 1; } else {
      video().dictations.push({ ...card.d, given: card.result.given, ok });
      saveCard();
      renderBelow();
    }
    next();
  }

  /** El dictado no cuenta y sale otro. */
  function annul() {
    const { card } = view;
    if (card.practice) { view.practice.total -= 1; next(); return; }
    video().dictations.push({ ...card.d, given: '', ok: null });
    saveCard();
    next();
  }

  /** Después de una tarjeta: un dictado si toca, lo siguiente que haya que repetir, o la película. */
  function next(skipped = false) {
    player().pause();
    view.replay = null;
    if (view.practice) {
      const item = view.practice.list.shift();
      if (item) { if (item.kind === 'test') openTest(item.t, true); else openDictation(item.d, true); return; }
      view.ended = 'practice';
      view.result = view.practice;
      view.practice = null;
      closeCard();
      renderBelow();
      $('#tv-below').scrollIntoView({ block: 'nearest' });
      return;
    }
    const v = video();
    if (!skipped && logic.dictationDue(v)) {
      const d = logic.pickDictation(view.cues, v, view.resume);
      if (d) { openDictation(d); return; }
    }
    closeCard();
    if (v.duration - view.resume < 0.5) finish(); else play();
    prepare();
  }

  function closeCard() {
    view.card = null;
    view.replay = null;
    $('#tv-card').innerHTML = '';
    player().currentTime = view.last = view.resume;
    renderCard();
    renderTime();
  }

  function practise() {
    const v = video();
    const list = [
      ...logic.allTests(v).filter((t) => t.given !== null && !logic.right(t)).map((t) => ({ kind: 'test', t, at: t.test.at })),
      ...v.dictations.filter((d) => d.ok === false).map((d) => ({ kind: 'dictation', d, at: d.start })),
    ].sort((a, b) => a.at - b.at);
    view.resume = now();
    view.practice = { list, right: 0, total: list.length };
    $('#tv-stage').scrollIntoView({ block: 'nearest' });
    next();
  }

  // ---------- Tests nuevos ----------

  /** Consigue los tests del tramo que se está viendo o del siguiente: compartidos si los hay; si no, con la IA. */
  async function prepare() {
    if (!view || job) return;
    const v = video();
    const { id, cues, parts } = view;
    if (!v?.auto) return;
    const part = logic.neededPart(parts, v, view.card || view.replay ? view.resume : now());
    if (!part || (failure?.id === id && failure.n === part.n)) return;
    const mine = { id, n: part.n, count: 0, total: part.tests };
    job = mine;
    renderBelow();
    try {
      let ready = (await bank.find(v.subs, v.level).catch((e) => { console.error(e); return new Map(); })).get(part.n);
      if (!ready) {
        if (!budget.ready) throw new AiError('setup');
        const wanted = v.level;
        ready = logic.newPart(part.n, wanted, await createTests({ title: v.title, cues, part, level: wanted, budget,
          onProgress: (n) => { if (n !== mine.count) { mine.count = n; if (view?.id === id) renderStatus(); } } }));
      }
      const current = videos.get(id); // la sincronización puede haberlo cambiado o borrado
      if (current && !current.parts.some((p) => p.n === part.n)) {
        current.parts = [...current.parts, ready];
        await videos.save(current);
        ui.changed(0);
      }
    } catch (e) {
      if (!(e instanceof AiError) || e.code === 'failed') console.error(e);
      failure = { id, n: part.n, code: e.code };
    } finally {
      job = null;
    }
    if (view?.id === id && shown === 'watch') { renderBelow(); prepare(); }
  }

  // ---------- Debajo del vídeo ----------

  function status() {
    const v = video();
    if (!v.auto) return '<p>Estás viendo este vídeo sin tests. <button type="button" class="link" data-auto>Activar los tests</button></p>';
    if (job?.id === view.id) {
      return `<p role="status">Creando ${plural(job.total, 'test', 'tests')} de este tramo… ${job.count} de ${job.total}. Puedes ir viendo el vídeo.</p>`;
    }
    if (failure?.id !== view.id) return '';
    if (failure.code === 'setup') return `<form id="tv-budget"><div class="creator">${budgetSetup(budget, esc)}<button class="primary">Crear los tests</button><p class="mistakes" role="alert"></p></div></form>`;
    const text = failure.code === 'refused' ? 'Claude no ha querido hacer preguntas sobre este vídeo.' : AI_ERRORS[failure.code] || AI_ERRORS.failed;
    return `<p class="mistakes" role="alert">Faltan los tests de este tramo. ${text}</p><button type="button" class="button-link" data-retry>Volver a intentarlo</button>`;
  }

  const renderStatus = () => { const box = $('#tv-status'); if (box) box.innerHTML = status(); };

  function renderBelow() {
    if (shown !== 'watch' || !$('#tv-below')) return;
    if ($('#tv-budget')?.contains(document.activeElement) && failure?.code === 'setup') return;
    renderMarks();
    const v = video();
    const s = logic.score(v);
    const wrong = s.answered - s.right + s.dictations - s.dictationsRight;
    const { ended, result } = view;
    const title = ended === 'practice' ? `Esta vez has acertado ${result.right} de ${result.total}`
      : ended === 'film' && s.answered ? `Has acertado ${s.right} de ${plural(s.answered, 'test', 'tests')}` : '';
    $('#tv-below').innerHTML = `
      <div id="tv-status">${status()}</div>
      ${title ? `<p class="pane-title">${title}</p>` : ''}
      ${s.answered || s.dictations ? `<dl><dt>Tests acertados</dt><dd>${s.right} de ${s.answered}</dd>
        ${s.dictations ? `<dt>Dictados acertados</dt><dd>${s.dictationsRight} de ${s.dictations}</dd>` : ''}
        ${s.skipped ? `<dt>Tests que te has saltado</dt><dd>${s.skipped}</dd>` : ''}</dl>` : ''}
      <div class="tv-actions">
        ${wrong && !view.practice ? `<button type="button" class="${ended ? 'primary' : 'button-link'}" data-practise>Repetir ${wrong === 1 ? 'el fallo' : `los ${wrong} fallos`}</button>` : ''}
        ${s.skipped && !view.practice ? '<button type="button" class="button-link" data-skipped>Ir al primero que te has saltado</button>' : ''}
      </div>
      ${wrong ? '<p class="note">Repetir es gratis y no cambia tus aciertos en Progreso.</p>' : ''}
      ${v.auto ? `<div class="level-choice"><span>Nivel de los próximos tests<small>Los que ya están creados no cambian.</small></span>${levelButtons(v.level)}</div>` : ''}
      <div class="level-choice"><span>Si el subtítulo no va a la par<small>${v.offset ? `Ahora va ${Math.abs(v.offset).toLocaleString('es')} s ${v.offset > 0 ? 'más tarde' : 'antes'}.` : 'Adelántalo o atrásalo medio segundo cada vez.'}</small></span>
        <span class="segment"><button type="button" data-shift="-0.5">Antes</button><button type="button" data-shift="0.5">Después</button></span></div>
      ${notes()}
      <button type="button" class="link" data-remove="${esc(v.id)}">Borrar vídeo</button>`;
  }

  function remove(id) {
    if (!confirm(ui.signedIn() ? '¿Borrar este vídeo, sus tests y tus respuestas en todos tus aparatos? El archivo no se toca.' : '¿Borrar este vídeo de esta app? El archivo no se toca.')) return;
    const { subs } = videos.get(id);
    const open = opened.get(id);
    if (open) URL.revokeObjectURL(open.url);
    opened.delete(id);
    view = null;
    shown = '';
    files.remove(subs);
    if (ui.signedIn()) videos.remove(id); else videos.drop(id);
    ui.changed();
    location.replace('#tv');
  }

  // ---------- Acciones ----------

  root.addEventListener('click', (e) => {
    // Pulsar una palabra del subtítulo para la película; al cerrar su página, sigue.
    if (e.target.closest('#tv-subs [data-word]')) { view.wasPlaying = !player().paused; player().pause(); return; }
    if (e.target.id === 'tv-video') { toggle(); return; }
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if ('pick' in d) pick(choose);
    if (d.remove) remove(d.remove);
    if (d.level) {
      markLevel(t.parentElement, d.level);
      if (shown === 'draft') { Object.assign(draft, { level: d.level, shared: new Map(), title: $('[name=title]').value }); findShared(); }
      if (shown === 'watch') { const v = video(); v.level = d.level; videos.save(v); ui.changed(); }
    }
    if (shown !== 'watch') return;
    if ('play' in d) toggle();
    if (d.jump) seek(now() + Number(d.jump));
    if ('subs' in d) {
      subsOn = !subsOn;
      try { localStorage.setItem(SUBS_KEY, subsOn ? 'si' : 'no'); } catch { /* dura hasta cerrar */ }
      t.setAttribute('aria-pressed', subsOn);
      $('#tv-subs').hidden = !subsOn || !$('#tv-card').hidden;
    }
    if ('full' in d) { if (document.fullscreenElement) document.exitFullscreen(); else $('#tv-stage').requestFullscreen?.().catch(console.error); }
    if (d.answer) answer(Number(d.answer));
    if ('scene' in d) { const { t: { test } } = view.card; const { offset } = video(); replay(test.scene + offset, test.at + offset); }
    if ('continue' in d) next();
    if ('skip' in d) next(true);
    if ('hear' in d) { if (view.replay) endReplay(); else playDictation(); renderHearing(); }
    if (d.verdict) decide(d.verdict === 'yes');
    if ('void' in d) annul();
    if (d.char) { const input = $('#tv-dictation textarea'); input.focus(); input.setRangeText(d.char, input.selectionStart, input.selectionEnd, 'end'); }
    if ('practise' in d) practise();
    if ('skipped' in d) {
      const v = video();
      const first = logic.allTests(v).find((x) => x.given === null && x.test.at + v.offset < v.pos);
      if (first) { seek(first.test.scene + v.offset); $('#tv-stage').scrollIntoView({ block: 'nearest' }); play(); }
    }
    if ('retry' in d) { failure = null; prepare(); }
    if ('auto' in d) { const v = video(); v.auto = true; videos.save(v); ui.changed(); renderBelow(); prepare(); }
    if (d.shift) { const v = video(); v.offset = Math.round((v.offset + Number(d.shift)) * 10) / 10; videos.save(v); ui.changed(); renderBelow(); renderTime(); }
  });
  root.addEventListener('mousedown', (e) => { if (e.target.closest('[data-char]')) e.preventDefault(); });
  root.addEventListener('mousemove', () => { if (view && shown === 'watch') wake(); });
  document.addEventListener('fullscreenchange', () => { if (view && shown === 'watch') wake(); });

  root.addEventListener('input', (e) => {
    if (e.target.id === 'tv-seek') { if (view.card || view.replay) renderTime(); else seek(Number(e.target.value)); }
    if (e.target.id === 'tv-volume') player().volume = Number(e.target.value);
  });

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'tv-start') start(e.target, e.submitter?.name !== 'only');
    if (e.target.id === 'tv-budget') {
      const problem = saveBudget(budget, e.target);
      if (problem) e.target.querySelector('.creator > [role=alert]').textContent = problem;
      else { failure = null; prepare(); }
    }
    if (e.target.id === 'tv-dictation') {
      const given = e.target.elements.given.value.trim().slice(0, 1000);
      player().pause();
      view.replay = null;
      view.card.result = { ...logic.compareDictation(view.card.d.text, given), given };
      renderCard();
      renderHearing();
    }
  });

  for (const type of ['dragover', 'drop']) {
    root.addEventListener(type, (e) => {
      if (!e.target.closest('[data-drop]')) return;
      e.preventDefault();
      if (type === 'dragover') return;
      const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => ({ file: i.getAsFile(), handle: i.getAsFileSystemHandle?.().catch(() => null) ?? null }));
      Promise.all(items.map(async ({ file, handle }) => ({ file, handle: await handle })))
        .then((list) => { if (shown === 'closed') attach(location.hash.split('/')[1], list); else choose(list); });
    });
  }

  document.addEventListener('keydown', (e) => {
    if (root.hidden || shown !== 'watch' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if (e.target.matches('#tv-dictation textarea') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); return; }
    if (e.target.matches('input:not([type=range]), textarea')) return;
    const option = $(`#tv-card:not([hidden]) [data-answer="${Number(e.key) - 1}"]`);
    if (option) { e.preventDefault(); option.click(); return; }
    if (e.key === ' ' && !e.target.closest('button, [data-word]')) { e.preventDefault(); toggle(); }
    if (['ArrowLeft', 'ArrowRight'].includes(e.key) && !e.target.matches('input')) { e.preventDefault(); seek(now() + (e.key === 'ArrowLeft' ? -5 : 5)); }
  });

  function leave() {
    if (!view || shown !== 'watch') return;
    player().pause();
    savePosition(true);
    clearTimeout(view.idle);
    if (document.fullscreenElement) document.exitFullscreen();
    view = null;
    shown = '';
    root.innerHTML = '';
  }

  function open(hash) {
    const id = hash.split('/')[1];
    if (id && view?.id === id && shown === 'watch') return;
    leave();
    if (id === 'new' && draft) { renderDraft(); findShared(); }
    else if (id && videos.get(id)) { if (opened.has(id)) watch(id); else renderClosed(id); }
    else if (id && id !== 'new' && !videos.loaded) { shown = 'loading'; root.innerHTML = '<p class="empty">Cargando…</p>'; }
    else if (id) location.replace('#tv');
    else renderHome();
    scrollTo(0, 0);
  }

  return {
    open,
    /** Se ha pasado a otra modalidad. */
    close: leave,
    /** Se ha cerrado la página de una palabra. */
    wordClosed() { if (view?.wasPlaying && shown === 'watch' && !view.card) play(); if (view) view.wasPlaying = false; },
    /** Han cambiado los vídeos: por la sincronización, por una copia o al borrar. */
    refresh() {
      if (root.hidden) return;
      if (shown === 'home') { if (!chosen.busy) renderHome(); }
      else if (shown === 'loading') open(location.hash);
      else if (shown === 'watch') { if (video()) renderBelow(); else { player().pause(); view = null; shown = ''; location.replace('#tv'); } }
      else if (shown === 'closed' && !videos.get(location.hash.split('/')[1])) location.replace('#tv');
    },
    /** Al cerrar Ajustes: la clave o el límite pueden haber cambiado. */
    settingsClosed() {
      if (root.hidden) return;
      if (shown === 'draft') { draft.title = $('[name=title]').value; renderDraft(); }
      if (shown === 'watch' && failure && budget.ready) { failure = null; renderBelow(); prepare(); }
    },
    stats() {
      const s = logic.videoStats(videos.list());
      return [
        ['Vídeos terminados', number(s.done)],
        ['Aciertos en TV', s.answered ? percent(s.right, s.answered) : '–'],
        ['Dictados acertados', s.dictations ? percent(s.dictationsRight, s.dictations) : '–'],
      ];
    },
  };
}
