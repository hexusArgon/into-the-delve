import { RoomRenderer } from "./view.ts";
import { nudgeLesson } from "./lesson-nudge.ts";
import { RunTallyKeeper } from "./run-tally.ts";
import { resolveEvent, TRADER_STOCK } from "./event-room.ts";
import { openEventDialog } from "./event-view.ts";
import { t } from "./i18n.ts";
import { playUi } from "./ui-sound.ts";
import { loadSprites, type Sprites } from "./sprites.ts";
import { abilityAim, arrowBeam, attack, blink, blinkCells, castHeroAbility, face, interactTarget, livingMonsters, nearestAim, onBoard, reload, roomMonsters, step, useChest, usePickup, usePortal, wait, weaponAim, type Dir, type RoomState } from "./sim.ts";
import { heroAuras, monsterAuras, type Aura } from "./statuses.ts";
import { monsterById, strikeElement, type DamageType } from "../data/monsters.ts";
import { abilityView } from "../data/hero-abilities.ts";
import { bitmapSize, nextPixelScale, pixelCeiling } from "./pixel-scale.ts";
import { bindAbilityTip, bindTip, dismissTipsOnPress, hideTip } from "./tip.ts";
import { EMPTY_GEAR, type GearBonus } from "../data/items.ts";
import type { Loadout } from "../data/instances.ts";
import type { RunAbility } from "../data/hero-abilities.ts";
import type { WeaponId } from "../data/weapons.ts";
import { WEAPONS, weaponById } from "../data/weapons.ts";
import { createRun, syncRun, teleport, travel, type Run } from "./floor.ts";
import { MINIMAP_MARGIN, canvasScale, minimapFrame, minimapPanel } from "./map.ts";
import { playAbility } from "./ability-sfx.ts";
import { playAutomatonSwap, playAutomatonDeath, playBarrelFire, playBarrelIce, playBarrelOil, playBarrelPoison, playBarrelWater, playFootstep, playHeroDeath, playMonsterCue, playReload, playShieldBreak, playWeaponSound, preloadSwordBlows, soundContext } from "./sfx.ts";
import { installDungeonMusic, preloadTracks } from "./music.ts";
import { openSettings } from "./settings-view.ts";
import { openCharacter } from "./character-view.ts";
import { coarsePointer, isSwingStep, lessonAdvance, lessonAllows, lessonText, lessonWeapon, tutorialRun, type LessonEvent, type LessonHooks, type LessonStep } from "./tutorial.ts";
import { paintWeaponIcon } from "./hub.ts";
import { loadingVeil } from "./loading-view.ts";
import "./ui.css";
import { enterScreen } from "./transition.ts";

/** Повтор шага, пока зажаты WASD или стрелки. */
const HOLD_STEP_MS = 200;

function shownHp(value: number): string {
  return String(Math.trunc(value));
}

function sharpSquare(canvas: HTMLCanvasElement, css: number): void {
  const size = bitmapSize(css, window.devicePixelRatio || 1);
  canvas.width = size;
  canvas.height = size;
}

const MOVE_KEYS: Record<string, Dir> = {
  KeyW: "up",
  KeyA: "left",
  KeyS: "down",
  KeyD: "right",
  ArrowUp: "up",
  ArrowLeft: "left",
  ArrowDown: "down",
  ArrowRight: "right",
};

function abilitySlotFromKey(event: KeyboardEvent): number {
  const digit = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(event.code);
  if (digit >= 0) return digit;
  const pad = ["Numpad1", "Numpad2", "Numpad3", "Numpad4"].indexOf(event.code);
  if (pad >= 0) return pad;
  if (event.key === "1" || event.key === "2" || event.key === "3" || event.key === "4") {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return -1;
    return Number(event.key) - 1;
  }
  return -1;
}

function paintAbilityIcon(canvas: HTMLCanvasElement, art: HTMLCanvasElement | undefined): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!art) return;
  const fit = Math.min(canvas.width / art.width, canvas.height / art.height);
  const w = art.width * fit;
  const h = art.height * fit;
  ctx.drawImage(art, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
}

function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

function prompt(key: string, label: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "dungeon-prompt";
  const kbd = document.createElement("kbd");
  kbd.textContent = key;
  const text = document.createElement("span");
  text.textContent = label;
  row.append(kbd, text);
  return row;
}

function promptButton(key: string, label: string, onClick: () => void): HTMLButtonElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "dungeon-prompt";
  row.append(...prompt(key, label).childNodes);
  row.addEventListener("click", onClick);
  return row;
}

const CLOCKWISE: readonly Dir[] = ["up", "right", "down", "left"];

function paintBlinkIcon(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const cx = canvas.width / 2;
  const cy = canvas.height / 2 - 2;
  const r = canvas.width * 0.26;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = "#1f6f72";
  ctx.strokeStyle = "#d4bc82";
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
}

export class RoomController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly goldText: HTMLElement;
  private readonly goldIcon: HTMLCanvasElement;
  private readonly renderer = new RoomRenderer();
  private sprites: Sprites | null = null;
  private seed = newSeed();
  private readonly weapon: WeaponId;
  private readonly gear: GearBonus;
  private readonly weaponHit: number | null;
  private readonly abilities: (RunAbility | null)[];
  private abilitySlot: number | null = null;
  private run: Run;
  private running = false;
  /** Номер запланированного кадра. Не 0 — цикл уже идёт, второй не запускается. */
  private frame = 0;
  private ready = false;
  private paintLoad: ((ratio: number) => void) | null = null;
  private swinging = false;
  private heroRattled = false;
  private diedByFall = false;
  private choosingBlink = false;
  private aimingWeapon = false;
  private weaponSlot: HTMLElement | null = null;
  private mapClose: HTMLButtonElement | null = null;
  private readonly reloadPrompt: HTMLButtonElement;
  private readonly coarse = coarsePointer();
  private mapOpen = false;
  private swing: number | null = null;
  private readonly heldMoves = new Map<string, Dir>();
  private arrowPointer: number | null = null;
  private fullscreenButtonEl: HTMLButtonElement | null = null;
  private shiftHeld = false;
  private lastMoveAt = 0;
  private moveTimer = 0;
  private readonly portrait: HTMLCanvasElement;
  private readonly heroAurasRow: HTMLElement;
  private readonly focusAuras: HTMLElement;
  private hover: { x: number; y: number } | null = null;
  private pinnedMonster: RoomState["monsters"][number] | null = null;
  private readonly hpFill: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly mpFill: HTMLElement;
  private readonly mpText: HTMLElement;
  private readonly listeners = new Set<() => void>();
  private readonly abilityButtons: HTMLButtonElement[] = [];
  private readonly weaponIcon: HTMLCanvasElement;
  private readonly ammoBadge: HTMLElement;
  private readonly blinkButton: HTMLButtonElement;
  private readonly blinkBadge: HTMLElement;
  private readonly onKey: (event: KeyboardEvent) => void;
  private readonly onKeyUp: (event: KeyboardEvent) => void;
  private readonly onBlur: () => void;
  private readonly onResize: () => void;
  private resolutionQuery: MediaQueryList | null = null;
  private pixelScale = 1;
  private pixelCeiling = 0;
  private blockedScale = Number.POSITIVE_INFINITY;
  private frameSamples: number[] = [];
  private settleFrames = 0;
  private cssArea = 0;
  private readonly onHub?: () => void;
  private readonly host: HTMLElement;
  private floorsCleared = 0;
  private readonly tally = new RunTallyKeeper();
  private pause: HTMLElement | null = null;
  private character: HTMLElement | null = null;
  private readonly lesson: LessonHooks | null;
  private lessonStep: LessonStep = "move";
  private lessonCard: HTMLElement | null = null;
  private lessonText: HTMLElement | null = null;
  private lessonPicks: HTMLElement | null = null;
  private readonly lostPanel: HTMLElement | null = null;

  constructor(
    host: HTMLElement,
    onHub?: () => void,
    weapon: WeaponId = "sword",
    gear: GearBonus = EMPTY_GEAR,
    lesson: LessonHooks | null = null,
    weaponHit: number | null = null,
    abilities: (RunAbility | null)[] = [],
    private readonly adventure = 0,
    private readonly loadout: Loadout | null = null,
  ) {
    this.onHub = onHub;
    this.host = host;
    this.lesson = lesson;
    this.lessonStep = lesson?.step ?? "move";
    this.weapon = lesson ? lessonWeapon(this.lessonStep) : weapon;
    this.gear = lesson ? EMPTY_GEAR : gear;
    this.weaponHit = lesson ? null : weaponHit;
    this.abilities = lesson ? [] : abilities;
    this.run = lesson ? tutorialRun(this.lessonStep) : createRun(this.seed, weapon, gear, this.weaponHit, this.abilities, this.adventure);
    this.tally.observe(this.run.state, this.run.current);
    host.replaceChildren();
    enterScreen(host, "room", false);
    host.className = "dungeon";
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.height = "100%";
    host.style.position = "relative";

    this.canvas = document.createElement("canvas");
    this.canvas.style.flex = "1";
    this.canvas.style.width = "100%";
    this.canvas.style.minHeight = "0";
    this.canvas.style.touchAction = "none";
    this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("canvas");
    this.ctx = ctx;

    const bar = document.createElement("div");
    bar.className = "dungeon-hud";

    const left = document.createElement("div");
    left.className = "dungeon-hud-left";
    this.portrait = document.createElement("canvas");
    sharpSquare(this.portrait, 192);
    this.portrait.className = "dungeon-portrait-face";
    const portraitWrap = document.createElement("div");
    portraitWrap.className = "dungeon-portrait";
    const characterKey = document.createElement("button");
    characterKey.type = "button";
    characterKey.className = "dungeon-portrait-key";
    characterKey.textContent = "I";
    characterKey.setAttribute("aria-label", "Character");
    characterKey.addEventListener("click", () => this.toggleCharacter());
    portraitWrap.append(this.portrait, characterKey);
    const portraitStack = document.createElement("div");
    portraitStack.className = "dungeon-portrait-stack";
    if (this.coarse) portraitStack.append(this.movePad());
    portraitStack.append(portraitWrap);
    this.heroAurasRow = document.createElement("div");
    this.heroAurasRow.className = "dungeon-auras";
    this.focusAuras = document.createElement("div");
    this.focusAuras.className = "dungeon-focus";
    this.focusAuras.hidden = true;

    const bars = document.createElement("div");
    bars.className = "dungeon-bars";
    const barRow = (color: string): { row: HTMLElement; fill: HTMLElement; text: HTMLElement } => {
      const row = document.createElement("div");
      row.className = "dungeon-bar";
      // След: светлая полоса держит потерянное значение и догоняет заливку с задержкой.
      const trail = document.createElement("div");
      trail.className = "dungeon-bar-trail";
      const fill = document.createElement("div");
      fill.className = color;
      const ticks = document.createElement("div");
      ticks.className = "dungeon-bar-ticks";
      const text = document.createElement("span");
      text.className = "dungeon-bar-num";
      row.append(trail, fill, ticks, text);
      return { row, fill, text };
    };
    const hp = barRow("dungeon-hp");
    const mp = barRow("dungeon-mp");
    this.hpFill = hp.fill;
    this.hpText = hp.text;
    this.mpFill = mp.fill;
    this.mpText = mp.text;
    bars.append(this.heroAurasRow, hp.row, mp.row);

    const center = document.createElement("div");
    center.className = "dungeon-hud-center";
    const prompts = document.createElement("div");
    prompts.className = this.coarse ? "dungeon-prompts dungeon-touch-actions" : "dungeon-prompts";
    const reload = this.coarse ? this.phoneAction("Reload", () => this.doReload()) : promptButton("R", "Reload", () => this.doReload());
    this.reloadPrompt = reload;
    prompts.append(
      this.coarse ? this.phoneAction("Turn", () => this.turnClockwise()) : prompt("Shift", "Turn"),
      this.coarse ? this.phoneAction("Wait", () => this.wait()) : prompt("X", "Wait"),
      reload,
    );
    center.append(prompts);

    const hands = this.mountGear();
    this.weaponIcon = hands.weaponIcon;
    this.ammoBadge = hands.ammoBadge;
    this.blinkButton = hands.blinkButton;
    this.blinkBadge = hands.blinkBadge;

    left.append(portraitStack, bars, this.mountAbilityBar());
    bar.append(left, center, hands.row);
    this.goldIcon = document.createElement("canvas");
    sharpSquare(this.goldIcon, 64);
    this.goldIcon.className = "dungeon-corner-coin";
    this.goldText = document.createElement("span");
    host.append(this.canvas, this.focusAuras, bar, this.mountCorner());
    dismissTipsOnPress(host, this.canvas);
    if (this.coarse) {
      const closeMap = document.createElement("button");
      closeMap.type = "button";
      closeMap.className = "dungeon-button dungeon-map-close";
      closeMap.textContent = "×";
      closeMap.setAttribute("aria-label", "Close map");
      closeMap.hidden = true;
      closeMap.addEventListener("click", () => {
        if (this.mapOpen) this.toggleMap();
      });
      this.mapClose = closeMap;
      host.append(closeMap);
    }
    const leave = lesson ? () => this.lesson?.dead(this.lessonStep) : onHub;
    if (leave) this.lostPanel = this.lostBanner(leave);
    if (this.lostPanel) host.append(this.lostPanel);
    if (lesson) this.mountLesson();

    this.canvas.addEventListener("pointerdown", (event) => this.onPointer(event));
    document.addEventListener("pointerdown", this.onAimPointer, true);
    this.canvas.addEventListener("pointermove", (event) => this.onHover(event));
    this.canvas.addEventListener("pointerleave", (event) => {
      if (this.coarse) return;
      const next = event.relatedTarget;
      if (next instanceof Node && this.focusAuras.contains(next)) return;
      this.hover = null;
      this.paintAuras();
    });
    this.focusAuras.addEventListener("pointerleave", (event) => {
      if (this.coarse) return;
      const next = event.relatedTarget;
      if (next instanceof Node && (this.canvas === next || this.canvas.contains(next))) return;
      this.hover = null;
      this.paintAuras();
    });
    this.onKey = (event) => this.handleKey(event);
    this.onKeyUp = (event) => this.handleKeyUp(event);
    this.onBlur = () => this.releaseMoves();
    this.onResize = () => this.resize();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.onResize);
    this.resize();
    host.append(this.loadingScreen());
    installDungeonMusic();
    this.refresh();
    void this.finishBoot();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): RoomState {
    return this.state;
  }

  get isLesson(): boolean {
    return this.lesson !== null;
  }

  /** Этажи, которые уже полностью зачищены. Текущий засчитан, если портал в хаб уже открыт. */
  get adventureLevel(): number {
    return this.floorsCleared + (this.run.exit ? 1 : 0);
  }

  /** Уровень, который выбрали в меню перед забегом. */
  get pickedLevel(): number {
    return this.adventure;
  }

  /** Портал в хаб уже открыт: этаж зачищен. */
  get floorCleared(): boolean {
    return this.run.exit !== null;
  }

  get carriedGold(): number {
    return this.state.carried;
  }

  /** Поднятые шмотки. С зачищенного этажа забирается и та, что ещё лежит на полу. */
  get spoils(): { kind: RoomState["found"][number]["kind"]; catalogId: string }[] {
    const list = this.state.found.map((item) => ({ kind: item.kind, catalogId: item.catalogId }));
    if (this.state.outcome === "won") {
      for (const loot of this.state.loot) list.push({ kind: loot.kind, catalogId: loot.catalogId });
    }
    return list;
  }

  /** Монстры, редкие, сундуки и комнаты событий за этот забег. */
  get runTally(): { kills: number; rares: number; chests: number; events: number } {
    this.tally.observe(this.state, this.run.current);
    return { kills: this.tally.kills, rares: this.tally.rares, chests: this.tally.chests, events: this.tally.events };
  }

  private commit(): void {
    if (!this.lesson) this.tally.observe(this.state, this.run.current);
    syncRun(this.run);
    if (!this.lesson || !this.run.exit) return;
    this.run.exit = null;
    this.state.note = this.state.note.replace("The hub portal is open.", "").trim();
  }

  private mountLesson(): void {
    const card = document.createElement("div");
    card.className = "dungeon-panel dungeon-lesson";
    const text = document.createElement("p");
    text.style.margin = "0";
    const picks = document.createElement("div");
    picks.style.display = "none";
    picks.style.flexWrap = "wrap";
    picks.style.gap = "calc(8 * var(--hud))";
    for (const weapon of WEAPONS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dungeon-button";
      button.style.padding = "calc(6 * var(--hud))";
      button.style.display = "flex";
      button.style.flexDirection = "column";
      button.style.alignItems = "center";
      button.style.gap = "calc(4 * var(--hud))";
      button.style.width = "calc(88 * var(--hud))";
      const canvas = document.createElement("canvas");
      sharpSquare(canvas, 48);
      canvas.style.width = "calc(48 * var(--hud))";
      canvas.style.height = "calc(48 * var(--hud))";
      const label = document.createElement("span");
      label.textContent = weapon.name;
      label.style.fontSize = "calc(12 * var(--hud))";
      button.append(canvas, label);
      button.addEventListener("click", () => {
        if (this.lessonStep !== "pick") return;
        this.lesson?.finish(weapon.id);
      });
      picks.append(button);
    }
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "dungeon-button";
    skip.style.padding = "calc(8 * var(--hud)) calc(12 * var(--hud))";
    skip.style.alignSelf = "flex-start";
    skip.textContent = "Skip";
    skip.addEventListener("click", () => this.lesson?.skip());
    card.append(text, picks, skip);
    this.lessonCard = card;
    this.lessonText = text;
    this.lessonPicks = picks;
    this.host.append(card);
    this.renderLesson();
  }

  private renderLesson(): void {
    if (!this.lessonText) return;
    this.lessonText.textContent = lessonText(this.lessonStep, this.coarse);
    if (this.lessonPicks) this.lessonPicks.style.display = this.lessonStep === "pick" ? "flex" : "none";
    this.paintLessonWeapons();
  }

  private paintLessonWeapons(): void {
    if (!this.sprites || !this.lessonPicks) return;
    const buttons = this.lessonPicks.querySelectorAll("button");
    WEAPONS.forEach((weapon, index) => {
      const canvas = buttons[index]?.querySelector("canvas");
      if (canvas instanceof HTMLCanvasElement) paintWeaponIcon(canvas, this.sprites?.weapons[weapon.id]);
    });
  }

  /** Смена типа между шагами урока не тратит ход. На R магазин пистолета уже не полный. */
  private syncLessonWeapon(): void {
    const id = lessonWeapon(this.lessonStep);
    const def = weaponById(id);
    const changed = this.state.weapon !== id;
    this.state.weapon = id;
    this.run.weapon = id;
    if (this.lessonStep === "reload") {
      const magazine = def.magazine ?? 1;
      if ((this.state.ammo ?? magazine) >= magazine) this.state.ammo = magazine - 1;
    } else if (changed || isSwingStep(this.lessonStep)) {
      this.state.ammo = def.magazine;
    }
    this.run.ammo = this.state.ammo;
    this.refresh();
  }

  private lessonAfter(event: LessonEvent): void {
    if (!this.lesson || this.state.outcome === "lost") return;
    const won = this.state.outcome === "won";
    const signal = this.lessonStep === "finish" && won ? "won" : event;
    const next = lessonAdvance(this.lessonStep, signal, won);
    if (next === this.lessonStep) return;
    this.lessonStep = next;
    this.releaseMoves();
    this.choosingBlink = false;
    this.syncLessonWeapon();
    this.renderLesson();
  }

  private get state(): RoomState {
    return this.run.state;
  }

  setRunning(running: boolean): void {
    this.running = running;
    if (!running) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      return;
    }
    if (this.frame === 0) this.loop();
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.releaseMoves();
    hideTip();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("resize", this.onResize);
    this.resolutionQuery?.removeEventListener("change", this.onResize);
    document.removeEventListener("fullscreenchange", this.onFullscreen);
    document.removeEventListener("pointerdown", this.onAimPointer, true);
    this.host.querySelector(".dungeon-event")?.remove();
    this.closeEvent = null;
  }

  private dropAbilityAim(): void {
    this.abilitySlot = null;
    this.state.aim = null;
  }

  face(dir: Dir): void {
    if (this.locked()) return;
    if (this.lesson && !lessonAllows(this.lessonStep, "face") && !isSwingStep(this.lessonStep)) return;
    this.aimingWeapon = false;
    const facing = this.state.hero.facing;
    const x = this.state.hero.x;
    const y = this.state.hero.y;
    this.choosingBlink = false;
    this.dropAbilityAim();
    face(this.state, dir);
    this.refresh();
    if (this.state.hero.facing !== facing && this.state.hero.x === x && this.state.hero.y === y) this.lessonAfter("face");
  }

  attack(): void {
    if (this.locked() || this.state.outcome === "lost") return;
    if (this.lesson && !lessonAllows(this.lessonStep, "attack")) return;
    this.dropAbilityAim();
    const worn = weaponById(this.state.weapon);
    if (worn.magazine !== null && (this.state.ammo ?? worn.magazine) === 0) {
      this.choosingBlink = false;
      const places = this.places();
      if (reload(this.state)) {
        playReload(worn.id, this.state.hero.facing);
        this.playMoves(places);
      }
      this.commit();
      this.refresh();
      return;
    }
    playWeaponSound(worn.id, this.state.hero.facing);
    this.swinging = true;
    const started = performance.now();
    const duration = worn.id === "dual" ? 380 : worn.magazine !== null ? 240 : worn.id === "axe" ? 340 : 300;
    const tick = (now: number): void => {
      const t = Math.min(1, (now - started) / duration);
      this.swing = t;
      this.draw();
      if (t < 1) {
        requestAnimationFrame(tick);
        return;
      }
      this.swing = null;
      this.swinging = false;
      const beforeHit = roomMonsters(this.state).map((monster) => ({ monster, hp: monster.hp, shield: monster.shield }));
      const places = this.places();
      const swung = attack(this.state);
      this.playMoves(places);
      let broke = false;
      for (const place of beforeHit) {
        const died = place.hp > 0 && place.monster.hp <= 0;
        if (died) {
          if (place.monster.kind === "21") playAutomatonDeath(place.monster.facing);
          else playMonsterCue(place.monster.kind, "death", place.monster.facing);
        }
        if (place.shield > 0 && place.monster.shield === 0) {
          if (!died) playMonsterCue(place.monster.kind, "pain", place.monster.facing);
          broke = true;
        }
      }
      if (broke) {
        playShieldBreak(this.state.hero.facing);
        this.renderer.shake();
      }
      this.commit();
      this.refresh();
      if (swung) this.lessonAfter("attack");
    };
    requestAnimationFrame(tick);
  }

  wait(): void {
    if (this.locked()) return;
    if (this.lesson && !lessonAllows(this.lessonStep, "wait")) return;
    this.choosingBlink = false;
    this.dropAbilityAim();
    const places = this.places();
    wait(this.state);
    this.playMoves(places);
    this.commit();
    this.refresh();
    this.lessonAfter("wait");
  }

  private locked(): boolean {
    return !this.ready || this.character !== null || this.swinging || this.renderer.moving();
  }

  /**
   * Шагу мешает только собственное движение героя. Монстры доигрывают свой ход и выпады
   * параллельно: иначе зажатая клавиша ждала их анимацию и герой шёл с паузами.
   */
  private stepLocked(): boolean {
    return !this.ready || this.character !== null || this.swinging || this.renderer.heroMoving();
  }

  private loadingScreen(): HTMLElement {
    const veil = loadingVeil();
    this.paintLoad = veil.setRatio;
    return veil.root;
  }

  private toggleCharacter(): void {
    if (this.character) {
      this.closeCharacter();
      return;
    }
    if (!this.ready || this.pause) return;
    this.releaseMoves();
    const veil = openCharacter(this.host, this.gear, this.weapon, this.loadout, this.sprites, () => this.closeCharacter());
    this.character = veil;
    this.host.append(veil);
  }

  private closeCharacter(): void {
    this.character?.remove();
    this.character = null;
  }

  private setLoad(ratio: number): void {
    this.paintLoad?.(ratio);
  }

  /** Спрайты, музыка и звуки. Ввод закрыт, пока полоса не дойдёт до конца и кадр не нарисован. */
  private async finishBoot(): Promise<void> {
    const ctx = soundContext();
    void ctx.resume();
    let sprites = 0;
    let tracks = 0;
    let sounds = 0;
    const paint = (): void => this.setLoad(sprites * 0.62 + tracks * 0.2 + sounds * 0.13);
    const veil = this.host.querySelector(".dungeon-loading");
    try {
      const art = await Promise.all([
        loadSprites((ratio) => {
          sprites = ratio;
          paint();
        }),
        preloadTracks((ratio) => {
          tracks = ratio;
          paint();
        }),
        preloadSwordBlows((ratio) => {
          sounds = ratio;
          paint();
        }),
      ]).then(([sprites]) => sprites);
      this.setLoad(0.97);
      this.sprites = art;
      const portrait = this.portrait.getContext("2d");
      if (portrait) {
        portrait.clearRect(0, 0, this.portrait.width, this.portrait.height);
        const face = art.hero;
        const crop = Math.min(face.width, face.height * 0.62);
        portrait.drawImage(face, (face.width - crop) / 2, 0, crop, crop, 0, 0, this.portrait.width, this.portrait.height);
      }
      this.paintLoadout();
      this.paintAbilityBar();
      this.paintLessonWeapons();
      this.paintGold(art.gold);
      this.draw();
      this.setLoad(1);
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    } finally {
      this.ready = true;
      veil?.remove();
      this.paintLoad = null;
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    if (event.key === "Shift") this.shiftHeld = false;
    this.heldMoves.delete(event.code);
  }

  private releaseMoves(): void {
    this.heldMoves.clear();
    this.arrowPointer = null;
    this.shiftHeld = false;
    if (this.moveTimer !== 0) {
      window.clearTimeout(this.moveTimer);
      this.moveTimer = 0;
    }
  }

  private moveDir(): Dir | null {
    let dir: Dir | null = null;
    for (const value of this.heldMoves.values()) dir = value;
    return dir;
  }

  /** Первый шаг сразу. Пока клавиша зажата, следующий — не раньше чем через 0,2 с и после конца анимации хода. */
  private holdStep(immediate: boolean): void {
    const dir = this.moveDir();
    if (!dir || this.pause || this.mapOpen || this.shiftHeld || this.stepLocked() || this.state.outcome === "lost") return;
    if (this.lesson && !lessonAllows(this.lessonStep, "step")) return;
    const now = performance.now();
    if (!immediate && now - this.lastMoveAt < HOLD_STEP_MS) return;
    this.lastMoveAt = now;
    this.walk(dir);
  }

  private pumpMove(): void {
    if (this.moveTimer !== 0 || !this.moveDir()) return;
    const tick = (): void => {
      this.moveTimer = 0;
      if (!this.moveDir() || this.state.outcome === "lost") return;
      try {
        this.holdStep(false);
      } finally {
        // Ошибка в шаге не должна обрывать цепочку: иначе зажатая клавиша перестаёт вести героя.
        if (this.moveDir() && this.moveTimer === 0 && (this.state.outcome as string) !== "lost") {
          const since = performance.now() - this.lastMoveAt;
          const wait = this.stepLocked() || this.shiftHeld || this.mapOpen ? 16 : Math.max(16, HOLD_STEP_MS - since);
          this.moveTimer = window.setTimeout(tick, wait);
        }
      }
    };
    this.moveTimer = window.setTimeout(tick, 32);
  }

  private walk(dir: Dir): void {
    if (this.stepLocked()) return;
    this.choosingBlink = false;
    this.dropAbilityAim();
    const from = { x: this.state.hero.x, y: this.state.hero.y };
    const places = this.places();
    step(this.state, dir);
    if (this.state.outcome === "lost") this.releaseMoves();
    this.commit();
    if (travel(this.run)) {
      if (!this.lesson) this.tally.observe(this.state, this.run.current);
      this.renderer.resetCamera();
      this.renderer.flash();
      this.voiceAggro();
    } else if (this.state.pitDrop) {
      if (this.state.outcome === "lost") this.diedByFall = true;
      this.renderer.playFall(from, this.state.pitDrop, { x: this.state.hero.x, y: this.state.hero.y });
      this.state.pitDrop = null;
    }
    this.playMoves(places);
    this.refresh();
    if (this.state.hero.x !== from.x || this.state.hero.y !== from.y || this.state.outcome === "won") this.lessonAfter("step");
    if (this.state.hero.x !== from.x || this.state.hero.y !== from.y) this.checkEvent();
  }

  private lostBanner(onHub: () => void): HTMLElement {
    const panel = document.createElement("div");
    panel.className = "dungeon-lost";
    panel.style.display = "none";
    panel.style.position = "absolute";
    panel.style.inset = "0";
    panel.style.zIndex = "20";
    panel.style.alignItems = "center";
    panel.style.justifyContent = "center";
    const card = document.createElement("div");
    card.className = "dungeon-lost-card";
    card.style.padding = "calc(24 * var(--hud))";
    card.style.display = "flex";
    card.style.flexDirection = "column";
    card.style.gap = "calc(12 * var(--hud))";
    card.style.alignItems = "flex-start";
    const title = document.createElement("div");
    title.className = "dungeon-title";
    title.textContent = "The run is over";
    title.style.fontSize = "calc(22 * var(--hud))";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dungeon-button dungeon-button-primary";
    button.textContent = "To the hub";
    button.style.padding = "calc(10 * var(--hud)) calc(16 * var(--hud))";
    button.style.cursor = "pointer";
    button.addEventListener("click", onHub);
    card.append(title, button);
    panel.append(card);
    return panel;
  }

  private voiceAggro(): void {
    const foe = livingMonsters(this.state)[0];
    if (!foe) return;
    playMonsterCue(foe.kind, "aggro", foe.facing);
  }

  private places(): { heroX: number; heroY: number; spots: { x: number; y: number }[] } {
    return {
      heroX: this.state.hero.x,
      heroY: this.state.hero.y,
      spots: roomMonsters(this.state).map((monster) => ({ x: monster.x, y: monster.y })),
    };
  }

  private playMoves(before: { heroX: number; heroY: number; spots: { x: number; y: number }[] }): void {
    if (before.heroX !== this.state.hero.x || before.heroY !== this.state.hero.y) {
      playFootstep(this.state.hero.facing, 0.13);
    }
    const now = roomMonsters(this.state);
    before.spots.forEach((spot, index) => {
      const monster = now[index];
      if (monster && (monster.x !== spot.x || monster.y !== spot.y)) playFootstep(monster.facing, 0.08);
    });
  }

  private syncArrowAim(): void {
    const ability = this.abilitySlot === null ? null : this.state.abilities[this.abilitySlot];
    if (!ability || ability.cast !== "arrow") return;
    this.state.aim = this.state.look ? arrowBeam(this.state, this.state.look) : [];
  }

  private onHover(event: PointerEvent): void {
    if (this.coarse) return;
    if (this.pause || this.mapOpen || this.state.outcome === "lost") {
      if (this.hover) {
        this.hover = null;
        this.paintAuras();
      }
      return;
    }
    const cell = this.cellFromEvent(event);
    const sameCell = cell?.x === this.hover?.x && cell?.y === this.hover?.y;
    if (!sameCell) {
      this.hover = cell;
      this.paintAuras();
    }
    if (this.coarse) return;
    const look = cell ? weaponAim(this.state.hero, cell) : null;
    const prev = this.state.look;
    if (look?.x === prev?.x && look?.y === prev?.y) return;
    this.state.look = look;
    this.syncArrowAim();
  }

  private onPointer(event: PointerEvent): void {
    if (this.character) return;
    if (this.pause) return;
    if (this.coarse && event.button === 0) {
      this.onCoarsePointer(event);
      return;
    }
    if (this.mapOpen) {
      this.onMapPointer(event);
      return;
    }
    if (this.locked() || this.state.outcome === "lost") return;
    const cell = this.cellFromEvent(event);
    if (this.abilitySlot !== null) {
      if (event.button === 2) {
        event.preventDefault();
        this.abilitySlot = null;
        this.state.aim = null;
        this.state.note = "Ability cancelled.";
        this.refresh();
        return;
      }
      if (event.button !== 0) return;
      const armed = this.state.abilities[this.abilitySlot];
      if (armed?.cast === "arrow") {
        if (!cell || !nearestAim(this.state.hero, cell)) return;
        this.state.look = nearestAim(this.state.hero, cell);
        const places = this.places();
        const cast = castHeroAbility(this.state, this.abilitySlot, cell);
        this.abilitySlot = null;
        this.state.aim = null;
        if (cast) {
          this.playMoves(places);
          this.commit();
        }
        this.refresh();
        return;
      }
      const aim = this.state.aim ?? [];
      if (cell && aim.some((spot) => spot.x === cell.x && spot.y === cell.y)) {
        const places = this.places();
        const cast = castHeroAbility(this.state, this.abilitySlot, cell);
        this.abilitySlot = null;
        this.state.aim = null;
        if (cast) {
          this.playMoves(places);
          this.commit();
        }
        this.refresh();
      }
      return;
    }
    if (event.button === 2) {
      event.preventDefault();
      this.toggleBlink();
      return;
    }
    if (event.button !== 0) return;
    const exit = this.run.exit;
    if (cell && exit && exit.room === this.run.current && cell.x === exit.cell.x && cell.y === exit.cell.y) {
      this.choosingBlink = false;
      this.leaveByPortal();
      return;
    }
    if (this.lesson && this.lessonStep === "blink") {
      if (this.choosingBlink && cell && blinkCells(this.state).some((spot) => spot.x === cell.x && spot.y === cell.y)) {
        this.choosingBlink = false;
        const from = { x: this.state.hero.x, y: this.state.hero.y };
        const before = this.state.blink;
        if (blink(this.state, cell.x, cell.y) && (this.state.hero.x !== from.x || this.state.hero.y !== from.y) && this.state.blink < before) {
          this.renderer.playBlink(from, { x: this.state.hero.x, y: this.state.hero.y });
          this.refresh();
          this.lessonAfter("blink");
        } else this.refresh();
      }
      return;
    }
    if (this.lesson && !lessonAllows(this.lessonStep, "attack")) return;
    if (this.choosingBlink && cell && blinkCells(this.state).some((spot) => spot.x === cell.x && spot.y === cell.y)) {
      this.choosingBlink = false;
      const from = { x: this.state.hero.x, y: this.state.hero.y };
      if (blink(this.state, cell.x, cell.y)) {
        this.renderer.playBlink(from, { x: this.state.hero.x, y: this.state.hero.y });
        this.lessonAfter("blink");
      }
      this.refresh();
      return;
    }
    this.choosingBlink = false;
    if (cell) this.state.look = weaponAim(this.state.hero, cell);
    const dir = cell ? this.dirToward(cell.x, cell.y) : null;
    if (dir) face(this.state, dir);
    this.attack();
  }

  private onMapPointer(event: PointerEvent): void {
    if (event.button !== 0 || this.locked()) return;
    const point = this.canvasPoint(event);
    const index = this.renderer.mapRoomAt(point.x, point.y);
    if (index === null) return;
    if (teleport(this.run, index)) {
      if (!this.lesson) this.tally.observe(this.state, this.run.current);
      this.mapOpen = false;
      this.choosingBlink = false;
      this.renderer.resetCamera();
      this.renderer.flash();
      this.voiceAggro();
    }
    this.refresh();
  }

  private onCoarsePointer(event: PointerEvent): void {
    if (this.locked() || this.state.outcome === "lost") return;
    const point = this.canvasPoint(event);
    if (this.minimapContains(point)) {
      this.toggleMap();
      return;
    }
    if (this.mapOpen) {
      this.onMapPointer(event);
      return;
    }
    const cell = this.renderer.cellAt(point.x, point.y);
    if (this.abilitySlot !== null || this.choosingBlink || this.aimingWeapon) hideTip();
    if (this.abilitySlot !== null) {
      this.confirmAbility(cell);
      return;
    }
    if (this.choosingBlink) {
      this.confirmBlink(cell);
      return;
    }
    if (this.aimingWeapon) {
      this.confirmWeapon(cell);
      return;
    }
    if (cell) {
      const monster = this.state.monsters.find((unit) => onBoard(unit) && unit.x === cell.x && unit.y === cell.y) ?? null;
      if (monster) {
        this.pinnedMonster = monster;
        hideTip();
        this.paintAuras();
      }
      this.phoneUseTile(cell);
    }
  }

  private minimapContains(point: { x: number; y: number }): boolean {
    const frame = minimapFrame(this.canvas.width, this.mapView(), canvasScale(this.canvas));
    if (!frame) return false;
    return point.x >= frame.x && point.x < frame.x + frame.w && point.y >= frame.y && point.y < frame.y + frame.h;
  }

  private toggleMap(): void {
    if (this.lesson && !lessonAllows(this.lessonStep, "map")) return;
    if (this.locked()) return;
    this.mapOpen = !this.mapOpen;
    this.choosingBlink = false;
    this.aimingWeapon = false;
    this.dropAbilityAim();
    this.refresh();
  }

  private phoneAction(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dungeon-button dungeon-touch-action";
    button.textContent = label;
    button.addEventListener("click", run);
    return button;
  }

  private turnClockwise(): void {
    const index = CLOCKWISE.indexOf(this.state.hero.facing);
    this.face(CLOCKWISE[(index + 1) % CLOCKWISE.length] ?? "up");
  }

  private movePad(): HTMLElement {
    const pad = document.createElement("div");
    pad.className = "dungeon-pad";
    for (const dir of ["up", "left", "right", "down"] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dungeon-arrow dungeon-arrow-${dir}`;
      button.setAttribute("aria-label", dir === "up" ? "Up" : dir === "down" ? "Down" : dir === "left" ? "Left" : "Right");
      button.innerHTML =
        '<svg viewBox="0 0 64 64" aria-hidden="true"><polygon points="32,7 57,30 45,30 45,57 19,57 19,30 7,30" fill="#fffef8" stroke="#e10600" stroke-width="5" stroke-linejoin="round"/></svg>';
      button.addEventListener("contextmenu", (event) => event.preventDefault());
      button.addEventListener("pointerdown", (event) => this.arrowDown(dir, event));
      button.addEventListener("pointerup", (event) => this.arrowUp(event));
      button.addEventListener("pointercancel", (event) => this.arrowUp(event));
      pad.append(button);
    }
    return pad;
  }

  private arrowDown(dir: Dir, event: PointerEvent): void {
    if (this.character || !this.ready) return;
    if (event.button !== 0) return;
    event.preventDefault();
    const button = event.currentTarget;
    if (button instanceof HTMLElement) {
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // A pointer that is already gone does not block the step.
      }
    }
    this.arrowPointer = event.pointerId;
    this.aimingWeapon = false;
    this.heldMoves.clear();
    this.heldMoves.set("touch-arrow", dir);
    this.holdStep(true);
    this.pumpMove();
  }

  private arrowUp(event: PointerEvent): void {
    if (this.arrowPointer !== event.pointerId) return;
    this.arrowPointer = null;
    this.heldMoves.delete("touch-arrow");
  }

  private phoneUseTile(cell: { x: number; y: number }): boolean {
    const chest = this.state.chests.find((item) => !item.open && item.x === cell.x && item.y === cell.y);
    if (chest) {
      if (useChest(this.state, cell.x, cell.y)) {
        this.commit();
        this.refresh();
      }
      return true;
    }
    const exit = this.run.exit;
    if (exit && exit.room === this.run.current && exit.cell.x === cell.x && exit.cell.y === cell.y) {
      if (!this.lesson) this.leaveByPortal();
      return true;
    }
    const loot = this.state.loot.find((item) => item.x === cell.x && item.y === cell.y);
    if (loot) {
      if (usePickup(this.state, cell.x, cell.y)) {
        this.commit();
        this.refresh();
      }
      return true;
    }
    return false;
  }

  private confirmWeapon(cell: { x: number; y: number } | null): void {
    if (!cell) return;
    const aim = weaponAim(this.state.hero, cell);
    if (!aim) return;
    this.state.look = aim;
    const dir = this.dirToward(cell.x, cell.y);
    if (dir) face(this.state, dir);
    this.aimingWeapon = false;
    this.attack();
  }

  private confirmBlink(cell: { x: number; y: number } | null): void {
    if (this.lesson && this.lessonStep === "blink") {
      if (cell && blinkCells(this.state).some((spot) => spot.x === cell.x && spot.y === cell.y)) {
        this.choosingBlink = false;
        const from = { x: this.state.hero.x, y: this.state.hero.y };
        const before = this.state.blink;
        if (blink(this.state, cell.x, cell.y) && (this.state.hero.x !== from.x || this.state.hero.y !== from.y) && this.state.blink < before) {
          this.renderer.playBlink(from, { x: this.state.hero.x, y: this.state.hero.y });
          this.refresh();
          this.lessonAfter("blink");
        } else this.refresh();
      }
      return;
    }
    if (cell && blinkCells(this.state).some((spot) => spot.x === cell.x && spot.y === cell.y)) {
      this.choosingBlink = false;
      const from = { x: this.state.hero.x, y: this.state.hero.y };
      if (blink(this.state, cell.x, cell.y)) {
        this.renderer.playBlink(from, { x: this.state.hero.x, y: this.state.hero.y });
        this.lessonAfter("blink");
      }
      this.refresh();
    }
  }

  private confirmAbility(cell: { x: number; y: number } | null): void {
    const slot = this.abilitySlot;
    if (slot === null) return;
    const armed = this.state.abilities[slot];
    if (!armed) return;
    if (armed.cast === "arrow") {
      if (!cell || !nearestAim(this.state.hero, cell)) return;
      this.state.look = nearestAim(this.state.hero, cell);
      const places = this.places();
      const cast = castHeroAbility(this.state, slot, cell);
      this.abilitySlot = null;
      this.state.aim = null;
      if (cast) {
        this.playMoves(places);
        this.commit();
      }
      this.refresh();
      return;
    }
    const aim = this.state.aim ?? [];
    if (cell && aim.some((spot) => spot.x === cell.x && spot.y === cell.y)) {
      const places = this.places();
      const cast = castHeroAbility(this.state, slot, cell);
      this.abilitySlot = null;
      this.state.aim = null;
      if (cast) {
        this.playMoves(places);
        this.commit();
      }
      this.refresh();
    }
  }

  private pressWeapon(): void {
    if (this.pause || this.mapOpen || this.locked() || this.state.outcome === "lost") return;
    if (this.lesson && this.lessonStep === "reload") {
      this.doReload();
      return;
    }
    if (this.aimingWeapon) {
      this.aimingWeapon = false;
      this.refresh();
      return;
    }
    if (this.lesson && !lessonAllows(this.lessonStep, "attack")) return;
    this.choosingBlink = false;
    this.dropAbilityAim();
    this.aimingWeapon = true;
    this.refresh();
  }

  private doReload(): void {
    if (this.lesson && !lessonAllows(this.lessonStep, "reload")) return;
    if (this.locked() || this.mapOpen || this.pause || this.state.outcome === "lost") return;
    this.choosingBlink = false;
    this.aimingWeapon = false;
    this.dropAbilityAim();
    const places = this.places();
    if (reload(this.state)) {
      playReload(this.state.weapon, this.state.hero.facing);
      this.playMoves(places);
      this.lessonAfter("reload");
    }
    this.commit();
    this.refresh();
  }

  private canvasPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (this.canvas.width / rect.width),
      y: (event.clientY - rect.top) * (this.canvas.height / rect.height),
    };
  }

  private cellFromEvent(event: PointerEvent): { x: number; y: number } | null {
    const point = this.canvasPoint(event);
    return this.renderer.cellAt(point.x, point.y);
  }

  private dirToward(x: number, y: number): Dir | null {
    const dx = x - this.state.hero.x;
    const dy = y - this.state.hero.y;
    if (dx === 0 && dy === 0) return null;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "down" : "up";
  }

  private mountCorner(): HTMLElement {
    const corner = document.createElement("div");
    corner.className = "dungeon-corner";
    if (!this.lesson) {
      const pause = document.createElement("button");
      pause.type = "button";
      pause.className = "dungeon-corner-pause";
      pause.textContent = "Pause";
      pause.addEventListener("click", () => this.togglePause());
      corner.append(pause);
    }
    if (this.coarse) corner.append(this.fullscreenButton());
    const purse = document.createElement("div");
    purse.className = "dungeon-corner-gold";
    purse.append(this.goldIcon, this.goldText);
    corner.append(purse);
    return corner;
  }

  private fullscreenButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dungeon-corner-pause";
    button.textContent = "Full";
    button.setAttribute("aria-label", "Fullscreen");
    button.addEventListener("click", () => void this.toggleFullscreen());
    this.fullscreenButtonEl = button;
    document.addEventListener("fullscreenchange", this.onFullscreen);
    return button;
  }

  private readonly onAimPointer = (event: PointerEvent): void => {
    if (!this.coarse || event.button !== 0) return;
    if (this.abilitySlot === null && !this.aimingWeapon && !this.choosingBlink) return;
    if (this.character || this.pause || this.mapOpen) return;
    const rect = this.canvas.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) return;
    const target = event.target;
    if (target === this.canvas) return;
    if (target instanceof Element && target.closest("button, .dungeon-corner, .dungeon-focus, .dungeon-hud, .dungeon-lesson, .dungeon-map-close")) return;
    this.onCoarsePointer(event);
  };

  private readonly onFullscreen = (): void => {
    const on = document.fullscreenElement !== null;
    if (!this.fullscreenButtonEl) return;
    this.fullscreenButtonEl.textContent = on ? "Exit" : "Full";
    this.fullscreenButtonEl.setAttribute("aria-pressed", on ? "true" : "false");
  };

  private async toggleFullscreen(): Promise<void> {
    const node = this.host as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (typeof node.requestFullscreen === "function") {
        await node.requestFullscreen({ navigationUI: "hide" });
        return;
      }
      node.webkitRequestFullscreen?.();
    } catch {
      // The page around the game can refuse fullscreen. The address bar stays.
    }
  }

  private paintGold(gold: HTMLCanvasElement): void {
    const ctx = this.goldIcon.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, this.goldIcon.width, this.goldIcon.height);
    ctx.drawImage(gold, 0, 0, this.goldIcon.width, this.goldIcon.height);
  }

  private togglePause(): void {
    if (this.host.querySelector(".dungeon-settings")) return;
    if (this.lesson) {
      nudgeLesson(this.host, "The menu opens after the lesson. Press Skip to end it and play on.");
      return;
    }
    if (this.pause) this.closePause();
    else this.openPause();
  }

  private openPause(): void {
    if (this.pause) return;
    this.releaseMoves();
    this.choosingBlink = false;
    this.dropAbilityAim();
    this.mapOpen = false;
    const veil = document.createElement("div");
    veil.className = "dungeon-pause";
    const panel = document.createElement("div");
    panel.className = "dungeon-panel dungeon-pause-panel";
    panel.addEventListener("click", (event) => event.stopPropagation());
    const title = document.createElement("h1");
    title.className = "dungeon-title";
    title.style.fontSize = "calc(28 * var(--hud))";
    title.style.margin = "0";
    title.textContent = "Menu";
    const resume = this.pauseButton("Resume", true, () => this.closePause());
    const settings = this.pauseButton("Settings", false, () => openSettings(this.host));
    const giveUp = this.pauseButton("Surrender", false, () => {
      this.closePause();
      this.onHub?.();
    });
    panel.append(title, resume, settings, giveUp);
    veil.addEventListener("click", () => this.closePause());
    veil.append(panel);
    this.pause = veil;
    this.host.append(veil);
    this.refresh();
  }

  private closePause(): void {
    this.pause?.remove();
    this.pause = null;
    this.refresh();
  }

  private pauseButton(label: string, primary: boolean, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = primary ? "dungeon-button dungeon-button-primary" : "dungeon-button";
    button.textContent = label;
    button.addEventListener("click", run);
    return button;
  }

  private mountGear(): {
    row: HTMLElement;
    weaponIcon: HTMLCanvasElement;
    ammoBadge: HTMLElement;
    blinkButton: HTMLButtonElement;
    blinkBadge: HTMLElement;
  } {
    const row = document.createElement("div");
    row.className = "dungeon-hud-right";

    const weapon = document.createElement(this.coarse ? "button" : "div");
    weapon.className = "dungeon-slot dungeon-gear-slot";
    if (weapon instanceof HTMLButtonElement) {
      weapon.type = "button";
      weapon.classList.add("dungeon-weapon-aim");
      weapon.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        this.pressWeapon();
      });
    }
    this.weaponSlot = weapon;
    const weaponIcon = document.createElement("canvas");
    sharpSquare(weaponIcon, 96);
    weaponIcon.className = "dungeon-ability-icon";
    const weaponKey = document.createElement("span");
    weaponKey.className = "dungeon-ability-key";
    weaponKey.textContent = "LMB";
    const ammoBadge = document.createElement("span");
    ammoBadge.className = "dungeon-slot-count";
    if (!this.coarse) weapon.append(weaponIcon, weaponKey, ammoBadge);
    else weapon.append(weaponIcon, ammoBadge);
    bindTip(
      weapon,
      () => weaponById(this.state.weapon).name,
      () => {
        const worn = weaponById(this.state.weapon);
        const ammo = worn.magazine === null ? "" : `\n${this.state.ammo ?? worn.magazine}/${worn.magazine}. R reloads. Left-click reloads an empty magazine.`;
        return `${worn.figure} Left-click a tile to attack.${ammo}`;
      },
      undefined,
      this.coarse,
    );

    const blinkButton = document.createElement("button");
    blinkButton.type = "button";
    blinkButton.className = "dungeon-slot dungeon-gear-slot";
    const blinkIcon = document.createElement("canvas");
    sharpSquare(blinkIcon, 96);
    blinkIcon.className = "dungeon-ability-icon";
    paintBlinkIcon(blinkIcon);
    const blinkKey = document.createElement("span");
    blinkKey.className = "dungeon-ability-key";
    blinkKey.textContent = "RMB";
    const blinkBadge = document.createElement("span");
    blinkBadge.className = "dungeon-slot-count";
    blinkButton.append(blinkIcon, blinkKey, blinkBadge);
    if (this.coarse) {
      blinkButton.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        this.toggleBlink();
      });
    } else blinkButton.addEventListener("click", () => this.toggleBlink());
    bindTip(
      blinkButton,
      "Blink",
      () => `${this.state.blink} charges. Right-click, then left-click a lit cell. Right-click again cancels.`,
      undefined,
      this.coarse,
    );

    row.append(weapon, blinkButton);
    return { row, weaponIcon, ammoBadge, blinkButton, blinkBadge };
  }

  private mountAbilityBar(): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "dungeon-ability-bar";
    for (let slot = 0; slot < 4; slot += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dungeon-slot dungeon-ability";
      const icon = document.createElement("canvas");
      sharpSquare(icon, 96);
      icon.className = "dungeon-ability-icon";
      const key = document.createElement("span");
      key.className = "dungeon-ability-key";
      key.textContent = String(slot + 1);
      const cd = document.createElement("span");
      cd.className = "dungeon-ability-cd";
      const cost = document.createElement("span");
      cost.className = "dungeon-ability-mp";
      button.append(icon, key, cd, cost);
      if (this.coarse) {
        button.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          this.pressAbility(slot);
        });
      } else button.addEventListener("click", () => this.pressAbility(slot));
      bindAbilityTip(button, () => {
        const ability = this.state.abilities[slot];
        if (!ability) return null;
        return abilityView(ability.id, ability.damage, null, ability.splash);
      }, this.coarse);
      this.abilityButtons.push(button);
      bar.append(button);
    }
    return bar;
  }

  private paintAbilityBar(): void {
    for (let slot = 0; slot < this.abilityButtons.length; slot += 1) {
      const button = this.abilityButtons[slot];
      if (!button) continue;
      const ability = this.state.abilities[slot] ?? null;
      const icon = button.querySelector("canvas");
      const cd = button.querySelector(".dungeon-ability-cd");
      if (icon instanceof HTMLCanvasElement) paintAbilityIcon(icon, ability ? this.sprites?.abilities[ability.id] : undefined);
      button.classList.toggle("dungeon-slot-empty", !ability);
      button.classList.toggle("is-armed", this.abilitySlot === slot);
      const left = ability ? (this.state.hero.cooldowns[ability.id] ?? 0) : 0;
      const wait = Math.max(0, left - 1);
      const storm = ability?.cast === "blizzard" && this.state.blizzard !== null;
      if (cd instanceof HTMLElement) {
        cd.textContent = storm ? "On" : wait > 0 ? String(wait) : "";
        cd.classList.toggle("is-on", storm || wait > 0);
      }
      // Перезарядка — тёмный сектор, который сходит по кругу; мана — число в углу, без маны слот тускнеет.
      const share = ability && ability.cooldown > 1 && wait > 0 ? Math.min(1, wait / (ability.cooldown - 1)) : 0;
      button.style.setProperty("--cd", String(share));
      button.classList.toggle("is-cooling", share > 0);
      const cost = button.querySelector(".dungeon-ability-mp");
      if (cost instanceof HTMLElement) cost.textContent = ability && ability.mp > 0 ? String(ability.mp) : "";
      button.classList.toggle("is-dry", Boolean(ability && !storm && ability.mp > this.state.mp));
      button.setAttribute("aria-label", ability ? ability.name : `${slot + 1}: empty`);
    }
    this.paintLoadout();
  }

  private paintLoadout(): void {
    paintWeaponIcon(this.weaponIcon, this.sprites?.weapons[this.state.weapon]);
    const worn = weaponById(this.state.weapon);
    const shots = worn.magazine === null ? null : (this.state.ammo ?? worn.magazine);
    this.ammoBadge.hidden = shots === null;
    this.ammoBadge.textContent = shots === null ? "" : String(shots);
    this.blinkBadge.textContent = String(this.state.blink);
    this.blinkButton.classList.toggle("is-armed", this.choosingBlink);
    this.weaponSlot?.classList.toggle("is-armed", this.aimingWeapon);
    this.blinkButton.setAttribute("aria-label", `Blink ${this.state.blink}`);
  }

  private toggleBlink(): void {
    if (this.pause || this.mapOpen || this.host.querySelector(".dungeon-settings")) return;
    if (this.locked() || this.state.outcome === "lost") return;
    if (this.lesson && !lessonAllows(this.lessonStep, "blink")) return;
    this.aimingWeapon = false;
    if (this.choosingBlink) {
      this.choosingBlink = false;
      this.state.note = "Blink cancelled.";
      this.refresh();
      return;
    }
    if (this.state.blink <= 0) {
      this.choosingBlink = false;
      this.state.note = "Blink is spent.";
      this.refresh();
      return;
    }
    this.abilitySlot = null;
    this.state.aim = null;
    this.choosingBlink = true;
    this.state.note = "Pick a Blink cell with the left button.";
    this.refresh();
  }

  private pressAbility(slot: number): void {
    if (this.lesson || this.pause || this.mapOpen || this.host.querySelector(".dungeon-settings")) return;
    this.aimingWeapon = false;
    if (this.locked()) {
      this.state.note = "Wait until the turn finishes drawing.";
      this.refresh();
      return;
    }
    this.armAbility(slot);
  }

  private armAbility(slot: number): void {
    const ability = this.state.abilities[slot];
    if (!ability) {
      this.abilitySlot = null;
      this.state.aim = null;
      this.state.note = "Empty slot. Equip an ability in the inventory.";
      this.refresh();
      return;
    }
    if (ability.cast === "arrow") {
      if (this.abilitySlot === slot) {
        this.abilitySlot = null;
        this.state.aim = null;
        this.refresh();
        return;
      }
      this.choosingBlink = false;
      this.abilitySlot = slot;
      this.syncArrowAim();
      this.state.note = `${ability.name}: aim with the cursor.`;
      this.refresh();
      return;
    }
    const aimed = ability.cast === "bolt" || ability.cast === "quake" || ability.cast === "shard";
    if (aimed) {
      if (this.abilitySlot === slot) {
        this.abilitySlot = null;
        this.state.aim = null;
        this.refresh();
        return;
      }
      this.choosingBlink = false;
      const cells = abilityAim(this.state, ability.id);
      if (cells.length === 0) {
        this.abilitySlot = null;
        this.state.aim = null;
        this.state.note = ability.cast === "bolt" ? "No monster inside the Blink diamond." : "No cell in the Blink diamond.";
        this.refresh();
        return;
      }
      this.abilitySlot = slot;
      this.state.aim = cells;
      this.state.note = `${ability.name}: pick a cell.`;
      this.refresh();
      return;
    }
    this.abilitySlot = null;
    this.state.aim = null;
    const places = this.places();
    const cast = castHeroAbility(this.state, slot, null);
    if (cast) {
      this.playMoves(places);
      this.commit();
    }
    this.refresh();
  }

  private handleKey(event: KeyboardEvent): void {
    if (!this.ready) return;
    if (this.closeEvent) return;
    if (event.code === "KeyI") {
      event.preventDefault();
      if (!event.repeat) this.toggleCharacter();
      return;
    }
    if (this.character) {
      if (event.code === "Escape") {
        event.preventDefault();
        if (!event.repeat) this.closeCharacter();
      }
      return;
    }
    if (event.key === "Shift") this.shiftHeld = true;
    if (event.code === "Escape") {
      event.preventDefault();
      if (event.repeat) return;
      this.togglePause();
      return;
    }
    if (this.pause) return;
    if (event.code === "Tab") {
      event.preventDefault();
      if (event.repeat) return;
      this.toggleMap();
      return;
    }
    const dir = MOVE_KEYS[event.code];
    if (dir) {
      event.preventDefault();
      if (event.shiftKey || this.shiftHeld) {
        if (!event.repeat && !this.locked() && !this.mapOpen && (!this.lesson || lessonAllows(this.lessonStep, "face") || isSwingStep(this.lessonStep))) this.face(dir);
        return;
      }
      if (this.lesson && !lessonAllows(this.lessonStep, "step")) return;
      if (event.repeat) {
        // Автоповтор клавиши = она всё ещё зажата. Если цепочка шагов оборвалась (окно, потеря
        // фокуса, ошибка в кадре), повтор её поднимает: герой не «отпускает» клавишу сам.
        if (!this.heldMoves.has(event.code)) this.heldMoves.set(event.code, dir);
        this.pumpMove();
        return;
      }
      this.heldMoves.delete(event.code);
      this.heldMoves.set(event.code, dir);
      this.holdStep(true);
      this.pumpMove();
      return;
    }
    const slotKey = abilitySlotFromKey(event);
    if (slotKey >= 0) {
      event.preventDefault();
      if (!event.repeat) this.pressAbility(slotKey);
      return;
    }
    if (event.repeat || this.locked() || this.mapOpen) return;
    if (event.code === "KeyR") {
      this.doReload();
      event.preventDefault();
      return;
    }
    if (event.code === "KeyX") {
      if (this.lesson && !lessonAllows(this.lessonStep, "wait")) return;
      this.wait();
      event.preventDefault();
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      this.interact();
    }
  }

  private leaveByPortal(): void {
    if (this.lesson || this.locked()) return;
    if (usePortal(this.state)) this.onHub?.();
    else {
      this.commit();
      this.refresh();
    }
  }

  private interact(): void {
    if (this.pause || this.mapOpen || this.locked() || this.state.outcome === "lost") return;
    if (this.choosingBlink || this.abilitySlot !== null) return;
    const exit = this.run.exit?.room === this.run.current ? this.run.exit.cell : null;
    const target = interactTarget(this.state, exit);
    if (!target) return;
    if (target.kind === "portal") {
      if (this.lesson) return;
      this.leaveByPortal();
      return;
    }
    if (target.kind === "loot") {
      if (usePickup(this.state, target.cell.x, target.cell.y)) {
        this.commit();
        this.refresh();
      }
      return;
    }
    if (useChest(this.state, target.cell.x, target.cell.y)) {
      this.commit();
      this.refresh();
    }
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const area = rect.width * rect.height;
    const ceiling = pixelCeiling(window.devicePixelRatio || 1);
    const areaShift = this.cssArea > 0 && (area > this.cssArea * 1.35 || area < this.cssArea * 0.75);
    this.cssArea = area;
    if (ceiling !== this.pixelCeiling || areaShift) {
      this.pixelCeiling = ceiling;
      this.pixelScale = ceiling;
      this.blockedScale = Number.POSITIVE_INFINITY;
      this.frameSamples = [];
      this.settleFrames = 12;
      this.watchResolution();
    }
    this.applyPixelScale();
    this.draw();
  }

  private applyPixelScale(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width * this.pixelScale));
    const height = Math.max(1, Math.floor(rect.height * this.pixelScale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private watchResolution(): void {
    this.resolutionQuery?.removeEventListener("change", this.onResize);
    this.resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.resolutionQuery.addEventListener("change", this.onResize);
  }

  private noteFrame(ms: number): void {
    if (this.settleFrames > 0) {
      this.settleFrames -= 1;
      return;
    }
    this.frameSamples.push(ms);
    if (this.frameSamples.length < 12) return;
    const samples = [...this.frameSamples].sort((a, b) => a - b);
    this.frameSamples = [];
    const p90 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.9))] ?? 0;
    const next = nextPixelScale(this.pixelScale, this.pixelCeiling, this.blockedScale, p90);
    if (Math.abs(next - this.pixelScale) < 1e-6) return;
    if (next < this.pixelScale) this.blockedScale = this.pixelScale;
    this.pixelScale = next;
    this.settleFrames = 12;
    this.applyPixelScale();
    this.draw();
  }

  private refresh(): void {
    this.reloadPrompt.hidden = weaponById(this.state.weapon).magazine === null;
    this.hpText.textContent = `${shownHp(this.state.hero.hp)}/${shownHp(this.state.hero.maxHp)}`;
    setBar(this.hpFill, this.state.hero.hp, this.state.hero.maxHp);
    this.mpText.textContent = `${this.state.mp}/${this.state.maxMp}`;
    setBar(this.mpFill, this.state.mp, this.state.maxMp);
    this.goldText.textContent = String(this.state.carried);
    this.paintAbilityBar();
    if (this.state.strike) {
      const from = this.state.strike.from;
      const striker = roomMonsters(this.state).find((monster) => monster.hp > 0 && monster.x === from.x && monster.y === from.y);
      if (striker) playMonsterCue(striker.kind, "attack", striker.facing);
    }
    if (this.state.outcome === "lost") {
      if (!this.heroRattled) {
        this.heroRattled = true;
        playHeroDeath(this.state.hero.facing, this.diedByFall);
      }
    } else {
      this.heroRattled = false;
      this.diedByFall = false;
    }
    if (this.lostPanel) this.lostPanel.style.display = this.showLost() ? "flex" : "none";
    this.playAbilities();
    this.paintAuras();
    this.fitFocus();
    if (this.mapClose) this.mapClose.hidden = !this.mapOpen;
    this.draw();
    this.listeners.forEach((listener) => listener());
  }

  private fitFocus(): void {
    if (this.coarse) {
      this.focusAuras.style.right = "auto";
      return;
    }
    const panel = this.mapOpen ? null : minimapPanel(this.mapView());
    const gap = 12;
    const inset = panel ? panel.width + MINIMAP_MARGIN + gap : MINIMAP_MARGIN;
    this.focusAuras.style.right = `calc(${inset} * var(--hud))`;
  }

  private paintAuras(): void {
    this.fillAuras(this.heroAurasRow, heroAuras(this.state));
    if (this.coarse && this.pinnedMonster && !onBoard(this.pinnedMonster)) this.pinnedMonster = null;
    const monster = this.coarse
      ? this.pinnedMonster
      : this.hover
        ? this.state.monsters.find((unit) => onBoard(unit) && unit.x === this.hover?.x && unit.y === this.hover?.y) ?? null
        : null;
    this.paintFocus(monster);
  }

  private paintFocus(monster: RoomState["monsters"][number] | null): void {
    this.focusAuras.replaceChildren();
    if (!monster || monster.role === "hero") {
      this.focusAuras.hidden = true;
      return;
    }
    this.focusAuras.hidden = false;
    const head = document.createElement("div");
    head.className = "dungeon-focus-head";
    const name = document.createElement("span");
    name.className = "dungeon-focus-name";
    name.textContent = monster.name;
    head.append(name);
    const strike = strikeElement(monster.role);
    if (strike) head.append(this.elementChip(strike, "Strikes"));
    for (const type of monsterById(monster.kind)?.immune ?? []) head.append(this.elementChip(type, "Resists"));
    const list = document.createElement("div");
    list.className = "dungeon-focus-list";
    const art = this.sprites?.status;
    for (const aura of monsterAuras(this.state, monster)) {
      const row = document.createElement("div");
      row.className = "dungeon-focus-row";
      const slot = document.createElement("div");
      slot.className = `dungeon-aura dungeon-slot dungeon-aura-${aura.tone}`;
      slot.dataset.aura = aura.id;
      const canvas = document.createElement("canvas");
      sharpSquare(canvas, 64);
      canvas.className = "dungeon-aura-icon";
      const icon = art?.[aura.id];
      const ctx = canvas.getContext("2d");
      if (ctx && icon) ctx.drawImage(icon, 0, 0, canvas.width, canvas.height);
      slot.append(canvas);
      if (aura.mark || aura.counts.length > 0) {
        const count = document.createElement("span");
        count.className = "dungeon-aura-count";
        count.textContent = aura.mark || aura.counts.join("\n");
        slot.append(count);
      }
      const copy = document.createElement("p");
      copy.className = "dungeon-focus-copy";
      const title = document.createElement("b");
      title.textContent = `${aura.name}: `;
      copy.append(title, aura.text);
      row.append(slot, copy);
      if (this.coarse) bindTip(slot, aura.name, aura.text, undefined, true);
      list.append(row);
    }
    this.focusAuras.append(head, list);
  }

  private elementChip(type: DamageType, label: string): HTMLElement {
    const chip = document.createElement("span");
    chip.className = "dungeon-focus-chip";
    const canvas = document.createElement("canvas");
    sharpSquare(canvas, 48);
    canvas.className = "dungeon-focus-mark";
    paintElementMark(canvas, type);
    const text = document.createElement("span");
    text.textContent = label;
    chip.append(canvas, text);
    return chip;
  }

  private fillAuras(host: HTMLElement, auras: readonly Aura[]): void {
    host.replaceChildren();
    const art = this.sprites?.status;
    for (const aura of auras) {
      const slot = document.createElement("div");
      slot.className = `dungeon-aura dungeon-slot dungeon-aura-${aura.tone}`;
      slot.dataset.aura = aura.id;
      const canvas = document.createElement("canvas");
      sharpSquare(canvas, 64);
      canvas.className = "dungeon-aura-icon";
      const icon = art?.[aura.id];
      const ctx = canvas.getContext("2d");
      if (ctx && icon) ctx.drawImage(icon, 0, 0, canvas.width, canvas.height);
      slot.append(canvas);
      if (aura.mark || aura.counts.length > 0) {
        const count = document.createElement("span");
        count.className = "dungeon-aura-count";
        count.textContent = aura.mark || aura.counts.join("\n");
        slot.append(count);
      }
      bindTip(slot, aura.name, aura.text, undefined, this.coarse);
      host.append(slot);
    }
  }

  private playAbilities(): void {
    const heard = new Set<string>();
    const facing = this.state.hero.facing;
    for (const fx of this.state.fx) {
      if (fx.act === "swap") {
        if (heard.has("swap")) continue;
        heard.add("swap");
        playAutomatonSwap(facing);
        continue;
      }
      if (fx.act === "keg" && fx.kind === "area") {
        const key = `keg:${fx.tone}`;
        if (heard.has(key)) continue;
        heard.add(key);
        if (fx.tone === "fire") playBarrelFire(facing);
        else if (fx.tone === "water") playBarrelWater(facing);
        else if (fx.tone === "ice") playBarrelIce(facing);
        else if (fx.tone === "poison") playBarrelPoison(facing);
        else playBarrelOil(facing);
        continue;
      }
      if (!fx.act || heard.has(fx.act)) continue;
      heard.add(fx.act);
      playAbility(fx.act);
    }
  }

  private mapView() {
    const room = this.run.rooms[this.run.current];
    const teleportBlock = !room?.portal
      ? "This room has no teleport"
        : this.state.outcome === "lost"
          ? "Teleport is unavailable"
          : this.state.outcome !== "won"
            ? "Teleport is shut while an enemy lives"
          : null;
    return {
      rooms: this.run.rooms,
      visited: this.run.visited,
      cleared: this.run.cleared,
      current: this.run.current,
      teleportBlock,
      exit: this.run.exit?.room === this.run.current ? this.run.exit.cell : null,
      eventSpent: this.eventSpent(),
    };
  }

  private draw(): void {
    if (!this.sprites) return;
    this.renderer.paint(
      this.ctx,
      this.canvas.width,
      this.canvas.height,
      this.state,
      this.sprites,
      this.swing,
      this.choosingBlink,
      this.mapView(),
      this.mapOpen,
      !this.coarse || this.aimingWeapon,
    );
    this.drawPadCursor();
  }

  // ---------- Комната события (event-room.ts): окно на отмеченной клетке.

  private readonly eventSeen = new Set<number>();
  private closeEvent: (() => void) | null = null;

  private eventSpent(): boolean {
    const room = this.run.rooms[this.run.current];
    if (!room?.event) return false;
    const uses = this.run.eventUses[this.run.current] ?? 0;
    return room.event.kind === "trader" ? uses >= TRADER_STOCK : uses > 0;
  }

  /** Герой встал на метку события: открыть окно. Первый визит засчитывается в задания и достижения. */
  private checkEvent(): void {
    if (this.lesson || this.closeEvent) return;
    const index = this.run.current;
    const event = this.run.rooms[index]?.event;
    if (!event || this.state.hero.x !== event.cell.x || this.state.hero.y !== event.cell.y) return;
    this.releaseMoves();
    if (!this.eventSeen.has(index)) {
      this.eventSeen.add(index);
      this.tally.events += 1;
    }
    playUi("open");
    this.closeEvent = openEventDialog(this.host, {
      kind: event.kind,
      level: this.adventure,
      uses: () => this.run.eventUses[index] ?? 0,
      gold: () => this.state.carried,
      pick: (id) => {
        const hero = this.state.hero;
        const result = resolveEvent(id, { hp: hero.hp, maxHp: hero.maxHp }, this.state.carried, this.adventure, Math.random);
        const cue = result.gold > this.state.carried ? "coin" : result.hp < hero.hp ? "fail" : "hone";
        hero.hp = result.hp;
        this.state.carried = result.gold;
        this.run.eventUses[index] = (this.run.eventUses[index] ?? 0) + 1;
        playUi(cue);
        const line = t(result.note, { n: result.value });
        this.state.note = line;
        this.commit();
        this.refresh();
        return line;
      },
      onClose: () => {
        this.closeEvent = null;
        this.refresh();
      },
    });
  }

  // ---------- Геймпад (gamepad.ts): прицел клеткой вместо мыши.

  private padCell: { x: number; y: number } | null = null;

  /** Идёт выбор клетки: Blink, способность с прицелом или оружие с телефона. */
  get padAiming(): boolean {
    return this.choosingBlink || this.abilitySlot !== null || this.aimingWeapon;
  }

  /** Окно поверх боя: пауза, лист героя, карта или конец забега. Геймпад тогда водит фокус по кнопкам. */
  get padOverlay(): boolean {
    return this.pause !== null || this.character !== null || this.state.outcome === "lost" || this.closeEvent !== null || this.host.querySelector(".dungeon-settings") !== null;
  }

  private padStart(): void {
    const step = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[this.state.hero.facing];
    this.padCell = { x: this.state.hero.x + step.x, y: this.state.hero.y + step.y };
    this.padTrack();
  }

  /** Курсор следует за прицелом: hover рисует подсказки, look — направление выстрела. */
  private padTrack(): void {
    const cell = this.padCell;
    if (!cell) return;
    this.hover = cell;
    if (this.abilitySlot === null || this.state.abilities[this.abilitySlot]?.cast !== "arrow") {
      this.state.look = weaponAim(this.state.hero, cell);
    } else {
      this.state.look = nearestAim(this.state.hero, cell);
      this.syncArrowAim();
    }
    this.paintAuras();
    this.draw();
  }

  /** Сдвинуть курсор прицела на клетку. */
  padMove(dir: Dir): void {
    if (!this.padAiming) return;
    if (!this.padCell) this.padStart();
    const step = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[dir];
    const room = this.state.room;
    const cell = this.padCell!;
    this.padCell = { x: Math.max(0, Math.min(room.w - 1, cell.x + step.x)), y: Math.max(0, Math.min(room.h - 1, cell.y + step.y)) };
    this.padTrack();
  }

  /** A: удар вперёд, а при выборе клетки — подтвердить её. */
  padConfirm(): void {
    if (this.mapOpen) return;
    const cell = this.padCell;
    if (this.abilitySlot !== null) {
      this.padCell = null;
      this.confirmAbility(cell);
    } else if (this.choosingBlink) {
      this.padCell = null;
      this.confirmBlink(cell);
    } else if (this.aimingWeapon) {
      this.padCell = null;
      this.confirmWeapon(cell);
    } else {
      this.attack();
    }
    this.hover = null;
    this.refresh();
  }

  /** B: снять прицел. */
  padCancel(): void {
    if (!this.padAiming) return;
    this.choosingBlink = false;
    this.aimingWeapon = false;
    this.dropAbilityAim();
    this.padCell = null;
    this.hover = null;
    this.refresh();
  }

  /** RB: Blink — курсор встаёт перед героем. */
  padBlink(): void {
    this.toggleBlink();
    if (this.choosingBlink) this.padStart();
    else this.padCell = null;
  }

  /** Способность из слота: если ей нужна клетка, курсор встаёт перед героем. */
  padAbility(slot: number): void {
    this.pressAbility(slot);
    if (this.abilitySlot !== null) this.padStart();
  }

  private drawPadCursor(): void {
    if (!this.padCell || !this.padAiming || this.mapOpen) return;
    const rect = this.renderer.cellRect(this.padCell);
    if (!rect) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = "#f2d58a";
    ctx.lineWidth = Math.max(2, rect.size * 0.06);
    ctx.shadowColor = "rgba(242, 213, 138, 0.8)";
    ctx.shadowBlur = rect.size * 0.2;
    const inset = ctx.lineWidth;
    ctx.strokeRect(rect.x + inset, rect.y + inset, rect.size - inset * 2, rect.size - inset * 2);
    ctx.restore();
  }

  private sealDeath(): void {
    if (this.state.hero.hp > 0 && this.state.outcome !== "lost") return;
    if (this.state.outcome !== "lost") {
      this.state.hero.hp = 0;
      this.state.outcome = "lost";
      this.state.note = "The run is over.";
    }
    if (!this.heroRattled) {
      this.heroRattled = true;
      playHeroDeath(this.state.hero.facing, this.diedByFall);
    }
  }

  private loop = (): void => {
    this.frame = 0;
    if (!this.running) return;
    if (this.sprites) {
      const started = performance.now();
      this.draw();
      this.noteFrame(performance.now() - started);
    } else this.draw();
    this.sealDeath();
    if (this.lostPanel) {
      const show = this.showLost();
      if (show && this.host.lastElementChild !== this.lostPanel) this.host.append(this.lostPanel);
      this.lostPanel.style.display = show ? "flex" : "none";
    }
    this.frame = requestAnimationFrame(this.loop);
  };

  private showLost(): boolean {
    return this.state.outcome === "lost" && this.renderer.lostReady();
  }
}

const ELEMENT_INK: Record<DamageType, string> = {
  physical: "#d9d3c7",
  fire: "#e2582a",
  earth: "#c4a15a",
  poison: "#7dce45",
  water: "#3a8fd4",
  ice: "#d7f4ff",
};

function paintElementMark(canvas: HTMLCanvasElement, type: DamageType): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const s = canvas.width;
  ctx.clearRect(0, 0, s, s);
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = "#14181c";
  ctx.fill();
  ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.strokeStyle = ELEMENT_INK[type];
  ctx.stroke();
  ctx.fillStyle = ELEMENT_INK[type];
  ctx.save();
  ctx.translate(s / 2, s / 2);
  const u = s * 0.2;
  ctx.beginPath();
  if (type === "earth") {
    ctx.moveTo(0, -u * 1.1);
    ctx.lineTo(u, 0);
    ctx.lineTo(0, u * 1.1);
    ctx.lineTo(-u, 0);
    ctx.closePath();
    ctx.fill();
  } else if (type === "fire") {
    ctx.moveTo(0, -u * 1.3);
    ctx.quadraticCurveTo(u, 0, u * 0.45, u);
    ctx.quadraticCurveTo(0, u * 0.2, -u * 0.45, u);
    ctx.quadraticCurveTo(-u, 0, 0, -u * 1.3);
    ctx.fill();
  } else if (type === "poison") {
    ctx.moveTo(0, -u * 1.2);
    ctx.bezierCurveTo(u, -u * 0.2, u * 0.8, u * 0.8, 0, u);
    ctx.bezierCurveTo(-u * 0.8, u * 0.8, -u, -u * 0.2, 0, -u * 1.2);
    ctx.fill();
  } else if (type === "water") {
    ctx.moveTo(-u, u * 0.2);
    ctx.quadraticCurveTo(-u * 0.4, -u, 0, u * 0.2);
    ctx.quadraticCurveTo(u * 0.4, u * 1.3, u, u * 0.2);
    ctx.lineWidth = Math.max(2, s * 0.08);
    ctx.stroke();
  } else if (type === "ice") {
    ctx.moveTo(0, -u * 1.15);
    ctx.lineTo(0, u * 1.15);
    ctx.moveTo(-u, 0);
    ctx.lineTo(u, 0);
    ctx.moveTo(-u * 0.7, -u * 0.7);
    ctx.lineTo(u * 0.7, u * 0.7);
    ctx.moveTo(u * 0.7, -u * 0.7);
    ctx.lineTo(-u * 0.7, u * 0.7);
    ctx.lineWidth = Math.max(2, s * 0.08);
    ctx.stroke();
  } else {
    ctx.moveTo(-u * 0.85, u * 0.85);
    ctx.lineTo(u * 0.85, -u * 0.85);
    ctx.lineWidth = Math.max(2, s * 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

/** Полоса HP/MP: заливка, деления по 100 и след потерянного значения. */
function setBar(fill: HTMLElement, value: number, max: number): void {
  const share = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  fill.style.width = `${share * 100}%`;
  const row = fill.parentElement;
  if (!row) return;
  row.style.setProperty("--ticks", String(Math.max(1, Math.round(max / 100))));
  const trail = row.querySelector<HTMLElement>(".dungeon-bar-trail");
  if (!trail) return;
  const before = Number(trail.dataset.share ?? share);
  trail.dataset.share = String(share);
  if (share >= before) {
    // Лечение: след не нужен, прыгает сразу.
    trail.style.transition = "none";
    trail.style.width = `${share * 100}%`;
    void trail.offsetWidth;
    trail.style.transition = "";
  } else trail.style.width = `${share * 100}%`;
}
