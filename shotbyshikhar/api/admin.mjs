// Admin API: one serverless endpoint that commits photo changes to GitHub.
// The public site never uses this — it is rebuilt from /photos on every push,
// so visitors always get the static, baked site.
//
// Vercel environment variables required:
//   ADMIN_PASSWORD  what the admin types to unlock the panel
//   GITHUB_TOKEN    fine-grained PAT with Contents read/write on the repo
//   GITHUB_REPO     e.g. suhasmahadev/shotbyshikhar
//   GITHUB_BRANCH   optional, default main
//   PHOTOS_PATH     repo path of the photos folder, e.g. shotbyshikhar/photos
import crypto from 'node:crypto';

const GH = 'https://api.github.com';
const repo = process.env.GITHUB_REPO;
const branch = process.env.GITHUB_BRANCH || 'main';
const photosPath = (process.env.PHOTOS_PATH || 'photos').replace(/\/+$/, '');

function authed(req) {
  const got = Buffer.from((req.headers.authorization || '').replace('Bearer ', ''));
  const want = Buffer.from(process.env.ADMIN_PASSWORD || '');
  return want.length > 0 && got.length === want.length && crypto.timingSafeEqual(got, want);
}

async function gh(path, init) {
  const r = await fetch(GH + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'User-Agent': 'shotbyshikhar-admin',
      Accept: 'application/vnd.github+json',
      ...(init && init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

// A path is only ever inside the photos folder, one folder deep, no tricks.
function safePath(p) {
  if (typeof p !== 'string' || p.includes('..') || p.includes('\\')) return null;
  const m = p.match(/^([A-Za-z0-9 _-]{1,40})\/([A-Za-z0-9 ._-]{1,80}\.(jpe?g|png|webp|avif))$/i);
  return m ? `${photosPath}/${p}` : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ error: 'Set ADMIN_PASSWORD in Vercel first.' });
  if (!authed(req)) return res.status(401).json({ error: 'Wrong password.' });
  if (!process.env.GITHUB_TOKEN || !repo) {
    return res.status(500).json({ error: 'Set GITHUB_TOKEN and GITHUB_REPO in Vercel first.' });
  }
  const { action } = req.body || {};
  try {
    if (action === 'login') return res.json({ ok: true });

    if (action === 'state') {
      const ref = await gh(`/repos/${repo}/git/ref/heads/${branch}`);
      const tree = await gh(`/repos/${repo}/git/trees/${ref.object.sha}?recursive=1`);
      const files = tree.tree
        .filter((t) => t.type === 'blob' && t.path.startsWith(photosPath + '/'))
        .map((t) => t.path.slice(photosPath.length + 1))
        .filter((p) => /\.(jpe?g|png|webp|avif)$/i.test(p));
      return res.json({ files });
    }

    if (action === 'blob') {
      // One photo per request (kept under Vercel's body limit by the client).
      if (typeof req.body.content !== 'string') return res.status(400).json({ error: 'No file content.' });
      const b = await gh(`/repos/${repo}/git/blobs`, {
        method: 'POST',
        body: JSON.stringify({ content: req.body.content, encoding: 'base64' }),
      });
      return res.json({ sha: b.sha });
    }

    if (action === 'commit') {
      const ops = Array.isArray(req.body.ops) ? req.body.ops : [];
      if (ops.length === 0 || ops.length > 200) return res.status(400).json({ error: 'Nothing to publish.' });
      const entries = [];
      for (const o of ops) {
        const full = safePath(o.path);
        if (!full) return res.status(400).json({ error: `Bad path: ${o.path}` });
        entries.push({ path: full, mode: '100644', type: 'blob', sha: o.sha ?? null });
      }
      const ref = await gh(`/repos/${repo}/git/ref/heads/${branch}`);
      const head = ref.object.sha;
      const headCommit = await gh(`/repos/${repo}/git/commits/${head}`);
      const tree = await gh(`/repos/${repo}/git/trees`, {
        method: 'POST',
        body: JSON.stringify({ base_tree: headCommit.tree.sha, tree: entries }),
      });
      const commit = await gh(`/repos/${repo}/git/commits`, {
        method: 'POST',
        body: JSON.stringify({
          message: req.body.message || 'Update photos from admin panel',
          tree: tree.sha,
          parents: [head],
        }),
      });
      await gh(`/repos/${repo}/git/refs/heads/${branch}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha }),
      });
      return res.json({ ok: true, commit: commit.sha });
    }

    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e) });
  }
}
