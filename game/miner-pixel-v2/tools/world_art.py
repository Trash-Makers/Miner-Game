"""矿场里的机关、出怪口、小动物/杂物、弹道的像素图。原生尺寸约等于半径，游戏里按 2 倍画。"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Board, RAMPS, OUTLINE, Pix

S = RAMPS
EYE = '#fff0a8'


# ---------------------------------------------------------------- 机关
def lever(on=False):
    # 19×19 美术像素（矿场里 38 像素见方），跟钩子能钩中的范围差不多大，手机上也认得出。
    b = Board(19, 19)
    base = b.region('iron', 2)
    b.poly([(2, 13), (17, 13), (18, 18), (1, 18)], base)
    plate = b.region('iron', 3, soft=True, flat=True)
    b.rect(3, 14, 13, 1, plate)
    stick = b.region('wood', 3, soft=True)
    kx = 15 if on else 4
    px0 = 10 if on else 9
    dx, dy = kx - px0, 4 - 14
    n = math.hypot(dx, dy)
    ox, oy = -dy / n * 2.3, dx / n * 2.3
    b.poly([(px0 + ox, 14 + oy), (kx + ox, 4 + oy), (kx - ox, 4 - oy), (px0 - ox, 14 - oy)], stick)
    knob = b.region('moss' if on else 'crimson', 3, soft=True)
    b.ellipse(kx, 3.5, 3.4, 3.4, knob)
    b.px([(kx - 1, 2)], S['moss' if on else 'crimson'][4])
    pivot = b.region('iron', 4, soft=True)
    b.ellipse(9.5, 14, 3, 2.4, pivot)
    b.px([(9, 13)], S['iron'][5])
    b.px([(4, 16), (15, 16)], S['iron'][5])
    return b.render()


def chain():
    # 13×23：顶上的铁钩、五节链环、底下的锈铁闸扣。
    b = Board(13, 23)
    hook = b.region('iron', 2)
    b.rect(2, 0, 9, 3, hook)
    for i in range(5):
        y = 3 + i * 3.4
        link = b.region('iron', 4 if i % 2 == 0 else 3, soft=True)
        if i % 2 == 0:
            b.ellipse(6.5, y + 1.8, 3.6, 2.4, link)
        else:
            b.rect(4, int(y), 5, 4, link)
    shackle = b.region('rust', 3, soft=True)
    b.poly([(1, 19), (12, 19), (10, 23), (3, 23)], shackle)
    b.px([(6, 4), (6, 11), (6, 18)], S['iron'][1])
    b.px([(8, 8), (7, 15)], S['amber'][3])
    b.px([(4, 20), (9, 20)], S['rust'][4])
    return b.render()


def bumper(lit=False):
    b = Board(19, 19)
    stem = b.region('iron', 2)
    b.rect(6, 11, 7, 7, stem)
    coil = b.region('iron', 4, soft=True, flat=True)
    for y in (12, 14, 16):
        b.rect(5, y, 9, 1, coil)
    cap = b.region('teal', 4 if lit else 3)
    b.ellipse(9.5, 7, 8.5, 6, cap)
    b.erase(rect=(0, 11, 19, 1))
    b.ellipse(9.5, 7, 8.5, 6, cap)
    rim = b.region('teal', 1, soft=True)
    b.rect(2, 10, 15, 2, rim)
    b.px([(6, 4), (7, 3), (12, 5), (5, 7)], S['teal'][4] if not lit else '#ffffff')
    return b.render()


def barrel(primed=False):
    b = Board(17, 20)
    body = b.region('crimson', 3)
    b.poly([(3, 3), (13, 3), (15, 8), (15, 14), (13, 19), (3, 19), (1, 14), (1, 8)], body)
    for y in (6, 15):
        hoop = b.region('iron', 3, soft=True, flat=True)
        b.rect(1, y, 15, 2, hoop)
    lid = b.region('wood', 3, soft=True)
    b.ellipse(8, 3, 5, 1.8, lid)
    sign = b.region('bone', 3, soft=True, flat=True)
    b.rect(5, 9, 7, 5, sign)
    b.px([(7, 10), (9, 10), (8, 11), (7, 12), (9, 12)], S['crimson'][1])
    b.px([(9, 1), (10, 0)], S['bone'][2])
    if primed:
        b.px([(11, 0), (10, 1)], S['lava'][5])
        b.px([(12, 0), (11, 1), (10, 0)], S['lava'][4])
    return b.render()


def boulder():
    b = Board(23, 21)
    rock = b.region('rock', 3, light=2)
    b.poly([(4, 3), (12, 0), (19, 3), (22, 10), (20, 18), (12, 21), (4, 19), (0, 11)], rock)
    rope = b.region('tan', 3, soft=True, flat=True)
    b.rect(0, 9, 23, 2, rope)
    knot = b.region('tan', 2, soft=True)
    b.ellipse(11, 2, 2, 2, knot)
    b.px([(7, 6), (8, 5), (15, 14), (16, 15), (6, 15)], S['rock'][1])
    b.px([(14, 5), (5, 13)], S['rock'][5])
    return b.render()


def cart():
    b = Board(23, 17)
    body = b.region('rust', 2)
    b.poly([(1, 4), (22, 4), (20, 13), (3, 13)], body)
    rim = b.region('iron', 3, soft=True, flat=True)
    b.rect(0, 3, 23, 2, rim)
    load = b.region('gold', 3, soft=True)
    b.poly([(3, 3), (7, 0), (11, 2), (15, 0), (20, 3)], load)
    for x in (6, 17):
        wheel = b.region('iron', 2)
        b.ellipse(x, 14, 3, 3, wheel)
        b.px([(x, 14)], S['iron'][5])
    b.px([(5, 7), (11, 7), (17, 7)], S['iron'][4])
    b.px([(8, 1), (14, 1)], S['gold'][4])
    return b.render()


def bell(ring=False):
    b = Board(19, 19)
    frame = b.region('wood', 2)
    b.rect(1, 0, 17, 3, frame)
    hang = b.region('wood', 2, soft=True)
    b.rect(8, 2, 3, 3, hang)
    dx = 1 if ring else 0
    body = b.region('gold', 2)
    b.poly([(6 + dx, 4), (12 + dx, 4), (14 + dx, 10), (17 + dx, 15), (1 + dx, 15), (4 + dx, 10)], body)
    lip = b.region('gold', 1, soft=True, flat=True)
    b.rect(1 + dx, 14, 17, 2, lip)
    clap = b.region('iron', 2, soft=True)
    b.ellipse(9.5 + dx * 2, 17, 1.8, 1.8, clap)
    b.px([(6 + dx, 7), (6 + dx, 8), (5 + dx, 11)], S['gold'][4])
    if ring:
        b.px([(0, 6), (0, 9), (18, 5), (18, 9), (17, 7)], S['gold'][4])
    return b.render()


def chest():
    b = Board(21, 18)
    base = b.region('wood', 3)
    b.rect(1, 8, 19, 9, base)
    lid = b.region('wood', 3, light=2)
    b.poly([(1, 8), (2, 3), (5, 1), (16, 1), (19, 3), (20, 8)], lid)
    for x in (3, 16):
        strap = b.region('gold', 2, soft=True, flat=True)
        b.rect(x, 1, 2, 16, strap)
    seam = b.region('wood', 1, soft=True, flat=True)
    b.rect(1, 8, 19, 1, seam)
    lock = b.region('gold', 3, soft=True)
    b.rect(9, 7, 3, 4, lock)
    b.px([(10, 9)], OUTLINE)
    b.px([(7, 3), (8, 3), (12, 3)], S['wood'][4])
    return b.render()


def geyser(phase='idle'):
    h = 40 if phase == 'erupt' else 16
    b = Board(27, h)
    oy = h - 16
    if phase == 'erupt':
        jet = b.region('cyan', 3, soft=True, line='soft')
        b.poly([(9, oy + 6), (18, oy + 6), (21, 8), (24, 2), (3, 2), (6, 8)], jet)
        core = b.region('cyan', 4, soft=True, flat=True, line=False)
        b.poly([(12, oy + 6), (15, oy + 6), (16, 6), (11, 6)], core)
        steam = b.region('gray', 2, soft=True)
        for cx, cy, rx, ry in ((7, 6, 6, 3.5), (20, 6, 6, 3.5), (13.5, 4, 7, 3.6)):
            b.ellipse(cx, cy, rx, ry, steam)
    mound = b.region('rock', 3)
    b.poly([(0, oy + 15), (4, oy + 7), (9, oy + 4), (18, oy + 4), (23, oy + 7), (27, oy + 15)], mound)
    pool = b.region('lava' if False else 'cyan', 2 if phase == 'idle' else 3, soft=True)
    b.ellipse(13.5, oy + 6.5, 6, 2.5, pool)
    b.px([(5, oy + 11), (21, oy + 12), (12, oy + 13)], S['amber'][2])
    if phase == 'bubble':
        b.px([(11, oy + 4), (15, oy + 3), (13, oy + 1), (17, oy + 5)], S['cyan'][4])
        b.px([(9, oy + 2), (18, oy + 1)], S['cream'][3])
    return b.render()


def portal(frame=0):
    b = Board(23, 23)
    ring = b.region('violet', 3)
    b.ellipse(11.5, 11.5, 11, 11, ring)
    inner = b.region('violet', 1, soft=True)
    b.ellipse(11.5, 11.5, 8, 8, inner)
    core = b.region('ink', 0, flat=True, line=False)
    b.ellipse(11.5, 11.5, 4.5, 4.5, core)
    pts = []
    for i in range(14):
        a = i / 14 * math.tau + frame * 0.45
        rr = 5.5 + (i % 3) * 0.8
        pts.append((int(round(11.5 + math.cos(a) * rr)), int(round(11.5 + math.sin(a) * rr))))
    b.px(pts[::2], S['violet'][4])
    b.px(pts[1::2], S['soul'][3])
    rim = [(int(round(11.5 + math.cos(a) * 9.5)), int(round(11.5 + math.sin(a) * 9.5)))
           for a in (frame * 0.3 + k * math.tau / 5 for k in range(5))]
    b.px(rim, '#e6d8ff')
    return b.render()


def valve(hot=False):
    b = Board(19, 19)
    pipe = b.region('iron', 2)
    b.rect(7, 10, 5, 9, pipe)
    wheel = b.region('crimson', 3 if not hot else 4)
    b.ellipse(9.5, 8.5, 8.5, 8.5, wheel)
    hole = b.region('crimson', 0, flat=True, line=False)
    b.ellipse(9.5, 8.5, 5.5, 5.5, hole)
    for (x0, y0, x1, y1) in ((9, 3, 9, 14), (4, 8, 15, 8)):
        spoke = b.region('crimson', 3, soft=True)
        b.line(x0, y0, x1, y1, spoke, 2)
    hub = b.region('iron', 4, soft=True)
    b.ellipse(9.5, 8.5, 2.2, 2.2, hub)
    b.px([(4, 3), (3, 5)], S['crimson'][4])
    if hot:
        b.px([(15, 1), (16, 0), (17, 2), (2, 1)], S['bone'][3])
    return b.render()


def lamp(lit=False):
    b = Board(15, 19)
    chainp = b.region('iron', 3, soft=True, flat=True)
    b.rect(7, 0, 1, 4, chainp)
    top = b.region('iron', 3)
    b.poly([(3, 4), (12, 4), (13, 7), (2, 7)], top)
    cage = b.region('iron', 2)
    b.rect(3, 7, 9, 9, cage)
    glass = b.region('amber' if lit else 'ink', 3 if lit else 2, soft=True, flat=not lit)
    b.rect(5, 8, 5, 7, glass)
    bottom = b.region('iron', 3)
    b.rect(2, 16, 11, 2, bottom)
    if lit:
        b.px([(7, 10), (7, 11), (7, 12), (6, 12), (8, 12)], S['amber'][4])
    else:
        b.px([(7, 12)], S['ink'][2])
    return b.render()


# ---------------------------------------------------------------- 出怪口
def mouth(kind='hole', state='idle'):
    if kind == 'crack':
        b = Board(31, 15)
        rim = b.region('rock', 2)
        b.poly([(0, 8), (5, 3), (12, 4), (17, 1), (24, 3), (31, 7), (26, 12), (18, 14), (10, 12), (3, 12)], rim)
        pit = b.region('ink', 0, flat=True, line=False)
        b.poly([(3, 8), (8, 5), (13, 6), (17, 3), (23, 5), (28, 7), (24, 10), (17, 11), (10, 10), (5, 10)], pit)
        cx, cy = 15, 7
    else:
        b = Board(25, 23)
        rim = b.region('rock', 3, light=2)
        b.ellipse(12.5, 11.5, 12, 11, rim)
        lip = b.region('rock', 1, soft=True)
        b.ellipse(12.5, 12, 9, 8, lip)
        pit = b.region('ink', 0, flat=True, line=False)
        b.ellipse(12.5, 12.5, 7, 6.5, pit)
        cx, cy = 12, 12
        b.px([(3, 6), (20, 5), (21, 17), (4, 17)], S['rock'][5])
    if state == 'warn':
        b.px([(cx - 3, cy), (cx + 2, cy)], '#ff4a2e')
        b.px([(cx - 3, cy - 1), (cx + 2, cy - 1)], '#ffb0a0')
    elif state in ('plugged', 'sealed'):
        if state == 'plugged':
            for (x, y, r) in ((cx - 4, cy, 3), (cx + 1, cy - 1, 3.5), (cx + 4, cy + 1, 2.5), (cx - 1, cy + 2, 2.5)):
                st = b.region('rock', 4, soft=True)
                b.ellipse(x, y, r, r * 0.8, st)
        else:
            for dy in (-3, 1):
                plank = b.region('wood', 3, soft=True)
                b.poly([(cx - 9, cy + dy), (cx + 9, cy + dy - 1), (cx + 9, cy + dy + 2), (cx - 9, cy + dy + 3)], plank)
            b.px([(cx - 7, cy - 2), (cx + 7, cy - 3), (cx - 7, cy + 2), (cx + 7, cy + 1)], S['iron'][5])
    return b.render()


# ---------------------------------------------------------------- 杂物 / 小动物（可钩）
def skull():
    b = Board(12, 12)
    s = b.region('bone', 3, light=2)
    b.ellipse(6, 5, 5.2, 4.8, s)
    jaw = b.region('bone', 2, soft=True)
    b.rect(3, 8, 6, 3, jaw)
    b.px([(3, 5), (4, 5), (3, 4), (8, 5), (7, 5), (8, 4)], OUTLINE)
    b.px([(6, 7)], OUTLINE)
    b.px([(4, 10), (6, 10)], S['bone'][0])
    return b.render()


def bones():
    b = Board(14, 12)
    for (x0, y0, x1, y1) in ((1, 10, 12, 2), (2, 2, 12, 10), (2, 7, 12, 7)):
        bone = b.region('bone', 3, soft=True)
        b.line(x0, y0, x1, y1, bone, 2)
        for (x, y) in ((x0, y0), (x1, y1)):
            knob = b.region('bone', 3, soft=True)
            b.ellipse(x + 0.5, y + 0.5, 1.6, 1.6, knob)
    return b.render()


def stone():
    b = Board(13, 10)
    r = b.region('rock', 3)
    b.poly([(1, 5), (4, 1), (9, 0), (12, 4), (11, 9), (2, 9)], r)
    b.px([(4, 3), (9, 2)], S['rock'][5])
    return b.render()


def pick():
    b = Board(13, 13)
    handle = b.region('wood', 3, soft=True)
    b.line(2, 11, 9, 3, handle, 2)
    head = b.region('iron', 4, soft=True)
    b.poly([(4, 2), (8, 0), (12, 1), (13, 4), (10, 2), (7, 3)], head)
    b.px([(11, 1)], S['iron'][5])
    return b.render()


def old_lantern():
    b = Board(11, 13)
    ring = b.region('iron', 3, soft=True)
    b.ellipse(5.5, 1.5, 2, 1.6, ring)
    b.erase(pts=[(5, 1)])
    top = b.region('iron', 3)
    b.poly([(2, 3), (9, 3), (10, 5), (1, 5)], top)
    cage = b.region('rust', 2)
    b.rect(2, 5, 7, 6, cage)
    glass = b.region('amber', 2, soft=True, flat=True)
    b.rect(4, 6, 3, 4, glass)
    bot = b.region('iron', 3)
    b.rect(1, 11, 9, 2, bot)
    b.px([(5, 7)], S['amber'][4])
    return b.render()


def mole_c(gem=False):
    b = Board(14, 11)
    body = b.region('leather', 3)
    b.ellipse(6, 6, 5.5, 4.2, body)
    snout = b.region('skin', 3, soft=True)
    b.ellipse(11.5, 6.5, 2, 1.6, snout)
    claw = b.region('skin', 3, soft=True)
    b.poly([(8, 8), (12, 8), (12, 10), (8, 10)], claw)
    b.px([(13, 6)], S['blood'][3])
    b.px([(9, 4)], EYE if not gem else EYE)
    b.px([(4, 3), (2, 6)], S['leather'][4])
    if gem:
        g = b.region('cyan', 4, soft=True)
        b.poly([(11, 9), (13, 8), (14, 10), (12, 11)], g)
    return b.render()


def crab():
    b = Board(15, 11)
    for (x0, y0, x1, y1) in ((4, 7, 1, 10), (6, 8, 4, 10), (10, 7, 13, 10), (8, 8, 10, 10)):
        leg = b.region('rust', 2, soft=True)
        b.line(x0, y0, x1, y1, leg)
    shell = b.region('rust', 3, light=2)
    b.ellipse(7.5, 6, 5, 3.5, shell)
    claw = b.region('rust', 4, soft=True)
    b.ellipse(1.8, 3, 1.8, 2, claw)
    claw2 = b.region('rust', 4, soft=True)
    b.ellipse(13.2, 3, 1.8, 2, claw2)
    b.px([(6, 3), (9, 3)], OUTLINE)
    b.px([(6, 2), (9, 2)], EYE)
    return b.render()


def glowbug():
    b = Board(11, 11)
    wing = b.region('cream', 3, soft=True, line='soft')
    b.ellipse(3, 3.5, 2.5, 2, wing)
    wing2 = b.region('cream', 3, soft=True, line='soft')
    b.ellipse(8, 3.5, 2.5, 2, wing2)
    body = b.region('leather', 2, soft=True)
    b.ellipse(5.5, 5, 1.8, 2.2, body)
    glow = b.region('moss', 4, soft=True)
    b.ellipse(5.5, 8, 2.2, 2.2, glow)
    b.px([(5, 8)], '#f4ffc8')
    return b.render()


def beetle():
    b = Board(13, 13)
    for (x0, y0, x1, y1) in ((3, 5, 0, 3), (3, 8, 0, 10), (9, 5, 12, 3), (9, 8, 12, 10)):
        leg = b.region('ink', 2, soft=True)
        b.line(x0, y0, x1, y1, leg)
    shell = b.region('teal', 2, light=2)
    b.ellipse(6, 7, 4, 4.5, shell)
    head = b.region('ink', 2, soft=True)
    b.ellipse(6, 2.5, 2, 1.6, head)
    b.px([(6, y) for y in range(4, 11)], S['teal'][0])
    b.px([(4, 5), (5, 4)], S['teal'][4])
    return b.render()


def soulify(fig):
    """魂仆配色：把一张图映射到紫色魂灵色阶。"""
    rp = S['soul']
    out = Pix()
    for k, c in fig.p.items():
        if c == OUTLINE:
            out.p[k] = '#20123a'
            continue
        r, g, bb = int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
        lum = (r * 0.3 + g * 0.59 + bb * 0.11) / 255
        out.p[k] = rp[min(len(rp) - 1, int(lum * len(rp) * 1.15))]
    return out


# ---------------------------------------------------------------- 弹道（朝右）
def glob():
    b = Board(9, 8)
    g = b.region('moss', 3, light=2)
    b.ellipse(5, 4, 3.6, 3.2, g)
    t = b.region('moss', 2, soft=True)
    b.ellipse(1.5, 4, 1.4, 1.2, t)
    b.px([(4, 2)], S['moss'][4])
    return b.render()


def fireline():
    b = Board(11, 8)
    outer = b.region('lava', 3, soft=True)
    b.poly([(0, 4), (5, 1), (9, 1), (11, 4), (9, 7), (5, 7)], outer)
    inner = b.region('lava', 5, flat=True, line=False)
    b.ellipse(7.5, 4, 2.5, 1.8, inner)
    return b.render()


def bolt():
    b = Board(12, 5)
    shaft = b.region('wood', 3, soft=True, flat=True)
    b.rect(1, 2, 8, 1, shaft)
    head = b.region('iron', 4, soft=True)
    b.poly([(8, 0), (12, 2.5), (8, 5)], head)
    fl = b.region('bone', 3, soft=True, flat=True)
    b.poly([(0, 0), (3, 2), (0, 5)], fl)
    return b.render()


DEVICES = {
    'lever': {'idle': lambda: lever(False), 'on': lambda: lever(True)},
    'chain': {'idle': chain},
    'bumper': {'idle': lambda: bumper(False), 'primed': lambda: bumper(True)},
    'barrel': {'idle': lambda: barrel(False), 'primed': lambda: barrel(True)},
    'boulder': {'idle': boulder},
    'cart': {'idle': cart},
    'bell': {'idle': lambda: bell(False), 'primed': lambda: bell(True)},
    'chest': {'idle': chest},
    'geyser': {'idle': lambda: geyser('idle'), 'primed': lambda: geyser('bubble'), 'erupt': lambda: geyser('erupt')},
    'portal': {'idle': lambda: portal(0), 'f1': lambda: portal(1), 'f2': lambda: portal(2)},
    'valve': {'idle': lambda: valve(False), 'primed': lambda: valve(True)},
    'lamp': {'idle': lambda: lamp(False), 'primed': lambda: lamp(True)},
}
MOUTHS = {f'{k}_{s}': (lambda k=k, s=s: mouth(k, s)) for k in ('hole', 'crack') for s in ('idle', 'warn', 'plugged', 'sealed')}
CRITTERS = {
    'skull': skull, 'bones': bones, 'rock': stone, 'pick': pick, 'lantern': old_lantern,
    'mole': lambda: mole_c(False), 'gemMole': lambda: mole_c(True), 'crab': crab, 'glowbug': glowbug, 'beetle': beetle,
}
PROJECTILES = {'glob': glob, 'fireline': fireline, 'bolt': bolt}
