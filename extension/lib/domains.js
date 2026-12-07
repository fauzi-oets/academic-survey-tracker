// Domain helpers: decide who received a request.

const SECOND_LEVEL = new Set(['co', 'com', 'edu', 'gov', 'ac', 'org', 'net']);

export function registrableDomain(host) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) return h;
  const parts = h.split('.');
  if (parts.length <= 2) return parts.join('.');
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  const take = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return parts.slice(-take).join('.');
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

export function isThirdParty(url, surveyDomain) {
  return registrableDomain(hostOf(url)) !== surveyDomain;
}

const TRACKERS = [
  ['google-analytics.com', 'Google Analytics'],
  ['analytics.google.com', 'Google Analytics'],
  ['googletagmanager.com', 'Google Tag Manager'],
  ['doubleclick.net', 'Google Ads (DoubleClick)'],
  ['googleadservices.com', 'Google Ads'],
  ['facebook.com', 'Facebook / Meta'],
  ['facebook.net', 'Facebook / Meta'],
  ['hotjar.com', 'Hotjar'],
  ['hotjar.io', 'Hotjar'],
  ['clarity.ms', 'Microsoft Clarity'],
  ['bing.com', 'Microsoft Bing Ads'],
  ['linkedin.com', 'LinkedIn'],
  ['licdn.com', 'LinkedIn'],
  ['segment.io', 'Segment'],
  ['segment.com', 'Segment'],
  ['mixpanel.com', 'Mixpanel'],
  ['qualtrics.com', 'Qualtrics (survey platform)'],
  ['surveymonkey.com', 'SurveyMonkey (survey platform)'],
  ['tiktok.com', 'TikTok'],
  ['twitter.com', 'X / Twitter'],
  ['ads-twitter.com', 'X / Twitter Ads'],
];

export function trackerName(host) {
  const h = String(host).toLowerCase();
  for (const [d, name] of TRACKERS) {
    if (h === d || h.endsWith('.' + d)) return name;
  }
  return null;
}
