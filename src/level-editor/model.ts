import type { Scene } from "../battle.ts";
import { Board, readMap, type Level, type ElementInfo } from "../map.ts";
import type { Spawn } from "../skills.ts";

export type Field = Scene["fields"][number];
export type Bounds = Spawn["bounds"];
export type Skill = Spawn["skills"][number] & {
  hpUpper: number;
  totalUpper: number;
  enmityUpper: number;
};
export type NPC = Omit<Spawn, "skills"> & {
  IsBoss: number;
  BattleStrategy: number;
  skills: Skill[];
};
export type Battlefield = Omit<Scene, "actors"> & { actors: NPC[] };
export interface EditorLevel extends Level {
  extraLists?: number[][];
  // v4 只有一张坐标表。仅在非中层也有标记时补充各层锚点，避免重叠时丢失属性。
  layerBreakables?: number[][];
}
export type Draft = {
  level: EditorLevel;
  scene: Battlefield;
  confirmed: boolean[];
};
export type Types = Map<number, ElementInfo>;
export type Piece = {
  index: number;
  layer: number;
  info: ElementInfo;
  breakable: boolean;
  cells: number[];
};

export function limits(f: Field): Bounds {
  return {
    BeginCol: f.ox,
    BeginRow: f.oy,
    EndCol: f.ox + f.w - 1,
    EndRow: f.oy + f.h - 1,
  };
}
export function contains(b: Bounds, a: NPC) {
  return (
    a.BornCol >= b.BeginCol &&
    a.BornCol <= b.EndCol &&
    a.BornRow >= b.BeginRow &&
    a.BornRow <= b.EndRow
  );
}
export function within(b: Bounds, f: Field) {
  return (
    b.BeginCol >= f.ox &&
    b.BeginRow >= f.oy &&
    b.EndCol < f.ox + f.w &&
    b.EndRow < f.oy + f.h
  );
}
// Game.advance 的生成检查包含 ox+w、oy+h。即使只动相邻区域也不能抢走后续 NPC。
export function owner(fields: Field[], a: NPC) {
  return fields.findIndex(
    (f) =>
      a.BornCol >= f.ox &&
      a.BornRow >= f.oy &&
      a.BornCol <= f.ox + f.w &&
      a.BornRow <= f.oy + f.h,
  );
}
function fitBounds(a: NPC, old: Field, next: Field) {
  const b = a.bounds,
    full = limits(old),
    target = limits(next);
  if ((Object.keys(full) as (keyof Bounds)[]).every((k) => b[k] === full[k]))
    a.bounds = target;
  else
    a.bounds = {
      BeginCol: Math.max(b.BeginCol, target.BeginCol),
      BeginRow: Math.max(b.BeginRow, target.BeginRow),
      EndCol: Math.min(b.EndCol, target.EndCol),
      EndRow: Math.min(b.EndRow, target.EndRow),
    };
}
function checkField(level: Level, f: Field) {
  if (
    ![f.ox, f.oy, f.w, f.h].every(Number.isSafeInteger) ||
    f.ox < 0 ||
    f.oy < 0 ||
    f.w < 1 ||
    f.h < 1 ||
    f.ox + f.w > level.width ||
    f.oy + f.h > level.height
  )
    throw Error("战区范围必须完全位于地图内");
}
export function changeField(d: Draft, i: number, next: Field) {
  checkField(d.level, next);
  const { fields, actors } = d.scene,
    copy = fields.slice();
  copy[i] = next;
  const members = actors.filter((a) => owner(fields, a) === i);
  for (const a of members)
    if (!contains(limits(next), a))
      throw Error("战区必须覆盖 " + a.NickName + "（#" + a.serial + "）");
  for (const a of actors)
    if (owner(fields, a) !== owner(copy, a))
      throw Error("与其他战区重叠会改变 " + a.NickName + " 的生成顺序");
  for (const a of members) fitBounds(a, fields[i], next);
  fields[i] = next;
}
export function changePosition(
  scene: Battlefield,
  a: NPC,
  patch: Partial<Pick<NPC, "BornCol" | "BornRow" | "bounds">>,
) {
  const i = owner(scene.fields, a),
    next = { ...a, ...patch };
  if (!contains(next.bounds, next) || !within(next.bounds, scene.fields[i]))
    throw Error("Bounds 需覆盖 NPC 出生点，且不能超出战区");
  if (owner(scene.fields, next) !== i)
    throw Error("此位置会让 NPC 提前在其他战区生成");
  Object.assign(a, patch);
}
export function emptyScene(): Battlefield {
  return {
    code: 0,
    info: { LevelCol: 0, LevelRow: 0, NextMapIndex: 0 },
    fields: [],
    actors: [],
  };
}
export function newSkill(id: number): Skill {
  return {
    id,
    target: 1,
    time: 0,
    lower: 0,
    upper: 900000,
    hp: 0,
    hpLower: 0,
    hpUpper: 0,
    total: 0,
    totalLower: 0,
    totalUpper: 0,
    enmity: 0,
    enmityLower: 0,
    enmityUpper: 0,
  };
}
function numbers(obj: object, keys: string[]) {
  for (const key of keys)
    if (!Number.isSafeInteger(Reflect.get(obj, key)))
      throw Error("属性需为整数 " + key);
}
function checkScene(
  level: Level,
  scene: Battlefield,
  images: number[],
  normalize: boolean,
) {
  if (
    !Array.isArray(scene.fields) ||
    !Array.isArray(scene.actors) ||
    !scene.info
  )
    throw Error("战场配置不完整");
  const { fields, actors, info } = scene;
  numbers(info, ["LevelCol", "LevelRow"]);
  if (
    info.LevelCol < 0 ||
    info.LevelRow < 0 ||
    info.LevelCol >= level.width ||
    info.LevelRow >= level.height
  )
    throw Error("出口超出地图");
  fields.forEach((f) => checkField(level, f));
  const serials = new Set<number>();
  let adjusted = 0;
  for (const a of actors) {
    numbers(a, [
      "serial",
      "NPCID",
      "ImageID",
      "BornRow",
      "BornCol",
      "HP",
      "Harm",
      "Speed",
      "View",
      "MoveStrategy",
      "Defense",
      "IsBoss",
      "BattleStrategy",
    ]);
    if (
      serials.has(a.serial) ||
      typeof a.NickName !== "string" ||
      !Array.isArray(a.skills) ||
      !images.includes(a.ImageID)
    )
      throw Error("NPC 序号、图像或属性无效 #" + a.serial);
    serials.add(a.serial);
    const f = fields[owner(fields, a)];
    if (!f || !contains(limits(f), a))
      throw Error("NPC 不在战区内 #" + a.serial);
    if (!a.bounds && normalize) a.bounds = limits(f);
    numbers(a.bounds, Object.keys(limits(f)));
    if (!contains(a.bounds, a)) throw Error("Bounds 未覆盖 NPC #" + a.serial);
    if (!within(a.bounds, f)) {
      if (!normalize) throw Error("Bounds 超出战区 #" + a.serial);
      fitBounds(a, f, f);
      adjusted++;
    }
    for (const skill of a.skills) numbers(skill, Object.keys(newSkill(0)));
  }
  return adjusted;
}
export function checkSize(width: number, height: number) {
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 256) ||
    width * height < 4
  )
    throw Error("宽高为 1～256 的整数，至少需要 4 格");
}
export function checkMap(level: EditorLevel, types: Types) {
  const { width, height, layerBreakables } = level;
  checkSize(width, height);
  const board = new Board(readMap(JSON.stringify(level)), types);
  if (level.spawns.length !== 4 || new Set(level.spawns).size !== 4)
    throw Error("请指定 4 个不同的出生点");
  for (const table of [layerBreakables, level.extraLists]) {
    if (
      table &&
      (table.length !== 3 ||
        !table.every(
          (row) =>
            Array.isArray(row) &&
            row.every(
              (i) => Number.isInteger(i) && i >= 0 && i < width * height,
            ),
        ))
    )
      throw Error("地图坐标表无效");
  }
  for (const p of board.pieces)
    if (
      board.x(p.index) + p.info.w > width ||
      board.y(p.index) + p.info.h > height
    )
      throw Error("物件超出地图 #" + p.info.id);
}
export function openDraft(
  level: EditorLevel,
  scene: Battlefield,
  types: Types,
  images: number[],
  saved = false,
) {
  checkMap(level, types);
  const adjusted = checkScene(level, scene, images, true);
  level.seats = 4;
  const draft: Draft = { level, scene, confirmed: Array(4).fill(saved) };
  return { draft, adjusted };
}
export function validate(d: Draft, types: Types, images: number[]) {
  if (
    d.level.seats !== 4 ||
    d.confirmed.length !== 4 ||
    !d.confirmed.every(Boolean)
  )
    throw Error("请先指定全部 4 个出生点");
  checkMap(d.level, types);
  checkScene(d.level, d.scene, images, false);
}
export function setSpawn(d: Draft, slot: number, index: number) {
  const points = d.level.spawns;
  if (index < 0 || index >= d.level.width * d.level.height)
    throw Error("请在地图内选择出生点");
  const previous = points.indexOf(index);
  if (previous !== -1 && previous !== slot) {
    if (d.confirmed[previous])
      throw Error("该位置已由玩家 " + (previous + 1) + " 确认");
    points[previous] = points[slot];
  }
  points[slot] = index;
  d.confirmed[slot] = true;
}
function offsets(width: number, index: number, info: ElementInfo) {
  const cells: number[] = [];
  for (let y = 0; y < info.h; y++)
    for (let x = 0; x < info.w; x++) cells.push(index + y * width + x);
  return cells;
}
export class Grid {
  level: EditorLevel;
  pieces = new Set<Piece>();
  cells: (Piece | undefined)[][] = [[], [], []];
  private underneath = new Map<number, Piece>();
  constructor(level: EditorLevel, types: Types) {
    this.level = level;
    const { layers, width } = level;
    const flags = level.layerBreakables ?? [[], level.breakables, []];
    layers.forEach((row, layer) => {
      const marked = new Set(flags[layer]),
        owners = this.cells[layer];
      row.forEach((id, index) => {
        if (id <= 0) return;
        const info = types.get(id)!;
        const p: Piece = {
          info,
          index,
          layer,
          breakable: marked.has(index),
          cells: [],
        };
        // 第 11 关有独立锚点压住大物件。删除锚点后，游戏会重新使用下方的延伸格。
        for (const i of offsets(width, index, info)) {
          if (i !== index && row[i] > 0) this.underneath.set(i * 3 + layer, p);
          else p.cells.push(i);
        }
        this.pieces.add(p);
        for (const cell of p.cells) owners[cell] = p;
      });
      // 老图可用 0 表示延伸格，也有超出属性表一行的负值，按 Board 使用上方锚点。
      row.forEach((id, i) => {
        if (id >= 0 || owners[i]) return;
        const above = owners[i - width];
        if (above?.info.id !== -id) throw Error("缺少多格物件锚点 #" + -id);
        owners[i] = above;
        above.cells.push(i);
      });
    });
  }
  canPlace(index: number, layer: number, info: ElementInfo) {
    const { width, height, layers } = this.level;
    return (
      index >= 0 &&
      (index % width) + info.w <= width &&
      Math.floor(index / width) + info.h <= height &&
      offsets(width, index, info).every(
        (i) => !this.cells[layer][i] && !layers[layer][i],
      )
    );
  }
  place(index: number, layer: number, info: ElementInfo, breakable: boolean) {
    if (!this.canPlace(index, layer, info)) return;
    const piece = {
      index,
      layer,
      info,
      breakable,
      cells: offsets(this.level.width, index, info),
    };
    for (const i of piece.cells) {
      this.cells[layer][i] = piece;
      this.level.layers[layer][i] = i === index ? info.id : -info.id;
    }
    this.pieces.add(piece);
    if (breakable) this.flags();
    return piece;
  }
  remove(p: Piece) {
    if (!this.pieces.delete(p)) return;
    for (const i of p.cells) {
      const base = this.underneath.get(i * 3 + p.layer);
      const below = base && this.pieces.has(base) ? base : undefined;
      this.cells[p.layer][i] = below;
      if (below) below.cells.push(i);
      this.level.layers[p.layer][i] = 0;
    }
    if (p.breakable) this.flags();
  }
  flags() {
    const rows: number[][] = [[], [], []];
    for (const p of this.pieces) if (p.breakable) rows[p.layer].push(p.index);
    this.level.breakables = [...new Set(rows.flat())].sort((a, b) => a - b);
    if (rows[0].length || rows[2].length) this.level.layerBreakables = rows;
    else delete this.level.layerBreakables;
  }
}
// 在草稿副本上裁剪。跨边界的物件整件移除，避免留下负值孤格。
export function resize(d: Draft, types: Types, width: number, height: number) {
  checkSize(width, height);
  const { level, scene } = d,
    { width: old } = level;
  const at = (i: number) =>
    i < 0 || i % old >= width || Math.floor(i / old) >= height
      ? -1
      : Math.floor(i / old) * width + (i % old);
  const grid = new Grid(level, types);
  const owners = scene.actors.map((a) => owner(scene.fields, a));
  const outside = scene.actors.find(
    (a) => a.BornCol >= width || a.BornRow >= height,
  );
  if (outside)
    throw Error(
      "请先移动超出新地图的 NPC " + outside.NickName + " #" + outside.serial,
    );
  let removed = 0;
  for (const p of grid.pieces)
    if (
      (p.index % old) + p.info.w > width ||
      Math.floor(p.index / old) + p.info.h > height ||
      p.cells.some((i) => at(i) < 0)
    ) {
      grid.remove(p);
      removed++;
    }
  const remap = (list: number[]) => list.map(at).filter((i) => i >= 0);
  level.layers = level.layers.map((row) => {
    const next = Array<number>(width * height).fill(0);
    row.forEach((v, i) => {
      if (v && at(i) >= 0) next[at(i)] = v;
    });
    return next;
  });
  level.spawns = level.spawns.map(at);
  level.spawns.forEach((i, n) => {
    if (i < 0) d.confirmed[n] = false;
  });
  level.breakables = remap(level.breakables);
  if (level.layerBreakables)
    level.layerBreakables = level.layerBreakables.map(remap);
  if (level.extraLists) level.extraLists = level.extraLists.map(remap);
  for (const [index, f] of scene.fields.entries()) {
    const next = {
      ...f,
      w: Math.min(f.w, width - f.ox),
      h: Math.min(f.h, height - f.oy),
    };
    scene.actors.forEach((a, i) => {
      if (owners[i] === index) fitBounds(a, f, next);
    });
    Object.assign(f, next);
  }
  scene.fields = scene.fields.filter((f) => f.w > 0 && f.h > 0);
  scene.info.LevelCol = Math.min(width - 1, scene.info.LevelCol);
  scene.info.LevelRow = Math.min(height - 1, scene.info.LevelRow);
  Object.assign(level, { width, height });
  return removed;
}
