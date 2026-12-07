// 今日矿脉：同一天谁来挖都是同一张图（种子由日期算出），不叠井深；每天记挖了几次和最好成绩，只留最近 14 天。
// 在 node:vm 里跑游戏原文件；选人界面的开关由 Playwright 截图检查。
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
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const routeText = () => JSON.stringify(chapter.route);
    const dailyRun = () => {
      initGame(1, false, 5);
      useDailySeed(true);
      const route = routeText();
      startRun();
      chapter.current = { id: 'shop-a', type: 'shop' };
      openShop();
      return { seed: chapter.runSeed, route, shop: JSON.stringify(chapter.shop[0].gear.map(g => [g.id, g.price])) };
    };

    test('日期按本地时间写成 YYYY-MM-DD', () => {
      assert.equal(dailyKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
      assert.equal(dailyKey(new Date(2026, 11, 31, 0, 1)), '2026-12-31');
    });

    test('同一天同一个种子，换一天就换', () => {
      assert.equal(dailySeed('2026-12-07'), dailySeed('2026-12-07'));
      assert.notEqual(dailySeed('2026-12-07'), dailySeed('2026-12-08'));
      assert.ok(Number.isInteger(dailySeed('2026-12-07')) && dailySeed('2026-12-07') >= 0);
      return ' ' + World.seedLabel(dailySeed('2026-12-07'));
    });

    test('两次开今日矿脉：路线和商店一模一样，井深是 0', () => {
      const a = dailyRun(), b = dailyRun();
      assert.equal(a.seed, dailySeed());
      assert.equal(a.seed, b.seed);
      assert.equal(a.route, b.route);
      assert.equal(a.shop, b.shop);
      initGame(1, false, 5);
      useDailySeed(true);
      chapter.deepLevel = 0;
      setDeepLevel(6);
      assert.equal(chapter.deepLevel, 0, '今日矿脉不叠井深');
      assert.equal(buildRunReport(Date.now()).daily, dailyKey());
    });

    test('关掉今日矿脉就回到普通种子', () => {
      initGame(1, false, 5);
      useDailySeed(true);
      useDailySeed(false);
      assert.equal(chapter.daily, null);
      assert.equal(buildRunReport(Date.now()).daily, null);
    });

    test('服务器和模拟器从来不开今日矿脉', () => {
      assert.equal(dailyAllowed(), false);
      initGame(1, false, 6);
      assert.equal(chapter.daily ?? null, null);
      setDaily(true);
      assert.equal(chapter.daily ?? null, null);
    });

    test('排名：通关快 > 通关慢 > 没通关挖得深 > 挖得浅', () => {
      const runs = [
        { result: 'lost', stage: 1, depth: 2 },
        { result: 'won', stage: 3, secs: 1500 },
        { result: 'lost', stage: 2, depth: 1 },
        { result: 'won', stage: 3, secs: 900 },
        { result: 'lost', stage: 1, depth: 5 },
      ];
      const order = runs.slice().sort((a, b) => dailyRank(b) - dailyRank(a)).map(r => r.result + (r.secs ?? r.stage + '-' + r.depth));
      assert.equal(order.join(' '), 'won900 won1500 lost2-1 lost1-5 lost1-2');
      assert.equal(dailyResult({ result: 'won', secs: 754 }), '通关 · 12 分 34 秒');
      assert.equal(dailyResult({ result: 'lost', stage: 2, depth: 3 }), '第 2 章 第 3 层');
      assert.equal(dailyResult(null), '');
    });

    test('每天记次数和最好成绩，只留最近 14 天，不是今日矿脉的局不记', () => {
      const store = emptyCodex();
      const base = { result: 'lost', stage: 1, depth: 2, secs: 300, kills: 4, rooms: 3 };
      addDailyReport(store, { ...base, daily: null });
      assert.deepEqual(Object.keys(store.daily), []);
      addDailyReport(store, { ...base, daily: '2026-12-07' });
      addDailyReport(store, { ...base, stage: 2, depth: 1, daily: '2026-12-07' });
      addDailyReport(store, { ...base, daily: '2026-12-07' });
      assert.equal(store.daily['2026-12-07'].tries, 3);
      assert.equal(store.daily['2026-12-07'].best.stage, 2, '较差的一局不覆盖');
      for (let d = 1; d <= 20; d++) addDailyReport(store, { ...base, daily: '2026-11-' + String(d).padStart(2, '0') });
      const keys = Object.keys(store.daily).sort();
      assert.equal(keys.length, 14);
      assert.equal(keys.at(-1), '2026-12-07');
      assert.equal(keys[0], '2026-11-08');
      const full = addRunReport(emptyCodex(), { ...buildRunReport(Date.now()), daily: '2026-12-07' });
      assert.equal(full.daily['2026-12-07'].tries, 1, '战报也会记进今日矿脉');
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, Date }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('daily-check: all OK');
