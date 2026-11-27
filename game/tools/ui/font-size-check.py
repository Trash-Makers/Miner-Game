"""Measure the two font fixes from agy's 8b6f244 acceptance at real window sizes.

1. Touch buttons (甩出 / 出钩 / 救援 / ◀ ▶): label font size, and whether the label's text box
   stays inside the button's content box (button minus its 6px border) and inside the window.
2. Small text tier: --hud-fs-s in combat, the stage key cap (.ui5-key) on the clear report,
   plus the stage --ks; reported in CSS px and in device px.

usage: python3 font-size-check.py <base-url> <out-dir> [view ...]
  view like 1920x945, 1536x730@1.25, 1366x1024@2t  (suffix t = touch device: has_touch + pointer coarse)
Default views cover phones, common desktop windows and big touch screens.
Exit code 1 if any touch label is clipped or any small text is below 12 device px.
"""
import json, os, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip('/')
OUT = sys.argv[2]
VIEWS = sys.argv[3:] or [
    '390x844@3t', '375x667@2t', '412x915@2.625t', '844x390@3t', '667x375@2t', '915x412@2.625t',
    '1920x945', '1536x730@1.25', '1366x657', '1280x593@1.5', '1920x1080', '2560x1305',
    '1920x1080t', '1366x1024@2t', '1024x1366@2t', '2560x1305t', '1920x945t', '1536x730@1.25t',
]
os.makedirs(OUT, exist_ok=True)


def parse(view):
    touch = view.endswith('t')
    v = view[:-1] if touch else view
    size, _, dpr = v.partition('@')
    w, h = map(int, size.split('x'))
    return w, h, float(dpr or 1), touch


MEASURE = r"""
() => {
  const vis = el => { if (!el || el.closest('[hidden]')) return false; const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const dpr = devicePixelRatio, vw = innerWidth, vh = innerHeight;
  const root = getComputedStyle(document.documentElement);
  const out = { dpr, tiers: MinerGameUI.textTiers(), vars: {}, buttons: [], small: {} };
  for (const v of ['--hud-fs-s', '--hud-fs', '--hud-fs-t', '--hud-ks', '--hud-ik']) out.vars[v] = root.getPropertyValue(v).trim();
  for (const b of document.querySelectorAll('#touchPad .touch-btn')) {
    if (!vis(b)) continue;
    const r = b.getBoundingClientRect(), s = getComputedStyle(b);
    const bl = parseFloat(s.borderLeftWidth), br = parseFloat(s.borderRightWidth), bt = parseFloat(s.borderTopWidth), bb = parseFloat(s.borderBottomWidth);
    const range = document.createRange(); range.selectNodeContents(b);
    const t = range.getBoundingClientRect();
    const box = { l: r.left + bl, r: r.right - br, t: r.top + bt, b: r.bottom - bb };
    // 横向按字的实际排版宽度；纵向按字号（像素字字形占满 1em，行框比字形高，不能拿行框量）
    const fs = parseFloat(s.fontSize), cy = (t.top + t.bottom) / 2;
    const clip = Math.max(0, box.l - t.left, t.right - box.r, box.t - (cy - fs / 2), (cy + fs / 2) - box.b);
    const off = Math.max(0, -t.left, t.right - vw, -t.top, t.bottom - vh, -r.left, r.right - vw, -r.top, r.bottom - vh);
    out.buttons.push({ label: b.textContent.trim(), fs: parseFloat(s.fontSize), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
      textW: +t.width.toFixed(1), clip: +clip.toFixed(1), off: +off.toFixed(1) });
  }
  const pick = sel => [...document.querySelectorAll(sel)].find(vis);
  for (const [k, sel] of [['tutorialLane', '.tutorial-lane'], ['deckReadout', '.deck-readout'], ['pauseBtn', '#pauseBtn'], ['guideName', '.guide-talk-name small']]) {
    const e = pick(sel); if (!e) continue;
    const r = e.getBoundingClientRect(); const fs = parseFloat(getComputedStyle(e).fontSize);
    out.small[k] = { css: +fs.toFixed(2), dev: +(fs * dpr).toFixed(1), off: +Math.max(0, r.right - vw, r.bottom - vh, -r.left, -r.top).toFixed(1) };
  }
  return out;
}
"""

STAGE = r"""
() => {
  const dpr = devicePixelRatio;
  const vis = el => { if (!el || el.closest('[hidden]')) return false; const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const st = [...document.querySelectorAll('.ui5-stage')].find(vis);
  if (!st) return null;
  const cs = getComputedStyle(st);
  const key = [...st.querySelectorAll('.ui5-key')].find(vis);
  const res = { px: cs.getPropertyValue('--px').trim(), ks: cs.getPropertyValue('--ks').trim(), kb: cs.getPropertyValue('--kb').trim() };
  if (key) { const s = getComputedStyle(key); const scale = key.getBoundingClientRect().width / key.offsetWidth; const eff = parseFloat(s.fontSize) * scale;
    res.keyCss = +eff.toFixed(2); res.keyDev = +(eff * dpr).toFixed(1); res.keyText = key.textContent.trim(); }
  return res;
}
"""


def run(pw, view):
    w, h, dpr, touch = parse(view)
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, has_touch=touch, is_mobile=touch and min(w, h) < 700)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:200]))
    page.goto(BASE + '/?seed=105', wait_until='networkidle')
    page.wait_for_function("document.fonts.check('12px \"DeepClaw Pixel\"')", timeout=10000)
    page.evaluate("document.getElementById('shaftSolo').click()"); page.wait_for_timeout(1200)
    page.evaluate("startRun()"); page.wait_for_timeout(500)
    page.evaluate("encounter && (encounter.liftRemaining = 0)"); page.wait_for_timeout(2000)
    if touch:
        page.touchscreen.tap(w // 2, 4)  # 打开触屏模式（顶栏，不出钩）
        page.wait_for_timeout(400)
    # 显示救援键一起量（平时隐藏）
    page.evaluate("document.querySelector('#touchPad .touch-rescue') && (document.querySelector('#touchPad .touch-rescue').hidden = false)")
    page.wait_for_timeout(200)
    m = page.evaluate(MEASURE)
    page.screenshot(path=os.path.join(OUT, f'{view}-combat.png'))
    page.evaluate("document.querySelector('#touchPad .touch-rescue') && (document.querySelector('#touchPad .touch-rescue').hidden = true)")
    page.evaluate("completeNode('清理完毕。')"); page.wait_for_timeout(4500)
    m['stage'] = page.evaluate(STAGE)
    page.screenshot(path=os.path.join(OUT, f'{view}-report.png'))
    m['errors'] = errors
    b.close()
    return m


res, bad = {}, []
with sync_playwright() as pw:
    for v in VIEWS:
        try:
            m = run(pw, v)
        except Exception as e:
            res[v] = {'crash': repr(e)[:400]}; bad.append(f'{v}: crash'); continue
        res[v] = m
        for bt in m['buttons']:
            if bt['clip'] > 0.5 or bt['off'] > 0.5: bad.append(f"{v}: {bt['label']} clip {bt['clip']} off {bt['off']}")
        for k, s in m['small'].items():
            if s['dev'] < 11.5: bad.append(f'{v}: {k} {s["dev"]} dev px')
        if m['errors']: bad.append(f'{v}: errors {m["errors"]}')
        btn = ' '.join(f"{b['label']}{b['fs']:.0f}/{b['w']:.0f}x{b['h']:.0f}{'!' if b['clip'] > .5 or b['off'] > .5 else ''}" for b in m['buttons'])
        sm = m['small'].get('tutorialLane') or m['small'].get('pauseBtn') or {}
        st = m['stage'] or {}
        print(f"{v:16} small {m['tiers']['small']:.2f}css/{m['tiers']['small'] * m['dpr']:.0f}dev big {m['tiers']['big']:.1f} "
              f"| hud-small {sm.get('css')}css | stage px {st.get('px')} ks {st.get('ks')} key {st.get('keyDev')}dev | {btn}")
json.dump(res, open(os.path.join(OUT, 'font-size-check.json'), 'w'), ensure_ascii=False, indent=1)
print('FAIL' if bad else 'PASS', *bad, sep='\n  ')
sys.exit(1 if bad else 0)
