// ARK Keeper：記録は、使っている端末の中だけに保存する（ログインも同期もない）

/* ---------- 定数・小道具 ---------- */
const MAPS = ['The Island','Scorched Earth','The Center','Aberration','Extinction','Ragnarok','Valguero','Astraeos','Lost Colony','Genesis Part 1','Dragontopia','その他'];
const DEF_PRESETS = [
  {k:'thatch',label:'わら建築',type:'build',d:4},{k:'wood',label:'木造建築',type:'build',d:8},
  {k:'dino',label:'恐竜・ペット',type:'dino',d:8},{k:'stone',label:'石建築',type:'build',d:12},
  {k:'green',label:'温室',type:'build',d:15},{k:'metal',label:'金属建築',type:'build',d:16},
  {k:'tek',label:'TEK建築',type:'build',d:20},{k:'custom',label:'カスタム',type:'other',d:7}];
const MIN = 60000, H = 60 * MIN, D = 24 * H;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const fmtDate = t => { if (t == null) return '—'; const d = new Date(t); return `${t - Date.now() > 300 * D ? d.getFullYear() + '/' : ''}${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const parts = ms => { ms = Math.max(0, ms); return {d:Math.floor(ms/D), h:Math.floor(ms%D/H), m:Math.floor(ms%H/MIN)}; };
const remTxt = ms => { if (ms <= 0) return '期限切れ'; const p = parts(ms); return `${p.d}日 ${p.h}時間 ${p.m}分`; };
// 大小をつけて出す。いちばん大きい単位が特大。0日・0時間は出さない
const remHTML = (ms, over = '期限切れ') => {
  if (ms <= 0) return `<span class="over">${over}</span>`;
  const p = parts(ms), u = [[p.d, '日'], [p.h, '時間'], [p.m, '分']], from = p.d > 0 ? 0 : p.h > 0 ? 1 : 2;
  const [top, ...rest] = u.slice(from).map(([n, t], i) => `<span class="u"><b${i ? '' : ' class="top"'}>${n}</b><small>${t}</small></span>`);
  return top + (rest.length ? `<span class="hm">${rest.join('')}</span>` : '');   // 幅が足りないときは「時間・分」がまとめて次の行へ下がる
};
const level = ms => ms <= 0 ? {c:'var(--dead)',t:'✕ 期限切れ'} : ms < 6*H ? {c:'var(--crit)',t:'‼ 緊急',crit:1}
  : ms < 24*H ? {c:'var(--bad)',t:'! 危険'} : ms < 48*H ? {c:'var(--warn)',t:'△ 注意'} : {c:'var(--ok)',t:'✓ 安全'};
const ic = p => `<svg class="ic" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">${p}</svg>`;
const ICON = {
  build: ic('<path d="M14.200 5.400a2.600 2.600 0 0 1 3.600 0l9.600 8.900c1.400 1.300.500 3.500-1.300 3.500H25V25a2.500 2.500 0 0 1-2.500 2.500H19V21a1.500 1.500 0 0 0-1.500-1.500h-3A1.500 1.500 0 0 0 13 21v6.500H9.500A2.500 2.500 0 0 1 7 25v-7.200H5.900c-1.800 0-2.700-2.200-1.300-3.500z"/>'),
  dino: ic('<ellipse cx="6.500" cy="14.500" rx="2.900" ry="3.700"/><ellipse cx="12.500" cy="8.500" rx="2.900" ry="3.900"/><ellipse cx="19.500" cy="8.500" rx="2.900" ry="3.900"/><ellipse cx="25.500" cy="14.500" rx="2.900" ry="3.700"/><path d="M16 15c4 0 8 5.500 8 9 0 2.500-2 3.500-4 3.200-1.500-.2-2.500-.7-4-.7s-2.500.5-4 .7c-2 .3-4-.7-4-3.200 0-3.500 4-9 8-9z"/>'),
  other: ic('<rect x="4.500" y="7" width="23" height="6" rx="2"/><path d="M6 14.500h20V24a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 6 24zm6.500 2.500v2h7v-2z"/>'),
  power: ic('<path d="M18.600 4.200 8 17.200c-.7.900-.1 2.100 1 2.100h5.300L13 27c-.2 1.400 1.500 2.100 2.400 1L25 15.500c.7-.9.100-2.200-1-2.200h-4.500l1.500-8c.2-1.400-1.500-2.200-2.400-1.100z"/>')
};
const pctOf = (ms, total) => total > 0 ? Math.max(0, Math.min(1, ms / total)) : 0;
// 残り時間の輪っかと、まんなかの顔。残りが減ると輪が短くなり、顔がこまっていく（発電機は豆電球の顔）
const FACE = { ok: ['#8af2d0', '#27bd92'], warn: ['#ffe395', '#eda82a'], bad: ['#ffc09a', '#ee7436'], crit: ['#ffa0b0', '#ee3f5d'], dead: ['#9f92c6', '#6d6096'] };
const moodOf = (ms, gen) => ms <= 0 ? 'dead' : ms < 6*H ? 'crit' : ms < 24*H ? 'bad' : ms < 48*H && !gen ? 'warn' : 'ok';
const eyes = m => { const k = '#2a1c45', st = `fill="none" stroke="${k}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"`;
  const dot = y => `<circle cx="23" cy="${y}" r="3.8" fill="${k}"/><circle cx="41" cy="${y}" r="3.8" fill="${k}"/><circle cx="24.300" cy="${y - 1.4}" r="1.300" fill="#fff"/><circle cx="42.300" cy="${y - 1.4}" r="1.300" fill="#fff"/>`;
  const sweat = '<path d="M53 19q5.500 7.500 0 10q-5.500-2.500 0-10z" fill="#8fd4ff"/>';
  return m === 'ok' ? `${dot(36)}<path d="M26 43.500q6 6 12 0" ${st}/>`
    : m === 'warn' ? `${dot(37)}<path d="M28 46h8" ${st}/>`
    : m === 'bad' ? `${dot(38)}<path d="M18 31.500l7-3M46 31.500l-7-3M27 47q2.500-3 5 0t5 0" ${st}/>${sweat}`
    : m === 'crit' ? `<path d="M19 32l7 4-7 4M45 32l-7 4 7 4" ${st}/><ellipse cx="32" cy="47" rx="4.600" ry="4.200" fill="${k}"/>${sweat}`
    : `<path d="M19 37q4 4 8 0M37 37q4 4 8 0M29 46h6" ${st}/>`; };
const face = (m, gen) => { const [c, s] = FACE[m], ck = m === 'dead' ? '' : '<g fill="#ff6f9f" opacity=".6"><circle cx="16.500" cy="43.500" r="3.600"/><circle cx="47.500" cy="43.500" r="3.600"/></g>';
  return (gen ? `<path d="M36 2 20 21h10l-4 12 18-20H33z" fill="${s}" stroke="${s}" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="19" width="48" height="38" rx="17" fill="${c}"/>`
    : `<path d="M14 22l4-11 8 7 6-11 6 11 8-7 4 11z" fill="${s}" stroke="${s}" stroke-width="3" stroke-linejoin="round"/><path d="M32 15c15 0 24 9 24 22S46 57 32 57 8 50 8 37s9-22 24-22z" fill="${c}"/>`) + ck + eyes(m); };
const ring = (p, ms, gen, label = gen ? '燃料の残り' : '残り時間の割合') => { const C = 2 * Math.PI * 43, on = p > 0 ? Math.max(p, .02) * C : 0;
  return `<svg class="ring" viewBox="0 0 100 100" role="progressbar" aria-label="${label}" aria-valuenow="${Math.round(p * 100)}" aria-valuemin="0" aria-valuemax="100"><circle class="tr" cx="50" cy="50" r="43"/>${on ? `<circle class="ar" cx="50" cy="50" r="43" stroke-dasharray="${on.toFixed(1)} ${(C + 1).toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}<svg x="17.500" y="15" width="65" height="65" viewBox="0 0 64 64">${face(moodOf(ms, gen), gen)}</svg></svg>`; };
const TYPE = {build:'建築物', dino:'恐竜・ペット', other:'その他'};
// 燃料：1個あたりの秒数（ガソリンは ARK Wiki、エレメント系はユーザーが確かめた値）
const DEF_FUELS = [{k:'gas',label:'ガソリン',sec:3600},{k:'element',label:'エレメント',sec:18*3600},{k:'shard',label:'エレメントシャード',sec:648},{k:'red',label:'レッドエレメント',sec:22*3600},{k:'custom',label:'カスタム',sec:3600}];
const secText = s => s >= 3600 && s % 3600 === 0 ? `${s / 3600}時間` : s >= 60 ? `${Math.floor(s / 60)}分${s % 60 ? (s % 60) + '秒' : ''}` : `${s}秒`;
const genLevel = ms => ms <= 0 ? {c:'var(--dead)',t:'■ 停止'} : ms < 6*H ? {c:'var(--crit)',t:'‼ もうすぐ切れる',crit:1} : ms < 24*H ? {c:'var(--bad)',t:'! 残りわずか'} : {c:'var(--ok)',t:'⚡︎ 稼働中'};
const newId = () => { const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', a = new Uint32Array(20); crypto.getRandomValues(a); return [...a].map(n => c[n % c.length]).join(''); };
const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); return true; } catch(e){ return false; } }, del(k){ try { localStorage.removeItem(k); } catch(e){} } };

/* ---------- 記録（この端末の中だけに保存する） ---------- */
// KEY＝いまの記録、KEY_DAY＝その日の最初に書きかえる前の写し（こわれたとき用）、KEY_PREV＝控えから戻す前の写し（取り消し用）
const KEY = 'ark.data', KEY_DAY = 'ark.data.day', KEY_PREV = 'ark.data.prev', COLLS = ['bases', 'timers', 'gens', 'chars'];
const emptyData = () => ({ v: 1, order: {}, bases: [], timers: [], gens: [], chars: [] });
const num = (v, d = 0) => { v = v && typeof v === 'object' ? (v.toMillis ? v.toMillis() : v.seconds * 1000 + Math.round((v.nanoseconds || 0) / 1e6)) : v; v = Number(v); return Number.isFinite(v) ? v : d; };
const str = (v, n = 200) => v == null ? '' : String(v).slice(0, n);
const nums = (o, ok = () => true) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => ok(k) && num(v) > 0).map(([k, v]) => [str(k, 80), num(v)]));
// 前の版のデータや控えの中身を、決まった形にそろえる。読めないものが1つでもあれば止める（だまって捨てない）
const bad = m => { throw { code: 'bad-data', message: m }; };
const SHAPE = {
  bases: x => ({ map: str(x.map, 40) || 'その他', server: str(x.server, 10), name: str(x.name), memo: str(x.memo), patrol: str(x.patrol, 500), patrolCount: num(x.patrolCount), patrolAt: num(x.patrolAt),
    patrolDone: Object.fromEntries(Object.entries(x.patrolDone || {}).filter(([k, v]) => /^p\d+$/.test(k) && v === true)), petsOut: !!x.petsOut, petsFed: !!x.petsFed, petsAt: num(x.petsAt), petsFedAt: num(x.petsFedAt), petsMemo: str(x.petsMemo) }),
  timers: x => ({ baseId: str(x.baseId, 60), label: str(x.label, 60), type: ['build', 'dino', 'other'].includes(x.type) ? x.type : 'other', durMin: num(x.durMin) || bad('timers.durMin'), expiresAt: num(x.expiresAt) || bad('timers.expiresAt'), appAt: num(x.appAt) }),
  gens: x => ({ baseId: str(x.baseId, 60), name: str(x.name, 60) || '発電機', kind: x.kind === 'tek' || x.kind === 'gen' ? x.kind : (x.fuel || 'gas') === 'gas' ? 'gen' : 'tek', fuel: str(x.fuel, 20) || 'gas', counts: nums(x.counts), expiresAt: num(x.expiresAt) || bad('gens.expiresAt'), appAt: num(x.appAt) }),
  chars: x => { const b = nums(x.bosses), old = 'The Island|オーバーシア'; if (old in b) { b['The Island|監督者'] = b[old]; delete b[old]; }
    return { name: str(x.name, 60), uploaded: !!x.uploaded, map: str(x.map, 40), server: str(x.server, 10), maps: nums(x.maps), bosses: b, at: num(x.at) || num(x.updatedAt) || now() }; }
};
function clean(d) {
  if (!d || typeof d !== 'object' || !COLLS.some(c => Array.isArray(d[c]))) bad('形がちがいます');
  const out = emptyData();
  for (const c of COLLS) {
    const seen = new Set();
    for (const x of d[c] || []) { const id = str(x?.id, 60); if (!id || seen.has(id)) bad(c + ' の番号'); seen.add(id); out[c].push({ id, ...SHAPE[c](x) }); }
  }
  for (const [k, o] of Object.entries(d.order || {})) if (o && typeof o === 'object') out.order[str(k, 80)] = { m: str(o.m, 10), ids: (Array.isArray(o.ids) ? o.ids : []).map(x => str(x, 60)), at: num(o.at) };
  return out;
}
const parse = s => { try { return s ? clean(JSON.parse(s)) : null; } catch (e) { return null; } };
let data = null, savedText = null;   // data＝いまの記録（読みこめるまで null）、savedText＝最後に読み書きした文字
function write(d) {
  const s = JSON.stringify(d);
  if (!store.set(KEY, s) || store.get(KEY) !== s) throw { code: 'store' };   // 書けたことを、読み返して確かめる
  savedText = s; data = d; spread();
}
// 記録を書きかえる。端末に書けなければ、画面も元のまま
function change(fn) {
  const latest = store.get(KEY); if (latest !== savedText) { const l = parse(latest); if (l) { data = l; savedText = latest; } }   // 別のタブで変えていたら、その続きから
  if (savedText && store.get('ark.data.dayAt') !== dayKey()) { if (store.set(KEY_DAY, savedText)) store.set('ark.data.dayAt', dayKey()); }
  const d = structuredClone(data); fn(d); write(d);
}
const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const put = (d, c, x) => { d[c].push(x); };
const edit = (d, c, id, ch) => { const x = d[c].find(v => v.id === id); if (!x) throw { code: 'gone' }; Object.assign(x, ch); };
const drop = (d, c, f) => { d[c] = d[c].filter(x => !f(x)); };
function spread() {
  ({ bases, timers, gens } = data); chars = data.chars.slice().sort((a, b) => byName(a.name, b.name));
}

/* ---------- 状態 ---------- */
let bases = [], timers = [], gens = [], chars = [], view = 'home';
const sel = new Set();
const now = () => Date.now();
const baseOf = id => bases.find(b => b.id === id);
const timerOf = id => timers.find(t => t.id === id);
const genOf = id => gens.find(g => g.id === id);
const fuels = () => DEF_FUELS;
const fuelOf = k => fuels().find(f => f.k === k) || DEF_FUELS.find(f => f.k === k) || DEF_FUELS[0];
const fuelSec = counts => Object.entries(counts || {}).reduce((s, [k, n]) => s + n * fuelOf(k).sec, 0);
const where = b => b ? `${b.map}・サーバー${b.server}${b.name ? '・' + b.name : ''}` : '（拠点なし）';
const presets = () => DEF_PRESETS;

/* ---------- 画面の行き来（どの画面・入力欄からも、左上の「戻る」とブラウザの戻る操作で1つ前にもどれる） ---------- */
// ブラウザの履歴に「今の画面」を1つずつ積む。端からのスワイプでも、アプリを抜けずに前の画面へもどる
const nav = window.history; nav.scrollRestoration = 'manual';
const place = () => ({ view, listMode, openMap: view === 'bases' ? openMap : null, openBase: view === 'bases' ? openBase : null, openChar: view === 'chars' ? openChar : null });
const samePlace = (a, b) => ['view', 'listMode', 'openMap', 'openBase', 'openChar'].every(k => (a[k] ?? null) === (b[k] ?? null));
const depth = () => nav.state?.d || 0;
function setPlace(p) { view = $('#v-' + p.view) ? p.view : 'home'; listMode = p.listMode || 'base'; openMap = p.openMap ?? null; openBase = p.openBase ?? null; openChar = p.openChar ?? null; }
function showPlace(y = 0) { showView(); render(); scrollTo(0, y); }
function goTo(p) {
  if (modalClosing) { setTimeout(() => goTo(p), 60); return; }
  p = { listMode, openMap: null, openBase: null, openChar: null, ...p }; if (samePlace(p, place())) { scrollTo(0, 0); return; }
  nav.replaceState({ ...nav.state, ...place(), y: scrollY }, '');
  setPlace(p); nav.pushState({ ...place(), d: depth() + 1 }, ''); showPlace();
}
function goBack() { if (modalClosing) return; if (depth() > 0) nav.back(); else { setPlace({ view: 'home' }); nav.replaceState({ ...place(), d: 0 }, ''); showPlace(); } }
let modalOn = false, modalClosing = false;
addEventListener('popstate', e => {
  const st = e.state || {};
  if (modalClosing) { modalClosing = false; if (modalOn) nav.pushState({ ...place(), d: depth() + 1, modal: 1 }, ''); return; }   // 閉じてすぐ次の入力欄を開いたとき
  if (modalOn) { hideModal(); render(); return; }
  if (st.modal) { nav.back(); return; }   // 閉じた入力欄の分はとばす
  const was = place(); setPlace(st); showPlace(st.y || 0);
  if (samePlace(was, place()) && depth() > 0) nav.back();   // 消した拠点・キャラの画面だったところはとばす
});
$('#back').addEventListener('click', goBack);

/* ---------- モーダル ---------- */
function openModal(html, onMount) {
  $('#box').innerHTML = `<div class="mtop"><button type="button" data-close>‹ 戻る</button></div>${html}`; $('#box').querySelectorAll('form').forEach(f => f.addEventListener('submit', e => e.preventDefault())); $('#modal').classList.add('on');
  if (!modalOn) { modalOn = true; if (!modalClosing) nav.pushState({ ...place(), d: depth() + 1, modal: 1 }, ''); }
  $('#box').querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  onMount && onMount($('#box'));
  $('#box').scrollTop = 0; $('#box').focus();
}
function hideModal() { modalOn = false; $('#modal').classList.remove('on'); }
function closeModal() { if (!modalOn) return; hideModal(); if (!modalClosing) { modalClosing = true; nav.back(); } }
function info(title, msg) { openModal(`<h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="mbtn"><span></span><button data-close>閉じる</button></div>`); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const errText = e => {
  const c = e?.code || '';
  if (c === 'store') return '端末に保存できませんでした。端末の空きが足りないか、ブラウザが保存を止めています。';
  if (c === 'gone') return '別の画面で、もう消されています。いったん閉じて、画面を確かめてください。';
  return e?.message || '不明なエラーです。';
};

/* ---------- 起動：端末の記録を開く。なければ、前の版（Firebase）の記録を一度だけ写す ---------- */
function openData() {
  $('#loading').hidden = true; $('#gate').hidden = true; $('#appView').hidden = false;
  if (nav.state?.view) setPlace(nav.state); else nav.replaceState({ ...place(), d: 0 }, '');   // 読みこみ直しても、見ていた画面のまま
  showView(); render(); keepSafe();
}
async function boot() {
  $('#gate').hidden = true; $('#loading').hidden = false; $('#loading').textContent = '読み込み中…';
  const main = store.get(KEY), d = parse(main);
  if (d) { data = d; savedText = main; spread(); openData(); return; }
  const day = parse(store.get(KEY_DAY));
  if (day) { try { write(day); openData(); info('記録を読みなおしました', 'いまの記録がこわれていたので、今日の最初の写しに戻しました。画面の時間を確かめてください。'); return; } catch (e) {} }
  if (main) { showGate('この端末の記録を読めませんでした。控えがあれば、「控えから戻す」で元に戻せます。', { restore: true }); return; }
  if (!store.set('ark.test', '1')) { showGate('このブラウザでは記録を保存できません。プライベートモード（シークレット）をやめて、開き直してください。'); return; }
  store.del('ark.test');
  $('#loading').textContent = '前のデータがないか確かめています…';
  const used = await usedBefore();
  let old = null;
  try { old = await fromSession(); }
  catch (e) {
    if (e?.code === 'bad-data') { showGate(`前のデータの中に読めないものがあったので、写すのを止めました（${e.message}）。前のデータは消えていません。`); return; }
    showGate('前のデータを、この端末に写しているところで止まりました。前のデータは消えていません。電波のよい所で「もう一度ためす」を押してください。'); return;
  }
  if (!old && used) { showGate('この端末で前に使っていた記録が、見つかりませんでした。Googleでログインして使っていた人は、「Googleの記録を読みこむ」を押してください。', { google: true, empty: true }); return; }
  if (!old) { data = emptyData(); savedText = null; spread(); openData(); return; }   // はじめての人。何か登録したときに、初めて端末に書く
  try { write(old); if (JSON.stringify(parse(store.get(KEY))) !== JSON.stringify(old)) throw 0; }
  catch (e) { store.del(KEY); showGate('前のデータを、この端末に保存できませんでした。端末の空きを増やしてから「もう一度ためす」を押してください。前のデータは消えていません。'); return; }
  openData();
  if (COLLS.some(c => old[c].length)) info('データをこの端末に移しました', `${countText(old)}を、この端末の中に保存しました。これからは、ログインや通信がなくても使えます。ほかの端末とは同じ内容になりません。`);
}
const countText = d => `拠点${d.bases.length}か所・タイマー${d.timers.length}件・発電機${d.gens.length}台・キャラ${d.chars.length}人`;
function showGate(msg, { restore, google, empty } = {}) {
  $('#loading').hidden = true; $('#gate').hidden = false; $('#appView').hidden = true;
  $('#gErr').textContent = msg; $('#gRestore').hidden = !restore; $('#gGoogle').hidden = !google; $('#gEmpty').hidden = !empty;
}
$('#gReload').addEventListener('click', () => partsFailed ? location.reload() : boot());
$('#gRestore').addEventListener('click', () => restoreForm());
$('#gGoogle').addEventListener('click', () => googleForm());
$('#gEmpty').addEventListener('click', () => { data = emptyData(); savedText = null; spread(); openData(); });

/* ---------- 前の版（Firebase）の記録を読む。読むだけで、書いたり消したりはしない ---------- */
const FB = 'https://www.gstatic.com/firebasejs/13.5.0/firebase-', CONFIG = {
  apiKey: "AIzaSyDw7fjXbEq1hKuAlc108R15QltVEOxW-Oc", authDomain: "ark-keeper.firebaseapp.com", projectId: "ark-keeper",
  storageBucket: "ark-keeper.firebasestorage.app", messagingSenderId: "903040536540", appId: "1:903040536540:web:53c663516da98332208919" };
const wait = ms => new Promise(r => setTimeout(r, ms));
const limit = (p, ms = 25000) => Promise.race([p, wait(ms).then(() => { throw { code: 'late' }; })]);
let partsFailed = false;   // 部品の読みこみに失敗すると、ページを開き直すまで失敗のままのブラウザがある
const firebase = () => limit(Promise.all([import(FB + 'app.js'), import(FB + 'auth.js'), import(FB + 'firestore.js')]).then(([P, A, F]) => ({ P, A, F }))).catch(e => { partsFailed = true; throw e; });
// この端末で前の版を使ったことがあるか（ログインの記録が見つからないときに、だまって空で始めないため）
async function usedBefore() {
  if (store.get('ak.order') != null) return true;
  try { return (await limit(indexedDB.databases(), 3000)).some(d => d.name === 'firebaseLocalStorageDb'); } catch (e) { return false; }
}
// 前の版のログインが残っていれば、その人の記録を読む。ログインがなければ null
async function fromSession() {
  const { P, A, F } = await firebase(), app = P.initializeApp(CONFIG);   // 名前は付けない。前の版のログインは、名前なしの場所に残っている
  const auth = A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence, A.browserSessionPersistence] });
  const user = await limit(new Promise(r => { const off = A.onAuthStateChanged(auth, u => { setTimeout(() => off()); r(u); }); }));
  return user ? readCloud(F, F.getFirestore(app), user.uid) : null;
}
async function readCloud(F, db, uid) {
  const list = async (...p) => (await limit(F.getDocsFromServer(F.collection(db, ...p)))).docs.map(d => ({ ...d.data(), id: d.id })), one = async (...p) => (await limit(F.getDocFromServer(F.doc(db, ...p)))).data();
  const tid = (await list('users', uid, 'teams')).find(t => t.personal)?.id; if (!tid) return null;
  const T = ['teams', tid], [me, bases, timers, gens, chars] = await Promise.all([one('users', uid), ...COLLS.map(c => list(...T, c))]);
  const order = {}; for (const [k, o] of Object.entries(me?.order || {})) order[k.replace(':' + tid, '')] = o;   // 並び順の名前から、前の置き場所の番号をとる
  return clean({ order, bases, timers, gens, chars: chars.filter(c => c.byUid === uid) });
}
// 前にGoogleでログインして使っていた人が、ログインの残っていない端末やホーム画面のアプリに、一度だけ読みこむ
function googleForm() {
  openModal(`<h2>前のGoogleの記録を読みこむ</h2><p>前の版で、Googleでログインして使っていた人のためのものです。一度だけログインして、記録をこの端末に写します。</p>
    <p class="small" id="gMsg">準備しています…</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go" disabled>Googleを開く</button></div>`,
  async box => {
    const go = box.querySelector('#go'), msg = box.querySelector('#gMsg'), err = box.querySelector('#mErr'); let fb, app, auth;
    try {   // Safariは、押してから準備すると小窓を止めるので、先に準備を終えておく
      fb = await firebase(); app = fb.P.initializeApp(CONFIG, 'google-' + Date.now()); let pop = null;
      class Popup extends fb.A.browserPopupRedirectResolver { constructor() { super(); pop = this; } }
      auth = fb.A.initializeAuth(app, { persistence: fb.A.inMemoryPersistence, popupRedirectResolver: Popup });
      if (pop?._initialize) await limit(pop._initialize(auth));
      msg.textContent = 'ボタンを押すと、Googleの画面が開きます。'; go.disabled = false;
    } catch (e) { msg.textContent = ''; err.textContent = '準備できませんでした。電波のよい所で、もう一度開いてください。'; return; }
    go.addEventListener('click', async () => {
      if (go.disabled) return; go.disabled = true; err.textContent = '';
      try {
        const provider = new fb.A.GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
        const u = (await fb.A.signInWithPopup(auth, provider)).user; msg.textContent = '読みこんでいます…（画面を閉じないでください）';
        const d = await readCloud(fb.F, fb.F.getFirestore(app), u.uid); fb.A.signOut(auth).catch(() => {});
        if (!d || !COLLS.some(c => d[c].length)) { msg.textContent = ''; err.textContent = 'このGoogleアカウントには、記録がありませんでした。'; go.disabled = false; return; }
        const n = addData(d); closeModal(); if ($('#appView').hidden) openData(); else render();
        info('読みこみました', n ? `Googleの記録（${countText(d)}）のうち、この端末になかった${n}件を足しました。` : 'この端末に、もう同じ記録がありました。');
      } catch (e) {
        msg.textContent = ''; go.disabled = false; const c = e?.code || '';
        if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return;
        err.textContent = c === 'auth/popup-blocked' ? 'Googleの画面がブラウザに止められました。ポップアップを許可して、もう一度押してください。' : c === 'store' ? errText(e) : '読みこめませんでした。電波のよい所で、もう一度押してください。';
      }
    });
  });
}
// いまの記録に、まだないものだけを足す
function addData(d) {
  let n = 0;
  if (!data) data = emptyData();
  change(x => {
    if (!COLLS.some(c => x[c].length)) x.order = d.order;
    for (const c of COLLS) for (const i of d[c]) if (!x[c].some(y => y.id === i.id)) { x[c].push(i); n++; }
  });
  return n;
}

/* ---------- 控え（機種変更や、記録が消えたときのため） ---------- */
const backupText = () => JSON.stringify({ app: 'ark-keeper', exportedAt: new Date().toISOString(), ...data });
const markBackup = () => { store.set('ark.backupAt', String(now())); renderKeep(); };
async function saveBackup() {
  const d = new Date(), name = `ark-keeper-hikae-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.txt`, f = new File([backupText()], name, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [f] }); markBackup(); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); markBackup();
}
async function copyBackup(btn) {
  const t = backupText();
  try { await navigator.clipboard.writeText(t); const o = btn.textContent; btn.textContent = '✓ コピーしました'; setTimeout(() => { btn.textContent = o; }, 3000); markBackup(); }
  catch (e) { openModal(`<h2>控えの文字</h2><p>下の文字をぜんぶ選んで、コピーしてください。</p><textarea rows="8" readonly id="bkT"></textarea>`, box => { const x = box.querySelector('#bkT'); x.value = t; x.select(); }); }
}
function restoreForm() {
  openModal(`<h2>控えから戻す</h2><p>保存した控えのファイルを選ぶか、コピーした控えの文字を貼りつけてください。</p>
    <label class="field">控えのファイル<input type="file" id="rf" accept=".txt,.json,text/plain,application/json"></label>
    <label class="field">または、控えの文字<textarea rows="4" id="rt" placeholder="ここに貼りつける"></textarea></label>
    <p id="rInfo"></p><p class="small">いまこの端末にある記録（${data ? countText(data) : '読めない記録'}）は消えて、控えの中身に<b>入れかわります</b>。足されるのではありません。</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go" disabled>入れかえる</button></div>`,
  box => {
    const t = box.querySelector('#rt'), inf = box.querySelector('#rInfo'), err = box.querySelector('#mErr'), go = box.querySelector('#go'); let d = null;
    const look = s => {
      d = null; inf.textContent = err.textContent = ''; go.disabled = true; if (!s.trim()) return;
      try { const j = JSON.parse(s.trim()); d = clean(j); const at = Date.parse(j.exportedAt); inf.textContent = `${at ? fmtDate(at) + ' の控え：' : ''}${countText(d)}。`; go.disabled = false; }
      catch (e) { d = null; err.textContent = 'この控えは読めませんでした。ファイルや文字が、ぜんぶそろっているか確かめてください。'; }
    };
    t.addEventListener('input', () => look(t.value));
    box.querySelector('#rf').addEventListener('change', async e => { const f = e.target.files[0]; if (f) { t.value = ''; look(await f.text()); } });
    go.addEventListener('click', () => {
      if (!d) return;
      try { if (savedText && !store.set(KEY_PREV, savedText)) throw { code: 'store' }; write(d); } catch (e) { err.textContent = errText(e); return; }
      sel.clear(); editing.clear(); closeModal(); if ($('#appView').hidden) openData(); else render();
      info('控えから戻しました', `${countText(d)}になりました。` + (store.get(KEY_PREV) ? 'まちがえたときは、設定の「入れかえる前に戻す」で元に戻せます。' : ''));
    });
  });
}
function undoRestore() {
  const p = parse(store.get(KEY_PREV)); if (!p) return;
  openModal(`<h2>入れかえる前に戻す</h2><p>控えから戻す前の記録（${countText(p)}）に戻します。いまの記録は消えます。</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">戻す</button></div>`,
    box => box.querySelector('#go').addEventListener('click', () => { try { write(p); store.del(KEY_PREV); sel.clear(); closeModal(); render(); } catch (e) { box.querySelector('#mErr').textContent = errText(e); } }));
}

// 機種変更：前の端末で控えを保存 → 新しい端末で戻す
function moveSteps() {
  openModal(`<h2>機種変更のしかた</h2><p>iPhone・Android・パソコンの、どの組み合わせでも同じやり方です。</p>
    <p><b>前の端末で</b></p><ol class="steps"><li>「控えを保存」を押して、控えのファイルを保存する</li><li>そのファイルを、LINEやメールで自分あてに送る</li></ol>
    <p><b>新しい端末で</b></p><ol class="steps" start="3"><li>届いたファイルを、端末に保存する</li><li>ARK Keeper を開き、「設定」の「控えから戻す」を押して、そのファイルを選ぶ</li></ol>
    <p class="small">「控えから戻す」を押すと、新しい端末の記録は、控えの中身に<b>入れかわります</b>（足されるのではありません）。押す前に、控えの中身が何件かを見て確かめられます。</p><div class="mbtn"><span></span><button data-close>閉じる</button></div>`);
}

/* ---------- 記録が消えやすい使い方のときの案内 ---------- */
// iPhone・iPad と Mac の Safari は、7日間さわらないサイトの記録を消す。ホーム画面に追加したものは対象外で、記録の置き場所も Safari と別（webkit.org/tracking-prevention）
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isSafari = isIOS || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(navigator.userAgent));
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const risky = () => isSafari && !standalone();
function keepSafe() { navigator.storage?.persist?.().catch(() => {}); }   // ほかのブラウザで、空きが足りないときに消されにくくする
function homeSteps() {
  openModal(`<h2>ホーム画面に追加する</h2><p>${isIOS ? 'iPhoneの決まりで、Safariで開いたままだと、7日間さわらないと記録が消えます。ホーム画面に追加すると、この決まりの対象から外れます。' : 'Safariの決まりで、7日間さわらないと記録が消えます。「Dockに追加」をすると、この決まりの対象から外れます。'}</p>
    <p><b>追加したほうは、はじめは空です。</b>この順番で、いまの記録を持っていってください。</p>
    <ol class="steps"><li>下の「控えをコピー」を押す<br><button id="hsCopy">控えをコピー</button></li><li>${isIOS ? 'Safariの共有ボタン（四角から上向きの矢印）を押して、「ホーム画面に追加」を選ぶ' : 'Safariのメニューの「ファイル」から「Dockに追加」を選ぶ'}</li><li>追加した「ARK Keeper」を開く</li><li>「設定」の「控えから戻す」を押して、控えの文字を貼りつける</li></ol>
    <p class="small">そのあとは、追加したほうだけを使ってください。2つは同じ内容になりません。</p>`,
  box => box.querySelector('#hsCopy').addEventListener('click', e => copyBackup(e.currentTarget)));
}
function renderKeep() {
  const has = data && COLLS.some(c => data[c].length), at = num(store.get('ark.backupAt'));
  document.querySelectorAll('.risk').forEach(x => { x.hidden = !risky(); });
  $('#homeEmpty').hidden = has || !data; $('#bkInfo').textContent = at ? `最後に控えを保存した日：${fmtDate(at)}` : 'まだ控えを保存していません。'; $('#bkUndo').hidden = !store.get(KEY_PREV);
  $('#bkSave').disabled = $('#bkCopy').disabled = !has;
}
document.querySelectorAll('.riskGo').forEach(b => b.addEventListener('click', homeSteps));
$('#bkSave').addEventListener('click', saveBackup); $('#bkCopy').addEventListener('click', e => copyBackup(e.currentTarget));
$('#bkMove').addEventListener('click', moveSteps); $('#bkBack').addEventListener('click', restoreForm); $('#heBack').addEventListener('click', restoreForm);
$('#bkGoogle').addEventListener('click', googleForm); $('#heGoogle').addEventListener('click', googleForm); $('#bkUndo').addEventListener('click', undoRestore);
addEventListener('storage', e => { if (e.key !== KEY || !data) return; const d = parse(e.newValue); if (d) { data = d; savedText = e.newValue; spread(); render(); } });   // 別のタブで変えたとき
/* ---------- 画面切り替え ---------- */
function showView() {
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-current', x.dataset.v === view));
  document.querySelectorAll('#appView main > section').forEach(s => s.hidden = s.id !== 'v-' + view);
}
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => goTo({ view: b.dataset.v, listMode: 'base' })));

/* ---------- タイマー一覧 ---------- */
function renderTimers() {
  const t0 = now(), fm = $('#fMap').value, sort = 'due';
  const inMap = id => !fm || baseOf(id)?.map === fm;
  let ts = timers.filter(t => inMap(t.baseId)).concat(gens.filter(g => hasFuel(g) && inMap(g.baseId)).map(g => ({ ...g, isGen: true })));
  ts.sort(sort === 'due' ? (a, b) => a.expiresAt - b.expiresAt
    : (a, b) => where(baseOf(a.baseId)).localeCompare(where(baseOf(b.baseId))) || a.expiresAt - b.expiresAt);
  $('#list').innerHTML = ts.length ? ts.map(t => {
    if (t.isGen) return genCard(t, t0, true);
    const ms = t.expiresAt - t0, L = level(ms);
    return `<article class="card${sel.has(t.id) ? ' sel' : ''}" style="--c:${L.c}">
      <div class="chead">${ICON[t.type] || ICON.other}<div><h3>${esc(t.label)}</h3><div class="where">${esc(where(baseOf(t.baseId)))}</div></div><span class="badge">${L.t}</span></div>
      <div class="rbox">${ring(pctOf(ms, t.durMin * MIN), ms)}<div><div class="remain num">${remHTML(ms)}</div>
      <div class="meta"><span class="when"><b class="num">${fmtDate(t.expiresAt)}</b> に消滅</span><span>記録 ${fmtDate(t.appAt)}</span></div></div></div>
      ${saveMark(t.id)}<div class="acts"><label><input type="checkbox" data-sel="${esc(t.id)}" ${sel.has(t.id) ? 'checked' : ''}>選ぶ</label><button data-man="${esc(t.id)}">残り時間を入力</button><button class="pri" data-up="${esc(t.id)}">更新</button></div>
    </article>`;
  }).join('') : `<div class="empty">タイマーがありません。「拠点ごと」の表示から拠点を登録してください。</div>`;
  $('#bulk').classList.toggle('on', sel.size > 0);
  $('#bulkTxt').textContent = `${sel.size}件 選択中`;
}
$('#list').addEventListener('change', e => { const id = e.target.dataset.sel; if (!id) return; e.target.checked ? sel.add(id) : sel.delete(id); renderTimers(); });
$('#list').addEventListener('click', e => { const u = e.target.dataset.up, m = e.target.dataset.man, fu = e.target.dataset.fuel; if (u) confirmUpdate([u]); if (m) manualInput(m); if (fu) recordFuel(fu); });
const fuelText = g => Object.entries(g.counts || {}).filter(([, n]) => n > 0).map(([k, n]) => `${esc(fuelOf(k).label)} ${n}個`).join('・');
function genCard(g, t0, showWhere) {
  const ms = g.expiresAt - t0, L = genLevel(ms);
  const cnt = fuelText(g);
  return `<article class="card" style="--c:${hasFuel(g) ? L.c : 'var(--dead)'}">
    <div class="chead">${ICON.power}<div><h3>${esc(g.name)}</h3>${showWhere ? `<div class="where">${esc(where(baseOf(g.baseId)))}</div>` : ''}</div>${hasFuel(g) ? `<span class="badge">${L.t}</span>` : ''}</div>
    ${hasFuel(g) ? `<div class="rbox">${ring(pctOf(ms, fuelSec(g.counts) * 1000), ms, true)}<div><div class="remain num">${remHTML(ms, '燃料切れ')}</div>
    <div class="meta"><span class="when"><b class="num">${fmtDate(g.expiresAt)}</b> に切れる</span><span>${cnt}・記録 ${fmtDate(g.appAt)}</span></div></div></div>` : '<div class="meta">燃料をまだ記録していません</div>'}
    ${saveMark(g.id)}<div class="acts"><span style="margin-right:auto"></span><button class="pri" data-fuel="${esc(g.id)}">燃料を記録</button></div>
  </article>`;
}
// TEKジェネレーターは100枠。レッドエレメント（22時間）を100個ずつ満タンで約9167日なので、9999日で止める（Firestoreのルールは10000日）
const MAX_FUEL_DAYS = 9999;
function recordFuel(id) {
  const g = genOf(id); if (!g) return; const main = g.fuel || 'gas';
  const tek = genKind(g) === 'tek';   // 発電機はガソリン、TEKはエレメント系
  const fs = fuels().filter(f => f.k === 'custom' || (tek ? f.k !== 'gas' : f.k === 'gas')).sort((a, b) => (a.k === main ? 0 : 1) - (b.k === main ? 0 : 1));
  openModal(`<h2>燃料を記録</h2><p class="small" style="margin-top:0">${esc(g.name)}／${esc(where(baseOf(g.baseId)))}<br>ゲーム内で燃料を入れたあと、今入っている数を種類ごとに入れてください。</p>
    ${fs.map(f => `<div class="trow"><span>${esc(f.label)}（1個 ${secText(f.sec)}）</span><input type="number" min="0" data-fk="${esc(f.k)}" value="${(g.counts || {})[f.k] || 0}" class="w90"></div>`).join('')}
    <p class="num" id="fcalc" style="color:var(--acc);font-weight:700"></p>
    <label class="chk"><input type="checkbox" id="ok">ARK内で燃料を入れたことを確認しました</label>
    <p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go" disabled>記録する</button></div>`,
  box => {
    const ok = box.querySelector('#ok'), go = box.querySelector('#go'), er = box.querySelector('#mErr');
    const counts = () => Object.fromEntries([...box.querySelectorAll('[data-fk]')].map(i => [i.dataset.fk, Math.max(0, parseInt(i.value) || 0)]));
    const upd = () => { const s = fuelSec(counts()); box.querySelector('#fcalc').textContent = s > 0 ? `あと ${remTxt(s * 1000)}（${fmtDate(now() + s * 1000)} に燃料切れ）` : '燃料の数を入れてください'; };
    box.querySelectorAll('[data-fk]').forEach(i => i.addEventListener('input', upd)); upd();
    ok.addEventListener('change', () => go.disabled = !ok.checked);
    go.addEventListener('click', () => {
      const c = counts(); if (fuelSec(c) <= 0) { er.textContent = '燃料の数を入れてください。'; return; }
      if (fuelSec(c) >= MAX_FUEL_DAYS * 86400) { er.textContent = '燃料が多すぎます（合計で9999日分まで）。数がまちがっていないか確かめてください。'; return; }
      if (go.dataset.busy) return;
      if (genOf(id)?.expiresAt !== g.expiresAt) { er.textContent = 'この間に燃料が変わりました。「やめる」を押して、画面を見てからもう一度操作してください。'; return; }
      go.dataset.busy = 1; const t1 = now(), cm = Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
      closeModal();
      saveNow([{ coll: 'gens', id, ch: { expiresAt: t1 + fuelSec(c) * 1000, counts: cm, appAt: t1 } }]);
    });
  });
}
$('#bulkClear').addEventListener('click', () => { sel.clear(); renderTimers(); });
$('#bulkGo').addEventListener('click', () => {
  const ids = [...sel].filter(timerOf), bs = new Set(ids.map(i => timerOf(i).baseId));
  if (bs.size > 1) { info('まとめて更新できません', '一括更新は同じ拠点のタイマーだけ選んでください。'); return; }
  if (ids.length > 8) { info('まとめて更新できません', '一度にまとめて更新できるのは8件までです。'); return; }
  confirmUpdate(ids);
});
$('#fMap').addEventListener('change', renderBases);

/* ---------- 更新の印（押したら、その場で保存が終わる） ---------- */
const fresh = new Map(), FRESH_MS = 5000; let barTimer = 0;   // fresh：id → いつまで「更新しました」を出すか
const saveMark = id => fresh.get(id) > Date.now() ? '<div class="smark ok">✓ 更新しました</div>' : '';
function bar(cls, txt) {
  clearTimeout(barTimer); const el = $('#saveBar'); el.hidden = !txt; el.className = cls; $('#saveTxt').textContent = txt; $('#saveClose').hidden = cls !== 'ng';
  if (cls === 'ok') barTimer = setTimeout(() => { el.hidden = true; }, FRESH_MS);
}
$('#saveClose').addEventListener('click', () => bar('', ''));
// items: [{ coll, id, ch }]。端末に書けなければ、時間は元のままで、赤い枠で知らせる
function saveNow(items) {
  try { change(d => items.forEach(i => edit(d, i.coll, i.id, i.ch))); }
  catch (e) { bar('ng', `更新できませんでした（元の時間のままです）。${errText(e)}`); render(); return; }
  const until = Date.now() + FRESH_MS; items.forEach(i => fresh.set(i.id, until));
  bar('ok', '✓ 更新しました'); render(); setTimeout(() => { if (!$('#modal').classList.contains('on')) render(); }, FRESH_MS + 100);
}

/* ---------- 更新（個別・一括・手動入力） ---------- */
function confirmUpdate(ids, manual) {
  const ts = ids.map(timerOf).filter(Boolean); if (!ts.length) return;   // ts は、確認画面を開いた時点の中身
  const b = baseOf(ts[0].baseId), t0 = now();
  const newExp = t => manual ? t0 + manual.ms : t0 + t.durMin * MIN;
  const rows = ts.map(t => `<li><b>${esc(t.label)}</b>：<span class="num">${remTxt(t.expiresAt - t0)}</span> → <span class="num" style="color:var(--acc)">${remTxt(newExp(t) - t0)}</span><br><span class="small">新しい消滅予定 ${fmtDate(newExp(t))}</span></li>`).join('');
  openModal(`<h2>${manual ? '残り時間を手動で記録' : ts.length > 1 ? `${ts.length}件をまとめて更新` : 'タイマーを更新'}</h2>
    <dl class="kv"><dt>マップ</dt><dd>${esc(b?.map)}</dd><dt>サーバー番号</dt><dd class="num">${esc(b?.server)}</dd>${b?.name ? `<dt>拠点名</dt><dd>${esc(b.name)}</dd>` : ''}</dl>
    <ul class="ulist">${rows}</ul>
    <label class="chk"><input type="checkbox" id="ok">ARK内で実際に消滅タイマーが更新されたことを確認しました</label>
    <p class="err" id="mErr"></p>
    <div class="mbtn"><button data-close>やめる</button><button class="pri" id="go" disabled>更新を確定</button></div>`,
  box => {
    const ok = box.querySelector('#ok'), go = box.querySelector('#go'), er = box.querySelector('#mErr');
    ok.addEventListener('change', () => go.disabled = !ok.checked);
    go.addEventListener('click', () => {
      if (go.dataset.busy) return;
      if (ts.some(t => timerOf(t.id)?.expiresAt !== t.expiresAt)) { er.textContent = 'この間に時間が変わりました。「やめる」を押して、画面の時間を見てからもう一度操作してください。'; return; }
      go.dataset.busy = 1; const t1 = now();
      ids.forEach(i => sel.delete(i)); closeModal();
      saveNow(ts.map(t => ({ coll: 'timers', id: t.id, ch: { expiresAt: manual ? t1 + manual.ms : t1 + t.durMin * MIN, appAt: t1 } })));
    });
  });
}
function manualInput(id) {
  const t = timerOf(id); if (!t) return;
  openModal(`<h2>ゲーム内の残り時間を入力</h2><p class="small">${esc(t.label)}／${esc(where(baseOf(t.baseId)))}</p>
    <div class="dur"><label>日<input type="number" min="0" max="60" id="md" value="0"></label><label>時間<input type="number" min="0" max="23" id="mh" value="0"></label><label>分<input type="number" min="0" max="59" id="mm" value="0"></label></div>
    <p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="next">確認へ進む</button></div>`,
  box => box.querySelector('#next').addEventListener('click', () => {
    const v = k => Math.max(0, parseInt(box.querySelector(k).value) || 0), ms = v('#md') * D + v('#mh') * H + v('#mm') * MIN;
    if (ms <= 0) { box.querySelector('#mErr').textContent = '残り時間を入れてください。'; return; }
    if (ms > 60 * D) { box.querySelector('#mErr').textContent = '60日より長い時間は入れられません。'; return; }
    confirmUpdate([id], { ms });
  }));
}

/* ---------- 並び替え ---------- */
// data.order[どの一覧か] = { m: 並べ方, ids: 自分で決めた順, at: 変えた時刻 }
function saveOrder(key, m, ids) {
  try { change(d => { d.order[key] = { m, ids, at: now() }; }); } catch (e) { bar('ng', errText(e)); }
}
const byName = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });
// 一覧ごとの並べ方。はじめのものが、何も選んでいないときの順
const SORTS = {
  maps: { t: 'マップ', id: m => m, name: m => m, by: { std: ['マップの順', (a, b) => mapOrder(a) - mapOrder(b)], due: ['期限が近い順', (a, b) => worstOfMap(a) - worstOfMap(b)] } },
  bases: { t: '拠点', id: b => b.id, name: b => `サーバー ${b.server}${b.name ? '・' + b.name : b.memo ? '・' + b.memo : ''}`, by: { due: ['期限が近い順', (a, b) => worstOf(a.id) - worstOf(b.id)], srv: ['サーバー番号の順', (a, b) => byName(a.server, b.server)] } },
  chars: { t: 'キャラ', id: c => c.id, name: c => c.name, by: { std: ['名前の順', (a, b) => byName(a.name, b.name)], cap: ['レベル上限が高い順', (a, b) => levelCap(b.bosses) - levelCap(a.bosses)] } }
};
const worstOfMap = m => Math.min(...bases.filter(b => b.map === m).map(b => worstOf(b.id)), Infinity);
const cmpInf = (a, b, f) => { const d = f(a, b); return Number.isNaN(d) ? 0 : d; };   // 期限なしどうしは Infinity−Infinity になる
function sorted(kind, key, list, o = data.order[key]) {
  const S = SORTS[kind], first = Object.keys(S.by)[0], out = list.slice().sort((a, b) => cmpInf(a, b, S.by[S.by[o?.m] ? o.m : first][1]));
  if (o?.m !== 'own') return out;
  const at = x => { const i = (o.ids || []).indexOf(S.id(x)); return i < 0 ? 1e6 : i; };   // あとから増えたものは下に
  return out.sort((a, b) => at(a) - at(b));
}
const sortBtn = (kind, n) => n > 1 ? `<div class="sortbar"><button data-sort="${kind}">⇅ 並び替え</button></div>` : '';
function sortForm(kind, key, list) {
  const S = SORTS[kind]; let m = data.order[key]?.m || Object.keys(S.by)[0], cur = sorted(kind, key, list), busy = false;
  openModal(`<h2>${S.t}の並び替え</h2><form id="sf">${Object.entries(S.by).map(([k, [t]]) => [k, t]).concat([['own', '自分で決めた順']]).map(([k, t]) => `<label class="chk thin"><input type="radio" name="m" value="${k}"${k === m ? ' checked' : ''}>${t}</label>`).join('')}</form>
    <p class="small">▲▼を押すと、好きな順に動かせます。</p><div id="sl"></div>
    <p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">この順にする</button></div>`,
  box => {
    const f = box.querySelector('#sf'), sl = box.querySelector('#sl');
    const draw = () => sl.innerHTML = cur.map((x, i) => `<div class="srow"><span>${esc(S.name(x))}</span><button data-mv="-1" data-i="${i}" aria-label="上へ"${i ? '' : ' disabled'}>▲</button><button data-mv="1" data-i="${i}" aria-label="下へ"${i < cur.length - 1 ? '' : ' disabled'}>▼</button></div>`).join('');
    draw();
    f.addEventListener('change', () => { m = f.m.value; if (m !== 'own') { cur = sorted(kind, key, list, { m }); draw(); } });
    sl.addEventListener('click', e => {
      const b = e.target.closest('[data-mv]'); if (!b) return; const i = +b.dataset.i, j = i + +b.dataset.mv; if (j < 0 || j >= cur.length) return;
      [cur[i], cur[j]] = [cur[j], cur[i]]; m = 'own'; f.m.value = 'own'; draw(); sl.children[j].classList.add('moved');
    });
    box.querySelector('#go').addEventListener('click', () => { if (busy) return; busy = true; saveOrder(key, m, m === 'own' ? cur.map(S.id) : []); closeModal(); render(); });
  });
}

/* ---------- 巡回のチェック ---------- */
const patrolN = b => Array.from({ length: Math.max(0, Math.min(30, b.patrolCount || 0)) }, (_, i) => !!b.patrolDone?.['p' + (i + 1)]);
function patrolBox(b) {
  const ds = patrolN(b); if (!ds.length) return '';
  const n = ds.filter(Boolean).length, id = esc(b.id), all = n === ds.length, at = b.patrolAt;
  return `<div class="pbox${all ? ' all' : ''}"><div class="ptop"><b>巡回 <span class="num">${n}／${ds.length}</span>か所${all ? '　ぜんぶ回った！' : ''}</b>${n ? `<button data-pr="${id}">${all ? '次の巡回へ' : 'チェックを消す'}</button>` : ''}</div>
    <div class="pchk">${ds.map((on, i) => `<button data-pc="${id}" data-n="${i + 1}" aria-pressed="${on}" aria-label="${i + 1}か所目">${on ? '✓' : i + 1}</button>`).join('')}</div>
    ${n && at ? `<div class="small">最後のチェック：${ago(at)}</div>` : ''}</div>`;
}
function savePatrol(b, done) {
  try { change(d => edit(d, 'bases', b.id, { patrolDone: done, patrolAt: now() })); render(); } catch (e) { info('チェックできませんでした', errText(e)); }
}
function resetPatrol(b) {
  const ds = patrolN(b), go = () => savePatrol(b, {});
  if (ds.every(Boolean)) { go(); return; }
  openModal(`<h2>チェックを消す</h2><p>まだ回っていない所が${ds.filter(x => !x).length}か所あります。チェックをぜんぶ消して、最初からにしますか？</p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">消す</button></div>`,
    box => box.querySelector('#go').addEventListener('click', () => { closeModal(); go(); }));
}

/* ---------- 拠点タブ（マップの一覧 → 拠点／期限が近い順） ---------- */
let listMode = 'base', openMap = null, openBase = null;
const editing = new Set();   // 「編集」を押している拠点（削除・名前の変更ボタンを出す）
const hasFuel = g => Object.values(g.counts || {}).some(n => n > 0);
const dinoPreset = () => presets().find(p => p.type === 'dino') || DEF_PRESETS.find(p => p.type === 'dino');
const dinoOf = bid => timers.find(t => t.baseId === bid && t.type === 'dino');
const baseTimers = bid => timers.filter(t => t.baseId === bid).sort((x, y) => x.expiresAt - y.expiresAt);
const worstOf = id => Math.min(...timers.filter(t => t.baseId === id).map(t => t.expiresAt), ...gens.filter(g => g.baseId === id && hasFuel(g)).map(g => g.expiresAt), Infinity);
// いちばん期限が近いものの、残りの割合
const worstPct = (bs, w, t0) => {
  const at = x => x.expiresAt === w && bs.some(b => b.id === x.baseId), t = timers.find(at), g = gens.find(x => hasFuel(x) && at(x));
  return t ? pctOf(w - t0, t.durMin * MIN) : g ? pctOf(w - t0, fuelSec(g.counts) * 1000) : 0;
};
const edgeOf = (w, t0) => w === Infinity ? 'var(--line)' : w <= t0 ? 'var(--dead)' : level(w - t0).c;
const mapOrder = m => MAPS.includes(m) ? MAPS.indexOf(m) : 99;
const ago = at => { if (!at) return '—'; const ms = now() - at; return ms < H ? `${Math.max(1, Math.floor(ms / MIN))}分前` : ms < D ? `${Math.floor(ms / H)}時間前` : `${Math.floor(ms / D)}日前`; };
// −／＋ で数をえらぶ
const stepVal = i => Math.min(+i.max, Math.max(+i.min, parseInt(i.value) || 0));
const stepper = (name, val, min, max, unit) => `<div class="step"><button type="button" data-step="-1" aria-label="へらす">−</button><label><input type="number" inputmode="numeric" name="${name}" min="${min}" max="${max}" value="${val}">${unit}</label><button type="button" data-step="1" aria-label="ふやす">＋</button></div>`;
$('#box').addEventListener('click', e => {
  const b = e.target.closest('[data-step]'); if (!b) return;
  const i = b.parentNode.querySelector('input'); i.value = (parseInt(i.value) || 0) + +b.dataset.step; i.value = stepVal(i);
});

$('#mBase').addEventListener('click', () => { listMode = 'base'; nav.replaceState({ ...nav.state, ...place() }, ''); render(); });
$('#mDue').addEventListener('click', () => { listMode = 'due'; nav.replaceState({ ...nav.state, ...place() }, ''); render(); });
$('#regBtn').addEventListener('click', () => registerBase(openMap));

const mapList = () => [...new Set(bases.map(b => b.map).concat(chars.filter(c => !c.uploaded && c.map).map(c => c.map)))];
function renderBases() {
  const maps = sorted('maps', 'maps', mapList());   // 拠点があるマップと、キャラがいるマップ
  {   // 消した拠点・マップを開いたままなら、1つ上の一覧へ
    const b = openBase && baseOf(openBase);
    if (openBase && !b) { openBase = null; if (!bases.some(x => x.map === openMap)) openMap = null; } else if (b) openMap = b.map;
    if (openMap && !maps.includes(openMap)) openMap = null;
  }
  const due = listMode === 'due' && !openMap;
  $('#mBase').className = due ? '' : 'pri'; $('#mDue').className = due ? 'pri' : ''; $('#baseSeg').hidden = !!openMap;
  $('#fMap').hidden = !due; $('#regBtn').hidden = due || !!openBase; $('#baseBar').hidden = !!openBase;
  $('#baseList').hidden = due; $('#list').hidden = !due;
  if (due) { renderTimers(); return; }
  $('#bulk').classList.remove('on');
  const t0 = now();
  if (openBase) { $('#baseList').innerHTML = baseCard(baseOf(openBase), t0); return; }   // 選んだ拠点の情報だけ
  const near = (bs, w) => w === Infinity ? '' : `<span class="rbox">${ring(worstPct(bs, w, t0), w - t0)}<span class="rem num">${remHTML(w - t0)}</span></span>`;
  if (!openMap) {
    $('#baseList').innerHTML = maps.length ? sortBtn('maps', maps.length) + maps.map(m => {
      const bs = bases.filter(b => b.map === m), cs = charsOn(m), w = Math.min(...bs.map(b => worstOf(b.id)), Infinity);
      return `<button class="mapcard" data-map="${esc(m)}" style="--c:${edgeOf(w, t0)}"><span class="mt"><b>${esc(m)}</b><span class="arrow">›</span></span>
        <span class="small">${bs.length ? `拠点 ${bs.length}か所・${w === Infinity ? 'タイマーなし' : 'いちばん近い期限'}` : '拠点なし'}</span>
        ${near(bs, w)}
        ${cs.length ? `<span class="chere">いるキャラ：${cs.map(c => esc(c.name)).join('、')}</span>` : ''}</button>`;
    }).join('') : '<div class="empty">拠点がまだありません。「＋ 拠点を登録」から、建材・ペット・発電機までまとめて登録できます。</div>';
    return;
  }
  const bs = sorted('bases', `bases:${openMap}`, bases.filter(b => b.map === openMap));
  $('#baseList').innerHTML = bs.length ? sortBtn('bases', bs.length) + bs.map(b => {
    const w = worstOf(b.id), ds = patrolN(b);
    return `<button class="mapcard" data-base="${esc(b.id)}" style="--c:${edgeOf(w, t0)}"><span class="mt"><b>サーバー <span class="num">${esc(b.server)}</span></b><span class="arrow">›</span></span>
      ${b.name || b.memo ? `<span class="small">${esc([b.name, b.memo].filter(Boolean).join('・'))}</span>` : ''}
      <span class="small">${w === Infinity ? 'タイマーなし' : 'いちばん近い期限'}${ds.length ? `・巡回 ${ds.filter(Boolean).length}／${ds.length}か所` : ''}</span>${near([b], w)}</button>`;
  }).join('') : '<div class="empty">このマップには拠点がありません。</div>';
}

function baseCard(b, t0) {
  const ts = baseTimers(b.id), gs = gens.filter(g => g.baseId === b.id).sort((x, y) => String(x.name).localeCompare(String(y.name), 'ja'));
  const ed = editing.has(b.id), id = esc(b.id), picked = ts.filter(t => sel.has(t.id)).length;
  const info = [b.patrol ? '巡回：' + b.patrol : '', b.memo || '', b.petsMemo ? 'ペットのメモ：' + b.petsMemo : ''].filter(Boolean);
  const tRows = ts.map(t => {
    const ms = t.expiresAt - t0, L = level(ms), on = sel.has(t.id);
    return `<div class="brow${on ? ' sel' : ''}" style="--c:${L.c}"><div class="t"><label class="pick"><input type="checkbox" data-sel="${esc(t.id)}"${on ? ' checked' : ''}><b>${ICON[t.type] || ICON.other}${esc(t.label)}</b></label><span class="badge">${L.t}</span></div>${saveMark(t.id)}
      <div class="rbox">${ring(pctOf(ms, t.durMin * MIN), ms)}<div><div class="rem num">${remHTML(ms)}</div><div class="acts end"><span class="when${ed ? ' wide' : ''}"><b class="num">${fmtDate(t.expiresAt)}</b> に消滅</span>${ed ? `<button class="danger" data-dt="${esc(t.id)}">削除</button>` : ''}${ed && t.type !== 'dino' ? `<button data-mat="${esc(t.id)}">建材変更</button>` : ''}</div></div></div></div>`;
  }).join('');
  const gRows = gs.map(g => {
    const ms = g.expiresAt - t0, L = genLevel(ms), f = hasFuel(g);
    return `<div class="brow" style="--c:${f ? L.c : 'var(--dead)'}"><div class="t"><b>${ICON.power}${esc(g.name)}</b>${f ? `<span class="badge">${L.t}</span>` : ''}</div>${saveMark(g.id)}
      <div class="rbox">${ring(f ? pctOf(ms, fuelSec(g.counts) * 1000) : 0, f ? ms : 0, true)}<div>${f ? `<div class="rem num">${remHTML(ms, '燃料切れ')}</div>` : '<div style="color:var(--warn)">燃料をまだ記録していません</div>'}<div class="acts end">${f ? `<span class="when${ed ? ' wide' : ''}"><b class="num">${fmtDate(g.expiresAt)}</b> に切れる<br>${fuelText(g)}</span>` : ''}${ed ? `<button class="danger" data-dg="${esc(g.id)}">削除</button>` : ''}${ed ? `<button data-rg="${esc(g.id)}">名前</button>` : ''}<button class="pri" data-fuel="${esc(g.id)}">燃料を記録</button></div></div></div></div>`;
  }).join('');
  const pets = b.petsOut ? `<b style="color:var(--warn)">出している</b>・${b.petsFed ? `エサやり済み（${ago(b.petsFedAt)}）` : '<span style="color:#ffa3b8">エサやりまだ</span>'}${dinoOf(b.id) ? '' : '<span class="small">（恐竜のタイマーなし）</span>'}` : '<b>しまっている</b>';
  return `<div class="panel" style="border-color:${edgeOf(worstOf(b.id), t0)}">
    <div class="trow top0"><div>${b.name ? `<div class="srv">サーバー <span class="num">${esc(b.server)}</span></div><h2 class="bname">${esc(b.name)}</h2>` : `<h2 class="bname">サーバー <span class="num">${esc(b.server)}</span></h2>`}${info.map(x => `<div class="patrol">${esc(x)}</div>`).join('')}</div>
      <button data-ed="${id}"${ed ? ' class="pri"' : ''}>${ed ? '完了' : '編集'}</button></div>
    ${patrolBox(b)}
    ${ed ? `<button class="full" data-eb="${id}">拠点の情報を変える</button>` : ''}
    ${tRows}
    ${ts.length ? `<div class="row">${ts.length > 1 ? `<button data-all="${id}">${picked === ts.length ? 'チェックを外す' : 'すべてチェック'}</button>` : ''}<button class="pri grow" data-upsel="${id}"${picked ? '' : ' disabled'}>${picked ? `チェックした${picked}件を更新` : '更新するものにチェック'}</button></div>` : ''}
    ${gRows}
    ${!ed && !ts.length && !gs.length ? '<p class="small">タイマーも発電機もまだありません。右上の「編集」を押すと足せます。</p>' : ''}
    <div class="pets"><span>恐竜・ペット：${pets}</span><button data-pets="${id}">変える</button></div>
    ${ed ? `<div class="row" style="margin-top:8px"><button data-at="${id}">＋ タイマー</button><button data-ag="${id}">＋ 発電機</button></div>` : ''}
    ${ed ? `<button class="danger full" data-db="${id}">この拠点を削除</button>` : ''}
  </div>`;
}

$('#baseList').addEventListener('change', e => { const id = e.target.dataset.sel; if (!id) return; e.target.checked ? sel.add(id) : sel.delete(id); renderBases(); });
$('#baseList').addEventListener('click', e => {
  const bt = e.target.closest('button'); if (!bt) return; const d = bt.dataset;
  if (d.map) { const bs = bases.filter(b => b.map === d.map); goTo({ view: 'bases', openMap: d.map, openBase: bs.length === 1 ? bs[0].id : null }); }   // 1つだけなら、そのまま拠点へ
  if (d.base) goTo({ view: 'bases', openMap, openBase: d.base });
  if (d.ed) { editing.has(d.ed) ? editing.delete(d.ed) : editing.add(d.ed); render(); }
  if (d.mat) changeMat(d.mat);
  if (d.sort === 'maps') sortForm('maps', 'maps', mapList());
  if (d.sort === 'bases') sortForm('bases', `bases:${openMap}`, bases.filter(b => b.map === openMap));
  if (d.pc) { const b = baseOf(d.pc); if (b) { const k = 'p' + d.n, x = { ...b.patrolDone }; if (x[k]) delete x[k]; else x[k] = true; savePatrol(b, x); }; }
  if (d.pr) { const b = baseOf(d.pr); if (b) resetPatrol(b); }
  if (d.all) { const ts = baseTimers(d.all), all = ts.every(t => sel.has(t.id)); ts.forEach(t => all ? sel.delete(t.id) : sel.add(t.id)); render(); }
  if (d.upsel) {
    const ids = baseTimers(d.upsel).filter(t => sel.has(t.id)).map(t => t.id);
    if (ids.length > 8) info('まとめて更新できません', '一度にまとめて更新できるのは8件までです。チェックを減らしてください。'); else confirmUpdate(ids);
  }
  if (d.fuel) recordFuel(d.fuel);
  if (d.rg) renameGen(d.rg);
  if (d.pets) petsForm(d.pets);
  if (d.eb) baseForm(baseOf(d.eb));
  if (d.at) addTimerForm(d.at);
  if (d.ag) addGenForm(d.ag);
  if (d.dt) { const t = timerOf(d.dt); askDelete(`タイマー「${t.label}」を削除します。`, () => { change(x => drop(x, 'timers', v => v.id === t.id)); sel.delete(t.id); }); }
  if (d.dg) { const g = genOf(d.dg); askDelete(`「${g.name}」を削除します。`, () => change(x => drop(x, 'gens', v => v.id === g.id))); }
  if (d.db) {
    const b = baseOf(d.db);
    askDelete(`${where(b)} の拠点と、そのタイマー・発電機をすべて削除します。`, () => change(x => { drop(x, 'timers', v => v.baseId === b.id); drop(x, 'gens', v => v.baseId === b.id); drop(x, 'bases', v => v.id === b.id); }));
  }
});
function askDelete(msg, fn) {
  openModal(`<h2>確認</h2><p>${esc(msg)}</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="danger" id="go">OK</button></div>`,
    box => box.querySelector('#go').addEventListener('click', async ev => {
      const go = ev.currentTarget; if (go.dataset.busy) return; go.dataset.busy = 1; go.disabled = true;
      try { await fn(); closeModal(); render(); } catch (err) { box.querySelector('#mErr').textContent = errText(err); delete go.dataset.busy; go.disabled = false; }
    }));
}
// モーダルの「保存」ボタンの共通処理（fn が文字を返したら、入力のまちがいとして出す）
function modalSave(box, fn) {
  box.querySelector('#go').addEventListener('click', async ev => {
    const go = ev.currentTarget; if (go.dataset.busy) return; const err = box.querySelector('#mErr');
    go.dataset.busy = 1; err.textContent = '';
    try { const msg = await fn(); if (msg) { err.textContent = msg; delete go.dataset.busy; return; } closeModal(); render(); }
    catch (e) { err.textContent = errText(e); delete go.dataset.busy; }
  });
}
const saveBtns = label => `<p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">${label}</button></div>`;
const mapSel = v => `<select name="map">${MAPS.map(m => `<option${m === v ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>`;
const timerDoc = (bid, p, label) => {
  const t1 = now(), dur = Math.round(p.d * 1440);
  return { baseId: bid, label: label || p.label, type: p.type, durMin: dur, expiresAt: t1 + dur * MIN, appAt: t1 };
};

// 発電機：同じ種類に ①②… と番号をつける。置き場所があれば（ ）でつける
const genKind = g => g.kind || ((g.fuel || 'gas') === 'gas' ? 'gen' : 'tek');
const GEN_LABEL = { gen: '発電機', tek: 'TEKジェネレーター' };
const circled = n => n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : `(${n})`;
const genName = (kind, n, place) => (GEN_LABEL[kind] + circled(n) + (place ? `（${place}）` : '')).slice(0, 40);
const genDoc = (bid, kind, name) => {
  const t1 = now();
  return { baseId: bid, name, kind, fuel: kind === 'tek' ? 'element' : 'gas', expiresAt: t1, counts: {}, appAt: t1 };
};

const baseFields = (b, map) => `<label>マップ${mapSel(b?.map || map || MAPS[0])}</label>
  <label>サーバー番号<input name="server" inputmode="numeric" maxlength="10" placeholder="例：2154" value="${esc(b?.server)}"></label>
  <div class="wide"><span class="small">巡回か所（何か所まわればいいか）</span>${stepper('patrol', b?.patrolCount || 0, 0, 30, 'か所')}</div>
  <label class="wide">メモ（なくてもよい）<input name="memo" maxlength="100" placeholder="例：南の崖の上、入口は北側" value="${esc(b?.memo)}"></label>`;

// 拠点の登録：建材・恐竜・発電機までまとめて（1回で保存。途中で失敗したら全部取り消し）
function registerBase(map) {
  const mats = presets().filter(p => p.k !== 'custom' && p.type !== 'dino'), dp = dinoPreset();
  openModal(`<h2>拠点を登録</h2><form id="rf"><div class="form">${baseFields(null, map)}</div>
    <h3 class="sub2">建材（チェックしたものに、満タンのタイマーができます）</h3>
    ${mats.map(p => `<label class="chk thin"><input type="checkbox" name="on_${esc(p.k)}">${esc(p.label)}（${p.d}日）</label>`).join('')}
    <h3 class="sub2">恐竜・ペット</h3>
    <label class="chk thin"><input type="checkbox" name="out">出している（恐竜の消滅タイマー ${dp.d}日・満タンがつきます）</label>
    <label class="chk thin" id="fedRow" hidden><input type="checkbox" name="fed">エサやりをした</label>
    <h3 class="sub2">発電機（台数）</h3>
    <span class="small">発電機</span>${stepper('genN', 0, 0, 10, '台')}
    <span class="small">TEKジェネレーター</span>${stepper('tekN', 0, 0, 10, '台')}
    <p class="small">発電機①、発電機②…と番号がつきます。名前（置き場所など）はあとで「編集」から変えられます。燃料は登録したあと「燃料を記録」から入れます。</p></form>${saveBtns('登録する')}`,
  box => {
    const f = box.querySelector('#rf');
    f.out.addEventListener('change', () => box.querySelector('#fedRow').hidden = !f.out.checked);
    modalSave(box, async () => {
      const server = f.server.value.trim().slice(0, 10); if (!server) return 'サーバー番号を入れてください。';
      const out = f.out.checked, fed = out && f.fed.checked, bid = newId(), at = now();
      change(d => {
        put(d, 'bases', { id: bid, map: f.map.value, server, name: '', patrolCount: stepVal(f.patrol), memo: f.memo.value.trim().slice(0, 100), patrol: '', patrolAt: 0, patrolDone: {},
        petsOut: out, petsFed: fed, petsMemo: '', petsAt: at, petsFedAt: fed ? at : 0 });
      mats.filter(p => f['on_' + p.k].checked).concat(out ? [dp] : []).forEach(p => put(d, 'timers', { id: newId(), ...timerDoc(bid, p) }));
      for (const [kind, n] of [['gen', stepVal(f.genN)], ['tek', stepVal(f.tekN)]])
        for (let i = 1; i <= n; i++) put(d, 'gens', { id: newId(), ...genDoc(bid, kind, genName(kind, i)) });
      });
    });
  });
}
function baseForm(b) {
  if (!b) return;
  openModal(`<h2>拠点を編集</h2><form class="form" id="rf">${baseFields(b)}</form>${saveBtns('保存')}`, box => {
    const f = box.querySelector('#rf');
    modalSave(box, async () => {
      const server = f.server.value.trim().slice(0, 10); if (!server) return 'サーバー番号を入れてください。';
      change(d => edit(d, 'bases', b.id, { map: f.map.value, server, patrolCount: stepVal(f.patrol), memo: f.memo.value.trim().slice(0, 100) }));
      if (openMap) openMap = f.map.value;
    });
  });
}
function addTimerForm(bid) {
  const ps = presets();
  openModal(`<h2>消滅タイマーを追加</h2><p class="small" style="margin-top:0">${esc(where(baseOf(bid)))}</p><form class="form" id="tf">
      <label>管理対象<select name="p">${ps.map(p => `<option value="${esc(p.k)}">${esc(p.label)}（${p.d}日）</option>`).join('')}</select></label>
      <label>名前（なくてもよい）<input name="l" maxlength="40" placeholder="例：本館の金属"></label>
      <div class="dur wide"><label>日<input type="number" name="d" min="0" max="60" value="${Math.floor(ps[0].d)}"></label><label>時間<input type="number" name="h" min="0" max="23" value="${Math.round((ps[0].d % 1) * 24)}"></label><label>分<input type="number" name="m" min="0" max="59" value="0"></label></div></form>${saveBtns('追加する')}`,
  box => {
    const f = box.querySelector('#tf');
    f.p.addEventListener('change', () => { const p = ps.find(x => x.k === f.p.value); f.d.value = Math.floor(p.d); f.h.value = Math.round((p.d % 1) * 24); f.m.value = 0; });
    modalSave(box, async () => {
      const p = ps.find(x => x.k === f.p.value), n = k => Math.max(0, parseInt(f[k].value) || 0), dur = n('d') * 1440 + n('h') * 60 + n('m');
      if (dur <= 0 || dur > 60 * 1440) return '期間は1分以上60日以内にしてください。';
      change(d => put(d, 'timers', { id: newId(), ...timerDoc(bid, p, f.l.value.trim().slice(0, 40)), durMin: dur, expiresAt: now() + dur * MIN }));
    });
  });
}
// 建材を変える（木造→石など）。前のタイマーを消して、新しい建材で作り直す
const buildPresets = () => presets().filter(p => p.k !== 'custom' && p.type !== 'dino');
function changeMat(id) {
  const t = timerOf(id); if (!t) return; const ps = buildPresets();
  const cur = ps.find(p => p.label === t.label), named = !presets().some(p => p.label === t.label);   // 自分でつけた名前は残す
  openModal(`<h2>建材を変える</h2><p class="small" style="margin-top:0">${esc(where(baseOf(t.baseId)))}<br>いま：<b>${esc(t.label)}</b>（残り ${remTxt(t.expiresAt - now())}）</p><form id="cf">
    <h3 class="sub2">新しい建材</h3>
    <div class="mats">${ps.map(p => `<label class="chk thin"><input type="radio" name="p" value="${esc(p.k)}"${p === cur ? ' disabled' : ''}><span>${esc(p.label)}<small>${p === cur ? 'いまの建材' : p.d + '日'}</small></span></label>`).join('')}</div>
    <h3 class="sub2">残り時間</h3>
    <label class="chk thin"><input type="radio" name="r" value="full" checked>満タンから始める（建てかえた）</label>
    <label class="chk thin"><input type="radio" name="r" value="keep">いまの残り時間のまま</label>
    ${named ? `<label class="field">名前（なくてもよい）<input name="l" maxlength="40" value="${esc(t.label)}"></label>` : ''}</form>
    <p class="num" id="mcalc" style="color:var(--acc);font-weight:700"></p>${saveBtns('変える')}`,
  box => {
    const f = box.querySelector('#cf'), pick = () => ps.find(p => p.k === f.p.value);
    const minOf = p => Math.round(p.d * 1440);
    const expOfNew = (p, t1, old) => f.r.value === 'keep' ? Math.min(old, t1 + minOf(p) * MIN) : t1 + minOf(p) * MIN;
    const upd = () => { const p = pick(), t1 = now(); box.querySelector('#mErr').textContent = ""; box.querySelector('#mcalc').textContent = p ? `${p.label}：${remTxt(expOfNew(p, t1, t.expiresAt) - t1)}（${fmtDate(expOfNew(p, t1, t.expiresAt))} に消滅）` : ''; };
    f.addEventListener('change', upd); f.addEventListener('submit', e => e.preventDefault());
    modalSave(box, async () => {
      const p = pick(); if (!p) return '新しい建材を選んでください。';
      const nid = newId();
      if (timerOf(id)?.expiresAt !== t.expiresAt) return 'この間に時間が変わりました。いったん閉じて、画面の時間を見てからもう一度操作してください。';
      change(d => { drop(d, 'timers', v => v.id === id); put(d, 'timers', { id: nid, ...timerDoc(t.baseId, p, named ? f.l.value.trim().slice(0, 40) : ''), expiresAt: expOfNew(p, now(), t.expiresAt) }); });
      if (sel.delete(id)) sel.add(nid);
    });
  });
}
function addGenForm(bid) {
  openModal(`<h2>発電機を追加</h2><p class="small" style="margin-top:0">${esc(where(baseOf(bid)))}</p><form class="form" id="gf">
      <label>種類<select name="kind"><option value="gen">発電機</option><option value="tek">TEKジェネレーター</option></select></label>
      <label>置き場所（なくてもよい）<input name="place" maxlength="20" placeholder="例：北の畑"></label>
      <div class="wide"><span class="small">台数</span>${stepper('n', 1, 1, 10, '台')}</div></form>
    <p class="small">発電機①、発電機②…と、この拠点の続きの番号がつきます。追加したあと「燃料を記録」で、今入っている燃料の数を入れてください。</p>${saveBtns('追加する')}`,
  box => {
    const f = box.querySelector('#gf');
    modalSave(box, async () => {
      const kind = f.kind.value, have = gens.filter(g => g.baseId === bid && genKind(g) === kind).length;
      change(d => { for (let i = 1, n = stepVal(f.n); i <= n; i++) put(d, 'gens', { id: newId(), ...genDoc(bid, kind, genName(kind, have + i, f.place.value.trim())) }); });
    });
  });
}
function renameGen(id) {
  const g = genOf(id); if (!g) return;
  openModal(`<h2>発電機の名前を変える</h2><form class="form" id="gf"><label class="wide">名前<input name="nm" maxlength="40" value="${esc(g.name)}" placeholder="例：発電機①（北の畑）"></label></form>${saveBtns('保存')}`,
  box => modalSave(box, async () => {
    const v = box.querySelector('#gf').nm.value.trim().slice(0, 40); if (!v) return '名前を入れてください。';
    change(d => edit(d, 'gens', id, { name: v }));
  }));
}
// 恐竜・ペット：出したら恐竜の消滅タイマーをつける。しまったら恐竜のタイマーも消す
function petsForm(id) {
  const b = baseOf(id); if (!b) return; const dt = dinoOf(id), dp = dinoPreset();
  const note = dt ? 'しまうと、この拠点の恐竜のタイマーも消えます。' : `出すと、恐竜の消滅タイマー（${dp.d}日・満タン）がつきます。`;
  openModal(`<h2>恐竜・ペットの状態</h2><p class="small" style="margin-top:0">${esc(where(b))}</p><form id="pf">
    <label class="chk thin"><input type="checkbox" name="out"${b.petsOut ? ' checked' : ''}>出している（チェックなし＝しまっている）</label>
    <label class="chk thin" id="fedRow"${b.petsOut ? '' : ' hidden'}><input type="checkbox" name="fed"${b.petsFed ? ' checked' : ''}>エサやりをした</label></form>
    <p class="small">${esc(note)}</p>${saveBtns('保存')}`,
  box => {
    const f = box.querySelector('#pf');
    f.out.addEventListener('change', () => box.querySelector('#fedRow').hidden = !f.out.checked);
    modalSave(box, async () => {
      const out = f.out.checked, fed = out && f.fed.checked;
      change(d => {
        edit(d, 'bases', id, { petsOut: out, petsFed: fed, petsAt: now(), ...(fed && !b.petsFed ? { petsFedAt: now() } : {}) });
        if (out && !dt) put(d, 'timers', { id: newId(), ...timerDoc(id, dp) });
        if (!out && dt) { drop(d, 'timers', v => v.id === dt.id); sel.delete(dt.id); }
      });
    });
  });
}

/* ---------- マイページ：あなただけのページ。拠点管理とキャラ管理の入り口 ---------- */
function renderHome() {
  const t0 = now(), exp = timers.map(t => t.expiresAt).concat(gens.filter(hasFuel).map(g => g.expiresAt));
  const tn = exp.filter(x => x > t0 && x - t0 < 24 * H).length, td = exp.filter(x => x <= t0).length;
  $('#homeBases').innerHTML = `<p style="margin:0 0 8px"><span class="count">登録拠点<b class="num">${bases.length}</b>件</span><br>${(tn || td) ? `<span class="count sm">${tn ? `<span style="color:var(--bad)">24時間以内<b class="num">${tn}</b>件</span>　` : ''}${td ? `<span style="color:var(--sub)">期限切れ<b class="num">${td}</b>件</span>` : ''}</span>` :  '<span class="small">期限が近いものはありません</span>'}</p>`;
  $('#homeChars').innerHTML = chars.length ? `<p style="margin:0 0 4px"><b>キャラ ${chars.length}人</b></p>${chars.slice().sort((a, b) => a.uploaded - b.uploaded || mapOrder(a.map) - mapOrder(b.map)).slice(0, 6).map(c => `<div>・${esc(c.name)}：${c.uploaded ? 'アップロード中' : esc(c.map)}</div>`).join('')}${chars.length > 6 ? `<div class="small">ほか ${chars.length - 6}人</div>` : ''}` : '<p class="small">キャラはまだ登録されていません。</p>';
}
// 枠のどこを押しても開く
$('#tapBases').addEventListener('click', () => { goTo({ view: 'bases', listMode: 'base' }); });
$('#tapChars').addEventListener('click', () => goTo({ view: 'chars' }));
document.addEventListener('touchstart', () => {}, { passive: true });   // iPhoneで、押している間の色を出すために必要

/* ---------- キャラクター ---------- */
let openChar = null;
const charsOn = m => chars.filter(c => !c.uploaded && c.map === m);
// ascend＝倒すとレベル上限が上がる、tiers＝ガンマ／ベータ／アルファがある
const B = (n, ascend = false, tiers = true) => ({ n, ascend, tiers });
const BOSSES = {
  'The Island': [B('ブルードマザー'), B('メガピテクス'), B('ドラゴン'), B('監督者', true)],
  'Scorched Earth': [B('マンティコア', true)],
  'The Center': [B('ブルードマザー＆メガピテクス')],
  'Aberration': [B('ロックウェル', true)],
  'Extinction': [B('デザートタイタン', false, false), B('フォレストタイタン', false, false), B('アイスタイタン', false, false), B('キングタイタン', true)],
  'Genesis Part 1': [B('モエダー'), B('マスターコントローラー', true)],
  'Valguero': [B('グレンデル')],
  'Ragnarok': [B('ヌナタク'), B('アイスワームクイーン', false, false), B('溶岩エレメンタル', false, false)],
  'Lost Colony': [B('Lost King & Lost Queen', true)],
  'Astraeos': [B('Natrix'), B('Thodes'), B('Hydraskos'), B('マンティコア'), B('Abyssalus & Shallocis', true), B('Thanatos', false, false)],
  'Dragontopia': [B('Drathorak', true)]
};
const CAP_EXTRAS = [['extra|chibi', 'チビ', 5], ['extra|notes', '探検家のメモ（ぜんぶ）', 10], ['extra|bobSE', 'ボブのメモ：Scorched Earth', 5],
  ['extra|bobAb', 'ボブのメモ：Aberration', 5], ['extra|bobEx', 'ボブのメモ：Extinction', 5], ['extra|tides', 'Tides of Fortune のメモ', 5]];
const TIERS = ['ガンマ', 'ベータ', 'アルファ'], BASE_CAP = 105;
const ascendLv = m => m & 4 ? 15 : m & 2 ? 10 : m & 1 ? 5 : 0;
function levelCap(b) {
  let lv = BASE_CAP;
  for (const m in BOSSES) for (const d of BOSSES[m]) if (d.ascend) lv += ascendLv(b[`${m}|${d.n}`] || 0);
  for (const [k, , n] of CAP_EXTRAS) if (b[k] > 0) lv += n;
  return lv;
}
const MAX_CAP = BASE_CAP + Object.values(BOSSES).filter(ds => ds.some(d => d.ascend)).length * 15 + CAP_EXTRAS.reduce((s, e) => s + e[2], 0);
const charPlace = c => c.uploaded ? 'アップロード中（マップにはいない）' : `${c.map}${c.server ? `・サーバー ${c.server}` : ''}`;
const bossText = (key, mask) => {
  const [m, n] = key.split('|'), d = BOSSES[m]?.find(x => x.n === n), t = [...'γβα'].filter((_, i) => mask & (1 << i)).join('');
  return n + (d && !d.tiers ? '' : t ? `（${t}）` : '');
};

function renderChars() {
  const c = chars.find(x => x.id === openChar);
  if (!c) {
    const list = sorted('chars', 'chars', chars);
    const row = x => `<button class="crow" data-char="${esc(x.id)}"><span class="cn"><b>${esc(x.name)}</b><span class="small">Lv上限 <span class="num">${levelCap(x.bosses)}</span></span></span><span class="arrow">›</span></button>`;
    const card = (t, cs, none, empty = 'トライブに入っているキャラはいません') => `<div class="panel cmap${none ? ' up' : ''}"><div class="mt"><b>${esc(t)}</b><span class="small"><span class="num">${cs.length}</span>人</span></div>${cs.length ? cs.map(row).join('') : `<div class="small">${empty}</div>`}</div>`;
    // 出すのは拠点を登録したマップだけ。並びは拠点のマップ一覧と同じ
    const inTribe = (c, m) => c.maps[m] > 0, ms = sorted('maps', 'maps', [...new Set(bases.map(b => b.map))]);
    const ups = list.filter(c => c.uploaded), rest = list.filter(c => !ms.some(m => inTribe(c, m)));   // どのマップの枠にも出ないキャラは、最後にまとめる
    $('#charView').innerHTML = `<button class="pri full" data-new style="margin-bottom:10px">＋ キャラを登録</button>
      ${sortBtn('chars', chars.length)}${chars.length ? `<p class="small">${ms.length ? '拠点を登録したマップごとに、トライブに入っているキャラが出ます。' : '拠点を登録すると、そのマップごとに、トライブに入っているキャラが出ます。'}</p>` + ms.map(m => card(m, list.filter(c => inTribe(c, m)))).join('') + card('アップロード中のキャラ', ups, true, 'なし') + (rest.length ? card(ms.length ? '上のマップのトライブに入っていないキャラ' : 'キャラ', rest, true) : '') : '<div class="empty">キャラはまだ登録されていません。</div>'}`;
    return;
  }
  const tribe = MAPS.filter(m => c.maps[m] > 0), ex = CAP_EXTRAS.filter(([k]) => c.bosses[k] > 0).map(e => e[1]), byMap = {};
  Object.entries(c.bosses).filter(([k, v]) => v > 0 && k.includes('|') && !k.startsWith('extra|')).forEach(([k, v]) => (byMap[k.split('|')[0]] ||= []).push(bossText(k, v)));
  const bossMaps = Object.keys(byMap).sort((a, b) => mapOrder(a) - mapOrder(b));
  $('#charView').innerHTML = `<div class="panel" style="border-color:${c.uploaded ? 'var(--dead)' : 'var(--warn)'}"><div class="trow top0"><h2>${esc(c.name)}</h2><button data-edit>変える</button></div>
      <div class="small">今いるところ</div><b${c.uploaded ? '' : ' class="chere"'}>${esc(charPlace(c))}</b>
      <div class="small">トライブに入っているマップ</div><div>${tribe.length ? tribe.map(esc).join('、') : 'まだ入れていません'}</div><div class="small">記録した日：${fmtDate(c.at)}</div></div>
    <div class="panel" style="border-color:var(--acc)"><div class="trow top0"><h2>ボスとレベル上限</h2><button class="pri" data-boss>ボスを記録</button></div>
      <b>レベル上限：Lv <span class="num">${levelCap(c.bosses)}</span>（最大 ${MAX_CAP}）</b>
      ${bossMaps.length ? bossMaps.map(m => `<div class="brow"><b style="color:var(--acc)">${esc(m)}</b><div>${byMap[m].map(esc).join('、')}</div></div>`).join('') : '<p class="small">倒したボスはまだ入れていません。</p>'}
      ${ex.length ? `<div class="small">ほか：${ex.map(esc).join('、')}</div>` : ''}</div>`;
}
$('#charView').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, c = chars.find(x => x.id === openChar);
  if (d.char) goTo({ view: 'chars', openChar: d.char });
  if (d.sort) sortForm('chars', 'chars', chars);
  if ('new' in d) charForm(null);
  if ('edit' in d && c) charForm(c);
  if ('boss' in d && c) bossForm(c);
});
function charForm(c) {
  const ms = MAPS.filter(m => m !== 'その他'), bosses = {};   // 新しく登録するときは、ボスもいっしょに入れられる
  openModal(`<h2>${c ? 'キャラを変える' : 'キャラを登録'}</h2><form id="cf"><div class="form"><label class="wide">キャラの名前<input name="nm" maxlength="30" value="${esc(c?.name)}" placeholder="例：あさの"></label>
      <label class="wide">いまどこ？<select name="up"><option value="">マップにいる</option><option value="1"${c?.uploaded ? ' selected' : ''}>アップロード中</option></select></label></div>
    <div class="form" id="cMap" style="margin-top:10px"${c?.uploaded ? ' hidden' : ''}><label>マップ${mapSel(c?.map || MAPS[0])}</label><label>サーバー番号（なくてもよい）<input name="server" inputmode="numeric" maxlength="10" value="${esc(c?.server)}" placeholder="例：2154"></label></div>
    <h3 class="sub2">トライブに入っているマップ</h3>${ms.map((m, i) => `<label class="chk thin"><input type="checkbox" name="t${i}"${c?.maps[m] > 0 ? ' checked' : ''}>${esc(m)}</label>`).join('')}</form>
    ${c ? '' : `<details class="bossbox"><summary>★ ボスを記録する<small>倒したボスとレベル上限。あとからでも入れられます</small></summary>${bossFields(null, bosses)}</details>`}
    ${saveBtns('保存')}${c ? '<button class="danger full" id="cDel">このキャラを削除</button>' : ''}`,
  box => {
    const f = box.querySelector('#cf'); if (!c) bossMount(box, bosses);
    f.up.addEventListener('change', () => box.querySelector('#cMap').hidden = !!f.up.value);
    box.querySelector('#cDel')?.addEventListener('click', () => askDelete(`キャラ「${c.name}」を削除します。`, () => { change(d => drop(d, 'chars', v => v.id === c.id)); openChar = null; }));
    modalSave(box, async () => {
      const name = f.nm.value.trim().slice(0, 30), up = !!f.up.value; if (!name) return 'キャラの名前を入れてください。';
      const x = { name, uploaded: up, map: up ? '' : f.map.value, server: up ? '' : f.server.value.trim().slice(0, 10), at: now(),
        maps: Object.fromEntries(ms.map((m, i) => [m, f['t' + i].checked ? c?.maps[m] || 1 : 0]).filter(([, v]) => v)) };
      const beaten = Object.fromEntries(Object.entries(bosses).filter(([, v]) => v)); if (!c && Object.keys(beaten).length) x.bosses = beaten;
      change(d => c ? edit(d, 'chars', c.id, x) : put(d, 'chars', { id: newId(), bosses: {}, ...x }));
    });
  });
}
// ボスを倒した記録：難易度ごとに 1＝ガンマ、2＝ベータ、4＝アルファ を足した数で残す
function bossFields(c, bosses) {
  const on = (k, bit) => (bosses[k] || 0) & bit ? 'pri' : '';
  const inTribe = m => c?.maps[m] > 0, maps = MAPS.filter(m => BOSSES[m]).sort((a, b) => inTribe(b) - inTribe(a));
  const row = (m, d) => `<div class="boss"><span${d.ascend ? ' class="chere"' : ''}>${d.ascend ? '★' : ''}${esc(d.n)}</span><span class="tiers">${(d.tiers ? TIERS : ['倒した']).map((t, i) => `<button class="${on(`${m}|${d.n}`, 1 << i)}" data-k="${esc(`${m}|${d.n}`)}" data-bit="${1 << i}">${t}</button>`).join('')}</span></div>`;
  return `<p class="small">倒した難易度を押すと色がつきます。最後に「保存」を押してください。★のボスはレベル上限が上がります（ガンマ+5・ベータ+10・アルファ+15）。</p>
    <p id="cap" style="color:var(--acc);font-weight:700"></p>
    <div class="brow"><b style="color:var(--acc)">ボス以外で上限が上がるもの</b>${CAP_EXTRAS.map(([k, l, lv]) => `<button class="full ${on(k, 1)}" data-k="${esc(k)}" data-bit="1">${esc(l)}（+${lv}）</button>`).join('')}</div>
    ${maps.map(m => `<div class="brow"><b style="color:var(--acc)">${esc(m)}</b>${inTribe(m) ? '<span class="chere">（トライブ加入）</span>' : ''}${BOSSES[m].map(d => row(m, d)).join('')}</div>`).join('')}`;
}
function bossMount(box, bosses) {
    const cap = () => box.querySelector('#cap').textContent = `このキャラのレベル上限：Lv ${levelCap(bosses)}（最大 ${MAX_CAP}）`; cap();
    box.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k, bit = +b.dataset.bit; bosses[k] = (bosses[k] || 0) ^ bit; b.classList.toggle('pri', !!(bosses[k] & bit)); cap();
    }));
}
function bossForm(c) {
  const bosses = { ...c.bosses };
  openModal(`<h2>${esc(c.name)} のボス</h2>${bossFields(c, bosses)}${saveBtns('保存')}`, box => {
    bossMount(box, bosses);
    modalSave(box, async () => { change(d => edit(d, 'chars', c.id, { bosses: nums(bosses), at: now() })); });
  });
}

/* ---------- 全体描画 ---------- */
function render() {
  if (!data) return;
  $('#topbar').hidden = view === 'home'; $('#homeHead').hidden = view !== 'home';
  $('#topTitle').textContent = view === 'bases' ? (openMap || '拠点一覧') : view === 'chars' ? (openChar ? 'キャラクター' : 'キャラ一覧') : '設定';
  const fm = $('#fMap').value;
  $('#fMap').innerHTML = '<option value="">すべてのマップ</option>' + [...new Set(bases.map(b => b.map))].map(m => `<option${m === fm ? ' selected' : ''}>${esc(m)}</option>`).join('');
  if (view === 'bases') renderBases();
  renderKeep();
  if (view === 'home') renderHome();
  if (view === 'chars') renderChars();
}
setInterval(() => { if ((view === 'bases' || view === 'home') && !$('#modal').classList.contains('on')) render(); }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
