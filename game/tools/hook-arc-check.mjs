// Hook arc + whiff recovery checks. Usage: node tools/hook-arc-check.mjs .
// Runs the real index.html game script headless (same way miner-server.mjs does).
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { pathToFileURL } from 'node:url';
const root = process.argv[2] ?? new URL('..', import.meta.url).pathname;
const { default: MinerBuildV3 } = await import(pathToFileURL(root + '/miner-build-v3.js'));
const { default: MinerBuildV4 } = await import(pathToFileURL(root + '/miner-build-v4.js'));
const { default: MinerBuildV5 } = await import(pathToFileURL(root + '/miner-build-v5.js'));
const main = readFileSync(root + '/index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const integrated = readFileSync(root + '/miner-build-game.js', 'utf8');
const world = readFileSync(root + '/miner-world-v4.js', 'utf8');
const worldGame = readFileSync(root + '/miner-world-game.js', 'utf8');
const field = readFileSync(root + '/miner-v4-field.js', 'utf8');
const route = readFileSync(root + '/miner-route-v5.js', 'utf8');
const routeVote = readFileSync(root + '/miner-route-vote.js', 'utf8');
const events = readFileSync(root + '/miner-events-v1.js', 'utf8');
const scene = String.raw`
const out = {};
const deg = a => +(a * 180 / Math.PI).toFixed(2);
const EPS = 1e-6;
const DECK_BOTTOM = PLATFORM_Y + STAND_DECK_DEPTH;
out.arc = { minDeg: deg(HOOK_ARC_MIN), maxDeg: deg(HOOK_ARC_MAX), deckBottom: DECK_BOTTOM, sweepSeconds: +SWEEP_SECONDS.toFixed(3), whiff: WHIFF_RECOVERY };

function emptyArena() {
  initGame(1);
  const p = slots[0].player;
  configureMiner(p, 'character', 'ledger');
  startRun();
  startTrainingRound(1); // no lift ride
  ores.length = 0; monsters.length = 0; terrain.length = 0;
  encounter.trainingSpawns = []; encounter.total = 999; encounter.nextSlagAt = 1e9;
  p.oil = p.maxOil = 1e6;
  return p;
}
function step(n = 1) { for (let i = 0; i < n; i++) update(1 / 60); }

// A. Idle sweep never leaves the arc and reaches both ends.
{
  const p = emptyArena();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 60 * 8; i++) { step(); const a = castAngle(p); lo = Math.min(lo, a); hi = Math.max(hi, a); }
  out.sweep = { minDeg: deg(lo), maxDeg: deg(hi), ok: lo >= HOOK_ARC_MIN - EPS && hi <= HOOK_ARC_MAX + EPS && lo < HOOK_ARC_MIN + 0.02 && hi > HOOK_ARC_MAX - 0.02 };
}
// B. Direct aim (mouse / keyboard facing) is clamped into the arc.
{
  const p = emptyArena();
  p.directAimUntil = combatTime + 100;
  const tried = [0, 0.2, -0.4, -2.5, Math.PI, Math.PI - 0.1, Math.PI / 2, 1.0];
  const got = tried.map(f => { p.facing = f; return deg(castAngle(p)); });
  out.directAim = { tried: tried.map(deg), got, ok: got.every(a => a >= deg(HOOK_ARC_MIN) - 0.01 && a <= deg(HOOK_ARC_MAX) + 0.01) };
}
// C. Casting at both sweep ends: the hook path never enters a neighbour's half of the deck,
//    and an empty return puts the miner in recovery that blocks the next cast.
for (const [label, phase] of [['left', 1], ['right', 0]]) {
  const p = emptyArena();
  p.sweepPhase = phase;
  const aim = castAngle(p);
  castHook(p);
  let maxDeckSpread = 0, outsideArc = 0, frames = 0, minY = Infinity;
  while (p.hook && frames < 600) {
    const h = p.hook;
    const a = Math.atan2(h.y - p.y, h.x - p.x);
    if (a < HOOK_ARC_MIN - 1e-3 || a > HOOK_ARC_MAX + 1e-3) outsideArc++;
    if (h.y < DECK_BOTTOM) maxDeckSpread = Math.max(maxDeckSpread, Math.abs(h.x - p.x));
    minY = Math.min(minY, h.y);
    step(); frames++;
  }
  const lock = +(p.castReadyAt - combatTime).toFixed(3);
  const phaseAtDock = p.sweepPhase;
  castHook(p);
  const blocked = p.hook === null && p.castDeniedAt === combatTime;
  step(15); // 0.25 s
  const frozen = p.sweepPhase === phaseAtDock;
  castHook(p);
  const stillBlocked = p.hook === null;
  step(16); // past 0.5 s total
  castHook(p);
  const allowedAfter = p.hook !== null;
  out['cast_' + label] = { aimDeg: deg(aim), frames, outsideArc, maxDeckSpreadPx: Math.round(maxDeckSpread), lockAfterEmptyReturn: lock, blockedRightAfter: blocked, sweepFrozen: frozen, blockedAt025s: stillBlocked, allowedAfter05s: allowedAfter,
    ok: outsideArc === 0 && maxDeckSpread <= 120 && Math.abs(lock - WHIFF_RECOVERY) < 0.02 && blocked && frozen && stillBlocked && allowedAfter };
}
// D. Catching an ore: no recovery, can cast again immediately.
{
  const p = emptyArena();
  p.sweepPhase = 0.5; // straight down
  placeOre(p.x, p.y + 200, makeOreType(ORE_SIZES[0], ORE_RARITIES[0]));
  castHook(p);
  let frames = 0, caught = false;
  while (p.hook && frames < 900) { if (p.hook.state === 'reel') caught = true; step(); frames++; }
  const locked = whiffLocked(p);
  castHook(p);
  out.catchOre = { caught, lockedAfterCatch: locked, castAgain: p.hook !== null, ok: caught && !locked && p.hook !== null };
}
// E. Bare hook that lands an interrupt: no recovery. Bare hook on an idle monster: recovery.
for (const [label, windup] of [['interrupt', true], ['idleMonster', false]]) {
  const p = emptyArena();
  p.sweepPhase = 0.5;
  monsters.push({ x: p.x, y: p.y + 140, r: 16, id: 1, alive: true, hp: 99, maxHp: 99, rank: 'normal', kind: 'melee',
    state: windup ? 'windup' : 'approach', windup: 0, windupMax: 9999, speed: 0, attackRange: 0, attackDamage: 0, interruptImmuneUntil: 0, ownerSlot: 0 });
  castHook(p);
  let frames = 0;
  while (p.hook && frames < 600) { step(); frames++; }
  out['bare_' + label] = { locked: whiffLocked(p), ok: whiffLocked(p) === !windup };
}

// F. Ores spawned by every room kind sit inside some miner's hook arc; tutorial ores inside their owner's arc.
{
  let total = 0, bad = 0; const badKinds = {};
  const kinds = [['growth', 'mine'], ['growth', 'hunt'], ['growth', 'timed'], ['elite'], ['boss'], ['reliquary']];
  for (const players of [1, 2, 3, 4]) for (const stage of [0, 1, 2]) for (const [type, mode] of kinds) for (let rep = 0; rep < 4; rep++) {
    initGame(players, false, World.hashSeed('ore arc', players, stage, type, mode, rep));
    for (const pl of getOccupiedPlayers()) configureMiner(pl, 'character', ['ledger', 'hammer', 'scout', 'keeper'][pl.slot]);
    chapter.stage = stage;
    chapter.phase = 'map';
    chapter.current = { id: 'qa', type, growthMode: mode };
    try { startEncounter(type, mode ?? 'mine'); } catch (e) { badKinds[type + ':err'] = String(e).slice(0, 80); continue; }
    for (let i = 0; i < 60 * 6 && chapter.phase === 'combat'; i++) { for (const pl of getAliveOccupiedPlayers()) pl.oil = pl.maxOil; update(1 / 60); }
    for (const o of ores) {
      if (!o.alive || o.pedestal) continue;
      total++;
      if (!getOccupiedPlayers().some(pl => inHookArc(pl, o.x, o.y))) { bad++; badKinds[type + (mode ? ':' + mode : '')] = (badKinds[type + (mode ? ':' + mode : '')] ?? 0) + 1; }
    }
  }
  let tut = 0, tutBad = 0;
  for (const role of ['ledger', 'hammer', 'scout', 'keeper']) for (const round of [0, 1, 2]) {
    initGame(1); const p = slots[0].player; configureMiner(p, 'character', role); startRun(); startTrainingRound(round);
    for (const o of ores) { if (!o.alive) continue; tut++; if (!inHookArc(p, o.x, o.y)) tutBad++; }
  }
  out.oreSpawns = { checked: total, outsideArc: bad, byKind: badKinds, tutorialOres: tut, tutorialOutside: tutBad, ok: bad === 0 && tutBad === 0 };
}

// G. Monsters wind up only from inside the hook arc (side mouths included) and still reach their miner.
{
  const realWindup = startEnemyWindup;
  const log = [];
  startEnemyWindup = function (m, target) {
    log.push({ inArc: inHookArc(target, m.x, m.y), kind: m.kind, rank: m.rank, deg: deg(Math.atan2(m.y - target.y, m.x - target.x)), dist: Math.hypot(m.x - target.x, m.y - target.y), t: combatTime - (m.qaBorn ?? 0) });
    return realWindup(m, target);
  };
  let rooms = 0, hitsTaken = 0, stuck = 0;
  for (const players of [1, 2, 4]) for (const stage of [0, 1, 2]) for (const type of ['growth', 'elite', 'boss']) for (let rep = 0; rep < 3; rep++) {
    initGame(players, false, World.hashSeed('enemy arc', players, stage, type, rep));
    for (const pl of getOccupiedPlayers()) configureMiner(pl, 'character', ['ledger', 'hammer', 'scout', 'keeper'][pl.slot]);
    chapter.stage = stage; chapter.phase = 'map';
    chapter.current = { id: 'qa', type, growthMode: 'mine' };
    startEncounter(type, 'mine');
    rooms++;
    const seen = new Set();
    for (let i = 0; i < 60 * 45 && chapter.phase === 'combat'; i++) {
      for (const pl of getAliveOccupiedPlayers()) { const before = pl.oil; pl.oil = pl.maxOil; }
      for (const m of monsters) if (!seen.has(m.id)) { seen.add(m.id); m.qaBorn = combatTime; m.qaWound = false; }
      const before = getAliveOccupiedPlayers().map(pl => pl.oil);
      update(1 / 60);
      getAliveOccupiedPlayers().forEach((pl, k) => { if (pl.oil < (before[k] ?? 0)) hitsTaken++; });
    }
    stuck += monsters.filter(m => m.alive && m.kind === 'melee' && m.state === 'approach' && combatTime - m.qaBorn > 25).length;
  }
  startEnemyWindup = realWindup;
  const melee = log.filter(e => e.kind === 'melee'), ranged = log.filter(e => e.kind === 'ranged');
  const worst = log.reduce((w, e) => (e.inArc ? w : Math.min(w, e.deg < 90 ? e.deg : 180 - e.deg)), 90);
  out.monsters = { rooms, windups: log.length, melee: melee.length, ranged: ranged.length,
    outsideArc: log.filter(e => !e.inArc).length, worstEdgeDegOutside: worst, minWindupAngleDeg: Math.min(...log.map(e => (e.deg < 90 ? e.deg : 180 - e.deg))),
    hitsTaken, meleeStuckOver25s: stuck, ok: log.length > 0 && log.every(e => e.inArc) && hitsTaken > 0 };
}

// H. A device can never send a hook above or outside the pit. Even though the hook touched
// the device, an illegal deflection or portal exit has the same recovery as any empty cast.
for (const kind of ['bumper', 'portal']) {
  initGame(1, false, 42);
  const p = slots[0].player;
  chapter.current = { id: 'qa-deflection', type: 'growth', growthMode: 'hunt' };
  startEncounter('growth', 'hunt');
  ores.length = terrain.length = monsters.length = 0;
  encounter.world.mechanisms = [{
    id: kind, kind, x: p.x, y: p.y + 200, r: 16, bx: p.x + 345, by: p.y + 60, state: { hits: 0 },
  }];
  p.sweepPhase = 0.5;
  castHook(p);
  let outside = 0, returnedAt = null;
  for (let i = 0; i < 300 && p.hook; i++) {
    if (!inHookArc(p, p.hook.x, p.hook.y)) outside++;
    if (p.hook.state === 'return' && returnedAt == null) returnedAt = p.hook.y;
    step();
  }
  const recovery = +(p.castReadyAt - combatTime).toFixed(3);
  out[kind + 'OutsideArc'] = { outside, returnedAt, recovery,
    ok: !outside && returnedAt !== null && returnedAt < p.y + 205 && recovery === WHIFF_RECOVERY };
}
JSON.stringify(out);
`;
const res = new Script([world, integrated, worldGame, field, route, routeVote, events, main, scene].join('\n'))
  .runInContext(createContext({ MinerBuildV3, MinerBuildV4, MinerBuildV5, MINER_SERVER: true, performance, console }));
const out = JSON.parse(res);
console.log(JSON.stringify(out, null, 1));
const failed = Object.entries(out).filter(([, v]) => v && typeof v === 'object' && 'ok' in v && !v.ok).map(([k]) => k);
console.log(failed.length ? 'HOOK ARC CHECK FAILED: ' + failed.join(', ') : 'HOOK ARC CHECK ALL OK');
process.exit(failed.length ? 1 : 0);
