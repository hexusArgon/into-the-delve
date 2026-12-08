/**
 * Инвентарь на телефоне — вкладки внизу экрана вместо длинной прокрутки: Hero, Gear, Bag, Sharpen.
 * Вкладки видны только на узком или низком экране (CSS hub-ux / theme); на широком все панели
 * стоят рядом, как раньше. Выбранная вкладка помнится, пока открыт инвентарь, — перерисовка после
 * каждого действия не сбрасывает её. Выбор тапом (tap-place.ts) переживает переключение вкладок:
 * вещь берут в Bag и кладут в слот на Gear или в клетку на Sharpen.
 */

export type InventoryTab = "hero" | "gear" | "bag" | "sharpen";

const TABS: readonly { id: InventoryTab; label: string }[] = [
  { id: "hero", label: "Hero" },
  { id: "gear", label: "Gear" },
  { id: "bag", label: "Bag" },
  { id: "sharpen", label: "Sharpen" },
];

let current: InventoryTab = "bag";

export function resetInventoryTab(): void {
  current = "bag";
}

export function armInventoryTabs(page: HTMLElement, fresh: number): void {
  page.dataset.tab = current;
  const bar = document.createElement("nav");
  bar.className = "dungeon-inv-tabs";
  bar.setAttribute("aria-label", "Inventory sections");
  const buttons: HTMLButtonElement[] = [];
  const show = (tab: InventoryTab): void => {
    current = tab;
    page.dataset.tab = tab;
    for (const button of buttons) {
      const on = button.dataset.tab === tab;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-selected", on ? "true" : "false");
    }
    page.scrollTop = 0;
  };
  for (const tab of TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dungeon-inv-tab";
    button.dataset.tab = tab.id;
    button.setAttribute("role", "tab");
    button.textContent = tab.label;
    if (tab.id === "bag" && fresh > 0) {
      const dot = document.createElement("span");
      dot.className = "dungeon-inv-tab-dot";
      dot.textContent = String(fresh);
      button.append(dot);
    }
    // Выбранную тапом вещь можно положить на этой вкладке — подсветить её.
    if (page.querySelector(`[data-tab="${tab.id}"] .is-target`)) button.classList.add("is-target-tab");
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      show(tab.id);
    });
    buttons.push(button);
    bar.append(button);
  }
  page.append(bar);
  show(current);
}
