import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, Circle, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DrawElement, MediaFrame } from '../../types';
import { useStore } from '../../store/useStore';
import { cornerPlacement, squareCrop, type Corner } from '../../lib/addElements';
import { PRESENTER_FRAME } from '../../lib/frameShape';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { Segmented } from '../ui/Segmented';
import { ColorInput } from '../ui/ColorInput';
import { Button } from '../ui/Button';

type Shape = MediaFrame['shape'];
const SHAPES: Shape[] = ['circle', 'squircle', 'rounded', 'ring'];
const CORNERS: { corner: Corner; Icon: typeof ArrowUpLeft }[] = [
  { corner: 'top-left', Icon: ArrowUpLeft },
  { corner: 'top-right', Icon: ArrowUpRight },
  { corner: 'bottom-left', Icon: ArrowDownLeft },
  { corner: 'bottom-right', Icon: ArrowDownRight },
];

/** A frame for a picture or video clip: a presenter in a circle, a rounded photo. */
export function FrameSection({ element: el }: { element: DrawElement }) {
  const { t } = useTranslation();
  const updateElement = useStore((s) => s.updateElement);
  const frame = el.frame;
  const patchFrame = (p: Partial<MediaFrame>) => updateElement(el.id, { frame: { ...(frame ?? PRESENTER_FRAME), ...p } });
  const square = () => (el.image ? squareCrop(el.image.width, el.image.height) : el.crop);
  // the size the frame has now, as a fraction of the board height, so moving to a corner keeps it
  const sizeNow = () => {
    const h = useStore.getState().project.height;
    const w = el.image?.width ?? 1, ih = el.image?.height ?? 1;
    const c = el.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
    return (Math.max(w * (1 - c.left - c.right), ih * (1 - c.top - c.bottom)) * el.scale) / h;
  };

  return (
    <>
      <SectionHeader>{t('frame.frame')}</SectionHeader>
      {!frame ? (
        <Button
          variant="secondary"
          className="mb-1 w-full justify-center"
          onClick={() => updateElement(el.id, { frame: PRESENTER_FRAME, crop: square() })}
          title={t('frame.addHint')}
        >
          <Circle size={13} /> {t('frame.add')}
        </Button>
      ) : (
        <div className="flex flex-col gap-2.5">
          <Segmented<Shape> value={frame.shape} onChange={(shape) => patchFrame({ shape })} options={SHAPES.map((value) => ({ value, label: t(`frame.shape.${value}`) }))} />
          <Field label={t('frame.border')}>
            <ColorInput value={frame.border} allowNone onChange={(border) => patchFrame({ border })} />
          </Field>
          {frame.border !== 'none' && (
            <Field label={t('frame.borderWidth')}>
              <Slider value={frame.borderWidth} onChange={(borderWidth) => patchFrame({ borderWidth })} min={0} max={30} step={0.5} precision={1} />
            </Field>
          )}
          <label className="flex items-center gap-2 text-[12.5px]">
            <input type="checkbox" checked={!!frame.sketchy || frame.shape === 'ring'} disabled={frame.shape === 'ring'} onChange={(e) => patchFrame({ sketchy: e.target.checked || undefined })} />
            {t('frame.sketchy')}
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <input type="checkbox" checked={!!frame.shadow} onChange={(e) => patchFrame({ shadow: e.target.checked || undefined })} />
            {t('frame.shadow')}
          </label>
          <Button variant="secondary" className="justify-center" onClick={() => updateElement(el.id, { crop: square() })} title={t('frame.squareHint')}>
            {t('frame.square')}
          </Button>
          <Button variant="secondary" className="justify-center" onClick={() => updateElement(el.id, { frame: null })}>
            <Trash2 size={13} /> {t('frame.remove')}
          </Button>
        </div>
      )}

      <SectionHeader>{t('frame.onScreen')}</SectionHeader>
      <label className="mb-2 flex items-start gap-2 text-[12.5px]" title={t('frame.pinHint')}>
        <input type="checkbox" className="mt-0.5" checked={!!el.pinned} onChange={(e) => updateElement(el.id, { pinned: e.target.checked || undefined })} />
        <span>{t('frame.pin')}<span className="block text-[11px] text-t3">{t('frame.pinSub')}</span></span>
      </label>
      <span className="mb-1 block text-[12px] text-t2">{t('frame.corner')}</span>
      <div className="mb-1 grid grid-cols-4 gap-1">
        {CORNERS.map(({ corner, Icon }) => (
          <button
            key={corner}
            type="button"
            title={t(`frame.corners.${corner}`)}
            aria-label={t(`frame.corners.${corner}`)}
            className="flex h-8 items-center justify-center rounded-md border border-line text-t2 hover:bg-hov"
            onClick={() => updateElement(el.id, cornerPlacement(el, corner, Math.min(0.9, sizeNow())))}
          >
            <Icon size={15} />
          </button>
        ))}
      </div>
    </>
  );
}
