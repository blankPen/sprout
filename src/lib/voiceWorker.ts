/// <reference lib="webworker" />
import initASR from '@sherpaw/asr-factory';
import { OnlineRecognizerTypes, createOnlineRecognizer } from '@sherpaw/asr';
import type { OnlineRecognizer, OnlineStream } from '@sherpaw/asr';
import { loadVirtualData } from '@sherpaw/preloader';
import { VOICE_ASSETS, VOICE_CACHE, VOICE_MODEL_VIRTUAL_NAMES } from './voiceAssets';

type InMessage =
  | { type: 'init' }
  | { type: 'start' }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'finish' }
  | { type: 'cancel' };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

let recognizer: OnlineRecognizer | null = null;
let stream: OnlineStream | null = null;
let completed: string[] = [];
let partial = '';

function joinedText(): string {
  return completed.join('') + partial;
}

function post(msg: unknown): void {
  ctx.postMessage(msg);
}

function releaseStream(): void {
  if (stream) {
    try {
      stream.free();
    } catch {
      /* already gone */
    }
    stream = null;
  }
  completed = [];
  partial = '';
}

async function init(): Promise<void> {
  if (recognizer) {
    post({ type: 'ready' });
    return;
  }
  if (typeof caches === 'undefined') throw new Error('cache storage unavailable');
  const cache = await caches.open(VOICE_CACHE);
  const buffers = new Map<string, Uint8Array>();
  for (const asset of VOICE_ASSETS) {
    const res = await cache.match(asset.url);
    if (!res) throw new Error(`missing voice asset: ${asset.url}`);
    buffers.set(asset.url, new Uint8Array(await res.arrayBuffer()));
  }
  const runtimeUrl = VOICE_ASSETS[0].url;
  const wasmBinary = buffers.get(runtimeUrl)!;
  const module = await initASR({ wasmBinary } as unknown as Parameters<typeof initASR>[0]);
  const virtualData: Record<string, Uint8Array> = {};
  for (const asset of VOICE_ASSETS) {
    const name = VOICE_MODEL_VIRTUAL_NAMES[asset.url];
    if (name) virtualData[name] = buffers.get(asset.url)!;
  }
  loadVirtualData({ module, virtualData });

  const makeConfig = (modelType: string) => ({
    type: OnlineRecognizerTypes.Transducer,
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: '/encoder.onnx', decoder: '/decoder.onnx', joiner: '/joiner.onnx' },
      tokens: '/tokens.txt',
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
      modelType,
      modelingUnit: 'cjkchar',
    },
    decodingMethod: 'greedy_search',
    maxActivePaths: 4,
    enableEndpoint: 1,
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 1.2,
    rule3MinUtteranceLength: 20,
  });
  try {
    recognizer = createOnlineRecognizer(module, makeConfig('zipformer2'));
  } catch {
    recognizer = createOnlineRecognizer(module, makeConfig(''));
  }
  post({ type: 'ready' });
}

ctx.onmessage = (ev: MessageEvent<InMessage>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      init().catch((err: unknown) => {
        post({ type: 'init-error', message: err instanceof Error ? err.message : String(err) });
      });
      return;
    }
    if (msg.type === 'start') {
      if (!recognizer) {
        post({ type: 'error', message: 'recognizer not ready' });
        return;
      }
      releaseStream();
      stream = recognizer.createStream();
      post({ type: 'started' });
      return;
    }
    if (msg.type === 'audio') {
      if (!recognizer || !stream) return;
      stream.acceptWaveform(16000, msg.samples);
      while (recognizer.isReady(stream)) recognizer.decode(stream);
      const result = recognizer.getResult(stream);
      const next = typeof result?.text === 'string' ? result.text : '';
      if (next !== partial) {
        partial = next;
        post({ type: 'partial', text: joinedText() });
      }
      if (recognizer.isEndpoint(stream)) {
        if (partial) {
          completed.push(partial);
          partial = '';
        }
        recognizer.reset(stream);
      }
      return;
    }
    if (msg.type === 'finish') {
      if (!recognizer || !stream) {
        post({ type: 'final', text: joinedText() });
        return;
      }
      // A short breath of silence flushes the trailing words from the model.
      stream.acceptWaveform(16000, new Float32Array(8000));
      stream.inputFinished();
      while (recognizer.isReady(stream)) recognizer.decode(stream);
      const result = recognizer.getResult(stream);
      const tail = typeof result?.text === 'string' ? result.text : partial;
      const finalText = completed.join('') + (tail || '');
      releaseStream();
      post({ type: 'final', text: finalText });
      return;
    }
    if (msg.type === 'cancel') {
      releaseStream();
      post({ type: 'cancelled' });
    }
  } catch (err) {
    releaseStream();
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
