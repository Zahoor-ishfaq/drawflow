// Hearing when each word is said without a key or the internet: Whisper base
// runs in the desktop app's voice worker (electron/voice-core.cjs). The model
// (~76 MB) downloads once, on first use.

import i18n from '../../i18n';
import type { AudioClip } from '../../types';
import { clipCaptions } from '../audioTools';
import { timeWordsFromSpeech } from '../subtitles';
import type { Transcript } from './speech';

/** Languages offered for offline transcription (Whisper codes), with their own names. */
export const WORD_LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' }, { code: 'zh', name: '中文' }, { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' },
  { code: 'es', name: 'Español' }, { code: 'fr', name: 'Français' }, { code: 'de', name: 'Deutsch' }, { code: 'pt', name: 'Português' },
  { code: 'it', name: 'Italiano' }, { code: 'ru', name: 'Русский' }, { code: 'ar', name: 'العربية' }, { code: 'hi', name: 'हिन्दी' },
  { code: 'ur', name: 'اردو' }, { code: 'tr', name: 'Türkçe' }, { code: 'id', name: 'Bahasa Indonesia' }, { code: 'vi', name: 'Tiếng Việt' },
];

/** Can this app hear words offline (the desktop app, or the MCP server's page)? */
export const hasOfflineWords = (): boolean => typeof window !== 'undefined' && !!window.drawflow?.voiceTranscribe;

/** The language to listen for: from the words already typed, else the app's own language. */
export function guessLanguage(text?: string): string {
  const s = text ?? '';
  if (/[\u3040-\u30ff]/.test(s)) return 'ja';
  if (/[\u4e00-\u9fff]/.test(s)) return 'zh';
  if (/[\uac00-\ud7af]/.test(s)) return 'ko';
  if (/[\u0600-\u06ff]/.test(s)) return /[\u0679\u0688\u0691\u06ba\u06be\u06c1\u06d2]/.test(s) ? 'ur' : 'ar';
  if (/[\u0900-\u097f]/.test(s)) return 'hi';
  if (/[\u0400-\u04ff]/.test(s)) return 'ru';
  if (/[a-z]/i.test(s)) return 'en';
  const ui = i18n.language ?? 'en';
  return ui.startsWith('zh') ? 'zh' : ui.startsWith('ja') ? 'ja' : 'en';
}

/** A buffer as Whisper wants it: one channel at 16 kHz. */
export async function toWhisperPcm(buffer: AudioBuffer): Promise<Float32Array> {
  const rate = 16000;
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * rate)), rate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** Lines from timed words: a line ends at . ! ? (and 。！？) or a pause of over 0.6 s. */
function linesOf(words: Transcript['words']): Transcript['segments'] {
  const out: Transcript['segments'] = [];
  let line: Transcript['words'] = [];
  const cjk = (w: string) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(w);
  const flush = () => {
    if (!line.length) return;
    const text = line.reduce((acc, w, i) => acc + (i && !(cjk(w.word) && cjk(line[i - 1].word)) ? ' ' : '') + w.word, '');
    out.push({ text, start: line[0].start, end: line[line.length - 1].end });
    line = [];
  };
  words.forEach((w, i) => {
    const next = words[i + 1];
    line.push(w);
    if (/[.!?。！？]$/.test(w.word) || (next && next.start - w.end > 0.6)) flush();
  });
  flush();
  return out;
}

/** The words said in an audio buffer and when, heard offline. */
export async function transcribeOffline(buffer: AudioBuffer, language = 'en'): Promise<Transcript> {
  const hear = window.drawflow?.voiceTranscribe;
  if (!hear) throw new Error(i18n.t('err.wordsDesktop'));
  const r = await hear(await toWhisperPcm(buffer), language);
  if ('error' in r) throw new Error(r.error);
  return { text: r.text, words: r.words, segments: linesOf(r.words) };
}

/** Is the listening model on this computer already (so using it costs no download)? */
export async function wordsModelReady(): Promise<boolean> {
  if (!hasOfflineWords()) return false;
  const s = await window.drawflow?.voiceStatus?.().catch(() => null);
  return !!s?.wordsDownloaded;
}

/**
 * Subtitles for a clip whose words are known, with each word timed to when
 * it is really said (heard offline), not spread over the line.
 */
export async function heardCaptions(buffer: AudioBuffer, text: string): Promise<Partial<AudioClip>> {
  const made = clipCaptions(buffer, text);
  if (!made.cues?.length) return made;
  const heard = await transcribeOffline(buffer, guessLanguage(text));
  return heard.words.length ? { ...made, cues: timeWordsFromSpeech(made.cues, heard.words) } : made;
}
