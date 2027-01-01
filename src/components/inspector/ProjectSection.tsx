import { useStore } from '../../store/useStore';
import type { CameraEasing } from '../../types';
import { Field, SectionHeader } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { Slider } from '../ui/Slider';
import { useTranslation } from 'react-i18next';

const SIZE_PRESETS = [
  { key: 'wide', width: 1920, height: 1080 },
  { key: 'tall', width: 1080, height: 1920 },
  { key: 'square', width: 1080, height: 1080 },
] as const;

export function ProjectSection() {
  const project = useStore((s) => s.project);
  const updateProject = useStore((s) => s.updateProject);
  const { t } = useTranslation();

  const presetIdx = SIZE_PRESETS.findIndex(
    (p) => p.width === project.width && p.height === project.height,
  );

  return (
    <div className="flex flex-col gap-3">
      <SectionHeader>{t('panels.project.title')}</SectionHeader>
      <Field label={t('panels.project.name')}>
        <input
          type="text"
          className="df-input"
          value={project.name}
          onChange={(e) => updateProject({ name: e.target.value })}
        />
      </Field>
      <Field label={t('panels.project.size')}>
        <select
          className="df-input"
          value={presetIdx === -1 ? 0 : presetIdx}
          onChange={(e) => {
            const p = SIZE_PRESETS[parseInt(e.target.value, 10)];
            updateProject({ width: p.width, height: p.height });
          }}
        >
          {SIZE_PRESETS.map((p, i) => (
            <option key={p.key} value={i}>{t(`panels.project.sizes.${p.key}`)}</option>
          ))}
        </select>
      </Field>
      <Field label={t('panels.project.fps')}>
        <select
          className="df-input"
          value={project.fps}
          onChange={(e) => updateProject({ fps: parseInt(e.target.value, 10) })}
        >
          <option value={24}>24 fps</option>
          <option value={30}>30 fps</option>
          <option value={60}>60 fps</option>
        </select>
      </Field>

      <SectionHeader>{t('panels.project.camera')}</SectionHeader>
      <Field label={t('panels.project.movement')}>
        <Segmented<CameraEasing>
          value={project.cameraEasing}
          onChange={(v) => updateProject({ cameraEasing: v })}
          options={[
            { value: 'easeOut', label: t('panels.project.easeOut') },
            { value: 'linear', label: t('panels.project.linear') },
            { value: 'cut', label: t('panels.project.cut') },
          ]}
        />
      </Field>
      <Field label={t('panels.project.fill')}>
        <Slider
          value={project.cameraFill ?? 0.5}
          onChange={(v) => updateProject({ cameraFill: v })}
          min={0.25} max={0.9} step={0.05} precision={2}
        />
      </Field>
      <label className="flex items-center justify-between">
        <span className="text-[12px] text-t2">{t('panels.project.zoomAtEnd')}</span>
        <input
          type="checkbox"
          className="h-4 w-4 accent-[#0d9d97]"
          checked={project.zoomAtEnd}
          onChange={(e) => updateProject({ zoomAtEnd: e.target.checked })}
        />
      </label>
      <Field label={t('panels.project.endHold')}>
        <Slider value={project.endHold} onChange={(v) => updateProject({ endHold: v })} min={0} max={10} step={0.5} />
      </Field>

      <p className="pt-1 text-[11.5px] leading-relaxed text-t3">
        {t('panels.project.note')}
      </p>
    </div>
  );
}
