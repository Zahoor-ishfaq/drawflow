// Paints a subtitle to a small canvas that every renderer then places on the
// frame, so the live preview and both export paths show exactly the same
// picture. It uses the browser's text engine rather than the handwriting
// paths: subtitles need whatever the narration is written in, and the system
// fonts cover Chinese, Japanese, Arabic and more, which the built-in fonts don't.

import type { Project, SubtitleCue, SubtitleSettings, SubtitleWord } from '../types';
import type { RenderContext } from './renderFrame';
import { cueAt, DEFAULT_ACCENT, wordsOf } from './subtitles';
import { FONTS } from './textToPaths';

export interface SubtitleSprite {
  canvas: HTMLCanvasElement;
  /** position and size, as fractions of the frame */
  x: number;
  y: number;
  width: number;
  height: number;
  /** the picture as a data: URL, for SVG rendering */
  url(): string;
}

/** Fonts offered in the panel. Windows names first: the fallback list below covers the rest. */
export const SUBTITLE_FONTS = ['Arial', 'Inter', 'Verdana', 'Georgia', 'Times New Roman', 'Microsoft YaHei', 'SimHei', 'KaiTi', 'Caveat', 'Shadows Into Light'];

const FALLBACK = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", "Segoe UI", sans-serif';
const fontCss = (font: string, px: number) => `600 ${px}px "${font.replace(/"/g, '')}", ${FALLBACK}`;

const FRAME_MARGIN = 0.06;
const MAX_WIDTH = 0.86;
const cache = new Map<string, SubtitleSprite>();
/** word-by-word pictures change every frame while a word pops: kept apart, and fewer */
const moving = new Map<string, SubtitleSprite>();
const loaded = new Set<string>();

export function clearSubtitleSprites(): void { cache.clear(); moving.clear(); }

/** Top of the subtitle, as a fraction of the frame. On a vertical video the safe area leaves room for the apps' buttons. */
function topOf(s: SubtitleSettings, height: number, W: number, H: number): number {
  const safe = !!s.safeArea && H > W;
  const top = safe ? 0.12 : FRAME_MARGIN;
  const bottom = safe ? 0.22 : FRAME_MARGIN;
  return s.position === 'top' ? top : s.position === 'middle' ? (1 - height) / 2 : 1 - bottom - height;
}

/** Widest a subtitle may be, as a fraction of the frame. */
const maxWidth = (s: SubtitleSettings, W: number, H: number) => (s.safeArea && H > W ? 0.8 : MAX_WIDTH);

/** Load a font that isn't installed on the system (the bundled ones and the project's own). */
export async function prepareSubtitleFont(settings: SubtitleSettings | undefined, project?: Pick<Project, 'fonts'>): Promise<void> {
  const font = settings?.font;
  if (!font || loaded.has(font) || typeof document === 'undefined') return;
  const bundled = FONTS.find((f) => f.label.startsWith(font))?.url;
  const own = project?.fonts?.find((f) => f.name === font)?.data;
  const url = bundled ?? own;
  try {
    if (url) {
      const face = new FontFace(font, `url(${url})`);
      await face.load();
      document.fonts.add(face);
    }
    await document.fonts.load(`600 40px "${font}"`);
    loaded.add(font);
    clearSubtitleSprites();
  } catch { /* a font that can't load falls back to the system's */ }
}

/** Words stay whole; a character of a script without spaces is its own piece, and keeps the punctuation
 * after it, because a row must not start with a comma or a full stop. */
const CJK = '\\u2E80-\\uD7A3\\uF900-\\uFAFF\\uFF00-\\uFFEF';
const CLOSERS = ',.!?;:)\\]}\\u3001\\u3002\\uFF0C\\uFF0E\\uFF01\\uFF1F\\uFF1B\\uFF1A\\uFF09\\u300B\\u300D\\u300F\\u3011\\u3009\\u201D\\u2019\\u2026';
const TOKENS = new RegExp(`[${CJK}][${CLOSERS}]*|[^\\s${CJK}]+\\s*|\\s+`, 'g');

/** Break text into rows that fit. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const rows: string[] = [];
  for (const line of text.split('\n')) {
    let cur = '';
    for (const token of line.match(TOKENS) ?? []) {
      if (cur && ctx.measureText((cur + token).trimEnd()).width > width) { rows.push(cur.trimEnd()); cur = token.trimStart(); }
      else cur += token;
    }
    if (cur.trim()) rows.push(cur.trimEnd());
  }
  return rows;
}

export function subtitleSprite(text: string, s: SubtitleSettings, W: number, H: number): SubtitleSprite {
  const key = [W, H, s.font, s.size, s.position, s.color, s.box, s.safeArea, text].join('|');
  const hit = cache.get(key);
  if (hit) return hit;

  // sized against the short side, so vertical videos get readable text too
  const px = Math.max(8, Math.round(s.size * (Math.min(W, H) / 1080)));
  const padX = Math.round(px * 0.55), padY = Math.round(px * 0.3), lineH = Math.round(px * 1.28);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = fontCss(s.font, px);
  const rows = wrap(ctx, text, W * maxWidth(s, W, H) - padX * 2);
  const textW = Math.max(...rows.map((r) => ctx.measureText(r).width));
  canvas.width = Math.ceil(Math.min(W, textW + padX * 2));
  canvas.height = Math.ceil(rows.length * lineH + padY * 2);

  ctx.font = fontCss(s.font, px); // resizing a canvas resets it
  if (s.box) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, px * 0.28);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  rows.forEach((row, i) => {
    const x = canvas.width / 2, y = padY + lineH * (i + 0.5);
    if (!s.box) { // no band: an outline keeps the words readable on any paper
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = Math.max(2, px * 0.14);
      ctx.strokeText(row, x, y);
    }
    ctx.fillStyle = s.color;
    ctx.fillText(row, x, y);
  });

  const height = canvas.height / H;
  const y = topOf(s, height, W, H);
  let url: string | null = null;
  const sprite: SubtitleSprite = {
    canvas, x: (W - canvas.width) / 2 / W, y, width: canvas.width / W, height,
    url: () => (url ??= canvas.toDataURL('image/png')),
  };
  if (cache.size > 96) cache.delete(cache.keys().next().value as string);
  cache.set(key, sprite);
  return sprite;
}

// --- word by word ------------------------------------------------------------

const WIDE_CHAR = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/;
/** No space between two words of a script written without spaces. */
const spaced = (a: string, b: string) => !(WIDE_CHAR.test(a.slice(-1)) && WIDE_CHAR.test(b[0] ?? ''));

/**
 * A damped spring from `from` to `to`, `tau` seconds after it is let go. The
 * same moment always gives the same size, so previews and exports agree.
 */
export function spring(tau: number, from: number, to: number, damping: number, hz: number): number {
  if (tau <= 0) return from;
  const w = 2 * Math.PI * hz;
  const wd = w * Math.sqrt(1 - damping * damping);
  const decay = Math.exp(-damping * w * tau);
  return to + (from - to) * decay * (Math.cos(wd * tau) + ((damping * w) / wd) * Math.sin(wd * tau));
}

/** A key word springs to 1.18× by way of about 1.30× (one in a script without spaces: back to 1× by way of
 * about 1.12×); any other word pops to full size. */
const KEY_SCALE = 1.18;
const EMPHASIS_POP = (tau: number) => spring(tau, 0.96, KEY_SCALE, 0.19, 2.4);
const WORD_POP = (tau: number) => spring(tau, 0.8, 1, 0.3, 3);
const UNREAD_ALPHA = 0.3, UNREAD_SCALE = 0.96;

interface WordLook {
  alpha: number;
  scale: number;
  color: string;
  /** a band of the accent colour behind the word (Word Highlight) */
  band: boolean;
  /** how much of the word is filled with the accent, left to right (Karaoke), 0..1, or null */
  fill: number | null;
}

/** Dark or light text, whichever reads on this colour. */
function inkOn(color: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return '#111111';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#111111' : '#ffffff';
}

/**
 * How one word looks at time t in a caption style. A `tight` word touches its
 * neighbours with no space between (Chinese, Japanese): as a key word it pops
 * but settles back to full size, because a word resting bigger would push into
 * the characters beside it, or leave gaps that read as spaces.
 */
export function wordLook(w: SubtitleWord, t: number, s: SubtitleSettings, tight = false): WordLook {
  const accent = w.color ?? s.accent ?? DEFAULT_ACCENT;
  const style = s.style ?? 'plain';
  const tau = t - w.start;
  const said = tau >= 0, saying = said && t < w.end;
  const key = !!w.emphasis;
  const look: WordLook = { alpha: 1, scale: 1, color: s.color, band: false, fill: null };
  if (key && said) { look.color = accent; look.scale = EMPHASIS_POP(tau) - (tight ? KEY_SCALE - 1 : 0); }
  switch (style) {
    case 'highlight':
      if (saying) { look.band = true; look.color = inkOn(accent); }
      break;
    case 'pop':
      if (!said) { look.alpha = UNREAD_ALPHA; look.scale = UNREAD_SCALE; }
      else if (!key) { look.scale = WORD_POP(tau); if (saying) look.color = accent; }
      break;
    case 'karaoke':
      if (!key) look.fill = said ? Math.min(1, tau / Math.max(0.05, w.end - w.start)) : 0;
      break;
    case 'typewriter':
      look.alpha = said ? Math.min(1, tau / 0.08) : 0;
      break;
  }
  return look;
}

/** The picture of a word-by-word caption at time t. */
export function kineticSprite(cue: SubtitleCue, s: SubtitleSettings, W: number, H: number, t: number): SubtitleSprite {
  const words = wordsOf(cue);
  const joined = words.map((w, i) => i > 0 && !spaced(words[i - 1].text, w.text));
  const tight = words.map((_, i) => joined[i] || !!joined[i + 1]);
  const looks = words.map((w, i) => wordLook(w, t, s, tight[i]));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const state = looks.map((l) => `${r2(l.alpha)},${Math.round(l.scale * 1000)},${l.color},${l.band ? 1 : 0},${l.fill === null ? '' : r2(l.fill)}`).join(';');
  const key = [W, H, s.font, s.size, s.position, s.color, s.box, s.safeArea, s.style, s.accent, cue.text, state].join('|');
  const hit = moving.get(key);
  if (hit) return hit;

  const px = Math.max(8, Math.round(s.size * (Math.min(W, H) / 1080)));
  const padX = Math.round(px * 0.55), padY = Math.round(px * 0.3), lineH = Math.round(px * 1.32);
  const room = Math.round(px * 0.3); // a popping word grows past its neighbours
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = fontCss(s.font, px);
  const space = ctx.measureText(' ').width;
  const widths = words.map((w) => ctx.measureText(w.text).width);
  // a key word rests at 1.18×: it gets the room for that, so it doesn't crowd its neighbours
  const slots = words.map((w, i) => widths[i] * (w.emphasis && !tight[i] ? KEY_SCALE : 1));

  // lay the words out at their resting size, so nothing jumps while they pop
  const limit = W * maxWidth(s, W, H) - padX * 2;
  const rows: { i: number; x: number }[][] = [];
  let row: { i: number; x: number }[] = [], x = 0;
  words.forEach((_, i) => {
    const gap = row.length && !joined[i] ? space : 0;
    if (row.length && x + gap + slots[i] > limit) { rows.push(row); row = []; x = 0; }
    const at = row.length ? x + gap : 0;
    row.push({ i, x: at });
    x = at + slots[i];
  });
  if (row.length) rows.push(row);
  const rowW = rows.map((r) => (r.length ? r[r.length - 1].x + slots[r[r.length - 1].i] : 0));
  const textW = Math.max(1, ...rowW);
  canvas.width = Math.ceil(Math.min(W, textW + padX * 2 + room * 2));
  canvas.height = Math.ceil(rows.length * lineH + padY * 2 + room * 2);

  ctx.font = fontCss(s.font, px);
  if (s.box) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.beginPath();
    ctx.roundRect(room, room, canvas.width - room * 2, canvas.height - room * 2, px * 0.28);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const outline = inkOn(s.color) === '#111111' ? 'rgba(0, 0, 0, 0.85)' : 'rgba(255, 255, 255, 0.92)';
  const accent = s.accent ?? DEFAULT_ACCENT;

  // the word being said is drawn last, so it pops over its neighbours
  const order = rows.flatMap((r, ri) => r.map((c) => ({ ...c, ri }))).sort((a, b) => looks[a.i].scale - looks[b.i].scale);
  const place = (i: number, wx: number, ri: number) => {
    ctx.translate((canvas.width - rowW[ri]) / 2 + wx + slots[i] / 2, room + padY + lineH * (ri + 0.5));
    ctx.scale(looks[i].scale, looks[i].scale);
  };
  // bands first, so a band never covers the edge of the character beside it
  for (const { i, x: wx, ri } of order) {
    if (!looks[i].band || looks[i].alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha = looks[i].alpha;
    place(i, wx, ri);
    ctx.fillStyle = words[i].color ?? accent;
    ctx.beginPath();
    ctx.roundRect(-widths[i] / 2 - px * 0.18, -lineH * 0.46, widths[i] + px * 0.36, lineH * 0.92, px * 0.2);
    ctx.fill();
    ctx.restore();
  }
  for (const { i, x: wx, ri } of order) {
    const look = looks[i];
    if (look.alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha = look.alpha;
    place(i, wx, ri);
    if (!s.box && !look.band) { // no band: an outline keeps the words readable on any paper
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(2, px * 0.16);
      ctx.strokeText(words[i].text, 0, 0);
    }
    ctx.fillStyle = look.color;
    ctx.fillText(words[i].text, 0, 0);
    if (look.fill !== null && look.fill > 0) { // karaoke: the accent sweeps across the word as it is said
      ctx.beginPath();
      ctx.rect(-widths[i] / 2, -lineH / 2, widths[i] * look.fill, lineH);
      ctx.clip();
      ctx.fillStyle = words[i].color ?? accent;
      ctx.fillText(words[i].text, 0, 0);
    }
    ctx.restore();
  }

  const height = canvas.height / H;
  let url: string | null = null;
  const sprite: SubtitleSprite = {
    canvas, x: (W - canvas.width) / 2 / W, y: topOf(s, height, W, H), width: canvas.width / W, height,
    url: () => (url ??= canvas.toDataURL('image/png')),
  };
  if (moving.size > 24) moving.delete(moving.keys().next().value as string);
  moving.set(key, sprite);
  return sprite;
}

/** The picture for a subtitle at time t: the whole line, or word by word. */
export function captionSprite(cue: SubtitleCue, s: SubtitleSettings, W: number, H: number, t: number): SubtitleSprite {
  return (s.style ?? 'plain') === 'plain' ? subtitleSprite(cue.text, s, W, H) : kineticSprite(cue, s, W, H, t);
}

/** The subtitle on screen at time t, sized for a W × H frame. */
export function subtitleSpriteAt(ctx: RenderContext, t: number, W: number, H: number): SubtitleSprite | null {
  if (!ctx.subtitles) return null;
  const cue = cueAt(ctx.cues, t);
  return cue ? captionSprite(cue, ctx.subtitles, W, H, t) : null;
}
