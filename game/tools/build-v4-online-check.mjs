// Cross-check two WebSocket clients against the real room protocol; the fixture
// puts them past the tutorial with a reachable skull beside the test miner.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const serverPath = new URL('../miner-server.mjs', import.meta.url);
const fixturePath = new URL('../.build-v4-online-' + randomUUID() + '.mjs', import.meta.url);
const source = await readFile(serverPath, 'utf8');
const before = "if (id === 'start-run' && full) startRun();";
assert.ok(source.includes(before));
const fixture = `if (id === 'start-run' && full) {
  startRun();
  for (let i = 0; i < 3; i++) {
    completeNode('fixture');
    for (const player of getOccupiedPlayers()) claimReward(player, 'skip');
    returnToMap();
  }
  const player = slots[1].player;
  giveItem(player, 'so_lamp');
  chapter.current = { id: 'online-v4-fixture', type: 'growth', growthMode: 'timed' };
  startEncounter('growth', 'timed');
  ores = [];
  terrain = [];
  encounter.world.mechanisms = [];
  fieldSupplyPaths = [];
  placeOre(player.x, player.y + 155, fieldType('skull'), true);
  placeOre(slots[0].x, slots[0].y + 190, fieldType('mole'), true, { wild: {
    id: 'mole', dir: 1, home: slots[0].x, baseY: slots[0].y + 190,
  } });
  player.directAimUntil = 12;
}`;
await writeFile(fixturePath, source.replace(before, fixture), { flag: 'wx' });

let server;
const clients = [];
const deadline = setTimeout(() => {
  for (const ws of clients) ws.terminate();
  console.error('Timed out waiting for a multiplayer game state');
  process.exitCode = 1;
  server?.close();
}, 15000);
try {
  const { startMinerServer } = await import(fixturePath.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const entry = await fetch(url);
  assert.equal(entry.status, 200);
  assert.match(await entry.text(), /<script src="miner-build-v4\.js"/);
  for (const asset of ['miner-build-v4.js', 'miner-v4-field.js', 'ui-v5/fonts/deepclaw-pixel-12.woff2']) {
    const response = await fetch(url + '/' + asset);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }

  const next = (ws, predicate) => new Promise((resolve, reject) => {
    function closed() { reject(new Error('Socket closed before matching state')); }
    const receive = part => {
      const value = JSON.parse(part);
      if (!predicate(value)) return;
      ws.off('message', receive);
      ws.off('close', closed);
      resolve(value);
    };
    ws.on('message', receive);
    ws.once('close', closed);
  });
  async function connect() {
    const ws = new WebSocket(url.replace('http', 'ws') + '/multiplayer');
    clients.push(ws);
    await once(ws, 'open');
    return ws;
  }
  function command(ws, message, scope) {
    ws.send(JSON.stringify({ ...message, scope }));
  }
  const host = await connect();
  const created = next(host, m => m.type === 'joined');
  command(host, { type: 'create', count: 2, seed: 105 });
  const { code } = await created;
  assert.match(code, /^[A-F0-9]{6}$/);
  const guest = await connect();
  const joined = next(guest, m => m.type === 'joined');
  const hosting = next(host, m => m.type === 'state' && m.shared.players.every(Boolean));
  command(guest, { type: 'join', code });
  assert.equal((await joined).slot, 1);
  const lobby = (await hosting).shared.state;
  const keeper = next(guest, m => m.type === 'state' && m.shared.state.slots[1].player.character === 'keeper');
  command(guest, { type: 'crew', kind: 'character', id: 'keeper' }, lobby.scope);
  await keeper;
  const playerOf = packet => packet.shared.state.slots[1].player;
  const inBattle = m => m.type === 'state' && m.shared.state.chapter.phase === 'combat';
  const start = [next(host, inBattle), next(guest, inBattle)];
  command(host, { type: 'action', id: 'start-run' }, lobby.scope);
  const [startHost, startGuest] = await Promise.all(start);
  assert.deepEqual(startHost.shared.state, startGuest.shared.state);
  const player = playerOf(startGuest);
  assert.equal(player.rack.slots.length, 4);
  assert.equal(player.deckState.hand.length, 2);
  const scope = startGuest.shared.state.scope;

  const summon = m => inBattle(m) && playerOf(m).summons.some(s => s.kind === 'skeleton');
  const seen = [next(host, summon), next(guest, summon)];
  command(guest, { type: 'pointer', button: 0, x: player.x, y: player.y + 155 }, scope);
  const [sawHost, sawGuest] = await Promise.all(seen);
  assert.deepEqual(sawHost.shared.state, sawGuest.shared.state);
  assert.ok(sawGuest.shared.state.ores.find(o => o.type.critterId === 'mole').wild.t > 0);
  const p = playerOf(sawGuest);
  assert.equal(p.deckState.energy, 1.25);

  const index = p.rack.slots.indexOf('so_lamp');
  assert.ok(index >= 0);
  const rolled = m => inBattle(m) && playerOf(m).rack.banished.includes('so_lamp');
  const observes = [next(host, rolled), next(guest, rolled)];
  command(guest, { type: 'gear-roll', kind: 'passive', index, expected: 'so_lamp' }, scope);
  const [rollHost, rollGuest] = await Promise.all(observes);
  assert.deepEqual(rollHost.shared.state, rollGuest.shared.state);
  assert.equal(playerOf(rollGuest).deckState.energy, 0.75);
  assert.ok(!playerOf(rollGuest).rack.slots.includes('so_lamp'));
  assert.equal(rollGuest.shared.state.slots[0].player.rack.rolls, 0);
  console.log('HTTP assets and two WebSockets: create, join, guest reel and summon, moving critter, authoritative reroll sync OK');
} finally {
  clearTimeout(deadline);
  for (const client of clients) client.terminate();
  if (server?.listening) {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
  await unlink(fixturePath);
}
