/**
 * Manual JSON backup: one self-describing file holding the whole local library
 * (every baby profile and its records). It is plaintext on purpose — the user
 * chooses where it goes — and can be restored on any device without an account,
 * a family key or a network connection. It is independent of family sync.
 */
import type { Sex } from './standards';
import { sanitizeLibrary } from './storage';
import type { GrowthLibrary } from './storage';

export const BACKUP_FORMAT = 'sprout-growth-backup';
export const BACKUP_VERSION = 1 as const;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export interface BackupProfileSummary {
  id: string;
  name: string;
  gender: Sex;
  birthDate: string;
  recordCount: number;
}

export interface BackupSummary {
  profileCount: number;
  recordCount: number;
  profiles: BackupProfileSummary[];
}

export interface BackupDevice {
  id: string;
  name: string;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  device: BackupDevice;
  summary: BackupSummary;
  library: GrowthLibrary;
}

export function summarizeLibrary(library: GrowthLibrary): BackupSummary {
  const profiles = library.profiles.map((p) => ({
    id: p.baby.id,
    name: p.baby.name,
    gender: p.baby.gender,
    birthDate: p.baby.birthDate,
    recordCount: p.records.length,
  }));
  return { profileCount: profiles.length, recordCount: profiles.reduce((n, p) => n + p.recordCount, 0), profiles };
}

export function buildBackupFile(library: GrowthLibrary, device: BackupDevice, now: Date = new Date()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    device: { id: String(device.id || 'unknown').slice(0, 64), name: String(device.name || '设备').trim().slice(0, 24) || '设备' },
    summary: summarizeLibrary(library),
    library,
  };
}

export function backupFilename(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `sprout-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

/** Validates an untrusted object (parsed file) into a BackupFile, or null. */
export function validateBackupFile(raw: unknown): BackupFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<BackupFile>;
  if (r.format !== BACKUP_FORMAT || r.version !== BACKUP_VERSION) return null;
  const exportedAt = typeof r.exportedAt === 'string' && r.exportedAt ? r.exportedAt : new Date(0).toISOString();
  const library = sanitizeLibrary(r.library, exportedAt);
  if (!library) return null;
  const dev = (r.device && typeof r.device === 'object' ? r.device : {}) as { id?: unknown; name?: unknown };
  const device = {
    id: typeof dev.id === 'string' && dev.id ? dev.id : 'unknown',
    name: typeof dev.name === 'string' && dev.name.trim() ? dev.name.trim().slice(0, 24) : '未知设备',
  };
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, device, summary: summarizeLibrary(library), library };
}

export function parseBackupFile(text: string): BackupFile | null {
  try {
    return validateBackupFile(JSON.parse(text));
  } catch {
    return null;
  }
}
