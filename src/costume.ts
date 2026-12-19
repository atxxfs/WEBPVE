import type { Avatar, AvatarPart } from "./avatar.ts";
import type { Session } from "./session.ts";
export type Recipe = Record<string, Record<string, number>>;
export type SheetInfo = {
  directions: number;
  bounds: number[];
  frames: number[][];
};
export type SheetLoader = (
  key: string,
  path: string,
  color?: number,
) => Promise<SheetInfo | undefined>;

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
export function colorMask(src: Uint8ClampedArray, color: number) {
  const [h, sat, val] = colors[color];
  const dst = new Uint8ClampedArray(src.length);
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
  return dst;
}
export function decoration(part: string, id: number, action = "stand") {
  return part + "/" + part + id + "_" + action;
}

export async function createAvatar(
  recipe: Recipe,
  order: Recipe,
  load: SheetLoader,
  player?: Session["player"],
  preview = false,
  prefix = "avatar",
): Promise<Avatar> {
  const avatar: Avatar = { actions: {}, glow: {} };
  const adorn: Record<string, number> = player?.adorn ?? {};
  if (player) {
    for (const [slot, g] of Object.entries(player.glow))
      if (g.level)
        avatar.glow[slot as keyof Avatar["glow"]] =
          slot + g.level + "_" + g.color;
    if (!(await load("bomb1", decoration("bomb", adorn.bomb || 1))))
      throw Error("缺少糖泡图像");
  }
  const actions = preview
    ? ["stand"]
    : player
      ? ["stand", "walk", "die", "win"]
      : ["stand", "walk"];
  await Promise.all(
    actions.map(async (action) => {
      const special = action === "die" || action === "win";
      const parts = { ...recipe[action] };
      if (!special) {
        for (const [part, id] of Object.entries(adorn))
          if (id && part !== "bomb") parts[part] = id;
        if (adorn.hair) parts.cap = 100;
      }
      const loaded = await Promise.all(
        Object.entries(parts).map(
          async ([part, id]): Promise<AvatarPart | undefined> => {
            if (!player && part === "leg" && id === 1) return;
            const key = prefix + "_" + part + "_" + action;
            let path = decoration(part, id, action);
            let info = await load(key, path);
            if (!info && special && recipe.stand[part])
              path = decoration(part, recipe.stand[part], action);
            else if (!info && !special && adorn[part])
              path = decoration(part, id, action === "walk" ? "stand" : "walk");
            if (!info) info = await load(key, path);
            if (!info) {
              if (adorn[part] && !special) throw Error("找不到装饰 " + path);
              return;
            }
            const { directions, bounds, frames } = info;
            if (![1, 4].includes(directions) || frames.length % directions)
              throw Error("方向帧错误 " + path);
            const masks =
              player && player.color >= 0
                ? await load(key + "_m", path + "_m", player.color)
                : undefined;
            const small =
              (part === "footprint" || part === "huanying") && bounds[2] < 100;
            const dx = small ? -Math.floor(bounds[2] / 2) : -50;
            const dy = small
              ? part === "footprint"
                ? -Math.floor(bounds[3] / 2) - 9
                : -bounds[3]
              : !player && Object.keys(parts).length > 1
                ? -76
                : -84;
            return {
              key,
              part,
              dx,
              dy,
              masks: masks?.frames.length ?? 0,
              directions,
              count: frames.length / directions,
              resourceId:id,
            };
          },
        ),
      );
      const layers = loaded.filter((p) => p !== undefined);
      if (!layers.length && !special) throw Error("缺少角色动作 " + action);
      if (layers.length)
        avatar.actions[action] = ["right", "up", "left", "down"].map((dir) => {
          const z = (p: AvatarPart) =>
            order[action]?.[p.part + "_z_" + dir] ?? -1;
          return [...layers].sort((a, b) => z(a) - z(b));
        });
    }),
  );
  return avatar;
}
