"""头像直接用战斗小人的头和肩膀，保证地图标记、结算、奖励、失败页和局内是同一个人。

avatar.png 是 48×48 透明底：
- 头像框（CSS .face）显示 22×22 窗口 x14..35、y10..31；
- 地图标记 / 事件头像显示 13×13 窗口 x18..30、y13..25。
所以把头横向居中到 x≈24.5，头顶放在 y=11，下面露出一截肩膀。不缩放，1 个美术像素就是 1 个像素。
"""
from PIL import Image
import miners as M

HEAD_TOP = 11
HEAD_CX = 24


def bust(cid):
    """不带背后道具和手持道具的半身（重锤的锤子、炉心的灯会挡住脸）。"""
    c = M.CHARS[cid]
    saved = {k: c.pop(k) for k in ('back', 'prop') if k in c}
    try:
        fig = M.compose(cid, arms=c.get('idle_arms', 'idle'))
    finally:
        c.update(saved)
    ox, oy, rows = c['head']
    w = len(rows[0])
    return fig, ox + w / 2, oy - 1   # 描边让头顶多出 1 像素


def avatar(cid):
    fig, cx, top = bust(cid)
    dx = round(HEAD_CX + 0.5 - cx)
    dy = HEAD_TOP - top
    im = fig.image(48, 48, dx, dy)
    # 头像框只看 y10..31，下面切平，免得小框外露出半截腿
    for y in range(33, 48):
        for x in range(48):
            im.putpixel((x, y), (0, 0, 0, 0))
    return im


if __name__ == '__main__':
    import sys
    out = Image.new('RGBA', (4 * 52, 52), '#262433')
    for i, cid in enumerate(['ledger', 'hammer', 'scout', 'keeper']):
        out.alpha_composite(avatar(cid), (i * 52 + 2, 2))
    out.resize((out.width * 6, out.height * 6), Image.NEAREST).save(sys.argv[1] if len(sys.argv) > 1 else '/tmp/avatars.png')
