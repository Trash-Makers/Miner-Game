"""Campfire forge: the right-hand card must show the upgraded sentence (not the same text as the left).
Walks the real entry: map -> tap a camp node -> 锻一张牌 -> click each card in the forge -> compare
left/right text with the game's own cardData -> 锻造 血契 -> the deck now holds 血契+ and the deck bag
shows the upgraded sentence.

Only fixture: the run starts at the camp's predecessor on the route so the camp node is tappable.

usage: python3 tools/ui/forge-check.py <base-url> [out-dir] [viewport ...]   viewport like 390x844@3t
Prints one line per check and FORGE CHECK ALL OK / FAILED.
"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip('/')
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/forge-check'
CHAR = os.environ.get('FORGE_CHAR', 'hammer')
VIEWS = sys.argv[3:] or ['1920x1080', '1536x730@1.25', '390x844@3t', '844x390@3t']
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


FIND_CAMP = """() => { const camps = chapter.route.filter(n => n.type === 'camp');
  for (const node of camps) { const pred = chapter.route.find(n => n.next.includes(node.id));
    if (node.depth > 0 && !pred) continue; return { node: node.id, pred: pred?.id ?? null }; }
  return null; }"""

COMPARE = """() => { const c = document.querySelector('.ui5-smith-compare');
  const before = c?.querySelector('.before'), after = c?.querySelector('.after');
  return { before: before?.querySelector('div')?.innerText.replace(/\\s+/g, ' ').trim() ?? '',
    after: after?.querySelector('div')?.innerText.replace(/\\s+/g, ' ').trim() ?? '',
    afterTitle: after?.querySelector('h4')?.innerText ?? '', marks: [...(after?.querySelectorAll('.ui5-up') ?? [])].map(e => e.innerText),
    overflow: [before, after].some(e => e && e.scrollHeight > e.clientHeight + 1) }; }"""

EXPECT = """id => { const m = /^smith-(\\d)-(\\d+)$/.exec(id); const p = slots[+m[1]].player; const e = p.deck[+m[2]];
  const b = cardData(e.id), a = cardData(e.id, true);
  return { id: e.id, before: `${b.cost} 矿能 · ${b.plainText}`, after: `${a.cost} 矿能 · ${a.text}` }; }"""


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
        # 重锤的起手牌里有 血契 / 蓄力（截图里的那两张）
        page.evaluate(f"chooseCharacter(getOccupiedPlayers()[0], '{CHAR}')")
        page.evaluate("startRun()")
        page.wait_for_timeout(300)
        pick = page.evaluate(FIND_CAMP)
        if pick:
            pick['seed'] = seed
            break
    if not pick:
        check(view, 'found a seed with a reachable camp', False)
        browser.close()
        return
    page.evaluate(f"""() => {{ encounter = null; chapter.combatReport = null; chapter.personalRewards = {{}};
      {f"chapter.history.push({{ id: '{pick['pred']}', type: chapter.route.find(n => n.id === '{pick['pred']}').type, stage: chapter.stage }});" if pick['pred'] else ''}
      chapter.phase = 'map'; chapter.notice = ''; renderChapter(); }}""")
    page.wait_for_timeout(1200)
    tap(f'[data-node="{pick["node"]}"]')
    page.wait_for_timeout(1500)
    room = page.evaluate("chapter.phase + '/' + (chapter.current?.type ?? '')")
    check(view, 'map node -> camp room', room == 'room/camp', f"seed {pick['seed']} {room}")
    tap('.ui5-camp-sign.smith')
    page.wait_for_timeout(500)
    ids = page.evaluate("[...document.querySelectorAll('[data-smith]')].map(b => b.dataset.smith)")
    check(view, 'forge lists upgradable cards', len(ids) > 0, f"{len(ids)} cards")
    same, wrong, overflow, unmarked = [], [], [], []
    seen = set()
    for sid in ids:
        tap(f'[data-smith="{sid}"]')
        page.wait_for_timeout(120)
        got = page.evaluate(COMPARE)
        exp = page.evaluate(EXPECT, sid)
        if got['before'] == got['after']:
            same.append(exp['id'])
        if got['before'] != exp['before'] or got['after'] != exp['after'] or not got['afterTitle'].endswith('+'):
            wrong.append(f"{exp['id']}: {got} vs {exp}")
        if got['overflow']:
            overflow.append(exp['id'])
        if not got['marks']:
            unmarked.append(exp['id'])
        if exp['id'] not in seen and exp['id'] in ('h_bloodpact', 'h_prime', 'strike'):
            page.screenshot(path=f"{OUT}/{view}-{exp['id']}.png")
            print(f"     {exp['id']}: 左「{got['before']}」 右「{got['after']}」 标绿 {got['marks']}")
        seen.add(exp['id'])
    check(view, 'left and right differ for every card', not same, ', '.join(same))
    check(view, 'left = original without hint, right = upgraded sentence', not wrong, '\n'.join(wrong[:3]))
    check(view, 'right side marks what changed', not unmarked, ', '.join(unmarked))
    check(view, 'no paper scrolls', not overflow, ', '.join(overflow))
    blood = next((s for s in ids if page.evaluate(EXPECT, s)['id'] == 'h_bloodpact'), None)
    if blood:
        tap(f'[data-smith="{blood}"]')
        page.wait_for_timeout(150)
        tap('.ui5-smith-compare .confirm')
        page.wait_for_timeout(900)
        after = page.evaluate("""() => { const p = getOccupiedPlayers()[0]; const e = p.deck.find(c => c.id === 'h_bloodpact');
          return { up: !!e?.up, text: cardData('h_bloodpact', true).text, fx: cardData('h_bloodpact', true).fx, notice: chapter.notice }; }""")
        check(view, '锻造 血契 -> deck holds 血契+ with the upgraded numbers', after['up'] and after['fx']['oilCost'] == 6 and after['fx']['load']['dmg'] == 1,
              f"{after['notice']} | {after['text']}")
        page.evaluate("window.openDeckBag?.(getOccupiedPlayers()[0].slot)")
        page.wait_for_timeout(600)
        bag = page.evaluate("document.body.innerText.includes('付 6 灯油：下一甩 +100%')")
        page.screenshot(path=f"{OUT}/{view}-deckbag.png")
        check(view, 'deck bag shows 血契+ upgraded sentence', bag)
    check(view, 'no page errors', not errors, '; '.join(errors[:3]))
    browser.close()


with sync_playwright() as pw:
    for view in VIEWS:
        run(pw, view)
fails = [r for r in results if not r[2]]
print('FORGE CHECK ALL OK' if not fails else f'FORGE CHECK FAILED ({len(fails)})')
sys.exit(1 if fails else 0)
