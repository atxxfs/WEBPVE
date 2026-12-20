import { config as cfg } from "./config.ts";
import { cues } from "./cues.ts";
import {
  type Board,
  allows,
  entranceIds,
  TILE,
  directions,
  type Piece,
} from "./map.ts";
import { addEnmity, consider, route, wander, type Mind } from "./npc.ts";
import { levelStats } from "./session.ts";
import { Spells, type Battle, type Spawn } from "./skills.ts";
export type Actor = {
  defenseUntil: number;
  defenseBonus: number;
  touchUntil: number;
  touchBonus: number;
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
  specialAvatar?: number;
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
type Bomb = { index: number; due: number; power: number };
type Flame = {
  power: number;
  pattern: number;
  end: number;
  origin: number;
  distance: number;
  offset: number;
};
export const DESTRUCTION_MS = 500;
// 005f6f5d / 005f70fa。沿射线按剩余距离的平方推进，返回时使用较小的系数。
export function advanceFlame(
  offset: number,
  distance: number,
  remaining: number,
  dt: number,
  direction: number,
) {
  const returning = remaining < 100;
  const goal = returning ? 0 : distance;
  const delta = goal - offset;
  const travel =
    (Math.abs(delta) + 320) ** 2 *
    Math.fround(returning ? 0.000002 : 0.00001) *
    dt;
  // 原版 ftol 在非负的世界坐标上截断，然后按射线方向钳制到目标。
  const raw = offset + Math.sign(delta) * Math.min(Math.abs(delta), travel);
  return direction === 1 || direction === 2 ? Math.ceil(raw) : Math.floor(raw);
}
export const READY_MS = 2000,
  START_MS = 3000;
export type Item = { slot: number; index: number };
const { rules } = cfg;
export const STEP = 10;
export class Game {
  board: Board;
  player: Actor;
  showNames = cfg.settings.showNames;
  enemies: Enemy[] = [];
  bombs = new Map<number, Bomb>();
  fires = new Map<number, number>();
  flames = new Map<number, Flame[]>();
  boundaryAt = -Infinity;
  introMs = 0;
  get opening() {
    return this.introMs <= START_MS;
  }
  sound: (name: string) => void = () => {};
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
  // 005f83d0 退出准备状态时销毁该阶段的动画和提示格。
  effectTimings: Record<string, { duration: number; loop: boolean }> = {};
  visualTime(name: string | 0, active: number) {
    const fx = this.effectTimings[name];
    if (!active) return fx?.duration ?? 0;
    return fx && !fx.loop ? Math.min(active, fx.duration) : active;
  }
  spells = new Spells(this);
  items: Item[] = [];
  bag = cfg.slots.map((s) => s.count);
  cooldown = cfg.slots.map(() => 0);
  // 005ba3cb 每次放泡重置计时，005b9f1c 超过间隔后逐个恢复。
  spent = 0;
  resumeElapsed = 0;
  get resumeMs() {
    const seconds =
      cfg.player.BombResumeSpeed -
      this.spells.bonus(this.player, "BombResumeSpeed") * 0.01;
    return Math.max(0, Math.round(seconds * 1000));
  }
  get available() {
    return Math.max(0, this.capacity - this.spent);
  }
  get range() {
    return cfg.player.range;
  }
  get damagePower() {
    return Math.max(
      0,
      rules.damage +
        this.spells.bonus(this.player, "PVEBombPower") +
        this.spells.bonus(this.player, "BombPowerDel"),
    );
  }
  get capacity() {
    return cfg.player.capacity + this.spells.bonus(this.player, "BombCountDel");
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
    Object.assign(
      cfg.player,
      levelStats(battle.levels, cfg.player.level, rules.speedPerPoint),
    );
    this.random = random;
    const spawn = board.map.spawns[cfg.player.spawn];
    if (spawn === undefined) throw Error("未找到配置的出生点");
    this.player = this.actor(spawn, cfg.player.image, cfg.player.hp);
    this.battle = battle;
  }
  // 005c87b0 在计时严格超过 3000 后才调度操作和 NPC 检查。
  begin() {
    if (!this.opening) return;
    this.introMs = START_MS + STEP;
    this.advance();
  }
  // 005e80b9 / 005e818f 按出生坐标选出尚未生成的 NPC，005fcfd3 将行列换算为像素中心。
  // 005b8ecc / 005e801b 清空当前区域后推进。生成的右下界包含端点，移动检查则不包含。
  advance() {
    const board = this.board,
      battle = this.battle;
    this.boundaryAt = -Infinity;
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
          // 005f7cc5 的 InitialInterval 对比整局时钟。005c87b0 在开场时也调用
          // 005b8009 累计时间，这里换算为从可操作时刻起算的 now。
          ready: new Map(
            data.skills
              .filter((s) => battle.abilities[s.id])
              .map((s) => [
                s.id,
                Math.max(0, battle.abilities[s.id].initial - this.introMs),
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
    // this.message(
    //   "战区已清空，请到达出口（" +
    //     battle.info.LevelCol +
    //     "，" +
    //     battle.info.LevelRow +
    //     "）",
    // );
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
      defenseUntil: 0,
      defenseBonus: 0,
      touchUntil: 0,
      touchBonus: 0,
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
    if (this.opening) return;
    const a = this.player;
    if (this.spells.isPreparing(a)) {
      a.walk = 0;
      return;
    }
    if (dir < 0) {
      a.walk = 0;
      return;
    }
    if (a.reverse > this.now) dir = (dir + 2) % 4;
    a.dir = dir;
    const [dx, dy] = directions[dir],
      axis = dx ? "x" : "y",
      sign = dx || dy;
    const step = Math.min(10, (this.speed(a, cfg.player.speed) * STEP) / 1000);
    const cross = dx ? "y" : "x",
      i = this.index(a),
      b = this.board;
    const allowed = (j: number, d: number) =>
      j >= 0 &&
      (j === i || this.clear(j, d)) &&
      (!this.field || !this.inField(i) || this.inField(j));
    const next = b.next(i, dir);
    const forward = ((a[axis] % TILE) - 20) * sign;
    // 005b7d1b 的前沿两个角在中心两侧各 19 像素。留在原格时允许从糖泡上走出。
    const fits = (x: number, y: number, d: number) => {
      const [vx, vy] = directions[d];
      for (const k of [-19, 19]) {
        const cell = b.at(
          Math.floor((x + vx * 19 + vy * k) / TILE),
          Math.floor((y + vy * 19 + vx * k) / TILE),
        );
        if (!allowed(cell, d)) return false;
      }
      return true;
    };
    // 转弯管内先走到中心线，禁止从侧壁离开。新增入管居中仅在入口可通行时执行。
    const offset = (a[cross] % TILE) - 20;
    if (
      step &&
      b.covers[i] &&
      forward < 0 &&
      b.pass(i, ((dir + 2) % 4) + 128)
    ) {
      a[axis] += sign * Math.min(-forward, step);
      a.walk += STEP;
      return;
    }
    if (!step || !b.pass(i, dir + 128)) {
      a.walk = 0;
      return;
    }
    if (
      offset &&
      (b.covers[i] || (b.covers[next] && forward >= 0 && allowed(next, dir)))
    ) {
      const shift = -Math.sign(offset) * Math.min(step, Math.abs(offset));
      a[cross] += shift;
      a.walk += STEP;
      return;
    }
    if (fits(a.x + dx * step, a.y + dy * step, dir)) {
      a[axis] += sign * step;
      a.walk += STEP;
      return;
    }
    if (forward < 0) {
      a[axis] += sign * Math.min(-forward, step);
      a.walk += STEP;
      return;
    }
    if (this.field && this.inField(i) && !this.inField(next)) {
      if (this.now - this.boundaryAt > rules.blastMs)
        this.boundaryAt = this.now;
      a.walk = 0;
      return;
    }
    // 005cfc10，正前方空而侧角受阻时向本格中心修正。正前方堵塞时检查相邻通道的两格。
    let correction = -offset;
    if (!allowed(next, dir)) {
      if (Math.abs(offset) < 20 - rules.edgeTolerance) {
        a.walk = 0;
        return;
      }
      const side = dx ? (offset < 0 ? 1 : 3) : offset < 0 ? 2 : 0;
      const adjacent = b.next(i, side);
      if (!allowed(adjacent, side) || !allowed(b.next(adjacent, dir), dir)) {
        a.walk = 0;
        return;
      }
      correction = Math.sign(offset) * TILE - offset;
    }
    const shift = Math.sign(correction) * Math.min(step, Math.abs(correction));
    if (!shift) {
      a.walk = 0;
      return;
    }
    const side = dx ? (shift < 0 ? 1 : 3) : shift < 0 ? 2 : 0;
    if (!fits(a.x + (dx ? 0 : shift), a.y + (dx ? shift : 0), side)) {
      a.walk = 0;
      return;
    }
    a[cross] += shift;
    a.walk += STEP;
  }
  place() {
    const i = this.index(this.player);
    if (
      this.opening ||
      this.status !== "playing" ||
      this.player.busy > this.now ||
      this.spells.blocked(this.player, "CanUseBombKey") ||
      !this.available ||
      this.bombs.has(i)
    )
      return false;
    this.spent++;
    this.resumeElapsed = 0;
    this.bombs.set(i, {
      index: i,
      due: this.now + cfg.fuseMs,
      power: this.damagePower,
    });
    for (const enemy of this.enemies) {
      if (enemy.mind.battle || enemy.mind.path.includes(i)) {
        enemy.mind.path = [];
        enemy.target = -1;
        enemy.walk = 0;
      }
    }
    this.sound(cues.place);
    return true;
  }
  use(k: number) {
    if (
      this.opening ||
      this.status !== "playing" ||
      this.spells.blocked(this.player, "CanUseItemKey") ||
      !this.bag[k] ||
      this.cooldown[k] > this.now
    )
      return false;
    const p = this.player;
    const skill = this.battle.abilities[cfg.slots[k].icon];
    if (!skill || (skill.modifiers.Relive && p.hp)) return false;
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
    return true;
  }
  // 00606f28 / 005e5858 每条射线独立入格，不能用贴图方向去重。
  flame(i: number, pattern: number, power: number, origin = i) {
    const end = this.now + rules.blastMs;
    const list = this.flames.get(i) ?? [];
    list.push({
      pattern,
      power,
      end,
      origin,
      offset: 0,
      distance: this.board.distance(origin, i) * TILE,
    });
    this.flames.set(i, list);
    this.fires.set(i, end);
    this.patterns.set(i, this.mergePattern(list));
  }
  mergePattern(list: Flame[]) {
    let pattern = list[0].pattern;
    for (const f of list) {
      if (f.pattern === 1 || pattern === 1 || pattern % 2 !== f.pattern % 2)
        pattern = 1;
      else pattern = Math.min(pattern, f.pattern);
    }
    return pattern;
  }
  expire() {
    for (const [i, list] of this.flames) {
      for (const flame of list)
        flame.offset = advanceFlame(
          flame.offset,
          flame.distance,
          flame.end - this.now + STEP,
          STEP,
          (flame.pattern - 2) % 4,
        );
      if (list[0].end >= this.now) continue;
      const active = list.filter((f) => f.end >= this.now);
      if (active.length) {
        this.flames.set(i, active);
        this.patterns.set(i, this.mergePattern(active));
      } else {
        this.flames.delete(i);
        this.fires.delete(i);
        this.patterns.delete(i);
      }
    }
  }
  // 00607899 / 00607ddc 五点至少四点被覆盖，00607a23 只累加中心所在格，按 ushort 截取。
  blastDamage(a: Actor) {
    const list = this.flames.get(this.index(a));
    if (!list) return 0;
    let hits = 1;
    for (const dx of [-3, 3])
      for (const dy of [-3, 3]) {
        const i = this.board.at(
          Math.floor((a.x + dx) / TILE),
          Math.floor((a.y + dy) / TILE),
        );
        if (this.flames.has(i)) hits++;
      }
    if (hits < 4) return 0;
    const amount = list.reduce((sum, f) => sum + f.power, 0) & 0xffff;
    const defense =
      "data" in a
        ? (a as Enemy).data.Defense +
          (a.defenseUntil > this.now ? a.defenseBonus : 0)
        : 0;
    return Math.max(0, amount - defense);
  }
  detonate() {
    const queue = [...this.bombs.values()].filter((b) => b.due <= this.now);
    if (!queue.length) return;
    const broken = new Set<Piece>();
    const seen = new Set<number>();
    // 所有连锁射线按同一份占格计算，直到整批完成才移除糖泡。
    for (const bomb of queue) {
      if (seen.has(bomb.index)) continue;
      seen.add(bomb.index);
      this.blasts++;
      this.flame(bomb.index, 1, bomb.power);
      const center = this.board.covers[bomb.index]?.piece;
      if (center && center.life > 0) broken.add(center);
      for (let d = 0; d < 4; d++) {
        const ray: number[] = [];
        let i = bomb.index;
        for (let step = 0; step < this.range; step++) {
          if (!this.board.fireExit(i, d)) break;
          i = this.board.next(i, d);
          if (i < 0) break;
          const cover = this.board.covers[i];
          if (cover && !allows(cover.attr, d, true)) break;
          if (cover && cover.piece.life > 0) broken.add(cover.piece);
          const piece = this.board.cell(i)?.piece;
          if (piece?.dying) break;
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
          this.flame(
            cell,
            (j === ray.length - 1 ? 6 : 2) + d,
            bomb.power,
            bomb.index,
          ),
        );
      }
    }
    // 00606f28 → 005ae052 → 005ae064。每个爆心归还一个名额，
    // 与定时恢复共用计数，连锁重复命中同一颗只算一次。
    for (const i of seen) this.bombs.delete(i);
    this.spent = Math.max(0, this.spent - seen.size);
    this.sound(cues.explode);
    for (const a of [this.player, ...this.enemies])
      if (a.hp && a.hit <= this.now) this.damage(a, this.blastDamage(a));
    for (const piece of broken) this.breakPiece(piece);
  }
  breakPiece(piece: Piece) {
    if (piece.life > 0 && --piece.life === 0) {
      const index = piece.index;
      piece.dying = true;
      this.board.removeCover(piece);
      this.effects.push({ index, start: this.now, piece });
    }
  }
  // 005ef2cf / 005eee71 状态 2 完成后才解除占格并交付掉落。
  updateDestruction() {
    this.effects = this.effects.filter(({ piece, start, index }) => {
      if (this.now - start < DESTRUCTION_MS) return true;
      piece.dying = false;
      if (this.random() < rules.dropChance) {
        const slots = cfg.slots.flatMap((s, i) => (s.icon ? [i] : []));
        if (slots.length)
          this.items.push({
            index,
            slot: slots[Math.floor(this.random() * slots.length)],
          });
      }
      return false;
    });
  }
  enterCover(actor: Actor, from: number) {
    const i = this.index(actor);
    const piece = this.board.covers[i]?.piece;
    // 0060d431 分发事件 4，006142c5 重置特效并进入状态 5。
    if (
      piece &&
      entranceIds.has(piece.info.id) &&
      this.board.covers[from]?.piece !== piece
    )
      piece.enteredAt = this.now;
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
    a.hit =
      this.now +
      (a === this.player ? rules.invincibleMs : rules.npcInvincibleMs);
    if (!a.hp) this.sound(a === this.player ? cues.playerDeath : cues.npcDeath);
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
      this.damage(
        p,
        (e.data.Harm > 1 ? e.data.Harm : rules.contact) +
          (e.touchUntil > this.now ? e.touchBonus : 0),
      );
    if (e.stop > this.now || this.spells.isPreparing(e)) {
      e.walk = 0;
      return;
    }
    const midX = b.x(i) * TILE + 20,
      midY = b.y(i) * TILE + 20;
    // 005bb7f6 每次决策先验证目标和路径，失败时方向 9 表示原地停步。
    const chase = m.strategy === 4;
    const stop = () => {
      e.walk = 0;
      m.path = [];
      e.target = -1;
    };
    if ((chase && (!inside(t) || !this.clear(t, 4))) || !m.strategy) {
      stop();
      return;
    }
    const step =
      (this.speed(e, rules.npcBaseSpeed + e.data.Speed * rules.speedPerPoint) *
        STEP) /
      1000;
    if (chase && t === i) {
      m.path = [];
      const axis = e.x !== midX ? "x" : "y",
        delta = (axis === "x" ? midX : midY) - e[axis];
      if (delta) {
        e[axis] += Math.sign(delta) * Math.min(Math.abs(delta), step);
        e.dir = axis === "x" ? (delta > 0 ? 0 : 2) : delta > 0 ? 3 : 1;
        e.walk += STEP;
      } else e.walk = 0;
      return;
    }
    if (m.path[0] === i) m.path.shift();
    if ((chase && e.target !== t) || m.path.some((j) => this.bombs.has(j)))
      m.path = [];
    if (!m.path.length) {
      if (this.now < e.thinkAt) {
        e.walk = 0;
        return;
      }
      e.target = chase ? t : wander(b, i, Math.floor(this.random() * 0x8000));
      if (inside(e.target) && this.clear(e.target, 4))
        m.path = route(b, i, e.target, (j, d) => inside(j) && this.clear(j, d));
    }
    const next = m.path[0];
    if (next === undefined || b.distance(i, next) !== 1) {
      stop();
      return;
    }
    const dx = b.x(next) - b.x(i),
      dy = b.y(next) - b.y(i);
    const dir = dx ? (dx > 0 ? 0 : 2) : dy > 0 ? 3 : 1;
    // 005bb1e1 / 005bb9f1 进入相邻格即耗尽单步路径。追踪转弯先走完当前轴。
    const cross = dx ? "y" : "x",
      mid = dx ? midY : midX;
    const delta = mid - e[cross];
    const side = dx ? (delta > 0 ? 1 : 3) : delta > 0 ? 2 : 0;
    const align =
      chase ||
      b.covers[i] ||
      b.covers[next] ||
      (Math.abs(delta) > 1 && !this.clear(b.next(next, side), dir));
    if (delta && align) {
      e[cross] += Math.sign(delta) * Math.min(Math.abs(delta), step);
      e.dir = dx ? (delta > 0 ? 3 : 1) : delta > 0 ? 0 : 2;
    } else {
      e.dir = dir;
      e.x += dx * step;
      e.y += dy * step;
    }
    e.walk += STEP;
  }
  tick(dir = -1) {
    if (this.status !== "playing") return;
    if (this.opening) {
      if (this.introMs + STEP > START_MS) this.begin();
      else this.introMs += STEP;
      return;
    }
    this.now += STEP;
    if (this.spent) {
      if (this.resumeElapsed > this.resumeMs) {
        this.spent--;
        this.resumeElapsed = 0;
      }
      this.resumeElapsed += STEP;
    }
    this.updateDestruction();
    const previous = this.index(this.player);
    this.move(dir);
    this.enterCover(this.player, previous);
    this.expire();
    // 飞行技能命中的糖泡与本帧自然到期的糖泡共用一次连锁和伤害结算。
    this.spells.updateFlights();
    this.detonate();
    const at = this.index(this.player);
    this.items = this.items.filter((item) => {
      if (at !== item.index) return true;
      this.bag[item.slot]++;
      this.message(cfg.slots[item.slot].name + " +1");
      return false;
    });
    for (const e of this.enemies) {
      if (e.hp > 0) {
        const previous = this.index(e);
        this.updateEnemy(e);
        this.enterCover(e, previous);
      }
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
