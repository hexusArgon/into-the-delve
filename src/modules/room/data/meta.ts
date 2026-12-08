/**
 * Задания дня и достижения гильдии. Награды — золото в мешок.
 * Цифры — черновик под проверку дизайнером: один забег 8 комнат даёт порядка 150–250 золота,
 * задание дня стоит примерно полкорзины забега, достижение — от пары монстров до нескольких забегов.
 */
import type { StatKey } from "../game/profile.ts";

/** Что засчитывается в задании дня. Каждое поле — прибавка за один забег. */
export type RunMetric = "runs" | "floors" | "kills" | "rares" | "goldHome" | "chests" | "events" | "deepFloor";

export interface DailyQuest {
  id: string;
  metric: RunMetric;
  target: number;
  reward: number;
  /** Текст на английском; перевод — по этой строке в i18n. {n} — цель. */
  text: string;
}

export const DAILY_POOL: readonly DailyQuest[] = [
  { id: "runs3", metric: "runs", target: 3, reward: 60, text: "Finish {n} runs" },
  { id: "floor1", metric: "floors", target: 1, reward: 80, text: "Clear {n} floor" },
  { id: "floors2", metric: "floors", target: 2, reward: 120, text: "Clear {n} floors" },
  { id: "kills25", metric: "kills", target: 25, reward: 70, text: "Slay {n} monsters" },
  { id: "kills60", metric: "kills", target: 60, reward: 130, text: "Slay {n} monsters" },
  { id: "rares2", metric: "rares", target: 2, reward: 90, text: "Slay {n} rare monsters" },
  { id: "gold150", metric: "goldHome", target: 150, reward: 60, text: "Bring {n} gold home" },
  { id: "chests3", metric: "chests", target: 3, reward: 60, text: "Open {n} chests" },
  { id: "events1", metric: "events", target: 1, reward: 50, text: "Visit {n} event room" },
  { id: "deep3", metric: "deepFloor", target: 1, reward: 120, text: "Clear a floor at level 3 or higher" },
];

/** Сколько заданий выдаётся в день. */
export const DAILY_COUNT = 3;
/** Уровень, с которого засчитывается deepFloor. */
export const DEEP_LEVEL = 3;

export interface Feat {
  id: string;
  /** Счётчик профиля или лучший уровень (best). */
  stat: StatKey | "best";
  target: number;
  reward: number;
  name: string;
  text: string;
}

export const FEATS: readonly Feat[] = [
  { id: "first_blood", stat: "kills", target: 1, reward: 10, name: "First Blood", text: "Slay a monster" },
  { id: "first_floor", stat: "floors", target: 1, reward: 25, name: "Way Out", text: "Clear a floor" },
  { id: "slayer_100", stat: "kills", target: 100, reward: 50, name: "Slayer", text: "Slay {n} monsters" },
  { id: "slayer_1000", stat: "kills", target: 1000, reward: 200, name: "Butcher of the Deep", text: "Slay {n} monsters" },
  { id: "rare_25", stat: "rares", target: 25, reward: 75, name: "Rare Hunter", text: "Slay {n} rare monsters" },
  { id: "depth_5", stat: "best", target: 5, reward: 60, name: "Deeper", text: "Clear level {n}" },
  { id: "depth_10", stat: "best", target: 10, reward: 120, name: "Into the Dark", text: "Clear level {n}" },
  { id: "depth_20", stat: "best", target: 20, reward: 250, name: "Abyss Walker", text: "Clear level {n}" },
  { id: "gold_1000", stat: "goldHome", target: 1000, reward: 50, name: "Hoarder", text: "Bring {n} gold home" },
  { id: "chests_50", stat: "chests", target: 50, reward: 60, name: "Lockbreaker", text: "Open {n} chests" },
  { id: "events_10", stat: "events", target: 10, reward: 50, name: "Wanderer", text: "Visit {n} event rooms" },
  { id: "hones_10", stat: "hones", target: 10, reward: 40, name: "Whetstone", text: "Sharpen {n} times" },
  { id: "daily_10", stat: "dailyClaimed", target: 10, reward: 80, name: "Guild Regular", text: "Complete {n} daily contracts" },
  { id: "runs_50", stat: "runs", target: 50, reward: 100, name: "Veteran", text: "Finish {n} runs" },
];
