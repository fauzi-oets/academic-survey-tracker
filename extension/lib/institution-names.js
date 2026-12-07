// Institution ID → name pairs from the survey's institution search (list2.php on reporting.qualtrics.com).
// The reply format has not been seen yet, so this accepts the likely shapes and never throws.

const ID_KEYS = ['id', 'ID', 'Id', 'value', 'Value', 'instId', 'institution_id', 'InstitutionID', 'code'];
const NAME_KEYS = ['name', 'Name', 'label', 'Label', 'text', 'Text', 'display', 'Display', 'title'];
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const cleanName = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, (e) => ENT[e.toLowerCase()] ?? ' ').replace(/\s+/g, ' ').trim();
const isId = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0) || (typeof v === 'string' && /^\d+$/.test(v.trim()));

function fromJson(data) {
  const out = [];
  const seen = new Set();
  const add = (id, name) => {
    const k = String(id).trim(), n = cleanName(name);
    if (n && !seen.has(k)) { seen.add(k); out.push([k, n]); }
  };
  const walk = (v, depth) => {
    if (depth > 6 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
    const idKey = ID_KEYS.find((k) => isId(v[k]));
    const nameKey = NAME_KEYS.find((k) => typeof v[k] === 'string' && v[k].trim());
    if (idKey && nameKey) { add(v[idKey], v[nameKey]); return; }
    const entries = Object.entries(v);
    if (entries.length && entries.every(([k, x]) => /^\d+$/.test(k) && typeof x === 'string')) {
      for (const [k, x] of entries) add(k, x);
      return;
    }
    for (const [, x] of entries) walk(x, depth + 1);
  };
  walk(data, 0);
  return out;
}

export function parseList2Response(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  try { return fromJson(JSON.parse(text)); } catch { /* not JSON */ }
  const out = [];
  const re = /value\s*=\s*["'](\d+)["'][^>]*>([^<]+)</gi;
  let m;
  while ((m = re.exec(text))) { const n = cleanName(m[2]); if (n) out.push([m[1], n]); }
  return out;
}
