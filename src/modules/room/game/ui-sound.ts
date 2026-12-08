/**
 * Звуки интерфейса: клик, вкладка, монеты, заточка, ошибка, достижение. Синтез WebAudio — без файлов,
 * чтобы не утяжелять загрузку. Своя громкость и выключатель в настройках, отдельно от звуков боя.
 */
import { soundContext } from "./sfx.ts";

export type UiCue = "click" | "tab" | "coin" | "hone" | "fail" | "error" | "unlock" | "open";

const FLAG = "dungeon-ui-sfx";
const VOLUME = "dungeon-ui-sfx-volume";

function readFlag(): boolean {
  try {
    return localStorage.getItem(FLAG) !== "0";
  } catch {
    return true;
  }
}

function readVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME);
    const n = raw === null ? 70 : Number(raw);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 0.7;
  } catch {
    return 0.7;
  }
}

let on = readFlag();
let volume = readVolume();
let bus: GainNode | null = null;
let lastClick = 0;

export function uiSoundEnabled(): boolean {
  return on;
}

export function setUiSoundEnabled(next: boolean): void {
  on = next;
  try {
    localStorage.setItem(FLAG, next ? "1" : "0");
  } catch {
    /* приватный режим */
  }
}

export function uiSoundVolume(): number {
  return volume;
}

export function setUiSoundVolume(level: number): void {
  volume = Math.min(1, Math.max(0, level));
  if (bus) bus.gain.value = volume;
  try {
    localStorage.setItem(VOLUME, String(Math.round(volume * 100)));
  } catch {
    /* приватный режим */
  }
}

function output(ctx: AudioContext): GainNode {
  if (!bus || bus.context !== ctx) {
    bus = ctx.createGain();
    bus.gain.value = volume;
    bus.connect(ctx.destination);
  }
  return bus;
}

/** Короткая нота: частота, длина, форма, громкость, смещение старта. */
function tone(ctx: AudioContext, freq: number, length: number, type: OscillatorType, gain: number, delay = 0, slide = 0): void {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), start + length);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(amp).connect(output(ctx));
  osc.start(start);
  osc.stop(start + length + 0.02);
}

/** Щелчок шума: дерево и кожа вместо электронного «бипа». */
function knock(ctx: AudioContext, gain: number, color: number, delay = 0): void {
  const start = ctx.currentTime + delay;
  const length = 0.05;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = color;
  filter.Q.value = 1.2;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(output(ctx));
  src.start(start);
}

export function playUi(cue: UiCue): void {
  if (!on || volume <= 0 || typeof AudioContext === "undefined") return;
  let ctx: AudioContext;
  try {
    ctx = soundContext();
  } catch {
    return;
  }
  switch (cue) {
    case "click": {
      const now = performance.now();
      if (now - lastClick < 40) return;
      lastClick = now;
      knock(ctx, 0.5, 1800);
      return;
    }
    case "tab":
      knock(ctx, 0.35, 2600);
      tone(ctx, 660, 0.06, "triangle", 0.05);
      return;
    case "open":
      knock(ctx, 0.4, 900);
      tone(ctx, 220, 0.18, "sine", 0.06, 0, 110);
      return;
    case "coin":
      tone(ctx, 1568, 0.12, "triangle", 0.09);
      tone(ctx, 2093, 0.22, "triangle", 0.08, 0.06);
      return;
    case "hone":
      knock(ctx, 0.6, 3200);
      tone(ctx, 880, 0.3, "sawtooth", 0.025, 0.02, 440);
      tone(ctx, 1320, 0.25, "triangle", 0.06, 0.12);
      return;
    case "fail":
      knock(ctx, 0.7, 700);
      tone(ctx, 196, 0.35, "sawtooth", 0.05, 0.02, -80);
      return;
    case "error":
      tone(ctx, 220, 0.12, "square", 0.035);
      tone(ctx, 175, 0.16, "square", 0.035, 0.1);
      return;
    case "unlock":
      [523, 659, 784, 1047].forEach((freq, index) => tone(ctx, freq, 0.35, "triangle", 0.07, index * 0.08));
      return;
  }
}

let armed = false;

/** Клик по любой кнопке игры звучит сам; особые звуки (монеты, заточка) вызывает код экрана. */
export function armUiClicks(root: HTMLElement): void {
  if (armed) return;
  armed = true;
  root.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target instanceof Element ? event.target.closest("button, [role='button'], .dungeon-hot-label") : null;
      if (!target || (target instanceof HTMLButtonElement && target.disabled)) return;
      if (target.closest(".dungeon-guild-tab, .dungeon-inv-tab")) return;
      // В бою кнопки HUD звучат своим оружием и шагами; щёлкают только окна поверх боя.
      const inRoom = root.dataset.screen === "room";
      if (inRoom && !target.closest(".dungeon-pause, .dungeon-settings, .dungeon-lost, .dungeon-lesson, .dungeon-event")) return;
      playUi("click");
    },
    { capture: true },
  );
}
