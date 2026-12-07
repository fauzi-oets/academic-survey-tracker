// Strip values before anything leaves the respondent's computer.
import { registrableDomain, isThirdParty } from './domains.js';

const MAX = 2048;
// Only these headers keep their value; every other header keeps its name only.
const KEEP_HEADER = /^(user-agent|accept|accept-encoding|accept-language|content-type|content-length|dnt|sec-ch-ua(-.*)?|sec-fetch-.*|upgrade-insecure-requests|priority)$/;
const URL_HEADERS = new Set(['referer', 'origin']);
const MAX_PART = 24;

export const clip = (s) => String(s ?? '').slice(0, MAX);

export function redact(value) {
  return `[redacted, ${String(value ?? '').length} chars]`;
}

function looksIdentifying(text, secrets) {
  let t = String(text);
  try { t = decodeURIComponent(t); } catch { /* keep raw */ }
  const low = t.toLowerCase();
  const idLike = (t.length >= 12 && /\d/.test(t) && /[a-z]/i.test(t)) || /^\d{6,}$/.test(t);
  return t.length > MAX_PART || idLike || t.includes('@') || secrets.some((x) => low.includes(x));
}

function normSecrets(secrets) {
  return (secrets || []).map((x) => String(x).trim().toLowerCase()).filter((x) => x.length >= 3);
}

// Keeps the shape of a web address (site, path words, query names) and removes anything that
// could identify the person: login part, long or email-like path parts, all query values,
// value-like query names, and any part containing one of `secrets` (the respondent's own values).
export function sanitizeUrl(url, secrets = []) {
  const sec = normSecrets(secrets);
  try {
    const u = new URL(url);
    u.username = '';
    u.password = '';
    u.hash = '';
    const path = u.pathname.split('/').map((seg) => (seg && looksIdentifying(seg, sec) ? encodeURIComponent(redact(seg)) : seg)).join('/');
    const pairs = [...u.searchParams.entries()];
    const base = `${u.protocol}//${u.host}${path}`;
    if (!pairs.length) return clip(base);
    const q = pairs.map(([k, v]) => {
      const key = looksIdentifying(k, sec) || (v === '' && k.length > 16) ? redact(k) : k;
      return v === '' && key !== k ? encodeURIComponent(key) : `${encodeURIComponent(key)}=${encodeURIComponent(redact(v))}`;
    }).join('&');
    return clip(`${base}?${q}`);
  } catch {
    return redact(url);
  }
}

function sanitizeCookie(value) {
  return String(value).split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
    const i = p.indexOf('=');
    return i < 0 ? redact(p) : `${p.slice(0, i)}=${redact(p.slice(i + 1))}`;
  }).join('; ');
}

function valueType(v) {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()))) return 'number';
  if (typeof v === 'object') return 'json';
  return 'string';
}

function lengthOf(v) {
  if (v === null || v === undefined) return 0;
  return typeof v === 'object' ? JSON.stringify(v).length : String(v).length;
}

export function summariseBody(body) {
  if (!body) return { kind: 'none' };
  if (body.formData) {
    return { kind: 'form', fields: Object.entries(body.formData).map(([name, vals]) => {
      const v = vals.length === 1 ? vals[0] : vals.join(',');
      return { name: clip(name), type: valueType(v), length: lengthOf(v) };
    }) };
  }
  if (typeof body.raw === 'string') {
    try {
      const j = JSON.parse(body.raw);
      if (j && typeof j === 'object' && !Array.isArray(j)) {
        return { kind: 'raw', fields: Object.entries(j).slice(0, 200).map(([name, v]) => ({ name: clip(name), type: valueType(v), length: lengthOf(v) })) };
      }
    } catch { /* not JSON */ }
    return { kind: 'raw', length: body.raw.length };
  }
  return { kind: 'none' };
}

export function sanitizeRequest(req, surveyDomain, secrets = []) {
  const headers = {};
  for (const h of req.requestHeaders || []) {
    const name = h.name.toLowerCase();
    let v = h.value ?? '';
    if (name === 'cookie') v = sanitizeCookie(v);
    else if (URL_HEADERS.has(name)) v = sanitizeUrl(v, secrets);
    else if (!KEEP_HEADER.test(name)) v = redact(v);
    headers[clip(name)] = clip(v);
  }
  let host = '';
  try { host = new URL(req.url).hostname; } catch { /* ignore */ }
  return {
    ts: req.ts,
    method: clip(req.method),
    url: sanitizeUrl(req.url, secrets),
    domain: clip(registrableDomain(host)),
    is_third_party: isThirdParty(req.url, surveyDomain),
    type: clip(req.type),
    status: req.statusCode ?? null,
    headers,
    body_summary: summariseBody(req.body),
  };
}
