import { cues, type SoundBank } from "./cues.ts";
import { url } from "./resources.ts";

// 每个事件使用独立的播放源，重叠的音效共享已解码的样本。
export class GameAudio {
  private ctx = new AudioContext();
  private master = this.ctx.createGain();
  private buffers = new Map<string, AudioBuffer>();
  private active = new Set<AudioBufferSourceNode>();
  private music?: AudioBufferSourceNode;
  private song = "";
  muted = false;
  soundVolume = 0.62;
  musicVolume = 0.22;
  constructor() {
    this.master.connect(this.ctx.destination);
  }
  async load(bank: SoundBank, done: () => void) {
    this.song = bank.music.toLowerCase();
    for (const key of this.buffers.keys())
      if (!bank.files[key]) this.buffers.delete(key);
    await Promise.all(
      Object.entries(bank.files).map(async ([key, path]) => {
        try {
          if (this.buffers.has(key)) return;
          const response = await fetch(url(path));
          if (!response.ok) throw Error(path);
          this.buffers.set(
            key,
            await this.ctx.decodeAudioData(await response.arrayBuffer()),
          );
        } catch (err) {
          console.warn("无法加载音频", path, err);
        } finally {
          done();
        }
      }),
    );
  }
  unlock() {
    if (this.ctx.state !== "running")
      void this.ctx.resume().catch((err) => console.warn("音频未启用", err));
  }
  play(name: string, loop = false) {
    const buffer = this.buffers.get(name.toLowerCase());
    if (!buffer) return;
    const node = this.ctx.createBufferSource(),
      gain = this.ctx.createGain();
    node.buffer = buffer;
    node.loop = loop;
    gain.gain.value =
      loop || name.endsWith(".ogg") ? this.musicVolume : this.soundVolume;
    node.connect(gain).connect(this.master);
    this.active.add(node);
    node.onended = () => {
      this.active.delete(node);
      node.disconnect();
      gain.disconnect();
    };
    node.start();
    return node;
  }
  start() {
    this.stop();
    this.unlock();
    this.music = this.play(this.song, true);
    this.play(cues.ready);
  }
  stop() {
    for (const n of this.active) n.stop();
    this.active.clear();
    this.music = undefined;
  }
  finish(won: boolean) {
    this.music?.stop();
    this.music = undefined;
    this.play(won ? "PlayerWin.ogg" : "PlayerLoss.ogg");
  }
  pause(paused: boolean) {
    if (paused) void this.ctx.suspend();
    else this.unlock();
  }
  toggle() {
    this.muted = !this.muted;
    this.master.gain.value = this.muted ? 0 : 1;
  }
}
