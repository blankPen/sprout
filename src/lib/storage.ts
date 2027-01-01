/**
 * Local-first persistence. Everything dynamic lives under one versioned key:
 * a library of baby profiles (each with its own records). Cloud backup reads
 * this library; cloud credentials live elsewhere and are never stored here.
 * Standards are read-only app data and are never stored here.
 */
import type { Sex } from './standards';
import { daysBetween, isValidISODate, todayISO } from './age';

export const STORAGE_KEY = 'sprout.growth.v2';
export const SCHEMA_VERSION = 2 as const;

export interface Baby {
  id: string;
  name: string;
  gender: Sex;
  birthDate: string; // YYYY-MM-DD
}

export interface GrowthRecord {
  id: string;
  date: string; // YYYY-MM-DD
  height?: number; // cm
  weight?: number; // kg
  head?: number; // cm
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
}

/** One baby profile with its records. */
export interface GrowthState {
  schemaVersion: typeof SCHEMA_VERSION;
  baby: Baby;
  /** Always kept sorted by date descending. */
  records: GrowthRecord[];
}

/** Everything stored on this device: several baby profiles, one of them active. */
export interface GrowthLibrary {
  schemaVersion: typeof SCHEMA_VERSION;
  activeProfileId: string;
  profiles: GrowthState[];
  /** ISO timestamp of the last data change (switching profiles is not a change). */
  updatedAt: string;
  /** Monotonic local revision, bumped on every data change. */
  revision: number;
}

/** The neutral starter profile of a fresh install; edited in settings. */
export const DEFAULT_BABY: Baby = {
  id: 'sprout',
  name: '小芽',
  gender: 'girls',
  birthDate: '2024-01-01',
};

export function defaultState(): GrowthState {
  return { schemaVersion: SCHEMA_VERSION, baby: { ...DEFAULT_BABY }, records: [] };
}

export function defaultLibrary(nowIso: string = new Date().toISOString()): GrowthLibrary {
  return {
    schemaVersion: SCHEMA_VERSION,
    activeProfileId: DEFAULT_BABY.id,
    profiles: [defaultState()],
    updatedAt: nowIso,
    revision: 0,
  };
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

function isFinitePositive(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function cleanRecord(raw: unknown): GrowthRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  if (typeof r.date !== 'string' || !isValidISODate(r.date)) return null;
  const rec: GrowthRecord = {
    id: r.id,
    date: r.date,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date(0).toISOString(),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date(0).toISOString(),
  };
  if (isFinitePositive(r.height)) rec.height = r.height;
  if (isFinitePositive(r.weight)) rec.weight = r.weight;
  if (isFinitePositive(r.head)) rec.head = r.head;
  if (rec.height === undefined && rec.weight === undefined && rec.head === undefined) return null;
  return rec;
}

export function sortRecords(records: GrowthRecord[]): GrowthRecord[] {
  return [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

function cleanBaby(rawBaby: unknown, fallback: Baby, today: string): Baby {
  const raw = (rawBaby && typeof rawBaby === 'object' ? rawBaby : {}) as Partial<Baby>;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallback.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 12) : fallback.name,
    gender: raw.gender === 'boys' || raw.gender === 'girls' ? raw.gender : fallback.gender,
    birthDate:
      typeof raw.birthDate === 'string' && isValidISODate(raw.birthDate) && raw.birthDate <= today
        ? raw.birthDate
        : fallback.birthDate,
  };
}

function cleanRecords(rawRecords: unknown, birthDate: string): GrowthRecord[] {
  const records = Array.isArray(rawRecords)
    ? rawRecords.map(cleanRecord).filter((r): r is GrowthRecord => r !== null)
    : [];
  // Drop duplicates by date (keep the most recently updated) and records before birth.
  const byDate = new Map<string, GrowthRecord>();
  for (const r of records) {
    if (daysBetween(birthDate, r.date) < 0) continue;
    const prev = byDate.get(r.date);
    if (!prev || r.updatedAt > prev.updatedAt) byDate.set(r.date, r);
  }
  return sortRecords([...byDate.values()]);
}

function cleanProfile(raw: unknown, fallback: Baby, today: string): GrowthState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { baby?: unknown; records?: unknown };
  if (!r.baby || typeof r.baby !== 'object') return null;
  const baby = cleanBaby(r.baby, fallback, today);
  return { schemaVersion: SCHEMA_VERSION, baby, records: cleanRecords(r.records, baby.birthDate) };
}

/**
 * Validates any untrusted object (localStorage, a cloud backup file) into a
 * library. Returns null when it is not a usable v2 library at all.
 */
export function sanitizeLibrary(raw: unknown, nowIso: string = new Date().toISOString(), today: string = todayISO()): GrowthLibrary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<GrowthLibrary>;
  if (r.schemaVersion !== SCHEMA_VERSION) return null;
  if (!Array.isArray(r.profiles)) return null;
  const profiles: GrowthState[] = [];
  const seen = new Set<string>();
  let index = 0;
  for (const item of r.profiles) {
    const profile = cleanProfile(item, { ...DEFAULT_BABY, id: `profile-${index + 1}` }, today);
    if (!profile) continue;
    let id = profile.baby.id;
    while (seen.has(id)) id = `${profile.baby.id}-${++index}`;
    profile.baby.id = id;
    seen.add(id);
    profiles.push(profile);
    index += 1;
  }
  if (profiles.length === 0) return null;
  const active = typeof r.activeProfileId === 'string' && seen.has(r.activeProfileId) ? r.activeProfileId : profiles[0].baby.id;
  const revision = typeof r.revision === 'number' && Number.isFinite(r.revision) && r.revision >= 0 ? Math.floor(r.revision) : 0;
  const updatedAt = typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : nowIso;
  return { schemaVersion: SCHEMA_VERSION, activeProfileId: active, profiles, updatedAt, revision };
}

/**
 * Reads and validates the local library; never throws on corrupt or missing
 * storage. A single-baby v1 save is migrated on read into a one-profile library.
 */
/** Reads and validates the local library; never throws on corrupt or missing storage. */
export function loadLibrary(storage?: ReadableStorage, nowIso: string = new Date().toISOString()): GrowthLibrary {
  const today = todayISO();
  try {
    const store = storage ?? window.localStorage;
    const text = store.getItem(STORAGE_KEY);
    if (text !== null) {
      try {
        const parsed = sanitizeLibrary(JSON.parse(text), nowIso, today);
        if (parsed) return parsed;
      } catch {
        /* corrupt data: fall through to a safe default */
      }
      return defaultLibrary(nowIso);
    }
    return defaultLibrary(nowIso);
  } catch {
    return defaultLibrary(nowIso);
  }
}

export function saveLibrary(library: GrowthLibrary, storage?: WritableStorage): boolean {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch {
    return false;
  }
}

export function activeProfile(library: GrowthLibrary): GrowthState {
  return library.profiles.find((p) => p.baby.id === library.activeProfileId) ?? library.profiles[0];
}

/** Replaces one profile (same baby id) and bumps the library revision. */
export function replaceProfile(library: GrowthLibrary, next: GrowthState, nowIso: string = new Date().toISOString()): GrowthLibrary {
  return {
    ...library,
    profiles: library.profiles.map((p) => (p.baby.id === next.baby.id ? next : p)),
    updatedAt: nowIso,
    revision: library.revision + 1,
  };
}

/** Switching the visible profile is device-local and does not bump revision. */
export function switchProfile(library: GrowthLibrary, id: string): GrowthLibrary {
  if (library.activeProfileId === id) return library;
  if (!library.profiles.some((p) => p.baby.id === id)) return library;
  return { ...library, activeProfileId: id };
}

export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ProfileInput {
  name: string;
  gender: Sex;
  birthDate: string;
}

function validateProfileFields(input: ProfileInput, today: string = todayISO()): { name: string; gender: Sex; birthDate: string } {
  const name = input.name.trim().slice(0, 12);
  if (!name) throw new SaveError('INVALID_VALUE', '请填写宝宝的小名');
  if (!isValidISODate(input.birthDate) || input.birthDate > today) {
    throw new SaveError('INVALID_DATE', '请选择一个不晚于今天的出生日期');
  }
  return { name, gender: input.gender === 'boys' ? 'boys' : 'girls', birthDate: input.birthDate };
}

/** Adds a new, empty profile and makes it active. */
export function addProfile(
  library: GrowthLibrary,
  input: ProfileInput,
  nowIso: string = new Date().toISOString(),
  idFactory: () => string = newId,
): { library: GrowthLibrary; profile: GrowthState } {
  const fields = validateProfileFields(input);
  let id = idFactory();
  let guard = 0;
  while (library.profiles.some((p) => p.baby.id === id)) {
    id = idFactory();
    if (++guard > 5) id = `${id}-${guard}`;
  }
  const baby: Baby = { id, ...fields };
  const profile: GrowthState = { schemaVersion: SCHEMA_VERSION, baby, records: [] };
  return {
    profile,
    library: {
      ...library,
      profiles: [...library.profiles, profile],
      activeProfileId: id,
      updatedAt: nowIso,
      revision: library.revision + 1,
    },
  };
}

/** Deletes a profile (never the last one). If it was active, the first remaining one becomes active. */
export function deleteProfile(library: GrowthLibrary, id: string, nowIso: string = new Date().toISOString()): GrowthLibrary {
  if (library.profiles.length <= 1) throw new SaveError('LAST_PROFILE', '至少要保留一个宝宝档案');
  if (!library.profiles.some((p) => p.baby.id === id)) throw new SaveError('NOT_FOUND', '没有找到要删除的档案');
  const profiles = library.profiles.filter((p) => p.baby.id !== id);
  const activeProfileId = library.activeProfileId === id ? profiles[0].baby.id : library.activeProfileId;
  return { ...library, profiles, activeProfileId, updatedAt: nowIso, revision: library.revision + 1 };
}

export function findRecordByDate(state: GrowthState, date: string, excludeId?: string): GrowthRecord | undefined {
  return state.records.find((r) => r.date === date && r.id !== excludeId);
}

export interface RecordDraft {
  /** Present when editing a known record. */
  id?: string;
  date: string;
  height?: number;
  weight?: number;
  head?: number;
}

export type SaveErrorCode = 'INVALID_DATE' | 'DATE_TAKEN' | 'NOT_FOUND' | 'EMPTY' | 'INVALID_VALUE' | 'LAST_PROFILE';

export class SaveError extends Error {
  code: SaveErrorCode;
  constructor(code: SaveErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Insert or update a record. One record per calendar day:
 * - a new draft on a date that already exists updates that day's record;
 * - editing a record's date onto another existing day is rejected.
 */
export function saveRecord(
  state: GrowthState,
  draft: RecordDraft,
  nowIso: string = new Date().toISOString(),
  idFactory: () => string = newId,
): { state: GrowthState; record: GrowthRecord; mode: 'created' | 'updated' } {
  if (!isValidISODate(draft.date)) throw new SaveError('INVALID_DATE', '请选择一个有效的日期');
  if (daysBetween(state.baby.birthDate, draft.date) < 0) {
    throw new SaveError('INVALID_DATE', `日期不能早于出生日期（${state.baby.birthDate}）`);
  }
  if (draft.date > todayISO()) throw new SaveError('INVALID_DATE', '日期不能晚于今天');
  const values: Pick<GrowthRecord, 'height' | 'weight' | 'head'> = {};
  for (const key of ['height', 'weight', 'head'] as const) {
    const v = draft[key];
    if (v === undefined) continue;
    if (!isFinitePositive(v)) throw new SaveError('INVALID_VALUE', '测量数值需要是大于 0 的数字');
    values[key] = Math.round(v * 100) / 100;
  }
  if (values.height === undefined && values.weight === undefined && values.head === undefined) {
    throw new SaveError('EMPTY', '至少填写一项测量结果');
  }

  if (draft.id) {
    const existing = state.records.find((r) => r.id === draft.id);
    if (!existing) throw new SaveError('NOT_FOUND', '没有找到要修改的记录');
    const clash = findRecordByDate(state, draft.date, draft.id);
    if (clash) throw new SaveError('DATE_TAKEN', `${draft.date} 已有一条记录，请换一个日期`);
    const updated: GrowthRecord = { id: existing.id, date: draft.date, ...values, createdAt: existing.createdAt, updatedAt: nowIso };
    return {
      state: { ...state, records: sortRecords(state.records.map((r) => (r.id === existing.id ? updated : r))) },
      record: updated,
      mode: 'updated',
    };
  }

  const sameDay = findRecordByDate(state, draft.date);
  if (sameDay) {
    const updated: GrowthRecord = { id: sameDay.id, date: sameDay.date, ...values, createdAt: sameDay.createdAt, updatedAt: nowIso };
    return {
      state: { ...state, records: sortRecords(state.records.map((r) => (r.id === sameDay.id ? updated : r))) },
      record: updated,
      mode: 'updated',
    };
  }
  const created: GrowthRecord = { id: idFactory(), date: draft.date, ...values, createdAt: nowIso, updatedAt: nowIso };
  return { state: { ...state, records: sortRecords([...state.records, created]) }, record: created, mode: 'created' };
}

export function deleteRecord(state: GrowthState, id: string): GrowthState {
  return { ...state, records: state.records.filter((r) => r.id !== id) };
}

export function updateBaby(state: GrowthState, patch: Pick<Baby, 'name' | 'gender' | 'birthDate'>): GrowthState {
  const fields = validateProfileFields(patch);
  if (state.records.some((r) => daysBetween(fields.birthDate, r.date) < 0)) {
    throw new SaveError('INVALID_DATE', '已有记录早于这个出生日期，请先调整那条记录');
  }
  return { ...state, baby: { ...state.baby, ...fields } };
}
