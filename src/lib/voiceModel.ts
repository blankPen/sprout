import { useSyncExternalStore } from 'react';
import { LEGACY_VOICE_CACHES, VOICE_ASSETS, VOICE_CACHE, VOICE_TOTAL_BYTES } from './voiceAssets';

export type VoiceModelPhase = 'checking' | 'downloading' | 'ready' | 'error';

export interface VoiceModelState {
  phase: VoiceModelPhase;
  /** 0–100 download progress. */
  progress: number;
}

let state: VoiceModelState = { phase: 'checking', progress: 0 };
const listeners = new Set<() => void>();
let inFlight: Promise<boolean> | null = null;
let onlineHooked = false;

function emit(next: VoiceModelState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function getVoiceModelState(): VoiceModelState {
  return state;
}

export function subscribeVoiceModel(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useVoiceModelState(): VoiceModelState {
  return useSyncExternalStore(subscribeVoiceModel, getVoiceModelState, getVoiceModelState);
}

async function allCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(VOICE_CACHE);
    const hits = await Promise.all(VOICE_ASSETS.map((a) => cache.match(a.url)));
    return hits.every(Boolean);
  } catch {
    return false;
  }
}

async function downloadMissing(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const cache = await caches.open(VOICE_CACHE);
  let doneBytes = 0;
  for (const asset of VOICE_ASSETS) {
    const existing = await cache.match(asset.url);
    if (existing) {
      doneBytes += asset.size;
      emit({ phase: 'downloading', progress: Math.min(99, Math.round((doneBytes / VOICE_TOTAL_BYTES) * 100)) });
      continue;
    }
    const res = await fetch(asset.url);
    if (!res.ok) throw new Error(`voice asset ${asset.url}: ${res.status}`);
    const total = Number(res.headers.get('content-length')) || asset.size;
    const chunks: Uint8Array[] = [];
    let received = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          const frac = Math.min(1, received / total);
          const pct = Math.min(99, Math.round(((doneBytes + frac * asset.size) / VOICE_TOTAL_BYTES) * 100));
          if (pct > state.progress) emit({ phase: 'downloading', progress: pct });
        }
      }
    } else {
      const buf = new Uint8Array(await res.arrayBuffer());
      chunks.push(buf);
      received = buf.byteLength;
    }
    if (received < asset.size * 0.99) throw new Error(`voice asset ${asset.url}: incomplete download`);
    const blob = new Blob(chunks as BlobPart[]);
    await cache.put(
      asset.url,
      new Response(blob, {
        headers: {
          'content-type': asset.url.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream',
          'content-length': String(blob.size),
        },
      }),
    );
    doneBytes += asset.size;
  }
  return true;
}

async function dropLegacyCaches(): Promise<void> {
  try {
    await Promise.all(LEGACY_VOICE_CACHES.map((name) => caches.delete(name)));
  } catch {
    /* best effort: old cache only costs disk space */
  }
}

function hookOnlineRetry(): void {
  if (onlineHooked || typeof window === 'undefined') return;
  onlineHooked = true;
  window.addEventListener('online', () => {
    if (state.phase === 'error') void startVoiceModelAutoDownload();
  });
}

/**
 * Ensure the offline speech pack is cached on this device. Safe to call on
 * every launch: cached files are skipped and a run in progress is shared.
 */
export function startVoiceModelAutoDownload(): Promise<boolean> {
  if (state.phase === 'ready') return Promise.resolve(true);
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      if (typeof caches === 'undefined') {
        emit({ phase: 'error', progress: 0 });
        return false;
      }
      if (await allCached()) {
        await dropLegacyCaches();
        emit({ phase: 'ready', progress: 100 });
        return true;
      }
      emit({ phase: 'downloading', progress: 0 });
      const ok = await downloadMissing();
      if (!ok) {
        emit({ phase: 'error', progress: 0 });
        return false;
      }
      await dropLegacyCaches();
      emit({ phase: 'ready', progress: 100 });
      return true;
    } catch {
      emit({ phase: 'error', progress: state.progress });
      hookOnlineRetry();
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export function retryVoiceModel(): Promise<boolean> {
  if (state.phase !== 'ready') emit({ phase: 'checking', progress: 0 });
  return startVoiceModelAutoDownload();
}
