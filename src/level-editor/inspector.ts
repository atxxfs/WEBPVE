import { config } from "../config.ts";
import { images } from "../resources.ts";
import {
  changeField,
  changePosition,
  limits,
  owner,
  newSkill,
  type Draft,
  type Field,
  type NPC,
  type Skill,
} from "./model.ts";
import { colors, type Tools } from "./stage.ts";

type Actions = {
  mutate: (fn: () => void) => boolean;
  select: (field: number, npc?: NPC) => void;
  notice: (msg: string) => void;
  refresh: () => void;
};
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text = "",
) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}
function button(title: string, fn: () => void, cls = "link") {
  const b = node("button", cls, title);
  b.onclick = fn;
  return b;
}
function header(name: string, count?: number) {
  const line = node("div", "line");
  line.append(node("h2", "", name));
  if (count !== undefined) line.append(node("span", "count", String(count)));
  line.append(node("div", "grow"));
  return line;
}
function selected(b: HTMLButtonElement, active: boolean) {
  b.setAttribute("aria-pressed", String(active));
  return b;
}
function control(parent: HTMLElement, name: string, key: string, wide = false) {
  const label = node("label", wide ? "wide" : "", name);
  label.title = key;
  parent.append(label);
  return label;
}
function integer(
  parent: HTMLElement,
  name: string,
  key: string,
  value: number,
  set: (v: number) => boolean,
  min = 0,
) {
  const input = node("input");
  input.type = "number";
  input.value = String(value);
  input.min = String(min);
  input.required = true;
  input.name = key;
  const commit = () => {
    const n = input.valueAsNumber;
    if (n === value) return;
    if (!Number.isSafeInteger(n) || n < min) {
      input.reportValidity();
      input.value = String(value);
      return;
    }
    if (set(n)) value = n;
    else input.value = String(value);
  };
  input.onchange = commit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") input.blur();
  };
  control(parent, name, key).append(input);
  return input;
}
type Choice = [number, string];
function select(
  parent: HTMLElement,
  name: string,
  key: string,
  value: number,
  choices: Choice[],
  set: (v: number) => boolean,
  wide = false,
) {
  const input = node("select");
  input.name = key;
  if (!choices.some(([n]) => n === value))
    choices = [[value, "原值"], ...choices];
  for (const [n, text] of choices)
    input.add(new Option(text ? n + " · " + text : String(n), String(n)));
  input.value = String(value);
  input.onchange = () => {
    const n = Number(input.value);
    if (set(n)) value = n;
    else input.value = String(value);
  };
  control(parent, name, key, wide).append(input);
}
const modes = (...names: string[]): Choice[] => names.map((s, i) => [i, s]);
const note = (s: string, warn = false) =>
  node("p", warn ? "note warning" : "note", s);

export function inspect(
  root: HTMLElement,
  d: Draft,
  t: Tools,
  names: Map<number, string>,
  actions: Actions,
) {
  const { scene, level } = d,
    { actors, fields } = scene;
  const { mutate, refresh, select: choose, notice } = actions;
  const prev = root.scrollTop;
  const previousLists = [...root.querySelectorAll(".list")].map(
    (n) => n.scrollTop,
  );
  const open = new Set(
    [...root.querySelectorAll("details[open]")].map((e) => e.id),
  );
  function redraw(scrollTo?: string) {
    inspect(root, d, t, names, actions);
    if (scrollTo)
      root.querySelector(scrollTo)?.scrollIntoView({ block: "nearest" });
  }
  root.replaceChildren();
  const zones = node("section"),
    heading = header("战区 Fields", fields.length),
    list = node("div", "list");
  const counts = fields.map((_, i) =>
    actors.filter((a) => owner(fields, a) === i),
  );
  heading.append(
    button("＋ 新增战区", () => {
      const f = { ox: 0, oy: 0, w: level.width, h: level.height };
      mutate(() => fields.push(f));
      choose(fields.length - 1);
    }),
  );
  zones.append(heading);
  if (fields.length) {
    fields.forEach((f, i) => {
      const b = selected(
          button("", () => choose(i), ""),
          t.field === i,
        ),
        dot = node("i", "dot");
      dot.style.setProperty("--mark", colors[i % colors.length]);
      b.append(
        dot,
        node("span", "", "战区 " + (i + 1)),
        node("small", "", f.w + " × " + f.h),
        node("div", "grow"),
        node("small", "", counts[i].length + " NPC"),
      );
      list.append(b);
    });
    zones.append(list);
  } else zones.append(node("p", "", "本图没有绑定战区。新增后可配置 NPC。"));
  root.append(zones);
  const f = fields[t.field];
  if (f) {
    const range = node("div", "fields four");
    for (const [key, label] of [
      ["ox", "起始列"],
      ["oy", "起始行"],
      ["w", "宽度"],
      ["h", "高度"],
    ] as const) {
      integer(
        range,
        label,
        key,
        f[key],
        (v) => {
          const ok = mutate(() =>
            changeField(d, t.field, { ...fields[t.field], [key]: v }),
          );
          if (ok) {
            refresh();
            redraw();
          }
          return ok;
        },
        key === "w" || key === "h" ? 1 : 0,
      );
    }
    const info = node("div", "actions");
    info.append(node("small", "", "坐标从 0 开始，需覆盖区内全部 NPC"));
    if (!counts[t.field].length)
      info.append(
        button(
          "删除空战区",
          () => {
            mutate(() => fields.splice(t.field, 1));
            choose(Math.min(t.field, fields.length - 1));
          },
          "link remove",
        ),
      );
    zones.append(range, info);
  }
  const members = f ? counts[t.field] : actors;
  const group = node("section"),
    groupTitle = header(
      f ? "战区 " + (t.field + 1) + " 的 NPC" : "全部 NPC",
      members.length,
    );
  if (f)
    groupTitle.append(
      button("＋ 新增 NPC", () => {
        const serial = Math.max(0, ...actors.map((a) => a.serial)) + 1;
        const a: NPC = {
          serial,
          NPCID: 30000,
          ImageID: images[0],
          BornRow: f.oy,
          BornCol: f.ox,
          NickName: "新 NPC",
          IsBoss: 0,
          MoveStrategy: 3,
          BattleStrategy: 1,
          HP: 300,
          Speed: 3,
          Harm: 1,
          View: 3,
          Defense: 0,
          bounds: limits(f),
          skills: [],
        };
        if (!freeCell(f, a))
          return notice("没有空位，请调整战区范围，避开前序战区的生成范围");
        mutate(() => actors.push(a));
        choose(t.field, a);
      }),
    );
  function freeCell(range: Field, a: NPC) {
    for (let y = range.oy; y < range.oy + range.h; y++)
      for (let x = range.ox; x < range.ox + range.w; x++) {
        a.BornCol = x;
        a.BornRow = y;
        if (
          owner(fields, a) === t.field &&
          !actors.some((b) => b.BornCol === x && b.BornRow === y)
        )
          return true;
      }
    return false;
  }
  group.append(groupTitle);
  if (members.length) {
    const ul = node("div", "list");
    for (const a of members) {
      const b = selected(
        button("", () => choose(owner(fields, a), a), ""),
        a === t.actor,
      );
      b.dataset.serial = String(a.serial);
      b.append(
        node("small", "", "#" + a.serial),
        node("span", "", a.NickName),
        node("div", "grow"),
        node("small", "", a.BornRow + " 行 · " + a.BornCol + " 列"),
      );
      ul.append(b);
    }
    group.append(ul);
  } else group.append(node("p", "", "暂无 NPC"));
  root.append(group);
  const a = t.actor;
  if (a && members.includes(a)) {
    const box = node("section"),
      h = header("NPC 属性 · #" + a.serial),
      form = node("div", "fields");
    box.id = "properties";
    h.append(
      button(
        "删除 NPC",
        () => {
          if (confirm("删除 " + a.NickName + " 及其技能？")) {
            mutate(() => actors.splice(actors.indexOf(a), 1));
            choose(t.field);
          }
        },
        "link remove",
      ),
    );
    const nick = node("input");
    nick.name = "NickName";
    nick.value = a.NickName;
    nick.onchange = () => {
      mutate(() => (a.NickName = nick.value));
      const label = group.querySelector(
        '[data-serial="' + a.serial + '"] span',
      );
      if (label) label.textContent = a.NickName;
    };
    control(form, "昵称", "NickName").append(nick);
    select(
      form,
      "图像 ImageID",
      "ImageID",
      a.ImageID,
      images.map((id) => [id, ""]),
      (v) => {
        const ok = mutate(() => (a.ImageID = v));
        refresh();
        return ok;
      },
    );
    for (const [k, title] of [
      ["BornRow", "出生行"],
      ["BornCol", "出生列"],
    ] as const)
      integer(form, title, k, a[k], (v) => {
        const ok = mutate(() => changePosition(scene, a, { [k]: v }));
        if (ok) {
          refresh();
          redraw();
        }
        return ok;
      });
    select(
      form,
      "移动策略",
      "MoveStrategy",
      a.MoveStrategy,
      modes("静止", "随机游走", "随机游走", "随机游走", "追踪"),
      (v) => mutate(() => (a.MoveStrategy = v)),
    );
    integer(form, "视野 View（格）", "View", a.View, (v) =>
      mutate(() => (a.View = v)),
    );
    form.append(
      note(
        "玩家在 Bounds 内，横纵距离分别不超过视野时产生仇恨。进入战斗后统一切换为追踪。",
      ),
    );
    for (const [k, title] of [
      ["HP", "生命 HP"],
      ["Speed", "速度 Speed"],
      ["Harm", "接触伤害 Harm"],
      ["Defense", "防御 Defense"],
    ] as const)
      integer(
        form,
        title,
        k,
        a[k],
        (v) => mutate(() => (a[k] = v)),
        k === "HP" ? 1 : 0,
      );
    const { npcBaseSpeed, speedPerPoint, contact } = config.rules;
    form.append(
      note(
        "基础移速为 " +
          npcBaseSpeed +
          " + " +
          speedPerPoint +
          " × Speed 像素/秒。距离小于 28 像素时，Harm 为 0 不伤害，为 1 使用默认值 " +
          contact +
          "，其余按填入值。防御抵扣爆炸伤害。",
      ),
    );
    select(form, "首领 IsBoss", "IsBoss", a.IsBoss, modes("否", "是"), (v) =>
      mutate(() => (a.IsBoss = v)),
    );
    integer(form, "BattleStrategy", "BattleStrategy", a.BattleStrategy, (v) =>
      mutate(() => (a.BattleStrategy = v)),
    );
    integer(form, "NPCID", "NPCID", a.NPCID, (v) =>
      mutate(() => (a.NPCID = v)),
    );
    form.append(
      note(
        "当前游戏未使用 IsBoss、BattleStrategy 和 NPCID，修改仅写入配置。",
        true,
      ),
    );
    box.append(h, form);
    const bounds = node("div", "fields four"),
      bh = header("活动范围 Bounds");
    bh.classList.add("actions");
    bh.append(
      button("跟随战区", () => {
        mutate(() => (a.bounds = limits(f)));
        redraw();
      }),
    );
    for (const [k, title] of [
      ["BeginRow", "起始行"],
      ["EndRow", "结束行"],
      ["BeginCol", "起始列"],
      ["EndCol", "结束列"],
    ] as const)
      integer(bounds, title, k, a.bounds[k], (v) =>
        mutate(() =>
          changePosition(scene, a, { bounds: { ...a.bounds, [k]: v } }),
        ),
      );
    box.append(
      bh,
      bounds,
      node(
        "p",
        "",
        "黄色虚线表示活动范围，包含结束行列。可缩小到 NPC 所在格。",
      ),
    );
    root.append(box);
    const spells = node("section"),
      sh = header("技能列表", a.skills.length);
    sh.append(
      button("＋ 新增技能", () => {
        mutate(() =>
          a.skills.push(
            newSkill(names.has(21000) ? 21000 : [...names.keys()][0]),
          ),
        );
        const id = "skill-" + a.serial + "-" + (a.skills.length - 1);
        redraw();
        const panel = document.getElementById(id) as HTMLDetailsElement;
        panel.open = true;
        panel.scrollIntoView({ block: "start" });
      }),
    );
    spells.append(
      sh,
      node(
        "p",
        "",
        "进入战斗且未施法时，按列表顺序选第一个冷却就绪、满足所有条件的技能。",
      ),
    );
    const choices = [...names.entries()].sort((x, y) => x[0] - y[0]);
    a.skills.forEach((s, i) => {
      const panel = node("details"),
        title = node("summary");
      panel.id = "skill-" + a.serial + "-" + i;
      panel.open = open.has(panel.id);
      const body = node("div"),
        inputs = node("div", "fields");
      const caption = () => {
        title.textContent =
          i +
          1 +
          ".  " +
          s.id +
          " · " +
          (names.get(s.id) || "缺少定义，游戏会跳过");
      };
      caption();
      const idChoices = names.has(s.id)
        ? choices
        : [[s.id, "缺少定义"] as Choice, ...choices];
      select(
        inputs,
        "技能 ID",
        "id",
        s.id,
        idChoices,
        (v) => {
          const ok = mutate(() => (s.id = v));
          caption();
          return ok;
        },
        true,
      );
      function choice(key: keyof Skill, label: string, ...options: string[]) {
        select(inputs, label, key, s[key], modes(...options), (v) =>
          mutate(() => (s[key] = v)),
        );
      }
      function num(key: keyof Skill, label: string) {
        integer(
          inputs,
          label,
          key,
          s[key],
          (v) => mutate(() => (s[key] = v)),
          -2147483648,
        );
      }
      choice(
        "target",
        "施法点 target",
        "自身",
        "玩家",
        "玩家",
        "自身",
        "自身",
        "自身",
      );
      choice("time", "计时 time", "不限", "整局", "本次战斗", "不触发");
      num("lower", "开始 lower");
      num("upper", "结束 upper");
      inputs.append(
        note(
          "时间单位为毫秒，含开始、不含结束。整局含开场时间，切换战斗状态会重置战斗计时。time = 3 无法通过判定。",
        ),
      );
      choice("hp", "剩余生命 hp", "不限", "大于", "等于", "小于");
      num("hpLower", "生命阈值 hpLower");
      choice("total", "总仇恨 total", "不限", "大于", "写入阈值", "小于");
      num("totalLower", "总量阈值 totalLower");
      choice(
        "enmity",
        "玩家仇恨 enmity",
        "不限",
        "大于",
        "小于",
        "大于",
        "小于",
      );
      num("enmityLower", "阈值 enmityLower");
      inputs.append(
        note(
          "生命按当前 HP 数值比较。total = 2 会将总仇恨写为阈值，并判断该数值是否非零。单人模式下仇恨只来自一名玩家。",
        ),
      );
      inputs.append(
        note("以下三个上限在当前游戏中未生效，仅保存原始字段。", true),
      );
      for (const k of ["hpUpper", "totalUpper", "enmityUpper"] as const)
        num(k, k);
      const row = node("div", "actions wide");
      const move = (to: number) => {
        mutate(() => {
          a.skills.splice(i, 1);
          a.skills.splice(to, 0, s);
        });
        redraw();
      };
      if (i > 0) row.append(button("上移", () => move(i - 1)));
      if (i + 1 < a.skills.length)
        row.append(button("下移", () => move(i + 1)));
      row.append(
        button(
          "删除技能",
          () => {
            mutate(() => a.skills.splice(i, 1));
            redraw();
          },
          "link remove",
        ),
      );
      inputs.append(row);
      body.append(inputs);
      panel.append(title, body);
      spells.append(panel);
    });
    root.append(spells);
  }
  const exit = node("section"),
    pos = node("div", "fields");
  exit.append(
    header("通关出口"),
    pos,
    node("p", "", "战区清空后，玩家到达此格通关。"),
  );
  for (const [k, title, max] of [
    ["LevelRow", "出口行", level.height],
    ["LevelCol", "出口列", level.width],
  ] as const) {
    const input = integer(pos, title, k, scene.info[k], (v) =>
      mutate(() => {
        if (v >= max) throw Error("出口超出地图");
        scene.info[k] = v;
      }),
    );
    input.max = String(max - 1);
  }
  root.append(exit);
  root.scrollTop = prev;
  root
    .querySelectorAll(".list")
    .forEach((n, i) => (n.scrollTop = previousLists[i] ?? 0));
}
