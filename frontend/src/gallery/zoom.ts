/** The arithmetic of zooming a photo, kept free of the browser so it can be tested. */

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export const FIT: View = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 5;
export const TAP_SCALE = 2.5;

/** Never smaller than the stage, and never dragged so far that an edge leaves the stage. */
export function clamp(view: View, stage: Size): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale));
  if (scale === 1) return FIT;
  const maxX = ((scale - 1) * stage.width) / 2;
  const maxY = ((scale - 1) * stage.height) / 2;
  return {
    scale,
    x: Math.min(maxX, Math.max(-maxX, view.x)),
    y: Math.min(maxY, Math.max(-maxY, view.y)),
  };
}

/** Zooms to `scale` keeping the point under the finger still. The point is measured from the stage's centre. */
export function zoomAt(view: View, scale: number, point: { x: number; y: number }, stage: Size): View {
  const to = Math.min(MAX_SCALE, Math.max(1, scale));
  const ratio = to / view.scale;
  return clamp({ scale: to, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio }, stage);
}
