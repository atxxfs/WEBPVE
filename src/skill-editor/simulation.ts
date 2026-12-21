import { buildBattle } from "../battle.ts";
import { Game, STEP } from "../game.ts";
import { Board, TILE } from "../map.ts";
import type { Stats } from "../session.ts";
import type { Ability, Spawn } from "../skills.ts";
import type { Catalog, Skill } from "./model.ts";

export const columns = 15,
  rows = 11;
const row = Math.floor(rows / 2);
const source: Spawn = {
  NPCID: 1,
  serial: 1,
  NickName: "NPC",
  ImageID: 0,
  HP: Infinity,
  Harm: 0,
  BornRow: row,
  BornCol: 5,
  Speed: 0,
  View: 0,
  MoveStrategy: 0,
  Defense: 0,
  bounds: { BeginCol: 0, EndCol: columns, BeginRow: 0, EndRow: rows },
  skills: [],
};
const scene = {
  code: 0,
  info: { LevelCol: 0, LevelRow: 0, NextMapIndex: 0 },
  actors: [source],
  fields: [{ ox: 0, oy: 0, w: columns, h: rows }],
};
export type Options = {
  caster: "npc" | "player";
  target: "auto" | "self" | "other";
  cooldown: boolean;
};

export function arena(
  skills: Skill[],
  intervals: Catalog["intervals"],
  levels: Stats[],
) {
  const board = new Board(
    {
      width: columns,
      height: rows,
      size: columns * rows,
      music: "",
      battle: null,
      seats: 1,
      layers: [[], [], []],
      breakables: [],
      spawns: [row * columns + 9],
    },
    new Map(),
  );
  const battle = buildBattle(
    "预览",
    scene,
    skills.map((s) => ({ icon: s.id })),
    { items: skills, intervals },
    levels,
  );
  const game = new Game(board, battle);
  game.begin();
  game.player.hp = game.player.max = Infinity;
  game.player.image = 1;
  game.enemies[0].dir = 0;
  // 场地外的格子不会命中。裁剪副本，避免超大半径拖慢绘制。
  for (const skill of Object.values(battle.abilities)) {
    skill.prepare = {
      ...skill.prepare,
      HintFactor: Math.min(columns, skill.prepare.HintFactor),
    };
    skill.trigger = {
      ...skill.trigger,
      AffectFactor: Math.min(columns, skill.trigger.AffectFactor),
    };
  }
  return game;
}

function aim(skill: Ability, mode: Options["target"]) {
  if (mode !== "auto") return mode === "other";
  const t = skill.trigger;
  return (
    !!skill.trap.AffectTime ||
    ([2, 4, 5].includes(t.PropAffectObject) &&
      ![1, 2].includes(t.PropAffectShap))
  );
}

// 快速循环立即展示首轮。表内模式从 InitialInterval 开始，准备结束后再计算 Tier 的冷却。
export class Playback {
  game: Game;
  options: Options;
  schedule: { skill: Ability; next: number; last: number }[];
  constructor(game: Game, options: Options) {
    this.game = game;
    this.options = options;
    this.schedule = Object.values(game.battle.abilities).map((skill) => ({
      skill,
      last: 0,
      next: options.cooldown ? skill.initial : 0,
    }));
  }
  castDue() {
    const g = this.game,
      npc = g.enemies[0];
    const [caster, other] =
      this.options.caster === "npc" ? [npc, g.player] : [g.player, npc];
    for (const entry of this.schedule) {
      if (this.options.cooldown && g.spells.isPreparing(caster)) {
        entry.next = Math.max(entry.next, caster.busy);
        continue;
      }
      if (g.now < entry.next) continue;
      const s = entry.skill;
      const targeted = aim(s, this.options.target);
      const index = g.index(targeted ? other : caster);
      g.spells.cast(caster, s, index, targeted);
      const flight = s.move?.MoveSpeed
        ? (1000 *
            TILE *
            (targeted
              ? g.board.distance(g.index(caster), index)
              : Math.min(columns, s.move.MaxMoveDistance))) /
          s.move.MoveSpeed
        : 0;
      const active = Math.max(
        s.trigger.Delay + 1200,
        Math.min(s.trigger.AffectTime, 8000),
        2500,
      );
      entry.last = g.now;
      entry.next =
        g.now +
        s.prepare.PrepareTime +
        (this.options.cooldown ? s.interval : flight + active + 500);
      if (this.options.cooldown) {
        for (const sibling of this.schedule) {
          if (sibling.skill.tier === s.tier)
            sibling.next = Math.max(sibling.next, entry.next);
          else sibling.next = Math.max(sibling.next, caster.busy);
        }
      }
    }
  }
  step(dir = -1) {
    const g = this.game;
    g.now += STEP;
    g.move(dir);
    g.spells.update();
    this.castDue();
    g.boundaryAt = -Infinity;
  }
}
