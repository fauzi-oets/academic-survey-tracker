// Report page: everything shown here is built from local storage. Recorded content is
// untrusted (it came from websites), so it is only ever inserted as text.
import { listRecordings, deleteRecording, getPersonalValues, setPersonalValues, getActive, getOverride, setOverride, setSent } from './lib/store.js';
import { findPersonalInfo } from './lib/findings.js';
import { effectiveSubmissions } from './lib/submit.js';
import { registrableDomain, isThirdParty, trackerName } from './lib/domains.js';
import { canonicalJson, sha256Hex } from './lib/hash.js';
import { buildResponsePayload, proofCopy, recordingFingerprint } from './lib/payload.js';
import { parseSurveyResponse } from './lib/survey-answers.js';
import { sendSummary, CONSENT_TEXT } from './lib/send-summary.js';
import { uploadRecording } from './lib/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v; else if (k in n) n[k] = v; else n.setAttribute(k, v);
  }
  for (const c of children.flat()) n.append(c instanceof Node ? c : document.createTextNode(String(c ?? '')));
  return n;
}
const fmt = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const TYPE_NAMES = { 'own-value': 'Your detail', email: 'Email address', phone: 'Phone number', cookie: 'Cookie', 'tracking-id': 'Tracking ID', device: 'Device / browser info' };
const TYPE_ORDER = ['own-value', 'email', 'phone', 'tracking-id', 'cookie', 'device'];

let recordings = [];
let current = null;
let isRecording = false;

async function load() {
  recordings = await listRecordings();
  const wanted = new URLSearchParams(location.search).get('id') || $('picker').value;
  current = recordings.find((r) => r.id === wanted) || recordings[0] || null;
  if (current) {
    const ovr = await getOverride(current.id);
    if (ovr) current = { ...current, submitOverride: ovr };
  }
  await render();
}

async function render() {
  const has = !!current;
  $('empty').hidden = has;
  for (const id of ['summary', 's-personal', 's-who', 's-proof', 's-all', 's-send']) $(id).hidden = !has;
  if (!has) return;

  $('picker').replaceChildren(...recordings.map((r) => el('option', { value: r.id, selected: r.id === current.id },
    `${fmt(r.startedAt)} — ${r.surveyDomain || hostOf(r.surveyUrl) || 'unknown'} (${r.requests.length})`)));

  const active = await getActive();
  isRecording = !!(active && active.recordingId === current.id);
  $('still-recording').hidden = !isRecording;
  $('f-url').textContent = current.surveyUrl;
  $('f-domain').textContent = current.surveyDomain || '—';
  $('f-start').textContent = fmt(current.startedAt);
  $('f-end').textContent = fmt(current.endedAt);
  $('f-count').textContent = String(current.requests.length);
  $('f-sha').textContent = await recordingFingerprint(current);

  renderPersonal(await getPersonalValues());
  renderWho();
  await renderProof();
  renderAll();
  $('send-box').hidden = true;
  $('send-result').textContent = '';
}

function partyPill(domain) {
  return domain === current.surveyDomain ? el('span', { class: 'pill first' }, 'survey') : el('span', { class: 'pill third' }, 'third party');
}

function renderPersonal(pvs) {
  const fs = findPersonalInfo(current.requests, pvs)
    .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.domain.localeCompare(b.domain));
  $('t-personal').replaceChildren(...(fs.length ? fs.map((f) => el('tr', { class: f.type === 'own-value' ? 'own' : '' },
    el('td', {}, TYPE_NAMES[f.type] || f.type, f.type === 'own-value' ? [' ', el('span', { class: 'pill own' }, 'yours')] : []),
    el('td', {}, f.label),
    el('td', {}, f.domain, ' ', partyPill(f.domain)),
    el('td', {}, f.location),
    el('td', { class: 'sample' }, f.sample.length > 160 ? f.sample.slice(0, 160) + '…' : f.sample),
  )) : [el('tr', {}, el('td', { colSpan: 5, class: 'muted' }, 'Nothing found. Add your details in Settings below to search for them.'))]));
}

function renderWho() {
  const counts = new Map();
  for (const r of current.requests) {
    const d = registrableDomain(hostOf(r.url)) || '(other)';
    const e = counts.get(d) || { n: 0, host: hostOf(r.url) };
    e.n++; counts.set(d, e);
  }
  const rows = [...counts.entries()].sort((a, b) => (a[0] === current.surveyDomain ? -1 : b[0] === current.surveyDomain ? 1 : b[1].n - a[1].n));
  $('t-who').replaceChildren(...rows.map(([d, e]) => el('tr', {},
    el('td', {}, d), el('td', {}, partyPill(d)), el('td', {}, trackerName(e.host) || ''), el('td', {}, String(e.n)))));
}

function prettyBody(b) {
  if (!b) return '(no body)';
  if (b.formData) return Object.entries(b.formData).map(([k, v]) => `${k} = ${v.join(', ')}`).join('\n');
  try { return JSON.stringify(JSON.parse(b.raw), null, 2); } catch { return b.raw; }
}

async function renderProof() {
  const ids = new Set(effectiveSubmissions(current));
  const subs = current.requests.filter((r) => ids.has(r.id));
  $('sub-sha').textContent = await sha256Hex(canonicalJson(subs));
  $('proof').replaceChildren(...(subs.length ? subs.map((r) => el('div', { class: 'proof-item' },
    el('div', {}, el('b', {}, r.method), ' ', r.url),
    el('div', { class: 'muted' }, `${fmt(r.ts)} · status ${r.statusCode ?? r.error ?? 'unknown'}`),
    el('pre', {}, prettyBody(r.body)),
  )) : [el('p', { class: 'muted' }, 'No submission found. Tick the right request in "All requests" below.')]));
}

function renderAll() {
  const ids = new Set(effectiveSubmissions(current));
  $('t-all').replaceChildren(...current.requests.map((r) => {
    const box = el('input', { type: 'checkbox', checked: ids.has(r.id) });
    box.addEventListener('change', async () => {
      const set = new Set(effectiveSubmissions(current));
      if (box.checked) set.add(r.id); else set.delete(r.id);
      const ids = current.requests.map((x) => x.id).filter((id) => set.has(id));
      current = { ...current, submitOverride: ids };
      await setOverride(current.id, ids);
      await render();
    });
    const d = registrableDomain(hostOf(r.url));
    return el('tr', {},
      el('td', {}, new Date(r.ts).toLocaleTimeString()), el('td', {}, r.method),
      el('td', { title: r.url }, d, isThirdParty(r.url, current.surveyDomain) ? [' ', el('span', { class: 'pill third' }, '3rd')] : []),
      el('td', {}, r.type), el('td', {}, String(r.statusCode ?? r.error ?? '')), el('td', {}, box));
  }));
}

// ---- actions
$('refresh').onclick = load;
$('picker').onchange = load;
$('print').onclick = () => { document.querySelector('#s-all details').open = true; window.print(); };
$('export').onclick = async () => {
  const text = canonicalJson(proofCopy(current));
  const sha = await sha256Hex(text);
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: `survey-recording-${current.id}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
  $('f-sha').textContent = sha;
};
let deleteArmed = false;
$('delete').onclick = async () => {
  if (!deleteArmed) { deleteArmed = true; $('delete').textContent = 'Click again to delete'; setTimeout(() => { deleteArmed = false; $('delete').textContent = 'Delete'; }, 4000); return; }
  deleteArmed = false; $('delete').textContent = 'Delete';
  if (isRecording) await chrome.runtime.sendMessage({ cmd: 'stop' });
  await deleteRecording(current.id);
  $('picker').value = '';
  await load();
};

let pending = null;
$('send-preview').onclick = async () => {
  if (isRecording) {
    $('send-result').className = 'err';
    $('send-result').textContent = 'Stop recording first (extension icon → Stop recording), then refresh this page.';
    return;
  }
  const pvs = await getPersonalValues();
  pending = await buildResponsePayload(current, findPersonalInfo(current.requests, pvs), pvs, new Date().toISOString());
  $('send-summary').replaceChildren(...sendSummary(parseSurveyResponse(current)).lines.map((l) => el('li', {}, l)));
  $('send-consent').checked = false;
  $('send-confirm').disabled = true;
  $('preview').textContent = JSON.stringify(pending, null, 2);
  $('send-box').hidden = false;
  $('send-result').textContent = '';
};
$('send-consent-text').textContent = CONSENT_TEXT;
$('send-consent').onchange = () => { $('send-confirm').disabled = !$('send-consent').checked; };
$('send-confirm').onclick = async () => {
  if (!pending || !$('send-consent').checked) return;
  if (pending.response) pending.response.consent_at = new Date().toISOString();
  $('send-confirm').disabled = true;
  $('send-result').className = '';
  $('send-result').textContent = 'Sending…';
  const r = await uploadRecording(pending, { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY }, fetch, 'submit_response');
  $('send-confirm').disabled = !$('send-consent').checked;
  if (r.ok || r.reason === 'duplicate') await setSent(current.id, { at: new Date().toISOString(), fingerprint: pending.recording_sha256 });
  $('send-result').className = r.ok ? 'ok' : 'err';
  $('send-result').textContent = r.ok ? 'Sent ✓ Thank you.' : r.message;
  if (r.ok || r.reason === 'duplicate') $('send-box').hidden = true;
};

// ---- settings
function pvRow(pv = { label: '', value: '' }) {
  const del = el('button', { type: 'button', title: 'Remove' }, '✕');
  const row = el('div', { class: 'pv-row' },
    el('input', { placeholder: 'Label, e.g. Email', value: pv.label }),
    el('input', { placeholder: 'Value, e.g. you@university.edu', value: pv.value }), del);
  del.onclick = () => row.remove();
  return row;
}
async function loadSettings() {
  const pvs = await getPersonalValues();
  $('pv-list').replaceChildren(...(pvs.length ? pvs : [{ label: 'Name', value: '' }, { label: 'Email', value: '' }, { label: 'Phone', value: '' }]).map(pvRow));
}
$('pv-add').onclick = () => $('pv-list').append(pvRow());
$('pv-save').onclick = async () => {
  const pvs = [...$('pv-list').querySelectorAll('.pv-row')].map((r) => {
    const [l, v] = r.querySelectorAll('input');
    return { label: l.value.trim(), value: v.value.trim() };
  }).filter((p) => p.label && p.value);
  await setPersonalValues(pvs);
  $('pv-msg').textContent = 'Saved.';
  setTimeout(() => ($('pv-msg').textContent = ''), 2000);
  if (current) renderPersonal(pvs);
};

loadSettings();
load();
