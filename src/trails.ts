type Point = { x: number; y: number; dir: number };
type Sample = Point & { time: number };

// 00447210 / 00446b30 / 00446df0，前一个落点距新位置任一轴达到 29 像素时留下足迹。
// 00425020 对行走中的全部适配器传入两倍步长。
export class Trails {
  prints: Sample[] = [];
  private clock = 0;
  private last?: Point;
  private next = 0;
  private history: Sample[] = [];
  private count = 0;
  get printTime() {
    return this.clock;
  }
  update(now: number, dt: number, p: Point, walking: boolean, hidden: boolean) {
    this.clock += dt * (walking ? 2 : 1);
    this.prints = this.prints.filter((mark) => this.clock - mark.time <= 900);
    const here = { x: Math.trunc(p.x), y: Math.trunc(p.y), dir: p.dir };
    if (!this.last || hidden) this.last = here;
    else if (
      walking &&
      (Math.abs(here.x - this.last.x) >= 29 ||
        Math.abs(here.y - this.last.y) >= 29)
    ) {
      this.prints.unshift({ ...this.last, dir: p.dir, time: this.clock });
      if (this.prints.length > 6) this.prints.pop();
      this.last = here;
    }
    // 01137100 / 0044b3ed 记录 13 个世界坐标，停止后逐次减少有效样本。
    if (now < this.next) return;
    this.next = now - this.next >= 33 ? now + 33 : this.next + 33;
    if (walking && !hidden) {
      this.history.unshift({ ...here, time: now });
      if (this.history.length > 13) this.history.pop();
      this.count = Math.min(13, this.count + 1);
    } else if (this.count > 0 && --this.count < 6) {
      this.count = 0;
      this.history.length = 0;
    }
  }
  shadows() {
    // 原版回读 (6-i)*(i+1)，最后两项都取第 12 个历史点。
    return [6, 10, 12, 12]
      .filter((delay) => delay < this.count)
      .map((delay) => this.history[delay - 1])
      .reverse();
  }
  inFront(y: number) {
    return (this.history[3]?.y ?? y) > y + 1;
  }
}
