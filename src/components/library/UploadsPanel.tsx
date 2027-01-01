import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Package, Pencil, Star, Trash2, Upload } from 'lucide-react';
import { useGallery, type GalleryItem } from '../../lib/gallery';
import { addGalleryItem } from '../../lib/addElements';
import { loadRasterImage, isRasterFile, isSvgFile } from '../../lib/images';
import { isVideoFile, loadVideoFile } from '../../lib/video';
import { normalizeSvg } from '../../lib/svgImport';
import { exportAssetPack, importAssetPack, importPdf, isPdfFile, isZipFile } from '../../lib/assetPacks';
import { noteUsed, toggleFavorite, useAssetPrefs, forgetAsset } from '../../lib/assetPrefs';
import { IconButton } from '../ui/IconButton';

export function svgThumb(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
}

export function StarButton({ id, className = '' }: { id: string; className?: string }) {
  const prefs = useAssetPrefs();
  const on = prefs.favorites.includes(id);
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={
        'absolute top-1 left-1 flex h-5 w-5 items-center justify-center rounded-full bg-panel/90 shadow ' +
        (on ? 'text-[#f59e0b] opacity-100' : 'text-t3 opacity-0 group-hover:opacity-100 hover:text-[#f59e0b]') + ' ' + className
      }
      title={on ? t('lib.up.unfave') : t('lib.up.fave')}
      aria-label={on ? t('lib.up.unfave') : t('lib.up.fave')}
      onClick={(e) => { e.stopPropagation(); toggleFavorite(id); }}
    >
      <Star size={11} fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}

/** Rename an upload and edit its tags. */
function ItemEditor({ item, onSave, onClose }: { item: GalleryItem; onSave: (patch: Partial<GalleryItem>) => void; onClose: () => void }) {
  const [name, setName] = useState(item.name);
  const [tags, setTags] = useState((item.tags ?? []).join(', '));
  const { t } = useTranslation();
  return (
    <div className="col-span-3 flex flex-col gap-1.5 rounded-xl border border-line bg-panel2 p-2">
      <input className="df-input !h-7 text-[12px]" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('lib.up.name')} autoFocus />
      <input className="df-input !h-7 text-[12px]" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('lib.up.tags')} />
      <div className="flex justify-end gap-1">
        <button type="button" className="h-6 rounded-full px-2.5 text-[11.5px] text-t2 hover:bg-hov" onClick={onClose}>{t('common.cancel')}</button>
        <button
          type="button"
          className="h-6 rounded-full bg-accent px-2.5 text-[11.5px] font-medium text-white"
          onClick={() => { onSave({ name: name.trim() || item.name, tags: tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) }); onClose(); }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

/** One upload tile (also used by search results). */
export function UploadTile({ item, onUse, onEdit }: { item: GalleryItem; onUse: () => void; onEdit?: () => void }) {
  const gallery = useGallery();
  const { t } = useTranslation();
  return (
    <div className="group relative">
      <button
        type="button"
        title={`${t('lib.up.addItem', { name: item.name })}${item.tags?.length ? ` · ${item.tags.join(', ')}` : ''}`}
        className="df-ui-anim flex h-[72px] w-full items-center justify-center overflow-hidden rounded-xl border border-line bg-panel2 transition-colors hover:border-accent"
        onClick={onUse}
      >
        <img src={item.kind === 'svg' ? svgThumb(item.data) : item.kind === 'video' ? item.poster : item.data} alt={item.name} className="max-h-full max-w-full object-contain p-1.5" draggable={false} />
        {item.kind === 'video' && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1 text-[9.5px] font-medium text-white">
            ▶ {Math.round(item.duration ?? 0)}s
          </span>
        )}
      </button>
      <StarButton id={item.id} />
      <span className="absolute top-1 right-1 flex gap-0.5 opacity-0 group-hover:opacity-100">
        {onEdit && (
          <IconButton label={t('lib.up.edit', { name: item.name })} className="!h-6 !w-6 rounded-full bg-panel/90 shadow" onClick={onEdit}>
            <Pencil size={11} />
          </IconButton>
        )}
        <IconButton
          label={t('lib.up.delete', { name: item.name })}
          className="!h-6 !w-6 rounded-full bg-panel/90 shadow hover:!bg-red-50 hover:!text-red-500"
          onClick={() => { forgetAsset(item.id); void gallery.remove(item.id); }}
        >
          <Trash2 size={12} />
        </IconButton>
      </span>
      <div className="mt-0.5 truncate text-center text-[10.5px] text-t3">{item.name}</div>
    </div>
  );
}

/** My uploads: pictures, PDFs and asset packs the user brought in. */
export function UploadsPanel({ onAdded }: { onAdded?: () => void }) {
  const gallery = useGallery();
  const { t } = useTranslation();
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const packRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy(t('lib.up.importing'));
    try {
      for (const file of Array.from(files)) {
        if (isZipFile(file)) {
          const items = await importAssetPack(file, (d, n) => setBusy(t('lib.up.importingPack', { done: d, total: n })));
          for (const it of items) await gallery.add(it);
          if (items.length === 0) throw new Error(t('lib.up.noPictures', { file: file.name }));
          continue;
        }
        if (isPdfFile(file)) {
          const items = await importPdf(file, (d, n) => setBusy(t('lib.up.readingPdf', { done: d, total: n })));
          for (const it of items) await gallery.add(it);
          if (items.length === 1) await addGalleryItem(items[0]);
          continue;
        }
        let item: GalleryItem;
        if (isSvgFile(file)) {
          const text = await file.text();
          const art = normalizeSvg(text); // validates
          item = { id: crypto.randomUUID(), name: file.name.replace(/\.svg$/i, ''), kind: 'svg', data: text, width: art.width, height: art.height, addedAt: Date.now() };
        } else if (isRasterFile(file)) {
          const img = await loadRasterImage(file);
          item = { id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''), kind: 'image', data: img.src, width: img.width, height: img.height, addedAt: Date.now() };
        } else if (isVideoFile(file)) {
          setBusy(t('lib.up.reading', { file: file.name }));
          const v = await loadVideoFile(file);
          item = {
            id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''), kind: 'video', data: v.src, poster: v.poster,
            width: v.width, height: v.height, duration: v.duration, hasAudio: v.hasAudio, addedAt: Date.now(),
          };
        } else {
          throw new Error(`"${file.name}" isn't a supported file (PNG, JPG, WebP, GIF, SVG, MP4, WebM, MOV, PDF or a .zip pack).`);
        }
        await gallery.add(item);
        await addGalleryItem(item);
        noteUsed(item.id);
      }
      onAdded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('lib.up.importFailed'));
    } finally {
      setBusy(null);
    }
  };

  const useItem = async (item: GalleryItem) => {
    setError(null);
    try {
      await addGalleryItem(item);
      noteUsed(item.id);
      onAdded?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('lib.up.addFailed'));
    }
  };

  const exportPack = async () => {
    if (gallery.items.length === 0) return;
    setBusy(t('lib.up.packing'));
    try {
      const blob = await exportAssetPack(gallery.items, 'my-drawflow-assets');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'drawflow-assets.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <label
        className={
          'flex h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed text-[12.5px] ' +
          (dragOver ? 'border-accent bg-accent-weak text-accent' : 'border-line text-t3 hover:border-accent hover:text-accent')
        }
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); void handleFiles(e.dataTransfer.files); }}
      >
        <Upload size={16} />
        {busy ?? t('lib.up.drop')}
        <input type="file" accept="image/*,video/*,.svg,.pdf,.zip,.mp4,.m4v,.mov,.webm" multiple className="hidden" onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }} />
      </label>
      <div className="flex items-center gap-1">
        <button type="button" className="flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-t2 hover:bg-hov hover:text-t1" title={t('lib.up.importPackHint')} onClick={() => packRef.current?.click()}>
          <Package size={11} /> {t('lib.up.importPack')}
        </button>
        <button type="button" className="flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-t2 hover:bg-hov hover:text-t1 disabled:opacity-40" disabled={gallery.items.length === 0} title={t('lib.up.exportPackHint')} onClick={() => void exportPack()}>
          <Download size={11} /> {t('lib.up.exportPack')}
        </button>
        <span className="flex-1" />
        <span className="text-[11px] text-t3">{gallery.items.length ? t('lib.up.saved', { count: gallery.items.length }) : ''}</span>
        <input ref={packRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => { void handleFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {error && <div className="text-[12px] text-red-500">{error}</div>}
      {gallery.items.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {gallery.items.map((item) => (
            editing === item.id ? (
              <ItemEditor key={item.id} item={item} onSave={(p) => void gallery.update(item.id, p)} onClose={() => setEditing(null)} />
            ) : (
              <UploadTile key={item.id} item={item} onUse={() => void useItem(item)} onEdit={() => setEditing(item.id)} />
            )
          ))}
        </div>
      ) : (
        <p className="text-[11.5px] leading-relaxed text-t3">
          {t('lib.up.note')}
        </p>
      )}
    </div>
  );
}
