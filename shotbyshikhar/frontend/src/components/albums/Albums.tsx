// Albums section: V-coverflow carousel; tapping the centre album opens it with a liquid glass transition.
// The room is lit by the album in front (its cover, blurred, in black and ivory), and the album's
// name is set huge behind the cards, drifting against the swipe.
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AlbumCarousel } from './AlbumCarousel';
import { AmbientCover } from './AmbientCover';
import { Arrow } from './Arrow';
import { FALLBACK_ALBUMS, coverOf, fetchAlbums, type Album } from '../../lib/albums';
import './Albums.css';

// The detail view brings GSAP with it, so it is its own chunk, fetched in the background once the page is up.
const loadDetail = () => import('./AlbumDetail');
const AlbumDetail = lazy(() => loadDetail()
  .then((m): { default: typeof m.AlbumDetail | typeof DetailUnavailable } => ({ default: m.AlbumDetail }))
  .catch(() => ({ default: DetailUnavailable })));

/** The chunk could not be fetched (offline, or a new deploy): put the card back instead of crashing the page. */
function DetailUnavailable({ onClosed }: { onClosed: () => void }) {
  useEffect(onClosed);
  return null;
}

type OpenState = { index: number; rect: DOMRect };

export function Albums() {
  const [albums, setAlbums] = useState<Album[]>(FALLBACK_ALBUMS);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<OpenState | null>(null);
  const control = useRef<{ step: (d: number) => void } | null>(null);
  const lastOpener = useRef<HTMLElement | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const ambientRef = useRef<HTMLDivElement>(null);
  const giantRef = useRef<HTMLDivElement>(null);
  const lastFrac = useRef(NaN);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchAlbums(ctrl.signal)
      .then(list => { if (list.length) setAlbums(list); })
      .catch(() => { /* API offline: keep the blank-slot fallback */ });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { loadDetail().catch(() => { /* retried when an album is opened */ }); }, 4500);
    return () => clearTimeout(t);
  }, []);

  const album = albums[active] ?? albums[0];
  const cover = album ? coverOf(album) : null;
  const total = albums.reduce((s, a) => s + a.photos.length, 0);

  return (
    <section id="gallery" ref={sectionRef} className="albums-section">
      <div ref={ambientRef} className="albums-ambient" aria-hidden="true">
        {cover && <AmbientCover src={cover} />}
      </div>
      <div className="albums-glow" aria-hidden="true" />

      <header className="albums-header">
        <h2 className="albums-title">Albums</h2>
        <p className="albums-meta">
          {albums.length} stories, {total} frames
        </p>
      </header>

      <div className="albums-stage-wrap">
        {album && (
          <div ref={giantRef} className="albums-giant" aria-hidden="true">
            <span key={album.id} style={{ '--len': album.title.length } as React.CSSProperties}>{album.title}</span>
          </div>
        )}
        <AlbumCarousel
          albums={albums}
          hiddenIndex={open?.index ?? null}
          controlRef={control}
          depthBlur
          onActiveChange={setActive}
          onFrame={pos => {
            // fractional drag offset drives the parallax of background layers
            const frac = pos - Math.round(pos);
            const q = Math.round(frac * 1000) / 1000;
            if (q === lastFrac.current) return;
            lastFrac.current = q;
            if (ambientRef.current) ambientRef.current.style.transform = `translate3d(${(-60 * q).toFixed(1)}px,0,0)`;
            if (giantRef.current) giantRef.current.style.transform = `translate3d(${(160 * q).toFixed(1)}px,0,0)`;
          }}
          onOpen={(index, el) => {
            lastOpener.current = el;
            const face = el.querySelector('.ac-card__face') ?? el;
            setOpen({ index, rect: face.getBoundingClientRect() });
          }}
        />
      </div>

      {album && (
        <div className="albums-caption" aria-live="polite">
          <button className="albums-arrow" aria-label="Previous album" onClick={() => control.current?.step(-1)}>
            <Arrow dir="left" />
          </button>
          <div className="albums-caption__text" key={album.id}>
            <h3 className="sr-only">{album.title}</h3>
            <p>
              {album.category}, {album.year}. {album.photos.length} {album.photos.length === 1 ? 'frame' : 'frames'}
            </p>
          </div>
          <button className="albums-arrow" aria-label="Next album" onClick={() => control.current?.step(1)}>
            <Arrow dir="right" />
          </button>
        </div>
      )}

      <div className="albums-ticks" aria-hidden="true">
        {albums.map((a, i) => (
          <span key={a.id} className={i === active ? 'is-active' : ''} />
        ))}
      </div>

      {open && albums[open.index] && (
        <Suspense fallback={null}>
          <AlbumDetail
            album={albums[open.index]}
            index={open.index}
            total={albums.length}
            originRect={open.rect}
            onClosed={() => {
              setOpen(null);
              lastOpener.current?.closest<HTMLElement>('.ac-stage')?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      )}
    </section>
  );
}
