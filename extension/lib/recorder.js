// Pure recording logic: turn chrome.webRequest events into a Recording.
import { registrableDomain } from './domains.js';

export const MAX_RAW = 1000000;
export const MAX_NAMES = 5000;
export const MAX_NAME_LEN = 300;

export function newRecording({ id, tabId, url, now }) {
  let host = '';
  try { host = new URL(url).hostname; } catch { /* ignore */ }
  return { id, tabId, surveyUrl: url, surveyDomain: registrableDomain(host), startedAt: now, endedAt: null, requests: [] };
}

export function shouldRecord(details, active) {
  return !!active && details.tabId === active.tabId;
}

function decodeRaw(raw) {
  const dec = new TextDecoder();
  let s = '';
  for (const part of raw || []) {
    if (part.bytes) s += dec.decode(part.bytes, { stream: true });
    else if (part.file) s += `[file: ${part.file}]`;
    if (s.length >= MAX_RAW) break;
  }
  s += dec.decode();
  return s.slice(0, MAX_RAW);
}

function bodyOf(rb) {
  if (!rb) return null;
  if (rb.formData) return { formData: structuredClone(rb.formData) };
  if (rb.raw) return { raw: decodeRaw(rb.raw) };
  return null;
}

// Latest entry for a Chrome requestId (redirects reuse the id).
function latestIndex(requests, rid) {
  for (let i = requests.length - 1; i >= 0; i--) if (requests[i].rid === rid) return i;
  return -1;
}

export function mergeEvent(rec, kind, d) {
  const requests = rec.requests.slice();
  const rid = String(d.requestId);
  let i = latestIndex(requests, rid);

  if (kind === 'before') {
    if (i >= 0 && requests[i].url === d.url && requests[i].method === d.method) return rec;
    const n = requests.filter((r) => r.rid === rid).length;
    requests.push({
      id: n ? `${rid}~${n}` : rid, rid,
      ts: new Date(d.timeStamp).toISOString(), method: d.method, url: d.url, type: d.type,
      requestHeaders: [], body: bodyOf(d.requestBody), statusCode: null, error: null,
    });
    if (!rec.surveyDomain && d.type === 'main_frame') {
      const fixed = newRecording({ id: rec.id, tabId: rec.tabId, url: d.url, now: rec.startedAt });
      return { ...rec, surveyUrl: fixed.surveyUrl, surveyDomain: fixed.surveyDomain, requests };
    }
    return { ...rec, requests };
  }

  if (i < 0) {
    requests.push({ id: rid, rid, ts: new Date(d.timeStamp ?? Date.now()).toISOString(), method: d.method ?? '', url: d.url ?? '',
      type: d.type ?? '', requestHeaders: [], body: null, statusCode: null, error: null });
    i = requests.length - 1;
  }
  const r = { ...requests[i] };
  if (kind === 'headers') r.requestHeaders = (d.requestHeaders || []).map((h) => ({ name: h.name, value: h.value ?? '' }));
  if (kind === 'completed' || kind === 'redirect') r.statusCode = d.statusCode ?? null;
  if (kind === 'error') r.error = d.error ?? 'error';
  requests[i] = r;
  return { ...rec, requests };
}

// Institution names seen in the survey's search box (id → name), kept on the recording.
export function mergeNames(rec, pairs) {
  const names = { ...(rec.institutionNames || {}) };
  for (const [id, name] of pairs || []) {
    const k = String(id);
    if (!(k in names) && Object.keys(names).length >= MAX_NAMES) continue;
    names[k] = String(name).slice(0, MAX_NAME_LEN);
  }
  return { ...rec, institutionNames: names };
}
