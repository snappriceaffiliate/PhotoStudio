import { describe, expect, it } from 'vitest';
import { clamp, FIT, MAX_SCALE, zoomAt } from './zoom';

const stage = { width: 400, height: 600 };

describe('zooming a photo', () => {
  it('keeps the point under the finger still', () => {
    const view = zoomAt(FIT, 2, { x: 100, y: -50 }, stage);
    expect(view).toEqual({ scale: 2, x: -100, y: 50 });
    // The same spot of the photo (100, -50 at normal size) is still at the finger.
    expect(100 * view.scale + view.x).toBe(100);
  });

  it('cannot go below normal size or past the maximum', () => {
    expect(zoomAt(FIT, 0.4, { x: 10, y: 10 }, stage)).toEqual(FIT);
    expect(zoomAt(FIT, 99, { x: 0, y: 0 }, stage).scale).toBe(MAX_SCALE);
  });

  it('cannot be dragged past the edges, and is centred at normal size', () => {
    expect(clamp({ scale: 2, x: 9999, y: -9999 }, stage)).toEqual({ scale: 2, x: 200, y: -300 });
    expect(clamp({ scale: 1, x: 50, y: 50 }, stage)).toEqual(FIT);
  });
});
