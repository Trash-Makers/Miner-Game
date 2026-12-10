// 第 5 名矿工「钻头」：钩子钻得穿岩石 / 石柱 / 岩层（门和金库墙照挡），钩得越远甩得越疼；
// 16 张专属牌（深钻、碎岩两条路）、开凿（岩石旁冒矿渣）、凿岩机（钻穿岩石给矿能）、三段教程、选人界面排得下 5 人。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const exists = name => existsSync(new URL('../' + name, import.meta.url));
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const manifest = JSON.parse(read('miner-pixel-v2/manifest.json'));
const css = read('ui-v5/game.css');

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    // 空场地：一个人、指定角色，正下方开阔，不坐升降机
    function arena(character) {
      initGame(1);
      const [p] = getOccupiedPlayers();
      configureMiner(p, 'character', character);
      startRun();
      startTrainingRound(1);
      ores.length = 0; monsters.length = 0; terrain.length = 0;
      encounter.trainingSpawns = []; encounter.total = 999; encounter.nextSlagAt = 1e9;
      p.oil = p.maxOil = 1e6;
      return p;
    }
    const rockAt = (p, depth, extra = {}) => {
      const rock = { x: p.x, y: p.y + depth, r: 20, alive: true, angle: 0, kind: 'rock', ...extra };
      terrain.push(rock);
      return rock;
    };
    const oreAt = (p, depth) => placeOre(p.x, p.y + depth, makeOreType(ORE_SIZES[1], ORE_RARITIES[0]));
    // 朝正下方出钩，走到钩子不再是「出钩」为止
    function castDown(p) {
      p.hook = launchHook(p, Math.PI / 2, HOOK_SPEED * p.hookProfile.cast, ANCHOR_RANGE);
      const h = p.hook;
      for (let i = 0; i < 600 && p.hook?.state === 'cast'; i++) updateHook(p, 1 / 60, 1);
      return h;
    }

    test('钻头登场：角色、16 张专属牌都有锻造后整句、起手牌、三段教程、钩头、像素图', () => {
      const d = CHARACTERS.drill;
      assert.ok(d && d.hookProfile === undefined && d.hook.drill === 1);
      assert.equal(d.mods.reachDmgPer, 0.08);
      assert.equal(d.mods.reachDmgMax, 0.4);
      const cards = Object.values(CARDS).filter(c => c.char === 'drill');
      assert.equal(cards.length, 16);
      for (const c of cards) {
        assert.ok(c.upText, c.id + ' 有锻造后整句');
        assert.ok(c.tags?.length, c.id + ' 有标签（卡面配图按标签找）');
      }
      assert.equal(MinerBuildV3.STARTER_DECKS.drill.join(), 'strike,strike,guard,guard,d_bore,d_quarry');
      assert.equal(Object.keys(MinerBuildV3.CHAR_ARCHETYPES.drill).join(), 'bore,rubble');
      for (const arch of ['bore', 'rubble']) assert.equal(cards.filter(c => c.arch === arch).length, 7, arch + ' 7 张');
      assert.equal(TUTORIALS.drill.length, 3);
      assert.ok(HOOK_HEADS.drill);
      assert.equal(DEFAULT_CHARACTERS.length, 5);
      return ' 16 张牌';
    });

    test('钩子钻穿挡路的岩石，钩到后面的矿；同一处账房的钩子被岩石弹回', () => {
      const p = arena('drill');
      rockAt(p, 120);
      const ore = oreAt(p, 220);
      const h = castDown(p);
      assert.equal(h.state, 'reel', '钩住了矿');
      assert.equal(h.carrying?.data, ore);
      assert.equal(h.bored.join(), '0');
      assert.equal(encounter.training[p.slot].drills, 1, '教程计数');
      assert.ok(ore.reach >= 180 && ore.reach <= 230, '记下了钩出去多远：' + ore.reach);
      assert.equal(ore.drilled, 1);

      const q = arena('ledger');
      rockAt(q, 120);
      oreAt(q, 220);
      const g = castDown(q);
      assert.equal(g.state, 'return', '账房被岩石挡回');
      assert.equal(g.bored, undefined);
    });

    test('一钩钻穿一排：同一块岩石只算一次；石柱、岩层也钻得穿', () => {
      const p = arena('drill');
      rockAt(p, 80);
      rockAt(p, 140, { kind: 'pillar' });
      rockAt(p, 200, { kind: 'wall', wallId: 'ledge' });
      const ore = oreAt(p, 280);
      const h = castDown(p);
      assert.equal(h.carrying?.data, ore);
      assert.equal(h.bored.join(), '0,1,2');
      assert.equal(ore.drilled, 3);
    });

    test('落闸门、金库门、金库墙照挡钻头', () => {
      for (const extra of [{ kind: 'door', doorId: 'drop' }, { kind: 'door', doorId: 'vault' }, { kind: 'wall', wallId: 'vaultL' }, { kind: 'wall', wallId: 'vaultB' }]) {
        const p = arena('drill');
        rockAt(p, 120, extra);
        oreAt(p, 220);
        const h = castDown(p);
        assert.equal(h.state, 'return', JSON.stringify(extra));
      }
    });

    test('「钩得到」判断：只对钻头忽略普通岩石，门照样算挡', () => {
      const p = arena('drill');
      const pit = slots[p.slot];
      rockAt(p, 120);
      assert.equal(hasClearHookPath(pit, p.x, p.y + 220), true);
      terrain.push({ x: p.x, y: p.y + 160, r: 20, alive: true, kind: 'door', doorId: 'drop' });
      assert.equal(hasClearHookPath(pit, p.x, p.y + 220), false);
      const q = arena('scout');
      rockAt(q, 120);
      assert.equal(hasClearHookPath(slots[q.slot], q.x, q.y + 220), false);
    });

    test('钩得越远越疼：每 100 远 +8%，最多 +40%；金刚钻头加到每 100 +12%、最多 +60%', () => {
      const mods = CHARACTERS.drill.mods;
      const add = (reach, powers = {}) => composeThrow({ charMods: mods, powers, player: { reach } }).add;
      assert.equal(add(0), 0);
      assert.ok(Math.abs(add(200) - 0.16) < 1e-9);
      assert.ok(Math.abs(add(1000) - 0.4) < 1e-9);
      const bit = { bit: { reachAdd: 0.04, reachMaxAdd: 0.2 } };
      assert.ok(Math.abs(add(200, bit) - 0.24) < 1e-9);
      assert.ok(Math.abs(add(1000, bit) - 0.6) < 1e-9);
      // 别的角色没有这条被动
      assert.equal(composeThrow({ charMods: CHARACTERS.ledger.mods, player: { reach: 1000 } }).add, CHARACTERS.ledger.mods.throwDmgAdd ?? 0);
      // V4 外壳照样带上
      const v4 = reach => MinerBuildV4.composeThrow({ rack: MinerBuildV4.newRack(), charMods: mods, player: { reach } }).add;
      assert.ok(Math.abs(v4(300) - v4(0) - 0.24) < 1e-9, 'v4 ' + (v4(300) - v4(0)));
    });

    test('长钻 / 深孔按距离加伤，碎岩弹按钻穿块数加伤；一钻到底 +1 穿透，地道战让矿渣更疼、收得更快', () => {
      const load = (id, up = false) => cardData(id, up).fx.load;
      const prof = (loads, player, powers = {}, ore) => composeThrow({ consumed: { loads }, player, powers, ore });
      assert.ok(Math.abs(prof([load('d_bore')], { reach: 300 }).add - (0.2 + 0.18)) < 1e-9);
      assert.ok(Math.abs(prof([load('d_bore')], { reach: 900 }).add - (0.2 + 0.3)) < 1e-9, '长钻封顶 +30%');
      assert.equal(prof([load('d_bore')], {}).pierce, 1);
      assert.ok(Math.abs(prof([load('d_deep', true)], { reach: 400 }).add - (0.3 + 0.48)) < 1e-9);
      assert.ok(Math.abs(prof([load('d_rubble')], { drilled: 2 }).add - (0.1 + 0.4)) < 1e-9);
      assert.ok(Math.abs(prof([load('d_rubble')], { drilled: 9 }).add - (0.1 + 0.8)) < 1e-9, '碎岩弹封顶');
      assert.equal(prof([load('d_far')], { reach: 900 }).capBreak, true);
      assert.equal(prof([], {}, { drive: { pierce: 1 } }).pierce, 1);
      const slag = { size: 'slag', rarity: 'slag' };
      assert.ok(Math.abs(prof([], {}, { tunnel: { slagDmg: 0.5, slagReel: 0.5 } }, slag).add - 0.5) < 1e-9);
      assert.equal(prof([], {}, { tunnel: { slagDmg: 0.5, slagReel: 0.5 } }).add, 0, '只对矿渣');
      const s = newDeckState(['strike'], []);
      s.powers.tunnel = { slagDmg: 0.5, slagReel: 0.5 };
      assert.equal(Deck.hookMods(s, { size: 'slag' }).reel, 0.5);
      assert.ok(!Deck.hookMods(s, { size: 'medium' }).reel);
    });

    test('甩出的矿带着距离：钩出 200 多远的矿进矿袋、收钩途中甩，伤害都加了被动', () => {
      const p = arena('drill');
      rockAt(p, 120);
      const ore = oreAt(p, 220);
      castDown(p);
      const reach = ore.reach;
      const banked = bankOre(p, ore);
      assert.equal(banked.reach, reach);
      assert.equal(banked.drilled, 1);
      const prof = throwProfile(p, banked);
      const plain = throwProfile(p, { ...banked, reach: 0 });
      assert.ok(Math.abs(prof.add - plain.add - reach / 100 * 0.08) < 1e-9, prof.add + ' vs ' + plain.add);
    });

    test('开凿：在钩得到的岩石旁边冒矿渣，没岩石就照常冒在坑边', () => {
      const p = arena('drill');
      const rock = rockAt(p, 150, { x: p.x + 30 });
      applyDeckEvents(p, [{ type: 'quarry', value: 2 }]);
      const slag = ores.filter(o => o.alive && o.type === SLAG);
      assert.equal(slag.length, 2);
      for (const o of slag) assert.ok(Math.hypot(o.x - rock.x, o.y - rock.y) < 90, '冒在岩石旁：' + Math.round(Math.hypot(o.x - rock.x, o.y - rock.y)));
      const q = arena('drill');
      applyDeckEvents(q, [{ type: 'quarry', value: 1 }]);
      assert.equal(ores.filter(o => o.alive && o.type === SLAG).length, 1, '没岩石也给');
    });

    test('凿岩机：每钻穿一块岩石 +0.25 矿能，一钩最多算 2 块', () => {
      const p = arena('drill');
      p.deckState.powers.jackhammer = { rockEnergy: 0.25, maxPerHook: 2 };
      p.deckState.energy = 0;
      rockAt(p, 60); rockAt(p, 110); rockAt(p, 160);
      oreAt(p, 240);
      castDown(p);
      assert.ok(Math.abs(p.deckState.energy - 0.5) < 0.05, '矿能 ' + p.deckState.energy);
    });

    test('教程第二段「炮眼」：摆好岩石，过关要钻穿一块', () => {
      initGame(1);
      const [p] = getOccupiedPlayers();
      configureMiner(p, 'character', 'drill');
      startRun();
      startTrainingRound(1);
      assert.equal(trainingSpec(p).name, '炮眼');
      assert.equal(terrain.filter(r => r.alive && r.kind === 'rock').length, 2);
      assert.equal(trainingSpec(p).objective.drills, 1);
      const lane = encounter.training[p.slot];
      lane.kills = 2;
      assert.equal(tutorialChallengeMissing(p), '先让钩子钻穿一块岩石');
      lane.drills = 1;
      assert.notEqual(tutorialChallengeMissing(p), '先让钩子钻穿一块岩石');
    });

    test('选人界面 5 人：站位都在 276 宽的画面里，不重叠', () => {
      const xs = CREW_PICK_X(5);
      assert.equal(xs.length, 5);
      for (let i = 0; i < xs.length; i++) {
        assert.ok(xs[i] - 24 >= 0 && xs[i] + 24 <= 276, 'x ' + xs[i]);
        if (i) assert.ok(xs[i] - xs[i - 1] >= 48, '间距 ' + (xs[i] - xs[i - 1]));
      }
      assert.equal(CREW_PICK_X(4).join(), '44,104,164,224', '4 人时不变');
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));

// 画面之外：像素图和选人样式
const extra = [];
const fileTest = (name, fn) => { try { extra.push([name, null, fn() ?? '']); } catch (error) { extra.push([name, error.stack]); } };
fileTest('像素图：manifest 有钻头八个动作，头像 / 立绘文件都在；选人界面有 5 人紧凑样式', () => {
  const m = manifest.miners.drill;
  assert.ok(m, 'manifest.miners.drill');
  for (const pose of ['idle', 'cast', 'reel', 'hit', 'collect', 'victory', 'down', 'walk']) assert.ok(m[pose] ?? m.poses?.[pose], pose);
  for (const pose of ['portrait', 'avatar', 'idle', 'walk']) assert.ok(exists('miner-pixel-v2/characters/drill/' + pose + '.png'), pose);
  assert.match(css, /\.crew5-lineup\.tight \.crew5-pick \{ width: 48px; \}/);
  // 角色图地址按 id 拼，不再有写死的名单：钻头和其他人走同一条路
  assert.match(read('miner-art-renderer.js'), /miner-pixel-v2\/characters\/\$\{id\}\/\$\{pose\}\.png/);
  assert.match(read('ui-v5/miner-guide.js'), /drill:/);
});

let failed = 0;
for (const [name, error, detail] of [...results, ...extra]) {
  if (error) { failed++; console.log('✗ ' + name + '\n  ' + error.split('\n').slice(0, 6).join('\n  ')); }
  else console.log('✓ ' + name + detail);
}
console.log(failed ? `\n${failed} 项没过` : `\n钻头自检 ${results.length + extra.length} 项全过`);
process.exit(failed ? 1 : 0);
