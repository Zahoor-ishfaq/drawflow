// Sandboxed preload. The editor is a self-contained web app and needs no Node
// access, so this exposes only the app version, the native File menu's
// messages, a "save this text to a file" call, a relay to a local voice app,
// the built-in voice, the Connect AI dialog, the editor's language (for the
// native menus) and the graphics details for the export log behind contextBridge. Kept as .cjs because sandboxed preloads
// must be CommonJS.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drawflow', {
  version: process.versions.electron,
  isDesktop: true,
  /** File-menu actions from the main process: { action, name?, text? } */
  onMenu(handler) {
    const fn = (_event, msg) => handler(msg);
    ipcRenderer.on('drawflow:menu', fn);
    return () => ipcRenderer.removeListener('drawflow:menu', fn);
  },
  /** Native save dialog for a project file; resolves true when written. */
  saveFile(filename, text) {
    return ipcRenderer.invoke('drawflow:save-file', { filename, text });
  },
  /** A request to a local voice app, sent from the main process (local addresses only). */
  localFetch(url, init) {
    return ipcRenderer.invoke('drawflow:local-fetch', { url, ...init });
  },
  /** The built-in offline voice (Kokoro): resolves { wav } or { error }. */
  voiceSpeak(text, voice, speed) {
    return ipcRenderer.invoke('drawflow:voice-speak', { text, voice, speed });
  },
  /** The words said in mono 16 kHz samples and when (offline Whisper): resolves { text, words } or { error }. */
  voiceTranscribe(pcm, language) {
    return ipcRenderer.invoke('drawflow:voice-transcribe', { pcm, language });
  },
  /** A font file from this computer with Chinese, Japanese or Korean letters, for text on the board: { file, data } or { error }. */
  systemFont(script, style) {
    return ipcRenderer.invoke('drawflow:system-font', { script, style });
  },
  /** { downloaded, wordsDownloaded } — whether the built-in voice's model, and the one that hears words, are on this computer yet. */
  voiceStatus() {
    return ipcRenderer.invoke('drawflow:voice-status');
  },
  /** Download progress of a built-in model: { loaded, total } in bytes, and what: 'voice' or 'words'. */
  onVoiceProgress(handler) {
    const fn = (_event, msg) => handler(msg);
    ipcRenderer.on('drawflow:voice-progress', fn);
    return () => ipcRenderer.removeListener('drawflow:voice-progress', fn);
  },
  /** The editor's language ('en', 'zh-CN' or 'ja'), so the native menus and dialogs use it too. */
  setUiLanguage(lang) {
    ipcRenderer.send('drawflow:ui-language', String(lang));
  },
  /** Opens the dialog that connects DrawFlow to an AI app over MCP. */
  connectAiApps() {
    return ipcRenderer.invoke('drawflow:connect-ai');
  },
  /** The graphics chips and their video encode/decode status, for the export details. */
  gpuInfo() {
    return ipcRenderer.invoke('drawflow:gpu-info');
  },
});
