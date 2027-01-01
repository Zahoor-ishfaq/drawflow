/**
 * Entrance effect. 'draw' = hand draws it (scribble-reveal for raster images);
 * 'typewriter' shows text glyph by glyph.
 */
export type DrawStyle =
  | 'draw' | 'appear' | 'fade' | 'slide' | 'wipe' | 'scale' | 'pop' | 'bounce' | 'typewriter'
  | `plugin:${string}`;
export type Direction = 'left' | 'right' | 'top' | 'bottom';
/** @deprecated use Direction */
export type SlideFrom = Direction;
/** Built-in hands, or `custom:<id>` for a hand the user uploaded (Project.customHands). */
export type HandStyle = 'marker' | 'pen' | 'chalk' | 'none' | (string & {});
export type ElementKind = 'text' | 'shape' | 'svg' | 'image';

/** How a raster image is revealed while the hand "draws" it. */
export type RevealMode = 'scribble' | 'wipe' | 'radial' | 'center';
/** Order the hand draws an element's sub-paths in. */
export type StrokeOrder =
  | 'file' | 'reverse' | 'leftToRight' | 'rightToLeft' | 'topToBottom' | 'bottomToTop' | 'centerOut';
export type MotionEasing = 'easeOut' | 'easeIn' | 'easeInOut' | 'linear';

export type EmphasisKind = 'pulse' | 'shake' | 'bounce' | 'spin' | 'grow' | 'highlight' | `plugin:${string}`;
export interface Emphasis {
  kind: EmphasisKind;
  duration: number;   // seconds per repeat
  delay: number;      // seconds after drawing finishes
  repeat: number;     // 1..n
}

export type ExitKind = 'fade' | 'slide' | 'wipe' | 'erase' | 'reverseDraw' | 'shrink' | `plugin:${string}`;
export interface Exit {
  kind: ExitKind;
  duration: number;
  /** seconds after the element's slot (draw + emphasis + pause) ends */
  delay: number;
  direction: Direction;
}

export interface MotionPoint { x: number; y: number }

/**
 * Moves an element along a route (e.g. a bird flying across the board while its
 * GIF flaps). The route goes through `points`: offsets in canvas units from the
 * element's centre, the first one normally {0, 0}. The element travels from the
 * first point to the last and stays at the end.
 */
export interface MotionPath {
  points: MotionPoint[];
  /** seconds to travel the whole route */
  duration: number;
  /** seconds after the element has appeared (drawn) before it sets off */
  delay: number;
  /** curve through the points (default) or straight lines between them */
  smooth?: boolean;
  easing?: MotionEasing;      // default 'easeInOut'
  /** turn to face the direction of travel */
  orient?: boolean;
  /** with `orient`: which way the picture itself faces, so that side leads (default 'right') */
  facing?: Direction;
}

/** Raster picture attached to an 'image' element. */
export interface ImageRef {
  src: string;      // data: URL (embedded so export can rasterize it)
  width: number;    // natural pixel size
  height: number;
}

/**
 * A video clip on the board. The element is a picture (its `image` is the
 * poster frame, shown while editing and as the thumbnail); this says which
 * frame of the clip shows at each moment of the video.
 */
export interface VideoRef {
  src: string;      // data:video/… URL, embedded like pictures
  duration: number; // seconds
  /** play again from `start` when it reaches the end (otherwise it stops on the last frame) */
  loop?: boolean;
  /** seconds skipped at the beginning of the file */
  start?: number;
  /** the file has a sound track (it is never played from the board: add it to the timeline) */
  hasAudio?: boolean;
}

/** A picture behind everything, filling the video frame. */
export interface BackgroundImage {
  src: string;      // data: URL
  width: number;
  height: number;
  /** 0 – 1, default 1 */
  opacity?: number;
  /** cover: fill the frame (default); contain: show the whole picture */
  fit?: 'cover' | 'contain';
}

/** Fractions (0..1) trimmed from each side of an image. */
export interface Crop { left: number; top: number; right: number; bottom: number }

export type ChartType = 'bar' | 'line' | 'pie' | 'donut' | 'gauge';

export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}

/**
 * The data and look of a chart element. The chart is drawn as ordinary paths
 * (so the hand draws it like anything else); this keeps what they were made
 * from, so the chart can be changed and drawn again.
 */
export interface ChartSpec {
  type: ChartType;
  title?: string;
  /** one per bar or point or slice */
  labels: string[];
  series: ChartSeries[];
  /** colours for bars or slices when there is one series (default: the built-in palette) */
  colors?: string[];
  /** size of the drawing, in canvas units at scale 1 */
  width: number;
  height: number;
  /** font id (see textToPaths FONTS), default the handwriting font */
  font?: string;
  fontSize?: number;
  /** colour of axes, labels and the title (default: the paper's ink) */
  textColor?: string;
  /** 0 = clean lines, 1 = hand-drawn, 2 or more = very rough */
  roughness: number;
  /** bars and slices: filled with colour, shaded with pencil lines, or outlines only */
  fill: 'solid' | 'hachure' | 'none';
  showValues: boolean;
  prefix?: string;
  suffix?: string;
  /** gauge: the value that fills it (default 100) */
  max?: number;
  /** the same seed always gives the same wobble */
  seed?: number;
  /** the numbers count up from 0 to their value as the hand reaches them */
  countUp?: boolean;
}

/** A number on a chart that counts up while the chart is drawn. */
export interface ChartCounter {
  /** where it is written: its baseline, in the element's own units */
  x: number;
  y: number;
  size: number;
  align: 'left' | 'center' | 'right';
  color: string;
  value: number;
  /** decimals shown while it counts (those of the value, at most 2) */
  decimals: number;
  prefix: string;
  suffix: string;
  /** how many of the element's paths the hand draws before it reaches this number */
  after: number;
}

/** The counting numbers of a chart, and the letters they are written with. */
export interface ChartCounters {
  /** each character's outline at size 100 (baseline at 0) and its width */
  glyphs: Record<string, { d: string; w: number }>;
  items: ChartCounter[];
}

/** A frame around a picture or video clip, e.g. a presenter in a circle. */
export interface MediaFrame {
  shape: 'circle' | 'squircle' | 'rounded' | 'ring';
  /** border colour, or 'none' */
  border: string;
  /** border width in canvas px */
  borderWidth: number;
  /** a hand-drawn border that wobbles a little */
  sketchy?: boolean;
  shadow?: boolean;
}

/** A stretch of the timeline, in seconds. */
export interface TimeSpan { start: number; end: number }

/** A cartoon presenter whose mouth moves with a voice, and who blinks. */
export interface AvatarSpec {
  hair: 'short' | 'long' | 'curly' | 'bun' | 'none';
  skin: string;
  hairColor: string;
  shirt: string;
  /** the circle behind it, or 'none' */
  backdrop: string;
  glasses?: boolean;
  /** the lane whose loudness moves the mouth (default: voice) */
  lane?: AudioLaneKind;
}

/** How loud a lane is over the timeline, 0..1 at `rate` values a second (worked out from the audio; never saved). */
export interface VoiceLevels {
  rate: number;
  values: Float32Array;
}

/** How a presenter (a pinned clip or avatar in a corner) behaves over time. */
export interface PresenterSettings {
  /** times when it grows to fill the screen, then goes back to its corner */
  fullScreen?: TimeSpan[];
  /** slide to the other side while what is being drawn would be under it */
  dodge?: boolean;
}

/** How the camera frames an element while it is being drawn. */
export type CameraMode = 'auto' | 'whole' | 'previous' | 'custom' | 'scene';

export interface CameraView {
  cx: number;   // canvas coords of the view centre
  cy: number;
  zoom: number; // 1 = whole artboard fits the frame; 2 = 2× magnification
}

export interface DrawElement {
  id: string;
  kind: ElementKind;
  label: string;              // shown on the timeline card
  paths: string[];            // SVG path 'd' strings in local units
  /** per-path colour overrides for imported coloured artwork (null → element colour) */
  pathFills?: (string | null)[];
  pathStrokes?: (string | null)[];
  fillRule?: 'nonzero' | 'evenodd';
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;        // in canvas px (divided by scale at render time)
  fillAfterDraw: boolean;

  // transform (applied via a wrapping <g transform=...>)
  x: number;
  y: number;
  scale: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  opacity?: number;           // 0..1, default 1
  crop?: Crop;                // images only
  /** pictures and video clips: a circle or other shape with a border (presenter bubbles) */
  frame?: MediaFrame | null;
  /**
   * Stays in the same place in the video frame when the camera moves or zooms,
   * like a presenter in the corner. Its position is read against the whole board view.
   */
  pinned?: boolean;
  /** a pinned presenter: full screen at times, and out of the drawing's way */
  presenter?: PresenterSettings;
  /**
   * When a presenter that dodges is on the other side (worked out from the
   * camera each time the video is drawn; never saved).
   */
  dodgeSpans?: TimeSpan[];
  /** per-path stroke widths in the element's own units (they grow with it); null → strokeWidth */
  pathWidths?: (number | null)[];
  /** a talking avatar: what its paths were drawn from */
  avatar?: AvatarSpec;
  /** how loud its lane is over time (worked out each time the video is drawn; never saved) */
  talk?: VoiceLevels;
  /** a chart: what its paths were drawn from */
  chart?: ChartSpec;
  /** a chart whose numbers count up: they are drawn as they count, not as paths */
  counters?: ChartCounters;

  // editing state
  locked?: boolean;           // can't be moved/selected on the canvas
  hidden?: boolean;           // left out of the video and the timeline
  /** stacking offset on top of play order (bring forward / send backward) */
  layer?: number;
  /** elements this one was made from, so it can be ungrouped */
  groupChildren?: DrawElement[];
  /** scene this element belongs to (Project.scenes) */
  sceneId?: string;

  // timeline — VideoScribe model: elements play one after another.
  // startTime is derived from the sequence (see rechain in the store).
  startTime: number;          // seconds; when drawing starts
  drawDuration: number;       // "Animate": seconds to draw this element
  pauseAfter: number;         // "Pause": camera holds on it after drawing
  transitionIn: number;       // "Transition": camera travel time into it
  /** start together with the previous element instead of after it */
  withPrevious?: boolean;
  style: DrawStyle;
  slideFrom: Direction;       // direction for slide / wipe entrances and wipe reveals
  easing?: MotionEasing;      // for fade / slide / wipe / scale entrances
  strokeOrder?: StrokeOrder;
  revealMode?: RevealMode;    // images with style 'draw'
  emphasis?: Emphasis | null;
  /** travel along a path after appearing; overlaps later elements like an exit does */
  motion?: MotionPath | null;
  exit?: Exit | null;
  zIndex: number;             // play order (stacking = play order + layer)

  // raster image (kind === 'image'); `paths` then holds the scribble-reveal path
  image?: ImageRef;
  /** a video clip: `image` is then its poster frame */
  video?: VideoRef;

  // camera
  camera: CameraMode;
  cameraZoom: number;         // auto-framing tightness multiplier (0.5 – 2)
  customCamera?: CameraView;

  // hand override (undefined → project default)
  hand?: HandStyle;

  // text-only metadata (for re-editing)
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: 'normal' | 'bold';
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;        // multiple of the font size, default 1.25
  letterSpacing?: number;     // em, default 0
  rtl?: boolean;              // right-to-left text (Hebrew etc.)
}

export type AudioLaneKind = 'music' | 'voice' | 'sfx';

/** A decoded audio file or recording. Clips reference it by id. */
export interface AudioSource {
  id: string;
  name: string;
  blob: Blob;                 // original bytes (for export + persistence)
  buffer: AudioBuffer;        // decoded, for waveform + playback
  duration: number;           // seconds
}

/** A piece of a source placed on the timeline (splitting yields two clips). */
export interface AudioClip {
  id: string;
  name: string;
  lane: AudioLaneKind;
  sourceId: string;
  startTime: number;          // timeline position, seconds
  offset: number;             // seconds into the source where the clip begins
  duration: number;           // clip length on the timeline
  volume: number;             // 0..1.5
  fadeIn: number;             // seconds
  fadeOut: number;            // seconds
  muted: boolean;
  solo?: boolean;
  /** clip follows this scene when scenes are reordered */
  sceneId?: string;
  /** the words spoken in this clip */
  transcript?: string;
  /** subtitles for those words, in seconds into the source, so they follow the clip */
  cues?: SubtitleCue[];
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  /** when each word is said, in the same seconds as start and end (else spread over the line) */
  words?: SubtitleWord[];
}

/** One word of a subtitle line, for word-by-word captions. */
export interface SubtitleWord {
  text: string;
  start: number;
  end: number;
  /** a key word: it pops bigger and takes the accent colour */
  emphasis?: boolean;
  /** its own colour, in place of the accent */
  color?: string;
}

export type SubtitlePosition = 'top' | 'middle' | 'bottom';

/**
 * How the words of a line come in. 'plain' shows the line at once; the others
 * follow the voice word by word.
 */
export type CaptionStyle = 'plain' | 'highlight' | 'pop' | 'karaoke' | 'typewriter';

/** How subtitles look in the video. */
export interface SubtitleSettings {
  show: boolean;
  font: string;               // font family name
  size: number;               // px on a 1080p frame; scales with the output
  position: SubtitlePosition;
  color: string;
  box: boolean;               // dark band behind the words, else an outline
  /** word by word: default 'plain' (the whole line at once) */
  style?: CaptionStyle;
  /** colour of the word being said and of key words (default '#ffd60a') */
  accent?: string;
  /** words on screen at a time, 0 = the whole line (default 0) */
  group?: number;
  /** keep clear of the buttons phone apps lay over a vertical video (Shorts, TikTok, Reels) */
  safeArea?: boolean;
  /** subtitles from an imported .srt, in timeline seconds */
  cues?: SubtitleCue[];
}

export type PaperStyle = 'plain' | 'grid' | 'dots' | 'lined' | 'cream' | 'chalkboard' | 'kraft';

export type CameraEasing = 'easeOut' | 'linear' | 'cut';

export type SceneTransition = 'cut' | 'fade' | 'wipe';

/** A named, contiguous run of elements in play order. */
export interface Scene {
  id: string;
  name: string;
  transition: SceneTransition;     // how the picture changes when this scene starts
  transitionDuration: number;      // seconds
  /** paper overrides for this scene (undefined → project defaults) */
  background?: string;
  paper?: PaperStyle;
  /** a picture behind this scene (undefined → the project's, if any) */
  backgroundImage?: BackgroundImage;
  /** clear the board when this scene starts (previous elements vanish) */
  clearBefore?: boolean;
}

export interface Marker {
  id: string;
  time: number;
  name: string;
  color: string;
}

/** A hand photo the user uploaded (transparent PNG/WebP), with its pen tip. */
export interface CustomHand {
  id: string;
  name: string;
  src: string;        // data: URL
  width: number;
  height: number;
  tipX: number;       // pen tip in image pixels
  tipY: number;
  /** fraction of the frame height the hand image spans */
  frameFraction?: number;
}

export interface CustomFont {
  id: string;
  name: string;
  data: string;       // data: URL of the TTF/OTF
}

export interface Project {
  name: string;
  width: number;              // artboard px, default 1920
  height: number;             // default 1080
  fps: number;                // default 30
  /** preferred output height for render()/the CLI when none is given (e.g. 720, 1080, 2160); default 1080 */
  exportHeight?: number;
  background: string;         // paper colour, default '#ffffff'
  paper: PaperStyle;
  /** a picture behind the whole video (a scene can have its own) */
  backgroundImage?: BackgroundImage;
  duration: number;           // total timeline length, seconds (derived)
  hand: HandStyle;            // default drawing hand
  cameraEasing: CameraEasing;
  /** auto-framing: fraction of the frame an element fills (0.25 tight … 0.9 wide) */
  cameraFill: number;
  zoomAtEnd: boolean;         // pull back to the whole scribe at the end
  endHold: number;            // seconds to hold the final frame
  scenes?: Scene[];
  markers?: Marker[];
  /** hand image offset from the pen tip, in fractions of the hand height */
  handOffset?: { x: number; y: number };
  /** 0 = hand sits exactly on the stroke, 1 = heavily smoothed motion */
  handSmoothing?: number;
  customHands?: CustomHand[];
  fonts?: CustomFont[];
  subtitles?: SubtitleSettings;
}
