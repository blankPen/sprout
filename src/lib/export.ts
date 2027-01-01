import { ageInMonths, formatAge } from './age';
import type { GrowthState } from './storage';

function csvCell(value: string | number | undefined): string {
  if (value === undefined) return '';
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV for backup or for showing the pediatrician. UTF-8 BOM + CRLF so Excel
 * and WPS open Chinese headers correctly. Missing measurements stay blank.
 * Rows are in ascending date order (a chronological ledger for the doctor).
 */
export function buildCsv(state: GrowthState): string {
  const header = ['日期', '年龄', '月龄（月）', '身高（cm）', '体重（kg）', '头围（cm）'];
  const rows = [...state.records].reverse().map((r) => [
    r.date,
    formatAge(state.baby.birthDate, r.date),
    ageInMonths(state.baby.birthDate, r.date).toFixed(1),
    r.height,
    r.weight,
    r.head,
  ]);
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function csvFilename(state: GrowthState, today: string): string {
  return `${state.baby.name}的成长记录-${today}.csv`;
}

export function downloadCsv(state: GrowthState, today: string): void {
  const blob = new Blob([buildCsv(state)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = csvFilename(state, today);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
