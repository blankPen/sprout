/** Cache Storage bucket holding the offline speech runtime and model weights. */
export const VOICE_CACHE = 'sprout-voice-v2';

/** Older cache buckets superseded by VOICE_CACHE; cleaned up once the new pack is ready. */
export const LEGACY_VOICE_CACHES = ['sprout-voice-v1'];

export const VOICE_RUNTIME_URL = '/voice-model/asr.wasm';

export interface VoiceAsset {
  url: string;
  /** Approximate byte size, used only to render download progress. */
  size: number;
}

/** Streaming Zipformer2-CTC (zh, small, int8, 2025-04-01) + the sherpa-onnx WASM runtime. */
export const VOICE_ASSETS: VoiceAsset[] = [
  { url: VOICE_RUNTIME_URL, size: 13788938 },
  { url: '/voice-model/model.int8.onnx', size: 26342340 },
  { url: '/voice-model/tokens.txt', size: 13366 },
];

/** Virtual file name inside the WASM filesystem for each model asset. */
export const VOICE_MODEL_VIRTUAL_NAMES: Record<string, string> = {
  '/voice-model/model.int8.onnx': 'model.onnx',
  '/voice-model/tokens.txt': 'tokens.txt',
};

export const VOICE_TOTAL_BYTES = VOICE_ASSETS.reduce((sum, a) => sum + a.size, 0);
