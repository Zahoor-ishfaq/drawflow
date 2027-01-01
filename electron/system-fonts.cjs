// Finds a font on this computer that has Chinese, Japanese or Korean letters,
// for text on the board in those scripts: the bundled fonts only have Latin
// letters. Shared by the desktop app (main process) and the MCP server.
// It returns the font file as it is on disk; the page picks the right face
// out of a .ttc collection (src/lib/fallbackFonts.ts).
'use strict';

const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');

/**
 * Candidates per script, best first. 'hand' prefers a brush or textbook style
 * that suits a whiteboard; 'sans' a clean one. Each falls back to the other.
 */
const CANDIDATES = {
  win32: {
    'zh-Hans': { hand: ['simkai.ttf', 'STKAITI.TTF', 'STXINGKA.TTF'], sans: ['msyh.ttc', 'Deng.ttf', 'simhei.ttf', 'simsun.ttc'] },
    'zh-Hant': { hand: ['kaiu.ttf'], sans: ['msjh.ttc', 'mingliub.ttc', 'mingliu.ttc'] },
    ja: { hand: ['UDDigiKyokashoN-R.ttc', 'UDDigiKyokashoN-B.ttc'], sans: ['YuGothM.ttc', 'YuGothR.ttc', 'meiryo.ttc', 'msgothic.ttc'] },
    ko: { hand: [], sans: ['malgun.ttf', 'gulim.ttc', 'batang.ttc'] },
  },
  darwin: {
    'zh-Hans': { hand: ['Supplemental/Kaiti.ttc', 'Supplemental/Songti.ttc'], sans: ['PingFang.ttc', 'Hiragino Sans GB.ttc', 'STHeiti Light.ttc'] },
    'zh-Hant': { hand: ['Supplemental/Kaiti.ttc'], sans: ['PingFang.ttc', 'STHeiti Light.ttc'] },
    ja: { hand: ['Supplemental/Klee.ttc'], sans: ['ヒラギノ角ゴシック W3.ttc', 'Hiragino Sans GB.ttc', 'Supplemental/Osaka.ttf'] },
    ko: { hand: [], sans: ['AppleSDGothicNeo.ttc', 'Supplemental/AppleGothic.ttf'] },
  },
  linux: {
    'zh-Hans': { hand: ['arphic/ukai.ttc', 'truetype/arphic/ukai.ttc'], sans: [] },
    'zh-Hant': { hand: ['arphic/ukai.ttc', 'truetype/arphic/ukai.ttc'], sans: [] },
    ja: { hand: [], sans: ['truetype/fonts-japanese-gothic.ttf'] },
    ko: { hand: [], sans: ['truetype/nanum/NanumGothic.ttf'] },
  },
};

/** Noto CJK and WenQuanYi have every script, so Linux tries them for all. */
const LINUX_ANY = [
  'opentype/noto/NotoSansCJK-Regular.ttc', 'noto-cjk/NotoSansCJK-Regular.ttc', 'google-noto-cjk/NotoSansCJK-Regular.ttc',
  'opentype/noto/NotoSerifCJK-Regular.ttc', 'truetype/wqy/wqy-microhei.ttc', 'truetype/wqy/wqy-zenhei.ttc', 'wqy-microhei/wqy-microhei.ttc',
  'truetype/droid/DroidSansFallbackFull.ttf',
];

function fontDirs() {
  if (process.platform === 'win32') {
    const dirs = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')];
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
    return dirs;
  }
  if (process.platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library/Fonts')];
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.local/share/fonts'), path.join(os.homedir(), '.fonts')];
}

/**
 * The first font that exists for `script` ('zh-Hans' | 'zh-Hant' | 'ja' | 'ko'),
 * as { file, data } (the whole file), or null when there is none.
 */
function findSystemFont(script, style = 'hand') {
  const table = (CANDIDATES[process.platform] || CANDIDATES.linux)[script];
  if (!table) return null;
  const names = style === 'sans' ? [...table.sans, ...table.hand] : [...table.hand, ...table.sans];
  if (process.platform === 'linux') names.push(...LINUX_ANY);
  const dirs = fontDirs();
  for (const name of names) {
    for (const dir of dirs) {
      const file = path.join(dir, name);
      if (!existsSync(file)) continue;
      try {
        return { file: path.basename(file), data: readFileSync(file) };
      } catch { /* unreadable: try the next */ }
    }
  }
  return null;
}

module.exports = { findSystemFont };
