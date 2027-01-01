import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import {
  exportVideo, hasNativeEncoder, isCancelled, isCrossOriginIsolated, EXPORT_FORMATS,
  type ExportFormat, type ExportPhase, type ExportResult,
} from '../../lib/exportVideo';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { NumberInput } from '../ui/NumberInput';
import { sequenceOrder } from '../../store/useStore';
import { slotEnd } from '../../lib/timing';
import { usePlugins } from '../../lib/plugins';
import { cuesInRange, saveSrt, subtitleCues, subtitleSettings } from '../../lib/subtitles';
import { gpuAllowed, setGpuAllowed } from '../../lib/mediaEncoder';
import { lastExportLog } from '../../lib/exportLog';
import { useTranslation } from 'react-i18next';

type DialogState =
  | { step: 'options' }
  | { step: 'working'; phase: ExportPhase }
  | { step: 'done'; result: ExportResult }
  | { step: 'error'; message: string };

type Size = '720' | '1080' | '1440' | '2160' | 'custom';
const SIZES: { value: Size; label: string }[] = [
  { value: '720', label: '720p' },
  { value: '1080', label: '1080p' },
  { value: '1440', label: '1440p' },
  { value: '2160', label: '4K' },
];

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [size, setSize] = useState<Size>('1080');
  const [customHeight, setCustomHeight] = useState(1080);
  const [state, setState] = useState<DialogState>({ step: 'options' });
  const [rangeId, setRangeId] = useState<string>('all');
  const [gpu, setGpu] = useState(gpuAllowed);
  const { t } = useTranslation();
  const exportProgress = useStore((s) => s.exportProgress);
  const project = useStore((s) => s.project);
  const elements = useStore((s) => s.elements);
  const clips = useStore((s) => s.audioClips);
  const updateProject = useStore((s) => s.updateProject);
  const subtitles = subtitleSettings(project);
  const cues = subtitleCues(project, clips);
  // one export range per scene (the whole project by default)
  const scenes = (project.scenes ?? []).map((sc) => {
    const members = sequenceOrder(elements).filter((e) => e.sceneId === sc.id && !e.hidden);
    if (!members.length) return null;
    const start = Math.max(0, members[0].startTime - members[0].transitionIn);
    return { id: sc.id, name: sc.name, start, end: Math.max(...members.map(slotEnd)) + 0.5 };
  }).filter((x): x is { id: string; name: string; start: number; end: number } => !!x);
  const range = scenes.find((sc) => sc.id === rangeId);
  const abortRef = useRef<AbortController | null>(null);
  const { exporters } = usePlugins();

  const native = hasNativeEncoder();
  const fallbackBlocked = !native && !isCrossOriginIsolated();
  const working = state.step === 'working';
  const height = size === 'custom' ? Math.max(2, Math.round(customHeight / 2) * 2) : parseInt(size, 10);
  const width = Math.round((project.width * height) / project.height / 2) * 2;

  // free the result blob when the dialog goes away
  useEffect(() => {
    return () => {
      if (state.step === 'done') URL.revokeObjectURL(state.result.url);
    };
  }, [state]);

  const run = async () => {
    const s = useStore.getState();
    s.pause();
    s.setExporting(true);
    setState({ step: 'working', phase: 'loading' });
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      const result = await exportVideo({
        format,
        height,
        project: s.project,
        elements: s.elements,
        audioClips: s.audioClips,
        time: s.currentTime,
        range: range ? { start: range.start, end: Math.min(range.end, s.project.duration) } : undefined,
        signal: abort.signal,
        onPhase: (phase) => {
          setState({ step: 'working', phase });
          useStore.getState().setExportProgress(0);
        },
        onProgress: (p) => useStore.getState().setExportProgress(p),
      });
      setState({ step: 'done', result });
    } catch (e) {
      if (isCancelled(e)) setState({ step: 'options' });
      else setState({ step: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      abortRef.current = null;
      useStore.getState().setExporting(false);
    }
  };

  const cancel = () => abortRef.current?.abort();

  const isVideo = format === 'mp4' || format === 'webm';
  const phaseLabel = state.step === 'working'
    ? `${t(`export.phase.${state.phase}`)}${state.phase === 'capturing' ? ` ${Math.round(exportProgress * 100)}%` : ''}`
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101623]/45">
      <div className="w-[440px] rounded-2xl border border-line bg-panel shadow-[0_20px_60px_rgba(15,25,45,0.3)]">
        <div className="flex h-12 items-center justify-between border-b border-line pr-2.5 pl-4">
          <span className="text-[15px] font-semibold">{t('export.title')}</span>
          <IconButton label={t('common.close')} onClick={onClose} disabled={working}>
            <X size={15} />
          </IconButton>
        </div>

        <div className="flex flex-col gap-3.5 p-4">
          {fallbackBlocked && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[12px] leading-relaxed text-red-600">
              <span className="font-semibold">{t('export.unavailable')}</span> {t('export.unavailableNote')}
            </div>
          )}

          {(state.step === 'options' || state.step === 'error') && (
            <>
              <Field label={t('export.format')}>
                <Segmented<ExportFormat>
                  value={format}
                  onChange={setFormat}
                  options={EXPORT_FORMATS.map((f) => ({ value: f.value, label: f.value === 'png' ? t('export.formats.png') : f.value === 'png-sequence' ? t('export.formats.pngSequence') : f.label }))}
                />
              </Field>
              <Field label={t('export.size')}>
                <Segmented<Size> value={size} onChange={setSize} options={[...SIZES, { value: 'custom', label: t('export.custom') }]} />
              </Field>
              {scenes.length > 0 && format !== 'png' && (
                <Field label={t('export.render')}>
                  <select className="df-input" value={rangeId} onChange={(e) => setRangeId(e.target.value)}>
                    <option value="all">{t('export.whole')}</option>
                    {scenes.map((sc) => (
                      <option key={sc.id} value={sc.id}>{t('export.sceneOnly', { name: sc.name, start: sc.start.toFixed(1), end: sc.end.toFixed(1) })}</option>
                    ))}
                  </select>
                </Field>
              )}
              {cues.length > 0 && (
                <Field label={t('export.subtitles')}>
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-[12.5px]">
                      <input type="checkbox" checked={subtitles.show} onChange={(e) => updateProject({ subtitles: { ...subtitles, show: e.target.checked } })} />
                      {t('export.showSubtitles')}
                    </label>
                    <Button variant="secondary" onClick={() => saveSrt(range ? `${project.name} ${range.name}` : project.name, range ? cuesInRange(cues, range.start, range.end) : cues)}>
                      {t('export.saveSrt')}
                    </Button>
                  </div>
                </Field>
              )}
              <div className="flex items-center gap-3 text-[12px] text-t3">
                {size === 'custom' ? (
                  <NumberInput
                    label={t('export.height')}
                    value={customHeight}
                    onChange={(v) => setCustomHeight(Math.max(64, Math.min(4320, Math.round(v))))}
                    step={2}
                  />
                ) : null}
                <span>
                  {width} × {height} px · {project.fps} fps
                  {format === 'gif' ? t('export.gifFps', { fps: Math.round(project.fps / Math.max(1, Math.round(project.fps / 15))) }) : ''}
                </span>
              </div>
              {isVideo && native && (
                <label className="flex items-center gap-2 text-[12.5px]" title={t('export.gpuHint')}>
                  <input type="checkbox" checked={gpu} onChange={(e) => { setGpu(e.target.checked); setGpuAllowed(e.target.checked); }} />
                  {t('export.gpu')}
                </label>
              )}
              {state.step === 'error' && (
                <>
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[12px] whitespace-pre-wrap text-red-600">
                    {state.message}
                  </div>
                  <ExportDetails />
                </>
              )}
              <p className="text-[11.5px] leading-relaxed text-t3">
                {t(format === 'png' ? 'export.note.png'
                  : format === 'png-sequence' ? 'export.note.pngSequence'
                    : format === 'gif' ? 'export.note.gif'
                      : native ? 'export.note.native' : 'export.note.software')}
              </p>
              <Button
                variant="primary"
                className="justify-center"
                onClick={() => void run()}
                disabled={isVideo && fallbackBlocked}
              >
                {state.step === 'error' ? t('export.retry') : t('export.start')}
              </Button>
            </>
          )}

          {state.step === 'working' && (
            <div className="flex flex-col gap-2.5 py-2">
              <div className="text-[13px] font-medium text-t1">{phaseLabel}</div>
              <div className="h-2 overflow-hidden rounded-full bg-panel2">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-150"
                  style={{
                    width: state.phase === 'capturing' ? `${exportProgress * 100}%`
                      : state.phase === 'loading' ? '3%' : '100%',
                  }}
                />
              </div>
              <div className="flex items-center justify-between">
                <p className="text-[11.5px] text-t3">{t('export.keepOpen')}</p>
                <Button onClick={cancel}>{t('common.cancel')}</Button>
              </div>
            </div>
          )}

          {state.step === 'done' && (
            <div className="flex flex-col gap-3 py-1">
              <div className="text-[13px] text-t2">
                {t('export.done', { size: (state.result.sizeBytes / (1024 * 1024)).toFixed(1), seconds: (state.result.elapsedMs / 1000).toFixed(state.result.elapsedMs < 10000 ? 1 : 0) })}
                {state.result.engine === 'ffmpeg' ? t('export.software')
                  : state.result.engine.startsWith('webcodecs') ? t(state.result.gpu ? 'export.onGpu' : 'export.onCpu') : ''}
              </div>
              <a
                href={state.result.url}
                download={state.result.filename}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-medium text-white shadow-[0_2px_8px_rgba(13,157,151,0.35)] hover:brightness-105"
              >
                <Download size={15} />
                {t('export.download', { file: state.result.filename })}
              </a>
              <ExportDetails />
              {exporters.map((x) => (
                <Button key={x.id} variant="secondary" className="justify-center" onClick={() => {
                  const r = state.result;
                  void fetch(r.url).then((res) => res.blob()).then((blob) => x.run(r, blob));
                }}>
                  {x.label}
                </Button>
              ))}
              <Button className="justify-center" onClick={() => setState({ step: 'options' })}>
                {t('export.another')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The last export's details (hardware, encoder, timings, warnings) to read or
 * copy into a bug report. Nothing personal: no project or file names.
 */
function ExportDetails() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { t } = useTranslation();
  const text = lastExportLog()?.text();
  if (!text) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 text-[12px] text-t3">
        <button type="button" className="hover:text-t1 hover:underline" onClick={() => setOpen(!open)}>
          {open ? t('export.hideDetails') : t('export.showDetails')}
        </button>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? t('export.copied') : t('export.copyDetails')}
        </Button>
      </div>
      {open && (
        <pre className="max-h-52 overflow-auto rounded-lg border border-line bg-panel2 p-2 text-[10.5px] leading-snug whitespace-pre-wrap text-t2">
          {text}
        </pre>
      )}
    </div>
  );
}
