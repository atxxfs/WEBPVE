import "./lobby.css";
import { GameAudio } from "./audio.ts";
import { config as s } from "./config.ts";
import { decoration } from "./costume.ts";
import { arrowDirection } from "./input.ts";
import {
  audio,
  images,
  maps,
  options,
  roles,
  sheets,
  thumbnail,
  Resources,
  loadGame,
  tables,
  url,
} from "./resources.ts";
import {
  colors,
  parts,
  lights,
  equip,
  emptySlot,
  save,
  keys,
  restore,
  levelStats,
  type Part,
} from "./session.ts";
import { View } from "./view.ts";

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
function node(tag: string, cls = "", text = "") {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
function button(label: string, action: () => void, cls = "", text = label) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.title = label;
  b.setAttribute("aria-label", label);
  b.textContent = text;
  b.onclick = action;
  return b;
}
function thumb(path: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 90;
  void thumbnail(c, path).catch(() => c.replaceWith("？"));
  return c;
}
function palette(
  parent: HTMLElement,
  values: string[],
  names: string[],
  index: number,
  change: (i: number) => void,
) {
  const buttons = values.map((color, i) => {
    const b = button(
      names[i],
      () => {
        select(i);
        change(i);
      },
      "swatch",
      "",
    );
    b.style.setProperty("--color", color);
    return b;
  });
  function select(n: number) {
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(n === i)));
  }
  select(index);
  parent.append(...buttons);
}
function arrows(label: string, step: (n: number) => void) {
  return [
    button("上一" + label, () => step(-1), "arrow", "‹"),
    button("下一" + label, () => step(1), "arrow", "›"),
  ];
}

export async function lobby(
  play: (
    view: View,
    sound: GameAudio,
    data: Awaited<ReturnType<typeof loadGame>>,
    leave: () => void,
  ) => void,
) {
  const lobby = el("lobby"),
    loading = el("loading"),
    preview = new View(),
    game = new View();
  const [data] = await Promise.all([tables(), preview.init(true)]);
  const { inventory, levels } = data;
  const { player: p, settings } = s;
  restore(s, maps, images, options, inventory);
  const persist = () => {
    el("saveStatus").textContent = save(s) ? "" : "浏览器未能保存设置";
  };
  const bgm = new Audio(url("music/M10.ogg"));
  bgm.loop = true;
  bgm.volume = settings.music / 100;
  const music = () => {
    if (!lobby.hidden && bgm.paused) void bgm.play().catch(() => {});
  };
  window.addEventListener("pointerdown", music);
  window.addEventListener("keydown", music);
  const dialog = el<HTMLDialogElement>("popup"),
    content = el("content");
  function popup(title: string, cls = "") {
    content.replaceChildren();
    dialog.className = cls;
    el("dialogTitle").textContent = title;
    el("close").onclick = () => dialog.close();
    dialog.onclose = null;
    dialog.showModal();
  }
  let serial = 0,
    dir = 3,
    current: Resources | undefined;
  el("preview").append(preview.app.canvas);
  el("rotate").onclick = () => {
    dir = (dir + 1) % 4;
  };
  el("rotate").title = "点击旋转，也可按方向键选择朝向";
  window.addEventListener("keydown", (event) => {
    if (
      lobby.hidden ||
      dialog.open ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("input,select,textarea,[contenteditable=true]")
    )
      return;
    const facing = arrowDirection(event.code);
    if (facing < 0) return;
    event.preventDefault();
    dir = facing;
  });
  function animate(t: number) {
    if (!lobby.hidden && current) preview.preview(t, dir);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
  async function show() {
    const id = ++serial,
      assets = new Resources();
    const status = el("previewStatus");
    status.textContent = "预览加载中…";
    try {
      await assets.player(structuredClone(p), true);
      if (id !== serial) return;
      await assets.textures();
      if (id !== serial) {
        assets.dispose();
        return;
      }
      const previous = current;
      current = assets;
      preview.avatar = assets.avatar;
      preview.frames = assets.frames;
      preview.fx = assets.fx;
      preview.preview(performance.now(), dir);
      previous?.dispose();
      status.textContent = "";
    } catch (e) {
      if (id === serial)
        status.textContent = "预览失败 · " + (e as Error).message;
    }
  }
  const map = el<HTMLSelectElement>("map"),
    level = el<HTMLSelectElement>("level");
  for (const file of maps)
    map.add(
      new Option(
        "第 " + Number(file.match(/\d+/)![0]) + " 关 · " + file.slice(0, -5),
        file,
      ),
    );
  map.value = s.map;
  map.onchange = () => {
    s.map = map.value;
    persist();
  };
  for (let i = 1; i <= 30; i++) level.add(new Option(i + " 级", String(i)));
  level.value = String(p.level);
  function stats() {
    const row = levels[p.level];
    const a = levelStats(levels, p.level, s.rules.speedPerPoint);
    Object.assign(p, a);
    el("stats").replaceChildren(
      ...[
        ["体力", a.hp],
        ["速度", row.speed],
        ["糖泡上限", a.capacity],
        ["恢复间隔", a.BombResumeSpeed + " 秒"],
      ].map(([name, value]) => {
        const n = node("div", "", String(name));
        n.append(node("b", "", String(value)));
        return n;
      }),
    );
  }
  level.onchange = () => {
    p.level = +level.value;
    stats();
    persist();
  };
  stats();

  const names = [
    "",
    "悟空",
    "泰坦",
    "小倩",
    "春丽",
    "波波丽",
    "火影",
    "玛丽亚",
    "海王子",
    "男孩",
    "臭皮匠",
    "小子",
    "雷神",
    "可乐",
    "哪吒",
    "乌拉拉",
    "丫丫",
    "",
    "伊丹",
    "克莉丝",
    "多吉",
    "泰比",
    "女孩",
  ];
  const title = node("b");
  function character() {
    const id = p.image;
    title.replaceChildren(
      node("span", "", names[id] || "形象"),
      node("small", "", "No. " + id),
    );
    const path = "ui/room/char/icon_" + (roles[id] || id);
    if (sheets.includes(path)) title.prepend(thumb(path));
  }
  const [prev, next] = arrows("个形象", (n) => {
    p.image =
      images[(images.indexOf(p.image) + n + images.length) % images.length];
    character();
    persist();
    void show();
  });
  el("character").append(prev, title, next);
  character();
  palette(
    el("palette"),
    [
      "conic-gradient(#f55,#fe5,#6e8,#49f,#e7f,#f55)",
      "#ff4c55",
      "#4387ff",
      "#ffd434",
      "#5fce55",
      "#ff72b4",
      "#ff9736",
      "#a96bf2",
      "#8994a7",
    ],
    ["原色", "红", "蓝", "黄", "绿", "桃", "橙", "紫", "灰"],
    p.color + 1,
    (i) => {
      p.color = i - 1;
      persist();
      void show();
    },
  );

  function drawParts() {
    const cells = keys(parts).map((k) => {
      const v = p.adorn[k];
      const b = button(parts[k], () => choosePart(k), v ? "equipped" : "", "");
      const samples: Partial<Record<Part, number>> = {
        ear: 8,
        eye: 5,
        cladorn: 223,
        mouth: 2,
        cap: 4,
        footprint: 2,
      };
      const sample = v || samples[k] || options[k].find((id) => id > 0);
      if (sample) b.append(thumb(decoration(k, sample)));
      b.append(node("span", "", parts[k]));
      if (v) b.title += " #" + v;
      return b;
    });
    const reset = button(
      "还原装扮",
      () => {
        for (const k of keys(parts)) p.adorn[k] = 0;
        drawParts();
        persist();
        void show();
      },
      "reset",
      "↺",
    );
    reset.append(node("span", "", "还原"));
    el("dress").replaceChildren(...cells, reset);
  }
  drawParts();
  function grid(
    count: number,
    index: number,
    cell: (i: number) => HTMLButtonElement,
  ) {
    const size = 20,
      total = Math.ceil(count / size);
    let page = Math.max(0, Math.floor(index / size));
    const tiles = node("div", "tiles"),
      pager = node("div", "pager");
    const [back, forward] = arrows("页", (n) => {
      page += n;
      render();
    });
    const number = node("b");
    function render() {
      tiles.replaceChildren();
      for (let i = page * size; i < Math.min(count, (page + 1) * size); i++)
        tiles.append(cell(i));
      number.textContent = page + 1 + " / " + total;
      back.disabled = !page;
      forward.disabled = page + 1 === total;
    }
    pager.append(back, number, forward);
    content.append(tiles, pager);
    render();
    return tiles;
  }
  function choosePart(k: Part) {
    popup("选择" + parts[k], "fitting");
    const list = options[k],
      old = { ...p.adorn };
    let selected = p.adorn[k],
      confirmed = false;
    const tiles = grid(list.length, list.indexOf(selected), (i) => {
      const id = list[i];
      const b = button(
        id ? parts[k] + " #" + id : "默认",
        () => {
          selected = id;
          Object.assign(p.adorn, old);
          equip(p.adorn, k, id);
          for (const n of tiles.children)
            n.setAttribute("aria-pressed", String(n === b));
          void show();
        },
        "",
        id ? "" : "默认",
      );
      if (id) b.append(thumb(decoration(k, id)), node("small", "", "#" + id));
      b.setAttribute("aria-pressed", String(id === selected));
      return b;
    });
    dialog.onclose = () => {
      if (!confirmed) {
        Object.assign(p.adorn, old);
        void show();
      }
    };
    content.append(
      button(
        "确认装扮",
        () => {
          confirmed = true;
          drawParts();
          persist();
          dialog.close();
        },
        "confirm",
      ),
    );
  }
  for (const k of keys(lights)) {
    const row = node("div", "glow"),
      g = p.glow[k],
      num = node("b");
    const [dec, inc] = arrows("级" + lights[k] + "光效", (d) => {
      g.level += d;
      refresh();
      persist();
      void show();
    });
    function refresh() {
      num.textContent = String(g.level);
      dec.disabled = !g.level;
      inc.disabled = g.level === 5;
    }
    refresh();
    row.append(node("span", "", lights[k]), dec, num, inc);
    const dots = node("div", "dots");
    palette(
      dots,
      Object.values(colors),
      ["黑", "蓝", "绿", "紫", "红", "白"].map((c) => lights[k] + c + "色光效"),
      keys(colors).indexOf(g.color),
      (i) => {
        g.color = keys(colors)[i];
        persist();
        void show();
      },
    );
    row.append(dots);
    el("glow").append(row);
  }
  function slots() {
    el("slots").replaceChildren(
      ...s.slots.map((item, i) => {
        const b = button(
          "道具 " +
            (i + 1) +
            " · " +
            (item.icon ? item.name + "（右键卸下）" : "空栏位"),
          () => chooseSlot(i),
          "",
          "",
        );
        b.append(node("small", "", String(i + 1)));
        if (item.icon)
          b.append(
            thumb("icon/item/item" + item.icon),
            node("b", "", String(item.count)),
          );
        b.oncontextmenu = (event) => {
          event.preventDefault();
          if (!item.icon) return;
          s.slots[i] = emptySlot();
          slots();
          persist();
        };
        return b;
      }),
    );
  }
  slots();
  function chooseSlot(i: number) {
    popup("随身道具 · " + (i + 1) + " 号位", "gear");
    let item = s.slots[i];
    const tip = node(
      "div",
      "tip",
      item.icon ? item.name + " · " + item.tip : "请选择道具",
    );
    const tiles = grid(
      inventory.length,
      inventory.findIndex((o) => o.icon === item.icon),
      (j) => {
        const o = inventory[j];
        const b = button(
          o.name,
          () => {
            if (!item.icon) qty.value = String(o.count);
            item = o;
            confirm.disabled = false;
            tip.textContent = item.name + " · " + item.tip;
            for (const n of tiles.children)
              n.setAttribute("aria-pressed", String(n === b));
          },
          "",
          "",
        );
        b.setAttribute("aria-pressed", String(o.icon === item.icon));
        b.append(thumb("icon/item/item" + o.icon), node("small", "", o.name));
        return b;
      },
    );
    const qty = document.createElement("input");
    qty.type = "number";
    qty.min = "0";
    qty.max = "99";
    qty.value = String(item.count);
    qty.setAttribute("aria-label", "数量");
    const count = node("label", "count", "数量");
    count.append(
      button("减少", () => qty.stepDown(), "arrow", "−"),
      qty,
      button("增加", () => qty.stepUp(), "arrow", "+"),
    );
    const confirm = button(
      "确认装备",
      () => {
        if (!qty.checkValidity() || !qty.value) {
          qty.required = true;
          qty.reportValidity();
          return;
        }
        s.slots[i] = { ...item, count: +qty.value };
        slots();
        persist();
        dialog.close();
      },
      "confirm",
    );
    confirm.disabled = !item.icon;
    content.append(tip, count, confirm);
  }
  el("settings").onclick = () => {
    popup("游戏设置", "preferences");
    for (const k of ["sound", "music"] as const) {
      const label = node("label", "", k === "sound" ? "音效音量" : "音乐音量");
      const input = document.createElement("input"),
        value = node("b", "", settings[k] + "%");
      input.type = "range";
      input.value = String(settings[k]);
      input.oninput = () => {
        settings[k] = +input.value;
        value.textContent = input.value + "%";
        bgm.volume = settings.music / 100;
        persist();
      };
      if (k === "sound")
        input.onchange = () => {
          const sample = new Audio(
            url(audio.find((f) => f.toLowerCase() === "sound/uinormal.wav")!),
          );
          sample.volume = settings.sound / 100;
          void sample.play().catch(() => {});
        };
      label.append(input, value);
      content.append(label);
    }
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = settings.showNames;
    check.onchange = () => {
      settings.showNames = check.checked;
      persist();
    };
    const label = node("label", "", "默认显示 NPC 名称");
    label.append(check);
    content.append(
      label,
      button("完成", () => dialog.close(), "confirm"),
    );
  };

  let sound: GameAudio | undefined, init: Promise<void> | undefined;
  el("start").onclick = async () => {
    lobby.hidden = true;
    loading.hidden = false;
    bgm.pause();
    const bar = document.createElement("progress"),
      status = node("div");
    bar.max = 100;
    loading.replaceChildren(status, bar);
    function progress(n: number, label: string) {
      bar.value = n;
      status.textContent = label + " · " + n + "%";
    }
    const back = () => {
      loading.hidden = true;
      lobby.hidden = false;
      music();
    };
    try {
      sound ??= new GameAudio();
      sound.unlock();
      if (sound.muted) sound.toggle();
      sound.soundVolume = settings.sound / 100;
      sound.musicVolume = settings.music / 100;
      init ??= game.init();
      const [result] = await Promise.all([
        loadGame(data, sound, progress),
        init,
      ]);
      const { assets } = result;
      game.avatar = assets.avatar;
      game.frames = assets.frames;
      game.fx = assets.fx;
      game.actors = assets.actors;
      progress(100, "准备完成");
      await new Promise(requestAnimationFrame);
      loading.hidden = true;
      play(game, sound, result, () => {
        assets.dispose();
        back();
      });
    } catch (err) {
      console.error(err);
      loading.replaceChildren(
        node("p", "", "加载失败 · " + (err as Error).message),
        button("返回选关", back, "confirm"),
      );
    }
  };
  loading.hidden = true;
  lobby.hidden = false;
  music();
  await show();
}
