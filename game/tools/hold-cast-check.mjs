// 按住出钩连发：出钩键（键盘 / 触屏「出钩」）或鼠标左键还按着，钩子一收回就再出；空钩恢复期间不按（钩爪不抖）；
// 松开、暂停（cancelLocalKeys）就停。最后在联机服务器的同一份游戏代码上走一遍
// pointer（hold）/ pointer-up / key / release 消息。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const ARENA = String.raw`
  function emptyArena(players = 1) {
    initGame(players);
    for (const p of getOccupiedPlayers()) configureMiner(p, 'character', 'ledger');
    startRun();
    startTrainingRound(1); // 不坐升降机
    ores.length = 0; monsters.length = 0; terrain.length = 0;
    encounter.trainingSpawns = []; encounter.total = 999; encounter.nextSlagAt = 1e9;
    for (const p of getOccupiedPlayers()) p.oil = p.maxOil = 1e6;
    return getOccupiedPlayers();
  }
  // 数 seconds 秒里出了几次钩、按出钩却被挡回去（钩爪抖）几次
  function watch(p, seconds) {
    let casts = 0, denied = 0, had = Boolean(p.hook), lastDenied = p.castDeniedAt;
    for (let i = 0; i < seconds * 60; i++) {
      update(1 / 60);
      if (p.hook && !had) casts++;
      if (p.castDeniedAt !== lastDenied) { denied++; lastDenied = p.castDeniedAt; }
      had = Boolean(p.hook);
    }
    return { casts, denied };
  }
`;
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main, ARENA,
  String.raw`
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }

    test('按一下：只出一次钩', () => {
      const [p] = emptyArena();
      keysHeld.add('KeyW'); pressMiner(p, 'KeyW'); keysHeld.delete('KeyW');
      assert.ok(p.hook);
      const r = watch(p, 6);
      assert.equal(r.casts, 0, JSON.stringify(r));
    });

    test('按住 W：收回就再出，空钩恢复期间不抖', () => {
      const [p] = emptyArena();
      keysHeld.add('KeyW'); pressMiner(p, 'KeyW');
      const r = watch(p, 6);
      keysHeld.delete('KeyW');
      assert.ok(r.casts >= 3, JSON.stringify(r));
      assert.equal(r.denied, 0, '恢复期间不该一直按：' + JSON.stringify(r));
      return ' 6 秒连发 ' + (r.casts + 1) + ' 次';
    });

    test('松开就停', () => {
      const [p] = emptyArena();
      keysHeld.add('KeyW'); pressMiner(p, 'KeyW');
      watch(p, 2);
      keysHeld.delete('KeyW');
      while (p.hook) update(1 / 60);
      assert.equal(watch(p, 4).casts, 0);
    });

    test('鼠标左键按住（castHold）也连发；暂停清掉', () => {
      const [p] = emptyArena();
      castHook(p); p.castHold = true;
      assert.ok(watch(p, 6).casts >= 3);
      cancelLocalKeys();
      assert.equal(p.castHold, false);
      while (p.hook) update(1 / 60);
      assert.equal(watch(p, 4).casts, 0);
    });

    test('同屏两人：只连发按住的那个', () => {
      const [a, b] = emptyArena(2);
      const key = b.keys.cast[0];
      keysHeld.add(key); pressMiner(b, key);
      let aCast = false;
      const rb = watch(b, 6);
      keysHeld.delete(key);
      aCast = Boolean(a.hook);
      assert.ok(rb.casts >= 3, JSON.stringify(rb));
      assert.equal(aCast, false, '没按的那个不动');
    });

    test('castHold 不进存档、不跟着搬去教程房', () => {
      initGame(1, false, 7);
      startRun();
      const [p] = getOccupiedPlayers();
      p.castHold = true;
      assert.equal('castHold' in packRunSave().players[p.slot], false);
      assert.ok(TUTORIAL_SEAT_FIELDS.includes('castHold'));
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

const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const hook = '  initGame: startGame, command,\n';
assert.ok(source.includes(hook));
const fixture = new URL('../.hold-cast-' + randomUUID() + '.mjs', import.meta.url);
await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
try {
  const { createMinerGame } = await import(fixture.href);
  const room = createMinerGame(2, 6161);
  room.__eval(ARENA + `
    startRun();
    startTrainingRound(1);
    ores.length = 0; monsters.length = 0; terrain.length = 0;
    encounter.trainingSpawns = []; encounter.total = 999; encounter.nextSlagAt = 1e9;
    for (const p of getOccupiedPlayers()) p.oil = p.maxOil = 1e6;
  `);
  const [a, b] = room.seats();
  const held = slot => room.__eval(`slots[${slot}].player.castHold ?? false`);
  const send = (slot, message) => room.command(slot, slot === a, true, { scope: room.scene(), ...message });
  const casts = (slot, seconds) => room.__eval(`(() => { const p = slots[${slot}].player; let n = 0, had = Boolean(p.hook);
    for (let i = 0; i < ${seconds} * 60; i++) { tick(1 / 60); if (p.hook && !had) n++; had = Boolean(p.hook); } return n; })()`);
  room.__eval('globalThis.tick = dt => update(dt);');
  send(a, { type: 'pointer', button: 0, x: 400, y: 500, hold: true });
  assert.equal(held(a), true);
  assert.ok(casts(a, 6) >= 3, '左键按住连发');
  send(a, { type: 'pointer-up', scope: 'stale' });
  assert.equal(held(a), false, '松开不看场景');
  send(b, { type: 'pointer', button: 0, x: 400, y: 500 });
  assert.equal(held(b), false, '触屏点一下（不带 hold）不连发');
  send(b, { type: 'pointer', button: 0, x: 400, y: 500, hold: true });
  room.release(b);
  assert.equal(held(b), false, '掉线 / 暂停 release 清掉');
  send(b, { type: 'key', code: 'KeyW', down: true });
  room.__eval(`while (slots[${b}].player.hook) update(1 / 60);`);
  assert.ok(casts(b, 4) >= 2, '联机按住 W 连发');
  send(b, { type: 'key', code: 'KeyW', down: false });
  room.__eval(`while (slots[${b}].player.hook) update(1 / 60);`);
  assert.equal(casts(b, 3), 0, '松开 W 停');
  console.log('联机：pointer hold / pointer-up / key / release 都照规则走: OK');
} catch (error) {
  console.log('联机：连发消息: FAIL\n' + error.stack);
  failed = true;
} finally {
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('hold-cast-check: all OK');
