import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BACKUP_VERSION, backupFilename, buildBackupFile, parseBackupFile, summarizeLibrary, validateBackupFile } from './backup';
import type { GrowthLibrary } from './storage';

const library: GrowthLibrary = {
  schemaVersion: 2,
  activeProfileId: 'b1',
  updatedAt: '2026-12-19T08:00:00.000Z',
  revision: 3,
  profiles: [
    {
      schemaVersion: 2,
      baby: { id: 'b1', name: '小芽', gender: 'girls', birthDate: '2022-04-19' },
      records: [
        { id: 'r1', date: '2026-12-19', height: 108.4, weight: 17.6, createdAt: '2026-12-19T08:00:00.000Z', updatedAt: '2026-12-19T08:00:00.000Z' },
        { id: 'r2', date: '2026-06-19', height: 104.8, createdAt: '2026-06-19T08:00:00.000Z', updatedAt: '2026-06-19T08:00:00.000Z' },
      ],
    },
    {
      schemaVersion: 2,
      baby: { id: 'b2', name: '小苗', gender: 'boys', birthDate: '2025-01-01' },
      records: [],
    },
  ],
};

describe('manual JSON backup', () => {
  it('summarizes profiles and records', () => {
    expect(summarizeLibrary(library)).toEqual({
      profileCount: 2,
      recordCount: 2,
      profiles: [
        { id: 'b1', name: '小芽', gender: 'girls', birthDate: '2022-04-19', recordCount: 2 },
        { id: 'b2', name: '小苗', gender: 'boys', birthDate: '2025-01-01', recordCount: 0 },
      ],
    });
  });

  it('round-trips through JSON text', () => {
    const file = buildBackupFile(library, { id: 'dev-1', name: ' iPhone ', extra: 1 } as { id: string; name: string }, new Date('2027-01-02T03:04:05.000Z'));
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.version).toBe(BACKUP_VERSION);
    expect(file.device).toEqual({ id: 'dev-1', name: 'iPhone' });
    expect(file.exportedAt).toBe('2027-01-02T03:04:05.000Z');
    const parsed = parseBackupFile(JSON.stringify(file));
    expect(parsed?.library).toEqual(library);
    expect(parsed?.summary.profileCount).toBe(2);
  });

  it('keeps foot-only records even when foot length is hidden in the backed-up profile', () => {
    const copy = structuredClone(library);
    copy.profiles[0].baby.metrics = ['height', 'head'];
    const record = copy.profiles[0].records[1];
    delete record.height;
    record.foot = 16.25;
    const backup = buildBackupFile(copy, { id: 'd1', name: 'phone' });
    expect(parseBackupFile(JSON.stringify(backup))?.library).toEqual(copy);
  });

  it('rejects other formats, other versions, corrupt JSON and unusable libraries', () => {
    expect(parseBackupFile('not json')).toBeNull();
    expect(validateBackupFile(null)).toBeNull();
    expect(validateBackupFile({ format: 'other', version: 1, library })).toBeNull();
    expect(validateBackupFile({ format: BACKUP_FORMAT, version: 2, library })).toBeNull();
    expect(validateBackupFile({ format: BACKUP_FORMAT, version: 1, library: { schemaVersion: 1 } })).toBeNull();
    expect(validateBackupFile({ format: BACKUP_FORMAT, version: 1, library: { schemaVersion: 2, profiles: [] } })).toBeNull();
  });

  it('sanitizes untrusted content and fills missing metadata', () => {
    const dirty = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      library: {
        schemaVersion: 2,
        activeProfileId: 'missing',
        updatedAt: 'x',
        revision: 9,
        profiles: [
          {
            baby: { id: 'b1', name: '  小芽  ', gender: 'girls', birthDate: '2022-04-19' },
            records: [
              { id: 'r1', date: '2026-12-19', height: 108.4, weight: -1 },
              { id: 'bad', date: 'nope', height: 100 },
              { id: 'r2', date: '2026-12-19', height: 107 }, // same-day duplicate
            ],
          },
        ],
      },
    };
    const file = validateBackupFile(dirty);
    expect(file).not.toBeNull();
    expect(file?.device).toEqual({ id: 'unknown', name: '未知设备' });
    expect(file?.exportedAt).toBe(new Date(0).toISOString());
    expect(file?.library.activeProfileId).toBe('b1');
    const recs = file!.library.profiles[0].records;
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ date: '2026-12-19', height: 108.4 }); // first kept on tie; bad weight dropped
    expect(recs[0].weight).toBeUndefined();
  });

  it('builds a dated filename', () => {
    expect(backupFilename(new Date(2027, 0, 2, 9, 5))).toBe('sprout-backup-20270102-0905.json');
  });
});
