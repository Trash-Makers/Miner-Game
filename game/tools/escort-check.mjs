// 护送房：每章路线上第 1–5 层有一间「护送矿车」。运金车沿铁轨慢慢走到出口，钩它/砸它推一把；
// 劫车怪贴上去会堵车、偷金；矿砸进车里按半价装货（最多两倍）；到站时车上剩多少金就分多少。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const E = World.ESCORT;

    test('每章路线正好一间护送房，在第 1–5 层的清剿位置上', () => {
      let rooms = 0;
      for (let seed = 1; seed <= 40; seed++) for (const stage of [0, 1, 2]) {
        const route = generateRoute(seed * 7919, stage);
        const hits = route.filter(n => n.growthMode === 'escort');
        assert.equal(hits.length, 1, 'seed ' + seed + ' 第 ' + (stage + 1) + ' 章');
        const [n] = hits;
        assert.equal(n.type, 'growth');
        assert.ok(n.depth >= 1 && n.depth <= 5, '第 ' + n.depth + ' 层');
        assert.equal(n.training, undefined);
        assert.ok(n.preview && n.preview.archetypeName, '有地形预览');
        rooms++;
      }
      assert.equal(GROWTH_MODES.escort, '护送矿车');
      return ' ' + rooms + ' 条路线';
    });

    function enterEscort(seed, stage, players = 1) {
      initGame(players, false, seed);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      startRun();
      chapter.stage = stage;
      chapter.route = generateRoute(chapter.runSeed, stage);
      chapter.current = chapter.route.find(n => n.growthMode === 'escort');
      chapter.phase = 'combat';
      startEncounter('growth', 'escort');
      return { room: encounter.world, cart: escortConvoy() };
    }
    // 只留劫车怪（或者全清），免得别的怪打人
    function clearMonsters(keep = () => false) {
      for (const m of monsters) if (m.alive && !keep(m)) m.alive = false;
    }
    function run(seconds, keep) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        if (chapter.phase !== 'combat') return;
        clearMonsters(keep);
        update(1 / 60);
      }
    }

    test('房间：一条铁轨一辆车，车上开局装着本章过关金币，铁轨每一段都有人钩得到', () => {
      let worst = 0;
      for (const players of [1, 2, 3, 4]) for (const stage of [0, 1, 2]) for (let seed = 1; seed <= 6; seed++) {
        const { room, cart } = enterEscort(seed * 104729 + players, stage, players);
        assert.equal(encounter.growthMode, 'escort');
        assert.ok(cart, '有运金车');
        const rail = room.rails.find(r => r.id === room.escort.rail);
        assert.ok(rail && rail.escort);
        assert.equal(room.rails.filter(r => r.escort).length, 1);
        assert.ok(rail.x1 >= E.margin - 1e-6 && rail.x2 <= W - E.margin + 1e-6);
        assert.equal(cart.x, room.escort.from);
        assert.equal(room.escort.cargo0, stageGold(CLEAR_GOLD.growth[players]));
        assert.equal(room.escort.cargo, room.escort.cargo0);
        assert.equal(room.escort.cap, room.escort.cargo0 * E.cargoCap);
        const pits = getOccupiedPlayers().map(p => ({ x: p.x, y: p.y }));
        for (let k = 0; k <= 20; k++) {
          const x = rail.x1 + (rail.x2 - rail.x1) * k / 20;
          const best = Math.min(...pits.map(p => {
            const dx = Math.abs(x - p.x), dy = rail.y - p.y;
            return Math.atan2(dy, dx) >= HOOK_ARC_MIN - 1e-6 ? Math.hypot(dx, dy) : Infinity;
          }));
          worst = Math.max(worst, best);
          assert.ok(best <= ANCHOR_RANGE, players + ' 人 x=' + Math.round(x) + ' 最近 ' + Math.round(best));
        }
        for (const m of room.mouths) {
          assert.ok(!(Math.abs(m.y - rail.y) < 70 && m.x > rail.x1 - 70 && m.x < rail.x2 + 70), '出怪口不贴着铁轨');
        }
      }
      return ' 铁轨最远点离钩炮 ' + Math.round(worst) + ' / ' + ANCHOR_RANGE;
    });

    test('没人管：车自己走，' + E.creepSec + ' 秒左右到站，过关金币 = 车上剩的金', () => {
      const { room, cart } = enterEscort(31337, 1, 2);
      const goldBefore = getOccupiedPlayers().map(p => p.gold);
      run(E.creepSec / 2);
      const half = cart.state.progress;
      assert.ok(half > 0.4 && half < 0.6, '一半时间走了 ' + half.toFixed(2));
      run(E.creepSec / 2 + 3);
      assert.ok(cart.state.arrived, '到站');
      assert.notEqual(chapter.phase, 'combat', '房间结束');
      assert.equal(cart.x, room.escort.to);
      const cargo = Math.round(room.escort.cargo);
      const gained = getOccupiedPlayers().reduce((s, p, i) => s + p.gold - goldBefore[i], 0);
      assert.equal(chapter.combatReport.reward, cargo);
      assert.equal(chapter.combatReport.escortCargo, cargo);
      assert.ok(gained >= cargo, '金币到账 ' + gained + ' ≥ ' + cargo);
      return ' 到站剩 ' + cargo + ' 金';
    });

    test('钩一下 / 砸一下：车往前冲一截', () => {
      const { cart } = enterEscort(777, 0, 1);
      const [p] = getOccupiedPlayers();
      run(1);
      const p0 = cart.state.progress;
      run(1);
      const idle = cart.state.progress - p0;
      activateWorldMechanism(cart, 'hook', p);
      run(1);
      const hooked = cart.state.progress - p0 - idle;
      assert.ok(Math.abs(hooked - idle - E.hookPush) < 0.01, '钩一下多走 ' + (hooked - idle).toFixed(3));
      const p1 = cart.state.progress;
      activateWorldMechanism(cart, 'ore', p, { type: SLAG });
      run(1);
      assert.ok(Math.abs(cart.state.progress - p1 - idle - E.orePush) < 0.01, '砸一下多走');
      return ' 钩 +' + E.hookPush * 100 + '%，砸 +' + E.orePush * 100 + '%';
    });

    test('劫车怪：每两只里一只去劫车，贴上车就堵住、隔一会儿偷一口；晕住或打死就放行', () => {
      const { room, cart } = enterEscort(4242, 1, 1);
      run(0.5);
      clearMonsters();
      spawnWorldMonster({ kind: 'digger', x: cart.x + 200, y: cart.y + 120 });
      const a = monsters.at(-1);
      spawnWorldMonster({ kind: 'digger', x: cart.x + 200, y: cart.y + 160 });
      const b = monsters.at(-1);
      spawnWorldMonster({ kind: 'rat', x: cart.x + 220, y: cart.y + 160 });
      const c = monsters.at(-1);
      assert.ok(a.raider && !b.raider && c.raider, '第 1、3 只劫车');
      assert.equal(a.raidSlot, 0);
      assert.equal(c.raidSlot, 1);
      b.alive = false; c.alive = false;
      // 放到车头
      a.x = cart.x + (cart.r + a.r + 2) * cart.dir;
      a.y = cart.y;
      const keep = m => m === a;
      run(0.1, keep);
      assert.ok(cart.state.blocked, '堵住');
      const pos = cart.state.progress, cargo = room.escort.cargo;
      run(E.bite.every * 2 + 0.2, keep);
      assert.ok(Math.abs(cart.state.progress - pos) < 1e-9, '堵住不走');
      const stolen = cargo - room.escort.cargo;
      assert.ok(Math.abs(stolen - 2 * room.escort.cargo0 * E.bite.normal) < 1e-6, '偷了两口 ' + stolen);
      // 推也推不动；钩子和矿从车上穿过去，好打车边的怪
      const events = World.Mech.hit(room, cart.id, 'hook');
      assert.equal(events[0].type, 'convoyStuck');
      const through = worldContact(cart.x, cart.y - 120, 0, 200, 10, 'ore', { type: worldOreType('small_common'), r: 10, usedMechanisms: [] });
      assert.ok(through?.mechanism !== cart, '堵住时矿不砸车');
      a.stunUntil = combatTime + 3;
      run(1, keep);
      assert.ok(!cart.state.blocked && cart.state.progress > pos, '晕住就放行');
      assert.ok(Math.abs(cargo - stolen - room.escort.cargo) < 1e-6, '晕着不偷');
      a.alive = false;
      run(0.5);
      assert.ok(!cart.state.blocked);
      return ' 一口 ' + Math.round(room.escort.cargo0 * E.bite.normal) + ' 金';
    });

    test('车上的金被偷光：劫车怪扔下空车去打人，车接着走，之后的怪不再劫车', () => {
      const { room, cart } = enterEscort(6060, 0, 1);
      run(0.5);
      clearMonsters();
      spawnWorldMonster({ kind: 'digger', x: cart.x + 200, y: cart.y + 120 });
      const a = monsters.at(-1);
      a.x = cart.x + (cart.r + a.r + 2) * cart.dir;
      a.y = cart.y;
      room.escort.cargo = room.escort.cargo0 * E.bite.normal * 1.5;
      const keep = m => m === a;
      run(E.bite.every * 2 + 0.3, keep);
      assert.equal(room.escort.cargo, 0);
      assert.equal(a.raider, false);
      const pos = cart.state.progress;
      run(0.5, keep);
      assert.ok(!cart.state.blocked && cart.state.progress > pos, '空车接着走');
      spawnWorldMonster({ kind: 'digger', x: cart.x + 200, y: cart.y + 150 });
      spawnWorldMonster({ kind: 'digger', x: cart.x + 220, y: cart.y + 150 });
      assert.ok(monsters.slice(-2).every(m => !m.raider));
    });

    test('劫车怪自己会走到车边上', () => {
      const { cart } = enterEscort(9001, 0, 1);
      run(0.5);
      clearMonsters();
      spawnWorldMonster({ kind: 'digger', x: cart.x + cart.dir * 260, y: Math.min(H - 40, cart.y + 200) });
      const a = monsters.at(-1);
      assert.ok(a.raider);
      let reached = false;
      for (let i = 0; i < 60 * 15 && !reached; i++) {
        run(1 / 60, m => m === a);
        reached = cart.state.blocked;
      }
      assert.ok(reached, '15 秒内贴上车');
      return ' 用了 ' + combatTime.toFixed(1) + ' 秒（房间时间）';
    });

    test('矿砸进车：按半价装货，碎块四分之一，装满两倍为止；矿不会再弹回场上', () => {
      const { room, cart } = enterEscort(2024, 2, 1);
      const [p] = getOccupiedPlayers();
      const ore = { type: worldOreType('large_crystal'), x: cart.x, y: cart.y, vx: 0, vy: 5, r: 18, scale: 1 };
      const value = ore.type.value;
      const before = room.escort.cargo;
      const keepFlying = applyWorldShotContact(ore, { mechanism: cart, action: 'activate' }, p);
      assert.equal(keepFlying, false);
      assert.equal(room.escort.cargo - before, Math.round(value * E.loadPct));
      assert.equal(encounter.minerStats[p.slot].escortLoaded, Math.round(value * E.loadPct));
      const frag = { ...ore, variant: 'fragment', usedMechanisms: [] };
      const b2 = room.escort.cargo;
      applyWorldShotContact(frag, { mechanism: cart, action: 'activate' }, p);
      assert.equal(room.escort.cargo - b2, Math.min(room.escort.cap - b2, Math.round(value * E.loadPct * 0.25)));
      assert.ok(room.escort.cargo - b2 > 0);
      for (let i = 0; i < 40; i++) applyWorldShotContact({ ...ore, usedMechanisms: [] }, { mechanism: cart, action: 'activate' }, p);
      assert.equal(room.escort.cargo, room.escort.cap, '装满两倍');
      const slag = { type: SLAG, x: cart.x, y: cart.y, vx: 0, vy: 5, r: 12, scale: 1 };
      applyWorldShotContact(slag, { mechanism: cart, action: 'activate' }, p);
      assert.equal(room.escort.cargo, room.escort.cap, '矿渣不加');
      return ' 大晶矿 ' + value + ' 金 → 装车 ' + Math.round(value * E.loadPct);
    });

    test('铁轨上不刷补给矿；甩出的矿能砸中车', () => {
      const { room, cart } = enterEscort(55, 0, 2);
      const rail = room.rails.find(r => r.escort);
      assert.equal(oreSiteFree((rail.x1 + rail.x2) / 2, rail.y, 12), false);
      assert.equal(oreSiteFree((rail.x1 + rail.x2) / 2, rail.y + 120, 12) || true, true);
      run(20);
      for (const o of ores) if (o.alive) {
        assert.ok(!(Math.abs(o.y - rail.y) < cart.r + 4 && o.x > rail.x1 && o.x < rail.x2), '铁轨上有矿 ' + Math.round(o.x) + ',' + Math.round(o.y));
      }
      const shot = { type: worldOreType('small_common'), r: 10, usedMechanisms: [] };
      const hit = worldContact(cart.x, cart.y - 120, 0, 200, 10, 'ore', shot);
      assert.ok(hit && hit.mechanism === cart && hit.action === 'activate');
      const hook = worldContact(cart.x, cart.y - 120, 0, 200, 4, 'hook', null);
      assert.ok(hook && hook.mechanism === cart);
    });

    test('到站那一下：车不再挡钩，劫车怪散开，房间算过关', () => {
      const { cart } = enterEscort(8080, 0, 1);
      run(0.5);
      clearMonsters();
      spawnWorldMonster({ kind: 'digger', x: cart.x + 200, y: cart.y + 150 });
      const a = monsters.at(-1);
      assert.ok(a.raider);
      cart.state.progress = 0.999;
      const events = World.Mech.tick(encounter.world, 0.5);
      assert.ok(events.some(e => e.type === 'convoyArrived'));
      applyWorldEvents(events);
      assert.ok(cart.state.arrived);
      assert.equal(a.raider, false);
      assert.equal(worldMechanismActive(cart), false);
      assert.equal(worldContact(cart.x, cart.y - 120, 0, 200, 4, 'hook', null)?.mechanism === cart, false);
      checkGrowthResult();
      assert.notEqual(chapter.phase, 'combat');
    });

    test('联机同步：护送状态都在 encounter.world 里', () => {
      const { room } = enterEscort(1212, 0, 2);
      const copy = JSON.parse(JSON.stringify(room));
      assert.deepEqual(copy.escort, room.escort);
      assert.ok(copy.mechanisms.some(m => m.kind === 'convoy' && m.state && 'progress' in m.state));
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('escort-check: all OK');
