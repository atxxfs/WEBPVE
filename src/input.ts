const arrows = ["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"];
export function arrowDirection(code: string) {
  return arrows.indexOf(code);
}
export class Directions {
  held = new Set<string>();
  pending = -1;
  isArrow(code: string) {
    return arrows.includes(code);
  }
  down(code: string) {
    if (!this.isArrow(code) || this.held.has(code)) return;
    this.held.add(code);
    this.pending = arrows.indexOf(code);
  }
  up(code: string) {
    this.held.delete(code);
    // 即使新键在同一个绘制帧内松开，下一逻辑步也会收到一次转向。
  }
  read() {
    const d = this.pending;
    this.pending = -1;
    return d >= 0 ? d : arrows.indexOf([...this.held].at(-1) ?? "");
  }
  clear() {
    this.held.clear();
    this.pending = -1;
  }
}
