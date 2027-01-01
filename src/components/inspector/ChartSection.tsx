import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Dices, FileUp } from 'lucide-react';
import type { ChartSpec, ChartType, DrawElement } from '../../types';
import { useStore } from '../../store/useStore';
import { updateChartElement } from '../../lib/addElements';
import { CHART_PALETTE, CHART_TYPES, chartDataText, defaultChartFontSize, missingGlyphs, parseChartData } from '../../lib/chart';
import { allFonts, DEFAULT_FONT_ID } from '../../lib/textToPaths';
import { CHART_ICONS } from '../library/ChartsPanel';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { Segmented } from '../ui/Segmented';
import { ColorInput } from '../ui/ColorInput';
import { NumberInput } from '../ui/NumberInput';
import { Button } from '../ui/Button';

type Fill = ChartSpec['fill'];
const FILLS: Fill[] = ['solid', 'hachure', 'none'];
const roughName = (r: number) => (r <= 0.05 ? 'clean' : r < 0.8 ? 'little' : r < 1.6 ? 'hand' : 'very') as 'clean' | 'little' | 'hand' | 'very';

/** A chart's data and look. Every change draws the chart again. */
export function ChartSection({ element: el }: { element: DrawElement }) {
  const { t } = useTranslation();
  const spec = el.chart!;
  const fonts = useStore((s) => s.project.fonts);
  const [data, setData] = useState(() => chartDataText(spec));
  const [missing, setMissing] = useState('');
  const [error, setError] = useState<string | null>(null);
  const csv = useRef<HTMLInputElement>(null);
  const run = useRef(0);

  // another chart picked, or the data changed elsewhere (undo, the AI): show its data
  const shown = useRef(chartDataText(spec));
  useEffect(() => {
    const text = chartDataText(spec);
    if (text !== shown.current) { shown.current = text; setData(text); }
  }, [el.id, spec]);
  useEffect(() => { void missingGlyphs(spec, fonts).then(setMissing).catch(() => setMissing('')); }, [spec, fonts]);

  const apply = (patch: Partial<ChartSpec>) => {
    const next = { ...spec, ...patch };
    const mine = ++run.current;
    setError(null);
    void updateChartElement(el.id, next).catch((e) => { if (mine === run.current) setError(e instanceof Error ? e.message : String(e)); });
  };
  const applyData = (text: string) => {
    const { labels, series } = parseChartData(text);
    if (!labels.length) { setError(t('charts.needData')); return; }
    shown.current = chartDataText({ labels, series });
    // keep the colours already chosen for each series
    apply({ labels, series: series.map((s, i) => ({ ...s, color: spec.series[i]?.color })) });
  };
  const onCsv = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    setData(text);
    applyData(text);
  };

  const single = spec.series.length <= 1;
  const perItem = single && spec.type !== 'line' && spec.type !== 'gauge';
  const swatches = perItem
    ? spec.labels.map((l, i) => ({ name: l, color: spec.colors?.[i] ?? CHART_PALETTE[i % CHART_PALETTE.length] }))
    : spec.series.map((s, i) => ({ name: s.name, color: s.color ?? spec.colors?.[i] ?? CHART_PALETTE[i % CHART_PALETTE.length] }));
  const setSwatch = (i: number, color: string) => {
    if (perItem) {
      const colors = spec.labels.map((_, k) => spec.colors?.[k] ?? CHART_PALETTE[k % CHART_PALETTE.length]);
      colors[i] = color;
      apply({ colors });
    } else {
      apply({ series: spec.series.map((s, k) => (k === i ? { ...s, color } : s)) });
    }
  };

  return (
    <>
      <SectionHeader>{t('charts.chart')}</SectionHeader>
      <div className="mb-3 grid grid-cols-5 gap-1" role="radiogroup" aria-label={t('charts.typeGroup')}>
        {CHART_TYPES.map(({ type }) => {
          const label = t(`charts.type.${type}`);
          const Icon = CHART_ICONS[type];
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={spec.type === type}
              title={label}
              className={`flex flex-col items-center gap-0.5 rounded-md border py-1.5 text-[10.5px] ${spec.type === type ? 'border-accent bg-accent/10 text-t1' : 'border-line text-t2 hover:bg-hov'}`}
              onClick={() => apply({ type: type as ChartType })}
            >
              <Icon size={16} />
              {label}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2.5">
        <Field label={t('charts.title')}>
          <input className="df-input" value={spec.title ?? ''} placeholder={t('charts.noTitle')} onChange={(e) => apply({ title: e.target.value })} />
        </Field>
        <Field label={spec.type === 'gauge' ? t('charts.dataGauge') : t('charts.data')}>
          <textarea
            className="df-input min-h-[110px] resize-y py-1.5 font-mono text-[12px] leading-snug"
            value={data}
            spellCheck={false}
            onChange={(e) => setData(e.target.value)}
            onBlur={() => applyData(data)}
          />
        </Field>
        <p className="-mt-1.5 text-[11px] leading-relaxed text-t3">
          <Trans i18nKey="charts.dataHelp" components={{ b: <b /> }} />
        </p>
        <Button variant="secondary" className="justify-center" onClick={() => csv.current?.click()}>
          <FileUp size={13} /> {t('charts.importCsv')}
        </Button>
        <input ref={csv} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { void onCsv(e.target.files?.[0]); e.target.value = ''; }} />
        {spec.type === 'gauge' && (
          <Field label={t('charts.fullAt')}>
            <NumberInput value={spec.max ?? 100} min={0.0001} step={1} precision={0} onChange={(max) => apply({ max })} />
          </Field>
        )}
        {error && <p className="text-[11.5px] text-red-500">{error}</p>}
      </div>

      <SectionHeader>{t('charts.numbers')}</SectionHeader>
      <div className="flex flex-col gap-2.5">
        <label className="flex items-center gap-2 text-[12.5px]">
          <input type="checkbox" checked={spec.showValues} onChange={(e) => apply({ showValues: e.target.checked })} />
          {spec.type === 'pie' || spec.type === 'donut' ? t('charts.showPercent') : t('charts.showValues')}
        </label>
        <label className="flex items-start gap-2 text-[12.5px]" title={t('charts.countUpHint')}>
          <input type="checkbox" className="mt-0.5" disabled={!spec.showValues} checked={!!spec.countUp && spec.showValues} onChange={(e) => apply({ countUp: e.target.checked || undefined })} />
          <span>{t('charts.countUp')}<span className="block text-[11px] text-t3">{t('charts.countUpSub')}</span></span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('charts.prefix')}>
            <input className="df-input" value={spec.prefix ?? ''} onChange={(e) => apply({ prefix: e.target.value || undefined })} />
          </Field>
          <Field label={t('charts.suffix')}>
            <input className="df-input" value={spec.suffix ?? ''} onChange={(e) => apply({ suffix: e.target.value || undefined })} />
          </Field>
        </div>
      </div>

      <SectionHeader>{t('common.look')}</SectionHeader>
      <div className="flex flex-col gap-2.5">
        <div>
          <span className="mb-1 block text-[12px] text-t2">{spec.type === 'line' || spec.type === 'gauge' ? t('charts.lineLook') : t('charts.barLook')}</span>
          <Segmented<Fill> value={spec.fill} onChange={(fill) => apply({ fill })} options={FILLS.map((value) => ({ value, label: t(`charts.fill.${value}`) }))} />
        </div>
        <Field label={t('charts.wobble', { how: t(`charts.rough.${roughName(spec.roughness)}`) })}>
          <Slider value={spec.roughness} onChange={(roughness) => apply({ roughness })} min={0} max={3} step={0.1} precision={1} />
        </Field>
        <Button variant="secondary" className="justify-center" onClick={() => apply({ seed: Math.floor(Math.random() * 1e6) })} title={t('charts.reseedHint')}>
          <Dices size={13} /> {t('charts.reseed')}
        </Button>
        <span className="text-[12px] text-t2">{t('charts.colours')}</span>
        <div className="flex flex-col gap-1.5">
          {swatches.map((s, i) => (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <ColorInput value={s.color} onChange={(c) => setSwatch(i, c)} />
              <span className="truncate text-t2">{s.name}</span>
            </div>
          ))}
        </div>
        <Field label={t('charts.textAxes')}>
          <ColorInput value={spec.textColor ?? '#1a1a1a'} onChange={(textColor) => apply({ textColor })} />
        </Field>
        <Field label={t('common.font')}>
          <select className="df-input" value={spec.font ?? DEFAULT_FONT_ID} onChange={(e) => apply({ font: e.target.value })}>
            {allFonts(fonts).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
        {missing && (
          <p className="text-[11px] leading-relaxed text-amber-600">
            {t('charts.missingFont', { chars: missing.length > 6 ? `${missing.slice(0, 6)}…` : missing })}
          </p>
        )}
        <Field label={t('charts.textSize')}>
          <Slider value={spec.fontSize ?? defaultChartFontSize(spec)} onChange={(fontSize) => apply({ fontSize })} min={10} max={80} step={1} precision={0} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('common.width')}>
            <NumberInput value={spec.width} min={200} max={4000} step={10} onChange={(width) => apply({ width })} />
          </Field>
          <Field label={t('common.height')}>
            <NumberInput value={spec.height} min={150} max={4000} step={10} onChange={(height) => apply({ height })} />
          </Field>
        </div>
      </div>
    </>
  );
}
