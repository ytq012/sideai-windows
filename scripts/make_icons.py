"""Generate original code-native SideAI icons; no external assets required."""
from pathlib import Path
import math
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1] / 'assets'
ROOT.mkdir(exist_ok=True)

def png(size):
    scale = 3
    n = size * scale
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            values = [0, 0, 0, 0]
            for sy in range(scale):
                for sx in range(scale):
                    px, py = (x + (sx + .5) / scale) / size, (y + (sy + .5) / scale) / size
                    dx = max(.21 - px, 0, px - .79)
                    dy = max(.21 - py, 0, py - .79)
                    inside = dx * dx + dy * dy < .17 ** 2
                    if not inside:
                        continue
                    f = (px + py) / 2
                    color = [round(161 - 47 * f), round(133 - 40 * f), round(235 - 27 * f)]
                    # Rounded white speech bubble outline, with two short lines.
                    bx, by = abs(px - .5), abs(py - .465)
                    outer = max(bx - .16, 0) ** 2 + max(by - .11, 0) ** 2 < .075 ** 2
                    inner = max(bx - .16, 0) ** 2 + max(by - .11, 0) ** 2 < .045 ** 2
                    tail = .33 < px < .43 and .62 < py < .73 and py < 1.06 - px
                    line = (.365 < px < .635 and abs(py - .425) < .016) or (.365 < px < .535 and abs(py - .515) < .016)
                    if (outer and not inner) or tail or line:
                        color = [255, 255, 255]
                    for i in range(3):
                        values[i] += color[i]
                    values[3] += 255
            alpha = round(values[3] / (scale * scale))
            if values[3]:
                rgb = [round(v * 255 / values[3]) for v in values[:3]]
            else:
                rgb = [0, 0, 0]
            pixels.extend([*rgb, alpha])
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(pixels, 9)) + chunk(b'IEND', b'')

sizes = [16, 32, 48, 256]
images = [png(size) for size in sizes]
offset = 6 + 16 * len(sizes)
entries = []
for size, data in zip(sizes, images):
    entries.append(struct.pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32, len(data), offset))
    offset += len(data)
(ROOT / 'icon.ico').write_bytes(struct.pack('<HHH', 0, 1, len(sizes)) + b''.join(entries) + b''.join(images))
(ROOT / 'icon.png').write_bytes(images[-1])
(ROOT / 'tray.png').write_bytes(images[1])
print('Generated icon.ico, icon.png and tray.png')
