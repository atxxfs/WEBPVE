"""Convert IMG files recursively to PNG and JSON. Requires Pillow."""

import argparse
import io
import json
import math
import struct
import sys
from pathlib import Path

from PIL import Image


def decode(data):
    if data.endswith(b"TRUEVISION-XFILE.\0"):
        with Image.open(io.BytesIO(data), formats=["TGA"]) as image:
            return {}, [(image.convert("RGBA"), 0, 0)]
    if data[4:8] != b"DIMG" or struct.unpack_from("<I", data, 12)[0] != 24:
        raise ValueError("invalid DIMG header")
    count, directions, x, y, width, height = struct.unpack_from("<II4i", data, 16)
    meta = {"directions": directions, "bounds": [x, y, width, height]}
    frames = []
    pos = 40
    for _ in range(count):
        flag, dx, dy, kind = struct.unpack_from("<IiiI", data, pos)
        pos += 16
        if flag or kind not in (0, 3, 8, 16):
            raise ValueError(f"unsupported frame {len(frames)}: {flag}, {kind}")
        if kind == 0:
            image = Image.new("RGBA", (1, 1))
        else:
            w, h, _ = struct.unpack_from("<III", data, pos)
            pos += 12
            n = w * h
            end = pos + n * (4 if kind == 8 else 3)
            if not n or end > len(data):
                raise ValueError("invalid frame size")
            if kind == 3:
                # Match the game's RGB565 shifts and 5-bit alpha saturation.
                low = data[pos:pos + 2*n:2]
                high = data[pos+1:pos + 2*n:2]
                rgba = bytearray(4*n)
                rgba[::4] = high.translate(RED)
                rgba[1::4] = bytes(a | b for a, b in zip(low.translate(GL), high.translate(GH)))
                rgba[2::4] = low.translate(BLUE)
                rgba[3::4] = data[pos + 2*n:end].translate(ALPHA)
                image = Image.frombytes("RGBA", (w, h), bytes(rgba))
            elif kind == 8:
                image = Image.frombytes("RGBA", (w, h), data[pos:end], "raw", "BGRA")
            else:
                image = Image.frombytes("RGB", (w, h), data[pos:end], "raw", "BGR").convert("RGBA")
            pos = end
        frames.append((image, dx, dy))
    if pos != len(data) or not frames:
        raise ValueError("invalid frame count or trailing data")
    return meta, frames


RED = bytes(i & 248 for i in range(256))
GL = bytes((i >> 3) & 28 for i in range(256))
GH = bytes((i << 5) & 224 for i in range(256))
BLUE = bytes((i << 3) & 248 for i in range(256))
ALPHA = bytes(min(255, i * 8) for i in range(256))


def convert(source):
    png, config = source.with_suffix(".png"), source.with_suffix(".json")
    if png.exists() or config.exists():
        raise FileExistsError("output already exists")
    meta, frames = decode(source.read_bytes())
    limit = math.ceil(math.sqrt(sum((im.width + 2) * (im.height + 2) for im, _, _ in frames)))
    rects = []
    x = y = width = row = 0
    for image, dx, dy in frames:
        w, h = image.size
        if x and x + w > limit:
            x, y, row = 0, y + row + 2, 0
        rects.append([x, y, w, h, dx, dy])
        width = max(width, x + w)
        row = max(row, h)
        x += w + 2
    atlas = Image.new("RGBA", (width, y + row))
    for (image, _, _), rect in zip(frames, rects):
        atlas.paste(image, tuple(rect[:2]))
    meta["frames"] = rects
    with png.open("xb") as out:
        atlas.save(out, "PNG", compress_level=3)
    with config.open("x", encoding="utf-8") as out:
        json.dump(meta, out)
        out.write("\n")
    with Image.open(png) as check:
        if check.size != atlas.size or check.tobytes() != atlas.tobytes():
            raise ValueError("PNG verification failed")
    if json.loads(config.read_text("utf-8")) != meta:
        raise ValueError("JSON verification failed")
    source.unlink()
    return len(frames)


def main():
    parser = argparse.ArgumentParser(description="Convert and delete verified IMG sources")
    parser.add_argument("directory", type=Path)
    folder = parser.parse_args().directory
    if not folder.is_dir():
        parser.error("expected a directory")
    done = failed = frames = 0
    for path in sorted(folder.rglob("*")):
        if path.suffix.lower() != ".img" or not path.is_file() or path.is_symlink():
            continue
        try:
            frames += convert(path)
            done += 1
        except Exception as error:
            failed += 1
            print(f"{path}: {error}", file=sys.stderr)
    print(f"{done} converted, {frames} frames, {failed} failed")
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
