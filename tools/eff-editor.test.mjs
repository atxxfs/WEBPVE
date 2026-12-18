import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import {
  createTrack,
  duration,
  encode,
  insertKey,
  parseEffect,
} from "../src/eff-editor/model.ts";
import { readEffect } from "../src/effect.ts";

test("每个 v9 样本均可无损导出并由游戏加载", () => {
  for (const file of readdirSync("public/effect").filter((f) =>
    /\.json$/i.test(f),
  )) {
    const text = readFileSync("public/effect/" + file, "utf8");
    const data = parseEffect(text);
    const saved = encode(data);
    assert.deepEqual(JSON.parse(saved), JSON.parse(text), file);
    assert.equal(
      readEffect(JSON.parse(saved)).duration,
      duration(data[1]),
      file,
    );
  }
});
test("插值新增独立节点并保留层级、保留参数和全局标志", () => {
  const track = createTrack(7, 10);
  track[0][1][3] = -5;
  track[0][3] = [2];
  track[0][5] = [5, -10];
  const keys = track[1];
  keys[1][1] = [[10, 20, 30], [2, 3], 90, [0, 0, 0], 0];
  const mid = insertKey(keys, 500);
  assert.deepEqual(mid, [
    500,
    [[5, 10, 15], [1.5, 2], 45, [128, 128, 128], 0.5],
  ]);
  assert.throws(() => insertKey(keys, 500));
  assert.equal(keys.length, 3);
  const data = [9, [track], [2, 7]];
  const saved = encode(data);
  assert.deepEqual(parseEffect(saved), data);
  assert.equal(readEffect(JSON.parse(saved)).sample(500).tint, 0x808080);
});
test("排序上传的节点并拒绝非法时间、帧间隔和表达式", () => {
  const track = createTrack(8, 4);
  const data = [9, [track], [0, 0]];
  track[1].reverse();
  assert.deepEqual(
    parseEffect(encode(data))[1][0][1].map((k) => k[0]),
    [0, 400],
  );
  for (const ms of [0, -1, 2.5]) {
    track[1][0][0] = ms;
    assert.throws(() => parseEffect(encode(data)));
  }
  track[1][0][0] = 100;
  track[0][1][2] = 0;
  assert.throws(() => parseEffect(encode(data)));
  assert.throws(() => parseEffect("(9, func(), [1,0])"));
});
