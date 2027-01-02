import { METRIC_META } from './standards';
import type { Metric } from './standards';

export interface VoiceParseResult {
  date?: string;
  height?: number;
  weight?: number;
  head?: number;
  /** Human-readable notes for values that were heard but rejected. */
  issues: string[];
}

export interface VoiceParseContext {
  today: string;
  birthDate: string;
}

const CN_DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const CN_UNIT: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
const CN_NUMBER_CHARS = '零〇一二两三四五六七八九十百千万';
const CN_NUMBER_RE = new RegExp(`[${CN_NUMBER_CHARS}]+(?:点[零〇一二三四五六七八九]+)?`, 'g');

function cnToNumber(token: string): number | null {
  if (!token) return null;
  const [intRaw, decRaw] = token.split('点');
  if (!intRaw && !decRaw) return null;
  let intPart = intRaw ?? '';
  if (decRaw !== undefined && !decRaw) return null;
  if (decRaw && [...decRaw].some((ch) => !(ch in CN_DIGIT))) return null;
  // Colloquial shorthand: 一百二 = 120, 两千三 = 2300.
  intPart = intPart.replace(/([百千万])([一二三四五六七八九])$/, (_m, unit: string, digit: string) => {
    const next = unit === '百' ? '十' : unit === '千' ? '百' : '千';
    return `${unit}${digit}${next}`;
  });
  let total = 0;
  let section = 0;
  let current = 0;
  for (const ch of intPart) {
    if (ch in CN_DIGIT) {
      current = CN_DIGIT[ch];
    } else if (ch === '万') {
      section = (section + current) * 10000;
      total += section;
      section = 0;
      current = 0;
    } else if (ch in CN_UNIT) {
      const unit = CN_UNIT[ch];
      if (current === 0 && unit === 10 && total === 0 && section === 0) {
        // Leading 十 as in 十七.
        current = 1;
      }
      section += current * unit;
      current = 0;
    } else {
      return null;
    }
  }
  const intValue = total + section + current;
  if (decRaw) {
    let scale = 0.1;
    let dec = 0;
    for (const ch of decRaw) {
      dec += CN_DIGIT[ch] * scale;
      scale /= 10;
    }
    return Number((intValue + dec).toFixed(3));
  }
  return intValue;
}

/** Rewrite Chinese numerals and full-width digits into plain Arabic digits. */
export function normalizeVoiceText(raw: string): string {
  let text = raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．。](?=\d)/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  text = text.replace(CN_NUMBER_RE, (match) => {
    if (match === '一点' || match === '一点点') return match;
    // Keep spoken place values such as 一米零八 → 1米08 (zero-led digit run).
    if (/^[零〇][零〇一二三四五六七八九]+$/.test(match)) {
      return [...match].map((ch) => String(CN_DIGIT[ch])).join('');
    }
    const n = cnToNumber(match);
    return n === null ? match : String(n);
  });
  // The recognizer often hears 头围 as 投为/头为 and 体重/身高 as near-homophones.
  text = text
    .replace(/(?:投|偷|透|筹|愁)[为位维威微胃围未味卫危]|头[为位维威微胃未味卫危]/g, '头围')
    .replace(/体[众种]|提重|题重/g, '体重')
    .replace(/身[搞稿]|深高|生高|声高/g, '身高');
  // 十七斤半 → 17.5斤
  text = text.replace(/(\d+(?:\.\d+)?)\s*斤半/g, (_m, n: string) => `${Number(n) + 0.5}斤`);
  // 1米08 / 1米8 / 1.08米 / 0.8m → centimetres
  text = text.replace(/(\d+(?:\.\d+)?)\s*(?:米|m)(?:(零|0)?(\d{1,2}))?/gi, (match, num: string, zero: string | undefined, rest: string | undefined) => {
    const val = Number(num);
    if (!Number.isFinite(val)) return match;
    if (num.includes('.')) return `${Number((val * 100).toFixed(1))}厘米`;
    if (rest !== undefined) {
      if (zero === '零' || zero === '0' || rest.startsWith('0')) {
        return `${val * 100 + Number(rest)}厘米`;
      }
      if (rest.length === 1) return `${val * 100 + Number(rest) * 10}厘米`;
      return `${val * 100 + Number(rest)}厘米`;
    }
    return `${val * 100}厘米`;
  });
  return text;
}

function toISO(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function shiftDays(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return toISO(dt);
}

function parseDate(text: string, ctx: VoiceParseContext, issues: string[]): string | undefined {
  const relative: Array<[RegExp, number]> = [
    [/大前天/, -3],
    [/前天/, -2],
    [/昨天|昨日/, -1],
    [/今天|今日|刚才|刚刚/, 0],
  ];
  for (const [re, delta] of relative) {
    if (re.test(text)) return shiftDays(ctx.today, delta);
  }
  const full = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]?/);
  const short = full ? null : text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]/);
  if (!full && !short) return undefined;
  const todayYear = Number(ctx.today.slice(0, 4));
  const month = Number(full ? full[2] : short![1]);
  const day = Number(full ? full[3] : short![2]);
  const make = (year: number) => {
    const dt = new Date(Date.UTC(year, month - 1, day));
    const valid = month >= 1 && month <= 12 && day >= 1 && day <= 31 && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
    return valid ? toISO(dt) : null;
  };
  let iso = make(full ? Number(full[1]) : todayYear);
  // A bare "12月18号" said in January means last year's date, not the future.
  if (iso && !full && iso > ctx.today) iso = make(todayYear - 1);
  if (!iso || iso > ctx.today || iso < ctx.birthDate) {
    issues.push('日期没听清，按今天记');
    return undefined;
  }
  return iso;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function fieldFromKeyword(segment: string): Metric | undefined {
  const hits: Array<[number, Metric]> = [];
  const patterns: Array<[RegExp, Metric]> = [
    [/头围/g, 'head'],
    [/体重|重量/g, 'weight'],
    [/身高|身长/g, 'height'],
  ];
  for (const [re, field] of patterns) {
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(segment))) hits.push([m.index, field]);
  }
  if (hits.length > 0) {
    hits.sort((a, b) => a[0] - b[0]);
    return hits[hits.length - 1][1];
  }
  if (/头/.test(segment)) return 'head';
  if (/重/.test(segment)) return 'weight';
  if (/高/.test(segment)) return 'height';
  return undefined;
}

/** Extract height, weight, head circumference and a measured date from spoken text. */
export function parseVoiceText(raw: string, ctx: VoiceParseContext): VoiceParseResult {
  const issues: string[] = [];
  const text = normalizeVoiceText(raw);
  const result: VoiceParseResult = { issues };

  result.date = parseDate(text, ctx, issues);

  const numRe = /(\d+(?:\.\d+)?)\s*(毫米|厘米|公分|cm|mm|千克|公斤|kg|斤|克|g)?/gi;
  let lastEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = numRe.exec(text))) {
    const segment = text.slice(lastEnd, match.index);
    const start = match.index;
    lastEnd = numRe.lastIndex;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) continue;
    const unit = (match[2] ?? '').toLowerCase();
    let field = fieldFromKeyword(segment);
    let converted: number;
    let unitKind: 'cm' | 'kg' | 'none' = 'none';
    if (unit === '毫米' || unit === 'mm') {
      converted = value / 10;
      unitKind = 'cm';
    } else if (unit === '厘米' || unit === '公分' || unit === 'cm') {
      converted = value;
      unitKind = 'cm';
    } else if (unit === '千克' || unit === '公斤' || unit === 'kg') {
      converted = value;
      unitKind = 'kg';
    } else if (unit === '斤') {
      converted = value * 0.5;
      unitKind = 'kg';
    } else if (unit === '克' || unit === 'g') {
      converted = value / 1000;
      unitKind = 'kg';
    } else {
      converted = value;
    }
    if (!field && unitKind === 'kg') field = 'weight';
    if (!field && unitKind === 'cm') {
      if (result.height === undefined) field = 'height';
      else if (result.head === undefined) field = 'head';
    }
    if (!field) continue;
    // A unit always wins over a stray keyword in the same breath.
    if (unitKind === 'kg' && field !== 'weight' && !fieldFromKeyword(segment)) field = 'weight';
    converted = round2(converted);
    const meta = METRIC_META[field];
    if (!(converted > 0) || converted < meta.plausible[0] || converted > meta.plausible[1]) {
      const label = meta.label;
      if (!issues.includes(`${label} ${converted} 超出常见范围，没有填入`)) {
        issues.push(`${label} ${converted} 超出常见范围，没有填入`);
      }
      continue;
    }
    if (result[field] === undefined) result[field] = converted;
    void start;
  }
  return result;
}
