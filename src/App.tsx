import { useCallback, useEffect, useRef, useState } from 'react';
import { METRICS, METRIC_META } from './lib/standards';
import { formatAge, formatDateTimeCN, formatMonthDayCN, todayISO } from './lib/age';
import { formatValue } from './lib/format';
import { downloadCsv } from './lib/export';
import { applyCsvRows } from './lib/csvImport';
import type { CsvRow } from './lib/csvImport';
import {
  SaveError,
  activeProfile,
  addProfile,
  deleteProfile,
  deleteRecord,
  loadLibrary,
  replaceProfile,
  saveLibrary,
  saveRecord,
  switchProfile,
  updateBaby,
} from './lib/storage';
import type { GrowthLibrary, ProfileInput, RecordDraft } from './lib/storage';
import type { CloudBackupEntry } from './lib/cloud';
import type { Metric, Sex } from './lib/standards';
import { APP_NAME } from './lib/brand';
import { useCloudBackup } from './hooks/useCloudBackup';
import { BrandMark } from './components/BrandMark';
import { GrowthIcon, LedgerIcon, PlusIcon, CheckIcon, ChevronDownIcon } from './components/Icons';
import { HomeView } from './components/HomeView';
import { HistoryView } from './components/HistoryView';
import { RecordSheet } from './components/RecordSheet';
import type { SaveResult } from './components/RecordSheet';
import { SettingsSheet } from './components/SettingsSheet';
import type { ImportResult } from './components/SettingsSheet';
import { ProfileSheet } from './components/ProfileSheet';
import { CloudSheet } from './components/CloudSheet';

type Tab = 'home' | 'history';

interface RecordSheetRequest {
  recordId?: string;
  initialDate?: string;
}

interface Toast {
  id: number;
  text: string;
  leaving?: boolean;
}

function haptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8);
  } catch {
    /* vibration is a nice-to-have */
  }
}

export default function App() {
  const [library, setLibrary] = useState<GrowthLibrary>(() => loadLibrary());
  const [tab, setTab] = useState<Tab>('home');
  const [metric, setMetric] = useState<Metric>('height');
  const [freshKey, setFreshKey] = useState(0);
  const [recordSheet, setRecordSheet] = useState<RecordSheetRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toastExitTimer = useRef<number | null>(null);
  const today = todayISO();
  const cloud = useCloudBackup(library);
  const state = activeProfile(library);
  const { baby } = state;

  useEffect(() => {
    document.title = `${baby.name}的成长记录 · ${APP_NAME}`;
  }, [baby.name]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (toastExitTimer.current) window.clearTimeout(toastExitTimer.current);
    },
    [],
  );

  const showToast = useCallback((text: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (toastExitTimer.current) window.clearTimeout(toastExitTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = window.setTimeout(() => {
      setToast((t) => (t ? { ...t, leaving: true } : t));
      toastExitTimer.current = window.setTimeout(() => setToast(null), 210);
    }, 2800);
  }, []);

  function handleSave(draft: RecordDraft): SaveResult {
    try {
      const nowIso = new Date().toISOString();
      const result = saveRecord(state, draft, nowIso);
      const nextLibrary = replaceProfile(library, result.state, nowIso);
      if (!saveLibrary(nextLibrary)) {
        return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
      }
      setLibrary(nextLibrary);
      setRecordSheet(null);
      setFreshKey((k) => k + 1);
      setTab('home');
      setMetric((prev) => (draft[prev] !== undefined ? prev : (METRICS.find((m) => draft[m] !== undefined) ?? prev)));
      const parts = METRICS.filter((m) => draft[m] !== undefined).map(
        (m) => `${METRIC_META[m].label} ${formatValue(draft[m] as number)} ${METRIC_META[m].unit}`,
      );
      const prefix = result.mode === 'created' ? '记好啦' : '已更新';
      const dayNote = draft.date === today ? '' : ` · ${formatMonthDayCN(draft.date)}`;
      showToast(`${prefix}${dayNote}：${parts.join('、')}`);
      haptic();
      return { ok: true };
    } catch (err) {
      if (err instanceof SaveError) return { ok: false, message: err.message };
      return { ok: false, message: '没有保存成功，请再试一次。' };
    }
  }

  function handleDelete(id: string): void {
    const nowIso = new Date().toISOString();
    const nextState = deleteRecord(state, id);
    const nextLibrary = replaceProfile(library, nextState, nowIso);
    if (!saveLibrary(nextLibrary)) {
      showToast('删除没有写入本机存储，请再试一次');
      return;
    }
    setLibrary(nextLibrary);
    setRecordSheet(null);
    setFreshKey((k) => k + 1);
    showToast('已删除这条记录');
    haptic();
  }

  function handleSaveBaby(patch: { name: string; gender: Sex; birthDate: string }): SaveResult {
    try {
      const nowIso = new Date().toISOString();
      const nextState = updateBaby(state, patch);
      const nextLibrary = replaceProfile(library, nextState, nowIso);
      if (!saveLibrary(nextLibrary)) return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据。' };
      setLibrary(nextLibrary);
      setSettingsOpen(false);
      setFreshKey((k) => k + 1);
      showToast('宝宝档案已更新');
      haptic();
      return { ok: true };
    } catch (err) {
      if (err instanceof SaveError) return { ok: false, message: err.message };
      return { ok: false, message: '没有保存成功，请再试一次。' };
    }
  }

  function handleAddProfile(input: ProfileInput): SaveResult {
    try {
      const res = addProfile(library, input, new Date().toISOString());
      if (!saveLibrary(res.library)) return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
      setLibrary(res.library);
      setProfilesOpen(false);
      setTab('home');
      setFreshKey((k) => k + 1);
      window.scrollTo(0, 0);
      showToast(`已新建${res.profile.baby.name}的档案`);
      haptic();
      return { ok: true };
    } catch (err) {
      if (err instanceof SaveError) return { ok: false, message: err.message };
      return { ok: false, message: '没有保存成功，请再试一次。' };
    }
  }

  function handleSwitchProfile(id: string): void {
    if (id === library.activeProfileId) {
      setProfilesOpen(false);
      return;
    }
    const next = switchProfile(library, id);
    if (next === library) {
      setProfilesOpen(false);
      return;
    }
    if (!saveLibrary(next)) {
      showToast('切换没有保存成功，请再试一次');
      return;
    }
    setLibrary(next);
    setProfilesOpen(false);
    setTab('home');
    setFreshKey((k) => k + 1);
    window.scrollTo(0, 0);
    showToast(`已切换到${activeProfile(next).baby.name}的档案`);
    haptic();
  }

  function handleDeleteProfile(): SaveResult {
    const target = activeProfile(library);
    try {
      const next = deleteProfile(library, target.baby.id, new Date().toISOString());
      if (!saveLibrary(next)) return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
      setLibrary(next);
      setSettingsOpen(false);
      setFreshKey((k) => k + 1);
      showToast(`已删除${target.baby.name}的档案`);
      haptic();
      return { ok: true };
    } catch (err) {
      if (err instanceof SaveError) return { ok: false, message: err.message };
      return { ok: false, message: '没有删除成功，请再试一次。' };
    }
  }

  function handleRestore(entry: CloudBackupEntry): SaveResult {
    if (!saveLibrary(entry.library)) {
      return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
    }
    setLibrary(entry.library);
    cloud.markRestored({ exportedAt: entry.exportedAt, library: entry.library });
    setCloudOpen(false);
    setTab('home');
    setFreshKey((k) => k + 1);
    window.scrollTo(0, 0);
    showToast(`已从云端恢复：${entry.profileCount} 个档案、${entry.recordCount} 条记录`);
    haptic();
    return { ok: true };
  }

  function handleExport(): void {
    if (state.records.length === 0) return;
    downloadCsv(state, today);
    showToast('已导出 CSV 备份');
  }

  function handleImportCsv(rows: CsvRow[]): ImportResult {
    try {
      const nowIso = new Date().toISOString();
      const outcome = applyCsvRows(state, rows, nowIso);
      if (outcome.created === 0 && outcome.updated === 0) {
        return { ok: true, created: 0, updated: 0, unchanged: outcome.unchanged };
      }
      const nextLibrary = replaceProfile(library, outcome.state, nowIso);
      if (!saveLibrary(nextLibrary)) {
        return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
      }
      setLibrary(nextLibrary);
      setFreshKey((k) => k + 1);
      const parts: string[] = [];
      if (outcome.created > 0) parts.push(`新增 ${outcome.created} 条`);
      if (outcome.updated > 0) parts.push(`更新 ${outcome.updated} 条`);
      showToast(`已导入 CSV：${parts.join('、')}`);
      haptic();
      return { ok: true, created: outcome.created, updated: outcome.updated, unchanged: outcome.unchanged };
    } catch {
      return { ok: false, message: '导入没有成功，请再试一次。' };
    }
  }

  let cloudLine: string;
  if (!cloud.config) cloudLine = '未配置：把档案备份到腾讯云 COS 等对象存储';
  else if (cloud.phase === 'backing-up') cloudLine = '正在备份到云端…';
  else if (cloud.phase === 'error') cloudLine = '上次备份没有完成，点开查看';
  else if (cloud.dirty) cloudLine = cloud.config.autoBackup ? '有改动，稍后自动备份' : '有改动尚未备份';
  else if (cloud.meta.lastBackedUpAt) {
    cloudLine = `${cloud.config.autoBackup ? '自动备份已开启' : '已备份'} · 最近 ${formatDateTimeCN(cloud.meta.lastBackedUpAt)}`;
  } else cloudLine = cloud.config.autoBackup ? '自动备份已开启' : '已配置';

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <div className="app-frame">
        <header className="topbar">
          <button
            type="button"
            className="brand brand--switch"
            aria-haspopup="dialog"
            aria-label={`切换或管理宝宝档案，当前是${baby.name}，共 ${library.profiles.length} 个档案`}
            onClick={() => setProfilesOpen(true)}
          >
            <BrandMark size={40} />
            <span className="brand__text">
              <span className="brand__title">
                <span className="brand__name">{baby.name}的成长记录</span>
                <ChevronDownIcon size={16} className="brand__chevron" />
              </span>
              <span className="brand__sub">
                {baby.gender === 'girls' ? '女宝宝' : '男宝宝'}，{formatAge(baby.birthDate, today)}
                {library.profiles.length > 1 ? ` · ${library.profiles.length} 个档案` : ''}
              </span>
            </span>
          </button>
          <button
            type="button"
            className="avatar-btn"
            aria-haspopup="dialog"
            aria-label={`打开${baby.name}的档案与设置`}
            onClick={() => setSettingsOpen(true)}
          >
            <span aria-hidden="true">{baby.name.slice(0, 1)}</span>
          </button>
        </header>

        <main id="main-content" className={`main${tab === 'home' ? ' main--home' : ''}`} tabIndex={-1}>
          {tab === 'home' ? (
            <HomeView key={state.baby.id} state={state} metric={metric} onMetricChange={setMetric} freshKey={freshKey} />
          ) : (
            <HistoryView state={state} onEdit={(id) => setRecordSheet({ recordId: id })} onCreate={() => setRecordSheet({ initialDate: today })} />
          )}
        </main>

        <nav className="dock" aria-label="主导航">
          <button
            type="button"
            className={`dock__tab${tab === 'home' ? ' is-active' : ''}`}
            aria-current={tab === 'home' ? 'page' : undefined}
            onClick={() => setTab('home')}
          >
            <GrowthIcon size={23} />
            <span>成长</span>
          </button>
          <button type="button" className="dock__cta" onClick={() => setRecordSheet({ initialDate: today })}>
            <PlusIcon size={20} />
            <span>记一笔</span>
          </button>
          <button
            type="button"
            className={`dock__tab${tab === 'history' ? ' is-active' : ''}`}
            aria-current={tab === 'history' ? 'page' : undefined}
            onClick={() => setTab('history')}
          >
            <LedgerIcon size={23} />
            <span>记录</span>
          </button>
        </nav>
      </div>

      {recordSheet && (
        <RecordSheet
          state={state}
          today={today}
          recordId={recordSheet.recordId}
          initialDate={recordSheet.initialDate}
          onClose={() => setRecordSheet(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}

      {profilesOpen && (
        <ProfileSheet
          library={library}
          today={today}
          cloudSummary={cloudLine}
          onClose={() => setProfilesOpen(false)}
          onSwitch={handleSwitchProfile}
          onCreate={handleAddProfile}
          onEditCurrent={() => {
            setProfilesOpen(false);
            setSettingsOpen(true);
          }}
          onOpenCloud={() => {
            setProfilesOpen(false);
            setCloudOpen(true);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          state={state}
          today={today}
          profileCount={library.profiles.length}
          cloudSummary={cloudLine}
          onClose={() => setSettingsOpen(false)}
          onSaveBaby={handleSaveBaby}
          onDeleteProfile={handleDeleteProfile}
          onOpenCloud={() => {
            setSettingsOpen(false);
            setCloudOpen(true);
          }}
          onExport={handleExport}
          onImport={handleImportCsv}
        />
      )}

      {cloudOpen && <CloudSheet api={cloud} library={library} onClose={() => setCloudOpen(false)} onRestore={handleRestore} />}

      {toast && (
        <div className={`toast${toast.leaving ? ' is-leaving' : ''}`} role="status" aria-live="polite" key={toast.id}>
          <CheckIcon size={18} />
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
