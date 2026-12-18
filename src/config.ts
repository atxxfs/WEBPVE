// 更换地图、造型或图标后重启 npm run dev，构建脚本只打包本关需要的资源。
export const config = {
  map: "pve22_4.json",
  player: {
    image: 10,
    nickname: "永恒",
    level: 30,
    hp: 4500,
    speed: 200,
    spawn: 0,
    capacity: 7,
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
    { icon: 20044, name: "小体力药水", tip: "恢复 500 点体力", count: 10 },
    { icon: 20043, name: "大体力药水", tip: "恢复 2000 点体力", count: 10 },
    { icon: 20047, name: "无敌药剂", tip: "暂时免伤", count: 2 },
    { icon: 20027, name: "超强的泻药", tip: "消耗体力，暂时加速", count: 2 },
    { icon: 20039, name: "力量药水", tip: "20 秒内糖泡伤害 +300", count: 1 },
    { icon: 20009, name: "减速陷阱", tip: "踩中后减速", count: 1 },
  ],
};

export const levelDir = "config/" + config.map.replace(/\.json$/, "") + "/";
