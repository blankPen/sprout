/** Cache Storage bucket holding the offline speech runtime and model weights. */
export const VOICE_CACHE = 'sprout-voice-v1';

export const VOICE_RUNTIME_URL = '/voice-model/asr.wasm';

export interface VoiceAsset {
  url: string;
  /** Approximate byte size, used only to render download progress. */
  size: number;
}

/** Streaming Zipformer (zh, 14M params, int8) + the sherpa-onnx WASM runtime. */
export const VOICE_ASSETS: VoiceAsset[] = [
  { url: VOICE_RUNTIME_URL, size: 13788938 },
  { url: '/voice-model/encoder-epoch-99-avg-1.int8.onnx', size: 21621684 },
  { url: '/voice-model/decoder-epoch-99-avg-1.int8.onnx', size: 1888682 },
  { url: '/voice-model/joiner-epoch-99-avg-1.int8.onnx', size: 1795562 },
  { url: '/voice-model/tokens.txt', size: 48697 },
];

/** Virtual file name inside the WASM filesystem for each model asset. */
export const VOICE_MODEL_VIRTUAL_NAMES: Record<string, string> = {
  '/voice-model/encoder-epoch-99-avg-1.int8.onnx': 'encoder.onnx',
  '/voice-model/decoder-epoch-99-avg-1.int8.onnx': 'decoder.onnx',
  '/voice-model/joiner-epoch-99-avg-1.int8.onnx': 'joiner.onnx',
  '/voice-model/tokens.txt': 'tokens.txt',
};

export const VOICE_TOTAL_BYTES = VOICE_ASSETS.reduce((sum, a) => sum + a.size, 0);
