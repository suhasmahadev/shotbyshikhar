// Runs the storage drivers without Vercel: `npm test`.
// The fake store imitates the CDN: a URL that was read once keeps its old body until expireCdn().
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { createStorage, createBlobStorage, isBlobPhoto, NOT_CONNECTED } from '../lib/storage.js';
import { createStore } from '../lib/store.js';
import { saveImage } from '../lib/images.js';
import { createAuth, hashPassword } from '../lib/auth.js';

const HOST = 'https://abc123.public.blob.vercel-storage.com/';

function fakeStore() {
  class BlobNotFoundError extends Error {}
  const files = new Map();
  const cdn = new Map();
  const calls = [];
  const client = {
    BlobNotFoundError,
    async put(pathname, body, options) {
      calls.push(['put', pathname, options]);
      if (files.has(pathname) && !options.allowOverwrite) throw new Error('This blob already exists');
      const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
      files.set(pathname, { body, etag });
      return { url: HOST + pathname, pathname, etag };
    },
    async head(pathname) {
      if (!files.has(pathname)) throw new BlobNotFoundError('The requested blob does not exist');
      return { url: HOST + pathname, etag: files.get(pathname).etag };
    },
    async del(url) {
      calls.push(['del', url]);
      files.delete(url.slice(HOST.length));
    },
  };
  const fetch = async (url) => {
    const { pathname } = new URL(url); // the real CDN ignores the query string too
    const key = pathname.slice(1);
    if (!cdn.has(key) && files.has(key)) cdn.set(key, files.get(key));
    const hit = cdn.get(key);
    return hit ? new Response(hit.body, { headers: { etag: hit.etag } }) : new Response('', { status: 404 });
  };
  return { client, fetch, files, calls, expireCdn: () => cdn.clear() };
}

const setup = (fake = fakeStore()) => {
  const storage = createBlobStorage({ client: fake.client, fetch: fake.fetch, retryMs: 1 });
  return { fake, storage, store: createStore(storage) };
};
const count = (albums) => albums.reduce((n, a) => n + a.photos.length, 0);

test('blob: an empty store starts from the exported photos, without writing', async () => {
  const { fake, store } = setup();
  const albums = await store.all();
  assert.ok(count(albums) > 0);
  assert.ok(albums.every((a) => a.photos.every((p) => p.src.startsWith('/photos/'))));
  assert.equal(fake.calls.length, 0);
});

test('blob: an upload is stored as WebP and its src is the blob URL', async () => {
  const { fake, storage } = setup();
  const buffer = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a83' } }).jpeg().toBuffer();
  const src = await saveImage(storage, { buffer, originalname: 'a.jpg' });
  assert.match(src, /^https:\/\/abc123\.public\.blob\.vercel-storage\.com\/photos\/[\w-]+\.webp$/);
  const [, pathname, options] = fake.calls[0];
  assert.equal(options.access, 'public');
  assert.equal(options.contentType, 'image/webp');
  assert.equal((await sharp(fake.files.get(pathname).body).metadata()).format, 'webp');
});

test('blob: only photos in the store are ever deleted', async () => {
  const { fake, storage } = setup();
  for (const src of ['/photos/a.webp', '/uploads/a.webp', 'https://example.com/photos/a.webp',
    `${HOST}data/albums.json`, 'https://x.public.blob.vercel-storage.com.evil.com/photos/a.webp', null]) {
    assert.equal(isBlobPhoto(src), false);
    await storage.removeImage(src);
  }
  assert.equal(fake.calls.length, 0);
  await storage.removeImage(`${HOST}photos/a.webp`);
  assert.deepEqual(fake.calls, [['del', `${HOST}photos/a.webp`]]);
});

test('blob: a change is visible at once to every instance although the CDN still has the old copy', async () => {
  const a = setup();
  const b = setup(a.fake);
  const before = count(await a.store.all());
  const drop = (data) => { data.albums.find((x) => x.photos.length).photos.pop(); };
  for (let i = 1; i <= 3; i += 1) {
    await (i % 2 ? a : b).store.mutate(drop);
    assert.equal(count(await a.store.all()), before - i);
    assert.equal(count(await b.store.all()), before - i);
  }
  a.fake.expireCdn();
  assert.equal(count(await b.store.all()), before - 3);
});

test('blob: refuses to work from data it knows is old', async () => {
  const { fake, storage, store } = setup();
  await store.mutate((d) => { d.albums[0].title = 'One'; });
  await store.all();
  await store.mutate((d) => { d.albums[0].title = 'Two'; });
  for (const key of fake.files.keys()) if (key.startsWith('data/versions/')) fake.files.delete(key);
  await assert.rejects(storage.readAlbums(), { status: 503 });
  fake.expireCdn();
  assert.equal((await store.all())[0].title, 'Two');
});

test('blob: store errors carry a status and a readable message', async () => {
  const fake = fakeStore();
  fake.client.put = async () => { throw new Error('Cannot use public access on a private store'); };
  const { store } = setup(fake);
  await assert.rejects(store.mutate(() => {}), { status: 502, message: /private store/ });
});

test('the driver follows the environment', async () => {
  assert.equal(createStorage('unused', { BLOB_READ_WRITE_TOKEN: 'x' }).kind, 'blob');
  assert.equal(createStorage('unused', { VERCEL: '1', BLOB_STORE_ID: 'store_x' }).kind, 'blob');
  const readonly = createStorage('unused', { VERCEL: '1' });
  assert.equal(readonly.kind, 'readonly');
  assert.ok(count((await readonly.readAlbums()).albums) > 0);
  await assert.rejects(readonly.writeAlbums({}), { status: 503, message: NOT_CONNECTED });
});

test('auth: bad settings are reported instead of thrown', () => {
  assert.match(createAuth({}).problem, /^Admin login is not configured\. Set ADMIN_USER/);
  const good = { user: 'a', passwordHash: hashPassword('0123456789'), secret: 's'.repeat(32) };
  assert.equal(createAuth(good).problem, null);
  assert.match(createAuth({ ...good, secret: 'short' }).problem, /SESSION_SECRET is shorter/);
  assert.match(createAuth({ ...good, passwordHash: 'plain-password' }).problem, /hash-password/);
});
