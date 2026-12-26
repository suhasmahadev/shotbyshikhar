// Admin panel: adds and removes photos by committing to the GitHub repo
// through /api/admin. Photos are resized in the browser to 2400 px JPEG
// before upload (the site never serves anything larger), which also strips
// EXIF/GPS and keeps each request under the serverless body limit.
import './admin.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let password = sessionStorage.getItem('admin-pw') ?? '';

type Queued = { file: File; album: string; name: string; blob?: Blob; sha?: string };
type Removal = { path: string };
const queue: Queued[] = [];
const removals: Removal[] = [];
let existing: string[] = [];

async function api(body: Record<string, unknown>): Promise<any> {
  const r = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${password}` },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

const slug = (s: string) => s.trim().replace(/[^\w .-]+/g, ' ').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

// ── resize in the browser: max 2400 px, JPEG; retry smaller if still big ──
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (const [edge, q] of [[2400, 0.86], [2000, 0.78]] as const) {
    const scale = Math.min(1, edge / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q));
    if (blob && blob.size <= 3_000_000) { bmp.close(); return blob; }
  }
  bmp.close();
  throw new Error(`${file.name} is still too large after resizing.`);
}

const b64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res((r.result as string).split(',')[1]);
  r.onerror = rej;
  r.readAsDataURL(blob);
});

// ── rendering ──
function renderQueue() {
  const ul = $('queue');
  ul.innerHTML = '';
  queue.forEach((q, i) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${q.album}/`;
    const name = document.createElement('input');
    name.value = q.name;
    name.setAttribute('aria-label', 'File name (becomes the alt text)');
    name.addEventListener('change', () => { q.name = slug(name.value) || q.name; name.value = q.name; });
    const drop = document.createElement('button');
    drop.textContent = 'Remove';
    drop.addEventListener('click', () => { queue.splice(i, 1); renderQueue(); });
    li.append(label, name, drop);
    ul.append(li);
  });
  updatePublish();
}

function renderExisting() {
  const host = $('existing');
  host.innerHTML = '';
  const byAlbum = new Map<string, string[]>();
  for (const p of existing) {
    const [album, ...rest] = p.split('/');
    if (!rest.length) continue;
    if (!byAlbum.has(album)) byAlbum.set(album, []);
    byAlbum.get(album)!.push(rest.join('/'));
  }
  const names = $('album-names');
  names.innerHTML = '';
  for (const album of byAlbum.keys()) {
    if (!album.startsWith('_')) names.append(new Option(album));
  }
  for (const special of ['_hero', '_wall', '_about']) names.append(new Option(special));

  if (byAlbum.size === 0) {
    host.innerHTML = '<p class="a-empty">No photos in the repository yet.</p>';
    return;
  }
  for (const [album, files] of [...byAlbum].sort()) {
    const det = document.createElement('details');
    const sum = document.createElement('summary');
    sum.textContent = `${album} — ${files.length} photo${files.length === 1 ? '' : 's'}`;
    det.append(sum);
    const ul = document.createElement('ul');
    for (const f of files.sort()) {
      const path = `${album}/${f}`;
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = f;
      const btn = document.createElement('button');
      const marked = () => removals.some((r) => r.path === path);
      const paint = () => {
        btn.textContent = marked() ? 'Keep' : 'Delete';
        li.classList.toggle('a-gone', marked());
      };
      btn.addEventListener('click', () => {
        const i = removals.findIndex((r) => r.path === path);
        if (i >= 0) removals.splice(i, 1); else removals.push({ path });
        paint();
        updatePublish();
      });
      paint();
      li.append(span, btn);
      ul.append(li);
    }
    det.append(ul);
    host.append(det);
  }
}

function updatePublish() {
  const n = queue.length + removals.length;
  const btn = $<HTMLButtonElement>('publish');
  btn.disabled = n === 0;
  btn.textContent = n === 0 ? 'Publish' : `Publish ${n} change${n === 1 ? '' : 's'}`;
}

const say = (msg: string) => { $('status').textContent = msg; };

// ── wiring ──
$('files').addEventListener('change', () => {
  const input = $<HTMLInputElement>('files');
  const album = slug($<HTMLInputElement>('album').value);
  if (!album) { say('Name the album folder first.'); input.value = ''; return; }
  for (const file of input.files ?? []) {
    const base = slug(file.name.replace(/\.[^.]+$/, '')) || 'photo';
    queue.push({ file, album, name: base });
  }
  input.value = '';
  say('');
  renderQueue();
});

$('publish').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('publish');
  btn.disabled = true;
  try {
    const ops: { path: string; sha: string | null }[] = [];
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      say(`Preparing ${i + 1} of ${queue.length}: ${q.name}…`);
      q.blob ??= await shrink(q.file);
      say(`Uploading ${i + 1} of ${queue.length}: ${q.name}…`);
      q.sha ??= (await api({ action: 'blob', content: await b64(q.blob) })).sha;
      ops.push({ path: `${q.album}/${q.name}.jpg`, sha: q.sha! });
    }
    for (const r of removals) ops.push({ path: r.path, sha: null });
    say('Publishing…');
    await api({
      action: 'commit',
      ops,
      message: `Photos: ${queue.length} added, ${removals.length} removed (admin panel)`,
    });
    queue.length = 0;
    removals.length = 0;
    renderQueue();
    say('Published. The site is rebuilding now — changes are live in a few minutes.');
    existing = (await api({ action: 'state' })).files;
    renderExisting();
  } catch (e) {
    say(`Failed: ${(e as Error).message}`);
    btn.disabled = false;
  }
});

$('lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  password = $<HTMLInputElement>('pw').value;
  const err = $('lock-err');
  err.hidden = true;
  try {
    await api({ action: 'login' });
    sessionStorage.setItem('admin-pw', password);
    $('lock').hidden = true;
    $('panel').hidden = false;
    say('Loading current photos…');
    existing = (await api({ action: 'state' })).files;
    renderExisting();
    say('');
  } catch (ex) {
    err.textContent = (ex as Error).message;
    err.hidden = false;
  }
});

// Auto-unlock if the password is still in this tab's session.
if (password) {
  $<HTMLInputElement>('pw').value = password;
  $('lock-form').dispatchEvent(new Event('submit', { cancelable: true }));
}
