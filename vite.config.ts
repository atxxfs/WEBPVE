import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineConfig } from "vite";

const files = (dir: string) => readdirSync("public/" + dir);
const objects = new Set(
  readdirSync("public/object", { recursive: true, encoding: "utf8" }).map((f) =>
    f.replaceAll("\\", "/"),
  ),
);
const sheets = [...objects]
  .filter((f) => f.endsWith(".png") && objects.has(f.slice(0, -4) + ".json"))
  .map((f) => f.slice(0, -4));
const magic = sheets
  .filter((f) => /^magic\/magic\d+$/i.test(f))
  .map((f) => f.slice(6));
const effects = files("effect")
  .filter((f) => /\.json$/i.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const images = files("object/player")
  .filter((f) => /^player\d+\.json$/.test(f))
  .filter((f) => {
    const r = JSON.parse(readFileSync("public/object/player/" + f, "utf8"));
    return ["stand", "walk"].every((action) =>
      ["cloth", "body"].some((k) =>
        objects.has(k + "/" + k + r[action]?.[k] + "_" + action + ".png"),
      ),
    );
  })
  .map((f) => Number(f.slice(6, -5)))
  .sort((a, b) => a - b);
const maps = files("level")
  .filter((f) => /^pve\d+_\d+\.json$/i.test(f))
  .sort();
const audio = ["sound", "music"].flatMap((dir) =>
  files(dir).map((f) => dir + "/" + f),
);
export default defineConfig({
  base: "./",
  define: {
    __LEVEL_FILES__: JSON.stringify(
      files("level")
        .filter((f) => /\.json$/i.test(f))
        .sort(),
    ),
    __EDITOR_FILES__: JSON.stringify({ magic, effects }),
    __GAME_FILES__: JSON.stringify({ maps, images, effects, audio, sheets }),
  },
  build: {
    copyPublicDir: false,
    rolldownOptions: {
      input: [
        "index.html",
        "eff_editor.html",
        "skill_editor.html",
        "level_editor.html",
      ],
    },
  },
  plugins: [
    {
      name: "webpve-resources",
      apply: "build",
      writeBundle({ dir = "dist" }) {
        for (const folder of [
          "object",
          "music",
          "sound",
          "level",
          "effect",
          "avatareffect",
        ])
          cpSync("public/" + folder, join(dir, folder), { recursive: true });
        for (const f of files("config").filter((f) => f.endsWith(".json")))
          cpSync("public/config/" + f, join(dir, "config", f));
      },
    },
  ],
  server: { port: 8080, open: false },
});
