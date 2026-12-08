// Album data: served by the backend (/api/albums), edited at /admin.
// If the API is unreachable the site still renders, using blank slots from FALLBACK_ALBUMS.

export type Photo = { id: string; src: string; caption: string };
export type Album = {
  id: string;
  title: string;
  category: string;
  year: string;
  description: string;
  coverId: string | null;
  photos: Photo[];
};

const blank = (id: string, title: string, category: string, year: string, description: string): Album => ({
  id, title, category, year, description, coverId: null, photos: [],
});

export const FALLBACK_ALBUMS: Album[] = [
  blank('alb_weddings', 'Weddings', 'Ceremony', '2025', 'From the first glance to the last dance. Every vow, every quiet look in between.'),
  blank('alb_prewedding', 'Pre-Wedding', 'Couples', '2025', 'Two people, one city, golden hour. Unhurried stories before the big day.'),
  blank('alb_portraits', 'Portraits', 'People', '2024', 'Faces held still for a second, so the feeling stays for years.'),
  blank('alb_corporate', 'Corporate', 'Events', '2024', 'Launches, conferences and stages, documented with quiet precision.'),
  blank('alb_candid', 'Candid', 'Lifestyle', '2024', 'Unscripted moments, the real magic between the poses.'),
  blank('alb_aerial', 'Aerial', 'Drone', '2023', 'Scale and silence from above. The wide view that sets the scene.'),
];

export function coverOf(album: Album): string | null {
  const c = album.photos.find(p => p.id === album.coverId) ?? album.photos[0];
  return c?.src ?? null;
}

export async function fetchAlbums(signal?: AbortSignal): Promise<Album[]> {
  const res = await fetch('/api/albums', { signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`albums ${res.status}`);
  const data = (await res.json()) as { albums: Album[] };
  return data.albums;
}
