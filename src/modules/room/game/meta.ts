/**
 * Задания дня и достижения: счёт по итогам забега, выдача заданий на день, получение награды.
 * Таблицы — data/meta.ts. Хранение — profile.ts. Золото начисляет хаб: функции его только считают.
 */
import { DAILY_COUNT, DAILY_POOL, DEEP_LEVEL, FEATS, type DailyQuest, type Feat, type RunMetric } from "../data/meta.ts";
import { bestAdventure } from "./adventure.ts";
import { profile, saveProfile, type StatKey } from "./profile.ts";

/** Что произошло за один забег. */
export interface RunTally {
  kills: number;
  rares: number;
  chests: number;
  events: number;
  gold: number;
  /** Портал в хаб был открыт. */
  cleared: boolean;
  level: number;
}

export interface MetaNews {
  feats: Feat[];
  /** Задания дня, выполненные этим забегом (награду ещё нужно забрать в гильдии). */
  quests: DailyQuest[];
  /** Золото за новые достижения: хаб кладёт его в мешок. */
  gold: number;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Задания на день: одни и те же весь день на любом устройстве, без повторов метрики. */
export function questsFor(day: string): DailyQuest[] {
  const ranked = DAILY_POOL.map((quest) => ({ quest, key: hash(`${day}:${quest.id}`) })).sort((a, b) => a.key - b.key);
  const picked: DailyQuest[] = [];
  const metrics = new Set<RunMetric>();
  for (const { quest } of ranked) {
    if (metrics.has(quest.metric)) continue;
    picked.push(quest);
    metrics.add(quest.metric);
    if (picked.length === DAILY_COUNT) break;
  }
  return picked;
}

export function todayQuests(): DailyQuest[] {
  return questsFor(profile().daily.day);
}

export function questProgress(quest: DailyQuest): number {
  return Math.min(quest.target, profile().daily.progress[quest.id] ?? 0);
}

export function questClaimed(quest: DailyQuest): boolean {
  return profile().daily.claimed.includes(quest.id);
}

export function questReady(quest: DailyQuest): boolean {
  return !questClaimed(quest) && questProgress(quest) >= quest.target;
}

/** Сколько наград ждёт в гильдии: бейдж на подписи меню. */
export function claimableCount(): number {
  return todayQuests().filter(questReady).length;
}

function metricOf(tally: RunTally, metric: RunMetric): number {
  switch (metric) {
    case "runs":
      return 1;
    case "floors":
      return tally.cleared ? 1 : 0;
    case "deepFloor":
      return tally.cleared && tally.level >= DEEP_LEVEL ? 1 : 0;
    case "goldHome":
      return tally.gold;
    default:
      return tally[metric];
  }
}

export function featValue(feat: Feat): number {
  if (feat.stat === "best") {
    const best = bestAdventure();
    return best === null ? 0 : best;
  }
  return profile().stats[feat.stat];
}

export function featDone(feat: Feat): boolean {
  return profile().feats[feat.id] !== undefined;
}

/** Открыть достигнутые. Возвращает новые; золото за них — сумма reward. */
function unlockFeats(): Feat[] {
  const data = profile();
  const fresh: Feat[] = [];
  for (const feat of FEATS) {
    if (data.feats[feat.id] !== undefined) continue;
    // Уровень 0 — тоже пройденный уровень, но «пройти уровень N» значит best >= N.
    if (featValue(feat) < feat.target) continue;
    data.feats[feat.id] = Date.now();
    fresh.push(feat);
  }
  return fresh;
}

function news(feats: Feat[], quests: DailyQuest[]): MetaNews {
  return { feats, quests, gold: feats.reduce((sum, feat) => sum + feat.reward, 0) };
}

/** Итог забега → счётчики, прогресс заданий дня, новые достижения. */
export function recordRun(tally: RunTally): MetaNews {
  const data = profile();
  const add = (key: StatKey, value: number): void => {
    data.stats[key] += Math.max(0, Math.floor(value));
  };
  add("runs", 1);
  add("floors", tally.cleared ? 1 : 0);
  add("kills", tally.kills);
  add("rares", tally.rares);
  add("goldHome", tally.gold);
  add("chests", tally.chests);
  add("events", tally.events);
  const done: DailyQuest[] = [];
  for (const quest of todayQuests()) {
    const before = data.daily.progress[quest.id] ?? 0;
    const after = before + metricOf(tally, quest.metric);
    data.daily.progress[quest.id] = after;
    if (before < quest.target && after >= quest.target && !questClaimed(quest)) done.push(quest);
  }
  const feats = unlockFeats();
  saveProfile();
  return news(feats, done);
}

/** Заточка в инвентаре: счётчик для достижения. */
export function recordHone(): MetaNews {
  profile().stats.hones += 1;
  const feats = unlockFeats();
  saveProfile();
  return news(feats, []);
}

/** Забрать награду задания. 0 — забирать нечего. Достижения за число заданий открываются сразу. */
export function claimQuest(id: string): { gold: number; news: MetaNews } {
  const quest = todayQuests().find((item) => item.id === id);
  if (!quest || !questReady(quest)) return { gold: 0, news: news([], []) };
  const data = profile();
  data.daily.claimed.push(quest.id);
  data.stats.dailyClaimed += 1;
  const feats = unlockFeats();
  saveProfile();
  const extra = news(feats, []);
  return { gold: quest.reward, news: extra };
}

/** Проверить достижения без забега (например, после слияния с аккаунтом). */
export function refreshFeats(): MetaNews {
  const feats = unlockFeats();
  if (feats.length > 0) saveProfile();
  return news(feats, []);
}

/** До конца дня по местному времени, мс. */
export function msToReset(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}
