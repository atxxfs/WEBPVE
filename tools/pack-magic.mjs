import { mkdirSync, readdirSync, writeFileSync } from "node:fs";

import { PNG } from "pngjs";

import { imageLibrary } from "./images.mjs";

const out = "public/atlas/magic";
const { files, names } = imageLibrary("public");
const frames = {};
const sprites = [];
for (const path of names.sort()) {
  const match = /^object\/magic\/(magic(\d+))\.img$/.exec(path);
  if (!match) continue;
  const id = Number(match[2]);
  frames[id] = files("magic", match[1]).map(({ img, dx, dy }) => {
    const rect = [0, 0, img.width, img.height, dx, dy];
    sprites.push({ img, rect });
    return rect;
  });
}

// Pack tall frames first, leaving a pixel on either side for filtering.
const width = 4096;
let x = 1,
  y = 1,
  row = 0;
for (const { img, rect } of sprites.sort(
  (a, b) => b.img.height - a.img.height,
)) {
  if (img.width + 2 > width) throw Error("Magic 帧宽度超过图集限制");
  if (x + img.width + 1 > width) {
    x = 1;
    y += row + 2;
    row = 0;
  }
  rect[0] = x;
  rect[1] = y;
  x += img.width + 2;
  row = Math.max(row, img.height);
}
if (y + row + 1 > 4096) throw Error("Magic 图集高度超过 4096，请拆分图集");
const atlas = new PNG({ width, height: y + row + 1, fill: true });
for (const { img, rect } of sprites)
  PNG.bitblt(img, atlas, 0, 0, img.width, img.height, rect[0], rect[1]);

const effects = readdirSync("public/effect")
  .filter((f) => /\.eff$/i.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
mkdirSync(out, { recursive: true });
writeFileSync(
  out + "/default.png",
  PNG.sync.write(atlas, { deflateLevel: 4, filterType: 0 }),
);
writeFileSync(out + "/default.json", JSON.stringify({ effects, frames }));
console.log(
  "Magic",
  Object.keys(frames).length,
  "assets,",
  sprites.length,
  "frames,",
  width,
  "x",
  atlas.height,
  ",",
  effects.length,
  "effects",
);
