"""矿石 v3：按怪物 v3 的画法重画，每种矿分小 / 中 / 大三张（不再把一张图缩放）。

游戏里按 2 倍画（1 个美术像素 = 2 个矿场像素）。图的主体约等于碰撞直径：
小 r9 → 9~11 像素，中 r13 → 13~15，大 r18 → 18~20；矿渣 r12、问号袋 r12 → 13~14；钻石 r6 → 7~8。
光从左上来，1 像素深色外轮廓；同一种矿三种尺寸用同一套颜色和造型。
"""
import math
import os
import sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Pix, ascii_pix, RAMPS, OUTLINE
from bosses3 import Canvas, m_ellipse, m_poly, m_rect, m_rrect, sphere, bevel, flat, LIGHT

R = RAMPS
GOLD = R['gold']
CYAN = R['cyan']
VIOLET = R['violet']
ROCKB = ['#2e1f18', '#553a26', '#7a5636', '#a07548', '#c49a62']       # 金矿外面的褐岩
ABYSS = ['#120c1e', '#1e1530', '#2c2046', '#3e2e5e', '#57457c']       # 深渊岩
SLAG = ['#2a2630', '#46404c', '#6a6270', '#8e8694', '#b4adb8']
RED = ['#3e0f14', '#7a1a20', '#b3282c', '#e04a3c', '#ff8a6a']
PAPER = ['#8a7a5e', '#c9bea4', '#efe7d0']


class OreSprite:
    def __init__(self, pix):
        x0, y0, x1, y1 = pix.bbox()
        self.pix = pix.shifted(-x0, -y0)
        self.w, self.h = x1 - x0 + 1, y1 - y0 + 1


def done(c):
    return OreSprite(c.pix.outline(OUTLINE))


def blob(cx, cy, rx, ry, jag, seed):
    """不规则的石块轮廓：8 个角往里外抖一点。"""
    pts = []
    for i in range(10):
        a = i / 10 * math.tau - math.pi / 2
        k = 1 + jag * math.sin(seed * 2.7 + i * 2.3) * (0.6 if i % 2 else 1)
        pts.append((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k))
    return m_poly(pts)


def rock_part(c, mask, cx, cy, rx, ry, ramp, bands=(-0.05, 0.35, 0.72, 0.92)):
    c.part(sphere(mask, cx, cy, rx, ry, ramp, bands=bands))


def nugget(c, cx, cy, r):
    m = m_ellipse(cx, cy, r, r * 0.9)
    c.part(sphere(m, cx, cy, r, r * 0.9, [GOLD[1], GOLD[2], GOLD[3], GOLD[4]], bands=(0.05, 0.45, 0.85)), sep=ROCKB[0])
    hx, hy = int(cx - r * 0.4), int(cy - r * 0.45)
    if r >= 1.8:
        c.dots([(hx, hy)], '#ffffff')


# ---------------------------------------------------------------- 普通矿：褐岩里嵌金块
COMMON = {
    'small': dict(rock=(5, 5.5, 4.6, 4.2, 0.12, 1), nuggets=[(4.2, 4.6, 2.6), (7.2, 7.2, 1.6)]),
    'medium': dict(rock=(7.5, 7.5, 6.8, 6.2, 0.12, 2), nuggets=[(5.8, 5.8, 3.2), (10.2, 9.6, 2.5), (4.6, 10.8, 1.5), (10.8, 4.4, 1.4)]),
    'large': dict(rock=(10, 10, 9.4, 8.6, 0.12, 3), nuggets=[(7.2, 7.2, 4.1), (13.6, 12.6, 3.3), (6.6, 14.4, 2.2), (14.4, 5.2, 1.9), (10.8, 16.4, 1.4)]),
}


def common(size):
    spec = COMMON[size]
    cx, cy, rx, ry, jag, seed = spec['rock']
    c = Canvas()
    rock_part(c, blob(cx, cy, rx, ry, jag, seed), cx - 0.5, cy - 0.5, rx, ry, ROCKB)
    for (x, y, r) in spec['nuggets']:
        nugget(c, x, y, r)
    return done(c)


# ---------------------------------------------------------------- 深渊秘金：黑紫岩 + 发光裂纹
ABYSS_SPEC = {
    'small': dict(rock=(5, 5, 4.6, 4.2, 0.14, 4), veins=[[(2, 4), (4, 5), (5, 4), (7, 6)], [(5, 5), (5, 7)]]),
    'medium': dict(rock=(7.5, 7.5, 6.8, 6.2, 0.14, 5), veins=[[(2, 6), (4, 7), (6, 6), (8, 8), (11, 8)], [(6, 6), (6, 3)], [(8, 8), (8, 11)], [(11, 8), (12, 5)]]),
    'large': dict(rock=(10, 10, 9.4, 8.6, 0.14, 6), veins=[[(2, 8), (5, 9), (8, 8), (10, 11), (14, 11), (17, 9)], [(8, 8), (8, 4), (10, 2)], [(10, 11), (9, 15), (11, 17)], [(14, 11), (15, 15)], [(5, 9), (4, 13)]]),
}


def line_pts(a, b):
    (x0, y0), (x1, y1) = a, b
    n = max(abs(x1 - x0), abs(y1 - y0))
    return [(round(x0 + (x1 - x0) * i / max(1, n)), round(y0 + (y1 - y0) * i / max(1, n))) for i in range(n + 1)]


def abyss(size):
    spec = ABYSS_SPEC[size]
    cx, cy, rx, ry, jag, seed = spec['rock']
    c = Canvas()
    mask = blob(cx, cy, rx, ry, jag, seed)
    rock_part(c, mask, cx - 0.5, cy - 0.5, rx, ry, ABYSS)
    glow = []
    for path in spec['veins']:
        for a, b in zip(path, path[1:]):
            glow += line_pts(a, b)
    glow = [p for p in glow if p in mask]
    halo = {(x + dx, y + dy) for (x, y) in glow for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1))} - set(glow)
    c.dots([p for p in halo if p in mask], '#4a2068')
    c.dots(glow, '#b14ae0')
    joints = [path[i] for path in spec['veins'] for i in range(len(path)) if path[i] in mask]
    c.dots(joints[::2], '#e6a0ff')
    c.dots(joints[:1], '#ffffff')
    return done(c)


# ---------------------------------------------------------------- 雷晶：青色晶簇（手画）
CRYSTAL_KEYS = {
    'H': '#ffffff', 'C': '#8ef4f0', 'c': '#33c4d6', 'b': '#1a7fa8', '9': '#114a6e', '8': '#0f2c36',
    'R': '#58516e', 'r': '#3e3952', '2': '#2a2638', 'V': '#bfe6ff',
}
CRYSTAL = {
    'small': [
        '....C....',
        '...Ccb...',
        '...Ccb.V.',
        '.C.Ccb...',
        'Ccb.Ccb.c',
        'Ccb.Ccbcb',
        '.cbCccbb.',
        '.RrrrrR2.',
        '..2222...',
    ],
    'medium': [
        '......H......',
        '.....HCb.....',
        '.....Ccb..V..',
        '.....Ccb.....',
        '.C...Ccb.....',
        'CCb..Ccb..Cb.',
        'Ccb..Ccb.Ccb.',
        '.Ccb.Ccb.Ccb.',
        '.Ccb.CCcbCcb.',
        '..CcbCccbcb..',
        '..CccCccbb...',
        '.RRrrrrrrrR2.',
        '..r2222222...',
    ],
    'large': [
        '.........H.........',
        '........HCb........',
        '........CCb...V....',
        '........Ccb9.......',
        '..C.....Ccb9..VV...',
        '.CCb....Ccb9.......',
        '.CCb....Ccb9...Cb..',
        '.Ccb9...Ccb9..CCb..',
        '..Ccb9..Ccb9..Ccb9.',
        '..Ccb9.CCccb9.Ccb9.',
        '...Ccb9CCccb9Ccb9..',
        'C..CccbCCccb9Ccb9.C',
        'Cb..CccCCccbbcb9.Cb',
        'Ccb.CccCCccbcb9.Ccb',
        '.CcbCCccCccbb9.Ccb.',
        '..RRRrrrrrrrrrrrR2.',
        '...rr22222222222...',
    ],
}


def crystal(size):
    c = Canvas()
    c.ascii(CRYSTAL[size], CRYSTAL_KEYS, 0, 0)
    return done(c)


# ---------------------------------------------------------------- 爆裂 TNT：一捆红雷管（手画）
TNT_KEYS = {
    'R': '#f0604a', 'r': '#cc3230', 'd': '#962028', '7': '#5e121a',
    'P': '#efe7d0', 'p': '#c9bea4', '5': '#8a7a5e',
    'f': '#5e4a3a', 'S': '#fff0b0', 's': '#ffc556', 'o': '#ff8a3a',
}
TNT = {
    'small': [
        '.....s.',
        '....sSs',
        '....fs.',
        '...f...',
        '.pP.pP.',
        'Rrd7rd7',
        'Rrd7rd7',
        'PPpPPp5',
        'Rrd7rd7',
        'Rrd7rd7',
        '.dd7d7.',
    ],
    'medium': [
        '.......s...',
        '......sSs..',
        '......fs...',
        '.....f.....',
        '..pP.f.....',
        '.pPPppPpP..',
        '.RrdpPPpPp.',
        'RRrd7Rrd7d.',
        'RRrd7Rrd7d7',
        'PPPppPPpp55',
        'RRrd7Rrd7d7',
        'RRrd7Rrd7d7',
        'Rrrd7Rrd7d7',
        '.dd77dd77d.',
    ],
    'large': [
        '.........s....',
        '........sSs...',
        '.......o.s....',
        '.......f......',
        '......f.......',
        '..pPp.f.pPp...',
        '.pPPPpfpPPPp..',
        '.RRrdpPPpPPp7.',
        'RRRrd7RRrd7d7.',
        'RRrrd7RRrd7dd7',
        'RRrrd7RRrd7dd7',
        'PPPPppPPPppp55',
        'pp5pp5pp5pp55.',
        'RRrrd7RRrd7dd7',
        'RRrrd7RRrd7dd7',
        'RRrrd7RRrd7dd7',
        'Rrrdd7Rrdd7d77',
        '.ddd77ddd777..',
    ],
}


def tnt(size):
    c = Canvas()
    c.ascii(TNT[size], TNT_KEYS, 0, 0)
    return done(c)


# ---------------------------------------------------------------- 战斗矿渣：灰色多孔块 + 余火
def slag():
    c = Canvas()
    mask = blob(7, 6.5, 6.2, 5.6, 0.16, 7)
    rock_part(c, mask, 6.5, 6, 6.2, 5.6, SLAG)
    for (x, y) in ((4, 4), (8, 3), (9, 7), (5, 8), (11, 5)):
        if (x, y) in mask and (x + 1, y + 1) in mask:
            c.dots([(x, y)], SLAG[0])
            c.dots([(x + 1, y + 1)], SLAG[3])
    c.dots([(6, 6), (10, 9)], RED[3])
    c.dots([(7, 6)], RED[2])
    c.dots([(3, 9)], R['amber'][3])
    return done(c)


# ---------------------------------------------------------------- 钻石
def diamond():
    k = {'A': '#ffffff', 'B': '#c4fff4', 'C': '#62d6d2', 'D': '#2a99a2', 'F': '#9df6ff'}
    c = Canvas()
    c.ascii([
        '.BAFBC.',
        'BAFFBCD',
        'CBFBCDD',
        '.CBCDD.',
        '..CDD..',
        '...D...',
    ], k, 0, 0)
    return done(c)


# ---------------------------------------------------------------- 问号袋
def bag():
    k = {
        'S': '#c08ad6', 's': '#8a5ca6', '3': '#5e3a78', '2': '#3a2250',
        'T': '#d8a660', 't': '#a4733f',
        'Q': '#ffd862', 'q': '#c98f22',
    }
    c = Canvas()
    c.ascii([
        '....tTt.....',
        '.....tt.....',
        '....sSSs....',
        '...3sSSs3...',
        '..sSSSSSss..',
        '.sSSSQQQss3.',
        'sSSSQq3qQs32',
        'sSSSsssQqs32',
        'sSSSssQqss32',
        'sSSSsssss332',
        '3ssSssQqs332',
        '.3sssssss32.',
        '..33333322..',
    ], k, 0, 0)
    return done(c)


SIZES = ('small', 'medium', 'large')
RARITY = {'common': common, 'tnt': tnt, 'crystal': crystal, 'abyss': abyss}


def all_ores():
    """{rarity: {size: OreSprite}}，矿渣 / 钻石 / 问号袋只有一种尺寸（键名 'one'）。"""
    out = {rid: {s: fn(s) for s in SIZES} for rid, fn in RARITY.items()}
    out['slag'] = {'one': slag()}
    out['diamond'] = {'one': diamond()}
    out['bag'] = {'one': bag()}
    return out
