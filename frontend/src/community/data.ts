import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Picture } from '../components/Mosaic';

export interface Author { kind: 'studio' | 'person'; name: string; place: string; slug: string | null }
export interface Post {
  id: string;
  author: Author;
  text: string;
  created_at: string;
  photos: Picture[];
  likes: number;
  liked: boolean;
  comments: number;
  mine: boolean;
}
export interface Comment { id: string; author: Author; text: string; created_at: string; mine: boolean; can_delete: boolean }
export interface StudioCardData {
  name: string;
  slug: string;
  place: string;
  starting_price: number | null;
  services: string[];
  cover: string | null;
}
export interface Community {
  me: { kind: 'studio' | 'person'; name: string; can_post: boolean } | null;
  google: boolean;
  test_login: boolean;
}
export interface Feed { results: Post[]; next: string | null }

export const problem = (err: unknown) =>
  err instanceof ApiError ? Object.values(err.fields).flat().join(' ') || err.message
    : err instanceof Error && err.message && !(err instanceof TypeError) ? err.message
      : 'Something went wrong. Check your connection and try again.';

/** Who is signed in to the community, and which ways of signing in are on. */
export function useCommunity() {
  const [community, setCommunity] = useState<Community | null>(null);
  const reload = useCallback(
    () => api<Community>('/community/me').then(setCommunity).catch(() => setCommunity({ me: null, google: false, test_login: false })),
    [],
  );
  useEffect(() => { void reload(); }, [reload]);
  return { community, setCommunity, reload };
}

export function ago(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
