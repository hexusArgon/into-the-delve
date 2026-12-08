import { FEATS } from "../data/meta.ts";
import type { BoardId, GuildRow } from "./cloud.ts";
import { t } from "./i18n.ts";
import { featDone, featValue, msToReset, questClaimed, questProgress, questReady, todayQuests } from "./meta.ts";
import { enterScreen } from "./transition.ts";
import { firstHint } from "./first-hint.ts";
import { playUi } from "./ui-sound.ts";

export type GuildTab = "contracts" | "feats" | "ranks";

export interface GuildHooks {
  onBack: () => void;
  /** Забрать награду задания дня. Хаб кладёт золото в мешок и перерисовывает гильдию. */
  onClaim: (questId: string) => void;
  loadBoard: (board: BoardId) => Promise<{ rows: GuildRow[]; online: boolean }>;
  /** Лучший уровень в браузере: показывается, пока сервер не ответил. */
  localBest: () => number | null;
}

const BOARDS: readonly { id: BoardId; label: string; unit: string; lead: string }[] = [
  { id: "adventure", label: "All time", unit: "Level", lead: "Highest level cleared. Every player of the game is listed." },
  { id: "adventure_week", label: "This week", unit: "Level", lead: "Highest level cleared this week. Resets every Monday." },
  { id: "slain_week", label: "Slayers", unit: "Monsters", lead: "Monsters slain this week. Resets every Monday." },
];

let shownTab: GuildTab = "contracts";
let shownBoard: BoardId = "adventure";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? t("{h}h {m}m", { h, m }) : t("{m}m", { m });
}

function tabButton(label: string, on: boolean, badge: number, pick: () => void): HTMLButtonElement {
  const button = el("button", `dungeon-button dungeon-guild-tab${on ? " is-on" : ""}`, label);
  button.type = "button";
  button.setAttribute("role", "tab");
  button.setAttribute("aria-selected", on ? "true" : "false");
  if (badge > 0) {
    const dot = el("span", "dungeon-guild-badge", String(badge));
    dot.setAttribute("aria-label", t("{n} ready", { n: badge }));
    button.append(dot);
  }
  button.addEventListener("click", pick);
  return button;
}

function contracts(hooks: GuildHooks): HTMLElement {
  const box = el("div", "dungeon-guild-list");
  box.append(el("p", "dungeon-guild-lead", t("New contracts in {time}.", { time: duration(msToReset()) })));
  for (const quest of todayQuests()) {
    const row = el("div", "dungeon-guild-card");
    if (questClaimed(quest)) row.classList.add("is-done");
    const text = el("div", "dungeon-guild-card-text");
    text.append(el("strong", "", t(quest.text, { n: quest.target })));
    const progress = questProgress(quest);
    const bar = el("div", "dungeon-guild-progress");
    const fill = el("div", "dungeon-guild-progress-fill");
    fill.style.width = `${Math.round((progress / quest.target) * 100)}%`;
    bar.append(fill);
    text.append(bar, el("span", "dungeon-guild-card-note", `${progress} / ${quest.target}`));
    const side = el("div", "dungeon-guild-card-side");
    side.append(el("span", "dungeon-guild-reward", t("{n} gold", { n: quest.reward })));
    if (questClaimed(quest)) {
      side.append(el("span", "dungeon-guild-card-note", t("Claimed")));
    } else {
      const claim = el("button", "dungeon-button", t("Claim"));
      claim.type = "button";
      claim.disabled = !questReady(quest);
      claim.addEventListener("click", () => hooks.onClaim(quest.id));
      side.append(claim);
    }
    row.append(text, side);
    box.append(row);
  }
  return box;
}

function feats(): HTMLElement {
  const box = el("div", "dungeon-guild-list");
  const done = FEATS.filter(featDone).length;
  box.append(el("p", "dungeon-guild-lead", t("{done} of {all} feats. Each pays gold once.", { done, all: FEATS.length })));
  for (const feat of FEATS) {
    const got = featDone(feat);
    const row = el("div", `dungeon-guild-card${got ? " is-done" : ""}`);
    const text = el("div", "dungeon-guild-card-text");
    text.append(el("strong", "", t(feat.name)), el("span", "dungeon-guild-card-note", t(feat.text, { n: feat.target })));
    if (!got) {
      const value = Math.min(feat.target, featValue(feat));
      const bar = el("div", "dungeon-guild-progress");
      const fill = el("div", "dungeon-guild-progress-fill");
      fill.style.width = `${Math.round((value / feat.target) * 100)}%`;
      bar.append(fill);
      text.append(bar);
    }
    const side = el("div", "dungeon-guild-card-side");
    side.append(el("span", "dungeon-guild-reward", t("{n} gold", { n: feat.reward })));
    side.append(el("span", "dungeon-guild-card-note", got ? t("Earned") : t("Locked")));
    row.append(text, side);
    box.append(row);
  }
  return box;
}

function rankTable(rows: readonly GuildRow[], unit: string, empty: string): HTMLElement {
  const table = el("div", "dungeon-guild-table");
  for (const heading of [t("Rank"), t("Name"), t(unit)]) table.append(el("div", "dungeon-guild-head", heading));
  if (rows.length === 0) {
    table.append(el("p", "dungeon-guild-empty", empty));
    return table;
  }
  for (const row of rows) {
    for (const value of [String(row.rank), row.you && row.name === "You" ? t("You") : row.name, String(row.level)]) {
      const cell = el("div", row.you ? "is-you" : "", value);
      cell.setAttribute("translate", "no");
      table.append(cell);
    }
  }
  return table;
}

function ranks(hooks: GuildHooks, alive: () => boolean): HTMLElement {
  const box = el("div", "dungeon-guild-list");
  const pick = el("div", "dungeon-guild-subtabs");
  pick.setAttribute("role", "tablist");
  const board = BOARDS.find((item) => item.id === shownBoard) ?? BOARDS[0]!;
  const lead = el("p", "dungeon-guild-lead", t("Loading the board."));
  const slot = el("div");
  for (const item of BOARDS) {
    pick.append(
      tabButton(t(item.label), item.id === board.id, 0, () => {
        shownBoard = item.id;
        playUi("tab");
        box.replaceWith(ranks(hooks, alive));
      }),
    );
  }
  slot.append(rankTable([], board.unit, ""));
  box.append(pick, lead, slot);
  void hooks.loadBoard(board.id).then(({ rows, online }) => {
    if (!alive() || !box.isConnected) return;
    if (online) {
      lead.textContent = t(board.lead);
      slot.replaceChildren(rankTable(rows, board.unit, t("Nobody on this board yet.")));
      return;
    }
    // Нет сервера: своя строка из браузера, только для доски «за всё время».
    const best = board.id === "adventure" ? hooks.localBest() : null;
    const shown = best === null ? [] : [{ rank: 1, name: "You", level: best, you: true }];
    lead.textContent = t("Showing this browser until the server answers.");
    slot.replaceChildren(rankTable(shown, board.unit, t("No cleared delve yet.")));
  });
  return box;
}

/** Гильдия: задания дня, достижения и доски игроков. Вкладка запоминается до перезагрузки. */
export function paintGuild(host: HTMLElement, hooks: GuildHooks, tab: GuildTab = shownTab): void {
  shownTab = tab;
  host.replaceChildren();
  host.className = "dungeon";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  host.style.height = "100%";
  host.style.overflow = "auto";
  enterScreen(host, "guild");
  let alive = true;
  const isAlive = (): boolean => alive && host.dataset.screen === "guild";

  const page = el("div", "dungeon-guild");
  const tabs = el("div", "dungeon-guild-tabs");
  tabs.setAttribute("role", "tablist");
  const ready = todayQuests().filter(questReady).length;
  const go = (next: GuildTab): void => {
    alive = false;
    playUi("tab");
    paintGuild(host, hooks, next);
  };
  tabs.append(
    tabButton(t("Contracts"), tab === "contracts", ready, () => go("contracts")),
    tabButton(t("Feats"), tab === "feats", 0, () => go("feats")),
    tabButton(t("Rankings"), tab === "ranks", 0, () => go("ranks")),
  );
  const body = tab === "contracts" ? contracts(hooks) : tab === "feats" ? feats() : ranks(hooks, isAlive);
  page.append(el("h1", "dungeon-title", t("Guild")));
  const hint = firstHint("guild");
  if (hint) page.append(hint);
  page.append(tabs, body);

  const back = el("button", "dungeon-button dungeon-back", t("Back"));
  back.type = "button";
  back.addEventListener("click", () => {
    alive = false;
    hooks.onBack();
  });
  host.append(back, page);
}
