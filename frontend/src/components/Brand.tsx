/**
 * Brand mark and shared icons. The mark is a camera viewfinder: four corner brackets that snap
 * onto a warm dot, the moment a photo is in focus and picked. On screen it plays once when it
 * appears and again on hover (GSAP), and stays still for people who turn motion off.
 * The files for print, web and social media are in brand/ at the repo root.
 * Product name lives in one place: BRAND_NAME.
 */
import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { whenMotionAllowed } from './motion';

gsap.registerPlugin(useGSAP);

export const BRAND_NAME = 'PickSnap';

/** Where studios reach PickSnap for help, billing questions and feedback. */
export const CONTACT_EMAIL = 'contact@picksnap.in';

const TAUPE = '#a3806a';
// Each bracket and the direction it slides in from.
const CORNERS: { d: string; x: number; y: number }[] = [
  { d: 'M10 28V16a6 6 0 0 1 6-6h12', x: -9, y: -9 },
  { d: 'M52 10h12a6 6 0 0 1 6 6v12', x: 9, y: -9 },
  { d: 'M70 52v12a6 6 0 0 1-6 6H52', x: 9, y: 9 },
  { d: 'M28 70H16a6 6 0 0 1-6-6V52', x: -9, y: 9 },
];

function MarkShapes() {
  return (
    <>
      <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        {CORNERS.map((c) => <path key={c.d} className="mark-corner" d={c.d} />)}
      </g>
      <circle className="mark-dot" cx="40" cy="40" r="11" fill={TAUPE} />
    </>
  );
}

/** Snap the brackets in and pop the dot: on first show, and on hover of the logo. */
function useSnap(animate: boolean) {
  const scope = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    if (!animate) return;
    return whenMotionAllowed(() => {
      const corners = gsap.utils.toArray<SVGPathElement>('.mark-corner', scope.current);
      const dot = scope.current?.querySelector('.mark-dot');
      const tl = gsap.timeline({ defaults: { ease: 'power3.inOut' } });
      tl.from(corners, { x: (i) => CORNERS[i].x, y: (i) => CORNERS[i].y, opacity: 0, duration: 0.6, stagger: 0.04 })
        .from(dot ?? [], { scale: 0, transformOrigin: '50% 50%', duration: 0.4, ease: 'back.out(3)' }, '-=0.2');
      const replay = () => { if (!tl.isActive()) tl.restart(); };
      const host = scope.current?.closest('a, .logo') ?? scope.current;
      host?.addEventListener('mouseenter', replay);
      return () => host?.removeEventListener('mouseenter', replay);
    });
  }, { scope, dependencies: [animate] });
  return scope;
}

export function LogoMark({ size = 32, animate = false }: { size?: number; animate?: boolean }) {
  const scope = useSnap(animate);
  return (
    <span ref={scope} className="logo-mark" style={{ display: 'inline-flex' }}>
      <svg width={size} height={size} viewBox="6 6 68 68" aria-hidden="true" focusable="false">
        <MarkShapes />
      </svg>
    </span>
  );
}

/** The mark and the name on one line; `size` is the mark's height. */
export function Logo({ size = 32, withName = true, animate = true, onDark = false }:
  { size?: number; withName?: boolean; animate?: boolean; onDark?: boolean }) {
  return (
    <span className={onDark ? 'logo on-dark' : 'logo'} {...(withName ? { role: 'img', 'aria-label': BRAND_NAME } : {})}>
      <LogoMark size={size} animate={animate} />
      {withName && (
        <span className="logo-word" aria-hidden="true" style={{ fontSize: Math.round(size * 0.82) }}>
          pick<em>snap</em>
        </span>
      )}
    </span>
  );
}

export function HeartIcon({ filled = false, size = 22 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1Z"
        fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
      />
    </svg>
  );
}

export function PhotosIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="15" height="13" rx="2" />
      <path d="M6 18l4-5 3 3.5 2-2.5 3 4" />
      <circle cx="13.5" cy="9" r="1.4" />
      <path d="M21 8v11a2 2 0 0 1-2 2H7" />
    </svg>
  );
}
