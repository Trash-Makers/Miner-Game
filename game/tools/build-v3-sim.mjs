// Build v3 数值模拟：node tools/build-v3-sim.mjs
// 单人、对一个木桩（单体 DPS）和 4 只挤在一起的怪（群体 DPS），各跑 120 秒取平均。
// 投掷节奏按实机常数折算：瞄准 0.5s + 出钩 0.35s/出钩倍率 + 收钩(小0.55/中0.8/大1.45/渣0.5)/收钩倍率 + 甩出收尾 0.55s
import B from '../miner-build-v3.js';

const CHAR = {
  hammer: { cast: 0.70, reel: 0.75, largeReel: 1.25, tail: 0.55, throwDmgAdd: B.CHARACTER_V3.hammer.throwDmgAdd, pref: { small: 0.15, medium: 0.40, large: 0.45 } },
  scout: { cast: 1.35, reel: 1.30, largeReel: 1, tail: 0.45, throwDmgAdd: 0, pref: { small: 0.55, medium: 0.45, large: 0 } },
  keeper: { cast: 1.0, reel: 1.0, largeReel: 1, tail: 0.55, throwDmgAdd: 0, pref: { small: 0.30, medium: 0.50, large: 0.20 } },
  ledger: { cast: 1.0, reel: 0.85, largeReel: 1, tail: 0.55, throwDmgAdd: 0, pref: { small: 0.30, medium: 0.50, large: 0.20 } },
  // 钻头：钩子钻得穿岩石，挑得到远处的中大矿；平均钩出 120~300 远，约一半的钩子钻穿 1~2 块岩石
  drill: { cast: 1.0, reel: 0.90, largeReel: 1.1, tail: 0.55, throwDmgAdd: 0, drill: true, pref: { small: 0.25, medium: 0.50, large: 0.25 } },
};
const DRILL_MODS = { reachDmgPer: 0.08, reachDmgMax: 0.4 }; // 和 index.html CHARACTERS.drill.mods 一致
const REEL_T = { small: 0.55, medium: 0.8, large: 1.45, slag: 0.5 };
const RARITY_BY_CH = [
  { common: 0.80, tnt: 0.08, crystal: 0.09, abyss: 0.03 },
  { common: 0.70, tnt: 0.10, crystal: 0.13, abyss: 0.07 },
  { common: 0.60, tnt: 0.12, crystal: 0.17, abyss: 0.11 },
];
const FUSE_DMG = B.TUNING.fuseDmgByChapter;
const HP = { // 单人 MONSTER_BALANCE
  normal: [24, 42, 74], elite: [42, 69, 116], boss: [140, 250, 530],
};

// 每个角色按一条主流派拿牌（chapter-end 的期望构筑：每章约 3 张新牌、1~2 次锻卡、2 件道具）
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
  drill: [
    { add: [], up: [], items: [], gold: 0 },
    { add: ['d_deep', 'd_long', 'd_through'], up: ['d_bore'], items: ['it_crackwedge', 'it_bearing'], gold: 120 },
    { add: ['d_bit', 'd_spin', 'd_vein'], up: ['strike', 'd_deep'], remove: ['guard'], items: ['it_steel', 'it_twin'], gold: 250 },
    { add: ['d_far', 'd_drive', 'd_jackhammer'], up: ['d_bit', 'd_spin', 'strike'], remove: ['strike'], items: ['my_gravity', 'it_split'], gold: 380 },
  ],
};
function buildAt(ch, stage) {
  const deck = B.starterDeck(ch);
  let items = [], gold = 0;
  for (let i = 0; i <= stage; i++) {
    const b = BUILDS[ch][i];
    for (const id of b.add) deck.push({ id, up: false });
    for (const id of b.remove ?? []) { const k = deck.findIndex(c => c.id === id && !c.up) ; if (k >= 0) deck.splice(k, 1); }
    for (const id of b.up) { const k = deck.findIndex(c => c.id === id && !c.up); if (k >= 0) deck[k].up = true; }
    items = items.concat(b.items); gold = b.gold;
  }
  return { deck, items, gold };
}

const DEFENSIVE = new Set(['guard', 'k_aid', 'k_refill', 'k_warm', 'k_watch', 'n_lampoil', 'k_shared']);

function simulate(ch, stage, chapter, mode, seconds = 120, seed = 1, hpMult = 1) {
  let s0 = seed; const rng = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
  const cp = CHAR[ch];
  const { deck, items, gold: gold0 } = buildAt(ch, stage);
  const im = B.itemMods(items);
  const st = B.newDeckState(deck, items);
  const ev0 = B.Deck.startCombat(st, rng);
  // mode: wave = 同时 4 只本章普通怪，死一只补一只（状态清零，溢出伤害浪费）；boss = 单个本章 Boss（32% 单发上限）
  const n = mode === 'wave' ? 4 : 1;
  const maxHp = Math.round((mode === 'boss' ? HP.boss[chapter] : HP.normal[chapter]) * hpMult);
  const fresh = () => ({ hp: maxHp, st: { crack: 0, price: 0, burn: 0, fuse: 0 }, rootT: 0, slowT: 0, burnAcc: 0 });
  const foes = Array.from({ length: n }, fresh);
  let kills = 0, bossDead = -1;
  const P = { shield: 0, gold: gold0, oil: 100, charge: 0, combo: 0 };
  let dmg = 0, t = 0, throws = 0, cards = 0, nextSlag = 0, nextTnt = 0, aimBoost = false, instant = false;
  const hit = (f, amount) => {
    if (f.hp <= 0) return;
    const real = Math.min(f.hp, amount); dmg += real; f.hp -= real;
    if (f.hp <= 0) {
      kills++; runFx(B.Deck.onKill(st, f));
      if (mode === 'boss') { if (bossDead < 0) bossDead = t; } else Object.assign(f, fresh());
    }
  };
  const apply = (f, k, v) => {
    if (k === 'fuse') { f.st.fuse += v; if (f.st.fuse >= B.TUNING.fuseMax) { f.st.fuse = 0; const d = FUSE_DMG[chapter]; hit(f, d); foes.filter(g => g !== f).slice(0, 2).forEach(g => hit(g, d * 0.6)); if (st.powers.chainmine && foes.length > 1) foes[(foes.indexOf(f) + 1) % foes.length].st.fuse += st.powers.chainmine.onDetonateFuse; } }
    else if (k === 'burn') f.st.burn = Math.min(B.TUNING.burnMax, f.st.burn + v);
    else if (k === 'crack') f.st.crack = Math.min(B.TUNING.crackMax, f.st.crack + v);
    else if (k === 'price') f.st.price = Math.min(B.TUNING.priceMax, f.st.price + v);
  };
  const runFx = (list) => {
    for (const e of list) {
      const v = e.value;
      switch (e.type) {
        case 'shield': case 'soloShield': case 'teamShield': P.shield = Math.min(B.TUNING.shieldMax + (im.shieldMaxAdd ?? 0), P.shield + v); break;
        case 'oil': P.oil = Math.min(100, P.oil + v); break;
        case 'oilCost': P.oil -= v; B.Deck.onOilLost(st); break;
        case 'goldCost': P.gold -= v; break;
        case 'gold': P.gold += v; break;
        case 'teamLoad': B.Deck.addLoad(st, v); break;
        case 'targetHookBuff': B.Deck.addHookBuff(st, v); break;
        case 'root': for (const f of v.target === 'all' ? foes : foes.slice(0, 1)) f.rootT = Math.max(f.rootT, v.sec); break;
        case 'edict': for (const f of foes) f.rootT = Math.max(f.rootT, 2); break;
        case 'slow': for (const f of foes) f.slowT = Math.max(f.slowT, v.sec); break;
        case 'directAim': aimBoost = true; break;
        case 'instantReel': instant = true; break;
        case 'spawn': if (v.kind === 'slag') nextSlag += v.n; else nextTnt += v.n; break;
        case 'quarry': nextSlag += v; break;
        case 'burnAll': for (const f of foes) if (f.st.burn > 0) apply(f, 'burn', v); break;
        case 'burnEveryone': for (const f of foes) apply(f, 'burn', v); break;
        case 'fuseAll': for (const f of foes) apply(f, 'fuse', v); break;
        case 'zapAll': for (const f of foes) hit(f, v); break;
        case 'charge': P.charge = Math.min(B.TUNING.chargeMax, P.charge + v); break;
        case 'combo': P.combo = Math.min(12, P.combo + v); break;
        case 'spawnTick': break;
      }
    }
  };
  runFx(ev0);
  const playCards = () => {
    for (let guard = 0; guard < 8; guard++) {
      let played = false;
      const dm = B.deckModsFrom(st.items);
      const order = st.hand.map((c, i) => i).sort((a, b) => prio(st.hand[b]) - prio(st.hand[a]));
      for (const i of order) {
        const c = st.hand[i]; const card = B.cardData(c.id, c.up);
        if (card.type === 'curse') continue;
        if (DEFENSIVE.has(card.id) && st.energy < dm.energyMax - 0.5 && P.shield >= 15) continue;
        if (card.fx.oilCost && P.oil < 45) continue;
        if (card.fx.goldCost && P.gold < card.fx.goldCost + 30) continue;
        if (!B.Deck.canPlay(st, i)) continue;
        const r = B.Deck.play(st, i, { gold: P.gold, oil: P.oil, solo: true, rng });
        if (r.ok) { cards++; runFx(r.fx); played = true; break; }
      }
      if (!played) break;
    }
  };
  const prio = c => { const card = B.CARDS[c.id]; return card.type === 'power' ? 3 : card.type === 'attack' ? 2 : DEFENSIVE.has(c.id) ? 0 : 1; };
  const pickOre = () => {
    if (nextTnt > 0) { nextTnt--; return { size: 'large', rarity: 'tnt', close: true }; }
    if (nextSlag > 0) { nextSlag--; return { size: 'slag', rarity: 'common', close: true }; }
    let r = rng(), size = 'medium';
    for (const [k, w] of Object.entries(cp.pref)) { if ((r -= w) < 0) { size = k; break; } }
    let q = rng(), rarity = 'common';
    for (const [k, w] of Object.entries(RARITY_BY_CH[chapter])) { if ((q -= w) < 0) { rarity = k; break; } }
    return { size, rarity };
  };
  playCards();
  while (t < seconds && !(mode === 'boss' && bossDead >= 0)) {
    const ore = pickOre();
    const hm = B.Deck.hookMods(st, ore);
    const reelMult = cp.reel * (1 + (im.reelPct ?? 0) + hm.reel) * hm.reelMult * (ore.size === 'large' ? cp.largeReel * (im.largeAsMedium ? 1.8 : 1) : 1);
    const castMult = cp.cast * (1 + (im.castPct ?? 0) + hm.cast);
    let cycle = (aimBoost ? 0.15 : 0.5) + (ore.close ? 0.15 : 0.35 / castMult) + (instant ? 0 : REEL_T[ore.size] / reelMult) + cp.tail * (im.flingCdMult ?? 1) * B.Deck.flingCdMult(st);
    aimBoost = false; instant = false;
    // 时间推进：灼痕 / 定身 / 定时能力
    for (let k = 0; k < cycle; k += 0.1) {
      const dt = Math.min(0.1, cycle - k);
      runFx(B.Deck.tick(st, dt, rng));
      const bm = B.Deck.burnMods(st);
      for (const f of foes) {
        f.rootT = Math.max(0, f.rootT - dt); f.slowT = Math.max(0, f.slowT - dt);
        if (f.st.burn > 0) {
          f.burnAcc += dt;
          if (f.burnAcc >= 1) {
            f.burnAcc -= 1;
            const r = B.burnTick(f.st.burn, { dmgMult: bm?.dmgMult ?? 1, fixedDecay: !!(bm?.fixedDecay || im.burnFixedDecay), floor: im.burnFloor ?? 0 });
            f.st.burn = r.next; hit(f, r.dmg);
          }
        }
      }
      P.shield = Math.max(0, P.shield - 1.5 * dt); // 模拟持续挨打把灯罩消耗掉
      if (im.shieldRegen) { P.regen = (P.regen ?? 0) + dt; if (P.regen >= 3) { P.regen = 0; P.shield = Math.min(60, P.shield + 3); } }
    }
    t += cycle;
    const info = B.Deck.onReel(st, ore);
    if (im.midas && ore.rarity !== 'common') P.gold += 40;
    P.gold += info.gold ?? 0;
    playCards();
    // 甩出（20% 的甩出落空：矿和装填照样消耗）
    const miss = rng() < 0.2;
    if (cp.drill) {
      P.reach = ore.close ? 60 + rng() * 60 : 120 + rng() * 180;
      P.drilled = ore.close ? 0 : rng() < 0.5 ? (rng() < 0.4 ? 2 : 1) : 0;
      if (st.powers.jackhammer) st.energy = Math.min(B.deckModsFrom(st.items).energyMax, st.energy + st.powers.jackhammer.rockEnergy * Math.min(P.drilled, st.powers.jackhammer.maxPerHook));
    }
    const consumed = B.Deck.consumeThrow(st, ore);
    runFx(consumed.events);
    const prof = B.composeThrow({ items, consumed, powers: st.powers, charMods: cp.drill ? { throwDmgAdd: 0, ...DRILL_MODS } : { throwDmgAdd: cp.throwDmgAdd }, player: P, ore });
    const ghosts = 1 + (prof.twin ?? 0) * 0.5 + (prof.echo ?? 0) + (info.doubleCatch ? 0.6 : 0);
    foes.sort((x, y) => x.hp - y.hp); // 先打残血的
    const main = foes[0];
    const extra = { ccDmgTaken: B.Deck.ccDmgTaken(st), discharge: P.charge >= B.TUNING.dischargeAt ? P.charge : 0 };
    if (extra.discharge) P.charge = 0;
    if (ch === 'keeper' && rng() < 0.6) main.slowT = Math.max(main.slowT, 0.5); // 炉心出钩脉冲减速
    const target = { kind: mode === 'boss' ? 'boss' : 'normal', maxHp, st: main.st, rooted: main.rootT > 0, slowed: main.slowT > 0 };
    const d = B.throwDamage(prof, target, extra);
    if (miss) { throws++; P.combo = 0; continue; }
    main.st.crack = 0;
    hit(main, d);
    if (ghosts > 1) hit(foes.find(f => f.hp > 0) ?? main, d * (ghosts - 1));
    for (const k of ['burn', 'fuse', 'crack', 'price']) if (prof[k]) apply(main, k, prof[k]);
    if (prof.burnDouble) main.st.burn = Math.min(30, main.st.burn * 2);
    if (prof.root) main.rootT = Math.max(main.rootT, prof.root);
    if (prof.freeze) main.slowT = Math.max(main.slowT, prof.freeze);
    if (prof.charge) P.charge = Math.min(B.TUNING.chargeMax, P.charge + prof.charge);
    if (items.includes('it_wire')) P.charge = Math.min(5, P.charge + 1);
    P.combo = Math.min(12, P.combo + 1);
    // 群体：碎块 / 穿透 / 弹射 / 爆裂 / 连锁 / 震击 打到其他怪
    if (foes.length > 1) {
      const others = foes.slice(1);
      const sec = (pct, cnt) => { for (let i = 0; i < Math.min(cnt, others.length); i++) hit(others[i], d * pct); };
      if (prof.split) sec(prof.split.pct, Math.min(3, prof.split.n - 1));
      if (prof.pierce) sec(0.8, prof.pierce);
      if (prof.bounce) sec(0.6, prof.bounce);
      if (prof.burst) sec(prof.burst.pct, 2);
      if (prof.chain) sec(prof.chain.pct, prof.chain.n);
      if (prof.aoe) sec(prof.aoe.pct, 2);
      for (const f of others) { if (prof.split) { if (prof.burn) apply(f, 'burn', Math.max(1, Math.floor(prof.burn / 2))); if (prof.fuse) apply(f, 'fuse', Math.max(1, Math.floor(prof.fuse / 2))); } if (prof.aoe?.crack) apply(f, 'crack', prof.aoe.crack); }
    }
    throws++;
  }
  const T = mode === 'boss' && bossDead >= 0 ? bossDead : t;
  return { dps: dmg / T, perThrow: dmg / throws, cyc: T / throws, cardsPerMin: cards / T * 60, throwsPerKill: kills ? throws / kills : 99, killsPerMin: kills / T * 60, bossSec: mode === 'boss' ? (bossDead >= 0 ? bossDead : 999) : 0 };
}

function avg(ch, stage, chapter, mode, hpMult = 1) {
  const runs = [1, 7, 13, 21, 33, 47, 59, 71].map(sd => simulate(ch, stage, chapter, mode, 120, sd, hpMult));
  const k = Object.keys(runs[0]);
  return Object.fromEntries(k.map(x => [x, runs.reduce((a, r) => a + r[x], 0) / runs.length]));
}

// v3 怪物血量系数（相对现有 MONSTER_BALANCE，所有人数同乘）。由下面的校准得出，改这里再跑一遍即可
const HP_MULT = { normal: B.MONSTER_HP_MULT.normal, boss: B.MONSTER_HP_MULT.boss };
const ONLY = process.argv.find(a => a.startsWith('--only='))?.slice(7);
const CHARS = Object.keys(CHAR).filter(ch => !ONLY || ONLY.split(',').includes(ch));
const LABEL = ['起始', '第1章末', '第2章末', '第3章末'];
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
if (process.argv.includes('--calibrate')) {
  // 目标：每章「刚进来时的构筑」打本章普通怪 ≈ 每分钟 10 杀（约 2.5 甩一杀）；「本章末的构筑」打本章 Boss ≈ 35 秒
  for (let c = 0; c < 3; c++) {
    const entry = c; // 进第 c+1 章时的构筑 = stage c（起始 / 第1章末 / 第2章末）
    let best = null;
    for (let k = 1; k <= 4.01; k += 0.1) {
      const kpm = mean(CHARS.map(ch => avg(ch, entry, c, 'wave', k).killsPerMin));
      if (!best || Math.abs(kpm - 10) < Math.abs(best.kpm - 10)) best = { k, kpm };
    }
    let bb = null;
    for (let k = 1; k <= 4.01; k += 0.1) {
      const sec = mean(CHARS.map(ch => avg(ch, c + 1, c, 'boss', k).bossSec));
      if (!bb || Math.abs(sec - 35) < Math.abs(bb.sec - 35)) bb = { k, sec };
    }
    console.log(`第${c + 1}章：普通怪血量 ×${best.k.toFixed(1)}（平均 ${best.kpm.toFixed(1)} 杀/分）  Boss 血量 ×${bb.k.toFixed(1)}（平均 ${bb.sec.toFixed(0)} 秒）`);
  }
  process.exit(0);
}
const rows = [];
console.log('v3 血量系数', JSON.stringify(HP_MULT));
console.log('角色    构筑     打哪章 | 清本章怪：杀/分  每杀甩数  出牌/分 | 本章Boss：秒  DPS | 带进下一章：杀/分');
for (const ch of CHARS) {
  for (let stage = 0; stage < 4; stage++) {
    const c = stage === 0 ? 0 : stage - 1;
    const w = avg(ch, stage, c, 'wave', HP_MULT.normal[c]), bo = avg(ch, stage, c, 'boss', HP_MULT.boss[c]);
    const nx = stage >= 1 && stage <= 2 ? avg(ch, stage, stage, 'wave', HP_MULT.normal[stage]) : null;
    rows.push({ ch, stage: LABEL[stage], chapter: c + 1, killsPerMin: w.killsPerMin, throwsPerKill: w.throwsPerKill, cardsPerMin: w.cardsPerMin, bossSec: bo.bossSec, bossDps: bo.dps, nextChapterKPM: nx?.killsPerMin ?? null });
    console.log(`${ch.padEnd(7)} ${LABEL[stage].padEnd(6)} 第${c + 1}章 | ${w.killsPerMin.toFixed(1).padStart(8)} ${w.throwsPerKill.toFixed(2).padStart(8)} ${w.cardsPerMin.toFixed(1).padStart(8)} | ${bo.bossSec.toFixed(0).padStart(8)} ${bo.dps.toFixed(1).padStart(6)} | ${nx ? nx.killsPerMin.toFixed(1) : '-'}`);
  }
}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./build-v3-sim.json', import.meta.url), JSON.stringify({ HP_MULT, rows }, null, 1));
