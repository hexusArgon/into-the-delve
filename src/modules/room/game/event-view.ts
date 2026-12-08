import { eventOptions, eventTitle, eventVars, type EventKind, type EventOption } from "./event-room.ts";
import { firstHint } from "./first-hint.ts";
import { t } from "./i18n.ts";

export interface EventDialog {
  kind: EventKind;
  uses: () => number;
  gold: () => number;
  level: number;
  /** Выбор игрока. Возвращает строку результата, которую окно покажет над кнопками. */
  pick: (id: EventOption["id"]) => string;
  onClose: () => void;
}

/** Окно комнаты события поверх боя. Escape и «Уйти» закрывают его; шаг с клетки откроет снова. */
export function openEventDialog(host: HTMLElement, dialog: EventDialog): () => void {
  const veil = document.createElement("div");
  veil.className = "dungeon-event";
  const panel = document.createElement("div");
  panel.className = "dungeon-panel dungeon-event-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  const copy = eventTitle(dialog.kind);
  panel.setAttribute("aria-label", t(copy.title));
  veil.append(panel);
  let result = "";

  const close = (): void => {
    window.removeEventListener("keydown", onKey, true);
    veil.remove();
    dialog.onClose();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.code !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  const paint = (): void => {
    panel.replaceChildren();
    const title = document.createElement("h2");
    title.className = "dungeon-heading";
    title.textContent = t(copy.title);
    const text = document.createElement("p");
    text.textContent = t(copy.text);
    panel.append(title, text);
    const hint = firstHint("event");
    if (hint) panel.append(hint);
    if (result) {
      const done = document.createElement("p");
      done.className = "dungeon-event-result";
      done.setAttribute("role", "status");
      done.textContent = result;
      panel.append(done);
    }
    const vars = eventVars(dialog.level);
    const list = document.createElement("div");
    list.className = "dungeon-event-options";
    for (const option of eventOptions(dialog.kind, dialog.uses(), dialog.gold(), dialog.level)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = option.id === "leave" ? "dungeon-button" : "dungeon-button dungeon-button-primary";
      const label = document.createElement("strong");
      label.textContent = t(option.label);
      button.append(label);
      const detail = option.disabled ?? option.detail;
      if (detail) {
        const small = document.createElement("span");
        small.className = "dungeon-event-detail";
        small.textContent = t(detail, vars);
        button.append(small);
      }
      button.disabled = option.disabled !== undefined;
      button.addEventListener("click", () => {
        if (option.id === "leave") {
          close();
          return;
        }
        result = dialog.pick(option.id);
        paint();
        panel.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
      });
      list.append(button);
    }
    panel.append(list);
  };

  paint();
  window.addEventListener("keydown", onKey, true);
  host.append(veil);
  panel.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  return close;
}
