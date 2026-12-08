// World v4's play state and its adapters to the shared browser/server simulation.
const World = globalThis.MinerWorldV4;
const MOUTH_RADIUS = 22;
const CONTACT_EPSILON = 0.01;
let worldDirector;
let worldNav;
let worldOreId;
let worldMonsterId;
let roomRandom;
let worldPaths;

// World v4 sound: specs map to SoundEngine.sfx.world (gold-miner-sound-engine.js). Mechanisms and
// spawns pass no player so every miner hears them; hits pass the miner who was hit.
function worldSound(spec, p = null) {
  playSound('world', p, spec);
}

function worldEventSound(e, p) {
  // 'explode' already plays tntBoom inside worldBlast.
  if (e.type === 'explode' || e.type === 'navChanged') return;
  const spec = e.type === 'grab' ? 'grab:' + e.as
    : e.type === 'bossSignature' ? 'bossSignature:' + e.id
      : e.type === 'bossDoor' ? 'bossDoor:' + e.open : e.type;
  worldSound(spec, null);
}

function readRunSeed() {
  if (headless) return undefined;
  const seed = new URLSearchParams(location.search).get('seed')?.trim();
  return seed ? World.parseSeed(seed) : undefined;
}

function resetWorldRoom() {
  worldDirector = worldNav = roomRandom = null;
  worldPaths = new WeakMap();
  worldOreId = worldMonsterId = 0;
}

function worldOrRandom() {
  return roomRandom ?? Math.random;
}

function setupWorldRoom(type, growthMode) {
  const seed = chapter.current.roomSeed ?? World.roomSeedFor(chapter.runSeed, chapter.stage, chapter.current.id);
  const room = World.generateRoom({
    seed, chapter: chapter.stage, players: currentPlayerCount,
    room: type === 'growth' ? growthMode : type,
    // Boss 房：路线图上写的是哪一位就打哪一位（老存档里的路线还是原来那位）
    boss: type === 'boss' ? chapter.current.preview?.archetype : undefined,
  });
  encounter.world = room;
  // 第几层：章初渐强按这个算（World.rampFor）；教程房没有层数
  room.depth = chapter.current.depth ?? null;
  roomRandom = World.makeRng(World.hashSeed(seed, 'supply'));
  room.hazards = [];
  room.pendingMimics = [];
  room.waveCount = room.plan.waves.length;
  terrain = room.rocks;
  if (room.escort) {
    // 运金车开局装的就是这间房的过关金币（按章放大），到站时剩多少分多少
    const cargo0 = stageGold(CLEAR_GOLD.growth[currentPlayerCount]);
    Object.assign(room.escort, { cargo0, cargo: cargo0, cap: cargo0 * World.ESCORT.cargoCap, loaded: 0, stolen: 0, spawns: 0 });
  }
  rebuildWorldNav();
  worldDirector = World.newDirector(room.plan);
  encounter.total = room.boss ? 1 : room.plan.total;
  for (const loot of room.loot) {
    placeOre(loot.x, loot.y, worldOreType(loot.type), true);
  }
  if (!room.boss) return;
  const { id, x, y } = room.boss;
  const hpMult = deepMod('bossHp');
  const hp = hpMult === 1 ? World.bossHp(id, currentPlayerCount) : Math.round(World.bossHp(id, currentPlayerCount) * hpMult);
  const r = World.BOSSES[id].r;
  room.boss = { ...room.boss, ...World.newBoss(id, { seed, players: currentPlayerCount }) };
  // 事件里给矿灯添过油：本章 Boss 开场少几成血（打完就用掉）
  const weak = chapter.bossWeak?.stage === chapter.stage ? chapter.bossWeak.pct : 0;
  if (weak) chapter.bossWeak = null;
  monsters.push({
    x, y, r, hp: weak ? Math.max(1, Math.round(hp * (1 - weak / 100))) : hp, maxHp: hp, worldBoss: id, id: ++worldMonsterId, alive: true,
    ...(weak ? { eventWeak: weak } : {}),
    kind: 'melee', rank: 'boss', state: 'approach', windup: 0, hitFlash: 0, interruptImmuneUntil: 0,
  });
  spawned++;
  if (weak) addEffect({ kind: 'text', x, y: y - r - 50, text: `矿灯捣过乱 · 开场少 ${weak}% 血`, color: '#ffe9a8', life: 2.6, maxLife: 2.6 });
}

// ---------- 护送房：运金车和劫车的怪 ----------
function escortConvoy() {
  return encounter?.world?.escort ? encounter.world.mechanisms.find(m => m.kind === 'convoy') : null;
}

function escortArrived() {
  return Boolean(escortConvoy()?.state.arrived);
}

// 贴着车、没被定住的劫车怪：车走不动，它每隔一会儿偷一口金
function raiderOnCart(m, cart) {
  return m.alive && m.raider && !(m.stunUntil > combatTime) && !(m.rootedUntil > combatTime) &&
    Math.hypot(m.x - cart.x, m.y - cart.y) <= cart.r + m.r + World.ESCORT.blockGap;
}

function raiderEligible(kind) {
  const def = World.MONSTERS[kind];
  return Boolean(def) && World.ESCORT.raiderRoles.includes(def.role) && !def.thief && !def.spawner && !def.burrow && !def.phase;
}

// 劫车怪围着车站一圈：第一个站车头（挡路），后面的轮流站车头下方、上方、车尾。角度从车头方向量，正的在车下面
const RAID_SLOTS = [0, 0.9, -0.9, 1.8, -1.8, Math.PI];
function raidSpot(m, cart) {
  const a = RAID_SLOTS[(m.raidSlot ?? 0) % RAID_SLOTS.length];
  const d = cart.r + m.r + 2;
  const x = cart.x + Math.cos(a) * d * (cart.dir >= 0 ? 1 : -1);
  const y = cart.y + Math.sin(a) * d;
  return { x: Math.max(m.r, Math.min(W - m.r, x)), y };
}

function advanceWorldRaider(m, def, travel) {
  const cart = escortConvoy();
  if (!cart || cart.state.arrived) {
    m.raider = false;
    return false;
  }
  if (m.state !== 'approach') cancelWorldAttack(m);
  if (raiderOnCart(m, cart)) {
    m.raidBiteAt ??= combatTime + World.ESCORT.bite.every;
    if (combatTime >= m.raidBiteAt) {
      m.raidBiteAt = combatTime + World.ESCORT.bite.every;
      stealEscortCargo(m, cart);
    }
    return true;
  }
  m.raidBiteAt = null;
  const spot = raidSpot(m, cart);
  // 车一直在动：目标点按 40 像素取整，寻路网格不用每帧重算
  const goal = { x: Math.round(spot.x / 40) * 40, y: Math.round(spot.y / 40) * 40 };
  const near = Math.hypot(m.x - cart.x, m.y - cart.y) < cart.r + m.r + 60;
  if (def.move === 'fly' || near) walkWorldMonster(m, near ? spot : goal, travel, def.move === 'fly');
  else moveTowardWorldPoint(m, goal, travel);
  return true;
}

function stealEscortCargo(m, cart) {
  const escort = encounter.world.escort;
  if (escort.cargo <= 0) return;
  const big = m.rank === 'elite' || m.champion;
  const take = Math.min(escort.cargo, escort.cargo0 * (big ? World.ESCORT.bite.elite : World.ESCORT.bite.normal));
  escort.cargo = Math.max(0, escort.cargo - take);
  escort.stolen += take;
  worldText(cart.x + (m.x - cart.x) * 0.4, cart.y - 6, `-${Math.max(1, Math.round(take))} 金`, '#ff9a7a');
  worldSound('convoyBite');
  // 偷光了：劫车怪扔下空车掉头打人，车接着走
  if (escort.cargo <= 0) {
    for (const r of monsters) if (r.raider) { r.raider = false; r.raidBiteAt = null; }
    worldText(cart.x, cart.y - 30, '车上的金被偷光了！', '#ff9a7a');
  }
}

// 甩出的矿砸进车里：车推一把，矿按售价的一半装上车（矿渣只推不装）
function loadEscortCargo(t, cart, p) {
  const escort = encounter.world.escort;
  const value = Math.round((t.type.value ?? 0) * World.ESCORT.loadPct * (t.variant === 'fragment' ? 0.25 : 1));
  const room = Math.max(0, escort.cap - escort.cargo);
  const add = Math.min(room, value);
  if (add > 0) {
    escort.cargo += add;
    escort.loaded += add;
    if (p) encounter.minerStats[p.slot] && (encounter.minerStats[p.slot].escortLoaded = (encounter.minerStats[p.slot].escortLoaded ?? 0) + add);
    worldText(cart.x, cart.y - 18, `装车 +${Math.round(add)} 金`, '#ffe08a');
  } else if (value > 0) worldText(cart.x, cart.y - 18, '车装满了', '#d8c7a4');
  addEffect({ kind: 'ring', x: cart.x, y: cart.y, r: cart.r + 8, color: '#ffd36b', life: 0.35, maxLife: 0.35 });
}

function rebuildWorldNav() {
  worldNav = World.buildNav(encounter.world);
  worldPaths = new WeakMap();
}

function worldGoalCleared() {
  if (encounter.world.boss) return !monsters.some(m => m.alive && m.worldBoss);
  return World.Director.isClear(worldDirector, monsters.filter(m => m.alive).length);
}

function worldOreType(id) {
  if (id === 'slag') return SLAG;
  if (id === 'fools_gold') return { ...makeOreType(ORE_SIZES[1], ORE_RARITIES[0]), value: 0, foolsGold: true };
  const [first, second] = id.split('_');
  const size = ORE_SIZES.find(s => s.id === first || s.id === second);
  const rarity = ORE_RARITIES.find(r => r.id === first || r.id === second);
  return makeOreType(size, rarity);
}

function worldMechanismActive(m) {
  return !m.state.gone && !m.state.dropped && !m.state.tipped && !m.state.opened && !m.state.used && !m.state.arrived;
}

// The two end caps and the two parallel edges make up a swept circle against a board.
function worldBoardContact(x, y, dx, dy, radius, x1, y1, x2, y2) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length, uy = (y2 - y1) / length;
  const across = (y - y1) * ux - (x - x1) * uy;
  const movement = dy * ux - dx * uy;
  let best = null;
  if (movement) {
    const side = movement < 0 ? 1 : -1;
    const t = Math.max(0, (side * radius - across) / movement);
    const along = (x + dx * t - x1) * ux + (y + dy * t - y1) * uy;
    if (t <= 1 && across * side > -radius && along >= 0 && along <= length) {
      best = { t, nx: -uy * side, ny: ux * side };
    }
  }
  for (const [cx, cy] of [[x1, y1], [x2, y2]]) {
    const hit = worldCircleContact(x, y, dx, dy, cx, cy, radius, true);
    if (hit && (!best || hit.t < best.t)) best = hit;
  }
  return best;
}

function worldCircleContact(x, y, dx, dy, cx, cy, radius, solid = false) {
  const t = World.geometry.segCircleT(x, y, x + dx, y + dy, cx, cy, radius);
  if (t == null) return null;
  const rx = x + dx * t - cx, ry = y + dy * t - cy;
  const length = Math.hypot(rx, ry);
  const nx = length ? rx / length : -dx / Math.hypot(dx, dy);
  const ny = length ? ry / length : -dy / Math.hypot(dx, dy);
  if (solid && dx * nx + dy * ny >= 0) return null;
  return { t, nx, ny };
}

function worldBoardEnds(m) {
  return m.kind === 'kicker' ? World.geometry.kickerEnds(m) : [m.x1, m.y1, m.x2, m.y2];
}

// All hook and thrown-mine triggers are ordered against the first monster/rock contact.
function worldContact(x, y, dx, dy, radius, source, shot) {
  const room = encounter?.world;
  if (!room || (!dx && !dy)) return null;
  let first = null;
  function check(hit, mechanism, action, extra) {
    if (hit && (!first || hit.t < first.t)) first = { ...hit, mechanism, action, ...extra };
  }
  for (const m of room.mechanisms) {
    if (!worldMechanismActive(m)) continue;
    // 车被堵住时钩子和矿都从车上穿过去，好打贴在车边的劫车怪
    if (m.kind === 'convoy' && m.state.blocked) continue;
    const def = World.MECHANISMS[m.kind];
    if (def?.reflect || (m.kind === 'plate' && source === 'ore')) {
      const contact = m.kind === 'bumper'
        ? worldCircleContact(x, y, dx, dy, m.x, m.y, radius + m.r, true)
        : worldBoardContact(x, y, dx, dy, radius + m.thick, ...worldBoardEnds(m));
      check(contact, m, 'reflect');
    } else if (m.kind === 'portal' && !shot?.portals?.includes(m.id)) {
      check(worldCircleContact(x, y, dx, dy, m.x, m.y, m.r), m, 'portal', { side: 'a' });
      check(worldCircleContact(x, y, dx, dy, m.bx, m.by, m.r), m, 'portal', { side: 'b' });
    } else if (source !== 'supply' && (source === 'hook' ? def?.hookable : def?.oreHit) &&
        !shot?.usedMechanisms?.includes(m.id)) {
      const rope = source === 'hook' && m.kind === 'boulder';
      const cx = rope ? m.ropeX : m.x, cy = rope ? m.ropeY : m.y;
      check(worldCircleContact(x, y, dx, dy, cx, cy, radius + (rope ? 8 : m.r)), m, 'activate');
    }
  }
  if (source === 'ore' && shot.type.size.id === World.PLUG.minSize && shot.variant !== 'fragment') {
    for (const mouth of room.mouths) {
      if (!mouth.sealedBy && room.time >= (mouth.plugReadyAt ?? 0)) {
        check(worldCircleContact(x, y, dx, dy, mouth.x, mouth.y, radius + MOUTH_RADIUS), mouth, 'plug');
      }
    }
  }
  return first;
}

function oreSiteFree(x, y, radius) {
  if (terrain.some(k => k.alive && Math.hypot(x - k.x, y - k.y) < k.r + radius + 8)) return false;
  const room = encounter?.world;
  if (!room) return true;
  // 护送房的铁轨上不落矿：车开过去会压在矿上
  if (room.rails.some(rl => rl.escort && Math.abs(y - rl.y) < World.MECHANISMS.convoy.r + radius + 8 &&
    x > rl.x1 - radius && x < rl.x2 + radius)) return false;
  return room.mechanisms.every(m => {
    if (!worldMechanismActive(m)) return true;
    if (m.kind === 'kicker' || m.kind === 'plate') {
      return World.geometry.pointSegDist(x, y, ...worldBoardEnds(m)) >= m.thick + radius + 8;
    }
    if (!m.r || m.kind === 'lava_pool' || m.kind === 'puddle') return true;
    const gap = m.r + radius + 8;
    return Math.hypot(x - m.x, y - m.y) >= gap &&
      (m.kind !== 'portal' || Math.hypot(x - m.bx, y - m.by) >= gap);
  });
}

// Gameplay drops stay reachable. Keep the requested fall point when it has a clean route.
function dropWorldOre(id, x, y, storedType, bonus = true) {
  const type = storedType ?? worldOreType(id);
  const pits = getAliveOccupiedPlayers().map(p => slots[p.slot]);
  if (oreSiteFree(x, y, type.size.radius) &&
      !ores.some(o => o.alive && Math.hypot(x - o.x, y - o.y) < type.size.radius + o.r + 8) &&
      pits.some(pit => hasClearHookPath(pit, x, y))) {
    return placeOre(x, y, type, bonus);
  }
  pits.sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y));
  for (const pit of pits) {
    if (spawnReachableOre(pit, type, { x, y }, 0, roomRandom, true, bonus)) return ores.at(-1);
  }
}

function canContinueWorldHook(p, x, y, vx, vy) {
  const slope = Math.tan(HOOK_ARC_MIN);
  return vy >= Math.abs(vx) * slope - 1e-8 && vy > 0 &&
    y >= p.y + Math.abs(x - p.x) * slope - 1e-8 && x > 0 && x < W && y < H;
}

function hitWorldHook(p, h, hit) {
  const m = hit.mechanism;
  const room = encounter.world;
  if (hit.action === 'reflect') {
    addEffect({ kind: 'spark', x: h.x, y: h.y, r: 8, count: 5, color: '#88e5dc' });
    const { vx, vy } = World.geometry.reflectVelocity(h.vx, h.vy, hit.nx, hit.ny);
    const x = h.x + hit.nx * CONTACT_EPSILON, y = h.y + hit.ny * CONTACT_EPSILON;
    if ((h.reflections ?? 0) >= World.MECHANISMS[m.kind].reflect.hook || !canContinueWorldHook(p, x, y, vx, vy)) {
      returnEmptyHook(p, h);
      return;
    }
    (h.links ??= []).push({ x: h.x, y: h.y });
    Object.assign(h, { x, y, vx, vy, reflections: 1 });
    worldSound('boing:1');
    return;
  }
  if (hit.action === 'portal') {
    const proxy = { x: h.x + h.vx * CONTACT_EPSILON, y: h.y + h.vy * CONTACT_EPSILON,
      vx: h.vx, vy: h.vy, r: HOOK_HIT_RADIUS, portals: h.portals ?? [] };
    const warp = World.Mech.portalOre(room, proxy, m.id, hit.side);
    if (!warp || !canContinueWorldHook(p, proxy.x, proxy.y, proxy.vx, proxy.vy)) {
      returnEmptyHook(p, h);
      return;
    }
    (h.links ??= []).push({ x: h.x, y: h.y, exitX: proxy.x, exitY: proxy.y });
    Object.assign(h, { x: proxy.x, y: proxy.y, portals: proxy.portals });
    drawWarpEffect(warp);
    worldSound('warp');
    return;
  }
  const events = World.Mech.hit(room, m.id, 'hook');
  if (events.length) m.state.ownerSlot = p.slot;
  const response = events[0];
  if (response?.type === 'grab') {
    worldSound('grab:' + response.as);
    const type = response.as === 'barrel'
      ? worldBombType(World.MECHANISMS.barrel.blastR, World.MECHANISMS.barrel.blastUnits, '火药桶')
      : { ...SLAG, worldChest: response.outcome, name: '宝箱' };
    catchHookOre(p, h, placeOre(h.x, h.y, type, true), response.reel);
  } else if (response?.type === 'mimic') {
    worldSound('mimic');
    h.state = 'snared';
    h.snareUntil = combatTime + response.hold;
    room.pendingMimics.push({ at: h.snareUntil, spawn: response.spawn });
    worldText(h.x, h.y, '钩子被咬住！', '#f6a66b');
  } else {
    applyWorldEvents(events, p);
    // 钩塌鼠窝：掉出来的金矿直接挂在钩上
    if (response?.type === 'denCollapse' && response.dropped?.alive) catchHookOre(p, h, response.dropped);
    else if (!events.length || response.type === 'bellDull') returnEmptyHook(p, h);
    else {
      h.state = 'return';
      h.interrupted = true;
      playSound('catchMineral', p);
    }
  }
}

function releaseWorldMimic(p, h) {
  if (combatTime < h.snareUntil) return false;
  h.interrupted = true;
  h.state = 'return';
  return true;
}

function worldBombType(radius, units, name) {
  return { ...worldOreType('medium_tnt'), name, value: 0, worldBlast: { radius, units } };
}

function grabWorldMonster(p, h, m) {
  const grab = World.MONSTERS[m.worldKind]?.grabbable;
  if (!grab) return false;
  m.alive = false;
  cleared++;
  const type = worldBombType(grab.blastRadius, grab.blastUnits, World.MONSTERS[m.worldKind].name);
  catchHookOre(p, h, placeOre(h.x, h.y, type, true), grab.reel);
  return true;
}

function worldText(x, y, text, color = '#ffda8a') {
  addEffect({ kind: 'text', x, y: y - 20, text, color, life: 0.85, maxLife: 0.85 });
}

function drawWarpEffect(e) {
  for (const [x, y] of [e.from, e.to]) addEffect({ kind: 'ring', x, y, r: 24, color: '#a184fa' });
}

function worldArea(x, y, r) {
  return nearbyMonsters({ x, y }, r);
}

function worldStun(m, seconds, p) {
  if (!m.alive) return;
  interruptMonster(p, m);
  if (m.state === 'dash' || m.state === 'latched') cancelWorldAttack(m);
  m.stunUntil = Math.max(m.stunUntil ?? 0, combatTime + seconds);
}

function worldBlast(x, y, r, units, p, volley = null, flat = null) {
  addEffect({ kind: 'ring', x, y, r, color: '#ff7f50', life: 0.42, maxLife: 0.42 });
  playSound('tntBoom', p);
  for (const m of worldArea(x, y, r)) {
    const damage = flat ?? World.mechDamage(units, chapter.stage, currentPlayerCount, m);
    damageMonster(m, damage, p, volley, { blast: true });
  }
  igniteWorldBarrels(x, y, r, p);
}

function activateWorldMechanism(m, source, p, projectile) {
  const events = World.Mech.hit(encounter.world, m.id, source, projectile);
  if (events.length && p) m.state.ownerSlot = p.slot;
  applyWorldEvents(events, p);
}

function igniteWorldBarrels(x, y, r, p, source = 'blast') {
  if (!encounter?.world) return;
  for (const m of encounter.world.mechanisms) {
    if (m.kind === 'barrel' && Math.hypot(x - m.x, y - m.y) <= r + m.r) {
      activateWorldMechanism(m, source, p);
    }
  }
}

function openWorldChest(p, outcome, x, y) {
  p ??= pickMonsterTarget(x, y);
  const count = p ? rewardMultiplier(p) : 1;
  for (let i = 0; i < count; i++) {
    if (outcome === 'ores') {
      dropWorldOre('crystal_medium', x - 24, y + i * 38);
      dropWorldOre('tnt_medium', x + 24, y + i * 38);
    } else if (outcome === 'consumable') {
      const item = roomRandom.pick(CONSUMABLES);
      chapter.supplies[item.id] = (chapter.supplies[item.id] ?? 0) + 1;
      if (p) showBuildEffect(p, '宝箱 · ' + item.name);
    } else if (p) {
      addBuildGold(p, stageGold(35));
      showBuildEffect(p, '宝箱 · 金币');
    }
  }
}

function applyWorldEvents(events, owner) {
  const room = encounter.world;
  for (const e of events) {
    const device = e.mech && room.mechanisms.find(m => m.id === e.mech);
    const p = owner ?? slots[device?.state.ownerSlot]?.player;
    worldEventSound(e, p);
    switch (e.type) {
      case 'navChanged':
        rebuildWorldNav();
        break;
      case 'doorOpen':
        worldText(device.x, device.y, '闸门已开');
        break;
      case 'mouthUnsealed':
        if (e.squad) World.Director.inject(worldDirector, e.squad);
        break;
      case 'doorWarn':
        if (e.line) addEffect({ kind: 'line', x1: e.line[0], y1: e.line[1], x2: e.line[2],
          y2: e.line[3], color: '#ff7554', life: e.sec, maxLife: e.sec });
        break;
      case 'doorSlam': {
        if (!e.line) break;
        const [x1, y1, x2, y2] = e.line;
        addEffect({ kind: 'line', x1, y1, x2, y2, color: '#ffd18e' });
        for (const m of monsters.slice()) {
          if (!m.alive || World.geometry.pointSegDist(m.x, m.y, ...e.line) > e.crushWidth + m.r) continue;
          const dealt = World.mechDamage(e.units, chapter.stage, currentPlayerCount, m);
          if (m.worldBoss) damageMonster(m, Math.min(m.maxHp * e.capPct, dealt), p);
          else {
            damageMonster(m, dealt, p);
            if (m.alive) {
              m.y += (m.y < (y1 + y2) / 2 ? -1 : 1) * (e.crushWidth + m.r + 1);
              worldStun(m, World.MECHANISMS.chain.slamDelay, p);
            }
          }
        }
        break;
      }
      case 'barrelFuse':
        addEffect({ kind: 'ring', x: device.x, y: device.y, r: device.r + 10,
          color: '#ff933f', life: e.sec, maxLife: e.sec });
        break;
      case 'explode':
        worldBlast(e.x, e.y, e.r, e.units, p);
        break;
      case 'boulderDrop':
        addEffect({ kind: 'line', x1: e.x, y1: e.y0, x2: e.x, y2: e.y1, color: '#d2aa85' });
        for (const m of monsters.slice()) {
          if (!m.alive || World.geometry.pointSegDist(m.x, m.y, e.x, e.y0, e.x, e.y1) > e.w / 2 + m.r) continue;
          damageMonster(m, World.mechDamage(e.units, chapter.stage, currentPlayerCount, m), p);
        }
        dropWorldOre(e.loot.type, e.loot.x, e.loot.y);
        break;
      case 'cartTip':
        for (const [i, id] of e.spill.entries()) dropWorldOre(id, e.x + (i - 1) * 35, e.y + 18);
        break;
      case 'cartBoost':
        worldText(device.x, device.y, '矿车加速');
        break;
      case 'convoyPush':
        if (e.source === 'hook') worldText(device.x, device.y - 26, '推一把', '#ffe6a8');
        addEffect({ kind: 'spark', x: device.x - device.dir * device.r, y: device.y + 8, r: 10, count: 6, color: '#ffd38a' });
        break;
      case 'convoyStuck':
        worldText(device.x, device.y - 26, '被堵住了，推不动', '#ff9a7a');
        break;
      case 'convoyArrived':
        worldText(device.x, device.y - 30, `到站 · 车上 ${Math.round(room.escort.cargo)} 金`, '#ffe08a');
        addEffect({ kind: 'ring', x: device.x, y: device.y, r: 70, color: '#ffd36b', life: 0.6, maxLife: 0.6 });
        for (const m of monsters) if (m.raider) m.raider = false;
        break;
      case 'bellRing': {
        for (const m of worldArea(e.x, e.y, e.r)) worldStun(m, e.stun, p);
        // 鸣雷古钟场边的警钟：大钟要响的时候敲，抵掉这一声，大钟晕住、多吃伤害
        if (e.resonate && room.boss && World.Boss.cancelToll(room.boss)) {
          World.Boss.stun(room.boss, e.bossStun, e.vulnerable);
          const boss = monsters.find(m => m.alive && m.worldBoss);
          if (boss) {
            worldStun(boss, e.bossStun, p);
            addEffect({ kind: 'line', x1: e.x, y1: e.y, x2: boss.x, y2: boss.y, color: '#ffe79a' });
            worldText(boss.x, boss.y - boss.r - 18, '共鸣！钟声被抵掉', '#ffe79a');
          }
          worldSound('tollCancel');
          addEffect({ kind: 'ring', x: e.x, y: e.y, r: e.r, color: '#ffe79a' });
          break;
        }
        const next = e.wakeNextWave && World.Director.callNextWave(worldDirector);
        worldText(e.x, e.y, next ? '下波提前 · 每只 +1 金' : '警钟');
        addEffect({ kind: 'ring', x: e.x, y: e.y, r: e.r, color: '#f2ca71' });
        break;
      }
      case 'denCollapse': {
        World.Boss.stun(room.boss, e.stun);
        const boss = monsters.find(m => m.alive && m.worldBoss);
        if (boss) worldStun(boss, e.stun, p);
        e.dropped = dropWorldOre(e.loot.type, e.loot.x, e.loot.y);
        worldText(e.x, e.y - 24, '鼠窝塌了 · 鼠后晕了', '#ffd58a');
        addEffect({ kind: 'spark', x: e.x, y: e.y, r: 22, count: 9, color: '#b08a5e' });
        break;
      }
      case 'mimic':
        spawnWorldMonster(e.spawn);
        break;
      case 'chestSpill':
        openWorldChest(p, e.outcome, e.x, e.y);
        break;
      case 'geyserErupt': {
        for (const m of worldArea(e.x, e.y, e.r)) {
          worldStun(m, e.sec, p);
          pushWorldMonster(e, m, e.push);
        }
        const toss = World.MECHANISMS.geyser.tossOre;
        for (const ore of ores.slice()) {
          if (!ore.alive || Math.hypot(ore.x - e.x, ore.y - e.y) > e.r) continue;
          const angle = roomRandom.range(0, 2 * Math.PI);
          const d = roomRandom.range(...toss);
          ore.alive = false;
          if (!dropWorldOre(null, e.x + Math.cos(angle) * d, e.y + Math.sin(angle) * d, ore.type, ore.bonus)) ore.alive = true;
        }
        addEffect({ kind: 'ring', x: e.x, y: e.y, r: e.r, color: '#ffd588' });
        break;
      }
      case 'cavein':
        worldBlast(e.x, e.y, e.r, e.units);
        dropWorldOre(e.loot, e.x, e.y);
        break;
      case 'valve': {
        World.Boss.stun(room.boss, e.stun, e.vulnerable);
        const boss = monsters.find(m => m.alive && m.worldBoss);
        if (boss) worldStun(boss, e.stun, p);
        worldText(device.x, device.y, e.lowered ? '熔岩退去' : '炉心过冷');
        break;
      }
      case 'lampLit':
        for (const m of worldArea(e.x, e.y, e.r)) {
          if (m.worldKind === 'wraith') {
            m.worldIntangible = false;
            worldStun(m, e.until - room.time, p);
          }
        }
        addEffect({ kind: 'ring', x: e.x, y: e.y, r: e.r, color: '#ffe48a' });
        break;
    }
  }
}

function advanceWorld(dt) {
  const room = encounter.world;
  const convoy = escortConvoy();
  if (convoy && !convoy.state.arrived) {
    const blocked = monsters.some(m => raiderOnCart(m, convoy));
    if (blocked && !convoy.state.blocked) worldText(convoy.x, convoy.y - 26, '车被堵住了！', '#ff9a7a');
    convoy.state.blocked = blocked;
  }
  applyWorldEvents(World.Mech.tick(room, dt));
  room.mechanisms = room.mechanisms.filter(m => m.kind !== 'plate' || m.state.until > room.time);
  room.hazards = room.hazards.filter(h => h.until > room.time);
  while (room.pendingMimics[0]?.at <= combatTime) spawnWorldMonster(room.pendingMimics.shift().spawn);
  for (const cart of room.mechanisms) {
    if (cart.kind !== 'cart' || cart.state.tipped) continue;
    for (const m of worldArea(cart.x, cart.y, cart.r + 18)) {
      if (m.cartHitAt > room.time) continue;
      m.cartHitAt = room.time + cart.r / World.MECHANISMS.cart.speed;
      damageMonster(m, World.mechDamage(cart.state.ram, chapter.stage, currentPlayerCount, m),
        slots[cart.state.ownerSlot]?.player);
      pushWorldMonster({ x: m.x - cart.dir, y: m.y }, m, cart.r * 2);
    }
  }
  for (const ore of ores) {
    if (!ore.alive) continue;
    for (const h of room.hazards) {
      if (!h.line || !h.igniteOre) continue;
      if (World.geometry.pointSegDist(ore.x, ore.y, ...h.line) <= h.r + ore.r && !(ore.type.worldBurn >= h.igniteOre)) {
        ore.type = { ...ore.type, worldBurn: h.igniteOre };
      }
    }
  }
  const mouths = room.mouths.filter(m => !m.sealedBy);
  let aliveCount = 0, aliveThreat = 0;
  for (const m of monsters) {
    if (!m.alive || m.worldBoss) continue;
    aliveCount++;
    if (m.wave === worldDirector.wave) aliveThreat += World.threatOf(m.worldKind, m.rank === 'elite');
  }
  const events = World.Director.tick(worldDirector, dt, {
    aliveCount, aliveThreat, maxConcurrent: MAX_CONCURRENT_MONSTERS[chapter.stage][currentPlayerCount - 1],
    mouths: mouths.map(m => m.id), plugged: mouths.filter(m => m.plugUntil > room.time).map(m => m.id),
  });
  for (const m of room.mouths) {
    if (m.plugUntil != null && m.plugUntil <= room.time && m.plugUntil > room.time - dt) worldSound('unplug');
  }
  for (const e of events) {
    if (e.type === 'spawn') worldSound('spawn' + (e.champion || e.variant ? ':champion' : e.elite ? ':elite' : ''));
    else if (e.type === 'telegraph' || e.type === 'waveStart') worldSound(e.type);
    if (e.type === 'spawn') spawnWorldMonster(e);
    if (e.type === 'waveStart') room.wave = e.wave + 1;
    if (e.type === 'telegraph') {
      const mouth = mouths.find(m => m.id === e.mouth);
      if (mouth) mouth.warnUntil = Math.max(mouth.warnUntil ?? 0, room.time + e.sec);
    }
  }
  if (!room.lavaBands) return;
  const levelY = H - room.lavaBands * room.lava.band;
  for (const ore of ores) {
    if (!ore.alive || ore.y < levelY) continue;
    ore.alive = false;
    worldSound('melt');
  }
}

function spawnWorldMonster(spec) {
  const room = encounter.world;
  const { kind, elite, champion, variant, mouth: mouthId, lane, wave, bonusGold, parentId, noGold } = spec;
  const mouth = room.mouths.find(m => m.id === mouthId);
  const pos = mouth && spec.x == null ? World.mouthSpawnPoint(mouth) : { x: spec.x, y: spec.y };
  const stats = World.monsterStats(kind, { chapter: room.chapter, players: room.players, room: room.room, depth: room.depth, elite, champion });
  const def = World.MONSTERS[kind];
  // 井深：怪物、精英各自的血量和伤害倍率，走路速度（井深 0 全是 1）
  const eliteRank = stats.rank !== 'normal';
  const hpMult = deepMod('monsterHp') * (eliteRank ? deepMod('eliteHp') : 1);
  const hp = hpMult === 1 ? stats.hp : Math.round(stats.hp * hpMult);
  const dmg = stats.dmg * deepMod('monsterDmg') * (eliteRank ? deepMod('eliteDmg') : 1);
  const monster = {
    ...pos, worldKind: kind, id: ++worldMonsterId, alive: true,
    r: stats.r, kind: stats.keep ? 'ranged' : 'melee', rank: stats.rank, champion: stats.champion,
    hp, maxHp: hp, speed: stats.speed * activePreset.monsterSpeedScale * STAGES[chapter.stage].speed * deepMod('monsterSpeed'),
    attackDamage: dmg, attackRange: stats.range, attackKeep: stats.keep,
    state: 'approach', windup: 0, windupMax: (stats.windup || def.attack.fuse || def.attack.latch || 0) * 60,
    interruptImmuneUntil: 0, hitFlash: 0, bornAt: combatTime,
    armorVsSmall: def.armor?.vsSmall, championShield: World.CHAMPIONS[champion]?.blockFirst,
    lane, mouthId, wave, bonusGold, parentId, worldIntangible: def.move === 'burrow' || Boolean(def.phase),
  };
  if (noGold) monster.noGold = true;
  const v = variant && World.ELITE_VARIANTS[variant];
  if (v) {
    // 精英变体：计时器从出生算起；雷甲满层出场
    monster.variant = variant;
    monster.variantAt = combatTime + (v.every ?? 0);
    if (v.max) monster.plates = v.max;
  }
  if (room.escort && raiderEligible(kind) && !escortArrived() && room.escort.cargo > 0) {
    // 护送房：每 raiderEvery 只里有 1 只去劫车（第一只就是）
    const n = room.escort.spawns++;
    if (n % World.ESCORT.raiderEvery === 0) {
      monster.raider = true;
      monster.raidSlot = room.escort.raiders = (room.escort.raiders ?? -1) + 1;
    }
  }
  if (def.spawner) {
    if (mouth) {
      monster.x = mouth.x + Math.cos(mouth.facing) * def.spawner.offset;
      monster.y = mouth.y + Math.sin(mouth.facing) * def.spawner.offset;
    }
  }
  monsters.push(monster);
  spawned++;
  return monster;
}

function puddleFor(m) {
  return encounter?.world?.mechanisms.find(d => d.kind === 'puddle' && Math.hypot(d.x - m.x, d.y - m.y) <= d.r);
}

function worldShotHazards(t, x, y, dx, dy) {
  const room = encounter.world;
  if (room.lavaBands && y + dy >= H - room.lavaBands * room.lava.band) {
    worldSound('melt');
    return true;
  }
  const path = [x, y, x + dx, y + dy];
  const geyser = room.mechanisms.find(m => m.kind === 'geyser' && m.state.phase === 'erupt' &&
    World.geometry.pointSegDist(m.x, m.y, ...path) <= m.r + t.r);
  let heat = geyser ? World.MECHANISMS.geyser.igniteOre : 0;
  for (const h of room.hazards) {
    const distance = h.line ? World.geometry.segSegDist(...path, ...h.line) : World.geometry.pointSegDist(h.x, h.y, ...path);
    if (distance <= h.r + t.r) heat = Math.max(heat, h.igniteOre ?? 0);
  }
  t.worldBurn = Math.max(t.worldBurn ?? 0, heat);

  for (const m of monsters) {
    if (!m.alive || m.arcLinkId == null) continue;
    const other = monsters.find(o => o.alive && o.id === m.arcLinkId);
    if (other && World.geometry.segmentsCross(...path, m.x, m.y, other.x, other.y)) {
      m.arcLinkId = null;
      m.arcLinkAt = combatTime + World.MONSTERS.eel.attack.cooldown;
      const p = slots[t.ownerSlot].player;
      const units = World.MONSTERS.eel.tether.cutUnits;
      for (const foe of [m, other]) damageMonster(foe, World.mechDamage(units, chapter.stage, currentPlayerCount, foe), p, t.volley);
      addEffect({ kind: 'line', x1: m.x, y1: m.y, x2: other.x, y2: other.y, color: '#b7f4ff' });
      worldSound('tetherCut');
    }
  }
  const b = room.boss;
  const target = slots[b?.tetherSlot]?.player;
  if (target && !target.downed) {
    const boss = monsters.find(m => m.alive && m.worldBoss);
    if (boss && World.geometry.segmentsCross(...path, boss.x, boss.y, target.x, target.y)) {
      delete b.tetherSlot;
      const stun = World.BOSSES.empty_lamp.phases[1].attacks.siphon.cutStun;
      World.Boss.stun(b, stun);
      worldStun(boss, stun);
      worldText(boss.x, boss.y, '吸油线已切断', '#9aeeff');
      worldSound('tetherCut');
    }
  }
  return false;
}

function applyWorldShotContact(t, hit, p) {
  const room = encounter.world;
  const m = hit.mechanism;
  switch (hit.action) {
    case 'plug':
      m.plugUntil = room.time + World.PLUG.sec;
      m.plugReadyAt = room.time + World.PLUG.cooldown;
      worldText(m.x, m.y, '封口 · ' + World.PLUG.sec + ' 秒');
      worldSound('plug');
      addEffect({ kind: 'ring', x: m.x, y: m.y, r: MOUTH_RADIUS + 8, color: '#dbb379' });
      return false;
    case 'portal': {
      t.x += t.vx * CONTACT_EPSILON;
      t.y += t.vy * CONTACT_EPSILON;
      const warp = World.Mech.portalOre(room, t, m.id, hit.side);
      if (warp) {
        drawWarpEffect(warp);
        worldSound('warp');
      }
      return true;
    }
    case 'reflect': {
      t.x -= hit.nx * CONTACT_EPSILON;
      t.y -= hit.ny * CONTACT_EPSILON;
      const bounce = World.Mech.bounceOre(room, t, m.id);
      if (bounce) {
        addEffect({ kind: 'ring', x: bounce.x, y: bounce.y, r: t.r + 7,
          color: bounce.type === 'clang' ? '#ffcd83' : '#8fffe3' });
        if (bounce.type === 'clang') playSound('hitMonster', p);
        else worldSound('boing:' + t.bumps);
      } else {
        // Exact tangencies can round onto the edge of the solid.
        Object.assign(t, World.geometry.reflectVelocity(t.vx, t.vy, hit.nx, hit.ny));
      }
      return true;
    }
    case 'activate':
      (t.usedMechanisms ??= []).push(m.id);
      activateWorldMechanism(m, 'ore', p, t);
      if (m.kind === 'convoy') {
        // 砸进运金车的矿就留在车上了
        loadEscortCargo(t, m, p);
        if (t.type.worldBlast) worldBlast(t.x, t.y, t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
        return false;
      }
      if (t.type.worldBlast) {
        worldBlast(t.x, t.y, t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
        return false;
      }
      return true;
  }
}

function worldWallBounce(t) {
  const echo = World.MODIFIERS[encounter.world.modifier]?.wallBounce;
  if (!echo || (t.wallBounces ?? 0) >= echo.times) return;
  const hitX = (t.x <= t.r && t.vx < 0) || (t.x >= W - t.r && t.vx > 0);
  const hitY = t.y >= H - t.r && t.vy > 0;
  if (!hitX && !hitY) return;
  if (hitX) { t.x = Math.max(t.r, Math.min(W - t.r, t.x)); t.vx *= -1; }
  if (hitY) { t.y = H - t.r; t.vy *= -1; }
  t.wallBounces = (t.wallBounces ?? 0) + 1;
  t.bumpBonus = (t.bumpBonus ?? 0) + echo.dmg;
  t.bounced = true;
  addEffect({ kind: 'ring', x: t.x, y: t.y, r: t.r + 7, color: '#cda8ff' });
}

function worldBossDoorTargets() {
  const boss = encounter.world.boss;
  if (boss?.id !== 'furnace' || boss.phase !== 1) return [];
  const monster = monsters.find(m => m.alive && m.worldBoss);
  if (!monster) return [];
  const i = boss.doorOpen;
  return [{ ...boss.spots.doors[i], worldDoor: i, doorBoss: monster, alive: true }];
}

function worldSolidContact(x, y, dx, dy, radius) {
  if (!dx && !dy) return null;
  let hit = null;
  for (const rock of terrain) {
    if (!rock.alive) continue;
    const next = worldCircleContact(x, y, dx, dy, rock.x, rock.y, rock.r + radius, true);
    if (next && (!hit || next.t < hit.t)) hit = next;
  }
  for (const m of encounter.world.mechanisms) {
    if (!World.MECHANISMS[m.kind]?.solid) continue;
    const next = m.kind === 'bumper'
      ? worldCircleContact(x, y, dx, dy, m.x, m.y, radius + m.r, true)
      : worldBoardContact(x, y, dx, dy, radius + m.thick, ...worldBoardEnds(m));
    if (next && (!hit || next.t < hit.t)) hit = { ...next, mechanism: m };
  }
  return hit;
}

function walkWorldMonster(m, goal, travel, free = false) {
  const gx = goal.x - m.x, gy = goal.y - m.y, d = Math.hypot(gx, gy);
  if (!d || travel <= 0) return true;
  const dx = gx / d * Math.min(d, travel), dy = gy / d * Math.min(d, travel);
  if (!free && worldSolidContact(m.x, m.y, dx, dy, Math.min(m.r, World.ARENA.monsterPad))) return false;
  // Edge cells are centered half a cell in. Allow the sprite to overlap the frame
  // near a side mouth so its navigation waypoint remains physically reachable.
  const edge = World.ARENA.navCell / 2;
  m.x = Math.max(edge, Math.min(W - edge, m.x + dx));
  m.y = Math.max(PLATFORM_Y + m.r, Math.min(H - edge, m.y + dy));
  return true;
}

function moveThroughWorldStaging(m, target, goal, travel) {
  const radius = Math.min(m.r, World.ARENA.monsterPad);
  if (!worldSolidContact(m.x, m.y, goal.x - m.x, goal.y - m.y, radius)) {
    return walkWorldMonster(m, goal, travel);
  }
  // Approach inside the hook fan along the cleared strip above the rocks
  // before turning back into the pit toward a ranged firing position.
  const y = World.ARENA.goalY - World.ARENA.monsterPad - 1;
  if (m.y > y + 0.01) {
    if (worldSolidContact(m.x, m.y, 0, y - m.y, radius)) return moveOnWorldNav(m, worldNav, goal, travel);
    return walkWorldMonster(m, { x: m.x, y }, travel);
  }
  const halfWidth = (y - target.y) / Math.tan(HOOK_ARC_MIN + 0.15);
  const x = Math.max(target.x - halfWidth, Math.min(target.x + halfWidth, m.x));
  return walkWorldMonster(m, { x, y }, travel);
}

function moveOnWorldNav(m, nav, goal, travel) {
  const path = worldPaths.get(m) ?? {};
  const cached = path.waypoint;
  if (!cached || Math.hypot(m.x - cached.x, m.y - cached.y) < 0.05 || path.field !== nav) {
    path.waypoint = World.navDir(nav, m.x, m.y);
    path.field = nav;
    worldPaths.set(m, path);
  }
  // Grid clearance is baked into the field. Follow cell centers through corners.
  if (path.waypoint) return walkWorldMonster(m, path.waypoint, travel, true);
  return walkWorldMonster(m, goal, travel);
}

function moveTowardWorldPoint(m, goal, travel) {
  if (!worldSolidContact(m.x, m.y, goal.x - m.x, goal.y - m.y, Math.min(m.r, World.ARENA.monsterPad))) {
    worldPaths.delete(m);
    return walkWorldMonster(m, goal, travel);
  }
  const path = worldPaths.get(m) ?? {};
  if (path.destination?.x !== goal.x || path.destination?.y !== goal.y) {
    path.destination = { x: goal.x, y: goal.y };
    path.returnNav = World.buildNav(encounter.world, { goal });
    worldPaths.set(m, path);
  }
  return moveOnWorldNav(m, path.returnNav, goal, travel);
}

function pushWorldMonster(from, m, amount) {
  if (m.worldBoss && World.BOSSES[m.worldBoss].anchored) return;
  const dx = m.x - from.x, dy = m.y - from.y;
  const d = Math.hypot(dx, dy);
  const resist = World.MONSTERS[m.worldKind]?.knockbackResist ?? 0;
  const push = amount * (1 - resist);
  const vx = d > 0.5 ? dx / d * push : 0;
  const vy = d > 0.5 ? dy / d * push : push;
  const hit = worldSolidContact(m.x, m.y, vx, vy, Math.min(m.r, World.ARENA.monsterPad));
  const t = hit ? Math.max(0, hit.t - CONTACT_EPSILON) : 1;
  m.x = Math.max(m.r, Math.min(W - m.r, m.x + vx * t));
  m.y = Math.max(PLATFORM_Y + m.r, Math.min(H - m.r, m.y + vy * t));
  worldPaths.delete(m);
}

function worldPickTarget(m, rule, players) {
  const lane = slots[m.lane]?.player;
  if (rule === 'lane' && lane && !lane.downed) return lane;
  const score = p => {
    if (rule === 'lowest') return p.oil;
    if (rule === 'highest') return -p.oil;
    return Math.hypot(m.x - p.x, m.y - p.y) * (rule === 'farthest' ? -1 : 1);
  };
  return players.reduce((best, p) => !best || score(p) < score(best) ? p : best, null);
}

function worldCanInterrupt(m, hammer = false, hit = 0) {
  const def = World.MONSTERS[m.worldKind];
  const rule = World.ATTACKS[def?.attack.type]?.interrupt;
  if (rule === 'heavy') return hammer || hit >= m.maxHp * def.poise.heavyHitPct;
  return rule !== false;
}

function cancelWorldAttack(m) {
  const def = World.MONSTERS[m.worldKind];
  if (m.lunge) m.retreating = true;
  m.lunge = false;
  m.state = 'approach';
  m.attackAim = null;
  m.summonTargetId = null;
  m.bossAttack = null;
  m.pickNewTarget = true;
  m.recoverUntil = combatTime + (def?.attack.recover ?? 0.65);
  if (!def?.phase || combatTime < (m.blinkReadyAt ?? 0)) return;
  m.blinkReadyAt = combatTime + def.phase.blinkCd;
  const target = slots[m.targetSlot]?.player;
  if (target) pushWorldMonster(target, m, def.phase.blink);
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 12, color: '#bcabe3' });
}

function shakeWorldMoths(p) {
  if (!encounter.world) return;
  for (const m of monsters) {
    if (!m.alive || m.worldKind !== 'moth' || m.state !== 'latched' || m.targetSlot !== p.slot) continue;
    const { push, stun } = World.MONSTERS.moth.attack.shake;
    worldStun(m, stun, p);
    pushWorldMonster(p, m, push);
  }
}

function worldPlayerHit(p, amount, m, attack, web) {
  if (p.summonId != null) return hurtSummon(p, amount);
  const canBlock = World.ATTACKS[attack]?.block.includes('ore');
  if (canBlock && shieldOil(p) <= 0 && p.holding) {
    encounter.minerStats[p.slot].blocks++;
    playSound('shieldBlock', p);
    blockWithHeldOre(p);
    worldText(p.x, minerBodyY(p), '矿石挡弹！', '#80e5ff');
    return;
  }
  const oil = p.oil;
  losePlayerOil(p, amount, true, m);
  if (p.oil < oil) worldSound('hurt', p);
  if (web && p.oil < oil && !p.downed) {
    worldSound('webbed', p);
    p.webUntil = combatTime + web.sec;
    p.webMods = web;
    worldText(p.x, minerBodyY(p), '蛛网减速', '#b0d574');
  }
}

function drainWorldOil(p, m, dt, perSecond) {
  m.drainOil = (m.drainOil ?? 0) + perSecond * dt;
  const units = Math.floor(m.drainOil + 1e-6);
  if (units < 1) return;
  m.drainOil -= units;
  losePlayerOil(p, units, false, m);
}

function worldProjectile(m, target, attack, damage, offset = 0) {
  const angle = Math.atan2(target.y - m.y, target.x - m.x) + offset;
  const speed = attack.speed ?? World.MONSTERS.crossbow.attack.speed;
  enemyProjectiles.push({
    x: m.x, y: m.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    r: attack.type === 'glob' ? 9 : m.worldBoss ? 8 : 6, damage,
    world: attack.type, web: attack.web, attackerId: m.id,
  });
}

function updateWorldProjectile(proj, step, players) {
  const dx = proj.vx * step, dy = proj.vy * step;
  const player = firstContact(players.map(p => ({ x: p.x, y: p.y, r: p.r, alive: !p.downed, source: p })),
    proj.x, proj.y, dx, dy, proj.r);
  const wall = worldSolidContact(proj.x, proj.y, dx, dy, proj.r / 2);
  const t = Math.min(player?.t ?? 1, wall?.t ?? 1);
  proj.x += dx * t;
  proj.y += dy * t;
  igniteWorldBarrels(proj.x, proj.y, proj.r, undefined, 'monster');
  if (wall && wall.t === t) return false;
  if (player) {
    if (!blockWithWisp(player.body.source)) {
      worldPlayerHit(player.body.source, proj.damage, monsters.find(m => m.id === proj.attackerId), proj.world, proj.web);
    }
    return false;
  }
  return proj.x > -20 && proj.x < W + 20 && proj.y > -20 && proj.y < H + 20;
}

function worldZapMiners(m, target, damage, chain) {
  const hit = (p, from, strength) => {
    addEffect({ kind: 'line', x1: from.x, y1: from.y, x2: p.x, y2: p.y, color: '#b4f7ff' });
    worldPlayerHit(p, strength, m, 'zap');
  };
  hit(target, m, damage);
  if (!chain) return;
  const next = getAliveOccupiedPlayers().filter(p => p !== target && Math.hypot(target.x - p.x, target.y - p.y) <= chain.range)
    .sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))[0];
  if (next) hit(next, target, damage * chain.pct);
}

function finishWorldAttack(m, target, def) {
  const a = def.attack;
  const aim = m.attackAim;
  const d = Math.hypot(m.x - target.x, m.y - target.y);
  m.state = 'approach';
  m.attackAim = null;
  m.pickNewTarget = true;
  m.recoverUntil = combatTime + (a.recover ?? a.cooldown ?? 0);
  if (a.type !== 'none') worldSound('atk:' + a.type);
  switch (a.type) {
    case 'bite':
      m.summonTargetId = null;
      if (target.summonId == null && m.station) {
        m.state = 'dash';
        m.lunge = true;
        m.attackAim = { x: target.x, y: target.y };
      } else if (d <= a.range + (target.summonId != null ? target.r : 0)) worldPlayerHit(target, m.attackDamage, m, 'bite');
      break;
    case 'dash':
    case 'swoop':
      m.state = 'dash';
      m.attackAim = aim;
      break;
    case 'bolt':
    case 'glob':
    case 'fireline':
      worldProjectile(m, aim, a, m.attackDamage);
      if (a.strip) encounter.world.hazards.push({
        line: [m.x, m.y, aim.x, aim.y], r: a.strip.width / 2,
        until: combatTime + a.strip.sec, burn: a.strip.burn, igniteOre: a.strip.igniteOre,
      });
      break;
    case 'slam':
    case 'explode':
      if (target.summonId == null && m.station && d > a.radius * 0.6 + 1) {
        m.state = 'dash';
        m.lunge = true;
        m.attackAim = { x: target.x, y: target.y };
      } else worldMonsterBlast(m, a);
      break;
    case 'zap':
      worldZapMiners(m, target, m.attackDamage, a.chain);
      break;
    case 'drain':
      if (d <= m.r + target.r + 10) m.state = 'latched';
      break;
  }
}

function advanceWorldDash(m, target, travel, attack) {
  const aim = m.attackAim;
  const dx = aim.x - m.x, dy = aim.y - m.y;
  const d = Math.hypot(dx, dy);
  const stride = Math.min(d, travel * (attack.dashSpeed ?? 4));
  const vx = d ? dx / d * stride : 0, vy = d ? dy / d * stride : 0;
  const contact = m.r + target.r + 4;
  const hit = worldCircleContact(m.x, m.y, vx || (d ? 0 : 1e-9), vy, target.x, target.y, contact);
  const solid = attack.type === 'dash' && worldSolidContact(m.x, m.y, vx, vy, m.r);
  const t = Math.min(hit?.t ?? 1, solid?.t ?? 1);
  m.x += vx * t;
  m.y += vy * t;
  igniteWorldBarrels(m.x, m.y, m.r, undefined, 'monster');
  if (solid && solid.t === t) {
    const bounce = solid.mechanism && World.MECHANISMS[solid.mechanism.kind].monsterKnock || attack.bounce;
    const length = Math.hypot(vx, vy) || 1;
    pushWorldMonster({ x: m.x + vx / length, y: m.y + vy / length }, m, bounce);
    worldStun(m, attack.stunOnWall);
    worldSound('stunned');
    m.worldVulnerableUntil = combatTime + attack.stunOnWall;
  } else if (hit || d - stride < 0.05) {
    cancelWorldAttack(m);
    if (hit) {
      worldPlayerHit(target, m.attackDamage, m, attack.type);
      pushWorldMonster(target, m, attack.bounce ?? 30);
    }
  }
}

// ================================================================ 精英变体
// 返回 true 表示这一帧它在忙变体的事（钻在土里），不走路也不出招
function updateEliteVariant(m, players) {
  const v = World.ELITE_VARIANTS[m.variant];
  if (!m.alive || !v) return false;
  const now = combatTime;
  const held = m.rootedUntil > now || m.stunUntil > now;
  if (m.variant === 'plates') {
    if (m.plates >= v.max) m.plateRegenAt = null;
    else if (m.plateRegenAt == null) m.plateRegenAt = now + v.regen;
    else if (now >= m.plateRegenAt) {
      m.plates++;
      m.plateRegenAt = m.plates < v.max ? now + v.regen : null;
      worldText(m.x, m.y - m.r - 10, '雷甲 +1', v.color);
    }
    return false;
  }
  if (m.variant === 'magma') return false;
  if (m.variant === 'burrow') {
    if (m.burrowUntil) {
      if (now < m.burrowUntil) return true;
      m.burrowUntil = 0;
      m.worldIntangible = false;
      // 往目标冒出来，但不冒到脸上：停在近身站位外面
      const target = slots[m.targetSlot]?.player ?? worldPickTarget(m, 'nearest', players);
      const room = target ? Math.hypot(target.x - m.x, target.y - m.y) - (target.r + m.r + v.keepOff) : 0;
      if (room > 0) moveTowardWorldPoint(m, target, Math.min(v.advance, room));
      m.variantAt = now + v.every;
      addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 14, color: v.color, life: 0.35, maxLife: 0.35 });
      worldSound('burrowUp');
      return false;
    }
    if (held) return false;
    const target = slots[m.targetSlot]?.player;
    const far = !target || Math.hypot(target.x - m.x, target.y - m.y) > target.r + m.r + v.minDist;
    if (now >= m.variantAt && m.state === 'approach' && far) {
      m.burrowUntil = now + v.dur;
      m.worldIntangible = true;
      addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 10, color: v.color, life: 0.35, maxLife: 0.35 });
      worldSound('burrowDown');
      return true;
    }
    return false;
  }
  if (held) {
    // 被定住 / 晕住：回炉重新计时、鼠王憋着、闪身取消
    if (m.variant === 'mender') m.variantAt = now + v.every;
    else if (m.variant === 'ratcall') m.variantAt = Math.max(m.variantAt, now);
    else if (m.variant === 'blink' && m.blinkTo) {
      m.blinkTo = null;
      m.variantAt = now + v.every;
    }
    return false;
  }
  if (m.variant === 'ratcall') {
    if (now < m.variantAt) return false;
    m.variantAt = now + v.every;
    const alive = monsters.filter(o => o.alive && o.parentId === m.id).length;
    const n = Math.min(v.n, v.maxAlive - alive, v.maxTotal - (m.called ?? 0));
    for (let i = 0; i < n; i++) {
      const x = Math.max(12, Math.min(W - 12, m.x + (i * 2 - n + 1) * (m.r + 8)));
      spawnWorldMonster({ kind: 'rat', x, y: m.y, parentId: m.id, wave: m.wave, lane: m.lane, mouth: m.mouthId, noGold: true });
    }
    if (n > 0) {
      m.called = (m.called ?? 0) + n;
      worldText(m.x, m.y - m.r - 10, '鼠王叫人', v.color);
      worldSound('spawn');
    }
    return false;
  }
  if (m.variant === 'mender') {
    if (now < m.variantAt) return false;
    m.variantAt = now + v.every;
    let healed = 0;
    for (const o of monsters) {
      if (!o.alive || !o.worldKind || o.hp >= o.maxHp || Math.hypot(o.x - m.x, o.y - m.y) > v.r) continue;
      const add = Math.min(o.maxHp - o.hp, Math.max(1, Math.round(o.maxHp * v.pct)));
      o.hp += add;
      healed += add;
    }
    addEffect({ kind: 'ring', x: m.x, y: m.y, r: v.r, color: v.color, life: 0.5, maxLife: 0.5 });
    worldSound('mend');
    if (healed) worldText(m.x, m.y - m.r - 10, `回炉 +${healed}`, v.color);
    return false;
  }
  if (m.variant === 'blink') {
    if (m.blinkTo) {
      if (now < m.blinkAt) return false;
      const to = m.blinkTo;
      m.blinkTo = null;
      m.variantAt = now + v.every;
      addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 10, color: v.color, life: 0.3, maxLife: 0.3 });
      m.x = to.x;
      m.y = to.y;
      worldPaths.delete(m);
      addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 14, color: v.color, life: 0.35, maxLife: 0.35 });
      worldSound('blink');
      return false;
    }
    if (now < m.variantAt || m.state !== 'approach') return false;
    const to = eliteBlinkSpot(m, v.dist, players);
    if (!to) {
      m.variantAt = now + 1;
      return false;
    }
    m.blinkTo = to;
    m.blinkAt = now + v.warn;
    return false;
  }
  return false;
}

// 闪身落点：朝目标的方向左右横跳（轮流换边），撞墙就停在墙前，太短就换另一边
function eliteBlinkSpot(m, dist, players) {
  const target = slots[m.targetSlot]?.player ?? worldPickTarget(m, 'nearest', players);
  let ax = target ? target.x - m.x : 0, ay = target ? target.y - m.y : 1;
  const len = Math.hypot(ax, ay) || 1;
  ax /= len; ay /= len;
  m.blinkSide = -(m.blinkSide || -1);
  for (const side of [m.blinkSide, -m.blinkSide]) {
    const vx = -ay * side * dist, vy = ax * side * dist;
    const hit = worldSolidContact(m.x, m.y, vx, vy, Math.min(m.r, World.ARENA.monsterPad));
    const t = hit ? Math.max(0, hit.t - CONTACT_EPSILON) : 1;
    const x = Math.max(m.r, Math.min(W - m.r, m.x + vx * t));
    // 不往矿工站的平台底下闪：落点离平台至少 90
    const y = Math.max(PLATFORM_Y + Math.max(m.r, 90), Math.min(H - m.r, m.y + vy * t));
    if (Math.hypot(x - m.x, y - m.y) < dist * 0.5) continue;
    // 不闪到矿工身上
    if (players.some(p => Math.hypot(p.x - x, p.y - y) < p.r + m.r + 40)) continue;
    return { x, y };
  }
  return null;
}

// 熔壳 / 雷甲：伤害先过这一层（持续伤害不打掉雷甲）
function eliteVariantTaken(m, amount, impact = {}) {
  const v = World.ELITE_VARIANTS[m.variant];
  if (!v) return amount;
  if (m.variant === 'magma' && !(m.status?.burn > 0)) return amount * v.taken;
  if (m.variant === 'plates' && m.plates > 0 && !impact.dot) {
    worldSound('plateCrack');
    if (impact.zap) {
      m.plates--;
      worldText(m.x, m.y - m.r - 10, '电碎雷甲', v.color);
      return amount;
    }
    m.plates--;
    worldText(m.x, m.y - m.r - 10, '雷甲挡下', v.color);
    return amount * (1 - v.block);
  }
  return amount;
}

function worldMonsterAmbient(m, def, players) {
  const room = encounter.world;
  if (def.phase) {
    const nearLamp = room.mechanisms.some(d => (d.kind === 'lamp' && d.state.litUntil > room.time &&
      Math.hypot(d.x - m.x, d.y - m.y) <= World.MECHANISMS.lamp.lightR));
    m.worldIntangible = !nearLamp && !puddleFor(m) &&
      !players.some(p => Math.hypot(p.x - m.x, p.y - m.y) <= def.phase.revealR);
  }
  if (room.time < (m.nextTerrainDamage ?? 0)) return;
  m.nextTerrainDamage = room.time + 1;
  let burn = 0;
  for (const h of room.hazards) {
    const dist = h.line ? World.geometry.pointSegDist(m.x, m.y, ...h.line) : Math.hypot(m.x - h.x, m.y - h.y);
    if (dist <= h.r + m.r) burn += h.burn;
  }
  for (const d of room.mechanisms) {
    if (d.kind === 'lava_pool' && Math.hypot(d.x - m.x, d.y - m.y) <= d.r) {
      burn += World.MECHANISMS.lava_pool.burnPerSec;
      if (m.stolenOre) {
        m.stolenOre = null;
        worldSound('melt');
      }
    }
  }
  if (burn) damageMonster(m, burn, null, null, { dot: true });
}

function advanceWorldThief(m, def, travel) {
  const room = encounter.world;
  const rules = def.thief;
  const mouth = room.mouths.find(e => e.id === m.mouthId) ?? room.mouths.find(e => !e.sealedBy);
  if (m.stolenOre || combatTime - m.bornAt >= rules.giveUp) {
    if (!mouth) { m.alive = false; return; }
    moveTowardWorldPoint(m, World.mouthSpawnPoint(mouth), travel * rules.carrySpeed);
    if (Math.hypot(m.x - mouth.x, m.y - mouth.y) <= MOUTH_RADIUS + m.r) m.alive = false;
    return;
  }
  const quota = encounter.growthMode === 'mine' ? encounter.quota - encounter.gathered : 0;
  const free = ores.filter(o => o.alive && !o.pedestal && !o.type.fieldKind && o.type.rarity.id !== 'bag');
  const spare = free.filter(countsTowardVein).length > quota;
  const preference = o => {
    const i = rules.prefer.indexOf(o.type.rarity.id);
    return i < 0 ? rules.prefer.length : i;
  };
  const ore = free.filter(o => spare || !countsTowardVein(o))
    .sort((a, b) => preference(a) - preference(b) || Math.hypot(m.x - a.x, m.y - a.y) - Math.hypot(m.x - b.x, m.y - b.y))[0];
  if (!ore) return;
  moveTowardWorldPoint(m, ore, travel);
  if (Math.hypot(m.x - ore.x, m.y - ore.y) <= m.r + ore.r) {
    ore.alive = false;
    m.stolenOre = { type: ore.type, bonus: ore.bonus };
    worldSound('steal');
    worldText(m.x, m.y, '矿被偷了', '#e9cb86');
  }
}

function worldMonsterSupport(m, def) {
  if (!def.support || combatTime < (m.supportAt ?? m.bornAt + def.support.every)) return;
  m.supportAt = combatTime + def.support.every;
  const others = nearbyMonsters(m, m.attackKeep).filter(other => !other.worldBoss);
  const { ward, wardSec, haste } = def.support;
  if (others.length) addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 20, color: '#b692ed' });
  for (const other of others) {
    other.wardUntil = combatTime + wardSec;
    other.wardPct = ward;
    if (chapter.stage === haste.ch) {
      other.hasteUntil = combatTime + haste.sec;
      other.hastePct = haste.speed;
    }
  }
}

// Melee foes do not walk up and park on the miner (a body on the deck blocks every cast). Each one
// picks a random spot in front of the hook (inside the arc, MELEE_STATION.min-max px out, with a clean
// hook line to it), winds up there, lunges in to land the hit and falls back to a fresh spot.
const MELEE_STATION = { min: 105, max: 190, tries: 16, settle: 6, lunge: 7, retreat: 3, patience: 6, rest: 0.5 };
const LUNGE_ATTACKS = ['bite', 'slam', 'explode'];

function meleeStationFree(m, pit, x, y) {
  if (x < m.r || x > W - m.r || y < PLATFORM_Y + m.r + 24 || y > H - m.r) return false;
  if (!inHookReach(pit, x, y) || !oreSiteFree(x, y, m.r)) return false;
  if (terrain.some(rock => rock.alive && blocksHookPath(pit, x, y, rock))) return false;
  if (worldContact(pit.x, pit.y, x - pit.x, y - pit.y, HOOK_HIT_RADIUS, 'supply')) return false;
  return !monsters.some(o => o !== m && o.alive && o.station &&
    Math.hypot(o.station.x - x, o.station.y - y) < o.r + m.r + 10);
}

function assignMeleeStation(m, target) {
  const pit = slots[target.slot];
  const random = worldOrRandom();
  const phase = World.MONSTERS[m.worldKind]?.phase;
  // A phasing foe must stay close enough to be seen (and hooked) while it winds up.
  const far = phase ? Math.max(MELEE_STATION.min + 10, phase.revealR - m.r - 4) : MELEE_STATION.max;
  const lo = HOOK_ARC_MIN + 0.14, hi = HOOK_ARC_MAX - 0.14;
  let here = Math.atan2(m.y - target.y, m.x - target.x);
  if (here < 0) here = here > -Math.PI / 2 ? 0 : Math.PI;
  for (let i = 0; i < MELEE_STATION.tries; i++) {
    // Stay on the side the foe is already on first, then take any spot in the arc.
    const spread = i < MELEE_STATION.tries / 2 ? 1.4 : hi - lo;
    const center = Math.max(lo + spread / 2, Math.min(hi - spread / 2, here));
    const angle = Math.max(lo, Math.min(hi, center + (random() - 0.5) * spread));
    const dist = MELEE_STATION.min + random() * (far - MELEE_STATION.min);
    const x = target.x + Math.cos(angle) * dist, y = target.y + Math.sin(angle) * dist;
    if (meleeStationFree(m, pit, x, y)) {
      m.station = { x, y, slot: target.slot, at: combatTime, reach: far + 40 };
      return m.station;
    }
  }
  m.station = { ...arcSpot(target, m.x, m.y, MELEE_STATION.min + 15, 0.14), slot: target.slot, at: combatTime, reach: far + 40 };
  return m.station;
}

function worldMonsterBlast(m, a) {
  for (const p of getAliveOccupiedPlayers()) {
    for (const target of [p, ...p.summons]) {
      if (Math.hypot(target.x - m.x, target.y - m.y) <= a.radius + target.r) worldPlayerHit(target, m.attackDamage, m, a.type);
    }
  }
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: a.radius, color: '#ef8c50' });
  igniteWorldBarrels(m.x, m.y, a.radius, undefined, 'monster');
  if (a.type === 'explode' && m.alive) damageMonster(m, m.hp);
}

function advanceWorldLunge(m, target, travel, def) {
  const a = def.attack;
  const aim = m.attackAim ?? target;
  // Bites stop at the miner's body, a slam lands just short so the shockwave covers the deck.
  const reach = a.type === 'slam' ? a.radius * 0.6 : m.r + target.r + 4;
  const dx = aim.x - m.x, dy = aim.y - m.y, d = Math.hypot(dx, dy);
  const left = Math.max(0, d - reach);
  const pace = travel / Math.max(m.speed, 0.01);
  const stride = Math.min(left, Math.max(MELEE_STATION.lunge, m.speed * 6) * pace);
  const vx = d ? dx / d * stride : 0, vy = d ? dy / d * stride : 0;
  const solid = stride > 0 && worldSolidContact(m.x, m.y, vx, vy, Math.min(m.r, World.ARENA.monsterPad));
  const t = solid ? Math.max(0, solid.t - CONTACT_EPSILON) : 1;
  m.x += vx * t;
  m.y += vy * t;
  if (!solid && stride < left - 0.01) return;
  if (a.type === 'bite') {
    if (Math.hypot(target.x - m.x, target.y - m.y) <= m.r + target.r + 8) worldPlayerHit(target, m.attackDamage, m, 'bite');
  } else worldMonsterBlast(m, a);
  if (!m.alive) return;
  m.state = 'approach';
  m.attackAim = null;
  m.lunge = false;
  m.retreating = true;
  assignMeleeStation(m, target);
}

function updateWorldMonster(m, dt, step, activePulses) {
  const players = getAliveOccupiedPlayers();
  if (m.worldBoss) return updateWorldBoss(m, dt, step, activePulses, players);
  const def = World.MONSTERS[m.worldKind], a = def.attack;
  worldMonsterAmbient(m, def, players);
  if (m.variant && updateEliteVariant(m, players)) return;
  if (!m.alive || m.rootedUntil > combatTime || m.stunUntil > combatTime) return;
  const slow = m.slowedUntil > combatTime ? 1 - m.slowPct : 1;
  const haste = m.hasteUntil > combatTime ? 1 + m.hastePct : 1;
  const travel = m.speed * step * slow * haste;
  if (m.raider && advanceWorldRaider(m, def, travel)) return;
  if (def.thief) return advanceWorldThief(m, def, travel);
  if (def.spawner) {
    const s = def.spawner;
    if (combatTime >= (m.hatchAt ?? m.bornAt + s.every) && (m.hatched ?? 0) < s.maxTotal &&
        monsters.filter(other => other.alive && other.parentId === m.id).length < s.maxAlive) {
      m.hatched = (m.hatched ?? 0) + 1;
      m.hatchAt = combatTime + s.every;
      spawnWorldMonster({ kind: s.kind, x: m.x, y: m.y, parentId: m.id, wave: m.wave, lane: m.lane, mouth: m.mouthId });
    }
    return;
  }
  const flee = World.CHAMPIONS[m.champion]?.fleeBelow;
  if (flee && m.hp <= m.maxHp * flee && m.mouthId) {
    cancelWorldAttack(m);
    const mouth = encounter.world.mouths.find(e => e.id === m.mouthId);
    moveTowardWorldPoint(m, World.mouthSpawnPoint(mouth), travel);
    if (Math.hypot(m.x - mouth.x, m.y - mouth.y) <= m.r + MOUTH_RADIUS) {
      m.alive = false;
      worldText(m.x, m.y, '金怪逃走了');
    }
    return;
  }
  let target = slots[m.targetSlot]?.player;
  if (!target || target.downed || (m.pickNewTarget && m.state === 'approach' && combatTime >= (m.recoverUntil ?? 0))) {
    target = worldPickTarget(m, def.target, players);
    if (!target) return;
    if (m.state !== 'approach') cancelWorldAttack(m);
    m.targetSlot = target.slot;
    m.pickNewTarget = false;
  }
  worldMonsterSupport(m, def);
  if (m.summonTargetId != null) {
    const helper = target.summons.find(s => s.summonId === m.summonTargetId);
    if (helper) target = helper;
    else cancelWorldAttack(m);
  } else if (m.state === 'approach' && ['bite', 'dash', 'swoop'].includes(a.type)) {
    target = findMeleeHelper(target, m, m.attackRange) ?? target;
  }
  if (def.tether && combatTime >= (m.arcLinkAt ?? 0) && m.arcLinkId == null) {
    const other = nearbyMonsters(m, def.tether.range).find(o => o.worldKind === 'eel' && o.arcLinkId !== m.id);
    if (other) m.arcLinkId = other.id;
  }
  if (m.arcLinkId != null && !monsters.some(o => o.alive && o.id === m.arcLinkId && Math.hypot(o.x - m.x, o.y - m.y) <= def.tether.range)) {
    m.arcLinkId = null;
  }
  if (m.state === 'dash') return m.lunge ? advanceWorldLunge(m, target, travel, def) : advanceWorldDash(m, target, travel, a);
  if (m.state === 'latched') {
    if (Math.hypot(m.x - target.x, m.y - target.y) <= m.r + target.r + 10) return drainWorldOil(target, m, dt, m.attackDamage);
    cancelWorldAttack(m);
  }
  if (m.state === 'windup') {
    m.windup += step * slow * (activePulses.some(p => withinPulse(p, m.x, m.y)) ? 0.55 : 1);
    if (m.windup >= m.windupMax) finishWorldAttack(m, target, def);
    return;
  }

  const d = Math.hypot(m.x - target.x, m.y - target.y);
  const inArc = inHookArc(target, m.x, m.y);
  const preferred = m.attackKeep || a.hover || Math.max(30, m.r + target.r + 4);
  const lunger = LUNGE_ATTACKS.includes(a.type) && target.summonId == null && !m.attackKeep;
  if (lunger && (!m.station || m.station.slot !== target.slot ||
      (!m.retreating && combatTime - m.station.at > MELEE_STATION.patience * 2))) assignMeleeStation(m, target);
  const atStation = lunger && Math.hypot(m.x - m.station.x, m.y - m.station.y) <= MELEE_STATION.settle;
  if (def.burrow) {
    if (m.worldIntangible && (lunger ? atStation : d <= def.burrow.surfaceAt) && inArc) {
      m.worldIntangible = false;
      m.burrowAt = combatTime + def.burrow.reburrow;
      if (def.burrow.kickSlag) dropWorldOre('slag', m.x + m.r + 24, m.y + 26);
      const ore = ores.find(o => o.alive && !o.type.fieldKind && Math.hypot(o.x - m.x, o.y - m.y) <= o.r + m.r);
      if (ore) {
        ore.alive = false;
        if (!dropWorldOre(null, ore.x, ore.y + def.burrow.tossOre, ore.type, ore.bonus)) ore.alive = true;
      }
    } else if (!m.worldIntangible && d > def.burrow.surfaceAt && combatTime >= m.burrowAt) m.worldIntangible = true;
  }
  if (lunger) {
    // After a lunge the foe stands still a moment at its new spot: a window to hook it.
    if (atStation && m.retreating) {
      m.recoverUntil = Math.max(m.recoverUntil ?? 0, combatTime + MELEE_STATION.rest);
      m.retreating = false;
    }
    const ready = combatTime >= (m.recoverUntil ?? 0) && !(def.burrow && m.worldIntangible);
    // A foe that cannot reach its spot for a while attacks from where it stands (still out in front).
    const patient = combatTime - m.station.at > MELEE_STATION.patience && d >= MELEE_STATION.min * 0.75 && d <= m.station.reach;
    if (ready && inArc && (atStation || patient)) {
      m.retreating = false;
      m.attackAim = { x: target.x, y: target.y };
      m.summonTargetId = null;
      startEnemyWindup(m, target);
      return;
    }
    if (atStation) return;
    const pace = m.retreating ? travel * MELEE_STATION.retreat : travel;
    if (def.move === 'fly' || (def.burrow && m.worldIntangible)) return walkWorldMonster(m, m.station, pace, true);
    if (m.reachedGoalStrip || m.y <= World.ARENA.goalY + 0.01 || World.navCellDist(worldNav, m.x, m.y) === 0) {
      m.reachedGoalStrip = true;
      return moveTowardWorldPoint(m, m.station, pace);
    }
    return moveOnWorldNav(m, worldNav, m.station, pace);
  }
  const range = m.attackKeep ? m.attackKeep + 20 : a.type === 'drain' ? preferred + 3 : m.attackRange;
  const targetInArc = target.summonId != null ? inHookArc(slots[target.slot].player, m.x, m.y) : inArc;
  const inPosition = targetInArc && d <= range &&
    (!m.attackKeep || !worldSolidContact(m.x, m.y, target.x - m.x, target.y - m.y, 3));
  if (inPosition && !(def.burrow && m.worldIntangible) && combatTime >= (m.recoverUntil ?? 0)) {
    m.attackAim = { x: target.x, y: target.y };
    m.summonTargetId = target.summonId ?? null;
    startEnemyWindup(m, target);
    return;
  }
  if (target.summonId != null && !m.worldIntangible) {
    return walkWorldMonster(m, target, travel, def.move === 'fly');
  }
  const goal = arcSpot(target, m.x, m.y, m.attackKeep || a.hover ? preferred : Math.min(preferred, range * 0.85), 0.12);
  const free = def.move === 'fly' || (def.burrow && m.worldIntangible);
  if (free || (m.attackKeep && inPosition)) {
    walkWorldMonster(m, goal, travel, free);
  } else if (m.reachedGoalStrip || m.y <= World.ARENA.goalY + 0.01 || World.navCellDist(worldNav, m.x, m.y) === 0) {
    m.reachedGoalStrip = true;
    moveThroughWorldStaging(m, target, goal, travel);
  } else {
    moveOnWorldNav(m, worldNav, goal, travel);
  }
}

function worldMonsterDeath(m, p) {
  const def = World.MONSTERS[m.worldKind];
  if (!def) return;
  const mod = World.MODIFIERS[encounter.world.modifier];
  const ch = World.CHAMPIONS[m.champion];
  const thiefGold = m.stolenOre ? def.thief.bonusGold * (mod?.thiefGold ?? 1) : 0;
  const baseGold = m.noGold ? 0 : (m.champion || m.variant ? World.CHAMPION_GOLD : 0) + (def.drops?.gold ?? 0) + thiefGold +
    (m.bonusGold ?? 0) + (m.worldKind === 'rat' ? mod?.ratGold ?? 0 : 0);
  const receiver = p ?? pickMonsterTarget(m.x, m.y);
  if (baseGold && receiver) addBuildGold(receiver, Math.round(baseGold * (ch?.goldMult ?? 1)));
  if (m.stolenOre) dropWorldOre(null, m.x, m.y, m.stolenOre.type, m.stolenOre.bonus);
  for (const id of def.drops?.ores ?? []) dropWorldOre(id, m.x, m.y);
  for (const split of [def.onDeath?.split, ch?.onDeathSpawn]) {
    if (!split) continue;
    for (let i = 0; i < split.n; i++) spawnWorldMonster({
      kind: split.kind, x: Math.max(m.r, Math.min(W - m.r, m.x + (i * 2 - split.n + 1) * m.r)),
      y: m.y, wave: m.wave, lane: m.lane, mouth: m.mouthId,
    });
  }
  if (def.onDeath?.puddle) {
    const h = def.onDeath.puddle;
    encounter.world.hazards.push({ ...h, x: m.x, y: m.y, until: combatTime + h.sec });
  }
  if (def.deathBlast) worldBlast(m.x, m.y, def.deathBlast.radius, def.deathBlast.units, p);
  if (ch?.deathBlast) worldBlast(m.x, m.y, ch.deathBlast.radius, 0, p, null, m.maxHp * ch.deathBlast.pctOwnHp);
}

function startWorldBossAttack(b, m, player, event, players) {
  worldSound('bossAttack:' + event.kind);
  if (event.kind === 'tether') {
    const target = worldPickTarget(m, 'highest', players);
    if (target) {
      b.tetherSlot = target.slot;
      b.drainOil = 0;
      worldText(m.x, m.y, '吸油线 · 飞矿可切断', '#9ae1ff');
    }
    return;
  }
  const targets = event.all ? players : [player];
  m.bossAttack = { ...event, targets: targets.map(p => ({ x: p.x, y: p.y, slot: p.slot })) };
  m.windupMax = event.windup * 60;
  startEnemyWindup(m, player);
}

function finishWorldBossAttack(m) {
  const a = m.bossAttack;
  const scale = World.ROOM_SCALE.boss.dmg(chapter.stage);
  const damage = Math.min(World.HIT_CAP, Math.round(a.dmg * World.DMG_UNIT[chapter.stage][currentPlayerCount] * scale * deepMod('bossDmg')));
  m.state = 'approach';
  m.bossAttack = null;
  const players = getAliveOccupiedPlayers();
  for (const target of a.targets) {
    if (a.kind === 'column') {
      addEffect({ kind: 'line', x1: target.x, y1: PLATFORM_Y + 10, x2: target.x, y2: m.y, color: '#ffcc75' });
      for (const p of players) if (Math.abs(p.x - target.x) <= a.width / 2 + p.r) worldPlayerHit(p, damage, m, 'bite');
    } else if (a.kind === 'volley') {
      for (let i = 0; i < a.bolts; i++) worldProjectile(m, target, { type: a.shot ?? 'bolt' }, damage, (i - (a.bolts - 1) / 2) * a.spread);
    } else if (a.kind === 'lob') {
      addEffect({ kind: 'ring', x: target.x, y: target.y, r: a.radius, color: '#ff7845' });
      for (const p of players) {
        if (Math.hypot(p.x - target.x, p.y - target.y) <= a.radius + p.r) worldPlayerHit(p, damage, m, 'fireline');
      }
    } else if (a.kind === 'zap') {
      const p = slots[target.slot]?.player;
      if (p && !p.downed) worldZapMiners(m, p, damage, a.chain);
    }
  }
}

function worldBossSignature(room, event) {
  if (event.id === 'seal_plates') {
    for (const i of event.spots) {
      const spot = room.boss.spots.plates[i];
      const g = { ...spot, kind: 'kicker' };
      const [x1, y1, x2, y2] = World.geometry.kickerEnds(g);
      room.mechanisms.push({
        id: 'plate-' + event.index + '-' + i, kind: 'plate', x: spot.x, y: spot.y, x1, y1, x2, y2,
        thick: World.MECHANISMS.kicker.thick, state: { until: room.time + event.duration },
      });
    }
  } else if (event.id === 'backflow') {
    room.lavaBands = Math.min(event.maxBands, room.lavaBands + 1);
  } else if (event.id === 'lights_out') {
    World.setDark(room, event.duration);
    room.lightRadius = event.radius;
  } else if (event.id === 'rat_dens') {
    worldDigDens(room, event);
  } else if (event.id === 'slag_armor') {
    const boss = monsters.find(m => m.alive && m.worldBoss);
    if (boss && event.grown) {
      worldText(boss.x, boss.y - boss.r - 18, `渣甲长回来了 · ${event.armor} 块`, '#c9d1d9');
      addEffect({ kind: 'ring', x: boss.x, y: boss.y, r: boss.r + 14, color: '#9aa4ae' });
    }
  } else if (event.id === 'toll') {
    const boss = monsters.find(m => m.alive && m.worldBoss);
    if (boss) worldText(boss.x, boss.y - boss.r - 18, '大钟要响了！快敲警钟', '#ffe79a');
  }
}

// 掘洞鼠后：按挖掘顺序在空窝位上挖新窝，场上的窝不超过人数上限
function worldDigDens(room, event) {
  const def = World.BOSSES.rat_queen.dens, spots = room.boss.spots.dens ?? [];
  const live = room.mechanisms.filter(m => m.kind === 'ratden' && !m.state.gone);
  let n = Math.min(event.dens, (def.max[room.players] ?? 4) - live.length);
  for (const i of event.spots) {
    if (n <= 0) break;
    const spot = spots[i];
    if (!spot || live.some(m => m.spot === i)) continue;
    if (ores.some(o => o.alive && Math.hypot(o.x - spot.x, o.y - spot.y) < o.r + World.MECHANISMS.ratden.r + 6)) continue;
    const den = { id: 'den-' + event.index + '-' + i, kind: 'ratden', spot: i, x: spot.x, y: spot.y, r: World.MECHANISMS.ratden.r,
      state: { gone: false, nextAt: room.time + 1.2 } };
    room.mechanisms.push(den);
    live.push(den);
    n--;
    addEffect({ kind: 'spark', x: spot.x, y: spot.y, r: 20, count: 8, color: '#a07a50' });
    worldText(spot.x, spot.y - 26, '新鼠窝', '#d9b27a');
  }
}

// 鼠窝每隔一会儿钻出一只矿鼠（每个窝在外面的鼠有上限）
function worldDenSpawns(room, b) {
  const def = World.BOSSES.rat_queen.dens;
  const every = World.BOSSES.rat_queen.phases[b.phase].signature.spawnEvery;
  let live = 0;
  for (const den of room.mechanisms) {
    if (den.kind !== 'ratden' || den.state.gone) continue;
    live++;
    if (room.time < den.state.nextAt) continue;
    den.state.nextAt = room.time + every;
    if (monsters.filter(m => m.alive && m.denId === den.id).length >= def.perDen) continue;
    const rat = spawnWorldMonster({ kind: def.kind, x: den.x, y: den.y + 4, lane: den.spot % room.players, wave: -1 });
    rat.denId = den.id;
  }
  World.Boss.setDens(b, live);
}

// 渣甲巨像：被砸裂、被敲掉一块甲。掉下来的渣甲块钩回来甩回去伤害更高
function worldBossArmor(m, e, p) {
  if (e.type === 'armorCrack') {
    worldText(m.x, m.y - m.r - 20, '渣甲裂了', '#c9d1d9');
    addEffect({ kind: 'spark', x: m.x, y: m.y - 10, r: 14, count: 5, color: '#9aa4ae' });
    worldSound('armorCrack', p);
    return;
  }
  const room = encounter.world;
  const slot = room.boss.spots.armor?.[e.slot] ?? { x: m.x, y: m.y };
  const side = Math.sign(slot.x - m.x) || 1;
  worldText(m.x, m.y - m.r - 20, e.left ? `敲掉一块渣甲 · 还剩 ${e.left}` : '渣甲全掉了！', '#ffe08a');
  addEffect({ kind: 'spark', x: slot.x, y: slot.y, r: 22, count: 10, color: '#c9d1d9' });
  worldSound('armorBreak', p);
  worldStun(m, e.stun, p);
  dropWorldOre(null, slot.x + side * 34, m.y - m.r - 40, worldArmorChunk());
}

function worldArmorChunk() {
  return { ...SLAG, worldArmor: true, name: '渣甲块', color: '#9aa4ae' };
}

// 鸣雷古钟敲响：伸出去的钩子全震回来，钩着的东西掉在原地；每人挨一下电
function worldBossToll(m, e) {
  const scale = World.ROOM_SCALE.boss.dmg(chapter.stage);
  const damage = Math.min(World.HIT_CAP, Math.round(e.dmg * World.DMG_UNIT[chapter.stage][currentPlayerCount] * scale * deepMod('bossDmg')));
  worldSound('bossToll');
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: 420, color: '#b4f7ff', life: 0.6, maxLife: 0.6 });
  worldText(m.x, m.y - m.r - 22, '当——！', '#b4f7ff');
  if (!reducedMotion.matches) { shakeTime = 0.3; shakeStrength = 5; }
  for (const p of getAliveOccupiedPlayers()) {
    const h = p.hook;
    if (h && h.state !== 'return') {
      const ore = h.carrying?.data;
      if (ore) {
        h.carrying = null;
        dropWorldOre(null, ore.x, ore.y, ore.type, ore.bonus);
      }
      h.state = 'return';
      h.interrupted = true;
    }
    addEffect({ kind: 'line', x1: m.x, y1: m.y, x2: p.x, y2: p.y, color: '#b4f7ff' });
    worldPlayerHit(p, damage, m, 'zap');
  }
}

function updateWorldBoss(m, dt, step, pulses, players) {
  const room = encounter.world, b = room.boss;
  const def = World.BOSSES[b.id];
  const events = World.Boss.tick(b, dt, { hpRatio: m.hp / m.maxHp });
  for (const e of events) {
    if (e.type === 'bossPhase') {
      playSound('stinger', null, 'bossPhase');
      worldText(m.x, m.y - m.r, e.text, '#ffcc79');
    } else if (e.type === 'bossAdds') {
      worldSound('bossAdds');
      const mouth = room.mouths[e.mouthIndex % room.mouths.length];
      const rng = World.makeRng(World.hashSeed(b.seed, 'squad', b.addCount));
      let members = World.squadMembers(e.squad, rng, { chapter: room.chapter });
      if (room.players === 1 && def.soloAdds) {
        const seen = {};
        members = members.filter(({ kind }) => (seen[kind] = (seen[kind] ?? 0) + 1) <= (def.soloAdds[kind] ?? Infinity));
      }
      World.Director.inject(worldDirector, {
        id: e.squad, mouth: mouth.id, members,
        lane: rng.int(0, room.players - 1),
      });
    } else if (e.type === 'bossSignature') {
      worldSound('bossSignature:' + e.id);
      worldBossSignature(room, e);
    } else if (e.type === 'bossDoor') {
      worldSound('bossDoor:' + e.open);
    } else if (e.type === 'bossToll') {
      worldBossToll(m, e);
    } else if (e.type === 'bossAttack') {
      if (e.kind === 'tether') startWorldBossAttack(b, m, null, e, players);
      else {
        const queue = b.attackQueue ??= [];
        if (!queue.some(a => a.id === e.id)) queue.push(e);
      }
    }
  }
  if (def.dens) worldDenSpawns(room, b);
  const tether = slots[b.tetherSlot]?.player;
  if (tether?.downed) delete b.tetherSlot;
  // 吸油线的 drain 和灯蛾一样按 DMG_UNIT 折算（之前直接当「每秒 0.12 灯油」，几乎不掉，剪不剪都一样）
  else if (tether) drainWorldOil(tether, b, dt, World.BOSSES.empty_lamp.phases[1].attacks.siphon.drain *
    World.DMG_UNIT[chapter.stage][currentPlayerCount] * World.ROOM_SCALE.boss.dmg(chapter.stage) * deepMod('bossDmg'));

  if (m.stunUntil > combatTime || m.rootedUntil > combatTime || b.stunUntil > b.t) return;
  if (m.state === 'windup') {
    const slowed = m.slowedUntil > combatTime ? 1 - m.slowPct : 1;
    m.windup += step * slowed * (pulses.some(p => withinPulse(p, m.x, m.y)) ? 0.55 : 1);
    if (m.windup >= m.windupMax) finishWorldBossAttack(m);
    return;
  }
  if (!def.anchored) {
    m.x = b.x + Math.sin(b.t / 4) * def.drift;
  }
  const swing = def.phases[b.phase].swing;
  if (swing) m.x = b.x + Math.sin(b.t * 0.7) * swing; // 鸣雷古钟二阶段：吊链断了一根，左右乱荡
  const target = worldPickTarget(m, 'nearest', players.filter(p => inHookArc(p, m.x, m.y)));
  m.targetSlot = target?.slot;
  if (target && b.attackQueue?.length) startWorldBossAttack(b, m, target, b.attackQueue.shift(), players);
}
