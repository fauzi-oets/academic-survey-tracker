// Which requests were the actual survey submission.
import { isThirdParty } from './domains.js';

const SUBMIT_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const SUBMIT_TYPES = new Set(['main_frame', 'sub_frame', 'xmlhttprequest', 'other']);

function hasBody(b) {
  return !!b && ((b.formData && Object.keys(b.formData).length > 0) || (typeof b.raw === 'string' && b.raw.length > 0));
}

export function detectSubmissions(rec) {
  return rec.requests
    .filter((r) => SUBMIT_METHODS.has(r.method) && hasBody(r.body) && SUBMIT_TYPES.has(r.type)
      && !isThirdParty(r.url, rec.surveyDomain))
    .map((r) => r.id);
}

export function effectiveSubmissions(rec) {
  return Array.isArray(rec.submitOverride) ? rec.submitOverride : detectSubmissions(rec);
}
