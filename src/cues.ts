// Client 005c87b0, 00610ba0, 00606f28, 00606606 (0xfa7).
export const cues = {
  ready: "ReadyGo.wav",
  place: "X09_01.wav",
  explode: "X10_01.wav",
  playerDeath: "X12_01.wav",
  npcDeath: "X35_01.wav",
  inventory: "uiNormal.wav",
  leave: "uiLeave.wav",
} as const;
export type SoundBank = { music: string; files: Record<string, string> };
