// Melee foes wait in front of the hook and never park on the miner.
//   node tools/melee-station-check.mjs [gameDir]
// gameDir defaults to this checkout; pass an exported older commit to compare numbers.
// Checks: (A) bite/slam/explode wind-ups start out in front of the hook (distance, arc), (B) how much of
// the time a small foe sits against a miner, (C) bites still land, (D) a cast passes through a foe
// pressed against the miner and catches the ore behind it, (E) tutorial melee foes follow the same rule.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const dir = resolve(process.argv[2] ?? new URL('..', import.meta.url).pathname);
const read = name => readFileSync(resolve(dir, name), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    const out = {};
    const LUNGE = ['bite', 'slam', 'explode'];
    const typeOf = m => World.MONSTERS[m.worldKind]?.attack.type;
    // A + B + C
    {
      const realWindup = startEnemyWindup;
      const windups = [];
      startEnemyWindup = function (m, target) {
        if (m.worldKind && LUNGE.includes(typeOf(m)) && target.summonId == null) {
          windups.push({ d: Math.hypot(m.x - target.x, m.y - target.y), inArc: inHookArc(target, m.x, m.y), kind: m.worldKind });
        }
        return realWindup(m, target);
      };
      let frames = 0, hugFrames = 0, monsterFrames = 0, hits = 0, rooms = 0, longHug = 0;
      for (const players of [1, 2]) for (const stage of [0, 1, 2]) for (const type of ['growth', 'elite']) for (let rep = 0; rep < 4; rep++) {
        initGame(players, false, World.hashSeed('melee station', players, stage, type, rep));
        for (const pl of getOccupiedPlayers()) configureMiner(pl, 'character', ['ledger', 'hammer', 'scout', 'keeper'][pl.slot]);
        chapter.stage = stage; chapter.phase = 'map';
        chapter.current = { id: 'qa', type, growthMode: 'hunt' };
        startEncounter(type, 'hunt');
        rooms++;
        const hugFor = new Map();
        for (let i = 0; i < 60 * 40 && chapter.phase === 'combat'; i++) {
          for (const pl of getAliveOccupiedPlayers()) pl.oil = pl.maxOil;
          const before = getAliveOccupiedPlayers().map(pl => pl.oil);
          update(1 / 60);
          getAliveOccupiedPlayers().forEach((pl, k) => { if (pl.oil < before[k]) hits++; });
          frames++;
          for (const m of monsters) {
            if (!m.alive || m.worldBoss || !LUNGE.includes(typeOf(m))) continue;
            monsterFrames++;
            const hug = getAliveOccupiedPlayers().some(pl => Math.hypot(m.x - pl.x, m.y - pl.y) <= pl.r + m.r + 12);
            if (hug) { hugFrames++; hugFor.set(m.id, (hugFor.get(m.id) ?? 0) + 1); } else hugFor.set(m.id, 0);
            if ((hugFor.get(m.id) ?? 0) === 60) longHug++;
          }
        }
      }
      startEnemyWindup = realWindup;
      const ds = windups.map(w => w.d).sort((a, b) => a - b);
      const q = f => ds.length ? Math.round(ds[Math.floor((ds.length - 1) * f)]) : null;
      out.windups = { rooms, count: windups.length, outsideArc: windups.filter(w => !w.inArc).length,
        distP10: q(0.1), distMedian: q(0.5), distP90: q(0.9), under70px: windups.filter(w => w.d < 70).length };
      out.hugging = { monsterFrames, hugFrames, hugPct: +(hugFrames / Math.max(1, monsterFrames) * 100).toFixed(2), huggedOver1s: longHug };
      out.hitsTaken = { hits, perRoom: +(hits / rooms).toFixed(1) };
    }
    // D. A foe against the miner does not stop a cast at the ore behind it.
    {
      initGame(1, false, 7);
      const p = slots[0].player;
      configureMiner(p, 'character', 'hammer');
      chapter.current = { id: 'qa-hug', type: 'growth', growthMode: 'hunt' };
      startEncounter('growth', 'hunt');
      ores.length = terrain.length = monsters.length = 0;
      if (encounter.world) encounter.world.mechanisms = [];
      if (typeof spawnWorldMonster === 'function' && encounter.world) {
        const m = spawnWorldMonster({ kind: 'digger', x: p.x, y: p.y + p.r + 14, lane: 0 });
        m.worldIntangible = false; m.speed = 0; m.station = { x: m.x, y: m.y, slot: 0, at: 1e9, reach: 0 };
        m.recoverUntil = 1e9;
      }
      placeOre(p.x, p.y + 200, makeOreType(ORE_SIZES[1], ORE_RARITIES[0]));
      p.sweepPhase = sweepPhaseFor(Math.PI / 2);
      castHook(p);
      let caught = null;
      for (let i = 0; i < 240 && p.hook; i++) { update(1 / 60); if (p.hook?.carrying) caught = p.hook.carrying.kind; }
      out.passThrough = { foeHugging: monsters.some(m => m.alive && huggingMinerSafe(p, m)), caught, ok: caught === 'ore' };
    }
    function huggingMinerSafe(p, m) { return Math.hypot(m.x - p.x, m.y - p.y) <= p.r + m.r + 12; }
    // E. Tutorial melee foes wind up out in front.
    {
      const realWindup = startEnemyWindup;
      const log = [];
      startEnemyWindup = function (m, target) {
        if (!m.worldKind && m.kind === 'melee' && m.trainingKind !== 'charger') log.push(Math.hypot(m.x - target.x, m.y - target.y));
        return realWindup(m, target);
      };
      let hits = 0;
      for (const role of ['ledger', 'hammer', 'scout', 'keeper']) for (const round of [0, 1, 2]) {
        initGame(1); const p = slots[0].player; configureMiner(p, 'character', role); startRun(); startTrainingRound(round);
        while (ridingLift()) update(1 / 60);
        for (let i = 0; i < 60 * 30 && chapter.phase === 'combat'; i++) {
          p.oil = p.maxOil; const before = p.oil; update(1 / 60); if (p.oil < before) hits++;
        }
      }
      startEnemyWindup = realWindup;
      log.sort((a, b) => a - b);
      out.tutorial = { windups: log.length, minDist: Math.round(log[0] ?? 0), median: Math.round(log[Math.floor(log.length / 2)] ?? 0), hits };
    }
    out;
  `,
].join('\n'), { filename: 'melee-station-check.js' });

const out = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, console }));
console.log(JSON.stringify(out, null, 1));
const ok = out.windups.outsideArc === 0 && out.windups.under70px === 0 && out.hugging.hugPct < 3 &&
  out.hugging.huggedOver1s === 0 && out.hitsTaken.hits > 0 && out.passThrough.ok && out.tutorial.minDist >= 90 && out.tutorial.hits > 0;
console.log(ok ? 'MELEE STATION CHECK ALL OK' : 'MELEE STATION CHECK FAILED');
process.exitCode = ok ? 0 : 1;
