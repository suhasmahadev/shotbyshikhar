// shotbyshikhar backend: public albums API, admin login, image uploads.
// Dev:  npm run dev   (Vite proxies /api and /uploads here)
// Prod: build the frontend, then npm start serves frontend/dist + /admin + API on one port.
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuth } from './lib/auth.js';
import { createStore } from './lib/store.js';
import { createStorage, NOT_CONNECTED } from './lib/storage.js';
import { saveImage, UploadError, MAX_UPLOAD_BYTES, MAX_FILES_PER_REQUEST } from './lib/images.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(ROOT, '../frontend/dist');
const PORT = Number(process.env.PORT || 8787);
// Vercel always serves over HTTPS behind its proxy, whatever NODE_ENV says.
const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const auth = createAuth({
  user: process.env.ADMIN_USER,
  passwordHash: process.env.ADMIN_PASSWORD_HASH,
  secret: process.env.SESSION_SECRET,
  secure: isProd,
});
if (auth.problem) console.warn(auth.problem);
const storage = createStorage(ROOT);
const store = createStore(storage);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FILES_PER_REQUEST, fields: 10 },
});

const app = express();
app.disable('x-powered-by');
if (isProd) app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

// ── helpers ──
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const findAlbum = (data, id) => {
  const album = data.albums.find((a) => a.id === id);
  if (!album) throw Object.assign(new Error('Album not found.'), { status: 404 });
  return album;
};
const findPhoto = (album, id) => {
  const photo = album.photos.find((p) => p.id === id);
  if (!photo) throw Object.assign(new Error('Photo not found.'), { status: 404 });
  return photo;
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ── public ──
app.get('/api/albums', wrap(async (_req, res) => {
  let albums;
  try {
    albums = await store.all();
  } catch (err) {
    console.error(err);
    // The site then falls back to the album list it ships with.
    return res.status(502).json({ error: 'The albums are unavailable right now.' });
  }
  // On Vercel the CDN answers most visitors; an edit shows up on the site within a minute.
  res.set('Cache-Control', storage.kind === 'disk' ? 'no-cache' : 'public, max-age=0, s-maxage=60');
  res.json({ albums });
}));
if (storage.kind === 'disk') {
  app.use('/uploads', express.static(storage.uploadDir, { maxAge: '30d', immutable: true, index: false }));
}

// ── admin auth ──
app.post('/api/admin/login', auth.login);
app.post('/api/admin/logout', auth.logout);
app.get('/api/admin/me', auth.me);

const admin = express.Router();
admin.use(auth.guard);
admin.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && !storage.writable) return res.status(503).json({ error: NOT_CONNECTED });
  next();
});

// Same data as the public list, never from a cache.
admin.get('/albums', wrap(async (_req, res) => {
  res.json({ albums: await store.all(), notice: storage.writable ? null : NOT_CONNECTED });
}));

admin.post('/albums', wrap(async (req, res) => {
  const title = text(req.body?.title, 60);
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  const album = await store.mutate((data) => {
    const a = {
      id: store.newId('alb'),
      title,
      category: text(req.body?.category, 40) || '',
      year: text(req.body?.year, 10) || String(new Date().getFullYear()),
      description: text(req.body?.description, 400) || '',
      coverId: null,
      photos: [],
    };
    data.albums.push(a);
    return a;
  });
  res.status(201).json({ album });
}));

admin.patch('/albums/:id', wrap(async (req, res) => {
  const album = await store.mutate((data) => {
    const a = findAlbum(data, req.params.id);
    for (const [key, max] of [['title', 60], ['category', 40], ['year', 10], ['description', 400]]) {
      const v = text(req.body?.[key], max);
      if (v !== undefined) a[key] = v;
    }
    if (!a.title) throw Object.assign(new Error('Title cannot be empty.'), { status: 400 });
    if (req.body?.coverId === null || typeof req.body?.coverId === 'string') {
      if (req.body.coverId) findPhoto(a, req.body.coverId);
      a.coverId = req.body.coverId;
    }
    if (Array.isArray(req.body?.photoOrder)) {
      const order = req.body.photoOrder;
      const byId = new Map(a.photos.map((p) => [p.id, p]));
      if (order.length !== a.photos.length || !order.every((id) => byId.has(id))) {
        throw Object.assign(new Error('photoOrder must list every photo once.'), { status: 400 });
      }
      a.photos = order.map((id) => byId.get(id));
    }
    return a;
  });
  res.json({ album });
}));

admin.post('/albums/:id/move', wrap(async (req, res) => {
  const dir = req.body?.direction === 'up' ? -1 : 1;
  const albums = await store.mutate((data) => {
    const i = data.albums.findIndex((a) => a.id === req.params.id);
    if (i < 0) throw Object.assign(new Error('Album not found.'), { status: 404 });
    const j = i + dir;
    if (j < 0 || j >= data.albums.length) return data.albums;
    [data.albums[i], data.albums[j]] = [data.albums[j], data.albums[i]];
    return data.albums;
  });
  res.json({ albums });
}));

admin.delete('/albums/:id', wrap(async (req, res) => {
  const removed = await store.mutate((data) => {
    const a = findAlbum(data, req.params.id);
    data.albums = data.albums.filter((x) => x !== a);
    return a;
  });
  await Promise.all(removed.photos.map((p) => storage.removeImage(p.src)));
  res.json({ ok: true });
}));

// Add one or more photos to an album (multipart field "photos").
admin.post('/albums/:id/photos', upload.array('photos', MAX_FILES_PER_REQUEST), wrap(async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Choose at least one image.' });
  await store.all().then((albums) => {
    if (!albums.some((a) => a.id === req.params.id)) throw Object.assign(new Error('Album not found.'), { status: 404 });
  });
  const srcs = [];
  try {
    for (const f of files) srcs.push(await saveImage(storage, f));
  } catch (err) {
    await Promise.all(srcs.map((s) => storage.removeImage(s)));
    throw err;
  }
  const album = await store.mutate((data) => {
    const a = findAlbum(data, req.params.id);
    for (const src of srcs) a.photos.push({ id: store.newId('ph'), src, caption: '' });
    return a;
  });
  res.status(201).json({ album });
}));

// Replace the image of an existing photo (multipart field "photo"), keeping its slot and caption.
admin.put('/albums/:id/photos/:photoId', upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image.' });
  const src = await saveImage(storage, req.file);
  let old;
  const album = await store.mutate((data) => {
    const p = findPhoto(findAlbum(data, req.params.id), req.params.photoId);
    old = p.src;
    p.src = src;
    return findAlbum(data, req.params.id);
  }).catch(async (err) => {
    await storage.removeImage(src);
    throw err;
  });
  await storage.removeImage(old);
  res.json({ album });
}));

admin.patch('/albums/:id/photos/:photoId', wrap(async (req, res) => {
  const album = await store.mutate((data) => {
    const a = findAlbum(data, req.params.id);
    const p = findPhoto(a, req.params.photoId);
    const caption = text(req.body?.caption, 60);
    if (caption !== undefined) p.caption = caption;
    return a;
  });
  res.json({ album });
}));

admin.delete('/albums/:id/photos/:photoId', wrap(async (req, res) => {
  let src;
  const album = await store.mutate((data) => {
    const a = findAlbum(data, req.params.id);
    const p = findPhoto(a, req.params.photoId);
    src = p.src;
    a.photos = a.photos.filter((x) => x !== p);
    if (a.coverId === p.id) a.coverId = null;
    return a;
  });
  await storage.removeImage(src);
  res.json({ album });
}));

app.use('/api/admin', admin);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// ── production: serve the built site; /admin has its own HTML page, never linked, never indexed ──
if (fs.existsSync(DIST_DIR)) {
  app.get(/^\/admin(\/.*)?$/, (_req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(DIST_DIR, 'admin', 'index.html'));
  });
  app.use(express.static(DIST_DIR, { index: false }));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
}

// ── errors ──
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 15 MB or smaller.'
      : err.code === 'LIMIT_FILE_COUNT' ? `Upload at most ${MAX_FILES_PER_REQUEST} images at a time.`
      : 'Upload rejected.';
    return res.status(400).json({ error: msg });
  }
  if (err instanceof UploadError) return res.status(400).json({ error: err.message });
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`shotbyshikhar backend on http://localhost:${PORT}${fs.existsSync(DIST_DIR) ? ' (serving frontend/dist)' : ''}`);
  });
}

export default app;
