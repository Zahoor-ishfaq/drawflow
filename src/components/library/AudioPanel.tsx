import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AudioLines, Mic, Music, Play, Plus, RefreshCw, Smile, Sparkles, Video, Volume2 } from 'lucide-react';
import { addAvatarElement } from '../../lib/addElements';
import { guessLanguage, hasOfflineWords, heardCaptions, transcribeOffline, wordsModelReady } from '../../lib/ai/offlineWords';
import { useStore } from '../../store/useStore';
import { audioContext, decodeToSource, getSource } from '../../store/audioSources';
import { importAudioFile, clipSelectionId } from '../timeline/AudioLane';
import { startRecording, useRecorder } from '../../lib/recorder';
import { openPresenterRecorder } from '../../lib/presenter';
import { SFX, clipCaptions, previewSfx, sfxSource } from '../../lib/audioTools';
import { fitToPhrases, narrationPhrases } from '../../lib/narration';
import { hasBuiltInVoice, isLocalNotSetUp, SPEECH_LABELS, speechKey, speechProviders, synthesizeSpeech, transcribe, voicesFor, type SpeechProvider } from '../../lib/ai/speech';
import { getAiSettings, updateAiSettings, useAiSettings } from '../../lib/ai/settings';
import { reportAiError } from '../../store/problemStore';
import { useLocalVoice } from '../../store/localVoiceStore';
import { useBuiltInVoice } from '../../store/builtInVoiceStore';
import { LOCAL_APPS } from '../dialogs/LocalVoiceGuide';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { SectionHeader } from '../ui/Field';
import type { AudioClip } from '../../types';

function addClip(sourceId: string, name: string, lane: AudioClip['lane'], duration: number, at: number, extra?: Partial<AudioClip>): void {
  useStore.getState().addAudioClip({
    id: crypto.randomUUID(), name, lane, sourceId, startTime: Math.max(0, at), offset: 0, duration,
    volume: 1, fadeIn: 0, fadeOut: 0, muted: false, ...extra,
  });
}

/** Only the first time the voice-app option finds nothing is the setup popup opened by itself. */
let guideShownOnce = false;

/**
 * AI voice: type the narration, then speak it Online (a provider with a key)
 * or Offline — with the built-in voice (desktop app) or a voice app on this
 * computer — and drop it on the voice lane.
 */
function AiVoice({ at }: { at: number }) {
  const { t } = useTranslation();
  const ai = useAiSettings();
  const builtIn = hasBuiltInVoice();
  const cloud: SpeechProvider[] = speechProviders(ai).filter((p) => p !== 'local' && p !== 'kokoro');
  const local = useLocalVoice();
  const model = useBuiltInVoice();
  const [mode, setMode] = useState<'online' | 'offline'>(() => (cloud.length === 0 && (builtIn || ai.localVoice.enabled) ? 'offline' : 'online'));
  // the web version has no built-in voice, only the voice-app option
  const engine = builtIn ? ai.offlineEngine : 'app';
  const setEngine = (e: 'builtin' | 'app') => { updateAiSettings({ offlineEngine: e }); setError(null); };
  // the chosen provider only counts while it has a key — otherwise the first provider that does
  // (keys can be added after this panel mounted, so this is derived, not frozen in state)
  const [chosenProvider, setProvider] = useState<SpeechProvider | null>(null);
  const provider: SpeechProvider = mode === 'offline'
    ? (engine === 'builtin' ? 'kokoro' : 'local')
    : chosenProvider && cloud.includes(chosenProvider) ? chosenProvider : (cloud[0] ?? 'openai');
  const voices = voicesFor(provider, ai);
  const [chosenVoice, setVoice] = useState<string | null>(null);
  const voice = chosenVoice && voices.some((v) => v.id === chosenVoice) ? chosenVoice : voices[0].id;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appName = LOCAL_APPS.find((a) => a.url === ai.localVoice.url)?.name ?? t('audio.ai.yourApp');

  useEffect(() => {
    if (mode !== 'offline') return;
    if (engine === 'builtin') { void useBuiltInVoice.getState().refresh(); return; }
    // the voice-app option looks for the app; the first time nothing answers, the popup explains what to install
    const st = useLocalVoice.getState();
    if (st.status === 'connected' || st.status === 'checking') return;
    void st.check().then((ok) => {
      if (!ok && !guideShownOnce) { guideShownOnce = true; useLocalVoice.getState().openGuide(); }
    });
  }, [mode, engine]);

  const speak = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      // a voice app must be running first — if it isn't, explain how to get it instead of failing
      if (provider === 'local' && useLocalVoice.getState().status !== 'connected' && !(await useLocalVoice.getState().check())) {
        useLocalVoice.getState().openGuide();
        return;
      }
      const blob = await synthesizeSpeech(provider, speechKey(provider, getAiSettings()), text.trim(), voice);
      const src = await decodeToSource(blob, t('audio.ai.clipName', { text: text.trim().slice(0, 28) }));
      addClip(src.id, src.name, 'voice', src.duration, at, clipCaptions(src.buffer, text));
      // the words are known: when the listening model is here, time each one to when it is said
      if (await wordsModelReady()) {
        void heardCaptions(src.buffer, text).then((made) => {
          const clip = useStore.getState().audioClips.find((c) => c.sourceId === src.id);
          if (clip && made.cues && clip.transcript === made.transcript) useStore.getState().updateAudioClip(clip.id, { cues: made.cues });
        }).catch(() => undefined);
      }
    } catch (e) {
      if (provider === 'local' && isLocalNotSetUp(e)) {
        // it was there and has gone (closed, crashed): back to the setup popup
        useLocalVoice.setState({ status: 'offline' });
        useLocalVoice.getState().openGuide();
      } else {
        setError(reportAiError(e, provider, 'voice').title);
      }
    } finally {
      setBusy(false);
      if (provider === 'kokoro') void useBuiltInVoice.getState().refresh();
    }
  };

  const busyLabel = provider === 'kokoro' && model.progress !== null
    ? t('audio.ai.downloading', { percent: model.progress })
    : provider === 'kokoro' && model.downloaded === false ? t('audio.ai.preparing') : t('audio.ai.generating');

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel2 p-2.5">
      <div className="flex flex-col gap-1.5">
        <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-t2">{t('audio.ai.title')}</div>
        {/* full width on its own line: "オフライン（無料）" does not fit in half of a narrow switch */}
        <Segmented<'online' | 'offline'>
          value={mode}
          onChange={(m) => { setMode(m); setError(null); }}
          options={[{ value: 'online', label: t('audio.ai.online') }, { value: 'offline', label: t('audio.ai.offlineFree') }]}
        />
      </div>
      <textarea className="df-input min-h-[60px] resize-y" placeholder={t('audio.ai.say')} value={text} onChange={(e) => setText(e.target.value)} />

      {mode === 'online' ? (
        cloud.length === 0 ? (
          <p className="text-[11.5px] leading-relaxed text-t3">
            <Trans i18nKey="audio.ai.needKey" components={{ b: <button type="button" className="text-accent hover:underline" onClick={() => setMode('offline')} /> }} />
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('audio.ai.service')}>
              <select className="df-input" value={provider} onChange={(e) => { const p = e.target.value as SpeechProvider; setProvider(p); setVoice(voicesFor(p, ai)[0].id); }}>
                {cloud.map((p) => <option key={p} value={p}>{SPEECH_LABELS[p]}</option>)}
              </select>
            </Field>
            <Field label={t('audio.ai.voice')}>
              <select className="df-input" value={voice} onChange={(e) => setVoice(e.target.value)}>
                {voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </Field>
          </div>
        )
      ) : (
        <>
          {builtIn ? (
            <Segmented<'builtin' | 'app'>
              value={engine}
              onChange={setEngine}
              options={[{ value: 'builtin', label: t('audio.ai.builtIn') }, { value: 'app', label: t('audio.ai.app') }]}
            />
          ) : (
            <p className="text-[11px] leading-relaxed text-t3">{t('audio.ai.webOnly')}</p>
          )}

          {engine === 'builtin' ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11.5px]">
              <div className="flex items-center gap-2">
                <span className={'h-2 w-2 shrink-0 rounded-full ' + (model.downloaded ? 'bg-accent' : model.progress !== null ? 'bg-amber-400' : 'bg-t3')} />
                <span className="min-w-0 flex-1 text-t2">
                  {model.progress !== null ? t('audio.ai.downloading', { percent: model.progress })
                    : model.downloaded ? t('audio.ai.ready')
                      : t('audio.ai.firstUse')}
                </span>
              </div>
              {model.progress !== null && (
                <div className="h-1 overflow-hidden rounded-full bg-panel2"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${model.progress}%` }} /></div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11.5px]">
              <span className={'h-2 w-2 shrink-0 rounded-full ' + (local.status === 'connected' ? 'bg-accent' : local.status === 'checking' ? 'bg-amber-400' : 'bg-t3')} />
              <span className="min-w-0 flex-1 truncate text-t2">
                {local.status === 'connected' ? t('audio.ai.connected', { name: appName })
                  : local.status === 'checking' ? t('audio.ai.looking')
                    : local.status === 'error' ? t('audio.ai.problem', { name: appName })
                      : t('audio.ai.noApp')}
              </span>
              {local.status === 'connected' ? (
                <button type="button" className="text-t3 hover:text-accent" title={t('audio.ai.reload')} onClick={() => void local.check()}>
                  <RefreshCw size={12} />
                </button>
              ) : (
                <button type="button" className="shrink-0 font-medium text-accent hover:underline" onClick={local.openGuide}>{t('audio.ai.setUp')}</button>
              )}
            </div>
          )}
          <Field label={t('audio.ai.voice')}>
            <select className="df-input" value={voice} onChange={(e) => setVoice(e.target.value)}>
              {voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </Field>
          {engine === 'builtin' ? (
            <p className="text-[11px] leading-relaxed text-t3">
              <Trans i18nKey="audio.ai.englishOnly" components={{ a: <button type="button" className="text-accent hover:underline" onClick={() => setEngine('app')} /> }} />
            </p>
          ) : (
            <button type="button" className="self-start text-[11px] text-t3 hover:text-accent hover:underline" onClick={local.openGuide}>
              {t('audio.ai.help')}
            </button>
          )}
        </>
      )}

      {error && <div className="text-[11.5px] text-red-500">{error}</div>}
      <Button variant="secondary" className="justify-center" disabled={busy || !text.trim() || (mode === 'online' && cloud.length === 0)} onClick={() => void speak()}>
        <Sparkles size={13} /> {busy ? busyLabel : t(mode === 'offline' ? 'audio.ai.generateOffline' : 'audio.ai.generate', { at: at.toFixed(1) })}
      </Button>
    </div>
  );
}

export function AudioPanel({ onAdded }: { onAdded?: () => void }) {
  const { t } = useTranslation();
  const clips = useStore((s) => s.audioClips);
  const elements = useStore((s) => s.elements);
  const currentTime = useStore((s) => s.currentTime);
  const rec = useRecorder();
  const ai = useAiSettings();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fitNote, setFitNote] = useState<string | null>(null);
  const voiceClips = clips.filter((c) => c.lane === 'voice' && !c.muted);

  const onFile = async (file: File | undefined, lane: AudioClip['lane']) => {
    if (!file) return;
    setError(null);
    try {
      await importAudioFile(file, lane, lane === 'music' ? 0 : currentTime);
      onAdded?.();
    } catch {
      setError(t('audio.cantDecode'));
    }
  };

  const addSfx = async (id: string) => {
    const src = await sfxSource(id);
    addClip(src.id, src.name, 'sfx', src.duration, currentTime);
  };

  /** Offline: phrase boundaries from silences in the voice lane. */
  const fitOffline = () => {
    const s = useStore.getState();
    const phrases = narrationPhrases(s.audioClips);
    const ordered = [...s.elements].sort((a, b) => a.zIndex - b.zIndex);
    if (phrases.length === 0) { setFitNote(t('audio.noSpeech')); return; }
    const patches = fitToPhrases(ordered, phrases);
    for (const [id, p] of patches) s.updateElement(id, p);
    setFitNote(t('audio.matched', { elements: patches.size, phrases: phrases.length }));
  };

  /** Sentence timestamps from a transcript: OpenAI / Groq Whisper, or Whisper on this computer without a key. */
  const fitTranscript = async () => {
    const provider = ai.keys.groq ? 'groq' : ai.keys.openai ? 'openai' : null;
    if (!provider && !hasOfflineWords()) { setFitNote(t('audio.needTranscriber')); return; }
    setBusy('transcribe');
    setFitNote(null);
    try {
      const s = useStore.getState();
      const phrases: { start: number; end: number }[] = [];
      for (const c of voiceClips) {
        const src = getSource(c.sourceId);
        if (!src) continue;
        const heard = provider
          ? await transcribe(provider, ai.keys[provider], src.blob, src.blob.type.includes('webm') ? 'audio.webm' : 'audio.wav')
          : await transcribeOffline(src.buffer, guessLanguage(c.transcript));
        for (const seg of heard.segments) {
          if (seg.end <= c.offset || seg.start >= c.offset + c.duration) continue;
          phrases.push({ start: c.startTime + Math.max(0, seg.start - c.offset), end: c.startTime + Math.min(c.duration, seg.end - c.offset) });
        }
      }
      phrases.sort((a, b) => a.start - b.start);
      const ordered = [...s.elements].sort((a, b) => a.zIndex - b.zIndex);
      const patches = fitToPhrases(ordered, phrases);
      for (const [id, p] of patches) s.updateElement(id, p);
      setFitNote(t('audio.transcribed', { sentences: phrases.length, elements: patches.size }));
    } catch (e) {
      setFitNote(provider ? reportAiError(e, provider, 'transcribe').title : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <SectionHeader>{t('audio.voiceover')}</SectionHeader>
      <Button
        variant="primary"
        className="justify-center"
        disabled={rec.active}
        onClick={() => { onAdded?.(); void startRecording(); }}
        title={t('audio.recordHint')}
      >
        <Mic size={14} />
        {t('audio.recordFrom', { at: currentTime.toFixed(1) })}
      </Button>
      {rec.error && <div className="text-[12px] text-red-500">{rec.error}</div>}
      <Button
        variant="secondary"
        className="justify-center"
        onClick={() => { onAdded?.(); openPresenterRecorder(); }}
        title={t('audio.cameraHint')}
      >
        <Video size={14} />
        {t('audio.camera')}
      </Button>
      <Button
        variant="secondary"
        className="justify-center"
        onClick={() => { onAdded?.(); addAvatarElement(); }}
        title={t('avatar.addHint')}
      >
        <Smile size={14} />
        {t('avatar.add')}
      </Button>
      <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line text-[12px] text-t3 hover:border-accent hover:text-accent">
        <Mic size={14} />
        {t('audio.upload', { at: currentTime.toFixed(1) })}
        <input type="file" accept="audio/*" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0], 'voice'); e.target.value = ''; }} />
      </label>
      <AiVoice at={currentTime} />
      {error && <div className="text-[12px] text-red-500">{error}</div>}

      <SectionHeader>{t('audio.music')}</SectionHeader>
      <label className="flex h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-[12.5px] text-t3 hover:border-accent hover:text-accent">
        <Music size={16} />
        {t('audio.addMusic')}
        <input type="file" accept="audio/*" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0], 'music'); e.target.value = ''; }} />
      </label>

      <SectionHeader>{t('audio.sfx')}</SectionHeader>
      <div className="grid grid-cols-2 gap-1">
        {SFX.map((fx) => (
          <div key={fx.id} className="flex items-center gap-1 rounded-lg border border-line bg-panel2 px-1.5 py-1">
            <button type="button" className="flex h-6 w-6 items-center justify-center rounded-full text-t2 hover:bg-white hover:text-accent" title={t('audio.preview')} onClick={() => void previewSfx(fx.id, audioContext())}>
              <Play size={11} />
            </button>
            <span className="min-w-0 flex-1 truncate text-[11.5px]">{t(`audio.sfxNames.${fx.id}` as 'audio.sfxNames.pop', { defaultValue: fx.name })}</span>
            <button type="button" className="flex h-6 w-6 items-center justify-center rounded-full text-t2 hover:bg-white hover:text-accent" title={t('audio.addAt', { at: currentTime.toFixed(1) })} onClick={() => void addSfx(fx.id)}>
              <Plus size={12} />
            </button>
          </div>
        ))}
      </div>
      <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-1.5 text-[11.5px] text-t3 hover:border-accent hover:text-accent">
        <Volume2 size={12} /> {t('audio.ownSfx', { at: currentTime.toFixed(1) })}
        <input type="file" accept="audio/*" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0], 'sfx'); e.target.value = ''; }} />
      </label>

      <SectionHeader>{t('audio.sync')}</SectionHeader>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" className="justify-center" disabled={voiceClips.length === 0 || elements.length === 0} onClick={fitOffline}
          title={t('audio.pausesHint')}>
          <AudioLines size={13} /> {t('audio.fitPauses')}
        </Button>
        <Button variant="secondary" className="justify-center" disabled={voiceClips.length === 0 || elements.length === 0 || !!busy} onClick={() => void fitTranscript()}
          title={ai.keys.groq || ai.keys.openai || !hasOfflineWords() ? t('audio.sentencesHint') : t('words.offlineHint')}>
          <Sparkles size={13} /> {busy ? t('audio.transcribing') : t('audio.fitSentences')}
        </Button>
      </div>
      {fitNote && <div className="text-[11.5px] text-t2">{fitNote}</div>}
      <p className="text-[11.5px] leading-relaxed text-t3">
        {t('audio.fitNote')}
      </p>

      {clips.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-t2">{t('audio.onTimeline')}</div>
          {clips.map((c) => (
            <button
              key={c.id}
              type="button"
              className="flex items-center gap-2 rounded-lg border border-line bg-panel2 px-2.5 py-1.5 text-left hover:border-accent"
              onClick={() => useStore.getState().select(clipSelectionId(c.id))}
            >
              {c.lane === 'voice' ? <Mic size={12} className="shrink-0 text-[#e05a6d]" /> : c.lane === 'sfx' ? <Volume2 size={12} className="shrink-0 text-[#e0722f]" /> : <Music size={12} className="shrink-0 text-accent" />}
              <span className="min-w-0 flex-1 truncate text-[12px]">{c.name}</span>
              <span className="tabular text-[10.5px] text-t3">{c.startTime.toFixed(1)}s · {c.duration.toFixed(1)}s</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
