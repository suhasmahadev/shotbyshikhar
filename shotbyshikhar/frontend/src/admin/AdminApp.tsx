// /admin — not linked anywhere on the site. Real protection is server-side:
// every write needs a valid signed session cookie from /api/admin/login.
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, checkFile, ACCEPTED, MAX_FILES } from './api';
import type { Album, Photo } from '../lib/albums';
import './admin.css';

export default function AdminApp() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [setupError, setSetupError] = useState('');

  useEffect(() => {
    document.title = 'Admin · Shortbyshikhar';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    api.me().then(r => setUser(r.user)).catch(err => {
      if (err instanceof ApiError && err.status === 503) setSetupError(err.message);
      setUser(null);
    });
  }, []);

  if (user === undefined) return <div className="adm-shell adm-center"><p className="adm-muted">Loading…</p></div>;
  if (!user) return <Login initialError={setupError} onDone={setUser} />;
  return <Dashboard user={user} onSignedOut={() => setUser(null)} />;
}

function Login({ initialError, onDone }: { initialError: string; onDone: (u: string) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  return (
    <div className="adm-shell adm-center">
      <form
        className="adm-card adm-login"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            const r = await api.login(username, password);
            onDone(r.user);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Sign in failed.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="adm-eyebrow">Shortbyshikhar</p>
        <h1 className="adm-h1">Admin</h1>
        <label className="adm-field">
          <span>Username</span>
          <input autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required />
        </label>
        <label className="adm-field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
        </label>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <button className="adm-btn adm-btn--gold" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}

function Dashboard({ user, onSignedOut }: { user: string; onSignedOut: () => void }) {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const toastTimer = useRef(0);

  const notify = (text: string, bad = false) => {
    setToast({ text, bad });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };

  // Runs an API call; on an expired session drops back to the login screen.
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const r = await fn();
      if (ok) notify(ok);
      return r;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { onSignedOut(); return; }
      notify(err instanceof Error ? err.message : 'Something went wrong.', true);
    }
  };

  useEffect(() => {
    api.albums().then(r => {
      setAlbums(r.albums);
      setNotice(r.notice);
      setSelectedId(r.albums[0]?.id ?? null);
    }).catch(err => notify(err instanceof ApiError ? err.message : 'Could not load albums. Is the backend running?', true));
  }, []);

  const replaceAlbum = (a: Album) => setAlbums(list => list.map(x => (x.id === a.id ? a : x)));
  const selected = albums.find(a => a.id === selectedId) ?? null;

  return (
    <div className="adm-shell">
      <header className="adm-top">
        <div>
          <p className="adm-eyebrow">Shortbyshikhar</p>
          <h1 className="adm-h1 adm-h1--small">Albums admin</h1>
        </div>
        <div className="adm-top__actions">
          <a className="adm-btn adm-btn--ghost" href="/" target="_blank" rel="noreferrer">View site</a>
          <button
            className="adm-btn adm-btn--ghost"
            onClick={async () => { await api.logout().catch(() => {}); onSignedOut(); }}
          >
            Sign out
          </button>
        </div>
      </header>
      <p className="adm-muted adm-signed">Signed in as {user}</p>
      {notice && <p className="adm-error adm-notice" role="alert">{notice}</p>}

      <div className="adm-layout">
        <aside className="adm-albums">
          {albums.map((a, i) => (
            <div key={a.id} className={`adm-album-row${a.id === selectedId ? ' is-active' : ''}`}>
              <button className="adm-album-row__main" onClick={() => setSelectedId(a.id)}>
                <span className="adm-album-row__num">{String(i + 1).padStart(2, '0')}</span>
                <span className="adm-album-row__title">{a.title}</span>
                <span className="adm-album-row__count">{a.photos.length}</span>
              </button>
              <div className="adm-album-row__order">
                <button aria-label={`Move ${a.title} up`} disabled={i === 0}
                  onClick={async () => { const r = await run(() => api.moveAlbum(a.id, 'up')); if (r) setAlbums(r.albums); }}>↑</button>
                <button aria-label={`Move ${a.title} down`} disabled={i === albums.length - 1}
                  onClick={async () => { const r = await run(() => api.moveAlbum(a.id, 'down')); if (r) setAlbums(r.albums); }}>↓</button>
              </div>
            </div>
          ))}
          <NewAlbum onCreate={async title => {
            const r = await run(() => api.createAlbum(title), 'Album created.');
            if (r) { setAlbums(l => [...l, r.album]); setSelectedId(r.album.id); }
          }} />
        </aside>

        <main className="adm-main">
          {selected ? (
            <AlbumEditor
              key={selected.id}
              album={selected}
              run={run}
              onChange={replaceAlbum}
              onDeleted={() => {
                setAlbums(l => l.filter(a => a.id !== selected.id));
                setSelectedId(albums.find(a => a.id !== selected.id)?.id ?? null);
              }}
            />
          ) : (
            <div className="adm-card"><p className="adm-muted">Create an album to start.</p></div>
          )}
        </main>
      </div>

      {toast && <div className={`adm-toast${toast.bad ? ' is-bad' : ''}`} role="status">{toast.text}</div>}
    </div>
  );
}

function NewAlbum({ onCreate }: { onCreate: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState('');
  return (
    <form
      className="adm-new"
      onSubmit={async e => {
        e.preventDefault();
        if (!title.trim()) return;
        await onCreate(title.trim());
        setTitle('');
      }}
    >
      <input placeholder="New album title" value={title} onChange={e => setTitle(e.target.value)} maxLength={60} />
      <button className="adm-btn adm-btn--gold">Add</button>
    </form>
  );
}

type Run = <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>;

function AlbumEditor({ album, run, onChange, onDeleted }: {
  album: Album; run: Run; onChange: (a: Album) => void; onDeleted: () => void;
}) {
  const [form, setForm] = useState({
    title: album.title, category: album.category, year: album.year, description: album.description,
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = form.title !== album.title || form.category !== album.category
    || form.year !== album.year || form.description !== album.description;

  const upload = async (files: File[]) => {
    if (!files.length) return;
    if (files.length > MAX_FILES) {
      await run(() => Promise.reject(new Error(`Upload at most ${MAX_FILES} images at a time.`)));
      return;
    }
    setFailures([]);
    const failed: string[] = [];
    let added = 0;
    for (const [i, file] of files.entries()) {
      setProgress({ current: i + 1, total: files.length });
      try {
        const problem = checkFile(file);
        if (problem) throw new Error(problem);
        const r = await api.addPhoto(album.id, file);
        added += 1;
        onChange(r.album);
      } catch (err) {
        // An expired session or missing storage fails every remaining file the same way.
        if (err instanceof ApiError && (err.status === 401 || err.status === 503)) {
          await run(() => Promise.reject(err));
          failed.push(`Stopped at "${file.name}": ${err.message}`);
          break;
        }
        const reason = err instanceof Error ? err.message : 'Upload failed.';
        failed.push(reason.includes(file.name) ? reason : `"${file.name}": ${reason}`);
      }
      setFailures([...failed]);
    }
    setFailures(failed);
    setProgress(null);
    if (added) await run(() => Promise.resolve(), `${added} photo${added > 1 ? 's' : ''} added.`);
  };

  const move = async (photo: Photo, dir: -1 | 1) => {
    const ids = album.photos.map(p => p.id);
    const i = ids.indexOf(photo.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const r = await run(() => api.updateAlbum(album.id, { photoOrder: ids }));
    if (r) onChange(r.album);
  };

  return (
    <div className="adm-editor">
      <form
        className="adm-card adm-details"
        onSubmit={async e => {
          e.preventDefault();
          const r = await run(() => api.updateAlbum(album.id, form), 'Saved.');
          if (r) onChange(r.album);
        }}
      >
        <div className="adm-grid2">
          <label className="adm-field">
            <span>Title</span>
            <input value={form.title} maxLength={60} required onChange={e => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="adm-field">
            <span>Category</span>
            <input value={form.category} maxLength={40} onChange={e => setForm({ ...form, category: e.target.value })} />
          </label>
        </div>
        <label className="adm-field adm-field--year">
          <span>Year</span>
          <input value={form.year} maxLength={10} onChange={e => setForm({ ...form, year: e.target.value })} />
        </label>
        <label className="adm-field">
          <span>Description</span>
          <textarea rows={3} value={form.description} maxLength={400} onChange={e => setForm({ ...form, description: e.target.value })} />
        </label>
        <div className="adm-row">
          <button className="adm-btn adm-btn--gold" disabled={!dirty}>Save details</button>
          {confirmDelete ? (
            <>
              <button type="button" className="adm-btn adm-btn--danger"
                onClick={async () => {
                  const r = await run(() => api.deleteAlbum(album.id), 'Album deleted.');
                  if (r) onDeleted();
                }}>
                Delete album and its {album.photos.length} photos
              </button>
              <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="adm-btn adm-btn--ghost adm-push" onClick={() => setConfirmDelete(true)}>Delete album</button>
          )}
        </div>
      </form>

      <div
        className={`adm-drop${dragOver ? ' is-over' : ''}`}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); if (!progress) upload(Array.from(e.dataTransfer.files)); }}
      >
        <p role="status">{progress ? `Uploading ${progress.current} of ${progress.total}…` : 'Drop photos here, or'}</p>
        <button className="adm-btn adm-btn--gold" disabled={progress !== null} onClick={() => fileRef.current?.click()}>
          Choose photos
        </button>
        <p className="adm-muted">JPEG, PNG, WebP or AVIF · up to 50 MB each · {MAX_FILES} at a time</p>
        {failures.length > 0 && (
          <ul className="adm-failures" role="alert">
            {failures.map((f, i) => <li key={i} className="adm-error">{f}</li>)}
          </ul>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED.join(',')}
          multiple
          hidden
          onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }}
        />
      </div>

      {album.photos.length > 0 && (
        <ul className="adm-photos">
          {album.photos.map((p, i) => (
            <PhotoTile
              key={p.id}
              photo={p}
              isCover={album.coverId ? album.coverId === p.id : i === 0}
              first={i === 0}
              last={i === album.photos.length - 1}
              onMove={d => move(p, d)}
              onCover={async () => {
                const r = await run(() => api.updateAlbum(album.id, { coverId: p.id }), 'Cover set.');
                if (r) onChange(r.album);
              }}
              onReplace={async file => {
                const r = await run(async () => {
                  const problem = checkFile(file);
                  if (problem) throw new Error(problem);
                  return api.replacePhoto(album.id, p.id, file);
                }, 'Photo replaced.');
                if (r) onChange(r.album);
              }}
              onCaption={async caption => {
                const r = await run(() => api.captionPhoto(album.id, p.id, caption), 'Caption saved.');
                if (r) onChange(r.album);
              }}
              onDelete={async () => {
                const r = await run(() => api.deletePhoto(album.id, p.id), 'Photo removed.');
                if (r) onChange(r.album);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function PhotoTile({ photo, isCover, first, last, onMove, onCover, onReplace, onCaption, onDelete }: {
  photo: Photo; isCover: boolean; first: boolean; last: boolean;
  onMove: (d: -1 | 1) => void; onCover: () => void; onReplace: (f: File) => void;
  onCaption: (c: string) => void; onDelete: () => void;
}) {
  const [caption, setCaption] = useState(photo.caption);
  const [confirm, setConfirm] = useState(false);
  const replaceRef = useRef<HTMLInputElement>(null);

  return (
    <li className="adm-photo">
      <div className="adm-photo__img">
        <img src={photo.src} alt={photo.caption || ''} loading="lazy" />
        {isCover && <span className="adm-badge">Cover</span>}
      </div>
      <input
        className="adm-photo__caption"
        placeholder="Caption (optional)"
        value={caption}
        maxLength={60}
        onChange={e => setCaption(e.target.value)}
        onBlur={() => { if (caption !== photo.caption) onCaption(caption); }}
      />
      <div className="adm-photo__actions">
        <button aria-label="Move earlier" disabled={first} onClick={() => onMove(-1)}>←</button>
        <button aria-label="Move later" disabled={last} onClick={() => onMove(1)}>→</button>
        <button disabled={isCover} onClick={onCover}>Cover</button>
        <button onClick={() => replaceRef.current?.click()}>Replace</button>
        {confirm ? (
          <button className="is-danger" onClick={onDelete} onBlur={() => setConfirm(false)} autoFocus>Confirm</button>
        ) : (
          <button onClick={() => setConfirm(true)}>Delete</button>
        )}
      </div>
      <input
        ref={replaceRef}
        type="file"
        accept={ACCEPTED.join(',')}
        hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) onReplace(f); e.target.value = ''; }}
      />
    </li>
  );
}
