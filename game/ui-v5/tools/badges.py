"""深坑掘金团 · 2026-12-10 挑战徽章（20 枚，16×16 一格，横排一张图）。
圆形铜框 + 中间 10×10 的小图案；没拿到的徽章在 CSS 里压灰，不另出图。
顺序和 index.html 里 CHALLENGES 的顺序一致（每个挑战一枚，用 badge.icon 记第几格）。
用法：python3 ui-v5/tools/badges.py   → 写 ui-v5/kit/badges.png
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'kit', 'badges.png')
CELL = 16

PAL = {
    'k': '#0d0b14', 'y': '#ffd98a', 'o': '#d29a34', 'b': '#7a5520', 'w': '#f2ead8', 'g': '#a7a3b4', 'd': '#5a5468',
    'r': '#e0573c', 'R': '#8a2a1c', 'l': '#6ac0ff', 'L': '#2f5f9e', 'e': '#78d888', 'E': '#2f7a46', 'p': '#c486e6',
    'P': '#6b3a8a', 't': '#c99a62', 'T': '#86603a', 'f': '#ffb040', 'c': '#b8704a',
}

# 10×10 图案；'.' 透明（露出徽章底色）
GLYPHS = [
    # 0 旧账本：棕皮账本
    """
    ..........
    .TTTTTTT..
    .TwwwwwTk.
    .Twddd.Tk.
    .TwwwwwTk.
    .Twdd..Tk.
    .TwwwwwTk.
    .TTTTTTTk.
    ..kkkkkkk.
    ..........""",
    # 1 撑木：一根立柱顶着横梁
    """
    ..........
    tttttttttk
    TTTTTTTTTk
    ...ttTk...
    ...ttTk...
    ...ttTk...
    ...ttTk...
    ...ttTk...
    ..tttTTk..
    ..........""",
    # 2 测绳：一卷绳子
    """
    ..........
    ...tttt...
    ..tTTTTt..
    .tT.tt.Tt.
    .tT.TT.Tt.
    .tT.tt.Tt.
    ..tTTTTt..
    ...tttTT..
    .......TT.
    ........T.""",
    # 3 备用油壶
    """
    ..........
    ....gg....
    ...gddg.gg
    ..rrrrrrgk
    ..rRRRRrk.
    ..rRyyRr..
    ..rRyyRr..
    ..rRRRRr..
    ..rrrrrrk.
    ...kkkkk..""",
    # 4 炮眼图：一捆 TNT 和引信火星
    """
    .......f..
    ......fyf.
    .......b..
    ......b...
    .rrrrrb...
    .rwwwwr...
    .rRRRRrk..
    .rwwwwrk..
    .rrrrrrk..
    ..kkkkkk..""",
    # 5 怀表
    """
    ....yy....
    ...oooo...
    ..owwwwo..
    .owwkwwwo.
    .owwkwwwo.
    .owwkkkwo.
    .owwwwwwo.
    ..owwwwo..
    ...oooo...
    ..........""",
    # 6 铜钱串
    """
    ....b.....
    ...ccc....
    ..cykyc...
    ...ccc....
    ....b.....
    ...ccc....
    ..cykyc...
    ...ccc....
    ....b.....
    ....b.....""",
    # 7 猎人刀
    """
    ........wg
    .......wgd
    ......wgd.
    .....wgd..
    ....wgd...
    ...wgd....
    ..oyd.....
    .TTo......
    TTk.......
    Tk........""",
    # 8 矿工手册：蓝皮书
    """
    ..........
    .LLLLLLL..
    .LllllLLk.
    .Lly.ylLk.
    .LllllLLk.
    .Lly.ylLk.
    .LllllLLk.
    .LLLLLLLk.
    .wwwwwwwk.
    ..kkkkkk..""",
    # 9 幸运绳结
    """
    ..........
    ..ee..ee..
    .eEEeeEEe.
    .eE.ee.Ee.
    ..eeEEee..
    ..eeEEee..
    .eE.ee.Ee.
    .eEEeeEEe.
    ..ee..ee..
    ..........""",
    # 10 磨石
    """
    ..........
    ..........
    ...wwwwww.
    ..gggggggk
    .gggggggdk
    .gdgggggdk
    .ggggdggdk
    .dddddddk.
    ..kkkkkkk.
    ..........""",
    # 11 金像碎片：金块
    """
    ..........
    ....yy....
    ...yyoo...
    ..yyyooo..
    .yyoyooob.
    .yoooyoob.
    .oooooobb.
    ..oobbbb..
    ...kkkk...
    ..........""",
    # 12 复苏剂：绿瓶
    """
    ....ww....
    ....tt....
    ....gg....
    ...g..g...
    ..g....g..
    .geeeeeeg.
    .gewweeEg.
    .geeeeEEg.
    ..gggggg..
    ...kkkk...""",
    # 13 复写纸：两张纸叠着
    """
    ..........
    .gggggg...
    .gwwwwwg..
    .gwdgggggg
    .gwgwwwwwg
    .gwgwdddwg
    .gggwwwwwg
    ...gwdddwg
    ...gwwwwwg
    ...ggggggg""",
    # 14 赌矿封签：紫色骰子
    """
    ..........
    ..pppppp..
    .pPPPPPPp.
    .pPwPPwPpk
    .pPPPPPPpk
    .pPPwwPPpk
    .pPPPPPPpk
    .pPwPPwPpk
    ..ppppppk.
    ...kkkkk..""",
    # 15 空背篓
    """
    ..........
    .t......t.
    .tT....Tt.
    .tttttttt.
    .tTtTtTtTk
    .tTtTtTtTk
    .tTtTtTtTk
    ..tttttTk.
    ...kkkkk..
    ..........""",
    # 16 断角
    """
    ..........
    ....w.....
    ...ww.....
    ...wgw....
    ..wgw..w..
    ..wwg..ww.
    ..wwgg.gw.
    ...wwgwgk.
    ....dddk..
    ..........""",
    # 17 王冠
    """
    ..........
    .y..y..y..
    .yo.yo.yo.
    .yoyyoyyo.
    .yoooooob.
    .yrorolob.
    .yoooooob.
    .bbbbbbbb.
    ..........
    ..........""",
    # 18 护身符：挂绳 + 蓝宝石
    """
    .b......b.
    ..b....b..
    ...b..b...
    ....oo....
    ...oLLo...
    ..oLllLo..
    ..oLlwLo..
    ..oLLLLo..
    ...oLLo...
    ....oo....""",
    # 19 日历：红头白页
    """
    ..........
    ..k...k...
    .rRrrrRrr.
    .rrrrrrrrk
    .wwwwwwwwk
    .wdwdwdwwk
    .wwwwwwwwk
    .wdwrrwwwk
    .wwwrrwwwk
    ..kkkkkkk.""",
]


def hexc(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


def medal(img, ox):
    """16×16 圆框：黑描边、铜边、高光在左上、底色深紫。"""
    px = img.load()
    cx = cy = 7.5
    for y in range(CELL):
        for x in range(CELL):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            if d > 7.9:
                continue
            if d > 7.0:
                c = PAL['k']
            elif d > 5.9:
                c = PAL['y'] if (x + y) < 13 else PAL['o'] if (x + y) < 19 else PAL['b']
            else:
                c = '#2b2440' if (x + y) < 17 else '#231d36'
            px[ox + x, y] = hexc(c)


def glyph(img, ox, art):
    rows = [r.strip() for r in art.strip('\n').split('\n')]
    assert len(rows) == 10 and all(len(r) == 10 for r in rows), art
    px = img.load()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.':
                px[ox + 3 + x, 3 + y] = hexc(PAL[ch])


def main():
    img = Image.new('RGBA', (CELL * len(GLYPHS), CELL), (0, 0, 0, 0))
    for i, art in enumerate(GLYPHS):
        medal(img, i * CELL)
        glyph(img, i * CELL, art)
    img.save(OUT)
    print('wrote', OUT, img.size)


if __name__ == '__main__':
    main()
