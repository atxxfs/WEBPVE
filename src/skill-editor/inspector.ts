import { icon } from "../eff-editor/icons.ts";
import { audio, effects } from "../resources.ts";
import { keys } from "../session.ts";
import {
  animationFields,
  listModifiers,
  modifierNames,
  sections,
  validModifier,
  type Catalog,
  type Skill,
  type State,
} from "./model.ts";

const labels: Record<string, string> = {
  LifeTime: "存留时间 (ms)",
  DisplayOffsetY: "显示偏移 Y",
  DisplayOffsetX: "显示偏移 X",
  PickUpCondition: "拾取条件",
  PropNum: "数量",
  InitialInterval: "初始等待 (ms)",
  DropCondition: "掉落条件",
  UsePropCondition: "使用条件",
  GameMode: "游戏模式",
  PrepareAction: "准备动作",
  PrepareAnim: "准备动画",
  PrepareTime: "准备时间 (ms)",
  OffsetY: "偏移 Y",
  OffsetX: "偏移 X",
  HintAinm: "提示动画",
  HintShape: "提示形状",
  HintFactor: "提示范围 (格)",
  SoundRes: "音效",
  AffectTime: "持续时间 (ms)",
  PropAffectObject: "影响对象",
  IsHide: "隐藏",
  CanDestroyed: "可被摧毁",
  TrapEffect: "陷阱动画",
  MaxMoveDistance: "最大距离 (格)",
  MoveSpeed: "移速 (px/s)",
  IsIgniteBomb: "引爆糖泡",
  DestroyMapItemPower: "破坏物件数",
  AnimID: "飞行动画",
  MoveType: "移动类型",
  HitPlayerPower: "命中人数",
  Delay: "生效延迟 (ms)",
  AffectCount: "生效次数",
  PropAffectShap: "影响形状",
  AffectFactor: "作用范围 (格)",
  InjureFactor: "伤害系数",
  DestroyMapItem: "破坏物件",
  RestorePlayerAttr: "恢复属性",
  FireAction: "释放动作",
  FireAnim: "释放动画",
  FireAnimOffsetY: "释放偏移 Y",
  FireAnimOffsetX: "释放偏移 X",
  InjuredAction: "受伤动作",
  AffectAnim: "受击动画",
  AffectAnimOffsetY: "受击偏移 Y",
  AffectAnimOffsetX: "受击偏移 X",
  GridsAnim: "格子动画",
  AffectSoundRes: "命中音效",
  SceneSoundRes: "场景音效",
  PropAffectState: "影响状态",
};
const shape = ["方形", "前方直线", "前方横扫", "中心横扫"];
const choices: Record<string, string[]> = {
  PropAffectShap: shape,
  HintShape: shape,
  PropAffectObject: [
    "自己",
    "单个友方",
    "单个敌方",
    "全部友方",
    "全部敌方",
    "所有角色",
  ],
};
const flags = new Set([
  "IsHide",
  "CanDestroyed",
  "IsIgniteBomb",
  "DestroyMapItem",
  "RestorePlayerAttr",
]);
const sounds = audio
  .filter((p) => p.startsWith("sound/"))
  .map((p) => p.slice(6));
const missiles = [
  ...new Set(
    effects.map((e) => e.replace(/_(RIGHT|UP|LEFT|DOWN)\.json$/i, ".json")),
  ),
];
const attributes: Record<string, string> = {
  HP: "生命变化",
  SpeedDel: "速度变化",
  Defence: "防御",
  Enmity: "仇恨",
  BombResumeSpeed: "糖泡恢复",
  PVEBombPower: "糖泡强度",
  BombPowerDel: "糖泡威力",
  BombCountDel: "糖泡数量",
  Invincible: "无敌",
  Relive: "复活",
  TouchHarmValue: "接触伤害",
  CanUseMoveKey: "移动键",
  CanUseBombKey: "放泡键",
  CanUseItemKey: "道具键",
  IsReversalControl: "反向控制",
  IsSlip: "滑行",
  SetCurPercentHP: "当前生命比例",
  SetTotalPercentHP: "总生命比例",
  UnchainProps: "解除技能",
  ImmunityProps: "免疫技能",
  SpecialAvatarType: "变身形象",
};

function field(
  section: string,
  key: string,
  value: string | number,
  update: (v: number | string) => void,
) {
  const name = section + "." + key;
  const group = document.createElement(flags.has(key) ? "div" : "label");
  group.title = name;
  group.textContent = labels[key] ?? key;
  if (flags.has(key)) {
    const row = document.createElement("div");
    row.className = "switches";
    ["否", "是"].forEach((label, i) => {
      const option = document.createElement("label"),
        radio = document.createElement("input");
      option.textContent = label;
      radio.type = "radio";
      radio.name = name;
      radio.value = String(i);
      radio.checked = value === i;
      radio.setAttribute("aria-label", labels[key] + " · " + label);
      radio.onchange = () => update(i);
      option.append(radio);
      row.append(option);
    });
    group.append(row);
    return group;
  }
  const files = key.endsWith("SoundRes")
    ? sounds
    : key === "AnimID"
      ? missiles
      : animationFields.has(key)
        ? effects
        : null;
  if (files || choices[key]) {
    const select = document.createElement("select");
    select.name = name;
    if (files) {
      group.className = "wide";
      select.add(new Option("无", "0"));
      for (const f of new Set([...files, ...(value ? [String(value)] : [])]))
        select.add(new Option(f, f));
    } else
      choices[key].forEach((title, i) =>
        select.add(new Option(i + " · " + title, String(i))),
      );
    select.value = String(value);
    select.onchange = () =>
      update(
        files && select.value !== "0" ? select.value : Number(select.value),
      );
    group.append(select);
  } else {
    const input = document.createElement("input");
    input.name = name;
    input.type = "number";
    input.required = true;
    input.step = key === "InjureFactor" ? "any" : "1";
    if (!key.includes("Offset") && key !== "InjureFactor") input.min = "0";
    input.value = String(value);
    input.oninput = () => update(input.valueAsNumber);
    group.append(input);
  }
  return group;
}

export function inspector(
  root: HTMLElement,
  skill: Skill,
  catalog: Catalog,
  changed: () => void,
) {
  const open = new Set(
    [...root.querySelectorAll("details[open]")].map((d) => d.id),
  );
  const first = !root.childElementCount;
  root.replaceChildren();
  function panel(id: string, label: string) {
    const details = document.createElement("details"),
      summary = document.createElement("summary"),
      code = document.createElement("small"),
      body = document.createElement("div");
    details.id = id;
    details.open = first
      ? id === "modifiers" || id === "PrepareState"
      : open.has(id);
    summary.textContent = label;
    code.textContent = id;
    summary.append(code);
    body.className = "fields two";
    details.append(summary, body);
    root.append(details);
    return body;
  }
  const mods = panel("modifiers", "属性修饰");
  mods.className = "mods";
  const names = modifierNames(catalog);
  const defaultValue = (k: string) =>
    listModifiers.has(k) ? "21000" : k === "HP" ? -100 : 0;
  function drawMods() {
    const values: State = skill.modifiers ?? {};
    mods.replaceChildren();
    for (const [key, value] of Object.entries(values)) {
      const row = document.createElement("div"),
        type = document.createElement("select"),
        input = document.createElement("input"),
        remove = document.createElement("button");
      row.className = "mod";
      type.setAttribute("aria-label", "修饰属性");
      type.title = key;
      for (const k of names) {
        const option = new Option(k + " · " + attributes[k], k);
        option.disabled = k !== key && Object.hasOwn(values, k);
        type.add(option);
      }
      type.value = key;
      type.onchange = () => {
        delete values[key];
        values[type.value] = defaultValue(type.value);
        drawMods();
        changed();
      };
      const list = listModifiers.has(key);
      input.name = "modifiers." + key;
      input.required = true;
      input.setAttribute("aria-label", key + " 数值");
      if (list) {
        input.className = "ids";
        input.placeholder = "技能 ID，用英文逗号分隔";
        input.title = input.placeholder;
      } else if (key !== "Enmity") {
        input.type = "number";
        input.step = "any";
      }
      input.value = String(value);
      input.oninput = () => {
        const v =
          list || (key === "Enmity" && input.value.startsWith("+"))
            ? input.value
            : input.value === ""
              ? NaN
              : Number(input.value);
        values[key] = v;
        input.setCustomValidity(
          validModifier(key, v)
            ? ""
            : list
              ? "请填写由英文逗号分隔的技能 ID"
              : "请输入有效数值",
        );
        changed();
      };
      remove.className = "plain danger";
      remove.innerHTML = icon("trash");
      remove.title = "移除 " + key;
      remove.setAttribute("aria-label", remove.title);
      remove.onclick = () => {
        delete values[key];
        drawMods();
        changed();
      };
      row.append(type, input, remove);
      mods.append(row);
    }
    const add = document.createElement("button");
    add.id = "add";
    add.innerHTML = icon("plus") + "添加属性";
    add.className = "accent";
    const available = ["HP", ...names].find((k) => !Object.hasOwn(values, k));
    add.disabled = !available;
    add.onclick = () => {
      if (!available) return;
      values[available] = defaultValue(available);
      skill.modifiers = values;
      drawMods();
      changed();
    };
    mods.append(add);
  }
  drawMods();
  for (const section of keys(sections)) {
    const body = panel(section, sections[section]);
    const defaults = catalog.template[section];
    // 缺省区块只在第一次编辑时补齐，不改变仅打开再另存的记录。
    for (const [key, fallback] of Object.entries(defaults)) {
      body.append(
        field(section, key, skill[section]?.[key] ?? fallback, (v) => {
          if (!skill[section])
            Object.assign(skill, { [section]: structuredClone(defaults) });
          const state: State = skill[section]!;
          state[key] = v;
          changed();
        }),
      );
    }
  }
  root.scrollTop = 0;
}
