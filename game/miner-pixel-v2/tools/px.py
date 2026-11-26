"""深坑掘金团 像素美术 v2 的绘制工具。

所有图都在这里用代码一个像素一个像素画出来：固定调色板、ASCII 像素图、
自动描外轮廓、无损的翻转/90 度旋转、按区域自动打明暗（只用于大立绘）。
不做任何缩放插值，输出全是 RGBA PNG。
"""
from PIL import Image

# ---------------------------------------------------------------- 调色板
# 冷蓝紫岩壁 + 铆接铁件 + 暖琥珀矿灯（世界观「熄灯之夜」）。每组从暗到亮。
RAMPS = {
    'ink':     ['#140f18', '#1f1824', '#2b2230'],
    'skin':    ['#5a332e', '#93573f', '#c9875f', '#ecb98a', '#f8dcb4'],
    'tan':     ['#3e2a20', '#6b4630', '#9c6a40', '#cf9a5c', '#f0cd8a'],
    'olive':   ['#262c1e', '#3f4a2c', '#5f6e3c', '#8a9a55', '#b4c47c'],
    'cream':   ['#6e6352', '#a89a7c', '#d8caa6', '#f2e8cc'],
    'crimson': ['#33141d', '#5e1f2b', '#8f2f35', '#c24a3e', '#e7765a'],
    'iron':    ['#1d1f29', '#323646', '#4d5466', '#737c90', '#a4adc0', '#dfe5ef'],
    'navy':    ['#14162a', '#1f2446', '#2f386a', '#45539a', '#6a7cc4'],
    'teal':    ['#11303a', '#1c545c', '#2c8580', '#4cb8a6', '#8ce6cc'],
    'plum':    ['#1d1120', '#341a33', '#52264a', '#753762', '#9c5582'],
    'amber':   ['#6a3212', '#b3591a', '#e88c2c', '#ffc556', '#fff0b0'],
    'leather': ['#24170f', '#402719', '#633e26', '#8a5a36', '#b07d4c'],
    'beard':   ['#1b1414', '#33241f', '#4f382d', '#6e5141'],
    'gray':    ['#4a4550', '#79727e', '#aaa3ad', '#dcd6dc'],
    'bone':    ['#5e554a', '#968a76', '#c9bea4', '#efe7d0'],
    'rock':    ['#1b1826', '#2a2638', '#3e3952', '#58516e', '#7a7392', '#a29cb6'],
    'rust':    ['#3e1c14', '#6c331e', '#9e522a', '#cc7a3c', '#eaa660'],
    'cyan':    ['#0f2c36', '#175c66', '#2a99a2', '#62d6d2', '#c4fff4'],
    'lava':    ['#33100f', '#6e1a13', '#b33a18', '#e86e22', '#ffb440', '#fff09a'],
    'violet':  ['#181232', '#2c2060', '#4b38a0', '#7c66e0', '#bdb0ff'],
    'volt':    ['#2e5cb0', '#5fa8f0', '#bfe6ff', '#f2fbff'],
    'moss':    ['#1e2a16', '#3a5222', '#5f8232', '#93b84c', '#cfe684'],
    'gold':    ['#5c3a0e', '#9c6814', '#dca22a', '#ffd862', '#fff4c0'],
    'wood':    ['#2a1a12', '#48301e', '#6c4a2c', '#94693e', '#bb8f58'],
    'blood':   ['#3a0d14', '#6e1620', '#a8242a', '#e04a3c'],
    'soul':    ['#2a1a48', '#4a2f80', '#7a58c0', '#b494f0', '#e6d8ff'],
}

OUTLINE = '#140f18'


def hexrgba(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def ramp(name, i):
    r = RAMPS[name]
    return r[max(0, min(len(r) - 1, i))]


# ---------------------------------------------------------------- 像素图
class Pix:
    """一张小像素图：dict[(x, y)] = '#rrggbb'。坐标可以为负，最后统一裁切/定位。"""

    def __init__(self, data=None):
        self.p = dict(data or {})

    def copy(self):
        return Pix(self.p)

    def set(self, x, y, c):
        if c is None:
            self.p.pop((x, y), None)
        else:
            self.p[(x, y)] = c
        return self

    def get(self, x, y):
        return self.p.get((x, y))

    def paste(self, other, dx=0, dy=0, under=False):
        for (x, y), c in other.p.items():
            if under and (x + dx, y + dy) in self.p:
                continue
            self.p[(x + dx, y + dy)] = c
        return self

    def shifted(self, dx, dy):
        return Pix({(x + dx, y + dy): c for (x, y), c in self.p.items()})

    def flipx(self, cx=0):
        """以 x = cx - 0.5 为轴左右翻转（cx 取精灵宽度的一半时就是正中）。"""
        return Pix({(2 * cx - 1 - x, y): c for (x, y), c in self.p.items()})

    def rot90(self, cw=True):
        if cw:
            return Pix({(-y, x): c for (x, y), c in self.p.items()})
        return Pix({(y, -x): c for (x, y), c in self.p.items()})

    def bbox(self):
        xs = [x for x, _ in self.p]
        ys = [y for _, y in self.p]
        return min(xs), min(ys), max(xs), max(ys)

    def recolor(self, mapping):
        return Pix({k: mapping.get(c, c) for k, c in self.p.items()})

    def outline(self, color=OUTLINE, diag=False, skip_below=False):
        """在形状外面描一圈 1 像素轮廓。"""
        ring = {}
        nb = [(1, 0), (-1, 0), (0, 1), (0, -1)]
        if diag:
            nb += [(1, 1), (-1, -1), (1, -1), (-1, 1)]
        for (x, y) in self.p:
            for dx, dy in nb:
                q = (x + dx, y + dy)
                if q not in self.p and q not in ring:
                    if skip_below and dy > 0:
                        continue
                    ring[q] = color
        out = Pix(self.p)
        out.p.update(ring)
        return out

    def image(self, w, h, ox=0, oy=0, scale=1):
        im = Image.new('RGBA', (w * scale, h * scale), (0, 0, 0, 0))
        px = im.load()
        for (x, y), c in self.p.items():
            X, Y = x + ox, y + oy
            if 0 <= X < w and 0 <= Y < h:
                rgba = hexrgba(c) if isinstance(c, str) else c
                for sy in range(scale):
                    for sx in range(scale):
                        px[X * scale + sx, Y * scale + sy] = rgba
        return im


def ascii_pix(rows, keymap, ox=0, oy=0):
    """rows：字符串列表；keymap：字符 -> 颜色（'.' 和空格透明）。"""
    out = Pix()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in '. ':
                continue
            if ch not in keymap:
                raise KeyError(f'未知像素字符 {ch!r}，第 {y} 行：{row}')
            c = keymap[ch]
            if c is not None:
                out.set(x + ox, y + oy, c)
    return out


def from_image(im):
    out = Pix()
    px = im.convert('RGBA').load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a > 0:
                out.set(x, y, '#%02x%02x%02x' % (r, g, b))
    return out


# ---------------------------------------------------------------- 大图（立绘）用的分区画布
class Board:
    """按区域画大图：先用几何形状把每个区域填成「材质」，再统一打明暗、描线。

    material = (ramp 名, 基础档位)。明暗规则：光从左上来，区域左上边缘提亮一档，
    右下边缘压暗一档，离右下边缘两格内再暗一档（形成体积）。
    """

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.reg = [[None] * w for _ in range(h)]   # 区域编号
        self.mats = {}                               # 区域编号 -> 设置
        self.over = {}                               # 手绘覆盖：(x, y) -> 颜色
        self.n = 0

    def region(self, ramp_name, base=2, line=True, soft=False, light=1, dark=1, glow=False, flat=False):
        self.n += 1
        self.mats[self.n] = dict(ramp=ramp_name, base=base, line=line, soft=soft,
                                 light=light, dark=dark, glow=glow, flat=flat)
        return self.n

    def _put(self, x, y, r):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.reg[y][x] = r

    def poly(self, pts, r):
        ys = [p[1] for p in pts]
        for y in range(int(min(ys)), int(max(ys)) + 1):
            yc = y + 0.5
            xs = []
            for i in range(len(pts)):
                x1, y1 = pts[i]
                x2, y2 = pts[(i + 1) % len(pts)]
                if (y1 <= yc < y2) or (y2 <= yc < y1):
                    xs.append(x1 + (yc - y1) * (x2 - x1) / (y2 - y1))
            xs.sort()
            for a, b in zip(xs[::2], xs[1::2]):
                for x in range(int(round(a)), int(round(b))):
                    self._put(x, y, r)
        return r

    def ellipse(self, cx, cy, rx, ry, r):
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0:
                    self._put(x, y, r)
        return r

    def rect(self, x, y, w, h, r):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self._put(xx, yy, r)
        return r

    def line(self, x0, y0, x1, y1, r, w=1):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n + 1):
            t = i / max(1, n)
            x = x0 + (x1 - x0) * t
            y = y0 + (y1 - y0) * t
            for dy in range(w):
                for dx in range(w):
                    self._put(int(round(x - (w - 1) / 2 + dx)), int(round(y - (w - 1) / 2 + dy)), r)
        return r

    def erase(self, pts=None, rect=None):
        if rect:
            x, y, w, h = rect
            for yy in range(y, y + h):
                for xx in range(x, x + w):
                    self._put(xx, yy, None)
        if pts:
            for x, y in pts:
                self._put(x, y, None)

    def px(self, pts, color):
        for x, y in pts:
            self.over[(x, y)] = color

    def ascii(self, rows, keymap, ox, oy):
        """在大图上贴一块手绘 ASCII（脸、手、金属扣这类细节）。"""
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch in '. ':
                    continue
                c = keymap[ch]
                if c == 'clear':
                    self._put(x + ox, y + oy, None)
                    self.over.pop((x + ox, y + oy), None)
                else:
                    self.over[(x + ox, y + oy)] = c

    def render(self):
        R = self.reg
        out = Pix()

        def same(x, y, r):
            return 0 <= x < self.w and 0 <= y < self.h and R[y][x] == r

        def empty(x, y):
            return not (0 <= x < self.w and 0 <= y < self.h) or R[y][x] is None

        for y in range(self.h):
            for x in range(self.w):
                r = R[y][x]
                if r is None:
                    continue
                m = self.mats[r]
                rp = RAMPS[m['ramp']]
                lvl = m['base']
                if not m['flat']:
                    if not same(x - 1, y - 1, r) or (m['light'] > 1 and not same(x - 2, y - 2, r)):
                        lvl += 1
                    if not same(x + 1, y + 1, r) or not same(x + 1, y, r) and not same(x, y + 1, r):
                        lvl -= m['dark']
                    elif not m['soft'] and (not same(x + 2, y + 2, r) or not same(x + 2, y + 1, r)):
                        lvl -= 1 if m['dark'] >= 1 else 0
                c = rp[max(0, min(len(rp) - 1, lvl))]
                if m['line']:
                    edge_out = any(empty(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
                    if edge_out:
                        c = OUTLINE
                    else:
                        # 区域边界：编号小的（先画的、在后面的）不描，编号大的描深色
                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            q = R[y + dy][x + dx] if 0 <= y + dy < self.h and 0 <= x + dx < self.w else None
                            if q is not None and q != r and q < r and self.mats[q]['line'] != 'none':
                                c = rp[0] if m['line'] != 'soft' else rp[max(0, m['base'] - 1)]
                                break
                out.set(x, y, c)
        for (x, y), c in self.over.items():
            out.set(x, y, c)
        return out


def save(im, path):
    im.save(path, optimize=True)


def sheet(images, cols, pad=0, bg=(0, 0, 0, 0)):
    w = max(i.width for i in images)
    h = max(i.height for i in images)
    rows = (len(images) + cols - 1) // cols
    out = Image.new('RGBA', (cols * (w + pad), rows * (h + pad)), bg)
    for i, im in enumerate(images):
        out.alpha_composite(im, ((i % cols) * (w + pad), (i // cols) * (h + pad)))
    return out


def preview(images, cols, scale, bg='#262433', pad=4):
    big = [im.resize((im.width * scale, im.height * scale), Image.NEAREST) for im in images]
    s = sheet(big, cols, pad)
    base = Image.new('RGBA', s.size, hexrgba(bg))
    base.alpha_composite(s)
    return base
