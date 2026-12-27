// Albums store: reads and changes the album data through a storage driver (see storage.js).
// Changes are serialised within this process. Two serverless instances saving at the same
// moment are not coordinated: the last write wins.
import crypto from 'node:crypto';

export function createStore(storage) {
  let cache = null;
  let queue = Promise.resolve();

  async function load() {
    if (cache) return cache;
    const data = await storage.readAlbums();
    if (storage.cacheInMemory) cache = data;
    return data;
  }

  // Run a mutation against the latest data; only one mutation runs at a time.
  function mutate(fn) {
    const run = queue.then(async () => {
      const data = structuredClone(await load());
      const result = await fn(data);
      await storage.writeAlbums(data);
      if (storage.cacheInMemory) cache = data;
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    async all() {
      return (await load()).albums;
    },
    mutate,
    newId: (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`,
  };
}
