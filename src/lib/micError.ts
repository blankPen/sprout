export type MicProblemKind = 'denied' | 'unsupported' | 'insecure' | 'not-found' | 'busy' | 'unknown';

export interface MicProblem {
  kind: MicProblemKind;
  message: string;
  /** Concrete steps the user can follow to re-enable the microphone. */
  steps: string[];
}

export interface MicErrorEnv {
  standalone: boolean;
  android: boolean;
  ios: boolean;
  secure: boolean;
  hasMediaDevices: boolean;
}

const SITE_URL = 'https://xiaoya.openz.top/';

export function detectMicEnv(): MicErrorEnv {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const android = /Android/i.test(ua);
  const ios =
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
  let standalone = false;
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    standalone = Boolean(nav.standalone) || window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    standalone = false;
  }
  const secure = typeof window === 'undefined' ? true : window.isSecureContext !== false;
  const hasMediaDevices =
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
  return { standalone, android, ios, secure, hasMediaDevices };
}

function deniedSteps(env: MicErrorEnv): string[] {
  if (env.standalone && env.ios) {
    return [
      '打开系统「设置」→「小芽日记」→ 打开「麦克风」；找不到时，到「设置 → 隐私与安全性 → 麦克风」里开启。',
      '回到小芽日记，点「再说一次」。',
    ];
  }
  if (env.standalone && env.android) {
    return [
      '打开系统「设置」→「应用设置」→「授权管理」→「权限管理」→「录音」（有的机型叫「麦克风」）→ 找到「小芽日记」→ 允许；也可以到「应用管理」→「小芽日记」→「权限管理」里开启（小米 / 红米在「录音」里找）。',
      `如果列表里找不到「小芽日记」：权限归浏览器管。用 Chrome 打开 ${SITE_URL} → 点地址栏左侧的图标 →「权限」→「麦克风」→「允许」，并在系统设置里允许 Chrome 使用「麦克风 / 录音」。`,
      '回到小芽日记，点「再说一次」；还不行就关掉小芽日记再重新打开一次。',
    ];
  }
  if (env.standalone) {
    return ['在系统设置里找到小芽日记，把麦克风权限改为允许。', '回到小芽日记，点「再说一次」。'];
  }
  if (env.ios) {
    return [
      '在 Safari 里点地址栏的「大小」按钮 →「网站设置」→「麦克风」→「允许」；或到系统「设置 → Safari 浏览器 → 麦克风」开启。',
      '回到小芽日记，点「再说一次」。',
    ];
  }
  return [
    '点地址栏左侧的图标（锁或调节按钮）→「网站设置」或「权限」→ 把「麦克风」改为「允许」。',
    '刷新页面后点「再说一次」；如果还是不行，到系统设置里检查浏览器是否拥有麦克风权限。',
  ];
}

/**
 * Turn a getUserMedia failure into a user-facing explanation. Installed PWAs
 * (Android WebAPK / iOS home-screen apps) keep their own OS-level microphone
 * permission, so the recovery steps differ from an ordinary browser tab.
 */
export function describeMicError(err: { name?: string; message?: string } | null | undefined, env?: MicErrorEnv): MicProblem {
  const e = env ?? detectMicEnv();
  const name = err?.name ?? '';
  const code = err?.message ?? '';
  if (code === 'mic-unsupported') {
    return { kind: 'unsupported', message: '这个浏览器不支持语音输入，可以在下面手动填。', steps: [] };
  }
  if (code === 'mic-insecure') {
    return { kind: 'insecure', message: '当前不是 HTTPS 安全连接，浏览器不允许使用麦克风。', steps: [] };
  }
  if (!e.hasMediaDevices && (name === '' || name === 'TypeError')) {
    return { kind: 'unsupported', message: '这个浏览器不支持语音输入，可以在下面手动填。', steps: [] };
  }
  if (!e.secure) {
    return { kind: 'insecure', message: '当前不是 HTTPS 安全连接，浏览器不允许使用麦克风。', steps: [] };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return {
      kind: 'denied',
      message: e.standalone ? '麦克风权限被拒绝了，需要在系统设置里重新允许。' : '麦克风权限被拒绝了，需要在浏览器里重新允许。',
      steps: deniedSteps(e),
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return { kind: 'not-found', message: '没有找到可用的麦克风，请检查设备后再试一次。', steps: [] };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return { kind: 'busy', message: '麦克风正被其他应用占用，关掉通话或录音应用后再点「再说一次」。', steps: [] };
  }
  return { kind: 'unknown', message: '麦克风没能打开，请再试一次；还不行可以在下面手动填。', steps: [] };
}
