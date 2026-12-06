"""场景用的画笔：岩壁、木梁、铆钉、石台、矿灯光斑、晶簇、钢缆、绞盘轮。

从主菜单那套像素井道（gx09-pixel-shaft/draw-assets.py、gen-shaft-menu-art.py）原样搬进仓库，
颜色和笔法不变，这样主菜单、选人、结算、路线这些画面都用同一套画法。
"""
import random

from PIL import Image, ImageDraw

NEAREST = Image.Resampling.NEAREST

INK = "#12121e"
COAL = "#1d1d2b"
SLATE = ("#202131", "#292c40", "#35394e", "#45485c", "#55576b")
STONE = ("#262534", "#353244", "#484354", "#5c5260", "#756374")
SHALE = ("#302530", "#44323d", "#5b414a", "#765456", "#956b62")
WOOD = ("#29202a", "#442c2e", "#633f39", "#87543e", "#ad754e")
STEEL = ("#171925", "#252a3b", "#3b4658", "#57677a", "#768698")
GOLD = ("#604039", "#a16043", "#d38a50", "#ffc879", "#fff0b8")
TEAL = ("#254050", "#306c73", "#439590", "#64beb0", "#a4e3c5")


def rect(draw, x, y, w, h, color):
    if w > 0 and h > 0:
        draw.rectangle((x, y, x + w - 1, y + h - 1), fill=color)


def cluster(draw, seed, bounds, colors, count):
    rng = random.Random(seed)
    x0, y0, x1, y1 = bounds
    for _ in range(count):
        x, y = rng.randrange(x0, x1), rng.randrange(y0, y1)
        rect(draw, x, y, rng.choice((1, 1, 2, 3)), rng.choice((1, 1, 1, 2)), rng.choice(colors))


def stone(draw, x, y, w, h, palette, seed):
    """An irregular broken face with lit upper facets and a dark lower edge."""
    rng = random.Random(seed)
    rise = max(2, h // 5)
    notch = max(2, w // 5)
    a = x + rng.randint(1, notch)
    b = y + rng.randint(0, rise)
    c = x + w - rng.randint(2, notch + 1)
    outline = [(x + 1, y + h - rise), (x, y + h // 2), (a, b + 1),
               (c, b), (x + w - 1, y + rise + 1), (x + w - 1, y + h - rise - 1),
               (x + w - notch, y + h - 1), (x + notch - 1, y + h - 1)]
    draw.polygon(outline, fill=palette[0])
    draw.polygon([(x + 2, y + h // 2 + 1), (a + 1, b + 2), (c, b + 1),
                  (x + w - 3, y + rise + 2), (x + w - 2, y + h - rise - 2),
                  (x + w - notch - 2, y + h - 3), (x + notch, y + h - 3)],
                 fill=palette[rng.choice((1, 2, 2, 3))])
    draw.polygon([(x + 2, y + h // 2 + 1), (a + 1, b + 2), (c, b + 1),
                  (x + w - 4, y + rise + 2), (x + w - notch - 4, y + rise + 3),
                  (a + notch, y + h // 2)], fill=palette[3])
    draw.line([(a + 1, b + 2), (c - 1, b + 1)], fill=palette[4])
    kink = x + rng.randint(w // 3, w * 2 // 3)
    draw.line([(kink, y + h - 4), (kink + 3, y + h // 2),
               (kink + 1, y + h // 2 - 2)], fill=palette[1])
    if w > 17:
        rect(draw, a + 4, y + h // 2 + 2, w // 5, 1, palette[3])
        rect(draw, x + w - notch - 3, y + h - 5, 2, 1, palette[1])


def stones(draw, x, y, width, step, height, seed, palette):
    rng = random.Random(seed)
    cursor = x
    while cursor < x + width:
        w = rng.randint(step - 4, step + 5)
        stone(draw, cursor, y + rng.randint(-2, 3), w, height + rng.randint(-2, 2),
              palette, rng.randrange(100000))
        cursor += w - 1


def ridge(draw, start, width, end, seed, base, ledge, contrast):
    """A long stepped bed cut into the back of the cavern."""
    rng = random.Random(seed)
    points = [(0, start)]
    x, y = 0, start
    while x < width:
        x = min(width, x + rng.randrange(5, 24))
        points.append((x, y))
        y += rng.choice((-4, -3, -2, 0, 2, 3, 4))
        points.append((x, y))
    draw.polygon([*points, (width, end), (0, end)], fill=base)
    for x, y in points[::2]:
        rect(draw, x + 1, y, rng.randrange(2, 8), 1, ledge)
        if rng.randrange(4) != 0:
            rect(draw, x + rng.randrange(-2, 2), y + rng.randrange(3, 12),
                 rng.choice((2, 3, 5)), 1, contrast)


def pool(draw, x, y, scale=1):
    """Block-shaped light around fixtures, with three solid value steps."""
    for radius, vertical, color in ((16, 10, "#2d252f"), (12, 7, "#3b2b34"), (8, 5, "#543835")):
        rx, ry = radius * scale, vertical * scale
        a, b = rx // 2, ry // 2
        draw.polygon([(x - a, y - ry), (x + a, y - ry), (x + rx, y - b),
                      (x + rx, y + b), (x + a, y + ry), (x - a, y + ry),
                      (x - rx, y + b), (x - rx, y - b)], fill=color)


def lantern(draw, x, y, halo=False):
    if halo:
        pool(draw, x, y + 5)
    rect(draw, x, y - 4, 2, 5, STEEL[3])
    rect(draw, x - 4, y, 10, 10, INK)
    rect(draw, x - 3, y, 8, 2, GOLD[1])
    rect(draw, x - 2, y + 2, 6, 6, GOLD[2])
    rect(draw, x, y + 2, 2, 5, GOLD[4])
    rect(draw, x - 3, y + 8, 8, 2, GOLD[1])
    rect(draw, x - 2, y + 10, 6, 1, INK)


def timber(draw, x, y, w, h, seed, palette=WOOD):
    rng = random.Random(seed)
    rect(draw, x - 1, y - 1, w + 2, h + 2, palette[0])
    rect(draw, x, y, w, h, palette[2])
    if w > h:
        rect(draw, x, y, w, 1, palette[4])
        rect(draw, x, y + h - 2, w, 2, palette[1])
        for start in range(0, w - 6, 11):
            rect(draw, x + start + 2, y + rng.randrange(2, max(3, h - 2)),
                 rng.randrange(2, min(w - start, 7)), 1, palette[rng.choice((1, 3))])
    else:
        rect(draw, x, y, 1, h, palette[4])
        rect(draw, x + w - 2, y, 2, h, palette[1])
        for start in range(0, h - 6, 12):
            rect(draw, x + rng.randrange(2, max(3, w - 2)), y + start + 1,
                 1, rng.randrange(2, min(h - start, 8)), palette[3])


def rivet(draw, x, y, color=STEEL[3]):
    rect(draw, x, y, 2, 2, STEEL[0])
    draw.point((x, y), fill=color)


def platform(draw, x, y, w, depth=15):
    stones(draw, x + 2, y + 6, w - 5, 14, depth, y, SHALE)
    timber(draw, x, y, w, 7, x + y)
    rect(draw, x, y - 2, w, 2, STEEL[3])
    rect(draw, x, y - 2, w, 1, "#94909a")
    for j in range(x + 4, x + w - 3, 13):
        rivet(draw, j, y + 3, WOOD[4])


def crystals(draw, x, y, size):
    rect(draw, x - size // 2, y - 2, size * 2, 3, TEAL[0])
    for offset, tall, wide, lean in ((-3, size - 3, 4, -4), (2, size + 3, 5, 1), (7, size - 2, 4, 3)):
        a, b = x + offset, y - tall
        draw.polygon([(a - 2, y), (a + lean - 2, b + 3), (a + lean, b),
                      (a + lean + wide, b + 4), (a + wide, y)], fill=TEAL[0])
        draw.polygon([(a, y - 1), (a + lean - 1, b + 3), (a + lean, b + 1),
                      (a + lean + wide - 1, b + 4), (a + wide - 1, y - 1)], fill=TEAL[2])
        draw.line([(a, y - 2), (a + lean, b + 3), (a + lean + wide - 2, b + 4)], fill=TEAL[4])
        draw.line([(a + 1, y - 2), (a + lean + wide - 2, b + 5)], fill=TEAL[3])


def cable(draw, a, b):
    draw.line([a, b], fill=INK, width=3)
    draw.line([a, b], fill=GOLD[2])
    x, y = b
    draw.line([(x - 3, y + 4), (x - 3, y + 1), (x, y - 1), (x + 3, y + 1),
               (x + 2, y + 4)], fill=STEEL[4], width=2)


def axle(draw, x, y, r, palette=WOOD):
    edge = r // 2
    draw.polygon([(x - edge, y - r), (x + edge, y - r), (x + r, y - edge),
                  (x + r, y + edge), (x + edge, y + r), (x - edge, y + r),
                  (x - r, y + edge), (x - r, y - edge)], fill=palette[1], outline=palette[0])
    draw.line([(x - edge, y - r + 1), (x + edge, y - r + 1),
               (x + r - 2, y - edge)], fill=palette[3])
    rect(draw, x - r + 2, y - 1, (r - 2) * 2, 2, palette[2])
    rect(draw, x - 1, y - r + 2, 2, (r - 2) * 2, palette[2])
    rect(draw, x - 2, y - 2, 5, 5, palette[0])
    rect(draw, x - 1, y - 1, 2, 2, palette[4])


TUN_H = 32


def _hex(c):
    c = c.lstrip("#")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


# ---------------------------------------------------------------- tunnels
# Carved rock-cut tunnel, not a flat gradient box: irregular rock rim, a stepped
# cavity wall lit from the mouth, rail + sleepers to an iron step plate at the
# shaft edge, timber sets every ~20px, a lamp at the mouth and a prop that
# identifies the branch. Native orientation opens to the shaft on its RIGHT
# ("L" branch); "R" branches are this image mirrored horizontally.
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def draw_tunnel(lit, width, seed, prop):
    w, h = width, TUN_H + 4
    floor = TUN_H - 3  # top of the rail bed, 3px headroom below for the fade strip
    rng = random.Random(seed)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = im.load()

    def hx(c, a=255):
        c = c.lstrip("#")
        return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), a)

    def put(x, y, c, a=255):
        if 0 <= x < w and 0 <= y < h:
            px[x, y] = hx(c, a) if isinstance(c, str) else (*c[:3], a)

    top = []
    y = 5
    for x in range(w):
        if rng.random() < 0.55:
            y = max(1, min(9, y + rng.choice((-2, -1, -1, 0, 1, 1, 2))))
        top.append(y + max(0, (24 - x) // 4))
    for x in range(w - 6, w):
        top[x] = 3  # mouth is cut cleaner and taller

    for x in range(w):
        for yy in range(top[x], floor + 3):
            dist = w - 1 - x
            level = max(0.0, 1.0 - dist / 62.0) * (0.78 if lit else 0.42)
            if lit:
                ld = ((x - (w - 13)) ** 2 + (yy - 12) ** 2) ** 0.5
                level += max(0.0, 1.0 - ld / 14.0) * 0.45
            band = int(level * 4.6 + (BAYER[yy % 4][x % 4] / 16.0 - 0.5) * 0.9)
            band = max(0, min(4, band))
            c = STONE[band]
            r = rng.random()
            if r < 0.10:
                c = STONE[max(0, band - 1)]
            elif r < 0.13 and band >= 2:
                c = SHALE[min(4, band)]
            put(x, yy, c)

    for x in range(w):
        put(x, top[x], INK)
        put(x, top[x] - 1, SLATE[4] if lit and x > w - 30 else SLATE[3])
        if rng.random() < 0.18 and x < w - 6:
            put(x, top[x] + 1, INK)
    for _ in range(max(4, w // 8)):
        x = rng.randint(2, w - 34)
        put(x, floor - 1, STONE[1 if x < w - 50 else 2])
        put(x + 1, floor - 1, STONE[0])

    for x in range(w):
        put(x, floor, SHALE[2])
        put(x, floor + 1, SHALE[1])
        put(x, floor + 2, SHALE[0])
        put(x, floor + 3, INK)
    for x in range(1, w - 6, 4):
        put(x, floor, WOOD[2]); put(x + 1, floor, WOOD[2])
        put(x, floor + 1, WOOD[1]); put(x + 1, floor + 1, WOOD[1])
    for x in range(w - 6):
        put(x, floor - 1, STEEL[4] if lit and x > w - 30 else STEEL[3])
    for x in range(w - 6, w):
        put(x, floor - 1, STEEL[4])
        put(x, floor, STEEL[3])
        put(x, floor + 1, STEEL[2])
        put(x, floor + 2, STEEL[1])
    put(w - 5, floor, STEEL[4]); put(w - 2, floor, STEEL[4])

    for x0 in (max(8, w - 49), max(8, w - 29), w - 9):
        cap = min(top[x0:x0 + 4]) + 1
        for yy in range(cap + 2, floor - 1):
            put(x0, yy, WOOD[4] if lit and x0 > w - 44 else WOOD[3])
            put(x0 + 1, yy, WOOD[3] if x0 > w - 44 else WOOD[2])
            put(x0 + 2, yy, WOOD[1])
        for xx in range(x0 - 3, x0 + 6):
            put(xx, cap, WOOD[3]); put(xx, cap + 1, WOOD[2])
        put(x0 - 3, cap + 2, WOOD[1]); put(x0 + 5, cap + 2, WOOD[1])

    if prop == "pick":                       # a pickaxe leaning on the mouth post
        for i in range(8):
            put(w - 12 - i // 2, floor - 2 - i, WOOD[3])
        for dx in range(-3, 3):
            put(w - 16 + dx, floor - 10 + abs(dx) // 2, STEEL[4] if dx < 0 else STEEL[3])
    elif prop == "helmets":
        d = ImageDraw.Draw(im)
        rect(d, w - 44, floor - 2, 31, 1, WOOD[3])
        for x, dome in zip(range(w - 40, w - 15, 8), (SHALE[4], STEEL[4], WOOD[4], GOLD[2])):
            d.polygon([(x - 3, floor - 4), (x - 2, floor - 7), (x + 1, floor - 7),
                       (x + 3, floor - 4)], fill=dome)
            rect(d, x - 3, floor - 4, 7, 1, GOLD[1])
            put(x - 1, floor - 6, GOLD[4] if lit else GOLD[1])
    elif prop == "toolbox":                  # a closed toolbox with a spanner laid on top
        bx0 = w - 22
        rect(d := ImageDraw.Draw(im), bx0, floor - 7, 14, 6, WOOD[3])
        d.rectangle([bx0, floor - 7, bx0 + 13, floor - 2], outline=WOOD[1])
        d.line([bx0, floor - 4, bx0 + 13, floor - 4], fill=STEEL[2])
        d.rectangle([bx0 + 5, floor - 9, bx0 + 8, floor - 7], fill=STEEL[3])
        d.line([bx0 + 1, floor - 8, bx0 + 11, floor - 10], fill=STEEL[4], width=1)
    elif prop == "board":                    # a scratched-up signboard propped on the post
        bx0 = w - 20
        rect(d := ImageDraw.Draw(im), bx0, floor - 11, 11, 9, WOOD[2])
        d.rectangle([bx0, floor - 11, bx0 + 10, floor - 3], outline=WOOD[0])
        for i, yy in enumerate((floor - 9, floor - 7, floor - 5)):
            d.line([bx0 + 2, yy, bx0 + 3 + i, yy], fill=GOLD[3])

    lx = w - 13
    cap = min(top[w - 9:w - 5]) + 1
    for yy in range(cap + 2, cap + 5):
        put(lx, yy, STEEL[3])
    ly = cap + 5
    if lit:
        for dx, dy in ((-2, 2), (2, 2), (0, 5), (-2, 1), (2, 3)):
            put(lx + dx, ly + dy, GOLD[2])
    body = (GOLD[4], GOLD[3]) if lit else (GOLD[1], GOLD[0])
    put(lx - 1, ly, STEEL[2]); put(lx, ly, STEEL[3]); put(lx + 1, ly, STEEL[2])
    for yy in (ly + 1, ly + 2, ly + 3):
        put(lx - 1, yy, STEEL[2]); put(lx, yy, body[0] if yy == ly + 2 else body[1]); put(lx + 1, yy, STEEL[2])
    put(lx, ly + 4, STEEL[1])

    for x in ((20, 57) if width == 74 else (16, 53)):
        for yy in range(max(1, top[x] - 1), 9):
            put(x, yy, STEEL[4] if lit and yy % 2 == 0 else STEEL[2])
            if yy % 2 == 0:
                put(x + 1, yy, STEEL[1])

    for x in range(0, 26):
        # t is 1 at the deep end (x=0) and 0 at the edge of the visible cavity (x=26):
        # the alpha below must grow the same way so the far end goes to black,
        # not the lit stone just inside it (that was inverted before).
        t = (26 - x) / 26.0
        for yy in range(h):
            if px[x, yy][3] and (x < 6 or BAYER[yy % 4][x % 4] < t * 17):
                put(x, yy, INK, min(255, int(t * 255) + 12))
    return im
