// The editor in Chinese and Japanese: every language file matches English, the
// View menu switches the whole editor, and the choice is remembered.

import { test, expect } from '@playwright/test';
import { checkLocales } from '../scripts/check-locales.mjs';
import { createRequire } from 'node:module';
import { openApp } from './helpers.mjs';

test('every language has every text, with the same placeholders', () => {
  for (const [lang, r] of Object.entries(checkLocales())) {
    expect(r.missing, `${lang} is missing`).toEqual([]);
    expect(r.extra, `${lang} has texts English doesn't`).toEqual([]);
    expect(r.mismatch, `${lang} placeholders`).toEqual([]);
  }
});

// each test has a fresh browser profile, so a saved choice never leaks into another test
test.describe('switching language', () => {
  test('the View menu switches the editor to Chinese and Japanese, and back', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await page.getByRole('button', { name: 'View', exact: true }).click();
    await page.getByRole('radio', { name: '简体中文' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.getByRole('button', { name: '图表', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '下载视频' })).toBeVisible();

    // a panel, its plurals and placeholders
    await page.getByRole('button', { name: '图表', exact: true }).click();
    await expect(page.locator('[data-tour="panel"]').getByText('添加图表', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /柱状图/ }).click();
    await expect(page.getByRole('radio', { name: '柱状图' })).toBeVisible();
    await expect(page.getByText('每行一项：')).toBeVisible();
    await expect(page.locator('b', { hasText: '标签, 数值' })).toBeVisible(); // <b> kept from the translation

    // the font list puts a Chinese font first for Chinese
    const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(font).toContain('Microsoft YaHei');

    // remembered after a reload
    await page.reload({ waitUntil: 'commit' });
    await page.waitForFunction(() => !!window.DrawFlow);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

    await page.getByRole('button', { name: '视图', exact: true }).click();
    await page.getByRole('radio', { name: '日本語' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.getByRole('button', { name: 'グラフ', exact: true })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Yu Gothic');

    await page.getByRole('radio', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('button', { name: 'Charts', exact: true })).toBeVisible();
  });

  test('a Japanese computer opens the editor in Japanese', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'ja-JP' });
    const page = await context.newPage();
    await openApp(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.getByRole('button', { name: '動画をダウンロード' })).toBeVisible();
    await context.close();
  });
});

// The bundled fonts have Latin letters only. Chinese, Japanese and Korean letters
// come from a font on the computer: in the desktop app and the MCP server it is
// read from the system fonts folder (electron/system-fonts.cjs), in a browser
// Chrome and Edge share it (queryLocalFonts), which these tests stand in for.
test.describe('Chinese, Japanese and Korean text on the board', () => {
  const { findSystemFont } = createRequire(import.meta.url)('../electron/system-fonts.cjs');

  /** The browser shares the font that the desktop app would find, or none. */
  async function shareFonts(page, share) {
    await page.exposeFunction('__testFont', (script) => {
      const found = share ? findSystemFont(script, 'hand') : null;
      return found ? found.data.toString('base64') : null;
    });
    await page.addInitScript(() => {
      window.__asked = [];
      window.queryLocalFonts = async ({ postscriptNames }) => {
        window.__asked.push(postscriptNames[0]);
        const script = /Kyokasho|YuGothic|Hiragino|JP|Meiryo|MS-Gothic/.test(postscriptNames.join(' ')) ? 'ja' : 'zh-Hans';
        const b64 = await window.__testFont(script);
        if (!b64) return [];
        const bytes = await (await fetch(`data:application/octet-stream;base64,${b64}`)).arrayBuffer();
        return [{ postscriptName: postscriptNames[postscriptNames.length - 1], blob: async () => new Blob([bytes]) }];
      };
    });
  }

  test('letters the bundled font lacks come from a font on the computer, mixed with Latin letters', async ({ page }) => {
    test.skip(!findSystemFont('zh-Hans', 'hand') || !findSystemFont('ja', 'hand'), 'no Chinese or Japanese font on this computer');
    await shareFonts(page, true);
    await openApp(page);
    const r = await page.evaluate(async () => {
      const D = window.DrawFlow;
      await D.addScene({ name: 'Chinese', items: [{ type: 'text', text: '你好，世界 Hello' }] });
      await D.addScene({ name: 'Japanese', items: [{ type: 'text', text: 'こんにちは' }] });
      const els = D.elements.filter((e) => e.kind === 'text');
      const box = (e) => {
        const ys = e.paths.join(' ').match(/-?\d+(\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1);
        return Math.max(...ys) - Math.min(...ys);
      };
      return { counts: els.map((e) => e.paths.length), heights: els.map(box), asked: window.__asked };
    });
    // one path per letter: 你 好 ， 世 界 H e l l o, and こ ん に ち は
    expect(r.counts).toEqual([10, 5]);
    expect(r.heights.every((h) => h > 40)).toBe(true);
    expect(r.asked.length).toBe(2); // one font per script, then cached
    const shot = await page.evaluate(() => window.DrawFlow.previewBase64({ time: window.DrawFlow.project.duration, height: 540 }));
    if (process.env.DRAWFLOW_SHOTS) {
      const { writeFile, mkdir } = await import('node:fs/promises');
      await mkdir(process.env.DRAWFLOW_SHOTS, { recursive: true });
      await writeFile(`${process.env.DRAWFLOW_SHOTS}/cjk-text.png`, Buffer.from(shot.base64, 'base64'));
    }
  });

  test('with no such font anywhere it says so instead of drawing empty boxes', async ({ page }) => {
    await shareFonts(page, false);
    await openApp(page);
    const err = await page.evaluate(async () => {
      try {
        await window.DrawFlow.addScene({ name: 'Chinese', items: [{ type: 'text', text: '你好' }] });
        return null;
      } catch (e) {
        return String(e.message ?? e);
      }
    });
    expect(err).toContain('Chinese, Japanese or Korean');
  });
});
