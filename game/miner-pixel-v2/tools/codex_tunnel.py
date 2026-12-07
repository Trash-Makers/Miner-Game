# 图鉴支巷：在「设置」支巷的底图上，把铁砧和木箱换成一只陈列柜（骷髅、金块、晶矿、宝石、卷轴）
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
P = {
  'o': (0x44, 0x2c, 0x2e), 'w': (0x87, 0x54, 0x3e), 'h': (0xad, 0x75, 0x4e), 'k': (0x26, 0x25, 0x34),
  'B': (0xdc, 0xd2, 0xc0), 'S': (0x9a, 0x90, 0x88), 'E': (0x26, 0x25, 0x34),
  'Y': (0xf2, 0xc1, 0x4e), 'O': (0xb8, 0x78, 0x2e), 'L': (0xff, 0xf0, 0xa0),
  'C': (0x7f, 0xd6, 0xe8), 'D': (0x3f, 0x8f, 0xa8), 'I': (0xd0, 0xf4, 0xff),
  'R': (0xe0, 0x5a, 0x4f), 'r': (0x8e, 0x2f, 0x35), 'P': (0xe6, 0xd6, 0xa8), 'p': (0xa8, 0x94, 0x6a),
}
rows = [  # x 52..64, y 16..27
  'ooooooooooooo',
  'ohhhhhhhhhhho',
  'owkBBkkkkkkwo',
  'owBBBBkkkLkwo',
  'owBEBEkkYYOwo',
  'owkSSkkYYOOwo',
  'ohhhhhhhhhhho',
  'owkIkkkkkkkwo',
  'owCCkkRRkPpwo',
  'owCDkkRrkPpwo',
  'owwwwwwwwwwwo',
  'ooooooooooooo',
]
im = Image.open(src).convert('RGBA')
for dy, row in enumerate(rows):
  for dx, ch in enumerate(row):
    im.putpixel((52 + dx, 16 + dy), P[ch] + (255,))
post = im.getpixel((65, 21))  # 木箱压住的那截立柱，照上面一格补回（亮、暗两张颜色不同）
for y in range(22, 28):
  im.putpixel((65, y), post)
im.save(out)
