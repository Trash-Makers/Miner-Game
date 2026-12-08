// 清场三选一「重摇」：每人每章第一次免费，之后 10 / 20 / 30 / 40 金（× 章节倍率）；
// 换来的三件不含刚才那三件，路线图的颜色倾向、开局红蓝绿各一件照旧；守卫遗物、教程选牌不能摇；
// 钱不够不换；进下一章重新免费；存档带着用过几次。最后在联机服务器的同一份游戏代码上走一遍「reward / reroll」消息。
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
    const colorOf = id => V5.KEYWORDS[V5.kwOf(id)]?.color ?? 'none';
    function rerollRoom(seed, { type = 'growth', lean = null, offers = 5, gold = 500, stage = 0 } = {}) {
      initGame(1, false, seed);
      startRun();
      const [p] = getOccupiedPlayers();
      chapter.personalRewards = {};
      chapter.stage = stage;
      chapter.phase = 'report';
      chapter.current = { id: 'reroll-' + seed, type, growthMode: 'mine', lean };
      p.rack.gearOffers = offers;
      p.gold = gold;
      makeClearRewards(type, [p]);
      return p;
    }
    const offerOf = p => chapter.personalRewards[p.slot];

    test('第一次免费，换来的三件不含刚才那三件', () => {
      for (let seed = 1; seed <= 30; seed++) {
        const p = rerollRoom(seed);
        const before = offerOf(p).items.slice();
        assert.deepEqual(rerollOffer(p), { price: 0, free: true, afford: true });
        claimReward(p, 'reroll');
        const after = offerOf(p).items;
        assert.equal(after.length, 3);
        assert.equal(after.filter(id => before.includes(id)).length, 0, before + ' -> ' + after);
        assert.equal(p.gold, 500);
        assert.deepEqual(p.rack.rewardRerolls, { stage: 0, n: 1 });
        assert.equal(offerOf(p).rerolls, 1);
        assert.deepEqual(chapter.rewardReceipt, { slot: p.slot, kind: 'reroll', gold: 0 });
      }
    });

    test('之后 10 / 20 / 30 / 40 / 40 金（× 章节倍率）', () => {
      for (const stage of [0, 1, 2]) {
        const p = rerollRoom(40 + stage, { stage, gold: 10000 });
        const paid = [];
        for (let i = 0; i < 6; i++) {
          const gold = p.gold;
          claimReward(p, 'reroll');
          paid.push(gold - p.gold);
        }
        const step = n => stageGold(REROLL_GOLD_STEP * n);
        assert.deepEqual(paid, [0, step(1), step(2), step(3), step(4), step(4)], 'stage ' + stage);
      }
      return ' 第 3 章：' + [1, 2, 3, 4].map(n => stageGold(REROLL_GOLD_STEP * n)).join(' / ');
    });

    test('钱不够：不换、不扣钱、不记次数', () => {
      const p = rerollRoom(51, { gold: 0 });
      claimReward(p, 'reroll');
      const items = offerOf(p).items.slice();
      p.gold = stageGold(REROLL_GOLD_STEP) - 1;
      assert.equal(rerollOffer(p).afford, false);
      claimReward(p, 'reroll');
      assert.deepEqual(offerOf(p).items, items);
      assert.equal(p.gold, stageGold(REROLL_GOLD_STEP) - 1);
      assert.deepEqual(p.rack.rewardRerolls, { stage: 0, n: 1 });
    });

    test('进下一章重新免费；存档带着这一章用过几次', () => {
      const p = rerollRoom(61, { gold: 100 });
      claimReward(p, 'reroll');
      claimReward(p, 'reroll');
      assert.equal(rerollUsed(p), 2);
      assert.deepEqual(packRunSave().players[p.slot].rack.rewardRerolls, { stage: 0, n: 2 });
      chapter.stage = 1;
      assert.equal(rerollUsed(p), 0);
      assert.equal(rerollOffer(p).price, 0);
    });

    test('路线图倾向照旧：摇出来的前两件还是那个颜色', () => {
      for (const lean of ['red', 'blue', 'green', 'none']) for (let seed = 70; seed < 85; seed++) {
        const p = rerollRoom(seed, { lean });
        claimReward(p, 'reroll');
        const items = offerOf(p).items;
        assert.equal(colorOf(items[0]), lean, lean + ' ' + items);
        assert.equal(colorOf(items[1]), lean, lean + ' ' + items);
      }
    });

    test('开局头两次照旧红蓝绿各一件', () => {
      for (let seed = 90; seed < 110; seed++) {
        const p = rerollRoom(seed, { offers: 0 });
        claimReward(p, 'reroll');
        assert.deepEqual(new Set(offerOf(p).items.map(colorOf)), new Set(['red', 'blue', 'green']), String(offerOf(p).items));
      }
    });

    test('守卫遗物、教程选牌、已经领完的不能摇', () => {
      const boss = rerollRoom(120, { type: 'boss' });
      const relics = offerOf(boss).items.slice();
      assert.equal(rerollOffer(boss), null);
      claimReward(boss, 'reroll');
      assert.deepEqual(offerOf(boss).items, relics);
      assert.equal(boss.rack.rewardRerolls, undefined);

      const p = rerollRoom(121);
      claimReward(p, offerOf(p).items[0]);
      assert.equal(offerOf(p), undefined);
      assert.equal(rerollOffer(p), null);
      assert.equal(claimReward(p, 'reroll'), undefined);

      initGame(1, false, 122);
      startRun();
      const [t] = getOccupiedPlayers();
      assert.ok(isTraining(), '开局第一段是教程');
      chapter.phase = 'report';
      chapter.personalRewards = { [t.slot]: { cards: ['strike'], items: [], canSkip: true } };
      assert.equal(rerollOffer(t), null);
    });

    test('事件给的装备三选一也能摇', () => {
      const p = rerollRoom(130);
      delete chapter.personalRewards[p.slot];
      eventAdapter.gear(p, { kind: 'elite' });
      const before = offerOf(p).items.slice();
      assert.deepEqual(offerOf(p).roll, { kind: 'elite', spread: false, lean: null });
      claimReward(p, 'reroll');
      assert.notDeepEqual(offerOf(p).items, before);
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

// 联机：服务器那份游戏代码收到 { type: 'reward', id: 'reroll' } 也照这套规则走；只发给自己的那份奖励跟着变
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const hook = '  initGame: startGame, command,\n';
assert.ok(source.includes(hook));
const fixture = new URL('../.reward-reroll-' + randomUUID() + '.mjs', import.meta.url);
await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
try {
  const { createMinerGame } = await import(fixture.href);
  const room = createMinerGame(2, 4242);
  room.__eval(`
    startRun();
    chapter.personalRewards = {};
    chapter.phase = 'report';
    chapter.current = { id: 'net', type: 'growth', growthMode: 'mine', lean: 'blue' };
    for (const p of getOccupiedPlayers()) { p.rack.gearOffers = 5; p.gold = 100; }
    makeClearRewards('growth', getOccupiedPlayers());
  `);
  const [a, b] = room.seats();
  const mine = slot => room.privateState(slot).reward;
  const before = mine(a).items.slice();
  const other = mine(b).items.slice();
  room.command(a, false, true, { type: 'reward', id: 'reroll', scope: room.scene() });
  assert.notDeepEqual(mine(a).items, before);
  assert.deepEqual(mine(b).items, other, '队友那份不动');
  assert.equal(room.__eval(`slots[${a}].player.gold`), 100);
  room.command(a, false, true, { type: 'reward', id: 'reroll', scope: room.scene() });
  assert.equal(room.__eval(`slots[${a}].player.gold`), 100 - room.__eval('stageGold(REROLL_GOLD_STEP)'));
  room.command(b, false, true, { type: 'reward', id: 'reroll', scope: room.scene() });
  assert.equal(room.__eval(`slots[${b}].player.gold`), 100, '每人各有一次免费');
  const shared = JSON.stringify(room.snapshot().chapter);
  assert.ok(!shared.includes('"roll"'), '三选一不进公共快照');
  console.log('联机：reward / reroll 消息走同一套规则，只改自己那份: OK');
} catch (error) {
  console.log('联机：reward / reroll 消息: FAIL\n' + error.stack);
  failed = true;
} finally {
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('reward-reroll-check: all OK');
