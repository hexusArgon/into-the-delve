import { defineUiConfig } from "@idosgames/react/ui";

// The game's interface in ONE place: colours, animations and sounds of every module built on
// @idosgames/react/ui (shop, inventory, heroes, rewards, marketplace, …). Change them here — never in
// a module: an edited catalog module is marked "customized" and stops getting catalog updates.
//
// Everything is optional; what you leave out keeps its default. Uncomment and edit.
export default defineUiConfig({
  theme: {
    // Тёмный металл и тусклое золото — как экраны самой игры (game/theme.css).
    bgTop: "#231b13",
    bgBottom: "#0b0907",
    panel: "#241c14",
    panelDeep: "#16110c",
    panelEdge: "#6e5830",
    text: "#e6dcc8",
    textDim: "#9a8d78",
    gold: "#d4bc82",
    goldDeep: "#8a6f3e",
    // Главные кнопки (вход, «Играть») — золото на коже, без кислотного зелёного.
    green: "#a07a3a",
    greenDeep: "#5a431f",
    blue: "#3d5c78",
    blueDeep: "#243646",
    red: "#a33b32",
    redDeep: "#6e1e1a",
    radius: 4,
    buttonRadius: 3,
    // Шрифты лежат в сборке (src/modules/room/game/fonts.ts).
    font: "'Alegreya', 'Palatino Linotype', Palatino, serif",
    rarity: { Uncommon: "#3f9a52", Rare: "#3d7ec4", Epic: "#8a4db8" },
  },
  motion: {
    // enabled: true,             // false — no animations at all
    // speed: 1,                  // 2 — twice as fast, 0.5 — twice as slow
    intensity: 0.35, // мрачная игра: почти без пружинящих отскоков
    // rewardFlight: true,        // reward icons fly to the balance counters
    // particles: true,           // particle bursts on claims and purchases
    // stagger: true,             // lists appear item by item
    // respectReducedMotion: true,// follow the system "reduce motion" setting
  },
  sound: {
    // enabled: true,             // false — a silent interface
    // volume: 0.6,               // master volume 0..1 (the player's own volume multiplies it)
    events: {
      // Built-in sounds are synthesized in code (no files). Per event:
      //   "coin"                         — the built-in sound of another event
      //   { url: "https://…/click.mp3" } — your own file (optional volume: 0..1)
      //   { synth: { notes: [{ freq: 880, dur: 0.08, wave: "triangle" }] } } — your own synth
      //   false                          — silence
      // Events: click, tab, open, close, reward, coin, purchase, claim, error, notify, lootbox,
      // levelUp, countTick.
      // click: "tab",
      // countTick: false,
    },
  },
});
