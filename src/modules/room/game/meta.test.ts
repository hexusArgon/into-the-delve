import assert from "node:assert/strict";
import { createRun, placeEvent, buildFloor, pickHubRoom } from "./floor.ts";
import { eventOptions, resolveEvent, TRADER_STOCK } from "./event-room.ts";
import { dayKey, emptyProfile, mergeProfiles, profileFrom } from "./profile.ts";
import { questsFor } from "./meta.ts";

// Задания дня: три, разные метрики, одни и те же весь день.
const a = questsFor("2026-12-08");
assert.equal(a.length, 3);
assert.equal(new Set(a.map((quest) => quest.metric)).size, 3);
assert.deepEqual(questsFor("2026-12-08").map((q) => q.id), a.map((q) => q.id));

// Слияние профилей: счётчики берут больший, достижения объединяются, урок — «или».
const left = emptyProfile();
const right = emptyProfile();
left.stats.kills = 10;
right.stats.kills = 4;
right.stats.runs = 3;
left.feats.first_blood = 200;
right.feats.first_blood = 100;
right.feats.first_floor = 300;
right.tutorial = true;
const merged = mergeProfiles(left, right);
assert.equal(merged.stats.kills, 10);
assert.equal(merged.stats.runs, 3);
assert.equal(merged.feats.first_blood, 100);
assert.equal(merged.feats.first_floor, 300);
assert.equal(merged.tutorial, true);
// Задания одного дня: забранные награды объединяются, прогресс — больший.
left.daily = { day: dayKey(), progress: { runs3: 2 }, claimed: ["kills25"] };
right.daily = { day: dayKey(), progress: { runs3: 1, chests3: 3 }, claimed: ["chests3"] };
const sameDay = mergeProfiles(left, right);
assert.equal(sameDay.daily.progress.runs3, 2);
assert.equal(sameDay.daily.progress.chests3, 3);
assert.deepEqual([...sameDay.daily.claimed].sort(), ["chests3", "kills25"]);
// Мусор с сервера не ломает профиль.
assert.equal(profileFrom({ stats: { kills: -5, runs: "x" }, feats: { a: "no" } }).stats.kills, 0);

// Комната события: не старт, не портал в хаб, без монстров, двери открыты.
let found = 0;
for (let seed = 1; seed < 60; seed += 1) {
  const run = createRun(seed);
  run.rooms.forEach((room, index) => {
    if (!room.event) return;
    found += 1;
    assert.notEqual(index, 0);
    assert.notEqual(index, run.hub);
    assert.equal(room.monsterIds.length, 0);
    assert.equal(run.cleared[index], true);
    assert.equal(run.parcels.some((parcel) => parcel.room === index && parcel.monster !== undefined), false);
  });
  assert.ok(run.rooms.filter((room) => room.event).length <= 1);
}
assert.ok(found > 10, `событий слишком мало: ${found}`);
const rooms = buildFloor(7);
placeEvent(rooms, pickHubRoom(rooms, () => 0.5), () => 0.99);
assert.equal(rooms.some((room) => room.event), false, "шанс не выпал — события нет");

// Исходы: событие не убивает, торговец не продаёт в долг и после запаса.
const hero = { hp: 50, maxHp: 400 };
assert.equal(resolveEvent("pray", hero, 0, 0, Math.random).hp, 210);
assert.ok(resolveEvent("blood", { hp: 1, maxHp: 400 }, 0, 0, Math.random).hp >= 1);
assert.equal(resolveEvent("buy", hero, 5, 0, Math.random).gold, 5);
assert.ok(resolveEvent("open", { hp: 10, maxHp: 400 }, 0, 0, () => 0.99).hp >= 1);
assert.ok(resolveEvent("open", hero, 0, 0, () => 0).gold > 0);
assert.equal(eventOptions("trader", TRADER_STOCK, 999, 0)[0]!.disabled, "Sold out.");
assert.equal(eventOptions("shrine", 1, 0, 0).length, 1);

console.log("# meta ok");
