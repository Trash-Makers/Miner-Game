// 教程只在第一次强制：走过一次以后可以跳过，跳过的人直接拿三段教程的奖励（金币、第三段展台道具、第一次选牌）。
// 前半在 node:vm 里跑游戏原文件（和联机服务器一样，不画画面）；后半用真的 WebSocket 客户端连服务器，看联机各人各跳。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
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
    const ids = () => chapter.history.map(entry => entry.id).join(',');
    // 三段教程奖励合计：每个角色都是 4 + 6 + 8 金
    const lessonGold = character => TUTORIALS[character].reduce((sum, lesson) => sum + lesson.reward.gold, 0);

    test('第一次（没勾跳过）：照旧下第一段教程', () => {
      initGame(1, false, 5);
      startRun();
      assert.equal(chapter.phase, 'combat');
      assert.equal(chapter.current.id, 'training-0');
      assert.equal(chapter.history.length, 0);
    });

    for (const character of Object.keys(CHARACTERS)) {
      test('单人跳过 · ' + character, () => {
        initGame(1, false, 9);
        const p = getOccupiedPlayers()[0];
        configureMiner(p, 'character', character);
        configureMiner(p, 'tutorial', 'skip');
        assert.equal(p.skipTutorial, true);
        const gold = p.gold;
        const deck = p.deck.length;
        startRun();
        const item = TUTORIALS[character].find(lesson => lesson.pedestal).pedestal;
        assert.equal(chapter.phase, 'report', 'Skipping lands on the reward screen');
        assert.equal(nodeName(chapter.current), '跳过教程');
        assert.equal(p.gold - gold, lessonGold(character), 'All three lessons pay out');
        assert.ok(p.equipment.includes(item) && p.rack.owned.includes(item), 'The third lesson\'s pedestal item is owned');
        const offer = chapter.personalRewards[p.slot];
        assert.ok(offer && offer.cards.length === 3 && offer.canSkip, 'The first card pick is offered');
        claimReward(p, offer.cards[0]);
        assert.equal(p.deck.length, deck + 1);
        assert.equal(p.deck.at(-1).id, offer.cards[0]);
        returnToMap();
        assert.equal(chapter.phase, 'map');
        assert.equal(ids(), 'training-0,training-1,training-2');
        assert.equal(chapter.current, null);
        assert.equal(p.oil, p.maxOil);
        return ' +' + lessonGold(character) + ' 金 · ' + item;
      });
    }

    test('跳过后放弃选牌也照常去采矿区', () => {
      initGame(1, false, 12);
      const p = getOccupiedPlayers()[0];
      p.skipTutorial = true;
      startRun();
      const gold = p.gold;
      claimReward(p, 'skip');
      assert.equal(p.gold - gold, stageGold(TUNING.cardRewardSkipGold));
      returnToMap();
      assert.equal(chapter.phase, 'map');
    });

    test('勾上又取消：照旧下教程', () => {
      initGame(1, false, 13);
      const p = getOccupiedPlayers()[0];
      configureMiner(p, 'tutorial', 'skip');
      configureMiner(p, 'tutorial', 'play');
      startRun();
      assert.equal(chapter.current.id, 'training-0');
    });

    test('联机主房间（多人）：有人勾了跳过也先进第一段，交给各自的教程房', () => {
      initGame(2, false, 21);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      startRun();
      assert.equal(chapter.current.id, 'training-0');
      assert.equal(tutorialReady(), true);
    });

    test('联机教程房：勾了跳过的人直接领奖励，选完牌就去井底会合', () => {
      initGame(1, false, 42, { soloSlot: 2 });
      const p = getOccupiedPlayers()[0];
      p.skipTutorial = true;
      startTutorialSeat();
      assert.equal(chapter.phase, 'report');
      claimReward(p, chapter.personalRewards[p.slot].cards[1]);
      returnToMap();
      assert.equal(chapter.phase, 'trained');
      assert.equal(tutorialProgress().finished, true);
    });

    test('联机教程房：没勾的人照旧走教程', () => {
      initGame(1, false, 43, { soloSlot: 1 });
      startTutorialSeat();
      assert.equal(chapter.current.id, 'training-0');
    });

    test('只有选人阶段能改', () => {
      initGame(1, false, 44);
      const p = getOccupiedPlayers()[0];
      startRun();
      configureMiner(p, 'tutorial', 'skip');
      assert.notEqual(p.skipTutorial, true);
    });

    results;
  `,
].join('\n'));

let failed = false;
const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}

// ---- 联机两人：客人勾了跳过，房主没勾 ----
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.tutorial-skip-online-' + randomUUID() + '.mjs', import.meta.url);
const guide = "  if (message.type === 'guide') {";
assert.equal(source.split(guide).length, 2);
await writeFile(fixture, source.replace(guide, `  if (message.type === 'test-clear') {
    if (chapter.phase === 'combat' && chapter.current?.training != null) {
      completeNode('fixture: round cleared');
      for (const player of getOccupiedPlayers()) claimReward(player, 'skip');
      returnToMap();
    }
    return;
  }
${guide}`), { flag: 'wx' });

let server;
const sockets = [];
const state = packet => packet.shared.state;
const chapter = packet => state(packet).chapter;

async function connect(origin) {
  const ws = new WebSocket(origin.replace('http', 'ws') + '/multiplayer');
  sockets.push(ws);
  const inbox = new EventEmitter();
  const latest = new Map();
  ws.on('message', data => {
    const packet = JSON.parse(data);
    latest.set(packet.type, packet);
    inbox.emit(packet.type, packet);
  });
  await once(ws, 'open');
  return {
    latest: () => latest.get('state'),
    send(message, scope = latest.get('state')?.shared.state.scope) {
      ws.send(JSON.stringify({ ...message, scope }));
    },
    until(type, description, predicate = () => true, timeout = 6000) {
      const last = latest.get(type);
      if (last && predicate(last)) return Promise.resolve(last);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { inbox.off(type, receive); reject(new Error('Timed out: ' + description)); }, timeout);
        const receive = packet => {
          if (!predicate(packet)) return;
          clearTimeout(timer);
          inbox.off(type, receive);
          resolve(packet);
        };
        inbox.on(type, receive);
      });
    },
  };
}
const until = (client, description, predicate, timeout) => client.until('state', description, predicate, timeout);

try {
  const { startMinerServer } = await import(fixture.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const host = await connect(origin);
  host.send({ type: 'create', count: 2, seed: 88 });
  const { code } = await host.until('joined', 'create room');
  const guest = await connect(origin);
  guest.send({ type: 'join', code });
  await guest.until('joined', 'join room');
  await until(host, 'room full', packet => packet.shared.players.every(Boolean));

  guest.send({ type: 'crew', kind: 'tutorial', id: 'skip' });
  const picked = await until(host, 'guest choice reaches everyone', packet => state(packet).slots[1].player.skipTutorial === true);
  assert.notEqual(state(picked).slots[0].player.skipTutorial, true);
  const before = state(picked).slots[1].player;
  host.send({ type: 'action', id: 'start-run' });

  const offer = await until(guest, 'guest gets the skip reward', packet => chapter(packet).phase === 'report' && packet.own.reward);
  assert.equal(chapter(offer).current.skipped, true);
  assert.equal(offer.own.reward.cards.length, 3);
  const hostRoom = await until(host, 'host is in their own first lesson', packet => chapter(packet).current?.id === 'training-0');
  assert.deepEqual(state(hostRoom).slots.flatMap((pit, slot) => pit.player ? [slot] : []), [0]);
  const card = offer.own.reward.cards[0];
  guest.send({ type: 'reward', id: card });
  await until(guest, 'guest claimed the card', packet => !packet.own.reward);
  guest.send({ type: 'action', id: 'return-map' });
  const muster = await until(guest, 'guest waits at the muster', packet => chapter(packet).phase === 'muster');
  assert.equal(chapter(muster).muster[1].done, true);
  assert.equal(chapter(muster).muster[0].done, false);
  console.log('Online: the guest skips in their own tutorial room while the host keeps learning: OK');

  for (let round = 0; round < 3; round++) {
    await until(host, 'host in lesson ' + round, packet => chapter(packet).current?.id === 'training-' + round);
    host.send({ type: 'test-clear' });
  }
  const merged = await until(guest, 'team merges onto the route map', packet => chapter(packet).phase === 'map');
  const after = state(merged).slots[1].player;
  assert.equal(after.gold - before.gold, 18, 'The guest carries the three lessons\' gold');
  const item = MinerBuildV3.TUTORIALS[after.character].find(lesson => lesson.pedestal).pedestal;
  assert.ok(after.equipment.includes(item) && !before.equipment.includes(item), 'The guest owns the third lesson\'s pedestal item');
  assert.equal(after.deck.length, before.deck.length + 1);
  assert.equal(after.deck.at(-1).id, card);
  assert.deepEqual(chapter(merged).history.map(entry => entry.id), ['training-0', 'training-1', 'training-2']);
  console.log('Online: merge carries the skipped miner\'s gold, item and card: OK');
} catch (error) {
  failed = true;
  console.log('Online skip: FAIL\n' + error.stack);
} finally {
  for (const ws of sockets) ws.terminate();
  server?.close();
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('TUTORIAL SKIP CHECK ALL OK');
