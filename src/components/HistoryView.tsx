import { METRICS, METRIC_META } from '../lib/standards';
import { formatAge, formatMonthDayCN, parseISODate, weekdayCN } from '../lib/age';
import { formatValue } from '../lib/format';
import type { GrowthRecord, GrowthState } from '../lib/storage';
import { EmptyGlyph } from './BrandMark';
import { ChevronRightIcon, PlusIcon } from './Icons';

interface Props {
  state: GrowthState;
  onEdit: (id: string) => void;
  onCreate: () => void;
}

interface YearGroup {
  year: string;
  items: GrowthRecord[];
}

/** Reverse-chronological ledger, grouped by year. The whole row opens the editor. */
export function HistoryView({ state, onEdit, onCreate }: Props) {
  const { baby, records } = state;
  const groups: YearGroup[] = [];
  for (const record of records) {
    const year = record.date.slice(0, 4);
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.items.push(record);
    else groups.push({ year, items: [record] });
  }
  const latest = records[0];

  return (
    <section className="history" aria-labelledby="history-title">
      <header className="history-head">
        <h1 id="history-title" className="history-title">
          每一笔，都算数。
        </h1>
        <p className="history-summary">
          {records.length > 0 ? (
            <>
              已经记下 <strong>{records.length}</strong> 次测量，最近一次在 {formatMonthDayCN(latest.date)}。
            </>
          ) : (
            '从第一笔开始，慢慢记。'
          )}
        </p>
      </header>

      {records.length === 0 ? (
        <div className="history-empty">
          <EmptyGlyph />
          <p className="history-empty__title">还没有记录</p>
          <p className="history-empty__body">量好身高、体重后点一下「记一笔」，这里就会多一条小小的成长足迹。</p>
          <button type="button" className="btn btn--primary history-empty__btn" onClick={onCreate}>
            <PlusIcon size={19} />
            记下第一笔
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
                  const spoken: string[] = [];
                  for (const k of METRICS) {
                    const v = record[k];
                    if (typeof v === 'number') spoken.push(`${METRIC_META[k].label} ${formatValue(v)} ${METRIC_META[k].unit}`);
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
                        <span className="entry__metrics">
                          {METRICS.map((k) => {
                            const v = record[k];
                            const meta = METRIC_META[k];
                            return (
                              <span key={k} className={`entry__metric${typeof v === 'number' ? '' : ' is-missing'}`}>
                                <span className="entry__metric-label">{meta.label}</span>
                                <span className="entry__metric-value">
                                  {typeof v === 'number' ? (
                                    <>
                                      {formatValue(v)}
                                      <small>{meta.unit}</small>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </span>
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
          <p className="ledger-foot">记录先存在这台设备上；在右上角设置里可以开启云备份或导出 CSV。</p>
        </div>
      )}
    </section>
  );
}
