import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { METRICS, METRIC_META } from './lib/standards';
import { formatAge, formatDateTimeCN, formatMonthDayCN, todayISO } from './lib/age';
import { formatValue } from './lib/format';
import {
  DEFAULT_BABY,
  SaveError,
  activeProfile,
  addProfile,
  deleteProfile,
  deleteRecord,
  replaceProfile,
  saveRecord,
  sortRecords,
  switchProfile,
  updateBaby,
} from './lib/storage';
import type { GrowthLibrary, GrowthRecord, GrowthState, ProfileInput, RecordDraft } from './lib/storage';
import type { Metric, Sex } from './lib/standards';
import { APP_NAME } from './lib/brand';
import { backupFilename, buildBackupFile } from './lib/backup';
import type { BackupFile } from './lib/backup';
import { loadDeviceInfo } from './lib/deviceInfo';
import { cleanHistoryRecord } from './lib/sync';
import type { HistoryEntry } from './lib/sync';
import { getLibrary, saveLibrary } from './lib/repo';
import { clearLocalSiteData } from './lib/reset';
import { useFamilySync } from './hooks/useFamilySync';
import { useVoiceDictation } from './hooks/useVoiceDictation';
import { getVoiceModelState, retryVoiceModel, startVoiceModelAutoDownload, subscribeVoiceModel, useVoiceModelState } from './lib/voiceModel';
import { ensureVoiceEngine } from './lib/voiceEngine';
import { BrandMark } from './components/BrandMark';
import { GrowthIcon, LedgerIcon, PlusIcon, CheckIcon, ChevronDownIcon, CloudIcon } from './components/Icons';
import { HomeView } from './components/HomeView';
import { HistoryView } from './components/HistoryView';
import { RecordSheet } from './components/RecordSheet';
import type { SaveResult } from './components/RecordSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { ProfileSheet } from './components/ProfileSheet';
import { SyncSheet } from './components/SyncSheet';
import { Welcome } from './components/Welcome';

type Tab = 'home' | 'history';

const ONBOARD_KEY = 'sprout.onboarded.v1';

/** True for a fresh local library nobody has written to yet (empty or the starter profile). */
function isPlaceholderLibrary(lib: GrowthLibrary): boolean {
  if (lib.profiles.length === 0) return true;
  if (lib.profiles.length > 1) return false;
  const p = lib.profiles[0];
  return (
    p.records.length === 0 &&
    p.baby.id === DEFAULT_BABY.id &&
    p.baby.name === DEFAULT_BABY.name &&
    p.baby.gender === DEFAULT_BABY.gender &&
    p.baby.birthDate === DEFAULT_BABY.birthDate
  );
}

interface RecordSheetRequest {
  recordId?: string;
  initialDate?: string;
  /** Opened by long-pressing 记一笔: show the live voice bubble. */
  voice?: boolean;
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface Toast {
  id: number;
  text: string;
  leaving?: boolean;
  action?: ToastAction;
}

function haptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8);
  } catch {
    /* vibration is a nice-to-have */
  }
}

export default function App() {
  const [library, setLibrary] = useState<GrowthLibrary>(() => getLibrary());
  const [tab, setTab] = useState<Tab>('home');
  const [metric, setMetric] = useState<Metric>('height');
  const [freshKey, setFreshKey] = useState(0);
  const [recordSheet, setRecordSheet] = useState<RecordSheetRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncStart, setSyncStart] = useState<'create' | 'join' | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    try {
      if (window.localStorage.getItem(ONBOARD_KEY) === '1') return false;
    } catch {
      /* storage unavailable: still guide first-time visitors */
    }
    return isPlaceholderLibrary(library);
  });
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toastExitTimer = useRef<number | null>(null);
  const today = todayISO();
  const replaceLibrary = useCallback((lib: GrowthLibrary) => {
    setLibrary(lib);
    setFreshKey((k) => k + 1);
  }, []);
  const family = useFamilySync(library, replaceLibrary);
  // The clear-cache warning depends on how many devices are still active, so
  // pull a fresh device list whenever the settings sheet opens in a family.
  useEffect(() => {
    if (settingsOpen && family.activeSpace !== 'local') void family.refresh();
  }, [settingsOpen, family.activeSpace, family.refresh]);
  const state = library.profiles.length > 0 ? activeProfile(library) : null;
  const baby = state?.baby;
  const placeholder = isPlaceholderLibrary(library);

  useEffect(() => {
    if (welcomeOpen) {
      document.title = `${APP_NAME} · 宝宝的成长记录`;
      return;
    }
    if (baby) document.title = `${baby.name}的成长记录 · ${APP_NAME}`;
  }, [baby, welcomeOpen]);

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

  const showToast = useCallback((text: string, action?: ToastAction) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (toastExitTimer.current) window.clearTimeout(toastExitTimer.current);
    setToast({ id: Date.now(), text, action });
    // A toast with an action (undo) stays long enough to be tapped.
    toastTimer.current = window.setTimeout(() => {
      setToast((t) => (t ? { ...t, leaving: true } : t));
      toastExitTimer.current = window.setTimeout(() => setToast(null), 210);
    }, action ? 6000 : 2800);
  }, []);

  const voiceModel = useVoiceModelState();
  const voice = useVoiceDictation({ today, birthDate: state?.baby.birthDate ?? today });
  const longPressTimer = useRef<number | null>(null);
  const longPressTriggered = useRef(false);
  const pressOrigin = useRef<{ x: number; y: number } | null>(null);

  // Entering the app immediately starts caching the offline speech pack; once
  // it is ready the recognizer is warmed up so the first long-press is instant.
  useEffect(() => {
    if (welcomeOpen) return;
    let cancelled = false;
    let downloadedDuringRun = false;
    const unsubscribe = subscribeVoiceModel(() => {
      if (getVoiceModelState().phase === 'downloading') downloadedDuringRun = true;
    });
    void startVoiceModelAutoDownload().then((ok) => {
      if (cancelled || !ok) return;
      if (downloadedDuringRun) showToast('语音输入已就绪，长按「记一笔」试试');
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [welcomeOpen, showToast]);

  useEffect(() => {
    if (welcomeOpen || voiceModel.phase !== 'ready') return;
    void ensureVoiceEngine().catch(() => undefined);
  }, [welcomeOpen, voiceModel.phase]);

  const openSync = useCallback((start?: 'create' | 'join') => {
    setSyncStart(start ?? null);
    setSyncOpen(true);
  }, []);

  const closeSync = useCallback(() => {
    setSyncOpen(false);
    setSyncStart(null);
  }, []);

  function finishWelcome(): void {
    try {
      window.localStorage.setItem(ONBOARD_KEY, '1');
    } catch {
      /* the flag only remembers the choice on this device */
    }
    setWelcomeOpen(false);
    window.scrollTo(0, 0);
  }

  /** Saves the starter profile from the welcome screen (same rules as editing it later). */
  function handleWelcomeProfile(patch: { name: string; gender: Sex; birthDate: string }): SaveResult {
    try {
      const nowIso = new Date().toISOString();
      const nextState = updateBaby(state!, patch);
      const nextLibrary = replaceProfile(library, nextState, nowIso);
      if (!saveLibrary(nextLibrary)) return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据。' };
      setLibrary(nextLibrary);
      setFreshKey((k) => k + 1);
      haptic();
      return { ok: true };
    } catch (err) {
      if (err instanceof SaveError) return { ok: false, message: err.message };
      return { ok: false, message: '没有保存成功，请再试一次。' };
    }
  }

  const syncLine = (() => {
    if (family.activeSpace === 'local') return '未开启：只保存在本机；可创建或加入家庭';
    const name = family.familyName ?? '家庭';
    if (family.phase === 'syncing') return '正在同步…';
    if (family.phase === 'revoked') return `${name} · 这台设备已被移出家庭`;
    if (family.phase === 'offline') return `${name} · 离线中，联网后自动同步`;
    if (family.phase === 'error') return family.error ?? `${name} · 同步遇到问题，点开查看`;
    if (family.pendingCount > 0) return `${name} · 有 ${family.pendingCount} 条改动等待同步`;
    if (family.lastSyncAt) return `${name} · 已同步 ${formatDateTimeCN(new Date(family.lastSyncAt).toISOString())}`;
    return `${name} · 已连接`;
  })();

  // Small status dot on the top-bar sync button: off = local only, wait = in
  // flight / needs a network, bad = this device was removed or sync failed.
  const syncTone: 'off' | 'ok' | 'wait' | 'bad' =
    family.activeSpace === 'local'
      ? 'off'
      : family.phase === 'revoked' || family.phase === 'error'
        ? 'bad'
        : family.phase === 'syncing' || family.phase === 'offline' || family.pendingCount > 0
          ? 'wait'
          : 'ok';

  if (!state || !baby) {
    return (
      <div className="app">
        <div className="app-frame">
          <main className="sync-boot" aria-live="polite">
            <BrandMark size={48} />
            <p className="sync-boot__title">{family.phase === 'error' || family.phase === 'revoked' ? '家庭数据暂时没能拉取' : '正在同步家庭数据…'}</p>
            <p className="sync-boot__text">{family.error ?? '加入家庭后，第一次会把家人的宝宝档案加密同步到这台设备。'}</p>
            <button type="button" className="btn btn--outline" onClick={() => void family.syncNow()} disabled={family.phase === 'syncing'}>
              重新同步
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => void family.switchSpace('local')}>
              先回到本机档案
            </button>
          </main>
        </div>
      </div>
    );
  }

  function handleSave(draft: RecordDraft): SaveResult {
    try {
      const nowIso = new Date().toISOString();
      const result = saveRecord(state!, draft, nowIso);
      const nextLibrary = replaceProfile(library, result.state, nowIso);
      if (!saveLibrary(nextLibrary)) {
        return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
      }
      setLibrary(nextLibrary);
      voice.cancel();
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

  function undoDelete(record: GrowthRecord): void {
    const current = getLibrary();
    const currentState = activeProfile(current);
    if (currentState.records.some((r) => r.id === record.id)) return;
    const nowIso = new Date().toISOString();
    const nextState: GrowthState = { ...currentState, records: sortRecords([...currentState.records, record]) };
    const nextLibrary = replaceProfile(current, nextState, nowIso);
    if (!saveLibrary(nextLibrary)) {
      showToast('没能恢复这条记录，请再试一次');
      return;
    }
    setLibrary(nextLibrary);
    setFreshKey((k) => k + 1);
    setTab('home');
    setMetric((prev) => (record[prev] !== undefined ? prev : (METRICS.find((m) => record[m] !== undefined) ?? prev)));
    showToast(`已恢复 ${formatMonthDayCN(record.date)} 的记录`);
    haptic();
  }

  function handleDelete(id: string): void {
    const target = state!.records.find((r) => r.id === id);
    const nowIso = new Date().toISOString();
    const nextState = deleteRecord(state!, id);
    const nextLibrary = replaceProfile(library, nextState, nowIso);
    if (!saveLibrary(nextLibrary)) {
      showToast('删除没有写入本机存储，请再试一次');
      return;
    }
    setLibrary(nextLibrary);
    voice.cancel();
    setRecordSheet(null);
    setFreshKey((k) => k + 1);
    if (target) {
      showToast('已删除这条记录', { label: '撤销', onClick: () => undoDelete(target) });
    } else {
      showToast('已删除这条记录');
    }
    haptic();
  }

  function handleSaveBaby(patch: { name: string; gender: Sex; birthDate: string }): SaveResult {
    try {
      const nowIso = new Date().toISOString();
      const nextState = updateBaby(state!, patch);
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

  function handleExportJson(): void {
    const now = new Date();
    const file = buildBackupFile(library, loadDeviceInfo(), now);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFilename(now);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`已导出 JSON 备份：${file.summary.profileCount} 个档案、${file.summary.recordCount} 条记录`);
  }

  function handleRestoreBackup(file: BackupFile): SaveResult {
    if (!saveLibrary(file.library)) {
      return { ok: false, message: '没能写入本机存储，请检查浏览器是否禁用了网站数据或空间已满。' };
    }
    setLibrary(file.library);
    setSettingsOpen(false);
    setRecordSheet(null);
    setTab('home');
    setFreshKey((k) => k + 1);
    window.scrollTo(0, 0);
    showToast(`已从 JSON 备份恢复：${file.summary.profileCount} 个档案、${file.summary.recordCount} 条记录`);
    haptic();
    return { ok: true };
  }

  async function handleClearLocalCache(): Promise<SaveResult> {
    const result = await clearLocalSiteData();
    if (!result.ok) return { ok: false, message: result.message };
    // Reload into a fresh boot: empty IndexedDB, no onboarding flag, no worker caches.
    window.location.reload();
    return { ok: true };
  }

  function handleRestoreHistory(entry: HistoryEntry): SaveResult {
    const cleaned = cleanHistoryRecord(entry.plaintext);
    if (!cleaned) return { ok: false, message: '这一版没有可读的数值，无法恢复。' };
    if (cleaned.profileId !== state!.baby.id) return { ok: false, message: '这一版属于另一个宝宝档案，无法恢复到当前档案。' };
    const rec = cleaned.record;
    const draft: RecordDraft = { date: rec.date };
    if (state!.records.some((r) => r.id === rec.id)) draft.id = rec.id;
    if (rec.height !== undefined) draft.height = rec.height;
    if (rec.weight !== undefined) draft.weight = rec.weight;
    if (rec.head !== undefined) draft.head = rec.head;
    return handleSave(draft);
  }

  function clearLongPress(): void {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    pressOrigin.current = null;
  }

  function handleLongPressTrigger(): void {
    const model = getVoiceModelState();
    if (model.phase === 'downloading' || model.phase === 'checking') {
      if (model.phase === 'checking') void startVoiceModelAutoDownload();
      const detail = model.phase === 'downloading' ? `（${model.progress}%）` : '';
      showToast(`语音包还在下载${detail}，下载好就能长按说话记`);
      return;
    }
    if (model.phase === 'error') {
      showToast('语音包还没下载好，正在重新下载…');
      void retryVoiceModel().then((ok) => {
        if (ok) showToast('语音包已就绪，再长按一次「记一笔」');
        else showToast('语音包下载失败，联网后再试试');
      });
      return;
    }
    haptic();
    setRecordSheet({ initialDate: today, voice: true });
    void voice.start();
  }

  function onCtaPointerDown(e: ReactPointerEvent<HTMLButtonElement>): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPress();
    longPressTriggered.current = false;
    pressOrigin.current = { x: e.clientX, y: e.clientY };
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      pressOrigin.current = null;
      longPressTriggered.current = true;
      handleLongPressTrigger();
    }, 450);
  }

  function onCtaPointerMove(e: ReactPointerEvent<HTMLButtonElement>): void {
    const origin = pressOrigin.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) clearLongPress();
  }

  const recordHistory =
    family.activeSpace !== 'local' && recordSheet?.recordId
      ? {
          load: () => family.history(recordSheet.recordId as string),
          deviceLabel: (id: string) => (id === family.session?.deviceId ? '本机' : (family.deviceNames[id] ?? '另一台设备')),
          onRestore: handleRestoreHistory,
        }
      : undefined;

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <div className={`app-frame${welcomeOpen ? ' app-frame--welcome' : tab === 'home' ? ' app-frame--home' : ''}`}>
        {welcomeOpen ? (
          <Welcome
            baby={baby}
            today={today}
            profileDone={!placeholder}
            family={family}
            onSaveProfile={handleWelcomeProfile}
            onOpenFamily={openSync}
            onDone={finishWelcome}
          />
        ) : (
          <>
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
                {family.activeSpace !== 'local' && family.familyName ? ` · ${family.familyName}` : ''}
              </span>
            </span>
          </button>
          <div className="topbar__actions">
            <button
              type="button"
              className={`sync-btn sync-btn--${syncTone}`}
              aria-haspopup="dialog"
              aria-label={
                family.activeSpace === 'local' ? '家庭同步：未开启，点开设置' : `家庭同步：${syncLine}，点开查看`
              }
              onClick={() => openSync()}
            >
              <CloudIcon size={20} />
              {syncTone !== 'off' && <span className="sync-btn__dot" aria-hidden="true" />}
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
          </div>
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
          <button
            type="button"
            className="dock__cta"
            onPointerDown={onCtaPointerDown}
            onPointerMove={onCtaPointerMove}
            onPointerUp={clearLongPress}
            onPointerCancel={clearLongPress}
            onPointerLeave={clearLongPress}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (longPressTriggered.current) {
                longPressTriggered.current = false;
                return;
              }
              setRecordSheet({ initialDate: today });
            }}
          >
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
          </>
        )}
      </div>

      {recordSheet && (
        <RecordSheet
          state={state}
          today={today}
          recordId={recordSheet.recordId}
          initialDate={recordSheet.initialDate}
          onClose={() => {
            voice.cancel();
            setRecordSheet(null);
          }}
          onSave={handleSave}
          onDelete={handleDelete}
          history={recordHistory}
          voice={
            recordSheet.voice
              ? {
                  phase: voice.phase,
                  transcript: voice.transcript,
                  parsed: voice.parsed,
                  error: voice.error,
                  errorKind: voice.errorKind,
                  errorSteps: voice.errorSteps,
                  onStop: () => void voice.stop(),
                  onRetry: () => void voice.start(),
                }
              : undefined
          }
        />
      )}

      {profilesOpen && (
        <ProfileSheet
          library={library}
          today={today}
          syncSummary={syncLine}
          onClose={() => setProfilesOpen(false)}
          onSwitch={handleSwitchProfile}
          onCreate={handleAddProfile}
          onEditCurrent={() => {
            setProfilesOpen(false);
            setSettingsOpen(true);
          }}
          onOpenSync={() => {
            setProfilesOpen(false);
            openSync();
          }}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          state={state}
          today={today}
          profileCount={library.profiles.length}
          totalRecords={library.profiles.reduce((n, p) => n + p.records.length, 0)}
          syncSummary={syncLine}
          soleFamilyDevice={family.activeSpace !== 'local' && (family.family?.devices.length ?? 0) <= 1}
          onClose={() => setSettingsOpen(false)}
          onSaveBaby={handleSaveBaby}
          onDeleteProfile={handleDeleteProfile}
          onOpenSync={() => {
            setSettingsOpen(false);
            openSync();
          }}
          onExportJson={handleExportJson}
          onRestoreBackup={handleRestoreBackup}
          onClearLocalCache={handleClearLocalCache}
        />
      )}

      {syncOpen && (
        <SyncSheet
          api={family}
          initialSub={syncStart}
          onClose={closeSync}
          onNotify={showToast}
        />
      )}

      {toast && (
        <div
          className={`toast${toast.leaving ? ' is-leaving' : ''}${toast.action ? ' toast--action' : ''}`}
          role="status"
          aria-live="polite"
          key={toast.id}
        >
          <CheckIcon size={18} />
          <span>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="toast__action"
              onClick={() => {
                const run = toast.action?.onClick;
                if (toastTimer.current) window.clearTimeout(toastTimer.current);
                if (toastExitTimer.current) window.clearTimeout(toastExitTimer.current);
                setToast(null);
                run?.();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
