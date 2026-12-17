export const TILE = 40;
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

function reader(bytes: Uint8Array) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  return {
    int() {
      const n = data.getInt32(offset, true);
      offset += 4;
      return n;
    },
    short() {
      const n = data.getInt16(offset, true);
      offset += 2;
      return n;
    },
    remaining() {
      return data.byteLength - offset;
    },
  };
}

// object/mapElem/mapElem.prop v2，字段对照同目录 mapElem.py。
export function readProperties(bytes: Uint8Array) {
  const r = reader(bytes);
  if (r.int() !== 2) throw Error("地图属性版本不支持");
  const types = new Map<number, ElementInfo>();
  for (let count = r.int(); count > 0; count--) {
    const id = r.int(),
      w = r.short(),
      h = r.short(),
      dx = r.short(),
      dy = r.short(),
      life = r.int();
    r.int(); // Level
    r.int(); // 特殊行为标记
    if (w < 1 || h < 1 || w * h > r.remaining() / 4)
      throw Error("地图属性尺寸错误 " + id);
    const attrs = Array.from({ length: w * h }, r.int);
    types.set(id, { id, w, h, dx, dy, life, attrs });
  }
  if (r.remaining()) throw Error("属性表未完整解析");
  return types;
}

export function readMap(bytes: Uint8Array) {
  const r = reader(bytes);
  if (r.int() !== 4 || r.int() !== 12) throw Error("仅支持 v4 探险地图");
  const seats = r.int(),
    width = r.int(),
    height = r.int(),
    size = width * height;
  if (width < 1 || height < 1 || size > r.remaining() / 12)
    throw Error("无效地图尺寸");
  const layers = Array.from({ length: 3 }, () =>
    Array.from({ length: size }, r.int),
  );
  const lists: number[][] = [];
  while (r.remaining()) {
    const count = r.int();
    if (count < 0 || count > r.remaining() / 4) throw Error("地图坐标表损坏");
    lists.push(
      Array.from({ length: count }, () => {
        const row = r.short(),
          col = r.short();
        if (row < 0 || row >= height || col < 0 || col >= width)
          throw Error("地图坐标越界");
        return row * width + col;
      }),
    );
  }
  if (!lists[2]?.length) throw Error("地图没有出生点");
  return {
    width,
    height,
    seats,
    size,
    layers,
    breakables: lists[1],
    spawns: lists[2],
  };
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
    // pve20 等地图只存正锚点，延伸格为 0。带负标记的地图继续严格校验。
    const anchorOnly = !map.layers[1].some((id) => id < 0);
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
            if (
              this.x(index) + x >= map.width ||
              at >= map.size ||
              this.cells[at] ||
              (Math.abs(ids[at]) !== id && !(anchorOnly && ids[at] === 0))
            )
              throw Error("物体占格不一致 " + id + " @ " + at);
            this.cells[at] = { piece, attr: info.attrs[y * info.w + x] };
          }
      });
    }
    map.layers[1].forEach((id, i) => {
      if (id && !this.cells[i]) throw Error("缺少多格物体锚点 " + id);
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
  pass(i: number, d: number, fire = false) {
    if (i < 0 || i >= this.map.size) return false;
    const cover = this.covers[i];
    if (cover && !allows(cover.attr, d, fire)) return false;
    const attr = this.cell(i)?.attr;
    return attr === undefined || allows(attr, d, fire);
  }
}
