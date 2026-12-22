import "../eff-editor/icons.ts";
import type { Items } from "../battle.ts";
import { readEffect, type Effect } from "../effect.ts";
import { elementGroups, readProperties, type ElementInfo } from "../map.ts";
import { json, images, sheets, thumbnail } from "../resources.ts";
import { loadZip, saveZip, validName } from "./archive.ts";
import { node, inspect } from "./inspector.ts";
import {
  emptyScene,
  Grid,
  openDraft,
  owner,
  resize,
  setSpawn,
  type Battlefield,
  type Draft,
  type EditorLevel,
  type NPC,
  type Types,
} from "./model.ts";
import { colors, Stage, type Tools, type Mode } from "./stage.ts";

declare const __LEVEL_FILES__: string[];
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const select = (id: string) => el(id) as HTMLSelectElement;
const button = (id: string) => el(id) as HTMLButtonElement;
const name = input("name"),
  maps = select("maps"),
  local = input("local");
const tools: Tools = {
  mode: "meta",
  slot: 0,
  layer: 1,
  breakable: false,
  filterLayer: -1,
  filterBreak: -1,
  field: 0,
};
const names = new Map<number, string>();
let stage: Stage, grid: Grid, draft: Draft, types: Types;
let busy = true,
  dirty = false,
  source = "",
  timer = 0,
  strokeSaved = false;
const undo: Draft[] = [],
  redo: Draft[] = [];
function notice(msg: string, error = true) {
  const n = el("message");
  n.hidden = false;
  n.textContent = msg;
  n.classList.toggle("error", error);
  clearTimeout(timer);
  timer = window.setTimeout(() => (n.hidden = true), 4400);
}
function report(e: unknown) {
  notice(e instanceof Error ? e.message : String(e));
}
function sync() {
  const ready = !!draft && !busy;
  maps.disabled = busy;
  button("load").disabled = busy;
  document.querySelector("main")!.inert = busy;
  el("busy").hidden = !busy;
  el("dirty").hidden = !dirty;
  button("undo").disabled = !ready || !undo.length;
  button("redo").disabled = !ready || !redo.length;
  const reason = !ready
    ? "正在加载"
    : !draft.confirmed.every(Boolean)
      ? "请先在元信息中指定全部 4 个出生点"
      : !validName(name.value)
        ? "文件名只允许字母、数字和下划线"
        : "";
  button("save").disabled = !!reason;
  button("save").title = reason || "下载 " + name.value + ".zip";
}
function remember(snapshot: Draft) {
  undo.push(snapshot);
  if (undo.length > 40) undo.shift();
  redo.length = 0;
  dirty = true;
  sync();
}
function mutate(fn: () => void) {
  const old = structuredClone(draft);
  el("message").hidden = true;
  try {
    fn();
    remember(old);
    return true;
  } catch (e) {
    report(e);
    return false;
  }
}
function restore(from: Draft[], to: Draft[]) {
  if (!from.length || busy) return;
  to.push(draft);
  const next = from.pop()!;
  const fit =
    next.level.width !== draft.level.width ||
    next.level.height !== draft.level.height;
  dirty = true;
  void display(next, fit);
}
button("undo").onclick = () => restore(undo, redo);
button("redo").onclick = () => restore(redo, undo);
window.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement) return;
  if (e.code === "KeyZ" || e.code === "KeyY") {
    e.preventDefault();
    button(e.shiftKey || e.code === "KeyY" ? "redo" : "undo").click();
  }
});
name.oninput = () => {
  dirty = true;
  sync();
};
function nextSlot() {
  const index = draft.confirmed.indexOf(false);
  tools.slot = index < 0 ? 0 : index;
}
function assign(slot: number, index: number) {
  if (mutate(() => setSpawn(draft, slot, index))) {
    nextSlot();
    meta();
  }
}
function meta() {
  const { level: l, confirmed, scene } = draft;
  input("width").value = String(l.width);
  input("height").value = String(l.height);
  el("size").textContent = l.width + " × " + l.height;
  const count = confirmed.filter(Boolean).length;
  el("assigned").textContent = count + " / 4";
  el("spawnHelp").textContent =
    count < 4
      ? "还需指定 " + (4 - count) + " 个出生点才能保存，行列从 0 开始。"
      : "已指定 4 个出生点。选择玩家可重新定位。";
  const spawns = el("spawns");
  spawns.replaceChildren();
  l.spawns.forEach((i, n) => {
    const line = node("div", "spawn"),
      b = node("button"),
      ok = node("button");
    line.style.setProperty("--mark", colors[n]);
    line.classList.toggle("selected", tools.slot === n);
    b.title = "选择玩家 " + (n + 1) + " 的出生点";
    b.append(
      node("b", "", String(n + 1)),
      node("span", "", "玩家 " + (n + 1)),
      node(
        "small",
        "",
        i < 0
          ? "待指定"
          : Math.floor(i / l.width) + " 行 · " + (i % l.width) + " 列",
      ),
    );
    b.onclick = () => {
      tools.slot = n;
      meta();
      if (i >= 0) stage.focus(i % l.width, Math.floor(i / l.width));
    };
    ok.textContent = confirmed[n] ? "✓ 已确认" : "确认";
    ok.disabled = i < 0;
    ok.classList.toggle("done", confirmed[n]);
    ok.onclick = () => {
      if (confirmed[n]) {
        mutate(() => (confirmed[n] = false));
        tools.slot = n;
        meta();
      } else assign(n, i);
    };
    line.append(b, ok);
    spawns.append(line);
  });
  const stats = el("stats");
  stats.replaceChildren();
  for (const [key, value] of [
    ["物件", grid.pieces.size],
    ["战区", scene.fields.length],
    ["NPC", scene.actors.length],
  ] as const) {
    const item = node("div");
    item.append(node("small", "", key), node("strong", "", String(value)));
    stats.append(item);
  }
}
button("resize").onclick = () => {
  const w = input("width").valueAsNumber,
    h = input("height").valueAsNumber;
  if (w === draft.level.width && h === draft.level.height) return;
  const copy = structuredClone(draft);
  try {
    const removed = resize(copy, types, w, h);
    if (
      (w < draft.level.width || h < draft.level.height) &&
      !confirm(
        "将整件移除 " +
          removed +
          " 个越界物件，裁剪战区并调整越界出口。被裁掉的出生点需要重新指定。应用新尺寸？",
      )
    )
      return;
    remember(draft);
    void display(copy, true);
  } catch (e) {
    report(e);
  }
};
function battle() {
  inspect(el("battle"), draft, tools, names, {
    mutate,
    notice,
    refresh: () => {
      stage.refresh();
      if (tools.actor) stage.focus(tools.actor.BornCol, tools.actor.BornRow);
    },
    select: choose,
  });
}
function choose(field: number, actor?: NPC) {
  tools.field = field;
  tools.actor = actor;
  battle();
  stage.refresh();
  const f = draft.scene.fields[field];
  if (actor) {
    stage.focus(actor.BornCol, actor.BornRow);
    const selected = el("battle").querySelector<HTMLElement>(
      '[data-serial="' + actor.serial + '"]',
    );
    selected?.scrollIntoView({ block: "nearest" });
    el("properties").scrollIntoView({ block: "nearest" });
  } else if (f) {
    stage.focus(f.ox + f.w / 2 - 0.5, f.oy + f.h / 2 - 0.5);
    el("battle").scrollTop = 0;
  }
}
function switchTab(mode: Mode) {
  if (tools.mode !== mode) {
    stage.showGrid = mode === "items";
    button("grid").setAttribute("aria-pressed", String(stage.showGrid));
  }
  tools.mode = mode;
  for (const tab of document.querySelectorAll<HTMLButtonElement>(
    "[data-tab]",
  )) {
    const id = tab.dataset.tab!;
    tab.setAttribute("aria-selected", String(id === mode));
    el(id).hidden = id !== mode;
  }
  if (mode === "meta") meta();
  if (mode === "battle") battle();
  if (mode === "items" && !el("tiles").children.length) palette();
  stage.refresh();
}
for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-tab]"))
  tab.onclick = () => switchTab(tab.dataset.tab as Mode);
function settings() {
  tools.layer = +select("layer").value;
  tools.breakable = !!+select("breakable").value;
  tools.filterLayer = +select("filterLayer").value;
  tools.filterBreak = +select("filterBreak").value;
  el("filterHint").textContent = stage.visible(tools)
    ? ""
    : "当前筛选会隐藏新放置的物件。";
  stage.refresh();
}
for (const id of ["layer", "breakable", "filterLayer", "filterBreak"])
  select(id).onchange = settings;
button("clearFilters").onclick = () => {
  select("filterLayer").value = select("filterBreak").value = "-1";
  settings();
};
const group = select("group");
const directories = [
  ...new Set(
    sheets
      .filter((s) => /^mapElem\/[^/]+\//i.test(s))
      .map((s) => s.split("/")[1]),
  ),
].sort();
for (const folder of directories) group.add(new Option(folder, folder));
group.onchange = palette;
let lazy: IntersectionObserver | undefined;
function palette() {
  lazy?.disconnect();
  const paths = sheets
    .filter(
      (s) => s.startsWith("mapElem/" + group.value + "/") && /_stand$/i.test(s),
    )
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const tiles = el("tiles");
  tiles.replaceChildren();
  el("total").textContent = String(paths.length);
  tools.brush = undefined;
  function chooseBrush(info: ElementInfo, b: HTMLButtonElement) {
    tools.brush = info;
    for (const tile of tiles.children)
      tile.setAttribute("aria-pressed", String(tile === b));
    el("choice").textContent =
      "#" +
      info.id +
      "　占地 " +
      info.w +
      " × " +
      info.h +
      " 格　耐久 " +
      (info.life < 0 ? "∞" : info.life);
    stage.refresh();
  }
  lazy = new IntersectionObserver(
    (entries, observer) => {
      for (const e of entries)
        if (e.isIntersecting) {
          const c = e.target as HTMLCanvasElement;
          observer.unobserve(c);
          void thumbnail(c, c.dataset.path!).catch(() => {
            c.title = "缩略图加载失败";
          });
        }
    },
    { root: el("items"), rootMargin: "180px" },
  );
  for (const path of paths) {
    const base = path.split("/").pop()!.slice(0, -6),
      id =
        elementGroups.indexOf(group.value) * 1000 +
        Number(base.match(/^elem(\d+)$/)?.[1]);
    const info = types.get(id),
      b = node("button"),
      canvas = node("canvas");
    canvas.width = 100;
    canvas.height = 84;
    canvas.dataset.path = path;
    b.title = info
      ? base + " · " + info.w + " × " + info.h + " 格"
      : base + " 缺少 mapElem 属性，仅供预览";
    b.append(canvas, node("span", "", Number.isInteger(id) ? "#" + id : base));
    b.disabled = !info;
    tiles.append(b);
    lazy.observe(canvas);
    if (info) b.onclick = () => chooseBrush(info, b);
  }
  const first = tiles.querySelector<HTMLButtonElement>("button:enabled");
  if (first) first.click();
  else {
    el("choice").textContent = "无可放置物件";
    stage.refresh();
  }
}
function paint(i: number, erase: boolean) {
  if (busy) return;
  if (tools.mode === "meta") {
    assign(tools.slot, i);
    return;
  }
  if (tools.mode === "battle") {
    const { field, actor } = stage.pick(i);
    if (field >= 0) choose(field, actor);
    return;
  }
  const { layer, brush, breakable } = tools;
  const piece = grid.cells[layer][i];
  if (erase) {
    if (!piece || !stage.visible(piece)) return;
  } else if (!brush || !grid.canPlace(i, layer, brush)) return;
  stage.painted = i;
  if (!strokeSaved) {
    remember(structuredClone(draft));
    strokeSaved = true;
  }
  if (erase && piece) {
    grid.remove(piece);
    void stage.remove(piece).catch(report);
  } else if (brush) {
    const added = grid.place(i, layer, brush, breakable);
    if (added) void stage.add(added).catch(report);
  }
}
function readout(i: number, percent: number, bad: boolean) {
  const width = draft.level.width;
  const set = (id: string, text: string) => {
    if (el(id).textContent !== text) el(id).textContent = text;
  };
  set(
    "coords",
    i < 0
      ? "行 —　列 —"
      : "行 " + Math.floor(i / width) + "　列 " + (i % width),
  );
  set("scale", percent + "%");
  const tips = {
    meta: "点选玩家 " + (tools.slot + 1) + " 出生点",
    items: bad ? "同层占用或越界" : "左键放置 · 右键删除",
    battle: "点击 NPC 或战区",
  };
  set("tip", tips[tools.mode]);
  el("tip").classList.toggle("bad", bad);
}
button("in").onclick = () => stage.zoom(1.25);
button("out").onclick = () => stage.zoom(0.8);
button("scale").onclick = () => stage.zoom(1 / stage.scale);
button("fit").onclick = () => stage.fit();
button("grid").onclick = () => {
  stage.showGrid = !stage.showGrid;
  button("grid").setAttribute("aria-pressed", String(stage.showGrid));
};
async function display(next: Draft, fit: boolean) {
  busy = true;
  sync();
  try {
    const nextGrid = new Grid(next.level, types);
    const serial = tools.actor?.serial;
    draft = next;
    grid = nextGrid;
    tools.actor = next.scene.actors.find((a) => a.serial === serial);
    tools.field = tools.actor
      ? owner(next.scene.fields, tools.actor)
      : Math.min(Math.max(0, tools.field), next.scene.fields.length - 1);
    nextSlot();
    meta();
    if (tools.mode === "battle") battle();
    await stage.reset(next, grid, fit);
  } catch (e) {
    report(e);
  } finally {
    busy = false;
    sync();
  }
}
async function open(file?: File) {
  if (dirty && !confirm("打开其他地图会放弃未保存的修改。继续？")) {
    maps.value = source;
    return;
  }
  busy = true;
  sync();
  try {
    let data;
    if (file) {
      if (file.size > 16 * 1024 * 1024) throw Error("ZIP 文件过大");
      data = loadZip(new Uint8Array(await file.arrayBuffer()), types, images);
    } else {
      const level = await json<EditorLevel>(
        "level/" + encodeURIComponent(maps.value),
      );
      if (level.battle && !/^[\w-]+\.json$/.test(level.battle))
        throw Error("战场文件名无效");
      const scene = level.battle
        ? await json<Battlefield>("config/" + level.battle)
        : emptyScene();
      data = {
        name: maps.value.slice(0, -5),
        ...openDraft(level, scene, types, images),
      };
    }
    new Grid(data.draft.level, types);
    maps.querySelector("[data-local]")?.remove();
    if (file) {
      const option = new Option("本地 · " + data.name, "");
      option.dataset.local = "true";
      maps.add(option);
      maps.value = "";
    }
    name.value = data.name;
    source = maps.value;
    dirty = false;
    el("battle").replaceChildren();
    el("battle").scrollTop = 0;
    undo.length = redo.length = 0;
    tools.actor = undefined;
    tools.field = 0;
    select("filterLayer").value = select("filterBreak").value = "-1";
    tools.filterLayer = tools.filterBreak = -1;
    el("filterHint").textContent = "";
    el("message").hidden = true;
    await display(data.draft, true);
    if (data.adjusted)
      notice(data.adjusted + " 个 NPC 的 Bounds 已收回所属战区内。", false);
  } catch (e) {
    maps.value = source;
    busy = false;
    sync();
    report(e);
  }
}
maps.onchange = () => void open();
button("load").onclick = () => local.click();
local.onchange = () => {
  const f = local.files?.[0];
  if (f) void open(f);
  local.value = "";
};
button("save").onclick = () => {
  try {
    const bytes = saveZip(name.value, draft, types, images);
    const link = node("a");
    link.href = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: "application/zip" }),
    );
    link.download = name.value + ".zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    dirty = false;
    sync();
    notice("已导出 " + link.download, false);
  } catch (e) {
    report(e);
  }
};
async function start() {
  sync();
  for (const file of __LEVEL_FILES__) maps.add(new Option(file, file));
  const [props, effect, table] = await Promise.all([
    json<ElementInfo[]>("object/mapElem/mapElem.json"),
    json<Effect>("effect/default_MapElement.json"),
    json<Items>("config/errorPPP.json"),
  ]);
  types = readProperties(JSON.stringify(props));
  for (const item of table.items)
    if (!names.has(item.id)) names.set(item.id, item.Name);
  stage = new Stage(
    el("stage"),
    tools,
    { start: () => (strokeSaved = false), paint, notice, readout },
    readEffect(effect).interval,
  );
  await stage.init();
  await open();
}
void start().catch((e) => {
  el("busy").textContent = "初始化失败 · " + String(e);
});
