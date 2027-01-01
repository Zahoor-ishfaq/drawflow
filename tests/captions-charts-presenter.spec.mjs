// Word-by-word captions, hand-drawn charts and presenter bubbles (issue #7).
// Set DRAWFLOW_SHOTS to a folder to also keep the rendered frames for a look.

import { test, expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openApp } from './helpers.mjs';

const SHOTS = process.env.DRAWFLOW_SHOTS;
const MP4 = new URL('./fixtures/numbered.mp4', import.meta.url);

async function keep(name, base64) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await writeFile(path.join(SHOTS, name), Buffer.from(base64, 'base64'));
}

/** Average colour of a square of a rendered PNG, at fractions of its size. */
async function colourAt(page, base64, fx, fy, r = 4) {
  return page.evaluate(async ({ base64, fx, fy, r }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(Math.round(fx * img.width) - r, Math.round(fy * img.height) - r, r * 2, r * 2).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
    return sum.map((v) => Math.round(v / (d.length / 4)));
  }, { base64, fx, fy, r });
}

test.describe('charts', () => {
  test('every kind is drawn, with a width for every path, and survives saving', async ({ page }) => {
    await openApp(page);
    for (const type of ['bar', 'line', 'pie', 'donut', 'gauge']) {
      const info = await page.evaluate(async (type) => {
        window.DrawFlow.newProject({ name: type });
        const el = await window.DrawFlow.addChart(type);
        return { paths: el.paths.length, widths: el.pathWidths.length, fills: el.pathFills.length, kind: el.kind, chart: el.chart.type, draw: el.drawDuration };
      }, type);
      expect(info.paths).toBeGreaterThan(8);
      expect(info.widths).toBe(info.paths);
      expect(info.fills).toBe(info.paths);
      expect(info.chart).toBe(type);
      expect(info.draw).toBeGreaterThanOrEqual(3);
      const shot = await page.evaluate(() => window.DrawFlow.previewBase64({ height: 540 }));
      await keep(`chart-${type}.png`, shot.base64);
    }
    // the data and look come back from a saved project
    const back = await page.evaluate(async () => {
      const json = await window.DrawFlow.saveProject();
      await window.DrawFlow.loadProject(json);
      return window.DrawFlow.elements[0].chart;
    });
    expect(back.type).toBe('gauge');
    expect(back.series[0].values).toEqual([72]);
  });

  test('typed data, several series and a CSV-style header redraw the chart', async ({ page }) => {
    await openApp(page);
    const out = await page.evaluate(async () => {
      const el = await window.DrawFlow.addChart('bar');
      const { parseChartData } = window.DrawFlow.charts;
      const data = parseChartData('Year, Costs, Profit\n2024, 40, 10\n2025, "55", 25%\n2026, 70, 40');
      await window.DrawFlow.updateChart(el.id, { ...el.chart, ...data, title: 'Two series', fill: 'hachure' });
      const now = window.DrawFlow.elements.find((e) => e.id === el.id);
      return { series: now.chart.series.map((s) => s.name), values: now.chart.series[1].values, paths: now.paths.length, before: el.paths.length };
    });
    expect(out.series).toEqual(['Costs', 'Profit']);
    expect(out.values).toEqual([10, 25, 40]);
    expect(out.paths).toBeGreaterThan(out.before); // pencil shading adds strokes
    const shot = await page.evaluate(() => window.DrawFlow.previewBase64({ height: 540 }));
    await keep('chart-bar-series.png', shot.base64);
  });

  test('numbers count up from 0 as the hand reaches them, in every kind of chart', async ({ page }) => {
    await openApp(page);
    for (const type of ['bar', 'line', 'pie', 'donut', 'gauge']) {
      const out = await page.evaluate(async (type) => {
        const D = window.DrawFlow;
        D.newProject({ name: `count ${type}` });
        const plain = await D.addChart({ ...D.charts.sampleChart(type), seed: 3 });
        const counted = await D.addChart({ ...D.charts.sampleChart(type), seed: 3, countUp: true });
        const el = D.elements.find((e) => e.id === counted.id);
        const at = (f) => D.charts.counterValuesAt(el, el.startTime + el.drawDuration * f);
        const items = el.counters.items;
        const mid = at(0.6);
        return {
          fewer: plain.paths.length - el.paths.length,
          values: items.map((c) => c.value),
          glyphs: Object.keys(el.counters.glyphs).length,
          start: at(0.001),
          mid,
          // long after the drawing every number shows its value (no per-frame work left)
          late: D.charts.counterValuesAt(el, el.startTime + el.drawDuration + 5) === undefined,
          midShot: (await D.previewBase64({ time: el.startTime + el.drawDuration * 0.75, height: 540 })).base64,
          endShot: (await D.previewBase64({ time: el.startTime + el.drawDuration + 3, height: 540 })).base64,
        };
      }, type);
      expect(out.values.length).toBeGreaterThan(0);
      expect(out.fewer).toBeGreaterThan(0); // the numbers are no longer paths
      expect(out.glyphs).toBeGreaterThanOrEqual(10);
      expect(out.start.every((v) => v === null || v < 1e-6)).toBe(true);
      expect(out.late).toBe(true);
      // part way through, every number is on its way: not there yet, or below its value
      out.mid.forEach((v, i) => { if (v !== null) expect(v).toBeLessThanOrEqual(out.values[i] + 1e-9); });
      expect(out.midShot).not.toBe(out.endShot);
      await keep(`count-${type}-mid.png`, out.midShot);
      await keep(`count-${type}-end.png`, out.endShot);
    }
    // the text keeps the value's decimals and the prefix and suffix while it counts
    const text = await page.evaluate(() => {
      const c = { prefix: '$', suffix: 'k', decimals: 1, value: 37.5 };
      return [window.DrawFlow.charts.counterText(c, 12.34), window.DrawFlow.charts.counterText(c, 1234.5), window.DrawFlow.charts.counterText({ ...c, decimals: 0 }, 0.2)];
    });
    expect(text).toEqual(['$12.3k', '$1,234.5k', '$0k']);
    // the counting numbers come back from a saved project
    const back = await page.evaluate(async () => {
      const json = await window.DrawFlow.saveProject();
      await window.DrawFlow.loadProject(json);
      const el = window.DrawFlow.elements.find((e) => e.chart?.countUp);
      return { items: el?.counters?.items.length ?? 0, countUp: el?.chart.countUp };
    });
    expect(back.items).toBe(1);
    expect(back.countUp).toBe(true);
  });

  test('the Charts panel adds a chart and the inspector opens on its data', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Charts', exact: true }).click();
    await page.getByRole('button', { name: /Line/ }).first().click();
    await expect(page.getByRole('tab', { name: 'Chart' })).toHaveAttribute('aria-selected', 'true');
    const data = page.locator('textarea').first();
    await expect(data).toHaveValue(/2023, 32/);
    await data.fill('Mon, 3\nTue, 5\nWed, 4\nThu, 8');
    await data.blur();
    await page.waitForFunction(() => window.DrawFlow.elements[0].chart.labels.length === 4);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'chart-inspector.png') });
  });
});

test.describe('word-by-word captions', () => {
  const SRT = '1\n00:00:00,500 --> 00:00:03,500\nJust 10 minutes a day transforms your focus.\n\n2\n00:00:04,000 --> 00:00:06,000\n每天只需十分钟，就能改变你的专注力。\n';

  test('styles, key words and short groups', async ({ page }) => {
    await openApp(page);
    const r = await page.evaluate(async (srt) => {
      const D = window.DrawFlow;
      await D.addText('Focus', 'caveat', 140);
      D.store.getState().updateElement(D.elements[0].id, { pauseAfter: 6 }); // the video lasts past the last line
      D.importSubtitles(srt);
      D.setSubtitles({ show: true, style: 'pop', group: 3, size: 64 });
      const marked = D.emphasizeWords(['10 minutes', 'focus', '专注力']);
      const cues = D.store.getState().project.subtitles.cues;
      return { marked, first: cues[0].words.filter((w) => w.emphasis).map((w) => w.text), second: cues[1].words.map((w) => w.text) };
    }, SRT);
    expect(r.marked).toBe(3);
    expect(r.first).toEqual(['10', 'minutes', 'focus.']);
    expect(r.second.join('')).toBe('每天只需十分钟，就能改变你的专注力。');
    expect(r.second.length).toBeGreaterThan(4); // split into words, not one block
    for (const [name, style, t] of [['pop', 'pop', 1.3], ['highlight', 'highlight', 1.3], ['karaoke', 'karaoke', 2.2], ['typewriter', 'typewriter', 2.2], ['chinese', 'pop', 5.2]]) {
      const shot = await page.evaluate(async ({ style, t }) => {
        window.DrawFlow.setSubtitles({ style });
        return window.DrawFlow.previewBase64({ time: t, height: 540 });
      }, { style, t });
      await keep(`captions-${name}.png`, shot.base64);
    }
    // the .srt keeps whole lines
    const srt = await page.evaluate(() => window.DrawFlow.subtitlesSrt());
    expect(srt).toContain('Just 10 minutes a day transforms your focus.');
  });

  test('a key word pops bigger than its neighbours', async ({ page }) => {
    await openApp(page);
    const sizes = await page.evaluate(async (srt) => {
      const D = window.DrawFlow;
      D.importSubtitles(srt);
      D.setSubtitles({ show: true, style: 'pop' });
      D.emphasizeWords(['minutes']);
      const { spring, wordLook } = D.captions;
      const s = D.store.getState().project.subtitles;
      const key = { text: '专注', start: 1, end: 1.4, emphasis: true };
      return {
        peak: Math.max(...Array.from({ length: 60 }, (_, i) => spring(i / 60, 0.96, 1.18, 0.19, 2.4))), settle: spring(3, 0.96, 1.18, 0.19, 2.4),
        spaced: wordLook(key, 4, s).scale, tight: wordLook(key, 4, s, true).scale,
        tightPeak: Math.max(...Array.from({ length: 60 }, (_, i) => wordLook(key, 1 + i / 60, s, true).scale)),
      };
    }, SRT);
    expect(sizes.peak).toBeGreaterThan(1.27);
    expect(sizes.peak).toBeLessThan(1.33);
    expect(sizes.settle).toBeCloseTo(1.18, 2);
    // in Chinese or Japanese a key word pops, then rests at full size, so the characters beside it stay close
    expect(sizes.spaced).toBeCloseTo(1.18, 2);
    expect(sizes.tight).toBeCloseTo(1, 2);
    expect(sizes.tightPeak).toBeGreaterThan(1.08);
  });
});

test.describe('presenter', () => {
  test('a clip in a circle stays in its corner while the camera zooms in', async ({ page }) => {
    await openApp(page);
    const base64 = (await readFile(MP4)).toString('base64');
    const r = await page.evaluate(async (base64) => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Talk', items: [{ type: 'video', base64, mime: 'video/mp4', name: 'me', presenter: true }, { type: 'text', text: 'Zoom here' }] });
      const els = D.elements;
      const clip = els.find((e) => e.video);
      const text = els.find((e) => e.kind === 'text');
      // zoom the camera right in on the text while it draws
      D.store.getState().updateElement(text.id, { camera: 'custom', customCamera: { cx: text.x + 100, cy: text.y + 60, zoom: 3 } });
      return { pinned: clip.pinned, frame: clip.frame?.shape, crop: clip.crop, clipStart: clip.startTime, textStart: D.elements.find((e) => e.kind === 'text').startTime, layer: clip.layer };
    }, base64);
    expect(r.pinned).toBe(true);
    expect(r.frame).toBe('circle');
    expect(r.layer).toBe(100);
    // it floats: the text does not wait for the 3 s clip to play
    expect(r.textStart).toBeLessThan(r.clipStart + 1.5);
    const late = await page.evaluate(() => window.DrawFlow.previewBase64({ time: 2.2, height: 540 }));
    await keep('presenter-zoomed.png', late.base64);
    // the clip's middle is in the bottom-right corner of the frame, whatever the camera does
    const centre = await colourAt(page, late.base64, 1 - 0.035 * 1080 / 1920 - 0.15 * 1080 / 1920, 1 - 0.035 - 0.15);
    expect(Math.max(...centre) - Math.min(...centre) > 20 || Math.max(...centre) < 200).toBe(true); // not blank paper
    const saved = await page.evaluate(async () => {
      await window.DrawFlow.loadProject(await window.DrawFlow.saveProject());
      const e = window.DrawFlow.elements.find((x) => x.video);
      return { pinned: e.pinned, frame: e.frame };
    });
    expect(saved.pinned).toBe(true);
    expect(saved.frame.shape).toBe('circle');
  });

  test('every frame shape renders', async ({ page }) => {
    await openApp(page);
    const base64 = (await readFile(MP4)).toString('base64');
    for (const shape of ['circle', 'squircle', 'rounded', 'ring']) {
      const shot = await page.evaluate(async ({ base64, shape }) => {
        const D = window.DrawFlow;
        D.newProject({ name: shape });
        await D.addScene({ name: 'Talk', items: [{ type: 'video', base64, mime: 'video/mp4', name: 'me', presenter: true }] });
        const clip = D.elements.find((e) => e.video);
        D.store.getState().updateElement(clip.id, { frame: { ...clip.frame, shape } });
        return D.previewBase64({ time: 1, height: 540 });
      }, { base64, shape });
      await keep(`frame-${shape}.png`, shot.base64);
    }
  });

  // the test clip is mostly blue, so blue pixels show where it is
  const blue = ([r, g, b]) => b > 150 && b - r > 60;

  test('full screen: the clip grows to fill the frame in its span, then goes back to its corner', async ({ page }) => {
    await openApp(page);
    const base64 = (await readFile(MP4)).toString('base64');
    const r = await page.evaluate(async (base64) => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Talk', items: [{ type: 'video', base64, mime: 'video/mp4', name: 'me', presenter: true }, { type: 'text', text: 'Hello there' }], holdDuration: 6 });
      const clip = D.elements.find((e) => e.video);
      return { set: D.setPresenter({ element: clip.id, fullScreen: [[0.3, 3]] }), duration: D.store.getState().project.duration };
    }, base64);
    expect(r.set.fullScreen).toEqual([{ start: 0.3, end: 3 }]);
    expect(r.duration).toBeGreaterThan(4.5);
    const at = (time) => page.evaluate((time) => window.DrawFlow.previewBase64({ time, height: 360 }), time);
    const before = await at(0.15), growing = await at(0.65), full = await at(2), after = await at(4.4);
    await keep('fullscreen-before.png', before.base64);
    await keep('fullscreen-growing.png', growing.base64);
    await keep('fullscreen-full.png', full.base64);
    await keep('fullscreen-after.png', after.base64);
    // in its span the picture reaches the far corners of the frame
    for (const [fx, fy] of [[0.05, 0.7], [0.9, 0.7], [0.6, 0.92]]) expect(blue(await colourAt(page, full.base64, fx, fy))).toBe(true);
    // before and after, the left of the frame is paper and the clip is in its corner
    expect(blue(await colourAt(page, before.base64, 0.05, 0.7))).toBe(false);
    expect(blue(await colourAt(page, after.base64, 0.05, 0.7))).toBe(false);
    const corner = [1 - (0.035 * 1080 + 0.15 * 1080) / 1920, 1 - 0.035 - 0.15];
    expect(blue(await colourAt(page, after.base64, corner[0], corner[1]))).toBe(true);
    const saved = await page.evaluate(async () => {
      await window.DrawFlow.loadProject(await window.DrawFlow.saveProject());
      return window.DrawFlow.elements.find((x) => x.video).presenter;
    });
    expect(saved).toEqual({ fullScreen: [{ start: 0.3, end: 3 }] });
  });

  test('dodge: the clip slides to the other side while something is drawn under it, then comes back', async ({ page }) => {
    await openApp(page);
    const base64 = (await readFile(MP4)).toString('base64');
    const box = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect x="10" y="10" width="380" height="280" fill="none" stroke="#222" stroke-width="10"/></svg>';
    const r = await page.evaluate(async ({ base64, box }) => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Talk', items: [
        { type: 'video', base64, mime: 'video/mp4', name: 'me', presenter: true },
        { type: 'text', text: 'Title' },
        { type: 'svg', svg: box, label: 'Box' },
        { type: 'text', text: 'After' },
      ], holdDuration: 2 });
      const st = D.store.getState();
      const p = st.project;
      const el = D.elements.find((e) => e.label === 'Box');
      // the camera shows the whole board while the box draws, with the box under the presenter
      st.updateElement(el.id, { x: p.width - 440, y: p.height - 340, scale: 1, camera: 'custom', customCamera: { cx: p.width / 2, cy: p.height / 2, zoom: 1 } });
      const clip = D.elements.find((e) => e.video);
      const set = D.setPresenter({ element: clip.id, dodge: true });
      const b = D.elements.find((e) => e.label === 'Box');
      const after = D.elements.find((e) => e.label === 'After');
      return { set, boxMid: b.startTime + b.drawDuration / 2, boxEnd: b.startTime + b.drawDuration + b.pauseAfter, end: D.store.getState().project.duration, afterStart: after.startTime };
    }, { base64, box });
    expect(r.set.dodge).toBe(true);
    expect(r.set.movesAside.length).toBe(1);
    const span = r.set.movesAside[0];
    expect(span.start).toBeLessThan(r.boxMid);
    expect(span.end).toBeGreaterThanOrEqual(r.boxEnd - 0.01);
    expect(span.end).toBeLessThan(r.end - 0.6);
    const at = (time) => page.evaluate((time) => window.DrawFlow.previewBase64({ time, height: 360 }), time);
    const aside = await at(r.boxMid), home = await at(r.end - 0.05);
    await keep('dodge-aside.png', aside.base64);
    await keep('dodge-home.png', home.base64);
    const fy = 1 - 0.035 - 0.15, side = (0.035 * 1080 + 0.15 * 1080) / 1920;
    expect(blue(await colourAt(page, aside.base64, side, fy))).toBe(true);
    expect(blue(await colourAt(page, aside.base64, 1 - side, fy))).toBe(false);
    expect(blue(await colourAt(page, home.base64, 1 - side, fy))).toBe(true);
    expect(blue(await colourAt(page, home.base64, side, fy))).toBe(false);
  });

  test('the inspector sets full-screen spans from the playhead and the dodge option', async ({ page }) => {
    await openApp(page);
    const base64 = (await readFile(MP4)).toString('base64');
    await page.evaluate(async (base64) => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Talk', items: [{ type: 'video', base64, mime: 'video/mp4', name: 'me', presenter: true }, { type: 'text', text: 'Hello' }], holdDuration: 8 });
      const st = D.store.getState();
      st.select(D.elements.find((e) => e.video).id);
      st.setTime(2);
    }, base64);
    await page.getByRole('button', { name: /Full screen from the playhead/ }).click();
    await page.getByText('Move aside when something is drawn under it').click();
    const p = await page.evaluate(() => window.DrawFlow.elements.find((e) => e.video).presenter);
    expect(p).toEqual({ fullScreen: [{ start: 2, end: 6 }], dodge: true });
    await expect(page.getByTestId('full-screen-spans').locator('input')).toHaveCount(2);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'presenter-inspector.png') });
    await page.getByRole('button', { name: 'Remove this span' }).click();
    expect(await page.evaluate(() => window.DrawFlow.elements.find((e) => e.video).presenter)).toEqual({ dodge: true });
  });
});

/** A mono 16 kHz WAV: a buzz while `loud(t)`, silence otherwise. */
function burstsWav(seconds, loud) {
  const rate = 16000, n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const v = loud(t) ? 0.5 * Math.sin(2 * Math.PI * 180 * t) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 6 * t)) : 0;
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf.toString('base64');
}

test.describe('talking avatar', () => {
  const WAV = burstsWav(4, (t) => (t >= 0.5 && t < 1.5) || (t >= 2.6 && t < 3.4));

  test('its mouth opens while the voice is loud and shuts in the pauses, in the rendered video', async ({ page }) => {
    await openApp(page);
    const r = await page.evaluate(async (wav) => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Talk', items: [{ type: 'text', text: 'Hello there' }] });
      await D.addVoiceover({ scene: 'Talk', audio: { base64: wav, mime: 'audio/wav', name: 'voice' } });
      const added = D.addAvatar({ hair: 'curly', shirt: '#13a89e', glasses: true });
      const el = D.elements.find((e) => e.avatar);
      const levels = D.avatars.voiceLevels(D.store.getState().audioClips);
      const voice = D.store.getState().audioClips.find((c) => c.lane === 'voice');
      return {
        added, x: el.x, y: el.y, scale: el.scale, start: el.startTime, sceneId: el.sceneId ?? null, firstScene: D.store.getState().project.scenes[0].id, pinned: el.pinned,
        voiceStart: voice.startTime,
        loud: D.avatars.mouthOpenAt(levels, voice.startTime + 1), quiet: D.avatars.mouthOpenAt(levels, voice.startTime + 2.1),
        W: D.store.getState().project.width, H: D.store.getState().project.height,
        described: D.describe().avatars,
      };
    }, WAV);
    expect(r.added.hasVoice).toBe(true);
    expect(r.added.corner).toBe('bottom-right');
    expect(r.pinned).toBe(true);
    expect(r.sceneId).toBe(r.firstScene); // every element sits in a scene once there are scenes; it leads the first
    expect(r.start).toBe(0);
    expect(r.loud).toBeGreaterThan(0.5);
    expect(r.quiet).toBe(0);
    expect(r.described).toHaveLength(1);
    expect(r.described[0].look.hair).toBe('curly');
    // the middle of an open mouth, in the frame
    const fx = (r.x + 200 * r.scale) / r.W, fy = (r.y + 247 * r.scale) / r.H;
    const at = (time) => page.evaluate((time) => window.DrawFlow.previewBase64({ time, height: 540 }), time);
    const talking = await at(r.voiceStart + 1), silent = await at(r.voiceStart + 2.1);
    await keep('avatar-talking.png', talking.base64);
    await keep('avatar-silent.png', silent.base64);
    const open = await colourAt(page, talking.base64, fx, fy, 2);
    const shut = await colourAt(page, silent.base64, fx, fy, 2);
    expect(open[0]).toBeLessThan(170); // the dark red inside the mouth
    expect(shut[0]).toBeGreaterThan(200); // skin
  });

  test('the Voice panel adds one, the inspector changes its look, and it survives saving', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Voice', exact: true }).click();
    await page.getByRole('button', { name: 'Add a talking avatar' }).click();
    await page.evaluate(() => { const D = window.DrawFlow; D.store.getState().select(D.elements.find((e) => e.avatar).id); });
    await page.getByRole('tab', { name: 'Style' }).click();
    await expect(page.getByText('There is no sound on that lane yet')).toBeVisible();
    const before = await page.evaluate(() => window.DrawFlow.elements.find((e) => e.avatar).paths.length);
    await page.getByRole('button', { name: 'Long', exact: true }).click();
    await page.getByLabel('Glasses').check();
    const after = await page.evaluate(() => { const e = window.DrawFlow.elements.find((x) => x.avatar); return { n: e.paths.length, hair: e.avatar.hair, glasses: e.avatar.glasses }; });
    expect(after).toEqual({ n: before + 2, hair: 'long', glasses: true });
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'avatar-inspector.png') });
    const saved = await page.evaluate(async () => {
      const D = window.DrawFlow;
      const json = await D.saveProject();
      const raw = JSON.parse(json).elements.find((e) => e.avatar);
      await D.loadProject(json);
      const e = D.elements.find((x) => x.avatar);
      return { talkSaved: 'talk' in raw, avatar: e.avatar, n: e.paths.length, pinned: e.pinned };
    });
    expect(saved.talkSaved).toBe(false);
    expect(saved.avatar).toMatchObject({ hair: 'long', glasses: true });
    expect(saved.n).toBe(before + 2);
    expect(saved.pinned).toBe(true);
  });
});
