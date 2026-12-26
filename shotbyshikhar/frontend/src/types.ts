export type Pic = {
  id: string;
  alt: string;
  w: number;
  h: number;
  dominant: string;
  widths: number[];
};

export type SiteData = {
  placeholder: boolean;
  hero: Pic[];
  wall: Pic[];
  albums: { slug: string; title: string; photos: Pic[] }[];
};

export const srcsetOf = (p: Pic, ext: 'avif' | 'webp') =>
  p.widths.map((w) => `/img/${p.id}-${w}.${ext} ${w}w`).join(', ');

export const bestWidth = (p: Pic, cssPx: number): number => {
  const want = cssPx * Math.min(devicePixelRatio || 1, 2);
  return p.widths.find((w) => w >= want) ?? p.widths[p.widths.length - 1];
};
