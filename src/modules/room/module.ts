import { defineModule } from "@idosgames/module-sdk";
import { loadingVeil } from "./game/loading-view.ts";
import "./game/ui.css";

type Game = ReturnType<typeof import("./game/hub.ts").mountGame>;

/**
 * Код игры — отдельный файл сборки. Он начинает качаться при настройке модуля (пока игрок
 * входит), а экран входа не ждёт его разбора. Пока файл не пришёл, на сцене — экран загрузки.
 */
export const roomModule = defineModule({
  id: "room",
  meta: { name: "Dungeon", type: "game", genre: "tactics", engine: "dom" },
  setup(ctx) {
    const code = import("./game/hub.ts");
    let game: Game | null = null;
    let running = false;
    let mounts = 0;
    ctx.registerScene({
      surface: "fullbleed-canvas",
      mount(scene) {
        const ticket = (mounts += 1);
        const veil = loadingVeil();
        veil.setRatio(0.05);
        scene.host.className = "dungeon";
        scene.host.replaceChildren(veil.root);
        void code.then((hub) => {
          if (ticket !== mounts) return;
          game = hub.mountGame(scene.host, ctx.client);
          game.setRunning(running);
        });
      },
      activate() {
        running = true;
        game?.setRunning(true);
      },
      suspend() {
        running = false;
        game?.setRunning(false);
      },
      destroy() {
        mounts += 1;
        game?.destroy();
        game = null;
      },
    });
    ctx.registerRoute({ id: "room", label: "Dungeon", icon: "⚔" });
  },
});
