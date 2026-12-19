import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { config } from "../src/config.ts";
import { Game, STEP } from "../src/game.ts";
import { Board, readMap, readProperties } from "../src/map.ts";
import { emptySlot } from "../src/session.ts";
import { loadBattle } from "./battle.mjs";

const types = readProperties(
  readFileSync("public/object/mapElem/mapElem.json"),
);
function game(name) {
  const map = readMap(readFileSync("public/level/" + name));
  const g = new Game(
    new Board(map, types),
    loadBattle(name, config.slots),
    () => 0,
  );
  g.begin();
  return g;
}
function advance(g, ms) {
  for (let t = 0; t < ms; t += STEP) g.tick();
}
function put(a, x, y) {
  a.x = 40 * x + 20;
  a.y = 40 * y + 20;
}

for (const [file, id, x, y] of [
  ["pve06_8.json", 21025, 15, 29],
  ["pve22_4.json", 21082, 26, 21],
]) {
  test(id + " 飞行进入糖泡格时当帧连锁，提前终止且不伤及远处目标", () => {
    const g = game(file);
    if (id === 21082) g.advance();
    const e = g.enemies.find((a) => a.data.skills.some((s) => s.id === id));
    g.enemies = [e];
    put(e, x, y);
    put(g.player, x + 2, y);
    assert.ok(g.place());
    put(g.player, x + 2, y + 1);
    assert.ok(g.place());
    put(g.player, x + 7, y);
    const skill = g.battle.abilities[id];
    g.spells.cast(e, skill, g.index(g.player));
    // 两格中心相距 80px，进入目标格要飞过 60px。
    advance(g, skill.prepare.PrepareTime + 200 - STEP);
    assert.equal(g.spells.flights.length, 1);
    assert.equal(g.bombs.size, 2);
    g.tick();
    assert.equal(g.bombs.size, 0);
    assert.equal(g.spells.flights.length, 0);
    assert.equal(g.blasts, 2);
    assert.ok(g.fires.has(g.board.at(x + 2, y)));
    assert.equal(g.available, g.capacity);
    advance(g, 1000);
    assert.equal(g.player.hp, g.player.max);
    assert.equal(g.blasts, 2);
  });
}

test("深渊火龙的首次冷却跨战区，灼热、狂暴、半月弯刀和自由祝福连续释放", () => {
  const g = game("pve20_4.json");
  g.now = 12000;
  g.enemies[0].hp = 0;
  g.advance();
  const dragon = g.enemies.at(-1);
  assert.equal(dragon.data.NickName, "深渊火龙");
  dragon.hp -= 4000;
  g.shield = 60000;
  put(g.player, 9, 10);
  const sounds = [];
  g.sound = (name) => sounds.push(name);
  const visual = (name) =>
    g.spells.visuals.filter((v) => v.name === name + ".json");
  advance(g, 3010);
  assert.equal(g.spells.preparing[0].skill.id, 21085);
  advance(g, 1010);
  assert.equal(g.spells.preparing[0].skill.id, 21086);
  assert.deepEqual(sounds, ["X24_01.wav", "juanzhou.wav"]);
  const x = dragon.x,
    y = dragon.y;
  put(g.player, 15, 10);
  advance(g, 2990);
  assert.deepEqual([dragon.x, dragon.y, dragon.walk], [x, y, 0]);
  assert.equal(visual("bianshen_zhu").length, 0);
  g.tick();
  assert.equal(visual("huoqiu_xuli").length, 0);
  const cells = new Set(visual("bianshen_zhu").map((v) => v.index));
  assert.equal(cells.size, 25);
  for (let row = 8; row <= 12; row++)
    for (let col = 7; col <= 11; col++)
      assert.ok(cells.has(g.board.at(col, row)));
  assert.equal(visual("zilihua")[0].actor, dragon);
  assert.equal(dragon.defenseBonus, 300);
  assert.equal(dragon.touchBonus, 300);
  assert.equal(dragon.ready.get(21086), g.now + 150000);
  advance(g, 20);
  assert.equal(visual("xuanzhuanjq")[0].actor, dragon);
  assert.equal(visual("kouzhadan")[0].actor, dragon);
  assert.equal(g.spells.preparing[0].skill.id, 21088);
  assert.equal(sounds.at(-1), "juanzhou.wav");
  advance(g, 500);
  assert.equal(visual("chuanqiang")[0].actor, dragon);
  assert.equal(visual("kouzhadan").length, 0);
  assert.equal(visual("xuanzhuanjq").length, 1);
  assert.equal(sounds.at(-1), "bomb.wav");
  advance(g, 190);
  assert.ok(dragon.x > x && dragon.walk > 0);
  assert.equal(dragon.hp, dragon.max - 4000);
  g.tick();
  assert.equal(dragon.hp, dragon.max - 3000);
  assert.equal(sounds.at(-1), "cry.wav");
});

test("空栏不占用相邻数字键，力量药水两次各加 300，先后到期", (t) => {
  const slots = config.slots;
  t.after(() => {
    config.slots = slots;
  });
  config.slots = slots.map(emptySlot);
  config.slots[4] = {
    icon: 20039,
    count: 2,
    name: "力量药水",
    tip: "增强糖泡",
  };
  config.slots[6] = {
    icon: 20044,
    count: 1,
    name: "小体力药水",
    tip: "恢复体力",
  };
  const g = game("pve20_4.json");
  g.enemies = [];
  g.advance();
  assert.equal(g.use(3), false);
  assert.ok(g.use(6));
  assert.equal(g.bag[6], 0);
  assert.equal(g.player.hp, g.player.max);
  assert.ok(g.use(4));
  advance(g, 500);
  const base = config.rules.damage;
  assert.equal(g.damagePower, base + 300);
  assert.equal(g.use(4), false);
  advance(g, 4500);
  assert.ok(g.use(4));
  assert.equal(g.notice, "");
  advance(g, 500);
  assert.equal(g.damagePower, base + 600);
  assert.ok(g.place());
  assert.equal(g.bombs.get(g.index(g.player)).power, base + 600);
  advance(g, 15000);
  assert.equal(g.damagePower, base + 300);
  advance(g, 5000);
  assert.equal(g.damagePower, base);
});
