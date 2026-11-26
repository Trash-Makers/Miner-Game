"""四名矿工的完整立绘：112x128 原生像素，页面上按 2 倍显示成 224x256。

用 Board 按区域画形体（自动明暗 + 描线），脸、手、扣件这类细节用 ASCII 手点。
脚底中心在 (56, 122)，对应旧立绘的锚点 (112, 244)。
"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Board, RAMPS, OUTLINE, Pix

W, H = 112, 128
S = RAMPS
FACE = {
    'o': OUTLINE, 'e': '#1a1220', 'W': '#f6f1e6',
    'K': S['skin'][4], 'k': S['skin'][3], 'q': S['skin'][2], 'm': S['skin'][1], 'n': S['skin'][0],
    'b': S['beard'][0], 'B': S['beard'][1], 'h': S['beard'][2], 'H': S['beard'][3],
    'g': S['gray'][0], 'G': S['gray'][1], 'r': S['gray'][2], 'R': S['gray'][3],
    'y': S['gold'][1], 'Y': S['gold'][2], 'Z': S['gold'][3], 'z': S['gold'][4],
    'c': S['cyan'][2], 'C': S['cyan'][3], 'x': S['cyan'][4],
    'l': S['leather'][1], 'L': S['leather'][3],
    'a': S['amber'][2], 'A': S['amber'][3], 'u': S['amber'][4], 'U': S['amber'][1],
    'i': S['iron'][1], 'I': S['iron'][3], 'j': S['iron'][4], 'J': S['iron'][5],
    't': S['tan'][1], 'T': S['tan'][3],
    'p': S['plum'][1], 'P': S['plum'][3],
    'v': S['navy'][1], 'V': S['navy'][3],
    's': S['teal'][2], 'S': S['teal'][3],
    'w': S['wood'][2], 'X': S['crimson'][2],
}


def ledger():
    b = Board(W, H)
    # 后层：背包带在后背的部分、后腿
    sat_strap = b.region('leather', 2)
    b.line(46, 46, 70, 74, sat_strap, 3)
    leg = b.region('tan', 2)
    b.poly([(43, 78), (55, 78), (53, 112), (42, 112)], leg)
    leg2 = b.region('tan', 2)
    b.poly([(57, 78), (69, 78), (70, 112), (59, 112)], leg2)
    boot = b.region('leather', 2)
    b.poly([(40, 109), (54, 109), (55, 116), (55, 122), (36, 122), (37, 116)], boot)
    boot2 = b.region('leather', 2)
    b.poly([(58, 109), (71, 109), (72, 116), (76, 122), (57, 122), (57, 116)], boot2)
    cuff = b.region('leather', 3, soft=True)
    b.rect(40, 108, 15, 3, cuff)
    cuff2 = b.region('leather', 3, soft=True)
    b.rect(58, 108, 14, 3, cuff2)
    # 衬衫 + 马甲
    shirt = b.region('cream', 2)
    b.poly([(41, 44), (71, 44), (70, 80), (42, 80)], shirt)
    vest = b.region('olive', 2)
    b.poly([(40, 45), (53, 46), (51, 80), (42, 80)], vest)
    vest2 = b.region('olive', 2)
    b.poly([(59, 46), (72, 45), (70, 80), (61, 80)], vest2)
    pocket = b.region('olive', 1, soft=True)
    b.rect(44, 60, 6, 5, pocket)
    pocket2 = b.region('olive', 1, soft=True)
    b.rect(62, 60, 6, 5, pocket2)
    belt = b.region('leather', 2, soft=True)
    b.rect(42, 75, 29, 5, belt)
    strap = b.region('leather', 3, soft=True)
    b.line(44, 46, 69, 75, strap, 3)
    # 挎包（右胯，画面右侧）
    bag = b.region('leather', 3)
    b.poly([(66, 70), (81, 70), (82, 86), (65, 86)], bag)
    flap = b.region('leather', 2)
    b.poly([(65, 69), (82, 69), (81, 77), (66, 77)], flap)
    # 左臂（画面左）垂下夹着账本
    arm = b.region('cream', 2)
    b.poly([(34, 46), (43, 45), (42, 66), (37, 70), (31, 64)], arm)
    book = b.region('crimson', 2)
    b.poly([(27, 62), (38, 60), (40, 79), (29, 81)], book)
    pages = b.region('cream', 3, soft=True, flat=True)
    b.poly([(38, 61), (40, 61), (41, 78), (39, 79)], pages)
    hand = b.region('skin', 3)
    b.ellipse(36, 70, 4, 4, hand)
    # 右臂（画面右）举放大镜到胸前
    arm2 = b.region('cream', 2)
    b.poly([(70, 45), (77, 47), (82, 58), (76, 62), (71, 56)], arm2)
    fore = b.region('cream', 3)
    b.poly([(76, 56), (82, 57), (80, 42), (75, 42)], fore)
    cuff3 = b.region('cream', 1, soft=True)
    b.rect(75, 42, 6, 3, cuff3)
    hand2 = b.region('skin', 3)
    b.ellipse(78, 39, 4, 4, hand2)
    handle = b.region('wood', 3)
    b.line(80, 36, 84, 30, handle, 2)
    rim = b.region('gold', 2)
    b.ellipse(88, 24, 7, 7, rim)
    lens = b.region('cyan', 3, soft=True, line='soft')
    b.ellipse(88, 24, 5, 5, lens)
    # 头
    neck = b.region('skin', 2)
    b.rect(52, 38, 8, 7, neck)
    collar = b.region('cream', 3)
    b.poly([(49, 43), (56, 47), (63, 43), (64, 46), (56, 51), (48, 46)], collar)
    hair = b.region('tan', 1)
    b.ellipse(56, 27, 11, 11, hair)
    face = b.region('skin', 3)
    b.ellipse(56, 30, 9, 10, face)
    ear = b.region('skin', 2)
    b.ellipse(46, 30, 2, 3, ear)
    ear2 = b.region('skin', 2)
    b.ellipse(66, 30, 2, 3, ear2)
    # 帽子
    brim = b.region('tan', 3)
    b.ellipse(56, 20, 23, 5, brim)
    crown = b.region('tan', 3)
    b.poly([(44, 20), (68, 20), (66, 8), (60, 6), (52, 6), (46, 8)], crown)
    band = b.region('leather', 2, soft=True)
    b.rect(45, 15, 22, 4, band)
    # 脸
    b.ascii([
        '..qqqqqqqqqqqqq..',
        '.qkkkkkkkkkkkkkq.',
        '.kbbbkkkkkkbbbbk.',
        '.kkkkkkkkkkYYYkk.',
        '.kkWekkkkkYWeYkk.',
        '.kkkkkkqkkkYYYqk.',
        '.kkkkkkqkkkkkkkk.',
        '.qkkkkkqqkkkkkkq.',
        '.qkkkkkkkkkkkkkq.',
        '..qkkkmmmmkkkkq..',
        '..qqkkkkkkkkkqq..',
        '...qqqkkkkkqqq...',
    ], FACE, 48, 23)
    b.px([(54, 77), (55, 77), (56, 77), (54, 78), (56, 78)], S['gold'][3])
    b.px([(55, 78)], S['gold'][1])
    b.px([(71, 73), (72, 73), (71, 74), (72, 74)], S['gold'][3])
    b.px([(86, 21), (85, 22)], '#ffffff')
    for y in (52, 58, 64, 70):
        b.px([(56, y)], S['gold'][2])
    return b.render()


def hammer():
    b = Board(W, H)
    leg = b.region('iron', 1)
    b.poly([(39, 82), (55, 82), (54, 110), (37, 110)], leg)
    leg2 = b.region('iron', 1)
    b.poly([(58, 82), (74, 82), (77, 110), (60, 110)], leg2)
    knee = b.region('iron', 2)
    b.rect(39, 94, 14, 5, knee)
    knee2 = b.region('iron', 2)
    b.rect(61, 94, 14, 5, knee2)
    boot = b.region('leather', 1)
    b.poly([(34, 106), (55, 106), (56, 122), (31, 122)], boot)
    boot2 = b.region('leather', 1)
    b.poly([(59, 106), (79, 106), (83, 122), (59, 122)], boot2)
    sole = b.region('leather', 0, flat=True)
    b.rect(59, 120, 25, 2, sole)
    shirt = b.region('gray', 1)
    b.poly([(37, 44), (75, 44), (78, 84), (36, 84)], shirt)
    coat = b.region('crimson', 2)
    b.poly([(33, 46), (51, 48), (49, 88), (33, 88)], coat)
    coat2 = b.region('crimson', 2)
    b.poly([(61, 48), (79, 46), (80, 88), (63, 88)], coat2)
    belt = b.region('leather', 2, soft=True)
    b.rect(35, 79, 44, 6, belt)
    buckle = b.region('iron', 3, soft=True)
    b.rect(51, 78, 10, 8, buckle)
    handle = b.region('wood', 3)
    b.line(57, 64, 43, 104, handle, 4)
    head = b.region('iron', 3)
    b.poly([(23, 100), (56, 100), (57, 119), (22, 119)], head)
    band = b.region('iron', 2, soft=True)
    b.rect(37, 99, 8, 21, band)
    face_h = b.region('iron', 4, soft=True)
    b.rect(24, 101, 4, 17, face_h)
    pad = b.region('iron', 3)
    b.ellipse(34, 50, 10, 8, pad)
    pad2 = b.region('iron', 3)
    b.ellipse(78, 50, 10, 8, pad2)
    arm = b.region('crimson', 2)
    b.poly([(25, 53), (39, 52), (48, 64), (52, 70), (44, 77), (31, 66)], arm)
    arm2 = b.region('crimson', 2)
    b.poly([(73, 52), (87, 54), (82, 68), (66, 76), (60, 69), (72, 62)], arm2)
    brace = b.region('iron', 2)
    b.poly([(38, 62), (46, 62), (51, 70), (44, 76), (36, 68)], brace)
    brace2 = b.region('iron', 2)
    b.poly([(70, 62), (78, 64), (74, 72), (66, 76), (63, 70)], brace2)
    hand = b.region('skin', 2)
    b.ellipse(52, 71, 5, 5, hand)
    hand2 = b.region('skin', 2)
    b.ellipse(61, 68, 5, 5, hand2)
    face = b.region('skin', 3)
    b.ellipse(56, 31, 10, 9, face)
    ear = b.region('skin', 2)
    b.ellipse(45, 31, 2, 3, ear)
    ear2 = b.region('skin', 2)
    b.ellipse(67, 31, 2, 3, ear2)
    beard = b.region('beard', 2)
    b.poly([(44, 32), (68, 32), (70, 44), (65, 56), (56, 61), (47, 56), (42, 44)], beard)
    helm = b.region('iron', 3, light=2)
    b.ellipse(56, 22, 14, 11, helm)
    b.erase(rect=(40, 26, 33, 10))
    b.ellipse(56, 31, 10, 9, face)
    b.ellipse(45, 31, 2, 3, ear)
    b.ellipse(67, 31, 2, 3, ear2)
    b.poly([(44, 32), (68, 32), (70, 44), (65, 56), (56, 61), (47, 56), (42, 44)], beard)
    brim = b.region('iron', 2)
    b.rect(39, 23, 35, 4, brim)
    lamp = b.region('iron', 1)
    b.rect(51, 10, 11, 9, lamp)
    glass = b.region('amber', 3, glow=True)
    b.ellipse(56.5, 14.5, 3.5, 3.5, glass)
    b.ascii([
        '...qkkkkkkkkkkq...',
        '..qkbbbbkkbbbbkq..',
        '..kkkkkkkkkkkkkk..',
        '..kkWeekkkkWeekk..',
        '..qkkkkkqqkkkkkq..',
        '..qkkkkkqqqkkkkq..',
        '...BhhhhhqqhhhhB..',
        '..BhHHHHhhhhHHHhB.',
        '..BBhhhBBBBhhhhB..',
    ], FACE, 47, 27)
    b.px([(54, 15), (55, 14)], '#fff6d0')
    b.px([(55, 81), (56, 81), (57, 81), (55, 82), (57, 82)], S['iron'][5])
    for x, y in ((35, 49), (40, 48), (77, 48), (82, 50)):
        b.px([(x, y)], S['iron'][5])
    for y in (54, 62, 70):
        b.px([(48, y)], S['gold'][2])
        b.px([(64, y)], S['gold'][2])
    return b.render()


def scout():
    b = Board(W, H)
    rope = b.region('tan', 3, soft=True)
    b.line(80, 20, 92, 44, rope, 2)
    b.line(92, 44, 86, 70, rope, 2)
    b.line(86, 70, 74, 76, rope, 2)
    cape = b.region('navy', 1)
    b.poly([(38, 40), (74, 40), (82, 86), (70, 92), (42, 92), (30, 86)], cape)
    leg = b.region('navy', 2)
    b.poly([(44, 82), (56, 82), (54, 110), (40, 110)], leg)
    leg2 = b.region('navy', 2)
    b.poly([(57, 82), (69, 82), (73, 110), (60, 110)], leg2)
    wrap = b.region('cream', 1, soft=True)
    b.rect(41, 100, 14, 6, wrap)
    wrap2 = b.region('cream', 1, soft=True)
    b.rect(60, 100, 14, 6, wrap2)
    boot = b.region('leather', 2)
    b.poly([(39, 105), (55, 105), (55, 122), (35, 122)], boot)
    boot2 = b.region('leather', 2)
    b.poly([(59, 105), (75, 105), (79, 122), (59, 122)], boot2)
    body = b.region('teal', 1)
    b.poly([(42, 44), (70, 44), (70, 84), (42, 84)], body)
    harness = b.region('leather', 2, soft=True)
    b.line(44, 46, 68, 80, harness, 3)
    harness2 = b.region('leather', 2, soft=True)
    b.line(68, 46, 46, 80, harness2, 2)
    belt = b.region('leather', 3, soft=True)
    b.rect(42, 77, 28, 5, belt)
    coil = b.region('tan', 3)
    b.ellipse(37, 80, 8, 7, coil)
    hole = b.region('tan', 1, flat=True)
    b.ellipse(37, 80, 4, 3, hole)
    arm = b.region('teal', 1)
    b.poly([(36, 46), (44, 45), (44, 66), (38, 72), (33, 64)], arm)
    glove = b.region('leather', 1)
    b.ellipse(39, 72, 4, 4, glove)
    arm2 = b.region('teal', 1)
    b.poly([(68, 45), (76, 46), (82, 34), (78, 26), (73, 30), (70, 40)], arm2)
    glove2 = b.region('leather', 1)
    b.ellipse(79, 24, 4, 4, glove2)
    hook = b.region('iron', 4)
    b.line(80, 19, 80, 8, hook, 2)
    b.line(80, 8, 86, 4, hook, 2)
    b.line(86, 4, 91, 8, hook, 2)
    b.line(91, 8, 90, 14, hook, 2)
    scarf = b.region('teal', 3)
    b.poly([(44, 38), (68, 38), (70, 46), (56, 50), (42, 46)], scarf)
    tail = b.region('teal', 3)
    b.poly([(64, 44), (70, 46), (74, 60), (68, 58)], tail)
    hood = b.region('navy', 3, light=2)
    b.poly([(56, 6), (72, 14), (75, 28), (73, 40), (39, 40), (37, 28), (40, 14)], hood)
    inner = b.region('navy', 0, flat=True)
    b.ellipse(56, 30, 12, 11, inner)
    face = b.region('skin', 3)
    b.ellipse(56, 32, 9, 9, face)
    fringe = b.region('beard', 2)
    b.poly([(46, 24), (64, 23), (66, 28), (58, 27), (52, 29), (46, 28)], fringe)
    gog = b.region('gold', 2)
    b.rect(43, 15, 26, 6, gog)
    lens1 = b.region('cyan', 3, soft=True)
    b.ellipse(49.5, 18, 3.5, 3, lens1)
    lens2 = b.region('cyan', 3, soft=True)
    b.ellipse(62.5, 18, 3.5, 3, lens2)
    b.ascii([
        '..kkkkkkkkkkkkk..',
        '.kkbbbkkkkkbbbkk.',
        '.kkWeekkkkkWeekk.',
        '.kkkkkkkqkkkkkkk.',
        '.qkkkkkkqqkkkkkq.',
        '..qkkkkkkkkkkkq..',
        '..qkkkmmmmkkkkq..',
        '...qqkkkkkkkqq...',
    ], FACE, 48, 29)
    b.px([(48, 17), (61, 17)], '#ffffff')
    for x, y in ((47, 50), (56, 64), (64, 74)):
        b.px([(x, y), (x + 1, y)], S['iron'][4])
    return b.render()


def keeper():
    b = Board(W, H)
    robe = b.region('plum', 2)
    b.poly([(40, 40), (72, 40), (78, 70), (84, 118), (76, 122), (36, 122), (28, 118), (34, 70)], robe)
    fold = b.region('plum', 1, soft=True)
    b.poly([(54, 84), (58, 84), (60, 120), (52, 120)], fold)
    hem = b.region('plum', 3, soft=True)
    b.poly([(29, 116), (83, 116), (84, 119), (76, 122), (36, 122), (28, 119)], hem)
    toe = b.region('leather', 2)
    b.ellipse(45, 122, 6, 3, toe)
    toe2 = b.region('leather', 2)
    b.ellipse(66, 122, 6, 3, toe2)
    b.erase(rect=(0, 123, W, 5))
    sash = b.region('amber', 1, soft=True)
    b.poly([(36, 74), (76, 74), (77, 79), (35, 79)], sash)
    pouch = b.region('leather', 3)
    b.poly([(70, 80), (80, 80), (81, 92), (69, 92)], pouch)
    flask = b.region('iron', 3)
    b.poly([(30, 82), (38, 82), (39, 96), (29, 96)], flask)
    cork = b.region('wood', 3)
    b.rect(32, 79, 4, 3, cork)
    sleeve = b.region('plum', 3)
    b.poly([(36, 44), (46, 46), (54, 60), (52, 70), (40, 70), (32, 58)], sleeve)
    sleeve2 = b.region('plum', 3)
    b.poly([(76, 44), (66, 46), (58, 60), (60, 70), (72, 70), (80, 58)], sleeve2)
    hand = b.region('skin', 2)
    b.ellipse(47, 68, 4, 4, hand)
    hand2 = b.region('skin', 2)
    b.ellipse(65, 68, 4, 4, hand2)
    lantern = b.region('iron', 2)
    b.poly([(49, 54), (63, 54), (65, 60), (64, 80), (48, 80), (47, 60)], lantern)
    top = b.region('iron', 3)
    b.poly([(51, 50), (61, 50), (63, 55), (49, 55)], top)
    ring = b.region('iron', 3)
    b.ellipse(56, 47, 3, 3, ring)
    b.erase(pts=[(56, 47)])
    glass = b.region('amber', 3, glow=True, soft=True)
    b.poly([(51, 58), (61, 58), (61, 76), (51, 76)], glass)
    flame = b.region('amber', 4, flat=True, line=False)
    b.ellipse(56, 68, 2.5, 4.5, flame)
    hood = b.region('plum', 3, light=2)
    b.poly([(56, 4), (73, 14), (76, 30), (74, 46), (38, 46), (36, 30), (39, 14)], hood)
    inner = b.region('plum', 0, flat=True)
    b.ellipse(56, 31, 12, 13, inner)
    face = b.region('skin', 2)
    b.ellipse(56, 31, 8, 8, face)
    beard = b.region('bone', 2)
    b.poly([(47, 34), (65, 34), (64, 44), (59, 53), (56, 56), (53, 53), (48, 44)], beard)
    b.ascii([
        '..mqqqqqqqqqqm..',
        '.mRRRrqqqqrRRRm.',
        '.qqeuqqqqqqueqq.',
        '.mqqqqqkkqqqqqm.',
        '.mqqqqqkkkqqqqm.',
        '..qqqqmkkmqqqq..',
        '..RRRrrqqrrRRR..',
        '.RRrrRRrrRRrrRR.',
    ], FACE, 48, 26)
    strands = [(51, 37), (51, 38), (54, 38), (54, 39), (54, 40), (58, 37), (58, 38), (58, 39),
               (61, 38), (61, 39), (52, 42), (52, 43), (56, 43), (56, 44), (56, 45), (60, 42), (60, 43),
               (54, 47), (54, 48), (58, 47), (58, 48), (56, 51), (56, 52)]
    b.px(strands, S['bone'][1])
    strap = b.region('leather', 1, soft=True)
    b.line(37, 76, 34, 82, strap, 2)
    b.px([(54, 69), (57, 66)], S['amber'][4])
    for x, y0, y1 in ((42, 84, 114), (70, 84, 114), (63, 90, 116), (48, 92, 116)):
        b.px([(x, y) for y in range(y0, y1)], S['plum'][1])
    return b.render()


PORTRAITS = {'ledger': ledger, 'hammer': hammer, 'scout': scout, 'keeper': keeper}

if __name__ == '__main__':
    from px import preview
    ims = [PORTRAITS[k]().image(W, H) for k in sys.argv[1:] or PORTRAITS]
    preview(ims, 4, 4).save('/tmp/px/portraits.png')
