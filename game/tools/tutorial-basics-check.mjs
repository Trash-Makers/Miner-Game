// 开局第一段「基础课」：用真的出钩、甩矿、空钩打断把六步走完；再看同屏多人轮流下井。
// 和联机服务器一样，在 node:vm 里跑游戏原文件，不画画面。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    // vm 里造的数组和外面的原型不同，deepStrictEqual 会误报：比 JSON
    const same = (actual, expected, message) => assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);
    const STEP_IDS = ['cast', 'bag', 'throw', 'reelFling', 'interrupt', 'block'];

    function ticks(count) {
      for (let i = 0; i < count; i++) update(1 / 60);
    }

    function face(p, x, y) {
      p.facing = clampFacing(Math.atan2(y - p.y, x - p.x));
      p.directAimUntil = combatTime + 0.5;
    }

    function myMonster(p) {
      return monsters.find(m => m.alive && m.ownerSlot === p.slot);
    }

    function freeOres(p) {
      return reachableOres(slots[p.slot], ores.filter(o => o.alive && !o.pedestal))
        .sort((a, b) => (a.type === SLAG) - (b.type === SLAG) || Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    }

    // 一个照着提示条玩的新手：每帧看当前这一步要什么，就按什么
    function act(p, lane, log) {
      const step = trainingStep(p, lane);
      const m = myMonster(p);
      const h = p.hook;
      const need = key => trainingStepCount(p, lane, key) < (step.need[key] ?? 0);
      if (h) {
        if (m && step.id === 'reelFling' && canFlingReelingOre(p, h)) {
          face(p, m.x, m.y);
          flingOrThrow(p);
          if (!p.hook) log.reelFlingTries++;
        }
        return;
      }
      if (whiffLocked(p)) return;
      // 毛躁的新手见怪就砸，直到怪剩 1 滴血、头上冒出提醒，才照提示做
      const careful = !log.eager || (m && m.hp <= 1 && tutorialChallengeMissing(p));
      if (m && step.id === 'interrupt' && need('interrupts')) {
        // 只在它蓄力时出空钩；平时把矿留在袋里
        if (m.state === 'windup') {
          face(p, m.x, m.y);
          castHook(p);
          if (p.hook) log.bareCasts++;
          return;
        }
        if (careful) return;
      }
      // 挡弹那一步：先把矿留在袋里等它开火
      const saving = careful && step.id === 'block' && need('oreBlocks');
      if (saving && p.oreBag.length >= ORE_BAG_SIZE) return;
      if (m && p.holding && !saving && combatTime >= p.flingReadyAt && !(careful && step.id === 'reelFling' && need('reelFlings'))) {
        face(p, m.x, m.y);
        flingOrThrow(p);
        log.throws++;
        return;
      }
      // 收钩途中甩那一步照提示去钩深处的矿
      const far = step.oreRange ? freeOres(p).filter(o => Math.hypot(o.x - p.x, o.y - p.y) >= step.oreRange - 60) : [];
      const ore = far[0] ?? freeOres(p)[0];
      if (!ore) return;
      face(p, ore.x, ore.y);
      castHook(p);
    }

    function playBasics(character, seed, eager = false) {
      initGame(1, false, seed);
      const p = slots[0].player;
      configureMiner(p, 'character', character);
      startRun();
      while (ridingLift()) ticks(1);
      const lane = () => encounter.training[p.slot];
      const spec = trainingSpec(p);
      same(spec.steps.map(step => step.id), STEP_IDS, character + ' round 0 is the shared basics');
      assert.equal(lane().step, 0);
      assert.equal(monsters.length, 0, 'No monster before the throw step');
      assert.equal(encounter.trainingSpawns.length, 0);
      const log = { eager, steps: [0], throws: 0, reelFlingTries: 0, bareCasts: 0, clamped: 0, at: [] };
      for (let t = 0; t < 60 * 240 && !lane().done; t++) {
        act(p, lane(), log);
        const m = myMonster(p);
        const hpBefore = m?.hp;
        ticks(1);
        if (m && hpBefore > 1 && m.alive && m.hp === 1 && tutorialChallengeMissing(p)) log.clamped++;
        if (lane().step !== log.steps.at(-1)) {
          log.steps.push(lane().step);
          log.at.push(Math.round(combatTime));
        }
        assert.ok(!p.downed, character + ' fell during the basics at step ' + STEP_IDS[lane().step]);
      }
      assert.ok(lane().done, character + ' basics not finished; stuck at ' + STEP_IDS[lane().step] + ' after ' + Math.round(combatTime) + 's');
      same(log.steps, [0, 1, 2, 3, 4, 5], 'Steps run in order, one at a time');
      assert.ok(lane().reels >= 3, 'Reeled at least three ores');
      assert.ok(lane().reelFlings >= 1, 'Flung once while reeling');
      assert.ok(lane().interrupts >= 1, 'Interrupted a wind-up');
      assert.ok(lane().oreBlocks >= 1, 'Blocked a shot with the ore bag');
      assert.equal(lane().kills, 4, 'Four practice monsters, one per fight step');
      assert.ok(victory, 'Finishing the last step clears the room');
      return { character, time: Math.round(combatTime), refills: lane().refills ?? 0, blocks: lane().oreBlocks, ...log };
    }

    // 收钩途中甩、空钩打断、矿袋挡弹没做到之前，怪留 1 滴血不死
    function killNeedsTheTechnique() {
      initGame(1, false, 7);
      const p = slots[0].player;
      startRun();
      while (ridingLift()) ticks(1);
      const lane = encounter.training[p.slot];
      for (const [index, technique] of [[3, 'reelFlings'], [4, 'interrupts'], [5, 'oreBlocks']]) {
        startTrainingStep(p, lane, index);
        ticks(80);
        const m = myMonster(p);
        assert.ok(m, 'Step ' + index + ' spawns its monster');
        damageMonster(m, 999, p);
        assert.equal(m.alive, true, 'Plain damage cannot finish the ' + technique + ' step');
        assert.equal(m.hp, 1);
        assert.equal(lane.step, index, 'Step does not advance on a clamped kill');
        lane[technique]++;
        damageMonster(m, 999, p);
        assert.equal(m.alive, false, 'After the technique the kill counts');
        ticks(1);
        if (index < 5) assert.equal(lane.step, index + 1);
        else assert.ok(lane.done && victory, 'Last step clears the room');
      }
    }

    // 矿被拉光后自己补，第一段不会卡死
    function oresRefill() {
      initGame(1, false, 11);
      const p = slots[0].player;
      startRun();
      while (ridingLift()) ticks(1);
      for (const ore of ores) ore.alive = false;
      ticks(60 * 4);
      assert.ok(freeOres(p).length >= 2, 'Basics refills reachable ore');
      assert.ok(freeOres(p).every(o => o.type.size.id !== 'large'), 'Refills are pullable without the hammer');
    }

    // 同屏两人：P1 一个人下井走完三段，按钮写「换 P2 下井」，P2 再一个人走，最后两人一起去采矿区
    function localTurns(count) {
      initGame(count, false, 42);
      const homes = getOccupiedPlayers().map(p => [p.slot, slots[p.slot].x]);
      for (const p of getOccupiedPlayers()) giveItem(p, p.starterPick ?? p.starterChoices[0]);
      beginTutorialTurns();
      startTrainingRound(0);
      const order = homes.map(([slot]) => slot);
      for (let turn = 0; turn < count; turn++) {
        const slot = order[turn];
        assert.equal(currentTrainee()?.slot, slot);
        assert.equal(currentPlayerCount, 1, 'Only the trainee is in the pit');
        same(getOccupiedPlayers().map(p => p.slot), [slot]);
        assert.equal(slots[slot].x, W / 2, 'Trainee stands in the middle');
        assert.equal(nextTraineeLabel(), turn + 1 < count ? MINER_CONTROLS[order[turn + 1]].id : '');
        const p = slots[slot].player;
        while (ridingLift()) ticks(1);
        same(trainingSpec(p).steps.map(step => step.id), STEP_IDS);
        const goldBefore = order.map(s => (slots[s].player ?? tutorialTurn.bench[s]).gold);
        for (let round = 0; round < 3; round++) {
          assert.equal(chapter.current.id, 'training-' + round);
          completeNode('fixture: round cleared');
          for (const player of getOccupiedPlayers()) claimReward(player, 'skip');
          returnToMap();
        }
        const goldAfter = order.map(s => (slots[s].player ?? tutorialTurn?.bench[s])?.gold);
        order.forEach((s, i) => {
          if (s !== slot && turn + 1 < count) assert.equal(goldAfter[i], goldBefore[i], 'Benched miners keep their gold untouched');
        });
        if (turn + 1 < count) {
          assert.equal(chapter.current.id, 'training-0', 'Next miner starts from the basics');
          assert.ok(!chapter.history.some(entry => entry.id.startsWith('training-')), 'One miner\'s tutorial is not the team route');
        }
      }
      assert.equal(tutorialTurn, null);
      assert.equal(chapter.phase, 'map');
      assert.equal(currentPlayerCount, count);
      same(getOccupiedPlayers().map(p => [p.slot, slots[p.slot].x]), homes, 'Everyone back at their own pit');
      same(chapter.history.map(entry => entry.id), ['training-0', 'training-1', 'training-2']);
    }

    // 联机教程房：单人局但坐在原来的座位上，听铜哨说话时只停自己
    function sandboxSeat() {
      initGame(1, false, 42, { soloSlot: 2 });
      assert.equal(tutorialSandbox, true);
      same(getOccupiedPlayers().map(p => p.slot), [2]);
      startTutorialSeat();
      while (ridingLift()) ticks(1);
      const p = slots[2].player;
      assert.equal(chapter.current.id, 'training-0');
      remoteGuideHold = true;
      const t0 = combatTime;
      ticks(30);
      castHook(p);
      assert.equal(p.hook, null, 'No casting while the guide is talking');
      remoteGuideHold = false;
      ticks(1);
      assert.ok(combatTime > t0);
      const progress = tutorialProgress();
      same([progress.round, progress.step, progress.steps, progress.finished], [0, 0, 6, false]);
      for (let round = 0; round < 3; round++) {
        completeNode('fixture: round cleared');
        claimReward(p, 'skip');
        returnToMap();
      }
      assert.equal(chapter.phase, 'trained');
      assert.equal(tutorialProgress().finished, true);
    }

    const results = [];
    for (const [name, run] of [
      ...DEFAULT_CHARACTERS.flatMap(character => [101, 202].map(seed => [character + ' plays the basics (seed ' + seed + ')', () => playBasics(character, seed)])),
      ...DEFAULT_CHARACTERS.map(character => [character + ' careless player still finishes', () => {
        const info = playBasics(character, 303, true);
        assert.ok(info.clamped >= 1, 'A careless player meets the 1-HP reminder');
        return info;
      }]),
      ['reel-fling, interrupt and block steps need the technique', killNeedsTheTechnique],
      ['basics refills ore', oresRefill],
      ...[2, 3, 4].map(count => ['same-screen ' + count + 'P take turns', () => localTurns(count)]),
      ['online tutorial room keeps its seat', sandboxSeat],
    ]) {
      try {
        results.push({ name, info: run() });
      } catch (error) {
        results.push({ name, error: error.stack?.split('\n').slice(0, 3).join('\n') ?? String(error) });
      }
    }
    results;
  `,
].join('\n'), { filename: 'tutorial-basics-check-game.js' });

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, performance, assert }));
for (const { name, error, info } of results) {
  const detail = info ? ` (steps at ${info.at?.join("/")}s · ${info.time}s, throws ${info.throws}, bare casts ${info.bareCasts}, ore blocks ${info.blocks}, refills ${info.refills}, clamped ${info.clamped})` : '';
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
}
if (results.some(result => result.error)) process.exitCode = 1;
