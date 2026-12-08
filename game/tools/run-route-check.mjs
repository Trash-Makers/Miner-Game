// 战报点开一局：战报里记下走过的房间（按章、教程并成一格、最后没打完的那间标 end），
// 每人在哪间房拿到哪件装备（gearTrail），最后的牌组；展开后的 HTML 按章画出路线、装备挂在拿到它的房间下面。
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
    // 一张路线上从第 0 层一路往下走到 Boss 的一条路
    function pathOf(route) {
      const path = [route.find(n => n.depth === 0)];
      while (path.at(-1).next.length) path.push(route.find(n => n.id === path.at(-1).next[0]));
      return path;
    }
    // 打完一间房：进房、清场
    function clear(node) {
      chapter.current = node;
      chapter.phase = node.type === 'shop' || node.type === 'camp' || node.type === 'shrine' || node.type === 'event' ? 'room' : 'combat';
      if (chapter.phase === 'combat') startEncounter(node.type, node.growthMode ?? 'mine');
      completeNode('清场');
    }
    const passives = Object.keys(V4.GEAR).filter(id => V4.GEAR[id].kind === 'P' && !V4.GEAR[id].unlock);

    // 单人：跳过教程（展台道具算在教程那格）→ 第 1 章前三间房，第二间拿一件装备 → 第四间里倒下
    function soloRun() {
      initGame(1, false, 4242);
      const [p] = getOccupiedPlayers();
      p.skipTutorial = true;
      startRun();
      const path = pathOf(chapter.route);
      clear(path[0]);
      clear(path[1]);
      giveItem(p, passives[0]);
      clear(path[2]);
      chapter.current = path[3];
      chapter.phase = 'lost';
      return { p, path, report: buildRunReport(1000) };
    }

    test('开局清空 gearTrail；战报只收装备（教程展台的小道具不算）', () => {
      const { p, report } = soloRun();
      assert.ok(Array.isArray(p.gearTrail));
      const tutorialGear = p.gearTrail.filter(([, room]) => String(room).startsWith('training-'));
      const m = report.miners[0];
      assert.equal(m.trail.length, p.gearTrail.filter(([, , id]) => V4.GEAR[V5.baseOf(id)]).length);
      return ' 教程里拿到 ' + tutorialGear.length + ' 件';
    });

    test('路线：教程一格 + 打完的三间 + 倒下的那间（标 end）', () => {
      const { path, report } = soloRun();
      const route = report.route;
      assert.equal(route[0].t, 'training');
      assert.equal(route.filter(step => step.t === 'training').length, 1, '教程三段并成一格');
      assert.deepEqual(route.slice(1).map(step => step.id), path.slice(0, 4).map(n => n.id));
      assert.deepEqual(route.slice(1).map(step => step.d), [0, 1, 2, 3], '每格记了第几层');
      assert.equal(route.at(-1).end, 1);
      assert.ok(route.slice(0, -1).every(step => !step.end));
      for (const [i, node] of path.slice(0, 3).entries()) {
        if (node.lean) assert.equal(route[i + 1].l, node.lean, '装备偏向跟着走');
        if (node.growthMode) assert.equal(route[i + 1].g, node.growthMode);
      }
    });

    test('第二间房拿到的装备记在那间房', () => {
      const { path, report } = soloRun();
      const pick = report.miners[0].trail.find(([, , id]) => id === passives[0]);
      assert.deepEqual(pick, [0, path[1].id, passives[0]]);
    });

    test('牌组：每张牌的名字（升级的带 +）', () => {
      const { p, report } = soloRun();
      assert.equal(report.miners[0].cards.length, p.deck.length);
      p.deck[0].up = true;
      assert.ok(buildRunReport(1).miners[0].cards[0].endsWith('+'));
    });

    test('展开的 HTML：按章、装备挂在拿到的房间下面、倒下标出来', () => {
      const { path, report } = soloRun();
      const html = codexRunDetail(report);
      assert.equal((html.match(/class="codex-route-stage"/g) ?? []).length, 1);
      assert.ok(html.includes('第 1 章 · ' + STAGES[0].name));
      assert.equal((html.match(/class="codex-step[ "]/g) ?? []).length, report.route.length);
      assert.equal((html.match(/<em>倒下<\/em>/g) ?? []).length, 1);
      const steps = html.split('<li class="codex-step').slice(1);
      assert.ok(steps[2].includes('alt="' + gearName(passives[0]) + '"'), '第二间房那格挂着那件装备');
      assert.ok(!steps[1].includes('alt="' + gearName(passives[0]) + '"'));
      assert.ok(html.includes('牌组 ' + report.miners[0].cards.length + ' 张'));
      assert.ok(!html.includes('undefined') && !html.includes('NaN'), html.match(/.{40}(undefined|NaN).{20}/)?.[0]);
    });

    test('跨章：第 2 章的房间另起一段；通关那格标「通关」', () => {
      initGame(1, false, 777);
      const [p] = getOccupiedPlayers();
      p.skipTutorial = true;
      startRun();
      for (let stage = 0; stage < STAGES.length; stage++) {
        if (stage) { chapter.stage = stage; chapter.route = generateRoute(chapter.runSeed, stage); }
        const path = pathOf(chapter.route);
        for (const node of [path[0], path.at(-1)]) clear(node);
        giveItem(p, passives[stage + 1]);
      }
      chapter.phase = 'won';
      const report = buildRunReport(2000);
      assert.equal(report.route.filter(step => step.t === 'boss').length, 3);
      assert.ok(report.route.every(step => !step.end), '通关没有没打完的房间');
      const html = codexRunDetail(report);
      assert.equal((html.match(/class="codex-route-stage"/g) ?? []).length, 3);
      assert.equal((html.match(/<em>通关<\/em>/g) ?? []).length, 1);
      // 第 3 章的 Boss 是路线图上写的那位（每章两位里按种子挑一位）
      const lastBoss = chapter.route.find(n => n.type === 'boss').preview.archetype;
      assert.ok(html.includes(World.BOSSES[lastBoss].name), lastBoss);
      assert.deepEqual(report.route.filter(step => step.t === 'boss').map(step => step.b).at(-1), lastBoss);
      assert.deepEqual(report.miners[0].trail.filter(([, room]) => room === 'boss').map(([stage]) => stage), [0, 1, 2]);
    });

    test('每种房间的图标都是 ui-v5/kit 里有的那几张', () => {
      const icons = ['skull', 'card', 'mine', 'hunt', 'timed', 'escort', 'elite', 'camp', 'shop', 'shrine', 'reliquary', 'mystery'];
      const steps = [{ t: 'training' }, ...Object.keys(ROOM_NAMES).map(t => ({ t })), ...Object.keys(GROWTH_MODES).map(g => ({ t: 'growth', g }))];
      for (const step of steps) {
        const name = codexStepIcon(step).match(/ico-(.+)\.png$/)?.[1];
        assert.ok(icons.includes(name), step.t + (step.g ? '/' + step.g : '') + ' → ' + name);
        assert.ok(!/undefined|NaN/.test(codexStepName({ s: 0, ...step })), JSON.stringify(step));
      }
    });

    test('同屏两人：各人装备带各自颜色', () => {
      initGame(2, false, 99);
      const [a, b] = getOccupiedPlayers();
      for (const p of [a, b]) p.skipTutorial = true;
      startRun();
      const path = pathOf(chapter.route);
      clear(path[0]);
      giveItem(a, passives[0]);
      giveItem(b, passives[1]);
      chapter.current = path[1];
      chapter.phase = 'lost';
      const report = buildRunReport(3000);
      assert.equal(report.miners.length, 2);
      assert.equal(report.miners[0].color, a.color);
      const html = codexRunDetail(report);
      assert.ok(html.includes('--who:' + a.color) && html.includes('--who:' + b.color));
    });

    test('旧战报（没有 route）不出「看路线」按钮；新战报有', () => {
      const store = emptyCodex();
      const { report } = soloRun();
      addRunReport(store, { ...report, route: undefined, at: 1 });
      addRunReport(store, { ...report, at: 2 });
      const html = codexRunsTab(store);
      assert.equal((html.match(/data-codex-run=/g) ?? []).length, 1);
      assert.ok(html.includes('data-codex-run="2"'));
      codexView.run = 2;
      assert.ok(codexRunsTab(store).includes('codex-run-detail'));
      codexView.run = null;
    });

    test('gearTrail 跟着存档走', () => {
      const { p } = soloRun();
      chapter.phase = 'map';
      const save = packRunSave();
      assert.deepEqual(save.players[p.slot].gearTrail, p.gearTrail);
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
console.log('run-route-check: all OK');
