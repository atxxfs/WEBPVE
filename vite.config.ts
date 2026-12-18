import { readdirSync, readFileSync } from "node:fs";

import { defineConfig } from "vite";

import { levelDir } from "./src/config.ts";

const magic = readdirSync("public/object/magic")
  .filter((f) => /^magic\d+\.json$/i.test(f))
  .map((f) => f.slice(0, -5));
const effects = readdirSync("public/effect")
  .filter((f) => /\.json$/i.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
export default defineConfig({
  // Relative URLs so the build works from any folder, e.g. GitHub Pages
  base: "./",
  define: { __EDITOR_FILES__: JSON.stringify({ magic, effects }) },
  build: {
    copyPublicDir: false,
    rolldownOptions: { input: ["index.html", "eff_editor.html"] },
  },
  plugins: [
    {
      name: "webpve-level",
      apply: "build",
      generateBundle() {
        const manifest = JSON.parse(
          readFileSync("public/" + levelDir + "frames.json", "utf8"),
        );
        for (const fileName of new Set([
          ...magic.flatMap((name) => [
            "object/magic/" + name + ".json",
            "object/magic/" + name + ".png",
          ]),
          ...effects.map((file) => "effect/" + file),
          levelDir + "frames.json",
          levelDir + "altas.png",
          "level/" + manifest.map,
          "object/mapElem/mapElem.json",
          ...Object.values<string>(manifest.sounds.files),
        ])) {
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync("public/" + fileName),
          });
        }
      },
    },
  ],
  server: {
    port: 8080,
    open: false,
  },
});
