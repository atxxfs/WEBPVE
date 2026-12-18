// 更换地图、造型或图标后重启 npm run dev，构建脚本只打包本关需要的资源。
export const config = {
  map: "pve18_4.json",
  player: {
    image: 7,
    // colorlist.dat 的索引，-1 保持原图，0 红 1 蓝 2 黄 3 绿 4 桃 5 橙 6 紫 7 灰。
    color: 2,
    // 使用 public/object 文件名中的数字，0 沿用角色默认部件。
    // 例如 cap1_stand 对应 cap: 1；发型与帽子冲突时优先发型。
    adorn: {
      bomb: 295,
      cap: 0,
      hair: 0,
      thadorn: 0,
      fhadorn: 0,
      ear: 0,
      eye: 0,
      mouth: 0,
      cladorn: 0,
      fpack: 0,
      npack: 0,
      footprint: 0,
      huanying: 0,
    },
    // level 为 0 关闭，1～5 开启。颜色可用 black / blue / green / purple / red / white。
    glow: {
      body: { level: 0, color: "blue" },
      bomb: { level: 0, color: "blue" },
      cap: { level: 0, color: "blue" },
      wing: { level: 0, color: "blue" },
    },
    nickname: "永恒",
    level: 30,
    hp: 4500,
    speed: 200,
    spawn: 0,
    capacity: 7,
    BombResumeSpeed: 0.7, // 秒/个，pvedata.json 的 30 级 resspeed
    range: 3,
  },
  fuseMs: 3000,
  // 客户端没有给出完整的离线结算规则。速度单位为像素/秒。
  rules: {
    blastMs: 500,
    npcInvincibleMs: 3000,
    edgeTolerance: 6,
    walkFrameMs: 100,
    idleFrameMs: 200,
    bombFrameMs: 300,
    damage: 3000,
    invincibleMs: 3000,
    hitEffect: "flash2.json", // 金色光圈。可选 baohuzhao.json 球形护罩。
    dropChance: 0,
    npcBaseSpeed: 60,
    speedPerPoint: 16,
    contact: 0,
  },
  slots: [
    { icon: 20020, name: "万能药水", tip: "", count: 10 },
    { icon: 20028, name: "嘲笑药水", tip: "", count: 10 },
    { icon: 20030, name: "盖亚之种", tip: "", count: 10 },
    { icon: 20032, name: "过期的牛奶", tip: "", count: 10 },
    { icon: 20038, name: "酷比的力量", tip: "", count: 10 },
    { icon: 20040, name: "玫瑰药水", tip: "", count: 10 },
    { icon: 20048, name: "无限的糖浆", tip: "", count: 10 },
  ],
};

export const levelDir = "config/" + config.map.replace(/\.json$/, "") + "/";
