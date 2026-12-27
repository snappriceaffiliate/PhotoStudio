/** Light, colour and skin settings, applied to pixels. The same code makes the screen preview,
 * the client's pages and the print files, so all three match. */
import type { Look, LookPreset } from './types';

export const NEUTRAL: Look = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, warmth: 0, saturation: 0, skin: 0, vignette: 0, auto: 0 };
const look = (values: Partial<Look>): Look => ({ ...NEUTRAL, ...values });

export const LOOKS: LookPreset[] = [
  { id: 'natural', name: 'Natural clean', data: look({ auto: 70, saturation: 4, skin: 15 }) },
  { id: 'warm', name: 'Warm wedding', data: look({ auto: 70, warmth: 18, saturation: 8, contrast: 8, skin: 20 }) },
  { id: 'airy', name: 'Bright and airy', data: look({ auto: 80, exposure: 18, shadows: 25, contrast: -10, saturation: -6, skin: 20 }) },
  { id: 'rich', name: 'Rich colour', data: look({ auto: 70, contrast: 22, saturation: 18, shadows: -6, skin: 10 }) },
  { id: 'soft', name: 'Soft skin', data: look({ auto: 70, skin: 55, highlights: -12, warmth: 5 }) },
  { id: 'evening', name: 'Evening glow', data: look({ auto: 60, exposure: 8, shadows: 22, highlights: -25, warmth: 12, vignette: 25, skin: 15 }) },
  { id: 'mono', name: 'Black and white', data: look({ auto: 80, saturation: -100, contrast: 20, skin: 15 }) },
  { id: 'original', name: 'As shot', data: NEUTRAL },
];

export const SLIDERS: { key: keyof Look; label: string; min: number }[] = [
  { key: 'auto', label: 'Auto light', min: 0 },
  { key: 'exposure', label: 'Brightness', min: -100 },
  { key: 'contrast', label: 'Contrast', min: -100 },
  { key: 'highlights', label: 'Highlights', min: -100 },
  { key: 'shadows', label: 'Shadows', min: -100 },
  { key: 'warmth', label: 'Warmth', min: -100 },
  { key: 'saturation', label: 'Colour', min: -100 },
  { key: 'skin', label: 'Skin smoothing', min: 0 },
  { key: 'vignette', label: 'Darken edges', min: 0 },
];

/** What automatic light would do at full strength. */
export interface AutoLight { lift: number; black: number; white: number; red: number; blue: number }
export const NO_AUTO: AutoLight = { lift: 0, black: 0, white: 1, red: 1, blue: 1 };

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** Reads a small copy of the photo. Every correction is limited, so a lamp-lit evening or a red
 * mandap stays what it is instead of being pulled to an average. */
export function measureLight(data: Uint8ClampedArray): AutoLight {
  const histogram = new Uint32Array(256);
  let count = 0, sum = 0, red = 0, green = 0, blue = 0, grey = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    histogram[y | 0]++;
    sum += y;
    count++;
    // Only pixels that are nearly grey say anything about the colour of the light.
    if (y > 50 && y < 235 && Math.max(r, g, b) - Math.min(r, g, b) < 40) { red += r; green += g; blue += b; grey++; }
  }
  if (!count) return NO_AUTO;
  const at = (share: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) { seen += histogram[v]; if (seen >= count * share) return v / 255; }
    return 1;
  };
  const mean = clamp(sum / count / 255, 0.02, 0.98);
  const enough = grey > count * 0.04;
  return {
    lift: clamp(Math.log2(Math.log(mean) / Math.log(0.45)) * 0.6, -0.25, 0.55),
    black: Math.min(at(0.005), 0.08),
    white: Math.max(at(0.995), 0.86),
    red: enough ? clamp(Math.sqrt(green / red), 0.94, 1.06) : 1,
    blue: enough ? clamp(Math.sqrt(green / blue), 0.94, 1.06) : 1,
  };
}

/** Brightness curve for one colour channel (0 to 1 in, 0 to 255 out). */
export function toneCurve(l: Look, auto: AutoLight, channel: 'red' | 'green' | 'blue'): Float32Array {
  const strength = l.auto / 100;
  const black = auto.black * strength;
  const white = 1 - (1 - auto.white) * strength;
  const power = 2 ** -(auto.lift * strength + (l.exposure / 100) * 0.9);
  const warm = l.warmth / 100;
  const gain = channel === 'red' ? (1 + (auto.red - 1) * strength) * (1 + warm * 0.12)
    : channel === 'blue' ? (1 + (auto.blue - 1) * strength) * (1 - warm * 0.16)
      : 1 + warm * 0.015;
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let v = clamp((i / 255 - black) / (white - black), 0, 1);
    v = v ** power;
    v += 0.4 * (l.contrast / 100) * (v - 0.5) * 4 * v * (1 - v);
    v += (l.shadows / 100) * v * (1 - v) ** 2;
    v += (l.highlights / 100) * v * v * (1 - v);
    curve[i] = clamp(v * gain, 0, 1) * 255;
  }
  return curve;
}

/** 0 to 1: how much a pixel looks like skin, from its colour and not its brightness, so it
 * works from fair to dark skin. */
export function skinness(r: number, g: number, b: number): number {
  const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
  const ramp = (v: number, low: number, high: number, soft: number) => clamp(Math.min((v - low) / soft, (high - v) / soft), 0, 1);
  return ramp(cb, 76, 130, 8) * ramp(cr, 131, 174, 6);
}

export interface Area { x: number; y: number; width: number; height: number }

export function isNeutral(l: Look): boolean {
  return Object.values(l).every((v) => v === 0);
}

/** Changes `pixels` in place. `blurred` is a soft copy of the same size, needed for skin smoothing. */
export function applyLook(pixels: ImageData, l: Look, auto: AutoLight, blurred?: ImageData, edge?: Area): void {
  const { data, width, height } = pixels;
  const red = toneCurve(l, auto, 'red'), green = toneCurve(l, auto, 'green'), blue = toneCurve(l, auto, 'blue');
  const saturation = 1 + l.saturation / 100;
  const skin = blurred ? (l.skin / 100) * 0.85 : 0;
  const soft = blurred?.data;
  const area = edge ?? { x: 0, y: 0, width, height };
  const dark = (l.vignette / 100) * 0.6;
  for (let y = 0, i = 0; y < height; y++) {
    const dy = ((y - area.y) / area.height - 0.5) * 2;
    for (let x = 0; x < width; x++, i += 4) {
      let r = data[i], g = data[i + 1], b = data[i + 2];
      if (soft) {
        const s = skinness(r, g, b);
        if (s > 0) {
          const br = soft[i], bg = soft[i + 1], bb = soft[i + 2];
          // Strong differences are eyes, hair and jewellery: leave those sharp.
          const difference = Math.max(Math.abs(br - r), Math.abs(bg - g), Math.abs(bb - b));
          const mix = skin * s * clamp((34 - difference) / 18, 0, 1);
          r += (br - r) * mix; g += (bg - g) * mix; b += (bb - b) * mix;
        }
      }
      r = red[r | 0]; g = green[g | 0]; b = blue[b | 0];
      if (saturation !== 1) {
        const grey = 0.299 * r + 0.587 * g + 0.114 * b;
        r = grey + (r - grey) * saturation; g = grey + (g - grey) * saturation; b = grey + (b - grey) * saturation;
      }
      if (dark) {
        const dx = ((x - area.x) / area.width - 0.5) * 2;
        const far = clamp((dx * dx + dy * dy - 0.5) / 1.5, 0, 1);
        const keep = 1 - dark * far;
        r *= keep; g *= keep; b *= keep;
      }
      data[i] = r; data[i + 1] = g; data[i + 2] = b;
    }
  }
}
