import { drawEventPad } from "./event-room.ts";
import { translateText } from "./i18n.ts";
import { TEXT_FONT } from "./fonts.ts";
import {
  alignWallPattern,
  backgroundFrame,
  boxAt,
  cellSize,
  createWallPattern,
  dressRoom,
  drawBarrel,
  drawKeg,
  drawChair,
  drawDoorBars,
  drawFurniture,
  drawRowObstacles,
  paintBackground,
  type Box,
  type Dressing,
} from "./dungeon.ts";
import { drawBlinkFx } from "./blink-draw.ts";
import { drawLighting } from "./lighting.ts";
import { DISSOLVE_MS, Impacts, Shake, breath, breathPhase, drawAsh, drawDissolving, flashColor, silhouette } from "./juice.ts";
import { drawElementParticles } from "./particles.ts";
import { drawLootGlow, lootPose, lootRarity } from "./loot-fx.ts";
import { ABILITY_MS, burstAge, drawAbilityBurst, drawHazardHint, drawHeroZones, drawWindupHint, type AbilityBurst } from "./ability-draw.ts";
import { drawExitPad, drawMapOverlay, drawMinimap, drawPortalPad, hitMapRoom, type MapHit, type MapView } from "./map.ts";
import { DAMAGE_INK, damageFan, damageLabel, type DamageHit } from "./damage-float.ts";
import { Motion, type Pose } from "./motion.ts";
import type { Door } from "../data/rooms.ts";
import { weaponBaseId, weaponById, weaponOf, type WeaponId } from "../data/weapons.ts";
import {
  DIRS,
  acolyteAuraCells,
  acolyteChanneling,
  activeHeroZones,
  attackCells,
  blinkCells,
  doorway,
  interactTarget,
  isBlocked,
  isPit,
  roomMonsters,
  type Cell,
  type Dir,
  type Fighter,
  type GroundKind,
  type RoomLayout,
  type RoomState,
} from "./sim.ts";
import type { Sprites } from "./sprites.ts";

/** Затемнение при входе в комнату, мс. */
const FADE_MS = 320;
/** Как быстро камера догоняет героя. Меньше — дольше и мягче. */
const CAMERA_FOLLOW = 5;
/** Падение героя и затягивание экрана кровью. Замедлено на 40% по просьбе дизайнера. */
const HERO_FALL_MS = 952;
const BLOOD_DELAY_MS = 280;
const BLOOD_MS = 1820;

export type { MapView };

/** Насколько видны сквозь высокий объект фигуры и эффекты пола, которые он закрывает. */
const BLEND_ACTOR_ALPHA = 0.5;
const BLEND_FLOOR_ALPHA = 0.85;
/** Сколько число урона летит вверх из фигуры. */
const FLOAT_MS = 860;

interface FlyingNumber {
  x: number;
  y: number;
  text: string;
  color: string;
  angle: number;
  start: number;
}

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

interface BloodSplat {
  x: number;
  y: number;
  r: number;
  rot: number;
  delay: number;
  /** 1 — круглая капля, больше — вытянутая, с хвостиком. */
  stretch: number;
}

function bloodRand(i: number): number {
  let n = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

/** Плотное пятно справа снизу и россыпь капель к левому верхнему углу. Один набор, чтобы не мигало. */
const BLOOD_SPLATS: BloodSplat[] = (() => {
  const origin = { x: 0.82, y: 0.78 };
  const spots: BloodSplat[] = [];
  for (let i = 0; i < 36; i += 1) {
    const angle = bloodRand(i + 3) * Math.PI * 2;
    const dist = Math.pow(bloodRand(i + 50), 0.42) * 0.2;
    spots.push({
      x: origin.x + Math.cos(angle) * dist,
      y: origin.y + Math.sin(angle) * dist * 0.72,
      r: 0.012 + bloodRand(i + 90) * 0.05,
      rot: angle,
      delay: dist * 0.2,
      stretch: 1 + bloodRand(i + 130) * 0.8,
    });
  }
  for (let i = 0; i < 180; i += 1) {
    const angle = -2.7 + bloodRand(i + 200) * 2.5;
    const dist = 0.06 + Math.pow(bloodRand(i + 280), 0.72) * 0.95;
    const fine = bloodRand(i + 360) < 0.62;
    const drip = !fine && bloodRand(i + 440) < 0.22;
    spots.push({
      x: origin.x + Math.cos(angle) * dist,
      y: origin.y + Math.sin(angle) * dist,
      r: fine ? 0.0012 + bloodRand(i + 520) * 0.0035 : 0.004 + bloodRand(i + 600) * 0.013,
      rot: angle + Math.PI,
      delay: 0.04 + dist * 0.5,
      stretch: drip ? 2.4 + bloodRand(i + 680) * 2.2 : fine ? 1 : 1.15 + bloodRand(i + 740) * 0.6,
    });
  }
  return spots;
})();

function drawBloodVeil(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number): void {
  if (amount <= 0) return;
  const unit = Math.min(width, height);
  ctx.save();
  ctx.fillStyle = `rgba(10, 0, 0, ${amount * 0.5})`;
  ctx.fillRect(0, 0, width, height);
  for (const spot of BLOOD_SPLATS) {
    const grow = (amount - spot.delay) / Math.max(0.08, 1 - spot.delay);
    if (grow <= 0) continue;
    const shown = Math.min(1, grow);
    const rx = spot.r * unit * (0.35 + 0.65 * shown);
    const ry = rx * spot.stretch;
    ctx.fillStyle = spot.r > 0.02 ? "rgba(196, 0, 4, 0.94)" : "rgba(230, 6, 8, 0.92)";
    ctx.beginPath();
    ctx.ellipse(spot.x * width, spot.y * height, rx, ry, spot.rot, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStrikeFlash(
  ctx: CanvasRenderingContext2D,
  box: Box,
  flash: { x: number; y: number; rot: number; a: number },
): void {
  const { size, ox, oy } = box;
  const cx = ox + (flash.x + 0.5) * size;
  const cy = oy + (flash.y + 0.42) * size;
  const len = size * 0.42 * (0.65 + 0.35 * flash.a);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(flash.rot);
  ctx.strokeStyle = `rgba(255, 236, 214, ${0.35 + 0.65 * flash.a})`;
  ctx.lineWidth = Math.max(2, size * 0.055);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-len, -len * 0.2);
  ctx.lineTo(len, len * 0.2);
  ctx.moveTo(-len * 0.62, len * 0.38);
  ctx.lineTo(len * 0.48, -len * 0.28);
  ctx.stroke();
  ctx.restore();
}

function drawGroundShadow(ctx: CanvasRenderingContext2D, px: number, py: number, size: number): void {
  ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
  ctx.beginPath();
  ctx.ellipse(px + size / 2, py + size * 0.86, size * 0.3, size * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Leap шага: тело вверх, в воздухе вытянуто, на земле чуть прижато. Тень остаётся на клетке. */
function stepJump(pose: Pose, size: number): { lift: number; sx: number; sy: number; shadow: number } {
  if (!pose.jump || pose.travel === null) return { lift: 0, sx: 1, sy: 1, shadow: 1 };
  const air = Math.sin(pose.travel * Math.PI);
  const squash = Math.cos(pose.travel * Math.PI * 2);
  return {
    lift: air * size * 0.22,
    sx: 1 + squash * 0.1,
    sy: 1 - squash * 0.12,
    shadow: 1 - air * 0.45,
  };
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  facing: Dir,
): void {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  if (facing === "left") ctx.scale(-1, 1);
  const pad = size * 0.08;
  ctx.drawImage(sprite, -size / 2 + pad, -size / 2 + pad, size - pad * 2, size - pad * 2);
  ctx.restore();
}

interface AttackPose {
  reach: number;
  along: number;
  rot: number;
  flash: number;
}

/** Жест удара на прогрессе 0..1. Покой рисуется отдельно. */
function attackPose(weapon: WeaponId, t: number): AttackPose {
  const wave = Math.sin(t * Math.PI);
  if (weapon === "sword") {
    const along = -1 + t * 2;
    return { reach: 0.72, along, rot: along * 0.55, flash: 0 };
  }
  if (weapon === "dual") {
    const half = t < 0.5 ? t * 2 : (t - 0.5) * 2;
    const poke = Math.sin(half * Math.PI);
    return { reach: 0.4 + poke * 0.72, along: 0.22, rot: -0.22, flash: poke };
  }
  if (weapon === "spear") return { reach: 0.48 + wave * 0.74, along: 0, rot: 0, flash: wave };
  if (weapon.startsWith("staff")) return { reach: 0.44 + wave * 0.5, along: 0, rot: -1.05 + wave * 1.45, flash: wave };
  const kick = t < 0.16 ? 0 : Math.sin(Math.min(1, (t - 0.16) / 0.22) * Math.PI);
  if (weapon === "rifle") return { reach: 0.74 - kick * 0.28, along: 0, rot: -kick * 0.42, flash: kick };
  if (weapon === "shotgun") return { reach: 0.58 - kick * 0.22, along: 0, rot: -kick * 0.5, flash: kick };
  return { reach: 0.5 - kick * 0.16, along: 0, rot: -kick * 0.28, flash: kick };
}

/** Патрон летит по линии удара. Дробовик — семь дробин конусом на пирамиду из двух шагов. */
function drawFlyingRound(
  ctx: CanvasRenderingContext2D,
  box: Box,
  room: RoomLayout,
  pose: Pose,
  facing: Dir,
  weapon: WeaponId,
  t: number,
): void {
  if (weapon !== "pistol" && weapon !== "rifle" && weapon !== "shotgun") return;
  const fly = Math.min(1, Math.max(0, (t - 0.04) / 0.72));
  if (fly <= 0) return;
  const fade = fly > 0.84 ? 1 - (fly - 0.84) / 0.16 : 1;
  const step = DIRS[facing];
  const side = facing === "up" || facing === "down" ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const shotgun = weapon === "shotgun";
  const range = weaponById(weapon).range;
  const lanes = shotgun ? [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1] : [0];
  const hop = stepJump(pose, box.size);
  const ox = box.ox + (pose.x + 0.5) * box.size;
  const oy = box.oy + (pose.y + 0.5) * box.size - hop.lift;
  const hx = Math.round(pose.x);
  const hy = Math.round(pose.y);
  let open = range;
  for (let i = 1; i <= range; i += 1) {
    if (isBlocked(room, hx + step.x * i, hy + step.y * i)) {
      open = i - 1;
      break;
    }
  }
  const travel = Math.max(0.55, open);
  for (const lane of lanes) {
    const along = 0.28 + fly * travel;
    const spread = lane * (shotgun ? 1.2 : 1) * Math.min(1, along / Math.max(1, travel));
    const px = ox + (step.x * along + side.x * spread) * box.size;
    const py = oy + (step.y * along + side.y * spread) * box.size;
    const tail = box.size * (shotgun ? 0.16 : 0.28);
    const dirX = step.x * along + side.x * spread;
    const dirY = step.y * along + side.y * spread;
    const span = Math.hypot(dirX, dirY) || 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineCap = "round";
    ctx.strokeStyle = shotgun ? "#f4efe4" : "#e7c98a";
    ctx.lineWidth = Math.max(2, box.size * (shotgun ? 0.035 : 0.055));
    ctx.beginPath();
    ctx.moveTo(px - (dirX / span) * tail, py - (dirY / span) * tail);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.fillStyle = "#fff8ea";
    ctx.beginPath();
    ctx.arc(px, py, Math.max(2.2, box.size * (shotgun ? 0.04 : 0.055)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawAttackFlash(ctx: CanvasRenderingContext2D, weapon: WeaponId, flash: number, size: number): void {
  if (flash < 0.05 || weapon === "sword") return;
  const gun = weapon === "pistol" || weapon === "rifle" || weapon === "shotgun";
  ctx.save();
  ctx.globalAlpha = flash;
  ctx.strokeStyle = gun ? "#f6e2b8" : "#f4f1ea";
  ctx.fillStyle = gun ? "rgba(255, 214, 140, 0.85)" : "rgba(244, 241, 234, 0.9)";
  ctx.lineWidth = Math.max(2, size * 0.045);
  ctx.lineCap = "round";
  if (weapon === "shotgun") {
    ctx.beginPath();
    ctx.moveTo(size * 0.16, 0);
    ctx.lineTo(size * 0.7, -size * 0.28);
    ctx.moveTo(size * 0.16, 0);
    ctx.lineTo(size * 0.78, 0);
    ctx.moveTo(size * 0.16, 0);
    ctx.lineTo(size * 0.7, size * 0.28);
    ctx.stroke();
  } else if (gun) {
    ctx.beginPath();
    ctx.arc(size * 0.28, 0, size * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(size * 0.32, 0);
    ctx.lineTo(size * (weapon === "rifle" ? 0.7 : 0.52), 0);
    ctx.stroke();
  } else if (weapon === "spear" || weapon.startsWith("staff") || weapon === "dual") {
    ctx.beginPath();
    ctx.moveTo(size * 0.12, 0);
    ctx.lineTo(size * 0.58, 0);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.26, -1.05, 1.05);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWeapon(
  ctx: CanvasRenderingContext2D,
  weapons: Readonly<Partial<Record<WeaponId, HTMLCanvasElement>>>,
  sword: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  facing: Dir,
  swing: number | null,
  weapon: WeaponId,
): void {
  const art = weapon === "dual" ? sword : (weapons[weapon] ?? sword);
  const place = (pose: AttackPose | null, mirror: number, spread = 0): void => {
    const step = DIRS[facing];
    const side = facing === "up" || facing === "down" ? { x: 1, y: 0 } : { x: 0, y: 1 };
    const along = (pose?.along ?? 0) * mirror + spread;
    const reach = pose?.reach ?? 0.46;
    const rot = (pose?.rot ?? 0) * mirror;
    const floatY = pose ? 0 : Math.sin(Date.now() / 240) * size * 0.1;
    ctx.save();
    ctx.translate(
      x + size / 2 + (step.x * reach + side.x * along * 0.85) * size,
      y + size / 2 + (step.y * reach + side.y * along * 0.85) * size + floatY,
    );
    if (facing === "left") ctx.scale(-1, 1);
    if (facing === "up") ctx.rotate(-Math.PI / 2);
    if (facing === "down") ctx.rotate(Math.PI / 2);
    ctx.rotate(rot);
    const held = weapon === "pistol" ? 0.5 : weapon === "dual" ? 0.82 : 1;
    const w = size * (pose ? 1.05 : 0.92) * held;
    const fit = w / Math.max(art.width, art.height);
    ctx.drawImage(art, (-art.width * fit) / 2, (-art.height * fit) / 2, art.width * fit, art.height * fit);
    if (pose && pose.flash > 0) drawAttackFlash(ctx, weapon, pose.flash, size);
    ctx.restore();
  };
  if (weapon === "dual") {
    const spread = 0.34;
    if (swing === null) {
      place(null, 1, spread);
      place(null, 1, -spread);
      return;
    }
    const pose = attackPose(weapon, swing);
    place({ ...pose, along: 0 }, 1, spread);
    place({ ...pose, along: 0, rot: -pose.rot }, 1, -spread);
    return;
  }
  if (swing === null) {
    place(null, 1);
    return;
  }
  if (weapon === "axe") {
    drawAxeSpin(ctx, art, x, y, size, swing);
    return;
  }
  place(attackPose(weapon, swing), 1);
}

function drawAxeSpin(
  ctx: CanvasRenderingContext2D,
  art: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  t: number,
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;
  const angle = -Math.PI / 2 + t * Math.PI * 2;
  const radius = size * 0.78;
  ctx.save();
  ctx.strokeStyle = "rgba(244, 241, 234, 0.55)";
  ctx.lineWidth = Math.max(2, size * 0.045);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, angle - 0.9, angle);
  ctx.stroke();
  ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  ctx.rotate(angle);
  const w = size * 1.05;
  const fit = w / Math.max(art.width, art.height);
  ctx.drawImage(art, (-art.width * fit) / 2, (-art.height * fit) / 2, art.width * fit, art.height * fit);
  ctx.restore();
}

/** Круги над головой: закрашенный — патрон в магазине, пустой — уже потрачен. */
function drawAmmoPips(ctx: CanvasRenderingContext2D, box: Box, pose: Pose, magazine: number, ammo: number): void {
  const hop = stepJump(pose, box.size);
  const r = Math.max(3.5, box.size * 0.075);
  const gap = r * 2.7;
  const cx = box.ox + (pose.x + 0.5) * box.size;
  const y = box.oy + pose.y * box.size - hop.lift - box.size * 0.2;
  const start = cx - ((magazine - 1) * gap) / 2;
  for (let i = 0; i < magazine; i += 1) {
    const x = start + i * gap;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = i < ammo ? "#f0e2c4" : "rgba(12, 10, 8, 0.72)";
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, box.size * 0.028);
    ctx.strokeStyle = i < ammo ? "#8a7044" : "#8d8678";
    ctx.stroke();
  }
}

function drawArmorBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, value: number): void {
  const s = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.46);
  ctx.lineTo(s * 0.48, -s * 0.26);
  ctx.lineTo(s * 0.4, s * 0.16);
  ctx.quadraticCurveTo(0, s * 0.52, -s * 0.4, s * 0.16);
  ctx.lineTo(-s * 0.48, -s * 0.26);
  ctx.closePath();
  ctx.fillStyle = "#3a414a";
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, size * 0.035);
  ctx.strokeStyle = "#24282e";
  ctx.stroke();
  ctx.fillStyle = "#f6f3ec";
  ctx.font = `700 ${Math.max(11, Math.floor(s * 0.5))}px ${TEXT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(value), 0, s * 0.02);
  ctx.restore();
}

function drawHpBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  hp: number,
  maxHp: number,
): void {
  const w = size * 0.78;
  const h = Math.max(5, size * 0.1);
  const left = cx - w / 2;
  ctx.fillStyle = "#1a1f27";
  ctx.fillRect(left, cy, w, h);
  const ratio = maxHp <= 0 ? 0 : Math.max(0, Math.min(1, hp / maxHp));
  ctx.fillStyle = "#d24a38";
  ctx.fillRect(left, cy, w * ratio, h);
}

/** Эффекты на полу: фигура оружия, клетки Blink и круг телепорта. Лежат под высокими объектами и просвечивают сквозь них. */
function drawFloorEffects(
  ctx: CanvasRenderingContext2D,
  box: Box,
  attacks: readonly Cell[],
  blinks: readonly Cell[],
  portal: Cell | null,
  time: number,
  exit: Cell | null = null,
  exitArt: HTMLCanvasElement | null = null,
  aura: readonly Cell[] = [],
): void {
  paintCells(ctx, box, attacks, time, (pulse) => `rgba(242, 193, 78, ${0.28 + 0.14 * pulse})`);
  paintCells(ctx, box, blinks, time, (pulse) => `rgba(42, 190, 170, ${0.3 + 0.12 * pulse})`);
  if (portal) drawPortalPad(ctx, box, portal, time);
  if (exit && exitArt) drawExitPad(ctx, box, exit, exitArt);
  paintCells(ctx, box, aura, time, (pulse) => `rgba(176, 36, 32, ${0.16 + 0.12 * pulse})`);
}

/** Цифра на клетке способности: сколько ходов монстра до удара. */
function drawAbilityMarks(
  ctx: CanvasRenderingContext2D,
  box: Box,
  telegraph: { turns: number; cells: readonly Cell[] } | null,
): void {
  if (!telegraph) return;
  const { size, ox, oy } = box;
  for (const cell of telegraph.cells) {
    const x = ox + cell.x * size;
    const y = oy + cell.y * size;
    const inset = Math.max(2, Math.round(size * 0.08));
    ctx.fillStyle = "rgba(176, 42, 36, 0.42)";
    ctx.fillRect(x + inset, y + inset, size - inset * 2, size - inset * 2);
    ctx.fillStyle = "#fff4e8";
    ctx.font = `700 ${Math.max(14, Math.floor(size * 0.52))}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(telegraph.turns), x + size / 2, y + size / 2);
  }
}

function paintCells(
  ctx: CanvasRenderingContext2D,
  box: Box,
  cells: readonly Cell[],
  time: number,
  color: (pulse: number) => string,
): void {
  if (cells.length === 0) return;
  const { size, ox, oy } = box;
  const pulse = 0.5 + 0.5 * Math.sin(time / 260);
  const inset = Math.max(2, Math.round(size * 0.05));
  ctx.fillStyle = color(pulse);
  for (const cell of cells) {
    ctx.fillRect(ox + cell.x * size + inset, oy + cell.y * size + inset, size - inset * 2, size - inset * 2);
  }
}

/** Горсть монет. Доля клетки: куча остаётся внутри тайла. */
const GOLD_SCALE = 0.68;

function drawCoin(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, cx: number, cy: number, size: number): void {
  const fit = (size * GOLD_SCALE) / Math.max(sprite.width, sprite.height);
  const w = sprite.width * fit;
  const h = sprite.height * fit;
  ctx.drawImage(sprite, cx - w / 2, cy - h / 2, w, h);
}

function drawInteractHint(ctx: CanvasRenderingContext2D, box: Box, cell: Cell): void {
  const font = Math.max(13, Math.floor(box.size * 0.28));
  ctx.save();
  ctx.font = `700 ${font}px Arial`;
  ctx.textBaseline = "middle";
  const key = "Space";
  const label = "Interact";
  const pad = font * 0.45;
  const keyW = ctx.measureText(key).width + pad * 2;
  const gap = font * 0.4;
  const labelW = ctx.measureText(translateText(label)).width;
  const h = font + pad;
  const total = keyW + gap + labelW;
  const x = box.ox + (cell.x + 0.5) * box.size - total / 2;
  const y = box.oy + cell.y * box.size - h - Math.max(4, box.size * 0.12);
  ctx.fillStyle = "rgba(12, 14, 18, 0.9)";
  ctx.fillRect(x, y, keyW, h);
  ctx.strokeStyle = "rgba(232, 214, 176, 0.75)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, keyW - 1, h - 1);
  ctx.fillStyle = "#f6f1e6";
  ctx.textAlign = "center";
  ctx.fillText(key, x + keyW / 2, y + h / 2);
  ctx.textAlign = "left";
  ctx.fillText(translateText(label), x + keyW + gap, y + h / 2);
  ctx.restore();
}

function drawChest(
  ctx: CanvasRenderingContext2D,
  box: Box,
  sprites: Sprites,
  chest: RoomState["chests"][number],
): void {
  const art = sprites.props[chest.kind];
  if (!art) return;
  const { size, ox, oy } = box;
  const fit = (size * (chest.open ? 0.62 : 0.84)) / Math.max(art.width, art.height);
  const w = art.width * fit;
  const h = art.height * fit;
  ctx.save();
  ctx.globalAlpha = chest.open ? 0.45 : 1;
  ctx.drawImage(art, ox + chest.x * size + (size - w) / 2, oy + chest.y * size + (size - h) / 2, w, h);
  ctx.restore();
}

/** Вещи на полу. Новая вещь подпрыгивает и вспыхивает цветом редкости, лежащая мягко светится. */
function drawLoot(
  ctx: CanvasRenderingContext2D,
  box: Box,
  sprites: Sprites,
  loot: RoomState["loot"],
  ageOf: (key: string) => number,
  time: number,
): void {
  for (const drop of loot) {
    const art =
      drop.kind === "weapon"
        ? sprites.weapons[weaponBaseId(drop.catalogId)]
        : drop.kind === "ability"
          ? sprites.abilities[drop.catalogId]
          : sprites.items[drop.catalogId];
    if (!art) continue;
    const { size, ox, oy } = box;
    const key = lootKey(drop);
    const pose = lootPose(ageOf(key));
    const cx = ox + (drop.x + 0.5) * size;
    const cy = oy + (drop.y + 0.55) * size;
    const seed = drop.x * 31 + drop.y * 17;
    drawLootGlow(ctx, cx, cy, size, lootRarity(drop.kind, drop.catalogId), pose.burst, time, seed);
    if (pose.lift > 0) {
      ctx.save();
      ctx.globalAlpha = 0.35 * (1 - pose.lift);
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.ellipse(cx, cy + size * 0.24, size * 0.22 * (1 - pose.lift * 0.5), size * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const fit = (size * 0.72 * pose.scale) / Math.max(art.width, art.height);
    const y = cy - pose.lift * size;
    ctx.drawImage(art, cx - (art.width * fit) / 2, y - (art.height * fit) / 2, art.width * fit, art.height * fit);
  }
}

function lootKey(drop: RoomState["loot"][number]): string {
  return `${drop.x},${drop.y},${drop.kind},${drop.catalogId}`;
}

function drawGold(
  ctx: CanvasRenderingContext2D,
  box: Box,
  sprite: HTMLCanvasElement,
  piles: readonly Cell[],
  hidden: (cell: Cell) => boolean,
): void {
  const { size, ox, oy } = box;
  for (const pile of piles) {
    if (hidden(pile)) continue;
    drawCoin(ctx, sprite, ox + (pile.x + 0.5) * size, oy + (pile.y + 0.58) * size, size);
  }
}

/** Сколько летит монета из бочки на клетку. */
const COIN_MS = 280;

interface CoinToss {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  start: number;
}

function drawCoinToss(ctx: CanvasRenderingContext2D, box: Box, sprite: HTMLCanvasElement, coin: CoinToss, time: number): void {
  const raw = (time - coin.start) / COIN_MS;
  if (raw <= 0 || raw >= 1) return;
  const t = 1 - (1 - raw) * (1 - raw);
  const x = coin.fromX + (coin.toX - coin.fromX) * t;
  const y = coin.fromY + (coin.toY - coin.fromY) * t;
  const dist = Math.hypot(coin.toX - coin.fromX, coin.toY - coin.fromY);
  const lift = Math.sin(raw * Math.PI) * (0.42 + 0.2 * dist);
  const { size, ox, oy } = box;
  const gx = ox + (x + 0.5) * size;
  const gy = oy + (y + 0.58) * size;
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(gx, gy + size * 0.16, size * 0.22, size * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  drawCoin(ctx, sprite, gx, gy - lift * size, size);
}

const SPORE_SCALE = 0.6;

const paintCache = new Map<string, HTMLCanvasElement>();

/** Градиент клетки собирается один раз на размер. Иначе забитый пол каждый кадр кормит сборщик мусора. */
function cachedPaint(key: string, w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const id = `${key}:${w}x${h}`;
  const found = paintCache.get(id);
  if (found) return found;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  const ctx = canvas.getContext("2d");
  if (ctx) paint(ctx);
  paintCache.set(id, canvas);
  return canvas;
}

function iceTile(size: number): HTMLCanvasElement {
  return cachedPaint("ice", size, size, (ctx) => {
    const sheet = ctx.createLinearGradient(0, 0, size, size);
    sheet.addColorStop(0, "rgba(244, 252, 255, 0.72)");
    sheet.addColorStop(0.4, "rgba(168, 214, 232, 0.34)");
    sheet.addColorStop(1, "rgba(72, 128, 160, 0.5)");
    ctx.fillStyle = sheet;
    ctx.fillRect(0, 0, size, size);
    const gloss = ctx.createRadialGradient(size * 0.32, size * 0.28, 0, size * 0.4, size * 0.4, size * 0.7);
    gloss.addColorStop(0, "rgba(255, 255, 255, 0.45)");
    gloss.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, size, size);
  });
}

function drawIceCell(ctx: CanvasRenderingContext2D, px: number, py: number, size: number, _x: number, _y: number): void {
  ctx.drawImage(iceTile(size), px, py, size, size);
}

function flameTile(): HTMLCanvasElement {
  return cachedPaint("flame", 32, 64, (ctx) => {
    const body = ctx.createLinearGradient(16, 64, 16, 0);
    body.addColorStop(0, "rgba(140, 28, 0, 0.15)");
    body.addColorStop(0.25, "rgba(230, 70, 10, 0.95)");
    body.addColorStop(0.62, "rgba(255, 170, 40, 0.9)");
    body.addColorStop(1, "rgba(255, 236, 180, 0.05)");
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, 32, 64);
  });
}

function fireBed(size: number): HTMLCanvasElement {
  return cachedPaint("firebed", size, size, (ctx) => {
    const bed = ctx.createRadialGradient(size * 0.5, size * 0.72, size * 0.05, size * 0.5, size * 0.7, size * 0.55);
    bed.addColorStop(0, "rgba(255, 120, 30, 0.55)");
    bed.addColorStop(1, "rgba(120, 20, 0, 0)");
    ctx.fillStyle = bed;
    ctx.fillRect(0, 0, size, size);
  });
}

function fireFrame(size: number, frame: number): HTMLCanvasElement {
  const height = Math.ceil(size * 1.7);
  return cachedPaint(`fireframe${frame}`, size, height, (ctx) => {
    const py = size * 0.7;
    ctx.fillStyle = "rgba(12, 6, 3, 0.62)";
    ctx.fillRect(0, py, size, size);
    ctx.drawImage(fireBed(size), 0, py, size, size);
    const flicker = 0.84 + 0.16 * Math.sin(frame * 1.4);
    for (let i = 0; i < 4; i += 1) {
      const tall = size * (0.48 + (i % 2) * 0.22) * flicker;
      const width = size * 0.16;
      const x = size * (0.28 + i * 0.16);
      const base = py + size * 0.82;
      ctx.drawImage(flameTile(), x - width, base - tall, width * 2, tall);
      const rise = (frame / 3 + i / 4) % 1;
      ctx.globalAlpha = 1 - rise;
      ctx.fillStyle = "#ffd27a";
      ctx.fillRect(size * (0.2 + i * 0.18), py + size * (0.7 - rise * 0.9), Math.max(1.5, size * 0.03), Math.max(1.5, size * 0.03));
    }
    ctx.globalAlpha = 1;
  });
}

function drawFireCell(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  time: number,
  x: number,
  y: number,
): void {
  const frame = Math.floor(time / 140 + x + y) % 3;
  ctx.drawImage(fireFrame(size, frame), px, py - size * 0.7, size, size * 1.7);
}

function oilGloss(): HTMLCanvasElement {
  return cachedPaint("oil", 64, 64, (ctx) => {
    const gloss = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gloss.addColorStop(0, "rgba(255, 220, 150, 0.45)");
    gloss.addColorStop(1, "rgba(255, 220, 150, 0)");
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function oilTile(size: number): HTMLCanvasElement {
  return cachedPaint("oiltile", size, size, (ctx) => {
    ctx.fillStyle = "rgba(10, 8, 6, 0.82)";
    ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.55, size * 0.42, size * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 120, 60, 0.35)";
    ctx.lineWidth = Math.max(1, size * 0.02);
    ctx.stroke();
  });
}

function drawOilCell(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  time: number,
  x: number,
  _y: number,
): void {
  ctx.drawImage(oilTile(size), px, py, size, size);
  const drift = Math.sin(time / 500 + x) * size * 0.012;
  const gloss = size * 0.44;
  ctx.drawImage(oilGloss(), px + size * 0.38 - gloss / 2, py + size * 0.4 + drift - gloss / 2, gloss, gloss);
}

function poisonDeep(size: number): HTMLCanvasElement {
  return cachedPaint("poison", size, size, (ctx) => {
    const deep = ctx.createRadialGradient(size * 0.5, size * 0.58, size * 0.05, size * 0.5, size * 0.55, size * 0.42);
    deep.addColorStop(0, "rgba(40, 70, 8, 0.35)");
    deep.addColorStop(1, "rgba(40, 70, 8, 0)");
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, size, size);
  });
}

function poisonMist(): HTMLCanvasElement {
  return cachedPaint("mist", 64, 64, (ctx) => {
    const mist = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    mist.addColorStop(0, "rgba(190, 230, 70, 0.28)");
    mist.addColorStop(1, "rgba(120, 170, 20, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function poisonFrame(size: number, frame: number): HTMLCanvasElement {
  const height = Math.ceil(size * 1.35);
  return cachedPaint(`poisonframe${frame}`, size, height, (ctx) => {
    const py = size * 0.35;
    ctx.fillStyle = "rgba(90, 140, 18, 0.62)";
    ctx.fillRect(0, py, size, size);
    ctx.drawImage(poisonDeep(size), 0, py, size, size);
    for (let i = 0; i < 3; i += 1) {
      const rise = (frame / 3 + i * 0.33) % 1;
      const mist = size * 0.44;
      ctx.globalAlpha = 1 - rise;
      ctx.drawImage(poisonMist(), size * (0.35 + i * 0.15) - mist / 2, py + size * (0.55 - rise * 0.4) - mist / 2, mist, mist);
    }
    ctx.globalAlpha = 1;
  });
}

function drawPoisonCell(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  time: number,
  x: number,
  y: number,
): void {
  const frame = Math.floor(time / 200 + x + y) % 3;
  ctx.drawImage(poisonFrame(size, frame), px, py - size * 0.35, size, size * 1.35);
}

function waterTile(size: number): HTMLCanvasElement {
  return cachedPaint("water", size, size, (ctx) => {
    const pool = ctx.createRadialGradient(size * 0.5, size * 0.56, size * 0.08, size * 0.5, size * 0.54, size * 0.5);
    pool.addColorStop(0, "rgba(18, 70, 140, 0.55)");
    pool.addColorStop(0.72, "rgba(50, 120, 190, 0.38)");
    pool.addColorStop(1, "rgba(50, 120, 190, 0.12)");
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, size, size);
    const shine = ctx.createRadialGradient(size * 0.4, size * 0.42, 0, size * 0.42, size * 0.48, size * 0.2);
    shine.addColorStop(0, "rgba(230, 246, 255, 0.45)");
    shine.addColorStop(1, "rgba(230, 246, 255, 0)");
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, size, size);
  });
}

function drawWaterCell(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  size: number,
  time: number,
  x: number,
  y: number,
): void {
  ctx.drawImage(waterTile(size), px, py, size, size);
  ctx.strokeStyle = "rgba(220, 240, 255, 0.35)";
  ctx.lineWidth = Math.max(1, size * 0.012);
  for (let i = 0; i < 2; i += 1) {
    const phase = (time / 700 + i / 2) % 1;
    ctx.globalAlpha = 0.45 * (1 - phase);
    ctx.beginPath();
    ctx.ellipse(px + size * 0.5, py + size * 0.55, size * (0.12 + phase * 0.2), size * (0.045 + phase * 0.05), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawGround(ctx: CanvasRenderingContext2D, box: Box, state: RoomState, time: number): void {
  const { size, ox, oy } = box;
  for (let y = 0; y < state.room.h; y += 1) {
    for (let x = 0; x < state.room.w; x += 1) {
      const cell = state.ground[y * state.room.w + x];
      if (!cell) continue;
      const px = ox + x * size;
      const py = oy + y * size;
      if (cell.kind === "ice") drawIceCell(ctx, px, py, size, x, y);
      else if (cell.kind === "fire") drawFireCell(ctx, px, py, size, time, x, y);
      else if (cell.kind === "oil") drawOilCell(ctx, px, py, size, time, x, y);
      else if (cell.kind === "poison") drawPoisonCell(ctx, px, py, size, time, x, y);
      else drawWaterCell(ctx, px, py, size, time, x, y);
    }
  }
}

/** Послушник бафает, пока не ставит шпили: тонкое красное кольцо и искры. */
function drawAcolyteBuff(ctx: CanvasRenderingContext2D, box: Box, pose: Pose, time: number): void {
  const hop = stepJump(pose, box.size);
  const cx = box.ox + (pose.x + 0.5) * box.size;
  const feet = box.oy + (pose.y + 0.84) * box.size;
  const rise = box.oy + (pose.y + 0.22) * box.size - hop.lift;
  const pulse = 0.5 + 0.5 * Math.sin(time / 380);
  ctx.save();
  ctx.strokeStyle = `rgba(176, 36, 32, ${0.35 + 0.3 * pulse})`;
  ctx.lineWidth = Math.max(1.5, box.size * 0.035);
  ctx.beginPath();
  ctx.ellipse(cx, feet, box.size * 0.32, box.size * 0.11, 0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i += 1) {
    const phase = (time / 860 + i / 4) % 1;
    const angle = i * 1.6 + time / 1500;
    ctx.globalAlpha = 0.3 + (1 - phase) * 0.6;
    ctx.fillStyle = i % 2 === 0 ? "#c43830" : "#e27872";
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(angle) * box.size * 0.2,
      rise + phase * (feet - rise),
      Math.max(1.6, box.size * 0.032),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

function acolyteBuffing(monster: Fighter): boolean {
  return acolyteChanneling(monster);
}
export class RoomRenderer {
  private background: { key: string; canvas: HTMLCanvasElement; box: Box; dressing: Dressing } | null = null;
  private pattern: { ctx: CanvasRenderingContext2D; value: CanvasPattern | null } | null = null;
  private readonly motion = new Motion();
  private camera: Cell | null = null;
  private lastTime = 0;
  private fadeStart = 0;
  private readonly shaker = new Shake();
  private readonly impacts = new Impacts();
  /** Время текущего кадра: им пользуются фигуры, которым его не передают явно. */
  private now = 0;
  private deaths: { monster: Fighter; x: number; y: number; start: number; seed: number }[] = [];
  private sawAlive = new Set<Fighter>();
  private heroDeathAt: number | null = null;
  private coins: CoinToss[] = [];
  /** Когда вещь появилась на полу. Вещи, лежавшие при входе в комнату, не подпрыгивают. */
  private lootSeen = new Map<string, number>();
  private lootPrimed = false;
  private ability: AbilityBurst[] = [];
  private numbers: FlyingNumber[] = [];
  private view: { box: Box; room: RoomLayout } | null = null;
  private mapHits: MapHit[] = [];
  private readonly layers = new Map<string, Layer>();

  /** Следующий кадр ставит фигуры и камеру сразу. Переход между комнатами и Blink. */
  resetCamera(): void {
    this.motion.snap();
    this.camera = null;
    this.shaker.reset();
    this.impacts.clear();
    this.deaths = [];
    this.sawAlive.clear();
    this.heroDeathAt = null;
    this.coins = [];
    this.ability = [];
    this.numbers = [];
    this.lootSeen.clear();
    this.lootPrimed = false;
  }

  /** Плашка поражения появляется, когда тело уже лежит. */
  lostReady(time = performance.now()): boolean {
    return this.heroFall(time) >= 1;
  }

  moving(): boolean {
    return this.motion.moving();
  }

  heroMoving(): boolean {
    return this.motion.heroMoving();
  }

  private takeHits(state: RoomState, hero: Pose, monsters: readonly Pose[], time: number): void {
    if (state.hits.length === 0) return;
    const groups = new Map<string, DamageHit[]>();
    for (const hit of state.hits) {
      const key = `${hit.x},${hit.y}`;
      const list = groups.get(key);
      if (list) list.push(hit);
      else groups.set(key, [hit]);
    }
    state.hits = [];
    for (const list of groups.values()) this.feelHits(state, list, time);
    for (const list of groups.values()) {
      list.forEach((hit, index) => {
        const text = damageLabel(hit.amount, hit.crit);
        if (!text) return;
        const at = this.hitAnchor(state, hero, monsters, hit);
        this.numbers.push({ x: at.x, y: at.y, text, color: DAMAGE_INK[hit.type], angle: damageFan(index, list.length), start: time });
      });
    }
  }

  /**
   * Отдача попаданий по одной клетке: вспышка цветом урона, отброс от бьющего, дрожь камеры.
   * Яд только вспыхивает: его тики не должны дёргать фигуру каждый ход.
   */
  private feelHits(state: RoomState, list: readonly DamageHit[], time: number): void {
    const first = list[0];
    if (!first) return;
    const crit = list.some((hit) => hit.crit);
    const strongest = list.reduce((a, b) => (b.amount > a.amount ? b : a), first);
    const type = strongest.type;
    const knock = type === "poison" ? 0 : type === "fire" ? 0.45 : crit ? 1.4 : 1;
    const color = flashColor(DAMAGE_INK[type], type === "physical");
    const hero = state.hero;
    if (hero.x === first.x && hero.y === first.y) {
      // Герою прилетело: толчок от ближайшего живого монстра.
      let from: Cell | null = null;
      let best = Infinity;
      for (const unit of roomMonsters(state)) {
        if (unit.hp <= 0) continue;
        const d = Math.abs(unit.x - hero.x) + Math.abs(unit.y - hero.y);
        if (d < best) {
          best = d;
          from = unit;
        }
      }
      const dx = from ? hero.x - from.x : 0;
      const dy = from ? hero.y - from.y : 1;
      this.impacts.mark(hero, dx, dy, color, knock, time);
      if (type !== "poison") this.shaker.hit(crit ? 0.8 : 0.55, time);
      return;
    }
    const target = roomMonsters(state).find((unit) => unit.x === first.x && unit.y === first.y);
    if (!target) return;
    this.impacts.mark(target, target.x - hero.x, target.y - hero.y, color, knock, time);
    if (type === "physical" || crit) this.shaker.hit(crit ? 0.5 : 0.25, time);
  }

  private hitAnchor(state: RoomState, hero: Pose, monsters: readonly Pose[], hit: DamageHit): { x: number; y: number } {
    if (state.hero.x === hit.x && state.hero.y === hit.y) return { x: hero.x, y: hero.y };
    const index = state.monsters.findIndex((unit) => unit.x === hit.x && unit.y === hit.y);
    const pose = index >= 0 ? monsters[index] : undefined;
    return pose ? { x: pose.x, y: pose.y } : { x: hit.x, y: hit.y };
  }

  /** Мгновенный перенос. Камера встаёт на клетку посадки, вспышки гаснут сами. */
  playBlink(from: Cell, to: Cell): void {
    this.motion.blinkTo(from, to, performance.now());
    this.camera = null;
  }

  /** Падение в обрыв и выход на ближайшую свободную клетку. */
  playFall(from: Cell, pit: Cell, land: Cell): void {
    this.motion.fall(from, pit, land, performance.now());
  }

  /** Короткое затемнение: герой прошёл в другую комнату. */
  flash(): void {
    this.fadeStart = performance.now();
  }

  /** Короткий толчок камеры. Срыв брони. */
  shake(): void {
    this.shaker.hit(1, performance.now());
  }

  mapRoomAt(px: number, py: number): number | null {
    return hitMapRoom(this.mapHits, px, py);
  }

  /** Квадрат клетки на холсте: рамка курсора геймпада. */
  cellRect(cell: Cell): { x: number; y: number; size: number } | null {
    if (!this.view) return null;
    const { box } = this.view;
    return { x: box.ox + cell.x * box.size, y: box.oy + cell.y * box.size, size: box.size };
  }

  cellAt(px: number, py: number): Cell | null {
    if (!this.view) return null;
    const { box, room } = this.view;
    const x = Math.floor((px - box.ox) / box.size);
    const y = Math.floor((py - box.oy) / box.size);
    if (x < 0 || y < 0 || x >= room.w || y >= room.h) return null;
    return { x, y };
  }

  /** Проём двери, даже если он нарисован за краем сетки комнаты. */
  doorMouthAt(px: number, py: number, doors: readonly Door[]): Cell | null {
    if (!this.view || doors.length === 0) return null;
    const { box } = this.view;
    let best: { cell: Cell; d: number } | null = null;
    for (const door of doors) {
      for (const cell of [door, doorway(door)]) {
        const cx = box.ox + (cell.x + 0.5) * box.size;
        const cy = box.oy + (cell.y + 0.5) * box.size;
        const d = Math.hypot(px - cx, py - cy);
        if (d > box.size * 0.9) continue;
        if (!best || d < best.d) best = { cell, d };
      }
    }
    return best?.cell ?? null;
  }

  /** Сторона тапа относительно героя. Попадание в его клетку — без шага. */
  directionAt(px: number, py: number, hero: Cell): Dir | null {
    if (!this.view) return null;
    const { box } = this.view;
    const dx = px - (box.ox + (hero.x + 0.5) * box.size);
    const dy = py - (box.oy + (hero.y + 0.5) * box.size);
    if (Math.hypot(dx, dy) < box.size * 0.45) return null;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "down" : "up";
  }

  paint(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RoomState,
    sprites: Sprites,
    swing: number | null,
    aimBlink: boolean,
    map: MapView | null = null,
    mapOpen = false,
    showAttacks = true,
  ): void {
    const room = state.room;
    const time = performance.now();
    this.now = time;
    if (state.strike) {
      this.motion.queueStrike(state.strike.from, state.strike.to);
      state.strike = null;
    }
    const heroCast = state.fx.some(
      (fx) => fx.act === "bolt" || fx.act === "ward" || fx.act === "blizzard" || fx.act === "arrow" || fx.act === "quake" || fx.act === "shard",
    );
    for (const fx of state.fx) {
      if (fx.kind === "dash" || fx.kind === "move") this.motion.queueRush(fx.from, fx.to, fx.act === "swoop");
      else if (fx.kind === "shot" && fx.act === "throw") this.motion.queueRush(fx.from, fx.to, true);
      this.ability.push({ ...fx, start: time });
    }
    state.fx = [];
    this.ability = this.ability.filter((burst) => burstAge(burst, time) < 1);
    const bodies = roomMonsters(state);
    const poses = this.motion.present(state.hero, bodies, time, heroCast ? ABILITY_MS : 0);
    this.takeHits(state, poses.hero, poses.monsters, time);
    this.numbers = this.numbers.filter((num) => time - num.start < FLOAT_MS);
    const blink = this.motion.blinkMark(time);
    const pop = blink ? Math.min(1, blink.t / 0.4) : null;
    const dying = this.noteDeaths(state, time);
    this.trackHeroDeath(state, time);
    this.takeCoins(state, time);
    const size = cellSize(width, height);
    const box = boxAt(width, height, size, this.follow(poses.hero, time));
    this.view = { box, room };

    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, width, height);
    const kick = this.kick(time);
    ctx.save();
    ctx.translate(kick.x, kick.y);
    const background = this.backgroundFor(state, size, sprites);
    ctx.drawImage(background.canvas, box.ox - background.box.ox, box.oy - background.box.oy);
    if (state.outcome !== "won") drawDoorBars(ctx, box, background.dressing);
    const pattern = this.patternFor(ctx, sprites);
    if (pattern) alignWallPattern(pattern, box, sprites);
    const blinks = aimBlink ? blinkCells(state) : (state.aim ?? []);
    const abilityAiming = !aimBlink && state.aim !== null;
    const attacks = showAttacks && state.outcome !== "lost" && !aimBlink && !abilityAiming ? attackCells(state) : [];
    const portal = map?.rooms[map.current]?.portal ?? null;
    const exit = map?.exit ?? null;
    drawGround(ctx, box, state, time);
    drawFloorEffects(ctx, box, attacks, blinks, portal, time, exit, sprites.exit, acolyteAuraCells(state));
    const event = map?.rooms[map.current]?.event ?? null;
    if (event) drawEventPad(ctx, box, event, map?.eventSpent ?? false, time);
    for (const barrel of state.barrels) drawBarrel(ctx, box, sprites, barrel.x, barrel.y);
    for (const keg of state.kegs) {
      const art = sprites.kegs[keg.element];
      if (art) drawKeg(ctx, box, art, keg.x, keg.y);
    }
    for (const chest of state.chests) drawChest(ctx, box, sprites, chest);
    drawGold(ctx, box, sprites.gold, state.piles, (pile) => this.coinInFlight(pile, time));
    this.noteLoot(state, time);
    drawLoot(ctx, box, sprites, state.loot, (key) => time - (this.lootSeen.get(key) ?? -Infinity), time);
    for (const coin of this.coins) drawCoinToss(ctx, box, sprites.gold, coin, time);

    const heroRow = Math.round(poses.hero.y);
    for (let row = 0; row < room.h; row += 1) {
      drawRowObstacles(ctx, box, room, sprites, pattern, row);
      for (const piece of state.furniture) {
        if (piece.y + piece.h - 1 === row) drawFurniture(ctx, box, sprites, piece);
      }
      for (const chair of state.chairs) {
        if (chair.y === row) drawChair(ctx, box, sprites, chair.x, chair.y);
      }
      bodies.forEach((monster, index) => {
        const pose = poses.monsters[index];
        if (monster.hp > 0 && pose && Math.round(pose.y) === row) {
          this.drawMonster(ctx, box, monster, pose, sprites, true);
          if (acolyteBuffing(monster)) drawAcolyteBuff(ctx, box, pose, time);
        }
      });
      for (const dead of dying) {
        if (Math.round(dead.pose.y) === row) this.drawMonster(ctx, box, dead.monster, dead.pose, sprites, true, dead.life, dead.seed);
      }
      if (heroRow === row) {
        this.drawHero(ctx, box, state.hero, poses.hero, sprites, state.weapon, swing, time, true, pop, isPit(room, Math.round(poses.hero.x), Math.round(poses.hero.y)));
      }
    }
    if (swing !== null) drawFlyingRound(ctx, box, room, poses.hero, state.hero.facing, state.weapon, swing);
    drawHeroZones(ctx, box, activeHeroZones(state), time);
    for (const burst of this.ability) drawAbilityBurst(ctx, box, burst, time);
    this.blendOccluded(ctx, width, height, box, state, sprites, swing, time, attacks, blinks, portal, exit, poses.hero, poses.monsters, pop, dying);
    if (blink) drawBlinkFx(ctx, box, state.hero, blink, sprites);
    const flash = this.motion.strikeFlash(time);
    if (flash) drawStrikeFlash(ctx, box, flash);

    for (const hazard of state.hazards) {
      drawHazardHint(ctx, box, hazard, time);
      drawAbilityMarks(ctx, box, hazard);
    }
    for (const monster of bodies) {
      if (monster.hp > 0 && monster.windup) drawWindupHint(ctx, box, monster, monster.windup, time);
      if (monster.hp > 0) drawAbilityMarks(ctx, box, monster.windup);
    }
    drawLighting(ctx, width, height, box, background.dressing.torches, poses.hero, state, time);
    drawElementParticles(ctx, box, state, time);
    bodies.forEach((monster, index) => {
      const pose = poses.monsters[index];
      if (monster.hp <= 0 || !pose || monster.mode === "gone" || monster.mode === "under" || monster.mode === "air") return;
      const cx = box.ox + (pose.x + 0.5) * box.size;
      const my = box.oy + pose.y * box.size;
      if (monster.mode !== "passive") {
        if (monster.maxShield > 0) drawArmorBadge(ctx, cx, my - box.size * 0.16, box.size, monster.shield);
        drawHpBar(ctx, cx, my + box.size * 0.84, box.size, monster.hp, monster.maxHp);
      }
    });
    if (state.hero.hp > 0) {
      const worn = weaponById(state.weapon);
      if (worn.magazine !== null) drawAmmoPips(ctx, box, poses.hero, worn.magazine, state.ammo ?? worn.magazine);
    }
    for (const num of this.numbers) drawDamageNumber(ctx, box, num, time);
    const interact = interactTarget(state, exit);
    if (interact) drawInteractHint(ctx, box, interact.cell);
    ctx.restore();
    if (map && !mapOpen) drawMinimap(ctx, width, map);
    const fade = this.fadeStart ? 1 - (time - this.fadeStart) / FADE_MS : 0;
    if (fade > 0) {
      ctx.fillStyle = `rgba(5, 6, 10, ${fade})`;
      ctx.fillRect(0, 0, width, height);
    }
    this.mapHits = map && mapOpen ? drawMapOverlay(ctx, width, height, map) : [];
    drawBloodVeil(ctx, width, height, this.bloodAmount(time));
  }

  /**
   * Где высокий объект закрывает героя, монстра или эффект пола, они просвечивают сквозь него.
   * Объекты рисуются в маску, фигуры и эффекты — в отдельный слой, слой обрезается по маске и ложится поверх.
   * Там, где фигура стоит перед объектом, слой совпадает с уже нарисованной фигурой и ничего не меняет.
   */
  private blendOccluded(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    box: Box,
    state: RoomState,
    sprites: Sprites,
    swing: number | null,
    time: number,
    attacks: readonly Cell[],
    blinks: readonly Cell[],
    portal: Cell | null,
    exit: Cell | null,
    heroPose: Pose,
    monsterPoses: readonly Pose[],
    pop: number | null,
    dying: readonly { monster: Fighter; pose: Pose; life: number; seed: number }[],
  ): void {
    const room = state.room;
    const mask = this.layer("mask", width, height);
    const blend = this.layer("blend", width, height);
    mask.ctx.clearRect(0, 0, width, height);
    for (let row = 0; row < room.h; row += 1) drawRowObstacles(mask.ctx, box, room, sprites, null, row);

    blend.ctx.clearRect(0, 0, width, height);
    blend.ctx.globalAlpha = BLEND_FLOOR_ALPHA;
    drawFloorEffects(blend.ctx, box, attacks, blinks, portal, time, exit, sprites.exit, acolyteAuraCells(state));
    blend.ctx.globalAlpha = BLEND_ACTOR_ALPHA;
    roomMonsters(state).forEach((monster, index) => {
      const pose = monsterPoses[index];
      if (monster.hp > 0 && pose) {
        this.drawMonster(blend.ctx, box, monster, pose, sprites, false);
        if (acolyteBuffing(monster)) drawAcolyteBuff(blend.ctx, box, pose, time);
      }
    });
    for (const dead of dying) this.drawMonster(blend.ctx, box, dead.monster, dead.pose, sprites, false, dead.life, dead.seed);
    this.drawHero(
      blend.ctx,
      box,
      state.hero,
      heroPose,
      sprites,
      state.weapon,
      swing,
      time,
      false,
      pop,
      isPit(room, Math.round(heroPose.x), Math.round(heroPose.y)),
    );
    blend.ctx.globalAlpha = 1;
    blend.ctx.globalCompositeOperation = "destination-in";
    blend.ctx.drawImage(mask.canvas, 0, 0);
    blend.ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(blend.canvas, 0, 0);
  }

  private layer(name: string, width: number, height: number): Layer {
    let layer = this.layers.get(name);
    if (!layer) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      layer = { canvas, ctx };
      this.layers.set(name, layer);
    }
    if (layer.canvas.width !== width || layer.canvas.height !== height) {
      layer.canvas.width = width;
      layer.canvas.height = height;
    }
    return layer;
  }

  private drawHero(
    ctx: CanvasRenderingContext2D,
    box: Box,
    hero: Fighter,
    pose: Pose,
    sprites: Sprites,
    weapon: WeaponId,
    swing: number | null,
    time: number,
    shadow: boolean,
    pop: number | null,
    sinking: boolean,
  ): void {
    const px = box.ox + pose.x * box.size;
    const groundY = box.oy + pose.y * box.size;
    const py = groundY + (sinking ? 0.22 : 0) * box.size;
    const hop = stepJump(pose, box.size);
    if (shadow && (pop === null || pop > 0)) {
      ctx.save();
      ctx.globalAlpha = (pop ?? 1) * (0.5 + 0.5 * hop.shadow);
      const cx = px + box.size / 2;
      const cy = groundY + box.size * 0.86;
      ctx.translate(cx, cy);
      ctx.scale(hop.shadow, hop.shadow);
      ctx.translate(-cx, -cy);
      drawGroundShadow(ctx, px, groundY, box.size);
      ctx.restore();
    }
    if (pop === 0) return;
    const resting = !pose.jump && pose.travel === null && hero.hp > 0;
    const bob = pose.jump ? 0 : Math.sin(time / 320) * box.size * 0.02;
    const impact = this.impacts.sample(hero, time);
    const drawX = px + impact.dx * box.size;
    const drawY = py - hop.lift + bob + impact.dy * box.size;
    ctx.save();
    if (resting) {
      const inhale = breath(time, 0);
      const anchorX = drawX + box.size / 2;
      const anchorY = drawY + box.size * 0.9;
      ctx.translate(anchorX, anchorY);
      ctx.scale(inhale.sx, inhale.sy);
      ctx.translate(-anchorX, -anchorY);
    }
    if (pop !== null) {
      const anchorX = px + box.size / 2;
      const anchorY = py + box.size * 0.82;
      ctx.globalAlpha = pop;
      ctx.translate(anchorX, anchorY);
      ctx.scale(0.25 + 0.75 * pop, 0.25 + 0.75 * pop);
      ctx.translate(-anchorX, -anchorY);
    }
    if (sinking) {
      const anchorX = px + box.size / 2;
      const anchorY = py + box.size * 0.7;
      ctx.translate(anchorX, anchorY);
      ctx.scale(0.62, 0.62);
      ctx.translate(-anchorX, -anchorY);
      ctx.globalAlpha *= 0.75;
    }
    if (pose.jump) {
      const anchorX = px + box.size / 2;
      const anchorY = drawY + box.size * 0.86;
      ctx.translate(anchorX, anchorY);
      ctx.scale(hop.sx, hop.sy);
      ctx.translate(-anchorX, -anchorY);
    }
    const fall = this.heroFall(time);
    if (fall > 0) {
      const anchorX = px + box.size / 2;
      const anchorY = drawY + box.size * 0.9;
      ctx.translate(anchorX, anchorY);
      ctx.rotate(fall * 1.15);
      ctx.translate(0, fall * box.size * 0.12);
      ctx.translate(-anchorX, -anchorY);
      ctx.globalAlpha *= 1 - fall * 0.2;
    }
    drawSprite(ctx, sprites.hero, drawX, drawY, box.size * 1.1, hero.facing);
    if (impact.flash > 0) {
      const base = ctx.globalAlpha;
      ctx.globalAlpha = base * impact.flash * 0.8;
      drawSprite(ctx, silhouette(sprites.hero, impact.color), drawX, drawY, box.size * 1.1, hero.facing);
      ctx.globalAlpha = base;
    }
    drawWeapon(ctx, sprites.weapons, sprites.sword, drawX, drawY, box.size, hero.facing, swing, weapon);
    ctx.restore();
  }

  private drawMonster(
    ctx: CanvasRenderingContext2D,
    box: Box,
    monster: Fighter,
    pose: Pose,
    sprites: Sprites,
    shadow: boolean,
    life = 1,
    seed = 0,
  ): void {
    if ((monster.mode === "gone" || monster.mode === "air") && life === 1) return;
    const time = this.now || performance.now();
    const px = box.ox + pose.x * box.size;
    const groundY = box.oy + pose.y * box.size;
    if (monster.mode === "under" && life === 1) {
      ctx.save();
      ctx.fillStyle = "rgba(74, 58, 40, 0.9)";
      ctx.beginPath();
      ctx.ellipse(px + box.size / 2, groundY + box.size * 0.72, box.size * 0.32, box.size * 0.13, 0, Math.PI, 0);
      ctx.fill();
      ctx.restore();
      return;
    }
    const hop = stepJump(pose, box.size);
    const impact = life === 1 ? this.impacts.sample(monster, time) : { dx: 0, dy: 0, flash: 0, color: "#fff" };
    const mx = px + impact.dx * box.size;
    const py = groundY - hop.lift + impact.dy * box.size;
    if (shadow) {
      ctx.save();
      ctx.globalAlpha = life * (0.5 + 0.5 * hop.shadow);
      const cx = px + box.size / 2;
      const cy = groundY + box.size * 0.86;
      ctx.translate(cx, cy);
      ctx.scale(hop.shadow, hop.shadow);
      ctx.translate(-cx, -cy);
      drawGroundShadow(ctx, px, groundY, box.size);
      ctx.restore();
    }
    const spore = monster.role === "spore";
    const closedChest = monster.role === "chest" && monster.mode === "passive";
    const art = closedChest
      ? (sprites.props.chest ?? sprites.monsters["16"] ?? sprites.monster)
      : (spore ? sprites.monsters["11"] : monster.kind ? sprites.monsters[monster.kind] : undefined) ?? sprites.monster;
    const scale = spore ? SPORE_SCALE : closedChest ? 0.84 : 1;
    const inset = (box.size * (1 - scale)) / 2;
    const facing = closedChest ? "right" : monster.facing;
    const figure = (target: CanvasRenderingContext2D): void => {
      target.save();
      if (pose.jump) {
        const anchorX = mx + box.size / 2;
        const anchorY = py + box.size * 0.86;
        target.translate(anchorX, anchorY);
        target.scale(hop.sx, hop.sy);
        target.translate(-anchorX, -anchorY);
      } else if (life === 1 && pose.travel === null && !closedChest) {
        // Дыхание в покое. Спящий дышит медленнее, оглушённый — часто и мелко.
        const rate = monster.mode === "sleep" ? 0.55 : monster.stun > 0 ? 1.8 : 1;
        const inhale = breath(time, breathPhase(monster), rate);
        const anchorX = mx + box.size / 2;
        const anchorY = py + box.size * 0.86;
        target.translate(anchorX, anchorY);
        target.scale(inhale.sx, inhale.sy);
        target.translate(-anchorX, -anchorY);
      }
      drawSprite(target, art, mx + inset, py + inset * 1.6, box.size * scale, facing);
      if (impact.flash > 0) {
        const base = target.globalAlpha;
        target.globalAlpha = base * impact.flash * 0.85;
        drawSprite(target, silhouette(art, impact.color), mx + inset, py + inset * 1.6, box.size * scale, facing);
        target.globalAlpha = base;
      }
      target.restore();
    };
    ctx.save();
    if (monster.stun > 0 && life === 1) ctx.globalAlpha *= 0.55;
    if (monster.mode === "sleep" && life === 1) ctx.globalAlpha *= 0.75;
    if (life < 1) {
      // Смерть: фигура рассыпается клетками, над ней поднимается пепел.
      const lift = box.size * 0.3;
      const bounds = { x: px - box.size * 0.1, y: py - lift, w: box.size * 1.2, h: box.size * 1.2 + lift };
      drawDissolving(ctx, bounds, 1 - life, seed, figure);
      if (shadow) drawAsh(ctx, { x: px, y: py, w: box.size, h: box.size }, 1 - life, seed);
    } else {
      figure(ctx);
    }
    ctx.restore();
  }

  /** Пока монстр был жив, запоминаем его. В кадр смерти он оседает и гаснет. */
  private noteDeaths(state: RoomState, time: number): { monster: Fighter; pose: Pose; life: number; seed: number }[] {
    for (const monster of roomMonsters(state)) {
      if (monster.hp > 0) this.sawAlive.add(monster);
      else if (this.sawAlive.has(monster) && !this.deaths.some((death) => death.monster === monster)) {
        this.sawAlive.delete(monster);
        this.deaths.push({ monster, x: monster.x, y: monster.y, start: time, seed: (monster.x * 73 + monster.y * 151 + Math.floor(time)) | 0 });
      }
    }
    this.deaths = this.deaths.filter((death) => time - death.start < DISSOLVE_MS);
    return this.deaths.map((death) => ({
      monster: death.monster,
      pose: { x: death.x, y: death.y, travel: null, jump: false },
      life: 1 - (time - death.start) / DISSOLVE_MS,
      seed: death.seed,
    }));
  }

  private noteLoot(state: RoomState, time: number): void {
    const present = new Set<string>();
    for (const drop of state.loot) {
      const key = lootKey(drop);
      present.add(key);
      if (!this.lootSeen.has(key)) this.lootSeen.set(key, this.lootPrimed ? time : -Infinity);
    }
    for (const key of [...this.lootSeen.keys()]) if (!present.has(key)) this.lootSeen.delete(key);
    this.lootPrimed = true;
  }

  private trackHeroDeath(state: RoomState, time: number): void {
    if (state.outcome !== "lost" && state.hero.hp > 0) {
      this.heroDeathAt = null;
      return;
    }
    if (this.heroDeathAt === null) this.heroDeathAt = time;
  }

  private heroFall(time: number): number {
    if (this.heroDeathAt === null) return 0;
    return Math.min(1, (time - this.heroDeathAt) / HERO_FALL_MS);
  }

  private bloodAmount(time: number): number {
    if (this.heroDeathAt === null) return 0;
    return Math.max(0, Math.min(1, (time - this.heroDeathAt - BLOOD_DELAY_MS) / BLOOD_MS));
  }

  private takeCoins(state: RoomState, time: number): void {
    for (const drop of state.drops) {
      this.coins.push({
        fromX: drop.from.x,
        fromY: drop.from.y,
        toX: drop.to.x,
        toY: drop.to.y,
        start: time,
      });
    }
    state.drops.length = 0;
    this.coins = this.coins.filter((coin) => time - coin.start < COIN_MS);
  }

  private coinInFlight(cell: Cell, time: number): boolean {
    return this.coins.some(
      (coin) => coin.toX === cell.x && coin.toY === cell.y && time - coin.start < COIN_MS,
    );
  }

  /** Затухающая дрожь в пикселях. Не сдвигает клетку под курсором. */
  private kick(time: number): { x: number; y: number } {
    return this.shaker.offset(time);
  }

  /** Камера догоняет нарисованного героя, а не прыгает вместе с началом шага. */
  private follow(hero: Cell, time: number): Cell {
    const dt = this.lastTime ? Math.min(0.05, (time - this.lastTime) / 1000) : 0;
    this.lastTime = time;
    if (!this.camera) {
      this.camera = { x: hero.x, y: hero.y };
      return this.camera;
    }
    const k = 1 - Math.exp(-dt * CAMERA_FOLLOW);
    this.camera.x += (hero.x - this.camera.x) * k;
    this.camera.y += (hero.y - this.camera.y) * k;
    if (Math.abs(hero.x - this.camera.x) < 0.002) this.camera.x = hero.x;
    if (Math.abs(hero.y - this.camera.y) < 0.002) this.camera.y = hero.y;
    return this.camera;
  }

  private backgroundFor(
    state: RoomState,
    size: number,
    sprites: Sprites,
  ): { canvas: HTMLCanvasElement; box: Box; dressing: Dressing } {
    const room = state.room;
    const exits = state.exits.map((door) => door.side).join(",");
    const key = `${room.id}|${room.theme}|${exits}|${size}`;
    if (this.background?.key === key) return this.background;
    const frame = backgroundFrame(room, size);
    const dressing = dressRoom(room, state.exits);
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext("2d");
    if (ctx) paintBackground(ctx, frame.box, room, dressing, sprites);
    this.background = { key, canvas, box: frame.box, dressing };
    return this.background;
  }

  private patternFor(ctx: CanvasRenderingContext2D, sprites: Sprites): CanvasPattern | null {
    if (this.pattern?.ctx === ctx) return this.pattern.value;
    this.pattern = { ctx, value: createWallPattern(ctx, sprites) };
    return this.pattern.value;
  }

}

/** 0° — вверх, положительный угол — вправо. Число стартует из фигуры и гаснет к концу. */
function drawDamageNumber(ctx: CanvasRenderingContext2D, box: Box, num: FlyingNumber, time: number): void {
  const t = (time - num.start) / FLOAT_MS;
  if (t < 0 || t > 1) return;
  const rise = 1 - (1 - t) ** 2;
  const rad = ((num.angle - 90) * Math.PI) / 180;
  const dist = box.size * 2.1 * rise;
  const x = box.ox + (num.x + 0.5) * box.size + Math.cos(rad) * dist;
  const y = box.oy + (num.y + 0.42) * box.size + Math.sin(rad) * dist;
  ctx.save();
  ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
  ctx.font = `700 ${Math.max(16, box.size * 0.36)}px ${TEXT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, box.size * 0.045);
  ctx.strokeStyle = "rgba(8, 6, 4, 0.92)";
  ctx.strokeText(num.text, x, y);
  ctx.fillStyle = num.color;
  ctx.fillText(num.text, x, y);
  ctx.restore();
}
