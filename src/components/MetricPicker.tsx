import { useState } from 'react';
import { METRICS, METRIC_META } from '../lib/standards';
import type { Metric } from '../lib/standards';
import { MeasureIcon } from './Icons';
import type { SaveResult } from './RecordSheet';

export interface MetricPickerProps {
  metrics: Metric[];
  onMetricsChange: (next: Metric[]) => SaveResult;
}

/** A profile preference, independent of any unsaved measurements or name edits. */
export function MetricPicker({ metrics, onMetricsChange }: MetricPickerProps) {
  const [error, setError] = useState('');

  function toggle(key: Metric) {
    const next = METRICS.filter((k) => k === key ? !metrics.includes(k) : metrics.includes(k));
    if (!next.length) return;
    const result = onMetricsChange(next);
    setError(result.ok ? '' : result.message ?? '项目设置未保存。');
  }

  return (
    <div className="metric-picker">
      <div className="metric-picker__options" role="group" aria-label="选择记录项目">
        {METRICS.map((key) => {
          const selected = metrics.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              disabled={selected && metrics.length === 1}
              onClick={() => toggle(key)}
            >
              <MeasureIcon metric={key} />
              {METRIC_META[key].label}
            </button>
          );
        })}
      </div>
      <p className="metric-picker__hint" aria-live="polite">
        {metrics.length === 1 ? '至少保留一项。' : '按宝宝自动保存。'}隐藏项目会保留记录。
      </p>
      {error && <p role="alert" className="form-note form-note--error">{error}</p>}
    </div>
  );
}
