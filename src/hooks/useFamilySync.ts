import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SyncError,
  createFamily as createFamilyApi,
  createInvite as createInviteApi,
  decryptDeviceName,
  fetchFamily,
  fetchHistory,
  joinFamily as joinFamilyApi,
  leaveFamily as leaveFamilyApi,
  refreshKeys,
  revokeDevice as revokeDeviceApi,
  syncFamily,
  updateDeviceName as updateDeviceNameApi,
} from '../lib/sync';
import type { FamilyResponse, HistoryEntry } from '../lib/sync';
import { diffLibrary, pendingList, queueChanges } from '../lib/syncCore';
import type { SyncMetaMap } from '../lib/syncCore';
import {
  SPACE_LOCAL,
  getActiveSpaceId,
  getFamilyName,
  getItemMetas,
  getSession,
  getSyncState,
  listSpaces,
  saveItemMetas,
  saveLibrary,
  switchSpace as repoSwitchSpace,
} from '../lib/repo';
import type { FamilySession, SpaceInfo } from '../lib/repo';
import { DEFAULT_BABY } from '../lib/storage';
import type { GrowthLibrary } from '../lib/storage';

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'error' | 'revoked';

export interface SpaceView {
  id: string;
  kind: 'local' | 'family';
  name: string;
  active: boolean;
}

export interface FamilyApi {
  activeSpace: string;
  spaces: SpaceView[];
  session: FamilySession | null;
  family: FamilyResponse | null;
  deviceNames: Record<string, string>;
  familyName: string | null;
  phase: SyncPhase;
  error: string | null;
  pendingCount: number;
  lastSyncAt: number | null;
  online: boolean;
  invite: { link: string; expiresAt: number; kind: 'parent' | 'device' } | null;
  createFamily: (familyName: string, deviceName: string) => Promise<{ ok: boolean; message?: string }>;
  joinFamily: (link: string, deviceName: string) => Promise<{ ok: boolean; message?: string }>;
  syncNow: () => Promise<void>;
  refresh: () => Promise<void>;
  makeInvite: (kind: 'parent' | 'device') => Promise<{ ok: boolean; message?: string }>;
  clearInvite: () => void;
  revoke: (deviceId: string) => Promise<{ ok: boolean; message?: string }>;
  renameDevice: (name: string) => Promise<{ ok: boolean; message?: string }>;
  leave: (deleteRemote: boolean) => Promise<{ ok: boolean; message?: string }>;
  switchSpace: (spaceId: string) => Promise<{ ok: boolean; message?: string }>;
  history: (recordId: string) => Promise<HistoryEntry[]>;
}

/** True for a fresh local space nobody has written to yet (empty or the starter profile). */
function isUntouchedPlaceholder(lib: GrowthLibrary): boolean {
  if (lib.profiles.length === 0) return true;
  if (lib.profiles.length > 1) return false;
  const p = lib.profiles[0];
  return (
    p.records.length === 0 &&
    p.baby.id === DEFAULT_BABY.id &&
    p.baby.name === DEFAULT_BABY.name &&
    p.baby.gender === DEFAULT_BABY.gender &&
    p.baby.birthDate === DEFAULT_BABY.birthDate
  );
}

const DEBOUNCE_MS = 800;
const INTERVAL_MS = 60000;

function messageOf(e: unknown): string {
  if (e instanceof SyncError) return e.message;
  if (e instanceof Error && e.message && e.message.length <= 120) return e.message;
  return '同步没有完成，请稍后再试';
}

/**
 * Owns family sync for the active space. Local edits are diffed into pending
 * items synchronously after each library change, encrypted and pushed after a
 * short debounce; pulls happen on open, on focus, on reconnect and every
 * minute while the app is visible.
 */
export function useFamilySync(library: GrowthLibrary, onReplaceLibrary: (lib: GrowthLibrary) => void): FamilyApi {
  const [activeSpace, setActiveSpace] = useState<string>(() => getActiveSpaceId());
  const [session, setSession] = useState<FamilySession | null>(null);
  const [family, setFamily] = useState<FamilyResponse | null>(null);
  const [deviceNames, setDeviceNames] = useState<Record<string, string>>({});
  const [familyName, setFamilyName] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<SpaceView[]>([]);
  const [phase, setPhase] = useState<SyncPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [invite, setInvite] = useState<{ link: string; expiresAt: number; kind: 'parent' | 'device' } | null>(null);

  const libraryRef = useRef(library);
  const activeRef = useRef(activeSpace);
  const sessionRef = useRef<FamilySession | null>(session);
  const prevLibraryRef = useRef(library);
  const prevSpaceRef = useRef(activeSpace);
  const applyingRemoteRef = useRef(false);
  const queuedRef = useRef(0);
  const syncingRef = useRef(false);
  const syncAgainRef = useRef(false);
  const queueChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceRef = useRef<number | null>(null);
  const onReplaceRef = useRef(onReplaceLibrary);
  activeRef.current = activeSpace;
  sessionRef.current = session;
  onReplaceRef.current = onReplaceLibrary;

  const refreshSpaces = useCallback(async () => {
    const list: SpaceInfo[] = listSpaces();
    const views: SpaceView[] = [];
    for (const s of list) {
      if (s.kind === 'local') views.push({ id: s.id, kind: 'local', name: '本机（不参与同步）', active: s.id === activeRef.current });
      else views.push({ id: s.id, kind: 'family', name: (await getFamilyName(s.id)) ?? '家庭', active: s.id === activeRef.current });
    }
    setSpaces(views);
  }, []);

  const refreshDeviceNames = useCallback(async (s: FamilySession, info: FamilyResponse) => {
    const names: Record<string, string> = {};
    for (const d of info.devices) names[d.id] = await decryptDeviceName(s, d);
    setDeviceNames(names);
  }, []);

  const refreshInfo = useCallback(
    async (s?: FamilySession | null) => {
      const cur = s ?? sessionRef.current;
      if (!cur) return;
      try {
        const info = await fetchFamily(cur);
        setFamily(info);
        await refreshDeviceNames(cur, info);
        const name = await getFamilyName(cur.familyId);
        setFamilyName(name);
      } catch (e) {
        if (e instanceof SyncError && e.code === 'DEVICE_REVOKED') {
          setPhase('revoked');
          setError(e.message);
        }
      }
    },
    [refreshDeviceNames],
  );

  const runSync = useCallback(async () => {
    const spaceId = activeRef.current;
    if (spaceId === SPACE_LOCAL) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setPhase('offline');
      return;
    }
    const s = await getSession(spaceId);
    if (!s) return;
    if (syncingRef.current) {
      syncAgainRef.current = true;
      return;
    }
    syncingRef.current = true;
    setPhase('syncing');
    let needAnother = false;
    try {
      await queueChainRef.current;
      const before = libraryRef.current;
      const res = await syncFamily(spaceId, before, () => libraryRef.current);
      if (activeRef.current === spaceId) {
        if (res.library !== libraryRef.current) {
          applyingRemoteRef.current = true;
          libraryRef.current = res.library;
          onReplaceRef.current(res.library);
        }
        const freshSession = await getSession(spaceId);
        if (freshSession) sessionRef.current = freshSession;
        const nextMetas = await getItemMetas(spaceId);
        setPendingCount(pendingList(nextMetas).length);
        const state = await getSyncState(spaceId);
        setLastSyncAt(state.lastSyncAt);
        const name = await getFamilyName(spaceId);
        setFamilyName(name);
        if (res.report.errors.length > 0) {
          setError(res.report.errors[0].message);
          setPhase('error');
        } else {
          setError(null);
        }
        const fresh = freshSession ?? s;
        const info = await fetchFamily(fresh);
        setFamily(info);
        await refreshDeviceNames(fresh, info);
        if (pendingList(nextMetas).some((p) => !p.pending.error)) needAnother = true;
        // Stay in "syncing" until the pass and any chained follow-up round are
        // really done, so the status never flashes "已同步" in between.
        if (res.report.errors.length === 0 && !needAnother && !syncAgainRef.current) setPhase('idle');
      }
    } catch (e) {
      if (activeRef.current === spaceId) {
        if (e instanceof SyncError && e.code === 'DEVICE_REVOKED') {
          setPhase('revoked');
          setError(e.message);
        } else if (e instanceof SyncError && e.code === 'NETWORK') {
          setPhase('offline');
          setError(null);
        } else {
          setPhase('error');
          setError(messageOf(e));
        }
      }
    } finally {
      syncingRef.current = false;
      if (syncAgainRef.current) {
        syncAgainRef.current = false;
        window.setTimeout(() => void runSync(), 60);
      } else if (needAnother) {
        window.setTimeout(() => void runSync(), DEBOUNCE_MS);
      }
      void refreshSpaces();
    }
  }, [refreshDeviceNames, refreshSpaces]);

  const scheduleSync = useCallback(
    (delay: number) => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        void runSync();
      }, delay);
    },
    [runSync],
  );

  // Queue local edits as pending items (never runs for remote-applied changes).
  useEffect(() => {
    libraryRef.current = library;
    const spaceChanged = prevSpaceRef.current !== activeRef.current;
    prevSpaceRef.current = activeRef.current;
    if (spaceChanged) {
      prevLibraryRef.current = library;
      applyingRemoteRef.current = false;
      return;
    }
    const prev = prevLibraryRef.current;
    prevLibraryRef.current = library;
    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }
    if (activeRef.current === SPACE_LOCAL || prev === library) return;
    const spaceId = activeRef.current;
    const changes = diffLibrary(prev, library, Date.now());
    if (changes.length === 0) return;
    queuedRef.current += 1;
    queueChainRef.current = queueChainRef.current
      .then(async () => {
        // A quick space switch can land the diff on the wrong family; only
        // apply it when the same space is still active.
        if (activeRef.current !== spaceId) return;
        const metas: SyncMetaMap = await getItemMetas(spaceId);
        const next = queueChanges(metas, changes);
        await saveItemMetas(spaceId, next);
        setPendingCount(pendingList(next).length);
        scheduleSync(DEBOUNCE_MS);
      })
      .catch(() => undefined)
      .finally(() => {
        queuedRef.current = Math.max(0, queuedRef.current - 1);
      });
  }, [library, activeSpace, scheduleSync]);

  // Load session + metadata whenever the active space changes, then sync once.
  useEffect(() => {
    let cancelled = false;
    if (activeSpace === SPACE_LOCAL) {
      setSession(null);
      sessionRef.current = null;
      setFamily(null);
      setDeviceNames({});
      setFamilyName(null);
      setPendingCount(0);
      setLastSyncAt(null);
      setPhase('idle');
      setError(null);
      setInvite(null);
      void refreshSpaces();
      return;
    }
    (async () => {
      const s = await getSession(activeSpace);
      if (cancelled) return;
      setSession(s);
      sessionRef.current = s;
      setInvite(null);
      setFamilyName(await getFamilyName(activeSpace));
      const state = await getSyncState(activeSpace);
      setLastSyncAt(state.lastSyncAt);
      setPendingCount(pendingList(await getItemMetas(activeSpace)).length);
      setError(null);
      setPhase('idle');
      void refreshSpaces();
      if (s) {
        const boosted = await refreshKeys(s).catch(() => s);
        if (!cancelled) {
          sessionRef.current = boosted;
          setSession({ ...boosted });
        }
        void runSync();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSpace, refreshSpaces, runSync]);

  // Reconnect / focus / periodic pull while a family space is active.
  useEffect(() => {
    if (activeSpace === SPACE_LOCAL) return;
    const onOnline = () => {
      setOnline(true);
      void runSync();
    };
    const onOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSync();
    };
    const onFocus = () => void runSync();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) void runSync();
    }, INTERVAL_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [activeSpace, runSync]);

  const adoptSpace = useCallback(
    async (spaceId: string): Promise<{ ok: boolean; message?: string }> => {
      const lib = await repoSwitchSpace(spaceId);
      if (!lib) return { ok: false, message: '找不到这份本地数据' };
      activeRef.current = spaceId;
      prevSpaceRef.current = spaceId;
      libraryRef.current = lib;
      prevLibraryRef.current = lib;
      applyingRemoteRef.current = false;
      setInvite(null);
      setActiveSpace(spaceId);
      onReplaceRef.current(lib);
      void refreshSpaces();
      return { ok: true };
    },
    [refreshSpaces],
  );

  const createFamily = useCallback(
    async (name: string, deviceName: string): Promise<{ ok: boolean; message?: string }> => {
      if (activeRef.current !== SPACE_LOCAL) return { ok: false, message: '请先切回本机档案再创建家庭' };
      try {
        const s = await createFamilyApi(libraryRef.current, name, deviceName);
        return await adoptSpace(s.familyId);
      } catch (e) {
        if (e instanceof SyncError && e.code === 'NETWORK') return { ok: false, message: '连不上同步服务，请检查网络后再试' };
        return { ok: false, message: messageOf(e) };
      }
    },
    [adoptSpace],
  );

  const joinFamily = useCallback(
    async (link: string, deviceName: string): Promise<{ ok: boolean; message?: string }> => {
      try {
        const joined = await joinFamilyApi(link, deviceName);
        const switched = await adoptSpace(joined.session.familyId);
        if (!switched.ok) return switched;
        // A fresh join starts with an empty library; the first pull fills it.
        const empty: GrowthLibrary = { schemaVersion: 2, activeProfileId: '', profiles: [], updatedAt: new Date().toISOString(), revision: 0 };
        libraryRef.current = empty;
        prevLibraryRef.current = empty;
        onReplaceRef.current(empty);
        return { ok: true };
      } catch (e) {
        if (e instanceof SyncError && e.code === 'NETWORK') return { ok: false, message: '连不上同步服务，请检查网络后再试' };
        return { ok: false, message: messageOf(e) };
      }
    },
    [adoptSpace],
  );

  const syncNow = useCallback(async () => {
    await runSync();
  }, [runSync]);

  const refresh = useCallback(async () => {
    const s = await getSession(activeRef.current);
    if (s) {
      sessionRef.current = s;
      setSession({ ...s });
      await refreshInfo(s);
    }
    void refreshSpaces();
  }, [refreshInfo, refreshSpaces]);

  const makeInvite = useCallback(async (kind: 'parent' | 'device'): Promise<{ ok: boolean; message?: string }> => {
    const s = sessionRef.current;
    if (!s) return { ok: false, message: '当前不在家庭里' };
    // Drop the previous link right away: while a new one is being generated the
    // old card must not linger, or it could be copied as if it were the new kind.
    setInvite(null);
    try {
      const res = await createInviteApi(s, kind);
      setInvite({ link: res.link, expiresAt: res.expiresAt, kind });
      return { ok: true };
    } catch (e) {
      if (e instanceof SyncError && e.code === 'NETWORK') return { ok: false, message: '连不上同步服务，请检查网络后再试' };
      return { ok: false, message: messageOf(e) };
    }
  }, []);

  const clearInvite = useCallback(() => setInvite(null), []);

  const revoke = useCallback(
    async (deviceId: string): Promise<{ ok: boolean; message?: string }> => {
      const s = sessionRef.current;
      if (!s) return { ok: false, message: '当前不在家庭里' };
      try {
        const res = await revokeDeviceApi(s, deviceId);
        const fresh = await getSession(s.familyId);
        if (fresh) {
          sessionRef.current = fresh;
          setSession({ ...fresh });
        }
        await refreshInfo();
        if (res.rotated) await runSync();
        return { ok: true };
      } catch (e) {
        return { ok: false, message: messageOf(e) };
      }
    },
    [refreshInfo, runSync],
  );

  const renameDevice = useCallback(
    async (name: string): Promise<{ ok: boolean; message?: string }> => {
      const s = sessionRef.current;
      if (!s) return { ok: false, message: '当前不在家庭里' };
      try {
        await updateDeviceNameApi(s, name);
        await refreshInfo();
        return { ok: true };
      } catch (e) {
        return { ok: false, message: messageOf(e) };
      }
    },
    [refreshInfo],
  );

  const leave = useCallback(
    async (deleteRemote: boolean): Promise<{ ok: boolean; message?: string }> => {
      const spaceId = activeRef.current;
      if (spaceId === SPACE_LOCAL) return { ok: true };
      const snapshot = libraryRef.current;
      try {
        await leaveFamilyApi(spaceId, deleteRemote);
      } catch (e) {
        return { ok: false, message: messageOf(e) };
      }
      if (sessionRef.current?.familyId === spaceId) {
        sessionRef.current = null;
        setSession(null);
      }
      await adoptSpace(SPACE_LOCAL);
      // A device that joined with an empty local space would otherwise land on
      // a blank screen: keep a plain local copy of what it could already read.
      if (snapshot.profiles.length > 0 && isUntouchedPlaceholder(libraryRef.current)) {
        saveLibrary(snapshot);
        libraryRef.current = snapshot;
        prevLibraryRef.current = snapshot;
        onReplaceRef.current(snapshot);
      }
      return { ok: true };
    },
    [adoptSpace],
  );

  const switchSpace = useCallback(
    async (spaceId: string): Promise<{ ok: boolean; message?: string }> => {
      if (spaceId === activeRef.current) return { ok: true };
      return adoptSpace(spaceId);
    },
    [adoptSpace],
  );

  const history = useCallback(async (recordId: string): Promise<HistoryEntry[]> => {
    const s = sessionRef.current;
    if (!s) return [];
    return fetchHistory(s, recordId);
  }, []);

  // Initial spaces list for the very first render.
  useEffect(() => {
    void refreshSpaces();
  }, [refreshSpaces]);

  return {
    activeSpace,
    spaces,
    session,
    family,
    deviceNames,
    familyName,
    phase,
    error,
    pendingCount,
    lastSyncAt,
    online,
    invite,
    createFamily,
    joinFamily,
    syncNow,
    refresh,
    makeInvite,
    clearInvite,
    revoke,
    renameDevice,
    leave,
    switchSpace,
    history,
  };
}
