// Pantallas de Verbs: la ficha que toca y la elección de tiempos.

import * as core from './core.js';
import * as logic from './verbs.js';

const STUDY_SECONDS = 5;
const TEXT_INPUT = 'type="text" lang="de" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';

/**
 * `ui` trae lo que comparte la app: esc, german (texto pulsable), speakButton, speak, preload, silence, audioOn,
 * word (palabra por id), header (redibuja la meta), login y signedOut. `saved(deck, id, day)` guarda una respuesta y
 * `changed()` avisa de que han cambiado los ajustes.
 */
export function createVerbs(root, store, ui) {
  const { esc, german } = ui;
  let verbs = null;
  let failed = false;
  let view = 'card';
  let queue = null;
  let queueKey = '';
  let timer = null;

  // phase: 'study' (se ve la conjugación) → 'write' → 'fix' (reescribir las falladas) → 'done'
  let card = null;

  const deck = () => store.state.decks[logic.DECK];
  const goals = () => store.state.settings.goals;
  const active = () => goals().tenses || {};
  const activeTenses = () => logic.TENSES.filter((t) => Object.hasOwn(active(), t.id));

  function currentQueue() {
    const key = JSON.stringify(active());
    if (!queue || key !== queueKey) { queue = logic.buildQueue(verbs, active()); queueKey = key; }
    return queue;
  }

  // ---------- Ficha ----------

  function nextCard() {
    const { ids, start, byId } = currentQueue();
    const { verb, tense, id } = byId.get(core.nextId(deck(), ids, start));
    const study = logic.showsFirst(deck().cards[id]);
    card = { id, verb, tense, rows: logic.conjugate(verb, tense), phase: study ? 'study' : 'write', given: [], marks: null, fixed: [] };
    ui.silence();
    if (ui.audioOn()) ui.preload(sentence().de);
    render();
    scrollTo(0, 0);
    if (study) { countdown(STUDY_SECONDS); root.querySelector('.primary').focus({ preventScroll: true }); } else focusFirst();
  }

  function countdown(left) {
    clearTimeout(timer);
    if (card?.phase !== 'study') return;
    const label = root.querySelector('#seconds');
    if (label) label.textContent = left;
    // Con la app en segundo plano o un cuadro abierto no corre el tiempo.
    const paused = root.hidden || document.hidden || document.querySelector('dialog[open]');
    timer = setTimeout(() => (left > 1 || paused ? countdown(paused ? left : left - 1) : write()), 1000);
  }

  function write() {
    clearTimeout(timer);
    card.phase = 'write';
    render();
    focusFirst();
  }

  function focusFirst() {
    root.querySelector('input')?.focus({ preventScroll: true });
  }

  function check() {
    card.marks = card.rows.map((row, i) => logic.checkRow(row, card.given[i]));
    card.correct = card.marks.every(Boolean);
    const { ids, start } = currentQueue();
    const day = core.dayKey();
    const before = core.answeredOn(deck(), day);
    card.space = core.answer(deck(), ids, card.id, card.correct, store.device, new Date(), start);
    card.goalReached = before < goals().verbs && before + 1 >= goals().verbs;
    ui.saved(logic.DECK, card.id, day);
    const { de } = sentence();
    if (ui.audioOn() && de) ui.speak(de);
    card.phase = card.correct ? 'done' : 'fix';
    render();
    ui.header();
    afterAnswer();
  }

  function afterAnswer() {
    if (card.phase === 'done') root.querySelector('#verbs-next').focus({ preventScroll: true }); else focusFirst();
    root.querySelector(card.phase === 'done' ? '#verbs-result' : 'input')?.scrollIntoView({ block: 'nearest' });
  }

  function submit() {
    if (card.phase === 'study') return write();
    const inputs = [...root.querySelectorAll('[data-row]')];
    const values = card.phase === 'write' ? card.given : card.fixed;
    for (const input of inputs) values[input.dataset.row] = input.value;
    if (card.phase === 'write') return check();
    const wrong = inputs.find((i) => !logic.checkRow(card.rows[i.dataset.row], i.value));
    for (const i of inputs) i.classList.toggle('bad-input', !logic.checkRow(card.rows[i.dataset.row], i.value));
    if (wrong) { wrong.focus(); wrong.select(); return undefined; }
    card.phase = 'done';
    render();
    return afterAnswer();
  }

  /** Oración de la palabra, con su traducción. */
  function sentence() {
    const w = ui.word(card.verb.id);
    return w ? { de: w.sentence_de, en: w.translations_en[0], word: w } : { de: card.verb.sentence_de, en: card.verb.translation_en };
  }

  function rowHtml(row, i) {
    const [main, ...others] = row.forms;
    const solution = `<b lang="de">${esc(main)}</b>${others.length && card.phase !== 'study' ? ` <small lang="de">${esc(others.slice(0, 3).join(', '))}</small>` : ''}`;
    const label = `<span class="person" lang="de">${esc(row.label)}</span>`;
    const input = (value, name) => `<input ${TEXT_INPUT} data-row="${i}" value="${esc(value ?? '')}" aria-label="${esc(name)}" enterkeyhint="next">`;
    if (card.phase === 'study') return `<li>${label}<span>${solution}</span></li>`;
    if (card.phase === 'write') return `<li>${label}${input(card.given[i], row.label)}</li>`;
    if (card.marks[i]) return `<li class="right">${label}<span>${solution}</span></li>`;
    const typed = `<s lang="de">${esc(card.given[i]?.trim() || '(vacío)')}</s>`;
    return `<li class="missed">${label}<span>${typed} ${solution}</span>
      ${card.phase === 'fix' ? input(card.fixed[i], `${row.label}: escríbela otra vez`) : ''}</li>`;
  }

  function renderCard() {
    const { verb, tense, phase } = card;
    const { de, en, word } = sentence();
    const name = logic.infinitive(verb);
    const buttons = {
      study: '<button class="primary">Escribir ya</button>',
      write: `${umlauts()}<button class="primary">Comprobar</button>`,
      fix: `${umlauts()}<button class="primary">Continuar</button>`,
      done: '',
    }[phase];
    const hint = {
      study: `Memorízala. La escribes en <span id="seconds">${STUDY_SECONDS}</span> s.`,
      write: 'Escribe todas las formas.',
      fix: 'Cuenta como fallo. Escribe otra vez las formas que has fallado.',
      done: '',
    }[phase];
    root.innerHTML = `
      <p class="tense-link"><a href="#verbs/tiempos">Tiempos activos: ${activeTenses().length}</a></p>
      <section class="prompt">
        <h1 class="definition" lang="de">${word ? `<button class="w" data-word="${esc(word.id)}">${esc(name)}</button>` : esc(name)}</h1>
        <p class="verb-en" ><span lang="en">${esc(verb.en)}</span> <span class="level">${verb.level}</span></p>
        <p class="tense"><b lang="de">${esc(tense.name)}</b></p>
      </section>
      <form id="verb-form" class="panel">
        ${hint ? `<p class="note" ${phase === 'fix' ? 'role="status"' : ''}>${hint}</p>` : `
          <div id="verbs-result" class="reveal-head" role="status">
            <span class="verdict ${card.correct ? 'ok' : 'bad'}">${card.correct ? 'Bien' : 'Fallo corregido'}</span>
            <span class="note">Aciertos seguidos: ${deck().cards[card.id]?.hits ?? 0}. Space: ${card.space}.</span></div>`}
        <ul class="forms ${tense.form === 'infinite' ? 'long-labels' : ''}">${card.rows.map(rowHtml).join('')}</ul>
        ${buttons ? `<div class="form-end">${buttons}</div>` : `
          ${de ? `<div class="verb-sentence"><div><span lang="de">${german(de, word)}</span><small lang="en">${esc(en)}</small></div>${ui.speakButton(de)}</div>` : ''}
          ${card.goalReached ? '<p class="goal-done">Meta de hoy cumplida. Puedes seguir si quieres.</p>' : ''}
          ${store.failed ? '<p class="mistakes">Este navegador no deja guardar el progreso. Guarda una copia en Ajustes.</p>' : ''}
          <button type="button" id="verbs-next" class="primary wide">Siguiente</button>`}
      </form>`;
  }

  const umlauts = () => `<span class="umlauts">${[...'äöü'].map((c) => `<button type="button" data-letter="${c}" tabindex="-1">${c}</button>`).join('')}</span>`;

  // ---------- Meta y tiempos ----------

  function renderWelcome() {
    root.innerHTML = `
      <form id="verbs-welcome" class="panel welcome">
        <h1>¿Cuántas fichas de verbos quieres hacer al día?</h1>
        <p>Cada ficha es un verbo en un tiempo, y escribes todas sus personas. Empiezas con el Präsens; después activas tú los demás tiempos.</p>
        <div class="presets">${[10, 20, 40].map((n) => `<button type="button" data-goal="${n}">${n}</button>`).join('')}</div>
        <div class="fields">
          <label class="field">Otra cifra<input name="goal" type="number" inputmode="numeric" min="1" max="2000" required></label>
          <button class="primary">Empezar</button>
        </div>
        ${ui.signedOut() ? '<p class="note"><button type="button" class="link" data-login>Ya tengo usuario</button></p>' : ''}
      </form>`;
  }

  function setGoal(n) {
    if (!Number.isInteger(n) || n < 1 || n > 2000) return false;
    store.setGoal(logic.DECK, n);
    if (!Object.keys(active()).length) store.setTenses({ praesens: 1 });
    ui.changed();
    if (!root.hidden && !card) render();
    return true;
  }

  function toggle(id, on) {
    const tenses = { ...active() };
    if (on) tenses[id] = logic.entryPoint(verbs, logic.tenseById.get(id), deck(), currentQueue());
    else delete tenses[id];
    store.setTenses(tenses);
    if (card && !Object.hasOwn(tenses, card.tense.id)) card = null;
    ui.changed();
    renderTenses();
    root.querySelector(`[data-tense="${id}"]`)?.focus({ preventScroll: true });
  }

  const machen = () => verbs.find((v) => v.verb === 'machen');
  function example(tense) {
    const row = logic.conjugate(machen(), tense)[tense.form === 'imperative' ? 0 : tense.form === 'infinite' ? 0 : 2];
    return tense.form === 'imperative' ? `${row.forms[0]}!` : tense.form === 'infinite' ? 'zu machen, gemacht' : `es ${row.forms[0]}`;
  }

  function renderTenses() {
    const count = activeTenses().length;
    root.innerHTML = `
      <p><a class="back" href="#verbs">Verbs</a></p>
      <h1 class="page-title">Tiempos</h1>
      <p class="note">Activa los que quieras practicar. Sus fichas se mezclan en la cola y los verbos entran de A1 a C1, del más usado al menos usado. Si desactivas un tiempo, su progreso se conserva.</p>
      ${count ? '' : '<p class="mistakes">Activa al menos un tiempo para practicar.</p>'}
      ${logic.LEVELS.map((level) => `
        <section class="block"><h2>${level}</h2>
          <ul class="tenses">${logic.TENSES.filter((t) => t.level === level).map(tenseRow).join('')}</ul></section>`).join('')}`;
  }

  function tenseRow(t) {
    const { total, started, known } = logic.tenseProgress(verbs, t, deck());
    const progress = started ? `${started} de ${total} verbos empezados, ${known} con 3 aciertos seguidos o más` : `${total} verbos`;
    return `<li><label class="row"><span><span lang="de">${esc(t.name)}</span>
      <small><span lang="de">${esc(example(t))}</span><br>${progress}</small></span>
      <input type="checkbox" class="switch" data-tense="${t.id}" ${Object.hasOwn(active(), t.id) ? 'checked' : ''}></label></li>`;
  }

  // ---------- Eventos ----------

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.goal) setGoal(Number(b.dataset.goal));
    else if ('login' in b.dataset) ui.login();
    else if (b.id === 'verbs-next') nextCard();
    else if (b.dataset.letter) {
      const input = root.querySelector('[data-row]:focus') || root.querySelector('[data-row]');
      input.focus();
      input.setRangeText(b.dataset.letter, input.selectionStart, input.selectionEnd, 'end');
    }
  });
  root.addEventListener('mousedown', (e) => { if (e.target.closest('[data-letter]')) e.preventDefault(); });
  // Intro pasa a la siguiente casilla vacía; si no queda ninguna, corrige.
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-row]') || e.isComposing) return;
    const inputs = [...root.querySelectorAll('[data-row]')];
    const next = inputs.slice(inputs.indexOf(e.target) + 1).find((i) => !i.value.trim());
    if (next) { e.preventDefault(); next.focus(); }
  });
  root.addEventListener('change', (e) => { if (e.target.dataset.tense) toggle(e.target.dataset.tense, e.target.checked); });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'verbs-welcome') setGoal(Number(e.target.goal.value));
    else if (card && card.phase !== 'done') submit();
  });

  // ---------- Entrada ----------

  function render() {
    if (failed) { root.innerHTML = '<p class="empty">No se pudo cargar la lista de verbos. Comprueba la conexión y vuelve a abrir la app.</p>'; return; }
    if (!verbs) { root.innerHTML = '<p class="empty">Cargando verbos…</p>'; return; }
    if (view === 'tenses') renderTenses();
    else if (!goals().verbs) { card = null; renderWelcome(); }
    else if (!activeTenses().length) { card = null; renderTenses(); }
    else if (!card) nextCard();
    else renderCard();
  }

  let shown = '';
  const progressKey = () => `${store.owner}/${store.state.epoch}`;

  return {
    /** Muestra `#verbs` o `#verbs/tiempos`. Lo escrito a medias se conserva al volver. */
    open(hash) {
      keepTyped();
      view = hash.split('/')[1] === 'tiempos' ? 'tenses' : 'card';
      shown ||= progressKey();
      render();
      if (view === 'card' && card?.phase === 'study') countdown(STUDY_SECONDS);
      scrollTo(0, 0);
    },
    setVerbs(json) {
      verbs = json && logic.decodeVerbs(json);
      failed = !verbs;
      if (!root.hidden) render();
    },
    /** El progreso ha cambiado por la sincronización: no se toca la ficha que se está contestando. */
    refresh() {
      const sameOwner = shown === progressKey();
      shown = progressKey();
      if (card && (!sameOwner || !Object.hasOwn(active(), card.tense.id)) && card.phase !== 'write') card = null;
      if (root.hidden || !verbs) return;
      if (view === 'tenses') renderTenses();
      else if (!card && !(root.querySelector('#verbs-welcome') && !goals().verbs)) render();
    },
    /** Se ha borrado o cargado progreso desde Ajustes. */
    restart() { card = null; if (!root.hidden) render(); },
    setGoal,
    stats() {
      if (!verbs) return [];
      const d = deck();
      const today = core.dayKey();
      return [
        ['Fichas de Verbs hoy', goals().verbs ? `${core.answeredOn(d, today)} de ${goals().verbs}` : core.answeredOn(d, today)],
        ['Fichas de Verbs nuevas hoy', core.newOn(d, today)],
        ['Fichas de Verbs empezadas', goals().verbs ? `${currentQueue().ids.filter((id) => d.cards[id]).length} de ${currentQueue().ids.length} activas` : 0],
      ];
    },
  };

  function keepTyped() {
    if (!card) return;
    for (const input of root.querySelectorAll('[data-row]')) (card.phase === 'write' ? card.given : card.fixed)[input.dataset.row] = input.value;
  }
}
