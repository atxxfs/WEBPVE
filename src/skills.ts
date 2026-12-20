import { config } from "./config.ts";
import { projectileNames } from "./effect.ts";
import type { Actor, Enemy, Game } from "./game.ts";
import { TILE, directions } from "./map.ts";
import { addEnmity, canCast } from "./npc.ts";
import type { Stats } from "./session.ts";

export interface Trigger {
  time: number;
  lower: number;
  upper: number;
  hp: number;
  hpLower: number;
  total: number;
  totalLower: number;
  enmity: number;
  enmityLower: number;
}
export interface Spawn {
  NPCID: number;
  serial: number;
  NickName: string;
  ImageID: number;
  HP: number;
  Harm: number;
  BornRow: number;
  BornCol: number;
  Speed: number;
  View: number;
  MoveStrategy: number;
  Defense: number;
  bounds: {
    BeginCol: number;
    EndCol: number;
    BeginRow: number;
    EndRow: number;
  };
  skills: (Trigger & { id: number; target: number })[];
}
type Anim = string | 0;
export interface Ability {
  name: string;
  id: number;
  tier: number;
  interval: number;
  initial: number;
  prepare: {
    SoundRes: Anim;
    PrepareAnim: Anim;
    PrepareTime: number;
    OffsetX: number;
    OffsetY: number;
    HintAinm: Anim;
    HintShape: number;
    HintFactor: number;
  };
  trap: {
    TrapEffect?: Anim;
    AffectTime?: number;
    OffsetX?: number;
    OffsetY?: number;
  };
  trigger: {
    AffectSoundRes: Anim;
    SceneSoundRes: Anim;
    AffectAnim: Anim;
    AffectAnimOffsetX: number;
    AffectAnimOffsetY: number;
    FireAnim: Anim;
    FireAnimOffsetX: number;
    FireAnimOffsetY: number;
    GridsAnim: Anim;
    Delay: number;
    AffectCount: number;
    AffectTime: number;
    PropAffectShap: number;
    AffectFactor: number;
    PropAffectObject: number;
  };
  unchain: number[];
  immunity: number[];
  move?: {
    AnimID: Anim;
    MaxMoveDistance: number;
    MoveSpeed: number;
    MoveType: number;
    IsIgniteBomb: number;
    HitPlayerPower: number;
    DestroyMapItemPower: number;
    SoundRes: Anim;
  };
  modifiers: Record<string, number>;
}
export interface Battle {
  code: number;
  info: { LevelCol: number; LevelRow: number; NextMapIndex: number };
  actors: Spawn[];
  abilities: Record<number, Ability>;
  fields: { ox: number; oy: number; w: number; h: number }[];
  levels: Stats[];
}

type Cast = {
  source: Actor;
  dir: number;
  targeted: boolean;
  skill: Ability;
  index: number;
  due: number;
  grids: number[];
};
type Flight = Cast & {
  start: number;
  fromX: number;
  fromY: number;
  dx: number;
  dy: number;
  x: number;
  y: number;
  name: Anim;
  victims: Set<Actor>;
  destroyed: Set<number>;
};
type Visual = {
  ground?: boolean;
  skillId?: number;
  preparing?: Actor;
  name: string;
  index: number;
  actor?: Actor;
  start: number;
  end: number;
  dx: number;
  dy: number;
};
type Trap = Cast & { effect?: Visual };
type Status = {
  target: Actor;
  skill: Ability;
  end: number;
  stacks: number;
};
type Pulse = {
  status: Status;
  next: number;
  period: number;
  remaining: number;
};

export class Spells {
  game: Game;
  visuals: Visual[] = [];
  preparing: Cast[] = [];
  delayed: (Cast & { targets: Actor[] })[] = [];
  traps: Trap[] = [];
  pulses: Pulse[] = [];
  flights: Flight[] = [];
  statuses: Status[] = [];
  active(a: Actor) {
    return this.statuses.filter((s) => s.target === a && s.end > this.game.now);
  }
  bonus(a: Actor, key: string) {
    return this.active(a).reduce(
      (sum, s) => sum + (s.skill.modifiers[key] ?? 0) * s.stacks,
      0,
    );
  }
  blocked(a: Actor, key: string) {
    return this.active(a).some((s) => s.skill.modifiers[key] === 0);
  }
  immune(a: Actor, id: number) {
    return this.active(a).some((s) => s.skill.immunity.includes(id));
  }
  // 005fa37a 对场上所有 NPC 分发仇恨改变。005fac56 / 005faca1 到期应用反值。
  enmity(delta: number) {
    if (delta)
      for (const e of this.game.enemies) if (e.hp) addEnmity(e.mind, delta);
  }
  remove(a: Actor, ids: number[]) {
    if (!ids.length) return;
    this.statuses = this.statuses.filter((s) => {
      if (s.target !== a || !ids.includes(s.skill.id)) return true;
      this.enmity(-s.skill.modifiers.Enmity);
      return false;
    });
    this.pulses = this.pulses.filter(
      ({ status }) => status.target !== a || !ids.includes(status.skill.id),
    );
    this.visuals = this.visuals.filter(
      (v) => v.actor !== a || !ids.includes(v.skillId ?? -1),
    );
    this.delayed.forEach((c) => {
      if (ids.includes(c.skill.id))
        c.targets = c.targets.filter((v) => v !== a);
    });
    this.refresh(a);
  }
  refresh(a: Actor) {
    a.stop = a.reverse = a.haste = a.slow = a.defenseUntil = a.touchUntil = 0;
    a.specialAvatar = undefined;
    a.bonus = a.touchBonus = 0;
    for (const { skill, end, stacks } of this.active(a)) {
      const m = skill.modifiers;
      // 005fa37a 由 SpecialAvatarType 切换整套外观，解除时恢复原角色。
      if (m.SpecialAvatarType > 0) a.specialAvatar = m.SpecialAvatarType;
      if (m.CanUseMoveKey === 0) a.stop = Math.max(a.stop, end);
      if (m.IsReversalControl) a.reverse = Math.max(a.reverse, end);
      if (m.SpeedDel < 0) {
        a.slow = end;
        a.penalty = m.SpeedDel * config.rules.speedPerPoint;
      }
      if (m.SpeedDel > 0) {
        a.haste = Math.max(a.haste, end);
        a.bonus += m.SpeedDel * config.rules.speedPerPoint * stacks;
      }
      if (m.Defence) {
        a.defenseBonus = m.Defence;
        a.defenseUntil = end;
      }
      if (m.TouchHarmValue) {
        a.touchBonus += m.TouchHarmValue * stacks;
        a.touchUntil = Math.max(a.touchUntil, end);
      }
    }
  }
  constructor(game: Game) {
    this.game = game;
  }

  show(
    name: Anim | undefined,
    index: number,
    duration: number,
    actor?: Actor,
    dx = 0,
    dy = 0,
  ) {
    if (!name) return;
    const start = this.game.now;
    const v: Visual = {
      name,
      index,
      actor,
      start,
      end: start + duration,
      dx,
      dy,
    };
    this.visuals.push(v);
    return v;
  }

  // 005fc5c7：0 方形，1 从前一格向前，2 在前一格横扫，3 过中心横扫。
  area(center: number, r: number, shape = 0, dir = 0) {
    const b = this.game.board,
      cells: number[] = [],
      [dx, dy] = directions[dir];
    const add = (x: number, y: number) => {
      const i = b.at(b.x(center) + x, b.y(center) + y);
      if (i >= 0) cells.push(i);
    };
    if (shape === 1) {
      for (let n = 1; n <= r; n++) add(dx * n, dy * n);
    } else if (shape === 2 || shape === 3) {
      const offset = shape === 2 ? 1 : 0;
      for (let n = -r; n <= r; n++)
        add(dx * offset + dy * n, dy * offset + dx * n);
    } else {
      for (let row = -r; row <= r; row++)
        for (let col = -r; col <= r; col++) add(col, row);
    }
    return cells;
  }
  isPreparing(a: Actor) {
    return a.busy > this.game.now || this.preparing.some((c) => c.source === a);
  }
  // FUN_005bbafa / 5bbeea / 5bc02e / 5bbb23，等优先级按表序，1/2 为玩家坐标。
  choose(e: Enemy) {
    const g = this.game;
    if (!e.mind.battle || this.isPreparing(e)) return;
    const s = e.data.skills.find(
      (t) =>
        g.battle.abilities[t.id] &&
        canCast(
          e.mind,
          e.hp,
          g.introMs + g.now,
          (e.ready.get(t.id) ?? 0) <= g.now,
          t,
        ),
    );
    if (!s) return;
    const skill = g.battle.abilities[s.id];
    const targeted = s.target === 1 || s.target === 2;
    this.cast(e, skill, g.index(targeted ? g.player : e), targeted);
  }
  cast(
    source: Actor,
    skill: Ability,
    index: number,
    targeted = index !== this.game.index(source),
  ) {
    const g = this.game,
      p = skill.prepare,
      due = g.now + p.PrepareTime;
    // 005f842d 取施法者所在格，005f827b 对齐，定点技能仍保留独立目标。
    const cell = g.index(source);
    source.x = g.board.x(cell) * 40 + 20;
    source.y = g.board.y(cell) * 40 + 20;
    source.walk = 0;
    if (p.SoundRes) g.sound(p.SoundRes);
    // 005f84f4 在检查 HintAinm 之前就写好格子，005fad25 直接复用。
    // 005fa260 的 AffectFactor 只决定命中范围，与这批动画格子独立。
    const grids =
      p.HintAinm || skill.trigger.GridsAnim
        ? this.area(index, p.HintFactor, p.HintShape, source.dir)
        : [];
    const c = { source, dir: source.dir, targeted, skill, index, due, grids };
    if (!p.PrepareTime) {
      this.release(c);
      return;
    }
    source.busy = due;
    const first = this.visuals.length;
    this.show(
      p.PrepareAnim,
      index,
      this.game.visualTime(p.PrepareAnim, p.PrepareTime),
      source,
    );
    if (p.HintAinm)
      for (const i of grids) {
        const hint = this.show(p.HintAinm, i, p.PrepareTime);
        if (hint) hint.ground = true;
      }
    for (const v of this.visuals.slice(first)) v.preparing = source;
    this.preparing.push(c);
  }
  release(c: Cast) {
    const { source, skill, index } = c,
      t = skill.trap;
    // 005f8139 在准备完成时写入按 Tier、施法者索引的时间，005f7cc5 读取。
    const g = this.game;
    if ("ready" in source) {
      const e = source as Enemy;
      for (const { id } of e.data.skills) {
        if (g.battle.abilities[id]?.tier === skill.tier)
          e.ready.set(
            id,
            Math.max(e.ready.get(id) ?? 0, g.now + skill.interval),
          );
      }
    }
    if (t.AffectTime) {
      const effect = this.show(
        t.TrapEffect,
        index,
        t.AffectTime,
        undefined,
        t.OffsetX,
        t.OffsetY,
      );
      if (effect) effect.ground = true;
      this.traps.push({ ...c, due: this.game.now + t.AffectTime, effect });
    } else if (skill.move?.MoveSpeed && skill.move.MoveType === 0)
      this.launch(c);
    else this.fire(c, source);
  }
  // 005f913b 定点技能指向目标格中心，方向技能按最大射程延长。
  launch(c: Cast) {
    const g = this.game,
      b = g.board,
      m = c.skill.move!,
      a = c.source;
    const fromX = a.x,
      fromY = a.y;
    let dx = (b.x(c.index) + 0.5) * TILE - fromX;
    let dy = (b.y(c.index) + 0.5) * TILE - fromY;
    if (!c.targeted) {
      dx = directions[c.dir][0] * m.MaxMoveDistance * TILE;
      dy = directions[c.dir][1] * m.MaxMoveDistance * TILE;
    }
    const distance = Math.hypot(dx, dy);
    if (!distance) return this.fire(c, a);
    const dir =
      Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 3 : 1;
    const name = m.AnimID && projectileNames(m.AnimID)[dir];
    if (m.SoundRes) g.sound(m.SoundRes);
    this.flights.push({
      ...c,
      fromX,
      fromY,
      dx,
      dy,
      x: fromX,
      y: fromY,
      start: g.now,
      due: g.now + (distance * 1000) / m.MoveSpeed,
      name:
        name && !g.effectTimings[name] && g.effectTimings[m.AnimID]
          ? m.AnimID
          : name,
      victims: new Set(),
      destroyed: new Set(),
    });
  }
  updateFlights() {
    this.flights = this.flights.filter((f) => this.advanceFlight(f));
  }
  // 005f8c14 先判断到达，然后检测沿途人物、物体、糖泡。移动结束才进入 TriggerState。
  advanceFlight(f: Flight) {
    const g = this.game,
      b = g.board,
      m = f.skill.move!;
    const fraction = Math.min(1, (g.now - f.start) / (f.due - f.start));
    f.x = f.fromX + fraction * f.dx;
    f.y = f.fromY + fraction * f.dy;
    const i = b.at(Math.floor(f.x / TILE), Math.floor(f.y / TILE));
    if (i < 0) return false;
    let done = fraction === 1;
    if (!done && m.HitPlayerPower) {
      for (const a of [g.player, ...g.enemies]) {
        if (
          a !== f.source &&
          a.hp &&
          g.index(a) === i &&
          !this.immune(a, f.skill.id)
        ) {
          f.victims.add(a);
          if (f.victims.size >= m.HitPlayerPower) {
            done = true;
            break;
          }
        }
      }
    }
    const piece = b.cell(i)?.piece;
    if (
      !done &&
      m.DestroyMapItemPower &&
      piece &&
      piece.life > 0 &&
      !f.destroyed.has(piece.index)
    ) {
      f.destroyed.add(piece.index);
      g.breakPiece(piece);
      done = f.destroyed.size >= m.DestroyMapItemPower;
    }
    // 005f8f25 只缩短仍在计时的糖泡引信。终止飞行后仍需触发技能。
    if (!done && m.IsIgniteBomb) {
      const bomb = g.bombs.get(i);
      if (bomb) {
        bomb.due = Math.min(bomb.due, g.now);
        done = true;
      }
    }
    if (!done) return true;
    this.fire({ ...f, index: i }, f.source, f.victims);
    return false;
  }
  fire(c: Cast, anchor: Actor, crossed = new Set<Actor>()) {
    const { index, skill } = c,
      t = skill.trigger;
    if (t.SceneSoundRes) this.game.sound(t.SceneSoundRes);
    this.show(
      t.FireAnim,
      index,
      this.game.visualTime(t.FireAnim, t.AffectTime),
      anchor,
    );
    if (t.GridsAnim)
      for (const i of c.grids)
        this.show(
          t.GridsAnim,
          i,
          this.game.visualTime(t.GridsAnim, t.AffectTime),
        );
    // 005f96cd / 005f9dc9 在触发时锁定名单，005f95bb 等待 Delay 后按名单生效。
    const g = this.game,
      friends = c.source === g.player ? [g.player] : g.enemies,
      foes = c.source === g.player ? g.enemies : [g.player];
    const candidates =
      t.PropAffectObject === 5
        ? [...friends, ...foes]
        : [1, 3].includes(t.PropAffectObject)
          ? friends
          : foes;
    const cells = new Set(
      this.area(index, t.AffectFactor, t.PropAffectShap, c.dir),
    );
    let targets =
      t.PropAffectObject === 0
        ? [c.source]
        : candidates.filter(
            (a) =>
              a.hp &&
              !this.immune(a, skill.id) &&
              (crossed.has(a) || cells.has(g.index(a))),
          );
    // 005f9dc9 对单体类型排除自己，按与释放者的曼哈顿距离选取目标。
    if (t.PropAffectObject === 1 || t.PropAffectObject === 2) {
      const origin = g.index(c.source);
      const distance = (v: Actor) => g.board.distance(origin, g.index(v));
      targets = targets
        .filter((v) => v !== c.source)
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, 1);
    }
    for (const a of targets) {
      if (t.AffectAnim) {
        if (skill.modifiers.SpeedDel < 0)
          this.visuals = this.visuals.filter(
            (v) => v.actor !== a || v.name !== t.AffectAnim,
          );
        const visual = this.show(
          t.AffectAnim,
          g.index(a),
          g.visualTime(t.AffectAnim, t.AffectTime),
          a,
        );
        if (visual) visual.skillId = skill.id;
      }
    }
    const event = { ...c, targets, due: g.now + t.Delay };
    if (t.Delay) this.delayed.push(event);
    else this.hit(event);
  }
  hit(c: Cast & { targets: Actor[] }) {
    const g = this.game,
      t = c.skill.trigger;
    const live = c.targets.filter(
      (a) =>
        a.hp &&
        !this.immune(a, c.skill.id) &&
        !(a === g.player && t.PropAffectObject && g.shield > g.now),
    );
    if (live.length && t.AffectSoundRes) g.sound(t.AffectSoundRes);
    for (const a of live) this.apply(a, c.skill);
  }
  apply(a: Actor, skill: Ability) {
    const g = this.game,
      t = skill.trigger,
      m = skill.modifiers,
      end = g.now + Math.max(0, t.AffectTime - t.Delay);
    if (m.Relive && a.hp) return;
    this.remove(a, skill.unchain);
    if (m.SetTotalPercentHP)
      a.hp = Math.max(1, Math.floor(a.max * m.SetTotalPercentHP));
    if (m.HP > 0) a.hp = Math.min(a.max, a.hp + m.HP);
    if (m.HP < 0) g.damage(a, -m.HP);
    // 005a8f29 和 instructions.jsonl 005ba673 分别累加速度、接触伤害。
    // 005fab5c / 005faca1 在各次施法结束时撤回该次的所有增量。
    const old =
      m.PVEBombPower || m.TouchHarmValue
        ? undefined
        : this.statuses.find((s) => s.target === a && s.skill.id === skill.id);
    const status = old ?? { target: a, skill, end, stacks: 1 };
    if (old) old.end = end;
    else {
      this.statuses.push(status);
      this.enmity(m.Enmity);
    }
    // 005f96cd / 005f95bb 以 AffectTime / AffectCount 为周期，沿用首次锁定的目标。
    if (t.AffectCount > 1 && (m.HP < 0 || m.TouchHarmValue)) {
      const period = Math.floor(t.AffectTime / t.AffectCount);
      this.pulses.push({
        status,
        period,
        next: g.now + period,
        remaining: t.AffectCount - 1,
      });
    }
    this.refresh(a);
    if (m.SetCurPercentHP)
      a.hp = Math.max(1, Math.floor(a.hp * m.SetCurPercentHP));
    if (m.Invincible) g.shield = end;
  }
  update() {
    const g = this.game;
    const expired = new Set<Actor>();
    this.statuses = this.statuses.filter((s) => {
      if (s.end > g.now) return true;
      this.enmity(-s.skill.modifiers.Enmity);
      expired.add(s.target);
      return false;
    });
    for (const a of expired) this.refresh(a);
    this.preparing = this.preparing.filter((c) => {
      if (!c.source.hp || c.due <= g.now)
        this.visuals = this.visuals.filter((v) => v.preparing !== c.source);
      if (!c.source.hp) return false;
      if (c.due > g.now) return true;
      this.release(c);
      return false;
    });
    this.traps = this.traps.filter((c) => {
      if (c.due <= g.now) return false;
      const victims = c.source === g.player ? g.enemies : [g.player];
      const a = victims.find((v) => v.hp && g.index(v) === c.index);
      if (!a) return true;
      if (c.effect) c.effect.end = g.now;
      this.fire(c, a);
      return false;
    });
    this.delayed = this.delayed.filter((c) => {
      if (c.due > g.now) return true;
      this.hit(c);
      return false;
    });
    this.pulses = this.pulses.filter((p) => {
      const { target, skill } = p.status;
      if (!target.hp) return false;
      if (p.next > g.now) return true;
      if (skill.modifiers.HP < 0) g.damage(target, -skill.modifiers.HP);
      if (skill.modifiers.TouchHarmValue) {
        p.status.stacks++;
        this.refresh(target);
      }
      p.next += p.period;
      return --p.remaining > 0;
    });
    this.visuals = this.visuals.filter(
      (v) => v.end > g.now && (!v.actor || v.actor.hp),
    );
  }
}
