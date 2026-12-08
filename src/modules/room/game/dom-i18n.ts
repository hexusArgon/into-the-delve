/**
 * Перевод экрана на лету: код игры пишет английские строки в DOM, этот слой заменяет их
 * на текущий язык (тексты, title, aria-label, placeholder). Так переводятся и строки из таблиц
 * данных, и заметки боя, и подсказки — без правки каждого места, где они рождаются.
 * Узел с translate="no" (имена игроков, ввод) не трогается. Английский оригинал узла помнится,
 * поэтому смена языка переводит уже показанный экран заново.
 */
import { language, onLanguageChange, translateText } from "./i18n.ts";

const ATTRS = ["title", "aria-label", "placeholder", "alt"] as const;
const original = new WeakMap<Node, string>();
const originalAttr = new WeakMap<Element, Map<string, string>>();
/** То, что слой сам записал: следующее изменение с этим текстом — не новый оригинал. */
const written = new WeakMap<Node, string>();
const writtenAttr = new WeakMap<Element, Map<string, string>>();

function skipped(node: Node): boolean {
  const el = node instanceof Element ? node : node.parentElement;
  if (!el) return true;
  if (el.closest("[translate='no'], script, style, input, textarea, select")) return true;
  // Только экраны игры и её подсказки: вход и лобби хоста не трогаются.
  return !el.closest(".dungeon, .dungeon-tip");
}

function textNode(node: Text): void {
  if (skipped(node)) return;
  const now = node.data;
  if (written.get(node) !== now) original.set(node, now);
  const source = original.get(node) ?? now;
  const out = language() === "en" ? source : translateText(source);
  if (out !== now) {
    written.set(node, out);
    node.data = out;
  } else written.set(node, now);
}

function attrs(el: Element): void {
  if (skipped(el)) return;
  for (const name of ATTRS) {
    const now = el.getAttribute(name);
    if (now === null) continue;
    let origins = originalAttr.get(el);
    let marks = writtenAttr.get(el);
    if (!origins) originalAttr.set(el, (origins = new Map()));
    if (!marks) writtenAttr.set(el, (marks = new Map()));
    if (marks.get(name) !== now) origins.set(name, now);
    const source = origins.get(name) ?? now;
    const out = language() === "en" ? source : translateText(source);
    marks.set(name, out);
    if (out !== now) el.setAttribute(name, out);
  }
}

function walk(root: Node): void {
  if (root instanceof Text) {
    textNode(root);
    return;
  }
  if (!(root instanceof Element)) return;
  attrs(root);
  const tree = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = tree.nextNode(); node; node = tree.nextNode()) {
    if (node instanceof Text) textNode(node);
    else if (node instanceof Element) attrs(node);
  }
}

let observer: MutationObserver | null = null;

/** Включить перевод игры. Следит за body: подсказки висят вне корня игры. Один раз. */
export function translateDom(root: HTMLElement = document.body): void {
  if (observer || typeof MutationObserver === "undefined") return;
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") walk(record.target);
      else if (record.type === "attributes" && record.target instanceof Element) attrs(record.target);
      else record.addedNodes.forEach(walk);
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  walk(root);
  onLanguageChange(() => walk(root));
}
