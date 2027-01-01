import i18n from '../i18n';
// Presenter recording: the camera and microphone record while the scribe
// plays. The clip lands on the board as a presenter in a circle in the corner,
// starting with the element that was playing, and its sound goes on the Voice
// lane at the same moment, so subtitles and "fit to narration" work with it.

import { useSyncExternalStore } from 'react';
import { activeSequence, useStore } from '../store/useStore';
import { audioContext, decodeToSource } from '../store/audioSources';
import { encodeWav } from './audioMix';
import { loadVideoFile } from './video';
import { addPresenterElement } from './addElements';
import type { DrawElement } from '../types';

export interface PresenterState {
  /** the recorder window is showing */
  open: boolean;
  /** the camera is on (preview showing) */
  stream: MediaStream | null;
  recording: boolean;
  /** turning the take into a clip */
  saving: boolean;
  startedAt: number;
  error: string | null;
}

let state: PresenterState = { open: false, stream: null, recording: false, saving: false, startedAt: 0, error: null };
const listeners = new Set<() => void>();
function setState(next: Partial<PresenterState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
export function usePresenter(): PresenterState {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => state,
  );
}

let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let unsubscribe: (() => void) | null = null;

function pickMime(): string {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return candidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
}

/** Show the recorder window and turn the camera on. */
export function openPresenterRecorder(): void {
  setState({ open: true });
  void openCamera();
}

/** Close the recorder window (stops a recording in progress, which is kept). */
export function closePresenterRecorder(): void {
  closeCamera();
  setState({ open: false, error: null });
}

/** Turn the camera and microphone on, for the preview. */
export async function openCamera(): Promise<void> {
  if (state.stream) return;
  setState({ error: null });
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    setState({ stream });
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    setState({
      error: name === 'NotAllowedError'
        ? 'Camera or microphone access was blocked. Allow them (in Windows: Settings → Privacy → Camera) and try again.'
        : name === 'NotFoundError' ? 'No camera found.' : 'The camera could not be started. Is another app using it?',
    });
  }
}

/** Turn the camera off (closing the recorder). */
export function closeCamera(): void {
  if (state.recording) stopPresenter();
  state.stream?.getTracks().forEach((t) => t.stop());
  setState({ stream: null });
}

/** The element playing at time t (the presenter starts with it), or null on an empty board. */
function elementAt(t: number) {
  const seq = activeSequence(useStore.getState().elements).filter((e) => !e.pinned);
  let hit = seq[0] ?? null;
  for (const e of seq) if (e.startTime <= t + 1e-6) hit = e;
  return hit;
}

/**
 * Start recording. With `playAlong`, the scribe plays from the start of the
 * element at the playhead, so you can talk over it; recording stops by itself
 * when playback ends.
 */
export function startPresenter(playAlong: boolean): void {
  if (!state.stream || state.recording) return;
  const s = useStore.getState();
  s.pause();
  const anchor = playAlong ? elementAt(s.currentTime) : null;
  const startedAt = anchor ? anchor.startTime : s.currentTime;
  chunks = [];
  const mime = pickMime();
  recorder = new MediaRecorder(state.stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1_500_000 });
  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  recorder.onstop = () => void finish(startedAt, anchor?.id ?? null);
  recorder.start(500);
  setState({ recording: true, startedAt, error: null });
  if (playAlong) {
    s.setTime(startedAt);
    s.play();
    unsubscribe = useStore.subscribe((st, prev) => {
      if (prev.isPlaying && !st.isPlaying && state.recording) stopPresenter();
    });
  }
}

export function stopPresenter(): void {
  if (!state.recording) return;
  unsubscribe?.();
  unsubscribe = null;
  useStore.getState().pause();
  try { recorder?.stop(); } catch { /* already stopped */ }
}

async function finish(startedAt: number, anchorId: string | null): Promise<void> {
  setState({ recording: false, saving: true });
  const type = recorder?.mimeType || 'video/webm';
  recorder = null;
  const blob = new Blob(chunks, { type });
  chunks = [];
  try {
    if (blob.size < 2000) throw new Error(i18n.t('err.nothingRecorded'));
    const n = useStore.getState().elements.filter((e) => e.video && e.pinned).length + 1;
    const name = `Presenter ${n}`;
    const v = await loadVideoFile(new File([blob], `${name}.webm`, { type }));
    const el = addPresenterElement(v, name, anchorId);
    // the voice goes on the Voice lane (just the sound, not a second copy of the video)
    try {
      const buffer = await audioContext().decodeAudioData(await blob.arrayBuffer());
      const source = await decodeToSource(new Blob([encodeWav(buffer) as BlobPart], { type: 'audio/wav' }), `${name} (voice)`);
      useStore.getState().addAudioClip({
        id: crypto.randomUUID(),
        name: source.name,
        lane: 'voice',
        sourceId: source.id,
        startTime: el.startTime ?? startedAt,
        offset: 0,
        duration: Math.min(source.duration, v.duration),
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
        muted: false,
      });
    } catch {
      setState({ error: 'The clip was added, but its sound could not be read. Use "Add its sound to the timeline" on the clip.' });
    }
  } catch (e) {
    setState({ error: e instanceof Error ? e.message : 'Could not use the recording.' });
  } finally {
    setState({ saving: false });
  }
}

/**
 * Put a video clip's sound on the timeline, starting with the clip (the board
 * itself is silent). Just the sound is kept, not a second copy of the video.
 */
export async function addClipSound(el: DrawElement, lane: 'voice' | 'sfx'): Promise<void> {
  const v = el.video;
  if (!v) throw new Error(i18n.t('err.notVideo'));
  const file = await (await fetch(v.src)).blob();
  let buffer: AudioBuffer;
  try {
    buffer = await audioContext().decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(i18n.t('err.noSound'));
  }
  const name = `${el.label} (${lane === 'voice' ? 'voice' : 'sound'})`;
  const source = await decodeToSource(new Blob([encodeWav(buffer) as BlobPart], { type: 'audio/wav' }), name);
  const start = Math.min(v.start ?? 0, source.duration);
  const length = Math.max(0.1, v.duration - (v.start ?? 0));
  useStore.getState().addAudioClip({
    id: crypto.randomUUID(),
    name,
    lane,
    sourceId: source.id,
    startTime: el.startTime,
    offset: start,
    duration: Math.max(0.05, Math.min(source.duration - start, v.loop ? el.drawDuration + el.pauseAfter : length)),
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
  });
}
