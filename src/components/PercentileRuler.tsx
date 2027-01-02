import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { LEVEL_META } from '../lib/standards';
import type { Level, StandardMetric } from '../lib/standards';

interface Props {
  percentile: number;
  percentileText: string;
  level: Level;
  metric: StandardMetric;
  sexNoun: string;
}

/** Major labels every 10 percentage points; minor ticks at the fives in between. */
const MAJOR_TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const MINOR_TICKS = [5, 15, 25, 35, 45, 55, 65, 75, 85, 95];

/**
 * A fine percentile ruler, 0–100 with a tick every five points and a readout of
 * the child's exact estimated position. Background zones still follow the five
 * official WS/T 423-2022 levels, so the colour stays quiet and informational.
 */
export function PercentileRuler({ percentile, percentileText, level, metric, sexNoun }: Props) {
  const target = Math.min(100, Math.max(0, percentile));
  const [pos, setPos] = useState(50);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setPos(target));
    return () => window.cancelAnimationFrame(id);
  }, [target]);

  const names: Record<StandardMetric, string> = { height: '身高', weight: '体重', head: '头围' };
  const label = `${names[metric]}在同龄${sexNoun}中的位置示意（0–100% 刻度）：约第 ${percentileText} 百分位（${percentileText}%），${LEVEL_META[level].label}（${LEVEL_META[level].range}）`;

  return (
    <div className="ruler" role="img" aria-label={label} style={{ '--pos': `${pos}%` } as CSSProperties}>
      <span className="ruler__value stamp" aria-hidden="true">
        约第 <span className="stamp__number">{percentileText}</span> 百分位
      </span>
      <div className="ruler__track" aria-hidden="true">
        <span className="ruler__band ruler__band--low" />
        <span className="ruler__band ruler__band--lower" />
        <span className="ruler__band ruler__band--middle" />
        <span className="ruler__band ruler__band--upper" />
        <span className="ruler__band ruler__band--high" />
        <span className="ruler__marker">
          <i />
        </span>
      </div>
      <div className="ruler__ticks" aria-hidden="true">
        {MINOR_TICKS.map((m) => (
          <span key={`n${m}`} className="ruler__minor" style={{ '--at': `${m}%` } as CSSProperties} />
        ))}
        {MAJOR_TICKS.map((m) => (
          <span key={m} className="ruler__tick" style={{ '--at': `${m}%` } as CSSProperties}>
            {m}
          </span>
        ))}
      </div>
    </div>
  );
}
