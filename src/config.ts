import { newSession } from "./session.ts";

const session = newSession();
export const config = {
  ...session,
  player: {
    ...session.player,
    nickname: "永恒",
    spawn: 0,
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
    contact: 1,
  },
};
