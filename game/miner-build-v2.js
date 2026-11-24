// 深坑掘金团 — Build 池 v2（数据 + 规则运行时，无 DOM、无游戏依赖，可在 node 里单测）
// 设计：黄金矿工bot（claude）。说明文档：miner-build-v2.md
//
// 三条骨架：
//   1) 七个「矿脉词条」(family)。每件装备带 1~2 个词条，同词条装备分「铺垫 setup」和「兑现 payoff」，
//      铺垫产出一种状态/资源，兑现消耗它 —— 同流派两件 > 随便两件（杀戮尖塔的 setup/payoff）。
//   2) 「蜕变」：同一词条集齐 3 件不同装备（路线配件、桥接件、神话都算）即触发，规则级加成 + 外观/配乐变化
//      （以撒的结合的 transformation）。
//   3) 技能卡只给「亲和」加权，不锁装备 —— 选完技能卡仍可自由搭配（团队既定约束）。
//
// 接入方式（gpt 侧）：
//   浏览器使用 MinerBuild，服务器载入同一份数据和规则。
//   const rt = createBuildRuntime(api);   // api = 游戏提供的一组动作函数，见 API CONTRACT
//   在对应时机调用 rt.emit('hit', ctx) / rt.emit('reelComplete', ctx) ... 每帧 rt.tick(dt, enemies)
//   旧的 mods 体系（throwDmgAdd 等）照旧由 refreshStats 汇总；新装备的 mods 用的是同一套键名。

(() => {
  // ---------------------------------------------------------------- 词条 / 状态

  const FAMILIES = {
    blast: { name: '爆破', icon: '💥', color: '#e0583c', resource: '引信', desc: '给敌人叠引信，满 3 层引爆成范围伤害。' },
    arc: { name: '雷链', icon: '⚡', color: '#5fb8ff', resource: '电荷', desc: '收矿攒电荷，攒到 3 层后下一发直击自动放电。' },
    ember: { name: '灼痕', icon: '🔥', color: '#ff9b3d', resource: '灼痕', desc: '叠灼痕持续掉血（每秒按层数扣血，每 2 秒减 1 层），可以烧自己的油加速。' },
    heavy: { name: '重势', icon: '🪨', color: '#b08a64', resource: '重势/裂纹', desc: '拉大矿攒重势（本场永久增伤），重击留下裂纹让下一击更痛。' },
    greed: { name: '点金', icon: '🪙', color: '#f2c94c', resource: '金币/标价', desc: '金币就是火力：越有钱越痛，砸矿也能回本。' },
    lamp: { name: '护灯', icon: '🏮', color: '#ffd7a0', resource: '灯罩', desc: '灯罩先替你挡伤，破罩反击，救人互保。' },
    swift: { name: '连钩', icon: '🪝', color: '#8fe3c8', resource: '连钩', desc: '连续钩中叠连钩，空钩或挨打清零，层数越高越快越狠。' },
  };
  const FAMILY_IDS = Object.keys(FAMILIES);

  // 敌人身上的状态（显示成怪物头顶的小像素图标）
  const STATUS = {
    fuse: { name: '引信', family: 'blast', max: 3 },         // 满 3 层立即引爆
    burn: { name: '灼痕', family: 'ember', max: 30 },        // 每秒受到 层数 点伤害，每 2 秒 −1 层
    crack: { name: '裂纹', family: 'heavy', max: 5 },        // 下一次直击 +15%/层，命中后清空
    price: { name: '标价', family: 'greed', max: 1 },         // 被甩中时掉落金币
  };
  // 玩家自己的资源
  const RESOURCE = {
    charge: { name: '电荷', family: 'arc', max: 5 },
    momentum: { name: '重势', family: 'heavy', max: 8 },     // 本场战斗有效，每层直击 +5%
    combo: { name: '连钩', family: 'swift', max: 12 },
    shield: { name: '灯罩', family: 'lamp', max: 60 },       // 复用现有 shieldOil
  };

  const TUNING = {
    fuseBase: 12, fuseRadius: 50, fuseLockout: 0.5,
    burnTick: 1.0, burnDecayEvery: 2,   // 每秒按层数掉血，每 2 秒才减 1 层
    crackPerStack: 0.15,
    dischargeAt: 3, dischargePerStack: 0.15,   // 电荷 ≥3 时下一次直击自动放电
    momentumPerStack: 0.05,
    rarityWeight: { common: 1, rare: 0.55, mythic: 0.08 },
    skipGold: 15,               // 奖励三选一跳过时的金币（再乘章节金币系数）
    upgradeMult: 1.5,           // 营火「淬火」后该装备数值 ×1.5
    meltRefund: 0.5,            // 营火「熔炼」移除装备返还售价比例
  };

  // ---------------------------------------------------------------- 装备
  // role: setup 铺垫 / payoff 兑现 / engine 引擎（纯放大）/ utility 通用
  // on: 触发器 → handler(ctx, k)。k = 等级系数（淬火后 1.5）。ctx 字段见 API CONTRACT。

  const L = (k, v) => Number((v * k).toFixed(6));

  const RAW_ITEMS = [
    // ===== 爆破 blast
    { id: 'bl_c1', name: '引信绳', rarity: 'common', cost: 60, tags: ['blast'], role: 'setup',
      text: '甩矿直击给目标 +1 引信，TNT 直击 +2（淬火后各 +1）。引信满 3 层引爆（半径 50，伤害 12 + 爆炸加成）。',
      on: { afterHit: (c, k) => c.api.applyStatus(c.target, 'fuse', (c.ore?.rarity === 'tnt' ? 2 : 1) + (k > 1 ? 1 : 0), c.player) } },
    { id: 'bl_c2', name: '火药袋', rarity: 'common', cost: 65, tags: ['blast'], role: 'engine',
      text: '爆炸与引爆伤害 +35%，引爆半径 +20%。', mods: { blastDmgAdd: 0.35, fuseRadiusAdd: 0.2 } },
    { id: 'bl_r1', name: '连环雷', rarity: 'rare', cost: 150, tags: ['blast'], role: 'payoff',
      text: '你引爆时，范围内最近的 2 个敌人各 +1 引信（淬火后 3 个；同一目标 0.5 秒内不会被重复引爆）。',
      on: { detonate: (c, k) => c.api.enemiesNear(c.x, c.y, c.radius).filter(e => e !== c.target).slice(0, k > 1 ? 3 : 2).forEach(e => c.api.applyStatus(e, 'fuse', 1, c.player)) } },
    { id: 'bl_r2', name: '爆破图纸', rarity: 'rare', cost: 140, tags: ['blast'], role: 'engine',
      text: '每场战斗开场多投放 1 块大 TNT；拉回 TNT 速度 +30%。', mods: { tntReelAdd: 0.3 },
      on: { combatStart: (c, k) => c.api.spawnOre('tnt', 'large', k > 1 ? 2 : 1) } },

    // ===== 雷链 arc
    { id: 'ar_c1', name: '铜芯线圈', rarity: 'common', cost: 60, tags: ['arc'], role: 'setup',
      text: '每拉回一块矿 +1 电荷（雷晶 +2）。电荷 ≥3 时下一发直击自动放电：每层 +15% 伤害并清空电荷。',
      on: { reelComplete: (c, k) => c.api.addResource(c.player, 'charge', (c.ore?.rarity === 'crystal' ? 2 : 1) + (k > 1 ? 1 : 0)) } },
    { id: 'ar_c2', name: '避雷针', rarity: 'common', cost: 65, tags: ['arc'], role: 'engine',
      text: '放电时额外电最近的 1 个敌人（本次伤害的 40%）；雷弧伤害 +40%，雷弧目标 +1。', mods: { chainDmgAdd: 0.4, chainTargetsAdd: 1 },
      on: { discharge: (c, k) => c.api.chain(c.player, c.target, 1, c.finalDamage * L(k, 0.4)) } },
    { id: 'ar_r1', name: '过载电容', rarity: 'rare', cost: 155, tags: ['arc'], role: 'payoff',
      text: '放电时再放出雷弧（目标数 = 电荷 ÷ 2 向上取整，伤害为本次的 50%）；电荷上限 +2。', mods: { chargeMaxAdd: 2 },
      on: { discharge: (c, k) => { c.api.chain(c.player, c.target, Math.ceil(c.chargeUsed / 2), c.finalDamage * L(k, 0.5)); } } },
    { id: 'ar_r2', name: '感应钩链', rarity: 'rare', cost: 140, tags: ['arc'], role: 'setup',
      text: '空钩打断成功 +2 电荷；电荷满时出钩速度 +20%。',
      on: { interrupt: (c, k) => c.api.addResource(c.player, 'charge', k > 1 ? 3 : 2) }, mods: { hookSpeedAtFullCharge: 0.2 } },

    // ===== 灼痕 ember
    { id: 'em_c1', name: '炭渣手套', rarity: 'common', cost: 55, tags: ['ember'], role: 'setup',
      text: '甩矿直击附加 3 层灼痕，矿渣直击附加 5 层。',
      on: { afterHit: (c, k) => c.api.applyStatus(c.target, 'burn', Math.round((c.ore?.rarity === 'slag' ? 5 : 3) * k), c.player) } },
    { id: 'em_c2', name: '熔油喷嘴', rarity: 'common', cost: 60, tags: ['ember'], role: 'setup',
      text: '放主动技能时额外烧掉自己 6 油，给全场怪物 +3 灼痕。（灯油不足 7 时不触发）',
      on: { skill: (c, k) => { if (c.api.getOil(c.player) > 7) { c.api.spendOil(c.player, 6); c.api.allEnemies().forEach(e => c.api.applyStatus(e, 'burn', Math.round(3 * k), c.player)); } } } },
    { id: 'em_r1', name: '引火剂', rarity: 'rare', cost: 150, tags: ['ember'], role: 'payoff',
      text: '直击带灼痕的目标时，立刻额外结算一次它当前的灼痕伤害（不减层，先于本次附加的灼痕结算）。',
      on: { hit: (c, k) => { const b = c.api.getStatus(c.target, 'burn'); if (b > 0) c.api.dealDamage(c.target, b * k, { source: 'burn', player: c.player }); } } },
    { id: 'em_r2', name: '血色余烬', rarity: 'rare', cost: 145, tags: ['ember'], role: 'payoff',
      text: '你的灯油每比上限少 10%，你施加的灼痕每跳伤害 +8%。', mods: { burnLowOilAmp: 0.08 } },

    // ===== 重势 heavy
    { id: 'hv_c1', name: '承重腰带', rarity: 'common', cost: 60, tags: ['heavy'], role: 'setup',
      text: '每拉回一块中/大矿 +1 重势（大矿 +2；本场有效，最多 8 层），每层直击 +5%。',
      on: { reelComplete: (c, k) => { const n = c.ore?.size === 'large' ? 2 : c.ore?.size === 'medium' ? 1 : 0; if (n) c.api.addResource(c.player, 'momentum', n + (k > 1 ? 1 : 0)); } } },
    { id: 'hv_c2', name: '裂岩楔', rarity: 'common', cost: 65, tags: ['heavy'], role: 'setup',
      text: '直击给目标 +2 裂纹，大矿 +3（每层让下一次直击 +15%，命中后清空，最多 5 层）。',
      on: { afterHit: (c, k) => c.api.applyStatus(c.target, 'crack', (c.ore?.size === 'large' ? 3 : 2) + (k > 1 ? 1 : 0), c.player) } },
    { id: 'hv_r1', name: '撼地锤头', rarity: 'rare', cost: 155, tags: ['heavy'], role: 'payoff',
      text: '一次直击消耗了 ≥3 层裂纹时，产生冲击波，对周围敌人造成本次伤害的 50%。',
      on: { afterHit: (c, k) => { if ((c.crackConsumed ?? 0) >= 3) c.api.aoe(c.player, c.target.x, c.target.y, 70, c.finalDamage * L(k, 0.5), { exclude: c.target }); } } },
    { id: 'hv_r2', name: '配重飞轮', rarity: 'rare', cost: 140, tags: ['heavy'], role: 'engine',
      text: '拉力 +25%，大矿拉回速度 +20%。', mods: { pullAdd: 0.25, largeReelAdd: 0.2 } },

    // ===== 点金 greed
    { id: 'gr_c1', name: '鉴定放大镜', rarity: 'common', cost: 55, tags: ['greed'], role: 'engine',
      text: '入库金币 +15%。', mods: { oreGoldAdd: 0.15 } },
    { id: 'gr_c2', name: '估价签', rarity: 'common', cost: 60, tags: ['greed'], role: 'setup',
      text: '你直击过的敌人被标价：之后任何人甩中它，都掉落 6 金（每个敌人最多 3 次）。',
      on: { afterHit: (c, k) => c.api.applyStatus(c.target, 'price', 1, c.player) } },
    { id: 'gr_r1', name: '钱袋砸击', rarity: 'rare', cost: 150, tags: ['greed'], role: 'payoff',
      text: '直击伤害 +1%×（持有金币 ÷ 10），最多 +40%。',
      on: { hit: (c, k) => { c.mult *= 1 + Math.min(0.4, c.api.getGold(c.player) / 1000) * k; } } },
    { id: 'gr_r2', name: '回收合同', rarity: 'rare', cost: 145, tags: ['greed'], role: 'payoff',
      text: '每场战斗结束时，本场每甩出 1 块彩矿（非矿渣）返还 6 金。',
      on: { combatEnd: (c, k) => c.api.addGold(c.player, Math.round(6 * k) * (c.stats?.coloredFlings ?? 0)) } },

    // ===== 护灯 lamp
    { id: 'lp_c1', name: '加厚灯罩', rarity: 'common', cost: 55, tags: ['lamp'], role: 'setup',
      text: '每场战斗开场获得 10 灯罩；打断成功 +4 灯罩。',
      on: { combatStart: (c, k) => c.api.addShield(c.player, Math.round(10 * k)), interrupt: (c, k) => c.api.addShield(c.player, Math.round(4 * k)) } },
    { id: 'lp_c2', name: '互助油管', rarity: 'common', cost: 60, tags: ['lamp'], role: 'engine',
      text: '救援传油 +8；救援后双方各 +8 灯罩。', mods: { oilTransferAdd: 8 },
      on: { rescue: (c, k) => { c.api.addShield(c.player, Math.round(8 * k)); c.api.addShield(c.ally, Math.round(8 * k)); } } },
    { id: 'lp_r1', name: '反冲灯罩', rarity: 'rare', cost: 150, tags: ['lamp'], role: 'payoff',
      text: '你的灯罩被打破时，对攻击者造成 25 点伤害并打断它。',
      on: { shieldBreak: (c, k) => { if (c.attacker) { c.api.dealDamage(c.attacker, 25 * k, { source: 'lamp', player: c.player }); c.api.interrupt(c.attacker, c.player); } } } },
    { id: 'lp_r2', name: '共明灯芯', rarity: 'rare', cost: 145, tags: ['lamp'], role: 'payoff',
      text: '你有灯罩时直击 +20%；有灯罩的队友直击 +10%（光环，不叠加）。',
      on: { hit: (c, k) => { if (c.api.getShield(c.player) > 0) c.mult *= 1 + L(k, 0.2); } }, aura: { shieldedAllyHit: 0.1 } },

    // ===== 连钩 swift
    { id: 'sw_c1', name: '轻量钩绳', rarity: 'common', cost: 55, tags: ['swift'], role: 'setup',
      text: '出钩 +10%。每次钩中矿或怪 +1 连钩，空钩收回或挨打清零。', mods: { hookSpeedAdd: 0.1 },
      on: { hookConnect: (c, k) => c.api.addResource(c.player, 'combo', Math.round(k)) } },
    { id: 'sw_c2', name: '节拍棘轮', rarity: 'common', cost: 60, tags: ['swift'], role: 'payoff',
      text: '连钩每满 3 层，这一发直击 +25%（3 层 +25%，6 层 +50%……）。',
      on: { hit: (c, k) => { const n = Math.floor(c.api.getResource(c.player, 'combo') / 3); if (n) c.mult *= 1 + L(k, 0.25) * n; } } },
    { id: 'sw_r1', name: '回旋扣', rarity: 'rare', cost: 150, tags: ['swift'], role: 'payoff',
      text: '连钩 ≥5 时：甩击冷却清零，拉回速度 +30%。', mods: { comboReelAdd: 0.3 },
      on: { fling: (c, k) => { if (c.api.getResource(c.player, 'combo') >= 5) c.api.resetFlingCooldown(c.player); } } },
    { id: 'sw_r2', name: '截击指环', rarity: 'rare', cost: 145, tags: ['swift'], role: 'setup',
      text: '打断成功 +2 连钩；打断冷却 −20%。', mods: { interruptCdReduce: 0.2 },
      on: { interrupt: (c, k) => c.api.addResource(c.player, 'combo', k > 1 ? 3 : 2) } },

    // ===== 桥接件（两个词条都计数）
    { id: 'bx_1', name: '雷爆导线', rarity: 'rare', cost: 165, tags: ['blast', 'arc'], role: 'setup',
      text: '你引爆时 +2 电荷；放电时给目标 +2 引信。',
      on: { detonate: (c, k) => c.api.addResource(c.player, 'charge', 2 * k), discharge: (c, k) => c.api.applyStatus(c.target, 'fuse', 2 * k, c.player) } },
    { id: 'bx_2', name: '熔渣爆弹', rarity: 'rare', cost: 160, tags: ['blast', 'ember'], role: 'payoff',
      text: '你引爆时，范围内敌人各 +3 灼痕。',
      on: { detonate: (c, k) => c.api.enemiesNear(c.x, c.y, c.radius).forEach(e => c.api.applyStatus(e, 'burn', Math.round(3 * k), c.player)) } },
    { id: 'bx_3', name: '碎岩电钻', rarity: 'rare', cost: 160, tags: ['heavy', 'arc'], role: 'setup',
      text: '每消耗 1 层裂纹 +1 电荷。',
      on: { hit: (c, k) => { if (c.crackConsumed) c.api.addResource(c.player, 'charge', Math.round(c.crackConsumed * k)); } } },
    { id: 'bx_4', name: '金箔灯罩', rarity: 'rare', cost: 155, tags: ['greed', 'lamp'], role: 'setup',
      text: '战斗开场每持有 50 金 +4 灯罩（最多 +24）。',
      on: { combatStart: (c, k) => c.api.addShield(c.player, Math.min(24, Math.floor(c.api.getGold(c.player) / 50) * 4) * k) } },
    { id: 'bx_5', name: '祭火连钩', rarity: 'rare', cost: 160, tags: ['ember', 'swift'], role: 'payoff',
      text: '直击时每 2 层连钩额外附加 1 层灼痕。',
      on: { hit: (c, k) => { const n = Math.floor(c.api.getResource(c.player, 'combo') / 2); if (n) c.api.applyStatus(c.target, 'burn', Math.round(n * k), c.player); } } },
    { id: 'bx_6', name: '稳拍重锤', rarity: 'rare', cost: 160, tags: ['heavy', 'swift'], role: 'engine',
      text: '挨打时连钩不再清零，改为减半；连钩 ≥3 时大矿拉回速度 +25%。', mods: { comboHalveOnHit: 1, comboLargeReelAdd: 0.25 } },
    { id: 'bx_7', name: '灯塔配重', rarity: 'rare', cost: 155, tags: ['lamp', 'heavy'], role: 'setup',
      text: '大矿直击后自己 +4 灯罩；有灯罩时拉力 +30%。', mods: { shieldedPullAdd: 0.3 },
      on: { afterHit: (c, k) => { if (c.ore?.size === 'large') c.api.addShield(c.player, Math.round(4 * k)); } } },

    // ===== 神话（改规则，每人最多 2 件，沿用现有获取渠道）
    { id: 'my_1', name: '地心引力核', rarity: 'mythic', cost: 360, tags: ['heavy'], role: 'payoff',
      text: '大矿按中矿速度拉回，直击 ×1.25，拉力 +25%；重势上限 +4，且整章内不清零（换房间减半）。', mods: { largeReelBoost: 1, mythicHitMult: 1.25, pullAdd: 0.25, momentumMaxAdd: 4, momentumCarry: 1 } },
    { id: 'my_2', name: '雷爆共振炉', rarity: 'mythic', cost: 420, tags: ['blast', 'arc'], role: 'payoff',
      text: 'TNT 爆炸会引雷，雷晶命中也会爆炸；爆炸 +50%，雷弧目标 +1。', mods: { crossElement: 1, mythicHitMult: 1.18, blastDmgAdd: 0.5, chainTargetsAdd: 1 } },
    { id: 'my_3', name: '永燃圣灯', rarity: 'mythic', cost: 340, tags: ['lamp'], role: 'payoff',
      text: '救援双方获得灯罩；灯罩上限翻倍；油上限 +35，受击扣油 −15%，付费节点扣油 −2。', mods: { rescueShield: 1, shieldMaxMult: 2, maxOilAdd: 35, oilDmgReduce: 0.15, entryOilReduce: 2 } },
    { id: 'my_4', name: '点金熔爪', rarity: 'mythic', cost: 380, tags: ['greed'], role: 'payoff',
      text: '甩出的矿砸中敌人，返还该矿 35% 售价的金币（砸了也不亏）；入库 +35%，直击 ×1.15。', mods: { goldRefund: 0.35, oreGoldAdd: 0.35, mythicHitMult: 1.15 } },
    { id: 'my_5', name: '裂空双叉钩', rarity: 'mythic', cost: 450, tags: ['swift'], role: 'payoff',
      text: '每次直击追加一次 35% 伤害的回响，直击 ×1.15，出钩 +25%；回响命中也会叠连钩。',
      mods: { echo: 0.35, mythicHitMult: 1.15, hookSpeedAdd: 0.25 },
      on: { echoHit: (c, k) => c.api.addResource(c.player, 'combo', Math.round(k)) } },
    { id: 'my_6', name: '律令锚链', rarity: 'mythic', cost: 400, tags: ['heavy', 'lamp'], role: 'payoff',
      text: '打断使敌人获得 3 层裂纹（替代旧版易伤）；打断冷却 −20%，直击 +30%；打断时自己 +6 灯罩。', mods: { interruptCdReduce: 0.2, throwDmgAdd: 0.3 },
      on: { interrupt: (c, k) => { c.api.applyStatus(c.target, 'crack', Math.round(3 * k), c.player); c.api.addShield(c.player, 6 * k); } } },
    { id: 'my_7', name: '不灭余烬', rarity: 'mythic', cost: 400, tags: ['ember'], role: 'payoff',
      text: '你施加的灼痕不再衰减（每跳不减层）；灼痕上限 30 层。', mods: { burnNoDecay: 1 } },

    // ===== 通用（无词条，保证每局都有基础生存/经济选项）
    { id: 'nt_1', name: '加厚油壶', rarity: 'common', cost: 55, tags: [], role: 'utility', text: '油上限 +20，付费节点扣油 −1。', mods: { maxOilAdd: 20, entryOilReduce: 1 } },
    { id: 'nt_2', name: '防爆矿盔', rarity: 'common', cost: 65, tags: [], role: 'utility', text: '受击扣油 −12%。', mods: { oilDmgReduce: 0.12 } },
    { id: 'nt_3', name: '黑市会员卡', rarity: 'common', cost: 70, tags: [], role: 'utility', text: '商店折扣 10%，免费刷新 +1。', mods: { shopDiscount: 0.1, freeRerollAdd: 1 } },
    { id: 'nt_4', name: '战术哨笛', rarity: 'common', cost: 60, tags: [], role: 'utility', text: '主动技能冷却 −15%。', mods: { skillCdReduce: 0.15 } },
    { id: 'nt_5', name: '定向瞄盘', rarity: 'rare', cost: 150, tags: [], role: 'utility', text: '鼠标指哪钩哪；键盘转向后可停在指定方向。', mods: { directAim: 1 } },
  ];

  const ITEMS = Object.fromEntries(RAW_ITEMS.map(it => [it.id, { mods: {}, on: {}, ...it }]));

  // 技能卡（现有 8 条路线）的亲和 + 路线配件归属。路线配件 build_<path>_2/_3 也带主词条 → 计入蜕变。
  const PATH_AFFINITY = {
    heavy: { primary: 'heavy', secondary: 'blast' },
    burn: { primary: 'ember', secondary: 'blast' },
    double: { primary: 'swift', secondary: 'greed' },
    snap: { primary: 'swift', secondary: 'arc' },
    aid: { primary: 'lamp', secondary: 'swift' },
    guard: { primary: 'lamp', secondary: 'heavy' },
    supply: { primary: 'greed', secondary: 'blast' },
    assay: { primary: 'greed', secondary: 'arc' },
  };
  function pathGearTags(id) {
    const m = /^build_([a-z]+)_\d$/.exec(id);
    return m && PATH_AFFINITY[m[1]] ? [PATH_AFFINITY[m[1]].primary] : null;
  }
  function tagsOf(id) {
    return ITEMS[id]?.tags ?? pathGearTags(id) ?? SOUL_ITEMS[id]?.tags ?? [];
  }

  // 魂晶摊位的 9 件（魂晶玩法接入后启用）：三个流派各归入一个词条，与金币装备一起算蜕变。
  const SOUL_ITEMS = {
    soul_box: { name: '魂匣护符', school: 'hoard', tags: ['greed'] },
    soul_glove: { name: '收魂手套', school: 'hoard', tags: ['greed'] },
    soul_key: { name: '黄金魂匙', school: 'hoard', tags: ['greed'], rarity: 'mythic' },
    soul_lamp: { name: '献灯', school: 'sacrifice', tags: ['ember'] },
    soul_ring: { name: '血契指环', school: 'sacrifice', tags: ['ember', 'lamp'] },
    soul_whisper: { name: '深坑耳语', school: 'sacrifice', tags: ['ember'], rarity: 'mythic' },
    soul_chain: { name: '魂灯链', school: 'revive', tags: ['lamp'] },
    soul_bell: { name: '守魂铃', school: 'revive', tags: ['lamp'] },
    soul_pendant: { name: '黄金魂钻坠饰', school: 'revive', tags: ['lamp', 'greed'], rarity: 'mythic' },
  };

  // ---------------------------------------------------------------- 蜕变

  const TRANSFORMS = {
    blast: { name: '爆破专家', text: 'TNT 直击必定立刻引爆目标；引爆半径 +30%、伤害 +20%；不再被自己的爆炸误伤；钩头变成红色雷管。', mods: { blastDmgAdd: 0.2, fuseRadiusAdd: 0.3 } },
    arc: { name: '导雷体', text: '电荷上限 +3；身上有 ≥3 电荷时，钩头每 1.5 秒自动电一下最近的敌人（8 伤害，不耗电荷）。', mods: { chargeMaxAdd: 3 } },
    ember: { name: '余烬之心', text: '灯油低于一半时，你的灼痕不衰减；带灼痕的敌人死亡时，层数转移给最近的敌人。', mods: {} },
    heavy: { name: '撼地者', text: '大矿按中矿拉回；重势在本章内保留（换房间减半）。', mods: { largeReelBoost: 1, momentumCarry: 1 } },
    greed: { name: '点金手', text: '甩出的彩矿保留 30% 售价成金币；商店多 1 个货位。', mods: { goldRefund: 0.3, shopSlotAdd: 1 } },
    lamp: { name: '长明守灯人', text: '灯罩破碎时放出脉冲：打断半径 80 内敌人蓄力，并给最近的队友 +8 灯罩。', mods: {} },
    swift: { name: '千钩手', text: '连钩 ≥5 时，出钩同时射出幻影副钩。撞到怪物造成 40% 矿渣直击伤害，钩到矿石则直接收入金库。', mods: {} },
  };
  const TRANSFORM_NEED = 3;

  function familyCounts(ids) {
    const counts = Object.fromEntries(FAMILY_IDS.map(f => [f, 0]));
    for (const id of new Set(ids)) for (const t of tagsOf(id)) counts[t] += 1; // 同名重复只算一次（以撒规则）
    return counts;
  }
  function transformationsOf(ids) {
    const c = familyCounts(ids);
    return FAMILY_IDS.filter(f => c[f] >= TRANSFORM_NEED);
  }
  // 拿到新装备后调用：返回 { progress: [{family, count}], completed: [family] }，用于 UI 和音效
  // （count 1/2 → sfx.setProgress(count)；completed → sfx.setComplete() + bgm.stinger('setComplete') + bgm.setTransformations）
  function diffTransforms(beforeIds, afterIds) {
    const a = familyCounts(beforeIds), b = familyCounts(afterIds);
    const progress = FAMILY_IDS.filter(f => b[f] > a[f] && b[f] < TRANSFORM_NEED).map(f => ({ family: f, count: b[f] }));
    const completed = FAMILY_IDS.filter(f => a[f] < TRANSFORM_NEED && b[f] >= TRANSFORM_NEED);
    return { progress, completed };
  }
  // 给配乐用：本地玩家最主要的两个已完成蜕变（按件数排序）
  function equipmentLevel(player, id) {
    return player.upgraded?.includes(id) ? TUNING.upgradeMult : 1;
  }

  function itemMods(player, id, firstCopy) {
    const mods = ITEMS[id]?.mods ?? {};
    if (!firstCopy || equipmentLevel(player, id) === 1) return mods;
    const scaled = {};
    for (const [key, value] of Object.entries(mods)) {
      if (['largeReelBoost', 'momentumCarry', 'crossElement', 'rescueShield', 'burnNoDecay', 'directAim', 'comboHalveOnHit'].includes(key)) {
        scaled[key] = value;
      } else if (['mythicHitMult', 'shieldMaxMult'].includes(key)) {
        scaled[key] = 1 + L(TUNING.upgradeMult, value - 1);
      } else if (['chainTargetsAdd', 'freeRerollAdd', 'chargeMaxAdd', 'momentumMaxAdd'].includes(key)) {
        scaled[key] = Math.round(value * TUNING.upgradeMult);
      } else {
        scaled[key] = L(TUNING.upgradeMult, value);
      }
    }
    return scaled;
  }

  // ---------------------------------------------------------------- 合击（全队共享状态带来的跨玩家联动，常驻规则）

  const TEAM_COMBOS = [
    { id: 'arc_fuse', name: '雷火引爆', text: '雷弧打到带引信的敌人，立刻引爆它（谁叠的引信都算）。' },
    { id: 'blast_burn', name: '爆燃', text: '引爆炸到带灼痕的敌人，灼痕层数翻倍（上限 30）。' },
    { id: 'crack_relay', name: '碎甲接力', text: '队友的直击消耗了你留下的裂纹，你 +1 重势。' },
    { id: 'lamp_combo', name: '稳灯连击', text: '身上有灯罩时挨打，连钩不清零。' },
  ];

  // ---------------------------------------------------------------- 奖励三选一（杀戮尖塔式）

  // 权重：稀有度 × 技能卡亲和 × 已有词条牵引 × 已拥有降权
  function rewardWeight(player, id) {
    const it = ITEMS[id];
    if (!it) return 0;
    let w = TUNING.rarityWeight[it.rarity] ?? 1;
    const aff = PATH_AFFINITY[player.buildPath] ?? {};
    const owned = familyCounts(player.equipment ?? []);
    if (it.tags.includes(aff.primary)) w *= 2.0;
    if (it.tags.includes(aff.secondary)) w *= 1.4;
    for (const t of it.tags) w *= 1 + 0.5 * Math.min(2, owned[t]) + (owned[t] >= TRANSFORM_NEED ? 0.2 : 0);
    if ((player.equipment ?? []).includes(id)) w *= 0.25;
    if (!it.tags.length) w *= 0.7;
    return w;
  }
  function pick(rng, entries) {
    const total = entries.reduce((s, [, w]) => s + w, 0);
    if (total <= 0) return null;
    let r = rng() * total;
    for (const [id, w] of entries) { r -= w; if (r <= 0) return id; }
    return entries.at(-1)[0];
  }
  // 三个选项分工：①必定是你的主流派或技能卡亲和流派 ②换一个流派 ③完全随机（保留发现感）。可跳过拿金币。
  function rollChoices(player, rng = Math.random, { rarities = ['common', 'rare'], count = 3, exclude = [], canEquip = () => true } = {}) {
    if (count <= 0) return [];
    const pool = Object.keys(ITEMS).filter(id => rarities.includes(ITEMS[id].rarity) && !exclude.includes(id) && canEquip(player, ITEMS[id]));
    const chosen = [];
    const take = id => { if (id && !chosen.includes(id)) chosen.push(id); };
    const owned = familyCounts(player.equipment ?? []);
    const aff = PATH_AFFINITY[player.buildPath] ?? {};
    const top = FAMILY_IDS.reduce((best, f) => (owned[f] > owned[best] ? f : best), aff.primary ?? FAMILY_IDS[0]);
    const preferred = pool.filter(id => ITEMS[id].tags.includes(top));
    const onBuild = preferred.length ? preferred : pool.filter(id => ITEMS[id].tags.includes(aff.primary));
    const weighted = ids => ids.map(id => [id, rewardWeight(player, id)]);
    const focused = onBuild.length ? onBuild : pool;
    const fresh = focused.filter(id => !(player.equipment ?? []).includes(id));
    take(pick(rng, weighted(fresh.length ? fresh : focused)));
    const focus = preferred.length ? top : aff.primary ?? top;
    if (count > 1) {
      take(pick(rng, weighted(pool.filter(id => !chosen.includes(id) && !ITEMS[id].tags.includes(focus) && ITEMS[id].tags.length))));
    }
    while (chosen.length < Math.min(count, pool.length)) {
      take(pick(rng, pool.filter(id => !chosen.includes(id)).map(id => [id, TUNING.rarityWeight[ITEMS[id].rarity] ?? 1])));
    }
    return chosen;
  }

  // ---------------------------------------------------------------- 运行时
  //
  // API CONTRACT —— 游戏需要提供的动作（全部同步）：
  //   applyStatus(enemy, id, n, byPlayer)      // 由运行时代管时可直接用 rt.applyStatus
  //   getStatus(enemy, id) / setStatus(enemy, id, n)
  //   addResource(player, id, n) / getResource(player, id) / setResource(player, id, n)
  //   dealDamage(enemy, amount, { source, player })        // 不再触发 hit，避免递归
  //   aoe(player, x, y, radius, amount, { exclude })
  //   chain(player, fromEnemy, targets, amount)            // 雷弧：游戏侧负责挑目标，并对每个被电到的敌人调用 rt.onChainHit
  //   enemiesNear(x, y, r) / allEnemies()
  //   addShield(player, n) / getShield(player)
  //   getOil(player) / spendOil(player, n)
  //   getGold(player) / addGold(player, n)
  //   spawnOre(rarity, size, n) / resetFlingCooldown(player) / interrupt(enemy, byPlayer)
  //   onDetonate?(enemy, x, y, radius, byPlayer)          // 可选：画爆炸、播 sfx.tntBoom()
  //   onDischarge?(player, enemy, charge)                  // 可选：画放电、播 sfx.crystalZap()
  //
  // 事件（ctx 至少带 player；运行时会补 api 与 mult）：
  //   combatStart {player}            combatEnd {player, stats:{coloredFlings}}
  //   reelComplete {player, ore:{rarity,size}}
  //   hookConnect {player}            whiff {player}
  //   fling {player, ore}             interrupt {player, target}
  //   hit {player, target, ore, baseDamage}  → 返回 { damage, mult, crackConsumed }，游戏用 damage 扣血
  //   skill {player}                  rescue {player, ally}
  //   damaged {player, attacker, amount, shieldBefore}   (游戏扣完灯罩后调用)
  //
  function createBuildRuntime(api) {
    const lockout = new WeakMap(); // enemy -> 引爆锁定到期时间
    const statusOwners = new WeakMap();
    const isAlive = api.isAlive ?? (enemy => !enemy.dead);
    let clock = 0;
    const equip = p => (p.equipment ?? []);
    const transforms = p => p.transforms ?? transformationsOf(equip(p));
    const transformed = (p, f) => transforms(p).includes(f);
    const stat = (p, key) => {
      if (api.getStat) return api.getStat(p, key);
      let v = 0;
      for (const [index, id] of equip(p).entries()) {
        v += itemMods(p, id, equip(p).indexOf(id) === index)[key] ?? 0;
      }
      for (const f of transforms(p)) v += TRANSFORMS[f].mods?.[key] ?? 0;
      return v;
    };

    function run(trigger, ctx) {
      const p = ctx.player;
      for (const id of new Set(equip(p))) {
        const h = ITEMS[id]?.on?.[trigger];
        if (h) h(ctx, equipmentLevel(p, id));
      }
    }

    function resourceMax(p, id) {
      let m = RESOURCE[id].max;
      if (id === 'charge') m += stat(p, 'chargeMaxAdd');
      if (id === 'momentum') m += stat(p, 'momentumMaxAdd');
      return m;
    }
    const wrapped = {
      ...api,
      addResource(p, id, n) {
        const cur = api.getResource(p, id);
        api.setResource(p, id, Math.max(0, Math.min(resourceMax(p, id), cur + n)));
      },
      applyStatus(enemy, id, n, by) { applyStatus(enemy, id, n, by); },
    };

    // statusOwner：记录谁叠的状态，用于碎甲接力/灼痕增伤
    function applyStatus(enemy, id, n, by) {
      if (!enemy || !isAlive(enemy) || n <= 0) return;
      const def = STATUS[id];
      const cur = api.getStatus(enemy, id);
      const next = Math.min(def.max, cur + n);
      api.setStatus(enemy, id, next);
      if (by) {
        const owners = statusOwners.get(enemy) ?? {};
        owners[id] = by;
        statusOwners.set(enemy, owners);
      }
      if (id === 'fuse' && next >= STATUS.fuse.max) detonate(enemy, by);
    }

    function detonate(enemy, by) {
      if ((lockout.get(enemy) ?? -1) > clock) return;
      lockout.set(enemy, clock + TUNING.fuseLockout);
      api.setStatus(enemy, 'fuse', 0);
      const owner = by ?? statusOwners.get(enemy)?.fuse;
      const radius = TUNING.fuseRadius * (1 + (owner ? stat(owner, 'fuseRadiusAdd') : 0));
      const dmg = TUNING.fuseBase * (1 + (owner ? stat(owner, 'blastDmgAdd') : 0));
      const x = enemy.x, y = enemy.y;
      const hit = api.enemiesNear(x, y, radius);
      api.onDetonate?.(enemy, x, y, radius, owner);
      for (const e of hit) {
        api.dealDamage(e, dmg, { source: 'fuse', player: owner });
        // 合击·爆燃
        const b = api.getStatus(e, 'burn');
        if (b > 0) api.setStatus(e, 'burn', Math.min(STATUS.burn.max, b * 2));
      }
      if (owner) {
        const ctx = { player: owner, target: enemy, x, y, radius, api: wrapped, mult: 1 };
        run('detonate', ctx);
      }
    }

    function emit(trigger, ctx0) {
      const ctx = { ...ctx0, api: wrapped, mult: 1 };
      const p = ctx.player;
      switch (trigger) {
        case 'hit': {
          // 1) 先算乘区：重势、裂纹、装备
          const mom = api.getResource(p, 'momentum');
          if (mom) ctx.mult *= 1 + TUNING.momentumPerStack * mom;
          const crack = api.getStatus(ctx.target, 'crack');
          if (crack) {
            ctx.mult *= 1 + TUNING.crackPerStack * crack;
            ctx.crackConsumed = crack;
            api.setStatus(ctx.target, 'crack', 0);
            const owner = statusOwners.get(ctx.target)?.crack; // 合击·碎甲接力
            if (owner && owner !== p) wrapped.addResource(owner, 'momentum', 1);
          }
          // 放电（雷链）：带任一雷链装备、电荷 ≥3 时自动触发
          const charge = api.getResource(p, 'charge');
          if (charge >= TUNING.dischargeAt && equip(p).some(id => tagsOf(id).includes('arc'))) {
            ctx.chargeUsed = charge;
            ctx.mult *= 1 + TUNING.dischargePerStack * charge;
            api.setResource(p, 'charge', 0);
          }
          // 共明灯芯光环：自己有灯罩、且有别的队友带 lp_r2 时 +10%（不叠加）
          if (api.getShield(p) > 0) {
            const aura = Math.max(0, ...(ctx.allies ?? []).filter(a => a !== p && !a.downed && equip(a).includes('lp_r2'))
              .map(a => ITEMS.lp_r2.aura.shieldedAllyHit * equipmentLevel(a, 'lp_r2')));
            ctx.mult *= 1 + aura;
          }
          run('hit', ctx);
          ctx.finalDamage = ctx.baseDamage * ctx.mult;
          if (ctx.chargeUsed) { api.onDischarge?.(p, ctx.target, ctx.chargeUsed); run('discharge', ctx); }
          // 2) 标价掉金
          if (api.getStatus(ctx.target, 'price') > 0) {
            ctx.target._markPaid = (ctx.target._markPaid ?? 0) + 1;
            if (ctx.target._markPaid <= 3) {
              const owner = statusOwners.get(ctx.target)?.price ?? p;
              api.addGold(owner, Math.round(6 * equipmentLevel(owner, 'gr_c2')));
            }
          }
          run('afterHit', ctx);
          // 爆破专家：TNT 直击立刻引爆
          if (ctx.ore?.rarity === 'tnt' && transformed(p, 'blast') && isAlive(ctx.target)) detonate(ctx.target, p);
          // 依赖最终伤害的兑现（撼地锤头冲击波）放在 afterHit；这里返回最终值给游戏扣血
          return { damage: ctx.finalDamage, mult: ctx.mult, crackConsumed: ctx.crackConsumed ?? 0 };
        }
        case 'damaged': {
          const lampCombo = (ctx.shieldBefore ?? 0) > 0; // 合击·稳灯连击
          if (!lampCombo) {
            const c = api.getResource(p, 'combo');
            api.setResource(p, 'combo', stat(p, 'comboHalveOnHit') ? Math.floor(c / 2) : 0);
          }
          if ((ctx.shieldBefore ?? 0) > 0 && api.getShield(p) <= 0) {
            run('shieldBreak', ctx);
            if (transformed(p, 'lamp')) {
              api.enemiesNear(p.x, p.y, 80).forEach(e => api.interrupt(e, p));
              const ally = (ctx.allies ?? []).filter(a => a !== p && !a.downed).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
              if (ally) api.addShield(ally, 8);
            }
          }
          return ctx;
        }
        case 'whiff':
          api.setResource(p, 'combo', 0);
          return ctx;
        case 'combatStart':
          if (!(stat(p, 'momentumCarry') > 0)) api.setResource(p, 'momentum', 0);
          else api.setResource(p, 'momentum', Math.floor(api.getResource(p, 'momentum') / 2));
          api.setResource(p, 'combo', 0);
          zapAcc.delete(p);
          run(trigger, ctx);
          return ctx;
        default:
          run(trigger, ctx);
          return ctx;
      }
    }

    // 雷弧每打到一个敌人，游戏调用这个（合击·雷火引爆）
    function onChainHit(enemy, byPlayer) {
      if (api.getStatus(enemy, 'fuse') > 0) detonate(enemy, byPlayer);
    }

    function onEnemyDeath(enemy, enemies) {
      const owner = statusOwners.get(enemy)?.burn;
      const burn = api.getStatus(enemy, 'burn');
      if (!burn || !owner || !transformed(owner, 'ember')) return;
      const next = enemies.filter(e => e !== enemy && isAlive(e))
        .sort((a, b) => Math.hypot(a.x - enemy.x, a.y - enemy.y) - Math.hypot(b.x - enemy.x, b.y - enemy.y))[0];
      if (next) applyStatus(next, 'burn', burn, owner);
    }

    // 每帧调用：灼痕结算 + 导雷体自动放电
    const burnAcc = new WeakMap();
    const zapAcc = new WeakMap();
    function tick(dt, enemies, players = []) {
      clock += dt;
      for (const e of enemies) {
        if (!isAlive(e)) continue;
        const b = api.getStatus(e, 'burn');
        if (b <= 0) continue;
        const acc = (burnAcc.get(e) ?? 0) + dt;
        if (acc < TUNING.burnTick) { burnAcc.set(e, acc); continue; }
        burnAcc.set(e, acc - TUNING.burnTick);
        const owner = statusOwners.get(e)?.burn;
        let dmg = b;
        if (owner) {
          const amp = stat(owner, 'burnLowOilAmp');
          if (amp) dmg *= 1 + amp * Math.floor((1 - api.getOil(owner) / (owner.maxOil || 100)) * 10);
        }
        api.dealDamage(e, dmg, { source: 'burn', player: owner });
        if (!isAlive(e)) continue;
        const noDecay = owner && (stat(owner, 'burnNoDecay') > 0 || (transformed(owner, 'ember') && api.getOil(owner) < (owner.maxOil || 100) / 2));
        const ticks = (e._burnTicks = (e._burnTicks ?? 0) + 1);
        if (!noDecay && ticks % TUNING.burnDecayEvery === 0) api.setStatus(e, 'burn', b - 1);
      }
      for (const p of players) {
        if (!transformed(p, 'arc') || p.downed) continue;
        if (api.getResource(p, 'charge') < TUNING.dischargeAt) continue;
        const acc = (zapAcc.get(p) ?? 0) + dt;
        if (acc < 1.5) { zapAcc.set(p, acc); continue; }
        zapAcc.set(p, 0);
        const target = enemies.filter(isAlive).sort((a, z) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(z.x - p.x, z.y - p.y))[0];
        if (target) { api.dealDamage(target, 8, { source: 'arc', player: p }); onChainHit(target, p); }
      }
    }

    return { emit, tick, applyStatus, detonate, onChainHit, onEnemyDeath, resourceMax };
  }

  const MinerBuild = {
    FAMILIES, FAMILY_IDS, STATUS, RESOURCE, TUNING, ITEMS, PATH_AFFINITY, SOUL_ITEMS,
    tagsOf, familyCounts, TRANSFORMS, TRANSFORM_NEED, transformationsOf, diffTransforms,
    TEAM_COMBOS, rewardWeight, rollChoices, createBuildRuntime, itemMods,
  };
  if (typeof module === 'object' && module.exports) module.exports = MinerBuild;
  else globalThis.MinerBuild = MinerBuild;
})();
