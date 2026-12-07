"""首领 v3：三个 Boss 按小怪 v3 的画法重画。

做法：一层一层往上叠零件（球面 / 斜面打光的几何块 + 手画 ASCII 细节），
每个零件压在别的零件上时自动描一圈深色分界线，最后整体描外轮廓、加影子。
光从左上来；眼睛统一用发光色（蓄力时 variants() 会把它们变红）。
"""
import math
import os
import sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Pix, ascii_pix, RAMPS, OUTLINE
from bestiary import Sprite, EYE, EYE2, SHADOW, BASE_KEYS

R = RAMPS
LINE = '#1a1420'
LIGHT = (-0.55, -0.68, 0.48)
_n = math.sqrt(sum(v * v for v in LIGHT))
LIGHT = tuple(v / _n for v in LIGHT)


# ---------------------------------------------------------------- 形状
def m_ellipse(cx, cy, rx, ry):
    out = set()
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0:
                out.add((x, y))
    return out


def m_rect(x, y, w, h):
    return {(xx, yy) for yy in range(y, y + h) for xx in range(x, x + w)}


def m_rrect(x, y, w, h, r=1):
    s = m_rect(x, y, w, h)
    for (cx, cy) in ((x, y), (x + w - 1, y), (x, y + h - 1), (x + w - 1, y + h - 1)):
        for i in range(r):
            for j in range(r - i):
                s.discard((cx + (i if cx == x else -i), cy + (j if cy == y else -j)))
    return s


def m_poly(pts):
    out = set()
    ys = [p[1] for p in pts]
    for y in range(int(min(ys)) - 1, int(max(ys)) + 2):
        yc = y + 0.5
        xs = []
        for i in range(len(pts)):
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % len(pts)]
            if (y1 <= yc < y2) or (y2 <= yc < y1):
                xs.append(x1 + (yc - y1) * (x2 - x1) / (y2 - y1))
        xs.sort()
        for a, b in zip(xs[::2], xs[1::2]):
            for x in range(int(math.floor(a + 0.5)), int(math.floor(b + 0.5))):
                out.add((x, y))
    return out


def m_cut(mask, fn):
    return {p for p in mask if not fn(*p)}


# ---------------------------------------------------------------- 打光
def sphere(mask, cx, cy, rx, ry, ramp, bands=(0.05, 0.45, 0.8), rim=True):
    """球面打光：ramp 由暗到亮，bands 为切换阈值（len(ramp) - 1 个）。"""
    out = {}
    for (x, y) in mask:
        nx = (x + 0.5 - cx) / rx
        ny = (y + 0.5 - cy) / ry
        nz = math.sqrt(max(0.0, 1 - nx * nx - ny * ny))
        d = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]
        i = sum(1 for b in bands if d > b)
        if rim and ((x + 1, y) not in mask or (x, y + 1) not in mask):
            i = 0
        out[(x, y)] = ramp[min(i, len(ramp) - 1)]
    return out


def bevel(mask, light, mid, dark, hl=None, deep=None):
    """斜面打光：左上边亮、右下边暗，中间一种颜色；deep 是右下第二圈。"""
    out = {}
    for (x, y) in mask:
        c = mid
        if (x - 1, y) not in mask or (x, y - 1) not in mask:
            c = light
        if (x + 1, y) not in mask or (x, y + 1) not in mask:
            c = dark
        elif deep and ((x + 2, y) not in mask or (x, y + 2) not in mask):
            c = deep
        out[(x, y)] = c
    if hl:
        top = min(out, key=lambda p: (p[1] + p[0] * 0.6))
        out[top] = hl
        out[(top[0] + 1, top[1])] = hl if (top[0] + 1, top[1]) in out else None
        out = {k: v for k, v in out.items() if v}
    return out


def flat(mask, c):
    return {p: c for p in mask}


class Canvas:
    def __init__(self):
        self.pix = Pix()

    def part(self, colors, sep=LINE):
        """叠一个零件：压在已有像素上的那一圈先画深色分界线。"""
        mask = set(colors)
        if sep:
            for (x, y) in mask:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    q = (x + dx, y + dy)
                    if q not in mask and q in self.pix.p:
                        self.pix.p[q] = sep
        for k, c in colors.items():
            self.pix.p[k] = c
        return self

    def dots(self, pts, c):
        for p in pts:
            self.pix.p[p] = c
        return self

    def ascii(self, rows, keys, ox, oy):
        k = dict(BASE_KEYS)
        k.update(keys)
        self.pix.paste(ascii_pix(rows, k, ox, oy))
        return self


def finish(pix, shadow=True, shadow_scale=0.4, center=None):
    bx, by, _, _ = pix.bbox()
    pix = pix.outline(OUTLINE).shifted(1 - bx, 1 - by)
    x0, y0, x1, y1 = pix.bbox()
    w, h = x1 + 1, y1 + 1
    sh = None
    if shadow:
        cx = (x0 + x1 + 1) / 2
        rx = (x1 - x0 + 1) * shadow_scale
        sh = Pix()
        base = y1
        for y in (base - 1, base, base + 1):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - base - 0.2) / 2.2) ** 2 <= 1:
                    if (x, y) not in pix.p:
                        sh.set(x, y, SHADOW)
    sp = Sprite(pix, w, h, sh)
    if center:
        sp.anchor = (center[0] + 1 - bx, center[1] + 1 - by)
    return sp


IRON = R['iron']        # 0 最暗 … 5 最亮
RUST = R['rust']
LAVA = R['lava']
ROCK = R['rock']
SOUL = R['soul']


# ====================================================================== 封井铁骸
def iron_wreck():
    c = Canvas()
    # 背后：烟囱、车轮轴
    c.part(bevel(m_rect(37, 3, 6, 12), IRON[3], IRON[2], IRON[1]))
    c.part(bevel(m_rect(36, 0, 8, 3), IRON[4], IRON[3], IRON[1], hl=IRON[5]))
    c.dots([(x, 7) for x in range(37, 43)] + [(x, 11) for x in range(37, 43)], IRON[1])
    c.part(flat(m_rect(15, 39, 20, 3), IRON[1]))
    for wx in (15, 35):
        ring = m_ellipse(wx, 41, 6, 6)
        c.part(sphere(ring, wx, 41, 6, 6, [IRON[1], IRON[2], IRON[3], IRON[4]]))
        hub = m_ellipse(wx, 41, 3.6, 3.6)
        c.part(flat(hub, '#1a1420'), sep=None)
        c.dots([(wx - 1, y) for y in range(38, 44)] + [(x, 40) for x in range(wx - 3, wx + 2)], IRON[2])
        c.dots([(wx - 1, 40)], IRON[4])
    # 肩甲（背后那半）
    for sx in (11, 39):
        dome = m_cut(m_ellipse(sx, 19, 9, 7), lambda x, y: y > 22)
        c.part(sphere(dome, sx, 19, 9, 7, [IRON[1], IRON[2], IRON[3], IRON[4], IRON[5]], bands=(0.0, 0.35, 0.7, 0.9)))
        c.dots([(sx - 6, 19), (sx - 3, 15), (sx + 1, 14), (sx + 5, 16)], IRON[5])
    # 车斗身体
    body = m_poly([(11, 16), (39, 16), (37, 38), (13, 38)])
    c.part(bevel(body, RUST[3], RUST[2], RUST[1], deep=None))
    c.part(bevel(m_rect(10, 15, 30, 4), IRON[4], IRON[3], IRON[1], hl=IRON[5]))
    c.part(bevel(m_rect(12, 35, 26, 3), IRON[3], IRON[2], IRON[1]))
    # 锈斑、刮痕
    c.dots([(14, 22), (15, 23), (15, 24), (34, 21), (35, 22), (33, 31), (16, 32), (17, 33)], RUST[1])
    c.dots([(13, 20), (13, 21), (36, 27), (21, 34), (28, 33)], RUST[4])
    c.dots([(13, 22), (36, 22), (14, 32), (35, 32)], IRON[5])
    c.dots([(13, 23), (36, 23), (14, 33), (35, 33)], IRON[1])
    # 炉心窗
    win = m_rrect(18, 21, 14, 12, 2)
    c.part(bevel(win, IRON[1], IRON[2], IRON[4]))
    inner = m_rrect(19, 22, 12, 10, 2)
    c.part(flat(inner, '#1a1420'), sep=None)
    core = m_ellipse(25, 27, 5.2, 4.6)
    c.part(sphere(core, 24.5, 26.5, 5.2, 4.6, [LAVA[2], LAVA[3], LAVA[4], LAVA[5]], bands=(-0.3, 0.3, 0.75), rim=False), sep=None)
    for bx in (21, 24, 25, 28):
        if bx in (24, 25):
            continue
        c.dots([(bx, y) for y in range(22, 32)], IRON[2])
        c.dots([(bx, 22)], IRON[4])
    c.dots([(21, 27), (28, 27)], IRON[1])
    # 头盔
    head = m_cut(m_ellipse(25, 10, 10, 8.5), lambda x, y: y > 15)
    c.part(sphere(head, 25, 10, 10, 8.5, [IRON[1], IRON[2], IRON[3], IRON[4], IRON[5]], bands=(0.0, 0.35, 0.68, 0.9)))
    c.part(bevel(m_rect(15, 13, 20, 2), IRON[3], IRON[2], IRON[1]))
    c.part(flat(m_rrect(17, 7, 16, 6, 2), '#1a1420'))
    c.dots([(x, 6) for x in range(18, 32)], IRON[1])
    c.dots([(19, 8), (20, 8), (21, 8), (28, 8), (29, 8), (30, 8)], EYE)
    c.dots([(19, 9), (20, 9), (21, 9), (28, 9), (29, 9), (30, 9)], EYE2)
    c.dots([(22, 9), (27, 9)], EYE2)
    c.dots([(21, 11), (22, 11), (24, 11), (25, 11), (27, 11), (28, 11)], IRON[2])
    c.dots([(15, 13), (34, 13)], IRON[5])
    # 头灯（裂了）
    c.part(bevel(m_rect(22, 0, 6, 3), IRON[3], IRON[2], IRON[1]))
    c.part(flat({(23, 1), (24, 1), (25, 1), (26, 1)}, '#f2e8cc'), sep=None)
    c.dots([(23, 1)], '#ffffff')
    c.dots([(25, 1)], '#968a76')
    # 左臂：钻头
    c.part(bevel(m_rect(4, 22, 7, 8), IRON[3], IRON[2], IRON[1]))
    c.part(sphere(m_ellipse(7.5, 30, 3.5, 3), 7.5, 30, 3.5, 3, [IRON[0], IRON[1], IRON[2]]))
    c.part(bevel(m_rrect(1, 31, 13, 6, 1), RUST[4], RUST[3], RUST[1], deep=RUST[2]))
    c.dots([(3, 33), (11, 33)], IRON[5])
    drill = m_poly([(1.5, 37), (13.5, 37), (7.5, 48)])
    dc = {}
    for (x, y) in drill:
        band = ((x - y) // 2) % 2
        col = IRON[4] if band == 0 else IRON[2]
        if x + 0.5 > 7.5 + (y - 37) * 0.1:
            col = IRON[3] if band == 0 else IRON[1]
        if (x + 1, y) not in drill:
            col = IRON[0]
        dc[(x, y)] = col
    dc[(3, 37)] = IRON[5]
    dc[(4, 37)] = IRON[5]
    c.part(dc)
    # 右臂：铲斗
    c.part(bevel(m_rect(39, 22, 7, 8), IRON[3], IRON[2], IRON[1]))
    c.part(sphere(m_ellipse(42.5, 30, 3.5, 3), 42.5, 30, 3.5, 3, [IRON[0], IRON[1], IRON[2]]))
    bucket = m_poly([(36, 31), (49, 31), (49, 38), (46, 41), (36, 41)])
    c.part(bevel(bucket, RUST[3], RUST[2], RUST[1]))
    c.part(bevel(m_rect(36, 31, 13, 2), IRON[4], IRON[3], IRON[2]))
    for tx in (37, 40, 43):
        c.part(flat({(tx, 41), (tx + 1, 41), (tx, 42), (tx + 1, 42), (tx, 43)}, IRON[4]))
        c.dots([(tx + 1, 42)], IRON[2])
    c.dots([(38, 35), (39, 35), (44, 34)], RUST[1])
    c.dots([(37, 34), (47, 36)], RUST[4])
    return finish(c.pix, shadow=True)


# ====================================================================== 倒灌炉心
def sphere_idx(mask, cx, cy, rx, ry, bands, rim=True):
    out = {}
    for (x, y) in mask:
        nx = (x + 0.5 - cx) / rx
        ny = (y + 0.5 - cy) / ry
        nz = math.sqrt(max(0.0, 1 - nx * nx - ny * ny))
        d = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]
        i = sum(1 for b in bands if d > b) + 1
        if rim and ((x + 1, y) not in mask or (x, y + 1) not in mask):
            i = 0
        out[(x, y)] = i
    return out


def furnace():
    c = Canvas()
    BR = ['#3e1c14', '#5e2a1a', '#8a3f24', '#b25a32', '#d47c48']   # 砖
    # 烟囱 + 火苗
    flame = m_poly([(20, 3), (21, -3), (23, 0), (25.5, -6), (28, -1), (30, -4), (31, 3)])
    c.part(sphere(flame, 25.5, 1, 7, 7, [LAVA[2], LAVA[3], LAVA[4], LAVA[5]], bands=(0.0, 0.4, 0.75), rim=False), sep=None)
    c.part(bevel(m_rect(19, 3, 13, 9), ROCK[4], ROCK[3], ROCK[1]))
    c.part(bevel(m_rect(18, 2, 15, 3), ROCK[5], ROCK[4], ROCK[2]))
    c.dots([(x, 7) for x in range(19, 32)], ROCK[1])
    c.dots([(22, 8), (22, 9), (22, 10), (28, 5), (28, 6)], ROCK[1])
    # 炉身（砖）
    body = m_cut(m_ellipse(25.5, 30, 23, 21), lambda x, y: y > 46)
    idx = sphere_idx(body, 25.5, 30, 23, 21, bands=(0.1, 0.5, 0.82))
    bc = {}
    for (x, y), i in idx.items():
        row = (y - 12) // 4
        mortar = (y - 12) % 4 == 0 or (x + (3 if row % 2 else 0)) % 7 == 0
        if mortar and i > 0:
            i = max(1, i - 2)
        bc[(x, y)] = BR[min(i, len(BR) - 1)]
    c.part(bc)
    # 铁箍
    band = {p for p in body if 14 <= p[1] <= 16}
    c.part(bevel(band, IRON[4], IRON[3], IRON[1]))
    band2 = {p for p in body if 42 <= p[1] <= 44}
    c.part(bevel(band2, IRON[3], IRON[2], IRON[1]))
    c.dots([(x, 15) for x in range(6, 46, 5)], IRON[5])
    # 眉甲 + 眼（怒眉：靠中间那头压低）
    for side in (-1, 1):
        ex = 25.5 + side * 9.5
        hi, lo = (15, 18) if side < 0 else (18, 15)
        brow = m_poly([(ex - 6.5, hi), (ex + 6.5, lo), (ex + 6.5, lo + 2.5), (ex - 6.5, hi + 2.5)])
        eye = m_ellipse(ex, 22.5, 4.6, 2.8)
        c.part(flat(eye, '#1a1420'))
        x0 = int(ex - 3)
        c.dots([(x0 + i, 21) for i in range(1, 5)] + [(x0 + i, 22) for i in range(6)], EYE)
        c.dots([(x0 + i, 23) for i in range(1, 5)], EYE2)
        c.part(bevel(brow, IRON[4], IRON[3], IRON[1]))
    # 炉口（嘴）
    maw = m_ellipse(25.5, 34, 14, 8.5)
    c.part(bevel(maw, ROCK[1], ROCK[2], ROCK[3]))
    inner = m_ellipse(25.5, 34.5, 12, 6.8)
    c.part(sphere(inner, 25.5, 36, 12, 7.5, [LAVA[1], LAVA[2], LAVA[3], LAVA[4], LAVA[5]], bands=(-0.2, 0.25, 0.6, 0.85), rim=False), sep=None)
    # 炉栅牙
    for tx in range(15, 37, 4):
        c.part(flat({(tx, 28), (tx + 1, 28), (tx + 2, 28), (tx, 29), (tx + 1, 29), (tx + 2, 29), (tx + 1, 30), (tx + 1, 31)}, IRON[3]), sep=None)
        c.dots([(tx, 28), (tx + 1, 28)], IRON[5])
        c.dots([(tx + 2, 29)], IRON[1])
    for tx in range(17, 35, 4):
        c.part(flat({(tx, 40), (tx + 1, 40), (tx + 2, 40), (tx, 39), (tx + 1, 39), (tx + 2, 39), (tx + 1, 38)}, IRON[2]), sep=None)
        c.dots([(tx + 1, 38), (tx, 39)], IRON[4])
    # 铁管手
    for side in (-1, 1):
        x0 = 1 if side < 0 else 44
        pipe = m_rect(x0, 26, 6, 5) | m_rect(x0 + (0 if side < 0 else 1), 30, 5, 9)
        c.part(bevel(pipe, IRON[4], IRON[3], IRON[1]))
        c.part(bevel(m_rect(x0 - 1, 37, 8, 3), IRON[3], IRON[2], IRON[1]))
        c.dots([(x0 + 2, 40), (x0 + 3, 40), (x0 + 2, 41), (x0 + 3, 41), (x0 + 3, 42)], LAVA[4])
        c.dots([(x0 + 2, 40)], LAVA[5])
        c.dots([(x0 + 3, 42)], LAVA[3])
    # 熔岩滴
    for (dx, n) in ((20, 3), (27, 4), (31, 2)):
        c.dots([(dx, 43 + i) for i in range(n)], LAVA[4])
        c.dots([(dx, 43)], LAVA[5])
    # 脚
    for fx in (10, 33):
        c.part(bevel(m_rrect(fx, 45, 9, 4, 1), IRON[3], IRON[2], IRON[1]))
    return finish(c.pix, shadow=True, center=(25.5, 28))


# ====================================================================== 空灯之王
def empty_lamp():
    c = Canvas()
    SO = SOUL                 # 0 暗 … 4 亮
    DEEP = '#1c1236'
    GOLD = R['gold']
    # 拖尾（破布下摆，越往下越暗）
    tail = m_poly([(10, 30), (36, 30), (38, 40), (34, 38), (32, 46), (28, 41), (24, 50), (20, 42), (15, 47), (13, 39), (8, 41)])
    tc = {}
    for (x, y) in tail:
        i = 3 if y < 36 else 2 if y < 43 else 1
        if (x + 1, y) not in tail or (x, y + 1) not in tail:
            i = max(0, i - 1)
        if y >= 43 and (x + y) % 2:
            i = 0
        tc[(x, y)] = SO[i]
    c.part(tc)
    # 左手提着的空灯笼（在身后）
    c.dots([(6, y) for y in range(25, 29)], IRON[3])
    cage = m_rrect(1, 30, 11, 13, 2)
    c.part(bevel(cage, IRON[5], IRON[4], IRON[2]))
    c.part(flat(m_rect(3, 32, 7, 9), '#24304a'), sep=None)
    c.dots([(3, 32), (4, 32), (3, 33)], '#4a6a9a')
    c.dots([(6, y) for y in range(32, 41)], IRON[3])
    c.dots([(5, 39), (6, 38), (7, 39), (6, 39)], '#5a8cc8')
    c.dots([(6, 38)], '#c4fff4')
    c.part(bevel(m_rect(2, 28, 9, 3), R['gold'][4], R['gold'][3], R['gold'][1]))
    c.part(bevel(m_rect(2, 41, 9, 2), R['gold'][3], R['gold'][2], R['gold'][1]))
    # 斗篷身体
    cloak = m_poly([(12, 19), (34, 19), (40, 30), (37, 37), (9, 37), (6, 30)])
    c.part(sphere(cloak, 21, 24, 18, 15, [SO[0], SO[1], SO[2], SO[3], SO[4]], bands=(-0.15, 0.2, 0.6, 0.9)))
    c.dots([(x, 36) for x in range(10, 37) if x % 3 == 0], SO[0])
    # 袖子 + 骨手
    sleeve_l = m_poly([(7, 22), (13, 21), (12, 28), (6, 29)])
    c.part(bevel(sleeve_l, SO[3], SO[2], SO[0]))
    c.part(flat({(5, 28), (6, 28), (5, 29), (6, 29), (7, 29)}, '#d8caa6'))
    sleeve_r = m_poly([(33, 21), (40, 18), (44, 22), (39, 27)])
    c.part(bevel(sleeve_r, SO[3], SO[2], SO[0]))
    c.part(flat({(43, 15), (44, 15), (42, 16), (43, 16), (44, 16), (45, 16), (43, 17), (44, 17), (45, 17), (44, 18), (45, 18), (45, 14), (42, 14)}, '#d8caa6'))
    c.dots([(44, 18), (45, 18), (45, 17)], '#a89a7c')
    # 胸口扣（发光的魂石）
    c.part(sphere(m_ellipse(23, 26, 3.2, 3.2), 23, 26, 3.2, 3.2, [GOLD[1], GOLD[2], GOLD[3], GOLD[4]]))
    c.part(flat({(22, 25), (23, 25), (22, 26), (23, 26)}, '#62d6d2'), sep=None)
    c.dots([(22, 25)], '#c4fff4')
    # 兜帽
    hood = m_poly([(23, 2), (31, 6), (35, 14), (35, 22), (11, 22), (11, 14), (15, 6)])
    c.part(sphere(hood, 21, 11, 14, 12, [SO[1], SO[2], SO[3], SO[4]], bands=(-0.1, 0.35, 0.78)))
    face = m_ellipse(23, 15.5, 8, 6.5)
    c.part(flat(face, '#140f18'))
    c.dots([(x, 10) for x in range(18, 29)], SO[1])
    c.dots([(18, 14), (19, 14), (27, 14), (28, 14)], EYE)
    c.dots([(18, 15), (19, 15), (27, 15), (28, 15)], EYE2)
    c.dots([(17, 14), (29, 14)], EYE2)
    # 王冠
    crown = m_rect(16, 3, 15, 3) | {(16, 2), (16, 1), (17, 2), (20, 2), (21, 2), (20, 1), (23, 2), (23, 1), (23, 0), (24, 2), (24, 1), (26, 2), (27, 2), (27, 1), (30, 2), (30, 1), (29, 2)}
    c.part(bevel(crown, GOLD[4], GOLD[3], GOLD[1]))
    c.dots([(19, 4), (27, 4)], '#62d6d2')
    c.dots([(23, 4)], '#e04a3c')
    c.dots([(23, 0)], GOLD[4])
    return finish(c.pix, shadow=False, center=(23, 24))


BOSSES = {'iron_wreck': iron_wreck, 'furnace': furnace, 'empty_lamp': empty_lamp}
