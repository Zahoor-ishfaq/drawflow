// Numbers on a chart that count up from 0 to their value. They are not paths
// of the element (a path can't change its digits): each renderer draws them
// from the letters the chart keeps, at the value they have reached. When the
// hand draws the chart, each number starts counting as the hand reaches it.

import type { ChartCounter, DrawElement } from '../types';
import { measurePaths } from './drawing';
import { exitWindow } from './timing';

/** Seconds a number takes to count up to its value. */
export const COUNT_SECONDS = 1.1;

const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

/** How far through the drawing (0..1 of the path length) the hand reaches each counter. */
function reachFractions(el: DrawElement): number[] {
  const items = el.counters?.items ?? [];
  if (el.style !== 'draw' && el.style !== 'typewriter') return items.map(() => 0);
  const n = el.paths.length;
  if (el.style === 'typewriter') return items.map((c) => (n ? c.after / n : 0));
  const m = measurePaths(el.paths);
  return items.map((c) => (m.total > 0 ? (c.after >= n ? 1 : (m.cumulative[c.after] ?? m.total) / m.total) : 0));
}

/**
 * The value each counter shows at time t: a number, or null while the hand
 * has not reached it (or has rubbed it out again). Undefined when every
 * counter shows its final value, so a still element keeps one frame object.
 */
export function counterValuesAt(el: DrawElement, t: number): (number | null)[] | undefined {
  const items = el.counters?.items;
  if (!items?.length || t < el.startTime) return undefined;
  const reach = reachFractions(el);
  const x = exitWindow(el);
  // an exit that undraws the chart takes the numbers away as it passes them
  const undraw = x && el.exit && (el.exit.kind === 'reverseDraw' || el.exit.kind === 'erase') && t >= x.start
    ? 1 - Math.min(1, (t - x.start) / (x.end - x.start))
    : null;
  let moving = false;
  const values = items.map((c, i) => {
    if (undraw !== null && undraw < reach[i]) { moving = true; return null; }
    const reachedAt = el.startTime + reach[i] * el.drawDuration;
    if (t < reachedAt) { moving = true; return null; }
    const p = Math.min(1, (t - reachedAt) / COUNT_SECONDS);
    if (p < 1) moving = true;
    return c.value * easeOut(p);
  });
  return moving ? values : undefined;
}

/** How a counter reads at a value: its prefix, the number with the value's decimals, its suffix. */
export function counterText(c: ChartCounter, v: number): string {
  const n = Math.abs(v) < 0.5 * 10 ** -c.decimals ? 0 : v;
  return `${c.prefix}${n.toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals })}${c.suffix}`;
}

const parsed = new Map<string, (string | number)[]>();
/** A glyph outline as commands and numbers (absolute M L Q C Z, as fonts give them). */
function tokens(d: string): (string | number)[] {
  let t = parsed.get(d);
  if (!t) {
    t = (d.match(/[MLQCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) ?? []).map((x) => (/[MLQCZ]/i.test(x) ? x : +x));
    if (parsed.size > 2000) parsed.clear();
    parsed.set(d, t);
  }
  return t;
}

/** One glyph outline moved to (x, y) and scaled by k. */
function placeGlyph(d: string, x: number, y: number, k: number): string {
  let out = '';
  let even = true; // numbers come in x, y pairs
  for (const tok of tokens(d)) {
    if (typeof tok === 'string') { out += tok; even = true; continue; }
    const v = even ? x + tok * k : y + tok * k;
    out += `${/[A-Z]$/i.test(out) ? '' : ' '}${v.toFixed(1)}`;
    even = !even;
  }
  return out;
}

/** The outline of a counter showing value v, in the element's own units, or '' when it shows nothing. */
export function counterPath(el: DrawElement, c: ChartCounter, v: number): string {
  const glyphs = el.counters?.glyphs;
  if (!glyphs) return '';
  const text = counterText(c, v);
  const k = c.size / 100;
  const width = [...text].reduce((w, ch) => w + (glyphs[ch]?.w ?? 0) * k, 0);
  let x = c.align === 'left' ? c.x : c.align === 'center' ? c.x - width / 2 : c.x - width;
  let d = '';
  for (const ch of text) {
    const g = glyphs[ch];
    if (!g) continue;
    if (g.d) d += placeGlyph(g.d, x, c.y, k);
    x += g.w * k;
  }
  return d;
}

/** Each counter's outline at time t (values from the frame, else the final values); hidden ones are left out. */
export function counterPaths(el: DrawElement, values: (number | null)[] | undefined): { d: string; color: string }[] {
  const items = el.counters?.items ?? [];
  const out: { d: string; color: string }[] = [];
  items.forEach((c, i) => {
    const v = values ? values[i] : c.value;
    if (v === null || v === undefined) return;
    const d = counterPath(el, c, v);
    if (d) out.push({ d, color: c.color });
  });
  return out;
}

/** The area the counters cover at their final values (local units), or null. */
export function countersBounds(el: DrawElement): { x: number; y: number; width: number; height: number } | null {
  const items = el.counters?.items;
  const glyphs = el.counters?.glyphs;
  if (!items?.length || !glyphs) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of items) {
    const k = c.size / 100;
    const w = [...counterText(c, c.value)].reduce((s, ch) => s + (glyphs[ch]?.w ?? 0) * k, 0);
    const left = c.align === 'left' ? c.x : c.align === 'center' ? c.x - w / 2 : c.x - w;
    x0 = Math.min(x0, left); x1 = Math.max(x1, left + w);
    // a line of digits stands about 0.75 of the size above the baseline
    y0 = Math.min(y0, c.y - c.size * 0.78); y1 = Math.max(y1, c.y + c.size * 0.05);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
