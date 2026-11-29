// Check the exact runtime used by the browser and the authoritative room server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const sources = ['miner-world-v4.js', 'miner-build-game.js', 'miner-world-game.js', 'miner-v4-field.js',
  'miner-route-v5.js', 'miner-route-vote.js', 'miner-events-v1.js'];
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const results = runInNewContext([...sources.map(read), main, String.raw`
  const miner = () => slots[0].player;
  const formal = (id, type = 'growth', mode = 'timed') => {
    chapter.current = { id, type, growthMode: mode };
    startEncounter(type, mode);
  };

  for (const role of Object.keys(CHARACTERS)) {
    initGame(1, false, 105);
    const p = miner();
    configureMiner(p, 'character', role);
    // 开局不再三选一：没有起始被动可选，下井时装备栏是空的
    assert.equal(p.starterChoices, undefined);
    configureMiner(p, 'starter', 'si_wedge');
    startRun();
    assert.equal(p.equipment.length, 0);
    assert.ok(!ores.some(o => o.type.fieldKind));
    formal('opening');
    completeNode('fixture');
    const offer = chapter.personalRewards[p.slot];
    assert.equal(offer.items.length, 3);
    // v5：奖励不锁职业，所有装备一个池
    assert.ok(offer.items.every(id => V4.GEAR[id]));
    assert.ok(offer.items.every(id => V4.GEAR[id].char === 'any' || V4.GEAR[id].tier < 4));
    const gold = p.gold;
    claimReward(p, 'skip');
    assert.equal(p.gold, gold + stageGold(TUNING.cardRewardSkipGold));
  }

  initGame(1, false, 105);
  let p = miner();
  configureMiner(p, 'character', 'hammer');
  // v5：被动按部位穿上，同部位顶掉旧的并折价卖掉；同件再拿一次变金色
  const goldStart = availableGold(p);
  for (const id of ['si_wedge', 'si_rope', 'si_maul', 'si_splash', 'si_ram', 'si_boots']) giveItem(p, id);
  assert.equal(p.rack.equip.head, 'si_splash');
  assert.equal(p.rack.equip.rope, 'si_rope');
  assert.equal(p.rack.equip.glove, 'si_ram');
  assert.equal(p.rack.equip.lamp, 'si_boots');
  assert.ok(!p.equipment.includes('si_wedge') && !p.equipment.includes('si_maul'));
  assert.ok(availableGold(p) > goldStart, 'replaced gear sold for gold');
  assert.equal(p.resonance.heavy, 2);
  giveItem(p, 'si_rope');
  assert.ok(p.rack.golden.includes('si_rope'));
  formal('rerolls');
  assert.equal(p.deckState.hand.length, 2);
  assert.equal(rollBuildSlot(p, 'passive', 0, p.rack.slots[0]), undefined);
  p.deckState.energy = 1.5;
  p.rack.rolls = 2;
  p.deckState.hand = [{ id: 'strike', up: false }, { id: 'guard', up: false }];
  p.deckState.draw.push({ id: 'strike', up: false });
  p.deckState.discard.push({ id: 'strike', up: true });
  rollBuildSlot(p, 'active', 0, 'strike');
  assert.equal(p.deckState.energy, 0);
  assert.equal(V4.Rack.rollCost(p.rack), 2);
  assert.ok(![...p.deckState.hand, ...p.deckState.draw, ...p.deckState.discard].some(c => c.id === 'strike'));
  assert.ok(p.deck.some(card => card.id === 'strike'));
  for (const stage of [1, 2]) {
    chapter.stage = stage;
    formal('reset');
    assert.equal(p.rack.rolls, 0);
    assert.equal(p.rack.equip.head, 'si_splash');
    assert.ok(p.rack.slots.includes('si_rope~0g') || p.rack.slots.some(id => id.startsWith('si_rope~')));
    assert.equal(p.rack.banishedCards.length, 0);
    assert.ok([...p.deckState.draw, ...p.deckState.hand].some(c => c.id === 'strike'));
  }

  initGame(1, false, 105);
  p = miner();
  configureMiner(p, 'character', 'keeper');
  for (const gear of ['so_lamp', 'so_mole', 'so_crown', 'so_bone']) giveItem(p, gear);
  formal('helpers');
  ores = [];
  terrain = [];
  encounter.world.mechanisms = [];
  fieldSupplyPaths = [];
  function realReel(id) {
    ores = [];
    const ore = placeOre(p.x, p.y + 154, fieldType(id), true);
    p.sweepPhase = 0.5;
    castHook(p);
    for (let i = 0; p.hook && i < 120; i++) {
      combatTime += 1 / 60;
      updateHook(p, 1 / 60, 1);
    }
    assert.equal(p.hook, null);
    assert.equal(ore.alive, false);
  }

  const before = p.deckState.energy;
  realReel('skull');
  assert.equal(p.deckState.energy, before + 0.25);
  assert.equal(p.holding, null);
  assert.equal(p.summons[0].kind, 'skeleton');
  const first = p.summons[0];
  const target = { id: -99, alive: true, hp: 80, maxHp: 80, x: p.x + 30, y: p.y + 154, r: 12, rank: 'normal' };
  monsters = [target];
  for (let i = 0; i < 180; i++) {
    combatTime += 1 / 60;
    updateSummons(1 / 60);
  }
  assert.ok(target.hp < 80);
  assert.ok(first.y > p.y + 55);
  monsters = [];

  const movingMole = placeOre(p.x, p.y + 190, fieldType('mole'), true,
    { wild: { id: 'mole', t: 4.99, baseY: p.y + 190, home: p.x, dir: 1 } });
  updateFieldItems(0.1);
  assert.equal(movingMole.wild.burrowed, true);
  assert.equal(firstContact([movingMole], p.x, p.y, 0, 250, HOOK_HIT_RADIUS), null);
  updateFieldItems(1.15);
  assert.equal(movingMole.wild.burrowed, false);
  assert.notEqual(movingMole.x, p.x);
  movingMole.alive = false;

  realReel('mole');
  assert.ok(p.summons.some(s => s.kind === 'digger'));
  const dug = ores.length;
  combatTime += 7.1;
  updateSummons(1 / 60);
  assert.equal(ores.length, dug + 1);
  assert.equal(ores.at(-1).type.size.id, 'small');
  assert.ok(!countsTowardVein(ores.at(-1)));

  realReel('glowbug');
  assert.equal(p.summons.length, helperCap(p));
  realReel('crab');
  assert.ok(!p.summons.includes(first));
  const shot = { world: 'bolt', x: p.x, y: p.y + 25, vx: 0, vy: -24, r: 6, damage: 10 };
  p.buildShield = 0;
  const oil = p.oil;
  const blocks = encounter.minerStats[p.slot].blocks;
  assert.equal(updateWorldProjectile({ ...shot }, 1, [p]), false);
  assert.equal(p.oil, oil);
  assert.equal(encounter.minerStats[p.slot].blocks, blocks + 1);
  assert.equal(updateWorldProjectile({ ...shot }, 1, [p]), false);
  assert.equal(p.oil, oil - 10);
  const crab = p.summons.find(s => s.kind === 'crab');
  const shield = p.buildShield;
  hurtSummon(crab, 100);
  assert.ok(!p.summons.includes(crab) && p.buildShield >= shield);
  completeNode('fixture');
  assert.equal(p.summons.length, 0);

  initGame(1, false, 105);
  p = miner();
  giveItem(p, 'cr_card');
  chapter.current = { id: 'shop-test', type: 'shop' };
  chapter.phase = 'room';
  prepareBuildRoom(p);
  openShop();
  const shop = chapter.shop[0];
  // v5：商店不锁职业，4 件流派装备 + 1 件无色
  assert.equal(shop.gear.filter(g => V4.GEAR[g.id].char !== 'any').length, 4);
  assert.equal(shop.gear.filter(g => V4.GEAR[g.id].char === 'any').length, 1);
  assert.equal(shop.gear.filter(g => g.sale).length, 1);
  const index = shop.gear.findIndex(g => g.price <= 100);
  assert.ok(index >= 0);
  shopAction(p, 'buy-gear-' + index);
  assert.equal(p.rack.debt, shop.gear[index].price);
  assert.ok(p.rack.owned.includes(shop.gear[index].id));
  assert.equal(p.gold, 0);
  p.gold = 7;
  shopAction(p, 'repay-debt');
  assert.equal(p.gold, 0);
  assert.equal(p.rack.debt, shop.gear[index].price - 7);
  p.rack.debt = 390;
  const curseCount = () => p.deck.filter(card => card.id === 'x_leak').length;
  completeNode('fixture');
  assert.equal(p.rack.debt, 429);
  assert.equal(curseCount(), 1);
  assert.equal(p.oil, p.maxOil);
  formal('interest');
  completeNode('fixture');
  assert.equal(curseCount(), 1);

  let rooms = 0, fields = 0, bare = 0, protectedRooms = 0;
  const setup = setupFieldItems;
  for (const count of [1, 2, 3, 4]) for (const stage of [0, 1, 2]) for (let seed = 0; seed < 9; seed++) {
    for (const [type, mode] of [['growth', 'mine'], ['growth', 'timed'], ['growth', 'hunt'], ['elite', 'mine'], ['boss', 'mine']]) {
      initGame(count, false, seed);
      chapter.stage = stage;
      setupFieldItems = () => {};
      formal(type + mode, type, mode);
      setupFieldItems = setup;
      const pits = slots.filter(pit => pit.occupied);
      const stock = (pit, source) => {
        const local = reachableOres(pit, source);
        return [local.some(o => !o.type.fieldKind && o.type.value > 0), local.some(o => o.type === SLAG)];
      };
      const before = pits.map(pit => stock(pit, ores));
      const finite = mode === 'mine' && type === 'growth' ? new Set(pits.flatMap(pit => reachableOres(pit, ores).filter(countsTowardVein))) : null;
      setupFieldItems();
      const added = ores.filter(o => o.type.fieldKind);
      rooms++;
      fields += added.length;
      if (!added.length) bare++;
      if (mode !== 'mine' || type !== 'growth') {
        const reachable = new Set(pits.flatMap(pit => reachableOres(pit, ores)));
        assert.ok(added.every(o => reachable.has(o)), 'Field item has no clear starting hook path');
        pits.forEach((pit, index) => stock(pit, ores).forEach((okay, category) =>
          assert.ok(okay || !before[index][category], 'Field items cut off a pit supply')));
      } else {
        assert.ok([...finite].every(o => pits.some(pit => reachableOres(pit, ores).includes(o))));
        protectedRooms++;
      }
    }
  }
  assert.equal(bare, 0);
  ({ rooms, fields, protectedRooms });
`].join('\n'), { MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, assert, performance }, {
  filename: 'miner-build-v4-integration.js',
});

console.log('Equipment, rerolls, rewards, debt, real hook and summons: OK');
console.log(`Field placement: ${results.fields} objects in ${results.rooms} rooms, including ${results.protectedRooms} finite veins`);
console.log('BUILD V4 INTEGRATION CHECK ALL OK');
