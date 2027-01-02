/**
 * "清除本地缓存": wipes everything this app keeps on this device — IndexedDB
 * (all spaces, records, family credentials and keys), the localStorage mirror
 * and flags, and the service worker's offline page cache. Cloud families are
 * not deleted; the device only revokes its own membership there (best effort,
 * so the family list does not keep showing a device that no longer has keys).
 */
import { getSession, listSpaces, resetRepo } from './repo';
import { revokeDevice } from './sync';

const LOCAL_KEY_PREFIX = 'sprout.';
const REVOKE_TIMEOUT_MS = 2500;

export interface ResetResult {
  ok: boolean;
  message?: string;
}

async function revokeOwnDevices(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const families = listSpaces().filter((s) => s.kind === 'family');
  await Promise.all(
    families.map(async (space) => {
      const session = await getSession(space.id);
      if (!session) return;
      try {
        await Promise.race([
          revokeDevice(session, session.deviceId),
          new Promise<void>((resolve) => window.setTimeout(resolve, REVOKE_TIMEOUT_MS)),
        ]);
      } catch {
        /* offline, already revoked or last device: local wipe still proceeds */
      }
    }),
  );
}

export async function clearLocalSiteData(): Promise<ResetResult> {
  await revokeOwnDevices();
  if (!(await resetRepo())) {
    return { ok: false, message: '没能清除这台设备上的数据，请检查浏览器是否允许网站数据后再试。' };
  }
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(LOCAL_KEY_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    /* storage disabled: nothing more to remove here */
  }
  // Without a network the precached shell is what lets the page reload at all,
  // so the offline cache is only dropped when it can be fetched again.
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      /* Cache Storage unavailable: local data is still cleared */
    }
  }
  return { ok: true };
}
