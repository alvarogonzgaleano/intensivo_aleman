// Pantalla de Speaking: se oye una frase, se repite y se marcan las palabras que el navegador no ha reconocido.

import * as core from './core.js';
import * as logic from './speaking.js';

const MAX_SECONDS = 20; // por si el navegador se queda escuchando sin avisar
const ALTERNATIVES = 3;
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
const NOT_HEARD = 'No te he oído. Comprueba el micrófono y vuelve a intentarlo.';
const ERRORS = {
  'no-speech': NOT_HEARD,
  'audio-capture': 'No encuentro ningún micrófono.',
  'not-allowed': 'El micrófono está bloqueado. Permítelo en los ajustes de este sitio, junto a la barra de direcciones.',
  network: 'El navegador no ha podido reconocer la voz. Comprueba la conexión o prueba con Chrome.',
};
const FAILED = 'Este navegador no ha podido reconocer alemán. Prueba con Chrome.';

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

  function listen() {
    ui.silence(); // que el micrófono no oiga la grabación
    const rec = new Recognition();
    const mine = { rec, transcripts: [], error: '', timer: null };
    rec.lang = 'de-DE';
    rec.maxAlternatives = ALTERNATIVES;
    rec.onresult = (e) => {
      const results = [...e.results];
      mine.transcripts = Array.from({ length: ALTERNATIVES }, (_, k) =>
        results.map((r) => r[Math.min(k, r.length - 1)].transcript).join(' '));
    };
    rec.onerror = (e) => { mine.error = e.error; };
    rec.onend = () => finish(mine);
    mine.timer = setTimeout(() => { finish(mine); rec.abort(); }, MAX_SECONDS * 1000);
    session = mine;
    card.problem = '';
    try { rec.start(); } catch (e) { console.error(e); mine.error = 'start'; finish(mine); return; }
    render();
  }

  function finish(mine) {
    if (session !== mine) return; // cancelado o ya terminado
    clearTimeout(mine.timer);
    session = null;
    if (mine.transcripts.some((t) => t.trim())) {
      card.result = logic.bestMatch(card.de, mine.transcripts);
      if (card.result.words.every((w) => w.ok)) {
        card.done = true;
        save(true);
      }
    } else {
      card.problem = mine.error ? ERRORS[mine.error] || FAILED : NOT_HEARD;
    }
    render();
  }

  /** Cancela lo que se esté escuchando. */
  function stop() {
    if (!session) return;
    const { rec, timer } = session;
    session = null;
    clearTimeout(timer);
    rec.abort();
  }

  // ---------- Pantalla ----------

  function render() {
    const { de, en, result, done, problem } = card;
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
      </div>` : '<p class="panel">Este navegador no reconoce la voz. Abre GoGoethe en Chrome para usar Speaking.</p>'}
      <div role="status">
        ${problem ? `<p class="panel mistakes">${problem}</p>` : ''}
        ${result && !session && !problem ? `<section class="panel">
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
      if (session) session.rec.stop(); else listen();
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
