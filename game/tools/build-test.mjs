import B from '../miner-build-v2.js';
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } };
let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const mkEnemy = (i) => ({ id: i, x: 100 + i * 40, y: 200, hp: 400, dead: false, st: {} });
function world(players, enemies) {
  const log = { dmg: 0, det: 0, gold: 0 };
  const api = {
    getStatus: (e, id) => e.st[id] ?? 0, setStatus: (e, id, n) => { e.st[id] = n; },
    getResource: (p, id) => p.res[id] ?? 0, setResource: (p, id, n) => { p.res[id] = n; },
    dealDamage: (e, a) => { assert(Number.isFinite(a) && a >= 0, 'dmg finite ' + a); e.hp -= a; log.dmg += a; if (e.hp <= 0) e.dead = true; },
    aoe: (p, x, y, r, a, o) => api.enemiesNear(x, y, r).filter(e => e !== o?.exclude).forEach(e => api.dealDamage(e, a)),
    chain: (p, from, n, a) => enemies.filter(e => e !== from && !e.dead).slice(0, n).forEach(e => { api.dealDamage(e, a); rt.onChainHit(e, p); }),
    enemiesNear: (x, y, r) => enemies.filter(e => !e.dead && Math.hypot(e.x - x, e.y - y) <= r),
    allEnemies: () => enemies.filter(e => !e.dead),
    addShield: (p, n) => { assert(Number.isFinite(n), 'shield finite'); p.shield = Math.min(60, (p.shield ?? 0) + n); }, getShield: p => p.shield ?? 0,
    getOil: p => p.oil, spendOil: (p, n) => { p.oil -= n; },
    getGold: p => p.gold, addGold: (p, n) => { assert(Number.isFinite(n), 'gold finite'); p.gold += n; log.gold += n; },
    spawnOre: () => {}, resetFlingCooldown: () => {}, interrupt: () => {},
    onDetonate: () => { log.det++; },
  };
  const rt = B.createBuildRuntime(api);
  return { api, rt, log };
}
// 1) 每件装备单独跑一遍全部事件，不能出 NaN / 抛错
const triggers = ['combatStart', 'reelComplete', 'hookConnect', 'fling', 'interrupt', 'skill', 'rescue', 'whiff', 'combatEnd'];
for (const id of Object.keys(B.ITEMS)) {
  const p = { equipment: [id], upgraded: [id], res: {}, oil: 80, maxOil: 100, gold: 300, shield: 0, x: 0, y: 0 };
  const ally = { equipment: [], res: {}, oil: 50, maxOil: 100, gold: 0, shield: 0, x: 10, y: 0 };
  const enemies = [0, 1, 2, 3].map(mkEnemy);
  const { rt } = world([p, ally], enemies);
  try {
    for (const t of triggers) rt.emit(t, { player: p, ally, target: enemies[0], ore: { rarity: 'crystal', size: 'large' }, stats: { coloredFlings: 3 } });
    for (let i = 0; i < 6; i++) {
      const r = rt.emit('hit', { player: p, allies: [p, ally], target: enemies[i % 4], ore: { rarity: i % 2 ? 'tnt' : 'gold', size: 'large' }, baseDamage: 20 });
      assert(Number.isFinite(r.damage) && r.damage > 0, id + ' hit dmg ' + r.damage);
      enemies[i % 4].hp -= r.damage;
    }
    p.shield = 5; rt.emit('damaged', { player: p, attacker: enemies[1], shieldBefore: 5, allies: [p, ally] }); p.shield = 0;
    rt.emit('damaged', { player: p, attacker: enemies[1], shieldBefore: 5, allies: [p, ally] });
    for (let t = 0; t < 5; t += 0.1) rt.tick(0.1, enemies, [p, ally]);
  } catch (e) { assert(false, id + ' threw ' + e.stack); }
}
// 2) 蜕变：三件不同爆破 → 触发；同名两件只算一次；路线配件计数
assert(B.transformationsOf(['bl_c1', 'bl_c2', 'bl_r1']).includes('blast'), 'blast transform');
assert(!B.transformationsOf(['bl_c1', 'bl_c1', 'bl_c2']).includes('blast'), 'dup counts once');
assert(B.transformationsOf(['build_burn_2', 'em_c1', 'bx_2']).includes('ember'), 'path gear counts');
const d = B.diffTransforms(['bl_c1', 'bx_1'], ['bl_c1', 'bx_1', 'ar_c1']);
assert(d.progress.some(x => x.family === 'arc' && x.count === 2) && d.completed.length === 0, 'diff progress');
const d2 = B.diffTransforms(['bl_c1', 'bl_c2'], ['bl_c1', 'bl_c2', 'bx_2']);
assert(d2.completed.includes('blast') && d2.progress.some(x => x.family === 'ember'), 'diff complete');
// 3) 连锁引爆不会无限递归，且确实炸了不止一个
{
  const p = { equipment: ['bl_c1', 'bl_c2', 'bl_r1'], res: {}, oil: 80, maxOil: 100, gold: 0, x: 0, y: 0 };
  const enemies = [0, 1, 2, 3, 4, 5].map(i => ({ ...mkEnemy(i), x: 100 + i * 30 }));
  const { rt, log } = world([p], enemies);
  enemies.forEach(e => (e.st.fuse = 2));
  rt.emit('hit', { player: p, target: enemies[0], ore: { rarity: 'gold', size: 'small' }, baseDamage: 10 });
  assert(log.det >= 3, 'chain detonations ' + log.det);
  console.log('chain detonations:', log.det, 'total dmg', Math.round(log.dmg));
}
// 4) 协同数值：同流派 3 件 vs 随机 3 件，同样 20 发直击
function sim(equip, path, oreFn) {
  const p = { equipment: equip, buildPath: path, res: {}, oil: 60, maxOil: 100, gold: 250, shield: 0, x: 0, y: 0 };
  const enemies = [0, 1, 2, 3].map(i => ({ ...mkEnemy(i), hp: 1e9 }));
  const { rt, log } = world([p], enemies);
  rt.emit('combatStart', { player: p });
  for (let i = 0; i < 20; i++) {
    const ore = oreFn(i);
    rt.emit('hookConnect', { player: p });
    rt.emit('reelComplete', { player: p, ore });
    const r = rt.emit('hit', { player: p, target: enemies[i % 2], ore, baseDamage: 20 });
    enemies[i % 2].hp -= r.damage; log.dmg += r.damage;
    for (let t = 0; t < 1.5; t += 0.1) rt.tick(0.1, enemies, [p]);
  }
  return Math.round(log.dmg);
}
const ores = i => ({ rarity: ['gold', 'tnt', 'crystal', 'slag'][i % 4], size: i % 3 ? 'small' : 'large' });
const rows = {
  '无装备': sim([], 'heavy', ores),
  '爆破3件(蜕变)': sim(['bl_c1', 'bl_c2', 'bl_r1'], 'burn', ores),
  '灼痕3件(蜕变)': sim(['em_c1', 'em_r1', 'em_r2'], 'burn', ores),
  '雷链3件(蜕变)': sim(['ar_c1', 'ar_r1', 'ar_c2'], 'snap', ores),
  '重势3件(蜕变)': sim(['hv_c1', 'hv_c2', 'hv_r1'], 'heavy', ores),
  '连钩3件(蜕变)': sim(['sw_c1', 'sw_c2', 'sw_r1'], 'double', ores),
  '散件3件': sim(['bl_c1', 'em_r1', 'hv_c1'], 'heavy', ores),
  '散件3件b': sim(['ar_c1', 'sw_c2', 'gr_c2'], 'heavy', ores),
};
console.table(rows);
assert(rows['爆破3件(蜕变)'] > rows['散件3件'] && rows['灼痕3件(蜕变)'] > rows['散件3件'], 'synergy beats random');
// 5) 三选一：亲和加权有效，但不锁
const counts = {};
for (let i = 0; i < 3000; i++) for (const id of B.rollChoices({ buildPath: 'burn', equipment: ['em_c1'] }, rng)) for (const f of (B.ITEMS[id].tags.length ? B.ITEMS[id].tags : ['none'])) counts[f] = (counts[f] ?? 0) + 1;
console.log('burn 路线 + 1件灼痕 的三选一词条分布:', counts);
assert(Object.keys(counts).length >= 7, 'all families still appear');
assert(counts.ember === Math.max(...Object.values(counts)), 'affinity weighting');
let ok3 = true; for (let i = 0; i < 500; i++) { const c = B.rollChoices({ buildPath: 'aid', equipment: [] }, rng); if (new Set(c).size !== 3) ok3 = false; }
assert(ok3, 'three distinct choices');
console.log(process.exitCode ? 'BUILD TEST FAILED' : 'BUILD TEST ALL OK', '| items:', Object.keys(B.ITEMS).length);
