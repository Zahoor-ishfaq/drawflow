#!/usr/bin/env node
// DrawFlow MCP server (stdio): lets an AI assistant build whiteboard videos
// end to end — create a project, add scenes of text / SVG / pictures, narrate
// them, preview frames and render the video — without the editor.
//
// It keeps one headless DrawFlow open (cli/app-session.mjs, the same session
// the CLI renders with) and does everything through window.DrawFlow, so
// projects are ordinary .drawflow.json files built by the editor's own code.
// Text voiceovers use the built-in offline voice (electron/voice-core.cjs),
// handed to the page the way the desktop app hands it over.
//
// Environment:
//   DRAWFLOW_PROJECTS   folder for projects (default: ~/Documents/DrawFlow)
//   DRAWFLOW_MODELS     folder for the voice model (default: the desktop app's)
//   DRAWFLOW_BROWSER    Chromium/Chrome/Edge executable (default: Chrome, Edge, Chromium)
//   DRAWFLOW_BROWSER_ARGS  extra browser switches, e.g. --disable-gpu

// stdout carries the protocol: anything a library prints goes to stderr instead
console.log = console.info = console.debug = (...a) => console.error(...a);

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFile, writeFile, readdir, rename, mkdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, startApp, renderToFile } from '../cli/app-session.mjs';
import systemFonts from '../electron/system-fonts.cjs';

const { findSystemFont } = systemFonts;

const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const PROJECTS = path.resolve(process.env.DRAWFLOW_PROJECTS || path.join(os.homedir(), 'Documents', 'DrawFlow'));
/** Same folder as the desktop app's userData/models, so the voice model is downloaded once for both. */
const MODELS = process.env.DRAWFLOW_MODELS || path.join(
  process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
      : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')),
  'drawflow', 'models');
/** Present once the listening model (offline word timing) is downloaded; as in electron/voice-core.cjs. */
const WORDS_MODEL_FILE = 'onnx-community/whisper-base_timestamped/onnx/decoder_model_merged_quantized.onnx';

const log = (...a) => console.error('[drawflow-mcp]', ...a);

// --- the headless app ---------------------------------------------------------

let voice = null;
let voiceDownload = null;   // percent while the model downloads, reported by check_job
/** The built-in voice, loaded on first use (the model downloads once, ~92 MB). */
async function builtInVoice() {
  if (!voice) {
    const core = await import('../electron/voice-core.cjs');
    const { createVoice } = core.default ?? core;
    voice = createVoice({
      modelsDir: MODELS,
      onProgress: (loaded, total, what) => {
        voiceDownload = Math.floor((100 * loaded) / total);
        log(`downloading the ${what === 'words' ? 'listening' : 'voice'} model… ${voiceDownload}%`);
        if (loaded >= total) voiceDownload = null;
      },
    });
  }
  return voice;
}

let app = null;
async function session() {
  if (app) return app;
  log('starting DrawFlow (headless)…');
  app = await startApp({
    executable: process.env.DRAWFLOW_BROWSER || undefined,
    onPageError: (e) => log('page error:', String(e).slice(0, 300)),
    prepare: async (context) => {
      // the page's built-in voice calls window.drawflow.voiceSpeak — as in the desktop app
      await context.exposeFunction('__drawflowSpeak', async (text, voiceId, speed) => Buffer.from(await (await builtInVoice()).speak(text, voiceId, speed ?? 1)).toString('base64'));
      // and hears when each word is said (window.drawflow.voiceTranscribe), the samples as base64 float32
      await context.exposeFunction('__drawflowHear', async (b64, language) => {
        const bytes = Buffer.from(b64, 'base64');
        const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
        return (await builtInVoice()).transcribe(new Float32Array(pcm), language);
      });
      // Chinese, Japanese and Korean text on the board needs a font from this computer (window.drawflow.systemFont)
      await context.exposeFunction('__drawflowSystemFont', (script, style) => {
        const found = findSystemFont(script, style);
        return found ? { file: found.file, b64: found.data.toString('base64') } : null;
      });
      const wordsDownloaded = existsSync(path.join(MODELS, WORDS_MODEL_FILE));
      await context.addInitScript((ready) => { window.__drawflowWordsReady = ready; }, wordsDownloaded);
      await context.addInitScript(() => {
        window.drawflow = {
          voiceSpeak: async (text, voiceId, speed) => {
            try {
              const b64 = await window.__drawflowSpeak(text, voiceId, speed);
              return { wav: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) };
            } catch (e) {
              return { error: String(e?.message ?? e) };
            }
          },
          voiceTranscribe: async (pcm, language) => {
            try {
              const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
              let bin = '';
              for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
              return await window.__drawflowHear(btoa(bin), language);
            } catch (e) {
              return { error: String(e?.message ?? e) };
            }
          },
          voiceStatus: async () => ({ downloaded: true, wordsDownloaded: !!window.__drawflowWordsReady }),
          systemFont: async (script, style) => {
            const found = await window.__drawflowSystemFont(script, style);
            if (!found) return { error: 'No font with these letters was found on this computer.' };
            const res = await fetch(`data:application/octet-stream;base64,${found.b64}`);
            return { file: found.file, data: new Uint8Array(await res.arrayBuffer()) };
          },
        };
      });
    },
  }).catch((e) => { app = null; throw e; });
  app.page.on('close', () => { app = null; });
  return app;
}

// one tool call at a time: they share one open document
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}

// --- projects -------------------------------------------------------------------

const slug = (s) => String(s).trim().toLowerCase().replace(/\.drawflow\.json$|\.json$/i, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'untitled';

async function projectFiles() {
  await mkdir(PROJECTS, { recursive: true });
  return (await readdir(PROJECTS)).filter((f) => f.endsWith('.drawflow.json')).map((f) => path.join(PROJECTS, f));
}

/** A project by file path, file name or title. */
async function resolveProject(ref) {
  if (!ref || !String(ref).trim()) throw new Error('Name the project (its title, file name or path).');
  const candidates = [path.resolve(ref), path.join(PROJECTS, ref), path.join(PROJECTS, `${slug(ref)}.drawflow.json`)];
  for (const c of candidates) if (c.endsWith('.json') && existsSync(c)) return c;
  const known = (await projectFiles()).map((f) => path.basename(f, '.drawflow.json'));
  throw new Error(`No project "${ref}" in ${PROJECTS}.${known.length ? ` Projects: ${known.join(', ')}.` : ' Create one with create_project.'}`);
}

async function writeAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

/** Open the project in the app, run `fn(page)`, and save it back if `save`. */
async function withProject(ref, fn, { save = true } = {}) {
  const file = await resolveProject(ref);
  const { page } = await session();
  const load = await page.evaluate((j) => window.DrawFlow.loadProject(j), await readFile(file, 'utf8'));
  const result = await fn(page, file, load.problems);
  if (save) await writeAtomic(file, await page.evaluate(() => window.DrawFlow.saveProject()));
  return result;
}

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.webm': 'audio/webm',
};

const VIDEO_MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

async function readMedia(file, kind) {
  const abs = path.resolve(file);
  if (!existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (kind === 'video') {
    if (!VIDEO_MIME[ext]) throw new Error(`${path.basename(abs)} is not a supported video file (${Object.keys(VIDEO_MIME).join(', ')}).`);
    const size = (await stat(abs)).size;
    if (size > 100 * 1024 * 1024) throw new Error(`${path.basename(abs)} is ${Math.round(size / 1048576)} MB; videos can be up to 100 MB.`);
    return { base64: (await readFile(abs)).toString('base64'), mime: VIDEO_MIME[ext], name: path.basename(abs, ext) };
  }
  const mime = MIME[ext];
  if (!mime || !mime.startsWith(kind)) throw new Error(`${path.basename(abs)} is not a supported ${kind} file (${Object.keys(MIME).filter((k) => MIME[k].startsWith(kind)).join(', ')}).`);
  return { base64: (await readFile(abs)).toString('base64'), mime, name: path.basename(abs, path.extname(abs)) };
}

/** "1080p", "720p", "4k", "1920x1080", "1080x1920", "vertical", "square" → canvas + output height. */
function parseResolution(res = '1080p') {
  const r = String(res).trim().toLowerCase();
  const named = { '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '2k': [2560, 1440], '4k': [3840, 2160], '2160p': [3840, 2160], 'vertical': [1080, 1920], '9:16': [1080, 1920], 'square': [1080, 1080], '1:1': [1080, 1080], '16:9': [1920, 1080] };
  let w; let h;
  if (named[r]) [w, h] = named[r];
  else {
    const m = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/.exec(r);
    if (!m) throw new Error(`Resolution "${res}" not understood — use 720p, 1080p, 1440p, 4k, vertical, square or WIDTHxHEIGHT.`);
    [w, h] = [parseInt(m[1], 10), parseInt(m[2], 10)];
  }
  // the canvas keeps the editor's 1920-wide layout scale; the output size is the render height
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const canvas = w >= h ? { width: 1920, height: even((1920 * h) / w) } : { width: even((1920 * w) / h), height: 1920 };
  return { ...canvas, exportHeight: even(h), label: `${w}x${h}` };
}

const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 2) }] });
/** The message alone: errors thrown inside the app arrive as "page.evaluate: Error: …" plus a stack. */
const failure = (e) => ({
  isError: true,
  content: [{ type: 'text', text: String(e?.message ?? e).replace(/^page\.evaluate: /, '').replace(/^Error: /, '').split(/\n\s+at /)[0].trim() }],
});

// Clients give up on a tool call after about a minute (Claude Desktop does, and so does the MCP SDK by
// default), and a render or the voice model's first download takes longer. So those calls run as jobs: the
// call answers within ANSWER_WITHIN, with the result or with a job id for check_job, and the work carries on.
const ANSWER_WITHIN = 30_000;
const jobs = new Map();
let jobCount = 0;
let running = null;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const busy = () => failure(new Error(`DrawFlow is busy with ${running.what}. Call check_job with job "${running.id}" and try again when it is done.`));

async function jobStatus(j) {
  let percent = null;
  if (j.kind === 'render') {
    // each stage of a render counts from 0 again: report the furthest it has been
    try { j.percent = Math.max(j.percent ?? 0, Math.round(100 * await app.page.evaluate(() => window.DrawFlow.store.getState().exportProgress))); } catch { /* page busy */ }
    percent = j.percent ?? null;
  }
  return text({
    status: 'working', job: j.id, what: j.what, seconds: Math.round((Date.now() - j.started) / 1000),
    ...(percent !== null ? { percent } : {}),
    ...(voiceDownload !== null ? { downloadingVoiceModelPercent: voiceDownload } : {}),
    next: `Call check_job with job "${j.id}". The work continues in the background.`,
  });
}

/** Wrap a handler: serialized, errors returned as tool errors, refused politely while a job holds the document. */
const tool = (fn) => async (args, extra) => (running ? busy() : serial(() => fn(args, extra)).catch(failure));

/** Wrap a handler that can outlast a client's patience: see ANSWER_WITHIN. */
const job = (kind, what, fn) => async (args, extra) => {
  if (running) return busy();
  const j = { id: `${kind}-${++jobCount}`, kind, what: what(args), started: Date.now(), result: null };
  running = j;
  jobs.set(j.id, j);
  if (jobs.size > 20) jobs.delete(jobs.keys().next().value);
  j.done = serial(() => fn(args, extra)).catch(failure).then((r) => { j.result = r; running = null; return r; });
  return Promise.race([j.done, pause(ANSWER_WITHIN).then(() => j.result ?? jobStatus(j))]);
};

// --- server ---------------------------------------------------------------------

const INSTRUCTIONS = `DrawFlow makes whiteboard-animation videos: a hand draws words and pictures while a narrator speaks.
To make a video: create_project, then for each scene add_scene and add_voiceover, then get_preview to check the scenes, then render.
Good videos: 3 to 8 scenes, one idea per scene, 1 or 2 spoken sentences per scene. Keep on-screen text to a few words (the narration says the rest) and pair it with one picture from the library.
For YouTube Shorts, TikTok or Reels use resolution "vertical" (9:16). Keep scene text very short there: the board is narrow.
Subtitles: narration text from add_voiceover becomes subtitles timed to the voice, also when you give audio_path with text. Call set_subtitles with show true to put them in the video, and choose font, size and position there. For a language other than English use a font that has its letters, such as Microsoft YaHei for Chinese.
To make something move across the board (a bird flying, a car driving), add it to a scene (an animated GIF keeps playing), then call add_motion_path with the route.
A video clip (MP4, WebM, MOV) goes in a scene as a content item of type video; it plays in the video, and the scene waits until it has played. With presenter true it becomes a talking head instead: a circle in the corner that stays put when the camera moves, floats over the scene (the drawing goes on while it plays) and puts its sound on the Voice lane. Put a presenter first in its scene to have it from the start; call set_presenter to have it fill the screen at chosen moments (an intro, a key point) or slide aside while something is drawn under it. Without a camera recording, add_avatar puts a cartoon presenter in the corner whose mouth moves with the voiceover. To give a scene its own background colour or a background picture, call set_background (leave out scene for the whole video).
Charts: add_chart makes a scene with a hand-drawn bar, line, pie, donut or gauge chart from your data; a chart can also be a content item of add_scene (type chart) next to text.
Word-by-word captions: set_subtitles with style pop, highlight, karaoke or typewriter (and words_at_a_time 2 to 4 for short-video captions), then mark_key_words for the words that should pop bigger in the accent colour.
add_voiceover and render can take minutes. If one answers with status "working", call check_job until it is done before doing anything else.
Finish by telling the user where the video file is.`;

const server = new McpServer({ name: 'drawflow', title: 'DrawFlow', version: VERSION }, { instructions: INSTRUCTIONS });

server.registerTool('create_project', {
  title: 'Create a DrawFlow project',
  description: `Create an empty whiteboard-animation project (a .drawflow.json file in ${PROJECTS}). Then add scenes with add_scene, narrate them with add_voiceover, check them with get_preview and make the video with render.`,
  inputSchema: {
    title: z.string().min(1).describe('Project title; also its file name.'),
    resolution: z.string().default('1080p').describe('Output size: 720p, 1080p, 1440p, 4k, vertical (1080x1920), square, or WIDTHxHEIGHT.'),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]).default(30).describe('Frame rate.'),
    paper: z.enum(['plain', 'grid', 'dots', 'lined', 'cream', 'chalkboard', 'kraft']).optional().describe('Board style (default plain white).'),
    overwrite: z.boolean().default(false).describe('Replace an existing project with the same name.'),
  },
}, tool(async ({ title, resolution, fps, paper, overwrite }) => {
  const res = parseResolution(resolution);
  await mkdir(PROJECTS, { recursive: true });
  const file = path.join(PROJECTS, `${slug(title)}.drawflow.json`);
  if (existsSync(file) && !overwrite) throw new Error(`A project "${slug(title)}" already exists (${file}). Pick another title or pass overwrite: true.`);
  const { page } = await session();
  await page.evaluate((s) => window.DrawFlow.newProject(s), { name: title, width: res.width, height: res.height, fps, exportHeight: res.exportHeight, ...(paper ? { paper } : {}) });
  await writeAtomic(file, await page.evaluate(() => window.DrawFlow.saveProject()));
  return text({ project: slug(title), file, title, resolution: res.label, fps, next: 'add_scene' });
}));

const item = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1).describe('Words to hand-write; \\n for line breaks. Keep it short (a title or key phrase).'), size: z.enum(['title', 'normal', 'small']).optional() }),
  z.object({ type: z.literal('svg'), svg: z.string().optional().describe('SVG markup. Line art (stroke, no fill) draws best.'), path: z.string().optional().describe('…or a path to an .svg file.'), label: z.string().optional() }),
  z.object({ type: z.literal('image'), path: z.string().describe('Path to a PNG, JPEG, WebP or GIF; it is revealed with a scribble.'), label: z.string().optional() }),
  z.object({ type: z.literal('video'), path: z.string().describe('Path to a video clip (MP4, WebM or MOV, up to 100 MB). It pops in and plays; the scene waits until it has played to the end. Its sound is not used, unless it is a presenter.'), label: z.string().optional(), loop: z.boolean().optional().describe('Play it again and again while it is on the board (default: play once and stop on the last frame).'), presenter: z.boolean().optional().describe('A talking head: shown in a circle in the bottom-right corner, staying put when the camera moves; the scene does not wait for it, and its sound goes on the Voice lane (so it can have subtitles).') }),
  z.object({ type: z.literal('library'), query: z.string().min(1).describe('Search the built-in library of 5,000+ drawings, e.g. "light bulb", "person thinking", "rocket".'), color: z.boolean().optional().describe('Coloured version where available.') }),
  z.object({ type: z.literal('chart'), chart: z.lazy(() => chartSchema).describe('A hand-drawn chart (see add_chart).') }),
]);

const chartSchema = z.object({
  type: z.enum(['bar', 'line', 'pie', 'donut', 'gauge']).describe('bar: compare amounts; line: change over time; pie or donut: parts of a whole; gauge: one value against a target.'),
  title: z.string().optional().describe('Written above the chart.'),
  labels: z.array(z.string()).max(40).default([]).describe('One per bar, point or slice, e.g. ["2023", "2024", "2025"]. For a gauge, one caption such as "of the target".'),
  values: z.array(z.number()).max(40).optional().describe('The values, one per label (a single series). For a gauge, one value.'),
  series: z.array(z.object({ name: z.string(), values: z.array(z.number()).max(40), color: z.string().optional() })).max(8).optional().describe('…or several series (bar and line charts), each with a value per label.'),
  colors: z.array(z.string()).max(40).optional().describe('Colours for the bars or slices, such as "#e63946" (default: a built-in palette).'),
  show_values: z.boolean().optional().describe('Write the values (percentages for pie and donut) on the chart (default true).'),
  count_up: z.boolean().optional().describe('The numbers count up from 0 to their value as the hand reaches them (default false).'),
  prefix: z.string().max(8).optional().describe('Before each value, e.g. "$".'),
  suffix: z.string().max(8).optional().describe('After each value, e.g. "%".'),
  max: z.number().positive().optional().describe('Gauge: the value that fills it (default 100).'),
  roughness: z.number().min(0).max(3).optional().describe('0 clean lines, 1 hand-drawn (default), 3 very rough.'),
  fill: z.enum(['solid', 'hachure', 'none']).optional().describe('Bars and slices: filled with colour (default), shaded with pencil strokes, or outlines.'),
});

/** The chart as the app's automation takes it. */
const chartInput = (c) => ({
  type: c.type, title: c.title, labels: c.labels, values: c.values, series: c.series, colors: c.colors,
  showValues: c.show_values, countUp: c.count_up, prefix: c.prefix, suffix: c.suffix, max: c.max, roughness: c.roughness, fill: c.fill,
});

server.registerTool('add_scene', {
  title: 'Add a scene',
  description: 'Append a scene to a project. Each scene gets its own part of the board (the camera moves to it and the board is cleared) and its items are hand-drawn one after another, laid out left to right. Content can be text, SVG, an image file, a video clip, a chart or a picture from the built-in library — one item or a list.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    content: z.union([item, z.array(item).min(1).max(6)]).describe('What the scene shows.'),
    name: z.string().optional().describe('Scene name (default "Scene N").'),
    draw_duration: z.number().positive().max(60).optional().describe('Seconds each item takes to draw (default: its own pace).'),
    hold_duration: z.number().min(0).max(60).optional().describe('Seconds the finished scene stays on screen.'),
    transition: z.enum(['cut', 'fade', 'wipe']).optional().describe('How the scene starts (default fade, cut for the first).'),
  },
}, tool(async ({ project, content, name, draw_duration, hold_duration, transition }) => {
  const items = [];
  for (const it of Array.isArray(content) ? content : [content]) {
    if (it.type === 'svg') {
      const svg = it.svg ?? (it.path ? await readFile(path.resolve(it.path), 'utf8') : null);
      if (!svg) throw new Error('An svg item needs "svg" markup or a "path" to an .svg file.');
      items.push({ type: 'svg', svg, label: it.label ?? (it.path ? path.basename(it.path, '.svg') : undefined) });
    } else if (it.type === 'image') {
      const media = await readMedia(it.path, 'image');
      items.push({ type: 'image', base64: media.base64, mime: media.mime, name: it.label ?? media.name });
    } else if (it.type === 'video') {
      const media = await readMedia(it.path, 'video');
      items.push({ type: 'video', base64: media.base64, mime: media.mime, name: it.label ?? media.name, loop: it.loop, presenter: it.presenter });
    } else if (it.type === 'chart') {
      items.push({ type: 'chart', chart: chartInput(it.chart) });
    } else items.push(it);
  }
  return withProject(project, async (page) => {
    const r = await page.evaluate((o) => window.DrawFlow.addScene(o), { name, items, drawDuration: draw_duration, holdDuration: hold_duration, transition });
    const total = await page.evaluate(() => window.DrawFlow.project.duration);
    return text({ scene: r.name, id: r.id, items: r.elements, starts: +r.start.toFixed(2), ends: +r.end.toFixed(2), projectDuration: +total.toFixed(2) });
  });
}));

server.registerTool('add_chart', {
  title: 'Add a chart scene',
  description: 'Append a scene with a hand-drawn chart: the hand draws the axes, then the bars, line or slices, then the numbers. Bar and line charts can have several series. Narrate it with add_voiceover like any scene; check it with get_preview.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    chart: chartSchema,
    name: z.string().optional().describe('Scene name (default "Scene N").'),
    draw_duration: z.number().positive().max(60).optional().describe('Seconds the chart takes to draw (default: 3 to 12, by how much there is).'),
    hold_duration: z.number().min(0).max(60).optional().describe('Seconds the finished chart stays on screen.'),
    transition: z.enum(['cut', 'fade', 'wipe']).optional().describe('How the scene starts (default fade, cut for the first).'),
  },
}, tool(async ({ project, chart, name, draw_duration, hold_duration, transition }) => withProject(project, async (page) => {
  const r = await page.evaluate((o) => window.DrawFlow.addScene(o), { name, items: [{ type: 'chart', chart: chartInput(chart) }], drawDuration: draw_duration, holdDuration: hold_duration, transition });
  const total = await page.evaluate(() => window.DrawFlow.project.duration);
  return text({ scene: r.name, id: r.id, starts: +r.start.toFixed(2), ends: +r.end.toFixed(2), projectDuration: +total.toFixed(2) });
})));

server.registerTool('add_voiceover', {
  title: 'Add a voiceover to a scene',
  description: 'Narrate a scene from an audio file, or from text spoken by the built-in offline voice (free, no key; the first use downloads its model, about 92 MB). Replaces the scene\'s previous voiceover. By default the drawing is retimed so each item is drawn while its phrase is spoken; later scenes move along.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    scene: z.string().describe('Scene name, id or number (1 = first).'),
    text: z.string().optional().describe('Narration to speak with the built-in voice. With audio_path, the words said in that audio: they become its subtitles.'),
    audio_path: z.string().optional().describe('…or a path to an audio file (WAV, MP3, M4A, OGG, FLAC, WebM).'),
    voice: z.string().optional().describe('Built-in voice for text (see list_voices; default af_heart).'),
    fit_drawing: z.boolean().default(true).describe('Retime the scene\'s drawing to the narration.'),
    exact_word_timing: z.boolean().optional().describe('Time each subtitle word to when it is really said, heard offline by the built-in listening model (the first use downloads it, about 76 MB). Default: only when that model is already downloaded. Best with word-by-word subtitle styles.'),
  },
}, job('voice', ({ scene }) => `the voiceover for scene ${scene}`, async ({ project, scene, text: words, audio_path, voice: voiceId, fit_drawing, exact_word_timing }) => {
  if (!words && !audio_path) throw new Error('Give "text" to speak or an "audio_path".');
  const audio = audio_path ? await readMedia(audio_path, 'audio') : undefined;
  return withProject(project, async (page) => {
    const r = await page.evaluate((o) => window.DrawFlow.addVoiceover(o), { scene, text: words, audio, voice: voiceId, fit: fit_drawing, exactWords: exact_word_timing });
    const total = await page.evaluate(() => window.DrawFlow.project.duration);
    return text({ scene: r.scene, voiceoverSeconds: r.duration, sceneStarts: +r.start.toFixed(2), sceneEnds: +r.end.toFixed(2), projectDuration: +total.toFixed(2) });
  });
}));

server.registerTool('add_motion_path', {
  title: 'Make an item travel along a path',
  description: 'Make one item of a scene travel along a route after it appears, for example a bird (an animated GIF) flying across the board while it flaps its wings. The route goes through the points in order, as a smooth curve unless straight is true; the item stays at the last point. Later items keep drawing meanwhile. Pass an empty points list to remove the path.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    scene: z.string().describe('Scene name, id or number (1 = first).'),
    item: z.number().int().min(1).default(1).describe('Which item of the scene, in drawing order (1 = first).'),
    points: z.array(z.tuple([z.number(), z.number()])).max(100).describe('The route as [x, y] offsets in pixels from the item\'s centre, in order; [0, 0] is where it starts. The board is the project size (1920x1080 for 1080p): e.g. [[-400, -250], [-900, -380]] flies up and to the left. Empty to remove.'),
    duration: z.number().min(0.1).max(600).default(3).describe('Seconds to travel the whole route.'),
    delay: z.number().min(0).max(600).default(0).describe('Seconds after the item has appeared before it sets off.'),
    easing: z.enum(['easeInOut', 'easeIn', 'easeOut', 'linear']).default('easeInOut').describe('Speed along the route: smooth start and stop, speed up, slow down, or constant.'),
    orient: z.boolean().default(false).describe('Turn the item so its front points along the route.'),
    facing: z.enum(['right', 'left', 'up', 'down']).default('right').describe('With orient: which way the picture itself faces (its front), e.g. "left" for a bird drawn flying to the left.'),
    straight: z.boolean().default(false).describe('Straight lines between the points instead of a curve.'),
  },
}, tool(async ({ project, scene, item, points, duration, delay, easing, orient, facing, straight }) => withProject(project, async (page) => {
  const r = await page.evaluate((o) => window.DrawFlow.setMotionPath(o), { scene, item, points, duration, delay, easing, orient, facing, straight });
  return text(r);
})));

server.registerTool('set_presenter', {
  title: 'Place a presenter and choose its moves',
  description: 'For a talking head (a video item added with presenter true, or any picture or clip, which then becomes one): choose its corner and size, the moments it grows to fill the screen (and then shrinks back to its corner), and whether it slides to the other side while something is drawn under it. The reply lists when it will move aside. Check moments with get_preview at a time.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    scene: z.string().optional().describe('Scene name, id or number (1 = first).'),
    item: z.number().int().min(1).default(1).describe('Which item of the scene, in drawing order (1 = first).'),
    element: z.string().optional().describe('Instead of scene and item: the element id or label, e.g. "Avatar" for an avatar (avatars belong to no scene).'),
    corner: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']).optional().describe('Move it to this corner (default: where it is; bottom-right for a new presenter).'),
    size: z.number().min(0.05).max(0.9).optional().describe('Its size in the corner as a share of the video height (default 0.3 for a new presenter).'),
    full_screen: z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(100).optional().describe('[start, end] times in seconds of the whole video when it fills the screen, e.g. [[0, 6], [40, 52]] for the intro and a later aside. It grows over 0.7 s from each start and goes back from each end. Empty list: never. Leave out to keep the current ones.'),
    dodge: z.boolean().optional().describe('Slide to the other side while something is drawn where it would cover it, then come back.'),
  },
}, tool(async ({ project, scene, item, element, corner, size, full_screen, dodge }) => withProject(project, async (page) => {
  if (!scene && !element) throw new Error('Say which item: scene (and item), or element.');
  const r = await page.evaluate((o) => window.DrawFlow.setPresenter(o), { element, scene, item, corner, size, fullScreen: full_screen, dodge });
  return text(r);
})));

server.registerTool('add_avatar', {
  title: 'Add a talking avatar',
  description: 'Add a cartoon presenter (head and shoulders, in a circle) pinned in a corner from the start of the video and through every scene. Its mouth moves with the loudness of the Voice lane (add a voiceover with add_voiceover) and it blinks by itself. It can fill the screen at chosen moments and slide aside while something is drawn under it, like set_presenter. Check a moment with get_preview at a time while the voice speaks.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    hair: z.enum(['short', 'long', 'curly', 'bun', 'none']).default('short'),
    skin: z.string().optional().describe('Skin colour, such as #f1c27d.'),
    hair_color: z.string().optional().describe('Hair colour, such as #2b1d14.'),
    shirt: z.string().optional().describe('Shirt colour, such as #3a7bd5.'),
    backdrop: z.string().optional().describe('Colour of the circle behind it, or "none".'),
    glasses: z.boolean().optional(),
    lane: z.enum(['voice', 'sfx', 'music']).optional().describe('The lane whose loudness moves the mouth (default voice).'),
    corner: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']).default('bottom-right'),
    size: z.number().min(0.05).max(0.9).optional().describe('Its size as a share of the video height (default 0.3).'),
    full_screen: z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(100).optional().describe('[start, end] times in seconds when it grows to fill the screen.'),
    dodge: z.boolean().optional().describe('Slide to the other side while something is drawn under it.'),
  },
}, tool(async ({ project, hair, skin, hair_color, shirt, backdrop, glasses, lane, corner, size, full_screen, dodge }) => withProject(project, async (page) => {
  const o = { hair, skin, hairColor: hair_color, shirt, backdrop, glasses, lane, corner, size, fullScreen: full_screen, dodge };
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  const r = await page.evaluate((o) => window.DrawFlow.addAvatar(o), o);
  return text({ ...r, ...(r.hasVoice ? {} : { note: 'There is no voice yet: add one with add_voiceover and the mouth will move with it.' }) });
})));

server.registerTool('set_subtitles', {
  title: 'Set the subtitles',
  description: 'Turn subtitles on or off and choose how they look. They come from the voiceover text, timed to the voice, or from import_subtitles. They show in get_preview and in the rendered video; check one with get_preview.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    show: z.boolean().optional().describe('Show subtitles in the video.'),
    font: z.string().optional().describe('A font installed on this computer, or Inter, Caveat or Shadows Into Light. Default Arial. Chinese text falls back to a Chinese font by itself.'),
    size: z.number().min(12).max(160).optional().describe('Text height in pixels on a 1080p video; it scales with the output. Default 44.'),
    position: z.enum(['top', 'middle', 'bottom']).optional().describe('Default bottom.'),
    color: z.string().optional().describe('Text colour, such as #ffffff.'),
    box: z.boolean().optional().describe('Dark band behind the words (default true); false uses an outline instead.'),
    style: z.enum(['plain', 'highlight', 'pop', 'karaoke', 'typewriter']).optional().describe('plain: whole lines (default). Word by word: highlight puts the word being said on a band of the accent colour; pop fades words in and pops each as it is said; karaoke sweeps the accent across each word; typewriter shows each word as it is said.'),
    accent: z.string().optional().describe('Accent colour for the word being said and key words (default #ffd60a).'),
    words_at_a_time: z.number().int().min(0).max(12).optional().describe('Words on screen at once: 0 the whole line (default); 2 to 4 suits Shorts and TikTok. Word-by-word styles only.'),
    safe_area: z.boolean().optional().describe('On a vertical video, keep the words above the buttons Shorts, TikTok and Reels lay over the bottom.'),
  },
}, tool(async ({ project, words_at_a_time, safe_area, ...rest }) => withProject(project, async (page) => {
  const change = { ...rest, group: words_at_a_time, safeArea: safe_area };
  const look = await page.evaluate((c) => { const { cues: _, ...rest } = window.DrawFlow.setSubtitles(c); return rest; }, change);
  const lines = await page.evaluate(() => window.DrawFlow.describe().subtitles.lines);
  return text({ ...look, lines, ...(lines ? {} : { note: 'No subtitles yet: add a voiceover with text, or use import_subtitles.' }) });
})));

server.registerTool('mark_key_words', {
  title: 'Mark key words in the subtitles',
  description: 'Make words or short phrases key words: in a word-by-word caption style (set_subtitles style) they spring bigger in the accent colour as they are said. Matching ignores case and punctuation; a phrase matches its words in a row. Pass on false to make them plain again.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    words: z.array(z.string().min(1)).min(1).max(100).describe('Words or phrases as they are spoken, e.g. ["10 minutes", "focus"].'),
    on: z.boolean().default(true).describe('true to mark them, false to unmark.'),
  },
}, tool(async ({ project, words, on }) => withProject(project, async (page) => {
  const found = await page.evaluate((o) => window.DrawFlow.emphasizeWords(o.words, o.on), { words, on });
  return text({ marked: found, ...(found ? {} : { note: 'No subtitle words matched. Subtitles come from voiceover text or import_subtitles.' }) });
})));

server.registerTool('set_background', {
  title: 'Set the background',
  description: 'Give one scene (or the whole video) its own paper colour and/or a background picture that fills the video frame behind everything. A scene without its own picture shows the whole video\'s picture, if there is one. Check the result with get_preview.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    scene: z.string().optional().describe('Scene name, id or number (1 = first). Leave out to set the background of the whole video.'),
    color: z.string().optional().describe('Paper colour, such as #fdf6e3. Papers with a fixed colour (cream, kraft, chalkboard, lined) keep theirs for the whole video.'),
    image_path: z.string().optional().describe('Path to a PNG, JPEG or WebP to use as the background picture.'),
    remove_image: z.boolean().optional().describe('Remove the background picture (of that scene, or of the whole video).'),
    opacity: z.number().min(0.1).max(1).optional().describe('How strongly the picture shows (1 = full; lower it, e.g. 0.35, so drawings stand out).'),
    fit: z.enum(['cover', 'contain']).optional().describe('cover fills the frame (default, edges may be cut); contain shows the whole picture.'),
  },
}, tool(async ({ project, scene, color, image_path, remove_image, opacity, fit }) => {
  const image = remove_image ? null : image_path ? await readMedia(image_path, 'image') : undefined;
  return withProject(project, async (page) => {
    const r = await page.evaluate((o) => window.DrawFlow.setBackground(o), { scene, color, image: image ? { base64: image.base64, mime: image.mime } : image, opacity, fit });
    return text(r);
  });
}));

server.registerTool('import_subtitles', {
  title: 'Import a subtitle file',
  description: 'Use an .srt or .vtt file for the whole video, in place of the subtitles made from the voiceovers, and show them.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    path: z.string().describe('Path to the .srt or .vtt file.'),
  },
}, tool(async ({ project, path: file }) => {
  const abs = path.resolve(file);
  if (!existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const base64 = (await readFile(abs)).toString('base64');
  return withProject(project, async (page) => {
    const lines = await page.evaluate((b) => window.DrawFlow.importSubtitles(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))), base64);
    return text({ lines, showing: true });
  });
}));

server.registerTool('get_preview', {
  title: 'Preview a frame',
  description: 'A PNG frame of the video: by default the moment a scene is fully drawn, or the frame at a given time. Use it to check layout before rendering.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    scene: z.string().optional().describe('Scene name, id or number; omit for the last frame of the video.'),
    time: z.number().min(0).optional().describe('An exact time in seconds instead.'),
    height: z.number().int().min(180).max(1080).default(540).describe('Image height in pixels.'),
  },
}, tool(async ({ project, scene, time, height }) => withProject(project, async (page) => {
  const r = await page.evaluate((o) => window.DrawFlow.previewBase64(o), { scene, time, height });
  return { content: [{ type: 'image', data: r.base64, mimeType: 'image/png' }, { type: 'text', text: `Frame at ${r.time} s${scene && time === undefined ? ` (scene ${scene} fully drawn)` : ''}.` }] };
}, { save: false })));

server.registerTool('render', {
  title: 'Render the video',
  description: 'Render the project to a video file with the same renderer as the editor\'s Export button (audio included). When the project has subtitles, an .srt file is written beside the video too. Takes roughly real time for 1080p. A short video answers with the finished file; a longer one answers with a job id: call check_job until it is done.',
  inputSchema: {
    project: z.string().describe('Project title, file name or path.'),
    output_path: z.string().optional().describe('Where to write the file (default: next to the project, same name).'),
    format: z.enum(['mp4', 'webm', 'gif']).default('mp4'),
    height: z.number().int().min(144).max(4320).optional().describe('Output height in pixels (default: the project\'s resolution).'),
    scene: z.string().optional().describe('Render one scene only (name or id).'),
  },
}, job('render', ({ project }) => `rendering ${project}`, async ({ project, output_path, format, height, scene }, extra) => withProject(project, async (page, file) => {
  const out = path.resolve(output_path ?? file.replace(/\.drawflow\.json$/i, `${scene ? `-${slug(scene)}` : ''}.${format}`));
  await mkdir(path.dirname(out), { recursive: true });
  const token = extra?._meta?.progressToken;
  const ticker = token === undefined ? null : setInterval(async () => {
    try {
      const p = await page.evaluate(() => window.DrawFlow.store.getState().exportProgress);
      await extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: Math.round(p * 100), total: 100 } });
    } catch { /* page busy */ }
  }, 1000);
  try {
    const r = await renderToFile(page, { format, height, scene }, out);
    const info = await page.evaluate(() => ({ duration: window.DrawFlow.project.duration, exportHeight: window.DrawFlow.project.exportHeight ?? 1080 }));
    const srt = await page.evaluate((s) => window.DrawFlow.subtitlesSrt({ scene: s }), scene);
    const subtitles = srt ? out.replace(/\.[^.\\/]+$/, '.srt') : undefined;
    if (subtitles) await writeFile(subtitles, srt);
    return text({ file: out, ...(subtitles ? { subtitles } : {}), format, height: height ?? info.exportHeight, seconds: +info.duration.toFixed(2), sizeMB: +(r.sizeBytes / 1048576).toFixed(2), renderSeconds: +(r.elapsedMs / 1000).toFixed(1), encoder: r.engine });
  } finally {
    if (ticker) clearInterval(ticker);
  }
}, { save: false })));

server.registerTool('check_job', {
  title: 'Check on a long job',
  description: 'The result of a render or voiceover that answered with status "working". Waits up to 25 seconds for it to finish, then answers with the result, or with its progress: if it is still working, call check_job again.',
  inputSchema: { job: z.string().optional().describe('The job id (default: the job running now, or the latest one).') },
  annotations: { readOnlyHint: true },
}, async ({ job: id }) => {
  const j = id ? jobs.get(id) : running ?? [...jobs.values()].at(-1);
  if (!j) return failure(new Error(id ? `No job "${id}".` : 'No job has been started.'));
  await Promise.race([j.done, pause(25_000)]);
  return j.result ?? jobStatus(j);
});

server.registerPrompt('make_whiteboard_video', {
  title: 'Make a whiteboard video',
  description: 'Plan, narrate and render a whiteboard-animation video about a topic.',
  argsSchema: {
    topic: z.string().describe('What the video is about.'),
    format: z.string().optional().describe('vertical (9:16, for Shorts), 1080p (16:9) or square. Default 1080p.'),
    length: z.string().optional().describe('Rough length, for example "30 seconds" or "2 minutes".'),
  },
}, ({ topic, format, length }) => ({
  messages: [{
    role: 'user',
    content: {
      type: 'text',
      text: `Make a whiteboard video with DrawFlow about: ${topic}.\nFormat: ${format ?? '1080p'}. Length: ${length ?? 'about a minute'}.\n` +
        'First write the scenes (a few on-screen words, one picture and 1 or 2 spoken sentences each). Then create the project, add every scene with its voiceover, check each scene with get_preview and fix anything that looks wrong, render the video, and tell me where the file is.',
    },
  }],
}));

server.registerTool('list_projects', {
  title: 'List projects',
  description: `The DrawFlow projects in ${PROJECTS}.`,
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, tool(async () => {
  const rows = [];
  for (const f of await projectFiles()) {
    try {
      const j = JSON.parse(await readFile(f, 'utf8'));
      rows.push({ project: path.basename(f, '.drawflow.json'), title: j.project?.name, scenes: (j.project?.scenes ?? []).length, seconds: +(j.project?.duration ?? 0).toFixed(1), modified: (await stat(f)).mtime.toISOString(), file: f });
    } catch {
      rows.push({ project: path.basename(f, '.drawflow.json'), error: 'unreadable', file: f });
    }
  }
  return text(rows.length ? rows : `No projects yet in ${PROJECTS} — create one with create_project.`);
}));

server.registerTool('get_project', {
  title: 'Describe a project',
  description: 'Settings, scenes (with timing, items and voiceovers) and total length of a project.',
  inputSchema: { project: z.string().describe('Project title, file name or path.') },
  annotations: { readOnlyHint: true },
}, tool(async ({ project }) => withProject(project, async (page, file, problems) => {
  const d = await page.evaluate(() => window.DrawFlow.describe());
  return text({ file, ...d, ...(problems.length ? { fixedOnLoad: problems } : {}) });
}, { save: false })));

server.registerTool('list_voices', {
  title: 'List built-in voices',
  description: 'Voices for text voiceovers (add_voiceover). English, US and UK; offline and free.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, tool(async () => {
  const { page } = await session();
  return text(await page.evaluate(() => window.DrawFlow.voices));
}));

const shutdown = async () => { try { await app?.close(); } finally { process.exit(0); } };
process.stdin.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.connect(new StdioServerTransport()).then(() => log(`ready — projects in ${PROJECTS}`));
