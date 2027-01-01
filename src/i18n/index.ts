// The editor's languages. Every word on screen comes from a JSON file per
// language in ./locales (en.json is the source; the others translate it), read
// through i18next. A text that a language doesn't have yet falls back to English,
// so a half-done translation still works. See docs/translating.md.

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import zhCN from './locales/zh-CN.json';
import ja from './locales/ja.json';

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'ja', name: '日本語' },
] as const;
export type Language = (typeof LANGUAGES)[number]['code'];

const SAVED = 'drawflow.language';
const known = (code: string | null): code is Language => LANGUAGES.some((l) => l.code === code);

/** The language chosen before, else the computer's own (the desktop app reports the system's), else English. */
export function detectLanguage(): Language {
  try {
    const saved = localStorage.getItem(SAVED);
    if (known(saved)) return saved;
  } catch { /* storage blocked: go by the system */ }
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const t = (tag ?? '').toLowerCase();
    if (t.startsWith('zh')) return 'zh-CN';
    if (t.startsWith('ja')) return 'ja';
    if (t.startsWith('en')) return 'en';
  }
  return 'en';
}

/** Switch the whole editor to another language, and remember it. */
export function setLanguage(code: Language) {
  try { localStorage.setItem(SAVED, code); } catch { /* still switches for now */ }
  void i18n.changeLanguage(code);
}

// <html lang> picks the right Chinese or Japanese shapes from the fonts (see index.css)
// and the desktop app's own menus and dialogs follow the editor's language
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
  window.drawflow?.setUiLanguage?.(lng);
});

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, 'zh-CN': { translation: zhCN }, ja: { translation: ja } },
  lng: detectLanguage(),
  fallbackLng: 'en',
  supportedLngs: LANGUAGES.map((l) => l.code),
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});
document.documentElement.lang = i18n.language;
window.drawflow?.setUiLanguage?.(i18n.language);

export default i18n;
