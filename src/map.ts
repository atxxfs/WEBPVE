export const TILE = 40;
export const elementGroups =
  "- desert snow town mine water field bomb bun pig treasure match sculpture machine box practice exploration common pve tank".split(
    " ",
  );
export function elementPath(id: number) {
  return (
    "mapElem/" + elementGroups[Math.floor(id / 1000)] + "/elem" + (id % 1000)
  );
}
export const directions = [
  [1, 0],
  [0, -1],
  [-1, 0],
  [0, 1],
] as const; // 右、上、左、下
// 005f532d 按 007a3848 的类注册表创建 CMEEntrance，其他遮挡物不接收这个动画。
export const entranceIds = new Set([
  3005, 15010, 12008, 12009, 12011, 12012, 14106, 11014, 10014, 16114, 16112,
  16104, 9013, 8010, 6003, 5010, 1008, 1010,
]);
export interface ElementInfo {
  id: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  life: number;
  attrs: number[];
}
export interface Piece {
  index: number;
  info: ElementInfo;
  life: number;
  layer: number;
  dying?: boolean;
  enteredAt?: number;
}
export interface Cell {
  piece: Piece;
  attr: number;
}

export function readProperties(text: string) {
  const types = new Map<number, ElementInfo>();
  for (const item of JSON.parse(text) as ElementInfo[]) {
    const { id, w, h, attrs } = item;
    if (
      !Number.isInteger(id) ||
      types.has(id) ||
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      h < 1 ||
      attrs.length !== w * h ||
      !attrs.every(Number.isInteger)
    )
      throw Error("地图属性错误 " + id);
    types.set(id, item);
  }
  return types;
}

export interface Level {
  music: string;
  battle: string | null;
  width: number;
  height: number;
  seats: number;
  layers: number[][];
  breakables: number[];
  spawns: number[];
}

export function readMap(text: string) {
  const data: Level = JSON.parse(text);
  const { width, height, layers, breakables, spawns } = data;
  const size = width * height;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    layers.length !== 3 ||
    layers.some(
      (layer) => layer.length !== size || !layer.every(Number.isInteger),
    )
  )
    throw Error("地图尺寸或图层错误");
  if (
    !spawns.length ||
    [...breakables, ...spawns].some(
      (i) => !Number.isInteger(i) || i < 0 || i >= size,
    )
  )
    throw Error("地图坐标错误");
  return { ...data, size };
}

// FUN_005ef1aa / 005ef20f。方向 4 是任意方向，火焰分支也按原代码取低四位。
export function allows(attr: number, d: number, fire = false) {
  if (d === 4 || (!fire && d === 0x84)) return (attr & 15) !== 0;
  if (!fire && d >= 0x80 && d <= 0x83) d = (d + 2) % 4;
  if (d < 0 || d > 3) return false;
  return !!(attr & ((fire ? 0x800 : 8) >> d));
}

export class Board {
  map: ReturnType<typeof readMap>;
  pieces: Piece[] = [];
  cells: (Cell | undefined)[] = [];
  covers: (Cell | undefined)[] = [];
  constructor(
    map: ReturnType<typeof readMap>,
    types: Map<number, ElementInfo>,
  ) {
    this.map = map;
    for (const layer of [2, 1, 0]) {
      const ids = map.layers[layer];
      ids.forEach((id, index) => {
        if (id <= 0) return; // 负值表示左上锚点延伸出的格子
        const info = types.get(id);
        if (!info) throw Error("缺少物体属性 " + id);
        const piece = { index, info, layer, life: info.life };
        this.pieces.push(piece);
        if (layer === 0) {
          info.attrs.forEach((attr, k) => {
            const cell =
              index + Math.floor(k / info.w) * map.width + (k % info.w);
            if (attr & 0x10) this.covers[cell] = { piece, attr };
          });
          return;
        }
        if (layer !== 1) return;
        for (let y = 0; y < info.h; y++)
          for (let x = 0; x < info.w; x++) {
            const at = index + y * map.width + x;
            // 同一张地图可能混用零值和负值延伸格，独立物体优先。
            if (at !== index && ids[at] > 0) continue;
            if (
              this.x(index) + x >= map.width ||
              at >= map.size ||
              this.cells[at] ||
              (ids[at] !== 0 && Math.abs(ids[at]) !== id)
            )
              throw Error("物体占格不一致 " + id + " @ " + at);
            this.cells[at] = { piece, attr: info.attrs[y * info.w + x] };
          }
      });
    }
    map.layers[1].forEach((id, i) => {
      if (!id || this.cells[i]) return;
      // 部分旧图在属性表定义的底行下还有同编号的延伸格。
      const above = this.cells[i - map.width];
      if (above && above.piece.info.id === -id) this.cells[i] = above;
      else throw Error("缺少多格物体锚点 " + id);
    });
  }
  at(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.map.width || y >= this.map.height
      ? -1
      : y * this.map.width + x;
  }
  x(i: number) {
    return i % this.map.width;
  }
  y(i: number) {
    return Math.floor(i / this.map.width);
  }
  next(i: number, d: number) {
    return this.at(this.x(i) + directions[d][0], this.y(i) + directions[d][1]);
  }
  distance(i: number, j: number) {
    return Math.abs(this.x(i) - this.x(j)) + Math.abs(this.y(i) - this.y(j));
  }
  cell(i: number) {
    const c = this.cells[i];
    return c?.piece.life === 0 && !c.piece.dying ? undefined : c;
  }
  // 005ef20f 的火焰方向位表示入格方向，离开时检查相对一侧。
  fireExit(i: number, d: number) {
    return this.pass(i, (d + 2) % 4, true);
  }
  removeCover(piece: Piece) {
    if (piece.layer !== 0) return;
    for (let i = 0; i < this.covers.length; i++)
      if (this.covers[i]?.piece === piece) this.covers[i] = undefined;
  }
  pass(i: number, d: number, fire = false) {
    if (i < 0 || i >= this.map.size) return false;
    const cover = this.covers[i];
    if (cover && !allows(cover.attr, d, fire)) return false;
    const attr = this.cell(i)?.attr;
    return attr === undefined || allows(attr, d, fire);
  }
}
