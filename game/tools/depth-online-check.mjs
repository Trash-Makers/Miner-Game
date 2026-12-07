// 联机井深：两个真的 WebSocket 客户端。只有房主报的井深算数，队友报的被服务器挡掉；
// 下井后改不了；进采矿区时每人牌组里多出对应的诅咒牌。
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

// 和 team-route-online-check 一样：开局直接把三段教程算作走完，省得驱动每人的教程房
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.depth-online-' + randomUUID() + '.mjs', import.meta.url);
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
  host.send({ type: 'create', count: 2, seed: 71 });
  const { code } = await host.until('joined', 'create room');
  const guest = await connect(origin);
  guest.send({ type: 'join', code });
  await guest.until('joined', 'join room');
  await state(host, 'room full', packet => packet.shared.players.every(Boolean));
  assert.equal(chapterOf(await state(host, 'setup', packet => chapterOf(packet).phase === 'setup')).deepLevel, 0);

  guest.send({ type: 'crew', kind: 'depth', id: '6' });
  host.send({ type: 'crew', kind: 'tutorial', id: 'skip' });
  await state(host, 'tutorial flag echoed', packet => packet.shared.state.slots[0].player.skipTutorial === true);
  assert.equal(chapterOf(await state(host, 'after guest depth', () => true)).deepLevel, 0, '队友报的井深不算');
  console.log('Guest cannot set depth: OK');

  host.send({ type: 'crew', kind: 'depth', id: '9' });
  const picked = await state(guest, 'guest sees host depth', packet => chapterOf(packet).deepLevel === 9);
  assert.equal(chapterOf(picked).phase, 'setup');
  console.log('Host depth 9 reaches the guest: OK');

  host.send({ type: 'action', id: 'start-run' });
  const map = await state(host, 'reached the map', packet => chapterOf(packet).phase === 'map');
  assert.equal(chapterOf(map).deepLevel, 9);
  for (const slot of [0, 1]) {
    const deck = map.shared.state.slots[slot].player.deck.map(card => card.id);
    assert.ok(deck.includes('x_rust') && deck.includes('x_leak'), 'P' + (slot + 1) + ' 牌组里有两张诅咒：' + deck.join(','));
  }
  console.log('Both decks got the depth curses on reaching the map: OK');
  host.send({ type: 'crew', kind: 'depth', id: '2' });
  guest.send({ type: 'vote', action: 'cast', id: 'r0l0' });
  const later = await state(host, 'later tick', packet => packet !== map);
  assert.equal(chapterOf(later).deepLevel, 9, '下井后改不了');
  console.log('Depth locked after the run starts: OK');
  console.log('depth-online-check: all OK');
} finally {
  for (const ws of sockets) ws.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await unlink(fixture);
}
