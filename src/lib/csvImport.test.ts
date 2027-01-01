import { describe, expect, it } from 'vitest';
import {
  CsvFormatError,
  MAX_CSV_BYTES,
  applyCsvRows,
  decodeCsvBytes,
  normalizeCsvDate,
  parseGrowthCsv,
} from './csvImport';
import { buildCsv } from './export';
import { defaultState, saveRecord } from './storage';

const OPTIONS = { birthDate: '2024-01-01', today: '2027-01-01' };
const NOW = '2027-01-01T08:00:00.000Z';

function seqIds() {
  let n = 0;
  return () => `imp-${++n}`;
}

describe('CSV import: export round-trip', () => {
  it('reads back exactly what buildCsv wrote', () => {
    let s = defaultState();
    s = saveRecord(s, { date: '2026-12-19', height: 108.4, weight: 17.6, head: 50.2 }, NOW, () => 'b').state;
    s = saveRecord(s, { date: '2026-01-10', weight: 17.1 }, '2026-01-10T08:00:00Z', () => 'a').state;
    const csv = buildCsv(s);

    const parsed = parseGrowthCsv(csv, OPTIONS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.rows).toEqual([
      { line: 2, date: '2026-01-10', weight: 17.1 },
      { line: 3, date: '2026-12-19', height: 108.4, weight: 17.6, head: 50.2 },
    ]);

    const imported = applyCsvRows(defaultState(), parsed.rows, NOW, seqIds());
    expect(imported.created).toBe(2);
    expect(imported.updated).toBe(0);
    expect(imported.unchanged).toBe(0);
    expect(imported.state.records.map((r) => ({ date: r.date, height: r.height, weight: r.weight, head: r.head }))).toEqual([
      { date: '2026-12-19', height: 108.4, weight: 17.6, head: 50.2 },
      { date: '2026-01-10', height: undefined, weight: 17.1, head: undefined },
    ]);
    expect(imported.state.records.map((r) => r.id)).toEqual(['imp-2', 'imp-1']);
    expect(imported.state.records.every((r) => r.createdAt === NOW && r.updatedAt === NOW)).toBe(true);
    // Exporting the imported profile gives the same file back.
    expect(buildCsv(imported.state)).toBe(csv);
  });
});

describe('CSV import: decoding and layout', () => {
  it('reads UTF-8 with BOM, GBK from Excel and UTF-16 with BOM', () => {
    const text = '日期,身高（cm）\r\n2026-01-10,108.4\r\n';

    const utf8 = new TextEncoder().encode(text);
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]).buffer;
    expect(decodeCsvBytes(withBom)).toBe(text);

    // "日期,身高" in GBK, then ASCII.
    const gbkHeader = [0xc8, 0xd5, 0xc6, 0xda, 0x2c, 0xc9, 0xed, 0xb8, 0xdf];
    const gbk = new Uint8Array([...gbkHeader, ...new TextEncoder().encode('\r\n2026-01-10,108.4\r\n')]).buffer;
    const gbkText = decodeCsvBytes(gbk);
    expect(gbkText.startsWith('日期,身高')).toBe(true);
    expect(parseGrowthCsv(gbkText, OPTIONS).rows).toEqual([{ line: 2, date: '2026-01-10', height: 108.4 }]);

    const utf16 = new Uint8Array([0xff, 0xfe, ...Array.from(text).flatMap((ch) => [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8])]).buffer;
    expect(decodeCsvBytes(utf16)).toBe(text);
  });

  it('accepts tab and semicolon separated files, any column order and extra columns', () => {
    const tsv = 'date\theight (cm)\tnote\n2026-02-01\t110\thello\n';
    expect(parseGrowthCsv(tsv, OPTIONS).rows).toEqual([{ line: 2, date: '2026-02-01', height: 110 }]);

    const semi = '备注;头围(cm);日期;体重(kg)\n;50.1;2026/3/5;17.4\n';
    expect(parseGrowthCsv(semi, OPTIONS).rows).toEqual([{ line: 2, date: '2026-03-05', weight: 17.4, head: 50.1 }]);
  });

  it('normalises the date shapes spreadsheets produce', () => {
    expect(normalizeCsvDate('2026-1-5')).toBe('2026-01-05');
    expect(normalizeCsvDate('2026/01/06')).toBe('2026-01-06');
    expect(normalizeCsvDate('2026.1.7')).toBe('2026-01-07');
    expect(normalizeCsvDate('2026年1月8日')).toBe('2026-01-08');
    expect(normalizeCsvDate('20260109')).toBe('2026-01-09');
    expect(normalizeCsvDate('２０２６－０１－１０')).toBe('2026-01-10');
    expect(normalizeCsvDate('2026-02-30')).toBeNull();
    expect(normalizeCsvDate('2026-13-01')).toBeNull();
    expect(normalizeCsvDate('昨天')).toBeNull();
  });

  it('treats blanks and dashes as missing, strips units, and counts lines through quoted newlines', () => {
    const csv = [
      '日期,身高（cm）,体重（kg）,头围（cm）,备注',
      '2026-03-01, 108.4cm ,-,—,',
      '2026-03-02,109.25kg,,50.3 厘米,',
      '"2026-03-03","108.5",,—,',
      '2026-03-04,,,50.6,"第一行\n第二行"',
      '2026-03-05,110,,,',
    ].join('\r\n');
    const parsed = parseGrowthCsv(csv, OPTIONS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.rows).toEqual([
      { line: 2, date: '2026-03-01', height: 108.4 },
      { line: 3, date: '2026-03-02', height: 109.25, head: 50.3 },
      { line: 4, date: '2026-03-03', height: 108.5 },
      { line: 5, date: '2026-03-04', head: 50.6 },
      { line: 7, date: '2026-03-05', height: 110 },
    ]);
  });

  it('merges rows for the same day, later rows overriding only the values they list', () => {
    const csv = ['日期,身高（cm）,体重（kg）,头围（cm）', '2026-03-01,,17.2,', '2026-03-01,108.0,,50.1', '2026-03-01,,17.3,'].join('\n');
    const parsed = parseGrowthCsv(csv, OPTIONS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.rows).toEqual([{ line: 2, date: '2026-03-01', height: 108, weight: 17.3, head: 50.1 }]);
  });
});

describe('CSV import: rejected rows', () => {
  const csv = [
    '日期,身高（cm）,体重（kg）,头围（cm）', // line 1
    '2026-01-10,108.4,,', // 2 ok
    '', // 3 blank, ignored silently
    '2026-13-01,108,,', // 4 bad date
    '2027-02-01,108,,', // 5 after today
    '2023-12-31,108,,', // 6 before birth
    '2026-02-01,abc,,', // 7 not a number
    '2026-02-02,0,,', // 8 not positive
    '2026-02-03,500,,', // 9 implausible
    '2026-02-04,,,', // 10 no measurements
    ',108,,', // 11 no date
    '2026-02-05,108.6,17.2 kg,', // 12 ok
  ].join('\r\n');

  it('keeps the good rows and reports each bad row with its line number', () => {
    const parsed = parseGrowthCsv(csv, OPTIONS);
    expect(parsed.rows).toEqual([
      { line: 2, date: '2026-01-10', height: 108.4 },
      { line: 12, date: '2026-02-05', height: 108.6, weight: 17.2 },
    ]);
    expect(parsed.problems.map((p) => p.line)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    const byLine = new Map(parsed.problems.map((p) => [p.line, p.message]));
    expect(byLine.get(4)).toMatch(/看不清|看不懂/);
    expect(byLine.get(5)).toContain('晚于今天');
    expect(byLine.get(6)).toContain('早于出生日期（2024-01-01）');
    expect(byLine.get(7)).toContain('身高「abc」不是有效的数字');
    expect(byLine.get(8)).toContain('身高需要是大于 0 的数字');
    expect(byLine.get(9)).toContain('看起来不太对');
    expect(byLine.get(10)).toContain('没有身高、体重或头围的数值');
    expect(byLine.get(11)).toContain('缺少日期');
  });

  it('rejects unusable files with a format error', () => {
    expect(() => parseGrowthCsv('', OPTIONS)).toThrow(CsvFormatError);
    expect(() => parseGrowthCsv('   \r\n\r\n', OPTIONS)).toThrow(/空的|空行/);
    expect(() => parseGrowthCsv('日期,年龄,月龄（月）\n2026-01-10,2岁,24.3\n', OPTIONS)).toThrow(/没有认出表头/);
    expect(() => parseGrowthCsv('a,b\n1,2\n', OPTIONS)).toThrow(/没有认出表头/);
    expect(parseGrowthCsv('\uFEFF日期,身高（cm）\r\n', OPTIONS)).toEqual({ rows: [], problems: [] });
    expect(MAX_CSV_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe('CSV import: merging into a profile', () => {
  it('creates new days, updates listed metrics of existing days, keeps the rest, and leaves identical rows alone', () => {
    let s = defaultState();
    s = saveRecord(s, { date: '2026-02-01', height: 110 }, '2026-02-01T08:00:00Z', () => 'feb').state;
    s = saveRecord(s, { date: '2026-01-10', height: 108, weight: 17.1, head: 50 }, '2026-01-10T08:00:00Z', () => 'jan').state;

    const outcome = applyCsvRows(
      s,
      [
        { line: 2, date: '2026-01-10', height: 108.4, weight: 17.1 },
        { line: 3, date: '2026-02-01', height: 110 },
        { line: 4, date: '2026-03-01', weight: 18 },
      ],
      NOW,
      seqIds(),
    );
    expect({ created: outcome.created, updated: outcome.updated, unchanged: outcome.unchanged }).toEqual({
      created: 1,
      updated: 1,
      unchanged: 1,
    });
    const byDate = new Map(outcome.state.records.map((r) => [r.date, r]));
    expect(outcome.state.records.map((r) => r.date)).toEqual(['2026-03-01', '2026-02-01', '2026-01-10']);
    expect(byDate.get('2026-03-01')).toEqual({ id: 'imp-1', date: '2026-03-01', weight: 18, createdAt: NOW, updatedAt: NOW });
    // Identical row: untouched, original timestamps and object kept.
    expect(byDate.get('2026-02-01')).toBe(s.records.find((r) => r.id === 'feb'));
    // Updated day keeps id and createdAt, takes the new height, keeps the head the CSV did not mention.
    expect(byDate.get('2026-01-10')).toEqual({
      id: 'jan',
      date: '2026-01-10',
      height: 108.4,
      weight: 17.1,
      head: 50,
      createdAt: '2026-01-10T08:00:00Z',
      updatedAt: NOW,
    });
  });

  it('fills in a metric missing from an existing day', () => {
    const s = saveRecord(defaultState(), { date: '2026-01-10', height: 108 }, '2026-01-10T08:00:00Z', () => 'jan').state;
    const outcome = applyCsvRows(s, [{ line: 2, date: '2026-01-10', weight: 17.4 }], NOW, seqIds());
    expect(outcome.updated).toBe(1);
    expect(outcome.state.records[0]).toMatchObject({ id: 'jan', height: 108, weight: 17.4, updatedAt: NOW });
  });

  it('returns the very same state when nothing would change', () => {
    const s = saveRecord(defaultState(), { date: '2026-01-10', height: 108 }, '2026-01-10T08:00:00Z', () => 'jan').state;
    const outcome = applyCsvRows(s, [{ line: 2, date: '2026-01-10', height: 108 }], NOW, seqIds());
    expect(outcome.state).toBe(s);
    expect({ created: outcome.created, updated: outcome.updated, unchanged: outcome.unchanged }).toEqual({
      created: 0,
      updated: 0,
      unchanged: 1,
    });
    expect(applyCsvRows(s, [], NOW).state).toBe(s);
  });
});
