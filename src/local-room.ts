import { loadingVeil } from "./modules/room/game/loading-view.ts";
import "./modules/room/game/ui.css";

/** Локальный запуск без хоста: экран загрузки сразу, код игры — отдельным файлом, как на адресе тайтла. */
export function mountLocalRoom(app: HTMLElement): void {
  const veil = loadingVeil();
  veil.setRatio(0.05);
  app.className = "dungeon";
  app.replaceChildren(veil.root);
  void import("./modules/room/game/hub.ts").then(({ mountGame }) => {
    const game = mountGame(app);
    game.setRunning(true);
  });
}
