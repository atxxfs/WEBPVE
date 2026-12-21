import { Graphics } from "pixi.js";

import { GameAudio } from "../audio.ts";
import { icon } from "../eff-editor/icons.ts";
import { projectileNames } from "../effect.ts";
import { STEP } from "../game.ts";
import { TILE } from "../map.ts";
import { audio, effects, json, Resources, spellEffects } from "../resources.ts";
import type { Stats } from "../session.ts";
import { HEIGHT, View, WIDTH } from "../view.ts";
import type { Catalog, Skill } from "./model.ts";
import { arena, columns, Playback, rows, type Options } from "./simulation.ts";

const el = (id: string) => document.getElementById(id)!;
const select = (id: string) => el(id) as HTMLSelectElement;
const width = columns * TILE,
  height = rows * TILE;
const directions: Record<string, number> = {
  ArrowRight: 0,
  KeyD: 0,
  ArrowUp: 1,
  KeyW: 1,
  ArrowLeft: 2,
  KeyA: 2,
  ArrowDown: 3,
  KeyS: 3,
};
const soundFiles = Object.fromEntries(
  audio
    .filter((f) => f.startsWith("sound/"))
    .map((f) => [f.slice(6).toLowerCase(), f]),
);

function boardGrid() {
  const grid = new Graphics();
  grid.position.set((WIDTH - width) / 2, (HEIGHT - height) / 2);
  for (let x = 0; x <= width; x += TILE) grid.moveTo(x, 0).lineTo(x, height);
  for (let y = 0; y <= height; y += TILE) grid.moveTo(0, y).lineTo(width, y);
  grid.stroke({ width: 1, color: 0x363950, alpha: 0.68 });
  for (let x = 0; x <= width; x += TILE)
    for (let y = 0; y <= height; y += TILE) grid.circle(x, y, 1.25);
  grid.fill({ color: 0x484d69, alpha: 0.9 });
  return grid;
}

export class Preview {
  private view = new View();
  private audio = new GameAudio();
  private base = new Resources();
  private assets = new Resources();
  private loaded = "";
  private missing: string[] = [];
  private data: Catalog;
  private levels?: Stats[];
  private skills: Skill[] = [];
  private playback?: Playback;
  private held = new Set<string>();
  private paused = false;
  private unlocked = false;
  private enableAudio = () => {
    if (this.unlocked) return;
    this.unlocked = true;
    if (!this.paused) this.audio.unlock();
  };
  private generation = 0;
  private timer = 0;
  private last = 0;
  private elapsed = 0;
  private scale = 1;

  constructor(data: Catalog) {
    this.data = data;
  }
  async init() {
    window.addEventListener("pointerdown", this.enableAudio, { once: true });
    window.addEventListener("keydown", this.enableAudio, { once: true });
    const view = this.view,
      stage = el("stage"),
      grid = boardGrid();
    const [levels] = await Promise.all([
      json<Stats[]>("config/pvedata.json"),
      view.init(),
      this.base.loadPreviewPlayer().then(() => this.base.textures()),
      this.audio.load({ music: "", files: soundFiles }, () => {}),
    ]);
    view.avatar = this.base.avatar;
    view.app.renderer.background.color = 0x111420;
    view.app.stage.addChildAt(grid, 0);
    stage.prepend(view.app.canvas);
    new ResizeObserver(() => {
      const w = stage.clientWidth,
        h = stage.clientHeight;
      if (!w || !h) return;
      const scale = (this.scale = Math.max(
        0.3,
        Math.min((w - 32) / width, (h - 112) / height, 1.65),
      ));
      view.app.renderer.resize(w, h);
      view.app.stage.scale.set(scale);
      view.app.stage.position.set(
        (w - WIDTH * scale) / 2,
        (h - HEIGHT * scale) / 2,
      );
      this.draw();
    }).observe(stage);
    window.addEventListener("keydown", (e) => {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof Element &&
          e.target.closest("input,select,textarea"))
      )
        return;
      if (Object.hasOwn(directions, e.code)) {
        e.preventDefault();
        this.held.add(e.code);
      }
    });
    window.addEventListener("keyup", (e) => this.held.delete(e.code));
    window.addEventListener("blur", () => this.held.clear());
    el("audio").onclick = () => {
      this.audio.toggle();
      el("audio").setAttribute("aria-pressed", String(!this.audio.muted));
    };
    el("grid").onclick = () => {
      grid.visible = !grid.visible;
      el("grid").setAttribute("aria-pressed", String(grid.visible));
      this.draw();
    };
    for (const id of ["loop", "target", "caster"])
      select(id).onchange = () => this.restart(this.skills);
    el("home").onclick = () => this.restart(this.skills, true);
    el("play").onclick = () => this.pause(!this.paused);
    el("next").onclick = () => {
      this.pause(true);
      this.playback?.step();
      this.draw();
    };
    this.levels = levels;
    this.restart(this.skills);
    requestAnimationFrame(this.frame);
  }
  private pause(paused: boolean) {
    this.paused = paused;
    if (this.unlocked) this.audio.pause(paused);
    el("play").innerHTML = icon(paused ? "play" : "pause");
    el("status").classList.toggle("paused", paused);
    el("status").textContent = paused
      ? "已暂停"
      : this.skills.length
        ? "实时预览"
        : "技能已隐藏";
  }
  restart(skills: Skill[], paused = false) {
    this.skills = skills;
    el("visible").textContent = String(skills.length);
    if (!this.levels) return;
    const generation = ++this.generation;
    clearTimeout(this.timer);
    this.audio.stop();
    this.playback = undefined;
    el("now").textContent = "0";
    el("status").textContent = "载入中…";
    this.timer = window.setTimeout(
      () => {
        this.reset(generation, paused).catch((err) => {
          if (generation === this.generation) this.error(err);
        });
      },
      paused ? 0 : 65,
    );
  }
  error(err: unknown) {
    el("status").textContent = "预览不可用";
    el("warning").hidden = false;
    el("warning").textContent = String(err);
    this.playback = undefined;
  }
  private async reset(generation: number, paused: boolean) {
    const game = arena(this.skills, this.data.intervals, this.levels!);
    const abilities = Object.values(game.battle.abilities);
    const files = [...spellEffects(abilities)];
    const actors = [
      ...new Set(
        abilities
          .map((s) => s.modifiers.SpecialAvatarType)
          .filter((n) => n > 0),
      ),
    ];
    const key = JSON.stringify([files, actors]);
    if (key !== this.loaded) {
      const assets = new Resources(),
        missing: string[] = [];
      await Promise.all([
        ...files.map(async (name) => {
          try {
            await assets.effect(name);
            if (assets.fx[name].tracks.some((t) => t.name === "tile"))
              throw Error(name);
          } catch {
            delete assets.fx[name];
            missing.push(name);
          }
        }),
        ...actors.map((id) =>
          assets.actor(id).catch(() => {
            missing.push("player" + id);
          }),
        ),
      ]);
      if (generation !== this.generation) return;
      await assets.textures();
      if (generation !== this.generation) {
        assets.dispose();
        return;
      }
      this.assets.dispose();
      this.assets = assets;
      this.loaded = key;
      this.missing = missing;
      this.view.actors = assets.actors;
      this.view.frames = { ...this.base.frames, ...assets.frames };
      this.view.fx = { ...this.base.fx, ...assets.fx };
    }
    const unavailable = new Set(this.missing);
    for (const skill of abilities) {
      for (const state of [
        skill.prepare,
        skill.move,
        skill.trap,
        skill.trigger,
      ]) {
        for (const name of Object.values(state ?? {})) {
          if (typeof name !== "string") continue;
          if (name.endsWith(".json")) {
            if (
              !effects.includes(name) &&
              !projectileNames(name).some((n) => effects.includes(n))
            )
              unavailable.add(name);
          } else if (!soundFiles[name.toLowerCase()]) unavailable.add(name);
        }
      }
    }
    const warning = el("warning");
    warning.hidden = !unavailable.size;
    warning.textContent = "预览缺少资源 · " + [...unavailable].join("、");
    game.effectTimings = this.view.fx;
    game.sound = (name) => {
      if (this.unlocked) this.audio.play(name);
    };
    this.playback = new Playback(game, {
      caster: select("caster").value as Options["caster"],
      target: select("target").value as Options["target"],
      cooldown: select("loop").value === "table",
    });
    this.elapsed = 0;
    this.last = performance.now();
    this.pause(paused);
    this.playback.castDue();
    this.draw();
  }
  private frame = (t: number) => {
    if (!this.paused && this.playback) {
      this.elapsed +=
        Math.max(0, Math.min(100, t - this.last)) *
        Number(select("speed").value);
      try {
        const key = [...this.held].at(-1);
        while (this.elapsed >= STEP) {
          this.playback.step(key ? directions[key] : -1);
          this.elapsed -= STEP;
        }
        this.draw();
      } catch (err) {
        this.error(err);
      }
    }
    this.last = t;
    requestAnimationFrame(this.frame);
  };
  private draw() {
    if (!this.playback) return;
    const { game: g, schedule } = this.playback,
      scale = this.scale;
    this.view.render(g, g.enemies[0]);
    for (const [key, a] of [
      ["npc", g.enemies[0]],
      ["player", g.player],
    ] as const) {
      const label = el(key),
        hit = el(key + "Hit"),
        age = g.now - a.hitAt;
      const x = (a.x - width / 2) * scale,
        y = (a.y - height / 2) * scale;
      label.style.left = hit.style.left = "calc(50% + " + x + "px)";
      label.style.top = "calc(50% + " + (y + 16 * scale) + "px)";
      hit.hidden = age >= 1000;
      if (!hit.hidden) {
        hit.style.top = "calc(50% + " + (y - (80 + age / 40) * scale) + "px)";
        hit.textContent = "−" + a.lost;
        hit.style.opacity = String(Math.min(1, (1000 - age) / 400));
      }
    }
    el("now").textContent = String(g.now);
    const next = Math.min(...schedule.map((s) => s.next));
    const start = Math.max(0, ...schedule.map((s) => s.last));
    el("phase").textContent = Number.isFinite(next)
      ? "下次施法 " + Math.ceil(next - g.now) + " ms"
      : "";
    el("bar").style.width =
      (schedule.length ? (100 * (g.now - start)) / (next - start) : 0) + "%";
  }
}
