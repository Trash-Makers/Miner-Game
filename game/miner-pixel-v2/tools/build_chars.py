"""导出 characters/<id>/：portrait.png(224x256, 2 倍)、avatar.png(48x48 头像)、
8 个动作条带（192x48，与战斗图集同一套帧）。文件名和尺寸与 miner-final-art-v1 一致，可以直接换路径。

大立绘读 tools/portrait-src/<id>.png（112x128，由 portrait_from_v1.py 从 v1 立绘重做成整格像素），放大 2 倍；
头像是 fc_faces.py 里手点的 22x22 FC 风小脸，放在 48x48 里头像框取景的位置。"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import miners as M
import fc_faces as F

OUT = os.path.join(os.path.dirname(__file__), '..', 'characters')
SRC = os.path.join(os.path.dirname(__file__), 'portrait-src')


def build():
    for cid in ['ledger', 'hammer', 'scout', 'keeper']:
        d = os.path.join(OUT, cid)
        os.makedirs(d, exist_ok=True)
        por = Image.open(os.path.join(SRC, cid + '.png')).convert('RGBA')
        assert por.size == (112, 128), por.size
        por.resize((224, 256), Image.NEAREST).save(os.path.join(d, 'portrait.png'), optimize=True)
        F.miner_avatar(cid).save(os.path.join(d, 'avatar.png'), optimize=True)
        fr = M.frames(cid)
        for st in M.STATES:
            strip = Image.new('RGBA', (192, 48), (0, 0, 0, 0))
            for i, f in enumerate(fr[st]):
                strip.paste(f.image(48, 48), (i * 48, 0))
            strip.save(os.path.join(d, st + '.png'), optimize=True)


if __name__ == '__main__':
    build()
    print('ok')
