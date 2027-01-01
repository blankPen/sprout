import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearCloudConfig,
  listCloudBackups,
  loadBackupMeta,
  loadCloudConfig,
  loadDevice,
  performBackup,
  saveBackupMeta,
  saveCloudConfig,
  saveDevice,
} from '../lib/cloud';
import type { BackupFile, BackupMeta, CloudBackupEntry, CloudConfig, DeviceInfo } from '../lib/cloud';
import { S3Error } from '../lib/s3';
import type { GrowthLibrary } from '../lib/storage';

export type BackupPhase = 'idle' | 'backing-up' | 'error';

export const AUTO_BACKUP_DEBOUNCE_MS = 1400;
export const AUTO_BACKUP_RETRY_MS = 15000;
export const AUTO_BACKUP_MAX_RETRIES = 2;

function errorMessage(err: unknown): string {
  if (err instanceof S3Error) return err.message;
  if (err instanceof Error && err.message && err.message.length <= 120) return err.message;
  return '备份没有完成，请检查网络后再试一次。';
}

function targetFingerprint(config: CloudConfig): string {
  return [config.provider, config.endpoint, config.bucket, config.prefix, config.region, config.accessKeyId].join('|');
}

export interface CloudBackupApi {
  config: CloudConfig | null;
  device: DeviceInfo;
  meta: BackupMeta;
  phase: BackupPhase;
  error: string | null;
  dirty: boolean;
  saveConfig: (config: CloudConfig | null) => void;
  renameDevice: (name: string) => void;
  backupNow: () => Promise<boolean>;
  listBackups: () => Promise<CloudBackupEntry[]>;
  markRestored: (file: Pick<BackupFile, 'exportedAt' | 'library'>) => void;
}

/**
 * Owns cloud backup settings, the auto-backup scheduler and its status.
 * The library itself stays in App; this hook only reads revisions and uploads
 * snapshots. A device never writes outside its own folder under the prefix.
 */
export function useCloudBackup(library: GrowthLibrary): CloudBackupApi {
  const [config, setConfig] = useState<CloudConfig | null>(() => loadCloudConfig());
  const [device, setDevice] = useState<DeviceInfo>(() => loadDevice());
  const [meta, setMeta] = useState<BackupMeta>(() => loadBackupMeta());
  const [phase, setPhase] = useState<BackupPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [tick, setTick] = useState(0);

  const libraryRef = useRef(library);
  const configRef = useRef(config);
  const deviceRef = useRef(device);
  const metaRef = useRef(meta);
  const busyRef = useRef(false);
  const revisionRef = useRef(library.revision);
  libraryRef.current = library;
  configRef.current = config;
  deviceRef.current = device;
  metaRef.current = meta;

  const dirty = config !== null && (meta.lastBackedUpRevision !== library.revision || !meta.lastBackedUpAt);

  const runBackup = useCallback(async (): Promise<boolean> => {
    const cfg = configRef.current;
    if (!cfg) {
      setPhase('error');
      setError('还没有配置云备份。');
      return false;
    }
    if (busyRef.current) return false;
    busyRef.current = true;
    const snapshot = libraryRef.current;
    setPhase('backing-up');
    setError(null);
    try {
      const result = await performBackup(cfg, deviceRef.current, snapshot, new Date());
      // Only mark the revision that was actually uploaded; edits made during
      // the upload keep the library dirty and trigger one more backup.
      const nextMeta: BackupMeta = { ...metaRef.current, lastBackedUpRevision: snapshot.revision, lastBackedUpAt: result.at };
      metaRef.current = nextMeta;
      saveBackupMeta(nextMeta);
      setMeta(nextMeta);
      setRetry(0);
      setPhase('idle');
      return true;
    } catch (err) {
      setPhase('error');
      setError(errorMessage(err));
      setRetry((r) => r + 1);
      return false;
    } finally {
      busyRef.current = false;
      setTick((t) => t + 1);
    }
  }, []);

  // Auto backup: debounce after edits, retry twice on failure, then wait for
  // the next edit, a reconnect, or the manual "立即备份" button.
  useEffect(() => {
    if (!config?.autoBackup) return;
    const needsBackup = meta.lastBackedUpRevision !== library.revision || !meta.lastBackedUpAt;
    if (!needsBackup) return;
    if (phase === 'backing-up' || busyRef.current) return;
    if (error && retry >= AUTO_BACKUP_MAX_RETRIES) return;
    const delay = error ? AUTO_BACKUP_RETRY_MS : AUTO_BACKUP_DEBOUNCE_MS;
    const timer = window.setTimeout(() => {
      void runBackup();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [config, library, meta, phase, error, retry, tick, runBackup]);

  // A new edit gives auto backup a fresh set of retries.
  useEffect(() => {
    if (revisionRef.current === library.revision) return;
    revisionRef.current = library.revision;
    setRetry(0);
    setError(null);
    setPhase((p) => (p === 'error' ? 'idle' : p));
  }, [library.revision]);

  // Coming back online is a good moment to retry a failed backup.
  useEffect(() => {
    const onOnline = () => {
      setRetry(0);
      setError(null);
      setTick((t) => t + 1);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const saveConfig = useCallback((next: CloudConfig | null) => {
    const prev = configRef.current;
    if (!next) {
      clearCloudConfig();
      configRef.current = null;
      setConfig(null);
      setError(null);
      setRetry(0);
      setPhase('idle');
      return;
    }
    saveCloudConfig(next);
    configRef.current = next;
    setConfig(next);
    setError(null);
    setRetry(0);
    setPhase('idle');
    // Pointing at another bucket / prefix / key starts a fresh backup history.
    if (!prev || targetFingerprint(prev) !== targetFingerprint(next)) {
      const nextMeta: BackupMeta = metaRef.current.lastRestoredAt ? { lastRestoredAt: metaRef.current.lastRestoredAt } : {};
      metaRef.current = nextMeta;
      saveBackupMeta(nextMeta);
      setMeta(nextMeta);
    }
    setTick((t) => t + 1);
  }, []);

  const renameDevice = useCallback((raw: string) => {
    const name = raw.trim().slice(0, 24);
    if (!name) return;
    const next = { ...deviceRef.current, name };
    deviceRef.current = next;
    saveDevice(next);
    setDevice(next);
  }, []);

  const listBackups = useCallback(async (): Promise<CloudBackupEntry[]> => {
    const cfg = configRef.current;
    if (!cfg) return [];
    return listCloudBackups(cfg, new Date());
  }, []);

  const markRestored = useCallback((file: Pick<BackupFile, 'exportedAt' | 'library'>) => {
    const nextMeta: BackupMeta = {
      ...metaRef.current,
      lastBackedUpRevision: file.library.revision,
      lastBackedUpAt: file.exportedAt,
      lastRestoredAt: new Date().toISOString(),
    };
    metaRef.current = nextMeta;
    saveBackupMeta(nextMeta);
    setMeta(nextMeta);
    setError(null);
    setRetry(0);
    setPhase('idle');
    setTick((t) => t + 1);
  }, []);

  return {
    config,
    device,
    meta,
    phase,
    error,
    dirty,
    saveConfig,
    renameDevice,
    backupNow: runBackup,
    listBackups,
    markRestored,
  };
}
