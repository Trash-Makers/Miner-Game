"""List characters used in the game's sources that the pixel font subset lacks."""
import sys, glob, re, os, unicodedata, collections
from fontTools.ttLib import TTFont
root = sys.argv[1]
f = TTFont(os.path.join(root, 'ui-v5/fonts/deepclaw-pixel-12.woff2'))
cmap = set(f.getBestCmap().keys())
print('glyphs in cmap', len(cmap))
files = [os.path.join(root, 'index.html'), os.path.join(root, 'miner-server.mjs')]
for pat in ('*.js', 'ui-v5/*.js', 'ui-v5/*.css', '*.css'):
    files += glob.glob(os.path.join(root, pat))
miss = collections.defaultdict(set)
for fn in files:
    if '.bak' in fn: continue
    s = open(fn, encoding='utf-8').read()
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.S)
    s = re.sub(r'(?m)^\s*//.*$', '', s)
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    for ch in s:
        o = ord(ch)
        if o < 0x20: continue
        if o not in cmap:
            miss[ch].add(os.path.relpath(fn, root))
print('missing', len(miss))
for ch, fns in sorted(miss.items(), key=lambda x: ord(x[0])):
    print(repr(ch), hex(ord(ch)), unicodedata.name(ch, '?'), sorted(fns)[:5])
