import { Application, Container, Sprite, Texture } from "pixi.js";

import { type Avatar, avatarFrame, behindPart } from "./avatar.ts";
import { config } from "./config.ts";
import type { readEffect } from "./effect.ts";
import { type Actor, type Game, READY_MS, DESTRUCTION_MS } from "./game.ts";
import { TILE, directions, type Piece } from "./map.ts";
import { anchor, depth } from "./placement.ts";
import type { Frames } from "./resources.ts";
import { Trails } from "./trails.ts";

// 地面贴图位于 -10000 段，陷阱的所有轨道都应低于最上排的障碍和火焰。
const TRAP_LAYER = -100;
export const WIDTH = 800,
  HEIGHT = 600;
type Effect = ReturnType<typeof readEffect>;
export class View {
  actors: Record<number, Avatar> = {};
  avatar!: Avatar;
  private idleSince = 0;
  private previousWalk = false;
  private previousTime = -1;
  app = new Application();
  world = new Container();

  pool: Sprite[] = [];
  used = 0;
  frames: Frames = {};

  fx: Record<string, Effect> = {};
  left = 0;
  top = 0;
  async init(preview = false) {
    await this.app.init({
      width: preview ? 256 : WIDTH,
      height: preview ? 144 : HEIGHT,
      background: preview ? 0 : 0x075674,
      backgroundAlpha: preview ? 0 : 1,
      antialias: false,
      autoStart: false,
    });
    this.world.sortableChildren = true;

    if (preview) {
      // 光效的加法混合需要在同一渲染目标内采样背景。
      const meadow = new Image(512, 288);
      meadow.src = new URL("./meadow.svg", import.meta.url).href;
      await meadow.decode();
      const backdrop = new Sprite(Texture.from(meadow));
      backdrop.width = 256;
      backdrop.height = 144;
      this.app.stage.addChild(backdrop);
    }
    this.app.stage.addChild(this.world);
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
    facing?: number,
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
      const z =
        facing !== undefined
          ? base + (behindPart(facing, t.layer) ? -0.0003 : 0.0003)
          : screen
            ? 90000 - t.layer
            : t.layer > 0
              ? base - 0.05
              : base + 0.1 - t.layer * 0.001;
      const s = this.draw(
        t.name,
        index,
        0,
        0,
        z + order * (facing === undefined ? 0.00001 : 0.000001),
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
  private trails = new Trails();
  private trailGame?: Game;
  recordMovement(g: Game, dt: number) {
    if (this.trailGame !== g) {
      this.trailGame = g;
      this.trails = new Trails();
    }
    if (
      g.opening ||
      (!config.player.adorn.footprint && !config.player.adorn.huanying)
    )
      return;
    const p = g.player;
    this.trails.update(
      g.now,
      dt,
      p,
      !!p.hp && !!p.walk,
      !!p.specialAvatar || !!g.board.covers[g.index(p)],
    );
  }
  private drawTrails(g: Game, z: number) {
    const layers = this.avatar.actions.walk[0];
    const foot = layers.find((l) => l.part === "footprint");
    const ghost = layers.find((l) => l.part === "huanying");
    if (foot) {
      for (const [i, mark] of this.trails.prints.entries()) {
        const pos = anchor(mark.x, mark.y);
        const f = avatarFrame(
          foot,
          mark.dir,
          this.trails.printTime - mark.time,
        );
        this.draw(foot.key, f, pos.x - 20, pos.y - 25, z - 0.01 + i * 0.00001);
      }
    }
    if (!ghost) return;
    // 0044b990 向上走时残影盖住本体，0044b800 按历史位置纵坐标绘制。
    const base = z + (this.trails.inFront(g.player.y) ? 0.021 : -0.009);
    const shadows = this.trails
      .shadows()
      .map((s, i) => ({ ...s, i }))
      .sort((a, b) => a.y - b.y);
    for (const [j, s] of shadows.entries()) {
      const pos = anchor(s.x, s.y),
        d = base + j * 0.001;
      const layers = this.avatar.actions.walk[s.dir];
      const age = Math.max(0, g.now - s.time);
      // 0044bbe0 复制角色的部件，省略幻影本身与光效，透明度由远及近增加。
      const alpha = Math.floor(((s.i + 1) * 30) / 4) / 255;
      for (const [k, l] of layers.entries()) {
        if (l.part === "huanying" || l.part === "footprint") continue;
        const f = avatarFrame(l, s.dir, age * 3),
          partZ = d + k * 0.00002;
        this.draw(l.key, f, pos.x + l.dx, pos.y + l.dy, partZ, alpha);
        if (f < l.masks)
          this.draw(
            l.key + "_m",
            f,
            pos.x + l.dx,
            pos.y + l.dy,
            partZ + 0.00001,
            alpha,
          );
      }
      if ((ghost.resourceId ?? 0) > 1) {
        const f = avatarFrame(ghost, s.dir, age * 3);
        const y =
          pos.y - 20 + Math.trunc(2 * Math.sin((pos.y - this.top) * 100));
        const strength = Math.floor(((4 - s.i) * 255) / 25) / 255;
        this.draw(ghost.key, f, pos.x - 10, y, d + 0.0006);
        this.draw(ghost.key, f, pos.x - 10, y, d + 0.0007, strength).blendMode =
          "add";
      }
    }
  }
  private drawPlayer(g: Game, x: number, y: number, z: number) {
    const a = g.player,
      dir = a.dir,
      { actions } = this.avatar;
    const time = g.introMs + g.now;
    if (time < this.previousTime) this.idleSince = 0;
    else if (this.previousWalk && !a.walk) this.idleSince = time;
    this.previousTime = time;
    this.previousWalk = !!a.walk;
    const action =
      !a.hp && actions.die
        ? "die"
        : g.status === "won" && actions.win
          ? "win"
          : a.walk
            ? "walk"
            : "stand";

    const age =
      action === "die"
        ? g.now - a.hitAt
        : a.walk
          ? a.walk * 2
          : time - this.idleSince;
    if (
      this.trailGame === g &&
      (this.trails.prints.length || config.player.adorn.huanying)
    )
      this.drawTrails(g, z);
    this.drawAvatar(this.avatar, action, dir, age, x, y, z, true);
  }
  private drawAvatar(
    avatar: Avatar,
    action: string,
    dir: number,
    age: number,
    x: number,
    y: number,
    z: number,
    inGame = false,
  ) {
    const { actions, glow } = avatar;
    const layers = actions[action][dir];
    const partDepth = (i: number) => z + i * 0.001;
    for (const [i, part] of layers.entries()) {
      if (inGame && (part.part === "footprint" || part.part === "huanying"))
        continue;
      const f = avatarFrame(part, dir, age);
      const px = x + part.dx,
        py = y + part.dy;
      this.draw(part.key, f, px, py, partDepth(i));
      if (f < part.masks)
        this.draw(part.key + "_m", f, px, py, partDepth(i) + 0.0001);
    }
    if (action === "die" || action === "win") return;
    const attach = (
      name: string | undefined,
      part: string,
      fallback: number,
      suffix = "",
    ) => {
      if (!name) return;
      const index = layers.findIndex((p) => p.part === part);
      this.effect(
        name + suffix + ".json",
        age,
        x,
        y,
        false,
        partDepth(index < 0 ? fallback : index),
        dir,
      );
    };
    attach(
      glow.body,
      "cladorn",
      Math.max(
        0,
        layers.findIndex((p) => p.part === "cloth"),
      ),
    );
    attach(glow.cap, "cap", layers.length);
    attach(
      glow.wing,
      "fpack",
      dir === 3 ? 0 : layers.length + 1,
      dir === 0 ? "_left" : dir === 2 ? "_right" : "",
    );
  }
  preview(age: number, dir: number) {
    this.used = 0;
    this.draw("shadow", 0, 78, 88, 0);
    this.drawAvatar(this.avatar, "stand", dir, age, 98, 113, 2);
    this.draw("bomb1", Math.floor(age / config.rules.bombFrameMs), 148, 65, 3);
    if (this.avatar.glow.bomb)
      this.effect(this.avatar.glow.bomb + ".json", age, 170, 100, false, 3, 0);
    for (let j = this.used; j < this.pool.length; j++)
      this.pool[j].visible = false;
    this.app.render();
  }
  render(g: Game, shadowOnly?: Actor) {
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
        this.draw("trap", Math.floor(now / 100), sx(i), sy(i) - 10, TRAP_LAYER);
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
      if (this.avatar?.glow.bomb)
        this.effect(
          this.avatar.glow.bomb + ".json",
          now + config.fuseMs - due,
          x + 20,
          y + 20,
          false,
          cellDepth(index) - 0.2,
          0,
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
        if (a !== shadowOnly) {
          const costume = a.specialAvatar && this.actors?.[a.specialAvatar];
          if (isPlayer && this.avatar && !costume) this.drawPlayer(g, x, y, z);
          else if (costume || this.actors?.[a.image])
            this.drawAvatar(
              costume || this.actors[a.image],
              a.walk ? "walk" : "stand",
              a.dir,
              a.walk ? 2 * a.walk : now,
              x,
              y,
              z,
            );
          else
            this.draw(
              "actor" + a.image + (a.walk ? "walk" : "stand"),
              0,
              x,
              y,
              z,
            );
        }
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
        v.ground ? TRAP_LAYER : cellDepth(v.actor ? g.index(v.actor) : v.index),
      );
    }
    for (const f of g.effects) tile(f.piece, now - f.start);
    for (let j = this.used; j < this.pool.length; j++)
      this.pool[j].visible = false;
    this.app.render();
  }
}
