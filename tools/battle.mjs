import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function json(file) {
  return JSON.parse(readFileSync(resolve("public/config", file), "utf8"));
}

function ids(value) {
  return value
    ? String(value).split(",").map(Number).filter(Number.isInteger)
    : [];
}

export function loadBattle(filename, slots = []) {
  const { battle } = JSON.parse(
    readFileSync(resolve("public/level", filename), "utf8"),
  );
  if (battle !== null && !/^[\w-]+\.json$/.test(battle))
    throw Error("无效的战场配置 " + battle);
  const scene = battle
    ? json(battle)
    : {
        code: 0,
        info: { LevelCol: 0, LevelRow: 0, NextMapIndex: 0 },
        fields: [],
        actors: [],
      };
  const { items, intervals } = json("errorPPP.json");
  // 同编号的配置按原始顺序取最后一项。
  const table = new Map(items.map((item) => [item.id, item]));
  const used = new Set(slots.map((s) => s.icon));
  for (const actor of scene.actors)
    for (const skill of actor.skills) used.add(skill.id);
  const abilities = {};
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
  return { ...scene, abilities, levels: json("pvedata.json") };
}
