// Send one sanitised recording to the owner's Supabase through the submit_recording RPC.

export async function uploadRecording(payload, cfg, fetchImpl = fetch, rpc = 'submit_recording') {
  if (!cfg?.url || !cfg?.anonKey) {
    return { ok: false, reason: 'not-configured', message: 'The database address and key are not set in config.js.' };
  }
  const url = `${cfg.url.replace(/\/+$/, '')}/rest/v1/rpc/${rpc}`;
  // New sb_publishable_ keys are not JWTs and go only in `apikey`; legacy anon keys are JWTs.
  const headers = { apikey: cfg.anonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (cfg.anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${cfg.anonKey}`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ payload }),
    });
  } catch (e) {
    return { ok: false, reason: 'network', message: `Could not reach the database (${e.message}).` };
  }
  if (res.ok) return { ok: true };
  const text = await res.text().catch(() => '');
  let info = {};
  try { info = JSON.parse(text); } catch { /* not JSON */ }
  const message = info.message || text || `HTTP ${res.status}`;
  if (res.status === 409 || info.code === '23505') return { ok: false, reason: 'duplicate', message: rpc === 'submit_response' ? 'Already sent.' : 'Already in the database.' };
  if (/too large|limit/i.test(message)) return { ok: false, reason: 'too-large', message };
  return { ok: false, reason: 'server', message };
}
