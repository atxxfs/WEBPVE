// 005eee71 的地图格相对原点为 (+8,+21)。Web 地图从 (0,0) 开始，
// 统一把客户端坐标换到该坐标系，避免角色各部件分别补偿一次。
export function anchor(x: number, y: number) {
  const left = Math.trunc(x) - 8,
    top = Math.trunc(y) - 21;
  return {
    x: left + 10,
    y: top + 30, // 005b514e 人物与 flash2，部件原点由 00425ca0 定义
    arrowX: left + 10,
    arrowY: top - 44,
    hpX: left - 5,
    hpY: top - 60,
    plateX: left - 21 - 12,
    plateY: top - 78 + 1, // 005d2f2b / 005c48d9
    labelX: left + 9,
    labelY: top - 71,
  };
}
// 以世界格排序，横向只占一个行距以内，避免镜头裁剪、精灵复用改变顺序。
export function depth(col: number, row: number, width: number) {
  return (row + 1) * 40 - (col * 32) / width;
}

export function nicknameWidth(text: string) {
  // 005d301d 以 GBK 字节数乘 3 作半宽。
  return [...text].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 3 : 6), 0);
}
