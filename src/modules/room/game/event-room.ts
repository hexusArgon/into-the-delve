/**
 * Комнаты событий: тихая комната без монстров с одной отмеченной клеткой.
 * Святилище (лечение или кровь за золото), бродячий торговец (зелье за золото забега),
 * странный сундук (золото или ловушка). Двери открыты сразу, выбор необязателен.
 * Цифры — черновик под проверку дизайнером; канон боя (HP, урон, Blink) не трогают.
 */
import { threatFactor } from "./adventure.ts";
import type { Cell } from "./sim.ts";

export type EventKind = "shrine" | "trader" | "cache";

export const EVENT_KINDS: readonly EventKind[] = ["shrine", "trader", "cache"];

/** Доля этажей с комнатой события. На этаже не больше одной. */
export const EVENT_CHANCE = 0.6;

export const SHRINE_HEAL = 0.4;
export const SHRINE_BLOOD = 0.2;
export const SHRINE_GOLD = 25;
export const TRADER_PRICE = 20;
export const TRADER_PRICE_STEP = 5;
export const TRADER_HEAL = 0.35;
export const TRADER_STOCK = 2;
export const CACHE_LUCK = 0.65;
export const CACHE_GOLD = 30;
export const CACHE_TRAP = 0.15;

export interface RoomEvent {
  kind: EventKind;
  cell: Cell;
}

export interface EventHero {
  hp: number;
  maxHp: number;
}

export interface EventOption {
  id: "pray" | "blood" | "buy" | "open" | "leave";
  label: string;
  detail: string;
  disabled?: string;
}

export function scaledGold(base: number, level: number): number {
  return Math.round(base * threatFactor(level));
}

export function traderPrice(level: number): number {
  return TRADER_PRICE + TRADER_PRICE_STEP * Math.max(0, Math.floor(level));
}

/** Что можно выбрать сейчас. Тексты — английские ключи для t(). */
export function eventOptions(kind: EventKind, uses: number, gold: number, level: number): EventOption[] {
  const leave: EventOption = { id: "leave", label: "Leave", detail: "" };
  if (kind === "shrine") {
    if (uses > 0) return [leave];
    return [
      { id: "pray", label: "Pray", detail: "Restore {heal}% of max HP." },
      { id: "blood", label: "Blood offering", detail: "Lose {blood}% of current HP. Gain {gold} gold." },
      leave,
    ];
  }
  if (kind === "trader") {
    const price = traderPrice(level);
    const out = uses >= TRADER_STOCK;
    return [
      {
        id: "buy",
        label: "Buy a draught",
        detail: "Pay {price} gold from this run. Restore {heal}% of max HP.",
        disabled: out ? "Sold out." : gold < price ? "Not enough gold from this run." : undefined,
      },
      leave,
    ];
  }
  if (uses > 0) return [leave];
  return [{ id: "open", label: "Open it", detail: "{luck}% chance of {gold} gold. Otherwise a trap: lose {trap}% of max HP." }, leave];
}

/** Значения для подстановки в тексты выбора. */
export function eventVars(level: number): Record<string, number> {
  return {
    heal: Math.round(SHRINE_HEAL * 100),
    blood: Math.round(SHRINE_BLOOD * 100),
    gold: scaledGold(SHRINE_GOLD, level),
    price: traderPrice(level),
    luck: Math.round(CACHE_LUCK * 100),
    trap: Math.round(CACHE_TRAP * 100),
  };
}

export function eventTitle(kind: EventKind): { title: string; text: string } {
  switch (kind) {
    case "shrine":
      return { title: "Forgotten shrine", text: "Old candles still burn before a worn altar." };
    case "trader":
      return { title: "Wandering peddler", text: "A hooded peddler sells draughts for coin found down here." };
    case "cache":
      return { title: "Strange chest", text: "A chest with no dust on it. Someone wants it opened." };
  }
}

export interface EventResult {
  hp: number;
  gold: number;
  /** Английский ключ результата для t(); {n} — число. */
  note: string;
  value: number;
}

/** Применить выбор. Здоровье не падает ниже 1: событие не убивает. */
export function resolveEvent(option: EventOption["id"], hero: EventHero, gold: number, level: number, rng: () => number): EventResult {
  const heal = (share: number): number => Math.min(hero.maxHp, hero.hp + Math.round(hero.maxHp * share));
  switch (option) {
    case "pray": {
      const hp = heal(SHRINE_HEAL);
      return { hp, gold, note: "The shrine mends you: +{n} HP.", value: hp - hero.hp };
    }
    case "blood": {
      const loss = Math.round(hero.hp * SHRINE_BLOOD);
      const reward = scaledGold(SHRINE_GOLD, level);
      return { hp: Math.max(1, hero.hp - loss), gold: gold + reward, note: "The altar drinks. {n} gold appears.", value: reward };
    }
    case "buy": {
      const price = traderPrice(level);
      if (gold < price) return { hp: hero.hp, gold, note: "Not enough gold from this run.", value: 0 };
      const hp = heal(TRADER_HEAL);
      return { hp, gold: gold - price, note: "You drink the draught: +{n} HP.", value: hp - hero.hp };
    }
    case "open": {
      if (rng() < CACHE_LUCK) {
        const reward = scaledGold(CACHE_GOLD, level);
        return { hp: hero.hp, gold: gold + reward, note: "The chest holds {n} gold.", value: reward };
      }
      const loss = Math.round(hero.maxHp * CACHE_TRAP);
      const hp = Math.max(1, hero.hp - loss);
      return { hp, gold, note: "A trap! You lose {n} HP.", value: hero.hp - hp };
    }
    default:
      return { hp: hero.hp, gold, note: "", value: 0 };
  }
}

/** Метка события на полу: святилище — свечи, торговец — весы, сундук — окованный ящик. */
export function drawEventPad(
  ctx: CanvasRenderingContext2D,
  box: { ox: number; oy: number; size: number },
  event: RoomEvent,
  spent: boolean,
  time: number,
): void {
  const { size } = box;
  const cx = box.ox + (event.cell.x + 0.5) * size;
  const cy = box.oy + (event.cell.y + 0.5) * size;
  const pulse = spent ? 0 : 0.5 + 0.5 * Math.sin(time / 520);
  ctx.save();
  ctx.translate(cx, cy);
  const glow = event.kind === "shrine" ? "242, 197, 82" : event.kind === "trader" ? "120, 200, 140" : "200, 120, 230";
  ctx.globalAlpha = spent ? 0.45 : 1;
  ctx.fillStyle = `rgba(${glow}, ${0.12 + 0.1 * pulse})`;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(${glow}, ${0.5 + 0.35 * pulse})`;
  ctx.lineWidth = Math.max(1.5, size * 0.04);
  ctx.stroke();
  const u = size / 100;
  ctx.lineWidth = Math.max(1.5, 4 * u);
  ctx.lineJoin = "round";
  if (event.kind === "shrine") {
    ctx.fillStyle = "#5a4a3a";
    ctx.fillRect(-22 * u, 4 * u, 44 * u, 16 * u);
    ctx.fillStyle = "#e9dcc0";
    for (const x of [-14, 0, 14]) {
      const h = x === 0 ? 20 : 14;
      ctx.fillRect((x - 3) * u, (4 - h) * u, 6 * u, h * u);
      if (!spent) {
        ctx.fillStyle = `rgba(255, 200, 90, ${0.7 + 0.3 * pulse})`;
        ctx.beginPath();
        ctx.ellipse(x * u, (4 - h - 5) * u, 3 * u, 5 * u, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e9dcc0";
      }
    }
  } else if (event.kind === "trader") {
    ctx.strokeStyle = "#cdb27a";
    ctx.beginPath();
    ctx.moveTo(0, -24 * u);
    ctx.lineTo(0, 20 * u);
    ctx.moveTo(-14 * u, 20 * u);
    ctx.lineTo(14 * u, 20 * u);
    ctx.moveTo(-24 * u, -14 * u);
    ctx.lineTo(24 * u, -14 * u);
    ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 24 * u, -14 * u);
      ctx.lineTo(side * 16 * u, 2 * u);
      ctx.lineTo(side * 32 * u, 2 * u);
      ctx.closePath();
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#5b3b22";
    ctx.strokeStyle = "#a88a5a";
    ctx.beginPath();
    ctx.rect(-22 * u, -10 * u, 44 * u, 28 * u);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-22 * u, -10 * u);
    ctx.quadraticCurveTo(0, -30 * u, 22 * u, -10 * u);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = spent ? "#555" : `rgba(220, 150, 255, ${0.6 + 0.4 * pulse})`;
    ctx.fillRect(-4 * u, -2 * u, 8 * u, 10 * u);
  }
  ctx.restore();
}

/** Значок на карте этажа. */
export function drawEventMark(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: EventKind): void {
  ctx.save();
  ctx.fillStyle = kind === "shrine" ? "#e6c160" : kind === "trader" ? "#7cc48c" : "#c58be0";
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
