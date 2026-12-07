// Find personal information in recorded requests.
import { registrableDomain } from './domains.js';

const TRACKING_KEYS = new Set(['_ga', '_gid', 'cid', 'uid', 'user_id', 'fbp', '_fbp', 'fbclid', 'gclid', 'msclkid',
  'utm_source', 'utm_medium', 'utm_campaign', 'sid', 'client_id']);
const DEVICE_HEADER = /^(user-agent|sec-ch-ua.*|accept-language|referer)$/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?<![\w])\+?\d[\d\s-]{6,}\d(?![\w])/g;
const B64_TOKEN = /[A-Za-z0-9+/=_-]{16,}/g;

function safeDecode(s) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}

function base64Text(token) {
  try {
    const b = token.replace(/-/g, '+').replace(/_/g, '/');
    const txt = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
    return /^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]+$/.test(txt) ? txt : null;
  } catch { return null; }
}

function withBase64Variants(location, text) {
  const out = [{ location, text }];
  for (const tok of text.match(B64_TOKEN) || []) {
    const t = base64Text(tok);
    if (t) out.push({ location, text: t });
  }
  return out;
}

function queryPairs(url) {
  try { return [...new URL(url).searchParams.entries()]; } catch { return []; }
}

export function requestTexts(req) {
  const texts = [];
  texts.push(...withBase64Variants('url', safeDecode(req.url || '')));
  for (const [k, v] of queryPairs(req.url)) {
    texts.push(...withBase64Variants('url', v));
    if (!v) texts.push(...withBase64Variants('url', k).slice(1)); // value-less key, e.g. ?eyJ...
  }
  for (const h of req.requestHeaders || []) {
    texts.push({ location: `header:${h.name.toLowerCase()}`, text: String(h.value ?? '') });
  }
  const body = req.body || {};
  if (body.formData) {
    for (const [k, vals] of Object.entries(body.formData)) {
      for (const v of vals) texts.push({ location: 'body', text: `${k}=${v}` }, ...withBase64Variants('body', String(v)).slice(1));
    }
  }
  if (body.raw) {
    texts.push(...withBase64Variants('body', body.raw), { location: 'body', text: safeDecode(body.raw) });
    // url-encoded bodies: look at each value on its own too
    for (const part of body.raw.split('&')) {
      const i = part.indexOf('=');
      if (i > 0) texts.push(...withBase64Variants('body', safeDecode(part.slice(i + 1))).slice(1));
    }
  }
  return texts;
}

function ownMatcher(pv) {
  const value = String(pv.value || '').trim();
  const digits = value.replace(/\D/g, '');
  if (!/[A-Za-z]/.test(value)) {
    if (digits.length < 7) return null;
    // Compare whole numbers only. Allow a local form with trunk 0 (012…) vs international (6012…).
    return (text) => (text.match(/\+?\d[\d\s().-]*\d/g) || []).some((run) => {
      const d = run.replace(/\D/g, '');
      if (d === digits) return true;
      if (d.length >= 8 && d.startsWith('0') && digits.endsWith(d.slice(1)) && digits.length > d.length - 1) return true;
      if (digits.length >= 8 && digits.startsWith('0') && d.endsWith(digits.slice(1)) && d.length > digits.length - 1) return true;
      return false;
    });
  }
  if (value.length < 3) return null;
  const needle = value.toLowerCase().replace(/\s+/g, ' ');
  return (text) => text.toLowerCase().replace(/\s+/g, ' ').includes(needle);
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

export function findPersonalInfo(requests, personalValues) {
  const matchers = (personalValues || []).map((pv) => ({ label: pv.label, fn: ownMatcher(pv) })).filter((m) => m.fn);
  const seen = new Set();
  const findings = [];
  const add = (f) => {
    const key = `${f.type}|${f.label}|${f.domain}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };

  for (const req of requests || []) {
    const domain = registrableDomain(hostOf(req.url));
    const base = { domain, requestId: req.id };
    const texts = requestTexts(req);

    for (const { location, text } of texts) {
      for (const m of matchers) {
        if (m.fn(text)) add({ ...base, type: 'own-value', label: m.label, location, sample: text.slice(0, 200) });
      }
      if (location === 'url' || location === 'body') {
        for (const e of text.match(EMAIL_RE) || []) add({ ...base, type: 'email', label: 'email address', location, sample: e });
        for (const p of text.match(PHONE_RE) || []) {
          if (/[+\s-]/.test(p)) add({ ...base, type: 'phone', label: 'phone number', location, sample: p });
        }
      }
    }

    for (const h of req.requestHeaders || []) {
      const name = h.name.toLowerCase();
      if (name === 'cookie') {
        for (const part of String(h.value).split(';')) {
          const n = part.split('=')[0].trim();
          if (n) add({ ...base, type: 'cookie', label: n, location: 'header:cookie', sample: part.trim() });
        }
      } else if (DEVICE_HEADER.test(name)) {
        add({ ...base, type: 'device', label: name, location: `header:${name}`, sample: String(h.value) });
      }
    }

    const keys = [...queryPairs(req.url).map(([k, v]) => [k, v, 'url']),
      ...Object.entries(req.body?.formData || {}).map(([k, v]) => [k, v.join(','), 'body'])];
    for (const [k, v, location] of keys) {
      if (TRACKING_KEYS.has(k.toLowerCase()) || k.toLowerCase().startsWith('utm_')) {
        add({ ...base, type: 'tracking-id', label: k, location, sample: `${k}=${v}` });
      }
    }
  }
  return findings;
}
