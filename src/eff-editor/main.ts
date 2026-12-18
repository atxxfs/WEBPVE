import type { Effect, Keyframe, Track } from "../effect.ts";
import { icon } from "./icons.ts";
import {
  createTrack,
  duration,
  encode,
  insertKey,
  parseEffect,
  type Library,
} from "./model.ts";
import { byId as el, input, preview } from "./preview.ts";

const files = el<HTMLSelectElement>("files");
const progress = input("progress");
const picker = el<HTMLDialogElement>("picker");
const nameDialog = el<HTMLDialogElement>("nameDialog");
let timeout = 0;
function message(text: string, sticky = false) {
  const box = el("message");
  clearTimeout(timeout);
  box.textContent = text;
  box.hidden = false;
  if (!sticky) timeout = window.setTimeout(() => (box.hidden = true), 3500);
}
async function load(path: string) {
  const response = await fetch("./" + path);
  if (!response.ok) throw Error("读取失败 " + path);
  return response.text();
}
declare const __EDITOR_FILES__: { effects: string[]; magic: string[] };

async function start() {
  const { effects, magic } = __EDITOR_FILES__;
  const library: Library = { effects, frames: {}, images: {} };
  await Promise.all(
    magic.map(async (name) => {
      const id = Number(name.slice(5));
      const path = "object/magic/" + name;
      const image = new Image();
      image.src = "./" + path + ".png";
      const [text] = await Promise.all([load(path + ".json"), image.decode()]);
      library.frames[id] = JSON.parse(text).frames;
      library.images[id] = image;
    }),
  );
  const view = await preview(library);
  const hidden = new Set<Track>();
  let data: Effect, tracks: Track[], track: Track, key: Keyframe;
  let name = "",
    source = "",
    playing = false,
    repeat = true,
    time = 0,
    end = 0;
  const dirty = el("dirty");
  function changed() {
    dirty.hidden = false;
  }
  function discard() {
    return dirty.hidden || confirm("当前修改尚未下载。要放弃这些修改吗？");
  }
  function setPlay(state: boolean) {
    playing = state && end > 0;
    el("play").innerHTML = icon(playing ? "pause" : "play");
    el("play").title = playing ? "暂停 (空格)" : "播放 (空格)";
    el("play").setAttribute("aria-label", playing ? "暂停" : "播放");
    el("status").textContent = playing ? "实时预览" : "已暂停";
    el("status").classList.toggle("paused", !playing);
  }
  function seek(ms: number) {
    setPlay(false);
    time = Math.min(end, Math.max(0, Math.round(ms)));
  }
  function toggle() {
    if (!playing && time >= end) time = 0;
    setPlay(!playing);
  }
  function setRepeat(loop: boolean) {
    repeat = loop;
    el("repeat").innerHTML =
      icon(loop ? "repeat" : "once") + (loop ? "重复" : "单次");
    el("repeat").setAttribute("aria-pressed", String(loop));
    el("repeat").title = "仅切换预览模式";
  }
  el("play").onclick = toggle;
  el("repeat").onclick = () => setRepeat(!repeat);
  el("home").onclick = () => seek(0);
  el("back").onclick = () => seek(Math.round(time) - 10);
  el("next").onclick = () => seek(Math.round(time) + 10);
  el("fit").onclick = () => view.fit(tracks);
  progress.oninput = () => seek(progress.valueAsNumber);
  window.addEventListener("keydown", (e) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) toggle();
    }
    if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
      e.preventDefault();
      seek(time + (e.code === "ArrowLeft" ? -10 : 10));
    }
  });

  function timeline() {
    end = duration(tracks);
    if (time > end) time = end;
    if (!end) setPlay(false);
    progress.max = String(end);
    el("total").textContent = end + " ms";
    el("ticks").innerHTML = Array.from(
      { length: 6 },
      (_, i) => `<span>${Math.round((end * i) / 5)}</span>`,
    ).join("");
    el("marks").replaceChildren();
    if (track)
      for (const k of track[1]) {
        const mark = document.createElement("button");
        mark.className = k === key ? "active" : "";
        mark.style.left = (100 * k[0]) / (end || 1) + "%";
        mark.title = k[0] + " ms";
        mark.onclick = () => select(track, k);
        el("marks").append(mark);
      }
  }

  function renderLayers() {
    const list = el("layers");
    list.replaceChildren();
    el("count").textContent = String(tracks.length);
    const issues = new Set<string>();
    let dragged: Track | undefined;
    tracks.forEach((item, i) => {
      const [[id, [sprite]], ks] = item;
      if (!library.frames[id])
        issues.add(
          id ? "未找到素材 magic" + id : "场景对象占位符 0，无独立图像",
        );
      const row = document.createElement("div");
      row.className =
        "layer" +
        (track === item ? " active" : "") +
        (hidden.has(item) ? " muted" : "");
      row.draggable = true;
      row.innerHTML =
        icon("grip") +
        `<button class="choose"><span>${id ? sprite : "场景对象 0"}<small>${ks[0][0]} – ${ks[ks.length - 1][0]} ms</small></span></button><button class="plain eye" title="${hidden.has(item) ? "显示" : "隐藏"}图层">${icon(hidden.has(item) ? "hidden" : "eye")}</button>`;
      const choose = row.querySelector("button")!;
      choose.prepend(view.thumbnail(id, 44));
      row.onclick = () => select(item, item[1][0]);
      row.querySelector<HTMLButtonElement>(".eye")!.onclick = (e) => {
        e.stopPropagation();
        if (hidden.has(item)) hidden.delete(item);
        else hidden.add(item);
        renderLayers();
      };
      row.ondragstart = (e) => {
        dragged = item;
        e.dataTransfer!.setData("text/plain", String(i));
        e.dataTransfer!.effectAllowed = "move";
      };
      row.ondragover = (e) => {
        if (dragged && dragged !== item) {
          e.preventDefault();
          row.classList.add(tracks.indexOf(dragged) < i ? "after" : "before");
        }
      };
      row.ondragleave = () => row.classList.remove("after", "before");
      row.ondragend = () => {
        dragged = undefined;
        list
          .querySelectorAll(".after,.before")
          .forEach((r) => r.classList.remove("after", "before"));
      };
      row.ondrop = (e) => {
        e.preventDefault();
        if (!dragged || item === dragged) return;
        tracks.splice(tracks.indexOf(dragged), 1);
        tracks.splice(i, 0, dragged);
        changed();
        renderLayers();
      };
      list.append(row);
    });
    if (!tracks.length) list.innerHTML = "<p>点击「添加」选择第一层素材</p>";
    el("notice").textContent = [...issues].join(" · ");
    el("notice").hidden = !issues.size;
  }
  function renderKeys() {
    const list = el("keys");
    list.replaceChildren();
    const keys = track?.[1] ?? [];
    el("keyCount").textContent = String(keys.length);
    keys.forEach((k, i) => {
      const row = document.createElement("button");
      row.className = "key" + (k === key ? " active" : "");
      row.innerHTML = `<i></i><span>${k[0]} <small>ms</small></span><small>节点 ${String(i + 1).padStart(2, "0")}</small>`;
      row.onclick = () => select(track, k);
      list.append(row);
    });
    el<HTMLButtonElement>("deleteKey").disabled = keys.length <= 1;
    el<HTMLButtonElement>("addKey").disabled = !track;
    el<HTMLButtonElement>("download").disabled = !tracks.length;
    el("trackPanel").hidden = !track;
    el("inspector").hidden = !key;
    timeline();
  }
  function bind(
    id: string,
    value: number,
    update: (n: number) => void,
    node = false,
  ) {
    const field = input(id);
    if (field instanceof HTMLSelectElement) {
      field.querySelector("[data-custom]")?.remove();
      if (!Array.from(field.options).some((o) => Number(o.value) === value)) {
        const custom = new Option(String(value), String(value));
        custom.dataset.custom = "";
        field.add(custom);
      }
    }
    field.value = String(value);
    field.oninput = () => {
      const n = Number(field.value);
      if (
        field.value === "" ||
        !Number.isFinite(n) ||
        n < Number(field.min || "-Infinity") ||
        (["first", "interval"].includes(id) && !Number.isSafeInteger(n))
      )
        return;
      value = n;
      update(n);
      if (node) seek(key[0]);
      changed();
    };
    field.onblur = () => {
      field.value = String(value);
    };
  }
  function select(item: Track, k: Keyframe, locate = true) {
    track = item;
    key = k;
    renderLayers();
    renderKeys();
    if (!track) return;
    if (locate) seek(key[0]);
    const [[id, sprite, blend]] = track;
    input("first").title =
      `从 0 起，共 ${library.frames[id]?.length ?? 0} 帧，超出后循环`;
    bind("first", sprite[1], (v) => (sprite[1] = v));
    bind("interval", sprite[2], (v) => (sprite[2] = v));
    bind("depth", sprite[3], (v) => (sprite[3] = v));
    bind("blend", blend[0], (v) => (blend[0] = v));
    const [ms, value] = key;
    const [position, scale, angle, rgb, alpha] = value;
    input("ms").value = String(ms);
    input("ms").onkeydown = (e) => {
      if (e.key === "Enter") input("ms").blur();
    };
    input("ms").onchange = () => {
      const next = input("ms").valueAsNumber;
      if (
        !Number.isSafeInteger(next) ||
        next < 0 ||
        track[1].some((other) => other !== key && other[0] === next)
      ) {
        message("请输入本图层未使用的非负整数毫秒值");
        input("ms").value = String(ms);
        return;
      }
      key[0] = next;
      track[1].sort((a, b) => a[0] - b[0]);
      changed();
      select(track, key);
    };
    ["x", "y", "z"].forEach((axis, i) =>
      bind(axis, position[i], (v) => (position[i] = v), true),
    );
    ["sx", "sy"].forEach((axis, i) =>
      bind(axis, scale[i], (v) => (scale[i] = v), true),
    );
    function pair(
      number: string,
      slider: string,
      initial: number,
      update: (n: number) => void,
    ) {
      bind(
        number,
        initial,
        (v) => {
          update(v);
          input(slider).value = String(v);
        },
        true,
      );
      bind(
        slider,
        initial,
        (v) => {
          update(v);
          input(number).value = String(v);
        },
        true,
      );
      input(slider).onblur = null;
      input(number).onblur = () =>
        (input(number).value = String(
          number === "alpha" ? value[4] : value[2],
        ));
    }
    pair("angle", "angleSlider", angle, (v) => (value[2] = v));
    pair("alpha", "opacity", alpha, (v) => (value[4] = v));
    const tint = input("tint");
    tint.value = "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("");
    el("hex").textContent = tint.value.toUpperCase();
    tint.oninput = () => {
      rgb.forEach(
        (_, i) =>
          (rgb[i] = parseInt(tint.value.slice(1 + i * 2, 3 + i * 2), 16)),
      );
      el("hex").textContent = tint.value.toUpperCase();
      seek(key[0]);
      changed();
    };
    for (const id of ["keys", "layers"])
      el(id).querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }
  el("addKey").onclick = () => {
    const keys = track[1];
    let next = Math.round(time);
    if (keys.some((k) => k[0] === next)) {
      const later = keys.find((k) => k[0] > next + 1);
      next = later
        ? Math.floor((later[0] + next) / 2)
        : keys[keys.length - 1][0] + 100;
      while (Number.isSafeInteger(next) && keys.some((k) => k[0] === next))
        next++;
    }
    if (!Number.isSafeInteger(next)) {
      message("节点时间超出范围");
      return;
    }
    select(track, insertKey(keys, next));
    changed();
  };
  el("deleteKey").onclick = () => {
    const keys = track[1],
      i = keys.indexOf(key);
    if (keys.length <= 1) return;
    keys.splice(i, 1);
    select(track, keys[Math.max(0, i - 1)]);
    changed();
  };
  el("remove").onclick = () => {
    if (!confirm(`删除图层 ${track[0][1][0]} 及其全部时间节点？`)) return;
    const index = tracks.indexOf(track);
    tracks.splice(index, 1);
    hidden.delete(track);
    const other = tracks[Math.min(index, tracks.length - 1)];
    select(other, other?.[1][0]);
    changed();
  };

  function pick(replace: boolean) {
    const assets = el("assets"),
      search = input("search");
    assets.replaceChildren();
    for (const id of Object.keys(library.frames).map(Number)) {
      const button = document.createElement("button");
      button.append(view.thumbnail(id, 80), "magic" + id);
      button.title = library.frames[id].length + " 帧";
      button.onclick = () => {
        picker.close();
        if (replace) {
          track[0][0] = id;
          track[0][1][0] = "magic" + id;
          track[0][1][1] = 0;
          select(track, key);
        } else {
          const item = createTrack(id, library.frames[id].length);
          tracks.push(item);
          select(item, item[1][0]);
        }
        view.fit(tracks);
        changed();
      };
      assets.append(button);
    }
    function filter() {
      let count = 0;
      for (const child of assets.querySelectorAll("button")) {
        child.hidden = !child.textContent?.includes(
          search.value.trim().toLowerCase(),
        );
        if (!child.hidden) count++;
      }
      el("assetCount").textContent = String(count);
      assets.scrollTop = 0;
    }
    search.value = "";
    search.oninput = filter;
    filter();
    picker.showModal();
    search.focus();
  }
  el("add").onclick = () => pick(false);
  el("replace").onclick = () => pick(true);
  document
    .querySelectorAll<HTMLButtonElement>(".close")
    .forEach((b) => (b.onclick = () => b.closest("dialog")!.close()));

  function open(filename: string, effect: Effect, local = false) {
    data = effect;
    tracks = data[1];
    name = filename;
    source = local ? "" : name;
    files.replaceChildren();
    if (local) files.add(new Option(name + " · 本地", ""));
    for (const f of library.effects) files.add(new Option(f, f));
    files.value = source;
    dirty.hidden = true;
    hidden.clear();
    time = 0;
    bind("mode", data[2][0], (v) => (data[2][0] = v));
    bind("flag", data[2][1], (v) => (data[2][1] = v));
    select(tracks[0], tracks[0]?.[1][0], false);
    view.fit(tracks);
    setRepeat(true);
    setPlay(true);
  }
  async function existing(file: string) {
    open(file, parseEffect(await load("effect/" + encodeURIComponent(file))));
  }
  files.onchange = async () => {
    const next = files.value;
    files.value = source;
    if (!next || !discard()) return;
    files.disabled = true;
    try {
      await existing(next);
    } catch (error) {
      message(String(error));
    } finally {
      files.disabled = false;
    }
  };
  el("upload").onclick = () => input("local").click();
  input("local").onchange = async () => {
    const file = input("local").files?.[0];
    input("local").value = "";
    if (!file) return;
    try {
      if (!/\.json$/i.test(file.name)) throw Error("请选择 .json 文件");
      const effect = parseEffect(await file.text());
      if (discard()) open(file.name, effect, true);
    } catch (error) {
      message(String(error));
    }
  };
  function askName(create: boolean) {
    const field = input("filename");
    field.value = create ? "untitled.json" : name;
    el("nameTitle").textContent = create ? "新建特效" : "下载到本地";
    el("submit").textContent = create ? "新建" : "下载";
    nameDialog.showModal();
    field.select();
    field.oninput = () => field.setCustomValidity("");
    field.setCustomValidity("");
    nameDialog.querySelector("form")!.onsubmit = (e) => {
      e.preventDefault();
      const base = field.value.trim().replace(/\.json$/i, "");
      if (!base || /[\\/:*?"<>|]/.test(base)) {
        field.setCustomValidity("请输入有效文件名");
        field.reportValidity();
        return;
      }
      nameDialog.close();
      const filename = base + ".json";
      if (create) {
        open(filename, [9, [], [1, 0]], true);
        pick(false);
      } else {
        const url = URL.createObjectURL(
          new Blob([encode(data)], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
        dirty.hidden = true;
      }
    };
  }
  el("new").onclick = () => {
    if (discard()) askName(true);
  };
  el("download").onclick = () => askName(false);
  const initial = library.effects.includes("emo.json")
    ? "emo.json"
    : library.effects[0];
  if (initial) await existing(initial);
  else open("untitled.json", [9, [], [1, 0]], true);
  el("message").hidden = true;
  let last = -1;
  view.ticker.add((ticker) => {
    if (playing) {
      time += ticker.deltaMS * parseFloat(input("speed").value);
      if (time >= end) {
        if (repeat) time %= end;
        else seek(0);
      }
    }
    const ms = Math.round(time);
    if (ms !== last || progress.max !== progress.dataset.end) {
      el("now").textContent = ms + " ms";
      progress.value = String(ms);
      progress.dataset.end = progress.max;
      progress.style.setProperty("--fill", (100 * ms) / (end || 1) + "%");
      last = ms;
    }
    view.draw(tracks, hidden, time, playing);
  });
}
start().catch((error) => message("编辑器加载失败 · " + String(error), true));
