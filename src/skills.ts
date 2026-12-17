import { config } from "./config.ts";
import type { Actor, Enemy, Game } from "./game.ts";
import { canCast } from "./npc.ts";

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
interface Ability {
  id: number;
  interval: number;
  initial: number;
  prepare: {
    SoundRes: Anim;
    PrepareAnim: Anim;
    PrepareTime: number;
    OffsetX: number;
    OffsetY: number;
    HintAinm: Anim;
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
    AffectFactor: number;
    PropAffectObject: number;
  };
  modifiers: Record<string, number>;
}
export interface Battle {
  code: number;
  info: { LevelCol: number; LevelRow: number; NextMapIndex: number };
  actors: Spawn[];
  abilities: Record<number, Ability>;
  fields: { ox: number; oy: number; w: number; h: number }[];
  levels: { speed: number; level: number }[];
}

type Cast = { source: Actor; skill: Ability; index: number; due: number };
type Visual = {
  name: string;
  index: number;
  actor?: Actor;
  start: number;
  end: number;
  dx: number;
  dy: number;
};
type Trap = Cast & { effect?: Visual };
type Pulse = {
  target: Actor;
  amount: number;
  next: number;
  period: number;
  remaining: number;
};

export class Spells {
  game: Game;
  visuals: Visual[] = [];
  preparing: Cast[] = [];
  delayed: Cast[] = [];
  traps: Trap[] = [];
  pulses: Pulse[] = [];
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
    const v = { name, index, actor, start, end: start + duration, dx, dy };
    this.visuals.push(v);
    return v;
  }

  // 16/17 关使用形状 0，离线按方形半径计算。
  area(center: number, r: number) {
    const b = this.game.board,
      cells = [];
    for (let row = -r; row <= r; row++)
      for (let col = -r; col <= r; col++) {
        const i = b.at(b.x(center) + col, b.y(center) + row);
        if (i >= 0) cells.push(i);
      }
    return cells;
  }
  // FUN_005bbafa / 5bbeea / 5bc02e / 5bbb23，等优先级按表序，1/2 为玩家坐标。
  choose(e: Enemy) {
    const g = this.game;
    if (!e.mind.battle || e.busy > g.now) return;
    const s = e.data.skills.find((t) =>
      canCast(e.mind, e.hp, g.now, (e.ready.get(t.id) ?? 0) <= g.now, t),
    );
    if (!s) return;
    const skill = g.battle.abilities[s.id];
    e.ready.set(s.id, g.now + skill.interval);
    this.cast(
      e,
      skill,
      g.index(s.target === 1 || s.target === 2 ? g.player : e),
    );
  }
  cast(source: Actor, skill: Ability, index: number) {
    const g = this.game,
      p = skill.prepare,
      due = g.now + p.PrepareTime;
    if (p.SoundRes) g.sound(p.SoundRes);
    const c = { source, skill, index, due };
    if (!p.PrepareTime) {
      this.release(c);
      return;
    }
    source.busy = due;
    this.show(
      p.PrepareAnim,
      index,
      this.game.visualTime(p.PrepareAnim, p.PrepareTime),
      source,
      p.OffsetX,
      p.OffsetY,
    );
    if (p.HintAinm)
      for (const i of this.area(index, p.HintFactor))
        this.show(p.HintAinm, i, p.PrepareTime);
    this.preparing.push(c);
  }
  release(c: Cast) {
    const { source, skill, index } = c,
      t = skill.trap;
    if (t.AffectTime) {
      const effect = this.show(
        t.TrapEffect,
        index,
        t.AffectTime,
        undefined,
        t.OffsetX,
        t.OffsetY,
      );
      this.traps.push({ ...c, due: this.game.now + t.AffectTime, effect });
    } else this.fire(c, source);
  }
  fire(c: Cast, anchor: Actor) {
    const { index, skill } = c,
      t = skill.trigger;
    if (t.SceneSoundRes) this.game.sound(t.SceneSoundRes);
    this.show(
      t.FireAnim,
      index,
      this.game.visualTime(t.FireAnim, t.AffectTime),
      anchor,
      t.FireAnimOffsetX,
      t.FireAnimOffsetY,
    );
    if (t.GridsAnim)
      for (const i of this.area(index, t.AffectFactor))
        this.show(
          t.GridsAnim,
          i,
          this.game.visualTime(t.GridsAnim, t.AffectTime),
        );
    if (t.Delay) this.delayed.push({ ...c, due: this.game.now + t.Delay });
    else this.hit(c);
  }
  hit(c: Cast) {
    const g = this.game,
      t = c.skill.trigger;
    if (t.PropAffectObject === 0) {
      this.apply(c.source, c.skill);
      return;
    }
    const b = g.board;
    const targets =
      t.PropAffectObject === 3
        ? c.source === g.player
          ? [g.player]
          : g.enemies
        : c.source === g.player
          ? g.enemies
          : [g.player];
    for (const a of targets) {
      const i = g.index(a);
      if (
        a.hp &&
        Math.max(
          Math.abs(b.x(i) - b.x(c.index)),
          Math.abs(b.y(i) - b.y(c.index)),
        ) <= t.AffectFactor
      )
        this.apply(a, c.skill);
    }
  }
  apply(a: Actor, skill: Ability) {
    const g = this.game,
      t = skill.trigger,
      m = skill.modifiers,
      end = g.now + t.AffectTime;
    if (a === g.player && t.PropAffectObject && g.shield > g.now) return;
    if (t.AffectSoundRes) g.sound(t.AffectSoundRes);
    this.show(
      t.AffectAnim,
      g.index(a),
      g.visualTime(t.AffectAnim, t.AffectTime),
      a,
      t.AffectAnimOffsetX,
      t.AffectAnimOffsetY,
    );
    if (m.HP > 0) a.hp = Math.min(a.max, a.hp + m.HP);
    if (m.HP < 0) {
      g.damage(a, -m.HP);
      if (t.AffectCount > 1) {
        const period = t.AffectTime / t.AffectCount;
        this.pulses.push({
          target: a,
          amount: -m.HP,
          period,
          next: g.now + period,
          remaining: t.AffectCount - 1,
        });
      }
    }
    if (m.Defence) {
      a.defenseBonus = m.Defence;
      a.defenseUntil = end;
    }
    if (m.TouchHarmValue) {
      a.touchBonus = m.TouchHarmValue;
      a.touchUntil = end;
    }
    if (m.CanUseMoveKey === 0) a.stop = end;
    if (m.IsReversalControl) a.reverse = end;
    if (m.SpeedDel < 0) {
      a.slow = end;
      a.penalty = m.SpeedDel * config.rules.speedPerPoint;
    }
    if (m.SpeedDel > 0) {
      a.haste = end;
      a.bonus = m.SpeedDel * config.rules.speedPerPoint;
    }
    if (m.SetCurPercentHP)
      a.hp = Math.max(1, Math.floor(a.hp * m.SetCurPercentHP));
    if (m.Invincible) g.shield = end;
    if (m.PVEBombPower) {
      g.power = end;
      g.powerBonus = m.PVEBombPower;
    }
    if (m.BombCountDel) {
      g.extra = end;
      g.extraCount = m.BombCountDel;
    }
  }
  update() {
    const g = this.game;
    this.preparing = this.preparing.filter((c) => {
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
      if (!p.target.hp) return false;
      if (p.next > g.now) return true;
      g.damage(p.target, p.amount);
      p.next += p.period;
      return --p.remaining > 0;
    });
    this.visuals = this.visuals.filter(
      (v) => v.end > g.now && (!v.actor || v.actor.hp),
    );
  }
}
