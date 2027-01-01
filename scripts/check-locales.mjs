// Checks every translation in src/i18n/locales against en.json:
//   missing  - a text English has and this language doesn't (shows in English meanwhile)
//   extra    - a text English no longer has (left over, or a typo in the key)
//   mismatch - {{placeholders}} or <tags> that differ from the English text
// Plural forms are compared by their base key, because languages have different
// plural forms (English one/other, Chinese and Japanese only other).
//   node scripts/check-locales.mjs            report; fails on extra or mismatch
//   node scripts/check-locales.mjs --strict   also fails on missing

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales');
const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(obj, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out.set(key, String(v));
  }
  return out;
}

/** The base key of each text, with every text it has (a plural has several). */
function byBase(flat) {
  const out = new Map();
  for (const [k, v] of flat) {
    const base = k.replace(PLURAL, '');
    out.set(base, [...(out.get(base) ?? []), v]);
  }
  return out;
}

const marks = (s) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}|<\/?(\w+)\s*\/?>/g)].map((m) => m[1] ?? `<${m[2]}>`);
const sameMarks = (a, b) => JSON.stringify([...new Set(marks(a))].sort()) === JSON.stringify([...new Set(marks(b))].sort());

export function checkLocales() {
  const read = (f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  const en = byBase(flatten(read('en.json')));
  const report = {};
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
    const other = byBase(flatten(read(file)));
    const r = { missing: [], extra: [], mismatch: [] };
    for (const [key, texts] of en) {
      const theirs = other.get(key);
      if (!theirs) { r.missing.push(key); continue; }
      // `count` may be left out of a language's single plural form ("{{count}} lines" vs "共 {{count}} 行" keeps it; fine either way)
      const want = texts[texts.length - 1], got = theirs[theirs.length - 1];
      if (!sameMarks(want, got)) r.mismatch.push(`${key}: "${got}" should have ${JSON.stringify([...new Set(marks(want))])}`);
    }
    for (const key of other.keys()) if (!en.has(key)) r.extra.push(key);
    report[file.replace(/\.json$/, '')] = r;
  }
  return report;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const strict = process.argv.includes('--strict');
  let failed = false;
  for (const [lang, r] of Object.entries(checkLocales())) {
    console.log(`${lang}: ${r.missing.length} missing, ${r.extra.length} extra, ${r.mismatch.length} mismatched`);
    for (const k of r.missing) console.log(`  missing  ${k}`);
    for (const k of r.extra) console.log(`  extra    ${k}`);
    for (const k of r.mismatch) console.log(`  mismatch ${k}`);
    if (r.extra.length || r.mismatch.length || (strict && r.missing.length)) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
