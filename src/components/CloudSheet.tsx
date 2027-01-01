import { useState } from 'react';
import type { FormEvent } from 'react';
import { formatDateTimeCN } from '../lib/age';
import {
  DEFAULT_PREFIX,
  buildCloudConfig,
} from '../lib/cloud';
import type { CloudBackupEntry, CloudConfig, CloudProvider } from '../lib/cloud';
import { S3Error } from '../lib/s3';
import type { GrowthLibrary } from '../lib/storage';
import type { CloudBackupApi } from '../hooks/useCloudBackup';
import type { SaveResult } from './RecordSheet';
import { Sheet } from './Sheet';
import { CheckIcon } from './Icons';

interface Props {
  api: CloudBackupApi;
  library: GrowthLibrary;
  onClose: () => void;
  onRestore: (entry: CloudBackupEntry) => SaveResult;
}

type View = 'status' | 'form' | 'restore';

const PROVIDERS: { value: CloudProvider; label: string }[] = [
  { value: 'tencent-cos', label: '腾讯云 COS' },
  { value: 's3', label: '其他 S3 兼容' },
];

const COS_REGIONS = ['ap-guangzhou', 'ap-shanghai', 'ap-beijing', 'ap-nanjing', 'ap-chengdu', 'ap-chongqing', 'ap-hongkong', 'ap-singapore'];

function describeError(e: unknown): string {
  if (e instanceof S3Error) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return '读取云端备份时出了点问题，请稍后再试。';
}

function countRecords(library: GrowthLibrary): number {
  return library.profiles.reduce((n, p) => n + p.records.length, 0);
}

export function CloudSheet({ api, library, onClose, onRestore }: Props) {
  const existing = api.config;
  const [view, setView] = useState<View>(existing ? 'status' : 'form');

  // form state
  const [provider, setProvider] = useState<CloudProvider>(existing?.provider ?? 'tencent-cos');
  const [region, setRegion] = useState(existing?.region ?? '');
  const [bucket, setBucket] = useState(existing?.bucket ?? '');
  const [accessKeyId, setAccessKeyId] = useState(existing?.accessKeyId ?? '');
  const [secretAccessKey, setSecretAccessKey] = useState(existing?.secretAccessKey ?? '');
  const [endpoint, setEndpoint] = useState(existing?.provider === 's3' ? existing.endpoint : '');
  const [pathStyle, setPathStyle] = useState(existing?.pathStyle ?? false);
  const [prefix, setPrefix] = useState(existing?.prefix ?? DEFAULT_PREFIX);
  const [autoBackup, setAutoBackup] = useState(existing?.autoBackup ?? true);
  const [deviceName, setDeviceName] = useState(api.device.name);
  const [showSecret, setShowSecret] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  // restore view state
  const [entries, setEntries] = useState<CloudBackupEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  function loadFormFrom(config: CloudConfig | null) {
    setProvider(config?.provider ?? 'tencent-cos');
    setRegion(config?.region ?? '');
    setBucket(config?.bucket ?? '');
    setAccessKeyId(config?.accessKeyId ?? '');
    setSecretAccessKey(config?.secretAccessKey ?? '');
    setEndpoint(config?.provider === 's3' ? config.endpoint : '');
    setPathStyle(config?.pathStyle ?? false);
    setPrefix(config?.prefix ?? DEFAULT_PREFIX);
    setAutoBackup(config?.autoBackup ?? true);
    setDeviceName(api.device.name);
    setShowSecret(false);
    setFormError(null);
  }

  function submitForm(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const built = buildCloudConfig({
      provider,
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
      endpoint,
      pathStyle,
      prefix,
      autoBackup,
    });
    if (!built.ok) {
      setFormError(built.message);
      return;
    }
    const name = deviceName.trim();
    if (name && name !== api.device.name) api.renameDevice(name);
    api.saveConfig(built.config);
    setConfirmDisconnect(false);
    setView('status');
  }

  async function runBackupNow() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      await api.backupNow();
    } finally {
      setBackupBusy(false);
    }
  }

  async function openRestore() {
    setView('restore');
    setEntries(null);
    setLoadError(null);
    setSelectedKey(null);
    setRestoreError(null);
    setLoadingList(true);
    try {
      const list = await api.listBackups();
      setEntries(list);
    } catch (e) {
      setLoadError(describeError(e));
    } finally {
      setLoadingList(false);
    }
  }

  /* ---------- form view (not configured, or editing) ---------- */
  if (view === 'form' && !existing) {
    return (
      <Sheet labelledBy="cloud-form-title" closeLabel="关掉云备份设置" onClose={onClose} className="sheet--cloud">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="cloud-form-title" className="sheet__title">
              开启云备份
            </h2>
            <p className="sheet__lede">记录先存在这台设备上，再自动备份一份到你的对象存储。换手机时填同一组配置，就能从云端恢复。</p>
          </header>
          {renderForm()}
        </div>
        <footer className="sheet__foot">
          <button type="submit" form="cloud-form" className="btn btn--primary btn--block">
            保存并开启
          </button>
        </footer>
      </Sheet>
    );
  }

  if (view === 'form') {
    return (
      <Sheet labelledBy="cloud-form-title" closeLabel="关掉云备份设置" onClose={onClose} className="sheet--cloud">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="cloud-form-title" className="sheet__title">
              修改云备份配置
            </h2>
            <p className="sheet__lede">换了存储桶或目录后，会从新的位置重新开始备份；原来位置里的云备份不会被删除。</p>
          </header>
          {renderForm()}
        </div>
        <footer className="sheet__foot sheet__foot--row">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              loadFormFrom(api.config);
              setView('status');
            }}
          >
            取消
          </button>
          <button type="submit" form="cloud-form" className="btn btn--primary">
            保存配置
          </button>
        </footer>
      </Sheet>
    );
  }

  /* ---------- restore view ---------- */
  if (view === 'restore') {
    const localProfiles = library.profiles.length;
    const localRecords = countRecords(library);
    return (
      <Sheet labelledBy="cloud-restore-title" closeLabel="关掉从云端恢复" onClose={onClose} className="sheet--cloud">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="cloud-restore-title" className="sheet__title">
              从云端恢复
            </h2>
            <p className="sheet__lede">下面是这组配置能看到的云端备份，新的排在前面。恢复会用云端的内容覆盖这台设备上现有的全部档案和记录。</p>
          </header>

          {loadingList && (
            <div className="cloud-state" role="status">
              <span className="cloud-spinner" aria-hidden="true" />
              <p>正在查看云端备份…</p>
            </div>
          )}

          {!loadingList && loadError && (
            <div className="cloud-state cloud-state--error" role="alert">
              <p className="cloud-state__title">没能读取云端备份</p>
              <p>{loadError}</p>
              <button type="button" className="btn btn--outline" onClick={() => void openRestore()}>
                再试一次
              </button>
            </div>
          )}

          {!loadingList && !loadError && entries && entries.length === 0 && (
            <div className="cloud-state">
              <p className="cloud-state__title">云端还没有备份</p>
              <p>在这台设备上点一次「立即备份」，就会出现在这里。</p>
              <button type="button" className="btn btn--outline" onClick={() => setView('status')}>
                返回云备份
              </button>
            </div>
          )}

          {!loadingList && !loadError && entries && entries.length > 0 && (
            <ul className="restore-list">
              {entries.map((entry) => {
                const isSelected = selectedKey === entry.key;
                const mine = entry.deviceId === api.device.id;
                return (
                  <li key={entry.key} className={`restore-card${isSelected ? ' is-selected' : ''}`}>
                    <div className="restore-card__top">
                      <div>
                        <p className="restore-card__device">
                          {entry.deviceName}
                          {mine && <span className="restore-card__tag">本机</span>}
                        </p>
                        <p className="restore-card__time">{formatDateTimeCN(entry.exportedAt)} 备份</p>
                      </div>
                      <p className="restore-card__count">
                        {entry.profileCount} 个档案 · {entry.recordCount} 条记录
                      </p>
                    </div>
                    <p className="restore-card__profiles">
                      {entry.profiles.map((p) => `${p.name}（${p.recordCount} 条）`).join(' · ')}
                    </p>
                    {!isSelected ? (
                      <button
                        type="button"
                        className="btn btn--outline restore-card__btn"
                        onClick={() => {
                          setSelectedKey(entry.key);
                          setRestoreError(null);
                        }}
                      >
                        恢复这份备份
                      </button>
                    ) : (
                      <div className="restore-confirm">
                        <p className="restore-confirm__warning">
                          恢复后，这台设备上现在的 {localProfiles} 个档案、{localRecords} 条记录会被替换成 {entry.profileCount} 个档案、
                          {entry.recordCount} 条记录，而且不能撤销。
                        </p>
                        {restoreError && (
                          <p className="form-note form-note--error" role="alert">
                            {restoreError}
                          </p>
                        )}
                        <div className="restore-confirm__actions">
                          <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => {
                              setSelectedKey(null);
                              setRestoreError(null);
                            }}
                          >
                            再想想
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={() => {
                              const result = onRestore(entry);
                              if (!result.ok) setRestoreError(result.message ?? '恢复没有成功，请再试一次。');
                            }}
                          >
                            确认恢复
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <footer className="sheet__foot">
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => {
              setSelectedKey(null);
              setRestoreError(null);
              setView('status');
            }}
          >
            返回云备份
          </button>
        </footer>
      </Sheet>
    );
  }

  /* ---------- status view (configured) ---------- */
  const cfg = existing!;
  const busy = api.phase === 'backing-up' || backupBusy;
  let tone: 'ok' | 'busy' | 'warn' | 'error' = 'ok';
  let title = '';
  let detail = '';
  if (api.phase === 'backing-up' || backupBusy) {
    tone = 'busy';
    title = '正在备份到云端…';
    detail = '把最新的档案上传到你的存储桶，马上就好。';
  } else if (api.phase === 'error') {
    tone = 'error';
    title = '备份没有完成';
    detail = `${api.error ?? '请稍后再试。'} 可以点「立即备份」重试。`;
  } else if (api.dirty && cfg.autoBackup) {
    tone = 'busy';
    title = '有改动，稍后自动备份';
    detail = '停手一两秒后会自动上传，不用手动点。';
  } else if (api.dirty) {
    tone = 'warn';
    title = '有改动还没有备份';
    detail = '自动备份已关闭。点「立即备份」把现在的档案传上去。';
  } else if (cfg.autoBackup) {
    tone = 'ok';
    title = '自动备份已开启';
    detail = api.meta.lastBackedUpAt
      ? `最近备份在 ${formatDateTimeCN(api.meta.lastBackedUpAt)}，之后每次改动都会自动上传。`
      : '之后的改动会自动上传到云端。';
  } else {
    tone = 'ok';
    title = '已备份';
    detail = api.meta.lastBackedUpAt
      ? `最近备份在 ${formatDateTimeCN(api.meta.lastBackedUpAt)}。自动备份已关闭，改动后请手动备份。`
      : '自动备份已关闭，改动后请手动备份。';
  }

  return (
    <Sheet labelledBy="cloud-status-title" closeLabel="关掉云备份" onClose={onClose} className="sheet--cloud">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="cloud-status-title" className="sheet__title">
            云备份
          </h2>
          <p className="sheet__lede">本地优先：记录总是先写进这台设备，再在后台备份到你的对象存储。</p>
        </header>

        <section className={`cloud-status cloud-status--${tone}`} aria-live="polite">
          <span className="cloud-status__icon" aria-hidden="true">
            {tone === 'ok' ? <CheckIcon size={17} /> : <span className={`cloud-dot cloud-dot--${tone}`} />}
          </span>
          <div>
            <p className="cloud-status__title">{title}</p>
            <p className="cloud-status__detail">{detail}</p>
          </div>
        </section>

        <dl className="cloud-facts">
          <div>
            <dt>服务商</dt>
            <dd>{cfg.provider === 'tencent-cos' ? '腾讯云 COS' : 'S3 兼容存储'}</dd>
          </div>
          <div>
            <dt>存储桶</dt>
            <dd>{cfg.bucket}</dd>
          </div>
          {cfg.provider === 'tencent-cos' ? (
            <div>
              <dt>地域</dt>
              <dd>{cfg.region}</dd>
            </div>
          ) : (
            <div>
              <dt>Endpoint</dt>
              <dd>{cfg.endpoint.replace(/^https?:\/\//, '')}</dd>
            </div>
          )}
          <div>
            <dt>备份目录</dt>
            <dd>{cfg.prefix}/</dd>
          </div>
          <div>
            <dt>这台设备</dt>
            <dd>
              {api.device.name}
              <span className="cloud-facts__note">只写入自己的子目录，不会覆盖别的设备</span>
            </dd>
          </div>
        </dl>

        <div className="cloud-actions">
          <button type="button" className="btn btn--primary btn--block" onClick={() => void runBackupNow()} disabled={busy}>
            {busy ? '正在备份…' : '立即备份'}
          </button>
          <div className="cloud-actions__row">
            <button type="button" className="btn btn--outline" onClick={() => void openRestore()} disabled={busy}>
              从云端恢复
            </button>
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => {
                loadFormFrom(cfg);
                setView('form');
              }}
              disabled={busy}
            >
              修改配置
            </button>
          </div>

          {confirmDisconnect ? (
            <div className="cloud-disconnect">
              <p>关闭后这台设备不再自动备份，云端已有的备份不会被删除；之后随时可以重新填配置接上。</p>
              <div className="cloud-disconnect__actions">
                <button type="button" className="btn btn--ghost" onClick={() => setConfirmDisconnect(false)}>
                  先留着
                </button>
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={() => {
                    api.saveConfig(null);
                    setConfirmDisconnect(false);
                    loadFormFrom(null);
                    setView('form');
                  }}
                >
                  确认关闭
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="cloud-text-btn"
              onClick={() => setConfirmDisconnect(true)}
              disabled={busy}
            >
              断开这台设备的云备份
            </button>
          )}
        </div>

        <p className="cloud-footnote">
          备份里只有宝宝档案和测量记录，不包含密钥。密钥只保存在这台设备的浏览器里，清除网站数据或换设备后需要重新填写。
        </p>
      </div>
    </Sheet>
  );

  function renderForm() {
    const isCos = provider === 'tencent-cos';
    return (
      <form id="cloud-form" className="cloud-form" onSubmit={submitForm} noValidate>
        <div className="cloud-field">
          <span className="cloud-field__label">服务商</span>
          <div className="sex-picker" role="radiogroup" aria-label="对象存储服务商">
            {PROVIDERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={provider === opt.value}
                className={`sex-option${provider === opt.value ? ' is-active' : ''}`}
                onClick={() => {
                  setFormError(null);
                  setProvider(opt.value);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="cloud-field" htmlFor="cloud-region">
          <span className="cloud-field__label">{isCos ? '地域（Region）' : '地域（Region）'}</span>
          <input
            id="cloud-region"
            className="cloud-input"
            type="text"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            list={isCos ? 'cloud-region-list' : undefined}
            value={region}
            placeholder={isCos ? 'ap-guangzhou' : 'us-east-1'}
            onChange={(e) => {
              setFormError(null);
              setRegion(e.target.value);
            }}
          />
          {isCos && (
            <datalist id="cloud-region-list">
              {COS_REGIONS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          )}
          <small className="cloud-field__hint">
            {isCos ? '存储桶所在的地域，在腾讯云 COS 控制台的存储桶概览里可以看到，例如 ap-guangzhou、ap-shanghai。' : '存储桶所在的 Region，需要和 Endpoint 对应。'}
          </small>
        </label>

        {!isCos && (
          <>
            <label className="cloud-field" htmlFor="cloud-endpoint">
              <span className="cloud-field__label">Endpoint</span>
              <input
                id="cloud-endpoint"
                className="cloud-input"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={endpoint}
                placeholder="https://s3.us-east-1.amazonaws.com"
                onChange={(e) => {
                  setFormError(null);
                  setEndpoint(e.target.value);
                }}
              />
              <small className="cloud-field__hint">S3 兼容服务的访问地址，例如 AWS S3、Cloudflare R2、MinIO。</small>
            </label>
            <label className="cloud-toggle cloud-toggle--inline" htmlFor="cloud-path-style">
              <input
                id="cloud-path-style"
                type="checkbox"
                checked={pathStyle}
                onChange={(e) => setPathStyle(e.target.checked)}
              />
              <span>
                <strong>使用 Path-style 地址</strong>
                <small>部分自建 S3 服务需要；AWS S3、R2 一般不需要勾选。</small>
              </span>
            </label>
          </>
        )}

        <label className="cloud-field" htmlFor="cloud-bucket">
          <span className="cloud-field__label">存储桶（Bucket）</span>
          <input
            id="cloud-bucket"
            className="cloud-input"
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={bucket}
            placeholder={isCos ? 'examplebucket-1250000000' : 'my-growth-backup'}
            onChange={(e) => {
              setFormError(null);
              setBucket(e.target.value);
            }}
          />
          {isCos && <small className="cloud-field__hint">COS 的存储桶名称要带 APPID 后缀，例如 examplebucket-1250000000。</small>}
        </label>

        <label className="cloud-field" htmlFor="cloud-key-id">
          <span className="cloud-field__label">{isCos ? 'SecretId（访问密钥 ID）' : 'Access Key ID'}</span>
          <input
            id="cloud-key-id"
            className="cloud-input"
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            value={accessKeyId}
            placeholder={isCos ? 'AKID…' : 'Access Key ID'}
            onChange={(e) => {
              setFormError(null);
              setAccessKeyId(e.target.value);
            }}
          />
        </label>

        <div className="cloud-field">
          <label className="cloud-field__label" htmlFor="cloud-key-secret">
            {isCos ? 'SecretKey' : 'Secret Access Key'}
          </label>
          <div className="cloud-secret">
            <input
              id="cloud-key-secret"
              className="cloud-input"
              type={showSecret ? 'text' : 'password'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="new-password"
              value={secretAccessKey}
              placeholder={isCos ? '腾讯云 SecretKey' : 'Secret Access Key'}
              onChange={(e) => {
                setFormError(null);
                setSecretAccessKey(e.target.value);
              }}
            />
            <button
              type="button"
              className="cloud-secret__toggle"
              aria-label={showSecret ? '隐藏密钥' : '显示密钥'}
              aria-pressed={showSecret}
              onClick={() => setShowSecret((v) => !v)}
            >
              {showSecret ? '隐藏' : '显示'}
            </button>
          </div>
        </div>

        <label className="cloud-field" htmlFor="cloud-prefix">
          <span className="cloud-field__label">备份目录（前缀）</span>
          <input
            id="cloud-prefix"
            className="cloud-input"
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={prefix}
            placeholder={DEFAULT_PREFIX}
            onChange={(e) => {
              setFormError(null);
              setPrefix(e.target.value);
            }}
          />
          <small className="cloud-field__hint">同一个存储桶可以用不同目录分开放，默认是 {DEFAULT_PREFIX}。</small>
        </label>

        <label className="cloud-field" htmlFor="cloud-device-name">
          <span className="cloud-field__label">这台设备的名字</span>
          <input
            id="cloud-device-name"
            className="cloud-input"
            type="text"
            maxLength={24}
            value={deviceName}
            placeholder="例如 爸爸的手机"
            onChange={(e) => setDeviceName(e.target.value)}
          />
          <small className="cloud-field__hint">恢复备份时会显示这个名字，方便认出是哪台设备传的。</small>
        </label>

        <div className="cloud-field">
          <button
            type="button"
            role="switch"
            aria-checked={autoBackup}
            className={`cloud-switch${autoBackup ? ' is-on' : ''}`}
            onClick={() => setAutoBackup((v) => !v)}
          >
            <span className="cloud-switch__track" aria-hidden="true">
              <span className="cloud-switch__thumb" />
            </span>
            <span className="cloud-switch__text">
              <strong>改动后自动备份</strong>
              <small>每次记录、编辑或删除后，停手约一两秒自动上传；失败会自动重试。</small>
            </span>
          </button>
        </div>

        <div className="cloud-security">
          <p>
            <strong>密钥只留在这台设备。</strong>它保存在浏览器本地，不会写进备份文件，也不会随导出泄露。建议在腾讯云访问管理里新建一个子账号，只授予这一个存储桶的读取、写入、列举和删除权限，不要填主账号密钥。
          </p>
        </div>

        {formError && (
          <p className="form-note form-note--error" role="alert">
            {formError}
          </p>
        )}

        <details className="cloud-help">
          <summary>存储桶需要怎么配置？</summary>
          <div className="cloud-help__body">
            <p>
              <strong>1. 跨域访问（CORS）</strong>：在 COS 控制台进入存储桶 →「安全管理」→「跨域访问 CORS 设置」，新增一条规则：来源填这个网页的地址（或先填 <code>*</code>），操作勾选 GET、PUT、DELETE、HEAD，Allow-Headers 填 <code>*</code>，Expose-Headers 填 <code>ETag</code>。没有这条规则，浏览器会拦截上传。
            </p>
            <p>
              <strong>2. 子账号权限</strong>：给子账号授予该存储桶的 <code>GetObject</code>、<code>PutObject</code>、<code>DeleteObject</code> 和 <code>GetBucket</code>（列举）权限即可，资源范围可以限定到 <code>{prefix}/</code> 目录。
            </p>
            <p>
              <strong>3. 保持存储桶私有。</strong>备份文件没有额外加密，请不要把存储桶设为公有读；备份里是宝宝档案和测量记录。当前网页地址是 <code>{typeof location !== 'undefined' ? location.origin : ''}</code>。
            </p>
          </div>
        </details>
      </form>
    );
  }
}
