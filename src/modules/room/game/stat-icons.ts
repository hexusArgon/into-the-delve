/**
 * Значки характеристик для карточки героя, подсказок вещей и сравнения: сердце — здоровье, капля —
 * мана, меч, щит, значки стихий. Векторные, красятся цветом строки (currentColor).
 */

type IconKind =
  | "hp"
  | "mp"
  | "weapon"
  | "ability"
  | "phys"
  | "fire"
  | "earth"
  | "poison"
  | "water"
  | "ice"
  | "dodge"
  | "crit"
  | "critShare";

const FILL = 'fill="currentColor"';
const LINE = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

const SHAPES: Record<IconKind, string> = {
  hp: `<path ${FILL} d="M12 21.2l-1.4-1.3C5.4 15.3 2 12.2 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.7-3.4 6.8-8.6 11.4z"/>`,
  mp: `<path ${FILL} d="M12 2.5C9.2 6.8 6 10.3 6 14.2a6 6 0 0 0 12 0c0-3.9-3.2-7.4-6-11.7z"/>`,
  weapon: `<path ${FILL} d="M20.5 2l1.5 1.5-1 3.5-8.6 8.6 1.8 1.8-1.4 1.4-1.8-1.8-3.6 3.6.9.9-1.4 1.4-3.7-3.7 1.4-1.4.9.9 3.6-3.6-1.8-1.8 1.4-1.4 1.8 1.8L17 3z"/>`,
  ability: `<path ${FILL} d="M12 1.5l2.4 8.1 8.1 2.4-8.1 2.4L12 22.5l-2.4-8.1L1.5 12l8.1-2.4z"/>`,
  phys: `<path ${FILL} d="M12 2l8.5 3.2v6.3c0 5.2-3.6 9.6-8.5 10.9-4.9-1.3-8.5-5.7-8.5-10.9V5.2z"/>`,
  fire: `<path ${FILL} d="M12.6 1.8c.8 3.6 5.4 5.6 5.4 11.1a6 6 0 0 1-12 0c0-2.7 1.4-4.5 2.9-5.6.1 1.8.9 3.1 2.2 3.5-.6-3.5-.2-6.6 1.5-9z"/>`,
  earth: `<path ${FILL} d="M1.5 20.5L8.4 8.2l4.1 6.4 2.7-3.9 7.3 9.8z"/>`,
  poison: `<g ${FILL}><circle cx="8" cy="15" r="5"/><circle cx="16.5" cy="8" r="3.4"/><circle cx="17" cy="17.5" r="2.4"/></g>`,
  water: `<path ${FILL} d="M2 12.5c2.5-2.2 5-2.2 7.5 0s5 2.2 7.5 0 3.5-2.2 5 0v3.6c-1.5-2.2-2.5-2.2-5 0s-5 2.2-7.5 0-5-2.2-7.5 0zM2 6.5c2.5-2.2 5-2.2 7.5 0s5 2.2 7.5 0 3.5-2.2 5 0v3c-1.5-2.2-2.5-2.2-5 0s-5 2.2-7.5 0-5-2.2-7.5 0z"/>`,
  ice: `<path ${LINE} d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.5 3.5L12 6l2.5-2.5M9.5 20.5L12 18l2.5 2.5"/>`,
  dodge: `<path ${LINE} d="M4 5.5l6.5 6.5L4 18.5M12.5 5.5L19 12l-6.5 6.5"/>`,
  crit: `<g><circle ${LINE} cx="12" cy="12" r="8"/><circle ${FILL} cx="12" cy="12" r="2.6"/><path ${LINE} d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></g>`,
  critShare: `<path ${FILL} d="M12 1l2.2 6.4L20.5 4l-3.4 6.3L23 12l-5.9 1.7 3.4 6.3-6.3-3.4L12 23l-2.2-6.4L3.5 20l3.4-6.3L1 12l5.9-1.7L3.5 4l6.3 3.4z"/>`,
};

/** Значок по подписи строки: «Max HP», «Fire resist», «Poison damage», «Crit chance». */
export function iconForLabel(label: string): IconKind | null {
  const text = label.toLowerCase();
  if (text.includes("max hp")) return "hp";
  if (text.includes("max mp")) return "mp";
  if (text.includes("weapon") || text.startsWith("hit")) return "weapon";
  if (text.includes("ability")) return "ability";
  if (text.includes("crit chance")) return "crit";
  if (text.includes("crit damage")) return "critShare";
  if (text.includes("dodge")) return "dodge";
  for (const element of ["fire", "earth", "poison", "water", "ice"] as const) {
    if (text.startsWith(element)) return element;
  }
  if (text.startsWith("physical")) return "phys";
  return null;
}

/** Значок перед подписью; null — для подписи значка нет. */
export function statIcon(label: string, color?: string): HTMLElement | null {
  const kind = iconForLabel(label);
  if (!kind) return null;
  const box = document.createElement("span");
  box.className = `dungeon-stat-icon is-${kind}`;
  box.setAttribute("aria-hidden", "true");
  if (color) box.style.color = color;
  box.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em">${SHAPES[kind]}</svg>`;
  return box;
}

/** Подпись строки со значком: «♥ Max HP». */
export function labelWithIcon(label: string, color?: string): HTMLElement {
  const name = document.createElement("span");
  name.className = "dungeon-stat-label";
  const icon = statIcon(label, color);
  if (icon) name.append(icon);
  name.append(label);
  return name;
}
