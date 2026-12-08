// Two real WebSocket clients exercise the route and event protocol. The fixture
// only fast-forwards the tutorial and the first combat so the test can reach r1l3.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.team-route-online-' + randomUUID() + '.mjs', import.meta.url);
const start = "if (id === 'start-run' && full) startRun();";
const roomAction = 'else roomAction(id);';
assert.ok(source.includes(start) && source.includes(roomAction));
await writeFile(fixture, source.replace(start, `if (id === 'start-run' && full) {
  startRun();
  for (let i = 0; i < 3; i++) {
    completeNode('fixture: tutorial cleared');
    for (const player of getOccupiedPlayers()) claimReward(player, 'skip');
    returnToMap();
  }
}`).replace(roomAction, `else {
  roomAction(id);
  if (chapter.phase === 'combat' && chapter.current.id === 'r0l3') completeNode('fixture: first room cleared');
}`), { flag: 'wx' });

let server;
const sockets = [];
const state = packet => packet.shared.state;
const chapter = packet => state(packet).chapter;
const vote = packet => chapter(packet).vote;
const player = (packet, slot) => state(packet).slots[slot].player;
const rope = (packet, slot) => vote(packet)?.ropes.find(rope => rope.slot === slot);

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
    close: () => ws.close(),
    send(message, scope = latest.get('state')?.shared.state.scope) {
      ws.send(JSON.stringify({ ...message, scope }));
    },
    until(type, description, predicate = () => true, timeout = 5000) {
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

try {
  const { startMinerServer } = await import(fixture.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const [file, mime] of [
    ['miner-route-vote.js', 'text/javascript'],
    ['miner-events-v1.js', 'text/javascript'],
    ['ui-v5/kit/ico-mystery.png', 'image/png'],
    ['ui-v5/kit/events/default.png', 'image/png'],
    ['ui-v5/kit/events/rubble.png', 'image/png'],
  ]) {
    const response = await fetch(origin + '/' + file);
    assert.equal(response.status, 200, file);
    assert.ok(response.headers.get('content-type').startsWith(mime), file);
    assert.ok((await response.arrayBuffer()).byteLength > 0, file);
  }

  const host = await connect(origin);
  host.send({ type: 'create', count: 2, seed: 66 });
  const { code } = await host.until('joined', 'create room');
  assert.match(code, /^[A-F0-9]{6}$/);
  let guest = await connect(origin);
  guest.send({ type: 'join', code });
  const { token, slot } = await guest.until('joined', 'join room');
  assert.equal(slot, 1);
  await until(host, 'room full', packet => packet.shared.players.every(Boolean));
  host.send({ type: 'action', id: 'start-run' });
  const opening = await until(host, 'first vote', packet => chapter(packet).phase === 'map' && vote(packet));
  assert.deepEqual(vote(opening).candidates.map(node => node.id), ['r0l0', 'r0l1', 'r0l3']);

  // 刷新页面：5 秒宽限内回来，绳子原样挂着，房主也不会因只剩自己而被判全员同意。
  await until(guest, 'guest sees first vote', packet => chapter(packet).phase === 'map' && vote(packet));
  guest.send({ type: 'vote', action: 'cast', id: 'r0l1' });
  await until(host, 'guest latched before reload', packet => rope(packet, 1)?.latched);
  host.send({ type: 'vote', action: 'cast', id: 'r0l3' });
  await until(host, 'host latched before reload', packet => rope(packet, 0)?.latched);
  guest.close();
  const away = await until(host, 'guest shown offline', packet => !packet.shared.players[1]);
  assert.equal(rope(away, 1).gone, false);
  assert.equal(rope(away, 1).target, 'r0l1');
  guest = await connect(origin);
  guest.send({ type: 'resume', code, token });
  await guest.until('joined', 'resume within grace');
  const back = await until(guest, 'guest back on the same rope', packet => packet.shared.players[1]);
  assert.equal(rope(back, 1).gone, false);
  assert.equal(rope(back, 1).target, 'r0l1');
  assert.equal(rope(back, 1).latched, true);
  assert.equal(vote(back).result, null);
  console.log('Reload within grace keeps the rope latched: OK');

  // 真走了：宽限 5 秒后才撤绳子；回来后重新挂。
  guest.close();
  const leftAt = performance.now();
  await until(host, 'guest removed after grace', packet => rope(packet, 1)?.gone, 8000);
  const grace = (performance.now() - leftAt) / 1000;
  assert.ok(grace >= 4.8 && grace <= 6, String(grace));
  guest = await connect(origin);
  guest.send({ type: 'resume', code, token });
  await guest.until('joined', 'resume original seat');
  await until(guest, 'guest restored to active vote', packet => packet.shared.players[1] && rope(packet, 1)?.gone === false);
  console.log(`Guest dropped after ${grace.toFixed(1)}s grace and resumed into the active vote: OK`);

  host.send({ type: 'node', id: 'r0l3' });
  const preCast = await until(guest, 'legacy node command casts', packet => rope(packet, 0)?.target === 'r0l3');
  assert.equal(chapter(preCast).phase, 'map');
  guest.send({ type: 'vote', action: 'cast', id: 'r0l3' }, 'old-scene');
  const afterStale = await until(host, 'tick after stale cast', packet => vote(packet)?.t > vote(preCast).t);
  assert.equal(rope(afterStale, 1).target, null);
  const startCast = performance.now();
  guest.send({ type: 'vote', action: 'cast', id: 'r0l3' });
  const firstCast = await until(host, 'non-host cast onto the same fork', packet => rope(packet, 1)?.target === 'r0l3');
  const unanimous = await until(host, 'unanimous result', packet => vote(packet)?.result?.reason === 'unanimous');
  assert.equal(vote(unanimous).result.winner, 'r0l3');
  const selectTime = vote(unanimous).result.at - vote(firstCast).t;
  assert.ok(selectTime >= 1.5 && selectTime <= 1.7, String(selectTime));
  const wonAt = performance.now();
  const hunt = await until(host, 'entry after highlight', packet => chapter(packet).phase === 'room');
  assert.equal(chapter(hunt).current.id, 'r0l3');
  assert.equal(chapter(hunt).vote, null);
  const hold = (performance.now() - wonAt) / 1000;
  assert.ok(hold >= 0.35 && hold < 1.5, String(hold));
  console.log(`Same fork: unanimous at ${selectTime.toFixed(2)}s; entered at ${((performance.now() - startCast) / 1000).toFixed(2)}s including the winner highlight`);

  host.send({ type: 'action', id: 'growth-hunt' });
  await until(host, 'first report', packet => chapter(packet).phase === 'report');
  await until(guest, 'first report synced', packet => chapter(packet).phase === 'report');
  host.send({ type: 'reward', id: 'skip' });
  guest.send({ type: 'reward', id: 'skip' });
  await until(host, 'first room rewards settled', packet => packet.shared.pendingCount === 0);
  host.send({ type: 'action', id: 'return-map' });
  await until(guest, 'second vote', packet => vote(packet)?.candidates.some(node => node.id === 'r1l3'));
  host.send({ type: 'vote', action: 'cast', id: 'r1l2' });
  guest.send({ type: 'vote', action: 'cast', id: 'r1l3' });
  const latched = await until(host, 'both ropes latched on competing forks', packet => rope(packet, 0)?.latched && rope(packet, 1)?.latched);
  assert.equal(rope(latched, 0).target, 'r1l2');
  assert.equal(rope(latched, 1).target, 'r1l3');
  const initialOil = player(latched, 1).oil;
  for (let heaves = 1; heaves <= 3; heaves++) {
    guest.send({ type: 'vote', action: 'heave' });
    const boost = await until(host, 'heave ' + heaves, packet => rope(packet, 1)?.heaves === heaves);
    assert.equal(player(boost, 1).oil, initialOil - heaves * 3);
    assert.ok(state(boost).soundEvents.some(event =>
      event.cue === 'routeVote' && event.slot === 1 && event.detail.join(':') === 'heave:' + heaves));
    if (heaves === 1) {
      guest.send({ type: 'vote', action: 'heave' });
      const cooldown = await until(host, 'cooldown still active', packet => vote(packet)?.t > vote(boost).t);
      assert.equal(rope(cooldown, 1).heaves, 1);
    }
    await until(host, 'heave cooldown ended', packet => rope(packet, 1)?.heaves === heaves && rope(packet, 1).heaveCd === 0);
  }
  const exhausted = await until(host, 'three heaves spent', packet => rope(packet, 1)?.heaves === 3 && rope(packet, 1).heaveCd === 0);
  guest.send({ type: 'vote', action: 'heave' });
  const rejected = await until(host, 'tick after fourth heave', packet => vote(packet)?.t >= vote(exhausted).t + 0.2);
  assert.equal(rope(rejected, 1).heaves, 3);
  assert.equal(player(rejected, 1).oil, initialOil - 9);
  console.log('Guest heaved three times at 3 oil each; cooldown and fourth heave rejected');
  const timed = await until(host, 'timer winner', packet => Boolean(vote(packet)?.result), 16000);
  const result = vote(timed).result;
  assert.equal(result.at, 15);
  assert.equal(result.reason, 'timer');
  assert.equal(result.winner, 'r1l3');
  assert.deepEqual(result.losers, [0]);
  assert.ok(result.scores.r1l3 > result.scores.r1l2);
  console.log(`Split vote: guest's r1l3 won at ${result.at}s (${result.scores.r1l3} vs ${result.scores.r1l2})`);

  const event = await until(host, 'reveal cave-in event', packet => chapter(packet).event?.id === 'cave_in');
  await until(guest, 'event synced to guest', packet => chapter(packet).event?.id === 'cave_in');
  assert.deepEqual(chapter(event).event.picks, { 0: null, 1: null });
  assert.ok(chapter(event).seenEvents.includes('cave_in'));
  assert.ok(state(event).soundEvents.some(sound => sound.cue === 'eventRoom' && sound.detail === 'reveal:event'));
  host.send({ type: 'action', id: 'event-dig' });
  const locked = await until(guest, 'host choice visible to guest', packet => chapter(packet).event?.picks[0] === 'dig');
  assert.equal(player(locked, 0).oil, player(event, 0).oil);
  assert.equal(player(locked, 0).gold, player(event, 0).gold);
  host.send({ type: 'action', id: 'event-leave' });
  // 事件房里刷新：宽限内不替他选「离开」，房主已选也不会提前结算。
  guest.close();
  await until(host, 'guest offline during event', packet => !packet.shared.players[1]);
  await new Promise(resolve => setTimeout(resolve, 1000));
  const waiting = await until(host, 'event still open', () => true);
  assert.equal(chapter(waiting).event?.picks[1], null);
  guest = await connect(origin);
  guest.send({ type: 'resume', code, token });
  await guest.until('joined', 'resume during event');
  await until(guest, 'event pick still open after reload', packet =>
    packet.shared.players[1] && chapter(packet).event?.picks[1] === null);
  console.log('Reload during an event room keeps the pick open: OK');
  guest.send({ type: 'action', id: 'event-scrape' });
  const report = await until(host, 'event report', packet => chapter(packet).phase === 'report' && chapter(packet).current.id === 'r1l3');
  const other = await until(guest, 'same report on guest', packet => chapter(packet).phase === 'report' && chapter(packet).current.id === 'r1l3');
  assert.equal(chapter(report).event, null);
  assert.equal(chapter(other).event, null);
  assert.deepEqual(chapter(report).history.at(-1),
    { id: 'r1l3', type: 'event', stage: 0, depth: 1, mystery: true, eventId: 'cave_in' }); // depth：战报画路线用
  assert.deepEqual(state(report).chapter, state(other).chapter);
  assert.match(chapter(report).notice, /合力成功/);
  assert.equal(player(report, 0).oil, player(event, 0).oil - 6);
  assert.equal(player(report, 0).gold, player(event, 0).gold + 10);
  assert.equal(player(report, 1).oil, player(event, 1).oil);
  assert.equal(player(report, 1).gold, player(event, 1).gold + 15);
  assert.equal(report.own.reward.items.length, 3);
  assert.equal(other.own.reward, null);
  const reward = report.own.reward.items[0];
  host.send({ type: 'reward', id: reward });
  const claimed = await until(guest, 'event gear claimed and synced', packet => packet.shared.pendingCount === 0);
  assert.ok(player(claimed, 0).equipment.includes(reward));
  console.log('Cave-in: host −6 oil / +10 gold / equipment choice, guest +15 gold; picks cleared and reward claimed');
  await until(host, 'host has received the claimed reward', packet => packet.shared.pendingCount === 0);
  host.send({ type: 'action', id: 'return-map' });
  const nextMap = await until(host, 'winner and loser advance to the next vote', packet =>
    chapter(packet).phase === 'map' && chapter(packet).current.id === 'r1l3');
  assert.equal(rope(nextMap, 0).headStart, true);
  assert.equal(rope(nextMap, 1).headStart, false);
  const nextFork = vote(nextMap).candidates[0].id;
  host.send({ type: 'vote', action: 'cast', id: nextFork });
  const headStart = await until(host, 'first hook receives head start', packet => rope(packet, 0)?.latched);
  assert.equal(vote(headStart).scores[nextFork], 3);
  assert.equal(rope(headStart, 0).headStart, false);
  console.log('Previous loser gets the 3-second head start on the next hook: OK');
  console.log('TEAM ROUTE ONLINE CHECK ALL OK');
} finally {
  for (const socket of sockets) socket.terminate();
  if (server) await new Promise(resolve => server.close(resolve));
  await unlink(fixture);
}
