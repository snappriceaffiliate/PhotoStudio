/**
 * Shared GSAP motion for the app. Everything here moves only transform and opacity, stays
 * short (under 0.4 s), and does nothing for people who turn motion off.
 */
import { useRef } from 'react';
import { useLocation } from 'react-router';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);

/** True when the visitor has not asked for less motion (and the browser can tell us). */
export function motionAllowed() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
}

/** Run `build` only when motion is allowed (and the browser can tell us). */
export function whenMotionAllowed(build: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', build);
  return () => mm.revert();
}

/**
 * Ease a screen in when the address changes: the content rises 8px and fades in, then cards
 * in a list follow one after another (at most the first eight, so long lists are not slow).
 */
export function usePageEnter<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const { pathname } = useLocation();
  useGSAP(() => whenMotionAllowed(() => {
    const el = ref.current;
    if (!el) return;
    gsap.fromTo(el, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform,opacity' });
    const cards = gsap.utils.toArray<HTMLElement>('.cards > li', el).slice(0, 8);
    if (cards.length) {
      gsap.fromTo(cards, { opacity: 0, y: 12 }, {
        opacity: 1, y: 0, duration: 0.4, stagger: 0.04, delay: 0.05, ease: 'power2.out', clearProps: 'transform,opacity',
      });
    }
  }), { scope: ref, dependencies: [pathname], revertOnUpdate: true });
  return ref;
}
