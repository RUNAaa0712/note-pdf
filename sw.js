// 一度開けばオフラインで動くように、アプリ本体をすべて保存する。
// scripts/version.js で配布ファイルからバージョンを生成する。
const VERSION = 'note-pdf-6d5ced1c8b6c1500';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'core/analyze.js', 'core/stitch.js', 'core/paginate.js', 'core/pdf.js', 'core/document.js', 'core/whiten.js',
  'ui/app.js', 'ui/jobs.js', 'ui/worker.js', 'ui/storage.js', 'ui/images.js', 'ui/preview.js', 'ui/join-editor.js', 'ui/export.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  const requests = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('note-pdf-') && key !== VERSION).map((key) => caches.delete(key)),
  )));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(caches.open(VERSION)
    .then((cache) => cache.match(event.request, { ignoreSearch: true }))
    .then((cached) => cached ?? fetch(event.request)));
});
