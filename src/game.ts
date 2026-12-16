import { config as cfg } from "./config.ts";
import { type Board, TILE, directions, type Piece } from "./map.ts";
import { addEnmity, consider, route, wander, type Mind } from "./npc.ts";
import { Spells, type Battle, type Spawn } from "./skills.ts";
export type Actor = {
  busy: number;
  stop: number;
  reverse: number;
  slow: number;
  penalty: number;
  haste: number;
  bonus: number;
  lost: number;
  hitAt: number;
  x: number;
  y: number;
  dir: number;
  image: number;
  hp: number;
  max: number;
  walk: number;
  hit: number;
};
export type Enemy = Actor & {
  mind: Mind;
  data: Spawn;
  ready: Map<number, number>;
  thinkAt: number;
  target: number;
};
type Bomb = { index: number; due: number };
export type Item = { slot: number; index: number };
const { rules } = cfg;
export const STEP = 10;
export class Game {
  board: Board;
  player: Actor;
  enemies: Enemy[] = [];
  bombs = new Map<number, Bomb>();
  fires = new Map<number, number>();
  patterns = new Map<number, number>();
  effects: { index: number; start: number; piece: Piece }[] = [];
  battle: Battle;
  fieldIndex = -1;
  produced = new Set<number>();
  get field() {
    return this.battle.fields[this.fieldIndex];
  }
  get exit() {
    return this.board.at(this.battle.info.LevelCol, this.battle.info.LevelRow);
  }
  inField(i: number) {
    const { ox, oy, w, h } = this.field;
    const x = this.board.x(i) - ox,
      y = this.board.y(i) - oy;
    return x >= 0 && x < w && y >= 0 && y < h;
  }
  // 一次性特效保留完整时间轴，例如 zuhe2 的第五轨结束于 2115 ms，施法只需 1000 ms。
  effectTimings: Record<string, { duration: number; loop: boolean }> = {};
  visualTime(name: string | 0, active: number) {
    const fx = this.effectTimings[name];
    return fx && !fx.loop ? fx.duration : active || fx?.duration || 0;
  }
  spells = new Spells(this);
  items: Item[] = [];
  bag = cfg.slots.map((s) => s.count);
  cooldown = cfg.slots.map(() => 0);
  power = 0;
  extra = 0;
  powerBonus = 0;
  extraCount = 0;
  get range() {
    return cfg.player.range;
  }
  get damagePower() {
    return rules.damage + (this.power > this.now ? this.powerBonus : 0);
  }
  get capacity() {
    return cfg.player.capacity + (this.extra > this.now ? this.extraCount : 0);
  }
  shield = 0;
  now = 0;
  status: "playing" | "lost" | "won" = "playing";
  notice = "";
  until = 0;
  blasts = 0;
  random: () => number;
  constructor(board: Board, battle: Battle, random = Math.random) {
    this.board = board;
    this.random = random;
    const spawn = board.map.spawns[cfg.player.spawn];
    if (spawn === undefined) throw Error("未找到配置的出生点");
    this.player = this.actor(spawn, cfg.player.image, cfg.player.hp);
    this.battle = battle;
    this.advance();
  }
  // 005e80b9 / 005e818f 按出生坐标选出尚未生成的 NPC，005fcfd3 将行列换算为像素中心。
  // 005b8ecc / 005e801b 清空当前区域后推进。生成的右下界包含端点，移动检查则不包含。
  advance() {
    const board = this.board,
      battle = this.battle;
    while (++this.fieldIndex < battle.fields.length) {
      const f = this.field;
      for (const data of battle.actors) {
        if (
          this.produced.has(data.serial) ||
          data.BornCol < f.ox ||
          data.BornRow < f.oy ||
          data.BornCol > f.ox + f.w ||
          data.BornRow > f.oy + f.h
        )
          continue;
        this.produced.add(data.serial);
        const { BeginCol: left, BeginRow: top, EndCol, EndRow } = data.bounds;
        const index = board.at(data.BornCol, data.BornRow);
        if (index < 0) throw Error("NPC 出生点越界 " + data.serial);
        const mind: Mind = {
          battle: false,
          previous: data.MoveStrategy,
          strategy: data.MoveStrategy,
          elapsed: 0,
          enmity: 0,
          total: 0,
          path: [],
          left,
          top,
          width: EndCol - left,
          height: EndRow - top,
        };
        this.enemies.push({
          ...this.actor(index, data.ImageID, data.HP),
          data,
          mind,
          ready: new Map(
            data.skills.map((s) => [
              s.id,
              this.now + battle.abilities[s.id].initial,
            ]),
          ),
          thinkAt: this.now,
          target: -1,
        });
      }
      if (this.enemies.some((e) => e.hp > 0)) return;
    }
    if (this.produced.size !== battle.actors.length)
      throw Error("存在未匹配战区的 NPC");
    this.message(
      "战区已清空，请到达出口（" +
        battle.info.LevelCol +
        "，" +
        battle.info.LevelRow +
        "）",
    );
    this.until = Infinity;
  }
  actor(i: number, image: number, hp: number): Actor {
    return {
      x: this.board.x(i) * TILE + 20,
      y: this.board.y(i) * TILE + 20,
      dir: 3,
      image,
      hp,
      max: hp,
      walk: 0,
      hit: 0,
      hitAt: -Infinity,
      lost: 0,
      busy: 0,
      stop: 0,
      reverse: 0,
      slow: 0,
      penalty: 0,
      haste: 0,
      bonus: 0,
    };
  }
  index(a: Actor) {
    return this.board.at(Math.floor(a.x / TILE), Math.floor(a.y / TILE));
  }
  message(text: string) {
    this.notice = text;
    this.until = this.now + 1250;
  }
  clear(i: number, d: number) {
    return this.board.pass(i, d) && !this.bombs.has(i);
  }
  speed(a: Actor, base: number) {
    if (a.stop > this.now) return 0;
    return Math.max(
      24,
      base +
        (a.haste > this.now ? a.bonus : 0) +
        (a.slow > this.now ? a.penalty : 0),
    );
  }
  move(dir: number) {
    const a = this.player;
    if (dir < 0) {
      a.walk = 0;
      return;
    }
    if (a.reverse > this.now) dir = (dir + 2) % 4;
    a.dir = dir;
    const [dx, dy] = directions[dir],
      axis = dx ? "x" : "y",
      sign = dx || dy;
    // 换向只更新当前轴，保留另一轴的亚像素位置。只检查即将进入的格，允许走出自己的糖泡。
    const step = Math.min(10, (this.speed(a, cfg.player.speed) * STEP) / 1000);
    const forward = ((a[axis] % TILE) - TILE / 2) * sign;
    const i = this.index(a),
      next = this.board.next(i, dir);
    // FUN_005b7c16，未进入当前战区时可在区外行走，进入后不得越界。
    const open =
      this.clear(next, dir) &&
      (!this.field || !this.inField(i) || this.inField(next));
    const distance = open ? step : Math.min(step, Math.max(0, -forward));
    a[axis] += sign * distance;
    a.walk = distance ? a.walk + STEP : 0;
  }
  place() {
    const i = this.index(this.player);
    if (
      this.status !== "playing" ||
      this.bombs.size >= this.capacity ||
      this.bombs.has(i)
    )
      return false;
    this.bombs.set(i, { index: i, due: this.now + cfg.fuseMs });
    return true;
  }
  use(k: number) {
    if (
      this.status !== "playing" ||
      !this.bag[k] ||
      this.cooldown[k] > this.now
    )
      return false;
    const p = this.player;
    const skill = this.battle.abilities[cfg.slots[k].icon];
    if (skill.modifiers.HP > 0 && p.hp >= p.max) {
      this.message("体力已满");
      return false;
    }
    if (p.busy > this.now) return false;
    const index = this.index(p);
    if (
      skill.trap.AffectTime &&
      this.spells.traps.some((t) => t.index === index && t.source === p)
    )
      return false;
    this.spells.cast(p, skill, index);
    this.bag[k]--;
    this.cooldown[k] = this.now + skill.interval;
    this.message(cfg.slots[k].tip);
    return true;
  }
  flame(i: number, pattern: number) {
    const prev = this.patterns.get(i);
    // 中心与交叉点优先于直线段。同轴重叠时保留连续段。
    if (prev !== undefined) {
      if (prev === 10 || (prev === 1 && pattern !== 10)) pattern = prev;
      else if (pattern !== 10)
        pattern = prev % 2 !== pattern % 2 ? 1 : Math.min(prev, pattern);
    }
    this.patterns.set(i, pattern);
    this.fires.set(i, this.now + rules.blastMs);
  }
  detonate() {
    const queue = [...this.bombs.values()].filter(
      (b) => b.due <= this.now || this.fires.has(b.index),
    );
    const broken = new Set<Piece>();
    for (const bomb of queue) {
      if (!this.bombs.delete(bomb.index)) continue;
      this.blasts++;
      this.flame(bomb.index, 10);
      for (let d = 0; d < 4; d++) {
        const ray: number[] = [];
        let i = bomb.index;
        for (let step = 0; step < this.range; step++) {
          i = this.board.next(i, d);
          if (i < 0) break;
          const piece = this.board.cell(i)?.piece;
          if (piece && piece.life > 0) {
            broken.add(piece);
            break;
          }
          if (!this.board.pass(i, d, true)) break;
          ray.push(i);
          const next = this.bombs.get(i);
          if (next) {
            queue.push(next);
            break;
          }
        }
        ray.forEach((cell, j) =>
          this.flame(cell, (j === ray.length - 1 ? 6 : 2) + d),
        );
      }
    }
    for (const piece of broken)
      if (--piece.life === 0) {
        const index = piece.index;
        this.effects.push({ index, start: this.now, piece });
        if (this.random() < rules.dropChance)
          this.items.push({
            index,
            slot: Math.floor(this.random() * this.bag.length),
          });
      }
  }
  damage(a: Actor, n: number) {
    if (
      a.hp <= 0 ||
      a.hit > this.now ||
      (a === this.player && this.shield > this.now)
    )
      return;
    if (n <= 0) return;
    a.lost = Math.min(a.hp, n);
    a.hitAt = this.now;
    a.hp -= a.lost;
    a.hit = this.now + rules.invincibleMs;
    if (a !== this.player) addEnmity((a as Enemy).mind, n);
  }
  updateEnemy(e: Enemy) {
    const b = this.board,
      m = e.mind,
      p = this.player,
      t = this.index(p),
      i = this.index(e);
    m.elapsed += STEP;
    const inside = (j: number) =>
      b.x(j) >= m.left &&
      b.x(j) <= m.left + m.width &&
      b.y(j) >= m.top &&
      b.y(j) <= m.top + m.height;
    // FUN_005bad0c 对两个坐标差分别取绝对值、整除 40 后与 View 比较。
    if (
      !m.enmity &&
      inside(t) &&
      Math.floor(Math.abs(p.x - e.x) / TILE) <= e.data.View &&
      Math.floor(Math.abs(p.y - e.y) / TILE) <= e.data.View
    )
      addEnmity(m, 1);
    consider(m, b.x(t), b.y(t), p.hp > 0 ? 0 : 7);
    if (!m.battle) m.enmity = 0;
    this.spells.choose(e);
    if (e.data.Harm && Math.hypot(e.x - p.x, e.y - p.y) < 28)
      this.damage(p, rules.contact);
    if (e.stop > this.now || e.busy > this.now) {
      e.walk = 0;
      return;
    }
    const midX = b.x(i) * TILE + 20,
      midY = b.y(i) * TILE + 20;
    const centered = e.x === midX && e.y === midY;
    if (centered) {
      if (m.path[0] === i) m.path.shift();
      if (m.path.some((j) => this.bombs.has(j)) || (m.battle && e.target !== t))
        m.path = [];
      if (!m.path.length && this.now >= e.thinkAt) {
        e.target =
          m.strategy === 4
            ? t
            : wander(b, i, Math.floor(this.random() * 0x8000));
        m.path =
          inside(e.target) && this.clear(e.target, 4)
            ? route(b, i, e.target, (j, d) => inside(j) && this.clear(j, d))
            : [];
        e.thinkAt = this.now + (m.battle ? 180 : 480);
      }
    }
    let next = m.path[0] ?? i;
    if (b.distance(i, next) > 1 || this.bombs.has(next)) next = i;
    const tx = b.x(next) * TILE + 20,
      ty = b.y(next) * TILE + 20;
    const dx = tx - e.x,
      dy = ty - e.y;
    if (!dx && !dy) {
      e.walk = 0;
      return;
    }
    e.dir = dx ? (dx > 0 ? 0 : 2) : dy > 0 ? 3 : 1;
    const step =
      (this.speed(e, rules.npcBaseSpeed + e.data.Speed * rules.speedPerPoint) *
        STEP) /
      1000;
    e.x += Math.sign(dx) * Math.min(Math.abs(dx), step);
    e.y += Math.sign(dy) * Math.min(Math.abs(dy), step);
    e.walk += STEP;
  }
  tick(dir = -1) {
    if (this.status !== "playing") return;
    this.now += STEP;
    this.move(dir);
    for (const [i, end] of this.fires)
      if (this.now >= end) {
        this.fires.delete(i);
        this.patterns.delete(i);
      }
    this.effects = this.effects.filter((f) => this.now - f.start < 900);
    this.detonate();
    const at = this.index(this.player);
    this.items = this.items.filter((item) => {
      if (at !== item.index) return true;
      this.bag[item.slot]++;
      this.message(cfg.slots[item.slot].name + " +1");
      return false;
    });
    if (this.fires.has(at)) this.damage(this.player, rules.damage);
    for (const e of this.enemies) {
      if (this.fires.has(this.index(e)))
        this.damage(e, this.damagePower - e.data.Defense);
      if (e.hp > 0) this.updateEnemy(e);
    }
    this.spells.update();
    if (!this.player.hp) this.status = "lost";
    else {
      if (this.field && !this.enemies.some((e) => e.hp > 0)) this.advance();
      // 005e823c / 00615d81。离线以到达 LevelRow/LevelCol 作为本关完成。
      if (!this.field && at === this.exit) this.status = "won";
    }
  }
}
