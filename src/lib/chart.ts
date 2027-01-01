/** Months of look-ahead shown after the latest measurement for a metric. */
export const MIN_LOOKAHEAD_MONTHS = 12;
/** Compact window used when a metric has no measurements yet. */
export const EMPTY_PREVIEW_MONTHS = 24;

/**
 * Right edge of the growth chart's age axis, in months (always a whole year tick).
 *
 * The chart never plots the whole published table by default: it stops 1–2 years
 * after the latest measurement of that metric. Adding 12 months and rounding up
 * to the next year tick gives a look-ahead in [12, 24) months. With no
 * measurements (or only a newborn's first weeks) it shows a short 0–2 year
 * preview instead. Official curves are still clipped to the published range;
 * this only controls how far the empty future is drawn.
 */
export function chartAxisMax(lastAgeMonths: number | null | undefined): number {
  if (lastAgeMonths == null || !Number.isFinite(lastAgeMonths) || lastAgeMonths < 0) {
    return EMPTY_PREVIEW_MONTHS;
  }
  const wanted = Math.ceil((lastAgeMonths + MIN_LOOKAHEAD_MONTHS) / 12) * 12;
  return Math.max(EMPTY_PREVIEW_MONTHS, wanted);
}
