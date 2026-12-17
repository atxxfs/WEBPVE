import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";

const dir = resolve("public", "config");
const sizes = readFileSync(resolve(dir, "GameCFG.ini"), "latin1").replace(
  /\r/g,
  "",
);
// QQTSection.dll FUN_1001abac / 1001a749 / 1001a3fc 写配置的相邻字节异或，逆序复原后校验 zlib 尾部及 GameCFG.ini 的声明长度。
export function decode(data, size) {
  const b = Buffer.from(data);
  if (b.length < 6 || !Number.isInteger(size) || size < 1)
    throw Error("无效配置长度");
  b[b.length - 1] ^= b[0];
  for (let i = b.length - 2; i >= 0; i--) b[i] ^= b[i + 1];
  const xml = inflateSync(b, { maxOutputLength: size });
  if (xml.length !== size) throw Error("配置长度不匹配");
  return new TextDecoder("gbk", { fatal: true }).decode(xml);
}
export function loadXml(file) {
  if (!/^(battlefield_map\d+\.dat|pvedata\.dat|errorPPP\.ini)$/.test(file))
    throw Error("未知配置文件");
  const id = file.replace(".dat", "");
  const entry =
    file === "errorPPP.ini"
      ? /propCfgSize=(\d+)/
      : new RegExp("\\[" + id + "\\]\\s*\\w+CfgSize=(\\d+)", "i");
  const size = Number(sizes.match(entry)?.[1]);
  const bytes = readFileSync(resolve(dir, file));
  // 本地 1650 的 XML 长 2404 字节，声明 2403。只允许这个文件的这一处差异。
  if (file === "battlefield_map1650.dat" && size === 2403) {
    try {
      return decode(bytes, size);
    } catch (err) {
      const xml = decode(bytes, size + 1);
      if (!xml.endsWith("</BattleMap>\r\n")) throw err;
      return xml;
    }
  }
  return decode(bytes, size);
}
// 仅匹配此版固定格式的标签与属性，不执行 XML 实体或脚本。
function attrs(text) {
  if (text === undefined) throw Error("配置缺少标签");
  return Object.fromEntries(
    [...text.matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [
      k,
      v === "" || Number.isFinite(+v) ? +v : v,
    ]),
  );
}
function props(xml) {
  const times = Object.fromEntries(
    [...xml.matchAll(/<Level(\d+)>(\d+)<\/Level\d+>/g)].map(([, k, v]) => [
      k,
      +v,
    ]),
  );
  const list = {};
  for (const [, id, head, body] of xml.matchAll(
    /<ID(\d+)\s+([^>]+)>([\s\S]*?)<\/ID\1>/g,
  )) {
    const data = attrs(head);
    const tag = (name) =>
      attrs(body.match(new RegExp("<" + name + "\\s+([^>]+)>"))?.[1] ?? "");
    list[id] = {
      id: +id,
      name: data.Name,
      tier: data.Tier,
      interval: times[data.Tier],
      initial: tag("PickedUpState").InitialInterval || 0,
      prepare: tag("PrepareState"),
      trap: tag("TrapState"),
      trigger: tag("TriggerState"),
      modifiers: Object.fromEntries(
        [...body.matchAll(/<(\w+)>(-?[\d.]+)<\/\1>/g)].map(([, k, v]) => [
          k,
          +v,
        ]),
      ),
    };
  }
  return list;
}
const table = props(loadXml("errorPPP.ini"));
export function loadBattle(filename, slots = []) {
  const num = Number(filename.match(/^pve(\d+)_\d+\.map$/i)?.[1]);
  if (!(num >= 1 && num <= 99)) throw Error("无效 PVE 地图名");
  const code = 1600 + num;
  const xml = loadXml("battlefield_map" + code + ".dat");
  const info = attrs(xml.match(/<map\s+([^>]+)>/)?.[1]);
  const fields = Array.from(xml.matchAll(/<Field\d+\s+([^>]+)>/g), (m) =>
    attrs(m[1]),
  );
  const used = new Set(slots.map((s) => s.icon));
  const actors = Array.from(
    xml.matchAll(/<NPC(\d+)\s*>([\s\S]*?)<\/NPC\1>/g),
    ([, serial, body]) => {
      const data = attrs(body.match(/<NPCInfo\s+([^>]+)>/)?.[1]);
      const bounds = attrs(body.match(/<NPCBounds\s+([^>]+)>/)?.[1]);
      const skills = Array.from(
        body.matchAll(/<Skills\d+\s+([^>]+)>/g),
        (m) => {
          const s = attrs(m[1]);
          used.add(s.SkiLLID);
          return {
            id: s.SkiLLID,
            target: s.SkillTrigger,
            time: s.TimeTrigger,
            lower: s.TimeLower,
            upper: s.TimeUpper,
            hp: s.HPTrigger,
            hpLower: s.HPLower,
            hpUpper: s.HPUpper,
            total: s.GEnmityTrigger,
            totalLower: s.GEnmityLower,
            totalUpper: s.GEnmityUpper,
            enmity: s.EnmityTrigger,
            enmityLower: s.EnmityLower,
            enmityUpper: s.EnmityUpper,
          };
        },
      );
      if (skills.length !== Number(body.match(/SkillNums="(\d+)"/)?.[1]))
        throw Error("技能数不符 NPC" + serial);
      return { ...data, serial: +serial, bounds, skills };
    },
  );
  if (
    actors.length !== Number(xml.match(/NPCNum="(\d+)"/)?.[1]) ||
    fields.length !== Number(xml.match(/BattleNum="(\d+)"/)?.[1])
  )
    throw Error("战场计数不符 " + filename);
  const abilities = {};
  for (const id of used) {
    if (!table[id]) {
      if (slots.some((s) => s.icon === id))
        throw Error("config/errorPPP.ini 缺少道具 " + id);
      console.warn(
        filename + " 缺少技能 " + id + "，保留 NPC 配置并跳过该技能",
      );
      continue;
    }
    abilities[id] = table[id];
  }
  const levels = Array.from(
    loadXml("pvedata.dat").matchAll(/<lev_(\d+)\s+([^>]+)>/g),
    (m) => ({ ...attrs(m[2]), level: +m[1] }),
  );
  return { code, info, fields, actors, abilities, levels };
}
