/*
 * 深坑掘金团 · UI v5 像素界面逻辑
 * agy 实现，基于 claude 的 ui-v5-guide-claude/mockups/index.html 移植为可被
 * 现有游戏循环挂接的独立模块，不依赖 index.html / miner-build-game.js 里的内部变量名。
 *
 * 用法：<script src="ui-v5/miner-ui-v5.js"></script>，暴露全局 window.MinerUIv5。
 * 所有 renderXxx 函数都是「传数据进来、把 DOM 画出来、回调把交互结果带出去」，
 * 不读取任何 index.html 的全局变量；真实数据从 gpt 合并时在既有 render 函数里取好再传入。
 * 具体每个函数对应 README 第 3 节哪一屏、挂在哪个既有 id 上，见文件末尾的合并说明注释。
 */
(function (global) {
  'use strict';

  const KIT = (global.MinerUIv5Config && global.MinerUIv5Config.kitBase) || 'ui-v5/kit';
  const ART = (global.MinerUIv5Config && global.MinerUIv5Config.artBase) || 'miner-pixel-v2';
  // 角色头像/立绘用像素美术 v2；旧图还留在 miner-final-art-v1 里，回滚只改这一行。
  const CHAR_ART = (global.MinerUIv5Config && global.MinerUIv5Config.characterArtBase) || 'miner-pixel-v2';

  // Register the binary directly so Chromium uses the same pixel face on the game scenes and canvas.
  const fontUrl = new URL('fonts/deepclaw-pixel-12.woff2', document.currentScript.src);
  fetch(fontUrl).then(response => {
    if (!response.ok) throw new Error('Pixel font could not be loaded');
    return response.arrayBuffer();
  }).then(buffer => new FontFace('DeepClaw Pixel', buffer).load())
    .then(face => document.fonts.add(face)).catch(() => { /* The scene remains playable with its fallback font. */ });

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function avatarStyle(characterId) {
    // 没有单独指定头像目录时，走 MinerCharacterArt：新图加载失败会换回旧图
    const shared = !(global.MinerUIv5Config && global.MinerUIv5Config.characterArtBase) && global.MinerCharacterArt;
    const url = shared ? shared.url(characterId, 'avatar') : `${CHAR_ART}/characters/${characterId}/avatar.png`;
    return `background-image:url(${url})`;
  }
  // 数字/百分号加颜色强调，像素字体没有粗体
  function highlight(text) {
    return String(text ?? '').replace(/([+＋]?\d+(?:\.\d+)?%?)/g, '<b>$1</b>');
  }

  // 锻炉右边：和左边比，新出现的数字/字句包一层 .ui5-up（数字整块比，不会拆成半个数）
  function highlightUpgrade(before, after) {
    const split = text => String(text ?? '').match(/[+＋]?\d+(?:\.\d+)?%?|[\s\S]/g) ?? [];
    const a = split(before), b = split(after);
    const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    const isNum = t => /\d/.test(t);
    let out = '', run = '', i = 0;
    const flush = () => { if (run) out += `<span class="ui5-up">${run}</span>`; run = ''; };
    for (let j = 0; j < b.length;) {
      if (i < a.length && a[i] === b[j]) { flush(); out += isNum(b[j]) ? `<b>${b[j]}</b>` : b[j]; i++; j++; }
      else if (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1]) i++;
      else { run += isNum(b[j]) ? `<b>${b[j]}</b>` : b[j]; j++; }
    }
    flush();
    return out;
  }

  // 提示条里的 [Enter] [←] 写法换成像素键帽
  function keys(text) {
    return String(text ?? '').replace(/\[([^\]]+)\]/g, '<span class="ui5-key s">$1</span>');
  }

  // ---------------------------------------------------------------- 舞台整数缩放
  const fitted = new WeakMap();
  const reduceMotion = () => document.documentElement.classList.contains('ui5-reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sound = cue => global.minerAudio?.playUI(cue);

  function disableStage(container) {
    const stage = container.querySelector(':scope > .ui5-stage');
    if (!stage) return;
    stage.stopUi5?.();
    stage.stopUi5 = null;
    stage.onkeydownUi5 = null;
  }
  /**
   * 在 container 内部建立/复用一个 426x240 的 .ui5-stage 子舞台，按 container 的
   * 当前尺寸算出整数倍 --px 并居中。返回该 stage 元素。重复调用是安全的（增量更新）。
   * resize 时由调用方自己再次调用（或传 { autoResize:true } 让本函数自己挂 resize 监听，
   * 每个 container 只会挂一次)。
   */
  const coarsePointer = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : { matches: false };
  // 竖屏手机（和战斗画面的竖屏排版同一个条件）：支持竖排的画面（路线图、结算、选牌）不再塞进 426×240 的横版舞台，
  // 舞台改成跟屏幕一样大、每格 1 个 CSS 像素，按 .ui5-tall 的竖排样式重新摆放；其它画面照旧。
  const tallQuery = window.matchMedia ? window.matchMedia('(orientation: portrait) and (max-width: 560px)') : { matches: false };
  /**
   * 小字档（屏幕真实像素）：舞台每格 unitDev 个屏幕像素时，小字取 12 的整数倍（像素字最清楚）；
   * 整数倍不到舞台 4.5 格高时（只有 3 倍舞台会这样：12 像素只有 4 格），改用 1.5 倍档 18 像素（6 格）。
   * 1920×945、125% 缩放的 1536×730 这类非全屏窗口只能放下 3 倍舞台，小字从 12 升到 18。
   * 4 倍及以上照旧（4、5 倍 24，6 倍 36）；手机由 least（约 12 个 CSS 像素）兜底，不变。
   */
  function smallTextDev(unitDev, least) {
    const whole = 12 * Math.floor(unitDev / 2);
    return Math.max(12 * least, whole >= 4.5 * unitDev ? whole : 6 * unitDev);
  }
  function mountStage(container, opts) {
    opts = opts || {};
    let stage = container.querySelector(':scope > .ui5-stage');
    if (!stage) {
      stage = el('div', 'ui5-stage');
      stage.tabIndex = -1;
      container.innerHTML = '';
      container.appendChild(stage);
    }
    stage.ui5Tall = Boolean(opts.tall);
    // 每次都从容器里重新取舞台和竖排开关：resize 监听只挂一次，之后换画面也能按新画面的设置排
    const fit = () => {
      const stage = container.querySelector(':scope > .ui5-stage');
      if (!stage) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const tall = Boolean(stage.ui5Tall) && tallQuery.matches;
      stage.classList.toggle('ui5-tall', tall);
      if (tall) {
        for (const [name, value] of [['--px', 1], ['--kb', 1], ['--ks', 1], ['--portrait-inset', '0px']]) stage.style.setProperty(name, value);
        stage.style.width = `${w}px`;
        stage.style.height = `${h}px`;
        stage.style.left = stage.style.top = '0px';
        return;
      }
      stage.style.width = stage.style.height = '';
      const fitScale = Math.min(w / 426, h / 240);
      // 一律按屏幕真实像素取整：每个美术像素是整数个屏幕像素，字号是 12 屏幕像素的整数倍，
      // 手机、125%/150% 缩放的电脑上都不糊。最小一格按 1 个 CSS 像素算，字最小约 12 个 CSS 像素。
      const dpr = window.devicePixelRatio || 1;
      const least = Math.max(1, Math.round(dpr));
      const pxDev = Math.max(least, Math.floor(fitScale * dpr + 1e-6));
      // 竖屏窄手机（如 412 宽、2.625 倍屏）取整后会比屏幕宽一大截，按钮跑到屏幕外：
      // 这时画面退回每格 1 个 CSS 像素（和原来一样，最多横向拖一点），字号仍按屏幕像素取整
      const px = (426 * pxDev / dpr > w + 1 && pxDev > dpr) ? 1 : pxDev / dpr;
      stage.style.setProperty('--portrait-inset', Math.max(0, Math.floor((426 - w / px) / 2)) + 'px');
      const kb = Math.max(least, Math.floor(pxDev * 2 / 3)) / dpr;
      // 小字：3 倍舞台 18 像素，4、5 倍 24 像素，6 倍 36 像素（见 smallTextDev）
      const ks = smallTextDev(pxDev, least) / 12 / dpr;
      stage.style.setProperty('--px', px);
      stage.style.setProperty('--kb', kb);
      stage.style.setProperty('--ks', ks);
      stage.style.left = `${Math.floor((w - 426 * px) / 2 * dpr) / dpr}px`;
      stage.style.top = `${Math.max(0, Math.floor((h - 240 * px) / 2 * dpr) / dpr)}px`;
    };
    fit();
    if (opts.autoResize && !fitted.has(container)) {
      fitted.set(container, true);
      window.addEventListener('resize', fit);
    }
    return stage;
  }

  // ---------------------------------------------------------------- 1 路线图
  function hashNoise(x, y) {
    let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const DEFAULT_PAL = { rock: ['#17141f', '#1d1928', '#241f33', '#2c2640', '#352d4b'], strata: '#3e3458', glint: '#7fd6ff' };
  // 第 2 章「赤红熔岩」：岩层从焦黑转暗红，地层带是凝固的暗褐熔渣，矿点反光是炽热橙。
  const PAL_STAGE_2 = { rock: ['#1a0f0d', '#241310', '#331712', '#471c15', '#5e2217'], strata: '#3a140e', glint: '#ff8a3c' };
  // 第 3 章「青紫晶洞」：岩层从深蓝黑转向水晶蓝紫，地层带是暗紫脈带，矿点反光是结晶青。
  const PAL_STAGE_3 = { rock: ['#0d0f1f', '#121430', '#1a1a42', '#272259', '#382a72'], strata: '#241a4a', glint: '#8af0e6' };
  const PAL_BY_STAGE = [DEFAULT_PAL, PAL_STAGE_2, PAL_STAGE_3];
  /** 按章节序号（0=第1章…）取调色板，超出范围时循环复用最后一套。 */
  function paletteForStage(stage) { return PAL_BY_STAGE[Math.min(stage || 0, PAL_BY_STAGE.length - 1)]; }

  /**
   * 画矿井剖面画布。canvas 的 width 固定 220，height = bossRow*40+ 80 这类由 layout 决定的总高度。
   * @param {CanvasRenderingContext2D} g
   * @param {object} p
   *   route: 节点数组 {id,next:[id,...]}
   *   layout: { pos: {id:{x,y}}, height }
   *   path: 已走过的 id 数组（按顺序）
   *   available: 当前能走的 id 数组
   *   reachable: Set，还有机会走到的 id
   *   pal: 调色板（可选，章节换色；不传就用第 1 章的默认配色。gpt 接入时传
   *     MinerUIv5.paletteForStage(chapter.stage)（stage 从 0 开始数：0=第1章「暗岩矿脉」，
   *     1=第2章「赤红熔岩」，2=第3章「青紫晶洞」），也可以直接用 MinerUIv5.PAL_STAGE_1/2/3）
   */
  function drawMineShaft(g, p) {
    const c = g.canvas, w = c.width, h = c.height;
    const PAL = p.pal || DEFAULT_PAL;
    const route = p.route, layout = p.layout, path = p.path || [], available = p.available || [];
    const reach = p.reachable || new Set();
    const last = path[path.length - 1];
    const onPath = (a, b) => { const i = path.indexOf(a); return i >= 0 && path[i + 1] === b; };
    // 1) 岩层：2x2 值噪声 + 地层带 + 矿点
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const n = (hashNoise(x >> 3, y >> 3) * 0.6 + hashNoise(x >> 1, y >> 1) * 0.4);
      const band = Math.sin((y + Math.sin(x / 23) * 6) / 48 * Math.PI * 2) > 0.92;
      g.fillStyle = band ? PAL.strata : PAL.rock[Math.min(4, Math.floor(n * 5))];
      g.fillRect(x, y, 2, 2);
    }
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(hashNoise(i, 7) * w), y = Math.floor(hashNoise(i, 9) * h);
      g.fillStyle = i % 9 ? '#5a4c7a' : PAL.glint; g.fillRect(x, y, 1, 1);
    }
    // 2) 灯光只压岩石（4x4 Bayer 抖动，最暗 75%）
    const lights = path.map(id => ({ ...layout.pos[id], r: 30 }));
    if (last) lights.push({ ...layout.pos[last], r: 56 });
    else route.filter(n => n.depth === 0).forEach(n => lights.push({ ...layout.pos[n.id], r: 44 }));
    route.filter(n => available.includes(n.id)).forEach(n => lights.push({ ...layout.pos[n.id], r: 26 }));
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    g.fillStyle = '#0d0b14';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let lit = 0;
      for (const l of lights) { const d = Math.hypot(x - l.x, y - l.y) / l.r; if (d < 1) lit = Math.max(lit, 1 - d * d); }
      const dark = 0.75 * (1 - Math.min(1, lit * 1.6));
      if (dark * 16 > bayer[(y & 3) * 4 + (x & 3)] + 0.5) g.fillRect(x, y, 1, 1);
    }
    // 3) 主井
    const sx = 110 - 8;
    g.fillStyle = '#050408'; g.fillRect(sx, 0, 16, h);
    g.fillStyle = '#3a2418'; g.fillRect(sx, 0, 2, h); g.fillRect(sx + 14, 0, 2, h);
    for (let y = 4; y < h; y += 16) { g.fillStyle = '#6b4128'; g.fillRect(sx, y, 16, 2); g.fillStyle = '#9a6238'; g.fillRect(sx, y, 16, 1); }
    g.fillStyle = '#4a5266'; g.fillRect(sx + 5, 0, 1, h); g.fillRect(sx + 10, 0, 1, h);
    // 4) 巷道（画在雾上面，走向始终看得清）
    const line = (a, b, fn) => {
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
      for (let s = 0; s <= steps; s++) { const t = s / steps; fn(Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t), s); }
    };
    const edges = route.flatMap(n => n.next.map(id => ({ a: n.id, b: id })));
    const live = e => (path.includes(e.a) && (onPath(e.a, e.b) || (e.a === last && available.includes(e.b)))) ||
      (reach.has(e.a) && reach.has(e.b)) || (!last && route.find(n => n.id === e.a)?.depth === 0);
    for (const e of edges) line(layout.pos[e.a], layout.pos[e.b], (x, y) => { g.fillStyle = live(e) ? '#5a4c7a' : '#241f33'; g.fillRect(x - 5, y - 5, 10, 10); });
    for (const e of edges) line(layout.pos[e.a], layout.pos[e.b], (x, y) => { g.fillStyle = '#050408'; g.fillRect(x - 4, y - 4, 8, 8); });
    // 5) 走过铺铁轨挂灯；下一步能走画虚线
    for (const e of edges) {
      const walked = onPath(e.a, e.b), open = e.a === last && available.includes(e.b);
      line(layout.pos[e.a], layout.pos[e.b], (x, y, s) => {
        if (walked) { g.fillStyle = s % 3 ? '#7a8399' : '#6b4128'; g.fillRect(x, y + 2, 1, 1); if (s % 12 === 6) { g.fillStyle = '#ffd98a'; g.fillRect(x, y - 3, 1, 2); } }
        else if (open && s % 4 < 2) { g.fillStyle = '#c27a45'; g.fillRect(x, y + 2, 1, 1); }
      });
    }
  }

  /**
   * 渲染整张路线图屏幕（矿井剖面 + 节点 + 左栏 + 右栏信息卡）。
   * @param {HTMLElement} container 挂载点（会被整体接管，内部建 426x240 子舞台）；对应既有 #routeMap。
   * @param {object} data
   *   route, layout（{pos,height}）, path, available, reachable（Set）, bossRow
   *   chapterLabel, depthOfRow(row)=>number
   *   crew: [{ id, name, oilCurrent, oilMax }]
   *   sel: 当前键盘高亮的 available 下标
   *   canEnter: boolean（online && !online.canLead() 时为 false）
   *   getNodeView(node) => { name, icon, desc, previewHtml, oilCost, lowOilNames:[...], rewardText }
   *   legend: [{ icon, label }]
   * @param {object} handlers { onHoverNode(node), onEnter(nodeId), onWheel(deltaY) }
   */
  function renderRouteMap(container, data, handlers) {
    handlers = handlers || {};
    disableStage(container);
    const stage = mountStage(container, { autoResize: true, tall: true });
    stage.classList.add('ui5-map-root');
    if (!stage.querySelector('.ui5-map-view')) {
      stage.innerHTML = `
        <div class="ui5-map-view"><div class="ui5-map-world"><canvas id="routeLines" class="ui5-map-canvas" aria-hidden="true"></canvas><canvas class="ui5-vote-ropes" aria-hidden="true" hidden></canvas></div></div>
        <div class="ui5-mfade-top"></div><div class="ui5-mfade-bot"></div>
        <div class="ui5-map-left"><div class="ui5-plank ui5-chap-plate"></div></div>
        <div class="ui5-depth"><div class="bar"></div></div>
        <div class="ui5-crew-list"></div>
        <div class="ui5-vote-hud ui5-plank" hidden>
          <div class="ui5-vote-title"><span>全队选路</span><b></b></div>
          <div class="ui5-vote-clock" aria-hidden="true"><i></i></div>
          <button type="button" class="ui5-btn"><span>咬牙拉 <span class="ui5-key s">空格</span></span><small class="s"></small></button>
          <div class="ui5-vote-status s"></div>
        </div>
        <div class="ui5-paper ui5-node-info"></div>
        <button type="button" class="ui5-btn abs ui5-go-btn" style="left:326px;top:140px;width:96px"></button>
        <div class="ui5-legend s"></div>
        <div class="ui5-hintbar s"></div>`;
    }
    const canvas = stage.querySelector('.ui5-map-canvas');
    const ropeCanvas = stage.querySelector('.ui5-vote-ropes');
    const world = stage.querySelector('.ui5-map-world');
    canvas.width = 220; canvas.height = data.layout.height;
    world.style.width = '220px';

    drawMineShaft(canvas.getContext('2d'), data);

    world.querySelectorAll('.ui5-node,.ui5-crew-marker').forEach(n => n.remove());
    const byId = new Map(data.route.map(n => [n.id, n]));
    const voteButtons = new Map();
    for (const n of data.route) {
      const p = data.layout.pos[n.id];
      const size = n.type === 'boss' ? 30 : 22;
      const b = el('button', 'ui5-node');
      b.type = 'button';
      b.dataset.node = n.id;
      b.style.left = `${p.x - size / 2}px`; b.style.top = `${p.y - size / 2}px`;
      b.classList.toggle('boss', n.type === 'boss');
      b.classList.toggle('done', data.path.includes(n.id));
      b.classList.toggle('cur', data.path[data.path.length - 1] === n.id);
      const isNext = data.available.includes(n.id);
      b.classList.toggle('next', isNext);
      b.classList.toggle('sel', data.available[data.sel] === n.id);
      b.classList.toggle('unreachable', !data.reachable.has(n.id) && !data.path.includes(n.id));
      b.tabIndex = isNext ? 0 : -1;
      b.setAttribute('aria-disabled', String(!(isNext && data.canEnter !== false)));
      const view = data.getNodeView ? data.getNodeView(n) : { icon: '' };
      if (view.icon) { const img = el('img'); img.src = view.icon; img.alt = ''; b.appendChild(img); }
      if (view.revealed) b.append(el('span', 'ui5-revealed-mark', '?'));
      if (view.lean && !data.path.includes(n.id)) {
        const pip = el('span', 'ui5-lean');
        pip.style.setProperty('--lean', view.lean);
        b.append(pip);
      }
      if (isNext && data.voting) {
        const meter = el('span', 'ui5-vote-meter');
        meter.setAttribute('aria-hidden', 'true');
        meter.append(el('i'));
        b.append(meter);
        voteButtons.set(n.id, { button: b, bar: meter.firstChild, name: view.name });
      }
      b.setAttribute('aria-label', view.name || n.id);
      b.onmouseenter = b.onfocus = () => select(n.id);
      b.onclick = () => { if (isNext && data.canEnter !== false) descend(n.id); };
      world.appendChild(b);
    }
    const lastId = data.path[data.path.length - 1];
    const at = lastId ? data.layout.pos[lastId] : null;
    const marker = el('div', 'ui5-crew-marker');
    marker.style.left = `${(at ? at.x : 110) - 7}px`;
    const firstRow = data.route.find(n => n.depth === 0);
    marker.style.top = `${at ? at.y - 26 : Math.max(12, (firstRow ? data.layout.pos[firstRow.id].y : 28) - 30)}px`;
    marker.classList.toggle('at-head', !at);
    const faces = new Map();
    data.crew.forEach(crew => {
      const face = el('div', 'ui5-marker-face');
      face.append(el('div'));
      face.firstChild.setAttribute('style', avatarStyle(crew.id));
      if (data.voting) {
        face.style.setProperty('--rope-ink', crew.color);
        faces.set(crew.slot, { face, color: crew.color });
      }
      marker.append(face);
    });
    world.appendChild(marker);
    let moving = false;
    let trip;
    let vote;
    function descend(id) {
      if (data.voting) {
        if (!vote?.result) handlers.onEnter?.(id);
        return;
      }
      if (moving) return;
      moving = true;
      const point = data.layout.pos[id];
      marker.style.left = (point.x - 7) + 'px';
      marker.style.top = (point.y - 26) + 'px';
      go.disabled = true;
      if (reduceMotion()) handlers.onEnter?.(id);
      else trip = setTimeout(() => handlers.onEnter?.(id), 320);
    }
    stage.stopUi5 = () => clearTimeout(trip);

    const row = byId.get(lastId)?.depth ?? 0;
    const bossRow = data.bossRow || 7;
    const rowNode = data.route.find(n => n.depth === row);
    // 竖屏的矿井视窗比 240 高：能往下拖的距离按视窗实际高度算
    const mapView = stage.querySelector('.ui5-map-view');
    const panMax = () => Math.max(0, data.layout.height - (mapView.clientHeight || 240));
    const y = data.preservePan && world.dataset.anchor === (lastId ?? '') ? Math.min(Number(world.dataset.y), panMax()) :
      Math.max(0, Math.min(panMax(), (rowNode ? data.layout.pos[rowNode.id].y : 0) - 70));
    world.dataset.anchor = lastId ?? '';
    world.style.transform = `translateY(${-y}px)`;

    const dep = stage.querySelector('.ui5-depth');
    dep.querySelectorAll('.tick,.lbl,.me').forEach(e => e.remove());
    for (let r = 0; r <= bossRow; r++) {
      const ty = Math.round(r / bossRow * 170) + 2;
      const t = el('div', 'tick'); t.style.top = `${ty}px`; dep.appendChild(t);
      if (r % 2 === 0 || r === bossRow) {
        const lb = el('div', 'lbl s', `${data.depthOfRow ? data.depthOfRow(r) : r * 45 + 40}`);
        lb.style.top = `${ty - 4}px`; dep.appendChild(lb);
      }
    }
    const me = el('div', 'me'); me.style.top = `${Math.round(row / bossRow * 170) - 1}px`; dep.appendChild(me);

    const chap = stage.querySelector('.ui5-chap-plate');
    chap.innerHTML = data.chapterLabel || '';

    const crewList = stage.querySelector('.ui5-crew-list');
    crewList.innerHTML = '';
    (data.crew || []).forEach(c => {
      const row2 = el('div', 'ui5-crew-row');
      row2.innerHTML = `<div class="face"><div style="${avatarStyle(c.id)}"></div></div><div class="nm"><div>${c.name}</div><div class="s dim">${c.oilCurrent}/${c.oilMax}</div></div>`;
      const bar = el('div', 'ui5-oilbar'); const filled = Math.round(c.oilCurrent / c.oilMax * 10);
      for (let i = 0; i < 10; i++) bar.appendChild(el('i', i < filled ? 'on' : ''));
      row2.appendChild(bar); crewList.appendChild(row2);
    });

    const legend = stage.querySelector('.ui5-legend'); legend.innerHTML = '';
    (data.legend || []).forEach(it => legend.appendChild(el('span', it.cls || '', `${it.html ?? `<img src="${it.icon}" alt="">`}${it.label}`)));

    const go = stage.querySelector('.ui5-go-btn');
    go.innerHTML = `${data.voting ? '甩钩' : '下井'} <span class="ui5-key s">Enter</span>`;
    let selected = data.available[data.sel] ?? data.available[0];
    const choose = () => { if (!go.disabled) descend(selected); };
    go.onclick = choose;
    function select(id, quietly = false) {
      const node = byId.get(id);
      if (!node) return;
      if (data.available.includes(id)) {
        if (selected !== id && !quietly) sound('uiMove');
        selected = id;
        world.querySelectorAll('[data-node]').forEach(button => button.classList.toggle('sel', button.dataset.node === id));
      }
      go.disabled = moving || Boolean(vote?.result) || !data.available.includes(id) || data.canEnter === false;
      renderNodeInfo(stage, node, data);
    }
    function pan(delta) {
      const at = Number(world.dataset.y ?? y);
      const next = Math.max(0, Math.min(panMax(), at + delta));
      world.dataset.y = next;
      world.style.transform = `translateY(${-next}px)`;
    }
    world.dataset.y = y;
    stage.querySelector('.ui5-hintbar').innerHTML = coarsePointer.matches ? (data.voting
      ? '点岔口甩钩　拉力高的岔口胜出　挂同一处可提前出发'
      : data.canEnter === false
      ? '等待房主选路　上下拖动往深处看'
      : '点岔口选路　点「下井」出发　上下拖动往深处看') : keys(data.voting
      ? '点岔口或按数字键甩钩　拉力高的岔口胜出　挂同一处可提前出发'
      : data.canEnter === false
      ? '等待房主选路　[↑][↓] / [滚轮] 往深处看'
      : '[←][→] 选岔口　[Enter] 下井　[↑][↓] / [滚轮] 往深处看');
    mapView.onwheel = e => { e.preventDefault(); pan(Math.sign(e.deltaY) * 34); };
    // 手指上下拖动看深处；拖过的那一下不算点岔口
    let drag = null;
    mapView.onpointerdown = e => { if (e.pointerType !== 'mouse') drag = { id: e.pointerId, y: e.clientY, moved: 0 }; };
    mapView.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const dy = (drag.y - e.clientY) / (parseFloat(stage.style.getPropertyValue('--px')) || 1);
      drag.y = e.clientY;
      drag.moved += Math.abs(dy);
      if (drag.moved > 6) pan(dy);
    };
    mapView.onpointerup = mapView.onpointercancel = e => {
      if (drag?.id !== e.pointerId) return;
      if (drag.moved > 6) {
        const eat = ev => { ev.stopPropagation(); ev.preventDefault(); };
        mapView.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => mapView.removeEventListener('click', eat, { capture: true }), 400);
      }
      drag = null;
    };
    stage.onkeydownUi5 = e => {
      if (vote && /^Digit[1-4]$/.test(e.code)) {
        const fork = vote.nodes[Number(e.code.at(-1)) - 1];
        if (fork && !e.repeat && !vote.result) { select(fork.id); descend(fork.id); }
        return Boolean(fork);
      }
      const button = e.target.closest('button');
      if (vote && e.code === 'Space' && (!button || stage.contains(button))) {
        if (!e.repeat && !heave.disabled) heave.click();
        return true;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        pan(e.key === 'ArrowUp' ? -28 : 28);
        return true;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const count = data.available.length;
        if (!count) return true;
        const step = e.key === 'ArrowRight' ? 1 : count - 1;
        select(data.available[(data.available.indexOf(selected) + step) % count]);
        return true;
      }
      if (e.key === 'Enter' && !e.target.closest('button')) { choose(); return true; }
      return false;
    };
    select(selected ?? lastId, true);

    const hud = stage.querySelector('.ui5-vote-hud');
    const heave = hud.querySelector('button');
    const heaveCost = heave.querySelector('small');
    const clock = hud.querySelector('.ui5-vote-title b');
    const clockBar = hud.querySelector('.ui5-vote-clock i');
    const status = hud.querySelector('.ui5-vote-status');
    const ctx = ropeCanvas.getContext('2d');
    ropeCanvas.width = canvas.width;
    ropeCanvas.height = canvas.height;
    ropeCanvas.hidden = hud.hidden = !data.voting;
    stage.classList.toggle('ui5-map-vote', data.voting);
    heave.onclick = () => handlers.onHeave?.();

    return next => {
      vote = next;
      if (!vote) return;
      const { me, result } = vote;
      const label = result ? '出发' : `${Math.ceil(vote.timeLeft)} 秒`;
      if (clock.textContent !== label) clock.textContent = label;
      clockBar.style.width = result ? '100%' : `${100 * vote.timeLeft / vote.window}%`;
      hud.classList.toggle('is-overtime', vote.extended > 0);
      heave.disabled = Boolean(result || !me?.latched || !me.heavesLeft || me.heaveCd > 0 || !me.canPay);
      heaveCost.textContent = `−3 灯油 · 剩 ${me?.heavesLeft ?? 0} 次`;
      const hint = result ? '岔口已选定' :
        [vote.extended > 0 && '加时 +5 秒', me?.headStart && '先手 +3 秒',
          me?.heavesLeft && me.heaveCd > 0 ? `冷却 ${Math.ceil(me.heaveCd)} 秒` :
            me?.latched && !me.canPay ? '灯油不够' : !me?.target ? '点岔口甩钩' : ''].filter(Boolean).join(' · ');
      if (status.textContent !== hint) status.textContent = hint;
      if (result) {
        go.disabled = true;
        select(result.winner, true);
      }

      ctx.clearRect(0, 0, ropeCanvas.width, ropeCanvas.height);
      for (const [index, fork] of vote.nodes.entries()) {
        const { button, bar, name } = voteButtons.get(fork.id);
        const share = Math.round(100 * fork.share);
        const title = `${index + 1} · ${name} · 拉力 ${share}%`;
        bar.style.width = `${share}%`;
        button.classList.toggle('vote-leading', fork.leading);
        button.classList.toggle('vote-winner', result?.winner === fork.id);
        button.setAttribute('aria-pressed', String(me?.target === fork.id));
        if (button.getAttribute('aria-label') !== title) button.setAttribute('aria-label', title);
        if (result) button.setAttribute('aria-disabled', 'true');
        const point = data.layout.pos[fork.id];
        fork.ropes.forEach((rope, i) => {
          const { face, color } = faces.get(rope.slot);
          const x = marker.offsetLeft + face.offsetLeft + face.offsetWidth / 2;
          const y = marker.offsetTop + face.offsetTop + face.offsetHeight;
          const endX = point.x + (i - (fork.ropes.length - 1) / 2) * 5;
          const endY = point.y - (button.classList.contains('boss') ? 16 : 12);
          drawVoteRope(ctx, x, y, endX, endY, color, rope);
        });
      }
    };
  }

  function drawVoteRope(g, x, y, endX, endY, color, rope) {
    const dx = (endX - x) * rope.reach;
    const dy = (endY - y) * rope.reach;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    for (let i = 0; i <= steps; i++) {
      if (!rope.latched && i % 5 >= 3) continue;
      const a = Math.round(x + dx * i / steps);
      const b = Math.round(y + dy * i / steps);
      g.fillStyle = '#110e19';
      g.fillRect(a - 1, b - 1, 3, 3);
    }
    g.fillStyle = color;
    for (let i = 0; i <= steps; i++) {
      if (rope.latched || i % 5 < 3) g.fillRect(Math.round(x + dx * i / steps), Math.round(y + dy * i / steps), 1, 1);
    }
    const tipX = Math.round(x + dx);
    const tipY = Math.round(y + dy);
    g.fillRect(tipX - 2, tipY, 5, 1);
    g.fillRect(tipX - 2, tipY - 2, 1, 2);
    g.fillRect(tipX + 2, tipY - 2, 1, 2);
    g.fillStyle = '#fff0cc';
    g.fillRect(tipX, tipY - 2, 1, 2);
  }
  function renderNodeInfo(stage, node, data) {
    const box = stage.querySelector('.ui5-node-info');
    if (!node || !box) return;
    const view = data.getNodeView ? data.getNodeView(node) : {};
    const preview = view.previewHtml || '';
    const oilRow = view.oilCost
      ? `<div class="row"><img src="${KIT}/ico-oil.png" alt=""><span>${view.oilCost}</span></div>` +
        (view.lowOilNames?.length ? `<div class="row s" style="color:#a3302c">${view.lowOilNames.join('、')} 会倒地</div>` : '')
      : '<div class="row">免费进入</div>';
    box.innerHTML = `<h3><img src="${view.icon || ''}" alt="">${view.name || ''}</h3>
      <div>${view.desc || ''}</div>
      <div class="s" style="color:#7a6448">井深 ${view.depthLabel || ''} m · ${node.branch ? '支巷' : '主井'}</div><hr>
      ${preview}${preview ? '<hr>' : ''}${oilRow}<hr>
      <div class="row"><img src="${KIT}/ico-card.png" alt=""><span>${view.rewardText || ''}</span></div>`;
  }

  // ---------------------------------------------------------------- 确认框：领奖励、买东西前先问一句
  /**
   * 在舞台上盖一层确认框。确认才调 onConfirm，取消、Esc、点框外都原样关掉，什么都不改。
   * @param {HTMLElement} stage mountStage() 返回的舞台
   * @param {object} opts
   *   title（如「放进牌组？」）、name（卡名 / 装备名，大字显示）、lines（[html] 价格、余额等，可省）
   *   confirmLabel / cancelLabel（默认「确认」「取消」）、onConfirm()、onCancel()、returnFocus（关掉后回到哪个元素）
   * @returns {Function} close()，关掉但不触发任何回调
   */
  // 确认框里的换装对比：换下谁、共鸣怎么变（装备才有）
  function gearLines(entry) {
    const out = [];
    if (entry.swapHtml) out.push(`<span class="gd">${entry.swapHtml}</span>`);
    if (entry.resHtml) out.push(`<span class="gd">${entry.resHtml}</span>`);
    return out;
  }
  function openConfirm(stage, opts) {
    stage.ui5CloseConfirm?.();
    const veil = el('div', 'ui5-confirm');
    const box = el('div', 'ui5-paper ui5-confirm-box');
    const titleId = `ui5Confirm${Math.random().toString(36).slice(2, 8)}`;
    veil.setAttribute('role', 'dialog');
    veil.setAttribute('aria-modal', 'true');
    veil.setAttribute('aria-labelledby', titleId);
    box.innerHTML = `<div class="ui5-confirm-title" id="${titleId}"></div><div class="ui5-confirm-name"></div>
      <div class="ui5-confirm-lines">${(opts.lines || []).map(line => `<div>${line}</div>`).join('')}</div>
      <div class="ui5-confirm-actions">
        <button type="button" class="ui5-btn yes"><span class="label"></span><span class="ui5-key s kbd-only">Enter</span></button>
        ${opts.extra ? `<button type="button" class="ui5-btn alt"><span class="label"></span><span class="ui5-key s kbd-only">${opts.extra.key.toUpperCase()}</span></button>` : ''}
        <button type="button" class="ui5-btn no"><span class="label"></span><span class="ui5-key s kbd-only">Esc</span></button>
      </div>`;
    box.querySelector('.ui5-confirm-title').textContent = opts.title || '确认？';
    box.querySelector('.ui5-confirm-name').textContent = opts.name ? `「${opts.name}」` : '';
    box.querySelector('.ui5-confirm-name').hidden = !opts.name;
    box.querySelector('.ui5-confirm-lines').hidden = !opts.lines?.length;
    const yes = box.querySelector('.yes');
    const no = box.querySelector('.no');
    // 第三颗按钮（比如商店的「留到下一家」）；确认键可以是灰的（买不起时只能留货）
    const alt = box.querySelector('.alt');
    yes.querySelector('.label').textContent = opts.confirmLabel || '确认';
    yes.disabled = Boolean(opts.confirmDisabled);
    no.querySelector('.label').textContent = opts.cancelLabel || '取消';
    if (alt) alt.querySelector('.label').textContent = opts.extra.label;
    const choices = [yes, alt, no].filter(button => button && !button.disabled);
    veil.append(box);
    stage.append(veil);
    const previousKeys = stage.onkeydownUi5;
    const opener = opts.returnFocus || (stage.contains(document.activeElement) ? document.activeElement : null);
    let open = true;
    function close() {
      if (!open) return;
      open = false;
      veil.remove();
      if (stage.onkeydownUi5 === onKey) stage.onkeydownUi5 = previousKeys;
      if (stage.ui5CloseConfirm === close) stage.ui5CloseConfirm = null;
      if (opener?.isConnected && !opener.disabled) opener.focus({ preventScroll: true });
      else if (stage.isConnected) stage.focus({ preventScroll: true });
    }
    function confirm() {
      if (!open || yes.disabled) return;
      close();
      opts.onConfirm?.();
    }
    function cancel() {
      if (!open) return;
      sound('uiCancel');
      close();
      opts.onCancel?.();
    }
    function extra() {
      if (!open || !alt) return;
      close();
      opts.extra.onClick?.();
    }
    function onKey(e) {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (e.repeat) return true;
      if (key === 'Escape' || key === 'Backspace' || key === 'n') cancel();
      else if (key === 'Enter' || key === ' ') (document.activeElement === no ? cancel : document.activeElement === alt ? extra : confirm)();
      else if (key === 'y') confirm();
      else if (alt && key === opts.extra.key) extra();
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(key)) {
        const back = key === 'ArrowLeft' || key === 'ArrowUp' || (key === 'Tab' && e.shiftKey);
        const at = choices.indexOf(document.activeElement);
        choices[(at + (back ? choices.length - 1 : 1)) % choices.length].focus({ preventScroll: true });
        sound('uiMove');
      }
      return true; // 框开着时其它键都不往下传
    }
    yes.onclick = confirm;
    no.onclick = cancel;
    if (alt) alt.onclick = extra;
    veil.onclick = e => { if (e.target === veil) cancel(); };
    stage.onkeydownUi5 = onKey;
    stage.ui5CloseConfirm = close;
    sound('uiMove');
    choices[0].focus({ preventScroll: true });
    return close;
  }

  // ---------------------------------------------------------------- 2/3 选牌与道具
  const RARITY_FRAME ={ common: 'common', uncommon: 'uncommon', rare: 'rare', curse: 'curse', boss: 'boss', mythic: 'boss' };
  function renderCardChoices(container, data, handlers) {
    disableStage(container);
    const stage = mountStage(container, { autoResize: true, tall: true });
    const items = data.displayItems;
    stage.innerHTML = `
      <img class="ui5-bg-art" src="${ART}/screens/${items ? 'route' : 'report'}.png" alt="">
      <div class="ui5-shade"></div>
      ${items ? '<div class="ui5-floorline"></div>' : ''}
      <div id="rewardTitle" class="ui5-plank ui5-title-plate"><div>${data.titleText}</div></div>
      <div class="ui5-beam" style="top:34px"></div>
      <button id="rewardRecipient" type="button" class="ui5-who"></button>
      ${data.tallyHtml ? `<div id="rewardTally" class="ui5-paper ui5-tally s" role="note">${data.tallyHtml}</div>` : ''}
      <div id="rewardChoices" class="${items ? 'ui5-ped-row' : 'ui5-card-row'}"></div>
      <div class="ui5-hook"><div class="rope"></div><div class="claw"></div></div>
      <div id="rewardHelp" class="ui5-paper ui5-helpnote s" hidden></div>
      <button type="button" class="ui5-helpbtn s" aria-controls="rewardHelp" aria-expanded="false">
        <img src="${ART}/ui/small-lantern.png" alt="">说明 <span class="ui5-key s">H</span>
      </button>
      ${handlers && handlers.onDeck ? '<button type="button" class="ui5-helpbtn ui5-deckbtn s" aria-haspopup="dialog">牌组 <span class="ui5-key s">C</span></button>' : ''}
      ${(data.canSkip ?? !items) ? '<button id="skipReward" type="button" class="ui5-tag ui5-skip-btn"></button>' : ''}
      ${data.reroll ? '<button id="rerollReward" type="button" class="ui5-tag ui5-reroll-btn"></button>' : ''}
      ${data.receipt ? `<div class="ui5-receipt s" role="status">${data.receipt}</div>` : ''}
      <div class="ui5-hintbar s">${keys(data.subText || '[1][2][3] 选牌　[←][→] 切换　[Enter] 确认')}</div>`;

    const players = data.players;
    const recipient = players.find(p => p.slot === data.recipientSlot) ?? players[0];
    const who = stage.querySelector('.ui5-who');
    who.innerHTML = `<div class="face"><div style="${avatarStyle(recipient.avatarId)}"></div></div>
      <div><div>${recipient.label}</div><div class="s dim">${players.length > 1 ? data.teamHint : '牌组 ' + recipient.deckCount + ' 张'}</div></div>`;
    function cycleRecipient() {
      if (busy || players.length < 2) return;
      const next = players[(players.indexOf(recipient) + 1) % players.length];
      sound('uiMove');
      handlers.onRecipientChange(next.slot);
    }
    who.disabled = players.length < 2;
    who.onclick = cycleRecipient;

    const row = stage.querySelector('#rewardChoices');
    // 刚重摇过：新的一组从上面落下来
    if (data.reroll?.rerolls) row.classList.add('rerolled');
    const choices = data.choices;
    const buttons = choices.map((choice, index) => {
      const button = el('button', items ? 'ui5-ped' : `ui5-card ${RARITY_FRAME[choice.rarity] || 'common'}`);
      button.type = 'button';
      button.dataset.reward = choice.id;
      button.dataset.rarity = choice.rarity;
      if (items) {
        const gap = choices.length > 2 ? 7 : 22;
        button.style.left = `${(426 - 132 * choices.length - gap * (choices.length - 1)) / 2 + (132 + gap) * index}px`;
        if (choice.color) button.style.setProperty('--gear-tint', choice.color);
        button.style.top = '36px';
        // 新图标：18 格像素图放大 2 倍摆在展台上；石台左下角挂着会被换下的那件（或空部位的影子）
        const art = choice.iconHtml ? choice.iconHtml.replace('class="gi"', 'class="gi item"') : `<img class="item" src="${choice.artUrl}" alt="">`;
        const old = choice.swap?.icon ? `<div class="swap-old is-${choice.swap.kind}" title="${choice.swap.html.replace(/<[^>]+>/g, '')}">${choice.swap.icon}</div>` : '';
        button.innerHTML = `<div class="glow"></div>${art}<div class="ui5-stone base"></div>${old}
          <div class="ui5-paper info"><h4>${choice.name}</h4>
          <div class="chips s">${choice.tags.map(tag => `<span class="ui5-chip">${tag}</span>`).join('')}
          <span class="ui5-chip">${choice.rarityLabel}</span></div>
          ${choice.swapHtml ? `<div class="gd s">${choice.swapHtml}${choice.resHtml || ''}</div>` : ''}
          <div class="txt">${highlight(choice.text)}</div></div>`;
      } else {
        const left = (426 - (104 + 124 * (choices.length - 1))) / 2 + 124 * index;
        for (const offset of [20, 83]) {
          const chain = el('div', 'ui5-chain');
          chain.style.cssText = `left:${left + offset}px;top:44px;height:12px`;
          row.append(chain);
        }
        button.style.left = `${left}px`;
        button.style.top = '54px';
        button.innerHTML = `<div class="cost">${choice.cost}</div><div class="name">${choice.name}</div>
          <div class="type s ${choice.type}">${choice.typeLabel}</div><div class="art"><img src="${choice.artUrl}" alt=""></div>
          <div class="ui5-paper desc">${highlight(choice.text)}</div>
          <div class="rar s dim">${choice.rarityLabel}<span class="kbd-only"> · <span class="ui5-key s">${index + 1}</span></span></div>`;
      }
      button.onmouseenter = button.onfocus = () => mark(index);
      button.onclick = () => pick(index);
      row.append(button);
      return button;
    });

    let selected = 0;
    let busy = false;
    let timer;
    function mark(index) {
      if (busy || !buttons[index]) return;
      if (selected !== index) sound('uiMove');
      selected = index;
      buttons.forEach((button, i) => button.classList.toggle('sel', i === index));
    }
    function commit(id, cue, delay = 0) {
      if (busy) return;
      busy = true;
      sound(cue);
      timer = setTimeout(() => id === 'skip' ? handlers.onSkip() : handlers.onPick(id), reduceMotion() ? 0 : delay);
    }
    // 先弹确认框写清楚拿的是哪张，确认了才放动画、领走；取消就什么都不变
    function pick(index) {
      const button = buttons[index];
      if (busy || !button) return;
      mark(index);
      const choice = choices[index];
      const tags = items ? [...(choice.tags || []), choice.rarityLabel] : [choice.typeLabel, `${choice.cost} 矿能`, choice.rarityLabel];
      openConfirm(stage, {
        title: items ? (data.canSkip === false ? '收下这件遗物？' : '收下这件装备？') : '把这张牌放进牌组？',
        name: choice.name,
        lines: [tags.filter(Boolean).join(' · '), ...gearLines(choice), data.confirmNote || ''].filter(Boolean),
        confirmLabel: items ? '确认收下' : '确认放入',
        returnFocus: button,
        onConfirm: () => take(index),
      });
    }
    function take(index) {
      const button = buttons[index];
      if (busy || !button) return;
      if (items) {
        buttons.forEach((other, i) => other.classList.add(i === index ? 'taken' : 'dimmed'));
        commit(choices[index].id, 'relicTake', 340);
      } else {
        const hook = stage.querySelector('.ui5-hook');
        hook.style.left = `${button.offsetLeft + 48}px`;
        hook.classList.add('on', 'grabbing');
        button.classList.add('hooked');
        commit(choices[index].id, 'cardPick', 560);
      }
    }
    const help = stage.querySelector('#rewardHelp');
    const helpButton = stage.querySelector('.ui5-helpbtn');
    help.innerHTML = data.helpLines.map(([label, line]) => `<p><b>${label}</b>　${line}</p>`).join('');
    function toggleHelp() {
      help.hidden = !help.hidden;
      helpButton.setAttribute('aria-expanded', String(!help.hidden));
    }
    helpButton.onclick = toggleHelp;
    const deckButton = stage.querySelector('.ui5-deckbtn');
    if (deckButton) deckButton.onclick = () => { if (!busy) handlers.onDeck(); };
    const skip = stage.querySelector('#skipReward');
    function skipCards() {
      if (busy || !skip) return;
      openConfirm(stage, {
        title: items ? '放弃这些装备？' : '这几张牌都不要了？',
        name: `换 ${data.skipGoldText}`,
        confirmLabel: '确认放弃',
        returnFocus: skip,
        onConfirm() {
          if (busy) return;
          row.classList.add('skipping');
          commit('skip', 'cardSkip', 300);
        },
      });
    }
    if (skip) {
      skip.innerHTML = `${items ? '放弃装备' : '扔进渣堆'} ${data.skipGoldText} <span class="ui5-key s">S</span>`;
      skip.onclick = skipCards;
    }
    const reroll = stage.querySelector('#rerollReward');
    function rerollChoices() {
      if (busy || !reroll) return;
      if (!data.reroll.afford) { sound('uiCancel'); reroll.classList.remove('nope'); void reroll.offsetWidth; reroll.classList.add('nope'); return; }
      busy = true;
      row.classList.add('rerolling');
      sound('uiConfirm');
      timer = setTimeout(() => {
        handlers.onReroll();
        // 成功会整块重画；没换成（联机丢包、池子抽不满）就把按钮还回来
        timer = setTimeout(() => { busy = false; row.classList.remove('rerolling'); }, 1500);
      }, reduceMotion() ? 0 : 160);
    }
    if (reroll) {
      reroll.innerHTML = `重摇 <b>${data.reroll.label}</b> <span class="ui5-key s">R</span>`;
      reroll.title = data.reroll.title;
      reroll.classList.toggle('poor', !data.reroll.afford);
      reroll.setAttribute('aria-disabled', String(!data.reroll.afford));
      reroll.onclick = rerollChoices;
      // 横屏贴在「放弃」左边：放弃的宽度跟着金额和字号变，量出来再摆；竖屏交给样式表摞上去
      const place = () => {
        if (!skip || stage.classList.contains('ui5-tall')) { reroll.style.right = ''; return; }
        if (!skip.offsetWidth) return;
        reroll.style.right = `${parseFloat(getComputedStyle(skip).right) + skip.offsetWidth + 4}px`;
      };
      place();
      if (typeof ResizeObserver === 'function') {
        const watch = new ResizeObserver(() => { if (!reroll.isConnected) watch.disconnect(); else place(); });
        watch.observe(skip || reroll);
        watch.observe(stage);
      }
    }
    stage.stopUi5 = () => clearTimeout(timer);
    mark(0);
    stage.onkeydownUi5 = e => {
      if (e.repeat && !['ArrowLeft', 'ArrowRight'].includes(e.key)) return false;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (buttons.length) {
          mark((selected + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length);
          if (!busy) buttons[selected].focus({ preventScroll: true });
        }
      } else if (/^[1-4]$/.test(e.key)) pick(Number(e.key) - 1);
      else if (e.key === 'Enter' && !e.target.closest('button')) pick(selected);
      else if (e.key.toLowerCase() === 'h') toggleHelp();
      else if (e.key.toLowerCase() === 's' && skip) skipCards();
      else if (e.key.toLowerCase() === 'r' && reroll) rerollChoices();
      else if (e.key === 'Tab' && !e.shiftKey && players.length > 1 && e.target === stage) cycleRecipient();
      else return false;
      return true;
    };
  }

  // ---------------------------------------------------------------- 4 结算
  function countUp(node, to, fmt, ms) {
    ms = ms || 420;
    const steps = 12; let s = 0;
    const t = setInterval(() => { s++; node.textContent = fmt(Math.round(to * s / steps)); if (s >= steps) clearInterval(t); }, ms / steps);
    return t;
  }
  /**
   * 收工结算黑板，对应既有 #clearReport / #clearReportTitle / #clearReportGold。
   * @param {HTMLElement} container
   * @param {object} data
   *   titleText（如 "收工清点 · 清剿守卫"）
   *   lines: [{ label, to, fmt(v)=>string }]  不含合计行
   *   totalLabel, totalTo, totalFmt
   *   stampText（"清场"/"挖完"/"收工"）
   *   crew: [{ id, name, label, share, barMaxShare, awards?: ['伤害最高'…], sub?: '伤害 212 · 收矿 3' }]（label 如 "甩 14 · 矿 71"）
   *   goldTotal, goldFmt
   * @param {object} handlers { onNext(), onDetail() }
   * @returns {{ finishNow: Function }} 可供 Enter 直接跳完所有动画
   */
  function renderClearBoard(container, data, handlers) {
    handlers = handlers || {};
    const stage = mountStage(container, { autoResize: true, tall: true });
    disableStage(container);
    stage.innerHTML = `
      <img class="ui5-bg-art" src="${ART}/screens/report.png" alt="">
      <div class="ui5-chalk ui5-board"></div>
      <div class="ui5-stamp"></div>
      <div class="ui5-paper ui5-crewpaper"><h3>谁出的力</h3><div class="ui5-crew-lines"></div></div>
      <div id="clearReportGold" class="ui5-goldline"><img src="${KIT}/ico-coin.png" alt=""><span class="t ui5-gold-num">+0</span><span class="ui5-gold-unit">金</span></div>
      <div class="ui5-coin-rain"></div>
      ${data.receipt ? `<div class="ui5-receipt s" role="status">${data.receipt}</div>` : ''}
      <button type="button" class="ui5-btn abs ui5-next-btn" style="left:300px;top:206px;width:116px">下一段 <span class="ui5-key s">Enter</span></button>
      <button type="button" class="ui5-tag abs ui5-detail-tag">矿工明细 <span class="ui5-key s">Tab</span></button>
      <div class="ui5-report-details ui5-paper" hidden></div>`;
    stage.querySelector('.ui5-goldline').style.cssText += ';position:absolute;left:254px;top:170px;width:162px;display:flex;align-items:center;gap:4px';
    const board = stage.querySelector('.ui5-board');
    board.innerHTML = `<h2 id="clearReportTitle">${data.titleText || ''}</h2><div class="ui5-board-lines"></div>`;
    // 印章盖在黑板上：放进黑板里，竖屏黑板换了位置印章也跟着走
    board.append(stage.querySelector('.ui5-stamp'));
    const lines = board.querySelector('.ui5-board-lines');
    const timers = [];
    (data.lines || []).forEach((ln, i) => {
      const line = el('div', 'line', `<span>${ln.label}</span><span class="v">${ln.fmt(0)}</span>`);
      lines.appendChild(line);
      timers.push(setTimeout(() => { line.classList.add('on'); sound('tallyTick'); timers.push(countUp(line.querySelector('.v'), ln.to, ln.fmt)); }, 300 + i * 370));
    });
    const total = el('div', 'line total', `<span>${data.totalLabel || '本段入库'}</span><span class="v">${data.totalFmt(0)}</span>`);
    lines.appendChild(total);
    const n = (data.lines || []).length;
    timers.push(setTimeout(() => {
      total.classList.add('on');
      timers.push(countUp(total.querySelector('.v'), data.totalTo, data.totalFmt, 700));
      timers.push(countUp(stage.querySelector('.ui5-gold-num'), data.goldTotal, data.goldFmt || data.totalFmt, 700));
      rain(stage);
      if (data.totalTo > 0) sound('coinRain');
    }, 300 + n * 370));
    let finished = false;
    timers.push(setTimeout(() => {
      stage.querySelector('.ui5-stamp').classList.add('on');
      finished = true;
      sound('stampSlam');
    }, 1040 + n * 370));
    stage.querySelector('.ui5-stamp').textContent = data.stampText || '';

    const clines = stage.querySelector('.ui5-crew-lines'); clines.innerHTML = '';
    const maxShare = Math.max(1, ...(data.crew || []).map(c => c.share || 0));
    (data.crew || []).forEach((c, i) => {
      const l = el('div', 'ui5-cline' + (c.best ? ' best' : '') + (c.sub ? ' roomy' : ''));
      // 本段之最挂在名字那一行的右边，放不下时先截名字那段；三人以内底下多一行明细
      const awards = (c.awards || []).map(a => `<span class="ui5-award s">${a}</span>`).join('');
      l.innerHTML = `<div class="face"><div style="${avatarStyle(c.id)}"></div></div><img class="mvp" src="${KIT}/ico-coin.png" alt=""><div class="nm"><span class="lb">${c.label}</span>${awards}</div><div class="pct">${c.share}%</div><div class="bar"></div>${c.sub ? `<div class="sub s">${c.sub}</div>` : ''}`;
      clines.appendChild(l);
      timers.push(setTimeout(() => { l.querySelector('.bar').style.setProperty('--fill', ((c.share || 0) / maxShare).toFixed(3)); }, 600 + i * 200));
    });

    function rain(stageEl) {
      const r = stageEl.querySelector('.ui5-coin-rain'); r.innerHTML = '';
      for (let i = 0; i < 14; i++) {
        const img = el('img'); img.src = `${KIT}/ico-coin.png`;
        img.style.left = `${8 + Math.floor(hashNoise(i, 3) * 120)}px`;
        img.style.top = `${120 + Math.floor(hashNoise(i, 5) * 20)}px`;
        img.style.animationDelay = `${i * 50}ms`;
        r.appendChild(img);
      }
    }
    function stop() {
      timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    }
    function finishNow() {
      stop();
      finished = true;
      lines.querySelectorAll('.line').forEach(l => l.classList.add('on'));
      const vs = lines.querySelectorAll('.v'); const dataLines = data.lines || [];
      dataLines.forEach((ln, i) => { vs[i].textContent = ln.fmt(ln.to); });
      vs[vs.length - 1].textContent = data.totalFmt(data.totalTo);
      stage.querySelector('.ui5-gold-num').textContent = (data.goldFmt || data.totalFmt)(data.goldTotal);
      stage.querySelector('.ui5-stamp').classList.add('on');
      clines.querySelectorAll('.cline, .ui5-cline').forEach((l, i) => { const c = (data.crew || [])[i]; if (c) l.querySelector('.bar').style.setProperty('--fill', ((c.share || 0) / maxShare).toFixed(3)); });
    }
    const next = stage.querySelector('.ui5-next-btn');
    next.firstChild.textContent = data.nextLabel + ' ';
    next.disabled = Boolean(data.nextDisabled);
    function advance() {
      if (!finished) finishNow();
      else if (!next.disabled) handlers.onNext?.();
    }
    const detail = stage.querySelector('.ui5-report-details');
    const detailButton = stage.querySelector('.ui5-detail-tag');
    detail.innerHTML = data.detailsHtml ? `<h3 class="ui5-details-title">矿工明细</h3>${data.detailsHtml}` : '';
    detailButton.hidden = !data.detailsHtml;
    detailButton.setAttribute('aria-expanded', 'false');
    function toggleDetail() {
      detail.hidden = !detail.hidden;
      detailButton.setAttribute('aria-expanded', String(!detail.hidden));
    }
    next.onclick = advance;
    detailButton.onclick = toggleDetail;
    stage.onkeydownUi5 = e => {
      if (e.key === 'Enter' && (!e.target.closest('button') || e.target === next)) { advance(); return true; }
      if (e.key === 'Tab' && !e.shiftKey && e.target === stage && !detailButton.hidden) {
        toggleDetail();
        detailButton.focus({ preventScroll: true });
        return true;
      }
      if (e.key === 'Escape' && !detail.hidden) { toggleDetail(); return true; }
      return false;
    };
    stage.stopUi5 = stop;
    if (reduceMotion()) finishNow();
  }

  // ---------------------------------------------------------------- 5 失败/胜利
  /**
   * 灯灭 / 出井 石碑画面，取代既有 showOverlay(title,sub)：只需要 #overlay 本身还在、
   * 加上 class="ui5-on"，内部的 #overlayText/#overlaySub/#overlayCrew/#overlayRestart
   * 会被这个函数整体替换掉，不用再单独保留或赋值。
   * @param {HTMLElement} container #overlay
   * @param {object} data
   *   victory: boolean
   *   deathLine（"倒在「清剿守卫 · 石柱林」"）, deathReason（"灯油耗尽"，victory 时忽略）
   *   chapterLine（"第 1 章 · 浅层矿洞 · 井深 -180 m"）
   *   stats: [{ label, value }]（四格战绩）
   *   crew: [{ id }]
   *   unlockPct, unlockLabel
   *   epitaph（"封井名册上又添了一行字。"）
   *   restartLabel, restartDisabled, showCountButtons
   */
  function renderOverlay(container, data, handlers) {
    handlers = handlers || {};
    const stage = mountStage(container, { autoResize: true });
    disableStage(container);
    stage.innerHTML = `
      <img class="ui5-bg-art ui5-over-bg" src="${ART}/screens/report.png" alt="">
      <div class="ui5-lamp-out"><div class="halo"></div><img src="${ART}/ui/lantern.png" alt=""></div>
      <div class="ui5-plank ui5-memorial">
        <div id="overlayText" class="T">${data.victory ? '出 井' : '灯 灭'}</div>
        <div class="sub">${data.chapterLine || ''}</div>
        <div id="overlaySub" style="text-align:center">${data.victory ? data.epitaph || '' : `${data.deathLine || ''}　<span class="red">${data.deathReason || ''}</span>`}</div>
        <div class="grid"></div>
        <div id="overlayCrew" class="ui5-overlay-crew"></div>
        <div class="ui5-record"></div>
        <div class="ui5-unlock s"></div>
        ${data.crew?.some(c => c.gear) ? '' : `<div class="s ui5-epitaph">${data.epitaph || ''}</div>`}
      </div>
      <div class="ui5-lost-actions"></div>`;
    stage.querySelector('.ui5-lamp-out').classList.toggle('ui5-victory', !!data.victory);
    if (data.victory) {
      const coins = el('div', 'ui5-victory-coins');
      for (const [x, y] of [[8, 12], [18, 5], [28, 9], [34, 19], [236, 19], [242, 8], [253, 5], [264, 12]]) {
        const coin = el('img');
        coin.src = `${KIT}/ico-coin.png`;
        coin.alt = '';
        coin.style.left = (x > 150 ? x + 58 : x) + 'px'; // 名册加宽了 58，右边那组跟着右移
        coin.style.top = y + 'px';
        coins.append(coin);
      }
      stage.querySelector('.ui5-memorial').append(coins);
    }
    stage.querySelector('.ui5-memorial').classList.toggle('ui5-victory', !!data.victory);
    stage.querySelector('.ui5-over-bg').classList.toggle('ui5-victory', !!data.victory);
    const grid = stage.querySelector('.grid');
    const attr = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    grid.innerHTML = (data.stats || []).map(s => `<div${s.title ? ` title="${attr(s.title)}"` : ''}><span>${s.label}</span><span class="amber">${s.value}</span></div>`).join('');
    grid.classList.toggle('three', (data.stats || []).length > 4);
    // 名册：头像 + 带下去的 7 个部位。一个人时多一行名字和牌组；多人两列排开，名字放在悬停提示里
    const crew = data.crew || [];
    const crewBox = stage.querySelector('.ui5-overlay-crew');
    crewBox.classList.toggle('solo', crew.length === 1);
    crewBox.classList.toggle('gear', crew.some(c => c.gear));
    crewBox.innerHTML = crew.map(c => {
      const face = `<div class="face${c.downed ? ' downed' : ''}"><div style="${avatarStyle(c.id)}"></div></div>`;
      if (!c.gear) return face;
      const icons = c.gear.map(g => `<span class="slot${g.empty ? ' empty' : ''}${g.golden ? ' golden' : ''}" title="${attr(g.title)}"${g.color ? ` style="--kw:${g.color}"` : ''}>${g.icon}</span>`).join('');
      const meta = `牌组 ${c.deck ?? 0} · 天赋 ${c.talents ?? 0}`;
      if (crew.length === 1) return `<div class="man">${face}<div class="col"><div class="who s"><span>${attr(c.name)}</span><span class="dim">${meta}</span></div><div class="row">${icons}</div></div></div>`;
      return `<div class="man" title="${attr(`${c.name} · ${meta}`)}">${face}<div class="row">${icons}</div></div>`;
    }).join('');
    const record = stage.querySelector('.ui5-record');
    record.hidden = !data.record;
    if (data.record) {
      record.className = `ui5-record s${data.record.star ? ' star' : ''}`;
      record.textContent = `${data.record.star ? '★ ' : ''}${data.record.text}`;
    }
    const unlock = stage.querySelector('.ui5-unlock');
    unlock.innerHTML = `<div style="display:flex;justify-content:space-between"><span>${data.unlockLabel || ''}</span><span class="amber ui5-unlock-pct">0%</span></div><div class="track"><div class="fill ui5-unlock-fill"></div></div>`
      + (data.unlockHint ? `<div class="ui5-next-unlock">${attr(data.unlockHint)}</div>` : '');
    const actions = stage.querySelector('.ui5-lost-actions');
    actions.innerHTML = `<button id="overlayRestart" type="button" class="ui5-btn ui5-restart-btn">${data.restartLabel || (data.victory ? '再下一次井' : '再下一次井')} <span class="ui5-key s">Enter</span></button>
      <button type="button" class="ui5-btn ui5-back-btn">回井口 <span class="ui5-key s">Esc</span></button>`;
    const restartBtn = stage.querySelector('.ui5-restart-btn');
    restartBtn.disabled = !!data.restartDisabled;
    restartBtn.onclick = () => !data.restartDisabled && handlers.onRestart && handlers.onRestart();
    stage.querySelector('.ui5-back-btn').onclick = () => handlers.onBack?.();
    // 通关后多一个「继续下潜」（无尽）：放在最前面，悬停写这一圈的难度
    let diveBtn = null;
    if (data.dive) {
      diveBtn = el('button', 'ui5-btn ui5-dive-btn');
      diveBtn.type = 'button';
      diveBtn.innerHTML = `${attr(data.dive.label)} <span class="ui5-key s">D</span>`;
      diveBtn.title = data.dive.hint || '';
      diveBtn.disabled = !!data.dive.disabled;
      diveBtn.onclick = () => !data.dive.disabled && handlers.onDive?.();
      actions.prepend(diveBtn);
      actions.classList.add('has-dive');
    }
    if (data.showCountButtons) {
      const counts = el('div', 'ui5-restart-counts s');
      for (const count of [1, 2, 3, 4]) {
        const button = el('button', 'ui5-btn', `${count} 人`);
        button.type = 'button';
        button.dataset.overlayCount = count;
        button.onclick = () => handlers.onRestart(count);
        counts.append(button);
      }
      actions.after(counts);
    }
    const counts = stage.querySelector('.ui5-restart-counts');

    const timers = [];
    let finished = false;
    function stop() { timers.forEach(t => { clearTimeout(t); clearInterval(t); }); }
    function revealActions() {
      finished = true;
      actions.classList.add('on');
      actions.inert = false;
      if (counts) counts.hidden = false;
    }
    function play() {
      stage.querySelector('.ui5-memorial').classList.remove('on');
      stage.querySelector('.ui5-over-bg').classList.remove('on');
      actions.classList.remove('on');
      actions.inert = true;
      if (counts) counts.hidden = true;
      stage.querySelector('.ui5-unlock-fill').style.width = '0';
      stage.querySelector('.ui5-unlock-pct').textContent = '0%';
      const lamp = stage.querySelector('.ui5-lamp-out'); lamp.style.display = 'block';
      timers.push(setTimeout(() => { lamp.style.display = 'none'; stage.querySelector('.ui5-memorial').classList.add('on'); stage.querySelector('.ui5-over-bg').classList.add('on'); if (!data.victory) sound('lampOut'); }, 1700));
      timers.push(setTimeout(() => {
        stage.querySelector('.ui5-unlock-fill').style.width = `${data.unlockPct || 0}%`;
        timers.push(countUp(stage.querySelector('.ui5-unlock-pct'), data.unlockPct || 0, v => `${v}%`, 800));
      }, 2300));
      timers.push(setTimeout(revealActions, 2600));
    }
    function finishNow() {
      stop();
      stage.querySelector('.ui5-lamp-out').style.display = 'none';
      stage.querySelector('.ui5-memorial').classList.add('on');
      stage.querySelector('.ui5-over-bg').classList.add('on');
      stage.querySelector('.ui5-unlock-fill').style.width = `${data.unlockPct || 0}%`;
      stage.querySelector('.ui5-unlock-pct').textContent = `${data.unlockPct || 0}%`;
      revealActions();
    }
    play();
    if (reduceMotion()) finishNow();
    stage.onkeydownUi5 = e => {
      if (e.key === 'Escape') { handlers.onBack?.(); return true; }
      if (diveBtn && (e.key === 'd' || e.key === 'D')) {
        if (!finished) finishNow();
        else if (!diveBtn.disabled) diveBtn.click();
        return true;
      }
      if (e.key !== 'Enter' || e.target.closest('button')) return false;
      if (!finished) finishNow();
      else if (!restartBtn.disabled) restartBtn.click();
      return true;
    };
    stage.stopUi5 = stop;
    return restartBtn;
  }

  // ---------------------------------------------------------------- 6 设置
  function renderSettingsPanel(container, state, handlers) {
    const stage = mountStage(container, { autoResize: true });
    if (!stage.querySelector('.ui5-tabs')) {
      stage.innerHTML = `
        <img class="ui5-bg-art" src="${ART}/screens/menu.png" alt=""><div class="ui5-shade"></div>
        <div class="ui5-tabs"></div><div class="ui5-plank ui5-setbox"></div>
        <button type="button" class="ui5-btn ui5-settings-back">返回 <span class="ui5-key s">Esc</span></button>
        <div class="ui5-foot s">${keys('[↑][↓] 选一项　[←][→] 调整　[Q] / [E] 换页　[Esc] 返回')}</div>`;
      stage.querySelector('.ui5-settings-back').onclick = handlers.onClose;
    }
    const names = Object.keys(state.tabs);
    const active = names.indexOf(state.currentTab);
    const rows = state.tabs[state.currentTab];
    const box = stage.querySelector('.ui5-setbox');

    function changeTab(index, focus = true) {
      if (names[index] === state.currentTab) return;
      state.currentTab = names[index];
      state.focusRow = 0;
      sound('uiMove');
      renderSettingsPanel(container, state, handlers);
      if (focus) stage.focus({ preventScroll: true });
    }
    stage.querySelector('.ui5-tabs').replaceChildren(...names.map((name, index) => {
      const tab = el('button', 'ui5-tag' + (index === active ? ' on' : ''), name);
      tab.type = 'button';
      tab.setAttribute('aria-pressed', String(index === active));
      tab.onclick = () => changeTab(index);
      return tab;
    }));

    function highlightRow(index) {
      state.focusRow = index;
      box.querySelectorAll('.ui5-srow').forEach((row, i) => row.classList.toggle('focus', i === index));
    }
    const controls = [];
    box.replaceChildren(...rows.map(([label, kind, value], index) => {
      const row = el('div', 'ui5-srow');
      row.append(el('div', 'lab', label));
      const control = el('div', 'ctl');
      if (kind === 'slider') {
        const rail = el('button', 'ui5-rail', `<span class="fill" style="width:${value * 1.2}px"></span><span class="knob" style="left:${value * 1.14}px"></span>`);
        rail.type = 'button';
        rail.setAttribute('role', 'slider');
        rail.setAttribute('aria-label', label);
        rail.setAttribute('aria-valuemin', '0');
        rail.setAttribute('aria-valuemax', '100');
        rail.setAttribute('aria-valuenow', value);
        rail.onclick = e => {
          if (!e.detail) return;
          const rect = rail.getBoundingClientRect();
          handlers.onChange(state.currentTab, index, Math.round((e.clientX - rect.x) / rect.width * 20) * 5);
        };
        controls[index] = rail;
        control.append(rail, el('div', 'ui5-readout', `${value}`));
      } else if (kind === 'lever') {
        const lever = el('button', 'ui5-lever' + (value ? ' on' : ''));
        lever.type = 'button';
        lever.setAttribute('aria-label', label);
        lever.setAttribute('aria-pressed', String(value));
        lever.onclick = () => handlers.onChange(state.currentTab, index, !value);
        controls[index] = lever;
        control.append(el('span', value ? 's green' : 's dim', value ? '开' : '关'), lever);
      } else if (kind === 'text') {
        control.append(el('span', 's ui5-now-playing', value));
      } else {
        control.append(...value.map(key => el('span', 'ui5-key s', key)));
      }
      row.onpointerenter = () => highlightRow(index);
      row.addEventListener('focusin', () => highlightRow(index));
      row.append(control);
      return row;
    }));
    highlightRow(state.focusRow);

    stage.onkeydownUi5 = e => {
      const row = rows[state.focusRow];
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        highlightRow((state.focusRow + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
        (controls[state.focusRow] ?? stage).focus({ preventScroll: true });
        sound('uiMove');
      } else if (['q', 'e'].includes(e.key.toLowerCase())) {
        changeTab((active + (e.key.toLowerCase() === 'e' ? 1 : names.length - 1)) % names.length);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const direction = e.key === 'ArrowRight' ? 1 : -1;
        if (row[1] === 'slider') handlers.onChange(state.currentTab, state.focusRow, row[2] + direction * 5);
        if (row[1] === 'lever') handlers.onChange(state.currentTab, state.focusRow, direction > 0);
      } else return false;
      return true;
    };
  }

  // ---------------------------------------------------------------- 7 战斗 HUD
  function renderHudTop(container, data) {
    const parts = [data.room, data.timer, data.lowTime, data.objective, data.gold, data.alive, data.crew];
    const key = JSON.stringify(parts);
    if (container.ui5Key === key) return;
    container.ui5Key = key;
    const lamps = container.querySelector('.ui5-lamps');
    lamps.replaceChildren(...data.crew.map(c => {
      const box = el('div', 'ui5-lampbox');
      box.setAttribute('aria-label', `${c.name} 灯油 ${c.oilCurrent}/${c.oilMax}`);
      box.innerHTML = `<img src="${KIT}/ico-oil.png" alt=""><span class="s">${c.id}</span><span class="s ui5-oil-number">${c.oilCurrent}</span>`;
      const bar = el('div', 'oilbar');
      const filled = Math.round(c.oilCurrent / c.oilMax * 10);
      for (let i = 0; i < 10; i++) bar.appendChild(el('i', i < filled ? 'on' : ''));
      box.appendChild(bar);
      return box;
    }));
    container.querySelector('#hudMode').textContent = data.room;
    container.querySelector('#hudOil').textContent = data.timer;
    container.querySelector('#hudOil').classList.toggle('danger', data.lowTime);
    container.querySelector('#hudWave').textContent = data.objective;
    container.querySelector('#hudGold').textContent = data.gold;
    container.querySelector('#hudAlive').textContent = data.alive;
  }

  // ---------------------------------------------------------------- 8 商店 / 营火 / 神殿 / 暂停 / 顶栏
  function renderPager(options, selected, label, onChange) {
    const pager = el('div', 'ui5-pixel-select');
    pager.innerHTML = '<button type="button" class="arrow lt" aria-label="上一项">◀</button><span class="val" aria-live="polite"></span><button type="button" class="arrow rt" aria-label="下一项">▶</button>';
    pager.setAttribute('role', 'group');
    pager.setAttribute('aria-label', label);
    let index = Math.max(0, options.findIndex(option => option.id === selected));
    const value = pager.querySelector('.val');
    function step(delta) {
      index = (index + delta + options.length) % options.length;
      value.textContent = options[index].label;
      sound('uiMove');
      onChange(options[index].id);
    }
    value.textContent = options[index]?.label ?? '';
    for (const [direction, button] of [[-1, pager.firstElementChild], [1, pager.lastElementChild]]) {
      button.disabled = options.length < 2;
      button.onclick = () => step(direction);
    }
    pager.onkeydown = e => {
      if (options.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    return pager;
  }

  function addRoomRecipients(stage, data, handlers) {
    if (!data.recipients?.length) return;
    const pager = renderPager(data.recipients, data.recipientSlot, '选择矿工', handlers.onRecipientChange);
    pager.classList.add('ui5-room-recipients');
    stage.append(pager);
  }

  function finishRoomStage(stage) {
    stage.onkeydownUi5 = e => {
      if (e.defaultPrevented || !e.target.closest('.ui5-stage')) return false;
      const buttons = [...stage.querySelectorAll('button:not(:disabled)')].filter(button => !button.closest('[hidden]'));
      if (!buttons.length) return false;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const current = buttons.indexOf(document.activeElement);
        const index = current < 0 ? 0 : (current + (e.key === 'ArrowUp' ? buttons.length - 1 : 1)) % buttons.length;
        buttons[index].focus({ preventScroll: true });
        sound('uiMove');
        return true;
      }
      return false;
    };
  }

  /**
   * 商店柜台，接管一个独立容器（见文件底部合并说明：gpt 要新加一个空的 #roomScene 作为
   * #chapterActions 的同级节点塞进 #chapter 里，开商店时给它 class="ui5-on" 并调这个函数）。
   * @param {HTMLElement} container #roomScene
   * @param {object} data
   *   recipientLabel（当前橱窗归属的矿工名字，多人在线时商店各人一份）
   *   notice（操作提示一行字，如"已购买"，没有就传空字符串）
   *   cards: [{ id, name, rarity, rarityLabel, cost, text, sold, afford }]
   *   items: [{ id, name, cost, text, sold, afford, artUrl }]
   *   remove: null | { select: <HTMLSelectElement>, price, disabled, hint }
   *     碎牌机：select 是游戏原来建好的真实 <select>（选项/change 监听不用改），本函数只负责
   *     把它整形成翻页块塞进展台；price/disabled/hint 由 shopAction 那边算好传入，select 的
   *     change 触发后要重新整屏调一次 renderShopCounter() 刷出新的 price/disabled/hint。
   * @param {object} handlers { onBuyCard(id), onBuyItem(id), onRemoveConfirm(), onLeave() }
   */
  function renderShopCounter(container, data, handlers) {
    handlers = handlers || {};
    const stage = mountStage(container, { autoResize: true });
    stage.innerHTML = `
      <img class="ui5-bg-art" src="${ART}/screens/route.png" alt="" style="filter:brightness(.4) saturate(.7)">
      <div class="ui5-plank ui5-shop-counter${data.gearShop ? ' gear-shelf' : ''}">
        <div class="ui5-shop-head"><span>矿工杂货铺</span><span class="s dim">${data.recipientLabel || ''}</span></div>
        ${data.gearShop ? '' : '<div class="ui5-shop-row cards"></div>'}
        <div class="ui5-shop-row items"></div>
      </div>
      <div class="ui5-shop-remove"><div class="s">送去碎牌机</div><div class="slot"></div><div class="s dim hint"></div></div>
      <div class="ui5-paper ui5-shop-notice s"></div>
      ${data.debt ? '<button type="button" class="ui5-btn ui5-shop-repay"></button>' : ''}
      ${data.respec ? '<button type="button" class="ui5-btn abs ui5-shop-respec"></button>' : ''}
      ${handlers.onDeck ? '<button type="button" class="ui5-btn abs ui5-shop-deck" aria-haspopup="dialog">牌组 <span class="ui5-key s kbd-only">C</span></button>' : ''}
      <button type="button" class="ui5-btn abs ui5-shop-leave">离开柜台</button>
      <div class="ui5-hintbar s">${keys(data.gearShop ? '[↑][↓] 挑货　[Enter] 买下　[L] 留到下一家' : '[↑][↓] 挑货　[Enter] 买下　买不起的货会变暗')}</div>`;
    addRoomRecipients(stage, data, handlers);
    // 买货、拆卡都先弹确认框，写清楚名字和价格；确认才真的扣钱。联机时别人买东西会整屏重画，
    // 所以把正在问的那一项记在容器上，重画后还能买就把框重新打开，买不了了就收起。
    const owner = data.recipientSlot ?? '';
    const pending = container.ui5ShopAsk?.owner === owner ? container.ui5ShopAsk : null;
    container.ui5ShopAsk = null;
    const reopen = {};
    function ask(what, opener, opts, buy) {
      container.ui5ShopAsk = { owner, ...what };
      openConfirm(stage, {
        ...opts, name: what.name, returnFocus: opener,
        onConfirm() { container.ui5ShopAsk = null; buy(); },
        onCancel() { container.ui5ShopAsk = null; },
      });
    }
    function askBuy(entry, opener, buy) {
      const lines = [`价格 <b>${entry.cost}</b> 金${entry.sale ? '（半价）' : ''}${entry.held ? ' · 上一家留的' : ''}`];
      if (entry.afterText) lines.push(entry.afterText);
      if (entry.tags?.length) lines.push(entry.tags.join(' · '));
      lines.push(...gearLines(entry));
      // 留货：不花钱，下一家商店摆在最后一格、价格不变；每人一件
      const hold = entry.holdId && handlers.onHoldItem ? {
        key: 'l', label: entry.holding ? '不留了' : '留到下一家',
        onClick: () => { container.ui5ShopAsk = null; handlers.onHoldItem(entry.holdId); },
      } : null;
      if (hold) lines.push(entry.holding ? '已经留到下一家了' : `留到下一家：价格不变，每人只留一件${entry.holdOther ? `（换掉「${entry.holdOther}」）` : ''}`);
      const poor = entry.afford === false;
      ask({ kind: 'buy', id: entry.id, name: entry.name }, opener, {
        title: poor ? '现在买不起' : '买下这件？', lines, confirmLabel: '确认买下', confirmDisabled: poor, extra: hold,
      }, buy);
    }
    const cardsRow = stage.querySelector('.ui5-shop-row.cards');
    (data.cards || []).forEach(c => {
      const frame = RARITY_FRAME[c.rarity] || 'common';
      const card = el('button', `ui5-card small ${frame}${c.sold ? ' sold' : ''}${c.afford === false ? ' poor' : ''}`);
      card.type = 'button';
      card.disabled = c.sold || c.afford === false;
      card.dataset.action = c.id;
      card.innerHTML = `<div class="name">${c.name}<span class="s">${c.sale ? ' · 半价' : ''}</span></div>
        <div class="ui5-paper desc"><img src="${c.artUrl}" alt="">${c.energy} 矿能 · ${highlight(c.text)}</div>
        <div class="ui5-tag price"><img src="${KIT}/ico-coin.png" alt="">${c.cost}</div>
        ${c.sold ? '<div class="sold-flag s">已卖出</div>' : ''}`;
      if (!c.sold && c.afford !== false) card.onclick = reopen[c.id] = () => askBuy(c, card, () => handlers.onBuyCard && handlers.onBuyCard(c.id));
      cardsRow.appendChild(card);
    });
    const itemsRow = stage.querySelector('.ui5-shop-row.items');
    (data.items || []).forEach(it => {
      // 3.3 展台的缩小版：石台上摆道具，价格挂在吊牌上，一排并列摆进柜台
      const p = el('button', `ui5-shop-item${it.sold ? ' taken' : ''}${it.afford === false ? ' poor' : ''}${it.held ? ' held' : ''}${it.holding ? ' holding' : ''}`);
      p.type = 'button';
      // 买不起的也能点开：只能留到下一家
      p.disabled = it.sold || (it.afford === false && !it.holdId);
      p.dataset.action = it.id;
      if (it.color) p.style.setProperty('--gear-tint', it.color);
      p.title = it.text;
      p.setAttribute('aria-label', `${it.name}，${it.cost} 金${it.needsCredit ? '，可赊' : ''}，${it.text}`);
      const icon = it.iconHtml ? it.iconHtml.replace('class="gi"', 'class="gi icon"') : `<img class="icon" src="${it.artUrl}" alt="">`;
      // 第二行：部位 · 换下谁 · 关键词计数（升级标箭头）；第三、四行是效果
      const meta = it.shortText || it.tags?.join(' · ') || '';
      p.innerHTML = `<div class="ped">${icon}<div class="ui5-stone base">${it.slotName ? `<span>${it.slotName}</span>` : ''}</div></div>
        <div class="info"><div class="name">${it.name}${it.sale ? ' · 半价' : ''}</div>
          <div class="ui5-tag price"><img src="${KIT}/ico-coin.png" alt="">${it.cost}${it.needsCredit ? ' 赊' : ''}</div>
          ${meta ? `<div class="meta s">${it.kwIconHtml || ''}<span>${meta}</span></div>` : ''}
          <div class="desc s">${highlight(it.text)}</div></div>
        ${it.sold ? '<div class="sold-flag s">已卖出</div>' : ''}
        ${it.holding ? '<div class="hold-flag s">已留</div>' : it.held && !it.sold ? '<div class="hold-flag s">留货</div>' : ''}`;
      if (!p.disabled) p.onclick = reopen[it.id] = () => askBuy(it, p, () => handlers.onBuyItem && handlers.onBuyItem(it.id));
      itemsRow.appendChild(p);
    });
    // 货架单数时最后一格空着：写上留了什么 / 怎么留
    if (data.holdNote && data.gearShop && (data.items || []).length % 2) {
      const note = el('div', 'ui5-shop-holdnote s');
      note.innerHTML = data.holdNote;
      itemsRow.appendChild(note);
    }
    const removeBox = stage.querySelector('.ui5-shop-remove');
    if (data.remove?.options.length) {
      const asked = pending?.kind === 'remove' && data.remove.options.find(option => option.id === pending.id && (option.name ?? option.label) === pending.name);
      let picked = asked ? asked.id : data.remove.options[0].id;
      removeBox.querySelector('.slot').append(renderPager(data.remove.options, picked, '碎牌机', id => { picked = id; }));
      removeBox.querySelector('.hint').textContent = `花费 ${data.remove.price} 金`;
      const btn = el('button', 'ui5-btn small', '拆这张');
      btn.type = 'button';
      btn.disabled = data.remove.disabled;
      btn.onclick = () => {
        const option = data.remove.options.find(option => option.id === picked);
        ask({ kind: 'remove', id: picked, name: option?.name ?? option?.label }, btn, {
          title: '把这张牌送去碎牌机？',
          lines: [`花费 <b>${data.remove.price}</b> 金`, data.gold != null ? `拆后金库剩 <b>${data.gold - data.remove.price}</b>` : '', '每间商店只能拆一张'].filter(Boolean),
          confirmLabel: '确认拆卡',
        }, () => handlers.onRemoveConfirm(picked));
      };
      removeBox.append(btn);
      if (asked && !btn.disabled) reopen.remove = () => btn.onclick();
    } else if (data.removeUsed) {
      removeBox.textContent = '碎牌机 · 本房已用';
    } else {
      removeBox.hidden = true;
    }
    const notice = stage.querySelector('.ui5-shop-notice');
    notice.textContent = data.notice || '';
    notice.title = data.notice || '';
    notice.hidden = !data.notice;
    const repay = stage.querySelector('.ui5-shop-repay');
    if (repay) {
      repay.disabled = !data.repay;
      repay.textContent = data.repay ? `还 ${data.repay} 金 · 债 ${data.debt}` : `欠债 ${data.debt}`;
      repay.onclick = handlers.onRepay;
    }
    // 重洗天赋：每间商店每人一次，花钱把加过的天赋点全退回来重新分
    const respec = stage.querySelector('.ui5-shop-respec');
    if (respec) {
      const r = data.respec;
      respec.disabled = r.used || !r.points || r.disabled;
      respec.textContent = r.used ? '天赋 · 本房已洗' : !r.points ? '重洗天赋 · 还没加点' : `重洗天赋 · ${r.price} 金`;
      respec.onclick = () => ask({ kind: 'respec', id: 'respec-talent', name: '重洗天赋' }, respec, {
        title: '把天赋点全部退回来重新分？',
        lines: [`花费 <b>${r.price}</b> 金`, `退回 <b>${r.points}</b> 点，关键天赋也要重新选`, '每间商店只能洗一次'],
        confirmLabel: '确认重洗',
      }, () => handlers.onRespec && handlers.onRespec());
      if (pending?.kind === 'respec' && !respec.disabled) reopen.respec = () => respec.onclick();
    }
    const deckButton = stage.querySelector('.ui5-shop-deck');
    if (deckButton) deckButton.onclick = handlers.onDeck;
    const leave = stage.querySelector('.ui5-shop-leave');
    leave.disabled = data.leaveDisabled;
    leave.textContent = data.leaveDisabled ? '等待房主' : '离开柜台';
    leave.onclick = handlers.onLeave;
    finishRoomStage(stage);
    // 货架上直接按 L：留住光标停着（或鼠标指着）的那件
    const roomKeys = stage.onkeydownUi5;
    stage.onkeydownUi5 = e => {
      if (e.key.toLowerCase() === 'l' && !e.repeat && handlers.onHoldItem) {
        const button = document.activeElement?.closest?.('.ui5-shop-item') || stage.querySelector('.ui5-shop-item:hover');
        const it = button && (data.items || []).find(item => item.id === button.dataset.action);
        if (it?.holdId) { handlers.onHoldItem(it.holdId); return true; }
      }
      return roomKeys(e);
    };
    if (pending?.kind === 'buy') {
      const button = [...stage.querySelectorAll('[data-action]')].find(b => b.dataset.action === pending.id);
      if (button && !button.disabled && button.querySelector('.name')?.textContent.startsWith(pending.name)) reopen[pending.id]?.();
    } else if (pending?.kind === 'remove') reopen.remove?.();
    else if (pending?.kind === 'respec') reopen.respec?.();
  }

  // 营火：石圈、交叉的木柴、三层火舌和火星，逐帧硬切（每帧 140ms，减少动态时只画一帧）
  function drawCampfire(canvas) {
    const g = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height, cx = W >> 1, ground = H - 12;
    let frame = 0;
    function paint() {
      g.clearRect(0, 0, W, H);
      // 地上的暖光：三圈硬边椭圆
      for (const [rx, ry, color] of [[31, 9, '#2a1a1a'], [24, 7, '#3d2218'], [16, 5, '#5a2e1a']]) {
        g.fillStyle = color;
        for (let y = -ry; y <= ry; y++) {
          const half = Math.round(rx * Math.sqrt(1 - (y * y) / (ry * ry)));
          g.fillRect(cx - half, ground + 4 + y, half * 2, 1);
        }
      }
      // 木柴：两根交叉的原木
      for (const dir of [-1, 1]) {
        for (let i = 0; i < 18; i++) {
          const x = cx - dir * 9 + dir * i, y = ground + 4 - Math.round(i / 3);
          g.fillStyle = '#4a2c1c'; g.fillRect(x, y - 1, 2, 3);
          g.fillStyle = i % 5 ? '#7a4a2c' : '#9a6238'; g.fillRect(x, y - 1, 2, 1);
        }
        g.fillStyle = '#c8a070'; g.fillRect(cx - dir * 9 - (dir > 0 ? 1 : 0), ground + 3, 1, 2);
      }
      // 火舌：每列高度随帧抖动，外红、中橙、芯黄
      const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
      for (let dx = -8; dx <= 8; dx++) {
        const env = 26 - Math.abs(dx) * 2.6;
        const h = Math.max(2, Math.round(env * (0.7 + 0.4 * hash(dx, frame))));
        for (let y = 0; y < h; y++) {
          const t = y / h;
          const core = Math.abs(dx) <= 3 && t < 0.55, mid = Math.abs(dx) <= 6 && t < 0.8;
          g.fillStyle = core ? '#ffe9a3' : mid ? '#f2a84a' : '#c8433a';
          if (t > 0.85 && (dx + y + frame) % 2) continue;
          g.fillRect(cx + dx, ground + 1 - y, 1, 1);
        }
      }
      // 火星
      for (let i = 0; i < 4; i++) {
        const life = (frame + i * 5) % 14;
        const x = cx + Math.round((hash(i, Math.floor((frame + i * 5) / 14)) - 0.5) * 18);
        g.fillStyle = life < 7 ? '#ffd98a' : '#c27a45';
        g.fillRect(x, ground - 24 - life * 2, 1, 1);
      }
      // 石圈
      for (const [x, y, w] of [[-14, 6, 4], [-9, 8, 5], [-3, 9, 5], [3, 9, 5], [9, 8, 5], [14, 6, 4]]) {
        g.fillStyle = '#2b3040'; g.fillRect(cx + x - (w >> 1), ground + y - 1, w, 3);
        g.fillStyle = '#6c6878'; g.fillRect(cx + x - (w >> 1), ground + y - 1, w, 1);
      }
      frame++;
    }
    paint();
    if (reduceMotion()) return null;
    // 房间被重画或藏起来后画布就不在可见树里了，自己停下
    const timer = setInterval(() => (canvas.isConnected && canvas.offsetParent ? paint() : clearInterval(timer)), 140);
    return () => clearInterval(timer);
  }

  function renderCampfire(container, data, handlers) {
    const stage = mountStage(container, { autoResize: true });
    stage.innerHTML = `
      <img class="ui5-bg-art" src="${ART}/screens/route.png" alt="" style="filter:brightness(.3) saturate(.8)">
      <canvas class="ui5-fire" width="64" height="64" aria-hidden="true"></canvas>
      <div class="ui5-chain" style="left:60px;top:0;height:90px"></div><div class="ui5-chain" style="left:131px;top:0;height:90px"></div>
      <div class="ui5-chain" style="left:294px;top:0;height:90px"></div><div class="ui5-chain" style="left:365px;top:0;height:90px"></div>
      <button type="button" class="ui5-camp-sign rest"><span class="t"><img src="${KIT}/ico-oil.png" alt="">回灯油</span><span class="s">${data.restLabel}</span></button>
      ${data.studyLabel ? `<button type="button" class="ui5-camp-sign study"><span class="t"><img src="${KIT}/ico-gem.png" alt="">悟</span><span class="s">${data.studyLabel}</span></button>` : ''}
      <button type="button" class="ui5-camp-sign smith"><span class="t"><img src="${KIT}/ico-card.png" alt="">锻一张牌</span><span class="s">永久升级一张牌</span></button>
      <div class="ui5-hintbar s">${keys('[↑][↓] 选木牌　[Enter] 确定　[Esc] 收起锻炉')}</div>
      <div class="ui5-plank ui5-forge" hidden>
        <div class="ui5-forge-options" role="group" aria-label="选要锻造的牌"></div>
        <div class="ui5-smith-compare"></div>
      </div>
      <div class="ui5-paper ui5-camp-notice s" ${data.notice ? '' : 'hidden'}>${data.notice}</div>`;
    stage.stopUi5?.();
    stage.stopUi5 = drawCampfire(stage.querySelector('.ui5-fire'));
    const rest = stage.querySelector('.rest');
    const smith = stage.querySelector('.smith');
    const forge = stage.querySelector('.ui5-forge');
    const compare = stage.querySelector('.ui5-smith-compare');
    rest.disabled = data.restDisabled;
    rest.onclick = handlers.onRest;
    const study = stage.querySelector('.study');
    if (study) {
      study.disabled = data.studyDisabled;
      study.onclick = handlers.onStudy;
    }
    smith.disabled = !data.smith.length;
    function choose(card) {
      compare.innerHTML = `<div class="ui5-paper before"><h4>${card.name}</h4><div>${highlight(card.beforeText)}</div></div>
        <div class="arrow">⇒</div><div class="ui5-paper after"><h4>${card.name}+</h4><div>${highlightUpgrade(card.beforeText, card.afterText)}</div></div>
        <button type="button" class="ui5-btn confirm">锻造 <span class="ui5-key s">Enter</span></button>`;
      const button = compare.querySelector('button');
      button.dataset.action = card.id;
      button.onclick = () => handlers.onSmithConfirm(card.id);
      for (const option of forge.querySelectorAll('[data-smith]')) option.setAttribute('aria-pressed', String(option.dataset.smith === card.id));
    }
    const options = stage.querySelector('.ui5-forge-options');
    for (const card of data.smith) {
      const button = el('button', 'ui5-btn s', card.label);
      button.type = 'button';
      button.dataset.smith = card.id;
      button.onclick = () => choose(card);
      options.append(button);
    }
    smith.onclick = () => {
      forge.hidden = !forge.hidden;
      if (!forge.hidden) {
        choose(data.smith[0]);
        options.firstElementChild.focus();
      }
    };
    finishRoomStage(stage);
    const handle = stage.onkeydownUi5;
    stage.onkeydownUi5 = e => {
      if (e.key === 'Escape' && !forge.hidden) {
        forge.hidden = true;
        smith.focus();
        return true;
      }
      return handle(e);
    };
  }

  function renderShrineAltar(container, data, handlers) {
    const stage = mountStage(container, { autoResize: true });
    stage.innerHTML = `
      <img class="ui5-bg-art" src="${ART}/screens/route.png" alt="" style="filter:brightness(.25) saturate(.5) hue-rotate(260deg)">
      <img class="ui5-shrine-lamp" src="${ART}/ui/lantern.png" alt="">
      <div class="ui5-stone ui5-shrine-tablet"><div class="s dim lampmax"></div></div>
      <div class="ui5-shop-row deals"></div>
      <button type="button" class="ui5-btn abs ui5-shrine-leave">放弃交易</button>
      <div class="ui5-hintbar s">${keys('[↑][↓] 选交易　[Enter] 献上灯油上限')}</div>`;
    addRoomRecipients(stage, data, handlers);
    stage.querySelector('.lampmax').textContent = data.lampMaxText;
    const row = stage.querySelector('.ui5-shop-row.deals');
    for (const deal of data.deals) {
      const button = el('button', 'ui5-shop-item');
      button.type = 'button';
      button.dataset.action = deal.id;
      button.disabled = deal.disabled;
      button.innerHTML = `${deal.iconHtml ? deal.iconHtml.replace('class="gi"', 'class="gi icon"') : `<img class="icon" src="${deal.artUrl}" alt="">`}
        <div class="info"><div class="name">${deal.name}</div><div class="desc">${highlight(deal.text)}</div></div>
        <div class="ui5-tag price red">${deal.costText}</div>`;
      button.onclick = () => handlers.onPick(deal.id);
      row.append(button);
    }
    const leave = stage.querySelector('.ui5-shrine-leave');
    leave.hidden = data.deals.length === 0;
    leave.onclick = handlers.onLeave;
    finishRoomStage(stage);
  }

  /**
   * 暂停弹窗，对应真实的 <dialog id="pauseOverlay">。给它加 class="ui5-on" 即可整屏接管，
   * 只要调一次这个函数即可（不是每帧都调）；#pauseSnapshot 这个 canvas 不用重新画，本函数会把
   * 它挪进木框里（是移动 DOM 节点不是复制，canvas 原来的内容和后续更新都还在同一节点上生效）。
   * @param {HTMLElement} container #pauseOverlay
   * @param {object} data { online, subText }
   * @param {HTMLCanvasElement|null} snapshotCanvas 真实 #pauseSnapshot
   * @param {object} handlers { onResume(), onSettings(), onReturnHarbor() }
   */
  function renderPauseOverlay(container, data, snapshotCanvas, handlers) {
    handlers = handlers || {};
    const stage = mountStage(container, { autoResize: true });
    if (!stage.querySelector('.ui5-pause-wrap')) {
      stage.innerHTML = `<div class="ui5-pause-wrap">
        <div class="ui5-pause-panel">
          <div id="pauseTitle" class="ui5-pause-title">暂停</div>
          <div class="ui5-pause-body">
            <div class="ui5-pause-left">
              <button id="pauseResume" type="button" class="ui5-btn resume">继续</button>
              <button type="button" class="ui5-btn deck">牌组 <span class="ui5-key s kbd-only">C</span></button>
              <button type="button" class="ui5-btn settings">设置</button>
              <button id="pauseQuit" type="button" class="ui5-btn harbor">回井口</button>
              <div class="s dim sub"></div>
            </div>
            <div class="ui5-pause-snapframe"></div>
          </div>
        </div>
      </div>`;
      container.querySelector('.resume').onclick = () => handlers.onResume && handlers.onResume();
      container.querySelector('.settings').onclick = () => handlers.onSettings && handlers.onSettings();
      container.querySelector('.deck').onclick = () => handlers.onDeck && handlers.onDeck();
      container.querySelector('.harbor').onclick = () => handlers.onReturnHarbor && handlers.onReturnHarbor();
    }
    stage.querySelector('#pauseTitle').textContent = data.title;
    finishRoomStage(stage);
    const sub = stage.querySelector('.sub');
    sub.textContent = data.online ? (data.subText || '') : '';
    sub.style.display = data.online ? '' : 'none';
    const frame = container.querySelector('.ui5-pause-snapframe');
    if (snapshotCanvas && snapshotCanvas.parentElement !== frame) frame.appendChild(snapshotCanvas);
    frame.style.display = snapshotCanvas ? '' : 'none';
  }

  function wireTopbarControls(roomCodeInput, onlineCount) {
    const wrap = el('div', 'ui5-roomcode-wrap');
    const cells = el('div', 'ui5-roomcode-cells');
    for (let i = 0; i < roomCodeInput.maxLength; i++) cells.appendChild(el('span', 'cell'));
    cells.setAttribute('aria-hidden', 'true');
    roomCodeInput.before(wrap);
    wrap.append(cells, roomCodeInput);
    roomCodeInput.classList.add('ui5-roomcode-input');
    function sync() {
      const value = roomCodeInput.value.toUpperCase();
      [...cells.children].forEach((cell, i) => { cell.textContent = value[i] || '·'; });
    }
    roomCodeInput.addEventListener('input', sync);
    sync();
    const counts = [2, 3, 4].map(id => ({ id, label: `${id} 人` }));
    onlineCount.after(renderPager(counts, Number(onlineCount.value), '联机人数', id => { onlineCount.value = String(id); }));
  }

  // ---------------------------------------------------------------- 统一键盘转发
  /**
   * 把一个 keydown 事件转给当前 mountStage() 建立的某个 stage 的 onkeydownUi5 处理器。
   * gpt 合并时在既有的全局 keydown 监听里，为当前显示的屏幕调用一次即可：
   *   MinerUIv5.dispatchKey(document.getElementById('routeMap'), e)
   */
  function dispatchKey(container, e) {
    const stage = container && container.querySelector(':scope > .ui5-stage');
    return !e.defaultPrevented && stage?.onkeydownUi5?.(e) === true;
  }

  global.MinerUIv5 = {
    smallTextDev,
    disableStage,
    renderPager,
    mountStage,
    dispatchKey,
    renderRouteMap,
    renderCardChoices,
    renderClearBoard,
    renderOverlay,
    renderSettingsPanel,
    renderHudTop,
    highlight,
    paletteForStage,
    PAL_STAGE_1: DEFAULT_PAL,
    PAL_STAGE_2,
    PAL_STAGE_3,
    renderShopCounter,
    renderCampfire,
    renderShrineAltar,
    renderPauseOverlay,
    wireTopbarControls,
    confirm: openConfirm,
  };
})(typeof window !== 'undefined' ? window : globalThis);
