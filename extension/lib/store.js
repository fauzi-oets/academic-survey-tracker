// chrome.storage.local wrapper.
const local = () => chrome.storage.local;

export async function getActive() {
  return (await local().get('active')).active ?? null;
}
export async function setActive(v) {
  if (v) await local().set({ active: v }); else await local().remove('active');
}
export async function loadRecording(id) {
  return (await local().get(`rec:${id}`))[`rec:${id}`] ?? null;
}
export async function saveRecording(rec) {
  const { recordings = [] } = await local().get('recordings');
  const index = recordings.includes(rec.id) ? recordings : [rec.id, ...recordings];
  await local().set({ [`rec:${rec.id}`]: rec, recordings: index });
}
export async function listRecordings() {
  const { recordings = [] } = await local().get('recordings');
  const got = await local().get(recordings.map((id) => `rec:${id}`));
  return recordings.map((id) => got[`rec:${id}`]).filter(Boolean)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}
export async function deleteRecording(id) {
  const { recordings = [] } = await local().get('recordings');
  await local().set({ recordings: recordings.filter((x) => x !== id) });
  await local().remove([`rec:${id}`, `ovr:${id}`, `sent:${id}`]);
}
// Submission ticks live under their own key so the report never rewrites the recording itself.
export async function getOverride(id) {
  return (await local().get(`ovr:${id}`))[`ovr:${id}`] ?? null;
}
export async function setOverride(id, ids) {
  await local().set({ [`ovr:${id}`]: ids });
}
export async function getPersonalValues() {
  return (await local().get('personalValues')).personalValues ?? [];
}
export async function setPersonalValues(v) {
  await local().set({ personalValues: v });
}
// Receipt of a successful send: { at, fingerprint }.
export async function getSent(id) {
  return (await local().get(`sent:${id}`))[`sent:${id}`] ?? null;
}
export async function setSent(id, receipt) {
  await local().set({ [`sent:${id}`]: receipt });
}
