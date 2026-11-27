"""Buying a card in the shop: under build v4 the shop sells gear only, and a 主动 (kind 'A') gear item is
the way to buy a card — confirming it adds that card to the deck. This walks the real entry:
map -> tap the shop node -> enterNode -> openShop (natural rollShop stock, no injected items) ->
tap the 主动 item -> 取消 / tap outside / Esc keep gold, stock and deck -> 确认 takes the gold, marks it
sold and adds the card -> the deck bag (shop 牌组 button) lists the new card.

The only fixtures: the run starts at the shop's predecessor on the route (so the shop node is
tappable on the map) and team gold is topped up so the item is affordable without credit.
Seeds are scanned with the game's own shop roll until the first shop holds a 主动 item.

usage: python3 tools/ui/shop-card-check.py <base-url> [out-dir] [viewport ...]   viewport like 390x844@3t
Prints one line per check and SHOP CARD CHECK ALL OK / FAILED.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip('/')
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shop-card-check'
VIEWS = sys.argv[3:] or ['390x844@3t', '844x390@3t', '1536x730@1.25', '1920x1080t']
os.makedirs(OUT, exist_ok=True)
results = []


def check(view, name, ok, detail=''):
    results.append((view, name, bool(ok)))
    print(f"{'OK  ' if ok else 'FAIL'} {view} {name} {detail}")


def parse(view):
    touch = view.endswith('t')
    v = view[:-1] if touch else view
    size, _, dpr = v.partition('@')
    w, h = map(int, size.split('x'))
    return w, h, float(dpr or 1), touch


# 用游戏自己的进店掷货公式预判：本章第一家商店有没有主动装备
PREDICT = """() => { const p = getOccupiedPlayers()[0];
  const shops = chapter.route.filter(n => n.type === 'shop');
  for (const node of shops) {
    const pred = chapter.route.find(n => n.next.includes(node.id));
    if (node.depth > 0 && !pred) continue;
    const roll = V4.rollShop(p.character, chapter.stage, V4.makeRng(World.hashSeed(chapter.runSeed, chapter.stage, node.id, p.slot, 'shop')),
      { owned: p.equipment, luck: p.mods.luck, removed: p.removedCards, mods: p.mods });
    const index = roll.gear.findIndex(g => g.kind === 'A');
    if (index >= 0) return { node: node.id, pred: pred?.id ?? null, index, id: roll.gear[index].id };
  }
  return null; }"""

STATE = """() => { const p = getOccupiedPlayers()[0]; const shop = chapter.shop?.[p.slot];
  const c = document.querySelector('.ui5-confirm');
  return { phase: chapter.phase, room: chapter.current?.type ?? null, team: getTeamGold(), debt: p.rack.debt,
    deck: p.deck.length, deckIds: p.deck.map(c => c.id + (c.gear ? '@' + c.gear : '')),
    sold: (shop?.gear ?? []).filter(g => g.sold).length, dialog: Boolean(c),
    title: document.querySelector('.ui5-confirm-title')?.textContent ?? '', name: document.querySelector('.ui5-confirm-name')?.textContent ?? '',
    lines: document.querySelector('.ui5-confirm-lines')?.innerText.replace(/\\s+/g, ' ') ?? '',
    notice: chapter.notice }; }"""


def run(pw, view):
    w, h, dpr, touch = parse(view)
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, has_touch=touch,
                              is_mobile=touch and min(w, h) < 700)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:200]))
    tap = (lambda sel: page.tap(sel)) if touch else (lambda sel: page.click(sel))

    pick = None
    for seed in range(105, 140):
        page.goto(f'{BASE}/?seed={seed}', wait_until='networkidle')
        page.wait_for_function("document.fonts.check('12px \"DeepClaw Pixel\"')", timeout=10000)
        page.evaluate("document.getElementById('shaftSolo').click()")
        page.wait_for_timeout(600)
        page.evaluate("startRun()")
        page.wait_for_timeout(300)
        pick = page.evaluate(PREDICT)
        if pick:
            pick['seed'] = seed
            break
    if not pick:
        check(view, 'found a seed whose shop stocks a 主动 item', False)
        browser.close()
        return
    gear = page.evaluate(f"(() => {{ const g = V4.GEAR['{pick['id']}']; return {{ name: g.name, card: g.card, cardName: CARDS[g.card].name, kind: g.kind }}; }})()")
    check(view, 'seed with a 主动 item in the first reachable shop', True, f"seed {pick['seed']} node {pick['node']} item {gear['name']} -> card {gear['cardName']}")

    # 站到商店前一格，回到路线图，用真实的节点按钮进店
    page.evaluate(f"""() => {{ encounter = null; chapter.combatReport = null; chapter.personalRewards = {{}};
      {f"chapter.history.push({{ id: '{pick['pred']}', type: chapter.route.find(n => n.id === '{pick['pred']}').type, stage: chapter.stage }});" if pick['pred'] else ''}
      for (const q of getOccupiedPlayers()) q.gold = 900;
      chapter.phase = 'map'; chapter.notice = ''; renderChapter(); }}""")
    page.wait_for_timeout(1200)
    tap(f'[data-node="{pick["node"]}"]')
    page.wait_for_timeout(1500)
    s0 = page.evaluate(STATE)
    real = page.evaluate(f"(() => {{ const p = getOccupiedPlayers()[0]; const g = chapter.shop[p.slot].gear[{pick['index']}]; return g && {{ id: g.id, price: g.price, kind: g.kind }}; }})()")
    check(view, 'map node -> shop room, stock from openShop', s0['phase'] == 'room' and s0['room'] == 'shop' and real and real['id'] == pick['id'],
          f"phase {s0['phase']} room {s0['room']} item {real}")
    if not real or real['id'] != pick['id']:
        browser.close()
        return
    sel = f'.ui5-shop-item[data-action="buy-gear-{pick["index"]}"]'
    page.evaluate(f"document.querySelector('{sel}')?.scrollIntoView({{ block: 'center' }})")
    page.wait_for_timeout(200)
    page.screenshot(path=f"{OUT}/{view}-shop.png")

    tap(sel)
    page.wait_for_timeout(300)
    s1 = page.evaluate(STATE)
    check(view, 'tap 主动 item: dialog with name, price, 主动 tag', s1['dialog'] and gear['name'] in s1['name'] and str(real['price']) in s1['lines'] and '主动' in s1['lines']
          and s1['team'] == s0['team'] and s1['deck'] == s0['deck'], f"「{s1['title']}」{s1['name']} | {s1['lines']}")
    page.screenshot(path=f"{OUT}/{view}-confirm.png")
    tap('.ui5-confirm .no')
    page.wait_for_timeout(600)
    s2 = page.evaluate(STATE)
    check(view, '取消: gold, stock, deck unchanged', not s2['dialog'] and s2['team'] == s0['team'] and s2['sold'] == s0['sold'] and s2['deck'] == s0['deck'] and s2['debt'] == s0['debt'])

    tap(sel)
    page.wait_for_timeout(300)
    if touch:
        box = page.evaluate("(() => { const r = document.querySelector('.ui5-confirm').getBoundingClientRect(); return [r.left + 3, r.top + 3]; })()")
        page.touchscreen.tap(box[0], box[1])
        how = 'tap outside'
    else:
        page.keyboard.press('Escape')
        how = 'Esc'
    page.wait_for_timeout(600)
    s3 = page.evaluate(STATE)
    check(view, f'{how}: gold, stock, deck unchanged', not s3['dialog'] and s3['team'] == s0['team'] and s3['sold'] == s0['sold'] and s3['deck'] == s0['deck'])

    tap(sel)
    page.wait_for_timeout(300)
    tap('.ui5-confirm .yes')
    page.wait_for_timeout(1000)
    s4 = page.evaluate(STATE)
    added = [c for c in s4['deckIds'] if c not in s0['deckIds']]
    check(view, '确认: pays, sold, card joins deck', not s4['dialog'] and s4['team'] == s0['team'] - real['price'] and s4['sold'] == s0['sold'] + 1
          and s4['deck'] == s0['deck'] + 1 and added == [f"{gear['card']}@{pick['id']}"], f"gold {s0['team']}->{s4['team']} deck {s0['deck']}->{s4['deck']} added {added} | {s4['notice']}")
    page.screenshot(path=f"{OUT}/{view}-bought.png")

    disabled = page.evaluate(f"document.querySelector('{sel}').disabled")
    page.evaluate(f"document.querySelector('{sel}').click()")  # 强行点一次已售的格子
    page.wait_for_timeout(300)
    s5 = page.evaluate(STATE)
    check(view, 'sold item: button disabled, forced click changes nothing', disabled and not s5['dialog'] and s5['team'] == s4['team'] and s5['deck'] == s4['deck'])

    tap('.ui5-shop-deck')
    page.wait_for_timeout(700)
    names = page.evaluate("[...document.querySelectorAll('#deckBag .deck-bag-card')].map(li => li.innerText.replace(/\\s+/g, ' '))")
    check(view, 'shop 牌组 button: deck bag lists the new card', any(gear['cardName'] in n for n in names), f"{len(names)} kinds")
    page.screenshot(path=f"{OUT}/{view}-deckbag.png")
    check(view, 'no page errors', not errors, '; '.join(errors))
    browser.close()


with sync_playwright() as pw:
    for v in VIEWS:
        try:
            run(pw, v)
        except Exception as e:
            check(v, 'crash', False, repr(e)[:300])
bad = [r for r in results if not r[2]]
print('SHOP CARD CHECK', 'ALL OK' if not bad else f'FAILED ({len(bad)})')
sys.exit(1 if bad else 0)
