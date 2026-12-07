// Runs inside Qualtrics pages (MAIN world). Watches only the institution search replies
// (…/list2.php) and passes their text to page-relay.js. Never changes what the page does.
(() => {
  if (window.__surveyTrackerHook) return;
  window.__surveyTrackerHook = true;
  const MATCH = /\/list2\.php(\?|$)/i;
  const post = (text) => {
    try { window.postMessage({ __surveyTracker: 'list2', text: String(text).slice(0, 500000) }, '*'); } catch { /* ignore */ }
  };

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try { this.__surveyTrackerUrl = String(url); } catch { /* ignore */ }
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    try {
      if (MATCH.test(this.__surveyTrackerUrl || '')) {
        this.addEventListener('load', () => {
          try {
            if (this.responseType === '' || this.responseType === 'text') post(this.responseText);
            else if (this.responseType === 'json') post(JSON.stringify(this.response));
          } catch { /* ignore */ }
        });
      }
    } catch { /* ignore */ }
    return send.apply(this, args);
  };

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      const p = origFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        if (MATCH.test(url || '')) p.then((r) => r.clone().text()).then(post).catch(() => {});
      } catch { /* ignore */ }
      return p;
    };
  }
})();
