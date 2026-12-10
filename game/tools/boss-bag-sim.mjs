// Boss-room balance check with the shipped game logic (no rendering), driven by a simple bot.
//   node tools/boss-bag-sim.mjs [bagSize] [slagCap] [seeds]
// The bot reacts every REACT s with an aim error: it sometimes breaks wind-ups aimed at it with a
// bare hook, fills its ore bag first, then throws down to one ore (kept as a blocker), and
// otherwise hooks the nearest ore it has a clear line to.
// Prints, per chapter boss and player count: win rate, median kill time, oil lost, blocks, and how often the
// bot used each boss mechanism (泄压阀 valve hooks, 吊灯 lamps lit, 吸油线 tether cuts; 鼠窝 dens collapsed,
// 渣甲 slabs knocked off, 古钟 tolls cancelled / landed).
// BOSS=first runs only each chapter's original boss, BOSS=second only the new one, default both.
// LOOP=n runs the 无尽下潜 loop n (every chapter's boss at that loop, with the chapter-3 end decks).
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const bag = Number(process.argv[2] ?? 3);
const slagCap = Number(process.argv[3] ?? 2);
const seeds = Number(process.argv[4] ?? 12);
// Human-ish bot: think every REACT s, break wind-ups with chance BREAK, aim error ±AIM/2 rad.
const POLICY = process.env.POLICY ?? 'stock'; // 'stock' fills the bag first, 'asap' throws on every catch
const REACT = Number(process.env.REACT ?? 0.4), BREAK = Number(process.env.BREAK ?? 0.45), AIM = Number(process.env.AIM ?? 0.14);
// Boss mechanisms: hook a ready 泄压阀 / an unlit 吊灯 with chance USE per think, and cut the 吸油线 by
// flinging an ore across it. MECH=0 turns this off (the bot then plays like before the mechanisms existed).
const MECH = process.env.MECH !== '0', USE = Number(process.env.USE ?? 0.6);
// Chapter-end decks per class, copied from tools/build-v3-sim.mjs (cards only; items there are v3 ids).
const BUILDS = {
  hammer: [
    { add: [], up: [], items: [], gold: 0 },
    { add: ['h_quake', 'h_breaker', 'h_cinder'], up: ['h_prime'], items: ['it_ember', 'it_steel'], gold: 120 },
    { add: ['h_tremor', 'h_bearing', 'h_ignite'], up: ['strike', 'h_quake'], remove: ['guard'], items: ['it_crackwedge', 'it_giant'], gold: 250 },
    { add: ['h_rift', 'h_avalanche', 'h_kindle'], up: ['h_breaker', 'h_bearing', 'strike'], remove: ['strike'], items: ['my_gravity', 'it_bearing'], gold: 380 },
  ],
  scout: [
    { add: [], up: [], items: [], gold: 0 },
    { add: ['s_chain', 's_quick', 's_wolves'], up: ['s_double'], items: ['it_bounce', 'it_bearing'], gold: 120 },
    { add: ['s_light', 's_rhythm', 's_static'], up: ['strike', 's_chain'], remove: ['guard'], items: ['it_twin', 'it_wire'], gold: 250 },
    { add: ['s_thousand', 's_alpha', 's_recall'], up: ['s_wolves', 's_rhythm', 'strike'], remove: ['strike'], items: ['my_echo', 'it_split'], gold: 380 },
  ],
  keeper: [
    { add: [], up: [], items: [], gold: 0 },
    { add: ['k_stake', 'k_recoil', 'k_sink'], up: ['k_anchor'], items: ['it_frost', 'it_helmet'], gold: 120 },
    { add: ['k_opening', 'k_warm', 'k_chains'], up: ['strike', 'k_stake'], items: ['it_steel', 'it_crackwedge'], gold: 250 },
    { add: ['k_titan', 'k_eternal', 'k_mutual'], up: ['k_recoil', 'k_opening', 'strike'], remove: ['guard'], items: ['my_saintlamp', 'it_pierce'], gold: 380 },
  ],
  ledger: [
    { add: [], up: [], items: [], gold: 0 },
    { add: ['l_bid', 'l_fuse', 'l_purse'], up: ['l_assay'], items: ['it_mark', 'it_lens'], gold: 120 },
    { add: ['l_appraise', 'l_compound', 'l_order'], up: ['strike', 'l_bid'], remove: ['guard'], items: ['it_fuse', 'it_burst'], gold: 250 },
    { add: ['l_gavel', 'l_chainmine', 'l_grand'], up: ['l_fuse', 'l_compound', 'strike'], items: ['my_midas', 'it_steel'], gold: 380 },
  ],
};
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
let main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
main = main.replace(/const ORE_BAG_SIZE = \d+;/, `const ORE_BAG_SIZE = ${bag};`)
  .replace(/const ORE_BAG_SLAG = \d+;/, `const ORE_BAG_SLAG = ${slagCap};`);
// ENDLESS='{ hp: 0.2, dmg: 0.1, speed: 0.04, speedMax: 0.2, gold: 30 }' tries other 无尽 step sizes
if (process.env.ENDLESS) main = main.replace(/const ENDLESS = \{[^}]*\};/, `const ENDLESS = ${process.env.ENDLESS};`);
if (process.env.BOSS_SUPPLY) main = main.replace(/  boss: \{ saleOresPerPit[^\n]*\n/, `  boss: ${process.env.BOSS_SUPPLY},\n`);

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    function botRandom(seed) {
      let s = seed >>> 0;
      return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    }
    const CHARS = DEFAULT_CHARACTERS;
    const NEW_MECH = () => ({ valve: 0, lampLit: 0, cut: 0, denCollapse: 0, armorBreak: 0, resonate: 0, toll: 0 });
    let mechHits = NEW_MECH();
    const applyWorldEventsBase = applyWorldEvents;
    applyWorldEvents = function (events, ...rest) {
      for (const e of events ?? []) {
        if (e.type in mechHits) mechHits[e.type]++;
        if (e.type === 'bellRing' && e.resonate && encounter.world?.boss?.toll) mechHits.resonate++;
      }
      return applyWorldEventsBase(events, ...rest);
    };
    const bossArmorBase = worldBossArmor;
    worldBossArmor = function (m, e, p) { if (e.type === 'armorBreak') mechHits.armorBreak++; return bossArmorBase(m, e, p); };
    const bossTollBase = worldBossToll;
    worldBossToll = function (m, e) { mechHits.toll++; return bossTollBase(m, e); };
    // 指定这间 Boss 房是哪一位（正常游戏按种子二选一）
    let forceBoss = null;
    const generateRoomBase = World.generateRoom;
    World.generateRoom = opts => generateRoomBase(opts.room === 'boss' && forceBoss ? { ...opts, boss: forceBoss } : opts);
    function runBoss(stage, count, seed, bossId) {
      forceBoss = bossId;
      initGame(count, false, seed);
      const players = getOccupiedPlayers();
      players.forEach((p, i) => {
        configureMiner(p, 'character', CHARS[(i + seed) % CHARS.length]);
        // Boss of chapter N = deck at the end of chapter N (BUILDS[1..N]).
        if (process_decks) for (let k = 1; k <= (LOOP ? 3 : stage + 1); k++) {
          const b = BUILDS[p.character]?.[k];
          if (!b) continue;
          for (const id of b.add) p.deck.push({ id, up: false });
          for (const id of b.remove ?? []) { const at = p.deck.findIndex(c => c.id === id && !c.up); if (at >= 0) p.deck.splice(at, 1); }
          for (const id of b.up) { const at = p.deck.findIndex(c => c.id === id && !c.up); if (at >= 0) p.deck[at].up = true; }
        }
      });
      startRun();
      while (ridingLift()) update(1 / 60);
      chapter.stage = stage;
      chapter.loop = LOOP;
      chapter.route = generateRoute(routeSeed(), stage);
      chapter.current = chapter.route.find(n => n.id === 'boss') ?? { id: 'boss', type: 'boss' };
      delete chapter.current.training;
      startEncounter('boss');
      const rnd = botRandom(seed * 7919 + stage * 31 + count);
      const nextThink = new Map();
      const startOil = players.map(p => p.oil);
      const boss = monsters.find(m => m.rank === 'boss');
      const bossHp = boss.maxHp;
      let t = 0;
      const LIMIT = 240;
      mechHits = NEW_MECH();
      let tetherWas = null;
      while (t < LIMIT) {
        const tether = encounter.world?.boss?.tetherSlot;
        if (tetherWas != null && tether == null && !slots[tetherWas]?.player?.downed) mechHits.cut++;
        tetherWas = tether ?? null;
        for (const p of getAliveOccupiedPlayers()) {
          if ((nextThink.get(p.slot) ?? 0) > t) continue;
          nextThink.set(p.slot, t + REACT * (0.75 + rnd() * 0.5));
          think(p, rnd);
        }
        update(1 / 60);
        t += 1 / 60;
        if (!boss.alive || chapter.phase !== 'combat' || getAliveOccupiedPlayers().length === 0) break;
      }
      const stats = Object.values(encounter.minerStats ?? {});
      return {
        win: !boss.alive,
        time: t,
        bossLeft: Math.max(0, boss.hp) / bossHp,
        oilLost: players.reduce((sum, p, i) => sum + Math.max(0, startOil[i] - p.oil), 0) / players.length,
        downed: players.filter(p => p.downed).length,
        blocks: stats.reduce((sum, s) => sum + s.blocks, 0),
        flings: players.reduce((sum, p) => sum + (p.flings ?? 0), 0),
        ...mechHits,
      };
    }
    function aimCast(p, x, y, rnd) {
      p.sweepPhase = sweepPhaseFor(Math.atan2(y - p.y, x - p.x) + (rnd() - 0.5) * AIM);
      castHook(p);
    }
    function playCards(p) {
      const s = p.deckState;
      if (!s || !canActWithCards(p)) return;
      for (let i = 0; i < s.hand.length; i++) {
        const before = s.hand.length;
        playBuildCard(p, i);
        if (s.hand.length !== before) return;
      }
    }
    // A point on the 吸油线 (boss → drained miner) at least 30 px below y, so a throw from y can reach it
    // going downward (throws are clamped to the lower half-plane).
    function tetherPoint(bossM, target, y) {
      if (bossM.y < y + 30) return null;
      const s = Math.max(0.15, Math.min(0.85, (y + 40 - target.y) / (bossM.y - target.y)));
      return { x: target.x + (bossM.x - target.x) * s, y: target.y + (bossM.y - target.y) * s };
    }
    function cutTether(p, rnd) {
      const room = encounter.world, b = room?.boss;
      const target = slots[b?.tetherSlot]?.player;
      const bossM = monsters.find(m => m.alive && m.worldBoss);
      if (!target || target.downed || !bossM || combatTime < p.flingReadyAt) return false;
      const h = p.hook;
      // Fling the ore being reeled from where the hook is (works for the drained miner too)
      if (h?.state === 'reel' && canFlingReelingOre(p, h)) {
        const at = tetherPoint(bossM, target, h.y);
        if (!at) return false;
        p.aimSource = 'keyboard';
        p.facing = Math.atan2(at.y - h.y, at.x - h.x) + (rnd() - 0.5) * AIM;
        flingOrThrow(p);
        return true;
      }
      // Another miner throws a held ore across the line from their own spot
      if (!h && target !== p && p.holding) {
        const at = tetherPoint(bossM, target, p.y);
        if (!at) return false;
        p.aimSource = 'keyboard';
        p.facing = Math.atan2(at.y - p.y, at.x - p.x) + (rnd() - 0.5) * AIM;
        flingOrThrow(p);
        return true;
      }
      return false;
    }
    function bossDevice(p) {
      const room = encounter.world;
      if (!room?.boss) return null;
      const pit = slots[p.slot];
      return room.mechanisms.find(m => ((m.kind === 'valve' && room.time >= m.state.readyAt) ||
        (m.kind === 'lamp' && room.dark && room.time >= m.state.litUntil &&
          !room.mechanisms.some(o => o.kind === 'lamp' && o.state.litUntil > room.time)) ||
        (m.kind === 'ratden' && !m.state.gone) ||
        (m.kind === 'bell' && m.chime && room.boss.toll && room.time >= m.state.readyAt)) &&
        inHookArc(p, m.x, m.y) && hasClearHookPath(pit, m.x, m.y));
    }
    function think(p, rnd) {
      if (p.downed) return;
      playCards(p);
      if (MECH && cutTether(p, rnd)) return;
      if (p.hook) return;
      const foes = monsters.filter(m => m.alive && !m.worldIntangible);
      const boss = foes.find(m => m.rank === 'boss');
      const threat = foes.filter(m => m.state === 'windup' && m.targetSlot === p.slot && inHookArc(p, m.x, m.y) &&
        hasClearHookPath(slots[p.slot], m.x, m.y)).sort((a, b) => b.windup / b.windupMax - a.windup / a.windupMax)[0];
      if (threat && !whiffLocked(p) && rnd() < BREAK) return aimCast(p, threat.x, threat.y, rnd);
      const device = MECH && !whiffLocked(p) && bossDevice(p);
      if (device && rnd() < USE) return aimCast(p, device.x, device.y, rnd);
      const pit = slots[p.slot];
      const reachable = ores.filter(o => o.alive && !o.pedestal && hasClearHookPath(pit, o.x, o.y));
      const n = p.oreBag?.length ?? 0;
      p.unloading = POLICY === 'asap' || n >= ORE_BAG_SIZE || (p.unloading && n > 1) || (n > 0 && !reachable.length);
      const keep = POLICY !== 'asap' && ORE_BAG_SIZE > 1 && reachable.length ? 1 : 0;
      if (p.holding && p.unloading && n > keep && combatTime >= p.flingReadyAt) {
        const target = boss ?? foes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
        if (target) {
          p.aimSource = 'keyboard';
          p.facing = Math.atan2(target.y - p.y, target.x - p.x) + (rnd() - 0.5) * AIM;
          flingOrThrow(p);
          return;
        }
      }
      if (whiffLocked(p)) return;
      // 渣甲块优先：甩回去伤害高、一下敲掉一块甲
      const ore = reachable
        .sort((a, b) => (b.type.worldArmor ? 1 : 0) - (a.type.worldArmor ? 1 : 0) ||
          Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (ore) aimCast(p, ore.x, ore.y, rnd);
    }
    const rows = [];
    const POOL = [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']];
    for (const stage of [0, 1, 2]) for (const [k, bossId] of POOL[stage].entries()) {
      if ((WHICH === 'first' && k) || (WHICH === 'second' && !k)) continue;
      for (const count of [1, 2]) {
        const runs = [];
        for (let seed = 1; seed <= SEEDS; seed++) runs.push(runBoss(stage, count, seed * 101 + stage, bossId));
        rows.push({ stage, count, runs, bossId });
      }
    }
    rows;
  `,
].join('\n'), { filename: 'boss-bag-sim.js' });

const rows = game.runInContext(createContext({ BUILDS, MinerBuildV3Cards: MinerBuildV3, MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, WHICH: process.env.BOSS ?? 'all', SEEDS: seeds, REACT, BREAK, AIM, POLICY, MECH, USE, LOOP: Number(process.env.LOOP ?? 0), process_decks: process.env.DECKS !== 'starter' }));
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
console.log(`ore bag ${bag}, slag cap ${slagCap}, ${seeds} seeds per row, policy ${POLICY}, decks ${process.env.DECKS === 'starter' ? 'starter' : 'chapter-end'}, react ${REACT}s, break ${BREAK}, aim ±${AIM / 2}, ` +
  (MECH ? `mechanisms on (use ${USE})` : 'mechanisms off'));
console.log('boss  players  win   kill-time(med)  boss-hp-left(med)  oil-lost(avg)  downed  blocks  throws  valve/lamp/cut  den/slab/rung/toll');
for (const { stage, count, runs, bossId } of rows) {
  const wins = runs.filter(r => r.win);
  const avg = key => runs.reduce((s, r) => s + r[key], 0) / runs.length;
  console.log(`ch${stage + 1}   ${count}P       ${String(Math.round(wins.length / runs.length * 100)).padStart(3)}%  ` +
    `${wins.length ? median(wins.map(r => r.time)).toFixed(0).padStart(5) + ' s' : '    —  '}         ` +
    `${(median(runs.map(r => r.bossLeft)) * 100).toFixed(0).padStart(3)}%              ${avg('oilLost').toFixed(0).padStart(4)}         ` +
    `${avg('downed').toFixed(2)}    ${avg('blocks').toFixed(1).padStart(4)}   ${avg('flings').toFixed(0).padStart(4)}    ` +
    ['valve', 'lampLit', 'cut'].map(k => avg(k).toFixed(1)).join(' / ') + '   ' +
    ['denCollapse', 'armorBreak', 'resonate', 'toll'].map(k => avg(k).toFixed(1)).join(' / ') + '  ' + bossId);
}
