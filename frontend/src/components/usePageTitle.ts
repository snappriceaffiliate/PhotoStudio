import { useEffect } from 'react';

/** Names the browser tab while a screen is open, then puts the old name back. */
export function usePageTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => { document.title = before; };
  }, [title]);
}
