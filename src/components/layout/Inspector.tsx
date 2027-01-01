import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '../../store/uiStore';
import { ArrowLeft, ArrowRight, ClipboardCopy, ClipboardPaste, Copy, Eye, EyeOff, Group, Lock, LockOpen, Trash2 } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useSelectedElement, useSequence } from '../../store/selectors';
import { IconButton } from '../ui/IconButton';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { Field, SectionHeader } from '../ui/Field';
import { TransformSection, AlignRow } from '../inspector/TransformSection';
import { StyleSection } from '../inspector/StyleSection';
import { AnimationSection } from '../inspector/AnimationSection';
import { VideoSection } from '../inspector/VideoSection';
import { ChartSection } from '../inspector/ChartSection';
import { FrameSection } from '../inspector/FrameSection';
import { PresenterSection } from '../inspector/PresenterSection';
import { AvatarSection } from '../inspector/AvatarSection';
import { TextSection } from '../inspector/TextSection';
import { ProjectSection } from '../inspector/ProjectSection';
import { AudioSection } from '../inspector/AudioSection';
import { selectedClipId } from '../timeline/AudioLane';

type Tab = 'chart' | 'style' | 'animation';

function MultiSelection({ ids }: { ids: string[] }) {
  const { t } = useTranslation();
  const s = useStore.getState();
  const elements = useStore((st) => st.elements);
  const project = useStore((st) => st.project);
  const els = elements.filter((e) => ids.includes(e.id));
  const anyLocked = els.some((e) => e.locked);
  const anyHidden = els.some((e) => e.hidden);
  const vectors = els.filter((e) => e.kind !== 'image').length;
  const canPasteAnimation = useStore((st) => st.canPasteAnimation);
  const scenes = project.scenes ?? [];

  return (
    <div className="flex flex-col gap-3">
      <SectionHeader>{t('inspector.arrange')}</SectionHeader>
      <AlignRow ids={ids} withDistribute={ids.length >= 3} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" disabled={vectors < 2} onClick={() => s.group(ids)} title={t('inspector.groupHint')}>
          <Group size={13} /> {t('inspector.group')}
        </Button>
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => s.updateElements(ids, { locked: !anyLocked })}>
          {anyLocked ? <LockOpen size={13} /> : <Lock size={13} />} {anyLocked ? t('inspector.unlock') : t('inspector.lock')}
        </Button>
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => s.updateElements(ids, { hidden: !anyHidden })}>
          {anyHidden ? <Eye size={13} /> : <EyeOff size={13} />} {anyHidden ? t('inspector.show') : t('inspector.hide')}
        </Button>
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => s.setLayer(ids, 'front')}>{t('inspector.toFront')}</Button>
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => s.setLayer(ids, 'back')}>{t('inspector.toBack')}</Button>
      </div>

      <SectionHeader>{t('inspector.animation')}</SectionHeader>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" disabled={!canPasteAnimation} onClick={() => s.pasteAnimation(ids)} title={t('inspector.pasteToAllHint')}>
          <ClipboardPaste size={13} /> {t('inspector.pasteToAll')}
        </Button>
        <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => s.updateElements(ids, (el) => ({ withPrevious: !el.withPrevious }))} title={t('inspector.drawTogetherHint')}>
          {t('inspector.drawTogether')}
        </Button>
      </div>
      {scenes.length > 0 && (
        <Field label={t('inspector.moveToScene')}>
          <select className="df-input" value="" onChange={(e) => { if (e.target.value) s.assignScene(ids, e.target.value); }}>
            <option value="">{t('inspector.chooseScene')}</option>
            {scenes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </select>
        </Field>
      )}
      <p className="text-[11px] leading-relaxed text-t3">
        {t('inspector.selectionTip')}
      </p>
    </div>
  );
}

export function Inspector() {
  const { t } = useTranslation();
  const selected = useSelectedElement();
  const selectedIds = useStore((s) => s.selectedIds);
  const canPasteAnimation = useStore((s) => s.canPasteAnimation);
  const sequence = useSequence();
  const selectedClip = useStore((s) => {
    const id = selectedClipId(s.selectedId);
    return id ? s.audioClips.find((c) => c.id === id) ?? null : null;
  });
  const { duplicateElement, removeElement, removeElements, reorder, copyAnimation, pasteAnimation } = useStore.getState();
  const [tab, setTab] = useState<Tab>('animation');
  const isChart = !!selected?.chart;
  // a chart opens on its data; anything else never shows the chart tab
  useEffect(() => {
    if (isChart) setTab('chart');
    else setTab((t) => (t === 'chart' ? 'animation' : t));
  }, [selected?.id, isChart]);
  const width = useUiStore((s) => s.inspectorWidth);
  const setUi = useUiStore((s) => s.set);
  const resize = useRef<{ x: number; w: number } | null>(null);

  const multi = selectedIds.length > 1;
  const index = selected ? sequence.findIndex((e) => e.id === selected.id) : -1;

  return (
    <aside className="relative flex shrink-0 flex-col border-l border-line bg-panel" style={{ width }} data-tour="inspector">
      <div
        className="absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-ew-resize hover:bg-accent/30"
        title={t('common.resize')}
        onPointerDown={(e) => { resize.current = { x: e.clientX, w: width }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { const r = resize.current; if (r) setUi({ inspectorWidth: Math.max(240, Math.min(520, r.w - (e.clientX - r.x))) }); }}
        onPointerUp={() => { resize.current = null; }}
        onPointerCancel={() => { resize.current = null; }}
      />
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3.5">
        <span className="truncate text-[14px] font-semibold">
          {multi ? t('inspector.elements', { count: selectedIds.length }) : selected ? `${index + 1}. ${selected.label}` : selectedClip ? selectedClip.name : t('inspector.projectSettings')}
        </span>
        {multi ? (
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton label={t('common.duplicate')} onClick={() => useStore.getState().duplicateElements(selectedIds)}>
              <Copy size={14} />
            </IconButton>
            <IconButton label={t('common.delete')} className="hover:!bg-red-50 hover:!text-red-500" onClick={() => removeElements(selectedIds)}>
              <Trash2 size={14} />
            </IconButton>
          </div>
        ) : selected && (
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton
              label={t('inspector.playEarlier')}
              disabled={index <= 0}
              onClick={() => reorder(selected.id, index - 1)}
            >
              <ArrowLeft size={14} />
            </IconButton>
            <IconButton
              label={t('inspector.playLater')}
              disabled={index >= sequence.length - 1}
              onClick={() => reorder(selected.id, index + 1)}
            >
              <ArrowRight size={14} />
            </IconButton>
            <IconButton label={t('inspector.copyAnimation')} onClick={() => copyAnimation(selected.id)}>
              <ClipboardCopy size={14} />
            </IconButton>
            <IconButton label={t('inspector.pasteAnimation')} disabled={!canPasteAnimation} onClick={() => pasteAnimation([selected.id])}>
              <ClipboardPaste size={14} />
            </IconButton>
            <IconButton label={t('common.duplicate')} onClick={() => duplicateElement(selected.id)}>
              <Copy size={14} />
            </IconButton>
            <IconButton
              label={t('common.delete')}
              className="hover:!bg-red-50 hover:!text-red-500"
              onClick={() => removeElement(selected.id)}
            >
              <Trash2 size={14} />
            </IconButton>
          </div>
        )}
      </div>

      {selected && !multi && (
        <div className="shrink-0 px-3.5 pt-3">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              ...(isChart ? [{ value: 'chart' as Tab, label: t('inspector.tab.chart') }] : []),
              { value: 'animation', label: t('inspector.tab.animation') },
              { value: 'style', label: t('inspector.tab.style') },
            ]}
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3.5">
        {multi ? (
          <MultiSelection ids={selectedIds} />
        ) : selected ? (
          tab === 'chart' && selected.chart ? (
            <ChartSection element={selected} />
          ) : tab === 'animation' ? (
            <div className="flex flex-col">
              {selected.video && <VideoSection element={selected} />}
              {selected.pinned && <PresenterSection element={selected} />}
              <AnimationSection element={selected} />
            </div>
          ) : (
            <div className="flex flex-col">
              <TransformSection element={selected} />
              <StyleSection element={selected} />
              {selected.kind === 'text' && <TextSection element={selected} />}
              {selected.kind === 'image' && selected.image && <FrameSection element={selected} />}
              {selected.avatar && <AvatarSection element={selected} />}
            </div>
          )
        ) : selectedClip ? (
          <AudioSection clip={selectedClip} />
        ) : (
          <ProjectSection />
        )}
      </div>
    </aside>
  );
}
