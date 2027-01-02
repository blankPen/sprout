import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { formatAge } from '../lib/age';
import { APP_NAME, APP_REPO_URL } from '../lib/brand';
import type { Baby } from '../lib/storage';
import type { Sex } from '../lib/standards';
import type { FamilyApi } from '../hooks/useFamilySync';
import { BabyFields } from './BabyFields';
import { BrandMark } from './BrandMark';
import { CheckIcon, GithubIcon, StarIcon } from './Icons';
import { Sheet } from './Sheet';
import type { SaveResult } from './RecordSheet';

interface Props {
  baby: Baby;
  today: string;
  /** False while the starter placeholder profile is still untouched. */
  profileDone: boolean;
  family: FamilyApi;
  onSaveProfile: (patch: { name: string; gender: Sex; birthDate: string }) => SaveResult;
  onOpenFamily: (start: 'create' | 'join') => void;
  /** Leave the welcome screen and remember the choice on this device. */
  onDone: () => void;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matches = (q: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(q).matches : false);
  if (matches('(display-mode: standalone)') || matches('(display-mode: fullscreen)') || matches('(display-mode: minimal-ui)')) {
    return true;
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * First-run welcome page: a GitHub star entry plus three short steps — make a
 * baby profile, optionally start or join a family, and install the PWA.
 */
export function Welcome({ baby, today, profileDone, family, onSaveProfile, onOpenFamily, onDone }: Props) {
  const [installed, setInstalled] = useState<boolean>(() => detectStandalone());
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);

  const [profileOpen, setProfileOpen] = useState(false);
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Sex>('girls');
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      // Keep the browser's own banner away until the user taps our button.
      e.preventDefault();
      setInstallEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    const onMode = () => setInstalled(detectStandalone());
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    mq?.addEventListener?.('change', onMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', onMode);
    };
  }, []);

  async function installNow() {
    if (!installEvent || installing) return;
    const ev = installEvent;
    setInstallEvent(null);
    setInstalling(true);
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      /* the user can still install from the browser menu */
    } finally {
      setInstalling(false);
    }
  }

  function openProfile() {
    setName('');
    setGender('girls');
    setBirthDate('');
    setError(null);
    setProfileOpen(true);
  }

  function submitProfile(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('先告诉小芽日记，宝宝的小名叫什么吧。');
      return;
    }
    if (!birthDate) {
      setError('请选择宝宝的出生日期。');
      return;
    }
    const res = onSaveProfile({ name, gender, birthDate });
    if (!res.ok) {
      setError(res.message ?? '没有保存成功，请再试一次。');
      return;
    }
    setProfileOpen(false);
  }

  const inFamily = family.activeSpace !== 'local';
  const familyName = family.familyName ?? '家庭';
  const familyBusy = family.phase === 'syncing';

  return (
    <>
      <main id="main-content" className="welcome" tabIndex={-1}>
        <header className="welcome__hero">
          <div className="welcome__bar">
            <span className="welcome__brand">
              <BrandMark size={36} />
              <span className="welcome__brand-name">{APP_NAME}</span>
            </span>
            <a
              className="welcome__star"
              href={APP_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`在 GitHub 上给${APP_NAME}点 Star（在新窗口打开）`}
            >
              <GithubIcon size={15} />
              <span>Star on GitHub</span>
              <StarIcon size={13} fill="currentColor" />
            </a>
          </div>
          <h1 className="welcome__title">
            <span className="welcome__title-seg">把宝宝长大的每一厘米，</span>
            <span className="welcome__title-seg">记成一本小日记。</span>
          </h1>
          <p className="welcome__lede">身高、体重、头围，对照官方生长标准看百分位。数据先存在这台设备，也能和家人加密同步。</p>
        </header>

        <ol className="welcome-steps">
          <li className={`wcard${profileDone ? ' is-done' : ''}`}>
            <div className="wcard__head">
              <span className="wcard__num" aria-hidden="true">
                {profileDone ? <CheckIcon size={13} /> : 1}
              </span>
              <h2 className="wcard__title">创建宝宝档案</h2>
              {profileDone && <span className="wcard__badge">已完成</span>}
            </div>
            {profileDone ? (
              <p className="wcard__done">
                {baby.name} · {baby.gender === 'girls' ? '女宝宝' : '男宝宝'} · {formatAge(baby.birthDate, today)}
              </p>
            ) : (
              <>
                <p className="wcard__desc">填上小名、性别和出生日期，百分位和成长曲线马上就能看。</p>
                <button type="button" className="btn btn--primary wcard__cta" onClick={openProfile}>
                  填写宝宝档案
                </button>
              </>
            )}
          </li>

          <li className={`wcard${inFamily ? ' is-done' : ''}`}>
            <div className="wcard__head">
              <span className="wcard__num" aria-hidden="true">
                {inFamily ? <CheckIcon size={13} /> : 2}
              </span>
              <h2 className="wcard__title">
                和家人一起记录
                {!inFamily && <span className="wcard__opt">可选</span>}
              </h2>
              {inFamily && <span className="wcard__badge">已完成</span>}
            </div>
            {inFamily ? (
              <p className="wcard__done">
                已加入「{familyName}」· {familyBusy ? '正在同步…' : '端到端加密同步'}
              </p>
            ) : (
              <>
                <p className="wcard__desc">两位家长记同一个宝宝：数据在本机加密后才上传，服务器只保存密文。</p>
                <div className="wcard__actions">
                  <button type="button" className="btn btn--outline wcard__btn" onClick={() => onOpenFamily('create')}>
                    创建家庭
                  </button>
                  <button type="button" className="btn btn--outline wcard__btn" onClick={() => onOpenFamily('join')}>
                    加入家庭
                  </button>
                </div>
              </>
            )}
          </li>

          <li className={`wcard${installed ? ' is-done' : ''}`}>
            <div className="wcard__head">
              <span className="wcard__num" aria-hidden="true">
                {installed ? <CheckIcon size={13} /> : 3}
              </span>
              <h2 className="wcard__title">装到桌面，离线也能记</h2>
              {installed && <span className="wcard__badge">已安装</span>}
            </div>
            {installed ? (
              <p className="wcard__done">已安装到这台设备，从桌面图标打开就是独立的小应用。</p>
            ) : (
              <>
                <p className="wcard__desc">像 App 一样从桌面打开，没网也能记，联网后再同步。</p>
                {installEvent ? (
                  <button type="button" className="btn btn--outline wcard__btn wcard__btn--wide" onClick={() => void installNow()} disabled={installing}>
                    {installing ? '正在打开安装提示…' : '安装到桌面'}
                  </button>
                ) : (
                  <ul className="wcard__hints">
                    <li>
                      <strong>iPhone / iPad</strong>Safari 点「分享」→「添加到主屏幕」
                    </li>
                    <li>
                      <strong>安卓 / 电脑</strong>菜单或地址栏里的「安装应用」
                    </li>
                  </ul>
                )}
              </>
            )}
          </li>
        </ol>

        <footer className="welcome__foot">
          {profileDone ? (
            <button type="button" className="btn btn--primary btn--block" onClick={onDone}>
              开始记录
            </button>
          ) : (
            <button type="button" className="btn btn--ghost btn--block welcome__skip" onClick={onDone}>
              先随便看看，直接进入
            </button>
          )}
          <p className="welcome__fine">数据默认只保存在这台设备；之后可以在设置里随时导出备份或开启家庭同步。</p>
        </footer>
      </main>

      {profileOpen && (
        <Sheet labelledBy="welcome-profile-title" closeLabel="关掉创建档案" onClose={() => setProfileOpen(false)} className="sheet--settings">
          <div className="sheet__scroll">
            <header className="sheet__head">
              <h2 id="welcome-profile-title" className="sheet__title">
                创建宝宝档案
              </h2>
              <p className="sheet__lede">只用填小名、性别和出生日期；之后随时可以在设置里修改，也可以再添加其他宝宝。</p>
            </header>
            <form id="welcome-profile-form" className="profile-form" onSubmit={submitProfile} noValidate>
              <BabyFields
                idPrefix="welcome-baby"
                name={name}
                gender={gender}
                birthDate={birthDate}
                today={today}
                namePlaceholder="比如：小满"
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
          </div>
          <footer className="sheet__foot">
            <button type="submit" form="welcome-profile-form" className="btn btn--primary btn--block">
              保存，继续
            </button>
          </footer>
        </Sheet>
      )}
    </>
  );
}
