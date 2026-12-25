// Lo que comparten Articles y TV al usar Claude: nivel, clave, límite de gasto y mensajes de error.

import { LEVELS } from './articles.js';
import { looksLikeKey } from './articles-ai.js';

export const KEYS_URL = 'https://platform.claude.com/settings/keys';
export const AI_ERRORS = {
  key: 'La clave no es válida o no tiene permiso. Revísala en Ajustes.',
  credit: 'Tu cuenta de Claude no tiene saldo.',
  busy: 'Claude está saturado. Vuelve a intentarlo en un momento.',
  offline: 'No hay conexión con Claude. Vuelve a intentarlo.',
  limit: 'Con estas preguntas pasarías tu límite de este mes. Puedes subirlo en Ajustes.',
  refused: 'Claude no ha querido hacer preguntas sobre este artículo.',
  storage: 'Este navegador no deja guardar el gasto, así que no se puede respetar tu límite.',
  failed: 'Las preguntas no han salido bien. Vuelve a intentarlo.',
};

export const dollars = (n) => `${n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

export const levelButtons = (current) => `<span class="segment">${LEVELS.map((l) => `<button type="button" data-level="${l}" aria-pressed="${l === current}" class="${l === current ? 'on' : ''}">${l}</button>`).join('')}</span>`;

/** Marca el nivel elegido en unos botones ya pintados. */
export function markLevel(box, value) {
  for (const b of box.children) { b.classList.toggle('on', b.dataset.level === value); b.setAttribute('aria-pressed', b.dataset.level === value); }
}

export const budgetFields = (budget, esc) => `
    <label class="field">Clave de Claude<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" value="${esc(budget.key)}"></label>
    <label class="field">Límite de gasto al mes, en dólares<input name="limit" type="number" inputmode="decimal" min="0.5" max="500" step="0.5" value="${budget.limit ?? 5}"></label>`;

/** Aviso con la clave y el límite, si aún no se han puesto en este aparato. */
export const budgetSetup = (budget, esc) => (budget.ready ? '' : `<div class="panel">
          <p>Las preguntas las crea Claude y se pagan con tu cuenta. <a href="${KEYS_URL}" target="_blank" rel="noopener">Crea una clave</a> y pégala aquí. Se queda en este aparato.</p>
          ${budgetFields(budget, esc)}
        </div>`);

export const costNote = (budget, cost) =>
  `Unos ${dollars(cost)}. ${budget.limit ? `Este mes llevas ${dollars(budget.spent())} de ${dollars(budget.limit)} en este aparato.` : ''}`;

/** Guarda la clave y el límite del formulario. Devuelve lo que falla, o ''. */
export function saveBudget(budget, form) {
  if (!form.elements.key) return '';
  const key = form.elements.key.value.trim();
  const limit = Number(form.elements.limit.value);
  if (!looksLikeKey(key)) return 'Pega la clave completa. Empieza por «sk-ant-».';
  if (!(limit > 0)) return 'Pon un límite de gasto.';
  return budget.write({ key, limit }) ? '' : 'Este navegador no deja guardar la clave.';
}
