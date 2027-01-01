import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Copy, FilePlus2, FolderOpen, History, LayoutTemplate, Trash2, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import {
  deleteProject, deleteTemplate, duplicateProject, insertSceneTemplate, listProjects, listTemplates, listVersions,
  newProject, openProject, restoreVersion, useCurrentProjectId, type ProjectSummary, type SavedTemplate, type SavedVersion,
} from '../../lib/persistence';
import { TEMPLATES, buildTemplate, type TemplateDef } from '../../assets/templates';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { ConfirmDialog } from '../ui/ConfirmDialog';

type Tab = 'projects' | 'templates' | 'versions';

function when(ts: number, t: TFunction, lang: string): string {
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? t('dlg.projects.today', { time }) : d.toLocaleDateString(lang, { day: 'numeric', month: 'short' }) + ' ' + time;
}

function Thumb({ src, label }: { src?: string; label: string }) {
  return (
    <div className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-artboard">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" draggable={false} /> : <span className="text-[11px] text-t3">{label}</span>}
    </div>
  );
}

export function ProjectsDialog({ onClose, initialTab = 'projects' }: { onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [versions, setVersions] = useState<SavedVersion[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'project' | 'template' | 'version'; id: string; name: string } | null>(null);
  const currentId = useCurrentProjectId();
  const elementCount = useStore((s) => s.elements.length);
  const { t, i18n } = useTranslation();
  const at = (ts: number) => when(ts, t, i18n.language);
  const tplName = (d: TemplateDef) => t(`dlg.tpl.${d.id}.name` as 'dlg.tpl.explainer.name', { defaultValue: d.name });
  const tplDesc = (d: TemplateDef) => t(`dlg.tpl.${d.id}.desc` as 'dlg.tpl.explainer.desc', { defaultValue: d.description });

  const refresh = async () => {
    setProjects(await listProjects());
    setTemplates(await listTemplates());
    setVersions(await listVersions(currentId));
  };
  useEffect(() => { void refresh(); }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const startTemplate = async (t: TemplateDef) => {
    setBusy(t.id);
    try {
      const built = await buildTemplate(t);
      await newProject(built, tplName(t));
      onClose();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101623]/45" onMouseDown={onClose}>
      <div
        className="flex max-h-[86vh] w-[820px] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_20px_60px_rgba(15,25,45,0.3)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line pr-2.5 pl-4">
          <span className="text-[15px] font-semibold">{t('dlg.projects.title')}</span>
          <div className="w-[360px]">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[{ value: 'projects', label: t('dlg.projects.mine') }, { value: 'templates', label: t('dlg.projects.templates') }, { value: 'versions', label: t('dlg.projects.versions') }]}
            />
          </div>
          <IconButton label={t('common.close')} onClick={onClose}><X size={15} /></IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'projects' && (
            <>
              <div className="mb-3 flex items-center gap-2">
                <Button variant="primary" onClick={() => { void newProject().then(onClose); }}>
                  <FilePlus2 size={14} /> {t('dlg.projects.newBlank')}
                </Button>
                <Button variant="secondary" onClick={() => setTab('templates')}>
                  <LayoutTemplate size={14} /> {t('dlg.projects.fromTemplate')}
                </Button>
                <span className="text-[11.5px] text-t3">{t('dlg.projects.liveHere')}</span>
              </div>
              {projects.length === 0 ? (
                <p className="text-[12.5px] text-t3">{t('dlg.projects.none')}</p>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  {projects.map((p) => (
                    <div key={p.id} className={'group flex flex-col gap-1.5 rounded-xl border p-2 ' + (p.id === currentId ? 'border-accent bg-accent-weak/40' : 'border-line hover:border-[#b9c2cf]')}>
                      <button type="button" className="text-left" onClick={() => { void openProject(p.id).then(onClose); }} title={t('dlg.projects.open')}>
                        <Thumb src={p.thumbnail} label={p.elementCount ? t('dlg.projects.noPreview') : t('dlg.projects.empty')} />
                        <div className="mt-1.5 truncate text-[12.5px] font-medium text-t1">{p.name}{p.id === currentId ? t('dlg.projects.isOpen') : ''}</div>
                        <div className="text-[10.5px] text-t3">{t('dlg.projects.elements', { count: p.elementCount })} · {t('dlg.projects.seconds', { s: p.duration.toFixed(0) })} · {at(p.savedAt)}</div>
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
                        <IconButton label={t('dlg.projects.duplicate')} className="!h-6 !w-6" onClick={() => { void duplicateProject(p.id).then(refresh); }}><Copy size={12} /></IconButton>
                        <IconButton label={t('dlg.delete')} className="!h-6 !w-6 hover:!bg-red-50 hover:!text-red-500" onClick={() => setConfirm({ kind: 'project', id: p.id, name: p.name })}><Trash2 size={12} /></IconButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'templates' && (
            <>
              <div className="mb-2 text-[11px] font-medium tracking-wide text-t3 uppercase">{t('dlg.projects.builtIn')}</div>
              <div className="grid grid-cols-4 gap-3">
                {TEMPLATES.map((tpl) => (
                  <button key={tpl.id} type="button" className="flex flex-col gap-1.5 rounded-xl border border-line p-2 text-left hover:border-accent disabled:opacity-60" disabled={!!busy} onClick={() => void startTemplate(tpl)}>
                    <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-line bg-artboard text-[24px]">
                      {busy === tpl.id ? <span className="text-[12px] text-t3">{t('dlg.projects.building')}</span> : <LayoutTemplate size={26} className="text-accent" />}
                    </div>
                    <div className="truncate text-[12.5px] font-medium text-t1">{tplName(tpl)}</div>
                    <div className="line-clamp-2 text-[10.5px] leading-snug text-t3">{tplDesc(tpl)}</div>
                    <div className="text-[10.5px] text-t3">{t('dlg.projects.scenes', { s: tpl.seconds, count: tpl.scenes.length })}</div>
                  </button>
                ))}
              </div>
              <div className="mt-4 mb-2 text-[11px] font-medium tracking-wide text-t3 uppercase">{t('dlg.projects.yours')}</div>
              {templates.length === 0 ? (
                <p className="text-[12px] text-t3">{t('dlg.projects.noYours')}</p>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  {templates.map((tpl) => (
                    <div key={tpl.id} className="group flex flex-col gap-1.5 rounded-xl border border-line p-2 hover:border-[#b9c2cf]">
                      <button
                        type="button"
                        className="text-left"
                        title={tpl.kind === 'scene' ? t('dlg.projects.addScene') : t('dlg.projects.startFrom')}
                        onClick={() => {
                          if (tpl.kind === 'scene') { insertSceneTemplate(tpl); onClose(); }
                          else void newProject({ project: tpl.project, elements: tpl.elements }, tpl.name).then(onClose);
                        }}
                      >
                        <Thumb src={tpl.thumbnail} label={t('dlg.projects.template')} />
                        <div className="mt-1.5 truncate text-[12.5px] font-medium text-t1">{tpl.name}</div>
                        <div className="text-[10.5px] text-t3">{tpl.kind === 'scene' ? t('dlg.projects.sceneKind') : t('dlg.projects.projectKind')} · {t('dlg.projects.elements', { count: tpl.elements.length })}</div>
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
                        <IconButton label={t('dlg.projects.deleteTemplate')} className="!h-6 !w-6 hover:!bg-red-50 hover:!text-red-500" onClick={() => setConfirm({ kind: 'template', id: tpl.id, name: tpl.name })}><Trash2 size={12} /></IconButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'versions' && (
            <>
              <p className="mb-3 text-[12px] text-t3">
                <History size={12} className="mr-1 inline" />
                {t('dlg.projects.versionsHint')}
              </p>
              {versions.length === 0 ? (
                <p className="text-[12.5px] text-t3">{elementCount ? t('dlg.projects.noVersions') : t('dlg.projects.nothing')}</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {versions.map((v) => (
                    <div key={v.id} className="flex items-center gap-3 rounded-xl border border-line p-2">
                      <div className="w-[120px] shrink-0"><Thumb src={v.thumbnail} label="—" /></div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium text-t1">{v.label} · {at(v.savedAt)}</div>
                        <div className="text-[11px] text-t3">{t('dlg.projects.elements', { count: v.elements.length })} · {t('dlg.projects.seconds', { s: v.project.duration.toFixed(0) })} · {v.project.name}</div>
                      </div>
                      <Button variant="secondary" onClick={() => { void restoreVersion(v.id).then(onClose); }}>{t('dlg.projects.restore')}</Button>
                      <IconButton label={t('dlg.projects.deleteVersion')} className="hover:!bg-red-50 hover:!text-red-500" onClick={() => setConfirm({ kind: 'version', id: v.id, name: v.label })}><Trash2 size={13} /></IconButton>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex h-10 shrink-0 items-center gap-2 border-t border-line px-4 text-[11px] text-t3">
          <FolderOpen size={12} /> {t('dlg.projects.files')}
        </div>
      </div>
      {confirm && (
        <ConfirmDialog
          title={t('dlg.projects.deleteName', { name: confirm.name })}
          message={confirm.kind === 'project' ? t('dlg.projects.deleteProject') : t('dlg.projects.cannotUndo')}
          confirmLabel={t('dlg.delete')}
          danger
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            const run = c.kind === 'project' ? deleteProject(c.id) : c.kind === 'template' ? deleteTemplate(c.id) : import('../../lib/db').then(({ dbTx }) => dbTx('versions', 'readwrite', (s) => s.delete(c.id)));
            void run.then(refresh);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
