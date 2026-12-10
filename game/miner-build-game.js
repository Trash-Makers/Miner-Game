// The browser and multiplayer server share the equipment and card simulation.
const {
  CARDS, ITEMS, TUNING, HAND, Deck, FAMILIES, TRANSFORMS, TRANSFORM_NEED,
  CHARACTER_V3, TUTORIALS,
  cardData, itemMods, familyCounts, transformationsOf, newDeckState, starterDeck,
  tutorialDeck, deckModsFrom, composeThrow, burnTick,
  rollCardReward, rollItems, removeCardPrice, upgradeCard, addCurse, washCurses, washLeft, CURSE_WASH, WASH_NEED,
} = MinerBuildV3;

const V4 = MinerBuildV4;
const V5 = MinerBuildV5;
const CARD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
const ROLL_KEYS = Array.from({ length: 8 }, (_, i) => `Digit${i + 1}`);
const KEYWORD_MOTIFS = { heavy: 'heavy', blood: 'ember', blast: 'blast', combo: 'swift', bounce: 'swift', snipe: 'arc',
  lamp: 'lamp', anchor: 'heavy', soul: 'lamp', gold: 'greed', debt: 'greed', luck: 'greed' };
let rollSeat = null;
let rackHold = null;
let suppressRollClick = false;
const CARD_TYPES = { attack: '攻击', skill: '技能', power: '能力', curse: '诅咒', bless: '祝福' };
const CARD_RARITIES = { starter: '起始', common: '普通', uncommon: '罕见', rare: '稀有', curse: '诅咒', bless: '祝福' };
// 诅咒和祝福都不算「能打的牌」：删牌、回炉时牌组里至少要留下能打的
const isPlayableCard = entry => !['curse', 'bless'].includes(CARDS[entry.id]?.type);
const MINER_STATUSES = {
  fuse: ['引', 'blast'], charge: ['电', 'arc'], burn: ['灼', 'ember'],
  crack: ['裂', 'heavy'], price: ['价', 'greed'],
  root: ['定', 'heavy'], slow: ['缓', 'lamp'],
};

function isTraining() {
  return chapter.current?.training != null;
}

function buildContext(p, extra = {}) {
  return { gold: availableGold(p), oil: p.oil, maxOil: p.maxOil, combo: p.combo ?? 0, solo: currentPlayerCount === 1, ...extra };
}

function gearName(id) {
  const base = V5.baseOf(id);
  return V4.GEAR[base]?.name ?? ITEMS[id]?.name ?? CARDS[id]?.name;
}

// 章节成长：矿的基础伤害 ×[1, 1.25, 1.6]；灼痕、电击、引信等非矿伤害 ×[1, 1.6, 3.4]
function oreChapterScale() {
  return V5.oreScale(tierStage());
}
function fxChapterScale() {
  return V5.fxScale(tierStage());
}

function refreshStats(p, healNow = 0) {
  if (!p.rack?.v5) p.rack = V5.newRack(p.equipment);
  const training = isTraining();
  const equipped = training ? p.equipment.filter(id => !V4.GEAR[id]) : V4.equipped(p.rack);
  p.mods = { ...(training ? itemMods(equipped) : V4.modsOf(p.rack)), ...CHARACTERS[p.character].mods };
  p.families = familyCounts(equipped);
  p.transforms = transformationsOf(equipped);
  p.resonance = training ? {} : V4.resonance(p.rack);
  p.buildShield = Math.min(p.buildShield ?? 0, TUNING.shieldMax + (p.mods.shieldMaxAdd ?? 0));
  p.resonantKeyword = Object.keys(p.resonance).sort((a, b) => p.resonance[b] - p.resonance[a])[0] ?? null;
  p.resonantFaction = null;
  p.buildFlavor = KEYWORD_MOTIFS[p.resonantKeyword] ??
    p.transforms.reduce((best, id) => !best || p.families[id] > p.families[best] ? id : best, null);
  p.hookProfile = { cast: 1, reel: 1, pull: 1, fling: FLING_COOLDOWN, ...CHARACTERS[p.character].hook };
  p.maxOil = MAX_PLAYER_OIL + p.permanentOil + (p.mods.maxOil ?? 0);
  if (!p.downed) p.oil = Math.min(p.maxOil, p.oil + healNow);
  if (p.deckState) {
    p.deckState.items = equipped;
    p.deckState.energy = Math.min(p.deckState.energy, deckModsFrom(equipped).energyMax);
  }
}

function prepareBuildRoom(p) {
  const room = `${legKey()}:${chapter.current.id}`;
  if (p.rackRoom === room) return;
  const rng = V4.makeRng(World.hashSeed(chapter.runSeed, room, p.slot, 'equipment'));
  V4.Rack.prepare(p.rack, rng, tierStage());
  p.rackRoom = room;
  refreshGear(p);
}

// 返回这次升了级的共鸣（[{ kw, lv }]），给收货提示写「血契共鸣Ⅱ亮」
function refreshGear(p) {
  const previous = p.resonance;
  refreshStats(p);
  refreshSummons(p);
  const up = Object.entries(p.resonance ?? {}).filter(([keyword, level]) => level > (previous?.[keyword] ?? 0)).map(([kw, lv]) => ({ kw, lv }));
  if (up.length) playSound('setComplete', p);
  return up;
}

function resonanceUpText(up) {
  const names = up.map(({ kw, lv }) => V5.KEYWORDS[kw] ? `${V5.KEYWORDS[kw].name}共鸣${'ⅠⅡⅢ'[lv - 1] ?? lv}亮了` : '').filter(Boolean);
  return names.length ? ` · ${names.join('、')}` : '';
}

function giveItem(p, id) {
  const gear = V4.GEAR[id];
  if (gear) {
    const result = V5.gainGear(p.rack, p.deck, id, isTraining() ? null : p.deckState);
    if (!result) return '';
    // 战报点开某一局时用：这件装备是在第几章、哪间房拿到的（[章, 房间 id, 装备]）
    if (Array.isArray(p.gearTrail)) p.gearTrail.push([legIndex(), chapter.current?.id ?? null, id]);
    if (!p.equipment.includes(id) || result.golden) p.equipment.push(id);
    if (result.replaced) p.equipment = p.equipment.filter(gear => gear !== result.replaced);
    if (result.sold) addBuildGold(p, result.sold);
    const up = resonanceUpText(refreshGear(p));
    playSound('equipPick', p, result.golden || gear.tier === 4 ? 'mythic' : gear.tier >= 2 ? 'rare' : 'common');
    if (gear.kind === 'A') return ' · 已加入牌组' + up;
    const slot = V5.SLOT_NAME[result.slot] ?? '';
    if (result.duplicate) return ` · 已是金色，卖得 ${result.sold} 金` + up;
    if (result.golden) return ` · ${slot}升为金色` + up;
    return (result.replaced ? ` · 换下${gearName(result.replaced)}（+${result.sold} 金）` : ` · 穿上${slot}`) + up;
  }
  const item = ITEMS[id];
  const before = p.families;
  const previous = p.transforms;
  p.equipment.push(id);
  p.rack.owned.push(id);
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
  addEffect({ kind: 'text', x: p.x, y: minerBodyY(p) - 28, text: message, color, life: 0.85, maxLife: 0.85 });
}

function addBuildGold(p, amount) {
  p.gold += amount;
  if (chapter.phase === 'combat') {
    encounter.buildGold += amount;
    encounter.minerStats[p.slot].buildGold += amount;
  }
}

function availableGold(p) {
  return Math.max(0, p.gold - heldOreCredit(p));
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
  return {
    rarity: type.rarity.id, size: type.size.id, id: type.critterId,
    kind: type.fieldKind ?? (type.rarity.id === 'slag' ? 'slag' : 'ore'),
  };
}

function emitGear(p, event, extra = {}) {
  if (isTraining()) return [];
  const effects = V4.Rack.emit(p.rack, p.deckState, event, buildContext(p, extra), worldOrRandom());
  applyDeckEvents(p, effects);
  return effects;
}

function gearChance(p, odds) {
  return V4.chanceRoll(p.rack, odds, worldOrRandom());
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
  for (const event of events) {
    const { type, value, soloBonus } = event;
    switch (type) {
      case 'shield': addBuildShield(p, value, !hasShare); break;
      case 'oil':
        if (value < 0) losePlayerOil(p, -value, false);
        else p.oil = Math.min(p.maxOil, p.oil + value);
        break;
      case 'oilCost': // Deck.play already notified 焚身.
      case 'payOil':
        payOil(p, value);
        break;
      case 'fuseNearest': {
        const target = deckTarget(p, monsters.filter(m => m.alive && !m.worldIntangible));
        if (target) addFuse(target, p, value);
        break;
      }
      case 'v5Note': showBuildEffect(p, value, '#ffe09a'); break;
      case 'goldCost': addBuildGold(p, -value); break;
      case 'gold': addBuildGold(p, value); break;
      case 'refresh': refreshGear(p); break;
      case 'roll':
        playSound('gearRoll', p, value.kind);
        showBuildEffect(p, value.added ? `重掷 · ${gearName(value.added)}` : `掷掉 · ${gearName(value.removed)}`);
        break;
      case 'gamble':
        playSound('gearGamble', p, value.best ? 'best' : 'roll');
        showBuildEffect(p, value.label ?? (value.best ? '转出大奖！' : `掷出 ${value.index + 1}/${value.of}`));
        break;
      case 'debt':
        playSound('gearDebt', p, value);
        showBuildEffect(p, `债 ${value}`, '#a6edc5');
        break;
      case 'addCurse':
        addCurse(p.deck, value);
        showBuildEffect(p, '债务 · 牌组加入漏油', '#e4a6ff');
        break;
      case 'summon': summonHelpers(p, value.kind, value.n); break;
      case 'summonBuff': p.summonBuff = { ...value, until: combatTime + value.sec }; break;
      case 'raiseAll': raiseFieldBones(p, value); break;
      case 'critter': spawnFieldItem(p, value); break;
      case 'crackAll':
        for (const m of monsters) if (m.alive) addStatus(m, 'crack', value, TUNING.crackMax + (p.mods.crackMaxAdd ?? 0));
        break;
      case 'dmgNearest':
        for (const m of nearbyMonsters(p, Infinity).filter(m => !m.worldIntangible).slice(0, value.n)) zap(p, m, Math.round(value.dmg * fxChapterScale()));
        break;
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
        for (const m of value.target === 'all' ? alive : target ? [target] : []) rootMonster(m, value.sec, p);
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
          if (m.rank !== 'normal') rootMonster(m, value.rootElite, p);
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
      case 'quarry': {
        // 开凿 / 顺着矿脉：从离自己最近的岩石（钻得穿的那种）上凿下矿渣，落在岩石后面；房里没有岩石就落在坑边
        const pit = slots[p.slot];
        const rocks = terrain.filter(rock => rock.alive && drillableRock(rock) && inHookReach(pit, rock.x, rock.y))
          .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
        for (let i = 0; i < value; i++) {
          const rock = rocks[i % Math.max(1, rocks.length)];
          if (rock) {
            addEffect({ kind: 'spark', x: rock.x, y: rock.y, r: rock.r * 0.7, color: '#d1b9a0', count: 8, life: 0.25, maxLife: 0.25 });
            const away = Math.atan2(rock.y - pit.y, rock.x - pit.x);
            spawnReachableOre(pit, SLAG, { x: rock.x + Math.cos(away) * (rock.r + 18), y: rock.y + Math.sin(away) * (rock.r + 18) });
          } else spawnReachableOre(pit, SLAG);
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
      case 'curseDraw': {
        const name = CARDS[event.card]?.name ?? '诅咒';
        const parts = [];
        if (value.oilCost) { losePlayerOil(p, value.oilCost, false); parts.push(`-${value.oilCost} 灯油`); }
        if (value.goldCost) {
          const lost = Math.min(availableGold(p), value.goldCost);
          if (lost > 0) addBuildGold(p, -lost);
          parts.push(`-${lost} 金`);
        }
        if (value.energyCost) parts.push(`-${value.energyCost} 矿能`);
        showBuildEffect(p, `诅咒 · ${name}${parts.length ? ' ' + parts.join(' ') : ''}`, '#e4a6ff');
        playSound('cardOmen', p, 'curse');
        break;
      }
      case 'blessDraw': {
        const name = CARDS[event.card]?.name ?? '祝福';
        const parts = [];
        if (value.oil && !p.downed) { p.oil = Math.min(p.maxOil, p.oil + value.oil); parts.push(`+${value.oil} 灯油`); }
        if (value.gold) { addBuildGold(p, value.gold); parts.push(`+${value.gold} 金`); }
        if (value.shield) { addBuildShield(p, value.shield); parts.push(`+${value.shield} 灯罩`); }
        if (value.energy) parts.push(`+${value.energy} 矿能`);
        if (value.load) parts.push(`下一甩 +${Math.round((value.load.dmg ?? 0) * 100)}%`);
        if (value.hookBuff) parts.push('收钩加快');
        showBuildEffect(p, `祝福 · ${name} ${parts.join(' ')}`, '#fff1a8');
        playSound('cardOmen', p, 'bless');
        break;
      }
      case 'power': showBuildEffect(p, '能力生效', '#78dfbb'); break;
      case 'energy': showBuildEffect(p, `+${value} 矿能`, '#ffd27e'); break;
    }
  }
}

// 付灯油（牌、装备触发）：至少留 1 点；钨芯每次少付 1；血契共鸣有概率免付；付出去的进血债，带血契关键词时攒沸血
function payOil(p, value) {
  if (!(value > 0) || p.downed) return 0;
  const m = p.mods;
  if (m.payFree && gearChance(p, Math.min(0.6, m.payFree))) {
    showBuildEffect(p, '血契 · 这次不扣油', '#ff8f7a');
    return 0;
  }
  const amount = Math.min(Math.max(1, value - (m.tungsten ?? 0)), Math.max(0, p.oil - 1));
  if (amount <= 0) return 0;
  p.oil -= amount;
  if (!isTraining()) {
    V5.addRally(p.rack, amount, m);
    if (V5.addBoil(p.rack, amount, m)) showBuildEffect(p, '沸血已满 · 下一甩爆发', '#ff6a4a');
  }
  emitGear(p, 'oilLost', { amount, paid: true });
  return amount;
}

// 血债回流：付过灯油后几秒内，每次直击要回一部分
function rallyRecover(p) {
  if (isTraining() || p.downed) return;
  const back = V5.rallyOnHit(p.rack, p.mods);
  if (!back) return;
  const gain = Math.min(back, p.maxOil - p.oil);
  if (gain <= 0) return;
  p.oil += gain;
  showBuildEffect(p, `血债 +${gain} 油`, '#ff8f7a');
}

// 沸血爆发：攒满后的下一甩 +50%（共鸣再加），回 6 灯油；血镰再砍最近的敌人
function takeBoil(p) {
  if (isTraining()) return;
  const boil = V5.takeBoil(p.rack, p.mods);
  if (!boil) return;
  Deck.addLoad(p.deckState, { dmg: boil.dmg });
  p.oil = Math.min(p.maxOil, p.oil + boil.heal);
  showBuildEffect(p, `沸血爆发 · +${boil.heal} 油`, '#ff6a4a');
  playSound('setComplete', p);
  if (boil.reap) {
    const target = deckTarget(p, monsters.filter(m => m.alive && !m.worldIntangible));
    if (target) zap(p, target, Math.round(boil.reap * fxChapterScale()));
  }
}

function canActWithCards(p) {
  return p?.deckState?.inCombat && !p.downed && chapter.phase === 'combat' && !ridingLift() && !guideHold() && !isRescueWalking(p);
}

function rollBuildSlot(p, kind, index, expected) {
  if (!canActWithCards(p) || isTraining()) return;
  const current = kind === 'active' ? cardKey(p.deckState.hand[index]) : p.rack.slots[index];
  if (!current || expected !== current) return;
  const result = V4.Rack.roll(p.rack, p.deckState, kind, index, worldOrRandom(), buildContext(p));
  if (result.ok) applyDeckEvents(p, result.events);
  else if (result.reason === 'energy') showBuildEffect(p, `重掷需要 ${result.cost} 矿能`);
  stateRevision++;
}

function cardKey(entry) {
  return entry && entry.id + (entry.up ? '+' : '');
}

function playBuildCard(p, index = 0, expected) {
  if (!canActWithCards(p)) return;
  const s = p.deckState;
  const held = s.hand[index];
  if (!held || (expected && cardKey(held) !== expected)) return;
  const ctx = buildContext(p);
  const result = isTraining() ? Deck.play(s, index, ctx) : V4.Rack.play(p.rack, s, index, ctx, worldOrRandom());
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
  rollSeat = null;
  cancelRackHold();
  for (const p of getOccupiedPlayers()) {
    p.cardPressedAt = null;
    p.castHold = false;
  }
}

function tickPlayerBuild(p, dt) {
  if (p.cardPressedAt != null && combatTime - p.cardPressedAt >= HAND.holdRotate) {
    p.cardPressedAt = null;
    if (canActWithCards(p)) {
      Deck.rotate(p.deckState);
      showBuildEffect(p, '手牌轮转');
    }
  }
  if (p.deckState?.inCombat) {
    const events = isTraining() ? Deck.tick(p.deckState, dt, Math.random) :
      V4.Rack.tick(p.rack, p.deckState, dt, worldOrRandom(), buildContext(p));
    applyDeckEvents(p, events);
  }
  if (p.mods.shieldRegen && combatTime >= p.shieldRegenAt) {
    p.shieldRegenAt = combatTime + 3;
    addBuildShield(p, p.mods.shieldRegen);
  }
  if (p.mods.autoZap && p.charge >= TUNING.dischargeAt && combatTime >= p.autoZapAt) {
    p.autoZapAt = combatTime + 1.5;
    const target = deckTarget(p, monsters.filter(m => m.alive));
    if (target) zap(p, target, Math.round(p.mods.autoZap * fxChapterScale()));
  }
}

function beginCombatDeck(p, deck) {
  const training = isTraining();
  const items = training ? p.equipment.filter(id => !V4.GEAR[id]) : V4.equipped(p.rack);
  p.deckState = deck ? newDeckState(deck, items) : null;
  if (!p.deckState) return;
  const s = p.deckState;
  const events = training ? Deck.startCombat(s, Math.random) :
    V4.Rack.startCombat(p.rack, s, worldOrRandom(), { prepared: true, ctx: buildContext(p) });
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
  const name = gearName(ore.pedestal);
  showBuildEffect(p, name + change, '#ffdf91');
  playSound('stinger', p, 'treasure');
  const lane = encounter.training?.[p.slot];
  if (lane) {
    lane.pedestal = true;
    tutorialHint(p, 'pedestal');
  } else {
    emitGear(p, 'reel', oreBuildInfo(ore.type));
    finishReliquaryChoice(p, `${p.id} 钩回了${name}${change}。`);
  }
}

function setupTraining() {
  encounter.training = {};
  encounter.trainingSpawns = [];
  for (const p of getAliveOccupiedPlayers()) {
    const spec = trainingSpec(p);
    const lane = encounter.training[p.slot] = {
      kills: 0, interrupts: 0, shieldBlock: 0, pedestal: false, done: false, hint: '', seen: [],
      reels: 0, reelFlings: 0, oreBlocks: 0, drills: 0, step: 0, base: null, oreAt: 0,
    };
    tutorialHint(p, 'start');
    // 钻头的课：在矿前面摆几块岩石，让钩子钻过去
    for (const rock of spec.rocks ?? []) {
      terrain.push({ x: p.x + rock.dx, y: p.y + rock.depth, r: rock.r, alive: true, angle: (rock.dx * 0.07) % Math.PI, kind: 'rock' });
    }
    for (const ore of spec.ores) {
      const type = ore.size === 'slag' ? SLAG :
        makeOreType(ORE_SIZES.find(size => size.id === ore.size), ORE_RARITIES.find(rarity => rarity.id === ore.rarity));
      placeOre(p.x + ore.dx, p.y + ore.depth, type);
    }
    if (spec.steps) {
      startTrainingStep(p, lane, 0);
      continue;
    }
    for (const enemy of spec.monsters) {
      for (let i = 0; i < (enemy.count ?? 1); i++) {
        encounter.trainingSpawns.push({ ...enemy, at: enemy.delay + i * (enemy.stagger ?? 0.8), ownerSlot: p.slot });
      }
    }
    if (spec.pedestal) placePedestal(p, spec.pedestal);
  }
  encounter.trainingSpawns.sort((a, b) => a.at - b.at);
  encounter.total = getAliveOccupiedPlayers().reduce((sum, p) => sum + trainingSpec(p).monsters
    .reduce((count, enemy) => count + (enemy.count ?? 1), 0), 0);
  encounter.nextSlagAt = 0;
}

// 基础课：每一步开头记下当时的计数，做够 need 里的数就进下一步；有怪的步骤这时才放怪。
const TRAINING_COUNTERS = ['kills', 'interrupts', 'reels', 'reelFlings', 'oreBlocks'];

function trainingStep(p, lane = encounter?.training?.[p?.slot]) {
  return lane && trainingSpec(p)?.steps?.[lane.step];
}

function startTrainingStep(p, lane, index) {
  lane.step = index;
  lane.base = Object.fromEntries(TRAINING_COUNTERS.map(key => [key, lane[key]]));
  const step = trainingStep(p, lane);
  lane.hint = step.text;
  if (step.monster) {
    encounter.trainingSpawns.push({ ...step.monster, at: combatTime + 1.2, ownerSlot: p.slot });
    encounter.trainingSpawns.sort((a, b) => a.at - b.at);
  }
  if (step.oreRange) {
    // 这一步要的是远处的矿：两侧各补一块中矿
    for (const side of [-1, 1]) {
      spawnReachableOre(slots[p.slot], makeOreType(ORE_SIZES[1], ORE_RARITIES[0]), pitPoint(slots[p.slot], side * 0.22, step.oreRange), step.oreRange - 40, Math.random);
    }
  }
  if (index > 0) {
    showBuildEffect(p, `第 ${index + 1} 步 · ${step.goal}`, '#ffdf91');
    playSound('stinger', p, 'clear');
  }
}

function trainingStepCount(p, lane, key) {
  return key === 'bag' ? p.oreBag?.length ?? 0 : lane[key] - lane.base[key];
}

function trainingStepDone(p, lane) {
  const step = trainingStep(p, lane);
  return Object.entries(step.need).every(([key, value]) => trainingStepCount(p, lane, key) >= value);
}

// 计数：拉回矿、收钩途中甩、矿石挡弹。不在教程里时什么也不做。
function trainingCount(p, key) {
  const lane = encounter?.training?.[p?.slot];
  if (lane && key in lane) lane[key]++;
}

// 基础课里矿用完了就补：自己这条道上能钩到的矿少于两块时，隔一会儿冒一块（中矿和矿渣轮着来）。
function resupplyTrainingOres(p, lane) {
  if (combatTime < lane.oreAt) return;
  const range = trainingStep(p, lane)?.oreRange;
  const free = reachableOres(slots[p.slot], ores.filter(ore => ore.alive && !ore.pedestal &&
    (!range || Math.hypot(ore.x - p.x, ore.y - p.y) >= range - 60)), 330);
  if (free.length >= 2) return;
  lane.oreAt = combatTime + 1.4;
  lane.refills = (lane.refills ?? 0) + 1;
  const type = range ? makeOreType(ORE_SIZES[1], ORE_RARITIES[0]) :
    lane.refills % 3 === 0 ? SLAG : makeOreType(ORE_SIZES[lane.refills % 2 ? 1 : 0], ORE_RARITIES[0]);
  spawnReachableOre(slots[p.slot], type, pitPoint(slots[p.slot], (lane.refills % 2 ? -1 : 1) * (range ? 0.22 : 0.3), range ?? 175), range ? range - 40 : 0, Math.random);
}

// 这一下打死怪之前还差什么（差的话怪留 1 滴血并提醒）
function trainingKillGoal(p, lane) {
  const step = trainingStep(p, lane);
  if (step) return lane.base.kills + (step.need.kills ?? Infinity);
  return trainingSpec(p).objective.kills;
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
  const step = trainingStep(p, lane);
  if (step) {
    if (trainingStepCount(p, lane, 'reelFlings') < (step.need.reelFlings ?? 0)) return '先在收钩途中甩一次';
    if (trainingStepCount(p, lane, 'interrupts') < (step.need.interrupts ?? 0)) return '先用空钩打断一次蓄力';
    if (trainingStepCount(p, lane, 'oreBlocks') < (step.need.oreBlocks ?? 0)) return '先用矿袋里的矿挡一发';
    return '';
  }
  if (lane.interrupts < (target.interrupts ?? 0)) return '先打断一次蓄力';
  if (lane.shieldBlock < (target.shieldBlock ?? 0)) return '先用灯罩挡一次伤害';
  if (lane.drills < (target.drills ?? 0)) return '先让钩子钻穿一块岩石';
  return '';
}

function checkTrainingResult() {
  const miners = getOccupiedPlayers();
  for (const p of miners) {
    const spec = trainingSpec(p);
    const objective = spec.objective;
    const lane = encounter.training[p.slot];
    if (lane.done) continue;
    if (spec.steps) {
      let finished = false;
      while (trainingStepDone(p, lane)) {
        if (lane.step + 1 >= spec.steps.length) {
          finished = true;
          break;
        }
        startTrainingStep(p, lane, lane.step + 1);
      }
      if (!finished) {
        resupplyTrainingOres(p, lane);
        continue;
      }
    } else if (lane.kills < objective.kills || (objective.pedestal && !lane.pedestal) || tutorialChallengeMissing(p)) continue;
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

function rootMonster(m, seconds, p) {
  m.rootedUntil = Math.max(m.rootedUntil ?? 0, combatTime + seconds + (p?.mods.rootAdd ?? 0));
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
    { dmgMult: ((card?.dmgMult ?? 1) + (mods.burnDmgMult ?? 0)) * fxChapterScale(), fixedDecay: card?.fixedDecay || mods.burnFixedDecay, floor: mods.burnFloor });
  m.status.burn = next;
  m.burnDueAt += TUNING.burnTick;
  const dealt = damageMonster(m, dmg, p, null, { dot: true });
  if (dealt) addEffect({ kind: 'text', x: m.x + 12, y: m.y - m.r - 12, text: `灼 −${dealt}`, color: '#ffa14f' });
}

function gainCharge(p, value) {
  p.charge = Math.min(TUNING.chargeMax + (p.mods.chargeMaxAdd ?? 0), p.charge + value);
}

function zap(p, m, damage, from = p, volley = null) {
  addEffect({ kind: 'line', x1: from.x, y1: from.y, x2: m.x, y2: m.y, color: '#80e5ff' });
  damageMonster(m, damage * (puddleFor(m) ? World.MECHANISMS.puddle.chargeTaken : 1), p, volley, { zap: true });
}

function addFuse(m, p, stacks, volley = null, fired = new Set()) {
  if (!stacks || fired.has(m)) return;
  addStatus(m, 'fuse', stacks, TUNING.fuseMax);
  if (m.status.fuse < Math.max(1, TUNING.fuseMax - (p.mods.fuseNeedLess ?? 0))) return;
  fired.add(m);
  m.status.fuse = 0;
  const radius = TUNING.fuseRadius * (1 + (p.mods.fuseRadiusAdd ?? 0));
  const damage = Math.round(TUNING.fuseDmgByChapter[0] * fxChapterScale() * (1 + (p.mods.fuseDmgPct ?? 0)));
  const neighbors = nearbyMonsters(m, radius);
  addEffect({ kind: 'ring', x: m.x, y: m.y, r: radius, color: '#ff7949', life: 0.4, maxLife: 0.4 });
  playSound('tntBoom', p);
  damageMonster(m, damage, p, volley, { blast: true });
  for (const target of neighbors) damageMonster(target, damage * 0.6, p, volley, { blast: true });
  igniteWorldBarrels(m.x, m.y, radius, p);
  if (p.mods.chargeOnDetonate) gainCharge(p, p.mods.chargeOnDetonate);
  emitGear(p, 'detonate');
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
    if (m.variant) amount = eliteVariantTaken(m, amount, impact);
    if (m.wardUntil > combatTime) amount *= 1 - m.wardPct;
    if (m.worldVulnerableUntil > combatTime) amount *= World.MONSTERS[m.worldKind].attack.stunnedTaken;
    if (m.armorVsSmall && (impact.blast || impact.size === 'large')) {
      m.armorVsSmall = null;
      worldText(m.x, m.y, '破甲');
    }
  } else if (m.worldBoss) {
    amount *= World.Boss.damageMult(encounter.world.boss, impact);
    const armor = World.Boss.armorHit(encounter.world.boss, impact);
    if (armor) worldBossArmor(m, armor, p);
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
    if (required && lane.kills + 1 >= trainingKillGoal(trainee, lane)) {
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
    if (p.deckState) applyDeckEvents(p, Deck.onKill(p.deckState, { st: m.status, priceGoldMult: p.mods.priceGoldMult }));
    else if (m.status?.price) addBuildGold(p, m.status.price * TUNING.priceGoldPerStack * (1 + (p.mods.priceGoldMult ?? 0)));
    emitGear(p, 'kill', { ...monsterGearContext(m), blast: !!impact.blast });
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

function monsterGearContext(m) {
  return { targetKind: m.rank, burning: !!m.status?.burn, rooted: m.rootedUntil > combatTime };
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

  const target = { kind: m.rank, maxHp: m.maxHp, st, rooted: m.rootedUntil > combatTime,
    slowed: m.slowedUntil > combatTime, windup: m.state === 'windup' };
  const extra = { discharge, ccDmgTaken: p.deckState ? Deck.ccDmgTaken(p.deckState) : 0, bounceIdx: impact.bounceIdx,
    crackMaxAdd: p.mods.crackMaxAdd, priceMaxAdd: p.mods.priceMaxAdd, crackPerAdd: p.mods.crackPerAdd };
  const armor = prof.size === 'small' ? m.armorVsSmall ?? 1 : 1;
  const crit = !isTraining() && p.mods.critChance > 0 && gearChance(p, p.mods.critChance);
  const damage = V4.throwDamage({ ...prof, base: prof.base * scale * armor * (crit ? 2 : 1) }, target, extra);
  if (prof.interrupt || (m.worldKind === 'brute' && worldCanInterrupt(m, false, damage))) interruptMonster(p, m);
  st.crack = 0;
  const ccCrack = target.rooted || target.slowed ? prof.v4?.ccCrack ?? 0 : 0;
  addStatus(m, 'crack', prof.crack + ccCrack, TUNING.crackMax + (p.mods.crackMaxAdd ?? 0));
  addStatus(m, 'price', prof.price, TUNING.priceMax + (p.mods.priceMaxAdd ?? 0));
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
    if (prof.root) rootMonster(m, prof.root, p);
    if (prof.freeze) slowMonster(m, prof.freeze, 0.4);
    if (prof.knockback) knockMonsterBack(p, m, m.rank === 'boss' ? 8 : 36);
  }

  if (dealt) {
    const rarity = type.rarity.id;
    const strong = rarity === 'abyss' || dealt >= 70;
    addEffect({ kind: 'spark', x: m.x, y: m.y, r: m.r, color: type.color,
      count: strong ? 9 : 6, life: 0.24, maxLife: 0.24 });
    addEffect({ kind: 'text', x: m.x, y: m.y - m.r - 13, text: `${crit ? '暴击 ' : ''}${armor < 1 ? '铁甲 ' : ''}−${dealt}`,
      color: crit ? '#ff9a5c' : '#fff0a3', life: 0.5, maxLife: 0.5 });
    rallyRecover(p);
    if (!reducedMotion.matches) {
      hitStop = Math.max(hitStop, strong ? 0.066 : 0.038);
      shakeTime = 0.14;
      shakeStrength = strong ? 4 : 2;
    }
  }

  emitGear(p, 'hit', { ...monsterGearContext(m), bounce: (impact.bounceIdx ?? 0) > 0 });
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
      addStatus(other, 'crack', (crack ?? 0) + (prof.size === 'large' ? p.mods.crackSplash ?? 0 : 0), TUNING.crackMax + (p.mods.crackMaxAdd ?? 0));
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
  // 连环雷：弹射打中的敌人多挂引信
  addFuse(m, p, prof.fuse + ((impact.bounceIdx ?? 0) > 0 ? p.mods.bounceFuse ?? 0 : 0), volley);
}

function throwProfile(p, type, consumed = {}) {
  const ore = oreBuildInfo(type);
  const input = {
    consumed, powers: p.deckState?.powers, charMods: CHARACTERS[p.character].mods, ore,
    player: { shield: p.buildShield, gold: p.gold, combo: p.combo, oil: p.oil, maxOil: p.maxOil, summons: p.summons.length,
      reach: type.reach ?? 0, drilled: type.drilled ?? 0 },
  };
  const prof = isTraining() ? composeThrow({ ...input, items: p.equipment }) : V4.composeThrow({ ...input, rack: p.rack });
  if (ore.size === 'diamond') prof.base = type.size.damage;
  if (!isTraining()) prof.base *= oreChapterScale();
  return prof;
}

function projectile(p, type, prof, x, y, angle, volley, options = {}) {
  const speed = prof.giant ? 11 * 0.85 : 11;
  return {
    x, y, type, prof, volley, ownerSlot: p.slot,
    r: type.size.radius * (prof.giant ? 1.4 : 1),
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    hits: [], scale: 1, pierce: prof.pierce, bounce: prof.bounce, bounceIdx: 0, ...options,
  };
}

function secondaryProfile(prof) {
  return { ...prof, split: null, returnOre: false, echo: 0, twin: 0 };
}

function launchMine(p, type, second, angle, x, y, early = false, returned = false) {
  const ore = oreBuildInfo(type);
  emitGear(p, 'fling', ore);
  if (p.deckState) takeBoil(p);
  const consumed = p.deckState ? Deck.consumeThrow(p.deckState, ore) : {};
  applyDeckEvents(p, consumed.events);
  const prof = throwProfile(p, type, consumed);
  if (!prof.v4?.noCooldown) p.flingReadyAt = combatTime + flingCooldown(p);
  p.lastThrow = { burn: prof.burn, crack: prof.crack, fuse: prof.fuse, price: prof.price, charge: prof.charge, root: prof.root };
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
  const isMineral = ore.kind === 'ore' && type.value > 0;
  if (!returned && isMineral) encounter.minerStats[p.slot].coloredFlings++;
  const refund = !returned && isMineral ? refundThrow(p, throwValue(p, type, p.mods.goldRefund ?? 0)) : 0;
  const primary = projectile(p, type, prof, x, y, angle, volley, {
    scale, refund, canReturn: !returned && prof.returnOre, canMidas: !returned && isMineral && Boolean(p.mods.midas),
  });
  thrownOres.push(primary);
  if (second) {
    const paired = { ...throwProfile(p, second), returnOre: false };
    thrownOres.push(projectile(p, second, paired, x, y, angle + 0.12, volley, { variant: 'double' }));
  }
  const guaranteed = p.mods.every5Ghost && p.flings % 5 === 0;
  if (guaranteed || (prof.twin && gearChance(p, prof.twin))) {
    thrownOres.push(projectile(p, type, secondaryProfile(prof), x, y, angle - 0.14, volley,
      { scale: scale * (guaranteed ? p.mods.every5Ghost : 0.5), variant: 'ghost' }));
  }
  if (prof.echo && gearChance(p, Math.min(1, prof.echo))) {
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
        { bounced: t.bounced || t.bounceIdx > 0, bounceIdx: t.bounceIdx, door: hit.body.worldDoor, burn: Math.max(t.worldBurn ?? 0, t.type.worldBurn ?? 0), armor: Boolean(t.type.worldArmor) });
      if (t.type.worldBlast) {
        worldBlast(t.x, t.y, t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
        continue;
      }
      if (t.hits.length === 1) {
        if (t.prof.split) splitMine(t, p, m);
        if (t.canReturn && !t.prof.v4?.returnAfterBounce) {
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
        if (!next) {
          if (t.canReturn && t.prof.v4?.returnAfterBounce) thrownOres.push({ ...t, variant: 'return', canReturn: false });
          continue;
        }
        const angle = Math.atan2(next.y - t.y, next.x - t.x);
        t.vx = Math.cos(angle) * speed;
        t.vy = Math.sin(angle) * speed;
        t.bounce--;
        t.bounceIdx++;
        if (!t.prof.v4?.bounceNoDecay) t.scale *= 0.6;
        t.variant = 'bounce';
        addEffect({ kind: 'ring', x: t.x, y: t.y, r: 25, color: '#89ffe0' });
      }
    }
    if (room) worldWallBounce(t);
    if (t.x > -32 && t.x < W + 32 && t.y > -32 && t.y < H + 32) thrownOres.push(t);
    else if (t.canReturn && t.prof.v4?.returnAfterBounce && t.hits.length) {
      thrownOres.push({ ...t, variant: 'return', canReturn: false });
    } else if (t.type.worldBlast) {
      worldBlast(Math.max(0, Math.min(W, t.x)), Math.max(0, Math.min(H, t.y)),
        t.type.worldBlast.radius, t.type.worldBlast.units * t.scale, p, t.volley);
    }
  }
}

function gearReward(p, kind, n, rng = worldOrRandom(), spread = false, lean = null, exclude = []) {
  return V5.rollGear(p.rack, rng, { stage: tierStage(), kind, n, banished: p.rack.banished, luck: p.mods.luck, unlocked: p.unlocks, spread, lean, exclude });
}
// 开局前两次清场三选一：红、蓝、绿各一件（V5.rollGear 的 spread）
const SPREAD_OFFERS = 2;

// 天赋点：成长房、精英房 +1，Boss +2，营火「悟」+1
const TALENT_AWARD = { growth: 1, elite: 1, boss: 2 };
function awardTalentPoints(p, n, why = '') {
  if (!n || isTraining()) return;
  V5.awardTalent(p.rack, n);
  showBuildEffect(p, `天赋点 +${n}`, '#9fe0ff');
  if (why) chapter.notice += ` ${p.id} ${why}天赋点 +${n}。`;
  stateRevision++;
}

function spendTalent(p, color) {
  if (isTraining() || !p?.rack?.v5) return false;
  const res = V5.spendTalent(p.rack, color);
  if (!res.ok) return false;
  // 加点刚好点亮共鸣时 refreshGear 已经响过「凑齐」声，不再叠一声
  if (!refreshGear(p).length) playSound(res.pending || res.mastery ? 'setComplete' : 'equipPick', p, 'rare');
  if (res.mastery) showBuildEffect(p, `${V5.COLORS[color].name}精通`, V5.COLORS[color].color);
  stateRevision++;
  return true;
}

function pickKeystone(p, key) {
  if (isTraining() || !p?.rack?.v5) return false;
  if (!V5.pickKeystone(p.rack, key).ok) return false;
  if (!refreshGear(p).length) playSound('setComplete', p);
  showBuildEffect(p, V5.KS[key].name, V5.COLORS[V5.KS[key].color].color);
  stateRevision++;
  return true;
}

function rewardMultiplier(p, rng = worldOrRandom()) {
  if (!p.mods.rewardGamble) return 1;
  const odds = () => {
    const roll = rng();
    return roll < 0.10 ? 0 : roll >= 0.75 ? 2 : 1;
  };
  const first = odds();
  const result = p.mods.luckyRolls ? Math.max(first, odds()) : first;
  if (result !== 1) applyDeckEvents(p, [{ type: 'gamble', value: {
    best: result === 2, label: result === 2 ? '赌徒契约 · 双份奖励' : '赌徒契约 · 奖励落空',
  } }]);
  return result;
}

function makeClearRewards(type, players) {
  for (const p of players) {
    if (!isTraining()) awardTalentPoints(p, TALENT_AWARD[type] ?? 0);
    if (isTraining()) {
      const kind = trainingSpec(p).reward.cardReward;
      if (!kind) continue;
      const cards = rollCardReward(p.character, Math.random, { kind, luck: p.mods.luck, owned: p.deck });
      if (cards.length) chapter.personalRewards[p.slot] = { cards, items: [], canSkip: true };
    } else if (type === 'boss') {
      const rounds = rewardMultiplier(p);
      const items = rounds ? gearReward(p, 'boss', rounds * 2) : [];
      if (items.length) chapter.personalRewards[p.slot] = { cards: [], items: items.slice(0, 2), nextItems: items.slice(2), canSkip: false };
      else if (!rounds) chapter.notice += ` ${p.id} 的赌徒契约落空。`;
    } else if (type === 'growth' || type === 'elite') {
      const offers = p.rack.gearOffers ?? 0;
      // 路线图上标的颜色倾向（chapter.current.lean）：三选一里前两件是这个颜色
      const kind = type === 'elite' ? 'elite' : 'normal';
      const spread = offers < SPREAD_OFFERS;
      const lean = chapter.current?.lean ?? null;
      const items = gearReward(p, kind, 3, undefined, spread, lean);
      p.rack.gearOffers = offers + 1;
      if (items.length) chapter.personalRewards[p.slot] = { cards: [], items, canSkip: true, roll: { kind, spread, lean } };
    }
  }
}

function getPendingReward() {
  if (online) return chapter.clearReward;
  return chapter.personalRewards[chapter.rewardRecipient] ?? Object.values(chapter.personalRewards)[0];
}

// 三选一重摇：每人每章第一次免费，之后 10 / 20 / 30 / 40 金（× 章节倍率），守卫遗物不能摇
const REROLL_GOLD_STEP = 10;
function rerollUsed(p) {
  const used = p.rack?.rewardRerolls;
  return used?.stage === legKey() ? used.n : 0;
}
// 每章第一次重摇免费；徽章「幸运绳结」在这一章多送几次免费的（rack.bonusRerolls）
function rerollPrice(p) {
  const bonus = p.rack?.bonusRerolls?.stage === legKey() ? p.rack.bonusRerolls.n : 0;
  return stageGold(REROLL_GOLD_STEP * Math.min(4, Math.max(0, rerollUsed(p) - bonus)));
}
function rerollOffer(p) {
  const offer = chapter.personalRewards[p.slot];
  if (isTraining() || !offer?.roll || !offer.canSkip || !offer.items.length) return null;
  const price = rerollPrice(p);
  return { price, free: price === 0, afford: p.gold >= price };
}

function rerollReward(p) {
  const offer = chapter.personalRewards[p.slot];
  const view = rerollOffer(p);
  if (!['report', 'won'].includes(chapter.phase) || !view?.afford) return false;
  const { kind, spread, lean } = offer.roll;
  // 这三件不会再出现；池子太小抽不满就不换
  const items = gearReward(p, kind, offer.items.length, undefined, spread, lean, offer.items);
  if (items.length < offer.items.length) return false;
  p.gold -= view.price;
  p.rack.rewardRerolls = { stage: legKey(), n: rerollUsed(p) + 1 };
  offer.items = items;
  offer.rerolls = (offer.rerolls ?? 0) + 1;
  chapter.rewardReceipt = { slot: p.slot, kind: 'reroll', gold: view.price };
  chapter.notice += ` ${p.id} ${view.free ? '免费' : '花 ' + view.price + ' 金'}重摇了一次。`;
  playSound('gearRoll', p, 'passive');
  stateRevision++;
  renderChapter(false);
  return true;
}

function claimReward(p, id) {
  const offer = chapter.personalRewards[p.slot];
  if (!['report', 'won'].includes(chapter.phase) || !offer) return;
  if (id === 'reroll') return rerollReward(p);
  if (id === 'skip' && offer.canSkip) {
    const gold = stageGold(TUNING.cardRewardSkipGold);
    p.gold += gold;
    chapter.rewardReceipt = { slot: p.slot, kind: 'skip', gold };
    chapter.notice += ` ${p.id} 放弃奖励，获得 ${gold} 金。`;
  } else if (offer.items.includes(id)) {
    chapter.notice += ` ${p.id} 获得${gearName(id)}${giveItem(p, id)}。`;
    chapter.rewardReceipt = { slot: p.slot, kind: 'item', id };
    if (offer.nextItems?.length) {
      offer.items = offer.nextItems;
      offer.nextItems = [];
      renderChapter(false);
      return;
    }
  } else if (offer.cards.includes(id)) {
    p.deck.push({ id, up: false });
    chapter.rewardReceipt = { slot: p.slot, kind: 'card', id, count: p.deck.length };
    playSound('equipPick', p, CARDS[id].rarity);
    chapter.notice += ` ${p.id} 把「${CARDS[id].name}」加入牌组。`;
  } else return;
  delete chapter.personalRewards[p.slot];
  renderChapter(false);
}

function rewardHelpLines(displayItems, sharedScreen, canSkip) {
  const changeSeat = sharedScreen ? '同屏多人先用 Tab 或左上角头像切到自己。' : '';
  if (displayItems) {
    return [
      ['被动', '拿到就穿上：钩头、钩索、手套、矿灯、背包各 1 件，护符 2 件。同部位会换下旧的并折价卖掉；同一件再拿到变金色（数值 ×1.5）。'],
      ['关键词', '同关键词 2 / 4 / 6 件触发共鸣，关键天赋也算；两个关键词都到 2 件会触发联动。'],
      ['主动', '拿到就进牌组，下场开始抽取。按 1 / 2 或点格出牌；按 R 选择格子重掷。'],
      ['领取', (canSkip ? `选一件装备，或放弃换 ${stageGold(TUNING.cardRewardSkipGold)} 金。` : '选一件守卫遗物。') + changeSeat],
      ...(canSkip ? [['重摇', `按 R 换一组新的三件，刚才那三件不会再出。每人每章第一次免费，之后 ${stageGold(REROLL_GOLD_STEP)} / ${stageGold(REROLL_GOLD_STEP * 2)} / ${stageGold(REROLL_GOLD_STEP * 3)} 金……`]] : []),
    ];
  }
  return [
    ['选牌', '选一张新牌加入牌组，下次正式作业开始后可以抽到。' + changeSeat],
    ['使用', '攻击牌装填下一甩。技能牌打出即生效。能力牌整场有效。'],
  ];
}

function openShop() {
  // 井深 3 起商店整体涨价（删牌、重洗天赋一起涨）
  const markup = deepMod('shop');
  const marked = price => markup === 1 ? price : Math.round(price * markup);
  chapter.shop = getOccupiedPlayers().map(p => {
    const shop = V5.rollShop(p.rack, tierStage(), V4.makeRng(World.hashSeed(chapter.runSeed, legKey(), chapter.current.id, p.slot, 'shop')), {
      luck: p.mods.luck, removed: p.removedCards, mods: p.mods, unlocked: p.unlocks,
    });
    // 事件里给行商付过定金：这一家这个人的装备便宜几成（用掉就没了）
    const off = p.rack.shopOff ?? 0;
    p.rack.shopOff = 0;
    // 徽章「空背篓」：这一家删牌免费（用掉就没了）
    const freeRemove = Boolean(p.rack.freeRemove);
    p.rack.freeRemove = false;
    const gear = shop.gear.map(offer => ({ ...offer, price: off ? Math.round(marked(offer.price) * (1 - off / 100)) : marked(offer.price) }));
    // 上一家留的货：摆在最后一格，价格照留的时候（货架上本来就有同一件就按便宜的那个价）
    const hold = p.rack.shopHold;
    if (hold && V4.GEAR[hold.id]) {
      const same = gear.find(offer => offer.id === hold.id);
      if (same) Object.assign(same, { held: true, price: Math.min(same.price, hold.price) });
      else gear.push({ id: hold.id, kind: V4.GEAR[hold.id].kind, price: hold.price, sale: false, held: true });
    }
    p.rack.shopHold = null;
    return {
    ...shop,
    gear,
    ...(off ? { deposit: off } : {}),
    ...(freeRemove ? { freeRemove } : {}),
    remove: freeRemove ? 0 : marked(removeCardPrice(p.removedCards, V4.equipped(p.rack))),
    respec: marked(V5.respecPrice(tierStage())),
    respecUsed: false,
    recipientSlot: p.slot,
    removeUsed: false,
    };
  });
  chapter.shopRecipient = 0;
}

function isPersonalShopAction(id) {
  return chapter.phase === 'room' && chapter.current?.type === 'shop' &&
    (id === 'repay-debt' || id === 'respec-talent' || /^(buy-gear|hold-gear|remove)-\d+$/.test(id));
}

// 留货：每人留一件到下一家商店，价格不变、不花钱；再留别的就换掉，再点一次同一件就不留了
function canHoldOffer(p, offer) {
  return Boolean(offer && !offer.sold && !(V4.GEAR[offer.id]?.kind === 'A' && p.rack.owned.includes(offer.id)));
}
function isHeldOffer(p, offer) {
  const hold = p.rack?.shopHold;
  return Boolean(offer && hold && hold.id === offer.id && hold.price === offer.price);
}

function deckCardName(card) {
  return CARDS[card.id].name + (card.up ? '+' : '');
}

// 诅咒说明后面那半句：再打几场洗净成什么；井深的写洗不掉
function curseWashNote(p, entry) {
  if (CARDS[entry?.id]?.type !== 'curse') return '';
  if (entry.deep) return ' 井深诅咒，洗不掉。';
  const left = washLeft(entry);
  return left == null ? '' : ` 带着再打 ${left} 场洗净成「${CARDS[CURSE_WASH[entry.id]].name}」。`;
}

// 这一间房的洗净记一个键，木牌每个键只弹一次（联机的客户端看 chapter.washed 也能弹）
function washKey() {
  return `${chapter.startedAt ?? 0}:${chapter.loop ?? 0}:${chapter.stage}:${chapter.history.length}:${chapter.current?.id ?? ''}`;
}

// 打完一场战斗（教程、长明灯室不算）：每人牌组里的诅咒各记一场，满了换成祝福
function washAfterCombat(players) {
  const list = [];
  for (const p of players) for (const { from, to } of washCurses(p.deck)) list.push({ slot: p.slot, from, to });
  if (!list.length) { chapter.washed = null; return; }
  chapter.washed = { key: washKey(), list };
  const many = players.length > 1;
  chapter.notice += ' ' + list.map(({ slot, from, to }) =>
    `${many ? (slots[slot]?.player?.id ?? '') + ' 的' : ''}「${CARDS[from].name}」洗净成「${CARDS[to].name}」`).join('，') + '。';
}

let shownWash = null;
function noticeWashed() {
  const washed = chapter.washed;
  if (!washed?.list?.length || washed.key === shownWash || typeof pushUnlockToast !== 'function') return;
  shownWash = washed.key;
  const mine = online ? washed.list.filter(w => w.slot === online.slot) : washed.list;
  if (!mine.length) return;
  const many = !online && currentPlayerCount > 1;
  playSound('cardOmen', null, 'wash');
  pushUnlockToast(mine.map(({ slot, from, to }) => `<section><b class="unlock-toast-head">${many ? `${slots[slot]?.player?.id ?? ''} · ` : ''}诅咒洗净 · ${CARDS[from].name} → ${CARDS[to].name}</b>
      <small>带着打完 ${WASH_NEED} 场战斗</small><span class="unlock-toast-text">${CARDS[to].text}</span></section>`).join(''),
    '牌组（C）里能看 · 点一下收起', null);
}

function canRemoveCard(p, card) {
  return !isPlayableCard(card) || p.deck.some(other => other !== card && isPlayableCard(other));
}

function talentSpent(p) {
  const t = p.rack?.talent;
  return t ? t.red + t.blue + t.green : 0;
}

function shopCredit(p) {
  return Math.max(0, (p.mods.creditLimit ?? 0) - p.rack.debt);
}

function shopAction(p, id) {
  if (!isPersonalShopAction(id)) return;
  const shop = chapter.shop[p.slot];
  const index = Number(id.slice(id.lastIndexOf('-') + 1));
  if (id === 'repay-debt') {
    const payment = Math.min(p.gold, p.rack.debt);
    if (!payment) return;
    p.gold -= payment;
    p.rack.debt -= payment;
    playSound('gearDebt', p, p.rack.debt);
    chapter.notice = `${p.id} 偿还 ${payment} 金 · 余债 ${p.rack.debt}。`;
  } else if (id === 'respec-talent') {
    // 重洗天赋：每间商店每人一次，加过的点全退回待分、关键天赋重选
    if (shop.respecUsed || !talentSpent(p) || !spendTeamOre(shop.respec)) return;
    const { refunded } = V5.respecTalent(p.rack);
    shop.respecUsed = true;
    refreshGear(p);
    playSound('equipPick', p, 'rare');
    chapter.notice = `${p.id} 重洗天赋，退回 ${refunded} 点，花费 ${shop.respec} 金。去「装备 · 天赋」重新分配。`;
  } else if (id.startsWith('remove-')) {
    const card = p.deck[index];
    if (shop.removeUsed || !card || !canRemoveCard(p, card) || !spendTeamOre(shop.remove)) return;
    p.deck.splice(index, 1);
    if (card.gear) {
      p.equipment = p.equipment.filter(gear => gear !== card.gear);
      p.rack.owned = p.rack.owned.filter(gear => gear !== card.gear);
    }
    p.removedCards++;
    shop.removeUsed = true;
    chapter.notice = `${p.id} 已删去「${deckCardName(card)}」${shop.remove ? `，花费 ${shop.remove} 金` : '（空背篓，免费）'}。`;
  } else if (id.startsWith('hold-')) {
    const offer = shop.gear[index];
    if (!canHoldOffer(p, offer)) return;
    if (isHeldOffer(p, offer)) {
      p.rack.shopHold = null;
      chapter.notice = `${p.id} 不留「${gearName(offer.id)}」了。`;
    } else {
      p.rack.shopHold = { id: offer.id, price: offer.price };
      playSound('uiConfirm', p);
      chapter.notice = `${p.id} 留下「${gearName(offer.id)}」· 下一家 ${offer.price} 金`;
    }
  } else {
    const offer = shop.gear[index];
    if (!offer || offer.sold || (V4.GEAR[offer.id]?.kind === 'A' && p.rack.owned.includes(offer.id))) return;
    const cash = Math.min(offer.price, getTeamGold());
    const debt = offer.price - cash;
    if (debt > shopCredit(p) || !spendTeamOre(cash)) return;
    p.rack.debt += debt;
    if (debt) playSound('gearDebt', p, p.rack.debt);
    if (isHeldOffer(p, offer)) p.rack.shopHold = null;
    offer.sold = true;
    const change = giveItem(p, offer.id);
    shop.remove = shop.freeRemove ? 0 : removeCardPrice(p.removedCards, V4.equipped(p.rack));
    chapter.notice = `${p.id} 买下${gearName(offer.id)}${change}，花费 ${offer.price} 金${debt ? `（记债 ${debt}）` : ''}。`;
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
  if (id === 'study') {
    for (const p of getOccupiedPlayers()) awardTalentPoints(p, 1);
    completeNode('队伍在营火旁悟出心得：每人天赋点 +1。');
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

// 事件「回炉」：删一张起手牌（先删没升级的强甩，再灯罩……）；牌组里至少留 4 张不是诅咒的牌
const EVENT_TRIM_KEEP = 4;
function eventTrimIndex(p) {
  if (p.deck.filter(isPlayableCard).length <= EVENT_TRIM_KEEP) return -1;
  let best = -1;
  p.deck.forEach((card, index) => {
    if (card.gear || CARDS[card.id].arch !== 'basic') return;
    const rank = (card.up ? 2 : 0) + (card.id === 'strike' ? 0 : 1);
    if (best === -1) { best = index; return; }
    const old = p.deck[best];
    if (rank < (old.up ? 2 : 0) + (old.id === 'strike' ? 0 : 1)) best = index;
  });
  return best;
}
// 事件「照着打一把」：复制牌组里最好的一张（稀有 > 罕见 > 普通 > 角色起手牌，升过级的优先）
const EVENT_DUPE_RANK = { rare: 4, uncommon: 3, common: 2, starter: 1 };
function eventDupeIndex(p) {
  let best = -1, bestRank = 0;
  p.deck.forEach((card, index) => {
    const data = CARDS[card.id];
    if (card.gear || !isPlayableCard(card) || data.arch === 'basic') return;
    const rank = (EVENT_DUPE_RANK[data.rarity] ?? 0) * 2 + (card.up ? 1 : 0);
    if (rank > bestRank) { best = index; bestRank = rank; }
  });
  return best;
}

function eventPlayerContext(p) {
  return {
    slot: p.slot, name: p.id, oil: p.oil, maxOil: p.maxOil, gold: p.gold, downed: p.downed,
    debt: p.rack.debt, soul: helperCap(p) > 0,
    trimmable: Number(eventTrimIndex(p) !== -1), dupable: eventDupeIndex(p) !== -1,
    curses: p.deck.filter(card => CARDS[card.id].type === 'curse').length,
    washable: p.deck.filter(card => washLeft(card) != null).length,
    upgradable: p.deck.filter(card => !card.up && CARDS[card.id].up).length,
    passives: V5.equipBases(p.rack).map(id => V4.GEAR[id]).filter(gear => gear?.kind === 'P')
      .map(({ id, tier, name }) => ({ id, tier, name })),
  };
}

function openEventRoom() {
  chapter.event = {
    id: chapter.current.eventId,
    picks: Object.fromEntries(getOccupiedPlayers().map(p => [p.slot,
      connectedSeats && !connectedSeats.has(p.slot) ? 'leave' : null])),
  };
}

function isEventAction(id) {
  return chapter.phase === 'room' && chapter.event && typeof id === 'string' && id.startsWith('event-');
}

function eventAction(p, id) {
  if (!isEventAction(id) || chapter.event.picks[p.slot] !== null) return;
  const option = MineEvents.options(chapter.event.id, eventPlayerContext(p), tierStage())
    .find(option => id === 'event-' + option.id);
  if (!option?.enabled) return;
  chapter.event.picks[p.slot] = option.id;
  playSound('eventRoom', p, 'pick');
  settleEventIfReady();
}

function eventPlayerDisconnected(slot) {
  if (chapter.event?.picks[slot] !== null) return;
  chapter.event.picks[slot] = 'leave';
  settleEventIfReady();
}

function eventRng(p, purpose) {
  return V4.makeRng(World.hashSeed(chapter.runSeed, legKey(), chapter.current?.id ?? 'start', p.slot, purpose));
}

function removeEventPassive(p, id) {
  p.equipment = p.equipment.filter(gear => gear !== id);
  V5.unequip(p.rack, id);
  if (p.deckState) p.deckState.items = V4.equipped(p.rack);
  refreshGear(p);
}

const eventAdapter = {
  oilOf: p => p.oil,
  gold(p, { n }) { p.gold += n; },
  oil(p, { n }) {
    if (!p.downed) p.oil = Math.max(1, Math.min(p.maxOil, p.oil + n));
  },
  maxOil(p, { n }) {
    p.permanentOil += n;
    refreshStats(p);
    p.oil = Math.min(p.oil, p.maxOil);
  },
  debt(p, { n }) {
    p.rack.debt += n;
    playSound('gearDebt', p, p.rack.debt);
  },
  gear(p, { kind }) {
    const items = gearReward(p, kind, 3, eventRng(p, 'event-gear'));
    if (!items.length) return;
    const offer = chapter.personalRewards[p.slot];
    if (offer) offer.nextItems = [...(offer.nextItems ?? []), ...items];
    else chapter.personalRewards[p.slot] = { cards: [], items, canSkip: true, roll: { kind, spread: false, lean: null } };
  },
  upgrade(p, { n }) {
    const choices = p.deck.flatMap((card, index) => !card.up && CARDS[card.id].up ? [index] : []);
    const rng = eventRng(p, 'event-upgrade');
    while (n-- > 0 && choices.length) {
      const [index] = choices.splice(Math.floor(rng() * choices.length), 1);
      upgradeCard(p.deck, index);
    }
  },
  curse(p, { id }) { addCurse(p.deck, id); },
  cleanse(p) {
    const index = p.deck.findIndex(card => CARDS[card.id].type === 'curse');
    if (index !== -1) p.deck.splice(index, 1);
  },
  // 加一张祝福：写了 id 就是那张，没写按种子随机一张
  bless(p, { id }) {
    const pool = MinerBuildV3.BLESS_IDS;
    const pick = id && CARDS[id]?.type === 'bless' ? id : pool[Math.floor(eventRng(p, 'event-bless')() * pool.length)];
    p.deck.push({ id: pick, up: false });
    chapter.notice += ` ${p.id} 得到祝福「${CARDS[pick].name}」。`;
  },
  // 洗净：把最接近洗净的一张诅咒（井深的除外）立刻换成对应的祝福；只剩井深诅咒就去掉一张
  wash(p) {
    let best = -1;
    p.deck.forEach((card, index) => {
      if (washLeft(card) == null) return;
      if (best === -1 || washLeft(card) < washLeft(p.deck[best])) best = index;
    });
    if (best === -1) {
      // 只剩井深诅咒（洗不掉）：退一步，照旧去掉一张
      const index = p.deck.findIndex(card => CARDS[card.id].type === 'curse');
      if (index === -1) return;
      chapter.notice += ` ${p.id} 去掉了「${CARDS[p.deck[index].id].name}」。`;
      p.deck.splice(index, 1);
      return;
    }
    const from = p.deck[best].id;
    p.deck[best] = { id: CURSE_WASH[from], up: false };
    chapter.notice += ` ${p.id} 的「${CARDS[from].name}」洗净成「${CARDS[CURSE_WASH[from]].name}」。`;
    const key = washKey();
    if (chapter.washed?.key !== key) chapter.washed = { key, list: [] };
    chapter.washed.list.push({ slot: p.slot, from, to: CURSE_WASH[from] });
  },
  removeGear(p, { id }) { removeEventPassive(p, id); },
  supply(p, { id }) { chapter.supplies[id] = (chapter.supplies[id] ?? 0) + 1; },
  timeBonus(p, { n }) { chapter.nextTimeBonus += n; },
  extraTnt(p, { n }) { chapter.nextExtraTnt += n; },
  freeOil() { chapter.nextRoomOilFree = true; },
  summon(p, { kind }) { (chapter.nextSummons[p.slot] ??= []).push(kind); },
  trim(p) {
    const index = eventTrimIndex(p);
    if (index === -1) return;
    const [card] = p.deck.splice(index, 1);
    chapter.notice += ` ${p.id} 删去「${deckCardName(card)}」。`;
  },
  dupe(p) {
    const index = eventDupeIndex(p);
    if (index === -1) return;
    const card = p.deck[index];
    p.deck.push({ id: card.id, up: Boolean(card.up) });
    chapter.notice += ` ${p.id} 多了一张「${deckCardName(card)}」。`;
  },
  goldOre(p, { n }) { chapter.nextExtraGold = (chapter.nextExtraGold ?? 0) + n; },
  peek() { peekMysteries(); },
  bossWeak(p, { n }) {
    const weak = chapter.bossWeak?.stage === legKey() ? chapter.bossWeak.pct : 0;
    chapter.bossWeak = { stage: legKey(), pct: Math.min(MineEvents.BOSS_WEAK_MAX, weak + n) };
  },
  shopOff(p, { n }) { p.rack.shopOff = Math.max(p.rack.shopOff ?? 0, n); },
};

// 「跟着它走」：本章路线上还没进过的「?」现在就定下来是什么（按顺序算，进门时照这个来），地图上显出原形
function peekMysteries() {
  const seen = [...chapter.seenEvents];
  const done = new Set(chapter.history.filter(inLeg).map(entry => entry.id));
  for (const node of chapter.route.filter(n => n.type === 'mystery' && !done.has(n.id)).sort((a, b) => a.depth - b.depth)) {
    node.peeked ??= MineEvents.reveal(node, { ...chapter, runSeed: routeSeed(), seenEvents: seen });
    if (node.peeked.eventId) seen.push(node.peeked.eventId);
  }
}

function settleEventIfReady() {
  const event = chapter.event;
  if (Object.values(event.picks).some(pick => pick === null)) {
    renderChapter(false);
    return;
  }
  const players = getOccupiedPlayers();
  const result = MineEvents.settle(event.id, event.picks, {
    runSeed: routeSeed(), stage: tierStage(), nodeId: chapter.current.id,
    players: players.map(eventPlayerContext),
  });
  chapter.event = null;
  if (result.coop?.count) playSound('eventRoom', null, result.coop.success ? 'coopWin' : 'coopFail');
  completeNode(result.notice);
  const shared = {};
  for (const p of players) MineEvents.applyOps(result.players[p.slot].ops, eventAdapter, p, shared);
  renderChapter(false);
}

function setupReliquary() {
  const rng = V4.makeRng(World.hashSeed(chapter.runSeed, legKey(), chapter.current.id, 'pedestals'));
  encounter.pedestals = {};
  for (const p of getAliveOccupiedPlayers()) {
    const n = rewardMultiplier(p, rng);
    const [id, ...remaining] = n ? gearReward(p, 'treasure', n, rng) : [];
    encounter.pedestals[p.slot] = { id, remaining, done: false };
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
    const display = ores.find(ore => ore.pedestal === pedestal.id && ore.ownerSlot === p.slot);
    if (display) {
      if (p.hook?.carrying?.data === display) p.hook = null;
      display.alive = false;
    }
  } else if (pedestal.remaining.length) {
    chapter.notice += ' ' + notice;
    pedestal.id = pedestal.remaining.shift();
    placePedestal(p, pedestal.id);
    stateRevision++;
    return;
  }
  pedestal.done = true;
  chapter.notice += ' ' + notice;
  if (Object.values(encounter.pedestals).every(pedestal => pedestal.done)) completeNode(chapter.notice.trim());
  else stateRevision++;
}

function resonanceBadges(p) {
  const lv = ['I', 'II', 'III'];
  const res = Object.entries(p.resonance ?? {}).map(([id, level]) => {
    const kw = V5.KEYWORDS[id];
    if (!kw) return '';
    const color = V5.COLORS[kw.color].color;
    const lines = (V5.RES[id] ?? []).slice(0, level).map(r => r[1]).join('；');
    return `<span class="gear-resonance" style="--family-color:${color}" title="${kw.name}共鸣：${lines}">${kw.name} ${lv[level - 1] ?? level}</span>`;
  });
  const duos = p.rack?.v5 ? V5.activeDuos(p.rack).map(key => `<span class="gear-resonance" style="--family-color:#ffd36a" title="${V5.DUOS[key].text}">${V5.DUOS[key].name}</span>`) : [];
  return [...res, ...duos].join('');
}

// 读数里的一行小状态：天赋待分、沸血、欠债，挤在同一行里换行，不把装备条顶出去（共鸣标在装备块角上）
function gearStatus(p) {
  const inner = `${v5Readout(p)}${p.rack.debt ? `<b class="gear-debt">债 ${p.rack.debt}</b>` : ''}`;
  return inner ? `<span class="gear-status">${inner}</span>` : '';
}

// 战斗里的装备条：7 个部位都摆出来（电脑版是图标格，空部位是灰影；手机只列穿着的），点一下打开「装备 · 天赋」
// 部位字用不撞的单字：钩头「头」、钩索「索」（以前两个都叫「钩」）
const RACK_SLOT_MARK = { head: '头', rope: '索', glove: '手', lamp: '灯', pack: '包', charm1: '符', charm2: '符' };
function v5RackChips(p, rolling) {
  const icon = key => globalThis.MinerGameUI?.gearIcon?.(key) ?? '';
  return V5.SLOTS.map(slot => {
    const id = p.rack.equip[slot];
    const slotName = V5.SLOT_NAME[slot];
    if (!id) {
      const hint = `${slotName} · 空着 · 拿到${slotName}装备会自动穿上`;
      return `<button type="button" class="miner-hand-card gear-passive gear-empty" data-miner-slot="${p.slot}" data-gear-open="${p.slot}"
        aria-disabled="${rolling}" aria-label="${hint}">${icon(`slot:${slot.replace(/\d$/, '')}`)}<span class="gear-tier">${RACK_SLOT_MARK[slot]}</span>
        <span class="ui5-card-info" aria-hidden="true">${hint}</span></button>`;
    }
    const view = V5.describeVariant(p.rack, id);
    const tier = V4.TIER_NAME[view.tier] ?? '';
    const bonus = view.bonusPct ? ` · 天赋加成 +${view.bonusPct}%` : '';
    const level = p.resonance?.[view.keyword] ?? 0;
    const res = level ? ` · ${view.keywordName}共鸣 ${'ⅠⅡⅢ'[level - 1]}` : '';
    const hint = `${slotName} · ${view.name}${view.golden ? '（金色 ×1.5）' : ''} · ${view.keywordName || '无色'}${res}${bonus} · ${view.text}`;
    // 悬停说明分三行：名字、部位和加成、效果（以前一整串挤在一起，换行会把「天赋」拆开）
    const tags = [slotName, view.keywordName || '无色', level ? `共鸣${'ⅠⅡⅢ'[level - 1]}` : '', view.golden ? '金色 ×1.5' : '', view.bonusPct ? `天赋 +${view.bonusPct}%` : ''].filter(Boolean).map(t => `<i>${t}</i>`).join(' · ');
    const info = `<b>${view.name}${view.golden ? ' ★' : ''}</b><small>${tags}</small><span>${view.text}</span>`;
    return `<button type="button" class="miner-hand-card gear-passive${view.golden ? ' is-golden' : ''}" data-miner-slot="${p.slot}"
      data-gear-open="${p.slot}" data-gear-id="${id}" data-tier="${tier[0] ?? ''}" style="--faction-color:${view.colorHex}"
      aria-disabled="${rolling}" aria-label="${hint}">${icon(id)}
      <span class="gear-tier">${RACK_SLOT_MARK[slot]}</span><b>${view.name}${view.golden ? '★' : ''}</b>${level ? `<span class="gear-res" data-lv="${level}" aria-hidden="true">${'ⅠⅡⅢ'[level - 1]}</span>` : ''}
      <span class="ui5-card-info gear-info" aria-hidden="true">${info}</span></button>`;
  }).join('');
}

// 读数栏：没分的天赋点、沸血进度
function v5Readout(p) {
  if (!p.rack?.v5) return '';
  const t = p.rack.talent;
  const todo = t.unspent + t.pending.length;
  const talent = todo ? `<button type="button" class="ui5-btn gear-talent" data-gear-open="${p.slot}" title="打开装备 · 天赋（V）">${t.unspent ? `天赋+${t.unspent}` : '选天赋'}</button>` : '';
  const boil = V5.hasKeyword(p.rack, 'blood') ? `<b class="gear-boil${p.rack.boilReady ? ' is-ready' : ''}" title="每付 1 灯油攒 1 点，攒满后下一甩爆发">沸血${p.rack.boilReady ? '满' : `${Math.floor(p.rack.boil)}/${V5.boilNeed(p.mods)}`}</b>` : '';
  return talent + boil;
}

function trainingStepGoal(p, lane, step) {
  const counts = Object.entries(step.need).map(([key, value]) => {
    const label = { reels: '拉回', bag: '矿袋', reelFlings: '途中甩', interrupts: '打断', oreBlocks: '挡弹', kills: '击败' }[key];
    return `${label} ${Math.min(value, trainingStepCount(p, lane, key))}/${value}`;
  });
  return `第 ${lane.step + 1}/${trainingSpec(p).steps.length} 步 · ${step.goal} · ${counts.join(' · ')}`;
}

// 新亮起的联动弹一块木牌。每个坑位按「这一局」记一份：第一次看到只记下不弹，继续上一局也不会把旧联动再弹一遍
const seenDuos = {};
function noticeNewDuos(miners) {
  if (isTraining() || typeof pushUnlockToast !== 'function') return;
  const fresh = [];
  for (const p of miners) {
    if (!p.rack?.v5) continue;
    const lit = V5.activeDuos(p.rack);
    const run = `${chapter.startedAt ?? 0}:${p.character}`;
    const seen = seenDuos[p.slot];
    seenDuos[p.slot] = { run, lit };
    if (!seen || seen.run !== run) continue;
    for (const k of lit) if (!seen.lit.includes(k)) fresh.push([p, k]);
  }
  if (!fresh.length) return;
  const many = miners.length > 1;
  pushUnlockToast(fresh.map(([p, k]) => {
    const duo = V5.DUOS[k];
    return `<section><b class="unlock-toast-head">${many ? `${p.id} · ` : ''}联动亮了 · ${duo.name}</b>
      <small>${duo.keys.map(kw => V5.KEYWORDS[kw].name).join(' + ')} 各 2 件</small><span class="unlock-toast-text">${duo.text}</span></section>`;
  }).join(''), '装备栏「共鸣」里能看 · 点一下收起');
}

function renderBuildHUD() {
  const dock = document.getElementById('buildDock');
  const miners = online ? [slots[online.slot]?.player].filter(Boolean) : getOccupiedPlayers();
  noticeNewDuos(miners);
  const localCrew = !online && currentPlayerCount > 1;
  // 底栏按同屏人数换排法（电脑版外框 desktop-frame.css 用 body[data-crew]），联机只显示自己 = 1
  const crew = String(Math.max(1, miners.length));
  if (document.body.dataset.crew !== crew) document.body.dataset.crew = crew;
  const lanes = encounter.training ? miners.map(p => {
    const spec = trainingSpec(p);
    const lane = encounter.training[p.slot];
    const objective = spec.objective;
    const step = trainingStep(p, lane);
    const goal = step ? trainingStepGoal(p, lane, step) : [
      `击败 ${lane.kills}/${objective.kills}`,
      objective.interrupts && `打断 ${Math.min(lane.interrupts, objective.interrupts)}/${objective.interrupts}`,
      objective.shieldBlock && `灯罩挡伤 ${Math.min(lane.shieldBlock, objective.shieldBlock)}/${objective.shieldBlock}`,
      objective.drills && `钻穿岩石 ${Math.min(lane.drills, objective.drills)}/${objective.drills}`,
      objective.pedestal && (lane.pedestal ? '已取道具' : '钩取展台'),
    ].filter(Boolean).join(' · ');
    const hint = controlText(p, lane.hint).replace(/^(每)?收回一块矿 \+1 矿能[^。]*。/, '收回矿石点亮矿能灯。')
      .replace('按 1/2/3 或点卡牌打出。',
        localCrew ? `${BUILD_KEY_LABELS[p.slot]} 短按打首牌，长按轮转，也可点牌。` : '按 1/2/3 或点卡牌打出。');
    return `<div class="tutorial-lane" ${lane.done ? 'data-done' : ''} style="--miner-accent:${p.color}">
      <div><strong>${p.id} · ${spec.name} ·</strong>${lane.done ? '已完成 · 等待队友' : goal}</div>
      ${lane.done ? '' : `<div class="ui5-tutorial-hint"><img class="guide-mini" src="miner-pixel-v2/guide/tongshao-mini.png" alt="铜哨">${hint}</div>`}
    </div>`;
  }).join('') : '';

  const relics = encounter.pedestals ? miners.map(p => {
    const pedestal = encounter.pedestals[p.slot];
    if (!pedestal) return '';
    const summary = pedestal.done ? '已完成 · 等待队友'
      : pedestal.id ? `把展台上的「${gearName(pedestal.id)}」钩回来。` : '展台空了，可以换取金币。';
    return `<div class="tutorial-lane" style="--miner-accent:${p.color}">
      <strong>${p.id}</strong>${summary}
      ${pedestal.done ? '' : `<div class="ui5-reliquary-choice">${pedestal.id ? `<img src="${MinerGameUI.itemView(pedestal.id).artUrl}" alt="">` : ''}<button type="button" class="ui5-btn reliquary-skip" data-skip-pedestal="${p.slot}">放弃展台 · +${stageGold(TUNING.itemSkipGold)} 金</button></div>`}
    </div>`;
  }).join('') : '';

  const rackVisible = !isTraining() && !encounter.pedestals;
  if (rollSeat != null && !miners.some(p => p.slot === rollSeat && canActWithCards(p))) rollSeat = null;
  const consoles = miners.filter(p => p.deckState?.inCombat).map(p => {
    const s = p.deckState;
    const { energyMax, handSize } = deckModsFrom(s.items);
    const rolling = rollSeat === p.slot;
    const rollCost = rackVisible ? V4.Rack.rollCost(p.rack) : 0;
    const energy = `${s.energy}/${energyMax}`;
    const lamps = Array.from({ length: energyMax }, (_, index) =>
      `<i class="deck-lamp" style="--fill:${Math.max(0, Math.min(1, s.energy - index)) * 100}%"></i>`).join('');
    const cards = Array.from({ length: handSize }, (_, index) => {
      const entry = s.hand[index];
      const card = entry ? cardData(entry.id, entry.up) : null;
      if (!card) return '<button class="miner-hand-card" type="button" data-hand-type="empty" disabled>空位</button>';
      const cost = rolling ? rollCost : Deck.costOf(s, index);
      const enough = canActWithCards(p) && (rolling ? s.energy >= rollCost :
        Deck.canPlay(s, index) && availableGold(p) >= (card.fx.goldCost ?? 0) && p.oil > (card.fx.oilCost ?? 0));
      const key = localCrew && !rolling ? '' : `<small>${index + 1}</small>`;
      const status = card.type === 'curse' || card.type === 'bless' ? '弃置' : CARD_TYPES[card.type];
      const info = card.text + curseWashNote(p, entry);
      return `<button type="button" class="miner-hand-card" data-miner-slot="${p.slot}" data-hand-index="${index}"
        data-card-key="${cardKey(entry)}" data-hand-type="${card.type}" data-rarity="${card.rarity}" aria-disabled="${!enough}"
        aria-label="${card.name} · ${cost} 矿能 · ${rolling ? '重掷' : status} · ${info}">
        ${key}<b>${card.name}</b><span class="slot-cost">${cost}<i> 矿能</i></span><span class="ui5-card-info" aria-hidden="true">${info}</span></button>`;
    }).join('');
    const status = s.shuffleT > 0 ? '洗牌中' : `抽 ${s.draw.length} · 弃 ${s.discard.length} · 耗 ${s.exhaust.length}`;
    const shortStatus = s.shuffleT > 0 ? '洗牌中' : `抽${s.draw.length} 弃${s.discard.length} 耗${s.exhaust.length}`;
    const loads = s.loads.length ? ` · 装填 ${s.loads.length}` : '';
    const keys = localCrew ? `${BUILD_KEY_LABELS[p.slot]} 短打 / 长按轮转` : 'Q 首牌';
    const rack = rackVisible ? v5RackChips(p, rolling) : '';
    const rackCount = rackVisible ? V5.equipBases(p.rack).length : 0;
    const toggleLabel = localCrew ? 'Shift+R' : 'R'; // ⇧ 在 12 像素字里像「介」，直接写 Shift
    const control = rackVisible ? `<button type="button" class="ui5-btn gear-roll-toggle" data-roll-toggle="${p.slot}"
        aria-pressed="${rolling}" ${canActWithCards(p) ? '' : 'disabled'}>${rolling ? '取消重掷' : `重掷 <span class="roll-key">${toggleLabel} · </span>${rollCost}`}</button>` : '';
    return `<div class="deck-console${rolling ? ' is-rolling' : ''}" data-deck-seat="${p.slot}" style="--miner-accent:${p.color}" aria-label="${p.id} ${rackVisible ? '主动牌与装备架' : '手牌'}">
      <div class="deck-readout"><strong>${p.id} · 矿能 ${energy}</strong><span class="deck-lamps" aria-hidden="true">${lamps}</span>
        <button type="button" class="deck-bag-open" data-deck-bag="${p.slot}" aria-label="打开卡牌袋（C）· ${status}${loads}" title="卡牌袋 · C"><span class="deck-bag-label">牌组</span><span data-deck-status>${shortStatus}${s.loads.length ? ` 装${s.loads.length}` : ''}</span></button>
        ${rackVisible ? `${control}${gearStatus(p)}` : `<span>${keys}</span>`}</div>
      <div class="deck-slots"><div class="deck-hand" style="--hand-size:${handSize}" aria-label="主动格">${cards}</div>
        ${rack ? `<div class="deck-hand deck-rack${rackCount ? '' : ' is-bare'}" style="--hand-size:${rackCount}" aria-label="身上的装备">${rack}</div>` : ''}</div>
    </div>`;
  }).join('');

  const markup = `${lanes || relics ? `<div class="tutorial-lanes">${lanes}${relics}</div>` : ''}
    ${consoles ? `<div class="deck-rows">${consoles}</div>` : ''}`;
  // 教程第二、三段既有说明又有手牌：电脑版把两块并排（desktop-frame.css），不上下叠
  dock.classList.toggle('has-tutorial-hand', Boolean((lanes || relics) && consoles));
  if (dock.minerMarkup === markup) return;
  const active = document.activeElement;
  const key = dock.contains(active) && { ...active.dataset };
  dock.minerMarkup = markup;
  dock.style.setProperty('--crew-count', Math.max(1, miners.length));
  dock.innerHTML = markup;
  let restore;
  if (key?.handIndex != null) restore = `[data-miner-slot="${key.minerSlot}"][data-hand-index="${key.handIndex}"]`;
  if (key?.rackIndex != null) restore = `[data-miner-slot="${key.minerSlot}"][data-rack-index="${key.rackIndex}"]`;
  if (key?.gearId != null && key?.gearOpen != null) restore = `[data-gear-open="${key.gearOpen}"][data-gear-id="${key.gearId}"]`;
  if (key?.rollToggle != null) restore = `[data-roll-toggle="${key.rollToggle}"]`;
  if (restore) (dock.querySelector(restore) ?? dock.querySelector(`[data-roll-toggle="${key.minerSlot}"]`))?.focus({ preventScroll: true });
}

function canUseRollControls() {
  return chapter.phase === 'combat' && !isTraining() && !gamePaused && !encounter.pedestals &&
    !ridingLift() && !mineTransitions?.covering() && !document.getElementById('shaftSheet').open;
}

function sendGearRoll(slot, kind, index, expected) {
  if (!expected) return;
  if (online) online.send({ type: 'gear-roll', kind, index, expected });
  else rollBuildSlot(slots[slot]?.player, kind, index, expected);
}

function rollFromControl(control) {
  const { minerSlot, rackIndex, handIndex, gearId, cardKey: held } = control.dataset;
  if (rackIndex != null) sendGearRoll(Number(minerSlot), 'passive', Number(rackIndex), gearId);
  else sendGearRoll(Number(minerSlot), 'active', Number(handIndex), held);
}

function toggleRollMode(slot) {
  if (!canUseRollControls() || !canActWithCards(slots[slot]?.player)) return;
  rollSeat = rollSeat === slot ? null : slot;
  renderBuildHUD();
}

function rollInput(event) {
  if (!canUseRollControls()) return false;
  if (event.code === 'Escape' && rollSeat != null) {
    rollSeat = null;
    renderBuildHUD();
    return true;
  }
  const localCrew = !online && currentPlayerCount > 1;
  if (event.code === 'KeyR' && (!localCrew || event.shiftKey)) {
    const slot = Number(document.activeElement.closest('[data-deck-seat]')?.dataset.deckSeat);
    if (!event.repeat) toggleRollMode(rollSeat ?? online?.slot ?? (Number.isInteger(slot) ? slot : 0));
    return true;
  }
  const key = ROLL_KEYS.indexOf(event.code);
  if (rollSeat == null || key < 0) return false;
  const p = slots[rollSeat]?.player;
  if (!event.repeat && p?.deckState) {
    if (key < V4.RACK.activeSlots) sendGearRoll(rollSeat, 'active', key, cardKey(p.deckState.hand[key]));
    else if (!p.rack.v5) sendGearRoll(rollSeat, 'passive', key - V4.RACK.activeSlots, p.rack.slots[key - V4.RACK.activeSlots]);
  }
  return true;
}

function startRackHold(event) {
  suppressRollClick = false;
  if (!['touch', 'pen'].includes(event.pointerType) || !canUseRollControls()) return;
  const control = event.target.closest('[data-hand-index], [data-rack-index]');
  if (!control) return;
  cancelRackHold();
  rackHold = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(() => {
    if (!canUseRollControls()) return;
    suppressRollClick = true;
    rollFromControl(control);
  }, 550) };
}

function cancelRackHold(event) {
  if (!rackHold || (event && rackHold.id !== event.pointerId)) return;
  if (event?.type === 'pointermove' && Math.hypot(event.clientX - rackHold.x, event.clientY - rackHold.y) < 12) return;
  clearTimeout(rackHold.timer);
  rackHold = null;
}

function clickBuildHUD(event) {
  if (gamePaused || chapter.phase !== 'combat' || ridingLift() || mineTransitions?.covering()) return;
  if (suppressRollClick && event.detail) {
    suppressRollClick = false;
    return;
  }
  const bag = event.target.closest('[data-deck-bag]');
  if (bag) return openDeckBag(Number(bag.dataset.deckBag));
  const gearOpen = event.target.closest('[data-gear-open]');
  if (gearOpen) return openGearBag(Number(gearOpen.dataset.gearOpen));
  const toggle = event.target.closest('[data-roll-toggle]');
  if (toggle) return toggleRollMode(Number(toggle.dataset.rollToggle));
  const control = event.target.closest('[data-hand-index], [data-rack-index]');
  if (control && rollSeat === Number(control.dataset.minerSlot)) return rollFromControl(control);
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
  const item = V4.GEAR[pedestal] ?? ITEMS[pedestal];
  const color = V4.FACTIONS[item.faction]?.color ?? FAMILIES[item.tags?.[0]]?.color ?? '#f9c568';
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
    ctx.font = globalThis.MinerCanvasFont?.label || '12px "DeepClaw Pixel", monospace';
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
