/** Opening another page starts at its top. Going back keeps the place, as the browser remembers it. */
import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router';

export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== 'POP' && !hash && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
    // Only a new page counts, not a filter or tab that changes the address of the same page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return null;
}
