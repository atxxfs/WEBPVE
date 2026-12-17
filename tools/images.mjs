import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";

import { PNG } from "pngjs";

// public/object 下的独立 IMG 优先，其余按索引读取包中所需条目。
export function imageLibrary(root) {
  const index = readFileSync(resolve(root, "data/object.idx")),
    pkg = readFileSync(resolve(root, "data/object.pkg"));
  const decoder = new TextDecoder("gbk"),
    entries = new Map(),
    cache = new Map();
  let p = index.readUInt32LE(8);
  if (
    index.readUInt32LE(0) !== 100 ||
    p + index.readUInt32LE(12) !== index.length
  )
    throw Error("object.idx 头错误");
  for (let i = 0; i < index.readUInt32LE(4); i++) {
    const size = index.readUInt16LE(p);
    p += 2;
    const name = decoder
      .decode(index.subarray(p, p + size))
      .replaceAll("\\", "/")
      .toLowerCase();
    p += size;
    const offset = index.readUInt32LE(p + 4),
      raw = index.readUInt32LE(p + 8),
      packed = index.readUInt32LE(p + 12);
    if (index.readUInt32LE(p) || offset + packed > pkg.length)
      throw Error("图像索引错误 " + name);
    entries.set(name, { offset, raw, packed });
    p += 16;
  }
  if (p !== index.length) throw Error("object.idx 条目数错误");
  function files(folder, prefix) {
    const key = "object/" + folder + "/" + prefix + ".img";
    if (cache.has(key)) return cache.get(key);
    const entry = entries.get(key.toLowerCase());
    let buf;
    if (existsSync(resolve(root, key))) buf = readFileSync(resolve(root, key));
    else if (entry) {
      const { offset, raw, packed } = entry;
      buf = inflateSync(pkg.subarray(offset, offset + packed), {
        maxOutputLength: raw,
      });
      if (buf.length !== raw) throw Error("IMG 长度错误 " + key);
    } else return [];
    const list = decode(buf, key);
    cache.set(key, list);
    return list;
  }
  return { files, cache, names: [...entries.keys()] };
}
function decode(buf, key) {
  if (buf.toString("ascii", 4, 8) !== "DIMG" || buf.readUInt32LE(12) !== 24)
    throw Error("DIMG 头错误 " + key);
  let pos = 40;
  const result = Array.from({ length: buf.readUInt32LE(16) }, () => {
    const dx = buf.readInt32LE(pos + 4),
      dy = buf.readInt32LE(pos + 8),
      kind = buf.readUInt32LE(pos + 12);
    if (buf.readUInt32LE(pos)) throw Error("帧标记错误 " + key);
    pos += 16;
    if (kind === 0)
      return { dx, dy, img: new PNG({ width: 1, height: 1, fill: true }) };
    const width = buf.readUInt32LE(pos),
      height = buf.readUInt32LE(pos + 4),
      size = width * height;
    pos += 12;
    const length = size * (kind === 8 ? 4 : 3);
    if (![3, 8, 16].includes(kind) || !size || pos + length > buf.length)
      throw Error("DIMG 帧错误 " + key);
    const img = new PNG({ width, height });
    for (let i = 0; i < size; i++) {
      const j = 4 * i;
      if (kind === 3) {
        const v = buf.readUInt16LE(pos + i * 2);
        img.data[j] = (v >> 8) & 248;
        img.data[j + 1] = (v >> 3) & 252;
        img.data[j + 2] = (v << 3) & 248;
        img.data[j + 3] = Math.min(255, buf[pos + size * 2 + i] * 8);
      } else {
        const k = pos + i * (kind === 8 ? 4 : 3);
        img.data[j] = buf[k + 2];
        img.data[j + 1] = buf[k + 1];
        img.data[j + 2] = buf[k];
        img.data[j + 3] = kind === 8 ? buf[k + 3] : 255;
      }
    }
    pos += length;
    return { dx, dy, img };
  });
  if (pos !== buf.length) throw Error("DIMG 文件长度错误 " + key);
  return result;
}
