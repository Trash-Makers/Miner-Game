// 无尽下潜：打穿第 3 章后在出井结算页点「继续下潜」，从第 1 章的地形再绕一圈；怪按第 3 章的强度再每圈加码。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）；最后一项起一个真服务器房间，房主发 dive-on。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const ui = read('ui-v5/miner-ui-v5.js');
const gameUi = read('ui-v5/miner-game-ui.js');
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
    const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
    // 开一局、跳过教程，停在第 1 章的地图上
    function fresh(players = 1, seed = 4242) {
      initGame(players, false, seed);
      startRun();
      chapter.phase = 'map';
      chapter.current = null;
      return getOccupiedPlayers();
    }
    // 摆成「刚打倒第 3 章 Boss、奖励领完」：结算页上能点继续下潜
    function wonFinal(loop = 0) {
      chapter.loop = loop;
      chapter.stage = STAGES.length - 1;
      chapter.route = generateRoute(routeSeed(), chapter.stage);
      const boss = chapter.route.find(n => n.type === 'boss');
      chapter.history.push({ id: 'r0l1', type: 'growth', stage: 0 }, { id: boss.id, type: 'boss', stage: chapter.stage, ...(loop ? { loop } : {}) });
      chapter.current = boss;
      chapter.personalRewards = {};
      chapter.phase = 'won';
      return boss;
    }
    function bossHpIn(stage, loop, players = 1) {
      fresh(players, 9100 + stage);
      chapter.loop = loop;
      chapter.stage = stage;
      chapter.route = generateRoute(routeSeed(), stage);
      chapter.current = chapter.route.find(n => n.type === 'boss');
      chapter.phase = 'combat';
      startEncounter('boss');
      const boss = monsters.find(m => m.rank === 'boss');
      return { hp: boss.maxHp, id: boss.worldBoss };
    }

    test('第 0 圈（正常三章）什么都不变：倍率全是 1，种子、章号、金币和原来一样', () => {
      fresh();
      for (const stage of [0, 1, 2]) {
        chapter.stage = stage;
        for (const key of ['monsterHp', 'bossHp', 'monsterDmg', 'bossDmg', 'monsterSpeed', 'shop']) assert.equal(endlessMod(key), 1, key);
        assert.equal(legKey(), stage);
        assert.equal(legIndex(), stage);
        assert.equal(tierStage(), stage);
        assert.equal(routeSeed(), chapter.runSeed);
        assert.equal(stageGoldPct(), STAGES[stage].goldPct);
        assert.equal(stageGold(100), STAGES[stage].goldPct);
      }
      assert.equal(chapter.loop, 0, '新开局从第 0 圈起');
    });

    test('只有通关（phase won、奖励领完）才能继续下潜；教程房、普通结算、团灭都不行', () => {
      fresh();
      chapter.phase = 'report';
      diveOn();
      assert.equal(chapter.loop, 0);
      chapter.phase = 'lost';
      diveOn();
      assert.equal(chapter.loop, 0);
      wonFinal();
      chapter.personalRewards = { 0: { items: ['x'] } };
      assert.equal(canDiveOn(), false, '还有人没领奖');
      chapter.personalRewards = {};
      assert.equal(canDiveOn(), true);
    });

    test('继续下潜：第 1 圈从第 1 章起，新路线、灯油回满、倒下的人站起来、事件可以再遇到', () => {
      const [p] = fresh();
      const before = generateRoute(chapter.runSeed, 0).map(n => n.type + (n.growthMode ?? '')).join(',');
      wonFinal();
      chapter.seenEvents = ['rookie_relic', 'ember_rift'];
      p.oil = 3; p.downed = true;
      showOverlay('出井', 'x');
      diveOn();
      assert.equal(chapter.loop, 1);
      assert.equal(chapter.stage, 0);
      assert.equal(chapter.phase, 'map');
      assert.equal(chapter.current, null);
      assert.equal(p.oil, p.maxOil);
      assert.equal(p.downed, false);
      assert.deepEqual(chapter.seenEvents, []);
      assert.equal(overlayMessage, null, '结算页收起');
      assert.match(chapter.notice, /第 1 圈/);
      assert.notEqual(routeSeed(), chapter.runSeed);
      const after = chapter.route.map(n => n.type + (n.growthMode ?? '')).join(',');
      assert.notEqual(after, before, '和第 0 圈第 1 章的路线不一样');
      assert.ok(availableNodes().length > 0, '能选第一层的房间');
      return ' · 第 1 圈第 1 章 ' + chapter.route.length + ' 间';
    });

    test('走过的房间按圈分开：第 0 圈打过的 r0l1 在第 1 圈还能进，打完记上 loop', () => {
      fresh();
      wonFinal();
      diveOn();
      assert.equal(nodeWasCleared('r0l1'), false);
      assert.deepEqual(chapterPath(), []);
      const node = availableNodes().map(id => chapter.route.find(n => n.id === id)).find(n => n.type === 'growth');
      assert.ok(node, '第一层有发育房');
      chapter.current = node;
      chapter.phase = 'combat';
      startEncounter('growth', node.growthMode || 'mine');
      completeNode('清场。');
      const entry = chapter.history.at(-1);
      assert.equal(entry.loop, 1);
      assert.equal(entry.stage, 0);
      assert.equal(nodeWasCleared(node.id), true);
      assert.deepEqual(chapterPath(), [node.id]);
      const steps = runRouteReport();
      assert.equal(steps.at(-1).s, 3, '战报路线里记成第 1 圈第 1 章（3）');
      assert.equal(legTitle(3), '无尽第 1 圈 · 第 1 章 · ' + STAGES[0].name);
      assert.equal(legTitle(1), '第 2 章 · ' + STAGES[1].name);
    });

    test('倍率：血量补到第 3 章（^0.8），伤害补一半（开方），再每往下一章血量 +12%、伤害 +5%，速度最多 +20%', () => {
      fresh(2);
      assert.deepEqual([endlessStep(0, 1), endlessStep(2, 1), endlessStep(0, 2)], [1, 3, 4]);
      chapter.loop = 1;
      chapter.stage = 0;
      assert.ok(near(endlessMod('monsterHp'), (World.HP_UNIT[2][2] / World.HP_UNIT[0][2]) ** 0.8 * 1.12));
      assert.ok(near(endlessMod('bossHp'), (World.BOSS_HP[2][2] / World.BOSS_HP[0][2]) ** 0.8 * 1.12));
      assert.ok(near(endlessMod('monsterDmg'), Math.sqrt(World.DMG_UNIT[2][2] / World.DMG_UNIT[0][2]) * 1.05));
      assert.ok(near(endlessMod('bossDmg'), Math.sqrt(World.DMG_UNIT[2][2] / World.DMG_UNIT[0][2] * World.ROOM_SCALE.boss.dmg(2) / World.ROOM_SCALE.boss.dmg(0)) * 1.05));
      assert.ok(near(endlessMod('monsterSpeed'), STAGES[2].speed / STAGES[0].speed * 1.02));
      assert.equal(endlessMod('shop'), 1, '商店价格跟金币一起涨，不另加');
      assert.ok(endlessMod('monsterHp') > 2.5, '第 1 章的怪比原来硬得多');
      chapter.stage = 2;
      assert.ok(near(endlessMod('monsterHp'), 1.36), '第 3 章不用补，只剩往下 3 章的涨幅');
      assert.ok(near(endlessMod('bossDmg'), 1.15));
      chapter.loop = 9;
      assert.ok(near(endlessMod('monsterSpeed'), 1.2), '速度封顶');
      // 井深叠在无尽上面
      chapter.loop = 1; chapter.deepLevel = 1;
      assert.ok(near(deepMod('monsterHp'), 1.1 * 1.36));
      chapter.deepLevel = 0;
      // 金币、奖励档、矿的伤害都按第 3 章
      chapter.stage = 0;
      assert.equal(stageGoldPct(), 170);
      assert.equal(stageGold(100), 170);
      assert.equal(tierStage(), 2);
      assert.equal(oreChapterScale(), V5.oreScale(2));
      assert.equal(fxChapterScale(), V5.fxScale(2));
      chapter.loop = 2;
      assert.equal(stageGoldPct(), 200);
      // 结算页上的说明写清这一圈从多少涨到多少
      assert.equal(endlessRuleText(1), '怪物按第 3 章的强度再加码，血量 +12%→+36%、伤害 +5%→+15%，金币 +10%→+30%（一章比一章高）');
    });

    test('Boss 房：第 1 圈第 1 章的 Boss 血量 = 第 0 圈 × (第 3 章/第 1 章)^0.8 × 1.12', () => {
      const a = bossHpIn(0, 0, 1);
      const b = bossHpIn(0, 1, 1);
      assert.equal(b.id, a.id, '同一个种子同一位 Boss');
      const expect = World.bossHp(b.id, 1) * (World.BOSS_HP[2][1] / World.BOSS_HP[0][1]) ** 0.8 * 1.12;
      assert.ok(Math.abs(b.hp - Math.round(expect)) <= 1, b.hp + ' vs ' + expect);
      assert.ok(b.hp > a.hp * 2.5, '比第 0 圈硬得多');
      return ' · ' + a.id + ' ' + a.hp + ' → ' + b.hp + ' HP';
    });

    test('清剿房的怪：第 1 圈血量和伤害按倍率放大', () => {
      fresh(1, 5150);
      wonFinal();
      diveOn();
      const node = chapter.route.find(n => n.type === 'growth' && n.growthMode === 'hunt') ?? chapter.route.find(n => n.type === 'growth');
      chapter.current = node;
      chapter.phase = 'combat';
      startEncounter('growth', node.growthMode);
      for (let i = 0; i < 60 * 12 && !monsters.some(m => m.alive && m.rank !== 'boss'); i++) update(1 / 60);
      const m = monsters.find(m => m.alive && m.worldKind);
      assert.ok(m, '刷出了怪');
      const room = encounter.world;
      const stats = World.monsterStats(m.worldKind, { chapter: room.chapter, players: room.players, room: room.room, depth: room.depth, elite: m.rank === 'elite', champion: m.champion });
      const expect = Math.round(stats.hp * endlessMod('monsterHp') * (m.rank !== 'normal' ? deepMod('eliteHp') / endlessMod('eliteHp') : 1));
      assert.equal(room.chapter, 0, '地形和怪还是第 1 章的');
      assert.ok(Math.abs(m.maxHp - expect) <= 1, m.maxHp + ' vs ' + expect);
      assert.ok(near(m.attackDamage, stats.dmg * endlessMod('monsterDmg') * (m.rank !== 'normal' ? deepMod('eliteDmg') : 1), 1e-6));
      return ' · ' + m.worldKind + ' ' + stats.hp + ' → ' + m.maxHp + ' HP';
    });

    test('种子和「本章用过」的记号带圈数：重摇次数、Boss 少血、商店种子不和第 0 圈混', () => {
      const [p] = fresh();
      p.rack.rewardRerolls = { stage: 0, n: 3 };
      chapter.bossWeak = { stage: 0, pct: 20 };
      assert.equal(rerollUsed(p), 3);
      wonFinal();
      diveOn();
      assert.equal(legKey(), 'L1:0');
      assert.equal(rerollUsed(p), 0, '第 1 圈第 1 章重摇次数从 0 算');
      const boss = bossHpIn(0, 1);
      assert.ok(boss.hp > 0);
      // bossHpIn 新开了一局；在新局里摆一个第 0 圈的 Boss 少血记号，进第 1 圈的 Boss 房不该用掉
      fresh();
      chapter.bossWeak = { stage: 0, pct: 20 };
      chapter.loop = 1;
      chapter.route = generateRoute(routeSeed(), 0);
      chapter.current = chapter.route.find(n => n.type === 'boss');
      chapter.phase = 'combat';
      startEncounter('boss');
      const b = monsters.find(m => m.rank === 'boss');
      assert.equal(b.hp, b.maxHp, '第 0 圈的少血不带到第 1 圈');
      assert.deepEqual(chapter.bossWeak, { stage: 0, pct: 20 });
    });

    test('第 1 圈打倒第 3 章 Boss 又是出井（won），还能接着下第 2 圈；倒下就结束', () => {
      fresh();
      wonFinal();
      diveOn();
      chapter.stage = 2;
      chapter.route = generateRoute(routeSeed(), 2);
      const boss = chapter.route.find(n => n.type === 'boss');
      chapter.current = boss;
      chapter.phase = 'combat';
      startEncounter('boss');
      completeNode('Boss 倒下了。');
      assert.equal(chapter.phase, 'won');
      // 每人把奖励领完（能跳就跳，不能跳就拿第一件）
      for (const p of getOccupiedPlayers()) {
        for (let i = 0; i < 6 && chapter.personalRewards[p.slot]; i++) {
          const offer = chapter.personalRewards[p.slot];
          claimReward(p, offer.canSkip ? 'skip' : offer.items[0] ?? offer.cards[0]);
        }
      }
      assert.deepEqual(chapter.personalRewards, {}, '奖励领完');
      assert.equal(canDiveOn(), true);
      diveOn();
      assert.equal(chapter.loop, 2);
      assert.equal(chapter.stage, 0);
      chapter.current = chapter.route.find(n => availableNodes().includes(n.id));
      chapter.phase = 'combat';
      startEncounter(chapter.current.type === 'growth' ? 'growth' : chapter.current.type, chapter.current.growthMode);
      failChapter('灯油耗尽');
      assert.equal(chapter.phase, 'lost');
      assert.equal(canDiveOn(), false);
    });

    test('战报：无尽不另记一局，补在通关那份上；比无尽最深纪录', () => {
      fresh();
      wonFinal();
      const won = buildRunReport(5000);
      assert.equal(won.result, 'won');
      assert.equal(won.key, runKey());
      const store = emptyCodex();
      addRunReport(store, won);
      diveOn();
      chapter.stage = 1;
      chapter.phase = 'lost';
      chapter.notice = '灯油耗尽';
      recordDive(store);
      assert.equal(store.runs.length, 1, '还是一局');
      assert.equal(store.totals.runs, 1);
      assert.equal(store.totals.won, 1);
      assert.deepEqual({ loop: store.runs[0].dive.loop, stage: store.runs[0].dive.stage, cleared: store.runs[0].dive.cleared }, { loop: 1, stage: 2, cleared: false });
      assert.equal(store.runs[0].dive.reason, '灯油耗尽');
      assert.equal(store.totals.dive, 12);
      assert.equal(lastRunRecord.star, true);
      assert.match(lastRunRecord.text, /无尽第 1 圈 · 第 2 章/);
      // 再来一次打得更浅：不破纪录
      chapter.stage = 0;
      recordDive(store);
      assert.equal(store.totals.dive, 12);
      assert.equal(lastRunRecord.star, false);
      // 第 1 圈打穿 > 第 1 圈死在第 3 章
      assert.ok(diveScore({ loop: 1, stage: 3, cleared: true }) > diveScore({ loop: 1, stage: 3 }));
      assert.ok(diveScore({ loop: 2, stage: 1 }) > diveScore({ loop: 1, stage: 3, cleared: true }));
      assert.deepEqual(diveOfScore(14), { loop: 1, stage: 3, cleared: true });
      assert.equal(diveText(diveOfScore(14)), '无尽第 1 圈打穿');
      // 图鉴战报行写着下潜到哪
      const html = codexRunsTab(store);
      assert.match(html, /通关三章 · 无尽第 1 圈 · 第 1 章/);
      assert.match(html, /下潜最深 无尽第 1 圈 · 第 2 章/);
    });

    test('存档带着圈数：继续木牌写「无尽第 N 圈」，读回来还在第 N 圈', () => {
      fresh();
      wonFinal();
      diveOn();
      const save = packRunSave(1000);
      assert.equal(save.chapter.loop, 1);
      const info = runSaveSummary(save);
      assert.match(info.where, /^无尽第 1 圈 · 第 1 章/);
      const json = JSON.parse(JSON.stringify(save));
      initGame(1, false, 1);
      assert.equal(chapter.loop, 0);
      chapter = { ...json.chapter, vote: null, startedAt: Date.now() };
      assert.equal(endlessLoop(), 1);
      assert.equal(routeSeed(), json.chapter.loop ? World.hashSeed(json.chapter.runSeed >>> 0, 'loop', 1) >>> 0 : 0);
    });

    for (const [name, error, detail] of results) console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
    results.some(([, error]) => error);
  `,
].join('\n'));

let failed = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, console }));

// 画面：出井结算页多一个「继续下潜」按钮（D 键），路线图和结算页写「无尽第 N 圈」
try {
  assert.match(ui, /ui5-dive-btn/);
  assert.match(ui, /e\.key === 'd' \|\| e\.key === 'D'/);
  assert.match(gameUi, /onDive: \(\) => action\('dive-on', diveOn\)/);
  assert.match(gameUi, /无尽第 \$\{endlessLoop\(\)\} 圈 · 第 \$\{chapter.stage \+ 1\} 章<br>/);
  assert.match(css, /\.ui5-dive-btn \{/);
  console.log('画面：结算页按钮、路线图标题、样式: OK');
} catch (error) {
  console.log('画面: FAIL\n' + error.stack);
  failed = true;
}

// 联机：服务器房间里只认房主的 dive-on
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const hook = '  initGame: startGame, command,\n';
assert.ok(source.includes(hook));
const fixture = new URL('../.endless-' + randomUUID() + '.mjs', import.meta.url);
await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
try {
  const { createMinerGame } = await import(fixture.href);
  const room = createMinerGame(2, 6262);
  room.__eval(`
    startRun();
    chapter.stage = STAGES.length - 1;
    chapter.current = chapter.route.find(n => n.type === 'boss');
    chapter.history.push({ id: chapter.current.id, type: 'boss', stage: chapter.stage });
    chapter.personalRewards = {};
    chapter.phase = 'won';
    finishVictory();
  `);
  assert.equal(room.snapshot().overlay?.title, '出井');
  const [host, guest] = room.seats();
  room.command(guest, false, true, { type: 'action', id: 'dive-on', scope: room.scene() });
  assert.equal(room.snapshot().chapter.loop, 0, '队友点不动');
  const before = room.scene();
  room.command(host, true, true, { type: 'action', id: 'dive-on', scope: before });
  const snap = JSON.parse(JSON.stringify(room.snapshot()));
  assert.equal(snap.chapter.loop, 1);
  assert.equal(snap.chapter.stage, 0);
  assert.equal(snap.chapter.phase, 'map');
  assert.equal(snap.overlay, null, '大家的结算页一起收起');
  assert.notEqual(room.scene(), before);
  assert.match(room.scene(), /:1:0:/, '场景号带着圈数');
  console.log('联机：只认房主的继续下潜，快照带圈数、结算页收起: OK');
} catch (error) {
  console.log('联机：继续下潜: FAIL\n' + error.stack);
  failed = true;
} finally {
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('endless-check: all OK');
