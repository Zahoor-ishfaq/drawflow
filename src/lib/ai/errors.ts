import i18n from '../../i18n';
import type { TextProvider } from './settings';

/** The texts are in the language files under aiErr.* (English, Chinese, Japanese). */
const T = (key: string, vars?: Record<string, string | number>): string => i18n.t(`aiErr.${key}` as 'aiErr.unknown', vars ?? {});

/**
 * Turns whatever an AI provider threw at us (raw HTTP bodies, quota dumps,
 * our own messages) into something a person can act on.
 */

export type ProblemKind = 'key' | 'quota' | 'credit' | 'model' | 'network' | 'busy' | 'content' | 'request' | 'other';

/** What the failed call was for — each job has its own provider setting. */
export type AiRole = 'text' | 'image' | 'voice' | 'transcribe';

export interface Problem {
  kind: ProblemKind;
  title: string;
  message: string;
  /** what to do about it, in order */
  steps: string[];
  /** the raw text, for the "details" disclosure */
  details?: string;
  /** which setting this call actually used (so people don't change the wrong one) */
  note?: string;
  /** open the provider's message straight away */
  showDetails?: boolean;
  /** offer the AI settings button */
  settings?: boolean;
  /** an external page that helps (billing, keys, status) */
  link?: { label: string; url: string };
  provider?: TextProvider;
}

const NAMES: Record<TextProvider, string> = { anthropic: 'Anthropic', openai: 'OpenAI', groq: 'Groq', gemini: 'Google Gemini' };

const LINKS: Record<TextProvider, { keys: string; billing: string; status: string }> = {
  anthropic: { keys: 'https://console.anthropic.com/settings/keys', billing: 'https://console.anthropic.com/settings/billing', status: 'https://status.anthropic.com' },
  openai: { keys: 'https://platform.openai.com/api-keys', billing: 'https://platform.openai.com/settings/organization/billing', status: 'https://status.openai.com' },
  groq: { keys: 'https://console.groq.com/keys', billing: 'https://console.groq.com/settings/billing', status: 'https://groqstatus.com' },
  gemini: { keys: 'https://aistudio.google.com/app/apikey', billing: 'https://ai.google.dev/gemini-api/docs/rate-limits', status: 'https://status.cloud.google.com' },
};

function guessProvider(text: string): TextProvider | undefined {
  const t = text.toLowerCase();
  if (t.includes('googleapis') || t.includes('gemini') || t.includes('generativelanguage')) return 'gemini';
  if (t.includes('anthropic') || t.includes('claude')) return 'anthropic';
  if (t.includes('groq')) return 'groq';
  if (t.includes('openai') || t.includes('gpt-')) return 'openai';
  return undefined;
}

/** "429: …" prefixes come from our fetch wrappers. */
function statusOf(text: string): number | undefined {
  const m = /^(\d{3}):/.exec(text.trim());
  return m ? Number(m[1]) : undefined;
}

/** Model ids mentioned in the body, e.g. "model: gemini-2.5-flash-preview-image". */
function modelOf(text: string): string | undefined {
  const m = /model[:\s]+['"`]?([\w.\-:/]+)/i.exec(text);
  return m?.[1];
}

function roleNote(role: AiRole | undefined, name: string): string | undefined {
  switch (role) {
    case 'image': return T('role.image', { name });
    case 'voice': return T('role.voice', { name });
    case 'transcribe': return T('role.transcribe', { name });
    case 'text': return T('role.text', { name });
    default: return undefined;
  }
}

/** A voice app on the user's own computer: no keys, plans or status pages — it is running or it isn't. */
function explainLocalVoiceError(err: unknown, raw: string): Problem {
  const status = statusOf(raw);
  const details = raw.replace(/\s+/g, ' ').slice(0, 900);
  const note = T('local.note');
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed|econnrefused|err_(name|internet|connection)/i.test(raw)) {
    return {
      kind: 'network', title: T('local.unreachTitle'), details, note,
      message: T('local.unreachMsg'),
      steps: [
        T('local.unreach1'),
        T('local.unreach2'),
        window.drawflow ? T('local.firewall') : T('local.cors'),
      ],
      settings: true,
    };
  }
  if (/only addresses on this computer|not a valid address/i.test(raw)) {
    return { kind: 'request', title: T('local.addressTitle'), message: raw, steps: [T('local.address1')], settings: true };
  }
  if (status === 401 || status === 403) {
    return {
      kind: 'key', title: T('local.keyTitle'), details, note, showDetails: true,
      message: T('local.keyMsg'),
      steps: [T('local.key1')],
      settings: true,
    };
  }
  if (status === 404 || status === 405) {
    return {
      kind: 'request', title: T('local.ttsTitle'), details, note, showDetails: true,
      message: T('local.ttsMsg'),
      steps: [T('local.tts1'), T('local.tts2')],
      settings: true,
    };
  }
  return {
    kind: 'other', title: T('local.otherTitle'), details, note, showDetails: true,
    message: T('local.otherMsg'),
    steps: [T('local.other1'), T('local.other2'), T('local.other3')],
    settings: true,
  };
}

/** Who a failed call went to: a cloud provider, the built-in voice, or a voice app on this computer. */
export type AiProviderId = TextProvider | 'kokoro' | 'local';

/** The built-in voice: it only needs the internet once, to download its model. */
function explainBuiltInVoiceError(raw: string): Problem {
  const details = raw.replace(/\s+/g, ' ').slice(0, 900);
  if (/fetch failed|failed to fetch|enotfound|econnrefused|econnreset|etimedout|network|could not locate file|unable to get model/i.test(raw)) {
    return {
      kind: 'network', title: T('builtin.dlTitle'), details,
      message: T('builtin.dlMsg'),
      steps: [T('builtin.dl1'), T('builtin.dl2')],
    };
  }
  return {
    kind: 'other', title: T('builtin.speakTitle'), details, showDetails: true,
    message: T('builtin.speakMsg'),
    steps: [T('builtin.speak1'), T('builtin.speak2'), T('builtin.speak3')],
  };
}

export function explainAiError(err: unknown, provider?: AiProviderId, role?: AiRole): Problem {
  const raw = err instanceof Error ? err.message : String(err ?? T('unknown'));
  if (provider === 'local') return explainLocalVoiceError(err, raw);
  if (provider === 'kokoro') return explainBuiltInVoiceError(raw);
  const p = provider ?? guessProvider(raw);
  const name = p ? NAMES[p] : T('theProvider');
  const links = p ? LINKS[p] : undefined;
  const status = statusOf(raw);
  const low = raw.toLowerCase();
  const model = modelOf(raw);
  const details = raw.replace(/\s+/g, ' ').slice(0, 900);
  const base = { details, provider: p, note: p ? roleNote(role, name) : undefined };
  const modelStep = role === 'image'
    ? T('modelStepImage', { name })
    : T('modelStep');

  // couldn't even reach the server
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed|err_(name|internet|connection)/i.test(raw)) {
    return {
      ...base, kind: 'network', title: T('net.title', { name }),
      message: T('net.msg'),
      steps: [T('net.s1'), T('net.s2'), T('net.s3')],
      link: links ? { label: T('net.status', { name }), url: links.status } : undefined,
    };
  }

  if (/was not valid json/i.test(raw)) {
    return {
      ...base, kind: 'other', title: T('json.title'),
      message: T('json.msg'),
      steps: [T('json.s1'), T('json.s2'), T('json.s3')],
      settings: true,
    };
  }

  if (status === undefined && !/quota|rate limit|overloaded|safety|blocked|content_filter|api key not valid|invalid.?api.?key/i.test(low)) {
    // one of our own messages ("Enter an API key first.", "The model did not return a plan.")
    const needsKey = /api key|pick a model|ai settings/i.test(raw)
      || ['enterKey', 'noKey', 'pickModel', 'noImageKey', 'pickImageModel'].some((k) => raw === i18n.t(`err.${k}` as 'err.noKey'));
    return {
      ...base, kind: needsKey ? 'key' : 'other', title: needsKey ? T('own.setupTitle') : T('own.failTitle'),
      message: raw, steps: needsKey ? [T('own.setup1')] : [T('own.fail1')],
      settings: needsKey, details: undefined, note: undefined,
    };
  }

  if (status === 401 || status === 403 || /api key not valid|invalid.?api.?key|incorrect api key|authentication|unauthori[sz]ed|permission denied/i.test(low)) {
    return {
      ...base, kind: 'key', title: T('key.title', { name }),
      message: T('key.msg'),
      steps: [T('key.s1', { name }), T('key.s2'), T('key.s3')],
      settings: true, link: links ? { label: T('key.link', { name }), url: links.keys } : undefined,
    };
  }

  // OpenAI says "exceeded your current quota" when prepaid credit is gone; Gemini says the same words for every 429
  const geminiQuota = p === 'gemini' && /quota exceeded for metric|resource_exhausted/.test(low);
  if (status === 402 || /insufficient_quota|credit balance|billing hard limit|purchase credits|no credits/i.test(low) || (!geminiQuota && /exceeded your current quota/.test(low))) {
    return {
      ...base, kind: 'credit', title: T('credit.title', { name }),
      message: T('credit.msg'),
      steps: [T('credit.s1', { name }), T('credit.s2')],
      settings: true, link: links ? { label: T('credit.link', { name }), url: links.billing } : undefined,
    };
  }

  if (status === 429 || /rate limit|quota exceeded|too many requests|resource_exhausted/i.test(low)) {
    const noAllowance = /limit:\s*0\b/.test(low) || /not available (on|in) (the )?free tier|free tier/.test(low);
    if (noAllowance) {
      return {
        ...base, kind: 'quota', title: T('quota.zeroTitle', { model: model ?? T('quota.thisModel'), name }),
        message: T('quota.zeroMsg'),
        steps: [modelStep, T('quota.zero2', { name })],
        settings: true, link: links ? { label: T('quota.zeroLink', { name }), url: links.billing } : undefined,
      };
    }
    return {
      ...base, kind: 'quota', title: T('quota.slowTitle', { name }),
      message: T('quota.slowMsg'),
      steps: [T('quota.slow1'), T('quota.slow2'), T('quota.slow3')],
      settings: true, link: links ? { label: T('quota.slowLink', { name }), url: links.billing } : undefined,
    };
  }

  if (status === 404 || /model.*(not found|does not exist|not supported|is not available|deprecated)|no such model|unknown model/i.test(low)) {
    return {
      ...base, kind: 'model', title: T('model.title', { name, model: model ? T('model.quoted', { model }) : T('model.youChose') }),
      message: T('model.msg'),
      steps: [
        role === 'image' ? modelStep : T('model.s1'),
        p === 'gemini' || p === 'groq' ? T('model.sFree') : T('model.sSpell'),
      ],
      settings: true,
    };
  }

  if (/safety|blocked|content_filter|content policy|refus|harm_category|prohibited/i.test(low)) {
    return {
      ...base, kind: 'content', title: T('content.title'),
      message: T('content.msg'),
      steps: [T('content.s1'), T('content.s2')],
    };
  }

  if (status === 413 || /too large|too long|maximum context|context length|exceeds the .*limit/i.test(low)) {
    return {
      ...base, kind: 'request', title: T('big.title'),
      message: T('big.msg'),
      steps: [T('big.s1'), T('big.s2'), T('big.s3')],
      settings: true,
    };
  }

  if ((status !== undefined && status >= 500) || /overloaded|server error|bad gateway|service unavailable|try again later|internal error/i.test(low)) {
    return {
      ...base, kind: 'busy', title: T('busy.title', { name }),
      message: /overloaded/i.test(low) ? T('busy.overloaded') : T('busy.server'),
      steps: [T('busy.s1'), p === 'gemini' ? T('busy.sGemini') : T('busy.sOther')],
      settings: true, link: links ? { label: T('net.status', { name }), url: links.status } : undefined, showDetails: true,
    };
  }

  // Groq serves a voice model only after the account owner accepts its terms;
  // the error names the exact page, so link to that (the model changes over time)
  if (/terms/i.test(low) && /accept|acceptance|agree/i.test(low)) {
    const urlInMessage = /https?:\/\/[^\s"'<>)]+/.exec(raw)?.[0]?.replace(/[.,;]$/, '');
    const modelInMessage = /`([^`]+)`/.exec(raw)?.[1] ?? model;
    const fallback = p === 'groq' ? 'https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english' : links?.keys;
    return {
      ...base, kind: 'model', title: T('terms.title', { name, model: modelInMessage ?? T('terms.thisModel') }),
      message: T('terms.msg', { name }),
      steps: [T('terms.s1'), T('terms.s2'), T('terms.s3')],
      link: urlInMessage || fallback ? { label: T('terms.link', { name }), url: urlInMessage || fallback! } : undefined,
      showDetails: true,
    };
  }

  if (/decommission|deprecated|no longer (supported|available)|has been retired|discontinued/i.test(low)) {
    return {
      ...base, kind: 'model', title: T('retired.title', { name }),
      message: T('retired.msg'),
      steps: [role === 'voice' ? T('retired.voice') : T('retired.other')],
      settings: role !== 'voice',
    };
  }

  if ((status === 400 || status === 422) && role === 'voice') {
    return {
      ...base, kind: 'request', title: T('voice.title', { name }),
      message: T('voice.msg'),
      steps: [T('voice.s1'), T('voice.s2'), T('voice.s3')],
      link: p === 'groq' ? { label: T('voice.link'), url: 'https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english' } : undefined,
      showDetails: true,
    };
  }

  if (status === 400 || status === 422) {
    return {
      ...base, kind: 'request', title: T('rejected.title', { name }),
      message: T('rejected.msg'),
      steps: [T('rejected.s1'), T('rejected.s2'), T('rejected.s3')],
      settings: true,
    };
  }

  return {
    ...base, kind: 'other', title: T('other.title', { name }),
    message: T('other.msg'),
    steps: [T('other.s1'), T('other.s2')],
    settings: true,
  };
}
