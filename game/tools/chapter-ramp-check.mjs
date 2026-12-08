// 第 2 章难度断崖：第 2、3 章开头几层的怪先弱一点（World.rampFor），到第 3 层恢复满强度；Boss 房不打折。
// 倒灌炉心多了一招火星齐射（三道火焰弹，拿着矿能挡）。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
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
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const near = (a, b) => Math.abs(a - b) < 1e-9;

    test('第 1 章不打折；第 2、3 章第 0 层最弱，逐层回到满强度', () => {
      for (const depth of [null, undefined, 0, 1, 2, 6]) assert.deepEqual(World.rampFor(0, depth), { hp: 1, dmg: 1 });
      for (const ch of [1, 2]) {
        const r = [0, 1, 2, 3, 4, 6].map(d => World.rampFor(ch, d));
        assert.ok(near(r[0].hp, World.RAMP.hp[ch]) && near(r[0].dmg, World.RAMP.dmg[ch]));
        for (let i = 1; i < r.length; i++) assert.ok(r[i].hp >= r[i - 1].hp && r[i].dmg >= r[i - 1].dmg, '逐层不降');
        assert.deepEqual(r[3], { hp: 1, dmg: 1 }, '第 3 层满强度');
        assert.deepEqual(World.rampFor(ch, null), { hp: 1, dmg: 1 }, '没有层数（教程、旧存档）按满强度');
      }
      return ' 第 2 章第 0 层血量 ×' + World.RAMP.hp[1] + '，第 3 章 ×' + World.RAMP.hp[2];
    });

    test('monsterStats：普通房按层数打折，Boss 房的增援不打折', () => {
      const full = World.monsterStats('digger', { chapter: 1, players: 1, room: 'hunt' });
      const d0 = World.monsterStats('digger', { chapter: 1, players: 1, room: 'hunt', depth: 0 });
      const d5 = World.monsterStats('digger', { chapter: 1, players: 1, room: 'hunt', depth: 5 });
      assert.ok(d0.hp < full.hp && d0.dmg <= full.dmg);
      assert.deepEqual(d5, full);
      const boss0 = World.monsterStats('digger', { chapter: 1, players: 1, room: 'boss', depth: 0 });
      assert.deepEqual(boss0, World.monsterStats('digger', { chapter: 1, players: 1, room: 'boss' }));
      const elite0 = World.monsterStats('brute', { chapter: 2, players: 2, room: 'elite', elite: true, depth: 1 });
      assert.ok(elite0.hp < World.monsterStats('brute', { chapter: 2, players: 2, room: 'elite', elite: true }).hp, '精英也打折');
      return ' 掘工 第 2 章 ' + d0.hp + ' → ' + full.hp;
    });

    // 进第 2 章路线上某一层的清剿房，刷一只掘工，看它的血量
    function diggerAt(depth) {
      initGame(1, false, 4242);
      const [p] = getOccupiedPlayers();
      p.skipTutorial = true;
      startRun();
      chapter.stage = 1;
      chapter.route = generateRoute(chapter.runSeed, 1);
      const node = chapter.route.find(n => n.depth === depth) ?? chapter.route[0];
      chapter.current = { ...node, type: 'growth', growthMode: 'hunt', depth };
      chapter.phase = 'combat';
      startEncounter('growth', 'hunt');
      spawnWorldMonster({ kind: 'digger', x: W / 2, y: H / 2 });
      return { room: encounter.world, m: monsters.at(-1) };
    }

    test('游戏里：房间记下第几层，刷出来的怪按层数打折', () => {
      const a = diggerAt(0), b = diggerAt(4);
      assert.equal(a.room.depth, 0);
      assert.equal(b.room.depth, 4);
      assert.equal(a.m.worldKind, 'digger');
      assert.equal(b.m.maxHp, World.monsterStats('digger', { chapter: 1, players: 1, room: 'hunt' }).hp);
      assert.ok(a.m.maxHp < b.m.maxHp, a.m.maxHp + ' < ' + b.m.maxHp);
      return ' 第 0 层 ' + a.m.maxHp + ' 血，第 4 层 ' + b.m.maxHp + ' 血';
    });

    test('倒灌炉心：两个阶段都有火星齐射，打出去的是火焰弹', () => {
      for (const ph of World.BOSSES.furnace.phases) {
        const e = ph.attacks.embers;
        assert.ok(e && e.type === 'volley' && e.bolts === 3 && e.shot === 'fireline');
      }
      initGame(1, false, 99);
      const [p] = getOccupiedPlayers();
      p.skipTutorial = true;
      startRun();
      chapter.stage = 1;
      chapter.route = generateRoute(chapter.runSeed, 1);
      chapter.current = chapter.route.find(n => n.type === 'boss');
      // 第 2 章有两位 Boss，这里指定倒灌炉心
      chapter.current.preview = { ...chapter.current.preview, archetype: 'furnace', archetypeName: World.BOSSES.furnace.name };
      chapter.phase = 'combat';
      startEncounter('boss');
      assert.equal(encounter.world.boss.id, 'furnace');
      const m = monsters.find(x => x.worldBoss);
      const before = enemyProjectiles.length;
      const { type, every, first, ...rest } = World.BOSSES.furnace.phases[0].attacks.embers;
      m.bossAttack = { ...rest, kind: type, targets: [{ x: p.x, y: p.y, slot: p.slot }] };
      finishWorldBossAttack(m);
      const shots = enemyProjectiles.slice(before);
      assert.equal(shots.length, 3);
      assert.ok(shots.every(s => s.world === 'fireline' && s.damage > 0));
      assert.ok(World.ATTACKS.fireline.block.includes('ore'), '拿着矿能挡');
      assert.ok(World.BOSSES.furnace.hint.includes('火星'));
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
console.log('chapter-ramp-check: all OK');
