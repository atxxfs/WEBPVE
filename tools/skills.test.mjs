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

// 按真实战区加载，单独走技能时钟，避免寻路和接触伤害干扰范围断言。
function encounter(file, field, name) {
  const g = game(file);
  while (g.fieldIndex < field) g.advance();
  const e = g.enemies.find((a) => a.data.NickName === name);
  assert.ok(e);
  const step = (ms) => {
    g.now += ms;
    g.spells.update();
  };
  g.enemies = [e];
  return { g, e, p: g.player, s: g.spells, step };
}

test("黑暗僧侣变猪持续 6 秒，解除后恢复原角色和操作", async () => {
  const { g, e, p, s, step } = encounter("pve06_8.json", 1, "黑暗僧侣");
  const original = p.image;
  put(p, 19, 11);
  s.cast(e, g.battle.abilities[21027], g.index(p));
  step(500);
  assert.equal(p.specialAvatar, 57);
  assert.equal(g.place(), false);
  assert.ok(s.blocked(p, "CanUseItemKey"));
  const read = (path) =>
    JSON.parse(readFileSync("public/object/" + path + ".json"));
  const { createAvatar } = await import("../src/costume.ts");
  const pig = await createAvatar(
    read("player/player57"),
    read("player/player_z"),
    async (_, path) => read(path),
  );
  for (const action of ["stand", "walk"])
    assert.equal(pig.actions[action][p.dir][0].resourceId, 15701);
  step(5990);
  assert.equal(p.specialAvatar, 57);
  step(10);
  assert.equal(p.specialAvatar, undefined);
  assert.equal(p.image, original);
  assert.equal(s.blocked(p, "CanUseItemKey"), false);
  assert.ok(g.place());
});

for (const bomb of [false, true]) {
  test(
    "深寒元素朝左施放气拳，" + (bomb ? "引爆沿途糖泡" : "命中后延迟扣除 500"),
    () => {
      const { g, e, p, s, step } = encounter("pve05_8.json", 0, "深寒元素");
      put(e, 34, 29);
      put(p, 31, 29);
      if (bomb) {
        assert.ok(g.place());
        put(p, 26, 28);
      }
      e.dir = 2;
      e.mind.battle = true;
      e.mind.elapsed = 2000;
      s.choose(e);
      step(500);
      assert.equal(s.flights[0].name, "qiquan_LEFT.json");
      assert.equal(s.flights[0].dx, -400);
      step(200);
      s.updateFlights();
      assert.equal(s.flights[0].x, e.x - 70);
      step(90);
      s.updateFlights();
      assert.equal(s.flights.length, 0);
      if (bomb) {
        g.detonate();
        assert.equal(g.blasts, 1);
        assert.equal(g.bombs.size, 0);
      } else {
        put(p, 26, 28);
        step(190);
        assert.equal(p.hp, p.max);
        step(10);
        assert.equal(p.hp, p.max - 500);
      }
    },
  );
}

test("三只丝线假人相互祝福，二次生效跟随已锁定的目标，分批到期", () => {
  const g = game("pve05_8.json");
  g.advance();
  const dolls = g.enemies
    .filter((a) => a.data.NickName === "丝线假人")
    .slice(0, 3);
  const [e, b, c] = dolls;
  g.enemies = dolls;
  put(g.player, 32, 7);
  for (const [n, doll] of dolls.entries()) put(doll, 31 + n, 7);
  const bless = (a) =>
    g.spells.cast(a, g.battle.abilities[21023], g.index(g.player));
  const step = (ms) => {
    g.now += ms;
    g.spells.update();
  };
  bless(e);
  step(500);
  bless(b);
  bless(c);
  step(200);
  assert.equal(e.touchBonus, 200);
  step(300);
  step(200);
  assert.equal(e.touchBonus, 600);
  put(e, 36, 7);
  step(2000);
  assert.equal(e.touchBonus, 800);
  step(500);
  assert.equal(g.speed(e, 108), 204);
  put(g.player, 36, 7);
  g.updateEnemy(e);
  assert.equal(g.player.lost, 1355);
  step(1800);
  assert.equal(e.touchBonus, 800);
  step(500);
  assert.equal(e.touchBonus, 0);
  assert.equal(g.speed(e, 108), 108);
});

test("冰霜之王按战斗时间依次开放前刺、横扫、方形眩晕，命中按施法朝向", () => {
  const { g, e, p, s, step } = encounter("pve04_8.json", 2, "冰霜之王");
  put(e, 28, 21);
  e.mind.battle = true;
  const start = (time, id, dir, count) => {
    e.dir = dir;
    e.mind.elapsed = time;
    s.choose(e);
    assert.equal(s.preparing[0].skill.id, id);
    assert.equal(s.preparing[0].grids.length, count);
    e.dir = (dir + 1) % 4;
    step(1000);
    assert.equal(
      s.visuals.filter((v) => v.name === "dadichandou2.json").length,
      count,
    );
    step(200);
  };
  put(p, 35, 21);
  start(5000, 21019, 0, 7);
  assert.equal(p.lost, 1000);
  step(10000);
  put(p, 30, 23);
  start(16000, 21019, 3, 7);
  assert.equal(p.hp, p.max - 1000);
  put(p, 31, 20);
  start(17200, 21020, 1, 7);
  assert.equal(p.hp, p.max - 2000);
  step(10000);
  put(p, 32, 25);
  start(28000, 21019, 0, 7);
  start(29200, 21020, 1, 7);
  start(30400, 21021, 2, 81);
  assert.equal(p.hp, p.max - 2000);
  assert.ok(p.stop > g.now);
});

for (const name of ["岩浆怪", "岩浆兽"]) {
  test(name + " 显示 81 格，仅命中朝向前方 4 格，与 21094 共享冷却", () => {
    for (const [dx, dy, hit] of [
      [0, -4, true],
      [1, -1, false],
      [0, 1, false],
      [0, -5, false],
    ]) {
      const { g, e, p, s, step } = encounter("pve21_4.json", 1, name);
      put(e, 19, 20);
      put(p, 19 + dx, 20 + dy);
      e.dir = 1;
      e.mind.battle = true;
      e.mind.elapsed = 3000;
      s.choose(e);
      assert.equal(
        s.visuals.filter((v) => v.name === "daditishi.json").length,
        81,
      );
      step(1000);
      assert.equal(e.ready.get(21094), g.now + 10000);
      step(200);
      assert.equal(p.stop > g.now, hit);
      step(4800);
      assert.equal(p.stop, 0);
    }
  });
}

test("地狱火龙先灼热再狂暴，下一招即死标记玩家，结束后恢复移动", () => {
  const { g, e, p, s } = encounter("pve22_4.json", 2, "地狱火龙");
  g.now = 12000;
  g.shield = 60000;
  put(p, 19, 10);
  const sounds = [];
  g.sound = (name) => sounds.push(name);
  const fx = (name) => s.visuals.filter((v) => v.name === name + ".json");
  advance(g, 3010);
  assert.equal(s.preparing[0].skill.id, 21089);
  advance(g, 1010);
  assert.equal(s.preparing[0].skill.name, "狂暴");
  assert.deepEqual(sounds, ["X24_01.wav", "juanzhou.wav"]);
  const cell = g.index(e);
  advance(g, 2990);
  assert.equal(g.index(e), cell);
  assert.equal(fx("bianshen_zhu").length, 0);
  g.tick();
  assert.equal(new Set(fx("bianshen_zhu").map((v) => v.index)).size, 25);
  assert.equal(fx("zilihua")[0].actor, e);
  assert.equal(e.touchBonus, 500);
  assert.equal(e.defenseBonus, 500);
  g.tick();
  assert.equal(s.preparing[0].skill.id, 21091);
  assert.deepEqual(
    fx("miaozhun1").map((v) => v.index),
    [g.index(p)],
  );
  put(p, 21, 10);
  advance(g, 1200);
  assert.ok(e.walk > 0);
  assert.equal(fx("zilihua").length, 1);
});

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
