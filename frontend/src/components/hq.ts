import { useEffect, useState } from 'react';
import { api } from '../api/client';

/**
 * The best image to show for an opened photo: the small one at once, then the HQ copy as soon
 * as it has fully loaded, so nothing flashes or goes blank in between. `hqPath` is the endpoint
 * that hands out a fresh signed link, or null when the photo has no HQ copy.
 */
export function useBestImage(small: string, hqPath: string | null): { src: string; isHq: boolean } {
  const [hq, setHq] = useState<{ path: string; url: string } | null>(null);

  useEffect(() => {
    if (!hqPath) return;
    let current = true;
    void loadHq(hqPath).then((url) => {
      if (current && url) setHq({ path: hqPath, url });
    });
    return () => {
      current = false;
    };
  }, [hqPath]);

  const isHq = hq !== null && hq.path === hqPath;
  return { src: isHq ? hq.url : small, isHq };
}

/** Links last 15 minutes; an image already in the browser's cache is reused well within that. */
const KEEP_MS = 10 * 60 * 1000;
const loaded = new Map<string, { at: number; url: Promise<string | null> }>();

/** Fetches a link and the image behind it; null if either fails (the small image stays). */
export function loadHq(hqPath: string): Promise<string | null> {
  const known = loaded.get(hqPath);
  if (known && Date.now() - known.at < KEEP_MS) return known.url;
  const url = api<{ url: string }>(hqPath)
    .then(
      ({ url: src }) =>
        new Promise<string | null>((resolve) => {
          const image = new Image();
          image.onload = () => resolve(src);
          image.onerror = () => resolve(null);
          image.src = src;
        }),
    )
    .catch(() => null)
    .then((result) => {
      if (!result) loaded.delete(hqPath); // so opening the photo again tries again
      return result;
    });
  loaded.set(hqPath, { at: Date.now(), url });
  return url;
}
