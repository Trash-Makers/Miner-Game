// Build v3 自检：node tools/build-v3-test.mjs → 全部通过时输出 BUILD V3 TEST ALL OK
import B from '../miner-build-v3.js';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } };
let seed = 11; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const KNOWN_FX = new Set(['shield', 'oil', 'oilCost', 'goldCost', 'teamOil', 'soloShield', 'teamShield', 'teamLoad', 'teamEnergy', 'root', 'slow', 'interrupt', 'directAim', 'resetFling', 'instantReel', 'spawn', 'quarry', 'burnAll', 'edict', 'power', 'combo', 'shareShield', 'targetHookBuff', 'shuffle', 'curseDraw', 'blessDraw', 'energy', 'gold', 'zapWindup', 'fuseNearest', 'burnEveryone', 'zapAll', 'charge', 'fuseAll']);
const CHARS = ['hammer', 'scout', 'keeper', 'ledger', 'drill'];

// 1) 每张牌（普通 + 升级）都能打出，效果都是已知类型，数值有限
for (const id of Object.keys(B.CARDS)) {
  for (const up of [false, true]) {
    const card = B.cardData(id, up);
    if (up && !B.CARDS[id].up) continue;
    const s = B.newDeckState([{ id, up }, { id: 'strike' }, { id: 'guard' }, { id: 'strike' }]);
    B.Deck.startCombat(s, rng);
    s.energy = 3;
    const slot = s.hand.findIndex(c => c.id === id);
    if (slot < 0) { B.Deck.endCombat(s); continue; } // 抽到别的了（4 张抽 3），换种子再测下面的循环会覆盖
    const r = B.Deck.play(s, slot, { gold: 500, oil: 80, solo: true, rng });
    ok(r.ok, `play ${id}${up ? '+' : ''}: ${r.reason}`);
    for (const e of r.fx ?? []) ok(KNOWN_FX.has(e.type), `unknown fx ${e.type} from ${id}`);
    ok(Number.isFinite(s.energy) && s.energy >= 0, `energy after ${id}`);
    if (card.type === 'curse') ok(r.discarded, `curse ${id} discards`);
  }
}
// 确保所有牌都至少被打出过一次：把目标牌直接放进手牌再测
for (const id of Object.keys(B.CARDS)) {
  const s = B.newDeckState([{ id: 'strike' }]);
  B.Deck.startCombat(s, rng);
  s.hand = [{ id, up: false }]; s.energy = 3;
  const r = B.Deck.play(s, 0, { gold: 500, oil: 80, solo: false, rng });
  ok(r.ok, `direct play ${id}: ${r.reason}`);
}

// 2) 牌在抽牌堆/手牌/弃牌堆/消耗之间守恒；洗牌会发生；矿能不超上限
for (const ch of CHARS) {
  const deck = B.starterDeck(ch).concat(B.charPool(ch).slice(0, 6).map(c => ({ id: c.id, up: false })));
  const s = B.newDeckState(deck, ['it_lantern', 'it_metronome']);
  B.Deck.startCombat(s, rng);
  ok(s.energy === 2, `${ch} lantern start energy ${s.energy}`);
  let shuffles = 0, plays = 0;
  for (let t = 0; t < 90; t += 0.1) {
    for (const e of B.Deck.tick(s, 0.1, rng)) if (e.type === 'shuffle') shuffles++;
    if (Math.round(t * 10) % 22 === 0) B.Deck.onReel(s, { size: ['small', 'medium', 'large'][Math.floor(rng() * 3)], rarity: 'common' });
    for (let i = 0; i < s.hand.length; i++) if (B.Deck.canPlay(s, i)) { const r = B.Deck.play(s, i, { gold: 999, oil: 999, rng }); if (r.ok) { plays++; break; } }
    if (Math.round(t * 10) % 25 === 0) B.Deck.consumeThrow(s, { size: 'medium' });
    ok(s.energy <= B.deckModsFrom(s.items).energyMax + 1e-9, `${ch} energy cap`);
    const total = s.draw.length + s.hand.length + s.discard.length + s.exhaust.length;
    if (total !== deck.length) { ok(false, `${ch} card conservation ${total} vs ${deck.length} at t=${t.toFixed(1)}`); break; }
  }
  ok(shuffles >= 2, `${ch} shuffled ${shuffles}`);
  ok(plays >= 20, `${ch} plays ${plays}`);
  B.Deck.endCombat(s);
}

// 3) 首牌免费、节拍器 ×2、诅咒扔掉花 1 矿能、警戒、旋转
{
  const s = B.newDeckState([{ id: 'n_double' }, { id: 'strike' }, { id: 'strike' }], ['it_toolbag', 'it_metronome']);
  B.Deck.startCombat(s, rng); s.energy = 0;
  const i = s.hand.findIndex(c => c.id === 'n_double');
  ok(B.Deck.costOf(s, i) === 0, 'toolbag first card free');
  ok(B.Deck.play(s, i, {}).ok, 'free play ok');
  ok(B.Deck.costOf(s, 0) === 1, 'second card costs normally');
  const s2 = B.newDeckState([{ id: 'x_rust' }]); B.Deck.startCombat(s2, rng);
  ok(B.Deck.hookMods(s2).reel < 0, 'rust slows reel in hand');
  s2.energy = 0; ok(!B.Deck.canPlay(s2, 0), 'curse needs 1 energy');
  s2.energy = 1; ok(B.Deck.play(s2, 0, {}).discarded, 'curse discarded for 1');
  const s3 = B.newDeckState([{ id: 'strike' }, { id: 'guard' }, { id: 'k_watch' }]); B.Deck.startCombat(s3, rng);
  const before = s3.hand.map(c => c.id).join(); B.Deck.rotate(s3);
  ok(s3.hand.map(c => c.id).join() !== before, 'rotate changes order');
  s3.energy = 3; B.Deck.play(s3, s3.hand.findIndex(c => c.id === 'k_watch'), {});
  ok(B.Deck.consumeGuard(s3) && !B.Deck.consumeGuard(s3), 'guard once');
}

// 4) 每件道具：mods 有限，单独合成一甩伤害有限且 >0；倍率封顶；变身
for (const id of Object.keys(B.ITEMS)) {
  const m = B.itemMods([id]);
  for (const [k, v] of Object.entries(m)) if (typeof v === 'number') ok(Number.isFinite(v), `${id}.${k}`);
  const prof = B.composeThrow({ items: [id], ore: { size: 'medium', rarity: 'common' } });
  const d = B.throwDamage(prof, { kind: 'normal' });
  ok(Number.isFinite(d) && d > 0, `${id} dmg ${d}`);
}
ok(B.itemMods(['my_gravity', 'my_eye', 'dv_bloodhook']).mult <= B.TUNING.itemMultCap + 1e-9, 'item mult cap');
ok(B.transformationsOf(['it_split', 'it_pierce', 'it_giant']).includes('heavy'), 'heavy transform at 3');
ok(!B.transformationsOf(['it_split', 'it_pierce']).length, 'no transform at 2');

// 5) 合成：装填叠加、Boss 上限、破上限、碎块叠加
{
  const s = B.newDeckState([{ id: 'strike' }, { id: 'strike' }, { id: 'h_rift' }]); B.Deck.startCombat(s, rng); s.energy = 10;
  while (s.hand.length && s.energy >= 1) { if (!B.Deck.play(s, 0, {}).ok) break; }
  const consumed = B.Deck.consumeThrow(s, { size: 'large' });
  ok(consumed.loads.length >= 2, 'loads stack');
  const prof = B.composeThrow({ items: ['it_steel'], consumed, ore: { size: 'large', rarity: 'abyss' } });
  const boss = { kind: 'boss', maxHp: 1000, st: { crack: 3 } };
  const d = B.throwDamage(prof, boss);
  ok(d <= (prof.capBreak ? 500 : 320), `boss cap ${d}`);
  const plain = B.throwDamage(B.composeThrow({ ore: { size: 'large', rarity: 'abyss' } }), boss);
  ok(plain <= 320, 'plain boss cap');
  const split = B.composeThrow({ items: ['it_split', 'it_split'], consumed: { loads: [{ split: { n: 3, pct: 0.5 } }] } });
  ok(split.split.n === 4, `split stacking ${split.split?.n}`);
}

// 6) 奖励：三选一不重复、属于本角色或无色；商店结构；道具池不重复
for (const ch of CHARS) {
  for (let k = 0; k < 50; k++) {
    const r = B.rollCardReward(ch, rng, { kind: ['normal', 'elite', 'boss'][k % 3] });
    ok(r.length === 3 && new Set(r).size === 3, `${ch} reward distinct ${r}`);
    for (const id of r) ok(B.CARDS[id] && (B.CARDS[id].char === ch || B.CARDS[id].arch === 'colorless'), `${ch} reward pool ${id}`);
    if (k % 3 === 2) ok(r.every(id => B.CARDS[id].rarity === 'rare' || B.CARDS[id].arch === 'colorless'), `${ch} boss reward rare ${r}`);
  }
  const shop = B.rollShop(ch, 1, rng, { removed: 2 });
  ok(shop.cards.length === 4 && shop.items.length === 2 && shop.remove === 100, `${ch} shop ${JSON.stringify(shop)}`);
  ok(shop.cards.filter(c => c.sale).length === 1, 'one sale card');
}
const owned = ['it_split', 'it_oil'];
for (let k = 0; k < 30; k++) for (const pool of ['treasure', 'shop', 'boss', 'deal']) {
  const r = B.rollItems(pool, rng, { n: 2, owned });
  ok(r.every(id => !owned.includes(id) && B.ITEMS[id].pool.includes(pool)), `${pool} pool ${r}`);
  ok(new Set(r).size === r.length, `${pool} distinct`);
}
ok(B.removeCardPrice(0, ['it_pickaxe']) === 30, 'pickaxe halves remove');

// 7) 教学关：每个角色 3 关，牌和道具都存在，第 1 关是共用基础课、不给牌，第 3 关是完整起始牌组 + 展台道具 + 选牌
for (const ch of CHARS) {
  const T = B.TUTORIALS[ch];
  ok(T?.length === 3, `${ch} has 3 tutorials`);
  ok(T[0].deck === null, `${ch} L1 no cards`);
  const d2 = B.tutorialDeck(ch, 1);
  ok(d2 && d2.length === 4 && d2.every(c => B.CARDS[c.id]), `${ch} L2 deck`);
  ok(d2.some(c => B.CARDS[c.id].arch === 'sig'), `${ch} L2 teaches a signature card`);
  ok(B.tutorialDeck(ch, 2).length === 6, `${ch} L3 starter deck`);
  ok(B.ITEMS[T[2].pedestal], `${ch} L3 pedestal item`);
  ok(T[2].reward.cardReward, `${ch} L3 first card reward`);
  for (const t of T.slice(1)) ok(t.monsters.length && t.ores.length && t.hints.length, `${ch} ${t.name} complete`);
  // 第 1 关：四个角色共用的基础课，按顺序教出钩、矿袋、甩矿、收钩途中甩、打断、挡弹，矿只放大家都拉得动的
  const steps = T[0].steps?.map(step => step.id).join(',');
  ok(steps === 'cast,bag,throw,reelFling,interrupt,block', `${ch} L1 basics steps ${steps}`);
  ok(T[0].steps === B.TUTORIALS.ledger[0].steps, `${ch} L1 shares the basics`);
  ok(T[0].ores.length >= 3 && T[0].ores.every(ore => ore.size !== 'large'), `${ch} L1 ores everyone can pull`);
  ok(T[0].steps.every(step => step.text && step.goal && Object.keys(step.need).length), `${ch} L1 step text and goals`);
}
ok(new Set(['ledger', 'hammer', 'scout', 'keeper', 'drill'].map(c => B.TUTORIALS[c][0].name)).size === 5, 'L1 differs per character');

if (fails) { console.error(`\n${fails} 项失败`); process.exit(1); }
console.log('BUILD V3 TEST ALL OK');
