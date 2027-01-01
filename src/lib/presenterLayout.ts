// A presenter over time: a pinned clip (or avatar) in a corner can grow to
// fill the screen and shrink back, and can slide to the other side while
// what is being drawn would be under it. Everything here is a pure function
// of time, so the live board and every export agree. Where it dodges is
// worked out once per render context from the camera (planPresenters).

import type { Crop, DrawElement, Project, TimeSpan } from '../types';
import { cameraAt, elementBounds, localBounds, viewBoxFor, type CameraTimeline } from './camera';
import type { ElementFrame } from './renderFrame';

/** Seconds a presenter takes to grow to full screen, or to go back. */
export const FULL_SCREEN_SECONDS = 0.7;
/** Seconds it takes to slide to the other side. */
export const DODGE_SECONDS = 0.5;

const smooth = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (3 - 2 * p));
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/**
 * 0 … 1 for spans that grow from their start (taking `ramp` seconds, less
 * in a short span) and go back from their end.
 */
function spanAmount(spans: TimeSpan[] | undefined, t: number, ramp: number): number {
  let amount = 0;
  for (const s of spans ?? []) {
    const r = Math.min(ramp, Math.max(0.05, (s.end - s.start) / 2));
    if (t < s.start || t > s.end + r) continue;
    const a = t <= s.end ? smooth((t - s.start) / r) : 1 - smooth((t - s.end) / r);
    amount = Math.max(amount, a);
  }
  return amount;
}

/** Seconds a new full-screen span lasts. */
export const FULL_SCREEN_DEFAULT = 4;

/**
 * Spans in time order, with any that overlap or touch joined, and each kept
 * inside 0 … duration (a span shorter than 0.1 s is dropped).
 */
export function tidySpans(spans: TimeSpan[], duration = Infinity): TimeSpan[] {
  const sorted = spans
    .map((s) => ({ start: Math.max(0, s.start), end: Math.min(duration, s.end) }))
    .filter((s) => s.end - s.start >= 0.1)
    .sort((a, b) => a.start - b.start);
  const out: TimeSpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push(s);
  }
  return out;
}

/** The spans with one more, starting at t (or ending at the end, if t is too late). */
export function addFullScreenSpan(spans: TimeSpan[], t: number, duration: number, length = FULL_SCREEN_DEFAULT): TimeSpan[] {
  const r = (v: number) => Math.round(v * 10) / 10;
  let start = r(Math.max(0, t));
  let end = r(Math.min(duration, start + length));
  if (end - start < 1) { end = r(duration); start = r(Math.max(0, end - length)); }
  return tidySpans([...spans, { start, end }], duration);
}

/** How far toward full screen a presenter is at time t (0..1). */
export function fullScreenAmount(el: DrawElement, t: number): number {
  return spanAmount(el.presenter?.fullScreen, t, FULL_SCREEN_SECONDS);
}

/** How far a presenter has slid to the other side at time t (0..1). */
export function dodgeAmount(el: DrawElement, t: number): number {
  return el.presenter?.dodge ? spanAmount(el.dodgeSpans, t, DODGE_SECONDS) : 0;
}

/** The crop that makes a picture fill a frame of this aspect, from its middle. */
export function coverCrop(width: number, height: number, aspect: number): Crop {
  const a = width / Math.max(height, 1e-6);
  if (a > aspect) { const side = (1 - aspect / a) / 2; return { left: side, right: side, top: 0, bottom: 0 }; }
  const side = (1 - a / aspect) / 2;
  return { left: 0, right: 0, top: side, bottom: side };
}

const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

/** The area of a picture a crop keeps, in image px. */
function cropArea(width: number, height: number, c: Crop) {
  return { x: width * c.left, y: height * c.top, width: width * (1 - c.left - c.right), height: height * (1 - c.top - c.bottom) };
}

/** Where the presenter sits in its corner, on the board (its own x, y and scale). */
function cornerRect(el: DrawElement) {
  const a = el.image ? cropArea(el.image.width, el.image.height, el.crop ?? NO_CROP) : localBounds(el);
  return { x: el.x + a.x * el.scale, y: el.y + a.y * el.scale, width: a.width * el.scale, height: a.height * el.scale };
}

/**
 * The frame of a presenter at time t, in board units (before it is pinned to
 * the camera's view): moved, scaled and cropped as it goes full screen or
 * dodges. Returns the frame unchanged when it is simply in its corner.
 */
export function applyPresenter(el: DrawElement, t: number, frame: ElementFrame, boardW: number, boardH: number): ElementFrame {
  const full = fullScreenAmount(el, t);
  const dodge = full >= 1 ? 0 : dodgeAmount(el, t);
  if (full <= 0 && dodge <= 0) return frame;
  const r = cornerRect(el);
  // dodging: the same size, mirrored across the middle of the screen
  const left = lerp(r.x, boardW - r.x - r.width, dodge);
  let crop: Crop | undefined;
  let area: { x: number; y: number; width: number; height: number };
  let height: number;
  if (el.image) {
    // the crop opens from the corner's (a square) to the one that fills the screen
    const from = el.crop ?? NO_CROP, to = coverCrop(el.image.width, el.image.height, boardW / boardH);
    crop = {
      left: lerp(from.left, to.left, full), right: lerp(from.right, to.right, full),
      top: lerp(from.top, to.top, full), bottom: lerp(from.bottom, to.bottom, full),
    };
    area = cropArea(el.image.width, el.image.height, crop);
    height = lerp(r.height, boardH, full);
  } else {
    // a drawing (an avatar) grows to fit the screen's height
    area = localBounds(el);
    height = lerp(r.height, Math.min(boardH * 0.92, (boardW * 0.92 * area.height) / Math.max(area.width, 1)), full);
  }
  const scale = height / Math.max(area.height, 1e-6);
  const cx = lerp(left + r.width / 2, boardW / 2, full);
  const cy = lerp(r.y + r.height / 2, boardH / 2, full);
  const x = cx - (area.x + area.width / 2) * scale;
  const y = cy - (area.y + area.height / 2) * scale;
  return {
    ...frame,
    dx: frame.dx + x - el.x,
    dy: frame.dy + y - el.y,
    scale: frame.scale * (scale / el.scale),
    ...(crop ? { crop } : {}),
    ...(full > 0 && el.frame ? { frameOpen: full } : {}),
  };
}

/** Do two rects overlap by more than a small share of the first? */
function covers(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, a.width * a.height) : 0;
}

/**
 * When a dodging presenter moves aside: while an element is drawn (and held)
 * where the presenter would cover it on screen, and the other side is
 * clearer. Close spans are joined, so it doesn't hop back and forth.
 */
export function dodgeSpans(presenter: DrawElement, ordered: DrawElement[], timeline: CameraTimeline, project: Project): TimeSpan[] {
  const home = cornerRect(presenter);
  const away = { ...home, x: project.width - home.x - home.width };
  const spans: TimeSpan[] = [];
  for (const el of ordered) {
    if (el === presenter || el.id === presenter.id || el.pinned || el.hidden || el.startTime < presenter.startTime) continue;
    const mid = el.startTime + el.drawDuration / 2;
    if (spanAmount(presenter.presenter?.fullScreen, mid, FULL_SCREEN_SECONDS) > 0) continue;
    // where the element is on screen while it is drawn, in board units
    const vb = viewBoxFor(cameraAt(mid, timeline, project), project);
    const b = elementBounds(el);
    const k = project.width / vb.width;
    const onScreen = { x: (b.x - vb.x) * k, y: (b.y - vb.y) * k, width: b.width * k, height: b.height * k };
    const here = covers(home, onScreen), there = covers(away, onScreen);
    if (here > 0.04 && there < here * 0.5) {
      spans.push({ start: Math.max(0, el.startTime - DODGE_SECONDS - 0.1), end: el.startTime + el.drawDuration + el.pauseAfter });
    }
  }
  spans.sort((a, b) => a.start - b.start);
  const joined: TimeSpan[] = [];
  for (const s of spans) {
    const last = joined[joined.length - 1];
    if (last && s.start - last.end < 1.5) last.end = Math.max(last.end, s.end);
    else joined.push({ ...s });
  }
  return joined;
}

/** Elements as the renderers get them: dodging presenters carry when they move aside. */
export function planPresenters(ordered: DrawElement[], timeline: CameraTimeline, project: Project): Map<string, DrawElement> {
  const planned = new Map<string, DrawElement>();
  for (const el of ordered) {
    if (!el.pinned || !el.presenter?.dodge) continue;
    planned.set(el.id, { ...el, dodgeSpans: dodgeSpans(el, ordered, timeline, project) });
  }
  return planned;
}
