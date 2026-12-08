// Gold income per room and per chapter with the shipped game logic, played by the same bot as
// tools/boss-bag-sim.mjs (stock policy: fill the ore bag, throw down to one ore at the nearest foe).
//   node tools/gold-income-sim.mjs [seeds] [gameDir]
// Prints, per chapter and player count, the average gold one miner banks in each room kind
// (ore kept + clear reward + monster drops) and an estimated chapter income along a typical route,
// next to what the shop asks for a card, a piece of gear and a card removal.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const seeds = Number(process.argv[2] ?? 6);
const dir = resolve(process.argv[3] ?? new URL('..', import.meta.url).pathname);
const read = name => readFileSync(resolve(dir, name), 'utf8');
const REACT = Number(process.env.REACT ?? 0.6), BREAK = Number(process.env.BREAK ?? 0.25), AIM = Number(process.env.AIM ?? 0.2);
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    function botRandom(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
    function aimCast(p, x, y, rnd) { p.sweepPhase = sweepPhaseFor(Math.atan2(y - p.y, x - p.x) + (rnd() - 0.5) * AIM); castHook(p); }
    function playCards(p) {
      const s = p.deckState;
      if (!s || !canActWithCards(p)) return;
      for (let i = 0; i < s.hand.length; i++) { const before = s.hand.length; playBuildCard(p, i); if (s.hand.length !== before) return; }
    }
    function think(p, rnd) {
      if (p.downed) return;
      playCards(p);
      if (p.hook) return;
      const foes = monsters.filter(m => m.alive && !m.worldIntangible);
      const threat = foes.filter(m => m.state === 'windup' && m.targetSlot === p.slot && inHookArc(p, m.x, m.y) &&
        hasClearHookPath(slots[p.slot], m.x, m.y)).sort((a, b) => b.windup / b.windupMax - a.windup / a.windupMax)[0];
      if (threat && !whiffLocked(p) && rnd() < BREAK) return aimCast(p, threat.x, threat.y, rnd);
      // 护送房：车被堵住时先打劫车怪（手上有矿就扔，没矿就钩）
      const cart = escortConvoy();
      const raider = cart?.state.blocked && foes.filter(m => m.raider && raiderOnCart(m, cart))
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (raider) {
        if (p.holding && (p.oreBag?.length ?? 0) > 0 && combatTime >= p.flingReadyAt) {
          p.aimSource = 'keyboard';
          p.facing = Math.atan2(raider.y - p.y, raider.x - p.x) + (rnd() - 0.5) * AIM;
          flingOrThrow(p);
          return;
        }
        if (!whiffLocked(p) && inHookArc(p, raider.x, raider.y) && hasClearHookPath(slots[p.slot], raider.x, raider.y)) return aimCast(p, raider.x, raider.y, rnd);
      }
      const pit = slots[p.slot];
      const reachable = ores.filter(o => o.alive && !o.pedestal && hasClearHookPath(pit, o.x, o.y));
      const n = p.oreBag?.length ?? 0;
      const size = typeof ORE_BAG_SIZE === 'number' ? ORE_BAG_SIZE : 1;
      p.unloading = n >= size || (p.unloading && n > 1) || (n > 0 && !reachable.length);
      const keep = size > 1 && reachable.length ? 1 : 0;
      if (p.holding && foes.length && p.unloading && n > keep && combatTime >= p.flingReadyAt) {
        const target = foes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
        p.aimSource = 'keyboard';
        p.facing = Math.atan2(target.y - p.y, target.x - p.x) + (rnd() - 0.5) * AIM;
        flingOrThrow(p);
        return;
      }
      if (whiffLocked(p)) return;
      const ore = reachable.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (ore) aimCast(p, ore.x, ore.y, rnd);
    }
    function runRoom(stage, count, type, mode, seed) {
      initGame(count, false, seed);
      const players = getOccupiedPlayers();
      players.forEach((p, i) => configureMiner(p, 'character', DEFAULT_CHARACTERS[(i + seed) % DEFAULT_CHARACTERS.length]));
      startRun();
      while (ridingLift()) update(1 / 60);
      chapter.stage = stage;
      chapter.route = generateRoute(chapter.runSeed, stage);
      chapter.current = { id: 'qa-gold', type, growthMode: mode, roomSeed: World.hashSeed('gold', stage, count, type, mode, seed) };
      chapter.phase = 'map';
      const gold0 = players.map(p => p.gold);
      startEncounter(type, mode);
      const rnd = botRandom(seed * 7919 + stage * 31 + count);
      const nextThink = new Map();
      let t = 0;
      while (t < 150 && chapter.phase === 'combat' && getAliveOccupiedPlayers().length) {
        for (const p of getAliveOccupiedPlayers()) {
          if ((nextThink.get(p.slot) ?? 0) > t) continue;
          nextThink.set(p.slot, t + REACT * (0.75 + rnd() * 0.5));
          think(p, rnd);
        }
        update(1 / 60);
        t += 1 / 60;
      }
      const report = chapter.combatReport;
      const cleared = chapter.phase !== 'combat' && chapter.phase !== 'lost';
      const per = players.map((p, i) => p.gold - gold0[i]);
      return {
        cleared, time: t,
        gold: per.reduce((a, b) => a + b, 0) / per.length,
        ore: report ? report.miners.reduce((s, m) => s + m.oreGold, 0) / report.miners.length : NaN,
        clear: report ? report.miners.reduce((s, m) => s + (m.reward ?? 0), 0) / report.miners.length : 0,
        drops: report ? report.miners.reduce((s, m) => s + (m.buildGold ?? 0) + (m.bagGold ?? 0), 0) / report.miners.length : NaN,
      };
    }
    // Typical path: walk the route graph from a random start to the boss; count room kinds.
    function routeMix(stage, n) {
      const mix = {};
      for (let s = 1; s <= n; s++) {
        const route = generateRoute(World.hashSeed('mix', stage, s), stage);
        const rnd = botRandom(s * 13 + stage);
        const byId = new Map(route.map(r => [r.id, r]));
        const starts = route.filter(r => r.depth === 0);
        let node = starts[Math.floor(rnd() * starts.length)];
        while (node) {
          const key = node.type === 'growth' ? 'growth:' + node.growthMode : node.type;
          mix[key] = (mix[key] ?? 0) + 1 / n;
          const next = (node.next ?? []).map(id => byId.get(id)).filter(Boolean);
          node = next.length ? next[Math.floor(rnd() * next.length)] : null;
        }
      }
      return mix;
    }
    const KINDS = [['growth', 'mine'], ['growth', 'hunt'], ['growth', 'timed'], ['growth', 'escort'], ['elite', null]];
    const rows = [];
    for (const stage of [0, 1, 2]) for (const count of [1, 2]) {
      const rooms = {};
      for (const [type, mode] of KINDS) {
        const runs = [];
        for (let s = 1; s <= SEEDS; s++) runs.push(runRoom(stage, count, type, mode, s * 211 + stage));
        rooms[type + (mode ? ':' + mode : '')] = runs;
      }
      rows.push({ stage, count, rooms, mix: routeMix(stage, 40),
        prices: { cardCommon: Math.round(45 * MinerBuildV3.TUNING.stageMult[stage]), cardRare: Math.round(140 * MinerBuildV3.TUNING.stageMult[stage]),
          gearT1: Math.round(57.5 * MinerBuildV3.TUNING.stageMult[stage]), gearT2: Math.round(115 * MinerBuildV3.TUNING.stageMult[stage]),
          gearT3: Math.round(200 * MinerBuildV3.TUNING.stageMult[stage]), remove: MinerBuildV3.removeCardPrice(0, []) },
        clearBoss: Math.round(CLEAR_GOLD.boss[count] * STAGES[stage].goldPct / 100 / count),
        skip: Math.round(MinerBuildV3.TUNING.cardRewardSkipGold * MinerBuildV3.TUNING.stageMult[stage]) });
    }
    rows;
  `,
].join('\n'), { filename: 'gold-income-sim.js' });

const rows = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, console, SEEDS: seeds, REACT, BREAK, AIM }));
// 倒下的那局没有战后小结，矿值/掉落记 NaN：平均时只算有数的那几局
const avg = (xs, k) => { const v = xs.map(r => r[k]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
console.log(`gold per miner, ${seeds} seeds per cell, bot react ${REACT}s break ${BREAK} aim ±${AIM / 2}  (${dir})`);
for (const { stage, count, rooms, mix, prices, clearBoss } of rows) {
  console.log(`\nch${stage + 1} ${count}P   room          cleared  time   gold  = ore kept + clear + drops/bags`);
  let chapterGold = clearBoss;
  for (const [kind, runs] of Object.entries(rooms)) {
    const g = avg(runs, 'gold');
    chapterGold += g * (mix[kind] ?? 0);
    console.log(`         ${kind.padEnd(13)} ${String(Math.round(runs.filter(r => r.cleared).length / runs.length * 100)).padStart(4)}%  ${avg(runs, 'time').toFixed(0).padStart(4)}s  ${g.toFixed(0).padStart(5)}  = ${avg(runs, 'ore').toFixed(0).padStart(4)} + ${avg(runs, 'clear').toFixed(0).padStart(3)} + ${avg(runs, 'drops').toFixed(0).padStart(3)}`);
  }
  const mixText = Object.entries(mix).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ');
  console.log(`         path: ${mixText}`);
  console.log(`         est. chapter income per miner ≈ ${Math.round(chapterGold)} (incl. boss clear ${clearBoss}); shop: common card ${prices.cardCommon}, rare card ${prices.cardRare}, gear T1/T2/T3 ≈ ${prices.gearT1}/${prices.gearT2}/${prices.gearT3}, removal ${prices.remove}`);
}
