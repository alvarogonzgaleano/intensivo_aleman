import * as core from './core.js';

const STORAGE_KEY = 'intensivo-aleman-progress-v1';
const $ = (id) => document.getElementById(id);

let words = [];
let indexById = new Map();
let queue = core.newQueue([]);
let card = null;
let selected = null;

// ---------- Guardado ----------

function loadQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* sin almacenamiento: se empieza de cero */ }
  return null;
}

function saveQueue() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(queue)); } catch (e) { /* ignorar */ }
}

// ---------- Pantalla ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderHeader() {
  const today = queue.newWordsByDay[core.dayKey()] || 0;
  $('new-today').textContent = `Nuevas hoy: ${today}/${core.DAILY_GOAL}`;
  $('total').textContent = `${core.startedCount(queue)}/${words.length} palabras`;
  $('goal-fill').style.width = `${Math.min(100, (today / core.DAILY_GOAL) * 100)}%`;
}

function showCurrent() {
  selected = null;
  const id = core.current(queue);
  const idx = indexById.get(id);
  card = idx == null ? null : core.makeCard(words[idx], words, idx);
  render();
  window.scrollTo(0, 0);
}

function render() {
  renderHeader();
  const main = $('main');
  $('next-bar').hidden = selected == null;
  if (!card) {
    main.innerHTML = '<p class="empty">No hay palabras cargadas.</p>';
    return;
  }
  const w = card.word;
  const answered = selected != null;
  const right = answered && selected === card.correctIndex;

  const options = card.options.map((s, i) => {
    const isCorrect = i === card.correctIndex;
    let cls = 'option';
    if (answered && isCorrect) cls += ' correct';
    else if (answered && i === selected) cls += ' wrong';
    const text = answered && isCorrect
      ? core.highlightParts(w, s).map((p) => (p.bold ? `<b>${esc(p.text)}</b>` : esc(p.text))).join('')
      : esc(s);
    return `<button class="${cls}" data-i="${i}" ${answered ? 'disabled' : ''} lang="de">${text}</button>`;
  }).join('');

  let reveal = '';
  if (answered) {
    const i = core.streakOf(queue, w.id);
    const hint = right
      ? `Aciertos seguidos: ${i}. Volverá dentro de ${core.hitPosition(i) - 1} tarjetas.`
      : `Volverá después de ${core.MISS_POSITION - 1} tarjeta.`;
    reveal = `
      <section class="reveal">
        <div class="reveal-head">
          <span class="${right ? 'ok' : 'bad'}">${right ? '✔︎' : '✘'}</span>
          <span class="word" lang="de">${esc(core.displayWord(w))}</span>
          ${w.plural ? `<span class="plural" lang="de">pl. ${esc(w.plural)}</span>` : ''}
          <button class="speak" id="speak" aria-label="Escuchar la frase">🔊</button>
        </div>
        ${(w.translations_en || []).slice(0, 2).map((t) => `<p class="translation">“${esc(t)}”</p>`).join('')}
        <p class="hint">${hint}</p>
      </section>`;
  }

  main.innerHTML = `
    <section class="prompt">
      <div class="emoji" aria-hidden="true">${esc(w.emoji || '🗂️')}</div>
      <div class="definition" lang="en">${esc(w.definition_en)}</div>
      ${w.theme ? `<div class="theme">${esc(w.theme)}</div>` : ''}
    </section>
    <section class="options">${options}</section>
    ${reveal}`;
  main.querySelectorAll('.option').forEach((b) =>
    b.addEventListener('click', () => select(Number(b.dataset.i))));
  $('speak')?.addEventListener('click', () => speak(w.sentence_de));
}

function select(i) {
  if (!card || selected != null) return;
  selected = i;
  core.answer(queue, i === card.correctIndex);
  saveQueue();
  render();
  speak(card.word.sentence_de);
  $('next').focus({ preventScroll: true });
  document.querySelector('.reveal')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ---------- Voz ----------

let germanVoice = null;
function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  germanVoice = voices.find((v) => v.lang === 'de-DE') || voices.find((v) => v.lang?.startsWith('de')) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  if (germanVoice) u.voice = germanVoice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// ---------- Progreso ----------

function openStats() {
  const today = core.dayKey();
  const rows = [
    ['Palabras nuevas hoy', `${queue.newWordsByDay[today] || 0} de ${core.DAILY_GOAL}`],
    ['Respuestas hoy', queue.answersByDay[today] || 0],
    ['Palabras en la lista', words.length],
    ['Palabras empezadas', core.startedCount(queue)],
    ['Con 3+ aciertos seguidos', core.countStreakAtLeast(queue, 3)],
    ['Con 5+ aciertos seguidos', core.countStreakAtLeast(queue, 5)],
  ];
  $('stats-list').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('stats').showModal();
}

function exportProgress() {
  const blob = new Blob([JSON.stringify(queue)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `intensivo-progreso-${core.dayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importProgress(file) {
  try {
    const q = JSON.parse(await file.text());
    if (!Array.isArray(q.order) || typeof q.progress !== 'object') throw new Error('formato');
    queue = core.sync({ newWordsByDay: {}, answersByDay: {}, ...q }, words.map((w) => w.id));
    saveQueue();
    $('stats').close();
    showCurrent();
  } catch (e) {
    alert('Ese archivo no es una copia válida del progreso.');
  }
}

function resetProgress() {
  if (!confirm('¿Borrar todo el progreso?')) return;
  queue = core.newQueue(words.map((w) => w.id));
  saveQueue();
  $('stats').close();
  showCurrent();
}

// ---------- Inicio ----------

async function start() {
  $('next').addEventListener('click', showCurrent);
  $('open-stats').addEventListener('click', openStats);
  $('close-stats').addEventListener('click', () => $('stats').close());
  $('export').addEventListener('click', exportProgress);
  $('import').addEventListener('change', (e) => e.target.files[0] && importProgress(e.target.files[0]));
  $('reset').addEventListener('click', resetProgress);
  document.addEventListener('keydown', (e) => {
    if ($('stats').open) return;
    if (selected == null && ['1', '2', '3'].includes(e.key)) select(Number(e.key) - 1);
    else if (selected != null && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showCurrent(); }
  });

  try {
    const res = await fetch('words.json', { cache: 'no-cache' });
    words = core.decodeDeck(await res.json());
  } catch (e) {
    $('main').innerHTML = '<p class="empty">No se pudo cargar la lista de palabras.</p>';
    return;
  }
  indexById = new Map(words.map((w, i) => [w.id, i]));
  const saved = loadQueue();
  queue = saved ? core.sync(saved, words.map((w) => w.id)) : core.newQueue(words.map((w) => w.id));
  saveQueue();
  showCurrent();
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
