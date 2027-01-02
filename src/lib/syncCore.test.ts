import { describe, expect, it } from 'vitest';
import {
  absorbRemoteMeta,
  applyHead,
  applyPushResults,
  diffLibrary,
  emptyLibrary,
  isIncomingNewer,
  pendingList,
  queueChanges,
} from './syncCore';
import type { RemoteItem, SyncMetaMap } from './syncCore';
import { SCHEMA_VERSION } from './storage';
import type { GrowthLibrary } from './storage';

function lib(records: { id: string; date: string; height?: number; updatedAt?: string }[], babyName = '小芽'): GrowthLibrary {
  return {
    schemaVersion: SCHEMA_VERSION,
    activeProfileId: 'b1',
    updatedAt: '2026-12-19T08:00:00.000Z',
    revision: 1,
    profiles: [
      {
        schemaVersion: SCHEMA_VERSION,
        baby: { id: 'b1', name: babyName, gender: 'girls', birthDate: '2022-04-19' },
        records: records.map((r) => ({ id: r.id, date: r.date, height: r.height, createdAt: r.updatedAt ?? '2026-01-01T00:00:00.000Z', updatedAt: r.updatedAt ?? '2026-01-01T00:00:00.000Z' })),
      },
    ],
  };
}

function remote(over: Partial<RemoteItem>): RemoteItem {
  return { id: 'r1', kind: 'record', seq: 1, rev: 1, clientUpdatedAt: 1000, deviceId: 'dev-a', epoch: 1, iv: 'iv', ciphertext: 'ct', deleted: false, ...over };
}

describe('diffLibrary', () => {
  it('syncs measurement choices with the baby and foot length with the record', () => {
    const local = lib([{ id: 'r1', date: '2026-06-01' }]);
    local.profiles[0].baby.metrics = ['foot'];
    local.profiles[0].records[0].foot = 15.25;
    const changes = diffLibrary(lib([]), local, 9000);
    let target = lib([]);
    for (const change of changes) {
      const item = remote({ id: change.id, kind: change.kind });
      target = applyHead(target, item, change.plaintext).library;
    }
    expect(target.profiles[0].baby.metrics).toEqual(['foot']);
    expect(target.profiles[0].records[0].foot).toBe(15.25);
  });

  it('turns a first upload into baby + record items', () => {
    const changes = diffLibrary(emptyLibrary(), lib([{ id: 'r1', date: '2026-12-19', height: 108.4 }]), 5000);
    expect(changes.find((c) => c.kind === 'baby')).toMatchObject({ id: 'b1', deleted: false, plaintext: { baby: { id: 'b1', name: '小芽' } } });
    expect(changes.find((c) => c.kind === 'record')).toMatchObject({
      id: 'r1',
      deleted: false,
      clientUpdatedAt: 5000,
      plaintext: { profileId: 'b1', record: { id: 'r1', date: '2026-12-19', height: 108.4 } },
    });
  });

  it('detects edits, additions and deletions (tombstones)', () => {
    const a = lib([
      { id: 'r1', date: '2026-01-01', height: 80 },
      { id: 'r2', date: '2026-02-01', height: 85 },
    ]);
    const b = lib([
      { id: 'r1', date: '2026-01-01', height: 81, updatedAt: '2026-03-01T00:00:00.000Z' },
      { id: 'r3', date: '2026-03-01', height: 90 },
    ]);
    const changes = diffLibrary(a, b, 777);
    expect(changes.map((c) => `${c.kind}:${c.id}:${c.deleted}`).sort()).toEqual(['record:r1:false', 'record:r2:true', 'record:r3:false']);
    expect(changes.find((c) => c.id === 'r2')).toMatchObject({ plaintext: null, deleted: true });
    expect(changes.find((c) => c.id === 'r1')?.plaintext).toMatchObject({ record: { height: 81 } });
  });

  it('returns nothing for identical libraries', () => {
    const a = lib([{ id: 'r1', date: '2026-01-01', height: 80 }]);
    expect(diffLibrary(a, JSON.parse(JSON.stringify(a)), 1)).toEqual([]);
  });

  it('tombstones a deleted profile and each of its records; renames as baby edits', () => {
    const two: GrowthLibrary = {
      ...lib([]),
      profiles: [
        lib([], '老大').profiles[0],
        { schemaVersion: SCHEMA_VERSION, baby: { id: 'b2', name: '老二', gender: 'boys', birthDate: '2025-01-01' }, records: [{ id: 'r9', date: '2026-01-01', weight: 10, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] },
      ],
    };
    const removed = diffLibrary(two, lib([], '老大改'), 9);
    const tags = removed.map((c) => `${c.kind}:${c.id}:${c.deleted}`).sort();
    expect(tags).toEqual(['baby:b1:false', 'baby:b2:true', 'record:r9:true']);
    expect(removed.find((c) => c.id === 'b1')?.plaintext).toMatchObject({ baby: { name: '老大改' } });
  });
});

describe('conflict rule & queue', () => {
  it('newer timestamp wins; ties break by device id', () => {
    expect(isIncomingNewer({ clientUpdatedAt: 2000, deviceId: 'a' }, { clientUpdatedAt: 1000, deviceId: 'z' })).toBe(true);
    expect(isIncomingNewer({ clientUpdatedAt: 1000, deviceId: 'z' }, { clientUpdatedAt: 2000, deviceId: 'a' })).toBe(false);
    expect(isIncomingNewer({ clientUpdatedAt: 1000, deviceId: 'b' }, { clientUpdatedAt: 1000, deviceId: 'a' })).toBe(true);
    expect(isIncomingNewer({ clientUpdatedAt: 1000, deviceId: 'a' }, { clientUpdatedAt: 1000, deviceId: 'b' })).toBe(false);
  });

  it('queues edits as pending and lists them oldest first', () => {
    const changes = diffLibrary(lib([]), lib([{ id: 'r2', date: '2026-02-01', height: 85 }, { id: 'r1', date: '2026-01-01', height: 80 }]), 100);
    expect(changes.every((c) => c.kind === 'record')).toBe(true);
    let metas = queueChanges({}, changes);
    expect(pendingList(metas).map((p) => p.meta.id).sort()).toEqual(['r1', 'r2']);
    // A later edit replaces the pending payload of the same item.
    metas = queueChanges(metas, [{ id: 'r1', kind: 'record', plaintext: { profileId: 'b1', record: { id: 'r1', date: '2026-01-01', height: 81 } }, deleted: false, clientUpdatedAt: 200 }]);
    expect(pendingList(metas)).toHaveLength(2);
    expect(pendingList(metas).find((p) => p.meta.id === 'r1')?.pending).toMatchObject({ clientUpdatedAt: 200, plaintext: { record: { height: 81 } } });
  });
});

describe('applyPushResults', () => {
  const metas: SyncMetaMap = {
    r1: { id: 'r1', kind: 'record', rev: 0, seq: 0, clientUpdatedAt: 0, deviceId: '', deleted: false, epoch: 0, pending: { plaintext: { x: 1 }, deleted: false, clientUpdatedAt: 100 } },
    r2: { id: 'r2', kind: 'record', rev: 2, seq: 5, clientUpdatedAt: 50, deviceId: 'old', deleted: false, epoch: 1, pending: { plaintext: { x: 2 }, deleted: false, clientUpdatedAt: 90 } },
  };

  it('accepted clears pending and adopts the server head', () => {
    const out = applyPushResults(metas, [{ id: 'r1', clientUpdatedAt: 100 }], [{ id: 'r1', status: 'accepted', item: remote({ id: 'r1', seq: 9, rev: 1, clientUpdatedAt: 100, deviceId: 'me' }) }]);
    expect(out.accepted).toBe(1);
    expect(out.stale).toBe(0);
    expect(out.needsPull).toBe(false);
    expect(out.metas.r1).toMatchObject({ rev: 1, seq: 9, deviceId: 'me' });
    expect(out.metas.r1.pending).toBeUndefined();
  });

  it('stale drops pending, keeps the winning head and asks for a pull', () => {
    const winner = remote({ id: 'r2', seq: 12, rev: 3, clientUpdatedAt: 200, deviceId: 'other' });
    const out = applyPushResults(metas, [{ id: 'r2', clientUpdatedAt: 90 }], [{ id: 'r2', status: 'stale', item: winner }]);
    expect(out.stale).toBe(1);
    expect(out.needsPull).toBe(true);
    expect(out.metas.r2).toMatchObject({ rev: 3, seq: 12, deviceId: 'other', clientUpdatedAt: 200 });
    expect(out.metas.r2.pending).toBeUndefined();
  });

  it('keeps an edit made while the push was in flight', () => {
    const inFlight: SyncMetaMap = { r1: { ...metas.r1, pending: { plaintext: { x: 9 }, deleted: false, clientUpdatedAt: 300 } } };
    const out = applyPushResults(inFlight, [{ id: 'r1', clientUpdatedAt: 100 }], [{ id: 'r1', status: 'accepted', item: remote({ id: 'r1', seq: 9, rev: 1, clientUpdatedAt: 100, deviceId: 'me' }) }]);
    expect(out.metas.r1.pending).toMatchObject({ clientUpdatedAt: 300 });
    expect(out.metas.r1.rev).toBe(1);
  });

  it('surfaces item errors without dropping the pending edit', () => {
    const out = applyPushResults(metas, [{ id: 'r1', clientUpdatedAt: 100 }], [{ id: 'r1', status: 'error', code: 'QUOTA', message: '家庭同步空间已满' }]);
    expect(out.errors).toEqual([{ id: 'r1', code: 'QUOTA', message: '家庭同步空间已满' }]);
    expect(out.metas.r1.pending?.error).toBe('家庭同步空间已满');
  });
});

describe('applying remote heads', () => {
  it('adds, updates and deletes records and babies', () => {
    const start = lib([{ id: 'r1', date: '2026-01-01', height: 80 }]);
    const add = applyHead(start, remote({ id: 'r2', seq: 2 }), { profileId: 'b1', record: { id: 'r2', date: '2026-02-01', height: 85, createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' } });
    expect(add.changed).toBe(true);
    expect(add.library.profiles[0].records.map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(add.library.profiles[0].records[0].height).toBe(85); // newest first
    expect(start.profiles[0].records).toHaveLength(1); // input untouched

    const update = applyHead(add.library, remote({ id: 'r1', seq: 3, rev: 2, clientUpdatedAt: 2000 }), { profileId: 'b1', record: { id: 'r1', date: '2026-01-01', height: 82, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } });
    expect(update.library.profiles[0].records.find((r) => r.id === 'r1')?.height).toBe(82);

    const same = applyHead(update.library, remote({ id: 'r1', seq: 4 }), { profileId: 'b1', record: update.library.profiles[0].records.find((r) => r.id === 'r1') });
    expect(same.changed).toBe(false);
    expect(same.library).toBe(update.library);

    const del = applyHead(update.library, remote({ id: 'r2', seq: 5, deleted: true }), null);
    expect(del.library.profiles[0].records.map((r) => r.id)).toEqual(['r1']);
  });

  it('creates a new profile from a baby item and ignores garbage payloads', () => {
    const start = lib([]);
    const res = applyHead(start, remote({ id: 'b2', kind: 'baby', seq: 1 }), { baby: { id: 'b2', name: '老二', gender: 'boys', birthDate: '2025-03-01' } });
    expect(res.library.profiles.map((p) => p.baby.id)).toEqual(['b1', 'b2']);
    const bad = applyHead(res.library, remote({ id: 'b3', kind: 'baby', seq: 2 }), { baby: { id: 'b3', name: '', gender: 'x' } });
    expect(bad.changed).toBe(false);
  });

  it('keeps a placeholder profile when the last baby is tombstoned', () => {
    const start = lib([]);
    const res = applyHead(start, remote({ id: 'b1', kind: 'baby', deleted: true }), null);
    expect(res.library.profiles).toHaveLength(1);
    expect(res.library.activeProfileId).toBe(res.library.profiles[0].baby.id);
  });

  it('never lets a pending local edit be reported as a clean server head', () => {
    const pendingMeta = { id: 'r1', kind: 'record' as const, rev: 1, seq: 1, clientUpdatedAt: 100, deviceId: 'me', deleted: false, epoch: 1, pending: { plaintext: null, deleted: false, clientUpdatedAt: 300 } };
    const m = absorbRemoteMeta(pendingMeta, remote({ id: 'r1', seq: 2, rev: 2, clientUpdatedAt: 200 }));
    expect(m.rev).toBe(2);
    expect(m.pending?.clientUpdatedAt).toBe(300);
    expect(absorbRemoteMeta(undefined, remote({ id: 'r1' })).pending).toBeUndefined();
  });
});
