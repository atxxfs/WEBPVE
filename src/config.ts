// 更换地图、造型或图标后重启 npm run dev，构建脚本只打包本关需要的资源。
export const config = {
  map: "pve06_8.json",
  player: {
    image: 10,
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
