import { t } from "./i18n.ts";

/**
 * Подсказка при первом входе на экран: заголовок, пара строк и «Понятно». Один раз на браузер;
 * «Пройти урок заново» в настройках возвращает все подсказки.
 */
const KEY = "dungeon-hints";

function seen(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function remember(id: string): void {
  const all = seen();
  all.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify([...all]));
  } catch {
    /* приватный режим */
  }
}

export function resetHints(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* приватный режим */
  }
}

export type HintId = "inventory" | "guild" | "event";

const COPY: Record<HintId, { title: string; lines: string[] }> = {
  inventory: {
    title: "Your bag and gear",
    lines: [
      "Drag a piece onto the hero to wear it. Weapons and abilities go into their slots the same way.",
      "Sharpen: put a piece and a copy of it into the two slots. Success raises its level; failure destroys both.",
      "Pieces marked new came from your last run.",
    ],
  },
  guild: {
    title: "The Guild",
    lines: [
      "Contracts: three tasks a day. Finish them in runs, then claim the gold here.",
      "Feats pay gold once, the moment you earn them. Rankings compare you with every player.",
    ],
  },
  event: {
    title: "A quiet room",
    lines: ["No monsters here. Step onto the marked tile to see what the room offers. Every choice is optional."],
  },
};

/** Карточка подсказки, если её ещё не видели; иначе null. */
export function firstHint(id: HintId): HTMLElement | null {
  if (seen().has(id)) return null;
  const copy = COPY[id];
  const box = document.createElement("section");
  box.className = "dungeon-panel dungeon-first-hint";
  box.setAttribute("role", "note");
  const title = document.createElement("h2");
  title.className = "dungeon-heading";
  title.textContent = t(copy.title);
  box.append(title);
  for (const line of copy.lines) {
    const p = document.createElement("p");
    p.textContent = t(line);
    box.append(p);
  }
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "dungeon-button";
  ok.textContent = t("Got it");
  ok.addEventListener("click", () => {
    remember(id);
    box.remove();
  });
  box.append(ok);
  return box;
}
