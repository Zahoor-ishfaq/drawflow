# Translating DrawFlow

The editor can be shown in English, Simplified Chinese (简体中文) and Japanese
(日本語). Pick the language in **View → Language**. The first time, DrawFlow
follows your computer's language; after you pick one, it remembers it.

## How it works

- Every text on screen lives in one JSON file per language in
  [`src/i18n/locales/`](../src/i18n/locales): `en.json` is the source, and
  `zh-CN.json` and `ja.json` translate it key by key.
- The files are read through [i18next](https://www.i18next.com/) and
  [react-i18next](https://react.i18next.com/). Components call
  `t('section.key')`, and TypeScript checks every key against `en.json`, so a
  typo fails the build.
- A text that a language doesn't have yet shows in English, so a half-done
  translation still works.
- `<html lang>` follows the language, so the browser picks Chinese or Japanese
  shapes for shared characters. The font list for each language is in
  `src/index.css`.

- Code outside the components (AI error explanations, progress messages)
  uses `i18n.t('section.key')` from `src/i18n`, so its texts live in the same
  files.
- The desktop app's own menus and dialogs (File, Edit, View, Window, Help, the
  Open and Save dialogs, Connect to AI apps) are in
  [`electron/menu-text.cjs`](../electron/menu-text.cjs). The page tells the
  desktop app which language it shows, and the menus are rebuilt in it.

What stays in English on purpose:

- Messages for AI apps and scripts (`src/lib/api.ts`, `src/lib/automation.ts`,
  the MCP server and the CLI). AI agents read them, not people.
- The words drawn by the built-in templates. Their names and descriptions in
  the Projects dialog are translated; the board text is yours to change.
- Search words in the picture library. Searching in Chinese or Japanese shows
  a hint to use English words for now.
- Names that are the same in every language: DrawFlow, OpenAI, Groq, Gemini,
  VoiceStudio, file types and key names.

## Chinese, Japanese and Korean text on the board

The handwriting fonts that come with DrawFlow have Latin letters only. When a
text on the board has Chinese, Japanese or Korean letters, DrawFlow draws those
letters with a font that is already on the computer, and keeps its own font for
the rest:

- Japanese kana picks a Japanese font, Hangul a Korean one. Han characters pick
  Japanese when the editor is in Japanese, Traditional Chinese when the text
  has characters only Traditional Chinese uses, and Simplified Chinese otherwise.
- The desktop app reads the font file from the system font folder
  ([`electron/system-fonts.cjs`](../electron/system-fonts.cjs)): for example
  Microsoft YaHei, Yu Gothic and Malgun Gothic on Windows, PingFang and
  Hiragino on macOS, Noto CJK on Linux. The web version asks the browser for
  local fonts (`window.queryLocalFonts`), which Chrome and Edge allow after a
  permission prompt.
- The letters become strokes like any other text, so the hand draws them and
  the exported video does not depend on the viewer's fonts.
- If no such font is found, adding the text stops with a message that says so,
  instead of drawing empty boxes.

The code is in `src/lib/fallbackFonts.ts` and `fontFor()` in
`src/lib/textToPaths.ts`; `tests/languages.spec.mjs` checks it.

## Fixing or improving a translation

1. Open the language's file, for example `src/i18n/locales/zh-CN.json`.
2. Change the text on the right. Keep the key on the left as it is.
3. Keep every `{{placeholder}}` and `<b>…</b>` tag that the English text has.
   You can move them to wherever your language needs them.
4. Run `npm run i18n:check`. It lists missing texts, keys that English no
   longer has, and placeholders that don't match.

Plurals: English has `key_one` and `key_other`. Chinese and Japanese need only
`key_other`, because they don't change a word for the number.

## Adding a language

1. Copy `en.json` to the new language's code, for example `ko.json` or
   `zh-TW.json`, and translate it.
2. Add it to `LANGUAGES` and `resources` in `src/i18n/index.ts`, and teach
   `detectLanguage()` which system languages should pick it.
3. Add a font list for it in `src/index.css`, like `:root:lang(ja)`.
4. Run `npm run i18n:check` and `npx playwright test tests/languages.spec.mjs`.

## Adding a new text to the editor

Add the English text to `en.json` under the section it belongs to, use it with
`t('section.key')`, and add the same key to every other language. If you don't
speak a language, copy the English text there and say so in the pull request,
so a speaker can translate it.

## Review

The Chinese and Japanese texts were drafted with the help of a machine, and
they need a review by native speakers. Corrections are very welcome as pull
requests or issues.
