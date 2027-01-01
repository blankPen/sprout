/** Friendly default name for this browser/device, stored per origin. */
const KEY = 'sprout.growth.device.v1';

export interface BackupDeviceInfo {
  id: string;
  name: string;
}

export function detectDeviceName(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android 手机';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows 电脑';
  if (/Linux/i.test(ua)) return 'Linux 电脑';
  return '浏览器';
}

export function loadDeviceInfo(storage?: Pick<Storage, 'getItem' | 'setItem'>): BackupDeviceInfo {
  try {
    const store = storage ?? window.localStorage;
    const text = store.getItem(KEY);
    if (text) {
      const parsed = JSON.parse(text) as Partial<BackupDeviceInfo> | null;
      if (parsed && typeof parsed.id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(parsed.id)) {
        const name = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 24) : detectDeviceName();
        return { id: parsed.id, name };
      }
    }
  } catch {
    /* fall through to a fresh identity */
  }
  const id = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const fresh: BackupDeviceInfo = { id, name: detectDeviceName() };
  try {
    (storage ?? window.localStorage).setItem(KEY, JSON.stringify(fresh));
  } catch {
    /* ignore */
  }
  return fresh;
}
