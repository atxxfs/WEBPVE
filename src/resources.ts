import { Rectangle, Texture } from "pixi.js";

import type { GameAudio } from "./audio.ts";
import type { Avatar } from "./avatar.ts";
import { buildBattle, type Items, type Scene } from "./battle.ts";
import { config } from "./config.ts";
import {
  colorMask,
  createAvatar,
  type Recipe,
  type SheetInfo,
} from "./costume.ts";
import { cues, type SoundBank } from "./cues.ts";
import { readEffect, projectileNames, type Effect } from "./effect.ts";
import { Board, readMap, readProperties, entranceIds } from "./map.ts";
import {
  levelIcons,
  parts,
  keys,
  type Part,
  type Session,
  type Stats,
} from "./session.ts";
import type { Battle, Ability } from "./skills.ts";

declare const __GAME_FILES__: {
  maps: string[];
  images: number[];
  sheets: string[];
  effects: string[];
  audio: string[];
};
export const { maps, images, sheets, effects, audio } = __GAME_FILES__;
const paths = new Map(sheets.map((f) => [f.toLowerCase(), f]));
const resolveSheet = (path: string) => paths.get(path.toLowerCase());
export const options = Object.fromEntries(
  keys(parts).map((part) => {
    const ids = new Set<number>([0]);
    for (const path of paths.keys())
      if (path.startsWith(part + "/" + part)) {
        const m = path.slice(part.length * 2 + 1).match(/^(\d+)_(stand|walk)$/);
        if (m) ids.add(+m[1]);
      }
    return [part, [...ids].sort((a, b) => a - b)];
  }),
) as Record<Part, number[]>;
export const roles =
  "- xwk tt xq cl bbl hy mly hwz boy cbz xz ls kl nz wll yy - yd ld ge tb girl".split(
    " ",
  );
export const url = (file: string) => import.meta.env.BASE_URL + file;

async function file(name: string) {
  const r = await fetch(url(name));
  if (!r.ok) throw Error("无法读取 " + name);
  return r;
}
export async function json<T>(name: string): Promise<T> {
  return (await file(name)).json();
}
export async function tables() {
  const [levels, items] = await Promise.all([
    json<Stats[]>("config/pvedata.json"),
    json<Items>("config/errorPPP.json"),
  ]);
  const inventory = items.items
    .filter((o) => paths.has("icon/item/item" + o.id))
    .map((o) => ({
      name: o.Name,
      icon: o.id,
      tip: o.Description || "",
      count: 10,
    }));
  return { levels, items, inventory };
}
export type Tables = Awaited<ReturnType<typeof tables>>;

// 预览只保留最近使用的原图，快速翻页时共用进行中的请求。
function cached<T>(limit: number, get: (path: string) => Promise<T>) {
  const cache = new Map<string, Promise<T>>();
  return (path: string) => {
    const hit = cache.get(path);
    if (hit) {
      cache.delete(path);
      cache.set(path, hit);
      return hit;
    }
    if (cache.size >= limit) cache.delete(cache.keys().next().value!);
    const promise = get(path).catch((err) => {
      cache.delete(path);
      throw err;
    });
    cache.set(path, promise);
    return promise;
  };
}
const metadata = cached(500, (path) =>
  json<SheetInfo>("object/" + path + ".json"),
);
const recipe = cached(120, (path) =>
  json<Recipe>("object/player/player" + path + ".json"),
);
const png = cached(90, async (path) => {
  const image = new Image();
  image.src = url("object/" + path + ".png");
  try {
    await image.decode();
  } catch {
    throw Error("无法加载 " + path + ".png");
  }
  return image;
});
export async function thumbnail(canvas: HTMLCanvasElement, path: string) {
  path =
    resolveSheet(path) ??
    resolveSheet(path.replace(/_stand$/, "_walk")) ??
    path;
  const [data, img] = await Promise.all([metadata(path), png(path)]);
  const { frames, directions } = data;
  const [x, y, w, h] = frames[directions === 4 ? (frames.length * 3) / 4 : 0];
  const size = Math.min(canvas.width / w, canvas.height / h, 2);
  canvas
    .getContext("2d")!
    .drawImage(
      img,
      x,
      y,
      w,
      h,
      (canvas.width - w * size) / 2,
      (canvas.height - h * size) / 2,
      w * size,
      h * size,
    );
}
type Frame = {
  tex: Texture;
  image: HTMLImageElement | HTMLCanvasElement;
  dx: number;
  dy: number;
};
export type Frames = Record<string, Frame[]>;
function tint(image: HTMLImageElement, color: number) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(image, 0, 0);
  const pixels = c.getImageData(0, 0, image.width, image.height);
  pixels.data.set(colorMask(pixels.data, color));
  c.putImageData(pixels, 0, 0);
  return canvas;
}
export function spellEffects(abilities: Ability[]) {
  const names = new Set<string>();
  for (const skill of abilities) {
    const anim = skill.move?.AnimID;
    if (anim)
      for (const file of [anim, ...projectileNames(anim)])
        if (effects.includes(file)) names.add(file);
    for (const state of [skill.prepare, skill.trap, skill.trigger])
      for (const name of Object.values(state))
        if (typeof name === "string" && effects.includes(name)) names.add(name);
  }
  return names;
}
export class Resources {
  frames: Frames = {};
  actors: Record<number, Avatar> = {};
  fx: Record<string, ReturnType<typeof readEffect>> = {};
  avatar!: Avatar;
  private pending = new Map<
    string,
    { path: string; info: SheetInfo; color?: number }
  >();
  private sheet = async (key: string, path: string, color?: number) => {
    const resolved = resolveSheet(path);
    if (!resolved) return;
    path = resolved;
    const info = await metadata(path);
    this.pending.set(key, { path, info, color });
    return info;
  };
  private async require(key: string, path: string) {
    if (!(await this.sheet(key, path))) throw Error("缺少素材 " + path);
  }
  async effect(name: string, folder = "effect") {
    const effect = readEffect(await json<Effect>(folder + "/" + name));
    this.fx[name] = effect;
    await Promise.all(
      effect.tracks.map((t) =>
        t.name === "tile" ? undefined : this.require(t.name, "magic/" + t.name),
      ),
    );
  }
  async player(player: Session["player"], preview: boolean) {
    const [r, order] = await Promise.all([
      recipe(String(player.image)),
      recipe("_z"),
    ]);
    this.avatar = await createAvatar(r, order, this.sheet, player, preview);
    await Promise.all([
      this.require("shadow", "misc/misc131_stand"),
      ...Object.entries(this.avatar.glow).flatMap(([k, g]) =>
        (k === "wing" ? ["", "_right", "_left"] : [""]).map((s) =>
          this.effect(g + s + ".json", "avatareffect"),
        ),
      ),
    ]);
  }
  async actor(id: number) {
    const [r, order] = await Promise.all([recipe(String(id)), recipe("_z")]);
    this.actors[id] = await createAvatar(
      r,
      order,
      this.sheet,
      undefined,
      false,
      "npc" + id,
    );
  }
  async loadPreviewPlayer() {
    // player1 的站立和行走均由 10101 部件组成。
    await Promise.all([
      this.player({ ...config.player, image: 1 }, false),
      this.require("trap", "item/item20009_stand"),
      this.effect(config.rules.hitEffect),
    ]);
  }
  async level(board: Board, battle: Battle) {
    const tasks: Promise<unknown>[] = [this.player(config.player, false)];
    const groups =
      "- desert snow town mine water field bomb bun pig treasure match sculpture machine box practice exploration common pve tank".split(
        " ",
      );
    for (const id of new Set(board.pieces.map((p) => p.info.id))) {
      const path =
        "mapElem/" + groups[Math.floor(id / 1000)] + "/elem" + (id % 1000);
      tasks.push(
        this.require("tile" + id, path + "_stand"),
        this.sheet("die" + id, path + "_die"),
      );
      if (entranceIds.has(id))
        tasks.push(this.sheet("trigger" + id, path + "_trigger"));
    }
    const avatarIds = new Set(battle.actors.map((a) => a.ImageID));
    for (const { modifiers } of Object.values(battle.abilities))
      if (modifiers.SpecialAvatarType > 0)
        avatarIds.add(modifiers.SpecialAvatarType);
    for (const id of avatarIds) tasks.push(this.actor(id));
    const names = new Set([
      ...spellEffects(Object.values(battle.abilities)),
      "ready.json",
      "playerArrow.json",
      "baozha.json",
      "default_MapElement.json",
      "Entrance_Enter.json",
      "flash2.json",
      config.rules.hitEffect,
    ]);
    for (const name of names) tasks.push(this.effect(name));
    for (const { icon } of config.slots)
      if (icon)
        tasks.push(this.require("item" + icon, "icon/item/item" + icon));
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 255])
      tasks.push(this.require("flame" + n, "flame/flame" + n + "_stand"));
    for (const key of [
      "dlg_statusBar",
      "dlg_pveFunc",
      "btn_storage",
      "mask_player",
      "img_playerLife",
      "img_itemMask",
      "img_maskCycle",
    ])
      tasks.push(this.require(key, "ui/game/" + key));
    for (const key of ["btn_leavegame", "number3"])
      tasks.push(this.require(key, "ui/common/" + key));
    const icons = levelIcons(config.player.level),
      id = config.player.image;
    tasks.push(
      this.require("nameplate", "misc/misc171_stand"),
      this.require("itemNum", "number/itemNum"),
      this.require("trap", "item/item20009_stand"),
      this.sheet("portrait", "ui/room/char/icon_" + (roles[id] || id)),
      this.require("medal", icons.medal),
      this.require("tie", icons.tie),
    );
    await Promise.all(tasks);
  }
  get count() {
    return this.pending.size;
  }
  async textures(done = () => {}) {
    const sources = new Map<string, Promise<Frame[]>>();
    await Promise.all(
      [...this.pending].map(async ([key, { path, info, color }]) => {
        const id = path + ":" + color;
        if (!sources.has(id))
          sources.set(
            id,
            png(path).then((raw) => {
              const image = color === undefined ? raw : tint(raw, color);
              const source = Texture.from(image, true).source;
              source.scaleMode = "nearest";
              return info.frames.map(([x, y, w, h, dx, dy]) => ({
                image,
                tex: new Texture({ source, frame: new Rectangle(x, y, w, h) }),
                dx,
                dy,
              }));
            }),
          );
        this.frames[key] = await sources.get(id)!;
        done();
      }),
    );
  }
  dispose() {
    for (const list of new Set(Object.values(this.frames))) {
      list[0]?.tex.source.destroy();
      for (const f of list) f.tex.destroy();
    }
  }
}
function sounds(music: string, battle: Battle): SoundBank {
  const needed = new Set<string>([
    ...Object.values(cues),
    music,
    "PlayerWin.ogg",
    "PlayerLoss.ogg",
  ]);
  for (const { prepare, trigger, move } of Object.values(battle.abilities))
    for (const name of [
      prepare.SoundRes,
      move?.SoundRes,
      trigger.SceneSoundRes,
      trigger.AffectSoundRes,
    ])
      if (name) needed.add(name);
  const files: Record<string, string> = {};
  for (const name of needed) {
    const key = name.toLowerCase(),
      path = audio.find((f) => f.toLowerCase().endsWith("/" + key));
    if (path) files[key] = path;
  }
  return { music, files };
}
export async function loadGame(
  data: Tables,
  sound: GameAudio,
  progress: (percent: number, label: string) => void,
) {
  progress(0, "读取地图");
  const [raw, props] = await Promise.all(
    ["level/" + config.map, "object/mapElem/mapElem.json"].map(async (path) =>
      (await file(path)).text(),
    ),
  );
  const map = readMap(raw),
    types = readProperties(props);
  progress(5, "读取战场");
  if (map.battle && !/^[\w-]+\.json$/.test(map.battle))
    throw Error("无效的战场配置 " + map.battle);
  const scene = map.battle ? await json<Scene>("config/" + map.battle) : null;
  const battle = buildBattle(
    config.map,
    scene,
    config.slots,
    data.items,
    data.levels,
  );
  const bank = sounds(map.music, battle);
  const assets = new Resources();
  progress(10, "读取角色与场景信息");
  await assets.level(new Board(map, types), battle);
  const total = assets.count + Object.keys(bank.files).length;
  let complete = 0;
  const done = () => {
    complete++;
    progress(
      20 + Math.floor((78 * complete) / total),
      "加载图像和音频  " + complete + " / " + total,
    );
  };
  try {
    await Promise.all([assets.textures(done), sound.load(bank, done)]);
  } catch (err) {
    assets.dispose();
    throw err;
  }
  progress(99, "准备场景");
  return { map, types, battle, assets };
}
