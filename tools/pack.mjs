import {
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { resolve, basename } from "node:path";

import { PNG } from "pngjs";

import { config } from "../src/config.ts";
import { readEffect } from "../src/effect.ts";
import { Board, readMap, readProperties } from "../src/map.ts";
import { loadBattle } from "./battle.mjs";
import { packSounds } from "./sounds.mjs";

const root = resolve("../.."),
  out = resolve(
    process.argv.includes("--check")
      ? "node_modules/.cache/check-level"
      : "public/level",
  );
mkdirSync(out, { recursive: true });
function copy(path) {
  const src = resolve(root, path);
  copyFileSync(src, resolve(out, basename(path)));
  return readFileSync(src);
}
if (!/^pve\d+_\d+\.map$/i.test(config.map)) throw Error("无效关卡文件名");
const map = readMap(copy("map/" + config.map));
const board = new Board(
  map,
  readProperties(copy("object/mapElem/mapElem.prop")),
);

const battle = loadBattle(config.map, config.slots);
const sounds = packSounds(root, out, config.map, battle);
const obj = resolve(root, "object");
const folders = new Map(),
  images = new Map(),
  frames = {},
  sprites = [];
function files(folder, prefix) {
  if (!folders.has(folder))
    folders.set(folder, readdirSync(resolve(obj, folder)).sort());
  return folders
    .get(folder)
    .filter(
      (n) =>
        n.toLowerCase().startsWith(prefix.toLowerCase() + "_") &&
        /^\d{4}_-?\d+_-?\d+\.png$/i.test(n.slice(prefix.length + 1)),
    )
    .map((n) => resolve(obj, folder, n));
}
function read(file) {
  if (!images.has(file)) {
    const [, dx, dy] = file.match(/_(-?\d+)_(-?\d+)\.png$/i);
    images.set(file, {
      img: PNG.sync.read(readFileSync(file)),
      dx: +dx,
      dy: +dy,
    });
  }
  return images.get(file);
}
function add(name, list) {
  if (!list.length) throw Error("未找到 PNG 帧 " + name);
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
  add("tile" + id, files(folder, base + "_stand").map(read));
  const die = files(folder, base + "_die");
  if (die.length) add("die" + id, die.map(read));
}

function ini(file) {
  const sections = {};
  let section;
  for (const line of readFileSync(
    resolve(obj, "player", file + ".ini"),
    "utf8",
  ).split(/\r?\n/)) {
    const header = line.match(/^\s*\[(\w+)\]/),
      pair = line.match(/^\s*(\w+)\s*=\s*(\d+)/);
    if (header) section = sections[header[1]] = {};
    if (pair && section) section[pair[1]] = +pair[2];
  }
  return sections;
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

const order = ini("player_z");
function actor(id) {
  const recipe = ini("player" + id);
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
          ...read(n),
          dx: read(n).dx - 50,
          dy: read(n).dy - 76,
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
          if (part === "cladorn" && !paths.length) continue; // player33.ini 的独立装饰在此资源包中缺失
          if (!paths.length || paths.length % 4)
            throw Error("缺少部件 " + part + " / " + id);
          const count = paths.length / 4;
          overlay(
            img,
            read(paths[count * dir + Math.floor((f * count) / stride)]),
          );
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
          ...read(n),
          dx: read(n).dx - 50,
          dy: read(n).dy - 76,
        })),
      );
  }
}
for (const id of new Set([
  config.player.image,
  ...battle.actors.map((n) => n.ImageID),
]))
  actor(id);
const effects = {};
const names = new Set([
  "ready.eff",
  "baozha.eff",
  "baohuzhao.eff",
  "default_MapElement.eff",
  "flash2.eff",
]);
for (const skill of Object.values(battle.abilities)) {
  for (const state of [skill.prepare, skill.trigger, skill.trap]) {
    for (const v of Object.values(state))
      if (typeof v === "string" && v.endsWith(".eff")) names.add(v);
  }
}
for (const name of names) {
  if (!/^[\w-]+\.eff$/i.test(name)) throw Error("特效文件名无效 " + name);
  const text = readFileSync(resolve(root, "effect", name), "utf8");
  effects[name] = text;
  for (const { name: key } of readEffect(text).tracks) {
    if (key !== "tile" && !frames[key]) add(key, files("magic", key).map(read));
  }
}
// FUN_005dac82 使用 res/uiRes/icon/item/item%d.img。参照 data/unpack_object.py
// 单帧背包图标、多帧数字。每一帧的行数据均紧排。
function dimg(path) {
  const buf = readFileSync(resolve(root, "res/uiRes", path));
  let pos = 40;
  if (buf.toString("ascii", 4, 8) !== "DIMG")
    throw Error("DIMG 头错误 " + path);
  const list = Array.from({ length: buf.readUInt32LE(16) }, () => {
    const dx = buf.readInt32LE(pos + 4),
      dy = buf.readInt32LE(pos + 8);
    const w = buf.readUInt32LE(pos + 16),
      h = buf.readUInt32LE(pos + 20);
    if (buf.readUInt32LE(pos + 12) !== 3 || pos + 28 + w * h * 3 > buf.length)
      throw Error("DIMG 帧错误 " + path);
    pos += 28;
    const img = new PNG({ width: w, height: h });
    for (let i = 0; i < w * h; i++) {
      const v = buf.readUInt16LE(pos + i * 2);
      img.data[i * 4] = (v >> 8) & 248;
      img.data[i * 4 + 1] = (v >> 3) & 252;
      img.data[i * 4 + 2] = (v << 3) & 248;
      img.data[i * 4 + 3] = Math.min(255, buf[pos + w * h * 2 + i] * 8);
    }
    pos += 3 * w * h;
    return { img, dx, dy };
  });
  if (pos !== buf.length) throw Error("DIMG 长度不匹配 " + path);
  return list;
}
for (const { icon } of config.slots)
  add("item" + icon, dimg("icon/item/item" + icon + ".img"));
add("itemNum", dimg("number/itemNum.img"));
for (let i = 1; i <= 10; i++)
  add("flame" + i, files("flame", "flame" + i + "_stand").map(read));
add("flame255", files("flame", "flame255_stand").map(read));
add("bomb1", files("bomb", "bomb1_stand").map(read));
add("trap", files("item", "item20009_stand").map(read));
for (const name of [
  "dlg_statusBar",
  "dlg_pveFunc",
  "btn_storage",
  "mask_player",
  "img_playerLife",
  "img_itemMask",
  "img_maskCycle",
])
  add(name, files("ui/game", name).map(read));
for (const name of ["btn_leavegame", "number3"])
  add(name, files("ui/common", name).map(read));
const role =
  "- xwk tt xq cl bbl hy mly hwz boy cbz xz ls kl nz wll yy - yd ld ge tb girl".split(
    " ",
  )[config.player.image];
const portrait = files("ui/room/char", "icon_" + (role || config.player.image));
if (portrait.length) add("portrait", portrait.map(read));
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
add("medal", files("ui/level/medal", String(major).padStart(3, "0")).map(read));
add("tie", files("ui/level/tie", prefix + "0" + ((lvl % 6) + 1)).map(read));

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
writeFileSync(resolve(out, "atlas.png"), pixels);
writeFileSync(
  resolve(out, "frames.json"),
  JSON.stringify({ map: config.map, frames, effects, battle, sounds }),
);
console.log(
  config.map,
  images.size,
  "PNGs →",
  sprites.length,
  "frames",
  width + "×" + height,
  pixels.length,
  "bytes",
);
