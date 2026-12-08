"""导出 miners.png（192x1920）与清单片段。顺序与旧图集一致：ledger/hammer/scout/keeper/drill，每人 8 个动作各 4 帧。"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
import miners as M

OUT = os.path.join(os.path.dirname(__file__), '..')
ORDER = ['ledger', 'hammer', 'scout', 'keeper', 'drill']


def build():
    sheet = Image.new('RGBA', (48 * 4, 48 * 8 * len(ORDER)), (0, 0, 0, 0))
    clips = {}
    for ci, cid in enumerate(ORDER):
        fr = M.frames(cid)
        clips[cid] = {}
        for si, st in enumerate(M.STATES):
            row = ci * 8 + si
            rects = []
            for fi, f in enumerate(fr[st]):
                sheet.paste(f.image(48, 48), (fi * 48, row * 48))
                rects.append({'atlas': 'px2miners', 'rect': [fi * 48, row * 48, 48, 48]})
            ms, loop = M.FRAME_MS[st]
            clips[cid][st] = {'frames': rects, 'frameMs': ms, 'loop': loop, 'anchor': list(M.ANCHOR)}
    sheet.save(os.path.join(OUT, 'miners.png'), optimize=True)
    return clips


if __name__ == '__main__':
    clips = build()
    json.dump(clips, open('/tmp/px/miners-clips.json', 'w'))
    print('ok', len(clips))
