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

interface Pattern {
  re: RegExp;
  names: string[];
  out: string;
  /** Сколько в ключе своих букв: чем больше, тем точнее шаблон. */
  weight: number;
}

let patterns: Pattern[] = [];
let cache = new Map<string, string>();

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Ключи с {0}, {name} — шаблоны: «Level {0}.» узнаёт «Level 7.». В шаблоне должно быть хоть одно слово. */
function compile(source: Table): Pattern[] {
  const list: Pattern[] = [];
  for (const [key, out] of Object.entries(source)) {
    if (!key.includes("{")) continue;
    const parts = key.split(/(\{\w+\})/);
    const literal = parts.filter((part) => !/^\{\w+\}$/.test(part)).join("");
    if ((literal.match(/\p{L}/gu) ?? []).length < 3) continue;
    const names: string[] = [];
    const body = parts
      .map((part) => {
        const m = /^\{(\w+)\}$/.exec(part);
        if (!m) return escape(part);
        names.push(m[1]!);
        return "(.+?)";
      })
      .join("");
    list.push({ re: new RegExp(`^${body}$`, "su"), names, out, weight: literal.length });
  }
  // Точные шаблоны первыми: «Success. Level {0}.» раньше «{0} {1} Level {2}.».
  return list.sort((a, b) => b.weight - a.weight);
}

function byPattern(text: string, depth: number): string | null {
  for (const pattern of patterns) {
    const m = pattern.re.exec(text);
    if (!m) continue;
    const values: Record<string, string> = {};
    pattern.names.forEach((name, index) => {
      const raw = m[index + 1] ?? "";
      values[name] = depth < 2 ? translateText(raw, depth + 1) : raw;
    });
    return pattern.out.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
  }
  return null;
}

/**
 * Любая английская строка интерфейса → текущий язык: точное совпадение, шаблон с числами,
 * иначе по строкам и по предложениям (описания способностей склеены из нескольких фраз).
 * Не нашлось — строка остаётся как есть.
 */
export function translateText(text: string, depth = 0): string {
  if (lang === "en" || !text || !/\p{L}/u.test(text)) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const trimmed = text.trim();
  let out: string | null = table[trimmed] ?? byPattern(trimmed, depth);
  if (out === null && trimmed.includes("\n")) {
    out = trimmed
      .split("\n")
      .map((line) => translateText(line, depth))
      .join("\n");
  } else if (out === null && depth === 0) {
    const sentences = trimmed.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g);
    if (sentences && sentences.length > 1) {
      const parts = sentences.map((part) => part.trim());
      const done = parts.map((part) => table[part] ?? byPattern(part, 1) ?? null);
      if (done.some((part) => part !== null)) out = done.map((part, index) => part ?? parts[index]).join(" ");
    }
  }
  const result = out === null ? text : text.replace(trimmed, out);
  if (cache.size > 4000) cache.clear();
  cache.set(text, result);
  return result;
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
  patterns = compile(loaded);
  cache = new Map();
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
