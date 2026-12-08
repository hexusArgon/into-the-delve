/**
 * Геймпад (раскладка Xbox / «standard» в браузере).
 * Меню и окна: крестовина или левый стик водят фокус по кнопкам, A — нажать, B — назад.
 * Бой: стик — шаги, A — удар вперёд или подтвердить клетку, B — отменить прицел,
 * X — ждать, Y — перезарядка, RB — Blink, LB — поднять / открыть, Back — карта, Start — пауза,
 * RT + A/B/X/Y — способности 1–4. Во время прицела стик водит курсор по клеткам.
 */
import type { Dir } from "./sim.ts";

/** То, что геймпад зовёт у комнаты боя (controller.ts). */
export interface PadRoom {
  readonly padAiming: boolean;
  readonly padOverlay: boolean;
  padMove(dir: Dir): void;
  padConfirm(): void;
  padCancel(): void;
  padBlink(): void;
  padAbility(slot: number): void;
}

const A = 0;
const B = 1;
const X = 2;
const Y = 3;
const LB = 4;
const RB = 5;
const RT = 7;
const BACK = 8;
const START = 9;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;

const DEAD = 0.5;
const FIRST_REPEAT = 320;
const NEXT_REPEAT = 140;

const KEY_OF: Record<Dir, { code: string; key: string }> = {
  up: { code: "ArrowUp", key: "ArrowUp" },
  down: { code: "ArrowDown", key: "ArrowDown" },
  left: { code: "ArrowLeft", key: "ArrowLeft" },
  right: { code: "ArrowRight", key: "ArrowRight" },
};

function key(type: "keydown" | "keyup", code: string, keyName = code): void {
  window.dispatchEvent(new KeyboardEvent(type, { code, key: keyName, bubbles: true, cancelable: true }));
}

function tap(code: string, keyName = code): void {
  key("keydown", code, keyName);
  key("keyup", code, keyName);
}

function stickDir(pad: Gamepad): Dir | null {
  const pressed = (index: number): boolean => pad.buttons[index]?.pressed ?? false;
  if (pressed(UP)) return "up";
  if (pressed(DOWN)) return "down";
  if (pressed(LEFT)) return "left";
  if (pressed(RIGHT)) return "right";
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  if (Math.max(Math.abs(x), Math.abs(y)) < DEAD) return null;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? "right" : "left";
  return y > 0 ? "down" : "up";
}

const FOCUSABLE = "button:not(:disabled), [tabindex]:not([tabindex='-1']), a[href], input:not(:disabled), select:not(:disabled), .dungeon-hot-label.is-live";

function visible(node: Element): boolean {
  const rect = node.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  if (rect.bottom < 0 || rect.right < 0 || rect.top > innerHeight || rect.left > innerWidth) return false;
  const style = getComputedStyle(node);
  return style.visibility !== "hidden" && style.display !== "none";
}

/** Окно поверх экрана забирает фокус: кнопки под ним не выбираются. */
function scope(root: HTMLElement): ParentNode {
  const layers = root.querySelectorAll<HTMLElement>(".dungeon-settings, .dungeon-pause, .dungeon-event, .dungeon-character, .dungeon-confirm");
  return layers.length > 0 ? layers[layers.length - 1]! : root;
}

function candidates(root: HTMLElement): HTMLElement[] {
  return [...scope(root).querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => {
    // Подпись меню и фигура на картинке — один пункт: берём подпись.
    if (node.classList.contains("dungeon-shape")) return false;
    return visible(node);
  });
}

function center(node: Element): { x: number; y: number } {
  const rect = node.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Ближайший пункт в сторону направления: расстояние с штрафом за уход вбок. */
function moveFocus(root: HTMLElement, dir: Dir): void {
  const list = candidates(root);
  if (list.length === 0) return;
  const active = document.activeElement instanceof HTMLElement && list.includes(document.activeElement) ? document.activeElement : null;
  if (!active) {
    focus(list[0]!);
    return;
  }
  const from = center(active);
  let best: { node: HTMLElement; score: number } | null = null;
  for (const node of list) {
    if (node === active) continue;
    const to = center(node);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const along = dir === "left" ? -dx : dir === "right" ? dx : dir === "up" ? -dy : dy;
    const across = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 4) continue;
    const score = along + across * 2.5;
    if (!best || score < best.score) best = { node, score };
  }
  if (best) focus(best.node);
}

function focus(node: HTMLElement): void {
  if (!node.hasAttribute("tabindex") && !(node instanceof HTMLButtonElement) && !(node instanceof HTMLInputElement)) node.tabIndex = -1;
  node.focus({ preventScroll: true });
  // Листаем только настоящие списки: сцена меню — overflow hidden, её сдвиг уводит картинку с подписями.
  if (scrollParent(node)) node.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.documentElement.classList.add("dungeon-gamepad");
}

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY + style.overflowX) && el.scrollHeight > el.clientHeight + 1) return el;
  }
  return null;
}

function press(root: HTMLElement): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && root.contains(active) && active !== root) {
    // Ползунок: A ничего не жмёт, громкость меняют влево-вправо.
    if (active instanceof HTMLInputElement && active.type === "range") return;
    active.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
    active.click();
    return;
  }
  const first = candidates(root)[0];
  if (first) focus(first);
}

function back(root: HTMLElement): void {
  const backButton = [...root.querySelectorAll<HTMLElement>(".dungeon-back")].find(visible);
  if (backButton && scope(root) === root) {
    backButton.click();
    return;
  }
  tap("Escape");
}

/** Ползунок в фокусе: влево-вправо меняют значение, а не фокус. */
function nudgeRange(dir: Dir): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLInputElement) || active.type !== "range") return false;
  if (dir !== "left" && dir !== "right") return false;
  const stepValue = Number(active.step) || 1;
  const next = Number(active.value) + (dir === "right" ? stepValue * 5 : -stepValue * 5);
  active.value = String(Math.min(Number(active.max), Math.max(Number(active.min), next)));
  active.dispatchEvent(new Event("input", { bubbles: true }));
  active.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

let armed = false;

export function armGamepad(root: HTMLElement, room: () => PadRoom | null): void {
  if (armed || typeof window === "undefined" || !("getGamepads" in navigator)) return;
  armed = true;
  let frame = 0;
  let held: boolean[] = [];
  let dir: Dir | null = null;
  let dirSince = 0;
  let dirRepeat = 0;
  /** Шаг стиком в бою: держим стрелку, пока стик отклонён — как клавиатура. */
  let walking: Dir | null = null;

  const release = (): void => {
    if (walking) key("keyup", KEY_OF[walking].code, KEY_OF[walking].key);
    walking = null;
  };

  const onButton = (index: number, pad: Gamepad): void => {
    const fight = room();
    const inFight = fight !== null && root.dataset.screen === "room" && !fight.padOverlay;
    if (!inFight) {
      if (index === A) press(root);
      else if (index === B) back(root);
      else if (index === START) tap("Escape");
      return;
    }
    const combo = pad.buttons[RT]?.pressed ?? false;
    if (combo && [A, B, X, Y].includes(index)) {
      fight.padAbility([A, B, X, Y].indexOf(index));
      return;
    }
    switch (index) {
      case A:
        fight.padConfirm();
        return;
      case B:
        fight.padCancel();
        return;
      case X:
        tap("KeyX", "x");
        return;
      case Y:
        tap("KeyR", "r");
        return;
      case RB:
        fight.padBlink();
        return;
      case LB:
        tap("Space", " ");
        return;
      case BACK:
        tap("Tab");
        return;
      case START:
        release();
        tap("Escape");
        return;
    }
  };

  const onDir = (next: Dir | null, now: number): void => {
    const fight = room();
    const inFight = fight !== null && root.dataset.screen === "room" && !fight.padOverlay;
    if (inFight && !fight.padAiming) {
      // Ходьба: держим клавишу, как игрок с клавиатуры.
      if (next !== walking) {
        release();
        if (next) {
          walking = next;
          key("keydown", KEY_OF[next].code, KEY_OF[next].key);
        }
      }
      dir = next;
      return;
    }
    release();
    if (next === null) {
      dir = null;
      return;
    }
    const fresh = next !== dir;
    if (fresh) {
      dir = next;
      dirSince = now;
      dirRepeat = now + FIRST_REPEAT;
    } else if (now < dirRepeat) return;
    else dirRepeat = now + NEXT_REPEAT;
    void dirSince;
    if (inFight) fight.padMove(next);
    else if (!nudgeRange(next)) moveFocus(root, next);
  };

  const poll = (now: number): void => {
    frame = 0;
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find((item): item is Gamepad => item !== null && item.connected);
    if (!pad) {
      release();
      held = [];
      return;
    }
    if (root.isConnected) {
      pad.buttons.forEach((button, index) => {
        const was = held[index] ?? false;
        if (button.pressed && !was) onButton(index, pad);
      });
      onDir(stickDir(pad), now);
    }
    held = pad.buttons.map((button) => button.pressed);
    frame = requestAnimationFrame(poll);
  };

  const start = (): void => {
    if (!frame) frame = requestAnimationFrame(poll);
  };
  window.addEventListener("gamepadconnected", start);
  window.addEventListener("gamepaddisconnected", release);
  // Мышь или палец снова в деле: прячем рамку фокуса геймпада.
  window.addEventListener("pointermove", () => document.documentElement.classList.remove("dungeon-gamepad"), { passive: true });
  if ([...(navigator.getGamepads?.() ?? [])].some(Boolean)) start();
}
