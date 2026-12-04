import os
import struct
import zlib

os.makedirs("icons", exist_ok=True)
W = H = 128
rows = []
for y in range(H):
    row = bytearray()
    for x in range(W):
        dx = max(0, abs(x - 63.5) - 48)
        dy = max(0, abs(y - 63.5) - 48)
        if dx * dx + dy * dy > 16 * 16:
            row.extend((0, 0, 0, 0))
            continue
        r = int(16 + (y / H) * 24)
        g = int(15 + (x / W) * 18)
        b = int(45 + (y / H) * 40)
        a = 255
        # Stacked context layers / cube motif in violet + cyan
        in_box = 28 <= x <= 100 and 26 <= y <= 102
        if in_box:
            # 3 crisp horizontal layer cards
            for idx, (y0, y1, col) in enumerate([
                (30, 48, (167, 139, 250)),
                (55, 73, (56, 189, 248)),
                (80, 98, (52, 211, 153)),
            ]):
                if y0 <= y <= y1 and 30 <= x <= 98:
                    # border vs interior
                    if y in (y0, y0 + 1, y1 - 1, y1) or x in (30, 31, 97, 98):
                        r, g, b = col
                    elif x <= 44:
                        r, g, b = col
                    else:
                        r, g, b = (24, 30, 58)
        row.extend((r, g, b, a))
    rows.append(b"\x00" + bytes(row))

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

ihdr = struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
with open("icons/icon128.png", "wb") as f:
    f.write(png)
print("Generated icons/icon128.png:", len(png), "bytes")
