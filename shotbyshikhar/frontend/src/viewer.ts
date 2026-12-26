// Full-screen photo viewer: black ground, native horizontal scroll-snap,
// "3 of 24" count, swipe down or Back to close, one URL per album.
import type { Pic, SiteData } from './types';
import { srcsetOf } from './types';

const viewer = document.getElementById('viewer') as HTMLElement;
const track = document.getElementById('viewer-track') as HTMLElement;
const countEl = document.getElementById('viewer-count') as HTMLElement;
const closeBtn = document.getElementById('viewer-close') as HTMLButtonElement;

let open = false;
let pushed = false;          // we added a history entry for this open
let photos: Pic[] = [];
let originEl: HTMLElement | null = null;
let lastFocus: Element | null = null;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function slide(p: Pic, eager: boolean): string {
  return `<div class="viewer-slide">` +
    `<picture>` +
    `<source type="image/avif" srcset="${srcsetOf(p, 'avif')}" sizes="100vw">` +
    `<img src="/img/${p.id}-${p.widths.find((w) => w >= 1200) ?? p.widths[p.widths.length - 1]}.webp" ` +
    `srcset="${srcsetOf(p, 'webp')}" sizes="100vw" alt="${p.alt.replace(/"/g, '&quot;')}" ` +
    `width="${p.w}" height="${p.h}" loading="${eager ? 'eager' : 'lazy'}" decoding="async" ` +
    `style="background:${p.dominant}">` +
    `</picture></div>`;
}

function currentIndex(): number {
  return Math.round(track.scrollLeft / track.clientWidth);
}

function setCount() {
  countEl.textContent = `${currentIndex() + 1} of ${photos.length}`;
  // keep the neighbours of the current slide eager
  const i = currentIndex();
  track.querySelectorAll('img').forEach((img, j) => {
    if (Math.abs(j - i) <= 1) img.loading = 'eager';
  });
}

let scrollRaf = 0;
track.addEventListener('scroll', () => {
  cancelAnimationFrame(scrollRaf);
  scrollRaf = requestAnimationFrame(setCount);
}, { passive: true });

function show(list: Pic[], start: number, url: string | null, origin: HTMLElement | null) {
  photos = list;
  originEl = origin;
  lastFocus = document.activeElement;
  track.innerHTML = list.map((p, i) => slide(p, Math.abs(i - start) <= 1)).join('');

  const reveal = () => {
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    track.scrollLeft = start * track.clientWidth;
    const img = track.querySelectorAll('img')[start] as HTMLImageElement | undefined;
    if (img) img.style.viewTransitionName = 'photo';
    setCount();
    closeBtn.focus();
  };

  const originImg = origin?.querySelector('img');
  if (!reduced && originImg && document.startViewTransition) {
    originImg.style.viewTransitionName = 'photo';
    const t = document.startViewTransition(reveal);
    t.finished.finally(() => { originImg.style.viewTransitionName = ''; });
  } else {
    reveal();
  }

  if (url && location.pathname !== url) {
    history.pushState({ viewer: true }, '', url);
    pushed = true;
  }
  open = true;
}

function hide(viaHistory = false) {
  if (!open) return;
  open = false;
  const originImg = originEl?.querySelector('img');
  const current = track.querySelectorAll('img')[currentIndex()] as HTMLImageElement | undefined;

  const conceal = () => {
    viewer.hidden = true;
    document.body.style.overflow = '';
    track.innerHTML = '';
  };

  if (!reduced && originImg && current && document.startViewTransition) {
    const t = document.startViewTransition(() => {
      conceal();
      originImg.style.viewTransitionName = 'photo';
    });
    t.finished.finally(() => { originImg.style.viewTransitionName = ''; });
  } else {
    conceal();
  }

  if (pushed && !viaHistory) history.back();
  else if (!pushed && location.pathname !== '/') history.replaceState(null, '', '/');
  pushed = false;
  if (lastFocus instanceof HTMLElement) lastFocus.focus();
}

closeBtn.addEventListener('click', () => hide());
document.addEventListener('keydown', (e) => {
  if (!open) return;
  if (e.key === 'Escape') hide();
  if (e.key === 'ArrowRight') track.scrollBy({ left: track.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
  if (e.key === 'ArrowLeft') track.scrollBy({ left: -track.clientWidth, behavior: reduced ? 'auto' : 'smooth' });
});

// Swipe down to close.
let ty = 0, tx = 0;
track.addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; tx = e.touches[0].clientX; }, { passive: true });
track.addEventListener('touchend', (e) => {
  const dy = e.changedTouches[0].clientY - ty;
  const dx = e.changedTouches[0].clientX - tx;
  if (dy > 90 && Math.abs(dx) < 60) hide();
}, { passive: true });

window.addEventListener('popstate', () => { if (open) hide(true); });

export function initViewer(data: SiteData) {
  // Wall photos open as one set.
  document.querySelectorAll<HTMLAnchorElement>('.wall-link').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const i = data.wall.findIndex((p) => p.id === a.dataset.photo);
      show(data.wall, Math.max(i, 0), a.getAttribute('href'), a);
    });
  });
  // Album rows open the album.
  document.querySelectorAll<HTMLAnchorElement>('a.album-row').forEach((a) => {
    a.addEventListener('click', (e) => {
      const slug = a.getAttribute('href')?.split('/').pop();
      const album = data.albums.find((x) => x.slug === slug);
      if (!album) return;
      e.preventDefault();
      show(album.photos, 0, a.getAttribute('href'), a);
    });
  });
  // Deep links: /album/<slug> or /photo/<id> on first load.
  const [, kind, key] = location.pathname.split('/');
  if (kind === 'album' && key) {
    const album = data.albums.find((x) => x.slug === key);
    if (album) show(album.photos, 0, null, null);
    else history.replaceState(null, '', '/');
  } else if (kind === 'photo' && key) {
    const i = data.wall.findIndex((p) => p.id === key);
    if (i >= 0) show(data.wall, i, null, null);
    else history.replaceState(null, '', '/');
  }
}
