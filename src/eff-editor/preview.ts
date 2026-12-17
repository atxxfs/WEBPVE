import {
  Application,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
} from "pixi.js";

import { sampleTrack, type Track } from "../effect.ts";
import type { Library, Rect } from "./model.ts";

export const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export const input = (id: string) => byId<HTMLInputElement>(id);

export async function preview(library: Library) {
  const stage = byId("stage");
  const app = new Application();
  const image = new Image();
  image.src = "./atlas/magic/default.png";
  await Promise.all([
    image.decode(),
    app.init({
      resizeTo: stage,
      background: input("bg").value,
      autoDensity: true,
      resolution: Math.min(2, devicePixelRatio),
      preference: "webgl",
    }),
  ]);
  stage.prepend(app.canvas);
  // Composite additive sprites over an opaque surface, including the grid.
  const grid = app.stage.addChild(new Graphics());
  const world = app.stage.addChild(new Container());
  let layout = "";
  function drawGrid(cx: number, cy: number) {
    const { width, height } = app.screen;
    const next = [width, height, cx, cy].join();
    if (next === layout) return;
    layout = next;
    grid.clear();
    for (let x = cx % 32; x < width; x += 32) grid.rect(x, 0, 1, height);
    for (let y = cy % 32; y < height; y += 32) grid.rect(0, y, width, 1);
    grid.fill({ color: 0xaca8ff, alpha: 0.05 });
    for (let x = 0; x < width; x += 8) grid.rect(x, cy, 4, 1);
    for (let y = 0; y < height; y += 8) grid.rect(cx, y, 1, 4);
    grid.fill({ color: 0x8b87b6, alpha: 0.28 });
  }
  const source = Texture.from(image).source;
  const textures = new Map<Rect, Texture>();
  const sprites: Sprite[] = [];
  function thumbnail(id: number, size: number) {
    const rect = library.frames[id]?.[0];
    if (!rect) {
      const fallback = document.createElement("span");
      fallback.className = "thumb";
      fallback.textContent = id ? "?" : "◇";
      return fallback;
    }
    const canvas = document.createElement("canvas");
    canvas.className = "thumb";
    canvas.width = canvas.height = size * 2;
    const [x, y, w, h] = rect;
    const s = (canvas.width - 10) / Math.max(w, h);
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        x,
        y,
        w,
        h,
        (canvas.width - w * s) / 2,
        (canvas.height - h * s) / 2,
        w * s,
        h * s,
      );
    if (w === 1 && h === 1) canvas.title = "首帧为空";
    return canvas;
  }
  let zoom = 2,
    panX = 0,
    panY = 0;
  function setZoom(value: number) {
    zoom = Math.min(8, Math.max(0.125, value));
    byId("zoom").textContent = Math.round(zoom * 100) + "%";
  }
  function fit(tracks: Track[]) {
    let left = 0,
      top = 0,
      right = 0,
      bottom = 0;
    for (const [[id], keys] of tracks) {
      const frames = library.frames[id];
      if (!frames) continue;
      for (const [, [[x, y], [sx, sy], angle]] of keys) {
        const a = (angle * Math.PI) / 180,
          c = Math.cos(a),
          s = Math.sin(a);
        for (const [, , w, h, dx, dy] of frames) {
          for (const u of [dx * sx, (dx + w) * sx])
            for (const v of [dy * sy, (dy + h) * sy]) {
              const px = x + c * u - s * v,
                py = y + s * u + c * v;
              left = Math.min(left, px);
              right = Math.max(right, px);
              top = Math.min(top, py);
              bottom = Math.max(bottom, py);
            }
        }
      }
    }
    setZoom(
      Math.min(
        4,
        (0.8 * stage.clientWidth) / (right - left || 1),
        (0.8 * stage.clientHeight) / (bottom - top || 1),
      ),
    );
    panX = -(left + right) / 2;
    panY = -(top + bottom) / 2;
  }
  byId("in").onclick = () => setZoom(zoom * 1.25);
  byId("out").onclick = () => setZoom(zoom / 1.25);
  byId("zoom").onclick = () => {
    panX = panY = 0;
    setZoom(1);
  };
  app.canvas.onwheel = (e) => {
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  };
  app.canvas.onpointerdown = (e) => app.canvas.setPointerCapture(e.pointerId);
  app.canvas.onpointermove = (e) => {
    if (app.canvas.hasPointerCapture(e.pointerId)) {
      panX += e.movementX / zoom;
      panY += e.movementY / zoom;
    }
  };
  byId("toggleGrid").onclick = () => {
    grid.visible = !grid.visible;
    byId("toggleGrid").setAttribute("aria-pressed", String(grid.visible));
  };
  input("bg").oninput = () =>
    (app.renderer.background.color = input("bg").value);

  function draw(
    tracks: Track[],
    hidden: Set<Track>,
    time: number,
    playing: boolean,
  ) {
    const cx = Math.round(app.screen.width / 2 + panX * zoom),
      cy = Math.round(app.screen.height / 2 + panY * zoom);
    world.position.set(cx, cy);
    world.scale.set(zoom);
    drawGrid(cx, cy);
    let used = 0;
    tracks.forEach((track, index) => {
      const [[id, [, first, interval, depth], [blend]], keys] = track;
      const start = keys[0][0],
        end = keys[keys.length - 1][0];
      const frames = library.frames[id];
      if (
        !frames ||
        hidden.has(track) ||
        time < start ||
        time > end ||
        (playing && time === end)
      )
        return;
      const sample = sampleTrack(keys, time);
      if (sample.alpha <= 0) return;
      const frameIndex = first + Math.floor((time - start) / interval);
      const rect = frames[frameIndex % frames.length];
      const [x, y, w, h, dx, dy] = rect;
      if (!textures.has(rect))
        textures.set(
          rect,
          new Texture({ source, frame: new Rectangle(x, y, w, h) }),
        );
      if (used === sprites.length) sprites.push(world.addChild(new Sprite()));
      const sprite = sprites[used++];
      sprite.visible = true;
      sprite.texture = textures.get(rect)!;
      sprite.pivot.set(-dx, -dy);
      sprite.position.set(Math.round(sample.x), Math.round(sample.y));
      sprite.rotation = sample.rotation;
      sprite.scale.set(sample.sx, sample.sy);
      sprite.alpha = Math.min(1, sample.alpha);
      sprite.tint = sample.tint;
      sprite.zIndex = -depth + index * 0.001;
      sprite.blendMode = blend === 1 ? "add" : "normal";
    });
    for (let i = used; i < sprites.length; i++) sprites[i].visible = false;
  }
  return { draw, thumbnail, fit, ticker: app.ticker };
}
