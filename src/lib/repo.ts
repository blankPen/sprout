/**
 * Device-local repository. IndexedDB is the source of truth; the active
 * library is also mirrored to the old localStorage key so older builds, QA
 * scripts and a one-time upgrade from the S3-era app keep working.
 *
 * A device can hold several "spaces": the private local space ('local', no
 * account) and any family spaces it has created or joined. Each space has its
 * own GrowthLibrary snapshot.
 */
import { kvClear, kvDel, kvGet, kvKeys, kvSet } from './idb';
import { STORAGE_KEY, defaultLibrary, sanitizeLibrary } from './storage';
import type { GrowthLibrary } from './storage';

export const SPACE_LOCAL = 'local';

export interface SpaceInfo {
  id: string;
  kind: 'local' | 'family';
  familyId?: string;
}

export interface FamilySession {
  familyId: string;
  memberId: string;
  deviceId: string;
  token: string;
  role: 'owner' | 'parent';
  /** Legacy fields from the old ECDH key-envelope flow; no longer written. */
  publicKey?: string;
  privateKeyJwk?: JsonWebKey;
  keyEpoch: number;
  /** epoch (as string) → family key (base64url). Old epochs stay for reading old items. */
  keys: Record<string, string>;
  joinedAt: number;
}

export interface SyncState {
  cursor: number;
  lastSyncAt: number | null;
}

const K_ACTIVE = 'meta:activeSpace';
const K_SPACES = 'meta:spaces';
const libKey = (spaceId: string) => `space:${spaceId}:library`;
const sessionKey = (familyId: string) => `session:${familyId}`;
const syncKey = (familyId: string) => `sync:${familyId}:state`;
const metaKey = (familyId: string) => `sync:${familyId}:meta`;
const familyNameKey = (familyId: string) => `space:${familyId}:familyName`;

let activeSpace = SPACE_LOCAL;
let spaces: SpaceInfo[] = [{ id: SPACE_LOCAL, kind: 'local' }];
let current: GrowthLibrary = defaultLibrary();
let booted = false;
let memoryOnly = false;

function mirror(library: GrowthLibrary): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch {
    return false;
  }
}

function readLegacy(): GrowthLibrary | null {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    return sanitizeLibrary(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Loads the device state from IndexedDB. Call once before rendering. */
export async function bootRepo(): Promise<void> {
  if (booted) return;
  booted = true;
  try {
    const storedSpaces = await kvGet<SpaceInfo[]>(K_SPACES);
    if (Array.isArray(storedSpaces) && storedSpaces.length > 0) {
      spaces = storedSpaces.filter((s) => s && typeof s.id === 'string' && (s.kind === 'local' || s.kind === 'family'));
      if (!spaces.some((s) => s.id === SPACE_LOCAL)) spaces = [{ id: SPACE_LOCAL, kind: 'local' }, ...spaces];
    }
    const storedActive = await kvGet<string>(K_ACTIVE);
    activeSpace = typeof storedActive === 'string' && spaces.some((s) => s.id === storedActive) ? storedActive : SPACE_LOCAL;

    // Local space: adopt the legacy localStorage library when it differs from
    // what IndexedDB has (first upgrade, or a test seeding localStorage).
    let local = await kvGet<GrowthLibrary>(libKey(SPACE_LOCAL));
    const legacy = readLegacy();
    if (legacy && JSON.stringify(legacy) !== JSON.stringify(local)) {
      local = legacy;
      void kvSet(libKey(SPACE_LOCAL), local);
    }
    if (!local) {
      local = defaultLibrary();
      void kvSet(libKey(SPACE_LOCAL), local);
    }

    if (activeSpace === SPACE_LOCAL) {
      current = local;
      mirror(current);
    } else {
      const fam = await kvGet<GrowthLibrary>(libKey(activeSpace));
      current = fam ?? local;
      if (!fam) {
        activeSpace = SPACE_LOCAL;
        void kvSet(K_ACTIVE, activeSpace);
      }
      mirror(current);
    }
    void kvSet(K_SPACES, spaces);
  } catch {
    memoryOnly = true;
    current = readLegacy() ?? defaultLibrary();
    activeSpace = SPACE_LOCAL;
    spaces = [{ id: SPACE_LOCAL, kind: 'local' }];
  }
}

export function isMemoryOnly(): boolean {
  return memoryOnly;
}

/**
 * Wipes every space, session, key and sync state stored on this device and
 * puts the repository back to a fresh local space. Returns false if
 * IndexedDB refused the clear (the stored data would come back on reload).
 */
export async function resetRepo(): Promise<boolean> {
  const cleared = await kvClear();
  if (!cleared) return false;
  activeSpace = SPACE_LOCAL;
  spaces = [{ id: SPACE_LOCAL, kind: 'local' }];
  current = defaultLibrary();
  memoryOnly = false;
  return true;
}

export function getActiveSpaceId(): string {
  return activeSpace;
}

export function getSpaceInfo(id = activeSpace): SpaceInfo | undefined {
  return spaces.find((s) => s.id === id);
}

export function listSpaces(): SpaceInfo[] {
  return spaces.slice();
}

export function getLibrary(): GrowthLibrary {
  return current;
}

/** Persists the active space's library. Returns false only when nothing could be stored. */
export function saveLibrary(library: GrowthLibrary): boolean {
  current = library;
  const mirrored = mirror(library);
  void kvSet(libKey(activeSpace), library);
  return mirrored || !memoryOnly;
}

export async function saveSpaceLibrary(spaceId: string, library: GrowthLibrary): Promise<void> {
  if (spaceId === activeSpace) {
    saveLibrary(library);
  } else {
    await kvSet(libKey(spaceId), library);
  }
}

export async function switchSpace(spaceId: string): Promise<GrowthLibrary | null> {
  if (!spaces.some((s) => s.id === spaceId)) return null;
  if (spaceId !== activeSpace) {
    await kvSet(libKey(activeSpace), current);
    const next = await kvGet<GrowthLibrary>(libKey(spaceId));
    if (!next) return null;
    activeSpace = spaceId;
    current = next;
    await kvSet(K_ACTIVE, activeSpace);
    mirror(current);
  }
  return current;
}

export async function addSpace(info: SpaceInfo, library: GrowthLibrary): Promise<void> {
  if (!spaces.some((s) => s.id === info.id)) spaces = [...spaces, info];
  await kvSet(K_SPACES, spaces);
  await kvSet(libKey(info.id), library);
}

/** Removes a family space (and its session/keys) from this device. Never removes the local space. */
export async function removeSpace(spaceId: string): Promise<void> {
  if (spaceId === SPACE_LOCAL) return;
  spaces = spaces.filter((s) => s.id !== spaceId);
  await kvSet(K_SPACES, spaces);
  await kvDel(libKey(spaceId));
  await kvDel(sessionKey(spaceId));
  await kvDel(syncKey(spaceId));
  await kvDel(metaKey(spaceId));
  await kvDel(familyNameKey(spaceId));
  if (activeSpace === spaceId) {
    activeSpace = SPACE_LOCAL;
    await kvSet(K_ACTIVE, activeSpace);
    const local = await kvGet<GrowthLibrary>(libKey(SPACE_LOCAL));
    current = local ?? defaultLibrary();
    mirror(current);
  }
}

/* ---------- family sessions ---------- */

export async function getSession(familyId: string): Promise<FamilySession | null> {
  const s = await kvGet<FamilySession>(sessionKey(familyId));
  return s && typeof s.familyId === 'string' && s.token ? s : null;
}

export async function saveSession(session: FamilySession): Promise<void> {
  await kvSet(sessionKey(session.familyId), session);
}

export async function listFamilyIds(): Promise<string[]> {
  const keys = await kvKeys('session:');
  return keys.map((k) => k.slice('session:'.length));
}

/* ---------- sync state per family ---------- */

export async function getSyncState(familyId: string): Promise<SyncState> {
  const s = await kvGet<SyncState>(syncKey(familyId));
  return { cursor: typeof s?.cursor === 'number' ? s.cursor : 0, lastSyncAt: typeof s?.lastSyncAt === 'number' ? s.lastSyncAt : null };
}

export async function saveSyncState(familyId: string, state: SyncState): Promise<void> {
  await kvSet(syncKey(familyId), state);
}

export async function getItemMetas(familyId: string): Promise<Record<string, import('./syncCore').ItemMeta>> {
  return (await kvGet<Record<string, import('./syncCore').ItemMeta>>(metaKey(familyId))) ?? {};
}

export async function saveItemMetas(familyId: string, metas: Record<string, import('./syncCore').ItemMeta>): Promise<void> {
  await kvSet(metaKey(familyId), metas);
}

export async function getFamilyName(familyId: string): Promise<string | null> {
  const v = await kvGet<string>(familyNameKey(familyId));
  return typeof v === 'string' && v ? v : null;
}

export async function saveFamilyName(familyId: string, name: string): Promise<void> {
  await kvSet(familyNameKey(familyId), name);
}
