// 成长系统 v5 自检：node tools/build-v5-test.mjs [源码目录]
// 部位穿戴、金色、天赋点、关键天赋、精通、关键词共鸣、联动、血债回流、沸血、奖励不锁职业
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '..'));
globalThis.MinerBuildV3 = require(path.join(root, 'miner-build-v3.js'));
globalThis.MinerBuildV4 = require(path.join(root, 'miner-build-v4.js'));
const V5 = require(path.join(root, 'miner-build-v5.js'));
const { V4 } = V5;
let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('✗', msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}：${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const rngOf = seed => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);

const passives = Object.values(V4.GEAR).filter(g => g.kind === 'P');
const bySlot = slot => passives.filter(g => V5.slotOf(g.id) === slot && g.tier < 4);
const byKw = (kw, tier) => passives.filter(g => V5.kwOf(g.id) === kw && (tier ? g.tier === tier : g.tier < 4));

// 1. 每件被动都有部位，每件装备都有关键词或无色
for (const g of passives) ok(['head', 'rope', 'glove', 'lamp', 'pack', 'charm'].includes(V5.slotOf(g.id)), `${g.id} 没有部位`);
for (const g of Object.values(V4.GEAR)) {
  const kw = V5.kwOfGear(g);
  ok(kw === null || V5.KEYWORDS[kw], `${g.id} 关键词 ${kw} 未定义`);
}
for (const slot of ['head', 'rope', 'glove', 'lamp', 'pack', 'charm']) ok(bySlot(slot).length >= 6, `${slot} 只有 ${bySlot(slot).length} 件`);
for (const kw of Object.keys(V5.KEYWORDS)) {
  ok(V5.RES[kw]?.length === 3, `${kw} 共鸣不是 3 级`);
  ok(byKw(kw).length >= 3, `${kw} 只有 ${byKw(kw).length} 件非终阶被动`);
}

// 2. 开局人人一样：空架子、0 天赋，可以 JSON 来回（联机同步、教程合流都靠它）
const fresh = V5.newRack();
ok(fresh.v5 && V5.equipBases(fresh).length === 0, '开局身上应是空的');
eq(fresh.talent, { red: 0, blue: 0, green: 0, unspent: 0, earned: 0, keys: {}, pending: [] }, '开局天赋');
eq(JSON.parse(JSON.stringify(V5.newRack())), JSON.parse(JSON.stringify(fresh)), '两个新架子应完全一样');

// 3. 同部位顶替、同件变金、金色再拿折卖
{
  const rack = V5.newRack();
  const [h1, h2] = bySlot('head');
  let r = V5.equip(rack, h1.id);
  ok(r.slot === 'head' && !r.replaced, '第一件钩头应直接穿上');
  r = V5.equip(rack, h2.id);
  ok(r.replaced === h1.id && r.sold > 0, '第二件钩头应顶掉第一件并折价');
  ok(rack.equip.head === h2.id && !rack.owned.includes(h1.id), '旧钩头应离身');
  r = V5.equip(rack, h2.id);
  ok(r.golden && rack.golden.includes(h2.id), '同一件再拿应变金色');
  ok(rack.slots.some(id => id.startsWith(`${h2.id}~`) && id.endsWith('g')), '金色应换成 ×1.5 的变体');
  const pv = V5.previewEquip(rack, h2.id);
  ok(pv.duplicate && pv.sold > 0, '已金色再拿应折卖');
  r = V5.equip(rack, h1.id);
  ok(r.replaced === h2.id && !rack.golden.includes(h2.id), '顶掉金色件时金色标记应清掉');
  ok(r.sold > V5.gearSellValue(h2.id, 0), '金色件折价应更高');
  // 护符两格：先填空格，满了顶掉阶低的
  const charms = bySlot('charm').sort((a, b) => a.tier - b.tier);
  const lo = charms[0], mid = charms.find(g => g.tier > lo.tier), hi = charms.filter(g => g.tier >= mid.tier && g.id !== mid.id)[0];
  ok(V5.equip(rack, mid.id).slot === 'charm1', '第一件护符进护符 1');
  ok(V5.equip(rack, lo.id).slot === 'charm2', '第二件护符进护符 2');
  const third = V5.equip(rack, hi.id);
  ok(third.slot === 'charm2' && third.replaced === lo.id, '第三件护符应顶掉阶低的那件');
  // 主动装备进牌组，不占部位
  const active = Object.values(V4.GEAR).find(g => g.kind === 'A');
  const deck = [];
  ok(V5.gainGear(rack, deck, active.id)?.kind === 'A' && deck.length === 1 && deck[0].gear === active.id, '主动装备应进牌组');
  ok(V5.gainGear(rack, deck, active.id) === null && deck.length === 1, '同一件主动装备不重复进牌组');
  V5.unequip(rack, h1.id);
  ok(rack.equip.head === null, '拆掉后部位应空出来');
}

// 4. 金色数值 ×1.5，同色天赋每点 +4%，最多 +40%
{
  const g = passives.find(x => x.tier < 4 && Object.values(x.mods ?? {}).some(v => typeof v === 'number' && v > 0) && V5.colorOf(x.id) !== 'none');
  const key = Object.keys(g.mods).find(k => typeof g.mods[k] === 'number' && g.mods[k] > 0);
  const base = g.mods[key];
  const gold = V5.variantDef(V5.variantId(g.id, 0, true))?.def;
  ok(gold && Math.abs(gold.mods[key] - base * 1.5) <= Math.max(0.051, base * 0.05) + (Number.isInteger(base) ? 1 : 0), `${g.id}.${key} 金色应约 ×1.5：${base} → ${gold?.mods[key]}`);
  const rack = V5.newRack();
  const color = V5.colorOf(g.id);
  V5.awardTalent(rack, 10);
  for (let i = 0; i < 5; i++) V5.spendTalent(rack, color);
  ok(V5.colorBonusPct(rack, g.id) === 20, '同色 5 点应 +20%');
  for (let i = 0; i < 5; i++) V5.spendTalent(rack, color);
  ok(V5.colorBonusPct(rack, g.id) === 40, '同色 10 点应 +40%（封顶）');
  V5.equip(rack, g.id);
  ok(rack.slots.includes(`${g.id}~40`), '穿上的装备应带上天赋加成变体');
}

// 5. 天赋点：3/6/9 待选关键天赋，10 点精通；没点数、满点都不能加
{
  const rack = V5.newRack();
  ok(!V5.spendTalent(rack, 'red').ok, '没点数不能加');
  V5.awardTalent(rack, 12);
  ok(rack.talent.earned === 12 && rack.talent.unspent === 12, '发点数');
  for (let i = 0; i < 3; i++) V5.spendTalent(rack, 'red');
  eq(rack.talent.pending, ['r3'], '红 3 点应待选关键天赋');
  ok(!V5.pickKeystone(rack, 'b3_combo').ok, '不能选别的颜色的关键天赋');
  ok(!V5.pickKeystone(rack, 'r6_blood').ok, '不能跳级选');
  ok(V5.pickKeystone(rack, 'r3_blood').ok && rack.talent.keys.r3 === 'r3_blood', '选血债');
  ok(!V5.pickKeystone(rack, 'r3_heavy').ok, '选过就不能改');
  ok(V5.keywordCounts(rack).blood === 1, '关键天赋算 1 件关键词');
  ok(rack.slots.includes('v5_ks_r3_blood'), '关键天赋应生效');
  for (let i = 0; i < 7; i++) V5.spendTalent(rack, 'red');
  eq(rack.talent.pending, ['r6', 'r9'], '红 6、9 点应待选');
  ok(V5.keystonesOf(rack).includes('r10'), '红 10 点精通');
  ok(V4.modsOf(rack).critChance >= 0.1, '蛮力精通给暴击');
  ok(!V5.spendTalent(rack, 'red').ok, '满 10 点不能再加');
  ok(rack.talent.unspent === 2, '剩 2 点');
  const s = V5.talentSummary(rack);
  ok(s.colors[0].keys[0].picked === 'r3_blood' && s.colors[0].keys[1].pending && s.colors[0].mastery.on, '界面摘要');
  // 每点小加成真的进了数值
  const m0 = V4.modsOf(V5.newRack());
  const m1 = V4.modsOf(rack);
  ok((m1.maxOil ?? 0) - (m0.maxOil ?? 0) >= 20, '红 10 点应 +20 灯油上限');
}

// 6. 关键词共鸣 2/4/6、终阶算 2 件、双关键词联动
{
  const rack = V5.newRack();
  const blood = byKw('blood');
  const slots = new Set();
  const picks = blood.filter(g => { const s = V5.slotOf(g.id); if (slots.has(s) && s !== 'charm') return false; slots.add(s); return true; });
  V5.equip(rack, picks[0].id);
  ok(!V5.resonance(rack).blood, '1 件不共鸣');
  V5.equip(rack, picks[1].id);
  ok(V5.resonance(rack).blood === 1, '2 件血契共鸣 Ⅰ');
  ok(rack.slots.includes('v5_res_blood_1'), '共鸣 Ⅰ 生效');
  const blast = byKw('blast').filter(g => !Object.values(rack.equip).some(id => id && V5.slotOf(id) === V5.slotOf(g.id)));
  V5.equip(rack, blast[0].id);
  const second = blast.find(g => V5.slotOf(g.id) !== V5.slotOf(blast[0].id));
  V5.equip(rack, second.id);
  ok(V5.activeDuos(rack).includes('duo_bloodblast'), '血契 2 + 爆破 2 → 血雷管');
  ok(rack.slots.includes('v5_duo_bloodblast'), '联动生效');
  const cap = Object.values(V4.GEAR).find(g => g.tier === 4 && V5.kwOf(g.id) === 'heavy' && g.kind === 'P');
  if (cap) {
    const r2 = V5.newRack();
    V5.equip(r2, cap.id);
    ok(V5.keywordCounts(r2).heavy === 2, '终阶算 2 件');
  }
}

// 7. 血契闭环：血债回流（5 秒内每次命中要回 20%，最多 60%）、沸血（20 点满，下一甩 +50%、回 6 油）、血镰
{
  const rack = V5.newRack();
  V5.addRally(rack, 10, {});
  eq([1, 2, 3, 4].map(() => V5.rallyOnHit(rack, {})), [2, 2, 2, 0], '付 10 油：回 2+2+2，封顶 6');
  V5.tick(rack, 5.1);
  ok(rack.rally.pool === 0 && V5.rallyOnHit(rack, {}) === 0, '过了 5 秒血债清零');
  ok(!V5.addBoil(rack, 30, {}), '没有血契关键词不攒沸血');
  V5.equip(rack, byKw('blood')[0].id);
  ok(!V5.addBoil(rack, 12, {}) && V5.addBoil(rack, 8, {}), '攒到 20 点满');
  eq(V5.takeBoil(rack, {}), { dmg: 0.5, heal: 6, reap: 0 }, '沸血爆发');
  ok(rack.boil === 0 && !rack.boilReady, '爆发后清空');
  V5.addBoil(rack, 20, {});
  eq(V5.takeBoil(rack, { boilReap: 1, boilDmg: 0.5 }), { dmg: 1, heal: 12, reap: 40 }, '血镰 + 共鸣 Ⅱ');
  ok(V5.boilNeed({ boilLess: 6 }) === 14, '背水：14 点就满');
  const mods = V5.KS.r3_blood.mods;
  V5.addRally(rack, 10, mods);
  ok(rack.rally.left === 7, '血债关键天赋：回流 7 秒');
  eq([1, 2, 3, 4, 5].map(() => V5.rallyOnHit(rack, mods)), [3, 3, 2, 0, 0], '血债：每次 30%，最多 80%');
}

// 8. 灯油见底：坚守精通每房一次；进新房间重置
{
  const rack = V5.newRack();
  V5.awardTalent(rack, 10);
  for (let i = 0; i < 10; i++) V5.spendTalent(rack, 'green');
  const first = V5.bailout(rack, {});
  ok(first?.some(e => e.type === 'oil' && e.value === 1), '坚守精通留 1 点');
  ok(V5.bailout(rack, {}) === null, '同一房间只一次');
  V5.prepare(rack, 1);
  ok(V5.bailout(rack, {}) !== null, '新房间重置');
}

// 9. 奖励不锁职业；终阶要先凑 2 件同关键词；金色件不再出现；商店 4 件流派 + 1 件无色
{
  const rack = V5.newRack();
  const rng = rngOf(7);
  const seenChars = new Set();
  const seen = new Set();
  for (let i = 0; i < 400; i++) for (const id of V5.rollGear(rack, rng, { stage: 2, kind: 'elite' })) { seenChars.add(V4.GEAR[id].char); seen.add(id); }
  ok(['ledger', 'hammer', 'scout', 'keeper'].every(c => seenChars.has(c)), `四种职业的装备都会出现：${[...seenChars]}`);
  ok(![...seen].some(id => V4.GEAR[id].tier === 4 && V4.GEAR[id].faction !== 'neutral'), '没凑关键词前不出终阶');
  const h = bySlot('head')[0];
  V5.equip(rack, h.id); V5.equip(rack, h.id);
  ok(!V5.rewardPool(rack).some(g => g.id === h.id), '已金色的不再进奖池');
  for (let i = 0; i < 20; i++) {
    const shop = V5.rollShop(rack, 1, rng);
    ok(shop.gear.length === 5 && shop.gear.filter(e => V4.GEAR[e.id].faction === 'neutral').length >= 1, '商店 5 件，至少 1 件无色');
    ok(shop.gear.filter(e => e.sale).length === 1, '商店 1 件打折');
    ok(new Set(shop.gear.map(e => e.id)).size === 5, '商店不重复');
  }
}

// 10. 章节成长
eq([0, 1, 2].map(V5.oreScale), [1, 1.25, 1.6], '矿伤害章节倍率');
eq([0, 1, 2].map(V5.fxScale), [1, 1.6, 3.4], '非矿伤害章节倍率');

console.log(fails ? `✗ ${fails}/${checks} 项失败` : `✓ v5 自检全部通过（${checks} 项）`);
process.exit(fails ? 1 : 0);
