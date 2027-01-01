import type {
  CameraMode, Direction, DrawElement, DrawStyle, EmphasisKind, ExitKind, MotionEasing, MotionPath, MotionPoint, RevealMode, StrokeOrder,
} from '../../types';
import { useStore } from '../../store/useStore';
import { useUiStore } from '../../store/uiStore';
import { useSequence } from '../../store/selectors';
import { cameraForElement, viewFromRect } from '../../lib/camera';
import { slotEnd, exitWindow, motionWindow } from '../../lib/timing';
import { Camera, Crosshair, Route } from 'lucide-react';
import { Button } from '../ui/Button';
import { Field, SectionHeader } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { Slider } from '../ui/Slider';
import { HandPicker } from '../library/HandPanel';
import { usePlugins, PLUGIN_EFFECT_PREFIX } from '../../lib/plugins';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

const DIRECTIONS: Direction[] = ['left', 'right', 'top', 'bottom'];
const EASINGS: MotionEasing[] = ['easeOut', 'easeIn', 'easeInOut', 'linear'];
const STROKE_ORDERS: StrokeOrder[] = ['file', 'reverse', 'leftToRight', 'rightToLeft', 'topToBottom', 'bottomToTop', 'centerOut'];
const REVEALS: RevealMode[] = ['scribble', 'wipe', 'radial', 'center'];
const EMPHASIS = ['none', 'pulse', 'shake', 'bounce', 'spin', 'grow', 'highlight'] as const;
const EXITS = ['none', 'fade', 'slide', 'wipe', 'shrink', 'erase', 'reverseDraw'] as const;

type RouteChoice = 'none' | 'draw' | 'arcLeft' | 'arcRight' | 'wave' | 'left' | 'right' | 'up';
const ROUTES: RouteChoice[] = ['none', 'draw', 'arcLeft', 'arcRight', 'wave', 'left', 'right', 'up'];

/** Direction names: "top"/"bottom" for where something comes from, "up"/"down" for which way a picture faces. */
const dirLabel = (t: TFunction, d: Direction) => t(`anim.dir.${d}`);
const faceLabel = (t: TFunction, d: Direction) => t(d === 'top' ? 'anim.dir.up' : d === 'bottom' ? 'anim.dir.down' : `anim.dir.${d}`);
const FACINGS: Direction[] = ['right', 'left', 'top', 'bottom'];

/** Ready-made routes, sized to the board, as offsets from the element's centre. */
function presetRoute(kind: RouteChoice, w: number, h: number): MotionPoint[] {
  const p = (x: number, y: number) => ({ x: Math.round(x * w), y: Math.round(y * h) });
  switch (kind) {
    case 'arcLeft': return [p(0, 0), p(-0.22, -0.2), p(-0.5, -0.3)];
    case 'arcRight': return [p(0, 0), p(0.22, -0.2), p(0.5, -0.3)];
    case 'wave': return [p(0, 0), p(0.12, -0.1), p(0.24, 0.05), p(0.36, -0.1), p(0.48, 0)];
    case 'left': return [p(0, 0), p(-0.5, 0)];
    case 'right': return [p(0, 0), p(0.5, 0)];
    case 'up': return [p(0, 0), p(0, -0.45)];
    default: return [p(0, 0)];
  }
}

/** Inspector controls for an element's motion path (travel along a route after appearing). */
function MotionPathControls({ element: el }: { element: DrawElement }) {
  const updateElement = useStore((s) => s.updateElement);
  const setCameraView = useStore((s) => s.setCameraView);
  const project = useStore((s) => s.project);
  const pathEditId = useUiStore((s) => s.pathEditId);
  const setUi = useUiStore((s) => s.set);
  const { t } = useTranslation();
  const m = el.motion;
  const editing = pathEditId === el.id;
  const patchMotion = (p: Partial<MotionPath>) => m && updateElement(el.id, { motion: { ...m, ...p } });
  const w = motionWindow(el);
  const routes = ROUTES.map((value) => ({ value, label: t(`anim.routes.${value}`) }));
  const easings = EASINGS.map((value) => ({ value, label: t(`anim.ease.${value}`) }));

  const choose = (v: RouteChoice) => {
    if (v === 'none') { updateElement(el.id, { motion: null }); setUi({ pathEditId: null }); return; }
    const points = presetRoute(v, project.width, project.height);
    updateElement(el.id, { motion: { points, duration: m?.duration ?? 3, delay: m?.delay ?? 0, easing: m?.easing ?? 'easeInOut', ...(m?.orient ? { orient: true } : {}), ...(m?.smooth === false ? { smooth: false } : {}) } });
    if (v === 'draw') { setCameraView(false); setUi({ pathEditId: el.id }); } else setUi({ pathEditId: null });
  };

  return (
    <>
      <SectionHeader>{t('anim.motionPath')}</SectionHeader>
      <Field label={t('anim.travel')}>
        <Select<RouteChoice>
          value={m ? 'draw' : 'none'}
          options={m
            ? [{ value: 'draw', label: t('anim.routes.along', { count: m.points.length }) }, ...routes.filter((r) => r.value !== 'draw')]
            : routes}
          onChange={choose}
        />
      </Field>
      {m && (
        <>
          <div className="flex gap-2">
            <Button
              variant={editing ? 'primary' : 'secondary'}
              className="flex-1"
              onClick={() => { if (editing) setUi({ pathEditId: null }); else { setCameraView(false); setUi({ pathEditId: el.id }); } }}
            >
              <Route size={14} /> {editing ? t('anim.done') : t('anim.editPath')}
            </Button>
          </div>
          {editing && (
            <p className="text-[11px] leading-snug text-accent">
              {t('anim.editPathHint')}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('anim.takes')}>
              <Slider value={m.duration} onChange={(v) => patchMotion({ duration: v })} min={0.2} max={30} step={0.1} withInput={false} />
            </Field>
            <Field label={t('anim.setsOffAfter')}>
              <Slider value={m.delay} onChange={(v) => patchMotion({ delay: v })} min={0} max={30} step={0.1} withInput={false} />
            </Field>
          </div>
          <Field label={t('anim.speed')}>
            <Segmented<MotionEasing> value={m.easing ?? 'easeInOut'} onChange={(v) => patchMotion({ easing: v })} options={easings} />
          </Field>
          <label className="flex items-center gap-2 text-[12px] text-t2">
            <input type="checkbox" checked={!!m.orient} onChange={(e) => patchMotion({ orient: e.target.checked || undefined })} />
            {t('anim.orient')}
          </label>
          {m.orient && (
            <Field label={t('anim.facing')}>
              <Segmented<Direction> value={m.facing ?? 'right'} onChange={(v) => patchMotion({ facing: v === 'right' ? undefined : v })} options={FACINGS.map((value) => ({ value, label: faceLabel(t, value) }))} />
            </Field>
          )}
          <label className="flex items-center gap-2 text-[12px] text-t2">
            <input type="checkbox" checked={m.smooth !== false} onChange={(e) => patchMotion({ smooth: e.target.checked ? undefined : false })} />
            {t('anim.smoothCurve')}
          </label>
          <p className="tabular text-[11px] text-t3">
            {w
              ? t('anim.motionWindow', { start: w.start.toFixed(1), end: w.end.toFixed(1) })
              : t('anim.needPoint')}
          </p>
        </>
      )}
    </>
  );
}

function Select<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <select className="df-input" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function AnimationSection({ element: el }: { element: DrawElement }) {
  const updateElement = useStore((s) => s.updateElement);
  const project = useStore((s) => s.project);
  const cameraBoundary = useStore((s) => s.cameraBoundary);
  const cameraView = useStore((s) => s.cameraView);
  const focusOn = useStore((s) => s.focusOn);
  const { t } = useTranslation();
  const sequence = useSequence();
  const index = sequence.findIndex((e) => e.id === el.id);
  const isFirst = index === 0;
  const patch = (p: Partial<DrawElement>) => updateElement(el.id, p);
  const isImage = el.kind === 'image';
  const isText = el.kind === 'text';
  const hasScenes = (project.scenes?.length ?? 0) > 0;
  const { effects: pluginEffects } = usePlugins();
  const pluginOpts = (kind: 'entrance' | 'emphasis' | 'exit') =>
    pluginEffects.filter((e) => e.kind === kind).map((e) => ({ value: `${PLUGIN_EFFECT_PREFIX}${e.id}` as never, label: t('anim.plugin', { label: e.label }) }));

  const entranceOptions: { value: DrawStyle; label: string }[] = [
    { value: 'draw', label: t(isImage ? 'anim.entrances.reveal' : 'anim.entrances.draw') },
    ...(['slide', 'wipe', 'fade', 'scale', 'pop', 'bounce', ...(isText ? ['typewriter'] : []), 'appear'] as DrawStyle[])
      .map((value) => ({ value, label: t(`anim.entrances.${value as 'slide'}`) })),
    ...(pluginOpts('entrance') as { value: DrawStyle; label: string }[]),
  ];

  const exitW = exitWindow(el);
  const directions = DIRECTIONS.map((value) => ({ value, label: dirLabel(t, value) }));
  const easings = EASINGS.map((value) => ({ value, label: t(`anim.ease.${value}`) }));
  const emphasisName = (kind: string) => (EMPHASIS as readonly string[]).includes(kind) ? t(`anim.emph.${kind as 'pulse'}`) : kind;

  return (
    <div className="flex flex-col gap-3">
      <SectionHeader>{t('anim.timing')}</SectionHeader>
      <Field label={t(el.style === 'draw' ? 'anim.animateDraw' : 'anim.animateAppear')}>
        <Slider value={el.drawDuration} onChange={(v) => patch({ drawDuration: v })} min={0.1} max={20} step={0.1} />
      </Field>
      <Field label={t('anim.pause')}>
        <Slider value={el.pauseAfter} onChange={(v) => patch({ pauseAfter: v })} min={0} max={10} step={0.1} />
      </Field>
      {!el.withPrevious && (
        <Field label={t(isFirst ? 'anim.transitionFirst' : 'anim.transition')}>
          <Slider
            value={isFirst ? 0 : el.transitionIn}
            onChange={(v) => patch({ transitionIn: v })}
            min={0} max={5} step={0.1}
          />
        </Field>
      )}
      {!isFirst && (
        <label className="flex items-center gap-2 text-[12px] text-t2">
          <input
            type="checkbox"
            checked={!!el.withPrevious}
            onChange={(e) => patch({ withPrevious: e.target.checked, ...(e.target.checked ? { camera: 'previous' as CameraMode } : {}) })}
          />
          {t('anim.withPrevious')}
        </label>
      )}
      <p className="tabular text-[11px] text-t3">
        {t('anim.startsAt', { start: el.startTime.toFixed(1), end: slotEnd(el).toFixed(1) })}
        {exitW ? t('anim.leavesAt', { time: exitW.end.toFixed(1) }) : ''}
      </p>

      <SectionHeader>{t('anim.entrance')}</SectionHeader>
      <Field label={t('anim.effect')}>
        <Select value={el.style} options={entranceOptions} onChange={(v) => patch({ style: v })} />
      </Field>
      {(el.style === 'slide' || el.style === 'wipe') && (
        <Field label={t(el.style === 'slide' ? 'anim.slideFrom' : 'anim.wipeFrom')}>
          <Segmented<Direction> value={el.slideFrom ?? 'left'} onChange={(v) => patch({ slideFrom: v })} options={directions} />
        </Field>
      )}
      {['fade', 'slide', 'wipe', 'scale'].includes(el.style) && (
        <Field label={t('anim.easing')}>
          <Segmented<MotionEasing> value={el.easing ?? 'easeOut'} onChange={(v) => patch({ easing: v })} options={easings} />
        </Field>
      )}
      {el.style === 'draw' && !isImage && el.paths.length > 1 && (
        <Field label={t('anim.strokeOrder')}>
          <Select value={el.strokeOrder ?? 'file'} options={STROKE_ORDERS.map((value) => ({ value, label: t(`anim.order.${value}`) }))} onChange={(v) => patch({ strokeOrder: v })} />
        </Field>
      )}
      {el.style === 'draw' && isImage && (
        <>
          <Field label={t('anim.revealLabel')}>
            <Segmented<RevealMode> value={el.revealMode ?? 'scribble'} onChange={(v) => patch({ revealMode: v })} options={REVEALS.map((value) => ({ value, label: t(`anim.reveal.${value}`) }))} />
          </Field>
          {el.revealMode === 'wipe' && (
            <Field label={t('anim.wipeFrom')}>
              <Segmented<Direction> value={el.slideFrom ?? 'left'} onChange={(v) => patch({ slideFrom: v })} options={directions} />
            </Field>
          )}
        </>
      )}
      {(el.style === 'draw' || el.exit?.kind === 'erase' || el.exit?.kind === 'reverseDraw') && (
        <Field label={t('anim.hand')}>
          <HandPicker value={el.hand} onChange={(v) => patch({ hand: v })} allowDefault compact />
        </Field>
      )}

      <SectionHeader>{t('anim.emphasis')}</SectionHeader>
      <Field label={t('anim.afterDrawn')}>
        <Select<EmphasisKind | 'none'>
          value={el.emphasis?.kind ?? 'none'}
          options={[...EMPHASIS.map((value) => ({ value, label: t(`anim.emph.${value}`) })), ...(pluginOpts('emphasis') as { value: EmphasisKind; label: string }[])]}
          onChange={(v) => patch({
            emphasis: v === 'none' ? null : { kind: v, duration: el.emphasis?.duration ?? 0.8, delay: el.emphasis?.delay ?? 0.2, repeat: el.emphasis?.repeat ?? 2 },
          })}
        />
      </Field>
      {el.emphasis && (
        <div className="grid grid-cols-3 gap-2">
          <Field label={t('anim.each')}>
            <Slider value={el.emphasis.duration} onChange={(v) => patch({ emphasis: { ...el.emphasis!, duration: v } })} min={0.1} max={5} step={0.1} withInput={false} />
          </Field>
          <Field label={t('anim.times')}>
            <Slider value={el.emphasis.repeat} onChange={(v) => patch({ emphasis: { ...el.emphasis!, repeat: Math.round(v) } })} min={1} max={10} step={1} precision={0} withInput={false} />
          </Field>
          <Field label={t('anim.delay')}>
            <Slider value={el.emphasis.delay} onChange={(v) => patch({ emphasis: { ...el.emphasis!, delay: v } })} min={0} max={5} step={0.1} withInput={false} />
          </Field>
          <p className="tabular col-span-3 -mt-1 text-[11px] text-t3">
            {t('anim.emphasisNote', { kind: emphasisName(el.emphasis.kind), repeat: el.emphasis.repeat, duration: el.emphasis.duration.toFixed(1), delay: el.emphasis.delay.toFixed(1) })}
          </p>
        </div>
      )}

      <MotionPathControls element={el} />

      <SectionHeader>{t('anim.exit')}</SectionHeader>
      <Field label={t('anim.leavesBoard')}>
        <Select<ExitKind | 'none'>
          value={el.exit?.kind ?? 'none'}
          options={[...EXITS.map((value) => ({ value, label: t(`anim.exits.${value}`) })), ...(pluginOpts('exit') as { value: ExitKind; label: string }[])]}
          onChange={(v) => patch({
            exit: v === 'none' ? null : { kind: v, duration: el.exit?.duration ?? 0.8, delay: el.exit?.delay ?? 0, direction: el.exit?.direction ?? 'right' },
          })}
        />
      </Field>
      {el.exit && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('anim.takes')}>
              <Slider value={el.exit.duration} onChange={(v) => patch({ exit: { ...el.exit!, duration: v } })} min={0.1} max={10} step={0.1} withInput={false} />
            </Field>
            <Field label={t('anim.afterPause')}>
              <Slider value={el.exit.delay} onChange={(v) => patch({ exit: { ...el.exit!, delay: v } })} min={0} max={60} step={0.5} withInput={false} />
            </Field>
          </div>
          {(el.exit.kind === 'slide' || el.exit.kind === 'wipe') && (
            <Field label={t('anim.towards')}>
              <Segmented<Direction> value={el.exit.direction} onChange={(v) => patch({ exit: { ...el.exit!, direction: v } })} options={directions} />
            </Field>
          )}
          <p className="tabular text-[11px] text-t3">
            {t('anim.exitNote', { delay: el.exit.delay.toFixed(1), duration: el.exit.duration.toFixed(1) })}
          </p>
        </>
      )}

      <SectionHeader>{t('anim.camera')}</SectionHeader>
      <Field label={t('anim.framing')}>
        <Segmented<CameraMode>
          value={el.camera === 'scene' && !hasScenes ? 'whole' : el.camera}
          onChange={(v) => {
            if (v === 'custom' && !el.customCamera) {
              patch({ camera: 'custom', customCamera: cameraForElement(index, sequence, project) });
            } else {
              patch({ camera: v });
            }
          }}
          options={[
            { value: 'previous', label: t('anim.cam.previous') },
            { value: 'custom', label: t('anim.cam.custom') },
            { value: 'auto', label: t('anim.cam.auto') },
            ...(hasScenes ? [{ value: 'scene' as CameraMode, label: t('anim.cam.scene') }] : []),
            { value: 'whole', label: t('anim.cam.whole') },
          ]}
        />
      </Field>
      {el.camera === 'auto' && (
        <Field label={t('anim.zoomTightness')}>
          <Slider value={el.cameraZoom} onChange={(v) => patch({ cameraZoom: v })} min={0.4} max={2} step={0.05} precision={2} />
        </Field>
      )}
      {!cameraView && cameraBoundary && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            className="justify-center"
            onClick={() => focusOn(el.id)}
            title={t('anim.goToShotHint')}
          >
            <Crosshair size={13} /> {t('anim.goToShot')}
          </Button>
          <Button
            variant="secondary"
            className="justify-center"
            onClick={() => patch({ camera: 'custom', customCamera: viewFromRect(cameraBoundary, project) })}
            title={t('anim.setFromBoundaryHint')}
          >
            <Camera size={13} /> {t('anim.setFromBoundary')}
          </Button>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-t3">
        {t(`anim.camHelp.${el.camera === 'scene' && !hasScenes ? 'whole' : el.camera === 'previous' || el.camera === 'custom' || el.camera === 'whole' || el.camera === 'scene' ? el.camera : 'auto'}`)}
      </p>
    </div>
  );
}
