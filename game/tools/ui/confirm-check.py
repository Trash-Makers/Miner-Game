"""Reward picks and shop buys ask first: the card / item name (and price) shows with 确认 / 取消,
only 确认 changes the deck or the gold, 取消 / Esc / a tap outside leave everything as it was.

usage: python3 tools/ui/confirm-check.py <base-url> [out-dir] [viewport ...]   viewport like 1536x730
Prints one line per check and CONFIRM CHECK ALL OK / FAILED; screenshots go to out-dir.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/confirm-check'
VIEWS = sys.argv[3:] or ['1536x730', '844x390', '390x844']
os.makedirs(OUT, exist_ok=True)
results = []


def check(view, name, ok, detail=''):
    results.append((view, name, bool(ok), detail))
    print(f"{'OK  ' if ok else 'FAIL'} {view} {name} {detail}")


STATE = """() => { const p = getOccupiedPlayers()[0];
  return { deck: p.deck.length, gold: p.gold, team: getTeamGold(), equip: p.equipment.length, pending: Boolean(chapter.personalRewards[p.slot]),
    sold: (chapter.shop?.[p.slot]?.gear ?? []).filter(g => g.sold).length, dialog: Boolean(document.querySelector('.ui5-confirm')),
    title: document.querySelector('.ui5-confirm-title')?.textContent ?? '', name: document.querySelector('.ui5-confirm-name')?.textContent ?? '',
    lines: document.querySelector('.ui5-confirm-lines')?.textContent ?? '' }; }"""


def state(page):
    return page.evaluate(STATE)


def run(pw, view):
    w, h = map(int, view.split('x'))
    mobile = w < 900
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mobile else 1,
                              has_touch=mobile, is_mobile=mobile)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(BASE + '/?seed=105', wait_until='networkidle')
    page.wait_for_function("document.fonts.check('12px \"DeepClaw Pixel\"')", timeout=10000)
    page.evaluate("document.getElementById('shaftSolo').click()")
    page.wait_for_timeout(800)
    page.evaluate("startRun()")
    page.wait_for_timeout(300)
    tap = (lambda sel: page.tap(sel)) if mobile else (lambda sel: page.click(sel))

    # ---- card reward
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; encounter = null; resetArena();
      const cards = rollCardReward(p.character, Math.random, { kind: 'normal', owned: p.deck });
      chapter.personalRewards = { [p.slot]: { cards, items: [], canSkip: true } }; chapter.rewardRecipient = p.slot;
      chapter.combatReport = null; chapter.phase = 'report'; renderChapter(); }""")
    page.wait_for_timeout(1200)
    s0 = state(page)
    first = page.evaluate("document.querySelector('#rewardChoices [data-reward]').dataset.reward")
    card_name = page.evaluate(f"CARDS['{first}'].name")
    tap('#rewardChoices [data-reward]')
    page.wait_for_timeout(250)
    s1 = state(page)
    check(view, 'card: tap shows name + 确认/取消', s1['dialog'] and card_name in s1['name'] and s1['deck'] == s0['deck'], f"{s1['title']} {s1['name']} | {s1['lines']}")
    page.screenshot(path=f"{OUT}/{view}-reward-card-confirm.png")
    tap('.ui5-confirm .no')
    page.wait_for_timeout(700)
    s2 = state(page)
    check(view, 'card: 取消 keeps deck and offer', not s2['dialog'] and s2['deck'] == s0['deck'] and s2['pending'])
    if not mobile:
        page.keyboard.press('1')
        page.wait_for_timeout(200)
        page.keyboard.press('Escape')
        page.wait_for_timeout(700)
        s3 = state(page)
        check(view, 'card: key 1 then Esc keeps deck', not s3['dialog'] and s3['deck'] == s0['deck'] and s3['pending'])
        page.keyboard.press('2')
        page.wait_for_timeout(200)
        page.keyboard.press('Enter')
        page.wait_for_timeout(1000)
        s4 = state(page)
        check(view, 'card: key 2 then Enter adds one card', s4['deck'] == s0['deck'] + 1 and not s4['pending'])
    else:
        tap('#rewardChoices [data-reward]')
        page.wait_for_timeout(250)
        box = page.evaluate("(() => { const r = document.querySelector('.ui5-confirm').getBoundingClientRect(); return [r.left + 3, r.top + 3]; })()")
        page.touchscreen.tap(box[0], box[1])
        page.wait_for_timeout(500)
        s3 = state(page)
        check(view, 'card: tap outside keeps deck', not s3['dialog'] and s3['deck'] == s0['deck'] and s3['pending'])
        tap('#rewardChoices [data-reward]')
        page.wait_for_timeout(250)
        tap('.ui5-confirm .yes')
        page.wait_for_timeout(1000)
        s4 = state(page)
        check(view, 'card: 确认 adds one card', s4['deck'] == s0['deck'] + 1 and not s4['pending'])

    # ---- skip
    page.evaluate("""() => { const p = getOccupiedPlayers()[0];
      const cards = rollCardReward(p.character, Math.random, { kind: 'normal', owned: p.deck });
      chapter.personalRewards = { [p.slot]: { cards, items: [], canSkip: true } }; chapter.phase = 'report'; renderChapter(); }""")
    page.wait_for_timeout(900)
    s0 = state(page)
    tap('#skipReward')
    page.wait_for_timeout(250)
    s1 = state(page)
    check(view, 'skip: asks first', s1['dialog'] and s1['gold'] == s0['gold'], f"{s1['title']} {s1['name']}")
    tap('.ui5-confirm .no')
    page.wait_for_timeout(500)
    s2 = state(page)
    check(view, 'skip: 取消 keeps gold and offer', s2['gold'] == s0['gold'] and s2['pending'])

    # ---- gear reward
    page.evaluate("""() => { const p = getOccupiedPlayers()[0];
      chapter.personalRewards = { [p.slot]: { cards: [], items: gearReward(p, 'normal', 3), canSkip: true } }; chapter.phase = 'report'; renderChapter(); }""")
    page.wait_for_timeout(900)
    s0 = state(page)
    tap('#rewardChoices [data-reward]')
    page.wait_for_timeout(250)
    s1 = state(page)
    check(view, 'gear: tap shows name', s1['dialog'] and len(s1['name']) > 2 and s1['equip'] == s0['equip'], f"{s1['title']} {s1['name']} | {s1['lines']}")
    page.screenshot(path=f"{OUT}/{view}-reward-gear-confirm.png")
    tap('.ui5-confirm .no')
    page.wait_for_timeout(500)
    check(view, 'gear: 取消 keeps equipment', state(page)['equip'] == s0['equip'] and state(page)['pending'])
    tap('#rewardChoices [data-reward]')
    page.wait_for_timeout(250)
    tap('.ui5-confirm .yes')
    page.wait_for_timeout(900)
    s3 = state(page)
    check(view, 'gear: 确认 takes it', s3['equip'] == s0['equip'] + 1 and not s3['pending'])

    # ---- shop
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; chapter.personalRewards = {}; chapter.combatReport = null;
      p.gold = 900; chapter.phase = 'map'; const node = chapter.route.find(n => n.type === 'shop') ?? { id: 'qa-shop', type: 'shop' };
      chapter.current = node; chapter.notice = ''; for (const q of getOccupiedPlayers()) prepareBuildRoom(q);
      openShop(); chapter.phase = 'room'; renderChapter(); }""")
    page.wait_for_timeout(1200)
    s0 = state(page)
    item = page.evaluate("""() => { const p = getOccupiedPlayers()[0]; const g = chapter.shop[p.slot].gear[0];
      return { name: V4.GEAR[g.id].name, price: g.price }; }""")
    tap('.ui5-shop-item[data-action="buy-gear-0"]')
    page.wait_for_timeout(250)
    s1 = state(page)
    check(view, 'shop: tap shows name + price', s1['dialog'] and item['name'] in s1['name'] and str(item['price']) in s1['lines'] and s1['team'] == s0['team'],
          f"{s1['title']} {s1['name']} | {s1['lines']}")
    page.screenshot(path=f"{OUT}/{view}-shop-confirm.png")
    page.evaluate("renderChapter(false)")
    page.wait_for_timeout(250)
    s1b = state(page)
    check(view, 'shop: dialog survives a redraw', s1b['dialog'] and item['name'] in s1b['name'])
    tap('.ui5-confirm .no')
    page.wait_for_timeout(300)
    s2 = state(page)
    check(view, 'shop: 取消 keeps gold, item unsold', not s2['dialog'] and s2['team'] == s0['team'] and s2['sold'] == 0)
    tap('.ui5-shop-item[data-action="buy-gear-0"]')
    page.wait_for_timeout(250)
    tap('.ui5-confirm .yes')
    page.wait_for_timeout(400)
    s3 = state(page)
    check(view, 'shop: 确认 spends the price', s3['team'] == s0['team'] - item['price'] and s3['sold'] == 1, f"{s0['team']} -> {s3['team']}")

    # ---- card removal
    s0 = state(page)
    tap('.ui5-shop-remove .ui5-btn')
    page.wait_for_timeout(250)
    s1 = state(page)
    check(view, 'remove: asks with card name + price', s1['dialog'] and len(s1['name']) > 2 and '金' in s1['lines'] and s1['deck'] == s0['deck'], f"{s1['name']} | {s1['lines']}")
    page.screenshot(path=f"{OUT}/{view}-remove-confirm.png")
    tap('.ui5-confirm .no')
    page.wait_for_timeout(300)
    s2 = state(page)
    check(view, 'remove: 取消 keeps deck and gold', s2['deck'] == s0['deck'] and s2['team'] == s0['team'])
    tap('.ui5-shop-remove .ui5-btn')
    page.wait_for_timeout(250)
    tap('.ui5-confirm .yes')
    page.wait_for_timeout(400)
    s3 = state(page)
    check(view, 'remove: 确认 removes one card', s3['deck'] == s0['deck'] - 1 and s3['team'] < s0['team'])
    check(view, 'no page errors', not errors, '; '.join(errors)[:300])
    browser.close()


with sync_playwright() as pw:
    for v in VIEWS:
        try:
            run(pw, v)
        except Exception as e:
            check(v, 'crash', False, repr(e)[:400])
bad = [r for r in results if not r[2]]
json.dump(results, open(os.path.join(OUT, 'results.json'), 'w'), ensure_ascii=False, indent=1)
print('CONFIRM CHECK ALL OK' if not bad else f'CONFIRM CHECK FAILED ({len(bad)})')
sys.exit(1 if bad else 0)
