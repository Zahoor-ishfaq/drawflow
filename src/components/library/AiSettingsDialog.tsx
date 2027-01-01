import { Fragment, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { explainAiError } from '../../lib/ai/errors';
import { Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import {
  HAS_FREE_TIER, KEY_HELP, PROVIDER_LABELS, getAiSettings, imageReady, textReady, updateAiSettings, useAiSettings,
  type ImageProvider, type LocalVoiceSettings, type Plan, type TextProvider,
} from '../../lib/ai/settings';
import { bareModel, isFreeTierModel, isGeminiImageModel, listModels, probeModel, rankForPlan, type ModelInfo } from '../../lib/ai/providers';
import { useLocalVoice } from '../../store/localVoiceStore';
import { LOCAL_APPS } from '../dialogs/LocalVoiceGuide';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';

const PROVIDERS: TextProvider[] = ['groq', 'gemini', 'anthropic', 'openai'];
const useAiSettingsSnapshot = () => getAiSettings();

function ProviderRow({ id }: { id: TextProvider }) {
  const s = useAiSettings();
  const [show, setShow] = useState(false);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [busy, setBusy] = useState<false | 'list' | 'check'>(false);
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState<string | null>(null); // model id that answered
  const { t } = useTranslation();
  const key = s.keys[id];
  const model = s.textModel[id];
  const active = s.textProvider === id;
  const plan = s.plan[id];
  const setPlan = (p: Plan) => updateAiSettings({ plan: { ...s.plan, [id]: p } });
  // on a free key only free-tier models are offered
  const visible = models ? (plan === 'free' ? models.filter((m) => isFreeTierModel(id, m.id)) : models) : null;

  /** Ask the model to answer once; on failure walk down the ranked list until one does. */
  const verify = async (list: ModelInfo[], first: string) => {
    setBusy('check');
    setError(null);
    const ranked = rankForPlan(id, list.map((m) => m.id), plan);
    const candidates = [first, ...ranked.filter((m) => m !== first)].slice(0, 5);
    let lastErr: unknown = null;
    for (const cand of candidates) {
      try {
        await probeModel(id, key, cand);
        updateAiSettings({ textModel: { ...useAiSettingsSnapshot().textModel, [id]: cand } });
        setVerified(cand);
        setBusy(false);
        if (cand !== first) setError(null);
        return;
      } catch (e) {
        lastErr = e;
        const why = explainAiError(e, id, 'text');
        // a bad key or no credit won't get better with another model
        if (why.kind === 'key' || why.kind === 'credit' || why.kind === 'network') break;
      }
    }
    setVerified(null);
    const why = explainAiError(lastErr, id, 'text');
    setError(`${why.title}. ${why.steps[0] ?? ''}`);
    setBusy(false);
  };

  const fetchModels = async () => {
    setBusy('list');
    setError(null);
    setVerified(null);
    try {
      const list = await listModels(id, key);
      setModels(list);
      const ranked = rankForPlan(id, list.map((m) => m.id), plan);
      const keep = model && ranked.includes(bareModel(model)) ? bareModel(model) : ranked[0] ?? '';
      if (!keep) { setError(plan === 'free' ? t('ai.set.noneFree') : t('ai.set.noChat')); setBusy(false); return; }
      if (id === 'gemini') {
        const img = pickImageModel(list);
        if (img && !s.imageModel.gemini) updateAiSettings({ imageModel: { ...s.imageModel, gemini: img } });
      }
      await verify(list, keep);
    } catch (e) {
      // inside the settings dialog the explanation goes inline (the dialog is already the place to fix it)
      const why = explainAiError(e, id);
      setError(`${why.title}. ${why.steps[0] ?? ''}`);
      setBusy(false);
    }
  };

  const choose = (next: string) => {
    updateAiSettings({ textModel: { ...s.textModel, [id]: next } });
    setVerified(null);
    if (models && next) void verify(models, next);
  };

  return (
    <div className={'rounded-xl border p-3 ' + (active ? 'border-accent bg-accent-weak/40' : 'border-line')}>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-[13px] font-medium">
          <input type="radio" name="textProvider" className="accent-[#0d9d97]" checked={active} onChange={() => updateAiSettings({ textProvider: id })} />
          {PROVIDER_LABELS[id]}
        </label>
        <span className="text-[10.5px] text-t3">{KEY_HELP[id]}</span>
      </div>
      {HAS_FREE_TIER[id] && (
        <div className="mt-2 flex items-center gap-2">
          <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.plan')}</span>
          <Segmented<Plan> className="w-[200px]" value={plan} onChange={(p) => { setPlan(p); setVerified(null); }} options={[{ value: 'free', label: t('ai.set.free') }, { value: 'paid', label: t('ai.set.paid') }]} />
          <span className="text-[10.5px] text-t3">{plan === 'free' ? t('ai.set.freeHint') : t('ai.set.paidHint')}</span>
        </div>
      )}
      <div className="mt-2 flex gap-1.5">
        <input
          type={show ? 'text' : 'password'}
          className="df-input"
          placeholder={t('ai.set.apiKey')}
          value={key}
          autoComplete="off"
          onChange={(e) => updateAiSettings({ keys: { ...s.keys, [id]: e.target.value.trim() } })}
        />
        <IconButton label={show ? t('ai.set.hideKey') : t('ai.set.showKey')} onClick={() => setShow((v) => !v)}>
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </IconButton>
        <Button variant="secondary" onClick={() => void fetchModels()} disabled={!key || !!busy} title={t('ai.set.modelsHint')}>
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy === 'check' ? t('ai.set.checking') : t('ai.set.models')}
        </Button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.model')}</span>
        {visible ? (
          <select className="df-input" value={bareModel(model)} onChange={(e) => choose(e.target.value)}>
            <option value="">{t('ai.set.choose')}</option>
            {visible.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            {model && !visible.some((m) => m.id === bareModel(model)) && <option value={bareModel(model)}>{t('ai.set.notOnPlan', { model: bareModel(model) })}</option>}
          </select>
        ) : (
          <input
            type="text"
            className="df-input"
            placeholder={t('ai.set.typeModel')}
            value={model}
            onChange={(e) => updateAiSettings({ textModel: { ...s.textModel, [id]: bareModel(e.target.value) } })}
          />
        )}
      </div>
      {verified && verified === bareModel(model) && !error && (
        <div className="mt-1.5 text-[11.5px] text-accent">{t('ai.set.answers', { model: verified })}{visible && models && visible.length < models.length ? t('ai.set.hidden', { count: models.length - visible.length }) : ''}</div>
      )}
      {id === 'gemini' && (
        <div className="mt-2 flex items-center gap-2">
          <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.images')}</span>
          {models ? (
            <select className="df-input" value={s.imageModel.gemini} onChange={(e) => updateAiSettings({ imageModel: { ...s.imageModel, gemini: e.target.value } })}>
              <option value="">{t('ai.set.chooseImage')}</option>
              {models.filter((m) => isGeminiImageModel(m.id)).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          ) : (
            <input type="text" className="df-input" placeholder={t('ai.set.example', { model: 'gemini-2.5-flash-image' })} value={s.imageModel.gemini}
              onChange={(e) => updateAiSettings({ imageModel: { ...s.imageModel, gemini: e.target.value.trim() } })} />
          )}
        </div>
      )}
      {id === 'openai' && (
        <div className="mt-2 flex items-center gap-2">
          <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.images')}</span>
          <input type="text" className="df-input" placeholder="gpt-image-1" value={s.imageModel.openai}
            onChange={(e) => updateAiSettings({ imageModel: { ...s.imageModel, openai: e.target.value.trim() } })} />
        </div>
      )}
      {error && <div className="mt-1.5 text-[11.5px] text-red-500">{error}</div>}
    </div>
  );
}

/** Prefer a released image model; preview ones often have no free allowance. */
function pickImageModel(list: ModelInfo[]): string {
  const imgs = list.filter((m) => isGeminiImageModel(m.id));
  for (const re of [/^gemini-2\.5-flash-image$/, /flash-image$/, /image(?!.*preview)/, /image/]) {
    const hit = imgs.find((m) => re.test(m.id));
    if (hit) return hit.id;
  }
  return '';
}

const LOCAL_PRESETS = LOCAL_APPS.map((a) => ({ label: a.name, url: a.url }));

/** A voice app on this computer (VoiceStudio, qwentts.cpp…): offline narration, cloned voices, no key. */
function LocalVoiceRow() {
  const s = useAiSettings();
  const lv = s.localVoice;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const { t } = useTranslation();
  const set = (patch: Partial<LocalVoiceSettings>) => updateAiSettings({ localVoice: { ...getAiSettings().localVoice, ...patch } });

  /** Reach the app and fetch its voice list (which also proves it is there). */
  const test = async () => {
    setBusy(true);
    setNote(null);
    const ok = await useLocalVoice.getState().check();
    const { status, message } = useLocalVoice.getState();
    const count = getAiSettings().localVoice.voices.length;
    if (ok) {
      setNote(count
        ? { ok: true, text: t('ai.set.local.connectedVoices', { count }) }
        : { ok: true, text: t('ai.set.local.connectedNoList') });
    } else {
      setNote({ ok: false, text: status === 'error' && message ? `${message}.` : t('ai.set.local.noAnswer') });
    }
    setBusy(false);
  };

  return (
    <div className={'rounded-xl border p-3 ' + (lv.enabled ? 'border-accent bg-accent-weak/40' : 'border-line')}>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-[13px] font-medium">
          <input type="checkbox" className="accent-[#0d9d97]" checked={lv.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          {t('ai.set.local.title')}
        </label>
        <span className="text-[10.5px] text-t3">{t('ai.set.local.narrationOnly')}</span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-t3">
        {t('ai.set.local.intro')}{' '}
        <button type="button" className="text-accent hover:underline" onClick={() => useLocalVoice.getState().openGuide()}>{t('ai.set.local.help')}</button>
      </p>
      {lv.enabled && (
        <>
          <div className="mt-2 flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.local.address')}</span>
            <input type="text" className="df-input" placeholder="http://127.0.0.1:3900/v1" value={lv.url} onChange={(e) => set({ url: e.target.value.trim() })} />
            <Button variant="secondary" onClick={() => void test()} disabled={!lv.url || busy} title={t('ai.set.local.testHint')}>
              <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? t('ai.set.local.testing') : t('ai.set.local.test')}
            </Button>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-16">
            {LOCAL_PRESETS.map((p) => (
              <button key={p.label} type="button" className="rounded-full border border-line px-2 py-0.5 text-[10.5px] text-t2 hover:border-accent hover:text-accent"
                onClick={() => { set({ url: p.url, voices: [] }); setNote(null); }}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.local.voices')}</span>
            <input type="text" className="df-input" placeholder={lv.voices.length ? t('ai.set.local.moreVoices', { count: lv.voices.length }) : t('ai.set.local.typeVoices')}
              value={lv.extraVoices} onChange={(e) => set({ extraVoices: e.target.value })} />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.local.model')}</span>
            <input type="text" className="df-input" placeholder={t('ai.set.local.modelHint')} value={lv.model} onChange={(e) => set({ model: e.target.value.trim() })} />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11.5px] text-t2">{t('ai.set.local.key')}</span>
            <input type="password" className="df-input" placeholder={t('ai.set.local.keyHint')} autoComplete="off" value={lv.key} onChange={(e) => set({ key: e.target.value.trim() })} />
          </div>
          {note && <div className={'mt-1.5 text-[11.5px] ' + (note.ok ? 'text-accent' : 'text-red-500')}>{note.text}</div>}
        </>
      )}
    </div>
  );
}

const SHORT: Record<TextProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI', groq: 'Groq', gemini: 'Gemini' };

/** Which provider each job goes to — the thing people most often get wrong. */
function WhoDoesWhat() {
  const s = useAiSettings();
  const { t } = useTranslation();
  const voices = (['openai', 'groq', 'gemini'] as TextProvider[]).filter((p) => s.keys[p]).map((p) => SHORT[p]);
  if (s.localVoice.enabled && s.localVoice.url) voices.push(t('ai.set.who.localApp'));
  const rows: [string, string, boolean][] = [
    [t('ai.set.who.text'), textReady(s) ? `${SHORT[s.textProvider]} · ${s.textModel[s.textProvider]}` : t('ai.set.who.addKey', { provider: SHORT[s.textProvider] }), textReady(s)],
    [t('ai.set.who.pictures'), imageReady(s) ? `${SHORT[s.imageProvider]} · ${s.imageModel[s.imageProvider]}` : t('ai.set.who.needsImage', { provider: SHORT[s.imageProvider] }), imageReady(s)],
    [t('ai.set.who.voice'), voices.length ? voices.join(', ') : t('ai.set.who.addVoiceKey'), voices.length > 0],
  ];
  return (
    <div className="rounded-xl bg-panel2 px-3 py-2.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-t3">{t('ai.set.who.title')}</div>
      <div className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {rows.map(([job, who, ok]) => (
          <Fragment key={job}>
            <span className="text-t2">{job}</span>
            <span className={ok ? 'text-t1' : 'text-amber-600'}>{who}</span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export function AiSettingsDialog({ onClose }: { onClose: () => void }) {
  const s = useAiSettings();
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#101623]/45" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[88vh] w-[560px] flex-col rounded-2xl border border-line bg-panel shadow-[0_20px_60px_rgba(15,25,45,0.3)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line pr-2.5 pl-4">
          <span className="text-[15px] font-semibold">{t('ai.set.title')}</span>
          <IconButton label={t('common.close')} onClick={onClose}><X size={15} /></IconButton>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto p-4">
          <p className="text-[12px] leading-relaxed text-t2">
            <Trans i18nKey="ai.set.intro" components={{ b: <b /> }} />
          </p>
          <WhoDoesWhat />
          {PROVIDERS.map((id) => <ProviderRow key={id} id={id} />)}
          <div className="rounded-xl border border-line p-3">
            <div className="text-[13px] font-medium">{t('ai.set.pictures')}</div>
            <div className="mt-2 flex gap-4">
              {(['gemini', 'openai'] as ImageProvider[]).map((p) => (
                <label key={p} className="flex items-center gap-2 text-[12.5px]">
                  <input type="radio" name="imageProvider" className="accent-[#0d9d97]" checked={s.imageProvider === p} onChange={() => updateAiSettings({ imageProvider: p })} />
                  {p === 'gemini' ? t('ai.set.geminiFree') : t('ai.set.openaiPaid')}
                </label>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-t3">{t('ai.set.doodleNoKey')}</p>
          </div>
          <LocalVoiceRow />
        </div>
      </div>
    </div>
  );
}
