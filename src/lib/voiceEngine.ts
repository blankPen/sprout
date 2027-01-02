import { startMicCapture } from './micCapture';
import type { MicCapture } from './micCapture';
import { describeMicError } from './micError';
import type { MicProblem } from './micError';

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

export class VoiceMicError extends Error {
  readonly problem: MicProblem;
  constructor(problem: MicProblem) {
    super(problem.message);
    this.name = 'VoiceMicError';
    this.problem = problem;
  }
}

/** Start a dictation turn: engine must be ready and the voice pack cached. */
export async function startVoiceSession(onPartial: (text: string) => void): Promise<VoiceSessionController> {
  // Kick off worker init and ask for the microphone in the same gesture, so
  // Android/iOS PWAs still see a user-activated permission request.
  const enginePromise = ensureVoiceEngine();
  // The mic prompt can stay open for a while; keep an early init failure from
  // surfacing as an unhandled rejection while we await it.
  enginePromise.catch(() => undefined);
  const w = worker;
  if (!w) throw new Error('voice-engine');
  let started = false;
  let capture: MicCapture;
  try {
    capture = await startMicCapture((samples) => {
      if (started) w.postMessage({ type: 'audio', samples }, [samples.buffer]);
    });
  } catch (err) {
    enginePromise.catch(() => undefined);
    active = null;
    w.postMessage({ type: 'cancel' });
    const name = err instanceof Error ? err.name : '';
    const code = err instanceof Error ? err.message : '';
    throw new VoiceMicError(describeMicError({ name, message: code }));
  }
  try {
    await enginePromise;
  } catch (err) {
    capture.stop();
    throw err;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      startWaiter = { resolve, reject };
      w.postMessage({ type: 'start' });
    });
  } catch (err) {
    capture.stop();
    throw err;
  }
  started = true;
  let resolveFinal!: (text: string) => void;
  let rejectFinal!: (err: Error) => void;
  const done = new Promise<string>((res, rej) => {
    resolveFinal = res;
    rejectFinal = rej;
  });
  // Avoid unhandled rejections when the caller cancels or tears down early.
  done.catch(() => undefined);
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
