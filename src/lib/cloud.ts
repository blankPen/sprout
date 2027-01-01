/**
 * Cloud backup for the local-first library. Each device owns its own folder in
 * the bucket and only ever writes there, so two phones never overwrite each
 * other's backups. Restoring lists every device's latest backup and replaces
 * the local library after an explicit confirmation in the UI.
 *
 * Credentials live in their own localStorage key on this device and are never
 * copied into backups, exports or logs.
 */
import type { Sex } from './standards';
import { newId, sanitizeLibrary } from './storage';
import type { GrowthLibrary } from './storage';
import { deleteObject, getObject, listObjects, putObject } from './s3';
import type { S3Config } from './s3';

export const CLOUD_CONFIG_KEY = 'sprout.growth.cloud.v1';
export const DEVICE_KEY = 'sprout.growth.device.v1';
export const BACKUP_META_KEY = 'sprout.growth.backup.v1';
export const DEFAULT_PREFIX = 'sprout-growth';
export const KEEP_SNAPSHOTS = 8;

export type CloudProvider = 'tencent-cos' | 's3';

export interface CloudConfig {
  provider: CloudProvider;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Always a full origin, e.g. https://cos.ap-guangzhou.myqcloud.com */
  endpoint: string;
  /** Only meaningful for the generic S3 provider. COS requires virtual-hosted style. */
  pathStyle: boolean;
  prefix: string;
  autoBackup: boolean;
}

export type ConfigInput = Omit<CloudConfig, 'endpoint'> & { endpoint?: string };

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;
type RemovableStorage = Pick<Storage, 'removeItem'>;

export function cosEndpoint(region: string): string {
  return `https://cos.${region.trim().toLowerCase()}.myqcloud.com`;
}

export function cleanPrefix(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
  if (!trimmed) return DEFAULT_PREFIX;
  if (trimmed.length > 180 || !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(trimmed) || trimmed.split('/').some((seg) => seg === '.' || seg === '..')) {
    return DEFAULT_PREFIX;
  }
  return trimmed;
}

/** Validates a settings form; returns a friendly Chinese message on failure. */
export function buildCloudConfig(input: ConfigInput): { ok: true; config: CloudConfig } | { ok: false; message: string } {
  const provider: CloudProvider = input.provider === 's3' ? 's3' : 'tencent-cos';
  const region = input.region.trim().toLowerCase();
  const bucket = input.bucket.trim();
  const accessKeyId = input.accessKeyId.trim();
  const secretAccessKey = input.secretAccessKey.trim();
  if (!/^[a-z0-9-]{2,40}$/.test(region)) {
    return { ok: false, message: '请填写正确的地域（Region），例如 ap-guangzhou 或 ap-shanghai。' };
  }
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    return { ok: false, message: '存储桶名称只能包含小写字母、数字、点和连字符，长度 3–63 位。' };
  }
  if (provider === 'tencent-cos' && !/-\d+$/.test(bucket)) {
    return { ok: false, message: '腾讯云 COS 的存储桶名称需要带 APPID 后缀，例如 examplebucket-1250000000。' };
  }
  if (!accessKeyId) return { ok: false, message: provider === 'tencent-cos' ? '请填写 SecretId。' : '请填写 Access Key ID。' };
  if (!secretAccessKey) return { ok: false, message: provider === 'tencent-cos' ? '请填写 SecretKey。' : '请填写 Secret Access Key。' };

  let endpoint: string;
  if (provider === 'tencent-cos') {
    endpoint = cosEndpoint(region);
  } else {
    const rawEndpoint = (input.endpoint ?? '').trim().replace(/\/+$/, '');
    if (!rawEndpoint) return { ok: false, message: '请填写 S3 兼容服务的 Endpoint，例如 https://s3.us-east-1.amazonaws.com。' };
    let parsed: URL;
    try {
      parsed = new URL(rawEndpoint);
    } catch {
      return { ok: false, message: 'Endpoint 需要是完整的网址，例如 https://s3.us-east-1.amazonaws.com。' };
    }
    const localHttp = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !localHttp) return { ok: false, message: 'Endpoint 需要使用 https:// 开头的地址。' };
    endpoint = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
  }

  const rawPrefix = (input.prefix ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
  if (rawPrefix && (rawPrefix.length > 180 || !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(rawPrefix) || rawPrefix.split('/').some((seg) => seg === '.' || seg === '..'))) {
    return { ok: false, message: '备份目录只支持字母、数字、-、_、. 和 /，例如 sprout-growth。' };
  }

  return {
    ok: true,
    config: {
      provider,
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
      endpoint,
      pathStyle: provider === 's3' ? Boolean(input.pathStyle) : false,
      prefix: rawPrefix || DEFAULT_PREFIX,
      autoBackup: Boolean(input.autoBackup),
    },
  };
}

/** Accepts only an already-complete stored config; anything off is treated as not configured. */
export function cleanStoredConfig(raw: unknown): CloudConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<CloudConfig>;
  const built = buildCloudConfig({
    provider: r.provider === 's3' ? 's3' : 'tencent-cos',
    region: String(r.region ?? ''),
    bucket: String(r.bucket ?? ''),
    accessKeyId: String(r.accessKeyId ?? ''),
    secretAccessKey: String(r.secretAccessKey ?? ''),
    endpoint: typeof r.endpoint === 'string' ? r.endpoint : '',
    pathStyle: Boolean(r.pathStyle),
    prefix: typeof r.prefix === 'string' ? r.prefix : DEFAULT_PREFIX,
    autoBackup: Boolean(r.autoBackup),
  });
  return built.ok ? built.config : null;
}

export function loadCloudConfig(storage?: ReadableStorage): CloudConfig | null {
  try {
    const text = (storage ?? window.localStorage).getItem(CLOUD_CONFIG_KEY);
    if (!text) return null;
    return cleanStoredConfig(JSON.parse(text));
  } catch {
    return null;
  }
}

export function saveCloudConfig(config: CloudConfig, storage?: WritableStorage): boolean {
  try {
    (storage ?? window.localStorage).setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

export function clearCloudConfig(storage?: RemovableStorage): void {
  try {
    (storage ?? window.localStorage).removeItem(CLOUD_CONFIG_KEY);
  } catch {
    /* ignore */
  }
}

export function resolveS3Config(config: CloudConfig): S3Config {
  return {
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    pathStyle: config.provider === 's3' ? config.pathStyle : false,
  };
}

/* ---------- device identity ---------- */

export interface DeviceInfo {
  id: string;
  name: string;
}

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

export function detectDeviceName(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android 手机';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows 电脑';
  if (/Linux/i.test(ua)) return 'Linux 电脑';
  return '浏览器';
}

export function loadDevice(storage?: WritableStorage & ReadableStorage): DeviceInfo {
  try {
    const store = storage ?? window.localStorage;
    const text = store.getItem(DEVICE_KEY);
    if (text) {
      const parsed = JSON.parse(text) as Partial<DeviceInfo> | null;
      if (parsed && typeof parsed.id === 'string' && DEVICE_ID_RE.test(parsed.id)) {
        const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 24) : detectDeviceName();
        return { id: parsed.id, name };
      }
    }
    const fresh: DeviceInfo = { id: newId().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || `dev-${Date.now().toString(36)}`, name: detectDeviceName() };
    store.setItem(DEVICE_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return { id: `dev-temp-${Date.now().toString(36)}`, name: detectDeviceName() };
  }
}

export function saveDevice(device: DeviceInfo, storage?: WritableStorage): void {
  try {
    (storage ?? window.localStorage).setItem(DEVICE_KEY, JSON.stringify(device));
  } catch {
    /* renaming the device is not critical */
  }
}

/* ---------- backup metadata on this device ---------- */

export interface BackupMeta {
  lastBackedUpRevision?: number;
  lastBackedUpAt?: string;
  lastRestoredAt?: string;
}

export function loadBackupMeta(storage?: ReadableStorage): BackupMeta {
  try {
    const text = (storage ?? window.localStorage).getItem(BACKUP_META_KEY);
    if (!text) return {};
    const parsed = JSON.parse(text) as Partial<BackupMeta> | null;
    if (!parsed || typeof parsed !== 'object') return {};
    const meta: BackupMeta = {};
    if (typeof parsed.lastBackedUpRevision === 'number' && Number.isFinite(parsed.lastBackedUpRevision)) meta.lastBackedUpRevision = parsed.lastBackedUpRevision;
    if (typeof parsed.lastBackedUpAt === 'string') meta.lastBackedUpAt = parsed.lastBackedUpAt;
    if (typeof parsed.lastRestoredAt === 'string') meta.lastRestoredAt = parsed.lastRestoredAt;
    return meta;
  } catch {
    return {};
  }
}

export function saveBackupMeta(meta: BackupMeta, storage?: WritableStorage): void {
  try {
    (storage ?? window.localStorage).setItem(BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

/* ---------- backup payload ---------- */

export const BACKUP_FORMAT = 'sprout-growth-backup';
export const BACKUP_VERSION = 1 as const;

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

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  device: { id: string; name: string };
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

export function buildBackupFile(library: GrowthLibrary, device: DeviceInfo, now: Date = new Date()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    device: { id: device.id, name: device.name },
    summary: summarizeLibrary(library),
    library,
  };
}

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

/* ---------- object keys ---------- */

export function deviceBaseKey(prefix: string, deviceId: string): string {
  return `${cleanPrefix(prefix)}/devices/${deviceId}`;
}

export function backupKeys(prefix: string, deviceId: string, at: Date): { latest: string; snapshot: string; snapshotsPrefix: string } {
  const base = deviceBaseKey(prefix, deviceId);
  const stamp = at.toISOString().replace(/[-:.]/g, '');
  return {
    latest: `${base}/latest.json`,
    snapshot: `${base}/snapshots/${stamp}.json`,
    snapshotsPrefix: `${base}/snapshots/`,
  };
}

/* ---------- operations ---------- */

export interface BackupResult {
  at: string;
  latestKey: string;
  snapshotKey: string;
  bytes: number;
}

/**
 * Uploads a new snapshot, then atomically-ish updates this device's latest
 * pointer, then trims old snapshots (keeping the newest KEEP_SNAPSHOTS).
 */
export async function performBackup(config: CloudConfig, device: DeviceInfo, library: GrowthLibrary, now: Date = new Date()): Promise<BackupResult> {
  const s3 = resolveS3Config(config);
  const file = buildBackupFile(library, { id: device.id, name: device.name.trim().slice(0, 24) || detectDeviceName() }, now);
  const body = JSON.stringify(file);
  const keys = backupKeys(config.prefix, device.id, now);
  await putObject(s3, keys.snapshot, body, 'application/json; charset=utf-8', now);
  await putObject(s3, keys.latest, body, 'application/json; charset=utf-8', now);
  try {
    const listed = await listObjects(s3, keys.snapshotsPrefix, now);
    const snaps = listed
      .filter((o) => o.key.startsWith(keys.snapshotsPrefix) && o.key.endsWith('.json'))
      .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
    for (const old of snaps.slice(KEEP_SNAPSHOTS)) await deleteObject(s3, old.key, now);
  } catch {
    /* pruning is housekeeping; the backup itself is already stored */
  }
  return { at: file.exportedAt, latestKey: keys.latest, snapshotKey: keys.snapshot, bytes: new TextEncoder().encode(body).length };
}

export interface CloudBackupEntry {
  key: string;
  deviceId: string;
  deviceName: string;
  exportedAt: string;
  profileCount: number;
  recordCount: number;
  profiles: BackupProfileSummary[];
  library: GrowthLibrary;
}

/** Finds the latest backup of every device stored under the configured prefix. */
export async function listCloudBackups(config: CloudConfig, now: Date = new Date()): Promise<CloudBackupEntry[]> {
  const s3 = resolveS3Config(config);
  const root = `${cleanPrefix(config.prefix)}/`;
  const objects = await listObjects(s3, `${root}devices/`, now);
  const latestKeys: { key: string; deviceId: string }[] = [];
  for (const obj of objects) {
    if (!obj.key.startsWith(root)) continue;
    const rel = obj.key.slice(root.length);
    const m = /^devices\/([^/]+)\/latest\.json$/.exec(rel);
    if (m) latestKeys.push({ key: obj.key, deviceId: m[1] });
  }
  const files = await Promise.all(
    latestKeys.map(async ({ key, deviceId }) => {
      try {
        const text = await getObject(s3, key, now);
        if (!text) return null;
        const file = parseBackupFile(text);
        if (!file) return null;
        return { key, deviceId, file };
      } catch {
        return null;
      }
    }),
  );
  const entries: CloudBackupEntry[] = [];
  for (const item of files) {
    if (!item) continue;
    const { key, deviceId, file } = item;
    entries.push({
      key,
      deviceId,
      deviceName: file.device.name,
      exportedAt: file.exportedAt,
      profileCount: file.summary.profileCount,
      recordCount: file.summary.recordCount,
      profiles: file.summary.profiles,
      library: file.library,
    });
  }
  entries.sort((a, b) => (a.exportedAt < b.exportedAt ? 1 : a.exportedAt > b.exportedAt ? -1 : 0));
  return entries;
}
