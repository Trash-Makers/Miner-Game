"""Guide 铜哨: the first three tutorial rounds open with her talk box.
Solo / same-screen play: the mine holds still while she talks (no clock, no hook, no cards), any cast / fling key or a tap
pages on, Esc or 跳过 skips; the closing tap does not throw a hook. After round 3 the route map farewell.
A second run (tutorial seen) shows one short line per round that goes away by itself and does not stop play.
Online: her lines page by themselves and never stop the room (two browsers in one room).

usage: python3 tools/ui/guide-check.py <base-url> [out-dir] [viewport ...]   viewport like 1536x730
Prints one line per check and GUIDE CHECK ALL OK / FAILED; screenshots go to out-dir.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/guide-check'
VIEWS = sys.argv[3:] or ['1536x730', '1920x1080', '844x390', '390x844']
os.makedirs(OUT, exist_ok=True)
results = []


def check(view, name, ok, detail=''):
    results.append((view, name, bool(ok), detail))
    print(f"{'OK  ' if ok else 'FAIL'} {view} {name} {detail}")


STATE = """() => { const box = document.getElementById('guideTalk'); const t = MinerGuide.talking;
  const r = box?.getBoundingClientRect(); const a = document.getElementById('mineArena').getBoundingClientRect();
  const c = document.getElementById('game').getBoundingClientRect();
  const face = box?.querySelector('.guide-talk-face img'); const fr = face?.getBoundingClientRect();
  const text = box?.querySelector('.guide-talk-text');
  const skip = box?.querySelector('.guide-talk-skip')?.getBoundingClientRect();
  return { shown: Boolean(box && !box.hidden && r.width), text: text?.textContent ?? '', index: t?.index ?? -1, lines: t?.lines.length ?? 0,
    blocking: MinerGuide.holding(), auto: Boolean(t?.auto), time: combatTime, phase: chapter.phase, hook: Boolean(getOccupiedPlayers()[0]?.hook),
    box: r && [r.left, r.top, r.right, r.bottom].map(Math.round), canvas: [c.left, c.top, c.right, c.bottom].map(Math.round),
    inView: Boolean(r) && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
    inCanvas: Boolean(r) && r.left >= c.left - 1 && r.right <= c.right + 1 && r.bottom <= c.bottom + 1 && r.top >= c.top - 1,
    skipInView: Boolean(skip) && skip.top >= c.top - 1 && skip.width > 0,
    face: fr ? [Math.round(fr.width), Math.round(fr.height)] : null, faceOk: Boolean(face?.complete && face.naturalWidth === 32),
    fontPx: text ? parseFloat(getComputedStyle(text).fontSize) : 0, dpr: devicePixelRatio,
    textFits: text ? text.scrollHeight <= text.clientHeight + 1 || text.scrollHeight <= r.height : true,
    mini: [...document.querySelectorAll('.ui5-tutorial-hint .guide-mini')].map(i => i.complete && i.naturalWidth === 16) }; }"""

LIFT_DONE = "chapter.phase === 'combat' && !ridingLift() && !mineTransitions?.covering()"


def open_page(browser, view, storage=None):
    w, h = map(int, view.split('x'))
    mobile = w < 900
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mobile else 1,
                              has_touch=mobile, is_mobile=mobile, storage_state=storage)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(BASE + '/?seed=105', wait_until='networkidle')
    page.wait_for_function("document.fonts.check('12px \"DeepClaw Pixel\"')", timeout=10000)
    return ctx, page, errors, mobile


def solo(pw, view):
    browser = pw.chromium.launch()
    ctx, page, errors, mobile = open_page(browser, view)
    st = lambda: page.evaluate(STATE)
    page.evaluate("localStorage.removeItem('deepclaw.guide.v1')")
    page.evaluate("document.getElementById('shaftSolo').click()")
    page.wait_for_timeout(800)
    page.evaluate("startRun()")
    page.wait_for_timeout(300)
    s = st()
    check(view, 'r1: silent while the lift rides down', not s['shown'], f"shown={s['shown']}")
    page.wait_for_function(LIFT_DONE, timeout=15000)
    page.wait_for_timeout(250)
    s = st()
    check(view, 'r1: talk box opens after the lift, 3 lines', s['shown'] and s['lines'] == 3 and s['blocking'], f"lines={s['lines']} text={s['text'][:12]}")
    check(view, 'r1: box inside the mine view, face 32px art at integer scale', s['inView'] and s['inCanvas'] and s['faceOk'] and
          s['face'] and (s['face'][0] * s['dpr']) % 32 == 0, f"box={s['box']} canvas={s['canvas']} face={s['face']} dpr={s['dpr']}")
    check(view, 'r1: text >= 12px and readable size', s['fontPx'] >= 12, f"{s['fontPx']}px")
    check(view, 'r1: 跳过 button visible', s['skipInView'])
    page.wait_for_timeout(500)
    s2 = st()
    check(view, 'r1: typewriter adds characters', len(s2['text']) > len(s['text']), f"{len(s['text'])}->{len(s2['text'])}")
    check(view, 'r1: mine clock frozen while she talks', s2['time'] == s['time'], f"t {s['time']:.3f}->{s2['time']:.3f}")
    page.screenshot(path=f"{OUT}/{view}-r1-talk.png")
    # cast key / tap during talk: pages on, never throws a hook
    if mobile:
        page.tap('#game')
    else:
        page.keyboard.press('KeyW')
    page.wait_for_timeout(120)
    s3 = st()
    check(view, 'r1: cast key/tap finishes the line, no hook thrown', s3['index'] == 0 and len(s3['text']) > len(s2['text']) and not s3['hook'],
          f"index={s3['index']} hook={s3['hook']}")
    if mobile:
        page.tap('#game')
    else:
        page.keyboard.press('Space')
    page.wait_for_timeout(120)
    s4 = st()
    check(view, 'r1: next press goes to line 2', s4['index'] == 1 and not s4['hook'], f"index={s4['index']}")
    page.evaluate("MinerGuide.advance(); MinerGuide.advance()")  # finish line 2, go to line 3
    page.wait_for_timeout(150)
    page.evaluate("MinerGuide.advance()")
    page.wait_for_timeout(100)
    page.screenshot(path=f"{OUT}/{view}-r1-line3.png")
    s5 = st()
    check(view, 'r1: line 3 is the miner-specific line', s5['index'] == 2 and len(s5['text']) > 8, s5['text'][:24])
    # skip
    if mobile:
        page.tap('.guide-talk-skip')
    else:
        page.keyboard.press('Escape')
    page.wait_for_timeout(200)
    s6 = st()
    paused = page.evaluate("gamePaused")
    check(view, 'r1: Esc/跳过 closes it (not the pause menu), no hook', not s6['shown'] and not s6['blocking'] and not paused and not s6['hook'],
          f"shown={s6['shown']} paused={paused} hook={s6['hook']}")
    page.wait_for_timeout(400)
    s7 = st()
    check(view, 'r1: mine clock runs again', s7['time'] > s6['time'], f"t {s6['time']:.3f}->{s7['time']:.3f}")
    check(view, 'r1: dock hint shows the 16px guide face', all(s7['mini']) and len(s7['mini']) >= 1, str(s7['mini']))
    if mobile:
        page.tap('#game')
    else:
        page.keyboard.press('KeyW')
    page.wait_for_timeout(150)
    check(view, 'r1: after the talk the cast key throws the hook', st()['hook'])
    page.screenshot(path=f"{OUT}/{view}-r1-after.png")

    # round 2 / 3 open by themselves; Space pages through to the end
    for rnd in (1, 2):
        page.evaluate(f"startTrainingRound({rnd})")
        page.wait_for_function(LIFT_DONE, timeout=15000)
        page.wait_for_timeout(250)
        s = st()
        check(view, f'r{rnd + 1}: talk opens, {s["lines"]} lines, blocking', s['shown'] and s['blocking'] and s['lines'] == 2, s['text'][:16])
        if rnd == 2:
            page.screenshot(path=f"{OUT}/{view}-r3-talk.png")
        for _ in range(8):
            if not st()['shown']:
                break
            if mobile:
                page.tap('#guideTalk')
            else:
                page.keyboard.press('Enter')
            page.wait_for_timeout(80)
        s = st()
        check(view, f'r{rnd + 1}: paging to the end closes it, no hook', not s['shown'] and not s['hook'], f"hook={s['hook']}")
    seen = page.evaluate("localStorage.getItem('deepclaw.guide.v1')")
    check(view, 'tutorial marked as seen after round 3', seen == '1', str(seen))
    page.evaluate("() => { chapter.phase = 'report'; }")
    page.wait_for_timeout(300)
    page.evaluate("() => { chapter.personalRewards = {}; returnToMap(); }")
    page.wait_for_timeout(900)
    fw = page.evaluate("""() => { const t = document.getElementById('guideFarewell'); const r = t?.getBoundingClientRect();
      return { phase: chapter.phase, shown: Boolean(t && !t.hidden && r.width), text: t?.textContent.replace(/\\s+/g, ' ') ?? '',
        inView: Boolean(r) && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0,
        clickThrough: t ? getComputedStyle(t).pointerEvents === 'none' : false }; }""")
    check(view, 'route map: her farewell shows, on screen, does not block clicks', fw['phase'] == 'map' and fw['shown'] and fw['inView'] and
          '活着回来' in fw['text'] and fw['clickThrough'], json.dumps(fw, ensure_ascii=False))
    page.screenshot(path=f"{OUT}/{view}-map-farewell.png")
    page.wait_for_timeout(5000)
    check(view, 'route map: farewell goes away by itself', not page.evaluate("!document.getElementById('guideFarewell').hidden"))
    storage = ctx.storage_state()
    check(view, 'no page errors (first run)', not errors, '; '.join(errors[:3]))
    ctx.close()

    # second run: one short line, auto, not blocking
    ctx, page, errors, mobile = open_page(browser, view, storage)
    st = lambda: page.evaluate(STATE)
    page.evaluate("document.getElementById('shaftSolo').click()")
    page.wait_for_timeout(800)
    page.evaluate("startRun()")
    page.wait_for_function(LIFT_DONE, timeout=15000)
    page.wait_for_timeout(250)
    s = st()
    check(view, 'repeat run: one short line, does not stop play', s['shown'] and s['lines'] == 1 and s['auto'] and not s['blocking'], s['text'])
    page.screenshot(path=f"{OUT}/{view}-repeat.png")
    page.wait_for_timeout(400)
    check(view, 'repeat run: mine clock keeps running', st()['time'] > s['time'])
    page.wait_for_timeout(2600)
    check(view, 'repeat run: line goes away by itself', not st()['shown'])
    check(view, 'no page errors (repeat run)', not errors, '; '.join(errors[:3]))
    ctx.close()
    browser.close()


def local_two(pw, view):
    browser = pw.chromium.launch()
    ctx, page, errors, mobile = open_page(browser, view)
    st = lambda: page.evaluate(STATE)
    page.evaluate("localStorage.removeItem('deepclaw.guide.v1')")
    page.evaluate("chooseLocal(2)")
    page.wait_for_timeout(800)
    count = page.evaluate("currentPlayerCount")
    page.evaluate("startRun()")
    page.wait_for_function(LIFT_DONE, timeout=15000)
    page.wait_for_timeout(250)
    s = st()
    check(view, f'local {count}P: talk opens with the shared 3rd line', s['shown'] and s['blocking'] and s['lines'] == 3, s['text'][:16])
    page.screenshot(path=f"{OUT}/{view}-local2p-talk.png")
    page.keyboard.press('ArrowUp')  # P2 cast key
    page.wait_for_timeout(80)
    page.keyboard.press('ArrowUp')
    page.wait_for_timeout(80)
    s2 = st()
    p2hook = page.evaluate("Boolean(getOccupiedPlayers()[1]?.hook)")
    check(view, f'local {count}P: P2 cast key pages on, no P2 hook', s2['index'] == 1 and not p2hook, f"index={s2['index']} hook={p2hook}")
    page.keyboard.press('Escape')
    page.wait_for_timeout(200)
    check(view, f'local {count}P: Esc skips', not st()['shown'] and not page.evaluate("gamePaused"))
    check(view, 'no page errors (local)', not errors, '; '.join(errors[:3]))
    browser.close()


def online_two(pw, view):
    browser = pw.chromium.launch()
    ctx_a, a, err_a, mobile = open_page(browser, view)
    ctx_b, b, err_b, _ = open_page(browser, view)
    for p in (a, b):
        p.evaluate("localStorage.removeItem('deepclaw.guide.v1')")
    a.evaluate("document.getElementById('createRoom').click()")
    a.wait_for_function("online && document.getElementById('roomCode').value.length >= 4", timeout=10000)
    code = a.evaluate("document.getElementById('roomCode').value")
    b.evaluate(f"() => {{ const f = document.getElementById('roomCode'); f.value = '{code}'; document.getElementById('joinRoom').click(); }}")
    b.wait_for_function("online && online.hasState", timeout=10000)
    a.wait_for_function("online.isFull()", timeout=10000)
    a.wait_for_timeout(500)
    a.evaluate("online.send({ type: 'action', id: 'start-run' })")
    for p in (a, b):
        p.wait_for_function("chapter.phase === 'combat' && encounter && !(encounter.liftRemaining > 0)", timeout=15000)
    a.wait_for_timeout(400)
    sa, sb = a.evaluate(STATE), b.evaluate(STATE)
    check(view, 'online: both players see her line, auto, not blocking',
          sa['shown'] and sb['shown'] and sa['auto'] and sb['auto'] and not sa['blocking'] and not sb['blocking'], f"{sa['text'][:10]} | {sb['text'][:10]}")
    check(view, 'online: room has 3 full lines (first run)', sa['lines'] == 3 and sb['lines'] == 3, f"{sa['lines']} {sb['lines']}")
    a.screenshot(path=f"{OUT}/{view}-online-a.png")
    t0 = a.evaluate("combatTime")
    a.keyboard.press('KeyW') if not mobile else a.tap('#game')
    a.wait_for_timeout(700)
    t1 = a.evaluate("combatTime")
    hook = a.evaluate("Boolean(slots[online.slot]?.player?.hook)")
    check(view, 'online: room clock keeps running, cast works during her line', t1 > t0 and hook, f"t {t0:.2f}->{t1:.2f} hook={hook}")
    a.wait_for_timeout(5000)
    i = a.evaluate("MinerGuide.talking?.index ?? -1")
    check(view, 'online: lines page by themselves', i >= 1 or not a.evaluate(STATE)['shown'], f"index={i}")
    check(view, 'no page errors (online)', not err_a and not err_b, '; '.join((err_a + err_b)[:3]))
    browser.close()


with sync_playwright() as pw:
    for view in VIEWS:
        solo(pw, view)
    local_two(pw, VIEWS[0])
    online_two(pw, VIEWS[0])
    if len(VIEWS) > 2:
        online_two(pw, VIEWS[-1])

bad = [r for r in results if not r[2]]
json.dump([dict(view=v, name=n, ok=o, detail=d) for v, n, o, d in results], open(f"{OUT}/results.json", 'w'), ensure_ascii=False, indent=1)
print(f"{len(results) - len(bad)}/{len(results)} passed")
print('GUIDE CHECK ALL OK' if not bad else 'GUIDE CHECK FAILED')
