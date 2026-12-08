"""四名矿工的战斗小人：48×48 一格，锚点 (24, 26)，战斗里 2 倍显示。

每个人由分层部件拼成（后背道具 → 腿 → 身子 → 后手 → 头 → 前手 → 手持道具），
部件全是手画的 ASCII 像素。动作帧只换部件和挪位置，所以每帧都是同一个人。
"""
from px import Pix, ascii_pix, RAMPS, OUTLINE, ramp

CELL = 48
ANCHOR = (24, 26)


def keys_for(c):
    """把通用部件字符映射到某个角色的颜色。"""
    R = RAMPS
    k = {
        'o': OUTLINE, 'W': '#fff7e0', 'e': '#1a1420', 'E': '#fff7e0',
        'K': R['skin'][3], 'k': R['skin'][2], 'q': R['skin'][1], 'm': R['skin'][0],
    }
    for letter, (name, hi) in c['mats'].items():
        rp = R[name]
        light, mid, dark = rp[min(len(rp) - 1, hi)], rp[hi - 1], rp[max(0, hi - 2)]
        digit = c['digits'][letter]
        k[letter.upper()] = light
        k[letter.lower()] = mid
        k[digit] = dark
    k.update(c.get('extra', {}))
    return k


# ---------------------------------------------------------------- 通用腿（D 裤子 F 靴子）
LEGS = {
    'stand': (17, 37, [
        '.DDddddddddd4.',
        '.Dddd4..Ddd44.',
        '.Dddd4..Ddd44.',
        '.dddd4..ddd44.',
        '.FFff5..FFff5.',
        'FFfff5..FFfff5',
        'ffff55..ffff55',
    ]),
    'stepA': (17, 37, [
        '.DDddddddddd4.',
        '.Dddd4..Ddd44.',
        'Dddd4...Ddd44.',
        'FFf5....ddd44.',
        'FFff5...FFff5.',
        'fff55...FFfff5',
        '........ffff55',
    ]),
    'stepB': (17, 37, [
        '.DDddddddddd4.',
        '.Dddd4..Ddd44.',
        '.Dddd4...Ddd44',
        '.dddd4....FFf5',
        '.FFff5...FFff5',
        'FFfff5...fff55',
        'ffff55........',
    ]),
    'crouch': (16, 38, [
        '..DDddddddddd4..',
        '.Dddd44..Dddd44.',
        'FFdd44....Ddd44F',
        'FFff55....FFfff5',
        'ffff55....ffff55',
        '................',
    ]),
    'kneel': (16, 39, [
        '..DDddddddddd4..',
        'DDdddd444ddddd44',
        'dddd4444Fffff555',
        'FFfff555ffff5555',
        '................',
    ]),
}

# ---------------------------------------------------------------- 通用手臂（C 袖子 K 手）
# 每种姿势给出 左手, 右手：(ox, oy, rows)。坐标是格子里的绝对位置。
ARMS = {
    'idle': ((14, 27, [
        '.CC.',
        'CCc.',
        'Cc3.',
        'Cc3.',
        'cc3.',
        '.cc3',
        '..Kk',
        '..kq',
    ]), (30, 27, [
        '.CC.',
        '.Cc3',
        '.Cc3',
        '.Cc3',
        '.cc3',
        'Cc3.',
        'Kk..',
        'kq..',
    ])),
    'idle2': ((14, 28, [
        '.CC.',
        'CCc.',
        'Cc3.',
        'Cc3.',
        'cc3.',
        '.cc3',
        '..Kk',
        '..kq',
    ]), (30, 28, [
        '.CC.',
        '.Cc3',
        '.Cc3',
        '.Cc3',
        '.cc3',
        'Cc3.',
        'Kk..',
        'kq..',
    ])),
    'brace': ((15, 27, [   # 两手往前收在肚子前，扶着发射筒
        'CC...',
        'Cc3..',
        'Cc33.',
        '.cc3.',
        '..CcK',
        '...Kk',
    ]), (28, 27, [
        '...CC',
        '..Cc3',
        '.Cc33',
        '.cc3.',
        'KCc..',
        'kK...',
    ])),
    'pull': ((13, 26, [   # 收绳：两手往上往后拽
        '.Kk.',
        '.kq.',
        '.Cc.',
        'CCc.',
        'Cc3.',
        'Cc3.',
        '.c3.',
    ]), (31, 29, [
        '.CC.',
        '.Cc3',
        '.Cc3',
        '.cc3',
        'Cc3.',
        'Kk..',
        'kq..',
    ])),
    'pull2': ((14, 29, [
        '.CC.',
        'CCc.',
        'Cc3.',
        'cc3.',
        '.Cc3',
        '..Kk',
        '..kq',
    ]), (31, 26, [
        '.Kk.',
        '.kq.',
        '.Cc.',
        '.CCc',
        '.Cc3',
        '.Cc3',
        '.c3.',
    ])),
    'up': ((13, 20, [    # 双手举过头（收矿、胜利）
        '.Kk.',
        '.kq.',
        '.Cc.',
        '.Cc.',
        'CCc.',
        'Cc3.',
        'Cc3.',
        'Cc3.',
        '.c3.',
    ]), (31, 20, [
        '.Kk.',
        '.kq.',
        '.Cc.',
        '.Cc.',
        '.CCc',
        '.Cc3',
        '.Cc3',
        '.Cc3',
        '.c3.',
    ])),
    'cheer': ((14, 27, [  # 一手叉腰一手举
        '.CC.',
        'CCc.',
        'Cc3.',
        'Cc33',
        '.cKk',
        '..kq',
    ]), (31, 18, [
        '.Kk.',
        '.kq.',
        '.Cc.',
        '.Cc.',
        '.Cc.',
        '.CCc',
        '.Cc3',
        '.Cc3',
        '.Cc3',
        '.c3.',
    ])),
    'flail': ((12, 25, [  # 受击：两手甩开
        'Kk...',
        'kqC..',
        '.CCc.',
        '..Cc3',
        '...c3',
    ]), (31, 25, [
        '...kK',
        '..Cqk',
        '.Ccc.',
        'Cc3..',
        'c3...',
    ])),
    'swingA': ((14, 27, [  # 走路摆臂
        '.CC.',
        'CCc.',
        'Cc3.',
        'cc3.',
        'Kk..',
        'kq..',
    ]), (30, 27, [
        '.CC.',
        '.Cc3',
        '.Cc3',
        '.Cc3',
        '.cc3',
        '..Kk',
        '..kq',
    ])),
    'swingB': ((14, 27, [
        '.CC.',
        'CCc.',
        'Cc3.',
        'Cc3.',
        'cc3.',
        'Kk..',
        'kq..',
    ]), (30, 27, [
        '.CC.',
        '.Cc3',
        '.Cc3',
        '.cc3',
        '..Kk',
        '..kq',
    ])),
}

# ---------------------------------------------------------------- 四个人
CHARS = {}

# 账本：宽檐探险帽、单片镜、橄榄背心、斜挎书包
CHARS['ledger'] = dict(
    mats={'a': ('tan', 4), 'b': ('olive', 3), 'c': ('cream', 3), 'd': ('leather', 3), 'f': ('leather', 2),
          'g': ('gold', 3), 'h': ('tan', 3), 'l': ('leather', 4)},
    digits={'a': '1', 'b': '2', 'c': '3', 'd': '4', 'f': '5', 'g': '6', 'h': '7', 'l': '8'},
    head=(13, 10, [
        '.........AAAA.........',
        '.......AAaaaaaa.......',
        '......Aaaaaaaaaa1.....',
        '......aaaaaaaaaa1.....',
        '......llllllllll8.....',
        '..AAAAaaaaaaaaaaaaa1..',
        '.Aaaaaaaaaaaaaaaaaaa1.',
        '..11hhhhhhhhhhhhhh11..',
        '.....HhKKKKKKKKhh.....',
        '.....hKKKKKKKgGgh.....',
        '.....KKeKKKKgeKgK.....',
        '.....KKeKKKKgeKgk.....',
        '.....kKKKKKKKggKk.....',
        '......kKKKmmKKKk......',
        '.......qkkkkkkq.......',
    ]),
    blink={10: '.....KKqKKKKgqKgK.....', 11: '.....KKqKKKKgqKgk.....'},
    hurt={10: '.....KeKeKKKgeKgK.....', 11: '.....KKeKKKKeKegk.....', 13: '......kKKmmmmKKk......'},
    torso=(16, 26, [
        '....CCcccc3.....',
        '.BBBbCCcc3bbb2..',
        '.BbbbbCc3bbbb2..',
        '.BbbbbLlCbbbb2..',
        '.BbbbbbLlcbbb2..',
        '.Bbbbbb3LlCbb2..',
        '.Bbbbbb3cLlbb2..',
        '.BbbbbbCc3Llb2..',
        '.LLlllllllllll8.',
        '.Bbbbb2GG2bbbb2.',
        '..bbbb2..2bbb2..',
    ]),
    back=((31, 30, [   # 书包贴在右胯
        'LLl8',
        'Lll8',
        'GGg6',
        'Lll8',
        'll88',
    ]), True),
    prop=None,
)

# 重锤：铁盔带矿灯、黑胡子、红背心、肩扛大锤
CHARS['hammer'] = dict(
    mats={'a': ('iron', 4), 'b': ('crimson', 3), 'c': ('iron', 3), 'd': ('beard', 3), 'f': ('iron', 2),
          'g': ('amber', 4), 'h': ('beard', 3), 'l': ('leather', 4)},
    digits={'a': '1', 'b': '2', 'c': '3', 'd': '4', 'f': '5', 'g': '6', 'h': '7', 'l': '8'},
    head=(14, 10, [
        '........gGGg........',
        '......aAgGGgAa......',
        '.....AAagggga11.....',
        '....AAaaaaaaaaa1....',
        '....Aaaaaaaaaaa1....',
        '...AAaaaaaaaaaaa1...',
        '..11111111111111111.',
        '....hKKKKKKKKKKh....',
        '....HKeKKKKKKeKh....',
        '....hKeKKKKKKeKh....',
        '...HHhKKKqqKKKhhh...',
        '...HhhhhhmmhhhhhH...',
        '...Hhhhhhhhhhhhhh...',
        '....hhhhhhhhhhh7....',
        '.....h77hhhh777.....',
        '.......7hhhh7.......',
    ]),
    blink={8: '....HKqKKKKKKqKh....', 9: '....hKqKKKKKKqKh....'},
    hurt={8: '....HeKeKKKKeKeh....', 9: '....hKeKKKKKKeKh....'},
    torso=(15, 26, [
        '......hhhh........',
        '.CCCBBhhhhBBBCcc3.',
        'CCccBBbhhbbBBcc33.',
        'Cccc2Bbbbbbb2cc33.',
        'Cccc2BbbGbbb2ccc3.',
        '.ccc2Bbbbbbb2cc3..',
        '..cc2BbbGbbb2c3...',
        '....2Bbbbbbb2.....',
        '..LLLLlllgGlll88..',
        '...Bbbbb22bbbb2...',
        '...bbbb2..2bbb2...',
    ]),
    back=((7, 8, [     # 大锤：从左肩后斜出来的锤头
        '.AAAAAAa1....',
        'AAaaaaaaa1...',
        'Aa1aaaa1a1...',
        'Aaaaaaaaa1...',
        '.a1111111....',
        '...ll8.......',
        '....ll8......',
        '.....ll8.....',
        '......ll8....',
        '.......ll8...',
        '........ll8..',
        '.........ll8.',
    ]), False),
    prop=None,
    wide=True,
)

# 猎脉：深蓝兜帽、额上护目镜、青色围巾、腰挂绳圈
CHARS['scout'] = dict(
    mats={'a': ('navy', 4), 'b': ('navy', 3), 'c': ('navy', 3), 'd': ('navy', 2), 'f': ('leather', 3),
          'g': ('gold', 3), 'h': ('beard', 3), 'l': ('teal', 4), 't': ('leather', 4)},
    digits={'a': '1', 'b': '2', 'c': '3', 'd': '4', 'f': '5', 'g': '6', 'h': '7', 'l': '8', 't': '9'},
    head=(15, 8, [
        '........AA........',
        '.......AAa1.......',
        '......AAaaa1......',
        '.....AAaaaaa1.....',
        '....AAaaaaaaa1....',
        '...AAaaaaaaaaa1...',
        '..AAaaaaaaaaaaa1..',
        '..AaaGGgaaGGgaa1..',
        '..A66Wlg66Wlg661..',
        '..Aah666hh666ha1..',
        '..AahKKKKKKKKha1..',
        '..AaKKeKKKKeKKa1..',
        '..AaKKeKKKKeKKa1..',
        '..aakKKKKKKKKka1..',
        '..1aakKKmmKKka11..',
        '...11akkkkkka1....',
        '....LLLLLLLLl.....',
    ]),
    blink={11: '..AaKKKKKKKKKKa1..', 12: '..AaKKqKKKKqKKa1..'},
    hurt={11: '..AaKeKeKKeKeKa1..', 12: '..AaKKeKKKKeKKa1..'},
    torso=(16, 25, [
        '..LLLllllllll8..',
        '.LLlllllllllll8.',
        '.BBbLlbbbbbbbb2.',
        '.Bbbbl8bbbbbbb2.',
        '.Bbbbbl8bbbbbb2.',
        '.Bbbbbbbbbbbbb2.',
        '.Bbbbbbbbbbbbb2.',
        '.Bbbbbbbbbbbbb2.',
        '.Bbbbbbbbbbbbb2.',
        '.TTttttgGtttt99.',
        '.Bbbbb2..2bbbb2.',
        '..bbb2....2bb2..',
    ]),
    back=((30, 31, [    # 腰上的绳圈
        '.TTt.',
        'Tt.t9',
        'T...9',
        'Tt.t9',
        '.t99.',
    ]), True),
    prop=None,
    scarf=True,
)

# 炉心：酱紫长袍兜帽、阴影里的脸和灰胡子、手捧矿灯
CHARS['keeper'] = dict(
    mats={'a': ('plum', 4), 'b': ('plum', 3), 'c': ('plum', 3), 'd': ('plum', 2), 'f': ('leather', 2),
          'g': ('amber', 4), 'h': ('gray', 3), 'l': ('leather', 4), 'y': ('amber', 3)},
    digits={'a': '1', 'b': '2', 'c': '3', 'd': '4', 'f': '5', 'g': '6', 'h': '7', 'l': '8', 'y': '9'},
    head=(15, 8, [
        '........AA........',
        '.......AAa1.......',
        '......AAaaa1......',
        '.....AAaaaaa1.....',
        '....AAaaaaaaa1....',
        '...AAaaaaaaaaa1...',
        '..AAaa11111111a1..',
        '..Aaa1oooooooo1a1.',
        '..Aaa1oooooooo1a1.',
        '..Aaa1oYooooYo1a1.',
        '..Aaa1oqkKKkqo1a1.',
        '..Aaa1ohHHHHho1a1.',
        '..Aaa1ohhhhhho1a1.',
        '..Aaa11ohhhho11a1.',
        '..Aaaa11o77o11aa1.',
        '...1aaaa1111aaa1..',
    ]),
    blink={9: '..Aaa1oooooooo1a1.'},
    hurt={9: '..Aaa1oyooooyo1a1.', 10: '..Aaa1oqqkkqqo1a1.'},
    idle_arms='brace',
    torso=(15, 23, [
        '...1BBbbbbbbB1....',
        '..BBbbbbbbbbbb2...',
        '..Bbbbbbbbbbbbb2..',
        '.BBbbbbb2bbbbbb2..',
        '.Bbbbbbb2bbbbbb2..',
        '.Bbbbbbb2bbbbbb2..',
        '.Bbbbbbb2bbbbbbb2.',
        'BBbbbbbb2bbbbbbb2.',
        'BbbbLLLLlllll8bb2.',
        'Bbbbbbbb2bbbbbbb2.',
        'Bbbbbbbb2bbbbbbb22',
        'Bbbbbbbb2bbbbbbb22',
        'Bbbbbbbb2bbbbbbb22',
        'Bbbbbbbb2bbbbbbb22',
        'Bbbbbbbb2bbbbbbb22',
        'bbbbbbb22bbbbbbb22',
        '.bb222222222222222',
        '..FFf5......FFf5..',
        '.FFff5......FFff5.',
    ]),
    back=None,
    prop=(19, 31, [      # 捧在胸前的灯
        '....gg....',
        '...g..g...',
        '..LLLLLL8.',
        '..lGYYGl8.',
        '..lYWWYl8.',
        '..lYWWYl8.',
        '..lGYYGl8.',
        '..LLllll8.',
        '....88....',
    ]),
    robe=True,
)


# 钻头：黄色安全帽带头灯、圆护目镜、灰面巾、锈橙背带工装，背后斜背一把螺旋钻
def _auger():
    """斜背的螺旋钻：钻尖朝右上，越往下越粗，亮暗斜纹交替像螺纹；底下是钻机机身。"""
    W = 15
    rows = []
    for r in range(11):
        row = ['.'] * W
        thick = 1 if r == 0 else 2 if r < 3 else 3 if r < 7 else 4
        x = 13 - r
        for i in range(thick):
            xx = x + i - (thick - 1) // 2
            if 0 <= xx < W:
                stripe = (r + i) % 3
                row[xx] = 'W' if r == 0 else ('T', 't', '9')[stripe]
        rows.append(''.join(row))
    rows += [
        '.LLLLl8........',
        'LLyYYl8........',
        'Llyyll8........',
        'Lllll88........',
        '.l8888.........',
    ]
    return rows


CHARS['drill'] = dict(
    mats={'a': ('gold', 3), 'b': ('rust', 3), 'c': ('rust', 3), 'd': ('rust', 2), 'f': ('leather', 2),
          'g': ('cyan', 3), 'h': ('gray', 2), 'l': ('iron', 3), 't': ('iron', 5), 'y': ('amber', 3)},
    digits={'a': '1', 'b': '2', 'c': '3', 'd': '4', 'f': '5', 'g': '6', 'h': '7', 'l': '8', 't': '9', 'y': '0'},
    head=(15, 8, [
        '.......AAAA.......',
        '.....AAaWWaa1.....',
        '....AAaaWWaaa1....',
        '....Aaaaaaaaaa1...',
        '...Aaaaaaaaaaaa1..',
        '.AAaaaaaaaaaaaaa1.',
        '..1111111111111...',
        '...8LLLLLLLLLL8...',
        '...LGGgLKKLGGgL...',
        '...LGWgLKKLGWgL...',
        '...8LLLKKKKLLL8...',
        '....KKKKKKKKKKk...',
        '....HhhhhhhhhhH...',
        '....hhhhhhhhhh7...',
        '.....h7hhhhh77....',
        '.......7777.......',
    ]),
    blink={9: '...LGggLKKLGggL...'},
    hurt={8: '...LgGgLKKLgGgL...', 9: '...LGgGLKKLGgGL...', 13: '....hh7hhhh7hh7...'},
    torso=(16, 26, [
        '...CCcccccc3....',
        '.BBBLbbbbbLbb2..',
        '.BbbLbbbbbLbb2..',
        '.BbbLBBBBbLbb2..',
        '.BbbLBbbb2Lbb2..',
        '.BbbLB2222Lbb2..',
        '.Bbbbbbbbbbbb2..',
        '.Bbbbbbbbbbbb2..',
        '.LLllllyYllll8..',
        '.Bbbbb2..2bbb2..',
        '..bbbb2..2bbb2..',
    ]),
    back=((28, 4, _auger()), False),
    prop=None,
)


# ---------------------------------------------------------------- 拼装
def part(rows_def, keymap, dx=0, dy=0, patch=None):
    ox, oy, rows = rows_def
    rows = list(rows)
    if patch:
        for i, r in patch.items():
            rows[i] = r
    return ascii_pix(rows, keymap, ox + dx, oy + dy)


def arms_pix(cid, pose, keymap, dx=0, dy=0):
    left, right = ARMS[pose]
    c = CHARS[cid]
    l = part(left, keymap, dx, dy)
    r = part(right, keymap, dx, dy)
    if c.get('wide'):   # 重锤肩膀更宽
        l = l.shifted(-1, 0)
        r = r.shifted(1, 0)
    return l, r


def shadow(fig, y=45):
    xs = [x for (x, yy) in fig.p if yy >= 40]
    if not xs:
        xs = [18, 30]
    x0, x1 = min(xs) + 1, max(xs) - 1
    sh = Pix()
    for x in range(x0, x1 + 1):
        sh.set(x, y, (20, 15, 24, 120))
        if x0 + 1 < x < x1 - 1:
            sh.set(x, y + 1, (20, 15, 24, 70))
    return sh


def compose(cid, *, legs='stand', arms='idle', body_dy=0, head_dy=0, dx=0, face=None,
            arms_dy=None, prop_dy=None, extra=None, outline=True, legs_dx=0, lean=0):
    c = CHARS[cid]
    km = keys_for(c)
    fig = Pix()
    bdy = body_dy
    ady = bdy if arms_dy is None else arms_dy
    # 背后道具
    if c.get('back') and not c['back'][1]:
        fig.paste(part(c['back'][0], km, dx + lean, bdy + head_dy))
    # 腿
    if not c.get('robe'):
        fig.paste(part(LEGS[legs], km, dx + legs_dx, 0))
    # 身子
    torso_patch = None
    fig.paste(part(c['torso'], km, dx + lean, bdy), )
    if c.get('back') and c['back'][1]:
        fig.paste(part(c['back'][0], km, dx + lean, bdy))
    l, r = arms_pix(cid, arms, km, dx + lean, ady)
    # 头
    patch = None
    if face == 'blink':
        patch = c.get('blink')
    elif face == 'hurt':
        patch = c.get('hurt')
    head = part(c['head'], km, dx + lean, bdy + head_dy, patch)
    if outline:
        # 手臂描在身子上（内描线），头整体压住身子
        fig = fig.outline()
        l = l.outline()
        r = r.outline()
        head = head.outline()
    fig.paste(l)
    fig.paste(r)
    fig.paste(head)
    if c.get('prop'):
        pdy = ady if prop_dy is None else prop_dy
        fig.paste(part(c['prop'], km, dx + lean, pdy).outline())
    if extra:
        fig.paste(extra)
    return fig


def with_shadow(fig, y=45):
    out = shadow(fig, y)
    out.paste(fig)
    return out


# ---------------------------------------------------------------- 动作帧
def sparkle(x, y, c='#fff0b0', c2='#dca22a'):
    p = Pix()
    p.set(x, y, c)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        p.set(x + dx, y + dy, c2)
    return p


def lying(cid):
    """倒地：整个人无损旋转 90 度躺平，头朝左。"""
    fig = compose(cid, face='blink', arms='idle')
    rot = fig.rot90(cw=False)
    x0, y0, x1, y1 = rot.bbox()
    # 让身体底边落在 y=45，水平居中在 24
    return rot.shifted(24 - (x0 + x1 + 1) // 2, 45 - y1)


def lighten(fig, amt=0.55):
    out = Pix()
    for k, c in fig.p.items():
        if isinstance(c, str):
            r, g, b = int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
            r, g, b = (int(v + (255 - v) * amt) for v in (r, g, b))
            out.p[k] = '#%02x%02x%02x' % (r, g, b)
        else:
            out.p[k] = c
    return out


def dim(fig, amt=0.35):
    out = Pix()
    for k, c in fig.p.items():
        if isinstance(c, str):
            r, g, b = int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
            gray = (r + g + b) / 3
            r, g, b = (int((v * (1 - amt) + gray * amt) * 0.8) for v in (r, g, b))
            out.p[k] = '#%02x%02x%02x' % (r, g, b)
        else:
            out.p[k] = c
    return out


def jumped(fig, dy):
    return fig.shifted(0, -dy)


STATES = ['idle', 'cast', 'reel', 'hit', 'collect', 'victory', 'down', 'walk']
FRAME_MS = {
    'idle': ([220, 260, 220, 310], True),
    'cast': ([40, 55, 70, 155], False),
    'reel': ([95, 100, 95, 110], True),
    'hit': ([35, 55, 55, 65], False),
    'collect': ([70, 95, 100, 155], False),
    'victory': ([110, 130, 155, 230], False),
    'down': ([80, 90, 110, 260], False),
    'walk': ([100, 100, 100, 100], True),
}


def frames(cid):
    c = CHARS[cid]
    base_arms = c.get('idle_arms', 'idle')
    C = lambda **kw: compose(cid, **kw)
    S = with_shadow
    out = {}
    out['idle'] = [S(C(arms=base_arms)), S(C(arms=base_arms, body_dy=1)),
                   S(C(arms=base_arms)), S(C(arms=base_arms, face='blink'))]
    out['cast'] = [S(C(arms='brace', body_dy=-1)), S(C(arms='brace', body_dy=1)),
                   S(C(arms='brace', body_dy=0, legs='crouch' if not c.get('robe') else 'stand')),
                   S(C(arms='brace'))]
    out['reel'] = [S(C(arms='pull', body_dy=0)), S(C(arms='pull2', body_dy=1)),
                   S(C(arms='pull', body_dy=1)), S(C(arms='pull2', body_dy=0))]
    hurt = C(arms='flail', face='hurt', body_dy=-1)
    out['hit'] = [S(lighten(hurt, 0.4)), S(C(arms='flail', face='hurt', dx=-1)),
                  S(C(arms='flail', face='hurt', body_dy=1)), S(C(arms=base_arms, face='hurt'))]
    gl = sparkle(14, 18)
    gr = sparkle(34, 17)
    out['collect'] = [S(C(arms='brace', body_dy=1)), S(C(arms='up')),
                      S(C(arms='up', extra=gl.copy().paste(gr))), S(C(arms=base_arms))]
    cheer = C(arms='cheer')
    out['victory'] = [S(C(arms=base_arms)), S(jumped(cheer, 2)),
                      S(jumped(C(arms='cheer', extra=sparkle(36, 15)), 3)), S(cheer)]
    lie = lying(cid)
    out['down'] = [S(C(arms='flail', face='hurt', legs='crouch', body_dy=1)),
                   S(C(arms=base_arms, face='blink', legs='kneel', body_dy=3, head_dy=1)),
                   S(lie), S(dim(lie))]
    out['walk'] = [S(C(legs='stepA', arms='swingA')), S(C(legs='stand', arms='idle', body_dy=1)),
                   S(C(legs='stepB', arms='swingB')), S(C(legs='stand', arms='idle', body_dy=1))]
    if c.get('robe'):
        out['walk'] = [S(C(arms='brace', dx=0)), S(C(arms='brace', body_dy=1)),
                       S(C(arms='brace', dx=0)), S(C(arms='brace', body_dy=1))]
    return out
