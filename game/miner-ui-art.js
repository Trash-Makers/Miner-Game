/* ==========================================================================
   深坑掘金团 · 领灯下井 — UI v4.0 「矿业公司作业终端」完全重构
   设计取向（与 v1/v2/v3 的矿灯/立绘/取景框路线切断关系）：
     · Risk of Rain 2 — HUD 收缩进四角，不占用战斗画面，极简轮廓图标
     · Hollow Knight  — 装备页三段式结构：已选摘要条 / 容量导轨 / 可选网格
     · Dead Cells      — 冷暖双色对比做可读性，标题用模切镂空字而非书法字
   接入方式不变：零侵入外挂，不改游戏逻辑文件，只包装既有 DOM。
   ========================================================================== */

(() => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.__MINER_UI_ART_V4__) return;
  window.__MINER_UI_ART_V4__ = true;

  // ---------- 图标：扁平单色线性符号（非像素立绘，呼应 RoR2 的极简轮廓语言） ----------

  const RELIC_SIGNS = {
    hw: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="9" width="14" height="10" rx="1"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/></svg>`,
    dm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 4 13h6l-2 8 10-12h-6l2-6z"/></svg>`,
    sv: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 21s7-5.2 7-11a7 7 0 0 0-14 0c0 5.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>`,
    ec: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M8 10h8M8 14h8"/></svg>`,
    sk: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="4"/></svg>`,
    my: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2 3 9l9 13 9-13-9-7z"/><path d="M3 9h18"/></svg>`,
    cs: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="7"/><path d="M12 8v4l3 2"/></svg>`,
  };

  const NODE_SIGNS = {
    mine: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 9l8-6 8 6v6l-8 6-8-6V9z"/></svg>`,
    timed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg>`,
    hunt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>`,
    elite: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2 3 9l9 13 9-13-9-7z"/></svg>`,
    shop: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 7h16l-1 5H5L4 7z"/><path d="M6 12v7h12v-7M9 19v-4h6v4"/></svg>`,
    camp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3c3 4 4 6 4 9a4 4 0 1 1-8 0c0-3 1-5 4-9z"/></svg>`,
    shrine: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2v6M7 8h10l2 12H5L7 8z"/></svg>`,
    reliquary: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="6" width="14" height="14" rx="1"/><path d="M9 6V4h6v2"/></svg>`,
    boss: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 9l3-5 3 4 3-5 3 5 3-4 3 5-2 10H5L3 9z"/></svg>`,
  };

  const DEPTH_MARKS = [
    { pct: 6, label: '-40m' }, { pct: 24, label: '-110m' }, { pct: 42, label: '-180m' },
    { pct: 60, label: '-260m' }, { pct: 78, label: '-330m' }, { pct: 94, label: '终' },
  ];

  function signFor(id, rarity) {
    if (rarity === 'mythic' || (id && id.startsWith('my_'))) return RELIC_SIGNS.my;
    const prefix = id ? id.slice(0, 2) : '';
    return RELIC_SIGNS[prefix] || RELIC_SIGNS.ec;
  }

  // ---------- 1. 终端外壳：四角锚定 HUD（非通栏横幅），战斗时进一步收缩 ----------

  function mountShell() {
    if (!document.getElementById('gxRig')) {
      const rig = document.createElement('div');
      rig.id = 'gxRig';
      rig.setAttribute('aria-hidden', 'true');
      rig.innerHTML = `
        <span class="gx-rig-bolt tl"></span><span class="gx-rig-bolt tr"></span>
        <span class="gx-rig-bolt bl"></span><span class="gx-rig-bolt br"></span>
        <span class="gx-scan"></span>`;
      document.body.prepend(rig);
    }

    if (!document.getElementById('gxTag')) {
      const tag = document.createElement('div');
      tag.id = 'gxTag';
      tag.setAttribute('aria-hidden', 'true');
      tag.innerHTML = `
        <span class="gx-tag-id">GX-07</span>
        <span class="gx-tag-name">深坑掘金团<small>领灯下井</small></span>`;
      const topbar = document.getElementById('topbar');
      if (topbar) topbar.before(tag); else document.body.prepend(tag);
    }

    if (!document.getElementById('gxReadout')) {
      const ro = document.createElement('div');
      ro.id = 'gxReadout';
      ro.setAttribute('aria-hidden', 'true');
      ro.innerHTML = `
        <span class="gx-ro-row"><b id="gxPhase">井口</b></span>
        <span class="gx-ro-row gx-ro-stage"><i id="gxStage">层级 Ⅰ</i></span>`;
      document.body.append(ro);
    }

    const topbar = document.getElementById('topbar');
    if (topbar && !topbar.querySelector('.gx-brand-chip')) {
      const chip = document.createElement('span');
      chip.className = 'gx-brand-chip';
      chip.setAttribute('aria-hidden', 'true');
      chip.textContent = 'GX-07 · 领灯下井';
      topbar.prepend(chip);
    }
    if (topbar && !document.getElementById('minerManualBtn')) {
      const btn = document.createElement('button');
      btn.id = 'minerManualBtn';
      btn.type = 'button';
      btn.className = 'action-btn gx-manual-btn';
      btn.textContent = '作业手册';
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', () => {
        const open = document.body.classList.toggle('manual-open');
        btn.classList.toggle('active', open);
        btn.setAttribute('aria-expanded', String(open));
      });
      topbar.append(btn);
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && document.body.classList.contains('manual-open')) {
          document.body.classList.remove('manual-open');
          btn.classList.remove('active');
          btn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    const codeInput = document.getElementById('roomCode');
    if (codeInput && !codeInput.placeholder) codeInput.placeholder = '口令 6 位';

    // 联机人数：原生 select 做成「拨杆开关」而非步进器
    const countSelect = document.getElementById('onlineCount');
    const countLabel = countSelect?.closest('label');
    if (countSelect && countLabel && !countLabel.classList.contains('miner-sr-control')) {
      countLabel.classList.add('miner-sr-control');
      countSelect.tabIndex = -1;
      countLabel.setAttribute('aria-hidden', 'true');
      const rocker = document.createElement('div');
      rocker.className = 'gx-rocker';
      rocker.setAttribute('role', 'group');
      rocker.setAttribute('aria-label', '联机人数');
      rocker.innerHTML = [...countSelect.options].map((o, i) =>
        `<button type="button" class="gx-rocker-notch${o.value === countSelect.value ? ' on' : ''}" data-idx="${i}" aria-pressed="${o.value === countSelect.value}">${o.textContent.replace(/[^0-9]/g, '') || o.textContent}</button>`
      ).join('');
      rocker.addEventListener('click', e => {
        const b = e.target.closest('.gx-rocker-notch');
        if (!b) return;
        const idx = Number(b.dataset.idx);
        if (countSelect.selectedIndex === idx) return;
        countSelect.selectedIndex = idx;
        countSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });
      countSelect.addEventListener('change', () => {
        rocker.querySelectorAll('.gx-rocker-notch').forEach((n, i) => {
          const selected = i === countSelect.selectedIndex;
          n.classList.toggle('on', selected);
          n.setAttribute('aria-pressed', String(selected));
        });
      });
      countLabel.after(rocker);
    }
  }

  // ---------- 3. 战利品三选一：图章式 token 分配栏 + 扁平符号卡 ----------

  function upgradeClearReward() {
    const panel = document.getElementById('clearReward');
    if (!panel || panel.hidden) return;

    const label = document.getElementById('rewardRecipientLabel');
    const select = document.getElementById('rewardRecipient');
    let bar = panel.querySelector('.gx-assign-bar');

    if (label && select && !label.hidden && select.options.length > 1) {
      label.classList.add('miner-sr-control');
      label.setAttribute('aria-hidden', 'true');
      select.tabIndex = -1;
      const sig = [...select.options].map(o => `${o.value}:${o.textContent}`).join('|');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'gx-assign-bar';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', '入库归属');
        label.after(bar);
      }
      if (bar.dataset.sig !== sig) {
        bar.dataset.sig = sig;
        bar.replaceChildren();
        const tag = document.createElement('span');
        tag.className = 'gx-assign-label';
        tag.textContent = '入库归属';
        bar.append(tag);
        for (const opt of select.options) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gx-assign-chip';
          btn.value = opt.value;
          btn.textContent = opt.textContent;
          btn.addEventListener('click', () => {
            if (select.value === opt.value) return;
            select.value = opt.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          });
          bar.append(btn);
        }
      }
      for (const chip of bar.querySelectorAll('.gx-assign-chip')) {
        const selected = chip.value === select.value;
        chip.classList.toggle('on', selected);
        if (chip.getAttribute('aria-pressed') !== String(selected)) {
          chip.setAttribute('aria-pressed', String(selected));
        }
      }
    } else if (bar) {
      bar.remove();
    }

    for (const card of panel.querySelectorAll('.reward-card')) {
      if (card.querySelector('.gx-relic-sign')) continue;
      const sign = document.createElement('span');
      sign.className = 'gx-relic-sign';
      sign.setAttribute('aria-hidden', 'true');
      sign.innerHTML = signFor(card.dataset.reward, card.dataset.rarity);
      card.prepend(sign);
    }
  }

  // ---------- 4. 商店与神殿：货架条卡片 + 祭坛面板 ----------

  function upgradeChapterActions() {
    const actions = document.getElementById('chapterActions');
    if (!actions) return;
    const allBtns = [...actions.querySelectorAll(':scope > .chapter-action')];
    const isShop = allBtns.some(b => b.dataset.action === 'leave-shop' || b.dataset.action === 'reroll');

    for (const btn of allBtns) {
      if (btn.dataset.uiEnhanced) continue;
      const raw = btn.textContent || '';
      const id = btn.dataset.action || '';

      if (/^(普通|稀有|神话|消耗品)\s*·\s*/.test(raw)) {
        const parts = raw.split(' · ');
        const tag = parts[0] || '';
        const name = parts[1] || '';
        const price = parts[2] || '';
        const desc = parts.slice(3).join(' · ');
        const rarity = tag === '神话' ? 'mythic' : tag === '稀有' ? 'rare' : tag === '消耗品' ? 'consumable' : 'common';
        btn.dataset.uiShop = 'card';
        btn.dataset.uiRarity = rarity;
        btn.dataset.uiEnhanced = '1';
        btn.innerHTML = `
          <span class="gx-shelf-rail" data-rarity="${rarity}"></span>
          <span class="gx-shelf-top"><span class="gx-shelf-tag">${tag}</span><span class="gx-shelf-price">${price}</span></span>
          <span class="gx-shelf-head"><span class="gx-shelf-sign">${signFor(id, rarity)}</span><span class="gx-shelf-name">${name}</span></span>
          <span class="gx-shelf-desc">${desc}</span>`;
      } else if (raw === '已售出') {
        btn.dataset.uiShop = 'card';
        btn.dataset.uiEnhanced = '1';
      } else if (id === 'forge' || id === 'wind') {
        const parts = raw.split(' · ');
        btn.dataset.uiShrine = 'card';
        btn.dataset.uiEnhanced = '1';
        btn.innerHTML = `<span class="gx-altar-mark">◆</span><span class="gx-altar-title">${parts[0] || raw}</span><span class="gx-altar-detail">${parts.slice(1).join(' · ')}</span>`;
      }
    }

    if (isShop && !actions.querySelector('.gx-shelf-grid')) {
      const buyers = [], shelf = [], footer = [];
      for (const btn of allBtns) {
        const id = btn.dataset.action || '';
        if (id.startsWith('shop-player-')) buyers.push(btn);
        else if (btn.dataset.uiShop === 'card') shelf.push(btn);
        else footer.push(btn);
      }
      if (buyers.length) {
        const bar = document.createElement('div');
        bar.className = 'gx-buyer-bar';
        const lbl = document.createElement('span');
        lbl.className = 'gx-buyer-label';
        lbl.textContent = '购买归属';
        bar.append(lbl, ...buyers);
        actions.append(bar);
      }
      if (shelf.length) {
        const grid = document.createElement('div');
        grid.className = 'gx-shelf-grid';
        grid.append(...shelf);
        actions.append(grid);
      }
      if (footer.length) {
        const fbar = document.createElement('div');
        fbar.className = 'gx-footer-bar';
        fbar.append(...footer);
        actions.append(fbar);
      }
    }
  }

  // ---------- 5. 结算页：MVP 标记（扁平符号，非皇冠贴纸） ----------

  function upgradeClearReport() {
    const report = document.getElementById('clearReport');
    if (!report || report.hidden) return;
    const cards = [...report.querySelectorAll('.report-miners .crew-card')];
    if (cards.length < 2) return;

    let bestCard = null, bestScore = -1;
    for (const card of cards) {
      const dts = [...card.querySelectorAll('dt')];
      const dmgDt = dts.find(dt => dt.textContent.includes('伤害'));
      const dmgVal = dmgDt?.nextElementSibling?.textContent || '';
      const dmg = parseFloat(dmgVal.split('/')[0]) || 0;
      if (dmg > bestScore) { bestScore = dmg; bestCard = card; }
    }
    if (bestCard && bestScore > 0) {
      for (const card of cards) {
        const isBest = card === bestCard;
        card.classList.toggle('is-mvp', isBest);
        const h3 = card.querySelector('h3');
        if (h3 && isBest && !h3.querySelector('.gx-mvp-mark')) {
          const mark = document.createElement('span');
          mark.className = 'gx-mvp-mark';
          mark.setAttribute('aria-hidden', 'true');
          mark.textContent = '最高输出';
          h3.append(mark);
        }
      }
    }
  }

  // ---------- 6. 勘探路线：深度标尺 + 扁平节点符号 ----------

  function classifyNodeKind(btn) {
    const id = btn.dataset.node || '';
    const text = btn.textContent || '';
    if (btn.classList.contains('boss') || id === 'boss') return 'boss';
    if (id === 'trader' || text.includes('商店')) return 'shop';
    if (id === 'camp' || text.includes('营火')) return 'camp';
    if (id === 'shrine' || text.includes('神殿')) return 'shrine';
    if (id === 'reliquary' || text.includes('长明灯')) return 'reliquary';
    if (id === 'elite' || text.includes('精英')) return 'elite';
    if (id === 'gold-rush' || text.includes('淘金')) return 'timed';
    if (id === 'guards' || text.includes('清剿')) return 'hunt';
    return 'mine';
  }

  function upgradeRouteMap() {
    const map = document.getElementById('routeMap');
    if (!map || map.hidden) return;
    if (!map.querySelector('.gx-depth-scale')) {
      const scale = document.createElement('div');
      scale.className = 'gx-depth-scale';
      scale.setAttribute('aria-hidden', 'true');
      scale.innerHTML = DEPTH_MARKS.map(m => `<span class="gx-depth-mark" style="top:${m.pct}%">${m.label}</span>`).join('');
      map.prepend(scale);
    }
    for (const btn of map.querySelectorAll('.route-node')) {
      const kind = classifyNodeKind(btn);
      if (btn.dataset.nodeKind !== kind) btn.dataset.nodeKind = kind;
      if (!btn.querySelector('.gx-node-sign')) {
        const sign = document.createElement('span');
        sign.className = 'gx-node-sign';
        sign.setAttribute('aria-hidden', 'true');
        sign.innerHTML = NODE_SIGNS[kind] || NODE_SIGNS.mine;
        btn.prepend(sign);
      }
    }
  }

  function decorateRosterFast() {
    const roster = document.getElementById('roster');
    if (!roster) return;
    const cards = roster.children;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!card.classList.contains('slot-card') || card.classList.contains('empty')) continue;
      const title = card.firstElementChild;
      if (!title || !title.classList.contains('slot-title')) continue;
      const leftSpan = title.firstElementChild;
      const rightSpan = title.lastElementChild;
      if (leftSpan?.style.color && card.style.getPropertyValue('--slot-color') !== leftSpan.style.color) {
        card.style.setProperty('--slot-color', leftSpan.style.color);
      }
      if (rightSpan) {
        const txt = rightSpan.textContent || '';
        const slash = txt.indexOf('/');
        if (slash > 0) {
          const cur = parseFloat(txt.slice(txt.indexOf(' ') + 1, slash));
          const max = parseFloat(txt.slice(slash + 1));
          if (max > 0 && !Number.isNaN(cur)) {
            const pct = Math.max(0, Math.min(100, Math.round((cur / max) * 100)));
            const pctStr = pct + '%';
            if (card.style.getPropertyValue('--oil-pct') !== pctStr) card.style.setProperty('--oil-pct', pctStr);
            const low = pct <= 25 ? 'low' : 'ok';
            if (card.dataset.oilState !== low) card.dataset.oilState = low;
          }
        }
      }
    }
  }

  // ---------- 8. 防循环调度器 ----------

  let rafPending = false, isDecorating = false;

  function decorateAll() {
    isDecorating = true;
    try {
      upgradeClearReport();
      upgradeClearReward();
      upgradeChapterActions();
      upgradeRouteMap();
      decorateRosterFast();
    } finally {
      isDecorating = false;
    }
  }

  function schedule() {
    if (rafPending || isDecorating) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; decorateAll(); });
  }

  function init() {
    mountShell();
    decorateAll();
    window.__MINER_UI_DECORATE__ = decorateAll;

    const observer = new MutationObserver(() => { if (!isDecorating) schedule(); });
    for (const id of ['chapter', 'roster', 'hud', 'game', 'overlay']) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (id === 'game') observer.observe(el, { attributes: true, attributeFilter: ['hidden'] });
      else if (id === 'roster') observer.observe(el, { childList: true });
      else observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
