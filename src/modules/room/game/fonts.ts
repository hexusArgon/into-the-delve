/**
 * Шрифты игры лежат в сборке (OFL, пакеты @fontsource), а не берутся из системы: Palatino есть
 * на Windows и macOS, но не на Android. Заголовки — Cinzel (римские капители), текст — Alegreya.
 * Латиница с расширением (турецкий, польский…) и кириллица: подмножества с unicode-range,
 * браузер качает файл, только если на экране есть его буквы. У Cinzel нет кириллицы —
 * заголовки на русском берут Alegreya следующей в списке. Китайский, японский и корейский
 * идут системным шрифтом: свой CJK-шрифт весит десятки мегабайт.
 */

import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/cinzel/latin-ext-600.css";
import "@fontsource/cinzel/latin-ext-700.css";
import "@fontsource/alegreya/latin-400.css";
import "@fontsource/alegreya/latin-400-italic.css";
import "@fontsource/alegreya/latin-700.css";
import "@fontsource/alegreya/latin-ext-400.css";
import "@fontsource/alegreya/latin-ext-700.css";
import "@fontsource/alegreya/cyrillic-400.css";
import "@fontsource/alegreya/cyrillic-400-italic.css";
import "@fontsource/alegreya/cyrillic-700.css";

const CJK = '"Noto Serif CJK SC", "Noto Serif CJK JP", "Noto Serif CJK KR", "Source Han Serif", "Songti SC", "Hiragino Mincho ProN", "Yu Mincho", "Batang", serif';

/** Заголовки, подписи меню, кнопки. */
export const DISPLAY_FONT = `"Cinzel", "Alegreya", "Palatino Linotype", Palatino, ${CJK}`;
/** Текст, числа, подсказки, надписи на холсте. */
export const TEXT_FONT = `"Alegreya", "Palatino Linotype", Palatino, ${CJK}`;

let ready: Promise<void> | null = null;

/**
 * Холст рисует текст только загруженным шрифтом, иначе — запасным. Ждём шрифты вместе с
 * картинками на экране загрузки. Больше двух секунд не ждём: запасной шрифт лучше пустого экрана.
 */
export function fontsReady(): Promise<void> {
  if (ready) return ready;
  if (typeof document === "undefined" || !document.fonts) return (ready = Promise.resolve());
  const loads = ["600 16px Cinzel", "700 16px Cinzel", "400 16px Alegreya", "700 16px Alegreya"].map((spec) =>
    document.fonts.load(spec).catch(() => []),
  );
  const timeout = new Promise<void>((done) => setTimeout(done, 2000));
  ready = Promise.race([Promise.all(loads).then(() => undefined), timeout]);
  return ready;
}
