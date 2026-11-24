// Exercise the shared game runtime's route transitions, then compare a real server snapshot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import { createMinerGame } from '../miner-server.mjs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const inlineGame = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const runSeed = 0x4501e2ff;
const script = new Script([
  ...['miner-world-v4.js', 'miner-build-game.js', 'miner-world-game.js', 'miner-v4-field.js', 'miner-route-v5.js'].map(read),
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
        enterNode(node);
        assert.equal(chapter.current, node);
        for (const [player, priorOil, cost] of charges) assert.equal(player.oil, priorOil - cost);
        covered.add(node.growthMode ?? node.type);
        finishRoom(node);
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
    ({ initialRoute, allPaths, covered: [...covered] });
  `,
].join('\n'), { filename: 'route-v5-integration-game.js' });

const result = script.runInNewContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, performance, assert, runSeed });
const room = createMinerGame(2, runSeed);
assert.equal(JSON.stringify(room.snapshot().chapter.route), result.initialRoute);
for (const [stage, path] of result.allPaths.entries()) console.log(`Chapter ${stage + 1}: ${path}`);
console.log('Room types checked:', result.covered.join(', '));
console.log('ROUTE V5 INTEGRATION CHECK ALL OK');
