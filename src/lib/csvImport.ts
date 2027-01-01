/**
 * Importing measurements from a CSV file, the mirror image of buildCsv().
 * Accepts the app's own export as well as a hand-kept spreadsheet: the only
 * requirements are a date column and at least one measurement column.
 * Every row is validated with the same rules as the record form; rows that
 * fail are reported with their file line and skipped, never half-imported.
 */
import { daysBetween, isValidISODate } from './age';
import { METRIC_META } from './standards';
import type { Metric } from './standards';
import { newId, sortRecords } from './storage';
import type { GrowthRecord, GrowthState } from './storage';

/** Files larger than this are almost certainly not a growth ledger. */
export const MAX_CSV_BYTES = 2 * 1024 * 1024;

type CsvField = 'date' | Metric;

const FIELDS: CsvField[] = ['date', 'height', 'weight', 'head'];
const METRIC_FIELDS: Metric[] = ['height', 'weight', 'head'];

/** Accepted column titles, compared after normalising width, case and spaces. */
const HEADER_ALIASES: Record<CsvField, string[]> = {
  date: ['日期', '测量日期', '记录日期', 'date'],
  height: ['身高', '身高(cm)', '身高cm', '身高(厘米)', '身长', '身长(cm)', '身长cm', 'height', 'height(cm)', 'heightcm'],
  weight: ['体重', '体重(kg)', '体重kg', '体重(公斤)', '体重(千克)', 'weight', 'weight(kg)', 'weightkg'],
  head: ['头围', '头围(cm)', '头围cm', '头围(厘米)', 'head', 'head(cm)', 'headcm', 'headcircumference'],
};

/** A problem that makes the whole file unusable (as opposed to one bad row). */
export class CsvFormatError extends Error {}

export interface CsvRow {
  /** 1-based physical line in the file where the row starts. */
  line: number;
  /** YYYY-MM-DD */
  date: string;
  height?: number;
  weight?: number;
  head?: number;
}

export interface CsvProblem {
  line: number;
  message: string;
}

export interface ParsedGrowthCsv {
  /** Valid rows, one per calendar day, ascending by date. */
  rows: CsvRow[];
  /** Rows that were left out, with the reason and their line number. */
  problems: CsvProblem[];
}

export interface CsvImportOutcome {
  state: GrowthState;
  created: number;
  updated: number;
  unchanged: number;
}

function toHalfWidth(s: string): string {
  return s.replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
}

function normalizeHeader(s: string): string {
  return toHalfWidth(s)
    .replace(/^\uFEFF/, '')
    .replace(/[\s\u3000]/g, '')
    .toLowerCase()
    .replace(/（/g, '(')
    .replace(/）/g, ')');
}

/**
 * Reads CSV bytes as text. UTF-8 (with or without BOM) is the default; Excel
 * on a Chinese Windows machine often saves as GBK instead, so a file that is
 * not valid UTF-8 is retried as GB18030. UTF-16 with a BOM is handled too.
 */
export function decodeCsvBytes(bytes: ArrayBuffer): string {
  const buf = new Uint8Array(bytes);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buf).replace(/^\uFEFF/, '');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf).replace(/^\uFEFF/, '');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buf).replace(/^\uFEFF/, '');
    } catch {
      return new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
    }
  }
}

interface RawRecord {
  line: number;
  cells: string[];
}

function pickDelimiter(text: string): string {
  const firstLine = text.split(/\r\n|\n|\r/).find((l) => l.trim() !== '') ?? '';
  let best = ',';
  let bestCount = 0;
  for (const d of [',', '\t', ';']) {
    let count = 0;
    let quoted = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === d) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** RFC 4180-style tokenizer: quoted fields, doubled quotes, CRLF/LF/CR, quoted newlines. */
function tokenize(text: string, delimiter: string): RawRecord[] {
  const records: RawRecord[] = [];
  let cells: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  const push = () => {
    cells.push(cell);
    cell = '';
    records.push({ line: recordLine, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\r') {
          if (text[i + 1] === '\n') {
            cell += '\r\n';
            i++;
          } else {
            cell += '\r';
          }
          line++;
        } else {
          if (ch === '\n') line++;
          cell += ch;
        }
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      push();
      line++;
      recordLine = line;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || cells.length > 0) push();
  return records;
}

/** Returns YYYY-MM-DD, or null when the text is not a date we understand. */
export function normalizeCsvDate(raw: string): string | null {
  const s = toHalfWidth(raw).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (!m) m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(s);
  if (!m) m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

type ParsedNumber = { kind: 'blank' } | { kind: 'ok'; value: number } | { kind: 'nan' };

function parseCsvNumber(raw: string): ParsedNumber {
  const s = toHalfWidth(raw)
    .trim()
    .replace(/[\s\u3000]/g, '')
    .replace(/(cm|kg|厘米|公分|公斤|千克)$/i, '');
  if (s === '' || s === '-' || s === '—' || s === '–') return { kind: 'blank' };
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return { kind: 'nan' };
  return { kind: 'ok', value: Math.round(Number(s) * 100) / 100 };
}

export interface ParseCsvOptions {
  /** Rows before this date (YYYY-MM-DD) are rejected. */
  birthDate: string;
  /** Rows after this date (YYYY-MM-DD, normally today) are rejected. */
  today: string;
}

/**
 * Parses CSV text into validated rows for one baby. Throws CsvFormatError when
 * the file itself is unusable (empty, no recognisable header); bad rows are
 * collected in `problems` so the good ones can still be imported.
 */
export function parseGrowthCsv(text: string, opts: ParseCsvOptions): ParsedGrowthCsv {
  const clean = text.replace(/^\uFEFF/, '');
  if (clean.trim() === '') throw new CsvFormatError('文件是空的，没有内容可以导入。');

  const records = tokenize(clean, pickDelimiter(clean)).filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (records.length === 0) throw new CsvFormatError('文件里只有空行，没有可以导入的内容。');

  const [header, ...body] = records;
  const columns = new Map<CsvField, number>();
  header.cells.forEach((cell, index) => {
    const name = normalizeHeader(cell);
    for (const field of FIELDS) {
      if (!columns.has(field) && HEADER_ALIASES[field].includes(name)) columns.set(field, index);
    }
  });
  const dateCol = columns.get('date');
  const hasMetric = METRIC_FIELDS.some((m) => columns.has(m));
  if (dateCol === undefined || !hasMetric) {
    throw new CsvFormatError(
      '没有认出表头：第一行需要有「日期」列，以及「身高」「体重」「头围」中至少一列，例如：日期,身高（cm）,体重（kg）,头围（cm）。',
    );
  }

  const problems: CsvProblem[] = [];
  const byDate = new Map<string, CsvRow>();
  for (const rec of body) {
    const cell = (col: number | undefined) => (col === undefined ? '' : (rec.cells[col] ?? ''));
    const rawDate = cell(dateCol).trim();
    if (rawDate === '') {
      problems.push({ line: rec.line, message: '这一行缺少日期' });
      continue;
    }
    const date = normalizeCsvDate(rawDate);
    if (!date) {
      problems.push({ line: rec.line, message: `日期「${rawDate}」看不懂，请写成 2026-01-10 这样的格式` });
      continue;
    }
    if (date > opts.today) {
      problems.push({ line: rec.line, message: `日期 ${date} 晚于今天` });
      continue;
    }
    if (opts.birthDate && daysBetween(opts.birthDate, date) < 0) {
      problems.push({ line: rec.line, message: `日期 ${date} 早于出生日期（${opts.birthDate}）` });
      continue;
    }

    const values: Partial<Record<Metric, number>> = {};
    const issues: string[] = [];
    for (const metric of METRIC_FIELDS) {
      const col = columns.get(metric);
      if (col === undefined) continue;
      const raw = cell(col);
      if (raw.trim() === '') continue;
      const meta = METRIC_META[metric];
      const parsed = parseCsvNumber(raw);
      if (parsed.kind === 'blank') continue;
      if (parsed.kind === 'nan') {
        issues.push(`${meta.label}「${raw.trim()}」不是有效的数字`);
      } else if (parsed.value <= 0) {
        issues.push(`${meta.label}需要是大于 0 的数字`);
      } else if (parsed.value < meta.plausible[0] || parsed.value > meta.plausible[1]) {
        issues.push(
          `${meta.label} ${parsed.value} ${meta.unit} 看起来不太对（一般在 ${meta.plausible[0]}–${meta.plausible[1]} ${meta.unit}）`,
        );
      } else {
        values[metric] = parsed.value;
      }
    }
    if (issues.length > 0) {
      problems.push({ line: rec.line, message: issues.join('；') });
      continue;
    }
    if (values.height === undefined && values.weight === undefined && values.head === undefined) {
      problems.push({ line: rec.line, message: '只有日期，没有身高、体重或头围的数值' });
      continue;
    }

    // One record per day: a second row for the same date fills in or overrides
    // only the measurements it actually lists.
    const row: CsvRow = { line: rec.line, date, ...values };
    const prev = byDate.get(date);
    if (prev) byDate.set(date, { ...prev, ...values });
    else byDate.set(date, row);
  }

  const rows = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { rows, problems };
}

/**
 * Merges validated CSV rows into a profile without deleting anything:
 * - a date not yet recorded becomes a new record;
 * - an existing date keeps its id and createdAt, and only the measurements the
 *   CSV lists replace the old values (metrics absent from the CSV stay);
 * - a row identical to what is already stored changes nothing.
 */
export function applyCsvRows(
  state: GrowthState,
  rows: CsvRow[],
  nowIso: string = new Date().toISOString(),
  idFactory: () => string = newId,
): CsvImportOutcome {
  const byDate = new Map(state.records.map((r) => [r.date, r]));
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const row of rows) {
    const incoming: Partial<Record<Metric, number>> = {};
    if (row.height !== undefined) incoming.height = row.height;
    if (row.weight !== undefined) incoming.weight = row.weight;
    if (row.head !== undefined) incoming.head = row.head;
    const prev = byDate.get(row.date);
    if (!prev) {
      const record: GrowthRecord = { id: idFactory(), date: row.date, ...incoming, createdAt: nowIso, updatedAt: nowIso };
      byDate.set(row.date, record);
      created++;
      continue;
    }
    const height = incoming.height ?? prev.height;
    const weight = incoming.weight ?? prev.weight;
    const head = incoming.head ?? prev.head;
    if (height === prev.height && weight === prev.weight && head === prev.head) {
      unchanged++;
      continue;
    }
    const record: GrowthRecord = { id: prev.id, date: prev.date, createdAt: prev.createdAt, updatedAt: nowIso };
    if (height !== undefined) record.height = height;
    if (weight !== undefined) record.weight = weight;
    if (head !== undefined) record.head = head;
    byDate.set(row.date, record);
    updated++;
  }
  if (created === 0 && updated === 0) return { state, created, updated, unchanged };
  return { state: { ...state, records: sortRecords([...byDate.values()]) }, created, updated, unchanged };
}
