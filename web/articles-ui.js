// Pantallas de Articles: elegir artículo, comprobar el texto, leerlo y contestar sus preguntas.

import * as logic from './articles.js';
import { AiError, createQuestions, estimate, looksLikeKey } from './articles-ai.js';
import { extractArticle } from './articles-extract.js';

const KEYS_URL = 'https://platform.claude.com/settings/keys';
const FETCH_ERRORS = {
  signed_out: 'Para abrir enlaces, entra con tu usuario en Ajustes.',
  offline: 'Sin conexión no se puede abrir un enlace.',
  missing: 'Falta instalar en Supabase la función «fetch-article», que es la que lee los enlaces.',
  jwt: 'Supabase rechaza tu sesión: desactiva «Verify JWT» en los ajustes de la función «fetch-article».',
  bad_url: 'Ese enlace no es de una página web.',
  not_html: 'Ese enlace no es una página, sino un archivo.',
  too_large: 'Esa página es demasiado grande.',
  empty: 'En esa página no se encuentra el texto de un artículo. Puede ser una portada o estar detrás de un muro de pago.',
  blocked: 'Esa página no se ha podido leer.',
};
const AI_ERRORS = {
  key: 'La clave no es válida o no tiene permiso. Revísala en Ajustes.',
  credit: 'Tu cuenta de Claude no tiene saldo.',
  busy: 'Claude está saturado. Vuelve a intentarlo en un momento.',
  offline: 'No hay conexión con Claude. Vuelve a intentarlo.',
  limit: 'Con estas preguntas pasarías tu límite de este mes. Puedes subirlo en Ajustes.',
  refused: 'Claude no ha querido hacer preguntas sobre este artículo.',
  storage: 'Este navegador no deja guardar el gasto, así que no se puede respetar tu límite.',
  failed: 'Las preguntas no han salido bien. Vuelve a intentarlo.',
};

const dollars = (n) => `${n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const number = (n) => n.toLocaleString('es', { useGrouping: 'always' });
const percent = (part, total) => `${Math.round((part / total) * 100)} %`;

/**
 * `ui` trae lo que comparte la app: esc, german, changed (hay algo que sincronizar), signedIn y fetchPage(url), que
 * devuelve {url, html} o lanza un error con `code`.
 */
export function createArticles(root, store, articles, bank, budget, ui) {
  const { esc, german } = ui;
  let theme = null;                                     // tema elegido en el banco de revistas
  let home = { value: '', message: '', busy: false, url: '', found: null }; // url: enlace que no se pudo leer; found: el mismo, ya guardado
  let draft = null;                                     // {title, source, url, parts, part}
  let view = null;                                      // artículo abierto: {id, tab, round, index, practice, last} (ver startRound)
  let job = null;                                       // preguntas creándose: {id, level, count}
  let failure = null;                                   // {id, code}
  let shown = '';                                       // qué pantalla hay pintada

  const level = () => store.state.settings.goals.level || logic.DEFAULT_LEVEL;
  const $ = (selector) => root.querySelector(selector);

  // ---------- Inicio ----------

  function renderHome() {
    shown = 'home';
    const chosen = logic.THEMES.find((t) => t.name === theme);
    root.innerHTML = `
      <h1 class="page-title">Articles</h1>
      <form id="article-add" class="panel">
        <label class="field">Enlace de un artículo en alemán, o su texto
          <textarea name="input" rows="3" required ${home.busy ? 'disabled' : ''}>${esc(home.value)}</textarea></label>
        ${home.message ? `<p class="mistakes" role="alert">${esc(home.message)}${home.url ? ` Abre <a href="${esc(home.url)}" target="_blank" rel="noopener">el artículo</a>, copia el texto y pégalo aquí.` : ''}</p>` : ''}
        ${home.found ? `<div role="status"><p>${home.found.mine ? 'Ya tienes este artículo' : 'Este artículo ya está en el banco'}: <a href="${home.found.href}" lang="de">${esc(home.found.title)}</a></p>
          <button class="link" name="again">Leer la página otra vez</button></div>` : ''}
        <div class="form-end"><button class="primary" ${home.busy ? 'disabled' : ''}>${home.busy ? 'Leyendo la página…' : 'Continuar'}</button></div>
      </form>
      <section class="block">
        <h2>Buscar un artículo</h2>
        <div class="segment">${logic.THEMES.map((t) => `<button type="button" data-theme="${esc(t.name)}" aria-pressed="${t === chosen}" class="${t === chosen ? 'on' : ''}">${esc(t.name)}</button>`).join('')}</div>
        ${chosen ? `<ul class="magazines">${chosen.magazines.map((m) => `
          <li><a href="${esc(m.url)}" target="_blank" rel="noopener"><span class="topic-title">${esc(m.name)}</span>${m.note ? `<small>${esc(m.note)}</small>` : ''}<span aria-hidden="true">↗</span></a></li>`).join('')}</ul>
          <p class="note">Se abre en otra pestaña. Elige un artículo, copia su enlace y pégalo arriba.</p>` : ''}
      </section>
      ${savedList()}
      ${bankList()}
      ${notes()}`;
  }

  function savedList() {
    const list = articles.list();
    if (!list.length) return '';
    return `<section class="block">
      <h2>Tus artículos</h2>
      <ul>${list.map((a) => {
    const { rounds } = a;
    const done = rounds.findLast(logic.finished);
    const state = job?.id === a.id ? 'Creando preguntas…' : !rounds.length ? 'Sin preguntas'
      : rounds.some((r) => !logic.finished(r) && !logic.untouched(r)) ? 'A medias'
        : done ? `${logic.score(done)} de ${done.questions.length}` : 'Sin hacer';
    return `<li><a href="#articles/${esc(a.id)}">
          <span class="topic-title"><span lang="de">${esc(a.title)}</span><small>${esc(a.source)}</small></span>
          ${levels(rounds)}<span class="topic-state">${state}</span></a></li>`;
  }).join('')}</ul></section>`;
  }

  const levels = (tests) => logic.LEVELS.filter((l) => tests.some((t) => t.level === l)).map((l) => `<span class="level">${l}</span>`).join('');

  function bankList() {
    const list = bank.list();
    if (!list.length) return '';
    return `<section class="block">
      <h2>Banco común</h2>
      <p class="note">Artículos con preguntas ya hechas. Usarlos es gratis.</p>
      <ul>${list.map((e) => `<li><a href="#articles/banco/${esc(e.id)}">
        <span class="topic-title"><span lang="de">${esc(e.title)}</span><small>${esc(e.source)}</small></span>
        ${levels(e.tests)}<span class="topic-state">${e.tests.length === 1 ? '1 test' : `${e.tests.length} tests`}</span></a></li>`).join('')}</ul></section>`;
  }

  /** Abre un artículo del banco: lo copia a los propios. */
  async function openShared(id) {
    shown = 'loading';
    root.innerHTML = '<p class="empty">Abriendo el artículo…</p>';
    const { hash } = location;
    let taken = null;
    try { taken = await bank.take(id); } catch (e) { console.error(e); }
    if (location.hash !== hash) return;
    if (taken) ui.changed();
    else home = { ...home, message: 'No se ha podido abrir ese artículo del banco. Comprueba la conexión.', url: '', found: null };
    location.replace(taken ? `#articles/${taken.id}` : '#articles');
  }

  const notes = () => [
    articles.failed && 'Este navegador no conserva los artículos al cerrar la app.',
    bank.missing && !articles.cloudMissing && 'El banco común aún no funciona: falta volver a ejecutar supabase/schema.sql en Supabase.',
    articles.cloudMissing && 'Los artículos aún no se guardan en la nube: falta volver a ejecutar supabase/schema.sql en Supabase.',
  ].filter(Boolean).map((t) => `<p class="note block">${t}</p>`).join('');

  /** El artículo de un enlace, si ya es del usuario o está en el banco. */
  function findSaved(url) {
    const mine = articles.list().find((a) => logic.sameUrl(a.url, url));
    if (mine) return { mine: true, title: mine.title, href: `#articles/${mine.id}` };
    const shared = bank.list().find((e) => logic.sameUrl(e.url, url));
    return shared ? { mine: false, title: shared.title, href: `#articles/banco/${shared.id}` } : null;
  }

  async function add(input, again) {
    const url = logic.pastedUrl(input);
    if (!url) {
      const text = logic.cleanText(input);
      if (logic.wordCount(text) < logic.MIN_WORDS) {
        home = { ...home, value: input, message: `Eso no es un enlace y es muy corto para ser un artículo. Pega al menos ${logic.MIN_WORDS} palabras.`, url: '', found: null };
        renderHome();
        return;
      }
      const lines = text.split('\n\n');
      const first = lines[0].replace(/^## /, '');
      const titled = lines.length > 1 && first.length <= 150 && !/[.:;,]$/.test(first);
      const title = titled ? first : `${first.slice(0, 70).replace(/\s\S*$/, '')}…`;
      review({ title, text: titled ? lines.slice(1).join('\n\n') : text, url: home.url });
      return;
    }
    const found = again ? null : findSaved(url);
    home = { value: input, message: '', busy: !found, url: '', found };
    renderHome();
    if (found) return;
    try {
      const page = await ui.fetchPage(url);
      const { title, text } = await extractArticle(page.html);
      if (logic.wordCount(text) < logic.MIN_WORDS) throw Object.assign(new Error('empty'), { code: 'empty' });
      home.busy = false;
      review({ title, text, url: page.url });
    } catch (e) {
      if (!FETCH_ERRORS[e.code]) console.error(e);
      home = { value: '', message: FETCH_ERRORS[e.code] || FETCH_ERRORS.blocked, busy: false, url: e.code === 'bad_url' ? '' : url, found: null };
      if (shown === 'home') renderHome();
    }
  }

  // ---------- Comprobación ----------

  function review({ title, text, url }) {
    draft = { title: title || 'Artikel', url, source: url ? logic.sourceName(url) : 'Texto pegado', parts: logic.splitText(text), part: 0 };
    home = { value: '', message: '', busy: false, url: '', found: null };
    // Si mientras se leía la página se ha ido a otra pantalla, el texto espera en el inicio de Articles.
    if (shown === 'home' && !root.hidden) location.hash = '#articles/new';
  }

  function renderDraft() {
    shown = 'draft';
    const { parts, part, url, source } = draft;
    const text = parts[part];
    root.innerHTML = `
      <a class="back" href="#articles">Articles</a>
      <form id="article-save" class="draft">
        <h1 class="page-title">¿Está completo el texto?</h1>
        <label class="field">Título<input name="title" type="text" lang="de" maxlength="300" required value="${esc(draft.title)}"></label>
        ${parts.length > 1 ? `<div class="part-choice"><p>Es muy largo, así que está dividido en partes. Elige una:</p>
          <div class="segment">${parts.map((_, i) => `<button type="button" data-part="${i}" aria-pressed="${i === part}" class="${i === part ? 'on' : ''}">Parte ${i + 1}</button>`).join('')}</div></div>` : ''}
        ${logic.looksCut(text) ? '<p>Es un texto corto. Si falta una parte, copia el artículo entero y pégalo en la pantalla anterior.</p>' : ''}
        <div class="preview" lang="de" tabindex="0">${plainText(text)}</div>
        <p class="note">${number(logic.wordCount(text))} palabras. ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(source)}</a>` : esc(source)}</p>
        ${creator(text)}
      </form>`;
  }

  const plainText = (text) => logic.paragraphs(text).map((p) => (p.heading ? `<h2>${esc(p.text)}</h2>` : `<p>${esc(p.text)}</p>`)).join('');

  /** Nivel, clave si falta y botón de crear preguntas. Va dentro de un formulario. */
  function creator(text, { label = 'Crear preguntas', saveOnly = true } = {}) {
    const cost = estimate(text);
    return `
      <div class="creator">
        <div class="level-choice"><span>Nivel de las preguntas</span>${levelButtons()}</div>
        ${budget.ready ? '' : `<div class="panel">
          <p>Las preguntas las crea Claude y se pagan con tu cuenta. <a href="${KEYS_URL}" target="_blank" rel="noopener">Crea una clave</a> y pégala aquí. Se queda en este aparato.</p>
          ${budgetFields()}
        </div>`}
        <button class="primary wide">${label}</button>
        <p class="note">Unos ${dollars(cost)}. ${budget.limit ? `Este mes llevas ${dollars(budget.spent())} de ${dollars(budget.limit)} en este aparato.` : ''}</p>
        ${saveOnly ? '<button type="submit" class="link" name="only" formnovalidate>Guardar y leer sin preguntas</button>' : ''}
        <p class="mistakes" role="alert"></p>
      </div>`;
  }

  const levelButtons = () => `<span class="segment">${logic.LEVELS.map((l) => `<button type="button" data-level="${l}" aria-pressed="${l === level()}" class="${l === level() ? 'on' : ''}">${l}</button>`).join('')}</span>`;
  const budgetFields = () => `
    <label class="field">Clave de Claude<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" value="${esc(budget.key)}"></label>
    <label class="field">Límite de gasto al mes, en dólares<input name="limit" type="number" inputmode="decimal" min="0.5" max="500" step="0.5" value="${budget.limit ?? 5}"></label>`;

  /** Guarda la clave y el límite del formulario. Devuelve lo que falla, o ''. */
  function saveBudget(form) {
    if (!form.elements.key) return '';
    const key = form.elements.key.value.trim();
    const limit = Number(form.elements.limit.value);
    if (!looksLikeKey(key)) return 'Pega la clave completa. Empieza por «sk-ant-».';
    if (!(limit > 0)) return 'Pon un límite de gasto.';
    return budget.write({ key, limit }) ? '' : 'Este navegador no deja guardar la clave.';
  }

  async function saveDraft(form, questions) {
    const problem = questions ? saveBudget(form) : '';
    if (problem) { form.querySelector('[role=alert]').textContent = problem; return; }
    const { parts, part, url, source } = draft;
    const name = form.elements.title.value.trim() || draft.title;
    const article = logic.newArticle({ title: parts.length > 1 ? `${name} (${part + 1}/${parts.length})` : name, source, url, text: parts[part] });
    draft = null;
    await articles.save(article);
    ui.changed();
    location.replace(`#articles/${article.id}`);
    if (questions) generate(article.id);
  }

  // ---------- Preguntas nuevas ----------

  async function generate(id) {
    const article = articles.get(id);
    if (job || !article) return;
    const mine = { id, level: level(), count: 0 };
    job = mine;
    failure = null;
    if (!store.state.settings.goals.level) store.setLevel(mine.level);
    renderPane();
    try {
      const questions = await createQuestions({
        article, level: mine.level, budget,
        previous: article.rounds.flatMap((r) => r.questions.map((q) => q.question)),
        onProgress: (n) => { if (n !== mine.count) { mine.count = n; if (view?.id === id) renderPane(); } },
      });
      const current = articles.get(id); // la sincronización puede haberlo cambiado o borrado
      if (current) {
        current.rounds = [...current.rounds, { level: mine.level, questions, answers: questions.map(() => null) }];
        await articles.save(current);
        ui.changed();
        if (view?.id === id) openRound(current.rounds.length - 1);
      }
    } catch (e) {
      if (!(e instanceof AiError) || e.code === 'failed') console.error(e);
      failure = { id, code: e.code };
    } finally {
      job = null;
    }
    if (view?.id === id) renderPane();
    if (shown === 'home') renderHome();
  }

  // ---------- Lectura ----------

  const article = () => articles.get(view.id);
  const round = () => article().rounds[view.round];
  const desktop = matchMedia('(min-width: 900px)');

  // view.round: test que se está haciendo; null si se ve la lista de tests. view.index: su pregunta.
  // view.practice: repetición, {list: [preguntas], answers: {}}. No se guarda ni cuenta en Progreso.
  // view.last: resultado de lo último que se ha terminado, {right, total, practice}.

  /** Sigue con el test que esté a medias, o empieza el único que haya. Si no, muestra la lista. */
  function startRound() {
    const { rounds } = article();
    const half = rounds.findLastIndex((r) => !logic.finished(r) && !logic.untouched(r));
    openRound(half !== -1 ? half : rounds.length === 1 && logic.untouched(rounds[0]) ? 0 : null);
  }

  function openRound(i) {
    const next = i === null ? -1 : article().rounds[i].answers.indexOf(null);
    Object.assign(view, { count: article().rounds.length, round: next === -1 ? null : i, index: next === -1 ? null : next, practice: null });
  }

  function practise(i, list) {
    Object.assign(view, { round: i, index: 0, practice: { list, answers: {} } });
  }

  function renderArticle(id) {
    if (view?.id !== id) {
      view = { id, tab: 'text' };
      startRound();
    }
    shown = 'article';
    if (home.found) home = { value: '', message: '', busy: false, url: '', found: null };
    const a = article();
    root.innerHTML = `
      <a class="back" href="#articles">Articles</a>
      <div class="tabs segment" role="group" aria-label="Qué se ve">
        <button type="button" data-tab="text">Text</button><button type="button" data-tab="questions">Fragen</button>
      </div>
      <div class="reader">
        <article lang="de">
          <h1>${german(a.title)}</h1>
          <p class="note">${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.source)}</a>` : `<span lang="es">${esc(a.source)}</span>`}</p>
          <div id="article-text"></div>
          <p id="article-end" lang="es"></p>
        </article>
        <section id="pane" aria-label="Preguntas"></section>
      </div>`;
    renderText();
    renderEnd();
    renderTab();
    renderPane();
  }

  function renderEnd() {
    const a = article();
    const online = ui.signedIn() && !bank.missing;
    const canShare = online && a.rounds.length && (a.rounds.some((r) => r.bank === '') || (!a.url && !a.rounds.some((r) => r.share || r.bank)));
    const mine = online && bank.sharedByMe(a).length;
    $('#article-end').innerHTML = `
      ${canShare ? '<button type="button" class="link" data-share>Compartir en el banco común</button>' : ''}
      ${mine ? '<button type="button" class="link" data-withdraw>Retirar del banco común</button>' : ''}
      <button type="button" class="link" data-remove>Borrar artículo</button>`;
  }

  function renderTab() {
    for (const b of root.querySelectorAll('[data-tab]')) {
      const on = b.dataset.tab === view.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    }
    $('.reader').dataset.show = view.tab;
  }

  /** Texto con sus palabras pulsables y, tras contestar, la frase que da la respuesta marcada. */
  function renderText() {
    const answered = currentAnswer();
    const { text } = article();
    const at = answered === null ? null : logic.findQuote(text, currentQuestion().quote);
    $('#article-text').innerHTML = logic.paragraphs(text).map((p, i) => {
      const html = at?.paragraph !== i ? german(p.text)
        : `${german(p.text.slice(0, at.start))}<mark>${german(p.text.slice(at.start, at.end))}</mark>${german(p.text.slice(at.end))}`;
      return p.heading ? `<h2>${html}</h2>` : `<p>${html}</p>`;
    }).join('');
  }

  function showQuote() {
    view.tab = 'text';
    renderTab();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('mark')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  }

  const questionIndex = () => (view.practice ? view.practice.list[view.index] : view.index);
  const currentQuestion = () => round().questions[questionIndex()];
  function currentAnswer() {
    if (view.index === null) return null;
    return (view.practice ? view.practice.answers[questionIndex()] : round().answers[view.index]) ?? null;
  }

  function renderPane() {
    if (shown !== 'article' || !$('#pane')) return;
    const pane = $('#pane');
    if (job?.id === view.id) {
      pane.innerHTML = `<div class="creating" role="status"><p class="pane-title">Creando preguntas… ${job.count} de ${logic.QUESTIONS}</p>
        <div class="bar"><div class="bar-fill" style="width:${(job.count / logic.QUESTIONS) * 100}%"></div></div>
        <p class="note">Tarda alrededor de un minuto. Ve leyendo, pero no cierres la app.</p></div>`;
    } else if (!article().rounds.length) {
      pane.innerHTML = `${failed()}<form id="article-more"><p class="pane-title">Este artículo aún no tiene preguntas.</p>${creator(article().text, { saveOnly: false })}</form>`;
    } else if (view.index === null) {
      pane.innerHTML = overview();
    } else {
      pane.innerHTML = question();
    }
  }

  const failed = () => (failure?.id === view.id ? `<p class="mistakes" role="alert">${AI_ERRORS[failure.code] || AI_ERRORS.failed}</p>` : '');

  function question() {
    const q = currentQuestion();
    const answer = currentAnswer();
    const total = view.practice ? view.practice.list.length : round().questions.length;
    const options = q.options.map((o, i) => {
      if (answer === null) return `<button type="button" class="option" data-answer="${i}"><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`;
      const cls = i === q.answer ? ' correct' : i === answer ? ' wrong' : '';
      return `<div class="option${cls}"><span class="key">${i + 1}</span><span>${german(o)}</span></div>`;
    }).join('');
    const right = answer === q.answer;
    return `<div lang="de">
      <p class="note">Frage ${view.index + 1} von ${total} <span class="level">${round().level}</span></p>
      <h2 class="question">${german(q.question)}</h2>
      <div class="options">${options}</div>
      ${answer === null ? '' : `<div class="panel" role="status">
        <p class="verdict ${right ? 'ok' : 'bad'}">${right ? 'Richtig' : 'Falsch'}</p>
        <p>${german(q.explanation)}</p>
        <div class="form-end"><button type="button" class="button-link show-quote" data-quote>Im Text zeigen</button>
          <button type="button" class="primary" data-continue>Weiter</button></div>
      </div>`}
    </div>`;
  }

  /** Resultado de lo último que se ha hecho, y todos los tests del artículo. */
  function overview() {
    const { rounds } = article();
    const recent = rounds.findLastIndex(logic.finished);
    const wrong = recent === -1 ? [] : logic.missed(rounds[recent]);
    const { last } = view;
    const title = last ? `${last.practice ? 'Esta vez has' : 'Has'} acertado ${last.right} de ${last.total}` : 'Tests de este artículo';
    return `
      <p class="pane-title">${title}</p>
      ${wrong.length ? `<button type="button" class="${last?.practice ? 'button-link' : 'primary'} wide" data-missed="${recent}">Repetir ${wrong.length === 1 ? 'el fallo' : `los ${wrong.length} fallos`}</button>` : ''}
      <ul class="tests">${rounds.map((r, i) => {
    const done = logic.finished(r);
    return `<li><span class="topic-title">Test ${i + 1} <span class="level">${r.level}</span><small>${done ? `${logic.score(r)} de ${r.questions.length}` : logic.untouched(r) ? 'Sin hacer' : 'A medias'}</small></span>
          <button type="button" class="button-link" ${done ? 'data-repeat' : 'data-start'}="${i}" aria-label="${done ? 'Repetir' : 'Hacer'} el test ${i + 1}">${done ? 'Repetir' : logic.untouched(r) ? 'Empezar' : 'Seguir'}</button></li>`;
  }).join('')}</ul>
      <p class="note">Repetir es gratis y no cambia tus aciertos en Progreso.</p>
      <details ${failure?.id === view.id ? 'open' : ''}><summary>Otras ${logic.QUESTIONS} preguntas</summary>
        ${failed()}<form id="article-more">${creator(article().text, { saveOnly: false })}</form></details>`;
  }

  async function choose(i) {
    if (currentAnswer() !== null) return;
    if (view.practice) {
      view.practice.answers[questionIndex()] = i;
    } else {
      const a = article();
      a.rounds[view.round].answers[view.index] = i;
      articles.save(a);
      ui.changed();
    }
    renderPane();
    renderText();
    $('[data-continue]').focus({ preventScroll: true });
    if (desktop.matches) showQuoteBeside(); else $('#pane .panel').scrollIntoView({ block: 'nearest' });
  }

  const showQuoteBeside = () => { const { tab } = view; showQuote(); view.tab = tab; renderTab(); };

  function advance() {
    const { practice, round: i } = view;
    if (practice && view.index + 1 < practice.list.length) {
      view.index += 1;
    } else if (practice) {
      const right = practice.list.filter((n) => practice.answers[n] === round().questions[n].answer).length;
      view.last = { right, total: practice.list.length, practice: true };
      openRound(null);
    } else {
      const r = round();
      openRound(i);
      if (view.round === null) view.last = { right: logic.score(r), total: r.questions.length, practice: false };
    }
    renderPane();
    renderText();
    if (!desktop.matches) scrollTo(0, 0);
  }

  function remove() {
    const question = ui.signedIn() ? '¿Borrar este artículo, sus preguntas y sus respuestas en todos tus aparatos?'
      : '¿Borrar este artículo de este aparato?';
    if (!confirm(question)) return;
    const { id } = view;
    view = null;
    if (ui.signedIn()) articles.remove(id); else articles.drop(id);
    ui.changed();
    location.replace('#articles');
  }

  /** Lo sube la próxima sincronización. */
  async function share() {
    const a = article();
    a.rounds = a.rounds.map(({ bank: id, ...r }) => (id ? { ...r, bank: id } : { ...r, share: true }));
    await articles.save(a);
    ui.changed(0);
    renderEnd();
  }

  async function withdraw(button) {
    button.disabled = true;
    try { await bank.withdraw(article()); ui.changed(); } catch (e) { console.error(e); button.textContent = 'No se ha podido retirar. Volver a intentarlo'; button.disabled = false; return; }
    if (view && shown === 'article') renderEnd();
  }

  // ---------- Acciones ----------

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.theme) { theme = theme === d.theme ? null : d.theme; home.value = $('textarea').value; renderHome(); }
    if (d.part) { draft.title = $('[name=title]').value; draft.part = Number(d.part); renderDraft(); }
    if (d.level) setLevel(d.level, t.parentElement);
    if (d.tab) { view.tab = d.tab; renderTab(); scrollTo(0, 0); }
    if (d.answer) choose(Number(d.answer));
    if ('continue' in d) advance();
    if ('quote' in d) showQuote();
    if (d.missed || d.repeat || d.start) {
      const i = Number(d.missed ?? d.repeat ?? d.start);
      const r = article().rounds[i];
      if (d.start) openRound(i); else practise(i, d.missed ? logic.missed(r) : r.questions.map((_, n) => n));
      renderPane();
      renderText();
      if (!desktop.matches) scrollTo(0, 0);
    }
    if ('share' in d) share();
    if ('withdraw' in d) withdraw(t);
    if ('remove' in d) remove();
  });

  function setLevel(value, box) {
    store.setLevel(value);
    ui.changed();
    for (const b of box.children) { b.classList.toggle('on', b.dataset.level === value); b.setAttribute('aria-pressed', b.dataset.level === value); }
  }

  root.addEventListener('input', (e) => {
    if (!e.target.matches('#article-add textarea')) return;
    Object.assign(home, { message: '', found: null });
    for (const el of root.querySelectorAll('#article-add :is(.mistakes, [role=status])')) el.remove();
  });

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'article-add') add(form.elements.input.value, e.submitter?.name === 'again');
    if (form.id === 'article-save') saveDraft(form, e.submitter?.name !== 'only');
    if (form.id === 'article-more') {
      const problem = saveBudget(form);
      if (problem) form.querySelector('.creator [role=alert]').textContent = problem;
      else generate(view.id);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (root.hidden || shown !== 'article' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')
      || e.target.matches('input, textarea')) return;
    const button = $(`#pane [data-answer="${Number(e.key) - 1}"]`);
    if (button) { e.preventDefault(); button.click(); }
  });

  function open(hash) {
    const [, id, shared] = hash.split('/');
    if (id === 'banco' && shared) {
      if (bank.client) openShared(shared); else { shown = 'loading'; root.innerHTML = '<p class="empty">Entra con tu usuario en Ajustes para ver el banco común.</p>'; }
    } else if (id === 'new' && draft) renderDraft();
    else if (id && articles.get(id)) { if (view?.id !== id) scrollTo(0, 0); renderArticle(id); return; }
    else if (id && id !== 'new' && !articles.loaded) { shown = 'loading'; root.innerHTML = '<p class="empty">Cargando…</p>'; return; }
    else if (id) { location.replace('#articles'); return; }
    else renderHome();
    scrollTo(0, 0);
  }

  return {
    open,
    /** Han cambiado los artículos: por la sincronización, por una copia o al borrar. */
    refresh() {
      if (view && !articles.get(view.id)) view = null;
      if (root.hidden) return;
      if (shown === 'home') { if (!home.busy && document.activeElement !== $('textarea')) { home.value = $('textarea').value; renderHome(); } }
      else if (shown === 'loading') { if (!location.hash.startsWith('#articles/banco/') || $('.empty')?.textContent.startsWith('Entra')) open(location.hash); }
      else if (shown === 'article') {
        if (!view) { location.replace('#articles'); return; }
        // Contestado en otro aparato: se sigue desde allí, sin mover la pregunta que se está viendo.
        if (!$('[data-withdraw]:disabled')) renderEnd();
        if (job || view.practice || $('[data-continue]')) return;
        const moved = view.index === null ? article().rounds.length !== view.count : round().answers[view.index] !== null;
        if (moved) { startRound(); renderPane(); renderText(); }
      }
    },
    settings(box) {
      box.innerHTML = `<h3>Articles</h3>
        <div class="row"><span>Nivel de las preguntas</span>${levelButtons()}</div>
        ${budgetFields()}
        <p class="mistakes" role="alert"></p>
        <p class="note">Este mes: ${dollars(budget.spent())} (estimado). La clave, el límite y el gasto son de este aparato. <a href="${KEYS_URL}" target="_blank" rel="noopener">Crear una clave</a></p>`;
      box.onclick = (e) => { const b = e.target.closest('[data-level]'); if (b) setLevel(b.dataset.level, b.parentElement); };
      box.onchange = () => {
        const [key, limit] = ['key', 'limit'].map((n) => box.querySelector(`[name=${n}]`).value.trim());
        const wrong = key && !looksLikeKey(key) ? 'Pega la clave completa. Empieza por «sk-ant-».' : !(Number(limit) > 0) ? 'Pon un límite de gasto.' : '';
        box.querySelector('[role=alert]').textContent = wrong;
        if (!wrong && !budget.write({ key, limit: Number(limit) })) box.querySelector('[role=alert]').textContent = 'Este navegador no deja guardar la clave.';
      };
    },
    /** Al cerrar Ajustes: la clave o el límite pueden haber cambiado. */
    settingsClosed() {
      if (root.hidden) return;
      if (shown === 'draft') { draft.title = $('[name=title]').value; renderDraft(); }
      if (shown === 'article' && $('#article-more')) renderPane();
    },
    stats() {
      const s = logic.articleStats(articles.list());
      return [
        ['Artículos completados', number(s.done)],
        ['Aciertos en Articles', s.answered ? percent(s.right, s.answered) : '–'],
      ];
    },
  };
}
