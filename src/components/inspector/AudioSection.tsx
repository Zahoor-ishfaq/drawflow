import { useEffect, useState } from 'react';
import { Captions, Copy, Headphones, Scissors, Sparkles, Trash2, Volume2, VolumeX, Wand2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useAudioSource } from '../../store/audioSources';
import { setClipVolume } from '../../lib/audioEngine';
import { cleanVoice, clipCaptions, normalizeGain } from '../../lib/audioTools';
import { transcribe } from '../../lib/ai/speech';
import { guessLanguage, hasOfflineWords, transcribeOffline, WORD_LANGUAGES } from '../../lib/ai/offlineWords';
import { useBuiltInVoice } from '../../store/builtInVoiceStore';
import { useTranslation } from 'react-i18next';
import { timeWordsFromSpeech } from '../../lib/subtitles';
import { useAiSettings } from '../../lib/ai/settings';
import { reportAiError } from '../../store/problemStore';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { NumberInput } from '../ui/NumberInput';
import { Button } from '../ui/Button';
import type { AudioClip, AudioSource } from '../../types';

/** The words spoken in a voice clip: subtitles are timed from them. */
function ClipWords({ clip, source }: { clip: AudioClip; source: AudioSource | undefined }) {
  const { t: tr } = useTranslation();
  const ai = useAiSettings();
  const [text, setText] = useState(clip.transcript ?? '');
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setText(clip.transcript ?? ''), [clip.id, clip.transcript]);
  const provider = ai.keys.groq ? 'groq' : ai.keys.openai ? 'openai' : null;
  // without a key, the desktop app hears the words itself
  const offline = !provider && hasOfflineWords();
  const [language, setLanguage] = useState(() => guessLanguage(clip.transcript));
  const download = useBuiltInVoice((s) => s.wordsProgress);

  const save = (words: string) => {
    if (source && words.trim() !== (clip.transcript ?? '')) useStore.getState().updateAudioClip(clip.id, clipCaptions(source.buffer, words));
  };

  const listen = async () => {
    if (!source || (!provider && !offline) || listening) return;
    setListening(true);
    setNote(null);
    try {
      const t = provider
        ? await transcribe(provider, ai.keys[provider], source.blob, source.blob.type.includes('webm') ? 'audio.webm' : 'audio.wav')
        : await transcribeOffline(source.buffer, language);
      if (offline) void useBuiltInVoice.getState().refresh();
      setText(t.text);
      const words = t.text.trim();
      if (words) {
        // the service says when each word is spoken: word-by-word captions use that
        const made = clipCaptions(source.buffer, words);
        useStore.getState().updateAudioClip(clip.id, { ...made, cues: made.cues && t.words.length ? timeWordsFromSpeech(made.cues, t.words) : made.cues });
      }
    } catch (e) {
      setNote(provider ? reportAiError(e, provider, 'transcribe').title : e instanceof Error ? e.message : String(e));
    } finally {
      setListening(false);
    }
  };

  return (
    <Field label={tr('audio.clip.words')}>
      <textarea
        className="df-input min-h-[72px] resize-y py-1.5 leading-snug"
        value={text}
        placeholder={tr('audio.clip.wordsPlaceholder')}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => save(text)}
      />
      {offline && (
        <label className="mt-1.5 flex items-center gap-2 text-[11.5px] text-t2">
          {tr('words.language')}
          <select className="df-input h-7 flex-1 py-0" value={language} onChange={(e) => setLanguage(e.target.value)} aria-label={tr('words.language')}>
            {WORD_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select>
        </label>
      )}
      {(provider || offline) && (
        <Button variant="secondary" className="mt-1.5 w-full justify-center" disabled={!source || listening} onClick={() => void listen()}
          title={provider ? tr('audio.clip.sendHint') : tr('words.offlineHint')}>
          <Captions size={13} /> {listening ? (download !== null ? tr('words.downloading', { percent: download }) : tr('audio.clip.listening')) : tr('audio.clip.writeWords')}
        </Button>
      )}
      {note && <p className="mt-1 text-[11px] text-red-500">{note}</p>}
    </Field>
  );
}

export function AudioSection({ clip }: { clip: AudioClip }) {
  const currentTime = useStore((s) => s.currentTime);
  const source = useAudioSource(clip.sourceId);
  const scenes = useStore((s) => s.project.scenes ?? []);
  const { updateAudioClip, removeAudioClip, duplicateAudioClip, splitAudioClip, select } = useStore.getState();
  const [busy, setBusy] = useState<string | null>(null);
  const { t } = useTranslation();
  const patch = (p: Partial<AudioClip>) => updateAudioClip(clip.id, p);
  const canSplit = currentTime > clip.startTime + 0.05 && currentTime < clip.startTime + clip.duration - 0.05;
  const end = clip.startTime + clip.duration;

  const normalize = () => {
    if (!source) return;
    const v = normalizeGain(source.buffer, clip.offset, clip.offset + clip.duration);
    patch({ volume: v });
    setClipVolume(clip.id, v);
  };

  const clean = async () => {
    if (!source || busy) return;
    setBusy('clean');
    try {
      const cleaned = await cleanVoice(source);
      const suffix = t('audio.clip.cleanSuffix');
      patch({ sourceId: cleaned.id, name: clip.name.endsWith(suffix) ? clip.name : clip.name + suffix });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <SectionHeader>{t(`audio.clip.lanes.${clip.lane}`)}</SectionHeader>
      <Field label={t('audio.clip.name')}>
        <input type="text" className="df-input" value={clip.name} onChange={(e) => patch({ name: e.target.value })} />
      </Field>
      <p className="tabular text-[11px] text-t3">
        {t('audio.clip.span', { from: clip.startTime.toFixed(1), to: end.toFixed(1), length: clip.duration.toFixed(1) })}
        {source ? t('audio.clip.ofFile', { file: source.duration.toFixed(1), offset: clip.offset.toFixed(1) }) : ''}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" className="justify-center" disabled={!canSplit}
          title={t('audio.clip.splitHint')}
          onClick={() => splitAudioClip(clip.id, currentTime)}>
          <Scissors size={13} /> {t('audio.clip.split')}
        </Button>
        <Button variant="secondary" className="justify-center" onClick={() => patch({ muted: !clip.muted })}>
          {clip.muted ? <VolumeX size={13} /> : <Volume2 size={13} />} {clip.muted ? t('audio.clip.unmute') : t('audio.clip.mute')}
        </Button>
        <Button variant="secondary" className={'justify-center ' + (clip.solo ? '!bg-accent-weak !text-accent' : '')} onClick={() => patch({ solo: !clip.solo })} title={t('audio.clip.soloHint')}>
          <Headphones size={13} /> {clip.solo ? t('audio.clip.soloOn') : t('audio.clip.solo')}
        </Button>
        <Button variant="secondary" className="justify-center" onClick={normalize} disabled={!source} title={t('audio.clip.normaliseHint')}>
          <Wand2 size={13} /> {t('audio.clip.normalise')}
        </Button>
      </div>
      {!canSplit && (
        <p className="text-[10.5px] text-t3">{t('audio.clip.moveInside')}</p>
      )}
      {clip.lane === 'voice' && (
        <Button variant="secondary" className="justify-center" onClick={() => void clean()} disabled={!source || !!busy}
          title={t('audio.clip.cleanHint')}>
          <Sparkles size={13} /> {busy === 'clean' ? t('audio.clip.cleaning') : t('audio.clip.clean')}
        </Button>
      )}
      {clip.lane === 'voice' && <ClipWords clip={clip} source={source} />}

      <Field label={t('audio.clip.volume')}>
        <Slider
          value={clip.volume}
          onChange={(v) => { patch({ volume: v }); setClipVolume(clip.id, v); }}
          min={0} max={1.5} step={0.01} precision={2}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('audio.clip.fadeIn')}>
          <NumberInput value={clip.fadeIn} onChange={(v) => patch({ fadeIn: Math.max(0, Math.min(v, clip.duration / 2)) })} min={0} step={0.1} precision={1} />
        </Field>
        <Field label={t('audio.clip.fadeOut')}>
          <NumberInput value={clip.fadeOut} onChange={(v) => patch({ fadeOut: Math.max(0, Math.min(v, clip.duration / 2)) })} min={0} step={0.1} precision={1} />
        </Field>
      </div>
      <Field label={t('audio.clip.startsAt')}>
        <NumberInput value={clip.startTime} onChange={(v) => patch({ startTime: Math.max(0, v) })} min={0} step={0.1} precision={1} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('audio.clip.skip')}>
          <NumberInput
            value={clip.offset}
            onChange={(v) => {
              const max = source ? Math.max(0, source.duration - 0.2) : v;
              const offset = Math.max(0, Math.min(v, max));
              const duration = source ? Math.min(clip.duration, source.duration - offset) : clip.duration;
              patch({ offset, duration });
            }}
            min={0} step={0.1} precision={1}
          />
        </Field>
        <Field label={t('audio.clip.length')}>
          <NumberInput
            value={clip.duration}
            onChange={(v) => patch({ duration: Math.max(0.2, source ? Math.min(v, source.duration - clip.offset) : v) })}
            min={0.2} step={0.1} precision={1}
          />
        </Field>
      </div>
      {scenes.length > 0 && (
        <Field label={t('audio.clip.scene')}>
          <select className="df-input" value={clip.sceneId ?? ''} onChange={(e) => patch({ sceneId: e.target.value || undefined })}>
            <option value="">{t('audio.clip.noScene')}</option>
            {scenes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </select>
        </Field>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" className="justify-center" onClick={() => duplicateAudioClip(clip.id)}>
          <Copy size={13} /> {t('audio.clip.duplicate')}
        </Button>
        <Button variant="secondary" className="justify-center text-red-500" onClick={() => { removeAudioClip(clip.id); select(null); }}>
          <Trash2 size={13} /> {t('audio.clip.delete')}
        </Button>
      </div>
    </div>
  );
}
