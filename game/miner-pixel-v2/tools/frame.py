"""电脑版外框：舞台四周的岩壁底纹、井框木梁九宫格、战斗两侧的近景岩壁和工具栏小图标。

和场景图同一套调色板、同一种笔法（scene_kit），游戏里按 --hud-unit 整数倍放大。
输出：
  ui/bg-rock.png     96×96  无缝岩壁（舞台外面，最暗）
  ui/wall-tile.png   64×64  无缝近景岩壁（战斗矿场两侧，比外面亮一档）
  ui/frame-9.png     32×32  井框九宫格：8 像素宽的木梁 + 铁角板，中间透明
  ui/post-9.png      12×12  矿场边框：4 像素宽的立柱木条
  ui/hud-beam.png    32×20  战斗顶栏横梁（横向平铺）
  ui/dock-top.png    32×6   底栏上沿铁轨；ui/dock-fill.png 32×32 底栏暗木板
  ui/tb-*.png        10×10  工具栏图标（声音开/关、井口、牌组、装备、矿工、手册）
用法：python3 miner-pixel-v2/tools/frame.py
"""
import random
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw

from scene_kit import INK, SLATE, STONE, WOOD, STEEL, GOLD, TEAL, rect, rivet

OUT = Path(__file__).resolve().parent.parent / 'ui'


def rock(size, seed, fills, crack, light, fleck, cell=16):
    """碎石墙：抖动网格上的点做泰森多边形（左右上下环绕取距离，所以无缝），
    每块石头一档底色，缝用墨色，石块左上沿提亮一像素，再撒点碎屑。"""
    w, h = size
    rng = random.Random(seed)
    fills = [ImageColor.getrgb(c) for c in fills]
    crack, light = ImageColor.getrgb(crack), ImageColor.getrgb(light)
    pts = [(gx + rng.randrange(2, cell - 2), gy + rng.randrange(2, cell - 2), rng.choice(fills))
           for gy in range(0, h, cell) for gx in range(0, w, cell)]
    im = Image.new('RGB', size)
    px = im.load()
    for y in range(h):
        for x in range(w):
            dist = sorted(((min(abs(x - qx), w - abs(x - qx)) ** 2 + 1.6 * min(abs(y - qy), h - abs(y - qy)) ** 2) ** 0.5, c)
                          for qx, qy, c in pts)
            px[x, y] = crack if dist[1][0] - dist[0][0] < 0.9 else dist[0][1]
    lit = [(x, y) for y in range(h) for x in range(w)
           if px[x, y] != crack and crack in (px[x, (y - 1) % h], px[(x - 1) % w, y])]
    for x, y in lit:
        px[x, y] = light
    for _ in range(w * h // 90):
        px[rng.randrange(w), rng.randrange(h)] = ImageColor.getrgb(rng.choice(fleck))
    return im


def frame9():
    """32×32，边宽 8：外圈 1 像素墨线，6 像素木梁，内圈 1 像素铁边。四角铁角板带铆钉。"""
    s, b = 32, 8
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rng = random.Random(7)
    # 木梁（上下横、左右竖），中段 16 像素会被平铺，纹理按 16 的周期画
    rect(d, 0, 0, s, b, INK)
    rect(d, 0, s - b, s, b, INK)
    rect(d, 0, 0, b, s, INK)
    rect(d, s - b, 0, b, s, INK)
    for y0 in (1, s - b + 1):
        rect(d, 0, y0, s, 6, WOOD[2])
        rect(d, 0, y0, s, 1, WOOD[4] if y0 == 1 else WOOD[3])
        rect(d, 0, y0 + 5, s, 1, WOOD[1])
        for x in range(0, s, 16):
            rect(d, x + 3, y0 + 2, 5, 1, WOOD[1])
            rect(d, x + 10, y0 + 3, 4, 1, WOOD[3])
    for x0 in (1, s - b + 1):
        rect(d, x0, 0, 6, s, WOOD[2])
        rect(d, x0, 0, 1, s, WOOD[4] if x0 == 1 else WOOD[3])
        rect(d, x0 + 5, 0, 1, s, WOOD[1])
        for y in range(0, s, 16):
            rect(d, x0 + 2, y + 2, 1, 5, WOOD[3])
            rect(d, x0 + 3, y + 10, 1, 4, WOOD[1])
    # 内圈铁边（贴着舞台的一圈）
    rect(d, b - 1, b - 1, s - 2 * b + 2, 1, STEEL[1])
    rect(d, b - 1, s - b, s - 2 * b + 2, 1, STEEL[0])
    rect(d, b - 1, b - 1, 1, s - 2 * b + 2, STEEL[1])
    rect(d, s - b, b - 1, 1, s - 2 * b + 2, STEEL[0])
    # 四角铁角板
    for cx, cy in ((0, 0), (s - b, 0), (0, s - b), (s - b, s - b)):
        rect(d, cx, cy, b, b, INK)
        rect(d, cx + 1, cy + 1, b - 2, b - 2, STEEL[2])
        rect(d, cx + 1, cy + 1, b - 2, 1, STEEL[4])
        rect(d, cx + 1, cy + 1, 1, b - 2, STEEL[3])
        rect(d, cx + 1, cy + b - 2, b - 2, 1, STEEL[1])
        rivet(d, cx + 3, cy + 3, STEEL[4])
    return im


def post9():
    """12×12，边宽 4：矿场四周的立柱木条，内侧 1 像素墨线压住矿场边。"""
    s, b = 12, 4
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for side in ('t', 'b', 'l', 'r'):
        if side in 'tb':
            y = 0 if side == 't' else s - b
            rect(d, 0, y, s, b, WOOD[2])
            rect(d, 0, y, s, 1, WOOD[3] if side == 't' else WOOD[1])
            rect(d, 0, y + b - 1, s, 1, INK if side == 't' else WOOD[0])
            rect(d, 5, y + 1, 3, 1, WOOD[1])
        else:
            x = 0 if side == 'l' else s - b
            rect(d, x, 0, b, s, WOOD[2])
            rect(d, x, 0, 1, s, WOOD[3] if side == 'l' else WOOD[1])
            rect(d, x + b - 1, 0, 1, s, INK if side == 'l' else WOOD[0])
            rect(d, x + 1, 5, 1, 3, WOOD[1])
    for cx, cy in ((0, 0), (s - b, 0), (0, s - b), (s - b, s - b)):
        rect(d, cx, cy, b, b, STEEL[2])
        rect(d, cx, cy, b, 1, STEEL[3])
        d.point((cx + 1, cy + 1), fill=STEEL[4])
    # 内圈：左上墨线、右下暗木，压住矿场边
    rect(d, b - 1, b - 1, s - 2 * b + 2, 1, INK)
    rect(d, b - 1, b - 1, 1, s - 2 * b + 2, INK)
    return im


def hud_beam():
    """32×20 横梁：战斗顶栏底图，横向平铺。上沿墨线 + 亮边，中间两块木板，下面一条带铆钉的铁条。"""
    w, h = 32, 20
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rect(d, 0, 0, w, 1, INK)
    rect(d, 0, 1, w, 15, WOOD[1])
    rect(d, 0, 1, w, 1, WOOD[3])
    rect(d, 0, 8, w, 1, WOOD[0])
    rect(d, 0, 9, w, 1, WOOD[2])
    rect(d, 0, 15, w, 1, WOOD[0])
    for x0, y0, n, c in ((3, 4, 6, WOOD[0]), (14, 3, 5, WOOD[2]), (24, 5, 4, WOOD[0]),
                         (7, 12, 5, WOOD[2]), (19, 11, 7, WOOD[0]), (29, 13, 3, WOOD[2])):
        rect(d, x0, y0, n, 1, c)
    rect(d, 0, 16, w, 1, STEEL[3])
    rect(d, 0, 17, w, 1, STEEL[2])
    rect(d, 0, 18, w, 1, STEEL[1])
    rect(d, 0, 19, w, 1, INK)
    for x in (7, 23):
        d.point((x, 17), fill=STEEL[4])
        d.point((x + 1, 18), fill=STEEL[0])
    return im


def dock_top():
    """32×6 底栏上沿：一条铁轨，横向平铺压在底栏木板上面。"""
    w, h = 32, 6
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rect(d, 0, 0, w, 1, INK)
    rect(d, 0, 1, w, 1, STEEL[4])
    rect(d, 0, 2, w, 2, STEEL[2])
    rect(d, 0, 4, w, 1, STEEL[1])
    rect(d, 0, 5, w, 1, INK)
    for x in (4, 20):
        d.point((x, 2), fill=STEEL[4])
        d.point((x + 1, 3), fill=STEEL[0])
    return im


def dock_fill():
    """32×32 底栏木板：暗色横板，每块 8 像素，错缝。"""
    w, h = 32, 32
    im = Image.new('RGB', (w, h), ImageColor.getrgb(WOOD[0]))
    d = ImageDraw.Draw(im)
    rng = random.Random(11)
    body = '#36262b'   # 比 WOOD[1] 暗一档，手牌压在上面更跳
    for i, y0 in enumerate(range(0, h, 8)):
        rect(d, 0, y0, w, 7, body)
        rect(d, 0, y0, w, 1, WOOD[1])
        rect(d, 0, y0 + 7, w, 1, INK)
        seam = (5 + i * 13) % w
        rect(d, seam, y0, 1, 7, INK)
        rect(d, (seam + 1) % w, y0, 1, 7, WOOD[1])
        for _ in range(3):
            x = rng.randrange(w)
            rect(d, x, y0 + rng.randrange(2, 6), rng.randrange(3, 7), 1, WOOD[0])
    return im


ICON = 10
CREAM, SHADE = '#f3e6c8', '#8b8098'


def icon(paint):
    im = Image.new('RGBA', (ICON, ICON), (0, 0, 0, 0))
    paint(ImageDraw.Draw(im))
    return im


def speaker(d):
    rect(d, 0, 3, 3, 4, CREAM)
    d.polygon([(3, 3), (5, 1), (5, 8), (3, 6)], fill=CREAM)


def tb_sound(d):
    speaker(d)
    d.line([(7, 3), (7, 6)], fill=GOLD[3])
    d.line([(9, 1), (9, 8)], fill=GOLD[3])
    d.point((8, 2), fill=GOLD[3]); d.point((8, 7), fill=GOLD[3])


def tb_mute(d):
    speaker(d)
    d.line([(6, 3), (9, 6)], fill='#f06e5a')
    d.line([(6, 6), (9, 3)], fill='#f06e5a')


def tb_home(d):
    # 井架：两根斜柱、横梁、吊轮
    d.line([(1, 9), (4, 1)], fill=WOOD[4])
    d.line([(8, 9), (5, 1)], fill=WOOD[4])
    rect(d, 0, 1, 10, 1, WOOD[3])
    rect(d, 3, 0, 4, 1, STEEL[4])
    rect(d, 2, 5, 6, 1, WOOD[3])
    d.line([(4, 2), (4, 9)], fill=STEEL[3])


def tb_deck(d):
    rect(d, 1, 2, 6, 8, INK)
    rect(d, 2, 3, 4, 6, '#c9b488')
    rect(d, 3, 0, 6, 8, INK)
    rect(d, 4, 1, 4, 6, CREAM)
    rect(d, 5, 3, 2, 2, '#f06e5a')


def tb_gear(d):
    # 矿工头盔 + 头灯
    d.polygon([(1, 7), (1, 4), (3, 2), (7, 2), (9, 4), (9, 7)], fill=STEEL[3])
    rect(d, 2, 3, 5, 1, STEEL[4])
    rect(d, 0, 7, 10, 2, STEEL[2])
    rect(d, 4, 3, 2, 2, GOLD[3])
    d.point((4, 3), fill=GOLD[4])


def tb_crew(d):
    rect(d, 3, 0, 4, 1, GOLD[2])
    rect(d, 2, 1, 6, 1, GOLD[2])
    rect(d, 3, 2, 4, 3, '#e8b48a')
    rect(d, 2, 5, 6, 4, TEAL[2])
    rect(d, 2, 5, 6, 1, TEAL[3])
    rect(d, 3, 9, 1, 1, WOOD[1]); rect(d, 6, 9, 1, 1, WOOD[1])


def tb_manual(d):
    rect(d, 1, 1, 8, 8, INK)
    rect(d, 2, 1, 6, 7, '#9a6238')
    rect(d, 2, 1, 1, 7, '#6b4128')
    rect(d, 4, 3, 3, 1, CREAM)
    rect(d, 4, 5, 3, 1, CREAM)
    rect(d, 2, 8, 7, 1, CREAM)


def main():
    rock((96, 96), 41, ('#100f19', '#12111c', '#14131f', '#0f0e17'), '#08070d', '#1a1926', ('#191825', '#0b0a12'), cell=16) \
        .save(OUT / 'bg-rock.png')
    rock((64, 64), 77, ('#1d1e2e', '#1a1a29', SLATE[0], '#18182a'), '#0d0d16', SLATE[1], ('#26283a', '#121220'), cell=16) \
        .save(OUT / 'wall-tile.png')
    frame9().save(OUT / 'frame-9.png')
    post9().save(OUT / 'post-9.png')
    hud_beam().save(OUT / 'hud-beam.png')
    dock_top().save(OUT / 'dock-top.png')
    dock_fill().save(OUT / 'dock-fill.png')
    for name, paint in (('sound', tb_sound), ('mute', tb_mute), ('home', tb_home), ('deck', tb_deck),
                        ('gear', tb_gear), ('crew', tb_crew), ('manual', tb_manual)):
        icon(paint).save(OUT / f'tb-{name}.png')
    print('frame assets ->', OUT)


if __name__ == '__main__':
    main()
