// 按键一览（F1 / ?）：现在这个画面那组排第一、「随时」排第二；同屏多人的矿场表直接从 MINER_CONTROLS 读，
// 每个人的转向 / 出钩 / 甩出 / 出牌 / 救援键和实际按键一致；单人、联机不出表。画面另由 Playwright 截图检查。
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
    const SCENES = ['title', 'setup', 'combat', 'map', 'reward', 'shop', 'room', 'report'];

    test('现在这个画面那组排第一，「随时」第二，每组只出现一次', () => {
      for (const scene of SCENES) for (const crew of [1, 2, 4]) for (const net of [false, true]) {
        const groups = keysSheetGroups(scene, crew, net);
        assert.equal(groups[0].id, scene);
        assert.equal(groups[0].now, true);
        assert.equal(groups[1].id, 'any');
        assert.equal(groups.filter(g => g.now).length, 1);
        assert.equal(new Set(groups.map(g => g.id)).size, groups.length);
        for (const g of groups) for (const row of g.rows) {
          assert.ok(row.text, g.id);
          assert.ok(row.label || row.keys.length, g.id + ' ' + row.text);
        }
      }
      assert.equal(keysSheetGroups('nowhere', 1, false)[0].id, 'any');
    });

    test('画面判断：主菜单 / 选人 / 路线图 / 三选一 / 商店 / 别的房间 / 战报', () => {
      initGame(1, false, 5);
      assert.equal(keysScene(), 'setup');
      startRun();
      chapter.phase = 'map';
      assert.equal(keysScene(), 'map');
      chapter.phase = 'report';
      chapter.personalRewards = { 0: { items: ['x'], cards: [] } };
      assert.equal(keysScene(), 'reward');
      chapter.personalRewards = {};
      assert.equal(keysScene(), 'report');
      chapter.phase = 'room';
      chapter.current = { id: 's', type: 'shop' };
      assert.equal(keysScene(), 'shop');
      chapter.current = { id: 'c', type: 'camp' };
      assert.equal(keysScene(), 'room');
      chapter.phase = 'combat';
      assert.equal(keysScene(), 'combat');
      showingTitle = true;
      assert.equal(keysScene(), 'title');
      showingTitle = false;
    });

    test('同屏多人：表里每个人的键就是实际按键', () => {
      for (const crew of [2, 3, 4]) {
        const table = keysSheetGroups('combat', crew, false)[0].table;
        assert.equal(table.rows.length, crew);
        table.rows.forEach((row, slot) => {
          const c = MINER_CONTROLS[slot];
          assert.equal(row.id, c.id);
          const [aim, cast, fling, card, rescue] = row.cells;
          assert.equal(aim[0], keyWord(c.keys.left[0]) + ' ' + keyWord(c.keys.right[0]));
          assert.equal(cast[0], keyWord(c.keys.cast[0]));
          assert.equal(fling[0], keyWord(c.keys.fling[0]));
          assert.deepEqual(card, [BUILD_KEY_LABELS[slot]]);
          assert.deepEqual(rescue, [keyWord(c.rescueKey)]);
          assert.equal(aim.includes('鼠标'), c.mouseEnabled);
        });
      }
      return ' P2：' + JSON.stringify(keysSheetGroups('combat', 2, false)[0].table.rows[1].cells);
    });

    test('单人、联机不出表；联机多一行救援、Esc 只开菜单', () => {
      const solo = keysSheetGroups('combat', 1, false)[0];
      const net = keysSheetGroups('combat', 4, true)[0];
      assert.equal(solo.table, undefined);
      assert.equal(net.table, undefined);
      assert.ok(!solo.rows.some(r => r.keys?.includes('E')));
      assert.ok(net.rows.some(r => r.keys?.includes('E')));
      assert.equal(solo.rows.at(-1).text, '暂停');
      assert.match(net.rows.at(-1).text, /矿场不停/);
    });

    test('键名：方向键、空格、小键盘、Key / Digit 前缀', () => {
      assert.equal(keyWord('ArrowLeft'), '←');
      assert.equal(keyWord('Space'), '空格');
      assert.equal(keyWord('KeyQ'), 'Q');
      assert.equal(keyWord('Digit1'), '1');
      assert.equal(keyWord('Numpad8'), '小键盘8');
      assert.equal(keyWord('Slash'), '/');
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
console.log('keys-sheet-check: all OK');
