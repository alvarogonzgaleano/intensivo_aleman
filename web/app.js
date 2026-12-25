import * as core from './core.js';
import { Store } from './store.js';
import { Sync, createClient } from './sync.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { createTopics } from './topics.js';
import { createVerbs } from './verbs-ui.js';
import { createArticles } from './articles-ui.js';
import { Articles, IdbBackend } from './articles-store.js';
import { Bank } from './articles-bank.js';
import { Budget } from './articles-ai.js';
import { createTV } from './tv-ui.js';
import { LocalFiles, VIDEOS, VideoBank } from './tv-store.js';

const DECK = 'vocabulary';
const PREFS_KEY = 'gogoethe-prefs';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let words = [];
let ids = [];
let byId = new Map();
let lookup = () => null;
let wordForms = {};
let grammarWords = { words: [], forms: {} };
let verbForms = [];
const store = new Store(localStorage);
const articles = new Articles(store, new IdbBackend());
const bank = new Bank(store, articles);
const videos = new Articles(store, new IdbBackend('gogoethe-tv', 'videos'), VIDEOS);
const videoBank = new VideoBank(store, videos);
const videoFiles = new LocalFiles();
const budget = new Budget(localStorage);
let sync = new Sync(null, store, () => {});

const deck = () => store.state.decks[DECK];
const goal = () => store.state.settings.goals[DECK];

// Preferencias de este aparato. Escribir va activado donde hay teclado y ratón.
const prefs = { audio: true, write: matchMedia('(hover: hover) and (pointer: fine)').matches };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY))); } catch { /* valores de fábrica */ }
function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* dura hasta cerrar */ }
}

// ---------- Audio ----------
//
// Las oraciones y los ejemplos están grabados. Sin conexión, o si falta una grabación, lee la voz alemana del
// aparato, si tiene (en Linux los navegadores no suelen traerla).

const player = new Audio();
let recordings = new Set();
const recorded = (text) => recordings.has(core.audioKey(text));
let speaking = 0;

const voices = () => ('speechSynthesis' in window ? speechSynthesis.getVoices() : []);
voices(); // algunos navegadores solo cargan la lista al pedirla

/** Deja la grabación descargándose para que suene al instante. */
function preload(text) {
  if (!recorded(text)) return;
  const src = core.audioFile(text);
  if (player.getAttribute('src') !== src) player.src = src;
}

function silence() {
  speaking += 1;
  player.pause();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

function speak(text) {
  silence();
  audioProblem('');
  if (!recorded(text)) return speakWithDevice(text);
  const turn = speaking;
  preload(text);
  player.currentTime = 0;
  return player.play().catch((e) => {
    if (turn !== speaking) return; // ya suena otra cosa
    if (e.name === 'NotAllowedError') audioProblem('El navegador ha bloqueado el sonido. Pulsa el altavoz.');
    else speakWithDevice(text);
  });
}

function speakWithDevice(text) {
  const voice = voices().find((v) => v.lang.replace('_', '-') === 'de-DE') || voices().find((v) => v.lang.startsWith('de'));
  const failed = () => audioProblem(navigator.onLine
    ? 'Este navegador no tiene voz alemana para leer este texto.' : 'Sin conexión no se puede oír este texto.');
  if (!voice) return failed();
  const turn = speaking;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice.lang;
  u.voice = voice;
  u.rate = 0.9;
  u.onerror = (e) => { if (turn === speaking && !['interrupted', 'canceled'].includes(e.error)) failed(); };
  // Chrome puede callarse si se habla justo después de cancelar.
  setTimeout(() => { if (turn === speaking) speechSynthesis.speak(u); }, 60);
  return undefined;
}

function audioProblem(text) {
  $('audio-note').textContent = text;
  $('audio-note').hidden = !text;
  // Dentro de un diálogo abierto, para que no quede tapado por él.
  (document.querySelector('dialog[open]') || document.body).append($('audio-note'));
}

// ---------- Textos ----------

const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/></svg>';
const speakButton = (text) => `<button class="icon-btn speak" data-speak="${esc(text)}" aria-label="Escuchar">${SPEAKER}</button>`;

/** Frase alemana con sus palabras pulsables (span y no button, que se separaría del punto al partir la línea). */
function german(sentence, word = null) {
  return core.textParts(sentence, lookup, word).map(({ text, id, bold }) => (id
    ? `<span role="button" tabindex="0" class="w${bold ? ' x' : ''}" data-word="${esc(id)}">${esc(text)}</span>`
    : esc(text))).join('');
}

document.addEventListener('click', (e) => {
  const speaker = e.target.closest('[data-speak]');
  if (speaker) speak(speaker.dataset.speak);
  const w = e.target.closest('[data-word]');
  if (w) openWord(w.dataset.word);
  if (e.target.closest('[data-close]')) e.target.closest('dialog').close();
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('span[data-word]')) { e.preventDefault(); e.target.click(); }
});

// ---------- Tarjeta ----------

// phase: 'choose' (elegir frase) → 'write' (artículo y plural, si toca) → 'done'
let card = null;

function nextCard() {
  const index = ids.indexOf(core.nextId(deck(), ids));
  card = { ...core.makeCard(words[index], words, index), phase: 'choose', selected: null, given: null, checked: null };
  silence();
  audioProblem('');
  if (prefs.audio) preload(card.word.sentence_de);
  render();
  scrollTo(0, 0);
}

function choose(i) {
  if (card?.phase !== 'choose') return;
  card.selected = i;
  const right = i === card.correctIndex;
  if (prefs.audio) speak(card.word.sentence_de);
  if (right && prefs.write && core.nounQuestion(card.word)) {
    card.phase = 'write';
    render();
    $('article').focus();
    $('noun-form').scrollIntoView({ block: 'nearest' });
  } else {
    finish(right);
  }
}

function checkWritten() {
  card.given = { article: $('article').value, plural: $('plural')?.value ?? '' };
  card.checked = core.checkNoun(card.word, card.given);
  finish(card.checked.correct);
}

function finish(correct) {
  const { id } = card.word;
  const before = core.answeredOn(deck(), core.dayKey());
  card.space = core.answer(deck(), ids, id, correct, store.device);
  card.correct = correct;
  card.phase = 'done';
  card.goalReached = before < goal() && before + 1 >= goal();
  store.touch(DECK, id, core.dayKey());
  sync.schedule();
  render();
  $('next').focus({ preventScroll: true });
  $('reveal').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}

/** Meta de hoy de la cola que se está viendo. */
function renderHeader() {
  const name = !$('main').hidden ? DECK : !$('verbs').hidden ? 'verbs' : null;
  const target = words.length && name ? store.state.settings.goals[name] : 0;
  $('today').textContent = '';
  $('goal-bar').style.visibility = target ? '' : 'hidden';
  if (!target) return;
  const done = core.answeredOn(store.state.decks[name], core.dayKey());
  $('today').textContent = `Hoy ${done} de ${target}`;
  $('goal-bar').ariaValueMax = target;
  $('goal-bar').ariaValueNow = Math.min(done, target);
  $('goal-fill').style.width = `${Math.min(100, (done / target) * 100)}%`;
}

function render() {
  renderHeader();
  $('next-bar').hidden = $('main').hidden || card?.phase !== 'done';
  if ($('main').hidden) return undefined;
  if (!goal()) return renderWelcome();
  if (!card) return nextCard();
  const { word: w, phase } = card;
  const options = card.options.map((s, i) => {
    if (phase === 'choose') {
      return `<button class="option" data-option="${i}" lang="de"><span class="key">${i + 1}</span><span>${esc(s)}</span></button>`;
    }
    const cls = i === card.correctIndex ? ' correct' : i === card.selected ? ' wrong' : '';
    const text = phase === 'write' ? esc(s) : german(s, i === card.correctIndex ? w : null);
    return `<div class="option${cls}" lang="de"><span class="key">${i + 1}</span><span>${text}</span></div>`;
  }).join('');
  $('main').innerHTML = `
    <section class="prompt">
      ${w.emoji ? `<div class="emoji" aria-hidden="true">${esc(w.emoji)}</div>` : ''}
      <h1 class="definition" lang="en">${esc(w.definition_en)}</h1>
      <p class="theme">${esc(w.theme)}</p>
    </section>
    <section class="options" aria-label="Elige la oración">${options}</section>
    ${phase === 'write' ? nounForm(w) : phase === 'done' ? reveal(w) : ''}`;
}

function nounForm(w) {
  const { plural } = core.nounQuestion(w);
  const attrs = 'type="text" lang="de" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
  return `
    <form id="noun-form" class="panel">
      <p><b lang="de">${esc(w.word)}</b>: escribe el artículo${plural ? ' y el plural' : ''}.</p>
      <div class="fields">
        <label class="field short">Artículo<input id="article" ${attrs}></label>
        ${plural ? `<label class="field">Plural<input id="plural" ${attrs}></label>` : ''}
      </div>
      <div class="form-end">
        ${plural ? `<span class="umlauts">${[...'äöü'].map((c) => `<button type="button" data-char="${c}" tabindex="-1">${c}</button>`).join('')}</span>` : ''}
        <button class="primary">Comprobar</button>
      </div>
    </form>`;
}

function reveal(w) {
  const { checked, given } = card;
  const mistakes = checked && !checked.correct ? [
    !checked.article && `artículo: <s>${esc(given.article.trim() || '(vacío)')}</s> <b lang="de">${esc(w.article)}</b>`,
    !checked.plural && `plural: <s>${esc(given.plural.trim() || '(vacío)')}</s> <b lang="de">die ${esc(w.plural)}</b>`,
  ].filter(Boolean) : [];
  return `
    <section id="reveal" class="panel">
      <div class="reveal-head">
        <span class="verdict ${card.correct ? 'ok' : 'bad'}">${card.correct ? 'Bien' : 'Fallo'}</span>
        <button class="w word" lang="de" data-word="${esc(w.id)}">${esc(core.displayWord(w))}</button>
        ${w.plural && !core.isPluralOnly(w) ? `<span class="plural" lang="de">die ${esc(w.plural)}</span>` : ''}
        ${speakButton(w.sentence_de)}
      </div>
      ${mistakes.length ? `<p class="mistakes">${mistakes.join('<br>')}</p>` : ''}
      ${w.translations_en.slice(0, 2).map((t) => `<p class="translation" lang="en">${esc(t)}</p>`).join('')}
      <p class="note">Aciertos seguidos: ${deck().cards[w.id]?.hits ?? 0}. Space: ${card.space}. Pulsa cualquier palabra alemana para ver su página.</p>
      ${card.goalReached ? '<p class="goal-done">Meta de hoy cumplida. Puedes seguir si quieres.</p>' : ''}
      ${store.failed ? '<p class="mistakes">Este navegador no deja guardar el progreso. Guarda una copia en Ajustes.</p>' : ''}
    </section>`;
}

function renderWelcome() {
  card = null;
  $('main').innerHTML = `
    <form id="welcome" class="panel welcome">
      <h1>¿Cuántas tarjetas quieres hacer al día?</h1>
      <p>Verás una palabra en inglés y elegirás la oración alemana que la contiene. Puedes cambiar la cifra cuando quieras en Ajustes.</p>
      <div class="presets">${[50, 100, 200].map((n) => `<button type="button" data-goal="${n}">${n}</button>`).join('')}</div>
      <div class="fields">
        <label class="field">Otra cifra<input name="goal" type="number" inputmode="numeric" min="1" max="2000" required></label>
        <button class="primary">Empezar</button>
      </div>
      ${sync.status === 'signed-out' ? '<p class="note"><button type="button" class="link" data-login>Ya tengo usuario</button></p>' : ''}
    </form>`;
}

function setGoal(n) {
  if (!Number.isInteger(n) || n < 1 || n > 2000) return false;
  store.setGoal(DECK, n);
  sync.schedule(1000);
  render();
  return true;
}

$('main').addEventListener('click', (e) => {
  const t = e.target.closest('[data-option], [data-goal], [data-char], [data-login]');
  if (!t) return;
  if (t.dataset.option) choose(Number(t.dataset.option));
  if (t.dataset.goal) setGoal(Number(t.dataset.goal));
  if ('login' in t.dataset) openSettings();
  if (t.dataset.char) {
    const input = $('plural');
    input.focus();
    input.setRangeText(t.dataset.char, input.selectionStart, input.selectionEnd, 'end');
  }
});
$('main').addEventListener('mousedown', (e) => { if (e.target.closest('[data-char]')) e.preventDefault(); });
$('main').addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'welcome') return setGoal(Number(e.target.goal.value));
  // Intro en el artículo pasa al plural si aún está vacío.
  if (document.activeElement === $('article') && $('plural') && !$('plural').value) return $('plural').focus();
  return checkWritten();
});
$('next').addEventListener('click', nextCard);
document.addEventListener('keydown', (e) => {
  if ($('main').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (card?.phase === 'choose' && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); choose(Number(e.key) - 1); }
  else if (card?.phase === 'done' && e.key === 'Enter' && !e.target.closest('[data-word], [data-speak]')) { e.preventDefault(); nextCard(); }
});

// ---------- Página de la palabra ----------

let trail = [];

function openWord(id) {
  if (!byId.has(id) || trail.at(-1) === id) return;
  trail.push(id);
  renderWord();
  if (!$('word').open) $('word').showModal();
}

function renderWord() {
  const w = byId.get(trail.at(-1));
  const { examples, family } = core.wordPage(w, words);
  const link = (text) => `<span lang="de">${german(text)}</span>`;
  const facts = w.pos !== 'noun' ? [] : core.isPluralOnly(w)
    ? [['Article', `<span lang="de">die</span> (plural only)`]]
    : [['Article', `<span lang="de">${esc([w.article, ...(w.article_alt || [])].join(' / '))}</span>`],
      ['Singular', `<span lang="de">${esc(w.word)}</span>`],
      ['Plural', w.plural ? `<span lang="de">${esc([w.plural, ...(w.plural_alt || [])].join(' / '))}</span>` : 'not used']];
  if (w.swiss) facts.push(['In Switzerland', w.swiss.map(link).join(', ')]);
  if (w.swiss_of) facts.push(['In Germany', w.swiss_of.map(link).join(', ')]);
  $('word-back').style.visibility = trail.length > 1 ? '' : 'hidden';
  $('word-body').innerHTML = `
    <h2><span lang="de">${esc(core.displayWord(w))}</span>${w.swiss_of ? '<span class="tag">Swiss</span>' : ''}</h2>
    <p class="word-def">${esc(w.definition_en)}</p>
    ${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
    ${w.usage_en ? `<h3>How to use it</h3><p>${esc(w.usage_en)}</p>` : ''}
    <h3>Examples</h3>
    <ul class="examples">${examples.map((e) => `
      <li><div><span lang="de">${german(e.de, e.de === w.sentence_de ? w : null)}</span><small>${esc(e.en)}</small></div>${speakButton(e.de)}</li>`).join('')}
    </ul>
    ${family.length ? `<h3>Same family</h3>
      <ul class="family">${family.map((f) => `
        <li><button class="w" lang="de" data-word="${esc(f.id)}">${esc(core.displayWord(f))}</button> <span>${esc(f.definition_en)}</span></li>`).join('')}</ul>` : ''}`;
  $('word').scrollTop = 0;
}

$('word-back').addEventListener('click', () => { trail.pop(); renderWord(); });
$('word').addEventListener('close', () => { trail = []; silence(); tvMode.wordClosed(); });
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // pulsar fuera
}

// ---------- Progreso y ajustes ----------

const number = (n) => n.toLocaleString('es', { useGrouping: 'always' });
const list = (rows) => `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;

function dayName(date, back) {
  if (back < 2) return back ? 'Ayer' : 'Hoy';
  const name = date.toLocaleDateString('es', { weekday: 'long' });
  return name[0].toUpperCase() + name.slice(1);
}

$('open-stats').addEventListener('click', () => {
  const s = core.stats(deck(), words.length);
  const percent = (part, total) => `${(part / total * 100).toLocaleString('es', { maximumFractionDigits: s.seen < 100 ? 2 : 1 })} %`;
  $('stats-body').innerHTML = `
    <section>
      <h3>Vocabulary hoy</h3>
      ${list([
    ['Tarjetas', goal() ? `${number(s.today.answers)} de ${number(goal())}` : number(s.today.answers)],
    ['Palabras nuevas', number(s.today.fresh)],
    ['Repasos', number(s.today.answers - s.today.fresh)],
  ])}
    </section>
    <section>
      <h3>Todas las palabras</h3>
      <p class="seen"><b>${number(s.seen)}</b> vistas de ${number(s.total)} <span>${percent(s.seen, s.total)}</span></p>
      <div class="bar"><div class="bar-fill" style="width:${s.seen / s.total * 100}%"></div></div>
      ${list([
    ['Sin ver', number(s.total - s.seen)],
    ['3 aciertos seguidos o más', number(core.countHitsAtLeast(deck(), 3))],
    ['5 aciertos seguidos o más', number(core.countHitsAtLeast(deck(), 5))],
  ])}
    </section>
    <section>
      <h3>Últimos 7 días</h3>
      <table>
        <thead><tr><th scope="col">Día</th><th scope="col">Tarjetas</th><th scope="col">Nuevas</th></tr></thead>
        <tbody>${s.week.map((d, i) => `<tr><th scope="row">${dayName(d.date, i)}</th><td>${number(d.answers)}</td><td>${number(d.fresh)}</td></tr>`).join('')}</tbody>
      </table>
    </section>
    <section>
      <h3>Desde el principio</h3>
      ${list([
    ['Días seguidos', number(core.dayStreak(deck()))],
    ['Tarjetas', number(s.answers)],
    ['Aciertos', s.reviews ? percent(s.right, s.reviews) : '–'],
  ])}
    </section>
    <section>
      <h3>Otras modalidades</h3>
      ${list([...verbs.stats(), ...topics.stats(), ...articlesMode.stats(), ...tvMode.stats()])}
    </section>`;
  $('stats').showModal();
  $('stats').scrollTop = 0;
});

const SYNC_TEXT = {
  syncing: 'Sincronizando…',
  ok: 'Progreso sincronizado.',
  offline: 'Sin conexión. Se sincronizará al recuperarla.',
  error: 'No se pudo sincronizar. El progreso está guardado en este aparato y se volverá a intentar.',
};

function renderAccount() {
  $('reset').textContent = sync.user ? 'Borrar todo mi progreso' : 'Borrar el progreso de este aparato';
  const box = $('account');
  box.hidden = sync.status === 'off';
  if (box.hidden) return;
  if (sync.user) {
    box.innerHTML = `
      <h3>Usuario</h3>
      <p>${esc(sync.user.email)}</p>
      <p class="note" role="status">${SYNC_TEXT[sync.status] || ''}</p>
      <div class="buttons"><button data-sync>Sincronizar ahora</button><button data-logout>Salir</button></div>`;
  } else if (!$('login')) {
    box.innerHTML = `
      <h3>Usuario</h3>
      <form id="login">
        <label class="field">Correo<input name="email" type="email" autocomplete="username" required></label>
        <label class="field">Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="mistakes" role="alert"></p>
        <button>Entrar</button>
        <p class="note">Tu progreso se guardará también en la nube y lo verás igual en el móvil y en el ordenador. Lo que ya has practicado aquí se conserva.</p>
      </form>`;
  }
}

$('account').addEventListener('click', (e) => {
  if (e.target.closest('[data-sync]')) sync.sync();
  if (e.target.closest('[data-logout]')) sync.signOut();
});
$('account').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const alert = form.querySelector('[role=alert]');
  const button = form.querySelector('button');
  alert.textContent = '';
  button.disabled = true;
  const error = await sync.signIn(form.email.value, form.password.value);
  button.disabled = false;
  if (!error) return;
  alert.textContent = error.code === 'invalid_credentials' ? 'El correo o la contraseña no son correctos.'
    : error.code === 'email_not_confirmed' ? 'Falta confirmar ese correo en Supabase.'
      : 'No se pudo entrar. Comprueba la conexión y vuelve a intentarlo.';
});

function openSettings() {
  $('goal').value = goal() || '';
  $('verbs-goal').value = store.state.settings.goals.verbs || '';
  $('audio').checked = prefs.audio;
  $('write').checked = prefs.write;
  $('backup-note').textContent = '';
  articlesMode.settings($('articles-settings'));
  renderAccount();
  $('settings').showModal();
}
$('open-settings').addEventListener('click', openSettings);
$('settings').addEventListener('close', () => { articlesMode.settingsClosed(); tvMode.settingsClosed(); });
$('goal').addEventListener('change', () => { if (!setGoal(Number($('goal').value))) $('goal').value = goal() || ''; });
$('verbs-goal').addEventListener('change', () => {
  if (!verbs.setGoal(Number($('verbs-goal').value))) $('verbs-goal').value = store.state.settings.goals.verbs || '';
});
$('audio').addEventListener('change', (e) => {
  setPref('audio', e.target.checked);
  if (!e.target.checked) silence();
});
$('write').addEventListener('change', (e) => setPref('write', e.target.checked));
$('export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([store.exportJson(articles.exportRows(), videos.exportRows())], { type: 'application/json' }));
  a.download = `gogoethe-${core.dayKey()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
});
$('import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  const ok = store.importJson(text);
  $('backup-note').textContent = ok ? 'Copia cargada y sumada a tu progreso.' : 'Ese archivo no es una copia de GoGoethe.';
  if (!ok) return;
  const copy = JSON.parse(text);
  await articles.merge([copy.articles ?? []].flat(), true);
  await videos.merge([copy.videos ?? []].flat(), true);
  articlesMode.refresh();
  tvMode.refresh();
  sync.schedule(0);
  if (card?.phase === 'choose') card = null;
  render();
  verbs.restart();
});
$('reset').addEventListener('click', () => {
  // Sin sesión solo se vacía este aparato: no se toca la nube de ninguna cuenta, tampoco la última que entró.
  const question = sync.user ? '¿Borrar todo tu progreso, también en la nube y en tus otros aparatos? No se puede deshacer.'
    : '¿Borrar el progreso de este aparato? No se puede deshacer.';
  if (!confirm(question)) return;
  if (sync.user) {
    store.resetEverywhere();
    loadSaved();
  } else {
    articles.forget(store.owner).then(articlesMode.refresh);
    videos.forget(store.owner).then(tvMode.refresh);
    store.clearDevice();
  }
  videoFiles.clear();
  sync.schedule(0);
  $('settings').close();
  card = null;
  render();
  verbs.restart();
});

// ---------- Modalidades ----------
//
// La dirección (#syntax, #theory/T01…) dice qué modalidad se ve. Cada una tiene su <main> y su archivo.

const topics = createTopics($('topics'), store, {
  esc, german, speakButton, speak, audioOn: () => prefs.audio,
  saved(name, id, day) { store.touch(name, id, day); sync.schedule(); },
});
const verbs = createVerbs($('verbs'), store, {
  esc, german, speakButton, speak, preload, silence, audioOn: () => prefs.audio, word: (id) => byId.get(id),
  saved(name, id, day) { store.touch(name, id, day); sync.schedule(); },
  changed() { sync.schedule(1000); renderHeader(); },
  header: renderHeader, login: openSettings, signedOut: () => sync.status === 'signed-out',
});
const articlesMode = createArticles($('articles'), store, articles, bank, budget, {
  esc, german, fetchPage,
  signedIn: () => Boolean(sync.user),
  changed(ms) { sync.schedule(ms); },
});
const tvMode = createTV($('tv'), store, videos, videoFiles, videoBank, budget, {
  esc, german,
  signedIn: () => Boolean(sync.user),
  changed(ms) { sync.schedule(ms); },
});
const MODES = {
  vocabulary: { main: 'main', open: render },
  verbs: { main: 'verbs', open: () => verbs.open(location.hash) },
  syntax: { main: 'topics', open: () => topics.open(location.hash) },
  theory: { main: 'topics', open: () => topics.open(location.hash) },
  articles: { main: 'articles', open: () => articlesMode.open(location.hash) },
  tv: { main: 'tv', open: () => tvMode.open(location.hash) },
};

/** Página de un enlace, leída por la función de Supabase. Los errores llevan `code` (ver articles-ui.js). */
async function fetchPage(url) {
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  if (!sync.user) fail('signed_out');
  if (!navigator.onLine) fail('offline');
  const { data, error } = await sync.client.functions.invoke('fetch-article', { body: { url } });
  if (!error) return data;
  const res = error.context;
  if (!(res instanceof Response)) return fail('missing'); // sin la función, el navegador ni siquiera deja ver la respuesta
  const { error: code } = await res.json().catch(() => ({}));
  return fail(typeof code === 'string' ? code : res.status === 404 ? 'missing' : res.status === 401 ? 'jwt' : 'blocked');
}

function showMode() {
  const name = location.hash.slice(1).split('/')[0];
  const current = Object.hasOwn(MODES, name) ? name : 'vocabulary';
  for (const { main } of Object.values(MODES)) $(main).hidden = main !== MODES[current].main;
  for (const a of $('modes').children) {
    if (a.hash === `#${current}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  silence();
  if (current !== 'tv') tvMode.close();
  audioProblem('');
  if (!words.length) return;
  render();
  if (current !== 'vocabulary') MODES[current].open();
}
addEventListener('hashchange', showMode);

// ---------- Inicio ----------

/** Lee los artículos y los vídeos guardados del usuario actual. */
function loadSaved() {
  articles.load().then(articlesMode.refresh);
  videos.load().then(tvMode.refresh);
}

/** El progreso ha cambiado por la sincronización: no se toca la tarjeta que se está contestando. */
let shownOwner = store.owner;
let shownEpoch = store.state.epoch;
function onSync() {
  if (!words.length) return;
  topics.refresh();
  verbs.refresh();
  articlesMode.refresh();
  tvMode.refresh();
  if (store.owner !== shownOwner || store.state.epoch !== shownEpoch) {
    shownOwner = store.owner;
    shownEpoch = store.state.epoch;
    loadSaved();
    if (card?.phase !== 'write') card = null;
  }
  if (!goal()) { if (card || !$('welcome')) render(); }
  else if (!card) render();
  else renderHeader();
  if ($('settings').open) {
    renderAccount();
    if (document.activeElement !== $('goal')) $('goal').value = goal() || '';
  }
}

/** Palabras pulsables. Se rehace al llegar los términos de gramática y las conjugaciones. */
function buildLookup() {
  lookup = core.formIndex([...words, ...grammarWords.words], { ...grammarWords.forms, ...wordForms }, verbForms);
}

/** Temas de Syntax y Theory. Sus términos de gramática se pueden pulsar, pero no entran en la cola. */
async function loadTopics() {
  try {
    const res = await fetch('topics.json');
    if (!res.ok) throw new Error(`topics.json: ${res.status}`);
    const { topics: list, grammar } = await res.json();
    for (const w of grammar.words) byId.set(w.id, w);
    grammarWords = grammar;
    buildLookup();
    topics.setTopics(list);
  } catch (e) {
    console.error(e);
    topics.setTopics(null);
  }
}

async function start() {
  try {
    const [list, forms, audio] = await Promise.all(['words.json', 'forms.json', 'audio.json'].map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.json();
    }));
    words = core.decodeDeck(list);
    wordForms = forms;
    buildLookup();
    recordings = new Set(audio);
  } catch (e) {
    console.error(e);
    $('main').innerHTML = '<p class="empty">No se pudo cargar la lista de palabras. Comprueba la conexión y vuelve a abrir la app.</p>';
    return;
  }
  ids = words.map((w) => w.id);
  byId = new Map(words.map((w) => [w.id, w]));
  showMode();
  loadSaved();
  loadTopics();
  fetch('verbs.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((list) => {
    verbForms = list?.verbs || [];
    buildLookup();
    verbs.setVerbs(list);
  });

  try {
    sync = new Sync(await createClient(SUPABASE_URL, SUPABASE_KEY), store, onSync, [[articles, bank], [videos, videoBank]]);
    await sync.start();
  } catch (e) {
    console.error('Supabase:', e);
  }
  if ($('welcome')) render();
}

addEventListener('storage', (e) => {
  if (e.key && store.reloadFromOtherTab(e.key)) onSync();
});
addEventListener('online', () => sync.sync());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') renderHeader();
  sync.sync();
});

navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
