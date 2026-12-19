import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { Game } from "../src/game.ts";
import { Board } from "../src/map.ts";
import { route } from "../src/npc.ts";
import { levelIcons } from "../src/session.ts";
import { Trails } from "../src/trails.ts";
import { loadBattle } from "./battle.mjs";

function emptyBoard() {
  const width = 16,
    height = 16,
    size = width * height;
  return new Board(
    {
      width,
      height,
      size,
      layers: Array.from({ length: 3 }, () => Array(size).fill(0)),
      spawns: [17],
    },
    new Map(),
  );
}
test("七泡连爆和定时恢复共用计数，每个爆心只回收一次", () => {
  const b = emptyBoard();
  const g = new Game(b, loadBattle("pve18_4.json"));
  g.begin();
  for (let x = 1; x <= 7; x++) {
    g.player.x = x * 40 + 20;
    assert.ok(g.place());
  }
  assert.equal(g.available, 0);
  g.resumeElapsed = g.resumeMs + 10;
  g.tick();
  assert.equal(g.available, 1);
  assert.equal(g.bombs.size, 7);
  g.bombs.get(17).due = 0;
  g.detonate();
  assert.equal(g.blasts, 7);
  assert.equal(g.available, 7);
  g.detonate();
  assert.equal(g.available, 7);
  assert.ok(g.place());
  assert.equal(g.available, 6);
});
test("足迹留在原地、超时清除，停步后幻影分批消失", () => {
  const t = new Trails();
  for (let i = 0; i <= 13; i++)
    t.update(i * 33, 33, { x: 10 + i * 6, y: 20, dir: 0 }, true, false);
  assert.deepEqual(
    t.prints.map((p) => p.x),
    [40, 10],
  );
  assert.equal(t.shadows().length, 4);
  const idle = (i) =>
    t.update(i * 33, 33, { x: 88, y: 20, dir: 0 }, false, false);
  idle(14);
  assert.equal(t.shadows().length, 2);
  for (let i = 15; i < 22; i++) idle(i);
  assert.equal(t.shadows().length, 0);
  assert.ok(t.prints.length);
  for (let i = 22; i < 43; i++) idle(i);
  assert.equal(t.prints.length, 0);
});
test("同代价追踪按坐标比较，目标不同首步会变化", () => {
  const b = emptyBoard(),
    i = b.at(7, 7);
  const first = (x, y) => route(b, i, b.at(x, y), () => true)[0];
  assert.equal(first(9, 8), b.at(8, 7));
  assert.equal(first(6, 9), b.at(7, 8));
});
test("180 个等级覆盖 30 枚勋章和 42 条绶带，资源均有实际帧", () => {
  const medals = new Set(),
    ties = new Set();
  for (let i = 1; i <= 180; i++) {
    const { medal, tie } = levelIcons(i);
    medals.add(medal);
    ties.add(tie);
  }
  assert.equal(medals.size, 30);
  assert.equal(ties.size, 42);
  for (const path of [...medals, ...ties]) {
    const stem = "public/object/" + path;
    assert.ok(JSON.parse(readFileSync(stem + ".json")).frames.length);
    assert.ok(readFileSync(stem + ".png").length);
  }
});
