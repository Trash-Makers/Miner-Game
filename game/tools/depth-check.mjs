// 井深难度档：第一次通关后在井口选人界面出现，井深 N 叠上前 N 条规则。
// 在 node:vm 里跑游戏原文件（和联机服务器一样，不读写本地存档），检查倍率、诅咒牌、商店涨价、Boss 血量和战报字段。
// 选人界面的开关和浏览器存档另由 Playwright 截图检查。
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
    const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, msg + ': ' + a + ' vs ' + b);
    const curses = p => p.deck.filter(c => CARDS[c.id].type === 'curse').map(c => c.id).sort();
    const enterGrowth = (seed, players = 1) => {
      initGame(players, false, seed);
      startRun();
      while (ridingLift()) update(1 / 60);
      chapter.current = { id: 'depth-' + seed, type: 'growth', growthMode: 'timed' };
      startEncounter('growth', 'timed');
      return getOccupiedPlayers();
    };

    test('十档规则，井深 0 全是 1', () => {
      assert.equal(DEEP_RULES.length, DEEP_MAX);
      assert.equal(DEEP_MAX, 10);
      for (const key of ['monsterHp', 'eliteHp', 'monsterDmg', 'eliteDmg', 'monsterSpeed', 'bossHp', 'bossDmg', 'shop']) {
        assert.equal(deepMod(key, 0), 1, key);
      }
      assert.deepEqual(deepCurses(0), []);
    });

    test('井深 N 叠前 N 条', () => {
      close(deepMod('monsterHp', 1), 1.1, '1 档怪物血量');
      close(deepMod('eliteDmg', 1), 1, '1 档还没有精英伤害');
      close(deepMod('eliteDmg', 2), 1.2, '2 档精英伤害');
      close(deepMod('shop', 3), 1.15, '3 档商店');
      assert.deepEqual(deepCurses(4), ['x_rust']);
      close(deepMod('bossHp', 4), 1, '4 档 Boss 血量不变');
      close(deepMod('bossHp', 5), 1.15, '5 档 Boss 血量');
      close(deepMod('monsterSpeed', 7), 1.1, '7 档速度');
      assert.deepEqual(deepCurses(9), ['x_rust', 'x_leak']);
      close(deepMod('bossDmg', 9), 1, '9 档 Boss 伤害不变');
      close(deepMod('bossDmg', 10), 1.2, '10 档 Boss 伤害');
    });

    test('服务器上默认井深 0，不读写本地存档', () => {
      assert.equal(typeof localStorage, 'undefined');
      initGame(2, false, 11);
      assert.equal(chapter.deepLevel, 0);
      assert.deepEqual(readDeepStore(), { unlocked: 0, pick: 0 });
      chapter.phase = 'won';
      recordDeepClear();
    });

    test('房主报上来的井深只在选人时生效，越界会夹住', () => {
      initGame(2, false, 12);
      const [host] = getOccupiedPlayers();
      configureMiner(host, 'depth', '7');
      assert.equal(chapter.deepLevel, 7);
      configureMiner(host, 'depth', '99');
      assert.equal(chapter.deepLevel, DEEP_MAX);
      configureMiner(host, 'depth', 'abc');
      assert.equal(chapter.deepLevel, 0);
      configureMiner(host, 'depth', '3');
      startRun();
      configureMiner(host, 'depth', '9');
      assert.equal(chapter.deepLevel, 3, '下井后改不了');
    });

    test('进采矿区时塞一次诅咒牌，教程里不塞，重进地图不重复', () => {
      initGame(2, false, 13);
      configureMiner(getOccupiedPlayers()[0], 'depth', '9');
      const team = getOccupiedPlayers();
      const before = team.map(p => curses(p).length);
      openRouteMap();
      openRouteMap();
      team.forEach((p, i) => assert.deepEqual(curses(p).slice(before[i]).length, 2, p.id + ' 多两张'));
      assert.ok(team.every(p => curses(p).includes('x_rust') && curses(p).includes('x_leak')));
      initGame(1, false, 14);
      const solo = getOccupiedPlayers()[0];
      const had = curses(solo).join(',');
      openRouteMap();
      assert.equal(curses(solo).join(','), had, '井深 0 不加');
    });

    test('怪物、精英的血量伤害和速度跟着倍率走', () => {
      enterGrowth(15);
      const room = encounter.world;
      const make = level => {
        chapter.deepLevel = level;
        return {
          rat: spawnWorldMonster({ kind: 'rat', x: 200, y: 160, lane: 0 }),
          elite: spawnWorldMonster({ kind: 'rat', x: 200, y: 160, lane: 0, elite: true }),
        };
      };
      const base = make(0);
      const deep = make(10);
      const stats = World.monsterStats('rat', { chapter: room.chapter, players: room.players, room: room.room });
      assert.equal(base.rat.maxHp, stats.hp, '井深 0 原样');
      assert.equal(deep.rat.maxHp, Math.round(stats.hp * 1.1));
      assert.equal(deep.elite.maxHp, Math.round(base.elite.maxHp * 1.1 * 1.2));
      close(deep.rat.attackDamage, base.rat.attackDamage * 1.1, '普通怪伤害');
      close(deep.elite.attackDamage, base.elite.attackDamage * 1.1 * 1.2, '精英伤害');
      close(deep.rat.speed, base.rat.speed * 1.1, '速度');
      return ' rat ' + base.rat.maxHp + '→' + deep.rat.maxHp + '，精英 ' + base.elite.maxHp + '→' + deep.elite.maxHp;
    });

    test('Boss 血量 5 档起 +15%', () => {
      const hpAt = level => {
        initGame(1, false, 16);
        configureMiner(getOccupiedPlayers()[0], 'depth', String(level));
        startRun();
        while (ridingLift()) update(1 / 60);
        chapter.current = { id: 'boss', type: 'boss' };
        startEncounter('boss');
        return monsters.find(m => m.rank === 'boss').maxHp;
      };
      const base = hpAt(0);
      assert.equal(base, World.bossHp(World.BOSS_ARENAS[0], 1));
      assert.equal(hpAt(4), base);
      assert.equal(hpAt(5), Math.round(base * 1.15));
      return ' ' + base + '→' + hpAt(5);
    });

    test('商店 3 档起涨价 15%（装备、删牌、重洗天赋）', () => {
      const shopAt = level => {
        initGame(1, false, 17);
        configureMiner(getOccupiedPlayers()[0], 'depth', String(level));
        startRun();
        chapter.current = { id: 'shop-a', type: 'shop' };
        openShop();
        return chapter.shop[0];
      };
      const base = shopAt(0), two = shopAt(2), deep = shopAt(3);
      assert.deepEqual(two.gear.map(g => g.price), base.gear.map(g => g.price), '2 档不涨');
      assert.deepEqual(deep.gear.map(g => g.id), base.gear.map(g => g.id), '货一样');
      assert.deepEqual(deep.gear.map(g => g.price), base.gear.map(g => Math.round(g.price * 1.15)));
      assert.equal(deep.remove, Math.round(base.remove * 1.15));
      assert.equal(deep.respec, Math.round(base.respec * 1.15));
      return ' ' + base.gear.map(g => g.price).join('/') + ' → ' + deep.gear.map(g => g.price).join('/');
    });

    test('战报记下井深和用时，通关记最深井深和最快', () => {
      initGame(1, false, 18);
      configureMiner(getOccupiedPlayers()[0], 'depth', '4');
      startRun();
      chapter.startedAt = 1000;
      chapter.phase = 'won';
      const report = buildRunReport(1000 + 754 * 1000);
      assert.equal(report.deepLevel, 4);
      assert.equal(report.secs, 754);
      const store = addRunReport(emptyCodex(), report);
      assert.equal(store.totals.deepWon, 4);
      assert.equal(store.totals.fastest, 754);
      addRunReport(store, { ...report, deepLevel: 2, secs: 900 });
      assert.equal(store.totals.deepWon, 4, '浅的不覆盖');
      assert.equal(store.totals.fastest, 754, '慢的不覆盖');
      addRunReport(store, { ...report, result: 'lost', deepLevel: 9, secs: 60 });
      assert.equal(store.totals.deepWon, 4, '没通关不算');
      assert.equal(store.totals.fastest, 754, '没通关不算');
      assert.equal(codexDuration(754), '12 分 34 秒');
      assert.equal(codexDuration(45), '45 秒');
      assert.equal(codexDuration(3725), '1 时 02 分');
      assert.equal(codexDuration(null), '');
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
console.log('depth-check: all OK');
