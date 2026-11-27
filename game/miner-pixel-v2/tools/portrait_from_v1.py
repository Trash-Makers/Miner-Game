"""大立绘：以 miner-final-art-v1 的四张立绘为造型底稿，重做到 112×128 的整格像素（游戏里按 2 倍显示）。

v1 的立绘像素大小不统一（2×2 格只有七成是同一颜色），和战斗小人、怪物的 2 倍像素放在一起会糊。
这里一次性转成整格像素图，结果存在 tools/portrait-src/<id>.png，提交进仓库；build_chars.py 只读这几张，
平时出图不需要 v1。要重新转（比如改了参数或手修），运行：

    python3 portrait_from_v1.py <miner-final-art-v1 目录>

步骤：
1. 2×2 按线性光取平均，再做一点反锐化，保住眼睛、眉毛这种一两格的深色；
2. 颜色贴回 v1 自己的调色板（中位切分 28 色 + 原图里饱和度高的点缀色：放大镜、矿灯、灯笼）；
3. 原图里的深色描线（2×2 里两格以上）用最深那格，衣褶、手指、帽檐的分界不丢；脸部除外，免得五官被涂黑；
4. 合并几乎一样的颜色，清掉低对比的孤立像素，外轮廓统一描 1 格深色；
5. 最后手修几个像素（猎脉的眼睛、账本的金色眼珠）。
"""
import os
import sys
from collections import Counter

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import px

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, 'portrait-src')
IDS = ['ledger', 'hammer', 'scout', 'keeper']

COLORS = 28      # 中位切分取的主色数
ACCENT = 48      # Lab 色度高于这个的原图颜色都保留（小面积的亮色）
SHARPEN = 0.8
LINE_L = 14      # Lab 明度低于这个算描线
MERGE = 8        # Lab 距离小于这个的颜色并成一个
# 脸部不套描线规则（x, y, w, h，112×128 坐标）
FACE_BOX = {'scout': (60, 52, 20, 12), 'ledger': (52, 40, 12, 12), 'hammer': (64, 40, 18, 8), 'keeper': (54, 24, 16, 14)}
# 手修：(x0, y0, 行)，行里空格/下划线表示不动，其他字符按 PATCH_PAL 上色
PATCH_PAL = {
    'scout': {'1': '#04020b', '4': '#1d1930', '6': '#494e60', 'w': '#e4dce4', '9': '#eeb8a0', '7': '#a18b8d'},
    'ledger': {'3': '#1e101e', 'g': '#e8b030'},
}
PATCHES = {
    'scout': [(67, 55, ["1111_____111",
                        "w441_____4w1",
                        "7649"])],
    'ledger': [(56, 45, ["3g33"])],
}


def srgb2lab(rgb):
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def dist(a, b):
    return float(((a - b) ** 2).sum() ** 0.5)


def palette_of(a):
    allc = np.unique(a[a[..., 3] > 0][:, :3], axis=0)
    lab = srgb2lab(allc.astype(float))
    accent = allc[np.hypot(lab[:, 1], lab[:, 2]) > ACCENT]
    im = Image.fromarray(a)
    rgb = Image.new('RGB', im.size, (0, 0, 0))
    rgb.paste(im, mask=im.split()[3])
    q = rgb.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[:COLORS * 3]).reshape(-1, 3)
    used = np.unique(np.array(q)[a[..., 3] > 0])
    return np.unique(np.concatenate([pal[used], accent]), axis=0)


def downsample(a):
    rgb = a[..., :3].astype(float)
    al = (a[..., 3] > 0).astype(float)
    lin = np.where(rgb / 255 > 0.04045, ((rgb / 255 + 0.055) / 1.055) ** 2.4, rgb / 255 / 12.92)
    h, w = a.shape[0] // 2, a.shape[1] // 2
    wsum = al.reshape(h, 2, w, 2).sum((1, 3))
    avg = (lin * al[..., None]).reshape(h, 2, w, 2, 3).sum((1, 3)) / np.maximum(wsum, 1)[..., None]
    p = np.pad(avg, ((1, 1), (1, 1), (0, 0)), mode='edge')
    blur = sum(p[dy:dy + h, dx:dx + w] for dy in range(3) for dx in range(3)) / 9
    avg = np.clip(avg + SHARPEN * (avg - blur), 0, 1)
    srgb = np.where(avg > 0.0031308, 1.055 * avg ** (1 / 2.4) - 0.055, avg * 12.92) * 255
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = np.clip(srgb, 0, 255)
    out[..., 3] = np.where(wsum >= 2, 255, 0)
    return out


def map_to(d, pal):
    m = d[..., 3] > 0
    lab = srgb2lab(d[m][:, :3].astype(float))
    pl = srgb2lab(pal.astype(float))
    d = d.copy()
    d[m, :3] = pal[((lab[:, None, :] - pl) ** 2).sum(-1).argmin(-1)]
    return d


def keep_lines(d, a, cid):
    h, w = d.shape[:2]
    blk = a.reshape(h, 2, w, 2, 4).transpose(0, 2, 1, 3, 4).reshape(h, w, 4, 4)
    L = np.where(blk[..., 3] > 0, srgb2lab(blk[..., :3].astype(float))[..., 0], 999)
    sel = ((L < LINE_L).sum(-1) >= 2) & (d[..., 3] > 0)
    fx, fy, fw, fh = FACE_BOX[cid]
    sel[fy:fy + fh, fx:fx + fw] = False
    pick = np.take_along_axis(blk, L.argmin(-1)[..., None, None].repeat(4, -1), 2)[:, :, 0]
    d = d.copy()
    d[sel, :3] = pick[sel, :3]
    return d


def merge_close(a):
    m = a[..., 3] > 0
    cols, cnt = np.unique(a[m][:, :3], axis=0, return_counts=True)
    cols = cols[np.argsort(-cnt, kind='stable')]
    lab = srgb2lab(cols.astype(float))
    keep, lut = [], {}
    for i in range(len(cols)):
        k = next((k for k in keep if dist(lab[i], lab[k]) < MERGE), None)
        if k is None:
            keep.append(i)
            k = i
        lut[tuple(cols[i])] = cols[k]
    out = a.copy()
    flat = out[m]
    flat[:, :3] = np.array([lut[tuple(p)] for p in flat[:, :3]])
    out[m] = flat
    return out


def despeckle(a, thr=22):
    """四邻里有三格同色、自己和它们颜色接近的孤点，并进去（高对比的眼睛、高光不动）。原地逐格改。"""
    a = a.copy()
    h, w = a.shape[:2]
    lab = srgb2lab(a[..., :3].astype(float))
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if a[y, x, 3] == 0:
                continue
            nb = [(y, x + 1), (y, x - 1), (y + 1, x), (y - 1, x)]
            if not all(a[p][3] for p in nb):
                continue
            n = [tuple(a[p]) for p in nb]
            if tuple(a[y, x]) in n:
                continue
            best, cnt = Counter(n).most_common(1)[0]
            if cnt >= 3 and dist(lab[y, x], lab[nb[n.index(best)]]) < thr:
                a[y, x] = best
    return a


def majority8(a, thr=18, need=5):
    out = a.copy()
    h, w = a.shape[:2]
    lab = srgb2lab(a[..., :3].astype(float))
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if a[y, x, 3] == 0:
                continue
            nb = [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dx or dy]
            if not all(a[p][3] for p in nb):
                continue
            best, cnt = Counter(tuple(a[p]) for p in nb).most_common(1)[0]
            if best == tuple(a[y, x]) or cnt < need:
                continue
            p = next(p for p in nb if tuple(a[p]) == best)
            if dist(lab[y, x], lab[p]) < thr:
                out[y, x] = best
    return out


def outline(a):
    al = a[..., 3] > 0
    pad = np.pad(al, 1)
    edge = al & ~(pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:])
    a = a.copy()
    a[edge] = np.array(px.hexrgba(px.OUTLINE))
    return a


def patch(im, cid):
    for x0, y0, rows in PATCHES.get(cid, []):
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch not in ' _':
                    im.putpixel((x0 + i, y0 + j), px.hexrgba(PATCH_PAL[cid][ch]))
    return im


def convert(src_png, cid):
    a = np.array(Image.open(src_png).convert('RGBA'))
    assert a.shape[:2] == (256, 224), a.shape
    d = map_to(downsample(a), palette_of(a))
    d = keep_lines(d, a, cid)
    d = merge_close(d)
    d = despeckle(d)
    d = majority8(d)
    d = despeckle(d)
    d = outline(d)
    return patch(Image.fromarray(d), cid)


if __name__ == '__main__':
    v1 = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'miner-final-art-v1')
    os.makedirs(OUT, exist_ok=True)
    for cid in IDS:
        convert(os.path.join(v1, 'characters', cid, 'portrait.png'), cid).save(os.path.join(OUT, cid + '.png'), optimize=True)
    print('ok', OUT)
