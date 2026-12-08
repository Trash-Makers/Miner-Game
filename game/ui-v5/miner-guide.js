// 前三段教程的引导人物「铜哨」：井口摇绞车的老矿工，顺着传声铜管给新来的人指路。
// 每段开头弹一个 FC 风对话框（头像 + 名字 + 逐字出现的台词）：
//   单机/同屏多人/联机：教程每人各走各的（同屏轮流下井，联机每人一个教程房），她说话时只停这个人的矿场
//   （怪不出、钩子不动），点一下 / 空格 / 回车翻页，Esc 或「跳过」直接开打；
//   还在多人分道的旧场景（state.online）里不能让大家等一个人，台词自己往下翻，不挡操作。
// 教程打完过一次以后，再开局每段只留一句，自己消失，不停游戏。同一局里后下井的人照样听完整的。
(() => {
  const FACE = 'miner-pixel-v2/guide/tongshao.png';
  const SEEN_KEY = 'deepclaw.guide.v1';
  const NAME = '铜哨';
  const TITLE = '井口绞车工';

  const FIRST_LINE = {
    ledger: '账本？公会验货的出身，估价不用我教。先把矿拉上来再说。',
    hammer: '重锤……那晚砸开塌方口的就是你吧。锤子先收着，把矿拉上来。',
    scout: '猎脉？又是听了坑底的传闻下来的。钩子快是好事，钩准更要紧。',
    keeper: '守灯人家的孩子……你祖上那盏灯，我小时候见过。灯油就是命，省着烧。',
    drill: '凿岩工？硬岩带下来的吧。这井里的石头挡不住你的钻，可矿还得一块块拉上来。',
  };
  const TALKS = [
    chars => [
      '喂——听得见吗？我是铜哨，井口摇绞车的。往下这三段，我顺着传声管给你们指路。',
      '熄灯之夜那晚，我在上面摇了一宿绞车，一个人也没拉上来。所以井口就一条规矩：活着回来。',
      chars.length === 1 && FIRST_LINE[chars[0]] ? FIRST_LINE[chars[0]] : '先练手：钩子自己会摆，摆准了再出钩，把矿拉回来。空钩甩出去，可打不疼谁。',
      '这一段只练最基本的：出钩、装矿袋、甩矿、收钩途中甩、打断、挡弹。照着提示条，一步一步来。',
    ],
    () => [
      '第二段。从这儿起，拉回来的矿会攒成「矿能」，攒够了就能打出手里的牌。',
      '牌打完会洗回来，别心疼，尽管用。',
    ],
    () => [
      '最后一段。展台上那件老家伙什，钩上来就归你。',
      '清完这段，传声管就够不着了。往后走哪条道，你们自己挑。',
    ],
  ];
  const REPEAT = ['老规矩：活着回来。', '第二段，矿能、手牌，照旧。', '最后一段，展台上的东西归你。'];
  const FAREWELL = '传声管到头了。往后的路自己挑，活着回来。';

  let box = null, textEl = null, toast = null, toastTimer = 0;
  let lastRound = null, farewellDue = false;
  let lastRun = null, freshRun = false;
  let talk = null; // { lines, index, shown, blocking, auto, lastT, waitUntil, round }
  let lastKey = null;
  let swallowUntil = 0;
  let paused = false;

  function seen() {
    try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
  }
  function markSeen() {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* 隐私模式下照样能玩 */ }
  }
  function reduced() {
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches || globalThis.MinerGameUI?.reduceMotion?.());
  }

  function talkBox(id) {
    const el = document.createElement('div');
    el.id = id;
    el.className = 'guide-talk';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `${NAME} · ${TITLE}`);
    el.hidden = true;
    el.innerHTML = `<div class="guide-talk-face"><img src="${FACE}" alt=""></div>
      <div class="guide-talk-body"><b class="guide-talk-name">${NAME}<small>${TITLE} · 传声管</small></b>
        <p class="guide-talk-text" aria-live="polite"></p></div>
      <span class="guide-talk-next" aria-hidden="true">▼</span>
      <button type="button" class="guide-talk-skip">跳过 <span class="ui5-key">Esc</span></button>`;
    return el;
  }

  // 教程打完、升降台到了路线图：铜哨最后一句，挂几秒自己消失，不挡任何操作
  function farewell() {
    if (!toast) {
      toast = talkBox('guideFarewell');
      toast.classList.add('is-auto', 'is-toast');
      document.body.appendChild(toast);
    }
    toast.querySelector('.guide-talk-text').textContent = FAREWELL;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
  }

  function ensureBox() {
    if (box) return box;
    const arena = document.getElementById('mineArena');
    if (!arena) return null;
    box = talkBox('guideTalk');
    arena.appendChild(box);
    textEl = box.querySelector('.guide-talk-text');
    box.querySelector('.guide-talk-skip').addEventListener('click', event => {
      event.stopPropagation();
      close();
    });
    return box;
  }

  function open(lines, { blocking, auto }) {
    if (!ensureBox()) return;
    talk = { lines, index: 0, shown: 0, blocking, auto, lastT: performance.now(), waitUntil: 0 };
    box.hidden = false;
    box.classList.toggle('is-auto', auto);
    box.dataset.blocking = String(blocking);
    paint();
  }

  function close() {
    if (!talk) return;
    if (talk.round === 2) markSeen();
    talk = null;
    if (box) box.hidden = true;
    swallowUntil = performance.now() + 350;
    document.getElementById('game')?.focus({ preventScroll: true });
  }

  function paint() {
    const line = talk.lines[talk.index];
    textEl.textContent = line.slice(0, Math.ceil(talk.shown));
    box.classList.toggle('is-done', talk.shown >= line.length);
    box.classList.toggle('is-last', talk.index === talk.lines.length - 1);
  }

  function advance() {
    if (!talk) return;
    const line = talk.lines[talk.index];
    if (talk.shown < line.length) {
      talk.shown = line.length;
      paint();
      return;
    }
    if (talk.index + 1 >= talk.lines.length) {
      close();
      return;
    }
    talk.index++;
    talk.shown = reduced() ? talk.lines[talk.index].length : 0;
    talk.waitUntil = 0;
    paint();
  }

  // 每帧调用：发现进了新一段教程就开口；离开战斗就收起。
  function sync(state) {
    paused = Boolean(state.paused);
    // 这一局开始时还没听过完整教程，那这一局里每个下井的人都听完整版
    if (state.run !== lastRun) {
      lastRun = state.run;
      freshRun = !seen();
    }
    const key = state.trainingRound != null ? state.key : null;
    if (key !== lastKey) {
      lastKey = key;
      if (talk) close();
      // 第三段打完（中间隔着结算页），下次回到路线图时说告别语
      farewellDue = key == null && lastRound === 2;
      lastRound = state.trainingRound;
      if (key != null) {
        if (toast) toast.hidden = true;
        const round = state.trainingRound;
        const repeat = seen() && !freshRun;
        const lines = repeat ? [REPEAT[round]] : TALKS[round](state.characters);
        if (state.trainee && round === 0) lines.unshift(`换人了。${state.trainee}，轮到你下井。`);
        const auto = repeat || state.online;
        open(lines, { blocking: !auto, auto });
        talk.round = round;
        if (reduced()) talk.shown = lines[0].length;
      }
    }
    if (farewellDue && state.phase === 'map') {
      farewellDue = false;
      farewell();
    }
    if (!talk) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - talk.lastT) / 1000);
    talk.lastT = now;
    if (paused) return;
    const line = talk.lines[talk.index];
    if (talk.shown < line.length) {
      talk.shown = Math.min(line.length, talk.shown + dt * 32);
      paint();
    } else if (talk.auto) {
      if (!talk.waitUntil) talk.waitUntil = now + Math.max(2200, line.length * 90);
      else if (now >= talk.waitUntil) advance();
    }
  }

  function holding() {
    return Boolean(talk?.blocking);
  }

  // 本地说话时：空格 / 回车 / 出钩甩出键翻页，Esc 跳过；这些键不再传给矿场（防止最后一下顺手把钩子甩出去）
  // 四个本地玩家的出钩 / 甩出键都算（W/S、↑/↓、I/K、T/G，外加空格回车和小键盘）
  const NEXT_KEYS = new Set(['Space', 'Enter', 'NumpadEnter', 'KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'Numpad8', 'Numpad5', 'Numpad2',
    'ShiftRight', 'KeyI', 'KeyK', 'KeyT', 'KeyG']);
  window.addEventListener('keydown', event => {
    if (!talk?.blocking || paused || event.altKey || event.ctrlKey || event.metaKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) close();
      return;
    }
    if (!NEXT_KEYS.has(event.code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) advance();
  }, true);

  function onArena(target) {
    return target instanceof Element && Boolean(target.closest('#mineArena canvas, #touchPad, #guideTalk')) &&
      !target.closest('.guide-talk-skip');
  }
  window.addEventListener('pointerdown', event => {
    if (!onArena(event.target) || event.button > 0 || paused || document.querySelector('dialog[open]')) return;
    if (talk?.blocking) {
      swallowUntil = performance.now() + 350;
      advance();
    } else if (performance.now() >= swallowUntil) {
      return;
    }
    // 收起对话框的那一下（和紧跟着手快的第二下）不传给矿场，免得顺手出钩
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  for (const type of ['mousedown', 'click', 'pointerup', 'touchstart']) {
    window.addEventListener(type, event => {
      if ((talk?.blocking || performance.now() < swallowUntil) && onArena(event.target)) {
        event.stopImmediatePropagation();
        if (type !== 'touchstart' && type !== 'pointerup') event.preventDefault();
      }
    }, { capture: true, passive: false });
  }

  globalThis.MinerGuide = { sync, holding, close, advance, FAREWELL, FACE, NAME, TITLE, get talking() { return talk && { ...talk }; } };
})();
