// The frame around a picture or video clip: a circle, a squircle, a rounded
// rectangle or a hand-drawn ring, with an optional sketchy border and shadow.
// Both renderers (SVG and canvas) draw from these paths, so they agree.

import type { Crop, DrawElement, MediaFrame } from '../types';

interface Area { x: number; y: number; width: number; height: number }

/** The part of the picture the frame goes around: the cropped area, else the whole picture (image px). */
export function frameArea(el: DrawElement, crop?: Crop): Area {
  const w = el.image?.width ?? 1, h = el.image?.height ?? 1;
  const c = crop ?? el.crop;
  if (!c) return { x: 0, y: 0, width: w, height: h };
  return { x: w * c.left, y: h * c.top, width: w * (1 - c.left - c.right), height: h * (1 - c.top - c.bottom) };
}

type P = [number, number];
const n1 = (v: number) => +v.toFixed(1);

/**
 * Points around the outline of a frame shape, starting at the left, going
 * clockwise. `open` (0..1) turns the shape into the plain rectangle, for a
 * presenter growing to fill the screen.
 */
function outline(shape: MediaFrame['shape'], a: Area, count = 72, open = 0): P[] {
  const cx = a.x + a.width / 2, cy = a.y + a.height / 2, rx = a.width / 2, ry = a.height / 2;
  if (open >= 0.999) return [[a.x, a.y], [a.x + a.width, a.y], [a.x + a.width, a.y + a.height], [a.x, a.y + a.height]];
  if (shape === 'rounded') {
    const r = Math.min(a.width, a.height) * 0.14 * (1 - open);
    const pts: P[] = [];
    const corner = (ccx: number, ccy: number, from: number) => {
      for (let i = 0; i <= 6; i++) { const t = from + (i / 6) * (Math.PI / 2); pts.push([ccx + r * Math.cos(t), ccy + r * Math.sin(t)]); }
    };
    corner(a.x + r, a.y + r, Math.PI);
    corner(a.x + a.width - r, a.y + r, -Math.PI / 2);
    corner(a.x + a.width - r, a.y + a.height - r, 0);
    corner(a.x + r, a.y + a.height - r, Math.PI / 2);
    return pts;
  }
  // a squircle is a superellipse (|x|^4 + |y|^4 = 1); a circle or ring is an ellipse.
  // A smaller exponent squares it off, down to the rectangle as it opens.
  const e = Math.max(0.03, (shape === 'squircle' ? 0.5 : 1) * (1 - open) ** 1.5);
  return Array.from({ length: count }, (_, i) => {
    const t = Math.PI + (i / count) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    return [cx + rx * Math.sign(c) * Math.abs(c) ** e, cy + ry * Math.sign(s) * Math.abs(s) ** e] as P;
  });
}

function polygon(pts: P[]): string {
  return `M${pts.map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}Z`;
}

/** A smooth closed curve through points (Catmull–Rom); `extra` points past the start make a hand-drawn overlap. */
function smooth(pts: P[], closed: boolean, extra = 0): string {
  const ps = closed ? [...pts, ...pts.slice(0, extra + 2)] : pts;
  let d = `M${n1(ps[0][0])} ${n1(ps[0][1])}`;
  const last = closed ? pts.length + extra : ps.length - 1;
  for (let i = 0; i < last; i++) {
    const p0 = i > 0 ? ps[i - 1] : closed ? pts[pts.length - 1] : ps[0], p1 = ps[i], p2 = ps[i + 1], p3 = ps[Math.min(ps.length - 1, i + 2)];
    d += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
  }
  return d;
}

/** The same element always gets the same wobble. */
function seeded(id: string, salt: number): () => number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A loop around the frame, pushed in and out a little, as a marker would draw it. */
function wobblyLoop(base: P[], a: Area, rand: () => number, amount: number, grow: number, extra: number): string {
  const cx = a.x + a.width / 2, cy = a.y + a.height / 2;
  const size = Math.min(a.width, a.height);
  // a slow wave rather than noise on every point: hands drift, they don't shake
  const k1 = rand() * 6.28, k2 = rand() * 6.28;
  const pts = base.filter((_, i) => i % 3 === 0).map(([x, y], i, all) => {
    const t = (i / all.length) * Math.PI * 2;
    const off = size * (grow + amount * (0.6 * Math.sin(2 * t + k1) + 0.4 * Math.sin(3 * t + k2)));
    const dx = x - cx, dy = y - cy, len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * off, y + (dy / len) * off] as P;
  });
  return smooth(pts, true, extra);
}

export interface FramePaths {
  /** the shape the picture is clipped to (image px) */
  clip: string;
  /** border strokes, drawn over the picture */
  borders: string[];
  /** border width in image px */
  borderWidth: number;
  /** blur and drop of the shadow, in image px, or null */
  shadow: { blur: number; drop: number } | null;
}

/**
 * Everything the renderers need to frame a picture. `state` is the moment's
 * frame: a presenter going full screen has a crop of its own, and its shape
 * opens out to the rectangle while the border and shadow fade.
 */
export function framePaths(el: DrawElement, frame: MediaFrame, state?: { crop?: Crop; frameOpen?: number }): FramePaths {
  const a = frameArea(el, state?.crop);
  const open = Math.max(0, Math.min(1, state?.frameOpen ?? 0));
  const base = outline(frame.shape, a, 72, open);
  const size = Math.min(a.width, a.height);
  const borderWidth = (frame.borderWidth / Math.max(el.scale, 1e-6)) * (1 - open);
  const visible = frame.border !== 'none' && frame.borderWidth > 0 && open < 0.98;
  let borders: string[] = [];
  if (visible && open > 0) {
    borders = [polygon(base)];
  } else if (visible) {
    if (frame.shape === 'ring') {
      // two loops that don't quite agree, the second running on past its start
      const rand = seeded(el.id, 1);
      borders = [wobblyLoop(base, a, rand, 0.008, 0.012, 1), wobblyLoop(base, a, rand, 0.01, 0.03, 3)];
    } else if (frame.sketchy) {
      borders = [wobblyLoop(base, a, seeded(el.id, 2), 0.006, 0, 2)];
    } else {
      borders = [polygon(base)];
    }
  }
  return {
    clip: polygon(base),
    borders,
    borderWidth,
    shadow: frame.shadow && open < 0.98 ? { blur: size * 0.035 * (1 - open), drop: size * 0.025 * (1 - open) } : null,
  };
}

/** The frame a presenter gets by default: a circle with a dark border and a shadow. */
export const PRESENTER_FRAME: MediaFrame = { shape: 'circle', border: '#222222', borderWidth: 5, sketchy: true, shadow: true };
