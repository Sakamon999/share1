/* 木曜のソムリエ — 毎週木曜の朝、週末に飲む1本を選ぶ(ネット注文でも土曜に届くよう木曜に公開) */
(() => {
'use strict';

// ───────── 定数 ─────────
const TYPES = { red: '赤', white: '白', sparkling: '泡', rose: 'ロゼ' };
const FOODS = {
  meat: '肉料理・ステーキ', yakiniku: '焼肉・BBQ', fish: '魚介・刺身', washoku: '和食・鍋',
  pasta: 'パスタ・ピザ', cheese: 'チーズ・生ハム', chinese: '中華', ethnic: 'エスニック・スパイス',
  fried: '揚げ物', salad: '野菜・サラダ', sweets: 'デザート', snack: 'おつまみ程度',
};
const OCCASIONS = { relax: 'のんびり家飲み', dinner: 'しっかり食事', date: 'ふたりで', party: 'みんなで', treat: '自分にご褒美' };
const CHANNELS = {
  super: { ico: '🛒', name: 'スーパー', hint: 'イオン、イトーヨーカドーなど大型店のワイン売場' },
  conv: { ico: '🏪', name: 'コンビニ', hint: '品揃えは店舗によります' },
  shop: { ico: '🍾', name: '酒専門店・百貨店', hint: 'やまや、カクヤス、成城石井、百貨店の酒売場など' },
  online: { ico: '📦', name: 'ネット通販', hint: '木曜に注文し、注文画面で「土曜着」を必ず確認' },
};
const STORE_CH = ['super', 'conv', 'shop'];
const CITIES = {
  sapporo: ['札幌', 43.06, 141.35], sendai: ['仙台', 38.27, 140.87], tokyo: ['東京', 35.68, 139.76],
  nagoya: ['名古屋', 35.18, 136.91], osaka: ['大阪', 34.69, 135.5], hiroshima: ['広島', 34.39, 132.46],
  fukuoka: ['福岡', 33.59, 130.4], naha: ['那覇', 26.21, 127.68],
};
const PRESETS = [[0, 1000], [1000, 2000], [2000, 3500], [3500, 6000], [6000, 12000]];
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const KEY = 'friday-sommelier.v1'; // 保存データの名前(旧アプリ名のまま。変えると記録が消える)
const WINES = window.WINES;
const byId = Object.fromEntries(WINES.map(w => [w.id, w]));

// ───────── 状態 ─────────
const defaults = () => ({
  settings: {
    min: 1000, max: 3000, channels: ['super', 'shop', 'online'],
    types: { red: 2, white: 2, sparkling: 1, rose: 1 },
    taste: { body: 3, sweet: 2, acid: 3, tannin: 3 },
    fx: true, // 紙吹雪やポイント表示などの演出
    adventure: 1, city: 'tokyo', lat: null, lon: null,
    hour: 7, cutoff: 12, sure: false,
  },
  plan: { week: '', food: [], occasion: 'relax' },
  weeks: {},   // weekKey -> { skipped:[], status, id, peek, notified }
  notes: [],   // { id, date, rating, memo }
  fav: [], ng: [], weather: {},
  stores: [], // いつものお店 { id, name }
  finds: [], // 棚で見つけたワイン { id, name, price, why, where, memo, date, week } 写真は別に保存
  stock: {},  // storeId -> wineId -> { ok, date } 店頭で「あった/なかった」の記録
});
let S = load();
function load() {
  const d = defaults();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.settings) return { ...d, ...raw, settings: { ...d.settings, ...raw.settings, types: { ...d.settings.types, ...(raw.settings || {}).types }, taste: { ...d.settings.taste, ...(raw.settings || {}).taste } } };
  } catch (e) { /* 壊れていたら初期値で始める */ }
  return d;
}
// claude.ai のアーティファクトとして開かれているか(使える機能が変わる)
const EMBED = typeof (window.claude && window.claude.use) === 'function';
const cap = name => (EMBED ? window.claude.use(name).catch(() => null) : Promise.resolve(null));
// persist: 端末内だけに保存(アプリが自動でつける記録用)。save: 利用者の操作を保存し、アカウントにも送る
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const save = () => { S.updatedAt = Date.now(); persist(); cloudPush(); };

// アカウントへの保存(アーティファクト版のみ)。スマホとPCで同じ設定・記録を使える
let cloudDoc = null, cloudTimer = null, cloudBusy = false, cloudDirty = false;
function cloudPush() {
  if (!cloudDoc) return;
  cloudDirty = true;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(async () => {
    if (cloudBusy) return cloudPush();
    cloudBusy = true; cloudDirty = false;
    try { await cloudDoc.set({ json: JSON.stringify({ ...S, weather: {} }), updatedAt: S.updatedAt }); } catch (e) { /* 端末内の保存は済んでいる */ }
    cloudBusy = false;
    if (cloudDirty) cloudPush();
  }, 1500);
}
async function cloudInit() {
  const [db, user] = await Promise.all([cap('db'), cap('user')]);
  if (!db || !user) return;
  try {
    const id = await user.id();
    if (!id) return;
    const doc = db.collection('data/users/' + id).doc('state');
    const snap = await doc.get();
    const remote = snap.exists ? snap.data() : null;
    cloudDoc = doc;
    const col = db.collection('data/users/' + id); // 写真は 1枚1ドキュメント(photo-<id>)
    photoCol = { doc: k => col.doc('photo-' + k) };
    if (remote && typeof remote.json === 'string' && (remote.updatedAt || 0) > (S.updatedAt || 0)) {
      const j = JSON.parse(remote.json);
      if (j && j.settings) { try { localStorage.setItem(KEY, remote.json); } catch (e) {} S = load(); S.updatedAt = remote.updatedAt; render(); }
    } else if (S.updatedAt) cloudPush();
    photoSync();
  } catch (e) { /* 使えないときは端末内の保存だけで動く */ }
}

// ───────── 見つけたワインの写真 ─────────
// 写真は状態とは別に、端末内(localStorage)と、claude.ai 版ではアカウント(1枚1ドキュメント)に保存する
const PHOTO_KEY = 'friday-sommelier.photos';
let photos = (() => { try { return JSON.parse(localStorage.getItem(PHOTO_KEY)) || {}; } catch (e) { return {}; } })();
let photoCol = null;
function photoPut(id, url) {
  photos[id] = url;
  try { localStorage.setItem(PHOTO_KEY, JSON.stringify(photos)); } catch (e) { toast('端末の保存容量がいっぱいで、写真を保存できませんでした'); }
  if (photoCol) photoCol.doc(id).set({ img: url }).catch(() => {});
}
function photoDel(id) {
  delete photos[id];
  try { localStorage.setItem(PHOTO_KEY, JSON.stringify(photos)); } catch (e) {}
  if (photoCol) photoCol.doc(id).delete().catch(() => {});
}
async function photoSync() {
  // ほかの端末で撮った写真を取りに行き、この端末にしかない写真は送る
  if (!photoCol) return;
  let got = false;
  for (const f of S.finds || []) {
    try {
      if (photos[f.id]) { const sn = await photoCol.doc(f.id).get(); if (!sn.exists) await photoCol.doc(f.id).set({ img: photos[f.id] }); continue; }
      const sn = await photoCol.doc(f.id).get();
      if (sn.exists && typeof sn.data().img === 'string' && sn.data().img.startsWith('data:image/')) { photos[f.id] = sn.data().img; got = true; }
    } catch (e) { /* 次の機会に */ }
  }
  if (got) { try { localStorage.setItem(PHOTO_KEY, JSON.stringify(photos)); } catch (e) {} render(); }
}
// 写真を小さくして保存する。box=[左,上,右,下](0〜1)があればその部分を切り抜く
async function shrinkPhoto(file, box) {
  const bmp = await createImageBitmap(file);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (Array.isArray(box) && box.length === 4 && box.every(v => typeof v === 'number' && v >= 0 && v <= 1) && box[2] > box[0] && box[3] > box[1]) {
    const [l, t, r, b] = box, pw = (r - l) * 0.25, ph = (b - t) * 0.08;
    sx = Math.max(0, (l - pw)) * bmp.width; sy = Math.max(0, (t - ph)) * bmp.height;
    sw = Math.min(1, r + pw) * bmp.width - sx; sh = Math.min(1, b + ph) * bmp.height - sy;
    if (sw < 40 || sh < 40) { sx = 0; sy = 0; sw = bmp.width; sh = bmp.height; }
  }
  const k = Math.min(1, 480 / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  return c.toDataURL('image/jpeg', 0.72);
}
function addFind(info, img) {
  const f = { id: 'f' + Date.now().toString(36), name: String(info.name || '').slice(0, 80), price: String(info.price || '').slice(0, 40),
    why: String(info.why || '').slice(0, 200), where: String(info.where || '').slice(0, 60), memo: String(info.memo || '').slice(0, 200),
    date: ymd(now()), week: info.week || null, orig: info.orig || null };
  S.finds.unshift(f);
  if (img) photoPut(f.id, img);
  return f;
}

// ───────── 日付 ─────────
// ?now=2026-11-27T07:30 で日時を指定して動作確認できる
const qNow = new URLSearchParams(location.search).get('now');
const now = () => (qNow ? new Date(qNow) : new Date());
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const atHour = (d, h) => { const x = new Date(d); x.setHours(h, 0, 0, 0); return x; };

// 公開日は木曜(ネット通販は金曜注文だと日曜着になるため、木曜に注文できるようにする)
// 対象の木曜日: 木金土日はその週の木曜、月〜水は次の木曜
const PICK_DAY = 4;
function targetDay(t = now()) {
  const diff = ((t.getDay() - PICK_DAY + 7) % 7);
  const back = diff <= 3 ? -diff : 7 - diff;
  return atHour(addDays(t, back), 0);
}
function weekState() {
  const t = now(), day = targetDay(t), key = ymd(day);
  // 金曜公開だった頃の記録(キーが翌日の金曜)を引き継ぐ
  const oldKey = ymd(addDays(day, 1));
  if (!S.weeks[key] && S.weeks[oldKey]) { S.weeks[key] = S.weeks[oldKey]; delete S.weeks[oldKey]; }
  const reveal = atHour(day, S.settings.hour);
  const wk = (S.weeks[key] ||= { skipped: [], status: 'pending' });
  return { t, day, sat: addDays(day, 2), key, reveal, wk, revealed: t >= reveal || !!wk.peek };
}

// ───────── 入手ルート ─────────
// 土曜に確実に手に入るルートだけを残す。ネット通販は木曜の締切時刻を過ぎたら外す(金曜注文は日曜着になるため)。
function liveChannels(ws) {
  const cutoff = atHour(ws.day, S.settings.cutoff);
  const onlineOk = ws.t < cutoff;
  return S.settings.channels.filter(c => c !== 'online' || onlineOk);
}
const routesFor = (w, live) => w.ch.filter(c => live.includes(c));
// いつものお店での記録
const stockAt = (st, id) => ((S.stock || {})[st.id] || {})[id];
const foundAt = id => S.stores.filter(st => (stockAt(st, id) || {}).ok === true);
const missingAt = id => S.stores.filter(st => (stockAt(st, id) || {}).ok === false);
function obtainable(w, live) {
  if (foundAt(w.id).length) return true; // いつものお店で実際に見つかった銘柄は土曜に店頭で買える
  const r = routesFor(w, live);
  if (!r.length) return false;
  // 「確実重視」: 実店舗ルートを含み、かつ2ルート以上
  if (S.settings.sure) return r.length >= 2 && r.some(c => STORE_CH.includes(c));
  return true;
}

// ───────── 天気 ─────────
function coords() {
  const s = S.settings;
  if (s.city === 'here' && s.lat != null) return [s.lat, s.lon, '現在地'];
  const c = CITIES[s.city] || CITIES.tokyo;
  return [c[1], c[2], c[0]];
}
function seasonTemp(d) { // 予報が取れないときの目安(月ごとの最高気温のおおよそ)
  return [10, 11, 14, 19, 24, 26, 30, 32, 28, 22, 17, 12][d.getMonth()];
}
function weatherFor(ws) {
  const [lat, lon, name] = coords();
  const ck = `${ws.key}@${lat},${lon}`;
  const c = S.weather[ck];
  if (c) return { ...c, place: name };
  return { tmax: seasonTemp(ws.sat), code: null, place: name, guess: true };
}
async function fetchWeather(ws) {
  const [lat, lon] = coords();
  const ck = `${ws.key}@${lat},${lon}`;
  if (EMBED || S.weather[ck]) return false;
  const days = Math.round((atHour(ws.sat, 0) - atHour(ws.t, 0)) / 864e5);
  if (days < 0 || days > 14) return false;
  const sat = ymd(ws.sat);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=Asia%2FTokyo&start_date=${sat}&end_date=${sat}`;
  try {
    const r = await fetch(url);
    if (!r.ok) return false;
    const j = await r.json();
    const tmax = j.daily.temperature_2m_max[0];
    if (typeof tmax !== 'number') return false;
    S.weather = { [ck]: { tmax: Math.round(tmax), tmin: Math.round(j.daily.temperature_2m_min[0]), code: j.daily.weather_code[0] } };
    persist();
    return true;
  } catch (e) { return false; }
}
function skyOf(code) {
  if (code == null) return null;
  if (code <= 1) return ['☀️', '晴れ'];
  if (code <= 3) return ['⛅', 'くもり'];
  if (code <= 48) return ['🌫️', '霧'];
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return ['❄️', '雪'];
  if (code >= 95) return ['⛈️', '雷雨'];
  return ['☔', '雨'];
}

// ───────── スコアリング ─────────
function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; }
const lastRating = id => { const n = S.notes.find(n => n.id === id); return n ? n.rating : null; };
const grapeKey = w => w.grape.split('/')[0].replace('主体', '');

function scoreWine(w, ws, wx, live) {
  const st = S.settings, plan = S.plan, why = [];
  let s = 50;

  // 好みのタイプ
  s += (st.types[w.type] - 1) * 8;

  // 味わいの近さ
  const d = Math.abs(w.body - st.taste.body) + Math.abs(w.sweet - st.taste.sweet) + Math.abs(w.acid - st.taste.acid)
    + (w.type === 'red' ? Math.abs(w.tannin - st.taste.tannin) : 0);
  s += 16 - d * 3;
  if (d <= 2) why.push([9 - d, 'あなたの好みの味わいにほぼ一致しています']);
  else if (d <= 4) why.push([4, '好みの味わいに近いバランスです']);

  // 料理
  const hit = plan.food.filter(f => w.foods.includes(f));
  if (plan.food.length) {
    s += hit.length ? Math.min(22, 12 * hit.length) : -8;
    if (hit.length) why.push([12, `今週末の「${hit.map(f => FOODS[f]).join('」「')}」と好相性`]);
  }

  // 天気・気温
  const t = wx.tmax, sky = skyOf(wx.code), fresh = w.type !== 'red';
  const tLabel = wx.guess ? `この時期(最高${t}℃前後)` : `土曜の${wx.place}は最高${t}℃`;
  if (t >= 26) {
    if (fresh) { s += 9; why.push([7, `${tLabel}。よく冷やした${TYPES[w.type]}が気持ちいい陽気です`]); }
    else if (w.body >= 4) s -= 7;
    else { s += 2; }
  } else if (t <= 13) {
    if (w.type === 'red' && w.body >= 3) { s += 8; why.push([7, `${tLabel}。冷える週末はコクのある赤でゆっくりと`]); }
    else if (w.type === 'white' && w.body >= 4) s += 3;
    else if (w.body <= 2 && fresh) s -= 3;
  } else {
    if (w.body >= 2 && w.body <= 4) s += 3;
    if (w.body === 3 || w.type === 'rose') why.push([2, `${tLabel}。重すぎず軽すぎない1本がちょうどいい気候です`]);
  }
  if (sky && (sky[1] === '雨' || sky[1] === '雪' || sky[1] === '雷雨') && w.type === 'red' && w.body >= 3) {
    s += 3; why.push([3, `土曜は${sky[1]}の予報。家でじっくり向き合える赤を`]);
  }

  // シーン
  const span = Math.max(1, st.max - st.min), pos = (w.price - st.min) / span;
  if (plan.occasion === 'party') {
    if (w.type === 'sparkling') { s += 10; why.push([8, 'みんなで乾杯するなら、やっぱり泡']); }
    if (pos <= 0.5) s += 3;
  } else if (plan.occasion === 'treat') {
    if (pos >= 0.6) { s += 9; why.push([6, 'ご褒美の週末なので、予算の中でも少し良い1本を']); }
  } else if (plan.occasion === 'date') {
    if (w.type === 'rose' || w.type === 'sparkling' || grapeKey(w) === 'ピノ・ノワール') { s += 6; why.push([5, 'ふたりの食卓が華やぐタイプです']); }
  } else if (plan.occasion === 'relax') {
    if (pos <= 0.6) s += 3;
  } else if (plan.occasion === 'dinner') {
    if (w.foods.length >= 4) s += 3;
  }

  // 過去の評価から学習
  let learn = 0, best = null;
  const seen = new Set();
  for (const n of S.notes) {
    if (seen.has(n.id) || n.id === w.id || !byId[n.id]) continue;
    seen.add(n.id);
    const o = byId[n.id];
    const close = 1 - Math.min(8, Math.abs(o.body - w.body) + Math.abs(o.sweet - w.sweet) + Math.abs(o.acid - w.acid) + Math.abs(o.tannin - w.tannin)) / 8;
    const sim = (o.type === w.type ? .4 : 0) + (grapeKey(o) === grapeKey(w) ? .3 : 0) + (o.country === w.country ? .1 : 0) + close * .2;
    learn += (n.rating - 3) * sim * 5;
    if (n.rating >= 4 && sim >= .6 && (!best || sim > best[0])) best = [sim, o, n.rating];
  }
  s += Math.max(-15, Math.min(15, learn));
  if (best) why.push([8, `★${best[2]}をつけた「${best[1].name}」に近いタイプ`]);

  // 新しさ・冒険
  const mine = lastRating(w.id);
  if (mine != null) s -= mine >= 4 ? 8 : 25;
  const recent = Object.entries(S.weeks).filter(([k, v]) => k !== ws.key && v.id === w.id).map(([k]) => k).sort().pop();
  if (recent && (ws.day - new Date(recent)) / 864e5 < 60) s -= 40;
  const tried = S.notes.map(n => byId[n.id]).filter(Boolean);
  if (tried.length && st.adventure) {
    if (!tried.some(o => grapeKey(o) === grapeKey(w))) { s += st.adventure * 3; why.push([st.adventure * 2, `まだ記録のない品種「${grapeKey(w)}」で新しい発見を`]); }
    if (!tried.some(o => o.country === w.country)) s += st.adventure * 2;
  }
  if (S.fav.includes(w.id)) { s += 5; why.push([3, 'お気に入りに登録した銘柄です']); }

  // 季節
  const m = ws.day.getMonth() + 1, dd = ws.day.getDate();
  if (w.region === 'ボジョレー' && (m === 11 && dd >= 15 || m === 12 && dd <= 10)) { s += 6; why.push([5, 'ボジョレーの季節。新酒の話題と一緒に楽しめます']); }
  if (m === 12 && dd >= 18 && w.type === 'sparkling') { s += 5; why.push([4, '年末の食卓に泡を1本']); }

  // いつものお店での記録
  const found = foundAt(w.id), missing = missingAt(w.id);
  if (found.length) { s += 12; why.push([10, `いつものお店(${found.map(x => x.name).join('、')})で見つかった銘柄です`]); }
  else if (missing.length) s -= Math.min(12, missing.length * 6);

  // 手に入りやすさ
  const r = routesFor(w, live);
  s += Math.min(6, r.length * 2);
  if (r.length >= 3) why.push([3, `入手ルートが${r.length}つあり、土曜までに手に入れやすい銘柄です`]);

  // 週ごとの揺らぎ(同じ条件でも毎週少し違う顔ぶれに)
  s += hash(ws.key + w.id) * 8;

  why.sort((a, b) => b[0] - a[0]);
  return { w, s, why: why.slice(0, 4).map(x => x[1]), routes: r };
}

function rank(ws) {
  const st = S.settings, live = liveChannels(ws), wx = weatherFor(ws);
  const base = WINES.filter(w => st.types[w.type] > 0 && !S.ng.includes(w.id) && !(lastRating(w.id) != null && lastRating(w.id) <= 2));
  const inBudget = base.filter(w => w.price >= st.min && w.price <= st.max);
  const pool = inBudget.filter(w => obtainable(w, live) && !ws.wk.skipped.includes(w.id));
  const list = pool.map(w => scoreWine(w, ws, wx, live)).sort((a, b) => b.s - a.s);
  return { list, live, wx, inBudget: inBudget.length, reason: !inBudget.length ? 'budget' : !pool.length ? 'route' : null };
}
function pickFor(ws) {
  const r = rank(ws);
  const held = ws.wk.status === 'bought' && byId[ws.wk.id];
  if (!r.list.length && !held) return { ...r, top: null, alts: [] };
  let top = r.list[0];
  // 手配済みの1本は、締切を過ぎて候補から外れても表示し続ける
  if (ws.wk.status === 'bought' && byId[ws.wk.id]) top = r.list.find(x => x.w.id === ws.wk.id) || scoreWine(byId[ws.wk.id], ws, r.wx, r.live);
  else if (ws.wk.chosen) top = r.list.find(x => x.w.id === ws.wk.chosen) || top;
  const rest = r.list.filter(x => x !== top);
  const a1 = rest.find(x => x.w.type !== top.w.type) || rest[0];
  const a2 = rest.find(x => x !== a1 && x.w.price < top.w.price) || rest.find(x => x !== a1);
  const alts = [a1 && { ...a1, tag: a1.w.type !== top.w.type ? '気分を変えるなら' : '次点' }, a2 && { ...a2, tag: a2.w.price < top.w.price ? 'もう少し手頃に' : '次点' }].filter(Boolean);
  if (ws.revealed && ws.wk.id !== top.w.id) { ws.wk.id = top.w.id; persist(); }
  return { ...r, top, alts };
}
const matchPct = s => Math.max(50, Math.min(98, Math.round(58 + (s - 50) * 0.55)));

// ───────── 表示ヘルパー ─────────
const $ = (q, el = document) => el.querySelector(q);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => '¥' + n.toLocaleString('ja-JP');
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }

function bottle(type) {
  const c = { red: ['#3a0f1c', '#7b1e3a'], white: ['#5d6b2a', '#d9c56a'], sparkling: ['#27402b', '#e3cf8f'], rose: ['#c9697d', '#f2b8c2'] }[type];
  const foil = type === 'sparkling' ? '#c9a54a' : '#2a1218';
  return `<svg class="bottle" viewBox="0 0 92 190" role="img" aria-label="${TYPES[type]}ワインのボトル">
    <defs><linearGradient id="g-${type}" x1="0" x2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".45" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[0]}"/></linearGradient></defs>
    <path d="M38 6h16v44c0 12 14 16 14 36v88a10 10 0 0 1-10 10H34a10 10 0 0 1-10-10V86c0-20 14-24 14-36z" fill="url(#g-${type})"/>
    <rect x="37" y="4" width="18" height="${type === 'sparkling' ? 30 : 18}" rx="3" fill="${foil}"/>
    <rect x="28" y="104" width="36" height="46" rx="3" fill="#fbf5ea"/>
    <rect x="33" y="113" width="26" height="2.5" fill="#a9812f"/><rect x="33" y="121" width="26" height="1.5" fill="#b9aa98"/><rect x="33" y="127" width="18" height="1.5" fill="#b9aa98"/>
    <circle cx="46" cy="139" r="4" fill="${c[1]}"/>
    <path d="M30 60c2-8 6-9 6-22" stroke="#fff" stroke-opacity=".25" stroke-width="3" fill="none" stroke-linecap="round"/>
  </svg>`;
}
function bars(w) {
  const st = S.settings.taste;
  const row = (label, v, mine) => `<span>${label}</span><div class="bar"><i style="width:${v * 20}%"></i>${mine ? `<u style="left:calc(${mine * 20}% - 1px)" title="あなたの好み"></u>` : ''}</div>`;
  return `<div class="bars">${row('ボディ', w.body, st.body)}${row('甘み', w.sweet, st.sweet)}${row('酸味', w.acid, st.acid)}${w.type === 'red' ? row('渋み', w.tannin, st.tannin) : ''}</div>`;
}
const links = w => {
  const q = encodeURIComponent(`${w.producer} ${w.name}`);
  return {
    amazon: `https://www.amazon.co.jp/s?k=${q}`,
    rakuten: `https://search.rakuten.co.jp/search/mall/${q}/`,
    map: k => `https://www.google.com/maps/search/${encodeURIComponent(k)}`,
  };
};
function serveTips(w) {
  const tips = [];
  if (w.type === 'sparkling') tips.push('冷蔵庫で3時間以上。開ける直前まで冷やす');
  else if (w.type !== 'red') tips.push('冷蔵庫で2〜3時間冷やす');
  else if (w.body >= 4) tips.push('開けて20〜30分おくと香りが開く');
  else tips.push('飲む30分前に冷蔵庫へ');
  return tips[0];
}
const glassOf = w => w.type === 'sparkling' ? 'フルート型か白ワイン用' : w.type === 'red' ? (w.body >= 4 ? '大ぶりのボルドー型' : '丸みのあるブルゴーニュ型') : '小ぶりの白ワイン用';

// ───────── ヒーロー写真 ─────────
// 写真は端末のブラウザにだけ保存する(大きいのでアカウント同期の対象外)
const HERO_KEY = 'friday-sommelier.hero';
const DEFAULT_HERO = 'hero.jpg'; // 同梱の写真(アーティファクト版ではビルド時に埋め込む)
let heroImg = DEFAULT_HERO;
try { heroImg = localStorage.getItem(HERO_KEY) || DEFAULT_HERO; } catch (e) {}
function sceneCard(ws) {
  const line = ws.revealed ? '光の入るテーブルに、<wbr>今週の1本を。' : '次の週末も、<wbr>とっておきの1本を。';
  const intro = sceneCard.shown ? '' : 'intro'; sceneCard.shown = true; // 浮かび上がる演出は最初の1回だけ
  return `<section class="scene ${intro} ${heroImg ? 'has-photo' : ''}" ${heroImg ? `style="background-image:url('${heroImg}')"` : ''}>
    <div class="scene-text"><div class="scene-eyebrow">WEEKEND WINE</div><h2>${line}</h2></div></section>`;
}
async function setHeroFromFile(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1400 / bmp.width), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.8);
    localStorage.setItem(HERO_KEY, url);
    heroImg = url; toast('写真を設定しました');
  } catch (e) { toast('この写真は設定できませんでした。別の写真を試してください'); }
  render();
}

// ───────── 宝探し ─────────
// レア度: 手に入るルートが少ないほど、高いほど珍しい
function rarity(w) {
  const n = w.ch.length;
  if (w.price >= 6000 || n <= 1) return ['秘宝', 'legend'];
  if (n === 2) return ['レア', 'rare'];
  if (n === 3) return ['アンコモン', 'uncommon'];
  return ['コモン', 'common'];
}
const rarBadge = w => { const [l, k] = rarity(w); return `<span class="rar rar-${k}">◆ ${l}</span>`; };
// 見つけた宝物 = 手配した・感想を記録した・いつものお店で見つけたワイン
function discovered() {
  const ids = new Set(S.notes.map(n => n.id));
  Object.values(S.weeks).forEach(v => { if (v.status === 'bought' && v.id) ids.add(v.id); });
  Object.values(S.stock || {}).forEach(m => Object.entries(m).forEach(([id, r]) => { if (r.ok) ids.add(id); }));
  return new Set([...ids].filter(id => byId[id]));
}
const COUNTRIES = [...new Set(WINES.map(w => w.country))];
const BADGES = [
  ['first', '最初の宝物', '宝物を1本見つける', d => d.size >= 1],
  ['hunter', '宝物ハンター', '宝物を5本見つける', d => d.size >= 5],
  ['connoisseur', '目利き', '宝物を15本見つける', d => d.size >= 15],
  ['colors', '4色制覇', '赤・白・泡・ロゼをすべて見つける', d => Object.keys(TYPES).every(t => [...d].some(id => byId[id].type === t))],
  ['travel', '世界を旅する', '5つの国のワインを見つける', d => new Set([...d].map(id => byId[id].country)).size >= 5],
  ['legend', '秘宝発見', 'レア度「秘宝」のワインを見つける', d => [...d].some(id => rarity(byId[id])[1] === 'legend')],
  ['explorer', 'お店探検家', 'いつものお店で「あった」を3回記録する', () => Object.values(S.stock || {}).reduce((a, m) => a + Object.values(m).filter(r => r.ok).length, 0) >= 3],
  ['writer', '記録の達人', '感想を5本記録する', () => S.notes.length >= 5],
  ['detective', '名探偵', '手がかりからの推理を3回的中させる', () => Object.values(S.weeks).filter(v => v.guess && v.guess.ok).length >= 3],
];
const earned = (d = discovered()) => BADGES.filter(b => b[3](d)).map(b => b[0]);
// 操作の前後を比べて、新しい宝物や称号をお祝いする
function snapshot() { const d = discovered(); return { n: d.size, ids: d, badges: earned(d), xp: xpTotal(d) }; }
function celebrate(before) {
  const d = discovered(), got = earned(d).filter(b => !before.badges.includes(b));
  const fresh = [...d].filter(id => !before.ids.has(id));
  const xp = xpTotal(d), gain = xp - before.xp, lvBefore = levelOf(before.xp), lvNow = levelOf(xp);
  if (gain > 0) setTimeout(() => xpPop(gain), 120);
  if (lvNow.lv > lvBefore.lv) setTimeout(() => levelUp(lvNow), 900);
  if (got.length) setTimeout(() => toast(`🏅 称号「${BADGES.find(b => b[0] === got[0])[1]}」を獲得しました`), 2700);
  if (fresh.length) setTimeout(() => toast(`💎 新しい宝物を発見!(${d.size}/${WINES.length})`), 50);
}

// ───────── ソムリエランク ─────────
// ポイントは記録から毎回計算する(端末をまたいでも同じになり、過去の記録にもさかのぼって付く)
// 「たくさん飲む」ことではなく、発見する・味わう・記録することにポイントを付ける
const RAR_BONUS = { common: 0, uncommon: 10, rare: 30, legend: 80 };
const XP_RULES = [
  ['🎁', '宝箱を開ける', '+10'], ['🛒', '「買えた・注文した」', '+30'], ['✎', '感想を記録する', '+20'],
  ['💎', '新しい宝物を発見', '+50(レア +30、秘宝 +80)'], ['🔍', '推理が的中', '+30〜50'], ['📷', '棚で見つけたワインを記録', '+15'],
  ['🏬', 'いつものお店で「あった」', '+5'], ['🏅', '称号を獲得', '+50'],
];
const LEVELS = [[0, '見習い'], [100, 'ワイン好き'], [300, 'テイスター'], [600, 'コミ・ソムリエ'], [1000, 'ソムリエ'],
  [1600, 'シニア・ソムリエ'], [2400, 'シェフ・ソムリエ'], [3500, 'マスター・ソムリエ'], [5000, '伝説のソムリエ']];
function xpTotal(d = discovered()) {
  let x = 0;
  for (const v of Object.values(S.weeks)) {
    if (v.opened) x += 10;
    if (v.status === 'bought' || v.status === 'done') x += 30;
    if (v.guess && v.guess.ok) x += v.guess.pts || 30;
  }
  x += S.notes.length * 20;
  for (const id of d) x += 50 + RAR_BONUS[rarity(byId[id])[1]];
  x += (S.finds || []).length * 15;
  x += Object.values(S.stock || {}).reduce((a, m) => a + Object.values(m).filter(r => r.ok).length, 0) * 5;
  x += earned(d).length * 50;
  return x;
}
function levelOf(x) {
  let i = 0; while (i + 1 < LEVELS.length && x >= LEVELS[i + 1][0]) i++;
  const [base, name] = LEVELS[i], nx = LEVELS[i + 1];
  return { lv: i + 1, name, xp: x, next: nx ? nx[0] : null, nextName: nx ? nx[1] : null, pct: nx ? Math.round((x - base) / (nx[0] - base) * 100) : 100 };
}
// ───────── 相棒キャラ「ヴィノ」 ─────────
// ぶどうのソムリエ見習い。青いぶどうから熟していき、ランクが上がるたびに持ち物が増える
const MASCOT = 'ヴィノ';
const EVOLVE = ['青いぶどうの見習い', 'ぶどうが色づき始めた', 'まっ赤に熟して、ワイングラスを手に入れた', '蝶ネクタイを締めた', '銀のタートヴァンを授かった',
  'ソムリエエプロンを身につけた', 'タートヴァンが金色に輝いた', 'マントをまとった', '王冠を戴いた'];
function mascot(lv, size = 64, cls = '') {
  const gold = '#e1b84f', ink = '#1d0f17';
  const [skin, edge] = lv === 1 ? ['#a8c96a', '#6f9440'] : lv === 2 ? ['#b0567f', '#7e3658'] : ['#6d2b63', '#4e1d47'];
  const p = [];
  if (lv >= 9) p.push(`<circle cx="50" cy="56" r="47" fill="${gold}" opacity=".22"/>`,
    ...[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="49" y="2" width="2" height="9" rx="1" fill="${gold}" opacity=".7" transform="rotate(${a} 50 56)"/>`));
  if (lv >= 8) p.push('<path d="M26 50 Q50 40 74 50 L86 94 Q50 100 14 94 Z" fill="#7b1e3a"/><path d="M30 50 Q50 44 70 50 L72 56 Q50 50 28 56 Z" fill="#a8324f"/>');
  // 茎と葉(レベル1は小さな芽)
  p.push('<path d="M50 26 Q49 19 52 13" stroke="#6b4a2b" stroke-width="3" fill="none" stroke-linecap="round"/>');
  p.push(lv === 1 ? '<path d="M52 16 Q60 10 64 15 Q58 20 52 16 Z" fill="#6fae57"/>'
    : `<path d="M52 15 Q66 4 74 14 Q64 24 52 15 Z" fill="#5c9a4a"/><path d="M53 15 Q63 12 70 13" stroke="#3f7333" stroke-width="1" fill="none"/>`);
  if (lv >= 9) p.push(`<path d="M34 24 L36 10 L43 18 L50 7 L57 18 L64 10 L66 24 Z" fill="${gold}" stroke="#b08a2e" stroke-width="1"/><circle cx="50" cy="16" r="2" fill="#c0304f"/>`);
  // からだ(ぶどうの粒)
  p.push(`<ellipse cx="40" cy="89" rx="7" ry="3.5" fill="${edge}"/><ellipse cx="60" cy="89" rx="7" ry="3.5" fill="${edge}"/>`);
  p.push(`<circle cx="50" cy="56" r="32" fill="${skin}"/><circle cx="50" cy="56" r="32" fill="none" stroke="${edge}" stroke-width="1.5"/>`);
  p.push('<ellipse cx="39" cy="40" rx="9" ry="6" fill="#fff" opacity=".22" transform="rotate(-25 39 40)"/>');
  if (lv >= 6) p.push(`<path d="M31 74 L69 74 L71 85 Q50 93 29 85 Z" fill="#2a1a1f"/><path d="M31 74 L22 66 M69 74 L78 66" stroke="#2a1a1f" stroke-width="1.6"/>${lv >= 7 ? `<circle cx="50" cy="87" r="2.4" fill="${gold}"/>` : ''}`);
  // 顔
  p.push(`<ellipse cx="40" cy="51" rx="3.4" ry="4.4" fill="${ink}"/><ellipse cx="60" cy="51" rx="3.4" ry="4.4" fill="${ink}"/>`,
    '<circle cx="41.3" cy="49.3" r="1.3" fill="#fff"/><circle cx="61.3" cy="49.3" r="1.3" fill="#fff"/>',
    `<path d="M44 60 Q50 65.5 56 60" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round"/>`);
  if (lv >= 2) p.push('<ellipse cx="33" cy="59" rx="4.5" ry="2.6" fill="#ff8fb1" opacity=".6"/><ellipse cx="67" cy="59" rx="4.5" ry="2.6" fill="#ff8fb1" opacity=".6"/>');
  if (lv >= 4) p.push('<path d="M38 65 L49 70 L38 75 Z M62 65 L51 70 L62 75 Z" fill="#d23a5a" stroke="#8c1d33" stroke-width="1"/><circle cx="50" cy="70" r="2.8" fill="#8c1d33"/>');
  if (lv >= 5) { const c = lv >= 7 ? gold : '#cfd6de'; p.push(`<path d="M45 72 L48 78 M55 72 L52 78" stroke="${c}" stroke-width="1.3"/><ellipse cx="50" cy="80" rx="6" ry="3.8" fill="${c}" stroke="#8a8f96" stroke-width=".7"/><ellipse cx="50" cy="79.3" rx="3" ry="1.5" fill="#fff" opacity=".5"/>`); }
  if (lv >= 3) p.push('<path d="M80 63 L86 60" stroke="#4e1d47" stroke-width="3" stroke-linecap="round"/>',
    '<path d="M84 44 Q84 56 90 56 Q96 56 96 44 Z" fill="#a51f45" stroke="#ccc" stroke-width="1"/><path d="M84 44 L96 44" stroke="#ddd" stroke-width="1"/>',
    '<path d="M90 56 L90 66 M86 66 L94 66" stroke="#ccc" stroke-width="1.6" stroke-linecap="round"/>');
  return `<svg class="mascot ${cls}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${p.join('')}</svg>`;
}
function rankPill() {
  const L = levelOf(xpTotal());
  const el = $('#rank'); if (!el) return;
  el.innerHTML = `<span class="av">${mascot(L.lv, 34)}</span><span class="tx"><span class="lv">Lv.${L.lv}</span><span class="nm">${L.name}</span></span><i style="--p:${L.pct}%"></i>`;
  el.setAttribute('aria-label', `ソムリエランク Lv.${L.lv} ${L.name}。コレクションを開く`);
}
// 「今週の1本」の上に出す、ヴィノのひとこと
function mascotCard(ws) {
  const L = levelOf(xpTotal()), wk = ws.wk;
  let say;
  if (!ws.revealed) say = wk.guess ? `「${wk.guess.g}」に賭けたんだね。木曜の宝箱で答え合わせしよう!` : clueOpen(ws) < 3 ? '手がかりから、今週のぶどうを推理してみよう!' : 'あしたの朝、宝箱が届くよ。楽しみだね!';
  else if (!wk.opened && wk.status !== 'bought') say = '宝箱が届いてるよ!さっそく開けてみよう';
  else if (wk.status !== 'bought') say = '土曜までに手に入れよう。お店になかったら棚の写真を見せてね';
  else say = L.next ? `あと ${(L.next - L.xp).toLocaleString()} pt で「${L.nextName}」に成長できるよ!` : '最高ランクだよ。いつもありがとう!';
  return `<button class="mascotcard" data-act="go" data-v="notes" aria-label="ソムリエランク Lv.${L.lv} ${L.name}。コレクションを開く">
    <span class="mc-av">${mascot(L.lv, 72, 'bob')}</span>
    <span class="mc-body"><span class="mc-top"><span class="mc-lv">Lv.${L.lv}</span><b>${L.name}</b><span class="mc-name">${MASCOT}</span></span>
      <span class="bubble">${esc(say)}</span>
      <span class="mc-bar"><i style="width:${L.pct}%"></i></span></span></button>`;
}
function rankCard() {
  const L = levelOf(xpTotal());
  return `<section class="card rankcard"><div class="eyebrow">ソムリエランク</div>
    <div class="rankhead">${mascot(L.lv, 92, 'bob')}<div><div class="lvbig">Lv.${L.lv}</div><h2>${L.name}</h2><div class="muted small">${L.xp.toLocaleString()} pt${L.next ? ` ・ あと ${(L.next - L.xp).toLocaleString()} pt で「${L.nextName}」` : ' ・ 最高ランクです'}</div></div></div>
    <div class="progress" role="img" aria-label="次のランクまで${L.pct}%"><i style="width:${L.pct}%"></i></div>
    <h3 class="sub">${MASCOT}の成長</h3>
    <div class="evo">${LEVELS.map(([, n], i) => `<div class="evo-step ${i + 1 === L.lv ? 'now' : ''} ${i + 1 > L.lv ? 'yet' : ''}" title="${i + 1 > L.lv ? `Lv.${i + 1}` : `Lv.${i + 1} ${n}`}">${mascot(i + 1, 40, i + 1 > L.lv ? 'sil' : '')}<span>${i + 1 > L.lv ? '？' : `Lv.${i + 1}`}</span></div>`).join('')}</div>
    <p class="muted small" style="margin:6px 0 0">ランクが上がるたびに${MASCOT}が成長します。${L.lv < LEVELS.length ? `次は「${EVOLVE[L.lv]}」…?` : ''}</p>
    <details class="howxp"><summary>ポイントのもらい方</summary><ul>${XP_RULES.map(([i, t, p]) => `<li><span aria-hidden="true">${i}</span>${t}<b>${p}</b></li>`).join('')}</ul></details></section>`;
}
const fxOn = () => S.settings.fx !== false;
function xpPop(n) {
  if (!fxOn()) return;
  const host = $('#rank'), r = host && host.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'xppop'; el.textContent = `+${n} pt`;
  if (r && r.width) { el.style.left = `${r.left + r.width / 2}px`; el.style.top = `${r.bottom + 4}px`; }
  document.body.append(el); setTimeout(() => el.remove(), 1600);
}
function confetti(n = 36) {
  if (!fxOn() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const colors = ['#d6b25e', '#7b1e3a', '#f3e9e6', '#c98aa0', '#e8c76f'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * .4}s;animation-duration:${1.6 + Math.random() * 1.2}s;--dx:${(Math.random() - .5) * 120}px;--rot:${Math.random() * 720 - 360}deg`;
    box.append(p);
  }
  document.body.append(box); setTimeout(() => box.remove(), 3400);
}
function levelUp(L) {
  if (!fxOn()) { toast(`🎉 ランクアップ! Lv.${L.lv}「${L.name}」に。${MASCOT}が${EVOLVE[L.lv - 1]}`); return; }
  const el = document.createElement('div');
  el.className = 'lvup'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="lvup-card"><div class="eyebrow">RANK UP</div>
    <div class="lvup-mascot">${mascot(L.lv, 132, 'evolve')}</div>
    <div class="lvbig">Lv.${L.lv}</div><h2>${L.name}</h2>
    <p style="margin:6px 0 0">${MASCOT}が成長した!<br><b>${EVOLVE[L.lv - 1]}</b></p>
    <p class="muted small">${L.next ? `次は「${L.nextName}」まで ${(L.next - L.xp).toLocaleString()} pt` : '最高ランクに到達しました'}</p><p class="muted small">タップで閉じる</p></div>`;
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  el.onclick = close; setTimeout(close, 4200);
  document.body.append(el); confetti(48);
}

// ───────── 推理(手がかりから、ぶどう品種を当てる) ─────────
const clueOpen = ws => Math.max(1, Math.min(3, 4 - Math.ceil((ws.reveal - ws.t) / 864e5)));
function guessOptions(ws, top) {
  const ans = grapeKey(top);
  let pool = [...new Set(WINES.filter(w => w.type === top.type).map(grapeKey))].filter(g => g !== ans);
  if (pool.length < 2) pool = [...new Set([...pool, ...WINES.map(grapeKey)])].filter(g => g !== ans);
  const wrong = pool.sort((a, b) => hash(ws.key + a) - hash(ws.key + b)).slice(0, 2);
  return [ans, ...wrong].sort((a, b) => hash(ws.key + 'o' + a) - hash(ws.key + 'o' + b));
}
// 宝箱を開けたときに答え合わせ
function settleGuess(ws, w) {
  const g = ws.wk.guess;
  if (g && g.ok === undefined && w) { g.ok = g.g === grapeKey(w); g.ans = grapeKey(w); }
}
// 公開前の手がかり(月〜水で1日1つずつ開く)
function clueCard(ws) {
  const top = (rank(ws).list[0] || {}).w;
  if (!top) return '';
  const open = clueOpen(ws);
  const clues = [['種類', `${TYPES[top.type]}ワイン`], ['産地', `${top.country}からやってくる`], ['ぶどう', `「${grapeKey(top)}」で造られている`]];
  const names = ['月曜', '火曜', '水曜'];
  return `<section class="card clues"><div class="eyebrow">宝の手がかり</div><h2>今週の宝物は…</h2>
    <ol>${clues.map(([k, v], i) => i < open
      ? `<li class="open"><span class="k">${k}</span>${esc(v)}</li>`
      : `<li><span class="k">${k}</span><span class="muted">${names[i]}に解放 🔒</span></li>`).join('')}</ol>
    ${quizBlock(ws, top, open)}
    <p class="muted small" style="margin:8px 0 0">週末の予定や天気を変えると、宝の中身が変わることがあります。</p></section>`;
}
function quizBlock(ws, top, open) {
  const g = ws.wk.guess;
  if (g) {
    const hint = open >= 3 ? (g.g === grapeKey(top) ? '🎯 水曜の手がかりと一致!' : '🤔 水曜の手がかりとは違うようです…') : '';
    return `<div class="quiz done"><div>🔍 あなたの推理: <b>${esc(g.g)}</b> <span class="muted small">(的中で +${g.pts} pt)</span></div>
      <div class="muted small">${hint} 木曜に宝箱を開けると答え合わせ</div></div>`;
  }
  if (open >= 3) return '<p class="muted small" style="margin:10px 0 0">🔍 推理の受付は火曜まででした。来週は月曜に挑戦してみてください。</p>';
  const pts = open === 1 ? 50 : 30;
  return `<div class="quiz"><div class="q">🔍 推理: 今週の宝物のぶどうは?<span class="pts">的中で +${pts} pt${open === 1 ? '(火曜は +30)' : ''}</span></div>
    <div class="chips">${guessOptions(ws, top).map(o => `<button class="chip" data-act="guess" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`;
}
// 宝箱の見た目は中身のレア度で変わる(木 / 銀 / 金)
const CHESTS = {
  wood: { body: '#7a4a24', lid: '#8f5a2c', band: '#5e3618', trim: '#d6b25e', title: '今週の宝物が届いています', line: '予算の中から、土曜までに手に入る1本を選びました。' },
  silver: { body: '#6f7c8c', lid: '#8d9aab', band: '#56616e', trim: '#eef3f8', title: '銀の宝箱が届いています', line: 'レアな宝物の予感…。土曜までに手に入る1本です。' },
  gold: { body: '#b0812a', lid: '#d1a03c', band: '#8a611a', trim: '#fff1b8', title: '金の宝箱が届いています!', line: 'めったに出ない「秘宝」の予感…!' },
};
const chestKind = w => ({ rare: 'silver', legend: 'gold' })[rarity(w)[1]] || 'wood';
function chestCard(ws, w) {
  const k = w ? chestKind(w) : 'wood', c = CHESTS[k];
  const stars = k === 'wood' ? '' : [[14, 22], [104, 18], [96, 60], [20, 66], [60, 10]].map(([x, y], i) => `<path class="spark" style="animation-delay:${i * .35}s" d="M${x} ${y - 5}l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z" fill="${c.trim}"/>`).join('');
  return `<section class="card chest chest-${k}">
    <svg viewBox="0 0 120 96" class="chest-svg" aria-hidden="true">
      <rect x="10" y="40" width="100" height="48" rx="6" fill="${c.body}"/><rect x="10" y="40" width="100" height="10" fill="${c.band}"/>
      <path d="M10 42 Q60 4 110 42 Z" fill="${c.lid}"/><rect x="54" y="38" width="12" height="18" rx="2" fill="${c.trim}"/>
      <rect x="10" y="40" width="100" height="4" fill="${c.trim}"/><rect x="26" y="44" width="6" height="44" fill="${c.trim}"/><rect x="88" y="44" width="6" height="44" fill="${c.trim}"/>${stars}
    </svg>
    <div class="eyebrow">${ws.day.getMonth() + 1}月${ws.day.getDate()}日 木曜の朝</div>
    <h2>${c.title}</h2>
    <p class="muted">${c.line}</p>
    ${ws.wk.guess ? `<p class="small" style="margin:0 0 4px">🔍 あなたの推理「${esc(ws.wk.guess.g)}」の答え合わせも、開けたときに。</p>` : ''}
    <div class="btns"><button class="btn" data-act="open">宝箱を開ける</button></div></section>`;
}
let justOpened = false;
function openChest(ws) {
  const top = (pickFor(ws).top || {}).w;
  settleGuess(ws, top);
  if (!top) return;
  const k = chestKind(top);
  if (k !== 'wood') setTimeout(() => confetti(k === 'gold' ? 70 : 36), 350);
  const g = ws.wk.guess;
  if (g && g.ok) setTimeout(() => toast(`🎯 推理的中!ぶどうは「${g.ans}」でした`), 1400);
  else if (g) setTimeout(() => toast(`答えは「${g.ans}」でした。来週また挑戦!`), 1400);
}

// ───────── 画面: 今週の1本 ─────────
let tab = 'home';
function render() {
  const view = $('#view');
  const t = now();
  $('#today').textContent = `${t.getMonth() + 1}月${t.getDate()}日(${WD[t.getDay()]})`;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.body.classList.toggle('on-home', tab === 'home');
  view.innerHTML = ({ home: viewHome, notes: viewNotes, book: viewBook, settings: viewSettings })[tab]();
  rankPill();
}

function planCard(ws) {
  if (S.plan.week !== ws.key) { S.plan = { week: ws.key, food: [], occasion: S.plan.occasion || 'relax' }; persist(); }
  const p = S.plan;
  return `<section class="card">
    <h2>今週末の予定</h2>
    <div class="field" style="margin-top:0"><span class="lbl">何を食べる?(いくつでも)</span>
      <div class="chips">${Object.entries(FOODS).map(([k, v]) => `<button class="chip ${p.food.includes(k) ? 'on' : ''}" data-act="food" data-v="${k}" aria-pressed="${p.food.includes(k)}">${v}</button>`).join('')}</div></div>
    <div class="field"><span class="lbl">どんな週末?</span>
      <div class="chips">${Object.entries(OCCASIONS).map(([k, v]) => `<button class="chip ${p.occasion === k ? 'on' : ''}" data-act="occasion" data-v="${k}" aria-pressed="${p.occasion === k}">${v}</button>`).join('')}</div></div>
  </section>`;
}

function viewHome() {
  const ws = weekState();
  const st = S.settings;
  const reviewCard = reviewPrompt(ws);

  if (!ws.revealed) {
    const ms = ws.reveal - ws.t, dH = Math.floor(ms / 36e5), days = Math.floor(dH / 24), hrs = dH % 24, mins = Math.floor(ms % 36e5 / 6e4);
    return `${sceneCard(ws)}${mascotCard(ws)}<section class="card locked">
        <div class="big" aria-hidden="true">🍷</div>
        <div class="eyebrow">宝箱が届くまで</div>
        <div class="count">${days ? `${days}日 ` : ''}${hrs}時間 ${mins}分後</div>
        <p class="muted">${ws.day.getMonth() + 1}月${ws.day.getDate()}日(木)${st.hour}:00 に、土曜に手に入る1本をお届けします。<br>予算 ${yen(st.min)}〜${yen(st.max)}</p>
        <div class="btns"><button class="btn ghost" data-act="peek">待ちきれないので宝箱を開ける</button></div>
      </section>${clueCard(ws)}${reviewCard}${planCard(ws)}${triviaCard(ws)}`;
  }

  const r = pickFor(ws);
  const wx = r.wx, sky = skyOf(wx.code);
  const wxLine = `<p class="muted small" style="margin:0 2px 10px">${sky ? `${sky[0]} 土曜の${wx.place}: ${sky[1]}・最高${wx.tmax}℃` : `🗓️ ${wx.place}: ${EMBED ? 'この画面では天気予報を取得できないため' : '予報が取れないため'}、季節の目安(最高${wx.tmax}℃前後)で選んでいます`}</p>`;

  if (!r.top) {
    const msg = r.reason === 'budget'
      ? `予算 ${yen(st.min)}〜${yen(st.max)} に入るワインがありません。`
      : `予算内のワインは${r.inBudget}本ありますが、今から土曜までに確実に手に入るルートがありません。`;
    return `${sceneCard(ws)}${wxLine}<section class="card"><h2>条件に合う1本が見つかりません</h2><p>${msg}</p>
      <p class="muted">価格帯を広げるか、買い方(入手ルート)を増やしてみてください。${ws.wk.skipped.length ? '「売り切れ」「別の1本」で外した候補を戻すこともできます。' : ''}</p>
      <div class="btns"><button class="btn" data-act="go" data-v="settings">設定を開く</button>${ws.wk.skipped.length ? '<button class="btn ghost" data-act="unskip">外した候補を戻す</button>' : ''}</div></section>${planCard(ws)}`;
  }

  if (!ws.wk.opened && ws.wk.status !== 'bought') return `${sceneCard(ws)}${mascotCard(ws)}${wxLine}${chestCard(ws, r.top.w)}${reviewCard}${planCard(ws)}${triviaCard(ws)}`;
  const { w, why } = r.top, bought = ws.wk.status === 'bought';
  const pct = matchPct(r.top.s);
  const unveil = justOpened ? 'unveil' : ''; justOpened = false;
  const isNew = !discovered().has(w.id);
  const pair = w.foods.map(f => FOODS[f]).slice(0, 3).join('、');
  return `${sceneCard(ws)}${mascotCard(ws)}${wxLine}
  <section class="card hero ${unveil}">
    <div class="hero-head">
      ${bottle(w.type)}
      <div>
        <div class="eyebrow">${ws.day.getMonth() + 1}月${ws.day.getDate()}日の週の宝物</div>
        <div class="rar-line">${rarBadge(w)}${isNew ? '<span class="newmark">未発見</span>' : '<span class="muted small">発見済み</span>'}${guessLine(ws)}</div>
        <h2>${esc(w.name)}</h2>
        <div class="meta">${esc(w.producer)}<br>${esc(w.country)}・${esc(w.region)}</div>
        <div class="meta"><span class="badge">${TYPES[w.type]}</span> ${esc(w.grape)}</div>
        <div class="price">${yen(w.price)} <small>前後(参考価格・税込)</small></div>
        <div class="match">相性 <b>${pct}</b>%</div>
      </div>
    </div>
    <div class="hero-body">
      <p class="desc">${esc(w.desc)}</p>
      ${bars(w)}
      <h2>この1本を選んだ理由</h2>
      <ul class="why">${why.map(x => `<li>${esc(x)}</li>`).join('') || '<li>予算と入手ルートの条件を満たす中で、総合点がいちばん高い1本です</li>'}
        <li>予算 ${yen(st.min)}〜${yen(st.max)} の範囲内</li></ul>
      <div class="facts">
        <div class="fact">飲みごろ温度<b>${w.temp}</b></div>
        <div class="fact">グラス<b>${glassOf(w)}</b></div>
        <div class="fact">準備<b>${serveTips(w)}</b></div>
        <div class="fact">合う料理<b>${pair}</b></div>
      </div>
      <div class="btns">
        <button class="iconbtn ${S.fav.includes(w.id) ? 'on' : ''}" data-act="fav" data-v="${w.id}" aria-label="お気に入り" aria-pressed="${S.fav.includes(w.id)}">♥</button>
        <button class="btn plain sm" data-act="share" data-v="${w.id}">${EMBED ? '文面をコピー' : '共有する'}</button>
        ${bought ? '' : `<button class="btn plain sm" data-act="skip" data-v="${w.id}">別の1本にする</button>`}
      </div>
    </div>
  </section>
  ${getCard(ws, r)}
  ${bought ? '' : altCard(r)}
  ${reviewCard}${planCard(ws)}${triviaCard(ws)}`;
}

function guessLine(ws) {
  const g = ws.wk.guess;
  if (!g || g.ok === undefined) return '';
  return g.ok ? `<span class="guess ok">🎯 推理的中 +${g.pts} pt</span>` : `<span class="guess">推理「${esc(g.g)}」は惜しくもハズレ</span>`;
}
function getCard(ws, r) {
  const { w, routes } = r.top, L = links(w), st = S.settings;
  if (ws.wk.status === 'bought') {
    return `<section class="card"><h2>入手プラン</h2><p class="status-ok">✓ 手配済み${ws.wk.sub ? `(代わりに「${esc(ws.wk.sub.name)}」)` : ''}。よい週末を!</p>
      <p class="muted">飲んだら感想を記録すると、次回からの提案があなた好みに近づきます。</p>
      <div class="btns"><button class="btn" data-act="note" data-v="${w.id}" data-week="${ws.key}">飲んだ感想を記録する</button><button class="btn plain" data-act="unbuy">手配を取り消す</button></div></section>`;
  }
  const cutoff = atHour(ws.day, st.cutoff), onlineLive = r.live.includes('online');
  const wantsOnline = st.channels.includes('online');
  let dl = '';
  if (wantsOnline && onlineLive) {
    const m = Math.max(0, Math.round((cutoff - ws.t) / 6e4));
    dl = `<div class="deadline">📦 ネット注文は<b>木曜${st.cutoff}:00まで</b>(あと${Math.floor(m / 60)}時間${m % 60}分)。過ぎたら自動的に店頭で買えるワインに切り替えます。</div>`;
  } else if (wantsOnline) {
    dl = `<div class="deadline late">ネット注文の締切(木曜${st.cutoff}:00)を過ぎたため、店頭で買えるワインだけから選んでいます。</div>`;
  }
  const rows = routes.map(c => {
    const ch = CHANNELS[c];
    const a = c === 'online'
      ? `<a href="${L.amazon}" target="_blank" rel="noopener">Amazonで探す</a><a href="${L.rakuten}" target="_blank" rel="noopener">楽天で探す</a>`
      : `<a href="${L.map(c === 'super' ? 'スーパー' : c === 'conv' ? 'コンビニ' : 'ワイン 販売店')}" target="_blank" rel="noopener">近くの店を地図で探す</a>`;
    return `<div class="route"><div class="ico" aria-hidden="true">${ch.ico}</div><div><div class="t">${ch.name}</div><div class="muted small">${ch.hint}</div>${a}</div></div>`;
  }).join('');
  const sure = routes.length >= 3 ? '◎ とても手に入りやすい' : routes.length === 2 ? '○ 手に入りやすい' : '△ ルートは1つ';
  return `<section class="card"><h2>土曜までの入手プラン <span class="badge">${sure}</span></h2>
    ${dl}${rows}${myStoresBlock(w)}${shelfBlock(ws)}
    <div class="btns"><button class="btn" data-act="buy" data-v="${w.id}">買えた・注文した</button><button class="btn ghost" data-act="soldout" data-v="${w.id}">売り切れだった</button></div>
    <p class="note">在庫はリアルタイムでは確認していません。全国で広く流通している定番銘柄だけを候補にし、売り切れのときは「売り切れだった」を押すと、すぐ買える次の1本に切り替えます。</p>
  </section>`;
}
function myStoresBlock(w) {
  if (!S.stores.length) {
    return `<div class="route"><div class="ico" aria-hidden="true">🏬</div><div><div class="t">いつものお店</div>
      <div class="muted small">よく行くお店を登録すると、そのお店にあったかどうかを記録でき、見つかったワインを優先して勧めます。</div>
      <button class="linkbtn" data-act="go" data-v="settings">お店を登録する</button></div></div>`;
  }
  return `<div class="mystores"><div class="t">いつものお店にあった?</div>${S.stores.map(st => {
    const rec = stockAt(st, w.id);
    const state = !rec ? '<span class="muted">未確認</span>' : rec.ok ? `<span class="status-ok">✓ あった(${rec.date.slice(5).replace('-', '/')})</span>` : `<span class="ng">✕ なかった(${rec.date.slice(5).replace('-', '/')})</span>`;
    return `<div class="storerow"><div class="grow"><div class="nm">🏬 ${esc(st.name)}</div><div class="small">${state} ・ <a href="${links(w).map(st.name)}" target="_blank" rel="noopener">地図</a></div></div>
      <button class="btn sm ${rec && rec.ok ? '' : 'plain'}" data-act="stock" data-v="${st.id}" data-w="${w.id}" data-ok="1" aria-pressed="${!!(rec && rec.ok)}">あった</button>
      <button class="btn sm ${rec && !rec.ok ? '' : 'plain'}" data-act="stock" data-v="${st.id}" data-w="${w.id}" data-ok="0" aria-pressed="${!!(rec && !rec.ok)}">なかった</button></div>`;
  }).join('')}</div>`;
}
// ───────── 棚の写真から代わりを探す ─────────
function shelfBlock(ws) {
  const sub = ws.wk.sub;
  const head = sub
    ? `<div class="t">棚から見つけた代わり</div><div class="small"><b>${esc(sub.name)}</b>${sub.price ? `(${esc(sub.price)})` : ''}</div><button class="linkbtn" data-act="subclear">メモを消す</button>`
    : `<div class="t">お店になかったら</div><div class="muted small">ワイン棚の写真を撮ると、その中から今週の1本にいちばん近い代わりを選びます。</div>`;
  return `<div class="route shelf"><div class="ico" aria-hidden="true">📷</div><div>${head}
    <div class="btns" style="margin-top:8px"><button class="btn sm" data-act="shelf">${sub ? '別の棚で探し直す' : '棚の写真から代わりを探す'}</button></div></div></div>`;
}
function shelfPrompt(ws, forJson) {
  const r = pickFor(ws), w = r.top.w, st = S.settings, t = st.taste;
  const foods = (S.plan.food.length ? S.plan.food : w.foods).map(f => FOODS[f]).filter(Boolean).join('、');
  const lines = [
    'これはスーパーや酒屋のワイン棚の写真です。週末に飲むワインの「代わりの1本」を、この写真に写っている中から選んでください。',
    `本来のおすすめ: ${w.name}(${w.producer}/${w.country}・${w.region}/${TYPES[w.type]}/${w.grape}/${yen(w.price)}前後)。${w.desc}`,
    `本来のおすすめの味わい(1〜5): ボディ${w.body}・甘み${w.sweet}・酸味${w.acid}${w.type === 'red' ? `・渋み${w.tannin}` : ''}`,
    `私の好み(1〜5): ボディ${t.body}・甘み${t.sweet}・酸味${t.acid}・渋み${t.tannin}`,
    `予算: ${yen(st.min)}〜${yen(st.max)}(税込)`,
    `合わせる料理: ${foods}`,
    `週末の気温の目安: 最高${r.wx.tmax}℃前後`,
    '選び方: 本来のおすすめと同じタイプ・近い味わいを最優先し、次に料理との相性と予算を見てください。値札が読める場合は値札の価格を使い、読めない場合は推測と分かるように書いてください。写真に写っていない銘柄は挙げないでください。',
  ];
  if (forJson) lines.push('JSONだけで答えてください。形式: {"seen":"写真から読み取れた棚の様子を1文","picks":[{"name":"ラベルや値札から読んだ名前","price":"値札の価格(例: 税込1,428円)","where":"棚の中の目印(例: 中段・紫のラベル)","why":"選んだ理由を1〜2文","tip":"飲み方の一言","box":[左,上,右,下]}]} boxはそのボトル1本が写っている範囲を写真の幅・高さに対する0〜1の割合で表したもの picksは良い順に最大3件。ワインが写っていなければpicksは空にしてseenで理由を書いてください。');
  else lines.push('いちばんのおすすめ1本と、次点を2本まで、値段・棚の目印・選んだ理由つきで短く教えてください。');
  return lines.join('\n');
}
let shelfCtl = null, shelfImages = false;
// 写真を Claude に見せられる画面か(claude.ai 上のみ)。ファイル選択はタップ直後に開く必要があるので先に調べておく
if (EMBED) cap('sample').then(sm => sm && sm.limits()).then(l => { shelfImages = !!(l && l.images); }).catch(() => {});
async function shelfAsk(file) {
  const dlg = $('#dlg'), ws = weekState();
  if (!pickFor(ws).top) return;
  shelfCtl = new AbortController();
  dlg.innerHTML = `<h2>棚の中を探しています…</h2><p class="muted small">写真から値札とラベルを読んで、今週の1本に近いワインを選んでいます。30秒ほどかかることがあります。</p>
    <div class="btns"><button type="button" class="btn plain" data-stop>やめる</button></div>`;
  dlg.onclose = () => shelfCtl && shelfCtl.abort();
  dlg.onclick = e => { if (e.target.closest('[data-stop]')) dlg.close(); };
  if (!dlg.open) dlg.showModal();
  const sample = await cap('sample');
  let res;
  try {
    if (!sample) throw { code: 'not_granted' };
    res = await sample.json(shelfPrompt(ws, true), { images: [file], signal: shelfCtl.signal });
  } catch (e) {
    if (e && e.code === 'cancelled') return;
    const msg = { not_granted: 'この画面ではClaudeに写真を見てもらえません。', images_unavailable: 'この画面では写真を送れません。', image_rejected: 'この写真は読み込めませんでした。別の写真で試してください。', rate_limited: '少し時間をおいてから、もう一度試してください。', invalid_json: 'うまく読み取れませんでした。棚に近づいて撮り直してみてください。' }[e && e.code] || 'うまくいきませんでした。もう一度試してください。';
    dlg.innerHTML = `<h2>代わりを選べませんでした</h2><p>${esc(msg)}</p><div class="btns"><button type="button" class="btn" data-close>閉じる</button></div>`;
    dlg.onclick = ev => { if (ev.target.closest('[data-close]')) dlg.close(); };
    return;
  }
  dlg.onclose = null;
  const picks = (res && Array.isArray(res.picks) ? res.picks : []).filter(p => p && p.name).slice(0, 3);
  const str = v => esc(String(v || '').slice(0, 200));
  dlg.innerHTML = `<h2>${picks.length ? '棚の中の宝物' : '代わりが見つかりませんでした'}</h2>
    ${res && res.seen ? `<p class="muted small" style="margin-top:0">${str(res.seen)}</p>` : ''}
    ${picks.map((p, i) => `<div class="shelfpick ${i ? '' : 'best'}"><div class="eyebrow">${i ? `次点${i}` : 'いちばんのおすすめ'}</div>
      <div class="nm">${str(p.name)}</div><div class="small">${p.price ? `💴 ${str(p.price)}` : ''}${p.where ? ` ・ 📍 ${str(p.where)}` : ''}</div>
      ${p.why ? `<p class="small" style="margin:6px 0 0">${str(p.why)}</p>` : ''}${p.tip ? `<p class="muted small" style="margin:4px 0 0">🍷 ${str(p.tip)}</p>` : ''}
      <button type="button" class="btn sm ${i ? 'plain' : ''}" data-pick="${i}" style="margin-top:8px">これにする</button></div>`).join('')}
    <p class="note">写真から読み取った内容なので、名前や値段は棚の表示で確かめてください。</p>
    <div class="btns"><button type="button" class="btn plain" data-close>閉じる</button></div>`;
  dlg.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if ('pick' in b.dataset) {
      const p = picks[+b.dataset.pick], ws2 = weekState(), top = pickFor(ws2).top;
      b.disabled = true;
      const before = snapshot();
      shrinkPhoto(file, p.box).catch(() => shrinkPhoto(file)).catch(() => null).then(img => {
        const old = (S.finds || []).find(x => x.week === ws2.key && x.id === (ws2.wk.sub || {}).find);
        if (old) { S.finds = S.finds.filter(x => x !== old); photoDel(old.id); }
        const f = addFind({ ...p, week: ws2.key, orig: top ? top.w.id : null }, img);
        ws2.wk.sub = { name: f.name, price: f.price, date: f.date, find: f.id };
        save(); toast('代わりの1本として、写真つきで図鑑に残しました'); dlg.close(); render(); celebrate(before);
      });
    } else if ('close' in b.dataset) dlg.close();
  };
}
function shelfHandoff() {
  // claude.ai 以外(ホーム画面のアプリ)では、依頼文をコピーして Claude アプリで写真と一緒に送ってもらう
  const dlg = $('#dlg');
  dlg.innerHTML = `<h2>棚の写真から代わりを探す</h2>
    <ol class="small" style="padding-left:1.2em;margin:0 0 8px"><li>下のボタンで依頼文をコピーして、Claude を開きます</li><li>依頼文を貼り付けて、ワイン棚の写真を添付して送ります</li></ol>
    <p class="muted small" style="margin:0">今週の1本・好み・予算・料理が依頼文に入っています。</p>
    <div class="btns"><button type="button" class="btn plain" data-close>やめる</button><a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener" data-copy>コピーして Claude を開く</a></div>`;
  dlg.onclose = null;
  dlg.onclick = e => {
    if (e.target.closest('[data-close]')) dlg.close();
    else if (e.target.closest('[data-copy]')) {
      navigator.clipboard.writeText(shelfPrompt(weekState(), false)).then(() => toast('依頼文をコピーしました。写真と一緒に送ってください')).catch(() => toast('コピーできませんでした'));
      setTimeout(() => dlg.open && dlg.close(), 300);
    }
  };
  dlg.showModal();
}

function altCard(r) {
  if (!r.alts.length) return '';
  return `<section class="card"><h2>ほかの候補</h2><div class="alts">${r.alts.map(a => `
    <button class="alt" data-act="choose" data-v="${a.w.id}">
      <span class="eyebrow">${a.tag}</span>
      <div class="nm"><span class="dot ${a.w.type}"></span>${esc(a.w.name)}</div>
      <div class="muted small">${esc(a.w.country)}・${TYPES[a.w.type]}・${yen(a.w.price)}・相性${matchPct(a.s)}%</div>
    </button>`).join('')}</div><p class="muted small" style="margin:8px 0 0">タップすると今週の1本を入れ替えます。</p></section>`;
}
function reviewPrompt(ws) {
  // 手配済みで未記録の直近の1本があれば、感想を聞く
  const prev = Object.entries(S.weeks).filter(([k, v]) => k < ws.key && v.status === 'bought' && v.id && byId[v.id] && !S.notes.some(n => n.week === k)).sort().pop();
  if (!prev) return '';
  const w = byId[prev[1].id];
  return `<section class="card"><div class="eyebrow">先週の1本</div><h2>${esc(w.name)}、どうでしたか?</h2>
    <div class="btns"><button class="btn" data-act="note" data-v="${w.id}" data-week="${prev[0]}">感想を記録する</button><button class="btn plain" data-act="noreview" data-v="${prev[0]}">今回は記録しない</button></div></section>`;
}
function triviaCard(ws) {
  const T = window.TRIVIA, i = Math.floor(hash('t' + ws.key) * T.length) % T.length;
  return `<section class="card"><div class="eyebrow">今週のひとくちメモ</div><p style="margin:6px 0 0">${T[i]}</p></section>`;
}

// ───────── 画面: ノート ─────────
function collectionCard() {
  const d = discovered(), got = earned(d);
  const countries = new Set([...d].map(id => byId[id].country));
  const pct = Math.round(d.size / WINES.length * 100);
  const order = [...WINES].sort((a, b) => ['red', 'white', 'sparkling', 'rose'].indexOf(a.type) - ['red', 'white', 'sparkling', 'rose'].indexOf(b.type) || a.price - b.price);
  return `<section class="card"><div class="eyebrow">宝物コレクション</div><h2>${d.size} / ${WINES.length} 本を発見</h2>
    <div class="progress" role="img" aria-label="${pct}%"><i style="width:${pct}%"></i></div>
    <div class="tiles">${order.map(w => d.has(w.id)
      ? `<div class="tile found ${rarity(w)[1]}" title="${esc(w.name)}"><span class="dot ${w.type}"></span><span>${esc(w.name.split(' ')[0])}</span></div>`
      : `<div class="tile" title="未発見の${TYPES[w.type]}ワイン"><span class="dot ${w.type}" style="opacity:.35"></span><span class="muted">？</span></div>`).join('')}</div>
    <h3 class="sub">旅した国 ${countries.size} / ${COUNTRIES.length}</h3>
    <div class="chips">${COUNTRIES.map(c => `<span class="chip static ${countries.has(c) ? 'on' : ''}">${esc(c)}</span>`).join('')}</div>
    <h3 class="sub">称号 ${got.length} / ${BADGES.length}</h3>
    <div class="badges">${BADGES.map(([k, name, how]) => `<div class="badge2 ${got.includes(k) ? 'got' : ''}"><b>${got.includes(k) ? '🏅' : '🔒'} ${name}</b><span>${how}</span></div>`).join('')}</div>
    <p class="muted small" style="margin:10px 0 0">「買えた・注文した」「感想の記録」「いつものお店であった」で宝物を発見したことになります。</p></section>`;
}
function viewNotes() {
  const N = S.notes;
  if (!N.length) return `${rankCard()}${collectionCard()}<section class="card"><h2>テイスティングノート</h2><p class="muted">まだ記録がありません。飲んだワインに★をつけると、好みを学習して次の提案に活かします。</p>
    <div class="btns"><button class="btn ghost" data-act="go" data-v="book">図鑑から記録する</button></div></section>`;
  const ws = N.map(n => byId[n.id]).filter(Boolean);
  const avg = (N.reduce((a, n) => a + n.rating, 0) / N.length).toFixed(1);
  const spend = ws.reduce((a, w) => a + w.price, 0);
  const cnt = {}; ws.forEach(w => cnt[w.type] = (cnt[w.type] || 0) + 1);
  const mix = Object.keys(TYPES).filter(k => cnt[k]).map(k => `<i class="${k}" style="width:${cnt[k] / ws.length * 100}%" title="${TYPES[k]} ${cnt[k]}本"></i>`).join('');
  const liked = {}; N.forEach(n => { const w = byId[n.id]; if (w && n.rating >= 4) liked[grapeKey(w)] = (liked[grapeKey(w)] || 0) + 1; });
  const topG = Object.entries(liked).sort((a, b) => b[1] - a[1])[0];
  return `${rankCard()}${collectionCard()}<section class="card"><h2>これまでの記録</h2>
    <div class="stats"><div class="stat"><b>${N.length}</b><span>本</span></div><div class="stat"><b>★${avg}</b><span>平均評価</span></div><div class="stat"><b>${yen(spend)}</b><span>合計(参考価格)</span></div></div>
    <div class="mix" role="img" aria-label="タイプの内訳">${mix}</div>
    <p class="muted small" style="margin:8px 0 0">${Object.keys(TYPES).filter(k => cnt[k]).map(k => `<span class="dot ${k}"></span>${TYPES[k]} ${cnt[k]}本`).join(' ')}${topG ? `<br>高評価が多い品種: <b>${esc(topG[0])}</b>` : ''}</p>
  </section>
  <section class="card"><h2>ノート</h2>${N.map((n, i) => { const w = byId[n.id]; if (!w) return ''; return `
    <div class="row"><div class="grow"><div class="nm"><span class="dot ${w.type}"></span>${esc(w.name)}</div>
      <div class="stars" aria-label="5段階中${n.rating}">${stars(n.rating)}</div>
      ${n.memo ? `<div class="small">${esc(n.memo)}</div>` : ''}<div class="muted small">${n.date}</div></div>
      <button class="iconbtn" data-act="delnote" data-v="${i}" aria-label="この記録を削除">🗑</button></div>`; }).join('')}</section>`;
}

// ───────── 画面: 図鑑 ─────────
let bookFilter = 'all', bookBudget = false;
function viewBook() {
  const ws = weekState(), live = liveChannels(ws), st = S.settings, found = discovered();
  let list = WINES.filter(w => bookFilter === 'all' ? true : bookFilter === 'fav' ? S.fav.includes(w.id) : w.type === bookFilter);
  if (bookBudget) list = list.filter(w => w.price >= st.min && w.price <= st.max);
  list = [...list].sort((a, b) => a.price - b.price);
  const f = (k, label) => `<button class="chip ${bookFilter === k ? 'on' : ''}" data-act="bfilter" data-v="${k}" aria-pressed="${bookFilter === k}">${label}</button>`;
  return `${findsCard()}<section class="card"><h2>ワイン図鑑 <span class="muted small">全${WINES.length}本</span></h2>
    <div class="chips">${f('all', 'すべて')}${Object.entries(TYPES).map(([k, v]) => f(k, v)).join('')}${f('fav', '♥')}
      <button class="chip ${bookBudget ? 'on' : ''}" data-act="bbudget" aria-pressed="${bookBudget}">予算内だけ</button></div>
    <div style="margin-top:8px">${list.map(w => {
      const ok = routesFor(w, live), ng = S.ng.includes(w.id), r = lastRating(w.id);
      return `<div class="row" ${ng ? 'style="opacity:.5"' : ''}><div class="grow">
        <div class="nm"><span class="dot ${w.type}"></span>${esc(w.name)}</div>
        <div class="small">${rarBadge(w)} ${found.has(w.id) ? '<span class="status-ok">💎 発見済み</span>' : ''}</div>
        <div class="muted small">${esc(w.producer)}・${esc(w.country)}・${esc(w.grape)}</div>
        <div class="small">${yen(w.price)}前後 ・ ${ok.length ? ok.map(c => CHANNELS[c].ico).join('') + ' 土曜に入手可' : '<span class="muted">あなたの買い方では入手ルートなし</span>'}${r ? ` ・ <span class="stars">${'★'.repeat(r)}</span>` : ''}</div>
        ${foundAt(w.id).length ? `<div class="small status-ok">🏬 ${foundAt(w.id).map(x => esc(x.name)).join('、')}にあった</div>` : ''}</div>
        <button class="iconbtn ${S.fav.includes(w.id) ? 'on' : ''}" data-act="fav" data-v="${w.id}" aria-label="お気に入り" aria-pressed="${S.fav.includes(w.id)}">♥</button>
        <button class="iconbtn" data-act="note" data-v="${w.id}" aria-label="感想を記録">✎</button>
        <button class="iconbtn ${ng ? 'on' : ''}" data-act="ng" data-v="${w.id}" aria-label="おすすめに出さない" aria-pressed="${ng}">🚫</button></div>`; }).join('') || '<p class="muted">該当するワインがありません。</p>'}</div>
    <p class="note">♥ お気に入り / ✎ 感想を記録 / 🚫 今後おすすめに出さない。価格は参考価格(税込の目安)で、お店や時期によって変わります。</p></section>`;
}

function findsCard() {
  const fs = S.finds || [];
  return `<section class="card"><h2>📷 棚で見つけたワイン ${fs.length ? `<span class="muted small">${fs.length}本</span>` : ''}</h2>
    ${fs.length ? `<div class="finds">${fs.map(f => `<button class="find" data-act="find" data-v="${f.id}">
      ${photos[f.id] ? `<img src="${photos[f.id]}" alt="" loading="lazy">` : '<span class="nophoto" aria-hidden="true">🍷</span>'}
      <span class="nm">${esc(f.name)}</span><span class="muted small">${f.date.slice(5).replace('-', '/')}${f.price ? ` ・ ${esc(f.price)}` : ''}</span></button>`).join('')}</div>`
      : '<p class="muted small" style="margin-top:0">お店の棚で見つけたワインを、写真と一緒に残せます。「棚の写真から代わりを探す」で選んだ1本も、ここに自動で入ります。</p>'}
    <div class="btns"><button class="btn ghost" data-act="findnew">＋ 写真で記録する</button></div></section>`;
}
function openFind(id) {
  const f = (S.finds || []).find(x => x.id === id); if (!f) return;
  const dlg = $('#dlg'), o = f.orig && byId[f.orig];
  dlg.innerHTML = `${photos[f.id] ? `<img class="findimg" src="${photos[f.id]}" alt="${esc(f.name)}の写真">` : ''}
    <h2 style="margin-top:8px">${esc(f.name)}</h2>
    <p class="small" style="margin:0">${f.date.replace(/-/g, '/')}${f.price ? ` ・ 💴 ${esc(f.price)}` : ''}${f.where ? ` ・ 📍 ${esc(f.where)}` : ''}</p>
    ${o ? `<p class="muted small" style="margin:6px 0 0">「${esc(o.name)}」の代わりに選んだ1本</p>` : ''}
    ${f.why ? `<p class="small" style="margin:8px 0 0">${esc(f.why)}</p>` : ''}
    <div class="field"><label for="findMemo">メモ・感想</label><textarea id="findMemo" rows="3" maxlength="200" placeholder="味の感想、合わせた料理など">${esc(f.memo || '')}</textarea></div>
    <div class="btns"><button type="button" class="btn plain" data-del>削除</button><button type="button" class="btn plain" data-close>閉じる</button><button type="button" class="btn" data-save>保存</button></div>`;
  dlg.onclose = null;
  dlg.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('save' in b.dataset) { f.memo = $('#findMemo').value.trim().slice(0, 200); save(); dlg.close(); toast('保存しました'); render(); }
    else if ('close' in b.dataset) dlg.close();
    else if ('del' in b.dataset) {
      dlg.close();
      if (await ask(`「${f.name}」の記録と写真を削除しますか?`, '削除する')) {
        S.finds = S.finds.filter(x => x !== f); photoDel(f.id);
        Object.values(S.weeks).forEach(v => { if (v.sub && v.sub.find === f.id) delete v.sub.find; });
        save(); render();
      }
    }
  };
  dlg.showModal();
}
function newFind() {
  const dlg = $('#dlg');
  let img = null;
  dlg.innerHTML = `<h2>棚で見つけたワインを記録</h2>
    <div class="findpick"><button type="button" class="btn ghost" data-photo>📷 写真を撮る・選ぶ</button><img id="findPrev" class="findimg" alt="" hidden></div>
    <div class="field"><label for="findName">名前</label><input id="findName" maxlength="80" placeholder="例: カッシェロ・デル・ディアブロ"></div>
    <div class="field"><label for="findPrice">値段</label><input id="findPrice" maxlength="40" placeholder="例: 税込1,428円"></div>
    <div class="field"><label for="findMemo2">メモ</label><textarea id="findMemo2" rows="2" maxlength="200" placeholder="お店、感想など"></textarea></div>
    <div class="btns"><button type="button" class="btn plain" data-close>やめる</button><button type="button" class="btn" data-save>記録する</button></div>`;
  const fi = $('#findFile');
  fi.onchange = async () => {
    const file = fi.files[0]; fi.value = ''; if (!file) return;
    try { img = await shrinkPhoto(file); const p = $('#findPrev'); p.src = img; p.hidden = false; } catch (e) { toast('写真を読み込めませんでした'); }
  };
  dlg.onclose = null;
  dlg.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('photo' in b.dataset) fi.click();
    else if ('close' in b.dataset) dlg.close();
    else if ('save' in b.dataset) {
      const name = $('#findName').value.trim();
      if (!name) { toast('名前を入れてください'); $('#findName').focus(); return; }
      const before = snapshot();
      addFind({ name, price: $('#findPrice').value.trim(), memo: $('#findMemo2').value.trim() }, img);
      save(); dlg.close(); celebrate(before); toast('図鑑に記録しました'); render();
    }
  };
  dlg.showModal();
}

// ───────── 画面: 設定 ─────────
function viewSettings() {
  const st = S.settings;
  const n = WINES.filter(w => w.price >= st.min && w.price <= st.max).length;
  const seg = (name, val, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button class="${val === v ? 'on' : ''}" data-act="seg" data-k="${name}" data-v="${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
  const sl = (k, lo, hi) => `<div class="slider"><span>${lo}</span><input type="range" min="1" max="5" step="1" value="${st.taste[k]}" data-taste="${k}" aria-label="${lo}から${hi}"><span style="text-align:right">${hi}</span></div>`;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  return `
  <section class="card"><h2>予算(1本あたり)</h2>
    <div class="range2"><input type="number" inputmode="numeric" min="0" step="100" value="${st.min}" data-set="min" aria-label="下限(円)"><span>〜</span><input type="number" inputmode="numeric" min="0" step="100" value="${st.max}" data-set="max" aria-label="上限(円)"></div>
    <div class="chips" style="margin-top:10px">${PRESETS.map(([a, b]) => `<button class="chip ${st.min === a && st.max === b ? 'on' : ''}" data-act="preset" data-v="${a},${b}">${a ? yen(a) : ''}〜${yen(b)}</button>`).join('')}</div>
    <p class="muted small" style="margin:10px 0 0">この価格帯の候補: <b>${n}本</b></p></section>

  <section class="card"><h2>買い方(土曜までの入手ルート)</h2>
    <p class="muted small" style="margin-top:0">ここで選んだルートで土曜までに手に入るワインだけをおすすめします。</p>
    <div class="chips">${Object.entries(CHANNELS).map(([k, c]) => `<button class="chip ${st.channels.includes(k) ? 'on' : ''}" data-act="channel" data-v="${k}" aria-pressed="${st.channels.includes(k)}">${c.ico} ${c.name}</button>`).join('')}</div>
    <div class="field"><label for="cutoff">ネット注文の締切(木曜)</label>
      <select id="cutoff" data-set="cutoff">${[9, 10, 11, 12, 13, 14, 15].map(h => `<option value="${h}" ${st.cutoff === h ? 'selected' : ''}>${h}:00 まで</option>`).join('')}</select>
      <p class="muted small" style="margin:6px 0 0">この時刻を過ぎると、ネット通販でしか買えないワインは候補から外します。金曜の注文は日曜着になることが多いため、木曜のうちに注文する前提です。土曜に届くかはお住まいの地域とショップ次第なので、余裕のある時刻にしてください。</p></div>
    <div class="field typerow"><span class="lbl" style="margin:0">確実重視(店頭を含む2ルート以上の銘柄だけ)</span>${seg('sure', st.sure, [[false, 'オフ'], [true, 'オン']])}</div></section>

  <section class="card"><h2>いつものお店</h2>
    <p class="muted small" style="margin-top:0">よく行くお店を登録しておくと、提案された1本がそのお店にあったかを記録できます。見つかったワインは優先して勧め、ほかの買い方に関係なく候補に入れます。</p>
    ${S.stores.map(st => `<div class="row"><div class="grow"><div class="nm">🏬 ${esc(st.name)}</div><div class="muted small">記録 ${Object.keys((S.stock || {})[st.id] || {}).length}件</div></div>
      <button class="iconbtn" data-act="storedel" data-v="${st.id}" aria-label="${esc(st.name)}を削除">🗑</button></div>`).join('')}
    <div class="field"><label for="storeName">お店を追加</label>
      <div class="addrow"><input type="text" id="storeName" maxlength="40" placeholder="例: カルディ ○○店" autocomplete="off"><button class="btn sm" data-act="storeadd">追加</button></div>
      <div class="chips" style="margin-top:8px">${['カルディ', '成城石井', 'やまや', 'イオン', 'イトーヨーカドー', 'カクヤス'].map(c => `<button class="chip" data-act="storechain" data-v="${c}">${c}</button>`).join('')}</div>
      <p class="muted small" style="margin:6px 0 0">チェーン名を押してから、店名(○○店)を書き足してください。地図ではこの名前で検索します。</p></div></section>

  <section class="card"><h2>好みのタイプ</h2>
    ${Object.entries(TYPES).map(([k, v]) => `<div class="typerow"><span><span class="dot ${k}"></span>${v}</span>${seg('type.' + k, st.types[k], [[0, '飲まない'], [1, 'ふつう'], [2, '好き']])}</div>`).join('')}
    <div class="field"><span class="lbl">味わいの好み</span>
      ${sl('body', '軽め', '重め')}${sl('sweet', '辛口', '甘口')}${sl('acid', 'まろやか', '酸しっかり')}${sl('tannin', '渋み弱', '渋み強')}</div>
    <div class="field typerow"><span class="lbl" style="margin:0">冒険度(未体験の品種・産地)</span>${seg('adventure', st.adventure, [[0, '定番'], [1, 'ほどほど'], [2, '冒険']])}</div></section>

  <section class="card"><h2>地域(週末の天気に使います)</h2>
    <select data-set="city" aria-label="地域">${Object.entries(CITIES).map(([k, c]) => `<option value="${k}" ${st.city === k ? 'selected' : ''}>${c[0]}</option>`).join('')}<option value="here" ${st.city === 'here' ? 'selected' : ''}>現在地</option></select>
    ${EMBED ? '<p class="muted small" style="margin:8px 0 0">この画面(claude.ai 上)では外部の天気予報を取得できないため、季節の目安の気温で選びます。</p>'
      : '<div class="btns"><button class="btn plain sm" data-act="geo">現在地を使う</button></div><p class="muted small" style="margin:8px 0 0">天気は Open-Meteo の予報を使います。送るのは緯度・経度だけです。</p>'}</section>

  <section class="card"><h2>木曜朝のお知らせ</h2>
    <div class="field" style="margin-top:0"><label for="hour">おすすめを公開する時刻(木曜)</label>
      <select id="hour" data-set="hour">${[5, 6, 7, 8, 9, 10].map(h => `<option value="${h}" ${st.hour === h ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
    <div class="btns"><button class="btn" data-act="ics">カレンダーに毎週木曜の予定を追加</button>
      ${EMBED ? '' : `<button class="btn ghost" data-act="notify">${perm === 'granted' ? '通知はオンです(テスト送信)' : 'ブラウザ通知を許可する'}</button>`}</div>
    <p class="note">${EMBED ? `このアプリからプッシュ通知は送れません。「カレンダーに追加」で保存したファイルを開くと、毎週木曜${st.hour}:00にリマインドが出ます。`
      : `このアプリはサーバーを持たないため、アプリを閉じている間のプッシュ通知は送れません。確実に気づくには「カレンダーに追加」がおすすめです(木曜${st.hour}:00にリマインドが出ます)。ブラウザ通知は、木曜にアプリを開いたときに表示します。`}</p></section>

  <section class="card"><h2>トップの写真</h2>
    <p class="muted small" style="margin-top:0">「今週の1本」のいちばん上に表示する写真です。レストランのテーブルやお気に入りの1枚をどうぞ。写真はこの端末にだけ保存されます。</p>
    <div class="btns"><button class="btn" data-act="heropick">${heroImg && heroImg !== DEFAULT_HERO ? '写真を変える' : '写真を選ぶ'}</button>
      ${heroImg && heroImg !== DEFAULT_HERO ? '<button class="btn plain" data-act="heroclear">写真を外す</button>' : ''}</div>
    <input type="file" id="heroFile" accept="image/*" hidden></section>

  <section class="card"><h2>演出</h2>
    <p class="muted small" style="margin-top:0">ポイント獲得の表示、ランクアップや宝箱を開けたときの紙吹雪です。</p>
    <div class="btns"><button class="btn ${fxOn() ? '' : 'plain'}" data-act="fx" aria-pressed="${fxOn()}">${fxOn() ? '演出はオンです' : '演出はオフです'}</button></div>
    <p class="note">オフにしても、ランクやポイントは今まで通り貯まります。</p></section>

  <section class="card"><h2>データ</h2>
    <p class="muted small" style="margin-top:0">${EMBED ? '設定と記録はあなたの Claude アカウントに保存され、スマホとPCで共通です(保存できないときはこの端末のブラウザに残ります)。' : '設定と記録はこの端末のブラウザにだけ保存されます。'}</p>
    <div class="btns"><button class="btn plain" data-act="export">書き出す</button><button class="btn plain" data-act="import">読み込む</button><button class="btn plain" data-act="reset">すべて消去</button></div>
    <input type="file" id="importFile" accept="application/json" hidden></section>`;
}

// ───────── 確認ダイアログ ─────────
function ask(msg, okLabel) {
  return new Promise(res => {
    const dlg = $('#dlg');
    dlg.innerHTML = `<p style="margin:0 0 4px">${esc(msg)}</p><div class="btns"><button type="button" class="btn plain" data-no>やめる</button><button type="button" class="btn" data-yes>${esc(okLabel)}</button></div>`;
    let done = false;
    const fin = v => { if (done) return; done = true; dlg.onclick = null; dlg.onclose = null; if (dlg.open) dlg.close(); res(v); };
    dlg.onclick = e => { const b = e.target.closest('button'); if (b) fin('yes' in b.dataset); };
    dlg.onclose = () => fin(false);
    dlg.showModal();
  });
}

// ───────── 記録ダイアログ ─────────
function openNote(id, week) {
  const w = byId[id], dlg = $('#dlg');
  let rating = lastRating(id) || 0;
  dlg.innerHTML = `<form method="dialog"><h2>${esc(w.name)}</h2><p class="muted small" style="margin:0">感想を記録すると、次回からの提案に反映されます。</p>
    <div class="starpick" role="radiogroup" aria-label="評価">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-star="${i}" role="radio" aria-checked="false" aria-label="星${i}つ">★</button>`).join('')}</div>
    <textarea rows="3" placeholder="ひとことメモ(任意) 例: 鍋に合った。もう少し軽くてもいい" aria-label="メモ"></textarea>
    <div class="btns"><button type="button" class="btn plain" data-close>やめる</button><button type="button" class="btn" data-save>記録する</button></div></form>`;
  const paint = () => dlg.querySelectorAll('[data-star]').forEach(b => { const on = +b.dataset.star <= rating; b.classList.toggle('on', on); b.setAttribute('aria-checked', +b.dataset.star === rating); });
  paint();
  dlg.onclose = null;
  dlg.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.star) { rating = +b.dataset.star; paint(); }
    else if ('close' in b.dataset) dlg.close();
    else if ('save' in b.dataset) {
      if (!rating) { toast('★の数を選んでください'); return; }
      const before = snapshot();
      S.notes.unshift({ id, date: ymd(now()), rating, memo: $('textarea', dlg).value.trim().slice(0, 200), week: week || null });
      celebrate(before); save(); dlg.close(); toast(rating >= 4 ? '記録しました。似たタイプを優先します' : rating <= 2 ? '記録しました。このタイプは控えめにします' : '記録しました'); render();
    }
  };
  dlg.showModal();
}

// ───────── 通知・カレンダー ─────────
async function notifyNow(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) await reg.showNotification(title, { body, icon: 'icon.svg', tag: 'weekly-pick' });
    else new Notification(title, { body, icon: 'icon.svg' });
    return true;
  } catch (e) { return false; }
}
async function pickDayNotify() {
  const ws = weekState();
  if (ws.t.getDay() !== PICK_DAY || ws.t < ws.reveal || ws.wk.notified) return;
  const r = pickFor(ws); if (!r.top) return;
  if (await notifyNow('今週の1本が決まりました 🍷', `${r.top.w.name}(${yen(r.top.w.price)}前後)`)) { ws.wk.notified = true; persist(); }
}
async function downloadICS() {
  const h = S.settings.hour, t = now();
  let d = targetDay(t); if (atHour(d, h) <= t) d = addDays(d, 7);
  const dt = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(h)}0000`;
  const url = EMBED ? '' : location.href.split('?')[0].split('#')[0];
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Thursday Sommelier//JA', 'BEGIN:VEVENT',
    `UID:thursday-sommelier-${Date.now()}@local`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${dt}`, 'DURATION:PT15M', 'RRULE:FREQ=WEEKLY;BYDAY=TH',
    'SUMMARY:🍷 今週の1本をチェック', `DESCRIPTION:木曜のソムリエを開いて、週末の1本を確認しましょう。${url ? '\\n' + url : ''}`, ...(url ? [`URL:${url}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:今週の1本をチェック', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  if (await download('thursday-sommelier.ics', ics, 'text/calendar')) toast('ファイルを開くとカレンダーに追加できます');
}
async function download(name, text, type) {
  if (EMBED) {
    const dl = await cap('downloads');
    if (!dl) { toast('この画面ではファイルを保存できません'); return false; }
    try { await dl.save({ filename: name, data: new Blob([text], { type }) }); return true; }
    catch (e) { if (!e || e.code !== 'declined') toast('ファイルを保存できませんでした'); return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}

// ───────── 操作 ─────────
const toggle = (arr, v) => { const i = arr.indexOf(v); i < 0 ? arr.push(v) : arr.splice(i, 1); };
const actions = {
  go: v => { tab = v; window.scrollTo(0, 0); },
  food: v => { toggle(S.plan.food, v); delete weekState().wk.chosen; },
  occasion: v => { S.plan.occasion = v; delete weekState().wk.chosen; },
  peek: () => { const ws = weekState(); ws.wk.peek = true; ws.wk.opened = true; justOpened = true; openChest(ws); },
  open: () => { const ws = weekState(); ws.wk.opened = true; justOpened = true; openChest(ws); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  guess: v => {
    const ws = weekState();
    if (ws.revealed || ws.wk.guess || clueOpen(ws) >= 3) return false;
    ws.wk.guess = { g: String(v).slice(0, 40), pts: clueOpen(ws) === 1 ? 50 : 30 };
    toast('推理を記録しました。木曜の宝箱で答え合わせ!');
  },
  fx: () => { S.settings.fx = !fxOn(); },
  fav: v => toggle(S.fav, v),
  ng: v => { toggle(S.ng, v); toast(S.ng.includes(v) ? '今後おすすめに出しません' : 'おすすめ対象に戻しました'); },
  skip: v => { const wk = weekState().wk; wk.skipped.push(v); delete wk.chosen; toast('別の1本を選びました'); },
  soldout: v => { const wk = weekState().wk; wk.skipped.push(v); delete wk.chosen; toast('すぐ買える次の候補に切り替えました'); },
  unskip: () => { weekState().wk.skipped = []; },
  choose: v => { weekState().wk.chosen = v; window.scrollTo({ top: 0, behavior: 'smooth' }); },
  buy: v => { const wk = weekState().wk; wk.status = 'bought'; wk.id = v; toast('手配済みにしました。よい週末を!'); },
  unbuy: () => { weekState().wk.status = 'pending'; },
  note: (v, b) => { openNote(v, b.dataset.week); return false; },
  noreview: v => { S.weeks[v].status = 'done'; },
  delnote: async v => { if (await ask('この記録を削除しますか?', '削除する')) S.notes.splice(+v, 1); else return false; },
  bfilter: v => { bookFilter = v; }, bbudget: () => { bookBudget = !bookBudget; },
  preset: v => { const [a, b] = v.split(',').map(Number); S.settings.min = a; S.settings.max = b; },
  channel: v => {
    toggle(S.settings.channels, v);
    if (!S.settings.channels.length) { S.settings.channels.push(v); toast('入手ルートは1つ以上選んでください'); }
  },
  seg: (v, b) => {
    const k = b.dataset.k, val = v === 'true' ? true : v === 'false' ? false : +v;
    if (k.startsWith('type.')) {
      const t = k.slice(5), prev = S.settings.types[t];
      S.settings.types[t] = val;
      if (!Object.values(S.settings.types).some(x => x > 0)) { S.settings.types[t] = prev; toast('少なくとも1タイプは残してください'); }
    } else S.settings[k] = val;
  },
  share: async v => {
    const w = byId[v], text = `今週末のワインは「${w.name}」(${w.producer}/${w.country}・${TYPES[w.type]}/${yen(w.price)}前後)にします🍷`;
    try { if (!EMBED && navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('コピーしました'); } }
    catch (e) { if (!e || e.name !== 'AbortError') toast('コピーできませんでした'); }
    return false;
  },
  geo: () => {
    if (!navigator.geolocation) { toast('この端末では現在地を取得できません'); return false; }
    navigator.geolocation.getCurrentPosition(p => {
      Object.assign(S.settings, { city: 'here', lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2) });
      save(); render(); refreshWeather(); toast('現在地を設定しました');
    }, () => toast('現在地を取得できませんでした'));
    return false;
  },
  ics: () => { downloadICS(); return false; },
  notify: async () => {
    if (!('Notification' in window)) { toast('このブラウザは通知に対応していません'); return false; }
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (p === 'granted') { await notifyNow('木曜のソムリエ 🍷', '通知の準備ができました'); toast('通知をオンにしました'); }
    else toast('通知が許可されませんでした。ブラウザの設定を確認してください');
  },
  storechain: v => { const el = $('#storeName'); el.value = v + ' '; el.focus(); return false; },
  storeadd: () => {
    const el = $('#storeName'), name = el.value.trim().replace(/\s+/g, ' ');
    if (!name) { toast('お店の名前を入れてください'); el.focus(); return false; }
    if (S.stores.some(x => x.name === name)) { toast('すでに登録されています'); return false; }
    if (S.stores.length >= 10) { toast('登録できるのは10店までです'); return false; }
    S.stores.push({ id: 's' + Date.now().toString(36), name: name.slice(0, 40) }); toast(`「${name}」を登録しました`);
  },
  storedel: async v => {
    const st = S.stores.find(x => x.id === v); if (!st) return false;
    if (!(await ask(`「${st.name}」と、そのお店の記録を削除しますか?`, '削除する'))) return false;
    S.stores = S.stores.filter(x => x.id !== v); delete S.stock[v];
  },
  stock: (v, b) => {
    const rec = ((S.stock[v] ||= {})[b.dataset.w]);
    const ok = b.dataset.ok === '1';
    if (rec && rec.ok === ok) delete S.stock[v][b.dataset.w]; // もう一度押すと取り消し
    else {
      S.stock[v][b.dataset.w] = { ok, date: ymd(now()) };
      const ws = weekState(), next = ws.wk.status === 'bought' ? null : (pickFor(ws).top || {}).w;
      toast(ok ? '記録しました。このお店で買えるワインとして優先します'
        : next && next.id !== b.dataset.w ? `記録しました。見つかりやすい「${next.name}」に切り替えました` : '記録しました');
    }
  },
  shelf: () => { if (shelfImages) $('#shelfFile').click(); else shelfHandoff(); return false; },
  subclear: () => { delete weekState().wk.sub; },
  find: v => { openFind(v); return false; },
  findnew: () => { newFind(); return false; },
  heropick: () => { $('#heroFile').click(); return false; },
  heroclear: () => { try { localStorage.removeItem(HERO_KEY); } catch (e) {} heroImg = DEFAULT_HERO; render(); return false; },
  export: () => { download('thursday-sommelier-data.json', JSON.stringify({ ...S, photos }, null, 2), 'application/json'); return false; },
  import: () => { $('#importFile').click(); return false; },
  reset: async () => { if (await ask('設定と記録をすべて消去します。元に戻せません。', 'すべて消去する')) { S = defaults(); toast('消去しました'); } else return false; },
};

document.addEventListener('click', async e => {
  const tb = e.target.closest('.tabs button');
  if (tb) { tab = tb.dataset.tab; render(); window.scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.closest('dialog')) return;
  const before = snapshot();
  const res = await actions[b.dataset.act](b.dataset.v, b);
  celebrate(before);
  if (res === false) return;
  save(); render();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'storeName' && !e.isComposing) { e.preventDefault(); actions.storeadd(); save(); render(); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'shelfFile') { const f = el.files[0]; el.value = ''; if (f) shelfAsk(f); return; }
  if (el.id === 'heroFile') { if (el.files[0]) setHeroFromFile(el.files[0]); return; }
  if (el.id === 'importFile' && el.files[0]) {
    el.files[0].text().then(t => {
      const j = JSON.parse(t);
      if (!j || typeof j !== 'object' || !j.settings) throw new Error('bad');
      if (j.photos && typeof j.photos === 'object') { Object.entries(j.photos).forEach(([k, v]) => { if (typeof v === 'string' && v.startsWith('data:image/')) photoPut(k, v); }); }
      delete j.photos;
      localStorage.setItem(KEY, JSON.stringify(j)); S = load(); save(); render(); toast('読み込みました');
    }).catch(() => toast('読み込めませんでした。書き出したファイルを選んでください'));
    return;
  }
  const st = S.settings;
  if (el.dataset.taste) st.taste[el.dataset.taste] = +el.value;
  else if (el.dataset.set) {
    const k = el.dataset.set;
    if (k === 'city') st.city = el.value;
    else {
      let v = Math.max(0, Math.round(+el.value || 0));
      st[k] = v;
      if (k === 'min' && st.max < v) st.max = v;
      if (k === 'max' && st.min > v) st.min = v;
    }
  } else return;
  save(); render();
  if (el.dataset.set === 'city') refreshWeather();
});

async function refreshWeather() { if (await fetchWeather(weekState())) render(); }

// ───────── 起動 ─────────
if (EMBED) document.documentElement.classList.add('embed');
render();
cloudInit();
refreshWeather().then(pickDayNotify);
setInterval(() => { if (tab === 'home' && !$('#dlg').open && !weekState().revealed) render(); }, 60000); // カウントダウンの更新
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); refreshWeather().then(pickDayNotify); } });
if (!EMBED && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
