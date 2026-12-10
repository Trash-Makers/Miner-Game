/* 深坑掘金团 · 「?」未知房 + 文字事件 v1
 * 1) decorateRoute：生成路线后，把第 1~5 层的一部分发育关改成「?」（type: 'mystery'）。
 *    每章 1~3 个；第 0 层、营火商店层、Boss 不动；「?」不会和「?」上下相连，同一层最多一个。
 *    其余节点和原来逐字一样（同种子同地图），所以存档、联机快照都不受影响。
 * 2) reveal：踏进「?」时才知道是什么：事件 58%、发育 15%、灯室 10%、商店 9%、精英 8%（精英只在第 2 层以后）。
 *    同一局同一个「?」永远揭出同样的东西（按 runSeed / 章节 / 节点 id 算，不看谁先点）。
 * 3) 事件房：每人各选一项（和神殿一样各选各的），全员选完一起结算。
 *    「一起推」类选项要至少半数人选才成功（单人时自己选就算）。结算里拿到的装备三选一走原来的领奖界面。
 * 纯数据，不碰 DOM：浏览器挂 globalThis.MinerEvents，服务端 require。只用种子随机，同输入同结果。
 * 作者：黄金矿工bot（claude），2026-11-25。事件文案和数值改动请先找 claude。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MinerEvents = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------- 随机（和 route-v5 同一套 FNV + mulberry32，独立实现免得互相依赖）
  function hash(...parts) {
    let h = 2166136261 >>> 0;
    for (const ch of parts.join('|')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function makeRng(seed) {
    let a = seed >>> 0;
    const rng = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    rng.int = n => Math.floor(rng() * n);
    rng.pick = list => list[rng.int(list.length)];
    rng.weighted = list => {
      const total = list.reduce((s, [w]) => s + w, 0);
      let r = rng() * total;
      for (const [w, v] of list) { if ((r -= w) < 0) return v; }
      return list[list.length - 1][1];
    };
    return rng;
  }

  const TUNING = {
    mysteryChance: 0.22,   // 每个可改的发育关变成「?」的概率
    mysteryMin: 1,
    mysteryMax: 3,
    mysteryRows: [1, 5],   // 只在第 1~5 层
    goldScale: [1, 1.3, 1.6],
    // 揭晓权重：[权重, 类型, 最早层]
    reveal: [[58, 'event', 0], [15, 'growth', 0], [10, 'reliquary', 0], [9, 'shop', 0], [8, 'elite', 2]],
    oilFloor: 1,           // 事件扣灯油最多扣到 1，不会把人扣倒
  };
  const GROWTH_MODES = ['mine', 'timed', 'hunt'];

  /** 金币按章节放大，取 5 的倍数。 */
  const gold = (n, stage) => Math.round(n * TUNING.goldScale[Math.max(0, Math.min(2, stage))] / 5) * 5;

  // ---------------------------------------------------------------- 1) 路线上放「?」
  function decorateRoute(route, runSeed, stage) {
    const rng = makeRng(hash(runSeed, stage, 'mystery-v1'));
    const byId = new Map(route.map(n => [n.id, n]));
    const parents = new Map(route.map(n => [n.id, []]));
    for (const n of route) for (const id of n.next) parents.get(id)?.push(n.id);
    const [lo, hi] = TUNING.mysteryRows;
    const eligible = route
      .filter(n => n.type === 'growth' && n.depth >= lo && n.depth <= hi)
      .sort((a, b) => a.depth - b.depth || a.lane - b.lane);
    const picked = new Set();
    const ok = n => {
      if (picked.size >= TUNING.mysteryMax) return false;
      if ([...picked].some(id => byId.get(id).depth === n.depth)) return false;
      const near = [...n.next, ...parents.get(n.id)];
      return !near.some(id => picked.has(id));
    };
    for (const n of eligible) if (rng() < TUNING.mysteryChance && ok(n)) picked.add(n.id);
    // 一个都没抽到时补一个（优先第 2~4 层，打到中段才遇到）
    if (picked.size < TUNING.mysteryMin && eligible.length) {
      const mid = eligible.filter(n => n.depth >= 2 && n.depth <= 4);
      const pool = (mid.length ? mid : eligible).filter(ok);
      if (pool.length) picked.add(rng.pick(pool).id);
    }
    return route.map(n => {
      if (!picked.has(n.id)) return n;
      const { growthMode, ...rest } = n;
      return { ...rest, type: 'mystery' };
    });
  }

  // ---------------------------------------------------------------- 2) 揭晓
  /**
   * @param {object} node   路线上的「?」节点
   * @param {object} ctx    { runSeed, stage, seenEvents: [eventId] }
   * @returns {{ type, growthMode?, eventId? }}
   */
  function reveal(node, { runSeed, stage, seenEvents = [] }) {
    const rng = makeRng(hash(runSeed, stage, node.id, 'reveal'));
    const table = TUNING.reveal.filter(([, , minRow]) => node.depth >= minRow).map(([w, type]) => [w, type]);
    let type = rng.weighted(table);
    if (type === 'event') {
      const eventId = pickEvent(rng, stage, seenEvents);
      if (eventId) return { type: 'event', eventId };
      type = 'growth'; // 事件抽光了（几乎不会），退回发育
    }
    if (type === 'growth') return { type, growthMode: rng.pick(GROWTH_MODES) };
    return { type };
  }

  function pickEvent(rng, stage, seen = []) {
    const pool = EVENTS.filter(e => !seen.includes(e.id) && (!e.stages || e.stages.includes(stage)));
    if (!pool.length) return null;
    return rng.weighted(pool.map(e => [e.weight ?? 1, e.id]));
  }

  // ---------------------------------------------------------------- 3) 事件表
  /* 选项字段：
   *   cost    { oil, gold, maxOil }  选这个要付的（结算时扣）。oil 不能付到 1 以下；倒地的人不能付 oil。
   *   need    { curse: true, passive: true, soul: true, debt: true }  条件，不满足就灰掉
   *   ops     必得的效果
   *   roll    [[权重, ops, 说明]]  按种子掷一次
   *   coop    { success: ops, fail: ops }  至少半数人选这个才算成功
   *   soulOps 有引魂（能带魂仆）的人改拿这个
   * 效果（op）：
   *   gold n · oil n · maxOil n · debt n · gear kind(normal/elite/treasure) · upgrade n · curse id · cleanse
   *   bless [id]（牌组加一张祝福，不写 id 按种子随机）· wash（最快洗净的一张诅咒立刻变成祝福；没有能洗的就去掉一张诅咒）
   *   sacrifice（献出最低阶被动，换 tier≥2 的人拿 elite、否则 normal 三选一）
   *   supply id（团队背包 cs_1~cs_5）· timeBonus n · extraTnt n · freeOil（全队下一间房不扣进房灯油）
   *   summon kind（下一场战斗开局召出魂仆，只有引魂的人有效）
   *   trim（删一张起手牌）· dupe（复制牌组里最好的一张）· goldOre n（下一场战斗多 n 块大金矿）
   *   peek（本章路线上的「?」显出原形，全队）· bossWeak n（本章 Boss 开场少 n% 血，全队叠加最多 30%）
   *   shopOff n（下一家商店这个人的装备便宜 n%）
   * 金币写的是第 1 章的数，第 2 / 3 章 ×1.3 / ×1.6。
   */
  const LEAVE = { id: 'leave', label: '离开', ops: [] };
  const BOSS_WEAK_MAX = 30; // 「添油」叠起来最多让 Boss 开场少 30% 血
  const EVENTS = [
    {
      id: 'cave_in', name: '塌方的矿道', art: 'rubble',
      text: '前面的巷道塌了半边。碎石后面有矿车的反光，一个人刨不开。',
      options: [
        { id: 'dig', label: '一起刨开', cost: { oil: 6 }, coop: {
          success: [{ op: 'gear', kind: 'normal' }, { op: 'gold', n: 10 }],
          fail: [{ op: 'gold', n: 10 }],
        }, hint: '+10 金；至少半数人一起刨，再各挑一件装备' },
        { id: 'scrape', label: '在碎石里翻翻', ops: [{ op: 'gold', n: 15 }] },
        LEAVE,
      ],
    },
    {
      id: 'lost_miner', name: '迷路的老矿工', art: 'miner',
      text: '一个老矿工蹲在岔口，灯快灭了。他说认得一条近路，只要分他点灯油。',
      options: [
        { id: 'share', label: '分他灯油', cost: { oil: 10 }, ops: [{ op: 'freeOil' }, { op: 'upgrade', n: 1 }],
          hint: '全队下一间房不扣进房灯油；你升级 1 张牌' },
        { id: 'map', label: '买他的手绘地图', cost: { gold: 25 }, ops: [{ op: 'timeBonus', n: 20 }],
          hint: '下一场限时淘金 +20 秒' },
        LEAVE,
      ],
    },
    {
      id: 'dice', name: '翻倒的骰盘', art: 'dice',
      text: '翻倒的矿车上摆着骰盘，押注的人早不见了，筹码还在。',
      options: [
        { id: 'small', label: '押一小注', cost: { gold: 20 }, roll: [
          [50, [{ op: 'gold', n: 45 }], '赢了'],
          [50, [], '输了'],
        ], hint: '一半机会拿回 45 金' },
        { id: 'big', label: '全押上去', cost: { gold: 50 }, roll: [
          [40, [{ op: 'gold', n: 120 }], '大赢'],
          [15, [{ op: 'gear', kind: 'treasure' }], '骰盘底下压着一件好东西'],
          [45, [], '输光了'],
        ], hint: '赢 120 金或摸到宝贝，也可能血本无归' },
        LEAVE,
      ],
    },
    {
      id: 'lamp_altar', name: '借火祭台', art: 'altar',
      text: '一排熄掉的矿灯摆在石台上，灯座刻着四个字：借火还火。',
      options: [
        { id: 'offer_gear', label: '献上一件装备', need: { passive: true }, ops: [{ op: 'sacrifice', kind: 'treasure' }],
          hint: '献出最低阶的被动，换一件宝物级三选一' },
        { id: 'offer_oil', label: '献上灯油上限', cost: { maxOil: 8 }, ops: [{ op: 'gear', kind: 'elite' }],
          hint: '灯油上限 -8，换一件精英级三选一' },
        LEAVE,
      ],
    },
    {
      id: 'spring', name: '温泉眼', art: 'spring',
      text: '岩缝里渗出温热的泉水，水面浮着一层油光。',
      options: [
        { id: 'drink', label: '喝一口', ops: [{ op: 'oil', n: 25 }] },
        { id: 'bottle', label: '灌满水壶', ops: [{ op: 'supply', id: 'cs_1' }], hint: '团队背包 +1 备用灯油' },
        { id: 'dip', label: '把钩子浸进去', roll: [
          [70, [{ op: 'upgrade', n: 1 }], '钩子亮得发烫'],
          [30, [{ op: 'curse', id: 'x_rust' }], '钩子锈住了'],
        ], hint: '多半升级 1 张牌，也可能沾上「锈钩」' },
      ],
    },
    {
      id: 'lender', name: '墙缝里的放债人', art: 'lender',
      text: '一个提账本的影子从墙缝里探出头：「利息很公道，每清一间房才涨一成。」',
      options: [
        { id: 'borrow', label: '借 60 金', ops: [{ op: 'gold', n: 60 }, { op: 'debt', n: 60 }],
          hint: '记 60 债，每清一间房涨 10% 利息' },
        { id: 'contract', label: '签一张大单', ops: [{ op: 'debt', n: 120 }, { op: 'gear', kind: 'elite' }],
          hint: '记 120 债，换一件精英级三选一' },
        LEAVE,
      ],
    },
    {
      id: 'rusty_chest', name: '锈住的机关箱', art: 'chest',
      text: '箱锁一碰就嘎吱响，里面有东西在晃。',
      options: [
        { id: 'force', label: '硬撬', roll: [
          [60, [{ op: 'gear', kind: 'normal' }], '箱子开了'],
          [40, [{ op: 'oil', n: -15 }, { op: 'gold', n: 15 }], '铁刺弹出来，只抓到几枚金币'],
        ], hint: '多半拿到装备三选一，也可能被铁刺扎掉 15 灯油' },
        { id: 'careful', label: '慢慢拆', cost: { oil: 5 }, ops: [{ op: 'gold', n: 35 }] },
        LEAVE,
      ],
    },
    {
      id: 'bone_cards', name: '骷髅牌局', art: 'skeleton',
      text: '三具骷髅围着一盏矿灯打牌，空着一个座位。',
      options: [
        { id: 'play', label: '坐下打一把', cost: { gold: 30 }, roll: [
          [50, [{ op: 'gold', n: 80 }], '赢了一把'],
          [50, [], '骷髅出老千'],
        ], soulOps: [{ op: 'gold', n: 80 }, { op: 'summon', kind: 'skeleton' }],
          hint: '一半机会赢 80 金；引魂的人看得穿牌，必赢还能带走一具骸工' },
        { id: 'recruit', label: '请一位跟你走', need: { soul: true }, ops: [{ op: 'summon', kind: 'skeleton' }, { op: 'summon', kind: 'skeleton' }],
          hint: '下一场战斗开局召出骸工（受魂仆上限限制）' },
        LEAVE,
      ],
    },
    {
      id: 'mole_market', name: '鼹鼠集市', art: 'mole',
      text: '鼹鼠们在地洞里摆摊，什么都换，就是不收金子。',
      options: [
        { id: 'swap', label: '拿装备换', need: { passive: true }, ops: [{ op: 'sacrifice' }],
          hint: '献出最低阶的被动，换一件新的三选一（二阶以上换精英级）' },
        { id: 'sell_curse', label: '把诅咒卖给它们', need: { curse: true }, ops: [{ op: 'cleanse' }, { op: 'gold', n: 10 }] },
        { id: 'pet', label: '摸摸鼹鼠', soulOps: [{ op: 'summon', kind: 'digger' }], ops: [{ op: 'oil', n: 8 }],
          hint: '回 8 灯油；引魂的人能带走一只鼹仆' },
      ],
    },
    {
      id: 'echo_well', name: '回声井', art: 'well',
      text: '往井里喊一声，回声会把你的话说得更好听一点。',
      options: [
        { id: 'shout', label: '喊一声', ops: [{ op: 'upgrade', n: 1 }] },
        { id: 'listen', label: '安静地听', ops: [{ op: 'maxOil', n: 4 }, { op: 'oil', n: 4 }] },
        { id: 'wish', label: '投一枚金币许愿', cost: { gold: 20 }, ops: [{ op: 'bless' }],
          hint: '牌组加入一张随机祝福：抽到就生效，不占手牌' },
      ],
    },
    {
      id: 'powder_store', name: '半塌的炸药库', art: 'powder',
      text: '炸药库塌了一半，引线还是干的。',
      options: [
        { id: 'carry', label: '搬两箱走', ops: [{ op: 'extraTnt', n: 2 }], hint: '下一场战斗多投两块大 TNT' },
        { id: 'sell', label: '拆了卖火药', ops: [{ op: 'gold', n: 35 }] },
        { id: 'light', label: '点一根试试', roll: [
          [50, [{ op: 'gold', n: 70 }], '炸出一窝金矿'],
          [50, [{ op: 'oil', n: -18 }], '炸到自己'],
        ], hint: '一半机会炸出 70 金，一半被炸掉 18 灯油' },
      ],
    },
    {
      id: 'night_lamp', name: '守夜灯', art: 'lamp',
      text: '熄灯那晚以后，这是你见过唯一还亮着的守夜灯。灯芯很短。',
      options: [
        { id: 'take', label: '取走灯油', cost: { maxOil: 5 }, ops: [{ op: 'oil', n: 999 }], hint: '灯油回满，上限 -5' },
        { id: 'feed', label: '给它添油', cost: { oil: 15 }, ops: [{ op: 'maxOil', n: 6 }], hint: '灯油上限 +6' },
        LEAVE,
      ],
    },
    {
      id: 'stuck_cart', name: '卡住的矿车', art: 'cart',
      text: '一辆满载的矿车卡在弯道，一个人推不动。',
      options: [
        { id: 'push', label: '一起推', cost: { oil: 5 }, coop: {
          success: [{ op: 'gold', n: 40 }, { op: 'freeOil' }],
          fail: [{ op: 'gold', n: 10 }],
        }, hint: '至少半数人一起推：每人 40 金，全队下一间房不扣进房灯油' },
        { id: 'skim', label: '从车上抓一把', ops: [{ op: 'gold', n: 15 }] },
      ],
    },
    {
      id: 'rookie_relic', name: '新手的工具包', art: 'bag', stages: [0],
      text: '封井名册上划掉了一个名字，旁边放着一只旧工具包。',
      options: [
        { id: 'take', label: '带走工具包', ops: [{ op: 'gear', kind: 'normal' }] },
        { id: 'honor', label: '把名字刻回去', ops: [{ op: 'maxOil', n: 5 }, { op: 'oil', n: 10 }] },
        { id: 'relight', label: '点亮包里的旧矿灯', cost: { oil: 10 }, ops: [{ op: 'bless', id: 'b_lamp' }],
          hint: '牌组加入祝福「长明」：抽到时 +4 灯油，不占手牌' },
      ],
    },
    {
      id: 'ember_rift', name: '会呼吸的裂缝', art: 'lava', stages: [1],
      text: '裂缝里的岩浆一明一暗，像有人在下面拉风箱。',
      options: [
        { id: 'temper', label: '伸钩子进去淬火', cost: { oil: 12 }, ops: [{ op: 'upgrade', n: 2 }] },
        { id: 'scoop', label: '舀一勺炉渣', cost: { oil: 6 }, ops: [{ op: 'supply', id: 'cs_3' }], hint: '团队背包 +1 浓缩燃料棒' },
        LEAVE,
      ],
    },
    {
      id: 'storm_puddle', name: '导电水洼', art: 'storm', stages: [2],
      text: '水洼里噼啪作响，蓝光顺着铁轨往你脚边爬。',
      options: [
        { id: 'ground', label: '用钩子接地', roll: [
          [70, [{ op: 'upgrade', n: 1 }, { op: 'oil', n: 10 }], '电流顺着钩子走了'],
          [30, [{ op: 'oil', n: -15 }, { op: 'upgrade', n: 2 }], '被电得发麻，钩子却更利了'],
        ], hint: '升级牌；可能被电掉 15 灯油' },
        { id: 'charge', label: '给炸药充电', ops: [{ op: 'supply', id: 'cs_4' }], hint: '团队背包 +1 定向爆破雷' },
        LEAVE,
      ],
    },
    {
      id: 'soul_crystal', name: '魂晶', art: 'crystal', stages: [1, 2],
      text: '半透明的晶体里封着一只鼹鼠的影子，还在轻轻刨爪子。',
      options: [
        { id: 'free', label: '敲开晶体', ops: [{ op: 'gold', n: 25 }], soulOps: [{ op: 'summon', kind: 'digger' }, { op: 'summon', kind: 'wisp' }],
          hint: '碎晶卖 25 金；引魂的人能带走它' },
        { id: 'haul', label: '整块挖走', ops: [{ op: 'gold', n: 55 }, { op: 'curse', id: 'x_dread' }], hint: '卖 55 金，牌组塞进「惊魂」' },
        LEAVE,
      ],
    },
    // ---- 2026-12-08 新加的 6 个（删牌、复制牌、大金矿、看清「?」、削弱 Boss、商店定金）----
    {
      id: 'old_forge', name: '废弃的铁匠炉', art: 'forge',
      text: '炉膛里还剩一点余火，砧子上搁着一把没打完的钩爪。',
      options: [
        { id: 'melt', label: '把起手牌回炉', cost: { oil: 6 }, need: { trim: true }, ops: [{ op: 'trim' }],
          hint: '删掉牌组里一张起手牌（强甩 / 灯罩），牌组更精' },
        { id: 'copy', label: '照着打一把', cost: { gold: 30 }, need: { dupe: true }, ops: [{ op: 'dupe' }],
          hint: '复制牌组里最好的一张牌' },
        LEAVE,
      ],
    },
    {
      id: 'gold_idol', name: '鼹鼠金像', art: 'idol',
      text: '一尊鼹鼠金像立在石台上，底座刻着一行小字：拿走我的人，会被鼹鼠记住。',
      options: [
        { id: 'take', label: '把金像搬走', ops: [{ op: 'gold', n: 70 }, { op: 'curse', id: 'x_greed' }], hint: '+70 金，牌组塞进「金蛀」' },
        { id: 'pray', label: '拜一拜', ops: [{ op: 'goldOre', n: 2 }], hint: '下一场战斗多两块大金矿' },
        { id: 'scrape', label: '刮一层金粉', ops: [{ op: 'gold', n: 20 }] },
      ],
    },
    {
      id: 'lamp_ghost', name: '没人提的矿灯', art: 'ghost', stages: [1, 2],
      text: '一盏没人提的矿灯飘在巷道里，灯后的影子朝你招手，好像认得前面的路。',
      options: [
        { id: 'follow', label: '跟着它走', cost: { oil: 4 }, ops: [{ op: 'peek' }],
          hint: '本章路线上剩下的「?」都显出原形（全队都看得到）' },
        { id: 'feed', label: '给它添油', cost: { oil: 12 }, ops: [{ op: 'bossWeak', n: 10 }],
          hint: '它会去本章 Boss 那里捣乱：Boss 开场少 10% 血（全队叠加，最多 30%）' },
        LEAVE,
      ],
    },
    {
      id: 'peddler', name: '地底行商', art: 'peddler',
      text: '一个背着大包的行商从岔道里钻出来：「下一站我也在。先付定金，到时候便宜卖你。」',
      options: [
        { id: 'deposit', label: '付定金', cost: { gold: 25 }, ops: [{ op: 'shopOff', n: 30 }],
          hint: '下一家商店你的装备打 7 折' },
        { id: 'trade', label: '拿灯油换药', cost: { oil: 10 }, ops: [{ op: 'supply', id: 'cs_2' }] },
        LEAVE,
      ],
    },
    {
      id: 'glow_shrooms', name: '荧光菇林', art: 'shrooms',
      text: '铁轨边长了一片发光的蘑菇，菌伞一碰就亮，空气里有股甜味。',
      options: [
        { id: 'eat', label: '摘一把吃', roll: [
          [65, [{ op: 'oil', n: 20 }, { op: 'maxOil', n: 3 }], '浑身暖洋洋'],
          [35, [{ op: 'oil', n: -10 }, { op: 'upgrade', n: 1 }], '头晕眼花，却看懂了一张牌的门道'],
        ], hint: '多半回 20 灯油、上限 +3；也可能被晕掉 10 灯油，换升级 1 张牌' },
        { id: 'harvest', label: '一起采一大筐', cost: { oil: 4 }, coop: {
          success: [{ op: 'gold', n: 35 }, { op: 'goldOre', n: 1 }],
          fail: [{ op: 'gold', n: 10 }],
        }, hint: '至少半数人一起采：每人 35 金，下一场每人多一块大金矿' },
        LEAVE,
      ],
    },
    {
      id: 'miner_grave', name: '矿工的墓', art: 'grave',
      text: '碎石里插着一排木牌，最新的那块上写着熄灯那晚的日期。',
      options: [
        { id: 'light', label: '替他们点灯', cost: { oil: 8 }, ops: [{ op: 'wash' }, { op: 'maxOil', n: 4 }],
          hint: '最快洗净的 1 张诅咒立刻变成祝福，灯油上限 +4' },
        { id: 'dig', label: '翻翻遗物', roll: [
          [55, [{ op: 'gear', kind: 'normal' }], '找到一件还能用的'],
          [45, [{ op: 'curse', id: 'x_rubble' }, { op: 'gold', n: 20 }], '碎石塌下来堵住了手，只摸到几枚金币'],
        ], hint: '多半拿到装备三选一，也可能沾上「堵口」' },
        { id: 'mourn', label: '默哀片刻', ops: [{ op: 'upgrade', n: 1 }] },
      ],
    },
  ];
  const BY_ID = Object.fromEntries(EVENTS.map(e => [e.id, e]));

  // ---------------------------------------------------------------- 选项可不可选
  /* 玩家情况（游戏给）：
   *   { slot, name, oil, maxOil, gold, downed, debt, curses, passives: [{ id, tier, name }], upgradable, soul }
   *   gold = 这个人自己的金币；curses = 牌组里诅咒张数；upgradable = 能升级的牌数；soul = 能带魂仆（helperCap > 0）
   *   trimmable = 能删的起手牌张数；dupable = 有没有能复制的牌
   */
  function sacrificeTarget(pc) {
    const list = (pc.passives ?? []).slice();
    if (!list.length) return null;
    return list.reduce((best, g) => g.tier < best.tier ? g : best, list[0]);
  }

  function blocked(opt, pc) {
    const c = opt.cost ?? {};
    const n = opt.need ?? {};
    if (c.oil && (pc.downed || pc.oil - c.oil < TUNING.oilFloor)) return pc.downed ? '倒地中' : '灯油不够';
    if (c.gold && pc.gold < c.gold) return '金币不够';
    if (c.maxOil && pc.maxOil - c.maxOil < 40) return '灯油上限太低';
    if (n.passive && !sacrificeTarget(pc)) return '没有被动装备';
    if (n.curse && !(pc.curses > 0)) return '牌组里没有诅咒';
    if (n.soul && !pc.soul) return '要引魂流派';
    if (n.trim && !(pc.trimmable > 0)) return '没有能删的起手牌';
    if (n.dupe && !pc.dupable) return '没有能复制的牌';
    return '';
  }

  /** 给界面：每个选项的文字、代价、可不可选。金币已经按章节换算好。 */
  function options(eventId, pc, stage) {
    const e = BY_ID[eventId];
    if (!e) return [];
    return e.options.map(opt => {
      const cost = scaleCost(opt.cost, stage);
      const reason = blocked({ ...opt, cost }, pc);
      const target = opt.ops?.some(o => o.op === 'sacrifice') ? sacrificeTarget(pc) : null;
      return {
        id: opt.id,
        label: scaleText(opt.label, stage),
        cost,
        costText: costText(cost),
        hint: scaleText(opt.hint ?? describeOps(opt.ops ?? [], stage), stage) + (target ? `（会献出「${target.name}」）` : ''),
        coop: Boolean(opt.coop),
        gamble: Boolean(opt.roll),
        soulBonus: Boolean(opt.soulOps && pc.soul),
        enabled: !reason,
        reason,
      };
    });
  }

  function scaleCost(cost, stage) {
    if (!cost) return {};
    return { ...cost, ...(cost.gold ? { gold: gold(cost.gold, stage) } : {}) };
  }
  function costText(cost) {
    return [cost.oil && `${cost.oil} 灯油`, cost.gold && `${cost.gold} 金`, cost.maxOil && `${cost.maxOil} 灯油上限`].filter(Boolean).join(' · ');
  }
  // 提示里写的「45 金」这类数字也跟着章节放大
  function scaleText(text, stage) {
    return stage ? text.replace(/(\d+) (金|债)/g, (_, n, unit) => `${gold(Number(n), stage)} ${unit}`) : text;
  }

  const KIND_NAME = { normal: '装备', elite: '精英级装备', treasure: '宝物级装备' };
  const SUPPLY_NAME = { cs_1: '备用灯油', cs_2: '紧急复苏剂', cs_3: '浓缩燃料棒', cs_4: '定向爆破雷', cs_5: '赌矿封签' };
  const CURSE_NAME = { x_leak: '漏油', x_rust: '锈钩', x_dud: '哑火', x_greed: '金蛀', x_rubble: '堵口', x_dread: '惊魂' };
  const BLESS_NAME = { b_lamp: '长明', b_oiled: '油绳', b_edge: '开锋', b_coin: '招财', b_ward: '护石', b_calm: '定神' };
  const SUMMON_NAME = { skeleton: '骸工', digger: '鼹仆', wisp: '萤灵', crab: '蟹卫' };
  function describeOp(o, stage) {
    switch (o.op) {
      case 'gold': return o.n >= 0 ? `+${gold(o.n, stage)} 金` : `-${gold(-o.n, stage)} 金`;
      case 'oil': return o.n >= 999 ? '灯油回满' : o.n >= 0 ? `+${o.n} 灯油` : `-${-o.n} 灯油`;
      case 'maxOil': return `灯油上限 ${o.n >= 0 ? '+' : ''}${o.n}`;
      case 'debt': return `记 ${gold(o.n, stage)} 债`;
      case 'gear': return `${KIND_NAME[o.kind] ?? '装备'}三选一`;
      case 'upgrade': return `升级 ${o.n} 张牌`;
      case 'curse': return `牌组加入「${CURSE_NAME[o.id] ?? o.id}」`;
      case 'cleanse': return '去掉 1 张诅咒';
      case 'bless': return o.id ? `牌组加入祝福「${BLESS_NAME[o.id] ?? o.id}」` : '牌组加入一张随机祝福';
      case 'wash': return '最快洗净的 1 张诅咒立刻变成祝福';
      case 'sacrifice': return `献出一件被动，换${KIND_NAME[o.kind] ?? '装备'}三选一`;
      case 'supply': return `团队背包 +1 ${SUPPLY_NAME[o.id] ?? o.id}`;
      case 'timeBonus': return `下一场限时淘金 +${o.n} 秒`;
      case 'extraTnt': return `下一场战斗多 ${o.n} 块大 TNT`;
      case 'freeOil': return '全队下一间房不扣进房灯油';
      case 'summon': return `下一场开局召出${SUMMON_NAME[o.kind] ?? o.kind}`;
      case 'removeGear': return `交出「${o.name ?? o.id}」`;
      case 'trim': return '删掉 1 张起手牌';
      case 'dupe': return '复制 1 张牌';
      case 'goldOre': return `下一场战斗多 ${o.n} 块大金矿`;
      case 'peek': return '本章的「?」显出原形';
      case 'bossWeak': return `本章 Boss 开场 -${o.n}% 血`;
      case 'shopOff': return `下一家商店装备 ${10 - o.n / 10} 折`;
      default: return '';
    }
  }
  function describeOps(ops, stage) {
    return ops.map(o => describeOp(o, stage)).filter(Boolean).join('，') || '什么也不做';
  }

  // ---------------------------------------------------------------- 结算
  /**
   * 全员选完后调用一次。
   * @param {string} eventId
   * @param {object} picks  { [slot]: optionId }（没选的人当离开）
   * @param {object} ctx    { runSeed, stage, nodeId, players: [玩家情况] }
   * @returns {{ coop, players: { [slot]: { option, ops, text } }, notice }}
   *   ops 已经换算好章节金币、代价也写成负数 op 放在最前面；游戏逐条交给 applyOps。
   */
  function settle(eventId, picks, ctx) {
    const e = BY_ID[eventId];
    if (!e) throw new Error('events: unknown event ' + eventId);
    const { stage = 0, runSeed = 0, nodeId = '' } = ctx;
    const players = ctx.players ?? [];
    const chosen = {};
    for (const pc of players) {
      const opt = e.options.find(o => o.id === picks[pc.slot]) ?? LEAVE;
      chosen[pc.slot] = blocked({ ...opt, cost: scaleCost(opt.cost, stage) }, pc) ? LEAVE : opt;
    }
    const coopOpt = e.options.find(o => o.coop);
    let coop = null;
    if (coopOpt) {
      const count = players.filter(pc => chosen[pc.slot] === coopOpt).length;
      const need = coopNeed(players.length);
      coop = { option: coopOpt.id, count, need, success: count >= need };
    }
    const out = {};
    const lines = [];
    for (const pc of players) {
      const opt = chosen[pc.slot];
      const rng = makeRng(hash(runSeed, stage, nodeId, pc.slot, eventId, 'settle'));
      const ops = [];
      const cost = scaleCost(opt.cost, stage);
      if (cost.oil) ops.push({ op: 'oil', n: -cost.oil, cost: true });
      if (cost.gold) ops.push({ op: 'gold', n: -cost.gold, cost: true });
      if (cost.maxOil) ops.push({ op: 'maxOil', n: -cost.maxOil, cost: true });
      let note = '';
      let body;
      if (opt.soulOps && pc.soul) { body = opt.soulOps; note = '引魂'; }
      else if (opt.coop) { body = coop.success ? opt.coop.success : opt.coop.fail; note = coop.success ? '合力成功' : '人手不够'; }
      else if (opt.roll) {
        const [ops2, text] = rng.weighted(opt.roll.map(([w, o, t]) => [w, [o, t]]));
        body = ops2; note = text;
      } else body = opt.ops ?? [];
      for (const o of body) ops.push(...resolveOp(o, pc, stage));
      const text = opt === LEAVE ? `${pc.name ?? `P${pc.slot + 1}`} 离开了` :
        `${pc.name ?? `P${pc.slot + 1}`}「${scaleText(opt.label, stage)}」${note ? `（${note}）` : ''}：${ops.filter(o => !o.cost).map(o => describeOp(o, 0)).filter(Boolean).join('，') || '没有收获'}`;
      out[pc.slot] = { option: opt.id, ops, text };
      lines.push(text);
    }
    return { coop, players: out, notice: `${e.name}：${lines.join('；')}。` };
  }

  /** 半数（向上取整）：1 人 1、2 人 1、3 人 2、4 人 2。 */
  function coopNeed(n) { return Math.max(1, Math.ceil(n / 2)); }

  // 把章节金币、献祭目标写死，游戏拿到的都是最终数字
  function resolveOp(o, pc, stage) {
    switch (o.op) {
      case 'gold': return [{ op: 'gold', n: o.n >= 0 ? gold(o.n, stage) : -gold(-o.n, stage) }];
      case 'debt': return [{ op: 'debt', n: gold(o.n, stage) }];
      case 'sacrifice': {
        const target = sacrificeTarget(pc);
        if (!target) return [];
        return [{ op: 'removeGear', id: target.id, name: target.name },
          { op: 'gear', kind: o.kind ?? (target.tier >= 2 ? 'elite' : 'normal') }];
      }
      case 'summon': return pc.soul ? [{ ...o }] : [];
      default: return [{ ...o }];
    }
  }

  /**
   * 把一个人的 ops 交给游戏执行。adapter 由游戏实现（见设计文档），缺的方法会被跳过并记进 skipped。
   * freeOil 在同一次结算里只算一次：传同一个 shared 对象进来即可。
   */
  function applyOps(ops, adapter, player, shared = {}) {
    const skipped = [];
    for (const raw of ops) {
      const o = { ...raw };
      if (o.op === 'freeOil') { if (shared.freeOil) continue; shared.freeOil = true; }
      if (o.op === 'oil' && o.n < 0) o.n = Math.max(o.n, -Math.max(0, (adapter.oilOf?.(player) ?? Infinity) - TUNING.oilFloor));
      const fn = adapter[o.op];
      if (typeof fn !== 'function') { skipped.push(o.op); continue; }
      fn.call(adapter, player, o);
    }
    return { skipped };
  }

  function get(id) { return BY_ID[id] ?? null; }

  return {
    TUNING, EVENTS, GROWTH_MODES,
    hash, makeRng, gold,
    decorateRoute, reveal, pickEvent,
    get, options, settle, applyOps, coopNeed, describeOps, sacrificeTarget, BOSS_WEAK_MAX,
  };
});
