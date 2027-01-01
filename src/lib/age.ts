/** Calendar-date helpers. All dates are local calendar days in YYYY-MM-DD form. */

export const DAYS_PER_MONTH = 30.4375;
const MS_PER_DAY = 86_400_000;

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

export function parseISODate(iso: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const max = daysInMonth(year, month);
  if (day > max) return null;
  return { year, month, day };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidISODate(iso: string): boolean {
  return parseISODate(iso) !== null;
}

/** Whole days since 1970-01-01 in UTC, immune to daylight-saving shifts. */
export function dayNumber(iso: string): number {
  const p = parseISODate(iso);
  if (!p) return NaN;
  return Date.UTC(p.year, p.month - 1, p.day) / MS_PER_DAY;
}

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round(dayNumber(toISO) - dayNumber(fromISO));
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

/**
 * Age used on the x-axis: days since birth divided by the average Gregorian
 * month (30.4375 days). This keeps a measurement's position truthful even
 * when it falls between two published standard rows.
 */
export function ageInMonths(birthISO: string, atISO: string): number {
  return daysBetween(birthISO, atISO) / DAYS_PER_MONTH;
}

export interface CompletedAge {
  years: number;
  months: number;
  days: number;
  totalMonths: number;
  totalDays: number;
}

/** Calendar age in completed years / months / days. */
export function completedAge(birthISO: string, atISO: string): CompletedAge {
  const b = parseISODate(birthISO);
  const a = parseISODate(atISO);
  const totalDays = daysBetween(birthISO, atISO);
  if (!b || !a || totalDays < 0) {
    return { years: 0, months: 0, days: 0, totalMonths: 0, totalDays: Math.max(0, totalDays || 0) };
  }
  let years = a.year - b.year;
  let months = a.month - b.month;
  let days = a.day - b.day;
  if (days < 0) {
    months -= 1;
    // borrow from the month before the "at" date
    const prevMonthIndex = a.month - 2;
    const prevYear = prevMonthIndex < 0 ? a.year - 1 : a.year;
    const prevMonth = ((prevMonthIndex % 12) + 12) % 12 + 1;
    days += daysInMonth(prevYear, prevMonth);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days, totalMonths: years * 12 + months, totalDays };
}

/** e.g. 4岁8个月 · 8个月 · 5岁 · 18天 */
export function formatAge(birthISO: string, atISO: string): string {
  const age = completedAge(birthISO, atISO);
  if (age.totalDays === 0) return '出生当天';
  if (age.years === 0 && age.months === 0) return `${age.days}天`;
  if (age.years === 0) return `${age.months}个月`;
  if (age.months === 0) return `${age.years}岁`;
  return `${age.years}岁${age.months}个月`;
}

/** Compact age for dense list rows: 4岁8月 */
export function formatAgeShort(birthISO: string, atISO: string): string {
  const age = completedAge(birthISO, atISO);
  if (age.totalDays === 0) return '出生';
  if (age.years === 0 && age.months === 0) return `${age.days}天`;
  if (age.years === 0) return `${age.months}个月`;
  if (age.months === 0) return `${age.years}岁`;
  return `${age.years}岁${age.months}月`;
}

/** Age label for an x-axis tick measured in whole months. */
export function monthTickLabel(month: number): string {
  if (month === 0) return '出生';
  if (month % 12 === 0) return `${month / 12}岁`;
  return `${month}月`;
}

export function formatDateCN(iso: string): string {
  const p = parseISODate(iso);
  if (!p) return iso;
  return `${p.year}年${p.month}月${p.day}日`;
}

export function formatMonthDayCN(iso: string): string {
  const p = parseISODate(iso);
  if (!p) return iso;
  return `${p.month}月${p.day}日`;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export function weekdayCN(iso: string): string {
  const p = parseISODate(iso);
  if (!p) return '';
  return WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
}

/** Local date + time for backup history, e.g. `14:32` or `2026年12月31日 14:32` across years. */
export function formatDateTimeCN(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
}
