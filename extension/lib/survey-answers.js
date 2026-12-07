// Reads a respondent's Global Academic Survey answers from the recorded Qualtrics
// page-submit messages (POST …/jfe*/form/SV_…/next, JSON body). Pure: no chrome APIs.
// Questions are recognised by their text and type, never by QID number (QIDs change per subject/year).

const NEXT_URL = /\/jfe\d*\/form\/SV_[^/?]+\/next/;
const MAX_RAW_ANSWERS = 300;

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&rsquo;': '’' };
export function stripHtml(s) {
  return String(s ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function surveyPages(rec) {
  const pages = [];
  let unreadable = 0;
  for (const r of rec?.requests || []) {
    if (!NEXT_URL.test(r.url || '') || typeof r.body?.raw !== 'string') continue;
    try {
      const j = JSON.parse(r.body.raw);
      if (j && typeof j === 'object' && j.Questions && typeof j.Questions === 'object') pages.push({ ts: r.ts, data: j });
      else unreadable++;
    } catch { unreadable++; }
  }
  return { pages, unreadable };
}

const has = (v) => v !== undefined && v !== null && v !== '' && v !== false;
const answered = (c) => has(c?.Selected) || has(c?.Text) || has(c?.Value);
const choicesOf = (q) => Object.entries(q.Choices || {}).map(([id, c]) => ({ id, ...c }));
const selectedLabels = (q) => choicesOf(q).filter((c) => has(c.Selected)).map((c) => stripHtml(c.Display));
const titleOf = (q) => stripHtml(q.QuestionText);

// Every question seen, in page order; a later page's copy of the same question wins.
function mergedQuestions(pages) {
  const byId = new Map();
  pages.forEach((p, pageIndex) => {
    for (const [qid, q] of Object.entries(p.data.Questions)) {
      if (q && typeof q === 'object') byId.set(qid, { qid, pageIndex, q });
    }
  });
  return [...byId.values()];
}

const IDENTITY = [
  ['given_name', /^Given Name/i], ['family_name', /^Family Name/i], ['email', /^Email Address/i],
  ['department', /^Department/i], ['job_title', /^Job Title/i], ['orcid', /^ORCID/i],
];

function emptyResponse() {
  return {
    survey_id: null, year: null, completed: false, submitted_at: null,
    given_name: null, family_name: null, email: null, department: null, job_title: null, orcid: null,
    gender: null, job_classification: null, country: null, state: null, province: null,
    institution_id: null, institution_name: null, years_in_academia: null,
    regions: [], broad_subjects: [], specific_subjects: [], subfields: [],
    answers: {}, hidden_data: {}, raw_answers: [],
  };
}

function firstSelected(q) { return selectedLabels(q)[0] ?? null; }
function firstText(q) {
  const c = choicesOf(q).find((x) => has(x.Text) || has(x.Value));
  return c ? String(has(c.Text) ? c.Text : c.Value).trim() : null;
}

function readProfile(questions, out) {
  for (const { q } of questions) {
    const t = titleOf(q);
    if (q.Type === 'TE') {
      for (const c of choicesOf(q)) {
        if (!has(c.Text)) continue;
        const label = stripHtml(c.Display);
        const hit = IDENTITY.find(([, re]) => re.test(label));
        if (hit) out[hit[0]] = String(c.Text).trim();
      }
    }
    if (/^Gender\b/i.test(t)) out.gender = firstSelected(q);
    else if (/^Job Classification/i.test(t)) out.job_classification = firstSelected(q);
    else if (/^Country\/Territory/i.test(t)) out.country = firstSelected(q);
    else if (/^State\/Territory/i.test(t)) out.state = firstSelected(q);
    else if (/^Province/i.test(t)) out.province = firstSelected(q);
    else if (/Your Institution/i.test(t)) out.institution_id = firstText(q);
    else if (/^Number of years in academia/i.test(t)) out.years_in_academia = firstText(q);
    else if (/^Regional Knowledge/i.test(t)) out.regions = selectedLabels(q).map((s) => s.replace(/^>\s*/, ''));
    else if (/^Broad Subject Categories/i.test(t)) out.broad_subjects = selectedLabels(q).map((s) => s.split(/\s+Suggested Disciplines/i)[0].trim());
    else if (/^Specific Subjects/i.test(t)) out.specific_subjects = selectedLabels(q);
    else if (/fields you are specialized in/i.test(t)) out.subfields.push(...selectedLabels(q));
  }
}

function rawAnswers(questions) {
  const list = [];
  for (const { qid, q } of questions) {
    if (q.Type === 'Timing' || q.Type === 'Meta' || q.Type === 'DB') continue;
    const answers = choicesOf(q).filter(answered).map((c) => ({
      choice: c.id, label: stripHtml(c.Display).slice(0, 200),
      selected: c.Selected ?? null, text: has(c.Text) ? String(c.Text).slice(0, 2048) : null, value: has(c.Value) ? c.Value : null,
    }));
    if (!answers.length) continue;
    list.push({ qid, type: q.Type ?? null, selector: q.Selector ?? null, title: titleOf(q).slice(0, 200), answers });
    if (list.length >= MAX_RAW_ANSWERS) break;
  }
  return list;
}

// ---- nominations

const ID_LIST = /^\s*\d+(\s*,\s*\d+)*\s*,?\s*$/;
const SCOPES = [['domestic', /^Domestic/i], ['international', /^International/i], ['leading', /^Leading/i],
  ['commended', /Commended/i], ['involved', /Involved/i]];

function headingText(q) {
  const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(String(q.QuestionText ?? ''));
  return stripHtml(h2 ? h2[1] : q.QuestionText);
}

// For each question, the nearest display-only heading (DB) before it on the same page.
function headingsByQuestion(pages) {
  const map = new Map();
  for (const p of pages) {
    let heading = null;
    for (const [qid, q] of Object.entries(p.data.Questions)) {
      if (q?.Type === 'DB') { const h = headingText(q); if (h) heading = h; continue; }
      map.set(qid, heading);
    }
  }
  return map;
}

function sectionAndSubject(heading, q) {
  if (heading) {
    const i = heading.indexOf(' in ');
    if (i > 0) return [heading.slice(0, i).trim(), heading.slice(i + 4).trim()];
    return [heading, null];
  }
  const m = /Please (identify|nominate|list)[^:.]*/i.exec(titleOf(q));
  return [m ? m[0].trim() : titleOf(q).slice(0, 200), null];
}

function readNominations(questions, headings, names) {
  const out = [];
  for (const { qid, q } of questions) {
    if (q.Type !== 'TE' || /Your Institution/i.test(titleOf(q))) continue;
    for (const c of choicesOf(q)) {
      if (typeof c.Text !== 'string' || !c.Text.trim() || !ID_LIST.test(c.Text)) continue;
      const [section, subject] = sectionAndSubject(headings.get(qid), q);
      const label = stripHtml(c.Display);
      const scope = (SCOPES.find(([, re]) => re.test(label)) || ['other'])[0];
      c.Text.split(',').map((s) => s.trim()).filter(Boolean).forEach((id, i) => {
        out.push({ section, subject, scope, position: i + 1, institution_id: id, institution_name: names[id] ?? null });
      });
    }
  }
  return out;
}

// ---- other answers and the survey platform's own data

function readAnswers(questions, lastPage) {
  const answers = { social_engagement: [], familiarity: [], recommend: [], final_options: [] };
  for (const { q } of questions) {
    const t = titleOf(q);
    if (q.Type === 'Matrix') {
      for (const c of choicesOf(q)) if (has(c.Selected)) answers.social_engagement.push({ statement: stripHtml(c.Display), value: String(c.Selected) });
    } else if (q.Type === 'Slider') {
      const rows = choicesOf(q).filter((c) => c.Displayed !== false && has(c.Value));
      if (/^How familiar/i.test(t)) answers.familiarity.push(...rows.map((c) => ({ institution: stripHtml(c.Display), value: c.Value })));
      else if (/^Thinking about/i.test(t)) answers.recommend.push(...rows.map((c) => ({ reason: stripHtml(c.Display), value: c.Value })));
    }
  }
  const lastMc = Object.values(lastPage.Questions).filter((q) => q?.Type === 'MC').pop();
  if (lastMc) answers.final_options = selectedLabels(lastMc);
  return answers;
}

const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
function readHidden(last) {
  const sm = last.SM || {}, ed = last.ED || {};
  const hidden = {
    geo: sm.geoIPLocation ?? null, ip: sm.IP ?? null,
    browser: [sm.BrowserName, sm.BrowserVersion].filter(Boolean).join(' ') || null,
    os: sm.OS ?? null, resolution: sm.Resolution ?? null, fingerprint: sm.Fingerprint ?? null,
    is_incognito: sm.IsIncognito ?? null, start_date: sm.StartDate ?? null, link_type: sm.LinkType ?? null,
    hub_id: ed.hub_id ?? null, knowledge: ed.knowledge ?? null, countryselected: ed.countryselected ?? null,
    total_duration_ms: num(ed.Q_TotalDuration), recaptcha_score: num(ed.Q_RecaptchaScore),
    fraud_score: num(ed.Q_RelevantIDFraudScore ?? sm.Q_RelevantIDFraudScore),
    duplicate: ed.Q_RelevantIDDuplicate ?? sm.Q_RelevantIDDuplicate ?? null,
    duplicate_score: num(ed.Q_RelevantIDDuplicateScore ?? sm.Q_RelevantIDDuplicateScore),
    recipient_invite_count: num(ed.RecipientInviteCount), recipient_response_count: num(ed.RecipientResponseCount),
  };
  // Never carry security tokens, whatever the survey adds later.
  return JSON.parse(JSON.stringify(hidden, (k, v) => (/token/i.test(k) ? undefined : v)));
}

export function parseSurveyResponse(rec) {
  const { pages, unreadable } = surveyPages(rec);
  if (!pages.length) return { pages: 0, unreadable, response: null, nominations: [], institutions: [] };
  const names = rec.institutionNames && typeof rec.institutionNames === 'object' ? rec.institutionNames : {};
  const questions = mergedQuestions(pages);
  const last = pages[pages.length - 1];
  const response = emptyResponse();
  response.survey_id = last.data.ED?.SurveyID ?? last.data.SM?.SurveyID ?? null;
  response.year = last.data.ED?.year != null ? String(last.data.ED.year) : null;
  readProfile(questions, response);
  response.institution_name = response.institution_id ? names[response.institution_id] ?? null : null;
  response.answers = readAnswers(questions, last.data);
  response.hidden_data = readHidden(last.data);
  response.raw_answers = rawAnswers(questions);
  response.completed = questions.some(({ q }) => selectedLabels(q).some((s) => /finali[sz]e survey/i.test(s)));
  response.submitted_at = last.ts ?? null;
  const nominations = readNominations(questions, headingsByQuestion(pages), names);
  const ids = new Set([response.institution_id, ...nominations.map((n) => n.institution_id)].filter(Boolean));
  const institutions = [...ids].filter((id) => typeof names[id] === 'string' && names[id]).map((id) => ({ id, name: names[id] }));
  return { pages: pages.length, unreadable, response, nominations, institutions };
}
