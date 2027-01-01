// Scene-level building blocks for automation (the MCP server, scripts): add a
// scene of content, put a voiceover on it, describe a project. Everything is
// composed from what the editor itself uses — the add-element helpers and
// their layout, the store's scene and audio actions, the narration fitting
// of Script → scribe, and the app's own speech synthesis — so a project
// built this way is the same as one built by hand.

import { sequenceOrder, useStore } from '../store/useStore';
import { addAvatarElement, addChartElement, addImageFile, addImportedSvg, addLibraryIllustration, addTextSized, addVideoFile, cornerPlacement, presenterPatch, type Corner } from './addElements';
import { AVATAR_HAIRS, DEFAULT_AVATAR } from './avatar';
import { cleanAvatar } from './validate';
import { makeRenderContext } from './renderFrame';
import { tidySpans } from './presenterLayout';
import { addClipSound } from './presenter';
import { sampleChart } from './chart';
import { loadRasterImage } from './images';
import { paperDef } from '../assets/paper';
import { elementBounds } from './camera';
import { motionWindow, slotEnd } from './timing';
import { cleanMotion } from './motionPath';
import { decodeToSource } from '../store/audioSources';
import { clipCaptions, speechSegments } from './audioTools';
import { cueWordsPatch, cuesInRange, decodeSrt, parseSrt, plainWord, subtitleCues, subtitleSettings, toSrt, wordSpans, wordsOf } from './subtitles';
import { fitToPhrases } from './narration';
import { loadLibraryIndex } from '../assets/illustrations';
import { buildIndex, searchAll } from './librarySearch';
import { KOKORO_VOICES, synthesizeSpeech } from './ai/speech';
import { hasOfflineWords, heardCaptions, wordsModelReady } from './ai/offlineWords';
import type { AudioClip, AvatarSpec, BackgroundImage, ChartSeries, ChartSpec, ChartType, DrawElement, MotionEasing, PresenterSettings, Scene, SubtitleSettings, TimeSpan } from '../types';

export type SceneItem =
  | { type: 'text'; text: string; size?: 'title' | 'normal' | 'small' }
  | { type: 'svg'; svg: string; label?: string }
  | { type: 'image'; base64: string; mime: string; name?: string }
  /**
   * a video clip (MP4, WebM, MOV): it pops in and the scene waits until it has played.
   * As a presenter it sits in a circle in the corner, floats over the scene and its sound goes on the Voice lane.
   */
  | { type: 'video'; base64: string; mime: string; name?: string; loop?: boolean; presenter?: boolean }
  /** a picture from the built-in library of 5,000+, found by search */
  | { type: 'library'; query: string; color?: boolean }
  /** a chart the hand draws */
  | { type: 'chart'; chart: ChartInput };

/** A chart as automation describes it: one list of values, or several series. */
export interface ChartInput {
  type: ChartType;
  title?: string;
  labels: string[];
  /** the values of a single series… */
  values?: number[];
  /** …or several series */
  series?: ChartSeries[];
  colors?: string[];
  showValues?: boolean;
  /** the numbers count up from 0 as the hand reaches them */
  countUp?: boolean;
  prefix?: string;
  suffix?: string;
  /** gauge: the value that fills it */
  max?: number;
  /** 0 clean … 3 very rough (default 1) */
  roughness?: number;
  fill?: ChartSpec['fill'];
  width?: number;
  height?: number;
}

/** A full chart spec from what automation gave. */
export function chartFromInput(c: ChartInput): ChartSpec {
  if (!['bar', 'line', 'pie', 'donut', 'gauge'].includes(c.type)) throw new Error(`Unknown chart type "${c.type}": use bar, line, pie, donut or gauge.`);
  const series = c.series?.length ? c.series : c.values ? [{ name: c.title ?? 'Values', values: c.values }] : [];
  if (!c.labels?.length && c.type !== 'gauge') throw new Error('A chart needs labels, one per bar, point or slice.');
  if (!series.length || !series[0].values.length) throw new Error('A chart needs values (or series).');
  const base = sampleChart(c.type, paperDef(useStore.getState().project.paper).ink);
  const given = Object.fromEntries(Object.entries({
    title: c.title, colors: c.colors, showValues: c.showValues, countUp: c.countUp || undefined, prefix: c.prefix, suffix: c.suffix, max: c.max,
    roughness: c.roughness, fill: c.fill, width: c.width, height: c.height,
  }).filter(([, v]) => v !== undefined));
  return { ...base, ...given, labels: c.labels ?? [''], series, ...(c.title === undefined ? { title: undefined } : {}), ...(c.suffix === undefined ? { suffix: undefined } : {}) };
}

export interface AddSceneOptions {
  name?: string;
  items: SceneItem[];
  /** seconds each item takes to draw (default: the item's own pace) */
  drawDuration?: number;
  /** seconds the finished scene stays on screen */
  holdDuration?: number;
  transition?: Scene['transition'];
}

export interface VoiceoverOptions {
  /** scene id, name or 1-based number */
  scene: string;
  /** an audio file… */
  audio?: { base64: string; mime: string; name?: string };
  /** …or text, spoken with the built-in voice */
  text?: string;
  voice?: string;
  /** retime the scene's drawing to the narration's phrases (default true) */
  fit?: boolean;
  /**
   * time each subtitle word to when it is said, heard offline by the built-in
   * listening model (default: when that model is downloaded already; true downloads it once, ~76 MB)
   */
  exactWords?: boolean;
}

function findScene(ref: string): Scene {
  const scenes = useStore.getState().project.scenes ?? [];
  const n = /^\d+$/.test(ref.trim()) ? parseInt(ref, 10) : NaN;
  const sc = scenes.find((s) => s.id === ref) ?? scenes.find((s) => s.name.toLowerCase() === ref.trim().toLowerCase()) ?? (n >= 1 ? scenes[n - 1] : undefined);
  if (!sc) throw new Error(`No scene "${ref}". Scenes: ${scenes.map((s, i) => `${i + 1}. ${s.name}`).join(', ') || 'none yet'}.`);
  return sc;
}

function members(sceneId: string): DrawElement[] {
  return sequenceOrder(useStore.getState().elements).filter((e) => e.sceneId === sceneId && !e.hidden);
}

/** When a scene starts (its first transition) and ends (its last slot), in seconds. */
export function sceneRange(sceneId: string): { start: number; end: number } | null {
  const m = members(sceneId);
  if (!m.length) return null;
  return { start: Math.max(0, m[0].startTime - m[0].transitionIn), end: Math.max(...m.map(slotEnd)) };
}

async function addItem(item: SceneItem): Promise<void> {
  switch (item.type) {
    case 'text':
      if (!item.text?.trim()) throw new Error('A text item needs some text.');
      await addTextSized(item.text, item.size ?? 'normal');
      return;
    case 'svg':
      if (!/<svg[\s>]/i.test(item.svg ?? '')) throw new Error('An svg item needs SVG markup (<svg …>…</svg>).');
      addImportedSvg(item.svg, item.label ?? 'Drawing');
      return;
    case 'image': {
      const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0));
      await addImageFile(new File([bytes], item.name ?? 'picture', { type: item.mime }));
      return;
    }
    case 'video': {
      const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0));
      await addVideoFile(new File([bytes], item.name ?? 'video', { type: item.mime }), { loop: item.loop });
      if (item.presenter) {
        const s = useStore.getState();
        const el = s.elements.find((e) => e.id === s.selectedId);
        if (el?.video) {
          s.updateElement(el.id, presenterPatch(el));
          const placed = useStore.getState().elements.find((e) => e.id === el.id)!;
          if (el.video.hasAudio !== false) await addClipSound(placed, 'voice').catch(() => undefined);
        }
      }
      return;
    }
    case 'chart':
      await addChartElement(chartFromInput(item.chart));
      return;
    case 'library': {
      // the same ranked search as the Library panel (synonyms, plurals, typos), pictures only
      const index = buildIndex({ illustrations: await loadLibraryIndex(), icons: [], uploads: [] });
      const hit = searchAll(index, item.query, 8).find((h) => h.kind === 'illustration');
      if (!hit || hit.kind !== 'illustration') throw new Error(`No library picture matches "${item.query}".`);
      await addLibraryIllustration(hit.entry, { color: item.color });
      return;
    }
    default:
      throw new Error(`Unknown item type "${(item as { type: string }).type}" — use text, svg, image, video, library or chart.`);
  }
}

/**
 * Add a scene of content. Like Script → scribe, each scene gets its own
 * stretch of paper to the right of what is already there (so the camera
 * travels to it) and clears the board when it starts; inside it the items
 * are laid out by the editor's own placement, left to right.
 */
export async function addScene(opts: AddSceneOptions): Promise<{ id: string; name: string; elements: number; start: number; end: number }> {
  if (!opts.items?.length) throw new Error('A scene needs at least one item.');
  const s = useStore.getState();
  const { width: W, height: H } = s.project;
  const first = !(s.project.scenes ?? []).length;
  const right = s.elements.length ? Math.max(...s.elements.map((e) => { const b = elementBounds(e); return b.x + b.width; })) : -W * 0.2;
  const region = { x: Math.max(0, right + W * 0.2), y: 0, width: W, height: H };
  const before = new Set(s.elements.map((e) => e.id));

  const scene = s.addScene(opts.name);
  if (!first) s.updateScene(scene.id, { transition: opts.transition ?? 'fade', clearBefore: true });
  else if (opts.transition) s.updateScene(scene.id, { transition: opts.transition });
  s.select(null); // new elements join the last scene
  s.setCameraBoundary(region); // …and are placed inside its stretch of paper
  try {
    for (const item of opts.items) await addItem(item);
  } finally {
    useStore.getState().setCameraBoundary(null);
  }

  const st = useStore.getState();
  const added = sequenceOrder(st.elements).filter((e) => !before.has(e.id));
  added.forEach((e, i) => {
    const patch: Partial<DrawElement> = {};
    // a video clip keeps its quick entrance, and the scene waits for it to play through
    if (opts.drawDuration !== undefined && !e.video) patch.drawDuration = Math.max(0.2, opts.drawDuration);
    if (i === added.length - 1 && opts.holdDuration !== undefined) {
      patch.pauseAfter = Math.max(0, opts.holdDuration, e.video && !e.video.loop ? e.pauseAfter : 0);
    }
    if (Object.keys(patch).length) st.updateElement(e.id, patch);
  });
  st.select(null);
  const range = sceneRange(scene.id) ?? { start: 0, end: 0 };
  return { id: scene.id, name: scene.name, elements: added.length, ...range };
}

/**
 * Put narration on a scene's voice lane, replacing any it had. With `fit`,
 * the scene's drawing is retimed to the narration's phrases (the fitting
 * Script → scribe uses); later scenes move and their voiceovers move with them.
 */
export async function addVoiceover(opts: VoiceoverOptions): Promise<{ scene: string; duration: number; start: number; end: number }> {
  const scene = findScene(opts.scene);
  const m = members(scene.id);
  if (!m.length) throw new Error(`Scene "${scene.name}" has no elements to narrate.`);

  let blob: Blob;
  let name: string;
  if (opts.audio) {
    const bytes = Uint8Array.from(atob(opts.audio.base64), (c) => c.charCodeAt(0));
    blob = new Blob([bytes], { type: opts.audio.mime });
    name = opts.audio.name ?? `Voiceover — ${scene.name}`;
  } else if (opts.text?.trim()) {
    const voice = opts.voice ?? KOKORO_VOICES[0].id;
    if (!KOKORO_VOICES.some((v) => v.id === voice)) throw new Error(`Unknown voice "${voice}". Voices: ${KOKORO_VOICES.map((v) => v.id).join(', ')}.`);
    blob = await synthesizeSpeech('kokoro', '', opts.text.trim(), voice);
    name = `Narration — ${scene.name}`;
  } else {
    throw new Error('Give either an audio file or text for the voiceover.');
  }
  const src = await decodeToSource(blob, name);

  // scene starts before any retiming, so other scenes' voiceovers can follow their scenes
  const s = useStore.getState();
  const scenes = s.project.scenes ?? [];
  const startsBefore = new Map(scenes.map((sc) => [sc.id, sceneRange(sc.id)?.start]));
  for (const c of s.audioClips.filter((x) => x.sceneId === scene.id && x.lane === 'voice')) s.removeAudioClip(c.id);

  if (opts.fit !== false) {
    // one phrase per element, cut at the narrator's real pauses; the scene's own transition stays
    const segs = speechSegments(src.buffer, 0, src.duration, 0.3);
    const patches = fitToPhrases(m, segs.length ? segs : [{ start: 0, end: src.duration }]);
    for (const [id, p] of patches) {
      if (id === m[0].id) delete p.transitionIn;
      useStore.getState().updateElement(id, p);
    }
  } else {
    // at least keep the scene on screen until the narration has finished
    const range = sceneRange(scene.id)!;
    const at = m[0].startTime;
    const short = at + src.duration + 0.4 - range.end;
    const after = members(scene.id);
    const last = after[after.length - 1];
    if (short > 0) useStore.getState().updateElement(last.id, { pauseAfter: last.pauseAfter + short });
  }

  // later scenes may have moved: their scene-bound clips move with them (as moveScene does)
  const cur = useStore.getState();
  const shifted: AudioClip[] = cur.audioClips.map((c) => {
    if (!c.sceneId) return c;
    const was = startsBefore.get(c.sceneId);
    const now = sceneRange(c.sceneId)?.start;
    return was === undefined || now === undefined || now === was ? c : { ...c, startTime: Math.max(0, c.startTime + now - was) };
  });
  if (shifted.some((c, i) => c !== cur.audioClips[i])) cur.loadDocument({ project: cur.project, elements: cur.elements, audioClips: shifted });

  // the words are known: time each one to when it is said, heard offline (when asked, or the model is here)
  let captions = clipCaptions(src.buffer, opts.text);
  if (opts.text?.trim() && hasOfflineWords() && (opts.exactWords ?? (await wordsModelReady()))) {
    captions = await heardCaptions(src.buffer, opts.text).catch(() => captions);
  }
  const at = members(scene.id)[0].startTime;
  useStore.getState().addAudioClip({
    id: crypto.randomUUID(), name: src.name, lane: 'voice', sourceId: src.id, startTime: at, offset: 0, duration: src.duration,
    volume: 1, fadeIn: 0, fadeOut: 0, muted: false, sceneId: scene.id, ...captions,
  }, { overwrite: true });
  useStore.getState().select(null);
  const range = sceneRange(scene.id)!;
  return { scene: scene.name, duration: +src.duration.toFixed(2), ...range };
}

/** Turn subtitles on or off, or change how they look. */
export function setSubtitles(change: Partial<Omit<SubtitleSettings, 'cues'>>): SubtitleSettings {
  const s = useStore.getState();
  const given = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
  const next = { ...subtitleSettings(s.project), ...given };
  if (!['top', 'middle', 'bottom'].includes(next.position)) throw new Error('Subtitle position must be top, middle or bottom.');
  if (!(next.size >= 12 && next.size <= 160)) throw new Error('Subtitle size must be between 12 and 160.');
  if (next.style && !['plain', 'highlight', 'pop', 'karaoke', 'typewriter'].includes(next.style)) throw new Error('Caption style must be plain, highlight, pop, karaoke or typewriter.');
  if (next.style === 'plain') delete next.style;
  if (next.group !== undefined && !(next.group >= 0 && next.group <= 12)) throw new Error('Words at a time must be between 0 (the whole line) and 12.');
  s.updateProject({ subtitles: next });
  return next;
}

/**
 * Make words key words in the subtitles (they pop bigger in the highlight
 * colour in word-by-word styles), or plain again with `on` false. A phrase of
 * several words matches them in a row. Returns how many places matched.
 */
export function emphasizeWords(phrases: string[], on = true): number {
  const targets = phrases.map((p) => wordSpans(p).map((w) => plainWord(w.text)).filter(Boolean)).filter((t) => t.length);
  if (!targets.length) throw new Error('Give the words to mark.');
  let found = 0;
  const { project, audioClips } = useStore.getState();
  for (const cue of subtitleCues(project, audioClips)) {
    if (!cue.ref) continue;
    const words = wordsOf(cue).map((w) => ({ ...w }));
    const keys = words.map((w) => plainWord(w.text));
    let changed = false;
    for (let i = 0; i < keys.length; i++) {
      for (const t of targets) {
        if (t.every((k, j) => keys[i + j] === k)) {
          found++;
          for (let j = 0; j < t.length; j++) { words[i + j].emphasis = on || undefined; changed = true; }
        }
      }
    }
    if (!changed) continue;
    // read the store afresh: an earlier line of the same clip has just changed it
    const st = useStore.getState();
    const patch = cueWordsPatch(st.project, st.audioClips, cue.ref, words);
    if (patch?.subtitles) st.updateProject({ subtitles: patch.subtitles });
    if (patch?.clip) st.updateAudioClip(patch.clip.id, { cues: patch.clip.cues });
  }
  return found;
}

/** Use a subtitle file (.srt or .vtt) for the whole video, and show it. Returns how many lines it has. */
export function importSubtitles(file: string | ArrayBuffer | Uint8Array): number {
  const cues = parseSrt(typeof file === 'string' ? file : decodeSrt(file));
  if (!cues.length) throw new Error('No subtitles found. Is this an .srt file?');
  const s = useStore.getState();
  s.updateProject({ subtitles: { ...subtitleSettings(s.project), show: true, cues } });
  return cues.length;
}

/** The project's subtitles as .srt text, optionally just those of a time range (timed from its start). */
export function subtitlesSrt(range?: { start: number; end: number }): string {
  const { project, audioClips } = useStore.getState();
  const cues = subtitleCues(project, audioClips);
  return toSrt(range ? cuesInRange(cues, range.start, range.end) : cues);
}

/** The element an automation call means: by id or label, or by scene and item number. */
function pickElement(opts: { element?: string; scene?: string; item?: number }): DrawElement {
  const st = useStore.getState();
  if (opts.element) {
    const el = st.elements.find((e) => e.id === opts.element) ?? st.elements.find((e) => e.label.toLowerCase() === opts.element!.trim().toLowerCase());
    if (!el) throw new Error(`No element "${opts.element}".`);
    return el;
  }
  if (opts.scene !== undefined) {
    const sc = findScene(String(opts.scene));
    const list = members(sc.id);
    const n = opts.item ?? 1;
    const el = list[n - 1];
    if (!el) throw new Error(`Scene "${sc.name}" has ${list.length} item(s); there is no item ${n}.`);
    return el;
  }
  throw new Error('Say which element: "element" (id or label), or "scene" and "item".');
}

export interface MotionPathOptions {
  /** element id or label… */
  element?: string;
  /** …or a scene (id, name or 1-based number) and the item in it (1-based, in drawing order) */
  scene?: string;
  item?: number;
  /**
   * The route, as offsets in canvas px from the element's centre: [x, y] pairs or {x, y}.
   * A starting [0, 0] is added when the first point is not the centre.
   */
  points: unknown[];
  /** seconds to travel the route (default 3) */
  duration?: number;
  /** seconds after the element has appeared before it sets off (default 0) */
  delay?: number;
  easing?: MotionEasing;
  /** turn to face the direction of travel */
  orient?: boolean;
  /** with orient: which way the picture faces, so that side leads — 'right' (default), 'left', 'up' or 'down' */
  facing?: 'right' | 'left' | 'up' | 'down';
  /** straight lines between the points instead of a curve */
  straight?: boolean;
}

/**
 * Make an element travel along a route after it appears (a bird flying across
 * the board while its GIF flaps). Pass `points: []` to remove its motion path.
 */
export function setMotionPath(opts: MotionPathOptions): { element: string; label: string; start: number; end: number; projectDuration: number } | { element: string; label: string; removed: true } {
  const st = useStore.getState();
  const el = pickElement(opts);

  if (!opts.points?.length) {
    st.updateElement(el.id, { motion: null });
    return { element: el.id, label: el.label, removed: true };
  }
  const raw = opts.points.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p)) as { x: unknown; y: unknown }[];
  const first = raw[0];
  const points = first && first.x === 0 && first.y === 0 ? raw : [{ x: 0, y: 0 }, ...raw];
  const motion = cleanMotion({
    points, duration: opts.duration ?? 3, delay: opts.delay ?? 0, easing: opts.easing ?? 'easeInOut',
    orient: !!opts.orient, smooth: !opts.straight,
    facing: opts.facing === 'up' ? 'top' : opts.facing === 'down' ? 'bottom' : opts.facing,
  });
  if (!motion) throw new Error('A motion path needs at least one point to travel to, as [x, y] numbers.');
  st.updateElement(el.id, { motion });
  const fresh = useStore.getState().elements.find((e) => e.id === el.id)!;
  const w = motionWindow(fresh)!;
  return { element: el.id, label: el.label, start: +w.start.toFixed(2), end: +w.end.toFixed(2), projectDuration: +useStore.getState().project.duration.toFixed(2) };
}

export interface PresenterOptions {
  /** element id or label… */
  element?: string;
  /** …or a scene (id, name or 1-based number) and the item in it (1-based, in drawing order) */
  scene?: string;
  item?: number;
  /** put it in this corner (a picture or clip that is not a presenter yet becomes one: a circle that stays put) */
  corner?: Corner;
  /** its size in the corner, as a share of the video's height (default: as it is, or 0.3) */
  size?: number;
  /** times (seconds into the whole video) when it grows to fill the screen; [] for never */
  fullScreen?: ({ start: number; end: number } | [number, number])[];
  /** slide to the other side while something is drawn under it */
  dodge?: boolean;
}

/**
 * A presenter's place and moves: which corner, when it fills the screen, and
 * whether it moves aside for what is drawn under it.
 */
export function setPresenter(opts: PresenterOptions): { element: string; label: string; corner: Corner | null; fullScreen: TimeSpan[]; dodge: boolean; movesAside: TimeSpan[] } {
  const st = useStore.getState();
  let el = pickElement(opts);
  if (!el.image && !el.avatar) throw new Error(`"${el.label}" is not a picture, video clip or avatar: only those can be presenters.`);
  const size = opts.size !== undefined ? Math.min(0.9, Math.max(0.05, opts.size)) : undefined;
  if (!el.pinned && el.image) {
    const patch = presenterPatch(el, opts.corner ?? 'bottom-right');
    st.updateElement(el.id, { ...patch, ...(size ? cornerPlacement({ image: el.image, crop: patch.crop }, opts.corner ?? 'bottom-right', size) : {}) });
  } else if (opts.corner || size) {
    st.updateElement(el.id, { pinned: true, ...cornerPlacement(el, opts.corner ?? cornerOf(el), size ?? sizeOnScreen(el)) });
  }
  el = useStore.getState().elements.find((e) => e.id === el.id)!;
  const duration = useStore.getState().project.duration;
  const next: PresenterSettings = { ...(el.presenter ?? {}) };
  if (opts.fullScreen) {
    const spans = opts.fullScreen.map((s) => (Array.isArray(s) ? { start: s[0], end: s[1] } : s));
    if (spans.some((s) => !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end <= s.start)) throw new Error('Each full-screen span needs a start and an end after it, in seconds.');
    next.fullScreen = tidySpans(spans, duration);
  }
  if (opts.dodge !== undefined) next.dodge = opts.dodge;
  const clean: PresenterSettings = {};
  if (next.fullScreen?.length) clean.fullScreen = next.fullScreen;
  if (next.dodge) clean.dodge = true;
  useStore.getState().updateElement(el.id, { presenter: clean.fullScreen || clean.dodge ? clean : undefined });
  const now = useStore.getState();
  const ctx = makeRenderContext(now.project, now.elements, now.audioClips);
  const planned = ctx.ordered.find((e) => e.id === el.id);
  return {
    element: el.id, label: el.label, corner: cornerOf(el),
    fullScreen: clean.fullScreen ?? [], dodge: !!clean.dodge,
    movesAside: (planned?.dodgeSpans ?? []).map((s) => ({ start: +s.start.toFixed(2), end: +s.end.toFixed(2) })),
  };
}

export interface AvatarOptions extends Partial<AvatarSpec> {
  corner?: Corner;
  /** its size as a share of the video's height (default 0.3) */
  size?: number;
  fullScreen?: PresenterOptions['fullScreen'];
  dodge?: boolean;
}

/**
 * Add a talking avatar: a cartoon presenter pinned in a corner from the start
 * of the video, whose mouth moves with the Voice lane (or another lane).
 */
export function addAvatar(opts: AvatarOptions = {}): ReturnType<typeof setPresenter> & { look: AvatarSpec; hasVoice: boolean } {
  const { corner, size, fullScreen, dodge, ...look } = opts;
  if (look.hair !== undefined && !AVATAR_HAIRS.includes(look.hair)) throw new Error(`hair must be one of ${AVATAR_HAIRS.join(', ')}.`);
  const spec = cleanAvatar({ ...DEFAULT_AVATAR, ...look })!;
  const el = addAvatarElement(spec, corner ?? 'bottom-right', size !== undefined ? Math.min(0.9, Math.max(0.05, size)) : 0.3);
  const placed = setPresenter({ element: el.id, fullScreen, dodge });
  const hasVoice = useStore.getState().audioClips.some((c) => c.lane === (spec.lane ?? 'voice') && !c.muted);
  return { ...placed, look: spec, hasVoice };
}

/** The corner nearest to a pinned element. */
function cornerOf(el: DrawElement): Corner {
  const { project } = useStore.getState();
  const b = elementBounds(el);
  const v = b.y + b.height / 2 < project.height / 2 ? 'top' : 'bottom';
  const h = b.x + b.width / 2 < project.width / 2 ? 'left' : 'right';
  return `${v}-${h}`;
}

/** Its size now, as a share of the video's height (so moving corner keeps it). */
function sizeOnScreen(el: DrawElement): number {
  const b = elementBounds(el);
  return Math.min(0.9, Math.max(b.width, b.height) / useStore.getState().project.height);
}

export interface BackgroundOptions {
  /** scene id, name or 1-based number; leave out for the whole video */
  scene?: string;
  /** paper colour, such as #fff4e0 (papers with a fixed colour, like kraft, keep theirs) */
  color?: string;
  /** a picture filling the frame behind everything; null removes it */
  image?: { base64: string; mime: string } | null;
  /** how strongly the picture shows, 0.1 – 1 */
  opacity?: number;
  /** cover: fill the frame (default); contain: show the whole picture */
  fit?: 'cover' | 'contain';
}

/** Set the paper colour and background picture of one scene, or of the whole video. */
export async function setBackground(opts: BackgroundOptions): Promise<{ scene: string | null; color: string; picture: boolean; opacity?: number; fit?: string }> {
  const s = useStore.getState();
  const scene = opts.scene ? findScene(opts.scene) : null;
  const current: BackgroundImage | undefined = scene ? scene.backgroundImage : s.project.backgroundImage;
  let image = current;
  if (opts.image === null) image = undefined;
  else if (opts.image) {
    const bytes = Uint8Array.from(atob(opts.image.base64), (c) => c.charCodeAt(0));
    const img = await loadRasterImage(new Blob([bytes], { type: opts.image.mime }), opts.image.mime, 2560);
    image = { src: img.src, width: img.width, height: img.height };
  }
  if (image && (opts.opacity !== undefined || opts.fit)) {
    image = { ...image, ...(opts.opacity !== undefined ? { opacity: Math.min(1, Math.max(0.1, opts.opacity)) } : {}), ...(opts.fit ? { fit: opts.fit } : {}) };
  }
  if (opts.image === undefined && opts.opacity === undefined && !opts.fit && opts.color === undefined) {
    throw new Error('Give a color, an image, or opacity/fit for the existing picture.');
  }
  if ((opts.opacity !== undefined || opts.fit) && !image) throw new Error('There is no background picture to change: give an image.');
  const color = opts.color;
  if (scene) {
    s.updateScene(scene.id, { ...(color ? { background: color } : {}), backgroundImage: image });
  } else {
    s.updateProject({ ...(color && paperDef(s.project.paper).customColor ? { background: color } : {}), backgroundImage: image });
  }
  const p = useStore.getState().project;
  const sc = scene ? (p.scenes ?? []).find((x) => x.id === scene.id) : null;
  const out = sc?.backgroundImage ?? (scene ? undefined : p.backgroundImage);
  return {
    scene: sc?.name ?? null,
    color: sc?.background ?? p.background,
    picture: !!(out ?? (scene ? p.backgroundImage : undefined)),
    ...(out ? { opacity: out.opacity ?? 1, fit: out.fit ?? 'cover' } : {}),
  };
}

/** A plain summary of the open project: settings, scenes with their timing, items and voiceovers. */
export function describeProject() {
  const { project: p, elements, audioClips } = useStore.getState();
  const order = sequenceOrder(elements);
  return {
    name: p.name, width: p.width, height: p.height, fps: p.fps, exportHeight: p.exportHeight ?? 1080,
    duration: +p.duration.toFixed(2),
    background: { paper: p.paper, color: p.background, picture: !!p.backgroundImage },
    scenes: (p.scenes ?? []).map((sc, i) => {
      const range = sceneRange(sc.id);
      return {
        number: i + 1, id: sc.id, name: sc.name, transition: sc.transition,
        ...(sc.background || sc.paper || sc.backgroundImage ? { background: { paper: sc.paper ?? p.paper, color: sc.background ?? p.background, picture: !!sc.backgroundImage } } : {}),
        start: range ? +range.start.toFixed(2) : null, end: range ? +range.end.toFixed(2) : null,
        items: order.filter((e) => e.sceneId === sc.id).map((e) => {
          const w = motionWindow(e);
          return {
            kind: e.video ? 'video' : e.kind, label: e.label, start: +e.startTime.toFixed(2), drawDuration: e.drawDuration, holdAfter: e.pauseAfter,
            ...(e.video ? { video: { length: e.video.duration, loop: !!e.video.loop, startsAt: e.video.start ?? 0 } } : {}),
            ...(e.pinned ? { presenter: presenterSummary(e) } : {}),
            ...(w && e.motion ? { motionPath: { points: e.motion.points.length, setsOff: +w.start.toFixed(2), arrives: +w.end.toFixed(2) } } : {}),
          };
        }),
        voiceovers: audioClips.filter((c) => c.sceneId === sc.id).map((c) => ({ name: c.name, lane: c.lane, start: +c.startTime.toFixed(2), duration: +c.duration.toFixed(2) })),
      };
    }),
    subtitles: (({ cues: _, ...look }) => ({ ...look, lines: subtitleCues(p, audioClips).length }))(subtitleSettings(p)),
    otherAudio: audioClips.filter((c) => !c.sceneId).map((c) => ({ name: c.name, lane: c.lane, start: +c.startTime.toFixed(2), duration: +c.duration.toFixed(2) })),
    // avatars belong to no scene: they stay through all of them
    avatars: elements.filter((e) => e.avatar).map((e) => ({ id: e.id, label: e.label, look: e.avatar, ...presenterSummary(e) })),
  };
}

/** Where a pinned element sits and how it moves. */
function presenterSummary(e: DrawElement) {
  return { corner: cornerOf(e), fullScreen: e.presenter?.fullScreen ?? [], dodge: !!e.presenter?.dodge };
}
