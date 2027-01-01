// The built-in offline voice engine: Kokoro-82M (Apache-2.0) run natively
// with onnxruntime-node, and Whisper base (MIT) to hear when each word is said.
// Shared by the desktop app's voice worker (voice-worker.cjs) and the MCP
// server (mcp/server.mjs). Each model (~92 MB, ~76 MB) is downloaded once, on
// first use, into `modelsDir`.
const { env, pipeline } = require('@huggingface/transformers');
const { KokoroTTS } = require('kokoro-js');

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
/** Relative to the models folder: present once the model has been downloaded. */
const MODEL_FILE = 'onnx-community/Kokoro-82M-v1.0-ONNX/onnx/model_quantized.onnx';
/** Whisper exported with the attention it needs for word timestamps; it knows ~100 languages. */
const WORDS_MODEL = 'onnx-community/whisper-base_timestamped';
const WORDS_MODEL_FILE = 'onnx-community/whisper-base_timestamped/onnx/decoder_model_merged_quantized.onnx';

/** A progress callback for a model download that reports whole percents of all its .onnx files together. */
function downloadProgress(onProgress, what) {
  const files = new Map();
  let lastPercent = -1;
  return (p) => {
    // only the model files count: the small config files come first and would read as "100 %"
    if (p.status !== 'progress' || !p.total || !/\.onnx$/.test(p.file)) return;
    files.set(p.file, { loaded: p.loaded, total: p.total });
    let loaded = 0, total = 0;
    for (const f of files.values()) { loaded += f.loaded; total += f.total; }
    // whole percents only — the download reports every few kilobytes
    const percent = Math.floor((100 * loaded) / total);
    if (percent !== lastPercent) { lastPercent = percent; onProgress(loaded, total, what); }
  };
}

/**
 * One engine per process. `onProgress(loaded, total)` sees the one-time
 * model download, in whole percents.
 */
function createVoice({ modelsDir, onProgress = () => {} }) {
  env.cacheDir = modelsDir;
  env.allowLocalModels = false;
  let loading = null;

  function model() {
    if (!loading) {
      loading = KokoroTTS.from_pretrained(MODEL, {
        dtype: 'q8',
        device: 'cpu',
        progress_callback: downloadProgress(onProgress, 'voice'),
      }).catch((e) => { loading = null; throw e; });
    }
    return loading;
  }

  let hearing = null;
  function wordsModel() {
    if (!hearing) {
      hearing = pipeline('automatic-speech-recognition', WORDS_MODEL, {
        dtype: 'q8',
        device: 'cpu',
        progress_callback: downloadProgress(onProgress, 'words'),
      }).catch((e) => { hearing = null; throw e; });
    }
    return hearing;
  }

  let queue = Promise.resolve();
  return {
    /** Speak `text` with `voice`; resolves with a WAV file's bytes. One take at a time. */
    speak(text, voice, speed = 1) {
      // the CPU is the bottleneck: running two takes at once is slower for both
      const run = queue.then(async () => {
        const tts = await model();
        const audio = await tts.generate(text, { voice, speed });
        return new Uint8Array(audio.toWav());
      });
      queue = run.catch(() => undefined);
      return run;
    },

    /**
     * The words said in `pcm` (mono, 16 kHz) and when each is said, in seconds.
     * `language` is a code such as en, zh or ja (Whisper would otherwise assume English).
     */
    transcribe(pcm, language = 'en') {
      const run = queue.then(async () => {
        const asr = await wordsModel();
        const out = await asr(pcm, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language, task: 'transcribe' });
        const words = (out.chunks ?? [])
          .map((c) => ({ word: String(c.text).trim(), start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] }))
          .filter((w) => w.word && Number.isFinite(w.start));
        return { text: String(out.text ?? '').trim(), words };
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}

module.exports = { createVoice, MODEL_FILE, WORDS_MODEL_FILE };
