import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function mapMusic(root, map) {
  const { music } = JSON.parse(
    readFileSync(resolve(root, "level", map), "utf8"),
  );
  if (!music) throw Error("地图缺少配乐 " + map);
  return music;
}
