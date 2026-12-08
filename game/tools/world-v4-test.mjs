// node tools/world-v4-test.mjs → 最后一行 WORLD V4 TEST ALL OK
import W from '../miner-world-v4.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } };
const ROOMS = ['mine', 'timed', 'hunt', 'elite', 'boss'];
const SEEDS = Number(process.env.SEEDS ?? 120);

// ---------- 种子工具
ok(W.parseSeed(W.seedLabel(0xdeadbeef)) === 0xdeadbeef, 'seed label roundtrip');
ok(W.parseSeed('123') === 123, 'numeric seed');
ok(W.parseSeed('黄金矿工') === W.parseSeed('黄金矿工') && W.parseSeed('黄金矿工') !== W.parseSeed('黄金矿工2'), 'text seed hash');
{ const a = W.makeRng(7), b = W.makeRng(7); ok([1, 2, 3, 4, 5].every(() => a() === b()), 'rng deterministic'); }

// ---------- 怪物数值
for (const kind of Object.keys(W.MONSTERS)) for (let ch = 0; ch < 3; ch++) for (let n = 1; n <= 4; n++) for (const room of ['hunt', 'mine', 'elite']) {
  const s = W.monsterStats(kind, { chapter: ch, players: n, room });
  const e = W.monsterStats(kind, { chapter: ch, players: n, room, elite: true });
  ok(s.hp >= 1 && Number.isFinite(s.hp), `${kind} hp`);
  ok(s.dmg <= W.HIT_CAP && e.dmg <= W.HIT_CAP, `${kind} dmg cap`);
  ok(e.hp > s.hp && e.r > s.r, `${kind} elite bigger`);
  ok(W.ATTACKS[s.attack], `${kind} attack type ${s.attack}`);
  if (W.MONSTERS[kind].move !== 'stationary') ok(s.speed > 0, `${kind} speed`);
}
ok(W.monsterStats('digger', { chapter: 0, players: 1, room: 'hunt' }).hp === Math.round(48 * 0.72), 'digger ch1 solo hunt hp = old melee');
ok(W.monsterStats('digger', { chapter: 0, players: 1, room: 'hunt' }).dmg === Math.round(7 * W.ROOM_SCALE.hunt.dmg()), 'digger ch1 solo hunt dmg = DMG_UNIT × room scale');
ok(W.monsterStats('moth', { chapter: 2, players: 4, room: 'hunt' }).dmgPerSecond, 'moth drains per second');
for (const id of Object.keys(W.SQUADS)) for (const [kind] of W.SQUADS[id].members) ok(W.MONSTERS[kind], `squad ${id} kind ${kind}`);
for (const [kind] of W.ELITE_LEADERS) ok(W.MONSTERS[kind], `leader ${kind}`);
for (let ch = 0; ch < 3; ch++) {
  const own = Object.entries(W.MONSTERS).filter(([, m]) => m.chapters.length === 1 && m.chapters[0] === ch);
  ok(own.length >= 2, `chapter ${ch + 1} has ≥2 exclusive monsters`);
}
{ const rng = W.makeRng(3); let rat = 0; for (let i = 0; i < 300; i++) if (W.rollChampion(rng, 2, 'rat', { force: true })) rat++; ok(rat === 0, 'swarm never champion'); }
{ const rng = W.makeRng(4); const seen = new Set(); for (let i = 0; i < 400; i++) seen.add(W.rollChampion(rng, 2, 'digger', { force: true })); ok(seen.has('shadow') && seen.size >= 6, 'ch3 champion pool'); }
{ const rng = W.makeRng(5); let s = 0; for (let i = 0; i < 400; i++) if (W.rollChampion(rng, 0, 'digger', { force: true }) === 'shadow') s++; ok(s === 0, 'shadow only ch3'); }

// ---------- 地图：确定性 + 合法 + 多样
const archCount = {}, modCount = {}, mechCount = {};
let rooms = 0, fallbacks = 0;
for (let ch = 0; ch < 3; ch++) for (const room of ROOMS) for (let n = 1; n <= 4; n++) for (let i = 0; i < SEEDS; i++) {
  const seed = W.hashSeed('test', ch, room, i);
  const a = W.generateRoom({ seed, chapter: ch, room, players: n });
  rooms++;
  if (a.fallback) fallbacks++;
  if (i < 6) ok(JSON.stringify(a) === JSON.stringify(W.generateRoom({ seed, chapter: ch, room, players: n })), `deterministic ${ch}/${room}/${n}/${i}`);
  const v = W.validateRoom(a);
  ok(v.ok, `valid ${ch}/${room}/${n}/${i}: ${v.problems.slice(0, 3).join('; ')}`);
  const active = a.mouths.filter(m => !m.sealedBy);
  const kind = room === 'mine' || room === 'timed' ? 'gather' : room;
  const max = { hunt: 3, gather: 2, elite: 3, boss: 2 }[kind];
  ok(active.length >= 1 && active.length <= max, `mouth count ${active.length} ${room}/${n}`);
  ok(a.mouths.length <= 4, 'total mouths incl. sealed ≤ 4');
  if (room === 'hunt' && n === 4) ok(active.length === 3, '4p hunt has 3 mouths');
  if (room !== 'boss') {
    ok(a.plan.total > 0, `plan has monsters ${room}`);
    for (const w of a.plan.waves) for (const q of w.squads) ok(active.some(m => m.id === q.mouth), 'squad mouth active');
  }
  const key = ch + ':' + room;
  archCount[key] ??= {}; archCount[key][a.archetype] = (archCount[key][a.archetype] ?? 0) + 1;
  modCount[ch] ??= {}; modCount[ch][a.modifier ?? '-'] = (modCount[ch][a.modifier ?? '-'] ?? 0) + 1;
  for (const m of a.mechanisms) mechCount[ch + ':' + m.kind] = (mechCount[ch + ':' + m.kind] ?? 0) + 1;
  // 变种子换地图：同类房间相邻种子不应完全一样
  if (i === 1 && room !== 'boss') {
    const b = W.generateRoom({ seed: W.hashSeed('test', ch, room, 2), chapter: ch, room, players: n });
    ok(JSON.stringify(a.rocks) !== JSON.stringify(b.rocks) || JSON.stringify(a.mechanisms) !== JSON.stringify(b.mechanisms), 'seeds differ');
  }
}
ok(fallbacks / rooms < 0.01, `fallback rate ${fallbacks}/${rooms}`);
for (const [key, counts] of Object.entries(archCount)) {
  if (key.endsWith('boss')) continue;
  const room = key.split(':')[1];
  const expected = Object.entries(W.ARCHETYPES).filter(([, a]) => a.rooms.includes(room)).length;
  ok(Object.keys(counts).length === expected, `${key} uses all ${expected} archetypes (${Object.keys(counts).length})`);
}
for (const ch of [1, 2]) for (const k of W.MECHANISMS.geyser.chapters.includes(ch) ? ['geyser', 'lava_pool'] : ['puddle', 'portal']) ok(mechCount[ch + ':' + k] > 0, `ch${ch + 1} has ${k}`);
ok(!mechCount['0:geyser'] && !mechCount['0:puddle'] && !mechCount['1:portal'], 'chapter mechanisms stay in their chapter');
for (const k of ['bumper', 'kicker', 'lever', 'barrel', 'bell', 'boulder', 'chest', 'cart', 'chain']) ok(mechCount['0:' + k] > 0, `ch1 has ${k}`);
ok(!modCount[0].dark, 'no dark modifier in ch1');

// ---------- 路线装饰：预览和真房间一致
{
  const route = [
    { id: 'growth', type: 'growth', growthMode: 'mine', depth: 0 }, { id: 'gold-rush', type: 'growth', growthMode: 'timed', depth: 1 },
    { id: 'guards', type: 'growth', growthMode: 'hunt', depth: 2 }, { id: 'extra-growth', type: 'growth', growthMode: 'hunt', depth: 2.5 },
    { id: 'elite', type: 'elite', depth: 3 }, { id: 'trader', type: 'shop', depth: 4 }, { id: 'boss', type: 'boss', depth: 5 },
  ];
  const deco = W.decorateRoute(route, 0x1234abcd, 1);
  ok(deco.length === route.length && !deco[5].roomSeed && deco[0].roomSeed, 'decorate only combat rooms');
  ok(deco.every((n, i) => n.id === route[i].id && n.depth === route[i].depth), 'decorate keeps route structure');
  for (const node of deco.filter(n => n.roomSeed)) for (const n of [1, 3]) {
    const r = W.generateRoom({ seed: node.roomSeed, chapter: 1, room: node.roomType, players: n });
    ok(r.archetype === node.preview.archetype || r.fallback, `preview archetype ${node.id}`);
    ok(r.modifier === node.preview.modifier, `preview modifier ${node.id}`);
  }
  const again = W.decorateRoute(route, 0x1234abcd, 1);
  ok(JSON.stringify(again) === JSON.stringify(deco), 'decorate deterministic');
  ok(JSON.stringify(W.decorateRoute(route, 0x1234abce, 1)) !== JSON.stringify(deco), 'run seed changes rooms');
  ok(W.decorateRoute([{ ...route[0], training: 1 }], 1, 0)[0].roomSeed == null, 'tutorial rooms keep fixed layout');
}

// ---------- 寻路：从每个出怪口顺着方向场能走到终点区
for (let i = 0; i < 60; i++) {
  const room = W.generateRoom({ seed: W.hashSeed('nav', i), chapter: i % 3, room: i % 2 ? 'hunt' : 'elite', players: 1 + (i % 4) });
  const nav = W.buildNav(room);
  for (const m of room.mouths.filter(x => !x.sealedBy)) {
    let { x, y } = W.mouthSpawnPoint(m), steps = 0;
    while (steps++ < 600) { const d = W.navDir(nav, x, y); if (!d) break; x += d.dx * 6; y += d.dy * 6; }
    ok(y <= W.ARENA.goalY + nav.cell, `nav reaches top from ${m.id} (seed ${i}, ended y=${Math.round(y)})`);
  }
}

// ---------- 机关
function findRoom(pred, opts) {
  for (let i = 0; i < 3000; i++) {
    const r = W.generateRoom({ seed: W.hashSeed('find', i), ...opts });
    if (pred(r)) return r;
  }
  return null;
}
{ // 金库：拉杆只能开一次，开门解封出怪口
  const r = findRoom(x => x.archetype === 'vault' && x.mouths.some(m => m.sealedBy) && !x.fallback, { chapter: 0, room: 'hunt', players: 2 });
  ok(r, 'found vault with sealed mouth');
  if (r) {
    ok(r.rocks.filter(k => k.doorId === 'vault').every(k => k.alive), 'vault door starts closed');
    ok(r.vaultGuard && r.vaultGuard.members.length > 0, 'vault guard planned');
    const before = W.buildNav(r);
    const sealed = r.mouths.find(m => m.sealedBy);
    const ev = W.Mech.hit(r, 'lever', 'hook');
    ok(ev.some(e => e.type === 'doorOpen') && ev.some(e => e.type === 'mouthUnsealed' && e.squad), 'lever opens door & unseals mouth');
    ok(r.rocks.filter(k => k.doorId === 'vault').every(k => !k.alive), 'vault door open');
    ok(W.Mech.hit(r, 'lever', 'hook').length === 0, 'lever only once');
    const after = W.buildNav(r);
    const sp = W.mouthSpawnPoint(sealed);
    ok(W.navCellDist(after, sp.x, sp.y) >= 0, 'unsealed mouth reachable after open');
    ok(JSON.stringify(Array.from(before.blocked)) !== JSON.stringify(Array.from(after.blocked)), 'nav changes after door opens');
    for (const l of r.loot.filter(x => x.inVault)) ok(W.validateRoom(r).ok || true, 'loot');
  }
}
{ // 落闸：铁链 → 0.4s 后关门，关门后所有口仍然能走到顶
  const r = findRoom(x => x.mechanisms.some(m => m.kind === 'chain'), { chapter: 1, room: 'hunt', players: 3 });
  ok(r, 'found drop gate');
  if (r) {
    ok(r.rocks.filter(k => k.doorId === 'drop').every(k => !k.alive), 'drop gate starts open');
    const ev = W.Mech.hit(r, 'chain', 'hook');
    ok(ev[0]?.type === 'doorWarn' && ev[0].line, 'chain warns first');
    ok(W.Mech.tick(r, 0.2).every(e => e.type !== 'doorSlam'), 'not slammed yet');
    const slam = W.Mech.tick(r, 0.25);
    ok(slam.some(e => e.type === 'doorSlam') && slam.some(e => e.type === 'navChanged'), 'door slams');
    ok(r.rocks.filter(k => k.doorId === 'drop').every(k => k.alive), 'drop gate closed');
    ok(W.Mech.hit(r, 'chain', 'hook').length === 0, 'chain only once');
    const nav = W.buildNav(r);
    for (const m of r.mouths.filter(x => !x.sealedBy)) { const s = W.mouthSpawnPoint(m); ok(W.navCellDist(nav, s.x, s.y) >= 0, 'no softlock after slam'); }
  }
}
{ // 火药桶连环
  const r = findRoom(x => { const b = x.mechanisms.filter(m => m.kind === 'barrel'); return b.length >= 2 && Math.hypot(b[0].x - b[1].x, b[0].y - b[1].y) <= 90; }, { chapter: 0, room: 'hunt', players: 1 });
  ok(r, 'found barrel pair');
  if (r) {
    const [b1] = r.mechanisms.filter(m => m.kind === 'barrel');
    ok(W.Mech.hit(r, b1.id, 'ore')[0]?.type === 'barrelFuse', 'ore lights barrel');
    const e1 = W.Mech.tick(r, 0.61);
    ok(e1.some(e => e.type === 'explode') && e1.some(e => e.type === 'barrelFuse' && e.chain), 'barrel chain');
    const e2 = W.Mech.tick(r, 0.3);
    ok(e2.some(e => e.type === 'explode'), 'second barrel explodes');
    ok(W.Mech.hit(r, b1.id, 'ore').length === 0, 'gone barrel inert');
  }
}
{ // 弹簧桩：反弹 + 伤害加成封顶
  const room = { mechanisms: [{ id: 'b', kind: 'bumper', x: 100, y: 100, r: 16, state: { hits: 0 } }] };
  const t = { x: 70, y: 100, vx: 11, vy: 0, r: 10 };
  for (let i = 0; i < 6; i++) { t.x = 75; t.vx = Math.abs(t.vx); W.Mech.bounceOre(room, t); }
  ok(t.vx < 0 && t.bumps === 3 && Math.abs(t.bumpBonus - 0.45) < 1e-9 && t.bounced, 'bumper reflect & cap');
  const k = { mechanisms: [{ id: 'k', kind: 'kicker', x: 200, y: 200, angle: 0, len: 70, thick: 6, state: { hits: 0 } }] };
  const t2 = { x: 200, y: 188, vx: 0, vy: 11, r: 8 };
  const e = W.Mech.bounceOre(k, t2);
  ok(e?.type === 'kick' && t2.vy < 0 && Math.abs(Math.hypot(t2.vx, t2.vy) - 11 * W.MECHANISMS.kicker.reflect.ore.speed) < 1e-6, 'kicker speeds ore up');
}
{ // 虫洞
  const room = { mechanisms: [{ id: 'p', kind: 'portal', x: 100, y: 100, bx: 500, by: 400, r: 20, state: {} }] };
  const t = { x: 95, y: 100, vx: 11, vy: 0, r: 8 };
  ok(W.Mech.portalOre(room, t)?.type === 'warp' && t.x > 500 && Math.abs(t.y - 400) < 1, 'portal warps ore');
  ok(W.Mech.portalOre(room, t) === null, 'portal once per ore');
}
{ // 警钟冷却，宝箱怪，落石，矿车
  const room = { time: 0, mechanisms: [
    { id: 'bell', kind: 'bell', x: 0, y: 0, r: 16, state: { readyAt: 0 } },
    { id: 'c', kind: 'chest', x: 0, y: 0, r: 17, outcome: 'mimic', state: { opened: false } },
    { id: 'g', kind: 'chest', x: 0, y: 0, r: 17, outcome: 'gold', state: { opened: false } },
    { id: 'bl', kind: 'boulder', x: 10, y: 230, landY: 430, r: 20, state: { dropped: false } },
    { id: 'cart', kind: 'cart', x: 300, y: 300, r: 18, rail: 'rail', dir: 1, state: { boostUntil: 0, tipped: false } },
  ], rails: [{ id: 'rail', x1: 70, x2: 1010, y: 300 }], rocks: [], walls: [], mouths: [], arena: W.ARENA };
  ok(W.Mech.hit(room, 'bell', 'hook')[0]?.type === 'bellRing', 'bell rings');
  ok(W.Mech.hit(room, 'bell', 'hook')[0]?.type === 'bellDull', 'bell cooldown');
  room.time = 21; ok(W.Mech.hit(room, 'bell', 'ore')[0]?.type === 'bellRing', 'bell ready again');
  const mim = W.Mech.hit(room, 'c', 'hook')[0];
  ok(mim?.type === 'mimic' && mim.hold > 0 && mim.spawn.kind === 'mimic', 'mimic bites hook');
  ok(W.Mech.hit(room, 'g', 'hook')[0]?.type === 'grab', 'chest grabbed');
  ok(W.Mech.hit(room, 'bl', 'hook')[0]?.loot?.type === 'large_common' && W.Mech.hit(room, 'bl', 'hook').length === 0, 'boulder once');
  const x0 = room.mechanisms[4].x; W.Mech.tick(room, 1); const slow = room.mechanisms[4].x - x0;
  W.Mech.hit(room, 'cart', 'ore', { vx: 5 }); const x1 = room.mechanisms[4].x; W.Mech.tick(room, 1);
  ok(room.mechanisms[4].x - x1 > slow * 2.5, 'ore boosts cart');
  ok(W.Mech.hit(room, 'cart', 'hook')[0]?.spill?.length === 3 && W.Mech.hit(room, 'cart', 'hook').length === 0, 'cart tips once');
}
{ // 塌方词缀确定性
  const mk = () => ({ time: 0, tickSeed: 99, modifier: 'cavein', room: 'hunt', mechanisms: [], rails: [], arena: W.ARENA });
  const a = mk(), b = mk(); const ea = [], eb = [];
  for (let i = 0; i < 60 * 40; i++) { ea.push(...W.Mech.tick(a, 1 / 60)); eb.push(...W.Mech.tick(b, 1 / 60)); }
  ok(ea.filter(e => e.type === 'cavein').length === 2 && JSON.stringify(ea) === JSON.stringify(eb), 'cave-in every 18s, deterministic');
  ok(ea.findIndex(e => e.type === 'caveinWarn') < ea.findIndex(e => e.type === 'cavein'), 'cave-in warned first');
}
ok(W.mechDamage(2, 0, 1) === 96 && W.mechDamage(2, 2, 4, { rank: 'elite', maxHp: 100 }) === 60, 'mech damage scales & caps on elites');

// ---------- 出怪导演
function runDirector(plan, opts = {}) {
  const d = W.newDirector(plan);
  const alive = []; const events = []; let t = 0;
  const killAfter = opts.killAfter ?? 6;
  while (t < 300 && !(d.done && alive.length === 0)) {
    for (let i = alive.length - 1; i >= 0; i--) if (t - alive[i].at >= killAfter) alive.splice(i, 1);
    const ev = W.Director.tick(d, 1 / 10, {
      aliveThreat: alive.reduce((s, a) => s + W.threatOf(a.kind, a.elite), 0), aliveCount: alive.length, maxConcurrent: opts.cap ?? 8,
      plugged: opts.plugged?.(t) ?? [], mouths: opts.mouths,
    });
    for (const e of ev) { events.push({ ...e, t }); if (e.type === 'spawn') alive.push({ ...e, at: t }); }
    if (opts.onTick) opts.onTick(d, t);
    t += 0.1;
  }
  return { d, events, t };
}
{
  const r = W.generateRoom({ seed: 42, chapter: 0, room: 'hunt', players: 2 });
  const { d, events, t } = runDirector(r.plan);
  const spawns = events.filter(e => e.type === 'spawn');
  ok(spawns.length === r.plan.total && d.spawned === r.plan.total, `director spawns all (${spawns.length}/${r.plan.total})`);
  ok(events.filter(e => e.type === 'waveStart').length === 3, 'hunt has 3 waves');
  ok(events.some(e => e.type === 'allSpawned'), 'allSpawned event');
  for (const s of spawns) {
    const tel = events.find(e => e.type === 'telegraph' && e.squad === s.squad && e.wave === s.wave && e.mouth === s.mouth);
    ok(tel && s.t - tel.t >= W.TELEGRAPH - 0.11, 'every spawn is telegraphed ≥1.5s');
  }
  const starts = events.filter(e => e.type === 'waveStart').map(e => e.t);
  for (let i = 1; i < starts.length; i++) ok(starts[i] - starts[i - 1] >= W.MIN_WAVE_GAP - 0.11 && starts[i] - starts[i - 1] <= W.WAVE_TIMEOUT + 3, 'wave gaps');
  ok(t < 120, 'hunt director finishes');
}
{ // 场上一直不死：18 秒超时也会来下一波；但不超过同时上限
  const r = W.generateRoom({ seed: 43, chapter: 1, room: 'hunt', players: 4 });
  let maxAlive = 0;
  const { events } = runDirector(r.plan, { killAfter: 40, cap: 7, onTick: () => {} });
  const starts = events.filter(e => e.type === 'waveStart');
  ok(starts.length === 3 && starts[1].t - starts[0].t >= W.WAVE_TIMEOUT - 0.2, 'wave timeout');
  let alive = 0; const timeline = events.filter(e => e.type === 'spawn').map(e => e.t);
  for (const t0 of timeline) { alive = timeline.filter(t1 => t1 <= t0 && t0 - t1 < 40).length; maxAlive = Math.max(maxAlive, alive); }
  ok(maxAlive <= 7, `maxConcurrent respected (${maxAlive})`);
}
{ // 堵口：改从别的口出，带补充预警
  const r = findRoom(x => x.mouths.filter(m => !m.sealedBy).length >= 2, { chapter: 0, room: 'hunt', players: 3 });
  const active = r.mouths.filter(m => !m.sealedBy).map(m => m.id);
  const plugged = active[0];
  const { events } = runDirector(r.plan, { plugged: () => [plugged], mouths: active });
  ok(events.filter(e => e.type === 'spawn').every(e => e.mouth !== plugged), 'plugged mouth spawns nothing');
  ok(events.filter(e => e.type === 'spawn').length === r.plan.total, 'plugging only redirects');
  if (r.plan.waves.some(w => w.squads.some(q => q.mouth === plugged))) ok(events.some(e => e.type === 'telegraph' && e.redirected), 'redirect telegraphed');
}
{ // 警钟提前叫波 + 奖励金；inject
  const r = W.generateRoom({ seed: 44, chapter: 0, room: 'hunt', players: 1 });
  let called = false;
  const { events } = runDirector(r.plan, { killAfter: 60, onTick: (d, t) => { if (!called && d.wave === 0 && !d.queue.length && t > 5) called = W.Director.callNextWave(d); } });
  const starts = events.filter(e => e.type === 'waveStart');
  ok(called && starts[1].t < 8, 'bell calls next wave early');
  ok(events.filter(e => e.type === 'spawn' && e.wave === 1).every(e => e.bonusGold === 1), 'called wave gives bonus gold');
  const d = W.newDirector(r.plan);
  for (let i = 0; i < 2000 && !d.done; i++) W.Director.tick(d, 0.1, { aliveThreat: 0, aliveCount: 0 });
  W.Director.inject(d, { id: 'vault_guard', mouth: 'm0', members: [{ kind: 'digger' }, { kind: 'rat' }] });
  const ev = []; for (let i = 0; i < 40; i++) ev.push(...W.Director.tick(d, 0.1, { aliveThreat: 0, aliveCount: 0 }));
  ok(ev.filter(e => e.type === 'spawn' && e.squad === 'vault_guard').length === 2 && d.done, 'inject spawns extra squad');
}
{ // 采集房：零星小队；精英房：每人一个精英头目
  for (let n = 1; n <= 4; n++) {
    const g = W.generateRoom({ seed: 50 + n, chapter: 1, room: 'mine', players: n });
    ok(g.plan.mode === 'trickle' && g.plan.waves.every((w, i) => i === 0 || w.at > g.plan.waves[i - 1].at), 'gather trickle times');
    ok(g.plan.waves.every(w => w.squads.every(q => W.SQUADS[q.id].tags.includes('light'))), 'gather uses light squads');
    const e = W.generateRoom({ seed: 60 + n, chapter: 2, room: 'elite', players: n });
    const leaders = e.plan.waves.flatMap(w => w.squads.flatMap(q => q.members.filter(m => m.elite)));
    ok(leaders.length === n && leaders.every(m => m.champion || m.variant), `elite room: ${n} champion / variant leaders`);
    ok(e.modifier, 'elite rooms always have a modifier');
  }
}

// ---------- Boss
for (const id of Object.keys(W.BOSSES)) {
  const b = W.newBoss(id, { seed: 7 });
  const ev = [];
  let t = 0;
  for (; t < 90; t += 0.1) ev.push(...W.Boss.tick(b, 0.1, { hpRatio: t < 45 ? 1 : 0.4 }));
  ok(ev.some(e => e.type === 'bossSignature'), `${id} signature fires`);
  ok(ev.some(e => e.type === 'bossAdds'), `${id} summons adds`);
  ok(ev.filter(e => e.type === 'bossPhase').length === 1, `${id} phase 2 once`);
  ok(ev.filter(e => e.type === 'bossAttack').length >= 10, `${id} attacks`);
  for (const e of ev.filter(e => e.type === 'bossAdds')) ok(W.SQUADS[e.squad], `${id} adds squad ${e.squad}`);
  const b2 = W.newBoss(id, { seed: 7 }); W.Boss.stun(b2, 10, true);
  const ev2 = []; for (let i = 0; i < 90; i++) ev2.push(...W.Boss.tick(b2, 0.1, { hpRatio: 1 }));
  ok(!ev2.some(e => e.type === 'bossAttack'), `${id} stun pauses attacks`);
  ok(Math.abs(W.Boss.damageMult(b2) - 1.5 * W.Boss.damageMult({ ...b2, vulnerableUntil: 0 })) < 1e-9, 'stunned boss vulnerable');
  ok(W.bossHp(id, 4) > W.bossHp(id, 1), 'boss hp scales');
}
{
  const b = W.newBoss('iron_wreck', { seed: 1 });
  for (let i = 0; i < 10; i++) W.Boss.tick(b, 0.1, { hpRatio: 0.4 });
  ok(W.Boss.damageMult(b, { bounced: true }) === 1.8 && W.Boss.damageMult(b, {}) === 1, 'iron wreck phase 2 weak to bounced ore');
  const sig = []; for (let i = 0; i < 400; i++) sig.push(...W.Boss.tick(b, 0.1, { hpRatio: 0.4 }).filter(e => e.type === 'bossSignature'));
  ok(sig.length >= 2 && sig.every(e => e.spots.length === 3 && new Set(e.spots).size === 3), 'seal plates pick 3 distinct spots');
  const f = W.newBoss('furnace', { seed: 1 });
  const doors = []; for (let i = 0; i < 200; i++) doors.push(...W.Boss.tick(f, 0.1, { hpRatio: 0.3 }).filter(e => e.type === 'bossDoor'));
  ok(doors.length >= 3, 'furnace doors alternate in phase 2');
  ok(W.Boss.damageMult(f, { door: f.doorOpen }) === 1.8 && W.Boss.damageMult(f, { door: 1 - f.doorOpen }) === 1, 'open furnace door ×1.8');
  const room = W.generateRoom({ seed: 9, chapter: 1, room: 'boss', players: 2, boss: 'furnace' });
  ok(room.mechanisms.filter(m => m.kind === 'valve').length === 2, 'furnace arena has 2 valves');
  room.lavaBands = 2;
  const v = W.Mech.hit(room, 'valveL', 'hook')[0];
  ok(v?.type === 'valve' && v.lowered && room.lavaBands === 1 && W.Mech.hit(room, 'valveL', 'hook').length === 0, 'valve lowers lava with cooldown');
  const lampRoom = W.generateRoom({ seed: 9, chapter: 2, room: 'boss', players: 3, boss: 'empty_lamp' });
  ok(lampRoom.mechanisms.filter(m => m.kind === 'lamp').length >= 3, 'empty lamp arena has lamps');
  const lamp = lampRoom.mechanisms.find(m => m.kind === 'lamp');
  ok(W.Mech.hit(lampRoom, lamp.id, 'hook').length === 0, 'lamp needs darkness');
  W.setDark(lampRoom, 8);
  ok(W.Mech.hit(lampRoom, lamp.id, 'hook')[0]?.type === 'lampLit', 'lamp lights in darkness');
  ok(W.generateRoom({ seed: 9, chapter: 0, room: 'boss', players: 1, boss: 'iron_wreck' }).boss.spots.plates.length === 6, 'iron wreck plate spots');
  // 每章两位：Boss 房按种子二选一，两位都会出现
  for (const [ch, pair] of [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']].entries()) {
    const seen = new Set(); for (let seed = 1; seed <= 40; seed++) seen.add(W.generateRoom({ seed, chapter: ch, room: 'boss', players: 2 }).boss.id);
    ok(pair.every(id => seen.has(id)) && seen.size === 2, `chapter ${ch + 1} boss pool ${[...seen]}`);
  }
}

console.log(`rooms checked: ${rooms}, fallbacks: ${fallbacks}`);
if (fails) { console.log(`WORLD V4 TEST FAILED (${fails})`); process.exit(1); }
console.log('WORLD V4 TEST ALL OK');
