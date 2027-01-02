/**
 * WS/T 423—2022《7 岁以下儿童生长标准》age-based percentile tables.
 *
 * src/data/wst423.json is extracted verbatim from the official PDF (Appendix A,
 * percentile tables A.1–A.4 and A.11–A.12). Nothing here smooths, extrapolates
 * or rewrites a published standard value: values between two published rows are
 * linear interpolations, and values outside the published range return null.
 */
import raw from '../data/wst423.json';

export type Sex = 'girls' | 'boys';
export const STANDARD_METRICS = ['height', 'weight', 'head'] as const;
export type StandardMetric = (typeof STANDARD_METRICS)[number];
export type Metric = StandardMetric | 'foot';
export type Level = 'low' | 'lowerMiddle' | 'middle' | 'upperMiddle' | 'high';

type RawRow = number[]; // [month, ...seven values]
interface SexTables {
  p: RawRow[];
  sd: RawRow[];
}

const DATA = raw as unknown as {
  source: string;
  columns: { p: string[]; sd: string[] };
  metrics: Record<StandardMetric, Record<Sex, SexTables>>;
};

export const PERCENTILE_COLUMNS = DATA.columns.p; // p3 p10 p25 p50 p75 p90 p97
/** Standard-normal quantiles of P3, P10, P25, P50, P75, P90, P97. */
const P_Z = [-1.8807936081512509, -1.2815515655446004, -0.6744897501960817, 0, 0.6744897501960817, 1.2815515655446004, 1.8807936081512509];

export interface MetricMeta {
  key: Metric;
  label: string;
  labelWithUnit: string;
  unit: string;
  /** Soft plausibility range; outside it we ask the parent to double-check. */
  plausible: [number, number];
  decimals: number;
  step: number;
}

export const METRICS: Metric[] = [...STANDARD_METRICS, 'foot'];

/** Keep the original three fields for existing profiles. Ignore unknown backup fields. */
export function visibleMetrics(selection?: Metric[]): Metric[] {
  const selected = Array.isArray(selection) ? METRICS.filter((key) => selection.includes(key)) : [];
  return selected.length ? selected : [...STANDARD_METRICS];
}

export const METRIC_META: Record<Metric, MetricMeta> = {
  height: { key: 'height', label: '身高', labelWithUnit: '身高（cm）', unit: 'cm', plausible: [30, 150], decimals: 2, step: 0.1 },
  weight: { key: 'weight', label: '体重', labelWithUnit: '体重（kg）', unit: 'kg', plausible: [1, 60], decimals: 2, step: 0.1 },
  head: { key: 'head', label: '头围', labelWithUnit: '头围（cm）', unit: 'cm', plausible: [20, 65], decimals: 2, step: 0.1 },
  foot: { key: 'foot', label: '脚长', labelWithUnit: '脚长（cm）', unit: 'cm', plausible: [5, 35], decimals: 2, step: 0.1 },
};

export const SEX_NOUN: Record<Sex, string> = { girls: '女童', boys: '男童' };
export const SEX_LABEL: Record<Sex, string> = { girls: '女童', boys: '男童' };

export const LEVEL_META: Record<Level, { label: string; official: string; range: string; tone: string }> = {
  low: { label: '偏低', official: '下', range: '低于 P3', tone: 'low' },
  lowerMiddle: { label: '中等偏下', official: '中下', range: 'P3–P25', tone: 'lower' },
  middle: { label: '中等', official: '中', range: 'P25–P75', tone: 'middle' },
  upperMiddle: { label: '中等偏上', official: '中上', range: 'P75–P97', tone: 'upper' },
  high: { label: '偏高', official: '上', range: 'P97 及以上', tone: 'high' },
};

export interface StandardAnchor {
  month: number;
  p3: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p97: number;
}

/** Published percentile rows for a metric and sex, in ascending month order. */
export function getAnchors(metric: StandardMetric, sex: Sex): StandardAnchor[] {
  return DATA.metrics[metric][sex].p.map((row) => ({
    month: row[0],
    p3: row[1],
    p10: row[2],
    p25: row[3],
    p50: row[4],
    p75: row[5],
    p90: row[6],
    p97: row[7],
  }));
}

/** Standard-deviation rows, kept for verification and the "about" notes. */
export function getSdAnchors(metric: StandardMetric, sex: Sex): number[][] {
  return DATA.metrics[metric][sex].sd.map((row) => row.slice());
}

export function coverage(metric: StandardMetric): { min: number; max: number } {
  const rows = DATA.metrics[metric].girls.p;
  return { min: rows[0][0], max: rows[rows.length - 1][0] };
}

/**
 * Seven percentile values at any age inside the published range.
 * Between rows each column is linearly interpolated; outside → null.
 */
export function percentilesAt(metric: StandardMetric, sex: Sex, ageMonths: number): number[] | null {
  const rows = DATA.metrics[metric][sex].p;
  if (!Number.isFinite(ageMonths) || ageMonths < rows[0][0] || ageMonths > rows[rows.length - 1][0]) {
    return null;
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    if (ageMonths >= a[0] && ageMonths <= b[0]) {
      if (ageMonths === a[0]) return a.slice(1);
      if (ageMonths === b[0]) return b.slice(1);
      const t = (ageMonths - a[0]) / (b[0] - a[0]);
      return a.slice(1).map((v, idx) => v + (b[idx + 1] - v) * t);
    }
  }
  return null;
}

function erf(x: number): number {
  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

export function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

/**
 * Approximate percentile rank from the seven published percentile anchors.
 * Between anchors we interpolate in standard-normal (z) space; beyond P3/P97
 * we continue with the slope of the adjacent outer interval. This is an
 * estimate derived from the official table, never a separately published figure.
 */
export function estimatePercentile(value: number, p: number[]): number {
  let z: number;
  if (value <= p[0]) {
    const slope = (P_Z[1] - P_Z[0]) / (p[1] - p[0]);
    z = P_Z[0] + (value - p[0]) * slope;
  } else if (value >= p[6]) {
    const slope = (P_Z[6] - P_Z[5]) / (p[6] - p[5]);
    z = P_Z[6] + (value - p[6]) * slope;
  } else {
    let k = 0;
    while (k < 5 && value > p[k + 1]) k++;
    const slope = (P_Z[k + 1] - P_Z[k]) / (p[k + 1] - p[k]);
    z = P_Z[k] + (value - p[k]) * slope;
  }
  // Far outside the table the normal tail is already below 1e-15; bounding z
  // keeps the arithmetic finite without ever affecting a displayed percentile.
  z = Math.min(8, Math.max(-8, z));
  return normalCdf(z) * 100;
}

export type Evaluation =
  | {
      status: 'ok';
      metric: StandardMetric;
      sex: Sex;
      ageMonths: number;
      value: number;
      percentile: number;
      percentileText: string;
      level: Level;
      p3: number;
      p10: number;
      p25: number;
      p50: number;
      p75: number;
      p90: number;
      p97: number;
    }
  | {
      status: 'out-of-range';
      metric: StandardMetric;
      sex: Sex;
      ageMonths: number;
      value: number;
      coverage: { min: number; max: number };
    }
  | {
      status: 'before-birth';
      metric: StandardMetric;
      sex: Sex;
      ageMonths: number;
      value: number;
    };

export function formatPercentileNumber(p: number): string {
  if (p < 0.1) return '<0.1';
  if (p > 99.9) return '>99.9';
  // Always show one decimal (0.1 of a percentile point) so the reading is a
  // continuous position on the 0–100 scale, never rounded to a whole rank.
  return p.toFixed(1);
}

export function evaluate(
  metric: StandardMetric,
  sex: Sex,
  ageMonths: number,
  value: number,
): Evaluation {
  if (!Number.isFinite(ageMonths) || ageMonths < 0) {
    return { status: 'before-birth', metric, sex, ageMonths, value };
  }
  const p = percentilesAt(metric, sex, ageMonths);
  if (!p) {
    return { status: 'out-of-range', metric, sex, ageMonths, value, coverage: coverage(metric) };
  }
  const [p3, p10, p25, p50, p75, p90, p97] = p;
  let level: Level;
  if (value < p3) level = 'low';
  else if (value < p25) level = 'lowerMiddle';
  else if (value < p75) level = 'middle';
  else if (value < p97) level = 'upperMiddle';
  else level = 'high';
  const percentile = estimatePercentile(value, p);
  return {
    status: 'ok',
    metric,
    sex,
    ageMonths,
    value,
    percentile,
    percentileText: formatPercentileNumber(percentile),
    level,
    p3,
    p10,
    p25,
    p50,
    p75,
    p90,
    p97,
  };
}

/**
 * Plain-language meaning of the percentile: the share of same-age peers the
 * measurement is above. "约第 54.3 百分位" → "比约 54.3% 的同龄女童高".
 */
export function describeShare(ev: Extract<Evaluation, { status: 'ok' }>): string {
  const noun = SEX_NOUN[ev.sex];
  const text = ev.percentileText;
  if (text.startsWith('<')) return `比不到 ${text.slice(1)}% 的同龄${noun}高`;
  if (text.startsWith('>')) return `比超过 ${text.slice(1)}% 的同龄${noun}高`;
  return `比约 ${text}% 的同龄${noun}高`;
}

/** "比中位身高高 1.2 cm" / "与中位身高持平"; sign comes from the raw difference. */
export function describeMedianGap(ev: Extract<Evaluation, { status: 'ok' }>): string {
  const meta = METRIC_META[ev.metric];
  const diff = ev.value - ev.p50;
  const abs = Math.abs(diff).toFixed(1);
  if (Number(abs) === 0) return `与中位${meta.label}持平`;
  const dir = diff > 0 ? '高' : '低';
  return `比中位${meta.label}${dir} ${abs} ${meta.unit}`;
}
