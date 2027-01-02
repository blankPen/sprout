import { METRIC_META } from '../lib/standards';
import type { Metric } from '../lib/standards';
import { formatAge, formatMonthDayCN, parseISODate, weekdayCN } from '../lib/age';
import { formatDelta, formatValue } from '../lib/format';
import type { GrowthRecord, GrowthState } from '../lib/storage';
import { EmptyGlyph } from './BrandMark';
import { ChevronRightIcon, MeasureIcon, PlusIcon } from './Icons';

interface Props {
  state: GrowthState;
  metrics: Metric[];
  onEdit: (id: string) => void;
  onCreate: () => void;
}

interface YearGroup {
  year: string;
  items: GrowthRecord[];
}

/** Reverse-chronological ledger, grouped by year. The whole row opens the editor. */
export function HistoryView({ state, metrics, onEdit, onCreate }: Props) {
  const { baby } = state;
  const records = state.records.filter((r) => metrics.some((k) => r[k] !== undefined));
  const groups: YearGroup[] = [];
  for (const record of records) {
    const year = record.date.slice(0, 4);
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.items.push(record);
    else groups.push({ year, items: [record] });
  }
  const latest = records[0];

  // For every record, the most recent earlier value of each metric (skipping
  // records where that metric was not measured), so each row can say how far
  // the child moved since the previous stage.
  const previousByRecord = new Map<string, Record<Metric, number | null>>();
  const lastValue: Record<Metric, number | null> = { height: null, weight: null, head: null, foot: null };
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    previousByRecord.set(record.id, { ...lastValue });
    for (const k of metrics) {
      const v = record[k];
      if (typeof v === 'number' && Number.isFinite(v)) lastValue[k] = v;
    }
  }

  return (
    <section className="history" aria-labelledby="history-title">
      <header className="history-head">
        <h1 id="history-title" className="history-title">
          每一笔，都算数。
        </h1>
        <p className="history-summary">
          {records.length > 0 ? (
            <>
              {records.length < state.records.length ? '当前显示 ' : '已经记下 '}<strong>{records.length}</strong> 次测量，最近一次在 {formatMonthDayCN(latest.date)}。
            </>
          ) : (
            state.records.length ? '已隐藏的测量仍保留在档案中。' : '从第一笔开始，慢慢记。'
          )}
        </p>
      </header>

      {records.length === 0 ? (
        <div className="history-empty">
          <EmptyGlyph />
          <p className="history-empty__title">{state.records.length ? '当前项目还没有记录' : '还没有记录'}</p>
          <p className="history-empty__body">{state.records.length ? '在「记一笔」里点「选择项目」，重新勾选就能查看之前的数据。' : '量好后点一下「记一笔」，这里就会多一条小小的成长足迹。'}</p>
          <button type="button" className="btn btn--primary history-empty__btn" onClick={onCreate}>
            <PlusIcon size={19} />
            {state.records.length ? '记一笔' : '记下第一笔'}
          </button>
        </div>
      ) : (
        <div className="ledger">
          {groups.map((group) => (
            <section key={group.year} className="year-group" aria-labelledby={`year-${group.year}`}>
              <h2 id={`year-${group.year}`} className="year-heading">
                <span>{group.year}</span>
                <i aria-hidden="true" />
                <small>{group.items.length} 次</small>
              </h2>
              <ol className="entries">
                {group.items.map((record) => {
                  const p = parseISODate(record.date);
                  const day = p ? String(p.day).padStart(2, '0') : '';
                  const month = p ? `${p.month}月` : '';
                  const age = formatAge(baby.birthDate, record.date);
                  const previous = previousByRecord.get(record.id);
                  const spoken: string[] = [];
                  for (const k of metrics) {
                    const v = record[k];
                    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
                    const meta = METRIC_META[k];
                    const prev = previous?.[k] ?? null;
                    let change = '，首次记录';
                    if (prev !== null) {
                      const diff = Math.round((v - prev) * 100) / 100;
                      change =
                        diff > 0
                          ? `，比上次增加 ${formatValue(diff)} ${meta.unit}`
                          : diff < 0
                            ? `，比上次减少 ${formatValue(Math.abs(diff))} ${meta.unit}`
                            : '，与上次持平';
                    }
                    spoken.push(`${meta.label} ${formatValue(v)} ${meta.unit}${change}`);
                  }
                  return (
                    <li key={record.id}>
                      <button
                        type="button"
                        className="entry"
                        onClick={() => onEdit(record.id)}
                        aria-label={`编辑 ${record.date} 的记录：${spoken.join('，')}`}
                      >
                        <span className="entry__top">
                          <span className="entry__date" aria-hidden="true">
                            <span className="entry__day">{day}</span>
                            <span className="entry__date-meta">
                              <span>{month}</span>
                              <small>{weekdayCN(record.date)}</small>
                            </span>
                          </span>
                          <span className="entry__age">{age}时</span>
                          <ChevronRightIcon size={18} className="entry__chevron" />
                        </span>
                        <span className="entry__metrics" data-count={metrics.length}>
                          {metrics.map((k) => {
                            const v = record[k];
                            const meta = METRIC_META[k];
                            const has = typeof v === 'number' && Number.isFinite(v);
                            const prev = previous?.[k] ?? null;
                            let deltaClass = '';
                            let deltaText = '';
                            if (has) {
                              if (prev === null) {
                                deltaClass = 'is-first';
                                deltaText = '首次记录';
                              } else {
                                const diff = Math.round((v - prev) * 100) / 100;
                                deltaClass = diff > 0 ? 'is-up' : diff < 0 ? 'is-down' : 'is-flat';
                                deltaText = `较上次 ${formatDelta(v, prev)}`;
                              }
                            }
                            return (
                              <span key={k} className={`entry__metric${has ? '' : ' is-missing'}`}>
                                <span className="entry__metric-label">
                                  <MeasureIcon metric={k} />
                                  {meta.label}
                                </span>
                                <span className={has && formatValue(v).length > 5 ? 'entry__metric-value is-long' : 'entry__metric-value'}>
                                  {has ? (
                                    <>
                                      {formatValue(v)}
                                      <small>{meta.unit}</small>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </span>
                                {has && <span className={`entry__delta ${deltaClass}`}>{deltaText}</span>}
                              </span>
                            );
                          })}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          <p className="ledger-foot">记录先存在这台设备上；在右上角设置里可以开启家庭同步或备份 JSON。</p>
        </div>
      )}
    </section>
  );
}
