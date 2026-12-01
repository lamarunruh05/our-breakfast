import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const C = window.CONFIG || {};
const sb = createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { menus: [], orders: [], names: {}, me: null, tab: 'order', signup: false, pendingReply: null };
const who = (id) => (id === S.me ? 'You' : S.names[id] || 'Your partner');
const DAY = 20 * 3600 * 1000;
const recent = (o) => Date.now() - new Date(o.created_at).getTime() < DAY;

function warn(t) { const w = $('#warn'); w.textContent = t || ''; w.hidden = !t; }
function toast(t) { $('#toastTxt').textContent = t; $('#toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => ($('#toast').hidden = true), 6000); }
$('#toastBtn').onclick = () => ($('#toast').hidden = true);

// ---------- tabs ----------
const TABS = ['order', 'stock', 'ideas'];
function setTab(t) {
  if (!TABS.includes(t)) t = 'order';
  S.tab = t;
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t));
  TABS.forEach((id) => ($('#' + id).hidden = id !== t || !S.me));
  if (location.hash !== '#' + t) history.replaceState(null, '', location.pathname + location.search + '#' + t);
}
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
addEventListener('hashchange', () => setTab(location.hash.slice(1)));

// ---------- sheets ----------
function openSheet(html) { $('#sheet').innerHTML = html; $('#scrim').hidden = false; $('#sheet').querySelector('input,textarea,button')?.focus(); }
function closeSheet() { $('#scrim').hidden = true; }
$('#scrim').onclick = (e) => { if (e.target.id === 'scrim') closeSheet(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

// ---------- data ----------
async function run(p) {
  const { error } = await p;
  if (error) { warn('That didn’t save: ' + error.message); return false; }
  warn(''); return true;
}
async function load(table) {
  if (table === 'menus') { const { data } = await sb.from('menus').select('*').order('name'); S.menus = data || []; }
  if (table === 'orders') { const { data } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(20); S.orders = data || []; }
  if (table === 'profiles') { const { data } = await sb.from('profiles').select('id,name'); S.names = Object.fromEntries((data || []).map((p) => [p.id, (p.name || '').split(' ')[0]])); }
  render();
}
const pending = {};
function reload(table) { clearTimeout(pending[table]); pending[table] = setTimeout(() => load(table), 150); }
let channel = null;
function subscribe() {
  channel?.unsubscribe();
  channel = sb.channel('household');
  ['menus', 'orders', 'profiles'].forEach((t) => channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => reload(t)));
  channel.subscribe();
}

// ---------- replies to an order ----------
async function reply(orderId, status) {
  const o = S.orders.find((x) => x.id === orderId);
  if (!o) { toast('That order is no longer here.'); return; }
  if (o.status !== 'new') { toast('Already answered.'); return; }
  const ok = await run(sb.from('orders').update({ status, updated_by: S.me, updated_at: new Date().toISOString() }).eq('id', orderId));
  if (!ok) return;
  if (status === 'out' && o.menu_id) await run(sb.from('menus').update({ in_stock: false }).eq('id', o.menu_id));
  toast(status === 'ok' ? 'Got it 👍' : status === 'out' ? `Marked ${o.menu_name} out of stock — he’ll get a notification` : 'Sent “Not today” — he’ll get a notification');
}
function handleLink() {
  const q = new URLSearchParams(location.search);
  const id = q.get('order'), r = q.get('reply');
  if (!id) return;
  history.replaceState(null, '', '/#order');
  if (r === 'out' || r === 'unavailable') reply(id, r);
  else setTimeout(() => document.querySelector(`[data-req="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
}

// ---------- render ----------
function render() {
  const active = S.menus.filter((m) => m.status === 'active').sort((a, b) => (b.in_stock - a.in_stock) || a.name.localeCompare(b.name));
  const waiting = S.menus.filter((m) => m.status === 'pending');

  // Requests for me (someone else ordered, not answered yet)
  const reqs = S.orders.filter((o) => o.ordered_by !== S.me && o.status === 'new' && recent(o));
  $('#requests').innerHTML = reqs.map((o) => `<div class="req" data-req="${esc(o.id)}"><div class="meta" style="color:inherit;opacity:.75">${esc(who(o.ordered_by))} wants</div><h3>${esc(o.menu_name)}</h3>${o.note ? `<p class="note">“${esc(o.note)}”</p>` : ''}
    <div class="row" style="margin-top:12px"><button class="btn" data-reply="ok" data-o="${esc(o.id)}">OK 👍</button><button class="btn red" data-reply="out" data-o="${esc(o.id)}">Out of stock</button><button class="btn" data-reply="unavailable" data-o="${esc(o.id)}">Not today</button></div></div>`).join('');

  // My latest order today
  const mine = S.orders.find((o) => o.ordered_by === S.me && recent(o));
  const label = { new: 'sent ✓', ok: 'she’s on it 👍', out: 'out of stock — pick something else', unavailable: 'not today — pick something else' };
  $('#myOrder').innerHTML = mine ? `<div class="mine ${mine.status === 'out' || mine.status === 'unavailable' ? 'bad' : ''}">Your order: ${esc(mine.menu_name)} · ${esc(label[mine.status] || mine.status)}</div>` : '';

  $('#menuList').innerHTML = active.length ? active.map((m) => `<div class="card row"><h3 class="sp">${esc(m.name)}</h3>${m.in_stock ? `<button class="btn" data-order="${esc(m.id)}">I want this</button>` : '<span class="status cooking">Out of stock</span>'}</div>`).join('') : '<p class="empty">Nothing on the menu yet. Add breakfasts in Stock.</p>';

  const outN = active.filter((m) => !m.in_stock).length;
  $('#sBadge').innerHTML = outN ? `<span class="badge">${outN}</span>` : '';
  $('#stockList').innerHTML = active.length ? active.map((m) => `<div class="stock"><span class="nm">${esc(m.name)}</span><button class="tog ${m.in_stock ? 'in' : 'out'}" data-tog="${esc(m.id)}" aria-pressed="${!!m.in_stock}">${m.in_stock ? 'In stock' : 'Out'}</button><button class="del" data-delm="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">×</button></div>`).join('') : '<p class="empty">No breakfasts yet. Add one above.</p>';

  $('#iBadge').innerHTML = waiting.some((m) => m.suggested_by !== S.me) ? `<span class="badge">${waiting.filter((m) => m.suggested_by !== S.me).length}</span>` : '';
  $('#pendingList').innerHTML = waiting.length ? waiting.map((m) => `<div class="card"><div class="row"><h3 class="sp">${esc(m.name)}</h3></div><div class="meta">Suggested by ${esc(who(m.suggested_by))}</div>
    <div class="row" style="margin-top:12px">${m.suggested_by !== S.me ? `<button class="btn green" data-appr="${esc(m.id)}">Approve</button><button class="btn ghost" data-decl="${esc(m.id)}">Decline</button>` : `<span class="hint sp">Waiting for approval</span><button class="btn ghost" data-decl="${esc(m.id)}">Withdraw</button>`}</div></div>`).join('') : '<p class="empty">No suggestions waiting.</p>';
}

// ---------- actions ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.reply) { b.disabled = true; await reply(d.o, d.reply); }
  if (d.order) {
    const m = S.menus.find((x) => x.id === d.order); if (!m) return;
    openSheet(`<h2 style="font-size:28px">${esc(m.name)}</h2><label for="note">Anything special? (optional)</label><textarea id="note" rows="2" placeholder="e.g. with syrup, two please…"></textarea><div class="row" style="margin-top:14px"><button class="btn" id="send">Send</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
    $('#cancel').onclick = closeSheet;
    $('#send').onclick = async () => {
      $('#send').disabled = true;
      const ok = await run(sb.from('orders').insert({ menu_id: m.id, menu_name: m.name, note: $('#note').value.trim().slice(0, 300) }));
      closeSheet(); if (ok) toast('Sent! Her phone will buzz. ☕');
    };
  }
  if (d.tog) { const m = S.menus.find((x) => x.id === d.tog); if (m) await run(sb.from('menus').update({ in_stock: !m.in_stock }).eq('id', d.tog)); }
  if (d.decl) await run(sb.from('menus').delete().eq('id', d.decl));
  if (d.appr) await run(sb.from('menus').update({ status: 'active', in_stock: true, approved_by: S.me }).eq('id', d.appr));
  if (d.delm) {
    const m = S.menus.find((x) => x.id === d.delm);
    openSheet(`<h2 style="font-size:26px">Remove ${esc(m?.name)}?</h2><p>It comes off the menu for both of you.</p><div class="row"><button class="btn red" id="yes">Remove</button><button class="btn ghost" id="cancel">Keep it</button></div>`);
    $('#cancel').onclick = closeSheet;
    $('#yes').onclick = async () => { await run(sb.from('menus').delete().eq('id', d.delm)); closeSheet(); };
  }
});

const exists = (name) => S.menus.some((m) => m.name.toLowerCase() === name.toLowerCase());
$('#ideaForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#ideaName').value.trim().slice(0, 80); if (!name) return;
  if (exists(name)) { toast('That one is already on the list'); return; }
  if (await run(sb.from('menus').insert({ name, items: [], status: 'pending', in_stock: true }))) { $('#ideaForm').reset(); toast('Sent for approval'); }
};
$('#addStock').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#newItem').value.trim().slice(0, 80); if (!name) return;
  if (exists(name)) { toast('Already on the list'); return; }
  if (await run(sb.from('menus').insert({ name, items: [], status: 'active', in_stock: true, approved_by: S.me }))) $('#newItem').value = '';
};

// ---------- push ----------
const b64ToBytes = (b) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
let swReg = null;
async function pushState() {
  const bar = $('#pushbar');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { bar.hidden = false; $('#pushTxt').textContent = 'This browser can’t do notifications. Open the app in Chrome.'; $('#pushBtn').hidden = true; return; }
  swReg = swReg || (await navigator.serviceWorker.register('/sw.js'));
  swReg.update().catch(() => {});
  const sub = await swReg.pushManager.getSubscription();
  if (Notification.permission === 'denied') { bar.hidden = false; $('#pushTxt').textContent = 'Notifications are blocked. Allow them in Chrome’s site settings for this app.'; $('#pushBtn').hidden = true; return; }
  if (sub && Notification.permission === 'granted') { bar.hidden = true; await saveSub(sub); return; }
  bar.hidden = false; $('#pushBtn').hidden = false;
}
async function saveSub(sub) {
  const j = sub.toJSON();
  await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: S.me, subscription: j }, { onConflict: 'endpoint' });
}
$('#pushBtn').onclick = async () => {
  try {
    const p = await Notification.requestPermission();
    if (p !== 'granted') return pushState();
    const sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(C.VAPID_PUBLIC_KEY) });
    await saveSub(sub);
    $('#pushbar').hidden = true; toast('Notifications are on for this phone');
  } catch (err) { warn('Couldn’t turn on notifications: ' + err.message); }
};

// ---------- auth ----------
function showAuth(on) {
  $('#auth').hidden = !on; $('#nav').hidden = on; $('#signOut').hidden = on;
  if (on) { TABS.forEach((id) => ($('#' + id).hidden = true)); $('#pushbar').hidden = true; }
}
$('#authSwap').onclick = () => {
  S.signup = !S.signup;
  $('#authTitle').textContent = S.signup ? 'Create your account' : 'Sign in';
  $('#authGo').textContent = S.signup ? 'Create account' : 'Sign in';
  $('#authSwap').textContent = S.signup ? 'I have an account' : 'Create account';
  $('#nameWrap').hidden = !S.signup; $('#aName').required = S.signup; $('#authMsg').textContent = '';
};
$('#authForm').onsubmit = async (e) => {
  e.preventDefault();
  const email = $('#aEmail').value.trim(), password = $('#aPass').value;
  $('#authMsg').textContent = '…';
  const res = S.signup
    ? await sb.auth.signUp({ email, password, options: { data: { name: $('#aName').value.trim() } } })
    : await sb.auth.signInWithPassword({ email, password });
  if (res.error) { $('#authMsg').textContent = res.error.message; return; }
  if (S.signup && !res.data.session) { $('#authMsg').textContent = 'Check your email to confirm, then sign in.'; return; }
  $('#authMsg').textContent = '';
};
$('#signOut').onclick = async () => {
  try { const sub = await swReg?.pushManager.getSubscription(); if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); } } catch {}
  await sb.auth.signOut();
};

async function onSession(session) {
  if (!session) { S.me = null; channel?.unsubscribe(); showAuth(true); $('#hello').textContent = 'Pick it, send it, eat it.'; return; }
  if (S.me === session.user.id) return;
  S.me = session.user.id;
  const name = session.user.user_metadata?.name || '';
  if (name) await sb.from('profiles').upsert({ id: S.me, name }, { onConflict: 'id' });
  $('#hello').textContent = name ? `Good morning, ${name.split(' ')[0]}.` : 'Good morning.';
  showAuth(false); setTab(new URLSearchParams(location.search).get('order') ? 'order' : (location.hash.slice(1) || 'order'));
  await Promise.all(['menus', 'orders', 'profiles'].map(load));
  handleLink();
  subscribe(); pushState().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) ['menus', 'orders'].forEach(reload); });
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open' && e.data.url) { history.replaceState(null, '', e.data.url); if (S.me) load('orders').then(handleLink); }
});

if (!C.SUPABASE_URL) warn('Missing config.js');
sb.auth.onAuthStateChange((_ev, session) => { setTimeout(() => onSession(session), 0); });
