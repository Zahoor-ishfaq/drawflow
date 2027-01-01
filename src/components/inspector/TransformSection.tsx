import { useRef } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignStartHorizontal, AlignStartVertical, BringToFront, ChevronDown, ChevronUp, Eye, EyeOff,
  FlipHorizontal2, FlipVertical2, ImageUp, Lock, LockOpen, SendToBack, Ungroup,
} from 'lucide-react';
import type { DrawElement } from '../../types';
import { useStore, type AlignMode } from '../../store/useStore';
import { Field, SectionHeader } from '../ui/Field';
import { NumberInput } from '../ui/NumberInput';
import { Slider } from '../ui/Slider';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { loadRasterImage } from '../../lib/images';
import { scribblePath } from '../../lib/scribble';
import { useTranslation } from 'react-i18next';

const ALIGN: { mode: AlignMode; Icon: typeof AlignStartVertical }[] = [
  { mode: 'left', Icon: AlignStartVertical },
  { mode: 'hcenter', Icon: AlignCenterVertical },
  { mode: 'right', Icon: AlignEndVertical },
  { mode: 'top', Icon: AlignStartHorizontal },
  { mode: 'vcenter', Icon: AlignCenterHorizontal },
  { mode: 'bottom', Icon: AlignEndHorizontal },
];

/** Alignment row shared by the single- and multi-selection inspectors. */
export function AlignRow({ ids, withDistribute }: { ids: string[]; withDistribute?: boolean }) {
  const align = useStore((s) => s.align);
  const distribute = useStore((s) => s.distribute);
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-0.5">
      {ALIGN.map(({ mode, Icon }) => (
        <IconButton key={mode} label={t(`xform.align.${mode}`)} onClick={() => align(ids, mode)} className="!h-7 !w-7">
          <Icon size={14} />
        </IconButton>
      ))}
      {withDistribute && (
        <>
          <span className="mx-1 h-4 w-px bg-line" />
          <Button className="!h-7 !px-2 text-[11.5px]" onClick={() => distribute(ids, 'h')} title={t('xform.spreadHHint')}>
            {t('xform.spreadH')}
          </Button>
          <Button className="!h-7 !px-2 text-[11.5px]" onClick={() => distribute(ids, 'v')} title={t('xform.spreadVHint')}>
            {t('xform.spreadV')}
          </Button>
        </>
      )}
    </div>
  );
}

export function TransformSection({ element: el }: { element: DrawElement }) {
  const updateElement = useStore((s) => s.updateElement);
  const setLayer = useStore((s) => s.setLayer);
  const ungroup = useStore((s) => s.ungroup);
  const replaceImage = useStore((s) => s.replaceImage);
  const { t } = useTranslation();
  const patch = (p: Partial<DrawElement>) => updateElement(el.id, p);
  const fileRef = useRef<HTMLInputElement>(null);
  const crop = el.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };

  const onReplace = async (file: File | undefined) => {
    if (!file) return;
    const img = await loadRasterImage(file);
    replaceImage(el.id, img, [scribblePath(img.width, img.height)]);
  };

  return (
    <div>
      <SectionHeader>{t('xform.transform')}</SectionHeader>
      <div className="grid grid-cols-2 gap-2">
        <NumberInput label="X" value={el.x} onChange={(v) => patch({ x: v })} step={1} />
        <NumberInput label="Y" value={el.y} onChange={(v) => patch({ y: v })} step={1} />
        <NumberInput
          label="S" value={el.scale} onChange={(v) => patch({ scale: v })}
          min={0.02} max={50} step={0.01} precision={2}
        />
        <NumberInput
          label="R" value={el.rotation} onChange={(v) => patch({ rotation: v })}
          min={-360} max={360} step={1}
        />
      </div>
      <div className="mt-2 flex items-center gap-0.5">
        <IconButton label={t('xform.flipH')} active={!!el.flipX} onClick={() => patch({ flipX: !el.flipX })} className="!h-7 !w-7">
          <FlipHorizontal2 size={14} />
        </IconButton>
        <IconButton label={t('xform.flipV')} active={!!el.flipY} onClick={() => patch({ flipY: !el.flipY })} className="!h-7 !w-7">
          <FlipVertical2 size={14} />
        </IconButton>
        <span className="mx-1 h-4 w-px bg-line" />
        <IconButton label={t(el.locked ? 'xform.unlock' : 'xform.lock')} active={!!el.locked} onClick={() => patch({ locked: !el.locked })} className="!h-7 !w-7">
          {el.locked ? <Lock size={14} /> : <LockOpen size={14} />}
        </IconButton>
        <IconButton label={t(el.hidden ? 'xform.show' : 'xform.hide')} active={!!el.hidden} onClick={() => patch({ hidden: !el.hidden })} className="!h-7 !w-7">
          {el.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </IconButton>
        {el.groupChildren?.length ? (
          <>
            <span className="mx-1 h-4 w-px bg-line" />
            <Button className="!h-7 !px-2 text-[11.5px]" onClick={() => ungroup(el.id)} title={t('xform.ungroupHint')}>
              <Ungroup size={13} /> {t('xform.ungroup')}
            </Button>
          </>
        ) : null}
      </div>

      <div className="mt-3">
        <Field label={t('xform.opacity')}>
          <Slider value={el.opacity ?? 1} onChange={(v) => patch({ opacity: v })} min={0} max={1} step={0.01} precision={2} />
        </Field>
      </div>

      <SectionHeader>{t('xform.arrange')}</SectionHeader>
      <div className="mb-1 text-[11px] text-t3">{t('xform.alignFrame')}</div>
      <AlignRow ids={[el.id]} />
      <div className="mt-2 mb-1 text-[11px] text-t3">{t('xform.stacking')}</div>
      <div className="flex items-center gap-0.5">
        <IconButton label={t('xform.toBack')} onClick={() => setLayer([el.id], 'back')} className="!h-7 !w-7">
          <SendToBack size={14} />
        </IconButton>
        <IconButton label={t('xform.backward')} onClick={() => setLayer([el.id], 'backward')} className="!h-7 !w-7">
          <ChevronDown size={14} />
        </IconButton>
        <IconButton label={t('xform.forward')} onClick={() => setLayer([el.id], 'forward')} className="!h-7 !w-7">
          <ChevronUp size={14} />
        </IconButton>
        <IconButton label={t('xform.toFront')} onClick={() => setLayer([el.id], 'front')} className="!h-7 !w-7">
          <BringToFront size={14} />
        </IconButton>
        {(el.layer ?? 0) !== 0 && (
          <span className="ml-1 text-[11px] text-t3">{t('xform.layer', { layer: `${el.layer! > 0 ? '+' : ''}${el.layer}` })}</span>
        )}
      </div>

      {el.kind === 'image' && el.image && (
        <>
          <SectionHeader>{t('xform.image')}</SectionHeader>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {(['left', 'right', 'top', 'bottom'] as const).map((side) => (
              <Field key={side} label={t(`xform.crop.${side}`)}>
                <Slider
                  value={crop[side]}
                  onChange={(v) => {
                    const next = { ...crop, [side]: v };
                    // never crop an image away entirely
                    if (next.left + next.right > 0.9 || next.top + next.bottom > 0.9) return;
                    patch({ crop: next });
                  }}
                  min={0} max={0.9} step={0.01} precision={2} withInput={false}
                />
              </Field>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button variant="secondary" className="!h-7 !px-2.5 text-[12px]" onClick={() => fileRef.current?.click()}>
              <ImageUp size={13} /> {t('xform.replaceImage')}
            </Button>
            {el.crop && (
              <Button className="!h-7 !px-2 text-[12px]" onClick={() => patch({ crop: undefined })}>{t('xform.resetCrop')}</Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => { void onReplace(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>
        </>
      )}
    </div>
  );
}
