import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { Sex } from '../lib/standards';
import { formatAge, formatDateTimeCN } from '../lib/age';
import { coverage } from '../lib/standards';
import type { GrowthState } from '../lib/storage';
import {
  CsvFormatError,
  MAX_CSV_BYTES,
  applyCsvRows,
  decodeCsvBytes,
  parseGrowthCsv,
} from '../lib/csvImport';
import type { CsvProblem, CsvRow } from '../lib/csvImport';
import { MAX_BACKUP_BYTES, parseBackupFile } from '../lib/backup';
import type { BackupFile } from '../lib/backup';
import type { SaveResult } from './RecordSheet';
import { Sheet } from './Sheet';
import { BabyFields } from './BabyFields';
import { ChevronRightIcon, CloudIcon, DownloadIcon, UploadIcon } from './Icons';
import { APP_NAME, APP_NAME_EN } from '../lib/brand';

export type ImportResult =
  | { ok: true; created: number; updated: number; unchanged: number }
  | { ok: false; message: string };

type ImportView =
  | {
      phase: 'review';
      fileName: string;
      rows: CsvRow[];
      problems: CsvProblem[];
      created: number;
      updated: number;
      unchanged: number;
    }
  | {
      phase: 'done';
      fileName: string;
      problems: CsvProblem[];
      created: number;
      updated: number;
      unchanged: number;
    };

interface Props {
  state: GrowthState;
  today: string;
  profileCount: number;
  syncSummary: string;
  onClose: () => void;
  onSaveBaby: (patch: { name: string; gender: Sex; birthDate: string }) => SaveResult;
  onDeleteProfile: () => SaveResult;
  onOpenSync: () => void;
  onExport: () => void;
  onImport: (rows: CsvRow[]) => ImportResult;
  onExportJson: () => void;
  onRestoreBackup: (file: BackupFile) => SaveResult;
}

function librarySummary(profileCount: number, currentRecords: number): string {
  return profileCount > 1 ? `${profileCount} 个宝宝档案与记录（当前宝宝 ${currentRecords} 条）` : `当前宝宝的 ${currentRecords} 条记录`;
}

function countText(created: number, updated: number, unchanged: number): string {
  const parts: string[] = [];
  if (created > 0) parts.push(`新增 ${created} 条`);
  if (updated > 0) parts.push(`更新 ${updated} 天已有记录`);
  if (unchanged > 0) parts.push(`${unchanged} 条不变`);
  return parts.join('、');
}

export function SettingsSheet({
  state,
  today,
  profileCount,
  syncSummary,
  onClose,
  onSaveBaby,
  onDeleteProfile,
  onOpenSync,
  onExport,
  onImport,
  onExportJson,
  onRestoreBackup,
}: Props) {
  const { baby, records } = state;
  const [name, setName] = useState(baby.name);
  const [gender, setGender] = useState<Sex>(baby.gender);
  const [birthDate, setBirthDate] = useState(baby.birthDate);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importView, setImportView] = useState<ImportView | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [jsonPreview, setJsonPreview] = useState<{ fileName: string; file: BackupFile } | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  async function handleJsonFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setJsonError(null);
    setJsonPreview(null);
    if (file.size === 0) {
      setJsonError('这个文件是空的，没有内容可以恢复。');
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      setJsonError('文件太大了（超过 8 MB），请确认选的是芽记导出的 JSON 备份。');
      return;
    }
    try {
      const parsed = parseBackupFile(await file.text());
      if (!parsed) {
        setJsonError('这个文件不是芽记的 JSON 备份，或者内容已经损坏。');
        return;
      }
      setJsonPreview({ fileName: file.name, file: parsed });
    } catch {
      setJsonError('这个文件没能读出来，请确认它是 JSON 备份文件后再试。');
    }
  }

  function confirmJsonRestore() {
    if (!jsonPreview) return;
    const result = onRestoreBackup(jsonPreview.file);
    if (!result.ok) {
      setJsonError(result.message ?? '恢复没有成功，请再试一次。');
      return;
    }
    setJsonError(null);
    setJsonPreview(null);
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset so picking the same file again still fires a change event.
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportView(null);
    if (file.size === 0) {
      setImportError('这个文件是空的，没有内容可以导入。');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setImportError('文件太大了（超过 2 MB），请确认选的是芽记导出的 CSV 备份。');
      return;
    }
    try {
      const text = decodeCsvBytes(await file.arrayBuffer());
      const parsed = parseGrowthCsv(text, { birthDate: baby.birthDate, today });
      // Dry-run the merge purely to show what would change before asking.
      const preview = applyCsvRows(state, parsed.rows);
      setImportView({
        phase: 'review',
        fileName: file.name,
        rows: parsed.rows,
        problems: parsed.problems,
        created: preview.created,
        updated: preview.updated,
        unchanged: preview.unchanged,
      });
    } catch (err) {
      setImportError(err instanceof CsvFormatError ? err.message : '这个文件没能读出来，请确认它是 CSV 文本文件后再试。');
    }
  }

  function confirmImport() {
    if (!importView || importView.phase !== 'review') return;
    const result = onImport(importView.rows);
    if (!result.ok) {
      setImportError(result.message);
      return;
    }
    setImportError(null);
    setImportView({
      phase: 'done',
      fileName: importView.fileName,
      problems: importView.problems,
      created: result.created,
      updated: result.updated,
      unchanged: result.unchanged,
    });
  }

  function renderProblems(problems: CsvProblem[]) {
    if (problems.length === 0) return null;
    const shown = problems.slice(0, 6);
    return (
      <ul className="import-problems" aria-label="没有导入的行">
        {shown.map((p, i) => (
          <li key={`${p.line}-${i}`}>第 {p.line} 行：{p.message}</li>
        ))}
        {problems.length > shown.length && <li>…还有 {problems.length - shown.length} 行没有导入</li>}
      </ul>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('先告诉小册子，宝宝的小名叫什么吧。');
      return;
    }
    const result = onSaveBaby({ name, gender, birthDate });
    if (!result.ok) setError(result.message ?? '没有保存成功，请再试一次。');
  }

  const childWord = gender === 'girls' ? '女童' : '男童';
  const headMax = coverage('head').max;
  const growthMax = coverage('height').max;

  return (
    <Sheet labelledBy="settings-title" closeLabel="关掉档案与设置" onClose={onClose} className="sheet--settings">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="settings-title" className="sheet__title">
            宝宝档案
          </h2>
          <p className="sheet__lede">
            {baby.name}现在的档案：{baby.gender === 'girls' ? '女宝宝' : '男宝宝'}，{formatAge(baby.birthDate, today)}。换成男宝宝或改出生日期，标准会跟着切换重算。
          </p>
        </header>

        <form id="profile-form" className="profile-form" onSubmit={submit} noValidate>
          <BabyFields
            idPrefix="baby"
            name={name}
            gender={gender}
            birthDate={birthDate}
            today={today}
            onName={(v) => {
              setError(null);
              setName(v);
            }}
            onGender={(v) => {
              setError(null);
              setGender(v);
            }}
            onBirthDate={(v) => {
              setError(null);
              setBirthDate(v);
            }}
          />

          {error && (
            <p className="form-note form-note--error" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="profile-danger">
          {profileCount > 1 ? (
            confirmingDelete ? (
              <div className="delete-confirm profile-danger__confirm">
                <p className="delete-confirm__title">
                  删除 {baby.name} 的档案和 {records.length} 条记录？
                </p>
                <p id="profile-delete-desc" className="delete-confirm__desc">
                  删掉就找不回来了；{syncSummary.startsWith('本机') ? '当前档案没有开启家庭同步。' : '如果在家庭里，家人的设备也会同步这次删除，云端旧版本仍保留在历史里。'}
                </p>
                <div className="delete-confirm__actions">
                  <button type="button" className="btn btn--ghost" onClick={() => setConfirmingDelete(false)} autoFocus>
                    先留着
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={() => {
                      const result = onDeleteProfile();
                      if (!result.ok) {
                        setConfirmingDelete(false);
                        setError(result.message ?? '没有删除成功，请再试一次。');
                      }
                    }}
                  >
                    确认删除
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="profile-danger__link"
                onClick={() => {
                  setError(null);
                  setConfirmingDelete(true);
                }}
              >
                删除 {baby.name} 的档案…
              </button>
            )
          ) : (
            <p className="profile-hint">现在只有 {baby.name} 一个档案；点顶部的名字可以新建更多宝宝档案。</p>
          )}
        </div>

        <section className="about-block" aria-labelledby="about-standard-title">
          <h3 id="about-standard-title" className="about-block__title">
            关于这份生长标准
          </h3>
          <p>
            这里的百分位数据来自中华人民共和国卫生行业标准{' '}
            <strong>WS/T 423—2022《7 岁以下儿童生长标准》</strong>（国家卫生健康委员会 2022-09-19 发布，2023-03-01
            实施）附录里的{childWord}年龄别体重、年龄别身长/身高、年龄别头围数据。
          </p>
          <p>
            标准表出生至 2 岁按月龄列示，2 岁后每 3 个月一档，身高和体重表列至 6 岁 9 个月（{growthMax} 月龄）；<strong>头围只公布到 3 岁（{headMax} 月龄）</strong>。测量时的月龄落在两档之间时，本应用按相邻两档的官方数值做线性换算；超出标准表范围的点只展示实测值，不延伸标准线，也不做百分位判定。曲线横轴只画到最近一次记录之后 1–2 岁（还没有记录时预览到 2 岁），不会把整张表都铺出来。
          </p>
          <p>
            曲线背景里的七条线，是标准公布的 P3、P10、P25、P50、P75、P90、P97。连续的「约第 X 百分位」细化到 0.1，由这七个官方锚点换算估算，是约数，不代表标准本身公布了更细的精度；它的意思是大约有 X% 的同龄人低于这个测量值。五档位置（偏低 / 中等偏下 / 中等 / 中等偏上 / 偏高）对应标准里的「下 / 中下 / 中 / 中上 / 上」。年龄别体重只表示同年龄的体重位置，不等于胖瘦评价。
          </p>
          <p className="about-block__gentle">
            这些描述只说明测量值在同龄同性别小朋友中的相对位置，不是健康或发育诊断。如果你对生长曲线有担心，请携记录咨询儿保医生。
          </p>
        </section>

        <section className="about-block" aria-labelledby="about-data-title">
          <h3 id="about-data-title" className="about-block__title">
            数据与备份
          </h3>
          <p>
            记录先保存在这台设备的浏览器（IndexedDB）里，离线也能记。创建一个家庭并邀请家人加入后，每次改动都会先在本机加密再增量同步给家人的设备；服务器只保存密文，看不到内容。换手机时用邀请链接加入，就能把全部档案同步过来。
          </p>
          <button
            type="button"
            className="cloud-entry"
            onClick={() => {
              onOpenSync();
            }}
          >
            <span className="cloud-entry__icon" aria-hidden="true">
              <CloudIcon size={22} />
            </span>
            <span className="cloud-entry__text">
              <strong>家庭同步</strong>
              <small>{syncSummary}</small>
            </span>
            <ChevronRightIcon size={18} className="cloud-entry__chevron" />
          </button>
          <button type="button" className="btn btn--outline export-btn" onClick={onExport} disabled={records.length === 0}>
            <DownloadIcon size={19} />
            导出 CSV 备份
          </button>
          <p className="about-block__small">
            {records.length > 0
              ? `这里只导出 ${baby.name} 当前的 ${records.length} 条记录，可用 Excel、WPS 或 Numbers 打开。`
              : '有了第一条记录之后，就可以导出备份了。'}
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleImportFile}
          />
          <button
            type="button"
            className="btn btn--outline export-btn"
            onClick={() => {
              setImportError(null);
              setImportView(null);
              fileInputRef.current?.click();
            }}
          >
            <UploadIcon size={19} />
            从 CSV 导入
          </button>
          <p className="about-block__small">
            导入到 {baby.name} 的档案里：可以是芽记导出的 CSV，也可以是自己用 Excel、WPS 或 Numbers 整理的表。第一行要有「日期」，以及「身高（cm）」「体重（kg）」「头围（cm）」中至少一列；同一天只保留一条，CSV 里列出的数值会覆盖原值，不会删除其他记录。
          </p>

          {importError && (
            <p className="form-note form-note--error" role="alert">
              {importError}
            </p>
          )}

          {importView?.phase === 'review' && (
            <div className="import-panel" role="status" aria-live="polite">
              <p className="import-panel__title">
                {importView.rows.length > 0
                  ? `从《${importView.fileName}》导入 ${importView.rows.length} 条记录？`
                  : `《${importView.fileName}》里没有可以导入的记录`}
              </p>
              <p className="import-panel__desc">
                {importView.created > 0 || importView.updated > 0
                  ? `确认后会${countText(importView.created, importView.updated, importView.unchanged)}。`
                  : importView.rows.length > 0
                    ? '这些记录和现有的完全一样，不需要改动。'
                    : '文件里只有表头或没有有效的数值行。'}
                {importView.problems.length > 0 && `另有 ${importView.problems.length} 行有问题，不会导入。`}
              </p>
              {renderProblems(importView.problems)}
              <div className={`import-panel__actions${importView.rows.length === 0 ? ' import-panel__actions--single' : ''}`}>
                {importView.rows.length > 0 ? (
                  <>
                    <button type="button" className="btn btn--ghost" onClick={() => setImportView(null)} autoFocus>
                      取消
                    </button>
                    <button type="button" className="btn btn--primary" onClick={confirmImport}>
                      确认导入
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn--ghost" onClick={() => setImportView(null)} autoFocus>
                    知道了
                  </button>
                )}
              </div>
            </div>
          )}

          {importView?.phase === 'done' && (
            <div className="import-panel import-panel--done" role="status" aria-live="polite">
              <p className="import-panel__title">已从《{importView.fileName}》导入</p>
              <p className="import-panel__desc">
                {countText(importView.created, importView.updated, importView.unchanged) || '没有需要改动的记录'}。
                {importView.problems.length > 0 && `另有 ${importView.problems.length} 行有问题，没有导入。`}
              </p>
              {renderProblems(importView.problems)}
              <div className="import-panel__actions import-panel__actions--single">
                <button type="button" className="btn btn--ghost" onClick={() => setImportView(null)}>
                  知道了
                </button>
              </div>
            </div>
          )}

          <div className="backup-json">
            <h4 className="backup-json__title">手动 JSON 备份</h4>
            <p className="about-block__small">
              导出一个完整的明文备份文件（这台设备空间里的全部 {librarySummary(profileCount, state.records.length)}，以及其他档案），适合自己存到网盘或 U 盘。文件不包含家庭密钥，也不会上传到任何服务器。
            </p>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={handleJsonFile}
            />
            <button type="button" className="btn btn--outline export-btn json-btn" onClick={onExportJson}>
              <DownloadIcon size={19} />
              导出 JSON 备份（全部档案）
            </button>
            <button
              type="button"
              className="btn btn--outline export-btn json-btn"
              onClick={() => {
                setJsonError(null);
                setJsonPreview(null);
                jsonInputRef.current?.click();
              }}
            >
              <UploadIcon size={19} />
              从 JSON 备份恢复
            </button>
            {jsonError && (
              <p className="form-note form-note--error" role="alert">
                {jsonError}
              </p>
            )}
            {jsonPreview && (
              <div className="import-panel" role="status" aria-live="polite">
                <p className="import-panel__title">
                  用《{jsonPreview.fileName}》恢复 {jsonPreview.file.summary.profileCount} 个档案、{jsonPreview.file.summary.recordCount} 条记录？
                </p>
                <p className="import-panel__desc">
                  备份导出于 {formatDateTimeCN(jsonPreview.file.exportedAt)}（来自 {jsonPreview.file.device.name}）。确认后会覆盖当前这份档案空间里的全部宝宝与记录
                  {syncSummary.startsWith('未开启') ? '。' : '，并作为新的修改同步给家人。'}
                </p>
                <div className="import-panel__actions">
                  <button type="button" className="btn btn--ghost" onClick={() => setJsonPreview(null)} autoFocus>
                    取消
                  </button>
                  <button type="button" className="btn btn--primary" onClick={confirmJsonRestore}>
                    确认恢复
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="about-block__small">
            想让它像 App 一样常驻桌面？在浏览器分享菜单里选「添加到主屏幕」，以后点图标就能直接打开，断网也能用。
          </p>
        </section>

        <p className="settings-colophon">{APP_NAME} {APP_NAME_EN} · {baby.name}的成长记录 · 本地优先</p>
      </div>

      <footer className="sheet__foot">
        <button type="submit" form="profile-form" className="btn btn--primary btn--block">
          保存档案
        </button>
      </footer>
    </Sheet>
  );
}
