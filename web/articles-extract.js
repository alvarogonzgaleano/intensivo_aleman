// Saca el título y los párrafos de la página de un artículo, sin menús ni anuncios. Usa Readability, de Firefox.

import { joinParagraphs, wordCount } from './articles.js';

const BLOCKS = 'p, h2, h3, h4, li, blockquote, pre';

/** Texto que algunas webs incluyen para los buscadores. */
function structured(doc) {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const nodes = [JSON.parse(script.textContent)].flat().flatMap((n) => [n, ...[n?.['@graph'] ?? []].flat()]);
      const body = nodes.find((n) => typeof n?.articleBody === 'string')?.articleBody;
      if (body) return joinParagraphs(body.split(/\n+|<\/?(?:p|br)[^>]*>/i).map((p) => new DOMParser().parseFromString(p, 'text/html').body.textContent));
    } catch { /* datos mal formados */ }
  }
  return '';
}

function blocks(root) {
  for (const el of root.querySelectorAll('figure, figcaption, table, aside, script, style, button, form')) el.remove();
  for (const br of root.querySelectorAll('br')) br.replaceWith(' ');
  return [...root.querySelectorAll(BLOCKS)].filter((el) => !el.querySelector(BLOCKS))
    .map((el) => (el.textContent.trim() ? `${/^H/.test(el.tagName) ? '## ' : ''}${el.textContent.trim()}` : ''));
}

/** {title, text}. Las páginas leídas así no ejecutan nada ni descargan imágenes. */
export async function extractArticle(html) {
  const { Readability } = await import('./vendor/readability-0.6.0.js');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const extra = structured(doc);
  const fallback = doc.querySelector('meta[property="og:title"]')?.content || doc.title;
  const found = new Readability(doc).parse();
  const title = (found?.title || fallback || '').replace(/\s+/g, ' ').trim();
  let list = found ? blocks(new DOMParser().parseFromString(found.content, 'text/html').body) : [];
  if (list[0]?.replace(/^## /, '') === title) list = list.slice(1);
  while (list.at(-1)?.startsWith('## ')) list.pop(); // título de un bloque que ya se ha quitado
  const text = joinParagraphs(list);
  return { title, text: wordCount(extra) > wordCount(text) * 1.5 ? extra : text };
}
