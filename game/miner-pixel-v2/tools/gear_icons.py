"""装备图标 v5：177 件装备、12 个关键词徽记、3 个天赋色徽记、6 个空部位剪影，打成一张图集。

画法跟怪物 v3 一样：ASCII 手画、1 像素深色外轮廓、光从左上来。
- 造型（48 种器物）按装备名字认：锤配锤、灯配灯、账簿配账簿；认不出按部位。
- 配色按关键词：同一把锤子，重击是锈铁色，血契是暗红，点金是金色。
- 主动装备（会进牌组的）画成一张小牌，中间是关键词徽记。
- 图标只管「是什么」，阶级和金色由界面的框来表示。

    python3 miner-pixel-v2/tools/gear_icons.py    # 写 miner-pixel-v2/gear-icons.png 和 ui-v5/gear-icons.js
"""
import json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(__file__))
from PIL import Image
from px import Pix, ascii_pix, OUTLINE

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))

# ---------------------------------------------------------------- 材质
# 大写 = 亮，小写 = 中，数字 = 暗。A/a/2 和 G 是关键词色，换关键词就换这几个。
BASE = {
    'M': '#a4adc0', 'm': '#737c90', '1': '#4d5466', 'W': '#eef2f8',      # 铁
    'L': '#b07d4c', 'l': '#8a5a36', '3': '#633e26',                     # 皮 / 木
    'R': '#e8dcb8', 'r': '#bba57c', '4': '#8a7656',                     # 麻绳 / 纸
    'K': '#ffd862', 'k': '#dca22a', '5': '#9c6814',                     # 金
    'S': '#8a8398', 's': '#5c566c', '6': '#3a3548',                     # 石
    'x': '#1a1420', 'X': '#2b2230',                                     # 深色内部
}
KW_RAMP = {   # 亮, 中, 暗, 发光
    'heavy':  ('#eaa660', '#cc7a3c', '#9e522a', '#ffd9a0'),
    'blood':  ('#ec5a44', '#b02a2e', '#6e1620', '#ff9a7a'),
    'blast':  ('#ffbf48', '#ec7424', '#b33a18', '#fff09a'),
    'combo':  ('#7ee0c8', '#3fae9c', '#1f6e68', '#c8fff0'),
    'bounce': ('#f08ac4', '#b84e96', '#702c62', '#ffd0ec'),
    'snipe':  ('#bfe6ff', '#5fa8f0', '#2e5cb0', '#f2fbff'),
    'lamp':   ('#ffc556', '#e88c2c', '#a8521a', '#fff2b8'),
    'anchor': ('#7c8ed6', '#4a5aa6', '#2c3570', '#c4d0ff'),
    'soul':   ('#c0a0f6', '#8060c8', '#4a2f80', '#eee2ff'),
    'gold':   ('#ffe070', '#e0a62c', '#9c6814', '#fff6c8'),
    'debt':   ('#cfe08a', '#93a656', '#55642e', '#f0f8c8'),
    'luck':   ('#9ee070', '#5aa83a', '#2e6a24', '#e0ffc0'),
    None:     ('#d8caa6', '#a89a7c', '#6e6352', '#fff4d8'),
}


GOLD_METAL = {'M': '#ffd862', 'm': '#dca22a', '1': '#9c6814', 'W': '#fff4c0'}


def keys_for(kw, gilded=False):
    a, m, d, g = KW_RAMP[kw]
    k = dict(BASE)
    k.update({'A': a, 'a': m, '2': d, 'G': g})
    if gilded:
        k.update(GOLD_METAL)
    return k


def draw(rows, kw=None, outline=True, gilded=False):
    pix = ascii_pix(rows, keys_for(kw, gilded))
    return pix.outline(OUTLINE) if outline else pix


# ---------------------------------------------------------------- 48 种器物（16×16 以内）
T = {}
T['hook'] = [
    '.....1MM1.......',
    '....M1..1M......',
    '.....1MM1.......',
    '......MW........',
    '.....aAAa.......',
    '.....2aa2.......',
    '......Mm........',
    '......Mm........',
    '......Mm........',
    '.1....Mm........',
    '1M....Mm........',
    'MM1...Mm........',
    'mMm..1Mm........',
    '.mMMMMm1........',
    '..1mmm1.........',
]
T['wedge'] = [
    '..........aA....',
    '.........aAAa...',
    '........MWMa2...',
    '.......MWMm2....',
    '......MWMm1.....',
    '.....MWMm1......',
    '....MWMm1.......',
    '...MWMm1........',
    '..MWMm1.........',
    '..MMm1..........',
    '.MMm1...........',
    '.Mm1............',
    'M1..............',
]
T['drill'] = [
    '.....aAAAa......',
    '.....a2222......',
    '......MMm.......',
    '.....MWMMm......',
    '.....1MMm1......',
    '......MWMm......',
    '......1Mm1......',
    '.......MWm......',
    '.......1m1......',
    '........Mm......',
    '........m1......',
    '........M.......',
    '........1.......',
]
T['magnet'] = [
    '...MMm....MMm...',
    '...Mm1....Mm1...',
    '...AAa....AAa...',
    '...Aa2....Aa2...',
    '...Aa2....Aa2...',
    '...Aa2....Aa2...',
    '...Aa2....Aa2...',
    '...AaA2..2aAa...',
    '....Aaa22aaA2...',
    '.....2aaaa2.....',
    '.......22.......',
    '.......G........',
    '......G.G.......',
]
T['hammer'] = [
    '...1MMMMMMMm1...',
    '..MWMMMMMMMmm1..',
    '..MMMMMMMMmmm1..',
    '..1mmmmmmmmm11..',
    '...111aAa1111...',
    '.......Al.......',
    '.......Ll.......',
    '.......Ll.......',
    '.......Ll.......',
    '.......L3.......',
    '.......Ll.......',
    '.......L3.......',
    '......aAa2......',
    '.......22.......',
]
T['whip'] = [
    '..LL3...........',
    '..Ll3...........',
    '...Ll...........',
    '...aA...rr......',
    '...Aa..r..r.....',
    '....r.r....r....',
    '....rr.....r....',
    '...........r....',
    '..........r.....',
    '.........r......',
    '........r.......',
    '.......r..M.....',
    '......r..MW1....',
    '.......rM1m.....',
    '........1.......',
]
T['rope'] = [
    '.....rRRRr......',
    '...rR4444Rr.....',
    '..rR4....4Rr....',
    '..R4.rRRr.4R....',
    '.rR.rR44Rr.Rr...',
    '.R4.R4..4R.4R...',
    '.R4.R4..4R.4R...',
    '.rR.rR44Rr.Rr...',
    '..R4.rRRr.4R....',
    '..rR4....4Rr....',
    '...rR4444Rr.....',
    '.....rRRAr......',
    '........aA......',
    '.........Mm.....',
    '.........m1.....',
]
T['chain'] = [
    '..........MMm...',
    '.........M1.Mm..',
    '.........m...m..',
    '........1Mm.Mm..',
    '.......aA.1m1...',
    '......aA2a......',
    '.....1Mma2......',
    '....Mm..1M......',
    '....m....m......',
    '....Mm..Mm......',
    '...aA1mm1.......',
    '..aA2a..........',
    '.MmMa2..........',
    'M1..1M..........',
    'Mm..mm..........',
    '.1mm1...........',
]
T['anchor'] = [
    '......MMm.......',
    '.....M1.m1......',
    '......Mm1.......',
    '...aAAAAAAa.....',
    '...2222aa222....',
    '......Mm........',
    '......Mm........',
    '......Mm........',
    '......Mm........',
    '.M....Mm....M...',
    'MMm...Mm...MMm..',
    '.Mm...Mm...m1...',
    '..Mm.MMmm.m1....',
    '...mMMmmmm1.....',
    '.....1111.......',
]
T['stake'] = [
    '.....aAAAa......',
    '....aAGGAa2.....',
    '....2aaaa22.....',
    '.....LLll3......',
    '.....Ll3l3......',
    '.....LLll3......',
    '.....Ll3l3......',
    '.....LLll3......',
    '.....1MMm1......',
    '......MMm.......',
    '......Mm1.......',
    '.......M........',
    '.......1........',
]
T['glove'] = [
    '....L.L.L.......',
    '...LlLlLlL......',
    '...LlLlLlL......',
    '...LlLlLlLL.....',
    '...LlLlLlLlL....',
    '...LLLLLLLl3l...',
    '...LLLLLLLl33...',
    '...lLLLLLll3....',
    '...llllllll3....',
    '...aAAAAAAa2....',
    '...2aaaaaa22....',
    '....AaAaAa2.....',
    '....222222......',
]
T['bracer'] = [
    '....1MMMMm1.....',
    '...MWAAAAAm1....',
    '...MAaGGaAm1....',
    '...MAaGGaAm1....',
    '...MWAAAAAm1....',
    '....1mmmmm1.....',
    '...MMMMMMMm1....',
    '...MaAAAAam1....',
    '...MWMMMMMm1....',
    '....1mmmmm1.....',
]
T['lamp'] = [
    '.....1MMm1......',
    '....M1...m......',
    '.....MMMm.......',
    '....MWMMmm......',
    '...1aAGGAa1.....',
    '...MAGGGGAm.....',
    '...MAGWGGAm.....',
    '...MAGGGGAm.....',
    '...MaAGGAam.....',
    '...1aaAAaa1.....',
    '....MMMMmm......',
    '...1mmmmmm1.....',
]
T['wick'] = [
    '.......G........',
    '......GAG.......',
    '......AGA.......',
    '.......a........',
    '.......1........',
    '.....RRRRr......',
    '.....RWRr4......',
    '.....RRRr4......',
    '.....RRRr4......',
    '.....RRRr4......',
    '.....RRRr4......',
    '....aAAAAa2.....',
    '...2aaaaaa22....',
]
T['helmet'] = [
    '......aAAa......',
    '......AGGA......',
    '.....1aAAa1.....',
    '....MWMMMMm1....',
    '...MWMMMMMMm1...',
    '...MMMMMMMMm1...',
    '...MMMMMMMmm1...',
    '..1mmmmmmmmmm1..',
    '.MMMMMMMMMMMmm1.',
    '.1111111111111..',
]
T['armor'] = [
    '...MM......Mm...',
    '..MWMm....Mmm1..',
    '..MMMMMaAMMmm1..',
    '...MMMMaAMMm1...',
    '...MWMMaAMMm1...',
    '...MMMMaAMmm1...',
    '...MMMMaAMmm1...',
    '...mMMMaAmmm1...',
    '...1mmmaAmm11...',
    '....11111111....',
]
T['boots'] = [
    '...LLLl.........',
    '...LlL3.........',
    '...LLl3.........',
    '...aAa2.........',
    '...LLl3.........',
    '...LLl33........',
    '...LLLll3l......',
    '...LLLLlll3.....',
    '..1MMMMMMMm1....',
    '..1111111111....',
]
T['shield'] = [
    '...1MMMMMMMm1...',
    '..MWAAAAAAAam1..',
    '..MAAGGAAAaam1..',
    '..MAGGAAAAaam1..',
    '..MAAAAAAaaam1..',
    '..1MAAAAaaam1...',
    '...MAAAaaaam1...',
    '....MAaaaam1....',
    '.....MAaam1.....',
    '......Mm1.......',
]
T['bottle'] = [
    '......LLl.......',
    '......LL3.......',
    '......MMm.......',
    '......MWm.......',
    '.....MW.Mm......',
    '....MWAAAam.....',
    '...MWAGGAaam....',
    '...MAGGAAaam....',
    '...MAAAAaa2m....',
    '...1Maaaa22m....',
    '....1mmmmmm.....',
]
T['jar'] = [
    '.....1MMMm1.....',
    '.....LLLLl3.....',
    '....1MMMMMm1....',
    '...MWAAAAAAam...',
    '..MWAAGGAAAaam..',
    '..MAAGGAAAaa2m..',
    '..MAAAAAAaaa2m..',
    '..MAAAAAaaa22m..',
    '..1MAaaaaa22m1..',
    '...1mmmmmmmm1...',
]
T['sack'] = [
    '......aA........',
    '.....2aA2.......',
    '......Ll........',
    '.....LLll.......',
    '....LLLlll......',
    '...LLLLLlll.....',
    '..LLLLLLLlll....',
    '..LLLLLLLll3....',
    '..LLLLLLll33....',
    '..lLLLLlll33....',
    '...lllll333.....',
]
T['cart'] = [
    '..AaA.aAa.Aa....',
    '.AaAaAaAaAa2....',
    '1LLLLLLLLLLl3...',
    '1LllllllllLl3...',
    '1LllllllllLl3...',
    '.3lllllllll3....',
    '..MMm...MMm.....',
    '.M1Xm..M1Xm.....',
    '..mm1...mm1.....',
]
T['scroll'] = [
    '..RRRRRRRRr.....',
    '.R4RRRRRRRRr....',
    '.Rr4RRRRRRRr....',
    '..4RRxxxxRRr....',
    '...RRRRRRRRr....',
    '...RRxxxxxRr....',
    '...RRRRRRRRr....',
    '...RRxxxRRRr....',
    '...RRRRRRaAr....',
    '...RRRRRRAGa....',
    '..rRRRRRRRa2r...',
    '..4rrrrrrrrr4...',
]
T['book'] = [
    '..aAAAAAAAa.....',
    '..AGAAAAAAa2....',
    '..AAAKKKAAa2....',
    '..AAAK5KAAa2....',
    '..AAAKKKAAa2....',
    '..AAAAAAAAa2....',
    '..AAAAAAAAa2....',
    '..aaaaaaaaa2....',
    '..RRRRRRRRRr....',
    '..2222222222....',
]
T['coin'] = [
    '.....1KKKk1.....',
    '...KKKKKKKkk5...',
    '..KKKk5555kkk5..',
    '..KKk5KKKKkkk5..',
    '.KKk5KAAKKk5kk5.',
    '.KKk5KAGAKk5kk5.',
    '.KKk5KAAAKk5kk5.',
    '.KKk5KKKKKk5kk5.',
    '..kKkkkkkkk5k5..',
    '..kkKk5555kk55..',
    '...5kkkkkkk55...',
    '.....55555......',
]
T['dice'] = [
    '.....rRRRr......',
    '...rRRRRRRRr....',
    '.rRRRRaARRRRRr..',
    '.4rRRRRRRRRRr4..',
    '.R44rRRRRRr444..',
    '.RAa44rRr4a2r4..',
    '.RRRR444r44r44..',
    '.RRAaR4r4r44a4..',
    '.RRRRR4r4a2r44..',
    '.RAaRR4r44r444..',
    '.4RRRR4r4r444...',
    '...44R4r444.....',
    '.....444........',
]
T['lens'] = [
    '...1MMMMm1......',
    '..MW.....m1.....',
    '.MW.GAAa..m.....',
    '.M.GAaa22.m1....',
    '.M.AaxXa2.m1....',
    '.M.Aa22a2.m1....',
    '.m..a222..m1....',
    '..m......m1.....',
    '...1mmmmMMl.....',
    '.........LLl....',
    '..........LLl...',
    '...........Ll3..',
    '............33..',
]
T['bell'] = [
    '.......MM.......',
    '......M11M......',
    '......aAAa......',
    '.....AGAAAa.....',
    '.....AGAAaa.....',
    '....AGAAAaa2....',
    '....AAAAAaa2....',
    '...AAAAAAaaa2...',
    '..1MMMMMMMMm1...',
    '......1Mm1......',
]
T['whistle'] = [
    '...............',
    '..1MMMMMMMMm1..',
    '.MWMMMMMMMMMm1.',
    '.MMMMxMMMMMMm1.',
    '.1mmmmmmmmmmm1.',
    '..1111aAa11111.',
    '......aA2......',
    '.......2.......',
    '......RRr......',
    '.....r...r.....',
]
T['fang'] = [
    '.....RRRRRr.....',
    '....RWRRRRr4....',
    '....RRRRRRr4....',
    '.....RRRRr4.....',
    '.....RRRRr4.....',
    '......RRr4......',
    '......RRr4......',
    '.......Rr.......',
    '.......r........',
    '...aA......Aa...',
    '...2aaAAAAaa2...',
]
T['crystal'] = [
    '.......G........',
    '......GAa.......',
    '.....GAAaa......',
    '....GAAAaa2.....',
    '...GAAAAaa22....',
    '...AAAAAaa22....',
    '...AAAAaaa22....',
    '....AAAaa22.....',
    '.....Aaa22......',
    '......a2........',
    '....1MMMm1......',
    '...1mmmmmm1.....',
]
T['flame'] = [
    '.......A........',
    '......AA........',
    '......AAa...A...',
    '.....AAGa..Aa...',
    '...A.AGGaa.Aa...',
    '...AaAGGGaaa2...',
    '...AAGGWGGaa2...',
    '..AAGGWWGGaa2...',
    '..AAGGGGGGaa2...',
    '...AAGGGGaa2....',
    '....aaaaaa2.....',
]
T['crown'] = [
    '..K....K....K...',
    '..KK..KKk..KK...',
    '..KKk.KKk.KKk...',
    '..KKKKKKKKKk5...',
    '..KAaKKAaKKAa...',
    '..KG2KKG2KKG2...',
    '..KKKKKKKKKk5...',
    '..k555555555....',
]
T['dynamite'] = [
    '..........G.....',
    '.........G.A....',
    '........r.......',
    '.......r........',
    '..AAAAAAa.......',
    '..AGAAAaa2......',
    '..RRRRRRR4......',
    '..AAAAAaa2......',
    '..AAAAAaa2......',
    '..RRRRRRR4......',
    '..AAAAaaa2......',
    '..2222222.......',
]
T['boomerang'] = [
    '..1MMm1.........',
    '.MWAAAAm........',
    '.MAAaaaa1.......',
    '..1Aaaa2a1......',
    '....1aa22a1.....',
    '.....1a222m.....',
    '.....maa22m.....',
    '....maAaa2m.....',
    '...mAAa22m......',
    '..mAAa22m.......',
    '.MWAa22m........',
    '.MAaa2m.........',
    '..1mm1..........',
]
T['vent'] = [
    '....G...G.......',
    '...A.A.A.A......',
    '....A...A.......',
    '..1MMMMMMMm1....',
    '..MWMMMMMMm1....',
    '..1mmmmmmmm1....',
    '...MMMMMMm1.....',
    '...MAaAaAm1.....',
    '...MMMMMMm1.....',
    '...MAaAaAm1.....',
    '..1MMMMMMMm1....',
    '..1111111111....',
]
T['catapult'] = [
    '............SS..',
    '...........SSs6.',
    '...........ss66.',
    '..........Ll....',
    '.........Ll.....',
    '........Ll......',
    '.......Ll.......',
    '......Ll........',
    '..aA.Ll..Aa.....',
    '..LLLLLLLLLl3...',
    '..1M1....1M1....',
]
T['rocks'] = [
    '......SSSs......',
    '.....SSSsss6....',
    '.....SsA6ss6....',
    '......s6666.....',
    '..SSSs...SSSs...',
    '.SSSsss.SSSss6..',
    '.SsssA6.Ssss66..',
    '..s6666..s666...',
]
T['sieve'] = [
    '..1LLLLLLLl3....',
    '.LLllllllll33...',
    '.L3xMxMxMx333...',
    '.L3MxMxMxM333...',
    '.L3xMxMxMx333...',
    '.L3MxMxMxM333...',
    '.LL3333333333...',
    '..llllllll33....',
    '....A..a..A.....',
    '...a..A..a......',
]
T['clover'] = [
    '....AA..AA......',
    '...AGAaAGAa.....',
    '...AAaaAAaa.....',
    '....aa22aa......',
    '..AAa2..2aAA....',
    '.AGAa2..2aGAa...',
    '..Aaa2..2aaa....',
    '....aa22aa......',
    '...AAaaAAaa.....',
    '...Aaa2Aaa2.....',
    '....22..22......',
    '.......l........',
    '........l.......',
]
T['amulet'] = [
    '....r......r....',
    '.....r....r.....',
    '......r..r......',
    '......1MMm1.....',
    '.....MWMMMm.....',
    '....MAAAAAam....',
    '....MAGGAaam....',
    '....MAGAAaam....',
    '....MAAAaa2m....',
    '.....MAaa2m.....',
    '......Ma2m......',
    '.......mm.......',
]
T['bug'] = [
    '...r......r.....',
    '....r....r......',
    '.....AAAAa......',
    '....AGAAaa2.....',
    '.r.AAAAAaa22.r..',
    '..rAAaAAaa22r...',
    '...AAaAAaa22....',
    '.r.AAaAAaa22.r..',
    '..r.AaAAa22.r...',
    '.....2aa22......',
]
T['knife'] = [
    '.............MW.',
    '............MWm.',
    '...........MWm1.',
    '..........MWm1..',
    '.........MWm1...',
    '........MWAa1...',
    '.......MWAa1....',
    '......MMAa1.....',
    '.....1mm11......',
    '...aA1..........',
    '..aA3...........',
    '.LL3............',
    '.l3.............',
]
T['coil'] = [
    '.......G........',
    '......G.........',
    '...1MMMMMMm1....',
    '...MaAaAaAam....',
    '...MAaAaAaAm....',
    '...MaAaAaAam....',
    '...MAaAaAaAm....',
    '...MaAaAaAam....',
    '...1mmmmmmm1....',
    '....1M1.1M1.....',
]
T['frame'] = [
    '..MMm.....MMm...',
    '..Mm1.....Mm1...',
    '..MmMm...MmM1...',
    '..Mm.Mm.Mm.M1...',
    '..Mm..MaA..M1...',
    '..Mm.Mm.Mm.M1...',
    '..MmMm...MmM1...',
    '..Mm1.....Mm1...',
    '..aA2.....aA2...',
]
T['safe'] = [
    '..1MMMMMMMMm1...',
    '..MWMMMMMMMmm...',
    '..MM1111111mm...',
    '..MM1.aAa.1mm...',
    '..MM1.AGa.1mm...',
    '..MM1.aa2.1mm...',
    '..MM1111111mm...',
    '..MMMMMMMMmmm...',
    '..1mmmmmmmmm1...',
    '...1M1...1M1....',
]
T['skull'] = [
    '....RRRRRr......',
    '...RWRRRRRr.....',
    '..RRRRRRRRr4....',
    '..RxGxRRxGx4....',
    '..RxAxRRxAx4....',
    '..RRRRxRRRr4....',
    '...RRRRRRr4.....',
    '...4R4R4R44.....',
    '....4.4.4.......',
]
T['frost'] = [
    '.......G........',
    '....A..A..A.....',
    '.....A.A.A......',
    '......AGA.......',
    '..AAAAGWGAAAA...',
    '......AGA.......',
    '.....A.A.A......',
    '....A..A..A.....',
    '.......A........',
]
T['shoulder'] = [
    '......MMMMm.....',
    '....MWMMMMMm1...',
    '...MWMMMMMMmm1..',
    '..MMMaAAAAammm1.',
    '..1mmaGAAAa2mm1.',
    '...1mmaaaa221...',
    '.....1111111....',
    '.....LLLLll.....',
    '.....Ll3Ll3.....',
]
T['drum'] = [
    '..L.........L...',
    '...L.......L....',
    '....1MMMMm1.....',
    '...MWRRRRRrm....',
    '...MRRRRRRrm....',
    '...1aAaAaAa1....',
    '...LAlAlAlA3....',
    '...LlAlAlAl3....',
    '...1aaaaaaa1....',
    '....1mmmmm1.....',
]
T['lever'] = [
    '..........aA....',
    '.........aGA....',
    '.........2a.....',
    '........Mm......',
    '.......Mm.......',
    '......Mm........',
    '.....Mm.........',
    '....Mm..........',
    '..1MMMMMm1......',
    '.MWMMMMMMm1.....',
    '.1mmmmmmmm1.....',
]
T['prism'] = [
    '.......M........',
    '......MWm.......',
    '.....GAAa.......',
    '....GAAAaa......',
    '...GAAAAaa2.....',
    '..GAAAAAaaa2....',
    '.MMMMMMMMmmm1...',
    '........G..A....',
    '.........G..A...',
]
T['tag'] = [
    '..r.............',
    '...r............',
    '....RRRRRRr.....',
    '...RWRxRRRRr....',
    '..RRRRRRRRRr4...',
    '..RRRRRRRRRRr4..',
    '..RRRAAAaRRRr4..',
    '..RRRAGAaRRr4...',
    '..RRRaaa2Rr4....',
    '..RRRRRRRr4.....',
    '..rRRRRRr4......',
    '...4444444......',
]
T['ticket'] = [
    '................',
    '.aAAAAAAAAAAAa..',
    '.AGAAAAA4AAAAa2.',
    '.AARRRRA.ARRAa2.',
    '..ARxxRA4ARRa2..',
    '..ARRRRA.ARRa2..',
    '.AARxxRA4ARRAa2.',
    '.AAAAAAA.AAAAa2.',
    '.aaaaaaa4aaaaa2.',
    '..222222.22222..',
]
T['map'] = [
    '.RRRr.RRRr.RRr..',
    '.RWRr4RRRr4RRr4.',
    '.RRRr4RAAr4RRr4.',
    '.RRA.4R.Ar4RRr4.',
    '.RRRA4RRRA4RRr4.',
    '.RRRrA.RRr4A.r4.',
    '.RRRr4AARr4RAG4.',
    '.RRRr4RRRA4RGAa.',
    '.RRRr4RRRr4RRa4.',
    '.rrrr4rrrr4rrr4.',
    '..444..444..444.',
]
T['coins'] = [
    '......1KKKk1....',
    '.....KKAAKkk5...',
    '.....kkkkkkk5...',
    '....1KKKKKKk51..',
    '....KKKAAKkkk5..',
    '..1KkkkkkKKkk1..',
    '.KKKKKKk5Kkkk5..',
    'KKKAAKkkk5kkk5..',
    'kkkkkkkkk5555...',
    'KKKKKKKkk5......',
    'kkkkkkkkk5......',
    '.5555555555.....',
]
T['fork'] = [
    '..Mm...Mm...Mm..',
    '..MW...MW...Mm..',
    '..Mm...Mm...m1..',
    '..aA...aA...a2..',
    '..aAAAAAAAAAa2..',
    '...2aaaaaaaa2...',
    '.......Ll.......',
    '.......Ll.......',
    '.......L3.......',
    '.......Ll.......',
    '.......L3.......',
    '......aAa2......',
    '.......22.......',
]
T['card'] = [
    '..aAAAAAAAAAa...',
    '.aAGAAAAAAAAa2..',
    '.aAxxxxxxxxxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxXXXXXXXxa2..',
    '.aAxxxxxxxxxa2..',
    '.aA.........a2..',
    '.aaaaaaaaaaaa2..',
    '..222222222222..',
]

# ---------------------------------------------------------------- 12 个关键词徽记（9×9 以内）
EMB = {
    'heavy': [
        '...SSS...',
        '..SSSss..',
        '.SSAsss6.',
        '.SsAAs66.',
        '.SssA666.',
        '..s6A66..',
        '...666...',
    ],
    'blood': [
        '....A....',
        '...AA....',
        '...AAa...',
        '..AGAa2..',
        '..AGAa2..',
        '..AAaa2..',
        '...a22...',
    ],
    'blast': [
        '......G..',
        '.....r.A.',
        '...1Mm...',
        '..AAAAa..',
        '.AGAAaa2.',
        '.AAAAaa2.',
        '.AAAaa22.',
        '..aa222..',
    ],
    'combo': [
        'A...A....',
        'GA..GA...',
        '.GA..GA..',
        '..AA..AA.',
        '.aA..aA..',
        'a2..a2...',
        '2...2....',
    ],
    'bounce': [
        'A.......',
        'aA...A..',
        '.aA.Aa..',
        '..aAa.aA',
        '...a...a',
    ],
    'snipe': [
        '....AA..',
        '...AG...',
        '..AGa...',
        '.AGAAAA.',
        '....AGa.',
        '...AGa..',
        '..Aa....',
        '.a......',
    ],
    'lamp': [
        '...G....',
        '..GAG...',
        '..AGA...',
        '.1MMm1..',
        '.MAGAm..',
        '.MAAam..',
        '.1mmm1..',
    ],
    'anchor': [
        '...AA...',
        '...Aa...',
        '.AAAAaa.',
        '...Aa...',
        'A..Aa..a',
        'Aa.Aa.a2',
        '.aAAaa2.',
        '..2222..',
    ],
    'soul': [
        '..AAAa..',
        '.AGAAaa.',
        '.AxAxa2.',
        '.AAAAa2.',
        '..AaAa2.',
        '..A.a.2.',
    ],
    'gold': [
        '..KKKk..',
        '.KKkkk5.',
        '.Kk5Kk5.',
        '.Kk5Kk5.',
        '.kkkkk5.',
        '..5555..',
    ],
    'debt': [
        '.RRRRr..',
        '.RxxRr..',
        '.RRRRr..',
        '.RxxxR..',
        '.RRRAa..',
        '.rrrA2..',
    ],
    'luck': [
        '.AA.AA..',
        'AGAaGAa.',
        '.aa2aa..',
        'AA2.2AA.',
        'AGa.aGa.',
        '.a2.2a..',
        '...l....',
    ],
}
# 天赋三色徽记：蛮力拳头、巧技钩羽、坚守盾
TAL = {
    'red': [
        '..AAAAA..',
        '.AGAGAGa.',
        '.AAAAAAa2',
        '.AAAAAAa2',
        '.AaAAAaa2',
        '..aaaaa2.',
        '...a2a2..',
    ],
    'blue': [
        '.....GA.',
        '....GAa.',
        '...GAa..',
        '..GAa...',
        '.MAa....',
        'M.m.....',
        'Mm1.....',
        '.1......',
    ],
    'green': [
        '.AAAAAa.',
        'AGAAAaa2',
        'AGAAAaa2',
        'AAAAAaa2',
        '.AAAaa2.',
        '..Aaa2..',
        '...a2...',
    ],
}
TAL_RAMP = {'red': '#e0583c', 'blue': '#5fb8ff', 'green': '#7bd389'}

# ---------------------------------------------------------------- 名字 → 造型（从上往下第一个匹配的算）
RULES = [
    (r'磁', 'magnet'), (r'楔', 'wedge'), (r'钻', 'drill'), (r'鞭', 'whip'), (r'棱镜', 'prism'),
    (r'冰', 'frost'), (r'虱', 'bug'), (r'刀', 'knife'), (r'线圈', 'coil'), (r'骨架', 'frame'),
    (r'保险箱', 'safe'), (r'杠杆', 'lever'), (r'节拍', 'drum'), (r'肩', 'shoulder'),
    (r'锤', 'hammer'), (r'桩', 'stake'), (r'锚|压舱', 'anchor'), (r'链|雷线|锁喉|回廊', 'chain'),
    (r'灯芯|灯丝', 'wick'), (r'灯罩|护板|反冲', 'shield'), (r'盔', 'helmet'), (r'靴', 'boots'),
    (r'甲|衣|背心', 'armor'), (r'瓶|急救', 'bottle'), (r'罐', 'jar'), (r'车', 'cart'), (r'筛', 'sieve'),
    (r'药包|引信|雷管(?!内芯)', 'dynamite'), (r'喷口', 'vent'), (r'投石', 'catapult'), (r'落石|碎石', 'rocks'),
    (r'签', 'tag'), (r'券', 'ticket'), (r'矿图|调度表', 'map'), (r'利滚利|利息', 'coins'),
    (r'兔脚|幸运', 'clover'), (r'骰|双或零|孤注', 'dice'), (r'账簿|算盘|额度', 'book'),
    (r'单|图|券|契|合同|调度表|核销|分期|签|誓约', 'scroll'),
    (r'镜|眼|瞄具', 'lens'), (r'铃', 'bell'), (r'哨|笛|号子', 'whistle'), (r'牙', 'fang'),
    (r'心|芯|共振|电池|蓄电', 'crystal'), (r'火|余烬|沸血|热浪', 'flame'), (r'冠', 'crown'),
    (r'镖|回旋|双叉|乒乓', 'boomerang'), (r'骨|魂|亡者', 'skull'), (r'灯|萤', 'lamp'),
    (r'袋', 'sack'), (r'手套|指|爪', 'glove'), (r'腕|环', 'bracer'),
    (r'金|钱|利|分红|拍卖', 'coin'), (r'绳|索', 'rope'), (r'钩', 'hook'), (r'铜丝', 'coil'),
]
# 名字认不准、或者同色撞图的，逐件指定
OVERRIDE = {
    'an_well': 'magnet', 'st_ground': 'coil', 'rc_pong': 'hook', 'rc_echo': 'fork', 'au_cap': 'hammer',
    'cr_deposit': 'safe', 'cr_card': 'ticket', 'n_double': 'coin', 'so_bag': 'sack', 'so_lure': 'bug',
    'so_lamp': 'wick', 'sa_recoil': 'glove', 'su_reso': 'coil',
}
SLOT_SHAPE = {'head': 'hook', 'rope': 'rope', 'glove': 'glove', 'lamp': 'lamp', 'pack': 'sack', 'charm': 'amulet'}


def shape_of(name, slot, gid=None):
    if gid in OVERRIDE:
        return OVERRIDE[gid]
    for pat, shape in RULES:
        if re.search(pat, name):
            return shape
    return SLOT_SHAPE.get(slot, 'amulet')


def gear_table():
    """从游戏代码里读出全部装备：id、名字、部位、关键词、主动/被动。"""
    js = r'''
      const V4 = require('./miner-build-v4.js'); const V5 = require('./miner-build-v5.js');
      console.log(JSON.stringify(Object.values(V4.GEAR).map(g => ({ id: g.id, name: g.name, kind: g.kind, slot: V5.slotOf(g.id), kw: V5.kwOf(g.id) || null, tier: g.tier }))));
    '''
    out = subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def card_icon(kw, tier=1, family=0):
    rows = T['card']
    if family:
        rows = [r.translate(str.maketrans({'A': 'L', 'a': 'l', '2': '3', 'G': 'R'})) for r in rows]
    rows = [list(r) for r in rows]
    for i in range(min(3, tier)):
        rows[11][5 + i * 2] = 'G'
    card = ascii_pix([''.join(r) for r in rows], keys_for(kw))
    emb = ascii_pix(EMB[kw or 'gold'], keys_for(kw))
    x0, y0, x1, y1 = emb.bbox()
    ew, eh = x1 - x0 + 1, y1 - y0 + 1
    card.paste(emb.outline(OUTLINE), 3 + (9 - ew) // 2 - x0 + 1, 3 + (7 - eh) // 2 - y0)
    return card.outline(OUTLINE)


GEM = ['.A.', 'AGa', '.a2']


def variant(rows, kw, gilded, i):
    """同造型同配色的第 i 件：0 原样，1 左右翻，2 嵌宝石，3 翻转再嵌宝石。"""
    fig = ascii_pix(rows, keys_for(kw, gilded))
    if i % 2:
        fig = fig.flipx()
    if i >= 2:
        x0, y0, x1, y1 = fig.bbox()
        gem = ascii_pix(GEM, keys_for(kw)).outline(OUTLINE)
        fig.paste(gem, x1 - 2, y1 - 2)
    return fig.outline(OUTLINE)


def ghost(fig):
    """空部位的剪影：一层暗色，边上一圈稍亮。"""
    body = Pix({k: '#2a2434' for k in fig.p})
    return body.outline('#4a4258')


def talent_icon(color):
    hexc = TAL_RAMP[color]
    r, g, b = int(hexc[1:3], 16), int(hexc[3:5], 16), int(hexc[5:7], 16)
    lift = lambda f: '#%02x%02x%02x' % tuple(min(255, int(v * f + (255 - v) * max(0, f - 1))) for v in (r, g, b))
    k = dict(BASE)
    k.update({'A': lift(1.0), 'a': lift(0.75), '2': lift(0.5), 'G': lift(1.45)})
    return ascii_pix(TAL[color], k).outline(OUTLINE)


def build():
    gear = gear_table()
    cells = {}
    figs = []   # (key, pix)
    seen, families = {}, {}
    for g in sorted(gear, key=lambda g: (g['tier'], g['id'])):
        g['gilded'] = g['tier'] >= 4
        if g['kind'] == 'A':
            fam = families.setdefault(g['kw'], [])
            prefix = g['id'].split('_')[0]
            if prefix not in fam:
                fam.append(prefix)
            g['shape'], g['variant'] = 'card', fam.index(prefix)
        else:
            g['shape'] = shape_of(g['name'], g['slot'] or 'charm', g['id'])
            key = (g['shape'], g['kw'], g['gilded'])
            g['variant'] = seen.get(key, 0)
            seen[key] = g['variant'] + 1
    for g in gear:
        if g['kind'] == 'A':
            fig = card_icon(g['kw'], g['tier'], g['variant'])
        else:
            fig = variant(T[g['shape']], g['kw'], g['gilded'], g['variant'])
        figs.append((g['id'], fig))
    for kw in EMB:
        figs.append((f'kw:{kw}', draw(EMB[kw], kw)))
    for c in TAL:
        figs.append((f'talent:{c}', talent_icon(c)))
    for slot, shape in SLOT_SHAPE.items():
        figs.append((f'slot:{slot}', ghost(ascii_pix(T[shape], keys_for(None)))))
    # 统一 18×18 格（徽记 11×11 格），图居中
    big, small = 18, 11
    cols = 16
    bigs = [(k, f) for k, f in figs if not k.startswith(('kw:', 'talent:'))]
    smalls = [(k, f) for k, f in figs if k.startswith(('kw:', 'talent:'))]
    rows_big = (len(bigs) + cols - 1) // cols
    small_cols = cols * big // small
    rows_small = (len(smalls) + small_cols - 1) // small_cols
    W, H = cols * big, rows_big * big + rows_small * small
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))

    def place(key, fig, cx, cy, cell):
        x0, y0, x1, y1 = fig.bbox()
        w, h = x1 - x0 + 1, y1 - y0 + 1
        if w > cell or h > cell:
            raise ValueError(f'{key} 太大：{w}×{h} > {cell}')
        ox, oy = cx + (cell - w) // 2 - x0, cy + (cell - h + 1) // 2 - y0
        sheet.alpha_composite(fig.image(W, H, ox, oy))
        cells[key] = [cx, cy, cell, cell]

    for i, (key, fig) in enumerate(bigs):
        place(key, fig, (i % cols) * big, (i // cols) * big, big)
    for i, (key, fig) in enumerate(smalls):
        place(key, fig, (i % small_cols) * small, rows_big * big + (i // small_cols) * small, small)
    sheet.save(os.path.join(ROOT, 'miner-pixel-v2', 'gear-icons.png'))
    data = {'w': W, 'h': H, 'cells': cells}
    with open(os.path.join(ROOT, 'ui-v5', 'gear-icons.js'), 'w', encoding='utf-8') as f:
        f.write('// 由 miner-pixel-v2/tools/gear_icons.py 生成：装备图标图集里每张图的位置 [x, y, 宽, 高]（美术像素）\n')
        f.write('globalThis.MinerGearIcons = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    return gear, sheet, cells


if __name__ == '__main__':
    gear, sheet, cells = build()
    from collections import Counter
    use = Counter((g['shape'], g['kw'], g['gilded'], g['variant'] if g['kind'] == 'P' else (g['variant'], g['tier'])) for g in gear)
    dup = {k: v for k, v in use.items() if v > 1}
    print(f'{len(cells)} 张图，图集 {sheet.width}×{sheet.height}；造型 {len(set(g["shape"] for g in gear))} 种；同造型同配色撞图 {sum(dup.values())} 件：{dup}')
