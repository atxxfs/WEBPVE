// v9 特效配置使用 JSON 数组保存轨道和关键帧。
export type Keyframe = [
  number,
  [
    [number, number, number],
    [number, number],
    number,
    [number, number, number],
    number,
  ],
];
export type Track = [
  [
    number,
    [string, number, number, number],
    [number],
    [number],
    number,
    [number, number],
  ],
  Keyframe[],
];
export type Effect = [9, Track[], [number, number]];

export function interpolate(keys: Keyframe[], ms: number): Keyframe[1] {
  const pos = keys.findIndex(([t]) => t >= ms);
  const i = pos === -1 ? keys.length - 1 : pos;
  const [t0, [[x, y, z], [sx, sy], rot, rgb, alpha]] = keys[Math.max(0, i - 1)];
  const [t1, [[x1, y1, z1], [sx1, sy1], r1, c1, a1]] = keys[i];
  const f = t0 === t1 ? 0 : Math.min(1, (ms - t0) / (t1 - t0));
  const mix = (a: number, b: number) => (f === 1 ? b : a + (b - a) * f);
  const channel = (n: number) => Math.round(mix(rgb[n], c1[n]));
  return [
    [mix(x, x1), mix(y, y1), mix(z, z1)],
    [mix(sx, sx1), mix(sy, sy1)],
    mix(rot, r1),
    [channel(0), channel(1), channel(2)],
    mix(alpha, a1),
  ];
}

export function sampleTrack(keys: Keyframe[], ms: number) {
  const [[x, y, z], [sx, sy], angle, [r, g, b], alpha] = interpolate(keys, ms);
  return {
    x,
    y,
    z,
    sx,
    sy,
    rotation: (angle * Math.PI) / 180,
    tint: (r << 16) | (g << 8) | b,
    alpha,
  };
}

// 005f91a8 在扩展名前插入方向名。
export function projectileNames(name: string) {
  return ["RIGHT", "UP", "LEFT", "DOWN"].map((dir) =>
    name.replace(/\.json$/i, "_" + dir + ".json"),
  );
}

export function readEffect(data: Effect) {
  const [version, raw, flags] = data;
  if (version !== 9 || !raw.length) throw Error("特效格式不支持");
  const tracks = raw.map(
    ([[, [sprite, first, interval, layer], [blend]], keys]) => {
      if (!/^(magic\d+|0)$/.test(sprite) || !keys.length || !(interval > 0))
        throw Error("未知特效轨道 " + sprite);
      const name =
        sprite === "0" ? "tile" : "magic" + sprite.slice(5).padStart(4, "0");
      const start = keys[0][0],
        end = keys[keys.length - 1][0];
      const sample = (ms: number) => sampleTrack(keys, ms);
      return { name, first, interval, layer, blend, start, end, sample };
    },
  );
  return {
    ...tracks[0],
    tracks,
    loop: !!flags[0],
    duration: Math.max(...tracks.map((t) => t.end)),
  };
}
