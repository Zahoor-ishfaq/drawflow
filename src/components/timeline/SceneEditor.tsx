import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Copy, Trash2, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { PAPERS, paperDef } from '../../assets/paper';
import { BackgroundPicture } from '../library/BackgroundPicture';
import { ColorInput } from '../ui/ColorInput';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { Slider } from '../ui/Slider';
import { IconButton } from '../ui/IconButton';
import type { PaperStyle, Scene, SceneTransition } from '../../types';

/** Scene settings dialog: name, transition, paper, order, duplicate, delete. */
export function SceneEditor({ scene, index, count, onClose }: { scene: Scene; index: number; count: number; onClose: () => void }) {
  const { updateScene, removeScene, duplicateScene, moveScene, updateElements, selectMany } = useStore.getState();
  const elements = useStore((s) => s.elements);
  const live = useStore((s) => (s.project.scenes ?? []).find((x) => x.id === scene.id)) ?? scene;
  const project = useStore((s) => s.project);
  const paperHere = paperDef(live.paper ?? project.paper);
  const [confirm, setConfirm] = useState(false);
  const { t } = useTranslation();
  const members = elements.filter((e) => e.sceneId === scene.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101623]/45" onMouseDown={onClose}>
      <div className="flex max-h-[92vh] w-[360px] flex-col gap-3 overflow-y-auto rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_60px_rgba(15,25,45,0.3)]" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <input
            autoFocus
            className="df-input !h-8 min-w-0 flex-1 text-[13px] font-medium"
            value={live.name}
            onChange={(e) => updateScene(scene.id, { name: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') onClose(); }}
            aria-label={t('lib.scene.name')}
          />
          <IconButton label={t('common.close')} onClick={onClose}><X size={14} /></IconButton>
        </div>
        <Field label={t('lib.scene.starts')}>
          <Segmented<SceneTransition>
            value={live.transition}
            onChange={(v) => updateScene(scene.id, { transition: v })}
            options={[{ value: 'cut', label: t('lib.scene.cut') }, { value: 'fade', label: t('lib.scene.fade') }, { value: 'wipe', label: t('lib.scene.wipe') }]}
          />
        </Field>
        {live.transition !== 'cut' && (
          <Field label={t('lib.scene.length')}>
            <Slider value={live.transitionDuration} onChange={(v) => updateScene(scene.id, { transitionDuration: v })} min={0.2} max={3} step={0.1} />
          </Field>
        )}
        <label className="flex items-center gap-2 text-[12px] text-t2">
          <input type="checkbox" checked={!!live.clearBefore} onChange={(e) => updateScene(scene.id, { clearBefore: e.target.checked })} />
          {t('lib.scene.clear')}
        </label>
        <Field label={t('lib.scene.paper')}>
          <select
            className="df-input"
            value={live.paper ?? ''}
            onChange={(e) => {
              const p = e.target.value as PaperStyle | '';
              updateScene(scene.id, p ? { paper: p, background: PAPERS.find((x) => x.id === p)?.color } : { paper: undefined, background: undefined });
            }}
          >
            <option value="">{t('lib.scene.sameAsProject')}</option>
            {PAPERS.map((p) => <option key={p.id} value={p.id}>{t(`lib.papers.${p.id}`, { defaultValue: p.label })}</option>)}
          </select>
        </Field>
        {paperHere.customColor && (
          <Field label={t('lib.scene.paperColour')}>
            <ColorInput value={live.background ?? project.background} onChange={(v) => updateScene(scene.id, { background: v })} />
          </Field>
        )}
        <BackgroundPicture
          value={live.backgroundImage}
          onChange={(img) => updateScene(scene.id, { backgroundImage: img })}
          note={project.backgroundImage
            ? t('lib.scene.bgWhole')
            : t('lib.scene.bgNote')}
        />
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[11.5px] text-t1 hover:bg-hov disabled:opacity-40" disabled={index === 0} onClick={() => moveScene(scene.id, index - 1)}>
            <ChevronLeft size={12} /> {t('lib.scene.earlier')}
          </button>
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[11.5px] text-t1 hover:bg-hov disabled:opacity-40" disabled={index >= count - 1} onClick={() => moveScene(scene.id, index + 1)}>
            {t('lib.scene.later')} <ChevronRight size={12} />
          </button>
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[11.5px] text-t1 hover:bg-hov" onClick={() => { duplicateScene(scene.id); onClose(); }}>
            <Copy size={12} /> {t('lib.scene.duplicate')}
          </button>
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[11.5px] text-t1 hover:bg-hov" onClick={() => { selectMany(members.map((m) => m.id)); onClose(); }}>
            {t('lib.scene.select')}
          </button>
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-line px-2.5 text-[11.5px] text-t1 hover:bg-hov" title={t('lib.scene.cameraHint')} onClick={() => updateElements(members.map((m) => m.id), { camera: 'scene' })}>
            {t('lib.scene.camera')}
          </button>
          <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-red-200 px-2.5 text-[11.5px] text-red-600 hover:bg-red-50" onClick={() => setConfirm(true)}>
            <Trash2 size={12} /> {t('lib.scene.delete')}
          </button>
        </div>
        <p className="text-[11px] text-t3">{t('lib.scene.count', { count: members.length })}</p>
        {confirm && (
          <ConfirmDialog
            title={t('lib.scene.deleteTitle', { name: live.name })}
            message={members.length ? t('lib.scene.deleteAlso', { count: members.length }) : t('lib.scene.empty')}
            confirmLabel={members.length ? t('lib.scene.deleteToo') : t('lib.scene.delete')}
            cancelLabel={members.length ? t('lib.scene.keep') : t('common.cancel')}
            onConfirm={() => { removeScene(scene.id, true); setConfirm(false); onClose(); }}
            onCancel={() => { if (members.length) { removeScene(scene.id, false); onClose(); } setConfirm(false); }}
            danger
          />
        )}
      </div>
    </div>
  );
}
