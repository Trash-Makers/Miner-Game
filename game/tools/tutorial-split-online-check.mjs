// 联机开局教程各走各的：真的 WebSocket 客户端连服务器。
// 夹具只多两条测试指令：test-clear 直接过掉当前这段教程，test-gold 给自己加一笔钱（看合流时带没带回来）。
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.tutorial-split-online-' + randomUUID() + '.mjs', import.meta.url);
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
  if (message.type === 'test-gold') {
    p.gold += 1000 * (slot + 1);
    stateRevision++;
    return;
  }
${guide}`), { flag: 'wx' });

let server;
const sockets = [];
const state = packet => packet.shared.state;
const chapter = packet => state(packet).chapter;
const seated = packet => state(packet).slots.flatMap((pit, slot) => pit.player ? [slot] : []);
const lifted = packet => chapter(packet).phase === 'combat' && !(state(packet).encounter?.liftRemaining > 0);

async function connect(origin) {
  const ws = new WebSocket(origin.replace('http', 'ws') + '/multiplayer');
  sockets.push(ws);
  const inbox = new EventEmitter();
  const latest = new Map();
  ws.on('message', data => {
    const packet = JSON.parse(data);
    latest.set(packet.type, packet);
    inbox.emit(packet.type === 'error' ? 'server-error' : packet.type, packet);
  });
  await once(ws, 'open');
  return {
    latest: () => latest.get('state'),
    close: () => ws.close(),
    send(message, scope = latest.get('state')?.shared.state.scope) {
      ws.send(JSON.stringify({ ...message, scope }));
    },
    until(type, description, predicate = () => true, timeout = 6000) {
      const last = latest.get(type);
      if (last && predicate(last)) return Promise.resolve(last);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error('Timed out: ' + description)), timeout);
        const receive = packet => { if (predicate(packet)) finish(null, packet); };
        const closed = () => finish(new Error('Socket closed: ' + description));
        function finish(error, packet) {
          clearTimeout(timer);
          inbox.off(type, receive);
          ws.off('close', closed);
          if (error) reject(error);
          else resolve(packet);
        }
        inbox.on(type, receive);
        ws.once('close', closed);
      });
    },
  };
}
const until = (client, description, predicate, timeout) => client.until('state', description, predicate, timeout);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function openRoom(origin, count, seed) {
  const clients = [await connect(origin)];
  clients[0].send({ type: 'create', count, seed });
  const { code } = await clients[0].until('joined', 'create room');
  const tokens = [(await clients[0].until('joined', 'host token')).token];
  for (let slot = 1; slot < count; slot++) {
    const client = await connect(origin);
    client.send({ type: 'join', code });
    const joined = await client.until('joined', 'join room');
    assert.equal(joined.slot, slot);
    tokens.push(joined.token);
    clients.push(client);
  }
  await until(clients[0], 'room full', packet => packet.shared.players.every(Boolean));
  return { code, clients, tokens };
}

async function clearRound(client, slot, round) {
  await until(client, `P${slot + 1} in tutorial round ${round}`, packet => chapter(packet).current?.id === 'training-' + round);
  client.send({ type: 'test-clear' });
}

try {
  const { startMinerServer } = await import(fixture.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  // ---- 两人：各进各的教程房 ----
  const { code, clients: [host, guest], tokens } = await openRoom(origin, 2, 66);
  host.send({ type: 'action', id: 'start-run' });
  const hostRoom = await until(host, 'host enters own tutorial', lifted);
  const guestRoom = await until(guest, 'guest enters own tutorial', lifted);
  for (const [packet, slot] of [[hostRoom, 0], [guestRoom, 1]]) {
    assert.equal(chapter(packet).current.id, 'training-0');
    assert.equal(state(packet).currentPlayerCount, 1, 'A tutorial room holds one miner');
    assert.deepEqual(seated(packet), [slot], 'Each seat sees only itself');
    assert.equal(packet.shared.leader, slot, 'Each miner leads their own tutorial');
    assert.ok(state(packet).encounter.training[slot], 'The lane belongs to the seat');
  }
  assert.ok(Math.abs(state(hostRoom).slots[0].x - state(guestRoom).slots[1].x) < 1, 'Both stand in the middle of their own pit');
  console.log('Start: each seat gets its own one-miner tutorial room: OK');

  // ---- 一个人在听铜哨说话，只停他自己的房间 ----
  guest.send({ type: 'guide', hold: true });
  await wait(120);
  const guestStill = state(guest.latest()).combatTime;
  const hostBefore = state(host.latest()).combatTime;
  await wait(600);
  assert.equal(state(guest.latest()).combatTime, guestStill, 'The listening miner\'s room is paused');
  assert.ok(state(host.latest()).combatTime > hostBefore + 0.3, 'The other room keeps running');
  guest.send({ type: 'guide', hold: false });
  await until(guest, 'guest room resumes', packet => state(packet).combatTime > guestStill + 0.2);
  console.log('Guide talk pauses only the listener\'s own room: OK');

  // ---- 房主先走完：主房间显示井底集合，队友还在第一段 ----
  host.send({ type: 'test-gold' });
  for (let round = 0; round < 3; round++) await clearRound(host, 0, round);
  const muster = await until(host, 'host waits at the muster', packet => chapter(packet).phase === 'muster');
  assert.equal(chapter(muster).muster[0].done, true);
  assert.equal(chapter(muster).muster[1].done, false);
  assert.equal(chapter(muster).muster[1].round, 0);
  assert.equal(state(muster).currentPlayerCount, 2);
  assert.equal(chapter(guest.latest()).current.id, 'training-0', 'The guest is untouched by the host finishing');
  assert.ok(state(muster).slots[0].player.gold >= 1000, 'Host gold came back from the tutorial room');
  await clearRound(guest, 1, 0);
  await until(host, 'muster shows guest progress', packet => chapter(packet).muster?.[1].round === 1);
  console.log('First finisher waits at the muster and sees the other\'s progress: OK');

  // ---- 刷新页面：回到自己的教程房、同一段 ----
  guest.close();
  await until(host, 'guest shown offline', packet => !packet.shared.players[1]);
  const back = await connect(origin);
  back.send({ type: 'resume', code, token: tokens[1] });
  await back.until('joined', 'guest resumes');
  const resumed = await until(back, 'guest back in own tutorial', packet => chapter(packet).current?.id === 'training-1');
  assert.deepEqual(seated(resumed), [1]);
  console.log('Reconnect returns to the same tutorial round: OK');

  // ---- 第二人走完：合流，一起去采矿区 ----
  back.send({ type: 'test-gold' });
  await clearRound(back, 1, 1);
  await clearRound(back, 1, 2);
  const merged = await until(host, 'team merges onto the route map', packet => chapter(packet).phase === 'map');
  const mergedGuest = await until(back, 'guest sees the route map', packet => chapter(packet).phase === 'map');
  for (const packet of [merged, mergedGuest]) {
    assert.equal(state(packet).currentPlayerCount, 2);
    assert.deepEqual(seated(packet), [0, 1]);
    assert.deepEqual(chapter(packet).history.map(entry => entry.id), ['training-0', 'training-1', 'training-2']);
    assert.equal(chapter(packet).muster, null);
  }
  assert.ok(state(merged).slots[0].player.gold >= 1000 && state(merged).slots[1].player.gold >= 2000, 'Both carry their own tutorial gold');
  assert.ok(chapter(merged).vote, 'The team route vote opens after the merge');
  assert.notEqual(state(merged).slots[0].x, state(merged).slots[1].x, 'Back at separate pits');
  console.log('Merge: both on the route map with their own gold, team vote open: OK');

  // ---- 三人：一个人教程中途退出，按现状算到齐，不让队友干等 ----
  const trio = await openRoom(origin, 3, 77);
  trio.clients[0].send({ type: 'action', id: 'start-run' });
  for (const client of trio.clients) await until(client, 'trio tutorial rooms', lifted);
  trio.clients[2].send({ type: 'leave' });
  const left = await until(trio.clients[0], 'leaver counted as arrived', packet => chapter(packet).phase === 'combat');
  assert.deepEqual(seated(left), [0]);
  for (const slot of [0, 1]) {
    for (let round = 0; round < 3; round++) await clearRound(trio.clients[slot], slot, round);
  }
  const trioMap = await until(trio.clients[0], 'trio merges', packet => chapter(packet).phase === 'map');
  assert.deepEqual(seated(trioMap), [0, 1, 2]);
  console.log('A miner who leaves mid-tutorial does not block the merge: OK');

  console.log('TUTORIAL SPLIT ONLINE CHECK ALL OK');
} finally {
  for (const ws of sockets) ws.terminate();
  server?.close();
  await unlink(fixture).catch(() => {});
}
