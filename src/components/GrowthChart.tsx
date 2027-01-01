import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import {
  METRIC_META,
  SEX_NOUN,
  LEVEL_META,
  evaluate,
  getAnchors,
} from '../lib/standards';
import type { Evaluation, Metric, Sex } from '../lib/standards';
import { ageInMonths, formatAge, formatDateCN } from '../lib/age';
import { formatValue } from '../lib/format';
import { chartAxisMax } from '../lib/chart';
import type { Baby, GrowthRecord } from '../lib/storage';

interface Props {
  metric: Metric;
  baby: Baby;
  records: GrowthRecord[];
}

interface PlotPoint {
  record: GrowthRecord;
  value: number;
  ageMonths: number;
  x: number;
  y: number;
  evaluation: Evaluation;
}

const VB_W = 360;
const VB_H = 276;
const M = { top: 18, right: 32, bottom: 30, left: 38 };
const PLOT_W = VB_W - M.left - M.right;
const PLOT_H = VB_H - M.top - M.bottom;

type RefKey = 'p3' | 'p10' | 'p25' | 'p50' | 'p75' | 'p90' | 'p97';
interface RefLine {
  key: RefKey;
  label: string;
  className: string;
}

/**
 * All seven percentile columns published in WS/T 423-2022 Appendix A, from
 * outer edge to outer edge. P10/P90 are dotted guides, P25/P75 solid thin
 * lines, P50 the median, P3/P97 the edge of the 94% band.
 */
const REFERENCE_LINES: RefLine[] = [
  { key: 'p97', label: 'P97', className: 'chart-edge' },
  { key: 'p90', label: 'P90', className: 'chart-line chart-line--soft' },
  { key: 'p75', label: 'P75', className: 'chart-line chart-line--mid' },
  { key: 'p50', label: 'P50', className: 'chart-line chart-line--median' },
  { key: 'p25', label: 'P25', className: 'chart-line chart-line--mid' },
  { key: 'p10', label: 'P10', className: 'chart-line chart-line--soft' },
  { key: 'p3', label: 'P3', className: 'chart-edge' },
];
const END_LABEL_GAP = 11.6;

function niceStep(raw: number): number {
  const exp = Math.floor(Math.log10(raw));
  const f = raw / 10 ** exp;
  let n: number;
  if (f <= 1) n = 1;
  else if (f <= 2) n = 2;
  else if (f <= 2.5) n = 2.5;
  else if (f <= 5) n = 5;
  else n = 10;
  return n * 10 ** exp;
}

function buildTicks(min: number, max: number, target = 6): { lo: number; hi: number; ticks: number[] } {
  const span = Math.max(max - min, 1e-6);
  const paddedMin = min - span * 0.04;
  const paddedMax = max + span * 0.04;
  const step = niceStep((paddedMax - paddedMin) / target);
  const lo = Math.floor(paddedMin / step) * step;
  const hi = Math.ceil(paddedMax / step) * step;
  const ticks: number[] = [];
  const count = Math.round((hi - lo) / step);
  for (let i = 0; i <= count; i++) ticks.push(Math.round((lo + i * step) * 1000) / 1000);
  return { lo, hi, ticks };
}

function tickText(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
}

/**
 * Hand-drawn SVG growth chart: official WS/T 423-2022 percentile fan (straight
 * segments between published anchors, never extended past them) plus the child's
 * measured points. A missing measurement is simply absent: it never becomes 0.
 */
export function GrowthChart({ metric, baby, records }: Props) {
  const meta = METRIC_META[metric];
  const sex: Sex = baby.gender;
  const noun = SEX_NOUN[sex];
  const anchors = useMemo(() => getAnchors(metric, sex), [metric, sex]);
  const stdMax = anchors[anchors.length - 1].month;

  const rawPoints = useMemo(
    () =>
      records
        .flatMap((record) => {
          const value = record[metric];
          if (typeof value !== 'number' || !Number.isFinite(value)) return [];
          return [{ record, value, ageMonths: ageInMonths(baby.birthDate, record.date) }];
        })
        .filter((p) => p.ageMonths >= 0)
        .sort((a, b) => a.ageMonths - b.ageMonths || (a.record.date < b.record.date ? -1 : 1)),
    [records, metric, baby.birthDate],
  );

  const maxAge = rawPoints.length ? rawPoints[rawPoints.length - 1].ageMonths : null;
  // Only draw up to the latest measurement of this metric plus 1–2 years
  // (0–2 years as a preview when there is nothing yet).
  const axisMax = chartAxisMax(maxAge);
  const visibleAnchors = anchors.filter((a) => a.month <= axisMax);
  const endAnchor = visibleAnchors[visibleAnchors.length - 1];
  const endMonth = endAnchor.month;
  // True when the axis runs past the published table (e.g. 7y vs 6y9m, or a
  // head measured after 3y). Only call that gap out when a real point exists.
  const hasPointsBeyondStandard = maxAge !== null && maxAge > stdMax + 0.001;
  const showBoundaryNote = axisMax > endMonth && rawPoints.length > 0;

  const xOf = (month: number) => M.left + (month / axisMax) * PLOT_W;

  const values: number[] = [];
  for (const a of visibleAnchors) values.push(a.p3, a.p97);
  for (const p of rawPoints) values.push(p.value);
  const yScale = buildTicks(Math.min(...values), Math.max(...values));
  const yOf = (v: number) => M.top + ((yScale.hi - v) / (yScale.hi - yScale.lo)) * PLOT_H;

  const points: PlotPoint[] = rawPoints.map((p) => ({
    ...p,
    x: xOf(p.ageMonths),
    y: yOf(p.value),
    evaluation: evaluate(metric, sex, p.ageMonths, p.value),
  }));

  const xTicks: number[] = [];
  for (let m = 0; m <= axisMax + 0.001; m += 12) xTicks.push(m);

  const xy = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const linePath = (key: RefKey) =>
    visibleAnchors.map((a, i) => `${i === 0 ? 'M' : 'L'}${xy(xOf(a.month), yOf(a[key]))}`).join(' ');

  // Direct labels at the right ends. The seven anchors sit only a few pixels
  // apart at the top of the height fan, so nudge them apart and draw a hair
  // line from each curve's true end to its label.
  const endLabels = REFERENCE_LINES.map((line) => {
    const ty = yOf(endAnchor[line.key]);
    return { ...line, ty, ly: ty + 3.2 };
  }).sort((a, b) => a.ty - b.ty);
  for (let i = 0; i < endLabels.length; i++) {
    const min = i === 0 ? M.top + 8 : endLabels[i - 1].ly + END_LABEL_GAP;
    endLabels[i].ly = Math.max(endLabels[i].ty + 3.2, min);
  }
  let labelCeiling = M.top + PLOT_H + 8;
  for (let i = endLabels.length - 1; i >= 0; i--) {
    endLabels[i].ly = Math.min(endLabels[i].ly, labelCeiling);
    labelCeiling = endLabels[i].ly - END_LABEL_GAP;
  }
  const bandPath = (low: 'p3' | 'p25', high: 'p75' | 'p97') => {
    const lower = visibleAnchors.map((a, i) => `${i === 0 ? 'M' : 'L'}${xy(xOf(a.month), yOf(a[low]))}`).join(' ');
    const upper = [...visibleAnchors].reverse().map((a) => `L${xy(xOf(a.month), yOf(a[high]))}`).join(' ');
    return `${lower} ${upper} Z`;
  };
  const measuredPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xy(p.x, p.y)}`).join(' ');

  const [activeId, setActiveId] = useState<string | null>(null);
  const active = points.find((p) => p.record.id === activeId) ?? null;
  // Pending touch / pen press: resolved on release so a swipe across the chart
  // can switch metrics without briefly flashing a tooltip.
  const touchDown = useRef<{ id: number; x: number; y: number } | null>(null);

  function nearest(clientX: number, clientY: number, el: SVGSVGElement): { point: PlotPoint | null; dist: number } {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return { point: null, dist: Infinity };
    const vx = ((clientX - rect.left) / rect.width) * VB_W;
    const vy = ((clientY - rect.top) / rect.height) * VB_H;
    let best: PlotPoint | null = null;
    let bestDist = Infinity;
    for (const p of points) {
      const d = Math.hypot(p.x - vx, p.y - vy);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return { point: best, dist: bestDist };
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === 'mouse') {
      const { point, dist } = nearest(e.clientX, e.clientY, e.currentTarget);
      if (point && dist <= 24) setActiveId(point.record.id);
      else setActiveId(null);
      return;
    }
    touchDown.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function onPointerUp(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === 'mouse') return;
    const down = touchDown.current;
    touchDown.current = null;
    if (!down || down.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) return;
    const { point, dist } = nearest(e.clientX, e.clientY, e.currentTarget);
    if (point && dist <= 24) setActiveId(point.record.id);
    else setActiveId(null);
  }

  function onPointerCancel() {
    touchDown.current = null;
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const { point, dist } = nearest(e.clientX, e.clientY, e.currentTarget);
    if (point && dist <= 18) setActiveId(point.record.id);
    else if (!e.currentTarget.matches(':focus-visible')) setActiveId(null);
  }

  function onPointerLeave(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === 'mouse' && !e.currentTarget.matches(':focus-visible')) setActiveId(null);
  }

  function onKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    if (!points.length) return;
    const idx = points.findIndex((p) => p.record.id === activeId);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = idx < 0 ? 0 : Math.min(points.length - 1, idx + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = idx < 0 ? points.length - 1 : Math.max(0, idx - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = points.length - 1;
    else if (e.key === 'Escape') {
      setActiveId(null);
      return;
    } else return;
    e.preventDefault();
    setActiveId(points[next].record.id);
  }

  const endYears = axisMax / 12;
  const rangeLabel = rawPoints.length === 0 ? `出生至 ${endYears} 岁 · 预览` : `出生至 ${endYears} 岁`;
  const footNote =
    metric === 'head'
      ? `背景七条线是官方 P3、P10、P25、P50、P75、P90、P97；头围参考标准仅到 3 岁${hasPointsBeyondStandard ? '，3 岁之后的测量点只展示数值，不做百分位换算' : ''}。`
      : `背景七条线是官方 P3、P10、P25、P50、P75、P90、P97；色带覆盖约 94% 的同龄${noun}，内层是中间一半。`;

  let tipTransform = 'translate(-50%, calc(-100% - 14px))';
  if (active) {
    const tx = active.x > VB_W * 0.62 ? '-88%' : active.x < VB_W * 0.3 ? '-12%' : '-50%';
    const ty = active.y < VB_H * 0.32 ? '16px' : 'calc(-100% - 14px)';
    tipTransform = `translate(${tx}, ${ty})`;
  }

  return (
    <section className="chart-card" aria-labelledby="chart-title">
      <header className="chart-card__head">
        <div>
          <h2 className="chart-title" id="chart-title">
            {meta.label}曲线
          </h2>
          <p className="chart-subtitle">
            {noun} · {rangeLabel}
          </p>
        </div>
        <span className="chart-unit" aria-hidden="true">
          {meta.unit}
        </span>
      </header>

      <div className="chart-wrap">
        <svg
          className="chart-svg"
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          role="img"
          aria-roledescription="可交互折线图"
          aria-label={`${baby.name}的${meta.label}生长曲线，横轴从出生到 ${endYears} 岁，背景色带和七条线是官方百分位 P3 到 P97 的参考范围。${points.length ? '聚焦后可用左右方向键逐个查看测量点，或者展开下方的数据表。' : '还没有测量点。'}`}
          tabIndex={points.length ? 0 : -1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerLeave}
          onFocus={() => {
            if (!activeId && points.length) setActiveId(points[points.length - 1].record.id);
          }}
          onBlur={() => setActiveId(null)}
          onKeyDown={onKeyDown}
        >
          <defs>
            <clipPath id={`plot-clip-${metric}`}>
              <rect x={M.left} y={M.top} width={PLOT_W} height={PLOT_H} />
            </clipPath>
          </defs>

          {/* horizontal grid, solid hairlines one step off the surface */}
          {yScale.ticks.map((t) => (
            <g key={`y-${t}`}>
              <line x1={M.left} x2={M.left + PLOT_W} y1={yOf(t)} y2={yOf(t)} className="chart-grid" />
              <text x={M.left - 8} y={yOf(t) + 3.6} textAnchor="end" className="chart-axis-label">
                {tickText(t)}
              </text>
            </g>
          ))}

          {xTicks.map((m) => (
            <text key={`x-${m}`} x={xOf(m)} y={VB_H - 8} textAnchor="middle" className="chart-axis-label">
              {m === 0 ? '出生' : `${m / 12}岁`}
            </text>
          ))}

          <g clipPath={`url(#plot-clip-${metric})`}>
            <path d={bandPath('p3', 'p97')} className="chart-band chart-band--outer" />
            <path d={bandPath('p25', 'p75')} className="chart-band chart-band--inner" />
            {REFERENCE_LINES.map((line) =>
              line.key === 'p50' ? (
                <path key={line.key} pathLength={1} d={linePath(line.key)} className={line.className} />
              ) : (
                <path key={line.key} d={linePath(line.key)} className={line.className} />
              ),
            )}
            {points.length > 1 && (
              <path pathLength={1} d={measuredPath} className="chart-line chart-line--measured" />
            )}
          </g>

          {/* direct labels for all seven official percentile lines */}
          {endLabels.map((l) => {
            const shifted = Math.abs(l.ly - (l.ty + 3.2)) > 1.4;
            return (
              <g key={l.key}>
                {shifted && (
                  <line
                    x1={xOf(endMonth) + 1.4}
                    y1={l.ty}
                    x2={xOf(endMonth) + 4.8}
                    y2={l.ly - 3.1}
                    className="chart-leader"
                  />
                )}
                <text
                  x={xOf(endMonth) + 6}
                  y={l.ly}
                  className={`chart-end-label${l.key === 'p50' ? ' chart-end-label--strong' : ''}`}
                >
                  {l.label}
                </text>
              </g>
            );
          })}

          {showBoundaryNote && (
            <text x={xOf(endMonth) - 5} y={M.top + 10} textAnchor="end" className="chart-boundary-note">
              {metric === 'head' ? '标准表到 3 岁' : '标准表到 6 岁 9 个月'}
            </text>
          )}

          {points.map((p) => {
            const isActive = p.record.id === activeId;
            return (
              <g key={p.record.id} className="chart-point">
                {isActive && <circle cx={p.x} cy={p.y} r={10} className="chart-point__halo" />}
                <circle cx={p.x} cy={p.y} r={isActive ? 5.3 : 4.2} className="chart-point__dot" />
              </g>
            );
          })}
        </svg>

        {active && (
          <div
            className="chart-tip"
            role="status"
            aria-live="polite"
            style={{ left: `${(active.x / VB_W) * 100}%`, top: `${(active.y / VB_H) * 100}%`, transform: tipTransform }}
          >
            <p className="chart-tip__date">
              {formatDateCN(active.record.date)}
              <span> · {formatAge(baby.birthDate, active.record.date)}</span>
            </p>
            <p className="chart-tip__value">
              <strong>{formatValue(active.value)}</strong>
              <span className="chart-tip__unit">{meta.unit}</span>
            </p>
            <p className="chart-tip__note">
              {active.evaluation.status === 'ok'
                ? `${LEVEL_META[active.evaluation.level].label} · 约第 ${active.evaluation.percentileText} 百分位`
                : active.evaluation.status === 'out-of-range'
                  ? '超出参考标准覆盖的月龄，仅展示数值'
                  : '测量日期早于出生日期'}
            </p>
          </div>
        )}
      </div>

      <div className="chart-legend" aria-hidden="true">
        <span className="legend-item">
          <i className="legend-key legend-key--measured" />
          {baby.name}的测量
        </span>
        <span className="legend-item">
          <i className="legend-key legend-key--band" />
          同龄{noun}参考范围
        </span>
      </div>

      <p className="chart-footnote">{footNote}</p>

      {points.length > 0 && (
        <details className="chart-data">
          <summary>查看数据表</summary>
          <div className="chart-data__scroll">
            <table>
              <caption className="sr-only">
                {baby.name}的{meta.label}测量记录，按时间正序
              </caption>
              <thead>
                <tr>
                  <th scope="col">日期</th>
                  <th scope="col">年龄</th>
                  <th scope="col">{meta.labelWithUnit}</th>
                  <th scope="col">位置</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.record.id}>
                    <td>{p.record.date}</td>
                    <td>{formatAge(baby.birthDate, p.record.date)}</td>
                    <td>{formatValue(p.value)}</td>
                    <td>
                      {p.evaluation.status === 'ok'
                        ? `${LEVEL_META[p.evaluation.level].label}（约第 ${p.evaluation.percentileText} 百分位）`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
