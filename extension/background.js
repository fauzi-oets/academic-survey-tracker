// Service worker: records every request from the chosen tab.
// The active recording is kept in memory and saved in batches (see lib/sink.js);
// it is reloaded from storage if Chrome restarts the worker.
import { shouldRecord, mergeEvent, newRecording, mergeNames } from './lib/recorder.js';
import { parseList2Response } from './lib/institution-names.js';
import { getActive, setActive, loadRecording, saveRecording } from './lib/store.js';
import { createSink } from './lib/sink.js';

let active;            // undefined = not read yet; null = not recording
let sink = null;       // sink for the active recording

let control = Promise.resolve();
const serial = (fn) => (control = control.then(fn).catch((e) => console.error('[survey-tracker]', e)));

async function currentActive() {
  if (active === undefined) {
    active = await getActive();
    sink = active ? createSink({ load: () => loadRecording(active.recordingId), save: saveRecording }) : null;
  }
  return active;
}

function onEvent(kind) {
  return (details) => {
    if (details.tabId < 0 || active === null) return;
    serial(async () => {
      const a = await currentActive();
      if (!shouldRecord(details, a)) return;
      sink.apply((rec) => mergeEvent(rec, kind, details));
    });
  };
}

const filter = { urls: ['<all_urls>'] };
chrome.webRequest.onBeforeRequest.addListener(onEvent('before'), filter, ['requestBody']);
chrome.webRequest.onBeforeSendHeaders.addListener(onEvent('headers'), filter, ['requestHeaders', 'extraHeaders']);
chrome.webRequest.onBeforeRedirect.addListener(onEvent('redirect'), filter);
chrome.webRequest.onCompleted.addListener(onEvent('completed'), filter);
chrome.webRequest.onErrorOccurred.addListener(onEvent('error'), filter);

async function stop() {
  const a = await currentActive();
  if (!a) return;
  await sink.apply((rec) => ({ ...rec, endedAt: new Date().toISOString() }));
  await sink.flush();
  active = null;
  sink = null;
  await setActive(null);
  await chrome.action.setBadgeText({ text: '' });
}

async function start(tabId) {
  await stop();
  const tab = await chrome.tabs.get(tabId);
  const rec = newRecording({ id: crypto.randomUUID(), tabId, url: tab.url || '', now: new Date().toISOString() });
  await saveRecording(rec);
  active = { tabId, recordingId: rec.id };
  sink = createSink({ load: () => loadRecording(rec.id), save: saveRecording });
  await setActive(active);
  await chrome.action.setBadgeBackgroundColor({ color: '#c62828' });
  await chrome.action.setBadgeText({ text: 'REC' });
  return rec.id;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  serial(async () => {
    const a = await currentActive();
    if (a && a.tabId === tabId) await stop();
  });
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  serial(async () => {
    if (msg.cmd === 'start') reply({ recordingId: await start(msg.tabId) });
    else if (msg.cmd === 'stop') { await stop(); reply({ ok: true }); }
    else if (msg.cmd === 'names-raw') {
      // Institution search replies from page-relay.js: only for the tab being recorded.
      const a = await currentActive();
      const pairs = a && sender.tab && sender.tab.id === a.tabId && typeof msg.text === 'string' ? parseList2Response(msg.text) : [];
      if (pairs.length) sink.apply((rec) => mergeNames(rec, pairs));
      reply({ ok: true, names: pairs.length });
    }
    else if (msg.cmd === 'status') {
      const a = await currentActive();
      if (a) await sink.flush();
      const rec = a ? await sink.get() : null;
      reply({ active: a, requestCount: rec ? rec.requests.length : 0, surveyUrl: rec?.surveyUrl ?? null });
    } else reply({ error: `unknown command: ${msg.cmd}` });
  });
  return true;
});
