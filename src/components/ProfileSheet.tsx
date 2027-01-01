import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Sex } from '../lib/standards';
import { formatAge } from '../lib/age';
import type { GrowthLibrary, ProfileInput } from '../lib/storage';
import type { SaveResult } from './RecordSheet';
import { Sheet } from './Sheet';
import { BabyFields } from './BabyFields';
import { ChevronRightIcon, CloudIcon, PlusIcon } from './Icons';

interface Props {
  library: GrowthLibrary;
  today: string;
  cloudSummary: string;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onCreate: (input: ProfileInput) => SaveResult;
  onEditCurrent: () => void;
  onOpenCloud: () => void;
}

/** Quick profile switcher and creator, opened from the baby's name in the top bar. */
export function ProfileSheet({ library, today, cloudSummary, onClose, onSwitch, onCreate, onEditCurrent, onOpenCloud }: Props) {
  const [mode, setMode] = useState<'list' | 'create'>('list');
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Sex>('girls');
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const result = onCreate({ name, gender, birthDate });
    if (!result.ok) setError(result.message ?? '没有保存成功，请再试一次。');
  }

  function resetAndList() {
    setMode('list');
    setName('');
    setGender('girls');
    setBirthDate('');
    setError(null);
  }

  if (mode === 'create') {
    return (
      <Sheet labelledBy="new-profile-title" closeLabel="关掉新建档案" onClose={onClose} className="sheet--profile">
        <div className="sheet__scroll">
          <header className="sheet__head">
            <h2 id="new-profile-title" className="sheet__title">
              新建宝宝档案
            </h2>
            <p className="sheet__lede">给另一个宝宝开一份独立的记录。建好后会切换到新档案，随时可以在顶部名字那里换回来。</p>
          </header>
          <form id="new-profile-form" className="profile-form profile-form--create" onSubmit={submit} noValidate>
            <BabyFields
              idPrefix="new-baby"
              name={name}
              gender={gender}
              birthDate={birthDate}
              today={today}
              namePlaceholder="宝宝的小名"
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
        <footer className="sheet__foot sheet__foot--row">
          <button type="button" className="btn btn--ghost" onClick={resetAndList}>
            返回
          </button>
          <button type="submit" form="new-profile-form" className="btn btn--primary">
            建好并切换
          </button>
        </footer>
      </Sheet>
    );
  }

  return (
    <Sheet labelledBy="profiles-title" closeLabel="关掉宝宝档案" onClose={onClose} className="sheet--profiles">
      <div className="sheet__scroll">
        <header className="sheet__head">
          <h2 id="profiles-title" className="sheet__title">
            宝宝档案
          </h2>
          <p className="sheet__lede">一台设备可以放好几个宝宝，点一下切换到正在看的那一份。每份记录分开保存、互不影响。</p>
        </header>

        <ul className="profile-list">
          {library.profiles.map((profile) => {
            const b = profile.baby;
            const active = b.id === library.activeProfileId;
            return (
              <li key={b.id}>
                <button
                  type="button"
                  className={`profile-card${active ? ' is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  aria-label={`切换到${b.name}的档案，${b.gender === 'girls' ? '女宝宝' : '男宝宝'}，${formatAge(b.birthDate, today)}，${profile.records.length} 条记录${active ? '，当前正在查看' : ''}`}
                  onClick={() => onSwitch(b.id)}
                >
                  <span className="profile-card__avatar" aria-hidden="true">
                    {b.name.slice(0, 1)}
                  </span>
                  <span className="profile-card__body">
                    <span className="profile-card__name">{b.name}</span>
                    <span className="profile-card__meta">
                      {b.gender === 'girls' ? '女宝宝' : '男宝宝'} · {formatAge(b.birthDate, today)} · {profile.records.length} 条记录
                    </span>
                  </span>
                  {active ? (
                    <span className="profile-card__tag">正在看</span>
                  ) : (
                    <ChevronRightIcon size={18} className="profile-card__chevron" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="profile-actions">
          <button type="button" className="btn btn--outline btn--block" onClick={() => setMode('create')}>
            <PlusIcon size={18} />
            新建宝宝档案
          </button>
          <button
            type="button"
            className="profile-link"
            onClick={() => {
              onEditCurrent();
            }}
          >
            编辑正在看的档案、删除档案
          </button>
        </div>

        <button
          type="button"
          className="cloud-entry"
          onClick={() => {
            onOpenCloud();
          }}
        >
          <span className="cloud-entry__icon" aria-hidden="true">
            <CloudIcon size={22} />
          </span>
          <span className="cloud-entry__text">
            <strong>云备份</strong>
            <small>{cloudSummary}</small>
          </span>
          <ChevronRightIcon size={18} className="cloud-entry__chevron" />
        </button>
      </div>
    </Sheet>
  );
}
