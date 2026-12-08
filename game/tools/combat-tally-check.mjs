// 战后小结：出力占比（伤害 + 入库矿值）、多人才评的「本段之最」（伤害王 / 矿王 / 救人王 / 挡弹王，
// 只有一个人最高才算，0 不算，按取整后的数比）、领奖页那行明细。
// 最后在联机服务器的同一份游戏代码上清一间房，看公共快照里带着每个人的战报（每个客户端自己算自己那份）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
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
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const miner = (slot, extra = {}) => ({ slot, damage: 0, oreGold: 0, kills: 0, ores: 0, revives: 0, blocks: 0, ...extra });

    test('出力占比：伤害 + 矿值，最高的那个是 best', () => {
      const t = combatTally({ miners: [miner(0, { contribution: 60 }), miner(1, { contribution: 30 }), miner(2, { contribution: 10 })] });
      assert.deepEqual(t.map(x => x.share), [60, 30, 10]);
      assert.deepEqual(t.map(x => x.best), [true, false, false]);
      const fallback = combatTally({ miners: [miner(0, { damage: 10, oreGold: 30 }), miner(1, { damage: 40, oreGold: 20 })] });
      assert.deepEqual(fallback.map(x => x.share), [40, 60], '没有 contribution 时用伤害 + 矿值');
      const none = combatTally({ miners: [miner(0), miner(1)] });
      assert.deepEqual(none.map(x => [x.share, x.best]), [[0, false], [0, false]]);
    });

    test('本段之最：唯一最高才算、0 不算、单人不评', () => {
      const t = combatTally({ miners: [
        miner(0, { damage: 212, oreGold: 30, revives: 0, blocks: 2 }),
        miner(1, { damage: 96, oreGold: 88, revives: 1, blocks: 2 }),
      ] });
      assert.deepEqual(t[0].awards, ['伤害王']);
      assert.deepEqual(t[1].awards, ['矿王', '救人王'], '挡弹打平，谁都不算');
      assert.deepEqual(combatTally({ miners: [miner(0, { damage: 500, oreGold: 99, revives: 3, blocks: 9 })] })[0].awards, []);
      assert.deepEqual(combatTally({ miners: [miner(0), miner(1)] }).map(x => x.awards), [[], []]);
    });

    test('伤害有小数：按取整后的数比，显示也取整', () => {
      const t = combatTally({ miners: [miner(0, { damage: 10.4 }), miner(1, { damage: 10.3 })] });
      assert.deepEqual(t.map(x => x.awards), [[], []], '都算 10，打平');
      assert.equal(tallyLine(miner(0, { damage: 211.6, kills: 5, oreGold: 30 }), true), '伤害 212 · 击败 5 · 矿 30');
      assert.equal(tallyLine(miner(0, { damage: 1, kills: 0, oreGold: 0, revives: 2, blocks: 3 }), true), '伤害 1 · 击败 0 · 矿 0 · 救起 2 · 挡弹 3');
      assert.equal(tallyLine(miner(0, { revives: 2 }), false), '伤害 0 · 击败 0 · 矿 0', '单人不写救起');
    });

    test('真清一间房：战报里每人一份，小结能直接算', () => {
      initGame(2, false, 61);
      startRun();
      for (const p of getOccupiedPlayers()) claimReward(p, 'skip');
      returnToMap();
      const node = chapter.route.find(x => x.type === 'growth');
      chapter.current = node;
      chapter.phase = 'combat';
      startEncounter('growth', node.growthMode || 'mine');
      const [a, b] = getOccupiedPlayers();
      encounter.minerStats[a.slot].damage = 120.5;
      encounter.minerStats[b.slot].revives = 1;
      a.contribution = 120;
      b.gold += 40; b.contribution = 40;
      completeNode('清场。');
      const report = chapter.combatReport;
      assert.equal(report.miners.length, 2);
      const t = combatTally(report);
      assert.deepEqual(t.map(x => x.share), [75, 25]);
      assert.deepEqual(t[0].awards, ['伤害王']);
      assert.deepEqual(t[1].awards, ['矿王', '救人王']);
      assert.ok(getPendingReward(), '领奖页先出来，那时战报已经在了');
      return ' ' + JSON.stringify(t);
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}

const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const hook = '  initGame: startGame, command,\n';
assert.ok(source.includes(hook));
const fixture = new URL('../.combat-tally-' + randomUUID() + '.mjs', import.meta.url);
await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
try {
  const { createMinerGame } = await import(fixture.href);
  const room = createMinerGame(2, 5151);
  room.__eval(`
    startRun();
    for (const p of getOccupiedPlayers()) claimReward(p, 'skip');
    returnToMap();
    const node = chapter.route.find(x => x.type === 'growth');
    chapter.current = node; chapter.phase = 'combat';
    startEncounter('growth', node.growthMode || 'mine');
    const [a, b] = getOccupiedPlayers();
    encounter.minerStats[a.slot].damage = 50; a.contribution = 50;
    encounter.minerStats[b.slot].blocks = 3;
    completeNode('清场。');
  `);
  const shared = JSON.parse(JSON.stringify(room.snapshot().chapter));
  assert.equal(shared.phase, 'report');
  assert.equal(shared.combatReport.miners.length, 2);
  const [a, b] = room.seats();
  assert.ok(room.privateState(a).reward && room.privateState(b).reward, '两人各有一份奖励');
  const tally = JSON.parse(room.__eval('JSON.stringify(combatTally(chapter.combatReport))'));
  assert.deepEqual(tally.map(x => x.awards), [['伤害王'], ['挡弹王']]);
  console.log('联机：公共快照带着两个人的战报，各算各的本段之最: OK');
} catch (error) {
  console.log('联机：战报快照: FAIL\n' + error.stack);
  failed = true;
} finally {
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('combat-tally-check: all OK');
