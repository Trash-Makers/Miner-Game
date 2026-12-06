"""主菜单井道和各个界面的场景图，全部用 scene_kit 的同一套画笔 + 战斗小人 v2 生成。

    python3 miner-pixel-v2/tools/scenes.py      # 输出到 miner-pixel-v2/scenes/

主菜单部分从 gen-shaft-menu-art.py 搬来（岩壁、框、井道、四条支巷、矿车、灯光都不变），
不同的是小场景里的四个矿工、升降笼里的小人都换成局内同一套小人，矿石换成局内的普通矿。
"""
import os
import random
import sys
from collections import Counter

sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image, ImageDraw  # noqa: E402

import miners as M  # noqa: E402
from px import OUTLINE, hexrgba  # noqa: E402
from scene_kit import (INK, SLATE, STONE, SHALE, WOOD, STEEL, GOLD, TEAL, NEAREST, TUN_H,  # noqa: E402,F401
                       rect, cluster, stone, stones, ridge, pool, lantern, timber, rivet, platform,
                       crystals, cable, axle, draw_tunnel)

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(HERE, '..', 'scenes')
NW, NH = 426, 240
LANDINGS = (82, 124, 166, 208)
NARROW_LANDINGS = (58, 97, 136, 175)


def png(image, name):
    os.makedirs(OUT, exist_ok=True)
    image.save(os.path.join(OUT, f'{name}.png'), optimize=True)


def _hex(c):
    c = c.lstrip('#')
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def _rgba(c):
    return (*_hex(c), 255)


# ---------------------------------------------------------------- 小人
def actor(scene, cid, state, x, feet, flip=False, frame=0):
    """把 48×48 的战斗帧贴到场景里：x 是身体中线，feet 是鞋底那一行。"""
    cell = M.frames(cid)[state][frame].image(48, 48)
    if flip:
        cell = cell.transpose(Image.FLIP_LEFT_RIGHT)
    scene.alpha_composite(cell, (x - 24, feet - 44))


def mini(cell, phase=1):
    """48×48 → 24×24 的小号人物：2×2 取主色，再沿剪影重描 1 像素外框。"""
    out_rgb = hexrgba(OUTLINE)[:3]
    src = cell.load()
    im = Image.new('RGBA', (24, 24), (0, 0, 0, 0))
    px = im.load()
    for y in range(24):
        for x in range(24):
            cols = [src[2 * x + dx, 2 * y + dy + phase] for dx in (0, 1) for dy in (0, 1) if 2 * y + dy + phase < 48]
            op = [c for c in cols if c[3] > 200]
            if len(op) < 2:
                continue
            inner = [c for c in op if c[:3] != out_rgb]
            px[x, y] = Counter(inner).most_common(1)[0][0] if inner and (len(inner) >= 2 or len(op) == 2) else (*out_rgb, 255)
    out = im.copy()
    po = out.load()
    for y in range(24):
        for x in range(24):
            if px[x, y][3] == 0 and any(0 <= x + dx < 24 and 0 <= y + dy < 24 and px[x + dx, y + dy][3] > 200
                                        and px[x + dx, y + dy][:3] != out_rgb
                                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                po[x, y] = (*out_rgb, 255)
    return out


def ore_common():
    """局内的普通矿（miner-art/objects.png 里 24×24 那块）。"""
    objects = Image.open(os.path.join(REPO, 'miner-art', 'objects.png')).convert('RGBA')
    return objects.crop((0, 80, 24, 104))


# ---------------------------------------------------------------- 主菜单：岩壁、框、井道（原样）
def draw_rock_wall(w=NW, h=NH, seed=11):
    im = Image.new('RGB', (w, h), INK)
    d = ImageDraw.Draw(im)
    rng = random.Random(seed)
    for y in range(-34, h + 68, 31):
        seam = [(-10, y)]
        for x in range(17, w + 32, 23):
            seam.append((x + rng.randrange(-6, 7), y - x // 9 + rng.randrange(-6, 10)))
        d.polygon([*seam, (w, h), (0, h)], fill=rng.choice(('#1a1928', '#1d1e2e', '#202132')))
        for left, right in zip(seam, seam[1:]):
            if rng.randrange(4):
                d.line([left, right], fill='#151522', width=2)
            if rng.randrange(3) == 0:
                x, py = left
                d.line([(x, py - 2), (right[0] - 4, right[1] - 2)], fill='#2e3043')
                d.line([(x, py + 1), (x + 5, py + 7), (x + 3, py + 13)], fill='#171725')
    cluster(d, 58, (0, 0, w, h), ('#2a2a3d', '#171724', '#252637'), 640 * w * h // (NW * NH))
    if (w, h) == (NW, NH):
        spots = ((18, 39), (221, 29), (264, 37), (304, 115), (390, 69), (401, 157), (275, 216), (201, 223))
    else:
        spots = [(rng.randrange(8, w - 8), rng.randrange(8, h - 8)) for _ in range(w * h // 12000)]
    for x, y in spots:
        d.line([(x - 7, y + 4), (x - 1, y), (x + 3, y), (x + 7, y - 3)], fill='#35394e')
        d.line([(x, y + 1), (x + 3, y), (x + 5, y - 1)], fill=rng.choice(('#63525d', '#47616c', '#775845')))
        d.point((x + 3, y), fill='#8a7480')
    return im


def draw_frame():
    w, h = 246, 150
    im = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(im)
    for x in (4, w - 12):
        timber(d, x, 6, 8, h - 12, x)
    timber(d, 2, 1, w - 4, 8, 8)
    timber(d, 2, h - 6, w - 4, 5, 22)
    for x, top, plate_height in ((0, 0, 10), (w - 13, 0, 10), (0, h - 7, 7), (w - 13, h - 7, 7)):
        rect(d, x, top, 13, plate_height, STEEL[2])
        rect(d, x + 1, top, 11, 1, STEEL[3])
        for dx in (2, 9):
            rivet(d, x + dx, top + 2)
            rivet(d, x + dx, top + plate_height - 3)
    return im


def draw_shaft_wall(height, landings):
    w = 169
    im = Image.new('RGBA', (w, height))
    d = ImageDraw.Draw(im)
    rng = random.Random(36)
    left = [(rng.randint(66, 70), y) for y in range(0, height + 6, 6)]
    right = [(rng.randint(103, 108), y) for y in range(0, height + 6, 6)]
    d.polygon([*left, *reversed(right)], fill='#151522')
    d.line(left, fill=SLATE[1])
    d.line(right, fill=SLATE[1])
    rect(d, 74, 0, 25, height, '#0b0b16')
    for y in range(16, height, 23):
        rect(d, 72, y, 29, 4, WOOD[1])
        rect(d, 72, y, 29, 1, WOOD[3])
    for x in (74, 97):
        rect(d, x, 0, 2, height, STEEL[2])
        d.line((x, 0, x, height), fill=STEEL[3])
        for y in range(18, height, 23):
            d.point((x, y), fill=STEEL[4])
    for index, y in enumerate(landings):
        x = 72 if index % 2 == 0 else 97
        rect(d, x, y, 4, 4, STEEL[1])
        rect(d, x, y, 4, 1, STEEL[4])
    axle(d, 86, 4, 9, STEEL)
    fade = Image.new('RGBA', (w, height))
    fd = ImageDraw.Draw(fade)
    for i in range(26):
        fd.line([66, height - 26 + i, 108, height - 26 + i], fill=(6, 6, 12, 9 * i))
    return Image.alpha_composite(im, fade)


def draw_cart():
    w, h = 13, 10
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(1, 3), (12, 3), (11, 8), (2, 8)], fill=STEEL[2], outline=STEEL[3])
    d.line([2, 4, 11, 4], fill=STEEL[4])
    rect(d, 3, 0, 7, 3, GOLD[2])
    d.line([3, 0, 10, 0], fill=GOLD[3])
    for cx in (3, 9):
        d.ellipse([cx, 7, cx + 3, h - 1], fill=INK, outline=STEEL[3])
    return im


# ---------------------------------------------------------------- 主菜单小场景（换成局内小人）
CROP = (9, 52, 229, 185)   # 254×234 作图坐标里取 220×133
ORE_AT = (106, 142)        # 24×24 普通矿左上角
LEDGER = ('ledger', 'cast', 47, 125)
HAMMER = ('hammer', 'reel', 184, 113)


def draw_diorama_base():
    image = Image.new('RGBA', (254, 234), _rgba(INK))
    d = ImageDraw.Draw(image)
    ridge(d, 78, 254, 234, 10, '#242434', '#2c2a3e', '#222130')
    ridge(d, 126, 254, 234, 34, '#292b3f', '#363447', '#303045')
    ridge(d, 149, 254, 234, 50, '#222739', '#2e344c', '#2c2e43')
    ridge(d, 187, 254, 234, 29, '#2a2b3a', '#434050', '#343343')
    cluster(d, 71, (11, 70, 239, 208), ('#373448', '#333145', '#2f2d40'), 103)
    for y, x, w, h in ((-9, 207, 32, 30), (5, 227, 28, 25), (25, 220, 24, 18),
                       (43, 224, 29, 20), (60, 219, 29, 24), (80, 229, 26, 29),
                       (107, 222, 30, 24), (125, 226, 34, 27), (148, 232, 27, 29),
                       (169, 221, 33, 28), (186, 228, 27, 24), (203, 221, 36, 28)):
        stone(d, x, y, w, h, SLATE if y < 71 else STONE, x + y)
    for y, x, w, h in ((-8, -5, 42, 21), (0, -8, 20, 25), (19, -8, 18, 27),
                       (41, -4, 14, 21), (62, -6, 18, 19), (80, -11, 26, 25),
                       (105, -8, 24, 22), (127, -7, 23, 24), (148, -5, 17, 23),
                       (166, -6, 23, 26), (186, -9, 32, 29)):
        stone(d, x, y, w, h, SLATE if y < 85 else STONE, x + y)
    pool(d, 57, 92, 2)
    pool(d, 182, 76, 2)
    # 小人比旧图高一截：两座木架的横梁抬高，站台下移，头顶留 8 像素
    timber(d, 24, 81, 7, 76, 1)
    timber(d, 79, 81, 7, 58, 2)
    timber(d, 23, 74, 69, 7, 3)
    timber(d, 154, 66, 7, 74, 4)
    timber(d, 202, 66, 7, 81, 5)
    timber(d, 152, 58, 60, 8, 6)
    for ax, ay in ((25, 155), (158, 138), (203, 138)):
        d.line([(ax, ay), (ax + 13, ay - 17)], fill=WOOD[0], width=4)
        d.line([(ax + 1, ay - 2), (ax + 13, ay - 17)], fill=WOOD[3], width=2)
    platform(d, 11, 128, 79, 14)
    platform(d, 151, 116, 73, 14)
    platform(d, 130, 183, 91, 15)
    crystals(d, 213, 113, 8)
    crystals(d, 74, 126, 7)
    actor(image, *LEDGER)
    actor(image, *HAMMER, flip=True)
    actor(image, 'scout', 'idle', 150, 181)
    actor(image, 'keeper', 'idle', 184, 181, flip=True)
    rect(d, 9, 182, 220, 3, WOOD[0])
    for x in range(13, 229, 8):
        rect(d, x, 182, 3, 3, WOOD[2])
    rect(d, 9, 182, 220, 1, STEEL[3])
    return image.crop(CROP)


def draw_diorama_rig():
    image = Image.new('RGBA', (254, 234), (0, 0, 0, 0))
    d = ImageDraw.Draw(image)
    ox, oy = ORE_AT
    cable(d, (57, 112), (ox + 6, oy + 4))
    cable(d, (173, 99), (ox + 18, oy + 4))
    image.alpha_composite(ore_common(), ORE_AT)
    return image.crop(CROP)


def draw_glints():
    image = Image.new('RGBA', (254, 234))
    d = ImageDraw.Draw(image)
    ox, oy = ORE_AT
    for x, y in ((ox + 1, oy + 7), (ox + 20, oy + 4), (ox + 18, oy + 20), (ox - 3, oy + 15)):
        rect(d, x, y, 3, 1, GOLD[3])
        rect(d, x + 1, y - 1, 1, 3, GOLD[4])
    return image.crop(CROP)


def draw_dust():
    image = Image.new('RGBA', (254, 234), (0, 0, 0, 0))
    rng = random.Random(5)
    for _ in range(9):
        x = rng.randint(20, 230)
        y = rng.randint(70, 170)
        image.putpixel((x, y), (255, 240, 210, rng.randint(90, 180)))
    return image.crop(CROP)


def draw_cage():
    w, h = 27, 34
    im = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(im)
    d.line([(1, 27), (3, 7), (7, 2), (19, 2), (23, 7), (25, 27)], fill=STEEL[3])
    d.line([3, 10, w - 4, 10], fill=STEEL[2])
    d.line([3, 18, w - 4, 18], fill=STEEL[2])
    rect(d, 11, 0, 5, 4, STEEL[2])
    rect(d, 12, 1, 3, 1, STEEL[4])
    rect(d, 1, 26, w - 2, 5, WOOD[2])
    rect(d, 1, 26, w - 2, 1, STEEL[4])
    rivet(d, 4, 27)
    rivet(d, 21, 27)
    return im


def mini_strip(cid, state='walk'):
    """4 帧 19×20 的小号人物条带（升降笼里骑乘的那位）。"""
    frames = [mini(f.image(48, 48)) for f in M.frames(cid)[state]]
    xs, ys = [], []
    for f in frames:
        x0, y0, x1, y1 = f.getbbox()
        xs += [x0, x1]
        ys += [y0, y1]
    cx = (min(xs) + max(xs)) // 2
    bottom = max(ys)
    im = Image.new('RGBA', (76, 20))
    for i, f in enumerate(frames):
        im.alpha_composite(f.crop((cx - 9, bottom - 20, cx + 10, bottom)), (i * 19, 0))
    return im


def draw_lamp_glow():
    s = 22
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for r, a in [(10, 60), (7, 110), (4, 170)]:
        d.ellipse([s // 2 - r, s // 2 - r, s // 2 + r, s // 2 + r], fill=(255, 190, 110, a))
    return im


BRANCHES = [
    ('solo', 'L', 74, 'pick', 3),
    ('multi', 'R', 70, 'helmets', 4),
    ('settings', 'L', 74, 'toolbox', 5),
    ('tutorial', 'R', 70, 'board', 6),
]


def build_menu():
    png(draw_rock_wall(), 'stage-bg')
    png(draw_frame(), 'frame')
    png(draw_shaft_wall(NH, LANDINGS), 'shaft-wall')
    png(draw_shaft_wall(202, NARROW_LANDINGS), 'shaft-wall-narrow')
    for name, side, width, prop, seed in BRANCHES:
        dim = draw_tunnel(False, width, seed, prop)
        lit = draw_tunnel(True, width, seed, prop)
        if side == 'R':
            dim = dim.transpose(Image.FLIP_LEFT_RIGHT)
            lit = lit.transpose(Image.FLIP_LEFT_RIGHT)
        png(dim, f'tunnel-{name}-dim')
        png(lit, f'tunnel-{name}-lit')
    png(draw_cart(), 'cart')
    png(draw_diorama_base(), 'diorama-base')
    png(draw_diorama_rig(), 'diorama-rig')
    png(draw_glints(), 'diorama-glints')
    png(draw_dust(), 'diorama-dust')
    png(draw_cage(), 'cage')
    png(mini_strip('ledger'), 'cage-rider')
    png(draw_lamp_glow(), 'lamp-glow')


if __name__ == '__main__':
    build_menu()
    print('ok ->', os.path.abspath(OUT))
