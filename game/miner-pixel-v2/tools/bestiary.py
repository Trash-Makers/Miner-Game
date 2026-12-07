"""怪物 v3：20 种小怪全部手画 ASCII 像素，画法跟四名矿工一致。

- 1 像素深色外轮廓（自动描），光从左上来：每种材质亮 / 中 / 暗三档（大写 / 小写 / 数字）。
- 头大身子小的 Q 版比例，眼睛统一用发光色 E/e（蓄力时变红）。
- 地上走的怪脚下带一块半透明影子，跟矿工一样，飞的不带。
- 身体大小约等于碰撞直径（游戏里按 2 倍画，1 个美术像素 = 2 个矿场像素），尾巴、武器可以伸出去一点。

每种怪三帧：idle（手画）、windup（压低 1 像素、眼睛变红、外面多一圈暗红）、hit（整体泛白）。
"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from px import Pix, ascii_pix, RAMPS, OUTLINE

R = RAMPS
EYE = '#fff0a8'
EYE2 = '#ffc556'
RED = '#ff4a2e'
WIND_RING = '#6e1a13'
SHADOW = (10, 8, 18, 96)

BASE_KEYS = {
    'o': OUTLINE, 'x': '#1a1420', 'X': '#2b2230',
    'E': EYE, 'e': EYE2, 'W': '#f2e8cc', 'w': '#c9bea4',
}


def tri(ramp, hi):
    rp = R[ramp]
    return rp[min(len(rp) - 1, hi)], rp[hi - 1], rp[max(0, hi - 2)]


def mats(**spec):
    """mats(F=('leather', 4, '1')) -> F 亮、f 中、1 暗。"""
    k = {}
    for letter, (ramp, hi, digit) in spec.items():
        light, mid, dark = tri(ramp, hi)
        k[letter.upper()] = light
        k[letter.lower()] = mid
        k[digit] = dark
    return k


class Sprite:
    def __init__(self, pix, w, h, shadow):
        self.pix, self.w, self.h, self.shadow = pix, w, h, shadow


def sprite(rows, keys, shadow=True, shadow_w=None, outline=True):
    k = dict(BASE_KEYS)
    k.update(keys)
    pix = ascii_pix(rows, k)
    if outline:
        pix = pix.outline(OUTLINE).shifted(1, 1)
    w = max(len(r) for r in rows) + (2 if outline else 0)
    h = len(rows) + (2 if outline else 0)
    sh = None
    if shadow:
        x0, y0, x1, y1 = pix.bbox()
        cx = (x0 + x1 + 1) / 2
        rx = (shadow_w or (x1 - x0 + 1) * 0.36)
        sh = Pix()
        base = y1
        for y in (base, base + 1):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                ry = 1.6
                if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - base - 0.5) / ry) ** 2 <= 1:
                    if (x, y) not in pix.p:
                        sh.set(x, y, SHADOW)
    return Sprite(pix, w, h, sh)


# ====================================================================== 矿鼠
def rat():
    k = {
        'F': '#a08470', 'f': '#76594a', '1': '#4e3933', 'B': '#cdb194', 'b': '#a88b72',
        'P': '#e6a493', 'p': '#b56a62',
    }
    return sprite([
        '..........pp.....',
        '.........pPPp....',
        '.....fff.pPp1....',
        '...ffFFFf1FFFf...',
        '..fFFFFFFfFFExf..',
        'p.fFFFFFFfFFFFFfP',
        'p.fFFFFFFFfFFFfw.',
        '.pfFFFFFFFFfBBb..',
        '..f1fffffffBBb...',
        '..11f1ff1f1bb....',
        '...11..11..11....',
    ], k)


# ====================================================================== 掘工
def digger():
    k = {
        **mats(H=('iron', 4, '3')),
        'L': '#c9875f', 'l': '#93573f',
        'K': '#a9bba9', 'k': '#73887c', '2': '#4c5c55',
        'S': '#66759a', 's': '#4a5474', '9': '#323a52',
        'D': '#a87444', 'd': '#7a5232', '4': '#4e3420',
        'B': '#4d5466', 'b': '#323646',
        'T': '#bb8f58', 't': '#8a6038',
        'I': '#dfe5ef', 'i': '#a4adc0', '5': '#6a7286',
    }
    return sprite([
        '.............iII....',
        '............iIIIi...',
        '.....hhhhh..5.tIIi..',
        '....hHHLHhh...t..i5.',
        '...hHHHlHHhh..t.....',
        '..3hhhhhhhhh3.t.....',
        '...2XXXXXXX2.t......',
        '...kXEXXXEXkKt......',
        '...kXXXXXXXkkt......',
        '....2kkkkk2.k2......',
        '...sSSSSSSSsk2......',
        '..KsSSdDDdSs2.......',
        '.Kks9dDDDDds........',
        '.k2..dDdDDd4........',
        '.....ddddd44........',
        '.....dd4.d44........',
        '.....dd4.d44........',
        '....BBb..BBb........',
        '....bbb..bbb........',
    ], k)


# ====================================================================== 弩骨
def crossbow():
    k = {
        'W': '#efe7d0', 'w': '#c9bea4', '7': '#968a76', '6': '#6e6352',
        'N': '#4a59a4', 'n': '#2f386a', '8': '#1f2446',
        'T': '#a8794a', 't': '#6c4a2c',
        'I': '#dfe5ef', 'i': '#a4adc0', '5': '#6a7286',
        'C': '#62d6d2', 'c': '#2a99a2',
    }
    return sprite([
        '...nnnnnnn..........',
        '..nNNNNNNNn.........',
        '.nNNWWWWWWNn........',
        '.nNWWWWWWWWn........',
        '.8nWxxWWWxxw........',
        '.8nWxExWWxEw........',
        '.8nwWWW7WWWw........',
        '.88.wW7W7Ww.....5...',
        '.8n..w7w7w......i...',
        '.8nn.7www7.....iI...',
        '.8nn7wWwWw77ttTiTTTCc',
        '.8nnw7www7wWTTTiI...',
        '.8nn.7www7.....iI...',
        '.8n...777.......i...',
        '.8n...7w7.......5...',
        '..8...w.w...........',
        '......w.w...........',
        '.....ww.ww..........',
    ], k)


# ====================================================================== 缠丝蛛
def spitter():
    k = {
        'M': '#9cc256', 'm': '#668a36', '3': '#3e5a26', '0': '#26381a',
        'G': '#ffd862', 'g': '#c98f22',
        'L': '#7aa040',
    }
    return sprite([
        '....33333.............',
        '...3mMMMm3............',
        '..3mMMGMMm3...........',
        '.3mMMGgGMMm3..........',
        '.3mMMMGMMMMm3.........',
        '.3mMMMMMMMMm3..33.....',
        '..3mMMMMMMm333mMMm3...',
        '.L.33mmmm3mmMMEMEm.L..',
        'L.L..33333mMMMMMMm3.L.',
        'L..L.L..L..3mmmm3W..L.',
        '...L.L..L.L..L..W.L..L',
        '..L..L.L..L...L...L..L',
    ], k)


# ====================================================================== 撞角
def charger():
    k = {
        'A': '#d88a46', 'a': '#a55a2c', '6': '#6c331e', '0': '#3e1c14',
        'H': '#8a5a36', 'h': '#633e26', '4': '#402719',
        'W': '#efe7d0', 'w': '#c9bea4', '7': '#968a76',
    }
    return sprite([
        '....................W.',
        '...................Ww.',
        '.....66aaaa6......Ww..',
        '...6aaAAAAAAa6...Ww...',
        '..6aAAAAaAAAAAa6hw7...',
        '.6aAAAaaAAAaaAAahHHh..',
        '.aAAAaAAAAaAAAAhHHHHh.',
        '6aAAaAAAAaAAAAahHExHHh',
        '6aaAAAAAAAAAAAhHHHHHHH',
        '66aaaaaaaaaaaahHHHHhxH',
        '.6666aaaaaaa66hhHHHhW.',
        '...hh4.hh4...hh4.44...',
        '...444.444...444......',
    ], k)


# ====================================================================== 铁甲
def armored():
    k = {
        'H': '#dfe5ef', 'I': '#a4adc0', 'i': '#737c90', '5': '#4d5466', '0': '#323646',
        'A': '#cc7a3c', 'a': '#9e522a',
    }
    return sprite([
        '.......555555........',
        '.....55iIIIIi55......',
        '....5iIHHIIIIIi5.....',
        '....5IHIIIIIIIi5.....',
        '....5iIIIIIIIIi5.....',
        '....5xxxxxxxxxx5.....',
        '....5xEEExxxEEx5.....',
        '....05iiiiiiii50.....',
        '.55ii05555555500ii55.',
        '5iIHIi5IIHIIIi5iIHIi5',
        '5iIIIi5IHIIIIi5iIIIi5',
        '5iiii05IIIIIii50iiii5',
        '.5005.5iIIIIii5.5005.',
        '.iIi5.5iiiiiii5.5iIi.',
        '.i5i..5aAAAAAa5..i5i.',
        '.000..5aaaaaaa5..000.',
        '......5iii05ii5......',
        '......5iIi05Ii5......',
        '.....05iii05ii50.....',
        '.....5iIIi.5IIi5.....',
        '.....5555..55555.....',
    ], k)


# ====================================================================== 火药鼠
def bomber():
    k = {
        'F': '#a08470', 'f': '#76594a', '1': '#4e3933', 'B': '#cdb194',
        'P': '#e6a493', 'p': '#b56a62',
        'T': '#b07d4c', 't': '#7a5232', '4': '#4e3420',
        'I': '#a4adc0', 'i': '#737c90',
        'S': '#fff0b0', 's': '#ffc556', 'r': '#ff6a2e', 'q': '#3a2a22',
        'K': '#c24a3e', 'k': '#8f2f35',
    }
    return sprite([
        '.......S..........',
        '......sSs.........',
        '.......r..........',
        '.......q..........',
        '....ttTTtt........',
        '...tTTKKTTt.......',
        '...iIIIIIIi..pp...',
        '...tTTTTTTt.pPPp..',
        '...tTTTTTTtfPPp...',
        '...iiiiiiiiFFFf...',
        '..pffFFFFFFFFEFf..',
        '.p.fFFFFFFFFFFFfP.',
        'p..fFFFFFFFFFfBB..',
        'p.f1ffffffffBBB...',
        '.p11f1ff1ff1B.....',
        '...11..11..11.....',
    ], k)


# ====================================================================== 扒手
def thief():
    k = {
        'O': '#7f8f4c', 'o': '#556338', '3': '#363f24',
        'K': '#a8c46a', 'k': '#78943e',
        'T': '#d8a660', 't': '#a4733f', '2': '#6b4630',
        'G': '#ffd862', 'g': '#c98f22',
        'D': '#5a4a3e', 'd': '#3c3029',
        'I': '#dfe5ef', 'i': '#a4adc0',
    }
    return sprite([
        '..t...3333.......',
        '.tTt.3oOOo3......',
        '..t.3oOOOOOo.....',
        '.tTt3oOxxxxo3....',
        'tTTTtoxExExk.....',
        'tTTTTtxxxxkKk....',
        'tTGgTt3xxk3k.....',
        'tTgGTtoOOOOo3....',
        'tTTTTtOOOOOOok.i.',
        '.tTTtoOOoOOookKI.',
        '..tt3oOOoOOoo3k..',
        '....3ooooooo3....',
        '.....dDd..dDd....',
        '.....dDd..dDd....',
        '....ddd..ddd.....',
    ], k)


# ====================================================================== 灯蛾
def moth():
    k = {
        'C': '#f2e8cc', 'c': '#d8caa6', '9': '#a89a7c',
        'T': '#cf9a5c', 't': '#9c6a40', '2': '#6b4630',
        'A': '#ffd862', 'a': '#ffb440',
        'P': '#b494f0',
    }
    return sprite([
        '..9.........9..',
        '...9.......9...',
        '.cccc.ttt.cccc.',
        'cCCCCctTtcCCCCc',
        'cCPxCctTtcCxPCc',
        'cCCCCctAtcCCCCc',
        '.cCCcctAtccCCc.',
        '..9cc9tAt9cc9..',
        '..cCCc.a.cCCc..',
        '..9cc9...9cc9..',
    ], k, shadow=False)


# ====================================================================== 灯笼巫
def shaman():
    k = {
        'V': '#8a72ea', 'v': '#5a44b0', '2': '#33256e', '1': '#1e1640',
        'K': '#c9a4d8', 'k': '#9a78b0',
        'T': '#94693e', 't': '#6c4a2c',
        'I': '#a4adc0', 'i': '#5a6276',
        'C': '#c4fff4', 'c': '#62d6d2',
        'G': '#ffd862',
    }
    return sprite([
        '....2............',
        '....v2...........',
        '...vVv2..........',
        '...vVVv2.........',
        '..vVVVVv2........',
        '..vVxxxxv2....t..',
        '.vVxExExxv2...t..',
        '.vVxxxxkxv2..iii.',
        '.vVVvxxxvVv2.iCi.',
        'vVVVVvvvVVVv2iCci',
        'vVVGVVVVVVVvKkiii',
        'vVVVVvVVVVvkk.t..',
        'vVVVvVVVVVv2..t..',
        'vVVvVVVVVVVv2.t..',
        'vVVvVVVVVVVv2.t..',
        '2vvvvvvvvvvv2.t..',
        '.22222222222..t..',
    ], k)


# ====================================================================== 卵囊（不动）
def nest():
    k = {
        'P': '#a8608c', 'p': '#7a3a66', '3': '#52264a', '1': '#341a33',
        'Y': '#f6edc8', 'y': '#d6c692', 'z': '#8a7c56',
        'V': '#c24a3e',
        'R': '#4f382d', 'r': '#33241f',
    }
    return sprite([
        '.........33333........',
        '.......33pppPp33......',
        '......3pPPYYYPPp3.....',
        '.....3pPPYyyyYPPp3....',
        '....3pPPPYyzyYPPPp3...',
        '...3pPYYPYyyyYPYYYp3..',
        '...3pYyyYPYYYPPYyyYp3.',
        '..3pPYyzyYPVPPYyzyYp3.',
        '..3pPYyyyYPVPPPYyyYpp3',
        '..3ppPYYYPPPVYYYPYpp3.',
        '..3ppPPPPPPYYyyyYPpp3.',
        '..3pppPPYYYYyzzyYpp3..',
        '...3pppYyyyYyyyYppp3..',
        '...3ppPYyzyYYYYppp3...',
        '...33pppYYYppppp333...',
        '..r3333pppppp3333.rr..',
        '.rr.rr33333333.rr..r..',
        'r....r........r.......',
    ], k)


# ====================================================================== 岩傀
def brute():
    k = {
        'H': '#b4aec6', 'R': '#8a83a2', 'r': '#625b7a', '3': '#433d58', '2': '#2e2a40',
        'A': '#ffd862', 'a': '#ff9c3a', 'q': '#b3591a',
        'M': '#7fa046', 'm': '#4f6c2c',
        'C': '#8ce6cc', 'c': '#2c8580',
    }
    return sprite([
        '.........mm333333..C......',
        '........mMmrRRRRr3cCc.....',
        '.......3rRRHHRRRRr3c......',
        '.......3RRHRRRRRRr3.......',
        '.......3RxxxxxxxxR3.......',
        '..333..3RxAAxxAAxr3..333..',
        '.3rRr333rrxxxxxxrr333rRr3.',
        '3rRHRrrRRRRRRRRRRRrrrRRRr3',
        '3RHRRrRRHHRRRRRRRRRrrRRRr3',
        '3RRRRrRHRRRRaRRRRRRr3rRRr3',
        '3rRRrrRRRRRRqaRRRRRr33rr3.',
        '.3rr33RRRRRRRqaRRRRr3.333.',
        '.3RRr3rRRRRRRRqaRRrr3.3RRr3',
        '3RHRRr3rRRRRRRRqRRr33rRHRr3',
        '3RRRRr33rrrrrrrrrr3.3RRRRr3',
        '3rRRrr3.3rrr33rrr3..3rRRrr3',
        '.3rr33..3RRr.3RRr3...3rr33.',
        '..333...3RRr.3RRr3....333..',
        '.......3rRRr.3RRrr3........',
        '.......3rrr3.3rrrr3........',
        '.......33333.333333........',
    ], k)


# ====================================================================== 回声蝠
def bat():
    k = {
        'P': '#8a5ca6', 'p': '#5e3a78', '3': '#3a2250', 'm': '#c08ad6',
        'K': '#b07d9a',
    }
    return sprite([
        '.........3...3.........',
        '........3p3.3p3........',
        '33.....3pPpPpPp3.....33',
        '3p33..3pPEPPPEPp3..33p3',
        '3pPp33pPPPPPPPPPp33pPp3',
        '.3pPPppPPWPPPWPPppPPp3.',
        '..3pPPPpPPPPPPPpPPPp3..',
        '...3pP3pppPPPppp3Pp3...',
        '....33.3..ppp..3.33....',
        '.........3...3.........',
    ], k, shadow=False)


# ====================================================================== 偷挖鼹
def mole():
    k = {
        'F': '#6e5a6e', 'f': '#4c3c4e', '1': '#30263a',
        'P': '#f0b0a0', 'p': '#c07a72',
        'G': '#e8b04a', 'g': '#a0702a',
        'D': '#6c4a2c', 'd': '#48301e',
    }
    return sprite([
        '.....fffff........',
        '...ffFFFFFff......',
        '..fFFFFFFFFFf.....',
        '.fFFFFFFFgggFf....',
        '.fFFFFFFgGxGgFf...',
        'fFFFFFFFgxGxgFFf..',
        'fFfFFFFFFgggFFFfPP',
        'ffFFFFFFFFFFFffPPp',
        '1ffFFFFFFFFFfPPPp.',
        '.1fffffffffPpPpP..',
        '..11fff1111p.p.p..',
        '.d..111..d...d....',
        'dDd.....dDd..dd...',
    ], k)


# ====================================================================== 熔渣怪
def slime():
    k = {
        'C': '#58516e', 'c': '#3e3952', '2': '#2a2638',
        'Y': '#fff09a', 'L': '#ffb440', 'l': '#e86e22', '3': '#b33a18', '1': '#6e1a13',
    }
    return sprite([
        '.........cccc.........',
        '......cccCCCCcc.......',
        '....ccCCcLLlcCCcc.....',
        '...cCCcLLYYLLlcCCc....',
        '..cCClLYYLLLLLLlcCc...',
        '..clLLLYLLLxLLLxLlc...',
        '.clLLLLLLLLLxLxLLLlc..',
        '.lLLLLLLLLLELLLELLLl..',
        'lLLLLlLLLLLLLLLLLLLl3.',
        'lLLLLLLLLLxxxxxLLLll3.',
        'lLLLLLLLLLxWxWxLLLll3.',
        '3lLLLLLLLLLLLLLLLll33.',
        '.3llllllllllllllll3...',
        '..33l33lll3ll33l331...',
        '....1..1l1..1..1.....',
    ], k)


# ====================================================================== 喷火蜥
def salamander():
    k = {
        'A': '#ee9a48', 'a': '#c0602c', '6': '#7a3218',
        'Y': '#ffd88a', 'y': '#e8a858',
        'F': '#fff09a', 'f': '#ffb440', 'r': '#e86e22',
    }
    return sprite([
        '.........f...f...f.......',
        '........frf.frf.frf......',
        '........aAAaAAAaAAAa.....',
        '.......aAAAAAAAAAAAAAaa..',
        'aa....aAAAAAAAAAAAAAAExa.',
        '6Aa..aAAAAAAAAAAAAAAAAAAr',
        '.6Aa6aAYYYYYYYYYAAAA6Ffr.',
        '..6AAAyyyyyyyyyyyA6.6f...',
        '...66a6..a66..a6.a6......',
        '....a6..a6.....6a..6a....',
    ], k)


# ====================================================================== 雷鳗
def eel():
    k = {
        'N': '#45539a', 'n': '#2f386a', '8': '#1f2446',
        'C': '#c4fff4', 'c': '#62d6d2', 'b': '#2a99a2',
        'V': '#bfe6ff', 'v': '#5fa8f0',
    }
    return sprite([
        '.............nnnnn.....',
        '...V........nNNNNNn....',
        '..vVv......nNcccNNNn...',
        '...v.nnn..nNNNNNNENn...',
        '....nNNNnnNNcNNNNNNNx..',
        '...nNcNNNNNcNNNnnnNNW..',
        '..nNNcNNcNNNNNn...nn...',
        '.nNNnnccNNNNnn.........',
        '.n8nn.nnnnnn...........',
        'n8n....................',
        '8n.....................',
    ], k)


# ====================================================================== 空灯魂
def wraith():
    k = {
        'S': '#d6c8ff', 'V': '#a490f0', 'v': '#6e58c0', '2': '#43348a', '1': '#271c58',
        'I': '#8a8296', 'i': '#55505e',
        'G': '#3a3448',
    }
    return sprite([
        '.....2222.......',
        '....2vVVv2......',
        '...2vVSVVv2.....',
        '..2vVSVVVVv2....',
        '..2vxxxxxxv2....',
        '..vVxExxExVv....',
        '..vVxxxxxxVv..i.',
        '.2vVVxxxxVVv2iIi',
        '.2vVVVVVVVVvVIGI',
        '.2vVVVVVVVVvViGi',
        '..2vVVVVVVvv2iii',
        '..2vvVVVVvv2....',
        '...2vvVVvv2.....',
        '...2vvvvvv2.....',
        '....2vv2v2......',
        '....2v2.2v......',
        '.....2...2......',
    ], k, shadow=False)


# ====================================================================== 小熔渣
def slime_small():
    k = {
        'C': '#58516e', 'c': '#3e3952',
        'Y': '#fff09a', 'L': '#ffb440', 'l': '#e86e22', '3': '#b33a18',
    }
    return sprite([
        '....cccc....',
        '..ccCLLlcc..',
        '.cClYLLLLlc.',
        '.lLLxLLLxLl.',
        'lLLLELLLELl3',
        'lLLLLxxxLLl3',
        '3lLLLLLLLl33',
        '.3l3lll3l3..',
    ], k)


# ====================================================================== 宝箱怪
def mimic():
    k = {
        'T': '#b8864e', 't': '#8a5a32', '4': '#57361e',
        'I': '#c8ced8', 'i': '#7d8494', '5': '#4d5466',
        'G': '#ffd862', 'g': '#c98f22',
        'M': '#5e1f2b', 'P': '#e7765a', 'p': '#c24a3e',
    }
    return sprite([
        '..5iiiiiiiiiiiiii5..',
        '.5tTTTTiTTTTiTTTTt5.',
        '.tTTTTTiTTTTiTTTTTt.',
        '.t4444i4444i4444444.',
        '.WMWMMWMMWMMWMMWMW..',
        '.MMEMMMMMMMMMMMEMM..',
        '.MMMMMMMPPPPMMMMMMg.',
        '.WMMWMMPPppPPMWMMWGg',
        '.tWTTWTpPppPTWTTWTt.',
        '.tTTTTiTpPPTiTTTTTt.',
        '.tTTTiGiPppiGiTTTTt.',
        '.tTTTTiTTTTTiTTTTTt.',
        '.t4444i44444i444444.',
        '.5iiii5iiiii5iiiii5.',
    ], k)


MONSTERS = {
    'rat': rat, 'digger': digger, 'crossbow': crossbow, 'spitter': spitter, 'charger': charger,
    'armored': armored, 'bomber': bomber, 'thief': thief, 'moth': moth, 'shaman': shaman,
    'nest': nest, 'brute': brute, 'bat': bat, 'mole': mole, 'slime': slime,
    'salamander': salamander, 'eel': eel, 'wraith': wraith, 'slime_small': slime_small, 'mimic': mimic,
}


def _whiten(c, t=0.7):
    if isinstance(c, tuple):
        return c
    r, g, b = int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
    return '#%02x%02x%02x' % tuple(int(v + (255 - v) * t) for v in (r, g, b))


def variants(sp):
    """idle / windup / hit，三帧都带同一块影子（影子不变色、不移动）。"""
    body = sp.pix
    wind = Pix({(x, y + 1): (RED if c in (EYE, EYE2) else c) for (x, y), c in body.p.items()})
    wind = wind.outline(WIND_RING)
    hit = Pix({k: _whiten(c) for k, c in body.p.items()})
    out = []
    for fig in (body, wind, hit):
        f = fig.copy()
        if sp.shadow:
            f.paste(sp.shadow, under=True)
        out.append(f)
    return out
