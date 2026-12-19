import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildBattle } from "../src/battle.ts";

function json(file) {
  return JSON.parse(readFileSync(resolve("public/config", file), "utf8"));
}

export function loadBattle(filename, slots = []) {
  const { battle } = JSON.parse(
    readFileSync(resolve("public/level", filename), "utf8"),
  );
  if (battle !== null && !/^[\w-]+\.json$/.test(battle))
    throw Error("无效的战场配置 " + battle);
  return buildBattle(
    filename,
    battle ? json(battle) : null,
    slots,
    json("errorPPP.json"),
    json("pvedata.json"),
  );
}
