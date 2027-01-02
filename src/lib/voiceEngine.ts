import { startMicCapture } from './micCapture';
import type { MicCapture } from './micCapture';

export interface VoiceSessionController {
  /** Stop listening, flush the recognizer and resolve with the final transcript. */
  stop: () => Promise<string>;
  /** Abort without waiting for a transcript. */
  cancel: () => void;
}

interface ActiveSession {
  onPartial: (text: string) => void;
  onError: (message: string) => void;
  resolveFinal: (text: string) => void;
  rejectFinal: (err: Error) => void;
}

type WorkerReply =
  | { type: 'ready' }
  | { type: 'init-error'; message: string }
  | { type: 'started' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

let worker: Worker | null = null;
let readyPromise: Promise<void> | null = null;
let readyResolve: (() => void) | null = null;
let readyReject: ((err: Error) => void) | null = null;
let startWaiter: { resolve: () => void; reject: (err: Error) => void } | null = null;
let active: ActiveSession | null = null;

function handleMessage(msg: WorkerReply): void {
  switch (msg.type) {
    case 'ready':
      readyResolve?.();
      readyResolve = null;
      readyReject = null;
      break;
    case 'init-error': {
      const err = new Error(msg.message);
      readyReject?.(err);
      readyResolve = null;
      readyReject = null;
      break;
    }
    case 'started':
      startWaiter?.resolve();
      startWaiter = null;
      break;
    case 'partial':
      active?.onPartial(msg.text);
      break;
    case 'final': {
      const s = active;
      active = null;
      s?.resolveFinal(msg.text);
      break;
    }
    case 'cancelled':
      break;
    case 'error': {
      const err = new Error(msg.message);
      if (startWaiter) {
        startWaiter.reject(err);
        startWaiter = null;
      }
      const s = active;
      active = null;
      if (s) {
        s.onError('voice-engine');
        s.rejectFinal(err);
      }
      break;
    }
  }
}

function failWorker(err: Error): void {
  readyReject?.(err);
  readyResolve = null;
  readyReject = null;
  if (startWaiter) {
    startWaiter.reject(err);
    startWaiter = null;
  }
  const s = active;
  active = null;
  if (s) {
    s.onError('voice-engine');
    s.rejectFinal(err);
  }
  try {
    worker?.terminate();
  } catch {
    /* ignore */
  }
  worker = null;
  readyPromise = null;
}

/** Spin up the WASM recognizer worker and load the cached model into memory. */
export function ensureVoiceEngine(): Promise<void> {
  if (readyPromise) return readyPromise;
  const w = new Worker(new URL('./voiceWorker.ts', import.meta.url), { type: 'module' });
  worker = w;
  readyPromise = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  }).catch((err: unknown) => {
    const error = err instanceof Error ? err : new Error(String(err));
    failWorker(error);
    throw error;
  });
  w.onmessage = (ev: MessageEvent<WorkerReply>) => handleMessage(ev.data);
  w.onerror = (ev) => {
    ev.preventDefault();
    failWorker(new Error(ev.message || 'voice worker failed'));
  };
  w.postMessage({ type: 'init' });
  return readyPromise;
}

function mapMicError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const code = err instanceof Error ? err.message : '';
  if (code === 'mic-unsupported') return '这个浏览器打不开麦克风，可以手动填数字。';
  if (name === 'NotAllowedError' || name === 'SecurityError') return '麦克风权限被拒绝了，允许后再点一次「说完了」重试。';
  if (name === 'NotFoundError') return '没有找到可用的麦克风。';
  if (name === 'NotReadableError') return '麦克风被别的应用占用了。';
  return '麦克风没能打开，请再试一次。';
}

export class VoiceMicError extends Error {}

/** Start a dictation turn: engine must be ready and the voice pack cached. */
export async function startVoiceSession(onPartial: (text: string) => void): Promise<VoiceSessionController> {
  await ensureVoiceEngine();
  const w = worker;
  if (!w) throw new Error('voice-engine');
  await new Promise<void>((resolve, reject) => {
    startWaiter = { resolve, reject };
    w.postMessage({ type: 'start' });
  });
  let resolveFinal!: (text: string) => void;
  let rejectFinal!: (err: Error) => void;
  const done = new Promise<string>((res, rej) => {
    resolveFinal = res;
    rejectFinal = rej;
  });
  // Avoid unhandled rejections when the caller cancels or tears down early.
  done.catch(() => undefined);
  let capture: MicCapture;
  try {
    capture = await startMicCapture((samples) => {
      w.postMessage({ type: 'audio', samples }, [samples.buffer]);
    });
  } catch (err) {
    active = null;
    w.postMessage({ type: 'cancel' });
    throw new VoiceMicError(mapMicError(err));
  }
  active = {
    onPartial,
    onError: () => undefined,
    resolveFinal,
    rejectFinal,
  };
  let finished = false;
  return {
    stop: () => {
      if (finished) return done;
      finished = true;
      capture.stop();
      w.postMessage({ type: 'finish' });
      return done;
    },
    cancel: () => {
      if (finished) return;
      finished = true;
      capture.stop();
      if (active) {
        active = null;
        rejectFinal(new Error('cancelled'));
      }
      w.postMessage({ type: 'cancel' });
    },
  };
}
