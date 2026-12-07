// What the respondent sees before sending: a few plain lines and the consent wording.

export const CONSENT_TEXT = 'I agree to send my survey answers, including my name, email and ORCID.';

export function sendSummary(parsed) {
  const r = parsed?.response;
  if (!r) return { isSurvey: false, lines: ['No survey answers found — only the network summary will be sent.'] };
  const lines = [];
  const name = [r.given_name, r.family_name].filter(Boolean).join(' ');
  lines.push(`Name: ${name || 'not found'}`);
  lines.push(`Email: ${r.email || 'not found'}`);
  lines.push(`Institution: ${r.institution_name || (r.institution_id ? `ID ${r.institution_id}` : 'not found')}`);
  const groups = new Set(parsed.nominations.map((n) => n.subject ?? n.section));
  lines.push(`Nominations: ${parsed.nominations.length} in ${groups.size} subject${groups.size === 1 ? '' : 's'}`);
  lines.push(`Survey finished: ${r.completed ? 'yes' : 'no'}`);
  return { isSurvey: true, lines };
}
