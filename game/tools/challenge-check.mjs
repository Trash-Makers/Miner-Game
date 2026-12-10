// 挑战与徽章：图鉴「挑战」页 20 个挑战，一局结束时判定；完成一个领一枚徽章，开局在井口戴一枚，进采矿区时兑现。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。判定是纯函数，拿造出来的战报去比。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const sheet = readFileSync(new URL('../ui-v5/kit/badges.png', import.meta.url));
const sheetSize = [sheet.readUInt32BE(16), sheet.readUInt32BE(20)];
const css = read('ui-v5/game.css');

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerUIv5 = { highlight: s => s };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const blankFeats = () => ({ combo: 0, gold: 0, res: 0, duos: 0, slots: 0 });
    const blankCodex = () => ({ beaten: {} });
    // 造一份战报：默认单人账本、输在第 1 章
    function report(extra = {}) {
      return { at: 1000, result: 'lost', stage: 1, kills: 0, deepLevel: 0, secs: 1200, daily: null, bosses: [], route: [],
        miners: [{ character: 'ledger', deck: 12, trail: [] }], ...extra };
    }
    function judge(ctx, store = emptyChallenges()) {
      const fresh = evaluateChallenges(store, { report: report(), feats: blankFeats(), codex: blankCodex(), ...ctx });
      return { fresh, store };
    }
    function fresh(players = 1, seed = 777) {
      initGame(players, false, seed);
      chapter.stage = 0;
      chapter.phase = 'map';
      return getOccupiedPlayers();
    }

    test('20 个挑战三组，名字不重，每个一枚徽章，图标一格一枚', () => {
      assert.equal(CHALLENGES.length, 20);
      assert.equal(new Set(CHALLENGES.map(c => c.id)).size, 20);
      assert.equal(new Set(CHALLENGES.map(c => c.badge.name)).size, 20, '徽章名不重');
      for (const [group] of CHALLENGE_GROUPS) assert.ok(CHALLENGES.some(c => c.group === group), group);
      CHALLENGES.forEach((c, i) => {
        assert.equal(c.badge.icon, i);
        assert.ok(c.name.length <= 6 && c.badge.name.length <= 5, c.id + ' 名字够短');
        assert.ok(c.goal && c.badge.text && c.badge.ops.length, c.id);
        assert.ok(Number.isFinite(c.need), c.id + ' 有目标值');
      });
      // 5 位矿工各有一个出师挑战
      for (const id of Object.keys(CHARACTERS)) assert.ok(CHALLENGE_BY_ID['c_' + id], id);
    });

    test('徽章用到的每个效果都接得住（事件那套加上天赋、重摇、免费删牌、护身符）', () => {
      for (const c of CHALLENGES) for (const op of c.badge.ops) assert.equal(typeof badgeAdapter[op.op], 'function', c.id + ' ' + op.op);
      for (const op of ['supply']) for (const c of CHALLENGES.filter(c => c.badge.ops.some(o => o.op === op))) {
        for (const o of c.badge.ops) if (o.op === 'supply') assert.ok(CONSUMABLES.some(s => s.id === o.id), c.id + ' 补给 ' + o.id);
      }
    });

    test('矿工出师：用这位矿工打倒 2 位 Boss 才算，换人不算', () => {
      let r = judge({ report: report({ bosses: ['iron_wreck'] }) });
      assert.deepEqual(r.fresh, []);
      assert.equal(r.store.best.c_ledger, 1);
      r = judge({ report: report({ bosses: ['iron_wreck', 'furnace'] }) }, r.store);
      assert.deepEqual(r.fresh, ['c_ledger']);
      assert.equal(r.store.best.c_ledger, 2);
      assert.equal(r.store.best.c_hammer, 0);
      // 双人：两个人的矿工都算
      r = judge({ report: report({ bosses: ['iron_wreck', 'furnace'], miners: [{ character: 'drill', deck: 9 }, { character: 'keeper', deck: 11 }] }) });
      assert.deepEqual(r.fresh.sort(), ['c_drill', 'c_keeper']);
    });

    test('速掘和轻装只看通关；记的是最快、最少', () => {
      let r = judge({ report: report({ secs: 1800 }) });
      assert.equal(r.store.best.c_fast, undefined, '没通关不记');
      r = judge({ report: report({ result: 'won', secs: 2600, bosses: ['a', 'b', 'c'], miners: [{ character: 'scout', deck: 10 }] }) });
      assert.equal(r.store.best.c_fast, 2600);
      assert.equal(r.store.best.c_light, 10);
      assert.ok(!r.fresh.includes('c_fast') && !r.fresh.includes('c_light'));
      r = judge({ report: report({ result: 'won', secs: 2300, miners: [{ character: 'scout', deck: 8 }] }) }, r.store);
      assert.ok(r.fresh.includes('c_fast') && r.fresh.includes('c_light'));
      assert.equal(r.store.best.c_fast, 2300);
      // 后面更慢的一局不会把最好成绩改差
      r = judge({ report: report({ result: 'won', secs: 3000, miners: [{ character: 'scout', deck: 14 }] }) }, r.store);
      assert.equal(r.store.best.c_fast, 2300);
      assert.equal(r.store.best.c_light, 8);
      assert.deepEqual(r.fresh, []);
    });

    test('空手过关：第 1 章 Boss 倒了、第 1 章没在商店买装备；事件、宝箱拿的不算买', () => {
      const route = [{ s: 0, id: 'a', t: 'combat' }, { s: 0, id: 'b', t: 'shop' }, { s: 0, id: 'c', t: 'event' }, { s: 0, id: 'z', t: 'boss' }];
      let r = judge({ report: report({ route, miners: [{ character: 'ledger', deck: 12, trail: [[0, 'b', 'v4_a']] }] }) });
      assert.ok(!r.fresh.includes('c_frugal'), '商店买了');
      r = judge({ report: report({ route, miners: [{ character: 'ledger', deck: 12, trail: [[0, 'c', 'v4_a'], [1, 'b', 'v4_b']] }] }) });
      assert.ok(r.fresh.includes('c_frugal'), '事件房拿的、第 2 章的商店都不算');
      r = judge({ report: report({ route: route.slice(0, 3).concat({ s: 0, id: 'z', t: 'boss', end: 1 }) }) });
      assert.ok(!r.fresh.includes('c_frugal'), '倒在 Boss 房不算打倒');
    });

    test('精英猎手、好奇心数打完的房间；屠群看击杀', () => {
      const route = [1, 2, 3].map(i => ({ s: 0, id: 'e' + i, t: 'elite' })).concat({ s: 1, id: 'e4', t: 'elite', end: 1 },
        ...[1, 2, 3, 4, 5].map(i => ({ s: 1, id: 'q' + i, t: 'event', m: i % 2 })));
      let r = judge({ report: report({ route, kills: 199 }) });
      assert.equal(r.store.best.c_elite, 3, '没打完的那间不算');
      assert.ok(r.fresh.includes('c_curious'));
      assert.ok(!r.fresh.includes('c_kills'));
      r = judge({ report: report({ route: route.map(step => ({ ...step, end: 0 })), kills: 200 }) }, r.store);
      assert.ok(r.fresh.includes('c_elite') && r.fresh.includes('c_kills'));
    });

    test('一局里的最高纪录：连钩、金币、共鸣、联动、穿满', () => {
      const r = judge({ feats: { combo: 20, gold: 399, res: 3, duos: 1, slots: 7 } });
      assert.deepEqual(r.fresh.sort(), ['c_combo', 'c_full', 'c_res']);
      assert.equal(r.store.best.c_hoard, 399);
      const again = judge({ feats: { combo: 3, gold: 400, res: 1, duos: 2, slots: 2 } }, r.store);
      assert.deepEqual(again.fresh.sort(), ['c_duo', 'c_hoard']);
      assert.equal(again.store.best.c_combo, 20, '低的不覆盖高的');
      // 记录取整局最高：真玩家身上的装备也能算
      const [p] = fresh(1);
      p.combo = 12; p.gold = 333;
      const feats = sampleFeats(blankFeats(), [p]);
      assert.equal(feats.combo, 12);
      assert.equal(feats.gold, 333);
      assert.equal(feats.slots, V5.SLOTS.filter(slot => p.rack.equip[slot]).length);
      p.combo = 0;
      sampleFeats(feats, [p], true);
      assert.equal(feats.combo, 12, '挨打断了连钩，纪录还在');
    });

    test('累计：一章两王、六王看图鉴里打倒过的 Boss；深井看井深通关；今日矿脉看通关', () => {
      const ids = Object.keys(World.BOSSES);
      const first = ids.filter(id => World.BOSSES[id].chapter === 0);
      assert.equal(first.length, 2);
      let r = judge({ codex: { beaten: { [first[0]]: 1, [ids.find(id => World.BOSSES[id].chapter === 1)]: 1 } } });
      assert.equal(r.store.best.c_kings2, 1);
      r = judge({ codex: { beaten: { [first[0]]: 1, [first[1]]: 1 } } }, r.store);
      assert.ok(r.fresh.includes('c_kings2'));
      r = judge({ codex: { beaten: Object.fromEntries(ids.map(id => [id, 1])) } }, r.store);
      assert.ok(r.fresh.includes('c_kings6'));
      r = judge({ report: report({ result: 'lost', deepLevel: 3 }) });
      assert.ok(!r.fresh.includes('c_deep'));
      r = judge({ report: report({ result: 'won', deepLevel: 3, daily: '2026-12-10' }) });
      assert.ok(r.fresh.includes('c_deep') && r.fresh.includes('c_daily'));
    });

    test('完成过的不会再弹；坏掉的进度值跳过', () => {
      const store = emptyChallenges();
      store.done.c_combo = 5;
      const r = judge({ feats: { ...blankFeats(), combo: 40 } }, store);
      assert.ok(!r.fresh.includes('c_combo'));
      assert.equal(r.store.done.c_combo, 5, '完成时间不变');
      assert.equal(r.store.best.c_combo, 40);
      const bad = judge({ report: { ...report(), kills: NaN, miners: null } });
      assert.equal(bad.store.best.c_kills, undefined);
    });

    test('戴徽章：进采矿区时兑现一次，各戴各的；今日矿脉不戴', () => {
      const [a, b] = fresh(2);
      const gold = [a.gold, b.gold];
      const oil = b.maxOil;
      a.badge = 'c_ledger'; b.badge = 'c_hammer';
      applyBadges();
      assert.equal(a.gold, gold[0] + 30);
      assert.equal(b.maxOil, oil + 5);
      assert.ok(chapter.notice.includes('旧账本') && chapter.notice.includes('撑木'), chapter.notice);
      applyBadges();
      assert.equal(a.gold, gold[0] + 30, '再开地图不重复给');
      const [c] = fresh(1);
      chapter.daily = '2026-12-10';
      c.badge = 'c_ledger';
      const before = c.gold;
      applyBadges();
      assert.equal(c.gold, before);
      // 走 openRouteMap 也会兑现
      const [d] = fresh(1, 31);
      d.badge = 'c_kings6';
      const g = d.gold;
      openRouteMap();
      assert.equal(d.gold, g + 40);
      assert.equal(chapter.phase, 'map');
    });

    test('20 枚徽章的效果都落到实处', () => {
      const check = {
        c_scout: () => chapter.route.filter(n => n.type === 'mystery').every(n => n.peeked),
        c_keeper: () => chapter.supplies.cs_1 === 1,
        c_drill: () => chapter.nextExtraTnt === 2,
        c_fast: () => chapter.nextRoomOilFree === true && chapter.nextTimeBonus === 15,
        c_frugal: p => p.rack.shopOff === 20,
        c_elite: p => p.deck.filter(card => card.up).length === 1,
        c_kills: p => p.rack.talent.earned === 1 && p.rack.talent.unspent === 1,
        c_combo: p => p.rack.bonusRerolls.stage === 0 && p.rack.bonusRerolls.n === 1,
        c_full: p => p.deck.length === 5,
        c_res: () => chapter.nextExtraGold === 2,
        c_duo: () => chapter.supplies.cs_2 === 1,
        c_hoard: p => p.deck.length === 7,
        c_curious: () => chapter.supplies.cs_5 === 1,
        c_light: p => p.rack.freeRemove === true,
        c_kings2: () => chapter.bossWeak.pct === 10,
        c_deep: (p, before) => p.maxOil === before.maxOil + 3,
        c_daily: () => chapter.supplies.cs_3 === 1,
      };
      for (const c of CHALLENGES) {
        const [p] = fresh(1, 900 + c.badge.icon);
        p.rack.talent.earned = 0; p.rack.talent.unspent = 0;
        assert.equal(p.deck.length, 6, '起手 6 张');
        const before = { maxOil: p.maxOil, gold: p.gold };
        p.badge = c.id;
        applyBadges();
        if (check[c.id]) assert.ok(check[c.id](p, before), c.id + ' ' + c.badge.text);
      }
      // 护身符：有诅咒先烧诅咒，不加灯油
      const [p] = fresh(1, 55);
      const level = DEEP_RULES.findIndex(rule => rule.curse) + 1;
      assert.ok(level > 0, '有一档井深加诅咒');
      chapter.deepLevel = level;
      p.badge = 'c_deep';
      const oil = p.maxOil;
      openRouteMap();
      const curses = p.deck.filter(card => CARDS[card.id].type === 'curse').length;
      assert.equal(curses, deepCurses(level).length - 1, '烧掉一张井深诅咒');
      assert.equal(p.maxOil, oil);
      assert.ok(chapter.notice.includes('护身符烧掉了'), chapter.notice);
    });

    test('幸运绳结：这一章多一次免费重摇；空背篓：第一家商店删牌免费，第二家照常', () => {
      const [p] = fresh(1);
      p.rack.rewardRerolls = { stage: 0, n: 1 };
      const paid = rerollPrice(p);
      assert.ok(paid > 0, '第二次本来要钱');
      p.rack.bonusRerolls = { stage: 0, n: 1 };
      assert.equal(rerollPrice(p), 0);
      p.rack.rewardRerolls = { stage: 0, n: 2 };
      assert.equal(rerollPrice(p), paid, '送的用完照常涨价');
      chapter.stage = 1;
      p.rack.rewardRerolls = { stage: 1, n: 1 };
      assert.ok(rerollPrice(p) > 0, '只管第 1 章');
      chapter.stage = 0;

      p.rack.freeRemove = true;
      p.gold = 0;
      chapter.phase = 'room';
      chapter.current = { id: 'shop-a', type: 'shop', depth: 2 };
      openShop();
      assert.equal(chapter.shop[0].remove, 0);
      assert.equal(chapter.shop[0].freeRemove, true);
      assert.equal(p.rack.freeRemove, false, '用掉就没了');
      const n = p.deck.length;
      const index = p.deck.findIndex(card => canRemoveCard(p, card));
      shopAction(p, 'remove-' + index);
      assert.equal(p.deck.length, n - 1, '没钱也能删');
      assert.ok(chapter.notice.includes('免费'), chapter.notice);
      chapter.current = { id: 'shop-b', type: 'shop', depth: 5 };
      openShop();
      assert.ok(chapter.shop[0].remove > 0);
      assert.equal(chapter.shop[0].freeRemove, undefined);
    });

    test('联机：开局前报徽章，服务器只认真有的那枚；开局后改不了', () => {
      const [p] = fresh(2);
      chapter.phase = 'setup';
      configureMiner(p, 'badge', 'c_drill');
      assert.equal(p.badge, 'c_drill');
      configureMiner(p, 'badge', 'nope');
      assert.equal(p.badge, null);
      configureMiner(p, 'badge', 'c_daily');
      configureMiner(p, 'badge', 'none');
      assert.equal(p.badge, null);
      configureMiner(p, 'badge', 'c_daily');
      chapter.phase = 'map';
      configureMiner(p, 'badge', 'c_fast');
      assert.equal(p.badge, 'c_daily');
      // 徽章跟着教程房来回搬
      const back = JSON.parse(exportTutorialPlayer(p.slot));
      assert.equal(back.badge, 'c_daily');
    });

    test('图鉴挑战页：完成数、灰掉的徽章、进度条和最好成绩', () => {
      const store = emptyChallenges();
      store.done.c_ledger = 1000;
      store.done.c_kings6 = 2000;
      store.best.c_kills = 140;
      store.best.c_fast = 2700;
      const html = codexChallengeTab(store);
      assert.ok(html.includes('完成 <b>2/20</b>'));
      assert.equal((html.match(/codex-challenge is-done/g) ?? []).length, 2);
      assert.equal((html.match(/badge-icon is-dim/g) ?? []).length, 18);
      assert.ok(html.includes('140/200 只'));
      assert.ok(html.includes('width:70%'));
      assert.ok(html.includes('最快 45:00（要 40:00 以内）'));
      assert.ok(html.includes('井深 0/3'));
      assert.ok(html.includes('矿工出师 <small>1/5</small>'));
      assert.equal(CODEX_TABS.filter(([id]) => id === 'challenges').length, 1);
      assert.deepEqual(badgeChoices(store), [null, 'c_ledger', 'c_kings6']);
    });

    test('本局纪录跟着本机存档走', () => {
      fresh(1);
      chapter.startedAt = 1;
      runFeats().combo = 9;
      const saved = packRunSave();
      assert.equal(saved.chapter.feats.combo, 9);
    });

    results;
  `,
].join('\n;\n'), { filename: 'challenge-check' });

const context = createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, console });
const results = game.runInContext(context);
const outside = [
  ['徽章图一格 16×16，一共 20 格', () => assert.deepEqual(sheetSize, [16 * 20, 16])],
  ['样式：选人界面的徽章条、木牌和图鉴里的图标都有', () => {
    for (const rule of ['.crew5-badge {', '.crew5-badge-card {', '.badge-icon {', '.badge-icon.is-dim', '.unlock-toast-gear i.badge-icon', '.codex-challenge {']) assert.ok(css.includes(rule), rule);
  }],
];
for (const [name, fn] of outside) {
  try { fn(); results.push([name, null, '']); } catch (error) { results.push([name, error.stack]); }
}
let failed = 0;
for (const [name, error, note] of results) {
  if (error) { failed++; console.log('✗ ' + name + '\n' + error); } else console.log('✓ ' + name + note);
}
console.log(failed ? `${failed} 项没过` : `challenge-check 全过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
