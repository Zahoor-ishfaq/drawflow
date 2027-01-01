// Charts the hand draws: data in, paths out. A chart element is an ordinary
// element of paths, so the hand, the timing, the camera and every renderer
// treat it like any drawing; its ChartSpec keeps the data, so it can be
// changed and drawn again. The wobble comes from a seeded random sequence:
// the same chart always comes out the same.

import type { ChartCounter, ChartCounters, ChartSeries, ChartSpec, ChartType, CustomFont } from '../types';
import { DEFAULT_FONT_ID, fontFor, type TextFont } from './textToPaths';

export const CHART_TYPES: { type: ChartType; label: string }[] = [
  { type: 'bar', label: 'Bar' },
  { type: 'line', label: 'Line' },
  { type: 'pie', label: 'Pie' },
  { type: 'donut', label: 'Donut' },
  { type: 'gauge', label: 'Gauge' },
];

/** Colours for bars, lines and slices, in order. */
export const CHART_PALETTE = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#8e5cd9', '#e9c46a', '#ff70a6', '#6a994e'];

/** What a chart element is drawn with: its paths, in drawing order, and each one's colours. */
export interface ChartArt {
  paths: string[];
  pathFills: (string | null)[];
  pathStrokes: (string | null)[];
  pathWidths: (number | null)[];
  /** numbers that count up as they are drawn (undefined when they are ordinary paths) */
  counters: ChartCounters | undefined;
}

/** A chart of each kind to start from. */
export function sampleChart(type: ChartType, ink = '#1a1a1a'): ChartSpec {
  const base = { type, width: 900, height: 560, textColor: ink, roughness: 1, fill: 'solid' as const, showValues: true, seed: Math.floor(Math.random() * 1e6) };
  switch (type) {
    case 'bar':
      return { ...base, title: 'Sales by year', labels: ['2022', '2023', '2024', '2025', '2026'], series: [{ name: 'Sales', values: [20, 35, 55, 80, 100] }] };
    case 'line':
      return { ...base, title: 'Annual retention rate', labels: ['2023', '2024', '2025', '2026'], series: [{ name: 'Cohort A', values: [32, 48, 67, 84], color: CHART_PALETTE[0] }], suffix: '%' };
    case 'pie':
      return { ...base, title: 'Where the day goes', labels: ['Work', 'Sleep', 'Family', 'Other'], series: [{ name: 'Hours', values: [9, 8, 4, 3] }] };
    case 'donut':
      return { ...base, title: 'Visitors by source', labels: ['Search', 'Social', 'Direct', 'Email'], series: [{ name: 'Visitors', values: [45, 25, 20, 10] }] };
    case 'gauge':
      return { ...base, height: 480, title: 'Goal reached', labels: ['of this year\'s target'], series: [{ name: 'Progress', values: [72] }], suffix: '%', max: 100 };
  }
}

// --- the data as text --------------------------------------------------------

/** Split one line of data: tabs (pasted from a spreadsheet), else semicolons, else commas (quotes respected). */
function cells(line: string): string[] {
  const l = line.replace(/，/g, ',').replace(/；/g, ';').replace(/：/g, ':');
  if (l.includes('\t')) return l.split('\t').map((c) => c.trim());
  if (l.includes(';')) return l.split(';').map((c) => c.trim());
  if (!l.includes(',') && /^[^:]+:[^:]+$/.test(l)) return l.split(':').map((c) => c.trim()); // "Label: 20"
  const out: string[] = [];
  let cur = '', quoted = false;
  for (const ch of l) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** A number from a cell such as "45", "45%", "$1,200" or "−3.5"; NaN when there is none. */
function numberIn(cell: string): number {
  const c = cell.replace(/[−–]/g, '-').replace(/[^0-9.\-]/g, '');
  return c && c !== '-' && c !== '.' ? Number(c) : NaN;
}

/**
 * Read chart data typed as lines of "label, value" (more values make more
 * series). A first line whose values are not numbers names the series, as in
 * a spreadsheet or a CSV file.
 */
export function parseChartData(text: string): { labels: string[]; series: ChartSeries[] } {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map(cells);
  let names: string[] = [];
  if (rows.length && rows[0].slice(1).length && rows[0].slice(1).every((c) => Number.isNaN(numberIn(c)))) {
    names = rows.shift()!.slice(1);
  }
  const width = Math.max(1, ...rows.map((r) => r.length - 1));
  const series: ChartSeries[] = Array.from({ length: width }, (_, i) => ({ name: names[i] || (width > 1 ? `Series ${i + 1}` : 'Values'), values: [] }));
  const labels: string[] = [];
  for (const r of rows) {
    labels.push(r[0]);
    for (let i = 0; i < width; i++) {
      const v = numberIn(r[i + 1] ?? '');
      series[i].values.push(Number.isFinite(v) ? v : 0);
    }
  }
  return { labels, series };
}

/** The chart's data as editable text (the reverse of parseChartData). */
export function chartDataText(spec: Pick<ChartSpec, 'labels' | 'series'>): string {
  const head = spec.series.length > 1 ? [`Label, ${spec.series.map((s) => s.name).join(', ')}`] : [];
  const quote = (s: string) => (/[,;\t]/.test(s) ? `"${s.replace(/"/g, '')}"` : s);
  return [...head, ...spec.labels.map((l, i) => [quote(l), ...spec.series.map((s) => String(s.values[i] ?? 0))].join(', '))].join('\n');
}

// --- wobbly geometry -----------------------------------------------------------

type P = [number, number];

/** A small fast random sequence from a seed. */
function random(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => +n.toFixed(1);
const pt = (p: P) => `${f(p[0])} ${f(p[1])}`;

function arcPoints(cx: number, cy: number, r: number, from: number, to: number, stepDeg = 6): P[] {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / ((stepDeg * Math.PI) / 180)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as P;
  });
}

/** Lighter or darker shade of a #rrggbb colour (amount -1 … 1). */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount);
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}`;
}

class Pen {
  readonly art: ChartArt = { paths: [], pathFills: [], pathStrokes: [], pathWidths: [], counters: undefined };
  private rand: () => number;
  constructor(private rough: number, seed: number, private line: number) { this.rand = random(seed); }

  private j(n: number): number { return (this.rand() * 2 - 1) * n * this.rough; }
  private nudge(p: P, n: number): P { return [p[0] + this.j(n), p[1] + this.j(n)]; }

  push(d: string, fill: string, stroke: string | null, width: number | null): void {
    this.art.paths.push(d);
    this.art.pathFills.push(fill);
    this.art.pathStrokes.push(stroke);
    this.art.pathWidths.push(width);
  }

  /** A hand-drawn straight line: its ends a little off, and a slight bow. */
  lineD(a: P, b: P): string {
    if (this.rough <= 0) return `M${pt(a)}L${pt(b)}`;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    const bow = this.j(Math.min(len * 0.012, 4));
    const s = this.nudge(a, 1.2), e = this.nudge(b, 1.2);
    const c1: P = [a[0] + (b[0] - a[0]) * 0.33 + nx * bow, a[1] + (b[1] - a[1]) * 0.33 + ny * bow];
    const c2: P = [a[0] + (b[0] - a[0]) * 0.67 + nx * bow * 0.8, a[1] + (b[1] - a[1]) * 0.67 + ny * bow * 0.8];
    return `M${pt(s)}C${pt(c1)} ${pt(c2)} ${pt(e)}`;
  }

  /** Straight strokes through points, each with a slight bow, as one line. */
  polylineD(points: P[]): string {
    if (this.rough <= 0) return `M${points.map(pt).join('L')}`;
    let d = `M${pt(points[0])}`;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      const bow = this.j(Math.min(len * 0.015, 4));
      const c1: P = [a[0] + (b[0] - a[0]) * 0.33 + nx * bow, a[1] + (b[1] - a[1]) * 0.33 + ny * bow];
      const c2: P = [a[0] + (b[0] - a[0]) * 0.67 + nx * bow * 0.7, a[1] + (b[1] - a[1]) * 0.67 + ny * bow * 0.7];
      d += `C${pt(c1)} ${pt(c2)} ${pt(b)}`;
    }
    return d;
  }

  /** A smooth curve through points (Catmull–Rom), each point a little off. */
  curveD(points: P[], closed = false, wobble = 1.5): string {
    const ps = this.rough > 0 ? points.map((p) => this.nudge(p, wobble)) : points;
    if (ps.length < 2) return '';
    if (closed) ps.push(ps[0], ps[1], ps[2] ?? ps[1]);
    let d = `M${pt(ps[0])}`;
    const last = closed ? ps.length - 2 : ps.length - 1;
    for (let i = 0; i < last; i++) {
      const p0 = ps[Math.max(0, i - 1)], p1 = ps[i], p2 = ps[i + 1], p3 = ps[Math.min(ps.length - 1, i + 2)];
      const c1: P = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2: P = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += `C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
    }
    return closed ? `${d}Z` : d;
  }

  /** A closed shape with wobbly edges (fillable). */
  polyD(points: P[]): string {
    const vs = points.map((p) => (this.rough > 0 ? this.nudge(p, 1.2) : p));
    let d = `M${pt(vs[0])}`;
    for (let i = 1; i <= vs.length; i++) {
      const a = vs[i - 1], b = vs[i % vs.length];
      if (this.rough <= 0) { d += `L${pt(b)}`; continue; }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const bow = this.j(Math.min(len * 0.01, 3));
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      d += `Q${pt([(a[0] + b[0]) / 2 + nx * bow, (a[1] + b[1]) / 2 + ny * bow])} ${pt(b)}`;
    }
    return `${d}Z`;
  }

  stroke(d: string, color: string, width?: number): void { this.push(d, 'none', color, width ?? this.line); }

  /**
   * Pencil shading: parallel strokes across a shape, as a hand fills it in.
   * Each stroke is its own path, so the hand draws them one by one.
   */
  hachure(poly: P[], color: string, gap: number, angle = -0.72): void {
    const cos = Math.cos(-angle), sin = Math.sin(-angle);
    const rot = poly.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as P);
    const ys = rot.map((p) => p[1]);
    const back = (x: number, y: number): P => [x * cos + y * sin, -x * sin + y * cos];
    for (let y = Math.min(...ys) + gap / 2; y < Math.max(...ys); y += gap) {
      const xs: number[] = [];
      rot.forEach((a, i) => {
        const b = rot[(i + 1) % rot.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      });
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        if (xs[k + 1] - xs[k] < gap * 0.4) continue;
        this.stroke(this.lineD(back(xs[k] + 1.5, y), back(xs[k + 1] - 1.5, y)), color, this.line * 0.75);
      }
    }
  }
}

// --- text --------------------------------------------------------------------

type Align = 'left' | 'center' | 'right';
interface Writer {
  width(text: string, size: number): number;
  /** Write text with its baseline at y. */
  write(text: string, x: number, y: number, size: number, align: Align, color: string): void;
  /**
   * Write a number: as a counter that counts up from 0 when the chart counts
   * up, else as ordinary text.
   */
  number(v: number, x: number, y: number, size: number, align: Align, color: string, prefix?: string, suffix?: string): void;
  /** The counters written so far, with the letters they need. */
  counters(): ChartCounters | undefined;
}

/** Decimals a number is shown with (as the static label shows it), at most 2. */
function decimalsOf(v: number): number {
  const s = fmt(v);
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : Math.min(2, s.length - dot - 1);
}

function writer(font: TextFont, pen: Pen, counting: boolean): Writer {
  const items: ChartCounter[] = [];
  const write: Writer['write'] = (text, x, y, size, align, color) => {
    if (!text.trim()) return;
    const w = font.getAdvanceWidth(text, size);
    const left = align === 'left' ? x : align === 'center' ? x - w / 2 : x - w;
    for (const g of font.getPaths(text, left, y, size)) {
      const d = g.toPathData(1);
      if (d) pen.push(d, color, null, Math.max(0.5, size * 0.03));
    }
  };
  return {
    width: (text, size) => font.getAdvanceWidth(text, size),
    write,
    number(v, x, y, size, align, color, prefix = '', suffix = '') {
      if (!counting) { write(`${prefix}${fmt(v)}${suffix}`, x, y, size, align, color); return; }
      items.push({ x: f(x), y: f(y), size: f(size), align, color, value: v, decimals: decimalsOf(v), prefix, suffix, after: pen.art.paths.length });
    },
    counters() {
      if (!items.length) return undefined;
      const chars = new Set('0123456789.,-');
      for (const it of items) for (const ch of `${it.prefix}${it.suffix}`) chars.add(ch);
      const glyphs: ChartCounters['glyphs'] = {};
      for (const ch of chars) {
        const w = font.getAdvanceWidth(ch, 100);
        glyphs[ch] = { d: ch.trim() ? font.getPath(ch, 0, 0, 100).toPathData(2) : '', w: +w.toFixed(2) };
      }
      return { glyphs, items };
    },
  };
}

// --- the charts ----------------------------------------------------------------

function niceStep(range: number, ticks = 4): number {
  const raw = range / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Text size when none is set: readable in a video at the chart's size. */
export function defaultChartFontSize(spec: Pick<ChartSpec, 'width' | 'height'>): number {
  return Math.round(Math.min(spec.width, spec.height * 1.6) / 24);
}

/** Draw a chart: its paths, colours and stroke widths, in drawing order. */
export async function compileChart(spec: ChartSpec, customFonts?: CustomFont[]): Promise<ChartArt> {
  const font = await fontFor(chartText(spec), spec.font ?? DEFAULT_FONT_ID, customFonts);
  const W = Math.max(120, spec.width), H = Math.max(100, spec.height);
  const fs = spec.fontSize ?? defaultChartFontSize(spec);
  const ink = spec.textColor ?? '#1a1a1a';
  const line = Math.max(1.5, fs * 0.11);
  const pen = new Pen(Math.max(0, spec.roughness), spec.seed ?? 7, line);
  const text = writer(font, pen, !!spec.countUp && spec.showValues);
  const colorOf = (i: number, s?: ChartSeries) => s?.color ?? spec.colors?.[i] ?? CHART_PALETTE[i % CHART_PALETTE.length];
  const series = spec.series.length ? spec.series : [{ name: 'Values', values: [] }];
  const n = spec.labels.length;
  const value = (v: number) => `${spec.prefix ?? ''}${fmt(v)}${spec.suffix ?? ''}`;
  const pre = spec.prefix ?? '', suf = spec.suffix ?? '';
  const done = () => { pen.art.counters = text.counters(); return pen.art; };

  let top = 0;
  if (spec.title?.trim()) {
    text.write(spec.title, W / 2, fs * 1.35, fs * 1.35, 'center', ink);
    top = fs * 2.1;
  }

  // a key, when there is more than one series
  if ((spec.type === 'bar' || spec.type === 'line') && series.length > 1) {
    const sw = fs * 0.7, gap = fs * 0.9;
    const items = series.map((s) => sw + fs * 0.35 + text.width(s.name, fs * 0.8));
    let x = W / 2 - (items.reduce((a, b) => a + b, 0) + gap * (items.length - 1)) / 2;
    const y = top + fs * 0.6;
    series.forEach((s, i) => {
      const c = colorOf(i, s);
      pen.push(pen.polyD([[x, y - sw / 2], [x + sw, y - sw / 2], [x + sw, y + sw / 2], [x, y + sw / 2]]), c, shade(c, -0.25), null);
      text.write(s.name, x + sw + fs * 0.35, y + fs * 0.28, fs * 0.8, 'left', ink);
      x += items[i] + gap;
    });
    top += fs * 1.5;
  }

  if (spec.type === 'bar' || spec.type === 'line') {
    const all = series.flatMap((s) => s.values.slice(0, n));
    const hi = Math.max(0, ...all), lo = Math.min(0, ...all);
    const step = niceStep(hi - lo || 1);
    const max = Math.ceil(hi / step) * step || step, min = Math.floor(lo / step) * step;
    const ticks = !spec.showValues;
    const tickLabels: number[] = [];
    for (let v = min; v <= max + step / 2; v += step) tickLabels.push(+v.toFixed(6));
    const left = ticks ? Math.max(...tickLabels.map((v) => text.width(value(v), fs * 0.75))) + fs * 0.7 : fs * 0.5;
    const x0 = left, x1 = W - fs * 0.5;
    const y0 = top + (spec.showValues ? fs * 1.4 : fs * 0.6), y1 = H - fs * 1.7;
    const yOf = (v: number) => y1 - ((v - min) / (max - min)) * (y1 - y0);
    const zero = yOf(0);

    // axes
    pen.stroke(pen.lineD([x0, y0 - fs * 0.3], [x0, y1]), ink);
    pen.stroke(pen.lineD([x0, zero], [x1, zero]), ink);
    if (ticks) {
      for (const v of tickLabels) {
        const y = yOf(v);
        pen.stroke(pen.lineD([x0 - fs * 0.25, y], [x0, y]), ink);
        text.write(value(v), x0 - fs * 0.4, y + fs * 0.26, fs * 0.75, 'right', ink);
      }
    }
    // labels along the bottom, smaller if they would collide
    const slot = (x1 - x0) / Math.max(1, n);
    const widest = Math.max(1, ...spec.labels.map((l) => text.width(l, fs * 0.85)));
    const lfs = Math.max(fs * 0.45, Math.min(fs * 0.85, (fs * 0.85 * slot * 0.92) / widest));
    spec.labels.forEach((l, i) => text.write(l, x0 + slot * (i + 0.5), y1 + fs * 1.15, lfs, 'center', ink));

    if (spec.type === 'bar') {
      const bw = (slot * 0.64) / series.length;
      spec.labels.forEach((_, i) => {
        series.forEach((s, k) => {
          const v = s.values[i] ?? 0;
          const c = series.length > 1 ? colorOf(k, s) : colorOf(i, undefined);
          const bx = x0 + slot * i + slot * 0.18 + bw * k;
          const yv = yOf(v);
          const box: P[] = [[bx, Math.min(yv, zero)], [bx + bw, Math.min(yv, zero)], [bx + bw, Math.max(yv, zero)], [bx, Math.max(yv, zero)]];
          if (Math.abs(yv - zero) > 0.5) {
            if (spec.fill === 'solid') pen.push(pen.polyD(box), c, shade(c, -0.3), null);
            else {
              pen.push(pen.polyD(box), 'none', c, line);
              if (spec.fill === 'hachure') pen.hachure(box, c, Math.max(fs * 0.32, 5));
            }
          }
          if (spec.showValues) text.number(v, bx + bw / 2, v >= 0 ? yv - fs * 0.35 : yv + fs * 1.05, fs * (series.length > 2 ? 0.62 : 0.85), 'center', ink, pre, suf);
        });
      });
    } else {
      series.forEach((s, k) => {
        const c = colorOf(k, s);
        const pts: P[] = spec.labels.map((_, i) => [x0 + slot * (i + 0.5), yOf(s.values[i] ?? 0)]);
        // straight strokes from point to point: a curve would swing past the values
        if (pts.length > 1) pen.stroke(pen.polylineD(pts), c, line * 1.7);
        pts.forEach((p, i) => {
          pen.push(pen.curveD(arcPoints(p[0], p[1], fs * 0.2, 0, Math.PI * 2, 45), true, 0.4), c, shade(c, -0.3), null);
          if (spec.showValues) text.number(s.values[i] ?? 0, p[0], p[1] - fs * 0.55, fs * 0.8, 'center', ink, pre, suf);
        });
      });
    }
    return done();
  }

  if (spec.type === 'pie' || spec.type === 'donut') {
    const vals = (series[0]?.values ?? []).slice(0, n).map((v) => Math.max(0, v));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const room = H - top;
    const R = Math.max(20, Math.min(W * 0.27, room * 0.38));
    const cx = W / 2, cy = top + room / 2;
    const inner = spec.type === 'donut' ? R * 0.56 : 0;
    let a = -Math.PI / 2;
    vals.forEach((v, i) => {
      if (v <= 0) return;
      const sweep = (v / total) * Math.PI * 2;
      const c = colorOf(i, undefined);
      const outer = arcPoints(cx, cy, R, a, a + sweep);
      const poly: P[] = inner ? [...outer, ...arcPoints(cx, cy, inner, a + sweep, a).slice()] : [[cx, cy], ...outer];
      if (spec.fill === 'solid') pen.push(pen.polyD(poly), c, shade(c, -0.3), null);
      else {
        pen.push(pen.polyD(poly), 'none', c, line);
        if (spec.fill === 'hachure') pen.hachure(poly, c, Math.max(fs * 0.32, 5));
      }
      // its label outside, on the side it points to
      const mid = a + sweep / 2;
      const lx = cx + Math.cos(mid) * (R + fs * 0.7), ly = cy + Math.sin(mid) * (R + fs * 0.7) + fs * 0.3;
      const name = spec.labels[i] ?? '';
      const share = Math.round((v / total) * 1000) / 10;
      const align: Align = Math.cos(mid) >= 0.15 ? 'left' : Math.cos(mid) <= -0.15 ? 'right' : 'center';
      const size = fs * 0.85;
      if (!spec.showValues) text.write(name, lx, ly, size, align, ink);
      else if (!spec.countUp) text.write(`${name} ${fmt(share)}%`, lx, ly, size, align, ink);
      else {
        // the name is drawn; the share counts up beside it, on the side away from the pie
        const head = name ? `${name} ` : '';
        const whole = text.width(`${head}${fmt(share)}%`, size), nameW = text.width(head, size);
        if (align === 'left') { text.write(head, lx, ly, size, 'left', ink); text.number(share, lx + nameW, ly, size, 'left', ink, '', '%'); }
        else if (align === 'right') { text.write(head, lx - (whole - nameW), ly, size, 'right', ink); text.number(share, lx, ly, size, 'right', ink, '', '%'); }
        else { text.write(head, lx - whole / 2, ly, size, 'left', ink); text.number(share, lx - whole / 2 + nameW, ly, size, 'left', ink, '', '%'); }
      }
      a += sweep;
    });
    if (inner && spec.showValues && series[0]?.name) text.write(series[0].name, cx, cy + fs * 0.3, fs * 0.8, 'center', ink);
    return done();
  }

  // gauge: an arc that fills to the value, the value big in the middle
  const v = series[0]?.values[0] ?? 0;
  const max = spec.max && spec.max > 0 ? spec.max : 100;
  const room = H - top;
  const R = Math.max(30, Math.min(W * 0.4, room * 0.66));
  const band = R * 0.2;
  const cx = W / 2, cy = top + R + band / 2;
  const r = R - band / 2;
  pen.stroke(pen.curveD(arcPoints(cx, cy, r, Math.PI, Math.PI * 2, 10), false, 1), '#d5d9df', band);
  const frac = Math.max(0, Math.min(1, v / max));
  if (frac > 0) pen.stroke(pen.curveD(arcPoints(cx, cy, r, Math.PI, Math.PI * (1 + frac), 10), false, 1), colorOf(0, series[0]), band);
  text.number(v, cx, cy - R * 0.12, fs * 2.2, 'center', ink, pre, suf);
  if (spec.labels[0]) text.write(spec.labels[0], cx, cy + fs * 1.0, fs * 0.85, 'center', ink);
  text.write(value(0), cx - r, cy + band / 2 + fs * 1.0, fs * 0.7, 'center', ink);
  text.write(value(max), cx + r, cy + band / 2 + fs * 1.0, fs * 0.7, 'center', ink);
  return done();
}

/** Every text a chart writes, to pick its fonts by. */
function chartText(spec: ChartSpec): string {
  return [spec.title ?? '', ...spec.labels, ...spec.series.map((s) => s.name), spec.prefix ?? '', spec.suffix ?? ''].join(' ');
}

/**
 * Characters the chart cannot draw: ones its font lacks and no font on this
 * computer supplies (Chinese labels where no Chinese font can be found, for example).
 */
export async function missingGlyphs(spec: ChartSpec, customFonts?: CustomFont[]): Promise<string> {
  const all = chartText(spec);
  const font = await fontFor(all, spec.font ?? DEFAULT_FONT_ID, customFonts);
  return [...new Set(Array.from(all).filter((ch) => ch.trim() && font.charToGlyphIndex(ch) === 0))].join('');
}
