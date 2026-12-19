import { type Board } from "./map.ts";
import type { Trigger } from "./skills.ts";

export type Mind = {
  strategy: number;
  previous: number;
  battle: boolean;
  elapsed: number;
  enmity: number;
  total: number;
  path: number[];
  left: number;
  top: number;
  width: number;
  height: number;
};

// FUN_005bc67a，单机只需记录一个玩家的仇恨。
export function addEnmity(m: Mind, delta: number) {
  m.enmity = Math.max(0, m.enmity + delta);
}

// FUN_005bad90 / 5bbbff / 5bade5。在范围内的有效目标贡献仇恨，切换时重置计时并清路径。
export function consider(m: Mind, x: number, y: number, state: number) {
  const valid =
    state !== 7 &&
    state !== 12 &&
    (x - m.left) >>> 0 <= m.width &&
    (y - m.top) >>> 0 <= m.height;
  m.total = valid ? m.enmity : 0;
  if (m.battle === m.total > 0) return;
  m.battle = !m.battle;
  if (m.battle) {
    m.previous = m.strategy;
    m.strategy = 4;
  } else m.strategy = m.previous;
  m.elapsed = 0;
  m.path = [];
}

// FUN_005bbd73 依次调用 5bbdb8 / 5bbdf3 / 5bbe55 / 5bbe9f 和道具就绪检查。
// 仅单人，最大和最小仇恨均为该玩家的值。
export function canCast(
  m: Mind,
  hp: number,
  now: number,
  ready: boolean,
  t: Trigger,
) {
  const clock = t.time === 1 ? now : m.elapsed;
  const time =
    t.time === 0 ||
    ((t.time === 1 || t.time === 2) && clock >= t.lower && clock < t.upper);
  const life = [true, hp > t.hpLower, hp === t.hpLower, hp < t.hpLower][t.hp];
  // 反编译中 mode 2 写回总仇恨，按原分支保留副作用。
  if (t.total === 2) m.total = t.totalLower;
  const total = [
    true,
    m.total > t.totalLower,
    m.total !== 0,
    m.total < t.totalLower,
  ][t.total];
  const high = m.enmity > t.enmityLower,
    low = m.enmity < t.enmityLower;
  return !!(
    time &&
    life &&
    total &&
    [true, high, low, high, low][t.enmity] &&
    ready
  );
}

// FUN_005bb686：策略 3 的随机目标只相邻一格。
export function wander(board: Board, at: number, random: number) {
  const dest = board.next(at, [2, 0, 1, 3][(random % 1000) & 3]);
  return dest < 0 ? at : dest;
}

// FUN_005f10d3 / 5f125b / 5f1410 / 5f14f0，大图搜索最多展开 500 次。
// 5f1383 反编译缺失比较，按 0x5f1399 的指令，对相等代价保留键序靠后的节点。
// 坐标键高字节是列。返回值省去已在脚下的起点，空路径表示停下（方向 9）。
export function route(
  board: Board,
  from: number,
  to: number,
  pass: (i: number, d: number) => boolean,
) {
  if (from === to || to < 0) return [];
  const queue = [from],
    cost = new Map([[from, 0]]),
    parent = new Map<number, number>();
  // instructions.jsonl 005f13c4 取 max(|dx|, |dy|)，005f13fd 用列作键的高字节。
  const tx = board.x(to),
    ty = board.y(to);
  const score = (i: number) =>
    cost.get(i)! +
    Math.max(Math.abs(board.x(i) - tx), Math.abs(board.y(i) - ty));
  const key = (i: number) => board.x(i) * 256 + board.y(i);
  for (let round = 0; queue.length && round < 500; round++) {
    let best = 0;
    for (let k = 1; k < queue.length; k++) {
      const a = queue[k],
        b = queue[best];
      if (score(a) < score(b) || (score(a) === score(b) && key(a) > key(b)))
        best = k;
    }
    const i = queue.splice(best, 1)[0];
    if (i === to || parent.has(to)) {
      const steps = [];
      for (let j = to; j !== from; j = parent.get(j)!) steps.push(j);
      return steps.reverse();
    }
    for (const d of [1, 3, 2, 0]) {
      if (!board.pass(i, 0x80 + d)) continue;
      const j = board.next(i, d),
        next = cost.get(i)! + 1;
      if (j < 0 || (cost.get(j) ?? 9999) <= next || !pass(j, d)) continue;
      parent.set(j, i);
      cost.set(j, next);
      if (!queue.includes(j)) queue.push(j);
    }
  }
  return [];
}
