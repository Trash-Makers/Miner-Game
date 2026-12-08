// 图鉴 · 战报：见过的怪、打倒的 Boss、拿过的装备点亮；每局结束（团灭或通关）记一份战报。
// 在 node:vm 里跑游戏原文件（和联机服务器一样，不画画面、不读写本地存档），检查记录用的那几个函数。
// 浏览器里真的写进存档、主菜单打开图鉴，另由 Playwright 截图检查。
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
    const fight = (seed, players = 1) => {
      initGame(players, false, seed);
      startRun();
      chapter.current = { id: 'codex-' + seed, type: 'growth', growthMode: 'timed' };
      startEncounter('growth', 'timed');
      return getOccupiedPlayers();
    };
    const monsterOf = kind => ({ worldKind: kind, id: 999, alive: true, x: 0, y: 0 });

    test('每章两位 Boss，路线图上写的是谁就是谁', () => {
      for (const [ch, pair] of [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']].entries()) {
        for (const id of pair) assert.equal(World.BOSSES[id].chapter, ch, id);
        assert.equal(stageBossId(ch, { type: 'boss', preview: { archetype: pair[1] } }), pair[1]);
      }
      assert.equal(Object.keys(World.BOSSES).length, 6);
      assert.equal(stageBossId(5), null);
      assert.equal(bossOfEntry({ type: 'boss', stage: 1 }), 'furnace', '老存档没记 boss：当作原来那位');
      assert.equal(bossOfEntry({ type: 'boss', stage: 1, boss: 'slag_golem' }), 'slag_golem');
    });

    test('被谁打倒：怪、Boss、吸油线、下井耗油', () => {
      assert.equal(hurtSource(monsterOf('rat')), 'monster:rat');
      assert.equal(hurtSource({ worldBoss: 'furnace', worldKind: 'x' }), 'boss:furnace');
      assert.equal(hurtSource({ id: 'empty_lamp' }), 'boss:empty_lamp');
      assert.equal(hurtSource(null), null);
      assert.equal(hurtSource({ id: 7 }), null);
    });

    test('灯油打空时记下是谁打的；进房耗油打空记 null', () => {
      const [p] = fight(21);
      p.shield = 0;
      losePlayerOil(p, p.oil + 50, false, monsterOf('crossbow'));
      assert.ok(p.downed);
      assert.equal(p.downedBy, 'monster:crossbow');
      const [q] = fight(22);
      q.shield = 0;
      losePlayerOil(q, q.oil + 50, false);
      assert.ok(q.downed);
      assert.equal(q.downedBy, null);
    });

    test('并进图鉴：只记第一次，返回新点亮几样', () => {
      const store = emptyCodex();
      assert.equal(mergeCodex(store, { monsters: ['rat', 'rat', 'digger'], gear: ['x'] }, 100), 3);
      assert.equal(mergeCodex(store, { monsters: ['rat'], bosses: ['furnace'] }, 200), 1);
      assert.equal(store.monsters.rat, 100, '第一次见到的时间不被覆盖');
      assert.equal(store.bosses.furnace, 200);
      assert.equal(mergeCodex(store, {}), 0);
    });

    test('战斗中：画面上的怪都认得出来', () => {
      fight(23);
      monsters.push(monsterOf('rat'), { worldBoss: 'iron_wreck', worldKind: 'iron_wreck', alive: true }, { worldKind: 'nope' });
      const found = codexSightings();
      assert.ok(found.monsters.includes('rat'));
      assert.ok(!found.monsters.includes('nope'), '不认识的种类不记');
      assert.ok(!found.monsters.includes('iron_wreck'), 'Boss 不算普通怪');
      assert.deepEqual(found.bosses, ['iron_wreck']);
      for (const kind of found.monsters) assert.ok(World.MONSTERS[kind], kind);
    });

    test('装备：拿到的被动和主动都点亮，升级版按底子算', () => {
      const [p] = fight(24);
      const ids = Object.keys(V4.GEAR).filter(id => !V4.GEAR[id].unlock).slice(0, 4);
      for (const id of ids) giveItem(p, id);
      const found = codexFound();
      for (const id of ids) assert.ok(found.gear.includes(id), id);
      for (const id of found.gear) assert.ok(V4.GEAR[id], id + ' 是装备');
      return ' ' + found.gear.length + ' 件';
    });

    test('打倒的 Boss 从本局记录里来', () => {
      fight(25);
      chapter.history.push({ id: 'boss-a', type: 'boss', stage: 0 }, { id: 'boss-b', type: 'boss', stage: 1, boss: 'slag_golem' });
      const found = codexFound();
      assert.deepEqual(found.beaten, ['iron_wreck', 'slag_golem']);
      for (const id of found.beaten) assert.ok(found.bosses.includes(id), '打倒过的一定算见过');
    });

    test('团灭战报：第几章第几层、被谁打倒、带了什么', () => {
      const [a, b] = fight(26, 2);
      const gearId = Object.keys(V4.GEAR).find(id => V4.GEAR[id].kind === 'P' && !V4.GEAR[id].unlock);
      giveItem(a, gearId);
      chapter.runKills = 12;
      a.shield = 0; b.shield = 0;
      losePlayerOil(a, a.oil + 50, false, monsterOf('rat'));
      losePlayerOil(b, b.oil + 50, false, { worldBoss: 'iron_wreck' });
      if (chapter.phase !== 'lost') failChapter();
      const report = buildRunReport(1000);
      assert.equal(report.result, 'lost');
      assert.equal(report.stage, 1);
      assert.equal(report.players, 2);
      assert.equal(report.online, false);
      assert.equal(report.miners.length, 2);
      assert.equal(report.miners[0].downedBy, 'monster:rat');
      assert.equal(report.miners[1].downedBy, 'boss:iron_wreck');
      assert.ok(report.kills >= 12);
      assert.ok(report.miners[0].owned >= 1, '拿到的装备件数');
      for (const m of report.miners) for (const id of m.gear) assert.ok(V4.GEAR[id], id);
      assert.ok(report.reason, '团灭原因');
      JSON.parse(JSON.stringify(report));
      return ' ' + report.reason + '，过了 ' + report.rooms + ' 个房间';
    });

    test('通关战报：最深记成「通关」，没人记倒下', () => {
      const [p] = fight(27);
      chapter.stage = STAGES.length - 1;
      chapter.history.push({ id: 'boss-c', type: 'boss', stage: 2 });
      chapter.phase = 'won';
      const report = buildRunReport(2000);
      assert.equal(report.result, 'won');
      assert.equal(report.miners[0].downedBy, null);
      const store = addRunReport(emptyCodex(), report);
      assert.equal(store.totals.won, 1);
      assert.equal(store.totals.best, STAGES.length + 1);
    });

    test('战报只留最近 20 局，总数和最深另外累计', () => {
      const store = emptyCodex();
      for (let i = 0; i < 25; i++) addRunReport(store, { at: i, result: 'lost', stage: 1 + (i % 2), miners: [] });
      assert.equal(store.runs.length, 20);
      assert.equal(store.runs[0].at, 5, '丢掉最早的');
      assert.equal(store.totals.runs, 25);
      assert.equal(store.totals.best, 2);
      assert.equal(store.totals.won, 0);
    });

    test('服务器上不读写本地存档', () => {
      assert.equal(typeof localStorage, 'undefined');
      assert.deepEqual(readCodex(), emptyCodex());
      fight(28);
      chapter.phase = 'lost';
      recordCodex();
      noteCodexSightings(1e9);
      writeCodex(emptyCodex());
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
console.log('codex-check: all OK');
