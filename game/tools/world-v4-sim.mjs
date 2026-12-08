// node tools/world-v4-sim.mjs → 估算每类房间的时长、灯油损失、同时在场怪数（单人，四个角色，章节开头/末尾的卡组强度）
// 玩家输出取 tools/build-v3-sim.json 的 killsPerMin × 该章单人 HP_UNIT，再乘 EFF（瞄准、走位、空钩的折损，假设值）。
// 怪物：真实生成的房间 + 真实出怪导演；走路距离用寻路网格；攻击按蓄力/冷却循环，打断/挡下有概率。
import W from '../miner-world-v4.js';
import fs from 'node:fs';

const sim = JSON.parse(fs.readFileSync(new URL('./build-v3-sim.json', import.meta.url)));
const EFF = Number(process.env.EFF ?? 0.6);
const SEEDS = Number(process.env.SEEDS ?? 30);
const STAGE_SPEED = [1, 1.06, 1.12];
const SPEED_SCALE = { 1: 0.88, 2: 0.92, 3: 0.96, 4: 1 };
const AVOID = { bite: 0.45, dash: 0.5, slam: 0.3, swoop: 0.4, bolt: 0.35, glob: 0.35, fireline: 0.35, zap: 0.3, explode: 0.45, drain: 0, none: 1 };
const DT = 0.1;

function dpsFor(character, chapter, late) {
  // 章节开头 = 上一章末的 nextChapterKPM（第 1 章用「起始」）；章节末尾 = 本章末
  const rows = sim.rows.filter(r => r.ch === character);
  const end = rows.find(r => r.stage === `第${chapter + 1}章末`);
  let kpm, bossDps;
  if (late) { kpm = end.killsPerMin; bossDps = end.bossDps; }
  else if (chapter === 0) { const s = rows.find(r => r.stage === '起始'); kpm = s.killsPerMin; bossDps = s.bossDps; }
  else { const prev = rows.find(r => r.stage === `第${chapter}章末`); kpm = prev.nextChapterKPM; bossDps = prev.bossDps * (W.HP_UNIT[chapter][1] / W.HP_UNIT[chapter - 1][1]) * 0.75; }
  return { dps: kpm / 60 * W.HP_UNIT[chapter][1] * EFF, bossDps: bossDps * EFF };
}

function travelFrames(room, nav, mouth, stats) {
  const s = W.mouthSpawnPoint(mouth);
  const cells = Math.max(0, W.navCellDist(nav, s.x, s.y));
  const path = cells * nav.cell * 1.08 + (W.ARENA.goalY - W.ARENA.platformY) - Math.max(stats.range, stats.keep);
  const speed = stats.move === 'fly' ? stats.speed * 1.1 : stats.speed;
  const direct = Math.hypot(s.x - room.pits[0].x, s.y - room.pits[0].y) - Math.max(stats.range, stats.keep);
  const dist = stats.move === 'fly' || stats.move === 'burrow' ? direct : Math.max(direct, path);
  return Math.max(0, dist) / (speed * SPEED_SCALE[room.players] * STAGE_SPEED[room.chapter]);
}

// ---- 通用战斗循环：spawner(t) 返回这一帧新出现的怪
function fight(dps, spawner, opts = {}) {
  const alive = [];
  let t = 0, oil = 0, peak = 0, kills = 0, carry = 0;
  const limit = opts.duration ?? 240;
  while (t < limit) {
    alive.push(...spawner(t, alive));
    let budget = dps * DT + carry; carry = 0;
    alive.sort((a, b) => a.arriveAt - b.arriveAt);
    while (budget > 0 && alive.length) {
      const target = alive.find(a => t >= a.arriveAt - 1.5);
      if (!target) break;
      const hit = Math.min(budget, target.hp);
      target.hp -= hit; budget -= hit;
      if (target.hp <= 0) { alive.splice(alive.indexOf(target), 1); kills++; carry = budget * 0.5; budget = 0; }
    }
    for (const a of alive.filter(x => x.nest)) {
      if (t >= a.nest.next && a.nest.made < 6 && alive.filter(x => x.kind === 'rat').length < 3) {
        a.nest.next = t + 5; a.nest.made++;
        alive.push(entry('rat', opts.ctx, t, 2.5));
      }
    }
    for (const a of alive) {
      if (t < a.arriveAt || a.attack === 'none') continue;
      if (a.perSec) { oil += a.dmg * DT * 0.45; continue; }
      if (t >= a.nextAt) {
        a.nextAt = t + a.cycle;
        const roll = W.hashSeed(a.kind, t.toFixed(1), a.maxHp, a.id ?? 0) / 4294967296;
        if (roll >= (AVOID[a.attack] ?? 0.4)) oil += a.dmg * (a.hits ?? 1);
        if (a.attack === 'explode') a.hp = 0;
      }
    }
    for (let i = alive.length - 1; i >= 0; i--) if (alive[i].hp <= 0) alive.splice(i, 1);
    peak = Math.max(peak, alive.length);
    t += DT;
    if (opts.isDone?.(alive)) break;
  }
  return { t, oil, peak, kills };
}

let uid = 0;
function entry(kind, ctx, t, travel, extra = {}) {
  const st = W.monsterStats(kind, { chapter: ctx.chapter, players: ctx.players, room: ctx.room, depth: ctx.depth, elite: extra.elite, champion: extra.champion });
  const def = W.MONSTERS[kind];
  const cycle = def.attack.type === 'explode' ? Infinity : (def.attack.cooldown || ((def.attack.windup ?? 1) + (def.attack.recover ?? 1)));
  return { id: uid++, kind, hp: st.hp, maxHp: st.hp, dmg: st.dmg, perSec: st.dmgPerSecond, arriveAt: t + travel, nextAt: t + travel + (def.attack.windup ?? 0.5),
    cycle, attack: def.attack.type, threat: W.threatOf(kind, extra.elite), nest: def.spawner ? { next: t + def.spawner.every, made: 0 } : null };
}

function runRoom(room, dps, opts = {}) {
  const nav = W.buildNav(room);
  const d = W.newDirector(room.plan);
  const mouthById = Object.fromEntries(room.mouths.map(m => [m.id, m]));
  const ctx = { chapter: room.chapter, players: room.players, room: room.room, depth: room.depth };
  return fight(dps, (t, alive) => {
    const out = [];
    const ev = W.Director.tick(d, DT, { aliveThreat: alive.reduce((s, a) => s + a.threat, 0), aliveCount: alive.length, maxConcurrent: opts.cap ?? 6, mouths: room.mouths.map(m => m.id) });
    for (const e of ev) {
      if (e.type !== 'spawn') continue;
      const st = W.monsterStats(e.kind, { ...ctx, elite: e.elite, champion: e.champion });
      out.push(entry(e.kind, ctx, t, travelFrames(room, nav, mouthById[e.mouth] ?? room.mouths[0], st) / 60, e));
    }
    return out;
  }, { duration: opts.duration, ctx, isDone: alive => !opts.duration && d.done && alive.length === 0 });
}

// ---- 旧版（v3 线上）出怪，用同一个战斗模型对照
const OLD = { // 单人
  hunt: ch => ({ total: 3, first: 0, every: 4.05, hp: [[48, 32], [76, 52], [163, 112]][ch].map(h => Math.ceil(h * 0.72)), dmg: [[7, 5], [9, 6], [11, 8]][ch].map(x => Math.ceil(x * 0.5)), cycle: 1.6, ranged: 0.2, travel: 5.0 }),
  mine: ch => ({ total: 1, first: 8, every: 6.2, hp: [[48, 32], [76, 52], [163, 112]][ch], dmg: [[7, 5], [9, 6], [11, 8]][ch].map(x => Math.ceil(x * 0.3)), cycle: 2.0, ranged: 0.15, travel: 5.0 }),
  elite: ch => ({ total: 1, first: 0, every: 4, hp: [[84, 56], [124, 83], [255, 172]][ch], dmg: [[10, 7], [13, 9], [16, 11]][ch].map(x => Math.ceil(x * (ch === 0 ? 0.82 : 0.9))), cycle: 1.6, ranged: 0, travel: 7.5 }),
};
function runOld(roomType, ch, dps, opts = {}) {
  const o = OLD[roomType](ch);
  let made = 0, next = o.first;
  return fight(dps, (t, alive) => {
    if (made >= o.total || t < next || alive.length >= 3) return [];
    made++; next = t + o.every;
    const ranged = (W.hashSeed('old', made, ch) / 4294967296) < o.ranged;
    return [{ id: uid++, kind: ranged ? 'ranged' : 'melee', hp: o.hp[ranged ? 1 : 0], maxHp: o.hp[ranged ? 1 : 0], dmg: o.dmg[ranged ? 1 : 0], arriveAt: t + (ranged ? 1.6 : o.travel), nextAt: t + (ranged ? 1.6 : o.travel) + 1.6,
      cycle: ranged ? 3 : o.cycle, attack: ranged ? 'bolt' : 'bite', threat: 3 }];
  }, { duration: opts.duration, isDone: alive => !opts.duration && made >= o.total && alive.length === 0 });
}

function runBoss(chapter, character, late, old = false) {
  const id = W.BOSS_ARENAS[chapter];
  const { bossDps, dps } = dpsFor(character, chapter, late);
  const hp = W.bossHp(id, 1);
  const b = W.newBoss(id, { seed: 1 });
  let bossHp = hp, t = 0, oil = 0, bounce = 0;
  const adds = [];
  const dmgUnit = W.DMG_UNIT[chapter][1] * W.ROOM_SCALE.boss.dmg(chapter);
  const oldMelee = Math.ceil([12, 15, 18][chapter] * (chapter === 0 ? 0.82 : 0.9)), oldBolt = Math.round([5, 6, 8][chapter] * 1.8);
  let nextMelee = 4, nextVolley = [5.5, 5.2, 4.8][chapter];
  while (bossHp > 0 && t < 300) {
    if (old) {
      if (t >= nextMelee) { nextMelee = t + 2.8; if ((W.hashSeed('bm', t.toFixed(1)) / 4294967296) >= AVOID.bite) oil += oldMelee; }
      if (t >= nextVolley) { nextVolley = t + [5.5, 5.2, 4.8][chapter]; if ((W.hashSeed('bv', t.toFixed(1)) / 4294967296) >= AVOID.bolt) oil += oldBolt; }
      bossHp -= bossDps * DT;
      t += DT; continue;
    }
    const ev = W.Boss.tick(b, DT, { hpRatio: bossHp / hp });
    for (const e of ev) {
      if (e.type === 'bossAttack') {
        const avoid = e.kind === 'column' || e.kind === 'lob' ? 0.55 : e.kind === 'tether' ? 0.5 : AVOID.bolt;
        const raw = e.kind === 'tether' ? e.drain * dmgUnit * 6 : Math.min(W.HIT_CAP, e.dmg * dmgUnit);
        if ((W.hashSeed('ba', e.id, t.toFixed(1)) / 4294967296) >= avoid) oil += raw;
      }
      if (e.type === 'bossAdds') for (const m of W.squadMembers(e.squad, W.makeRng(t * 10 | 0), { chapter })) adds.push(entry(m.kind, { chapter, players: 1, room: 'hunt' }, t, 4));
    }
    let budget = (adds.some(a => t >= a.arriveAt - 1.5) ? dps : bossDps) * DT;
    while (adds.length && budget > 0 && t >= adds[0].arriveAt - 1.5) { const a = adds[0]; const h = Math.min(budget, a.hp); a.hp -= h; budget -= h; if (a.hp <= 0) adds.shift(); }
    bounce = (bounce + 0.3) % 1; // 约 30% 的矿是弹过的
    bossHp -= budget * W.Boss.damageMult(b, { bounced: bounce < 0.3 });
    for (const a of adds) if (t >= a.arriveAt && t >= a.nextAt) { a.nextAt = t + a.cycle; if (a.attack !== 'none' && (W.hashSeed('add', a.id, t.toFixed(1)) / 4294967296) >= (AVOID[a.attack] ?? 0.4)) oil += a.perSec ? a.dmg * 2 : a.dmg; }
    t += DT;
  }
  return { t, oil };
}

const characters = ['ledger', 'hammer', 'scout', 'keeper'];
const out = [];
const ratio = {};
const fmt = (r, n = 1) => `${Math.round(r.t / n)}s/${(r.oil / n).toFixed(1)}油` + (r.peak != null ? `/峰${(r.peak / n).toFixed(1)}` : '');
for (let ch = 0; ch < 3; ch++) for (const late of [false, true]) {
  const rooms = late ? ['elite', 'hunt'] : ['hunt', 'mine'];
  for (const roomType of rooms) {
    const row = { ch: ch + 1, stage: late ? '章末' : '章初', room: roomType };
    const oldRow = { ch: ch + 1, stage: late ? '章末' : '章初', room: roomType + '(旧)' };
    for (const c of characters) {
      const { dps } = dpsFor(c, ch, late);
      const acc = { t: 0, oil: 0, peak: 0 };
      for (let s = 0; s < SEEDS; s++) {
        const room = W.generateRoom({ seed: W.hashSeed('sim', ch, roomType, s), chapter: ch, room: roomType, players: 1 });
        room.depth = late ? 6 : 0; // 章初 = 第 0 层（章初渐强最弱的一层），章末 = 第 6 层
        const r = runRoom(room, dps, roomType === 'mine' ? { duration: 60 } : {});
        acc.t += r.t; acc.oil += r.oil; acc.peak += r.peak;
      }
      row[c] = fmt(acc, SEEDS);
      const accOld = { t: 0, oil: 0, peak: 0 };
      for (let s = 0; s < SEEDS; s++) { const r = runOld(roomType, ch, dps, roomType === 'mine' ? { duration: 60 } : {}); accOld.t += r.t; accOld.oil += r.oil; accOld.peak += r.peak; }
      oldRow[c] = fmt(accOld, SEEDS);
      ratio[roomType + (late ? '末' : '初')] ??= { n: 0, oil: 0, t: 0, oldOil: 0 };
      ratio[roomType + (late ? '末' : '初')].oil += acc.oil; ratio[roomType + (late ? '末' : '初')].oldOil += accOld.oil;
      ratio[roomType + (late ? '末' : '初')].t += acc.t / accOld.t;
      ratio[roomType + (late ? '末' : '初')].n++;
    }
    out.push(row, oldRow);
  }
  if (late) {
    const brow = { ch: ch + 1, stage: 'Boss', room: W.BOSSES[W.BOSS_ARENAS[ch]].name };
    const bold = { ch: ch + 1, stage: 'Boss', room: '旧 Boss' };
    for (const c of characters) { brow[c] = fmt(runBoss(ch, c, true)); bold[c] = fmt(runBoss(ch, c, true, true)); }
    out.push(brow, bold);
  }
}
console.log(`EFF=${EFF}（玩家实际输出 / 理想输出），单人，格式：时长/损失灯油/同时在场峰值；采集房按 60 秒算；(旧) = 现在线上的出怪，同一模型`);
console.table(out);
console.log('新/旧 比值（四角色×三章平均）：');
console.table(Object.fromEntries(Object.entries(ratio).map(([k, v]) => [k, { 灯油: (v.oil / v.oldOil).toFixed(2), 时长: (v.t / v.n).toFixed(2) }])));
