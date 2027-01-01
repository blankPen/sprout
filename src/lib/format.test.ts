import { describe, expect, it } from 'vitest';
import { formatDelta, formatValue } from './format';

describe('formatDelta', () => {
  it('signs increases with a plus', () => {
    expect(formatDelta(92.5, 87.5)).toBe('+5');
    expect(formatDelta(83.0, 78.5)).toBe('+4.5');
  });

  it('signs decreases with a real minus', () => {
    expect(formatDelta(87.5, 88)).toBe('−0.5');
    expect(formatDelta(90, 92.25)).toBe('−2.25');
  });

  it('marks unchanged values as ±0', () => {
    expect(formatDelta(10, 10)).toBe('±0');
    expect(formatDelta(0.3, 0.1 + 0.2)).toBe('±0');
  });

  it('rounds floating point noise to two decimals', () => {
    expect(formatDelta(10.67, 10.1)).toBe('+0.57');
    expect(formatDelta(10.1, 10.67)).toBe('−0.57');
  });

  it('keeps formatValue padding-free', () => {
    expect(formatValue(108.0)).toBe('108');
    expect(formatValue(17.60)).toBe('17.6');
  });
});
