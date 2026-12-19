import "./style.css";
import type { GameAudio } from "./audio.ts";
import { config } from "./config.ts";
import { cues } from "./cues.ts";
import { Game, STEP } from "./game.ts";
import { createHud } from "./hud.ts";
import { Directions } from "./input.ts";
import { lobby } from "./lobby.ts";
import { Board } from "./map.ts";
import type { loadGame } from "./resources.ts";
import { type View, WIDTH, HEIGHT } from "./view.ts";

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

function start(
  view: View,
  sound: GameAudio,
  { map, types, battle }: Awaited<ReturnType<typeof loadGame>>,
  leave: () => void,
) {
  const events = new AbortController();
  const { signal } = events;
  el("items").replaceChildren();
  el("overlay").hidden = true;
  el("notice").hidden = true;
  el("field").prepend(view.app.canvas);
  const create = () => {
    const game = new Game(new Board(map, types), battle);
    game.sound = (name) => sound.play(name);
    game.effectTimings = view.fx;
    return game;
  };
  let game = create();
  const pressed = new Directions();
  let paused = false;
  function launch() {
    pressed.clear();
    sound.start();
    last = performance.now();
    acc = 0;
  }
  const fit = () => {
    el("game").style.transform =
      "translate(-50%, -50%) scale(" +
      Math.min(innerWidth / WIDTH, innerHeight / (HEIGHT + 64), 1.65) +
      ")";
  };
  fit();
  window.addEventListener("resize", fit, { signal });
  const hud = createHud(view, (k) => {
    if (!paused && !ended()) {
      game.use(k);
    }
  });
  const paint = () => view.render(game);
  const ended = () => game.status !== "playing";
  let panel: "pause" | "inventory" = "pause";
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
        : "已暂停";
    el("resume").textContent = ended() ? "再来一局" : "继续探险";
    pressed.clear();
  }
  function toggle() {
    if (ended()) {
      game = create();
      paused = false;
      launch();
      paint();
      hud(game);
    } else {
      paused = !paused;
      sound.pause(paused);
    }
    panel = "pause";
    overlay();
  }
  el("resume").onclick = () => {
    el("resume").blur();
    toggle();
  };
  el("storage").onclick = () => {
    el("storage").blur();
    sound.play(cues.inventory);
    panel = "inventory";
    paused = true;
    overlay();
  };
  function back() {
    events.abort();
    sound.stop();
    sound.unlock();
    sound.play(cues.leave);
    el("game").hidden = true;
    leave();
  }
  el("leave").onclick = el("return").onclick = back;
  window.addEventListener(
    "blur",
    () => {
      pressed.clear();
      if (!paused && game.status === "playing") {
        sound.pause(true);
        paused = true;
        overlay();
      }
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const key = e.code,
        n = key.match(/^(?:Digit|Numpad)([1-7])$/);
      if (
        !pressed.isArrow(key) &&
        !n &&
        !["Space", "Escape", "KeyP", "Enter", "KeyM", "F8"].includes(key)
      )
        return;
      if (
        e.target instanceof HTMLButtonElement &&
        ["Space", "Enter"].includes(key)
      )
        return;
      e.preventDefault();
      if (e.repeat) return;
      if (key === "F8") {
        game.showNames = !game.showNames;
        return;
      }
      if (key === "KeyM") {
        sound.toggle();
        return;
      }
      if (key === "KeyP" || key === "Escape" || key === "Enter") {
        if (key !== "Enter" || paused || game.status !== "playing") toggle();
        return;
      }
      if (paused || game.opening || game.status !== "playing") return;
      pressed.down(key);
      if (key === "Space") game.place();
      if (n) game.use(Number(n[1]) - 1);
    },
    { signal },
  );
  window.addEventListener("keyup", (e) => pressed.up(e.code), { signal });
  let last = performance.now(),
    acc = 0;
  function frame(t: number) {
    if (signal.aborted) return;
    const dt = Math.max(0, Math.min(250, t - last));
    last = t;
    if (!paused && !ended()) {
      const wasOpening = game.opening;
      acc += dt;
      while (acc >= STEP) {
        game.tick(pressed.read());
        view.recordMovement(game, STEP);
        acc -= STEP;
      }
      if (wasOpening && !game.opening) pressed.clear();
      paint();

      if (ended()) {
        sound.finish(game.status === "won");
        overlay();
      }
    }
    hud(game);
    el("notice").hidden = game.now >= game.until;
    if (el("notice").textContent !== game.notice)
      el("notice").textContent = game.notice;
    requestAnimationFrame(frame);
  }
  launch();
  el("game").hidden = false;
  paint();
  hud(game);
  requestAnimationFrame(frame);
}
lobby(start).catch((err) => {
  console.error(err);
  el("loading").hidden = false;
  el("loading").textContent = "加载失败 · " + err.message;
});
