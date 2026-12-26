import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject, type TouchEvent } from 'react';
import { clamp, FIT, TAP_SCALE, zoomAt, type View } from './zoom';

const SWIPE_PX = 50;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

interface Gesture {
  start: View;
  x: number;
  y: number;
  /** Distance between two fingers; 0 for one finger or the mouse. */
  spread: number;
}

/**
 * Zooming one photo: pinch, double tap or double click, mouse wheel, and dragging once zoomed.
 * At normal size a one-finger swipe calls `onSwipe` with +1 (next) or -1 (previous).
 */
export function useZoom(stage: RefObject<HTMLDivElement | null>, photoId: string, onSwipe: (step: number) => void) {
  const [state, setState] = useState<{ photoId: string; view: View }>({ photoId, view: FIT });
  // Another photo always opens at normal size.
  const view = state.photoId === photoId ? state.view : FIT;
  const [moving, setMoving] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const swipeFrom = useRef<number | null>(null);
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const lastTouch = useRef(0);

  const latest = useRef(view);
  useEffect(() => {
    latest.current = view;
  });

  const setView = useCallback((next: View) => {
    latest.current = next;
    setState({ photoId, view: next });
  }, [photoId]);

  const size = useCallback(() => {
    const box = stage.current?.getBoundingClientRect();
    return { width: box?.width ?? 0, height: box?.height ?? 0 };
  }, [stage]);

  const fromCentre = useCallback((x: number, y: number) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: x - box.left - box.width / 2, y: y - box.top - box.height / 2 };
  }, [stage]);

  const toggle = useCallback((point = { x: 0, y: 0 }) => {
    setView(latest.current.scale > 1 ? FIT : zoomAt(latest.current, TAP_SCALE, point, size()));
  }, [setView, size]);

  // React listens for wheel passively, and then the page behind would scroll too.
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView(zoomAt(latest.current, latest.current.scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), fromCentre(e.clientX, e.clientY), size()));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [stage, setView, fromCentre, size]);

  const onButton = (target: EventTarget) => target instanceof Element && target.closest('button') !== null;

  const begin = (touches: ArrayLike<{ clientX: number; clientY: number }>) => {
    const [a, b] = [touches[0], touches[1]];
    gesture.current = b
      ? {
          start: latest.current,
          x: (a.clientX + b.clientX) / 2,
          y: (a.clientY + b.clientY) / 2,
          spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        }
      : { start: latest.current, x: a.clientX, y: a.clientY, spread: 0 };
  };

  const move = (touches: ArrayLike<{ clientX: number; clientY: number }>) => {
    const from = gesture.current;
    if (!from) return;
    const [a, b] = [touches[0], touches[1]];
    if (from.spread && b) {
      const x = (a.clientX + b.clientX) / 2;
      const y = (a.clientY + b.clientY) / 2;
      const spread = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const zoomed = zoomAt(from.start, from.start.scale * (spread / from.spread), fromCentre(from.x, from.y), size());
      setView(clamp({ ...zoomed, x: zoomed.x + x - from.x, y: zoomed.y + y - from.y }, size()));
    } else if (!from.spread && from.start.scale > 1) {
      setView(clamp({ scale: from.start.scale, x: from.start.x + a.clientX - from.x, y: from.start.y + a.clientY - from.y }, size()));
    }
  };

  const handlers = {
    onTouchStart: (e: TouchEvent) => {
      lastTouch.current = Date.now();
      if (onButton(e.target)) return;
      swipeFrom.current = e.touches.length === 1 && latest.current.scale === 1 ? e.touches[0].clientX : null;
      begin(e.touches);
      setMoving(true);
    },
    onTouchMove: (e: TouchEvent) => move(e.touches),
    onTouchEnd: (e: TouchEvent) => {
      lastTouch.current = Date.now();
      if (e.touches?.length) {
        begin(e.touches); // one finger of a pinch lifted: carry on by dragging
        return;
      }
      setMoving(false);
      const from = gesture.current;
      gesture.current = null;
      if (!from) return;
      const { clientX: x, clientY: y = 0 } = e.changedTouches[0];
      const startX = swipeFrom.current;
      swipeFrom.current = null;
      if (startX !== null && Math.abs(x - startX) > SWIPE_PX) {
        onSwipe(x < startX ? 1 : -1);
        return;
      }
      if (from.spread || Math.hypot(x - from.x, y - from.y) > 10) return;
      const tap = lastTap.current;
      if (Date.now() - tap.at < DOUBLE_TAP_MS && Math.hypot(x - tap.x, y - tap.y) < DOUBLE_TAP_PX) {
        lastTap.current = { at: 0, x: 0, y: 0 };
        toggle(fromCentre(x, y));
      } else {
        lastTap.current = { at: Date.now(), x, y };
      }
    },
    onTouchCancel: () => {
      gesture.current = null;
      swipeFrom.current = null;
      setMoving(false);
    },
    onDoubleClick: (e: MouseEvent) => {
      // Phones may send a double click after a double tap, which was already handled.
      if (onButton(e.target) || Date.now() - lastTouch.current < 1000) return;
      toggle(fromCentre(e.clientX, e.clientY));
    },
    onMouseDown: (e: MouseEvent) => {
      if (e.button !== 0 || onButton(e.target) || latest.current.scale === 1) return;
      e.preventDefault();
      begin([e]);
      setMoving(true);
      const onMove = (m: globalThis.MouseEvent) => move([m]);
      const onUp = () => {
        gesture.current = null;
        setMoving(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
  };

  return {
    zoomed: view.scale > 1,
    toggle,
    handlers,
    style: {
      transform: view.scale > 1 ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})` : undefined,
      transition: moving ? 'none' : undefined,
    },
  };
}
