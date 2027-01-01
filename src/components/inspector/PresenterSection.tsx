import { Maximize2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DrawElement, PresenterSettings, TimeSpan } from '../../types';
import { useStore } from '../../store/useStore';
import { addFullScreenSpan } from '../../lib/presenterLayout';
import { SectionHeader } from '../ui/Field';
import { NumberInput } from '../ui/NumberInput';
import { Button } from '../ui/Button';

/**
 * A presenter over time (anything pinned to the screen): when it fills the
 * screen, and whether it moves aside for what is being drawn under it.
 */
export function PresenterSection({ element: el }: { element: DrawElement }) {
  const { t } = useTranslation();
  const updateElement = useStore((s) => s.updateElement);
  const currentTime = useStore((s) => s.currentTime);
  const duration = useStore((s) => s.project.duration);
  const setTime = useStore((s) => s.setTime);
  const p = el.presenter ?? {};
  const spans = p.fullScreen ?? [];

  const save = (next: PresenterSettings) => {
    const tidy: PresenterSettings = {};
    if (next.fullScreen?.length) tidy.fullScreen = next.fullScreen;
    if (next.dodge) tidy.dodge = true;
    updateElement(el.id, { presenter: tidy.fullScreen || tidy.dodge ? tidy : undefined });
  };
  const setSpan = (i: number, s: TimeSpan) => save({ ...p, fullScreen: spans.map((o, j) => (j === i ? s : o)) });
  const round = (v: number) => Math.round(v * 10) / 10;

  return (
    <>
      <SectionHeader>{t('presenterMoves.title')}</SectionHeader>
      <label className="mb-2 flex items-start gap-2 text-[12.5px]">
        <input type="checkbox" className="mt-0.5" checked={!!p.dodge} onChange={(e) => save({ ...p, dodge: e.target.checked })} />
        <span>{t('presenterMoves.dodge')}<span className="block text-[11px] text-t3">{t('presenterMoves.dodgeSub')}</span></span>
      </label>

      <span className="mb-1 block text-[12px] text-t2">{t('presenterMoves.fullScreen')}</span>
      <p className="mb-2 text-[11px] leading-relaxed text-t3">{t('presenterMoves.fullScreenNote')}</p>
      {spans.length === 0 && <p className="mb-2 text-[11px] text-t3">{t('presenterMoves.none')}</p>}
      <div className="mb-2 flex flex-col gap-1.5" data-testid="full-screen-spans">
        {spans.map((s, i) => (
          <div key={i} className="flex items-center gap-1.5 text-[12px]">
            <button type="button" className="w-9 shrink-0 text-left text-t2 hover:text-t1" title={t('presenterMoves.goTo')} onClick={() => setTime(s.start)}>
              {t('presenterMoves.from')}
            </button>
            <NumberInput className="w-16" value={s.start} min={0} max={Math.max(0, s.end - 0.1)} step={0.1} precision={1} onChange={(v) => setSpan(i, { ...s, start: round(v) })} />
            <span className="text-t2">{t('presenterMoves.to')}</span>
            <NumberInput className="w-16" value={s.end} min={s.start + 0.1} max={Math.max(duration, s.start + 0.1)} step={0.1} precision={1} onChange={(v) => setSpan(i, { ...s, end: round(v) })} />
            <span className="text-t3">s</span>
            <button
              type="button"
              className="ml-auto flex h-7 w-7 items-center justify-center rounded-md text-t3 hover:bg-hov hover:text-t1"
              title={t('presenterMoves.remove')}
              aria-label={t('presenterMoves.remove')}
              onClick={() => save({ ...p, fullScreen: spans.filter((_, j) => j !== i) })}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <Button variant="secondary" className="mb-3 w-full justify-center" onClick={() => save({ ...p, fullScreen: addFullScreenSpan(spans, currentTime, duration) })}>
        <Maximize2 size={13} /> {t('presenterMoves.addHere', { time: currentTime.toFixed(1) })}
      </Button>
    </>
  );
}
