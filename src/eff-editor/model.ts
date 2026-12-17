import {
  parseLiteral,
  interpolate,
  type Effect,
  type Track,
  type Keyframe,
} from "../effect.ts";

function tuple(value: unknown, n: number): value is unknown[] {
  return Array.isArray(value) && value.length === n;
}
function numbers(value: unknown, n: number): value is number[] {
  return tuple(value, n) && value.every(Number.isFinite);
}
function validKey(value: unknown) {
  if (
    !tuple(value, 2) ||
    !Number.isSafeInteger(value[0]) ||
    Number(value[0]) < 0 ||
    !tuple(value[1], 5)
  )
    return false;
  const [pos, scale, angle, rgb, alpha] = value[1];
  return (
    numbers(pos, 3) &&
    numbers(scale, 2) &&
    Number.isFinite(angle) &&
    numbers(rgb, 3) &&
    rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255) &&
    Number.isFinite(alpha) &&
    Number(alpha) >= 0
  );
}

export function parseEffect(text: string): Effect {
  let data: unknown;
  try {
    data = parseLiteral(text.trim());
  } catch {
    throw Error("无法解析 .eff，请检查括号、逗号和数值");
  }
  if (
    !tuple(data, 3) ||
    data[0] !== 9 ||
    !Array.isArray(data[1]) ||
    !data[1].length ||
    !numbers(data[2], 2)
  )
    throw Error("需要含有图层和两个全局参数的 v9 特效");
  for (const track of data[1]) {
    if (
      !tuple(track, 2) ||
      !tuple(track[0], 6) ||
      !Array.isArray(track[1]) ||
      !track[1].length
    )
      throw Error("图层或时间节点缺失");
    const [[id, sprite, blend, extra, mode, offset], keys] = track;
    if (
      !Number.isSafeInteger(id) ||
      !tuple(sprite, 4) ||
      typeof sprite[0] !== "string" ||
      !(
        (sprite[0] === "0" && id === 0) ||
        (/^magic\d+$/.test(sprite[0]) && Number(sprite[0].slice(5)) === id)
      ) ||
      !Number.isSafeInteger(sprite[1]) ||
      Number(sprite[1]) < 0 ||
      !Number.isSafeInteger(sprite[2]) ||
      Number(sprite[2]) <= 0 ||
      !Number.isFinite(sprite[3]) ||
      !numbers(blend, 1) ||
      !numbers(extra, 1) ||
      !Number.isFinite(mode) ||
      !numbers(offset, 2)
    )
      throw Error("素材编号、帧间隔或图层参数无效");
    if (!keys.every(validKey)) throw Error("节点时间或变换参数无效");
    keys.sort((a, b) => a[0] - b[0]);
    if (keys.some(([t], i) => i > 0 && t === keys[i - 1][0]))
      throw Error("同一图层的节点时间不能重复");
  }
  return data as Effect;
}

export type Rect = [number, number, number, number, number, number];
export interface Library {
  effects: string[];
  frames: Record<number, Rect[]>;
}

export function encode([version, tracks, flags]: Effect) {
  const lines = tracks.map(
    ([
      [id, [name, first, interval, layer], [blend], [extra], mode, offset],
      keys,
    ]) => {
      const header = `(${id}, ('${name}', ${first}, ${interval}, ${layer}), (${blend},), (${extra},), ${mode}, (${offset.join(", ")}))`;
      const body = keys.map(
        ([ms, [pos, scale, angle, rgb, alpha]]) =>
          `      [${ms}, ((${pos.join(", ")}), (${scale.join(", ")}), ${angle}, (${rgb.join(", ")}), ${alpha})],`,
      );
      return `  [ ${header},\n    [\n${body.join("\n")}\n    ]\n  ],`;
    },
  );
  return `(${version},\n[\n${lines.join("\n\n")}\n],\n[${flags.join(",")},]\n)\n`;
}
export function createTrack(id: number, count: number): Track {
  const value: Keyframe[1] = [[0, 0, 0], [1, 1], 0, [255, 255, 255], 1];
  return [
    [id, [`magic${id}`, 0, 100, 0], [0], [0], 1, [0, 0]],
    [
      [0, value],
      [count > 1 ? count * 100 : 1000, structuredClone(value)],
    ],
  ];
}
export function insertKey(keys: Keyframe[], time: number) {
  const key: Keyframe = [time, interpolate(keys, time)];
  if (keys.some((k) => k[0] === time)) throw Error("该时间已有节点");
  keys.push(key);
  keys.sort((a, b) => a[0] - b[0]);
  return key;
}
export function duration(tracks: Track[]) {
  return tracks.reduce(
    (end, [, keys]) => Math.max(end, keys[keys.length - 1][0]),
    0,
  );
}
