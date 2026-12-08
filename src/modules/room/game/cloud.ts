import { createIDosGamesClient, isOk, type IDosGamesClient } from "@idosgames/core";
import { bestAdventure, onAdventureRecorded, recordAdventure } from "./adventure.ts";
import { higherBest, richerLoadout } from "./progress.ts";
import { copyLoadout, loadoutFromJson, onLoadoutSaved, type Loadout } from "../data/instances.ts";
import type { WeaponId } from "../data/weapons.ts";
import { adoptRemoteProfile, onProfileSaved, profile, profileFrom, type Profile } from "./profile.ts";

const PROGRESS_KEY = "delve";
const BOARD_ID: BoardId = "adventure";
/** Сервер не берёт счёт 0, а уровень 0 — первый уровень игры. На доске лежит уровень + 1. */
export const BOARD_SHIFT = 1;

export interface GuildRow {
  rank: number;
  name: string;
  level: number;
  you: boolean;
}

let client: IDosGamesClient | null = null;
let account: IDosGamesClient | null = null;
let userID = "";
let heldLoadout: Loadout | null = null;
let heldBest: number | null = null;
let armed = false;
let sending = false;
let queued = false;
let sentBest: number | null = null;
let opened: Promise<void> = Promise.resolve();

/**
 * Локальный запуск без хоста (npm run dev): вход с устройства, если в .env.local задан тайтл.
 * На адресе игры хост сам входит (гость или кошелёк) и передаёт свою сессию через bindAccount:
 * прогресс и вещи должны лежать на том же аккаунте, которым игрок вошёл.
 */
async function localClient(): Promise<IDosGamesClient | null> {
  const id = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_IDOS_TITLE_ID;
  if (!id) return null;
  const created = createIDosGamesClient({ titleID: id, throttleMs: 0 });
  let login = await created.auth.autoLogin();
  if (!isOk(login)) login = await created.auth.loginWithDeviceID();
  return isOk(login) ? created : null;
}

function readFile(raw: string, weapon: WeaponId): { best: number | null; loadout: Loadout | null; profile: Profile | null } | null {
  try {
    const data = JSON.parse(raw) as { best?: unknown; loadout?: unknown; profile?: unknown };
    const best = typeof data.best === "number" && data.best >= 0 ? Math.floor(data.best) : null;
    const loadout = data.loadout ? loadoutFromJson(JSON.stringify(data.loadout), weapon) : null;
    return { best, loadout, profile: data.profile ? profileFrom(data.profile) : null };
  } catch {
    return null;
  }
}

async function push(): Promise<void> {
  if (!client || !heldLoadout || !armed) return;
  if (sending) {
    queued = true;
    return;
  }
  sending = true;
  try {
    const body = JSON.stringify({ best: heldBest, loadout: heldLoadout, profile: profile() });
    await client.userCustomData.setPrivateData(PROGRESS_KEY, body);
    if (heldBest !== null && heldBest !== sentBest) {
      const sent = await client.leaderboard.submitScore(BOARD_ID, heldBest + BOARD_SHIFT);
      if (isOk(sent)) sentBest = heldBest;
    }
  } catch {
    /* сеть: в браузере запись уже лежит */
  } finally {
    sending = false;
  }
  if (queued) {
    queued = false;
    await push();
  }
}

async function connect(loadout: Loadout, weapon: WeaponId): Promise<void> {
  const created = account ?? (await localClient());
  if (!created) return;
  client = created;
  userID = created.auth.context?.userID ?? "";
  const mine = await created.userCustomData.getMyUserCustomData();
  const raw = isOk(mine) ? mine.data.Private?.[PROGRESS_KEY]?.Value : null;
  const remote = raw ? readFile(raw, weapon) : null;
  const best = higherBest(bestAdventure(), remote?.best ?? null);
  copyLoadout(richerLoadout(loadout, remote?.loadout ?? null), loadout);
  heldLoadout = loadout;
  heldBest = best;
  if (best !== null && best !== bestAdventure()) recordAdventure(best);
  if (remote?.profile) adoptRemoteProfile(remote.profile);
  onProfileSaved(() => void push());
  onLoadoutSaved((next) => {
    heldLoadout = next;
    void push();
  });
  onAdventureRecorded((level) => {
    heldBest = level;
    void push();
  });
  armed = true;
  await push();
}

const TOKEN_ID = "Main";

/** Сессия входа (кошелёк или гость). Аукцион читает токен с неё, не с отдельного входа. */
export function bindAccount(next: IDosGamesClient): void {
  account = next;
}

function session(): IDosGamesClient | null {
  return account ?? client;
}

/** Сессия игрока для рынка. null — входа нет (локальный запуск), рынок недоступен. */
export function marketSession(): IDosGamesClient | null {
  return session();
}

/** Баланс токена Into the Delve. null — сессии ещё нет, аукцион не подменяет его нулём. */
export function tokenBalance(): number | null {
  const current = session();
  if (!current) return null;
  const raw = current.data.user.getCryptoCurrencyAmount(TOKEN_ID);
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

/** Подтянуть баланс токена со счёта, если игрок только что внёс или вывел. */
export async function refreshTokenBalance(): Promise<number | null> {
  const current = session();
  if (!current) return null;
  const state = await current.blockchain.getUserState();
  if (isOk(state)) current.data.user.applyBlockchainState(state.data.State ?? null, state.data.CryptoBalances ?? null);
  return tokenBalance();
}

/** Сверка локального мешка с сервером под аккаунтом игрока. Без сессии остаётся браузер. */
export function openCloud(loadout: Loadout, weapon: WeaponId): Promise<void> {
  const run = connect(loadout, weapon).catch(() => undefined);
  opened = run;
  return run;
}

function playerName(entry: { UserID: string; PublicProfile?: { Username?: string | null } | null }, you: boolean): string {
  const name = entry.PublicProfile?.Username?.trim();
  if (name) return name;
  return you ? "You" : `Player ${entry.UserID.slice(-4)}`;
}

export type BoardId = "adventure" | "adventure_week" | "slain_week";

/** Сдвиг счёта на доске: уровни лежат как уровень + 1, монстры — как есть. */
function shiftOf(board: BoardId): number {
  return board === "slain_week" ? 0 : BOARD_SHIFT;
}

/** Итог забега на недельные доски. Без сессии — ничего: в браузере недельных досок нет. */
export async function submitRun(kills: number, clearedLevel: number | null): Promise<void> {
  await opened;
  if (!client) return;
  try {
    if (clearedLevel !== null) await client.leaderboard.submitScore("adventure_week", clearedLevel + BOARD_SHIFT);
    if (kills > 0) await client.leaderboard.submitScore("slain_week", Math.floor(kills));
  } catch {
    /* сеть: недельная доска переживёт один забег */
  }
}

/** Таблица игроков тайтла на доске. `online` — сервер ответил, даже если строк ещё нет. */
export async function loadBoard(board: BoardId = BOARD_ID): Promise<{ rows: GuildRow[]; online: boolean }> {
  await opened;
  if (!client) return { rows: [], online: false };
  const shift = shiftOf(board);
  const result = await client.leaderboard.getLeaderboard(board);
  if (!isOk(result)) return { rows: [], online: false };
  const rows: GuildRow[] = (result.data.TopUsers ?? [])
    .filter((entry) => typeof entry.Score === "number")
    .map((entry) => {
      const you = entry.UserID === userID;
      return { rank: entry.Rank ?? 0, name: playerName(entry, you), level: (entry.Score ?? 0) - shift, you };
    });
  if (!rows.some((row) => row.you)) {
    const mine = await client.leaderboard.getMyProgress(board);
    if (isOk(mine) && typeof mine.data.CurrentScore === "number" && mine.data.CurrentScore > 0) {
      rows.push({ rank: mine.data.LastKnownRank ?? rows.length + 1, name: "You", level: mine.data.CurrentScore - shift, you: true });
    }
  }
  rows.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  return { rows, online: true };
}
