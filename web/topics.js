// Pantallas de Syntax y Theory: lista de temas, página de cada tema y ejercicios. Todo el texto va en alemán.

import * as logic from './exercises.js';
import { dayKey } from './core.js';

const SESSIONS_KEY = 'gogoethe-topic-sessions';
const PARTS = { syntax: 'Syntax', theory: 'Theory' };
const TASKS = {
  order: 'Ordne die Wörter.',
  blocks: 'Ordne die Satzteile.',
  conjugate: 'Ergänze das Verb.',
  wrong: 'Welcher Satz ist falsch?',
  translate: 'Übersetze ins Deutsche.',
  transform: 'Schreib den Satz neu.',
  gap: 'Ergänze die Lücke.',
  match: 'Was passt zusammen?',
  classify: 'Ordne zu.',
};
const TEXT_INPUT = 'type="text" lang="de" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';

const shuffled = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

/**
 * `ui` trae lo que comparte la app: esc, german (texto pulsable), speakButton, speak y audioOn.
 * `saved(deck, id)` guarda y sincroniza el progreso.
 */
export function createTopics(root, store, { esc, german, speakButton, speak, audioOn, saved }) {
  let topics = null;
  let failed = false;
  let route = { part: 'syntax', id: null, view: 'list' };
  let run = null; // ejercicios en curso

  const deck = () => store.state.decks[logic.DECK];
  const byPart = (part) => topics.filter((t) => t.part === part);
  const find = (id) => topics.find((t) => t.id === id);

  // ---------- Sesiones a medias (en este aparato) ----------

  const owner = () => `${store.owner}/${store.state.epoch}`;
  function readSessions() {
    try {
      const all = JSON.parse(localStorage.getItem(SESSIONS_KEY));
      return all?.owner === owner() ? all.topics : {};
    } catch { return {}; }
  }
  function saveSession(id, session) {
    const all = readSessions();
    if (session) all[id] = session; else delete all[id];
    try { localStorage.setItem(SESSIONS_KEY, JSON.stringify({ owner: owner(), topics: all })); } catch { /* dura hasta cerrar */ }
  }
  function openSession(topic) {
    const s = readSessions()[topic.id];
    return logic.validSession(s, topic.exercises.length) ? s : null;
  }

  // ---------- Lista ----------

  function renderList() {
    const list = byPart(route.part);
    const next = logic.suggested(list, deck());
    const done = list.filter((t) => logic.passed(deck(), t.id)).length;
    const blocks = [...new Set(list.map((t) => t.block))];
    root.innerHTML = `
      <div class="topics-head">
        <h1>${PARTS[route.part]}</h1>
        <p class="note">${done} von ${list.length} Themen bestanden</p>
      </div>
      ${next ? `<a class="panel next-topic" href="#${route.part}/${next.id}">
        <small>Als Nächstes</small><b>${esc(next.title)}</b><span class="level">${next.level}</span></a>` : ''}
      ${done ? `<p class="mixed"><a class="button-link" href="#${route.part}/mix">Gemischte Wiederholung</a></p>` : ''}
      ${blocks.map((block) => `
        <section class="block"><h2>${esc(block)}</h2>
          <ul>${list.filter((t) => t.block === block).map(row).join('')}</ul></section>`).join('')}`;
  }

  function row(t) {
    const card = deck().cards[t.id];
    const state = openSession(t) ? 'angefangen'
      : !card ? '' : logic.passed(deck(), t.id) ? `<span class="ok">bestanden · ${card.hits} %</span>` : `${card.hits} %`;
    return `<li><a href="#${t.part}/${t.id}"><span class="topic-title">${esc(t.title)}</span>
      <span class="topic-state">${state}</span><span class="level">${t.level}</span></a></li>`;
  }

  // ---------- Página del tema ----------

  function renderTopic(t) {
    const card = deck().cards[t.id];
    const open = openSession(t);
    const cell = (tag, text) => `<${tag}>${german(text)}</${tag}>`;
    root.innerHTML = `
      <p><a class="back" href="#${t.part}">${PARTS[t.part]}</a></p>
      <article lang="de">
        <h1>${german(t.title)} <span class="level">${t.level}</span></h1>
        <p class="rule">${german(t.rule)}</p>
        <div class="table-wrap"><table>
          <thead><tr>${t.table.head.map((h) => cell('th', h)).join('')}</tr></thead>
          <tbody>${t.table.rows.map((r) => `<tr>${r.map((c) => cell('td', c)).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <h2>Beispiele</h2>
        <ul class="examples">${t.examples.map((e) => `<li><span>${german(e)}</span>${speakButton(e)}</li>`).join('')}</ul>
        <h2>Achtung!</h2>
        ${t.achtung.map((a) => `<div class="achtung">
          <p><s>${german(a.wrong)}</s></p><p><b>${german(a.right)}</b></p><p>${german(a.note)}</p></div>`).join('')}
      </article>
      <div class="start">
        ${card ? `<p class="note">Bestes Ergebnis: ${card.hits} %. ${logic.passed(deck(), t.id) ? 'Bestanden.' : `Zum Bestehen brauchst du ${logic.PASS} %.`}</p>` : ''}
        <a class="primary" href="#${t.part}/${t.id}/ueben">${open ? `Weitermachen (noch ${open.queue.length})` : `${t.exercises.length} Übungen beginnen`}</a>
      </div>`;
  }

  // ---------- Ejercicios ----------

  function startTopic(t) {
    run = { key: `${t.id}`, topic: t, exercises: t.exercises.map((ex) => ({ topic: t, ex })), session: openSession(t) || logic.newSession(t.exercises.length) };
    load();
  }

  function startMix(part) {
    const exercises = logic.mixed(byPart(part), deck());
    if (!exercises.length) { location.hash = `#${part}`; return; }
    run = { key: `mix-${part}`, topic: null, exercises, session: logic.newSession(exercises.length) };
    load();
  }

  /** Prepara el ejercicio que toca. */
  function load() {
    const item = run.exercises[run.session.queue[0]];
    run.ex = item?.ex ?? null;
    run.from = item?.topic ?? null;
    run.result = null;
    if (!run.ex) return renderEnd();
    const { type } = run.ex;
    run.given = type === 'classify' ? {} : [];
    if (type === 'match') run.pool = shuffled(run.ex.pairs.map(([, right]) => right));
    if (type === 'classify') run.pool = shuffled(run.ex.groups.flatMap((g) => g.items));
    renderExercise();
    scrollTo(0, 0);
    root.querySelector('input')?.focus({ preventScroll: true });
  }

  function renderExercise() {
    const { ex, result, session } = run;
    const solved = session.total - session.queue.length;
    root.innerHTML = `
      <div class="run-head">
        <a class="back" href="#${route.part}${run.topic ? `/${run.topic.id}` : ''}">${esc(run.topic ? run.topic.title : 'Gemischte Wiederholung')}</a>
        <span class="note">${solved} von ${session.total}</span>
      </div>
      <div class="bar" role="progressbar" aria-label="Übungen" aria-valuemin="0" aria-valuemax="${session.total}" aria-valuenow="${solved}">
        <div class="bar-fill" style="width:${(solved / session.total) * 100}%"></div></div>
      <form id="exercise" lang="de" class="exercise ${result ? 'answered' : ''}">
        ${run.topic ? '' : `<p class="note">${esc(run.from.title)}</p>`}
        <h1 class="task">${TASKS[ex.type]}</h1>
        ${BODY[ex.type](ex, result)}
        ${result ? feedback(ex, result) : `<div class="form-end">${needsUmlauts(ex) ? umlauts() : ''}${needsCheck(ex) ? '<button class="primary" id="check">Prüfen</button>' : ''}</div>`}
      </form>`;
  }

  const needsUmlauts = (ex) => ['translate', 'transform', 'conjugate'].includes(ex.type) || (ex.type === 'gap' && !ex.options);
  const needsCheck = (ex) => ex.type !== 'wrong' && !(ex.type === 'gap' && ex.options);
  const umlauts = () => `<span class="umlauts">${[...'äöü'].map((c) => `<button type="button" data-letter="${c}" tabindex="-1">${c}</button>`).join('')}</span>`;

  /** Fichas para ordenar: arriba lo colocado, abajo lo que queda. */
  function tiles(all, given, end) {
    const left = all.map((text, i) => ({ text, i })).filter(({ i }) => !given.includes(i));
    return `
      <div class="line" aria-label="Dein Satz">${given.map((i) => `<button type="button" class="tile" data-take="${i}">${esc(all[i])}</button>`).join('')}<span>${given.length ? esc(end) : ''}</span></div>
      <div class="tiles">${left.map(({ text, i }) => `<button type="button" class="tile" data-put="${i}">${esc(text)}</button>`).join('')}</div>`;
  }

  function gapText(ex, result) {
    let i = 0;
    return `<p class="sentence">${ex.text.split('___').map((part, n, parts) => {
      if (n === parts.length - 1) return german(part);
      const value = run.given[i] ?? '';
      const mark = result ? (result.marks[i] ? 'correct' : 'wrong') : '';
      i += 1;
      const slot = result || ex.options
        ? `<span class="slot ${mark}">${esc(value) || '&nbsp;'}</span>`
        : `<input class="gap" ${TEXT_INPUT} data-gap="${i - 1}" value="${esc(value)}" aria-label="Lücke ${i}">`;
      return german(part) + slot;
    }).join('')}</p>`;
  }

  function options(list, result, correct) {
    return `<div class="options">${list.map((text, i) => {
      if (!result) return `<button type="button" class="option" data-choose="${i}"><span class="key">${i + 1}</span><span>${esc(text)}</span></button>`;
      const cls = i === correct ? 'correct' : i === run.choice ? 'wrong' : '';
      return `<div class="option ${cls}"><span class="key">${i + 1}</span><span>${german(text)}</span></div>`;
    }).join('')}</div>`;
  }

  const sentenceInput = (result) => (result
    ? `<p class="typed ${result.correct ? 'correct' : 'wrong'}">${esc(run.given[0]) || '&nbsp;'}</p>`
    : `<input class="answer" ${TEXT_INPUT} data-gap="0" value="${esc(run.given[0] ?? '')}" aria-label="Deine Antwort">`);

  const order = (ex, result) => (result
    ? `<p class="typed ${result.correct ? 'correct' : 'wrong'}">${esc(run.given.map((i) => ex.words[i]).join(' '))}${esc(ex.end)}</p>`
    : tiles(ex.words, run.given, ex.end));

  const BODY = {
    order,
    blocks: order,
    conjugate: (ex, result) => `<p class="hint">${german(ex.verb)} · ${german(ex.tense)}</p>${gapText(ex, result)}`,
    gap: (ex, result) => gapText(ex, result) + (ex.options ? options(ex.options, result, ex.options.findIndex((o) => ex.answers[0].includes(o))) : ''),
    wrong: (ex, result) => options(ex.options, result, ex.wrong),
    translate: (ex, result) => `<p class="sentence" lang="en">${esc(ex.en)}</p>${sentenceInput(result)}`,
    transform: (ex, result) => `<p class="sentence">${german(ex.text)}</p><p class="hint">${german(ex.task)}</p>${sentenceInput(result)}`,
    match: (ex, result) => `
      <ul class="pairs">${ex.pairs.map(([left, right], i) => {
        const value = run.given[i];
        const slot = result
          ? `<span class="slot ${result.marks[i] ? 'correct' : 'wrong'}">${esc(value)}</span>${result.marks[i] ? '' : `<b>${esc(right)}</b>`}`
          : `<button type="button" class="tile slot ${value ? '' : 'blank'}" data-clear="${i}" ${value ? '' : 'disabled'}>${esc(value ?? '')}</button>`;
        return `<li><span>${german(left)}</span><span>${slot}</span></li>`;
      }).join('')}</ul>
      ${result ? '' : `<div class="tiles">${run.pool.filter((r) => !run.given.includes(r)).map((r) => `<button type="button" class="tile" data-pair="${esc(r)}">${esc(r)}</button>`).join('')}</div>`}`,
    classify: (ex, result) => `
      <ul class="groups">${run.pool.map((item) => {
        const right = ex.groups.find((g) => g.items.includes(item)).name;
        const choices = ex.groups.map(({ name }) => {
          const on = run.given[item] === name;
          const cls = result ? (name === right ? 'correct' : on ? 'wrong' : '') : on ? 'on' : '';
          return `<button type="button" class="${cls}" aria-pressed="${on}" ${result ? 'disabled' : ''} data-item="${esc(item)}" data-group="${esc(name)}">${esc(name)}</button>`;
        }).join('');
        return `<li><span>${german(item)}</span><span class="segment">${choices}</span></li>`;
      }).join('')}</ul>`,
  };

  function feedback(ex, result) {
    const others = (ex.type === 'translate' || ex.type === 'transform' || ex.type === 'order' || ex.type === 'blocks')
      ? ex.answers.filter((a) => a !== result.solution).slice(0, 3) : [];
    const sentence = logic.spoken(ex, result);
    return `
      <section class="panel result" role="status">
        <div class="reveal-head"><span class="verdict ${result.correct ? 'ok' : 'bad'}">${result.correct ? 'Richtig' : 'Falsch'}</span>
          ${sentence ? speakButton(sentence) : ''}</div>
        ${result.solution ? `<p class="solution">${german(result.solution)}</p>` : ''}
        ${result.spelling ? '<p class="spelling">Achte auf die Groß- und Kleinschreibung.</p>' : ''}
        ${ex.note ? `<p>${german(ex.note)}</p>` : ''}
        ${others.length ? `<p class="note">Auch richtig: ${others.map((a) => german(a)).join(' / ')}</p>` : ''}
        ${result.correct ? '' : '<p class="note">Diese Übung kommt am Ende noch einmal.</p>'}
      </section>
      <button class="primary wide" id="continue">Weiter</button>`;
  }

  function answer(given) {
    const { ex } = run;
    run.result = logic.check(ex, given);
    logic.countAnswer(deck(), store.device);
    logic.advance(run.session, run.result.correct);
    if (run.topic && run.session.queue.length) saveSession(run.topic.id, run.session);
    if (run.topic && !run.session.queue.length) {
      saveSession(run.topic.id, null);
      logic.finishTopic(deck(), run.topic.id, logic.percent(run.session), store.device);
    }
    saved(logic.DECK, run.topic?.id ?? run.from.id, dayKey());
    const sentence = logic.spoken(ex, run.result);
    if (sentence && audioOn()) speak(sentence);
    renderExercise();
    root.querySelector('#continue').focus({ preventScroll: true });
    root.querySelector('.result').scrollIntoView({ block: 'nearest' });
  }

  function submit() {
    const { ex, given } = run;
    if (run.result) return load();
    for (const input of root.querySelectorAll('[data-gap]')) given[input.dataset.gap] = input.value;
    // Intro en un hueco pasa al siguiente vacío. Sin contestar no se corrige.
    const empty = [...root.querySelectorAll('[data-gap]')].find((i) => !i.value.trim());
    if (empty) return empty.focus();
    switch (ex.type) {
      case 'order':
      case 'blocks': return given.length === ex.words.length && answer(given.map((i) => ex.words[i]));
      case 'match': return ex.pairs.every((_, i) => given[i]) && answer(given);
      case 'classify': return run.pool.every((item) => given[item]) && answer(given);
      case 'translate':
      case 'transform': return answer(given[0]);
      default: return needsCheck(ex) && answer(given);
    }
  }

  function choose(i) {
    const { ex } = run;
    run.choice = i;
    if (ex.type === 'gap') { run.given = [ex.options[i]]; answer(run.given); } else answer(i);
  }

  function renderEnd() {
    const score = logic.percent(run.session);
    const ok = score >= logic.PASS;
    const t = run.topic;
    const right = Object.values(run.session.first).filter(Boolean).length;
    const next = t && logic.suggested(byPart(t.part), deck());
    root.innerHTML = `
      <section class="panel end" lang="de">
        <h1>${t ? (ok ? 'Thema bestanden' : 'Noch nicht bestanden') : 'Wiederholung fertig'}</h1>
        <p>${right} von ${run.session.total} beim ersten Versuch richtig (${score} %).</p>
        ${t && !ok ? `<p>Zum Bestehen brauchst du ${logic.PASS} %. Lies die Regel noch einmal und versuch es wieder.</p>` : ''}
        ${store.failed ? '<p class="mistakes">Der Browser kann den Fortschritt nicht speichern.</p>' : ''}
        <div class="buttons">
          ${t && !ok ? `<a class="primary" href="#${t.part}/${t.id}">Zur Regel</a>`
            : next && next.id !== t.id ? `<a class="primary" href="#${next.part}/${next.id}">${esc(next.title)}</a>` : ''}
          <a class="button-link" href="#${route.part}">Alle Themen</a>
        </div>
      </section>`;
    run = null;
    scrollTo(0, 0);
  }

  // ---------- Eventos ----------

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !run || b.disabled) return;
    const d = b.dataset;
    if (d.letter) {
      const input = root.querySelector('[data-gap]:focus') || root.querySelector('[data-gap]');
      input.focus();
      input.setRangeText(d.letter, input.selectionStart, input.selectionEnd, 'end');
      return;
    }
    if (run.result) return;
    if (d.choose) return choose(Number(d.choose));
    if (d.put) run.given.push(Number(d.put));
    else if (d.take) run.given = run.given.filter((i) => i !== Number(d.take));
    else if (d.pair) run.given[run.ex.pairs.findIndex((_, i) => !run.given[i])] = d.pair;
    else if (d.clear) run.given[d.clear] = undefined;
    else if (d.item) run.given[d.item] = d.group;
    else return;
    const again = d.item && `[data-item="${CSS.escape(d.item)}"][data-group="${CSS.escape(d.group)}"]`;
    renderExercise();
    (again ? root.querySelector(again) : root.querySelector('.tiles button') || root.querySelector('#check'))?.focus({ preventScroll: true });
  });
  root.addEventListener('mousedown', (e) => { if (e.target.closest('[data-letter]')) e.preventDefault(); });
  root.addEventListener('submit', (e) => { e.preventDefault(); if (run) submit(); });
  document.addEventListener('keydown', (e) => {
    if (root.hidden || !run || run.result || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches('input') || document.querySelector('dialog[open]')) return;
    const option = root.querySelector(`[data-choose="${Number(e.key) - 1}"]`);
    if (option) { e.preventDefault(); option.click(); }
  });

  // ---------- Entrada ----------

  function render() {
    if (failed) { root.innerHTML = '<p class="empty">No se pudieron cargar los temas. Comprueba la conexión y vuelve a abrir la app.</p>'; return; }
    if (!topics) { root.innerHTML = '<p class="empty">Cargando temas…</p>'; return; }
    const t = route.id && find(route.id);
    if (route.view === 'mix') startMix(route.part);
    else if (t && route.view === 'run') startTopic(t);
    else { run = null; if (t) renderTopic(t); else renderList(); }
  }

  return {
    /** Muestra la dirección `#syntax`, `#syntax/S01`, `#syntax/S01/ueben` o `#syntax/mix`. */
    open(hash) {
      const [part, id, action] = hash.replace(/^#/, '').split('/');
      route = { part, id: id && id !== 'mix' ? id : null, view: id === 'mix' ? 'mix' : action === 'ueben' ? 'run' : 'list' };
      render();
      scrollTo(0, 0);
    },
    setTopics(list) { topics = list; failed = !list; if (!root.hidden) render(); },
    /** El progreso ha cambiado por la sincronización: no se toca el ejercicio que se está haciendo. */
    refresh() { if (!root.hidden && !run && topics && !root.querySelector('.end')) render(); },
    stats() {
      return topics ? Object.entries(PARTS).map(([part, name]) => {
        const list = byPart(part);
        return [`Temas de ${name} superados`, `${list.filter((t) => logic.passed(deck(), t.id)).length} de ${list.length}`];
      }) : [];
    },
  };
}
