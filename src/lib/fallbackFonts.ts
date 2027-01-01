// Chinese, Japanese and Korean text on the board. The bundled fonts only have
// Latin letters, so the letters they lack are drawn with a font from the
// computer itself: the desktop app and the MCP server read one from the system
// fonts folder (electron/system-fonts.cjs); in a browser, where the page cannot
// read files, Chrome and Edge can share installed fonts once the user allows it.
// Only the drawn outlines are kept in the project, never the font.

import * as opentype from 'opentype.js';
import i18n from '../i18n';

export type CjkScript = 'zh-Hans' | 'zh-Hant' | 'ja' | 'ko';
export type FontStyle = 'hand' | 'sans';

const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/;
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
const HAN = /[\u2e80-\u2fdf\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uff65]|[\ud840-\ud87f][\udc00-\udfff]/;
/** Letters only a few Traditional Chinese texts use, so a text with them reads as Traditional. */
const TRADITIONAL = /[們這個來時說會後對學國開關點電體實經過還發見現長頭話讓認]/;

/** Which CJK script a text is written in, or null when it has none of those letters. */
export function cjkScriptOf(text: string): CjkScript | null {
  if (KANA.test(text)) return 'ja';
  if (HANGUL.test(text)) return 'ko';
  if (!HAN.test(text)) return null;
  const ui = i18n.language ?? 'en';
  if (ui === 'ja') return 'ja';
  return TRADITIONAL.test(text) ? 'zh-Hant' : 'zh-Hans';
}

/** Font names a face of a collection should have for each script (Noto CJK, PingFang and Hiragino hold several). */
const FACE_HINTS: Record<CjkScript, RegExp> = {
  'zh-Hans': /\b(SC|GB|CN)\b|Simplified|YaHei|SimSun|Kaiti SC|Songti SC/i,
  'zh-Hant': /\b(TC|HK)\b|Traditional|JhengHei|MingLiU/i,
  ja: /\bJP\b|Japanese|Gothic|Mincho|Kyokasho|Hiragino Sans|Yu /i,
  ko: /\bKR\b|Korean|Malgun|Gothic Neo|Gulim/i,
};

const u32 = (v: DataView, o: number) => v.getUint32(o);
const u16 = (v: DataView, o: number) => v.getUint16(o);

/** The family and full names in a font's 'name' table. */
function fontNames(view: DataView, tableDir: number): string[] {
  const numTables = u16(view, tableDir + 4);
  for (let i = 0; i < numTables; i++) {
    const rec = tableDir + 12 + i * 16;
    if (u32(view, rec) !== 0x6e616d65) continue; // 'name'
    const at = u32(view, rec + 8);
    const count = u16(view, at + 2);
    const strings = at + u16(view, at + 4);
    const out: string[] = [];
    for (let r = 0; r < count; r++) {
      const nr = at + 6 + r * 12;
      const platform = u16(view, nr), nameId = u16(view, nr + 6), len = u16(view, nr + 8), off = u16(view, nr + 10);
      if (nameId !== 1 && nameId !== 4) continue;
      const start = strings + off;
      if (platform === 3 || platform === 0) {
        let s = '';
        for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(u16(view, start + k));
        out.push(s);
      } else if (platform === 1) {
        let s = '';
        for (let k = 0; k < len; k++) s += String.fromCharCode(view.getUint8(start + k));
        out.push(s);
      }
    }
    return out;
  }
  return [];
}

/**
 * One font out of a .ttc collection, rebuilt as a standalone font that
 * opentype.js can read (it doesn't read collections). A plain font is returned
 * as it is. The face whose names fit `script` is taken, else the first.
 */
export function pickFace(data: ArrayBuffer, script: CjkScript): ArrayBuffer {
  const view = new DataView(data);
  if (u32(view, 0) !== 0x74746366) return data; // not 'ttcf'
  const count = u32(view, 8);
  const dirs = Array.from({ length: count }, (_, i) => u32(view, 12 + i * 4));
  const dir = dirs.find((d) => fontNames(view, d).some((n) => FACE_HINTS[script].test(n))) ?? dirs[0];
  const numTables = u16(view, dir + 4);
  const tables = Array.from({ length: numTables }, (_, i) => {
    const rec = dir + 12 + i * 16;
    return { rec, offset: u32(view, rec + 8), length: u32(view, rec + 12) };
  });
  const head = 12 + numTables * 16;
  const size = tables.reduce((n, t) => n + ((t.length + 3) & ~3), head);
  const out = new Uint8Array(size);
  const outView = new DataView(out.buffer);
  out.set(new Uint8Array(data, dir, 12), 0);
  let at = head;
  tables.forEach((t, i) => {
    out.set(new Uint8Array(data, t.rec, 16), 12 + i * 16);
    outView.setUint32(12 + i * 16 + 8, at);
    out.set(new Uint8Array(data, t.offset, t.length), at);
    at += (t.length + 3) & ~3;
  });
  return out.buffer;
}

/** PostScript names to ask a browser for, best first (Chrome and Edge's Local Font Access). */
const BROWSER_FONTS: Record<CjkScript, Record<FontStyle, string[]>> = {
  'zh-Hans': {
    hand: ['KaiTi', 'STKaiti', 'Kaiti SC'],
    sans: ['MicrosoftYaHei', 'PingFangSC-Regular', 'NotoSansCJKsc-Regular', 'NotoSansSC-Regular', 'DengXian-Regular', 'SimHei', 'SimSun'],
  },
  'zh-Hant': { hand: ['DFKaiShu-SB-Estd-BF', 'Kaiti TC'], sans: ['MicrosoftJhengHeiRegular', 'PingFangTC-Regular', 'NotoSansCJKtc-Regular', 'PMingLiU'] },
  ja: { hand: ['UDDigiKyokashoN-R'], sans: ['YuGothic-Medium', 'YuGothic-Regular', 'HiraginoSans-W3', 'NotoSansCJKjp-Regular', 'Meiryo', 'MS-Gothic'] },
  ko: { hand: [], sans: ['MalgunGothic', 'MalgunGothicRegular', 'AppleSDGothicNeo-Regular', 'NotoSansCJKkr-Regular'] },
};

interface LocalFont { postscriptName: string; blob(): Promise<Blob> }

async function fromBrowser(script: CjkScript, style: FontStyle): Promise<ArrayBuffer | null> {
  const query = (window as unknown as { queryLocalFonts?: (o?: { postscriptNames?: string[] }) => Promise<LocalFont[]> }).queryLocalFonts;
  if (!query) return null;
  const table = BROWSER_FONTS[script];
  const names = style === 'sans' ? [...table.sans, ...table.hand] : [...table.hand, ...table.sans];
  try {
    const found = await query({ postscriptNames: names });
    const best = names.map((n) => found.find((f) => f.postscriptName === n)).find(Boolean);
    return best ? await (await best.blob()).arrayBuffer() : null;
  } catch {
    return null; // not allowed, or no user gesture
  }
}

const cache = new Map<string, Promise<opentype.Font | null>>();

/** A font from this computer with the letters of `script`, or null when none can be had. */
export function systemFont(script: CjkScript, style: FontStyle): Promise<opentype.Font | null> {
  const key = `${script}/${style}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      let data: ArrayBuffer | null = null;
      const bridge = window.drawflow?.systemFont;
      if (bridge) {
        const got = await bridge(script, style).catch(() => null);
        if (got && 'data' in got) data = got.data.buffer.slice(got.data.byteOffset, got.data.byteOffset + got.data.byteLength) as ArrayBuffer;
      }
      data ??= await fromBrowser(script, style);
      if (!data) return null;
      try {
        return opentype.parse(pickFace(data, script));
      } catch {
        return null;
      }
    })();
    cache.set(key, p);
    // a failed look-up may work later (e.g. once the browser is allowed to share fonts)
    void p.then((f) => { if (!f) cache.delete(key); });
  }
  return p;
}

/** Does this font have a letter for every character of the text (spaces and line breaks aside)? */
export function hasAllLetters(font: opentype.Font, text: string): boolean {
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    if (font.charToGlyphIndex(ch) === 0) return false;
  }
  return true;
}
