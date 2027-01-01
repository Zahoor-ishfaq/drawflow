import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Trash2, Upload } from 'lucide-react';
import { useStore } from '../../store/useStore';
import type { CustomHand, HandStyle } from '../../types';
import { allHands, CUSTOM_PREFIX } from '../../assets/hands';
import { loadRasterImage } from '../../lib/images';
import { Field, SectionHeader } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { Button } from '../ui/Button';

interface HandPickerProps {
  value: HandStyle | undefined;   // undefined = "use project default" (element override mode)
  onChange: (v: HandStyle | undefined) => void;
  allowDefault?: boolean;
  compact?: boolean;
}

/** Grid of hand thumbnails; shared by the project panel and the element inspector. */
export function HandPicker({ value, onChange, allowDefault = false, compact = false }: HandPickerProps) {
  const project = useStore((s) => s.project);
  const hands = allHands(project);
  const { t } = useTranslation();
  // built-in hands are named in the editor's language; your own keep their names
  const named = (h: (typeof hands)[number]) => {
    if (h.id.startsWith(CUSTOM_PREFIX)) return { label: h.label, sub: h.description };
    const base = h.id.replace(/-left$/, '') as 'marker';
    const name = t(`lib.hand.names.${base}`, { defaultValue: h.label });
    const description = t(`lib.hand.descriptions.${base}`, { defaultValue: h.description ?? '' });
    return h.mirror
      ? { label: t('lib.hand.left', { name }), sub: t('lib.hand.leftSub', { description }) }
      : { label: t('lib.hand.right', { name }), sub: t('lib.hand.rightSub', { description }) };
  };
  const options: { id: HandStyle | undefined; label: string; src?: string; sub?: string; custom?: boolean; mirror?: boolean }[] = [
    ...(allowDefault
      ? [{ id: undefined, label: t('lib.hand.default'), sub: (() => { const h = hands.find((x) => x.id === project.hand); return h ? named(h).label : t('lib.hand.none'); })() }]
      : []),
    ...hands.map((h) => ({ id: h.id as HandStyle, ...named(h), src: h.src, custom: h.id.startsWith(CUSTOM_PREFIX), mirror: !!h.mirror })),
    { id: 'none' as HandStyle, label: t('lib.hand.none'), sub: t('lib.hand.noneSub') },
  ];

  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id ?? 'default'}
            type="button"
            className={
              'df-ui-anim relative flex flex-col items-center gap-1.5 rounded-xl border-2 bg-panel p-2 text-left transition-colors ' +
              (active ? 'border-accent' : 'border-line hover:border-[#b9c2cf]')
            }
            onClick={() => onChange(opt.id)}
            title={opt.sub}
          >
            <div
              className={`flex w-full items-center justify-center overflow-hidden rounded-lg bg-panel2 ${compact ? 'h-14' : 'h-20'}`}
            >
              {opt.src ? (
                <img
                  src={opt.src}
                  alt=""
                  className={opt.custom ? 'h-full w-auto max-w-none object-contain' : 'h-[140%] w-auto max-w-none object-contain'}
                  style={opt.custom ? undefined : { transform: `translate(${opt.mirror ? '-8%' : '8%'}, 22%)${opt.mirror ? ' scaleX(-1)' : ''}` }}
                  draggable={false}
                />
              ) : (
                <span className="text-[11px] text-t3">{opt.id === 'none' ? '—' : t('lib.hand.auto')}</span>
              )}
            </div>
            <span className={`w-full truncate text-center text-[11.5px] ${active ? 'font-semibold text-t1' : 'text-t2'}`}>
              {opt.label}
            </span>
            {active && (
              <span className="absolute top-1.5 right-1.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-accent text-white">
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Upload a hand photo (transparent PNG/WebP) and click where the pen tip is. */
function CustomHandEditor({ onDone }: { onDone: () => void }) {
  const updateProject = useStore((s) => s.updateProject);
  const customHands = useStore((s) => s.project.customHands ?? []);
  const [img, setImg] = useState<{ src: string; width: number; height: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const { t } = useTranslation();
  const [name, setName] = useState(() => t('lib.hand.myHand'));
  const [size, setSize] = useState(0.7);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const loaded = await loadRasterImage(file);
    setImg(loaded);
    setTip(null);
    setName(file.name.replace(/\.[^.]+$/, ''));
  };

  const pick = (e: React.MouseEvent<HTMLImageElement>) => {
    const el = imgRef.current;
    if (!el || !img) return;
    const r = el.getBoundingClientRect();
    setTip({ x: ((e.clientX - r.left) / r.width) * img.width, y: ((e.clientY - r.top) / r.height) * img.height });
  };

  const save = () => {
    if (!img || !tip) return;
    const hand: CustomHand = { id: crypto.randomUUID(), name: name.trim() || t('lib.hand.myHand'), src: img.src, width: img.width, height: img.height, tipX: tip.x, tipY: tip.y, frameFraction: size };
    updateProject({ customHands: [...customHands, hand], hand: `${CUSTOM_PREFIX}${hand.id}` });
    onDone();
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel2 p-3">
      {!img ? (
        <button type="button" className="flex h-24 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-line text-[12px] text-t3 hover:border-accent hover:text-accent" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> {t('lib.hand.choosePhoto')}
        </button>
      ) : (
        <>
          <p className="text-[11.5px] text-t2">{t('lib.hand.clickTip')}</p>
          <div className="relative self-center" style={{ maxWidth: '100%' }}>
            <img ref={imgRef} src={img.src} alt="" className="max-h-[220px] w-auto cursor-crosshair rounded-lg bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:16px_16px]" onClick={pick} draggable={false} />
            {tip && (
              <span
                className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent shadow"
                style={{ left: `${(tip.x / img.width) * 100}%`, top: `${(tip.y / img.height) * 100}%` }}
              />
            )}
          </div>
          <Field label={t('lib.hand.name')}>
            <input className="df-input !h-7 text-[12px]" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('lib.hand.size')}>
            <Slider value={size} onChange={setSize} min={0.3} max={1.2} step={0.05} precision={2} />
          </Field>
          <div className="flex justify-end gap-1.5">
            <Button onClick={onDone}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={!tip} onClick={save}>{t('lib.hand.use')}</Button>
          </div>
        </>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/webp" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

/** Project-level "Set hand" panel. */
export function HandPanel() {
  const project = useStore((s) => s.project);
  const updateProject = useStore((s) => s.updateProject);
  const [adding, setAdding] = useState(false);
  const { t } = useTranslation();
  const customHands = project.customHands ?? [];
  const offset = project.handOffset ?? { x: 0, y: 0 };

  const removeCustom = (id: string) => {
    const next = customHands.filter((h) => h.id !== id);
    updateProject({ customHands: next, hand: project.hand === `${CUSTOM_PREFIX}${id}` ? 'marker' : project.hand });
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <HandPicker value={project.hand} onChange={(v) => updateProject({ hand: v ?? 'marker' })} />
      {customHands.length > 0 && (
        <div className="flex flex-col gap-1">
          {customHands.map((h) => (
            <div key={h.id} className="flex items-center gap-2 text-[12px] text-t2">
              <span className="min-w-0 flex-1 truncate">{h.name}</span>
              <button type="button" className="flex h-6 w-6 items-center justify-center rounded-md text-t3 hover:bg-red-50 hover:text-red-500" title={t('lib.hand.remove', { name: h.name })} onClick={() => removeCustom(h.id)}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {adding ? (
        <CustomHandEditor onDone={() => setAdding(false)} />
      ) : (
        <Button variant="secondary" className="justify-center" onClick={() => setAdding(true)}>
          <Upload size={13} /> {t('lib.hand.addOwn')}
        </Button>
      )}
      <p className="text-[11.5px] leading-relaxed text-t3">
        {t('lib.hand.note')}
      </p>

      <SectionHeader>{t('lib.hand.movement')}</SectionHeader>
      <Field label={t('lib.hand.smoothing')}>
        <Slider value={project.handSmoothing ?? 0} onChange={(v) => updateProject({ handSmoothing: v })} min={0} max={1} step={0.05} precision={2} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('lib.hand.offsetX')}>
          <Slider value={offset.x} onChange={(v) => updateProject({ handOffset: { ...offset, x: v } })} min={-0.15} max={0.15} step={0.005} precision={3} withInput={false} />
        </Field>
        <Field label={t('lib.hand.offsetY')}>
          <Slider value={offset.y} onChange={(v) => updateProject({ handOffset: { ...offset, y: v } })} min={-0.15} max={0.15} step={0.005} precision={3} withInput={false} />
        </Field>
      </div>
      <p className="text-[11px] leading-relaxed text-t3">
        {t('lib.hand.offsetNote')}
      </p>
    </div>
  );
}
