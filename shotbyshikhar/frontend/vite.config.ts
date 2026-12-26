import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ── manifest types (written by scripts/photos.mjs) ──
type Photo = { id: string; alt: string; width: number; height: number; dominant: string; widths: number[] };
type Album = { slug: string; title: string; photos: Photo[] };
type Manifest = { placeholder: boolean; hero: Photo[]; wall: Photo[]; portrait: Photo | null; albums: Album[] };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function picture(p: Photo, sizes: string, opts: { eager?: boolean; cls?: string } = {}): string {
  const set = (ext: string) => p.widths.map((w) => `/img/${p.id}-${w}.${ext} ${w}w`).join(', ');
  const mid = p.widths.find((w) => w >= 800) ?? p.widths[p.widths.length - 1];
  return `<picture${opts.cls ? ` class="${opts.cls}"` : ''}>` +
    `<source type="image/avif" srcset="${set('avif')}" sizes="${sizes}">` +
    `<img src="/img/${p.id}-${mid}.webp" srcset="${set('webp')}" sizes="${sizes}" ` +
    `width="${p.width}" height="${p.height}" alt="${esc(p.alt)}" ` +
    `loading="${opts.eager ? 'eager' : 'lazy'}" decoding="async" style="background:${p.dominant}">` +
    `</picture>`;
}

// Ivory plate shown wherever a real photograph is still missing.
const plate = (ratio: string, label = 'Photo needed') =>
  `<div class="plate" style="aspect-ratio:${ratio}" role="img" aria-label="${label}"><span>${label}</span></div>`;

// ── section builders ──
function wallHtml(m: Manifest): string {
  // Uneven rhythm: full bleed → 60% left → a pair → 60% right, repeating.
  const slots = ['full', 'left', 'pair', 'right'] as const;
  const sizesOf = { full: '100vw', pair: '(min-width: 900px) 42vw, 46vw', left: '(min-width: 900px) 56vw, 72vw', right: '(min-width: 900px) 56vw, 72vw' };
  const ratios = ['3/2', '2/3', '4/5', '3/2', '4/5', '2/3'];

  const item = (idx: number, sizes: string): string => {
    if (m.placeholder) return plate(ratios[idx % ratios.length]);
    const p = m.wall[idx];
    return `<a href="/photo/${p.id}" class="wall-link" data-photo="${p.id}">` + picture(p, sizes, { eager: idx === 0 }) + `</a>`;
  };
  const count = m.placeholder ? 12 : m.wall.length;

  let out = '';
  let i = 0, s = 0;
  while (i < count) {
    const kind = slots[s % slots.length];
    s++;
    if (kind === 'pair' && i + 1 < count) {
      out += `<div class="wall-row wall-pair">${item(i, sizesOf.pair)}${item(i + 1, sizesOf.pair)}</div>`;
      i += 2;
    } else {
      const k = kind === 'pair' ? 'full' : kind;
      out += `<div class="wall-row wall-${k}">${item(i, sizesOf[k])}</div>`;
      i += 1;
    }
  }
  return out;
}

function albumsHtml(m: Manifest): string {
  // Old seed names kept while /photos is empty, so the layout can be judged.
  const placeholderNames = ['Weddings', 'Pre-wedding', 'Portraits', 'Corporate', 'Candid', 'Aerial'];
  if (m.placeholder) {
    return placeholderNames.map((t) =>
      `<div class="album-row"><div class="album-name"><h3>${t}</h3><p class="album-count">Photos coming</p></div>${plate('4/5')}</div>`).join('');
  }
  return m.albums.filter((a) => a.photos.length > 0).map((a) => {
    const cover = a.photos[0];
    return `<a class="album-row" href="/album/${a.slug}">` +
      `<div class="album-name"><h3>${esc(a.title)}</h3><p class="album-count">${a.photos.length} photo${a.photos.length === 1 ? '' : 's'}</p></div>` +
      picture(cover, '(min-width: 900px) 30vw, 38vw') + `</a>`;
  }).join('');
}

function heroHtml(m: Manifest): string {
  if (m.placeholder || m.hero.length === 0) {
    return `<img id="hero-img" class="hero-img" alt="Photo needed" width="1200" height="1500" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1500"><rect width="1200" height="1500" fill="#F3EEDF"/></svg>')}">`;
  }
  const p = m.hero[0];
  return picture(p, '82vw', { eager: true, cls: 'hero-picture' }).replace('<img ', '<img id="hero-img" class="hero-img" fetchpriority="high" ');
}

function dataHtml(m: Manifest): string {
  const lean = (p: Photo) => ({ id: p.id, alt: p.alt, w: p.width, h: p.height, dominant: p.dominant, widths: p.widths });
  const data = {
    placeholder: m.placeholder,
    hero: m.hero.map(lean),
    wall: m.wall.map(lean),
    albums: m.albums.filter((a) => a.photos.length > 0).map((a) => ({ slug: a.slug, title: a.title, photos: a.photos.map(lean) })),
  };
  return `<script type="application/json" id="site-data">${JSON.stringify(data)}</script>`;
}

function siteHtml(): Plugin {
  const manifestPath = path.join(HERE, 'src/data/manifest.json');
  return {
    name: 'site-html',
    transformIndexHtml(html) {
      const m: Manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      return html
        .replace('<!--@hero-->', heroHtml(m))
        .replace('<!--@wall-->', wallHtml(m))
        .replace('<!--@albums-->', albumsHtml(m))
        .replace('<!--@portrait-->', m.portrait
          ? picture(m.portrait, '(min-width: 900px) 34vw, 68vw', { cls: 'about-portrait' })
          : plate('4/5', 'Portrait of Shikhar needed'))
        .replace('<!--@data-->', dataHtml(m));
    },
  };
}

export default defineConfig({
  plugins: [siteHtml()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 2048,
    rollupOptions: {
      input: {
        main: path.join(HERE, 'index.html'),
        admin: path.join(HERE, 'admin.html'),
      },
    },
  },
});
