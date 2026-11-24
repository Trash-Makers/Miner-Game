// node tools/route-v5-test.mjs  → ROUTE V5 TEST ALL OK
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
const require = createRequire(import.meta.url);
const R = require(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'miner-route-v5.js'));
let fail = 0;
const bad = msg => { fail++; if (fail < 20) console.log('FAIL', msg); };
const stats = { nodes: 0, paths: [], types: {}, rowsWith: { 2: 0, 3: 0, 4: 0, 5: 0 }, attemptsMax: 0, specialChoice: 0, decisions: 0 };
const SEEDS = 3000;
for (let s = 0; s < SEEDS; s++) {
  const seed = (s * 2654435761) >>> 0;
  for (let stage = 0; stage < 3; stage++) {
    const route = R.generate(seed, stage);
    const again = R.generate(seed, stage);
    if (JSON.stringify(route) !== JSON.stringify(again)) bad(`not deterministic ${seed}/${stage}`);
    const p = R.problems(route);
    if (p.length) bad(`${seed}/${stage}: ${p.join('; ')}`);
    stats.nodes += route.length;
    stats.paths.push(R.countPaths(route));
    for (const n of route) stats.types[n.type] = (stats.types[n.type] ?? 0) + 1;
    for (let row = 0; row < R.BOSS_ROW; row++) {
      const c = route.filter(n => n.depth === row).length; stats.rowsWith[c] = (stats.rowsWith[c] ?? 0) + 1;
    }
    const has = (t, rows) => route.some(n => n.type === t && (!rows || rows.includes(n.depth)));
    if (!has('elite', [2, 3, 4, 5])) bad(`${seed}/${stage} no elite`);
    if (!has('shrine')) bad(`${seed}/${stage} no shrine`);
    if (!has('reliquary', [3, 4, 5])) bad(`${seed}/${stage} no reliquary`);
    if (!has('shop')) bad(`${seed}/${stage} no shop`);
    if (route.filter(n => n.depth === 0).some(n => n.type !== 'growth')) bad('row 0 not growth');
    if (route.filter(n => n.depth === R.REST_ROW).some(n => !['camp', 'shop'].includes(n.type))) bad('rest row wrong');
    if (route.some(n => n.type === 'growth' && !R.GROWTH_MODES.includes(n.growthMode))) bad('growth without mode');
    const boss = route.find(n => n.id === 'boss');
    if (!boss || boss.depth !== R.BOSS_ROW || boss.oil !== 0) bad('boss wrong');
    if (route.some(n => n.type === 'shop' && n.oil !== 0)) bad('shop not free');
    if (route.some(n => !['shop', 'boss'].includes(n.type) && n.oil !== 6)) bad('room oil wrong');
    // 走一遍：每一步至少两个选择的比例
    let pathIds = [];
    for (let step = 0; step <= R.BOSS_ROW; step++) {
      const av = R.available(route, pathIds);
      if (!av.length) { bad(`stuck at step ${step}`); break; }
      if (step < R.REST_ROW) { stats.decisions++; const types = new Set(av.map(id => { const n = route.find(x => x.id === id); return n.type + (n.growthMode ?? ''); })); if (av.length > 1 && types.size > 1) stats.specialChoice++; }
      const reach = R.reachable(route, pathIds);
      if (!av.every(id => reach.has(id))) bad('available not reachable');
      pathIds.push(av[(seed + step) % av.length]);
    }
    if (pathIds.at(-1) !== 'boss') bad('walk did not end at boss');
  }
}
const N = SEEDS * 3;
const sorted = stats.paths.sort((a, b) => a - b);
console.log(`routes ${N}, avg nodes ${(stats.nodes / N).toFixed(1)}, paths min ${sorted[0]} median ${sorted[Math.floor(N / 2)]} max ${sorted.at(-1)}`);
console.log('nodes per room row:', JSON.stringify(stats.rowsWith));
console.log('type share:', Object.entries(stats.types).map(([t, c]) => `${t} ${(c / N).toFixed(2)}`).join(', '));
console.log(`steps offering two different rooms (type or growth mode): ${(100 * stats.specialChoice / stats.decisions).toFixed(0)}%`);
console.log(fail ? `ROUTE V5 TEST FAILED (${fail})` : 'ROUTE V5 TEST ALL OK');
process.exit(fail ? 1 : 0);
