import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { STEP } from "../src/game.ts";
import {
  draft,
  filename,
  importExtra,
  serialize,
  validate,
} from "../src/skill-editor/model.ts";
import { arena, Playback } from "../src/skill-editor/simulation.ts";

const catalog = JSON.parse(readFileSync("public/config/errorPPP.json"));
const levels = JSON.parse(readFileSync("public/config/pvedata.json"));
const skill = (id) =>
  draft(
    catalog,
    [],
    catalog.items.find((i) => i.id === id),
  );

test("原表全部记录另存后可无损往返，保留缺省区块、数字描述、带符号修饰和同号记录", () => {
  const copies = catalog.items.map((item, i) => ({ ...item, id: 22000 + i }));
  const raw = serialize(copies, catalog);
  assert.deepEqual(JSON.parse(raw), { items: copies });
  assert.deepEqual(importExtra(filename, raw, catalog), copies);
  const item = draft(catalog, [copies[0], copies[2]]);
  assert.deepEqual(item, { ...catalog.template, id: 22001 });
  item.PrepareState.OffsetY = 76;
  assert.equal(catalog.template.PrepareState.OffsetY, 0);
});

test("严格检查扩展文件名、根字段、嵌套字段、修饰项、编号和重复项", () => {
  const s = skill(21002);
  for (const f of [
    "errorPPP.json",
    "errorPPPExtra.txt",
    "errorpppextra.json",
    "errorPPPExtra.json.exe",
  ])
    assert.throws(() => importExtra(f, '{"items":[]}', catalog));
  for (const value of [
    [],
    null,
    { items: [s], template: {} },
    { items: [s], intervals: {} },
    { Items: [s] },
    { items: {} },
    { items: [s, s] },
  ])
    assert.throws(() => importExtra(filename, JSON.stringify(value), catalog));
  for (const patch of [
    { id: "22001" },
    { id: 21999 },
    { id: 23000 },
    { id: 22000.2 },
    { id: 21000 },
    { visible: false },
    { modifiers: { hp: 1 } },
    { modifiers: { UnchainProps: "2,,5" } },
    { TriggerState: {} },
    { PrepareState: { ...s.PrepareState, HintAnim: 0 } },
    { PrepareState: { ...s.PrepareState, PrepareTime: "500" } },
  ])
    assert.throws(() => validate([{ ...s, ...patch }], catalog));
});

function play(skills, cooldown = false) {
  const g = arena(skills, catalog.intervals, levels);
  const sounds = [];
  g.sound = (name) => sounds.push([g.now, name]);
  const playback = new Playback(g, { caster: "npc", target: "auto", cooldown });
  playback.castDue();
  function advance(ms, dir = -1) {
    for (let n = 0; n < ms; n += STEP) playback.step(dir);
  }
  return { g, sounds, advance };
}

test("火球术按施法、触发、延迟命中播放；受伤保留生命，玩家能穿过静止 NPC", () => {
  const s = skill(21002);
  s.modifiers.HP = -999999;
  const { g, sounds, advance } = play([s]);
  const npc = g.enemies[0],
    x = npc.x;
  advance(1590);
  assert.equal(g.player.lost, 0);
  advance(10);
  assert.equal(g.player.hitAt, 1600);
  assert.equal(g.player.lost, 999999);
  assert.equal(g.player.hp, Infinity);
  assert.deepEqual(sounds, [
    [0, "juanzhou.wav"],
    [1000, "bomb.wav"],
    [1600, "cry.wav"],
  ]);
  advance(1200, 2);
  assert.ok(g.player.x < x);
  assert.equal(npc.x, x);
  assert.equal(g.bombs.size, 0);
  assert.equal(npc.hp, Infinity);
  assert.equal(g.player.hitAt, 1600);
  advance(3500);
  assert.ok(g.player.hitAt > 1600);
});
test("表内模式尊重初始间隔、准备和同组冷却，快速循环可同时显示不同技能", () => {
  const a = skill(21002),
    b = skill(21002);
  b.id++;
  a.PickedUpState.InitialInterval = b.PickedUpState.InitialInterval = 500;
  const { g, advance, sounds } = play([a, b], true);
  advance(490);
  assert.equal(sounds.length, 0);
  advance(10);
  assert.equal(g.spells.preparing.length, 1);
  advance(10990);
  assert.equal(g.spells.preparing.length, 0);
  advance(10);
  assert.equal(g.spells.preparing.length, 1);
  assert.equal(play([a, b]).g.spells.preparing.length, 2);
});
