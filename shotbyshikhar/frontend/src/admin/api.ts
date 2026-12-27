// Admin API client. Every call sends the session cookie and the x-admin-request header
// the backend requires on writes (blocks cross-site form posts).
import type { Album } from '../lib/albums';
import { prepareForUpload } from './resize';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-admin-request', '1');
  if (init.body && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 413) throw new ApiError('The photo is too large to upload.', 413);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error || `Request failed (${res.status})`, res.status);
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);
type AlbumRes = { album: Album };

export const api = {
  me: () => call<{ user: string }>('/api/admin/me'),
  login: (username: string, password: string) =>
    call<{ user: string }>('/api/admin/login', { method: 'POST', body: json({ username, password }) }),
  logout: () => call('/api/admin/logout', { method: 'POST' }),
  albums: () => call<{ albums: Album[]; notice: string | null }>('/api/admin/albums'),
  createAlbum: (title: string) => call<AlbumRes>('/api/admin/albums', { method: 'POST', body: json({ title }) }),
  updateAlbum: (id: string, patch: Partial<Pick<Album, 'title' | 'category' | 'year' | 'description' | 'coverId'>> & { photoOrder?: string[] }) =>
    call<AlbumRes>(`/api/admin/albums/${id}`, { method: 'PATCH', body: json(patch) }),
  moveAlbum: (id: string, direction: 'up' | 'down') =>
    call<{ albums: Album[] }>(`/api/admin/albums/${id}/move`, { method: 'POST', body: json({ direction }) }),
  deleteAlbum: (id: string) => call(`/api/admin/albums/${id}`, { method: 'DELETE' }),
  // One photo per request keeps each upload under Vercel's size limit.
  addPhoto: async (id: string, file: File) => {
    const fd = new FormData();
    fd.append('photos', await prepareForUpload(file));
    return call<AlbumRes>(`/api/admin/albums/${id}/photos`, { method: 'POST', body: fd });
  },
  replacePhoto: async (id: string, photoId: string, file: File) => {
    const fd = new FormData();
    fd.append('photo', await prepareForUpload(file));
    return call<AlbumRes>(`/api/admin/albums/${id}/photos/${photoId}`, { method: 'PUT', body: fd });
  },
  captionPhoto: (id: string, photoId: string, caption: string) =>
    call<AlbumRes>(`/api/admin/albums/${id}/photos/${photoId}`, { method: 'PATCH', body: json({ caption }) }),
  deletePhoto: (id: string, photoId: string) =>
    call<AlbumRes>(`/api/admin/albums/${id}/photos/${photoId}`, { method: 'DELETE' }),
};

export const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export const MAX_FILES = 20;
const MAX_BYTES = 50 * 1024 * 1024; // of the original; it is shrunk before upload

export function checkFile(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return `"${file.name}" is not a JPEG, PNG, WebP or AVIF image.`;
  if (file.size > MAX_BYTES) return `"${file.name}" is larger than 50 MB.`;
  return null;
}
