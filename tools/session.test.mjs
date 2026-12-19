import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  newSession,
  emptySlot,
  levelStats,
  equip,
  parts,
  restore,
  save,
} from "../src/session.ts";

test("等级表决定角色属性和速度档差", () => {
  const levels = JSON.parse(readFileSync("public/config/pvedata.json", "utf8"));
  assert.deepEqual(levelStats(levels, 1, 16), {
    level: 1,
    hp: 400,
    speed: 136,
    capacity: 3,
    BombResumeSpeed: 1.5,
  });
  assert.deepEqual(levelStats(levels, 30, 16), {
    level: 30,
    hp: 4500,
    speed: 200,
    capacity: 7,
    BombResumeSpeed: 0.7,
  });
  assert.throws(() => levelStats(levels, 0, 16));
});
test("互斥装扮与七格数量可恢复，缓存里的战斗数值和失效资源会被忽略", (t) => {
  let value;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => value, setItem: (_, v) => (value = v) },
  });
  t.after(() => {
    delete globalThis.localStorage;
  });
  const s = newSession();
  const { adorn } = s.player;
  equip(adorn, "cap", 9);
  equip(adorn, "hair", 3);
  assert.equal(adorn.cap, 0);
  equip(adorn, "cap", 9);
  assert.equal(adorn.hair, 0);
  s.slots[2] = emptySlot();
  s.slots[6].count = 0;
  s.player.level = 1;
  s.player.hp = 5000;
  s.settings.showNames = true;
  save(s);
  assert.equal(JSON.parse(value).hp, undefined);
  value = JSON.stringify({
    ...JSON.parse(value),
    hp: 5000,
    image: 999,
    level: 1,
  });
  const restored = newSession();
  restore(
    restored,
    [s.map],
    [7],
    Object.fromEntries(Object.keys(parts).map((k) => [k, [0, 3, 9, 295]])),
    newSession().slots,
  );
  assert.equal(restored.player.image, 7);
  assert.equal(restored.player.hp, 0);
  assert.equal(restored.player.level, 1);
  assert.equal(restored.player.adorn.cap, 9);
  assert.equal(restored.settings.showNames, true);
  assert.equal(restored.slots.length, 7);
  assert.deepEqual(restored.slots[2], emptySlot());
  assert.equal(restored.slots[3].icon, s.slots[3].icon);
  assert.equal(restored.slots[6].icon, s.slots[6].icon);
  assert.equal(restored.slots[6].count, 0);
});
