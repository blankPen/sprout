import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_FORMAT,
  BACKUP_META_KEY,
  CLOUD_CONFIG_KEY,
  DEFAULT_PREFIX,
  KEEP_SNAPSHOTS,
  buildCloudConfig,
  buildBackupFile,
  cleanStoredConfig,
  cosEndpoint,
  detectDeviceName,
  deviceBaseKey,
  listCloudBackups,
  loadBackupMeta,
  loadCloudConfig,
  loadDevice,
  parseBackupFile,
  performBackup,
  resolveS3Config,
  saveBackupMeta,
  saveCloudConfig,
  saveDevice,
  validateBackupFile,
} from './cloud';
import type { CloudConfig } from './cloud';
import { activeProfile, addProfile, defaultLibrary, replaceProfile, saveRecord } from './storage';
import type { GrowthLibrary } from './storage';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const NOW = '2026-12-19T08:00:00.000Z';

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'tencent-cos' as const,
    region: 'ap-guangzhou',
    bucket: 'growth-1250000000',
    accessKeyId: 'AKIDTEST',
    secretAccessKey: 'SECRET-TEST',
    endpoint: '',
    pathStyle: false,
    prefix: 'sprout-growth',
    autoBackup: true,
    ...overrides,
  };
}

function sampleLibrary(): GrowthLibrary {
  let lib = defaultLibrary(NOW);
  lib = replaceProfile(lib, saveRecord(activeProfile(lib), { date: '2026-12-19', height: 108.4, weight: 17.6 }, NOW, () => 'r1').state, NOW);
  lib = addProfile(lib, { name: '小满', gender: 'boys', birthDate: '2024-05-01' }, '2026-12-20T08:00:00.000Z', () => 'sib').library;
  return replaceProfile(lib, saveRecord(activeProfile(lib), { date: '2026-12-21', height: 91.5 }, '2026-12-21T08:00:00.000Z', () => 'r2').state, '2026-12-21T08:00:00.000Z');
}

describe('cloud config', () => {
  it('builds a Tencent COS config with a virtual-hosted endpoint and sensible defaults', () => {
    const built = buildCloudConfig(validInput({ prefix: '' }));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.config.endpoint).toBe('https://cos.ap-guangzhou.myqcloud.com');
    expect(built.config.prefix).toBe(DEFAULT_PREFIX);
    expect(built.config.pathStyle).toBe(false);
    expect(cosEndpoint(' ap-shanghai ')).toBe('https://cos.ap-shanghai.myqcloud.com');
  });

  it('validates region, bucket, keys, endpoint and prefix with friendly messages', () => {
    const msg = (o: Record<string, unknown>) => {
      const r = buildCloudConfig(validInput(o));
      return r.ok ? '' : r.message;
    };
    expect(msg({ region: '' })).toContain('地域');
    expect(msg({ bucket: 'no-appid' })).toContain('APPID');
    expect(msg({ bucket: 'Bad_Bucket-125' })).toContain('存储桶');
    expect(msg({ accessKeyId: ' ' })).toContain('SecretId');
    expect(msg({ secretAccessKey: '' })).toContain('SecretKey');
    expect(msg({ prefix: 'a/../b' })).toContain('备份目录');
    expect(msg({ prefix: '中文目录' })).toContain('备份目录');
    expect(msg({ provider: 's3', endpoint: '' })).toContain('Endpoint');
    expect(msg({ provider: 's3', endpoint: 'http://example.com' })).toContain('https');
    const okS3 = buildCloudConfig(validInput({ provider: 's3', region: 'us-east-1', bucket: 'my-bucket', endpoint: 'https://s3.us-east-1.amazonaws.com/', pathStyle: true, prefix: '/team/growth/' }));
    expect(okS3.ok).toBe(true);
    if (okS3.ok) {
      expect(okS3.config.endpoint).toBe('https://s3.us-east-1.amazonaws.com');
      expect(okS3.config.pathStyle).toBe(true);
      expect(okS3.config.prefix).toBe('team/growth');
    }
  });

  it('stores config separately from the library and never puts the secret into a backup', () => {
    const store = memoryStorage();
    const built = buildCloudConfig(validInput());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(saveCloudConfig(built.config, store)).toBe(true);
    expect([...store.map.keys()]).toEqual([CLOUD_CONFIG_KEY]);
    expect(loadCloudConfig(store)).toEqual(built.config);
    expect(cleanStoredConfig({ ...built.config, bucket: 'broken' })).toBeNull();

    const file = buildBackupFile(sampleLibrary(), { id: 'dev-1', name: 'iPhone' }, new Date('2027-01-01T00:00:00.000Z'));
    const text = JSON.stringify(file);
    expect(text).not.toContain('SECRET-TEST');
    expect(text).not.toContain('AKIDTEST');
    expect(text).not.toContain('ap-guangzhou');
  });

  it('remembers the device id and name, and detects readable default names', () => {
    const store = memoryStorage();
    const first = loadDevice(store);
    expect(first.id).toMatch(/^[A-Za-z0-9_-]{6,64}$/);
    const second = loadDevice(store);
    expect(second).toEqual(first);
    saveDevice({ id: first.id, name: '爸爸的手机' }, store);
    expect(loadDevice(store)).toEqual({ id: first.id, name: '爸爸的手机' });
    expect(detectDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(detectDeviceName('Mozilla/5.0 (Linux; Android 15; Pixel)')).toBe('Android 手机');
    expect(detectDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
  });

  it('round-trips backup metadata', () => {
    const store = memoryStorage();
    saveBackupMeta({ lastBackedUpRevision: 3, lastBackedUpAt: NOW }, store);
    expect(loadBackupMeta(store)).toEqual({ lastBackedUpRevision: 3, lastBackedUpAt: NOW });
    expect([...store.map.keys()]).toEqual([BACKUP_META_KEY]);
  });
});

describe('backup payload', () => {
  it('summarizes profiles and records, and validates untrusted cloud files', () => {
    const lib = sampleLibrary();
    const file = buildBackupFile(lib, { id: 'dev-1', name: 'iPhone' }, new Date('2027-01-01T00:00:00.000Z'));
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.version).toBe(1);
    expect(file.summary).toMatchObject({ profileCount: 2, recordCount: 2 });
    expect(file.summary.profiles.map((p) => [p.name, p.recordCount])).toEqual([['小芽', 1], ['小满', 1]]);
    const parsed = parseBackupFile(JSON.stringify(file));
    expect(parsed).not.toBeNull();
    expect(parsed!.library).toEqual(lib);
    expect(parsed!.device).toEqual({ id: 'dev-1', name: 'iPhone' });

    expect(validateBackupFile({ ...file, format: 'other' })).toBeNull();
    expect(validateBackupFile({ ...file, version: 2 })).toBeNull();
    expect(validateBackupFile({ ...file, library: { schemaVersion: 2, profiles: [] } })).toBeNull();
    expect(parseBackupFile('{oops')).toBeNull();
    // summary is recomputed rather than trusted
    const tampered = validateBackupFile({ ...file, summary: { profileCount: 99, recordCount: 99, profiles: [] } });
    expect(tampered!.summary.recordCount).toBe(2);
  });
});

/** Minimal in-memory S3-compatible endpoint for exercising requests end to end. */
function fakeS3() {
  const objects = new Map<string, { body: string; lastModified: string }>();
  const calls: { method: string; url: string; key: string }[] = [];
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = (init.headers ?? {}) as Record<string, string>;
    const key = url.pathname.replace(/^\/+/, '');
    calls.push({ method, url: String(input), key });
    if (!String(headers.Authorization ?? '').startsWith('AWS4-HMAC-SHA256 Credential=AKIDTEST/')) {
      return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
    }
    if (method === 'GET' && url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix') ?? '';
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const xml = `<ListBucketResult><Name>growth-1250000000</Name><Prefix>${prefix}</Prefix><KeyCount>${keys.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>${keys
        .map((k) => `<Contents><Key>${k}</Key><LastModified>${objects.get(k)!.lastModified}</LastModified><Size>${objects.get(k)!.body.length}</Size></Contents>`)
        .join('')}</ListBucketResult>`;
      return new Response(xml, { status: 200 });
    }
    if (method === 'PUT') {
      objects.set(key, { body: String(init.body ?? ''), lastModified: '2027-01-01T00:00:00.000Z' });
      return new Response('', { status: 200 });
    }
    if (method === 'GET') {
      const obj = objects.get(key);
      if (!obj) return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
      return new Response(obj.body, { status: 200 });
    }
    if (method === 'DELETE') {
      objects.delete(key);
      return new Response('', { status: 204 });
    }
    return new Response('', { status: 405 });
  });
  return { objects, calls, fetchMock };
}

describe('cloud backup operations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function config(): CloudConfig {
    const built = buildCloudConfig(validInput());
    if (!built.ok) throw new Error('bad test config');
    return built.config;
  }

  it('writes a snapshot and latest under the device folder, then prunes old snapshots', async () => {
    const fake = fakeS3();
    vi.stubGlobal('fetch', fake.fetchMock);
    const cfg = config();
    const s3 = resolveS3Config(cfg);
    expect(s3.bucket).toBe('growth-1250000000');
    const device = { id: 'dev-a', name: '爸爸的手机' };
    const lib = sampleLibrary();

    const total = KEEP_SNAPSHOTS + 3;
    let last;
    for (let i = 0; i < total; i++) {
      const at = new Date(Date.UTC(2027, 0, 1, 0, 0, i));
      last = await performBackup(cfg, device, lib, at);
    }
    const base = deviceBaseKey(cfg.prefix, device.id);
    expect(base).toBe('sprout-growth/devices/dev-a');
    expect(last!.latestKey).toBe(`${base}/latest.json`);
    expect(fake.objects.has(`${base}/latest.json`)).toBe(true);
    const snapshots = [...fake.objects.keys()].filter((k) => k.startsWith(`${base}/snapshots/`));
    expect(snapshots).toHaveLength(KEEP_SNAPSHOTS);
    // newest kept, oldest three pruned
    expect(snapshots).toContain(`${base}/snapshots/20270101T000003000Z.json`);
    expect(snapshots).toContain(`${base}/snapshots/20270101T000010000Z.json`);
    expect(fake.objects.has(`${base}/snapshots/20270101T000000000Z.json`)).toBe(false);
    expect(fake.objects.has(`${base}/snapshots/20270101T000001000Z.json`)).toBe(false);
    expect(fake.objects.has(`${base}/snapshots/20270101T000002000Z.json`)).toBe(false);
    expect(fake.objects.has(`${base}/snapshots/20270101T000003000Z.json`)).toBe(true);

    const stored = fake.objects.get(`${base}/latest.json`)!.body;
    expect(stored).not.toContain('SECRET-TEST');
    const parsed = parseBackupFile(stored)!;
    expect(parsed.library).toEqual(lib);
    expect(parsed.device).toEqual(device);
    expect(parsed.exportedAt).toBe(new Date(Date.UTC(2027, 0, 1, 0, 0, total - 1)).toISOString());
    // every request went to the virtual-hosted COS endpoint
    expect(fake.calls.every((c) => c.url.startsWith('https://growth-1250000000.cos.ap-guangzhou.myqcloud.com/'))).toBe(true);
    expect(fake.calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('keeps each device in its own folder and lists the latest backup of every device', async () => {
    const fake = fakeS3();
    vi.stubGlobal('fetch', fake.fetchMock);
    const cfg = config();
    const lib = sampleLibrary();
    const other: GrowthLibrary = defaultLibrary('2026-12-01T00:00:00.000Z');
    await performBackup(cfg, { id: 'dev-a', name: '爸爸的手机' }, lib, new Date('2027-01-01T01:00:00.000Z'));
    await performBackup(cfg, { id: 'dev-b', name: '妈妈的手机' }, other, new Date('2027-01-02T01:00:00.000Z'));

    const list = await listCloudBackups(cfg, new Date('2027-01-03T00:00:00.000Z'));
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ deviceId: 'dev-b', deviceName: '妈妈的手机', profileCount: 1, recordCount: 0 });
    expect(list[0].exportedAt).toBe('2027-01-02T01:00:00.000Z');
    expect(list[1]).toMatchObject({ deviceId: 'dev-a', deviceName: '爸爸的手机', profileCount: 2, recordCount: 2 });
    expect(list[1].profiles.map((p) => p.name)).toEqual(['小芽', '小满']);
    expect(list[1].library).toEqual(lib);
    // no overwrite across devices
    expect(fake.objects.has('sprout-growth/devices/dev-a/latest.json')).toBe(true);
    expect(fake.objects.has('sprout-growth/devices/dev-b/latest.json')).toBe(true);
  });

  it('skips corrupt or missing latest files when listing instead of failing', async () => {
    const fake = fakeS3();
    vi.stubGlobal('fetch', fake.fetchMock);
    const cfg = config();
    await performBackup(cfg, { id: 'dev-good', name: '好设备' }, sampleLibrary(), new Date('2027-01-01T01:00:00.000Z'));
    fake.objects.set('sprout-growth/devices/dev-bad/latest.json', { body: '{not a backup', lastModified: '' });
    const list = await listCloudBackups(cfg, new Date('2027-01-03T00:00:00.000Z'));
    expect(list.map((e) => e.deviceId)).toEqual(['dev-good']);
  });
});
