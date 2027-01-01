import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, Ban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AudioLaneKind, AvatarSpec, DrawElement } from '../../types';
import { useStore } from '../../store/useStore';
import { cornerPlacement, updateAvatarElement, type Corner } from '../../lib/addElements';
import { AVATAR_BACKDROPS, AVATAR_HAIR_COLORS, AVATAR_HAIRS, AVATAR_SHIRTS, AVATAR_SKINS } from '../../lib/avatar';
import { elementBounds } from '../../lib/camera';
import { SectionHeader } from '../ui/Field';
import { Segmented } from '../ui/Segmented';

const LANES: AudioLaneKind[] = ['voice', 'sfx', 'music'];
const CORNERS: { corner: Corner; Icon: typeof ArrowUpLeft }[] = [
  { corner: 'top-left', Icon: ArrowUpLeft },
  { corner: 'top-right', Icon: ArrowUpRight },
  { corner: 'bottom-left', Icon: ArrowDownLeft },
  { corner: 'bottom-right', Icon: ArrowDownRight },
];

/** A row of colours to pick from. */
function Swatches({ label, colours, value, onPick, noneLabel }: { label: string; colours: string[]; value: string; onPick: (c: string) => void; noneLabel?: string }) {
  return (
    <div className="mb-2.5">
      <span className="mb-1 block text-[12px] text-t2">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {colours.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c === 'none' ? noneLabel : c}
            title={c === 'none' ? noneLabel : c}
            className={`flex h-7 w-7 items-center justify-center rounded-full border ${value === c ? 'border-accent ring-2 ring-accent/40' : 'border-line'}`}
            style={c === 'none' ? undefined : { background: c }}
            onClick={() => onPick(c)}
          >
            {c === 'none' && <Ban size={13} className="text-t3" />}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A talking avatar's look, what moves its mouth, and its corner. */
export function AvatarSection({ element: el }: { element: DrawElement }) {
  const { t } = useTranslation();
  const updateElement = useStore((s) => s.updateElement);
  const hasLane = useStore((s) => s.audioClips.some((c) => c.lane === (el.avatar?.lane ?? 'voice') && !c.muted));
  const spec = el.avatar!;
  const patch = (p: Partial<AvatarSpec>) => updateAvatarElement(el.id, { ...spec, ...p });
  // its size now, as a share of the board height, so moving to a corner keeps it
  const sizeNow = () => {
    const b = elementBounds(el);
    return Math.min(0.9, Math.max(b.width, b.height) / useStore.getState().project.height);
  };

  return (
    <>
      <SectionHeader>{t('avatar.title')}</SectionHeader>
      <p className="-mt-1 mb-2 text-[11px] leading-relaxed text-t3">{t('avatar.note')}</p>
      {!hasLane && <p className="mb-2 rounded-lg bg-panel2 px-2 py-1.5 text-[11px] leading-relaxed text-t2">{t('avatar.noVoice')}</p>}
      <span className="mb-1 block text-[12px] text-t2">{t('avatar.hair')}</span>
      <div className="mb-2.5 grid grid-cols-3 gap-1">
        {AVATAR_HAIRS.map((h) => (
          <button
            key={h}
            type="button"
            aria-pressed={spec.hair === h}
            className={`h-7 rounded-md border text-[11.5px] ${spec.hair === h ? 'border-accent bg-accent/10 text-t1' : 'border-line text-t2 hover:bg-hov'}`}
            onClick={() => patch({ hair: h })}
          >
            {t(`avatar.hairs.${h}`)}
          </button>
        ))}
      </div>
      <Swatches label={t('avatar.skin')} colours={AVATAR_SKINS} value={spec.skin} onPick={(skin) => patch({ skin })} />
      {spec.hair !== 'none' && <Swatches label={t('avatar.hairColor')} colours={AVATAR_HAIR_COLORS} value={spec.hairColor} onPick={(hairColor) => patch({ hairColor })} />}
      <Swatches label={t('avatar.shirt')} colours={AVATAR_SHIRTS} value={spec.shirt} onPick={(shirt) => patch({ shirt })} />
      <Swatches label={t('avatar.backdrop')} colours={AVATAR_BACKDROPS} value={spec.backdrop} onPick={(backdrop) => patch({ backdrop })} noneLabel={t('avatar.noBackdrop')} />
      <label className="mb-3 flex items-center gap-2 text-[12.5px]">
        <input type="checkbox" checked={!!spec.glasses} onChange={(e) => patch({ glasses: e.target.checked || undefined })} />
        {t('avatar.glasses')}
      </label>
      <span className="mb-1 block text-[12px] text-t2">{t('avatar.lane')}</span>
      <div className="mb-3">
        <Segmented<AudioLaneKind>
          value={spec.lane ?? 'voice'}
          onChange={(lane) => patch({ lane: lane === 'voice' ? undefined : lane })}
          options={LANES.map((value) => ({ value, label: t(`avatar.lanes.${value}`) }))}
        />
      </div>
      <span className="mb-1 block text-[12px] text-t2">{t('frame.corner')}</span>
      <div className="mb-1 grid grid-cols-4 gap-1">
        {CORNERS.map(({ corner, Icon }) => (
          <button
            key={corner}
            type="button"
            title={t(`frame.corners.${corner}`)}
            aria-label={t(`frame.corners.${corner}`)}
            className="flex h-8 items-center justify-center rounded-md border border-line text-t2 hover:bg-hov"
            onClick={() => updateElement(el.id, cornerPlacement(el, corner, sizeNow()))}
          >
            <Icon size={15} />
          </button>
        ))}
      </div>
    </>
  );
}
