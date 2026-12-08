"""一键导出 miner-pixel-v2 的全部图：miners.png、world.png、characters/、guide/、manifest.json。

    python3 miner-pixel-v2/tools/build_all.py
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import build_miners, build_chars, fc_faces
import bestiary as BE
import bosses3 as BS
import ores3 as OR
import world_art as WA

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def entry_of(fig, design_w, design_h, anchor=None):
    x0, y0, x1, y1 = fig.bbox()
    ax, ay = anchor if anchor else (design_w / 2, design_h / 2)
    return {'pix': fig, 'box': (x0, y0, x1 - x0 + 1, y1 - y0 + 1), 'anchor': [ax - x0, ay - y0]}


def board_size(fig):
    x0, y0, x1, y1 = fig.bbox()
    return x1 + 1, y1 + 1


def build_world():
    items = {}   # path tuple -> entry
    # 怪物 v3（bestiary.py）+ 首领 v3（bosses3.py）：三帧共用一个锚点（碰撞圆心）
    for table in (BE.MONSTERS, BS.BOSSES):
        for kind, fn in table.items():
            sp = fn()
            anchor = getattr(sp, 'anchor', None)
            for name, fig in zip(('idle', 'windup', 'hit'), BE.variants(sp)):
                items[('monsters', kind, name)] = entry_of(fig, sp.w, sp.h, anchor)
    # 矿石 v3（ores3.py）：oreArt[稀有度][小/中/大]，矿渣 / 钻石 / 问号袋只有 'one'
    for rid, sizes in OR.all_ores().items():
        for size, sp in sizes.items():
            items[('oreArt', rid, size)] = entry_of(sp.pix, sp.w, sp.h)
    for kind, states in {**WA.DEVICES, **BS.BOSS_DEVICES}.items():
        ref = None
        for st, fn in states.items():
            fig = fn()
            w, h = board_size(fig)
            if kind == 'geyser':
                anchor = (13.5, h - 8)
            else:
                anchor = (w / 2, h / 2)
            items[('devices', kind, st)] = entry_of(fig, w, h, anchor)
    for key, fn in WA.MOUTHS.items():
        fig = fn()
        w, h = board_size(fig)
        items[('mouths', key, None)] = entry_of(fig, w, h)
    for key, fn in WA.CRITTERS.items():
        fig = fn()
        w, h = board_size(fig)
        items[('critters', key, 'normal')] = entry_of(fig, w, h)
        items[('critters', key, 'soul')] = entry_of(WA.soulify(fig), w, h)
    for key, fn in WA.PROJECTILES.items():
        fig = fn()
        w, h = board_size(fig)
        items[('projectiles', key, None)] = entry_of(fig, w, h)

    # 简单的货架装箱
    order = sorted(items, key=lambda k: -items[k]['box'][3])
    maxw, x, y, shelf = 512, 0, 0, 0
    for k in order:
        bw, bh = items[k]['box'][2], items[k]['box'][3]
        if x + bw > maxw:
            x, y, shelf = 0, y + shelf + 1, 0
        items[k]['at'] = (x, y)
        x += bw + 1
        shelf = max(shelf, bh)
    H = y + shelf
    sheet = Image.new('RGBA', (maxw, H), (0, 0, 0, 0))
    out = {}
    for k, e in items.items():
        x0, y0, bw, bh = e['box']
        im = e['pix'].image(bw, bh, -x0, -y0)
        sheet.alpha_composite(im, e['at'])
        rec = {'atlas': 'px2world', 'rect': [e['at'][0], e['at'][1], bw, bh], 'anchor': e['anchor']}
        group, name, state = k
        if state is None:
            out.setdefault(group, {})[name] = rec
        else:
            out.setdefault(group, {}).setdefault(name, {})[state] = rec
    sheet.save(os.path.join(OUT, 'world.png'), optimize=True)
    return out


if __name__ == '__main__':
    clips = build_miners.build()
    build_chars.build()
    fc_faces.build(os.path.join(OUT, 'guide'))
    world = build_world()
    manifest = {
        'version': 2,
        'note': '深坑掘金团 像素美术 v2：所有图都由 tools/ 下的脚本逐像素生成；游戏里按 2 倍画（1 个美术像素 = 2 个矿场像素）。',
        'scale': 2,
        'atlases': {'px2miners': 'miners.png', 'px2world': 'world.png'},
        'miners': clips,
        **world,
    }
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print('ok', {k: len(v) for k, v in world.items()}, Image.open(os.path.join(OUT, 'world.png')).size)
