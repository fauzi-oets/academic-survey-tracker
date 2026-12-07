// Minimal respondent flow: Record → Stop → consent → Send → receipt.
import { listRecordings, getPersonalValues, getSent, setSent } from './lib/store.js';
import { findPersonalInfo } from './lib/findings.js';
import { parseSurveyResponse } from './lib/survey-answers.js';
import { sendSummary, CONSENT_TEXT } from './lib/send-summary.js';
import { buildResponsePayload, proofCopy, recordingFingerprint } from './lib/payload.js';
import { canonicalJson } from './lib/hash.js';
import { uploadRecording } from './lib/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
$('consent-text').textContent = CONSENT_TEXT;

let latest = null;      // most recent finished recording
let shownId = null;     // recording whose summary is on screen
let busy = false;

function setStatus(text, cls = '') { $('status').textContent = text; $('status').className = cls; }
function show(ids) { for (const id of ['record', 'record-hint', 'stop', 'ready', 'done', 'details']) $(id).hidden = !ids.includes(id); }

async function refresh() {
  if (busy) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const s = await send({ cmd: 'status' });
  if (s.active) {
    const here = s.active.tabId === tab?.id;
    setStatus(`Recording${here ? '' : ' another tab'}… ${s.requestCount} requests`, 'rec');
    show(['stop']);
    shownId = null;
    return;
  }
  latest = (await listRecordings())[0] || null;
  const canRecord = /^https?:/.test(tab?.url || '');
  $('record').textContent = latest ? '● Record a new survey' : '● Record this survey';
  if (!latest) {
    setStatus(canRecord ? 'Not recording' : 'Open the survey page, then click the icon again.');
    show(canRecord ? ['record', 'record-hint'] : []);
    return;
  }
  const receipt = await getSent(latest.id);
  if (receipt) {
    setStatus('Sent ✓ Thank you.', 'ok');
    $('fp').textContent = String(receipt.fingerprint || '').slice(0, 12);
    show(canRecord ? ['done', 'details', 'record'] : ['done', 'details']);
    return;
  }
  if (shownId !== latest.id) {
    shownId = latest.id;
    const summary = sendSummary(parseSurveyResponse(latest));
    $('summary').replaceChildren(...summary.lines.map((l) => Object.assign(document.createElement('li'), { textContent: l })));
    $('consent').checked = false;
    $('send').disabled = true;
    $('send-msg').textContent = '';
  }
  setStatus('Recording stopped. Ready to send.');
  show(canRecord ? ['ready', 'details', 'record'] : ['ready', 'details']);
}

$('record').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await send({ cmd: 'start', tabId: tab.id });
  refresh();
};
$('stop').onclick = async () => { await send({ cmd: 'stop' }); refresh(); };
$('consent').onchange = () => { $('send').disabled = !$('consent').checked; };

$('send').onclick = async () => {
  if (!latest || !$('consent').checked) return;
  busy = true;
  $('send').disabled = true;
  $('send-msg').textContent = 'Sending…';
  try {
    const pvs = await getPersonalValues();
    const payload = await buildResponsePayload(latest, findPersonalInfo(latest.requests, pvs), pvs, new Date().toISOString());
    const r = await uploadRecording(payload, { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY }, fetch, 'submit_response');
    if (r.ok || r.reason === 'duplicate') {
      await setSent(latest.id, { at: new Date().toISOString(), fingerprint: payload.recording_sha256 });
      $('send-msg').textContent = '';
    } else {
      $('send-msg').textContent = r.message;
      $('send').disabled = false;
    }
  } catch (e) {
    $('send-msg').textContent = e.message || String(e);
    $('send').disabled = false;
  } finally {
    busy = false;
    refresh();
  }
};

$('proof').onclick = async () => {
  if (!latest) return;
  const text = canonicalJson(proofCopy(latest));
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([text], { type: 'application/json' })),
    download: `survey-recording-${latest.id}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  $('fp').textContent = (await recordingFingerprint(latest)).slice(0, 12);
};
$('details').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL(`report.html${latest ? `?id=${latest.id}` : ''}`) });

refresh();
setInterval(refresh, 1000);
