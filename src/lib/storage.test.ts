import { visibleMetrics } from './standards';
import { describe, expect, it } from 'vitest';
import {
  STORAGE_KEY,
  SaveError,
  activeProfile,
  addProfile,
  defaultLibrary,
  defaultState,
  deleteProfile,
  deleteRecord,
  findRecordByDate,
  loadLibrary,
  replaceProfile,
  saveLibrary,
  saveRecord,
  sanitizeLibrary,
  switchProfile,
  updateBaby,
} from './storage';
import {
  ageInMonths,
  completedAge,
  daysBetween,
  formatAge,
  formatAgeShort,
  isValidISODate,
  todayISO,
} from './age';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

const NOW = '2026-12-19T08:00:00.000Z';
const id = () => 'id-1';

describe('local library persistence', () => {
  it('starts with the neutral 小芽 profile and no fake history when empty', () => {
    const s = loadLibrary(memoryStorage());
    expect(s.profiles).toHaveLength(1);
    expect(STORAGE_KEY).toBe('sprout.growth.v2');
    expect(s.activeProfileId).toBe('sprout');
    expect(activeProfile(s).baby).toMatchObject({ id: 'sprout', name: '小芽', gender: 'girls', birthDate: '2024-01-01' });
    expect(activeProfile(s).records).toEqual([]);
    expect(s.schemaVersion).toBe(2);
    expect(s.revision).toBe(0);
  });

  it('round-trips a multi-profile library through one versioned key', () => {
    const store = memoryStorage();
    let lib = defaultLibrary(NOW);
    let first = saveRecord(activeProfile(lib), { date: '2026-12-19', height: 108.4, weight: 17.6, head: 50.2 }, NOW, id).state;
    lib = replaceProfile(lib, first, NOW);
    const added = addProfile(lib, { name: '小满', gender: 'boys', birthDate: '2024-05-01' }, '2026-12-20T08:00:00.000Z', () => 'second');
    lib = added.library;
    lib = replaceProfile(lib, saveRecord(added.profile, { date: '2026-12-21', height: 91.5 }, '2026-12-21T08:00:00.000Z', () => 'r2').state, '2026-12-21T08:00:00.000Z');
    expect(saveLibrary(lib, store)).toBe(true);
    expect([...store.map.keys()]).toEqual([STORAGE_KEY]);
    const loaded = loadLibrary(store);
    expect(loaded).toEqual(lib);
    expect(loaded.profiles).toHaveLength(2);
    expect(loaded.activeProfileId).toBe('second');
    expect(activeProfile(loaded).baby.name).toBe('小满');
    expect(loaded.revision).toBe(3);
    expect(loaded.profiles[0].records[0]).toMatchObject({ id: 'id-1', date: '2026-12-19', height: 108.4 });
  });

  it('ignores unrelated or older keys and only reads its own storage key', () => {
    const store = memoryStorage();
    store.setItem(
      'other-app.growth.v2',
      JSON.stringify({
        schemaVersion: 2,
        activeProfileId: 'x',
        profiles: [{ schemaVersion: 2, baby: { id: 'x', name: '别人', gender: 'girls', birthDate: '2022-04-19' }, records: [] }],
        updatedAt: NOW,
        revision: 3,
      }),
    );
    store.setItem(
      'sprout.growth.v1',
      JSON.stringify({ schemaVersion: 1, baby: { id: 'x', name: '旧版', gender: 'girls', birthDate: '2022-04-19' }, records: [] }),
    );
    expect(loadLibrary(store, NOW)).toEqual(defaultLibrary(NOW));
    // Saving writes only under the new key and leaves neighboring keys untouched.
    const lib = defaultLibrary(NOW);
    expect(saveLibrary(lib, store)).toBe(true);
    expect(store.map.get(STORAGE_KEY)).toBe(JSON.stringify(lib));
    expect([...store.map.keys()].sort()).toEqual(['other-app.growth.v2', 'sprout.growth.v1', STORAGE_KEY]);
    expect(loadLibrary(store, NOW)).toEqual(lib);
  });

  it('falls back safely on corrupt or unknown data', () => {
    const store = memoryStorage();
    store.setItem(STORAGE_KEY, '{not json');
    expect(loadLibrary(store, NOW)).toEqual(defaultLibrary(NOW));
    store.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 99, baby: {}, records: [] }));
    expect(loadLibrary(store, NOW)).toEqual(defaultLibrary(NOW));
    store.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 2, profiles: [] }));
    expect(loadLibrary(store, NOW)).toEqual(defaultLibrary(NOW));
  });

  it('cleans untrusted library payloads and repairs the active profile id', () => {
    const raw = {
      schemaVersion: 2,
      activeProfileId: 'missing',
      updatedAt: '2026-12-19T08:00:00.000Z',
      revision: 4.9,
      profiles: [
        {
          baby: { id: 'a', name: ' 小芽 ', gender: 'girls', birthDate: '2022-04-19' },
          records: [
            { id: '1', date: '2026-12-19', height: 108.4, createdAt: NOW, updatedAt: NOW },
            { id: '2', date: '2026-12-19', height: 107.9, createdAt: '2026-12-19T07:00:00.000Z', updatedAt: '2026-12-19T07:00:00.000Z' },
            { id: '3', date: '2020-01-01', height: 50, createdAt: NOW, updatedAt: NOW },
            { id: '4', date: '2026-12-18', weight: -3, createdAt: NOW, updatedAt: NOW },
          ],
        },
        { baby: { id: 'a', name: '重复', gender: 'boys', birthDate: '2024-01-01' }, records: [] },
        { notAProfile: true },
      ],
    };
    const lib = sanitizeLibrary(raw, NOW, '2027-01-01');
    expect(lib).not.toBeNull();
    expect(lib!.profiles.length).toBe(2);
    expect(lib!.profiles[0].baby.id).toBe('a');
    expect(lib!.profiles[1].baby.id).not.toBe('a');
    expect(lib!.activeProfileId).toBe('a');
    expect(lib!.revision).toBe(4);
    expect(lib!.profiles[0].records).toHaveLength(1);
    expect(lib!.profiles[0].records[0].height).toBe(108.4);
    expect(sanitizeLibrary({ schemaVersion: 1, baby: {}, records: [] })).toBeNull();
    expect(sanitizeLibrary(null)).toBeNull();
  });

  it('reports a failed write instead of throwing', () => {
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(saveLibrary(defaultLibrary(NOW), broken)).toBe(false);
  });
});

describe('profiles', () => {
  it('adds profiles, switches between them and keeps their records separate', () => {
    let lib = defaultLibrary(NOW);
    lib = replaceProfile(lib, saveRecord(activeProfile(lib), { date: '2026-12-19', height: 108.4 }, NOW, () => 'k1').state, NOW);
    const added = addProfile(lib, { name: ' 小满 ', gender: 'boys', birthDate: '2024-05-01' }, '2026-12-20T08:00:00.000Z', () => 'sibling');
    lib = added.library;
    expect(lib.profiles).toHaveLength(2);
    expect(lib.activeProfileId).toBe('sibling');
    expect(activeProfile(lib).baby).toMatchObject({ id: 'sibling', name: '小满', gender: 'boys', birthDate: '2024-05-01' });
    expect(activeProfile(lib).records).toEqual([]);
    expect(lib.profiles.find((p) => p.baby.id === 'sprout')!.records).toHaveLength(1);
    expect(lib.revision).toBe(2);

    const switched = switchProfile(lib, 'sprout');
    expect(switched.activeProfileId).toBe('sprout');
    expect(switched.revision).toBe(lib.revision);
    expect(switched.updatedAt).toBe(lib.updatedAt);
    expect(switchProfile(lib, 'nope')).toBe(lib);

    // Editing one profile never touches the other.
    const edited = replaceProfile(lib, saveRecord(added.profile, { date: '2026-12-21', height: 91.5 }, '2026-12-21T08:00:00.000Z', () => 'k2').state, '2026-12-21T08:00:00.000Z');
    expect(edited.profiles.find((p) => p.baby.id === 'sprout')!.records).toHaveLength(1);
    expect(edited.profiles.find((p) => p.baby.id === 'sibling')!.records[0].height).toBe(91.5);
  });

  it('validates new profiles and refuses duplicate ids', () => {
    const lib = defaultLibrary(NOW);
    expect(() => addProfile(lib, { name: '', gender: 'girls', birthDate: '2024-01-01' }, NOW)).toThrow(/小名/);
    expect(() => addProfile(lib, { name: '小满', gender: 'girls', birthDate: '2999-01-01' }, NOW)).toThrow(/出生日期/);
    const withSibling = addProfile(lib, { name: '小满', gender: 'girls', birthDate: '2024-01-01' }, NOW, () => 'sib').library;
    const ids = ['sib', 'sib', 'fresh'];
    const added = addProfile(withSibling, { name: '小三', gender: 'girls', birthDate: '2025-01-01' }, NOW, () => ids.shift()!);
    expect(added.profile.baby.id).toBe('fresh');
  });

  it('deletes a profile but never the last one, moving the active pointer if needed', () => {
    let lib = defaultLibrary(NOW);
    expect(() => deleteProfile(lib, 'sprout', NOW)).toThrow(SaveError);
    const added = addProfile(lib, { name: '小满', gender: 'boys', birthDate: '2024-05-01' }, NOW, () => 'sib');
    lib = added.library;
    const afterDeleteActive = deleteProfile(lib, 'sib', '2026-12-22T00:00:00.000Z');
    expect(afterDeleteActive.profiles.map((p) => p.baby.id)).toEqual(['sprout']);
    expect(afterDeleteActive.activeProfileId).toBe('sprout');
    expect(afterDeleteActive.revision).toBe(lib.revision + 1);
    // deleting an inactive profile keeps the active one
    lib = addProfile(lib, { name: '小三', gender: 'girls', birthDate: '2025-01-01' }, NOW, () => 'third').library;
    lib = switchProfile(lib, 'sib');
    const afterDeleteOther = deleteProfile(lib, 'third', NOW);
    expect(afterDeleteOther.activeProfileId).toBe('sib');
    expect(afterDeleteOther.profiles).toHaveLength(2);
  });
});

describe('records', () => {
  it('creates, sorts descending and only stores entered metrics', () => {
    let s = defaultState();
    s = saveRecord(s, { date: '2026-01-10', weight: 17.1 }, '2026-01-10T08:00:00Z', () => 'a').state;
    s = saveRecord(s, { date: '2026-12-19', height: 108.4, weight: 17.6 }, NOW, () => 'b').state;
    expect(s.records.map((r) => r.id)).toEqual(['b', 'a']);
    expect(s.records[0].head).toBeUndefined();
    expect(s.records[1].height).toBeUndefined();
    expect('height' in s.records[1]).toBe(false);
  });

  it('updates the same calendar day instead of duplicating it', () => {
    let s = saveRecord(defaultState(), { date: '2026-12-19', height: 108.4 }, NOW, id).state;
    const again = saveRecord(s, { date: '2026-12-19', weight: 17.6 }, '2026-12-19T09:00:00Z', () => 'should-not-be-used');
    expect(again.mode).toBe('updated');
    expect(again.state.records).toHaveLength(1);
    expect(again.record.id).toBe('id-1');
    expect(again.record.createdAt).toBe(NOW);
    expect(again.record.updatedAt).toBe('2026-12-19T09:00:00Z');
    // replacing the day's values does not leave stale fields behind
    expect(again.record.height).toBeUndefined();
    expect(again.record.weight).toBe(17.6);
  });

  it('edits by id and refuses to move onto another existing day', () => {
    let s = defaultState();
    s = saveRecord(s, { date: '2026-01-10', height: 100 }, '2026-01-10T08:00:00Z', () => 'a').state;
    s = saveRecord(s, { date: '2026-12-19', height: 108.4 }, NOW, () => 'b').state;
    const edited = saveRecord(s, { id: 'a', date: '2026-01-11', height: 101.2, weight: 16.3 }, '2026-01-12T00:00:00Z');
    expect(edited.mode).toBe('updated');
    expect(edited.state.records.find((r) => r.id === 'a')).toMatchObject({ date: '2026-01-11', height: 101.2, weight: 16.3 });
    expect(() => saveRecord(s, { id: 'a', date: '2026-12-19', height: 101 }, NOW)).toThrow(SaveError);
  });

  it('validates date, non-empty values and positive numbers', () => {
    const s = defaultState();
    expect(() => saveRecord(s, { date: '2022-04-18', height: 50 }, NOW)).toThrow(/出生日期/);
    expect(() => saveRecord(s, { date: '2999-01-01', height: 50 }, NOW)).toThrow(/晚于今天/);
    expect(() => saveRecord(s, { date: '2026-12-19' }, NOW)).toThrow(/至少/);
    expect(() => saveRecord(s, { date: '2026-12-19', weight: 0 }, NOW)).toThrow(/大于 0/);
    expect(() => saveRecord(s, { date: '2026-12-19', weight: Number.NaN }, NOW)).toThrow(/大于 0/);
  });

  it('deletes by id', () => {
    let s = saveRecord(defaultState(), { date: '2026-12-19', height: 108.4 }, NOW, id).state;
    expect(findRecordByDate(s, '2026-12-19')?.id).toBe('id-1');
    s = deleteRecord(s, 'id-1');
    expect(s.records).toEqual([]);
  });

  it('can switch sex and birth date without losing records', () => {
    let s = saveRecord(defaultState(), { date: '2026-12-19', height: 108.4 }, NOW, id).state;
    s = updateBaby(s, { name: ' 小满 ', gender: 'boys', birthDate: '2022-05-01' });
    expect(s.baby).toMatchObject({ name: '小满', gender: 'boys', birthDate: '2022-05-01' });
    expect(s.records).toHaveLength(1);
    expect(() => updateBaby(s, { name: '小满', gender: 'boys', birthDate: '2027-01-01' })).toThrow(/早于/);
    expect(() => updateBaby(s, { name: '  ', gender: 'boys', birthDate: '2022-05-01' })).toThrow(/小名/);
  });
});

describe('dates and ages', () => {
  it('validates real calendar dates', () => {
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2023-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('')).toBe(false);
    expect(todayISO(new Date(2027, 0, 1))).toBe('2027-01-01');
  });

  it('computes completed calendar age', () => {
    expect(daysBetween('2022-04-19', '2027-01-01')).toBe(1718);
    expect(completedAge('2022-04-19', '2027-01-01')).toMatchObject({ years: 4, months: 8, days: 13, totalMonths: 56 });
    expect(formatAge('2022-04-19', '2027-01-01')).toBe('4岁8个月');
    expect(formatAgeShort('2022-04-19', '2027-01-01')).toBe('4岁8月');
    expect(formatAge('2022-04-19', '2022-04-19')).toBe('出生当天');
    expect(formatAge('2022-04-19', '2022-05-07')).toBe('18天');
    expect(formatAge('2022-04-19', '2022-12-19')).toBe('8个月');
    expect(formatAge('2022-04-19', '2027-04-19')).toBe('5岁');
    expect(formatAge('2022-04-19', '2025-07-17')).toBe('3岁2个月');
  });

  it('converts to exact decimal months for plotting and interpolation', () => {
    expect(ageInMonths('2022-04-19', '2027-01-01')).toBeCloseTo(1718 / 30.4375, 10);
    expect(ageInMonths('2022-04-19', '2025-07-17')).toBeCloseTo(38.932, 3);
  });
});

describe('selectable measurements', () => {
  const date = '2026-06-01';

  it('stores a foot-only record and keeps the selection on this profile through a rename and reload', () => {
    const first = defaultState();
    first.baby.metrics = ['foot'];
    const { state } = saveRecord(first, { date, foot: 13.456 }, NOW, id);
    const renamed = updateBaby(state, { ...first.baby, name: '小豆' });
    const next = replaceProfile(defaultLibrary(NOW), renamed, NOW);
    const { library } = addProfile(next, { name: '小花', gender: 'girls', birthDate: date }, NOW, () => 'other');
    const store = memoryStorage();
    saveLibrary(library, store);
    const loaded = loadLibrary(store);
    expect(activeProfile(loaded).baby.metrics).toBeUndefined();
    expect(loaded.profiles[0].baby).toMatchObject({ name: '小豆', metrics: ['foot'] });
    expect(loaded.profiles[0].records[0]).toMatchObject({ date, foot: 13.46 });
  });

  it.each([undefined, 'id-1'])('keeps hidden values on same-day updates and allows clearing a visible field (id %s)', (recordId) => {
    const { state } = saveRecord(defaultState(), { date, height: 81, weight: 10, head: 44, foot: 12.5 }, NOW, id);
    state.baby.metrics = ['height', 'weight'];
    const result = saveRecord(state, { id: recordId, date, height: 82 }, NOW);
    expect(result.mode).toBe('updated');
    expect(result.record).toMatchObject({ height: 82, head: 44, foot: 12.5 });
    expect(result.record.weight).toBeUndefined();
    expect(result.state.records).toHaveLength(1);
  });

  it('rejects invalid foot measurements', () => {
    for (const foot of [0, -1, NaN, Infinity]) {
      expect(() => saveRecord(defaultState(), { date, foot }, NOW, id)).toThrow(SaveError);
    }
  });

  it('repairs invalid selections without enabling new fields on old profiles', () => {
    const lib = defaultLibrary(NOW);
    const baby = activeProfile(lib).baby;
    expect(visibleMetrics(baby.metrics)).toEqual(['height', 'weight', 'head']);
    for (const metrics of [[], ['bad'], ['foot', 'head', 'foot', 'other']]) {
      const raw = { ...lib, profiles: [{ ...activeProfile(lib), baby: { ...baby, metrics } }] };
      const loaded = sanitizeLibrary(raw);
      expect(loaded?.profiles[0].baby.metrics).toEqual(metrics.includes('foot') ? ['head', 'foot'] : ['height', 'weight', 'head']);
    }
  });
});
