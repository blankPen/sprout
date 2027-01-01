/**
 * Pure sync bookkeeping shared by the client engine and its tests: how a local
 * library change turns into encrypted items, how push verdicts and pulled
 * heads update the per-item metadata, and how heads are folded back into a
 * GrowthLibrary. No I/O here.
 */
import { DEFAULT_BABY, SCHEMA_VERSION, defaultState } from './storage';
import type { Baby, GrowthLibrary, GrowthRecord, GrowthState } from './storage';

export type SyncKind = 'baby' | 'record' | 'family';

export interface SyncChange {
  id: string;
  kind: SyncKind;
  plaintext: unknown | null;
  deleted: boolean;
  clientUpdatedAt: number;
}

export interface PendingChange {
  plaintext: unknown | null;
  deleted: boolean;
  clientUpdatedAt: number;
  error?: string;
}

/** Everything we know about one item: the server head plus an optional unsent local edit. */
export interface ItemMeta {
  id: string;
  kind: SyncKind;
  rev: number;
  seq: number;
  clientUpdatedAt: number;
  deviceId: string;
  deleted: boolean;
  epoch: number;
  pending?: PendingChange;
}

export type SyncMetaMap = Record<string, ItemMeta>;

export interface RemoteItem {
  id: string;
  kind: SyncKind;
  seq: number;
  rev: number;
  clientUpdatedAt: number;
  deviceId: string;
  epoch: number;
  iv: string;
  ciphertext: string;
  deleted: boolean;
}

export interface PushResultItem {
  id: string;
  status: 'accepted' | 'stale' | 'error';
  item?: RemoteItem | null;
  code?: string;
  message?: string;
}

export const FAMILY_META_ID = 'family-meta';

/** LWW rule: newer client timestamp wins; ties go to the larger device id. */
export function isIncomingNewer(incoming: { clientUpdatedAt: number; deviceId: string }, current: { clientUpdatedAt: number; deviceId: string }): boolean {
  if (incoming.clientUpdatedAt !== current.clientUpdatedAt) return incoming.clientUpdatedAt > current.clientUpdatedAt;
  return incoming.deviceId > current.deviceId;
}

export function emptyLibrary(): GrowthLibrary {
  return { schemaVersion: SCHEMA_VERSION, activeProfileId: '', profiles: [], updatedAt: new Date(0).toISOString(), revision: 0 };
}

interface Flat {
  babies: Map<string, Baby>;
  records: Map<string, { profileId: string; record: GrowthRecord }>;
}

function flatten(library: GrowthLibrary): Flat {
  const babies = new Map<string, Baby>();
  const records = new Map<string, { profileId: string; record: GrowthRecord }>();
  for (const p of library.profiles) {
    babies.set(p.baby.id, p.baby);
    for (const r of p.records) records.set(r.id, { profileId: p.baby.id, record: r });
  }
  return { babies, records };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Diffs two library snapshots into item changes. Items are whole records
 * (one measurement) or whole baby profiles; removals become tombstones.
 */
export function diffLibrary(prev: GrowthLibrary, next: GrowthLibrary, clientUpdatedAt: number): SyncChange[] {
  const a = flatten(prev);
  const b = flatten(next);
  const changes: SyncChange[] = [];

  for (const [id, baby] of b.babies) {
    const before = a.babies.get(id);
    if (!before || !sameJson(before, baby)) changes.push({ id, kind: 'baby', plaintext: { baby }, deleted: false, clientUpdatedAt });
  }
  for (const id of a.babies.keys()) {
    if (!b.babies.has(id)) changes.push({ id, kind: 'baby', plaintext: null, deleted: true, clientUpdatedAt });
  }
  for (const [id, entry] of b.records) {
    const before = a.records.get(id);
    if (!before || !sameJson(before, entry)) changes.push({ id, kind: 'record', plaintext: entry, deleted: false, clientUpdatedAt });
  }
  for (const id of a.records.keys()) {
    if (!b.records.has(id)) changes.push({ id, kind: 'record', plaintext: null, deleted: true, clientUpdatedAt });
  }
  return changes;
}

/** Records local changes as pending edits on top of the known server heads. */
export function queueChanges(metas: SyncMetaMap, changes: SyncChange[]): SyncMetaMap {
  const next: SyncMetaMap = { ...metas };
  for (const c of changes) {
    const prev = next[c.id];
    const base: ItemMeta = prev ?? {
      id: c.id,
      kind: c.kind,
      rev: 0,
      seq: 0,
      clientUpdatedAt: 0,
      deviceId: '',
      deleted: false,
      epoch: 0,
    };
    next[c.id] = { ...base, kind: c.kind, pending: { plaintext: c.plaintext, deleted: c.deleted, clientUpdatedAt: c.clientUpdatedAt } };
  }
  return next;
}

export function pendingList(metas: SyncMetaMap): { meta: ItemMeta; pending: PendingChange }[] {
  return Object.values(metas)
    .filter((m): m is ItemMeta & { pending: PendingChange } => Boolean(m.pending))
    .sort((x, y) => x.pending.clientUpdatedAt - y.pending.clientUpdatedAt || (x.id < y.id ? -1 : 1))
    .map((m) => ({ meta: m, pending: m.pending }));
}

export interface PushOutcome {
  metas: SyncMetaMap;
  accepted: number;
  stale: number;
  errors: { id: string; code: string; message: string }[];
  /** True when the local library must be refreshed from the server. */
  needsPull: boolean;
}

export function applyPushResults(metas: SyncMetaMap, sent: { id: string; clientUpdatedAt: number }[], results: PushResultItem[]): PushOutcome {
  const next: SyncMetaMap = { ...metas };
  const sentAt = new Map(sent.map((s) => [s.id, s.clientUpdatedAt]));
  let accepted = 0;
  let stale = 0;
  const errors: { id: string; code: string; message: string }[] = [];
  let needsPull = false;
  for (const r of results) {
    const meta = next[r.id];
    if (!meta) continue;
    if (r.status === 'error' || !r.item) {
      errors.push({ id: r.id, code: r.code ?? 'ERROR', message: r.message ?? '同步失败' });
      if (meta.pending) next[r.id] = { ...meta, pending: { ...meta.pending, error: r.message ?? '同步失败' } };
      continue;
    }
    const head = r.item;
    const at = sentAt.get(r.id);
    const editedMeanwhile = meta.pending && at !== undefined && meta.pending.clientUpdatedAt !== at;
    const updated: ItemMeta = {
      id: head.id,
      kind: head.kind,
      rev: head.rev,
      seq: head.seq,
      clientUpdatedAt: head.clientUpdatedAt,
      deviceId: head.deviceId,
      deleted: head.deleted,
      epoch: head.epoch,
    };
    if (editedMeanwhile) updated.pending = meta.pending;
    else delete updated.pending;
    next[r.id] = updated;
    if (r.status === 'accepted') accepted += 1;
    else {
      stale += 1;
      needsPull = true;
    }
  }
  return { metas: next, accepted, stale, errors, needsPull };
}

export function absorbRemoteMeta(meta: ItemMeta | undefined, item: RemoteItem): ItemMeta {
  const head: ItemMeta = {
    id: item.id,
    kind: item.kind,
    rev: item.rev,
    seq: item.seq,
    clientUpdatedAt: item.clientUpdatedAt,
    deviceId: item.deviceId,
    deleted: item.deleted,
    epoch: item.epoch,
  };
  // A local edit made while this pull was in flight stays queued; the next
  // push decides it and archives the loser.
  if (meta?.pending) return { ...head, pending: meta.pending };
  return head;
}

export interface ApplyResult {
  library: GrowthLibrary;
  changed: boolean;
}

/** Folds one decrypted head (or tombstone) into the library. Returns a new library when something changed. */
export function applyHead(library: GrowthLibrary, item: RemoteItem, plaintext: unknown, placeholder = true): ApplyResult {
  let changed = false;
  let profiles: GrowthState[] = library.profiles;
  const cloneProfiles = () => {
    if (!changed) {
      profiles = library.profiles.map((p) => ({ ...p, baby: { ...p.baby }, records: p.records.slice() }));
      changed = true;
    }
  };

  if (item.kind === 'baby') {
    if (item.deleted) {
      if (profiles.some((p) => p.baby.id === item.id)) {
        cloneProfiles();
        profiles = profiles.filter((p) => p.baby.id !== item.id);
      }
    } else {
      const baby = (plaintext as { baby?: Baby } | null)?.baby;
      if (baby && typeof baby.id === 'string' && baby.name && (baby.gender === 'boys' || baby.gender === 'girls') && baby.birthDate) {
        const idx = profiles.findIndex((p) => p.baby.id === item.id);
        if (idx === -1) {
          cloneProfiles();
          profiles = [...profiles, { schemaVersion: SCHEMA_VERSION, baby: { ...baby }, records: [] }];
        } else if (!sameJson(profiles[idx].baby, baby)) {
          cloneProfiles();
          profiles = profiles.map((p, i) => (i === idx ? { ...p, baby: { ...baby } } : p));
        }
      }
    }
  } else if (item.kind === 'record') {
    if (item.deleted) {
      const holder = profiles.find((p) => p.records.some((r) => r.id === item.id));
      if (holder) {
        cloneProfiles();
        profiles = profiles.map((p) => (p.records.some((r) => r.id === item.id) ? { ...p, records: p.records.filter((r) => r.id !== item.id) } : p));
      }
    } else {
      const data = plaintext as { profileId?: string; record?: GrowthRecord } | null;
      const rec = data?.record;
      const profileId = data?.profileId;
      if (rec && profileId && typeof rec.id === 'string' && rec.date) {
        const target = profiles.find((p) => p.baby.id === profileId);
        if (target) {
          const existing = target.records.find((r) => r.id === rec.id);
          const elsewhere = profiles.some((p) => p.baby.id !== profileId && p.records.some((r) => r.id === rec.id));
          if (!existing || !sameJson(existing, rec) || elsewhere) {
            cloneProfiles();
            profiles = profiles.map((p) => {
              if (p.baby.id === profileId) {
                const rest = p.records.filter((r) => r.id !== rec.id);
                return { ...p, records: sortByDateDesc([...rest, { ...rec }]) };
              }
              return elsewhere ? { ...p, records: p.records.filter((r) => r.id !== rec.id) } : p;
            });
          }
        }
      }
    }
  }

  if (!changed) return { library, changed: false };
  if (profiles.length === 0 && placeholder) {
    // Never leave the app without a profile to show; this local placeholder is
    // not uploaded unless the user edits it.
    profiles = [{ schemaVersion: SCHEMA_VERSION, baby: { ...DEFAULT_BABY }, records: [] }];
  }
  const activeProfileId = profiles.some((p) => p.baby.id === library.activeProfileId) ? library.activeProfileId : (profiles[0]?.baby.id ?? '');
  return {
    changed: true,
    library: { ...library, profiles, activeProfileId, updatedAt: new Date().toISOString(), revision: library.revision + 1 },
  };
}

function sortByDateDesc(records: GrowthRecord[]): GrowthRecord[] {
  return [...records].sort((a, b) => (a.date !== b.date ? (a.date > b.date ? -1 : 1) : a.createdAt < b.createdAt ? 1 : -1));
}

/** Replaces an empty library with the neutral starter profile so the app always has something to show. */
export function ensureProfile(library: GrowthLibrary): GrowthLibrary {
  if (library.profiles.length > 0) return library;
  const profiles = [defaultState()];
  return { ...library, profiles, activeProfileId: profiles[0].baby.id, updatedAt: new Date().toISOString(), revision: library.revision + 1 };
}

export { flatten as flattenLibrary };
