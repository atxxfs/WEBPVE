// v9 的元组和列表均转为 JSON 数组，保留完整轨道及关键帧。不执行配置文本。
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { readEffect } from "../src/effect.ts";

const dir = resolve("../../object/avatareffect/effect");
const out = resolve("public/avatareffect");
const data = new Map();
for (const file of readdirSync(dir).filter((f) => f.endsWith(".eff"))) {
  const source = readFileSync(resolve(dir, file), "utf8");
  const raw = JSON.parse(
    source
      .replaceAll("(", "[")
      .replaceAll(")", "]")
      .replace(/'(magic\d+|0)'/g, '"$1"')
      .replace(/,\s*\]/g, "]"),
  );
  for (const track of readEffect(raw).tracks) {
    const path = resolve("public/object/magic", track.name + ".json");
    const { frames } = JSON.parse(readFileSync(path, "utf8"));
    if (!frames.length || !readFileSync(path.replace(/\.json$/, ".png")).length)
      throw Error("缺少光效图像 " + path);
  }
  data.set(file.replace(/\.eff$/, ".json"), JSON.stringify(raw) + "\n");
}
mkdirSync(out, { recursive: true });
for (const [name, text] of data) writeFileSync(resolve(out, name), text);
console.log(data.size + " 个装饰光效已转换");
