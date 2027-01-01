// Tolerant validation of a project document: fills defaults, drops what
// cannot be used, and reports what it changed. The formal JSON Schema lives
// in schema/drawflow.schema.json; this keeps the app running on files that
// are slightly off rather than refusing them.

import type { AudioClip, AvatarSpec, BackgroundImage, CaptionStyle, ChartCounter, ChartCounters, ChartSpec, DrawElement, MediaFrame, PresenterSettings, Project, Scene, SubtitleCue, SubtitleWord, VideoRef } from '../types';
import { DEFAULT_PROJECT } from '../store/useStore';
import { CAPTION_STYLES, SUBTITLE_DEFAULTS } from './subtitles';
import { cleanMotion } from './motionPath';
import { AVATAR_HAIRS, avatarElementPatch, DEFAULT_AVATAR } from './avatar';

export interface DocumentInput {
  project: Partial<Project> | undefined;
  elements: unknown[];
  audioClips: unknown[];
}

export interface ValidatedDocument {
  doc: { project: Project; elements: DrawElement[]; audioClips: AudioClip[] };
  problems: string[];
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

const STYLES = new Set(['draw', 'appear', 'fade', 'slide', 'wipe', 'scale', 'pop', 'bounce', 'typewriter']);
const KINDS = new Set(['text', 'shape', 'svg', 'image']);
const CAMERAS = new Set(['auto', 'whole', 'previous', 'custom', 'scene']);
const DIRECTIONS = new Set(['left', 'right', 'top', 'bottom']);
const LANES = new Set(['music', 'voice', 'sfx']);
const PAPERS = new Set(['plain', 'grid', 'dots', 'lined', 'cream', 'chalkboard', 'kraft']);

function cleanCues(v: unknown): SubtitleCue[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return (v as Partial<SubtitleCue>[]).filter((c) =>
    c && typeof c.text === 'string' && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end! > c.start!,
  ).map((c) => {
    const cue: SubtitleCue = { start: Math.max(0, c.start!), end: c.end!, text: c.text! };
    const words = cleanWords(c.words);
    if (words) cue.words = words;
    return cue;
  });
}

/** Word times of a subtitle line; words without a text or a time are dropped. */
function cleanWords(v: unknown): SubtitleWord[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SubtitleWord[] = [];
  for (const w of v as Partial<SubtitleWord>[]) {
    if (!w || typeof w.text !== 'string' || !Number.isFinite(w.start) || !Number.isFinite(w.end)) continue;
    const word: SubtitleWord = { text: w.text, start: w.start!, end: Math.max(w.start!, w.end!) };
    if (w.emphasis === true) word.emphasis = true;
    if (typeof w.color === 'string' && w.color) word.color = w.color;
    out.push(word);
  }
  return out.length ? out : undefined;
}

const CHART_TYPES = new Set(['bar', 'line', 'pie', 'donut', 'gauge']);

/** A chart's data and look; undefined when it can't be drawn. */
export function cleanChart(v: unknown): ChartSpec | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const c = v as Record<string, unknown>;
  if (!CHART_TYPES.has(c.type as string) || !Array.isArray(c.labels) || !Array.isArray(c.series)) return undefined;
  const series = (c.series as unknown[]).filter((s): s is Record<string, unknown> => !!s && typeof s === 'object').map((s, i) => ({
    name: str(s.name, `Series ${i + 1}`),
    values: Array.isArray(s.values) ? (s.values as unknown[]).map((x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)) : [],
    ...(typeof s.color === 'string' ? { color: s.color } : {}),
  }));
  const out: ChartSpec = {
    type: c.type as ChartSpec['type'],
    labels: (c.labels as unknown[]).map((l) => String(l ?? '')),
    series,
    width: num(c.width, 900, 120, 8000),
    height: num(c.height, 560, 100, 8000),
    roughness: num(c.roughness, 1, 0, 5),
    fill: c.fill === 'hachure' || c.fill === 'none' ? c.fill : 'solid',
    showValues: bool(c.showValues, true),
  };
  if (typeof c.title === 'string') out.title = c.title;
  if (Array.isArray(c.colors)) out.colors = (c.colors as unknown[]).map((x) => String(x));
  if (typeof c.font === 'string') out.font = c.font;
  if (c.fontSize !== undefined) out.fontSize = num(c.fontSize, 28, 4, 400);
  if (typeof c.textColor === 'string') out.textColor = c.textColor;
  if (typeof c.prefix === 'string') out.prefix = c.prefix;
  if (typeof c.suffix === 'string') out.suffix = c.suffix;
  if (c.max !== undefined) out.max = num(c.max, 100, 1e-9);
  if (c.seed !== undefined) out.seed = Math.round(num(c.seed, 7));
  if (c.countUp === true) out.countUp = true;
  return out;
}

/** A chart's counting numbers and their letters; undefined when unusable (the chart is then drawn again). */
function cleanCounters(v: unknown): ChartCounters | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const c = v as Record<string, unknown>;
  if (!c.glyphs || typeof c.glyphs !== 'object' || !Array.isArray(c.items)) return undefined;
  const glyphs: ChartCounters['glyphs'] = {};
  for (const [ch, g] of Object.entries(c.glyphs as Record<string, unknown>)) {
    const gg = g as { d?: unknown; w?: unknown } | null;
    if (!gg || typeof gg.d !== 'string' || typeof gg.w !== 'number' || !/^[MLQCZ\d\s.,eE-]*$/.test(gg.d)) return undefined;
    glyphs[ch] = { d: gg.d, w: gg.w };
  }
  const items: ChartCounter[] = [];
  for (const raw of c.items as unknown[]) {
    const it = raw as Record<string, unknown> | null;
    if (!it || typeof it !== 'object') return undefined;
    items.push({
      x: num(it.x, 0), y: num(it.y, 0), size: num(it.size, 28, 1, 2000),
      align: it.align === 'left' || it.align === 'right' ? it.align : 'center',
      color: str(it.color, '#1a1a1a'),
      value: num(it.value, 0), decimals: Math.round(num(it.decimals, 0, 0, 2)),
      prefix: typeof it.prefix === 'string' ? it.prefix : '', suffix: typeof it.suffix === 'string' ? it.suffix : '',
      after: Math.round(num(it.after, 0, 0)),
    });
  }
  return { glyphs, items };
}

/** When a presenter fills the screen and whether it dodges; undefined when there is nothing to keep. */
function cleanPresenter(v: unknown): PresenterSettings | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const p = v as Record<string, unknown>;
  const out: PresenterSettings = {};
  if (Array.isArray(p.fullScreen)) {
    const spans = (p.fullScreen as unknown[])
      .map((s) => s as { start?: unknown; end?: unknown } | null)
      .filter((s): s is { start: number; end: number } => !!s && typeof s.start === 'number' && typeof s.end === 'number' && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start && s.start >= 0)
      .slice(0, 100)
      .map((s) => ({ start: s.start, end: s.end }))
      .sort((a, b) => a.start - b.start);
    if (spans.length) out.fullScreen = spans;
  }
  if (p.dodge === true) out.dodge = true;
  return out.fullScreen || out.dodge ? out : undefined;
}

/** A colour as CSS takes it (hex, rgb(a), a name) or 'none'; undefined otherwise. */
function cleanColour(v: unknown): string | undefined {
  return typeof v === 'string' && v.length <= 40 && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i.test(v.trim()) ? v.trim() : undefined;
}

/** A talking avatar's look; undefined when unusable. */
export function cleanAvatar(v: unknown): AvatarSpec | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const a = v as Record<string, unknown>;
  const hair = AVATAR_HAIRS.includes(a.hair as AvatarSpec['hair']) ? (a.hair as AvatarSpec['hair']) : DEFAULT_AVATAR.hair;
  const out: AvatarSpec = {
    hair,
    skin: cleanColour(a.skin) ?? DEFAULT_AVATAR.skin,
    hairColor: cleanColour(a.hairColor) ?? DEFAULT_AVATAR.hairColor,
    shirt: cleanColour(a.shirt) ?? DEFAULT_AVATAR.shirt,
    backdrop: cleanColour(a.backdrop) ?? DEFAULT_AVATAR.backdrop,
  };
  if (a.glasses === true) out.glasses = true;
  if (a.lane === 'music' || a.lane === 'sfx') out.lane = a.lane;
  return out;
}

/** A frame around a picture (a presenter's circle); undefined when unusable. */
function cleanFrame(v: unknown): MediaFrame | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const f = v as Record<string, unknown>;
  if (!['circle', 'squircle', 'rounded', 'ring'].includes(f.shape as string)) return undefined;
  return {
    shape: f.shape as MediaFrame['shape'],
    border: str(f.border, '#222222'),
    borderWidth: num(f.borderWidth, 4, 0, 200),
    ...(f.sketchy === true ? { sketchy: true } : {}),
    ...(f.shadow === true ? { shadow: true } : {}),
  };
}

/** A background picture: a data: URL image with a size; anything else is dropped. */
export function cleanBackgroundImage(v: unknown): BackgroundImage | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const b = v as Record<string, unknown>;
  if (typeof b.src !== 'string' || !b.src.startsWith('data:image/')) return undefined;
  const out: BackgroundImage = { src: b.src, width: num(b.width, 1920, 1, 100000), height: num(b.height, 1080, 1, 100000) };
  if (b.opacity !== undefined) out.opacity = num(b.opacity, 1, 0, 1);
  if (b.fit === 'contain') out.fit = 'contain';
  return out;
}

/** A video clip: a data: URL video with a length. */
export function cleanVideo(v: unknown): VideoRef | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.src !== 'string' || !r.src.startsWith('data:video/')) return undefined;
  const duration = num(r.duration, 0, 0, 86400);
  if (!(duration > 0)) return undefined;
  const out: VideoRef = { src: r.src, duration };
  if (r.loop === true) out.loop = true;
  if (typeof r.start === 'number' && r.start > 0) out.start = num(r.start, 0, 0, Math.max(0, duration - 0.1));
  if (typeof r.hasAudio === 'boolean') out.hasAudio = r.hasAudio;
  return out;
}

function cleanScenes(v: unknown, problems: string[]): Scene[] {
  if (!Array.isArray(v)) return [];
  return (v as Scene[]).filter((s) => s && typeof s === 'object' && typeof s.id === 'string').map((s) => {
    const scene: Scene = { ...s };
    if (s.backgroundImage !== undefined) {
      const img = cleanBackgroundImage(s.backgroundImage);
      if (img) scene.backgroundImage = img;
      else { delete scene.backgroundImage; problems.push(`Scene "${s.name}" had a background picture that could not be used; removed.`); }
    }
    return scene;
  });
}

function cleanSubtitles(v: unknown): Project['subtitles'] {
  if (!v || typeof v !== 'object') return undefined;
  const s = v as Record<string, unknown>;
  const d = SUBTITLE_DEFAULTS;
  return {
    show: bool(s.show, d.show),
    font: str(s.font, d.font),
    size: num(s.size, d.size, 12, 160),
    position: s.position === 'top' || s.position === 'middle' || s.position === 'bottom' ? s.position : d.position,
    color: str(s.color, d.color),
    box: bool(s.box, d.box),
    ...(CAPTION_STYLES.includes(s.style as CaptionStyle) && s.style !== 'plain' ? { style: s.style as CaptionStyle } : {}),
    ...(typeof s.accent === 'string' && s.accent ? { accent: s.accent } : {}),
    ...(s.group !== undefined ? { group: Math.round(num(s.group, 0, 0, 12)) } : {}),
    ...(s.safeArea === true ? { safeArea: true } : {}),
    cues: cleanCues(s.cues),
  };
}

export function validateDocument(input: DocumentInput): ValidatedDocument {
  const problems: string[] = [];
  const p = (input.project ?? {}) as Record<string, unknown>;

  const project: Project = {
    ...DEFAULT_PROJECT,
    ...(input.project as Partial<Project>),
    name: str(p.name, DEFAULT_PROJECT.name),
    width: num(p.width, 1920, 64, 8192),
    height: num(p.height, 1080, 64, 8192),
    fps: [24, 25, 30, 50, 60].includes(p.fps as number) ? (p.fps as number) : 30,
    background: str(p.background, '#ffffff'),
    paper: PAPERS.has(p.paper as string) ? (p.paper as Project['paper']) : 'plain',
    duration: num(p.duration, 5, 0),
    hand: str(p.hand, 'marker'),
    cameraEasing: ['easeOut', 'linear', 'cut'].includes(p.cameraEasing as string) ? (p.cameraEasing as Project['cameraEasing']) : 'easeOut',
    cameraFill: num(p.cameraFill, 0.5, 0.1, 1),
    zoomAtEnd: bool(p.zoomAtEnd, false),
    endHold: num(p.endHold, 1.5, 0, 60),
    scenes: cleanScenes(p.scenes, problems),
    backgroundImage: cleanBackgroundImage(p.backgroundImage),
    markers: Array.isArray(p.markers) ? (p.markers as Project['markers']) : [],
    subtitles: cleanSubtitles(p.subtitles),
  };
  if (p.fps !== undefined && project.fps !== p.fps) problems.push(`Frame rate ${String(p.fps)} is not supported; using 30.`);
  if (!project.backgroundImage) {
    delete project.backgroundImage;
    if (p.backgroundImage) problems.push('The background picture could not be used; removed.');
  }

  const elements: DrawElement[] = [];
  const ids = new Set<string>();
  (input.elements ?? []).forEach((raw, i) => {
    const e = raw as Record<string, unknown>;
    if (!e || typeof e !== 'object') { problems.push(`Element ${i + 1} is not an object; dropped.`); return; }
    if (!Array.isArray(e.paths) || !e.paths.every((d) => typeof d === 'string')) { problems.push(`Element ${i + 1} (${str(e.label, 'unnamed')}) has no path data; dropped.`); return; }
    const kind = KINDS.has(e.kind as string) ? (e.kind as DrawElement['kind']) : 'svg';
    if (kind === 'image' && !(e.image && typeof (e.image as { src?: unknown }).src === 'string')) { problems.push(`Image "${str(e.label, 'unnamed')}" has no picture data; dropped.`); return; }
    let id = str(e.id, '');
    if (!id || ids.has(id)) { id = crypto.randomUUID(); if (e.id) problems.push(`Duplicate element id fixed for "${str(e.label, 'unnamed')}".`); }
    ids.add(id);
    const el: DrawElement = {
      ...(e as unknown as DrawElement),
      id,
      kind,
      label: str(e.label, kind),
      paths: e.paths as string[],
      fillColor: str(e.fillColor, 'none'),
      strokeColor: str(e.strokeColor, '#1a1a1a'),
      strokeWidth: num(e.strokeWidth, 4, 0, 200),
      fillAfterDraw: bool(e.fillAfterDraw, false),
      x: num(e.x, project.width / 2),
      y: num(e.y, project.height / 2),
      scale: num(e.scale, 1, 0.001, 1000),
      rotation: num(e.rotation, 0),
      startTime: num(e.startTime, 0, 0),
      drawDuration: num(e.drawDuration, 2, 0.05, 600),
      pauseAfter: num(e.pauseAfter, 0.5, 0, 600),
      transitionIn: num(e.transitionIn, 0.6, 0, 60),
      style: STYLES.has(e.style as string) ? (e.style as DrawElement['style']) : 'draw',
      slideFrom: DIRECTIONS.has(e.slideFrom as string) ? (e.slideFrom as DrawElement['slideFrom']) : 'left',
      zIndex: num(e.zIndex, i),
      camera: CAMERAS.has(e.camera as string) ? (e.camera as DrawElement['camera']) : 'auto',
      cameraZoom: num(e.cameraZoom, 1, 0.25, 3),
    };
    if (el.style === 'typewriter' && kind !== 'text') el.style = 'draw';
    if (e.video != null) {
      const video = kind === 'image' ? cleanVideo(e.video) : undefined;
      if (video) el.video = video;
      else { delete el.video; problems.push(`"${el.label}" had a video that could not be used; it shows as a still picture.`); }
    }
    if (e.chart != null) {
      const chart = cleanChart(e.chart);
      if (chart && kind !== 'image') el.chart = chart;
      else { delete el.chart; problems.push(`"${el.label}" had chart data that could not be read; it stays as a drawing.`); }
    }
    if (e.counters != null) {
      const counters = el.chart ? cleanCounters(e.counters) : undefined;
      if (counters) el.counters = counters; else delete el.counters;
    }
    if (e.pathWidths != null && !(Array.isArray(e.pathWidths) && e.pathWidths.every((w) => w === null || (typeof w === 'number' && w >= 0 && w < 1e4)))) delete el.pathWidths;
    if (e.frame != null) {
      const frame = kind === 'image' ? cleanFrame(e.frame) : undefined;
      if (frame) el.frame = frame; else delete el.frame;
    }
    if (e.pinned !== undefined) { if (e.pinned === true) el.pinned = true; else delete el.pinned; }
    if (e.presenter != null) {
      const presenter = el.pinned ? cleanPresenter(e.presenter) : undefined;
      if (presenter) el.presenter = presenter; else delete el.presenter;
    }
    if (e.avatar != null) {
      const avatar = kind === 'svg' ? cleanAvatar(e.avatar) : undefined;
      // its paths are drawn from its look, so the face can move
      if (avatar) Object.assign(el, avatarElementPatch(avatar));
      else { delete el.avatar; problems.push(`"${el.label}" had an avatar that could not be read; it stays as a drawing.`); }
    }
    // worked out each time the video is drawn
    delete el.dodgeSpans;
    delete el.talk;
    if (e.motion != null) {
      const motion = cleanMotion(e.motion);
      if (motion) el.motion = motion;
      else { delete el.motion; problems.push(`"${el.label}" had a motion path that could not be used; removed.`); }
    }
    elements.push(el);
  });

  const audioClips: AudioClip[] = [];
  (input.audioClips ?? []).forEach((raw, i) => {
    const c = raw as Record<string, unknown>;
    if (!c || typeof c !== 'object' || typeof c.sourceId !== 'string') { problems.push(`Audio clip ${i + 1} has no source; dropped.`); return; }
    audioClips.push({
      ...(c as unknown as AudioClip),
      id: str(c.id, crypto.randomUUID()),
      name: str(c.name, 'Audio'),
      lane: LANES.has(c.lane as string) ? (c.lane as AudioClip['lane']) : 'music',
      startTime: num(c.startTime, 0, 0),
      offset: num(c.offset, 0, 0),
      duration: num(c.duration, 1, 0.05),
      volume: num(c.volume, 1, 0, 1.5),
      fadeIn: num(c.fadeIn, 0, 0),
      fadeOut: num(c.fadeOut, 0, 0),
      muted: bool(c.muted, false),
      transcript: typeof c.transcript === 'string' ? c.transcript : undefined,
      cues: cleanCues(c.cues),
    });
  });

  // scenes referenced by elements must exist
  const sceneIds = new Set((project.scenes ?? []).map((s) => s.id));
  for (const el of elements) {
    if (el.sceneId && !sceneIds.has(el.sceneId)) { problems.push(`"${el.label}" pointed at a missing scene; cleared.`); el.sceneId = undefined; }
  }

  return { doc: { project, elements, audioClips }, problems };
}
