import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import MinerBuildV3 from './miner-build-v3.js';
import MinerBuildV4 from './miner-build-v4.js';
import MinerBuildV5 from './miner-build-v5.js';
import MinerEvents from './miner-events-v1.js';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const client = readFileSync(new URL('./miner-online.js', import.meta.url), 'utf8');
const buildSource = readFileSync(new URL('./miner-build-game.js', import.meta.url), 'utf8');
const worldSource = readFileSync(new URL('./miner-world-v4.js', import.meta.url), 'utf8');
const worldGameSource = readFileSync(new URL('./miner-world-game.js', import.meta.url), 'utf8');
const fieldSource = readFileSync(new URL('./miner-v4-field.js', import.meta.url), 'utf8');
const routeSource = readFileSync(new URL('./miner-route-v5.js', import.meta.url), 'utf8');
const routeVoteSource = readFileSync(new URL('./miner-route-vote.js', import.meta.url), 'utf8');
const eventsSource = readFileSync(new URL('./miner-events-v1.js', import.meta.url), 'utf8');
const gameSource = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Run the same simulation as offline play, with browser rendering disabled.
const gameScript = new Script([worldSource, buildSource, worldGameSource, fieldSource, routeSource, routeVoteSource,
  eventsSource, gameSource].join('\n') + `
connectedSeats = new Set();
const bindings = {
  KeyA: p => p.keys.left[0],
  KeyD: p => p.keys.right[0],
  KeyW: p => p.keys.cast[0],
  KeyS: p => p.keys.fling[0],
  Space: p => p.keys.fling.at(-1),
  KeyQ: p => BUILD_KEYS[p.slot],
  KeyE: p => p.rescueKey,
};

function releaseKeys(p) {
  for (const key of Object.values(bindings)) keysHeld.delete(key(p));
}

function routeVoteSounds(vote) {
  for (const event of vote.events.splice(0)) {
    const p = slots[event.slot]?.player;
    const kind = event.type === 'done' ? 'win' : event.type;
    const detail = kind === 'heave' ? vote.ropes.find(r => r.slot === event.slot).heaves :
      kind === 'win' ? vote.result.reason : undefined;
    playSound('routeVote', p, [kind, detail]);
  }
}

function voteCommand(p, action, id) {
  const vote = chapter.vote;
  if (chapter.phase !== 'map' || !vote) return;
  if (action === 'cast') {
    if (!RouteVote.cast(vote, p.slot, id).ok) return;
  } else if (action === 'heave') {
    const result = RouteVote.heave(vote, p.slot, p.oil);
    if (!result.ok) return;
    p.oil -= result.oilCost;
  } else return;
  routeVoteSounds(vote);
  stateRevision++;
}

function command(slot, lead, full, message) {
  const p = slots[slot]?.player;
  if (!p) return;
  if (message.type === 'release') return releaseKeys(p);
  if (message.type === 'guide') {
    remoteGuideHold = tutorialSandbox && message.hold === true;
    return;
  }
  if (message.scope !== scene()) return;
  if (ridingLift()) return;
  if (message.type === 'vote') return voteCommand(p, message.action, message.id);
  if (message.type === 'key' && chapter.phase === 'combat' && typeof message.code === 'string' && Object.hasOwn(bindings, message.code)) {
    const code = bindings[message.code](p);
    if (message.down === false) keysHeld.delete(code);
    if (message.down === true && !keysHeld.has(code)) {
      keysHeld.add(code);
      pressMiner(p, code, true);
    }
  }
  if (message.type === 'card') {
    const { index, cardKey } = message;
    if (Number.isInteger(index) && index >= 0 && index < CARD_KEYS.length &&
        (cardKey == null || (typeof cardKey === 'string' && cardKey.length <= 40))) {
      playBuildCard(p, index, cardKey);
    }
    return;
  }
  if (message.type === 'gear-roll') {
    const { kind, index, expected } = message;
    const limit = kind === 'active' ? p.deckState?.hand.length ?? 0 : kind === 'passive' ? p.rack.slots.length : 0;
    if (Number.isInteger(index) && index >= 0 && index < limit && typeof expected === 'string' && expected.length <= 40) {
      rollBuildSlot(p, kind, index, expected);
    }
    return;
  }
  if (message.type === 'talent') {
    if (typeof message.id !== 'string' || message.id.length > 40) return;
    if (message.action === 'spend') spendTalent(p, message.id);
    else if (message.action === 'key') pickKeystone(p, message.id);
    return;
  }
  if ((message.type === 'pointer' || message.type === 'aim') && chapter.phase === 'combat' && !p.downed &&
      Number.isFinite(message.x) && Number.isFinite(message.y)) {
    p.pointer = { x: Math.max(0, Math.min(W, message.x)), y: Math.max(0, Math.min(H, message.y)) };
    p.aimSource = 'mouse';
    p.facing = clampFacing(Math.atan2(p.pointer.y - p.y, p.pointer.x - p.x));
    if (message.type === 'pointer' && message.button === 0) castHook(p);
    if (message.type === 'pointer' && message.button === 2) flingOrThrow(p);
  }
  if (typeof message.id !== 'string' || message.id.length > 40) return;
  const { id } = message;
  if (message.type === 'reward') return claimReward(p, id);
  if (message.type === 'crew') return configureMiner(p, message.kind, id);
  if (message.type === 'supply') return useSupply(id, p);
  if (message.type === 'action' && isPersonalShopAction(id)) return shopAction(p, id);
  if (message.type === 'action' && isShrineAction(id)) return shrineAction(p, id);
  if (message.type === 'action' && isEventAction(id)) return eventAction(p, id);
  if (message.type === 'action' && id === 'skip-pedestal') return finishReliquaryChoice(p);
  if (!lead) return;
  if (message.type === 'node' && chapter.phase === 'map') {
    if (chapter.vote) return voteCommand(p, 'cast', id);
    const node = chapter.route.find(node => node.id === id);
    if (node) enterNode(node);
  } else if (message.type === 'action') {
    if (id === 'start-run' && full) startRun();
    else if (id === 'return-map') returnToMap();
    else if (id === 'finish-run') finishVictory();
    else if (id === 'finish-timed') finishTimedGrowth();
    else if (id === 'restart' && ['lost', 'won'].includes(chapter.phase)) startGame(currentPlayerCount, requestedRunSeed);
    else roomAction(id);
  }
}

function scene() {
  return [runNumber, chapter.runSeed, chapter.stage, chapter.current?.id, chapter.phase].join(':');
}

let requestedRunSeed;
let requestedOptions;
let runNumber = 0;
const startGame = (count, seed, options = requestedOptions) => {
  runNumber++;
  requestedRunSeed = seed;
  requestedOptions = options;
  initGame(count, false, seed, options ?? {});
};

// 断线先留 5 秒再算离开：刷新页面或网络抖一下就能回来，选路的绳子不撤、
// 事件房的选择不被代填「离开」，也不会因为只剩一人在线而被判成全员同意。
const awayGrace = 5;
const awaySeats = new Map();
function leaveSeat(slot) {
  awaySeats.delete(slot);
  connectedSeats.delete(slot);
  if (chapter.vote) RouteVote.drop(chapter.vote, slot);
  eventPlayerDisconnected(slot);
  stateRevision++;
}
function tickAwaySeats(dt) {
  for (const [slot, left] of awaySeats) {
    if (left - dt > 1e-9) awaySeats.set(slot, left - dt);
    else leaveSeat(slot);
  }
}

// Tenths of a second keep both the clock and each class's pull exact at the
// precision used by the vote rules, while combat continues at 60 Hz.
const voteStep = 0.1;
let tickedVote;
let voteTime = 0;
let winnerHold = 0;
function tickRouteVote(vote, dt) {
  if (vote !== tickedVote) {
    tickedVote = vote;
    voteTime = 0;
  }
  voteTime += dt;
  while (voteTime >= voteStep - 1e-9) {
    voteTime -= voteStep;
    if (vote.result) {
      winnerHold -= voteStep;
      if (winnerHold <= 1e-9) {
        const node = chapter.route.find(node => node.id === vote.result.winner);
        enterNode(node);
        return;
      }
    } else {
      const result = RouteVote.tick(vote, voteStep);
      routeVoteSounds(vote);
      if (result) {
        chapter.voteLosers = result.losers;
        winnerHold = 0.6;
      }
      stateRevision++;
    }
  }
}

({
  initGame: startGame, command,
  scene,
  revision: () => stateRevision,
  phase: () => chapter.phase,
  runSeed: () => chapter.runSeed,
  seats: () => getOccupiedPlayers().map(p => p.slot),
  tutorialReady, beginMuster, exportTutorialPlayer, importTutorialPlayer, startTutorialSeat,
  tutorialProgress, setMusterProgress, finishTutorialSeat,
  release(slot) {
    const p = slots[slot]?.player;
    if (p) releaseKeys(p);
  },
  setConnected(slot, connected, permanent = false) {
    if (connected) {
      if (awaySeats.delete(slot)) return; // 宽限期内回来：绳子和事件选择都还在
      if (connectedSeats.has(slot)) return;
      connectedSeats.add(slot);
      if (chapter.vote) RouteVote.join(chapter.vote, routeVoter(slots[slot].player));
      else startRouteVote();
    } else if (connectedSeats.has(slot)) {
      if (permanent) leaveSeat(slot);
      else awaySeats.set(slot, awayGrace);
    }
  },
  pending: () => Object.keys(chapter.personalRewards ?? {}).length,
  grantPending() {
    for (const p of getOccupiedPlayers()) {
      const reward = chapter.personalRewards?.[p.slot];
      if (!reward) continue;
      const ids = [reward.items[0] ?? reward.cards[0] ?? 'skip', reward.nextItems?.[0]].filter(Boolean);
      for (const id of ids) claimReward(p, id);
    }
  },
  tick(dt) {
    tickAwaySeats(dt);
    if (chapter.phase === 'map' && chapter.vote) return tickRouteVote(chapter.vote, dt);
    if (chapter.phase !== 'combat') return;
    shakeTime = Math.max(0, shakeTime - dt);
    const pause = Math.min(dt, hitStop);
    hitStop -= pause;
    if (dt > pause) update(dt - pause);
  },
  snapshot() {
    const { personalRewards, clearReward, shop, ...sharedChapter } = chapter;
    const { world, ...encounterState } = encounter ?? {};
    let worldState;
    if (world) {
      const { plan, loot, rocks, vaultGuard, tickSeed, ...visibleRoom } = world;
      worldState = visibleRoom;
    }
    return {
      soundSequence,
      soundEvents: soundEvents.filter(event => performance.now() - event.at < 1000),
      currentPlayerCount, chapter: sharedChapter, scope: scene(), overlay: overlayMessage,
      slots: slots.map(s => ({
        ...s,
        player: s.player && {
          ...s.player,
          rescueTarget: s.player.rescueTarget?.id ?? null,
          carriedIndex: ores.indexOf(s.player.hook?.carrying?.data),
        },
      })),
      encounter: encounter && { ...encounterState, world: worldState },
      ores, terrain, monsters, enemyProjectiles, thrownOres, effects,
      timedRemaining, spawned, cleared, combatTime, shakeTime, shakeStrength, gameOver, victory,
    };
  },
  privateState(slot) {
    return {
      reward: chapter.personalRewards?.[slot] ?? null,
      shop: chapter.phase === 'room' && chapter.current.type === 'shop' ? chapter.shop[slot] : null,
    };
  },
});
`, { filename: 'miner-game.js' });

export function createMinerGame(count, seed, options) {
  const game = gameScript.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance }));
  game.initGame(count, seed, options);
  return game;
}

// 开局教程每人各走各的：主房间刚进第一段教程时，给每个座位开一个单人教程房（同一颗种子，
// 人物、牌组、起始装备照搬），主房间换成「井底集合」。谁走完三段，就把人带回主房间；到齐自动去采矿区。
export function startSeatTutorials(room) {
  const game = room.game;
  if (!game.tutorialReady()) return false;
  room.tutorials = {};
  for (const slot of game.seats()) {
    const tutorial = createMinerGame(1, game.runSeed(), { soloSlot: slot });
    tutorial.importTutorialPlayer(slot, game.exportTutorialPlayer(slot));
    tutorial.startTutorialSeat();
    room.tutorials[slot] = { game: tutorial, revision: -1, done: false };
  }
  game.beginMuster();
  return true;
}

export function seatTutorial(room, slot) {
  const tutorial = room.tutorials?.[slot];
  return tutorial && !tutorial.done && room.game.phase() === 'muster' ? tutorial : null;
}

export function finishSeatTutorial(room, slot) {
  const tutorial = seatTutorial(room, slot);
  if (!tutorial) return;
  tutorial.done = true;
  room.game.finishTutorialSeat(slot, tutorial.game.exportTutorialPlayer(slot), tutorial.game.tutorialProgress().kills);
}

export function syncSeatTutorials(room) {
  startSeatTutorials(room);
  for (const slot of Object.keys(room.tutorials ?? {}).map(Number)) {
    const tutorial = seatTutorial(room, slot);
    if (!tutorial) continue;
    const progress = tutorial.game.tutorialProgress();
    room.game.setMusterProgress(slot, progress);
    if (progress.finished) finishSeatTutorial(room, slot);
  }
}

function activeTutorials(room) {
  return Object.keys(room.tutorials ?? {}).map(Number).map(slot => [slot, seatTutorial(room, slot)]).filter(([, tutorial]) => tutorial);
}

const assets = new Map([
  ['/', ['text/html; charset=utf-8', html]],
  ['/index.html', ['text/html; charset=utf-8', html]],
  ['/miner-online.js', ['text/javascript; charset=utf-8', client]],
  ['/miner-v4-field.js', ['text/javascript; charset=utf-8', fieldSource]],
  ['/miner-build-game.js', ['text/javascript; charset=utf-8', buildSource]],
  ['/miner-world-v4.js', ['text/javascript; charset=utf-8', worldSource]],
  ['/miner-world-game.js', ['text/javascript; charset=utf-8', worldGameSource]],
  ['/miner-route-v5.js', ['text/javascript; charset=utf-8', routeSource]],
  ['/miner-route-vote.js', ['text/javascript; charset=utf-8', routeVoteSource]],
  ['/miner-events-v1.js', ['text/javascript; charset=utf-8', eventsSource]],
  ['/miner-ui-theme.css', ['text/css; charset=utf-8', readFileSync(new URL('./miner-ui-theme.css', import.meta.url), 'utf8')]],
  ['/miner-transitions.css', ['text/css; charset=utf-8', readFileSync(new URL('./miner-transitions.css', import.meta.url), 'utf8')]],
  ['/miner-shaft-skin.css', ['text/css; charset=utf-8', readFileSync(new URL('./miner-shaft-skin.css', import.meta.url), 'utf8')]],
  ['/miner-shaft-menu.css', ['text/css; charset=utf-8', readFileSync(new URL('./miner-shaft-menu.css', import.meta.url), 'utf8')]],
  ...['miner-build-v2.js', 'miner-build-v3.js', 'miner-build-v4.js', 'miner-build-v5.js', 'miner-world-draw.js', 'miner-audio.js', 'gold-miner-sound-engine.js', 'miner-ui-art.js', 'miner-art-renderer.js', 'miner-transitions.js', 'miner-shaft-menu.js'].map(file =>
    ['/' + file, ['text/javascript; charset=utf-8', readFileSync(new URL(file, import.meta.url), 'utf8')]]),
  ...[
    'stage-bg.png', 'frame.png', 'shaft-wall.png', 'shaft-wall-narrow.png', 'cage.png', 'cage-rider.png', 'lamp-glow.png', 'cart.png',
    'diorama-base.png', 'diorama-rig.png', 'diorama-glints.png', 'diorama-dust.png',
    ...['solo', 'multi', 'settings', 'tutorial'].flatMap(name => [`tunnel-${name}-dim.png`, `tunnel-${name}-lit.png`]),
  ].map(file => ['/shaft-menu-art/' + file, ['image/png', readFileSync(new URL('./shaft-menu-art/' + file, import.meta.url))]]),
  ['/miner-art/manifest.json', ['application/json; charset=utf-8', readFileSync(new URL('./miner-art/manifest.json', import.meta.url))]],
  ...['miners.png', 'objects.png', 'mine.png'].map(file =>
    ['/miner-art/' + file, ['image/png', readFileSync(new URL('./miner-art/' + file, import.meta.url))]]),
  ...[
    'screens/menu.png', 'screens/station.png', 'screens/descent.png', 'screens/route.png', 'screens/report.png',
    'ui/shaft-loop.png', 'ui/lift-deck.png', 'ui/title.png', 'ui/single.png', 'ui/multi.png',
    'ui/home.png', 'ui/small-lantern.png', 'ui/tutorial.png', 'ui/settings.png', 'ui/resume.png',
    'ui/panel-9slice.png', 'ui/button-9slice.png', 'ui/highlight-9slice.png', 'ui/pressed-9slice.png', 'ui/lantern.png',
    ...['ec_c1', 'dm_c1', 'dm_c2', 'dm_r1', 'hw_c1', 'sv_c1', 'sk_c1', 'sk_r1', 'forge', 'oil_tonic',
      ...Array.from({ length: 6 }, (_, i) => `my_${i + 1}`), ...Array.from({ length: 5 }, (_, i) => `cs_${i + 1}`),
    ].map(id => `equipment/${id}.png`),
    ...['ledger', 'hammer', 'scout', 'keeper'].flatMap(id =>
      ['portrait', 'idle', 'walk', 'avatar'].map(pose => `characters/${id}/${pose}.png`)),
  ].map(file => {
    const path = `/miner-final-art-v1/${file}`;
    return [path, ['image/png', readFileSync(new URL('.' + path, import.meta.url))]];
  }),
  // 像素美术 v2：角色小人、立绘、头像和矿场图集（由 miner-pixel-v2/tools/build_all.py 生成）
  ['/miner-pixel-v2/manifest.json', ['application/json; charset=utf-8', readFileSync(new URL('./miner-pixel-v2/manifest.json', import.meta.url))]],
  ...[
    'miners.png', 'world.png', 'guide/tongshao.png', 'guide/tongshao-mini.png',
    ...['ledger', 'hammer', 'scout', 'keeper'].flatMap(id =>
      ['portrait', 'avatar', 'idle', 'walk', 'cast', 'reel', 'hit', 'collect', 'victory', 'down'].map(pose => `characters/${id}/${pose}.png`)),
  ].map(file => {
    const path = `/miner-pixel-v2/${file}`;
    return [path, ['image/png', readFileSync(new URL('.' + path, import.meta.url))]];
  }),
  ['/ui-v5/miner-ui-v5.css', ['text/css; charset=utf-8', readFileSync(new URL('./ui-v5/miner-ui-v5.css', import.meta.url), 'utf8')]],
  ['/ui-v5/miner-ui-v5.js', ['text/javascript; charset=utf-8', readFileSync(new URL('./ui-v5/miner-ui-v5.js', import.meta.url), 'utf8')]],
  ['/ui-v5/game.css', ['text/css; charset=utf-8', readFileSync(new URL('./ui-v5/game.css', import.meta.url), 'utf8')]],
  ['/ui-v5/miner-game-ui.js', ['text/javascript; charset=utf-8', readFileSync(new URL('./ui-v5/miner-game-ui.js', import.meta.url), 'utf8')]],
  ['/ui-v5/miner-guide.js', ['text/javascript; charset=utf-8', readFileSync(new URL('./ui-v5/miner-guide.js', import.meta.url), 'utf8')]],
  ['/ui-v5/fonts/OFL.txt', ['text/plain; charset=utf-8', readFileSync(new URL('./ui-v5/fonts/OFL.txt', import.meta.url), 'utf8')]],
  ['/ui-v5/fonts/deepclaw-pixel-12.woff2', ['font/woff2', readFileSync(new URL('./ui-v5/fonts/deepclaw-pixel-12.woff2', import.meta.url))]],
  ...[
    'card-boss-9.png', 'card-common-9.png', 'card-curse-9.png', 'card-rare-9.png', 'card-uncommon-9.png',
    'chalk-9.png', 'gem-cost.png',
    'ico-camp.png', 'ico-card.png', 'ico-coin.png', 'ico-elite.png', 'ico-gem.png', 'ico-hunt.png', 'ico-mine.png',
    'ico-mystery.png', 'ico-oil.png', 'ico-reliquary.png', 'ico-shop.png', 'ico-shrine.png', 'ico-skull.png', 'ico-timed.png',
    'knob-lamp.png', 'lever-off.png', 'lever-on.png',
    'node-boss.png', 'node-dim.png', 'node-done.png', 'node-hover.png', 'node-next.png',
    'paper-9.png', 'plank-9.png', 'rail-9.png', 'rail-fill-9.png', 'stone-9.png', 'tag-9.png', 'tag-on-9.png',
  ].map(file => ['/ui-v5/kit/' + file, ['image/png', readFileSync(new URL('./ui-v5/kit/' + file, import.meta.url))]]),
  ...['default', ...new Set(MinerEvents.EVENTS.map(event => event.art))].flatMap(name => {
    const path = '/ui-v5/kit/events/' + name + '.png';
    const file = new URL('.' + path, import.meta.url);
    return name === 'default' || existsSync(file) ? [[path, ['image/png', readFileSync(file)]]] : [];
  }),
]);

const MAX_ROOMS = 64;
const REWARD_WINDOW_MS = 25_000;
const ROOM_IDLE_MS = 15 * 60_000;
const ROOM_CODE = /^[A-F0-9]{6}$/;
const tickMs = 1000 / 60;

export function startMinerServer({ host = '127.0.0.1', port = 35633 } = {}) {
  const rooms = new Map();
  const http = createServer((req, res) => {
    const asset = assets.get(req.url?.split('?')[0]);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': asset[0], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : asset[1]);
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  http.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin;
    let sameOrigin = !origin;
    try {
      if (origin) sameOrigin = new URL(origin).host === req.headers.host;
    } catch {
      sameOrigin = false;
    }
    if (req.url !== '/multiplayer' || !sameOrigin || wss.clients.size >= MAX_ROOMS * 5) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });

  function send(ws, data) {
    if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 256_000) ws.send(JSON.stringify(data));
  }

  function broadcast(room) {
    room.lastSend = performance.now();
    room.revision = room.game.revision();
    const players = room.seats.map(seat => Boolean(seat?.ws));
    let shared;
    room.seats.forEach((seat, slot) => {
      const ws = seat?.ws;
      const tutorial = seatTutorial(room, slot);
      if (tutorial) tutorial.revision = tutorial.game.revision();
      if (ws?.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 256_000) return;
      // 还在自己教程房里的人只看自己的房间，自己就是房主（翻段不用等别人）
      const game = tutorial?.game ?? room.game;
      const packet = tutorial
        ? JSON.stringify({ state: game.snapshot(), pendingCount: game.pending(), players, leader: slot, code: room.code })
        : shared ??= JSON.stringify({ state: room.game.snapshot(), pendingCount: room.game.pending(), players, leader: players.indexOf(true), code: room.code });
      const own = JSON.stringify(game.privateState(slot));
      ws.send('{"type":"state","shared":' + packet + ',"own":' + own + '}');
    });
  }

  function attach(ws, room, slot) {
    const seat = room.seats[slot];
    if (seat.ws) {
      room.game.release(slot);
      seatTutorial(room, slot)?.game.release(slot);
      seat.ws.close(4001, 'reconnected');
    }
    seat.ws = ws;
    room.game.setConnected(slot, true);
    seat.disconnectedAt = null;
    ws.room = room;
    ws.slot = slot;
    room.touched = Date.now();
    send(ws, { type: 'joined', code: room.code, slot, token: seat.token });
    broadcast(room);
  }

  function detach(ws, permanent) {
    const room = ws.room;
    const slot = ws.slot;
    const seat = room?.seats[slot];
    if (!seat || seat.ws !== ws) return;
    room.game.release(slot);
    seatTutorial(room, slot)?.game.release(slot);
    seat.ws = null;
    room.game.setConnected(slot, false, permanent);
    // 教程没走完就退出房间：带着现在的样子算到齐，不让队友一直等
    if (permanent) finishSeatTutorial(room, slot);
    seat.disconnectedAt = Date.now();
    ws.room = null;
    room.touched = Date.now();
    if (permanent) seat.token = null;
    if (permanent && room.game.phase() === 'setup') room.seats[slot] = null;
    broadcast(room);
  }

  function connect(ws, message) {
    const fail = text => send(ws, { type: 'error', message: text });
    if (message.type === 'create') {
      const count = message.count;
      if (![2, 3, 4].includes(count) || rooms.size >= MAX_ROOMS) return fail('暂时无法创建房间。');
      let code;
      do code = randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
      const seed = Number.isInteger(message.seed) && message.seed >= 0 && message.seed <= 0xffffffff ? message.seed : undefined;
      const room = { code, seats: Array(count).fill(null), game: createMinerGame(count, seed), lastSend: 0, revision: -1, rewardDeadline: null };
      rooms.set(code, room);
      room.seats[0] = { token: randomBytes(24).toString('hex') };
      return attach(ws, room, 0);
    }
    if (!['join', 'resume'].includes(message.type)) return fail('请先创建或加入房间。');
    if (typeof message.code !== 'string' || !ROOM_CODE.test(message.code)) return fail('请输入 6 位房间码。');
    const room = rooms.get(message.code);
    if (!room) return fail('房间已关闭或房间码有误。');
    if (message.type === 'resume') {
      const slot = room.seats.findIndex(seat => seat?.token && seat.token === message.token);
      if (slot < 0) return fail('这台设备的座位已失效。');
      return attach(ws, room, slot);
    }
    if (room.game.phase() !== 'setup') return fail('这局已开始，只能用原座位重连。');
    const slot = room.seats.findIndex(seat => !seat || (!seat.ws && Date.now() - seat.disconnectedAt >= 90_000));
    if (slot < 0) return fail('房间已满。');
    room.seats[slot] = { token: randomBytes(24).toString('hex') };
    attach(ws, room, slot);
  }

  wss.on('connection', ws => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => detach(ws, false));
    let windowStart = performance.now();
    let count = 0;
    ws.on('message', (data, binary) => {
      const now = performance.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > 150) return ws.close(1008, 'input rate');
      if (binary) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return;
      const room = ws.room;
      if (!room) return connect(ws, message);
      if (room.seats[ws.slot]?.ws !== ws) return;
      if (message.type === 'leave') return detach(ws, true);
      const tutorial = seatTutorial(room, ws.slot);
      if (tutorial) tutorial.game.command(ws.slot, true, true, message);
      else {
        const leader = room.seats.findIndex(seat => seat?.ws);
        room.game.command(ws.slot, leader === ws.slot, room.seats.every(seat => seat?.ws), message);
      }
      syncSeatTutorials(room);
      if (roomChanged(room)) broadcast(room);
    });
  });

  function roomChanged(room) {
    return room.revision !== room.game.revision() || activeTutorials(room).some(([, tutorial]) => tutorial.revision !== tutorial.game.revision());
  }

  let lastTick = performance.now();
  let lag = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    lag += Math.min(now - lastTick, 60);
    lastTick = now;
    while (lag >= tickMs) {
      for (const room of rooms.values()) {
        if (room.seats.some(seat => seat?.ws)) room.game.tick(1 / 60);
        // 教程房只在这个人连着的时候走，断线回来接着练
        for (const [slot, tutorial] of activeTutorials(room)) {
          if (room.seats[slot]?.ws) tutorial.game.tick(1 / 60);
        }
      }
      lag -= tickMs;
    }
    for (const room of rooms.values()) {
      if (room.tutorials) syncSeatTutorials(room);
      if (room.game.pending()) {
        room.rewardDeadline ??= now + REWARD_WINDOW_MS;
        if (now >= room.rewardDeadline) room.game.grantPending();
      } else {
        room.rewardDeadline = null;
      }
      const fighting = room.game.phase() === 'combat' || activeTutorials(room).some(([, tutorial]) => tutorial.game.phase() === 'combat');
      if (roomChanged(room) || (fighting && now - room.lastSend >= 45)) {
        broadcast(room);
      }
    }
  }, 15);
  const housekeeping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (!room.seats.some(seat => seat?.ws) && now - room.touched > ROOM_IDLE_MS) rooms.delete(code);
    }
  }, 20_000);

  http.on('close', () => {
    clearInterval(tick);
    clearInterval(housekeeping);
    wss.close();
  });
  return http.listen(port, host);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 35633);
  const host = process.env.HOST ?? '127.0.0.1';
  startMinerServer({ host, port }).on('listening', () => console.log('Miner listening on ' + host + ':' + port));
}
