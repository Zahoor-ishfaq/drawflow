import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Check, ChevronDown, CloudOff, FilePlus2, FolderOpen, History, LayoutTemplate, Loader2, Save } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { exportProjectFile, importProjectFile, newProject, saveNow, saveTemplate, saveVersion, useSaveStatus } from '../../lib/persistence';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ProjectsDialog } from './ProjectsDialog';
import { emitShortcut, onShortcut } from '../../hooks/useKeyboardShortcuts';

function ago(at: number, t: TFunction): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 5) return t('project.justNow');
  if (s < 60) return t('project.secondsAgo', { count: s });
  const m = Math.round(s / 60);
  if (m < 60) return t('project.minutesAgo', { count: m });
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Small inline prompt for a name (templates, versions). */
function NamePrompt({ title, placeholder, onSubmit, onCancel }: { title: string; placeholder: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#101623]/45" onMouseDown={onCancel}>
      <div className="w-[360px] rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_60px_rgba(15,25,45,0.3)]" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-2 text-[14px] font-semibold">{title}</div>
        <input autoFocus className="df-input" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) onSubmit(name.trim()); if (e.key === 'Escape') onCancel(); }} />
        <div className="mt-3 flex justify-end gap-1.5">
          <button type="button" className="h-8 rounded-full px-3.5 text-[13px] text-t2 hover:bg-hov" onClick={onCancel}>{t('common.cancel')}</button>
          <button type="button" className="h-8 rounded-full bg-accent px-3.5 text-[13px] font-medium text-white disabled:opacity-40" disabled={!name.trim()} onClick={() => onSubmit(name.trim())}>{t('common.save')}</button>
        </div>
      </div>
    </div>
  );
}

export function ProjectMenu() {
  const { t } = useTranslation();
  const status = useSaveStatus();
  const [open, setOpen] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [projects, setProjects] = useState<null | 'projects' | 'templates' | 'versions'>(null);
  const [prompt, setPrompt] = useState<null | 'template' | 'version' | 'scene'>(null);
  const [problems, setProblems] = useState<string[] | null>(null);
  const [, tick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const scenes = useStore((s) => s.project.scenes ?? []);

  useEffect(() => onShortcut((n) => {
    if (n === 'open-projects') setProjects('projects');
    else if (n === 'open-templates') setProjects('templates');
    else if (n === 'open-versions') setProjects('versions');
  }), []);

  // refresh the "x ago" label
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 15000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const label =
    status.state === 'saving' ? t('project.saving')
    : status.state === 'dirty' ? t('project.dirty')
    : status.state === 'saved' && status.at ? t('project.saved', { when: ago(status.at, t) })
    : status.state === 'error' ? t('project.failed')
    : t('project.notSaved');

  const saveToFile = async () => {
    const { blob, filename } = await exportProjectFile();
    if (window.drawflow?.saveFile) {
      // desktop: a real save dialog instead of a browser download
      await window.drawflow.saveFile(filename, await blob.text());
      setOpen(false);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setOpen(false);
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const p = await importProjectFile(file);
      if (p.length) setProblems(p);
    } catch (e) {
      alert(e instanceof Error ? e.message : t('project.cantOpen'));
    }
    setOpen(false);
  };

  const fresh = () => {
    const s = useStore.getState();
    setOpen(false);
    if (s.elements.length > 0 || s.audioClips.length > 0) { setConfirmNew(true); return; }
    void newProject();
  };

  // the desktop app's native File menu runs the same actions as this dropdown
  useEffect(() => window.drawflow?.onMenu?.((msg) => {
    switch (msg.action) {
      case 'new-project': fresh(); break;
      case 'templates': setProjects('templates'); break;
      case 'projects': setProjects('projects'); break;
      case 'save-now': void saveNow(); break;
      case 'save-version': setPrompt('version'); break;
      case 'save-template': setPrompt('template'); break;
      case 'save-file': void saveToFile(); break;
      case 'export': emitShortcut('open-export'); break;
      case 'open-file':
        if (msg.text) void openFile(new File([msg.text], msg.name ?? 'project.drawflow.json', { type: 'application/json' }));
        break;
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const submitPrompt = async (name: string) => {
    const s = useStore.getState();
    if (prompt === 'version') await saveVersion(name);
    else if (prompt === 'template') await saveTemplate(name, '', 'project', s.elements);
    else if (prompt === 'scene') {
      const sceneId = s.elements.find((e) => e.id === s.selectedId)?.sceneId ?? scenes[scenes.length - 1]?.id;
      const members = sceneId ? s.elements.filter((e) => e.sceneId === sceneId) : s.elements;
      await saveTemplate(name, '', 'scene', members);
    }
    setPrompt(null);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="df-ui-anim flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-panel px-3 text-[12px] text-t2 transition-colors hover:bg-hov hover:text-t1"
        onClick={() => setOpen((o) => !o)}
        title={t('project.buttonHint')}
      >
        {status.state === 'saving' ? <Loader2 size={13} className="animate-spin" />
          : status.state === 'saved' ? <Check size={13} className="text-accent" />
          : status.state === 'error' ? <CloudOff size={13} className="text-red-500" />
          : <Save size={13} />}
        {label}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-50 w-72 overflow-hidden rounded-xl border border-line bg-panel py-1 shadow-[0_12px_40px_rgba(25,35,55,0.18)]">
          <MenuItem icon={<FolderOpen size={14} />} label={t('project.projects')} hint={t('project.projectsHint')} onClick={() => { setProjects('projects'); setOpen(false); }} />
          <MenuItem icon={<FilePlus2 size={14} />} label={t('project.new')} hint={t('project.newHint')} onClick={fresh} />
          <MenuItem icon={<LayoutTemplate size={14} />} label={t('project.fromTemplate')} onClick={() => { setProjects('templates'); setOpen(false); }} />
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<Save size={14} />} label={t('project.checkpoint')} hint={t('project.checkpointHint')} onClick={() => { void saveNow(); setOpen(false); }} />
          <MenuItem icon={<History size={14} />} label={t('project.version')} hint={t('project.versionHint')} onClick={() => { setPrompt('version'); setOpen(false); }} />
          <MenuItem icon={<LayoutTemplate size={14} />} label={t('project.asTemplate')} onClick={() => { setPrompt('template'); setOpen(false); }} />
          <MenuItem icon={<LayoutTemplate size={14} />} label={scenes.length ? t('project.sceneTemplate') : t('project.selectionTemplate')} hint={scenes.length ? t('project.sceneTemplateHint') : t('project.selectionTemplateHint')} onClick={() => { setPrompt('scene'); setOpen(false); }} />
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<FolderOpen size={14} />} label={t('project.toFile')} hint={t('project.toFileHint')} onClick={() => void saveToFile()} />
          <MenuItem icon={<FolderOpen size={14} />} label={t('project.openFile')} hint={t('project.openFileHint')} onClick={() => fileRef.current?.click()} />
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}
      {confirmNew && (
        <ConfirmDialog
          title={t('project.confirmNewTitle')}
          message={t('project.confirmNewMessage')}
          confirmLabel={t('project.new')}
          cancelLabel={t('project.keepWorking')}
          onConfirm={() => { setConfirmNew(false); void newProject(); }}
          onCancel={() => setConfirmNew(false)}
        />
      )}
      {projects && <ProjectsDialog initialTab={projects} onClose={() => setProjects(null)} />}
      {prompt && (
        <NamePrompt
          title={prompt === 'version' ? t('project.versionTitle') : prompt === 'template' ? t('project.templateTitle') : t('project.sceneTemplateTitle')}
          placeholder={prompt === 'version' ? t('project.versionPlaceholder') : t('project.templatePlaceholder')}
          onSubmit={(n) => void submitPrompt(n)}
          onCancel={() => setPrompt(null)}
        />
      )}
      {problems && (
        <ConfirmDialog
          title={t('project.fixedTitle')}
          message={`${t('project.fixedMessage')}\n• ${problems.slice(0, 6).join('\n• ')}${problems.length > 6 ? `\n${t('project.andMore', { count: problems.length - 6 })}` : ''}`}
          confirmLabel={t('common.ok')}
          cancelLabel={t('common.close')}
          onConfirm={() => setProblems(null)}
          onCancel={() => setProblems(null)}
        />
      )}
    </div>
  );
}

function MenuItem({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-hov" onClick={onClick}>
      <span className="mt-0.5 text-t2">{icon}</span>
      <span className="flex flex-col">
        <span className="text-[12.5px] text-t1">{label}</span>
        {hint && <span className="text-[10.5px] text-t3">{hint}</span>}
      </span>
    </button>
  );
}
