// Where album data and photos live. One driver is picked at startup:
//   disk      local development and ordinary servers: uploads/ and data/albums.json
//   blob      a Vercel Blob store is connected
//   readonly  running on Vercel without a store: the bundled albums are served, edits get a 503
// Every driver has: readAlbums(), writeAlbums(data), putImage(name, buffer), removeImage(src).
import fs from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import * as vercelBlob from '@vercel/blob';
// A module rather than a JSON file read from disk, so the deployed function always contains it.
import staticAlbums from '../data/static-albums.js';

export const NOT_CONNECTED = 'Photo storage is not connected. Add a Vercel Blob store to this project.';

const httpError = (status, message, cause) => Object.assign(new Error(message, { cause }), { status });

export function createStorage(root, env = process.env) {
  // A connected store gives either a read-write token or, by default, BLOB_STORE_ID plus a
  // short-lived OIDC token that the SDK picks up by itself on Vercel.
  if (env.BLOB_READ_WRITE_TOKEN) return createBlobStorage({ token: env.BLOB_READ_WRITE_TOKEN });
  if (env.VERCEL && env.BLOB_STORE_ID) return createBlobStorage();
  if (env.VERCEL) return createReadonlyStorage();
  return createDiskStorage(root);
}

// ── disk ──
export function createDiskStorage(root) {
  const uploadDir = path.join(root, 'uploads');
  const file = path.join(root, 'data', 'albums.json');
  const seedFile = path.join(root, 'data', 'seed.json');
  mkdirSync(uploadDir, { recursive: true });

  async function writeAlbums(data) {
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, file);
  }

  return {
    kind: 'disk',
    writable: true,
    cacheInMemory: true, // this process is the only writer
    uploadDir,
    async readAlbums() {
      try {
        return JSON.parse(await fs.readFile(file, 'utf8'));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        const seed = JSON.parse(await fs.readFile(seedFile, 'utf8'));
        await writeAlbums(seed);
        return seed;
      }
    },
    writeAlbums,
    async putImage(name, buffer) {
      await fs.writeFile(path.join(uploadDir, name), buffer, { flag: 'wx' });
      return `/uploads/${name}`;
    },
    // Only touches files directly inside uploads/.
    async removeImage(src) {
      if (typeof src !== 'string' || !src.startsWith('/uploads/')) return;
      const name = path.basename(src);
      if (name !== src.slice('/uploads/'.length)) return;
      await fs.rm(path.join(uploadDir, name), { force: true });
    },
  };
}

// ── readonly ──
export function createReadonlyStorage() {
  const refuse = async () => { throw httpError(503, NOT_CONNECTED); };
  return {
    kind: 'readonly',
    writable: false,
    cacheInMemory: false,
    readAlbums: async () => structuredClone(staticAlbums),
    writeAlbums: refuse,
    putImage: refuse,
    removeImage: refuse,
  };
}

// ── blob ──
const DATA_PATH = 'data/albums.json';
const PHOTO_PREFIX = 'photos/';
const YEAR = 365 * 24 * 60 * 60;
const bareEtag = (etag) => String(etag ?? '').replace(/^W\//, '').replace(/"/g, '');
const versionPath = (etag) => `data/versions/${bareEtag(etag).replace(/[^\w-]/g, '')}.json`;

export function isBlobPhoto(src) {
  if (typeof src !== 'string' || !URL.canParse(src)) return false;
  const url = new URL(src);
  return url.protocol === 'https:'
    && url.hostname.endsWith('.public.blob.vercel-storage.com')
    && url.pathname.startsWith(`/${PHOTO_PREFIX}`);
}

// `client` and `fetch` are parameters so the tests can use an in-memory store.
export function createBlobStorage({ token, client = vercelBlob, fetch = globalThis.fetch, retryMs = 300 } = {}) {
  const auth = token ? { token } : {};

  // Store problems (suspended, private instead of public, bad token) reach the admin as readable text.
  async function call(fn) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof client.BlobNotFoundError) throw err;
      throw httpError(502, `Photo storage error: ${err.message}`, err);
    }
  }

  async function download(url) {
    const res = await fetch(url, { cache: 'no-store', headers: { 'accept-encoding': 'identity' } });
    return res.ok ? { etag: bareEtag(res.headers.get('etag')), data: await res.json() } : null;
  }

  return {
    kind: 'blob',
    writable: true,
    cacheInMemory: false, // other serverless instances write too

    // The CDN in front of the store can serve the previous albums.json for up to 60 s after a save,
    // and a query string does not get around it. head() asks the store itself for the current ETag:
    // if the CDN copy does not match, the per-version copy (a URL nobody has cached) is used.
    async readAlbums() {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, retryMs * attempt));
        let meta;
        try {
          meta = await call(() => client.head(DATA_PATH, auth));
        } catch (err) {
          // Nothing saved yet: start from the photos the site ships with.
          if (err instanceof client.BlobNotFoundError) return structuredClone(staticAlbums);
          throw err;
        }
        const current = await call(() => download(meta.url));
        if (current?.etag && current.etag === bareEtag(meta.etag)) return current.data;
        const version = await call(() => download(new URL(`/${versionPath(meta.etag)}`, meta.url).href));
        if (version) return version.data;
      }
      // Never hand out data known to be old: a save based on it would undo someone's change.
      throw httpError(503, 'The albums were just changed. Try again in a minute.');
    },

    async writeAlbums(data) {
      const body = JSON.stringify(data);
      const options = { ...auth, access: 'public', contentType: 'application/json', allowOverwrite: true };
      const { etag } = await call(() => client.put(DATA_PATH, body, { ...options, cacheControlMaxAge: 60 }));
      try {
        await client.put(versionPath(etag), body, { ...options, cacheControlMaxAge: YEAR });
      } catch (err) {
        // The change is saved. Without this copy, reads only have to wait for the CDN to catch up.
        console.error('Could not write the version copy', err);
      }
    },

    async putImage(name, buffer) {
      const { url } = await call(() => client.put(PHOTO_PREFIX + name, buffer, {
        ...auth, access: 'public', contentType: 'image/webp', cacheControlMaxAge: YEAR,
      }));
      return url;
    },

    // Photos shipped with the site (/photos/...) are not in the store and are left alone.
    async removeImage(src) {
      if (!isBlobPhoto(src)) return;
      try {
        await client.del(src, auth);
      } catch (err) {
        // The album no longer shows it, so a leftover file must not turn the request into an error.
        console.error('Could not delete blob', src, err);
      }
    },
  };
}
