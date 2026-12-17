import { readFileSync } from "node:fs";

import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  // Relative URLs so the build works from any folder, e.g. GitHub Pages
  base: "./",
  // 只发布关卡和编辑器清单中的文件，避免复制整份 object.pkg 和编译期配置。
  build: {
    copyPublicDir: false,
    rolldownOptions: { input: ["index.html", "eff_editor.html"] },
  },
  plugins: [
    {
      name: "webpve-level",
      apply: "build",
      generateBundle() {
        const magic = JSON.parse(
          readFileSync("public/atlas/magic/default.json", "utf8"),
        );
        const manifest = JSON.parse(
          readFileSync("public/cache/frames.json", "utf8"),
        );
        for (const fileName of new Set([
          "atlas/magic/default.json",
          "atlas/magic/default.png",
          ...magic.effects.map((file: string) => "effect/" + file),
          "cache/frames.json",
          "cache/atlas.png",
          "level/" + manifest.map,
          "object/mapElem/mapElem.prop",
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
