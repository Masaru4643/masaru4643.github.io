/* Bump開拓ナビ v3.6 メイン */
// 他のサイトの中に埋め込まれて使われるのを防ぐ（なりすまし対策）
try { if (window.top !== window.self) { window.top.location.href = window.self.location.href; } } catch (e) { document.documentElement.style.display = 'none'; throw new Error('framed'); }
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const RAD = Math.PI / 180;
const hav = (a, b, c, d) => { const p1 = a*RAD, p2 = c*RAD, x = Math.sin((p2-p1)/2)**2 + Math.cos(p1)*Math.cos(p2)*Math.sin((d-b)*RAD/2)**2; return 12742017.6*Math.asin(Math.sqrt(x)); };
const brg = (a, b, c, d) => { const y = Math.sin((d-b)*RAD)*Math.cos(c*RAD), x = Math.cos(a*RAD)*Math.sin(c*RAD) - Math.sin(a*RAD)*Math.cos(c*RAD)*Math.cos((d-b)*RAD); return (Math.atan2(y, x)/RAD + 360) % 360; };
const store = {
  get(k, d) { try { const v = localStorage.getItem('bn.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('bn.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
let painted = new Set(store.get('painted', [])), fogKnown = new Set(store.get('fog', []));
const S = Object.assign({ budget: 40, start: 'gps', goal: 'start', voice: true, voiceProg: true, unknownIsFog: true, sim: 4, home: null, center: [135.5, 34.67], zoom: 13,
  dark: 'auto', lastPos: null, style: 'balance', cover: null, turnLevel: null, uturn: null, narrow: null, via: [], goalPt: null, spots: [], rPaint: 52, calib: null, fogColor: 'blue', fogAlpha: 45, avoidToll: true, showSpd: true, spdWarn: true, fuelKm: 200, breakMin: 120, privacy: true, area: null, recent: [], mode: 'moto', budgetBy: null, areaMode: 'cross', deadEnd: 'avoid' }, store.get('settings', {}));
if (!S.budgetBy) S.budgetBy = { moto: S.budget || 40, car: S.budget || 40, bike: 15, walk: 5 };
if (!['moto', 'car', 'bike', 'walk'].includes(S.mode)) S.mode = 'moto';
if (!['cross', 'draw', 'suggest'].includes(S.areaMode)) S.areaMode = S.area ? 'draw' : 'cross';
S.budget = S.budgetBy[S.mode];
const saveS = () => store.set('settings', S);
let estTxt = ''; const sheet = document.getElementById('sheet');
let savePaintedT = 0; const savePainted = () => { unionDirty = true; clearTimeout(savePaintedT); savePaintedT = setTimeout(() => { store.set('painted', [...painted]); unionDirty = true; mirrorSave(); mirrorSave(); }, 800); };
const saveFog = () => { unionDirty = true; store.set('fog', [...fogKnown]); mirrorSave(); };
let unionDirty = true;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtKm = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';

/* ---------- 地図 ---------- */
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const RASTER = { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '© OpenStreetMap contributors' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] };
try { maplibregl.setWorkerUrl('lib/maplibre-gl-csp-worker.js'); } catch (e) {}
const map = new maplibregl.Map({ container: 'map', style: STYLE, center: S.center, zoom: S.zoom, attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false, preserveDrawingBuffer: true });
let styleFailed = false;
map.on('error', e => { if (!styleFailed && !map.isStyleLoaded() && /style|fetch|Failed|NetworkError/i.test(String(e.error && e.error.message))) { styleFailed = true; map.setStyle(RASTER); } });
map.touchZoomRotate.disableRotation();
const isDark = () => S.dark === 'dark' || (S.dark === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
function darken() {
  const set = (id, k, v) => { try { map.setPaintProperty(id, k, v); } catch (e) {} };
  for (const l of map.getStyle().layers) { const id = l.id, t = l.type;
    if (t === 'background') set(id, 'background-color', '#14171c');
    else if (t === 'fill') set(id, 'fill-color', /water/.test(id) ? '#0c2131' : /park|wood|grass|landcover|green/.test(id) ? '#17221b' : /building/.test(id) ? '#22272e' : '#191c21');
    else if (t === 'line') set(id, 'line-color', /water|river/.test(id) ? '#11384f' : /casing/.test(id) ? '#0e1013' : /rail/.test(id) ? '#3a3f47' : /motorway|trunk|primary/.test(id) ? '#5d6672' : /highway|road|street|minor|path/.test(id) ? '#3b424c' : '#3a3f47');
    else if (t === 'symbol') { set(id, 'text-color', '#c5ccd6'); set(id, 'text-halo-color', '#101215'); }
    else if (t === 'raster') { set(id, 'raster-brightness-max', 0.45); set(id, 'raster-saturation', -0.4); } }
}
let ready = false;
map.on('style.load', () => {
  ready = false;
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && l.layout && l.layout['text-field']) { try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ja'], ['get', 'name']]); } catch (e) {} }
  if (isDark()) darken();
  addLayers(); ready = true; refreshFog(); drawRoute(); navLook(); updEst(); drawArea();
});
try { new ResizeObserver(() => document.documentElement.style.setProperty('--sheetH', $('#sheet').offsetHeight + 'px')).observe(document.getElementById('sheet')); } catch (e) {}
if (window.matchMedia) { const mq = matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', () => { if (S.dark === 'auto') map.setStyle(styleFailed ? RASTER : STYLE, { diff: false }); }); }
const empty = () => ({ type: 'FeatureCollection', features: [] });
function chevron() {
  const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d');
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(13, 9); x.lineTo(27, 20); x.lineTo(13, 31); x.stroke();
  return x.getImageData(0, 0, 40, 40);
}
function addLayers() {
  const firstSym = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
  if (!map.hasImage('chev')) map.addImage('chev', chevron(), { pixelRatio: 2 });
  const dk = isDark();
  map.addSource('fogU', { type: 'canvas', canvas: fogCv, coordinates: [[135, 35], [135.01, 35], [135.01, 34.99], [135, 34.99]], animate: false });
  map.addLayer({ id: 'fogU', type: 'raster', source: 'fogU', layout: { visibility: 'none' }, paint: { 'raster-opacity': dk ? 0.5 : 0.42, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, firstSym); fogCvKey = '';
  map.addSource('fog', { type: 'geojson', data: empty() });
  map.addLayer({ id: 'fog', type: 'fill', source: 'fog', paint: { 'fill-color': ['match', ['get', 'k'], 2, '#ff8a1f', 3, '#9aa3ae', 0, '#3b6fd8', '#6f95e8'], 'fill-opacity': ['match', ['get', 'k'], 2, dk ? 0.55 : 0.5, 3, dk ? 0.35 : 0.42, 0, dk ? 0.5 : 0.45, dk ? 0.5 : 0.42] } }, firstSym);
  map.addLayer({ id: 'fog-line', type: 'line', source: 'fog', paint: { 'line-color': dk ? '#0e1013' : '#ffffff', 'line-width': 0.6, 'line-opacity': 0.6 } }, firstSym);
  map.addSource('est', { type: 'geojson', data: empty() });
  map.addLayer({ id: 'est', type: 'line', source: 'est', paint: { 'line-color': '#ff4d4f', 'line-width': 2, 'line-dasharray': [2, 2] } });
  map.addSource('route', { type: 'geojson', data: empty(), lineMetrics: true });
  map.addSource('done', { type: 'geojson', data: empty() });
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': dk ? '#0b0d10' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 17, 13] } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.4, 17, 8], 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#2f6bff', 0.33, '#14b8a6', 0.66, '#f59e0b', 1, '#e3261c'] } });
  map.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': 'chev', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.45, 17, 0.95], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } });
  map.addLayer({ id: 'done', type: 'line', source: 'done', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#8b95a3', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.4, 17, 8] } });
  // ナビ中：この先700mだけを太く・矢印つきで（重なったルートでも次に走る線が分かる）
  map.addSource('ahead', { type: 'geojson', data: empty() });
  map.addLayer({ id: 'ahead-case', type: 'line', source: 'ahead', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 7, 17, 20] } });
  map.addLayer({ id: 'ahead', type: 'line', source: 'ahead', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#1d4ed8', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 17, 13] } });
  map.addLayer({ id: 'ahead-arrows', type: 'symbol', source: 'ahead', minzoom: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 60, 'icon-image': 'chev', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.55, 17, 1.1], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } });
}
function navLook() { if (!ready || !map.getLayer('fog')) return; const dk = isDark(), on = nav && !free;
  applyFogStyle();
  map.setPaintProperty('route', 'line-gradient', on ? ['interpolate', ['linear'], ['line-progress'], 0, '#5b8cff', 1, '#5b8cff'] : ['interpolate', ['linear'], ['line-progress'], 0, '#2f6bff', 0.33, '#14b8a6', 0.66, '#f59e0b', 1, '#e3261c']);
  map.setPaintProperty('route', 'line-opacity', on ? 0.55 : 1); map.setPaintProperty('route-case', 'line-opacity', on ? 0.5 : 1);
  map.setLayoutProperty('route-arrows', 'visibility', on ? 'none' : 'visible');
  if (!on) map.getSource('ahead').setData(empty()); else updAhead(true); }
let aheadT = 0;
let aheadTO = null;
function updAhead(force) { if (!ready || !R || !nav || free) return;
  if (!force && Date.now() - aheadT < 600) { if (!aheadTO) aheadTO = setTimeout(() => { aheadTO = null; updAhead(true); }, 650); return; } aheadT = Date.now();
  const c = R.cum; let i = c.findIndex(x => x > R.prog); if (i < 1) i = 1; const end = R.prog + 700; const pts = [];
  const f = (R.prog - c[i-1]) / Math.max(1e-6, c[i] - c[i-1]); pts.push([R.pts[i-1][1] + (R.pts[i][1] - R.pts[i-1][1]) * f, R.pts[i-1][0] + (R.pts[i][0] - R.pts[i-1][0]) * f]);
  for (let k = i; k < R.pts.length && c[k] <= end; k++) pts.push([R.pts[k][1], R.pts[k][0]]);
  const k2 = c.findIndex(x => x > end); if (k2 > 0) { const g = (end - c[k2-1]) / Math.max(1e-6, c[k2] - c[k2-1]); pts.push([R.pts[k2-1][1] + (R.pts[k2][1] - R.pts[k2-1][1]) * g, R.pts[k2-1][0] + (R.pts[k2][0] - R.pts[k2-1][0]) * g]); }
  map.getSource('ahead').setData(pts.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } } : empty()); }
let targets = new Set(), unreach = new Set(), fogT = 0, fogOn = true;
const hexF = (c, k) => ({ type: 'Feature', properties: { k }, geometry: { type: 'Polygon', coordinates: [h3.cellToBoundary(c, true)] } });
function refreshFog() {
  clearTimeout(fogT); fogT = setTimeout(() => {
    if (!ready) return; const src = map.getSource('fog'); if (!src) return;
    if (!fogOn) { src.setData(empty()); showUnion(false); return; }
    const lowFeats = () => { const feats = []; for (const c of targets) if (!painted.has(c)) feats.push(hexF(c, 2)); return feats; };
    if (map.getZoom() < 12.3) { showUnion(true); src.setData({ type: 'FeatureCollection', features: lowFeats() }); return; }
    const b = map.getBounds(), w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
    let cells; try { cells = h3.polygonToCells([[s, w], [s, e], [n, e], [n, w], [s, w]], 10); } catch (er) { return; }
    if (cells.length > 9000) { showUnion(true); src.setData({ type: 'FeatureCollection', features: lowFeats() }); return; }
    showUnion(false);
    const feats = [];
    for (const c of cells) { if (painted.has(c)) continue;
      const k = targets.has(c) ? 2 : unreach.has(c) ? 3 : fogKnown.has(c) ? 0 : (S.unknownIsFog ? 1 : -1);
      if (k >= 0) feats.push(hexF(c, k)); }
    src.setData({ type: 'FeatureCollection', features: feats });
  }, 120);
}
map.on('moveend', () => { refreshFog(); if (!nav) { S.center = map.getCenter().toArray(); S.zoom = map.getZoom(); saveS(); } loadSpots(); });
map.on('move', () => { if (mode === 'vPlan') updEst(); });

/* ---------- 画面の状態 ---------- */
let mode = 'vPlan';
let curTab = 'map', prevTab = 'map';
function view(id) { mode = id; document.body.dataset.view = id; $$('.view').forEach(v => v.classList.toggle('on', v.id === id));
  document.body.classList.toggle('plan', id === 'vPlan'); document.body.classList.toggle('result', id === 'vResult'); document.body.classList.toggle('nav', id === 'vNav');
  if (ready) { const s = map.getSource('est'); if (s && id !== 'vPlan') s.setData(empty()); } if (id === 'vPlan') { updEst(); showResume(); }
  if (id !== 'vPlan' && typeof setTab === 'function' && curTab !== 'plan') setTab('plan');
  if (typeof setSnap === 'function') setSnap(id === 'vResult' ? 'peek' : 'open'); if (typeof drawArea === 'function' && ready) drawArea(); }
function seg(id, val, cb) { const el = $(id); const set = v => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  set(val); el.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; set(b.dataset.v); cb(b.dataset.v); }); return set; }
const toastEl = $('#toast'); let toastT = 0;
function toast(t, ms = 1600) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), ms); }
function showErr(t) { const e = $('#err'); e.textContent = t || ''; e.classList.toggle('on', !!t); }
function dataNote() {
  $('#dataNote').textContent = painted.size || fogKnown.size
    ? `記録：塗ったマス ${painted.size.toLocaleString()}／確認済みの霧 ${fogKnown.size.toLocaleString()}`
    : 'まだBumpの状態が入っていない。「Bumpの画面を取り込む」で今の塗り状態を反映できる';
}
const setStart = seg('#sStart', S.start, v => { S.start = v; saveS(); updEst(); });
const setGoal = seg('#sGoal', S.goal, v => { S.goal = v; saveS(); updEst(); });
seg('#sSim', S.sim, v => { S.sim = +v; saveS(); });
seg('#sDark', S.dark, v => { S.dark = v; saveS(); map.setStyle(styleFailed ? RASTER : STYLE, { diff: false }); });
const fmtMin = m0 => { const m = Math.round(m0); return m >= 60 ? `${Math.floor(m/60)}時間${m%60 ? (m%60) + '分' : ''}` : `${m}分`; };
const MODES = { moto: { name: 'バイク', kmh: 17, min: 10, max: 120, step: 5 }, car: { name: '車', kmh: 16, min: 10, max: 120, step: 5 }, bike: { name: '自転車', kmh: 11, min: 4, max: 60, step: 1 }, walk: { name: '徒歩', kmh: 4.2, min: 1, max: 20, step: 0.5 } };
const MODE_SVG = {};
document.querySelectorAll('#sMode button').forEach(b => { MODE_SVG[b.dataset.v] = b.querySelector('svg').outerHTML; });
const fmtTime = km => fmtMin(km / MODES[S.mode].kmh * 60);
const bud = $('#budget');
const budText = () => { $('#budV').textContent = S.budget; $('#budT').textContent = `${MODES[S.mode].name}で約${fmtTime(S.budget)}`; if (typeof updPeek === 'function') updPeek(); };
function setBudget(v) { const M = MODES[S.mode]; v = Math.round(Math.min(M.max, Math.max(M.min, v)) / M.step) * M.step; S.budget = +v.toFixed(1); S.budgetBy[S.mode] = S.budget; bud.value = S.budget; budText(); saveS(); updEst(); }
function budRange() { const M = MODES[S.mode]; bud.min = M.min; bud.max = M.max; bud.step = M.step; bud.value = S.budget; budText(); }
budRange(); bud.addEventListener('input', () => setBudget(+bud.value));
$('#budMinus').addEventListener('click', () => setBudget(S.budget - MODES[S.mode].step * (S.mode === 'walk' ? 1 : S.budget > 40 ? 2 : 1)));
$('#budPlus').addEventListener('click', () => setBudget(S.budget + MODES[S.mode].step * (S.mode === 'walk' ? 1 : S.budget >= 40 ? 2 : 1)));
// 選ぶカード（aria-checked）
function radio(id, val, cb) { const el = $(id); const set = v => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === String(v))));
  set(val); el.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; set(b.dataset.v); cb(b.dataset.v); }); return set; }
const setModeUI = radio('#sMode', S.mode, v => setMode(v));
function setMode(v) { S.mode = v; S.budget = S.budgetBy[v] ?? S.budget; setModeUI(v); budRange(); saveS(); updEst(); updPeek(); }
// 走り方
const PRESET = { thorough: { cover: 100, turn: 0, u: 'ok', narrow: 'ok', note: '取りこぼしゼロ優先。細かい路地も全部通る。曲がる回数は多め。' },
  balance: { cover: 96, turn: 1, u: 'normal', narrow: 'ok', note: 'おすすめ。遠回りが大きい数マスだけ後回しにして、右折やUターンも控えめ。' },
  relaxed: { cover: 85, turn: 2, u: 'avoid', narrow: 'avoid', note: '疲れにくさ優先。曲がる回数とUターンを大きく減らし、細い道は避ける。埋める割合は85%。' } };
let setTurn, setU, setNarrow;
function syncAdv() { const p = PRESET[S.style];
  const cv = S.cover ?? p.cover; $('#cover').value = cv; $('#coverV').textContent = cv;
  setTurn(S.turnLevel ?? p.turn); setU(S.uturn ?? p.u); setNarrow(S.narrow ?? p.narrow);
  $('#styleNote').textContent = p.note + (S.cover != null || S.turnLevel != null || S.uturn != null || S.narrow != null ? '（細かい設定を変更中）' : ''); }
seg('#sStyle', S.style, v => { S.style = v; S.cover = S.turnLevel = S.uturn = S.narrow = null; saveS(); syncAdv(); updEst(); });
setTurn = seg('#sTurn', 1, v => { S.turnLevel = +v; saveS(); syncAdv(); });
setU = seg('#sU', 'normal', v => { S.uturn = v; saveS(); syncAdv(); });
setNarrow = seg('#sNarrow', 'ok', v => { S.narrow = v; saveS(); syncAdv(); });
seg('#sDead', S.deadEnd || 'avoid', v => { S.deadEnd = v; saveS(); });
$('#cover').addEventListener('input', e => { S.cover = +e.target.value; $('#coverV').textContent = S.cover; saveS(); updEst(); });
$('#bAdvReset').addEventListener('click', () => { S.cover = S.turnLevel = S.uturn = S.narrow = null; saveS(); syncAdv(); });
syncAdv();
function styleArgs() { const p = PRESET[S.style]; const o = { style: S.style };
  if (S.cover != null) o.cover = S.cover / 100; if (S.turnLevel != null) o.turnLevel = S.turnLevel; if (S.uturn != null && S.uturn !== 'normal') o.uturn = S.uturn;
  if ((S.narrow ?? p.narrow) === 'avoid' && S.narrow != null) o.narrow = 'avoid'; o.avoidToll = S.avoidToll !== false; o.mode = S.mode; o.deadEnd = S.deadEnd || 'avoid'; return o; }
// 十字まわりの目安（範囲・マス数・開拓率）
let estT = 0;
function updEst() { cancelAnimationFrame(estT); if (curTab !== 'plan' || S.areaMode !== 'cross') { const s0 = ready && map.getSource('est'); if (s0) s0.setData(empty()); return; } estT = requestAnimationFrame(() => {
  if (!ready || mode !== 'vPlan') return; const src = map.getSource('est'); if (!src) return;
  const ctr = crossLL();
  const st = S.start === 'home' ? S.home : S.lastPos, gl = goalPoint(st);
  const commute = (st ? hav(st[0], st[1], ctr[0], ctr[1]) : 0) + (gl ? hav(ctr[0], ctr[1], gl[0], gl[1]) : 0);
  const areaKm = S.budget - commute * 1.3 / 1000;
  const cc = h3.latLngToCell(ctr[0], ctr[1], 10);
  let pnt = 0, tot = 0; for (const x of h3.gridDisk(cc, 7)) { tot++; if (painted.has(x)) pnt++; }
  const rate = `このあたりの開拓率 ${Math.round(pnt / tot * 100)}%`;
  if (areaKm < Math.min(3, S.budget * 0.4)) { src.setData(empty()); estTxt = st ? `遠すぎ：行き帰りだけで約${Math.round(commute * 1.3 / 1000)}km。十字を近くにするか距離を増やす` : rate; $('#est').textContent = estTxt; $('#crossTxt').textContent = estTxt; updPeek(); return; }
  const cover = (S.cover ?? PRESET[S.style].cover) / 100;
  const want = Math.round(areaKm * 1000 / 150 / cover);
  const disk = h3.gridDisk(cc, 30), arr = [];
  for (const x of disk) { if (painted.has(x)) continue; if (!S.unknownIsFog && !fogKnown.has(x)) continue; const q = h3.cellToLatLng(x); arr.push(hav(ctr[0], ctr[1], q[0], q[1])); }
  arr.sort((a, b) => a - b);
  const r = arr.length ? Math.max(250, arr[Math.min(arr.length - 1, want - 1)] + 70) : 300;
  const ring = []; const dl = r / 111320, dn = r / (111320 * Math.cos(ctr[0] * RAD));
  for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI; ring.push([ctr[1] + dn * Math.cos(a), ctr[0] + dl * Math.sin(a)]); }
  src.setData({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
  const nn = Math.min(Math.round(want * cover), arr.length); estTxt = `約${nn}マス塗れそう・半径${fmtKm(r)}`;
  $('#est').textContent = `約${nn}マス｜${rate}`; $('#crossTxt').textContent = `十字の周り 半径${fmtKm(r)}に約${nn}マス。${rate}。地図を動かして合わせる`; updPeek();
}); }

/* ---------- 現在地 ---------- */
const meEl = document.createElement('div');
meEl.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="17" fill="#2f6bff" fill-opacity=".2"/><path d="M20 6l9 24-9-5-9 5z" fill="#2f6bff" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>';
const me = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' }); let meOn = false;
const showMe = (lat, lon) => { me.setLngLat([lon, lat]); if (!meOn) { me.addTo(map); meOn = true; } };
function getPos() { return new Promise((res, rej) => {
  if (!navigator.geolocation) return rej(new Error('この端末では位置情報が使えない'));
  navigator.geolocation.getCurrentPosition(p => { const v = [p.coords.latitude, p.coords.longitude]; S.lastPos = v; saveS(); res(v); },
    e => rej(new Error(e.code === 1 ? '位置情報が許可されてない。iPhoneの設定 → プライバシー → 位置情報サービス → Safari（またはこのアプリ）を「使用中のみ」にして' : '現在地が取れなかった。空が見える所でもう一回')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
}); }
$('#bLoc').addEventListener('click', async () => {
  if (nav) { setFollow(true); return; }
  try { const p = await getPos(); showMe(p[0], p[1]); map.easeTo({ center: [p[1], p[0]], zoom: Math.max(map.getZoom(), 14) }); } catch (e) { toast(e.message, 4500); }
});
let headUp = true;
$('#bView').addEventListener('click', () => { headUp = !headUp; $('#bView').setAttribute('aria-pressed', String(headUp)); if (!headUp) map.easeTo({ bearing: 0, pitch: 0 }); setFollow(true); });
$('#bFog').addEventListener('click', () => { fogOn = !fogOn; $('#bFog').setAttribute('aria-pressed', String(fogOn)); refreshFog(); });

/* ---------- 計算ワーカー ---------- */
let worker = null, reqId = 0; const pending = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker('worker.js?v=3.9.0');
  worker.onmessage = ev => { const m = ev.data;
    if (m.type === 'progress') { $('#busyMsg').textContent = m.msg; if (m.pct != null) $('#prog i').style.width = m.pct + '%'; return; }
    const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
    m.type === 'error' ? p.rej(new Error(m.message)) : p.res(m.result); };
  worker.onerror = e => { for (const p of pending.values()) p.rej(new Error('計算エンジンでエラー：' + (e.message || ''))); pending.clear(); logErr('worker: ' + (e.message || ''));
    // 計算エンジンが壊れたら作り直す（次の計算で新しく起動）
    try { worker.terminate(); } catch (x) {} worker = null; };
  return worker;
}
const CALL_MS = { plan: 300000, prefetch: 600000, roads: 120000, pois: 90000 };
const call = (type, payload) => new Promise((res, rej) => { const id = ++reqId;
  // いつまでも「計算中」にならないよう、時間切れを決めておく
  const tm = setTimeout(() => { if (!pending.has(id)) return; pending.delete(id); rej(new Error('時間がかかりすぎたので止めた（電波が弱いかサーバーが混んでいる）。もう一度押すと続きから速く計算できる')); }, CALL_MS[type] || 60000);
  pending.set(id, { res: v => { clearTimeout(tm); res(v); }, rej: e => { clearTimeout(tm); rej(e); } });
  if (window.__bnEndpoints && payload && !payload.endpoints) payload.endpoints = window.__bnEndpoints; getWorker().postMessage({ id, type, payload }); });

/* ---------- ルート計画 ---------- */
let R = null, planArgs = null, lastResult = null;
function goalPoint(start) { if (S.goal === 'home') return S.home; if (S.goal === 'pt' && S.goalPt) return [S.goalPt.lat, S.goalPt.lon]; return start; }
async function doPlan(args) {
  view('vBusy'); showErr(''); $('#prog i').style.width = '2%'; $('#busyMsg').textContent = '準備中';
  try {
    const r = await call('plan', Object.assign({ rPaint: S.rPaint }, args));
    planArgs = args; lastResult = r; setRoute(r); if (r.note) toast(r.note, 6000);
    if (S.autoOffline !== false) setTimeout(() => saveRouteTiles(true), 1500);
    targets = new Set(r.targets); unreach = new Set(r.unreach || []); refreshFog();
    showResult(r); view('vResult'); saveActive();
    const xs = r.pts.map(p => p[1]), ys = r.pts.map(p => p[0]);
    requestAnimationFrame(() => map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 50, bottom: sheetVis() + 24, left: 30, right: 70 }, duration: 600 }));
    return true;
  } catch (e) { console.warn('plan failed', e && e.stack || e); view('vPlan'); setSnap('open'); showErr(e.message); return false; }
}
function showResult(r) {
  $('#rTitle').textContent = r.tooShort ? '距離が足りないけど、最小のルートを作った' : 'ルートができた';
  const md = r.travel || S.mode; $('#rKm').textContent = r.km.toFixed(1); $('#rCells').textContent = r.paintNew; $('#rTurns').textContent = r.turns;
  $('#rTime').textContent = '約' + (r.sec ? fmtMin(r.sec / 60) : fmtTime(r.km)); $('#rSub').textContent = `${MODES[md].name}・${r.km.toFixed(1)}km・${r.paintNew}マス塗る`;
  const box = $('#rModes'); box.textContent = '';
  for (const m of ['moto', 'car', 'bike', 'walk']) { const b = document.createElement('button'); const sec = r.secs && !((md === 'bike' || md === 'walk') && (m === 'moto' || m === 'car')) ? r.secs[m] : r.km / MODES[m].kmh * 3600;
    b.innerHTML = MODE_SVG[m] + `<b>${fmtMin(sec / 60)}</b>`; b.setAttribute('aria-label', `${MODES[m].name} ${fmtMin(sec / 60)}`); if (m === md) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { if (m === md || !planArgs) return; setMode(m); doPlan(Object.assign({}, planArgs, { mode: m })); }); box.appendChild(b); }
  const a = r.seg[0], b = Math.max(r.seg[1] - r.seg[0], 0), c = Math.max(r.km - r.seg[1], 0), t = a + b + c || 1;
  const bars = $$('#bars i'); bars[0].style.width = (a / t * 100) + '%'; bars[1].style.width = (b / t * 100) + '%'; bars[2].style.width = (c / t * 100) + '%';
  $('#barl').innerHTML = ''; for (const [l, v] of [['行き', a], ['塗る区間', b], ['帰り', c]]) { const s = document.createElement('span'); s.textContent = `${l} ${v.toFixed(1)}km`; $('#barl').appendChild(s); }
  const w = $('#rWarn'); w.textContent = r.tooShort ? `行き帰りだけで約${r.minKm.toFixed(0)}kmかかる。距離を増やすか、十字をもっと近くに合わせると、たくさん塗れる。` : ''; w.classList.toggle('on', !!r.tooShort);
  $('#rNote').textContent = `曲がる回数 ${r.turns}回（1kmあたり${(r.turns / r.km).toFixed(1)}回）・Uターン ${r.uturns}回。オレンジ${r.targets.length}マスを全部通る。塗れるマスの内訳：確認済みの霧 ${r.newFog}／未確認 ${r.newUnknown}。`
    + (r.skipped && r.skipped.length ? `効率が悪い${r.skipped.length}マスは後回しにした。` : '') + (r.unreach && r.unreach.length ? `灰色の${r.unreach.length}マスは近くに走れる道がない。` : '');
}
$('#bPlanPk').addEventListener('click', () => $('#bPlan').click());
$('#bPlan').addEventListener('click', async () => {
  if (S.areaMode === 'draw' && !S.area) { enterDraw(); return; }
  const center = crossLL(); showErr('');
  let start; const btn = $('#bPlan');
  try {
    if (S.start === 'home') { if (!S.home) throw new Error('家が未登録。メニュー →「家」で登録して'); start = S.home; }
    else { btn.disabled = true; btn.textContent = '現在地を取得中…'; start = await getPos(); }
  } catch (e) { btn.disabled = false; btn.textContent = 'ルートを作る'; showErr(e.message); setSnap('open'); return; }
  btn.disabled = false; btn.textContent = 'ルートを作る';
  const goal = goalPoint(start); if (!goal) { showErr('ゴールが未設定。家を登録するか、ピンをゴールにして'); return; }
  doPlan(Object.assign({ start, goal, center, budgetKm: S.budget, area: S.areaMode === 'draw' && S.area ? S.area.pts : null, painted: [...painted], fog: [...fogKnown], unknownIsFog: S.unknownIsFog, via: S.via.map(v => [v.lat, v.lon]) }, styleArgs()));
});
$('#bCancel').addEventListener('click', () => { if (worker) { worker.terminate(); worker = null; } pending.clear(); view('vPlan'); });
$('#bBack').addEventListener('click', () => { R = null; targets = new Set(); unreach = new Set(); drawRoute(); refreshFog(); store.set('active', null); view('vPlan'); });
function setRoute(r) {
  R = { pts: r.pts, cum: r.cum, man: r.man, L: r.cum[r.cum.length - 1], prog: 0, mi: 0, lims: r.lims || [], sec: r.sec || 0 };
  R.man.forEach(m => { m.s1 = m.s2 = false; });
  drawRoute(); if (nav) updAhead(true);
}
function drawRoute() {
  if (!ready) return;
  const line = R ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: R.pts.map(p => [p[1], p[0]]) } } : null;
  map.getSource('route').setData(line ? { type: 'FeatureCollection', features: [line] } : empty());
  map.getSource('done').setData(empty());
}
const today = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`; };
$('#bGpx').addEventListener('click', () => {
  if (!R) return;
  const g = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Bump開拓ナビ" xmlns="http://www.topografix.com/GPX/1/1">', `<trk><name>開拓ルート ${today()}</name><trkseg>`]
    .concat(privPts(R.pts).map(p => `<trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}"/>`), ['</trkseg></trk>', '</gpx>']).join('\n');
  download(new Blob([g], { type: 'application/gpx+xml' }), `bump-route-${today()}.gpx`);
});
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
async function share(text) { try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('コピーした'); } catch (e) { toast('共有できなかった'); } }
$('#bShare').addEventListener('click', () => { if (!lastResult) return; const r = lastResult;
  share(`今日のBump開拓ルート：${r.km.toFixed(1)}km・${r.paintNew}マス塗る予定（目安${r.sec ? fmtMin(r.sec / 60) : fmtTime(r.km)}）`); });

/* ---------- 音 ---------- */
let actx = null;
function beep(f1 = 880, f2 = 1320) { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f1, actx.currentTime); o.frequency.setValueAtTime(f2, actx.currentTime + 0.07);
  g.gain.setValueAtTime(0.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, actx.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.22);
  o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.25); } catch (e) {} }
let jaVoice = null;
function speak(t, force) { if ((!S.voice && !force) || !window.speechSynthesis) return; try { const u = new SpeechSynthesisUtterance(t); u.lang = 'ja-JP'; u.rate = 1.08;
  if (!jaVoice) jaVoice = speechSynthesis.getVoices().find(v => /ja/i.test(v.lang)); if (jaVoice) u.voice = jaVoice; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }

/* ---------- ナビ ---------- */
const PH = { 'left': '左', 'right': '右', 'slight-left': '斜め左', 'slight-right': '斜め右', 'sharp-left': '大きく左', 'sharp-right': '大きく右', 'keep-left': '左側の道へ', 'keep-right': '右側の道へ', 'uturn': 'Uターン', 'deadend': '突き当たりで折り返し', 'via': '寄り道ポイント', 'arrive': 'ゴール' };
const ANG = { 'left': -90, 'right': 90, 'slight-left': -45, 'slight-right': 45, 'sharp-left': -135, 'sharp-right': 135, 'keep-left': -28, 'keep-right': 28 };
function arrowSvg(type) {
  if (type === 'uturn' || type === 'deadend') return '<path d="M62 88V40a18 18 0 0 0-36 0v14" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round"/><path d="M12 48l14 18 14-18z" fill="#fff"/>';
  if (type === 'arrive' || type === 'via') return '<path d="M30 92V14" stroke="#fff" stroke-width="8" stroke-linecap="round"/><path d="M30 14h46l-10 14 10 14H30z" fill="#ff8a1f"/>';
  if (type === 'free') return '<path d="M50 10l30 17v34L50 78 20 61V27z" fill="#ff8a1f"/>';
  return `<g transform="rotate(${ANG[type] || 0} 50 56)"><path d="M50 92V30" stroke="#fff" stroke-width="12" stroke-linecap="round"/><path d="M50 6l22 30H28z" fill="#fff"/></g>`;
}
let nav = false, free = false, follow = true, watchId = null, simT = null, wake = null, offCount = 0, rerouting = false, lastReroute = 0;
let todayPaint = 0, lastDoneUpd = 0, startedAt = 0, rodeM = 0, lastFix = null, eco = false, track = [], lastSave = 0, targetsTotal = 0;
let distAt = null, simPainted = new Set(), trip = { maxK: 0, movMs: 0, lastT: 0, ring: [] }, lastFixT = 0, gpsSaid = false, gpsLostOn = false, navKind = '';
function setFollow(v) { follow = v; document.body.classList.toggle('free-look', nav && !v); }
$('#bFollow').addEventListener('click', () => setFollow(true));
async function startNav(kind) {
  free = kind === 'free'; if (!free && !R) return;
  nav = true; setFollow(true); todayPaint = 0; offCount = 0; rodeM = 0; lastFix = null; startedAt = Date.now(); track = []; targetsTotal = targets.size;
  tripReset(); lastFixT = Date.now(); gpsSaid = false; askPersist(); navKind = kind; simPainted = new Set(); distAt = null;
  // 前のナビ・試走の数字が残らないように
  $('#spdV').textContent = '–'; updSpeed.v = null; spdBuf.length = 0; spdPrev = null; overN = 0; $('#spd').classList.remove('over'); $('#nLeft').textContent = kind === 'free' ? '0.0' : '–'; $('#nTarget').textContent = kind === 'free' ? '0分' : '–';
  view('vNav'); navLook(); $('#nPaint').textContent = '0'; $('#nPaintL').textContent = kind === 'sim' ? '試走で通った' : '今日塗った';
  $('#nLeftL').textContent = free ? '走った km' : '残り km'; $('#nTargetL').textContent = free ? '経過' : '目標の残り';
  $('#bReplan').style.display = free ? 'none' : ''; $('#bRest').style.display = free ? 'none' : '';
  if (free) { $('#arrow').innerHTML = arrowSvg('free'); $('#mdist').textContent = '記録中'; $('#mtext').textContent = '走ったマスを塗っていく'; $('#mnext').style.display = 'none'; $('#pbar').style.width = '0'; }
  else updTargetsLeft();
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
  speak(kind === 'sim' ? '試走を始めます' : free ? '記録を始めます' : 'ナビを開始します。安全運転でいこう', true);
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  if (R && !free) showMe(R.pts[0][0], R.pts[0][1]);
  if (kind === 'sim') startSim(); else watchId = navigator.geolocation.watchPosition(p => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.heading, p.coords.speed),
    e => toast(e.code === 1 ? '位置情報が許可されてない' : '現在地が取れない…', 3000), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  saveActive();
}
function stopNav(msg, arrived) {
  if (!nav) return;
  const mins = Math.round((Date.now() - startedAt) / 60000), wasSim = simT != null;
  if (rodeM > 200 || todayPaint > 0) { const log = store.get('log', []); const d = new Date();
    log.unshift({ d: `${d.getMonth()+1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, km: +(rodeM / 1000).toFixed(1), cells: todayPaint, min: mins, sim: wasSim, mov: Math.round(trip.movMs / 60000), avg: tripAvg(), max: Math.round(trip.maxK) });
    store.set('log', log.slice(0, 40));
    if (!wasSim && track.length > 10) { const tr = store.get('tracks', []); tr.unshift({ t: Date.now(), p: track.slice(0, 6000) }); while (!store.set('tracks', tr.slice(0, 8)) && tr.length > 1) tr.pop(); } }
  nav = false; eco = false; $('#eco').classList.remove('on'); setFollow(true); if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; clearInterval(simT); simT = null;
  try { wake && wake.release(); } catch (e) {} wake = null;
  store.set('painted', [...painted]); unionDirty = true; mirrorSave(); saveFog();
  if (arrived) store.set('active', null); else saveActive();
  map.easeTo({ pitch: 0, bearing: 0 }); view(R && !free ? 'vResult' : 'vPlan'); navLook(); dataNote();
  gpsLost(false);
  if (rodeM > 200 || todayPaint > 0) showTrip(mins, wasSim); else if (msg) toast(msg, 4000);
}
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'hidden') { if (nav) saveActive(); store.set('painted', [...painted]); unionDirty = true; mirrorSave(); }
  if (nav && document.visibilityState === 'visible' && navigator.wakeLock) { try { wake = await navigator.wakeLock.request('screen'); } catch (e) {} } });
$('#bGo').addEventListener('click', () => startNav('gps'));
$('#bSim').addEventListener('click', () => startNav('sim'));
$('#bFree').addEventListener('click', () => startNav('free'));
holdBtn($('#bStop'), 900, () => stopNav(`今日は${todayPaint}マス塗った`));
map.on('dragstart', () => { if (nav) setFollow(false); });
function startSim() {
  const v = 8.3;
  simT = setInterval(() => { if (!R) return; const d = Math.min(R.L, (R.prog || 0) + v * S.sim);
    const p = pointAt(d), q = pointAt(Math.min(R.L, d + 8));
    onFix(p[0] + (Math.random() - 0.5) * 0.00004, p[1] + (Math.random() - 0.5) * 0.00005, 8, brg(p[0], p[1], q[0], q[1]), v); }, 1000);
}
function pointAt(d) { const c = R.cum; let lo = 0, hi = c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= d) lo = m; else hi = m; }
  const f = c[hi] > c[lo] ? (d - c[lo]) / (c[hi] - c[lo]) : 0; return [R.pts[lo][0] + (R.pts[hi][0] - R.pts[lo][0]) * f, R.pts[lo][1] + (R.pts[hi][1] - R.pts[lo][1]) * f]; }
function projSeg(la, lo, a, b) { const k = Math.cos(la * RAD) * 111320, m = 111320;
  const ax = (a[1] - lo) * k, ay = (a[0] - la) * m, bx = (b[1] - lo) * k, by = (b[0] - la) * m, dx = bx - ax, dy = by - ay, L2 = dx*dx + dy*dy;
  let t = L2 ? -(ax*dx + ay*dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); return [Math.hypot(ax + dx*t, ay + dy*t), t]; }
function match(la, lo) {
  let best = Infinity, bd = R.prog; const c = R.cum;
  let lo2 = 0, hi2 = c.length - 1; while (hi2 - lo2 > 1) { const m = (lo2 + hi2) >> 1; if (c[m] <= R.prog - 60) lo2 = m; else hi2 = m; }
  for (let i = lo2; i < R.pts.length - 1 && c[i] <= R.prog + 450; i++) { const [d, t] = projSeg(la, lo, R.pts[i], R.pts[i+1]); const along = c[i] + (c[i+1] - c[i]) * t;
    const sc = d + (along < R.prog - 5 ? 15 : 0) + Math.max(0, along - R.prog - 30) * 0.05; if (sc < best) { best = sc; bd = along; } }
  return [best, bd];
}
function paintAt(la, lo, acc) {
  if (acc != null && acc > 40) return;
  const c = h3.latLngToCell(la, lo, 10);
  if (painted.has(c)) return;
  // 試走では本当の記録に塗らない（前は試走のマスも塗った扱いになっていた）
  if (navKind === 'sim') { if (simPainted.has(c)) return; simPainted.add(c); todayPaint++; $('#nPaint').textContent = todayPaint; if (targets.has(c)) updTargetsLeft(); return; }
  painted.add(c); fogKnown.delete(c); savePainted(); todayPaint++; $('#nPaint').textContent = todayPaint;
  if (targets.has(c)) updTargetsLeft(); beep(); toast(`+1マス（今日 ${todayPaint}）`, 900); refreshFog();
  if (S.voiceProg && todayPaint % 25 === 0) setTimeout(() => speak(`${todayPaint}マス塗りました`), 600);
}
function onFix(la, lo, acc, heading, speed) {
  if (!nav) return;
  lastFixT = Date.now(); if (gpsLostOn) gpsLost(false);
  // 走った距離：止まっている時のGPSのふらつきを足さない（精度の半分以上動いた時だけ足す）
  if (acc == null || acc <= 40) { if (!distAt) distAt = [la, lo]; else { const dd = hav(distAt[0], distAt[1], la, lo), moving = speed != null && speed > 1.2;
    if (dd >= 300) distAt = [la, lo]; else if (dd > Math.max(6, (acc || 10) * 0.6) || (moving && dd > 3)) { rodeM += dd; if (navKind !== 'sim') odoAdd(dd); distAt = [la, lo]; } } }
  updSpeed(la, lo, speed, acc);
  if ((acc == null || acc <= 30) && (!track.length || hav(track[track.length-1][0], track[track.length-1][1], la, lo) > 8)) track.push([+la.toFixed(6), +lo.toFixed(6)]);
  paintAt(la, lo, acc);
  if (Date.now() - lastSave > 15000) { lastSave = Date.now(); saveActive(); }
  let hd = (speed != null && speed > 1.5 && heading != null && !isNaN(heading)) ? heading : null;
  if (free || !R) {
    if (hd == null && lastFix && hav(lastFix[0], lastFix[1], la, lo) > 3) hd = brg(lastFix[0], lastFix[1], la, lo);
    lastFix = [la, lo]; showMe(la, lo); if (hd != null) me.setRotation(hd);
    if (follow && !eco) map.easeTo({ center: [lo, la], bearing: headUp && hd != null ? hd : map.getBearing(), pitch: headUp ? 45 : 0, zoom: 16.5, duration: 900, offset: [0, Math.round(window.innerHeight * 0.12)] });
    $('#nLeft').textContent = (rodeM / 1000).toFixed(1); $('#nTarget').textContent = Math.round((Date.now() - startedAt) / 60000) + '分';
    $('#mtext').textContent = `今日 ${todayPaint}マス塗った`; updEco('free', 0, ''); return;
  }
  const [dist, along] = match(la, lo);
  if (dist <= 38) { R.prog = Math.max(R.prog - 5, along); offCount = 0; $('#offr').style.display = 'none'; }
  else if (dist > 45) { offCount++; if (offCount >= 3 && !rerouting && Date.now() - lastReroute > 7000) doReroute(la, lo, hd); }
  if (hd == null) { const p = pointAt(R.prog), q = pointAt(Math.min(R.L, R.prog + 15)); hd = brg(p[0], p[1], q[0], q[1]); }
  lastFix = [la, lo]; showMe(la, lo); me.setRotation(hd);
  if (follow && !eco) map.easeTo({ center: [lo, la], bearing: headUp ? hd : 0, pitch: headUp ? 50 : 0, zoom: 17, duration: 900, offset: [0, Math.round(window.innerHeight * 0.16)] });
  while (R.mi < R.man.length - 1 && R.man[R.mi].d < R.prog - 8) R.mi++;
  const m = R.man[R.mi], dm = Math.max(0, m.d - R.prog), nx = R.man[R.mi + 1];
  const label = m.type === 'arrive' ? 'ゴール' : m.type === 'via' ? (m.name || '寄り道ポイント') : PH[m.type] + (m.name ? '　' + m.name : '');
  const dtxt = dm >= 1000 ? (dm / 1000).toFixed(1) + 'km' : (dm < 20 ? '今' : Math.round(dm / 10) * 10 + 'm');
  $('#arrow').innerHTML = arrowSvg(m.type); $('#mdist').textContent = dtxt; $('#mtext').textContent = label;
  const soon = nx && nx.d - m.d < 70 && m.type !== 'arrive';
  $('#mnext').style.display = soon ? 'block' : 'none'; if (soon) $('#mnext').textContent = `そのあとすぐ ${PH[nx.type]}`;
  updEco(m.type, dtxt, label, soon ? `そのあとすぐ ${PH[nx.type]}` : '');
  const tail = soon ? `、すぐ${PH[nx.type]}` : '';
  if (m.type !== 'arrive') {
    const gap = m.d - (R.man[R.mi - 1] ? R.man[R.mi - 1].d : -1e9), say1 = m.type === 'via' ? `${m.name || '寄り道ポイント'}です` : `${PH[m.type]}です`;
    const v = speed != null && speed > 1 ? speed : 9; // m/s（速いほど早めに言う）
    const far = Math.max(170, Math.min(320, v * 13)), near = Math.max(45, Math.min(90, v * 4.5));
    if (!m.s1 && dm <= far && dm > near + 15 && gap > far * 0.8) { m.s1 = true; speak(`${Math.round(dm / 10) * 10}メートル先、${say1}`); }
    if (!m.s2 && dm <= near) { m.s2 = m.s1 = true; speak(m.type === 'via' ? `まもなく${m.name || '寄り道ポイント'}です` : `まもなく${PH[m.type]}${tail}`); }
  }
  $('#nLeft').textContent = ((R.L - R.prog) / 1000).toFixed(1);
  { const el = (Date.now() - startedAt) / 3600000, plan = R.sec ? (R.L / 1000) / (R.sec / 3600) : 17, kmh = rodeM > Math.min(2500, plan * 150) && el > 0.08 ? Math.max(plan * 0.5, Math.min(plan * 1.8, 0.5 * plan + 0.5 * rodeM / 1000 / el)) : plan;
    const eta = new Date(Date.now() + (R.L - R.prog) / 1000 / kmh * 3600000); $('#nLeftL').textContent = `残りkm・着${eta.getHours()}:${String(eta.getMinutes()).padStart(2, '0')}`; }
  $('#pbar').style.width = (R.prog / R.L * 100).toFixed(1) + '%';
  if (!eco) updAhead();
  if (!eco && Date.now() - lastDoneUpd > 1500) { lastDoneUpd = Date.now(); const k = R.cum.findIndex(c => c > R.prog);
    map.getSource('done').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: R.pts.slice(0, Math.max(2, k)).map(p => [p[1], p[0]]).concat([[lo, la]]) } }); }
  if (R.L - R.prog < 25) { speak(`ゴールです。今日は${todayPaint}マス塗りました。おつかれさま`); stopNav(`ゴール！今日は${todayPaint}マス塗った`, true); }
}
function updTargetsLeft() { let n = 0; for (const c of targets) if (!painted.has(c) && !(navKind === 'sim' && simPainted.has(c))) n++; $('#nTarget').textContent = n;
  if (nav && targetsTotal > 20 && S.voiceProg) { const done = 1 - n / targetsTotal; if (!updTargetsLeft.h && done >= 0.5) { updTargetsLeft.h = true; setTimeout(() => speak('目標のマスの半分を塗りました'), 900); } } }
function updEco(type, dtxt, label, next) { if (!eco) return;
  $('#ecoArrow').innerHTML = arrowSvg(type); $('#ecoDist').textContent = type === 'free' ? '記録中' : dtxt; $('#ecoText').textContent = type === 'free' ? '' : label; $('#ecoNext').textContent = next || '';
  $('#ecoStat').textContent = `今日 ${todayPaint}マス` + (R && !free ? `・残り ${((R.L - R.prog) / 1000).toFixed(1)}km` : `・${(rodeM / 1000).toFixed(1)}km`); }
$('#bEco').addEventListener('click', () => { eco = true; $('#eco').classList.add('on'); updEco(free ? 'free' : (R ? R.man[R.mi].type : 'free'), $('#mdist').textContent, $('#mtext').textContent, ''); });
$('#eco').addEventListener('click', () => { eco = false; $('#eco').classList.remove('on'); updAhead(true); });
function aheadPts(len = 3500, step = 15) { const out = []; const c = R.cum; let i = 1;
  for (let d = R.prog; d <= Math.min(R.L, R.prog + len); d += step) { while (i < c.length - 1 && c[i] < d) i++; const f = (d - c[i-1]) / Math.max(1e-6, c[i] - c[i-1]);
    out.push([R.pts[i-1][0] + (R.pts[i][0] - R.pts[i-1][0]) * f, R.pts[i-1][1] + (R.pts[i][1] - R.pts[i-1][1]) * f, d]); }
  if (out.length < 2) out.push([R.pts[R.pts.length - 1][0], R.pts[R.pts.length - 1][1], R.L]); return out; }
function spliceRoute(r) { // ワーカーが返した「今の位置→元のルートに合流」の部分を、残りのルートにつなぐ
  if (!r.part) return r;
  const j = R.cum.findIndex(c => c > r.joinD + 2); const last = r.pts[r.pts.length - 1], base = r.cum[r.cum.length - 1];
  if (j < 0) { const L = base; return { pts: r.pts, cum: r.cum, lims: r.lims || [], man: r.man.concat([{ i: r.pts.length - 1, d: L, type: 'arrive', angle: 0, name: '' }]) }; }
  const c0 = base + hav(last[0], last[1], R.pts[j][0], R.pts[j][1]);
  const pts = r.pts.concat(R.pts.slice(j)), cum = r.cum.concat(R.cum.slice(j).map(c => c0 + c - R.cum[j]));
  const man = r.man.concat(R.man.filter(m => m.d > r.joinD + 3).map(m => ({ i: m.i - j + r.pts.length, d: c0 + m.d - R.cum[j], type: m.type, angle: m.angle, name: m.name })));
  const lims = (r.lims || []).concat((R.lims || []).filter(x => x[0] > r.joinD).map(x => [c0 + x[0] - R.cum[j], x[1]]));
  return { pts, cum, man, lims, sec: R.sec };
}
async function doReroute(la, lo, heading) {
  rerouting = true; lastReroute = Date.now(); $('#offr').style.display = 'block';
  try { const r = await call('reroute', { pos: [la, lo], heading, progress: R.prog, ahead: aheadPts(), style: styleArgs() }); setRoute(spliceRoute(r)); speak('ルートを外れたので、戻り道を案内します'); saveActive(); }
  catch (e) { toast(e.message === 'no route' ? 'ルートの外に出た。「作り直す」で組み直せる' : '戻り道が見つからない：' + e.message, 3500); }
  finally { rerouting = false; offCount = 0; $('#offr').style.display = 'none'; }
}
async function replanFromHere(extra) {
  const base = planArgs || (store.get('active', {}) || {}).args; if (!base) { toast('作り直す元のルートがない'); return; }
  const here = lastFix || S.lastPos || base.start; const left = Math.max(5, Math.round(((R ? R.L - R.prog : base.budgetKm * 1000)) / 1000));
  const wasSim = simT != null, wasNav = nav; stopNav();
  const ok = await doPlan(Object.assign({}, base, { start: here, budgetKm: left, painted: [...painted], fog: [...fogKnown], unknownIsFog: S.unknownIsFog, via: S.via.map(v => [v.lat, v.lon]) }, styleArgs(), extra || {}));
  if (ok && wasNav) startNav(wasSim ? 'sim' : 'gps');
}
$('#bReplan').addEventListener('click', () => replanFromHere());
// 続きから再開
// 続きから再開した時も、結果の表示（乗り物ごとの時間・塗るマスの数など）が同じになるように必要な分を保存
const R_KEYS = ['km', 'paintNew', 'turns', 'uturns', 'newFog', 'newUnknown', 'seg', 'poolSize', 'tooShort', 'minKm', 'sec', 'secs', 'travel', 'unreach', 'skipped', 'note'];
function pickR(r) { const o = { targets: [] }; for (const k of R_KEYS) if (r[k] !== undefined) o[k] = r[k]; return o; }
function saveActive() { if (!R) return;
  store.set('active', { t: Date.now(), pts: R.pts, cum: R.cum, man: R.man, prog: R.prog, targets: [...targets], unreach: [...unreach], result: lastResult && pickR(lastResult),
    args: planArgs && Object.assign({}, planArgs, { painted: undefined, fog: undefined, elements: undefined }) }); }
function showResume() { const a = store.get('active', null); const box = $('#resume');
  if (!a || !a.pts || Date.now() - a.t > 24 * 3600e3 || R) { box.classList.remove('on'); return; }
  const left = (a.cum[a.cum.length - 1] - (a.prog || 0)) / 1000; let n = 0; for (const c of a.targets) if (!painted.has(c)) n++;
  $('#resumeTxt').textContent = `前回のルートの続き：残り${left.toFixed(1)}km・目標の残り${n}マス`; box.classList.add('on'); }
$('#bResume').addEventListener('click', () => { const a = store.get('active', null); if (!a) return;
  R = { pts: a.pts, cum: a.cum, man: a.man, L: a.cum[a.cum.length - 1], prog: a.prog || 0, mi: 0 }; R.man.forEach(m => { if (m.d < R.prog) { m.s1 = m.s2 = true; } });
  targets = new Set(a.targets); unreach = new Set(a.unreach || []); planArgs = a.args; lastResult = a.result ? Object.assign({}, a.result, { targets: a.targets }) : null;
  drawRoute(); refreshFog(); if (lastResult) showResult(lastResult); view('vResult');
  const p = pointAt(R.prog); map.easeTo({ center: [p[1], p[0]], zoom: 15 }); toast('前回の続きを読み込んだ'); });
armBtn($('#bResumeDrop'), 'もう一回押すと破棄', () => { store.set('active', null); showResume(); });

/* ---------- 給油・休憩：近くのスポットに寄ってからルートに戻る ---------- */
$('#bRest').addEventListener('click', async () => {
  const pos = lastFix || S.lastPos; if (!pos) { toast('現在地がまだ取れていない'); return; }
  $('#mRest').classList.add('on'); $('#rsNote').textContent = '探しています…'; $('#restList').innerHTML = '';
  try { const d = 0.02; const list = await call('pois', { box: [pos[0]-d, pos[1]-d*1.2, pos[0]+d, pos[1]+d*1.2], kinds: ['fuel', 'conv'] });
    const near = list.map(p => Object.assign(p, { dist: hav(pos[0], pos[1], p.lat, p.lon) })).sort((a, b) => a.dist - b.dist).slice(0, 8);
    $('#rsNote').textContent = near.length ? 'タップすると、そこに寄ってからルートに戻る道を案内する' : '近くに見つからなかった';
    const L = $('#restList');
    for (const p of near) { const row = document.createElement('div'); const t = document.createElement('span'); t.textContent = `${KIND[p.kind].label}　${p.name || '名前なし'}（${fmtKm(p.dist)}）`;
      const b = document.createElement('button'); b.textContent = '寄る'; b.addEventListener('click', () => { $('#mRest').classList.remove('on'); detourTo(p.lat, p.lon, p.name || KIND[p.kind].label); });
      row.append(t, b); L.appendChild(row); }
  } catch (e) { $('#rsNote').textContent = 'スポットを取れなかった：' + e.message; }
});
$('#bRestClose').addEventListener('click', () => $('#mRest').classList.remove('on'));
async function detourTo(lat, lon, name) {
  if (!nav || !R) { toast('ナビ中に使える'); return; }
  const pos = lastFix || S.lastPos;
  try { const r = await call('detour', { pos, heading: null, poi: [lat, lon], name, progress: R.prog, ahead: aheadPts(), style: styleArgs() }); setRoute(spliceRoute(r)); saveActive(); speak(`${name}に寄るルートにしました`); toast(`${name}に寄る`); }
  catch (e) { toast(e.message === 'no route' ? '寄り道を作るには「作り直す」が必要' : '寄り道を作れなかった：' + e.message, 3500); }
}

/* ---------- ピン・スポットのカード ---------- */
let pins = store.get('pins', []); const pinMk = new Map();
const pinSvg = c => `<svg class="pin" viewBox="0 0 30 40"><path d="M15 39s12-13.5 12-23A12 12 0 0 0 3 16c0 9.5 12 23 12 23z" fill="${c}" stroke="#fff" stroke-width="2.5"/><circle cx="15" cy="16" r="4.5" fill="#fff"/></svg>`;
function drawPins() { for (const m of pinMk.values()) m.remove(); pinMk.clear();
  for (const p of pins) { const el = document.createElement('div'); el.innerHTML = pinSvg(S.via.some(v => v.id === p.id) ? '#7c3aed' : (S.goalPt && S.goalPt.id === p.id ? '#16a34a' : '#e11d48'));
    el.addEventListener('click', e => { e.stopPropagation(); openCard(p, 'pin'); });
    pinMk.set(p.id, new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(map)); }
  renderPinList(); renderVia(); }
function savePins() { store.set('pins', pins); drawPins(); }
function addPinAt(lat, lon, name) { const p = { id: 'p' + Date.now().toString(36), lat, lon, name: name || `ピン ${pins.length + 1}`, t: Date.now() }; pins.push(p); savePins(); return p; }
let cardItem = null, cardKind = null;
function openCard(item, kind) { cardItem = item; cardKind = kind;
  $('#cName').value = item.name || ''; $('#cName').readOnly = kind !== 'pin';
  const pos = lastFix || S.lastPos; const dist = pos ? `ここから約${fmtKm(hav(pos[0], pos[1], item.lat, item.lon))}` : '';
  $('#cSub').textContent = [kind === 'pin' ? 'ピン' : (KIND[item.kind] || { label: 'スポット' }).label, dist, item.note || ''].filter(Boolean).join('・');
  $('#cDel').style.display = kind === 'pin' ? '' : 'none'; $('#cSave').style.display = kind === 'pin' ? 'none' : '';
  $('#cGo').style.display = nav && R ? '' : 'none';
  $('#cVia').textContent = S.via.some(v => v.id === item.id) ? '経由地から外す' : '経由地にする';
  $('#card').classList.add('on'); }
const closeCard = () => { $('#card').classList.remove('on'); if (cardKind === 'pin' && cardItem) { const v = $('#cName').value.trim(); if (v && v !== cardItem.name) { cardItem.name = v; savePins(); } } };
$('#cClose').addEventListener('click', closeCard);
$('#card').addEventListener('click', e => { if (e.target.id === 'card') closeCard(); });
const itemId = it => it.id || ('s' + it.lat.toFixed(5) + it.lon.toFixed(5));
$('#cCenter').addEventListener('click', () => { setTab('plan'); const it = cardItem; closeCard(); if (nav) return; if (mode !== 'vPlan') { $('#bBack').click(); } flyToCross(it.lat, it.lon, Math.max(map.getZoom(), 14)); });
$('#cVia').addEventListener('click', () => { const it = cardItem, id = itemId(it); const i = S.via.findIndex(v => v.id === id);
  if (i >= 0) S.via.splice(i, 1); else { if (S.via.length >= 3) { toast('経由地は3つまで'); return; } S.via.push({ id, lat: it.lat, lon: it.lon, name: $('#cName').value || it.name || 'スポット' }); }
  saveS(); closeCard(); drawPins(); toast(i >= 0 ? '経由地から外した' : '経由地にした（次のルートで通る）'); });
$('#cGoal').addEventListener('click', () => { const it = cardItem; S.goalPt = { id: itemId(it), lat: it.lat, lon: it.lon, name: $('#cName').value || it.name || 'スポット' }; S.goal = 'pt'; saveS(); renderVia(); setGoal('pt'); closeCard(); drawPins(); updEst(); toast(`ゴール：${S.goalPt.name}`); });
$('#cGo').addEventListener('click', () => { const it = cardItem; closeCard(); detourTo(it.lat, it.lon, $('#cName').value || it.name || 'スポット'); });
$('#cSave').addEventListener('click', () => { const it = cardItem; addPinAt(it.lat, it.lon, it.name || (KIND[it.kind] || {}).label); closeCard(); toast('ピンにした'); });
$('#cGmap').addEventListener('click', () => { const it = cardItem; const a = document.createElement('a'); a.href = `https://www.google.com/maps/dir/?api=1&destination=${it.lat},${it.lon}&travelmode=driving`; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); });
armBtn($('#cDel'), 'もう一回押すと削除', () => { const it = cardItem; pins = pins.filter(p => p.id !== it.id); S.via = S.via.filter(v => v.id !== it.id); if (S.goalPt && S.goalPt.id === it.id) { S.goalPt = null; if (S.goal === 'pt') S.goal = 'start'; setGoal(S.goal); } saveS(); cardKind = null; $('#card').classList.remove('on'); savePins(); });
function renderVia() { const box = $('#viaChips'); box.innerHTML = '';
  for (const v of S.via) { const c = document.createElement('span'); c.className = 'chip'; const t = document.createElement('span'); t.textContent = '経由：' + v.name; const x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', v.name + 'を外す');
    x.addEventListener('click', () => { S.via = S.via.filter(z => z !== v); saveS(); drawPins(); }); c.append(t, x); box.appendChild(c); }
  const gb = $('#goalPtBtn'); gb.hidden = !S.goalPt; if (S.goalPt) gb.textContent = S.goalPt.name.length > 6 ? S.goalPt.name.slice(0, 6) + '…' : S.goalPt.name; }
function renderPinList() { const L = $('#pinList'); L.innerHTML = ''; if (!pins.length) { L.textContent = 'まだピンがない'; return; }
  for (const p of pins) { const row = document.createElement('div'); const t = document.createElement('span'); t.textContent = p.name; const b = document.createElement('button'); b.textContent = '開く';
    b.addEventListener('click', () => { $('#mSet').classList.remove('on'); map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 15) }); openCard(p, 'pin'); }); row.append(t, b); L.appendChild(row); } }
// 長押しでピン
let lpT = 0, lpXY = null;
const mapEl = $('#map');
mapEl.addEventListener('touchstart', e => { if (e.touches.length !== 1 || document.body.classList.contains('imp')) { clearTimeout(lpT); return; } const t = e.touches[0]; lpXY = [t.clientX, t.clientY];
  clearTimeout(lpT); lpT = setTimeout(() => { const r = mapEl.getBoundingClientRect(); const ll = map.unproject([lpXY[0] - r.left, lpXY[1] - r.top]); const p = addPinAt(ll.lat, ll.lng); beep(660, 990); openCard(p, 'pin'); }, 600); }, { passive: true });
mapEl.addEventListener('touchmove', e => { if (!lpXY) return; const t = e.touches[0]; if (Math.hypot(t.clientX - lpXY[0], t.clientY - lpXY[1]) > 10) clearTimeout(lpT); }, { passive: true });
mapEl.addEventListener('touchend', () => clearTimeout(lpT)); mapEl.addEventListener('touchcancel', () => clearTimeout(lpT));
map.on('contextmenu', e => { const p = addPinAt(e.lngLat.lat, e.lngLat.lng); openCard(p, 'pin'); });

/* ---------- スポット（夜景・ガソスタ・コンビニ・バイク駐車場・トイレ） ---------- */
const KIND = { view: { label: '展望', ch: '景', c: '#7c3aed' }, fuel: { label: 'ガソスタ', ch: '給', c: '#dc2626' }, conv: { label: 'コンビニ', ch: 'コ', c: '#059669' }, moto: { label: 'バイク駐車場', ch: 'P', c: '#2563eb' }, toilet: { label: 'トイレ', ch: 'WC', c: '#475569' } };
// 夜景の定番（座標はOpenStreetMapの展望地点で確認済み）
const NIGHT = [
  { name: '掬星台（摩耶山）', lat: 34.73395, lon: 135.2067, note: '神戸・大阪湾の夜景の定番' }, { name: '天覧台（六甲山）', lat: 34.75195, lon: 135.23722, note: '六甲ケーブル山上駅の展望台' },
  { name: '鉢巻展望台（六甲山）', lat: 34.74873, lon: 135.22512, note: '表六甲ドライブウェイ沿い' }, { name: '東六甲展望台', lat: 34.78092, lon: 135.28912, note: '芦有ドライブウェイ（有料）' },
  { name: '観音山展望ポイント', lat: 34.77513, lon: 135.30416, note: '' }, { name: '回転展望閣（須磨浦山上遊園）', lat: 34.64087, lon: 135.0957, note: '営業時間は要確認' },
  { name: '神戸ポートタワー', lat: 34.68263, lon: 135.18672, note: '営業時間は要確認' }, { name: '空中庭園展望台（梅田スカイビル）', lat: 34.7053, lon: 135.49014, note: '有料・営業時間は要確認' },
  { name: '咲洲庁舎展望台', lat: 34.63831, lon: 135.41487, note: '有料・営業時間は要確認' }, { name: '昭和山 頂上展望台（大正区）', lat: 34.64887, lon: 135.4741, note: '' },
  { name: '堺市役所 展望ロビー', lat: 34.57377, lon: 135.48288, note: '無料・営業時間は要確認' }, { name: '額田山展望台（枚岡）', lat: 34.67272, lon: 135.65654, note: '' },
  { name: '鐘の鳴る展望台（信貴生駒）', lat: 34.64415, lon: 135.66532, note: '信貴生駒スカイライン（有料）' }, { name: '高安山展望台', lat: 34.61341, lon: 135.65347, note: '' },
  { name: '大阪空港 展望デッキ', lat: 34.79137, lon: 135.43998, note: '飛行機と夜景・営業時間は要確認' },
].map(x => Object.assign(x, { kind: 'view', night: true }));
const spotMk = []; let spotT = 0, spotReq = 0, spotKey = '';
function clearSpots() { while (spotMk.length) spotMk.pop().remove(); }
function spotEl(p) { const el = document.createElement('div'); const k = KIND[p.kind] || KIND.view; el.className = 'poi' + (p.night ? ' night' : ''); el.style.background = p.night ? '#6d28d9' : k.c; el.textContent = p.night ? '夜' : k.ch;
  el.title = p.name || k.label; el.addEventListener('click', e => { e.stopPropagation(); openCard(p, 'spot'); }); return el; }
function loadSpots() { clearTimeout(spotT); spotT = setTimeout(async () => {
  if (!ready) return; const kinds = S.spots || [];
  const b = map.getBounds(), g = 0.02, box = [Math.floor(b.getSouth() / g) * g, Math.floor(b.getWest() / g) * g, Math.ceil(b.getNorth() / g) * g, Math.ceil(b.getEast() / g) * g];
  const big = map.getZoom() < 12.5 || (box[2] - box[0]) * (box[3] - box[1]) > 0.012;
  const key = kinds.join(',') + '|' + (big ? 'big' : box.map(v => v.toFixed(2)).join(','));
  if (key === spotKey) return; spotKey = key; clearSpots();
  if (kinds.includes('view')) for (const p of NIGHT) spotMk.push(new maplibregl.Marker({ element: spotEl(p) }).setLngLat([p.lon, p.lat]).addTo(map));
  if (!kinds.length || big) return;
  const id = ++spotReq;
  try { const list = await call('pois', { box, kinds }); if (id !== spotReq) return; const c = map.getCenter();
    const near = list.filter(p => !NIGHT.some(n => hav(n.lat, n.lon, p.lat, p.lon) < 80)).map(p => Object.assign(p, { d: hav(c.lat, c.lng, p.lat, p.lon) })).sort((a, b) => a.d - b.d).slice(0, 120);
    for (const p of near) spotMk.push(new maplibregl.Marker({ element: spotEl(p) }).setLngLat([p.lon, p.lat]).addTo(map));
  } catch (e) { if (id === spotReq) toast('スポットを取れなかった', 2500); }
}, 500); }
$('#bSpots').addEventListener('click', () => { $$('#mSpots input[data-k]').forEach(i => { i.checked = (S.spots || []).includes(i.dataset.k); }); renderNight(); $('#mSpots').classList.add('on'); });
$$('#mSpots input[data-k]').forEach(i => i.addEventListener('change', () => { S.spots = $$('#mSpots input[data-k]').filter(x => x.checked).map(x => x.dataset.k); saveS(); $('#bSpots').setAttribute('aria-pressed', String(S.spots.length > 0)); loadSpots(); }));
$('#bSpotsClose').addEventListener('click', () => $('#mSpots').classList.remove('on'));
$('#mSpots').addEventListener('click', e => { if (e.target.id === 'mSpots') $('#mSpots').classList.remove('on'); });
function renderNight() { const L = $('#nightList'); L.innerHTML = ''; const pos = S.lastPos || [map.getCenter().lat, map.getCenter().lng];
  for (const p of NIGHT.slice().sort((a, b) => hav(pos[0], pos[1], a.lat, a.lon) - hav(pos[0], pos[1], b.lat, b.lon))) {
    const row = document.createElement('div'); const t = document.createElement('span'); t.textContent = `${p.name}（${fmtKm(hav(pos[0], pos[1], p.lat, p.lon))}）`;
    const b = document.createElement('button'); b.textContent = '見る'; b.addEventListener('click', () => { $('#mSpots').classList.remove('on'); map.flyTo({ center: [p.lon, p.lat], zoom: 14 }); openCard(p, 'spot'); });
    row.append(t, b); L.appendChild(row); } }
$('#bSpots').setAttribute('aria-pressed', String((S.spots || []).length > 0));

/* ---------- おすすめエリア ---------- */
const sugMk = [];
function clearSug() { while (sugMk.length) sugMk.pop().remove(); }
function runSuggest() {
  while (sugMk.length) sugMk.pop().remove();
  const base = (S.start === 'home' ? S.home : S.lastPos) || [map.getCenter().lat, map.getCenter().lng];
  const cands = []; const step = 0.008;
  for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const lat = base[0] + dy * step, lon = base[1] + dx * step * 1.2; const d = hav(base[0], base[1], lat, lon); if (d > 9000) continue;
    const cc = h3.latLngToCell(lat, lon, 10); let sc = 0, fogN = 0, tot = 0;
    for (const x of h3.gridDisk(cc, 7)) { tot++; if (painted.has(x)) continue; if (fogKnown.has(x)) { sc += 1; fogN++; } else if (S.unknownIsFog) sc += 0.55; }
    cands.push({ lat, lon, sc: sc / (1 + d / 6000), fogN, open: Math.round(sc), d }); }
  cands.sort((a, b) => b.sc - a.sc); const pick = [];
  for (const c of cands) { if (pick.every(p => hav(p.lat, p.lon, c.lat, c.lon) > 2200)) pick.push(c); if (pick.length === 3) break; }
  if (!pick.length) { $('#sugTxt').textContent = '近くに未開拓のエリアが見つからない'; toast('近くに未開拓のエリアが見つからない'); return; }
  $('#sugTxt').textContent = `霧が多い所を${pick.length}か所見つけた。地図のオレンジの丸をタップすると、そこを中心にする`;
  pick.forEach((p, i) => { const el = document.createElement('div'); el.className = 'sug'; el.textContent = `${i + 1}　約${p.open}マス`;
    el.addEventListener('click', e => { e.stopPropagation(); while (sugMk.length) sugMk.pop().remove(); flyToCross(p.lat, p.lon, 14.2); toast('ここを中心にした。距離を決めて「ルートを作る」', 2500); });
    sugMk.push(new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map)); });
  const xs = pick.map(p => p.lon).concat([base[1]]), ys = pick.map(p => p.lat).concat([base[0]]);
  setSnap('peek');
  map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 80, bottom: sheetVis() + 40, left: 50, right: 80 }, maxZoom: 14 });
  toast('番号をタップすると、そこを中心にする', 3000);
}

/* ---------- マスを手で直す ---------- */
let editing = false;
let editN = 0;
const editUndo = [];
$('#bEdit').addEventListener('click', () => { $('#mSet').classList.remove('on'); snapSave('手で直す前'); editUndo.length = 0; editing = true; editN = 0; $('#editCount').textContent = ''; document.body.classList.add('edit'); if (map.getZoom() < 14.5) map.easeTo({ zoom: 15 }); });
$('#bEditEnd').addEventListener('click', () => { editing = false; document.body.classList.remove('edit'); store.set('painted', [...painted]); unionDirty = true; mirrorSave(); saveFog(); dataNote(); });
map.on('click', e => { if (!editing) return; const c = h3.latLngToCell(e.lngLat.lat, e.lngLat.lng, 10);
  editUndo.push([c, painted.has(c), fogKnown.has(c)]); $('#bEditUndo').disabled = false;
  if (painted.has(c)) { painted.delete(c); fogKnown.add(c); toast('霧に戻した'); } else { painted.add(c); fogKnown.delete(c); toast('塗り済みにした'); }
  editN++; $('#editCount').textContent = `（${editN}マス直した）`; savePainted(); saveFog(); refreshFog(); });

/* ---------- メニュー・データ ---------- */
const mSet = $('#mSet'), mGuide = $('#mGuide');
function calibText() { const c = S.calib; return `塗れる距離の設定：${S.rPaint}m` + (c && c.n ? `（取り込んだスクショと走った記録 ${c.n}マスから学習）` : '（実測の標準値。取り込みを重ねると自動で調整）'); }
function openSet() {
  $('#mStat').textContent = `記録：塗ったマス ${painted.size.toLocaleString()}／確認済みの霧 ${fogKnown.size.toLocaleString()}`;
  $('#homeNote').textContent = S.home ? `登録済み（${S.home[0].toFixed(4)}, ${S.home[1].toFixed(4)}）` : '未登録';
  $('#cVoice').checked = S.voice; $('#cVoiceProg').checked = S.voiceProg; $('#cUnknown').checked = S.unknownIsFog; $('#resetNote').textContent = ''; $('#calibNote').textContent = calibText();
  const log = store.get('log', []); const L = $('#log'); L.innerHTML = '';
  if (!log.length) L.textContent = 'まだ記録がない';
  const tot = log.filter(r => !r.sim).reduce((a, r) => [a[0] + r.km, a[1] + r.cells], [0, 0]);
  if (log.length) { const sum = document.createElement('div'); const a = document.createElement('b'), b = document.createElement('b'); a.textContent = '合計（試走を除く）'; b.textContent = `${tot[0].toFixed(1)}km・${tot[1]}マス`; sum.append(a, b); L.appendChild(sum); }
  for (const r of log.slice(0, 12)) { const row = document.createElement('div'); const a = document.createElement('span'), b = document.createElement('span');
    a.textContent = r.d + (r.sim ? '（試走）' : ''); b.textContent = `${r.km}km・${r.cells}マス・${r.min}分` + (r.avg != null ? `・平均${r.avg}・最高${r.max}km/h` : ''); row.append(a, b); L.appendChild(row); }
  renderPinList(); renderSnaps(); updOdoNote(); mSet.classList.add('on', 'astab'); if (curTab !== 'menu') { prevTab = curTab; curTab = 'menu'; markTabs(); }
}
const closeSet = () => { mSet.classList.remove('on'); mSet.classList.remove('astab'); dataNote(); if (curTab === 'menu') setTab(prevTab === 'menu' ? 'map' : prevTab); else updEst(); };
$('#bSet').addEventListener('click', () => setTab('menu'));
$('#bClose').addEventListener('click', closeSet);
mSet.addEventListener('click', e => { if (e.target === mSet) closeSet(); });
$('#bGuide').addEventListener('click', () => { mSet.classList.remove('on'); mGuide.classList.add('on'); });
$('#bGuideOk').addEventListener('click', () => { mGuide.classList.remove('on'); store.set('guided', 3); });
$('#cVoice').addEventListener('change', e => { S.voice = e.target.checked; saveS(); });
$('#cVoiceProg').addEventListener('change', e => { S.voiceProg = e.target.checked; saveS(); });
$('#cUnknown').addEventListener('change', e => { S.unknownIsFog = e.target.checked; saveS(); refreshFog(); });
$('#bHome').addEventListener('click', () => { const c = map.getCenter(); S.home = [c.lat, c.lng]; saveS(); openSet(); toast('家を登録した'); });
$('#bHomeGps').addEventListener('click', async () => { try { S.home = await getPos(); saveS(); openSet(); toast('家を登録した'); } catch (e) { toast(e.message, 4500); } });
$('#bImport').addEventListener('click', () => $('#fileIn').click());
$('#fileIn').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { if (f.size > 40e6) throw new Error('ファイルが大きすぎる（40MBまで）'); const d = JSON.parse(await f.text()); if (!d || typeof d !== 'object' || (d.painted && !Array.isArray(d.painted)) || (d.fog && !Array.isArray(d.fog))) throw new Error('霧データの形式じゃないみたい'); const isCell = c => typeof c === 'string' && h3.isValidCell(c) && h3.getResolution(c) === 10;
    const P = (d.painted || []).filter(isCell), F = (d.fog || []).filter(isCell);
    if (!P.length && !F.length) throw new Error('霧データの形式じゃないみたい');
    const r = applyStatus(P, F); toast(`読み込んだ：塗った ${r.np}／霧 ${r.nf}`, 3000); openSet();
  } catch (er) { toast('読み込めなかった：' + er.message, 4500); }
  e.target.value = '';
});
function applyStatus(P, F) { snapSave('取り込み前'); const Pset = new Set(P); let np = 0, nf = 0;
  for (const c of P) { if (!painted.has(c)) { painted.add(c); np++; } fogKnown.delete(c); }
  for (const c of F) { if (Pset.has(c)) continue; if (painted.has(c)) painted.delete(c); if (!fogKnown.has(c)) { fogKnown.add(c); nf++; } }
  store.set('painted', [...painted]); unionDirty = true; mirrorSave(); saveFog(); refreshFog(); dataNote(); if (np || nf) setTimeout(() => snapSave('取り込み後'), 1500); return { np, nf }; }
$('#bExport').addEventListener('click', () => exportBackup());
function exportBackup() { store.set('lastExport', Date.now()); $('#bkHint') && $('#bkHint').classList.remove('on'); download(new Blob([JSON.stringify({ app: 'bump-kaitaku-nav', version: 3, saved: new Date().toString(), painted: [...painted], fog: [...fogKnown], pins })], { type: 'application/json' }), `bump-kaitaku-backup-${today()}.json`); }
holdBtn($('#bReset'), 3000, async () => {
  await snapSave('全部消す前'); painted = new Set(); fogKnown = new Set(); store.set('painted', []); store.set('fog', []); unionDirty = true; mirrorSave(); refreshFog(); openSet(); $('#resetNote').textContent = '消した（下の「復元できる記録」から元に戻せる）';
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.modal').forEach(m => m.classList.remove('on')); });

/* ---------- Bumpの画面（スクショ・画面録画）を取り込む ---------- */
const IMP = { queue: [], img: null, data: null, w: 0, h: 0, ax: 0, ay: 0, as: 1, video: null, frames: 0, votes: null, running: false };
const impEl = $('#imp'), impImg = $('#impImg'), impCv = $('#impCells');
function openImport() { mSet.classList.remove('on'); $('#impIn').click(); }
$('#bImp').addEventListener('click', openImport);
$('#bImpPlan').addEventListener('click', () => { // 最初の2回は、録画のコツを見せてから
  const n = store.get('impTips', 0); if (n >= 2) { openImport(); return; } store.set('impTips', n + 1);
  openSet(); const d = $('#impTips'); d.open = true; setTimeout(() => d.scrollIntoView({ block: 'center' }), 60); });
$('#impIn').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return; mSet.classList.remove('on');
  IMP.queue = fs; IMP.total = fs.length; IMP.sumP = 0; IMP.sumF = 0; IMP.sumN = 0; IMP.note = '';
  IMP.undo = { painted: [...painted], fog: [...fogKnown] }; nextImport(); });
$('#impOp').addEventListener('input', e => { impImg.style.opacity = e.target.value / 100; });
function impLayout() { // 画像を画面いっぱい（縦横比を保つ）に置いたときの位置
  const vw = window.innerWidth, vh = window.innerHeight, sc = Math.min(vw / IMP.w, vh / IMP.h), dw = IMP.w * sc, dh = IMP.h * sc;
  return { sc, dw, dh, left: (vw - dw) / 2, top: (vh - dh) / 2 }; }
function impApply() { const L = impLayout(); impImg.style.width = IMP.w + 'px'; impImg.style.height = IMP.h + 'px';
  const s = L.sc * IMP.as; const tx = L.left + L.dw / 2 * (1 - IMP.as) + IMP.ax, ty = L.top + L.dh / 2 * (1 - IMP.as) + IMP.ay;
  impImg.style.transform = `translate(${tx}px,${ty}px) scale(${s})`; }
// 画像の点(u,v) ⇄ 画面の点(X,Y)
function imgToScr(u, v, A = IMP) { const L = impLayout(); return [L.left + (u * L.sc - L.dw / 2) * A.as + L.dw / 2 + A.ax, L.top + (v * L.sc - L.dh / 2) * A.as + L.dh / 2 + A.ay]; }
function scrToImg(X, Y, A = IMP) { const L = impLayout(); return [((X - L.left - A.ax - L.dw / 2) / A.as + L.dw / 2) / L.sc, ((Y - L.top - A.ay - L.dh / 2) / A.as + L.dh / 2) / L.sc]; }
// Bumpの画面のボタン類（上部・右上・下部）は読まない
function uiMasked(u, v) { const x = u / IMP.w, y = v / IMP.h; return y < 0.07 || y > 0.81 || (y < 0.125 && x > 0.37 && x < 0.63) || (y < 0.19 && x > 0.82); }
function pixClass(u, v) { u = u | 0; v = v | 0; if (u < 0 || v < 0 || u >= IMP.w || v >= IMP.h || uiMasked(u, v)) return -1;
  const i = (v * IMP.w + u) * 4, r = IMP.data[i], g = IMP.data[i + 1], b = IMP.data[i + 2], d = b - r, L = r * 0.3 + g * 0.59 + b * 0.11;
  return d >= 62 ? 3 : d >= 18 && d <= 55 ? (L >= 150 ? 1 : 0) : d <= 12 ? (L >= 165 ? 2 : 0) : 0; } // 1霧 2塗り 3水（暗い色＝アイコンや文字は読まない）
function cellsInView(A, D) { // 画像に写っている範囲のH3セル
  const corners = [[0, IMP.h * 0.07], [IMP.w, IMP.h * 0.07], [IMP.w, IMP.h * 0.81], [0, IMP.h * 0.81]].map(([u, v]) => { const [X, Y] = imgToScr(u + (D ? D[0] : 0), v + (D ? D[1] : 0), A); return map.unproject([X, Y]); });
  const ring = corners.map(c => [c.lat, c.lng]); ring.push(ring[0]);
  try { return h3.polygonToCells(ring, 10); } catch (e) { return []; }
}
// 引いた画面（六角形が小さい）は、Bumpの表示が実際より塗れて見えるので読まない
const MIN_HEX = 0.03; // 六角形の半径が画像の横幅の3%以上（1320px幅なら約40px：六角形1つ1つがはっきり見えるズーム）のときだけ読む
function hexFrac(A, D) { const cs = cellsInView(A, D); if (!cs.length) return 0; const g = cellGeom([cs[Math.floor(cs.length / 2)]])[0]; return g.r / 0.78 / (impLayout().sc * A.as) / IMP.w; }
function waterFrac() { let n = 0, w = 0; for (let v = IMP.h * 0.12; v < IMP.h * 0.78; v += IMP.h / 60) for (let u = IMP.w * 0.05; u < IMP.w * 0.8; u += IMP.w / 30) { const k = pixClass(u, v); if (k < 0) continue; n++; if (k === 3) w++; } return n ? w / n : 0; }
const SAMP = (() => { const s = [[0, 0]]; for (const r of [0.35, 0.65]) for (let k = 0; k < 6; k++) { const a = (k * 60 + 30) * RAD; s.push([r * Math.cos(a), r * Math.sin(a)]); } return s; })();
function cellGeom(cells) { return cells.map(c => { const b = h3.cellToBoundary(c), cc = h3.cellToLatLng(c); const p = map.project([cc[1], cc[0]]);
  let rad = 0; for (const q of b) { const pp = map.project([q[1], q[0]]); rad = Math.max(rad, Math.hypot(pp.x - p.x, pp.y - p.y)); } return { c, x: p.x, y: p.y, r: rad * 0.78 }; }); }
function classifyCells(geo, A, D, full) { const out = []; let pur = 0, pn = 0;
  for (const g of geo) { let f = 0, cl = 0, w = 0, n = 0;
    const pts = full ? SAMP : SAMP.slice(0, 7);
    for (const [sx, sy] of pts) { const [u, v] = scrToImg(g.x + sx * g.r, g.y + sy * g.r, A); const k = pixClass(u - (D ? D[0] : 0), v - (D ? D[1] : 0)); if (k < 0) continue; n++; if (k === 1) f++; else if (k === 2) cl++; else if (k === 3) w++; }
    const land = f + cl; if (n < pts.length * 0.8) continue;
    if (land >= Math.max(3, n * 0.5)) { pur += Math.max(f, cl) / land; pn++; out.push({ c: g.c, st: cl >= land * 0.85 ? 'clear' : f >= land * 0.6 ? 'fog' : 'mixed' }); } } // 塗り済みは厳しめに判定
  return { out, purity: pn ? pur / pn : 0, n: pn }; }
function snap(A, D, range, scales) { // 六角形の境目が霧の境目に重なる位置を探す（ズレは半マス以内に直る）
  const cells = cellsInView(A, D); if (!cells.length) return null; const geo = cellGeom(cells.filter((_, i) => i % 2 === 0).slice(0, 240));
  const cellPx = geo.length ? geo[0].r / 0.78 * 1.7 : 40; const R0 = range || Math.max(10, cellPx * 0.45);
  let best = { p: classifyCells(geo, A, D).purity, ax: A.ax, ay: A.ay, as: A.as };
  const tryA = (ax, ay, as) => { const p = classifyCells(geo, { ax, ay, as }, D).purity; if (p > best.p) best = { p, ax, ay, as }; };
  const st = Math.max(2, Math.round(R0 / 6));
  for (const as of (scales || [0.99, 1, 1.01]).map(f => A.as * f)) for (let dx = -R0; dx <= R0; dx += st) for (let dy = -R0; dy <= R0; dy += st) tryA(A.ax + dx, A.ay + dy, as);
  const b0 = Object.assign({}, best);
  for (const as of (scales && scales.length === 1 ? [b0.as] : [b0.as * 0.995, b0.as, b0.as * 1.005])) for (let dx = -st; dx <= st; dx++) for (let dy = -st; dy <= st; dy++) tryA(b0.ax + dx, b0.ay + dy, as);
  return best; }
// 地図の道とスクショの道の「輪郭」を重ね合わせて、だいたいの位置を自動で探す（六角形1マス分のズレも直せる）
function edgeImg(draw, W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); draw(x);
  const d = x.getImageData(0, 0, W, H).data, g = new Float32Array(W * H), e = new Float32Array(W * H);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = d[i + 3] < 200 ? NaN : d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  for (let y = 1; y < H - 1; y++) for (let x2 = 1; x2 < W - 1; x2++) { const i = y * W + x2;
    const gx = g[i - W + 1] + 2 * g[i + 1] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - 1] - g[i + W - 1], gy = g[i + W - 1] + 2 * g[i + W] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - W] - g[i - W + 1];
    const m = Math.hypot(gx, gy); e[i] = isNaN(m) ? NaN : Math.min(m, 120); }
  return e; }
function edgeAlign(A) {
  const k = 0.5, W = Math.round(window.innerWidth * k), H = Math.round(window.innerHeight * k), L = impLayout(), mc = map.getCanvas();
  const base = edgeImg(x => x.drawImage(mc, 0, 0, W, H), W, H);
  const cells = cellGeom(cellsInView(A).slice(0, 30)); const cellPx = cells.length ? cells[0].r / 0.78 * 1.7 : 40; const R = Math.max(6, Math.round(cellPx * 1.25 * k));
  let best = { s: -Infinity, ax: A.ax, ay: A.ay, as: A.as };
  for (const as of [A.as * 0.96, A.as, A.as * 1.04]) {
    const shot = edgeImg(x => { x.setTransform(k * L.sc * as, 0, 0, k * L.sc * as, k * (L.left + L.dw / 2 * (1 - as) + A.ax), k * (L.top + L.dh / 2 * (1 - as) + A.ay)); x.drawImage(IMP.cv || impImg, 0, 0);
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-out'; const [, y1] = imgToScr(0, IMP.h * 0.07, { ax: A.ax, ay: A.ay, as }), [, y2] = imgToScr(0, IMP.h * 0.81, { ax: A.ax, ay: A.ay, as });
      x.fillRect(0, 0, W, Math.max(0, y1 * k)); x.fillRect(0, y2 * k, W, H); }, W, H);
    // 平均0・分散1に揃えてから相関
    const norm = a => { let s = 0, s2 = 0, n = 0; for (const v of a) if (!isNaN(v)) { s += v; s2 += v * v; n++; } const m = s / n, sd = Math.sqrt(s2 / n - m * m) || 1; for (let i = 0; i < a.length; i++) a[i] = isNaN(a[i]) ? 0 : (a[i] - m) / sd; };
    norm(base); norm(shot);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { let sum = 0, n = 0;
      for (let y = R + 2; y < H - R - 2; y += 2) { const ro = y * W, rs = (y - dy) * W; for (let x = R + 2; x < W - R - 2; x += 2) { const v = shot[rs + x - dx]; if (v === 0) continue; sum += base[ro + x] * v; n++; } }
      if (n > 500) { const sc = sum / n; if (sc > best.s) best = { s: sc, ax: A.ax + dx / k, ay: A.ay + dy / k, as }; } } }
  return best; }
// 道路データ（OpenStreetMap）の線と、スクショの道を重ねて位置を出す（一番確実。道路データが取れないときは地図の輪郭で代用）
function minMax(src, W, H, r, isMax) { const t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = isMax ? -1e9 : 1e9; for (let k = -r; k <= r; k++) { const xx = Math.min(W - 1, Math.max(0, x + k)); const s = src[y * W + xx]; v = isMax ? Math.max(v, s) : Math.min(v, s); } t[y * W + x] = v; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = isMax ? -1e9 : 1e9; for (let k = -r; k <= r; k++) { const yy = Math.min(H - 1, Math.max(0, y + k)); const s = t[yy * W + x]; v = isMax ? Math.max(v, s) : Math.min(v, s); } o[y * W + x] = v; }
  return o; }
function distT(mask, W, H) { const INF = 1e6, d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = d[i]; if (x) v = Math.min(v, d[i - 1] + 1); if (y) { v = Math.min(v, d[i - W] + 1); if (x) v = Math.min(v, d[i - W - 1] + 1.4); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 1.4); } d[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = d[i]; if (x < W - 1) v = Math.min(v, d[i + 1] + 1); if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + 1.4); if (x) v = Math.min(v, d[i + W - 1] + 1.4); } d[i] = v; }
  return d; }
let ROADBRIGHT = true; // Bump（Apple Maps）の道は周りより明るい線
function shotMaskDT(A, as, k, W, H) { const L = impLayout(), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
  x.setTransform(k * L.sc * as, 0, 0, k * L.sc * as, k * (L.left + L.dw / 2 * (1 - as) + A.ax), k * (L.top + L.dh / 2 * (1 - as) + A.ay)); x.drawImage(IMP.cv || impImg, 0, 0);
  const d = x.getImageData(0, 0, W, H).data, g = new Float32Array(W * H), valid = new Uint8Array(W * H);
  const [, y1] = imgToScr(0, IMP.h * 0.075, { ax: A.ax, ay: A.ay, as }), [, y2] = imgToScr(0, IMP.h * 0.80, { ax: A.ax, ay: A.ay, as });
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { g[j] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; const yy = Math.floor(j / W) / k; valid[j] = d[i + 3] > 200 && yy > y1 && yy < y2 ? 1 : 0; }
  const rr = Math.max(2, Math.round(3 * k / (k < 1 ? 0.7 : 1)));
  const cl = minMax(minMax(g, W, H, rr, true), W, H, rr, false), op = minMax(minMax(g, W, H, rr, false), W, H, rr, true), mask = new Uint8Array(W * H);
  for (let i = 0; i < g.length; i++) mask[i] = valid[i] && (cl[i] - g[i] >= 6 || (ROADBRIGHT && g[i] - op[i] >= 10)) ? 1 : 0;
  return { dt: distT(mask, W, H), valid }; }
async function roadAlign(A, opt = {}) { // opt: scales（倍率の候補）, R（探す範囲px）, wide（広く粗く）, list（上位いくつ返すか）
  const k = opt.k || 1, W = Math.round(window.innerWidth * k), H = Math.round(window.innerHeight * k), b = map.getBounds();
  const lines = await call('roads', { box: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()] });
  const pts = []; // 地図上の道のピクセル（間引き）
  for (const l of lines) { const w = l.c <= 1 ? 2 : 1; let prev = null;
    for (const q of l.p) { const p = map.project([q[1], q[0]]); const cur = [p.x * k, p.y * k];
      if (prev) { const n = Math.ceil(Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) / 3); for (let i = 0; i < n; i++) { const x = prev[0] + (cur[0] - prev[0]) * i / n, y = prev[1] + (cur[1] - prev[1]) * i / n; if (x >= 2 && y >= 2 && x < W - 2 && y < H - 2) for (let r = 0; r < w; r++) pts.push(x, y); } }
      prev = cur; } }
  if (pts.length < 600) return null;
  const cells = cellGeom(cellsInView(A).slice(0, 30)); const cellPx = cells.length ? cells[0].r / 0.78 * 1.7 : 40;
  const R = Math.round(opt.R != null ? opt.R : Math.min(120, Math.max(32, cellPx * 1.8)) * k), st = Math.max(2, Math.min(opt.wide ? 4 : 99, Math.round(R / 16))), cs = opt.wide ? 8 : 6;
  const per = [];
  for (const as of (opt.scales || [0.96, 0.98, 1, 1.02, 1.04]).map(f => A.as * f)) { const { dt, valid } = shotMaskDT(A, as, k, W, H);
    const score = (dx, dy, step) => { let s = 0, n = 0; for (let i = 0; i < pts.length; i += step) { const x = Math.round(pts[i] - dx), y = Math.round(pts[i + 1] - dy); if (x < 0 || y < 0 || x >= W || y >= H) continue; const j = y * W + x; if (!valid[j]) continue; s += Math.min(dt[j], 10); n++; } return n > 150 ? s / n : Infinity; };
    // 粗く全体を調べて、良さそうな谷（局所最小）を3つまで細かく調べる（碁盤の目の道で1ブロックずれた場所に騙されないように）
    const n = Math.floor(2 * R / st) + 1, G = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) G[j * n + i] = score(-R + i * st, -R + j * st, cs);
    const mins = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = G[j * n + i]; if (!isFinite(v)) continue; let ok = true;
      for (let b = -1; b <= 1 && ok; b++) for (let c = -1; c <= 1; c++) { if (!b && !c) continue; const jj = j + b, ii = i + c; if (jj < 0 || ii < 0 || jj >= n || ii >= n) continue; if (G[jj * n + ii] < v) { ok = false; break; } }
      if (ok) mins.push([v, i, j]); }
    mins.sort((p, q) => p[0] - q[0]);
    // その縮尺での「平均的な場所」とどれだけ違うか（z）で比べる：画像を小さくすると線が密集して見かけの点数が良くなるのを防ぐ
    let sm = 0, s2 = 0, nn = 0; for (const v of G) if (isFinite(v)) { sm += v; s2 += v * v; nn++; } const mu = nn ? sm / nn : 0, sd = nn ? Math.sqrt(Math.max(1e-9, s2 / nn - mu * mu)) : 1;
    for (const [, i, j] of mins.slice(0, opt.wide ? 3 : 1)) { let loc = { s: Infinity, dx: -R + i * st, dy: -R + j * st }; const c0 = Object.assign({}, loc);
      for (let dy = c0.dy - st; dy <= c0.dy + st; dy++) for (let dx = c0.dx - st; dx <= c0.dx + st; dx++) { const sc = score(dx, dy, 4); if (sc < loc.s) loc = { s: sc, dx, dy }; }
      per.push({ s: loc.s, z: (mu - loc.s) / sd, ax: A.ax + loc.dx / k, ay: A.ay + loc.dy / k, as }); }
    if (opt.wide) await new Promise(r => setTimeout(r, 0));
  }
  per.sort((p, q) => opt.wide ? q.z - p.z : p.s - q.s);
  const fine = b0 => { let best = Object.assign({}, b0); const { dt, valid } = shotMaskDT(A, b0.as, k, W, H);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { let s = 0, n = 0; const ox = (b0.ax - A.ax) * k + dx, oy = (b0.ay - A.ay) * k + dy;
      for (let i = 0; i < pts.length; i += 2) { const x = Math.round(pts[i] - ox), y = Math.round(pts[i + 1] - oy); if (x < 0 || y < 0 || x >= W || y >= H) continue; const j = y * W + x; if (!valid[j]) continue; s += Math.min(dt[j], 10); n++; }
      if (n > 150 && s / n < best.s) best = { s: s / n, z: b0.z, ax: A.ax + ox / k, ay: A.ay + oy / k, as: b0.as }; }
    return best; };
  if (opt.list) return per.filter(p => isFinite(p.s)).slice(0, opt.list).map(fine);
  return per.length && isFinite(per[0].s) ? fine(per[0]) : null; }
// 以前の記録（塗り・霧）と見比べて、1マス分ずれていたら直す
function priorFix(res, A) {
  const known = o => painted.has(o) ? 'clear' : fogKnown.has(o) ? 'fog' : null;
  const out = res.out.filter(o => o.st !== 'mixed'); if (out.length < 30) return { res, A };
  const c0 = out[Math.floor(out.length / 2)].c, p0 = h3.cellToLatLng(c0);
  const vecs = [[0, 0]].concat(h3.gridDisk(c0, 1).filter(c => c !== c0).map(c => { const q = h3.cellToLatLng(c); return [q[0] - p0[0], q[1] - p0[1]]; }));
  const shifted = (o, v) => { const q = h3.cellToLatLng(o.c); return h3.latLngToCell(q[0] + v[0], q[1] + v[1], 10); };
  const rate = v => { let a = 0, n = 0; for (const o of out) { const k = known(shifted(o, v)); if (k) { n++; if (k === o.st) a++; } } return [n ? a / n : 0, n]; };
  const r0 = rate(vecs[0]); let best = { v: vecs[0], r: r0 };
  for (const v of vecs.slice(1)) { const r = rate(v); if (r[1] >= 30 && r[0] > best.r[0]) best = { v, r }; }
  if (best.v === vecs[0] || r0[1] < 30 || best.r[0] < r0[0] + 0.12) return { res, A, agree: r0 };
  const a = map.project([p0[1], p0[0]]), bb = map.project([p0[1] + best.v[1], p0[0] + best.v[0]]);
  const A2 = { ax: A.ax + (bb.x - a.x), ay: A.ay + (bb.y - a.y), as: A.as };
  return { res: { out: res.out.map(o => ({ c: shifted(o, best.v), st: o.st })), purity: res.purity, n: res.n }, A: A2, fixed: true, agree: best.r }; }
const WIDE = (() => { const s = []; for (let f = 0.5; f <= 2.01; f *= 1.06) s.push(f); return s; })();
// 六角形の格子が本当に重なっているか：半マスずらすと一致度がはっきり下がる＝重なっている（違う場所・違う縮尺だと下がらない）
function latticeDrop(A) { const cs = cellsInView(A); if (cs.length < 8) return 0; const k = Math.max(1, Math.ceil(cs.length / 300)); const geo = cellGeom(cs.filter((_, i) => i % k === 0));
  const r0 = geo[0].r / 0.78, p0 = classifyCells(geo, A).purity; let sh = 0;
  for (let j = 0; j < 6; j++) { const t = j * Math.PI / 3, d = r0 * 0.87; sh += classifyCells(geo, { ax: A.ax + d * Math.cos(t), ay: A.ay + d * Math.sin(t), as: A.as }).purity; }
  return p0 - sh / 6; }
// 縮尺を六角形の大きさから決める（道路より確実）：いろいろな倍率で格子を重ねてみて、半マスずらしたときの差が一番大きい倍率
async function scaleByLattice(A) { let best = { drop: -1 }; const tryF = f => { const B = { ax: A.ax, ay: A.ay, as: A.as * f }; const s = snap(B, null, null, [1]); if (!s) return; B.ax = s.ax; B.ay = s.ay; const dr = latticeDrop(B); if (dr > best.drop) best = { drop: dr, p: s.p, f, ax: B.ax, ay: B.ay, as: B.as }; };
  for (let f = 0.5; f <= 2.01; f *= 1.04) { tryF(f); await new Promise(r => setTimeout(r, 0)); }
  const f0 = best.f; if (f0) for (const g of [0.97, 0.98, 0.99, 1.01, 1.02, 1.03]) tryF(f0 * g);
  return best; }
async function wideAlign(A, minP = 0.8) { // 広く探す：ズームの違い×0.5〜×2、位置のズレ±170pxまで
  // ①六角形の大きさで縮尺を決める → ②その縮尺で道路の形から位置の候補 → ③格子が重なるか確かめて一番確かなもの → ④道路で仕上げ
  const sl = await scaleByLattice(A); const scales = sl.drop >= 0.03 ? [0.97, 0.985, 1, 1.015, 1.03].map(g => g * sl.f) : WIDE;
  const c1 = await roadAlign(A, { scales, R: 170, wide: true, list: 12, k: 0.5 }); const log = [['lattice', +(sl.f || 0).toFixed(3), +(sl.drop || 0).toFixed(3)]]; let best = null;
  for (const c of (c1 || [])) { if (!isFinite(c.s)) continue; const B = { ax: c.ax, ay: c.ay, as: c.as }; const s = snap(B, null, null, [1]); if (!s) continue;
    Object.assign(B, { ax: s.ax, ay: s.ay }); const dr = latticeDrop(B); log.push([+(c.z || 0).toFixed(2), +s.p.toFixed(3), +B.as.toFixed(3), +dr.toFixed(3)]);
    if (s.p < minP || dr < 0.03) continue; const v = (c.z || 0) + 40 * dr; if (!best || v > best.v) best = { v, p: s.p, ax: B.ax, ay: B.ay, as: B.as, drop: dr };
    await new Promise(r => setTimeout(r, 0)); }
  if (best) { try { const r = await roadAlign(best, { scales: [0.985, 1, 1.015], R: 8 }); if (r && isFinite(r.s)) { const B = { ax: r.ax, ay: r.ay, as: r.as }; const s = snap(B, null, 3, [1]); if (s) Object.assign(B, { ax: s.ax, ay: s.ay });
      const dr = latticeDrop(B); if (dr >= best.drop * 0.8) Object.assign(best, B, { drop: dr, p: s ? s.p : best.p }); best.s = r.s; } } catch (e) {} if (best.s == null) best.s = 1; }
  if (window.__bnDebug) window.__alignLog = log; return best; }
async function autoAlign(A, opt = {}) { // まず手で合わせた近く（縮尺±4%・1〜2マス）を道路で詰める。だめなときだけ広く探す
  let how = '', p1 = 0, s1 = Infinity, wide = false; const A1 = { ax: A.ax, ay: A.ay, as: A.as };
  const NAR = []; for (let f = 0.88; f <= 1.121; f += 0.02) NAR.push(+f.toFixed(2)); // 目で合わせた縮尺の±12%
  try { const r = await roadAlign(A1, { scales: NAR }); if (r && isFinite(r.s) && r.s < 4.5) { Object.assign(A1, { ax: r.ax, ay: r.ay, as: r.as }); how = 'road'; s1 = r.s; } } catch (e) {}
  if (!how) { const e = edgeAlign(A1); if (e && isFinite(e.s)) { Object.assign(A1, { ax: e.ax, ay: e.ay, as: e.as }); how = 'edge'; } }
  const b = how === 'road' ? snap(A1, null, 3, [1]) : snap(A1); if (b) { Object.assign(A1, { ax: b.ax, ay: b.ay, as: b.as }); p1 = b.p; }
  if (!(how === 'road' && p1 >= 0.9) && !opt.noWide) { $('#impMsg').textContent = 'ズームと位置を広めに探しています…';
    try { const w = await wideAlign(A, 0.85); if (w && w.p > p1) { Object.assign(A1, { ax: w.ax, ay: w.ay, as: w.as }); p1 = w.p; s1 = w.s; how = 'road'; wide = true; } } catch (e) {} }
  Object.assign(A, { ax: A1.ax, ay: A1.ay, as: A1.as });
  let res = classifyCells(cellGeom(cellsInView(A)), A, null, true);
  const pf = priorFix(res, A); if (pf.fixed) { res = pf.res; A.ax = pf.A.ax; A.ay = pf.A.ay; }
  return { res, purity: p1 || res.purity, how, fixed: !!pf.fixed, s: s1, wide }; }
function drawImpCells(res) { const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1; impCv.width = W * dpr; impCv.height = H * dpr; impCv.style.width = W + 'px'; impCv.style.height = H + 'px';
  const x = impCv.getContext('2d'); x.scale(dpr, dpr); x.clearRect(0, 0, W, H); if (!res) return;
  if (!IMP.running) { x.lineWidth = 1; x.strokeStyle = 'rgba(255,40,140,.55)'; for (const o of res.out) { const b = h3.cellToBoundary(o.c); x.beginPath(); b.forEach((q, i) => { const p = map.project([q[1], q[0]]); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); x.stroke(); } }
  for (const o of res.out) { if (o.st === 'mixed') continue; const b = h3.cellToBoundary(o.c); x.beginPath(); b.forEach((q, i) => { const p = map.project([q[1], q[0]]); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath();
    x.fillStyle = o.st === 'fog' ? 'rgba(47,107,255,.28)' : 'rgba(34,197,94,.30)'; x.fill(); x.strokeStyle = o.st === 'fog' ? 'rgba(47,107,255,.9)' : 'rgba(22,163,74,.9)'; x.lineWidth = 1.5; x.stroke(); } }
async function loadImage(file) { const url = URL.createObjectURL(file); const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return { url, w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data, cv: c }; }
function setFrame(data) { IMP.data = data; const c = IMP.cv && IMP.cv.width === IMP.w && IMP.cv.height === IMP.h ? IMP.cv : document.createElement('canvas'); c.width = IMP.w; c.height = IMP.h;
  c.getContext('2d').putImageData(new ImageData(data, IMP.w, IMP.h), 0, 0); IMP.cv = c; }
function enterImp() { document.body.classList.add('imp'); impEl.classList.add('on'); map.easeTo({ bearing: 0, pitch: 0, duration: 0 }); map.dragPan.enable(); map.scrollZoom.enable(); map.touchZoomRotate.enable(); map.touchZoomRotate.disableRotation(); }
function exitImp() { document.body.classList.remove('imp'); impEl.classList.remove('on'); drawImpCells(null); impImg.removeAttribute('src'); IMP.running = false; }
async function nextImport() {
  const f = IMP.queue.shift(); if (!f) { exitImp(); learnFromImports(); impDone(); return; }
  enterImp(); IMP.ax = 0; IMP.ay = 0; IMP.as = 1; IMP.isVideo = /^video\//.test(f.type) || /\.(mov|mp4|m4v)$/i.test(f.name || ''); IMP.last = null; drawImpCells(null);
  impImg.style.opacity = $('#impOp').value / 100; $('#impOk').disabled = false; $('#impSnap').disabled = false;
  const n = IMP.total - IMP.queue.length;
  $('#impTitle').textContent = `位置を合わせる（${n}/${IMP.total}）` + (IMP.isVideo ? '・画面録画' : ''); $('#impQuit').textContent = 'やめる';
  $('#impMsg').textContent = '地図を動かして、だいたい同じ場所・同じ大きさにする（ピンクの線＝このアプリの六角形。Bumpの六角形の境目に重なるとぴったり）。そのあと「自動で合わせる」。';
  try {
    if (IMP.isVideo) await loadVideoFirst(f);
    else { const r = await loadImage(f); Object.assign(IMP, { w: r.w, h: r.h, data: r.data, cv: r.cv }); impImg.src = r.url; }
    impApply(); drawGrid();
  } catch (e) { toast('読み込めなかった：' + (e.message || e), 3000); nextImport(); }
}
// 位置合わせ中は、このアプリの六角形の格子（細い線）を重ねて見せる：Bumpの六角形の境目と重ねれば、手でもぴったり合わせられる
let gridRaf = 0;
function drawGrid() { const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1; impCv.width = W * dpr; impCv.height = H * dpr; impCv.style.width = W + 'px'; impCv.style.height = H + 'px';
  const x = impCv.getContext('2d'); x.scale(dpr, dpr); x.clearRect(0, 0, W, H); const b = map.getBounds();
  const ring = [[b.getNorth(), b.getWest()], [b.getNorth(), b.getEast()], [b.getSouth(), b.getEast()], [b.getSouth(), b.getWest()], [b.getNorth(), b.getWest()]];
  let cells = []; try { cells = h3.polygonToCells(ring, 10); } catch (e) {} if (!cells.length || cells.length > 4000) return;
  const c0 = h3.cellToBoundary(cells[0]), p0 = map.project([c0[0][1], c0[0][0]]), p1 = map.project([c0[1][1], c0[1][0]]); if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 5) return;
  x.lineWidth = 1; x.strokeStyle = 'rgba(255,40,140,.75)';
  for (const c of cells) { const bd = h3.cellToBoundary(c); x.beginPath(); bd.forEach((q, i) => { const p = map.project([q[1], q[0]]); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); x.stroke(); } }
map.on('move', () => { if (!impEl.classList.contains('on') || IMP.running) return; cancelAnimationFrame(gridRaf); gridRaf = requestAnimationFrame(drawGrid); });
$('#impSnap').addEventListener('click', async () => { const btn = $('#impSnap'); btn.disabled = true; $('#impMsg').textContent = '道路の形で位置を探しています…';
  try { const r = await autoAlign(IMP); impApply(); drawImpCells(r.res); IMP.last = r.res;
    const hf = hexFrac(IMP); if (hf < MIN_HEX) { IMP.last = { out: [], tooFar: true }; drawImpCells(null); $('#impOk').disabled = true;
      $('#impMsg').textContent = `このスクショは引きすぎ（六角形が小さい）。引いた画面は、塗れていない所まで塗れて見えるので取り込まない。六角形が指先くらいになるまで拡大したスクショで。`; return; }
    $('#impOk').disabled = false;
    const nf = r.res.out.filter(o => o.st === 'fog').length, nc = r.res.out.filter(o => o.st === 'clear').length;
    $('#impMsg').textContent = r.purity > 0.9 ? `${r.wide ? '大きくずれていたので広く探した。特によく確認して。' : ''}合わせた（一致度${Math.round(r.purity * 100)}%${r.fixed ? '・前の記録で1マス補正' : ''}）。Bumpの六角形とピンクの線、道どうしが重なっているか目で確認して。緑＝塗り済み${nc}マス、青＝霧${nf}マス。よければ「取り込む」。`
      : `合わせきれていないかも（一致度${Math.round(r.purity * 100)}%）。地図をスクショにもう少し近づけて、もう一回「自動で合わせる」。`;
  } catch (e) { $('#impMsg').textContent = '位置合わせに失敗：' + e.message; } finally { btn.disabled = false; } });
$('#impOk').addEventListener('click', async () => {
  if (IMP.isVideo) { await runVideo(); return; }
  if (IMP.last && IMP.last.tooFar) return;
  if (hexFrac(IMP) < MIN_HEX) { $('#impMsg').textContent = '引きすぎの画像なので取り込まない。拡大したスクショで。'; return; }
  const res = IMP.last && IMP.last.out.length ? IMP.last : classifyCells(cellGeom(cellsInView(IMP)), IMP, null, true);
  const P = res.out.filter(o => o.st === 'clear').map(o => o.c), F = res.out.filter(o => o.st === 'fog').map(o => o.c);
  const r = applyStatus(P, F); IMP.sumP += r.np; IMP.sumF += F.length; IMP.sumN += P.length + F.length; IMP.lastBatch = (IMP.lastBatch || []).concat(res.out); IMP.last = null;
  toast(`反映：塗り +${r.np}／霧 ${F.length}`, 1500); nextImport(); });
$('#impSkip').addEventListener('click', () => { IMP.last = null; nextImport(); });
$('#impQuit').addEventListener('click', () => { if (IMP.running) { IMP.running = false; IMP.queue = []; return; } IMP.queue = []; IMP.last = null; exitImp(); learnFromImports(); if (IMP.sumN) impDone(); });
function impDone() { // 取り込み結果のまとめ（取り消しもここから）
  if (!IMP.sumN) { if (IMP.note) toast(IMP.note, 3500); return; }
  $('#doneTxt').innerHTML = `<b>${IMP.sumN.toLocaleString()}マス</b>を読み取った（約${(IMP.sumN * 0.0151).toFixed(1)}km²）<br>新しく塗り済み <b>+${IMP.sumP}</b>・霧 <b>${IMP.sumF}</b>${IMP.note ? '<br><small>' + IMP.note + '</small>' : ''}`;
  toastEl.classList.remove('on'); $('#impDone').classList.add('on'); clearTimeout(IMP.doneT); IMP.doneT = setTimeout(() => $('#impDone').classList.remove('on'), 12000); }
function undoImport() { const u = IMP.undo; if (!u) return; painted = new Set(u.painted); fogKnown = new Set(u.fog); store.set('painted', [...painted]); unionDirty = true; mirrorSave(); saveFog(); refreshFog(); dataNote();
  IMP.undo = null; $('#impDone').classList.remove('on'); toast('取り込みを取り消した', 2000); }
$('#bUndoImp').addEventListener('click', undoImport); $('#bDoneOk').addEventListener('click', () => $('#impDone').classList.remove('on'));
// 画面録画：最初の1コマを合わせたら、あとはコマごとのズレを追いかけて取り込む
const vid = $('#impVid');
function seekTo(t) { return new Promise(res => { const h = () => { vid.removeEventListener('seeked', h); res(); }; vid.addEventListener('seeked', h); vid.currentTime = t; }); }
const VMAX = 760; // 録画のコマは横760pxまでに縮めて読む（速さと精度のバランス）
function grabFrame() { const sc = Math.min(1, VMAX / vid.videoWidth), w = Math.round(vid.videoWidth * sc), h = Math.round(vid.videoHeight * sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(vid, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; }
async function loadVideoFirst(file) { vid.muted = true; vid.playsInline = true; vid.src = URL.createObjectURL(file);
  await new Promise((res, rej) => { vid.onloadeddata = res; vid.onerror = () => rej(new Error('動画を開けない（形式を確認）')); vid.load(); });
  try { await vid.play(); vid.pause(); } catch (e) {} // iPhoneのSafariは一度再生しないとコマが取れないことがある
  await seekTo(0.05); const sc = Math.min(1, VMAX / vid.videoWidth); IMP.w = Math.round(vid.videoWidth * sc); IMP.h = Math.round(vid.videoHeight * sc); setFrame(grabFrame());
  impImg.src = IMP.cv.toDataURL('image/jpeg', 0.8);
  $('#impMsg').textContent = `画面録画（${Math.round(vid.duration)}秒）の最初のコマ。地図をだいたいの場所に動かして「自動で合わせる」→「取り込む」。残りのコマは自動で追いかける（途中でズームを変えてもOK）。`; }
const PYR = new WeakMap();
function grayDown(data, w, h, f) { let m = PYR.get(data); if (!m) PYR.set(data, m = {}); if (m[f]) return m[f];
  const W = Math.floor(w / f), H = Math.floor(h / f), g = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y * f) * w + x * f) * 4; g[y * W + x] = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; } return m[f] = { g, W, H }; }
function trackShift(prev, cur, w, h, guess, reg) { // 基準コマ→今のコマで地図がどれだけ動いたか（ピクセル、粗→細）。reg：縦の一部だけで測る
  const search = (f, cx, cy, R) => { const A = grayDown(prev, w, h, f), B = grayDown(cur, w, h, f); let best = [Infinity, cx, cy];
    const y0 = Math.floor(A.H * (reg ? reg[0] : 0.12)), y1 = Math.floor(A.H * (reg ? reg[1] : 0.78)), x0 = Math.floor(A.W * 0.06), x1 = Math.floor(A.W * 0.80), stp = f >= 4 ? 1 : 2;
    for (let dy = cy - R; dy <= cy + R; dy++) for (let dx = cx - R; dx <= cx + R; dx++) { let s = 0, n = 0;
      for (let y = y0; y < y1; y += stp) { const yy = y + dy; if (yy < 0 || yy >= B.H) continue; for (let x = x0; x < x1; x += stp) { const xx = x + dx; if (xx < 0 || xx >= B.W) continue; s += Math.abs(A.g[y * A.W + x] - B.g[yy * B.W + xx]); n++; } }
      if (n > 300) { s /= n; if (f >= 16) s += 0.3 * Math.hypot(dx - cx, dy - cy); if (s < best[0]) best = [s, dx, dy]; } } return best; }; // 粗い段階では予想位置から遠いほど少し不利に
  const g = guess || [0, 0]; let r;
  if (reg) { r = search(4, Math.round(g[0] / 4), Math.round(g[1] / 4), 3); r = search(2, r[1] * 2, r[2] * 2, 2); r = search(1, r[1] * 2, r[2] * 2, 2); }
  else { r = search(16, Math.round(g[0] / 16), Math.round(g[1] / 16), 16); r = search(8, r[1] * 2, r[2] * 2, 2); r = search(4, r[1] * 2, r[2] * 2, 2); r = search(2, r[1] * 2, r[2] * 2, 2); r = search(1, r[1] * 2, r[2] * 2, 2); } // 1/16の粗さで±256pxまで探してから細かく
  return { dx: r[1], dy: r[2], err: r[0] }; }
function scaleTrack(key, cur, w, h) { // ズームが変わったとき：基準コマ→今のコマの「倍率と移動」を画像どうしで測る
  const run = (f, scales, cx, cy, R, stp) => { const A = grayDown(key, w, h, f), B = grayDown(cur, w, h, f), mx = A.W / 2, my = A.H / 2; let best = [Infinity, 1, cx, cy];
    const y0 = Math.floor(A.H * 0.14), y1 = Math.floor(A.H * 0.76), x0 = Math.floor(A.W * 0.08), x1 = Math.floor(A.W * 0.78);
    for (const s of scales) for (let ty = cy - R; ty <= cy + R; ty++) for (let tx = cx - R; tx <= cx + R; tx++) { let sum = 0, n = 0;
      for (let y = y0; y < y1; y += stp) { const yy = Math.round(my + s * (y - my) + ty); if (yy < 0 || yy >= B.H) continue; const ro = y * A.W, rb = yy * B.W;
        for (let x = x0; x < x1; x += stp) { const xx = Math.round(mx + s * (x - mx) + tx); if (xx < 0 || xx >= B.W) continue; sum += Math.abs(A.g[ro + x] - B.g[rb + xx]); n++; } }
      if (n > 150) { sum /= n; if (sum < best[0]) best = [sum, s, tx, ty]; } } return best; };
  const sc = []; for (let s = 0.55; s <= 1.85; s *= 1.035) sc.push(s);
  let r = run(8, sc, 0, 0, 14, 2); const s0 = r[1], fine = []; for (let k = -4; k <= 4; k++) fine.push(s0 * Math.pow(1.007, k));
  r = run(4, fine, r[2] * 2, r[3] * 2, 2, 2);
  return { s: r[1], tx: r[2] * 4, ty: r[3] * 4, err: r[0] }; }
function zoomChange(key, cur, w, h, tr) { // 上と下で動きが違えば、ズームが変わった
  const t = trackShift(key, cur, w, h, [tr.dx, tr.dy], [0.12, 0.40]), b = trackShift(key, cur, w, h, [tr.dx, tr.dy], [0.50, 0.78]);
  return (b.dy - t.dy) / (0.38 * h); }
function rebase(A0, D) { // 今のコマの真ん中へ地図を動かして、基準を今のコマに付け替える（遠くまでスクロールしてもズレがたまらない）
  const [X, Y] = imgToScr(IMP.w / 2 + D[0], IMP.h / 2 + D[1], A0); map.panBy([X - window.innerWidth / 2, Y - window.innerHeight / 2], { duration: 0 });
  return { ax: 0, ay: 0, as: A0.as }; }
async function relock(A, ds) { // 道路の形でズレを直す（ためたズレを1〜2マスでも戻せるよう±60px）。今の位置より道路の重なりがはっきり良くて、六角形の重なりも悪くならないときだけ採用
  const pur = B => classifyCells(cellGeom(cellsInView(B).filter((_, i) => i % 2 === 0).slice(0, 240)), B).purity;
  try { const p0 = pur(A), cur = await roadAlign(A, { scales: [1], R: 0 });
    const r = await roadAlign(A, { scales: ds ? [1 - ds, 1 - ds / 2, 1, 1 + ds / 2, 1 + ds] : [0.98, 0.99, 1, 1.01, 1.02], R: 60 });
    if (r && cur && isFinite(r.s) && isFinite(cur.s) && r.s < cur.s - 0.1) { const B = { ax: r.ax, ay: r.ay, as: r.as }; const s = snap(B, null, 3, [1]); if (s) Object.assign(B, { ax: s.ax, ay: s.ay });
      if (pur(B) >= p0 - 0.01) { Object.assign(A, B); return A; } } } catch (e) {}
  const s = snap(A, null, 3, [1]); if (s && s.p >= 0.8) Object.assign(A, { ax: s.ax, ay: s.ay }); return A; }
async function reacquire(A0, D) { // 見失ったとき（ズームを変えた・速すぎた）：道路の形で探し直す
  const A = rebase(A0, D);
  try { const w = await wideAlign({ ax: 0, ay: 0, as: A.as }, 0.86); if (w && w.s < 4.5) return { ax: w.ax, ay: w.ay, as: w.as }; } catch (e) {}
  return null; }
function drawVotes(votes) { const out = []; for (const [c, v] of votes) if (v[0] !== v[1]) out.push({ c, st: v[1] > v[0] ? 'clear' : 'fog' }); drawImpCells({ out }); }
async function runVideo() {
  if (IMP.running) return; IMP.running = true; const msg = t => { $('#impMsg').textContent = t; }; $('#impOk').disabled = true; $('#impSnap').disabled = true;
  if (!IMP.last) { msg('最初のコマの位置を合わせています…'); const r = await autoAlign(IMP); impApply();
    if (r.purity < 0.85) { msg(`最初のコマが地図と合わない（一致度${Math.round(r.purity * 100)}%）。地図をもう少し近づけてから「取り込む」。`); IMP.running = false; $('#impOk').disabled = false; $('#impSnap').disabled = false; return; } }
  impImg.style.opacity = 0; $('#impQuit').textContent = 'ここで止める'; // 録画中は読み取ったマスだけを表示
  let far = 0, wet = 0; const okZoom = (A, D) => hexFrac(A, D) >= MIN_HEX;
  const votes = new Map(); const vote = res => { for (const o of res.out) { if (o.st === 'mixed') continue; const v = votes.get(o.c) || [0, 0]; v[o.st === 'fog' ? 0 : 1]++; votes.set(o.c, v); } };
  let A0 = { ax: IMP.ax, ay: IMP.ay, as: IMP.as };
  if (okZoom(A0)) vote(classifyCells(cellGeom(cellsInView(A0)), A0, null, true)); else far++; drawVotes(votes);
  let key = IMP.data, keyD = [0, 0], D = [0, 0], last = [0, 0], lost = 0, tries = 0, used = 1, reacq = 0, lostAll = 0, lostN = 0, skipped = 0, skipTotal = 0, errs = [], errMed = 4, zooms = 0, lostAt = 0, fine = 0, lastStep = 0.35; const dur = vid.duration || 0; let stepT = 0.25;
  for (let t = 0.05 + stepT; t < dur; t += stepT) {
    const stepUsed = stepT, mvN = Math.hypot(last[0], last[1]) / Math.max(0.05, lastStep) * 0.35; // 0.35秒あたりの動き（px）
    stepT = fine > 0 ? (fine--, 0.034) : lost ? 0.25 : mvN > 400 ? 0.034 : mvN > 160 ? 0.05 : mvN > 80 ? 0.12 : mvN > 40 ? 0.22 : 0.33; // 速く動いている所は細かく読む
    const retry = () => { if (stepUsed > 0.04) { t -= stepUsed; fine = 12; stepT = 0.034; return true; } return false; }; // 追えなかったら、少し戻って細かく読み直す
    if (!IMP.running) break;
    await seekTo(t); const cur = grabFrame(); setFrame(cur);
    const pct = Math.min(100, Math.round(t / dur * 100));
    if (lost) { // 見失い中
      if (++tries > 6) { lostAll = 1; break; } // 見つからない → ここまでで終わり（違う場所に当てはめて間違ったデータを入れないため）
      msg(`見失ったので道路の形で探し直し中…（${pct}%）`); D = [D[0] + last[0], D[1] + last[1]]; last = [last[0] * 0.5, last[1] * 0.5];
      if (waterFrac() > 0.55) { wet++; continue; } // 海・探索率の画面などは飛ばす
      const A = await reacquire(A0, D); if (!A) continue;
      const fr = classifyCells(cellGeom(cellsInView(A)), A, null, true); let an = 0, aa = 0;
      for (const o of fr.out) { if (o.st === 'mixed') continue; const v = votes.get(o.c); if (!v || v[0] === v[1]) continue; an++; if ((v[1] > v[0]) === (o.st === 'clear')) aa++; }
      if (an < 25 || aa / an < 0.9) continue; // それまでに読んだマスと重なって、しかも一致するときだけ採用（重ならない＝確かめようがないので使わない）
      A0 = A; D = [0, 0]; key = cur; keyD = [0, 0]; last = [0, 0]; lastStep = 0.35; lost = 0; tries = 0; reacq++; used++; errs = [];
      if (window.__bnDebug) { const [X, Y] = imgToScr(IMP.w / 2, IMP.h / 2, A0); const c = map.unproject([X, Y]); (window.__vidLog = window.__vidLog || []).push(['reacq', +t.toFixed(2), +c.lat.toFixed(4), +c.lng.toFixed(4), +A0.as.toFixed(3)]); }
      if (okZoom(A0)) vote(fr); else far++; drawVotes(votes); continue;
    }
    const kk = stepUsed / Math.max(0.05, lastStep), pred = [D[0] + last[0] * kk, D[1] + last[1] * kk];
    const tr = trackShift(key, cur, IMP.w, IMP.h, [keyD[0] - pred[0], keyD[1] - pred[1]]);
    const zc = zoomChange(key, cur, IMP.w, IMP.h, tr), errLim = Math.max(18, 3 * errMed);
    if (window.__bnDebug) (window.__vidLog = window.__vidLog || []).push(['tr', +t.toFixed(2), +stepUsed.toFixed(2), tr.dx, tr.dy, +tr.err.toFixed(1), +errLim.toFixed(1), +zc.toFixed(3), Math.round(pred[0]), Math.round(pred[1])]);
    if (stepUsed > 0.04 && (tr.err > Math.max(9, 2.5 * errMed) || Math.abs(zc) > 0.015) && retry()) continue; // 怪しい → 少し戻って細かく読み直す
    if (Math.abs(zc) > 0.015) { // ズームが変わったかも → 倍率を測る。拡大縮小で説明できるときだけ付け替える（速いスクロールのブレと区別）
      const z = scaleTrack(key, cur, IMP.w, IMP.h); if (window.__bnDebug) (window.__vidLog = window.__vidLog || []).push(['zoom', +t.toFixed(2), +zc.toFixed(4), +z.s.toFixed(3), Math.round(z.err), Math.round(errLim), Math.round(tr.err)]);
      const zoomOk = z.s > 0.6 && z.s < 1.67 && Math.abs(Math.log(z.s)) > 0.015 && z.err <= errLim * 1.6 && z.err < 0.85 * tr.err;
      if (zoomOk) { const c = [IMP.w / 2, IMP.h / 2], pc = [c[0] - z.tx / z.s + keyD[0], c[1] - z.ty / z.s + keyD[1]];
        const [X, Y] = imgToScr(pc[0], pc[1], A0); map.panBy([X - window.innerWidth / 2, Y - window.innerHeight / 2], { duration: 0 });
        const A = await relock({ ax: 0, ay: 0, as: A0.as / z.s }, 0.03);
        A0 = A; D = [0, 0]; key = cur; keyD = [0, 0]; last = [0, 0]; lastStep = 0.35; errs = []; zooms++;
        if (okZoom(A0)) { const fr = classifyCells(cellGeom(cellsInView(A0)), A0, null, true); vote(fr); used++; } else far++; drawVotes(votes); continue; }
      if (tr.err > errLim) { if (retry()) continue; lost = 1; tries = 0; lostN++; lostAt = t; continue; } }
    if (tr.err > errLim) { if (retry()) continue; lost = 1; tries = 0; lostN++; lostAt = t; continue; } // 速すぎて追えない
    errs.push(tr.err); if (errs.length > 15) errs.shift(); errMed = errs.slice().sort((p, q) => p - q)[errs.length >> 1];
    const Dn = [keyD[0] - tr.dx, keyD[1] - tr.dy];
    // コマの追跡（画像のズレ測定）を信じる。六角形の境目チェックで明らかに悪いときだけ微調整
    let Dc = Dn, p0 = tr.err <= 40 ? classifyCells(cellGeom(cellsInView(A0, Dn).filter((_, i) => i % 2 === 0).slice(0, 240)), A0, Dn).purity : 0;
    if (p0 < 0.9 && tr.err <= 40) { const s = snap(A0, Dn, 6, [1]); if (s && s.p >= 0.88 && s.p - p0 > 0.04) { const sc = impLayout().sc * A0.as; Dc = [Dn[0] + (s.ax - A0.ax) / sc, Dn[1] + (s.ay - A0.ay) / sc]; p0 = s.p; } }
    if (p0 < 0.82) { if (retry()) continue; lost = 1; tries = 0; lostN++; lostAt = t; continue; }
    const s = { p: p0 };
    last = [Dc[0] - D[0], Dc[1] - D[1]]; lastStep = stepUsed; D = Dc;
    if (!okZoom(A0, D)) { far++; if (window.__bnDebug) (window.__vidLog = window.__vidLog || []).push(['far', +t.toFixed(2), +hexFrac(A0, D).toFixed(4), +A0.as.toFixed(3)]); key = cur; keyD = D.slice(); if (Math.hypot(D[0], D[1]) > IMP.h * 0.18) { A0 = await relock(rebase(A0, D)); D = [0, 0]; keyD = [0, 0]; } continue; } // 引きすぎのコマは位置だけ追う
    const fr = classifyCells(cellGeom(cellsInView(A0, D)), A0, D, true);
    // それまでに読んだ結果と食い違うコマ（ズレて読んだコマ）は使わない
    let an = 0, aa = 0; for (const o of fr.out) { if (o.st === 'mixed') continue; const v = votes.get(o.c); if (!v || v[0] + v[1] < 1 || v[0] === v[1]) continue; an++; if ((v[1] > v[0]) === (o.st === 'clear')) aa++; }
    if (window.__bnDebug) (window.__vidLog = window.__vidLog || []).push([+t.toFixed(2), Math.round(D[0]), Math.round(D[1]), +(s.p).toFixed(3), an, an ? +(aa / an).toFixed(3) : null, Math.round(tr.err), +zc.toFixed(4)]);
    if (an >= 20 && aa / an < 0.9 && retry()) continue; // それまでの結果と食い違う → まず細かく読み直す
    if (an >= 20 && aa / an < 0.9) { skipped++; skipTotal++; if (skipped >= 3) { lost = 1; tries = 0; lostN++; skipped = 0; lostAt = t; } continue; }
    skipped = 0; used++; vote(fr);
    if (window.__bnDebug && used % 4 === 0) { const [X, Y] = imgToScr(IMP.w / 2 + D[0], IMP.h / 2 + D[1], A0); const c = map.unproject([X, Y]); (window.__geo = window.__geo || []).push([+t.toFixed(2), +c.lat.toFixed(5), +c.lng.toFixed(5), +A0.as.toFixed(3)]); }
    key = cur; keyD = D.slice(); // 次は「直前のコマ」からのズレを測る（碁盤の目の道でも取り違えにくい）
    if (Math.hypot(D[0], D[1]) > IMP.h * 0.18) { A0 = await relock(rebase(A0, D)); D = [0, 0]; keyD = [0, 0]; }
    if (used % 3 === 0) drawVotes(votes);
    msg(`画面録画を読み取り中… ${pct}%（${votes.size}マス${far ? `・引きすぎで読まない${far}コマ` : ''}${zooms ? `・ズーム変更${zooms}回` : ''}${reacq ? `・${reacq}回探し直した` : ''}）`);
    await new Promise(r => setTimeout(r, 0));
  }
  // 塗り済みは「霧に見えたコマがない（または5倍以上の差）」ときだけ。少しでも霧に見えたら霧扱い（塗れてないのに塗れた判定を防ぐ）
  const P = [], F = []; for (const [c, v] of votes) { if ((v[1] >= 2 && v[0] === 0) || (v[1] >= 6 && v[1] >= 6 * v[0])) P.push(c); else if (v[0] > 0) F.push(c); } // 塗りは2コマ以上で確認できたものだけ
  window.__vidStat = { used, reacq, lostN, lostAll, skipTotal, zooms, far, wet };
  const r = applyStatus(P, F); IMP.sumP += r.np; IMP.sumF += F.length; IMP.sumN += P.length + F.length;
  IMP.lastBatch = (IMP.lastBatch || []).concat(P.map(c => ({ c, st: 'clear' })), F.map(c => ({ c, st: 'fog' })));
  const notes = []; if (far) notes.push(`引きすぎのコマ${far}枚は読まなかった`); if (lostAll) notes.push(`${Math.round(lostAt)}秒あたりで速く動かして位置を見失ったので、そこまでの分だけ取り込んだ`);
  IMP.running = false; IMP.note = notes.join('・'); nextImport();
}
// 学習：取り込んだ結果と、このアプリで走った記録を比べて「塗れる距離」を調整
function learnFromImports() {
  const batch = IMP.lastBatch || []; IMP.lastBatch = []; const tracks = store.get('tracks', []); if (!batch.length || !tracks.length) return;
  const grid = new Map(), key = (la, lo) => Math.floor(la / 0.002) + ':' + Math.floor(lo / 0.0024);
  for (const t of tracks) for (const p of t.p) { const k = key(p[0], p[1]); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(p); }
  const C = S.calib || { b: {}, n: 0 };
  for (const o of batch) { if (o.st === 'mixed') continue; const q = h3.cellToLatLng(o.c); let dmin = Infinity; const ki = Math.floor(q[0] / 0.002), kj = Math.floor(q[1] / 0.0024);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const arr = grid.get((ki + a) + ':' + (kj + b)); if (arr) for (const p of arr) { const d = hav(q[0], q[1], p[0], p[1]); if (d < dmin) dmin = d; } }
    if (dmin > 80) continue; const bin = Math.min(75, Math.floor(dmin / 5) * 5); const v = C.b[bin] || [0, 0]; v[0] += o.st === 'clear' ? 1 : 0; v[1]++; C.b[bin] = v; C.n++; }
  let R = 52; for (const b of [55, 50, 45]) { const v = C.b[b]; if (v && v[1] >= 12 && v[0] / v[1] < 0.93) R = b; }
  for (const b of [55, 60]) { const v = C.b[b], u = C.b[b - 5]; if (v && u && v[1] >= 12 && u[1] >= 12 && v[0] / v[1] >= 0.96 && u[0] / u[1] >= 0.97) R = Math.max(R, b); }
  S.calib = C; S.rPaint = Math.max(45, Math.min(60, R)); saveS();
}

/* ---------- 場所を検索（OpenStreetMap Nominatim） ---------- */
const mSearch = $('#mSearch');
function openSearch() { mSearch.classList.add('on'); if (!$('#seQ').value.trim()) showRecent(); setTimeout(() => $('#seQ').focus(), 50); }
$('#bSearch').addEventListener('click', openSearch); $('#impFind').addEventListener('click', openSearch);
$('#seClose').addEventListener('click', () => mSearch.classList.remove('on'));
let seBusy = 0;
$('#seForm').addEventListener('submit', async e => { e.preventDefault(); const q = $('#seQ').value.trim(); if (!q || Date.now() - seBusy < 1200) return; seBusy = Date.now();
  const list = $('#seList'); list.textContent = '探しています…'; const b = map.getBounds();
  try { const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=jp&accept-language=ja&viewbox=${b.getWest() - 0.3},${b.getNorth() + 0.3},${b.getEast() + 0.3},${b.getSouth() - 0.3}&q=${encodeURIComponent(q)}`;
    const r = await fetch(u, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status); const js = await r.json();
    list.textContent = ''; if (!js.length) { list.textContent = '見つからなかった。駅名や地名でも試して'; return; }
    for (const it of js) { const btn = document.createElement('button'); const nm = (it.name || it.display_name.split(',')[0]).trim();
      btn.innerHTML = `${esc(nm)}<small>${esc(it.display_name.split(',').slice(1, 4).join('、'))}</small>`;
      btn.addEventListener('click', () => { addRecent(nm, +it.lat, +it.lon); mSearch.classList.remove('on'); if (nav) setFollow(false); map.jumpTo({ center: [+it.lon, +it.lat], zoom: Math.max(map.getZoom(), 14.5) }); toast(nm, 1500); });
      list.appendChild(btn); } }
  catch (err) { list.textContent = '検索できなかった（電波を確認）：' + err.message; } });
/* ---------- データを消えにくく ---------- */
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
{ const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if (ios && !standalone && !store.get('iosHintOff', false)) $('#iosHint').classList.add('on');
  $('#bIosHint').addEventListener('click', () => { $('#iosHint').classList.remove('on'); store.set('iosHintOff', true); }); }

/* ---------- 起動 ---------- */
view('vPlan'); dataNote(); drawPins(); renderVia(); setGoal(S.goal === 'pt' && !S.goalPt ? 'start' : S.goal);
if (store.get('guided', 0) < 3) mGuide.classList.add('on');
loadSpots();
/* ---------- 縮小しても霧が見える：霧を1枚の画像に塗って、塗ったマスだけ消す（形が崩れない） ---------- */
const fogCv = document.createElement('canvas'); fogCv.width = 8; fogCv.height = 8;
let unionShown = false, fogCvKey = '', fogCvBox = null; const cellMerc = new Map();
const mercX = lon => (lon + 180) / 360, mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2)) / Math.PI) / 2;
const unMercY = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;
function cellPoly(c) { let p = cellMerc.get(c); if (!p) { const b = h3.cellToBoundary(c); p = new Float64Array(b.length * 2); for (let i = 0; i < b.length; i++) { p[2 * i] = mercX(b[i][1]); p[2 * i + 1] = mercY(b[i][0]); } cellMerc.set(c, p); } return p; }
function fogColorNow() { return (FOGC[S.fogColor] || FOGC.blue)[0]; }
function drawFogCanvas(force) {
  const src = map.getSource('fogU'); if (!src) return;
  const W0 = map.getContainer().clientWidth, H0 = map.getContainer().clientHeight;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (const p of [[0, 0], [W0, 0], [W0, H0], [0, H0]]) { const q = map.unproject(p); const x = mercX(q.lng), y = mercY(q.lat); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const z = map.getZoom(), key = [S.fogColor, S.unknownIsFog, painted.size, fogKnown.size, fogDataVer].join('|');
  // 前に描いた範囲の中で、縮尺もあまり変わっていなければ描き直さない
  if (!force && fogCvBox && key === fogCvKey && x0 >= fogCvBox[0] && x1 <= fogCvBox[2] && y0 >= fogCvBox[1] && y1 <= fogCvBox[3] && Math.abs(z - fogCvBox[4]) < 0.8) { map.setLayoutProperty('fogU', 'visibility', 'visible'); return; }
  const dx = x1 - x0, dy = y1 - y0; x0 = Math.max(0, x0 - dx); x1 = Math.min(1, x1 + dx); y0 = Math.max(mercY(85), y0 - dy); y1 = Math.min(mercY(-85), y1 + dy);
  const k = Math.min(512 * Math.pow(2, z), 2048 / (x1 - x0), 2048 / (y1 - y0)), W = Math.max(8, Math.ceil((x1 - x0) * k)), H = Math.max(8, Math.ceil((y1 - y0) * k));
  fogCv.width = W; fogCv.height = H; const g = fogCv.getContext('2d'); g.clearRect(0, 0, W, H); g.fillStyle = fogColorNow();
  const midLat = unMercY((y0 + y1) / 2), hexPx = 70 * k / (40075016 * Math.cos(midLat * RAD));
  const path = cells => { g.beginPath(); let n = 0; for (const c of cells) { const p = cellPoly(c); const cxm = p[0]; if (cxm < x0 - 1e-4 || cxm > x1 + 1e-4 || p[1] < y0 - 1e-4 || p[1] > y1 + 1e-4) continue;
      g.moveTo((p[0] - x0) * k, (p[1] - y0) * k); for (let i = 2; i < p.length; i += 2) g.lineTo((p[i] - x0) * k, (p[i + 1] - y0) * k); g.closePath(); n++; } return n; };
  const fillCells = cells => { if (!path(cells)) return; g.fill('nonzero'); if (hexPx < 3) { g.lineWidth = Math.min(1.6, 3 - hexPx); g.strokeStyle = g.fillStyle; g.stroke(); } };
  if (S.unknownIsFog) g.fillRect(0, 0, W, H); else fillCells(fogKnown);
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; fillCells(painted); g.globalCompositeOperation = 'source-over';
  fogCvBox = [x0, y0, x1, y1, z]; fogCvKey = key;
  src.setCoordinates([[x0 * 360 - 180, unMercY(y0)], [x1 * 360 - 180, unMercY(y0)], [x1 * 360 - 180, unMercY(y1)], [x0 * 360 - 180, unMercY(y1)]]);
  map.setLayoutProperty('fogU', 'visibility', 'visible');
  // 画像を作り直したことを地図に伝える（動かし続けない）
  try { src.play(); map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => { try { src.pause(); } catch (e) {} })); } catch (e) {}
}
let fogDataVer = 0;
function buildUnion() { fogDataVer++; if (unionShown) drawFogCanvas(true); }
function showUnion(on) {
  unionShown = on; if (!map.getLayer('fogU')) return;
  if (!on) { map.setLayoutProperty('fogU', 'visibility', 'none'); return; }
  if (unionDirty) { unionDirty = false; fogDataVer++; }
  drawFogCanvas();
}

/* ---------- データ保護：端末内の別の場所にも保存＋自動バックアップ ---------- */
const IDB = { db: null };
function idb() { if (IDB.db) return Promise.resolve(IDB.db);
  // 版2：前の版で保存場所（kv）が作られていない端末があったので、無ければ作る
  return new Promise((res, rej) => { const r = indexedDB.open('bumpnav', 2);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
    r.onsuccess = () => { IDB.db = r.result; IDB.db.onversionchange = () => { try { IDB.db.close(); } catch (e) {} IDB.db = null; }; res(IDB.db); };
    r.onerror = () => rej(r.error); r.onblocked = () => logErr('idb blocked'); }); }
async function idbGet(k) { const db = await idb(); return new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise(res => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); }); }
let mirrorT = 0;
function mirrorSave() { clearTimeout(mirrorT); mirrorT = setTimeout(() => { idbSet('cur', { t: Date.now(), painted: [...painted], fog: [...fogKnown], pins }).catch(() => {}); }, 1200); }
async function snapSave(reason) {
  // 呼ばれた瞬間の状態を先に写す（待っている間に取り込みが進んで「取り込み前」が取り込み後になっていた）
  const P0 = [...painted], F0 = [...fogKnown], t0 = Date.now();
  try { if (!P0.length && !F0.length) return false; const list = (await idbGet('snaps')) || [];
    const last = list[0]; if (last && last.np === P0.length && last.nf === F0.length && t0 - last.t < 60000) return true;
    list.unshift({ t: t0, reason, np: P0.length, nf: F0.length, painted: P0, fog: F0 });
    return await idbSet('snaps', list.slice(0, 8)); } catch (e) { console.warn(e); logErr('snap: ' + e.message); return false; }
}
async function renderSnaps() { const L = $('#snapList'); if (!L) return; L.innerHTML = '';
  let list = []; try { list = (await idbGet('snaps')) || []; } catch (e) {}
  if (!list.length) { L.textContent = 'まだない（取り込み・手で直す・全部消すの前に自動で保存される）'; return; }
  list.forEach((sn, i) => { const row = document.createElement('div'); const a = document.createElement('span'); const d = new Date(sn.t);
    a.textContent = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${sn.reason}・塗り${sn.np.toLocaleString()}`;
    const b = document.createElement('button'); b.className = 'sm'; b.textContent = 'この時に戻す';
    armBtn(b, 'もう一回押すと戻す', async () => { await snapSave('復元する前'); painted = new Set(sn.painted); fogKnown = new Set(sn.fog); store.set('painted', [...painted]); unionDirty = true; mirrorSave(); saveFog(); refreshFog(); dataNote(); openSet(); toast('元に戻した', 2500); });
    row.append(a, b); L.appendChild(row); }); }
(async () => {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
  try { const cur = await idbGet('cur');
    if (cur && cur.painted && cur.painted.length > painted.size + 20 && !store.get('painted', []).length) {
      painted = new Set(cur.painted); fogKnown = new Set(cur.fog || []); store.set('painted', [...painted]); saveFog(); refreshFog(); dataNote();
      toast(`消えていた塗り記録 ${painted.size.toLocaleString()}マスを復旧した`, 4000); }
    else mirrorSave();
    const day = today(); if (store.get('snapDay', '') !== day && await snapSave('毎日の自動保存')) store.set('snapDay', day);  // 記録が空の日は保存できないので、次に開いた時にもう一度
  } catch (e) { console.warn(e); }
})();

/* ---------- 押し間違い防止のボタン ---------- */
function holdBtn(btn, ms, fn) { if (!btn) return; const lab = btn.textContent; let t = 0, st = 0, raf = 0;
  btn.classList.add('hold'); btn.dataset.hold = '長押し';
  const prog = () => { const p = Math.min(1, (Date.now() - st) / ms); btn.style.setProperty('--hp', (p * 100).toFixed(1) + '%'); if (p < 1) raf = requestAnimationFrame(prog); };
  const down = e => { e.preventDefault(); st = Date.now(); btn.classList.add('holding'); prog(); t = setTimeout(() => { up(); if (navigator.vibrate) navigator.vibrate(30); fn(); }, ms); };
  const up = () => { clearTimeout(t); cancelAnimationFrame(raf); btn.classList.remove('holding'); btn.style.setProperty('--hp', '0%'); };
  btn.addEventListener('pointerdown', down); ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, up));
  btn.addEventListener('click', e => { e.preventDefault(); if (Date.now() - st > ms) return; toast('長押しで' + lab.replace(/^.*?(終了|消す)$/, '$1'), 1400); });
  btn.addEventListener('contextmenu', e => e.preventDefault()); }
function armBtn(btn, msg, fn) { if (!btn) return; let armed = 0, lab = '';
  btn.addEventListener('click', e => { e.stopPropagation();
    if (Date.now() - armed > 3000) { armed = Date.now(); lab = btn.textContent; btn.textContent = msg; btn.classList.add('armed');
      setTimeout(() => { if (btn.classList.contains('armed')) { btn.textContent = lab; btn.classList.remove('armed'); } }, 3000); return; }
    armed = 0; btn.textContent = lab; btn.classList.remove('armed'); fn(); }); }

/* ---------- 手で直す：1つ戻す ---------- */
$('#bEditUndo').addEventListener('click', () => { const u = editUndo.pop(); if (!u) return; const [c, wasP, wasF] = u;
  if (wasP) painted.add(c); else painted.delete(c); if (wasF) fogKnown.add(c); else fogKnown.delete(c);
  editN = Math.max(0, editN - 1); $('#editCount').textContent = editN ? `（${editN}マス直した）` : ''; $('#bEditUndo').disabled = !editUndo.length;
  savePainted(); saveFog(); refreshFog(); toast('1つ戻した'); });

/* ---------- 左上の戻るボタン（Bumpと同じ位置） ---------- */
const backBtn = $('#bTopBack');
const MODALS = [['mGuide', () => $('#bGuideOk').click()], ['card', () => closeCard()], ['mRest', () => $('#mRest').classList.remove('on')], ['mSpots', () => $('#mSpots').classList.remove('on')], ['mSearch', () => mSearch.classList.remove('on')], ['mSet', () => closeSet()]];
let impBackArm = 0;
function backTarget() {
  if (document.body.classList.contains('drawing')) return () => cancelDraw();
  if (editing) return () => $('#bEditEnd').click();
  if (document.body.classList.contains('imp')) return () => { if (Date.now() - impBackArm < 3000) { impBackArm = 0; $('#impQuit').click(); } else { impBackArm = Date.now(); toast('もう一回押すと取り込みをやめる', 2500); } };
  if (curTab === 'plan' && mode === 'vResult') return () => $('#bBack').click();
  if (curTab === 'plan' && mode === 'vBusy') return () => $('#bCancel').click();
  return null; }
setInterval(() => { const on = !!backTarget(); if (backBtn.classList.contains('on') !== on) { backBtn.classList.toggle('on', on); document.body.classList.toggle('hasback', on); } }, 250);
backBtn.addEventListener('click', () => { const f = backTarget(); if (f) f(); });

/* ---------- v3.5 下のタブ・全画面ページ ---------- */
function markTabs() { document.body.dataset.tab = curTab; $$('#tabs button').forEach(b => { if (b.dataset.tab === curTab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#planDot').classList.toggle('on', !!store.get('active', null) && curTab !== 'plan'); }
function setTab(t) {
  if (nav && t !== 'plan') { toast('ナビ中は「終了」を長押ししてから'); return; }
  if (t !== curTab) prevTab = curTab;
  curTab = t;
  // 前のページを閉じる
  if (t !== 'menu' && mSet.classList.contains('on')) { mSet.classList.remove('on'); mSet.classList.remove('astab'); dataNote(); }
  $('#pStats').classList.toggle('on', t === 'stats');
  markTabs();
  if (t === 'menu' && !mSet.classList.contains('on')) openSet();
  if (t === 'stats') openStats();
  if (t === 'plan' && mode === 'vPlan') { updEst(); showResume(); setSnap('open'); }
  if (typeof drawArea === 'function') drawArea();
  if (t !== 'plan') updEst();
}
$$('#tabs button').forEach(b => b.addEventListener('click', () => { if (b.dataset.tab === curTab && curTab !== 'map') { setTab('map'); return; } setTab(b.dataset.tab); }));
// メニューを他の操作で閉じたら地図へ
new MutationObserver(() => { if (!mSet.classList.contains('on') && curTab === 'menu') { curTab = 'map'; markTabs(); updEst(); } }).observe(mSet, { attributes: true, attributeFilter: ['class'] });

// ポップアップを全画面ページにして、左上に必ず戻るボタンを付ける
const PAGES = { mTrip: () => $('#mTrip').classList.remove('on'), mSet: () => closeSet(), mSearch: () => mSearch.classList.remove('on'), mSpots: () => $('#mSpots').classList.remove('on'), card: () => closeCard(), mRest: () => $('#mRest').classList.remove('on'), mGuide: () => { const back = guideFromMenu; guideFromMenu = false; $('#bGuideOk').click(); if (back) setTab('menu'); } };
let guideFromMenu = false; $('#bGuide').addEventListener('click', () => { guideFromMenu = true; });
for (const [id, fn] of Object.entries(PAGES)) {
  const m = $('#' + id), box = m.querySelector('.mbox'); if (!box || box.querySelector('.phead')) continue;
  const head = document.createElement('div'); head.className = 'phead';
  const bk = document.createElement('button'); bk.className = 'pback'; bk.setAttribute('aria-label', '戻る');
  bk.innerHTML = '<svg viewBox="0 0 24 24"><path d="M15 4l-8 8 8 8"/></svg>'; bk.addEventListener('click', e => { e.preventDefault(); fn(); });
  const h2 = box.querySelector('h2') || Object.assign(document.createElement('h2'), { textContent: id === 'card' ? 'スポット' : '' });
  head.append(bk, h2);
  const body = document.createElement('div'); body.className = 'pbody';
  while (box.firstChild) body.appendChild(box.firstChild);
  box.append(head, body);
  m.addEventListener('click', e => { if (e.target === m) fn(); });
}
$('#pStats .pback').addEventListener('click', () => setTab('map'));
// iPhoneの左端から右へスワイプしても戻れるように
let edgeX = null, edgeY = 0;
document.addEventListener('touchstart', e => { const t = e.touches[0]; edgeX = t.clientX < 24 ? t.clientX : null; edgeY = t.clientY; }, { passive: true });
document.addEventListener('touchend', e => { if (edgeX == null) return; const t = e.changedTouches[0]; if (t.clientX - edgeX > 80 && Math.abs(t.clientY - edgeY) < 60) goBack(); edgeX = null; }, { passive: true });
function goBack() {
  for (const id of ['mGuide', 'card', 'mRest', 'mSpots', 'mSearch']) if ($('#' + id).classList.contains('on')) { PAGES[id](); return true; }
  if (curTab === 'menu' || curTab === 'stats') { setTab('map'); return true; }
  const f = backTarget(); if (f) { f(); return true; } return false; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') goBack(); });

/* ---------- 地図を触っている間はボタンを消して、手を止めると戻す ---------- */
let busyT = null;
// 指を離してから1秒でボタンを戻す。指の数はタッチの情報で数え直すので、iPhoneで取りこぼしても残らない
let fingers = 0, mouseDown = false, lastMove = 0;
const isBusy = () => document.body.classList.contains('mapbusy');
const unbusy = ms => { clearTimeout(busyT); busyT = setTimeout(() => { busyT = null; document.body.classList.remove('mapbusy'); }, ms); };
const released = () => { if (!fingers && !mouseDown && isBusy()) unbusy(1000); };
map.on('movestart', e => { if (!e.originalEvent || nav) return; clearTimeout(busyT); busyT = null; document.body.classList.add('mapbusy'); });
map.on('move', () => { lastMove = Date.now(); });
const ctn = map.getCanvasContainer();
ctn.addEventListener('touchstart', e => { fingers = e.touches.length; }, { passive: true });
for (const ev of ['touchend', 'touchcancel']) window.addEventListener(ev, e => { fingers = e.touches ? e.touches.length : 0; released(); }, { passive: true, capture: true });
ctn.addEventListener('mousedown', () => { mouseDown = true; }, { passive: true });
window.addEventListener('mouseup', () => { mouseDown = false; released(); }, { passive: true, capture: true });
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, e => { if (e.pointerType === 'mouse') { mouseDown = false; released(); } }, { passive: true, capture: true });
map.on('moveend', () => { if (isBusy() && busyT == null) unbusy(fingers || mouseDown ? 2500 : 1000); });
// 念のため：地図が止まって2.5秒たっても消えたままなら必ず戻す
setInterval(() => { if (isBusy() && Date.now() - lastMove > 2500) { clearTimeout(busyT); busyT = null; fingers = 0; mouseDown = false; document.body.classList.remove('mapbusy'); } }, 500);
window.addEventListener('blur', () => { fingers = 0; mouseDown = false; if (isBusy()) unbusy(300); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { fingers = 0; mouseDown = false; document.body.classList.remove('mapbusy'); } });

/* ---------- 制覇率 ---------- */
let MUNI = null, muniLoading = null;
function loadMuni() { if (MUNI) return Promise.resolve(MUNI); if (muniLoading) return muniLoading;
  muniLoading = fetch('muni.json?v=1').then(r => { if (!r.ok) throw new Error('境界データが読めない'); return r.json(); }).then(d => { MUNI = d.m; return MUNI; }); return muniLoading; }
function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function inMuni(m, x, y) { const b = m.b; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
  for (const poly of m.g) { if (inRing(x, y, poly[0])) { let hole = false; for (let k = 1; k < poly.length; k++) if (inRing(x, y, poly[k])) { hole = true; break; } if (!hole) return true; } } return false; }
const muniOf = new Map();
function findMuni(lat, lon) { for (const m of MUNI) if (inMuni(m, lon, lat)) return m; return null; }
function countMuni() {
  const cnt = new Map();
  for (const c of painted) { let code = muniOf.get(c);
    if (code === undefined) { const [la, lo] = h3.cellToLatLng(c); const m = findMuni(la, lo); code = m ? m.c : null; muniOf.set(c, code); }
    if (code) cnt.set(code, (cnt.get(code) || 0) + 1); }
  return cnt; }
const pctTxt = v => v >= 10 ? v.toFixed(1) + '%' : v >= 1 ? v.toFixed(2) + '%' : v > 0 ? v.toFixed(3) + '%' : '0%';
// 称号：その市区町村の％で決まる
const RANKS = [[0, '未踏の地', '#4a5361'], [0.0001, '足あと', '#8fb0ff'], [1, '見習い開拓者', '#14b8a6'], [5, '街の探検家', '#22c55e'], [10, 'ベテラン開拓者', '#f59e0b'], [25, '地元の達人', '#ff8a1f'], [50, '制覇マスター', '#e3261c'], [75, '伝説の開拓者', '#c026d3'], [100, '完全制覇', '#ffd166']];
const rankOf = pv => { let k = 0; for (let i = 0; i < RANKS.length; i++) if (pv >= RANKS[i][0]) k = i; return k; };
const nextOf = pv => RANKS.find(r => r[0] > pv && r[0] >= 1);
function ttlEl(pv) { const r = RANKS[rankOf(pv)]; const e = document.createElement('span'); e.className = 'ttl'; const i = document.createElement('i'); i.style.background = r[2]; e.append(i, document.createTextNode(r[1])); return e; }
function ringSvg(pv, size, sw, color) { const r = (size - sw) / 2, C = 2 * Math.PI * r, f = pv <= 0 ? 0 : Math.max(0.012, Math.min(1, pv / 100));
  return `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#2a313b" stroke-width="${sw}"/>` +
    (f ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${(C * f).toFixed(2)} ${C.toFixed(2)}"/>` : '') + '</svg>'; }
let stPref = 'all', stSort = 'pct', stOpen = new Set(), stZero = false;
const setStPref = seg('#sPref', stPref, v => { stPref = v; renderStats(); });
seg('#sSort', stSort, v => { stSort = v; renderStats(); });
async function openStats() {
  try { await loadMuni(); } catch (e) { $('#stHero').innerHTML = ''; const p = document.createElement('p'); p.textContent = e.message + '（電波のある所でもう一度開いて）'; $('#stHero').appendChild(p); return; }
  renderStats(); }
// 政令市は区をまとめる
function muniGroups(cnt, pref) { const groups = new Map();
  for (const m of MUNI) { if (pref !== 'all' && m.p !== pref) continue;
    const isWard = /市.+区$/.test(m.n); const key = isWard ? m.p + m.n.slice(0, m.n.indexOf('市') + 1) : m.p + m.n;
    const g = groups.get(key) || { name: isWard ? m.n.slice(0, m.n.indexOf('市') + 1) : m.n, p: m.p, n: 0, t: 0, wards: [], b: null, codes: [] };
    const n = cnt.get(m.c) || 0; g.n += n; g.t += m.t; g.codes.push(m.c);
    g.b = g.b ? [Math.min(g.b[0], m.b[0]), Math.min(g.b[1], m.b[1]), Math.max(g.b[2], m.b[2]), Math.max(g.b[3], m.b[3])] : m.b.slice();
    if (isWard) g.wards.push({ name: m.n.slice(m.n.indexOf('市') + 1), full: m.n, p: m.p, n, t: m.t, b: m.b, codes: [m.c] }); groups.set(key, g); }
  return [...groups.values()]; }
function renderStats() {
  if (!MUNI) return; const cnt = countMuni();
  // いま地図で見ている市区町村
  const c = map.getCenter(), cm = findMuni(c.lat, c.lng), hero = $('#stHero'); hero.innerHTML = '';
  if (cm) { const n = cnt.get(cm.c) || 0, pv = n / cm.t * 100, rk = RANKS[rankOf(pv)], nx = nextOf(pv);
    const rg = document.createElement('div'); rg.className = 'rg'; rg.innerHTML = ringSvg(pv, 132, 14, rk[2]) + '<div class="in"><b></b><small>制覇率</small></div>'; rg.querySelector('b').textContent = pctTxt(pv);
    const tx = document.createElement('div'); tx.innerHTML = '<div class="hn">いま地図で見ている所</div><h3></h3>'; tx.querySelector('h3').textContent = cm.n; tx.appendChild(ttlEl(pv));
    const nxd = document.createElement('div'); nxd.className = 'nx';
    if (nx) { const need = Math.max(1, Math.ceil(nx[0] / 100 * cm.t - n)), prevT = RANKS[rankOf(pv)][0] >= 1 ? RANKS[rankOf(pv)][0] : 0;
      nxd.innerHTML = `次の称号「<b></b>」（${nx[0]}%）まで あと<b>${need.toLocaleString()}</b>マス<div class="nbar"><i></i></div>`; nxd.querySelector('b').textContent = nx[1];
      nxd.querySelector('.nbar i').style.width = Math.max(2, Math.min(100, (pv - prevT) / (nx[0] - prevT) * 100)) + '%'; }
    else nxd.textContent = 'ここは完全制覇！';
    const sub = document.createElement('div'); sub.className = 'nx'; sub.style.color = 'var(--sub)'; sub.textContent = `塗ったマス ${n.toLocaleString()}／${cm.t.toLocaleString()}`;
    tx.append(nxd, sub);
    const acts = document.createElement('div'); acts.className = 'acts';
    const b1 = document.createElement('button'); b1.textContent = '境界を地図で見る'; b1.addEventListener('click', () => showMuni({ name: cm.n, n, t: cm.t, codes: [cm.c], b: cm.b }));
    const b2 = document.createElement('button'); b2.className = 'pri'; b2.textContent = 'ここを塗るルート'; b2.addEventListener('click', () => { setTab('plan'); if (mode !== 'vPlan') $('#bBack').click(); flyToCross(c.lat, c.lng, Math.max(map.getZoom(), 14)); });
    acts.append(b1, b2); hero.append(rg, tx, acts); }
  else { const p = document.createElement('p'); p.textContent = '地図の真ん中が京都・大阪・兵庫・奈良の外。地図を動かすと、その市区町村の制覇率が出る'; hero.appendChild(p); }
  // 合計
  let touched = 0, b10 = 0, b50 = 0; for (const m of MUNI) { const n = cnt.get(m.c) || 0; if (n) touched++; if (n / m.t >= 0.1) b10++; if (n / m.t >= 0.5) b50++; }
  const tot = $('#stTot'); tot.innerHTML = '';
  for (const [v, l] of [[painted.size.toLocaleString(), '塗ったマス'], [`${touched}<small style="font-size:12px;color:var(--sub)">/${MUNI.length}</small>`, '行った市区町村'], [`${b10}`, 'ベテラン以上']]) {
    const d = document.createElement('div'); d.innerHTML = `<b>${v}</b><span>${l}</span>`; tot.appendChild(d); }
  // 府県（押すと絞り込み）
  const pf = new Map(); for (const m of MUNI) { const v = pf.get(m.p) || [0, 0]; v[0] += cnt.get(m.c) || 0; v[1] += m.t; pf.set(m.p, v); }
  const pe = $('#stPref'); pe.innerHTML = '';
  for (const [p, v] of pf) { const pv = v[0] / v[1] * 100, b = document.createElement('button'); b.setAttribute('aria-pressed', String(stPref === p));
    b.innerHTML = ringSvg(pv, 58, 8, RANKS[rankOf(pv)][2]) + '<div><span class="pn"></span><span class="pp"></span><span class="pc"></span></div>';
    b.querySelector('.pn').textContent = p; b.querySelector('.pp').textContent = pctTxt(pv); b.querySelector('.pc').textContent = `${v[0].toLocaleString()}マス`;
    b.addEventListener('click', () => { stPref = stPref === p ? 'all' : p; setStPref(stPref); renderStats(); $('#stList').scrollIntoView({ behavior: 'smooth', block: 'start' }); }); pe.appendChild(b); }
  // 次に狙う：次の称号まで少ないマスで届く所（近い所を優先）
  const nexts = []; for (const m of MUNI) { const n = cnt.get(m.c) || 0; if (!n) continue; const pv = n / m.t * 100, nx = nextOf(pv); if (!nx) continue;
    const need = Math.max(1, Math.ceil(nx[0] / 100 * m.t - n)), mx = (m.b[0] + m.b[2]) / 2, my = (m.b[1] + m.b[3]) / 2, d = hav(c.lat, c.lng, my, mx);
    nexts.push({ m, need, nx, sc: need * (1 + d / 8000) }); }
  nexts.sort((a, b) => a.sc - b.sc); const ne = $('#stNext'); ne.innerHTML = '';
  for (const x of nexts.slice(0, 3)) { const b = document.createElement('button');
    b.innerHTML = `<span class="ic">${x.nx[0]}%</span><span class="tx"><b></b><span></span></span><span class="go">地図 ›</span>`;
    b.querySelector('.tx b').textContent = x.m.n; b.querySelector('.tx span').textContent = `あと${x.need.toLocaleString()}マスで「${x.nx[1]}」`;
    b.addEventListener('click', () => showMuni({ name: x.m.n, n: cnt.get(x.m.c) || 0, t: x.m.t, codes: [x.m.c], b: x.m.b })); ne.appendChild(b); }
  if (!nexts.length) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'まだ塗ったマスがない。Bumpから取り込むか、走って塗ると出てくる'; ne.appendChild(p); }
  // ランキング
  const arr = muniGroups(cnt, stPref);
  const sorter = stSort === 'name' ? (a, b) => a.name.localeCompare(b.name, 'ja') : stSort === 'low' ? (a, b) => (!a.n - !b.n) || a.n / a.t - b.n / b.t : (a, b) => b.n / b.t - a.n / a.t;
  arr.sort(sorter);
  const L = $('#stList'); L.innerHTML = '';
  const row = (g, ward, key, rank) => { const b = document.createElement('button'); b.className = 'r' + (ward ? ' ward' : '');
    const pv = g.n / g.t * 100, col = RANKS[rankOf(pv)][2];
    b.innerHTML = '<span class="rk"></span><span class="nm"></span><span class="pv"></span><span class="bar"><i></i></span><span class="sub"></span>';
    const rk = b.querySelector('.rk'); if (rank) { rk.textContent = rank; if (rank <= 3 && stSort === 'pct' && g.n) rk.classList.add('m' + rank); } else rk.style.visibility = 'hidden';
    b.querySelector('.nm').textContent = g.name; if (!ward && stPref === 'all') { const sm = document.createElement('small'); sm.textContent = g.p; b.querySelector('.nm').appendChild(sm); }
    b.querySelector('.pv').textContent = pctTxt(pv); const bi = b.querySelector('.bar i'); bi.style.width = Math.min(100, Math.max(pv > 0 ? 1.5 : 0, pv)) + '%'; bi.style.background = col;
    const sub = b.querySelector('.sub'); sub.appendChild(ttlEl(pv)); sub.append(`${g.n.toLocaleString()}／${g.t.toLocaleString()}マス` + (g.wards && g.wards.length ? (stOpen.has(key) ? '　▲ 区をたたむ' : '　▼ 区ごと') : '　地図 ›'));
    b.addEventListener('click', () => { if (g.wards && g.wards.length && !ward) { if (stOpen.has(key)) stOpen.delete(key); else stOpen.add(key); renderStats(); return; } showMuni(g); });
    L.appendChild(b); };
  const shown = stSort === 'name' || stZero ? arr : arr.filter(g => g.n > 0), zeros = arr.length - arr.filter(g => g.n > 0).length;
  shown.forEach((g, k) => { const key = g.p + g.name; row(g, false, key, stSort === 'name' ? 0 : k + 1);
    if (g.wards.length && stOpen.has(key)) { const all = document.createElement('button'); all.className = 'r ward'; all.innerHTML = '<span class="rk" style="visibility:hidden"></span><span class="nm"></span><span class="pv">›</span>'; all.querySelector('.nm').textContent = g.name + '全体を地図で見る'; all.addEventListener('click', () => showMuni(g)); L.appendChild(all);
      [...g.wards].sort(sorter).forEach(w => row(w, true)); } });
  if (stSort !== 'name' && zeros) { const mb = document.createElement('button'); mb.className = 'more sm'; mb.textContent = stZero ? 'まだ塗っていない所を隠す' : `まだ塗っていない${zeros}市区町村も見る`; mb.addEventListener('click', () => { stZero = !stZero; renderStats(); }); L.appendChild(mb); }
  if (!arr.length) L.textContent = 'なし'; }
// 地図で色分け（市区町村ごとの制覇率）
function showChoro(on) { document.body.classList.toggle('choro', on); if (!ready) return;
  if (!on) { if (map.getSource('muniC')) map.getSource('muniC').setData(empty()); return; }
  const cnt = countMuni(), feats = MUNI.map(m => ({ type: 'Feature', properties: { pv: (cnt.get(m.c) || 0) / m.t * 100 }, geometry: { type: 'MultiPolygon', coordinates: m.g } }));
  if (!map.getSource('muniC')) { map.addSource('muniC', { type: 'geojson', data: empty() });
    map.addLayer({ id: 'muniC', type: 'fill', source: 'muniC', paint: { 'fill-color': ['interpolate', ['linear'], ['get', 'pv'], 0, '#4a5361', 0.001, '#8fb0ff', 1, '#14b8a6', 5, '#22c55e', 10, '#f59e0b', 25, '#ff8a1f', 50, '#e3261c'], 'fill-opacity': ['case', ['>', ['get', 'pv'], 0], 0.45, 0.12] } });
    map.addLayer({ id: 'muniC-line', type: 'line', source: 'muniC', paint: { 'line-color': '#ffffff', 'line-width': 0.8, 'line-opacity': 0.7 } }); }
  map.getSource('muniC').setData({ type: 'FeatureCollection', features: feats }); }
$('#bChoro').addEventListener('click', async () => { try { await loadMuni(); } catch (e) { toast(e.message); return; } setTab('map'); showChoro(true);
  const c = map.getCenter(); map.easeTo({ zoom: Math.min(map.getZoom(), 10.2), center: [c.lng, c.lat] }); toast('市区町村を制覇率で色分けした', 2200); });
$('#bChoroOff').addEventListener('click', () => showChoro(false));
function showMuni(g) {
  setTab('map');
  const feats = MUNI.filter(m => g.codes.includes(m.c)).map(m => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: m.g } }));
  if (ready) { if (!map.getSource('muni')) { map.addSource('muni', { type: 'geojson', data: empty() }); map.addLayer({ id: 'muni', type: 'line', source: 'muni', paint: { 'line-color': '#ffb36b', 'line-width': 3, 'line-dasharray': [2, 1.5] } }); }
    map.getSource('muni').setData({ type: 'FeatureCollection', features: feats }); }
  map.fitBounds([[g.b[0], g.b[1]], [g.b[2], g.b[3]]], { padding: { top: 70, bottom: 90, left: 30, right: 80 }, duration: 600 });
  toast(`${g.name}：${pctTxt(g.n / g.t * 100)}`, 2500); }


/* ---------- v3.6 霧の色と濃さ ---------- */
const FOGC = { blue: ['#6f95e8', '#3b6fd8', '青'], white: ['#eef1f6', '#c9d1de', '白（Bump風）'], gray: ['#7d8590', '#555d67', '灰色'], purple: ['#9b7bea', '#6d4fd1', '紫'], green: ['#45b98a', '#2a9468', '緑'], black: ['#2a2f38', '#14181e', '黒'] };
function applyFogStyle() { if (!ready || !map.getLayer('fog')) return;
  const [c0, c1] = FOGC[S.fogColor] || FOGC.blue, a = Math.max(0.1, Math.min(0.9, (S.fogAlpha ?? 45) / 100)), on = nav && !free, f = on ? 0.55 : 1;
  map.setPaintProperty('fog', 'fill-color', ['match', ['get', 'k'], 2, '#ff8a1f', 3, '#9aa3ae', 0, c1, c0]);
  map.setPaintProperty('fog', 'fill-opacity', ['match', ['get', 'k'], 2, on ? 0.3 : 0.5, 3, on ? 0.18 : 0.4, 0, Math.min(0.95, a + 0.05) * f, a * f]);
  map.setPaintProperty('fogU', 'raster-opacity', a * f); if (unionShown && fogCvKey && !fogCvKey.startsWith(S.fogColor + '|')) drawFogCanvas(true);
  const lg = $$('#legend span i'); if (lg[1]) lg[1].style.background = c1; if (lg[2]) lg[2].style.background = c0; }
{ const box = $('#fogColors');
  for (const [k, v] of Object.entries(FOGC)) { const b = document.createElement('button'); b.style.background = v[0]; b.setAttribute('aria-label', v[2]); b.title = v[2]; b.dataset.v = k;
    b.addEventListener('click', () => { S.fogColor = k; saveS(); markFog(); applyFogStyle(); }); box.appendChild(b); }
  const markFog = () => { box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === (S.fogColor || 'blue')))); $('#fogAlpha').value = S.fogAlpha ?? 45; $('#fogAlphaV').textContent = (S.fogAlpha ?? 45) + '%'; };
  $('#fogAlpha').addEventListener('input', e => { S.fogAlpha = +e.target.value; saveS(); markFog(); applyFogStyle(); });
  markFog(); }
applyFogStyle();

/* ---------- 設定（道・案内・プライバシー） ---------- */
const bindChk = (id, key, after) => { const el = $(id); el.checked = S[key] !== false; el.addEventListener('change', () => { S[key] = el.checked; saveS(); if (after) after(); }); };
bindChk('#cToll', 'avoidToll'); bindChk('#cSpdWarn', 'spdWarn'); bindChk('#cPriv', 'privacy');
bindChk('#cSpd', 'showSpd', () => document.body.classList.toggle('showspd', S.showSpd !== false));
document.body.classList.toggle('showspd', S.showSpd !== false);
seg('#sFuel', String(S.fuelKm ?? 200), v => { S.fuelKm = +v; saveS(); fuelWarned = false; updOdoNote(); });
seg('#sBreak', String(S.breakMin ?? 120), v => { S.breakMin = +v; saveS(); });

/* ---------- 速度と制限速度 ---------- */
let spdPrev = null, overN = 0, overSaidAt = 0, slowSince = 0, lastBreakAt = 0;
function limitNow() { if (!R || free || !R.lims || !R.lims.length) return 0; let l = 0; for (const [d, v] of R.lims) { if (d <= R.prog + 5) l = v; else break; } return l; }
const spdBuf = [];
function updSpeed(la, lo, speed, acc) {
  const now = Date.now(); let kmh = null;
  // GPSの速度があればそれを使う。なければ位置の差から（精度が悪い・間隔が短すぎる時は使わない）
  if (speed != null && speed >= 0 && isFinite(speed)) kmh = speed * 3.6;
  else if (spdPrev && now - spdPrev[2] > 900 && (acc == null || acc < 35)) { const d = hav(spdPrev[0], spdPrev[1], la, lo); kmh = d < (acc || 10) * 0.6 ? 0 : d / ((now - spdPrev[2]) / 1000) * 3.6; }
  if (acc == null || acc < 35 || !spdPrev) spdPrev = [la, lo, now];
  if (kmh == null || !isFinite(kmh)) return; kmh = Math.min(199, Math.max(0, kmh));
  // 跳ねを抑える：直近3回の真ん中の値、さらに少しなめらかに
  spdBuf.push(kmh); if (spdBuf.length > 3) spdBuf.shift(); const med = spdBuf.slice().sort((a, b) => a - b)[spdBuf.length >> 1];
  const shown = updSpeed.v == null ? med : updSpeed.v * 0.35 + med * 0.65; updSpeed.v = shown < 1.5 ? 0 : shown; kmh = updSpeed.v;
  $('#spdV').textContent = Math.round(kmh);
  tripTick(kmh, acc, now);
  const motor = !planArgs || !planArgs.mode || planArgs.mode === 'moto' || planArgs.mode === 'car';
  const lim = motor ? limitNow() : 0, li = $('#spdLim'); li.hidden = !lim; if (lim) li.textContent = lim;
  overN = lim && kmh > lim + 5 ? overN + 1 : 0; $('#spd').classList.toggle('over', overN >= 2);
  if (overN >= 3 && S.spdWarn !== false && now - overSaidAt > 90000) { overSaidAt = now; speak(`制限速度は${lim}キロです`); }
  // 休憩：5分止まっていたら休憩したとみなす
  if (lastBreakAt < startedAt) lastBreakAt = startedAt;
  if (kmh < 3) { if (!slowSince) slowSince = now; else if (now - slowSince > 300000) lastBreakAt = now; } else slowSince = 0;
  if (S.breakMin > 0 && now - lastBreakAt > S.breakMin * 60000) { lastBreakAt = now; const h = S.breakMin >= 60 ? `${S.breakMin / 60}時間` : `${S.breakMin}分`;
    speak(`${h}走りました。そろそろ休憩しませんか`); toast('休憩しませんか？「給油・休憩」で近くのコンビニを探せる', 5000); }
}

/* ---------- 給油の目安（走った距離） ---------- */
let odo = store.get('odo', { km: 0, fuelAt: 0 }), odoSaved = 0, fuelWarned = false;
function odoAdd(m) { odo.km += m / 1000; if (odo.km - odoSaved > 0.5) { odoSaved = odo.km; store.set('odo', odo); }
  const since = odo.km - odo.fuelAt;
  if (S.fuelKm > 0 && since >= S.fuelKm && !fuelWarned) { fuelWarned = true; speak(`給油してから${Math.round(since)}キロ走りました。そろそろ給油しましょう`); toast('そろそろ給油：「給油・休憩」で近くのガソリンスタンドを探せる', 6000); } }
function updOdoNote() { const since = odo.km - odo.fuelAt; $('#odoNote').textContent = `給油してから ${since.toFixed(1)}km（このアプリで走った合計 ${odo.km.toFixed(0)}km）`; }
$('#bFueled').addEventListener('click', () => { odo.fuelAt = odo.km; store.set('odo', odo); fuelWarned = false; toast('給油距離を0にした'); });

/* ---------- プライバシー：家のまわりを書き出さない ---------- */
function privPts(pts) { if (!S.privacy || !S.home) return pts; const [hl, ho] = S.home; const out = pts.filter(p => hav(p[0], p[1], hl, ho) > 300); return out.length >= 2 ? out : pts; }

/* ---------- 最近の検索 ---------- */
function addRecent(n, lat, lon) { if (!isFinite(lat) || !isFinite(lon)) return; S.recent = [{ n: String(n).slice(0, 80), lat, lon }].concat((S.recent || []).filter(x => x.n !== n)).slice(0, 8); saveS(); }
function showRecent() { const list = $('#seList'); list.textContent = ''; const rc = S.recent || []; if (!rc.length) return;
  const h = document.createElement('p'); h.className = 'note'; h.textContent = '最近の検索'; list.appendChild(h);
  for (const it of rc) { const b = document.createElement('button'); b.textContent = it.n;
    b.addEventListener('click', () => { mSearch.classList.remove('on'); if (nav) setFollow(false); map.jumpTo({ center: [it.lon, it.lat], zoom: Math.max(map.getZoom(), 14.5) }); toast(it.n, 1500); }); list.appendChild(b); }
  const c = document.createElement('button'); c.className = 'sm'; c.textContent = '履歴を消す'; c.addEventListener('click', () => { S.recent = []; saveS(); list.textContent = ''; }); list.appendChild(c); }

/* ---------- 指で範囲を描く：パネルを閉じて地図だけにする → 描いたらパネルに戻る ---------- */
const drawEl = $('#draw'), cv = $('#drawC'), cx = cv.getContext('2d');
let drawMode = 'free', drawPts = [], drawing = false, circleC = null;
const DRAWMSG = { free: ['塗りたい所を指でぐるっと囲む', '指を離すと範囲が決まる'], circle: ['真ん中を押して、外へ指をすべらせる', '指を離すと円が決まる'], pan: ['地図を動かして場所を決める', '決まったら下の「描く」を押す'] };
function drawMsg() { const k = drawEl.classList.contains('pan') ? 'pan' : drawMode; $('#drawMsg').textContent = DRAWMSG[k][0]; $('#drawSub').textContent = DRAWMSG[k][1]; }
seg('#sDrawMode', drawMode, v => { drawMode = v; setPan(false); clearDraw(); drawMsg(); });
function setPan(on) { drawEl.classList.toggle('pan', on); $('#bDrawPan').setAttribute('aria-pressed', String(on)); $('#bDrawPan span').textContent = on ? '描く' : '地図を動かす'; drawMsg(); }
$('#bDrawPan').addEventListener('click', () => setPan(!drawEl.classList.contains('pan')));
function clearDraw() { const r = window.devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; cx.setTransform(r, 0, 0, r, 0, 0); cx.clearRect(0, 0, innerWidth, innerHeight); drawPts = []; circleC = null; }
function paintDraw() { cx.clearRect(0, 0, innerWidth, innerHeight); cx.lineWidth = 4; cx.lineJoin = 'round'; cx.lineCap = 'round'; cx.strokeStyle = '#ff8a1f'; cx.fillStyle = 'rgba(255,138,31,.2)'; cx.setLineDash([]);
  if (drawMode === 'circle' && circleC && drawPts.length) { const p = drawPts[drawPts.length - 1], r = Math.hypot(p[0] - circleC[0], p[1] - circleC[1]); cx.beginPath(); cx.arc(circleC[0], circleC[1], r, 0, Math.PI * 2); cx.fill(); cx.stroke();
    cx.fillStyle = '#ff8a1f'; cx.beginPath(); cx.arc(circleC[0], circleC[1], 5, 0, Math.PI * 2); cx.fill(); return; }
  if (drawPts.length < 2) return; cx.beginPath(); cx.moveTo(drawPts[0][0], drawPts[0][1]); for (const p of drawPts) cx.lineTo(p[0], p[1]); if (!drawing) cx.closePath(); cx.fill(); cx.stroke();
  if (drawing && drawPts.length > 6) { cx.setLineDash([6, 6]); cx.lineWidth = 2; cx.beginPath(); const a = drawPts[drawPts.length - 1]; cx.moveTo(a[0], a[1]); cx.lineTo(drawPts[0][0], drawPts[0][1]); cx.stroke(); } }
function enterDraw() {
  if (nav) { toast('ナビ中は描けない'); return; }
  if (curTab !== 'plan') setTab('plan');
  if (mode !== 'vPlan') view('vPlan');
  clearSug(); document.body.classList.add('drawing'); drawEl.classList.add('on'); setPan(false); clearDraw(); drawMsg();
}
function exitDraw() { document.body.classList.remove('drawing'); drawEl.classList.remove('on', 'pan'); clearDraw(); }
function cancelDraw() { exitDraw(); if (!S.area) setAM('cross'); else setAM('draw'); setSnap('open'); }
$('#bDrawCancel').addEventListener('click', cancelDraw);
$('#bRedraw').addEventListener('click', enterDraw);
cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = true; drawPts = [[e.clientX, e.clientY]]; circleC = [e.clientX, e.clientY]; paintDraw(); });
cv.addEventListener('pointermove', e => { if (!drawing) return; const l = drawPts[drawPts.length - 1]; if (Math.hypot(e.clientX - l[0], e.clientY - l[1]) < 5) return; drawPts.push([e.clientX, e.clientY]); paintDraw(); });
cv.addEventListener('pointerup', () => { if (!drawing) return; drawing = false; paintDraw(); finishDraw(); });
cv.addEventListener('pointercancel', () => { drawing = false; clearDraw(); });
function polyKm2(pts) { const lat0 = pts[0][0] * RAD, kx = 111.32 * Math.cos(lat0), ky = 110.57; let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][1] * kx) * (pts[i][0] * ky) - (pts[i][1] * kx) * (pts[j][0] * ky); return Math.abs(a / 2); }
function drawFail(msg) { toast(msg, 2600); clearDraw(); }
function finishDraw() {
  const r = $('#map').getBoundingClientRect(); let ll = [];
  if (drawMode === 'circle') { if (!circleC || drawPts.length < 2) return drawFail('真ん中を押したまま、外へ指をすべらせて');
    const p = drawPts[drawPts.length - 1], c = map.unproject([circleC[0] - r.left, circleC[1] - r.top]), e = map.unproject([p[0] - r.left, p[1] - r.top]);
    const rad = hav(c.lat, c.lng, e.lat, e.lng); if (rad < 120) return drawFail('円が小さすぎる。もう少し大きく');
    for (let k = 0; k < 48; k++) { const t = k / 48 * 2 * Math.PI; ll.push([c.lat + rad * Math.cos(t) / 111320, c.lng + rad * Math.sin(t) / (111320 * Math.cos(c.lat * RAD))]); } }
  else { if (drawPts.length < 8) return drawFail('指を離さずに、ぐるっと囲んで');
    ll = drawPts.map(p => { const q = map.unproject([p[0] - r.left, p[1] - r.top]); return [+q.lat.toFixed(6), +q.lng.toFixed(6)]; }); }
  const km2 = polyKm2(ll);
  if (km2 < 0.05) return drawFail('範囲が小さすぎる。地図を縮小するか、大きく囲んで');
  if (km2 > 55) return drawFail('範囲が広すぎる（半径4kmくらいまで）。地図を拡大して小さく囲んで');
  S.area = { pts: ll, km2 }; saveS(); exitDraw(); setAM('draw'); setSnap('open');
  const lats = ll.map(p => p[0]), lons = ll.map(p => p[1]);
  requestAnimationFrame(() => map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 70, bottom: sheetVis() + 24, left: 30, right: 70 }, duration: 500, maxZoom: 16 }));
  toast('範囲を決めた', 1800);
}
function drawArea() {
  const on = !!S.area && S.areaMode === 'draw'; document.body.classList.toggle('hasarea', !!S.area); updEst();
  if (ready) { if (!map.getSource('area')) { map.addSource('area', { type: 'geojson', data: empty() });
      map.addLayer({ id: 'area-fill', type: 'fill', source: 'area', paint: { 'fill-color': '#ff8a1f', 'fill-opacity': 0.1 } });
      map.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#ff8a1f', 'line-width': 3, 'line-dasharray': [2, 1.2] } }); }
    map.getSource('area').setData(on && curTab === 'plan' && mode === 'vPlan' ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [S.area.pts.map(p => [p[1], p[0]]).concat([[S.area.pts[0][1], S.area.pts[0][0]]])] } } : empty()); }
  $('#bAreaClear').hidden = !S.area; $('#bRedraw').textContent = S.area ? '描き直す' : '描く';
  if (!S.area) { $('#areaTxt').textContent = 'まだ描いていない。「描く」を押して、地図を指でぐるっと囲む'; updPeek(); return; }
  let n = 0; try { for (const c of h3.polygonToCells(S.area.pts, 10)) if (!painted.has(c) && (S.unknownIsFog || fogKnown.has(c))) n++; } catch (e) {}
  S.areaCells = n; $('#areaTxt').textContent = `囲んだ範囲 ${S.area.km2.toFixed(2)}km²・未開拓 約${n.toLocaleString()}マス。中を全部回るルートを作る`; updPeek(); }
$('#bAreaClear').addEventListener('click', () => { S.area = null; saveS(); drawArea(); });
window.addEventListener('resize', () => { if (drawEl.classList.contains('on')) { clearDraw(); } });

/* ---------- 塗る場所の決め方（十字・指で囲む・おすすめ） ---------- */
const setAMUI = radio('#sArea', S.areaMode, v => {
  if (v === 'draw') { setAM('draw'); enterDraw(); return; }
  if (v === 'suggest') { setAM('suggest'); runSuggest(); return; }
  setAM('cross'); });
function setAM(v) { S.areaMode = v; saveS(); document.body.dataset.am = v; setAMUI(v); if (v !== 'suggest') clearSug(); $('#budRow').hidden = v === 'draw' && !!S.area; drawArea(); updEst(); updPeek(); }
$('#bSugAgain').addEventListener('click', runSuggest);

/* ---------- パネルの開け閉め（地図を動かすと自動で下にしまう） ---------- */
function sheetVis() { if (getComputedStyle(sheet).display === 'none') return 0; return Math.max(0, innerHeight - sheet.getBoundingClientRect().top); }
function setSnap(st) { const peek = st === 'peek' && (mode === 'vPlan' || mode === 'vResult'); sheet.classList.toggle('peek', peek); sheet.classList.toggle('open', !peek); if (!peek) sheet.scrollTop = 0; updMapB(); }
function updPeek() { if (!$('#pkTitle')) return; const M = MODES[S.mode];
  const t = S.areaMode === 'draw' ? (S.area ? '囲んだ範囲を塗る' : '指で囲む') : S.areaMode === 'suggest' ? 'おすすめから選ぶ' : '十字の周りを塗る';
  const sub = S.areaMode === 'draw' && S.area ? `${M.name}・${S.area.km2.toFixed(2)}km²・約${(S.areaCells || 0).toLocaleString()}マス` : `${M.name}・${S.budget}km・約${fmtTime(S.budget)}` + (S.areaMode === 'cross' && estTxt ? '・' + estTxt : '');
  $('#pkTitle').textContent = t; $('#pkSub').textContent = sub; }
{ let y0 = null, t0 = 0, moved = false; const g = $('#grab');
  g.addEventListener('pointerdown', e => { y0 = e.clientY; t0 = Date.now(); moved = false; g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointermove', e => { if (y0 == null) return; if (Math.abs(e.clientY - y0) > 8) moved = true; });
  g.addEventListener('pointerup', e => { if (y0 == null) return; const dy = e.clientY - y0; y0 = null;
    if (!moved) setSnap(sheet.classList.contains('peek') ? 'open' : 'peek'); else setSnap(dy > 0 ? 'peek' : 'open'); });
  g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSnap(sheet.classList.contains('peek') ? 'open' : 'peek'); } });
  // しまった状態の帯をタップ・上に引くと開く
  for (const el of [$('#peek'), $('#vResult .rhead')]) { let yy = null;
    el.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; yy = e.clientY; });
    el.addEventListener('pointerup', e => { if (yy == null) return; const dy = e.clientY - yy; yy = null; if (sheet.classList.contains('peek') && dy < 12) setSnap('open'); }); }
  // パネルの中身を下に引っぱったら（いちばん上で）しまう
  let sy = null; sheet.addEventListener('touchstart', e => { sy = sheet.scrollTop <= 0 && !e.target.closest('input,.seg,.amodes,.vmodes') ? e.touches[0].clientY : null; }, { passive: true });
  sheet.addEventListener('touchend', e => { if (sy == null) return; const dy = e.changedTouches[0].clientY - sy; sy = null; if (dy > 90 && sheet.classList.contains('open') && (mode === 'vPlan' || mode === 'vResult')) setSnap('peek'); }, { passive: true }); }
map.on('dragstart', () => { if (curTab === 'plan' && !nav && !document.body.classList.contains('drawing') && (mode === 'vPlan' || mode === 'vResult')) setSnap('peek'); });
map.on('zoomstart', e => { if (e.originalEvent && curTab === 'plan' && !nav && (mode === 'vPlan' || mode === 'vResult')) setSnap('peek'); });
// 地図の著作権表示・現在地ボタンなどを、下のタブ・パネルに重ねない
// 十字は「見えている地図」の真ん中に置く。パネルを開け閉めしても、十字の下の場所は変えない
let crossYv = null, crossOn = false;
function updMapB() { requestAnimationFrame(() => { const tabs = $('#tabs'); let top = innerHeight;
  for (const el of [tabs, sheet]) { if (!el || getComputedStyle(el).display === 'none') continue; top = Math.min(top, el.getBoundingClientRect().top); }
  const mb = Math.max(0, innerHeight - top); document.documentElement.style.setProperty('--mapB', mb + 'px');
  const y = Math.round(Math.max(120, Math.min(innerHeight * 0.5, (innerHeight - mb) / 2 + 18)));
  const on = curTab === 'plan' && mode === 'vPlan' && S.areaMode === 'cross' && !nav && !document.body.classList.contains('drawing');
  if (on && ready) { const old = crossOn ? crossYv : innerHeight / 2; if (old != null && Math.abs(old - y) > 2 && !map.isMoving()) map.panBy([0, old - y], { duration: 0 }); }
  document.documentElement.style.setProperty('--crossY', y + 'px'); const changed = y !== crossYv; crossYv = y; crossOn = on; if (changed) updEst(); }); }
function crossLL() { const r = $('#map').getBoundingClientRect(); const q = map.unproject([innerWidth / 2 - r.left, (crossYv || innerHeight * 0.36) - r.top]); return [q.lat, q.lng]; }
function flyToCross(lat, lon, zoom) { setAM('cross'); setSnap('open'); requestAnimationFrame(() => requestAnimationFrame(() => { crossOn = true; map.flyTo({ center: [lon, lat], zoom, offset: [0, Math.round((crossYv || innerHeight * 0.36) - innerHeight / 2)] }); })); }
try { new ResizeObserver(updMapB).observe(sheet); } catch (e) {}
new MutationObserver(updMapB).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-tab', 'data-view'] });
document.body.dataset.am = S.areaMode; setAMUI(S.areaMode); drawArea(); updPeek();
setTab('map');
window.__bn = { setAM, setMode, setSnap, enterDraw, sheetVis, get mode() { return mode; }, drawArea, applyFogStyle, get S() { return S; }, setTab, goBack, get tab() { return curTab; }, roadAlign, edgeAlign, autoAlign, priorFix, onFix: (...a) => onFix(...a), get R() { return R; }, doPlan, startNav, stopNav, painted, map, IMP, snap, classifyCells, cellGeom, cellsInView, applyStatus, setCenter: (lat, lon, z) => map.jumpTo({ center: [lon, lat], zoom: z || 14 }) };

/* ---------- 走行データ（今の速度・最高・平均・距離・走行時間） ---------- */
function tripReset() { trip = { maxK: 0, movMs: 0, lastT: 0, ring: [] }; tripShow(); }
function tripTick(kmh, acc, now) {
  if (!nav) return;
  const dt = trip.lastT ? Math.min(5000, now - trip.lastT) : 0; trip.lastT = now;
  if (kmh >= 4 && (acc == null || acc <= 30)) trip.movMs += navKind === 'sim' ? dt * (S.sim || 1) : dt;   // 止まっている時間は数えない（信号待ち・休憩・GPSのふらつき）。試走は早回しの分を足す
  // 最高速：GPSの精度が良い時だけ、3回続いた速さの一番低い値で更新（1回だけの跳ねは無視）
  if ((acc == null || acc <= 25) && kmh < 180) { trip.ring = (trip.ring || []).concat(kmh).slice(-3); if (trip.ring.length === 3) { const c = Math.min(...trip.ring); if (c > trip.maxK) trip.maxK = c; } }
  else trip.ring = [];
  tripShow();
}
function tripAvg() { return trip.movMs > 20000 ? Math.round(rodeM / 1000 / (trip.movMs / 3600000)) : 0; }
const hm = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
function tripShow() { const e = $('#tMax'); if (!e) return; e.textContent = Math.round(trip.maxK); $('#tAvg').textContent = tripAvg(); $('#tDist').textContent = (rodeM / 1000).toFixed(1); $('#tTime').textContent = hm(trip.movMs); }
function showTrip(mins, wasSim) {
  const sim = navKind === 'sim';
  $('#trKm').textContent = (rodeM / 1000).toFixed(1); $('#trCells').textContent = todayPaint; $('#trCellsL').textContent = sim ? '通ったマス（試走は記録しない）' : '塗ったマス';
  $('#trMov').textContent = hm(trip.movMs); $('#trAll').textContent = hm((Date.now() - startedAt) * (sim ? (S.sim || 1) : 1));
  $('#trAvg').textContent = tripAvg(); $('#trMax').textContent = Math.round(trip.maxK);
  const log = store.get('log', []).filter(r => !r.sim), tot = log.reduce((a, r) => a + (r.km || 0), 0);
  $('#trNote').textContent = (wasSim ? '試走の記録。' : '') + `平均は止まっている時間を除いた速さ。これまでの合計 ${tot.toFixed(1)}km。`;
  $('#mTrip').classList.add('on');
}
$('#bTripOk').addEventListener('click', () => $('#mTrip').classList.remove('on'));

/* ---------- GPSが途切れた時の知らせ ---------- */
function gpsLost(on) { gpsLostOn = on; const b = $('#gpsBan'); if (b) b.hidden = !on; }
setInterval(() => {
  if (!nav || navKind === 'sim' || document.visibilityState !== 'visible') return;
  const gap = Date.now() - lastFixT;
  if (gap > 10000 && !gpsLostOn) gpsLost(true);
  if (gap > 25000 && !gpsSaid) { gpsSaid = true; speak('GPSの電波が弱くなっています'); }
}, 2000);

/* ---------- 記録を消されにくくする・エラーを記録する ---------- */
let persistAsked = false;
function askPersist() { if (persistAsked) return; persistAsked = true; try { navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => {}); } catch (e) {} }
function logErr(m) { try { const L = store.get('errlog', []); L.unshift({ t: Date.now(), m: String(m).slice(0, 200) }); store.set('errlog', L.slice(0, 30)); } catch (e) {} }
window.addEventListener('error', e => logErr((e.message || 'error') + ' @' + (e.lineno || '')));
window.addEventListener('unhandledrejection', e => logErr('promise: ' + ((e.reason && e.reason.message) || e.reason)));

/* ---------- オフライン：アプリ本体・地図・道路を端末に保存 ---------- */
if ('serviceWorker' in navigator && window.isSecureContext && !/[?&]nosw/.test(location.search)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => logErr('sw: ' + e.message)));
}
function netState() { document.body.classList.toggle('offline', navigator.onLine === false); }
window.addEventListener('online', netState); window.addEventListener('offline', netState); netState();
function lon2x(lo, z) { return Math.floor((lo + 180) / 360 * 2 ** z); }
function lat2y(la, z) { const r = la * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); }
function vecTemplates() {
  const out = []; try { const st = map.getStyle(); for (const id in st.sources) { const src = map.getSource(id); if (src && src.type === 'vector' && src.tiles && src.tiles.length) out.push({ t: src.tiles[0], max: Math.min(14, src.maxzoom || 14) }); } } catch (e) {}
  return out;
}
// 点の列（ルート）や四角（表示範囲）から、保存する地図タイルの一覧を作る
function tileList(pts, box) {
  const set = new Set(), T = vecTemplates(); if (!T.length) return [];
  for (const { t, max } of T) {
    for (let z = 6; z <= max; z++) {
      const pad = z >= max - 1 ? 1 : 0;
      const add = (x, y) => { for (let dx = -pad; dx <= pad; dx++) for (let dy = -pad; dy <= pad; dy++) set.add(t.replace('{z}', z).replace('{x}', x + dx).replace('{y}', y + dy)); };
      if (pts) { let last = null; for (const p of pts) { const x = lon2x(p[1], z), y = lat2y(p[0], z), k = x + ',' + y; if (k !== last) { add(x, y); last = k; } } }
      if (box) { const [s, w, n, e] = box; for (let x = lon2x(w, z); x <= lon2x(e, z); x++) for (let y = lat2y(n, z); y <= lat2y(s, z); y++) set.add(t.replace('{z}', z).replace('{x}', x).replace('{y}', y)); }
    }
  }
  return [...set];
}
let offBusy = false;
async function saveTiles(urls, label, quiet) {
  if (!window.caches) { if (!quiet) toast('この端末では地図を保存できない'); return 0; }
  if (offBusy) { if (!quiet) toast('いま保存中'); return 0; } offBusy = true;
  let done = 0, got = 0, fail = 0; const c = await caches.open('bn-tiles'), q = urls.slice();
  const one = async () => { while (q.length) { const u = q.shift();
    try { if (!(await c.match(u))) { const r = await fetch(u); if (r.ok) { await c.put(u, r); got++; } else fail++; } } catch (e) { fail++; }
    done++; if (!quiet && done % 25 === 0) toast(`${label}：地図を保存中 ${done}/${urls.length}`, 2500); } };
  try { await Promise.all(Array.from({ length: 6 }, one)); } finally { offBusy = false; }
  // 文字（ラテン文字の分。日本語は端末の文字で描くので不要）
  try { const st = map.getStyle(); if (st.glyphs) { const fonts = new Set(); for (const l of st.layers) { const f = l.layout && l.layout['text-font']; if (Array.isArray(f)) fonts.add(f.join(',')); }
    for (const f of fonts) for (const r of ['0-255', '256-511', '8192-8447', '12288-12543', '65280-65535']) { const u = st.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r); fetch(u).catch(() => {}); } } } catch (e) {}
  if (!quiet || fail) toast(fail ? `${label}：保存${urls.length - fail}/${urls.length}（${fail}枚は電波の良い所でもう一度）` : `${label}：地図を保存した（${urls.length}枚）`, 3500);
  return got;
}
function saveRouteTiles(quiet) { if (!R || !R.pts) { toast('先にルートを作って'); return; } const urls = tileList(R.pts.filter((p, i) => i % 3 === 0 || i === R.pts.length - 1), null); if (urls.length) saveTiles(urls, 'ルート周辺', quiet); }
$('#bOffRoute').addEventListener('click', () => saveRouteTiles(false));
$('#bSaveArea').addEventListener('click', async () => {
  const b = map.getBounds(), box = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
  const km = hav(box[0], box[1], box[2], box[3]) / 1000;
  if (km > 45) { toast('範囲が広すぎる。もう少し拡大して（対角45kmまで）', 3500); return; }
  const urls = tileList(null, box); toast(`地図 ${urls.length}枚と道路データを保存します`, 2500);
  await saveTiles(urls, '表示範囲', false);
  try { const m = (planArgs && planArgs.mode) || S.mode || 'moto'; const r = await call('prefetch', { boxes: [box], mode: m }); toast(`道路データも保存した（道 ${r.ways.toLocaleString()}本）`, 3500); }
  catch (e) { toast('道路データは保存できなかった：' + e.message, 5000); }
  offNoteUpd();
});
armBtn($('#bClearTiles'), 'もう一回押すと消す', async () => { try { await caches.delete('bn-tiles'); toast('保存した地図を消した'); offNoteUpd(); } catch (e) {} });
bindChk('#cAutoOff', 'autoOffline');
async function offNoteUpd() {
  let t = 'アプリ本体は一度開けば電波がなくても起動する。道路データは一度計算した区画を30日保存し、期限切れでも電波がない時は古いデータで計算する。';
  try { const c = await caches.open('bn-tiles'), n = (await c.keys()).length; t = `保存した地図 ${n.toLocaleString()}枚。` + t;
    if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); t += `（使用 ${(e.usage / 1e6).toFixed(0)}MB）`; } } catch (e) {}
  $('#offNote').textContent = t;
  const L = store.get('errlog', []); $('#errNote').textContent = L.length ? `動作の記録：直近のエラー ${L.length}件（最新：${new Date(L[0].t).toLocaleString('ja-JP')} ${L[0].m}）` : '';
}
document.getElementById('mSet') && new MutationObserver(() => { if ($('#mSet').classList.contains('on')) offNoteUpd(); }).observe($('#mSet'), { attributes: true, attributeFilter: ['class'] });

/* ---------- 閉じたページの入力欄から外す（iPhoneで連絡先の自動入力が出たままになっていた） ---------- */
for (const m of document.querySelectorAll('.modal, .tabpage')) new MutationObserver(() => { if (m.classList.contains('on')) return; const a = document.activeElement; if (a && m.contains(a) && a.blur) a.blur(); }).observe(m, { attributes: true, attributeFilter: ['class'] });
const APP_VER = '3.9.0';
{ const p = document.createElement('p'); p.className = 'note'; p.textContent = `バージョン ${APP_VER}`; const e = $('#errNote'); if (e) e.after(p); }

/* ---------- 雨の予報（Open-Meteo、位置は約1km単位に丸めて送る） ---------- */
const wxCache = new Map();
async function rainAt(la, lo) {
  const k = la.toFixed(2) + ',' + lo.toFixed(2), c = wxCache.get(k);
  if (c && Date.now() - c.t < 10 * 60000) return c.v;
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(2)}&longitude=${lo.toFixed(2)}&minutely_15=precipitation&forecast_minutely_15=12&hourly=precipitation_probability&forecast_hours=3&timezone=Asia%2FTokyo`;
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(u, { signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json();
    const pr = (j.minutely_15 && j.minutely_15.precipitation) || [], pp = (j.hourly && j.hourly.precipitation_probability) || [];
    let first = -1, mx = 0; pr.forEach((v, i) => { if (v >= 0.1 && first < 0) first = i; mx = Math.max(mx, v || 0); });
    const v = { now: (pr[0] || 0) >= 0.1, inMin: first < 0 ? null : first * 15, mm: mx * 4, prob: Math.max(0, ...pp.filter(x => x != null)) };
    wxCache.set(k, { t: Date.now(), v }); return v; }
  finally { clearTimeout(tm); }
}
function wxText(v) {
  if (!v) return '';
  if (v.now) return `☔ いま雨が降っている予報（1時間あたり最大${v.mm.toFixed(1)}mm）。滑りやすいので気をつけて`;
  if (v.inMin != null) return `☔ 約${v.inMin}分後から雨の予報（1時間あたり最大${v.mm.toFixed(1)}mm）`;
  return `☀ 3時間以内は雨の予報なし（降水確率 最大${v.prob}%）`;
}
let wxAt = 0;
async function wxPlan() {
  if (S.wx === false || !navigator.onLine) { $('#wxNote').hidden = true; return; }
  if (Date.now() - wxAt < 60000) return; wxAt = Date.now();
  const p = S.lastPos || (map && [map.getCenter().lat, map.getCenter().lng]); if (!p) return;
  try { const v = await rainAt(p[0], p[1]); const n = $('#wxNote'); n.textContent = wxText(v); n.classList.toggle('rain', v.now || v.inMin != null); n.hidden = false; }
  catch (e) { $('#wxNote').hidden = true; }
}
let wxNavAt = 0, wxSaid = '';
setInterval(async () => {
  if (!nav || navKind === 'sim' || S.wx === false || !navigator.onLine || !lastFix) return;
  if (Date.now() - wxNavAt < 15 * 60000) return; wxNavAt = Date.now();
  try { const v = await rainAt(lastFix[0], lastFix[1]); const b = $('#wxNav');
    const soon = v.now || (v.inMin != null && v.inMin <= 60);
    b.hidden = !soon; if (soon) { b.textContent = v.now ? '☔ 雨の予報：路面に注意' : `☔ 約${v.inMin}分後に雨の予報`;
      const key = v.now ? 'now' : 'soon'; if (wxSaid !== key) { wxSaid = key; speak(v.now ? '雨の予報です。路面に気をつけてください' : `約${v.inMin}分後に雨の予報です`); } } }
  catch (e) {}
}, 60000);
bindChk('#cWx', 'wx');
$('#cWx').addEventListener('change', () => { wxAt = 0; wxPlan(); });
/* ---------- バックアップのお知らせ（2週間ごと、記録がある時だけ） ---------- */
function bkCheck() {
  const last = store.get('lastExport', 0), snooze = store.get('bkSnooze', 0);
  const on = painted.size > 50 && Date.now() - last > 14 * 864e5 && Date.now() > snooze;
  $('#bkHint').classList.toggle('on', on);
}
$('#bBkSave').addEventListener('click', () => exportBackup());
$('#bBkLater').addEventListener('click', () => { store.set('bkSnooze', Date.now() + 7 * 864e5); $('#bkHint').classList.remove('on'); });
new MutationObserver(() => { if (document.body.dataset.view === 'vPlan') { wxPlan(); bkCheck(); } }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
setTimeout(() => { wxPlan(); bkCheck(); }, 2500);
}
