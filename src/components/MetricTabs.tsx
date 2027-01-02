import { MeasureIcon } from './Icons';
import { useRef } from 'react';
import type { CSSProperties } from 'react';
import { METRIC_META } from '../lib/standards';
import type { Metric } from '../lib/standards';
import type { GrowthRecord } from '../lib/storage';
import { formatValue, latestWithMetric } from '../lib/format';
import { formatMonthDayCN } from '../lib/age';

interface Props {
  records: GrowthRecord[];
  metrics: Metric[];
  value: Metric;
  onChange: (m: Metric) => void;
}

/** Visible measurements share one sliding ink underline. */
export function MetricTabs({ records, metrics, value, onChange }: Props) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const next = metrics[(index + dir + metrics.length) % metrics.length];
    onChange(next);
    refs.current[next]?.focus();
  }

  return (
    <div
      className="metric-tabs"
      role="tablist"
      aria-label="选择要查看的指标"
      data-count={metrics.length}
      style={{ '--metric-count': metrics.length, '--active-index': metrics.indexOf(value) } as CSSProperties}
    >
      <span className="metric-tabs__indicator" aria-hidden="true" />
      {metrics.map((m, i) => {
        const meta = METRIC_META[m];
        const latest = latestWithMetric(records, m);
        const active = value === m;
        return (
          <button
            key={m}
            ref={(el) => {
              refs.current[m] = el;
            }}
            id={`tab-${m}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="metric-panel"
            tabIndex={active ? 0 : -1}
            className={`metric-tab${active ? ' is-active' : ''}${latest ? '' : ' is-empty'}`}
            onClick={() => onChange(m)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <span className="metric-tab__name">
              <MeasureIcon metric={m} />
              {meta.label}
              {latest && (
                <span className="metric-tab__when" title={`最近一次测量：${latest.record.date}`}>
                  {formatMonthDayCN(latest.record.date)}
                </span>
              )}
            </span>
            <span className={latest && formatValue(latest.value).length > 5 ? 'metric-tab__value is-long' : 'metric-tab__value'}>
              {latest ? (
                <>
                  {formatValue(latest.value)}
                  <small>{meta.unit}</small>
                </>
              ) : (
                '—'
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
