import type { Stats } from "./session.ts";
import type { Ability, Battle } from "./skills.ts";
export type Scene = Omit<Battle, "abilities" | "levels">;
export type Items = {
  items: {
    id: number;
    Name: string;
    Description: string | 0;
    Tier: number;
    PickedUpState: { InitialInterval: number };
    PrepareState: Ability["prepare"];
    TriggerState: Ability["trigger"];
    MoveState?: Ability["move"];
    TrapState?: Ability["trap"];
    modifiers?: Record<string, string | number>;
  }[];
  intervals: Record<number, number>;
};
function ids(value?: string | number) {
  return value
    ? String(value).split(",").map(Number).filter(Number.isInteger)
    : [];
}

export function buildBattle(
  filename: string,
  source: Scene | null,
  slots: { icon: number }[],
  { items, intervals }: Items,
  levels: Stats[],
): Battle {
  const scene = source ?? {
    code: 0,
    info: { LevelCol: 0, LevelRow: 0, NextMapIndex: 0 },
    fields: [],
    actors: [],
  };

  // 005ea2f6 顺序查找并在首次匹配时返回，21090 对应狂暴。
  const table = new Map<number, Items["items"][number]>();
  for (const item of items) if (!table.has(item.id)) table.set(item.id, item);
  const used = new Set(slots.map((s) => s.icon).filter(Boolean));
  for (const actor of scene.actors)
    for (const skill of actor.skills) used.add(skill.id);
  const abilities: Record<number, Ability> = {};
  for (const id of used) {
    const item = table.get(id);
    if (!item) {
      if (slots.some((s) => s.icon === id))
        throw Error("config/errorPPP.json 缺少道具 " + id);
      console.warn(
        filename + " 缺少技能 " + id + "，保留 NPC 配置并跳过该技能",
      );
      continue;
    }
    abilities[id] = {
      id,
      name: item.Name,
      tier: item.Tier,
      interval: intervals[item.Tier],
      initial: item.PickedUpState.InitialInterval || 0,
      prepare: item.PrepareState,
      trap: item.TrapState ?? {},
      trigger: item.TriggerState,
      move: item.MoveState,
      unchain: ids(item.modifiers?.UnchainProps),
      immunity: ids(item.modifiers?.ImmunityProps),
      modifiers: Object.fromEntries(
        Object.entries(item.modifiers ?? {})
          .filter(([, v]) => typeof v === "number" || /^[+-]?\d+$/.test(v))
          .map(([key, v]) => [key, Number(v)]),
      ),
    };
  }
  return { ...scene, abilities, levels };
}
