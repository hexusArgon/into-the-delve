/**
 * Перевод игры. Ключ — английская строка из кода, как она есть; перевод лежит в locales/<lang>.ts.
 * Нет перевода — показывается английский. {name} в строке заменяется значением из vars.
 * Таблица языка грузится отдельным файлом сборки, только для выбранного языка.
 */

export type Lang = "en" | "ru" | "es" | "pt" | "de" | "fr" | "tr" | "zh" | "ja" | "ko";

/** Название языка на нём самом — так игрок найдёт свой язык, не зная текущего. */
export const LANGUAGES: readonly { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "ru", name: "Русский" },
  { id: "es", name: "Español" },
  { id: "pt", name: "Português" },
  { id: "de", name: "Deutsch" },
  { id: "fr", name: "Français" },
  { id: "tr", name: "Türkçe" },
  { id: "zh", name: "简体中文" },
  { id: "ja", name: "日本語" },
  { id: "ko", name: "한국어" },
];

type Table = Record<string, string>;

const LOADERS: Record<Exclude<Lang, "en">, () => Promise<{ default: Table }>> = {
  ru: () => import("./locales/ru.ts"),
  es: () => import("./locales/es.ts"),
  pt: () => import("./locales/pt.ts"),
  de: () => import("./locales/de.ts"),
  fr: () => import("./locales/fr.ts"),
  tr: () => import("./locales/tr.ts"),
  zh: () => import("./locales/zh.ts"),
  ja: () => import("./locales/ja.ts"),
  ko: () => import("./locales/ko.ts"),
};

const KEY = "dungeon-lang";

let lang: Lang = "en";
let table: Table = {};
const listeners = new Set<(next: Lang) => void>();

function isLang(value: unknown): value is Lang {
  return typeof value === "string" && LANGUAGES.some((item) => item.id === value);
}

/** Сохранённый выбор, иначе язык браузера, иначе английский. */
export function preferredLanguage(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* приватный режим */
  }
  const list = typeof navigator === "undefined" ? [] : [...(navigator.languages ?? []), navigator.language];
  for (const tag of list) {
    const base = String(tag ?? "").toLowerCase().split("-")[0];
    if (isLang(base)) return base;
  }
  return "en";
}

export function language(): Lang {
  return lang;
}

/** Строка на текущем языке. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const raw = table[text] ?? text;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** Перевести готовую английскую строку из данных (имя вещи, описание). */
export function tData(text: string): string {
  return table[text] ?? text;
}

async function load(next: Lang): Promise<Table> {
  if (next === "en") return {};
  try {
    return (await LOADERS[next]()).default;
  } catch {
    return {};
  }
}

/** Подгрузить язык и запомнить выбор. Экраны перерисовываются через onLanguageChange. */
export async function setLanguage(next: Lang, remember = true): Promise<void> {
  const loaded = await load(next);
  lang = next;
  table = loaded;
  if (typeof document !== "undefined") document.documentElement.lang = next;
  if (remember) {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* приватный режим */
    }
  }
  for (const listener of listeners) listener(next);
}

/** На экране загрузки: язык готов раньше первого кадра. */
export function languageReady(): Promise<void> {
  return setLanguage(preferredLanguage(), false);
}

export function onLanguageChange(listener: (next: Lang) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
