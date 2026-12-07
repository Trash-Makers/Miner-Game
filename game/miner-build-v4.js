// 深坑掘金团 · 装备 v4（被动为主、主动为辅）+ 地图杂物/小动物 + 炉心召唤流
// 挂在 v3 之上：v3 的出牌运行时（Deck）、合成一甩（composeThrow/throwDamage）、事件类型全部沿用。
// - 被动装备：每个房间开局从自己拥有的被动里发到「装备架」的格子里，在格子里才生效
// - 主动装备：就是 v3 的牌（卡组），主动格 2 个（v3 手牌 3 → 2），花矿能打出
// - 重掷：花矿能把装备架上一件被动、或主动格里一张牌「掷掉」，本房间不再出现，下个房间恢复
// - 12 个职业流派（每职业 3 个）+ 无色池（赌博 / 纯收益），每件分 一阶 / 二阶 / 三阶 / 终阶
// - 地图杂物（骷髅、骨堆、碎石…）和小动物（鼹鼠、萤虫…）：不打人、值钱少、挡钩；炉心「引魂」流把它们变成召唤物
// 浏览器：在 miner-build-v3.js 之后加载，挂 globalThis.MinerBuildV4（加载时自动把新装备/新牌注册进 v3）
// Node：const V4 = require('./miner-build-v4.js')（会自动 require 同目录的 miner-build-v3.js）
(function () {
  'use strict';
  const V3 = (typeof globalThis !== 'undefined' && globalThis.MinerBuildV3) ||
    (typeof require === 'function' ? require('./miner-build-v3.js') : null);
  if (!V3) throw new Error('miner-build-v4.js 需要先加载 miner-build-v3.js');

  // ---------------------------------------------------------------- 装备架参数
  const RACK = {
    passiveSlots: [4, 5, 6],   // 按章节（stage 0/1/2）
    activeSlots: 2,            // v3 手牌 3 → 2（通过基础伪道具 handSize -1 实现）
    rollCost: 0.5,             // 本房间第一次重掷 0.5 矿能
    rollStep: 0.5,             // 之后每次 +0.5
    rollMax: 2,
    capstoneFirst: true,       // 终阶装备开局优先发进格子
  };
  const TIER_NAME = { 1: '一阶', 2: '二阶', 3: '三阶', 4: '终阶' };
  const TIER_RARITY = { 1: 'common', 2: 'rare', 3: 'rare', 4: 'mythic' };          // 给 v3 定价/展示用
  const CARD_RARITY = { 1: 'common', 2: 'uncommon', 3: 'rare', 4: 'rare' };
  const TIER_PRICE = { 1: [45, 70], 2: [90, 140], 3: [160, 240], 4: [320, 450] };
  const RESONANCE_NEED = [3, 5];                                                     // 同流派在格子里 3 / 5 件
  const DEBT = { interest: 0.1, curseAt: 400, dmgCap: 0.5 };
  const CAPS = { add: 3.0, smallDmg: 0.6, combo: 0.4, perSummon: 0.4 };

  // ---------------------------------------------------------------- 流派
  const FACTIONS = {
    siege: { char: 'hammer', name: '破城', color: '#b08a64', tag: '裂纹 · 大矿 · 打精英',
      res: [{ crack: 1 }, { crackSplash: 1, eliteDmgPct: 0.2 }], resText: ['甩出的矿 +1 裂纹', '大矿命中溅射裂纹；对精英/Boss +20%'] },
    blood: { char: 'hammer', name: '血契', color: '#d0473a', tag: '付灯油 · 灼痕',
      res: [{ burn: 2 }, { burnDmgMult: 0.5 }], resText: ['甩出的矿 +2 灼痕', '灼痕伤害 +50%'] },
    rockfall: { char: 'hammer', name: '落石', color: '#8d8a83', tag: '把碎石、骨头、矿渣当重弹', new: true,
      res: [{ junkDmg: 0.3 }, { junkAsLarge: 1 }], resText: ['杂物伤害 +30%', '杂物和矿渣按大矿算伤害'] },
    pack: { char: 'scout', name: '狼群', color: '#8fe3c8', tag: '连击 · 多甩 · 小矿',
      res: [{ twin: 0.1, flingCdMult: 0.9 }, { every5Ghost: 0.5 }], resText: ['幻影 +10%，甩出冷却 -10%', '每第 5 甩多一块幻影矿'] },
    snipe: { char: 'scout', name: '截击', color: '#5fb8ff', tag: '打断 · 电链',
      res: [{ chain: 1 }, { autoZap: 8 }], resText: ['命中多电 1 个敌人', '≥3 电荷时自动放电 8 点'] },
    ricochet: { char: 'scout', name: '弹射', color: '#a7e05f', tag: '弹射 · 穿透 · 回旋', new: true,
      res: [{ bounce: 1 }, { pierce: 1, bounceRamp: 0.1 }], resText: ['弹射 +1', '穿透 +1；每次弹射伤害 +10%'] },
    sanct: { char: 'keeper', name: '圣所', color: '#ffd7a0', tag: '灯罩 · 护队',
      res: [{ shieldMaxAdd: 10 }, { shieldRegen: 3 }], resText: ['灯罩上限 +10', '每 3 秒 +3 灯罩'] },
    anchor: { char: 'keeper', name: '锚定', color: '#7a8fb8', tag: '定身 · 减速 · 控场增伤',
      res: [{ ccDmgPct: 0.15 }, { rootAdd: 0.5 }], resText: ['对被控敌人 +15%', '定身时间 +0.5 秒'] },
    soul: { char: 'keeper', name: '引魂', color: '#b59cff', tag: '召唤 · 把骷髅和小动物变成魂仆', new: true,
      res: [{ summonCap: 1 }, { summonDmg: 0.5 }], resText: ['魂仆上限 +1', '魂仆伤害 +50%'] },
    auction: { char: 'ledger', name: '拍卖', color: '#f2c94c', tag: '标价 · 金币越多越疼',
      res: [{ price: 1 }, { goldRefund: 0.2 }], resText: ['甩出的矿 +1 标价', '甩出的彩矿保留 20% 售价'] },
    supply: { char: 'ledger', name: '调度', color: '#e0583c', tag: '矿渣 · 引信 · 炸药',
      res: [{ fuse: 1 }, { burst: 1 }], resText: ['甩出的矿 +1 引信', '命中爆开小范围伤害'] },
    credit: { char: 'ledger', name: '信贷', color: '#57c08a', tag: '借钱打架 · 债越多越狠', new: true,
      res: [{ debtDmg: 0.005 }, { debtInterest: -0.05 }], resText: ['每 10 债务直击再 +0.5%', '利息 -5%'] },
    neutral: { char: 'any', name: '无色', color: '#cfcfcf', tag: '赌博（以小博大）· 纯收益', res: [], resText: [] },
  };
  const CHAR_FACTIONS = { hammer: ['siege', 'blood', 'rockfall'], scout: ['pack', 'snipe', 'ricochet'],
    keeper: ['sanct', 'anchor', 'soul'], ledger: ['auction', 'supply', 'credit'] };

  // ---------------------------------------------------------------- 新主动（注册进 v3 CARDS，fx 只用 v3 已有字段 + 下面 V4_FX 列出的字段）
  // V4_FX：summon{kind,n} · gold · debt · gamble[[w,fx]] · wager · critter{kind,n,where} · raiseAll{max} · settle{pct} · summonBuff{dmg,sec}
  const NEW_CARDS = [
    ['hm_heave', '掀石', 'hammer', 'rockfall', 'skill', 1, 1, { critter: { kind: 'rock', n: 1, where: 'self' }, shield: 4 }, { shield: 8 }, '在你坑前掀出 1 块碎石，+4 灯罩（+：8）'],
    ['hm_slide', '山崩', 'hammer', 'rockfall', 'skill', 2, 2, { critter: { kind: 'rock', n: 2, where: 'front' }, slow: { pct: 0.4, sec: 3 } }, { cost: 1 }, '前方落下 2 块碎石，全场敌人减速 40% 3 秒'],
    ['hm_meteor', '陨岩', 'hammer', 'rockfall', 'attack', 3, 2, { load: { dmg: 1.0, aoe: { r: 90, pct: 0.5, crack: 1 } } }, { load: { dmg: 1.4, aoe: { r: 110, pct: 0.5, crack: 1 } } }, '下一甩 +100%，命中后 90 范围 50% 溅射并挂裂纹'],
    ['sc_angle', '折射', 'scout', 'ricochet', 'attack', 1, 0, { load: { dmg: 0.2, pierce: 1 }, directAim: 2 }, { load: { dmg: 0.4, pierce: 1 }, directAim: 3 }, '下一甩 +20% 并穿透 1 个；2 秒直线瞄准'],
    ['sc_chainshot', '连环弹', 'scout', 'ricochet', 'attack', 2, 1, { load: { dmg: 0.2, bounce: 2 } }, { load: { dmg: 0.3, bounce: 3 } }, '下一甩 +20%，额外弹射 2 次（+：3 次）'],
    ['sc_volley', '万箭', 'scout', 'ricochet', 'attack', 3, 2, { load: { split: { n: 3, pct: 0.5 }, pierce: 1 } }, { cost: 1 }, '下一甩命中后裂成 3 块并全部穿透 1 个'],
    ['kp_kindle', '点魂', 'keeper', 'soul', 'skill', 1, 1, { summon: { kind: 'wisp', n: 1 } }, { summon: { kind: 'wisp', n: 1 }, shield: 6 }, '召出 1 只萤灵（绕你飞、电最近的敌人）'],
    ['kp_rally', '群魂', 'keeper', 'soul', 'skill', 2, 1, { summonBuff: { dmg: 0.6, haste: 0.5, sec: 6 }, teamShield: 4 }, { cost: 0 }, '所有魂仆 6 秒内伤害 +60%、攻速 +50%；全队 +4 灯罩'],
    ['kp_tide', '唤骨潮', 'keeper', 'soul', 'skill', 3, 2, { raiseAll: { max: 3 } }, { raiseAll: { max: 5 } }, '消耗。把场上最多 3 个骷髅/骨堆直接唤成骸工（不用钩回来）', { exhaust: true }],
    ['lg_loan', '借据', 'ledger', 'credit', 'skill', 1, 0, { gold: 40, debt: 50 }, { gold: 55, debt: 60 }, '立刻拿 40 金，记 50 债务'],
    ['lg_pawn', '抵押甩', 'ledger', 'credit', 'attack', 2, 1, { load: { dmg: 1.0 }, debt: 25 }, { load: { dmg: 1.4 }, debt: 25 }, '下一甩 +100%，记 25 债务'],
    ['lg_settle', '清算', 'ledger', 'credit', 'skill', 3, 2, { settle: { pct: 0.3 } }, { settle: { pct: 0.45 } }, '消耗。用金币还清债务，还了多少，全场敌人就受到其中 30% 的伤害', { exhaust: true }],
    ['n_scratch', '刮刮乐', 'any', 'neutral', 'skill', 1, 1, { gamble: [[60, { gold: 5 }], [30, { gold: 30 }], [9, { gold: 80 }], [1, { gold: 500 }]] }, { cost: 0 }, '60% 得 5 金 / 30% 得 30 金 / 9% 得 80 金 / 1% 得 500 金'],
    ['n_wager', '押注', 'any', 'neutral', 'skill', 2, 0, { wager: { pct: 0.3, win: 2 } }, { wager: { pct: 0.3, win: 2.5 } }, '消耗。押上 30% 金币：本房间一次都没掉灯油就拿回 2 倍，否则输掉', { exhaust: true }],
  ];
  // 锻造后的完整卡面（同 v3 的 UP_TEXT）；只改费用的照抄原句
  const UP_TEXT = {
    hm_heave: '在你坑前掀出 1 块碎石，+8 灯罩',
    hm_slide: '前方落下 2 块碎石，全场敌人减速 40% 3 秒',
    hm_meteor: '下一甩 +140%，命中后 110 范围 50% 溅射并挂裂纹',
    sc_angle: '下一甩 +40% 并穿透 1 个；3 秒直线瞄准',
    sc_chainshot: '下一甩 +30%，额外弹射 3 次',
    sc_volley: '下一甩命中后裂成 3 块并全部穿透 1 个',
    kp_kindle: '召出 1 只萤灵（绕你飞、电最近的敌人），+6 灯罩',
    kp_rally: '所有魂仆 6 秒内伤害 +60%、攻速 +50%；全队 +4 灯罩',
    kp_tide: '消耗。把场上最多 5 个骷髅/骨堆直接唤成骸工（不用钩回来）',
    lg_loan: '立刻拿 55 金，记 60 债务',
    lg_pawn: '下一甩 +140%，记 25 债务',
    lg_settle: '消耗。用金币还清债务，还了多少，全场敌人就受到其中 45% 的伤害',
    n_scratch: '60% 得 5 金 / 30% 得 30 金 / 9% 得 80 金 / 1% 得 500 金',
    n_wager: '消耗。押上 30% 金币：本房间一次都没掉灯油就拿回 2.5 倍，否则输掉',
  };

  // ---------------------------------------------------------------- 装备
  // G(id, 名, 流派, 阶, 形态, 数据, 说明)
  //   形态 P=被动：mods（v3 itemMods 键 + 下列 v4 键）+ on 触发；A=主动：card（v3 牌 id，打进卡组）
  //   on 触发：{ ev, when?, every?, chance?, icd?, fx:[{type,value}] }
  //     ev：roomStart / roomClear / reel / fling / hit / kill / interrupt / detonate / oilLost / shieldBreak / play / roll / summonDie / timer(every 秒)
  //     when：size / kind('ore'|'slag'|'junk'|'critter') / id / colored / targetKind / burning / rooted / oilBelow / hasDebt / bounce
  //   v4 新 mods 键（由本模块的 composeThrow/throwDamage 或游戏读）见设计文档 §4
  const GEAR = {};
  const G = (id, name, fac, tier, kind, data, text) => {
    const f = FACTIONS[fac];
    GEAR[id] = { id, name, faction: fac, char: f.char, tier, kind, text, mods: {}, on: [], ...data };
  };
  const on = (ev, fx, extra = {}) => ({ ev, fx: Array.isArray(fx) ? fx : [fx], ...extra });
  const E = (type, value) => ({ type, value });

  // ===== 重锤 · 破城（裂纹、大矿、打精英）
  G('si_wedge', '破岩楔', 'siege', 1, 'P', { mods: { crack: 1 } }, '甩出的矿命中挂 1 层裂纹。');
  G('si_rope', '粗麻绳', 'siege', 1, 'P', { mods: { reelPct: 0.1 }, on: [on('reel', E('energy', 0.25), { when: { size: 'large' } })] }, '收钩 +10%；拉回大矿额外 +0.25 矿能。');
  G('si_maul', '钝头锤', 'siege', 1, 'P', { mods: { dmgPct: 0.15 } }, '直击 +15%。');
  G('si_quake', '撼岩', 'siege', 1, 'A', { card: 'h_quake' }, '主动：下一甩挂裂纹。');
  G('si_splash', '裂纹扩散器', 'siege', 2, 'P', { mods: { crackSplash: 1 } }, '甩出大矿命中时，向周围溅 1 层裂纹。');
  G('si_ram', '攻城锤头', 'siege', 2, 'P', { mods: { eliteDmgPct: 0.25 } }, '对精英和 Boss 直击 +25%。');
  G('si_boots', '震地靴', 'siege', 2, 'P', { on: [on('reel', E('slow', { pct: 0.3, sec: 1.5 }), { when: { size: 'large' }, icd: 6 })] }, '拉回大矿时震地：全场敌人减速 30% 1.5 秒（6 秒一次）。');
  G('si_breaker', '破甲锤', 'siege', 2, 'A', { card: 'h_breaker' }, '主动：下一甩重击并打断。');
  G('si_frame', '承重骨架', 'siege', 3, 'P', { mods: { largeAsMedium: 1 } }, '大矿按中矿速度拉回。');
  G('si_drill', '碎城钻', 'siege', 3, 'P', { mods: { pierce: 1, crack: 1 } }, '甩出的矿穿透 1 个敌人，并多挂 1 层裂纹。');
  G('si_rift', '地裂', 'siege', 3, 'A', { card: 'h_rift' }, '主动：消耗裂纹打出破上限的一击。');
  G('si_cap', '撼地神锤', 'siege', 4, 'P', { mods: { mult: 1.25, crackMaxAdd: 5 }, on: [on('fling', E('crackAll', 1), { when: { size: 'large' }, chance: 0.3 })] }, '终阶：直击 ×1.25；裂纹上限 +5；甩出大矿 30% 机率震裂全场（全体 +1 裂纹）。');

  // ===== 重锤 · 血契（付灯油、灼痕）
  G('bl_hook', '灼铁钩头', 'blood', 1, 'P', { mods: { burn: 3 } }, '甩出的矿命中挂 3 层灼痕。');
  G('bl_vial', '血油瓶', 'blood', 1, 'P', { on: [on('oilLost', E('energy', 0.25), { icd: 1 })] }, '失去灯油时 +0.25 矿能（每秒最多一次）。');
  G('bl_glove', '焦皮手套', 'blood', 1, 'P', { mods: { dmgTaken: -0.08, burnThorns: 3 } }, '受到伤害 -8%；被近战打到时给对方挂 3 层灼痕。');
  G('bl_cinder', '炭渣', 'blood', 1, 'A', { card: 'h_cinder' }, '主动：下一甩挂大量灼痕。');
  G('bl_urn', '余烬罐', 'blood', 2, 'P', { mods: { burnTransfer: 1 } }, '带灼痕的敌人死亡时，层数转给最近的敌人。');
  G('bl_boil', '沸血', 'blood', 2, 'P', { mods: { lowOilDmg: 0.3 } }, '灯油低于一半时直击 +30%。');
  G('bl_vent', '熔渣喷口', 'blood', 2, 'P', { on: [on('kill', E('burnAll', 2), { when: { burning: true } })] }, '击杀带灼痕的敌人时，所有带灼痕的敌人 +2 层。');
  G('bl_embers', '余火', 'blood', 2, 'A', { card: 'h_embers' }, '主动：给带灼痕的敌人加层并护身。');
  G('bl_eternal', '不灭余烬', 'blood', 3, 'P', { mods: { burnFixedDecay: 1, burn: 2 } }, '灼痕每跳只减 1 层；甩出的矿 +2 灼痕。');
  G('bl_charm', '血契护符', 'blood', 3, 'P', { on: [on('play', [E('energy', 0.5), E('shield', 4)], { when: { oilCost: true } })] }, '打出付灯油的主动时返还 0.5 矿能并 +4 灯罩。');
  G('bl_scorch', '焦土', 'blood', 3, 'A', { card: 'h_scorch' }, '主动：付灯油点燃全场。');
  G('bl_cap', '熔心之锤', 'blood', 4, 'P', { mods: { burnFloor: 5, burnDmgMult: 0.5 }, on: [on('oilLost', E('addLoad', { dmg: 0.3 }), { every: 2 })] }, '终阶：你点燃的敌人灼痕不低于 5 层；灼痕伤害 +50%；每失去 2 次灯油，下一甩 +30%。');

  // ===== 重锤 · 落石（新：把杂物、矿渣当重弹）
  G('rf_sack', '碎石袋', 'rockfall', 1, 'P', { mods: { junkDmg: 0.5 } }, '甩出的杂物（碎石、骨头、骷髅…）伤害 +50%。');
  G('rf_shoulder', '搬山肩', 'rockfall', 1, 'P', { mods: { junkReel: 0.4 } }, '拉回杂物、小动物和矿渣快 40%。');
  G('rf_mason', '石匠锤', 'rockfall', 1, 'P', { on: [on('reel', E('energy', 0.25), { when: { kind: ['junk', 'slag'] } })] }, '拉回杂物或矿渣额外 +0.25 矿能。');
  G('rf_heave', '掀石', 'rockfall', 1, 'A', { card: 'hm_heave' }, '主动：坑前掀出一块碎石当弹药。');
  G('rf_hail', '落石阵', 'rockfall', 2, 'P', { on: [on('fling', E('dmgNearest', { dmg: 10, n: 1 }), { when: { kind: ['junk', 'slag'] }, chance: 0.35 })] }, '甩出杂物或矿渣时 35% 机率再掉一块碎石砸最近的敌人（10 伤害）。');
  G('rf_weight', '压舱石', 'rockfall', 2, 'P', { mods: { junkAsLarge: 1 } }, '杂物和矿渣按大矿算伤害。');
  G('rf_armor', '碎屑护甲', 'rockfall', 2, 'P', { on: [on('reel', E('shield', 5), { when: { kind: 'junk' } })] }, '拉回杂物 +5 灯罩。');
  G('rf_slide', '山崩', 'rockfall', 2, 'A', { card: 'hm_slide' }, '主动：落石当弹药并减速全场。');
  G('rf_catapult', '投石机', 'rockfall', 3, 'P', { mods: { junkSplit: 2 } }, '甩出的杂物命中后裂成 2 块碎石（各 50%）。');
  G('rf_heart', '巨岩之心', 'rockfall', 3, 'P', { on: [on('roomStart', E('critter', { kind: 'rock', n: 2, where: 'self' }))] }, '每个房间开局在你坑前多 2 块碎石。');
  G('rf_meteor', '陨岩', 'rockfall', 3, 'A', { card: 'hm_meteor' }, '主动：下一甩大范围溅射。');
  G('rf_cap', '移山者', 'rockfall', 4, 'P', { mods: { junkAsLarge: 1, junkDmg: 0.5, junkNoCd: 1 }, on: [on('reel', E('addLoad', { mult: 2 }), { when: { kind: 'junk' }, every: 3 })] }, '终阶：杂物按大矿算且伤害 +50%；甩杂物不进冷却；每拉回 3 个杂物，下一甩 ×2。');

  // ===== 猎脉 · 狼群（连击、多甩、小矿）
  G('pk_light', '轻钩头', 'pack', 1, 'P', { mods: { smallDmgPct: 0.3 } }, '甩出小矿伤害 +30%。');
  G('pk_wrist', '连钩护腕', 'pack', 1, 'P', { on: [on('fling', E('combo', 1))] }, '每次甩出 +1 连击。');
  G('pk_twin', '双股钩索', 'pack', 1, 'P', { mods: { twin: 0.25 } }, '每次甩出 25% 机率多射一块幻影矿（50% 伤害）。');
  G('pk_quick', '疾钩', 'pack', 1, 'A', { card: 's_quick' }, '主动：短时间出钩收钩加速。');
  G('pk_fang', '狼牙', 'pack', 2, 'P', { mods: { comboDmgPct: 0.02 } }, '每层连击直击 +2%（最多 +40%）。');
  G('pk_beat', '猎群节拍', 'pack', 2, 'P', { on: [on('fling', E('energy', 0.5), { every: 4 })] }, '每甩出 4 次 +0.5 矿能。');
  G('pk_whip', '碎矿鞭', 'pack', 2, 'P', { mods: { split: 1 } }, '甩出的矿命中后裂成 2 块碎矿（各 50%）。');
  G('pk_wolves', '群狼', 'pack', 2, 'A', { card: 's_wolves' }, '主动：下一甩裂成多块。');
  G('pk_thousand', '千钩手套', 'pack', 3, 'P', { mods: { flingCdMult: 0.7, every5Ghost: 0.5 } }, '甩出冷却 -30%；每第 5 甩多一块幻影矿。');
  G('pk_alphaFang', '头狼牙', 'pack', 3, 'P', { on: [on('kill', E('addLoad', { dmg: 0.3 }))] }, '每次击杀，下一甩 +30%。');
  G('pk_alpha', '狼王', 'pack', 3, 'A', { card: 's_alpha' }, '主动：按连击放大下一甩。');
  G('pk_cap', '狼王之环', 'pack', 4, 'P', { mods: { twin: 0.35, smallAsMedium: 1, comboKeep: 1 } }, '终阶：幻影 +35%；小矿按中矿算伤害；受伤不断连击。');

  // ===== 猎脉 · 截击（打断、电链）
  G('sn_wire', '导电铜丝', 'snipe', 1, 'P', { mods: { chain: 1 } }, '命中后电到旁边 1 个敌人（50%）。');
  G('sn_whistle', '哨笛', 'snipe', 1, 'P', { mods: { interruptCdReduce: 0.2 }, on: [on('interrupt', E('shield', 3))] }, '打断冷却 -20%；每次打断 +3 灯罩。');
  G('sn_scope', '瞄具', 'snipe', 1, 'P', { mods: { rangePct: 0.2, dmgPct: 0.1 } }, '射程 +20%，直击 +10%。');
  G('sn_cut', '截流', 'snipe', 1, 'A', { card: 's_cut' }, '主动：立刻打断最近的蓄力。');
  G('sn_cell', '蓄电池', 'snipe', 2, 'P', { mods: { chargeMaxAdd: 2 }, on: [on('interrupt', E('energy', 0.25))] }, '电荷上限 +2；每次打断再 +0.25 矿能。');
  G('sn_magnet', '磁石钩头', 'snipe', 2, 'P', { mods: { homing: 0.5 } }, '甩出的矿会拐弯追最近的敌人。');
  G('sn_coat', '静电衣', 'snipe', 2, 'P', { mods: { autoZap: 6 } }, '≥3 电荷时每 1.5 秒自动电最近的敌人 6 点。');
  G('sn_thunder', '雷鸣', 'snipe', 2, 'A', { card: 's_thunder' }, '主动：下一甩连锁闪电并打断。');
  G('sn_reso', '雷爆共振器', 'snipe', 3, 'P', { mods: { detonateChain: 1, chargeOnDetonate: 1 } }, '引信引爆时放出连锁闪电，并给敌人 +1 电荷。');
  G('sn_hawk', '鹰眼', 'snipe', 3, 'P', { mods: { windupDmgPct: 0.5 } }, '对正在蓄力的敌人直击 +50%。');
  G('sn_storm', '雷暴', 'snipe', 3, 'A', { card: 's_storm' }, '主动：打断全场并放电。');
  G('sn_cap', '深渊之眼', 'snipe', 4, 'P', { mods: { mult: 1.3, homing: 1 }, on: [on('interrupt', E('dmgNearest', { dmg: 15, n: 2 }))] }, '终阶：直击 ×1.3，强力追踪；每次打断电最近 2 个敌人各 15 点。');

  // ===== 猎脉 · 弹射（新：弹射、穿透、回旋）
  G('rc_spring', '弹力索', 'ricochet', 1, 'P', { mods: { bounce: 1 } }, '命中后弹向最近的另一个敌人 1 次（60%）。');
  G('rc_plate', '反弹护板', 'ricochet', 1, 'P', { mods: { bouncePct: 0.2 } }, '弹射伤害 +20%。');
  G('rc_bit', '穿甲钻头', 'ricochet', 1, 'P', { mods: { pierce: 1 } }, '甩出的矿穿透 1 个敌人（穿透后 80%）。');
  G('rc_angle', '折射', 'ricochet', 1, 'A', { card: 'sc_angle' }, '主动：瞄准并穿透。');
  G('rc_return', '回旋索', 'ricochet', 2, 'P', { mods: { returnOre: 1 } }, '甩出的矿第一次命中后飞回你手里，可以再甩一次。');
  G('rc_pong', '乒乓钩', 'ricochet', 2, 'P', { on: [on('hit', E('energy', 0.25), { when: { bounce: true }, icd: 0.5 })] }, '每次弹射命中 +0.25 矿能（0.5 秒一次）。');
  G('rc_boomer', '回力镖', 'ricochet', 2, 'P', { mods: { bounceRamp: 0.15 } }, '每弹一次，后面的伤害 +15%。');
  G('rc_chainshot', '连环弹', 'ricochet', 2, 'A', { card: 'sc_chainshot' }, '主动：下一甩多弹几次。');
  G('rc_echo', '裂空双叉', 'ricochet', 3, 'P', { mods: { echo: 0.35 } }, '每次甩出 35% 机率 0.3 秒后同路线再甩一次复制品。');
  G('rc_prism', '棱镜钩', 'ricochet', 3, 'P', { mods: { bounce: 1, pierce: 1 } }, '弹射 +1，穿透 +1。');
  G('rc_volley', '万箭', 'ricochet', 3, 'A', { card: 'sc_volley' }, '主动：裂成 3 块并穿透。');
  G('rc_cap', '无尽回廊', 'ricochet', 4, 'P', { mods: { bounce: 2, bounceNoDecay: 1, returnOre: 1 } }, '终阶：弹射 +2，弹射不衰减；最后一次弹射后矿飞回你手里。');

  // ===== 炉心 · 圣所（灯罩、护队）
  G('sa_shade', '厚灯罩', 'sanct', 1, 'P', { mods: { shieldMaxAdd: 10 }, on: [on('roomStart', E('shield', 8))] }, '灯罩上限 +10；每个房间开局 +8 灯罩。');
  G('sa_warm', '暖灯芯', 'sanct', 1, 'P', { on: [on('timer', E('shield', 2), { every: 6 })] }, '每 6 秒 +2 灯罩。');
  G('sa_helmet', '防爆矿盔', 'sanct', 1, 'P', { mods: { dmgTaken: -0.1 } }, '受到伤害 -10%。');
  G('sa_warmth', '暖光', 'sanct', 1, 'A', { card: 'k_warm' }, '主动：全队 +灯罩。');
  G('sa_share', '共明灯芯', 'sanct', 2, 'P', { on: [on('shieldBreak', E('teamShield', 6), { icd: 4 })] }, '你的灯罩被打碎时，全队 +6 灯罩（4 秒一次）。');
  G('sa_recoil', '灯罩反冲', 'sanct', 2, 'P', { mods: { shieldDmg: 0.006 } }, '每有 1 点灯罩，直击 +0.6%。');
  G('sa_kit', '急救包', 'sanct', 2, 'P', { on: [on('roomClear', E('teamOil', 6))] }, '清完房间全队 +6 灯油。');
  G('sa_shared', '共明', 'sanct', 2, 'A', { card: 'k_shared' }, '主动：本场灯罩分给队友。');
  G('sa_lamp', '永燃灯', 'sanct', 3, 'P', { mods: { shieldRegen: 3 } }, '每 3 秒 +3 灯罩。');
  G('sa_pulse', '护灯脉冲', 'sanct', 3, 'P', { mods: { shieldBreakPulse: 1 } }, '灯罩破碎时打断周围所有蓄力，并给最近队友 +8 灯罩。');
  G('sa_eternal', '长明', 'sanct', 3, 'A', { card: 'k_eternal' }, '主动：本场定时灯罩并按灯罩增伤。');
  G('sa_cap', '长明守灯', 'sanct', 4, 'P', { mods: { shieldMaxAdd: 30, shieldDmg: 0.004 }, on: [on('roomStart', E('teamShield', 12))] }, '终阶：灯罩上限 +30；每有 1 点灯罩直击再 +0.4%；房间开局全队 +12 灯罩。');

  // ===== 炉心 · 锚定（定身、减速、控场增伤）
  G('an_frost', '冰晶涂层', 'anchor', 1, 'P', { mods: { freeze: 1 } }, '命中让敌人减速 40% 2 秒。');
  G('an_chain', '沉锚链', 'anchor', 1, 'P', { mods: { ccDmgPct: 0.2 } }, '对被定身或减速的敌人直击 +20%。');
  G('an_bell', '警戒铃', 'anchor', 1, 'P', { on: [on('roomStart', E('guard', 1))] }, '每个房间开局自带 1 次「警戒」：第一次瞄准你的蓄力自动被打断。');
  G('an_sink', '沉锚', 'anchor', 1, 'A', { card: 'k_sink' }, '主动：全场减速。');
  G('an_choke', '锁喉', 'anchor', 2, 'P', { on: [on('interrupt', E('slow', { pct: 0.2, sec: 2 }), { icd: 3 })] }, '打断时全场敌人减速 20% 2 秒（3 秒一次）。');
  G('an_heavy', '重锚', 'anchor', 2, 'P', { mods: { rootAdd: 0.5 } }, '你造成的定身时间 +0.5 秒。');
  G('an_lens', '破绽镜', 'anchor', 2, 'P', { mods: { ccDmgPct: 0.25 } }, '对被控敌人直击再 +25%。');
  G('an_stake', '钉桩', 'anchor', 2, 'A', { card: 'k_stake' }, '主动：下一甩定身并挂裂纹。');
  G('an_sea', '定海桩', 'anchor', 3, 'P', { on: [on('kill', E('root', { sec: 1, target: 'all' }), { when: { rooted: true }, icd: 8 })] }, '击杀被定身的敌人时，全场定身 1 秒（8 秒一次）。');
  G('an_well', '重力锚', 'anchor', 3, 'P', { on: [on('timer', E('root', { sec: 1.5, target: 'threat' }), { every: 10 })] }, '每 10 秒自动定住最危险的敌人 1.5 秒。');
  G('an_chains', '锁链', 'anchor', 3, 'A', { card: 'k_chains' }, '主动：全场定身。');
  G('an_cap', '千钧锚', 'anchor', 4, 'P', { mods: { ccDmgPct: 0.6, rootAdd: 1, ccCrack: 1 } }, '终阶：对被控敌人直击 +60%；定身 +1 秒；打中被控敌人每次 +1 裂纹。');

  // ===== 炉心 · 引魂（新：召唤流，把骷髅、骨堆、小动物变成魂仆）
  G('so_lamp', '引魂灯', 'soul', 1, 'P', { mods: { summonCap: 1 }, on: [on('reel', E('summon', { kind: 'skeleton', n: 1 }), { when: { id: 'skull' } })] }, '钩回骷髅时把它唤成 1 个骸工（会走去打最近的怪）；魂仆上限 +1。');
  G('so_lure', '诱虫灯', 'soul', 1, 'P', { mods: { critterLure: 2 }, on: [on('reel', E('shield', 4), { when: { kind: 'critter' } })] }, '你这一侧每个房间多 2 只小动物；钩回小动物 +4 灯罩。');
  G('so_bag', '拾骨袋', 'soul', 1, 'P', { on: [on('reel', E('summon', { kind: 'skeleton', n: 1 }), { when: { id: 'bones' }, every: 2 })] }, '每钩回 2 堆骨头拼出 1 个骸工。');
  G('so_kindle', '点魂', 'soul', 1, 'A', { card: 'kp_kindle' }, '主动：召出萤灵。');
  G('so_mole', '鼹语哨', 'soul', 2, 'P', { on: [on('reel', E('summon', { kind: 'digger', n: 1 }), { when: { id: ['mole', 'gemMole', 'beetle'] } })] }, '钩回鼹鼠或甲虫时收它当鼹仆：每 7 秒给你坑前挖出一块小矿。');
  G('so_fire', '魂火', 'soul', 2, 'P', { mods: { summonDmg: 0.3 } }, '魂仆伤害 +30%。');
  G('so_bone', '骨甲', 'soul', 2, 'P', { mods: { summonHp: 0.5 }, on: [on('summonDie', E('shield', 6))] }, '魂仆生命 +50%；每有一个魂仆倒下你 +6 灯罩。');
  G('so_rally', '群魂', 'soul', 2, 'A', { card: 'kp_rally' }, '主动：魂仆狂热。');
  G('so_crown', '萤灵冠', 'soul', 3, 'P', { on: [on('reel', E('summon', { kind: 'wisp', n: 1 }), { when: { id: ['glowbug', 'lantern'] } }), on('reel', E('summon', { kind: 'crab', n: 1 }), { when: { id: 'crab' } })] }, '钩回萤虫或旧矿灯唤出萤灵，钩回穴蟹收为蟹卫（替你挡近战）。');
  G('so_chant', '亡者号子', 'soul', 3, 'P', { mods: { summonCap: 2, perSummonDmg: 0.04 } }, '魂仆上限 +2；每有一个魂仆在场，你直击 +4%（最多 +40%）。');
  G('so_tide', '唤骨潮', 'soul', 3, 'A', { card: 'kp_tide' }, '主动：隔空唤起场上的骷髅。');
  G('so_cap', '守灯人之魂', 'soul', 4, 'P', { mods: { summonCap: 2, summonStatus: 0.5, summonRevive: 0.3 }, on: [on('roomStart', [E('summon', { kind: 'skeleton', n: 1 }), E('summon', { kind: 'wisp', n: 1 })])] }, '终阶：魂仆上限 +2；魂仆攻击带上你甩矿状态的一半；倒下 30% 机率复活；每个房间开局自带 1 个骸工和 1 只萤灵。');

  // ===== 账本 · 拍卖（标价、金币越多越疼）
  G('au_tag', '估价签', 'auction', 1, 'P', { mods: { price: 1 } }, '甩出的矿命中挂 1 层标价。');
  G('au_lens', '鉴定放大镜', 'auction', 1, 'P', { mods: { goldPct: 0.15 } }, '卖矿金币 +15%。');
  G('au_purse', '沉钱袋', 'auction', 1, 'P', { mods: { dmgPer100Gold: 0.05 } }, '每持有 100 金，直击 +5%（最多 +40%）。');
  G('au_bid', '抬价', 'auction', 1, 'A', { card: 'l_bid' }, '主动：按金币放大下一甩。');
  G('au_interest', '利滚利', 'auction', 2, 'P', { on: [on('kill', E('gold', 4))] }, '每次击杀 +4 金。');
  G('au_finger', '点金指', 'auction', 2, 'P', { mods: { goldRefund: 0.3 } }, '甩出的彩矿保留 30% 售价成金币。');
  G('au_ticket', '包场券', 'auction', 2, 'P', { on: [on('reel', [E('energy', 0.5), E('gold', 6)], { when: { colored: true } })] }, '拉回彩矿额外 +0.5 矿能、+6 金。');
  G('au_gavel', '拍卖锤', 'auction', 2, 'A', { card: 'l_gavel' }, '主动：按金币倍增并破上限。');
  G('au_midas', '点金熔爪', 'auction', 3, 'P', { mods: { midas: 1 } }, '甩出的彩矿不消失：命中后变成同等售价的金币落进你坑里。');
  G('au_abacus', '金算盘', 'auction', 3, 'P', { mods: { dmgPer100Gold: 0.08 } }, '每持有 100 金，直击再 +8%（合计最多 +40%）。');
  G('au_buyout', '包场', 'auction', 3, 'A', { card: 'l_buyout' }, '主动：本场彩矿给矿能和金币。');
  G('au_cap', '拍卖之王', 'auction', 4, 'P', { mods: { priceMaxAdd: 5, priceGoldMult: 1 }, on: [on('roomStart', E('energy', 1), { when: { goldAbove: 300 } })] }, '终阶：标价上限 +5；带标价的敌人死亡掉的金币翻倍；持有 300 金以上时房间开局 +1 矿能。');

  // ===== 账本 · 调度（矿渣、引信、炸药）
  G('su_fuse', '引信绳', 'supply', 1, 'P', { mods: { fuse: 1 } }, '甩出的矿命中挂 1 层引信。');
  G('su_cart', '矿渣车', 'supply', 1, 'P', { on: [on('roomStart', E('spawn', { kind: 'slag', n: 1, where: 'self' }))] }, '每个房间开局在你坑前多 1 块矿渣。');
  G('su_slip', '快递单', 'supply', 1, 'P', { on: [on('reel', E('energy', 0.25), { when: { kind: 'slag' } })] }, '拉回矿渣额外 +0.25 矿能。');
  G('su_slag', '补渣', 'supply', 1, 'A', { card: 'l_slag' }, '主动：补一块矿渣并护身。');
  G('su_core', '雷管内芯', 'supply', 2, 'P', { mods: { burst: 1 } }, '命中时爆开：半径 60 内 40% 伤害。');
  G('su_spread', '连环雷线', 'supply', 2, 'P', { mods: { detonateSpread: 1 } }, '引爆时给周围敌人各挂 1 层引信。');
  G('su_radius', '加长药包', 'supply', 2, 'P', { mods: { fuseRadiusAdd: 0.5 } }, '引信引爆半径 +50%。');
  G('su_order', '爆破订单', 'supply', 2, 'A', { card: 'l_order' }, '主动：前方投放一块大炸药矿。');
  G('su_table', '总调度表', 'supply', 3, 'P', { on: [on('timer', E('spawn', { kind: 'slag', n: 1, where: 'neediest' }), { every: 8 })] }, '每 8 秒给最需要的队友补 1 块矿渣。');
  G('su_reso', '爆炸共振', 'supply', 3, 'P', { mods: { detonateChain: 1 } }, '引信引爆时放出连锁闪电。');
  G('su_carpet', '地毯式爆破', 'supply', 3, 'A', { card: 'l_carpet' }, '主动：全场挂引信。');
  G('su_cap', '调度中心', 'supply', 4, 'P', { mods: { slagDmgPct: 0.6, slagFuse: 2 }, on: [on('detonate', E('energy', 0.25))] }, '终阶：甩出的矿渣伤害 +60% 并挂 2 层引信；每次引爆 +0.25 矿能。');

  // ===== 账本 · 信贷（新：借钱打架，债越多越狠）
  G('cr_loan', '借据', 'credit', 1, 'A', { card: 'lg_loan' }, '主动：先拿钱，后还债。');
  G('cr_ledger', '高利贷账簿', 'credit', 1, 'P', { mods: { debtDmg: 0.01 } }, '每欠 10 金债务，直击 +1%（最多 +50%）。');
  G('cr_install', '分期付款', 'credit', 1, 'P', { mods: { shopDiscount: 0.1, debtInterest: -0.03 } }, '商店 -10%；债务利息 -3%。');
  G('cr_collector', '讨债钩', 'credit', 1, 'P', { on: [on('kill', E('debt', -5))] }, '每次击杀，债务 -5（不用花钱）。');
  G('cr_mortgage', '抵押契', 'credit', 2, 'P', { on: [on('roomStart', E('energy', 1), { when: { hasDebt: true } })] }, '身上有债时，每个房间开局 +1 矿能。');
  G('cr_deposit', '定存单', 'credit', 2, 'P', { on: [on('roomClear', E('interest', { pct: 0.06, max: 30 }))] }, '清完房间按当前金币的 6% 给利息（最多 30）。');
  G('cr_card', '信用额度', 'credit', 2, 'P', { mods: { creditLimit: 100 } }, '商店里可以透支到 -100 金（透支部分记成债务）。');
  G('cr_pawn', '抵押甩', 'credit', 2, 'A', { card: 'lg_pawn' }, '主动：记债换一记重甩。');
  G('cr_writeoff', '坏账核销', 'credit', 3, 'P', { mods: { debtForgive: 0.5 } }, '每打完一个 Boss，债务减半。');
  G('cr_lever', '杠杆', 'credit', 3, 'P', { mods: { debtMult: 1 } }, '债务每 100，直击再 ×1.1（最多 ×1.4）。');
  G('cr_settle', '清算', 'credit', 3, 'A', { card: 'lg_settle' }, '主动：还债同时炸全场。');
  G('cr_cap', '大到不能倒', 'credit', 4, 'P', { mods: { debtInterest: -1, debtDmgCap: 0.5, bailout: 1 } }, '终阶：债务不再涨利息；债务增伤上限 +50%；灯油见底时若债务 ≥100，立刻 +30 灯油并再记 100 债务（每个房间一次）。');

  // ===== 无色 · 赌博（以小博大）
  G('n_dice', '灌铅骰子', 'neutral', 1, 'P', { gamble: true, on: [on('roomStart', E('gamble', [[1, { oil: -5 }], [4, {}], [1, { energy: 2, addLoad: { mult: 2 } }]]))] }, '每个房间开局掷骰：1 点掉 5 灯油，6 点 +2 矿能且下一甩 ×2。');
  G('n_scratch', '刮刮乐', 'neutral', 1, 'A', { gamble: true, card: 'n_scratch' }, '主动：花 1 矿能刮一张。');
  G('n_double', '双或零', 'neutral', 1, 'P', { gamble: true, mods: { firstOreGamble: 1 } }, '每个房间第一块收回的矿：50% 售价 ×2，50% 一文不值。');
  G('n_roulette', '轮盘钩', 'neutral', 2, 'P', { gamble: true, on: [on('fling', E('gamble', [[1, { addLoad: { mult: 3 } }], [1, { addLoad: { mult: 0.3 } }]]), { every: 5 })] }, '每第 5 次甩出前转轮盘：50% 这一甩 ×3，50% ×0.3。');
  G('n_allin', '孤注一掷', 'neutral', 2, 'P', { gamble: true, mods: { lowOilDmg: 0.5, lowOilGold: 0.5, lowOilAt: 0.3 } }, '灯油低于 30% 时直击 +50%、卖矿金币 +50%。');
  G('n_wager', '押注', 'neutral', 2, 'A', { gamble: true, card: 'n_wager' }, '主动：押金币赌这间不掉血。');
  G('n_rabbit', '幸运兔脚', 'neutral', 3, 'P', { gamble: true, mods: { luck: 1, rollFree: 1 } }, '彩矿、宝箱和高阶装备出现率提高一档；每个房间第一次重掷免费。');
  G('n_pact', '赌徒契约', 'neutral', 3, 'P', { gamble: true, mods: { rewardGamble: 1 } }, '宝箱和 Boss 奖励 25% 机率变成双份，10% 机率变成空。');
  G('n_golddie', '金色骰子', 'neutral', 4, 'P', { gamble: true, mods: { luckyRolls: 1 } }, '终阶：所有机率效果掷两次取好的那次（含赌博、幻影、回声）。');
  // ===== 无色 · 纯收益
  G('n_piggy', '存钱罐', 'neutral', 1, 'P', { income: true, on: [on('roomClear', E('gold', 6))] }, '清完房间 +6 金。');
  G('n_scav', '拾荒袋', 'neutral', 1, 'P', { income: true, mods: { junkValue: 6 } }, '杂物和小动物每个多卖 6 金。');
  G('n_tooth', '金牙', 'neutral', 1, 'P', { income: true, on: [on('kill', E('gold', 2))] }, '每次击杀 +2 金。');
  G('n_sieve', '碎矿筛', 'neutral', 1, 'P', { income: true, mods: { slagGold: 5 } }, '矿渣也能卖 5 金。');
  G('n_interest', '零钱利息', 'neutral', 2, 'P', { income: true, on: [on('roomClear', E('interest', { pct: 0.05, max: 25 }))] }, '清完房间按当前金币的 5% 给利息（最多 25）。');
  G('n_map', '老矿图', 'neutral', 2, 'P', { income: true, mods: { extraColorOre: 1 } }, '每个房间多刷 1 块彩矿。');
  G('n_recycle', '回收合同', 'neutral', 2, 'P', { income: true, mods: { rollRefundGold: 5 } }, '每次重掷返还 5 金。');
  G('n_dividend', '矿主分红', 'neutral', 3, 'P', { income: true, mods: { shopDiscount: 0.15 }, on: [on('kill', E('gold', 60), { when: { targetKind: 'boss' } })] }, '商店 -15%；击杀 Boss 额外 +60 金。');

  // 基础伪道具（主动格 = 2）和共鸣伪道具：注册进 v3 ITEMS，让 v3 的 itemMods/deckModsFrom/composeThrow 原样认得
  const PSEUDO = { v4_base: { id: 'v4_base', name: '装备架', rarity: 'common', pool: [], tags: [], mods: { handSize: RACK.activeSlots - V3.HAND.size }, text: '主动格 2 个', hidden: true } };
  for (const [fid, f] of Object.entries(FACTIONS)) f.res.forEach((mods, i) => {
    const id = `v4_res_${fid}_${i + 1}`;
    PSEUDO[id] = { id, name: `${f.name}共鸣 ${i ? 'II' : 'I'}`, rarity: 'common', pool: [], tags: [], mods, text: f.resText[i], hidden: true };
  });

  let installed = false;
  function install() {
    if (installed) return MinerBuildV4;
    installed = true;
    for (const [id, name, char, arch, type, tier, cost, fx, up, text, extra] of NEW_CARDS) {
      if (!V3.CARDS[id]) V3.CARDS[id] = { id, name, char, arch, type, rarity: CARD_RARITY[tier], cost, fx, up, text, upText: UP_TEXT[id], tier, v4: true, ...(extra ?? {}) };
    }
    for (const g of Object.values(GEAR)) {
      if (g.kind !== 'P') continue;
      // tags 留空：v3 的「三件变身」不再由 v4 装备触发，改由流派共鸣负责
      V3.ITEMS[g.id] = { id: g.id, name: g.name, rarity: TIER_RARITY[g.tier], pool: ['v4'], tags: [], mods: g.mods, text: g.text, tier: g.tier, faction: g.faction, v4: true };
    }
    Object.assign(V3.ITEMS, PSEUDO);
    return MinerBuildV4;
  }

  // ---------------------------------------------------------------- 小工具
  function makeRng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function shuffle(arr, rng) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  const q4 = n => Math.round(n * 4) / 4;
  const asList = v => (Array.isArray(v) ? v : [v]);
  function energyMaxOf(deck) { return V3.deckModsFrom(deck.items ?? []).energyMax; }
  function gainEnergy(deck, n) { if (deck) deck.energy = Math.max(0, Math.min(energyMaxOf(deck), q4(deck.energy + n))); }
  function weighted(rng, table) {
    const total = table.reduce((a, r) => a + r[0], 0);
    let t = rng() * total;
    for (let k = 0; k < table.length; k++) {
      t -= table[k][0];
      if (t < 0) return k;
    }
    return table.length - 1;
  }

  // ---------------------------------------------------------------- 装备架运行时（纯数据，可直接联机同步）
  // owned：拥有的全部装备 id（被动 + 主动）；主动同时以牌的形式在 deck 里（gainGear 负责）
  function newRack(owned = []) {
    return { owned: [...owned], slots: [], pile: [], banished: [], banishedCards: [], rolls: 0, stage: 0,
      stacks: {}, counters: {}, timers: {}, icd: {}, debt: 0, wager: null, firstOre: true, bailoutUsed: false, debtCursed: false };
  }
  const passivesOf = rack => [...new Set(rack.owned.filter(id => GEAR[id]?.kind === 'P'))];
  function slotCount(rack) {
    const extra = passivesOf(rack).reduce((a, id) => a + (GEAR[id].mods.rackSlots ?? 0), 0);
    return RACK.passiveSlots[Math.max(0, Math.min(2, rack.stage))] + extra;
  }
  function factionCounts(ids) {
    const c = {};
    for (const id of ids) { const g = GEAR[id]; if (!g || g.faction === 'neutral') continue; c[g.faction] = (c[g.faction] ?? 0) + (g.tier === 4 ? 2 : 1); }
    return c;
  }
  // 共鸣只数「格子里」的被动（终阶算 2 件）
  function resonance(rack) {
    if (rack?.v5 && EXT) return EXT.resonance(rack);
    const c = factionCounts(rack.slots.filter(Boolean));
    const out = {};
    for (const [f, n] of Object.entries(c)) { const lv = RESONANCE_NEED.filter(t => n >= t).length; if (lv) out[f] = lv; }
    return out;
  }
  // 交给 v3 的道具 id 列表：deckState.items、composeThrow({items}) 和 refreshStats 都用它
  function equipped(rack) {
    if (rack?.v5 && EXT) return EXT.equipped(rack);
    // 不在 v4 装备表里的旧道具（祭坛交易 dv_* 等）常驻生效、不占格子
    const ids = ['v4_base', ...rack.slots.filter(Boolean), ...rack.owned.filter(id => !GEAR[id] && V3.ITEMS[id])];
    for (const [f, lv] of Object.entries(resonance(rack))) for (let i = 1; i <= lv; i++) ids.push(`v4_res_${f}_${i}`);
    return ids;
  }
  function modsOf(rack) {
    const m = V3.itemMods(equipped(rack));
    for (const [k, n] of Object.entries(rack.stacks)) {
      const def = STACKS[k]; if (!def || !n) continue;
      for (const [mk, v] of Object.entries(def.per)) m[mk] = (m[mk] ?? 0) + v * Math.min(n, def.max);
    }
    return m;
  }
  // v5 扩展：装备变体、关键天赋、共鸣、联动的触发器定义；v5 装备架的 equipped/resonance/prepare/bailout 也交给它
  let EXT = null;
  function setExtension(ext) { EXT = ext ?? null; }
  const gearDef = id => GEAR[id] ?? EXT?.def(id) ?? null;
  const STACKS = {}; // 预留：{ key: { per: { dmgPct: 0.03 }, max: 10 } }（房间内叠层，进房清零）

  function rollCost(rack) {
    const m = modsOf(rack);
    const free = (m.rollFree ?? 0) > rack.rolls;
    return free ? 0 : Math.min(RACK.rollMax, RACK.rollCost + RACK.rollStep * Math.max(0, rack.rolls - (m.rollFree ?? 0)) + (m.rollCostAdd ?? 0));
  }

  const Rack = {
    // 发装备独立于战斗，商店、营火等房间也能使用当房装备。
    prepare(rack, rng, stage = 0) {
      if (rack.v5 && EXT) return EXT.prepare(rack, stage);
      rack.stage = stage; rack.banished = []; rack.banishedCards = []; rack.rolls = 0;
      rack.stacks = {}; rack.counters = {}; rack.timers = {}; rack.icd = {}; rack.wager = null; rack.firstOre = true; rack.bailoutUsed = false;
      const ps = shuffle(passivesOf(rack), rng);
      if (RACK.capstoneFirst) ps.sort((a, b) => (GEAR[b].tier === 4) - (GEAR[a].tier === 4));
      const n = slotCount(rack);
      rack.slots = ps.slice(0, n); rack.pile = ps.slice(n);
      while (rack.slots.length < n) rack.slots.push(null);
    },
    // 房间已经发装备时，沿用同一架装备初始化牌组及房间触发。
    startCombat(rack, deck, rng, { stage = 0, ctx = {}, prepared = false } = {}) {
      if (!prepared) Rack.prepare(rack, rng, stage);
      const out = [];
      if (deck) { deck.items = equipped(rack); out.push(...V3.Deck.startCombat(deck, rng)); }
      out.push(...Rack.emit(rack, deck, 'roomStart', ctx, rng));
      out.push({ type: 'refresh' });
      return out;
    },
    endCombat(rack, deck) { if (deck) V3.Deck.endCombat(deck); rack.banished = []; rack.banishedCards = []; },
    rollCost,
    // 重掷：kind 'passive' 掷掉第 slot 格被动（从剩余被动补上，没有就空着）；'active' 掷掉第 slot 张手牌（本房间不再抽到）
    roll(rack, deck, kind, slot, rng = Math.random, ctx = {}) {
      const cost = rollCost(rack);
      if (!['passive', 'active'].includes(kind) || !Number.isInteger(slot) || slot < 0) return { ok: false, reason: 'empty', cost };
      const refund = modsOf(rack).rollRefundGold;
      if (!deck || deck.energy + 1e-9 < cost) return { ok: false, reason: 'energy', cost };
      let removed, added = null;
      if (kind === 'passive' && rack.v5) return { ok: false, reason: 'empty', cost };
      if (kind === 'passive') {
        removed = rack.slots[slot];
        if (!removed) return { ok: false, reason: 'empty', cost };
        rack.banished.push(removed);
        rack.slots[slot] = rack.pile.length ? rack.pile.splice(Math.floor(rng() * rack.pile.length), 1)[0] : null;
        added = rack.slots[slot];
      } else {
        const c = deck.hand[slot];
        if (!c) return { ok: false, reason: 'empty', cost };
        removed = c.id;
        rack.banishedCards.push(c);
        const handBefore = deck.hand.length;
        for (const zone of ['hand', 'draw', 'discard']) {
          deck[zone] = deck[zone].filter(card => card.id !== removed);
        }
        for (let i = deck.hand.length; i < handBefore; i++) deck.refill.push({ t: V3.HAND.refillDelay });
      }
      deck.energy = q4(deck.energy - cost);
      rack.rolls++;
      deck.items = equipped(rack);
      const out = [{ type: 'roll', value: { kind, removed, added, cost } }];
      if (refund) out.push({ type: 'gold', value: refund });
      out.push(...Rack.emit(rack, deck, 'roll', { kind, ...ctx }, rng));
      if (kind === 'passive') out.push({ type: 'refresh' });
      return { ok: true, cost, removed, added, events: out };
    },
    // 打主动：v3 Deck.play + v4 新字段 + play 触发
    play(rack, deck, slot, ctx = {}, rng = Math.random) {
      const c = deck.hand[slot];
      const res = V3.Deck.play(deck, slot, { ...ctx, rng });
      if (!res.ok) return res;
      const fx = res.card.fx;
      const out = res.fx;
      if (fx.summon) out.push({ type: 'summon', value: { ...fx.summon } });
      if (fx.critter) out.push({ type: 'critter', value: { ...fx.critter } });
      if (fx.gold) out.push({ type: 'gold', value: fx.gold });
      if (fx.debt) out.push(...applyInternal(rack, deck, { type: 'debt', value: fx.debt }, ctx, rng));
      if (fx.summonBuff) out.push({ type: 'summonBuff', value: { ...fx.summonBuff } });
      if (fx.raiseAll) out.push({ type: 'raiseAll', value: { kinds: ['skull', 'bones'], ...fx.raiseAll } });
      if (fx.gamble) out.push(...resolveGamble(rack, deck, fx.gamble, ctx, rng));
      if (fx.wager && !rack.wager) {
        const stake = Math.floor((ctx.gold ?? 0) * fx.wager.pct);
        if (stake > 0) { rack.wager = { stake, win: fx.wager.win, failed: false }; out.push({ type: 'gold', value: -stake, source: 'wager' }); }
      }
      if (fx.settle) {
        const paid = Math.min(Math.max(0, ctx.gold ?? 0), rack.debt);
        rack.debt -= paid;
        if (paid) out.push({ type: 'gold', value: -paid, source: 'settle' }, { type: 'zapAll', value: Math.round(paid * fx.settle.pct) });
        out.push({ type: 'debt', value: rack.debt });
      }
      out.push(...Rack.emit(rack, deck, 'play', { cost: res.card.cost, type: res.card.type, oilCost: !!fx.oilCost, card: c?.id, ...ctx }, rng));
      return res;
    },
    // 每帧：v3 Deck.tick + 定时触发
    tick(rack, deck, dt, rng = Math.random, ctx = {}) {
      const out = deck ? V3.Deck.tick(deck, dt, rng) : [];
      if (rack.v5 && EXT) EXT.tick(rack, dt);
      for (const id of rack.slots) {
        const g = gearDef(id); if (!g) continue;
        g.on.forEach((t, i) => {
          if (t.ev !== 'timer') return;
          const k = `${g.base ?? id}#${i}`;
          rack.timers[k] = (rack.timers[k] ?? 0) + dt;
          if (rack.timers[k] >= t.every) { rack.timers[k] = 0; for (const e of t.fx) out.push(...applyInternal(rack, deck, e, ctx, rng)); }
        });
      }
      for (const k of Object.keys(rack.icd)) if ((rack.icd[k] -= dt) <= 0) delete rack.icd[k];
      return out;
    },
    // 游戏在对应时机调用；返回 v3 事件（交给 applyDeckEvents）+ v4 新事件（见设计文档 §5）
    emit(rack, deck, ev, ctx = {}, rng = Math.random) {
      const out = [];
      if (ev === 'oilLost' && rack.wager) rack.wager.failed = true;
      if (ev === 'roomClear') {
        if (rack.wager) { if (!rack.wager.failed) out.push({ type: 'gold', value: Math.round(rack.wager.stake * rack.wager.win), source: 'wager' }); rack.wager = null; }
        if (rack.debt > 0) {
          const m = modsOf(rack);
          const rate = Math.max(0, DEBT.interest + (m.debtInterest ?? 0));
          if (rate) { rack.debt = Math.ceil(rack.debt * (1 + rate) - 1e-9); out.push({ type: 'debt', value: rack.debt }); }
          if (rack.debt >= DEBT.curseAt && !rack.debtCursed) {
            rack.debtCursed = true;
            out.push({ type: 'addCurse', value: 'x_leak' });
          }
        }
      }
      if (ev === 'kill' && ctx.targetKind === 'boss') {
        const m = modsOf(rack);
        if (m.debtForgive && rack.debt) { rack.debt = Math.floor(rack.debt * (1 - Math.min(1, m.debtForgive))); out.push({ type: 'debt', value: rack.debt }); }
      }
      for (const id of rack.slots) {
        const g = gearDef(id); if (!g) continue;
        (g.on ?? []).forEach((t, i) => {
          if (t.ev !== ev || !matches(t.when, ctx, rack)) return;
          const k = `${g.base ?? id}#${i}`;
          if (t.every) { rack.counters[k] = (rack.counters[k] ?? 0) + 1; if (rack.counters[k] % t.every) return; }
          if (t.icd && rack.icd[k] > 0) return;
          if (t.chance != null && !chanceRoll(rack, t.chance, rng)) return;
          if (t.icd) rack.icd[k] = t.icd;
          for (const e of t.fx) out.push(...applyInternal(rack, deck, e, ctx, rng));
        });
      }
      return out;
    },
    // 收回一块东西时的金币倍率/额外金（双或零、拾荒袋、碎矿筛、孤注一掷）；游戏在算卖价时调用
    sellValue(rack, item = {}, base = 0, rng = Math.random, player = {}) {
      const m = modsOf(rack);
      let v = base;
      if (item.kind === 'junk' || item.kind === 'critter') v += m.junkValue ?? 0;
      if (item.kind === 'slag') v += m.slagGold ?? 0;
      if (m.lowOilGold && player.maxOil && player.oil / player.maxOil < (m.lowOilAt ?? 0.5)) v *= 1 + m.lowOilGold;
      let gamble = null;
      if (item.kind === 'ore' && v > 0 && rack.firstOre) {
        rack.firstOre = false;
        if (m.firstOreGamble) { const win = chanceRoll(rack, 0.5, rng); v = win ? v * 2 : 0; gamble = win ? 'win' : 'lose'; }
      }
      return { value: Math.round(v), gamble };
    },
    // 灯油见底时问一次（「大到不能倒」）
    bailout(rack, ctx = {}) {
      if (rack.v5 && EXT) { const r = EXT.bailout(rack, ctx); if (r) return r; }
      const m = modsOf(rack);
      if (!m.bailout || rack.bailoutUsed || rack.debt < 100) return null;
      rack.bailoutUsed = true; rack.debt += 100;
      return [{ type: 'oil', value: 30 }, { type: 'debt', value: rack.debt }];
    },
    // 房间中途拿到装备（展台、商店）：被动有空格就直接上，没有进剩余堆
    addOwned(rack, deck, id, inRoom = deck?.inCombat) {
      if (rack.v5 && EXT) return EXT.addOwned(rack, deck, id);
      rack.owned.push(id);
      if (GEAR[id]?.kind !== 'P' || !inRoom || !rack.slots.length || rack.banished.includes(id)) return;
      const i = rack.slots.indexOf(null);
      if (i >= 0) rack.slots[i] = id; else rack.pile.push(id);
      if (deck) deck.items = equipped(rack);
    },
  };

  function chanceRoll(rack, p, rng) {
    const lucky = (modsOf(rack).luckyRolls ?? 0) > 0;
    return rng() < p || (lucky && rng() < p);
  }
  function matches(when, ctx, rack) {
    if (!when) return true;
    for (const [k, v] of Object.entries(when)) {
      if (k === 'colored') { if (!!['tnt', 'crystal', 'abyss'].includes(ctx.rarity) !== v) return false; continue; }
      if (k === 'hasDebt') { if ((rack.debt > 0) !== v) return false; continue; }
      if (k === 'goldAbove') { if (!((ctx.gold ?? 0) > v)) return false; continue; }
      if (k === 'oilAbove') { if (!(ctx.maxOil && ctx.oil / ctx.maxOil > v)) return false; continue; }
      if (k === 'comboAtLeast') { if (!((ctx.combo ?? 0) >= v)) return false; continue; }
      if (k === 'oilBelow') { if (!(ctx.maxOil && ctx.oil / ctx.maxOil < v)) return false; continue; }
      if (typeof v === 'boolean') { if (!!ctx[k] !== v) return false; continue; }
      if (!asList(v).includes(ctx[k])) return false;
    }
    return true;
  }
  function resolveGamble(rack, deck, table, ctx, rng) {
    let k = weighted(rng, table);
    if ((modsOf(rack).luckyRolls ?? 0) > 0) k = Math.max(k, weighted(rng, table)); // 表按从差到好排
    const res = table[k][1];
    const out = [{ type: 'gamble', value: { index: k, of: table.length, best: k === table.length - 1 } }];
    for (const [type, value] of Object.entries(res)) out.push(...applyInternal(rack, deck, { type, value }, ctx, rng));
    return out;
  }
  // 能在装备架/卡组内部完成的效果直接做掉，其余原样交给游戏
  function applyInternal(rack, deck, e, ctx, rng) {
    switch (e.type) {
      case 'energy': gainEnergy(deck, e.value); return [{ type: 'energy', value: e.value }];
      case 'addLoad': if (deck) deck.loads.push({ ...e.value, source: 'v4' }); return [];
      case 'guard': if (deck) deck.buffs.guard += e.value; return [];
      case 'debt': rack.debt = Math.max(0, rack.debt + e.value); return [{ type: 'debt', value: rack.debt }];
      case 'gamble': return resolveGamble(rack, deck, e.value, ctx, rng);
      case 'interest': { const g = Math.min(e.value.max, Math.floor((ctx.gold ?? 0) * e.value.pct)); return g > 0 ? [{ type: 'gold', value: g, source: 'interest' }] : []; }
      default: return [{ ...e }];
    }
  }

  // ---------------------------------------------------------------- 合成一甩（v3 + v4 新键）
  // ore: { size, rarity, kind:'ore'|'slag'|'junk'|'critter', id }；player: { shield, gold, combo, oil, maxOil, summons }
  function composeThrow({ rack, items, consumed = {}, powers = {}, charMods = {}, player = {}, ore = { size: 'medium', rarity: 'common' } }) {
    const ids = items ?? (rack ? equipped(rack) : []);
    const m = rack ? modsOf(rack) : V3.itemMods(ids);
    const loads = consumed.loads ?? [];
    const isJunk = ore.kind === 'junk' || ore.kind === 'critter';
    const isSlag = ore.kind === 'slag' || ore.size === 'slag';
    let size = ore.size;
    if ((isJunk || isSlag) && m.junkAsLarge) size = 'large';
    if (m.smallAsMedium && size === 'small') size = 'medium';
    const prof = V3.composeThrow({ items: ids, consumed, powers, charMods, player, ore: { ...ore, size } });
    if (isJunk && !m.junkAsLarge) prof.base = (CRITTERS[ore.id]?.dmg ?? 10) * 1;
    let add = 0;
    if (isJunk || isSlag) add += m.junkDmg ?? 0;
    if (isSlag) add += m.slagDmgPct ?? 0;
    if (m.largeDmgPct && size === 'large') add += m.largeDmgPct;
    if (m.coloredDmgPct && ['tnt', 'crystal', 'abyss'].includes(ore.rarity)) add += m.coloredDmgPct;
    if (ore.size === 'small') add += Math.min(CAPS.smallDmg, m.smallDmgPct ?? 0);
    if (m.comboDmgPct && player.combo) add += Math.min(CAPS.combo, m.comboDmgPct * player.combo);
    const lowAt = m.lowOilAt ?? 0.5;
    if (m.lowOilDmg && player.maxOil && player.oil / player.maxOil < lowAt) add += m.lowOilDmg;
    if (m.perSummonDmg && player.summons) add += Math.min(CAPS.perSummon, m.perSummonDmg * player.summons);
    const debt = rack?.debt ?? player.debt ?? 0;
    if (m.debtDmg && debt) add += Math.min(DEBT.dmgCap + (m.debtDmgCap ?? 0), m.debtDmg * Math.floor(debt / 10));
    prof.add = Math.min(CAPS.add, prof.add + add);
    if (m.debtMult && debt) prof.mult *= Math.min(1.4, 1 + 0.1 * Math.floor(debt / 100));
    for (const L of loads) if (L?.bounce) prof.bounce += L.bounce;
    if (isJunk && m.junkSplit) prof.split = { n: Math.max(prof.split?.n ?? 0, m.junkSplit), pct: 0.5 };
    if (isSlag && m.slagFuse) prof.fuse += m.slagFuse;
    prof.v4 = {
      eliteDmgPct: m.eliteDmgPct ?? 0, ccDmgPct: m.ccDmgPct ?? 0, windupDmgPct: m.windupDmgPct ?? 0, ccCrack: m.ccCrack ?? 0,
      bouncePct: m.bouncePct ?? 0, bounceRamp: m.bounceRamp ?? 0, bounceNoDecay: !!m.bounceNoDecay,
      returnAfterBounce: !!m.bounceNoDecay, noCooldown: !!(isJunk && m.junkNoCd), kind: ore.kind ?? 'ore', id: ore.id ?? null,
    };
    return prof;
  }
  // target 同 v3，另可带 windup:true（正在蓄力）；extra.bounceIdx 第几次弹射（0 = 直击）
  function throwDamage(prof, target = {}, extra = {}) {
    const v4 = prof.v4 ?? {};
    let k = 1;
    if (target.kind === 'elite' || target.kind === 'boss') k += v4.eliteDmgPct ?? 0;
    if (target.rooted || target.slowed) k += v4.ccDmgPct ?? 0;
    if (target.windup) k += v4.windupDmgPct ?? 0;
    if (extra.bounceIdx) k *= (1 + (v4.bouncePct ?? 0)) * (1 + (v4.bounceRamp ?? 0) * extra.bounceIdx);
    const p = k === 1 ? prof : { ...prof, mult: prof.mult * k };
    return V3.throwDamage(p, target, extra);
  }

  // ---------------------------------------------------------------- 奖励 / 商店
  const TIER_ODDS = {
    normal: [[0.88, 0.12, 0, 0], [0.55, 0.40, 0.05, 0], [0.30, 0.50, 0.20, 0]],
    elite: [[0.50, 0.45, 0.05, 0], [0.25, 0.50, 0.25, 0], [0.10, 0.45, 0.42, 0.03]],
    treasure: [[0.30, 0.60, 0.10, 0], [0.10, 0.55, 0.35, 0], [0, 0.45, 0.50, 0.05]],
    shop: [[0.55, 0.40, 0.05, 0], [0.30, 0.50, 0.20, 0], [0.15, 0.45, 0.35, 0.05]],
    boss: [[0, 0.35, 0.50, 0.15], [0, 0.15, 0.55, 0.30], [0, 0, 0.55, 0.45]],
  };
  const CAPSTONE_NEED = 3; // 拥有同流派 ≥3 件，该流派终阶才会出现
  function gearPool(charId) { return Object.values(GEAR).filter(g => !g.unlock && (g.char === charId || g.faction === 'neutral')); }
  // 3 选 1 等：返回装备 id；本房间被掷掉的（banished）和已拥有的不出
  function rollGear(charId, rng, { kind = 'normal', stage = 0, n = 3, owned = [], banished = [], luck = 0, neutralShare = 0.25, strictPool = false } = {}) {
    const odds = (TIER_ODDS[kind] ?? TIER_ODDS.normal)[Math.max(0, Math.min(2, stage))].slice();
    const shift = Math.max(0, Math.min(1, 0.25 * luck));
    for (let t = 3; t > 0; t--) { const mv = odds[t - 1] * shift; odds[t - 1] -= mv; odds[t] += mv; }
    const seen = new Set([...owned, ...banished]);
    const own = {};
    for (const id of new Set(owned)) {
      const faction = GEAR[id]?.faction;
      if (faction) own[faction] = (own[faction] ?? 0) + 1;
    }
    const pool = gearPool(charId).filter(g => g.tier < 4 || g.faction === 'neutral' || (own[g.faction] ?? 0) >= CAPSTONE_NEED);
    const out = [];
    for (let i = 0; i < n; i++) {
      let tier = 1 + weighted(rng, odds.map((w, j) => [w, j]));
      const neutral = rng() < neutralShare;
      const available = pool.filter(g => !seen.has(g.id));
      const preferred = available.filter(g => (g.faction === 'neutral') === neutral);
      let cands = [];
      for (; tier >= 1 && !cands.length; tier--) cands = preferred.filter(g => g.tier === tier);
      if (!cands.length) cands = preferred.length || strictPool ? preferred : available;
      if (!cands.length) break;
      const w = cands.map(g => [g.faction === 'neutral' ? 1 : 1 + 0.5 * Math.min(4, own[g.faction] ?? 0), g]);
      const pick = w[weighted(rng, w)][1];
      out.push(pick.id); seen.add(pick.id);
    }
    return out;
  }
  function gearPrice(id, stage = 0, rng = Math.random, mods = {}) {
    const [lo, hi] = TIER_PRICE[GEAR[id]?.tier] ?? [60, 90];
    const disc = Math.max(0, 1 - Math.min(0.5, mods.shopDiscount ?? 0));
    return Math.round((lo + (hi - lo) * rng()) * V3.TUNING.stageMult[stage] * disc / 5) * 5;
  }
  // 商店：4 件职业装备 + 1 件无色 + 删牌；随机一件半价
  function rollShop(charId, stage, rng, { owned = [], luck = 0, removed = 0, mods = {} } = {}) {
    const options = { kind: 'shop', stage, owned, luck, strictPool: true };
    const ids = rollGear(charId, rng, { ...options, n: 4, neutralShare: 0 });
    ids.push(...rollGear(charId, rng, { ...options, n: 1, neutralShare: 1 }));
    const sale = Math.floor(rng() * ids.length);
    return { gear: ids.map((id, i) => ({ id, kind: GEAR[id].kind, price: Math.round(gearPrice(id, stage, rng, mods) * (i === sale ? 0.5 : 1)), sale: i === sale })),
      remove: V3.removeCardPrice(removed, []) };
  }
  // 拿到一件装备：记进 rack；主动同时把牌加进卡组
  function gainGear(rack, deckList, id, deckState, inRoom) {
    if (rack.v5 && EXT?.gainGear) return !!EXT.gainGear(rack, deckList, id, deckState);
    const g = GEAR[id]; if (!g || rack.owned.includes(id)) return false;
    Rack.addOwned(rack, deckState, id, inRoom);
    if (g.kind === 'A') deckList.push({ id: g.card, up: false, gear: id });
    return true;
  }
  const STARTER_DECKS = V3.STARTER_DECKS; // 主动起手沿用 v3（强甩×2、灯罩×2、两张本命）

  // ---------------------------------------------------------------- 地图杂物 / 小动物（不打人，值钱少，挡钩）
  // r 半径 · value 卖价 · reelMult 收钩变慢倍率（越大越慢）· dmg 甩出伤害 · energy 收回矿能 · w 每章权重
  // move：walk 左右走（遇墙/岩石掉头）；float 飘；burrow 定期钻地（钻地时钩不到、也不挡钩）
  const CRITTERS = {
    skull: { name: '骷髅', kind: 'junk', r: 9, value: 3, reelMult: 1.10, dmg: 10, energy: 0.25, w: [3, 3, 3], summon: 'skeleton', lore: '迷路矿工的头骨，炉心的灯能让它站起来' },
    bones: { name: '骨堆', kind: 'junk', r: 11, value: 2, reelMult: 1.20, dmg: 12, energy: 0.25, w: [3, 3, 2], summon: 'skeleton', summonEvery: 2 },
    rock: { name: '碎石', kind: 'junk', r: 15, value: 4, reelMult: 1.70, dmg: 22, energy: 0.25, w: [4, 3, 3] },
    pick: { name: '锈镐头', kind: 'junk', r: 8, value: 5, reelMult: 1.00, dmg: 8, energy: 0.25, w: [2, 2, 1] },
    lantern: { name: '旧矿灯', kind: 'junk', r: 9, value: 6, reelMult: 1.00, dmg: 8, energy: 0.25, w: [1, 1, 2], summon: 'wisp' },
    mole: { name: '鼹鼠', kind: 'critter', r: 10, value: 2, reelMult: 1.15, dmg: 10, energy: 0.25, w: [3, 2, 2], move: { type: 'walk', speed: 28, range: 90, burrow: { every: 5, dur: 1.2 } }, summon: 'digger' },
    gemMole: { name: '衔钻鼹', kind: 'critter', r: 10, value: 2, carries: 'diamond', reelMult: 1.15, dmg: 10, energy: 0.5, w: [0.4, 0.5, 0.6], move: { type: 'walk', speed: 40, range: 120, burrow: { every: 4, dur: 1.4 } }, summon: 'digger' },
    crab: { name: '穴蟹', kind: 'critter', r: 11, value: 4, reelMult: 1.25, dmg: 14, energy: 0.25, w: [1, 2, 2], move: { type: 'walk', speed: 20, range: 70, pause: 1.5 }, summon: 'crab' },
    glowbug: { name: '萤虫', kind: 'critter', r: 7, value: 1, reelMult: 0.90, dmg: 6, energy: 0.25, w: [2, 2, 3], move: { type: 'float', speed: 22, range: 80, amp: 14 }, summon: 'wisp' },
    beetle: { name: '甲虫', kind: 'critter', r: 9, value: 2, reelMult: 1.10, dmg: 10, energy: 0.25, w: [2, 2, 1], move: { type: 'walk', speed: 12, range: 60 }, summon: 'digger' },
  };
  // 每个房间的数量：[杂物 min,max] [小动物 min,max]（按章节）；非战斗房和教学关不放
  const CRITTER_COUNTS = {
    normal: [[[2, 4], [1, 2]], [[3, 5], [1, 3]], [[3, 6], [2, 3]]],
    elite: [[[2, 3], [1, 2]], [[2, 4], [1, 2]], [[3, 5], [1, 3]]],
    boss: [[[1, 2], [0, 1]], [[1, 2], [0, 1]], [[1, 3], [0, 1]]],
  };
  const NO_CRITTER_ROOMS = new Set(['shop', 'camp', 'shrine', 'reliquary', 'training']);
  function rollCritters(rng, { roomType = 'normal', stage = 0, lure = [] } = {}) {
    if (NO_CRITTER_ROOMS.has(roomType)) return [];
    const table = (CRITTER_COUNTS[roomType] ?? CRITTER_COUNTS.normal)[Math.max(0, Math.min(2, stage))];
    const pickKind = kind => { const c = Object.entries(CRITTERS).filter(([, d]) => d.kind === kind).map(([id, d]) => [d.w[stage] ?? 1, id]); return c[weighted(rng, c)][1]; };
    const out = [];
    const [jn, cn] = table.map(([a, b]) => a + Math.floor(rng() * (b - a + 1)));
    for (let i = 0; i < jn; i++) out.push({ id: pickKind('junk'), slot: null });
    for (let i = 0; i < cn; i++) out.push({ id: pickKind('critter'), slot: null });
    lure.forEach((n, slot) => { for (let i = 0; i < (n ?? 0); i++) out.push({ id: pickKind('critter'), slot }); }); // 诱虫灯：放在这个人那一侧
    return out;
  }
  // room：World v4 的 generateRoom 结果；isFree 可同时检查已规划的杂物。
  function placeCritters(list, room, rng, { isFree = null, ores = [] } = {}) {
    const A = { W: 1080, H: 660, topY: 204, hookRange: 390, platformY: 99, ...(room?.arena ?? {}) };
    const pits = room?.pits?.length ? room.pits : [{ slot: 0, x: A.W / 2, y: A.platformY }];
    const solids = [...(room?.rocks ?? []), ...(room?.mechanisms ?? []).map(m => ({ x: m.x, y: m.y, r: m.r ?? 40 })), ...(room?.loot ?? []).map(l => ({ x: l.x, y: l.y, r: 16 })), ...ores];
    const placed = [];
    for (const it of list) {
      const d = CRITTERS[it.id]; if (!d) continue;
      const home = it.slot != null ? pits.find(p => p.slot === it.slot) : null;
      for (let tries = 0; tries < 40; tries++) {
        const p = home ?? pits[Math.floor(rng() * pits.length)];
        const ang = 0.5 + rng() * (Math.PI - 1.0);
        const dist = 120 + rng() * (A.hookRange - 150);
        const x = Math.round(p.x + Math.cos(ang) * dist), y = Math.round(p.y + Math.sin(ang) * dist);
        if (x < 40 + d.r || x > A.W - 40 - d.r || y < A.topY + 20 || y > A.H - 30 - d.r) continue;
        if (solids.some(s => Math.hypot(s.x - x, s.y - y) < (s.r ?? 14) + d.r + 8)) continue;
        if (placed.some(s => Math.hypot(s.x - x, s.y - y) < s.r + d.r + 18)) continue;
        if (isFree && !isFree(x, y, d.r, placed)) continue;
        placed.push({ id: it.id, kind: d.kind, x, y, r: d.r, slot: it.slot, dir: rng() < 0.5 ? -1 : 1, home: x, phase: rng() * 6.28 });
        break;
      }
    }
    return placed;
  }
  // 小动物移动（纯函数，主机每帧调用，结果同步给客户端）
  function stepCritter(c, dt, { W = 1080, blocked = null } = {}) {
    const d = CRITTERS[c.id]; const mv = d?.move; if (!mv || c.hooked) return c;
    c.t = (c.t ?? 0) + dt;
    if (mv.burrow) { const cyc = c.t % (mv.burrow.every + mv.burrow.dur); c.burrowed = cyc > mv.burrow.every; if (c.burrowed) return c; }
    if (mv.pause && Math.floor(c.t / 3) % 2 === 1 && (c.t % 3) < mv.pause) return c;
    const nx = c.x + c.dir * mv.speed * dt;
    if (Math.abs(nx - c.home) > mv.range || nx < 40 + c.r || nx > W - 40 - c.r || (blocked && blocked(nx, c.y, c.r))) c.dir *= -1;
    else c.x = nx;
    if (mv.type === 'float') c.yOff = Math.sin(c.t * 2 + (c.phase ?? 0)) * mv.amp;
    return c;
  }

  // ---------------------------------------------------------------- 魂仆（炉心 · 引魂）
  // ai：melee 走去打最近的怪 · orbit 绕主人飞、电最近的怪、每 block 秒替主人挡一发远程 · dig 定期在主人坑前挖出小矿 · guard 站在主人坑口嘲讽近战
  const SUMMONS = {
    skeleton: { name: '骸工', hp: 24, dmg: 6, cd: 1.2, speed: 55, ai: 'melee', r: 10 },
    wisp: { name: '萤灵', hp: 10, dmg: 3, cd: 0.8, range: 120, ai: 'orbit', block: 6, r: 6 },
    digger: { name: '鼹仆', hp: 16, dmg: 0, cd: 7, ai: 'dig', ore: { size: 'small', rarity: 'common' }, r: 9 },
    crab: { name: '蟹卫', hp: 40, dmg: 4, cd: 1.5, ai: 'guard', taunt: 80, r: 11 },
  };
  const SUMMON_STAGE = { hp: [1, 1.4, 1.8], dmg: [1, 1.3, 1.6] };
  function summonCap(mods = {}, hasSoulGear = true) { return hasSoulGear ? 1 + (mods.summonCap ?? 0) : 0; }
  function summonStats(kind, mods = {}, stage = 0) {
    const b = SUMMONS[kind]; if (!b) return null;
    const s = Math.max(0, Math.min(2, stage));
    return { kind, ...b, hp: Math.round(b.hp * SUMMON_STAGE.hp[s] * (1 + (mods.summonHp ?? 0))), maxHp: Math.round(b.hp * SUMMON_STAGE.hp[s] * (1 + (mods.summonHp ?? 0))),
      dmg: Math.round(b.dmg * SUMMON_STAGE.dmg[s] * (1 + (mods.summonDmg ?? 0)) * 10) / 10, status: mods.summonStatus ?? 0, revive: mods.summonRevive ?? 0 };
  }
  // 超过上限时挤掉最早的那个
  function addSummon(list, kind, mods, stage, cap) {
    const s = summonStats(kind, mods, stage); if (!s || cap <= 0) return { list, removed: null };
    const out = [...list, s]; const removed = out.length > cap ? out.shift() : null;
    return { list: out, removed };
  }

  // ---------------------------------------------------------------- 导出
  function gearOf(charId, faction) { return Object.values(GEAR).filter(g => (!charId || g.char === charId || g.char === 'any') && (!faction || g.faction === faction)); }
  const MinerBuildV4 = {
    VERSION: 4, V3, RACK, TIER_NAME, TIER_PRICE, RESONANCE_NEED, DEBT, CAPS,
    FACTIONS, CHAR_FACTIONS, GEAR, NEW_CARDS, PSEUDO, install, makeRng,
    newRack, Rack, equipped, setExtension, gearDef, modsOf, resonance, factionCounts, slotCount, rollCost, chanceRoll,
    composeThrow, throwDamage, TIER_ODDS, CAPSTONE_NEED, rollGear, gearPrice, rollShop, gainGear, STARTER_DECKS, gearOf,
    CRITTERS, CRITTER_COUNTS, rollCritters, placeCritters, stepCritter, SUMMONS, summonCap, summonStats, addSummon,
  };
  install();
  if (typeof module === 'object' && module.exports) module.exports = MinerBuildV4;
  else globalThis.MinerBuildV4 = MinerBuildV4;
})();
