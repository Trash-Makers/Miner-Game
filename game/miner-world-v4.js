// 深坑掘金团 · 怪物与地图 v4（World v4）
// ① 怪物：18 种（12 通用 + 每章 2 种专属）+ 冠军词缀（以撒式）+ 精英；统一的攻击类型、伤害上限、索敌规则。
// ② 出怪：每个房间 1~3 个固定出怪口（按种子定位置），按「小队 → 波次」出怪，出怪前 1.5 秒预警；大矿砸进出怪口能堵口。
// ③ 地图：种子 → 地形骨架（7 种）+ 机关（弹簧桩/弹板/一次性闸门/落闸/火药桶/落石/矿车/警钟/宝箱/愚人金/间歇泉/熔岩池/水洼/虫洞）
//    + 房间词缀；机关只辅助战斗、可以整蛊，但从不直接扣玩家灯油。
// ④ Boss：三个 Boss 各一个标志机制 + 半血二阶段。
// 本文件纯数据 + 纯逻辑，不碰 DOM、不用 Math.random（全部走种子）；浏览器挂 globalThis.MinerWorldV4，Node 用 require/import。
(function () {
  'use strict';

  // ================================================================ 种子
  function hashSeed(...parts) {
    let h = 0x811c9dc5;
    const text = parts.map(p => String(p)).join('|');
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
  }

  function makeRng(seed) {
    let a = hashSeed('a', seed), b = hashSeed('b', seed), c = hashSeed('c', seed), d = seed >>> 0;
    const next = () => {
      a |= 0; b |= 0; c |= 0; d |= 0;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
    for (let i = 0; i < 15; i++) next();
    const rng = () => next();
    rng.range = (lo, hi) => lo + (hi - lo) * next();
    rng.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    rng.pick = arr => arr[Math.floor(next() * arr.length)];
    rng.chance = p => next() < p;
    rng.weighted = entries => { // [[value, weight], ...]
      const total = entries.reduce((s, e) => s + Math.max(0, e[1]), 0);
      if (total <= 0) return entries[0]?.[0];
      let roll = next() * total;
      for (const [value, weight] of entries) { roll -= Math.max(0, weight); if (roll < 0) return value; }
      return entries[entries.length - 1][0];
    };
    rng.shuffle = arr => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
      return out;
    };
    return rng;
  }

  function seedLabel(seed) {
    const hex = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0');
    return hex.slice(0, 4) + '-' + hex.slice(4);
  }

  function parseSeed(text) {
    const raw = String(text ?? '').trim();
    if (/^[0-9a-f]{4}-?[0-9a-f]{4}$/i.test(raw)) return parseInt(raw.replace('-', ''), 16) >>> 0;
    if (/^\d+$/.test(raw) && Number(raw) < 0x100000000) return Number(raw) >>> 0;
    return hashSeed('seed', raw);
  }

  // 可序列化的小随机（Mech.tick 用，状态存在 room.tickSeed 里）
  function lcgNext(room) {
    room.tickSeed = (Math.imul(room.tickSeed >>> 0, 1664525) + 1013904223) >>> 0;
    return room.tickSeed / 4294967296;
  }

  // ================================================================ 竞技场几何（与 index.html 一致）
  const ARENA = {
    W: 1080, H: 660, platformY: 99, hookRange: 390, // platformY = 钩炮座转轴（index.html 的 PLATFORM_Y）
    pitSpacing: { 1: 0, 2: 420, 3: 320, 4: 240 },
    pitClear: 95,        // 机关和岩石离顶台至少这么远
    topY: 204,           // 岩石/机关只放在这条线以下（转轴下 105；转轴从 55 挪到 99 时一起下移 44）
    goalY: 194,          // 怪物寻路的终点区：这条线以上就直奔目标矿工（转轴下 95）
    navCell: 20,
    monsterPad: 14,      // 寻路时岩石按怪物半径膨胀
    hookPad: 5,
    // 和 index.html 的 HOOK_ARC_MIN 一致：钩子只在采矿层里摆，离水平线至少约 27°，不会扫到顶台
    hookArcMin: Math.atan2(60, 118),
  };

  function pitsFor(players, arena = ARENA) {
    const n = Math.max(1, Math.min(4, players | 0));
    return Array.from({ length: n }, (_, i) => ({
      slot: i, x: arena.W / 2 + (i - (n - 1) / 2) * arena.pitSpacing[n], y: arena.platformY,
    }));
  }

  // ================================================================ 数值基准
  // HP_UNIT = 旧 MONSTER_BALANCE 普通近战血量 × Build v3 的 MONSTER_HP_MULT；DMG_UNIT = 旧普通近战伤害（灯油）
  const HP_UNIT = [
    { 1: 48, 2: 60, 3: 68, 4: 76 },
    { 1: 76, 2: 97, 3: 110, 4: 122 },
    { 1: 163, 2: 224, 3: 255, 4: 284 },
  ];
  const DMG_UNIT = [
    { 1: 7, 2: 10, 3: 11, 4: 12 },
    { 1: 9, 2: 12, 3: 14, 4: 15 },
    { 1: 11, 2: 15, 3: 16, 4: 18 },
  ];
  // Boss 血量 = 旧 boss 血量 × v3 boss 系数；2026-12 按 tools/boss-bag-sim.mjs（会用泄压阀、吊灯、剪线的机器人）
  // 调过：炉心 +12%（原来双人 100% 胜、15 秒打完），空灯之王 −10%（吸油线改成真掉油以后单双人都只剩四成多）
  // 2026-12-08 炉心再 +10%，同时加了火星齐射、熔岩弹加重、泄压阀晕 2.5→2 秒、冷却 12→14：
  // 原来单人 92% 胜只掉 13 油，比第 1 章 Boss 还轻松；改完单人 87% / 掉 25 油，和铁骸（90% / 23 油）接上
  const BOSS_HP = [
    { 1: 364, 2: 572, 3: 780, 4: 1040 },
    { 1: 800, 2: 1270, 3: 1730, 4: 2305 },
    { 1: 1050, 2: 1655, 3: 2257, 4: 3010 },
  ];
  const ELITE = { hp: 1.65, dmg: 1.4, r: 1.3, cost: 2.2 };
  const HIT_CAP = 25;                // 任何单次伤害最多扣 25 灯油
  const SPEED_UNIT = 0.78;           // 像素/帧（游戏里再乘 STAGES.speed 和人数预设 monsterSpeedScale）
  const TELEGRAPH = 1.5;             // 出怪口预警秒数
  const STAGGER = 0.35;              // 同一小队逐只出场间隔
  const WAVE_TIMEOUT = 18;           // 一波最多等这么久就来下一波
  const NEXT_WAVE_AT = 0.3;          // 场上威胁降到本波的 30% 就来下一波
  const MIN_WAVE_GAP = 4;            // 两波之间至少隔 4 秒（含预警）
  const PLUG = { sec: 8, cooldown: 10, minSize: 'large' };

  // 房间缩放：沿用旧代码里清剿/采集/精英/Boss 的血量和伤害折算
  const ROOM_SCALE = {
    hunt: { hp: n => (n <= 2 ? 0.72 : 0.8), dmg: () => 0.44 },
    mine: { hp: () => 0.75, dmg: () => 0.25 },
    timed: { hp: () => 0.75, dmg: () => 0.25 },
    escort: { hp: () => 0.75, dmg: () => 0.3 },
    // 精英房伤害：第 3 章 0.8→0.7（章末精英房原来要掉 60 多灯油，比 Boss 前一间房还狠）
    elite: { hp: () => 1, dmg: ch => [0.74, 0.8, 0.7][ch] ?? 0.8 },
    boss: { hp: () => 1, dmg: ch => (ch === 0 ? 0.82 : 0.9) },
  };

  // 章初渐强：第 2、3 章开头几层的怪先弱一点，到第 RAMP.rooms 层恢复满强度（Boss 不算）。
  // 原来一进第 2 章，清剿房掉的灯油是上一章末尾的 2.5 倍（tools/world-v4-sim.mjs：账房 14→37、守灯人 15→42），
  // 因为怪物血量一下涨了 58%（第 3 章涨 114%），牌组还没跟上
  const RAMP = { hp: [1, 0.72, 0.68], dmg: [1, 0.85, 0.82], rooms: 3 };
  function rampFor(chapter, depth) {
    const ch = clampCh(chapter);
    if (!ch || depth == null || !(depth < RAMP.rooms)) return { hp: 1, dmg: 1 };
    const t = Math.max(0, depth) / RAMP.rooms;
    return { hp: RAMP.hp[ch] + (1 - RAMP.hp[ch]) * t, dmg: RAMP.dmg[ch] + (1 - RAMP.dmg[ch]) * t };
  }

  // ================================================================ 攻击类型
  // interrupt：蓄力时被钩/被矿砸能不能打断；block：能挡的方式（ore=手里拿着矿挡弹，shield=灯罩）
  const ATTACKS = {
    bite: { name: '扑咬', interrupt: true, block: ['shield'], tell: '身体后仰、头顶红色感叹号' },
    bolt: { name: '弩箭', interrupt: true, block: ['ore', 'shield'], tell: '拉弦 + 一条细瞄准线' },
    glob: { name: '丝团', interrupt: true, block: ['ore', 'shield'], tell: '鼓腹，绿色抛物线落点' },
    dash: { name: '冲撞', interrupt: true, block: ['shield'], tell: '刨地 + 红色冲锋直线；路线上的岩石/弹簧桩/关着的门能挡住' },
    slam: { name: '震地', interrupt: 'heavy', block: ['shield'], tell: '举双臂，脚下红圈逐渐填满' },
    swoop: { name: '俯冲', interrupt: true, block: ['shield'], tell: '在空中停顿、翅膀收紧' },
    explode: { name: '自爆', interrupt: false, block: ['shield'], tell: '引信火花越来越快；把它钩走就不炸你' },
    zap: { name: '雷链', interrupt: true, block: ['ore', 'shield'], tell: '身上电弧闪烁 + 白色连线' },
    drain: { name: '吸灯', interrupt: false, block: [], tell: '贴在矿灯上；出一次钩就能把它抖下来' },
    fireline: { name: '喷火', interrupt: true, block: ['ore', 'shield'], tell: '喉咙发红 + 地上一条橙色虚线' },
    none: { name: '不攻击', interrupt: false, block: [] },
  };

  // ================================================================ 怪物
  // hp/dmg 是 HP_UNIT/DMG_UNIT 的倍数；speed 是 SPEED_UNIT 的倍数；windup/recover/cooldown 单位秒；range/keep/r 像素
  // target：nearest 最近 / lane 小队分配的矿工 / farthest 最远 / lowest 灯油最低 / highest 灯油最高
  // art.base 是现有怪物图（melee/ranged/elite/boss），没出新图前先用 tint + scale + glyph 区分
  const MONSTERS = {
    // ---------- 通用
    rat: {
      name: '矿鼠', role: 'swarm', chapters: [0, 1, 2], move: 'walk', hp: 0.35, speed: 1.5, r: 10, cost: 1,
      attack: { type: 'bite', dmg: 0.45, windup: 0.6, recover: 1.0, range: 40 }, target: 'lane',
      art: { base: 'melee', tint: '#8f7d68', scale: 0.62, glyph: '鼠' },
      hint: '一窝小东西——用会分裂、穿透或爆炸的矿一次砸一片。',
    },
    digger: {
      name: '掘工', role: 'melee', chapters: [0, 1, 2], move: 'walk', hp: 1.0, speed: 1.0, r: 16, cost: 3,
      attack: { type: 'bite', dmg: 1.0, windup: 1.6, recover: 1.2, range: 78 }, target: 'lane',
      art: { base: 'melee', tint: null, scale: 1, glyph: '' },
      hint: '举镐蓄力时钩它一下就能打断。',
    },
    crossbow: {
      name: '弩骨', role: 'ranged', chapters: [0, 1, 2], move: 'walk', hp: 0.7, speed: 0.9, r: 15, cost: 3,
      attack: { type: 'bolt', dmg: 0.8, windup: 1.6, cooldown: 3.2, keep: 215, speed: 4.8 }, target: 'lowest',
      art: { base: 'ranged', tint: null, scale: 1, glyph: '' },
      hint: '手里攥着矿就能挡箭；它专挑灯油最少的人。',
    },
    spitter: {
      name: '缠丝蛛', role: 'debuff', chapters: [0, 1, 2], move: 'walk', hp: 0.7, speed: 0.9, r: 14, cost: 3,
      attack: { type: 'glob', dmg: 0.3, windup: 1.4, cooldown: 4.5, keep: 240, speed: 3.6, web: { sec: 3, cast: -0.4, reel: -0.25 } },
      target: 'nearest',
      art: { base: 'ranged', tint: '#9fc46a', scale: 0.9, glyph: '丝' },
      hint: '被丝团粘上，3 秒内出钩和收钩都变慢；拿矿挡掉它。',
    },
    charger: {
      name: '撞角', role: 'charger', chapters: [0, 1, 2], move: 'walk', hp: 1.1, speed: 0.9, r: 17, cost: 4,
      attack: { type: 'dash', dmg: 1.6, windup: 2.2, recover: 1.6, range: 260, dashSpeed: 4, bounce: 30, stunOnWall: 2, stunnedTaken: 1.5 },
      target: 'farthest',
      art: { base: 'melee', tint: '#c46a4a', scale: 1.05, glyph: '角' },
      hint: '红线亮起就会冲过来。空钩打断它；它撞上岩石或弹簧桩会晕 2 秒，晕着时多吃 50% 伤害。',
    },
    armored: {
      name: '铁甲', role: 'tank', chapters: [0, 1, 2], move: 'walk', hp: 1.6, speed: 0.7, r: 18, cost: 5,
      attack: { type: 'bite', dmg: 1.2, windup: 1.8, recover: 1.4, range: 80 }, target: 'highest',
      armor: { vsSmall: 0.5, breakBy: ['large', 'blast'] },
      art: { base: 'elite', tint: '#8c99a6', scale: 0.85, glyph: '甲' },
      hint: '小矿和碎块只打一半；大矿或爆炸能把甲砸碎，碎了以后正常吃伤害。',
    },
    bomber: {
      name: '火药鼠', role: 'bomb', chapters: [0, 1, 2], move: 'walk', hp: 0.5, speed: 1.2, r: 12, cost: 3,
      attack: { type: 'explode', dmg: 1.8, fuse: 1.0, radius: 70, range: 46 }, target: 'nearest',
      grabbable: { reel: 0.9, as: 'bomb', blastRadius: 95, blastUnits: 1.3 },
      deathBlast: { radius: 70, units: 0.8 },
      art: { base: 'melee', tint: '#d9583f', scale: 0.72, glyph: '药' },
      hint: '它能被钩回来！钩住就拿在手里，甩出去是一颗大炸弹。被打死也会原地爆炸、炸到旁边的怪。',
    },
    thief: {
      name: '扒手', role: 'thief', chapters: [0, 1, 2], move: 'walk', hp: 0.6, speed: 1.3, r: 12, cost: 2,
      attack: { type: 'none' }, target: 'ore',
      thief: { carrySpeed: 0.85, prefer: ['abyss', 'crystal', 'diamond', 'tnt', 'common'], giveUp: 12, bonusGold: 10 },
      art: { base: 'melee', tint: '#6f8f4f', scale: 0.75, glyph: '扒' },
      hint: '不打人，专偷地上的矿往出怪口跑。追上打死它，矿会掉回来，还多给金币。',
    },
    moth: {
      name: '灯蛾', role: 'drain', chapters: [0, 1, 2], move: 'fly', hp: 0.25, speed: 1.4, r: 9, cost: 1,
      attack: { type: 'drain', dmg: 0.1, latch: 0.6, shake: { push: 140, stun: 1.5 } }, target: 'highest',
      art: { base: 'ranged', tint: '#e8d58a', scale: 0.5, glyph: '蛾' },
      hint: '会飞、不走路，贴在最亮的灯上慢慢吸油。出一次钩就把它抖下来，抖下来的蛾会晕一会儿。',
    },
    shaman: {
      name: '灯笼巫', role: 'support', chapters: [0, 1, 2], move: 'walk', hp: 0.9, speed: 0.8, r: 15, cost: 5,
      attack: { type: 'bolt', dmg: 0.4, windup: 1.4, cooldown: 5, keep: 330, speed: 4 }, target: 'nearest',
      support: { every: 6, ward: 0.3, wardSec: 8, haste: { ch: 2, speed: 0.3, sec: 5 } },
      art: { base: 'ranged', tint: '#7a5fd0', scale: 1, glyph: '巫' },
      hint: '躲在后面给别的怪套灯罩。先砸它——追踪、穿透、远甩都好用。',
    },
    nest: {
      name: '卵囊', role: 'spawner', chapters: [0, 1, 2], move: 'stationary', hp: 1.4, speed: 0, r: 20, cost: 6,
      attack: { type: 'none' }, target: 'none',
      spawner: { kind: 'rat', every: 5, maxAlive: 3, maxTotal: 6, offset: 44 },
      art: { base: 'elite', tint: '#a8735a', scale: 0.8, glyph: '卵' },
      hint: '贴在出怪口边上一直孵矿鼠，打掉它就停了。',
    },
    brute: {
      name: '岩傀', role: 'heavy', chapters: [1, 2], move: 'walk', hp: 2.8, speed: 0.55, r: 24, cost: 8,
      attack: { type: 'slam', dmg: 1.5, windup: 2.4, recover: 2.0, range: 90, radius: 90 }, target: 'nearest',
      poise: { heavyHitPct: 0.15 }, knockbackResist: 0.5,
      art: { base: 'elite', tint: '#7c6a58', scale: 1.15, glyph: '岩' },
      hint: '空钩打不断它。蓄力时一下砸掉它 15% 血才能打断，重锤的空钩例外。',
    },
    // ---------- 第 1 章 · 浅层矿洞
    bat: {
      name: '回声蝠', role: 'flyer', chapters: [0], move: 'fly', hp: 0.45, speed: 1.6, r: 11, cost: 2,
      attack: { type: 'swoop', dmg: 0.7, windup: 1.1, recover: 1.4, range: 170, hover: 160 }, target: 'lowest',
      art: { base: 'ranged', tint: '#6b5a7a', scale: 0.65, glyph: '蝠' },
      hint: '飞过岩石直接扑人。它在空中停顿、收翅膀的时候就是打断它的时机。',
    },
    mole: {
      name: '偷挖鼹', role: 'burrower', chapters: [0], move: 'burrow', hp: 0.8, speed: 1.1, r: 14, cost: 3,
      attack: { type: 'bite', dmg: 0.9, windup: 1.3, recover: 1.0, range: 60 }, target: 'lane',
      burrow: { surfaceAt: 60, kickSlag: true, tossOre: 120, reburrow: 5 },
      art: { base: 'melee', tint: '#9c7c5c', scale: 0.85, glyph: '鼹' },
      hint: '在地下钻的时候打不到，只能看见一道土痕。冒头时会拱出一块矿渣，正好拿来砸它；它冒头的地方要是有矿，会被拱飞。',
    },
    // ---------- 第 2 章 · 熔岩矿脊
    slime: {
      name: '熔渣怪', role: 'splitter', chapters: [1], move: 'walk', hp: 1.2, speed: 0.75, r: 18, cost: 4,
      attack: { type: 'bite', dmg: 0.9, windup: 1.6, recover: 1.2, range: 74 }, target: 'nearest',
      onDeath: { split: { kind: 'slime_small', n: 2 }, puddle: { r: 40, sec: 4, burn: 2, igniteOre: 2 } },
      art: { base: 'melee', tint: '#e0763a', scale: 1.05, glyph: '渣' },
      hint: '打死会裂成两只小的，还留下一滩灼渣：怪踩上去会烧，甩出的矿穿过去会带上灼痕。',
    },
    salamander: {
      name: '喷火蜥', role: 'ranged', chapters: [1], move: 'walk', hp: 0.9, speed: 0.85, r: 15, cost: 4,
      attack: { type: 'fireline', dmg: 0.9, windup: 1.8, cooldown: 4.2, keep: 230, speed: 5, strip: { sec: 3, width: 26, burn: 2, igniteOre: 2 } },
      target: 'farthest',
      art: { base: 'ranged', tint: '#f0a03c', scale: 1, glyph: '蜥' },
      hint: '喷出的火在地上烧 3 秒，会烧到别的怪；躺在火里的矿会被烤成烙火矿，甩出去带灼痕。',
    },
    // ---------- 第 3 章 · 雷光深渊
    eel: {
      name: '雷鳗', role: 'chain', chapters: [2], move: 'walk', hp: 1.0, speed: 0.95, r: 15, cost: 4,
      attack: { type: 'zap', dmg: 0.7, windup: 1.2, cooldown: 3.8, keep: 200, chain: { range: 260, pct: 0.6 } }, target: 'nearest',
      tether: { range: 220, cutUnits: 0.3 },
      art: { base: 'ranged', tint: '#5fd0e8', scale: 1, glyph: '鳗' },
      hint: '会和身边的怪连上电线。把矿甩过那根线，两头的怪一起挨电。',
    },
    wraith: {
      name: '空灯魂', role: 'phase', chapters: [2], move: 'walk', hp: 1.0, speed: 1.0, r: 16, cost: 4,
      attack: { type: 'bite', dmg: 1.2, windup: 1.5, recover: 1.2, range: 78 }, target: 'lowest',
      phase: { revealR: 140, blink: 120, blinkCd: 4 },
      art: { base: 'melee', tint: '#b9a8ff', scale: 1, glyph: '魂', alpha: 0.55 },
      hint: '离灯光远的时候钩子和矿都会穿过它。等它靠近灯光、或者走进水洼现出影子再打；被打断会瞬移一小段。',
    },
    // ---------- 只由机制生成（不进小队池）
    slime_small: {
      name: '小熔渣', role: 'swarm', chapters: [], move: 'walk', hp: 0.35, speed: 1.1, r: 11, cost: 1,
      attack: { type: 'bite', dmg: 0.45, windup: 1.0, recover: 1.0, range: 50 }, target: 'nearest',
      art: { base: 'melee', tint: '#e0763a', scale: 0.62, glyph: '渣' }, hidden: true,
    },
    mimic: {
      name: '宝箱怪', role: 'melee', chapters: [], move: 'walk', hp: 1.2, speed: 0.8, r: 17, cost: 4,
      attack: { type: 'bite', dmg: 0.6, windup: 1.4, recover: 1.2, range: 70 }, target: 'nearest',
      drops: { ores: ['crystal_medium', 'crystal_medium'], gold: 20 },
      art: { base: 'elite', tint: '#b8863b', scale: 0.85, glyph: '箱' }, hidden: true,
      hint: '宝箱咬住了钩子！打死它会吐出两块雷晶和金币。',
    },
  };
  const SQUAD_KINDS = Object.keys(MONSTERS).filter(k => !MONSTERS[k].hidden);
  const SWARM = new Set(['rat', 'moth', 'slime_small']);

  // ================================================================ 冠军词缀（以撒式）
  const CHAMPIONS = {
    swift: { name: '疾', color: '#ffe066', chapters: [0, 1, 2], weight: 3, speed: 1.5, windup: 0.8, desc: '移动 ×1.5，蓄力更快' },
    thick: { name: '厚', color: '#a0743c', chapters: [0, 1, 2], weight: 3, hp: 1.6, r: 1.15, desc: '血量 ×1.6，体型更大' },
    splitting: { name: '裂', color: '#7cd06a', chapters: [0, 1, 2], weight: 2, onDeathSpawn: { kind: 'rat', n: 2 }, desc: '死后钻出 2 只矿鼠' },
    volatile: { name: '爆', color: '#ff6a4a', chapters: [0, 1, 2], weight: 2, deathBlast: { radius: 70, pctOwnHp: 0.25 }, desc: '死后爆炸，炸伤身边的怪（不伤矿工）' },
    warded: { name: '盾', color: '#6ab8ff', chapters: [0, 1, 2], weight: 2, blockFirst: 1, desc: '第一下伤害完全挡掉' },
    golden: { name: '金', color: '#ffd23f', chapters: [0, 1, 2], weight: 1.5, goldMult: 3, fleeBelow: 0.5, desc: '金币 ×3；残血会往出怪口逃' },
    shadow: { name: '影', color: '#9d7bff', chapters: [2], weight: 2, alpha: 0.5, noHoming: true, desc: '半透明，追踪矿不会去找它' },
  };
  // ================================================================ 精英变体：每章两种，精英房的头领带一种（代替冠军词缀）
  // noMove：这些走法的怪不带（偷挖鼹本来就在地下，飞的、不动的钻不了地）
  const ELITE_VARIANTS = {
    burrow: { name: '打洞', color: '#d5a466', chapter: 0, every: 8, dur: 1.4, advance: 70, minDist: 150, keepOff: 90, noMove: ['burrow', 'fly', 'stationary'],
      desc: '每 8 秒钻进土里 1.4 秒，打不着，再往前冒出来；被定住就钻不了' },
    ratcall: { name: '鼠王', color: '#e3c18f', chapter: 0, every: 7, n: 2, maxAlive: 4, maxTotal: 10, interruptReset: true,
      desc: '每 7 秒叫出 2 只矿鼠（最多 4 只）；打断它重新计时' },
    magma: { name: '熔壳', color: '#ff7a3c', chapter: 1, taken: 0.6,
      desc: '没着火时受到的伤害 -40%；挂上燃烧就烧化熔壳' },
    mender: { name: '回炉', color: '#9be37a', chapter: 1, every: 5, r: 140, pct: 0.06, interruptReset: true,
      desc: '每 5 秒给身边的怪（连它自己）回 6% 血；打断或定住它重新计时' },
    blink: { name: '闪身', color: '#9fd8ff', chapter: 2, every: 6, warn: 0.6, dist: 110, noMove: ['stationary'],
      desc: '每 6 秒闪到旁边 110 远，闪前脚下亮圈；被定住就闪不了' },
    plates: { name: '雷甲', color: '#7fb6ff', chapter: 2, max: 3, block: 0.7, regen: 6,
      desc: '带 3 层雷甲，每层挡掉一下伤害的 70%；电一下打掉 1 层，6 秒长回 1 层' },
  };
  function variantsOf(chapter, kind) {
    const move = MONSTERS[kind]?.move;
    return Object.keys(ELITE_VARIANTS).filter(id => ELITE_VARIANTS[id].chapter === clampCh(chapter) && !(ELITE_VARIANTS[id].noMove ?? []).includes(move));
  }
  function rollVariant(rng, chapter, kind) {
    const pool = variantsOf(chapter, kind);
    return pool.length ? rng.weighted(pool.map(id => [id, 1])) : null;
  }
  const CHAMPION_CHANCE = [0.06, 0.10, 0.14];
  const CHAMPION_GOLD = 1.5;

  // ================================================================ 小队
  // tags：basic 可以出现在第一波；special 每波最多一个；light 采集房间的零星骚扰可用
  const SQUADS = {
    rat_pack: { name: '鼠群', chapters: [0, 1, 2], tags: ['basic', 'light'], members: [['rat', 3, 5]], weight: 3 },
    diggers: { name: '掘工队', chapters: [0, 1, 2], tags: ['basic', 'light'], members: [['digger', 2, 2]], weight: 3 },
    crossfire: { name: '交叉火力', chapters: [0, 1, 2], tags: ['basic'], members: [['crossbow', 2, 2]], weight: 2 },
    ram: { name: '撞角队', chapters: [0, 1, 2], tags: ['basic'], members: [['charger', 1, 1], ['rat', 2, 2]], weight: 2 },
    web_trap: { name: '蛛网', chapters: [0, 1, 2], tags: [], members: [['spitter', 1, 1], ['digger', 1, 1]], weight: 2 },
    shield_line: { name: '铁甲推进', chapters: [0, 1, 2], tags: [], members: [['armored', 1, 1], ['crossbow', 1, 1]], weight: 2 },
    powder: { name: '火药队', chapters: [0, 1, 2], tags: ['special'], members: [['bomber', 2, 2], ['rat', 1, 2]], weight: 2 },
    heist: { name: '偷矿团', chapters: [0, 1, 2], tags: ['special', 'light'], members: [['thief', 2, 2]], weight: 1.5 },
    moth_swarm: { name: '灯蛾群', chapters: [0, 1, 2], tags: ['light'], members: [['moth', 3, 4]], weight: 1.5 },
    coven: { name: '灯笼巫护卫', chapters: [0, 1, 2], tags: ['special'], members: [['shaman', 1, 1], ['digger', 2, 2]], weight: 1.5 },
    brood: { name: '卵囊', chapters: [0, 1, 2], tags: ['special'], members: [['nest', 1, 1], ['rat', 2, 2]], weight: 1.2 },
    quarry: { name: '岩傀', chapters: [1, 2], tags: ['special'], members: [['brute', 1, 1], ['digger', 1, 1]], weight: 1.5 },
    bats: { name: '蝠群', chapters: [0], tags: ['basic', 'light'], members: [['bat', 2, 3]], weight: 2.5 },
    moles: { name: '偷挖鼹', chapters: [0], tags: ['basic'], members: [['mole', 2, 2]], weight: 2.5 },
    slag_flow: { name: '熔渣潮', chapters: [1], tags: ['basic'], members: [['slime', 2, 2]], weight: 3 },
    fire_line: { name: '喷火线', chapters: [1], tags: ['basic', 'light'], members: [['salamander', 1, 1], ['digger', 1, 1]], weight: 3 },
    storm: { name: '雷鳗群', chapters: [2], tags: ['basic'], members: [['eel', 2, 2]], weight: 3 },
    haunt: { name: '空灯魂', chapters: [2], tags: ['basic', 'light'], members: [['wraith', 2, 2], ['moth', 0, 2]], weight: 3 },
  };

  const ELITE_LEADERS = [
    ['digger', [0, 1, 2], 2], ['crossbow', [0, 1, 2], 2], ['charger', [0, 1, 2], 2], ['armored', [0, 1, 2], 2],
    ['shaman', [0, 1, 2], 1], ['brute', [1, 2], 2], ['bat', [0], 1.5], ['mole', [0], 1.5],
    ['slime', [1], 2], ['salamander', [1], 2], ['eel', [2], 2], ['wraith', [2], 2],
  ];

  // 每个房间的威胁点预算（掘工 = 3 点），PLAYER_BUDGET 按人数放大（对应旧版 3/5/7/9 只的比例）
  const PLAYER_BUDGET = { 1: 1, 2: 1.67, 3: 2.33, 4: 3.0 };
  const BUDGET = {
    hunt: { pts: [12, 13.5, 13.5], waves: [0.3, 0.35, 0.35] },
    gather: { pts: [4, 4, 4.5], first: 8, every: [16, 14, 12] },
    // 护送房：一小队一小队地来，一半去堵车偷金（ESCORT.raiderEvery），只从 basic/light 小队里挑
    escort: { pts: [9, 10, 10.5], first: 3, every: [8, 7.5, 7] },
    elite: { escort: [2, 3, 3] },
    vaultGuard: { pts: [4, 5, 6] },
  };

  // ================================================================ 房间词缀
  const MODIFIERS = {
    rich: { name: '富矿', icon: '💎', chapters: [0, 1, 2], rooms: ['mine', 'timed', 'hunt', 'escort'], weight: 3, extraLoot: 2, budgetMult: 1.15, desc: '多两块彩矿，怪也多一点' },
    ratplague: { name: '鼠灾', icon: '🐀', chapters: [0, 1, 2], rooms: ['hunt', 'mine', 'timed', 'escort'], weight: 2, squadBias: { rat_pack: 4, brood: 2 }, ratGold: 1, budgetMult: 1.1, desc: '矿鼠成群，每只掉 1 金' },
    dark: { name: '黑灯', icon: '🌑', chapters: [1, 2], rooms: ['hunt', 'mine', 'timed', 'elite', 'escort'], weight: 2, darkness: { radius: 230 }, clearGoldMult: 1.25, desc: '只看得清灯光附近，过关金币 ×1.25' },
    echo: { name: '回音', icon: '〰', chapters: [0, 1, 2], rooms: ['hunt', 'mine', 'timed', 'elite', 'escort'], weight: 2, wallBounce: { times: 1, dmg: 0.1 }, desc: '甩出的矿会被左右和底部的岩壁弹回来一次，伤害 +10%' },
    cavein: { name: '塌方', icon: '🪨', chapters: [0, 1, 2], rooms: ['hunt', 'elite', 'mine'], weight: 2, cavein: { every: 18, warn: 1.2, r: 30, units: 1.0 }, desc: '每 18 秒掉一块落石，砸扁底下的怪，变成一块矿渣' },
    goldfever: { name: '淘金热', icon: '💰', chapters: [0, 1, 2], rooms: ['hunt', 'mine', 'timed', 'escort'], weight: 1.5, squadBias: { heist: 4 }, thiefGold: 2, desc: '扒手很多，打死掉双倍' },
    champions: { name: '冠军之夜', icon: '👑', chapters: [0, 1, 2], rooms: ['hunt', 'elite'], weight: 1.5, championMult: 3, clearGoldMult: 1.3, desc: '冠军怪 ×3，过关金币 ×1.3' },
  };
  const MODIFIER_CHANCE = { normal: [0.25, 0.35, 0.45], elite: [1, 1, 1], boss: [0, 0, 0] };

  // ================================================================ 地形骨架
  const ARCHETYPES = {
    open: { name: '开阔矿坑', weight: [3, 2, 2], rooms: ['mine', 'timed', 'hunt', 'elite', 'escort'], extras: [2, 3], desc: '几乎没有遮挡，机关多' },
    pillars: { name: '石柱林', weight: [3, 2, 2], rooms: ['mine', 'timed', 'hunt', 'elite'], extras: [1, 2], desc: '矿道之间立着石柱' },
    ledges: { name: '断层', weight: [2, 3, 3], rooms: ['mine', 'timed', 'hunt', 'elite'], extras: [1, 2], desc: '一道横着的岩层，只留几个缺口；怪只能从缺口爬上来' },
    vault: { name: '金库', weight: [2, 2, 2], rooms: ['mine', 'timed', 'hunt'], extras: [1, 1], desc: '锁着彩矿的石室，钩一下拉杆开门——只能开一次，门后可能还封着一个出怪口' },
    pinball: { name: '弹球厅', weight: [2, 2, 2], rooms: ['mine', 'timed', 'hunt', 'elite', 'escort'], extras: [1, 1], desc: '一组弹簧桩和弹板，矿甩进去会乱弹' },
    rails: { name: '矿车道', weight: [2, 2, 1], rooms: ['mine', 'timed', 'hunt', 'elite'], extras: [1, 2], desc: '一条横穿矿坑的铁轨，矿车来回跑' },
    funnel: { name: '漏斗', weight: [1, 2, 2], rooms: ['hunt', 'elite'], extras: [1, 2], desc: '两道斜岩把底下的怪挤进中间一个口子' },
  };
  const BOSS_ARENAS = ['iron_wreck', 'furnace', 'empty_lamp'];
  // 每章两位 Boss：Boss 房的种子二选一（同一局所有人、存档读回来都一样），路线图上就写着是哪一位
  const BOSS_POOL = [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']];

  // ================================================================ 机关
  // hookable：钩子能钩/拉；oreHit：甩出的矿砸中有反应；solid：挡怪物走路；blocksHook：挡钩子直线
  const MECHANISMS = {
    bumper: { name: '弹簧桩', r: 16, solid: true, blocksHook: true, reflect: { hook: 1, ore: { dmgPerBounce: 0.15, maxBounces: 3 } }, monsterKnock: 60,
      skins: ['弹跳蘑菇', '铁砧弹簧', '雷晶球'], desc: '甩出的矿撞上会弹开，每弹一次伤害 +15%（最多 3 次）；钩子碰到会折一次；怪撞上被弹开，冲锋的撞角会晕' },
    kicker: { name: '弹板', len: 70, thick: 6, solid: true, blocksHook: true, reflect: { hook: 1, ore: { dmgPerBounce: 0.2, speed: 1.25, maxBounces: 3 } },
      desc: '弹球台下方那种斜板：矿撞上去加速弹走、伤害 +20%' },
    lever: { name: '拉杆', r: 12, hookable: true, oreHit: true, once: true, desc: '钩一下或砸一下，打开它连着的闸门。只能开一次，开了就再也关不上' },
    gate_once: { name: '单向闸门', door: true, startsClosed: true, desc: '拉杆打开后永远敞开' },
    chain: { name: '落闸铁链', r: 12, hookable: true, oreHit: true, once: true, slamDelay: 0.4, crushUnits: 2.0, crushCapPct: 0.6,
      desc: '钩断铁链，闸门 0.4 秒后砸下来，压在门下的怪受重伤；门落下后这条路永远封死，怪只能绕路' },
    gate_drop: { name: '落闸', door: true, startsClosed: false, desc: '开着的闸门，铁链断了就落下锁死' },
    barrel: { name: '火药桶', r: 15, hookable: true, oreHit: true, once: true, fuse: 0.6, blastR: 90, blastUnits: 1.2, heavyReel: 0.7,
      desc: '被矿砸、被怪打、被炸都会 0.6 秒后爆炸（炸怪不炸人）；也可以钩回来当巨型炸药甩出去' },
    boulder: { name: '落石', r: 20, hookable: true, oreHit: true, once: true, fall: 200, crushUnits: 1.6,
      desc: '吊在岩檐下的巨石。钩断吊绳，它沿虚线砸下去，压扁路上的怪，落地变成一块能钩的大矿' },
    cart: { name: '矿车', r: 18, hookable: true, oreHit: true, speed: 70, ramUnits: 0.45, boost: { mult: 3, sec: 2.5, ramMult: 2 },
      desc: '沿铁轨来回跑，撞到怪会伤害并撞开。矿砸中它会猛冲一段；钩住它会把车掀翻，倒出三块矿（只能一次）' },
    convoy: { name: '运金车', r: 26, hookable: true, oreHit: true, escort: true,
      desc: '护送房的车。自己沿铁轨慢慢往出口走；钩一下推一把，甩矿砸中也推一把，矿还会装进车里。劫车的怪贴上来车就停，还会一口口偷车上的金' },
    bell: { name: '警钟', r: 16, hookable: true, oreHit: true, cooldown: 20, stunR: 220, stun: 0.8,
      desc: '敲响后 220 像素内的怪全部打断并定住 0.8 秒，20 秒冷却。清剿房里会把下一波提前叫出来，但这波每只怪多掉 1 金' },
    chest: { name: '宝箱', r: 17, hookable: true, oreHit: true, once: true, heavyReel: 0.6,
      outcomes: [['gold', 35], ['ores', 30], ['consumable', 15], ['mimic', 20]], mimicHold: 1.2,
      desc: '钩回来开：金币、彩矿或补给。也可能是宝箱怪——咬住钩子 1.2 秒，然后跳出来打你' },
    geyser: { name: '间歇泉', r: 24, chapters: [1], cycle: { idle: 5, bubble: 1, erupt: 1.2 }, push: 120, igniteOre: 2, tossOre: [100, 160],
      desc: '冒泡 1 秒后喷发：把附近的怪冲开并打断；甩出的矿穿过喷泉带上灼痕；地上的矿会被喷到别处' },
    lava_pool: { name: '熔岩池', chapters: [1], burnPerSec: 2, desc: '怪走进去会烧；扒手扛着矿掉进去，矿就熔掉了' },
    puddle: { name: '导电水洼', chapters: [2], chargeTaken: 1.3, chainAll: true, revealWraith: true,
      desc: '站在水里的怪受雷/连锁伤害 ×1.3，雷链在同一滩水里的怪之间全部跳一遍；空灯魂走进水里会现出倒影' },
    portal: { name: '虫洞', r: 20, chapters: [2], desc: '甩出的矿从一头进去，另一头原方向飞出；钩子也能穿过去，钩到更深的矿' },
    valve: { name: '泄压阀', r: 16, hookable: true, oreHit: true, cooldown: 12, boss: 'furnace', desc: '钩一下：熔岩退一格，Boss 晕 2.5 秒，晕着时多吃 50% 伤害' },
    lamp: { name: '吊灯', r: 14, hookable: true, oreHit: true, boss: 'empty_lamp', lightR: 200, desc: '熄灯时钩亮它，照亮 200 像素，照到的空灯魂会被定住' },
    ratden: { name: '鼠窝', art: 'nest', r: 18, hookable: true, oreHit: true, boss: 'rat_queen', desc: '鼠后挖的窝，一直往外钻矿鼠。钩一下或砸一下就塌：掉一块金矿，鼠后晕 1.5 秒' },
  };
  const INTERACTABLE = new Set(['lever', 'chain', 'barrel', 'boulder', 'cart', 'convoy', 'bell', 'chest', 'valve', 'lamp', 'ratden']);

  // 护送房：运金车走完全程算过关，到站时车上剩多少金就分多少（替代过关金币）。
  // 全程按比例算：没人管 creepSec 秒走完；钩一下推 hookPush，矿砸中推 orePush（都是全程的几分之几），推的那段 surgeSpeed 像素/秒冲过去。
  // 装车：甩进车里的矿按售价的 loadPct 加到车上（钩回来时已经卖过一次），车上最多装到开局的 cargoCap 倍；矿渣只推不装。
  // 劫车：刷出来的怪每 raiderEvery 只有 1 只去堵车，贴在车边就把车卡住，每 bite.every 秒偷走开局金的 bite.normal（精英/冠军 bite.elite）。
  const ESCORT = {
    creepSec: 56, hookPush: 0.06, orePush: 0.04, surgeSpeed: 130,
    loadPct: 0.5, cargoCap: 2, raiderEvery: 2, blockGap: 10,
    bite: { every: 1.1, normal: 0.04, elite: 0.08 },
    railY: [300, 330], reach: 280, margin: 70,
    raiderRoles: ['swarm', 'melee', 'charger', 'tank', 'heavy', 'flyer', 'splitter', 'chain'],
  };
  const EXTRA_POOL = [ // [kind, weight, chapters]
    ['barrel', 3, [0, 1, 2]], ['bell', 2, [0, 1, 2]], ['boulder', 2, [0, 1, 2]], ['chest', 1.5, [0, 1, 2]], ['bumper', 2, [0, 1, 2]],
    ['geyser', 3, [1]], ['lava_pool', 2, [1]], ['puddle', 3, [2]], ['portal', 2, [2]],
  ];
  const CHAPTER_FLAVOR = { 1: ['geyser', 'lava_pool'], 2: ['puddle', 'portal'] };
  const FOOLS_GOLD_CHANCE = { normal: 0.18, gather: 0.3 };

  // 机关对怪物的伤害按 HP_UNIT 计（随章节、人数自动放大）
  function mechDamage(units, chapter, players, target) {
    const base = units * HP_UNIT[clampCh(chapter)][clampN(players)];
    if (target && target.rank && target.rank !== 'normal' && target.maxHp) return Math.round(Math.min(base, target.maxHp * 0.6));
    return Math.round(base);
  }

  // ================================================================ Boss
  const BOSSES = {
    iron_wreck: {
      name: '封井铁骸', chapter: 0, r: 42, pos: [0.5, 514], anchored: true,
      intro: '一台锈死的封井机，铁板一块块从地里竖起来。',
      hint: '它竖起的封井板会把矿弹回去。二阶段只有撞过封井板或弹簧桩再砸中它的矿才会打出双倍。',
      phases: [
        { from: 1,
          attacks: { fist: { every: 6.5, first: 3, type: 'column', windup: 1.8, dmg: 1.6, width: 70 }, rivets: { every: 5.5, first: 5, type: 'volley', windup: 1.0, dmg: 0.9, bolts: 3, spread: 0.2 } },
          signature: { id: 'seal_plates', every: 16, first: 8, duration: 7, plates: 3 },
          adds: { every: 25, first: 12, squads: ['diggers', 'rat_pack'] } },
        { from: 0.5, text: '铁骸的外壳裂开，露出发红的核心！',
          attacks: { fist: { every: 5.5, first: 2, type: 'column', windup: 1.6, dmg: 1.6, width: 70 }, rivets: { every: 4.8, first: 3, type: 'volley', windup: 0.9, dmg: 0.9, bolts: 3, spread: 0.2 } },
          signature: { id: 'seal_plates', every: 13, first: 2, duration: 7, plates: 3 },
          adds: { every: 21, first: 6, squads: ['diggers', 'rat_pack', 'ram'] },
          weak: { bouncedMult: 1.8 } },
      ],
    },
    furnace: {
      name: '倒灌炉心', chapter: 1, r: 44, pos: [0.5, 544], anchored: true,
      intro: '熔炉的心脏还在跳，熔岩从底下一格一格往上涌。',
      hint: '熔岩漫过的矿会熔掉，先抢。钩两边的泄压阀能把熔岩压回去，还能让它晕一下。它喷出的三道火星，手里拿着矿就能挡。',
      phases: [
        { from: 1,
          attacks: { lob: { every: 6, first: 3, type: 'lob', windup: 1.4, dmg: 1.4, radius: 40, all: true },
            embers: { every: 7, first: 5, type: 'volley', windup: 1.0, dmg: 0.8, bolts: 3, spread: 0.22, shot: 'fireline' } },
          signature: { id: 'backflow', every: 18, first: 10, band: 40, maxBands: 3 },
          adds: { every: 26, first: 14, squads: ['slag_flow'] } },
        { from: 0.5, text: '炉门开始一开一合——把矿甩进开着的炉门！',
          attacks: { lob: { every: 5, first: 2, type: 'lob', windup: 1.3, dmg: 1.4, radius: 40, all: true },
            embers: { every: 6, first: 3, type: 'volley', windup: 0.9, dmg: 0.8, bolts: 3, spread: 0.22, shot: 'fireline' } },
          signature: { id: 'backflow', every: 15, first: 4, band: 40, maxBands: 3 },
          doors: { every: 5, mult: 1.8 },
          adds: { every: 22, first: 8, squads: ['slag_flow', 'fire_line'] } },
      ],
      valves: { cooldown: 14, stun: 2, vulnerable: 1.5 },
    },
    empty_lamp: {
      name: '空灯之王', chapter: 2, r: 40, pos: [0.5, 404], anchored: false, drift: 150,
      intro: '所有灯同时暗了一下。黑暗里有个东西在数你们的灯。',
      hint: '熄灯时去钩吊灯。二阶段它会连一根线吸灯油最多的人，把矿甩过那根线就能剪断。',
      phases: [
        { from: 1,
          attacks: { chain: { every: 5, first: 3, type: 'zap', windup: 1.2, dmg: 0.8, chain: { range: 260, pct: 0.6 } } },
          signature: { id: 'lights_out', every: 20, first: 9, duration: 8, radius: 150 },
          adds: { every: 24, first: 12, squads: ['haunt'] } },
        { from: 0.5, text: '空灯之王伸出一根细线，开始偷灯油！',
          attacks: { chain: { every: 4.2, first: 2, type: 'zap', windup: 1.1, dmg: 0.8, chain: { range: 260, pct: 0.6 } },
            siphon: { every: 14, first: 3, type: 'tether', drain: 0.07, cutStun: 2 } },
          signature: { id: 'lights_out', every: 16, first: 6, duration: 8, radius: 150 },
          adds: { every: 20, first: 8, squads: ['haunt', 'storm'] } },
      ],
      // 单人时增援每种怪最多这么多只：空灯魂专挑一个人咬，两只一起来单人躲不开（tools/boss-bag-sim.mjs：
      // 单人胜率 13% → 见提交说明）。多人照旧，伤害本来就分给几个人
      soloAdds: { wraith: 1 },
    },
    // ---- 每章第二位 Boss（BOSS_POOL 里和第一位二选一）----
    rat_queen: {
      name: '掘洞鼠后', chapter: 0, r: 40, pos: [0.5, 514], anchored: true,
      intro: '金堆上坐着一只戴王冠的大老鼠，四周的土里全是她挖的洞。',
      hint: '她会在场上挖鼠窝，窝里不停钻出矿鼠。钩一下或砸一下就能捅塌鼠窝：掉一块金矿，鼠后还会晕一下。二阶段每个没塌的鼠窝都替她挡 15% 伤害。',
      phases: [
        { from: 1,
          attacks: { toss: { every: 6, first: 3, type: 'lob', windup: 1.4, dmg: 1.3, radius: 38 },
            teeth: { every: 5.5, first: 5, type: 'volley', windup: 1.0, dmg: 0.8, bolts: 3, spread: 0.22 } },
          signature: { id: 'rat_dens', every: 15, first: 5, dens: 2, spawnEvery: 6 },
          adds: { every: 28, first: 16, squads: ['diggers'] } },
        { from: 0.5, text: '鼠后缩回金堆——每个没塌的鼠窝都在替她挡伤害！',
          attacks: { toss: { every: 5, first: 2, type: 'lob', windup: 1.3, dmg: 1.3, radius: 38 },
            teeth: { every: 4.6, first: 3, type: 'volley', windup: 0.9, dmg: 0.8, bolts: 3, spread: 0.22 } },
          signature: { id: 'rat_dens', every: 12, first: 2, dens: 2, spawnEvery: 4.5 },
          adds: { every: 24, first: 8, squads: ['diggers', 'ram'] },
          denGuard: 0.15 },
      ],
      // spots：场上预留几个窝位；max：按人数最多同时几个窝；perDen：每个窝最多同时几只鼠在外面
      dens: { spots: 5, max: { 1: 3, 2: 4, 3: 4, 4: 4 }, perDen: 2, kind: 'rat', stun: 1.5, loot: 'medium_common', minMult: 0.4 },
    },
    slag_golem: {
      name: '渣甲巨像', chapter: 1, r: 46, pos: [0.5, 532], anchored: true,
      intro: '一堆冷掉的熔渣自己站了起来，身上的甲壳还在冒烟。',
      hint: '每块渣甲替它挡 15% 伤害。普通矿砸两下才敲掉一块甲，大矿、炸药一下就掉。敲下来的渣甲块钩回来甩回去，伤害 ×1.8、一下敲掉一块。每掉一块甲它都会踉跄一下。渣甲会慢慢长回来。',
      phases: [
        { from: 1,
          attacks: { slam: { every: 8, first: 3, type: 'column', windup: 1.8, dmg: 1.0, width: 76 },
            embers: { every: 9, first: 6, type: 'volley', windup: 1.0, dmg: 0.6, bolts: 3, spread: 0.22, shot: 'fireline' } },
          signature: { id: 'slag_armor', every: 16, first: 16, grow: 1, max: 2 },
          adds: { every: 26, first: 14, squads: ['slag_flow'] } },
        { from: 0.5, text: '巨像胸口的炉心烧红了——熔渣往下滴，渣甲也长得更快！',
          attacks: { slam: { every: 6.5, first: 2, type: 'column', windup: 1.6, dmg: 1.1, width: 76 },
            drip: { every: 7, first: 3, type: 'lob', windup: 1.3, dmg: 1.0, radius: 36, all: true } },
          signature: { id: 'slag_armor', every: 12, first: 5, grow: 1, max: 3 },
          adds: { every: 22, first: 8, squads: ['slag_flow', 'fire_line'] } },
      ],
      // start：开场几块甲；perSlab：每块挡多少伤害；chunkMult：渣甲块砸它的伤害倍率；breakStun：掉一块甲踉跄几秒；
      // soloLess：单人时开场和上限都少几块；slots：甲挂在身上的位置（画图用）
      armor: { start: 2, perSlab: 0.15, chunkMult: 1.8, breakStun: 1.6, soloLess: 1, heavy: ['large'], slots: [[-46, -30], [46, -30], [-52, 14], [52, 14]] },
    },
    storm_bell: {
      name: '鸣雷古钟', chapter: 2, r: 42, pos: [0.5, 410], anchored: true,
      intro: '深渊顶上吊着一口裂开的古钟。它每响一声，所有的钩子都在发抖。',
      hint: '钟舌一亮，大钟就要响：伸出去的钩子全被震回来，钩着的东西掉在原地，每人还挨一下电。钟响之前敲场边的警钟就能抵掉这一声，大钟还会晕 2 秒、多吃 50% 伤害。',
      phases: [
        { from: 1,
          attacks: { chain: { every: 5.5, first: 3, type: 'zap', windup: 1.2, dmg: 0.8, chain: { range: 240, pct: 0.6 } } },
          signature: { id: 'toll', every: 15, first: 8, windup: 2.4, dmg: 0.6 },
          adds: { every: 24, first: 12, squads: ['storm'] } },
        { from: 0.5, text: '吊链断了一根，古钟开始左右乱荡！',
          attacks: { chain: { every: 4.6, first: 2, type: 'zap', windup: 1.1, dmg: 0.8, chain: { range: 240, pct: 0.6 } },
            sparks: { every: 6, first: 4, type: 'volley', windup: 1.0, dmg: 0.7, bolts: 4, spread: 0.18 } },
          signature: { id: 'toll', every: 12, first: 4, windup: 2.0, dmg: 0.6 },
          swing: 120,
          adds: { every: 20, first: 8, squads: ['storm', 'haunt'] } },
      ],
      // 场边的警钟：Boss 房里冷却短一些；钟响前敲响就抵掉这一声
      chimes: { count: 3, cooldown: 8, stun: 2, vulnerable: 1.5 },
      soloAdds: { wraith: 1 },
    },
  };

  // ================================================================ 小工具
  const clampCh = ch => Math.max(0, Math.min(2, ch | 0));
  const clampN = n => Math.max(1, Math.min(4, n | 0));
  const r1 = v => Math.round(v * 10) / 10;
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const roomKind = room => (room === 'mine' || room === 'timed' || room === 'escort') ? 'gather' : room;

  function pointSegDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
    return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
  }

  function segSegDist(ax, ay, bx, by, cx, cy, dx, dy) {
    if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
    return Math.min(pointSegDist(ax, ay, cx, cy, dx, dy), pointSegDist(bx, by, cx, cy, dx, dy),
      pointSegDist(cx, cy, ax, ay, bx, by), pointSegDist(dx, dy, ax, ay, bx, by));
  }

  function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
    const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
    const o1 = o(ax, ay, bx, by, cx, cy), o2 = o(ax, ay, bx, by, dx, dy);
    const o3 = o(cx, cy, dx, dy, ax, ay), o4 = o(cx, cy, dx, dy, bx, by);
    return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
  }

  // 运动圆碰到圆：返回反弹后的速度和推出后的位置，没碰到返回 null
  function circleBounce(x, y, vx, vy, r, cx, cy, cr) {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy), min = r + cr;
    if (d >= min || d === 0) return null;
    const nx = dx / d, ny = dy / d, dot = vx * nx + vy * ny;
    if (dot >= 0) return null; // 已经在往外走
    return { x: cx + nx * (min + 0.5), y: cy + ny * (min + 0.5), vx: vx - 2 * dot * nx, vy: vy - 2 * dot * ny, nx, ny };
  }

  function segmentBounce(x, y, vx, vy, r, x1, y1, x2, y2, thick = 0) {
    const sx = x2 - x1, sy = y2 - y1, len2 = sx * sx + sy * sy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - x1) * sx + (y - y1) * sy) / len2)) : 0;
    const px = x1 + sx * t, py = y1 + sy * t;
    const dx = x - px, dy = y - py, d = Math.hypot(dx, dy), min = r + thick;
    if (d >= min || d === 0) return null;
    const nx = dx / d, ny = dy / d, dot = vx * nx + vy * ny;
    if (dot >= 0) return null;
    return { x: px + nx * (min + 0.5), y: py + ny * (min + 0.5), vx: vx - 2 * dot * nx, vy: vy - 2 * dot * ny, nx, ny };
  }

  function reflectVelocity(vx, vy, nx, ny) {
    const dot = vx * nx + vy * ny;
    return { vx: vx - 2 * dot * nx, vy: vy - 2 * dot * ny };
  }

  // 射线（钩子直线）第一次碰到圆的位置：返回 t∈[0,1] 或 null
  function segCircleT(x1, y1, x2, y2, cx, cy, r) {
    const dx = x2 - x1, dy = y2 - y1, fx = x1 - cx, fy = y1 - cy;
    const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
    if (c <= 0) return 0;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a === 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : null;
  }

  function kickerEnds(m) {
    const hx = Math.cos(m.angle) * m.len / 2, hy = Math.sin(m.angle) * m.len / 2;
    return [m.x - hx, m.y - hy, m.x + hx, m.y + hy];
  }

  // ================================================================ 怪物数值
  function monsterStats(kind, opts = {}) {
    const def = MONSTERS[kind];
    if (!def) throw new Error('unknown monster ' + kind);
    const ch = clampCh(opts.chapter), n = clampN(opts.players), room = opts.room ?? 'hunt';
    const scale = ROOM_SCALE[room] ?? ROOM_SCALE.hunt;
    const elite = Boolean(opts.elite);
    const champ = opts.champion ? CHAMPIONS[opts.champion] : null;
    const ramp = room === 'boss' ? { hp: 1, dmg: 1 } : rampFor(ch, opts.depth);
    let hp = def.hp * HP_UNIT[ch][n] * scale.hp(n) * ramp.hp;
    if (elite) hp *= ELITE.hp;
    if (champ?.hp) hp *= champ.hp;
    const a = def.attack;
    let dmg = (a.dmg ?? 0) * DMG_UNIT[ch][n] * scale.dmg(ch) * ramp.dmg * (elite ? ELITE.dmg : 1);
    const perSecond = a.type === 'drain';
    if (!perSecond) dmg = Math.min(HIT_CAP, Math.max(a.dmg ? 1 : 0, Math.round(dmg)));
    else dmg = Math.round(dmg * 100) / 100;
    let r = def.r * (elite ? ELITE.r : 1) * (champ?.r ?? 1);
    const speedMult = (champ?.speed ?? 1);
    const windupMult = champ?.windup ?? 1;
    return {
      kind, name: def.name, rank: elite ? 'elite' : 'normal', champion: opts.champion ?? null,
      hp: Math.max(1, Math.round(hp)), dmg, dmgPerSecond: perSecond,
      speed: r1(def.speed * SPEED_UNIT * speedMult * 100) / 100, r: Math.round(r),
      attack: a.type, windup: a.windup ? r1(a.windup * windupMult * 10) / 10 : 0,
      recover: a.recover ?? 0, range: a.range ?? 0, keep: a.keep ?? 0, cooldown: a.cooldown ?? 0,
      move: def.move, target: def.target, cost: def.cost * (elite ? ELITE.cost : 1),
    };
  }

  function threatOf(kind, elite = false) {
    return (MONSTERS[kind]?.cost ?? 1) * (elite ? ELITE.cost : 1);
  }

  function rollChampion(rng, chapter, kind, opts = {}) {
    if (SWARM.has(kind) || MONSTERS[kind]?.role === 'spawner') return null;
    const p = CHAMPION_CHANCE[clampCh(chapter)] * (opts.mult ?? 1);
    if (!opts.force && !rng.chance(p)) return null;
    const pool = Object.entries(CHAMPIONS).filter(([, c]) => c.chapters.includes(clampCh(chapter)))
      .filter(([id]) => !(id === 'golden' && kind === 'thief'))
      .map(([id, c]) => [id, c.weight]);
    return rng.weighted(pool);
  }

  function squadMembers(squadId, rng, opts = {}) {
    const sq = SQUADS[squadId];
    const out = [];
    for (const [kind, lo, hi] of sq.members) {
      const n = rng.int(lo, hi);
      for (let i = 0; i < n; i++) {
        out.push({ kind, elite: false, champion: rollChampion(rng, opts.chapter ?? 0, kind, { mult: opts.championMult }) });
      }
    }
    return out;
  }

  function squadMinThreat(id) {
    return SQUADS[id].members.reduce((t, [kind, lo]) => t + threatOf(kind) * lo, 0);
  }

  function membersThreat(members) {
    return members.reduce((s, m) => s + threatOf(m.kind, m.elite), 0);
  }

  // ================================================================ 波次规划
  function squadPool(chapter, roomType, modifier, tagFilter) {
    const bias = MODIFIERS[modifier]?.squadBias ?? {};
    return Object.entries(SQUADS)
      .filter(([, s]) => s.chapters.includes(chapter))
      .filter(([, s]) => !tagFilter || tagFilter.every(t => s.tags.includes(t)))
      .map(([id, s]) => [id, s.weight * (bias[id] ?? 1)]);
  }

  function planWaves(rng, opts) {
    const ch = clampCh(opts.chapter), n = clampN(opts.players);
    const room = opts.room;
    const mouths = (opts.mouths ?? []).filter(m => !m.sealedBy).map(m => m.id);
    const mod = MODIFIERS[opts.modifier] ?? {};
    const champMult = mod.championMult ?? 1;
    const plan = { mode: 'waves', waves: [], total: 0, budget: 0, firstAt: 1.5 };
    if (!mouths.length || room === 'boss') { plan.mode = room === 'boss' ? 'boss' : 'waves'; return plan; }
    let mouthCursor = rng.int(0, mouths.length - 1);
    let lane = rng.int(0, n - 1);
    const nextMouth = () => mouths[(mouthCursor++) % mouths.length];
    const makeSquad = (id, members) => ({ id, mouth: nextMouth(), lane: (lane++) % n, members });

    if (room === 'hunt') {
      const budget = BUDGET.hunt.pts[ch] * PLAYER_BUDGET[n] * (mod.budgetMult ?? 1);
      plan.budget = r1(budget);
      let planned = 0, spent = 0;
      BUDGET.hunt.waves.forEach((share, w) => {
        planned += budget * share;
        const target = Math.max(2, planned - spent); // 按累计预算算，前一波超了后一波自动少一点
        const wave = { squads: [], threat: 0 };
        let specials = 0, guard = 0;
        while (target - wave.threat >= 1.5 && guard++ < 20) {
          const room0 = target - wave.threat;
          const slack = wave.squads.length ? 1.5 : 3;
          let pool = squadPool(ch, room, opts.modifier, w === 0 ? ['basic'] : null)
            .filter(([id]) => !(specials >= 1 && SQUADS[id].tags.includes('special')))
            .filter(([id]) => !wave.squads.some(s => s.id === id))
            .filter(([id]) => squadMinThreat(id) <= room0 + slack);
          if (!pool.length) {
            if (room0 < 1.5) break;
            pool = [['rat_pack', 1]];
          }
          const id = rng.weighted(pool);
          let members = squadMembers(id, rng, { chapter: ch, championMult: champMult });
          while (members.length > 1 && membersThreat(members) > room0 + slack) members.pop();
          if (SQUADS[id].tags.includes('special')) specials++;
          wave.squads.push(makeSquad(id, members));
          wave.threat += membersThreat(members);
        }
        spent += wave.threat;
        plan.waves.push(wave);
      });
    } else if (room === 'mine' || room === 'timed') {
      plan.mode = 'trickle';
      const budget = BUDGET.gather.pts[ch] * PLAYER_BUDGET[n] * (mod.budgetMult ?? 1);
      plan.budget = r1(budget);
      let spent = 0, at = BUDGET.gather.first, guard = 0;
      while (spent < budget - 1 && guard++ < 12) {
        const id = rng.weighted(squadPool(ch, room, opts.modifier, ['light']));
        const members = squadMembers(id, rng, { chapter: ch, championMult: champMult });
        const threat = membersThreat(members);
        plan.waves.push({ at, squads: [makeSquad(id, members)], threat });
        spent += threat;
        at += BUDGET.gather.every[ch];
      }
    } else if (room === 'escort') {
      plan.mode = 'trickle';
      const budget = BUDGET.escort.pts[ch] * PLAYER_BUDGET[n] * (mod.budgetMult ?? 1);
      plan.budget = r1(budget);
      let spent = 0, at = BUDGET.escort.first, guard = 0;
      while (spent < budget - 1 && guard++ < 12) {
        const pool = squadPool(ch, room, opts.modifier, null)
          .filter(([id]) => SQUADS[id].tags.some(t => t === 'basic' || t === 'light') && (!SQUADS[id].tags.includes('special') || id === 'heist'));
        const id = rng.weighted(pool);
        const members = squadMembers(id, rng, { chapter: ch, championMult: champMult });
        const threat = membersThreat(members);
        plan.waves.push({ at, squads: [makeSquad(id, members)], threat });
        spent += threat;
        at += BUDGET.escort.every[ch];
      }
    } else if (room === 'elite') {
      const leaders = ELITE_LEADERS.filter(([, chs]) => chs.includes(ch)).map(([k, , w]) => [k, w]);
      const waveCount = n <= 2 ? 1 : 2;
      for (let w = 0; w < waveCount; w++) plan.waves.push({ squads: [], threat: 0 });
      for (let i = 0; i < n; i++) {
        const wave = plan.waves[i % waveCount];
        const kind = rng.weighted(leaders);
        // 头领带本章的精英变体；这一章没有它能带的就照旧给冠军词缀
        const variant = rollVariant(rng, ch, kind);
        const leader = variant ? { kind, elite: true, champion: null, variant } : { kind, elite: true, champion: rollChampion(rng, ch, kind, { force: true }) };
        const escortBudget = BUDGET.elite.escort[ch];
        const escortPool = squadPool(ch, room, opts.modifier, ['basic']);
        let escort = squadMembers(rng.weighted(escortPool), rng, { chapter: ch, championMult: champMult });
        while (membersThreat(escort) > escortBudget + 1 && escort.length > 1) escort.pop();
        const members = [leader, ...escort];
        wave.squads.push(makeSquad('elite_' + kind, members));
        wave.threat += membersThreat(members);
      }
    }
    plan.total = plan.waves.reduce((s, w) => s + w.squads.reduce((t, q) => t + q.members.length, 0), 0);
    return plan;
  }

  // ================================================================ 出怪导演（纯数据状态，可直接放进联机共享状态）
  function newDirector(plan) {
    return {
      mode: plan.mode, waves: JSON.parse(JSON.stringify(plan.waves)), firstAt: plan.firstAt ?? 1.5,
      t: 0, wave: -1, waveStartT: 0, queue: [], pending: [], spawned: 0, total: plan.total, done: plan.waves.length === 0,
      bonusGoldWave: -1,
    };
  }

  const Director = {
    threatOf,
    tick(d, dt, info = {}) {
      const events = d.pending.splice(0);
      d.t += dt;
      const aliveThreat = info.aliveThreat ?? 0;
      const aliveCount = info.aliveCount ?? 0;
      const cap = info.maxConcurrent ?? Infinity;
      const plugged = new Set(info.plugged ?? []);
      const activeMouths = info.mouths ?? null;
      const startWave = () => {
        d.wave++;
        d.waveStartT = d.t;
        const wave = d.waves[d.wave];
        events.push({ type: 'waveStart', wave: d.wave, of: d.waves.length });
        for (const squad of wave.squads) {
          events.push({ type: 'telegraph', wave: d.wave, mouth: squad.mouth, squad: squad.id, kinds: squad.members.map(m => m.kind), count: squad.members.length, sec: TELEGRAPH });
          squad.members.forEach((m, i) => d.queue.push({ ...m, mouth: squad.mouth, squad: squad.id, lane: squad.lane, wave: d.wave, readyAt: d.t + TELEGRAPH + i * STAGGER }));
        }
      };
      if (d.mode === 'trickle') {
        while (d.wave < d.waves.length - 1 && d.t >= d.waves[d.wave + 1].at) startWave();
      } else if (d.mode === 'waves' && d.wave < d.waves.length - 1) {
        if (d.wave < 0) { if (d.t >= d.firstAt) startWave(); }
        else {
          const cur = d.waves[d.wave];
          const since = d.t - d.waveStartT;
          const queued = d.queue.some(q => q.wave === d.wave);
          if (!queued && since >= MIN_WAVE_GAP && (since >= WAVE_TIMEOUT || aliveThreat <= cur.threat * NEXT_WAVE_AT)) startWave();
        }
      }
      let spawnedNow = 0;
      const redirected = new Set();
      for (let i = 0; i < d.queue.length; i++) {
        const q = d.queue[i];
        if (q.readyAt > d.t) continue;
        if (aliveCount + spawnedNow >= cap) break;
        if (plugged.has(q.mouth)) {
          const alt = (activeMouths ?? []).find(id => !plugged.has(id));
          if (alt == null) continue;
          const key = q.squad + '@' + q.wave + '>' + alt;
          q.mouth = alt;
          q.readyAt = d.t + 0.8;
          if (!redirected.has(key)) { redirected.add(key); events.push({ type: 'telegraph', wave: q.wave, mouth: alt, squad: q.squad, kinds: [q.kind], count: 1, sec: 0.8, redirected: true }); }
          continue;
        }
        events.push({ type: 'spawn', kind: q.kind, elite: q.elite, champion: q.champion, variant: q.variant ?? null, mouth: q.mouth, squad: q.squad, lane: q.lane, wave: q.wave,
          bonusGold: q.wave === d.bonusGoldWave ? 1 : 0 });
        d.queue.splice(i, 1); i--;
        spawnedNow++;
        d.spawned++;
      }
      if (!d.done && d.wave >= d.waves.length - 1 && d.queue.length === 0 && d.mode !== 'boss') {
        d.done = true;
        events.push({ type: 'allSpawned', total: d.spawned });
      }
      return events;
    },
    // 敲警钟：立刻叫出下一波（清剿房才有），这波每只怪 +1 金
    callNextWave(d) {
      if (d.mode !== 'waves' || d.wave >= d.waves.length - 1 || d.wave < 0) return false;
      if (d.queue.some(q => q.wave === d.wave)) return false;
      d.waveStartT = d.t - WAVE_TIMEOUT;
      d.bonusGoldWave = d.wave + 1;
      return true;
    },
    // 插入一支额外小队（金库开门放出的守卫、Boss 召唤的小怪）
    inject(d, squad) {
      const members = squad.members.map(m => ({ ...m }));
      d.pending.push({ type: 'telegraph', wave: 'extra', mouth: squad.mouth, squad: squad.id, kinds: members.map(m => m.kind), count: members.length, sec: TELEGRAPH });
      members.forEach((m, i) => d.queue.push({ ...m, mouth: squad.mouth, squad: squad.id, lane: squad.lane ?? 0, wave: 'extra', readyAt: d.t + TELEGRAPH + i * STAGGER }));
      d.total += members.length;
      if (d.mode !== 'boss') d.done = false;
    },
    isClear(d, aliveHostile) { return d.done && d.queue.length === 0 && aliveHostile === 0; },
  };

  // ================================================================ 地图：预览（不依赖人数，路线图上就能显示）
  function roomPreview(seed, chapter, room) {
    const ch = clampCh(chapter);
    const rng = makeRng(hashSeed(seed, 'kind', ch, room));
    if (room === 'boss') {
      const id = rng.pick(BOSS_POOL[ch]);
      return { seed, label: seedLabel(seed), archetype: id, archetypeName: BOSSES[id].name, modifier: null, modifierName: null };
    }
    const archetype = rng.weighted(Object.entries(ARCHETYPES).filter(([, a]) => a.rooms.includes(room)).map(([id, a]) => [id, a.weight[ch]]));
    const chance = (room === 'elite' ? MODIFIER_CHANCE.elite : MODIFIER_CHANCE.normal)[ch];
    let modifier = null;
    if (rng.chance(chance)) {
      const pool = Object.entries(MODIFIERS).filter(([, m]) => m.chapters.includes(ch) && m.rooms.includes(room)).map(([id, m]) => [id, m.weight]);
      modifier = pool.length ? rng.weighted(pool) : null;
    }
    return { seed, label: seedLabel(seed), archetype, archetypeName: ARCHETYPES[archetype].name, modifier, modifierName: modifier ? MODIFIERS[modifier].name : null, modifierIcon: modifier ? MODIFIERS[modifier].icon : null };
  }

  function roomSeedFor(runSeed, chapter, nodeId) { return hashSeed(runSeed >>> 0, 'room', clampCh(chapter), nodeId); }

  // 给 generateRoute() 的结果加上每个战斗节点的房间种子和预览（地形 + 词缀），路线图可以画图标
  function decorateRoute(route, runSeed, chapter) {
    return route.map(node => {
      const room = node.type === 'growth' ? node.growthMode : node.type;
      if (!['mine', 'timed', 'hunt', 'elite', 'boss', 'escort'].includes(room) || node.training != null) return { ...node };
      const roomSeed = roomSeedFor(runSeed, chapter, node.id);
      return { ...node, roomSeed, roomType: room, preview: roomPreview(roomSeed, chapter, room) };
    });
  }

  // ================================================================ 地图：生成
  function rock(x, y, r, extra = {}, angle = 0) {
    return { x: r1(x), y: r1(y), r: r1(r), alive: true, angle: r1(angle), kind: 'rock', ...extra };
  }

  function wallLine(rocks, walls, id, x1, y1, x2, y2, opts = {}) {
    const r = opts.r ?? 15, spacing = opts.spacing ?? 22;
    const len = dist(x1, y1, x2, y2), steps = Math.max(1, Math.round(len / spacing));
    const skip = opts.skip ?? (() => false);
    for (let i = 0; i <= steps; i++) {
      const x = x1 + (x2 - x1) * i / steps, y = y1 + (y2 - y1) * i / steps;
      if (skip(x, y)) continue;
      rocks.push(rock(x, y, r, { kind: opts.kind ?? 'wall', wallId: id, ...(opts.extra ?? {}) }, (i * 1.7) % Math.PI));
    }
    walls.push({ id, x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), thick: r * 2, kind: opts.kind ?? 'wall', door: opts.extra?.doorId ?? null });
  }

  function makeCtx(opts) {
    const arena = { ...ARENA, ...(opts.arena ?? {}) };
    return { ...opts, arena, pits: opts.pits ?? pitsFor(opts.players, arena), ch: clampCh(opts.chapter), n: clampN(opts.players) };
  }

  function clearOfPits(ctx, x, y, r) {
    return ctx.pits.every(p => dist(x, y, p.x, p.y) >= ctx.arena.pitClear + r) && y - r >= ctx.arena.topY - 10;
  }

  function insideArena(ctx, x, y, r, margin = 8) {
    return x - r >= margin && x + r <= ctx.arena.W - margin && y + r <= ctx.arena.H - margin;
  }

  function bodies(room) { // 机关里有实体的部分
    const out = [];
    for (const m of room.mechanisms) {
      if (m.r && m.kind !== 'lava_pool' && m.kind !== 'puddle') out.push({ x: m.x, y: m.y, r: m.r, id: m.id });
      if (m.kind === 'boulder') out.push({ x: m.ropeX, y: m.ropeY, r: 8, id: m.id });
      if (m.kind === 'portal') out.push({ x: m.bx, y: m.by, r: m.r, id: m.id });
    }
    return out;
  }

  function spotFree(room, ctx, x, y, r, opts = {}) {
    if (!insideArena(ctx, x, y, r) || !clearOfPits(ctx, x, y, r)) return false;
    if (room.rocks.some(k => dist(x, y, k.x, k.y) < k.r + r + (opts.rockGap ?? 14))) return false;
    if (bodies(room).some(b => dist(x, y, b.x, b.y) < b.r + r + 16)) return false;
    if (room.mechanisms.some(m => m.kind === 'kicker' && pointSegDist(x, y, ...kickerEnds(m)) < r + 18)) return false;
    if (room.mouths.some(m => dist(x, y, m.x, m.y) < r + (opts.mouthGap ?? 60))) return false;
    if (room.loot.some(l => dist(x, y, l.x, l.y) < r + 26)) return false;
    if (room.zones.some(z => x > z.x1 - r && x < z.x2 + r && y > z.y1 - r && y < z.y2 + r)) return false;
    if (room.rails.some(rl => Math.abs(y - rl.y) < r + 22 && x > rl.x1 - r && x < rl.x2 + r) && !opts.onRail) return false;
    return true;
  }

  // 钩子从 (x1,y1) 直线到 (x2,y2) 会不会被挡住；ignore 是目标自己的 id
  function rayClear(room, x1, y1, x2, y2, opts = {}) {
    const pad = opts.pad ?? ARENA.hookPad;
    const open = opts.doorsOpen; // Set 或 'all'
    for (const k of room.rocks) {
      const doorOpen = k.doorId && (open === 'all' || open?.has?.(k.doorId));
      const alive = k.doorId ? (opts.doorState ? !doorOpen && k.alive : (doorOpen ? false : k.alive)) : k.alive;
      if (!alive) continue;
      if (pointSegDist(k.x, k.y, x1, y1, x2, y2) < k.r + pad) return false;
    }
    for (const m of room.mechanisms) {
      if (m.id === opts.ignore) continue;
      if (m.kind === 'kicker') { if (segSegDist(x1, y1, x2, y2, ...kickerEnds(m)) < m.thick + pad) return false; continue; }
      if (!m.r || m.kind === 'lava_pool' || m.kind === 'puddle' || m.kind === 'portal' || m.kind === 'geyser' || m.kind === 'cart') continue;
      if (pointSegDist(m.x, m.y, x1, y1, x2, y2) < m.r + pad) return false;
    }
    return true;
  }

  function hookReachable(room, ctx, x, y, opts = {}) {
    const reach = (opts.reach ?? ctx.arena.hookRange) - 15;
    const lo = ctx.arena.hookArcMin ?? ARENA.hookArcMin, hi = Math.PI - lo;
    return ctx.pits.filter(p => {
      const a = Math.atan2(y - p.y, x - p.x);
      return dist(p.x, p.y, x, y) <= reach && a >= lo && a <= hi && rayClear(room, p.x, p.y, x, y, { ...opts, pad: opts.pad ?? 4 });
    });
  }

  // ---------------- 出怪口
  const MOUTH_COUNT = {
    hunt: { 1: [1, 2], 2: [2, 2], 3: [2, 3], 4: [3, 3] },
    gather: { 1: [1, 2], 2: [2, 2], 3: [2, 2], 4: [2, 2] },
    elite: { 1: [1, 2], 2: [2, 2], 3: [2, 2], 4: [2, 3] },
    boss: { 1: [2, 2], 2: [2, 2], 3: [2, 2], 4: [2, 2] },
  };

  function mouthCandidate(rng, ctx, kind) {
    const { W, H } = ctx.arena;
    if (kind === 'side') { const left = rng.chance(0.5); return { kind, x: left ? 24 : W - 24, y: rng.range(300, 560), facing: left ? 0 : Math.PI }; }
    if (kind === 'floor') return { kind, x: rng.range(150, W - 150), y: H - 24, facing: -Math.PI / 2 };
    return { kind: 'crack', x: rng.range(140, W - 140), y: rng.range(440, 580), facing: -Math.PI / 2 };
  }

  function placeMouths(rng, room, ctx, count, opts = {}) {
    // A sealed vault mouth counts toward the room's limit of three openings.
    if (count === 3) room.mouths = room.mouths.filter(m => !m.sealedBy);
    const kinds = [['side', 3], ['floor', 2], ['crack', ctx.ch >= 1 || room.archetype === 'ledges' ? 1.5 : 0.5]];
    let guard = 0;
    while (room.mouths.filter(m => !m.sealedBy).length < count && guard++ < 200) {
      const kind = opts.only ?? rng.weighted(kinds);
      const m = mouthCandidate(rng, ctx, kind);
      const minPit = m.kind === 'crack' ? 340 : 300;
      if (ctx.pits.some(p => dist(p.x, p.y, m.x, m.y) < minPit)) continue;
      if (room.mouths.some(o => dist(o.x, o.y, m.x, m.y) < 240)) continue;
      if (room.rocks.some(k => dist(k.x, k.y, m.x, m.y) < k.r + 46)) continue;
      if (room.zones.some(z => m.x > z.x1 - 40 && m.x < z.x2 + 40 && m.y > z.y1 - 40 && m.y < z.y2 + 40)) continue;
      if (room.rails.some(rl => rl.escort && Math.abs(m.y - rl.y) < 70 && m.x > rl.x1 - 70 && m.x < rl.x2 + 70)) continue;
      room.mouths.push({ id: 'm' + room.mouths.length, kind: m.kind, x: r1(m.x), y: r1(m.y), facing: r1(m.facing * 100) / 100 });
    }
  }

  function mouthSpawnPoint(mouth) {
    return { x: mouth.x + Math.cos(mouth.facing) * 26, y: mouth.y + Math.sin(mouth.facing) * 26 };
  }

  // ---------------- 骨架
  function seamsFor(ctx) {
    const xs = ctx.pits.map(p => p.x);
    if (xs.length === 1) return [xs[0] - 215, xs[0] + 215];
    const half = ctx.arena.pitSpacing[ctx.n] / 2;
    const seams = [xs[0] - half];
    for (let i = 1; i < xs.length; i++) seams.push((xs[i - 1] + xs[i]) / 2);
    seams.push(xs[xs.length - 1] + half);
    return seams.filter(x => x > 50 && x < ctx.arena.W - 50);
  }

  const BUILDERS = {
    open(rng, room, ctx) {
      const n = rng.int(0, 2);
      for (let i = 0, guard = 0; i < n && guard < 40; guard++) {
        const r = rng.range(18, 28), x = rng.range(120, ctx.arena.W - 120), y = rng.range(240, 520);
        if (!spotFree(room, ctx, x, y, r, { rockGap: 40 })) continue;
        room.rocks.push(rock(x, y, r, {}, rng.range(0, 3))); i++;
      }
    },
    pillars(rng, room, ctx) {
      for (const seam of seamsFor(ctx)) {
        let y = rng.range(205, 260);
        const x = seam + rng.range(-18, 18);
        const stack = rng.int(2, 3);
        for (let i = 0; i < stack; i++) {
          const r = rng.range(16, 23);
          y += i === 0 ? 0 : r + 18;
          if (clearOfPits(ctx, x, y, r)) room.rocks.push(rock(x, y, r, { kind: 'pillar' }, rng.range(0, 3)));
          y += r;
        }
      }
    },
    ledges(rng, room, ctx) {
      const y0 = rng.range(290, 330), tilt = rng.range(-12, 12);
      const gaps = ctx.n === 1 ? [ctx.pits[0].x - rng.range(140, 220), ctx.pits[0].x + rng.range(140, 220)]
        : ctx.pits.map(p => p.x + rng.range(-60, 60));
      const gapW = 100;
      const W = ctx.arena.W;
      const yAt = x => y0 + tilt * (x - W / 2) / (W / 2);
      const dropIdx = (ctx.room === 'hunt' || ctx.room === 'elite') && gaps.length >= 2 && rng.chance(0.6) ? rng.int(0, gaps.length - 1) : -1;
      wallLine(room.rocks, room.walls, 'ledge', 36, yAt(36), W - 36, yAt(W - 36), { r: 15, spacing: 22, skip: x => gaps.some(g => Math.abs(x - g) < gapW / 2) });
      room.gaps = gaps.map(g => ({ x: r1(g), y: r1(yAt(g)), w: gapW }));
      if (dropIdx >= 0) {
        const g = gaps[dropIdx], gy = yAt(g);
        wallLine(room.rocks, room.walls, 'drop', g - gapW / 2 + 12, gy, g + gapW / 2 - 12, gy, { r: 13, spacing: 19, kind: 'door', extra: { doorId: 'drop' } });
        for (const k of room.rocks) if (k.doorId === 'drop') k.alive = false; // 落闸开着
        room.mechanisms.push({ id: 'chain', kind: 'chain', x: r1(g), y: r1(gy - 34), r: MECHANISMS.chain.r, door: 'drop', state: { used: false } });
      }
      if (rng.chance(0.45)) { // 第二道短岩层，怪绕着走
        const len = rng.range(260, 380), cx = rng.range(200 + len / 2 - 100, W - 200 - len / 2 + 100), y2 = y0 + rng.range(100, 140);
        wallLine(room.rocks, room.walls, 'ledge2', cx - len / 2, y2, cx + len / 2, y2 + rng.range(-10, 10), { r: 14, spacing: 22 });
      }
    },
    vault(rng, room, ctx) {
      const W = ctx.arena.W;
      const anchor = ctx.n === 1 ? ctx.pits[0].x + rng.pick([-1, 1]) * rng.range(90, 200) : rng.pick(ctx.pits).x + rng.range(-80, 80);
      const wv = rng.range(180, 220), xv = Math.max(wv / 2 + 60, Math.min(W - wv / 2 - 60, anchor));
      const yt = rng.range(285, 315), hv = rng.range(110, 125);
      const L = xv - wv / 2, R = xv + wv / 2, B = yt + hv;
      wallLine(room.rocks, room.walls, 'vaultL', L, yt, L, B, { r: 15, spacing: 21, kind: 'wall' });
      wallLine(room.rocks, room.walls, 'vaultR', R, yt, R, B, { r: 15, spacing: 21, kind: 'wall' });
      wallLine(room.rocks, room.walls, 'vaultB', L + 21, B, R - 21, B, { r: 15, spacing: 21, kind: 'wall' });
      wallLine(room.rocks, room.walls, 'vaultDoor', L + 20, yt, R - 20, yt, { r: 13, spacing: 19, kind: 'door', extra: { doorId: 'vault' } });
      room.zones.push({ id: 'vault', x1: L, y1: yt, x2: R, y2: B });
      room.vault = { x1: r1(L), y1: r1(yt), x2: r1(R), y2: r1(B), door: 'vault' };
      const lootN = rng.chance(0.4) ? 3 : 2;
      const types = ['abyss_large', 'crystal_medium', rng.chance(0.5) ? 'crystal_medium' : 'tnt_large'];
      for (let i = 0; i < lootN; i++) {
        room.loot.push({ id: 'loot' + room.loot.length, type: types[i], x: r1(xv + (i - (lootN - 1) / 2) * 52), y: r1(yt + 48 + (i % 2) * 18), inVault: true });
      }
      if (ctx.room !== 'boss' && rng.chance(0.35)) {
        room.mouths.push({ id: 'm' + room.mouths.length, kind: 'crack', x: r1(xv), y: r1(B - 22), facing: r1(-Math.PI / 2 * 100) / 100, sealedBy: 'vault' });
      }
      room.pendingLever = true;
    },
    pinball(rng, room, ctx) {
      const W = ctx.arena.W;
      const spread = ctx.n >= 3 ? 1.4 : 1;
      const cx = W / 2 + rng.range(-120, 120), cy = rng.range(300, 350);
      const patterns = {
        triangle: [[0, -50], [-62, 40], [62, 40]],
        diamond: [[0, -62], [-72, 0], [72, 0], [0, 62]],
        row: [[-150, 0], [-50, 22], [50, -22], [150, 0]],
        arc: [[-160, 30], [-80, -10], [0, -28], [80, -10], [160, 30]],
      };
      const pattern = patterns[rng.pick(Object.keys(patterns))];
      for (const [dx, dy] of pattern) {
        const x = cx + dx * spread, y = cy + dy;
        if (spotFree(room, ctx, x, y, MECHANISMS.bumper.r, { mouthGap: 70 })) room.mechanisms.push({ id: 'b' + room.mechanisms.length, kind: 'bumper', x: r1(x), y: r1(y), r: MECHANISMS.bumper.r, state: { hits: 0 } });
      }
      for (const side of [-1, 1]) {
        const x = Math.max(90, Math.min(W - 90, cx + side * rng.range(260, 320))), y = rng.range(510, 560);
        if (spotFree(room, ctx, x, y, 40, { mouthGap: 70 })) room.mechanisms.push({ id: 'k' + room.mechanisms.length, kind: 'kicker', x: r1(x), y: r1(y), angle: r1(side * -0.5 * 100) / 100 * -1, len: MECHANISMS.kicker.len, thick: MECHANISMS.kicker.thick, state: { hits: 0 } });
      }
    },
    rails(rng, room, ctx) {
      const W = ctx.arena.W, y = rng.range(275, 350);
      room.rails.push({ id: 'rail', x1: 70, x2: W - 70, y: r1(y) });
      room.mechanisms.push({ id: 'cart', kind: 'cart', x: r1(rng.range(160, W - 160)), y: r1(y), r: MECHANISMS.cart.r, rail: 'rail', dir: rng.chance(0.5) ? 1 : -1, state: { boostUntil: 0, tipped: false } });
      if (rng.chance(0.5)) BUILDERS.open(rng, room, ctx);
    },
    funnel(rng, room, ctx) {
      const { W, H } = ctx.arena;
      const cx = W / 2 + rng.range(-80, 80), neck = rng.range(420, 445);
      wallLine(room.rocks, room.walls, 'funnelL', 40, H - 20, cx - 95, neck, { r: 15, spacing: 22 });
      wallLine(room.rocks, room.walls, 'funnelR', W - 40, H - 20, cx + 95, neck, { r: 15, spacing: 22 });
      room.mouths.push({ id: 'm' + room.mouths.length, kind: 'floor', x: r1(cx), y: H - 24, facing: r1(-Math.PI / 2 * 100) / 100 });
      if (rng.chance(0.5) && spotFree(room, ctx, cx, neck - 40, 16)) room.mechanisms.push({ id: 'b' + room.mechanisms.length, kind: 'bumper', x: r1(cx), y: r1(neck - 40), r: MECHANISMS.bumper.r, state: { hits: 0 } });
    },
  };

  // ---------------- 机关摆放
  function nextId(room, prefix) { return prefix + room.mechanisms.length; }

  function placeMech(rng, room, ctx, kind) {
    const W = ctx.arena.W;
    for (let tries = 0; tries < 60; tries++) {
      if (kind === 'lever') {
        const x = rng.range(90, W - 90), y = rng.range(200, 330);
        if (!spotFree(room, ctx, x, y, 22) || !hookReachable(room, ctx, x, y, { ignore: '_' }).length) continue;
        if (room.vault && dist(x, y, (room.vault.x1 + room.vault.x2) / 2, room.vault.y1) < 150) continue;
        room.mechanisms.push({ id: 'lever', kind: 'lever', x: r1(x), y: r1(y), r: MECHANISMS.lever.r, door: 'vault', state: { used: false } });
        return true;
      }
      if (kind === 'barrel') {
        const x = rng.range(100, W - 100), y = rng.range(210, 440);
        if (!spotFree(room, ctx, x, y, 15) || !hookReachable(room, ctx, x, y).length) continue;
        const id = nextId(room, 'bar');
        room.mechanisms.push({ id, kind, x: r1(x), y: r1(y), r: 15, state: { gone: false, fuseAt: null } });
        if (rng.chance(0.45)) { // 两个挨着，能连环炸
          const a = rng.range(0, Math.PI * 2), x2 = x + Math.cos(a) * 46, y2 = y + Math.sin(a) * 46;
          if (spotFree(room, ctx, x2, y2, 15)) room.mechanisms.push({ id: nextId(room, 'bar'), kind, x: r1(x2), y: r1(y2), r: 15, state: { gone: false, fuseAt: null } });
        }
        return true;
      }
      if (kind === 'bell') {
        const x = rng.range(100, W - 100), y = rng.range(200, 380);
        if (!spotFree(room, ctx, x, y, 16) || !hookReachable(room, ctx, x, y).length) continue;
        room.mechanisms.push({ id: nextId(room, 'bell'), kind, x: r1(x), y: r1(y), r: 16, state: { readyAt: 0 } });
        return true;
      }
      if (kind === 'chest') {
        const x = rng.range(110, W - 110), y = rng.range(250, 430);
        if (!spotFree(room, ctx, x, y, 17) || !hookReachable(room, ctx, x, y).length) continue;
        const outcome = rng.weighted(MECHANISMS.chest.outcomes.map(([o, w]) => [o, o === 'mimic' && ctx.ch === 0 ? w * 0.75 : w]));
        room.mechanisms.push({ id: nextId(room, 'chest'), kind, x: r1(x), y: r1(y), r: 17, outcome, state: { opened: false } });
        return true;
      }
      if (kind === 'boulder') {
        const x = rng.range(110, W - 110), ropeY = rng.range(190, 250), y = ropeY + 30, land = Math.min(470, ropeY + MECHANISMS.boulder.fall);
        if (!spotFree(room, ctx, x, y, 22) || !spotFree(room, ctx, x, land, 20, { mouthGap: 40 })) continue;
        if (!hookReachable(room, ctx, x, ropeY, { ignore: '_' }).length) continue;
        room.mechanisms.push({ id: nextId(room, 'bld'), kind, x: r1(x), y: r1(y), r: 20, ropeX: r1(x), ropeY: r1(ropeY), landY: r1(land), state: { dropped: false } });
        return true;
      }
      if (kind === 'bumper') {
        const x = rng.range(110, W - 110), y = rng.range(230, 480);
        if (!spotFree(room, ctx, x, y, 16)) continue;
        room.mechanisms.push({ id: nextId(room, 'b'), kind, x: r1(x), y: r1(y), r: 16, state: { hits: 0 } });
        return true;
      }
      if (kind === 'geyser') {
        const x = rng.range(110, W - 110), y = rng.range(290, 520);
        if (!spotFree(room, ctx, x, y, 30)) continue;
        room.mechanisms.push({ id: nextId(room, 'gey'), kind, x: r1(x), y: r1(y), r: 24, state: { phase: 'idle', t: rng.range(0, 4) } });
        return true;
      }
      if (kind === 'lava_pool' || kind === 'puddle') {
        const r = kind === 'lava_pool' ? rng.range(48, 66) : rng.range(55, 78);
        const x = rng.range(120, W - 120), y = rng.range(kind === 'lava_pool' ? 390 : 330, 560);
        if (!spotFree(room, ctx, x, y, r, { mouthGap: 50, rockGap: 4 })) continue;
        if (room.mechanisms.some(o => (o.kind === 'lava_pool' || o.kind === 'puddle') && dist(x, y, o.x, o.y) < r + o.r + 20)) continue;
        room.mechanisms.push({ id: nextId(room, kind === 'lava_pool' ? 'lava' : 'pud'), kind, x: r1(x), y: r1(y), r: r1(r), state: {} });
        return true;
      }
      if (kind === 'portal') {
        if (room.mechanisms.some(o => o.kind === 'portal')) return false;
        const ax = rng.range(110, W - 110), ay = rng.range(220, 350);
        const bx = rng.range(110, W - 110), by = rng.range(430, 580);
        if (dist(ax, ay, bx, by) < 240) continue;
        if (!spotFree(room, ctx, ax, ay, 22) || !spotFree(room, ctx, bx, by, 22)) continue;
        const lo = ctx.arena.hookArcMin;
        const launchers = hookReachable(room, ctx, ax, ay, { pad: 6 });
        const launcher = launchers.find(p => {
          const outletAngle = Math.atan2(by - p.y, bx - p.x);
          return outletAngle >= lo && outletAngle <= Math.PI - lo;
        });
        if (!launcher) continue;
        const id = nextId(room, 'por');
        room.mechanisms.push({ id, kind, x: r1(ax), y: r1(ay), bx: r1(bx), by: r1(by), r: 20, state: {} });
        // Put the bonus deposit along a cast through the inlet, within the remaining rope length.
        const angle = Math.atan2(ay - launcher.y, ax - launcher.x);
        const lx = bx + Math.cos(angle) * 66, ly = by + Math.sin(angle) * 66;
        if (spotFree(room, ctx, lx, ly, 18, { mouthGap: 40 }) && rayClear(room, bx, by, lx, ly, { pad: 6 })) {
          room.loot.push({ id: 'loot' + room.loot.length, type: 'crystal_large', x: r1(lx), y: r1(ly), viaPortal: id });
        }
        return true;
      }
    }
    return false;
  }

  function placeLoot(rng, room, ctx, type) {
    for (let tries = 0; tries < 50; tries++) {
      const x = rng.range(110, ctx.arena.W - 110), y = rng.range(260, 440);
      if (!spotFree(room, ctx, x, y, 16) || !hookReachable(room, ctx, x, y).length) continue;
      room.loot.push({ id: 'loot' + room.loot.length, type, x: r1(x), y: r1(y) });
      return true;
    }
    return false;
  }

  function newRoomShell(ctx, seed, preview) {
    return {
      version: 4, seed, label: seedLabel(seed), chapter: ctx.ch, room: ctx.room, players: ctx.n,
      archetype: preview.archetype, archetypeName: preview.archetypeName,
      modifier: preview.modifier, modifierName: preview.modifierName,
      pits: ctx.pits.map(p => ({ slot: p.slot, x: p.x, y: p.y })),
      arena: { W: ctx.arena.W, H: ctx.arena.H, platformY: ctx.arena.platformY },
      rocks: [], walls: [], mechanisms: [], mouths: [], loot: [], zones: [], rails: [], gaps: [],
      time: 0, tickSeed: hashSeed(seed, 'tick') || 1, lavaBands: 0, fallback: false,
    };
  }

  function buildBossArena(rng, ctx, seed, preview) {
    const room = newRoomShell(ctx, seed, preview);
    const id = BOSSES[preview?.archetype] ? preview.archetype : BOSS_ARENAS[ctx.ch], def = BOSSES[id];
    const { W } = ctx.arena;
    room.boss = { id, x: r1(W * def.pos[0]), y: def.pos[1], spots: {} };
    room.zones.push({ id: 'boss', x1: room.boss.x - def.r - 30, y1: room.boss.y - def.r - 30, x2: room.boss.x + def.r + 30, y2: room.boss.y + def.r + 30 });
    placeMouths(rng, room, ctx, 2, { only: 'side' });
    if (id === 'iron_wreck') {
      const plates = [];
      for (let i = 0; i < 6; i++) {
        const x = W / 2 + (i - 2.5) * rng.range(140, 165), y = rng.range(344, 444), a = rng.range(-0.5, 0.5);
        plates.push({ x: r1(x), y: r1(y), angle: r1(a * 100) / 100, len: 80 });
      }
      room.boss.spots.plates = plates;
      for (let i = 0; i < 2; i++) placeMech(rng, room, ctx, 'bumper');
    } else if (id === 'furnace') {
      for (const side of [-1, 1]) {
        for (let tries = 0; tries < 40; tries++) {
          const x = W / 2 + side * rng.range(250, 330), y = rng.range(334, 384);
          if (!spotFree(room, ctx, x, y, 18) || !hookReachable(room, ctx, x, y).length) continue;
          room.mechanisms.push({ id: 'valve' + (side < 0 ? 'L' : 'R'), kind: 'valve', x: r1(x), y: r1(y), r: 16, state: { readyAt: 0 } });
          break;
        }
      }
      room.boss.spots.doors = [{ x: room.boss.x - 48, y: room.boss.y - 20, r: 18 }, { x: room.boss.x + 48, y: room.boss.y - 20, r: 18 }];
      room.lava = { band: def.phases[0].signature.band, maxBands: def.phases[0].signature.maxBands, baseY: ctx.arena.H };
    } else if (id === 'rat_queen') {
      // 鼠窝位：从左到右摊开，都要钩得到；开局不放窝，鼠后自己挖
      const dens = [], n = def.dens.spots;
      for (let i = 0, tries = 0; i < n && tries < 120; tries++) {
        const x = 120 + (i + 0.5) * (W - 240) / n + rng.range(-36, 36), y = rng.range(250, 420);
        if (Math.abs(x - room.boss.x) < def.r + 60 && y > 380) continue;
        if (!spotFree(room, ctx, x, y, 20) || !hookReachable(room, ctx, x, y).length) continue;
        dens.push({ x: r1(x), y: r1(y) });
        i++;
      }
      room.boss.spots.dens = dens;
    } else if (id === 'slag_golem') {
      room.boss.spots.armor = def.armor.slots.map(([dx, dy]) => ({ x: room.boss.x + dx, y: room.boss.y + dy }));
      for (let i = 0; i < rng.int(1, 2); i++) placeMech(rng, room, ctx, 'bumper');
    } else if (id === 'storm_bell') {
      // 场边的警钟：左中右各一口，钩得到
      const c = def.chimes;
      for (let i = 0, tries = 0; i < c.count && tries < 90; tries++) {
        const x = W / 2 + (i - (c.count - 1) / 2) * rng.range(210, 300), y = rng.range(230, 330);
        if (!spotFree(room, ctx, x, y, 18) || !hookReachable(room, ctx, x, y).length) continue;
        room.mechanisms.push({ id: 'chime' + i, kind: 'bell', chime: true, x: r1(x), y: r1(y), r: 16, state: { readyAt: 0 } });
        i++;
      }
      for (let i = 0; i < rng.int(1, 2); i++) placeMech(rng, room, ctx, 'puddle');
    } else {
      for (let i = 0, tries = 0; i < 4 && tries < 80; tries++) {
        const x = 110 + (i + 0.5) * (W - 220) / 4 + rng.range(-40, 40), y = rng.range(244, 364);
        if (!spotFree(room, ctx, x, y, 16) || !hookReachable(room, ctx, x, y).length) continue;
        room.mechanisms.push({ id: 'lamp' + i, kind: 'lamp', x: r1(x), y: r1(y), r: 14, state: { litUntil: 0 } });
        i++;
      }
      for (let i = 0; i < rng.int(1, 2); i++) placeMech(rng, room, ctx, 'puddle');
    }
    return room;
  }

  function buildLayout(rng, ctx, seed, preview, minimal = false) {
    if (ctx.room === 'boss') return buildBossArena(rng, ctx, seed, preview);
    const room = newRoomShell(ctx, seed, preview);
    const archetype = minimal ? 'open' : preview.archetype;
    if (minimal) room.fallback = true;
    if (ctx.room === 'escort') placeConvoy(rng, room, ctx);
    if (!minimal) BUILDERS[archetype](rng, room, ctx);
    const kind = roomKind(ctx.room);
    const [lo, hi] = (MOUTH_COUNT[kind] ?? MOUTH_COUNT.hunt)[ctx.n];
    placeMouths(rng, room, ctx, rng.int(lo, hi));
    if (room.pendingLever) { delete room.pendingLever; if (!placeMech(rng, room, ctx, 'lever')) room.invalid = 'lever'; }
    if (minimal) return room;
    // 额外机关：章节特色优先
    const [elo, ehi] = ARCHETYPES[archetype].extras;
    let extras = rng.int(elo, ehi);
    if (CHAPTER_FLAVOR[ctx.ch] && rng.chance(0.7) && extras > 0) { placeMech(rng, room, ctx, rng.pick(CHAPTER_FLAVOR[ctx.ch])); extras--; }
    const pool = EXTRA_POOL.filter(([, , chs]) => chs.includes(ctx.ch)).map(([k, w]) => [k, w]);
    for (let i = 0; i < extras; i++) placeMech(rng, room, ctx, rng.weighted(pool));
    // 愚人金 / 富矿
    if (rng.chance(kind === 'gather' ? FOOLS_GOLD_CHANCE.gather : FOOLS_GOLD_CHANCE.normal)) placeLoot(rng, room, ctx, 'fools_gold');
    const extraLoot = MODIFIERS[room.modifier]?.extraLoot ?? 0;
    for (let i = 0; i < extraLoot; i++) placeLoot(rng, room, ctx, rng.chance(0.4) ? 'abyss_medium' : 'crystal_medium');
    return room;
  }

  // 护送房的铁轨和运金车：轨道两头都在顶台钩得到的范围里，方向随机
  function placeConvoy(rng, room, ctx) {
    const xs = ctx.pits.map(p => p.x);
    const x1 = Math.max(ESCORT.margin, Math.min(...xs) - ESCORT.reach);
    const x2 = Math.min(ctx.arena.W - ESCORT.margin, Math.max(...xs) + ESCORT.reach);
    const y = r1(rng.range(...ESCORT.railY));
    const dir = rng.chance(0.5) ? 1 : -1;
    room.rails.push({ id: 'escort_rail', x1: r1(x1), x2: r1(x2), y, escort: true });
    const from = dir > 0 ? x1 : x2, to = dir > 0 ? x2 : x1;
    room.escort = { rail: 'escort_rail', from: r1(from), to: r1(to), y, dir };
    room.mechanisms.push({ id: 'convoy', kind: 'convoy', x: r1(from), y, r: MECHANISMS.convoy.r, rail: 'escort_rail', dir,
      state: { progress: 0, surge: 0, blocked: false, arrived: false } });
  }

  // ---------------- 寻路网格（BFS 距离场）
  function buildNav(room, opts = {}) {
    const cell = ARENA.navCell, W = room.arena.W, H = room.arena.H;
    const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
    const pad = opts.pad ?? ARENA.monsterPad;
    const open = opts.doorsOpen; // undefined=按当前状态；'all'；Set
    const closed = opts.doorsClosed; // 'all' 或 Set：强制关上的门（落闸）
    const blocked = new Uint8Array(cols * rows);
    const solidRocks = room.rocks.filter(k => {
      if (!k.doorId) return k.alive;
      if (closed === 'all' || closed?.has?.(k.doorId)) return true;
      if (open === 'all' || open?.has?.(k.doorId)) return false;
      return k.alive;
    });
    const solids = room.mechanisms.filter(m => MECHANISMS[m.kind]?.solid);
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * cell, y = (row + 0.5) * cell;
      let b = false;
      for (const k of solidRocks) if (dist(x, y, k.x, k.y) < k.r + pad) { b = true; break; }
      if (!b) for (const m of solids) {
        if (m.kind === 'kicker') { if (pointSegDist(x, y, ...kickerEnds(m)) < m.thick + pad) { b = true; break; } }
        else if (dist(x, y, m.x, m.y) < m.r + pad) { b = true; break; }
      }
      blocked[row * cols + col] = b ? 1 : 0;
    }
    const distArr = new Int16Array(cols * rows).fill(-1);
    const queue = new Int32Array(cols * rows);
    let head = 0, tail = 0;
    if (opts.goal) {
      let closest = -1, best = Infinity;
      for (let i = 0; i < blocked.length; i++) {
        if (blocked[i]) continue;
        const d = dist((i % cols + 0.5) * cell, (Math.floor(i / cols) + 0.5) * cell, opts.goal.x, opts.goal.y);
        if (d < best) { closest = i; best = d; }
      }
      if (closest >= 0) { distArr[closest] = 0; queue[tail++] = closest; }
    } else {
      const goalRow = Math.floor((opts.goalY ?? ARENA.goalY) / cell);
      for (let row = 0; row <= goalRow; row++) for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        if (!blocked[i]) { distArr[i] = 0; queue[tail++] = i; }
      }
    }
    while (head < tail) {
      const i = queue[head++], row = Math.floor(i / cols), col = i % cols;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = row + dr, nc = col + dc;
        if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
        const j = nr * cols + nc;
        if (blocked[j] || distArr[j] >= 0) continue;
        if (dr && dc && (blocked[row * cols + nc] || blocked[nr * cols + col])) continue; // 不切角
        distArr[j] = distArr[i] + 1;
        queue[tail++] = j;
      }
    }
    return { cell, cols, rows, dist: distArr, blocked };
  }

  function navCellDist(nav, x, y) {
    const col = Math.floor(x / nav.cell), row = Math.floor(y / nav.cell);
    if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return -1;
    return nav.dist[row * nav.cols + col];
  }

  // 怪物该往哪走：返回单位向量；已经在终点区返回 null（直奔目标矿工）
  function navDir(nav, x, y) {
    const col = Math.floor(x / nav.cell), row = Math.floor(y / nav.cell);
    const here = navCellDist(nav, x, y);
    if (here === 0) return null;
    let best = null, bestD = here >= 0 ? here : 1e9;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nr = row + dr, nc = col + dc;
      if (nr < 0 || nc < 0 || nr >= nav.rows || nc >= nav.cols) continue;
      const d = nav.dist[nr * nav.cols + nc];
      if (d < 0) continue;
      if (dr && dc && (nav.blocked[row * nav.cols + nc] || nav.blocked[nr * nav.cols + col])) continue;
      if (d < bestD || (here < 0 && best == null)) { bestD = d; best = [nc, nr]; }
    }
    if (!best) return null;
    const gx = (best[0] + 0.5) * nav.cell, gy = (best[1] + 0.5) * nav.cell;
    const len = Math.hypot(gx - x, gy - y) || 1;
    return { dx: (gx - x) / len, dy: (gy - y) / len, x: gx, y: gy };
  }

  // ---------------- 校验
  function validateRoom(room) {
    const problems = [];
    const ctx = { arena: { ...ARENA, ...room.arena }, pits: room.pits, n: room.players, ch: room.chapter, room: room.room };
    if (room.invalid) problems.push('invalid:' + room.invalid);
    // 1) 每个顶台有足够的出钩路线
    for (const p of room.pits) {
      let far = 0, near = 0;
      const half = Math.PI / 2 - ctx.arena.hookArcMin;
      for (let i = 0; i < 15; i++) {
        const a = Math.PI / 2 - half + i * (2 * half / 14);
        const fx = p.x + Math.cos(a) * 330, fy = p.y + Math.sin(a) * 330;
        const nx = p.x + Math.cos(a) * 200, ny = p.y + Math.sin(a) * 200;
        if (rayClear(room, p.x, p.y, fx, fy)) far++;
        if (rayClear(room, p.x, p.y, nx, ny)) near++;
      }
      if (far < 4) problems.push(`pit${p.slot}: only ${far} far rays`);
      if (near < 9) problems.push(`pit${p.slot}: only ${near} near rays`);
    }
    // 2) 东西都在场内、离顶台够远、互不重叠
    for (const k of room.rocks) if (!clearOfPits(ctx, k.x, k.y, k.r)) problems.push('rock near pit');
    const bs = bodies(room);
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (!insideArena(ctx, b.x, b.y, b.r, 2)) problems.push(`${b.id} outside`);
      if (!clearOfPits(ctx, b.x, b.y, b.r)) problems.push(`${b.id} near pit`);
      for (let j = i + 1; j < bs.length; j++) if (bs[j].id !== b.id && dist(b.x, b.y, bs[j].x, bs[j].y) < b.r + bs[j].r + 4) problems.push(`${b.id} overlaps ${bs[j].id}`);
      if (room.rocks.some(k => k.alive !== false && !k.doorId && dist(b.x, b.y, k.x, k.y) < b.r + k.r)) problems.push(`${b.id} in rock`);
    }
    // 3) 出怪口
    const active = room.mouths.filter(m => !m.sealedBy);
    if (!active.length) problems.push('no mouth');
    if (room.mouths.length > 3) problems.push('too many mouths');
    for (const m of room.mouths) {
      if (room.pits.some(p => dist(p.x, p.y, m.x, m.y) < 290)) problems.push(`${m.id} too close to pit`);
    }
    // 4) 寻路：所有落闸都关上 + 单向门都关着，每个没被封的出怪口都还能爬到顶台；被封的口在开门后能爬到
    const worst = buildNav(room, { doorsClosed: 'all' });
    for (const m of active) {
      const s = mouthSpawnPoint(m);
      if (navCellDist(worst, s.x, s.y) < 0) problems.push(`${m.id} blocked`);
    }
    const sealed = room.mouths.filter(m => m.sealedBy);
    if (sealed.length) {
      const openNav = buildNav(room, { doorsOpen: new Set(sealed.map(m => m.sealedBy)), doorsClosed: new Set(room.rocks.filter(k => k.doorId && k.doorId !== 'vault').map(k => k.doorId)) });
      for (const m of sealed) { const s = mouthSpawnPoint(m); if (navCellDist(openNav, s.x, s.y) < 0) problems.push(`${m.id} sealed path blocked`); }
    }
    // 5) 可交互机关钩得到；战利品钩得到（金库的在开门后）
    const reachMap = {};
    for (const m of room.mechanisms) {
      if (!INTERACTABLE.has(m.kind)) continue;
      const tx = m.kind === 'boulder' ? m.ropeX : m.x, ty = m.kind === 'boulder' ? m.ropeY : m.y;
      const who = hookReachable(room, ctx, tx, ty, { ignore: m.id });
      if (m.kind !== 'cart' && m.kind !== 'convoy' && !who.length) problems.push(`${m.id} unreachable`);
      for (const p of who) reachMap[p.slot] = (reachMap[p.slot] ?? 0) + 1;
    }
    for (const l of room.loot) {
      if (l.viaPortal) continue;
      const who = hookReachable(room, ctx, l.x, l.y, { doorsOpen: l.inVault ? 'all' : undefined, pad: 3 });
      if (!who.length) problems.push(`${l.id} unreachable`);
    }
    // 6) 多人公平：机关 ≥2 时，每个人都至少够得到一个
    const interactables = room.mechanisms.filter(m => INTERACTABLE.has(m.kind) && m.kind !== 'cart' && m.kind !== 'convoy').length;
    if (room.players >= 2 && interactables >= 2) for (const p of room.pits) if (!reachMap[p.slot]) problems.push(`pit${p.slot} reaches no mechanism`);
    return { ok: problems.length === 0, problems };
  }

  // ---------------- 入口
  function generateRoom(opts) {
    const seed = opts.seed >>> 0;
    const ctx = makeCtx({ ...opts, room: opts.room ?? 'hunt' });
    let preview = roomPreview(seed, ctx.ch, ctx.room);
    // opts.boss：指定这间 Boss 房是哪一位（模拟和自检用；正常游戏按种子选）
    if (ctx.room === 'boss' && BOSSES[opts.boss]) preview = { ...preview, archetype: opts.boss, archetypeName: BOSSES[opts.boss].name };
    const rng = makeRng(hashSeed(seed, 'layout', ctx.n, ctx.pits.map(p => Math.round(p.x)).join(',')));
    let room = null, attempts = 0;
    for (; attempts < 40 && !room; attempts++) {
      const candidate = buildLayout(rng, ctx, seed, preview);
      if (validateRoom(candidate).ok) room = candidate;
    }
    if (!room) room = buildLayout(rng, ctx, seed, preview, true);
    room.attempts = attempts;
    delete room.invalid;
    const wrng = makeRng(hashSeed(seed, 'waves', ctx.n));
    room.plan = planWaves(wrng, { room: ctx.room, chapter: ctx.ch, players: ctx.n, mouths: room.mouths, modifier: room.modifier });
    const sealed = room.mouths.find(m => m.sealedBy);
    if (sealed) {
      const guardRng = makeRng(hashSeed(seed, 'guard', ctx.n));
      const budget = BUDGET.vaultGuard.pts[ctx.ch] * PLAYER_BUDGET[ctx.n];
      const members = [];
      while (membersThreat(members) < budget - 1) members.push(...squadMembers(guardRng.weighted(squadPool(ctx.ch, 'hunt', null, ['basic'])), guardRng, { chapter: ctx.ch }));
      room.vaultGuard = { id: 'vault_guard', mouth: sealed.id, lane: 0, members };
    }
    return room;
  }

  // ================================================================ 机关逻辑
  function findMech(room, id) { return room.mechanisms.find(m => m.id === id); }

  function setDoor(room, doorId, closed) {
    for (const k of room.rocks) if (k.doorId === doorId) k.alive = closed;
  }

  const Mech = {
    // source: 'hook' | 'ore' | 'monster' | 'blast'；返回事件，游戏逐个执行
    hit(room, id, source, info = {}) {
      const m = findMech(room, id);
      if (!m) return [];
      const ev = [];
      switch (m.kind) {
        case 'lever': {
          if (m.state.used || (source !== 'hook' && source !== 'ore')) return [];
          m.state.used = true;
          setDoor(room, m.door, false);
          ev.push({ type: 'doorOpen', door: m.door, mech: id }, { type: 'navChanged' });
          for (const mouth of room.mouths) if (mouth.sealedBy === m.door) { delete mouth.sealedBy; ev.push({ type: 'mouthUnsealed', mouth: mouth.id, squad: room.vaultGuard ?? null }); }
          return ev;
        }
        case 'chain': {
          if (m.state.used || (source !== 'hook' && source !== 'ore')) return [];
          m.state.used = true;
          m.state.slamAt = room.time + MECHANISMS.chain.slamDelay;
          const wall = room.walls.find(w => w.door === m.door);
          return [{ type: 'doorWarn', mech: id, door: m.door, sec: MECHANISMS.chain.slamDelay, line: wall ? [wall.x1, wall.y1, wall.x2, wall.y2] : null }];
        }
        case 'barrel': {
          if (m.state.gone) return [];
          if (source === 'hook') { m.state.gone = true; return [{ type: 'grab', mech: id, as: 'barrel', reel: MECHANISMS.barrel.heavyReel }]; }
          if (m.state.fuseAt == null) { m.state.fuseAt = room.time + MECHANISMS.barrel.fuse; return [{ type: 'barrelFuse', mech: id, sec: MECHANISMS.barrel.fuse }]; }
          return [];
        }
        case 'bell': {
          if (room.time < m.state.readyAt) return [{ type: 'bellDull', mech: id }];
          if (m.chime) { // 鸣雷古钟场边的警钟：冷却短，和大钟共鸣
            const c = BOSSES.storm_bell.chimes;
            m.state.readyAt = room.time + c.cooldown;
            return [{ type: 'bellRing', mech: id, x: m.x, y: m.y, r: MECHANISMS.bell.stunR, stun: MECHANISMS.bell.stun, resonate: true, bossStun: c.stun, vulnerable: c.vulnerable }];
          }
          m.state.readyAt = room.time + MECHANISMS.bell.cooldown;
          return [{ type: 'bellRing', mech: id, x: m.x, y: m.y, r: MECHANISMS.bell.stunR, stun: MECHANISMS.bell.stun, wakeNextWave: true }];
        }
        case 'ratden': {
          if (m.state.gone) return [];
          m.state.gone = true;
          const d = BOSSES.rat_queen.dens;
          return [{ type: 'denCollapse', mech: id, x: m.x, y: m.y, stun: d.stun, loot: { type: d.loot, x: m.x, y: m.y } }];
        }
        case 'boulder': {
          if (m.state.dropped) return [];
          m.state.dropped = true;
          return [{ type: 'boulderDrop', mech: id, x: m.x, y0: m.y, y1: m.landY, w: m.r * 2, units: MECHANISMS.boulder.crushUnits, loot: { type: 'large_common', x: m.x, y: m.landY } }];
        }
        case 'chest': {
          if (m.state.opened) return [];
          if (m.outcome === 'mimic') { m.state.opened = true; return [{ type: 'mimic', mech: id, hold: source === 'hook' ? MECHANISMS.chest.mimicHold : 0, spawn: { kind: 'mimic', x: m.x, y: m.y } }]; }
          if (source === 'hook') { m.state.opened = true; return [{ type: 'grab', mech: id, as: 'chest', outcome: m.outcome, reel: MECHANISMS.chest.heavyReel }]; }
          if (source === 'ore' || source === 'blast') { m.state.opened = true; return [{ type: 'chestSpill', mech: id, outcome: m.outcome, x: m.x, y: m.y }]; }
          return [];
        }
        case 'cart': {
          if (m.state.tipped) return [];
          if (source === 'hook') { m.state.tipped = true; return [{ type: 'cartTip', mech: id, x: m.x, y: m.y, spill: ['medium_common', 'medium_common', 'small_tnt'] }]; }
          if (source === 'ore') {
            if (info.vx) m.dir = Math.sign(info.vx) || m.dir;
            m.state.boostUntil = room.time + MECHANISMS.cart.boost.sec;
            return [{ type: 'cartBoost', mech: id, sec: MECHANISMS.cart.boost.sec }];
          }
          return [];
        }
        case 'convoy': {
          if (m.state.arrived || (source !== 'hook' && source !== 'ore')) return [];
          if (m.state.blocked) return [{ type: 'convoyStuck', mech: id, x: m.x, y: m.y }];
          const track = Math.abs(room.escort.to - room.escort.from);
          const push = source === 'hook' ? ESCORT.hookPush : ESCORT.orePush;
          m.state.surge += push * track;
          return [{ type: 'convoyPush', mech: id, x: m.x, y: m.y, source, push }];
        }
        case 'valve': {
          if (room.time < m.state.readyAt) return [];
          m.state.readyAt = room.time + BOSSES.furnace.valves.cooldown;
          const before = room.lavaBands;
          room.lavaBands = Math.max(0, room.lavaBands - 1);
          return [{ type: 'valve', mech: id, stun: BOSSES.furnace.valves.stun, vulnerable: BOSSES.furnace.valves.vulnerable, lavaBands: room.lavaBands, lowered: before !== room.lavaBands }];
        }
        case 'lamp': {
          if (!room.dark || room.time < m.state.litUntil) return [];
          m.state.litUntil = room.darkUntil ?? room.time + 8;
          return [{ type: 'lampLit', mech: id, x: m.x, y: m.y, r: MECHANISMS.lamp.lightR, until: m.state.litUntil }];
        }
        default: return [];
      }
    },
    // 每帧推进：火药桶引信、落闸、间歇泉、矿车、塌方
    tick(room, dt) {
      room.time += dt;
      const ev = [];
      for (const m of room.mechanisms) {
        if (m.kind === 'barrel' && m.state.fuseAt != null && !m.state.gone && room.time >= m.state.fuseAt) {
          m.state.gone = true;
          ev.push({ type: 'explode', mech: m.id, x: m.x, y: m.y, r: MECHANISMS.barrel.blastR, units: MECHANISMS.barrel.blastUnits, by: 'barrel' });
          for (const o of room.mechanisms) {
            if (o.kind === 'barrel' && !o.state.gone && o.state.fuseAt == null && dist(o.x, o.y, m.x, m.y) <= MECHANISMS.barrel.blastR) {
              o.state.fuseAt = room.time + 0.25;
              ev.push({ type: 'barrelFuse', mech: o.id, sec: 0.25, chain: true });
            }
          }
        }
        if (m.kind === 'chain' && m.state.slamAt != null && room.time >= m.state.slamAt) {
          m.state.slamAt = null;
          setDoor(room, m.door, true);
          const wall = room.walls.find(w => w.door === m.door);
          ev.push({ type: 'doorSlam', mech: m.id, door: m.door, line: wall ? [wall.x1, wall.y1, wall.x2, wall.y2] : null, crushWidth: 26, units: MECHANISMS.chain.crushUnits, capPct: MECHANISMS.chain.crushCapPct }, { type: 'navChanged' });
        }
        if (m.kind === 'geyser') {
          const c = MECHANISMS.geyser.cycle;
          m.state.t += dt;
          if (m.state.phase === 'idle' && m.state.t >= c.idle) { m.state.phase = 'bubble'; m.state.t = 0; ev.push({ type: 'geyserBubble', mech: m.id, x: m.x, y: m.y, sec: c.bubble }); }
          else if (m.state.phase === 'bubble' && m.state.t >= c.bubble) { m.state.phase = 'erupt'; m.state.t = 0; ev.push({ type: 'geyserErupt', mech: m.id, x: m.x, y: m.y, r: m.r + 20, push: MECHANISMS.geyser.push, sec: c.erupt, igniteOre: MECHANISMS.geyser.igniteOre }); }
          else if (m.state.phase === 'erupt' && m.state.t >= c.erupt) { m.state.phase = 'idle'; m.state.t = 0; ev.push({ type: 'geyserEnd', mech: m.id }); }
        }
        if (m.kind === 'cart' && !m.state.tipped) {
          const rail = room.rails.find(r => r.id === m.rail);
          const boosted = room.time < m.state.boostUntil;
          m.x += m.dir * MECHANISMS.cart.speed * (boosted ? MECHANISMS.cart.boost.mult : 1) * dt;
          if (rail) {
            if (m.x < rail.x1) { m.x = rail.x1; m.dir = 1; }
            if (m.x > rail.x2) { m.x = rail.x2; m.dir = -1; }
          }
          m.x = r1(m.x);
          m.state.ram = MECHANISMS.cart.ramUnits * (boosted ? MECHANISMS.cart.boost.ramMult : 1);
        }
        if (m.kind === 'convoy' && !m.state.arrived && room.escort) {
          const { from, to } = room.escort;
          const track = Math.abs(to - from);
          if (!m.state.blocked) {
            const surge = Math.min(m.state.surge, ESCORT.surgeSpeed * dt);
            m.state.surge -= surge;
            const step = track / ESCORT.creepSec * dt + surge;
            m.state.progress = Math.min(1, m.state.progress + step / track);
          }
          m.x = r1(from + (to - from) * m.state.progress);
          if (m.state.progress >= 1) {
            m.state.arrived = true;
            m.state.surge = 0;
            ev.push({ type: 'convoyArrived', mech: m.id, x: m.x, y: m.y });
          }
        }
      }
      const cave = MODIFIERS[room.modifier]?.cavein;
      if (cave && room.room !== 'boss') {
        room.caveT = (room.caveT ?? 0) + dt;
        if (room.caveWarn == null && room.caveT >= cave.every - cave.warn) {
          const x = 100 + lcgNext(room) * (room.arena.W - 200), y = 260 + lcgNext(room) * 260;
          room.caveWarn = { x: r1(x), y: r1(y) };
          ev.push({ type: 'caveinWarn', x: room.caveWarn.x, y: room.caveWarn.y, r: cave.r, sec: cave.warn });
        }
        if (room.caveWarn && room.caveT >= cave.every) {
          ev.push({ type: 'cavein', x: room.caveWarn.x, y: room.caveWarn.y, r: cave.r, units: cave.units, loot: 'slag' });
          room.caveWarn = null; room.caveT = 0;
        }
      }
      if (room.dark && room.time >= room.darkUntil) { room.dark = false; ev.push({ type: 'lightsBack' }); }
      return ev;
    },
    // 甩出的矿碰到弹簧桩/弹板：返回新速度、伤害加成；游戏在 updateThrownMines 里每帧对每块矿调用
    bounceOre(room, t, id) {
      t.bumps ??= 0;
      for (const m of room.mechanisms) {
        if (id != null && m.id !== id) continue;
        if (m.kind === 'bumper') {
          const b = circleBounce(t.x, t.y, t.vx, t.vy, t.r, m.x, m.y, m.r);
          if (!b) continue;
          Object.assign(t, { x: b.x, y: b.y, vx: b.vx, vy: b.vy });
          m.state.hits++;
          if (t.bumps < MECHANISMS.bumper.reflect.ore.maxBounces) { t.bumps++; t.bumpBonus = (t.bumpBonus ?? 0) + MECHANISMS.bumper.reflect.ore.dmgPerBounce; }
          t.bounced = true;
          return { type: 'boing', mech: m.id, x: b.x, y: b.y };
        }
        if (m.kind === 'kicker' || m.kind === 'plate') {
          const ends = m.kind === 'kicker' ? kickerEnds(m) : [m.x1, m.y1, m.x2, m.y2];
          const b = segmentBounce(t.x, t.y, t.vx, t.vy, t.r, ...ends, m.thick ?? 6);
          if (!b) continue;
          const sp = m.kind === 'kicker' ? MECHANISMS.kicker.reflect.ore.speed : 1;
          Object.assign(t, { x: b.x, y: b.y, vx: b.vx * sp, vy: b.vy * sp });
          if (t.bumps < MECHANISMS.kicker.reflect.ore.maxBounces) { t.bumps++; t.bumpBonus = (t.bumpBonus ?? 0) + (m.kind === 'plate' ? 0.25 : MECHANISMS.kicker.reflect.ore.dmgPerBounce); }
          t.bounced = true;
          return { type: m.kind === 'plate' ? 'clang' : 'kick', mech: m.id, x: b.x, y: b.y };
        }
      }
      return null;
    },
    // 甩出的矿进虫洞：从另一头原速度飞出（每块矿每个虫洞只传一次）
    portalOre(room, t, id, entry) {
      for (const m of room.mechanisms) {
        if (m.kind !== 'portal' || (id != null && m.id !== id)) continue;
        t.portals ??= [];
        if (t.portals.includes(m.id)) continue;
        for (const [side, ax, ay, bx, by] of [['a', m.x, m.y, m.bx, m.by], ['b', m.bx, m.by, m.x, m.y]]) {
          if (entry && entry !== side) continue;
          if (dist(t.x, t.y, ax, ay) < m.r) {
            t.portals.push(m.id);
            const sp = Math.hypot(t.vx, t.vy) || 1;
            t.x = bx + t.vx / sp * (m.r + t.r + 2); t.y = by + t.vy / sp * (m.r + t.r + 2);
            return { type: 'warp', mech: m.id, from: [ax, ay], to: [bx, by] };
          }
        }
      }
      return null;
    },
  };

  // 暗场（空灯之王熄灯/黑灯词缀）辅助
  function setDark(room, sec) { room.dark = true; room.darkUntil = room.time + sec; }

  // ================================================================ Boss 逻辑
  function newBoss(id, opts = {}) {
    const def = BOSSES[id];
    const phase0 = def.phases[0];
    const timers = {};
    for (const [k, a] of Object.entries(phase0.attacks)) timers[k] = a.first;
    const b = {
      id, phase: 0, t: 0, stunUntil: 0, vulnerableUntil: 0, timers, sigT: phase0.signature.first, addsT: phase0.adds.first,
      sigCount: 0, addCount: 0, seed: hashSeed(opts.seed ?? 1, 'boss', id), doorOpen: 0, doorT: 0,
    };
    if (def.armor) { b.armorLess = opts.players === 1 ? def.armor.soloLess ?? 0 : 0; b.armor = Math.max(0, def.armor.start - b.armorLess); b.crack = 0; }
    if (def.dens) b.denCount = 0;
    if (id === 'storm_bell') b.toll = null;
    return b;
  }

  function bossPick(b, n, k) { // 确定性地从 n 个里挑 k 个
    const rng = makeRng(hashSeed(b.seed, b.sigCount));
    return rng.shuffle(Array.from({ length: n }, (_, i) => i)).slice(0, k);
  }

  const Boss = {
    stun(b, sec, vulnerable = 0) {
      b.stunUntil = Math.max(b.stunUntil, b.t + sec);
      if (vulnerable) b.vulnerableUntil = b.stunUntil;
      if (b.toll) b.toll.at = Math.max(b.toll.at, b.stunUntil + 0.8); // 晕着敲不响，醒了再响
    },
    damageMult(b, info = {}) {
      const def = BOSSES[b.id], ph = def.phases[b.phase];
      let mult = 1;
      if (b.t < b.vulnerableUntil) mult *= BOSSES.furnace.valves.vulnerable;
      if (ph.weak?.bouncedMult && info.bounced) mult *= ph.weak.bouncedMult;
      if (ph.doors && info.door != null && info.door === b.doorOpen) mult *= ph.doors.mult;
      if (ph.denGuard && b.denCount) mult *= Math.max(def.dens.minMult, 1 - ph.denGuard * b.denCount);
      if (def.armor) {
        if (b.armor) mult *= Math.max(0.2, 1 - def.armor.perSlab * b.armor);
        if (info.armor) mult *= def.armor.chunkMult;
      }
      return mult;
    },
    // 渣甲巨像挨了一下实打实的砸（矿、钩、炸）：普通的先裂后掉，重的直接掉。返回 null 或 armorCrack / armorBreak
    armorHit(b, info = {}) {
      const def = BOSSES[b.id];
      if (!def?.armor || !b.armor) return null;
      if (!info.size && !info.blast && !info.armor) return null; // 灼烧之类的持续伤害敲不动甲
      const heavy = info.blast || info.armor || def.armor.heavy.includes(info.size);
      if (!heavy && !b.crack) { b.crack = 1; return { type: 'armorCrack', left: b.armor }; }
      b.armor--; b.crack = 0;
      Boss.stun(b, def.armor.breakStun);
      return { type: 'armorBreak', left: b.armor, slot: b.armor, stun: def.armor.breakStun };
    },
    // 鸣雷古钟：钟响前敲响警钟，抵掉这一声
    cancelToll(b) { if (!b.toll) return false; b.toll = null; return true; },
    setDens(b, n) { if (b.denCount != null) b.denCount = n; },
    tick(b, dt, info = {}) {
      const def = BOSSES[b.id];
      const ev = [];
      b.t += dt;
      const hp = info.hpRatio ?? 1;
      if (b.phase < def.phases.length - 1 && hp <= def.phases[b.phase + 1].from) {
        b.phase++;
        const ph = def.phases[b.phase];
        for (const [k, a] of Object.entries(ph.attacks)) b.timers[k] = Math.min(b.timers[k] ?? a.first, a.first);
        b.sigT = Math.min(b.sigT, ph.signature.first);
        b.addsT = Math.min(b.addsT, ph.adds.first);
        ev.push({ type: 'bossPhase', phase: b.phase, text: ph.text ?? '' });
      }
      const ph = def.phases[b.phase];
      if (ph.doors) {
        b.doorT += dt;
        if (b.doorT >= ph.doors.every) { b.doorT = 0; b.doorOpen = 1 - b.doorOpen; ev.push({ type: 'bossDoor', open: b.doorOpen }); }
      }
      if (b.t < b.stunUntil) return ev;
      if (b.toll && b.t >= b.toll.at) { ev.push({ type: 'bossToll', dmg: b.toll.dmg, phase: b.phase }); b.toll = null; }
      for (const [k, a] of Object.entries(ph.attacks)) {
        b.timers[k] -= dt;
        if (b.timers[k] <= 0) { b.timers[k] = a.every; const { type: kind, every, first, ...rest } = a; ev.push({ ...rest, type: 'bossAttack', id: k, kind, phase: b.phase }); }
      }
      b.sigT -= dt;
      if (b.sigT <= 0) {
        const s = ph.signature;
        b.sigT = s.every;
        const { every, first, ...rest } = s; const e = { ...rest, type: 'bossSignature', index: b.sigCount, phase: b.phase };
        if (s.id === 'seal_plates') e.spots = bossPick(b, 6, s.plates);
        if (s.id === 'rat_dens') e.spots = bossPick(b, def.dens.spots, def.dens.spots); // 窝位的挖掘顺序，游戏按上限挑前几个空位
        if (s.id === 'slag_armor') { const before = b.armor; b.armor = Math.min(s.max - (b.armorLess ?? 0), b.armor + s.grow); e.grown = b.armor - before; e.armor = b.armor; if (e.grown) b.crack = 0; }
        if (s.id === 'toll') { b.toll = { at: b.t + s.windup, dmg: s.dmg }; e.windup = s.windup; }
        b.sigCount++;
        ev.push(e);
      }
      b.addsT -= dt;
      if (b.addsT <= 0) {
        b.addsT = ph.adds.every;
        const rng = makeRng(hashSeed(b.seed, 'adds', b.addCount++));
        ev.push({ type: 'bossAdds', squad: rng.pick(ph.adds.squads), mouthIndex: rng.int(0, 1) });
      }
      return ev;
    },
  };

  function bossHp(id, players) { return BOSS_HP[BOSSES[id].chapter][clampN(players)]; }

  // ================================================================ 导出
  const MinerWorldV4 = {
    VERSION: 4,
    hashSeed, makeRng, seedLabel, parseSeed, roomSeedFor,
    ARENA, pitsFor, HP_UNIT, DMG_UNIT, RAMP, rampFor, BOSS_HP, ELITE, HIT_CAP, SPEED_UNIT, TELEGRAPH, STAGGER, WAVE_TIMEOUT, NEXT_WAVE_AT, MIN_WAVE_GAP, PLUG, ROOM_SCALE,
    ATTACKS, MONSTERS, SQUAD_KINDS, CHAMPIONS, CHAMPION_CHANCE, CHAMPION_GOLD, ELITE_VARIANTS, variantsOf, SQUADS, ELITE_LEADERS, PLAYER_BUDGET, BUDGET,
    MODIFIERS, MODIFIER_CHANCE, ARCHETYPES, BOSS_ARENAS, MECHANISMS, INTERACTABLE, BOSSES, ESCORT,
    monsterStats, threatOf, rollChampion, squadMembers, membersThreat, planWaves, newDirector, Director,
    roomPreview, decorateRoute, generateRoom, validateRoom, buildNav, navDir, navCellDist, mouthSpawnPoint, rayClear,
    Mech, mechDamage, setDark, setDoor, newBoss, Boss, bossHp,
    geometry: { pointSegDist, segSegDist, segmentsCross, circleBounce, segmentBounce, reflectVelocity, segCircleT, kickerEnds },
  };
  if (typeof module === 'object' && module.exports) module.exports = MinerWorldV4;
  else globalThis.MinerWorldV4 = MinerWorldV4;
})();
