import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const C = window.CONFIG || {};
const sb = createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'item';
const S = { menus: [], stock: {}, orders: [], names: {}, me: null, tab: 'order', signup: false };
const fmt = (t) => { const d = new Date(t); const today = new Date().toDateString() === d.toDateString(); return (today ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
const who = (id) => (id === S.me ? 'You' : S.names[id] || 'Your partner');
const missing = (m) => (m.items || []).filter((i) => !S.stock[slug(i)]?.in_stock);
const cleanItems = (v) => [...new Set(v.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 20);

function warn(t) { const w = $('#warn'); w.textContent = t || ''; w.hidden = !t; }
function toast(t) { $('#toastTxt').textContent = t; $('#toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => ($('#toast').hidden = true), 6000); }
$('#toastBtn').onclick = () => ($('#toast').hidden = true);

// ---------- tabs ----------
const TABS = ['order', 'kitchen', 'stock', 'ideas'];
function setTab(t) {
  if (!TABS.includes(t)) t = 'order';
  S.tab = t;
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t));
  TABS.forEach((id) => ($('#' + id).hidden = id !== t || !S.me));
  if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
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
  if (table === 'stock') { const { data } = await sb.from('stock').select('*'); S.stock = Object.fromEntries((data || []).map((r) => [r.id, r])); }
  if (table === 'orders') { const { data } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(40); S.orders = data || []; }
  if (table === 'profiles') { const { data } = await sb.from('profiles').select('id,name'); S.names = Object.fromEntries((data || []).map((p) => [p.id, (p.name || '').split(' ')[0]])); }
  render();
}
const pending = {};
function reload(table) { clearTimeout(pending[table]); pending[table] = setTimeout(() => load(table), 150); }
let channel = null;
function subscribe() {
  channel?.unsubscribe();
  channel = sb.channel('household');
  ['menus', 'stock', 'orders', 'profiles'].forEach((t) => channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => reload(t)));
  channel.subscribe();
}
async function ensureStock(names) {
  const rows = names.filter((n) => !S.stock[slug(n)]).map((n) => ({ id: slug(n), name: n, in_stock: false }));
  if (!rows.length) return { error: null };
  return sb.from('stock').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
}

// ---------- render ----------
function chips(m) { return (m.items || []).map((i) => `<span class="chip ${S.stock[slug(i)]?.in_stock ? '' : 'out'}">${esc(i)}</span>`).join(''); }
function render() {
  const active = S.menus.filter((m) => m.status === 'active').sort((a, b) => missing(a).length - missing(b).length || a.name.localeCompare(b.name));
  const waiting = S.menus.filter((m) => m.status === 'pending');
  $('#menuList').innerHTML = active.length ? active.map((m) => { const ms = missing(m); return `<div class="card"><div class="row"><h3 class="sp">${esc(m.name)}</h3><button class="btn" data-order="${esc(m.id)}" ${ms.length ? 'disabled' : ''}>${ms.length ? 'Out of stock' : 'I want this'}</button></div>
    <div class="chips">${chips(m)}</div>${ms.length ? `<div class="miss">Missing: ${esc(ms.join(', '))}</div>` : ''}</div>`; }).join('') : '<p class="empty">No breakfasts yet. Add one in Ideas.</p>';

  const newCount = S.orders.filter((o) => o.status === 'new' && o.ordered_by !== S.me).length;
  $('#kBadge').innerHTML = newCount ? `<span class="badge">${newCount}</span>` : '';
  $('#orderList').innerHTML = S.orders.length ? S.orders.map((o) => `<div class="card"><div class="row"><h3 class="sp">${esc(o.menu_name)}</h3><span class="status ${o.status === 'done' ? 'done' : o.status === 'cooking' ? 'cooking' : ''}">${o.status === 'done' ? 'Served' : o.status === 'cooking' ? 'Cooking' : 'New'}</span></div>
    <div class="meta">${esc(who(o.ordered_by))} · ${esc(fmt(o.created_at))}</div>${o.note ? `<p class="note">“${esc(o.note)}”</p>` : ''}
    <div class="row" style="margin-top:10px">${o.status === 'new' ? `<button class="btn" data-st="cooking" data-o="${esc(o.id)}">Start cooking</button>` : ''}${o.status !== 'done' ? `<button class="btn green" data-st="done" data-o="${esc(o.id)}">Served</button>` : ''}<span class="sp"></span><button class="del" data-delo="${esc(o.id)}" aria-label="Remove order">×</button></div></div>`).join('') : '<p class="empty">No orders yet.</p>';

  const items = Object.values(S.stock).sort((a, b) => a.in_stock - b.in_stock || a.name.localeCompare(b.name));
  const outN = items.filter((i) => !i.in_stock).length;
  $('#sBadge').innerHTML = outN ? `<span class="badge">${outN}</span>` : '';
  $('#stockList').innerHTML = items.length ? items.map((i) => `<div class="stock"><span class="nm">${esc(i.name)}</span><button class="tog ${i.in_stock ? 'in' : 'out'}" data-tog="${esc(i.id)}" aria-pressed="${!!i.in_stock}">${i.in_stock ? 'In stock' : 'Out'}</button><button class="del" data-dels="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">×</button></div>`).join('') : '<p class="empty">Nothing in the pantry list yet.</p>';

  $('#iBadge').innerHTML = waiting.length ? `<span class="badge">${waiting.length}</span>` : '';
  $('#pendingList').innerHTML = waiting.length ? waiting.map((m) => `<div class="card"><h3>${esc(m.name)}</h3><div class="meta">Suggested by ${esc(who(m.suggested_by))}</div><div class="chips">${chips(m)}</div>
    <div class="row" style="margin-top:12px"><button class="btn green" data-appr="${esc(m.id)}">Approve</button><button class="btn ghost" data-decl="${esc(m.id)}">Decline</button></div></div>`).join('') : '<p class="empty">No suggestions waiting.</p>';
  $('#activeList').innerHTML = active.length ? active.map((m) => `<div class="card row"><span class="sp" style="font-weight:800">${esc(m.name)}</span><button class="btn ghost" data-edit="${esc(m.id)}">Edit</button><button class="del" data-delm="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">×</button></div>`).join('') : '<p class="empty">Nothing approved yet.</p>';
}

// ---------- actions ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.order) {
    const m = S.menus.find((x) => x.id === d.order); if (!m) return;
    openSheet(`<h2 style="font-size:28px">${esc(m.name)}</h2><label for="note">Anything special?</label><textarea id="note" rows="2" placeholder="Extra crispy, no sugar in the coffee…"></textarea><div class="row" style="margin-top:14px"><button class="btn" id="send">Send to kitchen</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
    $('#cancel').onclick = closeSheet;
    $('#send').onclick = async () => {
      $('#send').disabled = true;
      const ok = await run(sb.from('orders').insert({ menu_id: m.id, menu_name: m.name, note: $('#note').value.trim().slice(0, 300) }));
      closeSheet(); if (ok) toast('Sent! Her phone will buzz. ☕');
    };
  }
  if (d.st) await run(sb.from('orders').update({ status: d.st, updated_by: S.me, updated_at: new Date().toISOString() }).eq('id', d.o));
  if (d.delo) await run(sb.from('orders').delete().eq('id', d.delo));
  if (d.tog) { const it = S.stock[d.tog]; if (it) await run(sb.from('stock').update({ in_stock: !it.in_stock, updated_at: new Date().toISOString() }).eq('id', d.tog)); }
  if (d.dels) await run(sb.from('stock').delete().eq('id', d.dels));
  if (d.decl) await run(sb.from('menus').delete().eq('id', d.decl));
  if (d.delm) {
    const m = S.menus.find((x) => x.id === d.delm);
    openSheet(`<h2 style="font-size:26px">Remove ${esc(m?.name)}?</h2><p>It comes off the menu for both of you.</p><div class="row"><button class="btn red" id="yes">Remove</button><button class="btn ghost" id="cancel">Keep it</button></div>`);
    $('#cancel').onclick = closeSheet;
    $('#yes').onclick = async () => { await run(sb.from('menus').delete().eq('id', d.delm)); closeSheet(); };
  }
  if (d.appr || d.edit) {
    const m = S.menus.find((x) => x.id === (d.appr || d.edit)); if (!m) return;
    openSheet(`<h2 style="font-size:28px">${d.appr ? 'Approve' : 'Edit'} breakfast</h2><label for="eName">Name</label><input id="eName" value="${esc(m.name)}"><label for="eIng">What goes in it</label><input id="eIng" value="${esc((m.items || []).join(', '))}"><p class="hint">New items go onto Stock as “Out” — tick them in once you’ve bought them.</p><div class="row" style="margin-top:12px"><button class="btn green" id="save">${d.appr ? 'Approve & add to menu' : 'Save'}</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
    $('#cancel').onclick = closeSheet;
    $('#save').onclick = async () => {
      const name = $('#eName').value.trim().slice(0, 80); const items = cleanItems($('#eIng').value);
      if (!name || !items.length) return;
      if (await run(ensureStock(items))) await run(sb.from('menus').update({ name, items, status: 'active', approved_by: m.approved_by || S.me }).eq('id', m.id));
      closeSheet();
    };
  }
});

$('#ideaForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#ideaName').value.trim().slice(0, 80); const items = cleanItems($('#ideaIng').value);
  if (!name || !items.length) return;
  if (await run(sb.from('menus').insert({ name, items, status: 'pending' }))) { $('#ideaForm').reset(); toast('Sent for approval — she’ll get a notification'); }
};
$('#addStock').onsubmit = async (e) => {
  e.preventDefault();
  const n = $('#newItem').value.trim().slice(0, 60); if (!n) return;
  if (S.stock[slug(n)]) { toast('Already on the list'); return; }
  if (await run(sb.from('stock').insert({ id: slug(n), name: n, in_stock: true }))) $('#newItem').value = '';
};

// ---------- push ----------
const b64ToBytes = (b) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
let swReg = null;
async function pushState() {
  const bar = $('#pushbar');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { bar.hidden = false; $('#pushTxt').textContent = 'This browser can’t do notifications. Open the app in Chrome.'; $('#pushBtn').hidden = true; return; }
  swReg = swReg || (await navigator.serviceWorker.register('/sw.js'));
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
  showAuth(false); setTab(location.hash.slice(1) || 'order');
  await Promise.all(['menus', 'stock', 'orders', 'profiles'].map(load));
  subscribe(); pushState().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) ['menus', 'stock', 'orders'].forEach(reload); });

if (!C.SUPABASE_URL) warn('Missing config.js — see README.');
sb.auth.onAuthStateChange((_ev, session) => { setTimeout(() => onSession(session), 0); });
