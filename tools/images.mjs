import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

import { PNG } from "pngjs";

export function imageLibrary(root) {
  const cache = new Map();
  function files(folder, prefix) {
    const key = resolve(root, "object", folder, prefix);
    if (cache.has(key)) return cache.get(key);
    if (!existsSync(key + ".json")) return [];
    const { frames } = JSON.parse(readFileSync(key + ".json", "utf8"));
    const atlas = PNG.sync.read(readFileSync(key + ".png"));
    const list = frames.map((rect, index) => {
      const [x, y, width, height, dx, dy] = rect;
      if (
        rect.length !== 6 ||
        !rect.every(Number.isSafeInteger) ||
        width < 1 ||
        height < 1 ||
        x < 0 ||
        y < 0 ||
        x + width > atlas.width ||
        y + height > atlas.height
      )
        throw Error("图集帧越界 " + key + " #" + index);
      const img = new PNG({ width, height });
      PNG.bitblt(atlas, img, x, y, width, height, 0, 0);
      return { img, dx, dy };
    });
    cache.set(key, list);
    return list;
  }
  return { files, cache };
}
