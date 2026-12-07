// What the respondent sees before sending: a few plain lines and the consent wording.

export const CONSENT_TEXT = 'I agree to send my survey answers, including my name, email and ORCID.';

// Where the survey placed the respondent from their IP address (Qualtrics geoIPLocation).
export function ipLocationLine(hidden) {
  const g = hidden?.geo;
  const ip = hidden?.ip || (g && typeof g === 'object' ? g.IPAddress : null);
  let place = null;
  if (g && typeof g === 'object') {
    const parts = [g.City, g.RegionName, g.CountryName || g.CountryCode].map((v) => (v == null ? '' : String(v).trim()));
    place = parts.filter((v, i) => v && v !== '0' && parts.indexOf(v) === i).join(', ') || null;
  } else if (typeof g === 'string' && g.trim()) {
    place = g.trim();
  }
  if (!place && !ip) return 'IP location (as the survey saw it): not found';
  return `IP location (as the survey saw it): ${place || 'unknown place'}${ip ? ` (IP ${ip})` : ''}`;
}

export function sendSummary(parsed) {
  const r = parsed?.response;
  if (!r) return { isSurvey: false, lines: ['No survey answers found — only the network summary will be sent.'] };
  const lines = [];
  const name = [r.given_name, r.family_name].filter(Boolean).join(' ');
  lines.push(`Name: ${name || 'not found'}`);
  lines.push(`Email: ${r.email || 'not found'}`);
  lines.push(`Institution: ${r.institution_name || (r.institution_id ? `ID ${r.institution_id}` : 'not found')}`);
  lines.push(ipLocationLine(r.hidden_data));
  const groups = new Set(parsed.nominations.map((n) => n.subject ?? n.section));
  lines.push(`Nominations: ${parsed.nominations.length} in ${groups.size} subject${groups.size === 1 ? '' : 's'}`);
  lines.push(`Survey finished: ${r.completed ? 'yes' : 'no'}`);
  return { isSurvey: true, lines };
}
