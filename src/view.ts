import {
  Application,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
} from "pixi.js";

import { config } from "./config.ts";
import type { SoundBank } from "./cues.ts";
import { readEffect } from "./effect.ts";
import { type Game, READY_MS } from "./game.ts";
import { TILE, type Piece } from "./map.ts";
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
  under = new Graphics();

  pool: Sprite[] = [];
  used = 0;
  frames: Frames = {};
  image = new Image();
  fx: Record<string, Effect> = {};
  left = 0;
  top = 0;
  async init() {
    this.image.src = url("cache/atlas.png");
    const [manifest] = await Promise.all([
      file("cache/frames.json").then((r) => r.json()),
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
    for (const [name, text] of Object.entries(
      manifest.effects as Record<string, string>,
    ))
      this.fx[name] = readEffect(text);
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
    this.under.zIndex = 1;
    this.world.addChild(this.under);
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
  effect(name: string, age: number, x: number, y: number, screen = false) {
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
          ? y - 1
          : y + 24 - t.layer;
      const s = this.draw(
        t.name,
        index,
        0,
        0,
        z + order * 0.001,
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
    this.under.clear();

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
    const tile = (piece: Piece, age?: number) => {
      const { info, index, layer } = piece;
      const x = sx(index) - info.dx,
        y = sy(index) - info.dy;
      const name = (age === undefined ? "tile" : "die") + info.id;
      const list = this.frames[name];
      if (
        !list ||
        x > this.left + WIDTH ||
        y > this.top + HEIGHT ||
        x + list[0].tex.width < this.left - 8 ||
        y + list[0].tex.height < this.top - 8
      )
        return;
      // FUN_005ef283 / 005ef2cf，共用 default_MapElement.eff，销毁状态计时 500。
      if (age !== undefined && age >= 500) return;
      const f = Math.floor(
        (age ?? now) / this.fx["default_MapElement.eff"].interval,
      );
      const z =
        layer === 2
          ? 0
          : layer === 0
            ? 80000
            : info.attrs.some((a) => a & 15)
              ? 0.5
              : sy(index) + info.h * TILE;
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
        sy(index) + 28,
      );
    for (const { index, due } of g.bombs.values()) {
      const x = sx(index),
        y = sy(index);
      this.draw(
        "bomb1",
        Math.floor((now + config.fuseMs - due) / config.rules.bombFrameMs),
        x - 2,
        y - 15,
        y + 29,
      );
    }
    for (const [i, end] of g.fires) {
      const key = "flame" + g.patterns.get(i);
      const fraction = 1 - (end - now) / config.rules.blastMs;
      const f = Math.min(
        this.frames[key].length - 1,
        Math.floor(fraction * this.frames[key].length),
      );
      this.draw(key, f, sx(i), sy(i), 70001);
    }
    const field = g.field;
    if (field && now - g.boundaryAt <= config.rules.blastMs) {
      const frame = Math.floor((now - g.boundaryAt) / 150);
      for (let y = field.oy; y < field.oy + field.h; y++)
        for (let x = field.ox; x < field.ox + field.w; x++)
          this.draw("flame255", frame, x * TILE, y * TILE, 60000);
    }
    for (const a of [...g.enemies, p]) {
      if (a !== p && !a.hp) continue;
      const x = Math.round(a.x),
        y = Math.round(a.y),
        isPlayer = a === p;
      if (
        x < this.left - 70 ||
        x > this.left + WIDTH + 70 ||
        y < this.top - 70 ||
        y > this.top + HEIGHT + 90
      )
        continue;
      // 顶层遮蔽只影响人物和影子，受伤特效与头标仍独立提交。
      const hidden = !!b.covers[g.index(a)];
      if (!hidden) {
        this.under
          .ellipse(x, y + 4, 17, 7)
          .fill({ color: 0x062236, alpha: 0.32 });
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
            y + 4,
            y + 20,
          );
        else this.draw(name, f, x, y + 4, y + 20.5);
      }
      if (isPlayer && a.hp)
        this.effect("playerArrow.eff", g.introMs + now, x + 10, y - 44, true);
      if (a.hp && a.hit > now)
        this.effect(
          config.rules.hitEffect,
          now - a.hitAt,
          a.x,
          a.y + 4,
          hidden,
        );
    }
    if (g.opening) {
      this.effect(
        "flash2.eff",
        g.introMs,
        p.x,
        p.y + 4,
        !!b.covers[g.index(p)],
      );
      if (g.introMs <= READY_MS)
        this.effect(
          "ready.eff",
          g.introMs,
          this.left + 320,
          this.top + 280,
          true,
        );
    }
    for (const v of g.spells.visuals) {
      this.effect(
        v.name,
        now - v.start,
        (v.actor?.x ?? sx(v.index) + 20) + v.dx,
        (v.actor?.y ?? sy(v.index) + 20) + v.dy,
      );
    }
    for (const f of g.effects) tile(f.piece, now - f.start);
    for (let j = this.used; j < this.pool.length; j++)
      this.pool[j].visible = false;
    this.app.render();
  }
}
