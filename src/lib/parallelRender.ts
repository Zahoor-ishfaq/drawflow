// Fast export path: frames are painted with the Canvas2D renderer (a couple
// of milliseconds each) and pushed through several VideoEncoders at once,
// each encoding its own contiguous segment of the video. WebCodecs runs the
// codecs on their own threads (or on the graphics card), so encoding scales
// with the CPU cores while the main thread only paints. The compressed chunks
// are muxed in order. Video clips are read in one pass per lane (video.ts).
//
// Why not Web Workers: reading pixels out of a worker's OffscreenCanvas
// round-trips through the GPU process (~100 ms a frame in Chromium), which
// is slower than everything else combined. Main-thread canvases are cheap
// to capture, and the painter is nowhere near the bottleneck.

import { allHands, type HandDef } from '../assets/hands';
import { cameraAt, viewBoxFor } from './camera';
import {
  handFrameAt, paperAt, sceneOverlayAt, videoClipsAt, visibleAt, type RenderContext,
} from './renderFrame';
import { createCanvasPainter, type CanvasAssets, type FrameSpec } from './canvasRender';
import { prepareGifs } from './gif';
import { VideoFrames } from './video';
import { subtitleSpriteAt } from './subtitleSprite';

export interface RawChunk {
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: ArrayBuffer;
}

export interface ParallelOptions {
  ctx: RenderContext;
  outW: number;
  outH: number;
  fps: number;
  /** first frame time (seconds) and total number of frames */
  start: number;
  totalFrames: number;
  videoConfig: VideoEncoderConfig;
  keyEvery: number;
  signal?: AbortSignal;
  /** compressed chunks of one segment, delivered strictly in order */
  onSegment: (chunks: RawChunk[], description: ArrayBuffer | null, colorSpace: VideoColorSpaceInit | null) => void;
  onProgress?: (done: number) => void;
  /** override the number of concurrent encoders */
  lanes?: number;
  /** the encoder is the graphics card's: a few at once is its limit (GeForce drivers allow 3-8 sessions) */
  hardware?: boolean;
}

export interface ParallelStats {
  lanes: number;
  paintMs: number;
  captureMs: number;
  waitMs: number;
  initMs: number;
  /** time spent waiting for video clip frames */
  clipMs: number;
  /** how each video clip was read (for the export details) */
  clips: string[];
}

export function canRenderFast(): boolean {
  return typeof OffscreenCanvas !== 'undefined' && typeof VideoFrame !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' && typeof createImageBitmap !== 'undefined' &&
    typeof Path2D !== 'undefined';
}

async function bitmapFromDataUrl(src: string): Promise<ImageBitmap> {
  const blob = await (await fetch(src)).blob();
  return createImageBitmap(blob);
}

/** Frame description for the painter: everything except pixels. */
export function frameSpec(ctx: RenderContext, t: number, outW: number, outH: number): FrameSpec {
  const { project, ordered, timeline } = ctx;
  const view = viewBoxFor(cameraAt(t, timeline, project), project);
  const h = handFrameAt(ordered, t, project, timeline);
  return {
    t,
    view,
    hand: h ? { defId: h.def.id, x: h.x, y: h.y, scale: h.scale, offset: h.offset } : null,
    paper: paperAt(ctx, t),
    overlay: sceneOverlayAt(t, ctx.scenes),
    elementIds: visibleAt(ctx, t).map((e) => e.id),
    subtitle: subtitleSpriteAt(ctx, t, outW, outH),
  };
}

/** Decode every picture and hand photo the scribe uses. */
export async function loadCanvasAssets(ctx: RenderContext): Promise<CanvasAssets> {
  const { project } = ctx;
  const images = new Map<string, ImageBitmap>();
  await prepareGifs(ctx.stacked.map((e) => e.image?.src));
  for (const el of ctx.stacked) {
    if (el.kind === 'image' && el.image) images.set(el.id, await bitmapFromDataUrl(el.image.src));
  }
  const used = new Set<string>([project.hand, ...ctx.ordered.map((e) => e.hand ?? project.hand)]);
  const hands = new Map<string, { def: HandDef; bitmap: ImageBitmap }>();
  for (const def of allHands(project)) {
    if (used.has(def.id)) hands.set(def.id, { def, bitmap: await bitmapFromDataUrl(def.src) });
  }
  const backgrounds = new Map<string, ImageBitmap>();
  for (const img of [project.backgroundImage, ...(project.scenes ?? []).map((s) => s.backgroundImage)]) {
    if (img?.src && !backgrounds.has(img.src)) backgrounds.set(img.src, await bitmapFromDataUrl(img.src));
  }
  return { images, hands, backgrounds };
}

interface Lane {
  from: number;
  to: number;
  next: number;              // next frame index to submit
  canvas: OffscreenCanvas;
  painter: ReturnType<typeof createCanvasPainter>;
  /** this lane's own video decoders, so lanes never wait on each other's seeks */
  video: VideoFrames | null;
  encoder: VideoEncoder;
  chunks: RawChunk[];
  description: ArrayBuffer | null;
  colorSpace: VideoColorSpaceInit | null;
  done: boolean;
}

function laneCount(opts: ParallelOptions): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  let override = opts.lanes;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('drawflow.exportLanes') : null;
    if (raw && !override) override = parseInt(raw, 10) || undefined;
  } catch { /* ignore */ }
  // one encoder per physical core (hardwareConcurrency counts hyper-threads;
  // a third encoder on a 2-core machine measured slower than two). The graphics
  // card's encoder: two at once (measured about 45% faster than one; a third
  // added nothing)
  const auto = opts.hardware ? 2 : Math.max(1, Math.floor(cores / 2));
  return Math.max(1, Math.min(override ?? auto, 6, Math.ceil(opts.totalFrames / opts.fps)));
}

/** Milliseconds without any encoder output before the export gives up on this renderer. */
const STALL_MS = 30_000;

/**
 * Paint and encode every frame, several segments at a time. Resolves with
 * timing stats once the last segment has been delivered in order.
 */
export async function renderAndEncodeParallel(opts: ParallelOptions): Promise<ParallelStats> {
  const { ctx, outW, outH, fps, start, totalFrames, signal, keyEvery } = opts;
  const lanes = laneCount(opts);
  const segSize = Math.ceil(totalFrames / lanes);
  const frameMicros = 1e6 / fps;
  const stats: ParallelStats = { lanes, paintMs: 0, captureMs: 0, waitMs: 0, initMs: 0, clipMs: 0, clips: [] };

  const tInit = performance.now();
  const assets = await loadCanvasAssets(ctx);
  // when an encoder last moved: it can stop answering for good (a crashed graphics
  // driver, say), and then waiting on it would hang the export
  let lastMoved = performance.now();
  const elements = new Map(ctx.stacked.map((e) => [e.id, e]));
  const hasVideo = ctx.stacked.some((e) => e.video);
  let failure: Error | null = null;

  const pool: Lane[] = [];
  for (let s = 0; s < lanes; s++) {
    const from = s * segSize;
    const to = Math.min(totalFrames, from + segSize);
    if (from >= to) break;
    // one canvas per lane so encoders never wait on each other's readbacks
    const laneCanvas = new OffscreenCanvas(outW, outH);
    const lane: Lane = {
      from, to, next: from, chunks: [], description: null, colorSpace: null, done: false,
      canvas: laneCanvas,
      painter: createCanvasPainter(laneCanvas, ctx.project, elements, assets),
      video: hasVideo ? new VideoFrames() : null,
      encoder: null as unknown as VideoEncoder,
    };
    lane.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        lastMoved = performance.now();
        const data = new ArrayBuffer(chunk.byteLength);
        chunk.copyTo(data);
        lane.chunks.push({ type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration ?? 0, data });
        const cs = meta?.decoderConfig?.colorSpace;
        if (cs && !lane.colorSpace) lane.colorSpace = { primaries: cs.primaries, transfer: cs.transfer, matrix: cs.matrix, fullRange: cs.fullRange };
        const desc = meta?.decoderConfig?.description;
        if (desc && !lane.description) {
          lane.description = desc instanceof ArrayBuffer ? desc.slice(0) : (desc as ArrayBufferView).buffer.slice(0) as ArrayBuffer;
        }
      },
      error: (e) => { failure = e; },
    });
    lane.encoder.configure(opts.videoConfig);
    pool.push(lane);
  }
  stats.initMs = performance.now() - tInit;

  const check = () => {
    if (signal?.aborted) throw Object.assign(new Error('Export cancelled.'), { name: 'AbortError' });
    if (failure) throw failure;
    if (performance.now() - lastMoved > STALL_MS) throw new Error(`The video encoder stopped responding for ${STALL_MS / 1000} s (the graphics driver may have crashed).`);
  };
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** An encoder's flush, given up on when the encoders stop moving. */
  const flushed = (encoder: VideoEncoder) => new Promise<void>((resolve, reject) => {
    const watch = setInterval(() => { try { check(); } catch (e) { clearInterval(watch); reject(e); } }, 1000);
    encoder.flush().then(() => { clearInterval(watch); resolve(); }, (e) => { clearInterval(watch); reject(e); });
  });

  try {
    let submitted = 0;
    let lastProgress = 0;
    // every lane runs its own loop; they interleave at the back-pressure awaits
    await Promise.all(pool.map(async (lane) => {
      for (let i = lane.from; i < lane.to; i++) {
        check();
        while (lane.encoder.encodeQueueSize > 4) {
          const tw = performance.now();
          await sleep(1);
          stats.waitMs += performance.now() - tw;
          check();
        }
        const t = start + i / fps;
        const tc = performance.now();
        const media = lane.video ? await lane.video.frames(videoClipsAt(ctx, t)) : undefined;
        stats.clipMs += performance.now() - tc;
        check();
        let t0 = performance.now();
        lane.painter.paint(frameSpec(ctx, t, outW, outH), media);
        stats.paintMs += performance.now() - t0; t0 = performance.now();
        const frame = new VideoFrame(lane.canvas, { timestamp: Math.round(i * frameMicros), duration: Math.round(frameMicros) });
        try {
          // an empty queue counts as moving: the encoder has taken everything so far
          if (lane.encoder.encodeQueueSize === 0) lastMoved = performance.now();
          lane.encoder.encode(frame, { keyFrame: i === lane.from || i % keyEvery === 0 });
        } finally {
          frame.close();
        }
        stats.captureMs += performance.now() - t0;
        lane.next = i + 1;
        submitted++;
        if (submitted - lastProgress >= 8) { lastProgress = submitted; opts.onProgress?.(submitted); await sleep(0); }
      }
    }));
    stats.clips = [...new Set(pool.flatMap((lane) => lane.video?.report() ?? []))];
    // drain and deliver in order
    for (const lane of pool) {
      check();
      lastMoved = performance.now();
      await flushed(lane.encoder);
      check();
      lane.encoder.close();
      lane.done = true;
      opts.onSegment(lane.chunks, lane.description, lane.colorSpace);
      opts.onProgress?.(lane.to);
    }
    return stats;
  } finally {
    for (const lane of pool) {
      try { if (lane.encoder.state !== 'closed') lane.encoder.close(); } catch { /* noop */ }
    }
    for (const lane of pool) lane.video?.close();
    for (const b of assets.images.values()) b.close();
    for (const h of assets.hands.values()) h.bitmap.close();
    for (const b of assets.backgrounds?.values() ?? []) b.close();
  }
}
