import { describe, expect, it } from 'vitest';
import { describeMicError } from './micError';
import type { MicErrorEnv } from './micError';

const base: MicErrorEnv = { standalone: false, android: false, ios: false, secure: true, hasMediaDevices: true };
const denied = { name: 'NotAllowedError', message: 'Permission denied' };

describe('describeMicError', () => {
  it('guides Android PWA users to the system app permission', () => {
    const p = describeMicError(denied, { ...base, standalone: true, android: true });
    expect(p.kind).toBe('denied');
    expect(p.message).toContain('系统设置');
    expect(p.steps.join('\n')).toContain('应用管理');
    expect(p.steps.join('\n')).toContain('录音');
    expect(p.steps.join('\n')).toContain('小米');
    expect(p.steps.join('\n')).toContain('小芽日记');
    expect(p.steps.join('\n')).toContain('再说一次');
  });

  it('guides iOS home-screen app users to Settings', () => {
    const p = describeMicError(denied, { ...base, standalone: true, ios: true });
    expect(p.kind).toBe('denied');
    expect(p.steps[0]).toContain('设置');
    expect(p.steps[0]).toContain('麦克风');
  });

  it('guides browser tab users to the address-bar site settings', () => {
    const p = describeMicError(denied, base);
    expect(p.kind).toBe('denied');
    expect(p.steps[0]).toContain('地址栏');
    expect(p.steps.join('\n')).toContain('再说一次');
    expect(p.steps.join('\n')).not.toContain('说完了');
  });

  it('maps other getUserMedia failures', () => {
    expect(describeMicError({ name: 'NotFoundError' }, base).kind).toBe('not-found');
    expect(describeMicError({ name: 'NotReadableError' }, base).kind).toBe('busy');
    expect(describeMicError({ name: 'Error', message: 'mic-unsupported' }, base).kind).toBe('unsupported');
    expect(describeMicError({ name: 'Error', message: 'mic-insecure' }, base).kind).toBe('insecure');
    expect(describeMicError({ name: 'AbortError' }, base).kind).toBe('unknown');
  });
});
