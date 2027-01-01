import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChartColumn, ChartLine, ChartPie, Donut, Gauge } from 'lucide-react';
import type { ChartType } from '../../types';
import { addChartElement } from '../../lib/addElements';
import { CHART_TYPES } from '../../lib/chart';

export const CHART_ICONS: Record<ChartType, typeof ChartColumn> = { bar: ChartColumn, line: ChartLine, pie: ChartPie, donut: Donut, gauge: Gauge };

/** Charts the hand draws: pick a kind, then type the data in the inspector. */
export function ChartsPanel({ onAdded }: { onAdded?: () => void }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const add = async (type: ChartType) => {
    setError(null);
    try {
      await addChartElement(type);
      onAdded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="flex flex-col gap-2 p-4">
      <p className="text-[11.5px] leading-relaxed text-t3">
        {t('charts.intro')}
      </p>
      {CHART_TYPES.map(({ type }) => {
        const Icon = CHART_ICONS[type];
        return (
          <button
            key={type}
            type="button"
            className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-left hover:border-accent hover:bg-hov"
            onClick={() => void add(type)}
          >
            <Icon size={22} className="shrink-0 text-accent" />
            <span>
              <span className="block text-[13px] font-medium text-t1">{t(`charts.type.${type}`)}</span>
              <span className="block text-[11px] text-t3">{t(`charts.typeHint.${type}`)}</span>
            </span>
          </button>
        );
      })}
      {error && <p className="text-[11.5px] text-red-500">{error}</p>}
    </div>
  );
}
