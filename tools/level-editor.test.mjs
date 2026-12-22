import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { strFromU8, unzipSync } from "fflate";

import { saveZip, loadZip } from "../src/level-editor/archive.ts";
import {
  Grid,
  changeField,
  changePosition,
  emptyScene,
  limits,
  openDraft,
  owner,
  resize,
  setSpawn,
  within,
} from "../src/level-editor/model.ts";
import { Board, readMap, readProperties } from "../src/map.ts";

const read = (file) => JSON.parse(readFileSync("public/" + file, "utf8"));
const types = readProperties(
  readFileSync("public/object/mapElem/mapElem.json", "utf8"),
);
const images = readdirSync("public/object/player")
  .filter((f) => /^player\d+\.json$/.test(f))
  .map((f) => +f.slice(6, -5));
function open(file = "pve01_8.json") {
  const level = read("level/" + file);
  const scene = level.battle ? read("config/" + level.battle) : emptyScene();
  return openDraft(level, scene, types, images).draft;
}

test("内置关卡导出后可供 Board 加载，战场和额外坐标可往返", () => {
  for (const file of readdirSync("public/level").filter((f) =>
    /^pve\d+_\d+\.json$/.test(f),
  )) {
    const d = open(file);
    const before = read("level/" + file);
    const grid = new Grid(d.level, types);
    d.confirmed.fill(true);
    const bytes = saveZip("Stage_42", d, types, images);
    const contents = unzipSync(bytes);
    const map = readMap(strFromU8(contents["level/Stage_42.json"]));
    assert.equal(map.seats, 4);
    assert.equal(map.battle, "battlefield_Stage_42.json");
    assert.deepEqual(map.extraLists, before.extraLists);
    const board = new Board(map, types);
    assert.equal(board.pieces.length, grid.pieces.size);
    board.cells.forEach((c, i) =>
      assert.equal(grid.cells[1][i].index, c.piece.index),
    );
    const loaded = loadZip(bytes, types, images);
    assert.deepEqual(loaded.draft.scene, d.scene);
    assert.deepEqual(loaded.draft.level.layers, before.layers);
    assert.deepEqual(loaded.draft.level.breakables, before.breakables);
    for (const a of d.scene.actors) {
      assert.ok(within(a.bounds, d.scene.fields[owner(d.scene.fields, a)]));
    }
  }
});

test("保存需合法文件名和四个独立确认的点，缩图失效的点必须重选", () => {
  const d = open();
  const save = () => saveZip("my_level", d, types, images);
  for (const [s, i] of d.level.spawns.entries()) {
    assert.throws(save);
    setSpawn(d, s, i);
  }
  assert.throws(() => setSpawn(d, 1, d.level.spawns[0]));
  for (const name of ["", "关卡", "bad-name", "a.json", "a b", "../a"]) {
    assert.throws(() => saveZip(name, d, types, images));
  }
  setSpawn(d, 3, 39);
  resize(d, types, 38, 17);
  assert.throws(save);
  assert.equal(d.level.spawns[0], 7 * 38 + 5);
  setSpawn(d, 3, 0);
  assert.doesNotThrow(save);
});

test("多格不能重叠或换行，删除延伸格保留地面和分层标记", () => {
  const d = open();
  resize(d, types, 48, 17);
  const g = new Grid(d.level, types),
    wide = types.get(7003),
    small = types.get(7001);
  assert.equal(g.place(43, 1, wide, true), undefined);
  const floor = g.place(42, 2, small, true);
  const p = g.place(40, 1, wide, false);
  assert.equal(g.place(42, 1, small, true), undefined);
  assert.equal(g.place(41, 1, wide, true), undefined);
  assert.deepEqual(
    d.level.layers[1].slice(40, 46),
    [7003, -7003, -7003, -7003, -7003, -7003],
  );
  assert.equal(g.cells[1][42], p);
  d.confirmed.fill(true);
  const copy = loadZip(saveZip("Test", d, types, images), types, images);
  const restored = new Grid(copy.draft.level, types);
  assert.equal(restored.cells[2][42].breakable, true);
  assert.equal(restored.cells[1][42].breakable, false);
  g.remove(g.cells[1][42]);
  assert.equal(g.cells[2][42], floor);
  assert.ok(g.canPlace(40, 1, wide));
  assert.ok(d.level.layers[1].slice(40, 46).every((v) => v === 0));
});

test("旧图独立锚点删除后恢复下方占位，缩图不能截断隐式延伸格", () => {
  const d = open("pve11_8.json"),
    g = new Grid(d.level, types);
  const underneath = g.cells[1][807];
  g.remove(g.cells[1][847]);
  assert.equal(g.cells[1][847], underneath);
  assert.equal(g.canPlace(847, 1, types.get(7001)), false);
  d.scene = emptyScene();
  resize(d, types, 40, 21);
  assert.equal(d.level.layers[1][807], 0);
  assert.ok(d.level.spawns.includes(-1));
  assert.throws(() => saveZip("cropped", d, types, images));
  for (let slot = 0; slot < 4; slot++) setSpawn(d, slot, slot);
  assert.doesNotThrow(() => saveZip("cropped", d, types, images));
  assert.doesNotThrow(() => new Board(readMap(JSON.stringify(d.level)), types));
});

test("战区修改保留 NPC 归属和出生点，自定义 Bounds 随区域收缩", () => {
  const d = open(),
    a = d.scene.actors[0];
  const f = d.scene.fields[0];
  assert.throws(() => changeField(d, 0, { ...f, w: 5 }));
  assert.throws(() =>
    changePosition(d.scene, a, { bounds: { ...a.bounds, EndCol: 5 } }),
  );
  changePosition(d.scene, a, { bounds: { ...a.bounds, BeginCol: 4 } });
  assert.throws(() => changePosition(d.scene, a, { BornCol: 2 }));
  changeField(d, 0, { ...f, w: 38 });
  assert.equal(a.bounds.BeginCol, 4);
  assert.equal(a.bounds.EndCol, 37);
  assert.deepEqual(d.scene.actors[1].bounds, limits(d.scene.fields[0]));
  const two = open("pve02_8.json");
  assert.throws(() => changeField(two, 0, { ox: 0, oy: 0, w: 40, h: 40 }));
  assert.throws(() => resize(two, types, 7, 5));
});
