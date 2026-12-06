"""各界面的 416×234 背景图，和主菜单井道同一套画笔（scene_kit），替换 miner-final-art-v1/screens 里的旧图。

    python3 miner-pixel-v2/tools/screens.py     # 输出到 miner-pixel-v2/screens/、miner-pixel-v2/ui/

背景图都贴在 426×240 舞台的 (5,3) 处，所以下面「舞台坐标」= 图里坐标 + (5,3)。
中间留暗给界面板子，亮的东西（灯、矿、木架）都放在四周。

  station.png   选角：井下升降站，左边一段木台（舞台 y=170 是台面，四位矿工站在上面）
  route.png     路线、奖励、商店、营火、神殿、事件共用：两侧木支架的矿洞
  report.png    结算：验矿间，右下角工作台上有灯、秤、金块和账簿
  menu.png      设置：井口外的夜色，左边坑口，右边井架
  descent.png   下井过场：上下无缝拼接的井筒
  lift-deck.png 下井过场里升降笼的底板（138×17）
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image, ImageDraw  # noqa: E402

from scene_kit import (INK, SLATE, STONE, SHALE, WOOD, STEEL, GOLD, TEAL,  # noqa: E402,F401
                       rect, cluster, stone, stones, ridge, lantern, timber, rivet, crystals, axle)
from scenes import draw_rock_wall, ore_common, _hex  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..')
W, H = 416, 234
DARK_WOOD = ('#141018', '#1f1820', '#2b2028', '#3a2a2e', '#4a3530')
DARK_STONE = ('#14131c', '#1b1a26', '#242231', '#2e2b3b', '#3a3646')
DARK_SLATE = ('#13141d', '#191b28', '#212434', '#2b2e40', '#36394b')


def save(image, sub, name):
    d = os.path.join(OUT, sub)
    os.makedirs(d, exist_ok=True)
    image.convert('RGB' if image.mode == 'RGB' else 'RGBA').save(os.path.join(d, f'{name}.png'), optimize=True)


def wall(seed=11, w=W, h=H):
    im = draw_rock_wall(w, h, seed).convert('RGBA')
    return im, ImageDraw.Draw(im)


# ---------------------------------------------------------------- 光和暗：分 3 档，不用渐变
def octagon(x, y, rx, ry):
    a, b = rx // 2, ry // 2
    return [(x - a, y - ry), (x + a, y - ry), (x + rx, y - b), (x + rx, y + b),
            (x + a, y + ry), (x - a, y + ry), (x - rx, y + b), (x - rx, y - b)]


BAYER4 = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))


def glow(im, x, y, r=34, warm='#ffb35a', levels=(0.06, 0.12, 0.2)):
    """灯光：按离灯的距离分 3 档变暖，档和档之间用 4×4 抖动，底下的岩纹保留。"""
    px = im.load()
    wr = _hex(warm)
    for yy in range(max(0, y - r), min(im.height, y + r + 1)):
        for xx in range(max(0, x - r), min(im.width, x + r + 1)):
            dist = math.hypot((xx - x) / r, (yy - y) / (r * 0.78))
            t = (1 - dist) * 3 + (BAYER4[yy % 4][xx % 4] / 16 - 0.5) * 0.9
            if dist >= 1 or t < 0.2:
                continue
            a = levels[min(2, int(t))]
            p = px[xx, yy]
            px[xx, yy] = (round(p[0] + (wr[0] - p[0]) * a), round(p[1] + (wr[1] - p[1]) * a),
                          round(p[2] + (wr[2] - p[2]) * a), p[3])


def shade(im, box, levels=((0, 0.35), (6, 0.5), (14, 0.62))):
    """给界面板子留的暗区：矩形一圈一圈往里压暗，边上用 2×2 棋盘过渡。"""
    x0, y0, x1, y1 = box
    dark = Image.new('RGBA', im.size, (*_hex('#0d0b14'), 0))
    mask = Image.new('L', im.size, 0)
    md = ImageDraw.Draw(mask)
    for inset, alpha in levels:
        md.rectangle((x0 + inset, y0 + inset, x1 - inset, y1 - inset), fill=int(alpha * 255))
    px = mask.load()
    for inset, alpha in levels[1:]:
        for x in range(x0 + inset - 2, x1 - inset + 3):
            for y in (y0 + inset - 1, y0 + inset - 2, y1 - inset + 1, y1 - inset + 2):
                if 0 <= x < im.width and 0 <= y < im.height and (x + y) % 2:
                    px[x, y] = int(alpha * 255)
    dark.putalpha(mask)
    im.alpha_composite(dark)


# ---------------------------------------------------------------- 木架、台子、灯
def post(d, x, top, bottom, seed=0):
    timber(d, x, top, 7, bottom - top, seed + x)


def cap(d, x0, x1, y, seed=0):
    timber(d, x0, y, x1 - x0, 8, seed + x0 + y)


def brace(d, ax, ay, bx, by):
    d.line([(ax, ay), (bx, by)], fill=WOOD[0], width=4)
    d.line([(ax, ay - 1), (bx, by - 1)], fill=WOOD[3], width=2)


def timber_set(d, x0, x1, top, bottom, seed=0, lamp=None):
    """一副井下支架：两根立柱 + 顶梁 + 两个斜撑，顶梁两头有铁夹板。"""
    post(d, x0, top + 6, bottom, seed)
    post(d, x1 - 7, top + 6, bottom, seed + 1)
    cap(d, x0 - 6, x1 + 6, top, seed)
    brace(d, x0 + 6, top + 22, x0 + 18, top + 8)
    brace(d, x1 - 7, top + 22, x1 - 19, top + 8)
    for x in (x0 - 2, x1 - 8):
        rect(d, x, top - 1, 10, 10, STEEL[2])
        rect(d, x + 1, top - 1, 8, 1, STEEL[3])
        rivet(d, x + 2, top + 2)
        rivet(d, x + 6, top + 5)


def deck(d, x0, x1, y, depth=9):
    """木台面：钢边 + 横铺木板 + 铆钉，台面下是阴影。"""
    rect(d, x0, y, x1 - x0, depth, WOOD[2])
    for x in range(x0, x1, 9):
        rect(d, x, y + 1, 1, depth - 3, WOOD[1])
        rect(d, x + 3, y + 3 + (x // 9) % 3, 3, 1, WOOD[3])
    rect(d, x0, y, x1 - x0, 1, WOOD[4])
    rect(d, x0, y + depth - 2, x1 - x0, 2, WOOD[0])
    rect(d, x0, y - 2, x1 - x0, 2, STEEL[3])
    rect(d, x0, y - 2, x1 - x0, 1, '#94909a')
    for x in range(x0 + 5, x1 - 3, 18):
        rivet(d, x, y + 3, WOOD[4])


def trestle(d, x0, x1, top, bottom, step=44, seed=0, palette=DARK_WOOD):
    """台子下面的木排架：立柱 + 交叉撑，压暗了不抢台上的人。"""
    xs = list(range(x0, x1 - 6, step)) + [x1 - 7]
    for a, b in zip(xs, xs[1:]):
        d.line([(a + 6, top + 2), (b, bottom - 4)], fill=palette[0], width=3)
        d.line([(b, top + 2), (a + 6, bottom - 4)], fill=palette[1], width=3)
    for i, x in enumerate(xs):
        timber(d, x, top, 7, bottom - top, seed + i, palette=palette)
    rect(d, x0, top + 22, x1 - x0, 5, palette[1])
    rect(d, x0, top + 22, x1 - x0, 1, palette[3])


def chain(d, x, y0, y1):
    for y in range(y0, y1, 3):
        rect(d, x, y, 1, 2, STEEL[3])
        d.point((x, y + 2), fill=STEEL[1])


def hang_lantern(im, d, x, y, length=10, r=36):
    glow(im, x + 1, y + 6, r)
    chain(d, x + 1, y - length, y - 4)
    lantern(d, x, y)


def rails(d, x0, x1, y):
    for x in range(x0, x1, 7):
        rect(d, x, y + 1, 4, 3, WOOD[1])
        rect(d, x, y + 1, 4, 1, WOOD[2])
    rect(d, x0, y, x1 - x0, 1, STEEL[4])
    rect(d, x0, y + 1, x1 - x0, 1, STEEL[2])


def floor(d, y, x0=0, x1=W, seed=3, palette=SHALE):
    rect(d, x0, y, x1 - x0, H - y, palette[0])
    stones(d, x0 - 4, y + 2, x1 - x0 + 8, 18, 14, seed, palette)
    stones(d, x0 - 9, y + 14, x1 - x0 + 18, 22, 16, seed + 1, STONE)


def mine_cart(d, x, y):
    """42×26 的矿车（脚底在 y），车斗里是金矿。"""
    for gx, gy, c in ((6, -24, GOLD[1]), (12, -27, GOLD[2]), (19, -25, GOLD[3]), (26, -28, GOLD[2]),
                      (31, -24, GOLD[1]), (15, -22, GOLD[2]), (23, -23, GOLD[3])):
        d.polygon(octagon(x + gx, y + gy, 5, 4), fill=GOLD[0])
        d.polygon(octagon(x + gx, y + gy, 4, 3), fill=c)
        d.point((x + gx - 1, y + gy - 2), fill=GOLD[4])
    d.polygon([(x, y - 21), (x + 40, y - 21), (x + 37, y - 6), (x + 3, y - 6)], fill=STEEL[1], outline=INK)
    rect(d, x + 2, y - 20, 37, 1, STEEL[4])
    rect(d, x + 4, y - 17, 33, 7, STEEL[2])
    for bx in (8, 20, 32):
        rect(d, bx + x, y - 18, 2, 11, STEEL[3])
        rivet(d, bx + x, y - 15)
    for cx in (9, 31):
        d.ellipse([x + cx - 5, y - 9, x + cx + 4, y], fill=INK, outline=STEEL[3])
        rect(d, x + cx - 1, y - 5, 2, 2, STEEL[4])


def ladder(d, x, top, bottom):
    for rx in (x, x + 12):
        rect(d, rx, top, 2, bottom - top, WOOD[2])
        rect(d, rx, top, 1, bottom - top, WOOD[3])
    for y in range(top + 4, bottom, 7):
        rect(d, x + 2, y, 10, 2, WOOD[1])
        rect(d, x + 2, y, 10, 1, WOOD[3])


def gold_vein(d, x, y, seed):
    rng = random.Random(seed)
    for _ in range(6):
        gx, gy = x + rng.randint(-9, 9), y + rng.randint(-5, 5)
        rect(d, gx, gy, rng.choice((1, 2, 2, 3)), 1, rng.choice((GOLD[1], GOLD[2], GOLD[3])))
    d.point((x, y - 1), fill=GOLD[4])


def sheave(d, x, y, r):
    """井口天轮：外圈 + 辐条 + 轴。"""
    for k in range(3):
        d.ellipse([x - r + k, y - r + k, x + r - k, y + r - k], outline=(STEEL[1], STEEL[3], STEEL[2])[k])
    for i in range(8):
        a = i * math.pi / 4
        d.line([(x, y), (x + round((r - 2) * math.cos(a)), y + round((r - 2) * math.sin(a)))], fill=STEEL[2])
    axle(d, x, y, 4, STEEL)


# ---------------------------------------------------------------- 选角：井下升降站
DECK_Y = 167   # 舞台 y=170


def draw_station():
    im, d = wall(seed=23)
    # 后墙下半截再压一道深色岩层，让人物站的台子前后分得开
    ridge(d, 120, W, H, 41, '#1a1928', '#2a2a3d', '#232335')
    # 顶上的天轮和钢缆：升降笼从左边井筒下去
    timber_set(d, 4, 262, 14, DECK_Y, seed=5)
    sheave(d, 30, 46, 15)
    for x in (24, 36):
        rect(d, x, 46, 1, DECK_Y - 46, STEEL[3])
    hang_lantern(im, d, 92, 34, 12, 40)
    hang_lantern(im, d, 192, 34, 12, 40)
    for gx, gy, s in ((150, 70, 4), (236, 92, 5), (64, 104, 6)):
        gold_vein(d, gx, gy, s)
    crystals(d, 248, DECK_Y - 2, 6)
    # 台面和台下排架
    trestle(d, 0, 262, DECK_Y + 7, H, seed=9)
    deck(d, 0, 262, DECK_Y)
    # 右边是岩壁 + 一根立柱，给说明板子当背景
    post(d, 262, 14, H, 31)
    hang_lantern(im, d, 340, 12, 6, 30)
    return im


# ---------------------------------------------------------------- 路线、奖励、商店：两侧支架的矿洞
def draw_route():
    im, d = wall(seed=11)
    ridge(d, 150, W, H, 12, '#1a1928', '#2a2a3d', '#232335')
    floor(d, 206, seed=4)
    rails(d, 0, W, 205)
    timber_set(d, 10, 78, 18, 206, seed=2)
    timber_set(d, 338, 406, 18, 206, seed=6)
    hang_lantern(im, d, 43, 34, 8, 38)
    hang_lantern(im, d, 371, 34, 8, 38)
    mine_cart(d, 16, 204)
    ladder(d, 352, 120, 206)
    crystals(d, 392, 205, 7)
    crystals(d, 94, 205, 5)
    for gx, gy, s in ((106, 60, 1), (318, 96, 2), (128, 168, 3), (300, 172, 4)):
        gold_vein(d, gx, gy, s)
    return im


# ---------------------------------------------------------------- 结算：验矿间
def scale(d, x, y):
    """天平：底座在 y，横梁两头挂盘子，左盘里是金块。"""
    rect(d, x - 7, y - 3, 15, 3, WOOD[1])
    rect(d, x - 7, y - 3, 15, 1, WOOD[3])
    rect(d, x, y - 26, 2, 23, STEEL[3])
    rect(d, x - 14, y - 26, 30, 2, STEEL[3])
    rect(d, x - 14, y - 26, 30, 1, STEEL[4])
    for px_, py in ((x - 13, y - 13), (x + 13, y - 15)):
        d.line([(px_ - 4, py), (px_, y - 25), (px_ + 4, py)], fill=STEEL[2])
        rect(d, px_ - 6, py, 13, 2, STEEL[3])
        rect(d, px_ - 5, py + 2, 11, 1, STEEL[1])
    d.polygon(octagon(x - 13, y - 16, 4, 3), fill=GOLD[2])
    d.point((x - 14, y - 18), fill=GOLD[4])


def book(d, x, y):
    rect(d, x, y - 4, 26, 4, WOOD[0])
    rect(d, x + 1, y - 6, 12, 4, '#e8dcc0')
    rect(d, x + 13, y - 6, 12, 4, '#d8c8a8')
    rect(d, x + 12, y - 6, 2, 5, WOOD[1])
    for ly in (y - 5, y - 3):
        rect(d, x + 3, ly, 8, 1, '#8b7d70')
        rect(d, x + 15, ly, 8, 1, '#8b7d70')


def pick(d, x, y):
    d.line([(x, y), (x + 3, y + 30)], fill=WOOD[3], width=2)
    d.polygon([(x - 10, y + 2), (x - 2, y - 3), (x + 6, y - 3), (x + 13, y + 2), (x + 5, y), (x - 2, y)], fill=STEEL[3], outline=INK)


def shovel(d, x, y):
    rect(d, x, y, 2, 24, WOOD[3])
    rect(d, x - 2, y - 2, 6, 2, WOOD[2])
    d.polygon([(x - 4, y + 24), (x + 5, y + 24), (x + 5, y + 32), (x + 1, y + 36), (x - 4, y + 32)], fill=STEEL[3], outline=INK)


def rope_coil(d, x, y):
    for r in (8, 6, 4):
        d.ellipse([x - r, y - r, x + r, y + r], outline=(WOOD[3], WOOD[2], WOOD[3])[(r // 2) % 3])
    rect(d, x - 1, y - 12, 2, 4, WOOD[3])


def crate(d, x, y, w=24, h=18, seed=0):
    timber(d, x, y - h, w, h, seed)
    d.line([(x + 1, y - 2), (x + w - 2, y - h + 1)], fill=WOOD[1], width=2)
    rect(d, x, y - h, w, 1, WOOD[4])


def barrel(d, x, y):
    d.polygon([(x + 2, y - 26), (x + 16, y - 26), (x + 18, y - 13), (x + 16, y), (x + 2, y), (x, y - 13)], fill=WOOD[2], outline=WOOD[0])
    for by in (y - 21, y - 6):
        rect(d, x + 1, by, 17, 2, STEEL[2])
        rect(d, x + 1, by, 17, 1, STEEL[3])
    rect(d, x + 5, y - 24, 1, 22, WOOD[3])


def draw_report():
    im, d = wall(seed=37)
    ridge(d, 140, W, H, 21, '#1a1928', '#2a2a3d', '#232335')
    floor(d, 212, seed=8, palette=STONE)
    timber_set(d, 8, 70, 12, 212, seed=4)
    # 右边工作台和墙上的工具
    hang_lantern(im, d, 352, 20, 10, 46)
    for x, y, f in ((300, 92, pick), (324, 96, shovel), (392, 112, rope_coil)):
        f(d, x, y)
    rect(d, 286, 90, 120, 3, WOOD[1])
    rect(d, 286, 90, 120, 1, WOOD[3])
    rect(d, 282, 176, 130, 6, WOOD[3])
    rect(d, 282, 176, 130, 1, WOOD[4])
    rect(d, 282, 181, 130, 2, WOOD[0])
    for lx in (288, 400):
        timber(d, lx, 182, 6, 30, lx)
    scale(d, 312, 176)
    book(d, 330, 176)
    lantern(d, 368, 164)
    glow(im, 369, 168, 28, levels=(0.08, 0.15, 0.24))
    for gx, gy, c in ((382, 172, GOLD[2]), (389, 173, GOLD[3]), (395, 172, GOLD[1]), (386, 168, GOLD[3])):
        d.polygon(octagon(gx, gy, 4, 3), fill=GOLD[0])
        d.polygon(octagon(gx, gy, 3, 2), fill=c)
        d.point((gx - 1, gy - 1), fill=GOLD[4])
    # 左下角箱子和桶
    crate(d, 14, 212, 26, 20, 1)
    crate(d, 38, 212, 20, 15, 2)
    barrel(d, 60, 212)
    hang_lantern(im, d, 39, 28, 6, 34)
    return im


# ---------------------------------------------------------------- 设置：井口外的夜色
def draw_menu():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(im)
    sky = ('#0f1020', '#13152a', '#181a33', '#1d1f3b', '#232442')
    for i, c in enumerate(sky):
        rect(d, 0, i * 22, W, 22, c)
        for x in range(0, W, 2):
            if i:
                d.point((x + (i % 2), i * 22), fill=sky[i - 1])
    rng = random.Random(4)
    for _ in range(46):
        x, y = rng.randrange(W), rng.randrange(0, 90)
        d.point((x, y), fill=rng.choice(('#55576b', '#768698', '#a4a9c0', '#ffe8b8')))
    d.ellipse([340, 18, 354, 32], fill='#e8dcc0')
    d.ellipse([344, 16, 358, 30], fill=sky[0])
    # 远山两层
    for base, seed, c in ((96, 3, '#1b1c30'), (122, 8, '#161626')):
        pts = [(0, base)]
        y = base
        r2 = random.Random(seed)
        for x in range(0, W + 16, 16):
            y = max(base - 26, min(base + 6, y + r2.randint(-9, 9)))
            pts.append((x, y))
        d.polygon([*pts, (W, H), (0, H)], fill=c)
    # 井架（右边）
    gx = 318
    for a, b in (((gx, 170), (gx + 22, 56)), ((gx + 64, 170), (gx + 42, 56))):
        d.line([a, b], fill=WOOD[1], width=5)
        d.line([a, b], fill=WOOD[2], width=3)
    for y in (86, 116, 146):
        t = (170 - y) / 114
        rect(d, round(gx + 22 * t), y, round(64 - 44 * t), 3, WOOD[1])
    rect(d, gx + 16, 52, 34, 6, WOOD[2])
    rect(d, gx + 16, 52, 34, 1, WOOD[4])
    sheave(d, gx + 33, 46, 11)
    rect(d, gx + 32, 46, 1, 124, STEEL[3])
    # 坑口（左边）：岩坡 + 木门框 + 铁轨伸出来
    d.polygon([(0, 92), (42, 84), (96, 96), (132, 128), (150, 176), (0, 176)], fill='#24233a')
    for y, x, w, h in ((96, 0, 30, 22), (104, 26, 34, 20), (118, 70, 30, 24), (140, 104, 30, 24), (124, 4, 28, 26)):
        stone(d, x, y, w, h, SLATE, x + y)
    rect(d, 34, 120, 52, 56, INK)
    for x in (30, 84):
        timber(d, x, 116, 7, 60, x)
    timber(d, 26, 110, 68, 8, 7)
    hang_lantern(im, d, 60, 126, 6, 30)
    floor(d, 176, seed=6, palette=SLATE)
    rails(d, 34, 260, 175)
    mine_cart(d, 120, 174)
    return im


# ---------------------------------------------------------------- 下井过场：上下无缝的井筒
def draw_descent():
    """先画 3 倍高，每样东西都在 y、y+234、y+468 各画一次，取中间那段就首尾相接。"""
    full = Image.new('RGBA', (W, H * 3), _hex('#0b0b16') + (255,))
    d = ImageDraw.Draw(full)
    rng = random.Random(17)
    specks = [(rng.randrange(120, 296), rng.randrange(H), rng.choice(('#151522', '#1a1928', '#202132'))) for _ in range(160)]
    for k in range(3):
        oy = k * H
        for x, y, c in specks:
            rect(d, x, oy + y, rng.choice((1, 2)), 1, c)
    # 两侧岩壁：一行一行的石块，行数能整除 234
    rows = 9
    rh = H // rows
    for k in range(3):
        for r in range(rows):
            y = k * H + r * rh
            stones(d, -6, y, 128, 20, rh + 2, 100 + r, DARK_STONE if r % 3 else DARK_SLATE)
            stones(d, 296, y, 128, 20, rh + 2, 200 + r, DARK_STONE if r % 3 else DARK_SLATE)
    # 罐道：两根立木 + 钢轨，横撑每 39 像素一根（234/6）
    for x in (112, 297):
        rect(d, x, 0, 7, H * 3, WOOD[2])
        rect(d, x, 0, 1, H * 3, WOOD[4])
        rect(d, x + 5, 0, 2, H * 3, WOOD[1])
        rect(d, x + (8 if x < 200 else -3), 0, 2, H * 3, STEEL[3])
    for k in range(3):
        for r in range(6):
            y = k * H + r * 39 + 10
            timber(d, 104, y, 24, 5, r)
            timber(d, 289, y, 24, 5, r + 9)
            rivet(d, 114, y + 1)
            rivet(d, 299, y + 1)
        for x, y in ((58, 40), (356, 157)):
            lantern(d, x, k * H + y)
        for x, y, s in ((40, 96, 1), (380, 70, 2), (70, 190, 3), (350, 214, 4)):
            gold_vein(d, x, k * H + y, s)
    im = full.crop((0, H, W, 2 * H))
    for x, y in ((58, 40), (356, 157)):
        glow(im, x + 1, y + 6, 30)
    # 光斑也要首尾相接：把跨边的那部分在另一头再补一次
    for x, y in ((58, 40), (356, 157)):
        for oy in (-H, H):
            glow(im, x + 1, y + 6 + oy, 30)
    return im


def draw_lift_deck():
    w, h = 138, 17
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rect(d, 0, 2, w, 2, STEEL[3])
    rect(d, 0, 2, w, 1, '#94909a')
    rect(d, 1, 4, w - 2, 8, WOOD[2])
    for x in range(1, w - 1, 9):
        rect(d, x, 5, 1, 6, WOOD[1])
    rect(d, 1, 4, w - 2, 1, WOOD[4])
    rect(d, 1, 10, w - 2, 2, WOOD[0])
    rect(d, 0, 12, w, 3, STEEL[2])
    rect(d, 0, 12, w, 1, STEEL[3])
    for x in range(4, w - 3, 14):
        rivet(d, x, 13)
    for x in (2, w - 6):
        rect(d, x, 0, 4, 17, STEEL[1])
        rect(d, x, 0, 1, 17, STEEL[3])
    return im


def build():
    save(draw_station(), 'screens', 'station')
    save(draw_route(), 'screens', 'route')
    save(draw_report(), 'screens', 'report')
    save(draw_menu(), 'screens', 'menu')
    save(draw_descent(), 'screens', 'descent')
    save(draw_lift_deck(), 'ui', 'lift-deck')


if __name__ == '__main__':
    build()
    print('ok ->', os.path.abspath(OUT))
