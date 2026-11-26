(() => {
  const lift = document.getElementById('mineLift');
  const riders = document.getElementById('mineLiftRiders');
  const depth = document.getElementById('mineLiftDepth');
  const lamp = document.getElementById('mineLampFade');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motionReduced = () => reduceMotion.matches || window.MinerGameUI?.reduceMotion();
  let shownScene;
  let pendingScene;
  let lampAnimation;

  lift.addEventListener('cancel', event => event.preventDefault());
  lift.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });

  function updateLift(progress, getCrew) {
    if (progress >= 1) {
      if (lift.open) lift.close();
      return;
    }

    const stationary = motionReduced();
    const eased = progress * progress * (3 - 2 * progress);
    lift.style.setProperty('--lift-depth', stationary ? 0 : eased);
    lift.style.setProperty('--lift-opacity', stationary ? 1 : Math.min(1, (1 - progress) / 0.18));
    depth.hidden = stationary;
    const reading = `井深 ${Math.round(eased * 40)} m`;
    if (depth.textContent !== reading) depth.textContent = reading;

    if (!lift.open) {
      riders.replaceChildren(...getCrew().map(miner => {
        const sprite = document.createElement('span');
        sprite.style.backgroundImage = `url("${globalThis.MinerCharacterArt?.url(miner.character, 'idle') ?? `miner-pixel-v2/characters/${miner.character}/idle.png`}")`;
        return sprite;
      }));
      lift.showModal();
    }
  }

  function resetLamp() {
    lamp.hidden = true;
    lampAnimation?.cancel();
    lampAnimation = null;
    pendingScene = null;
  }

  function render(next, paint) {
    if (pendingScene?.key === next.key) return;

    const previous = shownScene;
    function commit() {
      paint();
      shownScene = next;
    }
    if (!pendingScene && previous?.key === next.key) {
      commit();
      return;
    }

    resetLamp();
    const enteringReport = previous?.phase === 'combat' && next.report;
    const leavingReport = previous?.phase === 'report' && previous.report &&
      (next.phase === 'map' || next.phase === 'combat');
    if (previous?.run !== next.run || (!enteringReport && !leavingReport) ||
        motionReduced() || document.hidden) {
      commit();
      return;
    }

    pendingScene = next;
    lamp.hidden = false;
    const dim = lamp.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 210, easing: 'steps(5, end)', fill: 'forwards',
    });
    lampAnimation = dim;
    dim.onfinish = () => {
      if (lampAnimation !== dim) return;
      pendingScene = null;
      commit();
      const light = lamp.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 300, easing: 'steps(7, end)', fill: 'forwards',
      });
      lampAnimation = light;
      dim.cancel();
      light.onfinish = () => {
        if (lampAnimation === light) resetLamp();
      };
    };
  }

  globalThis.MinerTransitions = { render, updateLift, covering: () => !lamp.hidden };
})();
