import { specOf, type RoomState } from "./sim.ts";

/** Счёт забега для заданий дня и достижений. Каждый монстр и сундук засчитывается один раз. */
export class RunTallyKeeper {
  kills = 0;
  rares = 0;
  chests = 0;
  events = 0;
  private readonly slain = new WeakSet<object>();
  private readonly opened = new Set<string>();
  private readonly rooms = new WeakSet<object>();

  observe(state: RoomState, room: number): void {
    // В зачищенной комнате монстр уже лежит с 0 HP с порога: он не наш.
    if (!this.rooms.has(state)) {
      this.rooms.add(state);
      for (const monster of state.monsters) if (monster.hp <= 0) this.slain.add(monster);
      for (const chest of state.chests) if (chest.open) this.opened.add(`${room}:${chest.x},${chest.y}`);
    }
    for (const monster of state.monsters) {
      if (monster.hp > 0 || monster.role === "spore" || this.slain.has(monster)) continue;
      this.slain.add(monster);
      this.kills += 1;
      if (specOf(monster)?.rare) this.rares += 1;
    }
    for (const chest of state.chests) {
      if (!chest.open) continue;
      const key = `${room}:${chest.x},${chest.y}`;
      if (this.opened.has(key)) continue;
      this.opened.add(key);
      this.chests += 1;
    }
  }
}
