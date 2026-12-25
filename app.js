// ARK Keeper 共有版（第2段階）
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import { signInAnonymously, onAuthStateChanged, initializeAuth, inMemoryPersistence, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, browserPopupRedirectResolver, updateCurrentUser, GoogleAuthProvider, linkWithPopup, signInWithCredential, signOut } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, doc, collection, getDoc, getDocFromServer, getDocs, getDocsFromServer, setDoc as rawSet,
  writeBatch as rawBatch, runTransaction as rawTx, onSnapshot, query, orderBy, limit, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const CONFIG = {
  apiKey: "AIzaSyDw7fjXbEq1hKuAlc108R15QltVEOxW-Oc",
  authDomain: "ark-keeper.firebaseapp.com",
  projectId: "ark-keeper",
  storageBucket: "ark-keeper.firebasestorage.app",
  messagingSenderId: "903040536540",
  appId: "1:903040536540:web:53c663516da98332208919"
};
const app = initializeApp(CONFIG);
// iPhoneやスマホのブラウザでは、Firebaseが「ログインの小窓」の準備（外部の部品の読みこみ）を終えるまで起動が止まり、1分近く待つことがある。
// 先に画面を出し、準備はあとで warmPopup がする。保存場所は getAuth と同じなので、今のログインはそのまま続く。（Firebaseの版を上げるときは、ここを確かめること）
let popupBox = null;
class LatePopup extends browserPopupRedirectResolver {
  constructor() { super(); popupBox = this; }
  get _shouldInitProactively() { return false; }
}
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence], popupRedirectResolver: LatePopup });
const db = getFirestore(app);

/* ---------- 書きこみ（スマホアプリと同じ決まり） ---------- */
// チームの書類を変えたら、その書類に updatedAt を入れ、チームの「版」(ver) を1つ進める。
// スマホアプリは版が変わったときだけ読みに行くので、これがないとアプリ側に変更が出ない。
const TEAM_COLL = /^teams\/([^/]+)\/(members|bases|timers|gens|todos|chars)\/[^/]+$/;
function tracked(w, d = db) {
  const vers = {}, teamWritten = new Set();
  const note = (ref, del) => {
    const p = ref.path.split('/'), m = TEAM_COLL.exec(ref.path);
    if (p[0] === 'teams' && p.length === 2) teamWritten.add(p[1]);
    if (m) (vers[m[1]] ||= {})[`ver.${del ? 'del_' : ''}${m[2]}`] = increment(1);
    return !!m;
  };
  return {
    get: ref => w.get(ref),
    set(ref, data) { w.set(ref, note(ref) ? { ...data, updatedAt: serverTimestamp() } : data); },
    update(ref, data) { w.update(ref, note(ref) ? { ...data, updatedAt: serverTimestamp() } : data); },
    delete(ref) { note(ref, true); w.delete(ref); },
    finish() { for (const t in vers) if (!teamWritten.has(t)) w.update(doc(d, 'teams', t), vers[t]); }
  };
}
const writeBatch = (d = db) => { const b = rawBatch(d), t = tracked(b, d); t.commit = () => { t.finish(); return b.commit(); }; return t; };
const runTransaction = (_, fn) => rawTx(db, async tx => { const t = tracked(tx); await fn(t); t.finish(); });
const one = (op, ...a) => { const b = writeBatch(); b[op](...a); return b.commit(); };
const setDoc = (ref, data) => one('set', ref, data), updateDoc = (ref, data) => one('update', ref, data), deleteDoc = ref => one('delete', ref);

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
const fmtDate = t => { if (t == null) return '—'; const d = new Date(t); return `${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const parts = ms => { ms = Math.max(0, ms); return {d:Math.floor(ms/D), h:Math.floor(ms%D/H), m:Math.floor(ms%H/MIN)}; };
const remTxt = ms => { if (ms <= 0) return '期限切れ'; const p = parts(ms); return `${p.d}日 ${p.h}時間 ${p.m}分`; };
// 大小をつけて出す。いちばん大きい単位が特大。0日・0時間は出さない
const remHTML = (ms, over = '期限切れ') => {
  if (ms <= 0) return `<span class="over">${over}</span>`;
  const p = parts(ms), u = [[p.d, '日'], [p.h, '時間'], [p.m, '分']], from = p.d > 0 ? 0 : p.h > 0 ? 1 : 2;
  return u.slice(from).map(([n, t], i) => `<b${i ? '' : ' class="top"'}>${n}</b><small>${t}</small>`).join('');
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
const KIND = {update:'更新', manual:'手動修正', undo:'取り消し', fuel:'燃料'};
// 燃料：1個あたりの秒数（ガソリンは ARK Wiki、エレメント系はユーザーが確かめた値）
const DEF_FUELS = [{k:'gas',label:'ガソリン',sec:3600},{k:'element',label:'エレメント',sec:18*3600},{k:'shard',label:'エレメントシャード',sec:648},{k:'red',label:'レッドエレメント',sec:22*3600},{k:'custom',label:'カスタム',sec:3600}];
const secText = s => s >= 3600 && s % 3600 === 0 ? `${s / 3600}時間` : s >= 60 ? `${Math.floor(s / 60)}分${s % 60 ? (s % 60) + '秒' : ''}` : `${s}秒`;
const genLevel = ms => ms <= 0 ? {c:'var(--dead)',t:'■ 停止'} : ms < 6*H ? {c:'var(--crit)',t:'‼ もうすぐ切れる',crit:1} : ms < 24*H ? {c:'var(--bad)',t:'! 残りわずか'} : {c:'var(--ok)',t:'⚡︎ 稼働中'};
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { const a = new Uint32Array(8); crypto.getRandomValues(a); return [...a].map(n => CODE_CHARS[n % CODE_CHARS.length]).join(''); };
const newId = () => doc(collection(db, '_')).id;
const online = () => navigator.onLine !== false;
const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch(e){} } };

/* ---------- 状態 ---------- */
let uid = null, myTeams = [], tid = null, team = null, me = null;
let members = [], bases = [], timers = [], history = [], gens = [];
let offset = 0, lastSync = null, unsubs = [], histUnsub = null, view = 'home';
const sel = new Set();
const now = () => Date.now() + offset;          // サーバー時刻に合わせた「今」
const baseOf = id => bases.find(b => b.id === id);
const timerOf = id => timers.find(t => t.id === id);
const genOf = id => gens.find(g => g.id === id);
const fuels = () => team?.fuels?.length ? team.fuels : DEF_FUELS;
const fuelOf = k => fuels().find(f => f.k === k) || DEF_FUELS.find(f => f.k === k) || DEF_FUELS[0];
const fuelSec = counts => Object.entries(counts || {}).reduce((s, [k, n]) => s + n * fuelOf(k).sec, 0);
const targetOf = h => (h.tcoll === 'gens' ? genOf : timerOf)(h.timerId);
const where = b => b ? `${b.map}・サーバー${b.server}${b.name ? '・' + b.name : ''}` : '（拠点なし）';
const presets = () => team?.presets?.length ? team.presets : DEF_PRESETS;
const isAdmin = () => me?.role === 'admin';
// リーダーと権限の設定（リーダーが決める）：all＝全員、admin＝管理者とリーダー、leader＝リーダーだけ
const leaderId = () => team ? (team.leader || team.createdBy) : null;
const isLeader = () => !!me && leaderId() === uid;
const permAdd = () => team?.perms?.add || 'all', permDel = () => team?.perms?.del || 'admin';
const allowed = lv => !!me && (lv === 'all' || (lv === 'admin' && (isAdmin() || isLeader())) || (lv === 'leader' && isLeader()));
const canAdd = () => allowed(permAdd()), canDel = () => allowed(permDel());
const canManage = () => isAdmin() || isLeader();
// 除名・役割の変更：リーダーはリーダー以外の全員、管理者は一般メンバーだけ
const canKick = m => m.id !== uid && m.id !== leaderId() && (isLeader() || (isAdmin() && m.role !== 'admin'));
const seenOf = m => (m.seen?.toMillis?.() ?? m.joinedAt?.toMillis?.() ?? 0);
const AWAY_DAYS = 30;
const PERM = { all: '全員', admin: '管理者とリーダー', leader: 'リーダーだけ' };
let showDeleted = false;

/* ---------- モーダル ---------- */
function openModal(html, onMount) {
  $('#box').innerHTML = html; $('#box').querySelectorAll('form').forEach(f => f.addEventListener('submit', e => e.preventDefault())); $('#modal').classList.add('on');
  $('#box').querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  onMount && onMount($('#box'));
  $('#box').scrollTop = 0; $('#box').focus();
}
function closeModal() { $('#modal').classList.remove('on'); }
function info(title, msg) { openModal(`<h2>${esc(title)}</h2><p>${esc(msg)}</p><div class="mbtn"><span></span><button data-close>閉じる</button></div>`); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const errText = e => {
  const c = e?.code || '';
  if (c.includes('permission')) return '権限がありません（メンバーから外れたか、他の人が先に変更した可能性があります）。';
  if (c.includes('unavailable') || !online()) return '通信できませんでした。電波のよい所でもう一度試してください。';
  if (c.includes('aborted') || c.includes('failed-precondition')) return '他のメンバーと同時に操作したため止めました。画面を確認してもう一度試してください。';
  return e?.message || '不明なエラーです。';
};

/* ---------- 起動・ログイン ---------- */
let switching = false;   // アカウントの切りかえ中は、途中で読みこみ直さない
onAuthStateChanged(auth, async user => {
  if (switching) return;
  if (!user) { try { await signInAnonymously(auth); } catch (e) { showGate(`ログインできませんでした：${errText(e)}`); } return; }
  uid = user.uid;
  // 時計合わせとチームの読みこみは同時に。時計が遅いときは待たずに進み、届いたら合わせる
  await Promise.all([Promise.race([syncClock(), wait(5000)]), loadMyTeams()]);
  for (let i = 0; i < 2 && !teamsLoaded; i++) { $('#loading').textContent = '読み込み中…（通信に時間がかかっています）'; await loadMyTeams(); }
  if (teamsLoaded && !myTeams.some(t => t.personal)) await createPersonal();
  if (!teamsLoaded) { showGate('通信できませんでした。電波のよい所で開き直してください。'); return; }
  const saved = store.get('ak.team');
  const pick = myTeams.find(t => t.id === saved) || myTeams.find(t => t.personal) || myTeams[0];
  if (pick) { openTeam(pick.id); listenChars(); loadSpaces(); } else showGate();
  if (!googleOf(user)) warmPopup();
});

// 自分だけが見られる「個人の管理」を作る（招待コードは発行しない）
async function createPersonal() {
  try {
    const teamId = newId(), b = writeBatch(db), nick = store.get('ak.nick') || 'わたし';
    b.set(doc(db, 'teams', teamId), { name: '個人の管理', code: newCode(), personal: true, createdBy: uid, createdAt: serverTimestamp(), presets: DEF_PRESETS });
    b.set(doc(db, 'teams', teamId, 'members', uid), { nick, role: 'admin', code: 'PERSONAL', joinedAt: serverTimestamp() });
    b.set(doc(db, 'users', uid, 'teams', teamId), { name: '個人の管理', personal: true, joinedAt: serverTimestamp() });
    await b.commit();
    await loadMyTeams();
  } catch (e) { /* 失敗してもチーム利用はできる */ }
}
const sortedTeams = () => myTeams.slice().sort((a, b) => (b.personal ? 1 : 0) - (a.personal ? 1 : 0));
const teamLabel = t => t.personal ? '👤 個人の管理' : '👥 ' + t.name;

async function syncClock() {
  try {
    const t0 = Date.now();
    await rawSet(doc(db, 'users', uid), { seen: serverTimestamp() }, { merge: true });
    const s = await getDocFromServer(doc(db, 'users', uid));
    const server = s.data().seen.toMillis();
    offset = server - Math.round((t0 + Date.now()) / 2);
  } catch (e) { offset = 0; }
}
let teamsLoaded = false;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function loadMyTeams() {
  try {
    const s = await getDocsFromServer(collection(db, 'users', uid, 'teams'));   // 通信できないときに「チームなし」とまちがえないよう、必ずサーバーから
    myTeams = s.docs.map(d => ({ id: d.id, ...d.data() })); teamsLoaded = true;
  } catch (e) { myTeams = []; teamsLoaded = false; }
}

/* ---------- 参加・作成画面 ---------- */
function showGate(msg) {
  stopListening(); tid = null; team = null; me = null;
  $('#loading').hidden = true; $('#gate').hidden = false; $('#appView').hidden = true;
  $('#gNick').value = store.get('ak.nick') || '';
  $('#gErr').textContent = msg || '';
  $('#gBack').hidden = !myTeams.length;
}
$('#gBack').addEventListener('click', () => { const t = myTeams.find(x => x.personal) || myTeams[0]; t && openTeam(t.id); });
const gateNick = () => {
  const n = $('#gNick').value.trim();
  if (!n) { $('#gErr').textContent = 'ニックネームを入れてください。'; $('#gNick').focus(); return null; }
  store.set('ak.nick', n); return n.slice(0, 20);
};
let gateBusy = false;
$('#joinForm').addEventListener('submit', async e => {
  e.preventDefault(); if (gateBusy) return;
  const nick = gateNick(); if (!nick) return;
  const code = $('#gCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) { $('#gErr').textContent = '招待コードは8文字です。'; return; }
  if (!online()) { $('#gErr').textContent = 'オフラインのため参加できません。'; return; }
  gateBusy = true; $('#gErr').textContent = '確認しています…';
  try {
    const c = await getDoc(doc(db, 'codes', code));
    if (!c.exists()) throw { code: 'not-found' };
    const teamId = c.data().teamId;
    await setDoc(doc(db, 'teams', teamId, 'members', uid), { nick, role: 'member', code, joinedAt: serverTimestamp() });
    const t = await getDoc(doc(db, 'teams', teamId));
    await setDoc(doc(db, 'users', uid, 'teams', teamId), { name: t.data().name, joinedAt: serverTimestamp() });
    await loadMyTeams(); openTeam(teamId); setView('bases');
  } catch (err) {
    $('#gErr').textContent = err.code === 'not-found' || err.code?.includes('permission')
      ? 'その招待コードは見つかりません。管理者に最新のコードを聞いてください。' : errText(err);
  } finally { gateBusy = false; }
});
$('#createForm').addEventListener('submit', async e => {
  e.preventDefault(); if (gateBusy) return;
  const nick = gateNick(); if (!nick) return;
  const name = $('#gTeam').value.trim().slice(0, 30);
  if (!name) { $('#gErr').textContent = 'チーム名を入れてください。'; return; }
  if (!online()) { $('#gErr').textContent = 'オフラインのため作成できません。'; return; }
  gateBusy = true; $('#gErr').textContent = '作成しています…';
  try {
    const teamId = newId(), code = newCode(), b = writeBatch(db);
    b.set(doc(db, 'teams', teamId), { name, code, createdBy: uid, createdAt: serverTimestamp(), presets: DEF_PRESETS });
    b.set(doc(db, 'teams', teamId, 'members', uid), { nick, role: 'admin', code, joinedAt: serverTimestamp() });
    b.set(doc(db, 'codes', code), { teamId });
    b.set(doc(db, 'users', uid, 'teams', teamId), { name, joinedAt: serverTimestamp() });
    await b.commit();
    await loadMyTeams(); openTeam(teamId); setView('bases');
  } catch (err) { $('#gErr').textContent = errText(err); } finally { gateBusy = false; }
});

/* ---------- チームを開く（リアルタイム購読） ---------- */
function stopListening() { unsubs.forEach(u => u()); unsubs = []; histUnsub?.(); histUnsub = null; }
// 最後にアプリを使った日を記録（チームごと、6時間に1回まで）
// 書くとチームの「版」も進み、その通知でまたここに来る。書き終わる前・失敗したあとに何度も送らないよう、10分に1回までにする
const touchTried = {};
async function touch(teamId) {
  const k = 'ak.seen.' + teamId, last = +(store.get(k) || 0);
  if (Date.now() - last < 6 * H || Date.now() - (touchTried[teamId] || 0) < 10 * MIN) return;
  touchTried[teamId] = Date.now();
  try { await updateDoc(doc(db, 'teams', teamId, 'members', uid), { seen: serverTimestamp() }); store.set(k, String(Date.now())); } catch (e) {}
}
function openTeam(teamId) {
  stopListening(); sel.clear(); editing.clear(); openMap = null;
  tid = teamId; store.set('ak.team', teamId);
  team = null; me = null; members = []; bases = []; timers = []; history = []; gens = [];
  $('#loading').hidden = true; $('#gate').hidden = true; $('#appView').hidden = false;
  const synced = s => { if (!s.metadata.fromCache) { lastSync = Date.now(); renderSync(); } };
  const fail = err => {
    if (err.code?.includes('permission')) {   // 除名された・脱退した
      deleteDoc(doc(db, 'users', uid, 'teams', teamId)).catch(()=>{});
      myTeams = myTeams.filter(t => t.id !== teamId);
      showGate('このチームのメンバーではなくなりました。');
    }
  };
  const T = (...p) => doc(db, 'teams', teamId, ...p), C = (...p) => collection(db, 'teams', teamId, ...p);
  unsubs.push(onSnapshot(T(), { includeMetadataChanges: true }, s => { team = s.data(); synced(s); render(); if (team && !team.personal) touch(teamId); }, fail));
  unsubs.push(onSnapshot(C('members'), s => { members = s.docs.map(d => ({ id: d.id, ...d.data() })); me = members.find(m => m.id === uid) || null; render(); }, fail));
  unsubs.push(onSnapshot(C('bases'), s => { bases = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, fail));
  unsubs.push(onSnapshot(C('timers'), { includeMetadataChanges: true }, s => { timers = s.docs.map(d => ({ id: d.id, ...d.data() })); synced(s); render(); }, fail));
  unsubs.push(onSnapshot(C('gens'), s => { gens = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, fail));
  if (view === 'team' && myTeams.find(t => t.id === teamId)?.personal) view = 'bases';
  if (view === 'history') listenHistory();
  showView(); render();
}
// 更新履歴は「履歴」タブを開いたときだけ読む（新しい順に100件）
function listenHistory() {
  if (histUnsub || !tid) return;
  histUnsub = onSnapshot(query(collection(db, 'teams', tid, 'history'), orderBy('at', 'desc'), limit(100)), s => {
    history = s.docs.map(d => { const x = d.data(); return { id: d.id, ...x, at: x.at?.toMillis?.() ?? now() }; }); render();
  }, () => { histUnsub = null; });
}

/* ---------- 画面切り替え ---------- */
function showView() {
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-current', x.dataset.v === view || (x.dataset.v === 'home' && view === 'chars')));
  document.querySelectorAll('#appView main > section').forEach(s => s.hidden = s.id !== 'v-' + view);
}
function setView(v) {
  view = v; showView(); render(); scrollTo(0, 0);
  if (v === 'history') listenHistory();
  if (v === 'home') loadSpaces();
}
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));
$('#teamSel').addEventListener('change', e => { const v = e.target.value; if (v === '__new') { showGate(); return; } if (v === '__home') return;
  openTeam(v); if (view === 'home' || view === 'chars') setView('bases'); });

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
      <div class="meta"><span class="when"><b class="num">${fmtDate(t.expiresAt)}</b> に消滅</span><span>最終更新 ${esc(t.by)}（記録 ${fmtDate(t.appAt)}）</span></div></div></div>
      <div class="acts"><label><input type="checkbox" data-sel="${esc(t.id)}" ${sel.has(t.id) ? 'checked' : ''}>選ぶ</label><button data-man="${esc(t.id)}">残り時間を入力</button><button class="pri" data-up="${esc(t.id)}">更新</button></div>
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
    <div class="meta"><span class="when"><b class="num">${fmtDate(g.expiresAt)}</b> に切れる</span><span>${cnt}・最終記録 ${esc(g.by)}（${fmtDate(g.appAt)}）</span></div></div></div>` : '<div class="meta">燃料をまだ記録していません</div>'}
    <div class="acts"><span style="margin-right:auto"></span><button class="pri" data-fuel="${esc(g.id)}">燃料を記録</button></div>
  </article>`;
}
function recordFuel(id) {
  const g = genOf(id); if (!g) return; const seenRev = g.rev, main = g.fuel || 'gas';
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
    ok.addEventListener('change', () => go.disabled = !ok.checked || !online());
    go.addEventListener('click', async () => {
      const c = counts(); if (fuelSec(c) <= 0) { er.textContent = '燃料の数を入れてください。'; return; }
      if (fuelSec(c) >= 999 * 86400) { er.textContent = '燃料が多すぎます（合計で999日分まで）。数がまちがっていないか確かめてください。'; return; }
      if (!online()) { er.textContent = 'オフラインのため記録できません。'; return; }
      if (go.dataset.busy) return; go.dataset.busy = 1; go.disabled = true; go.textContent = '送信中…';
      try {
        await runTransaction(db, async tx => {
          const s = await tx.get(doc(db, 'teams', tid, 'gens', id)); const x = s.data();
          if (!s.exists() || x.rev !== seenRev) throw { code: 'aborted' };
          const t1 = now(), after = t1 + fuelSec(c) * 1000, hid = newId();
          const cm = Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
          tx.set(doc(db, 'teams', tid, 'history', hid), { timerId: id, tcoll: 'gens', label: x.name + '（燃料）', base: where(baseOf(x.baseId)), kind: 'fuel',
            before: x.expiresAt, after, by: me.nick, byUid: uid, at: serverTimestamp() });
          tx.update(s.ref, { expiresAt: after, counts: cm, appAt: t1, by: me.nick, byUid: uid, last: hid, rev: x.rev + 1 });
        });
        closeModal(); render();
      } catch (err) {
        er.textContent = (err.code === 'aborted' ? '他のメンバーが先に記録しました。画面の最新の値を見てからもう一度操作してください。' : errText(err)) + '（記録はされていません）';
        go.textContent = '記録する'; delete go.dataset.busy; go.disabled = !ok.checked;
      }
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

/* ---------- 更新（個別・一括・手動入力） ---------- */
function confirmUpdate(ids, manual) {
  const ts = ids.map(timerOf).filter(Boolean); if (!ts.length) return;
  const seen = Object.fromEntries(ts.map(t => [t.id, t.rev]));   // 確認画面を開いた時点の版
  const b = baseOf(ts[0].baseId), t0 = now();
  const newExp = t => manual ? t0 + manual.ms : t0 + t.durMin * MIN;
  const rows = ts.map(t => `<li><b>${esc(t.label)}</b>：<span class="num">${remTxt(t.expiresAt - t0)}</span> → <span class="num" style="color:var(--acc)">${remTxt(newExp(t) - t0)}</span><br><span class="small">新しい消滅予定 ${fmtDate(newExp(t))}</span></li>`).join('');
  openModal(`<h2>${manual ? '残り時間を手動で記録' : ts.length > 1 ? `${ts.length}件をまとめて更新` : 'タイマーを更新'}</h2>
    <dl class="kv"><dt>マップ</dt><dd>${esc(b?.map)}</dd><dt>サーバー番号</dt><dd class="num">${esc(b?.server)}</dd>${b?.name ? `<dt>拠点名</dt><dd>${esc(b.name)}</dd>` : ''}</dl>
    <ul class="ulist">${rows}</ul>
    <label class="chk"><input type="checkbox" id="ok">ARK内で実際に消滅タイマーが更新されたことを確認しました</label>
    <p class="err" id="mErr">${online() ? '' : 'オフラインのため更新できません。'}</p>
    <div class="mbtn"><button data-close>やめる</button><button class="pri" id="go" disabled>更新を確定</button></div>`,
  box => {
    const ok = box.querySelector('#ok'), go = box.querySelector('#go'), er = box.querySelector('#mErr');
    ok.addEventListener('change', () => go.disabled = !ok.checked || !online());
    go.addEventListener('click', async () => {
      if (go.dataset.busy) return;
      if (!online()) { er.textContent = 'オフラインのため更新できません。'; return; }
      go.dataset.busy = 1; go.disabled = true; go.textContent = '送信中…'; er.textContent = '';
      try {
        await runTransaction(db, async tx => {
          const snaps = [];
          for (const t of ts) snaps.push(await tx.get(doc(db, 'teams', tid, 'timers', t.id)));
          snaps.forEach(s => { if (!s.exists() || s.data().rev !== seen[s.id]) throw { code: 'aborted' }; });
          const t1 = now();
          snaps.forEach(s => {
            const x = s.data(), hid = newId(), after = manual ? t1 + manual.ms : t1 + x.durMin * MIN;
            tx.set(doc(db, 'teams', tid, 'history', hid), { timerId: s.id, label: x.label, base: where(baseOf(x.baseId)),
              kind: manual ? 'manual' : 'update', before: x.expiresAt, after, by: me.nick, byUid: uid, at: serverTimestamp() });
            tx.update(s.ref, { expiresAt: after, gameAt: t1, appAt: t1, by: me.nick, byUid: uid, last: hid, rev: x.rev + 1 });
          });
        });
        ids.forEach(i => sel.delete(i)); closeModal(); render();
      } catch (err) {
        er.textContent = (err.code === 'aborted' ? '他のメンバーが先に更新しました。画面の最新の値を見てからもう一度操作してください。' : errText(err)) + '（更新はされていません）';
        go.textContent = '更新を確定'; delete go.dataset.busy; go.disabled = !ok.checked;
      }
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

/* ---------- 履歴・取り消し ---------- */
function renderHistory() {
  const undone = new Map(history.filter(h => h.kind === 'undo').map(h => [h.undoOf, h]));
  const hiddenN = history.filter(h => !targetOf(h)).length;
  $('#showDel').hidden = !(hiddenN > 0 || showDeleted);
  $('#showDel').textContent = showDeleted ? '消したタイマーの履歴をかくす' : `消したタイマーの履歴も表示（${hiddenN}件）`;
  const list = history.filter(h => showDeleted || targetOf(h));
  $('#histList').innerHTML = list.length ? list.map(h => {
    const t = targetOf(h), u = undone.get(h.id);
    const latest = h.kind !== 'undo' && t && t.last === h.id && !u;
    const mayUndo = latest && (h.byUid === uid || isAdmin() || isLeader());
    return `<div class="hrow"><div><span class="kind">${KIND[h.kind] || esc(h.kind)}</span><span class="k">${esc(h.label)}</span>　<span class="small">${esc(h.base)}${t ? '' : h.tcoll === 'gens' ? '（この発電機は削除ずみ）' : '（このタイマーは削除ずみ）'}</span></div>
      <div>${esc(h.by)}・<span class="num">${fmtDate(h.at)}</span></div>
      <div>${h.tcoll === 'gens' ? '燃料切れの予定' : '消滅予定'} <span class="num">${fmtDate(h.before)}</span> → <span class="num">${fmtDate(h.after)}</span></div>
      ${h.reason ? `<div>理由：${esc(h.reason)}</div>` : ''}
      ${u ? `<div style="color:var(--warn)">${esc(u.by)} が ${fmtDate(u.at)} に取り消し済み</div>` : ''}
      ${mayUndo ? `<div><button class="danger" data-undo="${esc(h.id)}">この更新を取り消す</button></div>`
        : latest ? '<div class="small">取り消せるのは更新した本人か管理者・リーダーです</div>'
        : (h.kind !== 'undo' && !u && t) ? '<div class="small">この後に新しい更新があるため取り消せません</div>' : ''}</div>`;
  }).join('') : '<div class="empty">まだ更新履歴はありません。</div>';
}
$('#showDel').addEventListener('click', () => { showDeleted = !showDeleted; renderHistory(); });
$('#histList').addEventListener('click', e => {
  const id = e.target.dataset.undo; if (!id) return;
  const h = history.find(x => x.id === id), t = h && targetOf(h); if (!t) return; const coll = h.tcoll === 'gens' ? 'gens' : 'timers';
  openModal(`<h2>更新を取り消す</h2><dl class="kv"><dt>対象</dt><dd>${esc(h.label)}</dd><dt>拠点</dt><dd>${esc(h.base)}</dd><dt>今の予定</dt><dd class="num">${fmtDate(t.expiresAt)}</dd><dt>戻した後</dt><dd class="num" style="color:var(--warn)">${fmtDate(h.before)}（残り ${remTxt(h.before - now())}）</dd></dl>
    <label class="field">取り消す理由（必須）<input id="rs" maxlength="80" placeholder="例：押し間違えた"></label>
    <p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="danger" id="go">取り消しを確定</button></div>`,
  box => {
    const go = box.querySelector('#go'), er = box.querySelector('#mErr');
    go.addEventListener('click', async () => {
      const rs = box.querySelector('#rs').value.trim();
      if (!rs) { er.textContent = '理由を入れてください。'; return; }
      if (!online()) { er.textContent = 'オフラインのため取り消せません。'; return; }
      if (go.dataset.busy) return; go.dataset.busy = 1; go.disabled = true; go.textContent = '送信中…';
      try {
        await runTransaction(db, async tx => {
          const s = await tx.get(doc(db, 'teams', tid, coll, t.id)); const x = s.data();
          if (!s.exists() || x.last !== h.id) throw { code: 'aborted' };
          const hid = newId();
          tx.set(doc(db, 'teams', tid, 'history', hid), { timerId: t.id, tcoll: coll, label: h.label, base: h.base, kind: 'undo', undoOf: h.id,
            before: x.expiresAt, after: h.before, by: me.nick, byUid: uid, at: serverTimestamp(), reason: rs });
          tx.update(s.ref, { expiresAt: h.before, last: hid, rev: x.rev + 1, by: me.nick + '（取り消し）', byUid: uid, appAt: now() });
        });
        closeModal(); render();
      } catch (err) {
        er.textContent = (err.code === 'aborted' ? 'この間に新しい更新があったため取り消せません。' : errText(err)) + '（取り消しはされていません）';
        go.textContent = '取り消しを確定'; delete go.dataset.busy; go.disabled = false;
      }
    });
  });
});

/* ---------- 拠点タブ（マップの一覧 → 拠点／期限が近い順） ---------- */
let listMode = 'base', openMap = null;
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
const millis = v => v?.toMillis?.() ?? (typeof v === 'number' ? v : 0);
// −／＋ で数をえらぶ
const stepVal = i => Math.min(+i.max, Math.max(+i.min, parseInt(i.value) || 0));
const stepper = (name, val, min, max, unit) => `<div class="step"><button type="button" data-step="-1" aria-label="へらす">−</button><label><input type="number" inputmode="numeric" name="${name}" min="${min}" max="${max}" value="${val}">${unit}</label><button type="button" data-step="1" aria-label="ふやす">＋</button></div>`;
$('#box').addEventListener('click', e => {
  const b = e.target.closest('[data-step]'); if (!b) return;
  const i = b.parentNode.querySelector('input'); i.value = (parseInt(i.value) || 0) + +b.dataset.step; i.value = stepVal(i);
});

$('#mBase').addEventListener('click', () => { listMode = 'base'; render(); });
$('#mDue').addEventListener('click', () => { listMode = 'due'; render(); });
$('#regBtn').addEventListener('click', () => registerBase(openMap));
$('#mapBack').addEventListener('click', () => { openMap = null; render(); scrollTo(0, 0); });

function renderBases() {
  const due = listMode === 'due';
  $('#mBase').className = due ? '' : 'pri'; $('#mDue').className = due ? 'pri' : '';
  $('#permNote').textContent = team?.personal || due ? '' : `追加：${PERM[permAdd()]}　削除：${PERM[permDel()]}（リーダーが決めます）`;
  // 拠点があるマップと、（個人の管理では）キャラがいるマップを一覧に出す
  const maps = [...new Set(bases.map(b => b.map).concat(team?.personal ? chars.filter(c => !c.uploaded && c.map).map(c => c.map) : []))].sort((a, b) => mapOrder(a) - mapOrder(b));
  if (openMap && !maps.includes(openMap)) openMap = null;
  $('#fMap').hidden = !due; $('#regBtn').hidden = due || !canAdd(); $('#mapBack').hidden = due || !openMap;
  $('#baseList').hidden = due; $('#list').hidden = !due;
  if (due) { renderTimers(); return; }
  $('#bulk').classList.remove('on');
  const t0 = now();
  if (!openMap) {
    $('#baseList').innerHTML = maps.length ? maps.map(m => {
      const bs = bases.filter(b => b.map === m), cs = charsOn(m), w = Math.min(...bs.map(b => worstOf(b.id)), Infinity);
      return `<button class="mapcard" data-map="${esc(m)}" style="--c:${edgeOf(w, t0)}"><span class="mt"><b>${esc(m)}</b>${cs.length ? '<span class="cmark">★ キャラ</span>' : ''}<span class="arrow">›</span></span>
        <span class="small">${bs.length ? `拠点 ${bs.length}か所・${w === Infinity ? 'タイマーなし' : 'いちばん近い期限'}` : '拠点なし'}</span>
        ${w === Infinity ? '' : `<span class="rbox">${ring(worstPct(bs, w, t0), w - t0)}<span class="rem num">${remHTML(w - t0)}</span></span>`}
        ${cs.length ? `<span class="chere">いるキャラ：${cs.map(c => esc(c.name)).join('、')}</span>` : ''}</button>`;
    }).join('') : `<div class="empty">拠点がまだありません。${canAdd() ? '「＋ 拠点を登録」から、建材・ペット・発電機までまとめて登録できます。' : ''}</div>`;
    return;
  }
  const bs = bases.filter(b => b.map === openMap).sort((a, b) => worstOf(a.id) - worstOf(b.id)), here = charsOn(openMap);
  $('#baseList').innerHTML = `<h2 class="mapname">${esc(openMap)}<small>${bs.length}か所</small></h2>
    ${here.length ? `<p class="chere">★ このマップにいるキャラ：${here.map(c => esc(c.name) + (c.server ? `（サーバー ${esc(c.server)}）` : '')).join('、')}</p>` : ''}
    ${bs.length ? bs.map(b => baseCard(b, t0)).join('') : '<div class="empty">このマップには拠点がありません。</div>'}`;
}

function baseCard(b, t0) {
  const ts = baseTimers(b.id), gs = gens.filter(g => g.baseId === b.id).sort((x, y) => String(x.name).localeCompare(String(y.name), 'ja'));
  const ed = editing.has(b.id), id = esc(b.id), picked = ts.filter(t => sel.has(t.id)).length;
  const info = [b.patrolCount > 0 ? `巡回 ${b.patrolCount}か所` : '', b.patrol ? '巡回：' + b.patrol : '', b.memo || '', b.petsMemo ? 'ペットのメモ：' + b.petsMemo : ''].filter(Boolean);
  const tRows = ts.map(t => {
    const ms = t.expiresAt - t0, L = level(ms), on = sel.has(t.id);
    return `<div class="brow${on ? ' sel' : ''}" style="--c:${L.c}"><div class="t"><label class="pick"><input type="checkbox" data-sel="${esc(t.id)}"${on ? ' checked' : ''}><b>${ICON[t.type] || ICON.other}${esc(t.label)}</b></label><span class="badge">${L.t}</span></div>
      <div class="rbox">${ring(pctOf(ms, t.durMin * MIN), ms)}<div><div class="rem num">${remHTML(ms)}</div><div class="acts end"><span class="when${ed ? ' wide' : ''}"><b class="num">${fmtDate(t.expiresAt)}</b> に消滅<br>最終更新 ${esc(t.by)}</span>${ed && canDel() ? `<button class="danger" data-dt="${esc(t.id)}">削除</button>` : ''}${t.type !== 'dino' && canSwap() ? `<button data-mat="${esc(t.id)}">建材変更</button>` : ''}<button data-man="${esc(t.id)}">残りを入力</button></div></div></div></div>`;
  }).join('');
  const gRows = gs.map(g => {
    const ms = g.expiresAt - t0, L = genLevel(ms), f = hasFuel(g);
    return `<div class="brow" style="--c:${f ? L.c : 'var(--dead)'}"><div class="t"><b>${ICON.power}${esc(g.name)}</b>${f ? `<span class="badge">${L.t}</span>` : ''}</div>
      <div class="rbox">${ring(f ? pctOf(ms, fuelSec(g.counts) * 1000) : 0, f ? ms : 0, true)}<div>${f ? `<div class="rem num">${remHTML(ms, '燃料切れ')}</div>` : '<div style="color:var(--warn)">燃料をまだ記録していません</div>'}<div class="acts end">${f ? `<span class="when${ed ? ' wide' : ''}"><b class="num">${fmtDate(g.expiresAt)}</b> に切れる<br>${fuelText(g)}</span>` : ''}${ed && canDel() ? `<button class="danger" data-dg="${esc(g.id)}">削除</button>` : ''}${ed && canAdd() ? `<button data-rg="${esc(g.id)}">名前</button>` : ''}<button class="pri" data-fuel="${esc(g.id)}">燃料を記録</button></div></div></div></div>`;
  }).join('');
  const pets = b.petsOut ? `<b style="color:var(--warn)">出している</b>・${b.petsFed ? `エサやり済み（${ago(millis(b.petsFedAt))}）` : '<span style="color:#ffa3b8">エサやりまだ</span>'}${dinoOf(b.id) ? '' : '<span class="small">（恐竜のタイマーなし）</span>'}` : '<b>しまっている</b>';
  return `<div class="panel" style="border-color:${edgeOf(worstOf(b.id), t0)}">
    <div class="trow top0"><div>${b.name ? `<div class="srv">サーバー <span class="num">${esc(b.server)}</span></div><h2 class="bname">${esc(b.name)}</h2>` : `<h2 class="bname">サーバー <span class="num">${esc(b.server)}</span></h2>`}${info.map(x => `<div class="patrol">${esc(x)}</div>`).join('')}</div>
      ${canAdd() || canDel() ? `<button data-ed="${id}"${ed ? ' class="pri"' : ''}>${ed ? '完了' : '編集'}</button>` : ''}</div>
    ${ed && canAdd() ? `<button class="full" data-eb="${id}">拠点の情報を変える</button>` : ''}
    ${tRows}
    ${ts.length ? `<div class="row">${ts.length > 1 ? `<button data-all="${id}">${picked === ts.length ? 'チェックを外す' : 'すべてチェック'}</button>` : ''}<button class="pri grow" data-upsel="${id}"${picked ? '' : ' disabled'}>${picked ? `チェックした${picked}件を更新` : '更新するものにチェック'}</button></div>` : ''}
    ${gRows}
    <div class="pets"><span>恐竜・ペット：${pets}</span><button data-pets="${id}">変える</button></div>
    ${canAdd() ? `<div class="row" style="margin-top:8px"><button data-at="${id}">＋ タイマー</button><button data-ag="${id}">＋ 発電機</button></div>` : ''}
    ${ed && canDel() ? `<button class="danger full" data-db="${id}">この拠点を削除</button>` : ''}
  </div>`;
}

$('#baseList').addEventListener('change', e => { const id = e.target.dataset.sel; if (!id) return; e.target.checked ? sel.add(id) : sel.delete(id); renderBases(); });
$('#baseList').addEventListener('click', e => {
  const bt = e.target.closest('button'); if (!bt) return; const d = bt.dataset;
  if (d.map) { openMap = d.map; render(); scrollTo(0, 0); }
  if (d.ed) { editing.has(d.ed) ? editing.delete(d.ed) : editing.add(d.ed); render(); }
  if (d.man) manualInput(d.man);
  if (d.mat) changeMat(d.mat);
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
  if (d.dt) { const t = timerOf(d.dt); askDelete(`タイマー「${t.label}」を削除します。`, async () => { await deleteDoc(doc(db, 'teams', tid, 'timers', t.id)); sel.delete(t.id); }); }
  if (d.dg) { const g = genOf(d.dg); askDelete(`「${g.name}」を削除します。`, () => deleteDoc(doc(db, 'teams', tid, 'gens', g.id))); }
  if (d.db) {
    const b = baseOf(d.db);
    askDelete(`${where(b)} の拠点と、そのタイマー・発電機をすべて削除します。`, async () => {
      const w = writeBatch(db);
      timers.filter(t => t.baseId === b.id).forEach(t => w.delete(doc(db, 'teams', tid, 'timers', t.id)));
      gens.filter(g => g.baseId === b.id).forEach(g => w.delete(doc(db, 'teams', tid, 'gens', g.id)));
      w.delete(doc(db, 'teams', tid, 'bases', b.id)); await w.commit();
    });
  }
});
function askDelete(msg, fn) {
  openModal(`<h2>確認</h2><p>${esc(msg)}更新履歴は残ります。</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="danger" id="go">OK</button></div>`,
    box => box.querySelector('#go').addEventListener('click', async ev => {
      const go = ev.currentTarget; if (go.dataset.busy) return; go.dataset.busy = 1; go.disabled = true;
      try { await fn(); closeModal(); render(); } catch (err) { box.querySelector('#mErr').textContent = errText(err); delete go.dataset.busy; go.disabled = false; }
    }));
}
// モーダルの「保存」ボタンの共通処理（fn が文字を返したら、入力のまちがいとして出す）
function modalSave(box, fn) {
  box.querySelector('#go').addEventListener('click', async ev => {
    const go = ev.currentTarget; if (go.dataset.busy) return; const err = box.querySelector('#mErr');
    if (!online()) { err.textContent = 'オフラインのため保存できません。'; return; }
    go.dataset.busy = 1; err.textContent = '送信中…';
    try { const msg = await fn(); if (msg) { err.textContent = msg; delete go.dataset.busy; return; } closeModal(); render(); }
    catch (e) { err.textContent = errText(e); delete go.dataset.busy; }
  });
}
const saveBtns = label => `<p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">${label}</button></div>`;
const mapSel = v => `<select name="map">${MAPS.map(m => `<option${m === v ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>`;
const timerDoc = (bid, p, label) => {
  const t1 = now(), dur = Math.round(p.d * 1440);
  return { baseId: bid, label: label || p.label, type: p.type, durMin: dur, expiresAt: t1 + dur * MIN, gameAt: t1, appAt: t1, by: me.nick, byUid: uid, last: null, rev: 0 };
};

// 発電機：同じ種類に ①②… と番号をつける。置き場所があれば（ ）でつける
const genKind = g => g.kind || ((g.fuel || 'gas') === 'gas' ? 'gen' : 'tek');
const GEN_LABEL = { gen: '発電機', tek: 'TEKジェネレーター' };
const circled = n => n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : `(${n})`;
const genName = (kind, n, place) => (GEN_LABEL[kind] + circled(n) + (place ? `（${place}）` : '')).slice(0, 40);
const genDoc = (bid, kind, name) => {
  const t1 = now();
  return { baseId: bid, name, kind, fuel: kind === 'tek' ? 'element' : 'gas', expiresAt: t1, counts: {}, appAt: t1, by: me.nick, byUid: uid, last: null, rev: 0 };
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
      const out = f.out.checked, fed = out && f.fed.checked, bid = newId(), w = writeBatch(db), at = serverTimestamp();
      w.set(doc(db, 'teams', tid, 'bases', bid), { map: f.map.value, server, name: '', patrolCount: stepVal(f.patrol), memo: f.memo.value.trim().slice(0, 100), createdBy: uid,
        petsOut: out, petsFed: fed, petsCount: 0, petsMemo: '', petsBy: me.nick, petsByUid: uid, petsAt: at, ...(fed ? { petsFedAt: at } : {}) });
      mats.filter(p => f['on_' + p.k].checked).concat(out ? [dp] : []).forEach(p => w.set(doc(db, 'teams', tid, 'timers', newId()), timerDoc(bid, p)));
      for (const [kind, n] of [['gen', stepVal(f.genN)], ['tek', stepVal(f.tekN)]])
        for (let i = 1; i <= n; i++) w.set(doc(db, 'teams', tid, 'gens', newId()), genDoc(bid, kind, genName(kind, i)));
      await w.commit();
    });
  });
}
function baseForm(b) {
  if (!b) return;
  openModal(`<h2>拠点を編集</h2><form class="form" id="rf">${baseFields(b)}</form>${saveBtns('保存')}`, box => {
    const f = box.querySelector('#rf');
    modalSave(box, async () => {
      const server = f.server.value.trim().slice(0, 10); if (!server) return 'サーバー番号を入れてください。';
      await updateDoc(doc(db, 'teams', tid, 'bases', b.id), { map: f.map.value, server, patrolCount: stepVal(f.patrol), memo: f.memo.value.trim().slice(0, 100) });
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
      await setDoc(doc(db, 'teams', tid, 'timers', newId()), { ...timerDoc(bid, p, f.l.value.trim().slice(0, 40)), durMin: dur, expiresAt: now() + dur * MIN });
    });
  });
}
// 建材を変える（木造→石など）。日数（durMin）はルールで書きかえられないので、前のタイマーを消して新しい建材で作り直す（1回で保存）
const canSwap = () => canAdd() && canDel();
const buildPresets = () => presets().filter(p => p.k !== 'custom' && p.type !== 'dino');
function changeMat(id) {
  const t = timerOf(id); if (!t) return; const seenRev = t.rev, ps = buildPresets();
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
      try {
        await runTransaction(db, async tx => {
          const ref = doc(db, 'teams', tid, 'timers', id), s = await tx.get(ref);
          if (!s.exists() || s.data().rev !== seenRev) throw { code: 'aborted' };
          tx.delete(ref);
          tx.set(doc(db, 'teams', tid, 'timers', nid), { ...timerDoc(t.baseId, p, named ? f.l.value.trim().slice(0, 40) : ''), expiresAt: expOfNew(p, now(), s.data().expiresAt) });
        });
      } catch (err) { if (err.code === 'aborted') return '他のメンバーが先に更新しました。いったん閉じて、最新の値を見てからもう一度操作してください。'; throw err; }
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
      const kind = f.kind.value, have = gens.filter(g => g.baseId === bid && genKind(g) === kind).length, w = writeBatch(db);
      for (let i = 1, n = stepVal(f.n); i <= n; i++) w.set(doc(db, 'teams', tid, 'gens', newId()), genDoc(bid, kind, genName(kind, have + i, f.place.value.trim())));
      await w.commit();
    });
  });
}
function renameGen(id) {
  const g = genOf(id); if (!g) return;
  openModal(`<h2>発電機の名前を変える</h2><form class="form" id="gf"><label class="wide">名前<input name="nm" maxlength="40" value="${esc(g.name)}" placeholder="例：発電機①（北の畑）"></label></form>${saveBtns('保存')}`,
  box => modalSave(box, async () => {
    const v = box.querySelector('#gf').nm.value.trim().slice(0, 40); if (!v) return '名前を入れてください。';
    await updateDoc(doc(db, 'teams', tid, 'gens', id), { name: v });
  }));
}
// 恐竜・ペット：出したら恐竜の消滅タイマーをつける（追加できる人）。しまったら恐竜のタイマーも消す（削除できる人）
function petsForm(id) {
  const b = baseOf(id); if (!b) return; const dt = dinoOf(id), dp = dinoPreset();
  const note = dt ? (canDel() ? 'しまうと、この拠点の恐竜のタイマーも消えます。' : 'しまっても、恐竜のタイマーは残ります（消せる人に消してもらってください）。')
    : (canAdd() ? `出すと、恐竜の消滅タイマー（${dp.d}日・満タン）がつきます。` : '出しても、恐竜のタイマーはつきません（追加できる人につけてもらってください）。');
  openModal(`<h2>恐竜・ペットの状態</h2><p class="small" style="margin-top:0">${esc(where(b))}</p><form id="pf">
    <label class="chk thin"><input type="checkbox" name="out"${b.petsOut ? ' checked' : ''}>出している（チェックなし＝しまっている）</label>
    <label class="chk thin" id="fedRow"${b.petsOut ? '' : ' hidden'}><input type="checkbox" name="fed"${b.petsFed ? ' checked' : ''}>エサやりをした</label></form>
    <p class="small">${esc(note)}</p>${saveBtns('保存')}`,
  box => {
    const f = box.querySelector('#pf');
    f.out.addEventListener('change', () => box.querySelector('#fedRow').hidden = !f.out.checked);
    modalSave(box, async () => {
      const out = f.out.checked, fed = out && f.fed.checked, w = writeBatch(db);
      w.update(doc(db, 'teams', tid, 'bases', id), { petsOut: out, petsFed: fed, petsBy: me.nick, petsByUid: uid, petsAt: serverTimestamp(), ...(fed && !b.petsFed ? { petsFedAt: serverTimestamp() } : {}) });
      if (out && !dt && canAdd()) w.set(doc(db, 'teams', tid, 'timers', newId()), timerDoc(id, dp));
      if (!out && dt && canDel()) { w.delete(doc(db, 'teams', tid, 'timers', dt.id)); sel.delete(dt.id); }
      await w.commit();
    });
  });
}

/* ---------- マイページ：あなただけのページ。拠点管理とキャラ管理の入り口 ---------- */
const spaces = {};   // 場所（個人の管理・チーム）ごとの { bases, exp[] }
let spacesAt = 0;
const expOf = (ts, gs) => ts.map(t => t.expiresAt).concat(gs.filter(hasFuel).map(g => g.expiresAt));
async function loadSpaces() {
  if (Date.now() - spacesAt < MIN) return; spacesAt = Date.now();
  await Promise.all(myTeams.filter(t => t.id !== tid).map(async t => {
    try {
      const [b, ts, gs] = await Promise.all(['bases', 'timers', 'gens'].map(c => getDocs(collection(db, 'teams', t.id, c))));
      spaces[t.id] = { bases: b.size, exp: expOf(ts.docs.map(d => d.data()), gs.docs.map(d => d.data())) };
      if (!t.personal) touch(t.id);
    } catch (e) { spacesAt = 0; /* 読めなかったら、次に開いたときにもう一度 */ }
  }));
  if (view === 'home') render();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && tid) loadSpaces(); });
function renderHome() {
  const t0 = now(), near = e => e.filter(x => x > t0 && x - t0 < 24 * H).length, dead = e => e.filter(x => x <= t0).length;
  const list = sortedTeams(), sum = f => list.reduce((s, t) => s + (spaces[t.id] ? f(spaces[t.id]) : 0), 0);
  const tn = sum(s => near(s.exp)), td = sum(s => dead(s.exp));
  const cnt = (n, d) => (n ? `　<span style="color:var(--bad);white-space:nowrap">24時間以内 ${n}件</span>` : '') + (d ? `　<span style="color:var(--sub);white-space:nowrap">期限切れ ${d}件</span>` : '');
  $('#homeBases').innerHTML = `<p style="margin:0 0 8px"><span class="count">登録拠点<b class="num">${sum(s => s.bases)}</b>件</span><br>${(tn || td) ? `<span class="count sm">${tn ? `<span style="color:var(--bad)">24時間以内<b class="num">${tn}</b>件</span>　` : ''}${td ? `<span style="color:var(--sub)">期限切れ<b class="num">${td}</b>件</span>` : ''}</span>` :  '<span class="small">期限が近いものはありません</span>'}</p>
    ${list.map(t => { const s = spaces[t.id]; return `<button class="line" data-space="${esc(t.id)}"><span>${esc(t.personal ? '個人' : `チーム「${t.name}」`)}　${s ? `${s.bases}件${cnt(near(s.exp), dead(s.exp))}` : '読み込み中…'}</span><span class="arrow">›</span></button>`; }).join('')}`;
  const cur = list.find(t => t.id === tid);   // 枠を押したときに開くところ（いま使っている管理）
  $('#openBases').textContent = list.length > 1 && cur ? `${cur.personal ? '個人' : `「${cur.name}」`}の拠点を開く ›` : '拠点一覧を開く ›';
  $('#homeChars').innerHTML = chars.length ? `<p style="margin:0 0 4px"><b>キャラ ${chars.length}人</b></p>${chars.slice().sort((a, b) => a.uploaded - b.uploaded || mapOrder(a.map) - mapOrder(b.map)).slice(0, 6).map(c => `<div>・${esc(c.name)}：${c.uploaded ? 'アップロード中' : esc(c.map)}</div>`).join('')}${chars.length > 6 ? `<div class="small">ほか ${chars.length - 6}人</div>` : ''}` : '<p class="small">キャラはまだ登録されていません。</p>';
}
$('#homeBases').addEventListener('click', e => { const b = e.target.closest('[data-space]'); if (!b) return; openMap = null; listMode = 'base'; if (b.dataset.space !== tid) openTeam(b.dataset.space); setView('bases'); });
// 枠のどこを押しても開く。中の行（個人・チームごと）は、押したものを開く
$('#tapBases').addEventListener('click', e => { if (e.target.closest('[data-space]') || !tid) return; openMap = null; listMode = 'base'; setView('bases'); });
$('#tapChars').addEventListener('click', () => { openChar = null; setView('chars'); });
document.addEventListener('touchstart', () => {}, { passive: true });   // iPhoneで、押している間の色を出すために必要

/* ---------- キャラクター（完全に個人のもの：いつも「個人の管理」に入れる） ---------- */
let chars = [], openChar = null, charUnsub = null;
const personalId = () => myTeams.find(t => t.personal)?.id;
const charsOn = m => chars.filter(c => !c.uploaded && c.map === m);
const charRef = id => doc(db, 'teams', personalId(), 'chars', id);
function listenChars() {
  const p = personalId(); if (charUnsub || !p) return;
  charUnsub = onSnapshot(collection(db, 'teams', p, 'chars'), s => {
    chars = s.docs.map(d => {
      const x = d.data(), bosses = { ...x.bosses }, old = 'The Island|オーバーシア';
      if (old in bosses) { bosses['The Island|監督者'] = bosses[old]; delete bosses[old]; }
      return { id: d.id, ...x, uploaded: !!x.uploaded, maps: x.maps || {}, bosses, at: millis(x.updatedAt) || now() };
    }).filter(c => c.byUid === uid).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja'));
    render();
  }, () => { charUnsub = null; });
}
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
    $('#charView').innerHTML = `<div class="bar"><button data-home>‹ マイページ</button></div><h2 class="mapname">キャラクター管理</h2>
      <p class="small">あなたのキャラだけの記録です（ほかの人には見えません）。押すと詳しく見られます。</p><button class="pri full" data-new>＋ キャラを登録</button>
      ${chars.length ? chars.map(x => `<button class="mapcard" data-char="${esc(x.id)}" style="--c:${x.uploaded ? 'var(--dead)' : 'var(--warn)'}"><span class="mt"><b style="color:var(--ink)">${esc(x.name)}</b><span class="num" style="color:var(--acc)">Lv上限 ${levelCap(x.bosses)}</span><span class="arrow">›</span></span><span class="${x.uploaded ? 'small' : 'chere'}">${esc(charPlace(x))}</span></button>`).join('') : '<div class="empty">キャラはまだ登録されていません。</div>'}`;
    return;
  }
  const tribe = MAPS.filter(m => c.maps[m] > 0), ex = CAP_EXTRAS.filter(([k]) => c.bosses[k] > 0).map(e => e[1]), byMap = {};
  Object.entries(c.bosses).filter(([k, v]) => v > 0 && k.includes('|') && !k.startsWith('extra|')).forEach(([k, v]) => (byMap[k.split('|')[0]] ||= []).push(bossText(k, v)));
  const bossMaps = Object.keys(byMap).sort((a, b) => mapOrder(a) - mapOrder(b));
  $('#charView').innerHTML = `<div class="bar"><button data-list>‹ キャラ一覧</button></div>
    <div class="panel" style="border-color:${c.uploaded ? 'var(--dead)' : 'var(--warn)'}"><div class="trow top0"><h2>${esc(c.name)}</h2><button data-edit>変える</button></div>
      <div class="small">今いるところ</div><b${c.uploaded ? '' : ' class="chere"'}>${esc(charPlace(c))}</b>
      <div class="small">トライブに入っているマップ</div><div>${tribe.length ? tribe.map(esc).join('、') : 'まだ入れていません'}</div><div class="small">記録した日：${fmtDate(c.at)}</div></div>
    <div class="panel" style="border-color:var(--acc)"><div class="trow top0"><h2>ボスとレベル上限</h2><button class="pri" data-boss>ボスを記録</button></div>
      <b>レベル上限：Lv <span class="num">${levelCap(c.bosses)}</span>（最大 ${MAX_CAP}）</b>
      ${bossMaps.length ? bossMaps.map(m => `<div class="brow"><b style="color:var(--acc)">${esc(m)}</b><div>${byMap[m].map(esc).join('、')}</div></div>`).join('') : '<p class="small">倒したボスはまだ入れていません。</p>'}
      ${ex.length ? `<div class="small">ほか：${ex.map(esc).join('、')}</div>` : ''}</div>`;
}
$('#charView').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, c = chars.find(x => x.id === openChar);
  if ('home' in d) setView('home');
  if ('list' in d) { openChar = null; render(); scrollTo(0, 0); }
  if (d.char) { openChar = d.char; render(); scrollTo(0, 0); }
  if ('new' in d) charForm(null);
  if ('edit' in d && c) charForm(c);
  if ('boss' in d && c) bossForm(c);
});
function charForm(c) {
  if (!personalId()) { info('登録できません', '個人の管理をまだ読みこめていません。電波のよい所で開き直してください。'); return; }
  const ms = MAPS.filter(m => m !== 'その他');
  openModal(`<h2>${c ? 'キャラを変える' : 'キャラを登録'}</h2><form id="cf"><div class="form"><label class="wide">キャラの名前<input name="nm" maxlength="30" value="${esc(c?.name)}" placeholder="例：あさの"></label>
      <label class="wide">いまどこ？<select name="up"><option value="">マップにいる</option><option value="1"${c?.uploaded ? ' selected' : ''}>アップロード中</option></select></label></div>
    <div class="form" id="cMap" style="margin-top:10px"${c?.uploaded ? ' hidden' : ''}><label>マップ${mapSel(c?.map || MAPS[0])}</label><label>サーバー番号（なくてもよい）<input name="server" inputmode="numeric" maxlength="10" value="${esc(c?.server)}" placeholder="例：2154"></label></div>
    <h3 class="sub2">トライブに入っているマップ</h3>${ms.map((m, i) => `<label class="chk thin"><input type="checkbox" name="t${i}"${c?.maps[m] > 0 ? ' checked' : ''}>${esc(m)}</label>`).join('')}</form>
    ${saveBtns('保存')}${c ? '<button class="danger full" id="cDel">このキャラを削除</button>' : ''}`,
  box => {
    const f = box.querySelector('#cf');
    f.up.addEventListener('change', () => box.querySelector('#cMap').hidden = !!f.up.value);
    box.querySelector('#cDel')?.addEventListener('click', () => askDelete(`キャラ「${c.name}」を削除します。`, async () => { await deleteDoc(charRef(c.id)); openChar = null; }));
    modalSave(box, async () => {
      const name = f.nm.value.trim().slice(0, 30), up = !!f.up.value; if (!name) return 'キャラの名前を入れてください。';
      const x = { name, uploaded: up, map: up ? '' : f.map.value, server: up ? '' : f.server.value.trim().slice(0, 10), by: me?.nick || store.get('ak.nick') || 'わたし', byUid: uid,
        maps: Object.fromEntries(ms.map((m, i) => [m, f['t' + i].checked ? c?.maps[m] || 1 : 0]).filter(([, v]) => v)) };
      await (c ? updateDoc(charRef(c.id), x) : setDoc(charRef(newId()), x));
    });
  });
}
// ボスを倒した記録：難易度ごとに 1＝ガンマ、2＝ベータ、4＝アルファ を足した数で残す
function bossForm(c) {
  const bosses = { ...c.bosses }, on = (k, bit) => (bosses[k] || 0) & bit ? 'pri' : '';
  const maps = MAPS.filter(m => BOSSES[m]).sort((a, b) => (c.maps[b] > 0) - (c.maps[a] > 0));
  const row = (m, d) => `<div class="boss"><span${d.ascend ? ' class="chere"' : ''}>${d.ascend ? '★' : ''}${esc(d.n)}</span><span class="tiers">${(d.tiers ? TIERS : ['倒した']).map((t, i) => `<button class="${on(`${m}|${d.n}`, 1 << i)}" data-k="${esc(`${m}|${d.n}`)}" data-bit="${1 << i}">${t}</button>`).join('')}</span></div>`;
  openModal(`<h2>${esc(c.name)} のボス</h2><p class="small">倒した難易度を押すと色がつきます。最後に「保存」を押してください。★のボスはレベル上限が上がります（ガンマ+5・ベータ+10・アルファ+15）。</p>
    <p id="cap" style="color:var(--acc);font-weight:700"></p>
    <div class="brow"><b style="color:var(--acc)">ボス以外で上限が上がるもの</b>${CAP_EXTRAS.map(([k, l, lv]) => `<button class="full ${on(k, 1)}" data-k="${esc(k)}" data-bit="1">${esc(l)}（+${lv}）</button>`).join('')}</div>
    ${maps.map(m => `<div class="brow"><b style="color:var(--acc)">${esc(m)}</b>${c.maps[m] > 0 ? '<span class="chere">（トライブ加入）</span>' : ''}${BOSSES[m].map(d => row(m, d)).join('')}</div>`).join('')}${saveBtns('保存')}`,
  box => {
    const cap = () => box.querySelector('#cap').textContent = `このキャラのレベル上限：Lv ${levelCap(bosses)}（最大 ${MAX_CAP}）`; cap();
    box.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.k, bit = +b.dataset.bit; bosses[k] = (bosses[k] || 0) ^ bit; b.classList.toggle('pri', !!(bosses[k] & bit)); cap();
    }));
    modalSave(box, async () => { await updateDoc(charRef(c.id), { bosses }); });
  });
}

/* ---------- チーム管理 ---------- */
function renderTeam() {
  $('#code').textContent = team?.personal ? '' : (team?.code || '');
  $('#regen').hidden = !isAdmin();
  const L = leaderId(), rank = m => m.id === L ? 0 : m.role === 'admin' ? 1 : 2;
  $('#leaderPanel').hidden = !isLeader();
  if (isLeader()) {
    $('#permAdd').value = permAdd(); $('#permDel').value = permDel();
    const others = members.filter(m => m.id !== uid);
    $('#giveTo').innerHTML = others.length ? others.map(m => `<option value="${esc(m.id)}">${esc(m.nick)}</option>`).join('') : '<option value="">（ほかのメンバーがいません）</option>';
    $('#giveBtn').disabled = !others.length;
  }
  const noLeader = !team?.personal && members.length > 0 && !members.some(m => m.id === L);
  const lm = members.find(m => m.id === L);
  const away = !team?.personal && lm && seenOf(lm) > 0 && now() - seenOf(lm) > AWAY_DAYS * D;
  $('#awayPanel').hidden = !(away && isAdmin() && !isLeader());
  if (away && lm) $('#awayText').textContent = `リーダーの${lm.nick}さんが最後にアプリを使ったのは ${fmtDate(seenOf(lm))} です。管理者のあなたがリーダーを引き継げます。`;
  $('#noLeaderPanel').hidden = !(noLeader && isAdmin());
  if (noLeader && isAdmin()) $('#newLeader').innerHTML = members.map(m => `<option value="${esc(m.id)}">${esc(m.nick)}</option>`).join('');
  $('#memList').innerHTML = members.slice().sort((a, b) => rank(a) - rank(b)).map(m => `
    <div class="trow"><span><b>${esc(m.nick)}</b>${m.id === uid ? '（あなた）' : ''}　<span class="kind">${m.id === L ? 'リーダー' : m.role === 'admin' ? '管理者' : 'メンバー'}</span><br><span class="small">最後に使った日 ${fmtDate(seenOf(m))}</span></span>
    ${canKick(m) ? `<span class="row"><button data-role="${esc(m.id)}">${m.role === 'admin' ? '一般にする' : '管理者にする'}</button><button class="danger" data-kick="${esc(m.id)}">除名</button></span>` : ''}</div>`).join('');
}
$('#copyCode').addEventListener('click', async () => {
  const txt = `ARK Keeper のチーム「${team?.name}」に参加してね\n${location.origin}${location.pathname}\n招待コード：${team?.code}`;
  try { await navigator.clipboard.writeText(txt); $('#copyCode').textContent = 'コピーしました'; } catch (e) { $('#copyCode').textContent = 'コピーできませんでした'; }
  setTimeout(() => $('#copyCode').textContent = '招待文をコピー', 2000);
});
$('#regen').addEventListener('click', () => askDelete('招待コードを新しくします。古いコードでは参加できなくなります（今のメンバーはそのまま）。', async () => {
  const code = newCode(), b = writeBatch(db);
  b.update(doc(db, 'teams', tid), { code }); b.set(doc(db, 'codes', code), { teamId: tid });
  if (team.code) b.delete(doc(db, 'codes', team.code));
  await b.commit();
}));
$('#memList').addEventListener('click', e => {
  const r = e.target.dataset.role, k = e.target.dataset.kick;
  if (r) { const m = members.find(x => x.id === r); askDelete(`${m.nick} を${m.role === 'admin' ? '一般メンバー' : '管理者'}にします。`, () => updateDoc(doc(db, 'teams', tid, 'members', r), { role: m.role === 'admin' ? 'member' : 'admin' })); }
  if (k) { const m = members.find(x => x.id === k); askDelete(`${m.nick} をチームから外します。`, () => deleteDoc(doc(db, 'teams', tid, 'members', k))); }
});
async function setTeam(fields, okMsg) {
  if (!online()) { info('できません', 'オフラインのため変更できません。'); return; }
  try { await updateDoc(doc(db, 'teams', tid), fields); } catch (err) { info('変更できませんでした', errText(err)); render(); }
}
$('#permAdd').addEventListener('change', () => setTeam({ perms: { add: $('#permAdd').value, del: permDel() } }));
$('#permDel').addEventListener('change', () => setTeam({ perms: { add: permAdd(), del: $('#permDel').value } }));
$('#giveBtn').addEventListener('click', () => {
  const id = $('#giveTo').value; const m = members.find(x => x.id === id); if (!m) return;
  askDelete(`${m.nick} にリーダーをゆずります。あなたは今の役割のまま残り、権限の設定は変えられなくなります。`, () => updateDoc(doc(db, 'teams', tid), { leader: id }));
});
$('#takeBtn').addEventListener('click', () => askDelete('あなたがこのチームのリーダーになります。', () => updateDoc(doc(db, 'teams', tid), { leader: uid })));
$('#newLeaderBtn').addEventListener('click', () => {
  const id = $('#newLeader').value; const m = members.find(x => x.id === id); if (!m) return;
  askDelete(`${m.nick} をリーダーにします。`, () => updateDoc(doc(db, 'teams', tid), { leader: id }));
});
$('#leave').addEventListener('click', () => {
  if (isLeader() && members.length > 1) { info('脱退できません', 'あなたはリーダーです。先に「リーダーをゆずる」で、ほかのメンバーにゆずってください。'); return; }
  askDelete(`チーム「${team?.name}」から脱退します。`, async () => {
    const id = tid; stopListening();
    await deleteDoc(doc(db, 'teams', id, 'members', uid));
    await deleteDoc(doc(db, 'users', uid, 'teams', id)).catch(() => {});
    await loadMyTeams(); const p = myTeams.find(x => x.personal) || myTeams[0]; delete spaces[id]; p ? openTeam(p.id) : showGate('チームから脱退しました。');
  });
});

/* ---------- Googleアカウント（PCとスマホで同じデータを使う） ---------- */
const googleOf = u => u?.providerData.find(p => p.providerId === 'google.com');
function renderAccount() {
  const g = googleOf(auth.currentUser);
  $('#accText').textContent = g ? `${g.email || 'Googleアカウント'} とつながっています。ほかの端末でも同じGoogleアカウントでログインすると、同じデータが使えます。`
    : 'Googleでログインすると、PCとスマホで同じデータが使えます。今のデータはそのまま残ります。ログインしなくても、今までどおり使えます。';
  $('#gLogin').hidden = !!g; $('#gLogout').hidden = !g;
  $('#gLogin').disabled = popupState === 'loading'; $('#gLogin').textContent = popupState === 'loading' ? 'ログインの準備中…' : 'Googleでログイン';
}
// ログインの小窓の準備。押してから準備すると、Safariが小窓を止めてしまうので、先にしておく
let popupState = '';
async function warmPopup() {
  if (popupState) return; popupState = 'loading'; renderAccount();
  try { await popupBox._initialize(auth); popupState = 'ready'; } catch (e) { popupState = ''; }   // 失敗しても、押したときにもう一度準備する
  renderAccount();
}
async function switchAccount(fn) {
  switching = true; stopListening();
  try { await fn(); store.set('ak.team', ''); } finally { location.reload(); }
}
// 別の端末で使っているGoogleアカウントへ切りかえる。この端末の記録は、先にそのアカウントへ写す
function askMerge(cred) {
  openModal(`<h2>別の端末のデータに切りかえます</h2><p>このGoogleアカウントは、別の端末で使われています。この端末に記録があれば、そのアカウントに足してから切りかえます。参加中のチームも引きつぎます。</p>
    <p class="small">個人の更新履歴は引きつがれません。両方の端末に同じ拠点を登録していると2つ並ぶので、いらないほうを消してください。</p>
    <p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="pri" id="go">まとめて切りかえる</button></div>`,
  box => box.querySelector('#go').addEventListener('click', async ev => {
    const go = ev.currentTarget, err = box.querySelector('#mErr'); if (go.disabled) return;
    if (!online()) { err.textContent = 'オフラインのため切りかえられません。'; return; }
    go.disabled = true; err.textContent = 'まとめています…（画面を閉じないでください）';
    try {
      await loadMyTeams(); if (!teamsLoaded) throw { code: 'unavailable' };
      const app2 = initializeApp(CONFIG, 'google-' + Date.now()), auth2 = initializeAuth(app2, { persistence: inMemoryPersistence });
      const u2 = (await signInWithCredential(auth2, cred)).user;
      await mergeInto(getFirestore(app2), u2.uid);
      await switchAccount(() => updateCurrentUser(auth, u2));
    } catch (e) { err.textContent = `切りかえられませんでした。この端末の記録はそのままです。${errText(e)}`; go.disabled = false; }
  }));
}
// 今の uid の記録を uid2 に写す。途中で失敗しても、もう一度やれば続きから（写したものは同じIDなので二重にならない）
async function mergeInto(db2, uid2) {
  const list = async (d, ...p) => (await getDocsFromServer(collection(d, ...p))).docs;
  const teams2 = (await list(db2, 'users', uid2, 'teams')).map(d => ({ id: d.id, ...d.data() }));
  let pid = teams2.find(t => t.personal)?.id;
  const nick0 = store.get('ak.nick') || 'わたし', left = [];
  if (!pid) {
    pid = newId(); const b = writeBatch(db2);
    b.set(doc(db2, 'teams', pid), { name: '個人の管理', code: newCode(), personal: true, createdBy: uid2, createdAt: serverTimestamp(), presets: DEF_PRESETS });
    b.set(doc(db2, 'teams', pid, 'members', uid2), { nick: nick0, role: 'admin', code: 'PERSONAL', joinedAt: serverTimestamp() });
    b.set(doc(db2, 'users', uid2, 'teams', pid), { name: '個人の管理', personal: true, joinedAt: serverTimestamp() });
    await b.commit();
  }
  for (const t of myTeams) {
    if (t.personal) {
      for (const c of ['bases', 'timers', 'gens', 'chars']) {
        const have = new Set((await list(db2, 'teams', pid, c)).map(d => d.id));
        const add = (await list(db, 'teams', t.id, c)).filter(d => !have.has(d.id));
        for (let i = 0; i < add.length; i += 200) {
          const b = writeBatch(db2);
          for (const d of add.slice(i, i + 200)) {
            const x = d.data();
            if (c === 'bases') { x.createdBy = uid2; if ('petsByUid' in x) x.petsByUid = uid2; } else x.byUid = uid2;
            if (c === 'timers' || c === 'gens') { x.rev = 0; x.last = null; }
            b.set(doc(db2, 'teams', pid, c, d.id), x);
          }
          await b.commit();
        }
      }
      continue;
    }
    let td, ms;
    try { td = (await getDocFromServer(doc(db, 'teams', t.id))).data(); ms = await list(db, 'teams', t.id, 'members'); }
    catch (e) { if (e?.code?.includes('permission')) continue; throw e; }   // もう抜けているチーム
    const m1 = ms.find(m => m.id === uid)?.data(), m2 = ms.find(m => m.id === uid2)?.data(); if (!td || !m1) continue;
    const b = writeBatch(db2), T = (...p) => doc(db, 'teams', t.id, ...p), L = td.leader || td.createdBy;
    if (!m2) b.set(doc(db2, 'teams', t.id, 'members', uid2), { nick: m1.nick, role: 'member', code: td.code, joinedAt: serverTimestamp() });
    b.set(doc(db2, 'users', uid2, 'teams', t.id), { name: td.name, joinedAt: serverTimestamp() });
    await b.commit();
    if (m1.role === 'admin' && m2?.role !== 'admin' && L !== uid2) await updateDoc(T('members', uid2), { role: 'admin' });
    if (L === uid) await updateDoc(T(), { leader: uid2 });
    left.push(t.id);
  }
  // 全部写せてから、前の自分をチームから外す（名前が2つ並ばないように）
  for (const id of left) await deleteDoc(doc(db, 'teams', id, 'members', uid)).catch(() => {});
}
let accBusy = false;
$('#gLogin').addEventListener('click', async () => {
  if (accBusy) return; accBusy = true; $('#accErr').textContent = '';
  const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await linkWithPopup(auth.currentUser, provider);   // uid は変わらないので、データもそのまま
    renderAccount(); info('ログインしました', 'ほかの端末でも、同じGoogleアカウントでログインしてください。');
  } catch (e) {
    const c = e?.code || '';
    if (c === 'auth/credential-already-in-use') {
      const cred = GoogleAuthProvider.credentialFromError(e);
      askMerge(cred);
    } else if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') { /* 自分で閉じた */ }
    else $('#accErr').textContent = c === 'auth/popup-blocked' ? 'ログインの小窓がブラウザに止められました。ポップアップを許可して、もう一度押してください。' : `ログインできませんでした：${errText(e)}`;
  } finally { accBusy = false; }
});
$('#gLogout').addEventListener('click', () => openModal('<h2>ログアウト</h2><p>この端末からログアウトします。データは消えません。もう一度同じGoogleアカウントでログインすると、また使えます。</p><div class="mbtn"><button data-close>やめる</button><button class="danger" id="go">ログアウト</button></div>',
  box => box.querySelector('#go').addEventListener('click', () => switchAccount(() => signOut(auth)))));

/* ---------- 設定 ---------- */
function renderSettings() {
  renderAccount();
  if (document.activeElement !== $('#nickIn')) $('#nickIn').value = me?.nick || '';
  if (!$('#fuelList').contains(document.activeElement)) renderFuels();
  $('#presetList').innerHTML = presets().map((p, i) => `<div class="trow"><span>${esc(p.label)}</span><label class="row">${isAdmin() ? `<input type="number" min="0.1" max="60" step="0.5" data-pi="${i}" value="${p.d}" class="w90">` : `<b class="num">${p.d}</b>`}日</label></div>`).join('');
  $('#presetNote').textContent = isAdmin() ? '変更はチーム全員に反映されます。' : '変更できるのは管理者です。';
}
function renderFuels() {
  $('#fuelNote').textContent = isAdmin() ? '変更はチーム全員に反映されます（分で入れます）。' : '変更できるのは管理者です。';
  $('#fuelList').innerHTML = fuels().map((f, i) => `<div class="trow"><span>${esc(f.label)}</span><label class="row">${isAdmin() ? `<input type="number" min="0.01" step="0.01" data-fi="${i}" value="${Math.round(f.sec / 60 * 100) / 100}" class="w90">分` : `<b class="num">${secText(f.sec)}</b>`}</label></div>`).join('');
}
$('#fuelList').addEventListener('change', async e => {
  const i = e.target.dataset.fi; if (i == null) return; const m = parseFloat(e.target.value);
  if (!(m > 0 && m <= 100000)) return;
  const fs = fuels().map(f => ({ ...f })); fs[i].sec = Math.round(m * 60);
  try { await updateDoc(doc(db, 'teams', tid), { fuels: fs }); } catch (err) { info('保存できませんでした', errText(err)); }
});
$('#presetList').addEventListener('change', async e => {
  const i = e.target.dataset.pi; if (i == null) return; const v = parseFloat(e.target.value);
  if (!(v > 0 && v <= 60)) return;
  const ps = presets().map(p => ({ ...p })); ps[i].d = v;
  try { await updateDoc(doc(db, 'teams', tid), { presets: ps }); } catch (err) { info('保存できませんでした', errText(err)); }
});
$('#nickForm').addEventListener('submit', async e => {
  e.preventDefault(); const v = $('#nickIn').value.trim().slice(0, 20); if (!v) return;
  try { await updateDoc(doc(db, 'teams', tid, 'members', uid), { nick: v }); store.set('ak.nick', v); $('#nickSaved').textContent = '保存しました'; }
  catch (err) { $('#nickSaved').textContent = errText(err); }
});
$('#bkCopy').addEventListener('click', async () => {
  const j = JSON.stringify({ exportedAt: new Date(now()).toISOString(), team: { name: team?.name }, bases, timers, gens, history, chars }, null, 1);
  $('#bk').value = j;
  try { await navigator.clipboard.writeText(j); $('#bkCopy').textContent = 'コピーしました'; } catch (e) { $('#bk').select(); $('#bkCopy').textContent = '上の文字を選んでコピーしてください'; }
});

/* ---------- 全体描画 ---------- */
function renderSync() {
  $('#net').textContent = online() ? `● 同期 ${lastSync ? fmtDate(lastSync) : '中…'}` : '● オフライン（更新できません）';
  $('#net').style.color = online() ? 'var(--ok)' : 'var(--bad)';
}
function render() {
  if (!tid) return;
  const t0 = now();
  if (team && lastSync) spaces[tid] = { bases: bases.length, exp: expOf(timers, gens) };
  const list = sortedTeams(), myPage = view === 'home' || view === 'chars';
  $('#teamSel').innerHTML = (myPage ? '<option value="__home" selected>マイページ</option>' : '') + list.map(t => `<option value="${esc(t.id)}"${!myPage && t.id === tid ? ' selected' : ''}>${esc(teamLabel(t.id === tid && team ? { ...team } : t))}</option>`).join('') + '<option value="__new">＋ チームに参加・作成</option>';
  const personal = !!team?.personal;
  document.body.classList.toggle('personal', personal); document.body.classList.toggle('mypage', myPage);
  $('#modeNote').textContent = myPage ? 'ここはあなただけのページです。' : personal ? 'ここはあなただけが見られる個人の管理です。' : `チーム「${team?.name || ''}」のメンバー全員で共有しています。`;
  $('#nickShow').textContent = me?.nick || '';
  $('#roleShow').textContent = isLeader() ? 'リーダー' : isAdmin() ? '管理者' : 'メンバー';
  renderSync();
  $('#sBase').textContent = bases.length;
  $('#sNear').textContent = timers.filter(t => t.expiresAt > t0 && t.expiresAt - t0 < 24 * H).length;
  $('#sDead').textContent = timers.filter(t => t.expiresAt <= t0).length;
  $('#sMem').textContent = members.length;
  const fm = $('#fMap').value;
  $('#fMap').innerHTML = '<option value="">すべてのマップ</option>' + [...new Set(bases.map(b => b.map))].map(m => `<option${m === fm ? ' selected' : ''}>${esc(m)}</option>`).join('');
  if (view === 'bases') renderBases();
  if (view === 'history') renderHistory();
  if (view === 'team') renderTeam();
  if (view === 'settings') renderSettings();
  if (view === 'home') renderHome();
  if (view === 'chars') renderChars();
}
addEventListener('online', () => { renderSync(); render(); });
addEventListener('offline', () => { renderSync(); render(); });
setInterval(() => { if ((view === 'bases' || view === 'home') && !$('#modal').classList.contains('on')) render(); }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
