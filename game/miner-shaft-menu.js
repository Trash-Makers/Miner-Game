(() => {
  const walkMilliseconds = 460;
  const irisDelay = 160;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const titleScreen = document.getElementById('shaftTitleScreen');
  const menus = [...document.querySelectorAll('.shaft-stage')].map(stage => ({
    stage,
    nav: stage.querySelector('.shaft-branches'),
    cage: stage.querySelector('.shaft-cage'),
    tunnels: [...stage.querySelectorAll('.shaft-tunnel')],
    active: null,
    travel: null,
  }));
  const [title] = menus;
  const buttons = new Map();

  // 按屏幕真实像素取整（跟其它界面同一套）：手机横屏能放大到 4/3 倍，字号是 12 屏幕像素的整数倍
  function fit() {
    const dpr = devicePixelRatio || 1;
    const least = Math.max(1, Math.round(dpr));
    const scaleDev = Math.max(least, Math.floor(Math.min(innerWidth / 426, innerHeight / 240) * dpr + 1e-6));
    const root = document.documentElement;
    root.style.setProperty('--px', scaleDev / dpr);
    root.style.setProperty('--title-fs', 12 * Math.max(least, Math.floor(scaleDev * 2 / 3)) / dpr + 'px');
    // 小于 1.5 倍时支巷木牌放不下图标加四个字，只留字
    root.classList.toggle('shaft-tight', scaleDev / dpr < 1.5);
  }
  window.addEventListener('resize', fit);
  fit();

  function lightTunnel(menu, tunnel, playSound = true) {
    if (menu.active === tunnel || menu.travel) return;
    menu.active = tunnel;
    menu.cage.dataset.row = menu.tunnels.indexOf(tunnel);
    menu.cage.dataset.side = tunnel.dataset.side;
    for (const entry of menu.tunnels) {
      const lit = entry === tunnel;
      const art = entry.querySelector('.shaft-tunnel-art');
      entry.classList.toggle('is-lit', lit);
      art.src = lit ? art.dataset.lit : art.dataset.dim;
      entry.querySelector('.shaft-branch').tabIndex = lit ? 0 : -1;
    }
    if (playSound) window.minerAudio?.play?.({ cue: 'uiHover' });
  }

  for (const menu of menus) {
    for (const tunnel of menu.tunnels) {
      const button = tunnel.querySelector('.shaft-branch');
      buttons.set(button, { menu, tunnel });
      tunnel.addEventListener('pointerenter', event => {
        if (event.pointerType === 'touch' || menu.travel) return;
        lightTunnel(menu, tunnel);
        if (menu.nav.contains(document.activeElement)) button.focus({ preventScroll: true });
      });
      tunnel.addEventListener('click', event => {
        if (!button.contains(event.target)) button.click();
      });
      button.addEventListener('focus', () => lightTunnel(menu, tunnel));
    }
    lightTunnel(menu, menu.tunnels[0], false);
    menu.nav.addEventListener('keydown', event => {
      const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
      if (!direction) return;
      event.preventDefault();
      if (menu.travel) return;
      const { tunnels, active } = menu;
      const next = (tunnels.indexOf(active) + direction + tunnels.length) % tunnels.length;
      tunnels[next].querySelector('.shaft-branch').focus();
    });
  }

  function stopTravel(menu) {
    const travel = menu.travel;
    if (!travel) return;
    menu.travel = null;
    menu.stage.classList.remove('is-travelling');
    travel.rider.classList.remove('is-walking');
    travel.iris?.remove();
    for (const animation of travel.animations) animation.cancel();
  }

  function closeIris(stage, tunnel, scale) {
    const iris = document.createElement('div');
    const hole = document.createElement('div');
    iris.className = 'shaft-iris';
    iris.setAttribute('aria-hidden', 'true');
    hole.className = 'shaft-iris-hole';
    const bounds = stage.getBoundingClientRect();
    const branch = tunnel.getBoundingClientRect();
    const mouth = tunnel.dataset.side === 'L' ? branch.right - 18 * scale : branch.left + 18 * scale;
    hole.style.left = `${mouth - bounds.left}px`;
    hole.style.top = `${branch.top - bounds.top + 19 * scale}px`;
    iris.append(hole);
    stage.append(iris);
    const diameter = `${2 * Math.hypot(bounds.width, bounds.height)}px`;
    const animation = hole.animate([
      { width: diameter, height: diameter },
      { width: 0, height: 0 },
    ], { delay: irisDelay, duration: walkMilliseconds - irisDelay, easing: 'steps(8, end)', fill: 'both' });
    return { iris, animation };
  }

  async function activate(button, action) {
    const { menu, tunnel } = buttons.get(button);
    if (menu.travel || button.disabled) return;
    lightTunnel(menu, tunnel, false);
    button.focus({ preventScroll: true });
    window.minerAudio?.play?.({ cue: 'uiConfirm' });
    if (reduceMotion.matches) {
      action();
      return;
    }

    const { stage, cage } = menu;
    const travel = { rider: cage.querySelector('.shaft-rider'), animations: [], iris: null };
    menu.travel = travel;
    stage.classList.add('is-travelling');
    try {
      // Resolve the current cage movement, including a tap before the lift has arrived.
      const scale = cage.getBoundingClientRect().width / 27;
      await Promise.allSettled(cage.getAnimations().map(animation => animation.finished));
      if (menu.travel !== travel) return;

      const distance = (tunnel.dataset.side === 'L' ? -38 : 38) * scale;
      travel.rider.style.setProperty('--walk-duration', walkMilliseconds + 'ms');
      travel.rider.classList.add('is-walking');
      const walk = travel.rider.animate([
        { transform: 'translateX(0)' },
        { transform: `translateX(${distance}px)` },
      ], { duration: walkMilliseconds, easing: 'steps(19, end)', fill: 'forwards' });
      const { iris, animation } = closeIris(stage, tunnel, scale);
      travel.iris = iris;
      travel.animations.push(walk, animation);
      await Promise.allSettled(travel.animations.map(item => item.finished));
      if (menu.travel !== travel) return;
    } finally {
      if (menu.travel === travel) stopTravel(menu);
    }
    action();
  }

  function focusTitle() {
    title.active.querySelector('.shaft-branch').focus({ preventScroll: true });
  }

  window.shaftMenu = {
    activate,
    focusTitle,
  };

  if (!titleScreen.hidden && !reduceMotion.matches) {
    title.cage.classList.add('is-arriving');
    title.cage.addEventListener('animationend', () => title.cage.classList.remove('is-arriving'), { once: true });
  }
  if (!titleScreen.hidden && document.activeElement === document.body) focusTitle();
})();
