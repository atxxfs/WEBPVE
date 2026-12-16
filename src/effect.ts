// v9 单轨与多轨 .eff 只接受数值、数组和素材名，禁止执行 Python 表达式。
type RawKey = [
  number,
  [
    [number, number, number],
    [number, number],
    number,
    [number, number, number],
    number,
  ],
];
type RawTrack = [
  [number, [string, number, number, number], number[]],
  RawKey[],
];
export function readEffect(text: string) {
  const literal = text
    .replace(/\(/g, "[")
    .replace(/\)/g, "]")
    .replace(/'/g, '"')
    .replace(/,\s*]/g, "]");
  const [version, raw, flags] = JSON.parse(literal) as [
    number,
    RawTrack[],
    number[],
  ];
  if (version !== 9 || !raw.length) throw Error("特效格式不支持");
  const tracks = raw.map(
    ([[, [sprite, first, interval, layer], [blend]], keys]) => {
      if (!/^(magic\d+|0)$/.test(sprite) || !keys.length || !(interval > 0))
        throw Error("未知特效轨道 " + sprite);
      const name =
        sprite === "0" ? "tile" : "magic" + sprite.slice(5).padStart(4, "0");
      const start = keys[0][0],
        end = keys[keys.length - 1][0];
      function sample(ms: number) {
        const pos = keys.findIndex(([t]) => t >= ms);
        const i = pos === -1 ? keys.length - 1 : pos;
        const [t0, [[x, y], [sx, sy], rot, rgb, alpha]] =
          keys[Math.max(0, i - 1)];
        const [t1, [[x1, y1], [sx1, sy1], r1, c1, a1]] = keys[i];
        const f = t0 === t1 ? 0 : Math.min(1, (ms - t0) / (t1 - t0));
        const mix = (a: number, b: number) => a + (b - a) * f;
        return {
          x: mix(x, x1),
          y: mix(y, y1),
          sx: mix(sx, sx1),
          sy: mix(sy, sy1),
          rotation: (mix(rot, r1) * Math.PI) / 180,
          tint: rgb.reduce((v, c, k) => v * 256 + Math.round(mix(c, c1[k])), 0),
          alpha: mix(alpha, a1),
        };
      }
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
