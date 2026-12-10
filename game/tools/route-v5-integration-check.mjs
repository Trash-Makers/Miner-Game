// Exercise the shared game runtime's route transitions, then compare a real server snapshot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';
import { createMinerGame } from '../miner-server.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const inlineGame = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const runSeed = 0x4501e2ff;
const script = new Script([
  ...['miner-world-v4.js', 'miner-build-game.js', 'miner-world-game.js', 'miner-v4-field.js',
    'miner-route-v5.js', 'miner-route-vote.js', 'miner-events-v1.js'].map(read),
  inlineGame,
  String.raw`
    function claimAllRewards() {
      for (const player of getOccupiedPlayers()) {
        const offer = chapter.personalRewards[player.slot];
        if (!offer) continue;
        if (!offer.canSkip) {
          claimReward(player, 'skip');
          assert.ok(chapter.personalRewards[player.slot], 'Boss equipment selection cannot be skipped');
        }
        while (chapter.personalRewards[player.slot]) {
          const next = chapter.personalRewards[player.slot];
          const gear = next.items.find(id => !V4.GEAR[id].gamble) ?? next.items[0];
          const before = player.deck.length;
          claimReward(player, gear ?? next.cards[0] ?? 'skip');
          assert.equal(player.deck.length, before + Number(gear ? V4.GEAR[gear].kind === 'A' : next.cards.length > 0));
        }
      }
    }

    function finishTraining() {
      startRun();
      for (let i = 0; i < 3; i++) {
        assert.equal(chapter.current.id, 'training-' + i);
        completeNode('测试：完成教学目标');
        assert.equal(chapterPath().length, 0);
        claimAllRewards();
        returnToMap();
      }
      assert.equal(chapter.phase, 'map');
      assert.equal(chapter.history.length, 3);
    }

    function finishRoom(node) {
      switch (node.type) {
        case 'growth':
          roomAction('growth-' + node.growthMode);
          assert.equal(encounter.growthMode, node.growthMode);
          assert.equal(encounter.world.seed, node.roomSeed);
          break;
        case 'shop':
          roomAction('leave-shop');
          return;
        case 'camp':
          roomAction('rest');
          return;
        case 'shrine':
          for (const player of getAliveOccupiedPlayers()) shrineAction(player, 'leave-shrine');
          return;
        case 'reliquary':
          for (const player of getOccupiedPlayers()) finishReliquaryChoice(player);
          return;
        case 'event':
          for (const player of getOccupiedPlayers()) {
            const choices = MineEvents.options(node.eventId, eventPlayerContext(player), chapter.stage);
            const option = choices.find(option => option.id === 'leave') ?? choices.find(option => option.enabled);
            eventAction(player, 'event-' + option.id);
          }
          assert.equal(chapter.event, null);
          assert.equal(chapter.phase, 'report');
          return;
      }
      assert.equal(chapter.phase, 'combat');
      completeNode('测试：完成战斗目标');
    }

    initGame(2, false, runSeed);
    configureMiner(slots[1].player, 'character', 'keeper');
    const initialRoute = JSON.stringify(chapter.route);
    finishTraining();
    const covered = new Set();
    const allPaths = [];
    for (let stage = 0; stage < STAGES.length; stage++) {
      assert.equal(chapter.stage, stage);
      assert.deepEqual(chapterPath(), []);
      const path = [];
      for (let depth = 0; depth < RouteV5.ROWS; depth++) {
        assert.equal(chapter.phase, 'map');
        const nodes = chapter.route.filter(node => node.depth === depth);
        const eligible = availableNodes();
        const expected = depth ? chapter.route.find(node => node.id === path.at(-1)).next : nodes.map(n => n.id);
        assert.deepEqual(eligible, expected);
        const unreachable = chapter.route.find(node => !eligible.includes(node.id));
        const current = chapter.current;
        enterNode(unreachable);
        assert.equal(chapter.current, current, 'An unlinked room cannot be entered');
        const node = nodes.find(n => n.type === 'shop' && eligible.includes(n.id))
          ?? nodes.find(n => n.branch && eligible.includes(n.id))
          ?? nodes.find(n => eligible.includes(n.id));
        const charges = entryCharges(node).map(({ player, oil }) => [player, player.oil, oil]);
        assert.ok(charges.every(([, , oil]) => oil === (node.branch && node.oil ? node.oil - 3 : node.oil)));
        const reveal = node.type === 'mystery' ? MineEvents.reveal(node, chapter) : null;
        enterNode(node);
        if (reveal) {
          assert.equal(node.preview, undefined);
          assert.equal(chapter.current.id, node.id);
          assert.equal(chapter.current.mystery, true);
          assert.equal(chapter.current.type, reveal.type);
          assert.equal(chapter.current.eventId, reveal.eventId);
          if (reveal.type === 'growth' || reveal.type === 'elite') {
            assert.equal(chapter.current.roomSeed, World.roomSeedFor(chapter.runSeed, chapter.stage, node.id));
            assert.ok(chapter.current.preview.archetypeName);
          }
        } else assert.equal(chapter.current, node);
        for (const [player, priorOil, cost] of charges) assert.equal(player.oil, priorOil - cost);
        covered.add(chapter.current.growthMode ?? chapter.current.type);
        finishRoom(chapter.current);
        if (reveal) {
          assert.equal(chapter.history.at(-1).mystery, true);
          assert.equal(chapter.history.at(-1).type, reveal.type);
        }
        path.push(node.id);
        assert.deepEqual(chapterPath(), path);
        claimAllRewards();
        returnToMap();
      }
      allPaths.push(path.join(' → '));
    }
    assert.equal(chapter.phase, 'won');
    assert.deepEqual(availableNodes(), [], 'A completed chapter cannot re-enter the boss');

    // A per-room oil drain applies even at the entry to a free room. It counts
    // towards the same preview the map uses and cannot be repaid after downing.
    initGame(2, false, runSeed);
    const [first, second] = getOccupiedPlayers();
    giveItem(first, 'dv_hunger');
    assert.equal(entryCharges({ oil: 0 })[0].oil, 3);
    chapter.phase = 'map';
    const opening = chapter.route.find(node => availableNodes().includes(node.id));
    for (const { player, oil } of entryCharges(opening)) player.oil = oil;
    enterNode(opening);
    assert.equal(chapter.phase, 'lost');
    assert.ok(first.downed && second.downed);

    const testedOps = new Set();
    const applyOps = MineEvents.applyOps;
    MineEvents.applyOps = (ops, ...args) => {
      const result = applyOps(ops, ...args);
      assert.deepEqual(result.skipped, []);
      for (const op of ops) testedOps.add(op.op);
      return result;
    };
    function chooseEvent(eventId, option, seed = 66) {
      initGame(1, false, seed);
      const p = slots[0].player;
      configureMiner(p, 'character', 'keeper');
      giveItem(p, 'so_lamp');
      addCurse(p.deck, 'x_rust');
      p.gold = 100;
      p.oil = 30;
      const opening = chapter.route.find(node => node.id === 'r0l1');
      chapter.current = { ...opening, type: 'event', mystery: true, eventId };
      chapter.phase = 'room';
      prepareBuildRoom(p);
      openEventRoom();
      eventAction(p, 'event-' + option);
      assert.equal(chapter.phase, 'report');
      assert.equal(chapter.event, null);
      return p;
    }
    let player = chooseEvent('lost_miner', 'share');
    assert.equal(player.oil, 20);
    assert.equal(player.deck.filter(card => card.up).length, 1);
    assert.equal(chapter.nextRoomOilFree, true);
    returnToMap();
    const free = chapter.route.find(node => node.id === availableNodes()[0]);
    assert.ok(free.oil > 0);
    assert.equal(entryCharges(free)[0].oil, 0);
    enterNode(free);
    assert.equal(chapter.nextRoomOilFree, false);
    assert.equal(player.oil, 20);
    player = chooseEvent('lost_miner', 'map');
    assert.equal(player.gold, 75);
    assert.equal(chapter.nextTimeBonus, 20);
    player = chooseEvent('night_lamp', 'take');
    assert.equal(player.maxOil, 95);
    assert.equal(player.oil, 95);
    player = chooseEvent('lender', 'borrow');
    assert.equal(player.gold, 160);
    assert.equal(player.rack.debt, 60);
    player = chooseEvent('lamp_altar', 'offer_gear');
    assert.ok(!player.equipment.includes('so_lamp') && !player.rack.owned.includes('so_lamp') &&
      !player.rack.slots.includes('so_lamp') && !player.rack.pile.includes('so_lamp'));
    assert.equal(chapter.personalRewards[player.slot].items.length, 3);
    player = chooseEvent('mole_market', 'sell_curse');
    assert.ok(!player.deck.some(card => CARDS[card.id].type === 'curse'));
    assert.equal(player.gold, 110);
    player = chooseEvent('soul_crystal', 'haul');
    assert.ok(player.deck.some(card => card.id === 'x_dread'));
    chooseEvent('spring', 'bottle');
    assert.equal(chapter.supplies.cs_1, 1);
    chooseEvent('powder_store', 'carry');
    assert.equal(chapter.nextExtraTnt, 2);
    player = chooseEvent('bone_cards', 'recruit');
    assert.deepEqual(chapter.nextSummons[player.slot], ['skeleton', 'skeleton']);
    returnToMap();
    const hunt = chapter.route.find(node => availableNodes().includes(node.id) && node.growthMode === 'hunt');
    assert.ok(hunt, 'Seed 66 exposes a hunt room after r0l1');
    enterNode(hunt);
    roomAction('growth-hunt');
    assert.equal(chapter.nextSummons[player.slot], undefined);
    assert.ok(player.summons.some(summon => summon.kind === 'skeleton'));
    const declared = ['gold', 'oil', 'maxOil', 'debt', 'gear', 'upgrade', 'curse', 'cleanse',
      'removeGear', 'supply', 'timeBonus', 'extraTnt', 'freeOil', 'summon'];
    assert.deepEqual([...testedOps].sort(), declared.sort());
    ({ initialRoute, allPaths, covered: [...covered], eventOps: testedOps.size });
  `,
].join('\n'), { filename: 'route-v5-integration-game.js' });

const result = script.runInNewContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, runSeed });
const room = createMinerGame(2, runSeed);
assert.equal(JSON.stringify(room.snapshot().chapter.route), result.initialRoute);
for (const [stage, path] of result.allPaths.entries()) console.log(`Chapter ${stage + 1}: ${path}`);
console.log('Room types checked:', result.covered.join(', '));
console.log(`Event effects applied: ${result.eventOps}, skipped: 0`);
console.log('ROUTE V5 INTEGRATION CHECK ALL OK');
