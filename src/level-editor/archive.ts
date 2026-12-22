import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

import { openDraft, validate, type Draft, type Types } from "./model.ts";
export const validName = (s: string) => /^[a-zA-Z0-9_]+$/.test(s);
export function saveZip(
  name: string,
  d: Draft,
  types: Types,
  images: number[],
) {
  if (!validName(name)) throw Error("文件名仅允许字母、数字和下划线");
  validate(d, types, images);
  const battle = "battlefield_" + name + ".json";
  return zipSync({
    ["level/" + name + ".json"]: strToU8(
      JSON.stringify({ ...d.level, battle }),
    ),
    ["config/" + battle]: strToU8(JSON.stringify(d.scene, null, 2)),
  });
}
export function loadZip(bytes: Uint8Array, types: Types, images: number[]) {
  let size = 0;
  const data = unzipSync(bytes, {
    filter: (f) => {
      if (!/^(level|config)\/[\w-]+\.json$/.test(f.name)) return false;
      size += f.originalSize;
      if (size > 16 * 1024 * 1024) throw Error("地图文件过大");
      return true;
    },
  });
  const maps = Object.keys(data).filter((k) => k.startsWith("level/"));
  if (maps.length !== 1) throw Error("ZIP 中的 level 目录应有一张地图");
  const name = maps[0].slice(6, -5);
  if (!validName(name)) throw Error("文件名仅允许字母、数字和下划线");
  const level = JSON.parse(strFromU8(data[maps[0]]));
  const config = data["config/" + level.battle];
  if (!config) throw Error("ZIP 中找不到地图绑定的战场配置");
  return {
    name,
    ...openDraft(level, JSON.parse(strFromU8(config)), types, images, true),
  };
}
