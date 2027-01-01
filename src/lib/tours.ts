// Guided tours: each feature has a handful of tips anchored to parts of the
// UI (elements carry data-tour="…"). A step may open a panel first so its
// target exists. The overlay (components/help/TourOverlay) does the rest.
import { emitShortcut, SHORTCUTS } from '../hooks/useKeyboardShortcuts';
import { useStore } from '../store/useStore';
import type { TFunction } from 'i18next';

export type ToolId = 'library' | 'text' | 'voice' | 'ai' | 'layers' | 'hand' | 'paper';

/** Ask the icon rail to open (or close) a tool panel. */
export function openTool(tool: ToolId | null): void {
  window.dispatchEvent(new CustomEvent('drawflow:open-tool', { detail: tool }));
}
export function onOpenTool(handler: (tool: ToolId | null) => void): () => void {
  const fn = (e: Event) => handler((e as CustomEvent<ToolId | null>).detail);
  window.addEventListener('drawflow:open-tool', fn);
  return () => window.removeEventListener('drawflow:open-tool', fn);
}

/** A tour's texts are in the language files: tours.<id>.title and .blurb, and tours.<id>.s<n>.title and .body for step n (from 1). */
export interface TourStep {
  /** data-tour value of the element to point at; none = centred card */
  target?: string;
  /** keys worth pressing here */
  keys?: Shortcut[];
  /** runs before the step shows (open a panel, select a tab…) */
  before?: () => void;
}

export interface Tour {
  id: string;
  steps: TourStep[];
}

type Shortcut = (typeof SHORTCUTS)[number];

const keysOf = (group: string) => SHORTCUTS.filter((s) => s.group === group);
const byId = (...ids: string[]) => ids.map((id) => SHORTCUTS.find((s) => s.id === id)!);
const selectSomething = () => {
  const s = useStore.getState();
  if (!s.selectedId && s.elements.length) s.select([...s.elements].sort((a, b) => a.zIndex - b.zIndex)[0].id);
};

export const TOURS: Tour[] = [
  {
    id: 'start',
    steps: [
      { target: 'rail-library', keys: byId('palette'), before: () => openTool('library') },
      { target: 'rail-text', before: () => openTool('text') },
      { target: 'stage', keys: keysOf('Canvas').slice(0, 4), before: () => openTool(null) },
      { target: 'filmstrip' },
      { target: 'inspector', before: selectSomething },
      { target: 'preview', keys: keysOf('Playback').slice(0, 3) },
      { target: 'download', keys: byId('export', 'projects') },
    ],
  },
  {
    id: 'library',
    steps: [
      { target: 'library-search', before: () => openTool('library') },
      { target: 'library-tabs' },
      { target: 'library-categories' },
      { target: 'library-colour' },
      { target: 'rail-text' },
    ],
  },
  {
    id: 'timeline',
    steps: [
      { target: 'transport', keys: keysOf('Playback') },
      { target: 'ruler' },
      { target: 'element-track' },
      { target: 'lanes', keys: keysOf('Audio') },
      { target: 'lane-switches' },
      { target: 'timeline-zoom' },
    ],
  },
  {
    id: 'scenes',
    steps: [
      { target: 'filmstrip' },
      { target: 'add-scene' },
      { target: 'inspector' },
    ],
  },
  {
    id: 'camera',
    steps: [
      { target: 'view-toggle' },
      { target: 'stage', before: () => openTool(null) },
      { target: 'inspector', before: selectSomething },
      { target: 'inspector' },
    ],
  },
  {
    id: 'voice',
    steps: [
      { target: 'rail-voice', before: () => openTool('voice') },
      { target: 'record' },
      { target: 'lanes' },
      { target: 'rail-voice' },
    ],
  },
  {
    id: 'ai',
    steps: [
      { target: 'rail-ai', before: () => openTool('ai') },
      { target: 'ai-tabs' },
      { target: 'ai-settings' },
    ],
  },
  {
    id: 'hand-paper',
    steps: [
      { target: 'rail-hand', before: () => openTool('hand') },
      { target: 'rail-paper', before: () => openTool('paper') },
    ],
  },
  {
    id: 'layers',
    steps: [
      { target: 'rail-layers', before: () => openTool('layers') },
      { target: 'stage', keys: keysOf('Editing').slice(0, 9), before: () => openTool(null) },
    ],
  },
  {
    id: 'export',
    steps: [
      { target: 'download', keys: byId('export') },
      { target: 'preview' },
    ],
  },
  {
    id: 'shortcuts',
    steps: [
      { target: 'transport', keys: keysOf('Playback') },
      { target: 'stage', keys: keysOf('Editing'), before: () => openTool(null) },
      { target: 'zoom-controls', keys: keysOf('Canvas') },
      { target: 'lanes', keys: keysOf('Audio') },
      { target: 'help', keys: keysOf('App') },
    ],
  },
];

/** A tour's (or a step's) text in the editor's language. */
export function tourText(t: TFunction, tour: Tour, what: 'title' | 'blurb'): string;
export function tourText(t: TFunction, tour: Tour, what: 'title' | 'body', step: number): string;
export function tourText(t: TFunction, tour: Tour, what: 'title' | 'blurb' | 'body', step?: number): string {
  return t((step === undefined ? `tours.${tour.id}.${what}` : `tours.${tour.id}.s${step + 1}.${what}`) as never) as string;
}

/** A shortcut's action and keys in the editor's language (keys are names like Ctrl+Z; a few have words). */
export function shortcutText(t: TFunction, s: Shortcut): { action: string; keys: string } {
  return {
    action: t(`shortcuts.actions.${s.id}` as never, { defaultValue: s.action }) as string,
    keys: t(`shortcuts.keyLabels.${s.id}` as never, { defaultValue: s.keys }) as string,
  };
}

export const HELP_SHORTCUTS = () => emitShortcut('shortcuts-help');
