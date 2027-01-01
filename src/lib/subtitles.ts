// Subtitles: words timed to the voice. A voice clip keeps its text and cues
// (in seconds into its audio), so subtitles follow the clip when it moves,
// is trimmed or is split; an imported .srt is kept on the project instead,
// in timeline seconds and replaces the voice's own. subtitleSprite.ts paints them.

import type { AudioClip, CaptionStyle, Project, SubtitleCue, SubtitleSettings, SubtitleWord } from '../types';

export const SUBTITLE_DEFAULTS: SubtitleSettings = {
  show: false, font: 'Arial', size: 44, position: 'bottom', color: '#ffffff', box: true,
};

export const CAPTION_STYLES: CaptionStyle[] = ['plain', 'highlight', 'pop', 'karaoke', 'typewriter'];
export const DEFAULT_ACCENT = '#ffd60a';

/** Where a subtitle on the timeline is kept, so a change to its words goes back to the right place. */
export interface CueRef {
  /** the voice clip it belongs to, or null for an imported .srt */
  clipId: string | null;
  index: number;
}

/** A subtitle in timeline seconds, with where it came from. */
export interface TimelineCue extends SubtitleCue {
  ref?: CueRef;
}

/** Two rows of about 42 Latin letters, or 21 Chinese, Japanese or Korean characters. */
const CUE_WIDTH = 84;

export function subtitleSettings(project: Pick<Project, 'subtitles'>): SubtitleSettings {
  return { ...SUBTITLE_DEFAULTS, ...project.subtitles };
}

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/;

/** Width in Latin letters: wide scripts take two. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += WIDE.test(ch) ? 2 : 1;
  return w;
}

/** Where to cut a line that is too long: after a comma if there is one, else a space, else anywhere. */
function breakPoint(s: string, limit: number): number {
  const chars = Array.from(s);
  let width = 0, end = 0;
  for (; end < chars.length; end++) {
    width += textWidth(chars[end]);
    if (width > limit) break;
  }
  const head = chars.slice(0, end).join('');
  const clause = Math.max(...[...',，、'].map((m) => head.lastIndexOf(m)));
  if (clause >= head.length / 3) return clause + 1;
  const space = head.lastIndexOf(' ');
  return space > 0 ? space + 1 : head.length;
}

const ENDS_SENTENCE = /[.!?。！？]["'”’)）]*$/;
const glue = (a: string, b: string) => (WIDE.test(a.slice(-1)) ? `${a}${b}` : `${a} ${b}`);

/** Split narration into subtitle-sized chunks, at sentence and clause breaks. */
export function chunkText(text: string, limit = CUE_WIDTH): string[] {
  const out: string[] = [];
  for (let part of text.trim().split(/(?<=[.!?:;])\s+|(?<=[。！？；：])\s*|\n+/)) {
    part = part.trim();
    while (textWidth(part) > limit) {
      const cut = breakPoint(part, limit);
      out.push(part.slice(0, cut).trim());
      part = part.slice(cut).trim();
    }
    if (part) out.push(part);
  }
  const merged: string[] = []; // short neighbours share a cue when they fit
  for (const p of out) {
    const last = merged[merged.length - 1];
    if (last && !ENDS_SENTENCE.test(last) && textWidth(last) + 1 + textWidth(p) <= limit) merged[merged.length - 1] = glue(last, p);
    else merged.push(p);
  }
  return merged;
}

interface Span { start: number; end: number }
/** Punctuation, as a point in the text measured in width. */
interface Mark { at: number; strong: boolean }
/** A point in the text known to line up with a point in the speech. */
interface Anchor { at: number; clock: number }

/** How well a stretch of text must fit its stretch of speech: seconds of slack, and slack per second. */
const SLACK = 0.25, SLACK_RATE = 0.2;
/** Cost of a sentence end or a comma with no pause, and of a pause of 0.3 s with no punctuation. */
const SKIP_STOP = 1.2, SKIP_COMMA = 0.15, QUIET = 0.3;
/** How far back an alignment step looks, so a very long clip stays quick. */
const REACH = 160;

/**
 * Narrators pause at punctuation, and pauses can be measured, so punctuation
 * can be pinned to the audio. Each mark may claim a pause; a claim costs
 * whatever it does to the speaking pace on either side, leaving a mark or a
 * long pause unclaimed costs too, and the cheapest path through the whole clip
 * wins. Pinning to a pause stops timing errors adding up along the clip.
 */
function alignToPauses(marks: Mark[], total: number, said: Span[]): Anchor[] {
  const clock: number[] = []; // seconds of speech before each pause
  let spoken = 0;
  for (const s of said) clock.push((spoken += s.end - s.start));
  const pauses = said.length - 1;
  const pace = spoken / total; // seconds of speech per unit of text
  const skipMark = [0], skipPause = [0];
  for (const m of marks) skipMark.push(skipMark[skipMark.length - 1] + (m.strong ? SKIP_STOP : SKIP_COMMA));
  for (let j = 0; j < pauses; j++) skipPause.push(skipPause[j] + ((said[j + 1].start - said[j].end) / QUIET) ** 2);

  interface Node { mark: number; pause: number; cost: number; from: Node | null }
  const nodes: Node[] = [{ mark: -1, pause: -1, cost: 0, from: null }];
  const reach = (mark: number, pause: number): Node | null => {
    const at = mark < marks.length ? marks[mark].at : total;
    const heard = pause < pauses ? clock[pause] : spoken;
    let best: Node | null = null;
    for (let k = nodes.length - 1; k >= Math.max(0, nodes.length - REACH); k--) {
      const n = nodes[k];
      if (n.mark >= mark || n.pause >= pause) continue;
      const want = (at - (n.mark < 0 ? 0 : marks[n.mark].at)) * pace;
      const got = heard - (n.pause < 0 ? 0 : clock[n.pause]);
      const off = (got - want) / (SLACK + SLACK_RATE * want);
      const cost = n.cost + off * off + skipMark[mark] - skipMark[n.mark + 1] + skipPause[pause] - skipPause[n.pause + 1];
      if (!best || cost < best.cost) best = { mark, pause, cost, from: n };
    }
    return best;
  };

  const band = Math.min(30, Math.max(3, spoken * 0.15));
  marks.forEach((m, i) => {
    for (let j = 0; j < pauses; j++) {
      if (Math.abs(clock[j] - m.at * pace) > band) continue;
      const node = reach(i, j);
      if (node) nodes.push(node);
    }
  });
  const anchors: Anchor[] = [];
  for (let n = reach(marks.length, pauses)?.from ?? null; n && n.from; n = n.from) anchors.unshift({ at: marks[n.mark].at, clock: clock[n.pause] });
  return anchors;
}

/**
 * Time the text to the speech. Between pinned points the words are spread
 * over the time the narrator is actually speaking, so a pause holds the words
 * instead of dragging them out of step.
 */
export function cuesFromSpeech(text: string, speech: Span[], limit = CUE_WIDTH): SubtitleCue[] {
  const chunks = chunkText(text, limit);
  const said = speech.filter((s) => s.end > s.start);
  if (!chunks.length || !said.length) return [];

  const starts: number[] = [];
  const marks: Mark[] = [];
  let total = 0;
  for (const chunk of chunks) {
    starts.push(total);
    const chars = Array.from(chunk);
    chars.forEach((ch, i) => {
      total += textWidth(ch);
      if (/[.,;:!?。，、；：！？]/.test(ch) && (i === chars.length - 1 || /[\s"'”’)）]/.test(chars[i + 1]) || WIDE.test(ch))) {
        marks.push({ at: total, strong: /[.!?。！？]/.test(ch) });
      }
    });
    total += 1;
  }
  const inside = marks.filter((m) => m.at < total - 2);
  const spoken = said.reduce((n, s) => n + s.end - s.start, 0);
  const points: Anchor[] = [{ at: 0, clock: 0 }, ...alignToPauses(inside, total, said), { at: total, clock: spoken }];

  /** Seconds of speech by this point in the text. */
  const heardBy = (at: number): number => {
    let k = 0;
    while (k < points.length - 2 && points[k + 1].at <= at) k++;
    const a = points[k], b = points[k + 1];
    return a.clock + ((at - a.at) / (b.at - a.at)) * (b.clock - a.clock);
  };
  /** The time in the audio after this much speech. Exactly at a pause: its end for a start, its beginning for an end. */
  const timeOf = (heard: number, starting: boolean): number => {
    let left = heard;
    for (const s of said) {
      const d = s.end - s.start;
      if (starting ? left < d : left <= d + 1e-9) return s.start + Math.min(left, d);
      left -= d;
    }
    return said[said.length - 1].end;
  };

  const cues = chunks.map((chunk, i) => ({
    start: timeOf(heardBy(starts[i]), true),
    end: timeOf(i + 1 < chunks.length ? heardBy(starts[i + 1] - 1) : spoken, false),
    text: chunk,
    // each word is timed the same way as the lines: by where it sits in the text
    words: wordSpans(chunk).map((w) => ({
      text: w.text,
      start: +timeOf(heardBy(starts[i] + w.from), true).toFixed(3),
      end: +timeOf(heardBy(Math.min(total, starts[i] + w.to)), false).toFixed(3),
    })),
  }));
  // give the eye a moment after the last word, without touching the next line
  return cues.map((c, i) => ({
    start: +c.start.toFixed(3),
    end: +Math.min(c.end + 0.3, cues[i + 1]?.start ?? Infinity).toFixed(3),
    text: c.text,
    words: c.words,
  }));
}

// --- words -------------------------------------------------------------------

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
const OPENERS = /^[(\[{“‘《「『【〈（]+$/;

/**
 * The words of a line, each with the punctuation that belongs to it, and where
 * it sits in the line (measured in width, see textWidth). Chinese and Japanese
 * have no spaces: the browser's dictionary finds the words.
 */
export function wordSpans(text: string): { text: string; from: number; to: number }[] {
  const out: { text: string; from: number; to: number }[] = [];
  let at = 0;
  let pending = ''; // an opening bracket or quote waits for the word after it
  const pieces = segmenter
    ? Array.from(segmenter.segment(text), (p) => ({ s: p.segment, word: !!p.isWordLike }))
    : text.split(/(\s+)/).map((s) => ({ s, word: !!s.trim() }));
  for (const { s, word } of pieces) {
    const w = textWidth(s);
    if (!s.trim()) { at += w; continue; }
    const last = out[out.length - 1];
    if (word || !last) {
      out.push({ text: pending + s, from: at - textWidth(pending), to: at + w });
      pending = '';
    } else if (OPENERS.test(s)) {
      pending += s;
    } else if (last.to === at) {
      last.text += s; // a comma, a full stop or a closing quote stays with the word before it
      last.to = at + w;
    } else if (/^["']+$/.test(s)) {
      pending += s; // a straight quote after a space opens
    } else {
      out.push({ text: s, from: at, to: at + w });
    }
    at += w;
  }
  if (pending && out.length) out[out.length - 1].text += pending;
  return out;
}

/** A line's words spread over its time by their length, for subtitles that have no word times. */
export function estimateWords(cue: Pick<SubtitleCue, 'start' | 'end' | 'text'>): SubtitleWord[] {
  const spans = wordSpans(cue.text);
  if (!spans.length) return [];
  const total = spans[spans.length - 1].to;
  // the last words end a little before the line goes, as a narrator's would
  const speaking = Math.max(0.05, (cue.end - cue.start) - Math.min(0.3, (cue.end - cue.start) * 0.15));
  return spans.map((w) => ({
    text: w.text,
    start: +(cue.start + (w.from / total) * speaking).toFixed(3),
    end: +(cue.start + (w.to / total) * speaking).toFixed(3),
  }));
}

/** A line's words: their own times when it has them, else spread over the line. */
export function wordsOf(cue: SubtitleCue): SubtitleWord[] {
  return cue.words?.length ? cue.words : estimateWords(cue);
}

/** Han, kana and hangul: scripts written without spaces between words. */
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** A word without case or punctuation, for matching. */
export const plainWord = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Put word times from speech recognition (Whisper) on lines made from the same
 * words. Words are matched in order, so a word heard differently only loses
 * its own time: it is spread between its neighbours.
 */
export function timeWordsFromSpeech(cues: SubtitleCue[], heard: { word: string; start: number; end: number }[]): SubtitleCue[] {
  const said = heard.map((h) => ({ ...h, key: plainWord(h.word) })).filter((h) => h.key);
  // Chinese and Japanese are split into words differently by the recogniser and
  // by the subtitles, so they are matched letter by letter: each heard piece
  // shares its time among its letters
  const letters: { ch: string; start: number; end: number; piece: number }[] = [];
  const firstLetter: number[] = [];
  said.forEach((h, j) => {
    firstLetter.push(letters.length);
    const chs = Array.from(h.key);
    const step = (h.end - h.start) / chs.length;
    chs.forEach((ch, q) => letters.push({ ch, start: h.start + step * q, end: h.start + step * (q + 1), piece: j }));
  });
  firstLetter.push(letters.length);
  let k = 0, c = 0; // the next heard piece, and the next heard letter
  const after = (j: number) => { k = j + 1; c = firstLetter[k]; };
  return cues.map((cue) => {
    const words = wordsOf(cue).map((w) => ({ ...w }));
    const known = words.map((w) => {
      const key = plainWord(w.text);
      for (let j = k; j < Math.min(said.length, k + 4); j++) {
        if (said[j].key === key) { after(j); return said[j]; }
      }
      if (!key || !CJK.test(key)) return null;
      const chs = Array.from(key);
      const from = Math.max(c, firstLetter[k] ?? letters.length);
      for (let p = from; p < Math.min(letters.length - chs.length + 1, from + 24); p++) {
        if (chs.every((ch, q) => letters[p + q].ch === ch)) {
          const last = letters[p + chs.length - 1];
          c = p + chs.length;
          // past the piece it ends in, once that piece is used up
          k = last.piece + (c >= firstLetter[last.piece + 1] ? 1 : 0);
          return { start: letters[p].start, end: last.end };
        }
      }
      return null;
    });
    words.forEach((w, i) => {
      const hit = known[i];
      if (hit) { w.start = +hit.start.toFixed(3); w.end = +hit.end.toFixed(3); }
    });
    if (!known.some(Boolean)) return { ...cue, words };
    // keep the words in order and inside the line
    for (let i = 0; i < words.length; i++) {
      const lo = i ? words[i - 1].end : cue.start;
      if (!known[i]) {
        let j = i; while (j < words.length && !known[j]) j++;
        const hi = j < words.length ? words[j].start : cue.end;
        const step = (hi - lo) / (j - i);
        for (let q = i; q < j; q++) { words[q].start = +(lo + step * (q - i)).toFixed(3); words[q].end = +(lo + step * (q - i + 1)).toFixed(3); }
        i = j - 1;
      }
    }
    const start = Math.min(cue.start, words[0].start);
    const end = Math.max(cue.end, words[words.length - 1].end);
    return { ...cue, start, end, words };
  });
}

const STOP = /[.!?;:,。！？；：，、]["'”’)）」』]*$/;

/**
 * Short captions: a few words at a time, each shown from its first word until
 * the next group starts. A group also ends at a comma or a full stop.
 */
export function groupCues<C extends SubtitleCue>(cues: C[], size: number): C[] {
  if (!size || size < 1) return cues;
  const out: C[] = [];
  for (const cue of cues) {
    const words = wordsOf(cue);
    const groups: SubtitleWord[][] = [];
    let cur: SubtitleWord[] = [];
    for (const w of words) {
      cur.push(w);
      if (cur.length >= size || STOP.test(w.text)) { groups.push(cur); cur = []; }
    }
    if (cur.length) groups.push(cur);
    groups.forEach((g, i) => {
      out.push({
        ...cue,
        start: i ? g[0].start : cue.start,
        end: i + 1 < groups.length ? groups[i + 1][0].start : cue.end,
        text: g.reduce((acc, w) => (acc ? glue(acc, w.text) : w.text), ''),
        words: g,
      });
    });
  }
  return out;
}

/** Every subtitle in the project, in timeline seconds. An imported .srt wins, so a corrected file can replace the voice's own. */
export function subtitleCues(project: Pick<Project, 'subtitles'>, clips: AudioClip[]): TimelineCue[] {
  const imported = project.subtitles?.cues;
  if (imported?.length) {
    return imported.map((c, index) => ({ ...c, ref: { clipId: null, index } })).sort((a, b) => a.start - b.start);
  }
  const out: TimelineCue[] = [];
  for (const c of clips) {
    if (c.lane !== 'voice' || c.muted || !c.cues) continue;
    const shift = c.startTime - c.offset;
    c.cues.forEach((q, index) => {
      const start = Math.max(c.startTime, q.start + shift);
      const end = Math.min(c.startTime + c.duration, q.end + shift);
      if (end - start <= 0.05) return;
      const cue: TimelineCue = { start, end, text: q.text, ref: { clipId: c.id, index } };
      if (q.words?.length) cue.words = q.words.map((w) => ({ ...w, start: w.start + shift, end: w.end + shift }));
      out.push(cue);
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The subtitles as they show in the video: whole lines, or a few words at a time. */
export function screenCues(project: Pick<Project, 'subtitles'>, clips: AudioClip[]): TimelineCue[] {
  const s = subtitleSettings(project);
  const cues = subtitleCues(project, clips);
  return (s.style ?? 'plain') !== 'plain' && s.group ? groupCues(cues, s.group) : cues;
}

/**
 * Store new words for a subtitle (from the timeline, in timeline seconds)
 * where it came from: the imported file, or its voice clip.
 */
export function cueWordsPatch(
  project: Pick<Project, 'subtitles'>,
  clips: AudioClip[],
  ref: CueRef,
  words: SubtitleWord[],
): { subtitles?: SubtitleSettings; clip?: { id: string; cues: SubtitleCue[] } } | null {
  if (ref.clipId === null) {
    const cues = project.subtitles?.cues;
    if (!cues?.[ref.index]) return null;
    return { subtitles: { ...subtitleSettings(project), cues: cues.map((c, i) => (i === ref.index ? { ...c, words } : c)) } };
  }
  const clip = clips.find((c) => c.id === ref.clipId);
  if (!clip?.cues?.[ref.index]) return null;
  const shift = clip.startTime - clip.offset;
  const back = words.map((w) => ({ ...w, start: +(w.start - shift).toFixed(3), end: +(w.end - shift).toFixed(3) }));
  return { clip: { id: clip.id, cues: clip.cues.map((c, i) => (i === ref.index ? { ...c, words: back } : c)) } };
}

/** Subtitles for a part of the video: only what shows in it, timed from its start. */
export function cuesInRange(cues: SubtitleCue[], from: number, to: number): SubtitleCue[] {
  return cues
    .filter((c) => c.end > from && c.start < to)
    .map((c) => {
      const cue: SubtitleCue = { start: Math.max(0, c.start - from), end: Math.min(to, c.end) - from, text: c.text };
      if (c.words?.length) cue.words = c.words.map((w) => ({ ...w, start: w.start - from, end: w.end - from }));
      return cue;
    });
}

export function cueAt(cues: SubtitleCue[], t: number): SubtitleCue | null {
  let hit: SubtitleCue | null = null;
  for (const c of cues) {
    if (c.start > t) break;
    if (t < c.end) hit = c;
  }
  return hit;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: SubtitleCue[]): string {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
function readTime(s: string): number | null {
  const m = TIME.exec(s);
  if (!m) return null;
  return (Number(m[1] ?? 0) * 3600) + (Number(m[2]) * 60) + Number(m[3]) + (Number(m[4].padEnd(3, '0')) / 1000);
}

/** The text of a subtitle file. Older Chinese ones are often GBK rather than UTF-8. */
export function decodeSrt(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('gb18030').decode(b);
  }
}

/** Download subtitles as an .srt file. */
export function saveSrt(name: string, cues: SubtitleCue[]): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toSrt(cues)], { type: 'application/x-subrip' }));
  a.download = `${name.replace(/[^\p{L}\p{N}\- ]+/gu, '').trim() || 'subtitles'}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Read an .srt (or .vtt) file. Formatting tags are dropped; broken blocks are skipped. */
export function parseSrt(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const row = lines.findIndex((l) => l.includes('-->'));
    if (row < 0) continue;
    const [from, to] = lines[row].split('-->');
    const start = readTime(from), end = readTime(to);
    const words = lines.slice(row + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    if (start === null || end === null || end <= start || !words) continue;
    cues.push({ start, end, text: words });
  }
  return cues;
}
