import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { formatDateTimeCN } from '../lib/age';
import { APP_NAME } from '../lib/brand';
import { formatPairingCode, formatRecoveryCode, normalizePairingCode } from '../lib/crypto';
import { detectDeviceName, loadDeviceInfo } from '../lib/deviceInfo';
import type { FamilyApi } from '../hooks/useFamilySync';
import { Sheet } from './Sheet';
import { CheckIcon, ChevronRightIcon, CloudIcon } from './Icons';

interface Props {
  api: FamilyApi;
  /** Open straight on the create / join step (used by the welcome screen). */
  initialSub?: 'create' | 'join' | null;
  onClose: () => void;
  onNotify: (text: string) => void;
}

type Sub = 'main' | 'create' | 'join' | 'recovery';
type Confirm = null | 'leave' | 'delete' | 'revoke';

function statusLine(api: FamilyApi): { tone: 'ok' | 'busy' | 'warn' | 'error'; text: string } {
  if (api.phase === 'syncing') return { tone: 'busy', text: '正在同步…' };
  if (api.phase === 'offline') return { tone: 'warn', text: api.online ? '暂时连不上同步服务，稍后会自动重试' : '当前离线，改动已保存在本机，联网后会自动同步' };
  if (api.phase === 'revoked') return { tone: 'error', text: '这台设备已被移出家庭，无法继续同步' };
  if (api.phase === 'error') return { tone: 'error', text: api.error ?? '同步遇到问题，请稍后再试' };
  if (api.pendingCount > 0) return { tone: 'busy', text: `有 ${api.pendingCount} 条改动等待同步` };
  if (api.lastSyncAt) return { tone: 'ok', text: `已同步 · 最近 ${formatDateTimeCN(new Date(api.lastSyncAt).toISOString())}` };
  return { tone: 'ok', text: '已连接，等待首次同步' };
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* permission denied or no focus: fall back below */
  }
  try {
    // A modal <dialog> makes everything outside it inert, so the scratch
    // textarea has to live inside the open sheet for execCommand to work.
    const host: HTMLElement = document.querySelector<HTMLDialogElement>('dialog[open]') ?? document.body;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.tabIndex = -1;
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '1px';
    ta.style.height = '1px';
    ta.style.padding = '0';
    ta.style.border = '0';
    ta.style.opacity = '0';
    ta.style.fontSize = '16px';
    host.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    // iOS Safari only honours the selection range when it is set explicitly.
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Select the visible text so it can still be copied by hand when the API is blocked. */
function selectText(el: HTMLElement | null): void {
  if (!el) return;
  try {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      el.focus({ preventScroll: true });
      el.select();
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch {
    /* best-effort */
  }
}

export function SyncSheet({ api, initialSub, onClose, onNotify }: Props) {
  const isFamily = api.activeSpace !== 'local';
  const [sub, setSub] = useState<Sub>(initialSub ?? 'main');
  const codeRef = useRef<HTMLElement>(null);
  const pairRef = useRef<HTMLElement>(null);
  const [familyNameDraft, setFamilyNameDraft] = useState('我们的家');
  const [deviceName, setDeviceName] = useState(() => loadDeviceInfo().name);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notices, setNotices] = useState<string | null>(null);
  const [noticeWarn, setNoticeWarn] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [confirmDeviceId, setConfirmDeviceId] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const refresh = api.refresh;
  useEffect(() => {
    void refresh();
  }, [refresh, api.activeSpace]);

  const flash = useCallback((text: string, warn = false) => {
    setNoticeWarn(warn);
    setNotices(text);
    window.setTimeout(() => setNotices((cur) => (cur === text ? null : cur)), 3200);
  }, []);

  const copy = useCallback(
    async (label: string, text: string, source?: HTMLElement | null) => {
      const ok = await copyText(text);
      setCopied(ok ? label : null);
      if (!ok && source) selectText(source);
      flash(
        ok
          ? '已复制'
          : source
            ? '没能自动复制，已选中文字，请长按或按 Ctrl/⌘+C 复制'
            : '复制没有成功，请长按文字手动复制',
        !ok,
      );
      window.setTimeout(() => setCopied(null), 2200);
    },
    [flash],
  );

  function rememberDeviceName(name: string) {
    const trimmed = name.trim().slice(0, 24);
    if (!trimmed || trimmed === loadDeviceInfo().name) return;
    try {
      const cur = loadDeviceInfo();
      window.localStorage.setItem('sprout.growth.device.v1', JSON.stringify({ ...cur, name: trimmed }));
    } catch {
      /* optional */
    }
  }

  async function submitCreate(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFormError(null);
    const res = await api.createFamily(familyNameDraft, deviceName || detectDeviceName());
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message ?? '创建没有成功，请再试一次');
      return;
    }
    rememberDeviceName(deviceName);
    setSub('recovery');
    onNotify('家庭已创建，正在把档案加密同步到云端');
  }

  async function submitJoin(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const code = normalizePairingCode(joinCode);
    if (!code) {
      setFormError('配对码是 6 位数字，请再检查一下');
      return;
    }
    setBusy(true);
    setFormError(null);
    const res = await api.joinFamily(code, deviceName || detectDeviceName());
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message ?? '加入没有成功，请检查配对码是否正确或已过期');
      return;
    }
    rememberDeviceName(deviceName);
    onNotify('已加入家庭，正在同步家人的数据');
    onClose();
  }

  async function runSyncNow() {
    if (busy) return;
    setBusy(true);
    await api.syncNow();
    setBusy(false);
  }

  async function makeInvite(kind: 'parent' | 'device') {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    const res = await api.makeInvite(kind);
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message ?? '邀请没有生成成功');
      return;
    }
    setCopied(null);
  }

  async function confirmRevoke() {
    if (!confirmDeviceId || busy) return;
    setBusy(true);
    const target = confirmDeviceId;
    const res = await api.revoke(target);
    setBusy(false);
    setConfirmDeviceId(null);
    setConfirm(null);
    if (!res.ok) {
      setFormError(res.message ?? '移除没有成功');
      return;
    }
    onNotify('已移除这台设备');
  }

  async function confirmLeaveRun() {
    if (busy) return;
    setBusy(true);
    const deleteRemote = confirm === 'delete';
    const res = await api.leave(deleteRemote);
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message ?? '操作没有成功，请稍后再试');
      setConfirm(null);
      return;
    }
    setConfirm(null);
    onNotify(deleteRemote ? '家庭已解散，云端数据已删除' : '已离开这个家庭，本机档案已切回');
    onClose();
  }

  async function switchTo(spaceId: string) {
    if (busy) return;
    setBusy(true);
    const res = await api.switchSpace(spaceId);
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message ?? '切换没有成功');
      return;
    }
    setSub('main');
    setConfirm(null);
    setFormError(null);
    onNotify(spaceId === 'local' ? '已切换到本机档案（不参与同步）' : '已切换到另一个家庭');
  }

  /* ---------- create ---------- */
  if (sub === 'create') {
    return (
      <Sheet labelledBy="sync-create-title" closeLabel="关掉家庭同步" onClose={onClose} className="sheet--sync">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="sync-create-title" className="sheet__title">
              创建家庭
            </h2>
            <p className="sheet__lede">把现在这台设备上的全部宝宝档案加密后放进一个新家庭，之后邀请家人加入就能一起记录。</p>
          </header>
          <form id="sync-create-form" className="sync-form" onSubmit={submitCreate} noValidate>
            <label className="cloud-field" htmlFor="sync-family-name">
              <span className="cloud-field__label">家庭名称</span>
              <input
                id="sync-family-name"
                className="cloud-input"
                type="text"
                value={familyNameDraft}
                maxLength={24}
                autoComplete="off"
                onChange={(e) => {
                  setFormError(null);
                  setFamilyNameDraft(e.target.value);
                }}
              />
              <span className="cloud-field__hint">只显示在家人之间，会加密保存。</span>
            </label>
            <label className="cloud-field" htmlFor="sync-create-device">
              <span className="cloud-field__label">这台设备的称呼</span>
              <input
                id="sync-create-device"
                className="cloud-input"
                type="text"
                value={deviceName}
                maxLength={24}
                autoComplete="off"
                onChange={(e) => {
                  setFormError(null);
                  setDeviceName(e.target.value);
                }}
              />
              <span className="cloud-field__hint">家人会在「成员与设备」里看到它，比如「妈妈的 iPhone」。</span>
            </label>
            {formError && (
              <p className="form-note form-note--error" role="alert">
                {formError}
              </p>
            )}
          </form>
          <p className="about-block__small">
            创建后会把家庭密钥显示给你一次，用来在所有设备都丢失时找回数据。请提前准备好纸笔或密码管理器。
          </p>
        </div>
        <footer className="sheet__foot sheet__foot--row">
          <button type="button" className="btn btn--ghost" onClick={() => setSub('main')} disabled={busy}>
            返回
          </button>
          <button type="submit" form="sync-create-form" className="btn btn--primary" disabled={busy}>
            {busy ? '正在创建…' : '创建并开始同步'}
          </button>
        </footer>
      </Sheet>
    );
  }

  /* ---------- join ---------- */
  if (sub === 'join') {
    return (
      <Sheet labelledBy="sync-join-title" closeLabel="关掉家庭同步" onClose={onClose} className="sheet--sync">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="sync-join-title" className="sheet__title">
              加入家庭
            </h2>
            <p className="sheet__lede">输入家人给你的 6 位数字配对码。配对码只在这台设备上用来解开家庭密钥，服务器看不到它本身。</p>
          </header>
          <form id="sync-join-form" className="sync-form" onSubmit={submitJoin} noValidate>
            <label className="cloud-field" htmlFor="sync-join-code">
              <span className="cloud-field__label">6 位配对码</span>
              <input
                id="sync-join-code"
                className="cloud-input sync-code-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="6 位数字"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                value={joinCode}
                onChange={(e) => {
                  setFormError(null);
                  setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                }}
              />
              <span className="cloud-field__hint">配对码 10 分钟内有效，且只能使用一次。</span>
            </label>
            <label className="cloud-field" htmlFor="sync-join-device">
              <span className="cloud-field__label">这台设备的称呼</span>
              <input
                id="sync-join-device"
                className="cloud-input"
                type="text"
                value={deviceName}
                maxLength={24}
                autoComplete="off"
                onChange={(e) => {
                  setFormError(null);
                  setDeviceName(e.target.value);
                }}
              />
            </label>
            {formError && (
              <p className="form-note form-note--error" role="alert">
                {formError}
              </p>
            )}
          </form>
          <p className="about-block__small">加入后会在这台设备上新增一个家庭空间，原来的本机档案不受影响，随时可以切换回去。</p>
        </div>
        <footer className="sheet__foot sheet__foot--row">
          <button type="button" className="btn btn--ghost" onClick={() => setSub('main')} disabled={busy}>
            返回
          </button>
          <button type="submit" form="sync-join-form" className="btn btn--primary" disabled={busy}>
            {busy ? '正在加入…' : '加入家庭'}
          </button>
        </footer>
      </Sheet>
    );
  }

  /* ---------- recovery code after creating ---------- */
  if (sub === 'recovery') {
    const fk = api.session ? (api.session.keys[String(api.session.keyEpoch)] ?? Object.values(api.session.keys).sort().pop()) : undefined;
    const code = fk ? formatRecoveryCode(fk) : '';
    return (
      <Sheet labelledBy="sync-recovery-title" closeLabel="关掉恢复码" onClose={onClose} className="sheet--sync">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="sync-recovery-title" className="sheet__title">
              保存好恢复码
            </h2>
            <p className="sheet__lede">
              这是解开家庭数据的唯一钥匙。服务器上没有它，我们也帮不了你找回；如果所有设备都丢了，只能靠它。
            </p>
          </header>
          <div className="sync-code" role="group" aria-label="家庭恢复码">
            <code ref={codeRef}>{code || '正在生成…'}</code>
          </div>
          <button type="button" className="btn btn--outline btn--block" onClick={() => void copy('code', code, codeRef.current)} disabled={!code}>
            {copied === 'code' ? '已复制' : '复制恢复码'}
          </button>
          {notices && (
            <p className={`sync-flash${noticeWarn ? ' sync-flash--warn' : ''}`} role="status" aria-live="polite">
              {!noticeWarn && <CheckIcon size={16} />}
              {notices}
            </p>
          )}
          <p className="about-block__small sync-warn">
            不要截图发到群里，也不要和配对码放在一起。建议抄在纸上，或存进密码管理器。以后在「家庭同步」里可以再次查看。
          </p>
        </div>
        <footer className="sheet__foot">
          <button type="button" className="btn btn--primary btn--block" onClick={onClose}>
            我已保存，开始使用
          </button>
        </footer>
      </Sheet>
    );
  }

  /* ---------- local space: intro + space list ---------- */
  if (!isFamily) {
    const otherSpaces = api.spaces.filter((s) => s.kind === 'family');
    return (
      <Sheet labelledBy="sync-title" closeLabel="关掉家庭同步" onClose={onClose} className="sheet--sync">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="sync-title" className="sheet__title">
              家庭同步
            </h2>
            <p className="sheet__lede">现在这份档案只保存在这台设备上。创建一个家庭，就能和另一位家长一起记录同一个宝宝。</p>
          </header>

          <ul className="sync-points">
            <li>
              <strong>端到端加密</strong>
              <span>数据在本机加密后才上传，云端和服务器只保存密文，看不到宝宝的名字和测量值。</span>
            </li>
            <li>
              <strong>多家长、多设备</strong>
              <span>用 6 位配对码加入同一个家庭；每台设备单独授权，可以随时移除。</span>
            </li>
            <li>
              <strong>离线照常记</strong>
              <span>先写进本机 IndexedDB，联网后自动增量同步；两个家长改同一条时以较新的为准，旧版本保留在历史里。</span>
            </li>
          </ul>

          {otherSpaces.length > 0 && (
            <section className="sync-section" aria-labelledby="sync-spaces-title">
              <h3 id="sync-spaces-title" className="sync-section__title">
                已加入的家庭
              </h3>
              <ul className="sync-space-list">
                {api.spaces.map((s) => (
                  <li key={s.id}>
                    <button type="button" className={`sync-space${s.active ? ' is-active' : ''}`} onClick={() => void switchTo(s.id)} disabled={busy || s.active}>
                      <span className="sync-space__icon" aria-hidden="true">
                        <CloudIcon size={18} />
                      </span>
                      <span className="sync-space__name">{s.name}</span>
                      <span className="sync-space__tag">{s.active ? '当前' : s.kind === 'local' ? '本机' : '切换'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="sync-actions">
            <button type="button" className="btn btn--primary btn--block" onClick={() => setSub('create')}>
              创建家庭
            </button>
            <button type="button" className="btn btn--outline btn--block" onClick={() => setSub('join')}>
              用配对码加入
            </button>
          </div>
          <p className="about-block__small">不想开家庭也可以用：数据只留在本机，也可以在「档案与设置」里导出 JSON 或 CSV 手动备份。</p>
        </div>
      </Sheet>
    );
  }

  /* ---------- family space ---------- */
  const status = statusLine(api);
  const session = api.session;
  const devices = api.family?.devices ?? [];
  const members = api.family?.members ?? [];
  const ownerMemberIds = new Set(members.filter((m) => m.role === 'owner').map((m) => m.id));
  const fk = session ? (session.keys[String(session.keyEpoch)] ?? Object.values(session.keys).sort().pop()) : undefined;
  const pendingError = api.phase === 'error' && api.error ? api.error : null;
  const isOwner = session?.role === 'owner';
  const activeDevices = devices.filter((d) => d.status === 'active');

  return (
    <Sheet labelledBy="sync-title" closeLabel="关掉家庭同步" onClose={onClose} className="sheet--sync">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="sync-title" className="sheet__title">
            {api.familyName ?? '家庭同步'}
          </h2>
          <p className="sheet__lede">这份档案正在家庭里同步。数据在本机加密后才上传，服务器只保存密文。</p>
        </header>

        <section className={`sync-status sync-status--${status.tone}`} aria-live="polite">
          <span className="sync-status__dot" aria-hidden="true" />
          <div className="sync-status__text">
            <strong>{status.text}</strong>
            <small>
              {api.family ? `${activeDevices.length} 台设备 · 端到端加密` : '正在读取家庭信息…'}
              {api.pendingCount > 0 && api.phase !== 'syncing' ? ` · 待同步 ${api.pendingCount} 条` : ''}
            </small>
          </div>
          <button type="button" className="sync-status__btn" onClick={() => void runSyncNow()} disabled={busy || api.phase === 'syncing' || api.phase === 'revoked'}>
            {api.phase === 'syncing' ? '同步中' : '立即同步'}
          </button>
        </section>
        {api.phase === 'revoked' && (
          <p className="about-block__small sync-warn">这台设备的同步凭证已经失效。本机已有的记录仍然可以查看和导出；可以在下方离开家庭，或让家人重新生成配对码后再加入一次。</p>
        )}
        {pendingError && api.phase !== 'revoked' && (
          <p className="form-note form-note--error" role="alert">
            {pendingError}
          </p>
        )}
        {notices && (
          <p className={`sync-flash${noticeWarn ? ' sync-flash--warn' : ''}`} role="status" aria-live="polite">
            {!noticeWarn && <CheckIcon size={16} />}
            {notices}
          </p>
        )}

        <section className="sync-section" aria-labelledby="sync-invite-title">
          <h3 id="sync-invite-title" className="sync-section__title">
            邀请家人
          </h3>
          <p className="sync-section__desc">配对码里加密带着家庭密钥，只在对方设备上解开，服务器看不到。配对码 10 分钟内有效，只能用一次。</p>
          <div className="sync-btn-row">
            <button type="button" className="btn btn--outline" onClick={() => void makeInvite('parent')} disabled={busy || api.phase === 'revoked'}>
              邀请另一位家长
            </button>
            <button type="button" className="btn btn--outline" onClick={() => void makeInvite('device')} disabled={busy || api.phase === 'revoked'}>
              添加我的另一台设备
            </button>
          </div>
          {api.invite && (
            <div className="sync-invite" role="group" aria-label="配对码">
              <span className="cloud-field__label">
                {api.invite.kind === 'parent' ? '发给另一位家长的配对码' : '在这台新设备上输入的配对码'}
              </span>
              <div className="sync-code sync-code--pair">
                <code id="sync-invite-code" ref={pairRef}>
                  {formatPairingCode(api.invite.code)}
                </code>
              </div>
              <div className="sync-btn-row">
                <button type="button" className="btn btn--primary" onClick={() => void copy('invite', api.invite!.code, pairRef.current)}>
                  {copied === 'invite' ? '已复制' : '复制配对码'}
                </button>
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => {
                      void navigator
                        .share({
                          title: `${APP_NAME} · 家庭配对码`,
                          text: `在小芽日记里点「加入家庭」，输入配对码 ${formatPairingCode(api.invite!.code)}（10 分钟内有效）。`,
                        })
                        .catch(() => undefined);
                    }}
                  >
                    分享…
                  </button>
                )}
                <button type="button" className="btn btn--ghost" onClick={api.clearInvite}>
                  收起
                </button>
              </div>
              <p className="sync-invite__note">有效期到 {formatDateTimeCN(new Date(api.invite.expiresAt).toISOString())}。对方输入配对码加入后，会在下面的设备列表里出现。</p>
            </div>
          )}
        </section>

        <section className="sync-section" aria-labelledby="sync-devices-title">
          <h3 id="sync-devices-title" className="sync-section__title">
            成员与设备
          </h3>
          {devices.length === 0 ? (
            <p className="sync-section__desc">正在读取…</p>
          ) : (
            <ul className="sync-devices">
              {devices.map((d) => {
                const self = d.id === session?.deviceId;
                const mine = d.memberId === session?.memberId;
                const name = api.deviceNames[d.id] ?? '设备';
                const canRevoke = !self && d.status === 'active' && (isOwner || mine) && api.phase !== 'revoked';
                const confirming = confirm === 'revoke' && confirmDeviceId === d.id;
                return (
                  <li key={d.id} className={`sync-device${d.status === 'revoked' ? ' is-revoked' : ''}`}>
                    <div className="sync-device__row">
                      <span className="sync-device__avatar" aria-hidden="true">
                        {name.slice(0, 1)}
                      </span>
                      <span className="sync-device__body">
                        <span className="sync-device__name">
                          {name}
                          {self && <em className="sync-tag sync-tag--self">本机</em>}
                          {!self && mine && <em className="sync-tag">我的设备</em>}
                          {ownerMemberIds.has(d.memberId) && <em className="sync-tag">创建者</em>}
                          {d.status === 'revoked' && <em className="sync-tag sync-tag--off">已移除</em>}
                        </span>
                        <span className="sync-device__meta">
                          {d.status === 'revoked'
                            ? `已于 ${d.revokedAt ? formatDateTimeCN(new Date(d.revokedAt).toISOString()) : '之前'} 移除`
                            : d.lastSeenAt
                              ? `最近活跃 ${formatDateTimeCN(new Date(d.lastSeenAt).toISOString())}`
                              : '还没同步过'}
                        </span>
                      </span>
                      {canRevoke && !confirming && (
                        <button
                          type="button"
                          className="sync-device__remove"
                          onClick={() => {
                            setConfirm('revoke');
                            setConfirmDeviceId(d.id);
                          }}
                        >
                          移除
                        </button>
                      )}
                    </div>
                    {confirming && (
                      <div className="sync-confirm" role="alertdialog" aria-label={`移除 ${name}`}>
                        <p className="sync-confirm__title">移除「{name}」？</p>
                        <p className="sync-confirm__desc">移除后它不能再同步，也看不到之后的新数据；但它已经下载到本地的数据无法远程抹掉。</p>
                        <div className="sync-confirm__actions">
                          <button type="button" className="btn btn--ghost" onClick={() => setConfirm(null)} disabled={busy} autoFocus>
                            先留着
                          </button>
                          <button type="button" className="btn btn--danger" onClick={() => void confirmRevoke()} disabled={busy}>
                            {busy ? '正在移除…' : '确认移除'}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="sync-section__desc">每台设备单独授权。移除设备后，它无法再同步，也看不到之后的新数据；需要时随时可以生成新的配对码让它重新加入。</p>
        </section>

        <section className="sync-section" aria-labelledby="sync-recovery-title">
          <h3 id="sync-recovery-title" className="sync-section__title">
            恢复码
          </h3>
          <p className="sync-section__desc">所有设备都丢失时，用恢复码才能找回家庭数据。服务器上没有它。</p>
          {showCode ? (
            <>
              <div className="sync-code" role="group" aria-label="家庭恢复码">
                <code ref={codeRef}>{fk ? formatRecoveryCode(fk) : '这台设备缺少密钥'}</code>
              </div>
              <div className="sync-btn-row">
                <button type="button" className="btn btn--outline" onClick={() => void copy('code', fk ? formatRecoveryCode(fk) : '', codeRef.current)} disabled={!fk}>
                  {copied === 'code' ? '已复制' : '复制恢复码'}
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setShowCode(false)}>
                  隐藏
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="btn btn--outline" onClick={() => setShowCode(true)}>
              显示恢复码
            </button>
          )}
        </section>

        {api.spaces.length > 1 && (
          <section className="sync-section" aria-labelledby="sync-switch-title">
            <h3 id="sync-switch-title" className="sync-section__title">
              切换空间
            </h3>
            <ul className="sync-space-list">
              {api.spaces.map((s) => (
                <li key={s.id}>
                  <button type="button" className={`sync-space${s.active ? ' is-active' : ''}`} onClick={() => void switchTo(s.id)} disabled={busy || s.active}>
                    <span className="sync-space__icon" aria-hidden="true">
                      <CloudIcon size={18} />
                    </span>
                    <span className="sync-space__name">{s.name}</span>
                    <span className="sync-space__tag">{s.active ? '当前' : '切换'}</span>
                    {!s.active && <ChevronRightIcon size={16} className="sync-space__chevron" />}
                  </button>
                </li>
              ))}
            </ul>
            <p className="sync-section__desc">每个家庭和本机档案各有一份独立的数据，切换只影响这台设备正在看哪一份。</p>
          </section>
        )}

        {formError && (
          <p className="form-note form-note--error" role="alert">
            {formError}
          </p>
        )}

        <section className="sync-section sync-danger" aria-labelledby="sync-leave-title">
          <h3 id="sync-leave-title" className="sync-section__title">
            离开家庭
          </h3>
          {confirm === 'leave' || confirm === 'delete' ? (
            <div className="sync-confirm" role="alertdialog" aria-label="确认离开家庭">
              <p className="sync-confirm__title">{confirm === 'delete' ? '解散家庭并删除云端数据？' : '离开这个家庭？'}</p>
              <p className="sync-confirm__desc">
                {confirm === 'delete'
                  ? '服务器上这个家庭的密文、历史版本和所有设备的凭证都会被删除，其他家人的设备也会被移出。此操作无法撤销，各设备本机已有的数据不会被删除。'
                  : '这台设备会退出家庭并清除家庭密钥，本机已有的记录会留作本机档案（本机已有档案时保持原样）；其他家人的设备不受影响，家庭里的数据继续保留。'}
              </p>
              <div className="sync-confirm__actions">
                <button type="button" className="btn btn--ghost" onClick={() => setConfirm(null)} disabled={busy} autoFocus>
                  先留着
                </button>
                <button type="button" className="btn btn--danger" onClick={() => void confirmLeaveRun()} disabled={busy}>
                  {busy ? '正在处理…' : confirm === 'delete' ? '确认解散并删除' : '确认离开'}
                </button>
              </div>
            </div>
          ) : (
            <div className="sync-danger__links">
              {isOwner && (
                <button type="button" className="sync-danger__link sync-danger__link--delete" onClick={() => setConfirm('delete')}>
                  解散家庭并删除云端数据…
                </button>
              )}
              <button type="button" className="sync-danger__link" onClick={() => setConfirm('leave')}>
                {isOwner ? '只让这台设备离开家庭…' : '离开这个家庭…'}
              </button>
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
}
