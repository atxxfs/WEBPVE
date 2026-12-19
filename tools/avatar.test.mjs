import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { config } from "../src/config.ts";
import { createAvatar, colorMask } from "../src/costume.ts";
import { readEffect } from "../src/effect.ts";
import { Game } from "../src/game.ts";
import { Board, readMap, readProperties } from "../src/map.ts";
import { View } from "../src/view.ts";
import { loadBattle } from "./battle.mjs";
import { imageLibrary } from "./images.mjs";

test("驻留陷阱的每个轨道都在地面与火焰、障碍之间", () => {
  const map = "pve18_4.json";
  const b = new Board(
    readMap(JSON.stringify(read("level/" + map))),
    readProperties(JSON.stringify(read("object/mapElem/mapElem.json"))),
  );
  const g = new Game(b, loadBattle(map, [{ icon: 21001 }]));
  g.begin();
  const skill = g.battle.abilities[21001];
  const i = g.index(g.player);
  g.spells.release({ source: g.enemies[0], skill, index: i, due: 0 });
  g.flame(i, 1, 1);
  const name = skill.trap.TrapEffect;
  const prepare = {
    ...skill.prepare,
    PrepareTime: 1000,
    HintAinm: name,
    HintFactor: 1,
  };
  g.spells.cast(g.enemies[0], { ...skill, prepare }, i);
  assert.ok(g.spells.visuals.some((v) => v.preparing && v.ground));
  const view = Object.create(View.prototype);
  const calls = [];
  Object.assign(view, {
    pool: [],
    app: { render() {} },
    world: { position: { set() {} } },
    frames: new Proxy(
      {},
      {
        get: (_, key) =>
          key
            ? [{ tex: { width: 120, height: 120 }, dx: 0, dy: 0 }]
            : undefined,
      },
    ),
    fx: {
      "Entrance_Enter.json": { interval: 100 },
      "default_MapElement.json": { interval: 100 },
      [name]: readEffect(read("effect/" + name)),
    },
    draw: (key, _f, _x, _y, z) => {
      calls.push([key, z]);
      return {
        pivot: { set() {} },
        position: { set() {} },
        scale: { set() {} },
      };
    },
  });
  g.now = 100;
  view.render(g);
  const trap = calls
    .filter(([key]) => key.startsWith("magic"))
    .map(([, z]) => z);
  const ground = new Set(
    b.pieces.filter((p) => p.layer === 2).map((p) => "tile" + p.info.id),
  );
  const tiles = calls.filter(([k]) => k.startsWith("tile"));
  assert.ok(
    trap.length &&
      tiles.some(([k]) => ground.has(k)) &&
      tiles.some(([k]) => !ground.has(k)),
  );
  for (const [k, z] of tiles)
    assert.ok(ground.has(k) ? z < Math.min(...trap) : z > Math.max(...trap));
  assert.ok(calls.find(([k]) => k === "flame1")[1] > Math.max(...trap));
});
const read = (file) => JSON.parse(readFileSync("public/" + file));
const { files } = imageLibrary("public");
async function fixture(id = 10) {
  const player = structuredClone(config.player);
  Object.assign(player.adorn, {
    cap: 1,
    fpack: 1,
    eye: 5,
    footprint: 1,
    bomb: 100,
  });
  player.color = 1;
  for (const slot of Object.values(player.glow)) slot.level = 5;
  const frames = {};
  const avatar = await createAvatar(
    read("object/player/player" + id + ".json"),
    read("object/player/player_z.json"),
    async (key, path) => {
      try {
        return (frames[key] = read("object/" + path + ".json"));
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
    },
    player,
  );
  return { avatar, frames };
}
test("原版彩色蒙版保持透明度，蓝色以外的区域不受影响", async () => {
  const src = files("cloth", "cloth11001_stand_m")[0];
  const pixels = Buffer.from(src.img.data);
  const masks = Array.from({ length: 8 }, (_, i) =>
    Buffer.from(colorMask(src.img.data, i)),
  );
  assert.equal(new Set(masks.map((buf) => buf.toString("hex"))).size, 8);
  assert.deepEqual(src.img.data, pixels);
  for (const mask of masks)
    for (let i = 3; i < mask.length; i += 4) assert.equal(mask[i], pixels[i]);
  assert.equal((await fixture(9)).avatar.actions.die[0][0].masks, 2);
});
test("单帧待机的角色独立播放装饰，背包按朝向换层，翅膀选择左右光效", async () => {
  const { avatar } = await fixture();
  const view = Object.create(View.prototype);
  const calls = [],
    fx = [];
  Object.assign(view, {
    avatar,
    idleSince: 0,
    previousTime: -1,
    draw: (...args) => calls.push(args),
    effect: (...args) => fx.push(args),
  });
  const g = { player: { hp: 1, walk: 0, dir: 3 }, now: 400, introMs: 0 };
  const frame = (part) =>
    calls.find((c) => c[0] === "avatar_" + part + "_stand");
  const draw = (dir) => {
    g.player.dir = dir;
    calls.length = fx.length = 0;
    view.drawPlayer(g, 100, 100, 1);
  };
  draw(3);
  assert.equal(frame("cloth")[1], 3);
  assert.equal(frame("cap")[1], 20);
  assert.ok(frame("fpack")[4] < frame("cloth")[4]);
  assert.equal(frame("footprint"), undefined);
  draw(1);
  assert.ok(frame("fpack")[4] > frame("cloth")[4]);
  for (const [dir, side] of [
    [0, "left"],
    [2, "right"],
  ]) {
    draw(dir);
    assert.ok(fx.some(([key]) => key === "wing5_blue_" + side + ".json"));
  }
});
test("全部 180 个装饰光效引用可读取的帧", () => {
  const keys = readdirSync("public/avatareffect").filter((k) =>
    k.endsWith(".json"),
  );
  assert.equal(keys.length, 180);
  for (const key of keys)
    for (const t of readEffect(read("avatareffect/" + key)).tracks)
      assert.ok(files("magic", t.name).length);
});
test("同一翅膀光效在正背面分层，保留加法混合", () => {
  const name = "wing5_blue.json",
    fx = readEffect(read("avatareffect/" + name));
  const view = Object.create(View.prototype);
  let z;
  const s = {
    pivot: { set() {} },
    position: { set() {} },
    scale: { set() {} },
  };
  Object.assign(view, {
    fx: { [name]: fx },
    frames: { [fx.name]: files("magic", fx.name) },
    draw: (_name, _i, _x, _y, layer) => {
      z = layer;
      return s;
    },
  });
  view.effect(name, 0, 0, 0, false, 10, 3);
  assert.ok(z < 10);
  assert.equal(s.blendMode, "add");
  view.effect(name, 0, 0, 0, false, 10, 1);
  assert.ok(z > 10);
});
