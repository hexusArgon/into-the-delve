/**
 * Шрифты игры лежат в сборке (OFL, пакеты @fontsource), а не берутся из системы: Palatino есть
 * на Windows и macOS, но не на Android. Заголовки — Cinzel (римские капители), текст — Alegreya.
 * Берётся только латиница: тексты игры английские.
 */

import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/alegreya/latin-400.css";
import "@fontsource/alegreya/latin-400-italic.css";
import "@fontsource/alegreya/latin-700.css";

/** Заголовки, подписи меню, кнопки. */
export const DISPLAY_FONT = '"Cinzel", "Palatino Linotype", Palatino, serif';
/** Текст, числа, подсказки, надписи на холсте. */
export const TEXT_FONT = '"Alegreya", "Palatino Linotype", Palatino, serif';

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
