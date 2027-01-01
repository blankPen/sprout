import type { GrowthRecord } from './storage';
import type { Metric } from './standards';

/** Show a stored measurement without padding zeros: 108.4 → "108.4", 12 → "12". */
export function formatValue(v: number): string {
  return String(Math.round(v * 100) / 100);
}

/** Latest record that actually contains this metric (records are date-descending). */
export function latestWithMetric(records: GrowthRecord[], metric: Metric): { record: GrowthRecord; value: number } | undefined {
  for (const record of records) {
    const value = record[metric];
    if (typeof value === 'number' && Number.isFinite(value)) return { record, value };
  }
  return undefined;
}
