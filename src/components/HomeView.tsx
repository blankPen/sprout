import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  LEVEL_META,
  METRICS,
  METRIC_META,
  SEX_NOUN,
  describeMedianGap,
  describeShare,
  evaluate,
} from '../lib/standards';
import type { Metric } from '../lib/standards';
import { ageInMonths, formatAge, formatDateCN } from '../lib/age';
import { formatValue, latestWithMetric } from '../lib/format';
import type { GrowthState } from '../lib/storage';
import { MetricTabs } from './MetricTabs';
import { PercentileRuler } from './PercentileRuler';
import { GrowthChart } from './GrowthChart';
import { EmptyGlyph } from './BrandMark';

interface Props {
  state: GrowthState;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
  freshKey: number;
}

type SwipeDir = 'next' | 'prev';

/** Horizontal drag that can turn into a metric switch; null until the gesture's axis is clear. */
const SWIPE_START_PX = 7;
/** Release thresholds: a deliberate drag, or a short quick flick. */
const SWIPE_DISTANCE_PX = 44;
const SWIPE_FLICK_DISTANCE_PX = 14;
const SWIPE_FLICK_VELOCITY = 0.25; // px / ms (250 px/s; slow drags stay well under 0.15)

/** The main view: where the latest height / weight / head sits among same-age peers. */
export function HomeView({ state, metric, onMetricChange, freshKey }: Props) {
  const { baby, records } = state;
  const meta = METRIC_META[metric];
  const noun = SEX_NOUN[baby.gender];
  const latest = latestWithMetric(records, metric);
  const evaluation = latest
    ? evaluate(metric, baby.gender, ageInMonths(baby.birthDate, latest.record.date), latest.value)
    : null;

  const headWord = baby.gender === 'girls' ? '她' : '他';

  // Token swaps the pane's key so the slide-in animation replays once per switch.
  const [paneAnim, setPaneAnim] = useState<{ dir: SwipeDir; seq: number } | null>(null);
  const seqRef = useRef(0);
  const paneRef = useRef<HTMLDivElement>(null);
  const swipe = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startT: 0,
    lastX: 0,
    lastT: 0,
    vx: 0,
    dx: 0,
    axis: null as null | 'h' | 'v',
  });

  function goTo(next: Metric, dir?: SwipeDir) {
    if (next === metric) return;
    const from = METRICS.indexOf(metric);
    const to = METRICS.indexOf(next);
    seqRef.current += 1;
    setPaneAnim({ dir: dir ?? (to > from ? 'next' : 'prev'), seq: seqRef.current });
    onMetricChange(next);
  }

  function resetPane(pane: HTMLDivElement) {
    pane.classList.remove('is-swiping');
    pane.style.transform = '';
    pane.style.opacity = '';
  }

  function onPanePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (e.pointerType === 'pen' && e.button !== 0) return;
    if (swipe.current.active) return;
    const target = e.target as Element | null;
    if (target?.closest('button, a, input, textarea, select, label, summary, details, [role="tab"]')) return;
    const s = swipe.current;
    s.active = true;
    s.pointerId = e.pointerId;
    s.startX = e.clientX;
    s.startY = e.clientY;
    s.startT = performance.now();
    s.lastX = e.clientX;
    s.lastT = s.startT;
    s.vx = 0;
    s.dx = 0;
    s.axis = null;
  }

  function onPanePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = swipe.current;
    if (!s.active || e.pointerId !== s.pointerId) return;
    const rawX = e.clientX - s.startX;
    const rawY = e.clientY - s.startY;
    if (!s.axis) {
      if (Math.abs(rawX) < SWIPE_START_PX && Math.abs(rawY) < SWIPE_START_PX) return;
      if (Math.abs(rawX) > Math.abs(rawY) * 1.15) {
        s.axis = 'h';
        const pane = paneRef.current;
        if (pane) {
          pane.classList.add('is-swiping');
          try {
            pane.setPointerCapture(e.pointerId);
          } catch {
            /* capture is best-effort */
          }
        }
      } else {
        // Vertical gesture: hand it back to native scrolling.
        s.axis = 'v';
        s.active = false;
        return;
      }
    }
    if (s.axis !== 'h') return;

    const idx = METRICS.indexOf(metric);
    const atEdge = (rawX > 0 && idx === 0) || (rawX < 0 && idx === METRICS.length - 1);
    const magnitude = Math.abs(rawX);
    const resisted = magnitude > 180 ? 180 + (magnitude - 180) * 0.5 : magnitude;
    const damp = atEdge ? 0.26 : 0.78;
    s.dx = Math.sign(rawX) * resisted * damp;

    const now = performance.now();
    const dt = now - s.lastT;
    if (dt > 0) {
      const instant = (e.clientX - s.lastX) / dt;
      s.vx = s.vx * 0.55 + instant * 0.45;
      s.lastX = e.clientX;
      s.lastT = now;
    }

    const pane = paneRef.current;
    if (pane) {
      pane.style.transform = `translate3d(${s.dx}px, 0, 0)`;
      pane.style.opacity = String(1 - Math.min(0.16, Math.abs(s.dx) / 1000));
    }
  }

  function endSwipe(e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const s = swipe.current;
    if (e.pointerId !== s.pointerId) return;
    const wasTracking = s.active;
    s.active = false;
    const pane = paneRef.current;
    if (!pane) return;
    resetPane(pane);
    if (cancelled || !wasTracking || s.axis !== 'h') return;
    const idx = METRICS.indexOf(metric);
    const goNext = s.dx < 0;
    const target = METRICS[idx + (goNext ? 1 : -1)];
    const far = Math.abs(s.dx) >= SWIPE_DISTANCE_PX;
    // Short flicks may only produce two or three move events, where the smoothed
    // per-event velocity swings with frame jitter; also consider the gesture's
    // average velocity so a genuinely quick flick is never missed.
    const elapsed = Math.max(1, performance.now() - s.startT);
    const avgV = (s.lastX - s.startX) / elapsed;
    const speed = Math.abs(avgV) > Math.abs(s.vx) ? avgV : s.vx;
    const flick =
      Math.abs(speed) >= SWIPE_FLICK_VELOCITY && Math.abs(s.dx) >= SWIPE_FLICK_DISTANCE_PX && Math.sign(speed) === Math.sign(s.dx);
    if (!target || !(far || flick)) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(6);
    goTo(target, goNext ? 'next' : 'prev');
  }

  return (
    <div className="home" id="metric-panel" role="tabpanel" aria-labelledby={`tab-${metric}`}>
      <h1 className="sr-only">
        {baby.name}的成长：看看{meta.label}在同龄{noun}中的位置
      </h1>

      <MetricTabs records={records} value={metric} onChange={(next) => goTo(next)} />

      <div
        key={`${metric}-${paneAnim?.seq ?? 0}`}
        ref={paneRef}
        className={`metric-pane${paneAnim ? ` metric-pane--from-${paneAnim.dir}` : ''}`}
        onPointerDown={onPanePointerDown}
        onPointerMove={onPanePointerMove}
        onPointerUp={(e) => endSwipe(e, false)}
        onPointerCancel={(e) => endSwipe(e, true)}
      >
        {latest && evaluation ? (
          evaluation.status === 'ok' ? (
            <article className="standing" aria-label={`${meta.label}发育位置`}>
              <p className="standing__when">
                最近一次测量在 {formatDateCN(latest.record.date)}，当时{formatAge(baby.birthDate, latest.record.date)}
              </p>
              <div className="standing__main">
                <p className="standing__value">
                  <span className="standing__number">{formatValue(latest.value)}</span>
                  <span className="standing__unit">{meta.unit}</span>
                </p>
                <div
                  className={`stamp${
                    evaluation.percentileText.length >= 5 ? ' stamp--wide' : evaluation.percentileText.length === 4 ? ' stamp--decimal' : ''
                  }`}
                  role="img"
                  aria-label={`约第 ${evaluation.percentileText} 百分位`}
                >
                  <span className="stamp__small" aria-hidden="true">
                    约 · 百分位
                  </span>
                  <span className="stamp__number" aria-hidden="true">
                    {evaluation.percentileText}
                  </span>
                </div>
              </div>
              <p className="standing__verdict">
                在同龄{noun}中属于
                <strong>{LEVEL_META[evaluation.level].label}</strong>
              </p>
              <PercentileRuler
                percentile={evaluation.percentile}
                percentileText={evaluation.percentileText}
                level={evaluation.level}
                metric={metric}
                sexNoun={noun}
              />
              <p className="standing__delta">
                <span className="standing__clause">{describeShare(evaluation)}，</span>
                <span className="standing__clause">{describeMedianGap(evaluation)}。</span>
              </p>
            </article>
          ) : (
            <article className="standing standing--unrated" aria-label={`${meta.label}测量值`}>
              <p className="standing__when">
                最近一次测量在 {formatDateCN(latest.record.date)}，当时{formatAge(baby.birthDate, latest.record.date)}
              </p>
              <div className="standing__main">
                <p className="standing__value">
                  <span className="standing__number">{formatValue(latest.value)}</span>
                  <span className="standing__unit">{meta.unit}</span>
                </p>
              </div>
              <p className="standing__verdict standing__verdict--unrated">这次测量超出参考标准的月龄范围</p>
              <p className="standing__delta standing__delta--block">
                {evaluation.status === 'out-of-range'
                  ? metric === 'head'
                    ? `头围标准只公布到 3 岁（${evaluation.coverage.max} 月龄），${headWord}现在已经 ${formatAge(baby.birthDate, latest.record.date)}，这次只把数值记下来，不做百分位换算；曲线上的圆点会单独画在标准带右侧。`
                    : `${meta.label}标准表列到 6 岁 9 个月（${evaluation.coverage.max} 月龄），这次超出表格范围，只展示实测值，不延伸标准线，也不做百分位换算。`
                  : '测量日期早于出生日期，请检查这条记录的日期。'}
              </p>
            </article>
          )
        ) : (
          <div className="empty-hero">
            <EmptyGlyph />
            <p className="empty-hero__title">
              {records.length === 0 ? (
                <>
                  {baby.name}的{meta.label}，
                  <br />
                  还没有记录。
                </>
              ) : (
                <>还没有{meta.label}记录。</>
              )}
            </p>
            <p className="empty-hero__body">
              {records.length === 0
                ? `量好以后点下面的「＋ 记一笔」，这里会标出${headWord}在同龄${noun}中的位置，曲线也会从这里长出来。`
                : `下次量${meta.label}时一起记一笔，就能看到${headWord}在同龄${noun}中的位置啦。`}
            </p>
          </div>
        )}

        <GrowthChart key={`${metric}-${baby.gender}-${freshKey}`} metric={metric} baby={baby} records={records} />

        <p className="home-disclaimer">
          这里的百分位只描述测量值在同龄{noun}中的相对位置，不是健康或发育诊断。如有担心，请携生长曲线咨询儿保医生。
        </p>
      </div>
    </div>
  );
}
