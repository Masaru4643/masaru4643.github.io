/* Bump開拓ナビ：オフラインでも開ける・地図を端末に保存するための仕組み（Service Worker） */
const VER = '3.8.2';
const APP = 'bn-app-' + VER;      // アプリ本体（版ごと）
const MAP = 'bn-map';             // 地図のスタイル・文字・アイコン
const TILES = 'bn-tiles';         // 地図タイル（見た場所・保存した場所）
const MAX_TILES = 12000;          // 保存する地図タイルの上限（古いものから消す）
const SHELL = ['./', 'index.html', 'app.js?v=' + VER, 'worker.js?v=' + VER, 'manifest.webmanifest',
  'lib/maplibre-gl.css', 'lib/maplibre-gl-csp.js', 'lib/maplibre-gl-csp-worker.js', 'lib/h3-js.umd.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(APP);
    // 1つ取れなくても入れられるように、1つずつ入れる
    await Promise.all(SHELL.map(u => fetch(u, { cache: 'reload' }).then(r => r.ok && c.put(u, r)).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('bn-app-') && k !== APP) await caches.delete(k);
    await self.clients.claim();
    trim();
  })());
});

let puts = 0;
async function trim() {
  try { const c = await caches.open(TILES); const keys = await c.keys(); const over = keys.length - MAX_TILES;
    for (let i = 0; i < over; i++) await c.delete(keys[i]); } catch (e) {}
}
const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
    e.respondWith(asset(req)); return;
  }
  if (url.hostname === 'tiles.openfreemap.org') {
    if (/\.pbf$/.test(url.pathname) && !/\/fonts\//.test(url.pathname)) e.respondWith(tile(req, true));
    else e.respondWith(swr(req, MAP));
    return;
  }
  if (url.hostname === 'tile.openstreetmap.org') { e.respondWith(tile(req, false)); return; }
  // 道路データ（Overpass）・住所検索はそのまま（道路は計算エンジンが端末に保存している）
});

// 画面：まずネット（3.5秒まで）→ だめなら保存したもの
async function page(req) {
  const c = await caches.open(APP);
  try { const r = await Promise.race([fetch(req), timeout(3500)]); if (r && r.ok) { c.put('index.html', r.clone()); return r; } } catch (e) {}
  return (await c.match('index.html')) || (await c.match('./')) || new Response('オフラインで、まだ保存されていません。電波のある所で一度開いてください。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
// アプリの部品：版つき（?v=）は保存を優先、それ以外は保存を出しつつ裏で新しくする
async function asset(req) {
  const c = await caches.open(APP), hit = await c.match(req);
  const versioned = /[?&]v=/.test(req.url);
  if (hit && versioned) return hit;
  const net = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
  if (hit) { net.catch(() => {}); return hit; }
  return (await net) || new Response('', { status: 504 });
}
async function swr(req, name) {
  const c = await caches.open(name), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
  if (hit) { net.catch(() => {}); return hit; }
  return (await net) || new Response('', { status: 504 });
}
// 地図タイル：保存があればそれ（cacheFirst）。OSMの画像タイルはネット優先で、つながらない時だけ保存を使う
async function tile(req, cacheFirst) {
  const c = await caches.open(TILES);
  if (cacheFirst) { const hit = await c.match(req); if (hit) return hit; }
  try { const r = await fetch(req); if (r && r.ok) { c.put(req, r.clone()); if (++puts % 300 === 0) trim(); } return r; }
  catch (e) { const hit = await c.match(req); if (hit) return hit; return new Response('', { status: 504 }); }
}
self.addEventListener('message', e => { if (e.data === 'trim') trim(); });
