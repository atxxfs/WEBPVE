export const parts = {
  bomb: "糖泡",
  cap: "帽子",
  hair: "发型",
  thadorn: "头饰",
  fhadorn: "额饰",
  ear: "耳饰",
  eye: "眼饰",
  mouth: "嘴饰",
  cladorn: "服饰",
  fpack: "翅膀",
  npack: "背饰",
  footprint: "足迹",
  huanying: "幻影",
};
export const lights = { body: "身体", bomb: "糖泡", cap: "帽子", wing: "翅膀" };
export const colors = {
  black: "#344362",
  blue: "#2895ff",
  green: "#3bd786",
  purple: "#b275f8",
  red: "#fc5364",
  white: "#fff",
};
export type Part = keyof typeof parts;
export type Light = keyof typeof lights;
export type Stats = {
  level: number;
  hp: number;
  speed: number;
  bombnum: number;
  resspeed: number;
};
export type Slot = { icon: number; name: string; tip: string; count: number };
export function emptySlot(): Slot {
  return { icon: 0, name: "", tip: "", count: 0 };
}
export function keys<T extends object>(obj: T) {
  return Object.keys(obj) as (keyof T)[];
}

export function newSession() {
  return {
    map: "pve18_4.json",
    player: {
      image: 7,
      color: 2,
      level: 30,
      adorn: Object.fromEntries(
        keys(parts).map((k) => [k, k === "bomb" ? 295 : 0]),
      ) as Record<Part, number>,
      glow: Object.fromEntries(
        keys(lights).map((k) => [k, { level: 0, color: "blue" }]),
      ) as Record<Light, { level: number; color: keyof typeof colors }>,
      hp: 0,
      speed: 0,
      capacity: 0,
      BombResumeSpeed: 0,
    },
    slots: [20020, 20028, 20030, 20032, 20038, 20040, 20048].map((icon) => ({
      icon,
      count: 10,
      name: "",
      tip: "",
    })),
    settings: { music: 22, sound: 62, showNames: false },
  };
}
export type Session = ReturnType<typeof newSession>;
export function equip(
  adorn: Session["player"]["adorn"],
  part: Part,
  id: number,
) {
  adorn[part] = id;
  if (id && part === "cap") adorn.hair = 0;
  if (id && part === "hair") adorn.cap = 0;
}

// 等级表以档位计速。以原有 30 级的移动速度为锚点，和技能共用每档增量。
export function levelStats(levels: Stats[], level: number, step: number) {
  const row = levels[level];
  if (!row || row.level !== level || level < 1 || level > 30)
    throw Error("找不到等级 " + level);
  return {
    level,
    hp: row.hp,
    speed: 200 + (row.speed - levels[30].speed) * step,
    capacity: row.bombnum,
    BombResumeSpeed: row.resspeed,
  };
}

// _code/res/uiRes/levelCFG.py，主等级每六级更换一次。
export function levelIcons(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 180)
    throw Error("无效图标等级 " + level);
  const main = Math.ceil(level / 6);
  const prefix =
    main === 10
      ? "a"
      : main === 20
        ? "b"
        : main <= 19
          ? "t"
          : main <= 23
            ? "c"
            : main <= 26
              ? "d"
              : main <= 29
                ? "e"
                : "f";
  return {
    medal: "ui/level/medal/" + String(main).padStart(3, "0"),
    tie: "ui/level/tie/" + prefix + "0" + (((level - 1) % 6) + 1),
  };
}

export const storageKey = "webpve.lobby.v1";
export function save(s: Session) {
  const { image, color, adorn, glow, level } = s.player;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        map: s.map,
        image,
        color,
        adorn,
        glow,
        level,
        slots: s.slots.map(({ icon, count }) => ({ icon, count })),
        settings: s.settings,
      }),
    );
  } catch {
    return false;
  }
  return true;
}
export function restore(
  s: Session,
  maps: string[],
  images: number[],
  options: Record<Part, number[]>,
  items: Slot[],
) {
  let v;
  try {
    v = JSON.parse(localStorage.getItem(storageKey) ?? "{}") ?? {};
  } catch {
    v = {};
  }
  const p = s.player;
  function bounded(n: number, min: number, max: number, fallback: number) {
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  }
  if (maps.includes(v.map)) s.map = v.map;
  if (images.includes(v.image)) p.image = v.image;
  p.color = bounded(v.color, -1, 7, p.color);
  p.level = bounded(v.level, 1, 30, p.level);
  for (const k of keys(parts))
    if (options[k].includes(v.adorn?.[k])) equip(p.adorn, k, v.adorn[k]);
  for (const k of keys(lights)) {
    const g = v.glow?.[k];
    p.glow[k].level = bounded(g?.level, 0, 5, 0);
    if (keys(colors).includes(g?.color)) p.glow[k].color = g.color;
  }
  s.slots = s.slots.map((slot, i) => {
    const value = v.slots?.[i];
    if (value?.icon === 0) return emptySlot();
    const item =
      items.find((o) => o.icon === value?.icon) ??
      items.find((o) => o.icon === slot.icon) ??
      items[0];
    return { ...item, count: bounded(value?.count, 0, 99, slot.count) };
  });
  for (const k of ["music", "sound"] as const)
    s.settings[k] = bounded(v.settings?.[k], 0, 100, s.settings[k]);
  s.settings.showNames = v.settings?.showNames === true;
}
