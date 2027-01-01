import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, Circle, Image as ImageIcon, Loader2, Play, RotateCcw, Settings, Sparkles, Square, Upload, Wand2 } from 'lucide-react';
import { useAiSettings, imageReady, textReady, PROVIDER_LABELS, type ImageProvider } from '../../lib/ai/settings';
import { plan, type Proposal } from '../../lib/ai/planner';
import { planScript, buildScript, narratePlan, releaseTakes, type NarrationTake, type ScriptPlan } from '../../lib/ai/script';
import { isLocalNotSetUp, SPEECH_LABELS, speechProviders, voicesFor, type SpeechProvider } from '../../lib/ai/speech';
import { useLocalVoice } from '../../store/localVoiceStore';
import { useBuiltInVoice } from '../../store/builtInVoiceStore';
import { generateImage } from '../../lib/ai/providers';
import { sketchFromImage, type SketchResult } from '../../lib/sketch';
import { loadRasterImage, isRasterFile } from '../../lib/images';
import { addImageElement, addImportedSvg, addLibraryIllustration, addSketchElement, addTextSized } from '../../lib/addElements';
import { useGallery } from '../../lib/gallery';
import { AiSettingsDialog } from './AiSettingsDialog';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Segmented } from '../ui/Segmented';
import { reportAiError } from '../../store/problemStore';
import { Slider } from '../ui/Slider';
import { Field } from '../ui/Field';

type Tab = 'create' | 'photo' | 'script';
type PhotoStyle = 'doodle' | 'cartoon';

function svgDataUrl(svg: string): string {
  // browsers need the namespace to render an SVG as an image; models often omit it
  const withNs = /<svg[^>]*xmlns=/.test(svg) ? svg : svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withNs)}`;
}

function splitDataUrl(url: string): { mime: string; base64: string } {
  const m = url.match(/^data:([^;]+);base64,(.*)$/);
  return m ? { mime: m[1], base64: m[2] } : { mime: 'image/png', base64: '' };
}

const IMAGE_NAMES: Record<ImageProvider, string> = { gemini: 'Gemini', openai: 'OpenAI' };

const CARTOON_PROMPT =
  'Redraw this photo as a clean whiteboard-style cartoon illustration: bold black outlines, simple flat colours, ' +
  'no shading, no background (plain white), no text. Keep the subject recognisable and centred.';

// ---------------------------------------------------------------------------

function CreateTab({ onAdded }: { onAdded?: () => void }) {
  const s = useAiSettings();
  const ready = textReady(s);
  const canImage = imageReady(s);
  const [prompt, setPrompt] = useState('');
  const [asPicture, setAsPicture] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [picture, setPicture] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const { t } = useTranslation();

  const run = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError(null);
    setProposals([]);
    setPicture(null);
    try {
      if (asPicture) {
        const img = await generateImage(s.imageProvider, s.keys[s.imageProvider], s.imageModel[s.imageProvider],
          `${prompt.trim()} — whiteboard illustration style, clean black outlines, flat colours, plain white background, no text`);
        setPicture(`data:${img.mime};base64,${img.base64}`);
      } else {
        setProposals(await plan(prompt.trim()));
      }
    } catch (e) {
      setError(reportAiError(e, asPicture ? s.imageProvider : s.textProvider, asPicture ? 'image' : 'text').title);
    } finally {
      setBusy(false);
    }
  };

  const addProposal = async (p: Proposal) => {
    if (p.kind === 'text') await addTextSized(p.text, p.size);
    else if (p.kind === 'svg') addImportedSvg(p.svg, p.label);
    else await addLibraryIllustration(p.options[picked[p.id] ?? 0]);
  };

  const addAll = async () => {
    for (const p of proposals) await addProposal(p);
    onAdded?.();
  };

  return (
    <div className="flex flex-col gap-3">
      <textarea
        className="df-input min-h-[72px] resize-y"
        placeholder={asPicture ? t('ai.create.describePicture') : t('ai.create.whatOnBoard')}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void run(); }}
      />
      <label className="flex items-center gap-2 text-[12px] text-t2">
        <input type="checkbox" className="accent-[#0d9d97]" checked={asPicture} onChange={(e) => setAsPicture(e.target.checked)} />
        {t('ai.create.asPicture')}
      </label>
      {asPicture && (
        <p className="-mt-1.5 pl-6 text-[10.5px] text-t3">
          {imageReady(s) ? t('ai.create.picturesVia', { provider: IMAGE_NAMES[s.imageProvider], model: s.imageModel[s.imageProvider] }) : t('ai.create.picturesNeed')}
        </p>
      )}
      <Button variant="primary" className="justify-center" onClick={() => void run()} disabled={busy || !prompt.trim() || (asPicture ? !canImage : !ready)}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
        {busy ? t('ai.create.thinking') : asPicture ? t('ai.create.generatePicture') : t('ai.create.createElements')}
      </Button>
      {!ready && !asPicture && (
        <p className="text-[11.5px] text-t3">{t('ai.create.needKey')}</p>
      )}
      {asPicture && !canImage && (
        <p className="text-[11.5px] text-t3">{t('ai.create.picturesNeedSet')}</p>
      )}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-[12px] text-red-600">{error}</div>}

      {picture && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel2 p-2">
          <img src={picture} alt="" className="max-h-56 w-full rounded-lg bg-white object-contain" />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" className="justify-center" onClick={async () => {
              const img = await loadRasterImage(await (await fetch(picture)).blob());
              addImageElement(img, prompt.slice(0, 24)); onAdded?.();
            }}>{t('ai.create.addPicture')}</Button>
            <Button variant="secondary" className="justify-center" onClick={async () => {
              const sk = await sketchFromImage(picture, { detail: 1.0, lines: 0.45 });
              addSketchElement(sk, prompt.slice(0, 24)); onAdded?.();
            }}>{t('ai.create.drawable')}</Button>
          </div>
        </div>
      )}

      {proposals.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-t2">{t('ai.create.suggested')}</span>
            <Button variant="secondary" onClick={() => void addAll()}>{t('ai.create.addAll')}</Button>
          </div>
          {proposals.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-xl border border-line bg-panel2 p-2">
              <div className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white">
                {p.kind === 'text' && (
                  <span className="px-1 text-center text-[12px] leading-tight" style={{ fontFamily: 'Caveat, cursive', fontSize: p.size === 'title' ? 18 : p.size === 'small' ? 12 : 15 }}>{p.text}</span>
                )}
                {p.kind === 'svg' && <img src={svgDataUrl(p.svg)} alt="" className="h-12 w-12 object-contain" />}
                {p.kind === 'library' && <img src={p.options[picked[p.id] ?? 0].src} alt="" className="h-12 w-12 object-contain" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{p.kind === 'text' ? t('ai.create.text') : p.label}</div>
                <div className="text-[10.5px] text-t3">
                  {p.kind === 'text' ? t(`ai.create.sizeText.${p.size}`) : p.kind === 'svg' ? t('ai.create.drawnByModel') : t('ai.create.fromLibrary', { count: p.options.length })}
                </div>
                {p.kind === 'library' && p.options.length > 1 && (
                  <div className="mt-1 flex gap-1">
                    {p.options.map((o, i) => (
                      <button key={o.id} type="button" title={o.name}
                        className={'h-7 w-7 rounded-md border bg-white p-0.5 ' + ((picked[p.id] ?? 0) === i ? 'border-accent' : 'border-line')}
                        onClick={() => setPicked((m) => ({ ...m, [p.id]: i }))}>
                        <img src={o.src} alt="" className="h-full w-full object-contain" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <Button variant="secondary" onClick={() => void addProposal(p)}>{t('ai.create.add')}</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PhotoTab({ onAdded }: { onAdded?: () => void }) {
  const s = useAiSettings();
  const gallery = useGallery();
  const [src, setSrc] = useState<string | null>(null);
  const { t } = useTranslation();
  const [name, setName] = useState(() => t('ai.photo.name'));
  const [style, setStyle] = useState<PhotoStyle>('doodle');
  const [detail, setDetail] = useState(1.0);
  const [lines, setLines] = useState(0.4);
  const [sketch, setSketch] = useState<SketchResult | null>(null);
  const [cartoon, setCartoon] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef(0);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!isRasterFile(file)) { setError(t('ai.photo.chooseType')); return; }
    setError(null);
    const img = await loadRasterImage(file);
    setSrc(img.src);
    setName(file.name.replace(/\.[^.]+$/, ''));
    setCartoon(null);
  };

  // live doodle preview (debounced)
  useEffect(() => {
    if (!src || style !== 'doodle') return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setBusy(true);
      try { setSketch(await sketchFromImage(src, { detail, lines })); }
      catch (e) { setError(e instanceof Error ? e.message : t('ai.photo.cantSketch')); }
      finally { setBusy(false); }
    }, 150);
    return () => window.clearTimeout(timer.current);
  }, [src, style, detail, lines]);

  const makeCartoon = async () => {
    if (!src) return;
    setBusy(true);
    setError(null);
    try {
      const img = await generateImage(s.imageProvider, s.keys[s.imageProvider], s.imageModel[s.imageProvider], CARTOON_PROMPT, splitDataUrl(src));
      setCartoon(`data:${img.mime};base64,${img.base64}`);
    } catch (e) {
      setError(reportAiError(e, s.imageProvider, 'image').title);
    } finally {
      setBusy(false);
    }
  };

  const previewSvg = sketch
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sketch.width} ${sketch.height}"><rect width="100%" height="100%" fill="#fff"/>` +
      sketch.paths.map((d) => `<path d="${d}" fill="none" stroke="#111" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`).join('') + '</svg>'
    : null;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line text-[12.5px] text-t3 hover:border-accent hover:text-accent">
        <Upload size={15} />
        {src ? t('ai.photo.chooseOther') : t('ai.photo.choose')}
        <input type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {gallery.items.filter((g) => g.kind === 'image').length > 0 && !src && (
        <div className="flex gap-1.5 overflow-x-auto">
          {gallery.items.filter((g) => g.kind === 'image').map((g) => (
            <button key={g.id} type="button" title={g.name} className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-line bg-white hover:border-accent"
              onClick={() => { setSrc(g.data); setName(g.name); setCartoon(null); }}>
              <img src={g.data} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {src && (
        <>
          <Segmented<PhotoStyle>
            value={style}
            onChange={setStyle}
            options={[{ value: 'doodle', label: t('ai.photo.doodle') }, { value: 'cartoon', label: t('ai.photo.cartoon') }]}
          />
          <div className="grid grid-cols-2 gap-2">
            <img src={src} alt="" className="h-28 w-full rounded-lg border border-line bg-white object-contain" />
            <div className="relative flex h-28 items-center justify-center overflow-hidden rounded-lg border border-line bg-white">
              {style === 'doodle' && previewSvg && <img src={svgDataUrl(previewSvg)} alt="" className="h-full w-full object-contain" />}
              {style === 'cartoon' && cartoon && <img src={cartoon} alt="" className="h-full w-full object-contain" />}
              {style === 'cartoon' && !cartoon && !busy && <span className="px-2 text-center text-[11px] text-t3">{t('ai.photo.pressMake')}</span>}
              {busy && <Loader2 size={18} className="absolute animate-spin text-accent" />}
            </div>
          </div>

          {style === 'doodle' ? (
            <>
              <Field label={t('ai.photo.detail')}>
                <Slider value={detail} onChange={setDetail} min={0.5} max={2.5} step={0.05} precision={2} />
              </Field>
              <Field label={t('ai.photo.lines')}>
                <Slider value={lines} onChange={setLines} min={0} max={1} step={0.02} precision={2} />
              </Field>
              {sketch && <p className="tabular text-[11px] text-t3">{t('ai.photo.strokes', { count: sketch.strokeCount })}</p>}
              <Button variant="primary" className="justify-center" disabled={!sketch || busy} onClick={() => { if (sketch) { addSketchElement(sketch, name); onAdded?.(); } }}>
                <Wand2 size={14} /> {t('ai.photo.addDoodle')}
              </Button>
            </>
          ) : (
            <>
              {!imageReady(s) && <p className="text-[11.5px] text-t3">{t('ai.photo.cartoonsNeed')}</p>}
              <Button variant="primary" className="justify-center" disabled={busy || !imageReady(s)} onClick={() => void makeCartoon()}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {cartoon ? t('ai.photo.another') : t('ai.photo.make')}
              </Button>
              {cartoon && (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" className="justify-center" onClick={async () => {
                    const img = await loadRasterImage(await (await fetch(cartoon)).blob());
                    addImageElement(img, t('ai.photo.cartoonName', { name })); onAdded?.();
                  }}><ImageIcon size={13} /> {t('ai.create.addPicture')}</Button>
                  <Button variant="secondary" className="justify-center" onClick={async () => {
                    const sk = await sketchFromImage(cartoon, { detail: 1.0, lines: 0.45 });
                    addSketchElement(sk, t('ai.photo.cartoonName', { name })); onAdded?.();
                  }}><Wand2 size={13} /> {t('ai.create.drawable')}</Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-[12px] text-red-600">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Script → scribe: scenes, pictures, text, narration and timing from a script or topic. */
type ScriptStage = 'idle' | 'planning' | 'narrating' | 'ready' | 'adding';

/** Step list with a progress bar — what is happening right now. */
function Progress({ steps, active, detail, fraction }: { steps: string[]; active: number; detail?: string; fraction?: number }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel2 p-3">
      <ol className="flex flex-col gap-1.5">
        {steps.map((label, i) => {
          const state = i < active ? 'done' : i === active ? 'active' : 'todo';
          return (
            <li key={label} className={'flex items-start gap-2 text-[12.5px] ' + (state === 'todo' ? 'text-t3' : state === 'done' ? 'text-t2' : 'font-medium text-t1')}>
              <span className="mt-[3px] flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                {state === 'done' ? <Check size={13} className="text-accent" /> : state === 'active' ? <Loader2 size={13} className="animate-spin text-accent" /> : <Circle size={9} className="text-t3" />}
              </span>
              <span className="min-w-0 flex-1">
                {label}
                {state === 'active' && detail && <span className="mt-0.5 block truncate text-[11px] font-normal text-t2">{detail}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-line">
        {fraction === undefined
          ? <div className="df-indeterminate absolute inset-y-0 w-1/3 rounded-full bg-accent" />
          : <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(fraction * 100)}%` }} />}
      </div>
    </div>
  );
}

/** Play/stop one spoken take. */
function TakePlayer({ take }: { take: NarrationTake }) {
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLAudioElement | null>(null);
  const { t } = useTranslation();
  useEffect(() => () => { ref.current?.pause(); }, []);
  const toggle = () => {
    if (!ref.current) {
      ref.current = new Audio(take.url);
      ref.current.onended = () => setPlaying(false);
    }
    if (playing) {
      ref.current.pause();
      ref.current.currentTime = 0;
      setPlaying(false);
    } else {
      void ref.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };
  return (
    <button
      type="button"
      className={'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] tabular ' + (playing ? 'border-accent bg-accent-weak text-accent' : 'border-line bg-panel text-t2 hover:text-t1')}
      onClick={toggle}
      title={playing ? t('ai.script.stop') : t('ai.script.listen')}
    >
      {playing ? <Square size={10} /> : <Play size={10} />}
      {take.duration.toFixed(1)} s
    </button>
  );
}

function ScriptTab({ onAdded }: { onAdded?: () => void }) {
  const s = useAiSettings();
  const ready = textReady(s);
  const speech = speechProviders(s);
  const [prompt, setPrompt] = useState('');
  const [narrate, setNarrate] = useState(speech.length > 0);
  // the chosen provider only counts while it has a key — otherwise the first provider that does
  // (keys can be added after this panel mounted, so this is derived, not frozen in state)
  const [chosenProvider, setProvider] = useState<SpeechProvider | null>(null);
  const provider: SpeechProvider = chosenProvider && speech.includes(chosenProvider) ? chosenProvider : (speech[0] ?? 'openai');
  const [chosenVoice, setVoice] = useState<string | null>(null);
  const voices = voicesFor(provider, s);
  const voice = chosenVoice && voices.some((v) => v.id === chosenVoice) ? chosenVoice : voices[0].id;
  const [stage, setStage] = useState<ScriptStage>('idle');
  const [detail, setDetail] = useState<string | undefined>();
  const [fraction, setFraction] = useState<number | undefined>();
  const [plan, setPlan] = useState<ScriptPlan | null>(null);
  const [takes, setTakes] = useState<NarrationTake[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const willNarrate = narrate && speech.length > 0;
  const voiceDownload = useBuiltInVoice((st) => st.progress);
  const busy = stage === 'planning' || stage === 'narrating' || stage === 'adding';
  const { t } = useTranslation();

  // object URLs die with the component
  useEffect(() => () => releaseTakes(takes), [takes]);

  const reset = () => {
    releaseTakes(takes);
    setTakes([]);
    setPlan(null);
    setWarning(null);
    setDetail(undefined);
    setFraction(undefined);
    setStage('idle');
  };

  const generate = async () => {
    if (!prompt.trim() || busy) return;
    reset();
    setStage('planning');
    let planned: ScriptPlan;
    try {
      planned = await planScript(prompt.trim());
      setPlan(planned);
    } catch (e) {
      reportAiError(e, s.textProvider, 'text');
      setStage('idle');
      return;
    }
    if (willNarrate) {
      setStage('narrating');
      setFraction(0);
      try {
        const { takes: spoken, failed } = await narratePlan(planned, {
          provider, voice,
          onProgress: (msg, i, n) => { setDetail(msg); setFraction(n ? i / n : undefined); },
        });
        setTakes(spoken);
        if (failed.length) setWarning(t('ai.script.failedScenes', { count: failed.length, list: failed.map((f) => f.scene + 1).join(', ') }));
      } catch (e) {
        // the offline voice app isn't running: explain how to get it going rather than show an error
        if (provider === 'local' && isLocalNotSetUp(e)) { useLocalVoice.setState({ status: 'offline' }); useLocalVoice.getState().openGuide(); }
        else reportAiError(e, provider, 'voice');
        setWarning(t('ai.script.failed'));
      }
    }
    setDetail(undefined);
    setFraction(undefined);
    setStage('ready');
  };

  const add = async () => {
    if (!plan || busy) return;
    setStage('adding');
    setDetail(undefined);
    try {
      await buildScript(plan, { narration: takes, onProgress: setDetail });
      reset();
      onAdded?.();
    } catch (e) {
      reportAiError(e, s.textProvider, 'text');
      setStage('ready');
    }
  };

  const steps = willNarrate ? [t('ai.script.stepPlan'), t('ai.script.stepNarrate'), t('ai.script.stepReady')] : [t('ai.script.stepPlan'), t('ai.script.stepReady')];
  const activeStep = stage === 'planning' ? 0 : stage === 'narrating' ? 1 : steps.length - 1;
  const totalSpoken = takes.reduce((sum, tk) => sum + tk.duration, 0);

  return (
    <div className="flex flex-col gap-3">
      {stage === 'idle' ? (
        <>
          <Field label={t('ai.script.field')}>
            <textarea
              className="df-input min-h-[110px] resize-y"
              placeholder={t('ai.script.placeholder')}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </Field>
          {speech.length > 0 && (
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel2 p-2.5">
              <label className="flex items-center gap-2 text-[12px] text-t1">
                <input type="checkbox" checked={narrate} onChange={(e) => setNarrate(e.target.checked)} />
                {t('ai.script.addNarration')}
              </label>
              {narrate && (
                <div className="grid grid-cols-2 gap-2">
                  <select className="df-input !h-7 text-[12px]" value={provider} onChange={(e) => { const p = e.target.value as SpeechProvider; setProvider(p); setVoice(voicesFor(p, s)[0].id); }}>
                    {speech.map((p) => <option key={p} value={p}>{SPEECH_LABELS[p]}</option>)}
                  </select>
                  <select className="df-input !h-7 text-[12px]" value={voice} onChange={(e) => setVoice(e.target.value)}>
                    {voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}
          {!speech.includes('local') && !speech.includes('kokoro') && (
            <button type="button" className="self-start text-[11px] text-t3 hover:text-accent hover:underline" onClick={() => useLocalVoice.getState().openGuide()}>
              {t('ai.script.offlineVoice')}
            </button>
          )}
        </>
      ) : (
        // while working / reviewing, the request shrinks to a summary so the progress and result stay in view
        <div className="rounded-xl border border-line bg-panel2 px-3 py-2">
          <div className="line-clamp-2 text-[12px] leading-snug text-t1">“{prompt.trim()}”</div>
          <div className="mt-1 text-[10.5px] text-t3">
            {willNarrate ? t('ai.script.narration', { provider: SPEECH_LABELS[provider], voice: voices.find((v) => v.id === voice)?.label ?? voice }) : t('ai.script.noNarration')}
          </div>
        </div>
      )}

      {(stage === 'idle') && (
        <Button variant="primary" className="justify-center" disabled={!ready || !prompt.trim()} onClick={() => void generate()}>
          <Sparkles size={14} /> {willNarrate ? t('ai.script.generateBoth') : t('ai.script.generate')}
        </Button>
      )}
      {!ready && stage === 'idle' && <p className="text-[11.5px] text-t3">{t('ai.script.needKey')}</p>}

      {(stage === 'planning' || stage === 'narrating') && (
        <Progress
          steps={steps}
          active={activeStep}
          detail={stage === 'narrating' && provider === 'kokoro' && voiceDownload !== null ? t('ai.script.downloadingVoice', { percent: voiceDownload }) : detail}
          fraction={stage === 'narrating' ? fraction : undefined}
        />
      )}

      {plan && (stage === 'ready' || stage === 'adding') && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="text-[12.5px] font-semibold text-t1">{plan.title}</div>
            <span className="text-[10.5px] text-t3">
              {t('ai.script.scenes', { count: plan.scenes.length })}{takes.length ? t('ai.script.spoken', { s: totalSpoken.toFixed(0) }) : ''}
            </span>
          </div>
          {warning && (
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11.5px] text-amber-800">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {warning}
            </div>
          )}
          {stage === 'adding' ? (
            <Progress steps={[t('ai.script.stepBuild')]} active={0} detail={detail} />
          ) : (
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Button variant="primary" className="justify-center" onClick={() => void add()}>
                <Wand2 size={14} /> {t('ai.script.addCanvas')}
              </Button>
              <Button variant="secondary" onClick={reset} title={t('ai.script.discard')}>
                <RotateCcw size={13} /> {t('ai.script.startOver')}
              </Button>
            </div>
          )}
          {plan.scenes.map((sc, i) => {
            const take = takes.find((tk) => tk.scene === i);
            return (
              <div key={i} className="rounded-xl border border-line p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 truncate text-[12px] font-medium text-t1">{i + 1}. {sc.name}</div>
                  {take && <TakePlayer take={take} />}
                </div>
                {sc.narration && <div className="mt-0.5 text-[11.5px] text-t2">“{sc.narration}”</div>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {sc.items.map((it, k) => (
                    <span key={k} className="rounded-full bg-panel2 px-2 py-0.5 text-[10.5px] text-t2">
                      {it.type === 'text' ? `“${it.text}”` : it.type === 'library' ? `🖼 ${it.label}` : `✏ ${it.label}`}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="text-[11px] leading-relaxed text-t3">
            {takes.length ? t('ai.script.appendedVoice') : t('ai.script.appended')}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function AiPanel({ onAdded }: { onAdded?: () => void }) {
  const s = useAiSettings();
  const [tab, setTab] = useState<Tab>('create');
  const [showSettings, setShowSettings] = useState(false);
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <Segmented<Tab>
          className="flex-1"
          data-tour="ai-tabs"
          value={tab}
          onChange={setTab}
          options={[{ value: 'create', label: t('ai.tabs.create') }, { value: 'script', label: t('ai.tabs.script') }, { value: 'photo', label: t('ai.tabs.photo') }]}
        />
        <IconButton label={t('ai.settings')} onClick={() => setShowSettings(true)} data-tour="ai-settings">
          <Settings size={15} />
        </IconButton>
      </div>
      <div className="text-[10.5px] text-t3">
        {tab === 'photo'
          ? (imageReady(s) ? t('ai.status.cartoons', { provider: IMAGE_NAMES[s.imageProvider], model: s.imageModel[s.imageProvider] }) : t('ai.status.doodlesOffline'))
          : textReady(s) ? t('ai.status.text', { provider: PROVIDER_LABELS[s.textProvider].split(' ')[0], model: s.textModel[s.textProvider] }) : t('ai.status.noKey')}
      </div>
      {tab === 'create' ? <CreateTab onAdded={onAdded} /> : tab === 'script' ? <ScriptTab onAdded={onAdded} /> : <PhotoTab onAdded={onAdded} />}
      {showSettings && <AiSettingsDialog onClose={() => setShowSettings(false)} />}
    </div>
  );
}
