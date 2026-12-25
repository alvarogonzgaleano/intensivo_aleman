// Pantalla de Speaking: se oye una frase, se repite y se marcan las palabras que el navegador no ha reconocido.

import * as core from './core.js';
import * as logic from './speaking.js';

const MAX_SECONDS = 20;   // lo más que se escucha una frase
const SILENCE_MS = 2500;  // sin palabras nuevas, se da por terminada
const CLOSE_MS = 1500;    // lo que se espera a que el navegador cierre el micrófono
const MIN_PRESS_MS = 600; // un doble clic o una tecla mantenida no paran la escucha
const QUICK_MS = 1000;    // el navegador ha cortado sin dar tiempo a hablar
const MAX_CUTS = 4;
const ALTERNATIVES = 3;
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
const NOT_HEARD = 'No te he oído. Comprueba el micrófono y vuelve a intentarlo.';
const ERRORS = {
  'audio-capture': 'No encuentro ningún micrófono.',
  'not-allowed': 'El micrófono está bloqueado. Permítelo en los ajustes de este sitio, junto a la barra de direcciones.',
};
const FAILED = 'El reconocimiento de voz de este navegador no responde. Usa Google Chrome: Chromium, Brave y otros parecidos no suelen traerlo.';
const FATAL = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'start'];

/** `ui` trae lo que comparte la app: esc, german, speakButton, speak, silence y audioOn. `saved(deck, id, day)` guarda. */
export function createSpeaking(root, store, ui) {
  const { esc, german } = ui;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let phrases = new Map();
  let ids = [];
  let places = new Map();
  const recent = [];

  // result: { heard, words } del último intento; done: frase completa y ya anotada
  let card = null;
  let session = null; // reconocimiento en marcha

  const deck = () => store.state.decks[logic.DECK];

  function next() {
    // Una frase que se deja a medias cuenta como fallo; si no se ha intentado, solo se salta.
    if (card?.result && !card.done) save(false);
    stop();
    const list = logic.available(ids, recent);
    const id = core.nextId(deck(), list, (i) => places.get(list[i]));
    recent.push(id);
    card = { ...phrases.get(id), result: null, done: false, problem: '' };
    render();
    scrollTo(0, 0);
    if (ui.audioOn()) ui.speak(card.de);
  }

  function save(correct) {
    core.answer(deck(), ids, card.id, correct, store.device);
    ui.saved(logic.DECK, card.id, core.dayKey());
  }

  // ---------- Reconocimiento ----------

  /**
   * Escucha hasta que se dice la frase entera, hay un silencio después de hablar o se pulsa el botón. Los
   * navegadores cierran el micrófono por su cuenta en cualquier pausa: mientras no toque terminar, se vuelve a abrir.
   */
  function listen() {
    ui.silence(); // que el micrófono no oiga la grabación
    session = { rec: null, before: [], transcripts: [], error: '', opened: false, closing: false, cuts: 0, at: Date.now(), timers: {} };
    const mine = session;
    mine.timers.max = setTimeout(() => close(mine), MAX_SECONDS * 1000);
    card.problem = '';
    render();
    run(mine);
  }

  function run(mine) {
    if (session !== mine) return;
    if (mine.closing) { finish(mine); return; }
    const rec = new Recognition();
    const started = Date.now();
    let heard = false;
    mine.rec = rec;
    rec.lang = 'de-DE';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = ALTERNATIVES;
    rec.onaudiostart = () => { mine.opened = true; };
    rec.onresult = (e) => {
      if (session !== mine) return;
      heard = true;
      const results = [...e.results];
      mine.transcripts = Array.from({ length: ALTERNATIVES }, (_, k) =>
        [mine.before[k] || '', ...results.map((r) => r[Math.min(k, r.length - 1)].transcript)].join(' '));
      clearTimeout(mine.timers.silence);
      mine.timers.silence = setTimeout(() => close(mine), SILENCE_MS);
      if (logic.bestMatch(card.de, mine.transcripts).words.every((w) => w.ok)) close(mine);
    };
    rec.onerror = (e) => { mine.error = e.error; };
    rec.onend = () => {
      if (session !== mine || mine.rec !== rec) return;
      mine.before = mine.transcripts;
      if (!heard && Date.now() - started < QUICK_MS) mine.cuts += 1;
      if (mine.closing || FATAL.includes(mine.error) || mine.cuts >= MAX_CUTS) finish(mine);
      else mine.timers.again = setTimeout(() => run(mine), 200);
    };
    try { rec.start(); } catch (e) { console.error(e); mine.error = 'start'; finish(mine); }
  }

  /** Deja de escuchar y corrige con lo que se haya entendido. */
  function close(mine) {
    if (session !== mine || mine.closing) return;
    mine.closing = true;
    mine.timers.close = setTimeout(() => { finish(mine); mine.rec.abort(); }, CLOSE_MS);
    mine.rec.stop();
  }

  function problem({ error, opened, cuts }) {
    if (ERRORS[error]) return ERRORS[error];
    if (!navigator.onLine) return 'Sin conexión, este navegador no puede reconocer la voz.';
    if (FATAL.includes(error) || cuts >= MAX_CUTS || !opened) return `${FAILED} (${error || 'sin respuesta'})`;
    return NOT_HEARD;
  }

  function finish(mine) {
    if (session !== mine) return; // cancelado o ya terminado
    for (const t of Object.values(mine.timers)) clearTimeout(t);
    session = null;
    if (mine.transcripts.some((t) => t.trim())) {
      card.result = logic.bestMatch(card.de, mine.transcripts);
      if (card.result.words.every((w) => w.ok)) {
        card.done = true;
        save(true);
      }
    } else {
      card.problem = problem(mine);
    }
    render();
  }

  /** Cancela lo que se esté escuchando. */
  function stop() {
    if (!session) return;
    const { rec, timers } = session;
    session = null;
    for (const t of Object.values(timers)) clearTimeout(t);
    rec.abort();
  }

  // ---------- Pantalla ----------

  function render() {
    const { de, en, result, done, problem: warning } = card;
    const today = core.answeredOn(deck(), core.dayKey());
    const missed = result ? result.words.filter((w) => !w.ok).length : 0;
    const text = !result ? german(de)
      : result.words.map((w) => (w.ok ? german(w.text) : `<span class="unheard">${german(w.text)}</span>`)).join(' ');
    root.innerHTML = `
      <section class="prompt">
        <h1 class="phrase"><span lang="de">${text}</span>${ui.speakButton(de)}</h1>
        <p class="phrase-en" lang="en">${esc(en)}</p>
      </section>
      ${done ? '' : Recognition ? `<div class="mic-row">
        <button id="mic" class="primary${session ? ' listening' : ''}">${MIC}<span>${session ? 'Escuchando… Pulsa al terminar' : result ? 'Repetir' : 'Hablar'}</span></button>
      </div>` : '<p class="panel">Este navegador no reconoce la voz. Abre GoGoethe en Google Chrome para usar Speaking.</p>'}
      <div role="status">
        ${warning ? `<p class="panel mistakes">${esc(warning)}</p>` : ''}
        ${result && !session && !warning ? `<section class="panel">
          <p class="verdict ${done ? 'ok' : 'bad'}">${done ? 'Bien, se ha entendido todo.' : missed === 1 ? '1 palabra no reconocida' : `${missed} palabras no reconocidas`}</p>
          ${done ? '' : `<p>Se ha entendido: <span lang="de">${esc(result.heard.trim())}</span></p>`}
        </section>` : ''}
      </div>
      <div class="speaking-end">
        <span class="note">Frases hoy: ${today}</span>
        <button id="speaking-next" class="${done ? 'primary' : 'button-link'}">${result ? 'Siguiente' : 'Saltar'}</button>
      </div>
      ${Recognition && !result ? '<p class="note">El navegador pasa tu voz a texto y, según cuál uses, la envía a su servicio en internet. GoGoethe no la guarda.</p>' : ''}`;
    root.querySelector(done || !Recognition ? '#speaking-next' : '#mic').focus({ preventScroll: true });
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('#speaking-next')) next();
    else if (e.target.closest('#mic')) {
      if (!session) listen(); else if (Date.now() - session.at > MIN_PRESS_MS) close(session);
    }
  });

  return {
    setWords(words) {
      const list = logic.phrases(words);
      phrases = new Map(list.map((p) => [p.id, p]));
      ids = list.map((p) => p.id);
      places = new Map(ids.map((id, i) => [id, i + 1]));
    },
    open() { if (card) render(); else next(); },
    close: stop,
    /** El progreso se ha borrado o se ha cargado una copia. */
    restart() { stop(); card = null; if (!root.hidden) next(); },
    stats: () => [
      ['Frases de Speaking hoy', core.answeredOn(deck(), core.dayKey())],
      ['Frases de Speaking practicadas', `${core.startedCount(deck())} de ${ids.length.toLocaleString('es', { useGrouping: 'always' })}`],
    ],
  };
}
