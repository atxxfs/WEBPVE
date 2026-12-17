import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { cues } from "../src/cues.ts";

export function mapMusic(root, map) {
  const text = new TextDecoder("gbk").decode(
    readFileSync(resolve(root, "level/mapDesc.py")),
  );
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(
      /^\s*\(\s*\d+,\s*'pve'.*?'(pve\d+_\d+\.map)'\s*,\s*'[^']*'\s*,\s*'([\w-]+\.ogg)'/i,
    );
    if (m && m[1].toLowerCase() === map.toLowerCase()) return m[2];
  }
  throw Error("mapDesc.py 缺少音乐映射 " + map);
}
export function packSounds(root, map, battle) {
  const music = mapMusic(root, map),
    files = {};
  const needed = new Set(Object.values(cues));
  for (const { prepare, trigger } of Object.values(battle.abilities))
    for (const s of [
      prepare.SoundRes,
      trigger.SceneSoundRes,
      trigger.AffectSoundRes,
    ])
      if (s) needed.add(s);
  for (const [dir, names] of [
    ["music", [music, "PlayerWin.ogg", "PlayerLoss.ogg"]],
    ["sound", needed],
  ]) {
    const namesOnDisk = new Map(
      readdirSync(resolve(root, dir)).map((n) => [n.toLowerCase(), n]),
    );
    for (const name of names) {
      const key = name.toLowerCase();
      if (files[key]) continue;
      const src = namesOnDisk.get(key);
      if (!src) {
        console.warn("找不到音频，跳过 " + dir + "/" + name);
        continue;
      }
      files[key] = dir + "/" + src;
    }
  }
  return { music, files };
}
