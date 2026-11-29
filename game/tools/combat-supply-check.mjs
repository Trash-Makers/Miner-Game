// Run the shipped game logic without browser rendering, as the online server does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    function ticks(count) {
      for (let i = 0; i < count; i++) update(1 / 60);
    }

    function aimAt(p, ore) {
      p.sweepPhase = sweepPhaseFor(Math.atan2(ore.y - p.y, ore.x - p.x));
      castHook(p);
    }

    function dock(p) {
      for (let i = 0; p.hook && i < 120; i++) ticks(1);
      assert.equal(p.hook, null, 'Hook must finish its return');
    }

    function hookHeavyOre(count) {
      initGame(count, false, 42);
      const p = getOccupiedPlayers().at(-1);
      configureMiner(p, 'character', 'scout');
      startRun();
      while (ridingLift()) ticks(1);
      // 第一段是共用基础课，没有大矿：在正下方放一块，验证猎脉拉不动大矿时空钩收回
      for (const ore of ores) if (Math.abs(ore.x - p.x) < 40) ore.alive = false;
      const large = placeOre(p.x, p.y + 125, makeOreType(ORE_SIZES.find(size => size.id === 'large'), ORE_RARITIES[0]));
      for (let attempt = 0; attempt < 2; attempt++) {
        aimAt(p, large);
        for (let i = 0; p.hook?.state === 'cast' && i < 90; i++) ticks(1);
        assert.equal(p.hook?.state, 'return', 'Too-heavy ore must release the hook on contact');
        assert.equal(p.hook.carrying, null);
        assert.equal(large.alive, true);
        assert.equal(whiffLocked(p), false, 'Recovery starts after docking');
        dock(p);
        assert.ok(Math.abs(p.castReadyAt - combatTime - 0.5) < 1e-8);
        castHook(p);
        assert.equal(p.hook, null);
        ticks(15);
        castHook(p);
        assert.equal(p.hook, null);
        ticks(16);
      }
      const small = reachableOres(slots[p.slot], ores.filter(o => o.alive))
        .find(o => o.type.size.id === 'small');
      aimAt(p, small);
      assert.ok(p.hook);
      dock(p);
      assert.equal(p.holding?.size.id, 'small');
      assert.ok(p.gold > 0);
    }

    function salvageTimedGold() {
      initGame(1, false, World.parseSeed('4501-E2FF'));
      const p = slots[0].player;
      configureMiner(p, 'character', 'scout');
      chapter.current = { id: 'gold-rush', type: 'growth', growthMode: 'timed' };
      startEncounter('growth', 'timed');
      const local = () => reachableOres(slots[0], ores.filter(o => o.alive), LOCAL_ORE_RADIUS);
      const price = () => local().filter(o => o.type.value > 0);
      const slag = () => local().filter(o => o.type === SLAG);
      assert.ok(slag().length >= 2, 'Timed room must start with combat slag');
      aimAt(p, price()[0]);
      dock(p);
      const banked = timedGrowthGold();
      assert.ok(banked > 0);
      aimAt(p, slag()[0]);
      dock(p);
      assert.equal(p.holding?.size.id, 'slag');
      assert.equal(p.oreBag.length, 2, 'Slag goes into the bag beside the colored ore');
      flingOrThrow(p);
      assert.ok(p.holding && p.holding.value > 0, 'The colored ore stays in the bag after the slag is thrown');
      assert.equal(timedGrowthGold(), banked, 'Throwing slag must keep the colored ore gold');
      assert.ok(thrownOres.some(o => o.type.size.id === 'slag'));

      // Empty either stock while leaving the other on the field.
      for (const o of ores) if (o.type === SLAG) o.alive = false;
      ticks(120);
      assert.ok(slag().length >= 2, 'Slag must restock with sale ore still present');
      for (const o of ores) if (o.type.value > 0) o.alive = false;
      ticks(120);
      assert.ok(price().length >= 3, 'Slag must not count toward the sellable stock');
      assert.equal(timedGrowthGold(), banked);
    }

    function preserveOreAccess() {
      const seed = 0xf9450fea;
      for (const character of DEFAULT_CHARACTERS) {
        initGame(1, false, seed);
        configureMiner(slots[0].player, 'character', character);
        chapter.stage = 1;
        chapter.route = generateRoute(seed, chapter.stage);
        chapter.current = { id: 'gold-rush', type: 'growth', growthMode: 'timed' };
        startEncounter('growth', 'timed');
        const local = reachableOres(slots[0], ores.filter(o => o.alive), LOCAL_ORE_RADIUS);
        assert.ok(local.some(o => o.type.value > 0), 'New slag must leave a clear path to sellable ore');
        assert.ok(local.some(o => o.type === SLAG), 'A clear path to slag must remain');
      }
    }

    function oreBagRules() {
      initGame(1, false, 42);
      const p = slots[0].player;
      startRun();
      while (ridingLift()) ticks(1);
      const t = (rarity, size = ORE_SIZES[1]) => makeOreType(size, ORE_RARITIES.find(r => r.id === rarity));
      const bank = type => stashOre(p, bankOre(p, { type, x: p.x, y: p.y + 60 }));
      clearOreBag(p);
      const gold0 = p.gold;
      bank(t('common')); bank(t('tnt')); bank(t('crystal'));
      assert.equal(p.oreBag.length, ORE_BAG_SIZE);
      assert.equal(p.holding.rarity.id, 'crystal', 'Newest ore is in hand');
      const credited = p.gold - gold0;
      bank(t('abyss'));
      assert.equal(p.oreBag.length, ORE_BAG_SIZE, 'Bag never grows past its size');
      assert.deepEqual(p.oreBag.map(o => o.rarity.id), ['tnt', 'crystal', 'abyss'], 'Oldest ore is pushed out');
      assert.ok(p.gold > gold0 + credited, 'A pushed-out ore keeps its banked credit');
      bank(SLAG); bank(SLAG); bank(SLAG);
      assert.equal(p.oreBag.filter(isSlagOre).length, ORE_BAG_SLAG, 'Slag is capped');
      assert.equal(p.oreBag.length, ORE_BAG_SIZE);
      const before = p.gold;
      assert.ok(blockWithHeldOre(p));
      assert.equal(p.oreBag.length, ORE_BAG_SIZE - 1, 'A block spends one ore');
      assert.equal(p.gold, before, 'Blocking with slag costs no gold');
      clearOreBag(p);
      assert.equal(p.holding, null);
      assert.equal(blockWithHeldOre(p), false);
    }

    const results = [];
    for (const [name, run] of [
      ...[1, 2, 3, 4].map(count => ['scout tutorial (' + count + ')', () => hookHeavyOre(count)]),
      ['timed ammo and ore value', salvageTimedGold],
      ['timed ore access in crowded room', preserveOreAccess],
      ['ore bag: 3 slots, slag capped, overflow keeps credit', oreBagRules],
    ]) {
      try {
        run();
        results.push({ name });
      } catch (error) {
        results.push({ name, error: error.message });
      }
    }
    results;
  `,
].join('\n'), { filename: 'combat-supply-check-game.js' });

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
for (const { name, error } of results) console.log(name + (error ? ': FAIL\n' + error : ': OK'));
if (results.some(result => result.error)) process.exitCode = 1;
