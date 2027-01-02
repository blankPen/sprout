import { describe, expect, it } from 'vitest';
import { normalizeVoiceText, parseVoiceText } from './voiceParse';

const ctx = { today: '2027-01-02', birthDate: '2022-04-19' };

describe('normalizeVoiceText', () => {
  it('rewrites Chinese numerals including decimals', () => {
    expect(normalizeVoiceText('身高一百零八点四厘米')).toBe('身高108.4厘米');
    expect(normalizeVoiceText('体重十七斤半')).toBe('体重17.5斤');
    expect(normalizeVoiceText('头围四十九点四')).toBe('头围49.4');
  });
  it('handles colloquial shorthand and metres', () => {
    expect(normalizeVoiceText('一米零八')).toBe('108厘米');
    expect(normalizeVoiceText('一米二')).toBe('120厘米');
    expect(normalizeVoiceText('零点八米')).toBe('80厘米');
    expect(normalizeVoiceText('体重一百二')).toBe('体重120');
  });
});

describe('parseVoiceText', () => {
  it('extracts all three measurements with units', () => {
    const r = parseVoiceText('今天身高一百零八点四厘米，体重十七点五公斤，头围四十九点四厘米', ctx);
    expect(r).toMatchObject({ date: '2027-01-02', height: 108.4, weight: 17.5, head: 49.4, issues: [] });
  });
  it('converts jin to kilograms and bare values by keyword', () => {
    const r = parseVoiceText('身高一百零八体重三十五斤头围五十', ctx);
    expect(r.height).toBe(108);
    expect(r.weight).toBe(17.5);
    expect(r.head).toBe(50);
  });
  it('accepts arabic digits and cm/mm', () => {
    const r = parseVoiceText('身高 108.5cm 体重 17.2kg 头围 494 毫米', ctx);
    expect(r.height).toBe(108.5);
    expect(r.weight).toBe(17.2);
    expect(r.head).toBe(49.4);
  });
  it('parses dates and rejects future dates', () => {
    expect(parseVoiceText('昨天量的身高108', ctx).date).toBe('2027-01-01');
    expect(parseVoiceText('12月18号身高108', ctx).date).toBe('2026-12-18');
    expect(parseVoiceText('1月5号身高108', ctx).date).toBe('2026-01-05');
    const future = parseVoiceText('2027年1月5号身高108', ctx);
    expect(future.date).toBeUndefined();
    expect(future.issues.join()).toContain('日期');
  });
  it('rejects implausible values without dropping the others', () => {
    const r = parseVoiceText('身高一百八十厘米，体重十七公斤', ctx);
    expect(r.height).toBeUndefined();
    expect(r.weight).toBe(17);
    expect(r.issues.some((s) => s.includes('身高'))).toBe(true);
  });
  it('repairs common ASR homophones for measurement keywords', () => {
    const head = parseVoiceText('投为四十九点四厘米', ctx);
    expect(head.head).toBe(49.4);
    expect(head.height).toBeUndefined();
    expect(parseVoiceText('体众十七公斤', ctx).weight).toBe(17);
    expect(parseVoiceText('身搞一百零八厘米', ctx).height).toBe(108);
  });
  it('ignores unrelated speech', () => {
    const r = parseVoiceText('今天天气不错呀', ctx);
    expect(r.height).toBeUndefined();
    expect(r.weight).toBeUndefined();
    expect(r.head).toBeUndefined();
    expect(r.date).toBe('2027-01-02');
  });
});
