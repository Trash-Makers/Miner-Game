// 存档：本机的一局每回到地图（或打完一间在领奖励）就存一次，主菜单「继续上一局」接着玩。
// 在 node:vm 里跑游戏原文件：打几间房，存档 → JSON → 装回来，再存一次要一模一样；
// 继续后进同一间房，房间和直接进的一样；记了「进的是哪一间」就直接进那间；领奖励时存的能接着领。
// 服务器和模拟器不读写本地存档。主菜单木牌和刷新后继续由 Playwright 检查。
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
    const AT = 1796700000000;
    const roundTrip = save => JSON.parse(JSON.stringify(save));
    const packed = () => JSON.stringify({ ...packRunSave(AT), elapsed: 0 });
    const claimAll = () => {
      for (let guard = 0; guard < 8 && Object.keys(chapter.personalRewards ?? {}).length; guard++) {
        for (const p of getOccupiedPlayers()) {
          const reward = chapter.personalRewards?.[p.slot];
          if (!reward) continue;
          for (const id of [reward.items[0] ?? reward.cards[0] ?? 'skip', reward.nextItems?.[0]].filter(Boolean)) claimReward(p, id);
        }
      }
    };
    // 不真打：进房间直接算打完，领第一样奖励，回地图
    const clearNode = node => {
      enterNode(node);
      if (chapter.phase === 'room' && chapter.current.type === 'growth') roomAction('growth-' + chapter.current.growthMode);
      if (chapter.phase === 'room' && chapter.current.type === 'shop') {
        const p = getOccupiedPlayers()[0];
        p.gold += 200;
        const index = chapter.shop[p.slot].gear.findIndex(g => g.price <= p.gold);
        if (index >= 0) shopAction(p, 'buy-gear-' + index);
      }
      completeNode('save-check');
      claimAll();
      returnToMap();
    };
    const start = (seed, players = 1) => {
      initGame(players, false, seed);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      if (players > 1) {
        startRun();
        for (let i = 0; chapter.phase !== 'map' && i < 3; i++) { completeNode('fixture'); claimAll(); returnToMap(); }
      } else {
        startRun();
        claimAll();
        returnToMap();
      }
      assert.equal(chapter.phase, 'map');
    };
    const nextNode = () => chapter.route.find(node => availableNodes().includes(node.id));
    const advance = rooms => { for (let i = 0; i < rooms; i++) clearNode(nextNode()); };
    // 只比较这间房自己的东西（不打仗的房间里，上一间留在场上的矿不算）
    const roomSignature = () => JSON.stringify({
      phase: chapter.phase, current: chapter.current?.id, type: chapter.current?.type, event: chapter.current?.eventId ?? null,
      ores: chapter.phase === 'combat' ? ores.map(o => [o.type?.name ?? o.kind, Math.round(o.x), Math.round(o.y)]) : null,
      monsters: chapter.phase === 'combat' ? monsters.map(m => [m.kind, m.rank, m.maxHp]) : null,
      shop: chapter.shop?.[getOccupiedPlayers()[0].slot]?.gear?.map(g => [g.id, g.price]) ?? null,
      oil: getOccupiedPlayers().map(p => p.oil), gold: getOccupiedPlayers().map(p => p.gold),
    });
    const badValues = (value, path = '', out = []) => {
      if (typeof value === 'number' && !Number.isFinite(value)) out.push(path + '=' + value);
      else if (typeof value === 'function' || value instanceof Map || value instanceof Set) out.push(path + ' 是 ' + (value?.constructor?.name ?? typeof value));
      else if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) badValues(inner, path + '.' + key, out);
      return out;
    };

    test('服务器和模拟器不存档', () => {
      initGame(1, false, 1);
      assert.equal(saveAllowed(), false);
      assert.equal(readRunSave(), null);
    });

    test('打几间房后存的东西都能原样写成 JSON', () => {
      start(31);
      advance(3);
      const bad = badValues(packRunSave(AT));
      assert.deepEqual(bad, [], bad.join(', '));
      const save = packRunSave(AT);
      assert.equal(save.v, SAVE_VERSION);
      assert.equal(save.count, 1);
      assert.equal(save.chapter.vote, null);
      assert.ok(!('startedAt' in save.chapter));
      return ' ' + (JSON.stringify(save).length / 1024).toFixed(1) + ' KB';
    });

    test('存档 → JSON → 装回来，再存一次一模一样（单人和 3 人同屏）', () => {
      for (const [seed, players] of [[32, 1], [33, 3]]) {
        start(seed, players);
        advance(4);
        const p = getOccupiedPlayers()[0];
        p.gold += 23;
        const before = packed();
        const nodes = availableNodes().join(',');
        const mods = JSON.stringify(getOccupiedPlayers().map(q => [q.mods, q.maxOil, q.hookProfile]));
        initGame(2, false, 99); // 换成别的局，确认是靠存档装回来的
        assert.equal(restoreRunSave(roundTrip(JSON.parse(before))), true);
        assert.equal(chapter.phase, 'map');
        assert.equal(packed(), before, players + ' 人');
        assert.equal(availableNodes().join(','), nodes);
        assert.equal(JSON.stringify(getOccupiedPlayers().map(q => [q.mods, q.maxOil, q.hookProfile])), mods, '属性重新算出来一样');
      }
    });

    test('用时接着算，不算关掉的那段', () => {
      start(34);
      chapter.startedAt = Date.now() - 300000;
      const save = roundTrip(packRunSave(Date.now()));
      save.at -= 86400000; // 一天前存的
      restoreRunSave(save);
      const secs = Math.round((Date.now() - chapter.startedAt) / 1000);
      assert.ok(Math.abs(secs - 300) <= 2, secs);
    });

    test('继续以后进同一间，房间、商店、扣的灯油都和直接进一样', () => {
      const checked = new Set();
      for (const seed of [35, 135]) {
        start(seed);
        for (let depth = 0; depth < 5; depth++) {
          const save = roundTrip(packRunSave(AT));
          for (const node of chapter.route.filter(n => availableNodes().includes(n.id))) {
            restoreRunSave(roundTrip(save));
            enterNode(chapter.route.find(n => n.id === node.id));
            if (chapter.phase === 'room' && chapter.current.type === 'growth') roomAction('growth-' + chapter.current.growthMode);
            const direct = roomSignature();
            initGame(1, false, 7);
            restoreRunSave(roundTrip(save));
            enterNode(chapter.route.find(n => n.id === node.id));
            if (chapter.phase === 'room' && chapter.current.type === 'growth') roomAction('growth-' + chapter.current.growthMode);
            assert.equal(roomSignature(), direct, seed + ' ' + node.id + ' ' + node.type);
            checked.add(chapter.current.type);
          }
          restoreRunSave(roundTrip(save));
          advance(1);
        }
      }
      return ' ' + [...checked].join('/');
    });

    test('记了进哪一间：继续时直接进那间，不能换路', () => {
      start(36);
      advance(1);
      const save = roundTrip(packRunSave(AT));
      const target = chapter.route.filter(n => availableNodes().includes(n.id)).at(-1);
      enterNode(target);
      const direct = roomSignature();
      restoreRunSave({ ...roundTrip(save), enter: target.id });
      assert.notEqual(chapter.phase, 'map');
      assert.equal(chapter.current.id, target.id);
      assert.equal(roomSignature(), direct);
      restoreRunSave({ ...roundTrip(save), enter: 'nope' });
      assert.equal(chapter.phase, 'map', '对不上的房间就停在地图');
    });

    test('打完一间在领奖励时存的，装回来接着领，领完回地图', () => {
      start(37);
      advance(1);
      const node = chapter.route.find(n => availableNodes().includes(n.id) && ['growth', 'elite'].includes(n.type)) ?? nextNode();
      enterNode(node);
      if (chapter.phase === 'room' && node.type === 'growth') roomAction('growth-' + chapter.current.growthMode);
      completeNode('save-check');
      assert.equal(chapter.phase, 'report');
      const pending = Object.keys(chapter.personalRewards).length;
      const save = roundTrip(packRunSave(AT));
      assert.equal(save.chapter.phase, 'report');
      initGame(1, false, 8);
      restoreRunSave(save);
      assert.equal(chapter.phase, 'report');
      assert.equal(Object.keys(chapter.personalRewards).length, pending);
      claimAll();
      returnToMap();
      assert.equal(chapter.phase, 'map');
      assert.ok(nodeWasCleared(node.id));
      return ' 待领 ' + pending + ' 份';
    });

    test('主菜单那行字', () => {
      start(38);
      advance(2);
      const save = roundTrip(packRunSave(new Date(2026, 11, 7, 21, 5).getTime()));
      const info = runSaveSummary(save);
      assert.equal(info.when, '12-07 21:05');
      assert.match(info.where, /^第 1 章 · 走过 2 间$/);
      assert.equal(info.who, CHARACTERS[getOccupiedPlayers()[0].character].name);
      const door = chapter.route.find(n => availableNodes().includes(n.id));
      assert.match(runSaveSummary({ ...save, enter: door.id }).where, /停在「.+」门口$/);
      assert.equal(runSaveSummary(null), null);
      return ' ' + info.who + ' · ' + runSaveSummary({ ...save, enter: door.id }).where;
    });

    test('同屏 4 人：每人的角色、牌组、装备回到各自坑位，键位和颜色按坑位重新给', () => {
      start(41, 4);
      const team = getOccupiedPlayers();
      const picks = Object.keys(CHARACTERS);
      team.forEach((p, i) => { p.character = picks[i % picks.length]; p.gold += i * 7; });
      advance(2);
      const before = getOccupiedPlayers().map(p => JSON.stringify([p.slot, p.character, p.gold, p.deck.map(c => c.id), p.equipment]));
      const save = roundTrip(packRunSave(AT));
      assert.equal(save.count, 4);
      for (const data of Object.values(save.players)) for (const key of ['keys', 'color', 'keysLabel', 'rescueKey']) assert.ok(!(key in data), key + ' 不存');
      initGame(1, false, 5);
      assert.equal(restoreRunSave(save), true);
      assert.equal(currentPlayerCount, 4);
      const after = getOccupiedPlayers();
      assert.deepEqual(after.map(p => JSON.stringify([p.slot, p.character, p.gold, p.deck.map(c => c.id), p.equipment])), before);
      for (const p of after) {
        assert.deepEqual(p.keys, MINER_CONTROLS[p.slot].keys, p.id + ' 键位');
        assert.equal(p.color, MINER_CONTROLS[p.slot].color);
        assert.equal(p.rescueKey, MINER_CONTROLS[p.slot].rescueKey);
      }
    });

    test('开新局前的提醒：写出上一局是谁、到哪；人数不一样再加一行', () => {
      start(42, 3);
      advance(1);
      const save = roundTrip(packRunSave(AT));
      assert.equal(newRunSaveWarning(null, 2), null);
      const same = newRunSaveWarning(save, 3);
      assert.ok(same.title.includes('上一局的存档'));
      assert.ok(same.lines[0].includes('3 人同屏'));
      assert.ok(same.lines.at(-1).includes('清掉'));
      assert.ok(!same.lines.some(line => line.includes('人数不一样')));
      const other = newRunSaveWarning(save, 1);
      assert.ok(other.lines.some(line => line === '人数不一样：上一局 3 人同屏，这次单人。'), other.lines.join(' / '));
      assert.ok(newRunSaveWarning({ ...save, count: 1, players: { 0: save.players[0] } }, 2).lines.some(line => line === '人数不一样：上一局单人，这次 2 人同屏。'));
      assert.ok(localSaveNoteText(save).includes('3 人同屏 · 第 1 章'));
      assert.equal(localSaveNoteText(null), '');
      return ' ' + other.lines.join(' / ').replace(/<[^>]+>/g, '');
    });

    test('继续同屏多人：木牌写每人的坑位、角色、键位（单人不弹）', () => {
      start(43, 2);
      advance(1);
      const save = roundTrip(packRunSave(AT));
      const html = continueToastHtml(save);
      assert.equal((html.match(/class="seat"/g) ?? []).length, 2);
      const [a, b] = getOccupiedPlayers();
      assert.ok(html.includes('P1 ' + CHARACTERS[a.character].name + ' · WASD'));
      assert.ok(html.includes('P2 ' + CHARACTERS[b.character].name + ' · 方向键'));
      assert.ok(html.includes('--who:' + MINER_CONTROLS[0].color) && html.includes('--who:' + MINER_CONTROLS[1].color));
      assert.ok(!/undefined|NaN/.test(html));
      start(44, 1);
      assert.equal(continueToastHtml(roundTrip(packRunSave(AT))), '');
    });

    test('模拟器里点灯下井不弹框，直接开局', () => {
      initGame(2, false, 45);
      requestStartRun(null);
      assert.notEqual(chapter.phase, 'setup');
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, Date }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('save-check: all OK');
