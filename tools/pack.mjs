import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { PNG } from "pngjs";

import { config, levelDir } from "../src/config.ts";
import { readEffect, projectileNames } from "../src/effect.ts";
import { Board, entranceIds, readMap, readProperties } from "../src/map.ts";
import { packAvatar } from "./avatar.mjs";
import { loadBattle } from "./battle.mjs";
import { imageLibrary } from "./images.mjs";
import { packSounds } from "./sounds.mjs";
if (!/^pve\d+_\d+\.json$/i.test(config.map)) throw Error("无效关卡文件名");
const root = resolve("public"),
  out = resolve(root, levelDir);
mkdirSync(out, { recursive: true });
function asset(path) {
  return readFileSync(resolve(root, path), "utf8");
}
const map = readMap(asset("level/" + config.map));
const board = new Board(
  map,
  readProperties(asset("object/mapElem/mapElem.json")),
);

const battle = loadBattle(config.map, config.slots);
const sounds = packSounds(root, config.map, battle);
const obj = resolve(root, "object");
const { files, cache } = imageLibrary(root),
  frames = {},
  sprites = [];
function add(name, list) {
  if (!list.length) throw Error("未找到图像帧 " + name);
  frames[name] = list.map(({ img, dx, dy }) => {
    const rect = [0, 0, img.width, img.height, dx, dy];
    sprites.push({ img, rect });
    return rect;
  });
}
const groups =
  "- desert snow town mine water field bomb bun pig treasure match sculpture machine box practice exploration common pve tank".split(
    " ",
  );
for (const id of new Set(board.pieces.map((p) => p.info.id))) {
  const folder = "mapElem/" + groups[Math.floor(id / 1000)];
  const base = "elem" + (id % 1000);
  add("tile" + id, files(folder, base + "_stand"));
  const die = files(folder, base + "_die");
  if (die.length) add("die" + id, die);
  if (entranceIds.has(id)) {
    const trigger = files(folder, base + "_trigger");
    if (trigger.length) add("trigger" + id, trigger);
  }
}

function recipeFor(file) {
  return JSON.parse(
    readFileSync(resolve(obj, "player", file + ".json"), "utf8"),
  );
}
function overlay(dst, { img, dx, dy }) {
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4,
        j = ((dy + y) * dst.width + dx + x) * 4;
      const a = img.data[i + 3] / 255;
      if (
        !a ||
        x + dx < 0 ||
        x + dx >= dst.width ||
        y + dy < 0 ||
        y + dy >= dst.height
      )
        continue;
      const b = ((1 - a) * dst.data[j + 3]) / 255;
      for (let k = 0; k < 3; k++)
        dst.data[j + k] = Math.round(
          (img.data[i + k] * a + dst.data[j + k] * b) / (a + b),
        );
      dst.data[j + 3] = Math.round(255 * (a + b));
    }
}

const order = recipeFor("player_z");
function actor(id) {
  const recipe = recipeFor("player" + id);
  for (const action of ["stand", "walk"]) {
    const parts = Object.entries(recipe[action]).map(([part, num]) => ({
      part,
      paths: files(part, part + num + "_" + action),
    }));
    const body = parts.find((p) => p.part === "body" || p.part === "cloth");
    if (!body?.paths.length) throw Error("缺少角色动作 " + id + " " + action);
    // 泡泡与卡牌的待机共用正面六帧，行走才按四向分组。
    if (parts.length === 1 && parts[0].part === "cloth") {
      add(
        "actor" + id + action,
        body.paths.map((n) => ({
          ...n,
          dx: n.dx - 50,
          dy: n.dy - 84,
        })),
      );
      continue;
    }
    const stride = body.paths.length / 4;
    if (!Number.isInteger(stride)) throw Error("角色方向帧数错误 " + id);
    const result = [];
    for (let dir = 0; dir < 4; dir++) {
      const suffix = "_z_" + ["right", "up", "left", "down"][dir];
      const z = (p) => order[action][p.part + suffix] ?? 0;
      parts.sort((a, b) => z(a) - z(b));
      for (let f = 0; f < stride; f++) {
        const img = new PNG({ width: 100, height: 100 });
        for (const { part, paths } of parts) {
          if (part === "leg" && recipe[action].leg === 1) continue; // 独立的六帧光圈，不是方向帧
          if (part === "cladorn" && !paths.length) continue; // player33.json 的独立装饰在此资源包中缺失
          if (!paths.length || paths.length % 4)
            throw Error("缺少部件 " + part + " / " + id);
          const count = paths.length / 4;
          overlay(img, paths[count * dir + Math.floor((f * count) / stride)]);
        }
        result.push({ img, dx: -50, dy: -76 });
      }
    }
    add("actor" + id + action, result);
  }
  if (id !== config.player.image) return;
  for (const action of ["die", "win"]) {
    let path = files("cloth", "cloth" + recipe[action]?.cloth + "_" + action);
    if (!path.length)
      path = files("cloth", "cloth" + recipe.stand.cloth + "_" + action);
    if (path.length)
      add(
        "actor" + id + action,
        path.map((n) => ({
          ...n,
          dx: n.dx - 50,
          dy: n.dy - 84,
        })),
      );
  }
}
const avatar = packAvatar(
  config.player,
  recipeFor("player" + config.player.image),
  order,
  files,
  add,
  root,
);
for (const id of new Set([
  config.player.image,
  ...battle.actors.map((n) => n.ImageID),
]))
  actor(id);
add("shadow", files("misc", "misc131_stand"));
add("nameplate", files("misc", "misc171_stand"));
const effects = {};
const required = new Set([
  "ready.json",
  "playerArrow.json",
  "baozha.json",
  "baohuzhao.json",
  "default_MapElement.json",
  "Entrance_Enter.json",
  "flash2.json",
  config.rules.hitEffect,
]);
const names = new Set(required);
for (const skill of Object.values(battle.abilities)) {
  if (skill.move?.AnimID) {
    const variants = projectileNames(skill.move.AnimID);
    if (variants.some((key) => existsSync(resolve(root, "effect", key))))
      for (const key of variants) names.add(key);
    else names.add(skill.move.AnimID);
  }
  for (const state of [skill.prepare, skill.trigger, skill.trap]) {
    for (const v of Object.values(state))
      if (typeof v === "string" && v.endsWith(".json")) names.add(v);
  }
}
const glowNames = new Set();
for (const [slot, key] of Object.entries(avatar.glow)) {
  for (const suffix of slot === "wing" ? ["", "_right", "_left"] : [""]) {
    const name = key + suffix + ".json";
    glowNames.add(name);
    names.add(name);
  }
}
for (const name of names) {
  if (!/^[\w-]+\.json$/i.test(name)) throw Error("特效文件名无效 " + name);
  const path = resolve(
    root,
    glowNames.has(name) ? "avatareffect" : "effect",
    name,
  );
  if (!glowNames.has(name) && !required.has(name) && !existsSync(path)) {
    console.warn(config.map + " 缺少技能特效，跳过 " + name);
    continue;
  }
  effects[name] = JSON.parse(readFileSync(path, "utf8"));
  for (const { name: key } of readEffect(effects[name]).tracks) {
    if (key !== "tile" && !frames[key]) add(key, files("magic", key));
  }
}
for (const { icon } of config.slots)
  add("item" + icon, files("icon/item", "item" + icon));
add("itemNum", files("number", "itemNum"));
for (let i = 1; i <= 10; i++)
  add("flame" + i, files("flame", "flame" + i + "_stand"));
add("flame255", files("flame", "flame255_stand"));

add("trap", files("item", "item20009_stand"));
for (const name of [
  "dlg_statusBar",
  "dlg_pveFunc",
  "btn_storage",
  "mask_player",
  "img_playerLife",
  "img_itemMask",
  "img_maskCycle",
])
  add(name, files("ui/game", name));
for (const name of ["btn_leavegame", "number3"])
  add(name, files("ui/common", name));
const role =
  "- xwk tt xq cl bbl hy mly hwz boy cbz xz ls kl nz wll yy - yd ld ge tb girl".split(
    " ",
  )[config.player.image];
const portrait = files("ui/room/char", "icon_" + (role || config.player.image));
if (portrait.length) add("portrait", portrait);
// levelCFG.py 的主等级与副等级图标。
const lvl = Math.min(180, Math.max(1, config.player.level)) - 1,
  major = Math.floor(lvl / 6) + 1;
const prefix =
  major === 10
    ? "a"
    : major === 20
      ? "b"
      : major <= 19
        ? "t"
        : major <= 23
          ? "c"
          : major <= 26
            ? "d"
            : major <= 29
              ? "e"
              : "f";
add("medal", files("ui/level/medal", String(major).padStart(3, "0")));
add("tie", files("ui/level/tie", prefix + "0" + ((lvl % 6) + 1)));

// 按高度装架，每帧留 1 像素边距。坐标表顺序独立于装箱顺序。
sprites.sort((a, b) => b.img.height - a.img.height);
const width = 2048;
let x = 1,
  y = 1,
  row = 0;
for (const { img, rect } of sprites) {
  if (img.width + 2 > width) throw Error("超宽图块");
  if (x + img.width >= width) {
    x = 1;
    y += row + 2;
    row = 0;
  }
  rect[0] = x;
  rect[1] = y;
  row = Math.max(row, img.height);
  x += img.width + 2;
}
const height = y + row + 1;
if (height > 4096) throw Error("图集高度超过 4096，请拆分角色包");
const atlas = new PNG({ width, height });
for (const { img, rect } of sprites)
  PNG.bitblt(img, atlas, 0, 0, img.width, img.height, rect[0], rect[1]);
const pixels = PNG.sync.write(atlas);
writeFileSync(resolve(out, "altas.png"), pixels);
writeFileSync(
  resolve(out, "frames.json"),
  JSON.stringify({ map: config.map, frames, effects, avatar, battle, sounds }),
);
console.log(
  config.map,
  cache.size,
  "图像 →",
  sprites.length,
  "frames",
  width + "×" + height,
  pixels.length,
  "bytes",
);
