// Non-hostile mine objects and the keeper's helpers use the shared simulation.
let fieldSupplyPaths = [];

function fieldType(id) {
  const def = V4.CRITTERS[id];
  return {
    critterId: id, fieldKind: def.kind, name: def.name, color: '#ab9b99',
    rarity: { id: def.kind }, grabScale: 1,
    size: { id: def.kind, radius: def.r, damage: def.dmg, reelMult: 1 / def.reelMult },
    value: def.value + (def.carries === 'diamond' ? stageGold(Math.round(110 * ORE_GOLD_SCALE)) : 0),
  };
}

function fieldSiteFree(x, y, r, ignore) {
  return oreSiteFree(x, y, r) && !ores.some(o => o !== ignore && o.alive &&
    Math.hypot(x - o.x, y - o.y) < r + o.r + 5);
}

function fieldBlocksSupply(item) {
  return fieldSupplyPaths.some(({ pit, ore }) =>
    !pit.player.downed && ore.alive && blocksHookPath(pit, ore.x, ore.y, item));
}

function setupFieldItems() {
  const room = encounter.world;
  const rng = V4.makeRng(World.hashSeed(room.seed, 'field-items'));
  const alivePits = slots.filter(pit => pit.occupied && !pit.player.downed);
  const free = ores.filter(o => o.alive);
  const reachable = alivePits.map(pit => ({ pit, ores: reachableOres(pit, free) }));
  const finiteVein = encounter.growthMode === 'mine';
  if (finiteVein) {
    // Keep one usable shooting line for each vein deposit that was reachable before placement.
    const protectedVeins = new Set();
    for (const { pit, ores: local } of reachable) for (const ore of local) {
      if (!countsTowardVein(ore) || protectedVeins.has(ore)) continue;
      protectedVeins.add(ore);
      fieldSupplyPaths.push({ pit, ore });
    }
  } else {
    for (const { pit, ores: local } of reachable) {
      for (const ore of [local.find(o => o.type.value > 0), local.find(o => o.type === SLAG)]) {
        if (ore) fieldSupplyPaths.push({ pit, ore });
      }
    }
  }

  const list = V4.rollCritters(rng, { roomType: encounter.type, stage: chapter.stage,
    lure: slots.map(pit => pit.occupied && !pit.player.downed ? pit.player.mods.critterLure : 0) });
  const fieldPaths = [];
  const placed = V4.placeCritters(list, room, rng, { ores: free, isFree(x, y, r, planned) {
    const item = { x, y, r };
    if (!fieldSiteFree(x, y, r) || fieldBlocksSupply(item)) return false;
    // In a finite vein, some pieces can be uncovered as the vein is mined.
    if (finiteVein) return alivePits.some(pit => hasClearHookPath(pit, x, y));
    if (fieldPaths.some(path => blocksHookPath(path.pit, path.x, path.y, item))) return false;
    const pit = alivePits.find(pit => hasClearHookPath(pit, x, y) &&
      !free.some(ore => blocksHookPath(pit, x, y, ore)) &&
      !planned.some(other => blocksHookPath(pit, x, y, other)));
    if (!pit) return false;
    fieldPaths.push({ pit, x, y });
    return true;
  } });
  for (const item of placed) {
    const { id, x, y, dir, home, phase } = item;
    placeOre(x, y, fieldType(id), true, { wild: { id, dir, home, phase, baseY: y } });
  }
}

function spawnFieldItem(p, { kind, n = 1, where }) {
  if (!encounter.world || !V4.CRITTERS[kind]) return;
  const pit = slots[p.slot];
  const target = where === 'front' ? deckTarget(p, monsters.filter(m => m.alive)) : null;
  const preferred = target ? { x: target.x, y: target.y - 35 } : pitPoint(pit, 0, 155);
  for (let i = 0; i < n; i++) {
    const placed = spawnReachableOre(pit, fieldType(kind), preferred, 0, worldOrRandom(), false, true);
    if (!placed) break;
    const ore = ores.at(-1);
    if (V4.CRITTERS[kind].move) ore.wild = { id: kind, baseY: ore.y, home: ore.x, dir: i % 2 ? 1 : -1 };
  }
}

function updateFieldItems(dt) {
  const pits = slots.filter(pit => pit.occupied && !pit.player.downed);
  for (const ore of ores) {
    const c = ore.wild;
    if (!ore.alive || !c || !V4.CRITTERS[c.id].move) continue;
    const canMove = (x, y) => pits.some(pit => inHookReach(pit, x, y)) &&
      fieldSiteFree(x, y, ore.r, ore) && !fieldBlocksSupply({ x, y, r: ore.r });
    c.x = ore.x;
    c.y = c.baseY;
    V4.stepCritter(c, dt, { W, blocked: (x, y) => !canMove(x, y + (c.yOff ?? 0)) });
    if (c.burrowed) continue;
    const y = c.baseY + (c.yOff ?? 0);
    if (canMove(c.x, y)) {
      ore.x = c.x;
      ore.y = y;
    }
  }
}

function helperCap(p) {
  return V4.summonCap(p.mods, p.character === 'keeper' && p.rack.owned.some(id => V4.GEAR[id]?.faction === 'soul'));
}

function refreshSummons(p) {
  const cap = helperCap(p);
  const excess = p.summons.length - cap;
  if (excess > 0) {
    const removed = p.summons.splice(0, excess);
    for (const s of removed) emitGear(p, 'summonDie', { kind: s.kind });
  }
  for (const s of p.summons) {
    const stats = V4.summonStats(s.kind, p.mods, chapter.stage);
    const hp = Math.ceil(s.hp * stats.maxHp / s.maxHp);
    Object.assign(s, stats, { hp });
  }
}

function summonHelpers(p, kind, n = 1, origin = null) {
  const cap = helperCap(p);
  if (!cap || p.downed || !encounter.world) return false;
  for (let i = 0; i < n; i++) {
    const { list, removed } = V4.addSummon(p.summons, kind, p.mods, chapter.stage, cap);
    if (list === p.summons) return false;
    p.summons = list;
    const s = list.at(-1);
    Object.assign(s, {
      summonId: ++p.summonSequence, slot: p.slot, x: origin?.x ?? p.x,
      y: origin?.y ?? p.y + 28, nextAt: combatTime + s.cd, blockAt: combatTime,
    });
    if (removed) emitGear(p, 'summonDie', { kind: removed.kind });
    addEffect({ kind: 'ring', x: s.x, y: s.y, r: s.r + 10, color: '#b59cff' });
    playSound('soulRaise', p, kind);
    showBuildEffect(p, V4.SUMMONS[kind].name, '#d1bdff');
  }
  return true;
}

function raiseFieldBones(p, { kinds, max }) {
  const bodies = ores.filter(o => o.alive && kinds.includes(o.type.critterId));
  bodies.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  for (const ore of bodies.slice(0, max)) {
    if (summonHelpers(p, 'skeleton', 1, ore)) ore.alive = false;
  }
}

function hurtSummon(s, amount) {
  const owner = slots[s.slot].player;
  if (!owner.summons.includes(s)) return;
  s.hp = Math.max(0, s.hp - amount);
  if (s.hp > 0) return;
  if (s.revive && gearChance(owner, s.revive)) {
    s.hp = s.maxHp;
    showBuildEffect(owner, `${s.name} · 复生`, '#d1bdff');
    return;
  }
  owner.summons.splice(owner.summons.indexOf(s), 1);
  emitGear(owner, 'summonDie', { kind: s.kind });
}

function blockWithWisp(p) {
  const wisp = p.summons.find(s => s.ai === 'orbit' && s.blockAt <= combatTime);
  if (!wisp) return false;
  wisp.blockAt = combatTime + wisp.block;
  encounter.minerStats[p.slot].blocks++;
  showBuildEffect(p, '萤灵挡弹', '#d1bdff');
  playSound('shieldBlock', p);
  addEffect({ kind: 'ring', x: wisp.x, y: wisp.y, r: 20, color: '#b59cff' });
  return true;
}

function findMeleeHelper(p, attacker, range) {
  const dist = s => Math.hypot(s.x - attacker.x, s.y - attacker.y);
  return p.summons.find(s => s.ai === 'guard' && dist(s) <= s.taunt) ??
    p.summons.find(s => s.ai === 'melee' && dist(s) <= range + s.r);
}

function strikeWithSummon(p, s, m, buff) {
  const scale = s.status;
  const attack = p.lastThrow ?? {};
  if (scale) {
    const stack = key => Math.floor((attack[key] ?? 0) * scale);
    addBurn(m, p, stack('burn'));
    addStatus(m, 'crack', stack('crack'), TUNING.crackMax + (p.mods.crackMaxAdd ?? 0));
    addStatus(m, 'price', stack('price'), TUNING.priceMax + (p.mods.priceMaxAdd ?? 0));
    addStatus(m, 'charge', stack('charge'), TUNING.chargeMax);
    if (attack.root) rootMonster(m, attack.root * scale);
    addFuse(m, p, stack('fuse'));
  }
  const amount = s.dmg * (1 + (buff?.dmg ?? 0));
  if (s.ai === 'orbit') zap(p, m, amount, s);
  else {
    const dealt = damageMonster(m, amount, p);
    if (dealt) addEffect({ kind: 'spark', x: m.x, y: m.y, r: m.r, color: '#b59cff', count: 5 });
  }
}

function updateSummons(dt) {
  for (const p of getAliveOccupiedPlayers()) {
    const buff = p.summonBuff?.until > combatTime ? p.summonBuff : null;
    for (const s of [...p.summons]) {
      if (s.ai === 'orbit') {
        const phase = combatTime * 2.6 + 2.4 * s.summonId;
        s.x = p.x + Math.cos(phase) * 32;
        s.y = p.y + 12 + Math.sin(phase) * 18;
      }
      if (s.ai === 'dig' || s.ai === 'guard') {
        s.x = p.x;
        s.y = p.y + (s.ai === 'dig' ? 92 : 45);
      }
      if (s.ai === 'dig') {
        if (combatTime >= s.nextAt) {
          s.nextAt = combatTime + s.cd / (1 + (buff?.haste ?? 0));
          const pit = slots[p.slot];
          if (spawnReachableOre(pit, makeOreType(ORE_SIZES[0], ORE_RARITIES[0]), pitPoint(pit, 0, 145), 0,
              worldOrRandom(), false, true)) showBuildEffect(p, '鼹仆 · 挖出小矿', '#d1bdff');
        }
        continue;
      }

      const target = nearbyMonsters(s, Infinity).find(m => !m.worldIntangible);
      if (!target) continue;
      const reach = s.range ?? (s.r + target.r + 10);
      if (s.ai === 'melee' && Math.hypot(s.x - target.x, s.y - target.y) > reach) {
        const cell = World.ARENA.navCell;
        const goal = worldSolidContact(s.x, s.y, target.x - s.x, target.y - s.y, s.r)
          ? { x: Math.round(target.x / cell) * cell, y: Math.max(World.ARENA.goalY, Math.round(target.y / cell) * cell) }
          : target;
        moveTowardWorldPoint(s, goal, s.speed * dt);
      }
      if (combatTime < s.nextAt || Math.hypot(s.x - target.x, s.y - target.y) > reach) continue;
      if (s.ai !== 'orbit' && worldSolidContact(s.x, s.y, target.x - s.x, target.y - s.y, 2)) continue;
      s.nextAt = combatTime + s.cd / (1 + (buff?.haste ?? 0));
      strikeWithSummon(p, s, target, buff);
    }
  }
}

const FIELD_PIXELS = {
  skull: ['.#####.', '#hhhhh#', '#hBhBh#', '#hhBhh#', '.#mmm#.', '..#h#..'],
  bones: ['hh...hh', 'hhh.hhh', '.hmmmh.', '..mhm..', '.hmmmh.', 'hhh.hhh', 'hh...hh'],
  rock: ['..####.', '.#hh###', '#hhm###', '#mmmBB#', '.#####.'],
  pick: ['..####.', '.#h..#.', '#h.m...', '..mm...', '.mm....', 'mm.....'],
  lantern: ['..###..', '.##h##.', '.#hhh#.', '.#hmh#.', '.#####.', '..###..'],
  mole: ['.###...', '##mmmm.', '#Bmmmh#', '.#mBh##', '..###..'],
  gemMole: ['.###...', '##mmmm.', '#Bmmmh#', '.#mBhh#', '..###h.'],
  crab: ['#.....#', '##.m.##', '.mhhh#.', '#hmBm##', '.#...#.'],
  glowbug: ['.B...B.', 'B.#h#.B', '.#hhh#.', '..hmh..', '...h...'],
  beetle: ['..#.#..', '#.###.#', '.#hBh#.', '##mBm##', '.#mBm#.', '#.###.#'],
};

function drawFieldSprite(id, x, y, r, soul = false, dir = 1) {
  const art = typeof battleArt !== 'undefined' && battleArt?.manifest.critters?.[id];
  if (art) {
    // 像素美术 v2：杂物和小动物各有一张图，魂仆用紫色魂灵配色并半透明。
    ctx.save();
    if (soul) ctx.globalAlpha = 0.85;
    battleArt.pixel(ctx, art[soul ? 'soul' : 'normal'], x, y, { mirror: dir < 0 });
    ctx.restore();
    return;
  }
  const colors = soul ? ['#694a9b', '#d8c2ff', '#492c68'] : id === 'gemMole'
    ? ['#948088', '#a8e8e6', '#4c404b'] : ['#a6958e', '#d3c6b4', '#62535d'];
  const sprite = pixelSprite(FIELD_PIXELS[id] ?? FIELD_PIXELS.rock, colors);
  const w = Math.round(r * 2), h = Math.round(w * sprite.height / sprite.width);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (dir < 0) ctx.scale(-1, 1);
  if (soul) {
    ctx.globalAlpha = 0.78;
    ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
    ctx.strokeStyle = '#bd8cf4';
    ctx.strokeRect(Math.round(-w / 2), Math.round(-h / 2), w, h);
  } else ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawSummons() {
  const art = { skeleton: 'skull', wisp: 'glowbug', digger: 'mole', crab: 'crab' };
  for (const p of getOccupiedPlayers()) for (const s of p.summons) {
    drawFieldSprite(art[s.kind], s.x, s.y, s.r, true);
    if (s.hp < s.maxHp) {
      ctx.fillStyle = '#412b4e';
      ctx.fillRect(Math.round(s.x - s.r), Math.round(s.y - s.r - 4), s.r * 2, 2);
      ctx.fillStyle = '#d1a0ff';
      ctx.fillRect(Math.round(s.x - s.r), Math.round(s.y - s.r - 4), Math.round(s.r * 2 * s.hp / s.maxHp), 2);
    }
  }
}
