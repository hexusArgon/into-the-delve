// Проверка интерфейса в настоящем браузере: собранная игра (dist/) открывается в Chromium,
// скрипт проходит урок, хаб, меню боя, гильдию и настройки и смотрит, что окна видны на экране.
// Ловит поломки вроде «тема сдвинула карточку урока за край экрана, и Skip не нажать».
//
// Нужен Playwright: npm i -D playwright && npx playwright install chromium
// Без него проверка пропускается с предупреждением: сборка на платформе идёт без браузера.
// Запуск: npm run check:ui (после npm run build). Код выхода 1 — что-то сломано.
import { createRequire } from "node:module";
import { preview } from "vite";

let chromium;
try {
  ({ chromium } = await import("playwright").catch(() => createRequire(import.meta.url)("playwright")));
} catch {
  console.warn("ui-check: Playwright не установлен — проверка интерфейса пропущена (npm i -D playwright && npx playwright install chromium).");
  process.exit(0);
}

const server = await preview({ preview: { port: 4179, strictPort: false, host: "127.0.0.1" }, logLevel: "silent" });
const url = server.resolvedUrls?.local?.[0] ?? "http://127.0.0.1:4179/";
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const failures = [];
const errors = [];

function check(ok, what) {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
}

async function fresh(page, storage = {}) {
  await page.goto(url);
  await page.evaluate((items) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, storage);
  await page.reload();
  await page.waitForSelector(".dungeon-hot-label", { timeout: 90_000 });
  await page.waitForTimeout(400);
}

/** Элемент виден целиком в окне: не за краем и не нулевого размера. */
async function onScreen(page, selector) {
  return page.evaluate((sel) => {
    const node = document.querySelector(sel);
    if (!node) return false;
    const r = node.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
  }, selector);
}

const screen = (page) => page.evaluate(() => document.querySelector(".dungeon")?.dataset.screen ?? "");

for (const viewport of [{ width: 1280, height: 760 }, { width: 390, height: 844, isMobile: true, hasTouch: true }]) {
  const tag = viewport.isMobile ? "телефон" : "десктоп";
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, isMobile: viewport.isMobile, hasTouch: viewport.hasTouch });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${tag}: ${error.message}`));

  // Урок: карточка с Skip на экране, закрытые пункты объясняют почему.
  await fresh(page);
  check(await onScreen(page, ".dungeon-lesson"), `${tag}: карточка урока видна`);
  check(await onScreen(page, ".dungeon-lesson .dungeon-button"), `${tag}: кнопка Skip на экране`);
  await page.locator(".dungeon-hot-label", { hasText: "Inventory" }).click();
  check((await page.locator(".dungeon-lesson-note").count()) === 1, `${tag}: закрытый пункт меню объясняет, как открыть`);
  await page.locator(".dungeon-lesson .dungeon-button").first().click();
  await page.waitForTimeout(300);

  // Хаб после урока: каждый пункт открывается и возвращается назад.
  for (const [label, name] of [["Inventory", "inventory"], ["Auction", "market"], ["Guild", "guild"]]) {
    await page.locator(".dungeon-hot-label", { hasText: label }).click();
    await page.waitForTimeout(700);
    check((await screen(page)) === name, `${tag}: ${label} открывается`);
    check(await onScreen(page, ".dungeon-back"), `${tag}: «Назад» на экране (${label})`);
    await page.locator(".dungeon-back").first().click();
    await page.waitForTimeout(500);
  }

  // Гильдия: три вкладки.
  await page.locator(".dungeon-hot-label", { hasText: "Guild" }).click();
  await page.waitForTimeout(500);
  check((await page.locator(".dungeon-guild-tab").count()) >= 3, `${tag}: вкладки гильдии`);
  await page.locator(".dungeon-back").first().click();
  await page.waitForTimeout(400);

  // Настройки: язык переключает текст.
  await page.locator(".dungeon-gear").click();
  check(await onScreen(page, ".dungeon-settings-panel .dungeon-title"), `${tag}: окно настроек видно`);
  await page.selectOption(".dungeon-setting-select", "ru");
  await page.waitForTimeout(600);
  check((await page.locator(".dungeon-settings-panel .dungeon-title").innerText()).toLowerCase().includes("настройки"), `${tag}: язык меняется на русский`);
  await page.selectOption(".dungeon-setting-select", "en");
  await page.waitForTimeout(600);
  await page.keyboard.press("Escape");

  if (!viewport.isMobile) {
    // Бой: Esc открывает меню, «Сдаться» ведёт к итогу забега.
    await page.keyboard.press("1");
    await page.waitForTimeout(700);
    const enter = page.locator(".dungeon-adventure .dungeon-button-primary").first();
    if (await enter.count()) await enter.click();
    await page.waitForSelector("canvas", { timeout: 30_000 });
    await page.waitForTimeout(2500);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    check(await onScreen(page, ".dungeon-pause-panel"), `${tag}: меню паузы по Esc видно`);
    await page.locator(".dungeon-pause-panel .dungeon-button", { hasText: "Surrender" }).click();
    await page.waitForTimeout(1200);
    check((await screen(page)) === "summary", `${tag}: «Сдаться» ведёт к итогу забега`);
  }
  await context.close();
}

await browser.close();
await new Promise((done) => server.httpServer.close(done));
for (const error of errors) console.log(`FAIL ошибка страницы: ${error}`);
if (failures.length > 0 || errors.length > 0) {
  console.error(`ui-check: ${failures.length + errors.length} проблем.`);
  process.exit(1);
}
console.log("ui-check: интерфейс в порядке.");
