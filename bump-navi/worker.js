/* Bump開拓ナビ 計算ワーカー v3
   - 道路データ：Overpassからタイル単位で取得し端末に30日キャッシュ
   - ルート：曲がり方（右左折・Uターン）にコストを付けた「進行方向つき」最短路で、霧マスを巡回
   - 走り方プロファイル：徹底／バランス／ゆったり＋細かい設定（埋める割合・曲がり・Uターン・細い道） */
if (typeof h3 === 'undefined') importScripts('lib/h3-js.umd.js');
const RES = 10, SAMPLE = 15;
let R_PAINT = 52;  // 実測：走った道から中心まで50m以内のマスは98〜100%、50〜60mは90〜98%塗れる（大阪・川西のスクショ7枚で検証）
const DRIVE = new Set(['trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street']);
const MAJOR = 'trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link';
const ALL = MAJOR + '|unclassified|residential|living_street';
const ALLW = ALL + '|service|footway|path|cycleway|pedestrian|steps|track';   // 自転車・徒歩用（歩道や小道も取る）
const WALKWAYS = new Set(['service','footway','path','cycleway','pedestrian','steps','track']);
const NO = new Set(['no','private','agricultural','forestry','delivery','emergency','use_sidepath','discouraged']);
const YES = new Set(['yes','permissive','designated','destination','customers']);
let OPT = { avoidToll: true, mode: 'moto', deadEnd: 'avoid', keep: [], debug: false };
const CACHE_V = 'v6:';   // 道路キャッシュの版（右左折禁止・制限速度などを足したので取り直す）
const ENDPOINTS = ['https://overpass.private.coffee/api/interpreter','https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
const RAD = Math.PI/180;
function hav(a, b, c, d) { const p1 = a*RAD, p2 = c*RAD, dp = p2-p1, dl = (d-b)*RAD;
  const x = Math.sin(dp/2)**2 + Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2; return 12742017.6*Math.asin(Math.sqrt(x)); }
function bearing(a, b, c, d) { const y = Math.sin((d-b)*RAD)*Math.cos(c*RAD), x = Math.cos(a*RAD)*Math.sin(c*RAD)-Math.sin(a*RAD)*Math.cos(c*RAD)*Math.cos((d-b)*RAD);
  return (Math.atan2(y, x)/RAD + 360) % 360; }
const rel = (b, a) => ((b - a + 540) % 360) - 180;
const say = (msg, pct) => postMessage({ type: 'progress', msg, pct });
let G = null, ROUTE = null;
const centerCache = new Map();
function cellCenter(c) { let v = centerCache.get(c); if (!v) { v = h3.cellToLatLng(c); centerCache.set(c, v); } return v; }

/* ---------- 走り方プロファイル ---------- */
// left/right: 左折・右折の重み(m)、u: Uターン、dead: 行き止まりの折り返し、slight: 斜め、cls: 道の種類ごとの倍率[幹線,3桁,その他,生活道路,狭い道]、cover: 埋める割合
const STYLES = {
  thorough: { left: 8, right: 15, u: 40, dead: 25, slight: 2, cls: [1, 1, 1, 1, 1.05], cover: 1, bonus: 0.92 },
  balance:  { left: 22, right: 40, u: 120, dead: 60, slight: 4, cls: [1, 1, 1.02, 1.05, 1.2], cover: 0.96, bonus: 0.92 },
  relaxed:  { left: 55, right: 100, u: 400, dead: 250, slight: 8, cls: [1, 1, 1.05, 1.15, 1.5], cover: 0.85, bonus: 0.95 },
};
function makeProfile(p) {
  const base = Object.assign({}, STYLES[p.style] || STYLES.balance);
  if (p.cover != null) base.cover = Math.max(0.5, Math.min(1, p.cover));
  if (p.turnLevel != null) { const k = [0.4, 1, 2.2, 4][p.turnLevel] || 1; base.left = 22 * k; base.right = 40 * k; base.slight = 4 * k; }
  if (p.uturn === 'avoid') { base.u = Math.max(base.u, 600); base.dead = Math.max(base.dead, 400); }
  if (p.uturn === 'never') { base.u = 5000; base.dead = 3000; }
  if (p.uturn === 'ok') { base.u = Math.min(base.u, 40); base.dead = Math.min(base.dead, 25); }
  if (p.narrow === 'avoid') base.cls = [1, 1, 1.05, 1.2, 1.8];
  return base;
}

/* ---------- 道路データ（タイル単位で取得・端末にキャッシュ） ---------- */
function bboxAround(lat, lon, m) { const dl = m/111320, dn = m/(111320*Math.cos(lat*RAD)); return [lat-dl, lon-dn, lat+dl, lon+dn]; }
const bb = b => b.map(v => v.toFixed(5)).join(',');
const TA = [0.02, 0.025], TM = [0.1, 0.125];           // 全道路タイル（約2.2km）／幹線タイル（約11km）
function tilesFor(box, kind) { const [dy, dx] = kind === 'm' ? TM : TA, out = [];
  for (let i = Math.floor(box[0]/dy); i <= Math.floor(box[2]/dy); i++) for (let j = Math.floor(box[1]/dx); j <= Math.floor(box[3]/dx); j++) out.push(kind + ':' + i + ':' + j);
  return out; }
function tileBox(k) { const [kind, i, j] = k.split(':'); const [dy, dx] = kind === 'm' ? TM : TA; return [+i*dy, +j*dx, (+i+1)*dy, (+j+1)*dx]; }
let dbp = null;
// 道路データの保存先（アプリ本体の保存先'bumpnav'とは別にする：同じ名前だと片方の保存が効かなくなっていた）
function db() { if (!dbp) dbp = new Promise((res) => { try { const r = indexedDB.open('bumpnav-roads', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('tiles', { keyPath: 'k' }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } });
  return dbp; }
async function idbGet(k) { const d = await db(); if (!d) return null; return new Promise(res => { try { const q = d.transaction('tiles').objectStore('tiles').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); }
async function idbPut(v) { const d = await db(); if (!d) return; return new Promise(res => { try { const t = d.transaction('tiles', 'readwrite'); t.objectStore('tiles').put(v); t.oncomplete = () => res(); t.onerror = () => res(); } catch (e) { res(); } }); }
const MAXAGE = 30*24*3600*1000;
let FETCH_NOTE = '';
// 道路データのサーバーに聞く：2台に同時に聞いて、早く正しく返ってきた方を使う（遅い・壊れているサーバーを待たない）
async function overpass(q, endpoints, rot = 0) {
  const base = (endpoints && endpoints.length ? endpoints : ENDPOINTS).slice(), list = base.slice(rot % base.length).concat(base.slice(0, rot % base.length));
  const ctls = new Set(), errs = [];
  const one = async url => {
    const host = new URL(url).host;
    for (let a = 0; a < 3; a++) {
      const ctl = new AbortController(); ctls.add(ctl); const tm = setTimeout(() => ctl.abort(), 60000); const t0 = Date.now();
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        const txt = await r.text();
        if (r.ok && txt[0] === '{') { const d = JSON.parse(txt); if (d.elements && !(d.remark && /runtime error/i.test(d.remark) && !d.elements.length)) return d.elements; errs.push(host + ' ' + (d.remark || '中身なし').slice(0, 40)); }
        else errs.push(host + ' ' + r.status + (/runtime error|too busy|rate_limited/i.test(txt) ? '（混雑・故障）' : ''));
        // すぐ失敗した時（故障中の窓口に当たった・混雑）は少し待ってやり直す。429（聞きすぎ）は長めに待つ
        if (Date.now() - t0 > 20000) break;
        const ra = +(r.headers.get('Retry-After') || 0);
        await new Promise(res => setTimeout(res, r.status === 429 ? Math.min(8000, Math.max(2500, ra * 1000)) * (a + 1) : 700 * (a + 1)));
      } catch (e) { if (e.name === 'AbortError' && done) throw e; errs.push(host + (e.name === 'AbortError' ? ' 時間切れ' : ' 接続失敗')); if (Date.now() - t0 > 20000) break; await new Promise(res => setTimeout(res, 500)); }
      finally { clearTimeout(tm); ctls.delete(ctl); }
    }
    throw new Error(host);
  };
  let done = false;
  return new Promise((resolve, reject) => {
    let next = 0, active = 0; const timers = [];
    const finish = (ok, v) => { if (done) return; done = true; timers.forEach(clearTimeout); for (const c of ctls) try { c.abort(); } catch (e) {} ok ? resolve(v) : reject(v); };
    const launch = () => { if (done) return; if (next >= list.length) { if (!active) finish(false, new Error('道路データのサーバーが全部つながらなかった（' + errs.slice(-6).join(' / ') + '）。電波の良い所で、少し時間をおいてもう一回押して')); return; }
      const url = list[next++]; active++;
      one(url).then(v => finish(true, v), () => { active--; launch(); }); };
    launch();                                              // まず1台
    timers.push(setTimeout(launch, 5000), setTimeout(launch, 13000));   // 遅ければ他の台にも同時に聞く
  });
}
async function fetchRoads(areaBoxes, corridorBox, endpoints) {
  const AK = OPT.mode === 'bike' || OPT.mode === 'walk' ? 'w' : 'a';
  const need = new Set(); for (const b of areaBoxes) for (const k of tilesFor(b, AK)) need.add(k);
  if (corridorBox) for (const k of tilesFor(corridorBox, 'm')) need.add(k);
  const have = new Map(), haveR = new Map(), haveB = new Map(), miss = [];
  const stale = new Map();
  for (const k of need) { const v = await idbGet(CACHE_V + k); if (v && Date.now() - v.t < MAXAGE) { have.set(k, v.w); haveR.set(k, v.r || []); haveB.set(k, v.b || []); } else { miss.push(k); if (v) stale.set(k, v); } }
  // 足りない区画を、近いものどうしでまとめて1回の問い合わせにする（四角1つで聞くとサーバーが速い）
  const chunks = [];
  for (const kind of ['a', 'w', 'm']) {
    const ks = miss.filter(k => k[0] === kind).map(k => { const [, i, j] = k.split(':'); return { k, i: +i, j: +j }; }).sort((a, b) => a.i - b.i || a.j - b.j);
    const MAXN = kind === 'm' ? 6 : 12;
    while (ks.length) { const seed = ks.shift(), grp = [seed];
      ks.sort((a, b) => Math.hypot(a.i - seed.i, a.j - seed.j) - Math.hypot(b.i - seed.i, b.j - seed.j));
      while (ks.length && grp.length < MAXN) { const c = ks[0], all = grp.concat([c]);
        const w = Math.max(...all.map(x => x.j)) - Math.min(...all.map(x => x.j)) + 1, h = Math.max(...all.map(x => x.i)) - Math.min(...all.map(x => x.i)) + 1;
        if (all.length / (w * h) < 0.5 || w * h > MAXN * 1.6) break; grp.push(ks.shift()); }
      chunks.push(grp.map(x => x.k)); } }
  let doneN = 0; const total = miss.length;
  if (total) say(`道路データを取得中（0/${total}区画・保存済み${have.size}区画）`, 5);
  const runChunk = async (part, rot) => {
    const kind = part[0][0], boxes = part.map(tileBox);
    const U = [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
    const area = b => (b[2] - b[0]) * (b[3] - b[1]), fill = boxes.reduce((a, b) => a + area(b), 0) / area(U);
    const qb = fill >= 0.5 ? [U] : boxes, HW = kind === 'a' ? ALL : kind === 'w' ? ALLW : MAJOR;
    const qs = qb.map(b => `way["highway"~"^(${HW})$"](${bb(b)});`).join('');
    const bq = kind === 'm' ? '' : qb.map(b => `node["barrier"](${bb(b)});`).join('');
    const rq = qb.map(b => `relation["type"="restriction"](${bb(b)});`).join('');
    const els = await overpass(`[out:json][timeout:90];(${qs});out body geom qt;(${rq});out body qt;` + (bq ? `(${bq});out body qt;` : ''), endpoints, rot);
    const perB = new Map(part.map(k => [k, []]));
    for (const nd of els) { if (nd.type !== 'node' || !nd.tags || !nd.tags.barrier) continue; const t = {}; for (const k of ['barrier','access','motor_vehicle','motorcycle','motorcar','vehicle','bicycle','foot']) if (nd.tags[k] != null) t[k] = nd.tags[k];
      for (const k of part) { if (k[0] === 'm') continue; const b = tileBox(k); if (nd.lat >= b[0] && nd.lat <= b[2] && nd.lon >= b[1] && nd.lon <= b[3]) perB.get(k).push([nd.id, t]); } }
    const perR = new Map(part.map(k => [k, []]));
    for (const r of els) { if (r.type !== 'relation' || !r.members) continue; const t = r.tags || {};
      const rr = parseRestr(r); if (!rr) continue;
      for (const k of part) perR.get(k).push(rr); }
    const per = new Map(part.map(k => [k, []]));
    for (const w of els) { if (w.type !== 'way' || !w.geometry) continue;
      let s = 90, n = -90, we = 180, e = -180; for (const p of w.geometry) { if (!p) continue; s = Math.min(s, p.lat); n = Math.max(n, p.lat); we = Math.min(we, p.lon); e = Math.max(e, p.lon); }
      const major = new RegExp('^(' + MAJOR + ')$').test((w.tags || {}).highway || '');
      const t = {}; for (const k of ['highway','oneway','junction','access','motor_vehicle','motorcycle','motorcar','vehicle','bicycle','foot','motorroad','area','name','ref','oneway:motorcycle','oneway:bicycle','maxspeed','toll','access:conditional','vehicle:conditional','motor_vehicle:conditional','motorcycle:conditional','motorcar:conditional','bicycle:conditional','foot:conditional','ford','service']) if (w.tags && w.tags[k] != null) t[k] = w.tags[k];
      const cw = { id: w.id, n: w.nodes, g: w.geometry.flatMap(p => p ? [+p.lat.toFixed(7), +p.lon.toFixed(7)] : [NaN, NaN]), t };
      const walky = WALKWAYS.has((w.tags || {}).highway);
      for (const k of part) { if (k[0] === 'm' && !major) continue; if (k[0] === 'a' && walky) continue; const b = tileBox(k); if (n < b[0] || s > b[2] || e < b[1] || we > b[3]) continue; per.get(k).push(cw); } }
    for (const [k, w] of per) { have.set(k, w); await idbPut({ k: CACHE_V + k, t: Date.now(), w, r: perR.get(k), b: perB.get(k) }); haveR.set(k, perR.get(k)); haveB.set(k, perB.get(k)); }
    doneN += part.length; say(`道路データを取得中（${doneN}/${total}区画）`, 5 + Math.round(15 * doneN / Math.max(1, total)));
  };
  // 2つずつ同時に取りに行く
  const queue = chunks.slice(); const workers = []; let rot = 0;
  const failed = [];
  const useStale = part => { let ok = true; for (const k of part) { const v = stale.get(k); if (v) { have.set(k, v.w); haveR.set(k, v.r || []); haveB.set(k, v.b || []); } else ok = false; } return ok; };
  const tryChunk = async part => { const r0 = rot++;
    try { await runChunk(part, r0); return; } catch (e) {}
    // 電波がない・サーバーが落ちている：前に保存した古い道路データで代わりにする
    if (useStale(part)) { FETCH_NOTE = '電波が弱いので、前に保存した道路データで計算した'; doneN += part.length; return; }
    say('道路データのサーバーが混んでいるので、少し待ってもう一回聞いています', 8); await new Promise(res => setTimeout(res, 3500));
    try { await runChunk(part, r0 + 1); } catch (e) { failed.push(...part); doneN += part.length; } };
  for (let w = 0; w < Math.min(2, queue.length); w++) workers.push((async () => { while (queue.length) await tryChunk(queue.shift()); })());
  await Promise.all(workers);
  if (failed.length) {
    // 一部だけ取れなかった時は、取れた分で続ける（全部止まるよりまし）。大半が取れない時は理由を伝えて止める
    if (failed.length > Math.max(2, need.size * 0.2)) throw new Error(`道路データのサーバーにつながらない（電波が弱い・サーバー混雑）。${need.size - failed.length}/${need.size}区画しか取れなかった。少し待ってもう一度`);
    FETCH_NOTE = `道路データが一部（${failed.length}/${need.size}区画）取れなかったので、その辺りは道が少なめで計算した`;
  }

  const els = [];
  for (const w of have.values()) for (const cw of w) els.push({ type: 'way', id: cw.id, nodes: cw.n, tags: cw.t, geometry: Array.from({ length: cw.g.length / 2 }, (_, i) => isNaN(cw.g[2*i]) ? null : { lat: cw.g[2*i], lon: cw.g[2*i+1] }) });
  const bs = new Set(); for (const b of haveB.values()) for (const [id, t] of (b || [])) { if (bs.has(id)) continue; bs.add(id); els.push({ type: 'barrier', id, t }); }
  const rs = new Set(); for (const r of haveR.values()) for (const x of (r || [])) { const key = x.join(','); if (rs.has(key)) continue; rs.add(key); els.push({ type: 'restr', r: x }); }
  return els;
}


/* ---------- グラフ ---------- */
// 乗り物ごとに通れる道を決める
//  moto＝バイク125cc（原付二種）：高速・自動車専用道路は×　car＝車・バイク126cc以上：自動車専用道路も○（高速本線は使わない）
//  bike＝自転車：自動車専用道路・高速は×、自転車道・自転車OKの歩道は○　walk＝徒歩：歩道・階段・小道も○、一方通行は関係なし
const MKEYS = { moto: ['motorcycle', 'motor_vehicle', 'vehicle', 'access'], car: ['motorcar', 'motor_vehicle', 'vehicle', 'access'], bike: ['bicycle', 'vehicle', 'access'], walk: ['foot', 'access'] };
function drivable(t, mode = OPT.mode) {
  const hw = t.highway; if (!hw) return false;
  if (t.area === 'yes' || t.ford === 'yes') return false;
  if (t.oneway === 'reversible' || t.oneway === 'alternating') return mode === 'walk';
  if (mode === 'moto' || mode === 'car') {
    if (!DRIVE.has(hw)) return false;
    if (t.motorroad === 'yes' && mode === 'moto') return false;
    if (OPT.avoidToll && t.toll === 'yes') return false;
  } else if (mode === 'bike') {
    if (t.motorroad === 'yes') return false;
    if (!DRIVE.has(hw) && !['cycleway', 'path', 'footway', 'pedestrian', 'service', 'track'].includes(hw)) return false;
    if (['path', 'footway', 'pedestrian', 'track'].includes(hw) && !YES.has(t.bicycle)) return false;
    if (hw === 'service' && /parking_aisle|drive-through/.test(t.service || '')) return false;
  } else {
    if (t.motorroad === 'yes') return false;
    if (!DRIVE.has(hw) && !WALKWAYS.has(hw)) return false;
  }
  for (const k of MKEYS[mode]) { const v = t[k]; if (v == null) continue; if (NO.has(v)) return false; if (YES.has(v)) break; }
  for (const k of MKEYS[mode]) if (/^\s*no\b/.test(t[k + ':conditional'] || '')) return false;
  return true;
}
// 車止め・ゲートなどで通れない点
const BLOCK_MOTOR = new Set(['bollard', 'block', 'chain', 'jersey_barrier', 'log', 'kissing_gate', 'stile', 'turnstile', 'full-height_turnstile', 'cycle_barrier', 'motorcycle_barrier', 'sump_buster', 'bus_trap', 'debris', 'barrier_board', 'planter', 'rope', 'spikes', 'gate', 'lift_gate', 'swing_gate', 'sliding_gate', 'wedge']);
const BLOCK_BIKE = new Set(['stile', 'turnstile', 'full-height_turnstile', 'kissing_gate', 'log', 'debris', 'barrier_board', 'jersey_barrier']);
function blocks(t, mode = OPT.mode) {
  for (const k of MKEYS[mode]) { const v = t[k]; if (v == null) continue; if (NO.has(v)) return true; if (YES.has(v)) return false; }
  if (mode === 'walk') return false;
  return (mode === 'bike' ? BLOCK_BIKE : BLOCK_MOTOR).has(t.barrier);
}
// 乗り物ごとの実際に出る平均の速さ（信号・混雑込み）
function modeKmh(mode, base) { return mode === 'walk' ? 4.5 : mode === 'bike' ? Math.min(16, base * 0.55 + 3) : mode === 'car' ? base * 0.76 : base * 0.82; }
const TURN_SEC = { moto: [12, 7, 2, 20], car: [15, 8, 3, 28], bike: [10, 4, 2, 8], walk: [3, 2, 1, 4] };  // 右折・左折・交差点通過・Uターン
const DEFSPD = { footway: 4, path: 8, steps: 2, pedestrian: 6, track: 10, cycleway: 15, service: 15, trunk: 50, trunk_link: 40, primary: 50, primary_link: 40, secondary: 40, secondary_link: 35, tertiary: 40, tertiary_link: 30, unclassified: 30, residential: 25, living_street: 15 };
// 道の種類ごとの基準の速さ（km/h）
function speedOf(t) { const m = parseInt(t.maxspeed, 10); return { lim: m > 0 && m < 130 ? m : 0, kmh: Math.min(m > 0 ? m : 60, DEFSPD[t.highway] || 30) }; }
function dirOf(t, mode = OPT.mode) {
  if (mode === 'walk') return 0;
  if (mode === 'moto' && t['oneway:motorcycle'] === 'no') return 0;
  if (mode === 'bike' && t['oneway:bicycle'] === 'no') return 0;
  const o = t.oneway;
  if (o === 'yes' || o === 'true' || o === '1') return 1;
  if (o === '-1') return -1;
  if ((t.junction === 'roundabout' || t.junction === 'circular') && o !== 'no') return 1;
  return 0;
}

const CLS = { trunk: 0, trunk_link: 0, primary: 0, primary_link: 0, secondary: 0, secondary_link: 0, tertiary: 1, tertiary_link: 1, unclassified: 2, residential: 3, living_street: 4 };
function buildGraph(elements) {
  const coord = new Map(), nbr = new Map(), seg = new Map(), names = new Map(), cls = new Map(), seen = new Set(), segWay = new Map(), segSpd = new Map(), restr = [];
  const addN = (a, b) => { let s = nbr.get(a); if (!s) nbr.set(a, s = new Set()); s.add(b); };
  const blocked = new Set(); for (const w of elements) if ((w.type === 'barrier' && blocks(w.t)) || (w.type === 'node' && w.tags && w.tags.barrier && blocks(w.tags))) blocked.add(w.id);
  let nBlockedSeg = 0;
  for (const w of elements) {
    if (w.type === 'restr') { if (!OPT.noRestr && (w.r[4] == null ? OPT.mode !== 'walk' : w.r[4] & MODE_BIT[OPT.mode])) restr.push(w.r); continue; }
    if (w.type !== 'way' || !w.geometry || seen.has(w.id)) continue; seen.add(w.id);
    const t = w.tags || {}; if (!drivable(t)) continue;
    const d = dirOf(t), nm = t.name || t.ref || '', c = CLS[t.highway] ?? 3, sp = speedOf(t), dst = /destination/.test((t.access || '') + (t.motor_vehicle || '') + (t.vehicle || ''));
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const a = w.nodes[i], b = w.nodes[i+1]; if (a === b || !w.geometry[i] || !w.geometry[i+1]) continue;
      if (blocked.has(a) || blocked.has(b)) { nBlockedSeg++; continue; }
      coord.set(a, [w.geometry[i].lat, w.geometry[i].lon]); coord.set(b, [w.geometry[i+1].lat, w.geometry[i+1].lon]);
      addN(a, b); addN(b, a);
      if (d >= 0) seg.set(a + '>' + b, 1);
      if (d <= 0) seg.set(b + '>' + a, 1);
      names.set(a + '>' + b, nm); names.set(b + '>' + a, nm); cls.set(a + '>' + b, dst ? 4 : c); cls.set(b + '>' + a, dst ? 4 : c);
      segWay.set(a + '>' + b, w.id); segWay.set(b + '>' + a, w.id); segSpd.set(a + '>' + b, sp); segSpd.set(b + '>' + a, sp);
    }
  }
  // 短い行き止まり（300m以下）は使わない：出入りするだけのUターンや私有地の奥を避ける
  let nPruned = 0;
  if (OPT.deadEnd === 'avoid') {
    const keep = n => { const c = coord.get(n); return OPT.keep.some(k => hav(k[0], k[1], c[0], c[1]) < 120); };
    for (let pass = 0; pass < 3; pass++) {
      const leaves = []; for (const [n, st] of nbr) if (st.size === 1) leaves.push(n);
      for (const lf of leaves) { if (!nbr.has(lf) || nbr.get(lf).size !== 1) continue;
        const chain = [lf]; let prev = lf, cur = [...nbr.get(lf)][0], L = 0, ok = true;
        while (true) { const a = coord.get(prev), b = coord.get(cur); L += hav(a[0], a[1], b[0], b[1]); if (L > 300) { ok = false; break; }
          const st = nbr.get(cur); if (!st || st.size !== 2) break; chain.push(cur); let nx = null; for (const x of st) if (x !== prev) nx = x; if (nx === null || nx === lf) { ok = false; break; } prev = cur; cur = nx; }
        if (!ok || chain.some(keep)) continue;
        for (const n of chain) { for (const x of nbr.get(n) || []) { const st = nbr.get(x); if (st) st.delete(n); seg.delete(n + '>' + x); seg.delete(x + '>' + n); } nbr.delete(n); nPruned++; } }
    }
    for (const [n, st] of nbr) if (!st.size) nbr.delete(n);
  }
  const inter = new Set(); for (const [n, s] of nbr) if (s.size !== 2) inter.add(n);
  for (const r of restr) if (nbr.has(r[1])) inter.add(r[1]);  // 規制のある交差点で道を区切る
  const chains = [], done = new Set();
  for (const u of inter) for (const nb of nbr.get(u)) {
    if (done.has(u + '>' + nb)) continue;
    const ch = [u, nb]; let prev = u, cur = nb;
    while (!inter.has(cur)) { let nx = null; for (const x of nbr.get(cur)) if (x !== prev) { nx = x; break; }
      if (nx === null) break; prev = cur; cur = nx; ch.push(cur); if (cur === u) break; }
    done.add(u + '>' + nb); done.add(ch[ch.length-1] + '>' + ch[ch.length-2]);
    chains.push(ch);
  }
  const idx = new Map(), lat = [], lon = [];
  const nid = o => { let i = idx.get(o); if (i === undefined) { i = lat.length; idx.set(o, i); const c = coord.get(o); lat.push(c[0]); lon.push(c[1]); } return i; };
  const E = { u: [], v: [], len: [], g0: [], gn: [], name: [], chain: [], cls: [], w0: [], w1: [], sec: [], lim: [], kmh: [], nodes: [] }, gl = [];
  chains.forEach((ch, ci) => {
    let L = 0; for (let i = 0; i + 1 < ch.length; i++) { const a = coord.get(ch[i]), b = coord.get(ch[i+1]); L += hav(a[0], a[1], b[0], b[1]); }
    let fwd = true, bwd = true;
    for (let i = 0; i + 1 < ch.length; i++) { if (!seg.has(ch[i] + '>' + ch[i+1])) fwd = false; if (!seg.has(ch[i+1] + '>' + ch[i])) bwd = false; }
    const nm = names.get(ch[0] + '>' + ch[1]) || '', c = cls.get(ch[0] + '>' + ch[1]) ?? 3;
    const put = (arr) => { E.u.push(nid(arr[0])); E.v.push(nid(arr[arr.length-1])); E.len.push(Math.max(L, 0.5)); E.g0.push(gl.length/2); E.gn.push(arr.length);
      for (const o of arr) { const cc = coord.get(o); gl.push(cc[0], cc[1]); } E.name.push(nm); E.chain.push(ci); E.cls.push(c);
      E.w0.push(segWay.get(arr[0] + '>' + arr[1]) || 0); E.w1.push(segWay.get(arr[arr.length-2] + '>' + arr[arr.length-1]) || 0);
      let sec = 0, lim = 0, len = 0, kk = 0; for (let i = 0; i + 1 < arr.length; i++) { const a = coord.get(arr[i]), b = coord.get(arr[i+1]), sp = segSpd.get(arr[i] + '>' + arr[i+1]) || { kmh: 30, lim: 0 };
        const dd = hav(a[0], a[1], b[0], b[1]); sec += dd / (modeKmh(OPT.mode, sp.kmh) / 3.6); len += dd; kk += dd * sp.kmh; if (!lim) lim = sp.lim; } E.sec.push(sec); E.lim.push(lim); E.kmh.push(len ? kk / len : 30); if (OPT.debug) E.nodes.push(arr.slice()); };
    if (fwd) put(ch); if (bwd) put(ch.slice().reverse());
  });
  const g = { n: lat.length, lat: Float64Array.from(lat), lon: Float64Array.from(lon), m: E.u.length,
    eu: Int32Array.from(E.u), ev: Int32Array.from(E.v), elen: Float64Array.from(E.len), g0: Int32Array.from(E.g0), gn: Int32Array.from(E.gn),
    geo: Float64Array.from(gl), ename: E.name, echain: Int32Array.from(E.chain), ecls: Uint8Array.from(E.cls),
    ew0: Float64Array.from(E.w0), ew1: Float64Array.from(E.w1), esec: Float32Array.from(E.sec), elim: Uint8Array.from(E.lim), ekmh: Float32Array.from(E.kmh) };
  g.osm = new Float64Array(g.n); for (const [o, i] of idx) g.osm[i] = +o; if (OPT.debug) g.enodes = E.nodes;
  // 右左折禁止・指定方向のみ（from道 → via交差点 → to道）
  g.rno = new Map(); g.ronly = new Map();
  for (const [f, v, t, only] of restr) { const k = f + '|' + v; const M = only ? g.ronly : g.rno; let s = M.get(k); if (!s) M.set(k, s = new Set()); s.add(t); }
  g.nRestr = restr.length; g.nBlocked = nBlockedSeg; g.nPruned = nPruned;
  keepSCC(g);
  // 道の向き（入口・出口）と、逆向きの相方
  g.sB = new Float32Array(g.m); g.eB = new Float32Array(g.m); g.twin = new Int32Array(g.m).fill(-1);
  const byChain = new Map();
  for (let e = 0; e < g.m; e++) { g.sB[e] = endBearing(g, e, true); g.eB[e] = endBearing(g, e, false);
    const k = g.echain[e]; const o = byChain.get(k); if (o === undefined) byChain.set(k, e); else { g.twin[e] = o; g.twin[o] = e; } }
  g.odeg = new Int32Array(g.n); for (let v = 0; v < g.n; v++) g.odeg[v] = g.out.start[v+1] - g.out.start[v];
  g.D = new Float64Array(g.m); g.S = new Int32Array(g.m); g.P = new Int32Array(g.m); g.run = 0;
  return g;
}
function endBearing(g, e, atStart, span = 20) {
  const o = g.g0[e], n = g.gn[e];
  if (atStart) { const a = [g.geo[2*o], g.geo[2*o+1]]; let i = 1; while (i < n - 1 && hav(a[0], a[1], g.geo[2*(o+i)], g.geo[2*(o+i)+1]) < span) i++;
    return bearing(a[0], a[1], g.geo[2*(o+i)], g.geo[2*(o+i)+1]); }
  const b = [g.geo[2*(o+n-1)], g.geo[2*(o+n-1)+1]]; let i = n - 2; while (i > 0 && hav(g.geo[2*(o+i)], g.geo[2*(o+i)+1], b[0], b[1]) < span) i--;
  return bearing(g.geo[2*(o+i)], g.geo[2*(o+i)+1], b[0], b[1]);
}
function csr(n, from, m, mask) {
  const start = new Int32Array(n + 1); for (let e = 0; e < m; e++) if (!mask || mask[e]) start[from[e] + 1]++;
  for (let i = 0; i < n; i++) start[i+1] += start[i];
  const list = new Int32Array(start[n]), pos = start.slice(0, n);
  for (let e = 0; e < m; e++) if (!mask || mask[e]) list[pos[from[e]]++] = e;
  return { start, list };
}
function keepSCC(g) { // Kosaraju (iterative)
  const out = csr(g.n, g.eu, g.m), inn = csr(g.n, g.ev, g.m);
  const vis = new Uint8Array(g.n), order = [];
  for (let s = 0; s < g.n; s++) { if (vis[s]) continue; const st = [[s, out.start[s]]]; vis[s] = 1;
    while (st.length) { const top = st[st.length-1]; const [v, k] = top;
      if (k < out.start[v+1]) { top[1]++; const w = g.ev[out.list[k]]; if (!vis[w]) { vis[w] = 1; st.push([w, out.start[w]]); } }
      else { order.push(v); st.pop(); } } }
  const comp = new Int32Array(g.n).fill(-1); let nc = 0;
  for (let i = order.length - 1; i >= 0; i--) { const s = order[i]; if (comp[s] >= 0) continue; const st = [s]; comp[s] = nc;
    while (st.length) { const v = st.pop(); for (let k = inn.start[v]; k < inn.start[v+1]; k++) { const w = g.eu[inn.list[k]]; if (comp[w] < 0) { comp[w] = nc; st.push(w); } } } nc++; }
  const size = new Int32Array(nc); for (let i = 0; i < g.n; i++) size[comp[i]]++;
  let big = 0; for (let c = 1; c < nc; c++) if (size[c] > size[big]) big = c;
  const mask = new Uint8Array(g.m); for (let e = 0; e < g.m; e++) mask[e] = comp[g.eu[e]] === big && comp[g.ev[e]] === big ? 1 : 0;
  g.alive = mask; g.inBig = Uint8Array.from(comp, c => c === big ? 1 : 0);
  g.out = csr(g.n, g.eu, g.m, mask);
  g.dist = new Float64Array(g.n); g.stamp = new Int32Array(g.n); g.pred = new Int32Array(g.n); g.run = 0;
  return g;
}

/* ---------- 進行方向つき最短路（状態＝通り終えた道） ---------- */
class Heap { constructor() { this.k = []; this.v = []; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v, top = v[0], last = k.length - 1, lk = k[last], lv = v[last]; k.pop(); v.pop();
    if (last > 0) { let i = 0; for (;;) { let c = 2*i + 1; if (c >= last) break; if (c + 1 < last && k[c+1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; }
    return top; }
  get size() { return this.k.length; } topKey() { return this.k[0]; } }
let PROF = makeProfile({}), WMUL = null;
function banned(g, e, f) {
  if (!g.rno || (!g.rno.size && !g.ronly.size)) return false;
  const k = g.ew1[e] + '|' + g.osm[g.ev[e]];
  const no = g.rno.get(k); if (no && no.has(g.ew0[f])) return true;
  const only = g.ronly.get(k); if (only && !only.has(g.ew0[f])) return true;
  return false;
}
function turnCost(g, e, f) {
  if (banned(g, e, f)) return Infinity;
  if (g.twin[e] === f) return g.odeg[g.ev[e]] <= 1 ? PROF.dead : PROF.u * (g.ecls[e] === 0 ? 3 : 1);  // 幹線でのUターンは特に避ける
  const t = Math.abs(rel(g.sB[f], g.eB[e])), right = rel(g.sB[f], g.eB[e]) > 0;
  if (t < 28) return 0; if (t < 55) return PROF.slight;
  const base = right ? PROF.right : PROF.left; return t > 140 ? base * 1.6 : base;
}
const wOf = (g, f) => g.elen[f] * (WMUL ? WMUL[f] : 1);
function prepTrans(g) { // 道eを通り終えた後 → 次の道f への（曲がり＋fの長さ）コストを前計算
  const st = new Int32Array(g.m + 1); for (let e = 0; e < g.m; e++) st[e+1] = st[e] + (g.out.start[g.ev[e]+1] - g.out.start[g.ev[e]]);
  const to = new Int32Array(st[g.m]), w = new Float32Array(st[g.m]);
  for (let e = 0; e < g.m; e++) { const v = g.ev[e]; let k = st[e]; for (let q = g.out.start[v]; q < g.out.start[v+1]; q++, k++) { const f = g.out.list[q]; to[k] = f; w[k] = turnCost(g, e, f) + wOf(g, f); } }
  g.tst = st; g.tto = to; g.tw = w;
}
// src: {node} または {edge}。stop(e, d) が true で打ち切り
function dij(g, src, stop) {
  const run = ++g.run, D = g.D, S = g.S, P = g.P, H = new Heap();
  if (src.edge != null && src.edge >= 0) { D[src.edge] = 0; S[src.edge] = run; P[src.edge] = -1; H.push(0, src.edge); }
  else { const v = src.node; for (let q = g.out.start[v]; q < g.out.start[v+1]; q++) { const f = g.out.list[q], c = wOf(g, f); if (S[f] !== run || c < D[f]) { S[f] = run; D[f] = c; P[f] = -1; H.push(c, f); } } }
  while (H.size) {
    const d = H.topKey(), e = H.pop(); if (d > D[e]) continue;
    if (stop && stop(e, d)) break;
    if (g.tst) { for (let k = g.tst[e], ke = g.tst[e+1]; k < ke; k++) { const f = g.tto[k], nd = d + g.tw[k];
        if (S[f] !== run || nd < D[f]) { S[f] = run; D[f] = nd; P[f] = e; H.push(nd, f); } } }
    else { const v = g.ev[e];
      for (let q = g.out.start[v]; q < g.out.start[v+1]; q++) { const f = g.out.list[q], nd = d + turnCost(g, e, f) + wOf(g, f);
        if (S[f] !== run || nd < D[f]) { S[f] = run; D[f] = nd; P[f] = e; H.push(nd, f); } } }
  }
  return run;
}
const dOf = (g, run, e) => g.S[e] === run ? g.D[e] : Infinity;
function pathTo(g, run, src, e) { // srcの次の道〜eまで
  const es = []; let c = e; const srcE = src.edge != null ? src.edge : -2;
  while (c !== srcE && c >= 0) { if (g.S[c] !== run) throw new Error('経路が見つからない'); es.push(c); c = g.P[c]; }
  return es.reverse();
}
function toGoal(g, src, goal) { // goalノードに着くまで
  if (src.edge != null && src.edge >= 0 && g.ev[src.edge] === goal) return { es: [], cost: 0 };
  if (src.edge == null && src.node === goal) return { es: [], cost: 0 };
  let hit = -1; const run = dij(g, src, (e) => { if (g.ev[e] === goal) { hit = e; return true; } return false; });
  if (hit < 0) throw new Error('ゴールまでの道が見つからない');
  return { es: pathTo(g, run, src, hit), cost: g.D[hit] };
}
function nearestNode(g, lat, lon, headingDeg) {
  let best = -1, bs = Infinity;
  for (let i = 0; i < g.n; i++) { if (!g.inBig[i]) continue; const dl = (g.lat[i] - lat) * 111320, dn = (g.lon[i] - lon) * 111320 * Math.cos(lat*RAD);
    let s = Math.hypot(dl, dn);
    if (headingDeg != null && s > 8 && s < 200) { const b = bearing(lat, lon, g.lat[i], g.lon[i]); if (Math.abs(rel(b, headingDeg)) > 100) s += 150; }
    if (s < bs) { bs = s; best = i; } }
  return best;
}
/* ---------- マスの被覆 ---------- */
function edgeCells(g) {
  const byChain = new Map(); g.ecells = new Array(g.m);
  for (let e = 0; e < g.m; e++) {
    if (!g.alive[e]) { g.ecells[e] = []; continue; }
    const ch = g.echain[e]; let cs = byChain.get(ch);
    if (!cs) { const set = new Set(); const o = g.g0[e], n = g.gn[e];
      for (let i = 0; i < n; i++) { const la = g.geo[2*(o+i)], lo = g.geo[2*(o+i)+1];
        const samples = [[la, lo]];
        if (i + 1 < n) { const la2 = g.geo[2*(o+i+1)], lo2 = g.geo[2*(o+i+1)+1], d = hav(la, lo, la2, lo2), k = Math.ceil(d / SAMPLE);
          for (let j = 1; j < k; j++) samples.push([la + (la2-la)*j/k, lo + (lo2-lo)*j/k]); }
        for (const [a, b] of samples) for (const c of h3.gridDisk(h3.latLngToCell(a, b, RES), 1)) {
          if (set.has(c)) continue; const cc = cellCenter(c); if (hav(a, b, cc[0], cc[1]) <= R_PAINT) set.add(c); } }
      cs = [...set]; byChain.set(ch, cs); }
    g.ecells[e] = cs;
  }
}
function setTargets(g, targets) {
  const ti = new Map(targets.map((c, i) => [c, i])); const T = targets.length;
  g.ecov = new Array(g.m); const t2e = Array.from({ length: T }, () => []);
  for (let e = 0; e < g.m; e++) { const a = []; for (const c of g.ecells[e]) { const t = ti.get(c); if (t !== undefined) { a.push(t); t2e[t].push(e); } } g.ecov[e] = a; }
  g.T = T; g.t2e = t2e; g.need = new Uint8Array(T); for (let t = 0; t < T; t++) g.need[t] = t2e[t].some(e => g.alive[e]) ? 1 : 0;
}
/* ---------- 巡回ルート（貪欲に一番近い霧マスへ） ---------- */
const W8 = [0, 1, 1.35, 1.6, 1.8, 1.95, 2.05, 2.15, 2.2];
function construct(g, dep, goal, mode) {
  const T = g.T, covered = new Uint8Array(T), ecnt = new Int32Array(g.m); let remaining = 0;
  for (let e = 0; e < g.m; e++) ecnt[e] = g.alive[e] ? g.ecov[e].length : 0;
  for (let t = 0; t < T; t++) { if (g.need[t]) remaining++; else covered[t] = 1; }
  const cover = (e, stepNew) => { for (const t of g.ecov[e]) if (!covered[t]) { covered[t] = 1; remaining--; if (stepNew) stepNew.push(t); for (const e2 of g.t2e[t]) ecnt[e2]--; } };
  for (let t = 0; t < T; t++) if (!g.need[t]) for (const e2 of g.t2e[t]) ecnt[e2]--;
  let src = { node: dep }, cost = 0, L = 0; const req = [], steps = [];
  while (remaining > 0) {
    let best = Infinity, be = -1, bc = 0;
    const run = dij(g, src, (e, d) => {
      if (mode === 1 ? d / W8[8] >= best : d >= best) return true;
      const n = ecnt[e]; if (n > 0) { const sc = mode === 1 ? d / W8[Math.min(8, n)] : d; if (sc < best) { best = sc; be = e; bc = d; } if (mode !== 1) return true; }
      return false; });
    if (be < 0) break;
    const path = pathTo(g, run, src, be), stepNew = [];
    for (const e of path) { cover(e, stepNew); L += g.elen[e]; }
    req.push(be); cost += bc; steps.push({ e: be, cost: bc, cells: stepNew }); src = { edge: be };
  }
  const tg = toGoal(g, src, goal); cost += tg.cost; for (const e of tg.es) L += g.elen[e];
  return { req, cost, L, steps };
}
/* ---------- 磨き：不要な寄り道を削る／順番を入れ替える／向きを変える ---------- */
function improve(g, dep, goal, req, timeMs) {
  const t0 = Date.now(), rows = new Map(), START = -1;
  const interest = new Map(); const addI = e => { if (e >= 0 && !interest.has(e)) interest.set(e, interest.size); };
  for (const e of req) { addI(e); addI(g.twin[e]); }
  const row = a => { let r = rows.get(a); if (r) return r;
    const run = dij(g, a === START ? { node: dep } : { edge: a });
    r = new Float64Array(interest.size + 1); for (const [e, i] of interest) r[i] = dOf(g, run, e);
    let toG = Infinity; if (a !== START && g.ev[a] === goal) toG = 0; else if (a === START && dep === goal) toG = 0;
    else { for (let q = 0; q < g.m; q++) if (g.ev[q] === goal && g.S[q] === run && g.D[q] < toG) toG = g.D[q]; }
    r[interest.size] = toG; rows.set(a, r); return r; };
  const END = -2, D = (a, b) => { const r = row(a); return b === END ? r[interest.size] : r[interest.get(b)]; };
  const legC = new Map();
  const leg = (a, b) => { const k = a + ',' + b; let v = legC.get(k); if (v) return v; v = [];
    const src = a === START ? { node: dep } : { edge: a };
    let es = [];
    if (b === END) es = toGoal(g, src, goal).es;
    else if (!(a === b)) { const run = dij(g, src, e => e === b); es = pathTo(g, run, src, b); es.pop(); }
    for (const e of es) for (const t of g.ecov[e]) v.push(t); legC.set(k, v); return v; };
  const ok = r => { const cnt = new Uint8Array(g.T); let a = START;
    for (const e of r) { for (const t of leg(a, e)) cnt[t] = 1; for (const t of g.ecov[e]) cnt[t] = 1; a = e; }
    for (const t of leg(a, END)) cnt[t] = 1; for (let t = 0; t < g.T; t++) if (g.need[t] && !cnt[t]) return false; return true; };
  let best = req.slice(); const S = (r, i) => i === 0 ? START : r[i-1], U = (r, i) => i >= r.length ? END : r[i];
  let changed = true;
  while (changed && Date.now() - t0 < timeMs) { changed = false;
    for (let i = 0; i < best.length && Date.now() - t0 < timeMs;) { const a = S(best, i), e = best[i], b = U(best, i+1);
      const delta = D(a, b) - D(a, e) - D(e, b);
      if (delta < -1) { const c = best.slice(0, i).concat(best.slice(i+1)); if (ok(c)) { best = c; changed = true; continue; } } i++; }
    for (let i = 0; i < best.length && Date.now() - t0 < timeMs;) { const e = best[i], a = S(best, i), b = U(best, i+1);
      const gain = D(a, e) + D(e, b) - D(a, b); const rest = best.slice(0, i).concat(best.slice(i+1));
      let bj = -1, bd = -1; for (let j = Math.max(0, i-50); j <= Math.min(rest.length, i+50); j++) { if (j === i) continue;
        const p = S(rest, j), q = U(rest, j), d = D(p, e) + D(e, q) - D(p, q) - gain; if (d < bd) { bd = d; bj = j; } }
      if (bj >= 0) { const c = rest.slice(0, bj).concat([e], rest.slice(bj)); if (ok(c)) { best = c; changed = true; continue; } } i++; }
    for (let i = 0; i < best.length && Date.now() - t0 < timeMs; i++) { const e = best[i], tw = g.twin[e]; if (tw < 0) continue;
      const a = S(best, i), b = U(best, i+1), d = D(a, tw) + D(tw, b) - D(a, e) - D(e, b);
      if (d < -1) { const c = best.slice(); c[i] = tw; if (ok(c)) { best = c; changed = true; } } }
    // 区間を逆向きに回る（2-opt）：行って戻ってを減らす
    for (let i = 0; i < best.length && Date.now() - t0 < timeMs; i++) {
      for (let j = i + 1; j < Math.min(best.length, i + 25) && Date.now() - t0 < timeMs; j++) {
        let okT = true; for (let k = i; k <= j; k++) if (g.twin[best[k]] < 0) { okT = false; break; } if (!okT) break;
        const a = S(best, i), b = U(best, j+1);
        let oldC = D(a, best[i]) + D(best[j], b), newC = D(a, g.twin[best[j]]) + D(g.twin[best[i]], b);
        for (let k = i; k < j; k++) { oldC += D(best[k], best[k+1]); newC += D(g.twin[best[k+1]], g.twin[best[k]]); }
        if (newC < oldC - 1) { const mid = best.slice(i, j + 1).reverse().map(e => g.twin[e]); const c = best.slice(0, i).concat(mid, best.slice(j + 1));
          if (ok(c)) { best = c; changed = true; } } } }
  }
  return best;
}
function expand(g, dep, req, goal) {
  const es = []; let src = { node: dep };
  for (const e of req) { const run = dij(g, src, x => x === e); es.push(...pathTo(g, run, src, e)); src = { edge: e }; }
  es.push(...toGoal(g, src, goal).es);
  return es;
}
function routeCost(g, es) { let c = 0; for (let i = 0; i < es.length; i++) { c += wOf(g, es[i]); if (i) c += turnCost(g, es[i-1], es[i]); } return c; }
const lenOf = (g, es) => { let L = 0; for (const e of es) L += g.elen[e]; return L; };

/* ---------- ルート出力（座標・曲がり角の案内） ---------- */
function routeFromEdges(g, es) {
  const pts = [], cum = [], estart = []; let L = 0;
  for (const e of es) { const o = g.g0[e], n = g.gn[e]; estart.push(pts.length ? pts.length - 1 : 0);
    for (let i = 0; i < n; i++) { const la = g.geo[2*(o+i)], lo = g.geo[2*(o+i)+1];
      if (pts.length) { const p = pts[pts.length-1]; if (i === 0 && p[0] === la && p[1] === lo) continue; L += hav(p[0], p[1], la, lo); }
      pts.push([la, lo]); cum.push(L); } }
  const man = [];
  for (let k = 1; k < es.length; k++) { const i = estart[k]; if (i <= 0 || i >= pts.length - 1) continue;
    const ein = es[k-1], eout = es[k], node = g.eu[eout];
    const a = g.eB[ein], t = rel(g.sB[eout], a);
    const opts = [];
    for (let q = g.out.start[node]; q < g.out.start[node+1]; q++) { const e2 = g.out.list[q]; if (e2 === eout || e2 === g.twin[ein]) continue; opts.push(rel(g.sB[e2], a)); }
    const isU = g.twin[ein] === eout;
    let type = null;
    if (isU || Math.abs(t) > 155) type = opts.length === 0 ? 'deadend' : 'uturn';
    else if (Math.abs(t) >= 120) type = t > 0 ? 'sharp-right' : 'sharp-left';
    else if (Math.abs(t) >= 48) type = t > 0 ? 'right' : 'left';
    else { const rivals = opts.filter(o => Math.abs(o) < 70);
      if (rivals.length) { const straighter = rivals.some(o => Math.abs(o) + 8 < Math.abs(t)); const close = rivals.some(o => Math.abs(o - t) < 35);
        if (straighter || close) { const leftOfAll = rivals.every(o => t < o), rightOfAll = rivals.every(o => t > o);
          type = Math.abs(t) >= 22 ? (t > 0 ? 'slight-right' : 'slight-left') : leftOfAll ? 'keep-left' : rightOfAll ? 'keep-right' : (t > 0 ? 'slight-right' : 'slight-left'); } } }
    if (type) man.push({ i, d: cum[i], type, angle: Math.round(t), name: g.ename[eout] || '' });
  }
  man.push({ i: pts.length - 1, d: L, type: 'arrive', angle: 0, name: '' });
  // 所要時間：道ごとの速さ（制限速度・道の種類）＋交差点・曲がりの待ち
  let sec = 0; const lims = [], secs = { moto: 0, car: 0, bike: 0, walk: 0 };
  for (let k = 0; k < es.length; k++) { const e = es[k]; sec += g.esec ? g.esec[e] : g.elen[e] / 4.7;
    const base = g.ekmh ? g.ekmh[e] : 30; for (const md in secs) secs[md] += g.elen[e] / (modeKmh(md, base) / 3.6);
    if (k) { const t = Math.abs(rel(g.sB[e], g.eB[es[k-1]])), right = rel(g.sB[e], g.eB[es[k-1]]) > 0;
      const ti = g.twin[es[k-1]] === e ? 3 : t >= 48 ? (right ? 0 : 1) : (g.odeg[g.eu[e]] >= 2 ? 2 : -1);
      if (ti >= 0) { sec += TURN_SEC[OPT.mode][ti]; for (const md in secs) secs[md] += TURN_SEC[md][ti]; } }
    const lm = g.elim ? g.elim[e] : 0, d0 = cum[estart[k]] || 0; if (!lims.length || lims[lims.length-1][1] !== lm) lims.push([d0, lm]); }
  return { pts, cum, man, L, es, estart, sec, lims, secs };
}
function cellsAlong(pts, R) { const s = new Set(); for (let i = 0; i < pts.length; i++) { const [a, b] = pts[i];
  const sm = [[a, b]]; if (i + 1 < pts.length) { const [c, d] = pts[i+1], L = hav(a, b, c, d), k = Math.ceil(L / 10); for (let j = 1; j < k; j++) sm.push([a + (c-a)*j/k, b + (d-b)*j/k]); }
  for (const [x, y] of sm) for (const c of h3.gridDisk(h3.latLngToCell(x, y, RES), 1)) { if (s.has(c)) continue; const cc = cellCenter(c); if (hav(x, y, cc[0], cc[1]) <= (R || R_PAINT)) s.add(c); } }
  return s; }

/* ---------- メイン：ルート計画 ---------- */
function bboxAround2(lat, lon, m) { return bboxAround(lat, lon, m); }
async function plan(p) {
  let { start, goal, center, budgetKm, painted, fog, unknownIsFog, radiusM } = p;
  OPT.avoidToll = p.avoidToll !== false; OPT.noRestr = !!p._noRestr; OPT.mode = ['moto', 'car', 'bike', 'walk'].includes(p.mode) ? p.mode : 'moto'; OPT.deadEnd = p.deadEnd === 'ok' ? 'ok' : 'avoid'; OPT.keep = [start, goal, ...(p.via || [])].filter(Boolean); OPT.debug = !!p._debug;
  // 指で描いた範囲：その中の霧マスだけを狙う
  const area = Array.isArray(p.area) && p.area.length >= 3 ? p.area.filter(q => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])).slice(0, 2000) : null;
  const inArea = area ? (la, lo) => { let c = false; for (let i = 0, j = area.length - 1; i < area.length; j = i++) { const [yi, xi] = area[i], [yj, xj] = area[j];
      if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; } : null;
  if (area) { let a = 0, b = 0; for (const q of area) { a += q[0]; b += q[1]; } center = [a / area.length, b / area.length];
    let mx = 0; for (const q of area) mx = Math.max(mx, hav(center[0], center[1], q[0], q[1]));
    if (mx > 4500) throw new Error('描いた範囲が広すぎる（半径4.5kmくらいまで）。もう少し小さく囲って');
    radiusM = mx + 250; budgetKm = Math.max(budgetKm || 0, 400); }
  if (p.rPaint) R_PAINT = Math.max(40, Math.min(62, p.rPaint));
  PROF = makeProfile(p);
  const paintedSet = new Set(painted || []), fogSet = new Set(fog || []);
  const viaPts = (p.via || []).filter(Boolean);
  const commute = hav(start[0], start[1], center[0], center[1]) + hav(center[0], center[1], goal[0], goal[1]);
  if (commute > 60000) throw new Error(area ? '出発地と描いた範囲が離れすぎ（片道30km以上）' : '出発地とエリアが離れすぎ（片道30km以上）。十字をもっと近くに合わせて');
  const areaKm = Math.max(OPT.mode === 'walk' ? 1 : OPT.mode === 'bike' ? 2.5 : 4, budgetKm - commute/1000 * 1.15);
  const estCells = areaKm * 1000 / 140 / Math.max(0.6, PROF.cover), estR = Math.sqrt(estCells * 15000 / Math.PI);
  const fetchR = radiusM || Math.min(3800, Math.max(800, estR * 2 + 400));
  const areaBox = bboxAround(center[0], center[1], fetchR);
  const near = [bboxAround(start[0], start[1], 600), bboxAround(goal[0], goal[1], 600), ...viaPts.map(v => bboxAround(v[0], v[1], 500))];
  const all = [start, goal, center, ...viaPts];
  const pad = 0.012; const corridor = [Math.min(...all.map(x => x[0]))-pad, Math.min(...all.map(x => x[1]))-pad, Math.max(...all.map(x => x[0]))+pad, Math.max(...all.map(x => x[1]))+pad];
  let el = p.elements || (p.elementsUrl ? (await (await fetch(p.elementsUrl)).json()).elements : null);
  if (!el) el = await fetchRoads([areaBox, ...near], corridor, p.endpoints);
  say('道路をグラフにしています', 25);
  G = buildGraph(el);
  if (G.n < 10) throw new Error('このエリアに走れる道が見つからない');
  say('道ごとに塗れるマスを計算しています', 32);
  edgeCells(G);
  const dep = nearestNode(G, start[0], start[1]), gl = nearestNode(G, goal[0], goal[1]);
  // 未開拓のマス（寄り道ボーナス用）
  const isOpen = c => !paintedSet.has(c) && (unknownIsFog || fogSet.has(c));
  WMUL = new Float32Array(G.m);
  for (let e = 0; e < G.m; e++) { let k = PROF.cls[G.ecls[e]] || 1; if (PROF.bonus < 1 && G.ecells[e].some(isOpen)) k *= PROF.bonus; WMUL[e] = k; }
  prepTrans(G);
  const cand = new Set(); for (let e = 0; e < G.m; e++) if (G.alive[e]) for (const c of G.ecells[e]) cand.add(c);
  const pool = [];
  for (const c of cand) { if (!isOpen(c)) continue; const cc = cellCenter(c), d = hav(center[0], center[1], cc[0], cc[1]); if (inArea ? inArea(cc[0], cc[1]) : d <= fetchR - 150) pool.push([d, c]); }
  pool.sort((a, b) => a[0] - b[0]);
  if (!pool.length) throw new Error(area ? '描いた範囲に、道で行ける未開拓のマスがない' : 'このあたりに未開拓のマスがない（もう全部塗れてる？）');
  const unreach = [];
  { const cc0 = h3.latLngToCell(center[0], center[1], RES), ring = Math.ceil((fetchR - 150) / 131);
    for (const c of h3.gridDisk(cc0, Math.min(ring, 40))) { if (cand.has(c) || !isOpen(c)) continue;
      const q = cellCenter(c); if (inArea ? inArea(q[0], q[1]) : hav(center[0], center[1], q[0], q[1]) <= Math.min(fetchR - 150, 1600)) unreach.push(c); } }
  // 経由地（ピン・夜景スポットなど）は必ず通る：その地点の最寄りの道を必須にする
  const viaEdges = viaPts.map(v => { let best = -1, bs = Infinity; for (let e = 0; e < G.m; e++) { if (!G.alive[e]) continue; const o = G.g0[e], n = G.gn[e];
      for (let i = 0; i < n; i++) { const d = hav(v[0], v[1], G.geo[2*(o+i)], G.geo[2*(o+i)+1]); if (d < bs) { bs = d; best = e; } } } return best; }).filter(e => e >= 0);
  // 埋める割合：一番効率の悪い（1マスあたりの距離が長い）マスから外す
  const pickTargets = (k, mode) => {
    let tg = pool.slice(0, k).map(x => x[1]); setTargets(G, tg); let r = construct(G, dep, gl, mode);
    if (PROF.cover < 0.999) {
      const per = new Map(); for (const st of r.steps) { const ratio = st.cost / Math.max(1, st.cells.length); for (const t of st.cells) per.set(t, ratio); }
      const order = [...per.entries()].sort((a, b) => b[1] - a[1]); const need = tg.filter((_, t) => G.need[t]).length;
      const drop = Math.floor(need * (1 - PROF.cover)); const dropSet = new Set(order.slice(0, drop).map(x => tg[x[0]]));
      tg = tg.filter(c => !dropSet.has(c)); setTargets(G, tg); r = construct(G, dep, gl, mode); }
    return { tg, r };
  };
  const withVia = (req) => { if (!viaEdges.length) return req; const s = new Set(req); const out = req.slice(); for (const e of viaEdges) if (!s.has(e)) out.push(e); return out; };
  const budget = budgetKm * 1000;
  let lo = Math.min(10, pool.length), hi = Math.min(pool.length, Math.max(40, Math.round(estCells * 2.5))), best = null, step = 0;
  const rHi = pickTargets(hi, 0);
  if (rHi.r.L <= budget) best = { k: hi };
  else { while (hi - lo > Math.max(2, lo * 0.025)) { const k = Math.round((lo + hi) / 2); step++;
      say(`${budgetKm}kmに収まるマス数を探しています（${k}マスで試算）`, 38 + Math.min(30, step * 5));
      const r = pickTargets(k, 0); if (r.r.L <= budget) { lo = k; best = { k }; } else hi = k; } }
  const tooShort = !best; if (!best) best = { k: lo };
  say('2通りの回り方を比べて、遠回りを削っています', 72);
  const finish = k => { let bestR = null;
    for (const mode of [0, 1]) { const { tg, r } = pickTargets(k, mode); let req = withVia(r.req); req = improve(G, dep, gl, req, p.optMs || 1600);
      const es = expand(G, dep, req, gl), L = lenOf(G, es), c = routeCost(G, es);
      const cand2 = { k, es, L, c, tg, mode }; const fits = L <= budget;
      if (!bestR || (fits && !bestR.fits) || (fits === bestR.fits && (fits ? c < bestR.c : L < bestR.L))) bestR = Object.assign(cand2, { fits }); }
    return bestR; };
  let fin = finish(best.k);
  if (!tooShort) { const k2 = Math.min(pool.length, Math.round(best.k * 1.07)); if (k2 > fin.k) { say('距離に余裕があるので、マスを足せるか試しています', 88); const r2 = finish(k2); if (r2.fits) fin = r2; } }
  say('仕上げ中', 96);
  const R = routeFromEdges(G, fin.es);
  const tset = new Set(fin.tg);
  let first = -1, lastI = -1; for (let i = 0; i < R.pts.length; i++) { const c = h3.latLngToCell(R.pts[i][0], R.pts[i][1], RES); if (tset.has(c)) { if (first < 0) first = i; lastI = i; } }
  const along = cellsAlong(R.pts);
  let hit = 0, newFog = 0, newUnknown = 0; for (const c of along) { if (tset.has(c)) hit++; if (paintedSet.has(c)) continue; if (fogSet.has(c)) newFog++; else if (unknownIsFog) newUnknown++; }
  const skipped = pool.slice(0, fin.k).map(x => x[1]).filter(c => !tset.has(c) && !along.has(c));
  let turns = 0, uturns = 0; for (const m of R.man) { if (m.type === 'arrive') continue; turns++; if (m.type === 'uturn' || m.type === 'deadend') uturns++; }
  ROUTE = { es: R.es, estart: R.estart, cum: R.cum };
  return { pts: R.pts, cum: R.cum, man: R.man, km: R.L / 1000, sec: R.sec, secs: R.secs, travel: OPT.mode, lims: R.lims, nRestr: G.nRestr || 0, nBlocked: G.nBlocked || 0, nPruned: G.nPruned || 0, area: !!area, targets: fin.tg, hit, paintNew: newFog + newUnknown, newFog, newUnknown, poolSize: pool.length,
    unreach, skipped, tooShort, minKm: tooShort ? R.L / 1000 : null, turns, uturns, rPaint: R_PAINT,
    seg: [first >= 0 ? R.cum[first] / 1000 : 0, lastI >= 0 ? R.cum[lastI] / 1000 : R.L / 1000], mode: fin.mode };
}
/* ---------- リルート：今いる所から元のルートに合流 ---------- */
function reroute(p) {
  if (!G || !ROUTE) throw new Error('no route');
  const { pos, heading, progress } = p;
  const s = nearestNode(G, pos[0], pos[1], heading);
  const cands = new Map();
  for (let k = 0; k < ROUTE.es.length; k++) { const d = ROUTE.cum[ROUTE.estart[k]]; if (d < progress - 30) continue; if (d > progress + 3000) break; if (!cands.has(ROUTE.es[k])) cands.set(ROUTE.es[k], k); }
  const lastK = ROUTE.es.length - 1;
  let found = 0; const run = dij(G, { node: s }, e => (cands.has(e) && ++found >= 14));
  let bk = -1, bs = Infinity;
  for (const [e, k] of cands) { const d = dOf(G, run, e); if (!isFinite(d)) continue; const skip = ROUTE.cum[ROUTE.estart[k]] - progress;
    const sc = d + 0.9 * Math.max(0, skip); if (sc < bs) { bs = sc; bk = k; } }
  let es;
  if (bk < 0) { // 合流できない → ゴールへ直接
    const gnode = G.ev[ROUTE.es[lastK]]; es = toGoal(G, { node: s }, gnode).es;
  } else es = pathTo(G, run, { node: s }, ROUTE.es[bk]).concat(ROUTE.es.slice(bk + 1));
  if (!es.length) throw new Error('合流できる道が見つからない');
  const R = routeFromEdges(G, es);
  R.pts.unshift([pos[0], pos[1]]); const off = hav(pos[0], pos[1], R.pts[1][0], R.pts[1][1]);
  R.cum = [0].concat(R.cum.map(c => c + off)); R.man.forEach(m => { m.i += 1; m.d += off; });
  ROUTE = { es: R.es, estart: R.estart.map(i => i + 1), cum: R.cum };
  return { pts: R.pts, cum: R.cum, man: R.man, km: (R.L + off) / 1000 };
}
/* ---------- 寄り道：今いる所 → スポット → 元のルートに合流 ---------- */
function detour(p) {
  if (!G || !ROUTE) throw new Error('no route');
  const { pos, heading, poi, name, progress } = p;
  const s = nearestNode(G, pos[0], pos[1], heading);
  let pe = -1, bs = Infinity;
  for (let e = 0; e < G.m; e++) { if (!G.alive[e]) continue; const o = G.g0[e], n = G.gn[e];
    for (let i = 0; i < n; i++) { const d = hav(poi[0], poi[1], G.geo[2*(o+i)], G.geo[2*(o+i)+1]); if (d < bs) { bs = d; pe = e; } } }
  if (pe < 0 || bs > 1500) throw new Error('そのスポットの近くに道がない（道路データの範囲外かも）');
  const run1 = dij(G, { node: s }, e => e === pe); const path1 = pathTo(G, run1, { node: s }, pe);
  const cands = new Map();
  for (let k = 0; k < ROUTE.es.length; k++) { const d = ROUTE.cum[ROUTE.estart[k]]; if (d < progress - 30) continue; if (d > progress + 4000) break; if (!cands.has(ROUTE.es[k])) cands.set(ROUTE.es[k], k); }
  let found = 0; const run2 = dij(G, { edge: pe }, e => (cands.has(e) && ++found >= 14));
  let bk = -1, sc = Infinity;
  for (const [e, k] of cands) { const d = dOf(G, run2, e); if (!isFinite(d)) continue; const v = d + 0.9 * Math.max(0, ROUTE.cum[ROUTE.estart[k]] - progress); if (v < sc) { sc = v; bk = k; } }
  let rest;
  if (bk < 0) rest = toGoal(G, { edge: pe }, G.ev[ROUTE.es[ROUTE.es.length - 1]]).es;
  else rest = pathTo(G, run2, { edge: pe }, ROUTE.es[bk]).concat(ROUTE.es.slice(bk + 1));
  const es = path1.concat(rest);
  const R = routeFromEdges(G, es);
  R.pts.unshift([pos[0], pos[1]]); const off = hav(pos[0], pos[1], R.pts[1][0], R.pts[1][1]);
  R.cum = [0].concat(R.cum.map(c => c + off)); R.man.forEach(m => { m.i += 1; m.d += off; });
  const viaD = path1.length < R.estart.length ? R.cum[R.estart[path1.length] + 1] : R.cum[R.cum.length - 1];
  R.man = R.man.filter(m => Math.abs(m.d - viaD) > 15); R.man.push({ i: 0, d: viaD, type: 'via', angle: 0, name: name || '寄り道ポイント' }); R.man.sort((a, b) => a.d - b.d);
  ROUTE = { es: R.es, estart: R.estart.map(i => i + 1), cum: R.cum };
  return { pts: R.pts, cum: R.cum, man: R.man, km: (R.L + off) / 1000 };
}
/* ---------- 再読み込み後・範囲外でも使える：ルートの線（この先3.5km）から合流先を探す ---------- */
function gBox(g) { if (!g.bb) { let a = 90, b = 180, c = -90, d = -180; for (let i = 0; i < g.n; i++) { if (g.lat[i] < a) a = g.lat[i]; if (g.lat[i] > c) c = g.lat[i]; if (g.lon[i] < b) b = g.lon[i]; if (g.lon[i] > d) d = g.lon[i]; } g.bb = [a, b, c, d]; } return g.bb; }
function nodeDist(g, i, la, lo) { return hav(g.lat[i], g.lon[i], la, lo); }
async function ensureGraph(pts, p) {
  if (G) { const b = gBox(G), m = 0.002; const inside = pts.every(q => q[0] > b[0] + m && q[0] < b[2] - m && q[1] > b[1] + m && q[1] < b[3] - m);
    const s = nearestNode(G, pts[0][0], pts[0][1]); if (inside && s >= 0 && nodeDist(G, s, pts[0][0], pts[0][1]) < 120) return false; }
  let a = 90, b = 180, c = -90, d = -180; for (const q of pts) { a = Math.min(a, q[0]); c = Math.max(c, q[0]); b = Math.min(b, q[1]); d = Math.max(d, q[1]); }
  const box = [a - 0.006, b - 0.0075, c + 0.006, d + 0.0075];
  const el = await fetchRoads([box], null, p.endpoints);
  G = buildGraph(el); if (G.n < 10) throw new Error('このあたりの道路データが取れない');
  PROF = makeProfile(p.style || {}); WMUL = null; prepTrans(G); ROUTE = null;
  return true;
}
const GQ = [0.0004, 0.0005];
function gridIdx(g) { if (g.grid) return g.grid; const m = new Map();
  for (let e = 0; e < g.m; e++) { if (!g.alive[e]) continue; const o = g.g0[e], n = g.gn[e];
    for (let i = 0; i < n - 1; i++) { const la = g.geo[2*(o+i)], lo = g.geo[2*(o+i)+1], la2 = g.geo[2*(o+i+1)], lo2 = g.geo[2*(o+i+1)+1];
      const st = Math.max(1, Math.ceil(hav(la, lo, la2, lo2) / 25)); const seen = new Set();
      for (let s = 0; s <= st; s++) { const k = Math.floor((la + (la2 - la) * s / st) / GQ[0]) + ':' + Math.floor((lo + (lo2 - lo) * s / st) / GQ[1]); if (seen.has(k)) continue; seen.add(k);
        let a = m.get(k); if (!a) m.set(k, a = []); a.push(e, i); } } }
  return g.grid = m; }
function segDist(la, lo, a1, b1, a2, b2) { const kx = 111320 * Math.cos(la * RAD), ky = 111320;
  const px = (lo - b1) * kx, py = (la - a1) * ky, vx = (b2 - b1) * kx, vy = (a2 - a1) * ky; const L2 = vx*vx + vy*vy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, (px*vx + py*vy) / L2)) : 0; return Math.hypot(px - t*vx, py - t*vy); }
function matchAhead(g, ahead) { // ルートの線に乗っている道（向きも一致）→ その道の終わりがルート上のどこか
  const grid = gridIdx(g), out = new Map();
  for (let k = 0; k < ahead.length - 1; k++) { const [la, lo] = ahead[k]; const bk = bearing(la, lo, ahead[k+1][0], ahead[k+1][1]);
    const gi = Math.floor(la / GQ[0]), gj = Math.floor(lo / GQ[1]);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const a = grid.get((gi + di) + ':' + (gj + dj)); if (!a) continue;
      for (let q = 0; q < a.length; q += 2) { const e = a[q], i = a[q+1]; if (out.has(e)) continue; const o = g.g0[e];
        const a1 = g.geo[2*(o+i)], b1 = g.geo[2*(o+i)+1], a2 = g.geo[2*(o+i+1)], b2 = g.geo[2*(o+i+1)+1];
        if (segDist(la, lo, a1, b1, a2, b2) > 14 || Math.abs(rel(bearing(a1, b1, a2, b2), bk)) > 40) continue;
        const v = g.ev[e]; let bj = -1, bd = 30; for (let j = k; j < ahead.length; j++) { const dd = hav(g.lat[v], g.lon[v], ahead[j][0], ahead[j][1]); if (dd < bd) { bd = dd; bj = j; } if (ahead[j][2] - ahead[k][2] > g.elen[e] + 200) break; }
        if (bj >= 0) out.set(e, { k, j: bj, joinD: ahead[bj][2] }); } } }
  return out;
}
function rejoinCore(src, ahead, progress) {
  const cands = matchAhead(G, ahead); if (!cands.size) throw new Error('no route');
  let found = 0; const run = dij(G, src, (e, d) => (cands.has(e) && ++found >= 16) || d > 9000);
  let be = -1, bs = Infinity;
  for (const [e, c] of cands) { const d = dOf(G, run, e); if (!isFinite(d)) continue; const v = d + 0.9 * Math.max(0, c.joinD - progress - G.elen[e]); if (v < bs) { bs = v; be = e; } }
  if (be < 0) throw new Error('no route');
  return { es: pathTo(G, run, src, be), joinD: cands.get(be).joinD };
}
function partRoute(es, pos) { // 今の位置から始まるルート片（最後の「到着」は除く）
  const R = routeFromEdges(G, es); R.pts.unshift([pos[0], pos[1]]); const off = hav(pos[0], pos[1], R.pts[1][0], R.pts[1][1]);
  R.cum = [0].concat(R.cum.map(c => c + off)); R.man.forEach(m => { m.i += 1; m.d += off; }); R.man = R.man.filter(m => m.type !== 'arrive'); if (R.lims) R.lims.forEach(x => { x[0] += off; }); if (R.lims && R.lims.length) R.lims[0][0] = 0;
  return R;
}
async function rejoin(p) { // {pos, heading, ahead, progress}
  const { pos, heading, ahead, progress } = p;
  await ensureGraph([pos, ...ahead.filter((_, i) => i % 10 === 0)], p);
  const s = nearestNode(G, pos[0], pos[1], heading); const r = rejoinCore({ node: s }, ahead, progress);
  if (!r.es.length) throw new Error('no route');
  const R = partRoute(r.es, pos); ROUTE = null;
  return { part: true, pts: R.pts, cum: R.cum, man: R.man, joinD: r.joinD };
}
async function detourLine(p) { // {pos, poi, name, ahead, progress}
  const { pos, poi, name, ahead, progress } = p;
  await ensureGraph([pos, poi, ...ahead.filter((_, i) => i % 10 === 0)], p);
  const s = nearestNode(G, pos[0], pos[1], p.heading); const pe = nearestEdge(G, poi);
  const run1 = dij(G, { node: s }, e => e === pe); const path1 = pathTo(G, run1, { node: s }, pe);
  const r = rejoinCore({ edge: pe }, ahead, progress);
  const R = partRoute(path1.concat(r.es), pos);
  const viaD = path1.length < R.estart.length ? R.cum[R.estart[path1.length] + 1] : R.cum[R.cum.length - 1];
  R.man = R.man.filter(m => Math.abs(m.d - viaD) > 15); R.man.push({ i: 0, d: viaD, type: 'via', angle: 0, name: name || '寄り道ポイント' }); R.man.sort((a, b) => a.d - b.d);
  ROUTE = null;
  return { part: true, pts: R.pts, cum: R.cum, man: R.man, joinD: r.joinD };
}
function nearestEdge(g, poi) { let pe = -1, bs = Infinity;
  for (let e = 0; e < g.m; e++) { if (!g.alive[e]) continue; const o = g.g0[e], n = g.gn[e];
    for (let i = 0; i < n; i++) { const d = hav(poi[0], poi[1], g.geo[2*(o+i)], g.geo[2*(o+i)+1]); if (d < bs) { bs = d; pe = e; } } }
  if (pe < 0 || bs > 1500) throw new Error('そのスポットの近くに道がない（道路データの範囲外かも）'); return pe; }
/* ---------- 取り込みの位置合わせ用：範囲内の道の線 ---------- */
async function roadsBox(p) {
  const el = await fetchRoads([p.box], null, p.endpoints); const out = [], seen = new Set();
  for (const w of el) { if (seen.has(w.id)) continue; seen.add(w.id); const hw = (w.tags || {}).highway; if (!hw) continue;
    out.push({ c: CLS[hw] ?? 3, p: w.geometry.filter(Boolean).map(g => [g.lat, g.lon]) }); }
  return out;
}
/* ---------- スポット（夜景・ガソスタ・コンビニ・バイク駐車場） ---------- */
const POIQ = {
  view: 'node["tourism"="viewpoint"]', fuel: 'node["amenity"="fuel"]', conv: 'node["shop"="convenience"]', moto: 'nwr["amenity"="motorcycle_parking"]', toilet: 'node["amenity"="toilets"]'
};
async function pois(p) {
  const { box, kinds } = p; const key = 'p:' + kinds.join(',') + ':' + box.map(v => v.toFixed(2)).join(',');
  const c = await idbGet(key); if (c && Date.now() - c.t < 7*24*3600*1000) return c.w;
  const q = `[out:json][timeout:60];(${kinds.map(k => POIQ[k] + '(' + bb(box) + ');').join('')});out center tags qt 400;`;
  const els = await overpass(q, p.endpoints);
  const out = [];
  for (const e of els) { const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (lat == null) continue; const t = e.tags || {};
    const kind = t.tourism === 'viewpoint' ? 'view' : t.amenity === 'fuel' ? 'fuel' : t.shop === 'convenience' ? 'conv' : t.amenity === 'motorcycle_parking' ? 'moto' : t.amenity === 'toilets' ? 'toilet' : 'other';
    out.push({ id: e.type[0] + e.id, lat, lon, kind, name: t.name || t.brand || '', note: t.description || '' }); }
  await idbPut({ k: key, t: Date.now(), w: out });
  return out;
}
onmessage = async (ev) => {
  const { id, type, payload } = ev.data;
  FETCH_NOTE = '';
  try {
    let result;
    if (type === 'prefetch') {
      const m0 = OPT.mode; OPT.mode = ['moto', 'car', 'bike', 'walk'].includes(payload.mode) ? payload.mode : 'moto';
      try { const el = await fetchRoads(payload.boxes, null, payload.endpoints); result = { ways: el.filter(e => e.type === 'way').length }; } finally { OPT.mode = m0; }
    }
    else if (type === 'plan') result = await plan(payload);
    else if (type === 'reroute') { try { result = reroute(payload); } catch (e) { if (!payload.ahead) throw e; result = await rejoin(payload); } }
    else if (type === 'pois') result = await pois(payload);
    else if (type === 'detour') { try { result = detour(payload); } catch (e) { if (!payload.ahead || /近くに道がない/.test(e.message)) throw e; result = await detourLine(payload); } }
    else if (type === 'roads') result = await roadsBox(payload);
    if (FETCH_NOTE && result && typeof result === 'object' && !Array.isArray(result)) result.note = FETCH_NOTE;
    postMessage({ id, type: 'done', result });
  } catch (e) { postMessage({ id, type: 'error', message: e.message || String(e) }); }
};
// 右左折禁止などの規制を [来た道, 交差点, 行く道, 指定方向のみ, 対象の乗り物(1=バイク 2=車 4=自転車)] にする
function parseRestr(r) {
  const t = r.tags || {}; if (t.type !== 'restriction') return null;
  const fr = r.members.find(m => m.role === 'from' && m.type === 'way'), via = r.members.filter(m => m.role === 'via'), to = r.members.find(m => m.role === 'to' && m.type === 'way');
  if (!fr || !to || via.length !== 1 || via[0].type !== 'node') return null;
  const ex = t.except || ''; let mask = 0, only = 0;
  const M = [[1, ['restriction:motorcycle', 'restriction:motor_vehicle', 'restriction:vehicle'], /motorcycle|motor_vehicle/], [2, ['restriction:motorcar', 'restriction:motor_vehicle', 'restriction:vehicle'], /motorcar|motor_vehicle/], [4, ['restriction:bicycle', 'restriction:vehicle'], /bicycle/]];
  for (const [bit, keys, rx] of M) { let kind = null; for (const k of keys) if (t[k]) { kind = t[k]; break; }
    if (!kind) kind = t.restriction;
    if (!kind || rx.test(ex)) continue; mask |= bit; if (kind.startsWith('only_')) only = 1; }
  return mask ? [fr.ref, via[0].ref, to.ref, only, mask] : null;
}
const MODE_BIT = { moto: 1, car: 2, bike: 4, walk: 0 };
function restrEls(els) { const out = []; for (const r of els) { if (r.type !== 'relation' || !r.members) continue; const rr = parseRestr(r); if (rr) out.push({ type: 'restr', r: rr }); } return out; }
if (typeof module !== 'undefined') module.exports = { _banned: banned, _restrEls: restrEls, plan, reroute, rejoin, detourLine, _i: () => ({ turnCost, G, ROUTE, buildGraph, edgeCells, setTargets, construct, improve, expand, routeFromEdges, makeProfile, cellsAlong, setOpt: o => Object.assign(OPT, o), setProf: p => { PROF = p; }, setR: r => { R_PAINT = r; } }) };
