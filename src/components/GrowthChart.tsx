import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  METRIC_META,
  SEX_NOUN,
  LEVEL_META,
  evaluate,
  getAnchors,
} from '../lib/standards';
import type { Evaluation, Metric, Sex } from '../lib/standards';
import { ageInMonths, formatAge, formatDateCN } from '../lib/age';
import { formatDelta, formatValue } from '../lib/format';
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
  evaluation: Evaluation | null;
  change?: string;
}

const VB_W = 360;
/** Phones use a shorter viewBox so the whole home view can fit on one screen. */
const COMPACT_QUERY = '(max-width: 520px), (max-width: 979px) and (max-height: 1079px)';
const CHART_ROOMY = { h: 276, m: { top: 18, right: 32, bottom: 30, left: 38 } };
const CHART_COMPACT = { h: 220, m: { top: 12, right: 32, bottom: 22, left: 38 } };
/** Fullscreen chart: the viewBox is fitted to the canvas, keeping type and strokes readable. */
const CHART_FULL_MARGIN = { top: 14, right: 32, bottom: 24, left: 38 };
const FULL_SCALE_MIN = 1;
const FULL_SCALE_MAX = 1.8;
/** Two taps / clicks inside this window and radius toggle fullscreen. */
const DOUBLE_TAP_MS = 340;
const DOUBLE_TAP_DIST_PX = 28;

function useCompactChart(): boolean {
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia(COMPACT_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return compact;
}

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
/** Horizontal travel (CSS px) before a touch turns into a scrub along the plot. */
const SCRUB_START_PX = 6;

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

/**
 * Hand-drawn SVG growth chart: official WS/T 423-2022 percentile fan (straight
 * segments between published anchors, never extended past them) plus the child's
 * measured points. A missing measurement is simply absent: it never becomes 0.
 */
export function GrowthChart({ metric, baby, records }: Props) {
  const compact = useCompactChart();
  const [fullscreen, setFullscreen] = useState(false);
  const [fullSize, setFullSize] = useState<{ w: number; h: number } | null>(null);
  // Height kept in the page while the card is portalled, so the layout and
  // scroll position behind the overlay never move.
  const [ghostHeight, setGhostHeight] = useState<number | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fsBtnRef = useRef<HTMLButtonElement>(null);
  const wasFull = useRef(false);

  // ViewBox in "chart units". Inline it is fixed (short on phones); fullscreen
  // it is derived from the measured canvas so the drawing fills the screen
  // exactly and 1 unit ≈ 1–1.8 CSS px.
  let vbW = VB_W;
  let vbH: number;
  let M: { top: number; right: number; bottom: number; left: number };
  if (fullscreen) {
    const w = fullSize?.w ?? 340;
    const h = fullSize?.h ?? 460;
    const scale = Math.min(FULL_SCALE_MAX, Math.max(FULL_SCALE_MIN, w / VB_W));
    vbW = w / scale;
    vbH = vbW * (h / w);
    M = CHART_FULL_MARGIN;
  } else {
    vbH = compact ? CHART_COMPACT.h : CHART_ROOMY.h;
    M = compact ? CHART_COMPACT.m : CHART_ROOMY.m;
  }
  const PLOT_W = vbW - M.left - M.right;
  const PLOT_H = vbH - M.top - M.bottom;
  const meta = METRIC_META[metric];
  const sex: Sex = baby.gender;
  const noun = SEX_NOUN[sex];
  const isFoot = metric === 'foot';
  const anchors = useMemo(() => metric === 'foot' ? [] : getAnchors(metric, sex), [metric, sex]);
  const stdMax = anchors[anchors.length - 1]?.month ?? 0;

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
  // (0–2 years as a preview when there is nothing yet). Head circumference has
  // no reference data past 36 months, so a child still within the table stops
  // the axis at 3 years instead of leaving an empty future band.
  const rawAxisMax = chartAxisMax(maxAge);
  const axisMax = metric === 'head' && maxAge !== null && maxAge <= stdMax ? Math.min(rawAxisMax, stdMax) : rawAxisMax;
  const visibleAnchors = anchors.filter((a) => a.month <= axisMax);
  const endAnchor = visibleAnchors[visibleAnchors.length - 1];
  const endMonth = endAnchor?.month ?? 0;
  // True when the axis runs past the published table (e.g. 7y vs 6y9m, or a
  // head measured after 3y). Only call that gap out when a real point exists.
  const hasPointsBeyondStandard = maxAge !== null && maxAge > stdMax + 0.001;
  const showBoundaryNote = !isFoot && axisMax > endMonth && rawPoints.length > 0;

  // For a personal trend, use the actual time span, even for measurements days apart.
  const firstAge = rawPoints[0]?.ageMonths ?? 0;
  const duration = (maxAge ?? firstAge) - firstAge;
  const xOf = (month: number) => {
    if (!isFoot) return M.left + (month / axisMax) * PLOT_W;
    const fraction = duration > 0 ? (month - firstAge) / duration : 0.5;
    return M.left + (0.04 + fraction * 0.92) * PLOT_W;
  };

  const values: number[] = [];
  for (const a of visibleAnchors) values.push(a.p3, a.p97);
  for (const p of rawPoints) values.push(p.value);
  // A single point or equal readings still need distinct, readable tick labels.
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = isFoot ? Math.max(0, (1 - (max - min)) / 2) : 0;
  const yScale = buildTicks(
    Math.max(0, min - pad),
    max + pad,
    fullscreen ? Math.max(3, Math.min(6, Math.floor(PLOT_H / 26) + 1)) : 6,
  );
  const yOf = (v: number) => M.top + ((yScale.hi - v) / (yScale.hi - yScale.lo)) * PLOT_H;

  const points: PlotPoint[] = rawPoints.map((p, index) => ({
    ...p,
    x: xOf(p.ageMonths),
    y: yOf(p.value),
    evaluation: metric === 'foot' ? null : evaluate(metric, sex, p.ageMonths, p.value),
    change: !isFoot || index === 0 ? undefined : `${formatDelta(p.value, rawPoints[index - 1].value)} ${meta.unit}`,
  }));

  const xTicks: { x: number; label: string }[] = [];
  if (isFoot) {
    // Always label both ends. Skip intermediate dates which would touch either neighbour.
    for (const point of points) {
      const last = points[points.length - 1];
      const prev = xTicks[xTicks.length - 1];
      if (prev && point !== last && (point.x - prev.x < 76 || last.x - point.x < 76)) continue;
      xTicks.push({ x: point.x, label: point.record.date.slice(2).replaceAll('-', '.') });
    }
  } else {
    for (let m = 0; m <= axisMax + 0.001; m += 12) xTicks.push({ x: xOf(m), label: m === 0 ? '出生' : `${m / 12}岁` });
  }

  const xy = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const linePath = (key: RefKey) =>
    visibleAnchors.map((a, i) => `${i === 0 ? 'M' : 'L'}${xy(xOf(a.month), yOf(a[key]))}`).join(' ');

  // Direct labels at the right ends. The seven anchors sit only a few pixels
  // apart at the top of the height fan, so nudge them apart and draw a hair
  // line from each curve's true end to its label.
  const endLabels = (endAnchor ? REFERENCE_LINES : []).map((line) => {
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
  // Keyboard focus ring only: pointer / touch presses never draw an outline.
  const [keyRing, setKeyRing] = useState(false);
  const lastPointerAt = useRef(0);
  const keyFocus = useRef(false);
  // A finger or mouse press on the plot. Touch / pen stays pending until the
  // gesture proves horizontal (scrub) or ends as a tap, so a vertical drag
  // still scrolls the page without flashing a tooltip.
  const scrub = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    ignored: boolean;
  } | null>(null);
  // Last tap / click on the plot, for the double-tap fullscreen shortcut.
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  // Blur caused by moving focus between inline and fullscreen keeps the selection.
  const toggledAt = useRef(0);

  function nearest(clientX: number, clientY: number, el: SVGSVGElement): { point: PlotPoint | null; dist: number } {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return { point: null, dist: Infinity };
    const vx = ((clientX - rect.left) / rect.width) * vbW;
    const vy = ((clientY - rect.top) / rect.height) * vbH;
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

  // Nearest measurement by horizontal position alone: while sliding a finger
  // across the plot the selection follows the time axis, wherever the line sits.
  function nearestByX(clientX: number, el: SVGSVGElement): PlotPoint | null {
    if (!points.length) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return null;
    const vx = ((clientX - rect.left) / rect.width) * vbW;
    let best = points[0];
    let bestDx = Math.abs(best.x - vx);
    for (let i = 1; i < points.length; i++) {
      const dx = Math.abs(points[i].x - vx);
      if (dx < bestDx) {
        best = points[i];
        bestDx = dx;
      }
    }
    return best;
  }

  function enterOrExitFullscreen() {
    toggledAt.current = performance.now();
    lastTap.current = null;
    keyFocus.current = false;
    setKeyRing(false);
    scrub.current = null;
    if (!fullscreen) {
      const el = cardRef.current;
      if (el) {
        const cs = getComputedStyle(el);
        const margin = (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
        setGhostHeight(el.getBoundingClientRect().height + margin);
      }
    }
    setFullscreen((v) => !v);
  }

  function registerTap(x: number, y: number) {
    const now = performance.now();
    const prev = lastTap.current;
    if (prev && now - prev.t <= DOUBLE_TAP_MS && Math.hypot(x - prev.x, y - prev.y) <= DOUBLE_TAP_DIST_PX) {
      enterOrExitFullscreen();
    } else {
      lastTap.current = { t: now, x, y };
    }
  }

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    // The chart owns gestures that start on it: no metric swipe, no focus ring.
    e.stopPropagation();
    lastPointerAt.current = performance.now();
    keyFocus.current = false;
    setKeyRing(false);
    const el = e.currentTarget;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      if (points.length) {
        const { point, dist } = nearest(e.clientX, e.clientY, el);
        if (point && dist <= 24) setActiveId(point.record.id);
        else setActiveId(null);
      }
    }
    scrub.current = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
      ignored: false,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best-effort */
    }
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const s = scrub.current;
    if (s && s.pointerId === e.pointerId) {
      if (s.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        scrub.current = null;
      } else {
        s.lastX = e.clientX;
        s.lastY = e.clientY;
        if (!s.moved) {
          const dx = e.clientX - s.startX;
          const dy = e.clientY - s.startY;
          if (Math.hypot(dx, dy) < SCRUB_START_PX) return;
          // A mostly-vertical drag belongs to the page scroll.
          if (s.pointerType !== 'mouse' && Math.abs(dy) > Math.abs(dx) * 1.05) {
            s.ignored = true;
            return;
          }
          s.moved = true;
        }
        if (s.ignored) return;
        const p = nearestByX(e.clientX, e.currentTarget);
        if (p) setActiveId(p.record.id);
        return;
      }
    }
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const { point, dist } = nearest(e.clientX, e.clientY, e.currentTarget);
    if (point && dist <= 18) setActiveId(point.record.id);
    else if (!keyFocus.current) setActiveId(null);
  }

  function onPointerUp(e: PointerEvent<SVGSVGElement>) {
    const s = scrub.current;
    if (!s || s.pointerId !== e.pointerId) return;
    scrub.current = null;
    if (e.pointerType === 'mouse') {
      if (e.button === 0 && !s.moved) registerTap(s.lastX, s.lastY);
      else lastTap.current = null;
      return;
    }
    if (s.moved || s.ignored) {
      lastTap.current = null;
      return;
    }
    if (points.length) {
      const { point, dist } = nearest(s.lastX, s.lastY, e.currentTarget);
      if (point && dist <= 24) setActiveId(point.record.id);
      else setActiveId(null);
    }
    registerTap(s.lastX, s.lastY);
  }

  function onPointerCancel(e: PointerEvent<SVGSVGElement>) {
    const s = scrub.current;
    if (s && s.pointerId === e.pointerId) scrub.current = null;
    lastTap.current = null;
  }

  function onPointerLeave(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType !== 'mouse') return;
    if (scrub.current && scrub.current.pointerType === 'mouse') return;
    if (!keyFocus.current) setActiveId(null);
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
      if (fullscreen) {
        setFullscreen(false);
        return;
      }
      setActiveId(null);
      return;
    } else return;
    e.preventDefault();
    keyFocus.current = true;
    setKeyRing(true);
    setActiveId(points[next].record.id);
  }

  const endYears = axisMax / 12;
  const rangeLabel = rawPoints.length === 0 ? `出生至 ${endYears} 岁 · 预览` : `出生至 ${endYears} 岁`;
  const axisDescription = isFoot ? '横轴为测量日期。' : `横轴从出生到 ${endYears} 岁，背景色带和七条线是官方百分位 P3 到 P97 的参考范围。`;
  const footNote =
    metric === 'head'
      ? `背景七条线是官方 P3、P10、P25、P50、P75、P90、P97；头围参考标准仅到 3 岁${hasPointsBeyondStandard ? '，3 岁之后的测量点只展示数值，不做百分位换算' : ''}。`
      : `背景七条线是官方 P3、P10、P25、P50、P75、P90、P97；色带覆盖约 94% 的同龄${noun}，内层是中间一半。`;
  const shortFootNote =
    metric === 'head'
      ? `七条线为官方 P3–P97 百分位；头围标准仅到 3 岁${hasPointsBeyondStandard ? '，3 岁后只展示数值' : ''}。`
      : `七条线为官方 P3–P97 百分位；色带约含 94% 同龄${noun}。`;

  let tipTransform = 'translate(-50%, calc(-100% - 14px))';
  if (active) {
    const tx = active.x > vbW * 0.62 ? '-88%' : active.x < vbW * 0.3 ? '-12%' : '-50%';
    const ty = active.y < vbH * 0.32 ? '16px' : 'calc(-100% - 14px)';
    tipTransform = `translate(${tx}, ${ty})`;
  }

  // Measure the fullscreen canvas so its viewBox matches the box exactly.
  useLayoutEffect(() => {
    if (!fullscreen) return;
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      setFullSize((prev) =>
        prev && Math.abs(prev.w - r.width) < 0.5 && Math.abs(prev.h - r.height) < 0.5 ? prev : { w: r.width, h: r.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('orientationchange', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', measure);
    };
  }, [fullscreen]);

  // Fullscreen overlay: lock the page behind it, move focus into the overlay,
  // and hand focus back to the toggle button on the way out. Focus is set a
  // beat later so a touch's compatibility mouse events cannot pull it back out.
  useEffect(() => {
    if (!fullscreen) {
      if (!wasFull.current) return;
      wasFull.current = false;
      const timer = window.setTimeout(() => fsBtnRef.current?.focus({ preventScroll: true }), 60);
      return () => window.clearTimeout(timer);
    }
    wasFull.current = true;
    const bodyOverflow = document.body.style.overflow;
    const htmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const timer = window.setTimeout(() => fsBtnRef.current?.focus({ preventScroll: true }), 60);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = htmlOverflow;
    };
  }, [fullscreen]);

  // Esc leaves fullscreen; Tab stays inside the overlay while it is open.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFullscreen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const root = cardRef.current;
      if (!root) return;
      const items = Array.from(
        root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (current === first || !root.contains(current)) {
          e.preventDefault();
          last.focus();
        }
      } else if (current === last || !root.contains(current)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const card = (
    <section
      ref={cardRef}
      className={`chart-card${fullscreen ? ' chart-card--full' : ''}`}
      aria-labelledby="chart-title"
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen ? true : undefined}
    >
      <header className="chart-card__head">
        <div>
          <h2 className="chart-title" id="chart-title">
            {meta.label}曲线 <span className="chart-unit" aria-hidden="true">{meta.unit}</span>
          </h2>
          <p className="chart-subtitle">
            {isFoot ? `按日期 · 共 ${points.length} 次` : `${noun} · ${rangeLabel}`}
          </p>
        </div>
        <div className="chart-card__tools">
          <button
            type="button"
            ref={fsBtnRef}
            className="chart-fs-btn"
            aria-label={fullscreen ? '退出全屏' : '全屏查看图表（也可以双击图表）'}
            title={fullscreen ? '退出全屏（Esc）' : '全屏（也可以双击图表）'}
            onClick={enterOrExitFullscreen}
          >
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {fullscreen ? (
                <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
              ) : (
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              )}
            </svg>
            {fullscreen && <span className="chart-fs-btn__label">退出全屏</span>}
          </button>
        </div>
      </header>

      <div className="chart-wrap">
        <div className="chart-canvas" ref={canvasRef}>
        <svg
          className={`chart-svg${keyRing ? ' is-kbd-focus' : ''}`}
          viewBox={`0 0 ${vbW} ${vbH}`}
          role="img"
          aria-roledescription="可交互折线图"
          aria-label={`${baby.name}的${meta.label}生长曲线，${axisDescription}${points.length ? '在图上左右滑动可以逐条查看测量点；双击图表可以全屏；聚焦后也可用左右方向键逐个查看，或者展开数据表。' : '还没有测量点。双击图表可以全屏。'}`}
          tabIndex={points.length ? 0 : -1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerLeave}
          onFocus={() => {
            // Focus caused by a tap / click keeps whatever the press selected and shows no ring.
            if (performance.now() - lastPointerAt.current < 500) return;
            setKeyRing(true);
            if (!activeId && points.length) setActiveId(points[points.length - 1].record.id);
          }}
          onBlur={(e) => {
            keyFocus.current = false;
            setKeyRing(false);
            scrub.current = null;
            // Moving focus to the fullscreen button keeps the selected point;
            // leaving the card (or toggling between inline and fullscreen) clears it.
            const next = e.relatedTarget as Node | null;
            if (next && cardRef.current?.contains(next)) return;
            if (performance.now() - toggledAt.current > 400) setActiveId(null);
          }}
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
                {formatValue(t)}
              </text>
            </g>
          ))}

          {xTicks.map(({ x, label }) => (
            <text key={x} x={x} y={vbH - 8} textAnchor="middle" className="chart-axis-label">
              {label}
            </text>
          ))}

          <g clipPath={`url(#plot-clip-${metric})`}>
            {!isFoot && (
              <>
                <path d={bandPath('p3', 'p97')} className="chart-band chart-band--outer" />
                <path d={bandPath('p25', 'p75')} className="chart-band chart-band--inner" />
                {REFERENCE_LINES.map((line) =>
                  line.key === 'p50' ? (
                    <path key={line.key} pathLength={1} d={linePath(line.key)} className={line.className} />
                  ) : (
                    <path key={line.key} d={linePath(line.key)} className={line.className} />
                  ),
                )}
              </>
            )}
            {points.length > 1 && (
              <path pathLength={1} d={measuredPath} className="chart-line chart-line--measured" />
            )}
            {active && (
              <line
                x1={active.x}
                x2={active.x}
                y1={M.top}
                y2={M.top + PLOT_H}
                className="chart-guide"
              />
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
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isActive ? 5.4 : 4.2}
                  className={`chart-point__dot${isActive ? ' chart-point__dot--active' : ''}`}
                />
              </g>
            );
          })}
        </svg>

        {active && (
          <div
            className="chart-tip"
            role="status"
            aria-live="polite"
            style={{ left: `${(active.x / vbW) * 100}%`, top: `${(active.y / vbH) * 100}%`, transform: tipTransform }}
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
              {!active.evaluation
                ? active.change ? `较上次 ${active.change}` : '首次记录'
                : active.evaluation.status === 'ok'
                ? `${LEVEL_META[active.evaluation.level].label} · 约第 ${active.evaluation.percentileText} 百分位`
                : active.evaluation.status === 'out-of-range'
                  ? '超出参考标准覆盖的月龄，仅展示数值'
                  : '测量日期早于出生日期'}
            </p>
          </div>
        )}
        </div>
      </div>

      <div className="chart-legend" aria-hidden="true">
        <span className="legend-item">
          <i className="legend-key legend-key--measured" />
          {baby.name}的测量
        </span>
        {!isFoot && (
          <span className="legend-item">
            <i className="legend-key legend-key--band" />
            同龄{noun}参考范围
          </span>
        )}
      </div>

      <p className="chart-footnote">
        {isFoot ? '从脚后跟量到最长的脚趾，左右脚取较长的一边。' : (
          <>
            <span className="chart-footnote__full">{footNote}</span>
            <span className="chart-footnote__short">{shortFootNote}</span>
          </>
        )}
      </p>

      {points.length > 0 && (
        <details
          className="chart-data"
          onToggle={(event) => {
            // The summary sits by the chart title. Keep it reachable while revealing the first rows.
            if (event.currentTarget.open) {
              cardRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
            }
          }}
        >
          <summary>查看数据表</summary>
          <div className="chart-data__scroll">
            <table>
              <caption className="sr-only">
                {baby.name}的{meta.label}测量记录，按时间倒序（最近的在前）
              </caption>
              <thead>
                <tr>
                  <th scope="col">日期 · 年龄</th>
                  <th scope="col">{meta.labelWithUnit}</th>
                  <th scope="col">{isFoot ? '较上次' : '位置'}</th>
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((p) => (
                  <tr key={p.record.id}>
                    <td>
                      <span className="chart-data__date">{p.record.date}</span>
                      <span className="chart-data__age">{formatAge(baby.birthDate, p.record.date)}</span>
                    </td>
                    <td>{formatValue(p.value)}</td>
                    <td>
                      {!p.evaluation ? p.change ?? '首次记录' : p.evaluation.status === 'ok'
                        ? `${LEVEL_META[p.evaluation.level].label} · ${p.evaluation.percentileText}%`
                        : '超出范围'}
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

  // Fullscreen mounts the card at the end of <body> so position:fixed is
  // measured against the viewport even while the home pane is transformed.
  // A ghost of the same height stays in the page to hold the layout in place.
  if (fullscreen) {
    return (
      <>
        <div className="chart-card-ghost" aria-hidden="true" style={ghostHeight === null ? undefined : { height: ghostHeight }} />
        {createPortal(card, document.body)}
      </>
    );
  }
  return card;
}
