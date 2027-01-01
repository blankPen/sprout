import type { Sex } from '../lib/standards';

interface Props {
  idPrefix: string;
  name: string;
  gender: Sex;
  birthDate: string;
  today: string;
  onName: (v: string) => void;
  onGender: (v: Sex) => void;
  onBirthDate: (v: string) => void;
  namePlaceholder?: string;
}

const SEX_OPTIONS: { value: Sex; label: string }[] = [
  { value: 'girls', label: '女宝宝' },
  { value: 'boys', label: '男宝宝' },
];

/** Shared name / sex / birth date fields used by both editing and creating a profile. */
export function BabyFields({ idPrefix, name, gender, birthDate, today, onName, onGender, onBirthDate, namePlaceholder }: Props) {
  const nameId = `${idPrefix}-name`;
  const birthId = `${idPrefix}-birth`;
  const sexLabelId = `${idPrefix}-sex-label`;
  return (
    <>
      <div className="profile-row">
        <label htmlFor={nameId} className="profile-row__label">
          小名
        </label>
        <input
          id={nameId}
          className="profile-row__input"
          type="text"
          value={name}
          placeholder={namePlaceholder}
          maxLength={12}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => onName(e.target.value)}
        />
      </div>

      <div className="profile-row profile-row--stack">
        <span className="profile-row__label" id={sexLabelId}>
          性别
        </span>
        <div className="sex-picker" role="radiogroup" aria-labelledby={sexLabelId}>
          {SEX_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={gender === opt.value}
              className={`sex-option${gender === opt.value ? ' is-active' : ''}`}
              onClick={() => onGender(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="profile-hint">生长标准按生理性别分表，男孩和女孩的参考数值不同。</p>
      </div>

      <div className="profile-row">
        <label htmlFor={birthId} className="profile-row__label">
          出生日期
        </label>
        <input
          id={birthId}
          className="profile-row__input profile-row__input--date"
          type="date"
          value={birthDate}
          max={today}
          onChange={(e) => onBirthDate(e.target.value)}
        />
      </div>
    </>
  );
}
