"""深坑掘金团 · 2026-12-08 新加 6 个事件房的配图（120×68，跟 ui-v5/kit/events 里原来那些同一个框）。
底图：原来 18 张逐像素取众数（木梁、立柱、地面、铁轨），中间重新铺背光和影子，再画道具。
用法：python3 ui-v5/tools/events6.py   → 写 ui-v5/kit/events/{forge,idol,ghost,peddler,shrooms,grave}.png
"""
import glob, os
from collections import Counter
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(HERE, '..', 'kit', 'events')
NEW = ['forge', 'idol', 'ghost', 'peddler', 'shrooms', 'grave']
W, H = 120, 68


def hexc(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def base_scene():
    files = [f for f in sorted(glob.glob(os.path.join(KIT, '*.png'))) if os.path.basename(f)[:-4] not in NEW]
    ims = [Image.open(f).convert('RGB').load() for f in files]
    out = Image.new('RGB', (W, H))
    o = out.load()
    for y in range(H):
        for x in range(W):
            o[x, y] = Counter(p[x, y] for p in ims).most_common(1)[0][0]
    return out


class Canvas:
    def __init__(self, img):
        self.img = img
        self.px = img.load()

    def dot(self, x, y, c):
        if 0 <= x < W and 0 <= y < H:
            self.px[x, y] = hexc(c) if isinstance(c, str) else c

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.dot(x, y, c)

    def ellipse(self, cx, cy, rx, ry, c, ymin=-99, ymax=999):
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            if y < ymin or y > ymax:
                continue
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1:
                    self.dot(x, y, c)

    def line(self, x0, y0, x1, y1, c):
        n = max(abs(x1 - x0), abs(y1 - y0), 1)
        for i in range(n + 1):
            self.dot(round(x0 + (x1 - x0) * i / n), round(y0 + (y1 - y0) * i / n), c)

    def sprite(self, x0, y0, rows, pal):
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch != '.' and ch in pal:
                    self.dot(x0 + i, y0 + j, pal[ch])


def stage(base, glow, glow_edge=None):
    img = base.copy()
    c = Canvas(img)
    # 背光：立柱之间的一大片椭圆
    for y in range(17, 47):
        for x in range(30, 91):
            if ((x - 65) / 38) ** 2 + ((y - 47) / 29) ** 2 <= 1:
                c.dot(x, y, glow)
    if glow_edge:
        for y in range(17, 47):
            for x in range(30, 91):
                d = ((x - 65) / 38) ** 2 + ((y - 47) / 29) ** 2
                if 0.78 <= d <= 1:
                    c.dot(x, y, glow_edge)
    # 地面：道具下面一圈影子
    for y in range(47, 57):
        for x in range(30, 96):
            c.dot(x, y, '2d2330')
    c.ellipse(62, 52, 29, 5, '1b1522')
    return c


# ---------------------------------------------------------------- 6 个道具
def forge(base):
    c = stage(base, '5a3530', '6b3a2c')
    # 炉子：砖砌的炉身 + 发光的炉口 + 烟囱
    c.rect(36, 26, 56, 50, '5c4a52')
    for y in range(27, 50, 3):
        off = 0 if (y // 3) % 2 else 3
        for x in range(36 + off, 57, 6):
            c.dot(x, y, '3a2e38')
        c.line(36, y + 2, 56, y + 2, '4a3c46')
    c.rect(40, 36, 52, 46, '1b1522')
    c.rect(41, 39, 51, 46, 'c2462a')
    c.rect(42, 41, 50, 46, 'f08a3a')
    c.rect(44, 43, 48, 46, 'ffd27a')
    c.rect(41, 23, 51, 26, '3a2e38')
    c.rect(43, 12, 49, 22, '4a3c46')
    c.rect(43, 12, 44, 22, '5c4a52')
    for i, (x, y) in enumerate([(46, 10), (48, 7), (45, 5)]):
        c.dot(x, y, '736079'); c.dot(x + 1, y, '5c4a52')
    # 火星
    for x, y in [(55, 33), (58, 29), (38, 31), (60, 36)]:
        c.dot(x, y, 'ffb35c')
    # 铁砧 + 半成品钩爪
    c.rect(66, 44, 86, 46, '6f7480')
    c.rect(70, 47, 82, 50, '4d525c')
    c.rect(73, 51, 79, 53, '3d414a')
    c.rect(64, 41, 88, 43, '9aa0aa')
    c.rect(64, 41, 88, 41, 'c8ccd4')
    c.line(64, 42, 61, 44, '9aa0aa')
    c.line(70, 39, 78, 39, 'ffb35c')
    c.line(78, 39, 81, 36, 'ffb35c')
    c.line(81, 36, 79, 34, 'ffd27a')
    c.line(70, 38, 70, 40, 'c2462a')
    # 锤子
    c.line(84, 38, 91, 31, '8a5a3a')
    c.rect(89, 28, 93, 31, '6f7480')
    return c.img


def idol(base):
    c = stage(base, '4f4030', '665233')
    # 石台
    c.rect(47, 44, 77, 52, '5c5468')
    c.rect(47, 44, 77, 45, '736b80')
    c.rect(50, 52, 74, 54, '3d384a')
    c.line(52, 48, 72, 48, '4a4458')
    # 金像：坐着的鼹鼠，戴着矿灯帽
    gold = {'o': 'f2c14e', 'O': 'ffe08a', 'd': 'b8862c', 'D': '7a5a1e', 'k': '1b1522', 'r': 'e86a5a', 'w': 'fff6d0'}
    c.sprite(52, 27, [
        '......dddd.......',
        '.....dwwwwd......',
        '....ddddddddd....',
        '....dooooooood...',
        '...dooOOoooOood..',
        '...dookOoookood..',
        '...doooooooooood.',
        '...dooooorroooodd',
        '....dooooooooodd.',
        '...ddoooOOoooddd.',
        '..dooodOOOOdoood.',
        '..doodoOOOOodood.',
        '..dodooOOOOoodod.',
        '..dd.doOOOOod.dd.',
        '.....dooooood....',
        '....ddoodddoodd..',
        '....DDDD...DDDD..',
    ], gold)
    # 闪光
    for x, y in [(49, 27), (73, 30), (46, 37), (77, 40)]:
        c.dot(x, y, 'fff6d0')
        c.dot(x - 1, y, 'b8862c'); c.dot(x + 1, y, 'b8862c'); c.dot(x, y - 1, 'b8862c'); c.dot(x, y + 1, 'b8862c')
    # 底座上一行刻字（几道划痕）
    for x in range(54, 71, 3):
        c.line(x, 50, x + 1, 50, '2e2a38')
    return c.img


def ghost(base):
    c = stage(base, '343a44', '3d4650')
    # 飘着的矿灯（没人提）
    c.line(60, 18, 60, 22, '6f7480')
    c.rect(56, 22, 64, 23, '4d525c')
    c.rect(55, 24, 65, 33, '3d414a')
    c.rect(57, 25, 63, 32, 'ffe9a8')
    c.rect(58, 26, 62, 31, 'fff9e0')
    c.rect(55, 34, 65, 35, '4d525c')
    for x in range(55, 66, 2):
        c.dot(x, 28, '3d414a')
    # 灯光晕
    for x, y in [(52, 26), (68, 26), (52, 32), (68, 32), (60, 20), (50, 29), (70, 29)]:
        c.dot(x, y, 'b8c890')
    # 灯后面的影子：半透明的矿工轮廓，一只手招着
    sh = {'s': '5d6a70', 'S': '7d8c90', 'e': 'd8f0ff'}
    c.sprite(70, 22, [
        '...ssss...',
        '..ssssss..',
        '.sssSSsss.',
        '.sseSSess.',
        '.ssssssss.',
        '..ssssss..',
        '.ssssssss.',
        'ssssssssss',
        'ss.ssssss.',
        's..ssssss.',
        '...ssssss.',
        '...ssssss.',
        '...sss.ss.',
        '....s..s..',
        '...s....s.',
    ], sh)
    c.line(70, 30, 66, 27, '5d6a70')
    c.line(66, 27, 65, 24, '7d8c90')
    # 地上的光斑
    c.ellipse(60, 52, 10, 2, '3a3a40')
    return c.img


def peddler(base):
    c = stage(base, '4a3a34', '5a4436')
    # 大背包（比人还高），挂着锅、灯、绳
    c.rect(54, 18, 74, 46, '7a5a3a')
    c.rect(54, 18, 74, 19, '9a7650')
    c.rect(56, 22, 72, 23, '5a4028')
    c.rect(56, 34, 72, 35, '5a4028')
    c.rect(58, 26, 70, 31, 'a08458')
    c.rect(52, 36, 54, 44, '5a4028')
    c.ellipse(76, 30, 3, 3, '6f7480'); c.dot(76, 30, '4d525c')
    c.rect(50, 24, 52, 28, 'e0b060'); c.dot(51, 26, 'fff0b0')
    c.line(51, 21, 51, 24, '6f7480')
    c.line(74, 38, 78, 44, 'c8b080'); c.line(78, 44, 75, 46, 'c8b080')
    # 行商：矮个子，帽子压得很低，探出头
    p = {'h': '4a3c46', 'H': '6a5a64', 's': 'd8a878', 'k': '1b1522', 'c': '8a4a3a', 'C': 'a85e48', 'b': '3a2e38'}
    c.sprite(40, 30, [
        '..hhhhh...',
        '.hhHHHhh..',
        'hhhhhhhhh.',
        '..sssss...',
        '..skssk...',
        '..sssss...',
        '.ccCCCcc..',
        'cccCCCccc.',
        'c.cCCCc.c.',
        's.cccccs..',
        '..cc.cc...',
        '..cc.cc...',
        '..bb.bb...',
    ], p)
    # 摊在地上的货：瓶子、钩爪、金币
    c.rect(78, 47, 80, 50, '4fa8d9'); c.dot(79, 46, 'c8e8ff')
    c.rect(82, 48, 84, 50, 'd94f4f'); c.dot(83, 47, 'ffb0a0')
    c.line(86, 50, 89, 47, '9aa0aa'); c.dot(89, 46, '9aa0aa')
    c.dot(36, 50, 'f2c14e'); c.dot(38, 51, 'f2c14e'); c.dot(37, 49, 'ffe08a')
    return c.img


def shrooms(base):
    c = stage(base, '2c3a40', '33484a')
    def shroom(x, y, r, h, cap, spot):
        c.rect(x - 1, y - h, x + 1, y, 'c8d8c8')
        c.dot(x - 1, y - h, 'e8f8e8')
        c.ellipse(x, y - h, r, max(2, r * 0.55), cap, ymax=y - h)
        c.line(x - r + 1, y - h, x + r - 1, y - h, '1d3a3a')
        for dx in range(-r + 2, r - 1, 3):
            c.dot(x + dx, y - h - 1 - (abs(dx) < r // 2), spot)
        # 光晕
        c.dot(x - r - 1, y - h - 2, cap); c.dot(x + r + 1, y - h - 2, cap)
    shroom(50, 51, 7, 14, '3fd8c8', 'c8fff4')
    shroom(66, 50, 9, 20, '4fe0a0', 'e0ffe8')
    shroom(80, 51, 6, 11, '3fd8c8', 'c8fff4')
    shroom(42, 52, 4, 7, '7af0d8', 'ffffff')
    shroom(58, 52, 3, 5, '7af0d8', 'ffffff')
    shroom(87, 52, 3, 6, '4fe0a0', 'ffffff')
    # 孢子
    for x, y in [(46, 24), (72, 22), (58, 18), (84, 30), (38, 34), (77, 16), (54, 28)]:
        c.dot(x, y, 'a8fff0')
    return c.img


def grave(base):
    c = stage(base, '343048', '3c3654')
    # 一排木牌，最新的那块在中间、最白
    def plank(x, y, w, h, wood, tilt=0):
        c.rect(x, y, x + w, y + h, wood)
        c.rect(x, y, x + w, y, 'c8b090' if wood == 'b09a78' else '8a6a50')
        c.line(x + w // 2, y + h, x + w // 2, y + h + 6, '5a4028')
        c.line(x - 1, y + 3, x + w + 1, y + 3, '5a4028')
    plank(39, 32, 7, 10, '6a4e3a')
    plank(51, 28, 7, 12, '7a5a42')
    plank(62, 24, 9, 15, 'b09a78')
    plank(76, 30, 7, 11, '6a4e3a')
    # 新木牌上的字（几道划痕）
    for y in (28, 31, 34):
        c.line(64, y, 69, y, '5a4a3a')
    # 土堆
    for x0, w in [(36, 12), (49, 12), (60, 14), (74, 12)]:
        c.ellipse(x0 + w / 2, 50, w / 2, 3, '3d3040')
        c.line(x0 + 2, 48, x0 + w - 2, 48, '4d405b')
    # 插在土里的旧矿灯（灭的）和一朵小花
    c.rect(86, 44, 89, 49, '3d414a'); c.rect(87, 45, 88, 48, '5d6470'); c.line(87, 43, 88, 43, '6f7480')
    c.line(57, 49, 57, 46, '4a8a4a'); c.dot(57, 45, 'e8e0ff'); c.dot(56, 45, 'b8a8e8'); c.dot(58, 45, 'b8a8e8')
    return c.img


DRAW = {'forge': forge, 'idol': idol, 'ghost': ghost, 'peddler': peddler, 'shrooms': shrooms, 'grave': grave}

if __name__ == '__main__':
    base = base_scene()
    for name, fn in DRAW.items():
        fn(base).save(os.path.join(KIT, name + '.png'))
    print('wrote', ', '.join(DRAW))
