import { describe, expect, it } from 'vitest';
import {
  LEVEL_META,
  coverage,
  describeMedianGap,
  describeShare,
  estimatePercentile,
  evaluate,
  formatPercentileNumber,
  getAnchors,
  getSdAnchors,
  percentilesAt,
  STANDARD_METRICS,
} from './standards';
import type { Sex } from './standards';

const SEXES: Sex[] = ['girls', 'boys'];

describe('WS/T 423-2022 extracted tables', () => {
  it('has the published month grid for both sexes', () => {
    for (const sex of SEXES) {
      for (const metric of ['weight', 'height'] as const) {
        const months = getAnchors(metric, sex).map((a) => a.month);
        expect(months[0]).toBe(0);
        expect(months[24]).toBe(24);
        expect(months[months.length - 1]).toBe(81);
        expect(months.length).toBe(44);
      }
      expect(getAnchors('head', sex).map((a) => a.month)).toEqual([...Array.from({ length: 25 }, (_, i) => i), 27, 30, 33, 36]);
      expect(getSdAnchors('head', sex).length).toBe(29);
    }
  });

  it('matches spot-checked values read from the official PDF', () => {
    // Table A.4 girls: 3岁3月 → P3 91.5, P50 98.2, P97 104.9
    expect(percentilesAt('height', 'girls', 39)).toEqual([91.5, 93.6, 95.8, 98.2, 100.6, 102.8, 104.9]);
    // Table A.2 girls: 3岁3月 → P3 12.0, P50 14.7
    expect(percentilesAt('weight', 'girls', 39)?.slice(0, 4)).toEqual([12.0, 12.7, 13.6, 14.7]);
    // Table A.3 boys: 3岁3月 → P50 99.5
    expect(percentilesAt('height', 'boys', 39)?.[3]).toBe(99.5);
    // Table A.12 girls: 3岁 → P50 48.5 ; Table A.11 boys: 0月 → P50 34.3
    expect(percentilesAt('head', 'girls', 36)?.[3]).toBe(48.5);
    expect(percentilesAt('head', 'boys', 0)?.[3]).toBe(34.3);
  });

  it('every percentile row is strictly increasing', () => {
    for (const sex of SEXES) {
      for (const metric of STANDARD_METRICS) {
        for (const a of getAnchors(metric, sex)) {
          const v = [a.p3, a.p10, a.p25, a.p50, a.p75, a.p90, a.p97];
          expect(v.every((x, i) => i === 0 || x > v[i - 1])).toBe(true);
        }
      }
    }
  });

  it('covers weight/height through 6y9m and head through 3y only', () => {
    expect(coverage('height')).toEqual({ min: 0, max: 81 });
    expect(coverage('weight')).toEqual({ min: 0, max: 81 });
    expect(coverage('head')).toEqual({ min: 0, max: 36 });
    expect(percentilesAt('height', 'girls', 81)).not.toBeNull();
    expect(percentilesAt('height', 'girls', 82)).toBeNull();
    expect(percentilesAt('head', 'girls', 37)).toBeNull();
  });

  it('linearly interpolates between published rows without altering the anchors', () => {
    const at56 = percentilesAt('height', 'girls', 56)!;
    // between 4岁6月 (P3 99.7, P50 107.2) and 4岁9月 (P3 101.3, P50 109.0), t = 2/3
    expect(at56[0]).toBeCloseTo(99.7 + ((101.3 - 99.7) * 2) / 3, 10);
    expect(at56[3]).toBeCloseTo(107.2 + ((109.0 - 107.2) * 2) / 3, 10);
    expect(at56[0]).toBeCloseTo(100.7667, 3);
    expect(at56[3]).toBeCloseTo(108.4, 3);
  });
});

describe('evaluate', () => {
  it('39月龄女童 90cm 身高低于 P3', () => {
    const ev = evaluate('height', 'girls', 39, 90);
    expect(ev.status).toBe('ok');
    if (ev.status !== 'ok') return;
    expect(ev.level).toBe('low');
    expect(LEVEL_META[ev.level].label).toBe('偏低');
    expect(ev.p3).toBe(91.5);
    expect(ev.percentile).toBeGreaterThan(0.5);
    expect(ev.percentile).toBeLessThan(3);
    expect(ev.percentileText).toBe(ev.percentile.toFixed(1));
    expect(describeMedianGap(ev)).toBe('比中位身高低 8.2 cm');
    expect(describeShare(ev)).toBe(`比约 ${ev.percentileText}% 的同龄女童高`);
  });

  it('39月龄女童 12.5kg 体重在 P3–P25 之间（中等偏下）', () => {
    const ev = evaluate('weight', 'girls', 39, 12.5);
    expect(ev.status).toBe('ok');
    if (ev.status !== 'ok') return;
    // original brief's coarse "P3–P50" hid that 12.5 is actually below P10
    expect(ev.level).toBe('lowerMiddle');
    expect(ev.p3).toBe(12.0);
    expect(ev.p10).toBe(12.7);
    expect(ev.percentile).toBeGreaterThan(3);
    expect(ev.percentile).toBeLessThan(10);
    expect(ev.percentile).toBeCloseTo(7.3, 0);
    expect(ev.percentileText).toBe('7.3');
    expect(describeMedianGap(ev)).toBe('比中位体重低 2.2 kg');
    expect(describeShare(ev)).toBe('比约 7.3% 的同龄女童高');
  });

  it('uses the five official boundaries exactly', () => {
    const p = percentilesAt('height', 'girls', 39)!;
    const [p3, , p25, p50, p75, , p97] = p;
    expect((evaluate('height', 'girls', 39, p3 - 0.01) as any).level).toBe('low');
    expect((evaluate('height', 'girls', 39, p3) as any).level).toBe('lowerMiddle');
    expect((evaluate('height', 'girls', 39, p25 - 0.01) as any).level).toBe('lowerMiddle');
    expect((evaluate('height', 'girls', 39, p25) as any).level).toBe('middle');
    expect((evaluate('height', 'girls', 39, p50) as any).level).toBe('middle');
    expect((evaluate('height', 'girls', 39, p50) as any).percentile).toBeCloseTo(50, 3);
    expect((evaluate('height', 'girls', 39, p75 - 0.01) as any).level).toBe('middle');
    expect((evaluate('height', 'girls', 39, p75) as any).level).toBe('upperMiddle');
    expect((evaluate('height', 'girls', 39, p97 - 0.01) as any).level).toBe('upperMiddle');
    expect((evaluate('height', 'girls', 39, p97) as any).level).toBe('high');
  });

  it('estimates a continuous percentile that tracks the published anchors', () => {
    const ev = evaluate('weight', 'girls', 39, 14.7);
    expect(ev.status).toBe('ok');
    if (ev.status !== 'ok') return;
    expect(ev.percentile).toBeCloseTo(50, 2);
    const tall = evaluate('height', 'girls', 39, 104.9);
    expect(tall.status).toBe('ok');
    if (tall.status !== 'ok') return;
    expect(tall.percentile).toBeCloseTo(97, 2);
    expect(tall.level).toBe('high');
  });

  it('differentiates boys and girls (boys are taller at the same age)', () => {
    const g = percentilesAt('height', 'girls', 39)![3];
    const b = percentilesAt('height', 'boys', 39)![3];
    expect(b).toBeGreaterThan(g);
    const same = evaluate('height', 'boys', 39, 98.2);
    expect(same.status).toBe('ok');
    if (same.status !== 'ok') return;
    expect(same.percentile).toBeLessThan(50);
  });

  it('returns out-of-range instead of extrapolating a standard', () => {
    const ev = evaluate('head', 'girls', 56.4, 50.2);
    expect(ev.status).toBe('out-of-range');
    if (ev.status !== 'out-of-range') return;
    expect(ev.coverage).toEqual({ min: 0, max: 36 });
    const lateHeight = evaluate('height', 'girls', 90, 120);
    expect(lateHeight.status).toBe('out-of-range');
  });

  it('is monotonic in the measured value', () => {
    const p = percentilesAt('weight', 'girls', 56)!;
    const pcts = [8, 10, 12, 14, 17.6, 20, 30].map((x) => estimatePercentile(x, p));
    expect(pcts.every((x, i) => i === 0 || x > pcts[i - 1])).toBe(true);
  });
});

describe('fine percentile display (0.1 percentage-point steps)', () => {
  it('formats every percentile with one decimal instead of a whole rank', () => {
    expect(formatPercentileNumber(54.26)).toBe('54.3');
    expect(formatPercentileNumber(50)).toBe('50.0');
    expect(formatPercentileNumber(50.04)).toBe('50.0');
    expect(formatPercentileNumber(7.3)).toBe('7.3');
    expect(formatPercentileNumber(0.05)).toBe('<0.1');
    expect(formatPercentileNumber(99.95)).toBe('>99.9');
  });

  it('maps each published anchor back to its exact percentile', () => {
    const p = percentilesAt('height', 'girls', 39)!;
    const expected = ['3.0', '10.0', '25.0', '50.0', '75.0', '90.0', '97.0'];
    p.forEach((value, i) => {
      expect(formatPercentileNumber(estimatePercentile(value, p))).toBe(expected[i]);
    });
  });

  it('reads the percentile as the share of peers below the measurement', () => {
    const mid = evaluate('height', 'girls', 39, 98.2);
    expect(mid.status).toBe('ok');
    if (mid.status !== 'ok') return;
    expect(mid.percentileText).toBe('50.0');
    expect(describeShare(mid)).toBe('比约 50.0% 的同龄女童高');
    expect(describeMedianGap(mid)).toBe('与中位身高持平');

    const boy = evaluate('height', 'boys', 39, 98.2);
    expect(boy.status).toBe('ok');
    if (boy.status !== 'ok') return;
    expect(describeShare(boy)).toBe(`比约 ${boy.percentileText}% 的同龄男童高`);
    // finer than a whole rank: the value is not forced to a round 30% / 32%
    expect(boy.percentileText).not.toBe(`${Math.round(boy.percentile)}.0`);
  });

  it('handles the extreme tails without awkward wording', () => {
    const low = evaluate('height', 'girls', 39, 70);
    const high = evaluate('height', 'girls', 39, 130);
    if (low.status !== 'ok' || high.status !== 'ok') throw new Error('expected ok');
    expect(low.percentileText).toBe('<0.1');
    expect(describeShare(low)).toBe('比不到 0.1% 的同龄女童高');
    expect(high.percentileText).toBe('>99.9');
    expect(describeShare(high)).toBe('比超过 99.9% 的同龄女童高');
  });
});
