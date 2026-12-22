import { GlowFilter } from "pixi-filters/glow";
import { Application, Container, Sprite } from "pixi.js";

import { avatarFrame } from "../avatar.ts";
import { TILE, type ElementInfo } from "../map.ts";
import { anchor, depth } from "../placement.ts";
import { Resources, type Frames } from "../resources.ts";
import {
  limits,
  owner,
  type Bounds,
  type Draft,
  type Field,
  type Grid,
  type NPC,
  type Piece,
} from "./model.ts";

export type Mode = "meta" | "items" | "battle";
export type Tools = {
  mode: Mode;
  slot: number;
  layer: number;
  brush?: ElementInfo;
  breakable: boolean;
  filterLayer: number;
  filterBreak: number;
  field: number;
  actor?: NPC;
};
export const colors = [
  "#52ebca",
  "#ffc763",
  "#a99aff",
  "#ff85af",
  "#78c5ff",
  "#ee946c",
];
type Hooks = {
  start: () => void;
  paint: (i: number, erase: boolean) => void;
  notice: (msg: string) => void;
  readout: (i: number, percent: number, invalid: boolean) => void;
};
type SpriteFrame = Frames[string][number];

function setFrame(s: Sprite, f: SpriteFrame, x: number, y: number) {
  s.texture = f.tex;
  s.position.set(x + f.dx, y + f.dy);
}

export class Stage {
  app = new Application();
  world = new Container();
  tiles = new Container();
  actors = new Container();
  dying = new Container();
  ghost = new Sprite();
  glow = new GlowFilter({
    color: 0xfff481,
    distance: 12,
    outerStrength: 3,
    quality: 0.4,
  });
  overlay = document.createElement("canvas");
  ctx = this.overlay.getContext("2d")!;
  host: HTMLElement;
  tools: Tools;
  hooks: Hooks;
  interval: number;
  draft!: Draft;
  grid!: Grid;
  cache = new Map<string, Promise<Resources>>();
  sprites = new Map<Piece, Sprite>();
  animated = new Map<Sprite, { frames: SpriteFrame[]; x: number; y: number }>();
  deaths: {
    s: Sprite;
    frames: SpriteFrame[];
    x: number;
    y: number;
    start: number;
  }[] = [];
  npcs = new Map<NPC, { root: Container; assets: Resources }>();
  keys = new Set<string>();
  pointer?: { x: number; y: number };
  stroke?: { id: number; erase: boolean; last: number; visited: Set<number> };
  scale = 1;
  fitMode = true;
  showGrid = false;
  hover = -1;
  painted = -1;
  invalid = false;
  epoch = 0;
  constructor(host: HTMLElement, tools: Tools, hooks: Hooks, interval: number) {
    this.host = host;
    this.tools = tools;
    this.hooks = hooks;
    this.interval = interval;
  }
  async init() {
    await this.app.init({
      width: 1,
      height: 1,
      backgroundAlpha: 0,
      antialias: false,
      autoStart: false,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
    });
    this.host.prepend(this.app.canvas, this.overlay);
    this.app.stage.addChild(this.world);
    this.tiles.sortableChildren = true;
    this.actors.sortableChildren = true;
    this.world.addChild(this.tiles, this.dying, this.actors, this.ghost);
    this.ghost.visible = false;
    this.app.ticker.add((t) => this.tick(t.deltaMS));
    this.app.ticker.maxFPS = 60;
    new ResizeObserver(() => this.layout()).observe(this.host);
    this.layout();
    this.input();
    this.app.start();
  }
  layout() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.app.renderer.resize(w, h);
    const r = this.app.renderer.resolution;
    this.overlay.width = Math.round(w * r);
    this.overlay.height = Math.round(h * r);
    this.ctx.setTransform(r, 0, 0, r, 0, 0);
    if (this.grid && this.fitMode) this.fit();
  }
  get w() {
    return this.app.screen.width;
  }
  get h() {
    return this.app.screen.height;
  }
  fit() {
    const { width, height } = this.grid.level;
    this.fitMode = true;
    this.scale = Math.max(
      0.01,
      Math.min(
        (this.w - 64) / (width * TILE),
        (this.h - 80) / (height * TILE),
        2,
      ),
    );
    this.world.scale.set(this.scale);
    this.world.position.set(
      Math.round((this.w - width * TILE * this.scale) / 2),
      Math.round((this.h - height * TILE * this.scale) / 2 + 9),
    );
  }
  zoom(factor: number, x = this.w / 2, y = this.h / 2) {
    if (!this.grid) return;
    this.fitMode = false;
    const next = Math.max(0.025, Math.min(4, this.scale * factor));
    this.world.x = x - ((x - this.world.x) * next) / this.scale;
    this.world.y = y - ((y - this.world.y) * next) / this.scale;
    this.scale = next;
    this.world.scale.set(next);
    this.constrain();
  }
  focus(col: number, row: number) {
    const x = this.world.x + (col + 0.5) * TILE * this.scale,
      y = this.world.y + (row + 0.5) * TILE * this.scale;
    if (x < 35 || x > this.w - 35 || y < 70 || y > this.h - 35) {
      this.fitMode = false;
      this.world.x += this.w / 2 - x;
      this.world.y += this.h / 2 - y;
    }
  }
  constrain() {
    const { width, height } = this.grid.level;
    this.world.x = Math.max(
      48 - width * TILE * this.scale,
      Math.min(this.w - 48, this.world.x),
    );
    this.world.y = Math.max(
      48 - height * TILE * this.scale,
      Math.min(this.h - 48, this.world.y),
    );
  }
  load(id: number, npc = false) {
    const key = (npc ? "npc" : "tile") + id;
    let ready = this.cache.get(key);
    if (!ready) {
      const assets = new Resources();
      ready = (npc ? assets.actor(id, true) : assets.mapElement(id))
        .then(() => assets.textures())
        .then(() => assets);
      this.cache.set(key, ready);
      ready.catch((e) => {
        this.cache.delete(key);
        this.hooks.notice(String(e));
      });
    }
    return ready;
  }
  async reset(draft: Draft, grid: Grid, fit: boolean) {
    const epoch = ++this.epoch;
    this.stroke = undefined;
    this.draft = draft;
    this.grid = grid;
    for (const container of [this.tiles, this.dying, this.actors])
      for (const c of container.removeChildren()) c.destroy({ children: true });
    this.npcs.clear();
    this.animated.clear();
    this.sprites.clear();
    this.deaths = [];
    this.ghost.visible = false;
    this.ghostFrames = undefined;
    this.painted = -1;
    const ids = new Set([...grid.pieces].map((p) => p.info.id));
    for (const [key, ready] of this.cache) {
      if (key.startsWith("tile") && ids.has(Number(key.slice(4)))) continue;
      this.cache.delete(key);
      void ready.then(
        (a) => a.dispose(),
        () => {},
      );
    }
    if (fit) this.fit();
    await Promise.all([...grid.pieces].map((p) => this.add(p)));
    if (epoch === this.epoch) this.refresh();
  }
  visible(p: Pick<Piece, "layer" | "breakable">) {
    const t = this.tools;
    return (
      t.mode !== "items" ||
      ((t.filterLayer < 0 || p.layer === t.filterLayer) &&
        (t.filterBreak < 0 || +p.breakable === t.filterBreak))
    );
  }
  async add(p: Piece) {
    const { info, index, layer } = p;
    const res = await this.load(info.id);
    if (!this.grid.pieces.has(p) || this.sprites.has(p)) return;
    const width = this.grid.level.width,
      col = index % width,
      row = Math.floor(index / width);
    const frames = res.frames["tile" + info.id],
      s = new Sprite();
    s.zIndex =
      depth(col, row + info.h - 1, width) +
      (layer === 2 ? -100000 : layer === 0 ? 0.08 : 0);
    s.visible = this.visible(p);
    this.tiles.addChild(s);
    this.sprites.set(p, s);
    const x = col * TILE - info.dx,
      y = row * TILE - info.dy;
    setFrame(s, frames[0], x, y);
    if (frames.length > 1) this.animated.set(s, { frames, x, y });
  }
  async remove(p: Piece) {
    const s = this.sprites.get(p);
    if (s) {
      this.animated.delete(s);
      this.sprites.delete(p);
      s.destroy();
    }
    const epoch = this.epoch,
      width = this.grid.level.width;
    const frames = (await this.load(p.info.id)).frames["die" + p.info.id];
    if (!frames?.length || epoch !== this.epoch || this.tools.mode !== "items")
      return;
    this.deaths.push({
      s: this.dying.addChild(new Sprite()),
      frames,
      x: (p.index % width) * TILE - p.info.dx,
      y: Math.floor(p.index / width) * TILE - p.info.dy,
      start: performance.now(),
    });
  }
  ghostFrames?: SpriteFrame[];
  refresh() {
    this.stroke = undefined;
    this.painted = -1;
    this.ghost.visible = false;
    this.ghostFrames = undefined;
    const { mode, brush } = this.tools;
    for (const [p, s] of this.sprites) s.visible = this.visible(p);
    if (mode === "items" && brush) {
      const epoch = this.epoch;
      void this.load(brush.id).then(
        (res) => {
          if (this.epoch === epoch && brush === this.tools.brush)
            this.ghostFrames = res.frames["tile" + brush.id];
        },
        () => {},
      );
    }
    this.actors.visible = mode === "battle";
    this.dying.visible = mode === "items";
    if (mode === "battle") this.showActors();
  }
  showActors() {
    const { actors } = this.draft.scene;
    for (const [a, { root, assets }] of this.npcs)
      if (!actors.includes(a) || !assets.actors[a.ImageID]) {
        root.filters = null;
        root.destroy({ children: true });
        this.npcs.delete(a);
      }
    for (const a of actors) {
      if (this.npcs.has(a)) {
        this.styleActor(a);
        continue;
      }
      const id = a.ImageID,
        epoch = this.epoch;
      void this.load(id, true).then(
        (assets) => {
          if (
            this.epoch !== epoch ||
            !actors.includes(a) ||
            a.ImageID !== id ||
            this.npcs.has(a)
          )
            return;
          const root = this.actors.addChild(new Container());
          for (const part of assets.actors[id].actions.stand[3])
            root.addChild(new Sprite(assets.frames[part.key][0].tex));
          this.npcs.set(a, { root, assets });
          this.styleActor(a);
        },
        () => {},
      );
    }
  }
  styleActor(a: NPC) {
    const { root } = this.npcs.get(a)!,
      t = this.tools;
    root.position.set(a.BornCol * TILE, a.BornRow * TILE);
    root.zIndex = a === t.actor ? 10000 : a.BornRow;
    root.filters = a === t.actor ? [this.glow] : null;
    root.alpha =
      t.field < 0 || owner(this.draft.scene.fields, a) === t.field ? 1 : 0.78;
  }
  hit() {
    if (!this.pointer || !this.grid) return -1;
    const { width, height } = this.grid.level;
    const x = Math.floor((this.pointer.x - this.world.x) / this.scale / TILE),
      y = Math.floor((this.pointer.y - this.world.y) / this.scale / TILE);
    return x >= 0 && x < width && y >= 0 && y < height ? y * width + x : -1;
  }
  brushStroke() {
    const st = this.stroke;
    if (!st) return;
    const end = this.hit(),
      start = st.last < 0 ? end : st.last;
    st.last = end;
    if (end < 0) return;
    const w = this.grid.level.width,
      x = start % w,
      y = Math.floor(start / w);
    const dx = (end % w) - x,
      dy = Math.floor(end / w) - y,
      n = Math.max(1, Math.abs(dx), Math.abs(dy));
    for (let k = 0; k <= n; k++) {
      const i = Math.round(x + (dx * k) / n) + w * Math.round(y + (dy * k) / n);
      if (!st.visited.has(i)) {
        st.visited.add(i);
        this.hooks.paint(i, st.erase);
      }
    }
  }
  input() {
    const host = this.host;
    const update = (e: MouseEvent) => {
      const box = host.getBoundingClientRect();
      this.pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    host.oncontextmenu = (e) => e.preventDefault();
    host.onpointerdown = (e) => {
      if (!this.grid || this.stroke || ![0, 2].includes(e.button)) return;
      e.preventDefault();
      host.focus();
      update(e);
      const i = this.hit();
      if (i < 0) return;
      if (this.tools.mode !== "items") {
        if (!e.button) this.hooks.paint(i, false);
        return;
      }
      this.painted = -1;
      host.setPointerCapture(e.pointerId);
      this.hooks.start();
      this.stroke = {
        id: e.pointerId,
        erase: e.button === 2,
        last: i,
        visited: new Set(),
      };
      this.brushStroke();
    };
    host.onpointermove = (e) => {
      if (this.stroke && this.stroke.id !== e.pointerId) return;
      update(e);
      this.brushStroke();
    };
    host.onpointerleave = () => {
      this.pointer = undefined;
    };
    host.onlostpointercapture =
      host.onpointercancel =
      host.onpointerup =
        () => {
          this.stroke = undefined;
        };
    host.onwheel = (e) => {
      e.preventDefault();
      update(e);
      this.zoom(
        e.deltaY > 0 ? 1 / 1.15 : 1.15,
        this.pointer!.x,
        this.pointer!.y,
      );
    };
    const keys: Record<string, string> = {
      KeyW: "up",
      KeyS: "down",
      KeyA: "left",
      KeyD: "right",
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
    };
    window.addEventListener("keydown", (e) => {
      if (
        !keys[e.code] ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof Element &&
          e.target.closest("input,select,textarea,[contenteditable]"))
      )
        return;
      e.preventDefault();
      this.keys.add(keys[e.code]);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(keys[e.code]));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.stroke = undefined;
    });
  }
  tick(dt: number) {
    if (!this.grid) return;
    const now = performance.now(),
      frame = Math.floor(now / this.interval);
    if (this.keys.size) {
      this.fitMode = false;
      const k = (dir: string) => (this.keys.has(dir) ? dt * 0.52 : 0);
      this.world.x += k("left") - k("right");
      this.world.y += k("up") - k("down");
      this.constrain();
      this.brushStroke();
    }
    for (const [s, { frames, x, y }] of this.animated)
      setFrame(s, frames[frame % frames.length], x, y);
    for (let j = this.deaths.length - 1; j >= 0; j--) {
      const { s, frames, x, y, start } = this.deaths[j],
        f = Math.floor((now - start) / this.interval);
      if (f >= frames.length) {
        s.destroy();
        this.deaths.splice(j, 1);
      } else setFrame(s, frames[f], x, y);
    }
    if (this.actors.visible) {
      this.glow.outerStrength = 3 + 2.5 * Math.sin(now / 230);
      const pos = anchor(TILE / 2, TILE / 2);
      for (const [a, { root, assets }] of this.npcs) {
        assets.actors[a.ImageID].actions.stand[3].forEach((part, i) => {
          const f = assets.frames[part.key][avatarFrame(part, 3, now)];
          setFrame(
            root.children[i] as Sprite,
            f,
            pos.x + part.dx,
            pos.y + part.dy,
          );
        });
      }
    }
    this.hover = this.hit();
    if (this.hover !== this.painted) this.painted = -1;
    this.drawOverlay(frame);
    this.hooks.readout(this.hover, Math.round(this.scale * 100), this.invalid);
  }
  drawOverlay(frame: number) {
    const c = this.ctx,
      t = this.tools,
      { width, height, spawns } = this.grid.level;
    const step = this.scale * TILE,
      left = this.world.x,
      top = this.world.y,
      w = step * width,
      h = step * height;
    c.clearRect(0, 0, this.w, this.h);
    c.save();
    c.translate(left, top);
    c.strokeStyle = "#b1e8ec66";
    c.lineWidth = 1;
    c.strokeRect(-0.5, -0.5, w + 1, h + 1);
    if (this.showGrid) {
      c.beginPath();
      for (let x = 1; x < width; x++) {
        c.moveTo(x * step, 0);
        c.lineTo(x * step, h);
      }
      for (let y = 1; y < height; y++) {
        c.moveTo(0, y * step);
        c.lineTo(w, y * step);
      }
      c.strokeStyle = step > 14 ? "#10283e47" : "#10283e29";
      c.stroke();
    }
    c.textBaseline = "middle";
    c.textAlign = "center";
    c.font = "bold 12px Segoe UI, sans-serif";
    const tag = (
      x: number,
      y: number,
      label: string,
      color: string,
      r = 10,
    ) => {
      c.fillStyle = "#0b1724";
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, r, 0, 2 * Math.PI);
      c.fill();
      c.stroke();
      c.fillStyle = color;
      c.fillText(label, x, y);
    };
    if (t.mode === "battle") {
      const region = (f: Field, color: string, active: boolean) => {
        const x = f.ox * step,
          y = f.oy * step;
        c.fillStyle = color + (active ? "24" : "0c");
        c.fillRect(x, y, f.w * step, f.h * step);
        c.strokeStyle = "#091925ae";
        c.lineWidth = active ? 5 : 3;
        c.strokeRect(x, y, f.w * step, f.h * step);
        c.strokeStyle = color;
        c.lineWidth = active ? 3 : 1.5;
        c.strokeRect(x, y, f.w * step, f.h * step);
      };
      const { fields } = this.draft.scene;
      fields.forEach((f, i) => {
        const color = colors[i % colors.length];
        region(f, color, i === t.field);
        tag(f.ox * step, f.oy * step, String(i + 1), color);
      });
      if (t.actor) {
        const a = t.actor,
          b: Bounds = a.bounds;
        c.setLineDash([6, 4]);
        c.strokeStyle = "#fff492";
        c.lineWidth = 2;
        c.strokeRect(
          b.BeginCol * step + 3,
          b.BeginRow * step + 3,
          (b.EndCol - b.BeginCol + 1) * step - 6,
          (b.EndRow - b.BeginRow + 1) * step - 6,
        );
        c.setLineDash([]);
        const x = (a.BornCol + 0.5) * step,
          y = (a.BornRow + 0.5) * step;
        c.beginPath();
        c.ellipse(
          x,
          y + 0.22 * step,
          step * 0.55,
          step * 0.26,
          0,
          0,
          Math.PI * 2,
        );
        c.stroke();
      }
    }
    if (t.mode === "meta")
      spawns.forEach((i, n) => {
        if (i < 0) return;
        const x = ((i % width) + 0.5) * step,
          y = (Math.floor(i / width) + 0.5) * step;
        if (n === t.slot) {
          c.beginPath();
          c.strokeStyle = "white";
          c.lineWidth = 2;
          c.arc(x, y, Math.min(15, step * 0.56), 0, Math.PI * 2);
          c.stroke();
        }
        tag(
          x,
          y,
          String(n + 1),
          colors[n],
          Math.max(6, Math.min(11, step * 0.39)),
        );
      });
    this.invalid = false;
    this.ghost.visible = false;
    // 光标停在刚编辑的格子时，完整展示 stand 或 die。再次点击时仍检查占位。
    if (
      this.hover >= 0 &&
      this.hover !== this.painted &&
      t.mode !== "battle" &&
      !this.stroke?.erase
    ) {
      const i = this.hover,
        x = i % width,
        y = Math.floor(i / width);
      const info = t.mode === "items" ? t.brush : undefined;
      if (info) {
        this.invalid = !this.grid.canPlace(i, t.layer, info);
        const frames = this.ghostFrames;
        if (frames?.length) {
          this.ghost.visible = true;
          this.ghost.alpha = 0.68;
          setFrame(
            this.ghost,
            frames[frame % frames.length],
            x * TILE - info.dx,
            y * TILE - info.dy,
          );
          this.ghost.tint = this.invalid ? 0xff4c57 : 0xffffff;
        }
      }
      const color = this.invalid ? "#ff274a" : "#41ffdb";
      c.strokeStyle = color;
      c.fillStyle = color + (this.invalid ? "66" : "2c");
      c.lineWidth = 2;
      const rw = (info?.w ?? 1) * step,
        rh = (info?.h ?? 1) * step;
      c.fillRect(x * step, y * step, rw, rh);
      c.strokeRect(x * step, y * step, rw, rh);
    }
    c.restore();
  }
  pick(i: number) {
    const w = this.grid.level.width,
      x = i % w,
      y = Math.floor(i / w);
    const { fields, actors } = this.draft.scene;
    const actor =
      actors.find((a) => a.BornCol === x && a.BornRow === y) ??
      actors.find((a) => a.BornCol === x && a.BornRow === y + 1);
    const field = actor
      ? owner(fields, actor)
      : fields.findIndex((f) => {
          const b = limits(f);
          return (
            x >= b.BeginCol && x <= b.EndCol && y >= b.BeginRow && y <= b.EndRow
          );
        });
    return { actor, field };
  }
}
