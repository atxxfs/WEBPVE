import { icon } from "../eff-editor/icons.ts";
import { json } from "../resources.ts";
import { inspector } from "./inspector.ts";
import {
  draft,
  filename,
  importExtra,
  serialize,
  validate,
  type Catalog,
  type Skill,
} from "./model.ts";
import { Preview } from "./preview.ts";

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const files = el<HTMLSelectElement>("files"),
  tier = el<HTMLSelectElement>("Tier"),
  name = el<HTMLInputElement>("Name"),
  id = el<HTMLInputElement>("id"),
  description = el<HTMLTextAreaElement>("Description");
const download = el<HTMLButtonElement>("download"),
  local = el<HTMLInputElement>("local");
const storage = "webpve.skill-editor.items";
let timeout = 0;
function message(value: unknown, error = false) {
  const box = el("message");
  clearTimeout(timeout);
  box.textContent = value instanceof Error ? value.message : String(value);
  box.hidden = false;
  box.classList.toggle("error", error);
  timeout = window.setTimeout(() => (box.hidden = true), error ? 5500 : 2400);
}
function setup(catalog: Catalog) {
  const preview = new Preview(catalog);
  let saved: Skill[] = [],
    active: Skill | undefined,
    working: Skill,
    current = "",
    dirty = false;
  const hidden = new Set<Skill>();
  try {
    const raw = localStorage.getItem(storage);
    if (raw) saved = importExtra(filename, raw, catalog);
  } catch (err) {
    message(err, true);
  }
  function persist() {
    try {
      localStorage.setItem(storage, serialize(saved, catalog));
      el("persist").textContent = "本地已保存";
    } catch {
      el("persist").textContent = "仅本次会话";
      message("浏览器无法保存，请下载集合备份", true);
    }
  }
  function replay() {
    const selected = saved.filter((s) => s !== active && !hidden.has(s));
    if (!hidden.has(active ?? working)) {
      try {
        validate([working], catalog);
        if (id.validity.valid && !selected.some((s) => s.id === working.id))
          selected.push(working);
      } catch {
        // 输入未完成时，避免将无效值交给游戏。
      }
    }
    preview.restart(selected);
  }
  function change() {
    dirty = true;
    el("dirty").hidden = false;
    replay();
  }
  function eye(button: HTMLElement, item: Skill) {
    const on = !hidden.has(item);
    button.className = "plain eye";
    button.innerHTML = icon(on ? "eye" : "hidden");
    button.title = (on ? "隐藏预览" : "显示预览") + " · " + item.Name;
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(on));
    button.onclick = () => {
      if (on) hidden.add(item);
      else hidden.delete(item);
      collection();
      replay();
    };
  }
  function leave() {
    return !dirty || confirm("有修改尚未保存到集合，放弃这些修改？");
  }
  function collection() {
    const list = el("list");
    list.replaceChildren();
    el("count").textContent = String(saved.length);
    download.disabled = !saved.length;
    eye(el("draftEye"), active ?? working);
    if (!saved.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.innerHTML =
        icon("layers") + "集合为空<br>编辑技能后，点击「保存到集合」";
      list.append(empty);
    }
    for (const item of saved) {
      const row = document.createElement("div"),
        choose = document.createElement("button"),
        title = document.createElement("span"),
        sub = document.createElement("small"),
        show = document.createElement("button"),
        remove = document.createElement("button");
      row.className =
        "layer" +
        (item === active ? " active" : "") +
        (hidden.has(item) ? " muted" : "");
      choose.className = "choose";
      title.textContent = item.Name;
      sub.textContent = String(item.id);
      title.append(sub);
      choose.append(title);
      choose.onclick = () => {
        if (leave()) open(item);
      };
      eye(show, item);
      remove.innerHTML = icon("trash");
      remove.className = "plain danger";
      remove.title = "删除 " + item.Name;
      remove.setAttribute("aria-label", remove.title);
      remove.onclick = () => {
        if (
          !confirm(
            "从集合删除 " +
              item.id +
              " " +
              item.Name +
              "？" +
              (active === item && dirty ? "当前修改也会丢失。" : ""),
          )
        )
          return;
        saved = saved.filter((s) => s !== item);
        hidden.delete(item);
        persist();
        if (active === item) open(saved[0]);
        else {
          collection();
          replay();
        }
      };
      row.append(choose, show, remove);
      list.append(row);
    }
  }
  function open(item?: Skill, index?: number) {
    const next = item
      ? structuredClone(item)
      : draft(
          catalog,
          saved,
          index === undefined ? undefined : catalog.items[index],
        );
    if (working) hidden.delete(working);
    active = item;
    working = next;
    dirty = false;
    el("dirty").hidden = true;
    current = index === undefined ? "" : String(index);
    files.value = current;
    el("origin").textContent = item
      ? "自定义"
      : index === undefined
        ? "模板"
        : "源 " + catalog.items[index].id;
    name.value = working.Name;
    id.value = String(working.id);
    tier.value = String(working.Tier);
    description.value = String(working.Description);
    el("save").innerHTML =
      icon(item ? "edit" : "plus") + (item ? "保存修改" : "保存到集合");
    inspector(el("inspector"), working, catalog, change);
    collection();
    replay();
  }
  files.add(new Option("打开内置技能…", ""));
  files.options[0].disabled = true;
  catalog.items.forEach((s, i) =>
    files.add(new Option(s.id + "　" + s.Name, String(i))),
  );
  for (const [n, ms] of Object.entries(catalog.intervals))
    tier.add(new Option(n + " · " + ms / 1000 + "s", n));
  files.onchange = () => {
    try {
      if (leave()) open(undefined, Number(files.value));
    } catch (err) {
      message(err, true);
    }
    files.value = current;
  };
  el("new").onclick = () => {
    try {
      if (leave()) open();
    } catch (err) {
      message(err, true);
    }
  };
  name.oninput = () => {
    working.Name = name.value;
    change();
  };
  id.oninput = () => {
    working.id = Number(id.value);
    change();
  };
  tier.onchange = () => {
    working.Tier = Number(tier.value);
    change();
  };
  description.oninput = () => {
    working.Description = description.value;
    change();
  };
  el("save").onclick = () => {
    try {
      if (!id.validity.valid)
        throw Error("自定义 ID 必须为 22000～22999 的五位数字");
      const copy = structuredClone(working);
      const updated = active
        ? saved.map((s) => (s === active ? copy : s))
        : [...saved, copy];
      saved = validate(updated, catalog);
      if (hidden.delete(active ?? working)) hidden.add(copy);
      active = copy;
      dirty = false;
      el("dirty").hidden = true;
      el("save").innerHTML = icon("edit") + "保存修改";
      el("origin").textContent = "自定义";
      files.value = current = "";
      collection();
      el("list").querySelector(".active")?.scrollIntoView({ block: "nearest" });
      message("已保存 " + copy.id + " · " + copy.Name);
      persist();
      replay();
    } catch (err) {
      message(err, true);
    }
  };
  download.onclick = () => {
    try {
      const blob = new Blob([serialize(saved, catalog)], {
        type: "application/json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      message(
        dirty
          ? "已导出集合，未保存的修改不在文件中"
          : "已导出 " + saved.length + " 项技能",
      );
    } catch (err) {
      message(err, true);
    }
  };
  el("upload").onclick = () => local.click();
  local.onchange = async () => {
    const file = local.files?.[0];
    if (!file) return;
    local.value = "";
    try {
      const imported = importExtra(file.name, await file.text(), catalog);
      if (
        (saved.length || dirty) &&
        !confirm("用导入的 " + imported.length + " 项技能替换当前集合和草稿？")
      )
        return;
      saved = imported;
      hidden.clear();
      open(saved[0]);
      message("已导入 " + saved.length + " 项技能");
      persist();
    } catch (err) {
      message(err, true);
    }
  };
  el("expand").onclick = () => {
    const all = [...el("inspector").querySelectorAll("details")];
    const expand = all.some((d) => !d.open);
    for (const details of all) details.open = expand;
    el("expand").textContent = expand ? "全部折叠" : "全部展开";
  };
  window.addEventListener("beforeunload", (e) => {
    if (dirty) e.preventDefault();
  });
  if (saved.length) open(saved[0]);
  else
    open(
      undefined,
      Math.max(
        0,
        catalog.items.findIndex((i) => i.id === 21002),
      ),
    );
  preview.init().catch((err) => preview.error(err));
}
json<Catalog>("config/errorPPP.json")
  .then(setup)
  .catch((err) => message(err, true));
