// Albums store: one JSON file, written atomically (temp file + rename), writes serialised.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export function createStore(dataDir) {
  const file = path.join(dataDir, 'albums.json');
  const seedFile = path.join(dataDir, 'seed.json');
  let cache = null;
  let queue = Promise.resolve();

  async function load() {
    if (cache) return cache;
    try {
      cache = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      cache = JSON.parse(await fs.readFile(seedFile, 'utf8'));
      await persist(cache);
    }
    return cache;
  }

  async function persist(data) {
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, file);
  }

  // Run a mutation against the latest data; only one mutation runs at a time.
  function mutate(fn) {
    const run = queue.then(async () => {
      const data = structuredClone(await load());
      const result = await fn(data);
      await persist(data);
      cache = data;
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
