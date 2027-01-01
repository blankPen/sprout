import { describe, expect, it } from 'vitest';
import { EMPTY_PREVIEW_MONTHS, MIN_LOOKAHEAD_MONTHS, chartAxisMax } from './chart';

describe('chartAxisMax — show only up to the last record plus 1–2 years', () => {
  it('uses a compact 0–2 year preview when a metric has no measurements', () => {
    expect(chartAxisMax(null)).toBe(24);
    expect(chartAxisMax(undefined)).toBe(24);
    expect(EMPTY_PREVIEW_MONTHS).toBe(24);
  });

  it('extends to the first whole-year tick at least one year after the last measurement', () => {
    // 小芽 4岁8个月 (≈56.44 月龄) → 画到 6 岁, not the full 7 years
    expect(chartAxisMax(56.44)).toBe(72);
    expect(chartAxisMax(48)).toBe(60); // 4岁 → 5岁
    expect(chartAxisMax(48.1)).toBe(72); // 刚过4岁 → 6岁
    expect(chartAxisMax(24)).toBe(36); // 2岁 → 3岁
    expect(chartAxisMax(12.5)).toBe(36); // 1岁半 → 3岁
    expect(chartAxisMax(60.5)).toBe(84); // 5岁半 → 7岁
    expect(chartAxisMax(75)).toBe(96); // 6岁3个月 → 8岁
    expect(chartAxisMax(81)).toBe(96); // 表尾 6岁9个月 → 8岁
  });

  it('never goes back below the 2-year minimum for a newborn or young infant', () => {
    expect(chartAxisMax(0)).toBe(24);
    expect(chartAxisMax(0.5)).toBe(24);
    expect(chartAxisMax(5)).toBe(24);
    expect(chartAxisMax(12)).toBe(24);
  });

  it('always leaves 1–2 years of future for any age beyond the preview floor', () => {
    for (let age = 12; age <= 200; age += 0.25) {
      const max = chartAxisMax(age);
      expect(max % 12).toBe(0);
      expect(max).toBeGreaterThanOrEqual(age + MIN_LOOKAHEAD_MONTHS);
      expect(max).toBeLessThan(age + 24);
    }
  });
});
