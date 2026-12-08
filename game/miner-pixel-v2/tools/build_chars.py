"""导出 characters/<id>/：portrait.png(224x256, 2 倍)、avatar.png(48x48 头像)、
8 个动作条带（192x48，与战斗图集同一套帧）。文件名和尺寸与 miner-final-art-v1 一致，可以直接换路径。

立绘和头像都直接用战斗小人（2026-12 起）：立绘是待机第 1 帧放大 4 倍、脚踩在底边上方 12 像素；
头像是 sprite_faces.py 裁的头和肩，和局内是同一个人。旧的 portrait-src/ 和 fc_faces 小脸不再用。"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import miners as M
import sprite_faces as SF

OUT = os.path.join(os.path.dirname(__file__), '..', 'characters')


def build():
    for cid in ['ledger', 'hammer', 'scout', 'keeper', 'drill']:
        d = os.path.join(OUT, cid)
        os.makedirs(d, exist_ok=True)
        fr = M.frames(cid)
        por = Image.new('RGBA', (224, 256), (0, 0, 0, 0))
        big = fr['idle'][0].image(48, 48).resize((192, 192), Image.NEAREST)
        por.alpha_composite(big, (16, 256 - 12 - 46 * 4))   # 影子底边 y=45 → 落在 244
        por.save(os.path.join(d, 'portrait.png'), optimize=True)
        SF.avatar(cid).save(os.path.join(d, 'avatar.png'), optimize=True)
        for st in M.STATES:
            strip = Image.new('RGBA', (192, 48), (0, 0, 0, 0))
            for i, f in enumerate(fr[st]):
                strip.paste(f.image(48, 48), (i * 48, 0))
            strip.save(os.path.join(d, st + '.png'), optimize=True)


if __name__ == '__main__':
    build()
    print('ok')
