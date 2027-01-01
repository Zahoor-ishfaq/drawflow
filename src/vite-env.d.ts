/// <reference types="vite/client" />

/** Bridge exposed by the desktop app's preload (absent in the browser). */
interface DesktopBridge {
  version: string;
  isDesktop: true;
  onMenu(handler: (msg: { action: string; name?: string; text?: string }) => void): () => void;
  saveFile(filename: string, text: string): Promise<boolean>;
  /** Relay to a local voice app (the page's CSP blocks it); older builds lack it. */
  localFetch?(url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<
    { status: number; statusText: string; contentType: string; body: Uint8Array } | { error: string; unreachable?: boolean }
  >;
  /** The built-in offline voice (Kokoro, desktop only; older builds lack it). */
  voiceSpeak?(text: string, voice: string, speed?: number): Promise<{ wav: Uint8Array } | { error: string }>;
  voiceStatus?(): Promise<{ downloaded: boolean; wordsDownloaded?: boolean }>;
  voiceTranscribe?(pcm: Float32Array, language: string): Promise<{ text: string; words: { word: string; start: number; end: number }[] } | { error: string }>;
  /** A font file from this computer with Chinese, Japanese or Korean letters (the whole file; may be a .ttc collection). */
  /** The editor's language, so the desktop app's own menus and dialogs use it too. */
  setUiLanguage?(lang: string): void;
  systemFont?(script: 'zh-Hans' | 'zh-Hant' | 'ja' | 'ko', style: 'hand' | 'sans'): Promise<{ file: string; data: Uint8Array } | { error: string }>;
  onVoiceProgress?(handler: (msg: { loaded: number; total: number; what?: 'voice' | 'words' }) => void): () => void;
  /** Opens the dialog that connects DrawFlow to an AI app over MCP. */
  connectAiApps(): Promise<void>;
  /** Graphics chips (the one in use marked active) and video encode/decode status; older builds lack it. */
  gpuInfo?(): Promise<{
    appVersion: string;
    devices: { name: string; active: boolean; driver: string }[];
    features: { videoEncode: string; videoDecode: string; compositing: string };
  }>;
}
interface Window {
  drawflow?: DesktopBridge;
}
