// Holds one value in memory, applies updates in order, and saves at most once per `delayMs`.
export function createSink({ load, save, delayMs = 400 }) {
  let value;
  let loaded = false;
  let chain = Promise.resolve();
  let timer = null;
  let dirty = false;

  const run = (fn) => (chain = chain.then(fn));
  const ensure = async () => { if (!loaded) { value = await load(); loaded = true; } };
  const writeNow = async () => { if (dirty) { dirty = false; await save(value); } };

  return {
    apply(update) {
      return run(async () => {
        await ensure();
        if (value == null) return;
        value = update(value);
        dirty = true;
        if (!timer) timer = setTimeout(() => { timer = null; run(writeNow); }, delayMs);
      });
    },
    flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      return run(writeNow);
    },
    get() {
      return run(async () => { await ensure(); return value; });
    },
  };
}
