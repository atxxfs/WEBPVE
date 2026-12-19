import { config } from "./config.ts";
import type { Game } from "./game.ts";
import { anchor, nicknameWidth } from "./placement.ts";
import type { View } from "./view.ts";

// uiGame.py pvePlayerList / pveTime / statusBar / pveFuncDlg 的客户区坐标。
export function createHud(view: View, use: (slot: number) => void) {
  const c = document
    .querySelector<HTMLCanvasElement>("#hud")!
    .getContext("2d")!;
  const profile = document.getElementById("identity")!;
  c.imageSmoothingEnabled = false;
  c.textBaseline = "top";
  c.font = '12px SimSun, "宋体", serif';
  function image(key: string, x: number, y: number, i = 0, w?: number) {
    const f = view.frames[key]?.[i];
    if (!f) return;
    const r = f.tex.frame;
    c.drawImage(
      f.image,
      r.x,
      r.y,
      r.width,
      r.height,
      x + f.dx,
      y + f.dy,
      w ?? r.width,
      r.height,
    );
  }
  function digits(value: number, x: number) {
    const s = String(value);
    for (let j = 0; j < s.length; j++)
      image("itemNum", x + (j - s.length + 1) * 10, 582, +s[j]);
  }
  function mask(key: string, x: number, y: number, fraction: number) {
    if (fraction <= 0) return;
    c.save();
    c.beginPath();
    c.moveTo(x + 25, y + 25);
    c.arc(
      x + 25,
      y + 25,
      48,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * fraction,
    );
    c.clip();
    image(key, x, y);
    c.restore();
  }
  const slots = config.slots.map(({ name, tip }, k) => {
    const b = document.createElement("button");
    b.title = k + 1 + " " + name + " · " + tip;
    b.setAttribute("aria-label", b.title);
    b.style.left = 177 + 54 * k + "px";
    b.onclick = () => {
      b.blur();
      use(k);
    };
    document.getElementById("items")!.append(b);
    return b;
  });
  const buttons = [
    ["storage", "btn_storage", 635, 548],
    ["leave", "btn_leavegame", 732, 546],
  ] as const;
  // gameUI 1002a16b 依次取按下、悬浮、正常、禁用。uiGame.py 的 framescheme，使用实时指针状态，防止拖出、松开或切换面板留下按下帧。
  const controls = buttons.map(
    ([id]) => document.getElementById(id) as HTMLButtonElement,
  );
  const buttonFrame = (b: HTMLButtonElement) =>
    b.disabled
      ? 1
      : b.matches(":active") && b.matches(":hover")
        ? 0
        : b.matches(":hover")
          ? 2
          : 3;
  return (g: Game) => {
    const { player: p, now } = g;
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    // 005d301d，同队绿色，探险关中的敌对 NPC 黄色，黑色投影偏移一像素。
    if (g.showNames)
      for (const e of g.enemies) {
        if (!e.hp) continue;
        const pos = anchor(e.x - view.left, e.y - view.top);
        if (
          pos.plateX < -83 ||
          pos.plateX >= 800 ||
          pos.plateY < -25 ||
          pos.plateY >= 600
        )
          continue;
        image("nameplate", pos.plateX, pos.plateY);
        const text = e.data.NickName,
          x = pos.labelX - nicknameWidth(text);
        c.fillStyle = "#000000";
        c.fillText(text, x + 1, pos.labelY + 1);
        c.fillStyle = "#ffff00";
        c.fillText(text, x, pos.labelY);
      }
    // FUN_005ac606，005abe96 收到伤害后保持 900 ms。
    for (const a of [p, ...g.enemies]) {
      if ((a === p || a.hp) && now - a.hitAt < 900) {
        const pos = anchor(a.x - view.left, a.y - view.top);
        c.fillStyle = "#ff0000";
        c.fillText("HP-" + a.lost, pos.hpX, pos.hpY);
      }
    }
    c.globalAlpha = 0.8;
    if (view.frames.portrait) image("portrait", 2, 80);
    else
      for (const layer of view.avatar.actions.stand[3]) {
        const i = layer.directions === 4 ? 3 * layer.count : 0;
        image(layer.key, 47 + layer.dx, 143 + layer.dy, i);
        if (i < layer.masks)
          image(layer.key + "_m", 47 + layer.dx, 143 + layer.dy, i);
      }
    image("mask_player", 0, 120);
    c.globalAlpha = 1;
    c.fillStyle = "#00ffff";
    c.fillText(String(p.hp), 1, 124);
    image("img_playerLife", 0, 136, 0, Math.ceil((90 * p.hp) / p.max));
    image("tie", 0, 140);
    image("medal", 0, 140);
    c.fillStyle = "#fffaec";
    c.fillText(config.player.nickname, 26, 146, 96);
    const label =
      config.player.nickname +
      " · 等级 " +
      config.player.level +
      " · HP " +
      p.hp +
      "/" +
      p.max;
    if (profile.title !== label) {
      profile.title = label;
      profile.setAttribute("aria-label", label);
    }
    const pad = (n: number) => String(Math.floor(n) % 100).padStart(2, "0");
    const time = pad(now / 60000) + ":" + pad((now / 1000) % 60);
    const r = view.frames.number3[0].tex.frame;
    for (let i = 0; i < time.length; i++) {
      const glyph = time[i] === ":" ? 11 : +time[i];
      c.drawImage(
        view.frames.number3[0].image,
        r.x + glyph * 27,
        r.y,
        27,
        36,
        650 + 27 * i,
        20,
        27,
        36,
      );
    }
    // dlg_pveFunc 高 64，原始布局从 y=538 开始。整条移到 600 像素战场下方。
    c.save();
    c.translate(0, 62);
    c.fillStyle = "#1898df";
    c.fillRect(0, 538, 800, 64);
    image("dlg_statusBar", 0, 540);
    digits(g.available, 48);
    digits(g.range, 99);
    digits(
      Math.max(
        0,
        (g.battle.levels[config.player.level]?.speed ?? 0) +
          Math.round(
            (g.speed(p, config.player.speed) - config.player.speed) /
              config.rules.speedPerPoint,
          ),
      ),
      150,
    );
    if (g.spent)
      mask(
        "img_maskCycle",
        2,
        542,
        Math.max(0, 1 - g.resumeElapsed / Math.max(1, g.resumeMs)),
      );
    slots.forEach((button, i) => {
      const id = config.slots[i].icon,
        left = g.cooldown[i] - now;
      if (g.bag[i]) image("item" + id, 185 + 54 * i, 540);
      digits(g.bag[i], 200 + 52 * i);
      mask(
        "img_itemMask",
        177 + 54 * i,
        546,
        left / g.battle.abilities[id].interval,
      );
      button.disabled = g.opening || !g.bag[i] || left > 0 || p.busy > now;
    });
    image("dlg_pveFunc", 620, 538);
    buttons.forEach(([, key, x, y], i) =>
      image(key, x, y, buttonFrame(controls[i])),
    );
    c.restore();
  };
}
