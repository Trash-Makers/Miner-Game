// 结算页（灯灭 / 出井）多出来的几样：用时、这局新点亮几样图鉴、破没破纪录、下一项解锁是什么。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档），检查算这些的函数；画面另由 Playwright 截图检查。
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
    const won = (extra = {}) => ({ result: 'won', stage: 4, deepLevel: 0, secs: 1500, ...extra });
    const lost = (extra = {}) => ({ result: 'lost', stage: 2, deepLevel: 0, secs: 600, ...extra });

    test('用时：分:秒，超过一小时带小时，没有就是横线', () => {
      assert.equal(runClock(0), '0:00');
      assert.equal(runClock(75), '1:15');
      assert.equal(runClock(1500), '25:00');
      assert.equal(runClock(3725), '1:02:05');
      assert.equal(runClock(null), '—');
      assert.equal(runClock(NaN), '—');
    });

    test('通关：第一次 > 更深井深 > 更快 > 普通', () => {
      assert.deepEqual(runRecordLine(won(), { runs: 3 }), { star: true, text: '第一次通关' });
      assert.deepEqual(runRecordLine(won({ deepLevel: 2 }), { runs: 3, won: 1, deepWon: 1, fastest: 900 }), { star: true, text: '新纪录 · 第一次通关井深 2' });
      const fast = runRecordLine(won({ secs: 800 }), { runs: 3, won: 1, deepWon: 0, fastest: 900 });
      assert.equal(fast.star, true);
      assert.equal(fast.text, '新纪录 · 最快通关 13:20（原来 15:00）');
      const plain = runRecordLine(won({ secs: 1000 }), { runs: 3, won: 2, deepWon: 0, fastest: 900 });
      assert.deepEqual(plain, { star: false, text: '第 3 次通关 · 最快 15:00' });
    });

    test('团灭：第一份战报 / 打得更深 / 普通', () => {
      assert.equal(runRecordLine(lost(), {}).star, false);
      assert.match(runRecordLine(lost(), {}).text, /第一份战报/);
      assert.deepEqual(runRecordLine(lost({ stage: 3 }), { runs: 4, best: 2 }), { star: true, text: '新纪录 · 第一次打到第 3 章' });
      assert.deepEqual(runRecordLine(lost(), { runs: 4, best: 2 }), { star: false, text: '第 5 局 · 以前最深第 2 章' });
      assert.deepEqual(runRecordLine(lost(), { runs: 4, won: 1, best: STAGES.length + 1 }), { star: false, text: '第 5 局 · 以前通关 1 次' });
    });

    test('这局新点亮：只数开局以后的时间戳；开局时记下起点', () => {
      initGame(1, false, 31);
      startRun();
      assert.equal(chapter.codexSince, chapter.startedAt);
      chapter.codexSince = 1000;
      const store = { ...emptyCodex(), monsters: { rat: 999, bat: 1000, mole: 2000 }, bosses: { furnace: 1500 }, gear: { a: 10, b: 3000 } };
      assert.deepEqual(codexLitThisRun(store), { monsters: 2, bosses: 1, gear: 1 });
    });

    test('codexSince 跟着存档走（继续以后也不变）', () => {
      initGame(1, false, 32);
      startRun();
      chapter.codexSince = 4242;
      assert.equal(packRunSave().chapter.codexSince, 4242);
    });

    test('下一项解锁：先装备组，再井深，最后全部解锁', () => {
      const realUnlocks = localUnlocks, realDeep = readDeepStore;
      try {
        localUnlocks = () => [];
        assert.match(nextUnlockHint(), /^下一项解锁：.+熔岩.+ 4 件$/);
        localUnlocks = () => ['lava'];
        assert.match(nextUnlockHint(), /雷光/);
        localUnlocks = () => ['lava', 'storm', 'clear'];
        readDeepStore = () => ({ unlocked: 2, pick: 0 });
        assert.equal(nextUnlockHint(), '下一项解锁：通关井深 2 → 井深 3（' + DEEP_RULES[2].text + '）');
        readDeepStore = () => ({ unlocked: DEEP_MAX, pick: 0 });
        assert.match(nextUnlockHint(), /^全部解锁了/);
      } finally {
        localUnlocks = realUnlocks;
        readDeepStore = realDeep;
      }
    });

    test('结算页那一包：服务器上也不出错，标签带井深和今日矿脉', () => {
      initGame(1, false, 33);
      startRun();
      chapter.deepLevel = 3;
      chapter.daily = '2026-12-08';
      const extra = runOverlayExtras();
      assert.deepEqual(extra.tags, ['井深 3', '今日矿脉 12-08']);
      assert.equal(extra.litTotal, 0);
      assert.equal(typeof extra.clock, 'string');
      assert.match(extra.unlockHint, /^下一项解锁/);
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
if (failed) process.exit(1);
console.log('run-over-check: all OK');
