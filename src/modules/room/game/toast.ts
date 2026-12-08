import { t } from "./i18n.ts";
import type { MetaNews } from "./meta.ts";
import { playUi } from "./ui-sound.ts";

/**
 * Короткие плашки сверху: новое достижение (+золото), выполненное задание дня, полученная награда.
 * Живут несколько секунд, нажатие убирает. Экранный диктор читает их (role=status).
 */
export function showToast(host: HTMLElement, title: string, line: string, tone: "feat" | "quest" | "gold" = "feat"): void {
  let stack = host.querySelector<HTMLElement>(".dungeon-toasts");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "dungeon-toasts";
    stack.setAttribute("role", "status");
    stack.setAttribute("aria-live", "polite");
    host.append(stack);
  }
  const card = document.createElement("div");
  card.className = `dungeon-toast is-${tone}`;
  const head = document.createElement("strong");
  head.textContent = title;
  const body = document.createElement("span");
  body.textContent = line;
  card.append(head, body);
  const close = (): void => {
    card.classList.add("is-leaving");
    window.setTimeout(() => card.remove(), 260);
  };
  card.addEventListener("click", close);
  stack.append(card);
  window.setTimeout(close, 4200);
}

export function showMetaNews(host: HTMLElement, news: MetaNews, claimedGold = 0): void {
  if (claimedGold > 0) showToast(host, t("Contract complete"), t("+{n} gold in your bag", { n: claimedGold }), "gold");
  for (const feat of news.feats) {
    showToast(host, t("Feat: {name}", { name: t(feat.name) }), t("+{n} gold in your bag", { n: feat.reward }), "feat");
  }
  for (const quest of news.quests) {
    showToast(host, t("Contract done"), `${t(quest.text, { n: quest.target })} — ${t("claim it in the Guild")}`, "quest");
  }
  if (news.feats.length > 0) playUi("unlock");
  else if (news.quests.length > 0) playUi("coin");
}
