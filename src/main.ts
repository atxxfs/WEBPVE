import "./style.css";
import { config } from "./config.ts";
import { Game, STEP } from "./game.ts";
import { createHud } from "./hud.ts";
import { Directions } from "./input.ts";
import { Board, readMap, readProperties } from "./map.ts";
import { View, WIDTH, HEIGHT, file, url } from "./view.ts";

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

async function start() {
  const view = new View();
  const bytes = async (path: string) =>
    new Uint8Array(await (await file(path)).arrayBuffer());
  const [raw, properties, battle] = await Promise.all([
    bytes(config.map),
    bytes("mapElem.prop"),
    view.init(),
  ]);
  const map = readMap(raw),
    types = readProperties(properties);
  const create = () => {
    const game = new Game(new Board(map, types), battle);
    game.effectTimings = view.fx;
    return game;
  };
  let game = create();
  const pressed = new Directions();
  const sound = new Audio();
  sound.preload = "none";
  sound.src = url("bomb.wav");
  sound.volume = 0.25;
  let muted = false,
    paused = false,
    started = false;
  const fit = () => {
    el("game").style.transform =
      "translate(-50%, -50%) scale(" +
      Math.min(innerWidth / WIDTH, innerHeight / HEIGHT, 1.65) +
      ")";
  };
  fit();
  window.addEventListener("resize", fit);
  const hud = createHud(view, (k) => {
    if (!paused && !ended()) {
      started = true;
      game.use(k);
    }
  });
  const paint = () => view.render(game);
  const ended = () => game.status !== "playing";
  let panel: "pause" | "inventory" | "leave" = "pause";
  function overlay() {
    const inventory = panel === "inventory";
    el("overlay").hidden = !paused && !ended();
    el("inventory").hidden = !inventory;
    el("inventory").textContent = config.slots
      .map(
        (s, i) => i + 1 + "  " + s.name + " × " + game.bag[i] + "    " + s.tip,
      )
      .join("\n");
    el("result").textContent = ended()
      ? game.status === "won"
        ? "探险成功！"
        : "体力耗尽"
      : inventory
        ? "仓库"
        : panel === "leave"
          ? "已返回 · 离线探险"
          : "已暂停";
    el("resume").textContent = ended()
      ? "再来一局"
      : panel === "leave"
        ? "重新进入"
        : "继续探险";
    pressed.clear();
  }
  function toggle() {
    if (ended() || panel === "leave") {
      game = create();
      started = false;
      paused = false;
      paint();
      hud(game);
    } else paused = !paused;
    panel = "pause";
    overlay();
  }
  el("resume").onclick = () => {
    el("resume").blur();
    toggle();
  };
  for (const id of ["storage", "leave"])
    el(id).onclick = () => {
      el(id).blur();
      panel = id === "storage" ? "inventory" : "leave";
      paused = true;
      overlay();
    };
  window.addEventListener("blur", () => {
    pressed.clear();
    if (started && game.status === "playing") {
      paused = true;
      overlay();
    }
  });
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.code,
      n = key.match(/^(?:Digit|Numpad)([1-7])$/);
    if (
      !pressed.isArrow(key) &&
      !n &&
      !["Space", "Escape", "KeyP", "Enter", "KeyM"].includes(key)
    )
      return;
    if (
      e.target instanceof HTMLButtonElement &&
      ["Space", "Enter"].includes(key)
    )
      return;
    e.preventDefault();
    if (e.repeat) return;
    if (key === "KeyM") {
      muted = !muted;
      return;
    }
    if (key === "KeyP" || key === "Escape" || key === "Enter") {
      if (key !== "Enter" || paused || game.status !== "playing") toggle();
      return;
    }
    if (paused || game.status !== "playing") return;
    started = true;
    pressed.down(key);
    if (key === "Space") game.place();
    if (n) game.use(Number(n[1]) - 1);
  });
  window.addEventListener("keyup", (e) => pressed.up(e.code));
  let last = performance.now(),
    acc = 0;
  function frame(t: number) {
    const dt = Math.max(0, Math.min(250, t - last));
    last = t;
    if (started && !paused && game.status === "playing") {
      const before = game.blasts;
      acc += dt;
      while (acc >= STEP) {
        game.tick(pressed.read());
        acc -= STEP;
      }
      if (before !== game.blasts && !muted) {
        sound.currentTime = 0;
        void sound.play().catch(() => {});
      }
      paint();

      if (ended()) overlay();
    }
    hud(game);
    el("notice").hidden = game.now >= game.until;
    if (el("notice").textContent !== game.notice)
      el("notice").textContent = game.notice;
    requestAnimationFrame(frame);
  }
  el("loading").hidden = true;
  el("game").hidden = false;
  paint();
  hud(game);
  requestAnimationFrame(frame);
}
start().catch((err) => {
  console.error(err);
  el("loading").hidden = false;
  el("loading").textContent = "加载失败 · " + err.message;
});
