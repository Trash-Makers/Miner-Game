// 联机徽章：两个真的 WebSocket 客户端各报自己戴哪枚；服务器只认真有的徽章，进采矿区时各兑现各的，下井后改不了。
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

// 和 team-route-online-check 一样：开局直接把三段教程算作走完，省得驱动每人的教程房
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.challenge-online-' + randomUUID() + '.mjs', import.meta.url);
const start = "if (id === 'start-run' && full) startRun();";
assert.ok(source.includes(start));
await writeFile(fixture, source.replace(start, `if (id === 'start-run' && full) {
  startRun();
  for (let i = 0; i < 3; i++) {
    completeNode('fixture: tutorial cleared');
    for (const player of getOccupiedPlayers()) claimReward(player, 'skip');
    returnToMap();
  }
}`), { flag: 'wx' });

const sockets = [];
let server;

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
    send(message) {
      ws.send(JSON.stringify({ ...message, scope: latest.get('state')?.shared.state.scope }));
    },
    until(type, description, predicate = () => true, timeout = 5000) {
      const last = latest.get(type);
      if (last && predicate(last)) return Promise.resolve(last);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { inbox.off(type, receive); reject(new Error('Timed out: ' + description)); }, timeout);
        function receive(packet) {
          if (!predicate(packet)) return;
          clearTimeout(timer);
          inbox.off(type, receive);
          resolve(packet);
        }
        inbox.on(type, receive);
      });
    },
  };
}

const chapterOf = packet => packet.shared.state.chapter;
const state = (client, description, predicate) => client.until('state', description, predicate);

try {
  const { startMinerServer } = await import(fixture.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const host = await connect(origin);
  host.send({ type: 'create', count: 2, seed: 83 });
  const { code } = await host.until('joined', 'create room');
  const guest = await connect(origin);
  guest.send({ type: 'join', code });
  await guest.until('joined', 'join room');
  await state(host, 'room full', packet => packet.shared.players.every(Boolean));
  await state(host, 'setup', packet => chapterOf(packet).phase === 'setup');

  guest.send({ type: 'crew', kind: 'badge', id: 'not-a-badge' });
  host.send({ type: 'crew', kind: 'badge', id: 'c_ledger' });
  await state(guest, 'host badge echoed', packet => packet.shared.state.slots[0].player.badge === 'c_ledger');
  const before = await state(host, 'after bad badge', () => true);
  assert.equal(before.shared.state.slots[1].player.badge ?? null, null, '没有这枚徽章就不戴');
  guest.send({ type: 'crew', kind: 'badge', id: 'c_keeper' });
  const both = await state(host, 'guest badge echoed', packet => packet.shared.state.slots[1].player.badge === 'c_keeper');
  const gold = both.shared.state.slots.map(slot => slot.player?.gold);
  console.log('Each seat reports its own badge, unknown ids ignored: OK');

  host.send({ type: 'action', id: 'start-run' });
  const map = await state(host, 'reached the map', packet => chapterOf(packet).phase === 'map');
  const chapter = chapterOf(map);
  assert.equal(chapter.badgesApplied, true);
  assert.equal(chapter.supplies.cs_1, 1, '炉心的备用油壶进了团队背包');
  assert.ok(chapter.notice.includes('旧账本') && chapter.notice.includes('备用油壶'), chapter.notice);
  const skipGold = map.shared.state.slots[1].player.gold - gold[1];
  assert.equal(map.shared.state.slots[0].player.gold - gold[0], skipGold + 30, '房主多 30 金');
  console.log('Badges pay out once on reaching the map: OK');

  host.send({ type: 'crew', kind: 'badge', id: 'c_kings6' });
  guest.send({ type: 'vote', action: 'cast', id: 'r0l0' });
  const later = await state(host, 'later tick', packet => packet !== map);
  assert.equal(later.shared.state.slots[0].player.badge, 'c_ledger', '下井后改不了');
  console.log('Badge locked after the run starts: OK');
  console.log('challenge-online-check: all OK');
} finally {
  for (const ws of sockets) ws.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await unlink(fixture);
}
