import { useState } from 'react';
import { Music2, Timer, UserRound } from 'lucide-react';
import type { DrawElement } from '../../types';
import { useStore } from '../../store/useStore';
import { presenterPatch } from '../../lib/addElements';
import { addClipSound } from '../../lib/presenter';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { useTranslation } from 'react-i18next';

/** The part of the clip that plays, in seconds. */
function playingLength(el: DrawElement): number {
  const v = el.video!;
  return Math.max(0.1, v.duration - (v.start ?? 0));
}

/** Playback of a video clip on the board: where it starts, looping, its sound. */
export function VideoSection({ element: el }: { element: DrawElement }) {
  const updateElement = useStore((s) => s.updateElement);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { t } = useTranslation();
  const v = el.video!;
  const length = playingLength(el);
  const onScreen = el.drawDuration + el.pauseAfter;

  const patchVideo = (p: Partial<NonNullable<DrawElement['video']>>) => updateElement(el.id, { video: { ...v, ...p } });

  const fitTiming = () => {
    updateElement(el.id, { pauseAfter: Math.max(0.2, Math.round((length - el.drawDuration) * 100) / 100) });
    setNote(null);
  };

  const addSound = async (lane: 'sfx' | 'voice' = 'sfx') => {
    setBusy(true);
    setNote(null);
    try {
      await addClipSound(el, lane);
      setNote(t('panels.video.added', { lane: t(lane === 'voice' ? 'panels.video.voiceLane' : 'panels.video.sfxLane') }));
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('panels.video.noSound'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionHeader>{t('panels.video.title')}</SectionHeader>
      <p className="-mt-1 mb-2 text-[11px] leading-relaxed text-t3">
        {t('panels.video.note', { duration: v.duration.toFixed(1) })}
      </p>
      <Field label={t('panels.video.startFrom')}>
        <Slider value={v.start ?? 0} onChange={(s) => patchVideo({ start: Math.max(0, Math.min(s, v.duration - 0.1)) })} min={0} max={Math.max(0.1, v.duration - 0.1)} step={0.1} precision={1} />
      </Field>
      <label className="mt-1 mb-2 flex items-center gap-2 text-[12px] text-t2">
        <input type="checkbox" checked={!!v.loop} onChange={(e) => patchVideo({ loop: e.target.checked })} />
        {t('panels.video.loop')}
      </label>
      <div className="mb-3 flex flex-col gap-1.5">
        {!v.loop && Math.abs(onScreen - length) > 0.15 && (
          <button
            type="button"
            className="flex h-8 items-center justify-center gap-1.5 rounded-full border border-line text-[12px] text-t1 hover:bg-hov"
            title={t('panels.video.waitHint')}
            onClick={fitTiming}
          >
            <Timer size={13} /> {t('panels.video.wait', { duration: length.toFixed(1) })}
          </button>
        )}
        <button
          type="button"
          className="flex h-8 items-center justify-center gap-1.5 rounded-full border border-line text-[12px] text-t1 hover:bg-hov disabled:opacity-40"
          disabled={busy || v.hasAudio === false}
          title={t('panels.video.addSoundHint')}
          onClick={() => void addSound('sfx')}
        >
          <Music2 size={13} /> {busy ? t('panels.video.reading') : t('panels.video.addSound')}
        </button>
        {!el.frame && (
          <button
            type="button"
            className="flex h-8 items-center justify-center gap-1.5 rounded-full border border-line text-[12px] text-t1 hover:bg-hov disabled:opacity-40"
            disabled={busy}
            title={t('panels.video.presenterHint')}
            onClick={() => {
              updateElement(el.id, presenterPatch(el));
              if (v.hasAudio !== false) void addSound('voice');
            }}
          >
            <UserRound size={13} /> {t('panels.video.presenter')}
          </button>
        )}
        {note && <p className="text-[11px] leading-relaxed text-t3">{note}</p>}
      </div>
    </>
  );
}
