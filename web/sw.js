// Permite usar la app sin conexión. Cada publicación tiene su propia caché completa (build.sh pone la
// versión), así que la app abre al instante y nunca mezcla archivos de dos versiones. La versión nueva
// se descarga en segundo plano y se ve la siguiente vez que se abre.
const PREFIX = 'gogoethe-';
const CACHE = `${PREFIX}dev`;
const FILES = ['./', 'style.css', 'app.js', 'core.js', 'store.js', 'sync.js', 'config.js',
  'verbs.js', 'verbs-ui.js', 'verbs.json', 'topics.js', 'exercises.js', 'topics.json',
  'articles.js', 'articles-ai.js', 'articles-bank.js', 'articles-extract.js', 'articles-store.js', 'articles-ui.js', 'ai-form.js',
  'tv.js', 'tv-ai.js', 'tv-store.js', 'tv-ui.js',
  'vendor/supabase-2.121.0.js', 'words.json', 'forms.json', 'audio.json', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // «intensivo-» es la caché de la versión anterior de la app.
  const old = (k) => k !== CACHE && (k.startsWith(PREFIX) || k.startsWith('intensivo-'));
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter(old).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/audio/')) return; // las grabaciones ocupan demasiado: las guarda el navegador al oírlas
  const wanted = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(wanted, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
