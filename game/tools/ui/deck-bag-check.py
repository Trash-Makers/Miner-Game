"""Card bag: during a run every miner can look at the cards they carry (whole deck, and in a fight the
draw / hand / discard / exhaust piles), from the route map, the fight, the pause menu, card rewards and the shop.
Solo and same-screen play pause while the bag is open and carry on when it closes.

usage: python3 tools/ui/deck-bag-check.py <base-url> [out-dir] [viewport ...]   viewport like 1536x730
Prints one line per check and DECK BAG CHECK ALL OK / FAILED; screenshots go to out-dir.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/deck-bag-check'
VIEWS = sys.argv[3:] or ['1536x730', '844x390', '390x844']
os.makedirs(OUT, exist_ok=True)
results = []


def check(view, name, ok, detail=''):
    results.append((view, name, bool(ok), detail))
    print(f"{'OK  ' if ok else 'FAIL'} {view} {name} {detail}")


BAG = """() => { const sheet = document.getElementById('shaftSheet'); const bag = document.getElementById('shaftDeck');
  const open = sheet.open && !bag.hidden;
  const cards = [...document.querySelectorAll('#deckBag .deck-bag-card')];
  const count = cards.reduce((n, li) => n + Number(li.querySelector('.deck-bag-count')?.textContent.slice(1) ?? 1), 0);
  const tabs = Object.fromEntries([...document.querySelectorAll('#deckBag [data-bag-pile]')].map(b => [b.dataset.bagPile, b.textContent.trim()]));
  const pressed = document.querySelector('#deckBag [data-bag-pile][aria-pressed="true"]')?.dataset.bagPile ?? null;
  const text = document.querySelector('#deckBag .deck-bag-text');
  const r = sheet.getBoundingClientRect();
  return { open, title: document.getElementById('shaftSheetTitle').textContent, groups: cards.length, count, tabs, pressed,
    head: document.querySelector('#deckBag .deck-bag-head')?.textContent ?? '', who: [...document.querySelectorAll('#deckBag [data-bag-slot]')].map(b => b.textContent.trim()),
    fontPx: text ? parseFloat(getComputedStyle(text).fontSize) : 0, paused: gamePaused, pauseOpen: document.getElementById('pauseOverlay').open,
    inView: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, phase: chapter.phase }; }"""

# the first selector against every other one (not the others among themselves), plus a hit test at its centre
OVERLAP = """(sels) => { const boxes = sels.flatMap(sel => [...document.querySelectorAll(sel)].filter(n => n.offsetParent || getComputedStyle(n).position === 'fixed')
    .map(n => ({ sel, r: n.getBoundingClientRect() })).filter(b => b.r.width && b.r.height));
  const hit = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    if (boxes[i].sel !== sels[0] && boxes[j].sel !== sels[0]) continue;
    const a = boxes[i].r, b = boxes[j].r;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hit.push(boxes[i].sel + ' x ' + boxes[j].sel);
  }
  const own = document.querySelector(sels[0]);
  if (own) { const r = own.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!top || !own.contains(top)) hit.push('centre covered by ' + (top?.className || top?.tagName)); }
  return hit; }"""

VISIBLE = """(sel) => { const n = document.querySelector(sel); if (!n) return false; const r = n.getBoundingClientRect();
  const s = getComputedStyle(n); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' &&
    r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }"""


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
    bag = lambda: page.evaluate(BAG)
    visible = lambda sel: page.evaluate(VISIBLE, sel)

    def close():
        if mobile:
            tap('#shaftSheet header .ui5-btn')
        else:
            page.keyboard.press('Escape')
        page.wait_for_timeout(300)

    # give the miner a fuller deck so grouping shows ×N and an upgraded card
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; const ids = Object.keys(CARDS).filter(id => CARDS[id].type !== 'curse').slice(0, 4);
      p.deck.push({ id: p.deck[0].id, up: false }, { id: ids[1], up: true }, { id: ids[2], up: false }, { id: ids[3], up: false }); }""")
    deck_len = page.evaluate("getOccupiedPlayers()[0].deck.length")

    # ---- route map: topbar button
    page.evaluate("() => { chapter.phase = 'map'; chapter.current = null; renderChapter(); }")
    page.wait_for_timeout(1000)
    check(view, 'map: 牌组 button on screen', visible('#deckBagBtn'))
    tap('#deckBagBtn')
    page.wait_for_timeout(400)
    b = bag()
    check(view, 'map: bag lists the whole deck', b['open'] and b['title'] == '卡牌袋' and b['count'] == deck_len and list(b['tabs']) == ['all'],
          f"{b['count']}/{deck_len} groups {b['groups']} {b['head']}")
    check(view, 'map: card text >= 12px, sheet on screen', b['fontPx'] >= 12 and b['inView'], f"{b['fontPx']}px inView={b['inView']}")
    page.screenshot(path=f"{OUT}/{view}-map-bag.png")
    close()
    check(view, 'map: bag closes', not bag()['open'])

    # ---- fight: dock button, pauses solo play, piles add up
    page.evaluate("""() => { chapter.phase = 'map'; chapter.current = { id: 'qa', type: 'growth', growthMode: 'hunt' };
      startEncounter('growth', 'hunt'); renderChapter(); }""")
    page.wait_for_function("chapter.phase === 'combat' && !ridingLift() && !mineTransitions?.covering()", timeout=15000)
    page.wait_for_timeout(1500)
    check(view, 'fight: 牌组 button on screen', visible('[data-deck-bag]'),
          page.evaluate("document.querySelector('[data-deck-bag]')?.innerText.replace(/\\s+/g, ' ')"))
    page.screenshot(path=f"{OUT}/{view}-fight-dock.png")
    piles = page.evaluate("""() => { const s = getOccupiedPlayers()[0].deckState;
      return { draw: s.draw.length, hand: s.hand.filter(Boolean).length, discard: s.discard.length, exhaust: s.exhaust.length }; }""")
    tap('[data-deck-bag]')
    page.wait_for_timeout(400)
    b = bag()
    t0 = page.evaluate("combatTime")
    page.wait_for_timeout(600)
    t1 = page.evaluate("combatTime")
    check(view, 'fight: bag opens and the fight pauses', b['open'] and b['paused'] and t1 == t0 and not b['pauseOpen'], f"t {t0:.2f}->{t1:.2f}")
    check(view, 'fight: five piles with counts', list(b['tabs']) == ['all', 'draw', 'hand', 'discard', 'exhaust'] and
          all(b['tabs'][k].endswith(str(v)) for k, v in piles.items()), json.dumps(b['tabs'], ensure_ascii=False))
    tap('#deckBag [data-bag-pile="draw"]')
    page.wait_for_timeout(200)
    b = bag()
    check(view, 'fight: draw pile tab shows the draw pile', b['pressed'] == 'draw' and b['count'] == piles['draw'], f"{b['count']}/{piles['draw']}")
    tap('#deckBag [data-bag-pile="hand"]')
    page.wait_for_timeout(200)
    b = bag()
    check(view, 'fight: hand tab shows the hand', b['pressed'] == 'hand' and b['count'] == piles['hand'], f"{b['count']}/{piles['hand']}")
    page.screenshot(path=f"{OUT}/{view}-fight-bag.png")
    close()
    t2 = page.evaluate("combatTime")
    page.wait_for_timeout(600)
    t3 = page.evaluate("combatTime")
    b = bag()
    check(view, 'fight: closing resumes the fight', not b['open'] and not b['paused'] and t3 > t2, f"t {t2:.2f}->{t3:.2f}")

    if not mobile:
        page.keyboard.press('KeyC')
        page.wait_for_timeout(300)
        b = bag()
        check(view, 'fight: key C opens', b['open'] and b['paused'])
        page.keyboard.press('KeyC')
        page.wait_for_timeout(300)
        b = bag()
        check(view, 'fight: key C closes and resumes', not b['open'] and not b['paused'])

    # ---- pause menu
    tap('#pauseBtn')
    page.wait_for_timeout(400)
    tap('#pauseOverlay .ui5-btn.deck')
    page.wait_for_timeout(400)
    b = bag()
    check(view, 'pause: 牌组 opens the bag over the pause menu', b['open'] and b['paused'] and b['pauseOpen'])
    page.screenshot(path=f"{OUT}/{view}-pause-bag.png")
    close()
    b = bag()
    check(view, 'pause: closing returns to the pause menu', not b['open'] and b['paused'] and b['pauseOpen'])
    tap('#pauseResume')
    page.wait_for_timeout(300)
    check(view, 'pause: resume still works', not bag()['paused'])

    # ---- card reward
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; encounter = null; resetArena();
      const cards = rollCardReward(p.character, Math.random, { kind: 'normal', owned: p.deck });
      chapter.personalRewards = { [p.slot]: { cards, items: [], canSkip: true } }; chapter.rewardRecipient = p.slot;
      chapter.combatReport = null; chapter.phase = 'report'; renderChapter(); }""")
    page.wait_for_timeout(1200)
    check(view, 'reward: 牌组 button on screen', visible('#clearReward .ui5-deckbtn'))
    hits = page.evaluate(OVERLAP, ['#clearReward .ui5-deckbtn', '#clearReward .ui5-helpbtn:not(.ui5-deckbtn)', '#skipReward', '#rewardChoices > *', '#clearReward .ui5-receipt'])
    check(view, 'reward: 牌组 button overlaps nothing', not hits, '; '.join(hits))
    page.screenshot(path=f"{OUT}/{view}-reward.png")
    tap('#clearReward .ui5-deckbtn')
    page.wait_for_timeout(400)
    b = bag()
    check(view, 'reward: bag opens, offer kept', b['open'] and b['count'] == deck_len and page.evaluate("Boolean(chapter.personalRewards[0])"))
    close()
    if not mobile:
        page.keyboard.press('KeyC')
        page.wait_for_timeout(300)
        check(view, 'reward: key C opens', bag()['open'])
        page.keyboard.press('KeyC')
        page.wait_for_timeout(300)
        page.keyboard.press('1')
        page.wait_for_timeout(250)
        check(view, 'reward: keys still pick after the bag', page.evaluate("Boolean(document.querySelector('.ui5-confirm'))"))
        page.keyboard.press('Escape')
        page.wait_for_timeout(300)

    # ---- shop
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; chapter.personalRewards = {}; chapter.combatReport = null;
      p.gold = 900; chapter.phase = 'map'; const node = chapter.route.find(n => n.type === 'shop') ?? { id: 'qa-shop', type: 'shop' };
      chapter.current = node; chapter.notice = ''; for (const q of getOccupiedPlayers()) prepareBuildRoom(q);
      openShop(); chapter.phase = 'room'; renderChapter(); }""")
    page.wait_for_timeout(1200)
    check(view, 'shop: 牌组 button on screen', visible('.ui5-shop-deck'))
    hits = page.evaluate(OVERLAP, ['.ui5-shop-deck', '.ui5-shop-leave', '.ui5-shop-remove .ui5-btn', '.ui5-shop-remove .slot', '.ui5-shop-remove > .s', '.ui5-shop-repay', '.ui5-shop-counter', '.ui5-shop-notice'])
    check(view, 'shop: 牌组 button overlaps nothing', not hits, '; '.join(hits))
    page.screenshot(path=f"{OUT}/{view}-shop.png")
    tap('.ui5-shop-deck')
    page.wait_for_timeout(400)
    check(view, 'shop: bag opens', bag()['open'])
    close()

    # ---- same-screen 2P: switch miners
    # 同屏开局是轮流下井（只有当前那个人在场）；这里直接跳到大家走完教程、回到路线图的样子
    page.evaluate("""() => { initGame(2); startRun(); encounter = null; chapter.phase = 'map'; chapter.current = null;
      if (tutorialTurn) endTutorialTurns(); renderChapter(); }""")
    page.wait_for_timeout(600)
    page.evaluate("""() => { const [a, b] = getOccupiedPlayers(); b.deck.push({ id: b.deck[0].id, up: true });
      chapter.phase = 'map'; chapter.current = null; renderChapter(); }""")
    page.wait_for_timeout(800)
    tap('#deckBagBtn')
    page.wait_for_timeout(400)
    b = bag()
    lens = page.evaluate("getOccupiedPlayers().map(p => p.deck.length)")
    check(view, '2P: bag offers both miners', b['open'] and len(b['who']) == 2 and b['count'] == lens[0], f"{b['who']} {b['count']}/{lens}")
    tap('#deckBag [data-bag-slot="1"]')
    page.wait_for_timeout(250)
    b = bag()
    check(view, '2P: switching shows P2 deck', b['count'] == lens[1] and 'P2' in b['head'], b['head'])
    page.screenshot(path=f"{OUT}/{view}-2p-bag.png")
    close()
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
print('DECK BAG CHECK ALL OK' if not bad else f'DECK BAG CHECK FAILED ({len(bad)})')
sys.exit(1 if bad else 0)
