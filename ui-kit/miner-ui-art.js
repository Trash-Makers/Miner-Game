/* ==========================================================================
   深坑掘金团 · 领灯下井 — 现代游戏 UI 重构引擎 v2.0 (miner-ui-art.js)
   特性：
   1. 零下拉框选角台：把 #crewSetup 的原生 <select> 无侵入桥接为「大立绘肖像 + 4职业图腾钮 + 2流派实体卡」。
   2. 零下拉框战利品分派：把 #clearReward 的归属下拉框桥接为「矿工头像芯片栏」+ 遗物像素卡牌。
   3. 实体商店货架 & 神殿祭坛：在原按钮内部重构结构，100% 保留原有文本、禁用状态与点击事件。
   4. 新版结算页增强：自动识别 #clearReport 的最高输出矿工并授予 MVP 徽章。
   5. 极简战斗 HUD：收起底部 8 行说明书为右上角「? 手册」抽屉，#roster 60FPS 零 DOM 创建。
   ========================================================================== */

(() => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.__MINER_UI_ART_V2__) return;
  window.__MINER_UI_ART_V2__ = true;

  // ---------- 1. 原创像素风主徽标与四职业英雄半身立绘（SVG crispEdges） ----------

  const HERO_CREST_SVG = `<svg class="mgh-crest" viewBox="0 0 68 60" shape-rendering="crispEdges" aria-hidden="true">
    <g>
      <rect x="14" y="12" width="4" height="4" fill="#6f4830"/><rect x="18" y="16" width="4" height="4" fill="#8b5c3b"/>
      <rect x="22" y="20" width="4" height="4" fill="#6f4830"/><rect x="42" y="40" width="4" height="4" fill="#8b5c3b"/>
      <rect x="46" y="44" width="4" height="4" fill="#6f4830"/><rect x="50" y="48" width="4" height="4" fill="#4b3022"/>
      <rect x="8" y="10" width="12" height="3" fill="#9ea6b2"/><rect x="6" y="13" width="4" height="5" fill="#6e7684"/>
      <rect x="18" y="8" width="6" height="3" fill="#cfd6e0"/><rect x="50" y="12" width="4" height="4" fill="#6b7280"/>
      <rect x="46" y="16" width="4" height="4" fill="#9aa2b0"/><rect x="42" y="20" width="4" height="4" fill="#6b7280"/>
      <rect x="22" y="40" width="4" height="4" fill="#9aa2b0"/><rect x="18" y="44" width="4" height="4" fill="#6b7280"/>
      <rect x="14" y="48" width="4" height="4" fill="#484d59"/><rect x="48" y="8" width="12" height="3" fill="#c79448"/>
      <rect x="56" y="11" width="5" height="6" fill="#f7ce7a"/><rect x="45" y="6" width="5" height="3" fill="#f7ce7a"/>
    </g>
    <rect x="10" y="48" width="10" height="8" fill="#18131d"/><rect x="12" y="50" width="6" height="4" fill="#c9a24b"/><rect x="12" y="50" width="3" height="2" fill="#fff0b6"/>
    <rect x="48" y="48" width="10" height="8" fill="#18131d"/><rect x="50" y="50" width="6" height="4" fill="#4fa8d9"/><rect x="50" y="50" width="3" height="2" fill="#c8f6ff"/>
    <rect x="31" y="2" width="6" height="4" fill="#9a723b"/><rect x="28" y="6" width="12" height="3" fill="#18131d"/>
    <rect x="24" y="9" width="20" height="5" fill="#18131d"/><rect x="26" y="10" width="16" height="3" fill="#c79448"/><rect x="28" y="10" width="8" height="2" fill="#f7ce7a"/>
    <rect x="20" y="14" width="28" height="26" fill="#18131d"/><rect x="23" y="16" width="22" height="22" fill="#472822"/><rect x="25" y="18" width="18" height="18" fill="#8f4a24"/>
    <rect x="26" y="14" width="2" height="26" fill="#6b5038"/><rect x="40" y="14" width="2" height="26" fill="#6b5038"/>
    <g class="mgh-crest-flame">
      <rect x="31" y="19" width="6" height="4" fill="#f4a653"/><rect x="29" y="23" width="10" height="10" fill="#f7b552"/>
      <rect x="31" y="24" width="6" height="8" fill="#ffe7a8"/><rect x="33" y="26" width="2" height="4" fill="#ffffff"/>
    </g>
    <rect x="18" y="40" width="32" height="6" fill="#18131d"/><rect x="20" y="41" width="28" height="4" fill="#9a6b38"/>
    <rect x="22" y="41" width="16" height="2" fill="#e6b663"/><rect x="22" y="46" width="24" height="5" fill="#18131d"/><rect x="24" y="47" width="20" height="3" fill="#5e402a"/>
  </svg>`;

  // 四职业 24×24 像素英雄半身立绘（验矿师账本 / 爆破工重锤 / 测绘员猎脉 / 修灯匠炉心）
  const CLASS_PORTRAITS = {
    ledger: `<svg viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="6" y="2" width="12" height="2" fill="#1a1520"/>
      <rect x="5" y="4" width="14" height="4" fill="#c79448"/><rect x="7" y="4" width="8" height="2" fill="#ffe399"/>
      <rect x="9" y="5" width="4" height="2" fill="#fff8d6"/>
      <rect x="4" y="8" width="16" height="2" fill="#7d592b"/>
      <rect x="7" y="10" width="10" height="5" fill="#f0c59c"/><rect x="7" y="10" width="10" height="1" fill="#d49e76"/>
      <rect x="8" y="11" width="3" height="2" fill="#231c29"/><rect x="13" y="11" width="3" height="2" fill="#231c29"/>
      <rect x="13" y="11" width="3" height="2" fill="#7ae2ff" opacity="0.7"/><rect x="12" y="10" width="5" height="4" fill="none" stroke="#ffd873" stroke-width="1"/>
      <rect x="5" y="15" width="14" height="7" fill="#3a6e54"/><rect x="7" y="15" width="10" height="7" fill="#4e946e"/>
      <rect x="10" y="15" width="4" height="7" fill="#263b33"/><rect x="11" y="16" width="2" height="5" fill="#ffd873"/>
      <rect x="17" y="12" width="5" height="1" fill="#ffd873"/><rect x="19" y="10" width="1" height="6" fill="#c79448"/>
      <rect x="16" y="14" width="3" height="2" fill="#fff0a8"/><rect x="20" y="14" width="3" height="2" fill="#fff0a8"/>
    </svg>`,
    hammer: `<svg viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="5" y="2" width="14" height="3" fill="#4f5666"/><rect x="4" y="5" width="16" height="4" fill="#6f788a"/>
      <rect x="7" y="3" width="6" height="2" fill="#aeb7c7"/><rect x="9" y="5" width="6" height="3" fill="#ff9f43"/><rect x="10" y="6" width="4" height="1" fill="#fff0b3"/>
      <rect x="3" y="8" width="18" height="2" fill="#2d313d"/>
      <rect x="6" y="10" width="12" height="5" fill="#e6b08a"/><rect x="8" y="11" width="2" height="2" fill="#201824"/><rect x="14" y="11" width="2" height="2" fill="#201824"/>
      <rect x="7" y="13" width="10" height="3" fill="#5e3726"/>
      <rect x="3" y="16" width="18" height="7" fill="#7d3834"/><rect x="5" y="16" width="14" height="7" fill="#b34d44"/>
      <rect x="4" y="16" width="4" height="4" fill="#555e6e"/><rect x="16" y="16" width="4" height="4" fill="#555e6e"/>
      <rect x="17" y="6" width="6" height="5" fill="#3a404f"/><rect x="18" y="7" width="4" height="3" fill="#d96754"/>
      <rect x="19" y="11" width="2" height="10" fill="#8b5e3c"/>
    </svg>`,
    scout: `<svg viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="6" y="3" width="12" height="4" fill="#2c5373"/><rect x="8" y="3" width="8" height="2" fill="#4fa8d9"/>
      <rect x="5" y="6" width="14" height="3" fill="#1e2a38"/>
      <rect x="6" y="6" width="5" height="3" fill="#7be2ff"/><rect x="13" y="6" width="5" height="3" fill="#7be2ff"/>
      <rect x="7" y="7" width="2" height="1" fill="#ffffff"/><rect x="14" y="7" width="2" height="1" fill="#ffffff"/>
      <rect x="7" y="9" width="10" height="6" fill="#ecc09a"/>
      <rect x="8" y="11" width="2" height="2" fill="#1b1824"/><rect x="14" y="11" width="2" height="2" fill="#1b1824"/>
      <rect x="5" y="14" width="14" height="3" fill="#ff9f43"/><rect x="15" y="15" width="5" height="2" fill="#ffd28a"/>
      <rect x="5" y="17" width="14" height="6" fill="#2b4259"/><rect x="7" y="17" width="10" height="6" fill="#3c6282"/>
      <rect x="18" y="9" width="4" height="2" fill="#9ea8b8"/><rect x="17" y="11" width="2" height="4" fill="#7be2ff"/><rect x="21" y="11" width="2" height="4" fill="#7be2ff"/>
    </svg>`,
    keeper: `<svg viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="6" y="2" width="12" height="5" fill="#5e3a78"/><rect x="8" y="3" width="8" height="2" fill="#a26fd1"/>
      <rect x="4" y="7" width="16" height="2" fill="#3a234d"/><rect x="10" y="4" width="4" height="3" fill="#ffe699"/>
      <rect x="7" y="9" width="10" height="6" fill="#f0c59c"/>
      <rect x="8" y="11" width="2" height="2" fill="#1d1824"/><rect x="14" y="11" width="2" height="2" fill="#1d1824"/>
      <rect x="5" y="15" width="14" height="8" fill="#6b3e78"/><rect x="7" y="15" width="10" height="8" fill="#8f549e"/>
      <rect x="9" y="15" width="6" height="8" fill="#d4893b"/><rect x="11" y="16" width="2" height="6" fill="#ffe7a8"/>
      <rect x="17" y="11" width="5" height="7" fill="#1d1520"/><rect x="18" y="12" width="3" height="5" fill="#f4a653"/><rect x="19" y="13" width="1" height="3" fill="#fff6cc"/>
    </svg>`,
  };

  const CLASS_ICONS = {
    ledger: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="2" width="2" height="11" fill="#c79448"/><rect x="3" y="4" width="10" height="2" fill="#f7ce7a"/><rect x="2" y="6" width="2" height="3" fill="#8f6b3e"/><rect x="12" y="6" width="2" height="3" fill="#8f6b3e"/><rect x="1" y="9" width="5" height="2" fill="#fff0a9"/><rect x="10" y="9" width="5" height="2" fill="#fff0a9"/><rect x="5" y="13" width="6" height="2" fill="#9e743c"/></svg>`,
    hammer: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="2" y="3" width="12" height="5" fill="#18131d"/><rect x="3" y="4" width="10" height="3" fill="#d96754"/><rect x="3" y="4" width="6" height="1" fill="#ffe0a6"/><rect x="7" y="8" width="2" height="7" fill="#8b5e3c"/><rect x="6" y="13" width="4" height="2" fill="#c79448"/></svg>`,
    scout: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="1" width="2" height="5" fill="#9ea8b8"/><rect x="5" y="5" width="6" height="3" fill="#4fa8d9"/><rect x="2" y="7" width="3" height="5" fill="#7be2ff"/><rect x="11" y="7" width="3" height="5" fill="#7be2ff"/><rect x="4" y="11" width="2" height="3" fill="#d8fbff"/><rect x="10" y="11" width="2" height="3" fill="#d8fbff"/><rect x="7" y="8" width="2" height="5" fill="#3a7aa8"/></svg>`,
    keeper: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="6" y="1" width="4" height="2" fill="#c79448"/><rect x="4" y="3" width="8" height="9" fill="#18131d"/><rect x="5" y="4" width="6" height="7" fill="#a85027"/><rect x="6" y="5" width="4" height="5" fill="#f4a653"/><rect x="7" y="6" width="2" height="3" fill="#fff0b0"/><rect x="3" y="12" width="10" height="2" fill="#8f5b34"/><rect x="5" y="14" width="6" height="1" fill="#c79448"/></svg>`,
  };

  // 装备分类遗物像素图标（用于三选一卡与商店货架）
  const RELIC_ICONS = {
    hw: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="4" width="8" height="8" fill="#6f7a8c"/><rect x="6" y="2" width="4" height="12" fill="#9ea9bc"/><rect x="2" y="6" width="12" height="4" fill="#9ea9bc"/><rect x="6" y="6" width="4" height="4" fill="#1b1723"/><rect x="7" y="7" width="2" height="2" fill="#f7ce7a"/></svg>`,
    dm: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="5" width="8" height="8" fill="#d94f4f"/><rect x="5" y="6" width="6" height="6" fill="#ff846b"/><rect x="7" y="2" width="2" height="3" fill="#f7ce7a"/><rect x="9" y="1" width="2" height="2" fill="#fff3b8"/><rect x="6" y="8" width="4" height="2" fill="#fff0c2"/></svg>`,
    sv: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="3" width="10" height="7" fill="#4d8f6d"/><rect x="4" y="4" width="8" height="5" fill="#7be3aa"/><rect x="5" y="10" width="6" height="3" fill="#4d8f6d"/><rect x="7" y="13" width="2" height="2" fill="#2c5942"/><rect x="7" y="5" width="2" height="5" fill="#fff3c4"/></svg>`,
    ec: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="2" width="8" height="12" fill="#c79448"/><rect x="5" y="3" width="6" height="10" fill="#ffe18c"/><rect x="7" y="5" width="2" height="6" fill="#9a6423"/><rect x="6" y="6" width="4" height="1" fill="#9a6423"/><rect x="6" y="9" width="4" height="1" fill="#9a6423"/></svg>`,
    sk: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="1" width="2" height="14" fill="#64ceff"/><rect x="1" y="7" width="14" height="2" fill="#64ceff"/><rect x="4" y="4" width="8" height="8" fill="#234866"/><rect x="6" y="6" width="4" height="4" fill="#d4f6ff"/></svg>`,
    my: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="6" y="1" width="4" height="2" fill="#ffe799"/><rect x="4" y="3" width="8" height="10" fill="#a864e8"/><rect x="2" y="5" width="12" height="6" fill="#c98bff"/><rect x="5" y="5" width="6" height="6" fill="#fff0c4"/><rect x="7" y="7" width="2" height="2" fill="#ffffff"/><rect x="6" y="13" width="4" height="2" fill="#ffe799"/></svg>`,
    cs: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="6" y="2" width="4" height="2" fill="#d4a46a"/><rect x="5" y="4" width="6" height="2" fill="#7c5938"/><rect x="4" y="6" width="8" height="8" fill="#3ea870"/><rect x="5" y="7" width="3" height="4" fill="#b8ffd8"/></svg>`,
  };

  const NODE_ICONS = {
    mine: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="3" width="10" height="3" fill="#d8b263"/><rect x="2" y="5" width="3" height="3" fill="#9f7d3f"/><rect x="11" y="5" width="3" height="3" fill="#9f7d3f"/><rect x="7" y="6" width="2" height="8" fill="#8a5a38"/></svg>`,
    timed: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="2" width="8" height="2" fill="#e6b865"/><rect x="4" y="12" width="8" height="2" fill="#e6b865"/><rect x="5" y="4" width="6" height="3" fill="#ffe49e"/><rect x="7" y="7" width="2" height="2" fill="#f4a653"/><rect x="5" y="9" width="6" height="3" fill="#f4a653"/></svg>`,
    hunt: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="3" y="3" width="3" height="3" fill="#f08962"/><rect x="10" y="3" width="3" height="3" fill="#f08962"/><rect x="5" y="6" width="6" height="4" fill="#d95f4a"/><rect x="3" y="10" width="3" height="3" fill="#f5c99b"/><rect x="10" y="10" width="3" height="3" fill="#f5c99b"/></svg>`,
    elite: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="2" y="3" width="3" height="4" fill="#ff966b"/><rect x="11" y="3" width="3" height="4" fill="#ff966b"/><rect x="4" y="5" width="8" height="7" fill="#c94b42"/><rect x="5" y="7" width="2" height="2" fill="#ffe69e"/><rect x="9" y="7" width="2" height="2" fill="#ffe69e"/><rect x="6" y="12" width="4" height="2" fill="#8a2c2b"/></svg>`,
    shop: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="4" y="3" width="8" height="10" fill="#c79448"/><rect x="5" y="4" width="6" height="8" fill="#ffe18c"/><rect x="7" y="5" width="2" height="6" fill="#9a6423"/><rect x="6" y="6" width="4" height="1" fill="#9a6423"/><rect x="6" y="9" width="4" height="1" fill="#9a6423"/></svg>`,
    camp: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="2" width="2" height="4" fill="#ffe699"/><rect x="5" y="5" width="6" height="5" fill="#ff943b"/><rect x="6" y="6" width="4" height="3" fill="#fff0b6"/><rect x="3" y="11" width="10" height="2" fill="#825032"/><rect x="4" y="13" width="8" height="2" fill="#523121"/></svg>`,
    shrine: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="7" y="2" width="2" height="2" fill="#f0d0ff"/><rect x="5" y="4" width="6" height="4" fill="#b47fe8"/><rect x="4" y="8" width="8" height="3" fill="#8858bd"/><rect x="3" y="11" width="10" height="3" fill="#52465c"/></svg>`,
    reliquary: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="6" y="2" width="4" height="2" fill="#f7ce7a"/><rect x="5" y="4" width="6" height="2" fill="#8b653d"/><rect x="4" y="6" width="8" height="7" fill="#5ec4f2"/><rect x="6" y="7" width="3" height="4" fill="#d9fbff"/><rect x="5" y="13" width="6" height="2" fill="#3a7aa8"/></svg>`,
    boss: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><rect x="2" y="2" width="3" height="3" fill="#ffe299"/><rect x="7" y="1" width="2" height="4" fill="#ffe299"/><rect x="11" y="2" width="3" height="3" fill="#ffe299"/><rect x="3" y="5" width="10" height="7" fill="#d94440"/><rect x="5" y="7" width="2" height="2" fill="#fff2b0"/><rect x="9" y="7" width="2" height="2" fill="#fff2b0"/><rect x="5" y="12" width="6" height="2" fill="#7d1f24"/></svg>`,
  };

  const DEPTH_TICKS = [
    { top: 7, label: '-40m' },
    { top: 24.2, label: '-110m' },
    { top: 41.4, label: '-180m' },
    { top: 58.6, label: '-260m' },
    { top: 75.8, label: '-330m' },
    { top: 93, label: '深井底', boss: true },
  ];

  function relicIconFor(id, rarity) {
    if (rarity === 'mythic' || (id && id.startsWith('my_'))) return RELIC_ICONS.my;
    if (id) {
      const prefix = id.slice(0, 2);
      if (RELIC_ICONS[prefix]) return RELIC_ICONS[prefix];
    }
    return RELIC_ICONS.ec;
  }

  // ---------- 2. 一次性挂载环境层、主标题栏与手册抽屉按钮 ----------

  function mountShell() {
    if (!document.getElementById('minerViewfinder')) {
      const vf = document.createElement('div');
      vf.id = 'minerViewfinder';
      vf.setAttribute('aria-hidden', 'true');
      vf.innerHTML = '<span class="vf-corner tr"></span><span class="vf-corner bl"></span><span class="vf-vignette"></span>';
      document.body.prepend(vf);
    }

    if (!document.getElementById('minerAmbientLayer')) {
      const amb = document.createElement('div');
      amb.id = 'minerAmbientLayer';
      amb.setAttribute('aria-hidden', 'true');
      const embers = [
        [10, 11, 0], [24, 14, -3], [38, 10, -6], [64, 13, -2], [80, 12, -7], [92, 15, -4],
      ];
      amb.innerHTML = embers.map(
        ([x, dur, delay]) => `<span class="miner-ember" style="--x:${x}%;--dur:${dur}s;--delay:${delay}s"></span>`
      ).join('');
      document.body.prepend(amb);
    }

    if (!document.getElementById('minerGameHeader')) {
      const header = document.createElement('header');
      header.id = 'minerGameHeader';
      header.setAttribute('aria-hidden', 'true');
      header.innerHTML = `
        <div class="mgh-left">
          ${HERO_CREST_SVG}
          <div class="mgh-title-group">
            <div class="mgh-title-row">
              <span class="mgh-title">深坑掘金团</span>
              <span class="mgh-tag">领灯下井</span>
            </div>
            <div class="mgh-subtitle">单人 / 2–4 人联机合作钩爪肉鸢 · 地下矿井远征</div>
          </div>
        </div>
        <div class="mgh-right">
          <div class="mgh-stage-badge">
            <span class="mgh-stage-gem"></span>
            <div class="mgh-stage-text">
              <small id="mghPhase">井口整备</small>
              <strong id="mghStage">Ⅰ 浅层矿洞</strong>
            </div>
          </div>
        </div>
      `;
      const topbar = document.getElementById('topbar');
      if (topbar) topbar.before(header);
      else document.body.prepend(header);
    }

    // 房间码输入提示优化
    const codeInput = document.getElementById('roomCode');
    if (codeInput && !codeInput.placeholder) codeInput.placeholder = '6位房码';

    // 右上角增加「? 手册」开关 + 战斗精简左标题，将原常驻 #tip 转为现代按需浮层
    const topbar = document.getElementById('topbar');
    if (topbar && !topbar.querySelector('.combat-brand-mini')) {
      const mini = document.createElement('span');
      mini.className = 'combat-brand-mini';
      mini.setAttribute('aria-hidden', 'true');
      mini.textContent = '深坑掘金团 · 领灯下井';
      topbar.prepend(mini);
    }
    if (topbar && !document.getElementById('minerManualBtn')) {
      const btn = document.createElement('button');
      btn.id = 'minerManualBtn';
      btn.type = 'button';
      btn.className = 'action-btn';
      btn.textContent = '? 手册';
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

    // 联机人数：原生 <select> 无障碍保留（sr-only），换成实体步进器
    const countSelect = document.getElementById('onlineCount');
    const countLabel = countSelect?.closest('label');
    if (countSelect && countLabel && !countLabel.classList.contains('miner-sr-control')) {
      countLabel.classList.add('miner-sr-control');
      const stepper = document.createElement('div');
      stepper.className = 'onlineStepper';
      stepper.innerHTML = '<button type="button" class="os-prev" aria-label="减少联机人数">◀</button><span class="os-val"></span><button type="button" class="os-next" aria-label="增加联机人数">▶</button>';
      const valEl = stepper.querySelector('.os-val');
      const render = () => {
        valEl.textContent = countSelect.options[countSelect.selectedIndex]?.textContent || countSelect.value;
      };
      const step = dir => {
        const opts = countSelect.options;
        let idx = countSelect.selectedIndex + dir;
        idx = Math.max(0, Math.min(opts.length - 1, idx));
        if (idx !== countSelect.selectedIndex) {
          countSelect.selectedIndex = idx;
          countSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
        render();
      };
      stepper.querySelector('.os-prev').addEventListener('click', () => step(-1));
      stepper.querySelector('.os-next').addEventListener('click', () => step(1));
      countSelect.addEventListener('change', render);
      render();
      countLabel.after(stepper);
    }
  }

  // ---------- 3. 零下拉框选角台重构 (#crewSetup) ----------

  function upgradeCrewSetup() {
    const setup = document.getElementById('crewSetup');
    if (!setup || setup.hidden) return;

    for (const card of setup.querySelectorAll('.crew-card')) {
      if (card.querySelector('.hero-stage')) continue;
      const charSelect = card.querySelector('select[data-character]');
      const pathSelect = card.querySelector('select[data-path]');
      if (!charSelect || !pathSelect) continue;

      const h2 = card.querySelector('h2');
      const seatLabel = h2?.textContent?.trim() || '';
      const accent = h2?.style?.color || '#f3b554';
      card.style.setProperty('--card-accent', accent);

      const ps = card.querySelectorAll(':scope > p');
      const rawBioPassive = ps[0]?.textContent?.trim() || '';
      const rawSkillDetail = ps[1]?.textContent?.trim() || '';
      const firstDot = rawBioPassive.indexOf('。');
      const bio = firstDot > 0 ? rawBioPassive.slice(0, firstDot + 1) : '';
      const passive = firstDot > 0 ? rawBioPassive.slice(firstDot + 1).trim() : rawBioPassive;

      const gearItems = [...card.querySelectorAll(':scope > ul > li')].map(li => li.textContent.trim());
      const charId = charSelect.value || 'ledger';
      const pathId = pathSelect.value || '';
      const charName = charSelect.options[charSelect.selectedIndex]?.textContent || charId;
      const locked = charSelect.disabled;

      // 隐藏原始表单 <label>（保留 <select> 响应事件与测试兼容）
      for (const lbl of card.querySelectorAll(':scope > label')) {
        lbl.classList.add('miner-sr-control');
      }

      const stage = document.createElement('div');
      stage.className = 'hero-stage';
      stage.innerHTML = `
        <div class="hero-portrait-box">${CLASS_PORTRAITS[charId] || CLASS_PORTRAITS.ledger}</div>
        <div class="hero-meta">
          <div class="hero-seat-pill">● ${seatLabel}${locked ? ' · 队友席位' : ''}</div>
          <div class="hero-class-name">${charName}</div>
          <div class="hero-bio">${bio}</div>
        </div>
      `;

      const body = document.createElement('div');
      body.className = 'hero-body';

      // 4 枚实体职业图腾钮
      const classSec = document.createElement('div');
      classSec.innerHTML = `<div class="hero-section-label"><span>选择职业</span><span>4 职业</span></div>`;
      const tileGrid = document.createElement('div');
      tileGrid.className = 'class-tile-grid';
      for (const opt of charSelect.options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'class-tile' + (opt.value === charId ? ' active' : '');
        b.disabled = locked;
        b.innerHTML = `${CLASS_ICONS[opt.value] || CLASS_ICONS.ledger}<span>${opt.textContent}</span>`;
        b.addEventListener('click', () => {
          if (charSelect.disabled || charSelect.value === opt.value) return;
          charSelect.value = opt.value;
          charSelect.dispatchEvent(new Event('change', { bubbles: true }));
        });
        tileGrid.append(b);
      }
      classSec.append(tileGrid);

      const passiveBox = document.createElement('div');
      passiveBox.className = 'hero-passive-strip';
      passiveBox.textContent = passive;

      // 2 选 1 实体流派技能卡
      const pathSec = document.createElement('div');
      pathSec.innerHTML = `<div class="hero-section-label"><span>流派与主动技能</span><span>2 选 1</span></div>`;
      const pathGrid = document.createElement('div');
      pathGrid.className = 'path-card-grid';
      for (const opt of pathSelect.options) {
        const parts = opt.textContent.split('·').map(s => s.trim());
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'path-pill-btn' + (opt.value === pathId ? ' active' : '');
        b.disabled = pathSelect.disabled;
        b.innerHTML = `<strong>${parts[0] || opt.textContent}</strong><small>${parts[1] || '流派技能'}</small>`;
        b.addEventListener('click', () => {
          if (pathSelect.disabled || pathSelect.value === opt.value) return;
          pathSelect.value = opt.value;
          pathSelect.dispatchEvent(new Event('change', { bubbles: true }));
        });
        pathGrid.append(b);
      }
      pathSec.append(pathGrid);

      const skillBox = document.createElement('div');
      skillBox.className = 'hero-skill-detail';
      skillBox.textContent = rawSkillDetail;

      const gearBox = document.createElement('div');
      gearBox.className = 'hero-gear-chips';
      gearBox.innerHTML = gearItems.map((txt, idx) => {
        const isBridge = idx === 0 && txt.startsWith('通用装备联动');
        const clean = isBridge ? txt.replace(/^通用装备联动\s*·\s*/, '联动 · ') : txt;
        return `<div class="hero-gear-chip${isBridge ? ' bridge' : ''}"><i>${isBridge ? '★' : '◆'}</i><span>${clean}</span></div>`;
      }).join('');

      body.append(classSec, passiveBox, pathSec, skillBox, gearBox);
      card.classList.add('is-upgraded');
      card.prepend(stage, body);
    }
  }

  // ---------- 4. 战利品三选一与零下拉框归属栏 (#clearReward) ----------

  function upgradeClearReward() {
    const panel = document.getElementById('clearReward');
    if (!panel || panel.hidden) return;

    const label = document.getElementById('rewardRecipientLabel');
    const select = document.getElementById('rewardRecipient');
    let chipBar = panel.querySelector('.recipient-chip-bar');

    if (label && select && !label.hidden && select.options.length > 1) {
      label.classList.add('miner-sr-control');
      const sig = [...select.options].map(o => `${o.value}:${o.textContent}`).join('|') + '@' + select.value;
      if (!chipBar) {
        chipBar = document.createElement('div');
        chipBar.className = 'recipient-chip-bar';
        label.after(chipBar);
      }
      if (chipBar.dataset.sig !== sig) {
        chipBar.dataset.sig = sig;
        chipBar.replaceChildren();
        const tag = document.createElement('span');
        tag.className = 'recipient-chip-label';
        tag.textContent = '分配给矿工';
        chipBar.append(tag);
        for (const opt of select.options) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'recipient-chip' + (opt.value === select.value ? ' active' : '');
          btn.textContent = opt.textContent;
          btn.addEventListener('click', () => {
            if (select.value === opt.value) return;
            select.value = opt.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          });
          chipBar.append(btn);
        }
      }
    } else if (chipBar) {
      chipBar.remove();
    }

    for (const card of panel.querySelectorAll('.reward-card')) {
      if (card.querySelector('.reward-art-frame')) continue;
      const frame = document.createElement('div');
      frame.className = 'reward-art-frame';
      frame.setAttribute('aria-hidden', 'true');
      frame.innerHTML = relicIconFor(card.dataset.reward, card.dataset.rarity);
      card.prepend(frame);
    }
  }

  // ---------- 5. 商店货架与神殿祭坛实体卡 (#chapterActions) ----------

  function upgradeChapterActions() {
    const actions = document.getElementById('chapterActions');
    if (!actions) return;

    const allBtns = [...actions.querySelectorAll(':scope > .chapter-action')];
    const isShop = allBtns.some(b => b.dataset.action === 'leave-shop' || b.dataset.action === 'reroll');

    for (const btn of allBtns) {
      if (btn.dataset.uiEnhanced) continue;
      const raw = btn.textContent || '';
      const id = btn.dataset.action || '';

      // 商店装备 / 消耗品按钮转换为实体货架卡（保留全部原文确保兼容）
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
          <span class="shop-card-top">
            <span class="shop-rarity-tag">${tag}</span>
            <span class="shop-price-tag">${price}</span>
          </span>
          <span class="shop-card-head">
            <span class="shop-card-icon" aria-hidden="true">${relicIconFor(id, rarity)}</span>
            <span class="shop-card-name">${name}</span>
          </span>
          <span class="shop-card-desc">${desc}</span>
        `;
      } else if (raw === '已售出') {
        btn.dataset.uiShop = 'card';
        btn.dataset.uiEnhanced = '1';
      } else if (id === 'forge' || id === 'wind') {
        const parts = raw.split(' · ');
        btn.dataset.uiShrine = 'card';
        btn.dataset.uiEnhanced = '1';
        btn.innerHTML = `
          <span class="shrine-title">✦ ${parts[0] || raw}</span>
          <span class="shrine-detail">${parts.slice(1).join(' · ')}</span>
        `;
      }
    }

    // 商店三层分区（移动真实按钮节点，100% 保留原有点击事件与禁用逻辑）
    if (isShop && !actions.querySelector('.shop-shelf-grid')) {
      const buyers = [];
      const shelf = [];
      const footer = [];
      for (const btn of allBtns) {
        const id = btn.dataset.action || '';
        if (id.startsWith('shop-player-')) buyers.push(btn);
        else if (btn.dataset.uiShop === 'card') shelf.push(btn);
        else footer.push(btn);
      }
      if (buyers.length) {
        const bar = document.createElement('div');
        bar.className = 'shop-buyers-bar';
        const lbl = document.createElement('span');
        lbl.className = 'shop-buyers-label';
        lbl.textContent = '购买归属';
        bar.append(lbl, ...buyers);
        actions.append(bar);
      }
      if (shelf.length) {
        const grid = document.createElement('div');
        grid.className = 'shop-shelf-grid';
        grid.append(...shelf);
        actions.append(grid);
      }
      if (footer.length) {
        const fbar = document.createElement('div');
        fbar.className = 'shop-footer-bar';
        fbar.append(...footer);
        actions.append(fbar);
      }
    }
  }

  // ---------- 6. 逐关结算 MVP 勋章增强 (#clearReport) ----------

  function upgradeClearReport() {
    const report = document.getElementById('clearReport');
    if (!report || report.hidden) return;
    const cards = [...report.querySelectorAll('.report-miners .crew-card')];
    if (cards.length < 2) return;

    let bestCard = null;
    let bestScore = -1;
    for (const card of cards) {
      const dts = [...card.querySelectorAll('dt')];
      const dmgDt = dts.find(dt => dt.textContent.includes('伤害'));
      const dmgVal = dmgDt?.nextElementSibling?.textContent || '';
      const dmg = parseFloat(dmgVal.split('/')[0]) || 0;
      if (dmg > bestScore) {
        bestScore = dmg;
        bestCard = card;
      }
    }
    if (bestCard && bestScore > 0) {
      for (const card of cards) {
        const isBest = card === bestCard;
        card.classList.toggle('is-mvp', isBest);
        const h3 = card.querySelector('h3');
        if (h3 && isBest && !h3.querySelector('.mvp-crown')) {
          const crown = document.createElement('span');
          crown.className = 'mvp-crown';
          crown.setAttribute('aria-hidden', 'true');
          crown.textContent = '★ MVP';
          h3.append(crown);
        }
      }
    }
  }

  // ---------- 7. 路线图深度刻度与节点徽章 (#routeMap) ----------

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
    if (id === 'guards' || text.includes('清剪')) return 'hunt';
    return 'mine';
  }

  function upgradeRouteMap() {
    const map = document.getElementById('routeMap');
    if (!map || map.hidden) return;
    if (!map.querySelector('.miner-depth-rail')) {
      const rail = document.createElement('div');
      rail.className = 'miner-depth-rail';
      rail.setAttribute('aria-hidden', 'true');
      rail.innerHTML = DEPTH_TICKS.map(
        t => `<span class="miner-depth-tick${t.boss ? ' boss-depth' : ''}" style="top:${t.top}%">${t.label}</span>`
      ).join('');
      map.prepend(rail);
    }
    for (const btn of map.querySelectorAll('.route-node')) {
      const kind = classifyNodeKind(btn);
      if (btn.dataset.nodeKind !== kind) btn.dataset.nodeKind = kind;
      if (!btn.querySelector('.node-badge')) {
        const badge = document.createElement('span');
        badge.className = 'node-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML = NODE_ICONS[kind] || NODE_ICONS.mine;
        btn.prepend(badge);
      }
    }
  }

  // ---------- 8. 章节氛围同步 + 60FPS 零分配灯油表 ----------

  function syncStageAndPhase() {
    let stage = 1;
    let phase = 'setup';
    let descent = '';
    const proto = window.__MINER_PROTOTYPE__;
    if (proto && typeof proto.getState === 'function') {
      try {
        const st = proto.getState();
        if (st?.chapter?.stage) stage = st.chapter.stage;
        if (st?.chapter?.phase) phase = st.chapter.phase;
        const curId = st?.chapter?.current?.id ?? '';
        if (typeof curId === 'string' && curId.startsWith('training-')) {
          descent = curId.slice('training-'.length);
        }
      } catch {}
    }

    const stageStr = String(stage);
    const stageChanged = document.body.dataset.stage !== undefined && document.body.dataset.stage !== stageStr;
    const phaseChanged = document.body.dataset.phase !== undefined && document.body.dataset.phase !== phase
      && (phase === 'report' || phase === 'map' || phase === 'won' || phase === 'lost');
    if (document.body.dataset.stage !== stageStr) document.body.dataset.stage = stageStr;
    if (document.body.dataset.phase !== phase) document.body.dataset.phase = phase;
    if (stageChanged || phaseChanged) {
      document.body.classList.remove('scene-shift');
      void document.body.offsetWidth;
      document.body.classList.add('scene-shift');
      clearTimeout(window.__minerSceneShiftTimer);
      window.__minerSceneShiftTimer = setTimeout(() => document.body.classList.remove('scene-shift'), 750);
    }
    if (descent) {
      if (document.body.dataset.descent !== descent) document.body.dataset.descent = descent;
    } else if (document.body.dataset.descent) {
      delete document.body.dataset.descent;
    }

    const elStage = document.getElementById('mghStage');
    const elPhase = document.getElementById('mghPhase');
    if (elStage && elPhase) {
      const stageNames = { 1: 'Ⅰ 浅层矿洞', 2: 'Ⅱ 熔岩矿脊', 3: 'Ⅲ 雷光深渊' };
      const phaseNames = {
        setup: '井口整备', map: '地下勘探图', room: '石室拉择',
        report: '战果结算', combat: '井下作业', won: '远征通关', lost: '灯油耗尽',
      };
      const sLabel = stageNames[stage] || 'Ⅰ 浅层矿洞';
      const pLabel = descent
        ? ['下潜 1/3 · 矿井口', '下潜 2/3 · 木梁井道', '下潜 3/3 · 岩层深处'][Number(descent)] || '井下作业'
        : (phaseNames[phase] || '领灯下井');
      if (elStage.textContent !== sLabel) elStage.textContent = sLabel;
      if (elPhase.textContent !== pLabel) elPhase.textContent = pLabel;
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

  // ---------- 9. 防循环调度器 ----------

  let rafPending = false;
  let isDecorating = false;

  function decorateAll() {
    isDecorating = true;
    try {
      syncStageAndPhase();
      upgradeCrewSetup();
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
    requestAnimationFrame(() => {
      rafPending = false;
      decorateAll();
    });
  }

  function init() {
    mountShell();
    decorateAll();
    window.__MINER_UI_DECORATE__ = decorateAll;

    const observer = new MutationObserver(() => {
      if (!isDecorating) schedule();
    });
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
