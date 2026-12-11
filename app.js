// ARK Keeper 共有版（第2段階）
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, doc, collection, getDoc, getDocFromServer, setDoc, updateDoc, deleteDoc,
  writeBatch, runTransaction, onSnapshot, query, orderBy, limit, serverTimestamp, getDocs
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyDw7fjXbEq1hKuAlc108R15QltVEOxW-Oc",
  authDomain: "ark-keeper.firebaseapp.com",
  projectId: "ark-keeper",
  storageBucket: "ark-keeper.firebasestorage.app",
  messagingSenderId: "903040536540",
  appId: "1:903040536540:web:53c663516da98332208919"
});
const auth = getAuth(app);
const db = getFirestore(app);

/* ---------- 定数・小道具 ---------- */
const MAPS = ['The Island','Scorched Earth','The Center','Aberration','Extinction','Ragnarok','Valguero','Astraeos','Lost Colony','Genesis Part 1','その他'];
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
const remHTML = ms => { if (ms <= 0) return '期限切れ'; const p = parts(ms); return `${p.d}<small>日</small>${p.h}<small>時間</small>${p.m}<small>分</small>`; };
const level = ms => ms <= 0 ? {c:'var(--dead)',t:'✕ 期限切れ'} : ms < 6*H ? {c:'var(--crit)',t:'‼ 緊急',crit:1}
  : ms < 24*H ? {c:'var(--bad)',t:'! 危険'} : ms < 48*H ? {c:'var(--warn)',t:'△ 注意'} : {c:'var(--ok)',t:'✓ 安全'};
const ICON = {
  build:'<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><rect x="5" y="14" width="26" height="17" rx="2" fill="#1d2b3a" stroke="#8fa1b3" stroke-width="2"/><path d="M3 15 18 5l15 10" fill="none" stroke="#8fa1b3" stroke-width="2.5" stroke-linejoin="round"/><rect x="15" y="21" width="6" height="10" fill="#8fa1b3"/></svg>',
  dino:'<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><path d="M6 27c0-7 5-12 12-12h4l3-6 5 1-2 6c3 2 4 6 4 11" fill="#1d2b3a" stroke="#8fa1b3" stroke-width="2" stroke-linejoin="round"/><path d="M10 27v4M16 27v4M24 27v4M30 27v4" stroke="#8fa1b3" stroke-width="2.5" stroke-linecap="round"/><circle cx="27" cy="12" r="1.3" fill="#8fa1b3"/></svg>',
  other:'<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><rect x="6" y="9" width="24" height="20" rx="3" fill="#1d2b3a" stroke="#8fa1b3" stroke-width="2"/><path d="M6 15h24" stroke="#8fa1b3" stroke-width="2"/></svg>'
};
const TYPE = {build:'建築物', dino:'恐竜・ペット', other:'その他'};
const KIND = {update:'更新', manual:'手動修正', undo:'取り消し'};
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => { const a = new Uint32Array(8); crypto.getRandomValues(a); return [...a].map(n => CODE_CHARS[n % CODE_CHARS.length]).join(''); };
const newId = () => doc(collection(db, '_')).id;
const online = () => navigator.onLine !== false;
const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch(e){} } };

/* ---------- 状態 ---------- */
let uid = null, myTeams = [], tid = null, team = null, me = null;
let members = [], bases = [], timers = [], history = [];
let offset = 0, lastSync = null, unsubs = [], view = 'timers';
const sel = new Set();
const now = () => Date.now() + offset;          // サーバー時刻に合わせた「今」
const baseOf = id => bases.find(b => b.id === id);
const timerOf = id => timers.find(t => t.id === id);
const where = b => b ? `${b.map}・サーバー${b.server}・${b.name}` : '（拠点なし）';
const presets = () => team?.presets?.length ? team.presets : DEF_PRESETS;
const isAdmin = () => me?.role === 'admin';

/* ---------- モーダル ---------- */
function openModal(html, onMount) {
  $('#box').innerHTML = html; $('#modal').classList.add('on');
  $('#box').querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  onMount && onMount($('#box'));
  $('#box').querySelector('input,button')?.focus();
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
onAuthStateChanged(auth, async user => {
  if (!user) { try { await signInAnonymously(auth); } catch (e) { showGate(`ログインできませんでした：${errText(e)}`); } return; }
  uid = user.uid;
  await syncClock();
  await loadMyTeams();
  if (teamsLoaded && !myTeams.some(t => t.personal)) await createPersonal();
  if (!teamsLoaded) { showGate('通信できませんでした。電波のよい所で開き直してください。'); return; }
  const saved = store.get('ak.team');
  const pick = myTeams.find(t => t.id === saved) || myTeams.find(t => t.personal) || myTeams[0];
  pick ? openTeam(pick.id) : showGate();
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
const teamLabel = t => t.personal ? '👤 個人の管理' : '👥 ' + t.name;

async function syncClock() {
  try {
    const t0 = Date.now();
    await setDoc(doc(db, 'users', uid), { seen: serverTimestamp() }, { merge: true });
    const s = await getDocFromServer(doc(db, 'users', uid));
    const server = s.data().seen.toMillis();
    offset = server - Math.round((t0 + Date.now()) / 2);
  } catch (e) { offset = 0; }
}
let teamsLoaded = false;
async function loadMyTeams() {
  try {
    const s = await getDocs(collection(db, 'users', uid, 'teams'));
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
    await loadMyTeams(); openTeam(teamId);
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
    await loadMyTeams(); openTeam(teamId);
  } catch (err) { $('#gErr').textContent = errText(err); } finally { gateBusy = false; }
});

/* ---------- チームを開く（リアルタイム購読） ---------- */
function stopListening() { unsubs.forEach(u => u()); unsubs = []; }
function openTeam(teamId) {
  stopListening(); sel.clear();
  tid = teamId; store.set('ak.team', teamId);
  team = null; me = null; members = []; bases = []; timers = []; history = [];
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
  unsubs.push(onSnapshot(T(), { includeMetadataChanges: true }, s => { team = s.data(); synced(s); render(); }, fail));
  unsubs.push(onSnapshot(C('members'), s => { members = s.docs.map(d => ({ id: d.id, ...d.data() })); me = members.find(m => m.id === uid) || null; render(); }, fail));
  unsubs.push(onSnapshot(C('bases'), s => { bases = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, fail));
  unsubs.push(onSnapshot(C('timers'), { includeMetadataChanges: true }, s => { timers = s.docs.map(d => ({ id: d.id, ...d.data() })); synced(s); render(); }, fail));
  unsubs.push(onSnapshot(query(C('history'), orderBy('at', 'desc'), limit(300)), s => {
    history = s.docs.map(d => { const x = d.data(); return { id: d.id, ...x, at: x.at?.toMillis?.() ?? now() }; }); render();
  }, fail));
}

/* ---------- 画面切り替え ---------- */
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
  view = b.dataset.v;
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-current', x === b));
  document.querySelectorAll('#appView main > section').forEach(s => s.hidden = s.id !== 'v-' + view);
  render();
}));
$('#teamSel').addEventListener('change', e => { const v = e.target.value; if (v === '__new') { showGate(); return; } openTeam(v); });

/* ---------- タイマー一覧 ---------- */
function renderTimers() {
  const t0 = now(), fm = $('#fMap').value, sort = $('#fSort').value;
  let ts = timers.filter(t => !fm || baseOf(t.baseId)?.map === fm);
  ts.sort(sort === 'due' ? (a, b) => a.expiresAt - b.expiresAt
    : (a, b) => where(baseOf(a.baseId)).localeCompare(where(baseOf(b.baseId))) || a.expiresAt - b.expiresAt);
  $('#list').innerHTML = ts.length ? ts.map(t => {
    const ms = t.expiresAt - t0, L = level(ms), pct = Math.max(0, Math.min(100, ms / (t.durMin * MIN) * 100));
    return `<article class="card${sel.has(t.id) ? ' sel' : ''}" style="--c:${L.c}">
      <div class="chead">${ICON[t.type] || ICON.other}<div><h3>${esc(t.label)}</h3><div class="where">${esc(where(baseOf(t.baseId)))}</div></div><span class="badge${L.crit ? ' crit' : ''}">${L.t}</span></div>
      <div class="remain num">${remHTML(ms)}</div>
      <div class="prog" role="progressbar" aria-label="残り時間の割合" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <div class="meta"><span>消滅予定：<b class="num">${fmtDate(t.expiresAt)}</b></span><span>最終更新：${esc(t.by)}（ゲーム内 ${fmtDate(t.gameAt)}／記録 ${fmtDate(t.appAt)}）</span></div>
      <div class="acts"><label><input type="checkbox" data-sel="${esc(t.id)}" ${sel.has(t.id) ? 'checked' : ''}>選ぶ</label><button data-man="${esc(t.id)}">残り時間を入力</button><button class="pri" data-up="${esc(t.id)}">更新</button></div>
    </article>`;
  }).join('') : `<div class="empty">タイマーがありません。「拠点」タブから拠点とタイマーを追加してください。</div>`;
  $('#bulk').classList.toggle('on', sel.size > 0);
  $('#bulkTxt').textContent = `${sel.size}件 選択中`;
}
$('#list').addEventListener('change', e => { const id = e.target.dataset.sel; if (!id) return; e.target.checked ? sel.add(id) : sel.delete(id); renderTimers(); });
$('#list').addEventListener('click', e => { const u = e.target.dataset.up, m = e.target.dataset.man; if (u) confirmUpdate([u]); if (m) manualInput(m); });
$('#bulkClear').addEventListener('click', () => { sel.clear(); renderTimers(); });
$('#bulkGo').addEventListener('click', () => {
  const ids = [...sel].filter(timerOf), bs = new Set(ids.map(i => timerOf(i).baseId));
  if (bs.size > 1) { info('まとめて更新できません', '一括更新は同じ拠点のタイマーだけ選んでください。'); return; }
  if (ids.length > 8) { info('まとめて更新できません', '一度にまとめて更新できるのは8件までです。'); return; }
  confirmUpdate(ids);
});
$('#fMap').addEventListener('change', renderTimers);
$('#fSort').addEventListener('change', renderTimers);

/* ---------- 更新（個別・一括・手動入力） ---------- */
function confirmUpdate(ids, manual) {
  const ts = ids.map(timerOf).filter(Boolean); if (!ts.length) return;
  const seen = Object.fromEntries(ts.map(t => [t.id, t.rev]));   // 確認画面を開いた時点の版
  const b = baseOf(ts[0].baseId), t0 = now();
  const newExp = t => manual ? t0 + manual.ms : t0 + t.durMin * MIN;
  const rows = ts.map(t => `<li><b>${esc(t.label)}</b>：<span class="num">${remTxt(t.expiresAt - t0)}</span> → <span class="num" style="color:var(--acc)">${remTxt(newExp(t) - t0)}</span><br><span class="small">新しい消滅予定 ${fmtDate(newExp(t))}</span></li>`).join('');
  openModal(`<h2>${manual ? '残り時間を手動で記録' : ts.length > 1 ? `${ts.length}件をまとめて更新` : 'タイマーを更新'}</h2>
    <dl class="kv"><dt>マップ</dt><dd>${esc(b?.map)}</dd><dt>サーバー番号</dt><dd class="num">${esc(b?.server)}</dd><dt>拠点名</dt><dd>${esc(b?.name)}</dd></dl>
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
  $('#histList').innerHTML = history.length ? history.map(h => {
    const t = timerOf(h.timerId), u = undone.get(h.id);
    const latest = h.kind !== 'undo' && t && t.last === h.id && !u;
    const mayUndo = latest && (h.byUid === uid || isAdmin());
    return `<div class="hrow"><div><span class="kind">${KIND[h.kind] || esc(h.kind)}</span><span class="k">${esc(h.label)}</span>　<span class="small">${esc(h.base)}</span></div>
      <div>${esc(h.by)}・<span class="num">${fmtDate(h.at)}</span></div>
      <div>消滅予定 <span class="num">${fmtDate(h.before)}</span> → <span class="num">${fmtDate(h.after)}</span></div>
      ${h.reason ? `<div>理由：${esc(h.reason)}</div>` : ''}
      ${u ? `<div style="color:var(--warn)">${esc(u.by)} が ${fmtDate(u.at)} に取り消し済み</div>` : ''}
      ${mayUndo ? `<div><button class="danger" data-undo="${esc(h.id)}">この更新を取り消す</button></div>`
        : latest ? '<div class="small">取り消せるのは更新した本人か管理者です</div>'
        : (h.kind !== 'undo' && !u && t) ? '<div class="small">この後に新しい更新があるため取り消せません</div>' : ''}</div>`;
  }).join('') : '<div class="empty">まだ更新履歴はありません。</div>';
}
$('#histList').addEventListener('click', e => {
  const id = e.target.dataset.undo; if (!id) return;
  const h = history.find(x => x.id === id), t = h && timerOf(h.timerId); if (!t) return;
  openModal(`<h2>更新を取り消す</h2><dl class="kv"><dt>対象</dt><dd>${esc(h.label)}</dd><dt>拠点</dt><dd>${esc(h.base)}</dd><dt>今の消滅予定</dt><dd class="num">${fmtDate(t.expiresAt)}</dd><dt>戻した後</dt><dd class="num" style="color:var(--warn)">${fmtDate(h.before)}（残り ${remTxt(h.before - now())}）</dd></dl>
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
          const s = await tx.get(doc(db, 'teams', tid, 'timers', t.id)); const x = s.data();
          if (!s.exists() || x.last !== h.id) throw { code: 'aborted' };
          const hid = newId();
          tx.set(doc(db, 'teams', tid, 'history', hid), { timerId: t.id, label: x.label, base: h.base, kind: 'undo', undoOf: h.id,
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

/* ---------- 拠点管理 ---------- */
let editBase = null;
function renderBases() {
  const ps = presets();
  $('#baseList').innerHTML = bases.length ? bases.slice().sort((a, b) => where(a).localeCompare(where(b))).map(b => {
    const ts = timers.filter(t => t.baseId === b.id);
    return `<div class="panel"><div class="trow top0"><div><h2>${esc(b.name)}</h2><div class="where">${esc(b.map)}・サーバー<span class="num">${esc(b.server)}</span>${b.memo ? '・' + esc(b.memo) : ''}</div></div>
      <span class="row"><button data-eb="${esc(b.id)}">編集</button>${isAdmin() ? `<button class="danger" data-db="${esc(b.id)}">削除</button>` : ''}</span></div>
      ${ts.map(t => `<div class="trow"><span>${esc(t.label)}（${TYPE[t.type] || ''}・${Math.round(t.durMin / 1440 * 10) / 10}日）</span>${isAdmin() ? `<button class="danger" data-dt="${esc(t.id)}">タイマー削除</button>` : ''}</div>`).join('')}
      <form class="form addt" data-at="${esc(b.id)}">
        <label>管理対象<select name="p">${ps.map(p => `<option value="${esc(p.k)}">${esc(p.label)}（${p.d}日）</option>`).join('')}</select></label>
        <label>名前（任意）<input name="l" maxlength="40" placeholder="例：本館の金属"></label>
        <div class="dur wide"><label>日<input type="number" name="d" min="0" max="60" value="${ps[0].d}"></label><label>時間<input type="number" name="h" min="0" max="23" value="0"></label><label>分<input type="number" name="m" min="0" max="59" value="0"></label></div>
        <button class="pri" type="submit">タイマーを追加</button></form></div>`;
  }).join('') : '<div class="empty">拠点がまだありません。上のフォームから追加してください。</div>';
  if (!isAdmin()) $('#baseNote').textContent = '削除は管理者だけができます。';
  else $('#baseNote').textContent = '';
}
$('#baseList').addEventListener('change', e => {
  if (e.target.name !== 'p') return;
  const p = presets().find(x => x.k === e.target.value), f = e.target.form;
  const days = Math.floor(p.d), hours = Math.round((p.d - days) * 24);
  f.d.value = days; f.h.value = hours; f.m.value = 0;
});
$('#baseList').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target; if (f.dataset.busy) return;
  const p = presets().find(x => x.k === f.p.value), n = k => Math.max(0, parseInt(f[k].value) || 0);
  const dur = n('d') * 1440 + n('h') * 60 + n('m');
  if (dur <= 0 || dur > 60 * 1440) { info('追加できません', '期間は1分以上60日以内にしてください。'); return; }
  if (!online()) { info('追加できません', 'オフラインのため追加できません。'); return; }
  f.dataset.busy = 1;
  try {
    const t1 = now();
    await setDoc(doc(db, 'teams', tid, 'timers', newId()), { baseId: f.dataset.at, label: f.l.value.trim().slice(0, 40) || p.label,
      type: p.type, durMin: dur, expiresAt: t1 + dur * MIN, gameAt: t1, appAt: t1, by: me.nick, byUid: uid, last: null, rev: 0 });
  } catch (err) { info('追加できませんでした', errText(err)); } finally { delete f.dataset.busy; }
});
$('#baseList').addEventListener('click', e => {
  const d = e.target.dataset;
  if (d.eb) { const b = baseOf(d.eb); editBase = b.id; $('#bMap').value = b.map; $('#bServer').value = b.server; $('#bName').value = b.name; $('#bMemo').value = b.memo || ''; $('#baseFormTitle').textContent = '拠点を編集'; $('#baseCancel').hidden = false; scrollTo({ top: 0, behavior: 'smooth' }); }
  if (d.db) { const b = baseOf(d.db); askDelete(`拠点「${b.name}」とそのタイマーをすべて削除します。`, async () => {
    const bt = writeBatch(db); timers.filter(t => t.baseId === b.id).forEach(t => bt.delete(doc(db, 'teams', tid, 'timers', t.id)));
    bt.delete(doc(db, 'teams', tid, 'bases', b.id)); await bt.commit(); }); }
  if (d.dt) { const t = timerOf(d.dt); askDelete(`タイマー「${t.label}」を削除します。`, async () => { await deleteDoc(doc(db, 'teams', tid, 'timers', t.id)); sel.delete(t.id); }); }
});
function askDelete(msg, fn) {
  openModal(`<h2>削除の確認</h2><p>${esc(msg)}更新履歴は残ります。</p><p class="err" id="mErr"></p><div class="mbtn"><button data-close>やめる</button><button class="danger" id="go">削除する</button></div>`,
    box => box.querySelector('#go').addEventListener('click', async ev => {
      const go = ev.currentTarget; if (go.dataset.busy) return; go.dataset.busy = 1; go.disabled = true;
      try { await fn(); closeModal(); } catch (err) { box.querySelector('#mErr').textContent = errText(err); delete go.dataset.busy; go.disabled = false; }
    }));
}
$('#baseForm').addEventListener('submit', async e => {
  e.preventDefault(); if (!online()) { info('保存できません', 'オフラインのため保存できません。'); return; }
  const v = { map: $('#bMap').value, server: $('#bServer').value.trim().slice(0, 10), name: $('#bName').value.trim().slice(0, 40), memo: $('#bMemo').value.trim().slice(0, 100), updatedAt: serverTimestamp() };
  try {
    if (editBase) await updateDoc(doc(db, 'teams', tid, 'bases', editBase), v);
    else await setDoc(doc(db, 'teams', tid, 'bases', newId()), { ...v, createdBy: uid });
    resetBaseForm();
  } catch (err) { info('保存できませんでした', errText(err)); }
});
function resetBaseForm() { editBase = null; $('#baseForm').reset(); $('#baseFormTitle').textContent = '拠点を追加'; $('#baseCancel').hidden = true; }
$('#baseCancel').addEventListener('click', resetBaseForm);

/* ---------- チーム管理 ---------- */
function renderTeam() {
  $('#code').textContent = team?.personal ? '' : (team?.code || '');
  $('#regen').hidden = !isAdmin();
  $('#memList').innerHTML = members.slice().sort((a, b) => (a.role === 'admin' ? 0 : 1) - (b.role === 'admin' ? 0 : 1)).map(m => `
    <div class="trow"><span><b>${esc(m.nick)}</b>${m.id === uid ? '（あなた）' : ''}　<span class="kind">${m.role === 'admin' ? '管理者' : 'メンバー'}</span></span>
    ${isAdmin() && m.id !== uid ? `<span class="row"><button data-role="${esc(m.id)}">${m.role === 'admin' ? '一般にする' : '管理者にする'}</button><button class="danger" data-kick="${esc(m.id)}">除名</button></span>` : ''}</div>`).join('');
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
$('#leave').addEventListener('click', () => {
  if (isAdmin() && members.filter(m => m.role === 'admin').length <= 1 && members.length > 1) { info('脱退できません', '管理者があなただけです。先にほかの人を管理者にしてください。'); return; }
  askDelete(`チーム「${team?.name}」から脱退します。`, async () => {
    const id = tid; stopListening();
    await deleteDoc(doc(db, 'teams', id, 'members', uid));
    await deleteDoc(doc(db, 'users', uid, 'teams', id)).catch(() => {});
    await loadMyTeams(); const p = myTeams.find(x => x.personal) || myTeams[0]; p ? openTeam(p.id) : showGate('チームから脱退しました。');
  });
});

/* ---------- 設定 ---------- */
function renderSettings() {
  if (document.activeElement !== $('#nickIn')) $('#nickIn').value = me?.nick || '';
  $('#presetList').innerHTML = presets().map((p, i) => `<div class="trow"><span>${esc(p.label)}</span><label class="row">${isAdmin() ? `<input type="number" min="0.1" max="60" step="0.5" data-pi="${i}" value="${p.d}" class="w90">` : `<b class="num">${p.d}</b>`}日</label></div>`).join('');
  $('#presetNote').textContent = isAdmin() ? '変更はチーム全員に反映されます。' : '変更できるのは管理者です。';
}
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
  const j = JSON.stringify({ exportedAt: new Date(now()).toISOString(), team: { name: team?.name }, bases, timers, history }, null, 1);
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
  const list = myTeams.slice().sort((a, b) => (b.personal ? 1 : 0) - (a.personal ? 1 : 0));
  $('#teamSel').innerHTML = list.map(t => `<option value="${esc(t.id)}"${t.id === tid ? ' selected' : ''}>${esc(teamLabel(t.id === tid && team ? { ...team } : t))}</option>`).join('') + '<option value="__new">＋ チームに参加・作成</option>';
  const personal = !!team?.personal;
  document.body.classList.toggle('personal', personal);
  $('#modeNote').textContent = personal ? 'ここはあなただけが見られる個人の管理です。' : `チーム「${team?.name || ''}」のメンバー全員で共有しています。`;
  $('#nickShow').textContent = me?.nick || '';
  $('#roleShow').textContent = isAdmin() ? '管理者' : 'メンバー';
  renderSync();
  $('#sBase').textContent = bases.length;
  $('#sNear').textContent = timers.filter(t => t.expiresAt > t0 && t.expiresAt - t0 < 24 * H).length;
  $('#sDead').textContent = timers.filter(t => t.expiresAt <= t0).length;
  $('#sMem').textContent = members.length;
  const fm = $('#fMap').value;
  $('#fMap').innerHTML = '<option value="">すべてのマップ</option>' + [...new Set(bases.map(b => b.map))].map(m => `<option${m === fm ? ' selected' : ''}>${esc(m)}</option>`).join('');
  if (view === 'timers') renderTimers();
  if (view === 'bases') renderBases();
  if (view === 'history') renderHistory();
  if (view === 'team') renderTeam();
  if (view === 'settings') renderSettings();
}
$('#bMap').innerHTML = MAPS.map(m => `<option>${m}</option>`).join('');
addEventListener('online', () => { renderSync(); render(); });
addEventListener('offline', () => { renderSync(); render(); });
setInterval(() => { if (view === 'timers' && !$('#modal').classList.contains('on')) render(); }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
