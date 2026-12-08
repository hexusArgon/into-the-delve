import { musicEnabled, musicVolume, setMusicEnabled, setMusicVolume } from "./music.ts";
import { playFootstep, setSfxEnabled, setSfxVolume, sfxEnabled, sfxVolume } from "./sfx.ts";
import { reduceMotion, setReduceMotion, setShakeSetting, shakeSetting, SHAKE_MAX } from "./comfort.ts";
import { LANGUAGES, language, setLanguage, t, type Lang } from "./i18n.ts";
import { playUi, setUiSoundEnabled, setUiSoundVolume, uiSoundEnabled, uiSoundVolume } from "./ui-sound.ts";

/** Окно настроек поверх меню. Закрывается фоном и Escape. `onTutorial` запускает урок. */
export function openSettings(host: HTMLElement, onTutorial?: () => void): void {
  const veil = document.createElement("div");
  veil.className = "dungeon-settings";

  const panel = document.createElement("div");
  panel.className = "dungeon-panel dungeon-settings-panel";
  panel.addEventListener("click", (event) => event.stopPropagation());

  const title = document.createElement("h1");
  title.className = "dungeon-title";
  title.textContent = t("Settings");

  const close = (): void => {
    veil.remove();
    window.removeEventListener("keydown", onKey);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") close();
  };
  window.addEventListener("keydown", onKey);
  veil.addEventListener("click", close);

  const done = document.createElement("button");
  done.type = "button";
  done.className = "dungeon-button";
  done.textContent = t("Close");
  done.addEventListener("click", close);

  const tutorial = document.createElement("button");
  tutorial.type = "button";
  tutorial.className = "dungeon-button";
  tutorial.textContent = t("Play Tutorial");
  tutorial.addEventListener("click", () => {
    close();
    onTutorial?.();
  });

  panel.append(
    title,
    languageRow(() => {
      close();
      // Хаб перерисовался на новом языке: окно открывается заново на новой сцене.
      const live = host.isConnected ? host : document.querySelector<HTMLElement>(".dungeon-scene");
      if (live) openSettings(live, onTutorial);
    }),
    channelRow(t("Music"), musicEnabled, setMusicEnabled, musicVolume, setMusicVolume),
    channelRow(t("Sounds"), sfxEnabled, setSfxEnabled, sfxVolume, setSfxVolume, () => {
      if (sfxEnabled()) playFootstep("right", 0.2);
    }),
    channelRow(t("Interface"), uiSoundEnabled, setUiSoundEnabled, uiSoundVolume, setUiSoundVolume, () => playUi("coin")),
    shakeRow(),
    calmRow(),
    padNote(),
    ...(onTutorial ? [tutorial] : []),
    done,
  );
  veil.append(panel);
  host.append(veil);
}

function channelRow(
  label: string,
  readOn: () => boolean,
  writeOn: (on: boolean) => void,
  readVolume: () => number,
  writeVolume: (level: number) => void,
  preview?: () => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "dungeon-setting";
  const name = document.createElement("span");
  name.textContent = label;

  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "100";
  slider.step = "1";
  slider.className = "dungeon-setting-slider";
  slider.setAttribute("aria-label", t("Volume: {name}", { name: label }));

  const value = document.createElement("span");
  value.className = "dungeon-setting-value";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "dungeon-button";

  const paint = (): void => {
    const on = readOn();
    const pct = Math.round(readVolume() * 100);
    slider.value = String(pct);
    value.textContent = `${pct}%`;
    button.textContent = on ? t("On") : t("Off");
    button.setAttribute("aria-pressed", on ? "true" : "false");
  };
  slider.addEventListener("input", () => {
    writeVolume(Number(slider.value) / 100);
    paint();
  });
  slider.addEventListener("change", () => preview?.());
  button.addEventListener("click", () => {
    writeOn(!readOn());
    paint();
  });
  paint();
  row.append(name, slider, value, button);
  return row;
}

/** Сила дрожи экрана при ударе: 0 — без дрожи, 100% — как задумано. */
function shakeRow(): HTMLElement {
  const row = document.createElement("div");
  row.className = "dungeon-setting";
  const name = document.createElement("span");
  name.textContent = t("Screen shake");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = String(Math.round(SHAKE_MAX * 100));
  slider.step = "5";
  slider.className = "dungeon-setting-slider";
  slider.setAttribute("aria-label", t("Screen shake strength"));
  const value = document.createElement("span");
  value.className = "dungeon-setting-value";
  const paint = (): void => {
    const pct = Math.round(shakeSetting() * 100);
    slider.value = String(pct);
    value.textContent = pct === 0 ? t("Off") : `${pct}%`;
    slider.disabled = reduceMotion();
    row.title = reduceMotion() ? t("Reduce motion is on: the screen does not shake.") : "";
  };
  slider.addEventListener("input", () => {
    setShakeSetting(Number(slider.value) / 100);
    paint();
  });
  row.addEventListener("dungeon-calm", paint);
  paint();
  row.append(name, slider, value);
  return row;
}

/** Меньше движения: без дрожи, отброса, дыхания, мерцания, частиц и проявления экранов. */
function calmRow(): HTMLElement {
  const row = document.createElement("div");
  row.className = "dungeon-setting";
  const name = document.createElement("span");
  name.textContent = t("Reduce motion");
  const note = document.createElement("span");
  note.className = "dungeon-setting-note";
  note.textContent = t("No shake, knockback, breathing, flicker or drifting particles.");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dungeon-button";
  const paint = (): void => {
    const on = reduceMotion();
    button.textContent = on ? t("On") : t("Off");
    button.setAttribute("aria-pressed", on ? "true" : "false");
  };
  button.addEventListener("click", () => {
    setReduceMotion(!reduceMotion());
    paint();
    row.parentElement?.querySelectorAll(".dungeon-setting").forEach((other) => other.dispatchEvent(new Event("dungeon-calm")));
  });
  paint();
  row.append(name, note, button);
  return row;
}

/** Язык игры. Список — на своих языках; выбор сразу перерисовывает окно. */
function languageRow(reopen: () => void): HTMLElement {
  const row = document.createElement("div");
  row.className = "dungeon-setting";
  const name = document.createElement("span");
  name.textContent = t("Language");
  const select = document.createElement("select");
  select.className = "dungeon-setting-select";
  select.setAttribute("aria-label", t("Language"));
  for (const item of LANGUAGES) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    option.lang = item.id;
    option.selected = item.id === language();
    select.append(option);
  }
  select.addEventListener("change", () => {
    select.disabled = true;
    void setLanguage(select.value as Lang).then(reopen);
  });
  row.append(name, select);
  return row;
}

/** Подсказка по геймпаду: раскладка не видна нигде больше. */
function padNote(): HTMLElement {
  const details = document.createElement("details");
  details.className = "dungeon-setting dungeon-pad-help";
  const summary = document.createElement("summary");
  summary.textContent = t("Gamepad");
  const list = document.createElement("p");
  list.className = "dungeon-setting-note";
  list.textContent = t(
    "Stick: move. A: attack or confirm a tile. B: cancel. X: wait. Y: reload. RB: Blink. LB: pick up or open. RT + A/B/X/Y: abilities 1–4. Back: map. Start: menu. In menus the stick moves focus, A presses, B goes back.",
  );
  details.append(summary, list);
  return details;
}
