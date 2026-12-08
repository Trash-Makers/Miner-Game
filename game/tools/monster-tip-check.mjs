// 战斗里鼠标停在怪身上的小牌子：每种怪都有名字和招式；精英、冠军词缀、蓄力中、护盾打标签；
// 鼠标在怪身上（半径 + 6）才算指着，几只叠在一起取最近的。显示、跟随、键盘瞄准时收起由 Playwright 检查。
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
    const fake = (kind, extra = {}) => ({ worldKind: kind, id: Math.random(), alive: true, x: 100, y: 100, r: 12, hp: 10, maxHp: 20, rank: 'normal', champion: null, state: 'approach', ...extra });

    test('每种怪都有名字和招式', () => {
      const moves = {};
      for (const [kind, def] of Object.entries(World.MONSTERS)) {
        const info = monsterTipInfo(fake(kind));
        assert.equal(info.name, def.name);
        assert.ok(info.move, kind + ' 没有招式');
        moves[info.move] = (moves[info.move] ?? 0) + 1;
      }
      return ' ' + JSON.stringify(moves);
    });

    test('标签：精英、冠军词缀（带说明）、蓄力中、护盾', () => {
      const plain = monsterTipInfo(fake('digger'));
      assert.deepEqual(plain.tags, []);
      assert.equal(plain.champ, '');
      const info = monsterTipInfo(fake('digger', { rank: 'elite', champion: 'warded', state: 'windup', championShield: 1 }));
      assert.deepEqual(info.tags.map(t => t.text), ['精英', World.CHAMPIONS.warded.name, '蓄力中', '护盾']);
      assert.equal(info.champ, World.CHAMPIONS.warded.name + '：' + World.CHAMPIONS.warded.desc);
    });

    test('血量取整、不出负数', () => {
      const info = monsterTipInfo(fake('rat', { hp: -3.2, maxHp: 7.4 }));
      assert.equal(info.hp, 0);
      assert.equal(info.maxHp, 8);
      assert.equal(monsterTipInfo(fake('rat', { hp: 3.2 })).hp, 4);
    });

    test('指着谁：半径 + 6 以内、取最近的、死的和不认识的不算', () => {
      const a = fake('rat', { x: 100, y: 100, r: 10 });
      const b = fake('digger', { x: 120, y: 100, r: 14 });
      const dead = fake('rat', { x: 140, y: 100, alive: false });
      const boss = { x: 300, y: 300, r: 40, alive: true, worldKind: 'not_a_monster' };
      monsters = [a, b, dead, boss];
      assert.equal(monsterUnderMouse(104, 100), a);
      assert.equal(monsterUnderMouse(116, 100), b);
      assert.equal(monsterUnderMouse(100, 115), a, '半径 10 + 6');
      assert.equal(monsterUnderMouse(100, 117), null);
      assert.equal(monsterUnderMouse(140, 100), b, '死的不算，退到活着最近的');
      assert.equal(monsterUnderMouse(300, 300), null);
      monsters = [];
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
console.log('monster-tip-check: all OK');
