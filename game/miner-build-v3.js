// 深坑掘金团 · Build v3 —— 「以撒的结合 × 杀戮尖塔」融合版
// 两层 + 一套共享词汇：
//   ① 角色工具卡组（杀戮尖塔层）：矿能 / 手牌 3 张 / 抽牌堆·弃牌堆·消耗 / 攻击(装填下一甩)·技能(即时)·能力(本场常驻) / 升级 / 删牌 / 诅咒
//   ② 被动道具（以撒层）：改变钩子和甩出矿石的形态并互相叠加（分裂/穿透/弹射/回旋/追踪/爆裂/冰冻/灼烧/连锁/巨大化/幻影），
//      按房间出道具池，Boss 二选一，灯油交易（用灯油上限换强力道具），同家族 3 件变身。
//   ③ 共享词汇：引信 / 电荷 / 灼痕 / 裂纹 / 标价 / 灯罩 / 定身 / 减速，卡牌和道具都往同一组状态上叠，保证 build 有整体性。
// 本文件纯数据 + 纯逻辑，不碰 DOM；浏览器挂 globalThis.MinerBuildV3，Node 用 require/import。
(function () {
  'use strict';

  // ---------------------------------------------------------------- 基础常量
  const ENERGY = {
    max: 3,            // 矿能上限（道具可 +1）
    start: 1,          // 每场开局矿能
    // 每次收钩完成（矿石到手）获得的矿能：大矿收得慢，按时间折算大致每秒 0.4~0.5 点
    perReel: { slag: 0.5, small: 0.5, medium: 1, large: 1.25 },
    coloredBonus: 0.5, // TNT / 晶石 / 深渊矿 额外 +0.5
    interrupt: 0.5,    // 成功打断一次敌人蓄力 +0.5
  };
  const HAND = {
    size: 3,           // 手牌 3 张（矿工日志 +1）
    refillDelay: 0.8,  // 打出后该格 0.8 秒后补牌
    shuffleTime: 1.5,  // 抽牌堆空 → 弃牌堆洗回，1.5 秒内不补牌
    holdRotate: 0.4,   // 本地多人：长按 0.4 秒把最前面的牌转到最后
    curseDiscardCost: 1, // 诅咒不能打出，但可以花 1 矿能把它扔进弃牌堆
  };
  const TUNING = {
    fuseMax: 3, fuseRadius: 50,
    // 灼痕（改版）：每秒结算一次，伤害 = 层数 × 0.5（向上取整），然后减 max(1, 20% 层数)；熔心/不灭余烬把衰减改成每次固定 1
    burnMax: 30, burnTick: 1, burnDmgPerStack: 0.5, burnDecayPct: 0.2,
    fuseDmgByChapter: [12, 19, 29], // 引信满 3 层引爆：主目标全额，半径 50 内其他敌人 60%
    crackMax: 5, crackPerStack: 0.15,
    priceMax: 6, pricePerStack: 0.08, priceGoldPerStack: 6,
    chargeMax: 5, dischargeAt: 3, dischargePerStack: 0.15,
    shieldMax: 60,
    rootDmgTaken: 0.25,         // 定身中的敌人受伤 +25%
    slowDmgTaken: 0.1,          // 减速中的敌人受伤 +10%
    fragmentInherit: 0.5,       // 分裂碎块继承命中效果 50%（向下取整，最少 1）
    itemMultCap: 2.0,           // 道具倍率连乘上限（v2 是 1.35）
    bossHitCap: 0.32,           // Boss 单发上限 32% 最大生命
    bossHitCapBroken: 0.5,      // 破上限的牌把上限抬到 50%，不是无限
    cardRewardSkipGold: 15,     // 卡牌奖励跳过给的金币（× 章节倍率）
    itemSkipGold: 30,           // 宝箱台道具放弃给的金币（× 章节倍率）
    stageMult: [1, 1.3, 1.6],
    removeCardBase: 60, removeCardStep: 20,
  };

  // 七个家族沿用 v2 的名字和变身，卡牌和道具都打家族标签；变身只数道具（以撒式），卡牌决定打法（尖塔式）
  const FAMILIES = {
    blast: { name: '爆破', color: '#e0583c', status: 'fuse' },
    arc: { name: '雷链', color: '#5fb8ff', status: 'charge' },
    ember: { name: '灼痕', color: '#ff9b3d', status: 'burn' },
    heavy: { name: '重势', color: '#b08a64', status: 'crack' },
    greed: { name: '点金', color: '#f2c94c', status: 'price' },
    lamp: { name: '护灯', color: '#ffd7a0', status: 'shield' },
    swift: { name: '连钩', color: '#8fe3c8', status: 'combo' },
  };
  const FAMILY_IDS = Object.keys(FAMILIES);
  const TRANSFORM_NEED = 3;
  const TRANSFORMS = {
    blast: { name: '爆破专家', text: '引信引爆半径 +50%，引爆时给周围敌人各挂 1 层引信；钩头变成红色雷管。', mods: { fuseRadiusAdd: 0.5, detonateSpread: 1 } },
    arc: { name: '导雷体', text: '电荷上限 +3；≥3 电荷时每 1.5 秒自动电最近的敌人 8 点（不耗电荷）。', mods: { chargeMaxAdd: 3, autoZap: 8 } },
    ember: { name: '余烬之心', text: '你点燃的敌人灼痕不再低于 5 层；带灼痕的敌人死亡时层数转给最近的敌人。', mods: { burnFloor: 5, burnTransfer: 1 } },
    heavy: { name: '撼地者', text: '大矿按中矿速度拉回；甩出大矿命中时向周围溅射 1 层裂纹。', mods: { largeAsMedium: 1, crackSplash: 1 } },
    greed: { name: '点金手', text: '甩出的彩矿保留 30% 售价成金币；每持有 100 金，直击 +8%（最多 +40%）。', mods: { goldRefund: 0.3, dmgPer100Gold: 0.08 } },
    lamp: { name: '长明守灯人', text: '灯罩上限 +30；灯罩破碎时打断半径 80 内所有蓄力，并给最近队友 +8 灯罩。', mods: { shieldMaxAdd: 30, shieldBreakPulse: 1 } },
    swift: { name: '千钩手', text: '甩出冷却 -30%；每第 5 次甩出额外射出一块幻影矿（50% 伤害）。', mods: { flingCdMult: 0.7, every5Ghost: 0.5 } },
  };

  // ---------------------------------------------------------------- 卡牌
  // type: attack=装填（加到下一次甩出的矿石上，可叠多张）/ skill=即时 / power=本场常驻 / curse=诅咒
  // fx 是基础效果；up 是升级后覆盖的字段（浅合并，load/power 内部也浅合并）
  // load 字段 —— 下一甩：dmg 加成%，mult 倍率，burn/fuse/crack/price/charge 状态层数，chain{n,pct}，split{n,pct}，
  //   aoe{r,pct,crack}，pierce，interrupt（无视免疫打断），capBreak（Boss 上限抬到 50%），root 秒，earlyFling（不用拉到 40% 就能甩），
  //   scale（按灯罩/金币放大），burnDouble，consumeCrack，largeBonus
  const C = (id, name, char, arch, type, rarity, cost, fx, up, text, extra = {}) =>
    ({ id, name, char, arch, type, rarity, cost, fx, up, text, ...extra });

  const CARDS = {};
  const addCards = list => list.forEach(c => { CARDS[c.id] = c; });

  // 通用起始牌（四个角色都有 2 张强甩 + 2 张灯罩）
  addCards([
    C('strike', '强甩', 'any', 'basic', 'attack', 'starter', 1, { load: { dmg: 0.4 } }, { load: { dmg: 0.6 } }, '下一甩伤害 +40%（+：+60%）'),
    C('guard', '灯罩', 'any', 'basic', 'skill', 'starter', 1, { shield: 10 }, { shield: 14 }, '获得 10 灯罩（+：14）', { tags: ['lamp'] }),
  ]);

  // ---- 重锤 hammer：破城（重势/裂纹）+ 血契（灼痕/付灯油）
  addCards([
    C('h_prime', '蓄力', 'hammer', 'sig', 'attack', 'starter', 1, { load: { dmg: 0.6, largeBonus: { crack: 1, knockback: 1 } } }, { load: { dmg: 0.9 } }, '下一甩 +60%；若是大矿，再挂 1 层裂纹并击退（+：+90%）', { tags: ['heavy'] }),
    C('h_bloodpact', '血契', 'hammer', 'sig', 'attack', 'starter', 0, { oilCost: 8, load: { dmg: 0.8, earlyFling: 1 } }, { oilCost: 6, load: { dmg: 1.0 } }, '付 8 灯油：下一甩 +80%，且不用拉到 40% 就能甩（+：付 6，+100%）', { tags: ['ember'] }),
    C('h_quake', '撼岩', 'hammer', 'siege', 'attack', 'common', 1, { load: { dmg: 0.35, crack: 2 } }, { load: { dmg: 0.35, crack: 3 } }, '下一甩 +35%，挂 2 层裂纹（+：3 层）', { tags: ['heavy'] }),
    C('h_shoulder', '沉肩', 'hammer', 'siege', 'skill', 'common', 1, { hookBuff: { largeReel: 0.6, count: 2 } }, { hookBuff: { largeReel: 0.6, count: 3 } }, '接下来 2 次收大矿速度 +60%（+：3 次）', { tags: ['heavy'] }),
    C('h_breaker', '破甲锤', 'hammer', 'siege', 'attack', 'common', 2, { load: { dmg: 1.2, interrupt: 1 } }, { load: { dmg: 1.6 } }, '下一甩 +120%，无视免疫打断（+：+160%）', { tags: ['heavy'] }),
    C('h_tremor', '震山', 'hammer', 'siege', 'attack', 'uncommon', 2, { load: { aoe: { r: 90, pct: 0.6, crack: 1 } } }, { load: { aoe: { r: 120, pct: 0.8, crack: 1 } } }, '下一甩命中时震击周围 90 内敌人（60% 伤害 +1 裂纹）（+：120 / 80%）', { tags: ['heavy'] }),
    C('h_bearing', '承重', 'hammer', 'siege', 'power', 'uncommon', 1, { power: { id: 'bearing', largeReel: 0.25, largeDmg: 0.2 } }, { cost: 0 }, '本场：收大矿 +25% 速度，甩大矿 +20% 伤害（+：0 费）', { tags: ['heavy'] }),
    C('h_rift', '地裂', 'hammer', 'siege', 'attack', 'rare', 3, { load: { mult: 2.5, capBreak: 1, consumeCrack: 0.25 } }, { cost: 2 }, '消耗。下一甩 ×2.5，Boss 单发上限抬到 50%，并引爆目标全部裂纹（每层再 +25%）（+：2 费）', { tags: ['heavy'], exhaust: true }),
    C('h_ignite', '点火', 'hammer', 'blood', 'skill', 'common', 0, { oilCost: 6, energy: 2 }, { draw: 1 }, '付 6 灯油，获得 2 矿能（+：再抽 1 张）', { tags: ['ember'] }),
    C('h_cinder', '炭渣', 'hammer', 'blood', 'attack', 'common', 1, { load: { dmg: 0.2, burn: 8 } }, { load: { dmg: 0.2, burn: 12 } }, '下一甩 +20%，挂 8 层灼痕（+：12 层）', { tags: ['ember'] }),
    C('h_embers', '余火', 'hammer', 'blood', 'skill', 'common', 1, { burnAll: 4, shield: 6 }, { burnAll: 6, shield: 8 }, '所有带灼痕的敌人 +4 层，获得 6 灯罩（+：6 层 / 8 灯罩）', { tags: ['ember', 'lamp'] }),
    C('h_kindle', '引火', 'hammer', 'blood', 'attack', 'uncommon', 1, { load: { burnDouble: 1 } }, { load: { burnDouble: 1, burnSpread: 0.5 } }, '下一甩命中时目标灼痕翻倍（+：并把一半分给周围敌人）', { tags: ['ember'] }),
    C('h_immolate', '焚身', 'hammer', 'blood', 'power', 'uncommon', 1, { power: { id: 'immolate', perOilLoss: 0.2, maxStacks: 5 } }, { power: { id: 'immolate', perOilLoss: 0.3, maxStacks: 5 } }, '本场：每次失去灯油（受伤或支付），下一甩 +20%（最多叠 5 次）（+：+30%）', { tags: ['ember'] }),
    C('h_moltencore', '熔心', 'hammer', 'blood', 'power', 'rare', 2, { power: { id: 'moltencore', burnDmgMult: 2, fixedDecay: 1 } }, { cost: 1 }, '本场：灼痕伤害 ×2，灼痕每跳只减 1 层（+：1 费）', { tags: ['ember'] }),
    C('h_avalanche', '崩山', 'hammer', 'siege', 'power', 'rare', 3, { power: { id: 'avalanche', largeSplash: 0.35, splashCrack: 1 } }, { cost: 2 }, '本场：甩大矿命中时向周围 80 溅射 35% 伤害 +1 裂纹（+：2 费）', { tags: ['heavy'] }),
    C('h_scorch', '焦土', 'hammer', 'blood', 'skill', 'rare', 1, { oilCost: 15, burnEveryone: 10 }, { oilCost: 10 }, '消耗。付 15 灯油：全场敌人 +10 灼痕（+：付 10）', { tags: ['ember'], exhaust: true }),
  ]);

  // ---- 猎脉 scout：狼群（连钩/小矿/分裂）+ 截击（雷链/打断）
  addCards([
    C('s_snap', '截击', 'scout', 'sig', 'skill', 'starter', 1, { resetFling: 1, directAim: 2, load: { interrupt: 1 } }, { directAim: 3, load: { interrupt: 1, dmg: 0.3 } }, '重置甩出冷却，2 秒直线瞄准，下一甩无视免疫打断（+：3 秒，且 +30%）', { tags: ['arc'] }),
    C('s_double', '双线', 'scout', 'sig', 'skill', 'starter', 1, { doubleCatch: 1 }, { doubleCatch: 1, hookBuff: { reel: 0.2, sec: 6 } }, '下一次收钩顺带勾回钩头附近 70 内一块小/中矿，下一甩两块一起甩（+：并且 6 秒收钩 +20%）', { tags: ['swift'] }),
    C('s_quick', '疾钩', 'scout', 'pack', 'skill', 'common', 0, { hookBuff: { cast: 0.4, reel: 0.4, sec: 4 } }, { hookBuff: { cast: 0.4, reel: 0.4, sec: 6 } }, '4 秒内出钩、收钩 +40%（+：6 秒）', { tags: ['swift'] }),
    C('s_chain', '连环甩', 'scout', 'pack', 'attack', 'common', 1, { load: { dmg: 0.5 }, combo: 2 }, { load: { dmg: 0.7 }, combo: 3 }, '下一甩 +50%，连钩 +2（+：+70%，连钩 +3）', { tags: ['swift'] }),
    C('s_light', '轻装', 'scout', 'pack', 'skill', 'common', 1, { smallBoost: { dmg: 0.5, count: 3 } }, { smallBoost: { dmg: 0.8, count: 3 } }, '接下来 3 次甩小矿 +50%（+：+80%）', { tags: ['swift'] }),
    C('s_wolves', '群狼', 'scout', 'pack', 'attack', 'uncommon', 2, { load: { split: { n: 3, pct: 0.5 } } }, { load: { split: { n: 4, pct: 0.5 } } }, '下一甩命中后裂成 3 块碎矿（各 50%）（+：4 块）', { tags: ['swift'] }),
    C('s_rhythm', '节奏', 'scout', 'pack', 'power', 'uncommon', 1, { power: { id: 'rhythm', every: 4 } }, { power: { id: 'rhythm', every: 3 } }, '本场：每甩出 4 次获得 1 矿能（+：每 3 次）', { tags: ['swift'] }),
    C('s_thousand', '千钩', 'scout', 'pack', 'power', 'rare', 3, { power: { id: 'thousand', flingCdMult: 0.5, smallAsMedium: 1 } }, { cost: 2 }, '本场：甩出冷却 -50%，小矿按中矿算伤害（+：2 费）', { tags: ['swift'] }),
    C('s_aim', '瞄准', 'scout', 'snipe', 'skill', 'common', 0, { directAim: 3 }, { directAim: 5, draw: 1 }, '3 秒直线瞄准（+：5 秒，抽 1 张）', { tags: ['arc'] }),
    C('s_static', '蓄电', 'scout', 'snipe', 'attack', 'common', 1, { load: { dmg: 0.25, charge: 2, chain: { n: 1, pct: 0.5 } } }, { load: { dmg: 0.25, charge: 2, chain: { n: 2, pct: 0.5 } } }, '下一甩 +25%、+2 电荷，并电到旁边 1 个敌人（50%）（+：2 个）', { tags: ['arc'] }),
    C('s_cut', '截流', 'scout', 'snipe', 'skill', 'common', 1, { interrupt: 'nearest', shield: 6 }, { interrupt: 'nearest', shield: 10 }, '立刻打断最近一个正在蓄力的敌人（无视免疫），获得 6 灯罩（+：10）', { tags: ['arc', 'lamp'] }),
    C('s_recall', '回摆', 'scout', 'snipe', 'skill', 'uncommon', 1, { instantReel: 1, resetFling: 1 }, { cost: 0 }, '钩子立刻带着抓到的矿收回到手，重置甩出冷却（+：0 费）', { tags: ['swift'] }),
    C('s_thunder', '雷鸣', 'scout', 'snipe', 'attack', 'uncommon', 2, { load: { chain: { n: 3, pct: 0.6, interrupt: 1 } } }, { load: { chain: { n: 4, pct: 0.75, interrupt: 1 } } }, '下一甩连锁 3 个敌人（60%），被连到的全部打断（+：4 个 / 75%）', { tags: ['arc'] }),
    C('s_field', '静电场', 'scout', 'snipe', 'power', 'rare', 2, { power: { id: 'field', interruptEnergy: 1, zapWindup: 8 } }, { cost: 1 }, '本场：每次打断获得 1 矿能，并电击所有蓄力中的敌人 8 点（+：1 费）', { tags: ['arc'] }),
    C('s_alpha', '狼王', 'scout', 'pack', 'attack', 'rare', 2, { load: { scale: { by: 'combo', per: 0.1, max: 1.2 } } }, { cost: 1 }, '下一甩 + 每层连钩 10%（最多 +120%），不清空连钩（+：1 费）', { tags: ['swift'] }),
    C('s_storm', '雷暴', 'scout', 'snipe', 'skill', 'rare', 2, { interrupt: 'all', zapAll: 12, charge: 2 }, { zapAll: 18 }, '消耗。打断全场敌人（无视免疫），各电 12 点，自己 +2 电荷（+：18 点）', { tags: ['arc'], exhaust: true }),
  ]);

  // ---- 炉心 keeper：圣所（护灯/队伍续航）+ 锚定（控制/裂纹）
  addCards([
    C('k_aid', '急救输油', 'keeper', 'sig', 'skill', 'starter', 1, { teamOil: 12, soloShield: 12, soloLoad: { dmg: 0.25 } }, { teamOil: 18, soloShield: 18, soloLoad: { dmg: 0.25 } }, '多人：给灯油比例最低的队友 12 灯油（自己不扣）；单人：获得 12 灯罩，下一甩 +25%（+：18）', { tags: ['lamp'] }),
    C('k_anchor', '定身锚', 'keeper', 'sig', 'skill', 'starter', 1, { root: { sec: 1.5, target: 'threat' } }, { root: { sec: 2.5, target: 'threat' } }, '定住威胁最大的敌人 1.5 秒（被定住的敌人受伤 +25%）（+：2.5 秒）', { tags: ['heavy'] }),
    C('k_refill', '补灯', 'keeper', 'sanct', 'skill', 'common', 1, { oil: 8, teamOil: 4 }, { oil: 12, teamOil: 6 }, '自己 +8 灯油，最低的队友 +4（+：12 / 6）', { tags: ['lamp'] }),
    C('k_recoil', '灯罩反冲', 'keeper', 'sanct', 'attack', 'common', 1, { load: { dmg: 0.2, scale: { by: 'shield', per: 0.02, max: 0.6 } } }, { load: { dmg: 0.3, scale: { by: 'shield', per: 0.02, max: 0.8 } } }, '下一甩 +20%，再加 灯罩值×2%（最多再 +60%）（+：+30%，最多再 +80%）', { tags: ['lamp'] }),
    C('k_warm', '暖光', 'keeper', 'sanct', 'skill', 'common', 1, { teamShield: 6 }, { teamShield: 9 }, '所有队员（含自己）+6 灯罩（+：9）', { tags: ['lamp'] }),
    C('k_shared', '共明', 'keeper', 'sanct', 'power', 'uncommon', 1, { power: { id: 'shared', shareShield: 0.5, soloBonus: 2 } }, { cost: 0 }, '本场：你获得灯罩时，最低的队友获得一半；单人时每次额外 +2（+：0 费）', { tags: ['lamp'] }),
    C('k_mutual', '互助', 'keeper', 'sanct', 'skill', 'uncommon', 0, { teamLoad: { dmg: 0.6 } }, { teamLoad: { dmg: 0.9 } }, '消耗。全队（含自己）下一甩 +60%（+：+90%）', { tags: ['lamp'], exhaust: true }),
    C('k_eternal', '长明', 'keeper', 'sanct', 'power', 'rare', 2, { power: { id: 'eternal', shieldEvery: 5, shieldAmt: 4, shieldDmg: 0.005 } }, { cost: 1 }, '本场：每 5 秒 +4 灯罩；每有 1 点灯罩，直击 +0.5%（+：1 费）', { tags: ['lamp'] }),
    C('k_sink', '沉锚', 'keeper', 'anchor', 'skill', 'common', 1, { slow: { pct: 0.4, sec: 4 } }, { slow: { pct: 0.4, sec: 6 } }, '所有敌人减速 40%，持续 4 秒（减速中的敌人受伤 +10%）（+：6 秒）', { tags: ['heavy'] }),
    C('k_stake', '钉桩', 'keeper', 'anchor', 'attack', 'common', 1, { load: { dmg: 0.3, root: 1, crack: 2 } }, { load: { dmg: 0.4, root: 1.5, crack: 3 } }, '下一甩 +30%，定住目标 1 秒并挂 2 层裂纹（+：+40% / 1.5 秒 / 3 层）', { tags: ['heavy'] }),
    C('k_watch', '警戒', 'keeper', 'anchor', 'skill', 'common', 0, { guard: 1 }, { guard: 2 }, '下一次瞄准你的蓄力自动被打断（+：两次）', { tags: ['lamp'] }),
    C('k_chains', '锁链', 'keeper', 'anchor', 'skill', 'uncommon', 2, { root: { sec: 2, target: 'all' } }, { root: { sec: 3, target: 'all' } }, '定住全场敌人 2 秒（+：3 秒）', { tags: ['heavy'] }),
    C('k_opening', '破绽', 'keeper', 'anchor', 'power', 'uncommon', 1, { power: { id: 'opening', ccDmgTaken: 0.4 } }, { power: { id: 'opening', ccDmgTaken: 0.6 } }, '本场：被定住/减速的敌人受伤再 +40%（+：+60%）', { tags: ['heavy'] }),
    C('k_edict', '律令', 'keeper', 'anchor', 'skill', 'rare', 2, { edict: { rootElite: 2 } }, { cost: 1 }, '消耗。全场敌人失去打断免疫并被打断，精英/Boss 定住 2 秒（+：1 费）', { tags: ['heavy'], exhaust: true }),
    C('k_sacred', '圣火', 'keeper', 'sanct', 'power', 'rare', 2, { power: { id: 'sacred', thorns: 2 } }, { power: { id: 'sacred', thorns: 3 } }, '本场：灯罩每替你挡 1 点伤害，攻击者受到 2 点伤害（+：3 点）', { tags: ['lamp'] }),
    C('k_titan', '千钧锚', 'keeper', 'anchor', 'attack', 'rare', 2, { load: { root: 2, ccMult: 2 } }, { cost: 1 }, '下一甩定住目标 2 秒；目标若已被定身/减速，伤害 ×2（+：1 费）', { tags: ['heavy'] }),
  ]);

  // ---- 账本 ledger：拍卖（点金/标价）+ 调度（补给/爆破）
  addCards([
    C('l_assay', '标价', 'ledger', 'sig', 'attack', 'starter', 1, { load: { price: 3 } }, { load: { price: 4 } }, '下一甩挂 3 层标价：每层让它受伤 +8%，死时掉 6 金/层（+：4 层）', { tags: ['greed'] }),
    C('l_dispatch', '调度', 'ledger', 'sig', 'skill', 'starter', 1, { spawn: { kind: 'slag', n: 1, where: 'neediest' }, hookBuff: { reel: 0.3, sec: 5, who: 'target' } }, { spawn: { kind: 'slag', n: 2, where: 'neediest' } }, '在最需要的队友坑边生成 1 块矿渣，他 5 秒内收钩 +30%（单人给自己）（+：2 块）', { tags: ['blast'] }),
    C('l_appraise', '估价', 'ledger', 'auction', 'skill', 'common', 0, { oreValue: 0.3, draw: 1, energy: 0.5 }, { oreValue: 0.5, draw: 1, energy: 0.5 }, '下一块收回的矿 +30% 售价，抽 1 张，+0.5 矿能（+：+50%）', { tags: ['greed'] }),
    C('l_bid', '抬价', 'ledger', 'auction', 'attack', 'common', 1, { load: { dmg: 0.2, scale: { by: 'gold', per: 0.002, max: 0.6 } } }, { load: { dmg: 0.3, scale: { by: 'gold', per: 0.003, max: 0.8 } } }, '下一甩 +20%，再加 每 10 金 2%（最多再 +60%）（+：+30%，3%，最多 +80%）', { tags: ['greed'] }),
    C('l_purse', '钱袋砸', 'ledger', 'auction', 'attack', 'common', 1, { goldCost: 15, load: { dmg: 0.8 } }, { load: { dmg: 1.2 } }, '花 15 金：下一甩 +80%（+：+120%）', { tags: ['greed'] }),
    C('l_cosign', '会签', 'ledger', 'auction', 'skill', 'uncommon', 1, { teamEnergy: 1, draw: 1, soloEnergy: 1 }, { cost: 0 }, '队友各 +1 矿能，自己抽 1 张；单人时自己 +1 矿能并抽 1（+：0 费）', { tags: ['greed'] }),
    C('l_compound', '利滚利', 'ledger', 'auction', 'power', 'uncommon', 1, { power: { id: 'compound', killGold: 8, priceGoldMult: 2 } }, { power: { id: 'compound', killGold: 12, priceGoldMult: 2 } }, '本场：每击杀 +8 金，标价掉金翻倍（+：+12 金）', { tags: ['greed'] }),
    C('l_gavel', '拍卖锤', 'ledger', 'auction', 'attack', 'rare', 2, { load: { scale: { by: 'goldMult', per: 1 / 200, max: 2 }, capBreak: 1 } }, { cost: 1 }, '消耗。下一甩 ×(1 + 金币/200)（最多 ×3），Boss 单发上限抬到 50%（+：1 费）', { tags: ['greed'], exhaust: true }),
    C('l_buyout', '包场', 'ledger', 'auction', 'power', 'rare', 2, { power: { id: 'buyout', coloredEnergy: 1, coloredGold: 10 } }, { cost: 1 }, '本场：每收回一块彩矿额外 +1 矿能、+10 金（+：1 费）', { tags: ['greed'] }),
    C('l_carpet', '地毯式爆破', 'ledger', 'supply', 'skill', 'rare', 3, { fuseAll: 2 }, { cost: 2 }, '消耗。全场敌人各挂 2 层引信（+：2 费）', { tags: ['blast'], exhaust: true }),
    C('l_slag', '补渣', 'ledger', 'supply', 'skill', 'common', 1, { spawn: { kind: 'slag', n: 1, where: 'self' }, shield: 4 }, { spawn: { kind: 'slag', n: 2, where: 'self' }, shield: 4 }, '在自己坑边生成 1 块矿渣，获得 4 灯罩（+：2 块）', { tags: ['blast'] }),
    C('l_fuse', '引信', 'ledger', 'supply', 'attack', 'common', 1, { load: { dmg: 0.2, fuse: 2 } }, { load: { dmg: 0.2, fuse: 3 } }, '下一甩 +20%，挂 2 层引信（满 3 层引爆）（+：3 层）', { tags: ['blast'] }),
    C('l_express', '快递', 'ledger', 'supply', 'skill', 'common', 0, { hookBuff: { reelMult: 2.5, count: 1 } }, { hookBuff: { reelMult: 2.5, count: 1 }, energy: 0.5 }, '下一次收钩速度 ×2.5（+：再 +0.5 矿能）', { tags: ['swift'] }),
    C('l_order', '爆破订单', 'ledger', 'supply', 'skill', 'uncommon', 2, { spawn: { kind: 'tnt_large', n: 1, where: 'front' } }, { cost: 1 }, '在离你最近的敌人前方生成一块大 TNT 矿（+：1 费）', { tags: ['blast'] }),
    C('l_chainmine', '连环雷', 'ledger', 'supply', 'power', 'uncommon', 1, { power: { id: 'chainmine', onDetonateFuse: 2 } }, { power: { id: 'chainmine', onDetonateFuse: 3 } }, '本场：引信引爆时给最近的另一个敌人挂 2 层引信（+：3 层，直接连爆）', { tags: ['blast'] }),
    C('l_grand', '总调度', 'ledger', 'supply', 'power', 'rare', 2, { power: { id: 'grand', spawnEvery: 5, slagDmg: 0.6 } }, { power: { id: 'grand', spawnEvery: 3.5, slagDmg: 0.6 } }, '本场：每 5 秒在最需要的队友坑边生成矿渣；矿渣伤害 +60%（+：每 3.5 秒）', { tags: ['blast'] }),
  ]);

  // ---- 钻头 drill：深钻（钩得越远越疼 / 穿透）+ 碎岩（钻穿的岩石变弹药 / 矿渣）
  // reach = 这块矿被钩回来时钩子走了多远（像素），drilled = 那一钩钻穿了几块岩石；都跟着矿进矿袋
  addCards([
    C('d_bore', '长钻', 'drill', 'sig', 'attack', 'starter', 1, { load: { dmg: 0.2, pierce: 1, scale: { by: 'reach', per: 0.06, max: 0.3 } } }, { load: { dmg: 0.3, pierce: 1, scale: { by: 'reach', per: 0.08, max: 0.4 } } }, '下一甩 +20% 并穿透 1 个；这块矿钩得每远 100 再 +6%（最多 +30%）（+：+30%，每 100 +8%，最多 +40%）', { tags: ['heavy'] }),
    C('d_quarry', '开凿', 'drill', 'sig', 'skill', 'starter', 1, { quarry: 1, shield: 4 }, { quarry: 2, shield: 4 }, '从离你最近的岩石上凿下 1 块矿渣（没有岩石就落在你坑边），+4 灯罩（+：2 块）', { tags: ['lamp'] }),
    C('d_long', '加长钻杆', 'drill', 'bore', 'skill', 'common', 0, { hookBuff: { range: 0.3, cast: 0.2, count: 2 } }, { hookBuff: { range: 0.3, cast: 0.2, count: 3 } }, '接下来 2 次出钩射程 +30%、出钩 +20%（+：3 次）', { tags: ['swift'] }),
    C('d_deep', '深孔', 'drill', 'bore', 'attack', 'common', 1, { load: { dmg: 0.2, scale: { by: 'reach', per: 0.1, max: 0.5 } } }, { load: { dmg: 0.3, scale: { by: 'reach', per: 0.12, max: 0.6 } } }, '下一甩 +20%，这块矿钩得每远 100 再 +10%（最多 +50%）（+：+30%，每 100 +12%，最多 +60%）', { tags: ['heavy'] }),
    C('d_through', '贯穿', 'drill', 'bore', 'attack', 'common', 1, { load: { dmg: 0.15, pierce: 1, crack: 1 } }, { load: { dmg: 0.25, pierce: 2 } }, '下一甩 +15%，穿透 1 个敌人，挂 1 层裂纹（+：+25%，穿透 2 个）', { tags: ['heavy'] }),
    C('d_spin', '螺旋钻', 'drill', 'bore', 'attack', 'uncommon', 2, { load: { mult: 1.3, pierce: 1, crack: 2 } }, { load: { mult: 1.5 } }, '下一甩 ×1.3，穿透 1 个，挂 2 层裂纹（+：×1.5）', { tags: ['heavy'] }),
    C('d_bit', '金刚钻头', 'drill', 'bore', 'power', 'uncommon', 1, { power: { id: 'bit', reachAdd: 0.04, reachMaxAdd: 0.2 } }, { cost: 0 }, '本场：钻岩远钩每 100 远再 +4%，上限再 +20%（+：0 费）', { tags: ['heavy'] }),
    C('d_far', '穿山', 'drill', 'bore', 'attack', 'rare', 2, { load: { scale: { by: 'reach', per: 0.2, max: 1.2 }, capBreak: 1 } }, { cost: 1 }, '下一甩这块矿钩得每远 100 +20%（最多 +120%），Boss 单发上限抬到 50%（+：1 费）', { tags: ['heavy'] }),
    C('d_drive', '一钻到底', 'drill', 'bore', 'power', 'rare', 2, { power: { id: 'drive', pierce: 1 } }, { cost: 1 }, '本场：每一甩多穿透 1 个敌人（+：1 费）', { tags: ['heavy'] }),
    C('d_rubble', '碎岩弹', 'drill', 'rubble', 'attack', 'common', 1, { load: { dmg: 0.1, scale: { by: 'drilled', per: 0.2, max: 0.8 } } }, { load: { dmg: 0.2, scale: { by: 'drilled', per: 0.25, max: 1.0 } } }, '下一甩 +10%；钩这块矿时每钻穿 1 块岩石再 +20%（最多 +80%）（+：+20%，每块 +25%，最多 +100%）', { tags: ['heavy'] }),
    C('d_dust', '岩粉', 'drill', 'rubble', 'skill', 'common', 1, { slow: { pct: 0.3, sec: 3 }, shield: 4 }, { slow: { pct: 0.3, sec: 5 }, shield: 6 }, '扬起岩粉：所有敌人减速 30% 持续 3 秒，+4 灯罩（+：5 秒 / 6 灯罩）', { tags: ['lamp'] }),
    C('d_slagshot', '矿渣霰弹', 'drill', 'rubble', 'attack', 'common', 1, { load: { dmg: 0.1, aoe: { r: 70, pct: 0.5 } } }, { load: { dmg: 0.2, aoe: { r: 70, pct: 0.7 } } }, '下一甩 +10%，命中时向周围 70 溅射 50% 伤害（+：+20%，溅射 70%）', { tags: ['blast'] }),
    C('d_vein', '顺着矿脉', 'drill', 'rubble', 'skill', 'uncommon', 1, { quarry: 2, draw: 1 }, { quarry: 3, draw: 1 }, '从最近的岩石上凿下 2 块矿渣，抽 1 张（+：3 块）', { tags: ['blast'] }),
    C('d_jackhammer', '凿岩机', 'drill', 'rubble', 'power', 'uncommon', 1, { power: { id: 'jackhammer', rockEnergy: 0.25, maxPerHook: 2 } }, { cost: 0 }, '本场：钩子每钻穿 1 块岩石 +0.25 矿能（每钩最多 2 块）（+：0 费）', { tags: ['swift'] }),
    C('d_cavein', '塌方', 'drill', 'rubble', 'attack', 'rare', 2, { load: { mult: 1.6, aoe: { r: 110, pct: 0.7, crack: 1 } } }, { cost: 1 }, '消耗。下一甩 ×1.6，命中时向周围 110 溅射 70% 伤害并挂 1 层裂纹（+：1 费）', { tags: ['blast'], exhaust: true }),
    C('d_tunnel', '地道战', 'drill', 'rubble', 'power', 'rare', 2, { power: { id: 'tunnel', slagDmg: 0.5, slagReel: 0.5 } }, { cost: 1 }, '本场：甩矿渣伤害 +50%，收矿渣 +50% 速度（+：1 费）', { tags: ['blast'] }),
  ]);

  // ---- 无色牌（任何角色都可能拿到，约 10% 出现率）
  addCards([
    C('n_lampoil', '应急灯油', 'any', 'colorless', 'skill', 'uncommon', 0, { oil: 15 }, { oil: 22 }, '消耗。+15 灯油（+：22）', { exhaust: true, tags: ['lamp'] }),
    C('n_double', '双倍甩', 'any', 'colorless', 'attack', 'rare', 2, { load: { mult: 2 } }, { load: { mult: 2, pierce: 1 } }, '下一甩 ×2（+：并穿透 1 个敌人）'),
    C('n_shuffle', '洗牌', 'any', 'colorless', 'skill', 'common', 0, { redraw: 1 }, { redraw: 1, energy: 1 }, '弃掉其余手牌，重新抽满（+：再 +1 矿能）'),
    C('n_gamble', '赌矿封签', 'any', 'colorless', 'skill', 'uncommon', 1, { reroll: 1 }, { cost: 0 }, '下一块收回的矿重新随机稀有度（25% 深渊矿）（+：0 费）', { tags: ['greed'] }),
    C('n_chant', '矿工号子', 'any', 'colorless', 'skill', 'uncommon', 1, { teamLoad: { dmg: 0.3 } }, { teamLoad: { dmg: 0.45 } }, '消耗。全队下一甩 +30%（+：+45%）', { exhaust: true }),
    C('n_rope', '备用钩绳', 'any', 'colorless', 'skill', 'common', 1, { hookBuff: { cast: 0.5, range: 0.3, count: 3 } }, { cost: 0 }, '接下来 3 次出钩速度 +50%、射程 +30%（+：0 费）', { tags: ['swift'] }),
  ]);

  // ---- 诅咒（灯油交易 / 事件 / 井深 / 欠债塞进来；不能打出，花 1 矿能可扔进弃牌堆，「堵口」要 2 矿能）
  // 每张诅咒带着打完 WASH_NEED 场战斗就洗净成对应的祝福（CURSE_WASH）；井深规则塞的（deck 条目带 deep）洗不掉
  addCards([
    C('x_leak', '漏油', 'any', 'curse', 'curse', 'curse', null, { onDraw: { oilCost: 3 } }, null, '诅咒。抽到时失去 3 灯油。花 1 矿能扔掉。'),
    C('x_rust', '锈钩', 'any', 'curse', 'curse', 'curse', null, { inHand: { reel: -0.15 } }, null, '诅咒。在手里时收钩 -15%。花 1 矿能扔掉。'),
    C('x_dud', '哑火', 'any', 'curse', 'curse', 'curse', null, { inHand: { throwMult: 0.8 } }, null, '诅咒。在手里时甩出的矿伤害 -20%。花 1 矿能扔掉。'),
    C('x_greed', '金蛀', 'any', 'curse', 'curse', 'curse', null, { onDraw: { goldCost: 5 } }, null, '诅咒。抽到时丢 5 金（不够就丢光）。花 1 矿能扔掉。'),
    C('x_rubble', '堵口', 'any', 'curse', 'curse', 'curse', null, {}, null, '诅咒。白占一格手牌，要花 2 矿能才扔得掉。', { discardCost: 2 }),
    C('x_dread', '惊魂', 'any', 'curse', 'curse', 'curse', null, { onDraw: { energyCost: 1 } }, null, '诅咒。抽到时失去 1 矿能。花 1 矿能扔掉。'),
  ]);

  // ---- 祝福（诅咒洗净 / 事件给）：不能打出，也不占手牌——抽到当场生效，自己进弃牌堆，接着补下一张
  // onDraw：oil 灯油 / gold 金币 / shield 灯罩 / energy 矿能 / load 装填下一甩 / hookBuff 收钩加速（按次）
  addCards([
    C('b_lamp', '长明', 'any', 'bless', 'bless', 'bless', null, { onDraw: { oil: 4 } }, null, '祝福。抽到时 +4 灯油，接着补下一张，不占手牌。'),
    C('b_oiled', '油绳', 'any', 'bless', 'bless', 'bless', null, { onDraw: { hookBuff: { reel: 0.3, count: 3 } } }, null, '祝福。抽到时接下来 3 次收钩 +30%，接着补下一张，不占手牌。'),
    C('b_edge', '开锋', 'any', 'bless', 'bless', 'bless', null, { onDraw: { load: { dmg: 0.4 } } }, null, '祝福。抽到时下一甩 +40%，接着补下一张，不占手牌。'),
    C('b_coin', '招财', 'any', 'bless', 'bless', 'bless', null, { onDraw: { gold: 6 } }, null, '祝福。抽到时 +6 金，接着补下一张，不占手牌。'),
    C('b_ward', '护石', 'any', 'bless', 'bless', 'bless', null, { onDraw: { shield: 8 } }, null, '祝福。抽到时 +8 灯罩，接着补下一张，不占手牌。'),
    C('b_calm', '定神', 'any', 'bless', 'bless', 'bless', null, { onDraw: { energy: 1 } }, null, '祝福。抽到时 +1 矿能，接着补下一张，不占手牌。'),
  ]);
  // 诅咒 → 洗净后的祝福（一一对应，效果正好反过来）
  const CURSE_WASH = { x_leak: 'b_lamp', x_rust: 'b_oiled', x_dud: 'b_edge', x_greed: 'b_coin', x_rubble: 'b_ward', x_dread: 'b_calm' };
  const WASH_NEED = 3;
  const CURSE_IDS = Object.keys(CURSE_WASH);
  const BLESS_IDS = Object.values(CURSE_WASH);

  // ---- 锻造后的完整卡面：cardData(id, true).text 用它。原 text 末尾的「（+：…）」只是提示，
  // 锻炉对比、手牌和牌组袋里的「X+」都要显示改好数字的整句。只改费用的牌照抄原句（费用另外显示）。
  const UP_TEXT = {
    strike: '下一甩伤害 +60%',
    guard: '获得 14 灯罩',
    h_prime: '下一甩 +90%；若是大矿，再挂 1 层裂纹并击退',
    h_bloodpact: '付 6 灯油：下一甩 +100%，且不用拉到 40% 就能甩',
    h_quake: '下一甩 +35%，挂 3 层裂纹',
    h_shoulder: '接下来 3 次收大矿速度 +60%',
    h_breaker: '下一甩 +160%，无视免疫打断',
    h_tremor: '下一甩命中时震击周围 120 内敌人（80% 伤害 +1 裂纹）',
    h_bearing: '本场：收大矿 +25% 速度，甩大矿 +20% 伤害',
    h_rift: '消耗。下一甩 ×2.5，Boss 单发上限抬到 50%，并引爆目标全部裂纹（每层再 +25%）',
    h_ignite: '付 6 灯油，获得 2 矿能，再抽 1 张',
    h_cinder: '下一甩 +20%，挂 12 层灼痕',
    h_embers: '所有带灼痕的敌人 +6 层，获得 8 灯罩',
    h_kindle: '下一甩命中时目标灼痕翻倍，并把一半分给周围敌人',
    h_immolate: '本场：每次失去灯油（受伤或支付），下一甩 +30%（最多叠 5 次）',
    h_moltencore: '本场：灼痕伤害 ×2，灼痕每跳只减 1 层',
    h_avalanche: '本场：甩大矿命中时向周围 80 溅射 35% 伤害 +1 裂纹',
    h_scorch: '消耗。付 10 灯油：全场敌人 +10 灼痕',
    s_snap: '重置甩出冷却，3 秒直线瞄准，下一甩 +30% 并无视免疫打断',
    s_double: '下一次收钩顺带勾回钩头附近 70 内一块小/中矿，下一甩两块一起甩；6 秒内收钩 +20%',
    s_quick: '6 秒内出钩、收钩 +40%',
    s_chain: '下一甩 +70%，连钩 +3',
    s_light: '接下来 3 次甩小矿 +80%',
    s_wolves: '下一甩命中后裂成 4 块碎矿（各 50%）',
    s_rhythm: '本场：每甩出 3 次获得 1 矿能',
    s_thousand: '本场：甩出冷却 -50%，小矿按中矿算伤害',
    s_aim: '5 秒直线瞄准，抽 1 张',
    s_static: '下一甩 +25%、+2 电荷，并电到旁边 2 个敌人（50%）',
    s_cut: '立刻打断最近一个正在蓄力的敌人（无视免疫），获得 10 灯罩',
    s_recall: '钩子立刻带着抓到的矿收回到手，重置甩出冷却',
    s_thunder: '下一甩连锁 4 个敌人（75%），被连到的全部打断',
    s_field: '本场：每次打断获得 1 矿能，并电击所有蓄力中的敌人 8 点',
    s_alpha: '下一甩 + 每层连钩 10%（最多 +120%），不清空连钩',
    s_storm: '消耗。打断全场敌人（无视免疫），各电 18 点，自己 +2 电荷',
    k_aid: '多人：给灯油比例最低的队友 18 灯油（自己不扣）；单人：获得 18 灯罩，下一甩 +25%',
    k_anchor: '定住威胁最大的敌人 2.5 秒（被定住的敌人受伤 +25%）',
    k_refill: '自己 +12 灯油，最低的队友 +6',
    k_recoil: '下一甩 +30%，再加 灯罩值×2%（最多再 +80%）',
    k_warm: '所有队员（含自己）+9 灯罩',
    k_shared: '本场：你获得灯罩时，最低的队友获得一半；单人时每次额外 +2',
    k_mutual: '消耗。全队（含自己）下一甩 +90%',
    k_eternal: '本场：每 5 秒 +4 灯罩；每有 1 点灯罩，直击 +0.5%',
    k_sink: '所有敌人减速 40%，持续 6 秒（减速中的敌人受伤 +10%）',
    k_stake: '下一甩 +40%，定住目标 1.5 秒并挂 3 层裂纹',
    k_watch: '接下来两次瞄准你的蓄力自动被打断',
    k_chains: '定住全场敌人 3 秒',
    k_opening: '本场：被定住/减速的敌人受伤再 +60%',
    k_edict: '消耗。全场敌人失去打断免疫并被打断，精英/Boss 定住 2 秒',
    k_sacred: '本场：灯罩每替你挡 1 点伤害，攻击者受到 3 点伤害',
    k_titan: '下一甩定住目标 2 秒；目标若已被定身/减速，伤害 ×2',
    l_assay: '下一甩挂 4 层标价：每层让它受伤 +8%，死时掉 6 金/层',
    l_dispatch: '在最需要的队友坑边生成 2 块矿渣，他 5 秒内收钩 +30%（单人给自己）',
    l_appraise: '下一块收回的矿 +50% 售价，抽 1 张，+0.5 矿能',
    l_bid: '下一甩 +30%，再加 每 10 金 3%（最多再 +80%）',
    l_purse: '花 15 金：下一甩 +120%',
    l_cosign: '队友各 +1 矿能，自己抽 1 张；单人时自己 +1 矿能并抽 1',
    l_compound: '本场：每击杀 +12 金，标价掉金翻倍',
    l_gavel: '消耗。下一甩 ×(1 + 金币/200)（最多 ×3），Boss 单发上限抬到 50%',
    l_buyout: '本场：每收回一块彩矿额外 +1 矿能、+10 金',
    l_carpet: '消耗。全场敌人各挂 2 层引信',
    l_slag: '在自己坑边生成 2 块矿渣，获得 4 灯罩',
    l_fuse: '下一甩 +20%，挂 3 层引信（满 3 层引爆）',
    l_express: '下一次收钩速度 ×2.5，+0.5 矿能',
    l_order: '在离你最近的敌人前方生成一块大 TNT 矿',
    l_chainmine: '本场：引信引爆时给最近的另一个敌人挂 3 层引信，直接连爆',
    l_grand: '本场：每 3.5 秒在最需要的队友坑边生成矿渣；矿渣伤害 +60%',
    d_bore: '下一甩 +30% 并穿透 1 个；这块矿钩得每远 100 再 +8%（最多 +40%）',
    d_quarry: '从离你最近的岩石上凿下 2 块矿渣（没有岩石就落在你坑边），+4 灯罩',
    d_long: '接下来 3 次出钩射程 +30%、出钩 +20%',
    d_deep: '下一甩 +30%，这块矿钩得每远 100 再 +12%（最多 +60%）',
    d_through: '下一甩 +25%，穿透 2 个敌人，挂 1 层裂纹',
    d_spin: '下一甩 ×1.5，穿透 1 个，挂 2 层裂纹',
    d_bit: '本场：钻岩远钩每 100 远再 +4%，上限再 +20%',
    d_far: '下一甩这块矿钩得每远 100 +20%（最多 +120%），Boss 单发上限抬到 50%',
    d_drive: '本场：每一甩多穿透 1 个敌人',
    d_rubble: '下一甩 +20%；钩这块矿时每钻穿 1 块岩石再 +25%（最多 +100%）',
    d_dust: '扬起岩粉：所有敌人减速 30% 持续 5 秒，+6 灯罩',
    d_slagshot: '下一甩 +20%，命中时向周围 70 溅射 70% 伤害',
    d_vein: '从最近的岩石上凿下 3 块矿渣，抽 1 张',
    d_jackhammer: '本场：钩子每钻穿 1 块岩石 +0.25 矿能（每钩最多 2 块）',
    d_cavein: '消耗。下一甩 ×1.6，命中时向周围 110 溅射 70% 伤害并挂 1 层裂纹',
    d_tunnel: '本场：甩矿渣伤害 +50%，收矿渣 +50% 速度',
    n_lampoil: '消耗。+22 灯油',
    n_double: '下一甩 ×2，并穿透 1 个敌人',
    n_shuffle: '弃掉其余手牌，重新抽满，再 +1 矿能',
    n_gamble: '下一块收回的矿重新随机稀有度（25% 深渊矿）',
    n_chant: '消耗。全队下一甩 +45%',
    n_rope: '接下来 3 次出钩速度 +50%、射程 +30%',
  };
  for (const [id, text] of Object.entries(UP_TEXT)) if (CARDS[id]) CARDS[id].upText = text;
  // 去掉末尾的「（+：…）」提示，锻炉左边只放原卡本身
  const plainCardText = text => String(text ?? '').replace(/\s*[（(]\+[：:][^（()）]*[）)]\s*$/, '');

  const STARTER_DECKS = {
    hammer: ['strike', 'strike', 'guard', 'guard', 'h_prime', 'h_bloodpact'],
    scout: ['strike', 'strike', 'guard', 'guard', 's_snap', 's_double'],
    keeper: ['strike', 'strike', 'guard', 'guard', 'k_aid', 'k_anchor'],
    ledger: ['strike', 'strike', 'guard', 'guard', 'l_assay', 'l_dispatch'],
    drill: ['strike', 'strike', 'guard', 'guard', 'd_bore', 'd_quarry'],
  };
  const CHAR_ARCHETYPES = {
    hammer: { siege: '破城：拉大矿叠裂纹，一锤开山', blood: '血契：烧自己的灯油换爆发和灼痕' },
    scout: { pack: '狼群：小矿连甩、分裂、刷连钩', snipe: '截击：打断、连锁电击、控节奏' },
    keeper: { sanct: '圣所：灯罩和灯油养全队', anchor: '锚定：定身减速，给队友开窗口' },
    ledger: { auction: '拍卖：金币就是火力，标价收割', supply: '调度：造矿渣和 TNT，炸成一片' },
    drill: { bore: '深钻：钩得越远打得越疼，一钻穿一排', rubble: '碎岩：钻穿的岩石变成弹药' },
  };

  // 卡面数据（升级后浅合并）
  function cardData(id, upgraded = false) {
    const c = CARDS[id];
    if (!c) return null;
    if (!upgraded || !c.up) return { ...c, plainText: plainCardText(c.text), upgraded: false };
    const fx = { ...c.fx };
    for (const [k, v] of Object.entries(c.up)) {
      if (k === 'cost') continue;
      fx[k] = v && typeof v === 'object' && !Array.isArray(v) && fx[k] && typeof fx[k] === 'object' ? { ...fx[k], ...v } : v;
    }
    // 没写 upText 的牌退回原句（带「（+：…）」提示），至少不会显示错的数字
    const text = c.upText ?? c.text;
    return { ...c, fx, cost: c.up.cost ?? c.cost, upgraded: true, name: c.name + '+', text, plainText: text };
  }

  // ---------------------------------------------------------------- 被动道具（以撒层）
  // throw: 改变甩出矿石的形态，可叠加；stat: 数值；deck: 和卡组联动；pool: 出现的房间
  // rarity 沿用已定价位：common 50~80 / rare 120~180 / mythic 300~500（× 章节 1 / 1.3 / 1.6）
  const I = (id, name, rarity, pool, tags, mods, text, extra = {}) => ({ id, name, rarity, pool, tags, mods, text, ...extra });
  const ITEMS = {};
  [
    // —— 形态类：看得见的变化，互相叠
    I('it_split', '分岩楔', 'rare', ['treasure', 'shop', 'boss'], ['heavy'], { split: 1 }, '甩出的矿命中后裂成 2 块碎矿（各 50%）；每多一个 +1 块。碎矿继承一半命中效果，不再分裂。'),
    I('it_pierce', '穿甲钻头', 'rare', ['treasure', 'boss'], ['heavy'], { pierce: 1 }, '甩出的矿穿透 1 个敌人（穿透后 80% 伤害）；可叠。'),
    I('it_bounce', '弹簧爪', 'common', ['treasure', 'shop'], ['swift'], { bounce: 1 }, '命中后弹向最近的另一个敌人 1 次（60%）；可叠。'),
    I('it_return', '回旋索', 'rare', ['treasure', 'boss'], ['swift'], { returnOre: 1 }, '甩出的矿第一次命中后飞回你手里，可以立刻再甩一次（伤害 70%）。'),
    I('it_homing', '磁石钩头', 'common', ['treasure', 'shop'], ['arc'], { homing: 0.5 }, '甩出的矿会拐弯追最近的敌人；再叠追得更紧。'),
    I('it_burst', '雷管内芯', 'rare', ['treasure', 'shop', 'boss'], ['blast'], { burst: 1 }, '命中时爆开：半径 60 内 40% 伤害；每多一个 +20 半径 / +15%。'),
    I('it_frost', '冰晶涂层', 'common', ['treasure', 'shop'], ['lamp'], { freeze: 1 }, '命中让敌人减速 40% 持续 2 秒（每多一个 +0.5 秒）；减速中的敌人蓄力变慢、受伤 +10%。'),
    I('it_ember', '灼铁钩头', 'common', ['treasure', 'shop'], ['ember'], { burn: 3 }, '甩出的矿命中挂 3 层灼痕；可叠。'),
    I('it_wire', '导电铜丝', 'common', ['treasure', 'shop'], ['arc'], { chain: 1 }, '命中后电到旁边 1 个敌人（50%）并 +1 电荷；可叠。'),
    I('it_giant', '巨型绞盘', 'rare', ['treasure', 'boss'], ['heavy'], { giant: 1 }, '甩出的矿体积 ×1.4，伤害按大一号算（大矿 ×1.3），甩出飞得慢 15%。'),
    I('it_twin', '双股钩索', 'rare', ['treasure', 'boss'], ['swift'], { twin: 0.3 }, '每次甩出 30% 机率多射一块幻影矿（50% 伤害，继承效果但不分裂）；每多一个 +30%。'),
    I('it_fuse', '引信绳', 'common', ['treasure', 'shop'], ['blast'], { fuse: 1 }, '甩出的矿命中挂 1 层引信；可叠。'),
    I('it_mark', '估价签', 'common', ['treasure', 'shop'], ['greed'], { price: 1 }, '甩出的矿命中挂 1 层标价；可叠。'),
    I('it_crackwedge', '裂岩楔', 'common', ['treasure', 'shop'], ['heavy'], { crack: 1 }, '甩出的矿命中挂 1 层裂纹；可叠。'),
    // —— 数值类
    I('it_oil', '加厚油壶', 'common', ['shop', 'treasure'], [], { maxOil: 20, healNow: 20 }, '灯油上限 +20，并立刻补 20。'),
    I('it_steel', '精钢钩头', 'common', ['shop', 'treasure'], [], { dmgPct: 0.2 }, '直击 +20%。'),
    I('it_bearing', '润滑轴承', 'common', ['shop', 'treasure'], [], { reelPct: 0.2 }, '收钩 +20%。'),
    I('it_rope', '长绳卷', 'common', ['shop', 'treasure'], [], { rangePct: 0.25, castPct: 0.1 }, '射程 +25%，出钩 +10%。'),
    I('it_luckylamp', '幸运矿灯', 'common', ['shop', 'treasure'], [], { luck: 1 }, '彩矿、宝箱和稀有卡出现率提高一档。'),
    I('it_lunch', '矿工午饭', 'common', ['shop'], [], { maxOil: 10, roomHeal: 4 }, '灯油上限 +10；每进一个房间补 4 灯油。'),
    I('it_helmet', '防爆矿盔', 'common', ['shop', 'treasure'], [], { dmgTaken: -0.12 }, '受到伤害 -12%。'),
    I('it_lens', '鉴定放大镜', 'common', ['shop'], [], { goldPct: 0.15 }, '卖矿金币 +15%。'),
    // —— 卡组联动类（尖塔遗物）
    I('it_lantern', '备用矿灯', 'common', ['shop', 'treasure'], [], { energyStart: 1 }, '每场开局 +1 矿能。'),
    I('it_toolbag', '工具包', 'rare', ['shop', 'treasure'], [], { firstCardFree: 1 }, '每场第一张牌免费。'),
    I('it_metronome', '节拍器', 'rare', ['shop', 'treasure'], [], { metronome: 8 }, '每打出 8 张牌，下一甩 ×2。'),
    I('it_glove', '旧手套', 'common', ['shop', 'treasure'], [], { zeroCostShield: 4 }, '每打出一张 0 费牌 +4 灯罩。'),
    I('it_sundial', '怀表', 'rare', ['shop', 'treasure'], [], { shuffleEnergy: 1, shuffleFast: 0.5 }, '每次洗牌 +1 矿能，洗牌时间减半。'),
    I('it_pickaxe', '旧矿镐', 'common', ['shop'], [], { removeDiscount: 0.5 }, '删牌价格减半。'),
    I('it_logbook', '矿工日志', 'mythic', ['boss', 'shop'], [], { handSize: 1 }, '手牌上限 +1（按键 4 / 本地多人轮转多一格）。'),
    I('it_dynamo', '永动绞盘', 'mythic', ['boss'], [], { energyMax: 1, shuffleEnergy: 1 }, '矿能上限 +1；每次洗牌 +1 矿能。'),
    // —— 神话：改规则 + 倍率（倍率连乘上限 ×2.0）
    I('my_gravity', '地心引力核', 'mythic', ['boss'], ['heavy'], { mult: 1.3, flingCdMult: 1.3, largeAsMedium: 1 }, '直击 ×1.3，大矿按中矿速度拉回，但甩出冷却 +30%。'),
    I('my_resonator', '雷爆共振炉', 'mythic', ['boss'], ['arc', 'blast'], { detonateChain: 1, chargeOnDetonate: 1 }, '引信引爆时放出连锁闪电（3 个敌人 50%）；每次引爆 +1 电荷。'),
    I('my_ember', '不灭余烬', 'mythic', ['boss'], ['ember'], { burnFixedDecay: 1, burn: 2 }, '所有灼痕每跳只减 1 层；甩出的矿 +2 灼痕。'),
    I('my_midas', '点金熔爪', 'mythic', ['boss'], ['greed'], { midas: 1 }, '甩出的彩矿不消失——命中后变成同等售价的金币落进你坑里。'),
    I('my_echo', '裂空双叉钩', 'mythic', ['boss'], ['swift'], { echo: 0.35 }, '每次甩出 35% 机率 0.3 秒后在同一路线再甩一次完整的复制品。'),
    I('my_saintlamp', '永燃圣灯', 'mythic', ['boss'], ['lamp'], { shieldRegen: 3, shieldDmg: 0.006 }, '每 3 秒 +3 灯罩；每有 1 点灯罩直击 +0.6%。'),
    I('my_eye', '深渊之眼', 'mythic', ['boss'], ['arc'], { mult: 1.3, homing: 1 }, '直击 ×1.3，甩出的矿强力追踪。'),
    // —— 灯油交易（恶魔房：付灯油上限，不花金币）
    I('dv_bloodhook', '血契钩', 'mythic', ['deal'], ['ember'], { mult: 1.35 }, '直击 ×1.35。', { dealCost: 20 }),
    I('dv_blacklamp', '黑灯', 'mythic', ['deal'], ['lamp'], { energyMax: 1, dmgTaken: 0.1 }, '矿能上限 +1；受到伤害 +10%。', { dealCost: 15 }),
    I('dv_pact', '魂契', 'mythic', ['deal'], ['greed'], { energyStart: 2, addCurse: 'x_leak' }, '每场开局 +2 矿能；牌组塞入 1 张「漏油」。', { dealCost: 10 }),
    I('dv_hunger', '饿钩', 'rare', ['deal'], ['swift'], { flingCdMult: 0.75, roomHeal: -3 }, '甩出冷却 -25%；每进一个房间失去 3 灯油。', { dealCost: 10 }),
  ].forEach(it => { ITEMS[it.id] = it; });

  // 叠加规则：数量型相加，倍率型连乘（封顶），flingCdMult 连乘，布尔型取或
  const MULT_KEYS = new Set(['mult', 'flingCdMult']);
  // v5：带天赋加成/金色的装备变体（如 si_wedge~12g）按需解析，解析后缓存进 ITEMS
  let RESOLVER = null;
  function setResolver(fn) { RESOLVER = typeof fn === 'function' ? fn : null; }
  function lookupItem(id) {
    let it = ITEMS[id];
    if (!it && RESOLVER && id != null) { it = RESOLVER(id); if (it) ITEMS[id] = it; }
    return it;
  }
  function itemMods(ids) {
    const m = {};
    for (const id of ids ?? []) {
      const it = lookupItem(id);
      if (!it) continue;
      for (const [k, v] of Object.entries(it.mods)) {
        if (typeof v !== 'number') { m[k] = v; continue; }
        if (MULT_KEYS.has(k)) m[k] = (m[k] ?? 1) * v;
        else m[k] = (m[k] ?? 0) + v;
      }
    }
    if (m.mult) m.mult = Math.min(TUNING.itemMultCap, m.mult);
    for (const t of transformationsOf(ids)) {
      for (const [k, v] of Object.entries(TRANSFORMS[t].mods)) {
        if (MULT_KEYS.has(k)) m[k] = (m[k] ?? 1) * v; else m[k] = (m[k] ?? 0) + v;
      }
    }
    return m;
  }
  function familyCounts(ids) {
    const counts = Object.fromEntries(FAMILY_IDS.map(f => [f, 0]));
    for (const id of ids ?? []) for (const t of ITEMS[id]?.tags ?? []) if (t in counts) counts[t]++;
    return counts;
  }
  function transformationsOf(ids) {
    const c = familyCounts(ids);
    return FAMILY_IDS.filter(f => c[f] >= TRANSFORM_NEED);
  }

  // ---------------------------------------------------------------- 合成一甩
  // 把：道具形态 + 卡牌装填 + 能力 + 角色被动 合成一份「这一甩」的描述，游戏物理按它画、按它结算
  const ORE_DMG = { small: 12, medium: 20, large: 32, slag: 24 };
  const RARITY_MULT = { common: 1, tnt: 1.25, crystal: 1.35, abyss: 1.65 };
  const SIZE_UP = { small: 'medium', medium: 'large', large: 'large', slag: 'slag' };

  // consumed = Deck.consumeThrow() 的返回值（装填、轻装、焚身层数）；powers = deckState.powers
  function composeThrow({ items = [], consumed = {}, powers = {}, charMods = {}, player = {}, ore = { size: 'medium', rarity: 'common' } }) {
    const im = itemMods(items);
    const loads = consumed.loads ?? [];
    const prof = {
      add: (charMods.throwDmgAdd ?? 0) + (im.dmgPct ?? 0), mult: im.mult ?? 1,
      split: im.split ? { n: 1 + im.split, pct: 0.5 } : null,
      pierce: im.pierce ?? 0, bounce: im.bounce ?? 0, returnOre: !!im.returnOre,
      homing: Math.min(1.5, im.homing ?? 0),
      burst: im.burst ? { r: 60 + 20 * (im.burst - 1), pct: 0.4 + 0.15 * (im.burst - 1) } : null,
      freeze: im.freeze ? 2 + 0.5 * (im.freeze - 1) : 0,
      burn: im.burn ?? 0, fuse: im.fuse ?? 0, crack: im.crack ?? 0, price: im.price ?? 0, charge: 0,
      chain: im.chain ? { n: im.chain, pct: 0.5 } : null,
      giant: !!im.giant, twin: Math.min(0.9, im.twin ?? 0), echo: im.echo ?? 0,
      interrupt: false, capBreak: false, root: 0, aoe: null, consumeCrack: 0, burnDouble: false, burnSpread: 0,
      earlyFling: false, knockback: false, size: ore.size, rarity: ore.rarity,
    };
    let size = ore.size;
    if (prof.giant || (powers.thousand?.smallAsMedium && size === 'small')) size = SIZE_UP[size];
    prof.size = size;
    if (size === 'large' && powers.bearing) prof.add += powers.bearing.largeDmg;
    if (size === 'large' && powers.avalanche) prof.aoe = { r: 80, pct: powers.avalanche.largeSplash, crack: powers.avalanche.splashCrack };
    if (ore.size === 'slag' && powers.grand) prof.add += powers.grand.slagDmg;
    if (ore.size === 'slag' && powers.tunnel) prof.add += powers.tunnel.slagDmg;
    // 钻头被动：这块矿钩得越远越疼（金刚钻头加每 100 的比例和上限）
    if (charMods.reachDmgPer && player.reach) {
      const per = charMods.reachDmgPer + (powers.bit?.reachAdd ?? 0);
      prof.add += Math.min(charMods.reachDmgMax + (powers.bit?.reachMaxAdd ?? 0), player.reach / 100 * per);
    }
    if (powers.drive) prof.pierce += powers.drive.pierce;
    if (consumed.immolate?.stacks) prof.add += consumed.immolate.perOilLoss * consumed.immolate.stacks;
    if (player.shield && (im.shieldDmg || powers.eternal)) prof.add += player.shield * ((im.shieldDmg ?? 0) + (powers.eternal?.shieldDmg ?? 0));
    if (im.dmgPer100Gold && player.gold) prof.add += Math.min(0.4, Math.floor(player.gold / 100) * im.dmgPer100Gold);
    if (consumed.smallBoost) prof.add += consumed.smallBoost;
    let cardMult = 1;
    for (const L of loads) {
      if (!L) continue;
      prof.add += L.dmg ?? 0;
      if (L.mult) cardMult *= L.mult;
      if (L.scale) {
        const by = L.scale.by;
        const base = by === 'shield' ? player.shield ?? 0 : by === 'combo' ? player.combo ?? 0
          : by === 'reach' ? (player.reach ?? 0) / 100 : by === 'drilled' ? player.drilled ?? 0 : player.gold ?? 0;
        const v = Math.min(L.scale.max, base * L.scale.per);
        if (L.scale.by === 'goldMult') cardMult *= 1 + v; else prof.add += v;
      }
      for (const k of ['burn', 'fuse', 'crack', 'price', 'charge']) prof[k] += L[k] ?? 0;
      if (L.split) prof.split = { n: Math.max(prof.split?.n ?? 0, L.split.n) + (prof.split ? 1 : 0), pct: L.split.pct };
      if (L.chain) prof.chain = { n: (prof.chain?.n ?? 0) + L.chain.n, pct: Math.max(prof.chain?.pct ?? 0, L.chain.pct), interrupt: !!L.chain.interrupt };
      if (L.aoe) prof.aoe = L.aoe;
      if (L.pierce) prof.pierce += L.pierce;
      if (L.interrupt) prof.interrupt = true;
      if (L.capBreak) prof.capBreak = true;
      if (L.root) prof.root = Math.max(prof.root, L.root);
      if (L.consumeCrack) prof.consumeCrack = L.consumeCrack;
      if (L.ccMult) prof.ccMult = Math.max(prof.ccMult ?? 1, L.ccMult);
      if (L.burnDouble) prof.burnDouble = true;
      if (L.burnSpread) prof.burnSpread = L.burnSpread;
      if (L.earlyFling) prof.earlyFling = true;
      if (L.largeBonus && size === 'large') { prof.crack += L.largeBonus.crack ?? 0; prof.knockback = true; }
    }
    prof.cardMult = cardMult;
    prof.base = (ORE_DMG[size] ?? 20) * (size === 'large' && prof.giant && ore.size === 'large' ? 1.3 : 1) * (RARITY_MULT[ore.rarity] ?? 1);
    return prof;
  }

  // 一甩打在目标身上的伤害（不含碎块/连锁，这些按 pct × 本值）
  // target: { hp, maxHp, kind:'normal'|'elite'|'boss', st:{crack,price}, rooted, slowed }
  function throwDamage(prof, target = {}, extra = {}) {
    const st = target.st ?? {};
    let dmg = prof.base * (1 + prof.add) * prof.mult * prof.cardMult;
    const crack = Math.min(TUNING.crackMax + (extra.crackMaxAdd ?? 0), st.crack ?? 0);
    dmg *= 1 + crack * (TUNING.crackPerStack + (extra.crackPerAdd ?? 0)) + (prof.consumeCrack ? crack * prof.consumeCrack : 0);
    dmg *= 1 + Math.min(TUNING.priceMax + (extra.priceMaxAdd ?? 0), st.price ?? 0) * TUNING.pricePerStack;
    if (target.rooted) dmg *= 1 + TUNING.rootDmgTaken;
    else if (target.slowed) dmg *= 1 + TUNING.slowDmgTaken;
    if ((target.rooted || target.slowed) && extra.ccDmgTaken) dmg *= 1 + extra.ccDmgTaken;
    if ((target.rooted || target.slowed) && prof.ccMult) dmg *= prof.ccMult;
    if (extra.discharge) dmg *= 1 + extra.discharge * TUNING.dischargePerStack;
    if (target.kind === 'boss' && target.maxHp) dmg = Math.min(dmg, Math.floor(target.maxHp * (prof.capBreak ? TUNING.bossHitCapBroken : TUNING.bossHitCap)));
    return Math.max(0, Math.round(dmg));
  }

  // 灼痕结算一跳：返回 { dmg, next }（游戏每秒对每个带灼痕的敌人调用一次）
  function burnTick(stacks, { dmgMult = 1, fixedDecay = false, floor = 0 } = {}) {
    if (stacks <= 0) return { dmg: 0, next: 0 };
    const dmg = Math.ceil(stacks * TUNING.burnDmgPerStack * dmgMult);
    const dec = fixedDecay ? 1 : Math.max(1, Math.ceil(stacks * TUNING.burnDecayPct));
    return { dmg, next: Math.max(Math.min(floor, stacks), stacks - dec) };
  }

  // ---------------------------------------------------------------- 卡组运行时（纯数据状态，可直接放进联机同步）
  function deckModsFrom(items) {
    const m = itemMods(items);
    return {
      energyMax: ENERGY.max + (m.energyMax ?? 0),
      energyStart: ENERGY.start + (m.energyStart ?? 0),
      handSize: HAND.size + (m.handSize ?? 0),
      firstCardFree: !!m.firstCardFree,
      metronome: m.metronome ?? 0,
      zeroCostShield: m.zeroCostShield ?? 0,
      shuffleEnergy: m.shuffleEnergy ?? 0,
      shuffleTime: HAND.shuffleTime * (1 - Math.min(0.8, m.shuffleFast ?? 0)),
    };
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  // deck: [{ id, up }]
  function newDeckState(deck, items = []) {
    return {
      // 诅咒的洗净进度（wash）和井深标记（deep）跟着抄进来，手牌说明要用
      deck: deck.map(c => ({ id: c.id, up: !!c.up, ...(c.deep ? { deep: true } : {}), ...(c.wash ? { wash: c.wash } : {}) })), items: [...items],
      draw: [], hand: [], discard: [], exhaust: [], powers: {}, loads: [],
      energy: 0, refill: [], shuffleT: 0, played: 0, firstFreeUsed: false, flings: 0, inCombat: false,
      buffs: { hook: [], smallBoost: null, doubleCatch: 0, guard: 0, oreValue: 0, reroll: false },
    };
  }

  function drawOne(s, rng, out, depth) {
    if (depth > 64) return null; // 牌组全是祝福时别一直转下去
    if (!s.draw.length) {
      if (!s.discard.length) return null;
      if (s.shuffleT <= 0) {
        const dm = deckModsFrom(s.items);
        s.shuffleT = dm.shuffleTime;
        out?.push({ type: 'shuffle', value: dm.shuffleEnergy });
        if (dm.shuffleEnergy) gainEnergy(s, dm.shuffleEnergy);
      }
      return null; // 洗牌中，等 shuffleT 走完
    }
    const c = s.draw.pop();
    const card = CARDS[c.id];
    if (card?.type === 'curse' && card.fx.onDraw) {
      if (card.fx.onDraw.energyCost) s.energy = Math.max(0, s.energy - card.fx.onDraw.energyCost);
      out?.push({ type: 'curseDraw', value: card.fx.onDraw, card: c.id });
    }
    // 祝福：当场生效，进弃牌堆，接着抽下一张（抽牌堆空了就停在这，等洗牌）
    if (card?.type === 'bless') {
      blessDraw(s, c, card, out);
      s.discard.push(c);
      return drawOne(s, rng, out, (depth ?? 0) + 1);
    }
    return c;
  }
  function blessDraw(s, c, card, out) {
    const fx = card.fx.onDraw ?? {};
    if (fx.energy) gainEnergy(s, fx.energy);
    if (fx.load) s.loads.push({ ...fx.load, source: c.id });
    if (fx.hookBuff) s.buffs.hook.push({ ...fx.hookBuff });
    s.blessed = (s.blessed ?? 0) + 1;
    out?.push({ type: 'blessDraw', value: fx, card: c.id });
  }

  const Deck = {
    startCombat(s, rng) {
      const dm = deckModsFrom(s.items);
      s.draw = shuffle(s.deck.map(c => ({ ...c })), rng);
      s.hand = []; s.discard = []; s.exhaust = []; s.powers = {}; s.loads = [];
      s.energy = Math.min(dm.energyMax, dm.energyStart);
      s.refill = []; s.shuffleT = 0; s.played = 0; s.firstFreeUsed = false; s.flings = 0; s.inCombat = true;
      s.buffs = { hook: [], smallBoost: null, doubleCatch: 0, guard: 0, oreValue: 0, reroll: false };
      const out = [];
      for (let i = 0; i < dm.handSize; i++) { const c = drawOne(s, rng, out); if (c) s.hand.push(c); }
      return out;
    },
    endCombat(s) {
      s.inCombat = false; s.loads = []; s.powers = {}; s.hand = []; s.draw = []; s.discard = []; s.exhaust = []; s.refill = [];
    },
    // 每帧推进：补牌计时、洗牌计时、限时 buff、能力的定时效果；返回需要游戏执行的事件
    tick(s, dt, rng) {
      const out = [];
      if (!s.inCombat) return out;
      const dm = deckModsFrom(s.items);
      if (s.shuffleT > 0) {
        s.shuffleT -= dt;
        if (s.shuffleT <= 0) { s.shuffleT = 0; s.draw = shuffle(s.discard.splice(0), rng); }
      }
      for (const r of s.refill) r.t -= dt;
      while (s.refill.length && s.refill[0].t <= 0 && s.hand.length < dm.handSize && s.shuffleT <= 0) {
        const c = drawOne(s, rng, out);
        if (!c) break;
        s.refill.shift();
        s.hand.push(c);
      }
      if (s.hand.length < dm.handSize && !s.refill.length && (s.draw.length || s.discard.length)) s.refill.push({ t: HAND.refillDelay });
      s.buffs.hook = s.buffs.hook.filter(b => { if (b.sec == null) return true; b.sec -= dt; return b.sec > 0; });
      const pw = s.powers;
      if (pw.eternal) { pw.eternal.t = (pw.eternal.t ?? 0) + dt; if (pw.eternal.t >= pw.eternal.shieldEvery) { pw.eternal.t = 0; out.push({ type: 'shield', value: pw.eternal.shieldAmt }); } }
      if (pw.grand) { pw.grand.t = (pw.grand.t ?? 0) + dt; if (pw.grand.t >= pw.grand.spawnEvery) { pw.grand.t = 0; out.push({ type: 'spawn', value: { kind: 'slag', n: 1, where: 'neediest' } }); } }
      return out;
    },
    canPlay(s, slot) {
      const c = s.hand[slot];
      if (!c) return false;
      const card = CARDS[c.id];
      if (card.type === 'curse' || card.type === 'bless') return s.energy + 1e-9 >= discardCost(card);
      const cost = Deck.costOf(s, slot);
      return s.energy + 1e-9 >= cost;
    },
    costOf(s, slot) {
      const c = s.hand[slot];
      if (!c) return Infinity;
      const card = cardData(c.id, c.up);
      if (card.type === 'curse' || card.type === 'bless') return discardCost(card);
      if (deckModsFrom(s.items).firstCardFree && !s.firstFreeUsed) return 0;
      return card.cost;
    },
    // 打出第 slot 张。返回 { ok, card, fx[] }，fx 是交给游戏执行的效果列表（见 FX 说明）
    play(s, slot, ctx = {}) {
      if (!Deck.canPlay(s, slot)) return { ok: false, reason: s.hand[slot] ? 'energy' : 'empty' };
      const c = s.hand[slot];
      const card = cardData(c.id, c.up);
      const cost = Deck.costOf(s, slot);
      if (card.fx.goldCost && (ctx.gold ?? Infinity) < card.fx.goldCost) return { ok: false, reason: 'gold' };
      if (card.fx.oilCost && (ctx.oil ?? Infinity) <= card.fx.oilCost) return { ok: false, reason: 'oil' };
      s.energy -= cost;
      s.hand.splice(slot, 1);
      s.refill.push({ t: HAND.refillDelay });
      const out = [];
      if (card.type === 'curse' || card.type === 'bless') { s.discard.push(c); return { ok: true, card, fx: out, discarded: true }; }
      if (deckModsFrom(s.items).firstCardFree && !s.firstFreeUsed) s.firstFreeUsed = true;
      s.played++;
      const dm = deckModsFrom(s.items);
      if (dm.zeroCostShield && cost === 0) out.push({ type: 'shield', value: dm.zeroCostShield });
      if (dm.metronome && s.played % dm.metronome === 0) s.loads.push({ mult: 2, source: 'metronome' });
      if (card.exhaust || card.type === 'power') s.exhaust.push(c); else s.discard.push(c);
      const fx = card.fx;
      if (card.type === 'power') {
        s.powers[fx.power.id] = { ...fx.power };
        out.push({ type: 'power', value: fx.power.id });
      }
      if (fx.load) s.loads.push({ ...fx.load, source: card.id });
      if (fx.soloLoad && ctx.solo) s.loads.push({ ...fx.soloLoad, source: card.id });
      if (fx.energy) gainEnergy(s, fx.energy);
      if (fx.soloEnergy && ctx.solo) gainEnergy(s, fx.soloEnergy);
      if (fx.redraw) { s.discard.push(...s.hand.splice(0)); s.refill = []; for (let i = 0; i < dm.handSize; i++) { const d = drawOne(s, ctx.rng ?? Math.random, out); if (d) s.hand.push(d); } }
      if (fx.draw) for (let i = 0; i < fx.draw && s.hand.length < dm.handSize; i++) { const d = drawOne(s, ctx.rng ?? Math.random, out); if (d) { s.hand.push(d); s.refill.pop(); } }
      if (fx.hookBuff?.who === 'target') out.push({ type: 'targetHookBuff', value: { ...fx.hookBuff } });
      else if (fx.hookBuff) s.buffs.hook.push({ ...fx.hookBuff });
      if (fx.smallBoost) s.buffs.smallBoost = { ...fx.smallBoost };
      if (fx.doubleCatch) s.buffs.doubleCatch += fx.doubleCatch;
      if (fx.guard) s.buffs.guard += fx.guard;
      if (fx.oreValue) s.buffs.oreValue = Math.max(s.buffs.oreValue, fx.oreValue);
      if (fx.reroll) s.buffs.reroll = true;
      if (fx.combo) out.push({ type: 'combo', value: fx.combo });
      // 交给游戏的外部效果
      const pass = ['shield', 'oil', 'oilCost', 'goldCost', 'teamOil', 'soloShield', 'teamShield', 'teamLoad', 'teamEnergy', 'root', 'slow', 'interrupt', 'directAim', 'resetFling', 'instantReel', 'spawn', 'quarry', 'burnAll', 'burnEveryone', 'zapAll', 'charge', 'fuseAll', 'edict'];
      for (const k of pass) if (fx[k] != null) out.push({ type: k, value: fx[k] });
      if (fx.shield && s.powers.shared) out.push({ type: 'shareShield', value: Math.round(fx.shield * s.powers.shared.shareShield), soloBonus: s.powers.shared.soloBonus });
      if (fx.oilCost && s.powers.immolate) bumpImmolate(s);
      return { ok: true, card, fx: out };
    },
    // 本地多人长按：最前面一张转到最后
    rotate(s) { if (s.hand.length > 1) s.hand.push(s.hand.shift()); },
    // 队友的牌作用到我身上：互助/矿工号子（装填）、调度（收钩 buff）、会签（矿能）
    addLoad(s, load) { s.loads.push({ ...load }); },
    addHookBuff(s, buff) { s.buffs.hook.push({ ...buff, who: undefined }); },
    addEnergy(s, n) { gainEnergy(s, n); },
    onCast(s) {
      s.buffs.hook = s.buffs.hook.filter(b => !b.range || b.count == null || --b.count > 0);
    },
    // 甩出时调用：取走全部装填，返回给 composeThrow；同时结算按甩出计数的能力
    consumeThrow(s, ore = {}) {
      const loads = s.loads.splice(0);
      // 手里的「哑火」：每张让这一甩 ×0.8
      for (const c of s.hand) if (CARDS[c.id]?.fx.inHand?.throwMult) loads.push({ mult: CARDS[c.id].fx.inHand.throwMult, source: c.id });
      s.flings++;
      const out = [];
      if (s.powers.rhythm && s.flings % s.powers.rhythm.every === 0) { gainEnergy(s, 1); out.push({ type: 'energy', value: 1, source: 'rhythm' }); }
      let smallBoost = 0;
      if (s.buffs.smallBoost && ore.size === 'small') { smallBoost = s.buffs.smallBoost.dmg; if (--s.buffs.smallBoost.count <= 0) s.buffs.smallBoost = null; }
      const immolate = s.powers.immolate?.stacks ? { ...s.powers.immolate } : null;
      if (s.powers.immolate) s.powers.immolate.stacks = 0;
      return { loads, smallBoost, immolate, events: out };
    },
    // 收钩完成：给矿能；消耗按次数的钩子 buff；返回本次收钩的倍率信息（游戏在出钩/收钩时也可随时查 hookMods）
    onReel(s, ore = {}, { extraCatch = false } = {}) {
      let gain = ENERGY.perReel[ore.size] ?? 1;
      const colored = ['tnt', 'crystal', 'abyss'].includes(ore.rarity);
      if (colored) gain += ENERGY.coloredBonus;
      if (colored && s.powers.buyout) gain += s.powers.buyout.coloredEnergy;
      gainEnergy(s, gain);
      const info = { energy: gain, gold: colored && s.powers.buyout ? s.powers.buyout.coloredGold : 0, oreValue: s.buffs.oreValue, reroll: s.buffs.reroll, doubleCatch: s.buffs.doubleCatch > 0 };
      if (extraCatch) return { energy: gain, gold: info.gold };
      s.buffs.oreValue = 0; s.buffs.reroll = false; if (s.buffs.doubleCatch > 0) s.buffs.doubleCatch--;
      s.buffs.hook = s.buffs.hook.filter(b => {
        if (b.count == null || b.range) return true;
        if (b.largeReel && ore.size !== 'large') return true;
        return --b.count > 0;
      });
      return info;
    },
    onInterrupt(s) {
      gainEnergy(s, ENERGY.interrupt);
      const out = [];
      if (s.powers.field) { gainEnergy(s, s.powers.field.interruptEnergy); out.push({ type: 'zapWindup', value: s.powers.field.zapWindup }); }
      return out;
    },
    onOilLost(s) { if (s.powers.immolate) bumpImmolate(s); },
    onKill(s, enemy = {}) {
      const out = [];
      if (s.powers.compound) out.push({ type: 'gold', value: s.powers.compound.killGold });
      const price = enemy.st?.price ?? 0;
      if (price) out.push({ type: 'gold', value: price * TUNING.priceGoldPerStack * ((s.powers.compound?.priceGoldMult ?? 1) + (enemy.priceGoldMult ?? 0)) });
      return out;
    },
    onDetonate(s) { return s.powers.chainmine ? [{ type: 'fuseNearest', value: s.powers.chainmine.onDetonateFuse }] : []; },
    // 敌人蓄力瞄准自己时询问：有警戒就自动打断
    consumeGuard(s) { if (s.buffs.guard > 0) { s.buffs.guard--; return true; } return false; },
    // 当前钩子倍率（出钩/收钩/射程），含手里诅咒「锈钩」
    hookMods(s, ore = {}) {
      const m = { cast: 0, reel: 0, range: 0, reelMult: 1 };
      for (const b of s.buffs.hook) {
        if (b.who === 'target') continue;
        m.cast += b.cast ?? 0; m.range += b.range ?? 0;
        if (b.largeReel) { if (ore.size === 'large') m.reel += b.largeReel; } else m.reel += b.reel ?? 0;
        if (b.reelMult) m.reelMult *= b.reelMult;
      }
      if (s.powers.bearing && ore.size === 'large') m.reel += s.powers.bearing.largeReel;
      if (s.powers.tunnel && ore.size === 'slag') m.reel += s.powers.tunnel.slagReel;
      for (const c of s.hand) if (CARDS[c.id]?.fx.inHand?.reel) m.reel += CARDS[c.id].fx.inHand.reel;
      return m;
    },
    flingCdMult(s) { return s.powers.thousand?.flingCdMult ?? 1; },
    ccDmgTaken(s) { return s.powers.opening?.ccDmgTaken ?? 0; },
    thorns(s) { return s.powers.sacred?.thorns ?? 0; },
    burnMods(s) { return s.powers.moltencore ? { dmgMult: s.powers.moltencore.burnDmgMult, fixedDecay: true } : null; },
  };
  function gainEnergy(s, n) {
    const max = deckModsFrom(s.items).energyMax;
    s.energy = Math.min(max, Math.round((s.energy + n) * 4) / 4); // 精度 0.25，UI 用分段灯条显示
  }
  function bumpImmolate(s) { const p = s.powers.immolate; p.stacks = Math.min(p.maxStacks, (p.stacks ?? 0) + 1); }

  // ---------------------------------------------------------------- 牌组构筑（局外 → 局内）
  function starterDeck(charId) { return (STARTER_DECKS[charId] ?? STARTER_DECKS.hammer).map(id => ({ id, up: false })); }
  function charPool(charId) { return Object.values(CARDS).filter(c => c.char === charId && c.rarity !== 'starter'); }
  const COLORLESS = () => Object.values(CARDS).filter(c => c.arch === 'colorless');
  const CARD_RARITY_ODDS = {
    normal: { common: 0.60, uncommon: 0.37, rare: 0.03 },
    elite: { common: 0.50, uncommon: 0.40, rare: 0.10 },
    boss: { common: 0, uncommon: 0, rare: 1 },
    shop: { common: 0.54, uncommon: 0.37, rare: 0.09 },
  };
  function pickRarity(odds, rng, luck = 0) {
    let r = rng();
    const rare = odds.rare + 0.03 * luck, unc = odds.uncommon + 0.05 * luck;
    if (r < rare) return 'rare';
    if (r < rare + unc) return 'uncommon';
    return 'common';
  }
  // 战后卡牌奖励：三选一（或跳过拿金币）；同一组不重复；约 10% 换成无色牌
  function rollCardReward(charId, rng, { kind = 'normal', luck = 0, n = 3, owned = [], allowColorless = true } = {}) {
    const pool = charPool(charId), colorless = COLORLESS();
    const picks = [];
    let guard = 0;
    while (picks.length < n && guard++ < 200) {
      const rarity = pickRarity(CARD_RARITY_ODDS[kind] ?? CARD_RARITY_ODDS.normal, rng, luck);
      const src = allowColorless && rng() < 0.1 ? colorless : pool;
      let cands = src.filter(c => c.rarity === rarity && !picks.includes(c.id));
      if (!cands.length && kind === 'boss') cands = pool.filter(c => c.rarity === 'rare' && !picks.includes(c.id));
      if (!cands.length) cands = src.filter(c => !picks.includes(c.id) && c.rarity !== 'curse');
      if (!cands.length) continue;
      // 偏向已经拿过的同流派（构筑整体性）：同 arch 权重 ×1.6
      const archs = new Set(owned.map(o => CARDS[o.id ?? o]?.arch));
      const w = cands.map(c => (archs.has(c.arch) ? 1.6 : 1));
      let t = rng() * w.reduce((a, b) => a + b, 0), k = 0;
      while ((t -= w[k]) > 0 && k < cands.length - 1) k++;
      picks.push(cands[k].id);
    }
    return picks;
  }
  const CARD_PRICE = { common: 45, uncommon: 70, rare: 140 };
  function cardPrice(id, stage = 0) { return Math.round((CARD_PRICE[CARDS[id]?.rarity] ?? 60) * TUNING.stageMult[stage]); }
  function removeCardPrice(timesRemoved = 0, items = []) {
    const base = TUNING.removeCardBase + TUNING.removeCardStep * timesRemoved;
    return Math.round(base * Math.max(0, 1 - (itemMods(items).removeDiscount ?? 0)));
  }
  const ITEM_PRICE = { common: [50, 80], rare: [120, 180], mythic: [300, 500] };
  function itemPrice(id, stage = 0, rng = Math.random) {
    const [lo, hi] = ITEM_PRICE[ITEMS[id]?.rarity] ?? [60, 90];
    return Math.round((lo + (hi - lo) * rng()) * TUNING.stageMult[stage] / 5) * 5;
  }
  const ITEM_RARITY_W = { common: 1, rare: 0.55, mythic: 0.08 };
  // 道具池：treasure 长明灯室 / shop 商店 / boss Boss 二选一 / deal 灯油交易；同一局不重复出
  function rollItems(pool, rng, { n = 1, owned = [], luck = 0, exclude = [] } = {}) {
    const seen = new Set([...owned, ...exclude]);
    const out = [];
    for (let i = 0; i < n; i++) {
      const cands = Object.values(ITEMS).filter(it => it.pool.includes(pool) && !seen.has(it.id));
      if (!cands.length) break;
      const w = cands.map(it => (ITEM_RARITY_W[it.rarity] ?? 0.5) * (it.rarity !== 'common' ? 1 + 0.25 * luck : 1) * (pool === 'boss' && it.rarity === 'mythic' ? 4 : 1));
      let t = rng() * w.reduce((a, b) => a + b, 0), k = 0;
      while ((t -= w[k]) > 0 && k < cands.length - 1) k++;
      out.push(cands[k].id); seen.add(cands[k].id);
    }
    return out;
  }
  // 商店货架：3 张本角色牌 + 1 张无色 + 2 件道具 + 删牌服务；随机一张牌半价
  function rollShop(charId, stage, rng, { owned = [], items = [], luck = 0, removed = 0 } = {}) {
    const cards = rollCardReward(charId, rng, { kind: 'shop', luck, n: 3, owned, allowColorless: false });
    const cl = COLORLESS().filter(c => c.rarity !== 'curse');
    cards.push(cl[Math.floor(rng() * cl.length)].id);
    const sale = Math.floor(rng() * cards.length);
    const cardOffers = cards.map((id, i) => ({ id, price: Math.round(cardPrice(id, stage) * (i === sale ? 0.5 : 1)), sale: i === sale }));
    const itemOffers = rollItems('shop', rng, { n: 2, owned: items, luck }).map(id => ({ id, price: itemPrice(id, stage, rng) }));
    return { cards: cardOffers, items: itemOffers, remove: removeCardPrice(removed, items) };
  }
  function upgradeCard(deck, index) { if (deck[index] && CARDS[deck[index].id]?.up) deck[index].up = true; return deck; }
  // extra.deep：井深规则塞的，洗不掉
  function addCurse(deck, id, extra) { deck.push({ id, up: false, ...(extra ?? {}) }); return deck; }
  function discardCost(card) { return card.type === 'bless' ? 0 : card.discardCost ?? HAND.curseDiscardCost; }
  // 打完一场战斗：牌组里每张能洗的诅咒记一场，满 WASH_NEED 场换成对应的祝福。返回 [{ from, to }]
  function washCurses(deck) {
    const washed = [];
    deck.forEach((entry, index) => {
      if (CARDS[entry.id]?.type !== 'curse' || entry.deep || !CURSE_WASH[entry.id]) return;
      entry.wash = (entry.wash ?? 0) + 1;
      if (entry.wash < WASH_NEED) return;
      deck[index] = { id: CURSE_WASH[entry.id], up: false };
      washed.push({ from: entry.id, to: CURSE_WASH[entry.id] });
    });
    return washed;
  }
  // 还要几场洗净；洗不掉的返回 null
  function washLeft(entry) {
    if (CARDS[entry?.id]?.type !== 'curse' || entry.deep || !CURSE_WASH[entry.id]) return null;
    return Math.max(1, WASH_NEED - (entry.wash ?? 0));
  }


  // ---------------------------------------------------------------- 房间奖励对照（替换 v2 的三选一装备）
  const ROOM_REWARDS = {
    growth: { card: 'normal', item: null, gold: true },
    elite: { card: 'elite', item: 'treasure', gold: true },
    boss: { card: 'boss', item: 'boss2', gold: true },        // Boss：两件神话/稀有二选一 + 稀有卡三选一
    reliquary: { card: null, item: 'pedestal', gold: false },  // 长明灯室：每人一座展台，钩过来拿走 / 不拿给金币
    shrine: { card: null, item: 'deal', gold: false },         // 祭坛：灯油交易 2 选 1（付灯油上限）或离开
    camp: { options: ['rest', 'smith'] },                      // 营火：休息（补灯油）或 锻卡（升级 1 张）
    shop: { shop: true },
  };

  // ---------------------------------------------------------------- 第一段：四个角色共用的基础课
  // 一步一步来：上一步做完，下一步的提示和怪才出来。教的是所有人都要会的最基本操作：
  //   出钩 → 矿袋 → 甩矿 → 收钩途中甩 → 空钩打断（顺带讲灯油）→ 矿石挡弹
  // need：完成这一步要的计数（reels 拉回、bag 矿袋块数、kills 击败、reelFlings 收钩途中甩、interrupts 打断）
  // 文字里的 {aim}/{cast}/{fling} 按设备换成对应按键（键盘、鼠标、触屏、同屏各自的键位）
  // 出钩方向是钩子自己左右摆出来的，{aim} 只管甩矿往哪飞（castAngle / throwAngle），文案别写成「用{aim}瞄准出钩」
  const BASICS_STEPS = [
    { id: 'cast', goal: '拉回一块矿', need: { reels: 1 },
      text: '钩子会自己左右摆，摆到对准矿时按{cast}出钩，钩到会自己拉回来；钩空了要缓半秒。{aim}不管出钩，只管甩矿方向。' },
    { id: 'bag', goal: '把矿袋装满', need: { bag: 3 },
      text: '拉回的矿进矿袋，最多装 3 块（矿渣最多 2 块），袋里的矿已经算进金库。再拉两块，把矿袋装满。' },
    { id: 'throw', goal: '甩矿打倒它', need: { kills: 1 }, monster: { kind: 'melee', hp: 10, dmg: 1, speed: 0.55 },
      text: '有东西爬上来了！用{aim}对准它，按{fling}把袋里最上面那块矿砸过去。甩出去的矿要从金库扣掉它的钱；空钩打怪不疼。' },
    // 收钩要先拉 0.4 秒才能甩，近处的矿一下就到手了：这一步在深处放矿，收钩也放慢一半，留够按键的时间
    { id: 'reelFling', goal: '收钩途中甩一次', need: { reelFlings: 1, kills: 1 }, monster: { kind: 'melee', hp: 12, dmg: 1, speed: 0.45 },
      slowReel: 0.5, oreRange: 290,
      text: '不用等矿进袋：钩住深处的矿，往回拉一小段后按{fling}，矿直接从钩子上飞出去。这一步收钩会慢一些，用这招打倒它。' },
    { id: 'interrupt', goal: '空钩打断蓄力', need: { interrupts: 1, kills: 1 }, monster: { kind: 'charger', hp: 14, dmg: 1, windup: 2.6, speed: 0.8 },
      text: '它停下来蓄力了！钩子摆到它那边时出空钩，就能打断（空钩没伤害，但能救命）。被打中掉的是灯油，灯油见底就倒下。' },
    { id: 'block', goal: '挡一发再打倒它', need: { oreBlocks: 1, kills: 1 }, monster: { kind: 'ranged', hp: 14, dmg: 1, windup: 1.8 },
      text: '远程怪在瞄你。矿袋里有矿时，飞来的弹会先砸碎最上面那块，替你挡下这一发。袋里留着矿先挡一发，再砸倒它。' },
  ];
  const BASICS_ORES = [
    { size: 'medium', rarity: 'common', dx: 0, depth: 135 }, { size: 'small', rarity: 'common', dx: -75, depth: 165 },
    { size: 'slag', rarity: 'common', dx: 75, depth: 150 }, { size: 'medium', rarity: 'common', dx: -35, depth: 225 },
    { size: 'small', rarity: 'common', dx: 50, depth: 230 },
  ];
  const basics = name => ({
    name, teaches: '出钩、矿袋、甩矿、收钩途中甩、打断、挡弹', deck: null, steps: BASICS_STEPS,
    ores: BASICS_ORES, monsters: BASICS_STEPS.filter(step => step.monster).map(step => step.monster),
    objective: { steps: BASICS_STEPS.length }, hints: [], reward: { gold: 4 },
  });

  // ---------------------------------------------------------------- 隐性教学关（每个角色自己的第二、三关）
  // 联机：每人一条「自己的道」（顶台正下方一列），教学怪 ownerSlot = 本人，只追本人；队友可以帮打。
  //       每条道的目标完成 = 该玩家完成；全员完成才清房。先完成的人显示「已完成 · 等待队友」，并在自己的道上冒一块金矿奖励。
  //       训练期间灯油最低 1（沿用 oilFloor），不会死。
  // ores: dx 相对本人顶台的水平偏移，depth 深度；monsters: kind melee/ranged/charger/armored，hp/dmg/windup(秒)/delay(出场秒)
  // deck: null = 本关不显示卡牌栏；hints: 按 when 触发的提示条（start / event 名）
  const TUTORIALS = {
    ledger: [
      basics('验矿台'),
      {
        name: '矿票', teaches: '矿能、手牌、标价；矿渣能挡远程', deck: ['strike', 'strike', 'l_assay', 'guard'],
        ores: [{ size: 'medium', rarity: 'common', dx: -40, depth: 160 }, { size: 'slag', rarity: 'common', dx: 50, depth: 110 }, { size: 'medium', rarity: 'common', dx: 90, depth: 200 }],
        monsters: [{ kind: 'ranged', hp: 21, dmg: 2, windup: 1.6, delay: 4 }, { kind: 'ranged', hp: 21, dmg: 2, windup: 1.6, delay: 9 }],
        objective: { kills: 2 },
        hints: [
          { when: 'start', text: '收回矿石攒矿能（左下角的灯，中矿 +1、矿渣 +0.5）。按 1/2/3 或点卡牌打出。' },
          { when: 'energy1', text: '「标价」：给怪挂上价签，打它更痛，死了掉金币。' },
          { when: 'windup', text: '远程怪在蓄力！钩着一块矿渣不放，矿渣会替你挡下这一发。' },
          { when: 'shuffle', text: '牌打完会洗回来——这就是你的工具包。' },
        ],
        reward: { gold: 6 },
      },
      {
        name: '赊账', teaches: '完整起始牌组、调度、拾取道具、第一次选牌', deck: 'starter', pedestal: 'it_mark',
        ores: [{ size: 'medium', rarity: 'tnt', dx: -70, depth: 180 }, { size: 'medium', rarity: 'common', dx: 30, depth: 150 }, { size: 'small', rarity: 'common', dx: 80, depth: 220 }],
        monsters: [{ kind: 'melee', hp: 18, dmg: 2, delay: 3, count: 2 }, { kind: 'melee', hp: 38, dmg: 3, delay: 10, elite: true }],
        objective: { kills: 3, pedestal: true },
        hints: [
          { when: 'start', text: '展台上有件道具，把它钩过来就是你的。道具会改变你甩出去的矿。' },
          { when: 'pedestal', text: '「估价签」：以后每一甩都自动标价。钱越多越能打——这就是账本的路子。' },
          { when: 'card', text: '「调度」：给最缺矿的队友（或你自己）送一块矿渣。' },
          { when: 'clear', text: '清场后第一次选牌：三张里点一张加进牌组；不想要就跳过拿金币。' },
        ],
        reward: { gold: 8, cardReward: 'normal' },
      },
    ],
    hammer: [
      basics('塌方口'),
      {
        name: '爆破间', teaches: '矿能、手牌、蓄力；空钩打断蓄力', deck: ['strike', 'strike', 'h_prime', 'guard'],
        ores: [{ size: 'large', rarity: 'common', dx: -50, depth: 160 }, { size: 'medium', rarity: 'common', dx: 60, depth: 140 }, { size: 'large', rarity: 'common', dx: 90, depth: 230 }],
        monsters: [{ kind: 'charger', hp: 26, dmg: 2, windup: 2.2, delay: 4 }],
        objective: { kills: 1, interrupts: 1 },
        hints: [
          { when: 'start', text: '收回一块矿 +1 矿能，大矿 +1.25。按 1/2/3 或点卡牌打出。' },
          { when: 'energy1', text: '「蓄力」：下一甩 +60%，甩大矿还会裂开它的护甲。' },
          { when: 'windup', text: '它在蓄力冲撞！空钩打它一下能打断——空钩没伤害，但能救命。' },
        ],
        reward: { gold: 6 },
      },
      {
        name: '血契', teaches: '完整起始牌组、付灯油换爆发、拾取灼痕道具、裂纹打铁甲', deck: 'starter', pedestal: 'it_ember',
        ores: [{ size: 'large', rarity: 'common', dx: -40, depth: 150 }, { size: 'large', rarity: 'tnt', dx: 70, depth: 200 }, { size: 'medium', rarity: 'common', dx: 10, depth: 240 }],
        monsters: [{ kind: 'melee', hp: 18, dmg: 2, delay: 3 }, { kind: 'armored', hp: 42, dmg: 3, delay: 9, elite: true, armorVsSmall: 0.5 }],
        objective: { kills: 2, pedestal: true },
        hints: [
          { when: 'start', text: '展台上的「灼铁钩头」——钩过来，以后每一甩都会点燃目标。' },
          { when: 'card', text: '「血契」：烧掉 8 灯油，下一甩 +80% 而且能提前甩。命换伤害。' },
          { when: 'elite', text: '铁甲怪不怕小矿。用大矿砸它，裂纹会让下一击更痛。' },
          { when: 'clear', text: '清场后第一次选牌：三张里点一张加进牌组；不想要就跳过拿金币。' },
        ],
        reward: { gold: 8, cardReward: 'normal' },
      },
    ],
    scout: [
      basics('回声坑道'),
      {
        name: '截击', teaches: '矿能、手牌、截击；打断远程蓄力', deck: ['strike', 'strike', 's_snap', 'guard'],
        ores: [{ size: 'small', rarity: 'common', dx: -50, depth: 140 }, { size: 'medium', rarity: 'common', dx: 30, depth: 180 }, { size: 'small', rarity: 'common', dx: 80, depth: 130 }],
        monsters: [{ kind: 'ranged', hp: 16, dmg: 2, windup: 1.8, delay: 4, count: 2, stagger: 5 }],
        objective: { kills: 2, interrupts: 1 },
        hints: [
          { when: 'start', text: '收回一块矿 +1 矿能，小矿 +0.5。按 1/2/3 或点卡牌打出。' },
          { when: 'windup', text: '远程怪在蓄力！打「截击」：甩出冷却清零、直线瞄准，下一甩无视免疫打断它。' },
          { when: 'interrupt', text: '打断成功 +0.5 矿能。截住它们的节奏，就是你的输出。' },
        ],
        reward: { gold: 6 },
      },
      {
        name: '连钩', teaches: '完整起始牌组、双线、拾取道具、连钩计数', deck: 'starter', pedestal: 'it_bounce',
        ores: [{ size: 'small', rarity: 'common', dx: -80, depth: 160 }, { size: 'small', rarity: 'common', dx: -60, depth: 175 }, { size: 'medium', rarity: 'crystal', dx: 50, depth: 200 }, { size: 'small', rarity: 'common', dx: 70, depth: 215 }],
        monsters: [{ kind: 'melee', hp: 14, dmg: 2, speed: 1.3, delay: 3, count: 2 }, { kind: 'melee', hp: 36, dmg: 3, speed: 1.5, delay: 10, elite: true }],
        objective: { kills: 3, pedestal: true },
        hints: [
          { when: 'start', text: '展台上的「弹簧爪」——钩过来，甩出去的矿会弹到下一只怪。' },
          { when: 'card', text: '「双线」：下一钩顺手带回旁边一块矿，两块一起甩。两块挨着的小矿，试试。' },
          { when: 'combo', text: '连着钩中会叠「连钩」，空钩或挨打清零。' },
          { when: 'clear', text: '清场后第一次选牌：三张里点一张加进牌组；不想要就跳过拿金币。' },
        ],
        reward: { gold: 8, cardReward: 'normal' },
      },
    ],
    keeper: [
      basics('灯房'),
      {
        name: '急救手册', teaches: '矿能、手牌、急救输油；灯罩挡伤', deck: ['strike', 'guard', 'k_aid', 'guard'],
        ores: [{ size: 'medium', rarity: 'common', dx: -60, depth: 150 }, { size: 'medium', rarity: 'common', dx: 20, depth: 190 }, { size: 'small', rarity: 'common', dx: 80, depth: 140 }],
        monsters: [{ kind: 'ranged', hp: 18, dmg: 3, windup: 1.6, delay: 3, count: 2, stagger: 1, focusLowest: true }],
        objective: { kills: 2, shieldBlock: 1 },
        hints: [
          { when: 'start', text: '收回一块中矿 +1 矿能（小矿 +0.5）。按 1/2/3 或点卡牌打出。' },
          { when: 'windup', text: '两只远程一起瞄准！先打「灯罩」或「急救输油」挡住这一轮。' },
          { when: 'teammate', text: '联机时「急救输油」会自动给灯油最低的队友，不扣你自己的。' },
        ],
        reward: { gold: 6 },
      },
      {
        name: '定身锚', teaches: '完整起始牌组、定身、拾取道具、定住再打', deck: 'starter', pedestal: 'it_frost',
        ores: [{ size: 'medium', rarity: 'common', dx: -50, depth: 160 }, { size: 'large', rarity: 'common', dx: 40, depth: 140 }, { size: 'medium', rarity: 'crystal', dx: 90, depth: 220 }],
        monsters: [{ kind: 'melee', hp: 18, dmg: 2, delay: 3 }, { kind: 'charger', hp: 40, dmg: 3, windup: 1.4, speed: 1.6, delay: 9, elite: true }],
        objective: { kills: 2, pedestal: true },
        hints: [
          { when: 'start', text: '展台上的「冰晶涂层」——钩过来，甩中的怪会减速。' },
          { when: 'elite', text: '冲锋怪来了！打「定身锚」定住它，被定住的怪受伤 +25%。' },
          { when: 'clear', text: '清场后第一次选牌：三张里点一张加进牌组；不想要就跳过拿金币。' },
        ],
        reward: { gold: 8, cardReward: 'normal' },
      },
    ],
    drill: [
      basics('凿岩巷道'),
      {
        name: '炮眼', teaches: '矿能、手牌、长钻；钩子钻得穿岩石，钩得越远甩得越疼', deck: ['strike', 'strike', 'd_bore', 'guard'],
        ores: [{ size: 'medium', rarity: 'common', dx: -60, depth: 250 }, { size: 'medium', rarity: 'common', dx: 40, depth: 260 }, { size: 'small', rarity: 'common', dx: 90, depth: 150 }],
        rocks: [{ dx: -45, depth: 150, r: 20 }, { dx: 30, depth: 160, r: 22 }],
        monsters: [{ kind: 'melee', hp: 18, dmg: 2, delay: 4, count: 2, stagger: 4 }],
        objective: { kills: 2, drills: 1 },
        hints: [
          { when: 'start', text: '钻头的钩子能钻穿岩石。瞄准岩石后面的矿，直接钩过去。' },
          { when: 'drill', text: '钻穿了！钩得越远，这块矿甩出去越疼（每 100 远 +8%）。' },
          { when: 'energy1', text: '「长钻」：下一甩穿透一只怪，钩得远还能再加伤。' },
        ],
        reward: { gold: 6 },
      },
      {
        name: '开山', teaches: '完整起始牌组、开凿、拾取道具、裂纹打铁甲', deck: 'starter', pedestal: 'it_crackwedge',
        ores: [{ size: 'medium', rarity: 'common', dx: -70, depth: 230 }, { size: 'large', rarity: 'common', dx: 60, depth: 250 }, { size: 'small', rarity: 'common', dx: 10, depth: 140 }],
        rocks: [{ dx: -20, depth: 180, r: 22 }, { dx: 80, depth: 170, r: 18 }],
        monsters: [{ kind: 'melee', hp: 18, dmg: 2, delay: 3, count: 2 }, { kind: 'armored', hp: 40, dmg: 3, delay: 10, elite: true, armorVsSmall: 0.5 }],
        objective: { kills: 3, pedestal: true },
        hints: [
          { when: 'start', text: '展台上的「裂岩楔」——钩过来，甩出的矿每次命中都挂一层裂纹，下一甩更疼。' },
          { when: 'card', text: '「开凿」：从最近的岩石上凿下一块矿渣，不怕没矿可钩。' },
          { when: 'elite', text: '铁甲怪不怕小矿。挑远处的大矿钩回来砸它，裂纹叠上去更快。' },
          { when: 'clear', text: '清场后第一次选牌：三张里点一张加进牌组；不想要就跳过拿金币。' },
        ],
        reward: { gold: 8, cardReward: 'normal' },
      },
    ],
  };
  // 第三关拿到的展台道具是否进背包：是（这就是以撒层的第一件），第 3 关结束的卡牌奖励是第一次「尖塔三选一」
  function tutorialDeck(charId, round) {
    const t = TUTORIALS[charId]?.[round];
    if (!t || !t.deck) return null;
    if (t.deck === 'starter') return starterDeck(charId);
    return t.deck.map(id => ({ id, up: false }));
  }

  // 角色被动在 v3 的调整（index.html CHARACTERS 里改；其余沿用）
  const CHARACTER_V3 = {
    keeper: { pulseSlow: { radius: 80, sec: 1.5, pct: 0.3 }, note: '出钩暖光脉冲额外给半径 80 内敌人减速 30% 持续 1.5 秒（减速中受伤 +10%，配合破绽/冰晶/千钧锚）' },
    hammer: { throwDmgAdd: 0.25, note: '直击加成 +35% → +25%（其余 cast .70 / reel .75 / pull 1.40 不变）；大矿只给 1.25 矿能' },
    scout: { note: '不变（cast 1.35 / reel 1.30 / fling .45 / 打断冷却 -25%）' },
    ledger: { note: '不变（reel .85 / 估价）' },
    drill: { note: '新角色：钩子钻穿岩石/石柱/岩层（门、金库墙照挡）；甩出的矿按钩出去多远加伤 每 100 +8%，最多 +40%；reel .90 / pull 1.10' },
  };
  // 怪物血量系数（相对现有 MONSTER_BALANCE，所有人数同乘；精英按普通怪系数）—— tools/build-v3-sim.mjs --calibrate 得出
  const MONSTER_HP_MULT = { normal: [2.0, 1.8, 2.2], elite: [2.0, 1.8, 2.2], boss: [2.6, 2.6, 2.2] };

  const MinerBuildV3 = {
    CHARACTER_V3, MONSTER_HP_MULT,
    VERSION: 3, ENERGY, HAND, TUNING, FAMILIES, FAMILY_IDS, TRANSFORMS, TRANSFORM_NEED,
    CARDS, STARTER_DECKS, CHAR_ARCHETYPES, cardData, ITEMS, itemMods, setResolver, lookupItem, familyCounts, transformationsOf,
    ORE_DMG, RARITY_MULT, composeThrow, throwDamage, burnTick, deckModsFrom, newDeckState, Deck, starterDeck, charPool,
    CARD_RARITY_ODDS, rollCardReward, cardPrice, removeCardPrice, itemPrice, rollItems, rollShop, upgradeCard, addCurse,
    CURSE_WASH, WASH_NEED, CURSE_IDS, BLESS_IDS, washCurses, washLeft, discardCost,
    ROOM_REWARDS, TUTORIALS, tutorialDeck,
  };
  if (typeof module === 'object' && module.exports) module.exports = MinerBuildV3;
  else globalThis.MinerBuildV3 = MinerBuildV3;
})();
