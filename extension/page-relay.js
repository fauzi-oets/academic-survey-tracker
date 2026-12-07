// Isolated-world relay: forwards institution search replies from page-hook.js to the background.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.__surveyTracker !== 'list2' || typeof e.data.text !== 'string') return;
  try { chrome.runtime.sendMessage({ cmd: 'names-raw', text: e.data.text.slice(0, 500000) }); } catch { /* extension reloaded */ }
});
