import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Circle, Square, Video, X } from 'lucide-react';
import { closePresenterRecorder, openCamera, startPresenter, stopPresenter, usePresenter } from '../../lib/presenter';
import { useStore } from '../../store/useStore';

/**
 * A small recorder window over the bottom-left of the board: the camera
 * preview in the circle it will have, and a record button. It floats rather
 * than covering the board, so you can watch the scribe while you talk.
 */
export function PresenterHost() {
  const p = usePresenter();
  return p.open ? <PresenterRecorder /> : null;
}

function PresenterRecorder() {
  const { t } = useTranslation();
  const p = usePresenter();
  const currentTime = useStore((s) => s.currentTime);
  const video = useRef<HTMLVideoElement>(null);
  const [playAlong, setPlayAlong] = useState(true);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (video.current) video.current.srcObject = p.stream;
  }, [p.stream]);
  useEffect(() => {
    if (!p.recording) { setSeconds(0); return; }
    const from = performance.now();
    const id = setInterval(() => setSeconds((performance.now() - from) / 1000), 200);
    return () => clearInterval(id);
  }, [p.recording]);

  const clock = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  return (
    <div className="fixed bottom-24 left-24 z-50 w-[270px] rounded-2xl border border-line bg-panel p-3 shadow-[0_12px_40px_rgba(25,35,55,0.25)]" role="dialog" aria-label={t('presenter.title')}>
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold"><Video size={14} /> {t('presenter.title')}</span>
        <button type="button" className="rounded p-1 text-t3 hover:bg-hov" aria-label={t('common.close')} onClick={closePresenterRecorder}><X size={14} /></button>
      </div>
      <div className="relative mx-auto mb-2 aspect-square w-[180px] overflow-hidden rounded-full border-4 border-[#222] bg-black shadow-md">
        {/* mirrored, as a mirror would show you; the recording itself is not */}
        <video ref={video} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" />
        {!p.stream && !p.error && <span className="absolute inset-0 flex items-center justify-center text-[11px] text-white/70">{t('presenter.starting')}</span>}
        {p.recording && <span className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white"><Circle size={7} fill="currentColor" /> {clock}</span>}
      </div>
      {p.error && <p className="mb-2 text-[11.5px] leading-snug text-red-500">{p.error}</p>}
      {!p.stream && p.error && (
        <button type="button" className="mb-2 w-full rounded-full border border-line py-1.5 text-[12px] hover:bg-hov" onClick={() => void openCamera()}>{t('common.tryAgain')}</button>
      )}
      <label className="mb-2 flex items-start gap-2 text-[12px] text-t2">
        <input type="checkbox" className="mt-0.5" checked={playAlong} disabled={p.recording} onChange={(e) => setPlayAlong(e.target.checked)} />
        <span>{t('presenter.playAlong')}<span className="block text-[10.5px] text-t3">{t('presenter.playAlongSub', { time: currentTime.toFixed(1) })}</span></span>
      </label>
      {p.recording ? (
        <button type="button" className="flex w-full items-center justify-center gap-1.5 rounded-full bg-red-600 py-2 text-[12.5px] font-medium text-white hover:bg-red-700" onClick={stopPresenter}>
          <Square size={12} fill="currentColor" /> {t('common.stop')}
        </button>
      ) : (
        <button type="button" disabled={!p.stream || p.saving} className="flex w-full items-center justify-center gap-1.5 rounded-full bg-accent py-2 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-40" onClick={() => startPresenter(playAlong)}>
          <Circle size={12} fill="currentColor" /> {p.saving ? t('presenter.adding') : t('common.record')}
        </button>
      )}
      <p className="mt-2 text-[10.5px] leading-snug text-t3">{t('presenter.note')}</p>
    </div>
  );
}
