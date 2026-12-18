import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { PNG } from "pngjs";

// colorlist.dat Player0 和 Player1 相同，00429350 对其余角色回退到 Player0。
const colors = [
  [0, 1.8, 2.2],
  [215, 1.8, 2.2],
  [40, 1.5, 2],
  [125, 1, 1.4],
  [320, 1.5, 2],
  [25, 2, 2],
  [280, 1.4, 1.8],
  [0, 0, 0.8],
];

// 00429720 / 00429c30 / 00429990，亮度和反向饱和度取整后转回 RGB565。
export function colorMask(frame, color) {
  const [h, sat, val] = colors[color];
  const img = new PNG({ width: frame.img.width, height: frame.img.height });
  const src = frame.img.data,
    dst = img.data;
  for (let i = 0; i < src.length; i += 4) {
    const gray = Math.floor(
      (src[i] * 30 + src[i + 1] * 59 + src[i + 2] * 11) / 100,
    );
    const v = Math.min(255, Math.trunc(gray * Math.fround(val)));
    const s = Math.min(255, Math.trunc((255 - gray) * Math.fround(sat)));
    const sector = Math.floor(h / 60);
    const low = Math.round((v * (255 - s)) / 255);
    const mid = Math.round(
      (v * (15300 - s * (sector % 2 ? h % 60 : 60 - (h % 60)))) / 15300,
    );
    const rgb = [
      [v, mid, low],
      [mid, v, low],
      [low, v, mid],
      [low, mid, v],
      [mid, low, v],
      [v, low, mid],
    ][sector];
    dst[i] = rgb[0] & 248;
    dst[i + 1] = rgb[1] & 252;
    dst[i + 2] = rgb[2] & 248;
    dst[i + 3] = src[i + 3];
  }
  return { ...frame, img };
}

export function packAvatar(player, recipe, order, files, add, root) {
  const { color, adorn, glow } = player;
  if (!Number.isInteger(color) || color < -1 || color >= colors.length)
    throw Error("player.color 应为 -1～7");
  for (const [slot, id] of Object.entries(adorn))
    if (!Number.isSafeInteger(id) || id < 0)
      throw Error("装饰编号错误 " + slot);
  const avatar = { actions: {}, glow: {} };
  for (const [slot, { level, color }] of Object.entries(glow)) {
    if (!level) continue;
    if (
      !Number.isInteger(level) ||
      level < 1 ||
      level > 5 ||
      !["black", "blue", "green", "purple", "red", "white"].includes(color)
    )
      throw Error("光效配置错误 " + slot);
    avatar.glow[slot] = slot + level + "_" + color;
  }
  const bomb = adorn.bomb || 1;
  add("bomb1", files("bomb", "bomb" + bomb + "_stand"));
  for (const action of ["stand", "walk", "die", "win"]) {
    const special = action === "die" || action === "win";
    const parts = { ...recipe[action] };
    if (!special) {
      for (const [part, id] of Object.entries(adorn))
        if (id && part !== "bomb") parts[part] = id;
      // 00442210 选择发型时用 100 号透明帽覆盖角色的固有帽子。
      if (adorn.hair) parts.cap = 100;
    }
    const layers = [];
    for (const [part, id] of Object.entries(parts)) {
      let prefix = part + id + "_" + action;
      let frames = files(part, prefix);
      if (!frames.length && special && recipe.stand[part]) {
        prefix = part + recipe.stand[part] + "_" + action;
        frames = files(part, prefix);
      }
      if (!frames.length && !special && adorn[part]) {
        prefix = part + id + "_" + (action === "walk" ? "stand" : "walk");
        frames = files(part, prefix);
      }
      if (!frames.length) {
        if (adorn[part] && !special) throw Error("找不到装饰 " + part + id);
        continue;
      }
      const key = "avatar_" + part + "_" + action;
      const { directions, bounds } = JSON.parse(
        readFileSync(resolve(root, "object", part, prefix + ".json"), "utf8"),
      );
      if (![1, 4].includes(directions) || frames.length % directions)
        throw Error("方向帧错误 " + prefix);
      add(key, frames);
      const masks = color < 0 ? [] : files(part, prefix + "_m");
      if (masks.length) {
        // cloth10901_die 仅前两帧有蒙版，其余帧保留原图。
        add(
          key + "_m",
          masks.map((f) => colorMask(f, color)),
        );
      }
      const small =
        (part === "footprint" || part === "huanying") && bounds[2] < 100;
      const dx = small ? -Math.floor(bounds[2] / 2) : -50;
      const dy = small
        ? part === "footprint"
          ? -Math.floor(bounds[3] / 2) - 9
          : -bounds[3]
        : -84;
      layers.push({
        key,
        part,
        dx,
        dy,
        masks: masks.length,
        directions,
        count: frames.length / directions,
      });
    }
    if (!special && !layers.length) throw Error("缺少玩家动作 " + action);
    if (layers.length)
      avatar.actions[action] = ["right", "up", "left", "down"].map((dir) => {
        const z = (p) => order[action]?.[p.part + "_z_" + dir] ?? -1;
        return [...layers].sort((a, b) => z(a) - z(b));
      });
  }
  return avatar;
}
