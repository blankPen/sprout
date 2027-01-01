/**
 * Client for the Sprout sync API plus the family operations that sit on top of
 * it: creating a family, joining by invite, pushing/pulling encrypted items,
 * key rotation after a device is revoked, and reading item history.
 *
 * The sync engine is deliberately pull-after-push and last-write-wins by
 * client timestamp (ties broken by device id, decided on the server). Every
 * superseded or losing version is archived server-side as ciphertext only.
 */
import {
  decryptItem,
  encryptItem,
  generateDeviceKeypair,
  generateFamilyKey,
  isValidFamilyKey,
  unwrapFamilyKey,
  wrapFamilyKey,
} from './crypto';
import type { DeviceKeypair } from './crypto';
import {
  FAMILY_META_ID,
  absorbRemoteMeta,
  applyHead,
  applyPushResults,
  diffLibrary,
  emptyLibrary,
  ensureProfile,
  pendingList,
  queueChanges,
} from './syncCore';
import type { PushResultItem, RemoteItem, SyncChange, SyncMetaMap } from './syncCore';
import {
  SPACE_LOCAL,
  addSpace,
  getItemMetas,
  getSession,
  getSyncState,
  removeSpace,
  saveFamilyName,
  saveItemMetas,
  saveSession,
  saveSyncState,
  saveSpaceLibrary,
} from './repo';
import type { FamilySession } from './repo';
import { newId, sanitizeLibrary } from './storage';
import type { GrowthLibrary } from './storage';

export const API_BASE = '/api/v1';
const DEVICE_NAME_CONTEXT = 'device-names';
const DEVICE_NAME_KIND = 'family';
const PUSH_BATCH = 50;
const PULL_PAGE = 200;

export class SyncError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

interface RequestOptions {
  token?: string | null;
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
}

async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new SyncError('NETWORK', '网络不可用，改动会在联网后自动同步');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  const body = (data ?? {}) as { ok?: boolean; error?: { code?: string; message?: string } };
  if (!res.ok || body.ok === false) {
    const code = body.error?.code ?? (res.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR');
    const message = body.error?.message ?? (res.status === 401 ? '设备凭证已失效' : '同步服务暂时不可用，请稍后再试');
    throw new SyncError(code, message, res.status);
  }
  return data as T;
}

/* ---------- wire types ---------- */

export interface DeviceInfo {
  id: string;
  memberId: string;
  pubkey: string;
  nameIv: string;
  nameCipher: string;
  status: 'active' | 'revoked';
  createdAt: number;
  lastSeenAt: number | null;
  revokedAt: number | null;
}

export interface MemberInfo {
  id: string;
  role: 'owner' | 'parent';
  status: string;
  createdAt: number;
}

export interface FamilyInfo {
  id: string;
  seq: number;
  keyEpoch: number;
  createdAt: number;
}

export interface FamilyResponse {
  family: FamilyInfo;
  me: { deviceId: string; memberId: string; role: 'owner' | 'parent' };
  members: MemberInfo[];
  devices: DeviceInfo[];
}

interface EnvelopeRow {
  epoch: number;
  iv: string;
  wrappedKey: string;
  senderPubkey: string;
  createdAt: number;
}

interface PushResponse {
  results: PushResultItem[];
  seq: number;
}

interface PullResponse {
  items: RemoteItem[];
  nextSince: number;
  hasMore: boolean;
}

export interface HistoryEntry {
  rev: number;
  clientUpdatedAt: number;
  deviceId: string;
  deleted: boolean;
  reason: string;
  archivedAt: number;
  epoch: number;
  iv: string;
  ciphertext: string;
  plaintext: unknown | null;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  stale: number;
  errors: { id: string; code: string; message: string }[];
  cursor: number;
}

/* ---------- helpers ---------- */

async function encryptDeviceName(fk: string, deviceId: string, name: string): Promise<{ nameIv: string; nameCipher: string }> {
  const c = await encryptItem(fk, DEVICE_NAME_CONTEXT, deviceId, DEVICE_NAME_KIND, { name: name.trim().slice(0, 24) || '设备' });
  return { nameIv: c.iv, nameCipher: c.ciphertext };
}

/** Device names may have been encrypted under any family-key epoch still in the keyring. */
export async function decryptDeviceName(session: FamilySession, device: Pick<DeviceInfo, 'id' | 'nameIv' | 'nameCipher'>): Promise<string> {
  if (!device.nameIv || !device.nameCipher) return '设备';
  for (const fk of Object.values(session.keys)) {
    try {
      const p = await decryptItem<{ name?: string }>(fk, DEVICE_NAME_CONTEXT, device.id, DEVICE_NAME_KIND, device.nameIv, device.nameCipher);
      if (p && typeof p.name === 'string' && p.name) return p.name;
    } catch {
      /* try the next epoch */
    }
  }
  return '设备';
}

function currentFk(session: FamilySession): string {
  const fk = session.keys[String(session.keyEpoch)] ?? Object.values(session.keys).sort().pop();
  if (!fk) throw new SyncError('NO_KEY', '这台设备缺少家庭密钥，请重新加入家庭');
  return fk;
}

function parseInviteLink(raw: string): { code: string; fk: string } | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text, typeof location !== 'undefined' ? location.origin : 'https://local');
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    let code = hash.get('invite') ?? '';
    let fk = hash.get('k') ?? '';
    if (!code || !fk) {
      const q = url.searchParams;
      code = q.get('invite') ?? code;
      fk = q.get('k') ?? fk;
    }
    if (!code || !isValidFamilyKey(fk)) return null;
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(code)) return null;
    return { code, fk };
  } catch {
    return null;
  }
}

export { parseInviteLink };

export function buildInviteLink(code: string, fk: string): string {
  const origin = typeof location !== 'undefined' ? location.origin : 'https://sprout.529629354.workers.dev';
  return `${origin}/#invite=${code}&k=${fk}`;
}

/* ---------- family lifecycle ---------- */

export async function createFamily(library: GrowthLibrary, familyName: string, deviceName: string): Promise<FamilySession> {
  const familyId = newId();
  const memberId = newId();
  const deviceId = newId();
  const keypair = await generateDeviceKeypair();
  const fk = generateFamilyKey();
  const name = await encryptDeviceName(fk, deviceId, deviceName);
  const envelope = await wrapFamilyKey(fk, keypair, keypair.publicKey, familyId, 1, deviceId);
  const res = await api<{ token: string }>('/families', {
    method: 'POST',
    body: { familyId, memberId, deviceId, pubkey: keypair.publicKey, nameIv: name.nameIv, nameCipher: name.nameCipher, envelope },
  });
  const session: FamilySession = {
    familyId,
    memberId,
    deviceId,
    token: res.token,
    role: 'owner',
    publicKey: keypair.publicKey,
    privateKeyJwk: keypair.privateKeyJwk,
    keyEpoch: 1,
    keys: { '1': fk },
    joinedAt: Date.now(),
  };
  await saveSession(session);
  await addSpace({ id: familyId, kind: 'family', familyId }, library);
  const cleanName = familyName.trim().slice(0, 24) || '我们的家';
  await saveFamilyName(familyId, cleanName);
  const now = Date.now();
  const changes: SyncChange[] = [
    { id: FAMILY_META_ID, kind: 'family', plaintext: { name: cleanName }, deleted: false, clientUpdatedAt: now },
    ...diffLibrary(emptyLibrary(), library, now),
  ];
  await saveItemMetas(familyId, queueChanges({}, changes));
  await saveSyncState(familyId, { cursor: 0, lastSyncAt: null });
  return session;
}

export async function joinFamily(inviteLink: string, deviceName: string): Promise<{ session: FamilySession; library: GrowthLibrary }> {
  const invite = parseInviteLink(inviteLink);
  if (!invite) throw new SyncError('BAD_INVITE', '邀请链接不完整，请让家人重新发一次完整链接');
  const keypair = await generateDeviceKeypair();
  const deviceId = newId();
  const name = await encryptDeviceName(invite.fk, deviceId, deviceName);
  const res = await api<{ token: string; familyId: string; memberId: string; role: 'owner' | 'parent'; keyEpoch: number; seq: number }>('/invites/redeem', {
    method: 'POST',
    body: { code: invite.code, deviceId, pubkey: keypair.publicKey, nameIv: name.nameIv, nameCipher: name.nameCipher },
  });
  const session: FamilySession = {
    familyId: res.familyId,
    memberId: res.memberId,
    deviceId,
    token: res.token,
    role: res.role,
    publicKey: keypair.publicKey,
    privateKeyJwk: keypair.privateKeyJwk,
    keyEpoch: res.keyEpoch,
    keys: { [String(res.keyEpoch)]: invite.fk },
    joinedAt: Date.now(),
  };
  // Self-envelope so this device can recover its key later without the link.
  const envelope = await wrapFamilyKey(invite.fk, keypair, keypair.publicKey, res.familyId, res.keyEpoch, deviceId);
  await api('/keys/envelopes', { token: session.token, method: 'POST', body: { envelopes: [{ deviceId, epoch: res.keyEpoch, iv: envelope.iv, wrappedKey: envelope.wrappedKey }] } });
  await saveSession(session);
  const empty = emptyLibrary();
  const library: GrowthLibrary = { ...empty, activeProfileId: '', profiles: [], revision: 0 };
  await addSpace({ id: res.familyId, kind: 'family', familyId: res.familyId }, library);
  await saveItemMetas(res.familyId, {});
  await saveSyncState(res.familyId, { cursor: 0, lastSyncAt: null });
  // Pull the latest key epoch envelopes in case the family rotated while the invite was pending.
  try {
    await refreshKeys(session);
  } catch {
    /* first sync will retry */
  }
  await saveSpaceLibrary(res.familyId, library);
  return { session, library };
}

/** Pulls envelopes from the server and unwraps any epoch missing from the keyring. */
export async function refreshKeys(session: FamilySession): Promise<FamilySession> {
  const res = await api<{ envelopes: EnvelopeRow[] }>('/keys/envelopes', { token: session.token });
  const me: DeviceKeypair = { publicKey: session.publicKey, privateKeyJwk: session.privateKeyJwk };
  let changed = false;
  let maxEpoch = session.keyEpoch;
  for (const env of res.envelopes) {
    const key = String(env.epoch);
    if (session.keys[key]) {
      if (env.epoch > maxEpoch) maxEpoch = env.epoch;
      continue;
    }
    const fk = await unwrapFamilyKey(me, env.senderPubkey, session.familyId, env.epoch, session.deviceId, { iv: env.iv, wrappedKey: env.wrappedKey });
    if (fk) {
      session.keys[key] = fk;
      changed = true;
      if (env.epoch > maxEpoch) maxEpoch = env.epoch;
    }
  }
  if (maxEpoch !== session.keyEpoch) {
    session.keyEpoch = maxEpoch;
    changed = true;
  }
  if (changed) await saveSession(session);
  return session;
}

export async function updateDeviceName(session: FamilySession, name: string): Promise<void> {
  const enc = await encryptDeviceName(currentFk(session), session.deviceId, name);
  await api('/devices/me/name', { token: session.token, method: 'POST', body: enc });
}

export async function fetchFamily(session: FamilySession): Promise<FamilyResponse> {
  return api<FamilyResponse>('/family', { token: session.token });
}

export async function createInvite(session: FamilySession, kind: 'parent' | 'device'): Promise<{ link: string; code: string; expiresAt: number }> {
  const body = kind === 'device' ? { memberId: session.memberId } : { role: 'parent' };
  const res = await api<{ code: string; expiresAt: number }>('/invites', { token: session.token, method: 'POST', body });
  const fk = session.keys[String(session.keyEpoch)] ?? currentFk(session);
  return { link: buildInviteLink(res.code, fk), code: res.code, expiresAt: res.expiresAt };
}

export async function revokeDevice(session: FamilySession, targetDeviceId: string): Promise<{ rotated: boolean }> {
  await api(`/devices/${encodeURIComponent(targetDeviceId)}/revoke`, { token: session.token, method: 'POST', body: {} });
  if (targetDeviceId === session.deviceId) return { rotated: false };
  // Rotate so the removed device cannot read anything written from now on.
  const rotated = await rotateFamilyKey(session);
  return { rotated };
}

export async function rotateFamilyKey(session: FamilySession): Promise<boolean> {
  const fam = await fetchFamily(session);
  const active = fam.devices.filter((d) => d.status === 'active');
  if (!active.some((d) => d.id === session.deviceId)) return false;
  const newEpoch = Math.max(session.keyEpoch, fam.family.keyEpoch) + 1;
  const newFk = generateFamilyKey();
  const me: DeviceKeypair = { publicKey: session.publicKey, privateKeyJwk: session.privateKeyJwk };
  const envelopes = [];
  for (const d of active) {
    const wrapped = await wrapFamilyKey(newFk, me, d.pubkey, session.familyId, newEpoch, d.id);
    envelopes.push({ deviceId: d.id, epoch: newEpoch, iv: wrapped.iv, wrappedKey: wrapped.wrappedKey });
  }
  const res = await api<{ keyEpoch: number }>('/keys/envelopes', { token: session.token, method: 'POST', body: { envelopes } });
  session.keys[String(newEpoch)] = newFk;
  session.keyEpoch = Math.max(newEpoch, res.keyEpoch);
  await saveSession(session);
  return true;
}

export async function deleteFamilyRemote(session: FamilySession): Promise<void> {
  await api('/family', { token: session.token, method: 'DELETE' });
}

export async function leaveFamily(familyId: string, deleteRemote: boolean): Promise<void> {
  const session = await getSession(familyId);
  if (session && deleteRemote) {
    try {
      await deleteFamilyRemote(session);
    } catch (e) {
      if (!(e instanceof SyncError && e.code === 'FORBIDDEN')) throw e;
    }
  }
  await removeSpace(familyId);
}

/* ---------- encrypt/decrypt with keyring ---------- */

async function decryptAny(session: FamilySession, itemId: string, kind: string, epoch: number, iv: string, ciphertext: string): Promise<unknown> {
  const key = session.keys[String(epoch)];
  if (!key) throw new SyncError('KEY_MISSING', '需要更新密钥');
  try {
    return await decryptItem(key, session.familyId, itemId, kind, iv, ciphertext);
  } catch {
    throw new SyncError('KEY_MISSING', '无法解开这条数据');
  }
}

/* ---------- push / pull ---------- */

export async function pushPending(session: FamilySession, metas: SyncMetaMap): Promise<{ metas: SyncMetaMap; report: Pick<SyncReport, 'pushed' | 'stale' | 'errors'> }> {
  const report = { pushed: 0, stale: 0, errors: [] as SyncReport['errors'] };
  const pending = pendingList(metas);
  if (pending.length === 0) return { metas, report };
  const fk = currentFk(session);
  for (let i = 0; i < pending.length; i += PUSH_BATCH) {
    const batch = pending.slice(i, i + PUSH_BATCH);
    const changes = [];
    const sent: { id: string; clientUpdatedAt: number }[] = [];
    for (const { meta, pending: p } of batch) {
      const plaintext = p.deleted ? {} : (p.plaintext ?? {});
      const cipher = await encryptItem(fk, session.familyId, meta.id, meta.kind, plaintext);
      changes.push({
        id: meta.id,
        kind: meta.kind,
        clientUpdatedAt: p.clientUpdatedAt,
        epoch: session.keyEpoch,
        iv: cipher.iv,
        ciphertext: cipher.ciphertext,
        deleted: p.deleted,
      });
      sent.push({ id: meta.id, clientUpdatedAt: p.clientUpdatedAt });
    }
    const res = await api<PushResponse>('/sync/push', { token: session.token, method: 'POST', body: { changes } });
    const outcome = applyPushResults(metas, sent, res.results);
    metas = outcome.metas;
    await saveItemMetas(session.familyId, metas);
    report.pushed += outcome.accepted;
    report.stale += outcome.stale;
    report.errors.push(...outcome.errors);
    if (outcome.errors.length > 0) break;
  }
  return { metas, report };
}

export async function pullOnce(
  session: FamilySession,
  library: GrowthLibrary,
  metas: SyncMetaMap,
  cursor: number,
  latest?: () => GrowthLibrary,
): Promise<{ library: GrowthLibrary; metas: SyncMetaMap; cursor: number; pulled: number }> {
  let pulled = 0;
  let hasMore = true;
  const heads: Array<{ item: RemoteItem; plaintext: unknown }> = [];
  while (hasMore) {
    const res = await api<PullResponse>(`/sync/pull?since=${cursor}&limit=${PULL_PAGE}`, { token: session.token });
    for (const item of res.items) {
      const meta = metas[item.id];
      if (meta?.pending) {
        // Local edit still waiting to be pushed: keep it; the next push decides.
        metas = { ...metas, [item.id]: { ...absorbRemoteMeta(meta, item), pending: meta.pending } };
        continue;
      }
      if (item.id === FAMILY_META_ID && item.kind === 'family') {
        if (!item.deleted) {
          try {
            const p = (await decryptAny(session, item.id, item.kind, item.epoch, item.iv, item.ciphertext)) as { name?: string };
            if (p?.name) await saveFamilyName(session.familyId, String(p.name).slice(0, 24));
          } catch {
            /* a device without the right key keeps its cached name */
          }
        }
        metas = { ...metas, [item.id]: absorbRemoteMeta(meta, item) };
        pulled += 1;
        continue;
      }
      let plaintext: unknown = null;
      if (!item.deleted) {
        const key = session.keys[String(item.epoch)];
        if (!key) throw new SyncError('KEY_MISSING', '需要更新密钥');
        try {
          plaintext = await decryptItem(key, session.familyId, item.id, item.kind, item.iv, item.ciphertext);
        } catch {
          throw new SyncError('KEY_MISSING', '无法解开这条数据');
        }
      }
      heads.push({ item, plaintext });
      metas = { ...metas, [item.id]: absorbRemoteMeta(meta, item) };
      pulled += 1;
    }
    cursor = res.nextSince;
    hasMore = res.hasMore;
  }
  // Fold the pulled heads onto the newest local library so edits made while
  // the page was in flight are kept. Profiles go first: push order follows
  // item ids, so a record can arrive before the baby it belongs to.
  let next = latest ? latest() : library;
  for (const h of heads) if (h.item.kind === 'baby') next = applyHead(next, h.item, h.plaintext, false).library;
  for (const h of heads) if (h.item.kind !== 'baby') next = applyHead(next, h.item, h.plaintext, false).library;
  // The family has no babies left: show the same local placeholder a single
  // device gets, without uploading it until the user edits it.
  if (heads.length > 0) next = ensureProfile(next);
  return { library: next, metas, cursor, pulled };
}

export async function syncFamily(familyId: string, library: GrowthLibrary, latest?: () => GrowthLibrary): Promise<{ library: GrowthLibrary; report: SyncReport }> {
  let session = await getSession(familyId);
  if (!session) throw new SyncError('NO_SESSION', '找不到这台设备的家庭凭证');
  let metas = await getItemMetas(familyId);
  const state = await getSyncState(familyId);
  let cursor = state.cursor;

  // Pick up any key rotation done by another device before pushing.
  try {
    session = await refreshKeys(session);
  } catch (e) {
    if (e instanceof SyncError && e.code === 'DEVICE_REVOKED') throw e;
  }

  // Push first so that a stale local edit is archived on the server (never lost)
  // before we overwrite it with the winning remote head.
  const pushRes = await pushPending(session, metas);
  metas = pushRes.metas;

  let pulled = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await pullOnce(session, library, metas, cursor, latest);
      library = res.library;
      metas = res.metas;
      cursor = res.cursor;
      pulled = res.pulled;
      break;
    } catch (e) {
      if (e instanceof SyncError && e.code === 'KEY_MISSING' && attempt === 0) {
        session = await refreshKeys(session);
        library = latest ? latest() : library;
        continue;
      }
      throw e;
    }
  }

  // Merge pending edits queued while we were talking to the server.
  const fresh = await getItemMetas(familyId);
  for (const [id, fm] of Object.entries(fresh)) {
    if (!fm.pending) continue;
    const mine = metas[id];
    if (!mine) metas = { ...metas, [id]: fm };
    else if (!mine.pending || fm.pending.clientUpdatedAt > mine.pending.clientUpdatedAt) metas = { ...metas, [id]: { ...mine, pending: fm.pending } };
  }
  await saveItemMetas(familyId, metas);
  await saveSyncState(familyId, { cursor, lastSyncAt: Date.now() });
  await saveSpaceLibrary(familyId, library);
  return {
    library,
    report: { pushed: pushRes.report.pushed, pulled, stale: pushRes.report.stale, errors: pushRes.report.errors, cursor },
  };
}

/* ---------- history ---------- */

export async function fetchHistory(session: FamilySession, itemId: string): Promise<HistoryEntry[]> {
  const res = await api<{ history: Omit<HistoryEntry, 'plaintext'>[] }>(`/items/${encodeURIComponent(itemId)}/history`, { token: session.token });
  const entries: HistoryEntry[] = [];
  for (const h of res.history) {
    let plaintext: unknown = null;
    if (!h.deleted) {
      try {
        plaintext = await decryptAny(session, itemId, 'record', h.epoch, h.iv, h.ciphertext);
      } catch {
        plaintext = null;
      }
    }
    entries.push({ ...h, plaintext });
  }
  return entries;
}

/** Re-validates an untrusted decrypted payload from history. */
export function cleanHistoryRecord(plaintext: unknown): { profileId: string; record: import('./storage').GrowthRecord } | null {
  const p = plaintext as { profileId?: unknown; record?: unknown } | null;
  if (!p || typeof p.profileId !== 'string' || !p.record || typeof p.record !== 'object') return null;
  const lib = sanitizeLibrary({
    schemaVersion: 2,
    activeProfileId: 'x',
    updatedAt: new Date().toISOString(),
    revision: 0,
    profiles: [{ schemaVersion: 2, baby: { id: p.profileId, name: 'x', gender: 'girls', birthDate: '2000-01-01' }, records: [p.record] }],
  });
  const rec = lib?.profiles[0]?.records[0];
  return rec ? { profileId: p.profileId, record: rec } : null;
}

export { SPACE_LOCAL };
