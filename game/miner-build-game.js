// Build v3 integration. The browser and the multiplayer server run this same simulation.
const {
  CARDS, ITEMS, TUNING, HAND, Deck, FAMILIES, TRANSFORMS, TRANSFORM_NEED,
  CHARACTER_V3, ROOM_REWARDS, TUTORIALS,
  cardData, itemMods, familyCounts, transformationsOf, newDeckState, starterDeck,
  tutorialDeck, deckModsFrom, composeThrow, throwDamage, burnTick,
  rollCardReward, rollItems, rollShop, removeCardPrice, upgradeCard, addCurse,
} = MinerBuildV3;

const CARD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
const CARD_TYPES = { attack: '攻击', skill: '技能', power: '能力', curse: '诅咒' };
const CARD_RARITIES = { starter: '起始', common: '普通', uncommon: '罕见', rare: '稀有', curse: '诅咒' };
const MINER_STATUSES = {
  fuse: ['引', 'blast'], charge: ['电', 'arc'], burn: ['灼', 'ember'],
  crack: ['裂', 'heavy'], price: ['价', 'greed'],
  root: ['定', 'heavy'], slow: ['缓', 'lamp'],
};

function refreshStats(p, healNow = 0) {
  p.mods = { ...itemMods(p.equipment), ...CHARACTERS[p.character].mods };
  p.families = familyCounts(p.equipment);
  p.transforms = transformationsOf(p.equipment);
  p.buildFlavor = p.transforms.reduce((best, id) => !best || p.families[id] > p.families[best] ? id : best, null);
  p.hookProfile = { cast: 1, reel: 1, pull: 1, fling: FLING_COOLDOWN, ...CHARACTERS[p.character].hook };
  p.maxOil = MAX_PLAYER_OIL + p.permanentOil + (p.mods.maxOil ?? 0);
  if (!p.downed) p.oil = Math.min(p.maxOil, p.oil + healNow);
  if (p.deckState) p.deckState.items = [...p.equipment];
}

function giveItem(p, id) {
  const item = ITEMS[id];
  const before = p.families;
  const previous = p.transforms;
  p.equipment.push(id);
  if (item.mods.addCurse) addCurse(p.deck, item.mods.addCurse);
  refreshStats(p, item.mods.healNow);
  const completed = p.transforms.filter(family => !previous.includes(family));
  if (completed.length) playSound('setComplete', p);
  else if (item.tags.length) {
    const progress = item.tags.filter(family => before[family] < TRANSFORM_NEED);
    if (progress.length) playSound('setProgress', p, Math.max(...progress.map(family => p.families[family])));
    else playSound('equipPick', p, item.rarity);
  } else playSound('equipPick', p, item.rarity);
  return completed.length ? ' · 蜕变：' + completed.map(family => TRANSFORMS[family].name).join('、') : '';
}

function showBuildEffect(p, message, color = '#ffc36f') {
  addEffect({ kind: 'text', x: p.x, y: p.y - 28, text: message, color, life: 0.85, maxLife: 0.85 });
}

function addBuildGold(p, amount) {
  p.gold += amount;
  encounter.buildGold += amount;
  encounter.minerStats[p.slot].buildGold += amount;
}

function availableGold(p) {
  return Math.max(0, p.gold - (p.holding?.creditedValue ?? 0) - (p.holding?.second?.creditedValue ?? 0));
}

function addBuildShield(p, amount, share = true) {
  if (p.downed) return;
  const shared = share && p.deckState?.powers.shared;
  const limit = TUNING.shieldMax + (p.mods.shieldMaxAdd ?? 0);
  const before = p.buildShield;
  p.buildShield = Math.min(limit, before + amount + (currentPlayerCount === 1 && shared ? shared.soloBonus : 0));
  if (shared && currentPlayerCount > 1) {
    const ally = lowestShieldAlly(p);
    if (ally) addBuildShield(ally, Math.round((p.buildShield - before) * shared.shareShield), false);
  }
}

function lowestShieldAlly(p) {
  return getAliveOccupiedPlayers().filter(ally => ally !== p)
    .sort((a, b) => a.oil / a.maxOil - b.oil / b.maxOil || a.buildShield - b.buildShield)[0];
}

function oreBuildInfo(type) {
  return { rarity: type.rarity.id, size: type.size.id };
}

function deckTarget(p, alive, windup = false) {
  return alive.filter(m => !windup || m.state === 'windup')
    .sort((a, b) => Number(b.ownerSlot === p.slot) - Number(a.ownerSlot === p.slot) ||
      Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
}

function supplyPit(p) {
  const free = ores.filter(o => o.alive && !o.pedestal);
  const pits = getAliveOccupiedPlayers().map(ally => slots[ally.slot]);
  return pits.map(pit => [pit, reachableOres(pit, free, LOCAL_ORE_RADIUS).length])
    .sort((a, b) => a[1] - b[1] || Number(b[0].player === p) - Number(a[0].player === p))[0]?.[0];
}

function applyDeckEvents(p, events) {
  if (!events?.length) return;
  const allies = getAliveOccupiedPlayers();
  const solo = currentPlayerCount === 1;
  const hasShare = events.some(event => event.type === 'shareShield');
  const dispatch = events.some(event => event.type === 'targetHookBuff' || event.value?.where === 'neediest')
    ? supplyPit(p) : null;
  for (const { type, value, soloBonus } of events) {
    switch (type) {
      case 'shield': addBuildShield(p, value, !hasShare); break;
      case 'oil': p.oil = Math.min(p.maxOil, p.oil + value); break;
      case 'oilCost': p.oil -= value; break; // Deck.play already notified 焚身.
      case 'goldCost': addBuildGold(p, -value); break;
      case 'gold': addBuildGold(p, value); break;
      case 'teamOil': {
        const ally = getOccupiedPlayers().filter(ally => ally !== p && ally.oil < ally.maxOil)
          .sort((a, b) => a.oil / a.maxOil - b.oil / b.maxOil)[0];
        if (ally) {
          const gain = Math.min(value, ally.maxOil - ally.oil);
          ally.oil += gain;
          if (ally.downed) finishRescue(p, ally);
          addEffect({ kind: 'line', x1: p.x, y1: p.y, x2: ally.x, y2: ally.y, color: '#ffc36f' });
          showBuildEffect(ally, `+${gain} 油`);
        }
        if (!solo) tutorialHint(p, 'teammate');
        break;
      }
      case 'soloShield': if (solo) addBuildShield(p, value); break;
      case 'teamShield': for (const ally of allies) addBuildShield(ally, value); break;
      case 'teamLoad': for (const ally of allies) if (ally.deckState?.inCombat) Deck.addLoad(ally.deckState, value); break;
      case 'teamEnergy': for (const ally of allies) if (ally !== p && ally.deckState?.inCombat) Deck.addEnergy(ally.deckState, value); break;
      case 'targetHookBuff':
        if (dispatch?.player.deckState?.inCombat) Deck.addHookBuff(dispatch.player.deckState, value);
        break;
      case 'root': {
        const alive = monsters.filter(m => m.alive);
        const target = alive.find(m => m.ownerSlot === p.slot && m.state === 'windup') ??
          deckTarget(p, alive, true) ?? deckTarget(p, alive);
        for (const m of value.target === 'all' ? alive : target ? [target] : []) rootMonster(m, value.sec);
        break;
      }
      case 'slow': for (const m of monsters) if (m.alive) slowMonster(m, value.sec, value.pct); break;
      case 'interrupt': {
        const alive = monsters.filter(m => m.alive && m.state === 'windup');
        const target = deckTarget(p, alive, true);
        for (const m of value === 'all' ? alive : target ? [target] : []) interruptMonster(p, m);
        break;
      }
      case 'edict':
        for (const m of monsters) {
          if (!m.alive) continue;
          if (m.state === 'windup') interruptMonster(p, m);
          m.interruptImmuneUntil = 0;
          if (m.rank !== 'normal') rootMonster(m, value.rootElite);
        }
        break;
      case 'directAim': p.directAimUntil = Math.max(p.directAimUntil, combatTime + value); break;
      case 'resetFling': p.flingReadyAt = combatTime; break;
      case 'instantReel':
        if (p.hook?.state === 'reel') {
          const ore = p.hook.carrying.data;
          p.hook = null;
          finishReel(p, ore);
        } else if (p.hook) p.hook.state = 'return';
        break;
      case 'spawn': {
        const pit = value.where === 'neediest' ? dispatch : slots[p.slot];
        const target = value.where === 'front' ? deckTarget(p, monsters.filter(m => m.alive)) : null;
        const mineral = value.kind === 'tnt_large' ? { ...makeOreType(ORE_SIZES[2], ORE_RARITIES[1]), value: 0 } : SLAG;
        if (pit) for (let i = 0; i < value.n; i++) {
          spawnReachableOre(pit, mineral, target ? { x: target.x, y: target.y - 35 } : undefined);
        }
        break;
      }
      case 'burnAll': for (const m of monsters) if (m.alive && m.status?.burn) addBurn(m, p, value); break;
      case 'burnEveryone': for (const m of monsters) if (m.alive) addBurn(m, p, value); break;
      case 'zapAll':
      case 'zapWindup':
        for (const m of monsters) {
          if (!m.alive || (type === 'zapWindup' && m.state !== 'windup')) continue;
          zap(p, m, value);
        }
        break;
      case 'charge': gainCharge(p, value); break;
      case 'fuseAll': {
        const fired = new Set();
        for (const m of [...monsters]) if (m.alive) addFuse(m, p, value, null, fired);
        break;
      }
      case 'combo': p.combo += value; break;
      case 'shareShield': {
        const ally = lowestShieldAlly(p);
        if (solo) addBuildShield(p, soloBonus, false);
        else if (ally) addBuildShield(ally, value, false);
        break;
      }
      case 'shuffle':
        tutorialHint(p, 'shuffle');
        showBuildEffect(p, '洗牌中', '#ffe09a');
        break;
      case 'curseDraw':
        losePlayerOil(p, value.oilCost ?? 0, false);
        showBuildEffect(p, '诅咒 · 漏油', '#e4a6ff');
        break;
      case 'power': showBuildEffect(p, '能力生效', '#78dfbb'); break;
      case 'energy': showBuildEffect(p, `+${value} 矿能`, '#ffd27e'); break;
    }
  }
}

function canActWithCards(p) {
  return p?.deckState?.inCombat && !p.downed && chapter.phase === 'combat' && !ridingLift() && !isRescueWalking(p);
}

function playBuildCard(p, index = 0, expected) {
  if (!canActWithCards(p)) return;
  const s = p.deckState;
  const held = s.hand[index];
  if (!held || (expected && (held.id + (held.up ? '+' : '')) !== expected)) return;
  const result = Deck.play(s, index, { gold: availableGold(p), oil: p.oil, solo: currentPlayerCount === 1 });
  if (!result.ok) {
    showBuildEffect(p, { energy: '矿能不足', gold: '可用矿金不足', oil: '灯油不足' }[result.reason] ?? '无法出牌');
    return;
  }
  if (!result.discarded) p.cardsPlayed = (p.cardsPlayed ?? 0) + 1;
  playSound('skillCast', p);
  showBuildEffect(p, result.discarded ? `弃置 · ${result.card.name}` : result.card.name);
  if (result.card.id === starterDeck(p.character).at(-1).id) tutorialHint(p, 'card');
  applyDeckEvents(p, result.fx);
}

function releaseCardKey(p) {
  const pending = p.cardPressedAt;
  p.cardPressedAt = null;
  if (pending != null && canActWithCards(p)) playBuildCard(p);
}

function cancelLocalKeys() {
  keysHeld.clear();
  for (const p of getOccupiedPlayers()) p.cardPressedAt = null;
}

function tickPlayerBuild(p, dt) {
  if (p.cardPressedAt != null && combatTime - p.cardPressedAt >= HAND.holdRotate) {
    p.cardPressedAt = null;
    if (canActWithCards(p)) {
      Deck.rotate(p.deckState);
      showBuildEffect(p, '手牌轮转');
    }
  }
  if (p.deckState?.inCombat) applyDeckEvents(p, Deck.tick(p.deckState, dt, Math.random));
  if (p.mods.shieldRegen && combatTime >= p.shieldRegenAt) {
    p.shieldRegenAt = combatTime + 3;
    addBuildShield(p, p.mods.shieldRegen);
  }
  if (p.mods.autoZap && p.charge >= TUNING.dischargeAt && combatTime >= p.autoZapAt) {
    p.autoZapAt = combatTime + 1.5;
    const target = deckTarget(p, monsters.filter(m => m.alive));
    if (target) zap(p, target, p.mods.autoZap);
  }
}

function beginCombatDeck(p, deck) {
  p.deckState = deck ? newDeckState(deck, p.equipment) : null;
  if (!p.deckState) return;
  const s = p.deckState;
  const events = Deck.startCombat(s, Math.random);
  if (chapter.current.training === 1 || chapter.current.training === 2) {
    const signature = deck.filter(card => CARDS[card.id].arch === 'sig').at(-1).id;
    if (!s.hand.some(card => card.id === signature)) {
      const index = s.draw.findIndex(card => card.id === signature);
      const replace = Math.max(0, s.hand.findIndex(card => card.id === 'strike'));
      [s.hand[replace], s.draw[index]] = [s.draw[index], s.hand[replace]];
    }
  }
  applyDeckEvents(p, events);
}

// Each tutorial lane has its own spawn queue and completion counters.
function trainingSpec(p, round = chapter.current?.training) {
  return TUTORIALS[p?.character]?.[round];
}

function tutorialHint(p, event) {
  const lane = encounter?.training?.[p?.slot];
  if (!lane || lane.done || lane.seen.includes(event)) return;
  const hint = trainingSpec(p)?.hints.find(hint => hint.when === event);
  if (!hint) return;
  lane.seen.push(event);
  lane.hint = hint.text;
}

function placePedestal(p, item) {
  for (const offset of [108, -108, 83, -83, 100, -100]) {
    const point = { x: p.x + offset, y: p.y + (Math.abs(offset) === 100 ? 150 : 98) };
    if (ores.some(ore => ore.alive && blocksHookPath(slots[p.slot], point.x, point.y, ore))) continue;
    return placeOre(point.x, point.y, SLAG, true, { pedestal: item, ownerSlot: p.slot });
  }
  return placeOre(p.x, p.y + 85, SLAG, true, { pedestal: item, ownerSlot: p.slot });
}

function acceptPedestal(p, ore) {
  if (ore.ownerSlot !== p.slot) return;
  const change = giveItem(p, ore.pedestal);
  showBuildEffect(p, ITEMS[ore.pedestal].name + change, '#ffdf91');
  playSound('stinger', p, 'treasure');
  const lane = encounter.training?.[p.slot];
  if (lane) {
    lane.pedestal = true;
    tutorialHint(p, 'pedestal');
  } else {
    finishReliquaryChoice(p, `${p.id} 钩回了${ITEMS[ore.pedestal].name}${change}。`);
  }
}

function setupTraining() {
  encounter.training = {};
  encounter.trainingSpawns = [];
  for (const p of getAliveOccupiedPlayers()) {
    const spec = trainingSpec(p);
    encounter.training[p.slot] = { kills: 0, interrupts: 0, shieldBlock: 0, pedestal: false, done: false, hint: '', seen: [] };
    tutorialHint(p, 'start');
    for (const ore of spec.ores) {
      const type = ore.size === 'slag' ? SLAG :
        makeOreType(ORE_SIZES.find(size => size.id === ore.size), ORE_RARITIES.find(rarity => rarity.id === ore.rarity));
      placeOre(p.x + ore.dx, p.y + ore.depth, type);
    }
    for (const enemy of spec.monsters) {
      for (let i = 0; i < (enemy.count ?? 1); i++) {
        encounter.trainingSpawns.push({ ...enemy, at: enemy.delay + i * (enemy.stagger ?? 0.8), ownerSlot: p.slot });
      }
    }
    if (spec.pedestal) placePedestal(p, spec.pedestal);
  }
  encounter.trainingSpawns.sort((a, b) => a.at - b.at);
  encounter.total = encounter.trainingSpawns.length;
  encounter.nextSlagAt = 0;
}

function advanceTrainingSpawns() {
  while (encounter.trainingSpawns[0]?.at <= combatTime) {
    const spec = encounter.trainingSpawns.shift();
    const p = slots[spec.ownerSlot].player;
    const side = p.slot % 2 === 0 ? -1 : 1;
    const range = spec.kind === 'charger' ? 155 : 235;
    const angle = (spawned % 3 - 1) * 0.11 + side * 0.33;
    const point = pitPoint(slots[p.slot], angle, range);
    const elite = Boolean(spec.elite);
    monsters.push({
      ...point, r: elite ? 21 : 16,
      id: Math.random(), alive: true, hp: spec.hp, maxHp: spec.hp,
      rank: elite ? 'elite' : 'normal', kind: spec.kind === 'ranged' ? 'ranged' : 'melee',
      trainingKind: spec.kind, ownerSlot: p.slot, targetSlot: p.slot, armorVsSmall: spec.armorVsSmall,
      attackDamage: spec.dmg, projDamage: spec.dmg, attackRange: spec.kind === 'charger' ? 155 : 78,
      windupMax: (spec.windup ?? 1.65) * 60, projCooldown: 2.6,
      speed: 0.60 * (spec.speed ?? 1), windup: 0, state: 'approach', hitFlash: 0,
      interruptImmuneUntil: 0,
    });
    spawned++;
    tutorialHint(p, elite ? 'elite' : 'monster');
  }
}

function tutorialChallengeMissing(p) {
  const lane = encounter.training?.[p.slot];
  const target = trainingSpec(p)?.objective;
  if (!lane || lane.done) return '';
  if (lane.interrupts < (target.interrupts ?? 0)) return '先打断一次蓄力';
  if (lane.shieldBlock < (target.shieldBlock ?? 0)) return '先用灯罩挡一次伤害';
  return '';
}

function checkTrainingResult() {
  const miners = getOccupiedPlayers();
  for (const p of miners) {
    const objective = trainingSpec(p).objective;
    const lane = encounter.training[p.slot];
    if (lane.done || lane.kills < objective.kills || (objective.pedestal && !lane.pedestal) || tutorialChallengeMissing(p)) continue;
    tutorialHint(p, 'clear');
    lane.done = true;
    if (miners.length > 1) {
      const gold = makeOreType(ORE_SIZES[0], ORE_RARITIES[0]);
      spawnReachableOre(slots[p.slot], gold, { x: p.x, y: p.y + 105 });
    }
  }
  if (miners.every(p => encounter.training[p.slot].done)) {
    victory = true;
    completeNode(chapter.current.training === 2 ? '清场后可以选一张新牌加入牌组，或跳过拿金币。' : '本段作业完成。');
  }
}

function rootMonster(m, seconds) {
  m.rootedUntil = Math.max(m.rootedUntil ?? 0, combatTime + seconds);
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: m.r + 14, color: '#9fdcff', life: 0.65, maxLife: 0.65 });
}

function slowMonster(m, seconds, strength) {
  m.slowPct = Math.max(m.slowedUntil > combatTime ? m.slowPct : 0, strength);
  m.slowedUntil = Math.max(m.slowedUntil ?? 0, combatTime + seconds);
}

function addStatus(m, name, amount, max) {
  if (!amount) return;
  m.status ??= {};
  m.status[name] = Math.min(max, (m.status[name] ?? 0) + amount);
}

function addBurn(m, p, amount) {
  if (!amount) return;
  if (!m.status?.burn) m.burnDueAt = combatTime + TUNING.burnTick;
  m.burnOwner = p.slot;
  addStatus(m, 'burn', amount, TUNING.burnMax);
}

function tickBurn(m) {
  if (!m.status?.burn || combatTime < m.burnDueAt) return;
  const p = slots[m.burnOwner]?.player;
  const mods = p?.mods ?? {};
  const card = p?.deckState && Deck.burnMods(p.deckState);
  const { dmg, next } = burnTick(m.status.burn,
    { dmgMult: card?.dmgMult, fixedDecay: card?.fixedDecay || mods.burnFixedDecay, floor: mods.burnFloor });
  m.status.burn = next;
  m.burnDueAt += TUNING.burnTick;
  const dealt = damageMonster(m, dmg, p);
  if (dealt) addEffect({ kind: 'text', x: m.x + 12, y: m.y - m.r - 12, text: `灼 −${dealt}`, color: '#ffa14f' });
}

function gainCharge(p, value) {
  p.charge = Math.min(TUNING.chargeMax + (p.mods.chargeMaxAdd ?? 0), p.charge + value);
}

function zap(p, m, damage, from = p, volley = null) {
  addEffect({ kind: 'line', x1: from.x, y1: from.y, x2: m.x, y2: m.y, color: '#80e5ff' });
  damageMonster(m, damage * (puddleFor(m) ? World.MECHANISMS.puddle.chargeTaken : 1), p, volley);
}

function addFuse(m, p, stacks, volley = null, fired = new Set()) {
  if (!stacks || fired.has(m)) return;
  addStatus(m, 'fuse', stacks, TUNING.fuseMax);
  if (m.status.fuse < TUNING.fuseMax) return;
  fired.add(m);
  m.status.fuse = 0;
  const radius = TUNING.fuseRadius * (1 + (p.mods.fuseRadiusAdd ?? 0));
  const damage = TUNING.fuseDmgByChapter[chapter.stage];
  const neighbors = nearbyMonsters(m, radius);
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: radius, color: '#ff7949', life: 0.4, maxLife: 0.4 });
  playSound('tntBoom', p);
  damageMonster(m, damage, p, volley, { blast: true });
  for (const target of neighbors) damageMonster(target, damage * 0.6, p, volley, { blast: true });
  igniteWorldBarrels(m.x, m.y, radius, p);
  if (p.mods.chargeOnDetonate) gainCharge(p, p.mods.chargeOnDetonate);
  if (p.mods.detonateChain) {
    const chain = nearbyMonsters(m, 95).slice(0, 3);
    if (chain.length) playSound('chainZap', p, chain.length);
    for (const target of chain) zap(p, target, damage * 0.5, m, volley);
  }
  if (p.mods.detonateSpread) for (const target of neighbors) {
    if (target.alive) addFuse(target, p, p.mods.detonateSpread, volley, fired);
  }
  const events = p.deckState ? Deck.onDetonate(p.deckState) : [];
  for (const event of events) {
    const target = nearbyMonsters(m, Infinity).find(other => !fired.has(other));
    if (target && event.type === 'fuseNearest') addFuse(target, p, event.value, volley, fired);
  }
}

function damageMonster(m, amount, p, volley = null, impact = {}) {
  if (!m.alive || amount <= 0) return 0;
  if (m.worldKind) {
    if (m.championShield > 0) {
      m.championShield--;
      worldText(m.x, m.y, '盾挡', '#8ad9ff');
      return 0;
    }
    if (m.wardUntil > combatTime) amount *= 1 - m.wardPct;
    if (m.worldVulnerableUntil > combatTime) amount *= World.MONSTERS[m.worldKind].attack.stunnedTaken;
    if (m.armorVsSmall && (impact.blast || impact.size === 'large')) {
      m.armorVsSmall = null;
      worldText(m.x, m.y, '破甲');
    }
  } else if (m.worldBoss) {
    amount *= World.Boss.damageMult(encounter.world.boss, impact);
  }
  let damage = Math.round(amount);
  if (m.rank === 'boss') {
    const fraction = volley?.capBreak ? TUNING.bossHitCapBroken : TUNING.bossHitCap;
    damage = Math.min(damage, Math.floor(m.maxHp * fraction) - (volley?.hits[m.id] ?? 0));
  }
  const lane = encounter.training?.[m.ownerSlot];
  if (lane && m.hp <= damage) {
    const trainee = slots[m.ownerSlot].player;
    const required = tutorialChallengeMissing(trainee);
    if (required && lane.kills + 1 >= trainingSpec(trainee).objective.kills) {
      damage = m.hp - 1;
      if (combatTime >= (lane.remindAt ?? 0)) {
        showBuildEffect(trainee, required);
        lane.remindAt = combatTime + 1.8;
      }
    }
  }
  const dealt = Math.min(damage, m.hp);
  if (dealt <= 0) return 0;
  if (volley) volley.hits[m.id] = (volley.hits[m.id] ?? 0) + dealt;
  if (p) {
    p.contribution += dealt;
    encounter.minerStats[p.slot].damage += dealt;
  }
  m.hp -= dealt;
  m.hitFlash = 8;
  m.impactRecoil = Math.min(0.17, dealt / 420);
  playSound(m.rank === 'boss' ? 'bossHit' : 'hitMonster');
  if (m.hp > 0) return dealt;

  m.alive = false;
  cleared++;
  if (lane) lane.kills++;
  if (p) {
    encounter.minerStats[p.slot].kills++;
    if (p.deckState) applyDeckEvents(p, Deck.onKill(p.deckState, { st: m.status }));
    else if (m.status?.price) addBuildGold(p, m.status.price * TUNING.priceGoldPerStack);
  }
  const burner = slots[m.burnOwner]?.player;
  if (m.status?.burn && burner?.mods.burnTransfer) {
    const neighbor = nearbyMonsters(m, Infinity)[0];
    if (neighbor) addBurn(neighbor, burner, m.status.burn);
  }
  playSound('monsterDeath');
  if (m.worldKind) worldMonsterDeath(m, p);
  return dealt;
}

function hurtWithMine(p, m, type, prof, scale, volley, impact = {}) {
  const st = m.status ?? {};
  const discharge = Math.max(st.charge >= TUNING.dischargeAt ? st.charge : 0,
    p.charge >= TUNING.dischargeAt ? p.charge : 0);
  if (st.charge >= TUNING.dischargeAt) st.charge = 0;
  if (p.charge >= TUNING.dischargeAt) p.charge = 0;
  if (discharge) {
    addEffect({ kind: 'line', x1: p.x, y1: p.y, x2: m.x, y2: m.y, color: '#77d6ff' });
    playSound('chainZap', p, 1);
  }

  const target = { kind: m.rank, maxHp: m.maxHp, st, rooted: m.rootedUntil > combatTime, slowed: m.slowedUntil > combatTime };
  const extra = { discharge, ccDmgTaken: p.deckState ? Deck.ccDmgTaken(p.deckState) : 0 };
  const armor = prof.size === 'small' ? m.armorVsSmall ?? 1 : 1;
  const damage = throwDamage({ ...prof, base: prof.base * scale * armor }, target, extra);
  if (prof.interrupt || (m.worldKind === 'brute' && worldCanInterrupt(m, false, damage))) interruptMonster(p, m);
  st.crack = 0;
  addStatus(m, 'crack', prof.crack, TUNING.crackMax);
  addStatus(m, 'price', prof.price, TUNING.priceMax);
  addStatus(m, 'charge', prof.charge, TUNING.chargeMax);
  addBurn(m, p, (prof.burn ?? 0) + (impact.burn ?? 0));
  if (m.status?.burn && prof.burnDouble) {
    addBurn(m, p, m.status.burn);
    if (prof.burnSpread) {
      for (const neighbor of nearbyMonsters(m, 95)) addBurn(neighbor, p, Math.floor(m.status.burn * prof.burnSpread));
    }
  }
  const dealt = damageMonster(m, damage, p, volley, { ...impact, size: prof.size, blast: type.rarity.id === 'tnt' || Boolean(prof.burst) });
  if (m.alive) {
    if (prof.root) rootMonster(m, prof.root);
    if (prof.freeze) slowMonster(m, prof.freeze, 0.4);
    if (prof.knockback) knockMonsterBack(p, m, m.rank === 'boss' ? 8 : 36);
  }

  if (dealt) {
    const rarity = type.rarity.id;
    const strong = rarity === 'abyss' || dealt >= 70;
    addEffect({ kind: 'spark', x: m.x, y: m.y, r: m.r, color: type.color,
      count: strong ? 9 : 6, life: 0.24, maxLife: 0.24 });
    addEffect({ kind: 'text', x: m.x, y: m.y - m.r - 13, text: `${armor < 1 ? '铁甲 ' : ''}−${dealt}`,
      color: '#fff0a3', life: 0.5, maxLife: 0.5 });
    if (!reducedMotion.matches) {
      hitStop = Math.max(hitStop, strong ? 0.066 : 0.038);
      shakeTime = 0.14;
      shakeStrength = strong ? 4 : 2;
    }
  }

  const blast = type.rarity.id === 'tnt' ? (type.size.blast ?? 12) * scale : 0;
  if (blast || prof.burst) {
    const r = Math.max(blast ? 75 : 0, prof.burst?.r ?? 0);
    addEffect({ kind: 'ring', x: m.x, y: m.y, r, color: '#ff5c4d' });
    playSound('tntBoom', p);
    for (const other of nearbyMonsters(m, r)) {
      const d = Math.hypot(other.x - m.x, other.y - m.y);
      damageMonster(other, (d <= 75 ? blast : 0) + (prof.burst && d <= prof.burst.r ? damage * prof.burst.pct : 0), p, volley, { blast: true });
    }
    igniteWorldBarrels(m.x, m.y, r, p);
  }
  if (prof.aoe || (p.mods.crackSplash && prof.size === 'large')) {
    const { r, pct, crack } = prof.aoe ?? { r: 80, pct: 0, crack: 0 };
    addEffect({ kind: 'ring', x: m.x, y: m.y, r, color: '#ffd095' });
    for (const other of nearbyMonsters(m, r)) {
      addStatus(other, 'crack', (crack ?? 0) + (prof.size === 'large' ? p.mods.crackSplash ?? 0 : 0), TUNING.crackMax);
      if (pct) damageMonster(other, damage * pct, p, volley);
    }
  }
  const nativeChain = type.rarity.id === 'crystal' ? 2 : 0;
  if (nativeChain || prof.chain) {
    const chain = nearbyMonsters(m, 110).slice(0, nativeChain + (prof.chain?.n ?? 0));
    const puddle = puddleFor(m);
    if (puddle) for (const other of worldArea(puddle.x, puddle.y, puddle.r)) {
      if (other !== m && other.alive && !chain.includes(other)) chain.push(other);
    }
    if (chain.length) playSound('chainZap', p, chain.length);
    for (const [index, other] of chain.entries()) {
      addStatus(other, 'charge', 1, TUNING.chargeMax);
      if (prof.chain?.interrupt) interruptMonster(p, other);
      const nativeDamage = (type.size.chain ?? 12) * scale;
      zap(p, other, index < nativeChain || !prof.chain ? nativeDamage : damage * prof.chain.pct, m, volley);
    }
  }
  addFuse(m, p, prof.fuse, volley);
}

function throwProfile(p, type, consumed = {}) {
  const ore = oreBuildInfo(type);
  const prof = composeThrow({
    items: p.equipment, consumed, powers: p.deckState?.powers,
    charMods: CHARACTERS[p.character].mods,
    player: { shield: p.buildShield, gold: p.gold, combo: p.combo },
    ore,
  });
  if (ore.size === 'diamond') prof.base = type.size.damage;
  return prof;
}

function projectile(p, type, prof, x, y, angle, volley, options = {}) {
  const speed = prof.giant ? 11 * 0.85 : 11;
  return {
    x, y, type, prof, volley, ownerSlot: p.slot,
    r: type.size.radius * (prof.giant ? 1.4 : 1),
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    hits: [], scale: 1, pierce: prof.pierce, bounce: prof.bounce, ...options,
  };
}

function secondaryProfile(prof) {
  return { ...prof, split: null, returnOre: false, echo: 0, twin: 0 };
}

function launchMine(p, type, second, angle, x, y, early = false, returned = false) {
  const consumed = p.deckState ? Deck.consumeThrow(p.deckState, oreBuildInfo(type)) : {};
  applyDeckEvents(p, consumed.events);
  const prof = throwProfile(p, type, consumed);
  const volley = { hits: {}, capBreak: prof.capBreak };
  let scale = (early ? 0.75 : 1) * (returned ? 0.70 : 1);
  if (p.wagers && ['small', 'slag'].includes(type.size.id)) {
    p.wagers--;
    const won = p.wagerLosses >= 2 || Math.random() < 0.45;
    p.wagerLosses = won ? 0 : p.wagerLosses + 1;
    scale *= won ? 1.65 : 0.65;
    showBuildEffect(p, won ? '赌矿 · 涨' : '赌矿 · 跌');
  }
  p.flings++;
  if (!returned && type.value > 0) encounter.minerStats[p.slot].coloredFlings++;
  const refund = !returned ? refundThrow(p, throwValue(p, type, p.mods.goldRefund ?? 0)) : 0;
  const primary = projectile(p, type, prof, x, y, angle, volley, {
    scale, refund, canReturn: !returned && prof.returnOre, canMidas: !returned && Boolean(p.mods.midas),
  });
  thrownOres.push(primary);
  if (second) {
    const paired = { ...throwProfile(p, second), returnOre: false };
    thrownOres.push(projectile(p, second, paired, x, y, angle + 0.12, volley, { variant: 'double' }));
  }
  const guaranteed = p.mods.every5Ghost && p.flings % 5 === 0;
  if (guaranteed || (prof.twin && Math.random() < prof.twin)) {
    thrownOres.push(projectile(p, type, secondaryProfile(prof), x, y, angle - 0.14, volley,
      { scale: scale * (guaranteed ? p.mods.every5Ghost : 0.5), variant: 'ghost' }));
  }
  if (prof.echo && Math.random() < Math.min(1, prof.echo)) {
    thrownOres.push(projectile(p, type, { ...prof, returnOre: false, echo: 0, twin: 0 },
      x, y, angle, volley, { scale, variant: 'ghost', delayUntil: combatTime + 0.3 }));
  }
}

function splitMine(t, p, m) {
  const { n, pct } = t.prof.split;
  const profile = secondaryProfile(t.prof);
  for (const name of ['fuse', 'burn', 'crack', 'price', 'charge', 'pierce', 'bounce']) {
    if (profile[name] > 0) profile[name] = Math.max(1, Math.floor(profile[name] * TUNING.fragmentInherit));
  }
  for (const name of ['root', 'freeze']) profile[name] *= TUNING.fragmentInherit;
  for (const name of ['aoe', 'burst', 'chain']) {
    if (profile[name]) profile[name] = { ...profile[name], pct: profile[name].pct * TUNING.fragmentInherit };
  }
  const neighbors = nearbyMonsters(m, 210).filter(other => !t.hits.includes(other.id));
  const direction = Math.atan2(t.vy, t.vx);
  addEffect({ kind: 'ring', x: t.x, y: t.y, r: 27, color: '#ffe298' });
  for (let i = 0; i < n; i++) {
    const target = neighbors[i];
    const angle = target ? Math.atan2(target.y - t.y, target.x - t.x) :
      direction + (i - (n - 1) / 2) * 0.55;
    thrownOres.push(projectile(p, t.type, profile, t.x, t.y, angle, t.volley,
      { r: Math.max(5, t.r * 0.55), scale: t.scale * pct, variant: 'fragment', hits: [...t.hits] }));
  }
}

function updateThrownMines(step) {
  const advancing = thrownOres;
  thrownOres = [];
  for (const t of advancing) {
    const p = slots[t.ownerSlot].player;
    if (t.delayUntil > combatTime) {
      thrownOres.push(t);
      continue;
    }
    if (t.variant === 'return') {
      if (p.downed) continue;
      const distance = Math.hypot(p.x - t.x, p.y - t.y);
      const travel = 12 * step;
      if (distance <= travel + p.r) {
        p.returnedOres.push(t.type);
        p.flingReadyAt = combatTime;
        showBuildEffect(p, '回旋 · 可再甩');
      } else {
        t.vx = (p.x - t.x) / distance * 12;
        t.vy = (p.y - t.y) / distance * 12;
        t.x += t.vx * step;
        t.y += t.vy * step;
        thrownOres.push(t);
      }
      continue;
    }

    const room = encounter.world;
    const targets = monsters.filter(m => m.alive && !m.worldIntangible && !t.hits.includes(m.id));
    const speed = Math.hypot(t.vx, t.vy);
    const visible = t.prof.homing ? targets.filter(m => !World.CHAMPIONS[m.champion]?.noHoming) : [];
    if (visible.length) {
      const target = visible.reduce((a, b) =>
        Math.hypot(a.x - t.x, a.y - t.y) <= Math.hypot(b.x - t.x, b.y - t.y) ? a : b);
      const angle = Math.atan2(t.vy, t.vx);
      const desired = Math.atan2(target.y - t.y, target.x - t.x);
      const turn = Math.min(1, t.prof.homing * 0.11 * step);
      const next = angle + normalizeAngle(desired - angle) * turn;
      t.vx = Math.cos(next) * speed;
      t.vy = Math.sin(next) * speed;
    }
    const dx = t.vx * step, dy = t.vy * step;
    const doors = room ? worldBossDoorTargets().filter(door => !t.hits.includes(door.doorBoss.id)) : [];
    const hit = firstContact([...doors, ...targets], t.x, t.y, dx, dy, t.r);
    const mechanism = room && worldContact(t.x, t.y, dx, dy, t.r, 'ore', t);
    const fraction = Math.min(hit?.t ?? 1, mechanism?.t ?? 1);
    if (room && worldShotHazards(t, t.x, t.y, dx * fraction, dy * fraction)) continue;
    t.x += dx * fraction;
    t.y += dy * fraction;
    if (mechanism && mechanism.t === fraction) {
      if (applyWorldShotContact(t, mechanism, p)) thrownOres.push(t);
      continue;
    }
    if (hit) {
      const m = hit.body.doorBoss ?? hit.body;
      if (!m.alive) {
        thrownOres.push(t);
        continue;
      }
      t.hits.push(m.id);
      hurtWithMine(p, m, t.type, t.prof, t.scale * (1 + (t.bumpBonus ?? 0)), t.volley,
        { bounced: t.bounced, door: hit.body.worldDoor, burn: Math.max(t.worldBurn ?? 0, t.type.worldBurn ?? 0) });
      if (t.type.worldBlast) {
        worldBlast(t.x, t.y, t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
        continue;
      }
      if (t.hits.length === 1) {
        if (t.prof.split) splitMine(t, p, m);
        if (t.canReturn) {
          thrownOres.push({ ...t, variant: 'return', canReturn: false });
        }
        if (t.canMidas && t.type.value > 0) {
          const amount = refundThrow(p, throwValue(p, t.type, 1) - t.refund);
          if (amount) showBuildEffect(p, `点金 · +${amount} 金`);
        }
      }
      if (t.pierce > 0) {
        t.pierce--;
        t.scale *= 0.8;
        t.variant ??= 'pierce';
      } else {
        const next = t.bounce > 0 && nearbyMonsters(m, Infinity).find(other => !other.worldIntangible && !t.hits.includes(other.id));
        if (!next) continue;
        const angle = Math.atan2(next.y - t.y, next.x - t.x);
        t.vx = Math.cos(angle) * speed;
        t.vy = Math.sin(angle) * speed;
        t.bounce--;
        t.scale *= 0.6;
        t.variant = 'bounce';
        addEffect({ kind: 'ring', x: t.x, y: t.y, r: 25, color: '#89ffe0' });
      }
    }
    if (room) worldWallBounce(t);
    if (t.x > -32 && t.x < W + 32 && t.y > -32 && t.y < H + 32) thrownOres.push(t);
    else if (t.type.worldBlast) {
      worldBlast(Math.max(0, Math.min(W, t.x)), Math.max(0, Math.min(H, t.y)),
        t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
    }
  }
}

function makeClearRewards(type, players) {
  const room = ROOM_REWARDS[type];
  const training = chapter.current.training != null;
  for (const p of players) {
    const kind = training ? trainingSpec(p).reward.cardReward : room?.card;
    if (!kind) continue;
    const luck = p.mods.luck ?? 0;
    const cards = rollCardReward(p.character, Math.random, { kind, luck, owned: p.deck });
    const offers = { cards, items: [] };
    if (!training && room.item === 'treasure') {
      const [id] = rollItems('treasure', Math.random, { owned: p.equipment, luck });
      if (id) chapter.notice += ` ${p.id} 获得${ITEMS[id].name}${giveItem(p, id)}。`;
    }
    if (!training && room.item === 'boss2') {
      offers.items = rollItems('boss', Math.random, { n: 2, owned: p.equipment, luck });
    }
    chapter.personalRewards[p.slot] = offers;
  }
}

function getPendingReward() {
  if (online) return chapter.clearReward;
  return chapter.personalRewards[chapter.rewardRecipient] ?? Object.values(chapter.personalRewards)[0];
}

function claimReward(p, id) {
  const offer = chapter.personalRewards[p.slot];
  if (!['report', 'won'].includes(chapter.phase) || !offer) return;
  if (offer.items.length) {
    if (!offer.items.includes(id)) return;
    chapter.notice += ` ${p.id} 获得${ITEMS[id].name}${giveItem(p, id)}。`;
    offer.items = [];
    chapter.rewardReceipt = { slot: p.slot, kind: 'item', id };
  } else {
    if (id !== 'skip' && !offer.cards.includes(id)) return;
    if (id === 'skip') {
      const gold = stageGold(TUNING.cardRewardSkipGold);
      p.gold += gold;
      chapter.rewardReceipt = { slot: p.slot, kind: 'skip', gold };
      chapter.notice += ` ${p.id} 跳过选牌，获得 ${gold} 金。`;
    } else {
      p.deck.push({ id, up: false });
      chapter.rewardReceipt = { slot: p.slot, kind: 'card', id, count: p.deck.length };
      playSound('equipPick', p, CARDS[id].rarity);
      chapter.notice += ` ${p.id} 把「${CARDS[id].name}」加入牌组。`;
    }
    delete chapter.personalRewards[p.slot];
  }
  renderChapter(false);
}

// First-time players see when picks happen, how to pick and what the pick does, following the live rules.
function rewardHelpLines(p, displayItems, sharedScreen) {
  if (displayItems) {
    return [
      ['这是什么', '打败守卫的奖励：两件道具里拿一件。道具不花矿能、不占手牌，拿到立刻生效、整局有效；集齐三件同家族还会蜕变。'],
      ['怎么选', '点你想要的那一件，这一步不能跳过。' + (sharedScreen ? '同屏多人先用 Tab 或左上角头像切到自己，每人各选一次。' : '')],
      ['选完以后', '接着还有一次稀有卡三选一，选法和普通选牌一样。'],
    ];
  }
  const hand = 3 + (p?.mods?.handSize ?? 0);
  const keys = Array.from({ length: hand }, (_, i) => i + 1).join('/');
  return [
    ['什么时候', '每通过一个发育关、精英歼灭或 Boss 关，都会来一次三选一（教学第 3 关是第一次），每个矿工各选各的。商店也能花金币买牌。'],
    ['怎么选', `点一张牌把它加进你的牌组；不想要就点「跳过选牌」，拿 ${stageGold(TUNING.cardRewardSkipGold)} 金。牌面第一行写着稀有度 · 类型 · 打出要花的矿能。` +
      (sharedScreen ? '同屏多人先用 Tab 或左上角头像切到自己，每人各选一次。' : '')],
    ['选完以后', `新牌从下一场战斗起洗进抽牌堆。战斗时手上有 ${hand} 张牌，按 ${keys} 或点牌打出（同屏多人用各自的牌键），花掉牌上写的矿能；收钩拉回矿石会攒矿能。` +
      '攻击牌装在下一块甩出的矿上，技能牌立刻生效，能力牌整场有效。打出 0.8 秒后补一张，抽完会把弃牌洗回来。牌组整局保留，营火能锻造升级，商店能花钱删牌。'],
  ];
}

function openShop() {
  chapter.shop = getOccupiedPlayers().map(p => ({
    ...rollShop(p.character, chapter.stage, Math.random, {
      owned: p.deck, items: p.equipment, luck: p.mods.luck, removed: p.removedCards,
    }),
    recipientSlot: p.slot,
    removeUsed: false,
  }));
  chapter.shopRecipient = 0;
}

function isPersonalShopAction(id) {
  return chapter.phase === 'room' && chapter.current?.type === 'shop' && /^(buy-card|buy-item|remove)-\d+$/.test(id);
}

function deckCardName(card) {
  return CARDS[card.id].name + (card.up ? '+' : '');
}

function canRemoveCard(p, card) {
  return CARDS[card.id].type === 'curse' || p.deck.some(other => other !== card && CARDS[other.id].type !== 'curse');
}

function shopAction(p, id) {
  if (!isPersonalShopAction(id)) return;
  const shop = chapter.shop[p.slot];
  const index = Number(id.slice(id.lastIndexOf('-') + 1));
  if (id.startsWith('remove-')) {
    const card = p.deck[index];
    if (shop.removeUsed || !card || !canRemoveCard(p, card) || !spendTeamOre(shop.remove)) return;
    p.deck.splice(index, 1);
    p.removedCards++;
    shop.removeUsed = true;
    chapter.notice = `${p.id} 已删去「${deckCardName(card)}」，花费 ${shop.remove} 金。`;
  } else {
    const isCard = id.startsWith('buy-card-');
    const offer = (isCard ? shop.cards : shop.items)[index];
    if (!offer || offer.sold || !spendTeamOre(offer.price)) return;
    offer.sold = true;
    if (isCard) {
      p.deck.push({ id: offer.id, up: false });
      playSound('equipPick', p);
      chapter.notice = `${p.id} 已买下「${CARDS[offer.id].name}」，花费 ${offer.price} 金。`;
    } else {
      const change = giveItem(p, offer.id);
      shop.remove = removeCardPrice(p.removedCards, p.equipment);
      chapter.notice = `${p.id} 已买下${ITEMS[offer.id].name}${change}，花费 ${offer.price} 金。`;
    }
  }
  renderChapter(false);
}

function campAction(id) {
  if (chapter.phase !== 'room' || chapter.current?.type !== 'camp') return;
  if (id === 'rest') {
    for (const p of getAliveOccupiedPlayers()) {
      p.oil = Math.max(p.oil, Math.min(p.maxOil - 1, p.oil + CAMP_OIL));
    }
    completeNode('队伍已在营火旁补油。');
    return;
  }
  const match = /^smith-([0-3])-(\d+)$/.exec(id);
  if (!match) return;
  const p = slots[Number(match[1])]?.player;
  const index = Number(match[2]);
  const card = p?.deck[index];
  if (!card || card.up || !CARDS[card.id].up) return;
  upgradeCard(p.deck, index);
  playSound('equipPick', p);
  completeNode(`${p.id} 已锻成「${deckCardName(card)}」。`);
}

function openShrine() {
  chapter.shrineRecipient = getAliveOccupiedPlayers()[0].slot;
  chapter.deals = Object.fromEntries(getAliveOccupiedPlayers().map(p => [p.slot, {
    choices: rollItems('deal', Math.random, { n: 2, owned: p.equipment, luck: p.mods.luck }), done: false,
  }]));
}

function isShrineAction(id) {
  return chapter.phase === 'room' && chapter.current?.type === 'shrine' &&
    (id === 'leave-shrine' || ITEMS[id]?.pool?.includes('deal'));
}

function shrineAction(p, id) {
  if (!isShrineAction(id)) return;
  const offer = chapter.deals[p.slot];
  if (!offer || offer.done) return;
  if (id !== 'leave-shrine') {
    if (!offer.choices.includes(id)) return;
    const item = ITEMS[id];
    if (p.maxOil <= item.dealCost || p.downed) return;
    p.permanentOil -= item.dealCost;
    chapter.notice += ` ${p.id} 以 ${item.dealCost} 灯油上限换取${item.name}${giveItem(p, id)}。`;
  }
  offer.done = true;
  if (Object.values(chapter.deals).every(offer => offer.done)) completeNode(chapter.notice || '队伍离开了祭坛。');
  else renderChapter(false);
}

function setupReliquary() {
  encounter.pedestals = {};
  for (const p of getOccupiedPlayers()) {
    const [id] = rollItems('treasure', Math.random, { owned: p.equipment, luck: p.mods.luck });
    encounter.pedestals[p.slot] = { id, done: false };
    if (id) placePedestal(p, id);
  }
}

function finishReliquaryChoice(p, notice = '') {
  const pedestal = encounter.pedestals?.[p.slot];
  if (chapter.phase !== 'combat' || !pedestal || pedestal.done) return;
  if (!notice) {
    const gold = stageGold(TUNING.itemSkipGold);
    p.gold += gold;
    notice = `${p.id} 放弃展台，获得 ${gold} 金。`;
    const display = ores.find(ore => ore.pedestal && ore.ownerSlot === p.slot);
    if (display) {
      if (p.hook?.carrying?.data === display) p.hook = null;
      display.alive = false;
    }
  }
  pedestal.done = true;
  chapter.notice += ' ' + notice;
  if (Object.values(encounter.pedestals).every(pedestal => pedestal.done)) completeNode(chapter.notice.trim());
  else stateRevision++;
}

function renderBuildHUD() {
  const dock = document.getElementById('buildDock');
  const miners = online ? [slots[online.slot]?.player].filter(Boolean) : getOccupiedPlayers();
  const localCrew = !online && currentPlayerCount > 1;
  const lanes = encounter.training ? miners.map(p => {
    const spec = trainingSpec(p);
    const lane = encounter.training[p.slot];
    const objective = spec.objective;
    const goal = [
      `击败 ${lane.kills}/${objective.kills}`,
      objective.interrupts && `打断 ${Math.min(lane.interrupts, objective.interrupts)}/${objective.interrupts}`,
      objective.shieldBlock && `灯罩挡伤 ${Math.min(lane.shieldBlock, objective.shieldBlock)}/${objective.shieldBlock}`,
      objective.pedestal && (lane.pedestal ? '已取道具' : '钩取展台'),
    ].filter(Boolean).join(' · ');
    const hint = lane.hint.replace(/^(每)?收回一块矿 \+1 矿能[^。]*。/, '收回矿石点亮矿能灯。')
      .replace('按 1/2/3 或点卡牌打出。',
        localCrew ? `${BUILD_KEY_LABELS[p.slot]} 短按打首牌，长按轮转，也可点牌。` : '按 1/2/3 或点卡牌打出。');
    return `<div class="tutorial-lane" ${lane.done ? 'data-done' : ''} style="--miner-accent:${p.color}">
      <div><strong>${p.id} · ${spec.name}</strong>${lane.done ? '已完成 · 等待队友' : goal}</div>
      ${lane.done ? '' : `<div class="ui5-tutorial-hint">${hint}</div>`}
    </div>`;
  }).join('') : '';

  const relics = encounter.pedestals ? miners.map(p => {
    const pedestal = encounter.pedestals[p.slot];
    if (!pedestal) return '';
    const summary = pedestal.done ? '已完成 · 等待队友'
      : pedestal.id ? `把展台上的「${ITEMS[pedestal.id].name}」钩回来。` : '展台空了，可以换取金币。';
    return `<div class="tutorial-lane" style="--miner-accent:${p.color}">
      <strong>${p.id}</strong>${summary}
      ${pedestal.done ? '' : `<div class="ui5-reliquary-choice">${pedestal.id ? `<img src="${MinerGameUI.itemView(pedestal.id).artUrl}" alt="">` : ''}<button type="button" class="ui5-btn reliquary-skip" data-skip-pedestal="${p.slot}">放弃展台 · +${stageGold(TUNING.itemSkipGold)} 金</button></div>`}
    </div>`;
  }).join('') : '';

  const consoles = miners.filter(p => p.deckState?.inCombat).map(p => {
    const s = p.deckState;
    const { energyMax, handSize } = deckModsFrom(s.items);
    const energy = `${s.energy}/${energyMax}`;
    const lamps = Array.from({ length: energyMax }, (_, index) =>
      `<i class="deck-lamp" style="--fill:${Math.max(0, Math.min(1, s.energy - index)) * 100}%"></i>`).join('');
    const cards = Array.from({ length: handSize }, (_, index) => {
      const entry = s.hand[index];
      const card = entry ? cardData(entry.id, entry.up) : null;
      if (!card) return '<button class="miner-hand-card" type="button" data-hand-type="empty" disabled>空位</button>';
      const cost = Deck.costOf(s, index);
      const enough = canActWithCards(p) && Deck.canPlay(s, index) && availableGold(p) >= (card.fx.goldCost ?? 0) && p.oil > (card.fx.oilCost ?? 0);
      const key = localCrew ? '' : `<small>${index + 1}</small>`;
      const status = card.type === 'curse' ? '弃置' : CARD_TYPES[card.type];
      return `<button type="button" class="miner-hand-card" data-miner-slot="${p.slot}" data-hand-index="${index}"
        data-card-key="${entry.id}${entry.up ? '+' : ''}" data-hand-type="${card.type}" data-rarity="${card.rarity}" aria-disabled="${!enough}"
        aria-label="${card.name} · ${cost} 矿能 · ${status} · ${card.text}">
        ${key}<b>${card.name}</b><small>${cost} 矿能</small><span class="ui5-card-info" aria-hidden="true">${card.text}</span></button>`;
    }).join('');
    const status = s.shuffleT > 0 ? '洗牌中' : `抽 ${s.draw.length} · 弃 ${s.discard.length} · 耗 ${s.exhaust.length}`;
    const loads = s.loads.length ? ` · 装填 ${s.loads.length}` : '';
    const keys = localCrew ? `${BUILD_KEY_LABELS[p.slot]} 短打 / 长按轮转` : 'Q 首牌';
    return `<div class="deck-console" style="--miner-accent:${p.color}" aria-label="${p.id} 手牌">
      <div class="deck-readout"><strong>${p.id} · 矿能 ${energy}</strong><span class="deck-lamps" aria-hidden="true">${lamps}</span>
        <span data-deck-status>${status}${loads}</span><span>${keys}</span></div>
      <div class="deck-hand" style="--hand-size:${handSize}">${cards}</div>
    </div>`;
  }).join('');

  const markup = `${lanes || relics ? `<div class="tutorial-lanes">${lanes}${relics}</div>` : ''}
    ${consoles ? `<div class="deck-rows">${consoles}</div>` : ''}`;
  if (dock.minerMarkup === markup) return;
  const active = document.activeElement;
  const key = dock.contains(active) && active.dataset;
  dock.minerMarkup = markup;
  dock.style.setProperty('--crew-count', Math.max(1, miners.length));
  dock.innerHTML = markup;
  if (key?.handIndex != null) {
    dock.querySelector(`[data-miner-slot="${key.minerSlot}"][data-hand-index="${key.handIndex}"]`)?.focus({ preventScroll: true });
  }
}

function clickBuildHUD(event) {
  if (gamePaused || chapter.phase !== 'combat' || ridingLift() || mineTransitions?.covering()) return;
  const card = event.target.closest('[data-hand-index]');
  if (card) {
    const index = Number(card.dataset.handIndex);
    if (online) online.send({ type: 'card', index, cardKey: card.dataset.cardKey });
    else playBuildCard(slots[Number(card.dataset.minerSlot)].player, index, card.dataset.cardKey);
    if (event.detail) canvas.focus({ preventScroll: true });
  } else {
    const choice = event.target.closest('[data-skip-pedestal]');
    if (!choice) return;
    if (online) online.send({ type: 'action', id: 'skip-pedestal' });
    else finishReliquaryChoice(slots[Number(choice.dataset.skipPedestal)].player);
  }
}

function drawPedestal(ore, now) {
  const { x, y, pedestal, ownerSlot, alive } = ore;
  const item = ITEMS[pedestal];
  const color = FAMILIES[item.tags[0]]?.color ?? '#f9c568';
  const bob = reducedMotion.matches || !alive ? 0 : Math.round(Math.sin(now / 270) * 3);
  ctx.save();
  if (alive) {
    const lamp = ctx.createRadialGradient(x, y - 2, 3, x, y - 2, 42);
    lamp.addColorStop(0, color + '66');
    lamp.addColorStop(1, color + '00');
    ctx.fillStyle = lamp;
    ctx.fillRect(x - 42, y - 44, 84, 84);
    ctx.fillStyle = '#362c31';
    ctx.fillRect(x - 26, y + 12, 52, 5);
    ctx.fillRect(x - 18, y + 17, 36, 15);
    ctx.fillRect(x - 23, y + 31, 46, 4);
    ctx.fillStyle = '#997344';
    ctx.fillRect(x - 25, y + 11, 50, 2);
    ctx.fillRect(x - 22, y + 31, 44, 2);
    ctx.fillStyle = '#ffe3ad';
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px system-ui';
    ctx.fillText(`${slots[ownerSlot].id} · ${item.name}`, x, y - 24);
  }
  ctx.translate(Math.round(x), Math.round(y + bob));
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#241c28';
  ctx.fillRect(-10, -10, 20, 20);
  ctx.fillStyle = color;
  ctx.fillRect(-8, -8, 16, 16);
  ctx.fillStyle = '#fff6cc';
  ctx.fillRect(-6, -6, 5, 5);
  ctx.fillStyle = '#332938';
  ctx.fillRect(0, 0, 5, 5);
  ctx.restore();
}

function drawFlyingMine(t) {
  if (t.delayUntil > combatTime) return;
  const color = { bounce: '#8fffe3', fragment: '#ffdda2', ghost: '#c3a8ff',
    pierce: '#ffbf8e', return: '#dfb6ff', double: '#a3e4c9' }[t.variant] ??
    (t.prof.burn ? '#ff9b64' : t.prof.freeze ? '#b6ebff' : t.prof.homing ? '#8fd7ff' : null);
  ctx.save();
  if (t.variant === 'ghost') ctx.globalAlpha = 0.65;
  if (color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = t.r >= 15 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(t.x - t.vx * 2.5, t.y - t.vy * 2.5);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.strokeRect(Math.round(t.x - t.r), Math.round(t.y - t.r), t.r * 2, t.r * 2);
  }
  drawPixelOre(t.type, t.x, t.y, t.r);
  ctx.restore();
}

function drawHeldMines(p, x, y) {
  if (p.holding) drawPixelOre(p.holding, x, y, 8);
  if (p.holding?.second) drawPixelOre(p.holding.second, x - 12, y + 5, 6);
  if (p.returnedOres.length) {
    ctx.save();
    ctx.globalAlpha = 0.75;
    drawPixelOre(p.returnedOres[0], x - (p.holding ? 16 : 0), y - 10, 7);
    ctx.restore();
  }
}
