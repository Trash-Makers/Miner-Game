"""20 种怪物 + 3 个首领的像素图。原生尺寸约等于碰撞半径（游戏里按 2 倍显示，正好盖住碰撞圈）。

每种怪三帧：idle（手画）、windup（眼睛/火光变红、身体压低 1 像素）、hit（整体泛白）。
"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Board, RAMPS, OUTLINE, Pix

S = RAMPS
EYE = '#fff0a8'      # 普通状态的眼睛/发光点，蓄力时统一变红
EYE2 = '#ffc556'
RED = '#ff4a2e'
RED2 = '#ffb0a0'


def rat():
    b = Board(15, 11)
    tail = b.region('skin', 2, soft=True)
    b.line(3, 7, 0, 4, tail)
    body = b.region('leather', 3, soft=True)
    b.ellipse(7, 7, 5, 3.5, body)
    head = b.region('leather', 3, soft=True)
    b.ellipse(11.5, 6, 2.8, 2.6, head)
    ear = b.region('skin', 2, soft=True)
    b.ellipse(10.5, 3, 1.6, 1.6, ear)
    b.px([(14, 6)], S['skin'][2])
    b.px([(12, 5)], EYE)
    b.px([(5, 10), (9, 10)], S['leather'][1])
    return b.render()


def digger():
    b = Board(19, 21)
    leg = b.region('leather', 1)
    b.rect(5, 15, 4, 5, leg)
    leg2 = b.region('leather', 1)
    b.rect(10, 15, 4, 5, leg2)
    body = b.region('rust', 2)
    b.poly([(3, 8), (15, 8), (15, 17), (3, 17)], body)
    belt = b.region('leather', 2, soft=True)
    b.rect(3, 14, 12, 2, belt)
    head = b.region('moss', 2, soft=True)
    b.ellipse(9, 7, 4.5, 3.8, head)
    helm = b.region('iron', 3, soft=True)
    b.poly([(3, 6), (15, 6), (14, 2), (11, 1), (7, 1), (4, 2)], helm)
    lamp = b.region('gray', 1, soft=True)
    b.rect(8, 2, 3, 2, lamp)
    pad = b.region('iron', 3, soft=True)
    b.ellipse(3.5, 10, 2.5, 2.5, pad)
    handle = b.region('wood', 3, soft=True)
    b.line(16, 19, 16, 5, handle)
    pick = b.region('iron', 4, soft=True)
    b.poly([(12, 4), (18, 2), (19, 4), (13, 6)], pick)
    arm = b.region('moss', 2, soft=True)
    b.poly([(13, 9), (16, 11), (16, 13), (13, 12)], arm)
    b.px([(7, 8), (11, 8)], EYE)
    b.px([(8, 10), (9, 10), (10, 10)], S['moss'][0])
    return b.render()


def crossbow():
    b = Board(19, 20)
    leg = b.region('bone', 2, soft=True)
    b.rect(5, 14, 2, 5, leg)
    leg2 = b.region('bone', 2, soft=True)
    b.rect(9, 14, 2, 5, leg2)
    pelvis = b.region('bone', 2, soft=True)
    b.rect(4, 13, 8, 2, pelvis)
    ribs = b.region('bone', 3, soft=True)
    b.poly([(3, 7), (13, 7), (12, 13), (4, 13)], ribs)
    cloak = b.region('navy', 1, soft=True)
    b.poly([(2, 6), (5, 6), (4, 16), (1, 15)], cloak)
    skull = b.region('bone', 3, soft=True)
    b.ellipse(8, 4, 4, 3.6, skull)
    jaw = b.region('bone', 2, soft=True)
    b.rect(6, 7, 5, 2, jaw)
    stock = b.region('wood', 3, soft=True)
    b.line(9, 10, 17, 10, stock)
    limb = b.region('iron', 4, soft=True)
    b.poly([(16, 5), (17, 5), (18, 10), (17, 15), (16, 15), (17, 10)], limb)
    b.px([(15, 6), (14, 8), (14, 12), (15, 14)], S['bone'][1])
    b.px([(18, 10)], S['cyan'][4])
    b.px([(7, 9), (9, 9)], OUTLINE)
    b.px([(6, 4), (10, 4)], OUTLINE)
    b.px([(6, 5), (10, 5)], EYE)
    for y in (9, 11):
        b.px([(x, y) for x in range(5, 11)], S['bone'][1])
    return b.render()


def spitter():
    b = Board(19, 15)
    for (x0, y0, x1, y1) in ((7, 7, 2, 3), (7, 8, 1, 9), (8, 9, 3, 14), (9, 9, 6, 14),
                             (12, 9, 13, 14), (12, 9, 17, 14), (12, 7, 17, 9), (12, 6, 16, 2)):
        leg = b.region('moss', 1, soft=True)
        b.line(x0, y0, x1, y1, leg)
    abd = b.region('moss', 3, soft=True)
    b.ellipse(7, 6, 5, 4.5, abd)
    mark = b.region('gold', 3, soft=True, flat=True)
    b.ellipse(6.5, 5, 1.5, 1.5, mark)
    head = b.region('moss', 2, soft=True)
    b.ellipse(13, 8, 3.2, 3, head)
    b.px([(13, 7), (15, 7), (14, 8)], EYE)
    b.px([(15, 10), (16, 11)], S['bone'][3])
    return b.render()


def charger():
    b = Board(21, 18)
    for x in (4, 8, 12):
        leg = b.region('rust', 1, soft=True)
        b.rect(x, 12, 3, 5, leg)
    body = b.region('rust', 3)
    b.ellipse(9, 9, 7.5, 5.5, body)
    shell = b.region('rust', 2, soft=True)
    b.poly([(2, 7), (8, 3), (13, 4), (11, 9), (3, 10)], shell)
    head = b.region('rust', 3, soft=True)
    b.ellipse(15.5, 10, 4, 3.6, head)
    horn = b.region('bone', 3, soft=True)
    b.poly([(16, 8), (19, 3), (20, 2), (20, 5), (18, 9)], horn)
    horn2 = b.region('bone', 2, soft=True)
    b.poly([(13, 7), (14, 4), (15, 4), (15, 8)], horn2)
    b.px([(16, 10)], EYE)
    b.px([(19, 12), (18, 13)], S['rust'][0])
    return b.render()


def armored():
    b = Board(21, 22)
    leg = b.region('iron', 1)
    b.rect(5, 16, 4, 5, leg)
    leg2 = b.region('iron', 1)
    b.rect(11, 16, 4, 5, leg2)
    body = b.region('iron', 3)
    b.poly([(3, 8), (17, 8), (16, 17), (4, 17)], body)
    plate = b.region('iron', 4, soft=True)
    b.poly([(6, 10), (14, 10), (13, 15), (7, 15)], plate)
    belt = b.region('rust', 2, soft=True)
    b.rect(4, 16, 12, 2, belt)
    pad = b.region('iron', 4)
    b.ellipse(3.5, 9.5, 3.5, 3.5, pad)
    pad2 = b.region('iron', 4)
    b.ellipse(16.5, 9.5, 3.5, 3.5, pad2)
    helm = b.region('iron', 3)
    b.poly([(5, 2), (8, 0), (12, 0), (15, 2), (15, 8), (5, 8)], helm)
    b.px([(x, 5) for x in range(6, 15)], OUTLINE)
    b.px([(8, 5), (12, 5)], EYE)
    b.px([(10, 1), (10, 2), (10, 3)], S['iron'][5])
    for x, y in ((2, 9), (17, 9), (7, 11), (13, 11)):
        b.px([(x, y)], S['iron'][5])
    return b.render()


def bomber():
    b = Board(16, 15)
    tail = b.region('skin', 2, soft=True)
    b.line(3, 11, 0, 9, tail)
    body = b.region('leather', 3, soft=True)
    b.ellipse(8, 11, 5, 3, body)
    head = b.region('leather', 3, soft=True)
    b.ellipse(12.5, 10, 2.6, 2.5, head)
    ear = b.region('skin', 2, soft=True)
    b.ellipse(11.5, 7.5, 1.4, 1.4, ear)
    keg = b.region('wood', 3)
    b.ellipse(6, 6.5, 4, 4.2, keg)
    band = b.region('iron', 3, soft=True, flat=True)
    b.rect(2, 5, 8, 1, band)
    band2 = b.region('iron', 3, soft=True, flat=True)
    b.rect(2, 8, 8, 1, band2)
    b.px([(7, 2), (8, 1)], S['bone'][2])
    b.px([(9, 0)], EYE2)
    b.px([(10, 0), (9, 1)], S['lava'][4])
    b.px([(13, 9)], EYE)
    b.px([(15, 10)], S['skin'][2])
    return b.render()


def thief():
    b = Board(15, 16)
    sack = b.region('bone', 2)
    b.ellipse(4, 8, 3.8, 4.2, sack)
    tie = b.region('leather', 1, soft=True, flat=True)
    b.rect(3, 4, 3, 1, tie)
    cloak = b.region('leather', 2)
    b.poly([(5, 5), (11, 5), (13, 14), (4, 14)], cloak)
    hood = b.region('leather', 3, soft=True)
    b.poly([(8, 0), (12, 3), (12, 8), (5, 8), (5, 3)], hood)
    face = b.region('moss', 1, flat=True, line=False)
    b.rect(7, 4, 5, 3, face)
    foot = b.region('moss', 2, soft=True)
    b.rect(5, 14, 3, 2, foot)
    foot2 = b.region('moss', 2, soft=True)
    b.rect(9, 14, 3, 2, foot2)
    hand = b.region('moss', 3, soft=True)
    b.ellipse(12.5, 10, 1.6, 1.6, hand)
    b.px([(8, 5), (11, 5)], EYE)
    b.px([(14, 9), (14, 10)], S['gold'][3])
    b.px([(13, 9)], S['gold'][2])
    return b.render()


def moth():
    b = Board(15, 12)
    wing = b.region('bone', 3, soft=True)
    b.poly([(7, 5), (1, 1), (0, 5), (2, 9), (6, 8)], wing)
    wing2 = b.region('bone', 3, soft=True)
    b.poly([(8, 5), (14, 1), (15, 5), (13, 9), (9, 8)], wing2)
    body = b.region('leather', 3, soft=True)
    b.ellipse(7.5, 6.5, 1.7, 4, body)
    b.px([(3, 4), (11, 4)], S['gold'][2])
    b.px([(2, 6), (12, 6)], S['amber'][1])
    b.px([(6, 1), (5, 0), (9, 1), (10, 0)], S['leather'][1])
    b.px([(7, 3), (8, 3)], EYE)
    return b.render()


def shaman():
    b = Board(18, 21)
    staff = b.region('wood', 3, soft=True)
    b.line(13, 2, 13, 20, staff)
    hook = b.region('iron', 3, soft=True)
    b.line(13, 2, 16, 3, hook)
    robe = b.region('violet', 2)
    b.poly([(4, 8), (10, 8), (13, 20), (1, 20)], robe)
    hem = b.region('violet', 1, soft=True)
    b.rect(1, 18, 12, 2, hem)
    hood = b.region('violet', 3, soft=True)
    b.poly([(7, 0), (11, 4), (11, 10), (3, 10), (3, 4)], hood)
    face = b.region('violet', 0, flat=True, line=False)
    b.ellipse(7, 7, 2.6, 2.4, face)
    hand = b.region('bone', 2, soft=True)
    b.ellipse(12, 12, 1.6, 1.6, hand)
    lamp = b.region('iron', 2, soft=True)
    b.rect(15, 4, 3, 5, lamp)
    glow = b.region('amber', 4, flat=True, line=False)
    b.rect(16, 5, 1, 3, glow)
    b.px([(6, 7), (8, 7)], EYE)
    b.px([(5, 12), (6, 14), (9, 13)], S['violet'][4])
    return b.render()


def nest():
    b = Board(23, 21)
    web = b.region('bone', 1, soft=True)
    b.poly([(1, 20), (5, 15), (17, 15), (22, 20)], web)
    sac = b.region('tan', 2)
    b.ellipse(11, 10, 8.5, 8.5, sac)
    for (cx, cy, r) in ((8, 8, 2.6), (14, 7, 2.2), (11, 13, 2.6), (15, 13, 1.8), (6, 13, 1.8)):
        egg = b.region('tan', 3, soft=True)
        b.ellipse(cx, cy, r, r, egg)
    vein = [(5, 6), (6, 5), (9, 4), (16, 10), (17, 11), (12, 16), (9, 17)]
    b.px(vein, S['blood'][2])
    b.px([(8, 7), (14, 6), (11, 12)], S['moss'][4])
    b.px([(8, 8), (11, 13)], EYE)
    return b.render()


def brute():
    b = Board(29, 29)
    leg = b.region('rock', 2)
    b.poly([(7, 20), (13, 20), (13, 28), (6, 28)], leg)
    leg2 = b.region('rock', 2)
    b.poly([(16, 20), (22, 20), (23, 28), (16, 28)], leg2)
    body = b.region('rock', 3, light=2)
    b.poly([(5, 7), (24, 7), (25, 16), (21, 22), (8, 22), (4, 16)], body)
    head = b.region('rock', 3)
    b.poly([(10, 1), (19, 1), (20, 8), (9, 8)], head)
    arm = b.region('rock', 3)
    b.ellipse(4, 15, 4, 6, arm)
    fist = b.region('rock', 4)
    b.ellipse(4, 21, 4.5, 4, fist)
    arm2 = b.region('rock', 3)
    b.ellipse(25, 15, 4, 6, arm2)
    fist2 = b.region('rock', 4)
    b.ellipse(25, 21, 4.5, 4, fist2)
    crys = b.region('cyan', 3, soft=True)
    b.poly([(21, 7), (23, 2), (24, 7)], crys)
    crys2 = b.region('cyan', 2, soft=True)
    b.poly([(6, 8), (6, 4), (8, 8)], crys2)
    b.px([(x, 4) for x in range(11, 19)], OUTLINE)
    b.px([(12, 4), (13, 4), (16, 4), (17, 4)], EYE)
    crack = [(13, 11), (14, 12), (14, 13), (15, 14), (15, 15), (16, 16)]
    b.px(crack, S['amber'][2])
    b.px([(14, 13)], EYE2)
    return b.render()


def bat():
    b = Board(19, 11)
    wing = b.region('plum', 2, soft=True)
    b.poly([(8, 4), (3, 1), (0, 3), (1, 7), (3, 6), (5, 8), (8, 7)], wing)
    wing2 = b.region('plum', 2, soft=True)
    b.poly([(11, 4), (16, 1), (19, 3), (18, 7), (16, 6), (14, 8), (11, 7)], wing2)
    body = b.region('plum', 3, soft=True)
    b.ellipse(9.5, 5.5, 2.8, 3.4, body)
    b.px([(8, 1), (11, 1)], S['plum'][3])
    b.px([(8, 4), (11, 4)], EYE)
    b.px([(9, 7), (10, 7)], S['bone'][3])
    return b.render()


def mole():
    b = Board(18, 15)
    dirt = b.region('wood', 1, soft=True)
    b.ellipse(9, 13, 8, 2.5, dirt)
    body = b.region('leather', 2)
    b.ellipse(8, 8, 6.5, 5, body)
    snout = b.region('skin', 3, soft=True)
    b.ellipse(14.5, 8, 2.5, 2, snout)
    claw = b.region('skin', 3, soft=True)
    b.poly([(11, 10), (16, 10), (17, 13), (12, 13)], claw)
    claw2 = b.region('skin', 2, soft=True)
    b.poly([(2, 11), (6, 11), (6, 14), (1, 14)], claw2)
    b.px([(16, 13), (14, 13)], S['bone'][3])
    b.px([(16, 7)], S['blood'][3])
    b.px([(12, 6)], EYE)
    b.px([(7, 9), (12, 3), (4, 6)], S['leather'][3])
    return b.render()


def slime(w=22, h=18):
    b = Board(w, h)
    sx, sy = w / 22, h / 18
    blob = b.region('lava', 3)
    b.poly([(x * sx, y * sy) for x, y in ((1, 17), (2, 10), (6, 4), (11, 2), (16, 4), (20, 10), (21, 17))], blob)
    crust = b.region('rock', 2, soft=True)
    b.poly([(5 * sx, 6 * sy), (10 * sx, 3 * sy), (14 * sx, 4 * sy), (12 * sx, 7 * sy), (7 * sx, 8 * sy)], crust)
    crust2 = b.region('rock', 2, soft=True)
    b.poly([(14 * sx, 11 * sy), (19 * sx, 10 * sy), (20 * sx, 15 * sy), (15 * sx, 15 * sy)], crust2)
    b.px([(int(3 * sx), int(13 * sy)), (int(10 * sx), int(15 * sy)), (int(17 * sx), int(8 * sy))], S['lava'][5])
    b.px([(int(8 * sx), int(10 * sy)), (int(13 * sx), int(10 * sy))], EYE)
    b.px([(int(8 * sx), int(11 * sy)), (int(13 * sx), int(11 * sy))], OUTLINE)
    return b.render()


def slime_small():
    return slime(13, 11)


def salamander():
    b = Board(21, 15)
    tail = b.region('amber', 2, soft=True)
    b.poly([(5, 9), (1, 6), (0, 3), (2, 6), (6, 8)], tail)
    for x in (5, 11):
        leg = b.region('amber', 1, soft=True)
        b.poly([(x, 10), (x + 2, 10), (x + 3, 14), (x - 1, 14)], leg)
    body = b.region('amber', 2)
    b.ellipse(9, 9, 6, 3.3, body)
    head = b.region('amber', 3, soft=True)
    b.ellipse(15.5, 8, 3.6, 2.6, head)
    b.px([(7, 7), (10, 7), (13, 6)], S['lava'][2])
    b.px([(16, 7)], EYE)
    b.px([(19, 9), (20, 8), (20, 10)], S['lava'][4])
    b.px([(20, 9)], S['lava'][5])
    return b.render()


def eel():
    import math
    b = Board(21, 15)
    for i in range(16):
        x = 2 + i
        y = 8 + math.sin(i / 2.5) * 2.5
        seg = b.region('cyan', 2 if i < 13 else 3, soft=True)
        b.ellipse(x, y, 1.8 + min(i, 12) / 12 * 1.2, 1.8 + min(i, 12) / 12 * 1.2, seg)
    fin = b.region('volt', 1, soft=True)
    b.poly([(6, 4), (9, 2), (11, 5)], fin)
    fin2 = b.region('volt', 1, soft=True)
    b.poly([(12, 6), (15, 3), (16, 7)], fin2)
    b.px([(18, 8)], EYE)
    b.px([(20, 9)], S['cyan'][0])
    b.px([(3, 2), (4, 3), (3, 4), (16, 12), (17, 13), (18, 12)], S['volt'][2])
    return b.render()


def wraith():
    b = Board(18, 21)
    body = b.region('soul', 2, soft=True)
    b.poly([(4, 4), (13, 4), (15, 12), (13, 17), (10, 15), (8, 20), (6, 15), (3, 16), (2, 10)], body)
    head = b.region('soul', 3, soft=True)
    b.ellipse(8.5, 5.5, 4.6, 4.6, head)
    hole = b.region('soul', 0, flat=True, line=False)
    b.ellipse(8.5, 6, 2.8, 2.2, hole)
    arm = b.region('soul', 3, soft=True)
    b.poly([(12, 8), (16, 10), (16, 12), (12, 11)], arm)
    lamp = b.region('iron', 2, soft=True)
    b.rect(14, 12, 4, 6, lamp)
    b.px([(15, 13), (16, 13), (15, 14), (16, 14), (15, 15), (16, 15)], S['ink'][1])
    b.px([(7, 6), (10, 6)], EYE)
    return b.render()


def mimic():
    b = Board(21, 19)
    base = b.region('wood', 2)
    b.rect(2, 9, 17, 9, base)
    lid = b.region('wood', 3)
    b.poly([(1, 7), (3, 1), (18, 1), (20, 7)], lid)
    mouth = b.region('blood', 0, flat=True, line=False)
    b.rect(3, 7, 15, 3, mouth)
    tongue = b.region('blood', 3, soft=True)
    b.poly([(8, 9), (13, 9), (14, 12), (11, 13), (9, 12)], tongue)
    band = b.region('gold', 2, soft=True)
    b.rect(2, 14, 17, 1, band)
    band2 = b.region('gold', 2, soft=True)
    b.rect(2, 3, 17, 1, band2)
    lock = b.region('gold', 3, soft=True)
    b.rect(9, 13, 3, 3, lock)
    b.px([(x, 7) for x in range(4, 18, 2)], S['bone'][3])
    b.px([(x, 9) for x in range(5, 18, 3)], S['bone'][2])
    b.px([(6, 5), (14, 5)], EYE)
    return b.render()


# ---------------------------------------------------------------- 首领
def iron_wreck():
    b = Board(52, 50)
    stack = b.region('iron', 2)
    b.rect(34, 2, 7, 12, stack)
    cap = b.region('iron', 3)
    b.rect(32, 1, 11, 3, cap)
    leg = b.region('iron', 1)
    b.poly([(10, 38), (20, 38), (21, 49), (8, 49)], leg)
    leg2 = b.region('iron', 1)
    b.poly([(31, 38), (41, 38), (43, 49), (30, 49)], leg2)
    body = b.region('rust', 2, light=2)
    b.poly([(8, 10), (44, 10), (47, 26), (43, 40), (9, 40), (5, 26)], body)
    plate = b.region('iron', 3)
    b.poly([(14, 14), (38, 14), (36, 34), (16, 34)], plate)
    grill = b.region('ink', 1, flat=True)
    b.rect(19, 20, 14, 10, grill)
    core = b.region('lava', 3, soft=True)
    b.ellipse(26, 25, 5, 4, core)
    arm = b.region('iron', 2)
    b.poly([(0, 18), (8, 16), (9, 30), (2, 32)], arm)
    fist = b.region('rust', 3)
    b.rect(0, 30, 10, 10, fist)
    arm2 = b.region('iron', 2)
    b.poly([(44, 16), (52, 18), (50, 32), (43, 30)], arm2)
    fist2 = b.region('rust', 3)
    b.rect(42, 30, 10, 10, fist2)
    eye = b.region('iron', 1)
    b.ellipse(26, 9, 6, 5, eye)
    b.px([(x, 22) for x in range(19, 33, 2)] + [(x, 27) for x in range(19, 33, 2)], S['iron'][1])
    b.px([(25, 9), (26, 9), (27, 9), (26, 8), (26, 10)], EYE)
    b.px([(26, 25), (25, 24)], S['lava'][5])
    for x, y in ((11, 13), (41, 13), (11, 37), (41, 37), (16, 16), (36, 16), (16, 32), (36, 32), (2, 33), (49, 33)):
        b.px([(x, y)], S['iron'][5])
    b.px([(9, 20), (10, 21), (42, 24), (43, 25), (30, 37)], S['rust'][4])
    return b.render()


def furnace():
    b = Board(54, 52)
    chim = b.region('rock', 2)
    b.rect(22, 0, 10, 10, chim)
    body = b.region('rust', 1, light=2)
    b.poly([(6, 12), (48, 12), (52, 30), (50, 51), (4, 51), (2, 30)], body)
    roof = b.region('rock', 3)
    b.poly([(4, 13), (10, 7), (44, 7), (50, 13)], roof)
    door = b.region('iron', 2)
    b.rect(5, 26, 9, 14, door)
    door2 = b.region('iron', 2)
    b.rect(40, 26, 9, 14, door2)
    mouth = b.region('rock', 1)
    b.ellipse(27, 32, 13, 12, mouth)
    heart = b.region('lava', 3, soft=True)
    b.ellipse(27, 32, 9, 9, heart)
    hot = b.region('lava', 5, flat=True, line=False)
    b.ellipse(26, 31, 4, 4, hot)
    bricks = []
    for y in range(16, 50, 4):
        off = 0 if (y // 4) % 2 else 3
        bricks += [(x, y) for x in range(4, 51)]
        bricks += [(x, yy) for x in range(4 + off, 51, 7) for yy in range(y + 1, y + 4)]
    keep = [(x, y) for (x, y) in bricks if b.reg[y][x] == body]
    b.px(keep, S['rust'][0])
    b.px([(22, 30), (25, 27), (29, 29)], S['lava'][5])
    b.px([(9, 31), (9, 34), (44, 31), (44, 34)], EYE)
    b.px([(24, 2), (26, 2), (28, 2), (30, 2)], S['rock'][4])
    return b.render()


def empty_lamp():
    b = Board(50, 50)
    tail = b.region('soul', 1, soft=True)
    b.poly([(14, 30), (36, 30), (34, 42), (29, 38), (25, 49), (21, 38), (16, 42)], tail)
    cloak = b.region('soul', 2)
    b.poly([(10, 14), (40, 14), (44, 30), (36, 36), (14, 36), (6, 30)], cloak)
    hood = b.region('soul', 3, light=2)
    b.poly([(25, 0), (36, 8), (38, 18), (12, 18), (14, 8)], hood)
    void = b.region('ink', 0, flat=True)
    b.ellipse(25, 13, 8, 6, void)
    arm = b.region('soul', 2)
    b.poly([(4, 16), (12, 18), (12, 26), (2, 28)], arm)
    arm2 = b.region('soul', 2)
    b.poly([(38, 18), (46, 16), (48, 28), (38, 26)], arm2)
    ring = b.region('iron', 3)
    b.ellipse(25, 27, 7, 7, ring)
    cage = b.region('ink', 1, flat=True)
    b.ellipse(25, 27, 5, 5, cage)
    for i, (cx, cy) in enumerate(((5, 33), (46, 33), (10, 44), (40, 44))):
        lamp = b.region('iron', 2, soft=True)
        b.rect(cx - 2, cy - 3, 5, 6, lamp)
        b.px([(cx, cy - 1), (cx, cy)], S['ink'][1])
    b.px([(21, 13), (22, 13), (28, 13), (29, 13)], EYE)
    b.px([(22, 14), (28, 14)], EYE2)
    b.px([(25, 27)], S['soul'][4])
    b.px([(25, 24), (25, 30), (22, 27), (28, 27)], S['iron'][1])
    return b.render()


MONSTERS = {
    'rat': rat, 'digger': digger, 'crossbow': crossbow, 'spitter': spitter, 'charger': charger,
    'armored': armored, 'bomber': bomber, 'thief': thief, 'moth': moth, 'shaman': shaman,
    'nest': nest, 'brute': brute, 'bat': bat, 'mole': mole, 'slime': slime,
    'salamander': salamander, 'eel': eel, 'wraith': wraith, 'slime_small': slime_small, 'mimic': mimic,
}
BOSSES = {'iron_wreck': iron_wreck, 'furnace': furnace, 'empty_lamp': empty_lamp}


def variants(fig):
    """idle / windup / hit。"""
    wind = Pix()
    for (x, y), c in fig.p.items():
        if c == EYE or c == EYE2:
            c = RED
        wind.p[(x, y + 1 if y > 2 else y)] = c
    # 蓄力：轮廓外再加一圈暗红
    wind = wind.outline('#6e1a13')
    hit = Pix()
    for k, c in fig.p.items():
        r, g, bb = int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
        hit.p[k] = '#%02x%02x%02x' % tuple(int(v + (255 - v) * 0.7) for v in (r, g, bb))
    return fig, wind, hit
