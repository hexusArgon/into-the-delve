/**
 * Профиль игрока вне забега: пройден ли урок, счётчики за всё время, задания дня и достижения.
 * Лежит в браузере и в том же файле аккаунта, что лучший уровень и мешок (cloud.ts).
 * Слияние двух копий не теряет прогресс: счётчики берут больший, списки объединяются.
 */

export type StatKey =
  | "runs"
  | "floors"
  | "kills"
  | "rares"
  | "goldHome"
  | "chests"
  | "events"
  | "hones"
  | "dailyClaimed";

export const STAT_KEYS: readonly StatKey[] = ["runs", "floors", "kills", "rares", "goldHome", "chests", "events", "hones", "dailyClaimed"];

export interface DailyState {
  /** Местная дата YYYY-MM-DD. Новый день — новые задания и пустой прогресс. */
  day: string;
  progress: Record<string, number>;
  claimed: string[];
}

export interface Profile {
  tutorial: boolean;
  stats: Record<StatKey, number>;
  /** id достижения → время открытия, мс. */
  feats: Record<string, number>;
  daily: DailyState;
}

const KEY = "dungeon-profile";
const LEGACY_TUTORIAL = "dungeon-tutorial";

export function dayKey(at: Date = new Date()): string {
  const m = String(at.getMonth() + 1).padStart(2, "0");
  const d = String(at.getDate()).padStart(2, "0");
  return `${at.getFullYear()}-${m}-${d}`;
}

function emptyStats(): Record<StatKey, number> {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, 0])) as Record<StatKey, number>;
}

export function emptyProfile(): Profile {
  return { tutorial: false, stats: emptyStats(), feats: {}, daily: { day: dayKey(), progress: {}, claimed: [] } };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** Любой JSON → профиль. Чужие поля и мусор отбрасываются. */
export function profileFrom(raw: unknown): Profile {
  const base = emptyProfile();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  base.tutorial = data.tutorial === true;
  const stats = (data.stats ?? {}) as Record<string, unknown>;
  for (const key of STAT_KEYS) base.stats[key] = count(stats[key]);
  const feats = (data.feats ?? {}) as Record<string, unknown>;
  for (const [id, at] of Object.entries(feats)) if (count(at) > 0) base.feats[id] = count(at);
  const daily = (data.daily ?? {}) as Record<string, unknown>;
  if (typeof daily.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(daily.day)) {
    base.daily.day = daily.day;
    const progress = (daily.progress ?? {}) as Record<string, unknown>;
    for (const [id, value] of Object.entries(progress)) if (count(value) > 0) base.daily.progress[id] = count(value);
    base.daily.claimed = Array.isArray(daily.claimed) ? daily.claimed.filter((id): id is string => typeof id === "string") : [];
  }
  return base;
}

/** Две копии (браузер и аккаунт) → одна, ничего не теряя. */
export function mergeProfiles(a: Profile, b: Profile): Profile {
  const out = emptyProfile();
  out.tutorial = a.tutorial || b.tutorial;
  for (const key of STAT_KEYS) out.stats[key] = Math.max(a.stats[key], b.stats[key]);
  for (const source of [a.feats, b.feats]) {
    for (const [id, at] of Object.entries(source)) out.feats[id] = out.feats[id] ? Math.min(out.feats[id]!, at) : at;
  }
  if (a.daily.day === b.daily.day) {
    out.daily.day = a.daily.day;
    for (const source of [a.daily.progress, b.daily.progress]) {
      for (const [id, value] of Object.entries(source)) out.daily.progress[id] = Math.max(out.daily.progress[id] ?? 0, value);
    }
    out.daily.claimed = [...new Set([...a.daily.claimed, ...b.daily.claimed])];
  } else {
    out.daily = structuredClone(a.daily.day > b.daily.day ? a.daily : b.daily);
  }
  return out;
}

let current: Profile | null = null;
const listeners = new Set<(profile: Profile) => void>();

function readLocal(): Profile {
  let profile = emptyProfile();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) profile = profileFrom(JSON.parse(raw));
    if (localStorage.getItem(LEGACY_TUTORIAL) === "1") profile.tutorial = true;
  } catch {
    /* приватный режим или битый JSON */
  }
  return profile;
}

export function profile(): Profile {
  current ??= readLocal();
  if (current.daily.day !== dayKey()) current.daily = { day: dayKey(), progress: {}, claimed: [] };
  return current;
}

/** Записать в браузер и сообщить подписчикам (облако, экраны). */
export function saveProfile(): void {
  const value = profile();
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
    if (value.tutorial) localStorage.setItem(LEGACY_TUTORIAL, "1");
  } catch {
    /* приватный режим */
  }
  for (const listener of listeners) listener(value);
}

export function onProfileSaved(listener: (profile: Profile) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Копия с аккаунта пришла: слить с браузерной. true — что-то изменилось. */
export function adoptRemoteProfile(remote: Profile): boolean {
  const before = JSON.stringify(profile());
  current = mergeProfiles(profile(), remote);
  const changed = JSON.stringify(current) !== before;
  if (changed) saveProfile();
  return changed;
}

/** Для тестов: забыть копию в памяти. */
export function resetProfileCache(): void {
  current = null;
}
