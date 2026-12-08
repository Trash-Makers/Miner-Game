// 路线图装备倾向：发育房、精英房各带一个颜色（红/蓝/绿/金），清场三选一照着偏。
// 1) 路线本身和以前一样（只多了 lean 字段）；2) 颜色分布大致 30/30/30/10；
// 3) V5.rollGear 带 lean 时前两件是这个颜色，开局 spread 时第一件是这个颜色、三件仍是三种颜色；
// 4) 不带 lean 时和以前抽到的完全一样；5) 游戏清场发奖时真的用了当前房间的 lean。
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
    const rngOf = seed => () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
    const colorOf = id => V5.KEYWORDS[V5.kwOf(id)]?.color ?? 'none';

    test('路线和以前一样，只是发育房、精英房多了 lean', () => {
      for (let seed = 1; seed <= 40; seed++) for (const stage of [0, 1, 2]) {
        const old = World.decorateRoute(addRouteEscort(MineEvents.decorateRoute(RouteV5.generate(seed, stage), seed, stage), seed, stage), seed, stage);
        const now = generateRoute(seed, stage);
        assert.equal(now.length, old.length);
        now.forEach((node, i) => {
          const { lean, ...rest } = node;
          assert.deepEqual(rest, old[i]);
          if (['growth', 'elite'].includes(node.type)) assert.ok(['red', 'blue', 'green', 'none'].includes(lean), node.id);
          else assert.equal(lean, undefined, node.type);
        });
        assert.deepEqual(generateRoute(seed, stage), now, '同一个种子永远一样');
      }
    });

    test('颜色分布大致 30/30/30/10', () => {
      const n = { red: 0, blue: 0, green: 0, none: 0 };
      let total = 0;
      for (let seed = 1; seed <= 400; seed++) for (const stage of [0, 1, 2]) {
        for (const node of generateRoute(seed, stage)) if (node.lean) { n[node.lean]++; total++; }
      }
      for (const c of ['red', 'blue', 'green']) assert.ok(Math.abs(n[c] / total - 0.3) < 0.03, c + ' ' + n[c] / total);
      assert.ok(Math.abs(n.none / total - 0.1) < 0.03, 'none ' + n.none / total);
      return ' ' + JSON.stringify(n);
    });

    test('带 lean：前两件是这个颜色', () => {
      for (const lean of ['red', 'blue', 'green', 'none']) for (let seed = 1; seed <= 60; seed++) {
        const ids = V5.rollGear(V5.newRack(), rngOf(seed), { stage: seed % 3, n: 3, lean });
        assert.equal(ids.length, 3);
        assert.equal(colorOf(ids[0]), lean, lean + ' ' + ids);
        assert.equal(colorOf(ids[1]), lean, lean + ' ' + ids);
      }
    });

    test('开局 spread 带 lean：第一件是这个颜色，三件三种颜色', () => {
      for (const lean of ['red', 'blue', 'green']) for (let seed = 1; seed <= 60; seed++) {
        const ids = V5.rollGear(V5.newRack(), rngOf(seed), { stage: 0, n: 3, spread: true, lean });
        assert.equal(colorOf(ids[0]), lean);
        assert.equal(new Set(ids.map(colorOf)).size, 3, ids.join());
      }
    });

    test('不带 lean 和以前抽到的一模一样', () => {
      for (let seed = 1; seed <= 60; seed++) for (const spread of [false, true]) {
        const a = V5.rollGear(V5.newRack(), rngOf(seed), { stage: seed % 3, n: 3, spread });
        const b = V5.rollGear(V5.newRack(), rngOf(seed), { stage: seed % 3, n: 3, spread, lean: null });
        const c = V5.rollGear(V5.newRack(), rngOf(seed), { stage: seed % 3, n: 3, spread, lean: 'nope' });
        assert.deepEqual(b, a);
        assert.deepEqual(c, a);
      }
    });

    test('清场发奖用当前房间的 lean', () => {
      initGame(1, false, 77);
      startRun();
      const [p] = getOccupiedPlayers();
      p.rack.gearOffers = 5; // 跳过开局两次红蓝绿各一件
      for (const lean of ['red', 'blue', 'green']) {
        chapter.personalRewards = {};
        chapter.current = { id: 'lean-' + lean, type: 'growth', growthMode: 'mine', lean };
        makeClearRewards('growth', [p]);
        const items = chapter.personalRewards[p.slot].items;
        assert.equal(colorOf(items[0]), lean);
        assert.equal(colorOf(items[1]), lean);
      }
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
console.log('route-lean-check: all OK');
