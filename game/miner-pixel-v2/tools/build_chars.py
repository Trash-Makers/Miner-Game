"""导出 characters/<id>/：portrait.png(224x256, 2 倍)、avatar.png(48x48 头像特写)、
8 个动作条带（192x48，与战斗图集同一套帧）。文件名和尺寸与 miner-final-art-v1 一致，可以直接换路径。"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import miners as M
import portraits as P

OUT = os.path.join(os.path.dirname(__file__), '..', 'characters')
FACE_CENTER = {'ledger': (56, 30), 'hammer': (56, 31), 'scout': (56, 32), 'keeper': (56, 31)}


def build():
    for cid in ['ledger', 'hammer', 'scout', 'keeper']:
        d = os.path.join(OUT, cid)
        os.makedirs(d, exist_ok=True)
        por = P.PORTRAITS[cid]().image(P.W, P.H)
        por.resize((P.W * 2, P.H * 2), Image.NEAREST).save(os.path.join(d, 'portrait.png'), optimize=True)
        cx, cy = FACE_CENTER[cid]
        ox, oy = cx - 25, cy - 21
        por.crop((ox, oy, ox + 48, oy + 48)).save(os.path.join(d, 'avatar.png'), optimize=True)
        fr = M.frames(cid)
        for st in M.STATES:
            strip = Image.new('RGBA', (192, 48), (0, 0, 0, 0))
            for i, f in enumerate(fr[st]):
                strip.paste(f.image(48, 48), (i * 48, 0))
            strip.save(os.path.join(d, st + '.png'), optimize=True)


if __name__ == '__main__':
    build()
    print('ok')
