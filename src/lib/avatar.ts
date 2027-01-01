// A talking avatar: a cartoon head and shoulders drawn as paths, whose mouth
// opens with the loudness of a lane (the voice) and who blinks now and then.
// Its art is a pure function of its AvatarSpec, and its face at time t a pure
// function of t and the audio, so the live board and every export agree.

import type { AudioClip, AudioLaneKind, AvatarSpec, DrawElement, VoiceLevels } from '../types';
import { getSource } from '../store/audioSources';

/** The art's own size: a 400 x 400 square, the head in the middle. */
export const AVATAR_SIZE = 400;

export const AVATAR_HAIRS: AvatarSpec['hair'][] = ['short', 'long', 'curly', 'bun', 'none'];
export const AVATAR_SKINS = ['#ffdbc2', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'];
export const AVATAR_HAIR_COLORS = ['#2b1d14', '#5a3825', '#a0522d', '#d9a441', '#b0b0b0', '#c0392b'];
export const AVATAR_SHIRTS = ['#3a7bd5', '#13a89e', '#e4572e', '#7b5ea7', '#2f3e46', '#f2b134'];
export const AVATAR_BACKDROPS = ['#e8f1ff', '#fff1d6', '#e6f6ec', '#fde4ec', '#f0f0f0', 'none'];

export const DEFAULT_AVATAR: AvatarSpec = {
  hair: 'short', skin: AVATAR_SKINS[1], hairColor: AVATAR_HAIR_COLORS[0], shirt: AVATAR_SHIRTS[0], backdrop: AVATAR_BACKDROPS[0],
};

const INK = '#2b2b2b';

/** A colour mixed toward black (amount 0..1). */
function darker(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return INK;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(v * (1 - amount)).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

const f = (v: number) => +v.toFixed(2);
function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;
}

// the face: where the parts that move are
const EYE_Y = 178, EYE_L = 172, EYE_R = 228;
const MOUTH_Y = 233;

/** An eye, closed by `blink` (0 open … 1 shut). */
export function eyePath(cx: number, blink: number): string {
  return ellipse(cx, EYE_Y + blink * 2, 8, Math.max(1.2, 11 * (1 - blink)));
}

/** The glint in an eye; gone while it is shut. */
function glintPath(cx: number, blink: number): string {
  return blink > 0.4 ? '' : ellipse(cx + 3, EYE_Y - 4, 2.6, 2.6);
}

/** An eyebrow, lifted a little (0..1) while it talks. */
function browPath(side: -1 | 1, lift: number): string {
  const x0 = 200 + side * 18, x1 = 200 + side * 50, y = 146 - lift * 4;
  return `M${f(x0)} ${f(y - 1)}Q${f(200 + side * 34)} ${f(y - 9)} ${f(x1)} ${f(y + 1)}`;
}

/** The mouth, from a closed smile (0) to wide open (1). */
export function mouthPath(open: number): string {
  const o = Math.min(1, Math.max(0, open));
  const half = 24 - 5 * o;
  const top = MOUTH_Y + 9 * (1 - o) - 7 * o;
  const bottom = MOUTH_Y + 17 + 30 * o;
  return `M${f(200 - half)} ${MOUTH_Y}Q200 ${f(top)} ${f(200 + half)} ${MOUTH_Y}Q200 ${f(bottom)} ${f(200 - half)} ${MOUTH_Y}Z`;
}

export interface AvatarArt {
  paths: string[];
  fills: (string | null)[];
  strokes: (string | null)[];
  widths: (number | null)[];
  /** which paths move: the mouth, the eyes, their glints and the eyebrows */
  parts: { mouth: number; eyes: [number, number]; glints: [number, number]; brows: [number, number] };
}

const artCache = new Map<string, AvatarArt>();

/** The avatar's paths and colours, in a 400 x 400 square. */
export function avatarArt(spec: AvatarSpec): AvatarArt {
  const key = JSON.stringify([spec.hair, spec.skin, spec.hairColor, spec.shirt, spec.backdrop, !!spec.glasses]);
  const hit = artCache.get(key);
  if (hit) return hit;
  const paths: string[] = [], fills: (string | null)[] = [], strokes: (string | null)[] = [], widths: (number | null)[] = [];
  const add = (d: string, fill: string, stroke: string = INK, width = 3) => {
    paths.push(d); fills.push(fill); strokes.push(stroke); widths.push(width);
    return paths.length - 1;
  };
  const skinLine = darker(spec.skin, 0.35);
  const hairLine = darker(spec.hairColor, 0.3);

  if (spec.backdrop !== 'none') add(ellipse(200, 200, 196, 196), spec.backdrop, 'none', 0);
  // hair that falls behind the head
  if (spec.hair === 'long') add('M118 186C108 96 156 70 200 70C244 70 292 96 282 186L292 300C262 314 138 314 108 300Z', spec.hairColor, hairLine);
  if (spec.hair === 'bun') add(ellipse(200, 74, 32, 30), spec.hairColor, hairLine);
  add('M178 246L178 300Q200 314 222 300L222 246Z', darker(spec.skin, 0.08), skinLine);
  // shoulders, their lower edge on the circle
  add('M53.3 330C80 300 130 292 200 292C270 292 320 300 346.7 330A196 196 0 0 1 53.3 330Z', spec.shirt, darker(spec.shirt, 0.35));
  add('M180 294L200 324L220 294', 'none', darker(spec.shirt, 0.35), 3);
  add(ellipse(128, 184, 12, 18), spec.skin, skinLine);
  add(ellipse(272, 184, 12, 18), spec.skin, skinLine);
  add(ellipse(200, 175, 72, 84), spec.skin, skinLine);
  // hair over the forehead
  if (spec.hair === 'short' || spec.hair === 'long' || spec.hair === 'bun') {
    add('M126 176C118 104 160 80 200 80C244 80 284 104 274 176C266 140 236 116 192 122C160 128 138 148 126 176Z', spec.hairColor, hairLine);
  } else if (spec.hair === 'curly') {
    add('M122 182Q106 152 126 130Q120 100 152 92Q170 68 200 80Q230 68 248 92Q280 100 274 130Q294 152 278 182C268 150 240 128 200 126C160 128 132 150 122 182Z', spec.hairColor, hairLine);
  }
  const browL = add(browPath(-1, 0), 'none', hairLine, 5);
  const browR = add(browPath(1, 0), 'none', hairLine, 5);
  const eyeL = add(eyePath(EYE_L, 0), INK, INK, 1);
  const eyeR = add(eyePath(EYE_R, 0), INK, INK, 1);
  const glintL = add(glintPath(EYE_L, 0), '#ffffff', 'none', 0);
  const glintR = add(glintPath(EYE_R, 0), '#ffffff', 'none', 0);
  add('M200 190Q193 207 203 211', 'none', skinLine, 3.5);
  add(ellipse(156, 214, 12, 9), 'rgba(255,110,110,0.28)', 'none', 0);
  add(ellipse(244, 214, 12, 9), 'rgba(255,110,110,0.28)', 'none', 0);
  const mouth = add(mouthPath(0), '#7a2630', INK, 3);
  if (spec.glasses) {
    add(`${ellipse(EYE_L, EYE_Y, 22, 19)}${ellipse(EYE_R, EYE_Y, 22, 19)}M194 176Q200 171 206 176M150 174L128 168M250 174L272 168`, 'none', INK, 4);
  }
  const art: AvatarArt = { paths, fills, strokes, widths, parts: { mouth, eyes: [eyeL, eyeR], glints: [glintL, glintR], brows: [browL, browR] } };
  if (artCache.size > 64) artCache.clear();
  artCache.set(key, art);
  return art;
}

/** What an element made from this spec has: its paths and their colours. */
export function avatarElementPatch(spec: AvatarSpec): Pick<DrawElement, 'avatar' | 'paths' | 'pathFills' | 'pathStrokes' | 'pathWidths' | 'fillColor' | 'strokeColor' | 'fillAfterDraw'> {
  const art = avatarArt(spec);
  return {
    avatar: spec, paths: art.paths, pathFills: art.fills, pathStrokes: art.strokes, pathWidths: art.widths,
    fillColor: 'none', strokeColor: INK, fillAfterDraw: true,
  };
}

// ---------------------------------------------------------------------------
// Loudness
// ---------------------------------------------------------------------------

/** Loudness values a second. */
export const TALK_RATE = 50;

const rmsCache = new WeakMap<AudioBuffer, Float32Array>();

/** A buffer's loudness (RMS) at TALK_RATE values a second. */
function rmsTrack(buf: AudioBuffer): Float32Array {
  const hit = rmsCache.get(buf);
  if (hit) return hit;
  const win = Math.max(1, Math.round(buf.sampleRate / TALK_RATE));
  const n = Math.ceil(buf.length / win);
  const out = new Float32Array(n);
  const chans = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) {
    const a = i * win, b = Math.min(buf.length, a + win);
    let s = 0;
    for (let j = a; j < b; j++) {
      let v = 0;
      for (const ch of chans) v += ch[j];
      v /= chans.length;
      s += v * v;
    }
    out[i] = Math.sqrt(s / Math.max(1, b - a));
  }
  rmsCache.set(buf, out);
  return out;
}

const levelCache = new Map<string, VoiceLevels>();

/**
 * How loud a lane is over the timeline, 0..1: quiet speech barely opens the
 * mouth, the loud end of it opens it fully. Null when the lane has no sound
 * (or its audio is not loaded yet).
 */
export function voiceLevels(clips: AudioClip[], lane: AudioLaneKind = 'voice'): VoiceLevels | null {
  const use = clips.filter((c) => c.lane === lane && !c.muted && c.duration > 0 && c.volume > 0);
  const loaded = use.filter((c) => getSource(c.sourceId));
  if (!loaded.length) return null;
  const key = lane + '|' + loaded.map((c) => [c.sourceId, c.startTime, c.offset, c.duration, c.volume, c.fadeIn, c.fadeOut].join(',')).join(';');
  const hit = levelCache.get(key);
  if (hit) return hit;
  const R = TALK_RATE;
  const end = Math.max(...loaded.map((c) => c.startTime + c.duration));
  const n = Math.ceil(end * R) + 1;
  const values = new Float32Array(n);
  for (const c of loaded) {
    const track = rmsTrack(getSource(c.sourceId)!.buffer);
    const i0 = Math.max(0, Math.floor(c.startTime * R)), i1 = Math.min(n, Math.ceil((c.startTime + c.duration) * R));
    for (let i = i0; i < i1; i++) {
      const local = i / R - c.startTime;
      const k = Math.floor((c.offset + local) * R);
      if (k < 0 || k >= track.length) continue;
      let g = c.volume;
      if (c.fadeIn > 0 && local < c.fadeIn) g *= Math.max(0, local / c.fadeIn);
      const left = c.duration - local;
      if (c.fadeOut > 0 && left < c.fadeOut) g *= Math.max(0, left / c.fadeOut);
      values[i] = Math.max(values[i], track[k] * g);
    }
  }
  // the loud end of the speech (its 90th percentile) opens the mouth fully
  const heard = Array.from(values).filter((v) => v > 1e-4).sort((a, b) => a - b);
  const ref = heard.length ? Math.max(heard[Math.floor(heard.length * 0.9)], 1e-4) : 1;
  for (let i = 0; i < n; i++) {
    const v = values[i] / ref;
    values[i] = v < 0.12 ? 0 : Math.min(1, (v - 0.12) / 0.88);
  }
  const levels = { rate: R, values };
  if (levelCache.size > 16) levelCache.clear();
  levelCache.set(key, levels);
  return levels;
}

/** How open the mouth is at t (0..1): it opens at once and closes over about a tenth of a second. */
export function mouthOpenAt(levels: VoiceLevels | undefined, t: number): number {
  if (!levels || t < 0) return 0;
  const i = Math.floor(t * levels.rate);
  let open = 0;
  for (let k = 0; k < 6; k++) {
    const v = levels.values[i - k];
    if (v) open = Math.max(open, v * (1 - k * 0.16));
  }
  return open;
}

/** A number 0..1 from a string (the same each time). */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10007) / 10007;
}

const BLINK_EVERY = 4.2, BLINK_SECONDS = 0.18;

/** How shut its eyes are at t (0..1): a blink every few seconds, at times of its own. */
export function blinkAt(id: string, t: number): number {
  if (t < 0) return 0;
  const k = Math.floor(t / BLINK_EVERY);
  const at = k * BLINK_EVERY + 0.4 + hash01(`${id}:${k}`) * (BLINK_EVERY - 1.2);
  const x = (t - at) / BLINK_SECONDS;
  return x < 0 || x > 1 ? 0 : 1 - Math.abs(2 * x - 1);
}

/** The paths of an avatar's face that differ from its art at time t (by path index), or undefined. */
export function avatarFaceAt(el: DrawElement, t: number): Record<number, string> | undefined {
  if (!el.avatar) return undefined;
  const art = avatarArt(el.avatar);
  if (art.paths.length !== el.paths.length) return undefined;
  // in steps, so a long video only ever needs a few dozen shapes
  const open = Math.round(mouthOpenAt(el.talk, t - el.startTime >= 0 ? t : -1) * 16) / 16;
  const blink = Math.round(blinkAt(el.id, t - el.startTime) * 8) / 8;
  if (open === 0 && blink === 0) return undefined;
  const { mouth, eyes, glints, brows } = art.parts;
  const out: Record<number, string> = {};
  if (open > 0) {
    out[mouth] = mouthPath(open);
    out[brows[0]] = browPath(-1, open);
    out[brows[1]] = browPath(1, open);
  }
  if (blink > 0) {
    out[eyes[0]] = eyePath(EYE_L, blink);
    out[eyes[1]] = eyePath(EYE_R, blink);
    out[glints[0]] = glintPath(EYE_L, blink);
    out[glints[1]] = glintPath(EYE_R, blink);
  }
  return out;
}
