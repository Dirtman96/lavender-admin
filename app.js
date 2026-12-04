// Lavender Admin — vanilla ES module app. Sections: setup, helpers, data layer, UI kit, auth, views, router.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

/* ================= Setup ================= */
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const state = {
  user: null, workspaceId: null, displayName: '',
  clients: [], requests: [], quotes: [], approvals: [], tasks: [], todayLog: [],
  apFilter: 'all', rqClient: 'all', rqCategory: 'all', quoteReq: null, calClient: 'all',
  calView: loadCalView(), calCursor: new Date(new Date().getFullYear(), new Date().getMonth(), 1), calSelected: null,
  loaded: false,
};

function loadCalView() {
  try { const v = localStorage.getItem('lavender.calView'); return v === 'list' || v === 'calendar' ? v : 'calendar'; } catch { return 'calendar'; }
}

const CATEGORIES = {
  maintenance: 'Maintenance', quotes: 'Quotes', records: 'Records', filings: 'Filings',
  notices: 'Notices', owner_comms: 'Owner comms', insurance: 'Insurance', general: 'General',
};
const URGENCY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const STATUSES = { new: 'New', in_progress: 'In progress', waiting: 'Waiting', done: 'Done' };
const KINDS = {
  quote: ['💬', 'Quote'], notice: ['📣', 'Notice'], email: ['✉️', 'Email'], maintenance: ['🛠️', 'Maintenance'],
  filing: ['🗂️', 'Filing'], records: ['📄', 'Records'], other: ['📌', 'Other'],
};
const SOURCES = {
  manual: 'Manual', demo: 'Demo', quote_agent: 'Quote agent', inbox_agent: 'Inbox agent', maintenance_agent: 'Maintenance agent',
};
const TASK_STATUS = { scheduled: 'Scheduled', booked: 'Booked', done: 'Done', skipped: 'Skipped' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAV = [
  ['approvals', '✅', 'Approvals'], ['requests', '🗒️', 'Requests'], ['quotes', '💲', 'Quotes'],
  ['calendar', '📅', 'Calendar'], ['clients', '🏢', 'Clients'], ['settings', '⚙️', 'Settings'],
];

/* ================= Helpers ================= */
const $ = (sel) => document.querySelector(sel);

/** Safe DOM builder: text children become text nodes (never innerHTML). */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (Array.isArray(c)) c.forEach(add);
    else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

function relTime(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}
const money = (n) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' }));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '');
const clientOf = (id) => state.clients.find((c) => c.id === id);
const requestOf = (id) => state.requests.find((r) => r.id === id);
const nullIfEmpty = (v) => (v === '' || v === undefined ? null : v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clientDot = (c) => h('span', { class: 'dot', style: { background: c?.color || '#c4b5fd' } });

function toast(msg, { error = false, action = null, ms = 5000 } = {}) {
  const el = h('div', { class: 'toast' + (error ? ' err' : '') }, h('span', {}, msg));
  const close = () => el.remove();
  if (action) el.append(h('button', { onclick: () => { close(); action.fn(); } }, action.label));
  $('#toasts').append(el);
  setTimeout(close, error ? Math.max(ms, 7000) : ms);
}
/** Unwrap a Supabase response; toast and throw on error so nothing fails silently. */
function check({ data, error }) {
  if (error) { toast(error.message || 'Something went wrong', { error: true }); throw error; }
  return data;
}
/** Run an async action, surfacing any error as a toast. */
async function safe(fn) {
  try { return await fn(); } catch (e) { if (!e?.message) toast('Unexpected error', { error: true }); console.error(e); return undefined; }
}

/* ================= Data layer (phase-2 agents insert approvals rows with their own source) ================= */
const ws = () => state.workspaceId;
const listClients = async () => check(await sb.from('clients').select('*').order('name'));
const listRequests = async () => check(await sb.from('requests').select('*').order('position').order('created_at'));
const listQuotes = async () => check(await sb.from('quotes').select('*').order('created_at'));
const listApprovals = async () => check(await sb.from('approvals').select('*').order('created_at', { ascending: false }).limit(500));
const listTasks = async () => check(await sb.from('maintenance_tasks').select('*').order('month'));
async function listTodayLog() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return check(await sb.from('activity_log').select('*').gte('created_at', start.toISOString()).order('created_at', { ascending: false }));
}
async function logActivity(action, entity, entity_id, summary) {
  const { data, error } = await sb.from('activity_log').insert({ workspace_id: ws(), action, entity, entity_id, summary }).select().single();
  if (error) { toast(error.message, { error: true }); return null; }
  return data;
}
async function createApproval(fields) {
  const row = check(await sb.from('approvals').insert({ source: 'manual', ...fields, workspace_id: ws() }).select().single());
  await logActivity('created', 'approval', row.id, row.title);
  return row;
}
const updateApproval = async (id, patch) => check(await sb.from('approvals').update(patch).eq('id', id).select().single());
async function decideApproval(id, status, note = null) {
  const a = state.approvals.find((x) => x.id === id);
  const row = await updateApproval(id, { status, decision_note: note, decided_at: new Date().toISOString(), decided_by: state.user.id });
  const log = await logActivity(status, 'approval', id, a?.title);
  return { row, log };
}
async function undoDecision(id, logId) {
  await updateApproval(id, { status: 'pending', decision_note: null, decided_at: null, decided_by: null });
  if (logId) await sb.from('activity_log').delete().eq('id', logId);
}
const createClientRow = async (f) => check(await sb.from('clients').insert({ ...f, workspace_id: ws() }).select().single());
const updateClientRow = async (id, f) => check(await sb.from('clients').update(f).eq('id', id).select().single());
const createRequest = async (f) => check(await sb.from('requests').insert({ ...f, workspace_id: ws() }).select().single());
const updateRequest = async (id, f) => check(await sb.from('requests').update(f).eq('id', id).select().single());
const createQuote = async (f) => check(await sb.from('quotes').insert({ ...f, workspace_id: ws() }).select().single());
const updateQuote = async (id, f) => check(await sb.from('quotes').update(f).eq('id', id).select().single());
const deleteQuote = async (id) => check(await sb.from('quotes').delete().eq('id', id));
const createTask = async (f) => check(await sb.from('maintenance_tasks').insert({ ...f, workspace_id: ws() }).select().single());
const updateTask = async (id, f) => check(await sb.from('maintenance_tasks').update(f).eq('id', id).select().single());

async function loadAll() {
  const [clients, requests, quotes, approvals, tasks, todayLog] = await Promise.all([
    listClients(), listRequests(), listQuotes(), listApprovals(), listTasks(), listTodayLog(),
  ]);
  Object.assign(state, { clients, requests, quotes, approvals, tasks, todayLog, loaded: true });
}
async function refresh() { await safe(loadAll); renderChrome(); renderView(); }

/* ================= UI kit: modal + form builder ================= */
function closeModal() { $('#modal-root').replaceChildren(); document.removeEventListener('keydown', escClose); }
function escClose(e) { if (e.key === 'Escape') closeModal(); }

/**
 * Open a form modal.
 * fields: [{name,label,type,options:[[value,label]],required,half,placeholder}] — consecutive `half` fields share a row.
 */
function openForm({ title, fields, values = {}, submitLabel = 'Save', onSubmit, extra = [] }) {
  const inputs = {};
  const build = (f) => {
    let input;
    const v = values[f.name];
    if (f.type === 'textarea') input = h('textarea', { id: 'f_' + f.name, placeholder: f.placeholder }, v ?? '');
    else if (f.type === 'select') {
      input = h('select', { id: 'f_' + f.name }, f.options.map(([val, lab]) => h('option', { value: val, selected: String(v ?? '') === String(val) }, lab)));
    } else if (f.type === 'checkbox') input = h('input', { id: 'f_' + f.name, type: 'checkbox', checked: !!v });
    else input = h('input', { id: 'f_' + f.name, type: f.type || 'text', value: v ?? '', placeholder: f.placeholder, step: f.type === 'number' ? 'any' : null });
    if (f.required && f.type !== 'checkbox') input.required = true;
    inputs[f.name] = input;
    return f.type === 'checkbox'
      ? h('div', { class: 'field check' }, input, h('label', { for: 'f_' + f.name }, f.label))
      : h('div', { class: 'field' }, h('label', { for: 'f_' + f.name }, f.label), input);
  };
  const body = [];
  for (let i = 0; i < fields.length; i++) {
    if (fields[i].half && fields[i + 1]?.half) { body.push(h('div', { class: 'row2' }, build(fields[i]), build(fields[i + 1]))); i++; }
    else body.push(build(fields[i]));
  }
  const submit = h('button', { class: 'btn primary', type: 'submit' }, submitLabel);
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const out = {};
      for (const f of fields) {
        const el = inputs[f.name];
        out[f.name] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value.trim();
      }
      submit.disabled = true;
      const ok = await safe(() => onSubmit(out));
      submit.disabled = false;
      if (ok !== false && ok !== undefined) closeModal();
    },
  }, body, h('div', { class: 'modal-actions' }, extra, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'), submit));
  const overlay = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === overlay) closeModal(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), form));
  $('#modal-root').replaceChildren(overlay);
  document.addEventListener('keydown', escClose);
  (Object.values(inputs)[0])?.focus();
}
/** Submit handlers return true to close the modal; wrap so errors keep it open. */
const done = async (fn) => { await fn(); return true; };

function confirmBox(message, onYes, yesLabel = 'Delete') {
  const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' }, h('h2', {}, message),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn', onclick: closeModal }, 'Cancel'),
      h('button', { class: 'btn danger', onclick: async () => { closeModal(); await safe(onYes); } }, yesLabel))));
  $('#modal-root').replaceChildren(overlay);
  document.addEventListener('keydown', escClose);
}

const clientOptions = (blank) => [...(blank ? [['', blank]] : []), ...state.clients.map((c) => [c.id, c.name])];
const optsFrom = (obj) => Object.entries(obj);

/* ================= Auth ================= */
function showOnly(which) {
  $('#boot').hidden = true;
  $('#auth').hidden = which !== 'auth';
  $('#app').hidden = which !== 'app';
}
const authBrand = () => h('div', { class: 'auth-brand' }, h('img', { src: 'assets/logo.svg', alt: 'Lavender Condo Support Services' }), h('div', { class: 'auth-sub' }, 'Admin'));

function renderLogin() {
  showOnly('auth');
  const email = h('input', { type: 'email', id: 'em', required: true, autocomplete: 'email', placeholder: 'you@example.com' });
  const pass = h('input', { type: 'password', id: 'pw', required: true, autocomplete: 'current-password' });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Sign in');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
      btn.disabled = false;
      if (error) toast(error.message, { error: true });
    },
  },
  h('div', { class: 'field' }, h('label', { for: 'em' }, 'Email'), email),
  h('div', { class: 'field' }, h('label', { for: 'pw' }, 'Password'), pass), btn,
  h('div', { style: { textAlign: 'center', marginTop: '6px' } }, h('button', {
    class: 'link', type: 'button',
    onclick: async () => {
      if (!email.value.trim()) return toast('Enter your email first, then tap “Forgot password?”', { error: true });
      const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.href.split('#')[0] });
      if (error) toast(error.message, { error: true }); else toast('Password reset email sent — check your inbox.');
    },
  }, 'Forgot password?')));
  $('#auth').replaceChildren(h('div', { class: 'auth-card' }, authBrand(), h('h1', {}, 'Welcome back'), h('p', { class: 'sub' }, 'Sign in to your daily cockpit.'), form));
}

function renderRecovery() {
  showOnly('auth');
  const pw = h('input', { type: 'password', id: 'np', required: true, minlength: 6, autocomplete: 'new-password' });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const { error } = await sb.auth.updateUser({ password: pw.value });
      if (error) return toast(error.message, { error: true });
      toast('Password updated.');
      recovering = false;
      history.replaceState(null, '', location.pathname + location.search + '#/approvals');
      await startApp();
    },
  }, h('div', { class: 'field' }, h('label', { for: 'np' }, 'New password'), pw), h('button', { class: 'btn primary', style: { width: '100%' } }, 'Set new password'));
  $('#auth').replaceChildren(h('div', { class: 'auth-card' }, authBrand(), h('h1', {}, 'Set a new password'), h('p', { class: 'sub' }, 'Choose something you haven’t used elsewhere.'), form));
}

let recovering = /type=recovery/.test(location.hash);
let starting = false;
async function startApp() {
  if (starting) return;
  starting = true;
  try {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return renderLogin();
    state.user = user;
    const m = check(await sb.from('workspace_members').select('workspace_id, display_name').eq('user_id', user.id).order('created_at').limit(1));
    if (!m.length) { showOnly('auth'); $('#auth').replaceChildren(h('div', { class: 'auth-card' }, authBrand(), h('h1', {}, 'No workspace yet'), h('p', { class: 'sub' }, 'Your account has no workspace. Ask an admin to check your setup.'), h('button', { class: 'btn', onclick: () => sb.auth.signOut() }, 'Sign out'))); return; }
    state.workspaceId = m[0].workspace_id;
    state.displayName = m[0].display_name || 'there';
    showOnly('app');
    renderChrome();
    $('#view').replaceChildren(...[1, 2, 3].map(() => h('div', { class: 'skel', style: { marginBottom: '14px' } })));
    await refresh();
  } catch (e) { console.error(e); showOnly('auth'); renderLogin(); } finally { starting = false; }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') { recovering = true; renderRecovery(); return; }
  if (event === 'SIGNED_OUT') { Object.assign(state, { user: null, loaded: false }); recovering = false; renderLogin(); return; }
  if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session && !recovering && !state.user) setTimeout(startApp, 0);
  if (event === 'INITIAL_SESSION' && !session) renderLogin();
});

/* ================= Chrome (nav) ================= */
function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'approvals').split('/');
  return { name: NAV.some((n) => n[0] === parts[0]) ? parts[0] : 'approvals', id: parts[1] };
}
const pendingCount = () => state.approvals.filter((a) => a.status === 'pending').length;

function renderChrome() {
  const cur = route().name;
  const link = (n, cls) => {
    const badge = n[0] === 'approvals' && pendingCount() ? h('span', { class: 'badge' }, pendingCount()) : null;
    return h('a', { class: cls + (cur === n[0] ? ' active' : ''), href: '#/' + n[0], 'aria-current': cur === n[0] ? 'page' : null },
      h('span', { class: 'ico' }, n[1]), h('span', {}, n[2]), badge);
  };
  $('#side').replaceChildren(h('div', { class: 'brand' }, h('img', { src: 'assets/logo-mark.svg', alt: '' }), 'Lavender'), ...NAV.slice(0, 5).map((n) => link(n, "nav-item")), h('div', { class: 'spacer' }), link(NAV[5], 'nav-item'));
  $('#tabbar').replaceChildren(...NAV.map((n) => link(n, 'tab')));
}

/* ================= View: Approvals ================= */
function header(title, sub, ...actions) {
  return h('div', { class: 'head' }, h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null), h('div', { class: 'actions' }, actions));
}

function viewApprovals() {
  const pending = state.approvals.filter((a) => a.status === 'pending');
  const urgentN = pending.filter((a) => a.urgent).length;
  const hr = new Date().getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const sub = h('span', {}, `${pending.length} item${pending.length === 1 ? '' : 's'} to review, `, urgentN ? h('b', {}, `${urgentN} urgent`) : '0 urgent');
  const root = h('div', {}, header(`${greet}, ${state.displayName}.`, sub, h('button', { class: 'btn primary', onclick: () => openApprovalForm() }, '+ New approval')));

  // filter chips
  const chip = (key, label, dot) => h('button', { class: 'chip' + (state.apFilter === key ? ' on' : ''), onclick: () => { state.apFilter = key; renderView(); } }, dot || null, label);
  const clientsWithPending = state.clients.filter((c) => pending.some((a) => a.client_id === c.id));
  root.append(h('div', { class: 'chips' }, chip('all', 'All'), chip('urgent', 'Urgent'), clientsWithPending.map((c) => chip(c.id, c.name, clientDot(c)))));

  let list = pending;
  if (state.apFilter === 'urgent') list = pending.filter((a) => a.urgent);
  else if (state.apFilter !== 'all') list = pending.filter((a) => a.client_id === state.apFilter);

  if (!list.length) { root.append(recap(pending.length === 0)); return root; }

  const urgent = list.filter((a) => a.urgent);
  const rest = list.filter((a) => !a.urgent);
  if (urgent.length) {
    root.append(h('div', { class: 'group-h red' }, '🚨 Urgent'), h('div', { class: 'stack' }, urgent.map(approvalCard)));
  }
  const groups = new Map();
  rest.forEach((a) => { const k = a.client_id || 'none'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); });
  for (const [k, items] of groups) {
    const c = clientOf(k);
    root.append(h('div', { class: 'group-h' }, clientDot(c), c ? c.name : 'No client'), h('div', { class: 'stack' }, items.map(approvalCard)));
  }
  return root;
}

function recap(allClear) {
  const log = state.todayLog.filter((l) => ['approved', 'rejected', 'created'].includes(l.action));
  const n = (a) => log.filter((l) => l.action === a).length;
  const icons = { approved: '✅', rejected: '⛔', created: '🆕' };
  return h('div', { class: 'empty' },
    h('h2', {}, allClear ? 'You’re all caught up ✨' : 'Nothing matches this filter'),
    allClear ? h('p', {}, 'No approvals waiting for you.') : h('p', {}, 'Try another filter.'),
    allClear ? h('div', { class: 'card recap' }, h('h3', {}, 'Done for today'),
      h('div', { class: 'counts', style: { marginTop: '8px' } }, h('span', { class: 'pill green' }, `${n('approved')} approved`), h('span', { class: 'pill soft-red' }, `${n('rejected')} rejected`), h('span', { class: 'pill' }, `${n('created')} created`)),
      log.length ? h('ul', {}, log.map((l) => h('li', {}, icons[l.action], h('span', {}, `${l.action[0].toUpperCase() + l.action.slice(1)}: ${l.summary || ''}`)))) : h('p', { class: 'muted', style: { marginTop: '8px' } }, 'Nothing logged yet today.')) : null);
}

function approvalCard(a) {
  const c = clientOf(a.client_id);
  const [icon, label] = KINDS[a.kind] || KINDS.other;
  const draftBox = h('div', { class: 'draft' }, a.draft || '');
  const actions = h('div', { class: 'ap-actions' });
  const card = h('article', { class: 'card ap' + (a.urgent ? ' urgent' : ''), 'data-id': a.id },
    h('div', { class: 'ap-top' }, h('span', {}, `${icon} ${label}`), a.urgent ? h('span', { class: 'pill red' }, 'Urgent') : null,
      h('span', { class: 'pill gray' }, SOURCES[a.source] || a.source), h('span', { class: 'age' }, relTime(a.created_at))),
    h('h3', {}, a.title),
    h('div', { class: 'who' }, clientDot(c), c ? c.name : 'No client'),
    a.what_done ? h('div', { class: 'kv' }, h('b', {}, 'What was done'), h('div', {}, a.what_done)) : null,
    a.why ? h('div', { class: 'kv' }, h('b', {}, 'Why'), h('div', {}, a.why)) : null,
    a.draft ? h('div', { class: 'kv' }, h('b', {}, 'Draft'), draftBox) : null, actions);

  const normalButtons = () => {
    actions.replaceChildren(
      h('button', { class: 'btn primary', onclick: () => decide(a, card, 'approved') }, '✓ Approve'),
      h('button', { class: 'btn', onclick: startEdit }, 'Edit'),
      h('button', { class: 'btn danger', onclick: () => rejectFlow(a, card) }, 'Reject'));
  };
  function startEdit() {
    const ta = h('textarea', { class: 'draft-edit' }, a.draft || '');
    if (a.draft) draftBox.replaceWith(ta);
    else card.insertBefore(h('div', { class: 'kv' }, h('b', {}, 'Draft'), ta), actions);
    actions.replaceChildren(
      h('button', { class: 'btn primary', onclick: async () => {
        const row = await safe(() => updateApproval(a.id, { draft: ta.value }));
        if (row) { Object.assign(a, row); toast('Draft saved — still pending.'); renderView(); }
      } }, 'Save'),
      h('button', { class: 'btn', onclick: renderView }, 'Cancel'));
    ta.focus();
  }
  normalButtons();
  return card;
}

function rejectFlow(a, card) {
  openForm({
    title: 'Reject this item?', submitLabel: 'Reject',
    fields: [{ name: 'note', label: 'Reason (optional)', type: 'textarea' }],
    onSubmit: async (v) => { decide(a, card, 'rejected', v.note || null); return true; },
  });
}

async function decide(a, card, status, note = null) {
  card.querySelectorAll('button').forEach((b) => (b.disabled = true));
  const res = await safe(() => decideApproval(a.id, status, note));
  if (!res) { card.querySelectorAll('button').forEach((b) => (b.disabled = false)); return; }
  card.classList.add(status === 'approved' ? 'out-ok' : 'out-no');
  await sleep(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300);
  toast(status === 'approved' ? `Approved: ${a.title}` : `Rejected: ${a.title}`, {
    ms: 8000,
    action: { label: 'Undo', fn: async () => { await safe(() => undoDecision(a.id, res.log?.id)); await refresh(); } },
  });
  await refresh();
}

function openApprovalForm() {
  openForm({
    title: 'New approval', submitLabel: 'Create',
    fields: [
      { name: 'client_id', label: 'Client', type: 'select', options: clientOptions('— No client —') },
      { name: 'request_id', label: 'Linked request (optional)', type: 'select', options: [['', '— None —'], ...state.requests.map((r) => [r.id, r.title])] },
      { name: 'kind', label: 'Kind', type: 'select', options: Object.entries(KINDS).map(([k, v]) => [k, v[1]]) },
      { name: 'title', label: 'Title', required: true },
      { name: 'what_done', label: 'What was done', type: 'textarea' },
      { name: 'why', label: 'Why', type: 'textarea' },
      { name: 'draft', label: 'Draft', type: 'textarea' },
      { name: 'urgent', label: 'Urgent', type: 'checkbox' },
    ],
    onSubmit: (v) => done(async () => {
      await createApproval({ ...v, client_id: nullIfEmpty(v.client_id), request_id: nullIfEmpty(v.request_id), });
      toast('Approval created.'); await refresh();
    }),
  });
}

/* ================= View: Requests ================= */
function viewRequests() {
  const root = h('div', {}, header('Requests', 'Drag cards between columns, or use “Move to…”.', h('button', { class: 'btn primary', onclick: () => openRequestForm() }, '+ New request')));
  const clientSel = h('select', { 'aria-label': 'Filter by client', onchange: (e) => { state.rqClient = e.target.value; renderView(); } },
    h('option', { value: 'all' }, 'All clients'), state.clients.map((c) => h('option', { value: c.id, selected: state.rqClient === c.id }, c.name)));
  const catSel = h('select', { 'aria-label': 'Filter by category', onchange: (e) => { state.rqCategory = e.target.value; renderView(); } },
    h('option', { value: 'all' }, 'All categories'), optsFrom(CATEGORIES).map(([k, v]) => h('option', { value: k, selected: state.rqCategory === k }, v)));
  root.append(h('div', { class: 'filters' }, clientSel, catSel));

  const list = state.requests.filter((r) => (state.rqClient === 'all' || r.client_id === state.rqClient) && (state.rqCategory === 'all' || r.category === state.rqCategory));
  const board = h('div', { class: 'board' });
  for (const [status, label] of optsFrom(STATUSES)) {
    const items = list.filter((r) => r.status === status);
    const col = h('div', {
      class: 'col',
      ondragover: (e) => { e.preventDefault(); col.classList.add('over'); },
      ondragleave: () => col.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); col.classList.remove('over'); moveRequest(e.dataTransfer.getData('text/plain'), status); },
    }, h('div', { class: 'col-h' }, label, h('span', { class: 'pill count' }, items.length)), h('div', { class: 'cards' }, items.map(requestCard)));
    board.append(col);
  }
  root.append(board);
  return root;
}

function requestCard(r) {
  const c = clientOf(r.client_id);
  const qn = state.quotes.filter((q) => q.request_id === r.id).length;
  const overdue = r.due_date && r.status !== 'done' && r.due_date < todayStr();
  const urgent = r.urgency === 'urgent';
  return h('article', {
    class: 'card rq' + (urgent ? ' urgent' : ''), draggable: 'true',
    ondragstart: (e) => { e.dataTransfer.setData('text/plain', r.id); e.currentTarget.classList.add('dragging'); },
    ondragend: (e) => e.currentTarget.classList.remove('dragging'),
  },
  h('h3', { onclick: () => openRequestForm(r) }, r.title),
  h('div', { class: 'who muted', style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px' } }, clientDot(c), c ? c.name : 'No client', r.unit ? ` · Unit ${r.unit}` : ''),
  h('div', { class: 'meta' }, h('span', { class: 'pill' }, CATEGORIES[r.category] || r.category),
    urgent ? h('span', { class: 'pill red' }, 'Urgent') : r.urgency === 'high' ? h('span', { class: 'pill amber' }, 'High') : null,
    r.due_date ? h('span', { class: 'due' + (overdue ? ' over' : '') }, `${overdue ? 'Overdue · ' : 'Due '}${fmtDate(r.due_date)}`) : null,
    qn ? h('span', { class: 'pill gray' }, `${qn} quote${qn > 1 ? 's' : ''}`) : null),
  h('select', { 'aria-label': 'Move to', onchange: (e) => moveRequest(r.id, e.target.value) },
    h('option', { value: '' }, 'Move to…'), optsFrom(STATUSES).filter(([k]) => k !== r.status).map(([k, v]) => h('option', { value: k }, v))));
}

async function moveRequest(id, status) {
  const r = requestOf(id);
  if (!r || !status || r.status === status) return renderView();
  const maxPos = Math.max(0, ...state.requests.filter((x) => x.status === status).map((x) => x.position));
  const prev = { status: r.status, position: r.position };
  Object.assign(r, { status, position: maxPos + 1 });
  renderView();
  const row = await safe(() => updateRequest(id, { status, position: maxPos + 1 }));
  if (!row) Object.assign(r, prev);
  else toast(`Moved to ${STATUSES[status]}.`);
  renderView();
}

function openRequestForm(r) {
  openForm({
    title: r ? 'Edit request' : 'New request', values: r || { urgency: 'normal', status: 'new', category: 'general' },
    fields: [
      { name: 'title', label: 'Title', required: true },
      { name: 'client_id', label: 'Client', type: 'select', options: clientOptions('— No client —') },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'category', label: 'Category', type: 'select', options: optsFrom(CATEGORIES), half: true },
      { name: 'urgency', label: 'Urgency', type: 'select', options: optsFrom(URGENCY), half: true },
      { name: 'status', label: 'Status', type: 'select', options: optsFrom(STATUSES), half: true },
      { name: 'unit', label: 'Unit', half: true },
      { name: 'due_date', label: 'Due date', type: 'date' },
    ],
    onSubmit: (v) => done(async () => {
      const f = { ...v, client_id: nullIfEmpty(v.client_id), due_date: nullIfEmpty(v.due_date), unit: nullIfEmpty(v.unit) };
      if (r) await updateRequest(r.id, f); else await createRequest(f);
      toast(r ? 'Request updated.' : 'Request created.'); await refresh();
    }),
  });
}

/* ================= View: Quotes ================= */
function viewQuotes() {
  const root = h('div', {}, header('Quotes', 'Compare up to 3 quotes per request.'));
  const reqs = [...state.requests].sort((a, b) => (b.category === 'quotes') - (a.category === 'quotes'));
  if (!reqs.length) { root.append(h('div', { class: 'empty' }, h('h2', {}, 'No requests yet'), h('p', {}, 'Create a request first.'))); return root; }
  if (!state.quoteReq || !requestOf(state.quoteReq)) state.quoteReq = reqs[0].id;

  const picker = h('div', { class: 'req-list' }, reqs.map((r) => {
    const n = state.quotes.filter((q) => q.request_id === r.id).length;
    return h('button', { class: 'req-opt' + (state.quoteReq === r.id ? ' on' : ''), onclick: () => { state.quoteReq = r.id; renderView(); } },
      clientDot(clientOf(r.client_id)), h('span', { style: { flex: 1 } }, r.title), r.category === 'quotes' ? h('span', { class: 'pill' }, 'Quotes') : null, n ? h('span', { class: 'pill gray' }, `${n}/3`) : null);
  }));
  root.append(h('details', { class: 'card', open: reqs.length < 8 ? true : null, style: { marginBottom: '14px' } }, h('summary', { style: { fontWeight: 700, cursor: 'pointer', minHeight: '32px' } }, 'Choose a request'), h('div', { style: { marginTop: '10px', maxHeight: '300px', overflow: 'auto' } }, picker)));

  const req = requestOf(state.quoteReq);
  const qs = state.quotes.filter((q) => q.request_id === req.id);
  root.append(h('div', { class: 'head' }, h('div', {}, h('h2', {}, req.title), h('p', { class: 'sub' }, clientOf(req.client_id)?.name || '')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => (qs.length >= 3 ? toast('A request can have up to 3 quotes. Delete one to add another.', { error: true }) : openQuoteForm(req)) }, '+ Add quote'),
      h('button', { class: 'btn primary', disabled: qs.length ? null : true, onclick: () => sendQuotesForApproval(req, qs) }, 'Send for approval'))));

  if (!qs.length) { root.append(h('div', { class: 'empty' }, h('p', {}, 'No quotes yet for this request.'))); return root; }
  const amounts = qs.map((q) => q.amount).filter((a) => a !== null);
  const lowest = amounts.length ? Math.min(...amounts) : null;
  root.append(h('div', { class: 'compare' }, qs.map((q) => {
    const isLow = lowest !== null && q.amount === lowest && qs.length > 1;
    return h('article', { class: 'card qc' + (isLow ? ' low' : '') + (q.recommended ? ' rec' : '') },
      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, isLow ? h('span', { class: 'pill green' }, 'Lowest price') : null, q.recommended ? h('span', { class: 'pill' }, '⭐ Recommended') : null),
      h('h3', { style: { marginTop: '6px' } }, q.contractor),
      h('div', { class: 'amt' }, money(q.amount), h('span', { class: 'muted', style: { fontSize: '13px', fontWeight: 600 } }, q.includes_hst ? ' incl. HST' : ' + HST')),
      h('dl', {}, h('dt', {}, 'Contact'), h('dd', {}, q.contact || '—'), h('dt', {}, 'Timeline'), h('dd', {}, q.timeline || '—'), h('dt', {}, 'Warranty'), h('dd', {}, q.warranty || '—'), h('dt', {}, 'Scope'), h('dd', {}, q.scope || '—'), q.notes ? [h('dt', {}, 'Notes'), h('dd', {}, q.notes)] : null),
      h('div', { class: 'ap-actions' },
        h('button', { class: 'btn sm' + (q.recommended ? '' : ' primary'), onclick: () => recommendQuote(req, q) }, q.recommended ? 'Clear recommendation' : 'Recommend'),
        h('button', { class: 'btn sm', onclick: () => openQuoteForm(req, q) }, 'Edit'),
        h('button', { class: 'btn sm danger', onclick: () => confirmBox(`Delete quote from ${q.contractor}?`, async () => { await deleteQuote(q.id); await refresh(); }) }, 'Delete')));
  })));
  return root;
}

function openQuoteForm(req, q) {
  openForm({
    title: q ? 'Edit quote' : 'Add quote', values: q || {},
    fields: [
      { name: 'contractor', label: 'Contractor', required: true },
      { name: 'contact', label: 'Contact (email / phone)' },
      { name: 'amount', label: 'Amount (CAD)', type: 'number', half: true },
      { name: 'includes_hst', label: 'Amount includes HST', type: 'checkbox' },
      { name: 'timeline', label: 'Timeline', half: true }, { name: 'warranty', label: 'Warranty', half: true },
      { name: 'scope', label: 'Scope', type: 'textarea' }, { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => done(async () => {
      if (!q && state.quotes.filter((x) => x.request_id === req.id).length >= 3) { toast('A request can have up to 3 quotes.', { error: true }); return; }
      const f = { ...v, contact: nullIfEmpty(v.contact), timeline: nullIfEmpty(v.timeline), warranty: nullIfEmpty(v.warranty), scope: nullIfEmpty(v.scope), notes: nullIfEmpty(v.notes) };
      if (q) await updateQuote(q.id, f); else await createQuote({ ...f, request_id: req.id });
      toast('Quote saved.'); await refresh();
    }),
  });
}

async function recommendQuote(req, q) {
  const others = state.quotes.filter((x) => x.request_id === req.id && x.recommended && x.id !== q.id);
  for (const o of others) await safe(() => updateQuote(o.id, { recommended: false }));
  await safe(() => updateQuote(q.id, { recommended: !q.recommended }));
  await refresh();
}

async function sendQuotesForApproval(req, qs) {
  const rec = qs.find((q) => q.recommended);
  const sorted = [...qs].sort((a, b) => (b.recommended ? 1 : 0) - (a.recommended ? 1 : 0));
  const priced = qs.filter((q) => q.amount !== null);
  const cheapest = priced.length ? priced.reduce((m, q) => (q.amount < m.amount ? q : m)) : null;
  const line = (q) => `• ${q.contractor} – ${money(q.amount)} ${q.includes_hst ? 'incl. HST' : '+ HST'}${q.warranty ? `, ${q.warranty}` : ''}${q.timeline ? `, ${q.timeline}` : ''}${q.recommended ? ' (recommended)' : ''}`;
  const lead = rec || cheapest || qs[0];
  const draft = `Dear Board,\n\nWe received ${qs.length} quote${qs.length > 1 ? 's' : ''} for "${req.title}":\n${sorted.map(line).join('\n')}\n\nNote: amounts marked "+ HST" are before HST; amounts marked "incl. HST" already include it.\n\nPlease reply to approve ${lead.contractor} so we can proceed.\n\nCatherine`;
  const why = rec ? `${rec.contractor} is recommended${cheapest && cheapest.id !== rec.id ? `; ${cheapest.contractor} is the lowest price at ${money(cheapest.amount)}` : ' and is also the lowest price'}.`
    : cheapest ? `No recommendation set; ${cheapest.contractor} is the lowest price at ${money(cheapest.amount)}.` : 'Quotes collected for board review.';
  const row = await safe(() => createApproval({
    client_id: req.client_id, request_id: req.id, kind: 'quote', urgent: req.urgency === 'urgent',
    title: `Approve ${lead.contractor} for ${req.title}`, what_done: `Collected ${qs.length} quote${qs.length > 1 ? 's' : ''}`, why, draft,
  }));
  if (row) { toast('Sent to Approvals.'); await refresh(); location.hash = '#/approvals'; }
}

/* ================= View: Calendar ================= */
const pad2 = (n) => String(n).padStart(2, '0');
const dKey = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
const keyToDate = (k) => new Date(k + 'T00:00:00');
const longDay = (k) => keyToDate(k).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDay = (k) => keyToDate(k).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
const validKey = (k) => { const [y, m, d] = k.split('-').map(Number); const dt = new Date(y, m - 1, d); return dt.getMonth() === m - 1 && dt.getDate() === d; };
const rerender = () => { const y = window.scrollY; renderView(); window.scrollTo(0, y); };

/** Every dated thing the calendar can show for the given years, honouring the client filter. */
function calItems(years) {
  const out = [];
  const seen = new Set();
  const push = (it) => { const k = `${it.kind}:${it.id}:${it.date}`; if (!seen.has(k)) { seen.add(k); out.push(it); } };
  const wanted = (cid) => state.calClient === 'all' || cid === state.calClient;
  for (const t of state.tasks) {
    if (!wanted(t.client_id)) continue;
    const base = { kind: 'task', id: t.id, title: t.title, client_id: t.client_id, status: t.status, vendor: t.vendor, ref: t, closed: t.status === 'done' || t.status === 'skipped' };
    if (t.due_date) {
      push({ ...base, date: t.due_date, until: t.due_date, origin: t.due_date });
      if (t.recurrence === 'annual') {
        const [, mm, dd] = t.due_date.split('-');
        years.forEach((y) => { const k = `${y}-${mm}-${dd}`; if (validKey(k)) push({ ...base, date: k, until: k, origin: t.due_date }); });
      }
    } else {
      years.forEach((y) => push({ ...base, date: dKey(y, t.month, 1), until: dKey(y, t.month, new Date(y, t.month, 0).getDate()), monthLevel: true, origin: '' }));
    }
  }
  for (const r of state.requests) {
    if (!r.due_date || !wanted(r.client_id)) continue;
    push({ kind: 'request', id: r.id, title: r.title, client_id: r.client_id, status: r.status, ref: r, date: r.due_date, until: r.due_date, origin: r.due_date, closed: r.status === 'done' });
  }
  return out;
}

const itemStatusLabel = (it) => (it.kind === 'task' ? TASK_STATUS[it.status] : STATUSES[it.status]) || it.status;
const itemPillClass = (it) => (it.status === 'done' ? 'green' : it.status === 'skipped' || it.kind === 'request' ? 'gray' : '');
const itemWhen = (it) => (it.monthLevel ? `All of ${MONTHS[keyToDate(it.date).getMonth()]}` : shortDay(it.date));

/** Overdue = dated items whose due date has passed (not month-level annual planning). Upcoming excludes done/skipped. */
function calUpcoming(throughYear) {
  const today = todayStr();
  const y = new Date().getFullYear();
  const all = calItems([y - 1, y, y + 1]);
  const lastMissed = new Map();
  const up = [];
  for (const it of all) {
    if (it.closed) continue;
    if (it.until >= today) {
      if (it.date <= `${throughYear}-12-31`) up.push({ ...it, sort: it.date < today ? today : it.date });
      continue;
    }
    if (it.monthLevel) continue; // annual month tasks are planning items, not overdue
    if (it.origin && it.date < it.origin) continue;
    const key = it.kind + it.id;
    if (!lastMissed.has(key) || lastMissed.get(key).date < it.date) lastMissed.set(key, it);
  }
  const byDate = (a, b) => (a.sort || a.date).localeCompare(b.sort || b.date) || a.title.localeCompare(b.title);
  return { overdue: [...lastMissed.values()].sort(byDate), upcoming: up.sort(byDate) };
}

function selectDay(key) {
  state.calSelected = key;
  const d = keyToDate(key);
  state.calCursor = new Date(d.getFullYear(), d.getMonth(), 1);
}
function openItem(it) {
  if (it.kind === 'task') openTaskForm(it.ref);
  else toast(`Request: ${it.title}`, { action: { label: 'Open requests', fn: () => { location.hash = '#/requests'; } } });
}
function pickItem(it) { selectDay(it.date); rerender(); openItem(it); }

function itemRow(it, { when = false } = {}) {
  const c = clientOf(it.client_id);
  return h('button', { class: 'up-row', type: 'button', onclick: () => pickItem(it) },
    when ? h('span', { class: 'up-when' }, itemWhen(it)) : null,
    h('span', { class: 'up-main' },
      h('span', { class: 'up-title' }, it.title),
      h('span', { class: 'up-meta' }, clientDot(c), c ? c.name : 'No client', it.vendor ? ` · ${it.vendor}` : '', it.monthLevel && !when ? ' · All month' : '')),
    it.kind === 'request' ? h('span', { class: 'pill gray' }, 'Request') : null,
    h('span', { class: 'pill ' + itemPillClass(it) }, itemStatusLabel(it)));
}

function setCalView(v) {
  state.calView = v;
  try { localStorage.setItem('lavender.calView', v); } catch { /* storage blocked */ }
  renderView();
}

function viewCalendar() {
  const seg = (v, label) => h('button', { class: 'seg-btn' + (state.calView === v ? ' on' : ''), type: 'button', 'aria-pressed': String(state.calView === v), onclick: () => setCalView(v) }, label);
  const root = h('div', {}, header('Maintenance calendar', 'Tasks and request due dates.',
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Calendar view' }, seg('calendar', 'Calendar'), seg('list', 'List')),
    h('button', { class: 'btn primary', onclick: () => openTaskForm() }, '+ Add task')));
  root.append(h('div', { class: 'chips' },
    h('button', { class: 'chip' + (state.calClient === 'all' ? ' on' : ''), onclick: () => { state.calClient = 'all'; renderView(); } }, 'All clients'),
    state.clients.map((c) => h('button', { class: 'chip' + (state.calClient === c.id ? ' on' : ''), onclick: () => { state.calClient = c.id; renderView(); } }, clientDot(c), c.name))));
  root.append(h('div', { class: 'legend' }, optsFrom(TASK_STATUS).map(([k, v]) => h('span', { class: 'cal-chip task ' + k }, v)), h('span', { class: 'cal-chip task req' }, 'Request due')));
  root.append(state.calView === 'list' ? calList() : h('div', { class: 'cal-layout' }, h('div', { class: 'cal-main' }, calMonth(), calDayPanel()), calSidebar()));
  return root;
}

function calMonth() {
  const cur = state.calCursor;
  const y = cur.getFullYear(); const m = cur.getMonth();
  const today = todayStr();
  const first = new Date(y, m, 1);
  const start = new Date(y, m, 1 - first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(y, m + 1, 0).getDate()) / 7);
  const items = calItems([y - 1, y, y + 1]);
  const byDay = new Map();
  items.forEach((it) => { if (!byDay.has(it.date)) byDay.set(it.date, []); byDay.get(it.date).push(it); });
  const go = (delta) => { state.calCursor = new Date(y, m + delta, 1); rerender(); };

  const nav = h('div', { class: 'cal-nav' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous month', onclick: () => go(-1) }, '‹'),
    h('h2', { class: 'cal-title', 'aria-live': 'polite' }, `${MONTHS[m]} ${y}`),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next month', onclick: () => go(1) }, '›'),
    h('button', { class: 'btn sm', type: 'button', onclick: () => { selectDay(today); rerender(); } }, 'Today'));

  const grid = h('div', { class: 'cal-grid', role: 'grid', 'aria-label': `${MONTHS[m]} ${y}` },
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('div', { class: 'cal-dow', role: 'columnheader' }, h('span', { class: 'long' }, d), h('span', { class: 'short', 'aria-hidden': 'true' }, d[0]))));
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
    const list = (byDay.get(key) || []).sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
    const out = d.getMonth() !== m;
    const label = `${longDay(key)}${list.length ? `, ${list.length} item${list.length === 1 ? '' : 's'}` : ''}`;
    grid.append(h('div', {
      class: 'cal-cell' + (out ? ' out' : '') + (key === state.calSelected ? ' sel' : ''), role: 'gridcell', onclick: () => { selectDay(key); rerender(); },
    },
    h('button', { class: 'cal-num' + (key === today ? ' today' : ''), type: 'button', 'aria-label': label, 'aria-pressed': String(key === state.calSelected), 'aria-current': key === today ? 'date' : null, onclick: (e) => { e.stopPropagation(); selectDay(key); rerender(); } }, d.getDate()),
    list.slice(0, 3).map((it) => h('span', { class: 'cal-chip task ' + (it.kind === 'request' ? 'req' : it.status), title: `${it.kind === 'request' ? 'Request: ' : ''}${it.title}${it.monthLevel ? ' (all month)' : ''}` }, it.title)),
    list.length > 3 ? h('span', { class: 'cal-more' }, `+${list.length - 3} more`) : null));
  }
  return h('section', { class: 'card cal-card' }, nav, grid);
}

function calDayPanel() {
  const key = state.calSelected;
  if (!key) return h('section', { class: 'card day-panel' }, h('p', { class: 'muted' }, 'Tap a day to see its items.'));
  const items = calItems([keyToDate(key).getFullYear()]).filter((it) => it.date === key);
  return h('section', { class: 'card day-panel', 'aria-label': 'Selected day' }, h('h3', {}, longDay(key)),
    items.length ? h('div', { class: 'up-list' }, items.map((it) => itemRow(it))) : h('p', { class: 'muted' }, 'No items on this date.'));
}

function calSidebar() {
  const { overdue, upcoming } = calUpcoming(new Date().getFullYear() + 1);
  const side = h('aside', { class: 'card cal-side' }, h('h3', {}, 'Upcoming'));
  if (overdue.length) side.append(h('div', { class: 'group-h red sm' }, 'Overdue'), h('div', { class: 'up-list' }, overdue.slice(0, 5).map((it) => itemRow(it, { when: true }))));
  if (!upcoming.length) { side.append(h('p', { class: 'muted' }, 'No upcoming items.')); return side; }
  const groups = new Map();
  upcoming.slice(0, 12).forEach((it) => { if (!groups.has(it.sort)) groups.set(it.sort, []); groups.get(it.sort).push(it); });
  for (const [k, list] of groups) side.append(h('div', { class: 'group-h sm' }, k === todayStr() ? `Today · ${shortDay(k)}` : shortDay(k)), h('div', { class: 'up-list' }, list.map((it) => itemRow(it))));
  return side;
}

function calList() {
  const { overdue, upcoming } = calUpcoming(new Date().getFullYear() + 1);
  const wrap = h('div', { class: 'cal-list' });
  if (!overdue.length && !upcoming.length) return h('div', { class: 'empty' }, h('h2', {}, 'Nothing upcoming'), h('p', {}, 'Add a task or give a request a due date.'));
  if (overdue.length) wrap.append(h('div', { class: 'group-h red' }, `Overdue (${overdue.length})`), h('div', { class: 'up-list card' }, overdue.map((it) => itemRow(it, { when: true }))));
  const groups = new Map();
  upcoming.forEach((it) => { const d = keyToDate(it.sort); const k = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); });
  for (const [k, list] of groups) wrap.append(h('div', { class: 'group-h' }, k), h('div', { class: 'up-list card' }, list.map((it) => itemRow(it, { when: true }))));
  return wrap;
}

function openTaskForm(t) {
  const defClient = state.calClient !== 'all' ? state.calClient : state.clients[0]?.id;
  openForm({
    title: t ? 'Edit task' : 'Add task', values: t || { client_id: defClient, month: state.calCursor.getMonth() + 1, status: 'scheduled', category: 'maintenance', due_date: state.calSelected || '' },
    fields: [
      { name: 'title', label: 'Title', required: true },
      { name: 'client_id', label: 'Client', type: 'select', options: clientOptions() },
      { name: 'month', label: 'Month', type: 'select', options: MONTHS.map((m, i) => [i + 1, m]), half: true },
      { name: 'due_date', label: 'Due date (optional)', type: 'date', half: true },
      { name: 'status', label: 'Status', type: 'select', options: optsFrom(TASK_STATUS), half: true },
      { name: 'category', label: 'Category', half: true }, { name: 'vendor', label: 'Vendor' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => done(async () => {
      if (!v.client_id) { toast('Add a client first.', { error: true }); throw new Error('no client'); }
      const due = nullIfEmpty(v.due_date);
      const f = { ...v, due_date: due, month: due ? Number(due.slice(5, 7)) : Number(v.month), vendor: nullIfEmpty(v.vendor), notes: nullIfEmpty(v.notes), category: nullIfEmpty(v.category) };
      if (t) await updateTask(t.id, f); else await createTask(f);
      toast('Task saved.'); await refresh();
    }),
  });
}

/* ================= View: Clients ================= */
function viewClients(id) {
  if (id && clientOf(id)) return viewClientDetail(clientOf(id));
  const root = h('div', {}, header('Clients', `${state.clients.length} condo corporation${state.clients.length === 1 ? '' : 's'}`, h('button', { class: 'btn primary', onclick: () => openClientForm() }, '+ Add client')));
  root.append(h('div', { class: 'grid' }, state.clients.map((c) => {
    const open = state.requests.filter((r) => r.client_id === c.id && r.status !== 'done').length;
    const pend = state.approvals.filter((a) => a.client_id === c.id && a.status === 'pending').length;
    return h('article', { class: 'card hover cl', style: { borderTopColor: c.color || '#8b5cf6' }, tabindex: 0, onclick: () => (location.hash = '#/clients/' + c.id), onkeydown: (e) => { if (e.key === 'Enter') location.hash = '#/clients/' + c.id; } },
      h('h3', {}, c.name), h('div', { class: 'muted' }, [c.units ? `${c.units} units` : null, c.address].filter(Boolean).join(' · ')),
      c.contact_name ? h('div', {}, `👤 ${c.contact_name}`) : null,
      h('div', { class: 'stats' }, h('span', { class: 'pill' }, `${open} open request${open === 1 ? '' : 's'}`), h('span', { class: 'pill' + (pend ? ' amber' : ' gray') }, `${pend} pending approval${pend === 1 ? '' : 's'}`)));
  })));
  return root;
}

function viewClientDetail(c) {
  const reqs = state.requests.filter((r) => r.client_id === c.id && r.status !== 'done');
  const aps = state.approvals.filter((a) => a.client_id === c.id && a.status === 'pending');
  const info = (label, val) => (val ? h('div', { class: 'kv' }, h('b', {}, label), h('div', {}, val)) : null);
  return h('div', {},
    h('button', { class: 'link back', onclick: () => (location.hash = '#/clients') }, '← All clients'),
    header(c.name, [c.units ? `${c.units} units` : '', c.corp_number].filter(Boolean).join(' · '), h('button', { class: 'btn', onclick: () => openClientForm(c) }, 'Edit')),
    h('div', { class: 'card', style: { borderTop: `5px solid ${c.color || '#8b5cf6'}`, marginBottom: '14px' } },
      info('Address', c.address), info('Contact', c.contact_name), info('Email', c.contact_email), info('Phone', c.contact_phone), info('Notes', c.notes)),
    h('div', { class: 'group-h' }, `Open requests (${reqs.length})`),
    reqs.length ? h('div', { class: 'stack' }, reqs.map((r) => h('article', { class: 'card hover', style: { cursor: 'pointer' }, onclick: () => (location.hash = '#/requests') },
      h('b', {}, r.title), h('div', { class: 'meta', style: { display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } }, h('span', { class: 'pill' }, STATUSES[r.status]), h('span', { class: 'pill gray' }, CATEGORIES[r.category]), r.urgency === 'urgent' ? h('span', { class: 'pill red' }, 'Urgent') : null)))) : h('p', { class: 'muted' }, 'None.'),
    h('div', { class: 'group-h' }, `Pending approvals (${aps.length})`),
    aps.length ? h('div', { class: 'stack' }, aps.map((a) => h('article', { class: 'card hover' + (a.urgent ? ' ap urgent' : ''), style: { cursor: 'pointer' }, onclick: () => { state.apFilter = c.id; location.hash = '#/approvals'; } }, h('b', {}, a.title), a.urgent ? h('span', { class: 'pill red', style: { marginLeft: '8px' } }, 'Urgent') : null))) : h('p', { class: 'muted' }, 'None.'));
}

function openClientForm(c) {
  openForm({
    title: c ? 'Edit client' : 'Add client', values: c || { color: '#8b5cf6' },
    fields: [
      { name: 'name', label: 'Name', required: true },
      { name: 'corp_number', label: 'Corporation number', half: true }, { name: 'units', label: 'Units', type: 'number', half: true },
      { name: 'address', label: 'Address' },
      { name: 'contact_name', label: 'Contact name' },
      { name: 'contact_email', label: 'Contact email', type: 'email', half: true }, { name: 'contact_phone', label: 'Contact phone', type: 'tel', half: true },
      { name: 'color', label: 'Colour', type: 'color' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: (v) => done(async () => {
      const f = { ...v }; for (const k of ['corp_number', 'address', 'contact_name', 'contact_email', 'contact_phone', 'notes']) f[k] = nullIfEmpty(f[k]);
      if (c) await updateClientRow(c.id, f); else await createClientRow(f);
      toast('Client saved.'); await refresh();
    }),
  });
}

/* ================= View: Settings ================= */
function viewSettings() {
  const name = h('input', { id: 'dn', value: state.displayName, maxlength: 60 });
  return h('div', {}, header('Settings'),
    h('div', { class: 'card', style: { maxWidth: '480px' } },
      h('div', { class: 'field' }, h('label', { for: 'dn' }, 'Display name'), name),
      h('div', { class: 'muted', style: { marginBottom: '12px', fontSize: '13px' } }, `Signed in as ${state.user?.email || ''}`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: async () => {
          const v = name.value.trim(); if (!v) return toast('Name can’t be empty.', { error: true });
          const ok = await safe(async () => check(await sb.from('workspace_members').update({ display_name: v }).eq('workspace_id', ws()).eq('user_id', state.user.id).select()));
          if (ok) { state.displayName = v; toast('Name saved.'); }
        } }, 'Save'),
        h('button', { class: 'btn danger', onclick: () => sb.auth.signOut() }, 'Sign out'))));
}

/* ================= Router ================= */
function renderView() {
  if (!state.user || !state.loaded) return;
  const { name, id } = route();
  const views = { approvals: viewApprovals, requests: viewRequests, quotes: viewQuotes, calendar: viewCalendar, clients: () => viewClients(id), settings: viewSettings };
  let el;
  try { el = views[name](); } catch (e) { console.error(e); toast('Could not display this page.', { error: true }); el = h('div', { class: 'empty' }, 'Something went wrong.'); }
  $('#view').replaceChildren(el);
}
window.addEventListener('hashchange', () => { closeModal(); renderChrome(); renderView(); window.scrollTo(0, 0); });

/* ================= Boot ================= */
// Fallback in case no auth event arrives (e.g. blocked storage).
setTimeout(() => { if (!$('#boot').hidden) startApp(); }, 4000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
