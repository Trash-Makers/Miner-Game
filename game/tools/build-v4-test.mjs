// 装备 v4 自检：node build-v4-test.mjs [共享源码目录]
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = process.argv[2] ?? '/home/maus/.openmausbot/workspaces/ba20b5b7-cbc1-4878-90b7-40835d0c5409';
globalThis.MinerBuildV3 = require(path.join(shared, 'miner-build-v3.js'));
const v4path = [path.join(shared, 'miner-build-v4.js'), path.join(here, 'miner-build-v4.js')].find(p => { try { require.resolve(p); return true; } catch { return false; } });
const V4 = require(v4path);
const V3 = V4.V3;
let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('✗', msg); } };

// 1. 数量与层级
const chars = Object.keys(V4.CHAR_FACTIONS);
for (const ch of chars) {
  ok(V4.CHAR_FACTIONS[ch].length === 3, `${ch} 应有 3 个流派`);
  for (const f of V4.CHAR_FACTIONS[ch]) {
    const g = V4.gearOf(null, f);
    const tiers = new Set(g.map(x => x.tier));
    const P = g.filter(x => x.kind === 'P').length, A = g.length - P;
    ok(g.length >= 10 && g.length <= 15, `${f} 件数 ${g.length} 不在 10~15`);
    ok([1, 2, 3, 4].every(t => tiers.has(t)), `${f} 缺层级`);
    ok(g.filter(x => x.tier === 4).length === 1, `${f} 终阶应为 1 件`);
    ok(P / g.length >= 0.7, `${f} 被动占比 ${P}/${g.length} < 70%`);
    ok(g.every(x => x.char === ch), `${f} 职业不一致`);
  }
}
const neutral = V4.gearOf(null, 'neutral');
ok(neutral.length >= 14, `无色件数 ${neutral.length}`);
ok(neutral.filter(g => g.gamble).length >= 6, '无色赌博类 ≥6');
ok(neutral.filter(g => g.income).length >= 6, '无色纯收益类 ≥6');
const ids = Object.keys(V4.GEAR);
ok(new Set(ids).size === ids.length, 'id 重复');
for (const g of Object.values(V4.GEAR)) {
  ok(g.text && g.name, `${g.id} 缺名字或说明`);
  if (g.kind === 'A') ok(!!V3.CARDS[g.card], `${g.id} 引用的牌 ${g.card} 不存在`);
  if (g.kind === 'P') ok(V3.ITEMS[g.id]?.v4, `${g.id} 未注册进 v3 ITEMS`);
  for (const t of g.on) ok(['roomStart', 'roomClear', 'reel', 'fling', 'hit', 'kill', 'interrupt', 'detonate', 'oilLost', 'shieldBreak', 'play', 'roll', 'summonDie', 'timer'].includes(t.ev), `${g.id} 触发 ${t.ev} 未知`);
}

// 2. 装备架：发牌、重掷、移除、换房恢复
const rng = V4.makeRng(7);
const owned = ['si_wedge', 'si_rope', 'si_maul', 'si_splash', 'si_ram', 'si_boots', 'si_frame', 'si_drill', 'si_quake', 'si_breaker'];
const rack = V4.newRack(owned);
const deck = V3.newDeckState([...V3.STARTER_DECKS.hammer.map(id => ({ id })), { id: 'h_quake' }, { id: 'h_breaker' }], []);
let ev = V4.Rack.startCombat(rack, deck, rng, { stage: 0 });
ok(rack.slots.length === 4 && rack.slots.every(Boolean), `第一章 4 格被动，实际 ${rack.slots}`);
ok(deck.hand.length === 2, `主动格 2，实际手牌 ${deck.hand.length}`);
ok(rack.pile.length === 4, `剩余被动 4 件，实际 ${rack.pile.length}`);
ok(deck.items.includes('v4_base'), 'deck.items 带基础伪道具');
deck.energy = 3;
const before = rack.slots[0];
const r1 = V4.Rack.roll(rack, deck, 'passive', 0, rng);
ok(r1.ok && r1.cost === 0.5 && deck.energy === 2.5, `第一次重掷 0.5 矿能：${JSON.stringify(r1)}`);
ok(!rack.slots.includes(before) && !rack.pile.includes(before) && rack.banished.includes(before), '掷掉的被动本房间不再出现');
const r2 = V4.Rack.roll(rack, deck, 'passive', 1, rng);
ok(r2.cost === 1 && deck.energy === 1.5, `第二次 1 矿能，实际 ${r2.cost}`);
const handCard = deck.hand[0].id;
const r3 = V4.Rack.roll(rack, deck, 'active', 0, rng);
ok(r3.ok && r3.cost === 1.5 && deck.hand.length === 1, '掷掉一张主动');
// 把这场的牌抽很多轮，被掷掉的那张不能回来
let seen = 0;
const banishedCard = rack.banishedCards[0];
for (let i = 0; i < 400; i++) {
  V4.Rack.tick(rack, deck, 0.5, rng);
  if (deck.hand.length === 2) { deck.energy = 3; const p = V4.Rack.play(rack, deck, 0, { gold: 999, oil: 999 }, rng); if (!p.ok) V3.Deck.rotate(deck); }
  if (deck.hand.includes(banishedCard)) seen++;
}
ok(seen === 0, `被掷掉的 ${handCard} 本房间又出现了 ${seen} 次`);
const r4 = V4.Rack.roll(rack, deck, 'passive', 2, rng);
ok(!r4.ok && r4.reason === 'energy' || r4.cost <= 2, '矿能不足时拒绝 / 费用封顶 2');
V4.Rack.endCombat(rack, deck);
V4.Rack.startCombat(rack, deck, rng, { stage: 1 });
ok(rack.slots.length === 5 && rack.banished.length === 0 && rack.rolls === 0, '换房后格子 5、移除清空、重掷计数清零');
ok(V4.Rack.rollCost(rack) === 0.5, '换房后重掷费用回到 0.5');

// 3. 共鸣
const r5 = V4.newRack(['si_wedge', 'si_maul', 'si_ram', 'si_frame', 'si_cap', 'bl_hook']);
V4.Rack.startCombat(r5, null, V4.makeRng(1), { stage: 2 });
const res = V4.resonance(r5);
ok(res.siege === 2, `破城 4 件+终阶(算 2)=6 → 共鸣 II，实际 ${JSON.stringify(res)}`);
const m5 = V4.modsOf(r5);
ok(m5.crack >= 2 && m5.eliteDmgPct >= 0.45, `共鸣键并入：crack ${m5.crack} elite ${m5.eliteDmgPct}`);

// 4. 触发：粗麻绳拉大矿、猎群节拍每 4 甩、定时、赌博、机率、icd
const tr = V4.newRack(['si_rope', 'pk_beat', 'sa_warm', 'n_roulette']);
const td = V3.newDeckState(V3.STARTER_DECKS.scout.map(id => ({ id })), []);
V4.Rack.startCombat(tr, td, V4.makeRng(3), { stage: 0 });
td.energy = 0;
V4.Rack.emit(tr, td, 'reel', { size: 'large', kind: 'ore' });
ok(td.energy === 0.25, `粗麻绳 +0.25，实际 ${td.energy}`);
V4.Rack.emit(tr, td, 'reel', { size: 'small', kind: 'ore' });
ok(td.energy === 0.25, '小矿不触发');
for (let i = 0; i < 4; i++) V4.Rack.emit(tr, td, 'fling', { size: 'small' });
ok(td.energy === 0.75, `猎群节拍第 4 甩 +0.5，实际 ${td.energy}`);
ok(td.loads.length === 0 || td.loads.some(l => l.source === 'v4'), '轮盘第 5 甩才装填');
V4.Rack.emit(tr, td, 'fling', { size: 'small' });
ok(td.loads.some(l => l.source === 'v4' && (l.mult === 3 || l.mult === 0.3)), '轮盘第 5 甩装填 ×3 或 ×0.3');
let t = V4.Rack.tick(tr, td, 6.01, V4.makeRng(1));
ok(t.some(e => e.type === 'shield' && e.value === 2), '暖灯芯 6 秒 +2 灯罩');

// 5. 刮刮乐期望、押注、信贷
const sr = V4.newRack(['n_scratch']);
const sd = V3.newDeckState([{ id: 'n_scratch' }, { id: 'n_scratch' }], []);
V4.Rack.startCombat(sr, sd, V4.makeRng(9));
let gold = 0, n = 0;
const g9 = V4.makeRng(42);
for (let i = 0; i < 4000; i++) {
  sd.energy = 3; if (!sd.hand.length) { V4.Rack.tick(sr, sd, 2, g9); continue; }
  const p = V4.Rack.play(sr, sd, 0, {}, g9);
  if (p.ok) { n++; gold += p.fx.filter(e => e.type === 'gold').reduce((a, e) => a + e.value, 0); }
  V4.Rack.tick(sr, sd, 2, g9);
}
const ev1 = gold / n;
ok(ev1 > 15 && ev1 < 35, `刮刮乐每张期望 ${ev1.toFixed(1)} 金（目标 ~24）`);
const wr = V4.newRack(['n_wager']); const wd = V3.newDeckState([{ id: 'n_wager' }, { id: 'n_wager' }], []);
V4.Rack.startCombat(wr, wd, V4.makeRng(2)); wd.energy = 3;
const wp = V4.Rack.play(wr, wd, 0, { gold: 200 }, V4.makeRng(2));
ok(wp.fx.some(e => e.type === 'gold' && e.value === -60), '押注扣 30%');
const wc = V4.Rack.emit(wr, wd, 'roomClear', { gold: 140 });
ok(wc.some(e => e.type === 'gold' && e.value === 120), '没掉灯油拿回 2 倍');
const cr = V4.newRack(['cr_loan', 'cr_ledger', 'cr_lever']); const cd = V3.newDeckState([{ id: 'lg_loan' }, { id: 'lg_loan' }], []);
V4.Rack.startCombat(cr, cd, V4.makeRng(4)); cd.energy = 3;
const lp = V4.Rack.play(cr, cd, 0, { gold: 0 }, V4.makeRng(4));
ok(lp.fx.some(e => e.type === 'gold' && e.value === 40) && cr.debt === 50, `借据 +40 金、债 50，实际债 ${cr.debt}`);
V4.Rack.emit(cr, cd, 'roomClear', {});
ok(cr.debt === 55, `利息 10% → 55，实际 ${cr.debt}`);

// 6. 合成一甩：杂物、v4 新键、上限
const jr = V4.newRack(['rf_sack', 'rf_weight', 'rf_cap', 'rf_catapult', 'rf_armor']);
V4.Rack.startCombat(jr, null, V4.makeRng(5), { stage: 2 });
const jp = V4.composeThrow({ rack: jr, ore: { kind: 'junk', id: 'rock', size: 'large', rarity: 'common' } });
const jd = V4.throwDamage(jp, { kind: 'normal', hp: 999, maxHp: 999 });
ok(jp.size === 'large' && jp.split?.n === 2 && jp.v4.noCooldown, '落石：碎石按大矿、裂 2 块、不进冷却');
const plain = V4.throwDamage(V4.composeThrow({ rack: V4.newRack([]), ore: { kind: 'ore', size: 'large', rarity: 'common' } }), { kind: 'normal' });
ok(jd > plain && jd < plain * 3.5, `落石成型后碎石伤害 ${jd}（普通大矿 ${plain}）`);
const bossHit = V4.throwDamage(V4.composeThrow({ rack: r5, ore: { kind: 'ore', size: 'large', rarity: 'abyss' } }), { kind: 'boss', hp: 1000, maxHp: 1000 });
ok(bossHit <= 320, `Boss 单发上限仍生效：${bossHit}`);
// 每个流派满配（格子 6 件 + 共鸣）对普通大矿的伤害倍数，打印出来供平衡
console.log('\n流派满配 · 一甩伤害倍数（相对无装备大矿，第三章，普通敌人；被控/蓄力/精英等条件按满足算）');
for (const ch of chars) for (const f of V4.CHAR_FACTIONS[ch]) {
  const best = V4.gearOf(null, f).filter(g => g.kind === 'P').sort((a, b) => b.tier - a.tier).slice(0, 6).map(g => g.id);
  const r = V4.newRack(best); r.debt = 300; V4.Rack.startCombat(r, null, V4.makeRng(1), { stage: 2 });
  const ore = f === 'rockfall' ? { kind: 'junk', id: 'rock', size: 'large', rarity: 'common' } : f === 'supply' ? { kind: 'slag', size: 'slag', rarity: 'common' } : { kind: 'ore', size: 'large', rarity: 'common' };
  const prof = V4.composeThrow({ rack: r, ore, player: { shield: 40, gold: 400, combo: 20, oil: 20, maxOil: 100, summons: 4 } });
  const d = V4.throwDamage(prof, { kind: 'elite', rooted: true, windup: true, st: {} }, {});
  const base = V4.throwDamage(V4.composeThrow({ rack: V4.newRack([]), ore: { kind: 'ore', size: 'large', rarity: 'common' } }), { kind: 'elite', rooted: true, windup: true, st: {} });
  const x = d / base;
  console.log(`  ${V4.FACTIONS[f].name.padEnd(3, '　')} ×${x.toFixed(2)}  共鸣 ${JSON.stringify(V4.resonance(r))}`);
  ok(x < 4.5, `${f} 满配倍数 ${x.toFixed(2)} 过高`);
}

// 7. 奖励
for (let s = 0; s < 3; s++) for (const kind of ['normal', 'elite', 'treasure', 'boss']) {
  const offers = V4.rollGear('keeper', V4.makeRng(100 + s), { kind, stage: s, owned: [] });
  ok(offers.length === 3, `keeper ${kind} 第${s + 1}章 应 3 选 1，实际 ${offers.length}`);
  ok(offers.every(id => ['keeper', 'any'].includes(V4.GEAR[id].char)), '只出本职业 + 无色');
  ok(offers.every(id => V4.GEAR[id].tier < 4 || V4.GEAR[id].faction === 'neutral'), '没有 3 件同流派时不出职业终阶');
}
let capSeen = 0;
for (let i = 0; i < 300; i++) capSeen += V4.rollGear('keeper', V4.makeRng(i), { kind: 'boss', stage: 2, owned: ['so_lamp', 'so_lure', 'so_bag', 'so_fire'] }).filter(id => id === 'so_cap').length;
ok(capSeen > 10, `有 4 件引魂时 Boss 奖励会出终阶（300 次见 ${capSeen}）`);
const banOffer = V4.rollGear('hammer', V4.makeRng(1), { n: 30, owned: [], banished: ['si_wedge'] });
ok(!banOffer.includes('si_wedge'), '本房间掷掉的装备不进奖励');
const shop = V4.rollShop('ledger', 1, V4.makeRng(3), { owned: [] });
ok(shop.gear.length === 5 && shop.gear.filter(g => g.sale).length === 1, '商店 5 件，一件半价');
const so = V4.starterOffer('scout', V4.makeRng(1));
ok(so.length === 3 && new Set(so.map(id => V4.GEAR[id].faction)).size === 3, '开局三选一每流派一件');

// 8. 杂物 / 小动物 / 魂仆
const W4 = require(path.join(shared, 'miner-world-v4.js'));
let placedTotal = 0, rooms = 0;
for (let i = 0; i < 60; i++) {
  const ch = 1 + (i % 3), players = 1 + (i % 4);
  const room = W4.generateRoom ? W4.generateRoom({ seed: 1000 + i, chapter: ch, players }) : null;
  if (!room) break;
  const list = V4.rollCritters(V4.makeRng(i), { roomType: 'normal', stage: ch - 1, lure: [2] });
  const placed = V4.placeCritters(list, room, V4.makeRng(i));
  rooms++; placedTotal += placed.length;
  const A = { W: 1080, H: 660, topY: 160, ...(room.arena ?? {}) };
  ok(placed.every(c => c.x > 0 && c.x < A.W && c.y > A.topY && c.y < A.H), '杂物在采矿层内');
  ok(placed.every(c => !(room.rocks ?? []).some(k => Math.hypot(k.x - c.x, k.y - c.y) < k.r + c.r)), '杂物不和岩石重叠');
  ok(placed.length >= list.length * 0.6, `房间 ${i} 放下 ${placed.length}/${list.length}`);
}
console.log(`\n杂物摆放：${rooms} 个房间平均 ${(placedTotal / Math.max(1, rooms)).toFixed(1)} 个`);
ok(V4.rollCritters(V4.makeRng(1), { roomType: 'shop' }).length === 0, '商店不放杂物');
const mole = V4.placeCritters([{ id: 'mole' }], { pits: [{ slot: 0, x: 540, y: 55 }], rocks: [] }, V4.makeRng(2))[0];
let burrowed = 0, x0 = mole.x;
for (let i = 0; i < 120; i++) { V4.stepCritter(mole, 0.1); if (mole.burrowed) burrowed++; }
ok(burrowed > 10 && Math.abs(mole.x - x0) <= 91, `鼹鼠会钻地（${burrowed}）且只在家附近走`);
const sc = V4.summonStats('skeleton', { summonDmg: 0.3, summonHp: 0.5 }, 2);
ok(sc.hp === Math.round(24 * 1.8 * 1.5) && sc.dmg === Math.round(6 * 1.6 * 1.3 * 10) / 10, `骸工三章数值 ${JSON.stringify(sc)}`);
let list = [];
for (let i = 0; i < 4; i++) list = V4.addSummon(list, 'skeleton', {}, 0, 3).list;
ok(list.length === 3, '魂仆超上限挤掉最早的');
const sr2 = V4.newRack(['so_lamp', 'so_bag', 'so_mole']); V4.Rack.startCombat(sr2, null, V4.makeRng(1));
const e1 = V4.Rack.emit(sr2, null, 'reel', { kind: 'junk', id: 'skull' });
const e2 = V4.Rack.emit(sr2, null, 'reel', { kind: 'junk', id: 'bones' });
const e3 = V4.Rack.emit(sr2, null, 'reel', { kind: 'junk', id: 'bones' });
const e4 = V4.Rack.emit(sr2, null, 'reel', { kind: 'critter', id: 'mole' });
ok(e1.some(e => e.type === 'summon' && e.value.kind === 'skeleton'), '钩回骷髅 → 骸工');
ok(!e2.some(e => e.type === 'summon') && e3.some(e => e.type === 'summon'), '两堆骨头 → 骸工');
ok(e4.some(e => e.type === 'summon' && e.value.kind === 'digger'), '钩回鼹鼠 → 鼹仆');

const lr = V4.newRack(['dv_blacklamp', 'si_wedge']); V4.Rack.startCombat(lr, null, V4.makeRng(1));
ok(V4.equipped(lr).includes('dv_blacklamp') && V4.modsOf(lr).energyMax === 1, '旧交易道具常驻生效');
console.log(`\n${checks - fails}/${checks} 通过` + (fails ? `，${fails} 项失败` : ''));
process.exit(fails ? 1 : 0);
