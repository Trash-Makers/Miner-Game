"""Walk the gold-miner UI screen by screen at several viewports, save screenshots
and report text overflow, clipped/off-screen text, non-pixel fonts and blurry sizes.

usage: python3 ui-audit.py <base-url> <out-dir> [viewport ...]   viewport like 1536x730 or 1536x730@1.25 (device pixel ratio)
"""
import json, sys, os
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2]
VIEWS = sys.argv[3:] or ['1920x945', '1536x730', '1366x657', '1280x593', '390x844']
os.makedirs(OUT, exist_ok=True)

DIAG = r"""
() => {
  const vw = innerWidth, vh = innerHeight;
  const out = { overflow: [], offscreen: [], fonts: {}, blurry: [], overlap: [] };
  const visible = el => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const label = el => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.classList.length) s += '.' + [...el.classList].slice(0, 3).join('.');
    return s;
  };
  const path = el => { const p = []; for (let e = el; e && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(label(e)); return p.join(' > '); };
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TITLE'].includes(el.tagName)) continue;
    if (el.closest('[hidden], dialog:not([open])')) continue;
    if (!visible(el)) continue;
    texts.push([n, el]);
  }
  const seen = new Set();
  for (const [n, el] of texts) {
    const s = getComputedStyle(el);
    const fam = s.fontFamily.split(',')[0].replace(/"/g, '').trim();
    out.fonts[fam] = (out.fonts[fam] || 0) + 1;
    if (fam !== 'DeepClaw Pixel' && out.fonts[fam] <= 6) (out.fonts['@' + fam] ||= []).push(path(el) + ' :: ' + n.textContent.trim().slice(0, 30));
    // effective pixel size after transforms
    const scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    // 按屏幕真实像素量：像素字 12 的整数倍最清楚；3 倍舞台的小字档是 18（1.5 倍），也算合格
    const eff = parseFloat(s.fontSize) * scale * devicePixelRatio;
    if (fam === 'DeepClaw Pixel' && Math.abs(eff / 6 - Math.round(eff / 6)) > 0.1 && !seen.has('b' + path(el))) {
      seen.add('b' + path(el));
      out.blurry.push(`${path(el)} :: ${eff.toFixed(1)}px :: ${n.textContent.trim().slice(0, 24)}`);
    }
    // text range rect vs clipping ancestors
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()];
    if (!rects.length) continue;
    const tr = rects.reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 });
    if (tr.l < -1 || tr.t < -1 || tr.r > vw + 1 || tr.b > vh + 1) {
      const k = 'o' + path(el);
      if (!seen.has(k)) { seen.add(k); out.offscreen.push(`${path(el)} :: [${tr.l|0},${tr.t|0},${tr.r|0},${tr.b|0}] :: ${n.textContent.trim().slice(0, 30)}`); }
    }
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const as = getComputedStyle(a);
      const clips = /(hidden|clip|auto|scroll)/.test(as.overflowX + as.overflowY);
      if (!clips) continue;
      const ar = a.getBoundingClientRect();
      const tol = 1.5 * (ar.width / (a.offsetWidth || ar.width) || 1);
      if (tr.r > ar.right + tol || tr.l < ar.left - tol || tr.b > ar.bottom + tol || tr.t < ar.top - tol) {
        const scrollable = /(auto|scroll)/.test(as.overflowX + as.overflowY);
        const k = 'c' + path(el);
        if (!seen.has(k)) {
          seen.add(k);
          out.overflow.push(`${scrollable ? '[scroll] ' : ''}${path(el)} clipped by ${label(a)} :: text[${tr.l|0},${tr.t|0},${tr.r|0},${tr.b|0}] box[${ar.left|0},${ar.top|0},${ar.right|0},${ar.bottom|0}] :: ${n.textContent.trim().slice(0, 30)}`);
        }
        break;
      }
    }
  }
  // overlapping buttons / labels
  const boxes = [...document.querySelectorAll('button, [role=button], .ui5-btn, h1, h2, h3, label')]
    .filter(e => !e.closest('[hidden], dialog:not([open])') && visible(e))
    .map(e => [e, e.getBoundingClientRect()]);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, ra] = boxes[i], [b, rb] = boxes[j];
    if (a.contains(b) || b.contains(a)) continue;
    const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
    const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ix > 3 && iy > 3) out.overlap.push(`${path(a)} [${a.textContent.trim().slice(0, 12)}] x ${path(b)} [${b.textContent.trim().slice(0, 12)}] ${ix|0}x${iy|0}`);
  }
  out.overlap = out.overlap.slice(0, 20);
  out.hscroll = document.documentElement.scrollWidth > vw + 1 ? document.documentElement.scrollWidth : 0;
  out.vscroll = document.documentElement.scrollHeight > vh + 1 ? document.documentElement.scrollHeight : 0;
  return out;
}
"""

def shot(page, view, name, report):
    page.wait_for_timeout(700)
    page.screenshot(path=os.path.join(OUT, f'{view}-{name}.png'))
    d = page.evaluate(DIAG)
    report[f'{view}/{name}'] = d

def run_view(pw, view, report):
    size, _, dpr = view.partition('@')
    w, h = map(int, size.split('x'))
    mobile = w < 700
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=float(dpr or 1),
                              has_touch=mobile, is_mobile=mobile)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(BASE + '/?seed=105', wait_until='networkidle')
    page.wait_for_function("document.fonts.check('12px \"DeepClaw Pixel\"')", timeout=10000)
    shot(page, view, '01-title', report)
    for sheet in ('settings', 'manual'):
        page.evaluate(f"document.querySelector('[data-shaft-sheet={sheet}]').click()")
        page.wait_for_timeout(1300)
        shot(page, view, f'02-sheet-{sheet}', report)
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
    page.evaluate("document.getElementById('shaftMulti').click()")
    shot(page, view, '02-sheet-multi', report)
    page.keyboard.press('Escape'); page.wait_for_timeout(300)
    page.evaluate("document.getElementById('shaftSolo').click()")
    page.wait_for_timeout(1500)
    shot(page, view, '03-crew-solo', report)
    # training combat
    page.evaluate("startRun()")
    page.wait_for_timeout(500)
    page.evaluate("encounter && (encounter.liftRemaining = 0)")
    page.wait_for_timeout(2500)
    shot(page, view, '04-training-combat', report)
    page.evaluate("completeNode('清理完毕。')")
    page.wait_for_timeout(4500)
    shot(page, view, '05-training-report', report)
    # jump to map
    page.evaluate("""() => { chapter.personalRewards = {}; chapter.current = null; encounter = null; resetArena();
      chapter.notice = '升降台抵达采矿区。'; chapter.phase = 'map'; renderChapter(); }""")
    page.wait_for_timeout(1500)
    shot(page, view, '06-map', report)
    # first available growth node -> combat with gear rack
    page.evaluate("""() => { const id = availableNodes()[0]; const node = chapter.route.find(n => n.id === id); enterNode(node); }""")
    page.wait_for_timeout(1500)
    shot(page, view, '07a-room-sign', report)
    page.keyboard.press('Enter'); page.wait_for_timeout(800)
    page.evaluate("encounter && (encounter.liftRemaining = 0)")
    page.wait_for_timeout(2500)
    page.evaluate("""() => { const p = getOccupiedPlayers()[0]; const m = (encounter.monsters || [])[0] || { x: 540, y: 330, r: 12 };
      addEffect({ kind: 'text', x: 540, y: 330, text: '骷髅 −24', color: '#ffa14f' });
      addEffect({ kind: 'text', x: 400, y: 400, text: '灼 −8', color: '#ff9188' }); }""")
    page.wait_for_timeout(200)
    shot(page, view, '07-combat', report)
    page.keyboard.press('r'); page.wait_for_timeout(300)
    shot(page, view, '07b-reroll-mode', report)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    page.evaluate("completeNode('清理完毕。')")
    page.wait_for_timeout(1500)
    shot(page, view, '08-report', report)
    # reward screen if present: click through report continue
    page.evaluate("""() => { const b = document.querySelector('#clearReport .chapter-action, #clearReport button'); b && b.click(); }""")
    page.wait_for_timeout(1500)
    shot(page, view, '09-reward', report)
    # special rooms
    for kind in ('shop', 'camp', 'shrine'):
        page.evaluate(f"""() => {{ chapter.personalRewards = {{}}; chapter.combatReport = null; chapter.current = null; encounter = null; resetArena();
          chapter.phase = 'map';
          const nodes = chapter.route;
          const node = nodes.find(n => n.type === '{kind}');
          if (!node) return;
          const orig = availableNodes; window.__forceAvail = node.id;
          chapter.current = node; chapter.notice = '';
          for (const p of getOccupiedPlayers()) prepareBuildRoom(p);
          if (node.type === 'shop') openShop();
          if (node.type === 'shrine') openShrine();
          chapter.phase = 'room'; renderChapter(); }}""")
        page.wait_for_timeout(1500)
        shot(page, view, f'10-room-{kind}', report)
    # pause + game over
    page.evaluate("""() => { chapter.current = null; encounter = null; resetArena(); chapter.phase = 'map'; renderChapter(); }""")
    page.wait_for_timeout(800)
    page.evaluate("chapter.current = chapter.route.find(n => n.type === 'hunt') || chapter.route[0]; failChapter()")
    page.wait_for_timeout(2500)
    shot(page, view, '11-gameover', report)
    report[f'{view}/errors'] = errors
    browser.close()

report = {}
with sync_playwright() as pw:
    for v in VIEWS:
        try:
            run_view(pw, v, report)
        except Exception as e:
            report[f'{v}/crash'] = repr(e)[:600]
json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), ensure_ascii=False, indent=1)
print('done', len(report))
