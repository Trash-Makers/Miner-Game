// 诅咒牌、祝福牌：6 张诅咒各配一张祝福，带着诅咒打完 3 场战斗洗净成对应的祝福（井深诅咒洗不掉）。
// 祝福抽到就生效、进弃牌堆、接着补下一张，不占手牌。
// 前半段直接测牌组引擎（miner-build-v3.js），后半段在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const V3 = MinerBuildV3;
const { CARDS, Deck } = V3;
const results = [];
function test(name, fn) {
  try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
}
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const combat = (ids, rng = seeded(7)) => {
  const s = V3.newDeckState(ids.map(id => typeof id === 'string' ? { id, up: false } : id));
  const events = Deck.startCombat(s, rng);
  return { s, events };
};

test('6 张诅咒、6 张祝福，一一配对，说明里写清效果', () => {
  assert.deepEqual([...V3.CURSE_IDS].sort(), ['x_dread', 'x_dud', 'x_greed', 'x_leak', 'x_rubble', 'x_rust']);
  assert.equal(V3.BLESS_IDS.length, 6);
  assert.equal(V3.WASH_NEED, 3);
  const pairs = Object.entries(V3.CURSE_WASH);
  assert.equal(pairs.length, 6);
  assert.equal(new Set(pairs.map(([, to]) => to)).size, 6, '每张祝福只配一张诅咒');
  for (const [from, to] of pairs) {
    assert.equal(CARDS[from].type, 'curse', from);
    assert.equal(CARDS[to].type, 'bless', to);
    assert.equal(CARDS[to].rarity, 'bless');
    assert.ok(CARDS[from].text && CARDS[to].text, from + ' / ' + to + ' 有说明');
    assert.ok(CARDS[to].fx.onDraw && Object.keys(CARDS[to].fx.onDraw).length, to + ' 抽到有效果');
  }
  // 祝福、诅咒不进普通奖励池
  for (const char of ['keeper', 'hammer', 'scout', 'ledger', 'drill']) {
    for (const card of V3.charPool(char)) assert.ok(!['curse', 'bless'].includes(card.type), char + ' 奖励池 ' + card.id);
  }
  return ' ' + pairs.map(([a, b]) => CARDS[a].name + '→' + CARDS[b].name).join(' ');
});

test('祝福抽到就生效：不进手牌、进弃牌堆、接着补一张；牌组全是祝福也不会卡死', () => {
  const base = ['strike', 'strike', 'strike', 'strike', 'strike'];
  const { s, events } = combat([...base, 'b_calm', 'b_edge', 'b_oiled', 'b_lamp', 'b_coin', 'b_ward']);
  assert.ok(s.hand.every(c => CARDS[c.id].type !== 'bless'), '手里没有祝福');
  const hand = V3.deckModsFrom(s.items).handSize;
  assert.equal(s.hand.length, Math.min(hand, base.length), '手牌照样补满');
  const flashed = events.filter(e => e.type === 'blessDraw');
  assert.equal(flashed.length, s.discard.filter(c => CARDS[c.id].type === 'bless').length, '亮过的祝福都在弃牌堆');
  assert.equal(s.blessed ?? 0, flashed.length);
  // 全是祝福：一张都进不了手，全进弃牌堆，然后等洗牌
  const only = combat(['b_lamp', 'b_coin', 'b_ward']);
  assert.equal(only.s.hand.length, 0);
  assert.equal(only.s.discard.length, 3);
  assert.equal(only.events.filter(e => e.type === 'blessDraw').length, 3);
  for (let i = 0; i < 600; i++) Deck.tick(only.s, 1 / 60, seeded(3));
  assert.equal(only.s.hand.length, 0, '洗完牌照样一张都不进手');
  return ' 开局亮了 ' + flashed.length + ' 张';
});

test('祝福效果：定神 +1 矿能，开锋下一甩 +40%，油绳收钩加快 3 次；其余交给游戏', () => {
  const calm = combat(['b_calm', 'strike']);
  const plain = combat(['strike']);
  assert.equal(calm.s.energy, plain.s.energy + 1);
  const edge = combat(['b_edge', 'strike']);
  assert.deepEqual(edge.s.loads.map(l => [l.dmg, l.source]), [[0.4, 'b_edge']]);
  const throwInfo = Deck.consumeThrow(edge.s, { size: 'large' });
  assert.equal(throwInfo.loads[0].dmg, 0.4);
  const oiled = combat(['b_oiled', 'strike']);
  assert.equal(oiled.s.buffs.hook.length, 1);
  assert.equal(oiled.s.buffs.hook[0].count, 3);
  for (const [id, key] of [['b_lamp', 'oil'], ['b_coin', 'gold'], ['b_ward', 'shield']]) {
    const { events } = combat([id, 'strike']);
    const e = events.find(ev => ev.type === 'blessDraw');
    assert.ok(e && e.value[key] > 0, id + ' 交给游戏 ' + key);
  }
});

test('诅咒：堵口扔掉要 2 矿能、哑火在手每甩 ×0.8、惊魂抽到扣 1 矿能、金蛀抽到扣金币', () => {
  assert.equal(V3.discardCost(CARDS.x_rubble), 2);
  assert.equal(V3.discardCost(CARDS.x_leak), V3.HAND.curseDiscardCost);
  assert.equal(V3.discardCost(CARDS.b_lamp), 0);
  const rubble = combat(['x_rubble']);
  rubble.s.energy = 1;
  assert.equal(Deck.canPlay(rubble.s, 0), false, '1 矿能扔不掉堵口');
  rubble.s.energy = 2;
  assert.equal(Deck.costOf(rubble.s, 0), 2);
  const played = Deck.play(rubble.s, 0);
  assert.ok(played.ok && played.discarded);
  assert.equal(rubble.s.energy, 0);
  const dud = combat(['x_dud', 'x_dud', 'strike']);
  const mults = Deck.consumeThrow(dud.s, {}).loads.filter(l => l.source === 'x_dud').map(l => l.mult);
  assert.deepEqual(mults, [0.8, 0.8], '两张哑火各 ×0.8');
  const dread = V3.newDeckState([{ id: 'strike' }]);
  Deck.startCombat(dread, seeded(1));
  dread.energy = 2;
  dread.draw.push({ id: 'x_dread', up: false });
  dread.hand = [];
  dread.refill = [{ t: 0 }];
  const out = Deck.tick(dread, 1 / 60, seeded(1));
  assert.equal(dread.energy, 1);
  assert.ok(out.some(e => e.type === 'curseDraw' && e.card === 'x_dread'));
  const greed = combat(['x_greed']);
  assert.equal(greed.events.find(e => e.type === 'curseDraw').value.goldCost, 5);
});

test('洗净计数：每场 +1，满 3 换成配对的祝福；井深诅咒、祝福、普通牌不动', () => {
  const deck = [{ id: 'x_leak' }, { id: 'x_dud', wash: 1 }, { id: 'x_rust', deep: true }, { id: 'b_coin' }, { id: 'strike' }];
  assert.deepEqual(deck.map(V3.washLeft), [3, 2, null, null, null]);
  assert.deepEqual(V3.washCurses(deck), []);
  assert.deepEqual(V3.washCurses(deck), [{ from: 'x_dud', to: 'b_edge' }]);
  assert.deepEqual(deck.map(c => c.id), ['x_leak', 'b_edge', 'x_rust', 'b_coin', 'strike']);
  assert.deepEqual(V3.washCurses(deck), [{ from: 'x_leak', to: 'b_lamp' }]);
  assert.equal(deck[2].id, 'x_rust');
  assert.equal(deck[2].wash, undefined, '井深诅咒不计数');
  const s = V3.newDeckState([{ id: 'x_greed', wash: 2 }, { id: 'x_leak', deep: true }]);
  assert.deepEqual(s.deck, [{ id: 'x_greed', up: false, wash: 2 }, { id: 'x_leak', up: false, deep: true }], '战斗里的牌带着进度');
});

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
    const toasts = [];
    pushUnlockToast = (sections, foot, sound) => toasts.push({ sections, foot, sound });
    function newRun(players, seed) {
      initGame(players, false, seed);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      startRun();
      while (ridingLift()) update(1 / 60);
    }
    function fight(seed) {
      const node = chapter.route.find(n => n.type === 'growth' && !nodeWasCleared(n.id)) ??
        { id: 'extra-' + seed + '-' + chapter.history.length, type: 'growth', growthMode: 'mine' };
      chapter.current = node;
      chapter.phase = 'combat';
      startEncounter('growth', node.growthMode || 'mine');
      completeNode('清场。');
      chapter.phase = 'map';
    }
    function playEvent(id, picks) {
      const node = chapter.route.find(n => n.type === 'growth' && !nodeWasCleared(n.id));
      chapter.current = { ...node, type: 'event', eventId: id };
      chapter.phase = 'room';
      openEventRoom();
      for (const p of getOccupiedPlayers()) eventAction(p, 'event-' + picks[p.slot]);
    }
    const ids = p => p.deck.map(c => c.id);

    test('抽到祝福：长明 +4 灯油、招财 +6 金、护石 +8 灯罩，飘字写名字', () => {
      newRun(1, 31);
      const [p] = getOccupiedPlayers();
      chapter.current = chapter.route.find(n => n.type === 'growth');
      chapter.phase = 'combat';
      startEncounter('growth', 'mine');
      p.oil = p.maxOil - 10;
      const gold = availableGold(p);
      const shield = p.buildShield ?? 0;
      applyDeckEvents(p, [
        { type: 'blessDraw', value: CARDS.b_lamp.fx.onDraw, card: 'b_lamp' },
        { type: 'blessDraw', value: CARDS.b_coin.fx.onDraw, card: 'b_coin' },
        { type: 'blessDraw', value: CARDS.b_ward.fx.onDraw, card: 'b_ward' },
      ]);
      assert.equal(p.oil, p.maxOil - 6);
      assert.equal(availableGold(p), gold + 6);
      assert.equal(p.buildShield, shield + 8, '灯罩');
      // 金蛀：钱不够扣就扣到 0，不倒欠
      addBuildGold(p, -availableGold(p) + 3);
      applyDeckEvents(p, [{ type: 'curseDraw', value: CARDS.x_greed.fx.onDraw, card: 'x_greed' }]);
      assert.equal(availableGold(p), 0);
    });

    test('带着诅咒打完 3 场战斗：洗净成祝福，战报写一句，木牌只弹一次；井深诅咒留着', () => {
      newRun(1, 41);
      const [p] = getOccupiedPlayers();
      addCurse(p.deck, 'x_leak');
      addCurse(p.deck, 'x_rust', { deep: true });
      fight(1);
      assert.equal(p.deck.find(c => c.id === 'x_leak').wash, 1);
      assert.equal(chapter.washed, null);
      fight(2);
      toasts.length = 0;
      fight(3);
      assert.ok(ids(p).includes('b_lamp') && !ids(p).includes('x_leak'), ids(p).join(','));
      assert.ok(ids(p).includes('x_rust'), '井深诅咒还在');
      assert.match(chapter.notice, /「漏油」洗净成「长明」/);
      assert.equal(chapter.washed.list.length, 1);
      noticeWashed();
      noticeWashed();
      assert.equal(toasts.length, 1, '同一场只弹一次');
      assert.match(toasts[0].sections, /漏油 → 长明/);
      assert.equal(toasts[0].sound, null, '用洗净自己的音效');
      fight(4);
      assert.equal(chapter.washed, null, '下一场没有洗净就清掉');
      return ' ' + chapter.history.length + ' 场';
    });

    test('教程、长明灯室不算战斗', () => {
      newRun(1, 42);
      const [p] = getOccupiedPlayers();
      addCurse(p.deck, 'x_dud');
      chapter.current = chapter.route.find(n => n.type === 'growth');
      chapter.phase = 'combat';
      startEncounter('growth', 'mine');
      chapter.current = { id: 'relic-x', type: 'reliquary' };
      completeNode('灯室。');
      assert.equal(p.deck.find(c => c.id === 'x_dud').wash, undefined);
    });

    test('事件：回声井许愿随机一张祝福、新手工具包点灯给长明、墓前点灯立刻洗净最快那张', () => {
      newRun(1, 51);
      const [p] = getOccupiedPlayers();
      p.gold = 200;
      const before = p.deck.length;
      playEvent('echo_well', { 0: 'wish' });
      assert.equal(p.deck.length, before + 1);
      assert.equal(CARDS[p.deck.at(-1).id].type, 'bless');
      assert.match(chapter.notice, /得到祝福「/);
      newRun(1, 52);
      const [q] = getOccupiedPlayers();
      q.oil = q.maxOil;
      playEvent('rookie_relic', { 0: 'relight' });
      assert.equal(q.deck.at(-1).id, 'b_lamp');
      // 墓前点灯：挑离洗净最近的那张
      newRun(1, 53);
      const [r] = getOccupiedPlayers();
      r.oil = r.maxOil;
      addCurse(r.deck, 'x_leak');
      addCurse(r.deck, 'x_greed');
      r.deck.find(c => c.id === 'x_greed').wash = 2;
      toasts.length = 0;
      playEvent('miner_grave', { 0: 'light' });
      assert.ok(ids(r).includes('b_coin') && !ids(r).includes('x_greed'), ids(r).join(','));
      assert.ok(ids(r).includes('x_leak'));
      assert.deepEqual(chapter.washed.list, [{ slot: r.slot, from: 'x_greed', to: 'b_coin' }]);
      noticeWashed();
      assert.equal(toasts.length, 1);
      // 只剩井深诅咒：退一步，照旧去掉一张
      newRun(1, 54);
      const [d] = getOccupiedPlayers();
      d.oil = d.maxOil;
      addCurse(d.deck, 'x_rust', { deep: true });
      playEvent('miner_grave', { 0: 'light' });
      assert.ok(!d.deck.some(c => CARDS[c.id].type === 'curse'));
    });

    test('事件里的新诅咒：金像给金蛀、魂晶给惊魂、墓里翻遗物可能给堵口；说明都是中文', () => {
      newRun(1, 61);
      const [p] = getOccupiedPlayers();
      playEvent('gold_idol', { 0: 'take' });
      assert.ok(ids(p).includes('x_greed'));
      const text = MineEvents.describeOps([{ op: 'curse', id: 'x_greed' }, { op: 'bless', id: 'b_ward' }, { op: 'bless' }, { op: 'wash' }], 0);
      assert.ok(!/[a-z]_/.test(text), text);
      const dig = new Set();
      for (let seed = 1; seed <= 40; seed++) {
        const r = MineEvents.settle('miner_grave', { 0: 'dig' }, { runSeed: seed, stage: 0, nodeId: 'n', players: [eventPlayerContext(p)] });
        for (const o of r.players[0].ops) if (o.op === 'curse') dig.add(o.id);
      }
      assert.deepEqual([...dig], ['x_rubble']);
      return ' ' + text;
    });

    test('牌组里能看：诅咒写洗净进度和扔掉要几矿能，祝福写「福」，诅咒说明带洗净那半句', () => {
      newRun(1, 71);
      const [p] = getOccupiedPlayers();
      assert.match(deckBagWash({ id: 'x_leak', wash: 1 }), /洗净 1\/3 · 再打 2 场变成「长明」/);
      assert.match(deckBagWash({ id: 'x_leak', wash: 1 }), /--wash:0\.333/);
      assert.match(deckBagWash({ id: 'x_rust', deep: true }), /井深诅咒，洗不掉/);
      assert.equal(deckBagWash({ id: 'b_lamp' }), '');
      assert.match(deckBagCost(CARDS.x_rubble), />2</);
      assert.match(deckBagCost(CARDS.b_lamp), />福</);
      assert.match(curseWashNote(p, { id: 'x_dud', wash: 2 }), /再打 1 场洗净成「开锋」/);
      assert.match(curseWashNote(p, { id: 'x_dud', deep: true }), /洗不掉/);
      const groups = deckBagGroups([{ id: 'x_leak' }, { id: 'x_leak', wash: 2 }, { id: 'x_leak', wash: 2 }, { id: 'b_lamp' }, { id: 'strike' }]);
      const leak = groups.filter(g => g.id === 'x_leak');
      assert.deepEqual(leak.map(g => [g.entry.wash ?? 0, g.count]), [[2, 2], [0, 1]], '进度快的排前面');
      assert.ok(groups.findIndex(g => g.id === 'strike') < groups.findIndex(g => g.id === 'b_lamp'));
      assert.ok(isPlayableCard({ id: 'strike' }) && !isPlayableCard({ id: 'b_lamp' }) && !isPlayableCard({ id: 'x_leak' }));
    });

    test('存档带着洗净进度和井深标记；读档不重弹木牌', () => {
      newRun(1, 81);
      const [p] = getOccupiedPlayers();
      addCurse(p.deck, 'x_leak', { deep: true });
      fight(1);
      addCurse(p.deck, 'x_dread');
      fight(2);
      p.deck.push({ id: 'x_dud', up: false, wash: 2 });
      fight(3);
      const save = JSON.parse(JSON.stringify(packRunSave()));
      const deck = save.players[p.slot].deck;
      assert.equal(deck.find(c => c.id === 'x_dread').wash, 2);
      assert.equal(deck.find(c => c.id === 'x_leak').deep, true);
      assert.ok(deck.some(c => c.id === 'b_edge'));
      noticeWashed();
      toasts.length = 0;
      restoreRunSave(save);
      const [back] = getOccupiedPlayers();
      assert.equal(back.deck.find(c => c.id === 'x_dread').wash, 2);
      noticeWashed();
      assert.equal(toasts.length, 0, '读档不重弹');
      fight(4);
      assert.ok(back.deck.some(c => c.id === 'b_calm'), '读档后接着数');
    });

    test('1~4 人每个新选项都能结算', () => {
      let n = 0;
      for (const players of [1, 2, 3, 4]) for (const [id, opt] of [['echo_well', 'wish'], ['rookie_relic', 'relight'], ['miner_grave', 'light'], ['gold_idol', 'take'], ['soul_crystal', 'haul']]) {
        newRun(players, 90 + players);
        for (const p of getOccupiedPlayers()) { p.gold = 999; p.oil = p.maxOil; addCurse(p.deck, 'x_rust'); }
        const contexts = getOccupiedPlayers().map(eventPlayerContext);
        const picks = Object.fromEntries(contexts.map(pc => [pc.slot, opt]));
        const result = MineEvents.settle(id, picks, { runSeed: 1, stage: 0, nodeId: 'x', players: contexts });
        for (const p of getOccupiedPlayers()) {
          const { skipped } = MineEvents.applyOps(result.players[p.slot].ops, eventAdapter, p, {});
          assert.deepEqual(skipped, [], id + '/' + opt);
        }
        n++;
      }
      return ' ' + n + ' 种组合';
    });

    results;
  `,
].join('\n'));

results.push(...game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert })));
// 联机：服务器上跑同一套游戏，发给客户端的快照里带着洗净进度、井深标记和这场的洗净名单
{
  const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
  const hook = '  initGame: startGame, command,\n';
  assert.ok(source.includes(hook));
  const fixture = new URL('../.curse-bless-' + randomUUID() + '.mjs', import.meta.url);
  await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
  try {
    const { createMinerGame } = await import(fixture.href);
    test('联机快照：两人局里各自的诅咒各自洗，客户端拿到进度和名单', () => {
      const room = createMinerGame(2, 6161);
      room.__eval(`
        startRun();
        for (let i = 0; i < 3; i++) {
          completeNode('fixture: tutorial cleared');
          for (const p of getOccupiedPlayers()) claimReward(p, 'skip');
          returnToMap();
        }
        const [a, b] = getOccupiedPlayers();
        addCurse(a.deck, 'x_rubble');
        addCurse(b.deck, 'x_greed', { deep: true });
        b.deck.push({ id: 'x_dud', up: false, wash: 2 });
        for (let i = 0; i < 2; i++) {
          const node = { id: 'cb-' + i, type: 'growth', growthMode: 'mine' };
          chapter.current = node; chapter.phase = 'combat';
          startEncounter('growth', 'mine');
          completeNode('清场。');
          for (const p of getOccupiedPlayers()) claimReward(p, 'skip');
          returnToMap();
        }
      `);
      const snap = JSON.parse(JSON.stringify(room.snapshot()));
      const [a, b] = snap.slots.filter(s => s.player).map(s => s.player);
      assert.equal(a.deck.find(c => c.id === 'x_rubble').wash, 2);
      assert.equal(b.deck.find(c => c.id === 'x_greed').deep, true);
      assert.ok(b.deck.some(c => c.id === 'b_edge') && !b.deck.some(c => c.id === 'x_dud'));
      // 第二场没人洗净，名单清空；第一场 b 的哑火洗净那次已经在上一份快照里
      assert.equal(snap.chapter.washed, null);
    });
  } finally {
    await unlink(fixture).catch(() => {});
  }
}

let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('curse-bless-check: all OK');
