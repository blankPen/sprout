import { MeasureIcon } from './Icons';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { METRICS, METRIC_META } from '../lib/standards';
import type { Metric } from '../lib/standards';
import { formatDateCN, formatDateTimeCN, weekdayCN } from '../lib/age';
import { findRecordByDate } from '../lib/storage';
import type { GrowthRecord, GrowthState, RecordDraft } from '../lib/storage';
import type { HistoryEntry } from '../lib/sync';
import { formatValue } from '../lib/format';
import { Sheet } from './Sheet';
import { MetricPicker } from './MetricPicker';
import type { MetricPickerProps } from './MetricPicker';

export interface SaveResult {
  ok: boolean;
  message?: string;
}

interface Props extends MetricPickerProps {
  state: GrowthState;
  today: string;
  /** Explicit record being edited from the history list. */
  recordId?: string;
  /** Date to preselect when creating (defaults to today). */
  initialDate?: string;
  onClose: () => void;
  onSave: (draft: RecordDraft) => SaveResult;
  onDelete: (id: string) => void;
  /** Family sync only: previous server-archived versions of this record. */
  history?: {
    load: () => Promise<HistoryEntry[]>;
    deviceLabel: (deviceId: string) => string;
    onRestore: (entry: HistoryEntry) => SaveResult;
  };
}

type FieldKey = Metric;

function sanitizeDecimal(raw: string, maxDecimals: number): string {
  let s = raw.replace(/[,，]/g, '.').replace(/[^\d.]/g, '');
  const firstDot = s.indexOf('.');
  if (firstDot !== -1) {
    s = s.slice(0, firstDot + 1) + s.slice(firstDot + 1).replace(/\./g, '');
  }
  let [intPart, decPart] = s.split('.');
  intPart = (intPart ?? '').replace(/^0+(?=\d)/, '').slice(0, 4);
  if (s.includes('.')) return `${intPart || '0'}.${(decPart ?? '').slice(0, maxDecimals)}`;
  return intPart;
}

function toInput(v: number | undefined): string {
  return v === undefined ? '' : String(v);
}

function parseValue(s: string): number | undefined {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function historyValues(entry: HistoryEntry): Partial<GrowthRecord> {
  const p = entry.plaintext as { record?: Partial<GrowthRecord> } | null;
  return p?.record ?? {};
}

function historySummary(record: Partial<GrowthRecord>, metrics: Metric[]): string {
  return metrics.flatMap((key) => {
    const value = record[key];
    const meta = METRIC_META[key];
    return typeof value === 'number' ? [`${meta.label} ${formatValue(value)} ${meta.unit}`] : [];
  }).join(' · ');
}

function inputsFor(record?: GrowthRecord): Record<FieldKey, string> {
  return {
    height: toInput(record?.height),
    weight: toInput(record?.weight),
    head: toInput(record?.head),
    foot: toInput(record?.foot),
  };
}

export function RecordSheet({ state, metrics, onMetricsChange, today, recordId, initialDate, onClose, onSave, onDelete, history }: Props) {
  const explicit = recordId ? state.records.find((r) => r.id === recordId) : undefined;
  const initialExisting = explicit ?? (initialDate ? findRecordByDate(state, initialDate) : undefined);
  const initialSource: GrowthRecord | undefined = explicit ?? initialExisting;

  const [date, setDate] = useState(initialSource?.date ?? initialDate ?? today);
  const [autoId, setAutoId] = useState<string | null>(explicit ? null : (initialExisting?.id ?? null));
  const [values, setValues] = useState(() => inputsFor(initialSource));
  const [choosing, setChoosing] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  async function toggleHistory() {
    if (!history) return;
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryError(null);
    if (historyEntries !== null) return;
    setHistoryLoading(true);
    try {
      setHistoryEntries(await history.load());
    } catch {
      setHistoryError('历史版本暂时读不到，请联网后再试。');
    } finally {
      setHistoryLoading(false);
    }
  }

  const existingId = explicit?.id ?? autoId;
  const clash = explicit ? findRecordByDate(state, date, explicit.id) : undefined;
  const heading = explicit ? '编辑记录' : autoId ? (date === today ? '更新今天的记录' : '更新这天的记录') : '记一笔';
  const subtitle = explicit
    ? '改好之后保存，曲线会跟着更新。'
    : autoId
      ? '保存后会更新当天的记录。'
      : '今天量了哪些？只填量了的就好。';

  function handleDate(next: string) {
    setFormError(null);
    setAttempted(false);
    setDate(next);
    if (explicit) return; // moving an existing entry: keep typed values, conflict shown below
    const found = next ? findRecordByDate(state, next) : undefined;
    if (found) {
      setValues(inputsFor(found));
      setAutoId(found.id);
    } else if (autoId) {
      setValues(inputsFor());
      setAutoId(null);
    }
  }

  const parsed: Record<FieldKey, number | undefined> = {
    height: parseValue(values.height),
    weight: parseValue(values.weight),
    head: parseValue(values.head),
    foot: parseValue(values.foot),
  };
  const enteredKeys = metrics.filter((k) => values[k].trim() !== '');
  const invalidKeys = enteredKeys.filter((k) => !(typeof parsed[k] === 'number' && parsed[k]! > 0));
  const warningKeys = enteredKeys.filter((k) => {
    const v = parsed[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return false;
    const [min, max] = METRIC_META[k].plausible;
    return v < min || v > max;
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setFormError(null);
    if (clash) {
      setFormError('这一天已经有另一条记录，请换一个日期，或者先删掉原来那条。');
      return;
    }
    if (enteredKeys.length === 0) {
      setFormError('至少填一项测量结果，再点保存。');
      return;
    }
    if (invalidKeys.length > 0) {
      setFormError(`${METRIC_META[invalidKeys[0]].label}需要是大于 0 的数字，请检查一下。`);
      return;
    }
    const draft: RecordDraft = { date };
    if (explicit) draft.id = explicit.id;
    else if (autoId) draft.id = autoId;
    for (const k of enteredKeys) {
      const v = parsed[k];
      if (typeof v === 'number' && Number.isFinite(v)) draft[k] = v;
    }
    const result = onSave(draft);
    if (!result.ok) setFormError(result.message ?? '没有保存成功，请再试一次。');
  }

  const dateIsToday = date === today;
  const datePretty = date ? formatDateCN(date) : '';
  const deleteTarget = existingId ? state.records.find((r) => r.id === existingId) : undefined;

  // The latest earlier measurement of each metric, shown under the input as a
  // sanity check ("last time 104.8 cm") while typing a new value.
  const previousByMetric: Partial<Record<FieldKey, GrowthRecord>> = {};
  for (const r of state.records) {
    if (r.id === existingId || r.date >= date) continue;
    for (const k of metrics) {
      const v = r[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      const best = previousByMetric[k];
      if (!best || r.date > best.date) previousByMetric[k] = r;
    }
  }

  return (
    <Sheet labelledBy="record-sheet-title" closeLabel="关掉记录面板" onClose={onClose} className="sheet--record">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="record-sheet-title" className="sheet__title">
            {heading}
          </h2>
        </header>
        <div className="record-options">
          <p className="sheet__lede">{subtitle}</p>
          <button
            type="button"
            className="record-options__toggle"
            aria-expanded={choosing}
            aria-controls="record-picker"
            onClick={() => setChoosing(!choosing)}
          >
            {choosing ? '收起项目' : '选择项目'}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M2 5l5 5 5-5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
            </svg>
          </button>
        </div>
        <div hidden={!choosing} id="record-picker">
          <MetricPicker metrics={metrics} onMetricsChange={(next) => {
            setFormError(null);
            setAttempted(false);
            return onMetricsChange(next);
          }} />
        </div>

        {explicit && history && (
          <div className="record-history-wrap">
            <button type="button" className="record-history-toggle" aria-expanded={historyOpen} onClick={() => void toggleHistory()}>
              {historyOpen ? '收起历史版本' : '查看历史版本'}
            </button>
            {historyOpen && (
              <div className="record-history" role="region" aria-label="历史版本">
                {historyLoading && <p className="record-history__empty">正在读取历史版本…</p>}
                {historyError && (
                  <p className="form-note form-note--error" role="alert">
                    {historyError}
                  </p>
                )}
                {!historyLoading && historyEntries && historyEntries.length === 0 && (
                  <p className="record-history__empty">还没有历史版本。这条记录每次被修改，或者在另一台设备上与家人改重时，旧版本都会保留在这里。</p>
                )}
                {historyEntries && historyEntries.length > 0 && (
                  <ul className="record-history__list">
                    {historyEntries.map((h, i) => {
                      const r = historyValues(h);
                      const reasonText = h.deleted ? '被删除的版本' : h.reason === 'stale' ? '同步冲突：较旧的版本' : '被较新的修改覆盖';
                      const summary = historySummary(r, metrics);
                      const canRestore = !h.deleted && !!summary;
                      return (
                        <li key={`${h.rev}-${h.archivedAt}-${i}`} className="record-history__item">
                          <div className="record-history__main">
                            <span className="record-history__when">{formatDateTimeCN(new Date(h.clientUpdatedAt).toISOString())}</span>
                            <span className="record-history__values">
                              {summary || (h.deleted || !h.plaintext ? '没有可读的数值' : '当前项目没有数值')}
                              {r.date ? `（${formatDateCN(r.date)}）` : ''}
                            </span>
                            <span className="record-history__meta">
                              {reasonText} · {history.deviceLabel(h.deviceId)}
                            </span>
                          </div>
                          {canRestore ? (
                            <button
                              type="button"
                              className="record-history__restore"
                              onClick={() => {
                                setHistoryError(null);
                                const result = history.onRestore(h);
                                if (!result.ok) setHistoryError(result.message ?? '恢复没有成功，请再试一次。');
                              }}
                            >
                              恢复
                            </button>
                          ) : (
                            <span className="record-history__restore is-disabled" aria-hidden="true">
                              —
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="record-history__note">恢复只更新已选择的项目，隐藏的数值会保留。修改会同步给家人。</p>
              </div>
            )}
          </div>
        )}

        <form id="record-form" className="record-form" onSubmit={submit} noValidate>
          <div className="date-field">
            <label htmlFor="record-date" className="date-field__label">
              测量的日子
            </label>
            <div className="date-field__control">
              <span className="date-field__pretty" aria-hidden="true">
                {dateIsToday ? '今天' : datePretty}
                {!dateIsToday && date ? <em>{weekdayCN(date)}</em> : null}
              </span>
              <span className="date-field__edit" aria-hidden="true">
                更改
              </span>
              <input
                id="record-date"
                type="date"
                value={date}
                min={state.baby.birthDate}
                max={today}
                onChange={(e) => handleDate(e.target.value)}
                aria-label="测量日期"
                aria-describedby={clash ? 'date-clash' : undefined}
              />
            </div>
          </div>

          {clash && (
            <p id="date-clash" className="form-note form-note--error" role="alert">
              {datePretty}已经有一条记录了。同一天只留一条，请换一个日期，或先删掉原来那条。
            </p>
          )}

          <div className="measure-fields">
            {metrics.map((k, index) => {
              const meta = METRIC_META[k];
              const invalid = attempted && invalidKeys.includes(k);
              const warned = warningKeys.includes(k);
              const noteId = `${k}-note`;
              const describedBy = invalid ? `${noteId} invalid` : warned ? noteId : undefined;
              return (
                <div key={k} className={`measure-row${warned ? ' has-warning' : ''}${invalid ? ' has-error' : ''}`}>
                  <label htmlFor={`measure-${k}`} className="measure-row__label">
                    <MeasureIcon metric={k} />
                    {meta.label}
                    {metrics.length > 1 && (k === 'head' || k === 'foot') && <span className="measure-row__optional">选填</span>}
                    <span className="sr-only">（{meta.unit === 'cm' ? '厘米' : '千克'}）</span>
                  </label>
                  <div className="measure-row__input">
                    <input
                      id={`measure-${k}`}
                      name={k}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      enterKeyHint={index === metrics.length - 1 ? 'done' : 'next'}
                      placeholder="未填"
                      value={values[k]}
                      aria-invalid={invalid || undefined}
                      aria-describedby={describedBy}
                      autoFocus={index === 0 && !explicit}
                      data-sheet-autofocus={index === 0 && !explicit ? '' : undefined}
                      onChange={(e) => {
                        setFormError(null);
                        setValues((prev) => ({ ...prev, [k]: sanitizeDecimal(e.target.value, meta.decimals) }));
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' || index === metrics.length - 1) return;
                        // Enter moves down the form instead of saving too early;
                        // on the last field Enter falls through and submits.
                        e.preventDefault();
                        const next = metrics[index + 1];
                        document.getElementById(`measure-${next}`)?.focus();
                      }}
                    />
                    <span className="measure-row__unit" aria-hidden="true">
                      {meta.unit}
                    </span>
                  </div>
                  {previousByMetric[k] && (
                    <span className="measure-row__last">
                      上次 {formatValue(previousByMetric[k]![k] as number)} {meta.unit} · {formatDateCN(previousByMetric[k]!.date)}
                    </span>
                  )}
                  {(warned || invalid) && (
                    <p id={noteId} className={`measure-row__note${invalid ? ' is-error' : ''}`} aria-live="polite">
                      {invalid
                        ? `${meta.label}需要是大于 0 的数字。`
                        : `这个数值超出了常见的${meta.label}范围，请再核对一下；仍然可以保存。`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <span id="invalid" className="sr-only">
            有数值需要检查
          </span>

          {formError && (
            <p className="form-note form-note--error form-note--center" role="alert">
              {formError}
            </p>
          )}
        </form>
      </div>

      <footer className="sheet__foot">
        {confirmingDelete && deleteTarget ? (
          <div className="delete-confirm" role="alertdialog" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-desc">
            <p id="delete-confirm-title" className="delete-confirm__title">
              要删除 {formatDateCN(deleteTarget.date)} 这条记录吗？
            </p>
            <p id="delete-confirm-desc" className="delete-confirm__desc">
              {METRICS.some((key) => !metrics.includes(key) && deleteTarget[key] !== undefined)
                ? '这一天隐藏的测量项目也会一起删除。'
                : '删掉就找不回来了。'}
            </p>
            <div className="delete-confirm__actions">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmingDelete(false)} autoFocus>
                先留着
              </button>
              <button type="button" className="btn btn--danger" onClick={() => onDelete(deleteTarget.id)}>
                确认删除
              </button>
            </div>
          </div>
        ) : (
          <>
            <button type="submit" form="record-form" className="btn btn--primary btn--block">
              保存记录
            </button>
            {deleteTarget && (
              <button type="button" className="btn-text-danger" onClick={() => setConfirmingDelete(true)}>
                删除这条记录
              </button>
            )}
          </>
        )}
      </footer>
    </Sheet>
  );
}
