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


# ====================================================================== 掘洞鼠后（第 1 章第二位）
FUR = ['#231c26', '#3d3240', '#5c4c58', '#806c74', '#a8949a', '#cdbcbc']
PINK = ['#6e2f3a', '#a8505a', '#d8808a', '#f4b0b4']
DIRT = ['#1e1612', '#3a2a1e', '#5a4028', '#7c5a36', '#9c7a4c']


def rat_queen():
    c = Canvas()
    GOLD = R['gold']
    CR = R['crimson']
    # 尾巴（身后，从右边绕上来）
    tail = set()
    for i in range(46):
        t = i / 45
        x = 38 + t * 14 - math.sin(t * 3.0) * 3
        y = 40 - t * 22 + math.sin(t * 5.5) * 2
        w = 2.2 - t * 1.4
        tail |= m_ellipse(x, y, w, w)
    c.part(bevel(tail, PINK[2], PINK[1], PINK[0]))
    c.dots([(int(38 + i * 0.3 * 14 / 4), int(39 - i * 5)) for i in range(1, 4)], PINK[0])
    # 披风（身后）
    cape = m_poly([(12, 18), (40, 18), (46, 40), (41, 37), (38, 42), (33, 38), (28, 43), (22, 38), (16, 42), (12, 37), (6, 40)])
    cc = {}
    for (x, y) in cape:
        i = 3 if y < 26 else 2 if y < 35 else 1
        if (x + 1, y) not in cape or (x, y + 1) not in cape:
            i = max(0, i - 1)
        cc[(x, y)] = CR[i]
    c.part(cc)
    c.dots([(x, 19) for x in range(13, 40)], GOLD[2])
    c.dots([(x, 19) for x in range(13, 40, 4)], GOLD[4])
    # 土堆 + 金块（她坐在上面）
    mound = m_ellipse(26, 43, 25, 6.5)
    c.part(sphere(mound, 22, 40, 25, 8, DIRT, bands=(-0.3, 0.05, 0.4, 0.75)))
    for (gx, gy) in ((8, 42), (13, 45), (40, 44), (45, 42), (31, 46), (19, 46)):
        c.part(sphere(m_ellipse(gx, gy, 2.2, 1.8), gx - 0.5, gy - 0.5, 2.2, 1.8, [GOLD[1], GOLD[2], GOLD[3], GOLD[4]]), sep=LINE)
    c.dots([(24, 41), (28, 42), (36, 41), (16, 41)], DIRT[0])
    # 身体
    body = m_ellipse(26, 29, 16, 13)
    c.part(sphere(body, 26, 29, 16, 13, FUR, bands=(-0.25, 0.1, 0.42, 0.72, 0.92)))
    for (fx, fy) in ((13, 26), (15, 33), (37, 25), (38, 32), (18, 21), (34, 20)):
        c.dots([(fx, fy), (fx + 1, fy + 1)], FUR[1])
    belly = m_ellipse(26, 32, 9.5, 8)
    c.part(sphere(belly, 25, 30, 9.5, 8, ['#8c7c70', '#b8a690', '#dccab0', '#f2e6cc'], bands=(-0.1, 0.35, 0.75)), sep=FUR[1])
    # 前爪捧着一块大金
    nug = m_ellipse(26, 32, 5.5, 4.5)
    c.part(sphere(nug, 25, 31, 5.5, 4.5, [GOLD[0], GOLD[1], GOLD[2], GOLD[3], GOLD[4]], bands=(-0.3, 0.15, 0.55, 0.85)))
    c.dots([(24, 30)], '#ffffff')
    for side in (-1, 1):
        px = 26 + side * 7
        paw = m_ellipse(px, 32, 3.2, 3)
        c.part(sphere(paw, px - 0.5, 31.5, 3.2, 3, FUR[2:], bands=(0.0, 0.4, 0.8)))
        for k in range(3):
            c.dots([(px - 1 + k - (1 if side < 0 else 0) + side, 35)], PINK[3])
    # 后脚
    for side in (-1, 1):
        fx = 26 + side * 12
        foot = m_ellipse(fx, 40, 5, 2.6)
        c.part(sphere(foot, fx, 39.5, 5, 2.6, FUR[1:5], bands=(0.0, 0.4, 0.8)))
        c.dots([(fx - 3 + k * 2, 42) for k in range(4)], PINK[3])
    # 耳朵
    for side in (-1, 1):
        ex = 26 + side * 10
        ear = m_ellipse(ex, 7, 5.2, 5.6)
        c.part(sphere(ear, ex - 0.5, 6.5, 5.2, 5.6, FUR[1:], bands=(-0.1, 0.35, 0.7, 0.9)))
        inner = m_ellipse(ex + side * 0.3, 7.5, 3, 3.6)
        c.part(sphere(inner, ex, 7, 3, 3.6, PINK, bands=(-0.1, 0.35, 0.75)), sep=None)
    # 头
    head = m_ellipse(26, 14, 11, 8.5)
    c.part(sphere(head, 25, 13, 11, 8.5, FUR, bands=(-0.3, 0.05, 0.4, 0.7, 0.9)))
    snout = m_ellipse(26, 19, 6.5, 4.2)
    c.part(sphere(snout, 25.5, 18, 6.5, 4.2, FUR[2:], bands=(0.0, 0.4, 0.8)))
    c.part(sphere(m_ellipse(26, 21, 2.2, 1.6), 25.5, 20.5, 2.2, 1.6, PINK[1:], bands=(0.0, 0.6)), sep=LINE)
    # 门牙
    c.part(flat({(25, 23), (26, 23), (25, 24), (26, 24), (25, 25), (26, 25)}, '#f2ead6'))
    c.dots([(26, 24), (26, 25)], '#bcae94')
    c.dots([(25, 23), (26, 23), (25, 24), (26, 24), (25, 25), (26, 25)][:1], '#ffffff')
    # 胡须
    for side in (-1, 1):
        for k, dy in enumerate((-1, 1)):
            c.dots([(26 + side * (5 + j), 20 + dy + (j // 3) * dy) for j in range(1, 7)], FUR[5] if k == 0 else FUR[4])
    # 眼睛（凶，内角压低）
    for side in (-1, 1):
        ex = 26 + side * 5
        c.part(flat(m_ellipse(ex, 13, 2.6, 2), '#1a1420'))
        c.dots([(ex - 1, 13), (ex, 13)] if side < 0 else [(ex, 13), (ex + 1, 13)], EYE)
        c.dots([(ex - 1, 14), (ex, 14)] if side < 0 else [(ex, 14), (ex + 1, 14)], EYE2)
        c.dots([(ex + side * -2, 11), (ex + side * -1, 11), (ex, 10), (ex + side, 10)], FUR[0])
    # 王冠：一圈弯钉 + 中间一颗红宝石
    crown = m_rect(19, 4, 15, 3) | {(19, 3), (19, 2), (22, 3), (22, 2), (22, 1), (26, 3), (26, 2), (26, 1), (26, 0), (30, 3), (30, 2), (30, 1), (33, 3), (33, 2)}
    c.part(bevel(crown, GOLD[4], GOLD[3], GOLD[1]))
    c.dots([(26, 5)], '#e04a3c')
    c.dots([(22, 5), (30, 5)], '#62d6d2')
    c.dots([(19, 2), (26, 0), (33, 2)], GOLD[4])
    return finish(c.pix, shadow=True, center=(26, 27))


# ====================================================================== 渣甲巨像（第 2 章第二位）
def slag_golem():
    c = Canvas()
    RK = ROCK
    SL = ['#16121c', '#26202c', '#3a3040', '#524452', '#6e5c66']   # 冷掉的熔渣
    # 腿
    for lx in (16, 34):
        leg = m_rrect(lx - 5, 40, 11, 10, 2)
        c.part(bevel(leg, RK[3], RK[2], RK[1], deep=RK[1]))
        c.dots([(lx - 3, 44), (lx - 2, 45), (lx + 2, 43)], LAVA[3])
        c.part(bevel(m_rrect(lx - 6, 48, 13, 4, 1), SL[3], SL[2], SL[1]))
    # 身后的岩背脊
    for (sx, sy, h) in ((14, 9, 7), (20, 5, 9), (27, 3, 11), (34, 5, 9), (40, 9, 7)):
        spike = m_poly([(sx - 3, sy + h), (sx, sy), (sx + 3, sy + h)])
        c.part(bevel(spike, SL[4], SL[3], SL[1]))
        c.dots([(sx, sy + 2), (sx, sy + 3)], LAVA[3])
    # 躯干
    torso = m_poly([(9, 14), (45, 14), (42, 42), (12, 42)])
    tc = sphere_idx(torso, 25, 24, 22, 20, bands=(-0.1, 0.3, 0.7))
    c.part({p: [RK[1], RK[2], RK[3], RK[4], RK[5]][min(i, 4)] for p, i in tc.items()})
    # 熔岩裂缝
    cracks = [[(13, 18), (15, 21), (14, 24), (17, 28)], [(40, 17), (38, 21), (40, 25), (37, 30)],
              [(16, 36), (19, 34), (22, 38)], [(33, 37), (36, 34), (39, 38)], [(25, 15), (24, 18)]]
    for line in cracks:
        for (a, b) in zip(line, line[1:]):
            n = max(abs(b[0] - a[0]), abs(b[1] - a[1]))
            for k in range(n + 1):
                x = round(a[0] + (b[0] - a[0]) * k / n)
                y = round(a[1] + (b[1] - a[1]) * k / n)
                c.dots([(x, y)], LAVA[4])
                c.dots([(x + 1, y)], LAVA[2])
    # 胸口炉心
    ring = m_ellipse(27, 26, 7.5, 7)
    c.part(bevel(ring, SL[4], SL[3], SL[1]))
    core = m_ellipse(27, 26, 5.5, 5)
    c.part(sphere(core, 26, 25, 5.5, 5, [LAVA[2], LAVA[3], LAVA[4], LAVA[5]], bands=(-0.3, 0.3, 0.75), rim=False), sep=None)
    c.dots([(25, 24)], '#ffffff')
    # 头（缩在两肩之间）
    head = m_rrect(20, 6, 14, 11, 3)
    c.part(bevel(head, RK[4], RK[3], RK[1], deep=RK[2]))
    c.part(flat(m_rect(22, 10, 10, 3), '#1a1420'))
    c.dots([(23, 11), (24, 11), (29, 11), (30, 11)], EYE)
    c.dots([(23, 12), (24, 12), (29, 12), (30, 12)], EYE2)
    c.dots([(22, 9), (23, 9), (24, 10), (30, 10), (31, 9), (32, 9)], RK[1])
    c.dots([(26, 14), (27, 14), (28, 14), (26, 15), (28, 15)], LAVA[3])
    # 肩上的大石块
    for side in (-1, 1):
        sx = 27 + side * 18
        sh = m_ellipse(sx, 16, 9, 7.5)
        c.part(sphere(sh, sx - 1, 15, 9, 7.5, [SL[1], SL[2], SL[3], SL[4], RK[5]], bands=(-0.2, 0.2, 0.6, 0.88)))
        c.dots([(sx - 3, 18), (sx - 2, 19), (sx + 2, 15), (sx + 3, 16)], LAVA[3])
        c.dots([(sx - 4, 12), (sx - 3, 12)], RK[5])
    # 拳头（垂在两边）
    for side in (-1, 1):
        ax = 27 + side * 21
        arm = m_rrect(ax - 4, 20, 8, 14, 2)
        c.part(bevel(arm, RK[3], RK[2], RK[1]))
        fist = m_ellipse(ax, 38, 7.5, 6.5)
        c.part(sphere(fist, ax - 1, 37, 7.5, 6.5, [RK[1], RK[2], RK[3], RK[4], RK[5]], bands=(-0.2, 0.2, 0.6, 0.88)))
        for k in range(3):
            c.dots([(ax - 4 + k * 3, 35), (ax - 4 + k * 3, 36)], LAVA[4])
        c.dots([(ax - 4 + k * 3, 34) for k in range(3)], LAVA[5])
    # 熔渣滴
    for (dx, n) in ((20, 3), (31, 2), (36, 4)):
        c.dots([(dx, 42 + i) for i in range(n)], LAVA[4])
        c.dots([(dx, 42)], LAVA[5])
    return finish(c.pix, shadow=True, center=(27, 27))


# ====================================================================== 鸣雷古钟（第 3 章第二位）
BRONZE = ['#2a1a10', '#4e3218', '#7a5222', '#a8782e', '#d4a648', '#f6dc8a']


def storm_bell():
    c = Canvas()
    V = R['volt']
    # 断掉的吊链
    for (x, y) in ((22, 0), (22, 3), (30, 1), (30, 4)):
        link = m_rrect(x, y, 3, 4, 1)
        c.part(bevel(link, IRON[4], IRON[3], IRON[1]))
        c.dots([(x + 1, y + 1), (x + 1, y + 2)], '#1a1420')
    # 横梁
    c.part(bevel(m_rrect(14, 7, 24, 4, 1), IRON[4], IRON[3], IRON[1], hl=IRON[5]))
    c.dots([(16, 8), (36, 8)], IRON[5])
    # 钟冠
    crown = m_rrect(20, 10, 12, 5, 2)
    c.part(bevel(crown, BRONZE[4], BRONZE[3], BRONZE[1]))
    # 钟身：上窄下宽
    pts = []
    for i in range(0, 41):
        t = i / 40
        y = 14 + t * 30
        half = 9 + 4 * t + 9 * t ** 3
        pts.append((26 - half, y))
    pts += [(52 - x, y) for (x, y) in reversed(pts)]
    bell = m_poly(pts)
    bc = sphere_idx(bell, 22, 26, 20, 24, bands=(-0.15, 0.2, 0.55, 0.85))
    c.part({p: BRONZE[min(i, 5)] for p, i in bc.items()})
    # 钟口（深色）+ 口沿
    mouth = m_ellipse(26, 44, 21, 3.4)
    c.part(flat(mouth, '#120c14'))
    lip = {p for p in bell if 40 <= p[1] <= 42}
    c.part(bevel(lip, BRONZE[5], BRONZE[4], BRONZE[1]))
    # 两道刻纹，嵌着电符
    for by in (19, 34):
        band = {p for p in bell if by <= p[1] <= by + 1}
        c.part(bevel(band, BRONZE[2], BRONZE[1], BRONZE[0]), sep=None)
    for k, rx in enumerate(range(13, 40, 6)):
        c.dots([(rx, 35), (rx + 1, 34) if k % 2 else (rx + 1, 35)], V[1])
    c.dots([(18, 20), (22, 19), (30, 19), (34, 20)], V[2])
    # 脸：一对怒眼 + 一道裂缝
    for side in (-1, 1):
        ex = 26 + side * 6
        hi, lo = (23, 25) if side < 0 else (25, 23)
        brow = m_poly([(ex - 4.5, hi), (ex + 4.5, lo), (ex + 4.5, lo + 1.6), (ex - 4.5, hi + 1.6)])
        c.part(flat(m_ellipse(ex, 27.5, 3.6, 2.2), '#1a1420'))
        c.dots([(ex - 2, 27), (ex - 1, 27), (ex, 27), (ex + 1, 27)], EYE)
        c.dots([(ex - 1, 28), (ex, 28)], EYE2)
        c.part(bevel(brow, BRONZE[2], BRONZE[1], BRONZE[0]))
    crack = [(31, 14), (30, 16), (32, 18), (31, 21), (33, 24)]
    for (a, b) in zip(crack, crack[1:]):
        n = max(abs(b[0] - a[0]), abs(b[1] - a[1]))
        for k in range(n + 1):
            x = round(a[0] + (b[0] - a[0]) * k / n)
            y = round(a[1] + (b[1] - a[1]) * k / n)
            c.dots([(x, y)], '#120c14')
            c.dots([(x + 1, y)], V[1])
    # 钟舌（发光的电球）
    c.dots([(26, y) for y in range(42, 47)], IRON[2])
    tongue = m_ellipse(26, 48.5, 4, 3.6)
    c.part(sphere(tongue, 25, 47.5, 4, 3.6, [V[0], V[1], V[2], V[3]], bands=(-0.2, 0.35, 0.75), rim=False))
    c.dots([(25, 47)], '#ffffff')
    # 身边的电弧
    ZAG = [(0, 0), (1, 1), (2, 2), (1, 3), (2, 4), (3, 5), (2, 6)]
    for (x0, y0, dirx) in ((6, 21, -1), (46, 27, 1), (9, 35, -1), (43, 13, 1)):
        pts = [(x0 + dirx * dx, y0 + dy) for dx, dy in ZAG]
        c.part(flat(set(pts), V[2]), sep=None)
        c.dots(pts[::3], V[3])
    # 高光
    c.dots([(15, 22), (14, 26), (14, 30), (21, 12)], BRONZE[5])
    return finish(c.pix, shadow=False, center=(26, 28))


# ---------------------------------------------------------------- Boss 战的小机关（和 world_art 的 DEVICES 一起打包）
def nest_device():
    c = Canvas()
    mound = m_ellipse(11, 10, 10.5, 6)
    c.part(sphere(mound, 9, 8, 10.5, 7, DIRT, bands=(-0.3, 0.05, 0.4, 0.75)))
    # 稻草 / 碎骨
    c.dots([(3, 7), (4, 6), (5, 6), (16, 6), (17, 5), (18, 6), (7, 4), (14, 4)], '#c9a85c')
    c.dots([(4, 7), (17, 6), (8, 4)], '#8a6a34')
    c.dots([(2, 11), (3, 11), (19, 12), (20, 11)], '#efe7d0')
    hole = m_ellipse(11, 10, 4.6, 3)
    c.part(flat(hole, '#120c10'))
    c.dots([(9, 10), (13, 10)], EYE)
    c.dots([(9, 11), (13, 11)], EYE2)
    return c.pix.outline(OUTLINE)


def armor_device():
    c = Canvas()
    SL = ['#16121c', '#26202c', '#3a3040', '#524452', '#6e5c66', '#8a7884']
    slab = m_poly([(2, 3), (8, 0), (15, 2), (17, 9), (12, 14), (4, 13), (0, 8)])
    sc = sphere_idx(slab, 7, 5, 9, 8, bands=(-0.1, 0.3, 0.7))
    c.part({p: SL[min(i + 1, 5)] for p, i in sc.items()})
    for (x, y) in ((5, 4), (6, 5), (7, 6), (7, 7), (8, 8), (11, 5), (12, 6), (10, 10), (11, 11)):
        c.dots([(x, y)], LAVA[4])
    c.dots([(7, 6), (11, 5)], LAVA[5])
    c.dots([(3, 4), (8, 1)], SL[5])
    return c.pix.outline(OUTLINE)


BOSS_DEVICES = {
    'nest': {'idle': nest_device},
    'armor': {'idle': armor_device},
}


BOSSES = {'iron_wreck': iron_wreck, 'furnace': furnace, 'empty_lamp': empty_lamp,
          'rat_queen': rat_queen, 'slag_golem': slag_golem, 'storm_bell': storm_bell}
