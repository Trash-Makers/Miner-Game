// 深坑掘金团 · 成长系统 v5（第一阶段）
// 挂在 v4 之上：装备效果、触发器、合成一甩全部沿用 v4/v3，这里只换「怎么拿、怎么生效、怎么成长」。
// - 开局人人一样，没有任何选择分支
// - 被动装备按部位穿：钩头 / 钩索 / 手套 / 矿灯 / 背包 / 护符 ×2，拿到就穿上；同部位顶掉旧的（旧的折价卖掉）
// - 同一件再拿到一次 → 金色（数值 ×1.5，层数类向上取整）
// - 天赋点：红（蛮力）蓝（巧技）绿（坚守）。每点有小加成；同色 3/6/9 点各选一个关键天赋；10 点自动精通
// - 同色天赋点还会放大该颜色装备的数值（每点 +4%，最多 +40%）
// - 关键词共鸣：同关键词 2/4/6 件（关键天赋也算）逐级生效；两个关键词都 ≥2 时触发联动
// - 付灯油的通用回报：血债回流（命中时把刚付的灯油要回来一部分）、沸血（带血契关键词时攒满一次爆发）
// 浏览器：在 miner-build-v4.js 之后加载，挂 globalThis.MinerBuildV5
// Node：const V5 = require('./miner-build-v5.js')
(function () {
  'use strict';
  const V3 = (typeof globalThis !== 'undefined' && globalThis.MinerBuildV3) ||
    (typeof require === 'function' ? require('./miner-build-v3.js') : null);
  const V4 = (typeof globalThis !== 'undefined' && globalThis.MinerBuildV4) ||
    (typeof require === 'function' ? require('./miner-build-v4.js') : null);
  if (!V3 || !V4) throw new Error('miner-build-v5.js 需要先加载 miner-build-v3.js 和 miner-build-v4.js');
  const { GEAR } = V4;

  const on = (ev, fx, extra = {}) => ({ ev, fx: Array.isArray(fx) ? fx : [fx], ...extra });
  const E = (type, value) => ({ type, value });
  const q4 = n => Math.round(n * 4) / 4;
  const r3 = n => Math.round(n * 1000) / 1000;
  const r2 = n => Math.round(n * 100) / 100;

  // ---------------------------------------------------------------- 部位 / 颜色 / 关键词
  const SLOTS = ['head', 'rope', 'glove', 'lamp', 'pack', 'charm1', 'charm2'];
  const SLOT_NAME = { head: '钩头', rope: '钩索', glove: '手套', lamp: '矿灯', pack: '背包', charm: '护符', charm1: '护符', charm2: '护符' };
  const COLORS = {
    red: { name: '蛮力', short: '红', color: '#e0583c', keys: ['heavy', 'blood', 'blast'], perPoint: '直击 +3%，灯油上限 +2' },
    blue: { name: '巧技', short: '蓝', color: '#5fb8ff', keys: ['combo', 'bounce', 'snipe'], perPoint: '出钩、收钩 +4%，甩出冷却 -3%' },
    green: { name: '坚守', short: '绿', color: '#7bd389', keys: ['lamp', 'anchor', 'soul'], perPoint: '灯油上限 +3，受到伤害 -2%' },
    none: { name: '无色', short: '无', color: '#f2c94c', keys: ['gold', 'debt', 'luck'], perPoint: '' },
  };
  const TALENT_COLORS = ['red', 'blue', 'green'];
  const KEYWORDS = {
    heavy: { name: '重击', color: 'red', tag: '大矿 · 裂纹' },
    blood: { name: '血契', color: 'red', tag: '付灯油 · 血债回流 · 沸血' },
    blast: { name: '爆破', color: 'red', tag: '引信 · 炸开' },
    combo: { name: '连钩', color: 'blue', tag: '连击 · 幻影 · 快甩' },
    bounce: { name: '弹射', color: 'blue', tag: '弹射 · 穿透 · 回旋' },
    snipe: { name: '截击', color: 'blue', tag: '打断 · 电链' },
    lamp: { name: '护灯', color: 'green', tag: '灯罩 · 护队' },
    anchor: { name: '锚定', color: 'green', tag: '定身 · 控场增伤' },
    soul: { name: '引魂', color: 'green', tag: '魂仆' },
    gold: { name: '点金', color: 'none', tag: '金币 · 收益' },
    debt: { name: '信贷', color: 'none', tag: '借钱打架' },
    luck: { name: '赌运', color: 'none', tag: '以小博大' },
  };
  const FACTION_KW = { siege: 'heavy', rockfall: 'heavy', blood: 'blood', supply: 'blast', pack: 'combo', ricochet: 'bounce',
    snipe: 'snipe', sanct: 'lamp', anchor: 'anchor', soul: 'soul', auction: 'gold', credit: 'debt' };

  // 被动装备的部位（没列的被动按护符算）
  const SLOT_TABLE = {
    head: 'si_wedge si_splash si_drill bl_hook bl_eternal rf_catapult pk_light pk_whip sn_wire sn_magnet rc_bit rc_prism an_frost so_crown au_tag su_fuse cr_collector n_tooth',
    rope: 'si_rope si_frame rf_shoulder pk_twin sn_scope sn_cell rc_spring rc_return an_chain an_heavy so_mole au_ticket su_slip n_map',
    glove: 'si_maul si_ram bl_glove bl_bleeder rf_sack pk_wrist pk_thousand sn_hawk rc_boomer rc_echo sa_recoil an_lens so_fire au_interest au_finger au_midas su_core cr_lever n_roulette',
    lamp: 'si_boots bl_vial rf_armor sn_coat rc_plate sa_shade sa_helmet sa_lamp an_bell so_lamp pk_pelt su_vest au_safe',
    pack: 'bl_urn bl_vent bl_leech rf_mason rf_hail rf_weight pk_beat sn_whistle rc_pong sa_warm sa_kit an_choke so_lure so_bag au_lens su_cart su_table cr_install cr_deposit cr_card n_double n_piggy n_scav n_sieve n_recycle',
  };
  const SLOT_OF = {};
  for (const [slot, list] of Object.entries(SLOT_TABLE)) for (const id of list.split(' ')) SLOT_OF[id] = slot;

  // ---------------------------------------------------------------- 新装备（补血契的回血和收尾、补几个部位的空缺）
  const TIER_RARITY = { 1: 'common', 2: 'rare', 3: 'rare', 4: 'mythic' };
  function addGear(id, name, faction, tier, data, text) {
    GEAR[id] = { id, name, faction, char: V4.FACTIONS[faction].char, tier, kind: 'P', text, mods: {}, on: [], v5: true, ...data };
    V3.ITEMS[id] = { id, name, rarity: TIER_RARITY[tier], pool: ['v4'], tags: [], mods: GEAR[id].mods, text, tier, faction, v4: true };
  }
  addGear('bl_bleeder', '放血刀', 'blood', 2,
    { on: [on('fling', [E('payOil', 4), E('addLoad', { dmg: 0.6, burn: 3 })], { every: 3, when: { oilAbove: 0.4 } })] },
    '每第 3 甩（灯油高于 40% 时）付 4 灯油：这一甩伤害 +60%、挂 3 层灼痕。');
  addGear('bl_tungsten', '钨芯灯丝', 'blood', 3, { mods: { tungsten: 1 } }, '每次掉灯油少掉 1 点（付灯油也算）。');
  addGear('bl_leech', '吸油虱', 'blood', 1, { on: [on('kill', E('oil', 2), { when: { burning: true }, icd: 2 })] }, '击杀带灼痕的敌人回 2 灯油（每 2 秒最多一次）。');
  addGear('pk_pelt', '狼皮护肩', 'pack', 2, { mods: { comboDrPct: 0.15 }, on: [on('kill', E('oil', 1), { when: { comboAtLeast: 10 }, icd: 1 })] },
    '连击 ≥10 时受伤 -15%，击杀回 1 灯油（每秒一次）。');
  addGear('su_vest', '防爆背心', 'supply', 1, { mods: { dmgTaken: -0.06 }, on: [on('kill', E('shield', 4), { when: { blast: true } })] }, '受到伤害 -6%；炸死敌人时 +4 灯罩。');
  addGear('au_safe', '保险箱', 'auction', 2, { mods: { buyLife: 1 } }, '灯油见底时自动花 60 金换 25 灯油（每个房间一次）。');
  // 血油瓶补一条血债回流
  if (GEAR.bl_vial && !GEAR.bl_vial.mods.rallyWindow) {
    GEAR.bl_vial.mods = { ...GEAR.bl_vial.mods, rallyWindow: 1 };
    GEAR.bl_vial.text = '失去灯油 +0.25 矿能（每秒一次）；血债回流 +1 秒。';
    if (V3.ITEMS.bl_vial) { V3.ITEMS.bl_vial.mods = GEAR.bl_vial.mods; V3.ITEMS.bl_vial.text = GEAR.bl_vial.text; }
  }

  // ---------------------------------------------------------------- 局外解锁的装备
  // 第一次到达熔岩矿脊、雷光深渊，第一次通关，各解锁一组。只进解锁过的那名玩家的奖励和商店（rollGear 的 unlocked）。
  // 进度存在玩家自己的浏览器里；联机时开局前把自己的解锁告诉服务器。
  const UNLOCKS = {
    lava: { name: '熔岩装备', when: '第一次到达熔岩矿脊', gear: [] },
    storm: { name: '雷光装备', when: '第一次到达雷光深渊', gear: [] },
    clear: { name: '神话装备', when: '第一次通关', gear: [] },
  };
  function addUnlockGear(group, slot, id, name, faction, tier, data, text) {
    addGear(id, name, faction, tier, data, text);
    GEAR[id].unlock = group;
    V3.ITEMS[id].unlock = group;
    SLOT_OF[id] = slot;
    UNLOCKS[group].gear.push(id);
  }
  // 熔岩矿脊：灼痕、矿渣、热浪
  addUnlockGear('lava', 'head', 'lv_forge', '炉心钩头', 'blood', 2, { mods: { burn: 2, burnDmgMult: 0.25 } },
    '甩出的矿命中挂 2 层灼痕；你点的灼痕伤害 +25%。');
  addUnlockGear('lava', 'glove', 'lv_slag', '熔渣手套', 'supply', 2,
    { mods: { slagDmgPct: 0.4 }, on: [on('reel', E('energy', 0.25), { when: { kind: 'slag' }, icd: 1 })] },
    '甩出的矿渣伤害 +40%；拉回矿渣 +0.25 矿能（每秒最多一次）。');
  addUnlockGear('lava', 'charm', 'lv_heat', '热浪护符', 'pack', 2,
    { on: [on('fling', E('addLoad', { burn: 2 }), { when: { comboAtLeast: 8 } })] },
    '连击 ≥8 时，每一甩命中挂 2 层灼痕。');
  addUnlockGear('lava', 'lamp', 'lv_firecoat', '耐火矿灯', 'sanct', 2,
    { mods: { dmgTaken: -0.06 }, on: [on('oilLost', E('shield', 3), { icd: 3 })] },
    '受到伤害 -6%；掉灯油时 +3 灯罩（3 秒最多一次）。');
  // 雷光深渊：电链、弹射放电、萤灵、定身
  addUnlockGear('storm', 'rope', 'st_rod', '避雷钩索', 'snipe', 2,
    { mods: { chain: 1 }, on: [on('interrupt', E('charge', 1))] },
    '命中后电到旁边 1 个敌人（50%）；每次打断 +1 电荷。');
  addUnlockGear('storm', 'glove', 'st_coil', '雷鳗线圈', 'ricochet', 3,
    { on: [on('hit', E('dmgNearest', { dmg: 6, n: 1 }), { when: { bounce: true }, icd: 0.5 })] },
    '每次弹射命中，再电最近的 1 个敌人 6 点（0.5 秒最多一次）。');
  addUnlockGear('storm', 'lamp', 'st_wisp', '引雷萤灯', 'soul', 3,
    { on: [on('roomStart', [E('charge', 2), E('summon', { kind: 'wisp', n: 1 })])] },
    '每个房间开局 +2 电荷；炉心另唤出 1 只萤灵。');
  addUnlockGear('storm', 'charm', 'st_ground', '接地锚链', 'anchor', 2,
    { on: [on('interrupt', E('root', { sec: 1.2 }), { icd: 3 })] },
    '打断时定住最近的敌人 1.2 秒（3 秒最多一次）。');
  // 第一次通关：两件无色终阶
  addUnlockGear('clear', 'head', 'my_crown', '空灯王冠', 'neutral', 4,
    { mods: { maxOil: 15 }, on: [on('roomStart', E('teamShield', 8))] },
    '终阶：灯油上限 +15；每个房间开局全队 +8 灯罩。');
  addUnlockGear('clear', 'charm', 'my_oath', '掘金团誓约', 'neutral', 4,
    { mods: { dmgPct: 0.1 }, on: [on('roomStart', [E('energy', 1), E('teamEnergy', 0.5)])] },
    '终阶：直击 +10%；每个房间开局你 +1 矿能，队友各 +0.5 矿能。');
  const unlockList = list => (Array.isArray(list) ? list : String(list ?? '').split(','))
    .filter((key, i, all) => Object.hasOwn(UNLOCKS, key) && all.indexOf(key) === i);

  function kwOfGear(g) {
    if (!g) return null;
    if (g.faction === 'neutral') return g.gamble ? 'luck' : 'gold';
    return FACTION_KW[g.faction] ?? null;
  }
  const baseOf = id => { const s = String(id ?? ''); const i = s.indexOf('~'); return i < 0 ? s : s.slice(0, i); };
  const kwOf = id => kwOfGear(GEAR[baseOf(id)]);
  const colorOf = id => KEYWORDS[kwOf(id)]?.color ?? 'none';
  const slotOf = id => (GEAR[id]?.kind === 'P' ? SLOT_OF[id] ?? 'charm' : null);

  // ---------------------------------------------------------------- 变体（天赋加成 / 金色）：id = base~pct[g]
  const MULT_KEYS = new Set(['mult', 'flingCdMult']);
  const COUNT_KEYS = new Set(['crack', 'burn', 'fuse', 'price', 'chain', 'bounce', 'pierce', 'summonCap', 'crackMaxAdd', 'chargeMaxAdd',
    'priceMaxAdd', 'split', 'junkSplit', 'slagFuse', 'critterLure', 'crackSplash', 'detonateSpread', 'chargeOnDetonate', 'burnFloor',
    'handSize', 'energyMax', 'energyStart', 'rackSlots', 'burnThorns', 'burst', 'freeze', 'luck', 'rollFree', 'extraColorOre', 'tungsten']);
  const FLAG_KEYS = new Set(['largeAsMedium', 'burnTransfer', 'burnFixedDecay', 'junkAsLarge', 'junkNoCd', 'smallAsMedium', 'comboKeep',
    'returnOre', 'bounceNoDecay', 'shieldBreakPulse', 'ccCrack', 'midas', 'priceGoldMult', 'detonateChain', 'debtMult', 'bailout',
    'firstOreGamble', 'lowOilAt', 'rewardGamble', 'luckyRolls', 'buyLife', 'giant']);
  const VALUE_CAP = { twin: 0.9, echo: 0.9, every5Ghost: 1, summonRevive: 0.9, summonStatus: 1, debtForgive: 1, payFree: 0.6,
    shopDiscount: 0.5, homing: 1.5, comboDrPct: 0.4, dmgTaken: -0.5 };
  function capValue(key, v) {
    const c = VALUE_CAP[key]; if (c == null) return v;
    return c < 0 ? Math.max(c, v) : Math.min(c, v);
  }
  function scaleMods(mods, k, gk) {
    const out = {};
    for (const [key, v] of Object.entries(mods ?? {})) {
      if (typeof v !== 'number' || FLAG_KEYS.has(key)) { out[key] = v; continue; }
      if (MULT_KEYS.has(key)) { const x = 1 + (v - 1) * k * gk; out[key] = r3(key === 'flingCdMult' ? Math.max(0.4, x) : x); continue; }
      if (COUNT_KEYS.has(key)) { out[key] = gk > 1 ? Math.ceil(v * gk - 1e-9) : v; continue; }
      out[key] = capValue(key, Math.round(v * k * gk * 10000) / 10000);
    }
    return out;
  }
  function scaleFx(e, k, gk) {
    const v = e.value;
    switch (e.type) {
      case 'shield': case 'teamShield': case 'oil': case 'teamOil': case 'gold': return E(e.type, Math.max(1, Math.round(v * k * gk)));
      case 'dmgNearest': return E(e.type, { ...v, dmg: Math.round(v.dmg * k * gk) });
      case 'energy': return gk > 1 ? E('energy', q4(v * gk)) : e;
      case 'burnAll': case 'crackAll': return gk > 1 ? E(e.type, Math.ceil(v * gk - 1e-9)) : e;
      case 'root': case 'slow': return E(e.type, { ...v, sec: r2(v.sec * gk) });
      case 'interest': return E('interest', { pct: r3(v.pct * k * gk), max: Math.round(v.max * k * gk) });
      case 'debt': return E('debt', Math.round(v * gk));
      case 'addLoad': return v?.dmg != null ? E('addLoad', { ...v, dmg: r3(v.dmg * k * gk) }) : e;
      default: return e;
    }
  }
  function scaleTrigger(t, k, gk) {
    const out = { ...t, fx: t.fx.map(e => scaleFx(e, k, gk)) };
    if (t.chance != null) out.chance = Math.min(0.9, t.chance * gk);
    return out;
  }
  const VAR_RE = /^([A-Za-z0-9_]+)~(\d+)(g?)$/;
  const VARIANTS = new Map();
  function variantId(base, pct = 0, golden = false) { return !pct && !golden ? base : `${base}~${pct}${golden ? 'g' : ''}`; }
  function variantDef(id) {
    if (VARIANTS.has(id)) return VARIANTS.get(id);
    const m = VAR_RE.exec(id); const g = m && GEAR[m[1]];
    if (!g || g.kind !== 'P') return null;
    const pct = +m[2], golden = m[3] === 'g';
    const k = 1 + pct / 100, gk = golden ? 1.5 : 1;
    const def = { ...g, id, base: g.id, pct, golden, mods: scaleMods(g.mods, k, gk), on: (g.on ?? []).map(t => scaleTrigger(t, k, gk)) };
    const item = { ...(V3.ITEMS[g.id] ?? {}), id, name: g.name, rarity: TIER_RARITY[g.tier], pool: [], tags: [], mods: def.mods, text: g.text, tier: g.tier, faction: g.faction, v4: true, hidden: true };
    VARIANTS.set(id, { def, item });
    return VARIANTS.get(id);
  }

  // ---------------------------------------------------------------- 天赋（每点 / 关键天赋 / 精通）
  const TALENT_MAX = 10;
  const KEY_TIERS = [3, 6, 9];
  const PT_ITEMS = {
    v5_pt_red: { dmgPct: 0.03, maxOil: 2 },
    v5_pt_blue: { castPct: 0.04, reelPct: 0.04, flingCdMult: 0.97 },
    v5_pt_green: { maxOil: 3, dmgTaken: -0.02 },
  };
  const KS = {
    r3_heavy: { kw: 'heavy', name: '碎岩手', mods: { largeDmgPct: 0.2, crack: 1 }, text: '大矿伤害 +20%；甩出的矿 +1 裂纹。' },
    r3_blood: { kw: 'blood', name: '血债', mods: { rallyFromMonster: 0.5, rallyWindow: 2, rallyPer: 0.1, rallyCap: 0.2 },
      text: '被怪打掉的灯油有一半也记成血债；回流时间 +2 秒，每次命中多要回 10%，最多要回 80%。' },
    r3_blast: { kw: 'blast', name: '短引信', mods: { fuse: 1, fuseDmgPct: 0.2 }, text: '甩出的矿 +1 引信；引信爆炸伤害 +20%。' },
    r6_heavy: { kw: 'heavy', name: '裂山', mods: { crackPerAdd: 0.05, crackMaxAdd: 2 }, text: '每层裂纹增伤 15% → 20%；裂纹上限 +2。' },
    r6_blood: { kw: 'blood', name: '背水', mods: { lowOilDmg: 0.25, lowOilDrPct: 0.15, boilLess: 6 }, text: '灯油低于一半时直击 +25%、受到伤害 -15%；沸血只要 14 点就满。' },
    r6_blast: { kw: 'blast', name: '连环爆', mods: { detonateSpread: 1 }, on: [on('kill', E('shield', 4), { when: { blast: true } })], text: '引信爆炸把引信传给旁边的敌人；炸死敌人 +4 灯罩。' },
    r9_heavy: { kw: 'heavy', name: '山崩', mods: { mult: 1.15, largeAsMedium: 1 }, text: '直击 ×1.15；拉大矿和中矿一样快。' },
    r9_blood: { kw: 'blood', name: '血镰', mods: { boilReap: 1 }, text: '沸血爆发时再对最近的敌人造成 40 点伤害（随章节变强），多回 6 灯油。' },
    r9_blast: { kw: 'blast', name: '连锁雷管', mods: { fuseNeedLess: 1, fuseDmgPct: 0.3 }, text: '引信少 1 层就引爆；引信爆炸伤害 +30%。' },
    r10: { kw: null, name: '蛮力精通', mods: { critChance: 0.1 }, text: '直击有 10% 概率暴击（×2）。' },
    b3_combo: { kw: 'combo', name: '快手', mods: { comboDmgPct: 0.015 }, on: [on('fling', E('combo', 1))], text: '每次甩出 +1 连击；每层连击直击 +1.5%。' },
    b3_bounce: { kw: 'bounce', name: '橡皮钩', mods: { bounce: 1 }, text: '弹射 +1。' },
    b3_snipe: { kw: 'snipe', name: '抢拍', mods: { interruptCdReduce: 0.25 }, on: [on('interrupt', [E('shield', 4), E('energy', 0.25)])], text: '打断冷却 -25%；打断时 +4 灯罩、+0.25 矿能。' },
    b6_combo: { kw: 'combo', name: '双影', mods: { twin: 0.2 }, on: [on('kill', E('oil', 2), { when: { comboAtLeast: 10 }, icd: 1 })], text: '幻影 +20%；连击 ≥10 时击杀回 2 灯油（每秒最多一次）。' },
    b6_bounce: { kw: 'bounce', name: '穿堂', mods: { pierce: 1, bounceRamp: 0.1 }, on: [on('hit', E('shield', 1), { when: { bounce: true }, icd: 0.33 })], text: '穿透 +1；每次弹射伤害 +10%；弹射命中 +1 灯罩。' },
    b6_snipe: { kw: 'snipe', name: '蓄电', mods: { chain: 1, chargeMaxAdd: 2 }, on: [on('interrupt', E('charge', 2))], text: '命中多电 1 个敌人；电荷上限 +2；打断时 +2 电荷。' },
    b9_combo: { kw: 'combo', name: '千手', mods: { flingCdMult: 0.7, comboKeep: 1 }, text: '甩出冷却 -30%；挨打不断连击。' },
    b9_bounce: { kw: 'bounce', name: '回旋', mods: { bounceNoDecay: 1 }, text: '弹射伤害不衰减；弹完矿会飞回来。' },
    b9_snipe: { kw: 'snipe', name: '鹰眼', mods: { windupDmgPct: 0.5, homing: 0.5 }, text: '打正在蓄力的敌人 +50%；甩出的矿会追踪。' },
    b10: { kw: null, name: '巧技精通', mods: { echo: 0.2 }, text: '20% 概率再甩出一块回声矿。' },
    g3_lamp: { kw: 'lamp', name: '厚罩', mods: { shieldMaxAdd: 15 }, on: [on('timer', E('shield', 3), { every: 5 })], text: '灯罩上限 +15；每 5 秒 +3 灯罩。' },
    g3_anchor: { kw: 'anchor', name: '冰钩', mods: { freeze: 1, ccDmgPct: 0.2 }, text: '命中让敌人减速；对被控敌人 +20%。' },
    g3_soul: { kw: 'soul', name: '招魂', mods: { summonCap: 1 }, on: [on('reel', E('summon', { kind: 'skeleton', n: 1 }), { when: { id: ['skull', 'bones'] } })], text: '魂仆上限 +1；钩回骷髅或骨堆时唤出骸工。' },
    g6_lamp: { kw: 'lamp', name: '灯锤', mods: { shieldDmg: 0.006 }, text: '每点灯罩让直击 +0.6%。' },
    g6_anchor: { kw: 'anchor', name: '定海', mods: { ccDmgPct: 0.25 }, on: [on('timer', E('root', { sec: 1.5, target: 'threat' }), { every: 8 })], text: '每 8 秒定住最近的威胁 1.5 秒；对被控敌人 +25%。' },
    g6_soul: { kw: 'soul', name: '魂盾', mods: { summonDmg: 0.4 }, on: [on('summonDie', E('shield', 6))], text: '魂仆伤害 +40%；魂仆倒下时 +6 灯罩。' },
    g9_lamp: { kw: 'lamp', name: '圣灯', mods: { shieldBreakPulse: 1 }, on: [on('shieldBreak', E('teamShield', 8), { icd: 6 })], text: '灯罩被打破时震开周围敌人，并给全队 +8 灯罩（6 秒一次）。' },
    g9_anchor: { kw: 'anchor', name: '锁链', mods: { ccDmgPct: 0.4, rootAdd: 1 }, text: '对被控敌人 +40%；定身时间 +1 秒。' },
    g9_soul: { kw: 'soul', name: '魂潮', mods: { summonCap: 1, summonStatus: 0.5 }, text: '魂仆上限 +1；魂仆攻击有一半概率带上你的状态。' },
    g10: { kw: null, name: '坚守精通', mods: { cheatDeath: 1 }, text: '每个房间第一次灯油见底时留 1 点，并 +20 灯罩。' },
  };
  const COLOR_PREFIX = { red: 'r', blue: 'b', green: 'g' };
  const PREFIX_COLOR = { r: 'red', b: 'blue', g: 'green' };
  for (const [id, k] of Object.entries(KS)) { k.id = id; k.color = PREFIX_COLOR[id[0]]; k.tier = +id.slice(1).split('_')[0]; }
  const keystoneOptions = tierKey => Object.keys(KS).filter(id => id.startsWith(`${tierKey}_`));

  // ---------------------------------------------------------------- 关键词共鸣（2 / 4 / 6）
  const RES_NEED = [2, 4, 6];
  const RES = {
    heavy: [[{ crackMaxAdd: 1 }, '裂纹上限 +1'], [{ crackSplash: 1 }, '大矿命中把裂纹溅到旁边'], [{ crackPerAdd: 0.04 }, '每层裂纹再 +4%']],
    blood: [[{ rallyWindow: 1 }, '血债回流时间 +1 秒'], [{ boilDmg: 0.5 }, '沸血爆发伤害 +50%'], [{ payFree: 0.25 }, '付灯油有 25% 概率不扣']],
    blast: [[{ fuseRadiusAdd: 0.2 }, '引信爆炸范围 +20%'], [{}, '引爆时 +0.25 矿能', [on('detonate', E('energy', 0.25))]], [{ fuseDmgPct: 0.25 }, '引信爆炸伤害 +25%']],
    combo: [[{ twin: 0.1 }, '幻影 +10%'], [{ comboDmgPct: 0.01 }, '每层连击直击再 +1%'], [{ every5Ghost: 0.5 }, '每第 5 甩多一块幻影矿']],
    bounce: [[{ bounce: 1 }, '弹射 +1'], [{ pierce: 1 }, '穿透 +1'], [{ bounceNoDecay: 1 }, '弹射不衰减']],
    snipe: [[{ interruptCdReduce: 0.15 }, '打断冷却 -15%'], [{ chargeMaxAdd: 2 }, '电荷上限 +2'], [{ chain: 1 }, '命中多电 1 个敌人']],
    lamp: [[{ shieldMaxAdd: 10 }, '灯罩上限 +10'], [{ shieldRegen: 2 }, '每 3 秒 +2 灯罩'], [{ shieldBreakPulse: 1 }, '灯罩破时震开周围敌人']],
    anchor: [[{ rootAdd: 0.5 }, '定身 +0.5 秒'], [{ ccDmgPct: 0.1 }, '对被控敌人 +10%'], [{}, '每 12 秒定住全场 1 秒', [on('timer', E('root', { sec: 1, target: 'all' }), { every: 12 })]]],
    soul: [[{ summonCap: 1 }, '魂仆上限 +1'], [{ summonDmg: 0.3 }, '魂仆伤害 +30%'], [{ summonRevive: 0.3 }, '魂仆倒下 30% 概率站起来']],
    gold: [[{ goldPct: 0.1 }, '卖矿 +10%'], [{}, '清房时拿 5% 利息（最多 30）', [on('roomClear', E('interest', { pct: 0.05, max: 30 }))]], [{ dmgPer100Gold: 0.03 }, '每 100 金直击 +3%']],
    debt: [[{ debtInterest: -0.05 }, '利息 -5%'], [{ debtDmgCap: 0.2 }, '债务增伤上限 +20%'], [{ debtForgive: 0.5 }, '打倒 Boss 免掉一半债']],
    luck: [[{ rollFree: 1 }, '每个房间免费重掷 1 次'], [{ luck: 1 }, '奖励更容易出高阶'], [{ luckyRolls: 1 }, '概率判定掷两次取好的']],
  };
  // ---------------------------------------------------------------- 双关键词联动（两边都 ≥2 自动生效，不占格子）
  const DUOS = {
    duo_bloodblast: { keys: ['blood', 'blast'], name: '血雷管', mods: {}, on: [on('oilLost', E('fuseNearest', 1), { when: { paid: true } })], text: '每次付灯油，给最近的敌人挂 1 层引信。' },
    duo_heavyanchor: { keys: ['heavy', 'anchor'], name: '打桩', mods: { ccCrack: 1 }, text: '打被控的敌人额外挂 1 层裂纹。' },
    duo_combobounce: { keys: ['combo', 'bounce'], name: '乱弹', mods: {}, on: [on('fling', E('addLoad', { bounce: 1 }), { when: { comboAtLeast: 10 } })], text: '连击 ≥10 时每一甩弹射 +1。' },
    duo_snipelamp: { keys: ['snipe', 'lamp'], name: '护盾电容', mods: {}, on: [on('shieldBreak', E('dmgNearest', { dmg: 12, n: 3 }))], text: '灯罩被打破时电最近 3 个敌人 12 点。' },
    duo_soulblood: { keys: ['soul', 'blood'], name: '血祭', mods: {}, on: [on('summonDie', E('oil', 3))], text: '魂仆倒下时回 3 灯油。' },
    duo_goldheavy: { keys: ['gold', 'heavy'], name: '金锤', mods: { coloredDmgPct: 0.25 }, text: '甩彩矿伤害 +25%。' },
    duo_blastbounce: { keys: ['blast', 'bounce'], name: '连环雷', mods: { bounceFuse: 1 }, text: '弹射每打中一个敌人，给它挂 1 层引信。' },
    duo_snipeanchor: { keys: ['snipe', 'anchor'], name: '钉枪', mods: { interruptRoot: 1 }, text: '被你打断的敌人定身 1 秒。' },
    duo_heavylamp: { keys: ['heavy', 'lamp'], name: '铁灯', mods: {}, on: [on('fling', E('shield', 4), { when: { size: 'large' } })], text: '每甩出一块大矿 +4 灯罩。' },
    duo_soulanchor: { keys: ['soul', 'anchor'], name: '镇魂', mods: {}, on: [on('summonDie', E('root', { sec: 1, target: 'all' }), { icd: 6 })], text: '魂仆倒下时定住全场 1 秒（6 秒一次）。' },
    duo_debtblood: { keys: ['debt', 'blood'], name: '赊血', mods: {}, on: [on('oilLost', [E('oil', 2), E('debt', 3)], { when: { paid: true }, icd: 1 })], text: '付灯油时退回 2 油，记 3 债（每秒一次）。' },
    duo_luckcombo: { keys: ['luck', 'combo'], name: '手气', mods: {}, on: [on('fling', E('gamble', [[3, {}], [2, { energy: 1 }], [1, { addLoad: { mult: 2 } }]]), { every: 5, when: { comboAtLeast: 10 } })], text: '连击 ≥10 时每第 5 甩掷骰：1/3 +1 矿能，1/6 这一甩 ×2。' },
  };

  // 静态伪装备：每点天赋、关键天赋、共鸣、联动。注册进 v3 ITEMS（数值）；有触发器的走 v4 扩展（DEFS）
  const DEFS = {};
  function installStatic() {
    for (const [id, mods] of Object.entries(PT_ITEMS)) V3.ITEMS[id] = { id, name: `${COLORS[id.slice(6)].name}天赋`, rarity: 'common', pool: [], tags: [], mods, text: COLORS[id.slice(6)].perPoint, hidden: true };
    for (const [key, k] of Object.entries(KS)) {
      const id = `v5_ks_${key}`;
      V3.ITEMS[id] = { id, name: k.name, rarity: 'rare', pool: [], tags: [], mods: k.mods, text: k.text, hidden: true };
      DEFS[id] = { id, name: k.name, kind: 'P', mods: k.mods, on: k.on ?? [], text: k.text, v5: 'keystone' };
    }
    for (const [kw, levels] of Object.entries(RES)) levels.forEach(([mods, text, ons], i) => {
      const id = `v5_res_${kw}_${i + 1}`;
      V3.ITEMS[id] = { id, name: `${KEYWORDS[kw].name}共鸣 ${'Ⅰ Ⅱ Ⅲ'.split(' ')[i]}`, rarity: 'common', pool: [], tags: [], mods, text, hidden: true };
      DEFS[id] = { id, name: V3.ITEMS[id].name, kind: 'P', mods, on: ons ?? [], text, v5: 'resonance' };
    });
    for (const [key, d] of Object.entries(DUOS)) {
      const id = `v5_${key}`;
      V3.ITEMS[id] = { id, name: d.name, rarity: 'rare', pool: [], tags: [], mods: d.mods, text: d.text, hidden: true };
      DEFS[id] = { id, name: d.name, kind: 'P', mods: d.mods, on: d.on ?? [], text: d.text, v5: 'duo' };
    }
  }

  // ---------------------------------------------------------------- 装备架（v5）
  function newRack(owned = []) {
    const rack = V4.newRack([]);
    Object.assign(rack, {
      v5: true, equip: Object.fromEntries(SLOTS.map(s => [s, null])), golden: [],
      talent: { red: 0, blue: 0, green: 0, unspent: 0, earned: 0, keys: {}, pending: [] },
      rally: { pool: 0, back: 0, left: 0 }, boil: 0, boilReady: false, room: { cheat: false, safe: false },
    });
    for (const id of owned) if (GEAR[id]?.kind === 'A' || (!GEAR[id] && V3.ITEMS[id])) rack.owned.push(id);
    sync(rack);
    return rack;
  }
  const equipBases = rack => SLOTS.map(s => rack.equip[s]).filter(Boolean);
  const isGolden = (rack, id) => rack.golden.includes(id);
  function keystonesOf(rack) {
    const t = rack.talent;
    const ids = Object.values(t.keys);
    for (const c of TALENT_COLORS) if (t[c] >= TALENT_MAX) ids.push(`${COLOR_PREFIX[c]}10`);
    return ids;
  }
  function keywordCounts(rack) {
    const c = {};
    for (const id of equipBases(rack)) { const kw = kwOf(id); if (kw) c[kw] = (c[kw] ?? 0) + (GEAR[id].tier === 4 ? 2 : 1); }
    for (const key of keystonesOf(rack)) { const kw = KS[key]?.kw; if (kw) c[kw] = (c[kw] ?? 0) + 1; }
    return c;
  }
  function resonance(rack) {
    const out = {};
    for (const [kw, n] of Object.entries(keywordCounts(rack))) { const lv = RES_NEED.filter(t => n >= t).length; if (lv) out[kw] = lv; }
    return out;
  }
  function activeDuos(rack) {
    const c = keywordCounts(rack);
    return Object.keys(DUOS).filter(k => DUOS[k].keys.every(kw => (c[kw] ?? 0) >= 2));
  }
  function colorBonusPct(rack, id) {
    const t = rack.talent;
    const color = colorOf(id);
    const pts = color === 'none' ? Math.max(t.red, t.blue, t.green) : t[color] ?? 0;
    return Math.min(40, 4 * pts);
  }
  // rack.slots = 本房间实际生效的 id（v4 的 emit/tick 按它找触发器）
  function sync(rack) {
    const ids = equipBases(rack).map(id => variantId(id, colorBonusPct(rack, id), isGolden(rack, id)));
    for (const key of keystonesOf(rack)) ids.push(`v5_ks_${key}`);
    for (const [kw, lv] of Object.entries(resonance(rack))) for (let i = 1; i <= lv; i++) ids.push(`v5_res_${kw}_${i}`);
    for (const key of activeDuos(rack)) ids.push(`v5_${key}`);
    rack.slots = ids;
    rack.pile = [];
    return rack;
  }
  function equipped(rack) {
    const ids = ['v4_base', ...rack.slots];
    for (const c of TALENT_COLORS) for (let i = 0; i < rack.talent[c]; i++) ids.push(`v5_pt_${c}`);
    for (const id of rack.owned) if (!GEAR[id] && V3.ITEMS[id]) ids.push(id);
    return ids;
  }
  function gearSellValue(id, stage = 0, golden = false) {
    const [lo, hi] = V4.TIER_PRICE[GEAR[id]?.tier] ?? [45, 70];
    return Math.round((lo + hi) / 2 * 0.5 * (V3.TUNING.stageMult[Math.max(0, Math.min(2, stage))] ?? 1) * (golden ? 1.5 : 1) / 5) * 5;
  }
  // 预览：拿到这件会发生什么（界面用）
  function previewEquip(rack, id) {
    const g = GEAR[id];
    if (!g) return null;
    if (g.kind === 'A') return { kind: 'A', owned: rack.owned.includes(id) };
    const cur = SLOTS.find(s => rack.equip[s] === id);
    if (cur) return isGolden(rack, id) ? { kind: 'P', slot: cur, duplicate: true, sold: gearSellValue(id, rack.stage) } : { kind: 'P', slot: cur, golden: true };
    let slot = slotOf(id);
    if (slot === 'charm') {
      const t1 = GEAR[rack.equip.charm1]?.tier ?? 0, t2 = GEAR[rack.equip.charm2]?.tier ?? 0;
      slot = !rack.equip.charm1 ? 'charm1' : !rack.equip.charm2 ? 'charm2' : t2 < t1 ? 'charm2' : 'charm1';
    }
    const old = rack.equip[slot];
    return { kind: 'P', slot, replaced: old, sold: old ? gearSellValue(old, rack.stage, isGolden(rack, old)) : 0 };
  }
  // 穿上被动：同件 → 金色；同部位 → 顶掉旧的（返回折价 sold，游戏负责加金）
  function equip(rack, id) {
    const pv = previewEquip(rack, id);
    if (!pv || pv.kind !== 'P') return pv;
    if (pv.duplicate) return pv;
    if (pv.golden) { rack.golden.push(id); sync(rack); return pv; }
    if (pv.replaced) {
      rack.golden = rack.golden.filter(x => x !== pv.replaced);
      const i = rack.owned.indexOf(pv.replaced); if (i >= 0) rack.owned.splice(i, 1);
    }
    rack.equip[pv.slot] = id;
    rack.owned.push(id);
    sync(rack);
    return pv;
  }
  // 拿到一件装备（奖励、商店、展台、事件）：主动加进牌组；被动直接穿上
  function gainGear(rack, deckList, id, deckState) {
    const g = GEAR[id]; if (!g) return null;
    if (g.kind === 'A') {
      if (rack.owned.includes(id)) return null;
      rack.owned.push(id);
      deckList.push({ id: g.card, up: false, gear: id });
      return { kind: 'A' };
    }
    const res = equip(rack, id);
    if (deckState) deckState.items = equipped(rack);
    return res;
  }
  // 拆掉一件（事件拿走被动）
  function unequip(rack, id) {
    const base = baseOf(id);
    for (const s of SLOTS) if (rack.equip[s] === base) rack.equip[s] = null;
    rack.golden = rack.golden.filter(x => x !== base);
    rack.owned = rack.owned.filter(x => x !== base);
    sync(rack);
  }
  // ---------------------------------------------------------------- 天赋点
  function awardTalent(rack, n = 1) { rack.talent.unspent += n; rack.talent.earned += n; return rack.talent; }
  function spendTalent(rack, color) {
    const t = rack.talent;
    if (!TALENT_COLORS.includes(color) || t.unspent <= 0 || t[color] >= TALENT_MAX) return { ok: false };
    t[color]++; t.unspent--;
    let pending = null, mastery = false;
    if (KEY_TIERS.includes(t[color])) { pending = `${COLOR_PREFIX[color]}${t[color]}`; if (!t.keys[pending] && !t.pending.includes(pending)) t.pending.push(pending); }
    if (t[color] === TALENT_MAX) mastery = true;
    sync(rack);
    return { ok: true, pending, mastery };
  }
  function pickKeystone(rack, key) {
    const t = rack.talent;
    const tierKey = String(key).split('_')[0];
    if (!KS[key] || !t.pending.includes(tierKey) || t.keys[tierKey]) return { ok: false };
    t.keys[tierKey] = key;
    t.pending = t.pending.filter(x => x !== tierKey);
    sync(rack);
    return { ok: true };
  }
  // 商店「重洗天赋」：加过的点全部退回待分，关键天赋清空（待选的也清掉），精通跟着点数掉
  function respecTalent(rack) {
    const t = rack.talent;
    const spent = TALENT_COLORS.reduce((a, c) => a + t[c], 0);
    if (!spent) return { ok: false, refunded: 0 };
    for (const c of TALENT_COLORS) t[c] = 0;
    t.unspent += spent; t.keys = {}; t.pending = [];
    sync(rack);
    return { ok: true, refunded: spent };
  }
  const respecPrice = stage => 40 + 20 * Math.max(0, Math.min(2, stage | 0));
  // ---------------------------------------------------------------- 灯油见底（坚守精通 / 保险箱）
  function bailout(rack, ctx = {}) {
    const m = V4.modsOf(rack);
    if (m.cheatDeath && !rack.room.cheat) { rack.room.cheat = true; return [{ type: 'oil', value: 1 }, { type: 'shield', value: 20 }, { type: 'v5Note', value: '坚守精通：留住 1 点灯油' }]; }
    if (m.buyLife && !rack.room.safe && (ctx.gold ?? 0) >= 60) { rack.room.safe = true; return [{ type: 'goldCost', value: 60 }, { type: 'oil', value: 25 }, { type: 'v5Note', value: '保险箱：60 金换 25 灯油' }]; }
    return null;
  }
  // ---------------------------------------------------------------- 血债回流 / 沸血
  const RALLY = { window: 5, per: 0.2, cap: 0.6 };
  const BOIL = { need: 20, dmg: 0.5, heal: 6, reapDmg: 40, reapHeal: 6 };
  // amount 已经扣掉的灯油（付的，或者 rallyFromMonster 的那部分）
  function addRally(rack, amount, mods = V4.modsOf(rack)) {
    if (amount <= 0) return;
    const r = rack.rally;
    if (r.left <= 0) { r.pool = 0; r.back = 0; }
    r.pool += amount;
    r.left = RALLY.window + (mods.rallyWindow ?? 0);
  }
  // 主命中时调用，返回要回的灯油
  function rallyOnHit(rack, mods = V4.modsOf(rack)) {
    const r = rack.rally;
    if (r.left <= 0 || r.pool <= 0) return 0;
    const cap = Math.round(r.pool * (RALLY.cap + (mods.rallyCap ?? 0)));
    const give = Math.min(Math.max(1, Math.round(r.pool * (RALLY.per + (mods.rallyPer ?? 0)))), cap - r.back);
    if (give <= 0) return 0;
    r.back += give;
    return give;
  }
  function boilNeed(mods) { return Math.max(8, BOIL.need - (mods.boilLess ?? 0)); }
  function addBoil(rack, amount, mods = V4.modsOf(rack)) {
    if (amount <= 0 || !hasKeyword(rack, 'blood')) return false;
    const need = boilNeed(mods);
    rack.boil = Math.min(need, rack.boil + amount);
    if (rack.boil >= need && !rack.boilReady) { rack.boilReady = true; return true; }
    return false;
  }
  // 出手时：沸血满了就消耗掉，返回这一甩的加成
  function takeBoil(rack, mods = V4.modsOf(rack)) {
    if (!rack.boilReady) return null;
    rack.boilReady = false; rack.boil = 0;
    const reap = !!mods.boilReap;
    return { dmg: BOIL.dmg + (mods.boilDmg ?? 0), heal: BOIL.heal + (reap ? BOIL.reapHeal : 0), reap: reap ? BOIL.reapDmg : 0 };
  }
  function hasKeyword(rack, kw) { return (keywordCounts(rack)[kw] ?? 0) > 0; }
  function tick(rack, dt) { if (rack.rally.left > 0) { rack.rally.left = Math.max(0, rack.rally.left - dt); if (!rack.rally.left) { rack.rally.pool = 0; rack.rally.back = 0; } } }
  function prepare(rack, stage = 0) {
    rack.stage = stage; rack.banished = []; rack.banishedCards = []; rack.rolls = 0;
    rack.stacks = {}; rack.counters = {}; rack.timers = {}; rack.icd = {}; rack.wager = null; rack.firstOre = true; rack.bailoutUsed = false;
    rack.room = { cheat: false, safe: false };
    rack.rally = { pool: 0, back: 0, left: 0 };
    sync(rack);
  }

  // ---------------------------------------------------------------- 章节成长
  // 矿的基础伤害随章节涨；非矿伤害（灼痕、自动放电、引信、电击、血镰）涨得更多，跟上怪物血量
  const ORE_SCALE = [1, 1.25, 1.6];
  const FX_SCALE = [1, 1.6, 3.4];
  const oreScale = stage => ORE_SCALE[Math.max(0, Math.min(2, stage | 0))];
  const fxScale = stage => FX_SCALE[Math.max(0, Math.min(2, stage | 0))];
  const SUMMON_STAGE_V5 = { hp: [1, 1.6, 2.6], dmg: [1, 1.6, 3.4] };

  // ---------------------------------------------------------------- 奖励 / 商店（不锁职业，所有装备一个池）
  const CAPSTONE_NEED = 2;
  function rewardPool(rack, banished = [], unlocked = []) {
    const kwc = keywordCounts(rack);
    const ban = new Set(banished.map(baseOf));
    const open = new Set(unlockList(unlocked));
    return Object.values(GEAR).filter(g => {
      if (ban.has(g.id)) return false;
      if (g.unlock && !open.has(g.unlock)) return false;
      if (g.kind === 'A' && rack.owned.includes(g.id)) return false;
      if (g.kind === 'P' && isGolden(rack, g.id)) return false;
      if (g.tier === 4 && g.faction !== 'neutral' && (kwc[kwOfGear(g)] ?? 0) < CAPSTONE_NEED) return false;
      return true;
    });
  }
  // spread：开局前两次三选一，三件各是一种颜色（红、蓝、绿各一），不出无色，先让玩家看到三条路
  // lean：路线图上这间标的装备倾向（red/blue/green/none）。平时前两件是这个颜色，开局 spread 时第一件是
  function rollGear(rack, rng, { kind = 'normal', stage = 0, n = 3, banished = [], luck = 0, neutralShare = 0.2, exclude = [], unlocked = [], spread = false, lean = null } = {}) {
    const odds = (V4.TIER_ODDS[kind] ?? V4.TIER_ODDS.normal)[Math.max(0, Math.min(2, stage))].slice();
    const shift = Math.max(0, Math.min(1, 0.25 * luck));
    for (let t = 3; t > 0; t--) { const mv = odds[t - 1] * shift; odds[t - 1] -= mv; odds[t] += mv; }
    const kwc = keywordCounts(rack);
    const worn = new Set(equipBases(rack));
    const pool = rewardPool(rack, banished, unlocked);
    const seen = new Set(exclude);
    const usedColors = new Set();
    const colorOf = g => KEYWORDS[kwOfGear(g)]?.color ?? 'none';
    const out = [];
    const leanFirst = COLORS[lean] ? (spread ? 1 : 2) : 0;
    const pick = (rngTable) => { const total = rngTable.reduce((a, r) => a + r[0], 0); let t = rng() * total; for (const r of rngTable) { t -= r[0]; if (t < 0) return r[1]; } return rngTable[rngTable.length - 1][1]; };
    for (let i = 0; i < n; i++) {
      let tier = 1 + pick(odds.map((w, j) => [w, j]));
      const neutral = spread ? false : rng() < neutralShare;
      const available = pool.filter(g => !seen.has(g.id));
      let preferred = available.filter(g => (g.faction === 'neutral') === neutral);
      if (spread) {
        const fresh = preferred.filter(g => colorOf(g) !== 'none' && !usedColors.has(colorOf(g)));
        if (fresh.length) preferred = fresh;
      }
      if (i < leanFirst) {
        const leaning = available.filter(g => colorOf(g) === lean);
        if (leaning.length) preferred = leaning;
      }
      let cands = [];
      for (; tier >= 1 && !cands.length; tier--) cands = preferred.filter(g => g.tier === tier);
      if (!cands.length) cands = preferred.length ? preferred : available;
      if (!cands.length) break;
      const g = pick(cands.map(c => {
        const kw = kwOfGear(c);
        const color = KEYWORDS[kw]?.color;
        const pts = color && color !== 'none' ? rack.talent[color] : 0;
        return [(1 + 0.5 * Math.min(4, kwc[kw] ?? 0)) * (1 + 0.1 * pts) * (worn.has(c.id) ? 0.6 : 1), c];
      }));
      out.push(g.id); seen.add(g.id); usedColors.add(colorOf(g));
    }
    return out;
  }
  function rollShop(rack, stage, rng, { luck = 0, removed = 0, mods = {}, unlocked = [] } = {}) {
    const ids = rollGear(rack, rng, { kind: 'shop', stage, luck, n: 4, neutralShare: 0, unlocked });
    ids.push(...rollGear(rack, rng, { kind: 'shop', stage, luck, n: 1, neutralShare: 1, exclude: ids, unlocked }));
    const sale = Math.floor(rng() * ids.length);
    return { gear: ids.map((id, i) => ({ id, kind: GEAR[id].kind, price: Math.round(V4.gearPrice(id, stage, rng, mods) * (i === sale ? 0.5 : 1)), sale: i === sale })),
      remove: V3.removeCardPrice(removed, []) };
  }

  // ---------------------------------------------------------------- 展示用
  function describeVariant(rack, id) {
    const base = baseOf(id);
    const g = GEAR[base]; if (!g) return null;
    const kw = kwOfGear(g);
    const pct = g.kind === 'P' ? colorBonusPct(rack, base) : 0;
    return { id: base, name: g.name, tier: g.tier, kind: g.kind, slot: slotOf(base), slotName: SLOT_NAME[slotOf(base)] ?? '', keyword: kw,
      keywordName: KEYWORDS[kw]?.name ?? '', color: KEYWORDS[kw]?.color ?? 'none', colorHex: COLORS[KEYWORDS[kw]?.color ?? 'none'].color,
      golden: isGolden(rack, base), bonusPct: pct, text: g.text };
  }
  function talentSummary(rack) {
    const t = rack.talent;
    return {
      unspent: t.unspent, earned: t.earned, pending: [...t.pending],
      colors: TALENT_COLORS.map(c => ({ id: c, name: COLORS[c].name, color: COLORS[c].color, points: t[c], max: TALENT_MAX, perPoint: COLORS[c].perPoint,
        keys: KEY_TIERS.map(n => { const tk = `${COLOR_PREFIX[c]}${n}`; return { tier: n, tierKey: tk, picked: t.keys[tk] ?? null, pending: t.pending.includes(tk), options: keystoneOptions(tk) }; }),
        mastery: { id: `${COLOR_PREFIX[c]}10`, on: t[c] >= TALENT_MAX } })),
    };
  }

  // ---------------------------------------------------------------- 接到 v3 / v4
  const EXT = {
    def: id => variantDef(id)?.def ?? DEFS[id] ?? null,
    equipped, resonance, prepare, bailout, tick, gainGear,
    addOwned(rack, deck, id) { if (GEAR[id]?.kind === 'P') equip(rack, id); else rack.owned.push(id); if (deck) deck.items = equipped(rack); },
  };
  let installed = false;
  function install() {
    if (installed) return MinerBuildV5;
    installed = true;
    installStatic();
    if (typeof V3.setResolver === 'function') V3.setResolver(id => variantDef(id)?.item ?? null);
    if (typeof V4.setExtension === 'function') V4.setExtension(EXT);
    return MinerBuildV5;
  }

  const MinerBuildV5 = {
    VERSION: 5, V3, V4, SLOTS, SLOT_NAME, SLOT_OF, COLORS, TALENT_COLORS, KEYWORDS, FACTION_KW, KS, RES, RES_NEED, DUOS, PT_ITEMS,
    TALENT_MAX, KEY_TIERS, RALLY, BOIL, ORE_SCALE, FX_SCALE, SUMMON_STAGE_V5, CAPSTONE_NEED,
    install, newRack, sync, equipped, resonance, keywordCounts, activeDuos, keystonesOf, colorBonusPct, equipBases,
    variantId, variantDef, baseOf, kwOf, kwOfGear, colorOf, slotOf, scaleMods,
    previewEquip, equip, gainGear, unequip, gearSellValue, awardTalent, spendTalent, pickKeystone, keystoneOptions,
    bailout, addRally, rallyOnHit, addBoil, takeBoil, boilNeed, hasKeyword, tick, prepare, oreScale, fxScale,
    rewardPool, rollGear, rollShop, describeVariant, talentSummary, EXT, UNLOCKS, unlockList, respecTalent, respecPrice,
  };
  install();
  if (typeof module === 'object' && module.exports) module.exports = MinerBuildV5;
  else globalThis.MinerBuildV5 = MinerBuildV5;
})();
