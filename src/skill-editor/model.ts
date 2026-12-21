import type { Items } from "../battle.ts";

export const filename = "errorPPPExtra.json";
export const sections = {
  PrepareState: "施法准备",
  TriggerState: "触发与命中",
  MoveState: "飞行",
  TrapState: "陷阱",
  UnPickUpState: "拾取前",
  PickedUpState: "拾取后",
};
export type Section = keyof typeof sections;
export type State = Record<string, number | string>;
export type Skill = Items["items"][number] & Partial<Record<Section, State>>;
export type Catalog = {
  template: Omit<Skill, "id"> & Record<Section, State>;
  items: Skill[];
  intervals: Items["intervals"];
};

export function nextId(saved: Skill[]) {
  const taken = new Set(saved.map((s) => s.id));
  for (let id = 22000; id <= 22999; id++) if (!taken.has(id)) return id;
  throw Error("22000～22999 已全部使用");
}

export function draft(
  catalog: Catalog,
  saved: Skill[],
  source: Omit<Skill, "id"> = catalog.template,
): Skill {
  return { ...structuredClone(source), id: nextId(saved) };
}

export const animationFields = new Set([
  "PrepareAnim",
  "HintAinm",
  "TrapEffect",
  "AnimID",
  "FireAnim",
  "AffectAnim",
  "GridsAnim",
  "FireAction",
]);
export const listModifiers = new Set(["UnchainProps", "ImmunityProps"]);
export function modifierNames(catalog: Catalog) {
  return [
    ...new Set(
      catalog.items.flatMap((item) => Object.keys(item.modifiers ?? {})),
    ),
  ].sort();
}

function object(
  value: unknown,
  path: string,
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(path + " 必须是对象");
}
function fields(
  value: Record<string, unknown>,
  schema: object,
  path: string,
  optional: string[] = [],
) {
  for (const key of Object.keys(value))
    if (!Object.hasOwn(schema, key)) throw Error(path + " 含未知字段 " + key);
  for (const key of Object.keys(schema))
    if (!optional.includes(key) && !Object.hasOwn(value, key))
      throw Error(path + " 缺少字段 " + key);
}

function validField(key: string, v: unknown) {
  if (animationFields.has(key))
    return v === 0 || (typeof v === "string" && /^[^/\\:]+\.json$/i.test(v));
  if (key.endsWith("SoundRes"))
    return (
      v === 0 || (typeof v === "string" && /^[^/\\:]+\.(wav|ogg|mp3)$/i.test(v))
    );
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  if (key === "InjureFactor") return true;
  if (!Number.isSafeInteger(v)) return false;
  if (
    [
      "IsHide",
      "CanDestroyed",
      "IsIgniteBomb",
      "RestorePlayerAttr",
      "DestroyMapItem",
    ].includes(key)
  )
    return v === 0 || v === 1;
  if (key === "PropAffectShap" || key === "HintShape") return v >= 0 && v <= 3;
  if (key === "PropAffectObject") return v >= 0 && v <= 5;
  return key.includes("Offset") || v >= 0;
}

export function validModifier(key: string, v: unknown) {
  if (listModifiers.has(key))
    return typeof v === "string" && /^\d+(,\d+)*$/.test(v);
  if (key === "Enmity" && typeof v === "string")
    return /^[+-]?\d+$/.test(v) && Number.isSafeInteger(Number(v));
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  if (key === "SpecialAvatarType") return Number.isSafeInteger(v) && v >= 0;
  if (key === "SetCurPercentHP" || key === "SetTotalPercentHP") return v >= 0;
  return true;
}

// 校验整份文件之后再切换集合。字段名沿用原表拼写，包括 HintAinm 和 PropAffectShap。
export function validate(items: unknown, catalog: Catalog): Skill[] {
  if (!Array.isArray(items)) throw Error("items 必须是数组");
  const ids = new Set<number>(),
    keys = new Set(modifierNames(catalog));
  const schema = { id: 0, ...catalog.template };
  for (const [i, item] of items.entries()) {
    const path = "items[" + i + "]";
    object(item, path);
    fields(item, schema, path, ["TrapState", "MoveState", "modifiers"]);
    const { id, Name, Tier, Description, modifiers } = item;
    if (typeof id !== "number" || !/^22\d{3}$/.test(String(id)))
      throw Error(path + ".id 必须为 22000～22999 的五位整数");
    if (ids.has(id)) throw Error("技能 ID 重复 " + id);
    ids.add(id);
    if (typeof Name !== "string" || !Name.trim())
      throw Error(path + ".Name 不能为空");
    if (typeof Description !== "string" && Description !== 0)
      throw Error(path + ".Description 应为文本或 0");
    if (typeof Tier !== "number" || !Object.hasOwn(catalog.intervals, Tier))
      throw Error(path + ".Tier 未配置冷却时间");
    for (const section of Object.keys(sections) as Section[]) {
      const values = item[section],
        where = path + "." + section;
      if (values === undefined) continue;
      object(values, where);
      fields(
        values,
        catalog.template[section],
        where,
        section === "TriggerState" ? ["PropAffectState"] : [],
      );
      for (const [key, v] of Object.entries(values))
        if (!validField(key, v)) throw Error(where + "." + key + " 的值无效");
    }
    if (modifiers !== undefined) {
      object(modifiers, path + ".modifiers");
      for (const [key, v] of Object.entries(modifiers)) {
        if (!keys.has(key)) throw Error(path + ".modifiers 含未知字段 " + key);
        if (!validModifier(key, v))
          throw Error(path + ".modifiers." + key + " 的值无效");
      }
    }
  }
  return items as Skill[];
}

export function importExtra(name: string, raw: string, catalog: Catalog) {
  if (name !== filename) throw Error("文件名和扩展名必须是 " + filename);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("文件不是有效的 JSON");
  }
  object(data, "文件");
  fields(data, { items: [] }, "文件");
  return validate(data.items, catalog);
}
export function serialize(saved: Skill[], catalog: Catalog) {
  return JSON.stringify({ items: validate(saved, catalog) }, null, 2) + "\n";
}
