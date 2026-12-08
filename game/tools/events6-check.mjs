// 6 个新事件房：废弃的铁匠炉 / 鼹鼠金像 / 没人提的矿灯 / 地底行商 / 荧光菇林 / 矿工的墓，
// 以及它们带来的新效果：删起手牌、复制牌、大金矿、看清「?」、削弱本章 Boss、商店定金。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const NEW = ['old_forge', 'gold_idol', 'lamp_ghost', 'peddler', 'glow_shrooms', 'miner_grave'];
const artOk = name => {
  const file = new URL('../ui-v5/kit/events/' + name + '.png', import.meta.url);
  if (!existsSync(file)) return false;
  const png = readFileSync(file);
  return png.readUInt32BE(16) === 120 && png.readUInt32BE(20) === 68;
};
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    function newRun(players, seed) {
      initGame(players, false, seed);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      startRun();
      while (ridingLift()) update(1 / 60);
    }
    // 直接进一间指定的事件房，所有人按 picks 选
    function playEvent(id, picks) {
      const node = chapter.route.find(n => n.type === 'growth' && !nodeWasCleared(n.id));
      chapter.current = { ...node, type: 'event', eventId: id };
      chapter.phase = 'room';
      openEventRoom();
      for (const p of getOccupiedPlayers()) eventAction(p, 'event-' + picks[p.slot]);
      return chapter.history.at(-1);
    }
    const cardIds = p => p.deck.map(c => c.id + (c.up ? '+' : ''));

    test('6 个新事件：都有配图（120×68）、每个选项的效果游戏都接得住', () => {
      assert.equal(MineEvents.EVENTS.length, 23);
      for (const id of NEW) {
        const e = MineEvents.get(id);
        assert.ok(e, id);
        assert.ok(ART_OK(e.art), e.art + '.png');
        assert.ok(e.options.length >= 2 && e.options.length <= 4);
      }
      const ops = new Set();
      const walk = list => list?.forEach(o => ops.add(o.op));
      for (const e of MineEvents.EVENTS) for (const opt of e.options) {
        walk(opt.ops); walk(opt.soulOps); opt.roll?.forEach(([, list]) => walk(list));
        if (opt.coop) { walk(opt.coop.success); walk(opt.coop.fail); }
      }
      for (const op of ops) {
        const target = op === 'sacrifice' ? 'removeGear' : op;
        assert.equal(typeof eventAdapter[target], 'function', op);
        assert.ok(MineEvents.describeOps([{ op, n: 10, kind: 'normal', id: 'cs_1' }], 0), op + ' 有说明');
      }
      for (const op of ['trim', 'dupe', 'goldOre', 'peek', 'bossWeak', 'shopOff']) assert.ok(ops.has(op), op);
      return ' 共 ' + ops.size + ' 种效果';
    });

    test('每个新事件、每个选项，1~4 人都能结算，没有接不住的效果', () => {
      let n = 0;
      for (const players of [1, 2, 3, 4]) for (const id of NEW) for (const opt of MineEvents.get(id).options) {
        newRun(players, 900 + players);
        for (const p of getOccupiedPlayers()) { p.gold = 999; }
        const contexts = getOccupiedPlayers().map(eventPlayerContext);
        const picks = Object.fromEntries(contexts.map(pc => [pc.slot, opt.id]));
        const result = MineEvents.settle(id, picks, { runSeed: 1, stage: 1, nodeId: 'x', players: contexts });
        const shared = {};
        for (const p of getOccupiedPlayers()) {
          const { skipped } = MineEvents.applyOps(result.players[p.slot].ops, eventAdapter, p, shared);
          assert.deepEqual(skipped, [], id + '/' + opt.id);
        }
        n++;
      }
      return ' ' + n + ' 种组合';
    });

    test('废弃的铁匠炉：回炉删一张起手牌（先删强甩），牌组至少留 4 张；照着打复制最好的那张', () => {
      newRun(1, 11);
      const [p] = getOccupiedPlayers();
      const before = cardIds(p);
      p.gold = 200;
      playEvent('old_forge', { 0: 'melt' });
      assert.equal(p.deck.length, before.length - 1);
      assert.equal(cardIds(p).filter(id => id === 'strike').length, before.filter(id => id === 'strike').length - 1, '删的是强甩');
      // 删到只剩 4 张就不能再删
      while (p.deck.filter(c => CARDS[c.id].type !== 'curse').length > 4) p.deck.splice(p.deck.findIndex(c => CARDS[c.id].arch !== 'basic'), 1);
      const ctx = eventPlayerContext(p);
      assert.equal(ctx.trimmable, 0);
      const melt = MineEvents.options('old_forge', ctx, 0).find(o => o.id === 'melt');
      assert.equal(melt.enabled, false);
      assert.equal(melt.reason, '没有能删的起手牌');
      // 复制：升过级的稀有牌最优先
      newRun(1, 12);
      const [q] = getOccupiedPlayers();
      q.gold = 200;
      const rare = Object.values(CARDS).find(c => c.rarity === 'rare' && (c.char === q.character || c.char === 'any'));
      q.deck.push({ id: rare.id, up: true });
      q.deck.push({ id: Object.values(CARDS).find(c => c.rarity === 'common' && c.char === q.character).id, up: true });
      const gold = q.gold;
      playEvent('old_forge', { 0: 'copy' });
      assert.equal(q.deck.filter(c => c.id === rare.id && c.up).length, 2, '多了一张 ' + rare.name + '+');
      assert.equal(q.gold, gold - 30);
    });

    test('鼹鼠金像 / 荧光菇林：大金矿记到下一场，下一场多出来，用完清零', () => {
      newRun(2, 21);
      const [a, b] = getOccupiedPlayers();
      const ctl = chapter.route.find(n => n.type === 'growth');
      const count = () => ores.filter(o => o.alive && o.type.size === ORE_SIZES[2] && o.type.rarity === ORE_RARITIES[0]).length;
      const enter = () => {
        chapter.current = ctl; chapter.phase = 'combat';
        startEncounter('growth', 'hunt');
        return count();
      };
      const base = enter();
      encounter = null; chapter.phase = 'map';
      // 一个拜金像（+2），两个人一起采蘑菇（各 +1）
      playEvent('gold_idol', { 0: 'pray', 1: 'scrape' });
      assert.equal(chapter.nextExtraGold, 2);
      chapter.phase = 'map';
      const gold = [a.gold, b.gold];
      playEvent('glow_shrooms', { 0: 'harvest', 1: 'harvest' });
      assert.equal(chapter.nextExtraGold, 4, '一起采成功，每人 +1');
      assert.equal(a.gold - gold[0], MineEvents.gold(35, 0));
      chapter.phase = 'map';
      const more = enter();
      assert.equal(more, base + 4, '多了 4 块大金矿（' + base + ' → ' + more + '）');
      assert.equal(chapter.nextExtraGold, 0);
      return ' ' + base + ' → ' + more;
    });

    test('荧光菇林：只有一个人去采（双人要 1 人，四人要 2 人）', () => {
      newRun(4, 22);
      const gold = getOccupiedPlayers().map(p => p.gold);
      playEvent('glow_shrooms', { 0: 'harvest', 1: 'eat', 2: 'leave', 3: 'leave' });
      assert.equal(chapter.nextExtraGold, 0, '人手不够，没有大金矿');
      assert.equal(getOccupiedPlayers()[0].gold - gold[0], MineEvents.gold(10, 0));
    });

    test('没人提的矿灯：跟着走，本章剩下的「?」显出原形，进门就是它', () => {
      let tried = 0;
      for (let seed = 30; seed < 60; seed++) {
        newRun(1, seed);
        chapter.stage = 1;
        chapter.route = generateRoute(chapter.runSeed, 1);
        const mysteries = chapter.route.filter(n => n.type === 'mystery');
        if (mysteries.length < 2) continue;
        tried++;
        const [p] = getOccupiedPlayers();
        playEvent('lamp_ghost', { 0: 'follow' });
        assert.ok(mysteries.every(n => n.peeked?.type), '每个「?」都有原形');
        const events = mysteries.map(n => n.peeked.eventId).filter(Boolean);
        assert.equal(new Set(events).size, events.length, '揭出来的事件不重复');
        // 存档读回来还在
        const copy = JSON.parse(JSON.stringify(chapter.route));
        assert.deepEqual(copy.filter(n => n.peeked).map(n => n.peeked), mysteries.map(n => n.peeked));
        // 进其中一个：照原形来
        const target = mysteries.at(-1);
        chapter.phase = 'map';
        chapter.current = null;
        const want = target.peeked;
        const available = availableNodes;
        availableNodes = () => [target.id];
        try { enterNode(target); } finally { availableNodes = available; }
        assert.equal(chapter.current.type, want.type);
        if (want.eventId) assert.equal(chapter.current.eventId, want.eventId);
        if (want.growthMode) assert.equal(chapter.current.growthMode, want.growthMode);
        assert.equal(chapter.current.peeked, undefined, '当前房间不带 peeked');
        if (tried >= 4) break;
      }
      assert.ok(tried >= 2, '找到有两个以上「?」的路线');
      return ' 试了 ' + tried + ' 条路线';
    });

    test('没人提的矿灯：添油让本章 Boss 开场少血，全队叠加最多 30%，打完就用掉，下一章不算', () => {
      newRun(4, 41);
      chapter.stage = 1;
      chapter.route = generateRoute(chapter.runSeed, 1);
      playEvent('lamp_ghost', { 0: 'feed', 1: 'feed', 2: 'leave', 3: 'feed' });
      assert.deepEqual(chapter.bossWeak, { stage: 1, pct: 30 });
      chapter.phase = 'map';
      playEvent('lamp_ghost', { 0: 'feed', 1: 'leave', 2: 'leave', 3: 'leave' });
      assert.equal(chapter.bossWeak.pct, 30, '最多 30%');
      chapter.current = chapter.route.find(n => n.type === 'boss');
      chapter.phase = 'combat';
      startEncounter('boss');
      const m = monsters.find(x => x.worldBoss);
      assert.equal(m.hp, Math.round(m.maxHp * 0.7));
      assert.equal(m.eventWeak, 30);
      assert.equal(chapter.bossWeak, null, '用掉了');
      // 上一章添的油不留到这一章
      newRun(1, 42);
      chapter.bossWeak = { stage: 0, pct: 10 };
      chapter.stage = 1;
      chapter.route = generateRoute(chapter.runSeed, 1);
      chapter.current = chapter.route.find(n => n.type === 'boss');
      chapter.phase = 'combat';
      startEncounter('boss');
      const m2 = monsters.find(x => x.worldBoss);
      assert.equal(m2.hp, m2.maxHp);
    });

    test('地底行商：付定金，下一家商店这个人的装备打 7 折，只这一家', () => {
      newRun(2, 51);
      const [a, b] = getOccupiedPlayers();
      a.gold = 100;
      const shopNode = chapter.route.find(n => n.type === 'shop') ?? { ...chapter.route[3], type: 'shop' };
      const open = () => { chapter.current = shopNode; chapter.phase = 'room'; openShop(); return chapter.shop.map(s => s.gear.map(g => g.price)); };
      const base = open();
      chapter.phase = 'map';
      playEvent('peddler', { 0: 'deposit', 1: 'leave' });
      assert.equal(a.gold, 100 - 25);
      assert.equal(a.rack.shopOff, 30);
      const off = open();
      assert.deepEqual(off[0], base[0].map(price => Math.round(price * 0.7)));
      assert.deepEqual(off[1], base[1], '队友不打折');
      assert.equal(chapter.shop[0].deposit, 30);
      assert.equal(a.rack.shopOff, 0, '用掉了');
      assert.deepEqual(open()[0], base[0], '再下一家照原价');
    });

    test('矿工的墓：点灯去一张诅咒、上限 +4；翻遗物按种子定结果', () => {
      newRun(1, 61);
      const [p] = getOccupiedPlayers();
      addCurse(p.deck, 'x_leak');
      const max = p.maxOil;
      playEvent('miner_grave', { 0: 'light' });
      assert.equal(p.deck.filter(c => CARDS[c.id].type === 'curse').length, 0);
      assert.equal(p.maxOil, max + 4);
      const outcomes = new Set();
      for (let seed = 1; seed <= 30; seed++) {
        const r = MineEvents.settle('miner_grave', { 0: 'dig' }, { runSeed: seed, stage: 0, nodeId: 'n', players: [eventPlayerContext(p)] });
        outcomes.add(r.players[0].ops.map(o => o.op).join('+'));
      }
      assert.equal(outcomes.size, 2, [...outcomes].join(' / '));
    });

    test('新事件会在「?」里揭出来；第 2、3 章才有没人提的矿灯', () => {
      const seen = { 0: new Set(), 1: new Set(), 2: new Set() };
      for (let seed = 1; seed <= 400; seed++) for (const stage of [0, 1, 2]) {
        const id = MineEvents.pickEvent(MineEvents.makeRng(seed * 31 + stage), stage, []);
        seen[stage].add(id);
      }
      for (const id of NEW) assert.ok(seen[0].has(id) || seen[1].has(id), id);
      assert.ok(!seen[0].has('lamp_ghost'));
      assert.ok(seen[1].has('lamp_ghost') && seen[2].has('lamp_ghost'));
      assert.ok(MineEvents.options('lamp_ghost', { oil: 50, maxOil: 100, gold: 0 }, 1).every(o => o.hint));
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, NEW, ART_OK: artOk }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('events6-check: all OK');
