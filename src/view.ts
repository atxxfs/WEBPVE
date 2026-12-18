import { Application, Container, Rectangle, Sprite, Texture } from "pixi.js";

import { config, levelDir } from "./config.ts";
import type { SoundBank } from "./cues.ts";
import { readEffect, type Effect as EffectData } from "./effect.ts";
import { type Game, READY_MS, DESTRUCTION_MS } from "./game.ts";
import { TILE, directions, type Piece } from "./map.ts";
import { anchor, depth } from "./placement.ts";
import type { Battle } from "./skills.ts";

export const WIDTH = 800,
  HEIGHT = 600;
export const url = (file: string) => import.meta.env.BASE_URL + file;
export async function file(name: string) {
  const res = await fetch(url(name));
  if (!res.ok) throw Error("无法读取 " + name);
  return res;
}

type Frame = { tex: Texture; dx: number; dy: number };
type Frames = Record<string, Frame[]>;
type Effect = ReturnType<typeof readEffect>;
export class View {
  sounds!: SoundBank;
  app = new Application();
  world = new Container();

  pool: Sprite[] = [];
  used = 0;
  frames: Frames = {};
  image = new Image();
  fx: Record<string, Effect> = {};
  left = 0;
  top = 0;
  async init() {
    this.image.src = url(levelDir + "altas.png");
    const [manifest] = await Promise.all([
      file(levelDir + "frames.json").then((r) => r.json()),
      this.image.decode(),
      this.app.init({
        width: WIDTH,
        height: HEIGHT,
        background: 0x075674,
        antialias: false,
        autoStart: false,
      }),
    ]);
    if (manifest.map !== config.map)
      throw Error("地图已更换，请重新运行 npm run dev");
    for (const [name, data] of Object.entries(
      manifest.effects as Record<string, EffectData>,
    ))
      this.fx[name] = readEffect(data);
    this.sounds = manifest.sounds;
    const source = Texture.from(this.image).source;
    source.scaleMode = "nearest";
    for (const name in manifest.frames) {
      this.frames[name] = manifest.frames[name].map(
        ([x, y, w, h, dx, dy]: number[]) => ({
          tex: new Texture({ source, frame: new Rectangle(x, y, w, h) }),
          dx,
          dy,
        }),
      );
    }
    this.world.sortableChildren = true;

    this.app.stage.addChild(this.world);
    document.querySelector("#field")!.prepend(this.app.canvas);
    return manifest.battle as Battle;
  }
  draw(
    name: string,
    index: number,
    x: number,
    y: number,
    z: number,
    alpha = 1,
    tint = 0xffffff,
  ) {
    const frames = this.frames[name],
      f = frames[index % frames.length];
    if (this.used === this.pool.length) {
      const s = new Sprite();
      this.pool.push(s);
      this.world.addChild(s);
    }
    const s = this.pool[this.used++];
    s.visible = true;
    s.texture = f.tex;
    s.scale.set(1);
    s.rotation = 0;
    s.pivot.set(0);
    s.blendMode = "normal";
    s.zIndex = z;
    s.alpha = alpha;
    s.tint = tint;
    s.position.set(Math.round(x + f.dx), Math.round(y + f.dy));
    return s;
  }
  effect(
    name: string,
    age: number,
    x: number,
    y: number,
    screen = false,
    base = y,
  ) {
    const fx = this.fx[name];
    if (!fx || !fx.duration) return;
    const ms = fx.loop ? age % fx.duration : age;
    for (const [order, t] of fx.tracks.entries()) {
      if (ms < t.start || ms >= t.end) continue;
      const k = t.sample(ms);
      if (k.alpha <= 0) continue;
      const index =
        (t.first + Math.floor((ms - t.start) / t.interval)) %
        this.frames[t.name].length;
      const f = this.frames[t.name][index];
      const z = screen
        ? 90000 - t.layer
        : t.layer > 0
          ? base - 0.05
          : base + 0.1 - t.layer * 0.001;
      const s = this.draw(
        t.name,
        index,
        0,
        0,
        z + order * 0.00001,
        k.alpha,
        k.tint,
      );
      s.pivot.set(-f.dx, -f.dy);
      s.position.set(Math.round(x + k.x), Math.round(y + k.y));
      s.scale.set(k.sx, k.sy);
      s.rotation = k.rotation;
      if (t.blend === 1) s.blendMode = "add";
    }
  }
  render(g: Game) {
    this.used = 0;

    const p = g.player,
      b = g.board,
      now = g.now;
    function camera(p: number, view: number, world: number) {
      return Math.round(
        world <= view
          ? (world - view) / 2
          : Math.min(world - view, Math.max(0, p - view / 2)),
      );
    }
    this.left = camera(p.x, WIDTH, b.map.width * TILE);
    this.top = camera(p.y, HEIGHT, b.map.height * TILE);
    this.world.position.set(-this.left, -this.top);
    const sx = (i: number) => b.x(i) * TILE,
      sy = (i: number) => b.y(i) * TILE;
    const cellDepth = (i: number) => depth(b.x(i), b.y(i), b.map.width);
    const tile = (piece: Piece, age?: number) => {
      const { info, index, layer } = piece;
      const x = sx(index) - info.dx,
        y = sy(index) - info.dy;
      // 006141f9 / 0061423f 使用 Entrance_Enter.json，00582d20 按 IMG 帧数结束。
      const enterInterval = this.fx["Entrance_Enter.json"].interval;
      const trigger = "trigger" + info.id;
      const elapsed = now - (piece.enteredAt ?? -Infinity);
      const active =
        age === undefined &&
        elapsed < (this.frames[trigger]?.length ?? 0) * enterInterval;
      const interval = active
        ? enterInterval
        : this.fx["default_MapElement.json"].interval;
      const name =
        age !== undefined
          ? "die" + info.id
          : active
            ? trigger
            : "tile" + info.id;
      const list = this.frames[name];
      if (
        !list ||
        x > this.left + WIDTH ||
        y > this.top + HEIGHT ||
        x + list[0].tex.width < this.left - 8 ||
        y + list[0].tex.height < this.top - 8
      )
        return;
      // FUN_005ef283 / 005ef2cf，共用 default_MapElement.json，销毁状态计时 500。
      if (
        age !== undefined &&
        (age >= DESTRUCTION_MS || age >= list.length * interval)
      )
        return;
      const f = Math.floor((age ?? (active ? elapsed : now)) / interval);
      const base = depth(b.x(index), b.y(index) + info.h - 1, b.map.width);
      const z = layer === 2 ? base - 10000 : base + (layer === 0 ? 0.08 : 0);
      this.draw(name, f, x, y, z);
    };
    for (const piece of b.pieces) if (piece.life !== 0) tile(piece);
    for (const { index: i, source } of g.spells.traps)
      if (source === p)
        this.draw("trap", Math.floor(now / 100), sx(i), sy(i) - 10, 1);
    for (const { index, slot } of g.items)
      this.draw(
        "item" + config.slots[slot].icon,
        Math.floor(now / 100),
        sx(index),
        sy(index) - 10,
        cellDepth(index) - 0.3,
      );
    for (const { index, due } of g.bombs.values()) {
      if (b.covers[index]) continue;
      const x = sx(index),
        y = sy(index);
      this.draw(
        "bomb1",
        Math.floor((now + config.fuseMs - due) / config.rules.bombFrameMs),
        x - 2,
        y - 15,
        cellDepth(index) - 0.2,
      );
    }
    // 00606f28 每段独立建图元。伤害格固定，图元从爆心移至目标再回收。
    for (const [i, flames] of g.flames) {
      if ((b.covers[i]?.attr ?? 0) & 0x1000) continue;
      for (const fire of flames) {
        const key = "flame" + fire.pattern;
        const [vx, vy] =
          fire.pattern === 1 ? [0, 0] : directions[(fire.pattern - 2) % 4];
        const frame = Math.floor((now + config.rules.blastMs - fire.end) / 150);
        this.draw(
          key,
          frame,
          sx(fire.origin) + vx * fire.offset,
          sy(fire.origin) + vy * fire.offset,
          cellDepth(i) - 0.1,
        );
      }
    }
    const field = g.field;
    if (field && now - g.boundaryAt <= config.rules.blastMs) {
      const frame = Math.floor((now - g.boundaryAt) / 150);
      for (let y = field.oy; y < field.oy + field.h; y++)
        for (let x = field.ox; x < field.ox + field.w; x++)
          this.draw(
            "flame255",
            frame,
            x * TILE,
            y * TILE,
            depth(x, y, b.map.width) - 0.1,
          );
    }
    for (const a of [...g.enemies, p]) {
      if (a !== p && !a.hp) continue;
      const pos = anchor(a.x, a.y),
        { x, y } = pos,
        isPlayer = a === p;
      if (
        x < this.left - 70 ||
        x > this.left + WIDTH + 70 ||
        y < this.top - 70 ||
        y > this.top + HEIGHT + 90
      )
        continue;
      // 顶层遮蔽只影响人物和影子，受伤特效与头标仍独立提交。
      const cell = g.index(a);
      const hidden = !!b.covers[cell];
      const z = cellDepth(cell) + (isPlayer ? 0.04 : 0.02);
      if (!hidden) {
        this.draw("shadow", 0, x - 20, y - 25, 1);
        const base = "actor" + a.image;
        const special = !a.hp
          ? base + "die"
          : isPlayer && g.status === "won"
            ? base + "win"
            : "";
        const name = base + (a.walk ? "walk" : "stand");
        const len = this.frames[name].length;
        const n = len / 4;
        const frame = a.walk
          ? Math.floor(a.walk / config.rules.walkFrameMs)
          : Math.floor(
              (now + (isPlayer ? g.introMs : 0)) / config.rules.idleFrameMs,
            );
        const f = !a.walk && len % 4 !== 0 ? frame : a.dir * n + (frame % n);
        if (this.frames[special])
          this.draw(
            special,
            Math.floor((a.hp ? now : now - a.hitAt) / 100),
            x,
            y,
            z,
          );
        else this.draw(name, f, x, y, z);
      }
      if (isPlayer && a.hp)
        this.effect(
          "playerArrow.json",
          g.introMs + now,
          pos.arrowX,
          pos.arrowY,
          true,
        );
      if (a.hp && a.hit > now)
        this.effect(config.rules.hitEffect, now - a.hitAt, x, y, hidden, z);
    }
    if (g.opening) {
      const pos = anchor(p.x, p.y);
      this.effect(
        "flash2.json",
        g.introMs,
        pos.x,
        pos.y,
        !!b.covers[g.index(p)],
        cellDepth(g.index(p)),
      );
      if (g.introMs <= READY_MS)
        this.effect(
          "ready.json",
          g.introMs,
          this.left + 320,
          this.top + 280,
          true,
        );
    }
    for (const f of g.spells.flights)
      if (f.name)
        this.effect(
          f.name,
          now - f.start,
          f.x,
          f.y - 11,
          false,
          depth(Math.floor(f.x / TILE), Math.floor(f.y / TILE), b.map.width),
        );
    for (const v of g.spells.visuals) {
      // 005f827b 和 005fad25 都绑定角色，使用同一挂点。提示格按 (+28,+30) 换算。
      const pos = v.actor && anchor(v.actor.x, v.actor.y);
      this.effect(
        v.name,
        now - v.start,
        pos ? pos.x : sx(v.index) + 20 + v.dx,
        pos ? pos.y - 10 : sy(v.index) + 9 + v.dy,
        false,
        cellDepth(v.actor ? g.index(v.actor) : v.index),
      );
    }
    for (const f of g.effects) tile(f.piece, now - f.start);
    for (let j = this.used; j < this.pool.length; j++)
      this.pool[j].visible = false;
    this.app.render();
  }
}
