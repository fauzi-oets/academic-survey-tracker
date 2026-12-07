// Build the sanitised record sent to the database.
import { registrableDomain, isThirdParty } from './domains.js';
import { effectiveSubmissions } from './submit.js';
import { canonicalJson, sha256Hex } from './hash.js';
import { sanitizeRequest, sanitizeUrl, clip } from './sanitize.js';
import { parseSurveyResponse } from './survey-answers.js';

export const MAX_REQUESTS = 500;
export const MAX_FINDINGS = 200;
export const MAX_NOMINATIONS = 500;
export const MAX_INSTITUTIONS = 2000;
export const MAX_PAYLOAD_CHARS = 900000; // database accepts up to 1 MB

// The respondent's proof: fingerprint of the recording as exported (the submission ticks are not part of it).
export function proofCopy(rec) {
  const { submitOverride, ...rest } = rec;
  return rest;
}
export async function recordingFingerprint(rec) {
  return sha256Hex(canonicalJson(proofCopy(rec)));
}

function stripQuery(url, secrets) {
  try { const u = new URL(url); return sanitizeUrl(`${u.origin}${u.pathname}`, secrets); } catch { return ''; }
}

// personalValues are used only to find and remove matching text; they are never put in the payload.
export async function buildUploadPayload(rec, findings, personalValues = []) {
  const secrets = (personalValues || []).map((p) => p.value);
  const subIds = new Set(effectiveSubmissions(rec));
  const submissions = rec.requests.filter((r) => subIds.has(r.id));
  const thirdParties = new Set();
  for (const r of rec.requests) {
    if (isThirdParty(r.url, rec.surveyDomain)) {
      try { thirdParties.add(registrableDomain(new URL(r.url).hostname)); } catch { /* ignore */ }
    }
  }
  const payload = {
    id: rec.id,
    survey_url: clip(stripQuery(rec.surveyUrl, secrets)),
    survey_domain: clip(rec.surveyDomain),
    started_at: rec.startedAt,
    ended_at: rec.endedAt,
    request_count: rec.requests.length,
    third_party_domains: [...thirdParties].sort(),
    findings: (findings || []).slice(0, MAX_FINDINGS).map(({ type, label, domain, location }) => ({
      type, label: clip(label), domain: clip(domain), location: clip(location),
    })),
    submission_sha256: await sha256Hex(canonicalJson(submissions)),
    recording_sha256: await recordingFingerprint(rec),
    extension_version: globalThis.chrome?.runtime?.getManifest?.().version ?? 'dev',
    truncated: rec.requests.length > MAX_REQUESTS,
    requests: rec.requests.slice(0, MAX_REQUESTS).map((r) => sanitizeRequest(r, rec.surveyDomain, secrets)),
  };
  // Keep under the database's size limit by dropping requests from the end.
  while (payload.requests.length && JSON.stringify(payload).length > MAX_PAYLOAD_CHARS) {
    payload.requests = payload.requests.slice(0, Math.floor(payload.requests.length * 0.9));
    payload.truncated = true;
  }
  return payload;
}

// Network summary + the respondent's survey answers (sent only after they tick consent).
// The answers deliberately include identity; everything else stays as sanitised as buildUploadPayload makes it.
export async function buildResponsePayload(rec, findings, personalValues, consentAt, maxChars = MAX_PAYLOAD_CHARS) {
  const payload = await buildUploadPayload(rec, findings, personalValues);
  const parsed = parseSurveyResponse(rec);
  payload.response = parsed.response ? { ...parsed.response, consent_at: consentAt } : null;
  payload.nominations = parsed.nominations.slice(0, MAX_NOMINATIONS);
  payload.institutions = parsed.institutions.slice(0, MAX_INSTITUTIONS);
  const size = () => JSON.stringify(payload).length;
  while (payload.requests.length && size() > maxChars) {
    payload.requests = payload.requests.slice(0, Math.floor(payload.requests.length * 0.9));
    payload.truncated = true;
  }
  while (payload.response && payload.response.raw_answers.length && size() > maxChars) {
    payload.response.raw_answers = payload.response.raw_answers.slice(0, Math.floor(payload.response.raw_answers.length * 0.9));
    payload.truncated = true;
  }
  return payload;
}
