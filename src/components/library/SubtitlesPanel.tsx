import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, FileDown, FileUp, Star, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { importSubtitles } from '../../lib/automation';
import { cueAt, cueWordsPatch, DEFAULT_ACCENT, saveSrt, subtitleCues, subtitleSettings, wordsOf, type TimelineCue } from '../../lib/subtitles';
import { SUBTITLE_FONTS } from '../../lib/subtitleSprite';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { Segmented } from '../ui/Segmented';
import { ColorInput } from '../ui/ColorInput';
import { NumberInput } from '../ui/NumberInput';
import { Button } from '../ui/Button';
import type { CaptionStyle, SubtitlePosition, SubtitleSettings, SubtitleWord } from '../../types';

const POSITIONS: SubtitlePosition[] = ['top', 'middle', 'bottom'];
// names and hints come from the language files: subtitles.style.<id>, subtitles.styleHint.<id>
const STYLES: CaptionStyle[] = ['plain', 'highlight', 'pop', 'karaoke', 'typewriter'];

const GROUPS = [0, 1, 2, 3, 4, 5, 6, 8];
const secs = (t: number) => `${t.toFixed(2)} s`;

/** Words on screen, timed to the voice: how they look, word by word, and .srt files in and out. */
export function SubtitlesPanel() {
  const { t } = useTranslation();
  const project = useStore((s) => s.project);
  const clips = useStore((s) => s.audioClips);
  const currentTime = useStore((s) => s.currentTime);
  const updateProject = useStore((s) => s.updateProject);
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const settings = subtitleSettings(project);
  const cues = subtitleCues(project, clips);
  const imported = !!settings.cues?.length;
  const style = settings.style ?? 'plain';
  const patch = (p: Partial<SubtitleSettings>) => updateProject({ subtitles: { ...settings, ...p } });
  const fonts = [...new Set([...SUBTITLE_FONTS, ...(project.fonts ?? []).map((f) => f.name), settings.font])];

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      importSubtitles(await f.arrayBuffer());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <label className="flex items-center gap-2 text-[12.5px] font-medium">
        <input type="checkbox" checked={settings.show} onChange={(e) => patch({ show: e.target.checked })} />
        {t('subtitles.show')}
      </label>
      <p className="text-[11.5px] leading-relaxed text-t3">
        {cues.length > 0
          ? t(imported ? 'subtitles.linesFromFile' : 'subtitles.linesFromVoice', { count: cues.length })
          : t('subtitles.none')}
      </p>

      <SectionHeader>{t('subtitles.wordByWord')}</SectionHeader>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t('subtitles.styleGroup')}>
        {STYLES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={style === value}
            title={t(`subtitles.styleHint.${value}`)}
            className={`h-8 rounded-md border px-2 text-[12px] font-medium ${style === value ? 'border-accent bg-accent/10 text-t1' : 'border-line text-t2 hover:bg-hov'}`}
            onClick={() => patch({ style: value === 'plain' ? undefined : value })}
          >
            {t(`subtitles.style.${value}`)}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-[11px] leading-relaxed text-t3">{t(`subtitles.styleHint.${style}`)}</p>
      {style !== 'plain' && (
        <>
          <Field label={t('subtitles.accent')}>
            <ColorInput value={settings.accent ?? DEFAULT_ACCENT} onChange={(accent) => patch({ accent })} />
          </Field>
          <Field label={t('subtitles.group')}>
            <select className="df-input" value={settings.group ?? 0} onChange={(e) => patch({ group: Number(e.target.value) || undefined })}>
              {GROUPS.map((n) => <option key={n} value={n}>{n === 0 ? t('subtitles.wholeLine') : t('subtitles.words', { count: n })}</option>)}
            </select>
          </Field>
          {cues.length > 0 && <WordPills cues={cues} time={currentTime} />}
        </>
      )}

      <SectionHeader>{t('common.look')}</SectionHeader>
      <Field label={t('common.font')}>
        <select className="df-input" value={settings.font} onChange={(e) => patch({ font: e.target.value })}>
          {fonts.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </Field>
      <Field label={t('common.size')}>
        <Slider value={settings.size} onChange={(v) => patch({ size: v })} min={20} max={120} step={1} precision={0} />
      </Field>
      <div>
        <span className="mb-1 block text-[12px] text-t2">{t('common.position')}</span>
        <Segmented<SubtitlePosition> value={settings.position} onChange={(position) => patch({ position })} options={POSITIONS.map((value) => ({ value, label: t(`common.${value}`) }))} />
      </div>
      <Field label={t('common.textColour')}>
        <ColorInput value={settings.color} onChange={(color) => patch({ color })} />
      </Field>
      <label className="flex items-center gap-2 text-[12.5px]">
        <input type="checkbox" checked={settings.box} onChange={(e) => patch({ box: e.target.checked })} />
        {t('subtitles.band')}
      </label>
      <label className="flex items-start gap-2 text-[12.5px]" title={t('subtitles.safeAreaHint')}>
        <input type="checkbox" className="mt-0.5" checked={!!settings.safeArea} onChange={(e) => patch({ safeArea: e.target.checked || undefined })} />
        <span>{t('subtitles.safeArea')}<span className="block text-[11px] text-t3">{t('subtitles.safeAreaSub')}</span></span>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" className="justify-center" onClick={() => file.current?.click()}
          title={t('subtitles.importHint')}>
          <FileUp size={13} /> {t('subtitles.import')}
        </Button>
        <Button variant="secondary" className="justify-center" disabled={cues.length === 0} onClick={() => saveSrt(project.name, cues)}
          title={t('subtitles.saveHint')}>
          <FileDown size={13} /> {t('subtitles.save')}
        </Button>
      </div>
      {imported && (
        <Button variant="secondary" className="justify-center" onClick={() => patch({ cues: undefined })}
          title={t('subtitles.removeImportedHint')}>
          <Trash2 size={13} /> {t('subtitles.removeImported')}
        </Button>
      )}
      <input
        ref={file} type="file" accept=".srt,.vtt" className="hidden"
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
      />
      {error && <p className="text-[11.5px] text-red-500">{error}</p>}
    </div>
  );
}

/**
 * The line at the playhead as a row of word pills. Click a word to pick it:
 * make it a key word (it pops bigger in the highlight colour), give it its own
 * colour, or move when it is said.
 */
function WordPills({ cues, time }: { cues: TimelineCue[]; time: number }) {
  const { t } = useTranslation();
  const project = useStore((s) => s.project);
  const clips = useStore((s) => s.audioClips);
  const { setTime, updateProject, updateAudioClip } = useStore.getState();
  const [picked, setPicked] = useState<{ line: number; word: number } | null>(null);

  // the line being said, else the last one before the playhead, else the first
  const here = cueAt(cues, time);
  let line = here ? cues.indexOf(here as TimelineCue) : cues.findIndex((c) => c.start > time) - 1;
  if (line < 0) line = here ? 0 : time > (cues[cues.length - 1]?.end ?? 0) ? cues.length - 1 : 0;
  const cue = cues[line];
  const words = wordsOf(cue);
  const accent = subtitleSettings(project).accent ?? DEFAULT_ACCENT;
  const word = picked?.line === line ? words[picked.word] : undefined;

  const save = (next: SubtitleWord[]) => {
    if (!cue.ref) return;
    const p = cueWordsPatch(project, clips, cue.ref, next);
    if (p?.subtitles) updateProject({ subtitles: p.subtitles });
    if (p?.clip) updateAudioClip(p.clip.id, { cues: p.clip.cues });
  };
  const change = (i: number, w: Partial<SubtitleWord>) => save(words.map((x, j) => (j === i ? { ...x, ...w } : x)));
  const go = (to: number) => { setPicked(null); setTime(cues[to].start + 0.01); };

  return (
    <div className="rounded-lg border border-line bg-panel2 p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[12px] font-medium text-t1">{t('subtitles.keyWords')}</span>
        <span className="flex items-center gap-0.5 text-[11px] text-t3">
          <button type="button" className="rounded p-0.5 hover:bg-hov disabled:opacity-30" disabled={line <= 0} onClick={() => go(line - 1)} aria-label={t('subtitles.lineBefore')}><ChevronLeft size={14} /></button>
          {t('subtitles.lineOf', { line: line + 1, count: cues.length })}
          <button type="button" className="rounded p-0.5 hover:bg-hov disabled:opacity-30" disabled={line >= cues.length - 1} onClick={() => go(line + 1)} aria-label={t('subtitles.nextLine')}><ChevronRight size={14} /></button>
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {words.map((w, i) => {
          const on = picked?.line === line && picked.word === i;
          const saying = time >= w.start && time < w.end;
          return (
            <button
              key={i}
              type="button"
              title={t(w.emphasis ? 'subtitles.wordTipKey' : 'subtitles.wordTip', { from: secs(w.start), to: secs(w.end) })}
              className={`flex h-6 items-center gap-0.5 rounded-full border px-2 text-[12px] ${on ? 'border-accent' : 'border-line'} ${saying ? 'bg-hov' : 'bg-panel'}`}
              style={w.emphasis ? { background: w.color ?? accent, color: '#111', borderColor: on ? undefined : 'transparent' } : undefined}
              onClick={() => { setPicked({ line, word: i }); setTime(w.start + 0.01); }}
              onDoubleClick={() => change(i, { emphasis: !w.emphasis })}
            >
              {w.emphasis && <Star size={10} fill="currentColor" />}
              {w.text}
            </button>
          );
        })}
      </div>
      {word && picked && (
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={!!word.emphasis} onChange={(e) => change(picked.word, { emphasis: e.target.checked || undefined })} />
            {t('subtitles.isKey')}
          </label>
          <div className="flex items-center gap-2 text-[12px] text-t2">
            {t('subtitles.ownColour')}
            <ColorInput value={word.color ?? accent} onChange={(color) => change(picked.word, { color })} />
            {word.color && <button type="button" className="text-[11px] text-t3 underline" onClick={() => change(picked.word, { color: undefined })}>{t('common.reset')}</button>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('subtitles.saidFrom')}>
              <NumberInput value={word.start} step={0.05} precision={2} min={cue.start} max={word.end - 0.02} onChange={(v) => change(picked.word, { start: v })} />
            </Field>
            <Field label={t('subtitles.until')}>
              <NumberInput value={word.end} step={0.05} precision={2} min={word.start + 0.02} max={cue.end + 2} onChange={(v) => change(picked.word, { end: v })} />
            </Field>
          </div>
        </div>
      )}
      <p className="mt-1.5 text-[10.5px] leading-snug text-t3">{t('subtitles.pillsTip')}</p>
    </div>
  );
}
