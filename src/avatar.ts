export type AvatarPart = {
  key: string;
  part: string;
  dx: number;
  dy: number;
  masks: number;
  resourceId?: number;
  directions: number;
  count: number;
};
export type Avatar = {
  actions: Record<string, AvatarPart[][]>;
  glow: Partial<Record<"body" | "cap" | "wing" | "bomb", string>>;
};

// 00426010 每帧 200 ms，00425020 行走加倍，004262f0 各部件独立计时。
export function avatarFrame(layer: AvatarPart, dir: number, age: number) {
  return (
    (layer.directions === 4 ? dir * layer.count : 0) +
    (Math.floor(age / 200) % layer.count)
  );
}

// 004264e0 / 00583b20 / 00583bc0，正面和背面的正层轨道反向穿插。
export function behindPart(dir: number, layer: number) {
  if (dir === 1) return layer <= 0;
  return dir === 3 && layer > 0;
}
