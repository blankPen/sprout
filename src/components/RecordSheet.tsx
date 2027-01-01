import { useState } from 'react';
import type { FormEvent } from 'react';
import { METRICS, METRIC_META } from '../lib/standards';
import type { Metric } from '../lib/standards';
import { formatDateCN, weekdayCN } from '../lib/age';
import { findRecordByDate } from '../lib/storage';
import type { GrowthRecord, GrowthState, RecordDraft } from '../lib/storage';
import { Sheet } from './Sheet';

export interface SaveResult {
  ok: boolean;
  message?: string;
}

interface Props {
  state: GrowthState;
  today: string;
  /** Explicit record being edited from the history list. */
  recordId?: string;
  /** Date to preselect when creating (defaults to today). */
  initialDate?: string;
  onClose: () => void;
  onSave: (draft: RecordDraft) => SaveResult;
  onDelete: (id: string) => void;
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

export function RecordSheet({ state, today, recordId, initialDate, onClose, onSave, onDelete }: Props) {
  const explicit = recordId ? state.records.find((r) => r.id === recordId) : undefined;
  const initialExisting = explicit ?? (initialDate ? findRecordByDate(state, initialDate) : undefined);
  const initialSource: GrowthRecord | undefined = explicit ?? initialExisting;

  const [date, setDate] = useState(initialSource?.date ?? initialDate ?? today);
  const [autoId, setAutoId] = useState<string | null>(explicit ? null : (initialExisting?.id ?? null));
  const [values, setValues] = useState<Record<FieldKey, string>>({
    height: toInput(initialSource?.height),
    weight: toInput(initialSource?.weight),
    head: toInput(initialSource?.head),
  });
  const [attempted, setAttempted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const existingId = explicit?.id ?? autoId;
  const clash = explicit ? findRecordByDate(state, date, explicit.id) : undefined;
  const heading = explicit ? '编辑记录' : autoId ? (date === today ? '更新今天的记录' : '更新这天的记录') : '记一笔';
  const subtitle = explicit
    ? '改好之后保存，曲线会跟着更新。'
    : autoId
      ? '这一天已经记过啦，保存会更新原来那一条。'
      : '今天量了哪些？只填量了的就好。';

  function fillFrom(record: GrowthRecord | undefined) {
    setValues({
      height: toInput(record?.height),
      weight: toInput(record?.weight),
      head: toInput(record?.head),
    });
  }

  function handleDate(next: string) {
    setFormError(null);
    setAttempted(false);
    setDate(next);
    if (explicit) return; // moving an existing entry: keep typed values, conflict shown below
    const found = next ? findRecordByDate(state, next) : undefined;
    if (found) {
      fillFrom(found);
      setAutoId(found.id);
    } else if (autoId) {
      fillFrom(undefined);
      setAutoId(null);
    }
  }

  const parsed: Record<FieldKey, number | undefined> = {
    height: parseValue(values.height),
    weight: parseValue(values.weight),
    head: parseValue(values.head),
  };
  const enteredKeys = METRICS.filter((k) => values[k].trim() !== '');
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

  return (
    <Sheet labelledBy="record-sheet-title" closeLabel="关掉记录面板" onClose={onClose} className="sheet--record">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="record-sheet-title" className="sheet__title">
            {heading}
          </h2>
          <p className="sheet__lede">{subtitle}</p>
        </header>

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
            {METRICS.map((k, index) => {
              const meta = METRIC_META[k];
              const invalid = attempted && invalidKeys.includes(k);
              const warned = warningKeys.includes(k);
              const noteId = `${k}-note`;
              const describedBy = invalid ? `${noteId} invalid` : warned ? noteId : undefined;
              return (
                <div key={k} className={`measure-row${warned ? ' has-warning' : ''}${invalid ? ' has-error' : ''}`}>
                  <label htmlFor={`measure-${k}`} className="measure-row__label">
                    {meta.label}
                    {k === 'head' && <span className="measure-row__optional">选填</span>}
                    <span className="sr-only">（{meta.unit === 'cm' ? '厘米' : '千克'}）</span>
                  </label>
                  <div className="measure-row__input">
                    <input
                      id={`measure-${k}`}
                      name={k}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      enterKeyHint={index === METRICS.length - 1 ? 'done' : 'next'}
                      placeholder="—"
                      value={values[k]}
                      aria-invalid={invalid || undefined}
                      aria-describedby={describedBy}
                      autoFocus={k === 'height' && !explicit}
                      data-sheet-autofocus={k === 'height' && !explicit ? '' : undefined}
                      onChange={(e) => {
                        setFormError(null);
                        setValues((prev) => ({ ...prev, [k]: sanitizeDecimal(e.target.value, meta.decimals) }));
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' || k === 'head') return;
                        // Enter moves down the form instead of saving too early;
                        // on the last field Enter falls through and submits.
                        e.preventDefault();
                        const next = METRICS[index + 1];
                        document.getElementById(`measure-${next}`)?.focus();
                      }}
                    />
                    <span className="measure-row__unit" aria-hidden="true">
                      {meta.unit}
                    </span>
                  </div>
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
              删掉就找不回来了。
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
