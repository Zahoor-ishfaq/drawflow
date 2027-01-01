import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Keyboard, Monitor, Moon, Puzzle, Sun } from 'lucide-react';
import { useUiStore, type Theme } from '../../store/uiStore';
import { emitShortcut } from '../../hooks/useKeyboardShortcuts';
import { LANGUAGES, setLanguage } from '../../i18n';

function Row({ label, checked, shortcut, onClick }: { label: string; checked?: boolean; shortcut?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[12.5px] text-t1 hover:bg-hov"
      onClick={onClick}
    >
      <span className="flex w-4 justify-center">{checked && <Check size={13} className="text-accent" />}</span>
      <span className="flex-1">{label}</span>
      {shortcut && <span className="text-[11px] text-t3">{shortcut}</span>}
    </button>
  );
}

/** View preferences: snapping, rulers, guides, theme, language, stats. */
export function ViewMenu() {
  const { t, i18n } = useTranslation();
  const ui = useUiStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const themes: { value: Theme; label: string; Icon: typeof Sun }[] = [
    { value: 'light', label: t('view.light'), Icon: Sun },
    { value: 'dark', label: t('view.dark'), Icon: Moon },
    { value: 'system', label: t('view.system'), Icon: Monitor },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={
          'df-ui-anim flex h-8 items-center gap-1 rounded-lg px-2 text-[12.5px] text-t2 hover:bg-hov hover:text-t1 ' +
          (open ? 'bg-hov text-t1' : '')
        }
        onClick={() => setOpen((v) => !v)}
      >
        {t('view.menu')} <ChevronDown size={13} />
      </button>
      {open && (
        <div className="absolute top-9 left-0 z-40 w-[250px] rounded-xl border border-line bg-panel p-1.5 shadow-[0_12px_40px_rgba(25,35,55,0.18)]">
          <Row label={t('view.snap')} checked={ui.snapToGrid} shortcut="Ctrl+'" onClick={() => ui.set({ snapToGrid: !ui.snapToGrid })} />
          <div className="flex items-center gap-2 px-2 pb-1 pl-8 text-[11.5px] text-t3">
            {t('view.gridSize')}
            <select className="df-input !h-6 !w-auto !py-0 text-[11.5px]" value={ui.gridSize} onChange={(e) => ui.set({ gridSize: parseInt(e.target.value, 10) })}>
              {[10, 20, 40, 50, 80, 100].map((g) => <option key={g} value={g}>{g} px</option>)}
            </select>
          </div>
          <Row label={t('view.rulers')} checked={ui.showRulers} shortcut="Ctrl+R" onClick={() => ui.set({ showRulers: !ui.showRulers })} />
          <Row label={t('view.guides')} checked={ui.showGuides} onClick={() => ui.set({ showGuides: !ui.showGuides })} />
          <Row label={t('view.stats')} checked={ui.showStats} onClick={() => ui.set({ showStats: !ui.showStats })} />
          <Row label={t('view.lowQuality')} checked={ui.lowQualityPreview} onClick={() => ui.set({ lowQualityPreview: !ui.lowQualityPreview })} />
          <div className="my-1 h-px bg-line" />
          <div className="px-2 pt-1 pb-1 text-[11px] font-medium tracking-wide text-t3 uppercase">{t('view.theme')}</div>
          <div className="flex gap-1 px-1.5 pb-1">
            {themes.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                className={
                  'flex h-8 flex-1 items-center justify-center gap-1 rounded-lg text-[12px] ' +
                  (ui.theme === value ? 'bg-accent-weak text-accent' : 'text-t2 hover:bg-hov')
                }
                onClick={() => ui.set({ theme: value })}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
          <div className="px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-t3 uppercase">{t('language.title')}</div>
          <div className="flex gap-1 px-1.5 pb-1" role="radiogroup" aria-label={t('language.title')}>
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                role="radio"
                aria-checked={i18n.resolvedLanguage === l.code}
                lang={l.code}
                className={
                  'flex h-8 flex-1 items-center justify-center rounded-lg text-[12px] ' +
                  (i18n.resolvedLanguage === l.code ? 'bg-accent-weak text-accent' : 'text-t2 hover:bg-hov')
                }
                onClick={() => setLanguage(l.code)}
              >
                {l.name}
              </button>
            ))}
          </div>
          {i18n.resolvedLanguage !== 'en' && <p className="px-2 pb-1 text-[10.5px] leading-snug text-t3">{t('language.hint')}</p>}
          <div className="my-1 h-px bg-line" />
          <Row label={t('view.fullscreen')} shortcut="Shift+F" onClick={() => { setOpen(false); emitShortcut('fullscreen-preview'); }} />
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[12.5px] text-t1 hover:bg-hov"
            onClick={() => { setOpen(false); emitShortcut('open-plugins'); }}
          >
            <span className="flex w-4 justify-center"><Puzzle size={13} className="text-t3" /></span>
            <span className="flex-1">{t('view.plugins')}</span>
          </button>
          <button
            type="button"
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[12.5px] text-t1 hover:bg-hov"
            onClick={() => { setOpen(false); emitShortcut('shortcuts-help'); }}
          >
            <span className="flex w-4 justify-center"><Keyboard size={13} className="text-t3" /></span>
            <span className="flex-1">{t('view.shortcuts')}</span>
            <span className="text-[11px] text-t3">?</span>
          </button>
        </div>
      )}
    </div>
  );
}
