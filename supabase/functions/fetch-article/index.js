// Descarga la página de un artículo para Articles, porque el navegador no puede leer otras webs.
// Se pega entero en Supabase > Edge Functions, con el nombre «fetch-article», y se pulsa Deploy.
// Solo atiende a usuarios con la sesión abierta y no guarda nada.

const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

class Problem extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** Solo webs públicas: ni direcciones IP ni nombres internos. */
export function publicUrl(text, base) {
  let url;
  try { url = new URL(text, base); } catch { throw new Problem('bad_url'); }
  const host = url.hostname.replace(/\.$/, '');
  const ok = ['http:', 'https:'].includes(url.protocol) && !url.port && !url.username && !url.password
    && host.includes('.') && /\.[a-z][a-z0-9-]*$/i.test(host) && !/\.(local|localhost|internal|intranet|lan|home|arpa)$/i.test(host);
  if (!ok) throw new Problem('bad_url');
  return url;
}

async function readLimited(res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Problem('too_large');
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  return bytes;
}

export function decode(bytes, contentType) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

async function download(address, fetcher) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = publicUrl(address);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const res = await fetcher(url.href, {
      redirect: 'manual',
      signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ArticleReader/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'de,en;q=0.5' },
    });
    const next = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (next) {
      await res.body?.cancel();
      url = publicUrl(next, url);
      continue;
    }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/html/i.test(type)) {
      await res.body?.cancel();
      throw new Problem(res.ok ? 'not_html' : 'blocked');
    }
    return { url: url.href, html: decode(await readLimited(res), type) };
  }
  throw new Problem('blocked');
}

/** Pregunta a Supabase si la sesión es de un usuario. */
async function signedIn(req, authUrl, fetcher) {
  const authorization = req.headers.get('authorization');
  const apikey = req.headers.get('apikey');
  if (!authorization || !apikey) return false;
  const res = await fetcher(`${authUrl}/auth/v1/user`, { headers: { authorization, apikey } });
  await res.body?.cancel();
  return res.ok;
}

export async function handle(req, authUrl, fetcher = fetch) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'bad_request' });
  try {
    if (!(await signedIn(req, authUrl, fetcher))) return reply(401, { error: 'signed_out' });
    const { url } = await req.json().catch(() => ({}));
    return reply(200, await download(String(url ?? ''), fetcher));
  } catch (e) {
    if (e instanceof Problem) return reply(422, { error: e.code });
    console.error(e);
    return reply(502, { error: 'blocked' });
  }
}

if (globalThis.Deno?.serve) Deno.serve((req) => handle(req, Deno.env.get('SUPABASE_URL')));
