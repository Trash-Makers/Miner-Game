"""FC 时代 8 位日式 RPG 风格的小头像（引导人物「铜哨」，以后矿工小头像也放这里）：NES 调色板子集、1 像素黑描线、平涂两三阶明暗、不做抗锯齿。
左右对称的部分只写左半边，镜像出右半边，再用 put() 补不对称的细节。"""
from PIL import Image

NES = {  # 2C02 常用色
    'o': '#000000', 'w': '#fcfcfc', 'L': '#bcbcbc', 'l': '#7c7c7c',
    's': '#fce0a8', 'd': '#fca044', 'D': '#e45c10', 'p': '#f8a4c0', 'm': '#881400',
    'r': '#f83800', 'R': '#a81000', 'y': '#f8b800', 'Y': '#ac7c00', 'b': '#503000', 'B': '#881400',
    'h': '#f8d878', 'c': '#3cbcfc', 'C': '#a4e4fc', 'n': '#0000bc', 'N': '#0058f8', 't': '#008888', 'T': '#00e8d8',
    'g': '#007800', 'G': '#00a800', 'v': '#940084', 'V': '#d800cc', 'u': '#4428bc', 'e': '#000000',
    'k': '#000000', 'a': '#f83800', 'A': '#fca044', 'q': '#d8f878', 'x': '#e40058', 'X': '#a80020', 'z': '#787878',
}


def mirror(half_rows):
    return [h + h[::-1] for h in half_rows]


def grid_image(rows, pal=NES, scale=1):
    w = len(rows[0])
    assert all(len(r) == w for r in rows), [(i, len(r)) for i, r in enumerate(rows) if len(r) != w]
    im = Image.new('RGBA', (w, len(rows)), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.':
                im.putpixel((x, y), Image.new('RGB', (1, 1), pal[ch]).getpixel((0, 0)) + (255,))
    return im.resize((w * scale, len(rows) * scale), Image.NEAREST) if scale != 1 else im


def put(rows, pts):
    rows = [list(r) for r in rows]
    for x, y, ch in pts:
        rows[y][x] = ch
    return [''.join(r) for r in rows]


# 铜哨：井口绞车工，五十来岁的女人；红头巾（白点）、灰发、笑眼、左耳挂黄铜传声听筒，铜管弯到嘴边
GUIDE_HALF = [
    "................",
    "...........ooooo",
    ".........oorrrrr",
    "........orrrrrrr",
    ".......orrrrrrrr",
    ".......orrwrrrrr",
    "......orrrrrrrwr",
    "......oRRRRRRRRR",
    "......oLLlLLLLLL",
    "......oLLLLLLsss",
    "......oLLLssssss",
    "......oLssssssss",
    "......oLdseessss",
    "......oLdessesss",
    "......oLsssssssd",
    "......oLsppsssss",
    "......oLLsssssss",
    "......oLssssmsss",
    "......oLsssssmmm",
    ".......oLsssssss",
    ".......oLdssssss",
    "........oddsssss",
    ".........ooddsss",
    "...........oDDDd",
    "........ooooodds",
    "......oobbbBoods",
    ".....obbbbbBBoyo",
    "....obbbbbbbBByy",
    "...obbbbbbbbbBoy",
    "...obbbbbbbbbbBo",
    "..obbbbbbbbbbbbB",
    "..obbbbbbbbbbbbB",
]
GUIDE = mirror(GUIDE_HALF)
# 左耳（画面右侧）黄铜听筒 + 铜管
GUIDE = put(GUIDE, [
    (5, 5, 'o'), (4, 6, 'o'), (5, 6, 'r'), (4, 7, 'o'), (5, 7, 'R'), (3, 8, 'o'), (4, 8, 'r'), (5, 8, 'o'),
    (3, 9, 'o'), (4, 9, 'R'), (4, 10, 'o'),
    (24, 11, 'o'), (25, 11, 'o'), (23, 12, 'o'), (24, 12, 'y'), (25, 12, 'h'), (26, 12, 'o'),
    (23, 13, 'o'), (24, 13, 'Y'), (25, 13, 'y'), (26, 13, 'o'), (24, 14, 'o'), (25, 14, 'o'),
    (25, 15, 'Y'), (25, 16, 'Y'), (25, 17, 'Y'), (24, 18, 'Y'), (23, 19, 'Y'), (22, 20, 'Y'), (21, 20, 'o'),
    (20, 20, 'y'), (20, 19, 'o'), (19, 20, 'o'), (20, 21, 'o'),
])

# 底栏提示用的 16×16 小脸：只留头巾、灰发、笑眼和听筒
GUIDE_MINI = mirror([
    "...ooooo",
    "..orrrrr",
    ".orrwrrr",
    ".oRRRRRR",
    ".oLLLLLL",
    ".oLsssss",
    ".oLsooss",
    ".oLsssss",
    ".oLpssss",
    ".oLssmss",
    "..oLssmm",
    "...ooddd",
    "..oobbbo",
    ".obbbbBy",
    ".obbbbBy",
    ".obbbbbB",
])
GUIDE_MINI = put(GUIDE_MINI, [(1, 2, 'r'), (0, 3, 'o'), (1, 3, 'R'), (0, 4, 'o'), (13, 6, 'y'), (14, 6, 'o'), (14, 7, 'Y'), (13, 8, 'Y'), (12, 9, 'Y')])


# ---------------------------------------------------------------- 四名矿工的小头像（22×22）
# 和大立绘同一套辨识特征：账本＝宽檐帽 + 单片放大镜 + 八字胡 + 绿马甲；重锤＝矿灯头盔 + 大黑胡子 + 酒红坎肩；
# 猎脉＝深蓝兜帽 + 黄铜护目镜 + 青色围巾；守灯人＝紫兜帽 + 白眉白胡子。
# 头像框是 22×22（从 48×48 的 avatar.png 里取 x14..36, y10..32），小框 14×14 取脸中间 (4,3)-(18,17)（CSS margin -13px 0 0 -18px）。
MINER_PAL = dict(NES,  # 四名矿工补的几种 NES 色：守灯人的紫袍、侦察的护目镜蓝
    P='#6b2458', Q='#94407c', S='#40143a', K='#2a0e26', j='#6844fc', J='#9878f8', f='#f0d0b0', F='#f87858', k='#a4e4fc', E='#004058', H='#7c0800')

LEDGER = put(mirror([
    "...........",
    "......ooooo",
    ".....ohhhhh",
    "....ohhhhhh",
    "....obbbbbb",
    "..ooohhhhhh",
    ".ohhhhhhhhh",
    "ohYYYYYYYYY",
    ".oobbbbbbbb",
    "...obbsssbs",
    "...obsbbsss",
    "...obswosss",
    "...odssssss",
    "...odssssss",
    "....odssssd",
    "....odsbbbb",
    ".....odbssm",
    "......odsss",
    "...oowwodss",
    "..oGGwwwodb",
    ".oGGGGwwwob",
    ".oGGGGGwwob",
]), [(14, 10, 'y'), (15, 10, 'y'), (13, 11, 'y'), (16, 11, 'y'), (14, 12, 'y'), (15, 12, 'y'), (16, 13, 'Y'), (17, 14, 'Y'),
     (4, 19, 'Y'), (5, 20, 'Y'), (6, 21, 'Y'), (16, 19, 'Y'), (15, 20, 'Y')])

HAMMER = put(mirror([
    "...........",
    "......ooooo",
    "....oolllll",
    "...ollllLLl",
    "...olllllll",
    ".oooolllllll"[:11],
    "oLLLLLLLLLL",
    ".oooooooooo",
    "...obssssss",
    "...obsbbbbs",
    "...obssosss",
    "...obsssssd",
    "...obbsssdd",
    "...obbbbbbb",
    "...obbbbbmm",
    "...obbYbbbb",
    "....obbbbbb",
    ".....obbbbb",
    "..oooRobbbb",
    ".oDDRRRobbb",
    ".oDDRrRRobb",
    ".oDRRRRRRob",
]), [(9, 2, 'o'), (10, 2, 'o'), (11, 2, 'o'), (12, 2, 'o'), (9, 3, 'o'), (10, 3, 'y'), (11, 3, 'h'), (12, 3, 'o'), (9, 4, 'o'), (10, 4, 'Y'), (11, 4, 'y'), (12, 4, 'o'),
     (8, 16, 'Y'), (13, 17, 'Y'), (10, 18, 'Y')])

SCOUT = put(mirror([
    "...........",
    "........ooo",
    "......oojjj",
    ".....ojjuuu",
    "....ojuuuuu",
    "...ojoooooY",
    "...ojoCCwoY",
    "...ouoCCCoY",
    "..ojuuooooo",
    "..ouubbbbbb",
    "..oubbbYbbs",
    "..oubbssbss",
    "..oubsoosss",
    "..oubsowsss",
    "..oubssssss",
    "..onussssss",
    "..onuussssF",
    "...onuussss",
    "...ontttttt",
    "..ontTTTTtt",
    ".ontTTttttt",
    ".onttttttto",
]), [])

KEEPER = put(mirror([
    "...........",
    ".......oooo",
    ".....ooPPPP",
    "....oPPQPPP",
    "...oPQPPPPP",
    "...oPPPoooo",
    "..oPPPoKKKK",
    "..oPPoKKKKK",
    "..oPPoKKsss",
    "..oPPoKwwws",
    "..oPPoKsosd",
    "..oPPoKssss",
    "..oPPoKLLLL",
    "..oPPoLLLww",
    "..oPPoLLwww",
    "..oPPPoLwww",
    "..oPPPoLLww",
    ".oSPPPPoLLw",
    ".oSPPPPoLLL",
    ".oSPQPPPoLL",
    ".oSPQPPPPoL",
    ".oSPPPPPPPo",
]), [])

MINER_FACES = {'ledger': LEDGER, 'hammer': HAMMER, 'scout': SCOUT, 'keeper': KEEPER}
AVATAR_AT = (14, 10)


def miner_avatar(cid):
    """48×48 透明底，22×22 的 FC 小脸放在头像框取景的位置（和 CSS 的 margin 对应）。"""
    im = Image.new('RGBA', (48, 48), (0, 0, 0, 0))
    face = grid_image(MINER_FACES[cid], MINER_PAL)
    im.paste(face, AVATAR_AT, face)
    return im


def build(out_dir):
    import os
    os.makedirs(out_dir, exist_ok=True)
    grid_image(GUIDE).save(os.path.join(out_dir, 'tongshao.png'), optimize=True)
    grid_image(GUIDE_MINI).save(os.path.join(out_dir, 'tongshao-mini.png'), optimize=True)


if __name__ == '__main__':
    import os, sys
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'guide')
    build(out)
    print('ok', out)
