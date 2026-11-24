"""Build the original pixel atlases. Requires Pillow."""
import json
import random
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent
INK = '#121321'
STEEL = ('#292938', '#484c5b', '#737d86', '#aec0b9')
GOLD = ('#55333e', '#996044', '#d69555', '#ffdd88')
SKIN = ('#663f46', '#ac6854', '#da946b', '#ffc291')
CREW = {
    'ledger': ('#293746', '#386566', '#65a88b', '#b6d8a1'),
    'hammer': ('#422b38', '#813c43', '#cc624d', '#f0a36d'),
    'scout': ('#282d4c', '#4a5284', '#7a8cbc', '#a4d8db'),
    'keeper': ('#392c48', '#694966', '#aa6b84', '#e6a891'),
}
TIMES = {'idle': [220, 260, 220, 310], 'cast': [40, 55, 70, 155],
         'reel': [95, 100, 95, 110], 'hit': [35, 55, 55, 65],
         'collect': [70, 95, 100, 155], 'victory': [110, 130, 155, 230],
         'down': [80, 90, 110, 260], 'walk': [100] * 4}
# head x/y, left hand x/y, right hand x/y. Each row is an authored pose.
CAST = {
    'ledger': [(0,0,-8,3,7,3),(-1,1,-7,5,9,0),(1,1,-5,6,15,6),(0,0,-8,6,10,8)],
    'hammer': [(-3,1,-13,3,0,-3),(-4,4,-14,6,-1,-1),(3,3,-8,8,16,11),(1,1,-8,9,12,7)],
    'scout': [(2,2,-5,6,10,2),(4,3,-4,9,15,5),(5,2,-2,8,18,7),(1,1,-8,7,11,7)],
    'keeper': [(0,0,-10,2,8,-1),(-1,0,-12,-4,10,-4),(1,1,-11,1,14,7),(0,0,-9,6,10,6)],
}
GATHER = {
    'ledger': [(-1,1,0,11,8,10),(0,1,2,7,10,6),(1,3,0,5,9,8),(0,0,-8,6,8,7)],
    'hammer': [(0,3,-4,13,9,13),(-1,2,-2,6,10,7),(-1,0,-4,-1,9,0),(0,0,-9,7,9,7)],
    'scout': [(2,1,-2,8,12,11),(1,1,-1,4,7,1),(-1,1,-12,5,6,4),(0,0,-9,7,8,7)],
    'keeper': [(0,1,-5,11,12,11),(1,1,0,7,10,8),(1,1,0,4,10,5),(0,0,-8,7,8,7)],
}

def new(w, h):
    return Image.new('RGBA', (w, h))

def poly(d, points, fill, line=INK):
    d.polygon(points, fill=fill, outline=line)

def box(d, x, y, w, h, fill):
    if w > 0 and h > 0:
        d.rectangle((x, y, x + w - 1, y + h - 1), fill=fill)

def glow(d, x, y, c):
    box(d, x - 2, y, 5, 1, c)
    box(d, x, y - 2, 1, 5, c)

def bar_limb(d, start, mid, end, shade, bright, width):
    d.line((start, mid, end), fill=INK, width=width + 2)
    d.line((start, mid, end), fill=shade, width=width)
    d.line((mid, end), fill=bright, width=max(1, width - 2))

def helmet(d, key, x, y, c, lit=True):
    a,b,m,h = c
    if key == 'keeper':
        poly(d, [(x-10,y+5),(x-9,y-6),(x-5,y-12),(x+4,y-12),(x+8,y-7),
                 (x+10,y+4),(x+6,y+10),(x-6,y+10)], b)
        d.line([(x-8,y+4),(x-7,y-5),(x-4,y-9),(x+1,y-10)], fill=h, width=2)
        poly(d, [(x-5,y-4),(x+4,y-5),(x+7,y-1),(x+5,y+6),(x-4,y+6)], a)
        box(d,x-3,y-1,9,4,'#251c36')
        box(d,x-2,y,2,1,'#faaf78' if lit else '#5f4751')
        box(d,x+3,y,2,1,'#ffe6a2' if lit else '#5f4751')
        box(d,x-5,y+7,10,3,m)
        return
    widths = {'ledger': (8,8), 'hammer': (10,10), 'scout': (7,7)}
    w,hgt = widths[key]
    poly(d, [(x-w,y-4),(x-w+2,y-hgt),(x-2,y-hgt-2),(x+4,y-hgt-2),
             (x+w-1,y-hgt+2),(x+w,y),(x+w-2,y+5),(x+3,y+8),(x-4,y+7),(x-w,y+4)], SKIN[1])
    box(d,x-4,y,10,4,SKIN[2])
    box(d,x+4,y+2,3,2,SKIN[3])
    box(d,x+1,y,2,1,INK)
    if key == 'hammer':
        poly(d,[(x-10,y-1),(x-6,y+2),(x-2,y+4),(x+7,y+3),(x+7,y+7),
                (x+4,y+10),(x-5,y+10),(x-9,y+7)], GOLD[0])
        box(d,x-5,y+5,2,4,GOLD[1])
        box(d,x,y+7,4,1,GOLD[2])
        poly(d,[(x-12,y-2),(x-10,y-9),(x-6,y-12),(x+5,y-12),
                (x+9,y-8),(x+11,y-2),(x+8,y)], STEEL[2])
        box(d,x-10,y-4,20,3,GOLD[1])
        box(d,x-4,y-11,4,6,STEEL[3])
        box(d,x+4,y-8,4,4,'#fff1af' if lit else STEEL[1])
    elif key == 'scout':
        poly(d,[(x-9,y+3),(x-10,y-4),(x-7,y-9),(x-1,y-13),(x+6,y-10),
                (x+9,y-5),(x+5,y-2),(x-5,y-3),(x-5,y+6)], b)
        d.line([(x-9,y-3),(x-5,y-8),(x-1,y-11),(x+3,y-10)], fill=h)
        box(d,x-3,y-4,12,4,INK)
        box(d,x-2,y-3,4,2,'#c6fff2' if lit else a)
        box(d,x+4,y-3,3,2,'#83dbe1' if lit else a)
        box(d,x-4,y+6,10,2,m)
    else:
        poly(d,[(x-10,y-2),(x-8,y-8),(x-4,y-10),(x+3,y-10),(x+7,y-7),
                (x+8,y-4),(x+11,y-2),(x+11,y),(x-10,y)], GOLD[1])
        box(d,x-5,y-8,7,2,GOLD[2])
        box(d,x-7,y-3,16,2,GOLD[2])
        box(d,x+4,y-7,4,3,'#fff1af' if lit else GOLD[0])
        box(d,x-5,y,11,2,INK)
        box(d,x-4,y,3,1,'#fff4b9' if lit else STEEL[1])
        box(d,x+1,y,3,1,'#fff4b9' if lit else STEEL[1])
        box(d,x-3,y+5,6,2,SKIN[0])

def miner(key, state, i):
    im = new(48,48)
    d = ImageDraw.Draw(im)
    a,b,m,h = CREW[key]
    x,y = 24,23
    dx,dy,lx,ly,rx,ry = (0,[0,0,1,0][i],-9,8,9,7)
    foot = 0
    if state == 'cast':
        dx,dy,lx,ly,rx,ry = CAST[key][i]
    elif state == 'reel':
        dx,dy,lx,ly,rx,ry = [(-1,2,-9,9,11,8),(-2,0,-7,4,8,6),
                             (-1,1,-6,2,10,9),(0,2,-8,7,12,11)][i]
        if key == 'hammer':
            dx -= 1; lx -= 3; ry += 1
        if key == 'scout':
            ly -= 3; rx += 2
        if key == 'keeper':
            lx -= 2; ly -= 4
    elif state == 'hit':
        dx,dy,lx,ly,rx,ry = [(-3,0,-12,0,9,3),(-4,2,-15,4,5,5),
                             (-2,3,-11,8,7,9),(0,1,-9,8,9,8)][i]
    elif state == 'collect':
        dx,dy,lx,ly,rx,ry = GATHER[key][i]
    elif state == 'victory':
        lift = [0,5,7,5][i]
        dx,dy,lx,ly,rx,ry = (0,-lift//3,-12,5-lift,11,6-lift)
        if key == 'ledger': rx,ry = 8,1-lift
        if key == 'hammer': lx,ly = -12,-2-lift
        if key == 'scout': rx,ry = 13,-4-lift
        if key == 'keeper': lx,ly = -13,-4-lift
    elif state == 'walk':
        foot = [-3,0,3,0][i]
        dx,dy,lx,ly,rx,ry = (2,abs(foot)//2,-9+foot,7,10-foot,7)
    elif state == 'down':
        dx,dy,lx,ly,rx,ry = [(-3,3,-12,6,9,9),(-6,7,-14,10,7,13),
                             (-9,13,-15,15,5,16),(-10,13,-14,16,3,16)][i]
    tx,ty = x + dx,y + dy
    down = state == 'down' and i >= 2
    # Cast shadows, boots, backpack, jacket, arms and head are drawn in depth order.
    d.ellipse((10,40,37,45), fill='#151622')
    for j,s in enumerate((-1,1)):
        at = x+s*5 + s*foot
        jy = 38 + (1 if j == 0 and foot else 0)
        py = min(37, ty+11)
        bar_limb(d,(tx+s*4,py),(at,39),(at,jy+3),a,b,5)
        ox = at-4
        box(d,ox,jy+1,9,5,INK)
        box(d,ox+1,jy+1,7,3,STEEL[1])
        box(d,ox+4,jy+1,4,1,STEEL[2])
    shoulder = 9 if key == 'hammer' else 7
    if down: shoulder = 6
    poly(d,[(tx-10,ty+1),(tx-14,ty+3),(tx-14,ty+12),
            (tx-9,ty+14),(tx-5,ty+10),(tx-6,ty+3)], GOLD[0] if key=='ledger' else a)
    box(d,tx-12,ty+4,3,5,h)
    if key in ('scout','keeper') and not down:
        tail = (3 if state == 'cast' else abs(foot))
        poly(d,[(tx-5,ty+1),(tx-9,ty+3),(tx-16-tail,ty+9),
                (tx-13-tail,ty+11),(tx-7,ty+9)], b)
        box(d,tx-14-tail,ty+9,3,1,m)
    poly(d,[(tx-shoulder,ty+2),(tx+shoulder,ty+1),(tx+shoulder+2,ty+7),
            (tx+7,ty+15),(tx-7,ty+15),(tx-shoulder-2,ty+8)], b)
    box(d,tx-6,ty+6,12,2,m)
    box(d,tx-7,ty+12,14,3,a)
    d.line([(tx-4,ty+4),(tx+3,ty+12)],fill=GOLD[2],width=2)
    box(d,tx-1,ty+12,4,3,GOLD[2])
    box(d,tx,ty+13,2,1,GOLD[0])
    if key == 'keeper':
        box(d,tx-4,ty+4,8,7,INK)
        box(d,tx-3,ty+5,6,5,GOLD[1])
        box(d,tx-1,ty+6,2,3,'#ffe59c' if not down else GOLD[0])
    elif key == 'hammer':
        box(d,tx-6,ty+6,5,5,STEEL[1])
        box(d,tx+2,ty+6,5,5,STEEL[2])
    elif key == 'ledger':
        box(d,tx-6,ty+7,4,5,GOLD[3])
    else:
        box(d,tx+3,ty+7,4,2,h)
    for ax,ay,s in [(lx,ly,-1),(rx,ry,1)]:
        start = (tx+s*shoulder,ty+4)
        end = (x+ax,y+ay)
        mid = ((start[0]+end[0])//2+s,(start[1]+end[1])//2+2)
        bar_limb(d,start,mid,end,b,m,6 if key=='hammer' else 4)
        box(d,end[0]-2,end[1]-2,5,5,INK)
        box(d,end[0]-1,end[1]-1,3,3,STEEL[2] if key=='hammer' else SKIN[2])
    helmet(d,key,tx,ty-3,(a,b,m,h),not down)
    if state == 'hit' and i < 2:
        glow(d,x+10-i*3,y-9,'#ffce97')
        box(d,x+15,y-10,2,1,'#f07960')
    if state == 'cast':
        for j in range(3):
            if i in (1,2) and (key == 'keeper' or i == 2):
                box(d, x+rx+2+j, y+ry-5+j*2, 2, 1, GOLD[3] if j == 0 else h)
        if i == 2 and key == 'scout':
            box(d,x-10,y+1,15,1,h)
    if state == 'collect' and i == 2:
        glow(d,x+14,y+1,GOLD[3])
        box(d,x+17,y-2,1,1,GOLD[2])
    if state == 'victory' and i >= 1:
        ax,ay = (lx,ly) if key in ('keeper','hammer') else (rx,ry)
        if key == 'ledger':
            box(d,x+ax-2,y+ay-6,7,5,GOLD[2])
            box(d,x+ax-1,y+ay-6,5,2,GOLD[3])
        else:
            glow(d,x+ax,y+ay-4,h if key=='scout' else GOLD[3])
    return im

def cannon(state,i):
    im = new(24,20)
    d = ImageDraw.Draw(im)
    poly(d,[(0,8),(2,5),(7,5),(9,8),(9,13),(6,16),(2,16),(0,13)], STEEL[1])
    box(d,2,8,5,5,STEEL[2])
    box(d,3,9,3,3,GOLD[1])
    shift = [0,2,1,0][i] if state == 'recoil' else 0
    poly(d,[(4-shift,6),(8-shift,4),(15,4),(17,6),(20,6),(21,13),
            (17,14),(9-shift,16),(4-shift,14)], STEEL[1])
    box(d,7-shift,5,9,3,STEEL[2])
    box(d,7-shift,8,11,2,STEEL[0])
    box(d,9-shift,6,4,1,STEEL[3])
    box(d,9-shift,12,8,2,STEEL[2])
    poly(d,[(14,5),(18,5),(19,4),(20,5),(20,14),(18,15),(14,14)], GOLD[1])
    box(d,16,6,2,7,GOLD[2])
    box(d,16,6,2,2,GOLD[3])
    box(d,19,8,2,4,INK)
    box(d,10,10,3,1, '#99e3be' if state == 'aim' else GOLD[2])
    if state == 'load':
        box(d,7,10,2+i,1,'#9bf3dc')
        box(d,19,7,1,1,GOLD[3])
    if state == 'recoil' and i < 2:
        poly(d,[(19,9),(21,5+i),(22,8),(23,8),(22,10),
                (23,13-i),(21,12),(19,11)], GOLD[2], GOLD[2])
        box(d,20,9,3,2,GOLD[3])
    return im

def ore(key):
    im = new(24,24)
    d = ImageDraw.Draw(im)
    if key == 'tnt':
        for x,y in [(5,8),(10,6),(15,9)]:
            poly(d,[(x,y),(x+5,y-1),(x+6,y+10),(x+3,y+13),(x-1,y+11)], '#9b3c4c')
            box(d,x+1,y+1,2,10,'#e06a58')
            box(d,x+1,y,3,2,'#f7ad77')
        poly(d,[(3,13),(20,12),(21,15),(4,17)], GOLD[0])
        d.line([(13,7),(13,4),(16,2),(19,3)], fill=GOLD[2], width=2)
        glow(d,19,3,GOLD[3])
        return im
    if key == 'diamond':
        poly(d,[(3,8),(7,4),(17,4),(21,8),(12,21)], '#52b7c6')
        poly(d,[(3,8),(8,8),(12,20)], '#93eef0',None)
        poly(d,[(8,8),(16,8),(12,20)], '#c7fff5',None)
        box(d,7,5,10,2,'#f1ffff')
        box(d,16,8,4,2,'#2b6e8b')
        return im
    if key == 'bag':
        poly(d,[(8,4),(15,4),(17,3),(17,7),(14,10),(19,12),(21,17),(19,21),
                (5,21),(3,17),(6,12),(10,9),(7,6)], '#72576a')
        box(d,8,8,8,2,GOLD[2])
        poly(d,[(10,13),(12,11),(15,14),(13,16),(10,16)], GOLD[3])
        box(d,11,18,2,2,GOLD[2])
        return im
    poly(d,[(2,15),(4,10),(9,5),(16,5),(21,9),(22,16),(18,21),(7,22),(3,19)],
         '#433e51' if key != 'slag' else STEEL[1])
    poly(d,[(3,15),(8,12),(12,14),(11,20),(7,21),(4,18)], '#63505c',None)
    if key == 'common':
        poly(d,[(4,12),(7,9),(11,7),(16,8),(17,11),(13,16),(8,16)], GOLD[1])
        poly(d,[(6,12),(10,9),(15,9),(14,12),(10,14),(6,14)], GOLD[2],None)
        box(d,9,9,4,1,GOLD[3])
        box(d,15,16,4,2,GOLD[2])
        box(d,17,15,2,1,GOLD[3])
    elif key == 'slag':
        poly(d,[(6,10),(10,8),(13,10),(14,15),(10,18),(6,15)], STEEL[2])
        box(d,8,11,3,2,STEEL[0])
        box(d,16,12,3,4,'#a86a53')
        box(d,17,11,2,1,'#ed9171')
    else:
        cold = key == 'crystal'
        dark, mid, hi = ('#21516c','#55c2d3','#c5ffef') if cold else ('#4d345e','#ad76cb','#f9baf2')
        for x,y,w,h in [(4,11,5,7),(9,4,6,14),(15,9,5,9)]:
            top = y-2 if cold else y
            poly(d,[(x,y+3),(x+2,top),(x+w,y+1),(x+w,y+h-3),(x+2,y+h),(x,y+h-2)], dark)
            d.line([(x+1,y+3),(x+2,top+1),(x+w-1,y+2),(x+w-1,y+h-4)],fill=mid)
            box(d,x+2,y+2,1,max(2,h-6),hi)
        if not cold:
            box(d,9,15,6,2,'#ffcc82')
    return im

def meter(key):
    im = new(52,12)
    d = ImageDraw.Draw(im)
    is_oil = key == 'oil'
    rim = GOLD if is_oil else STEEL
    poly(d,[(0,4),(3,1),(48,1),(51,4),(51,8),(48,10),(3,10),(0,8)], rim[1])
    box(d,4,2,44,1,rim[2])
    box(d,6,4,40,4,'#171622')
    box(d,6,8,40,1,rim[0])
    for x in (3,47):
        box(d,x,4,2,3,rim[2])
        box(d,x,4,1,1,rim[3])
    return im

def fill(key):
    im = new(40,4)
    d = ImageDraw.Draw(im)
    deep, mid, high = {
        'oil': ('#914c3d','#e79b50','#fff0a1'),
        'low': ('#602741','#d75c55','#ffc090'),
        'hp': ('#5c2743','#c7515d','#ffa087'),
    }[key]
    box(d,0,0,40,4,deep)
    box(d,0,0,40,2,mid)
    for x in range(0,40,5):
        box(d,x,0,4,1,high)
        box(d,x+4,0,1,4,deep)
    return im

def icon(key):
    im = new(12,12)
    d = ImageDraw.Draw(im)
    if key == 'oil':
        poly(d,[(6,0),(10,6),(10,9),(8,11),(4,11),(2,9),(2,6)], GOLD[2])
        box(d,5,5,3,4,GOLD[3])
    elif key == 'heart':
        poly(d,[(1,3),(3,1),(6,3),(8,1),(11,3),(11,6),(6,11),(1,6)], '#d75c67')
        box(d,3,3,2,1,'#ffe0b0')
    elif key == 'target':
        poly(d,[(1,4),(3,2),(8,2),(10,4),(10,7),(8,9),(3,9),(1,7)], '#d5cbb0')
        box(d,3,4,6,4,INK)
        box(d,5,5,2,2,GOLD[3])
    elif key in ('boss','elite'):
        poly(d,[(1,2),(3,4),(5,1),(7,4),(10,2),(10,8),(8,10),(3,10),(1,8)], '#de8b9b' if key=='boss' else '#bb94df')
        box(d,4,6,3,2,GOLD[3])
    elif key == 'bolt':
        poly(d,[(2,5),(5,2),(10,0),(8,6),(10,7),(4,11),(5,7)], '#73c2db')
        box(d,5,4,3,2,'#c9ffef')
    return im

def foe(key, i):
    im = new(32,32)
    d = ImageDraw.Draw(im)
    palette = {'melee':('#563441','#a14f54','#d28360'),
               'ranged':('#293a56','#416e8d','#8bc2c7'),
               'elite':('#412d59','#775290','#c08ab5'),
               'boss':('#482a48','#8b4560','#dfa17b')}
    shade,mid,lit = palette[key]
    eye = ['#ffdb8c','#ff8b56','#fff8d5'][i]
    if key == 'ranged':
        poly(d,[(3,16),(5,10),(12,5),(20,5),(26,9),(30,16),(27,21),
                (22,22),(20,27),(12,27),(9,22),(5,21)],shade)
        poly(d,[(7,12),(13,7),(21,7),(25,11),(23,19),(18,21),(11,19)],mid)
        box(d,11,13,12,5,INK); box(d,15,14,6,3,eye); box(d,17,14,2,1,lit)
        for x in (5,24):
            box(d,x,16,3,8,lit)
            box(d,x,20,3,4,mid)
        box(d,14,24,3,5,eye)
        return im
    horns = key in ('elite','boss')
    if horns:
        poly(d,[(4,13),(2,6),(5,2),(8,7),(12,10),(18,10),(23,5),(27,1),
                (29,6),(28,13),(25,17),(6,17)], shade)
        d.line([(3,6),(5,4),(8,8),(12,11)], fill=lit,width=2)
        d.line([(20,11),(25,6),(27,4),(28,6)], fill=lit,width=2)
    for x in (2,22):
        poly(d,[(x,12),(x+6,10),(x+8,14),(x+8,24),(x+4,27),(x,24)], shade)
        box(d,x+2,15,4,5,mid)
        box(d,x+3,16,2,2,lit)
    poly(d,[(7,11),(11,7),(20,7),(25,11),(26,20),(22,24),(22,28),
            (17,30),(14,28),(9,29),(7,25),(6,19)], mid)
    poly(d,[(9,12),(13,9),(19,9),(23,12),(22,19),(18,21),(13,21),(9,18)],shade)
    box(d,10,13,12,4,INK)
    box(d,11,14,3,2,eye); box(d,18,14,3,2,eye)
    box(d,12,10,8,2,lit)
    box(d,12,23,8,3,shade)
    box(d,15,23,3,2,eye if horns else lit)
    return im

W,H = 540,330
WALLS = [
    ('#1c202c','#252635','#302936','#3e333d','#745046','#c08253'),
    ('#221923','#2f202b','#3a2932','#4c3135','#a15043','#e28851'),
    ('#161b2b','#202638','#272e44','#343750','#516788','#86abb9'),
]

def landscape(depth):
    dark,mid,rock,edge,accent,light = WALLS[depth]
    rng = random.Random(195 + depth)
    back = Image.new('RGBA',(W,H),dark)
    rear = ImageDraw.Draw(back)
    front = new(W,H)
    face = ImageDraw.Draw(front)
    # Distant gallery mouths, stepped seams and recessed masonry.
    rear.polygon([(0,0),(W,0),(W,90),(457,105),(411,88),(360,98),
                  (315,78),(259,70),(193,87),(119,89),(61,105),(0,93)],fill=mid)
    rear.polygon([(0,239),(60,226),(121,256),(205,239),(252,276),(319,258),
                  (390,274),(462,248),(540,260),(540,330),(0,330)],fill=mid)
    for x,y,span in [(100,91,68),(242,133,102),(421,92,60),(367,243,82),(147,251,66)]:
        points = [(x-span//2,y+27),(x-span//2,y+7),(x-span//3,y-6),(x-span//5,y-15),
                  (x+span//5,y-15),(x+span//3,y-6),(x+span//2,y+8),(x+span//2,y+27)]
        rear.polygon(points,fill=rock)
        rear.polygon([(px+(2 if px<x else -2),py+3) for px,py in points],fill=dark)
        rear.line([(px+(4 if px<x else -4),py+4) for px,py in points[:5]],fill=mid,width=2)
        for j in range(y+4,y+27,6):
            box(rear,x-span//2,j,4,1,edge)
        box(rear,x+6,y+12,4,1,accent)
    for _ in range(330):
        x,y=rng.randrange(W),rng.randrange(H)
        width=rng.choice([2,3,5,8,14,23])
        box(rear,x,y,width,1,rng.choice([mid,mid,rock,rock,dark]))
        if width>10:
            box(rear,x+2,y+1,width//3,1,rock)
    # Broken rock shelves on separate depth planes, with pixels of mineral oxidation.
    for ridge, color in [
        ([(0,110),(37,114),(61,102),(104,110),(145,112),(178,108),
          (215,117),(255,109),(303,114),(338,104),(392,109),(430,101),(483,112),(540,105)], rock),
        ([(0,270),(35,251),(68,253),(98,273),(142,281),(175,273),(215,277),
          (265,287),(305,275),(337,275),(381,257),(424,266),(462,246),
          (495,256),(540,247)], edge),
    ]:
        rear.line(ridge,fill=color,width=2)
        for x,y in ridge[1:-1]:
            rear.line([(x-10,y+2),(x-2,y+2),(x+2,y+5),(x+15,y+5)],fill=rock)
            box(rear,x+4,y+7,4,1,mid)
    # Recessed haul rails curve into an abandoned adit beyond the playable floor.
    track = [(0,312),(77,308),(163,304),(244,295),(325,297),(404,287),(471,272),(539,270)]
    for offset in (0,5):
        rear.line([(x,y+offset) for x,y in track], fill=rock,width=2)
    for i,(x,y) in enumerate(track[1:-1]):
        box(rear,x-4,y-2,3,11,edge)
        box(rear,x-4,y-2,3,2,accent if i%3==0 else rock)
    # Timber trusses above the lift and rock ribs at the sides.
    for y in (4,14):
        box(face,0,y,W,4,rock)
        box(face,0,y,W,1,edge)
    for x in range(55,W-16,64):
        poly(face,[(x,1),(x+5,1),(x+38,19),(x+32,19)], rock, mid)
        face.line([(x+2,2),(x+36,19)], fill=edge)
        box(face,x+30,16,3,2,accent)
    for side in (0,1):
        for y in (115,210,290):
            x=range(0,52,8)
            ribs=[(539-u if side else u,y+((u*7+y)%13)-u//4) for u in x]
            face.line(ribs,fill=edge,width=2)
            face.line([(u,v+2) for u,v in ribs],fill=rock,width=2)
    # Foreground rock buttresses and suspended rails.
    for side in (0,1):
        def sx(x):
            return W-1-x if side else x
        edge_x = [rng.randint(13,38) for _ in range(16)]
        points = [(sx(0),0)] + [(sx(x),j*22) for j,x in enumerate(edge_x)] + [(sx(0),H)]
        face.polygon(points,fill=rock)
        face.line(points[1:-1], fill=edge, width=2)
        for j in range(13):
            yy=j*27+rng.randint(0,17)
            x=edge_x[min(len(edge_x)-1,yy//22)]-3
            face.line([(sx(2),yy),(sx(12),yy+rng.randint(-4,4)),(sx(x),yy+4)],fill=mid,width=2)
        x=sx(15); ox=min(x,x+(-5 if side else 5))
        box(face,ox,0,7,H,mid)
        box(face,ox+1,0,2,H,accent)
        box(face,ox+4,0,1,H,edge)
        for y in range(48,H,64):
            box(face,ox-2,y,11,6,dark)
            box(face,ox-1,y+1,9,2,edge)
            box(face,ox+3,y+2,2,2,light)
        for y in (71,241):
            x=sx(26)
            face.line([(x,y-17),(x,y-6)], fill=edge)
            poly(face,[(x-4,y-5),(x+4,y-5),(x+5,y+4),(x+2,y+7),
                       (x-2,y+7),(x-5,y+4)],dark,edge)
            box(face,x-2,y-2,5,6,accent)
            box(face,x,y-2,2,4,light)
    for j,x in enumerate((84,185,353,450)):
        y=35+((j+depth)%3)*13
        face.line([(x,0),(x,y-7)], fill=edge)
        for yy in range(1,y-6,4): box(face,x-1,yy,3,1,accent)
        poly(face,[(x-3,y-7),(x+3,y-7),(x+4,y-2),(x+1,y),(x-1,y),(x-4,y-2)],rock,edge)
    if depth:
        for j in range(12):
            x,y=rng.randrange(38,W-42),rng.randrange(200,H)
            if depth == 1:
                rear.line([(x,y),(x+5,y+2),(x+17,y+2),(x+23,y-1)],fill=accent)
                box(rear,x+7,y+2,3,1,light)
            else:
                rear.line([(x,y),(x+3,y-5),(x+5,y+1),(x+2,y+3)],fill=accent)
                box(rear,x+3,y-4,1,2,light)
    return back,front

def deck():
    im = new(48,14)
    d=ImageDraw.Draw(im)
    box(d,0,0,48,12,'#292533')
    box(d,0,1,48,2,STEEL[1])
    box(d,0,1,48,1,STEEL[2])
    box(d,0,4,48,2,'#3d3947')
    box(d,0,10,48,2,'#171823')
    box(d,0,8,48,1,GOLD[1])
    for x in range(1,48,8):
        box(d,x,8,4,1,GOLD[2])
    for x in (5,20,28,43):
        box(d,x,4,2,2,'#ab8675')
        box(d,x,4,1,1,'#d2b7a1')
    for x in (0,24):
        box(d,x,0,1,8,STEEL[0])
    return im

def stand():
    im = new(28,16)
    d=ImageDraw.Draw(im)
    poly(d,[(0,14),(2,9),(8,8),(10,2),(13,0),(18,1),(20,4),
            (21,8),(25,9),(27,14)],STEEL[0])
    box(d,4,10,20,3,STEEL[1])
    box(d,9,8,12,3,STEEL[2])
    d.line([(10,7),(12,2),(16,1),(20,4)],fill=GOLD[2])
    box(d,14,3,4,4,GOLD[1])
    box(d,15,4,2,2,INK)
    return im

def build():
    actors = new(4*48, len(TIMES)*len(CREW)*48)
    sprites = new(192,216)
    backgrounds = new(W*2,H*3)
    manifest = {
        'version': 1, 'pixelGrid': 24, 'imageRendering':'pixelated',
        'atlases': {'miners':'miners.png','objects':'objects.png','mine':'mine.png'},
        'miners':{}, 'launcher':{}, 'ores':{}, 'meters':{}, 'icons':{}, 'guards':{}, 'backgrounds':[]
    }
    def place(page, atlas, im, x, y):
        page.paste(im,(x,y))
        return {'atlas':atlas,'rect':[x,y,im.width,im.height]}
    for nth,key in enumerate(CREW):
        states = {}
        for row,(state,durations) in enumerate(TIMES.items()):
            frames=[place(actors,'miners',miner(key,state,i),i*48,(nth*len(TIMES)+row)*48)
                    for i in range(4)]
            states[state]={'frames':frames,'frameMs':durations,'loop':state in ('idle','reel','walk'),
                           'anchor':[24,26]}
        manifest['miners'][key]=states
    for row,state in enumerate(('idle','aim','recoil','load')):
        count = 1 if row < 2 else 4
        frames=[place(sprites,'objects',cannon(state,i),i*24,row*20) for i in range(count)]
        manifest['launcher'][state]={'frames':frames,'frameMs':[45,55,60,90][:count],
                                     'loop':state=='load','origin':[0,10],'muzzle':[20,10]}
    for i,key in enumerate(('common','tnt','crystal','abyss','slag','diamond','bag')):
        manifest['ores'][key]=place(sprites,'objects',ore(key),i*24,80)
    for i,key in enumerate(('oil','hp')):
        manifest['meters'][key]={'frame':place(sprites,'objects',meter(key),i*52,104),
                                 'fillInset':[6,4,40,4],'fill':{}}
    for i,key in enumerate(('oil','low','hp')):
        dest=manifest['meters']['hp' if key=='hp' else 'oil']['fill']
        dest[key]=place(sprites,'objects',fill(key),i*40,117)
    for i,key in enumerate(('oil','heart','target','boss','elite','bolt')):
        manifest['icons'][key]=place(sprites,'objects',icon(key),i*12,124)
    manifest['deck']=place(sprites,'objects',deck(),80,124)
    manifest['stand']=place(sprites,'objects',stand(),128,124)
    for row,key in enumerate(('melee','ranged','elite','boss')):
        for col,state in enumerate(('idle','windup','hit')):
            x,y = (row%2)*96+col*32, 148+(row//2)*32
            manifest['guards'].setdefault(key,{})[state]=place(sprites,'objects',foe(key,col),x,y)
    for depth in range(3):
        back,front=landscape(depth)
        manifest['backgrounds'].append({
            'back':place(backgrounds,'mine',back,0,depth*H),
            'front':place(backgrounds,'mine',front,W,depth*H)
        })
    for key,im in [('miners',actors),('objects',sprites),('mine',backgrounds)]:
        im.save(OUT/manifest['atlases'][key],optimize=True)
    (OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')

if __name__ == '__main__':
    build()
