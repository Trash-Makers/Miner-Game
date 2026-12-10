// 全队选路拔河 + 「?」事件房 自检。用法：node tools/team-route-test.mjs [游戏目录]
import { createRequire } from 'node:module';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? process.cwd());
const require = createRequire(path.join(dir, 'x.js'));
const Vote = require('./miner-route-vote.js');
const Events = require('./miner-events-v1.js');
const RouteV5 = require('./miner-route-v5.js');

let pass = 0;
const fails = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else fails.push(name + (extra ? ` · ${extra}` : ''));
}
const near = (a, b, eps = 0.05) => Math.abs(a - b) <= eps;

// ------------------------------------------------------------ 选路拔河
const C3 = [{ id: 'r1l1', type: 'growth', lane: 1 }, { id: 'r1l2', type: 'shop', lane: 2 }, { id: 'r1l3', type: 'elite', lane: 3 }];
const voters = (n, extra = {}) => Array.from({ length: n }, (_, slot) => ({ slot, hookPull: 1, ...(extra[slot] ?? {}) }));
function run(vote, until = 40, dt = 1 / 30, each) {
  for (let t = 0; t < until && !vote.result; t += dt) { vote.events.length = 0; Vote.tick(vote, dt); each?.(vote, t); }
  return vote.result;
}

ok(Vote.pullOf({ hookPull: 1.4 }) === 1.2, '重锤拉力 1.2', Vote.pullOf({ hookPull: 1.4 }));
ok(Vote.pullOf({ hookPull: 0.8 }) === 0.9, '猎脉拉力 0.9', Vote.pullOf({ hookPull: 0.8 }));
ok(Vote.pullOf({ hookPull: 1, downed: true }) === 0.5, '倒地拉力减半');

{ // 全员同一岔口
  const v = Vote.create(C3, voters(3));
  for (const s of [0, 1, 2]) Vote.cast(v, s, 'r1l3');
  const r = run(v);
  ok(r?.winner === 'r1l3' && r.reason === 'unanimous', '全员同岔口直接出发', JSON.stringify(r));
  ok(r && r.at >= 1.5 && r.at <= 1.75, '全员同岔口约 1.6 秒出发', r?.at);
  ok(r?.losers.length === 0, '全员同岔口没有输家');
}
{ // 1 对 1 势均力敌：加时到 30 秒后按保底顺序（发育优先）
  const v = Vote.create(C3, voters(2));
  Vote.cast(v, 0, 'r1l3'); Vote.cast(v, 1, 'r1l1');
  let extends_ = 0;
  const r = run(v, 40, 1 / 30, vv => { extends_ += vv.events.filter(e => e.type === 'extend').length; });
  ok(r?.reason === 'fallback' && r.winner === 'r1l1', '平手加时后保底选发育', JSON.stringify(r));
  ok(r?.extended === 3 && extends_ >= 3, '平手加时 3 次', r?.extended);
  ok(r && near(r.at, 30, 0.1), '最多 30 秒', r?.at);
  ok(r?.losers.join() === '0', '拉精英的人记为输家（下次先手）');
}
{ // 2 对 1：15 秒按人多的走
  const v = Vote.create(C3, voters(3));
  Vote.cast(v, 0, 'r1l2'); Vote.cast(v, 1, 'r1l2'); Vote.cast(v, 2, 'r1l3');
  const r = run(v);
  ok(r?.winner === 'r1l2' && r.reason === 'timer' && near(r.at, 15, 0.05), '2 对 1 到 15 秒人多的赢', JSON.stringify(r));
  ok(r && near(r.scores.r1l2, 2 * 14.4, 0.2) && near(r.scores.r1l3, 14.4, 0.2), '2 对 1 分数', JSON.stringify(r?.scores));
}
{ // 咬牙拉：限制和翻盘
  const v = Vote.create(C3, voters(2));
  Vote.cast(v, 0, 'r1l1'); Vote.cast(v, 1, 'r1l3');
  ok(Vote.heave(v, 1, 80).reason === 'not-latched', '没挂上不能咬牙');
  Vote.tick(v, 0.7);
  ok(Vote.heave(v, 1, 12).reason === 'oil', '灯油低于 13 不能咬牙');
  const h1 = Vote.heave(v, 1, 80);
  ok(h1.ok && h1.oilCost === 3, '咬牙花 3 灯油');
  ok(Vote.heave(v, 1, 80).reason === 'cooldown', '咬牙冷却 1.5 秒');
  Vote.tick(v, 1.6); ok(Vote.heave(v, 1, 80).ok, '冷却后第二次');
  Vote.tick(v, 1.6); ok(Vote.heave(v, 1, 80).ok, '第三次');
  Vote.tick(v, 1.6); ok(Vote.heave(v, 1, 80).reason === 'max', '一次选路最多 3 次');
  const r = run(v);
  ok(r?.winner === 'r1l3' && r.reason === 'timer', '1 对 1 咬牙 3 次翻盘', JSON.stringify(r));
}
{ // 先手
  const v = Vote.create(C3, voters(2, { 1: { headStart: true } }));
  Vote.cast(v, 0, 'r1l1'); Vote.cast(v, 1, 'r1l3');
  Vote.tick(v, 0.65);
  ok(near(v.scores.r1l3, 3, 0.01) && near(v.scores.r1l1, 0, 0.01), '先手挂上时直接 +3', JSON.stringify(v.scores));
  const r = run(v);
  ok(r?.winner === 'r1l3' && r.reason === 'overtime' && r.extended === 3, '先手在 1 对 1 里加时后领先赢', JSON.stringify(r));
  ok(v.ropes[1].headStart === false, '先手只用一次');
}
{ // 换岔口：已拉过去的不退
  const v = Vote.create(C3, voters(2));
  Vote.cast(v, 1, 'r1l3');
  Vote.cast(v, 0, 'r1l1');
  Vote.tick(v, 3);
  const before = v.scores.r1l1;
  Vote.cast(v, 0, 'r1l2');
  Vote.tick(v, 3);
  ok(v.scores.r1l1 === before && v.scores.r1l2 > 0, '换岔口后旧分数保留', JSON.stringify(v.scores));
}
{ // 只有一个岔口
  const v = Vote.create([{ id: 'boss', type: 'boss', lane: 2 }], voters(2));
  Vote.cast(v, 0, 'boss');
  const r = run(v);
  ok(r?.winner === 'boss' && r.reason === 'single' && near(r.at, 4, 0.05), '单岔口最多等 4 秒', JSON.stringify(r));
}
{ // 没人出钩
  const v = Vote.create(C3, voters(3));
  const r = run(v);
  ok(r?.reason === 'empty' && r.winner === 'r1l1', '没人出钩按保底选发育', JSON.stringify(r));
  ok(r && near(r.at, 15, 0.05), '没人出钩 15 秒结束');
}
{ // 有人掉线
  const v = Vote.create(C3, voters(3));
  Vote.cast(v, 0, 'r1l2'); Vote.cast(v, 1, 'r1l2');
  Vote.tick(v, 2);
  ok(!v.result, '有人没出钩时不算全员');
  Vote.drop(v, 2);
  const r = run(v);
  ok(r?.reason === 'unanimous' && r.winner === 'r1l2', '掉线的人不再等', JSON.stringify(r));
}
{ // 非法操作
  const v = Vote.create(C3, voters(2));
  ok(Vote.cast(v, 0, 'nope').reason === 'bad-node', '不能选不在候选里的节点');
  ok(Vote.cast(v, 9, 'r1l1').reason === 'no-voter', '不在队里的人不能出钩');
  Vote.cast(v, 0, 'r1l1');
  ok(Vote.cast(v, 0, 'r1l1').reason === 'same', '重复出钩忽略');
}
{ // 步长不同结果一样
  const play = dt => {
    const v = Vote.create(C3, voters(3, { 0: { hookPull: 1.4 }, 2: { hookPull: 0.8 } }));
    Vote.cast(v, 0, 'r1l1'); Vote.cast(v, 1, 'r1l3'); Vote.cast(v, 2, 'r1l3');
    return run(v, 40, dt);
  };
  const a = play(1 / 60), b = play(0.1), c = play(1 / 20);
  ok(a.winner === b.winner && b.winner === c.winner && a.reason === b.reason, '帧率不同结果一致', [a, b, c].map(r => r.winner + '/' + r.reason + '/' + r.at).join(' '));
}
{ // 界面数据
  const v = Vote.create(C3, voters(2));
  Vote.cast(v, 0, 'r1l2'); Vote.tick(v, 2);
  const view = Vote.view(v, 0);
  ok(view.me.latched && view.me.target === 'r1l2' && view.me.heavesLeft === 3, '界面：我的钩子');
  ok(view.nodes.find(n => n.id === 'r1l2').leading && near(view.timeLeft, 13, 0.01), '界面：领先和剩余时间', JSON.stringify(view));
  ok(JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v), '选路状态能直接放进联机快照');
}

// ------------------------------------------------------------ 全员准备
{
  const c = Vote.createReady('start', [0, 1, 2], 0);
  ok(!Vote.pressReady(c, 1), '一人准备不出发');
  ok(!Vote.pressReady(c, 0), '房主准备也要等其他人');
  ok(!Vote.pressReady(c, 0), '8 秒内房主不能强制');
  Vote.tickReady(c, 8.1);
  ok(Vote.readyView(c, 0).canForce, '8 秒后房主可以强制');
  ok(!Vote.readyView(c, 1).canForce, '队员不能强制');
  ok(Vote.pressReady(c, 0) && c.forced, '房主强制出发');
  const d = Vote.createReady('next', [0, 1], 0);
  Vote.pressReady(d, 0);
  ok(Vote.dropReady(d, 1), '没准备的人掉线后直接出发');
  const e = Vote.createReady('next', [0, 1], 0);
  Vote.pressReady(e, 1);
  ok(Vote.pressReady(e, 0) && !e.forced, '全员准备直接出发');
}

// ------------------------------------------------------------ 「?」放置
const SEEDS = 1500;
let mysteryTotal = 0;
const perChapter = [0, 0, 0, 0];
let placeBad = 0, keepBad = 0, problemBad = 0;
for (let s = 0; s < SEEDS; s++) {
  for (let stage = 0; stage < 3; stage++) {
    const seed = Events.hash('seed', s) ;
    const base = RouteV5.generate(seed, stage);
    const deco = Events.decorateRoute(base, seed, stage);
    const again = Events.decorateRoute(RouteV5.generate(seed, stage), seed, stage);
    if (JSON.stringify(deco) !== JSON.stringify(again)) placeBad++;
    const mys = deco.filter(n => n.type === 'mystery');
    mysteryTotal += mys.length;
    perChapter[Math.min(3, mys.length)]++;
    const ids = new Set(mys.map(n => n.id));
    const rows = new Set();
    for (const n of mys) {
      const orig = base.find(o => o.id === n.id);
      if (orig.type !== 'growth' || n.depth < 1 || n.depth > 5 || 'growthMode' in n) placeBad++;
      if (rows.has(n.depth)) placeBad++;
      rows.add(n.depth);
      if (n.next.some(id => ids.has(id))) placeBad++;
    }
    for (const n of deco) {
      if (n.type === 'mystery') continue;
      if (JSON.stringify(n) !== JSON.stringify(base.find(o => o.id === n.id))) keepBad++;
    }
    if (RouteV5.problems(deco).length) problemBad++;
  }
}
const chapters = SEEDS * 3;
ok(placeBad === 0, '「?」只放在第 1~5 层发育关、同层最多一个、不上下相连、同种子相同', placeBad);
ok(keepBad === 0, '其余节点和原地图逐字一样', keepBad);
ok(problemBad === 0, '加「?」后地图检查仍然干净', problemBad);
ok(perChapter[0] === 0, '每章至少一个「?」', JSON.stringify(perChapter));
const avg = mysteryTotal / chapters;
ok(avg >= 1.3 && avg <= 2.3, '平均每章 1.3~2.3 个「?」', avg.toFixed(2));

// ------------------------------------------------------------ 揭晓
{
  const tally = {};
  let eliteLow = 0, badEvent = 0, nondet = 0;
  for (let s = 0; s < 4000; s++) {
    const node = { id: `r${1 + (s % 5)}l${s % 5}`, depth: 1 + (s % 5), type: 'mystery' };
    const stage = s % 3;
    const r = Events.reveal(node, { runSeed: s * 7919, stage, seenEvents: [] });
    const r2 = Events.reveal(node, { runSeed: s * 7919, stage, seenEvents: [] });
    if (JSON.stringify(r) !== JSON.stringify(r2)) nondet++;
    tally[r.type] = (tally[r.type] ?? 0) + 1;
    if (r.type === 'elite' && node.depth < 2) eliteLow++;
    if (r.type === 'event') {
      const e = Events.get(r.eventId);
      if (!e || (e.stages && !e.stages.includes(stage))) badEvent++;
    }
    if (r.type === 'growth' && !Events.GROWTH_MODES.includes(r.growthMode)) badEvent++;
  }
  ok(nondet === 0, '揭晓结果同种子固定');
  ok(eliteLow === 0, '第 1 层的「?」不会揭出精英');
  ok(badEvent === 0, '揭出的事件符合章节、发育关带玩法');
  const share = t => (tally[t] ?? 0) / 4000;
  ok(share('event') > 0.5 && share('event') < 0.66, '事件约 58%', share('event'));
  ok(share('growth') > 0.11 && share('growth') < 0.2, '发育约 15%', share('growth'));
  ok(share('elite') > 0.03 && share('elite') < 0.1, '精英约 6~8%', share('elite'));
  // 一局里不重复
  const seen = [];
  for (let i = 0; i < 40; i++) {
    const r = Events.reveal({ id: `r2l${i % 5}`, depth: 2, type: 'mystery' }, { runSeed: 1000 + i, stage: 0, seenEvents: seen });
    if (r.type === 'event') { ok(!seen.includes(r.eventId), '同一局事件不重复', r.eventId); seen.push(r.eventId); }
  }
}

// ------------------------------------------------------------ 事件表检查
const OPS = new Set(['gold', 'oil', 'maxOil', 'debt', 'gear', 'upgrade', 'curse', 'cleanse', 'bless', 'wash', 'sacrifice', 'supply', 'timeBonus', 'extraTnt', 'freeOil', 'summon', 'trim', 'dupe', 'goldOre', 'peek', 'bossWeak', 'shopOff']);
const SUPPLIES = new Set(['cs_1', 'cs_2', 'cs_3', 'cs_4', 'cs_5']);
const CURSES = new Set(['x_leak', 'x_rust', 'x_dud', 'x_greed', 'x_rubble', 'x_dread']);
const BLESSES = new Set(['b_lamp', 'b_oiled', 'b_edge', 'b_coin', 'b_ward', 'b_calm']);
const SUMMONS = new Set(['skeleton', 'wisp', 'digger', 'crab']);
const KINDS = new Set(['normal', 'elite', 'treasure']);
function checkOps(ops, where) {
  for (const o of ops ?? []) {
    ok(OPS.has(o.op), `${where} 效果合法`, o.op);
    if (o.op === 'supply') ok(SUPPLIES.has(o.id), `${where} 补给存在`, o.id);
    if (o.op === 'curse') ok(CURSES.has(o.id), `${where} 诅咒存在`, o.id);
    if (o.op === 'bless' && o.id) ok(BLESSES.has(o.id), `${where} 祝福存在`, o.id);
    if (o.op === 'summon') ok(SUMMONS.has(o.kind), `${where} 魂仆存在`, o.kind);
    if (o.op === 'gear') ok(KINDS.has(o.kind), `${where} 装备档次`, o.kind);
    if (o.op === 'sacrifice' && o.kind) ok(KINDS.has(o.kind), `${where} 献祭档次`, o.kind);
    if (['gold', 'oil', 'maxOil', 'debt', 'upgrade', 'timeBonus', 'extraTnt', 'goldOre', 'bossWeak', 'shopOff'].includes(o.op)) ok(Number.isFinite(o.n) && o.n !== 0, `${where} 数值`, JSON.stringify(o));
  }
}
const ids = new Set();
for (const e of Events.EVENTS) {
  ok(!ids.has(e.id), '事件 id 不重复', e.id); ids.add(e.id);
  ok(e.name && e.text && e.text.length <= 60, `${e.id} 有标题和不超过 60 字的描述`, e.text?.length);
  ok(e.options.length >= 2 && e.options.length <= 3, `${e.id} 2~3 个选项`);
  ok(new Set(e.options.map(o => o.id)).size === e.options.length, `${e.id} 选项 id 不重复`);
  ok(e.options.filter(o => o.coop).length <= 1, `${e.id} 最多一个合力选项`);
  for (const o of e.options) {
    const where = `${e.id}.${o.id}`;
    ok(o.label && o.label.length <= 8, `${where} 选项名不超过 8 字`, o.label);
    checkOps(o.ops, where); checkOps(o.soulOps, where);
    if (o.coop) { ok(Array.isArray(o.coop.success) && Array.isArray(o.coop.fail), `${where} 合力有成败`); checkOps(o.coop.success, where); checkOps(o.coop.fail, where); }
    if (o.roll) { ok(o.roll.every(([w, ops, t]) => w > 0 && Array.isArray(ops) && t), `${where} 掷骰格式`); o.roll.forEach(([, ops]) => checkOps(ops, where)); }
  }
}
for (let stage = 0; stage < 3; stage++) {
  const n = Events.EVENTS.filter(e => !e.stages || e.stages.includes(stage)).length;
  ok(n >= 12, `第 ${stage + 1} 章至少 12 个事件`, n);
}

// 最惨的人（倒地、没钱、没装备、没诅咒、灯油上限 40）每个事件也至少有一个能选
const worst = { slot: 0, name: '惨', oil: 0, maxOil: 40, gold: 0, downed: true, debt: 0, curses: 0, passives: [], upgradable: 0, soul: false };
const rich = { slot: 1, name: '富', oil: 90, maxOil: 120, gold: 999, downed: false, debt: 0, curses: 1,
  passives: [{ id: 'g_a', tier: 2, name: '甲' }, { id: 'g_b', tier: 1, name: '乙' }], upgradable: 5, soul: true, trimmable: 2, dupable: true };
for (const e of Events.EVENTS) {
  for (let stage = 0; stage < 3; stage++) {
    const optsW = Events.options(e.id, worst, stage);
    ok(optsW.some(o => o.enabled), `${e.id} 最惨的人也有能选的`);
    const optsR = Events.options(e.id, rich, stage);
    ok(optsR.every(o => o.enabled), `${e.id} 条件都满足时全部能选`, optsR.filter(o => !o.enabled).map(o => o.id + ':' + o.reason).join());
    ok(optsR.every(o => o.hint && !o.hint.includes('undefined')), `${e.id} 每个选项都有说明`);
  }
}
{
  const lamp = Events.options('lamp_altar', rich, 0).find(o => o.id === 'offer_gear');
  ok(lamp.hint.includes('「乙」'), '献祭说明写出会献掉哪一件（最低阶）', lamp.hint);
  const dice2 = Events.options('dice', rich, 2).find(o => o.id === 'small');
  ok(dice2.cost.gold === 30 && dice2.hint.includes('70 金'), '第 3 章金币 ×1.6', JSON.stringify(dice2));
}

// ------------------------------------------------------------ 结算
const P = (slot, extra = {}) => ({ slot, name: `P${slot + 1}`, oil: 60, maxOil: 100, gold: 100, downed: false, debt: 0, curses: 0, passives: [{ id: `g${slot}`, tier: 1, name: `件${slot}` }], upgradable: 3, soul: false, trimmable: 1, dupable: true, ...extra });
ok([1, 2, 3, 4].map(Events.coopNeed).join() === '1,1,2,2', '合力人数：1/1/2/2');
for (let n = 1; n <= 4; n++) {
  const players = Array.from({ length: n }, (_, i) => P(i));
  const need = Events.coopNeed(n);
  const picksOk = Object.fromEntries(players.map((p, i) => [p.slot, i < need ? 'push' : 'skim']));
  const r = Events.settle('stuck_cart', picksOk, { runSeed: 9, stage: 0, nodeId: 'r3l2', players });
  ok(r.coop.success && r.coop.count === need, `${n} 人：${need} 人推就成功`);
  ok(r.players[0].ops[0].op === 'oil' && r.players[0].ops[0].n === -5 && r.players[0].ops[0].cost, `${n} 人：代价排在最前`);
  ok(r.players[0].ops.some(o => o.op === 'freeOil'), `${n} 人：成功给免进房灯油`);
  if (need > 1) {
    const picksBad = Object.fromEntries(players.map((p, i) => [p.slot, i === 0 ? 'push' : 'skim']));
    const f = Events.settle('stuck_cart', picksBad, { runSeed: 9, stage: 0, nodeId: 'r3l2', players });
    ok(!f.coop.success && f.players[0].ops.some(o => o.op === 'gold' && o.n === 10), `${n} 人：只有 1 人推算失败`);
  }
}
{
  const players = [P(0, { downed: true }), P(1, { gold: 5 }), P(2, { soul: true })];
  const r = Events.settle('bone_cards', { 0: 'play', 1: 'play', 2: 'play' }, { runSeed: 3, stage: 0, nodeId: 'r2l1', players });
  ok(r.players[0].option === 'play', '倒地的人可以选不要灯油的项');
  ok(r.players[1].option === 'leave', '付不起的选项结算时当离开');
  ok(r.players[2].ops.filter(o => o.op === 'summon').length === 1 && r.players[2].ops.some(o => o.op === 'gold' && o.n === 80), '引魂的人看穿牌局', JSON.stringify(r.players[2].ops));
  const again = Events.settle('bone_cards', { 0: 'play', 1: 'play', 2: 'play' }, { runSeed: 3, stage: 0, nodeId: 'r2l1', players });
  ok(JSON.stringify(r) === JSON.stringify(again), '结算同种子固定');
  ok(r.notice.startsWith('骷髅牌局：') && !r.notice.includes('undefined'), '结算说明', r.notice);
  const noSoul = Events.settle('bone_cards', { 0: 'recruit' }, { runSeed: 3, stage: 0, nodeId: 'r2l1', players: [P(0)] });
  ok(noSoul.players[0].option === 'leave', '没有引魂不能请骸工');
}
{
  const r = Events.settle('lamp_altar', { 0: 'offer_gear' }, { runSeed: 1, stage: 1, nodeId: 'r4l3',
    players: [P(0, { passives: [{ id: 'hi', tier: 3, name: '高' }, { id: 'lo', tier: 1, name: '低' }] })] });
  const ops = r.players[0].ops;
  ok(ops[0].op === 'removeGear' && ops[0].id === 'lo' && ops[1].op === 'gear' && ops[1].kind === 'treasure', '献祭最低阶换宝物级', JSON.stringify(ops));
  const m = Events.settle('mole_market', { 0: 'swap' }, { runSeed: 1, stage: 1, nodeId: 'r4l3', players: [P(0, { passives: [{ id: 'm', tier: 2, name: '中' }] })] });
  ok(m.players[0].ops[1].kind === 'elite', '鼹鼠集市二阶换精英级');
  const debt = Events.settle('lender', { 0: 'borrow' }, { runSeed: 1, stage: 2, nodeId: 'r4l3', players: [P(0)] });
  ok(debt.players[0].ops.some(o => o.op === 'gold' && o.n === 95) && debt.players[0].ops.some(o => o.op === 'debt' && o.n === 95), '第 3 章借贷金币和债务都 ×1.6', JSON.stringify(debt.players[0].ops));
}
// 每个事件每个选项 1~4 人、三章都能结算
{
  let crash = 0;
  for (const e of Events.EVENTS) for (let n = 1; n <= 4; n++) for (let stage = 0; stage < 3; stage++) for (const o of e.options) {
    try {
      const players = Array.from({ length: n }, (_, i) => P(i, { soul: i === 1, curses: i === 2 ? 1 : 0 }));
      const r = Events.settle(e.id, Object.fromEntries(players.map(p => [p.slot, o.id])), { runSeed: n * 31 + stage, stage, nodeId: 'r2l2', players });
      for (const p of players) checkOps(r.players[p.slot].ops.filter(x => x.op !== 'removeGear'), `${e.id}.${o.id} 结算`);
    } catch (err) { crash++; fails.push(`${e.id}.${o.id} 结算报错 ${err.message}`); }
  }
  ok(crash === 0, '全部事件全部选项都能结算');
}

// ------------------------------------------------------------ applyOps
{
  const log = [];
  const pl = { oil: 10, maxOil: 100 };
  const adapter = {
    oilOf: p => p.oil,
    oil: (p, o) => { p.oil = Math.min(p.maxOil, p.oil + o.n); log.push('oil' + o.n); },
    gold: (p, o) => log.push('gold' + o.n),
    freeOil: () => log.push('free'),
  };
  const shared = {};
  const { skipped } = Events.applyOps([{ op: 'oil', n: -30 }, { op: 'gold', n: 5 }, { op: 'freeOil' }, { op: 'upgrade', n: 1 }], adapter, pl, shared);
  ok(pl.oil === 1, '事件扣灯油最多扣到 1', pl.oil);
  ok(skipped.join() === 'upgrade', '游戏没实现的效果会报出来');
  Events.applyOps([{ op: 'freeOil' }], adapter, pl, shared);
  ok(log.filter(x => x === 'free').length === 1, '免进房灯油一次结算只算一次');
  const ops = [{ op: 'oil', n: -30 }];
  Events.applyOps(ops, adapter, { oil: 5, maxOil: 100 }, {});
  ok(ops[0].n === -30, 'applyOps 不改传进来的数组');
}

const total = pass + fails.length;
if (fails.length) {
  console.log(fails.slice(0, 40).map(f => '✗ ' + f).join('\n'));
  console.log(`team-route-test: ${pass}/${total} 通过，${fails.length} 项失败`);
  process.exit(1);
}
console.log(`team-route-test: ${pass}/${total} 通过（「?」放置抽查 ${chapters} 章，平均每章 ${avg.toFixed(2)} 个）`);
