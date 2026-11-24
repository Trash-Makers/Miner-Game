/* 深坑掘金团 · 路线 v5「矿井分岔」
 * 每章一张往下走的矿井剖面图：中间是主井（lane 2），左右各两条支巷（lane 0/1/3/4）。
 * 第 0~6 层是房间，第 7 层是 Boss。每层 2~4 个岔口，只能走到相邻支巷（像杀戮尖塔，连线不交叉）。
 * 纯数据，不碰 DOM：浏览器挂 globalThis.MinerRouteV5，服务端 import / require。
 * 同一个 runSeed + stage 永远生成同一张图（联机各端一致）。
 * 作者：黄金矿工bot（claude），2026-11-23。数值改动请先找 claude。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MinerRouteV5 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ROWS = 8;            // 0..6 房间，7 Boss
  const BOSS_ROW = ROWS - 1;
  const REST_ROW = BOSS_ROW - 1; // Boss 前一层只出营火 / 商店（尖塔的休息层）
  const LANES = 5;           // 0 1 [2=主井] 3 4
  const SHAFT = 2;
  const WALKERS = 4;
  const GROWTH_MODES = ['mine', 'timed', 'hunt'];
  const SPECIAL = new Set(['elite', 'shop', 'camp', 'shrine', 'reliquary']);

  // 第 1~5 层的房间权重（第 0 层全是发育关，第 6 层只有营火 / 商店）
  function rowWeights(row) {
    return [
      ['growth', 50],
      ['elite', row >= 2 ? 14 : 0],
      ['shrine', 12],
      ['shop', row >= 2 ? 8 : 0],
      ['reliquary', row >= 3 ? 8 : 0],
      ['camp', row >= 3 ? 8 : 0],
    ];
  }
  const CAPS = { elite: 3, reliquary: 2, shop: 3, camp: 3, shrine: 3 };

  // ---------- 随机数 ----------
  function hash(...parts) {
    let h = 2166136261 >>> 0;
    for (const part of parts) {
      const s = String(part);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      h ^= 0x9e3779b9; h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    }
    return h >>> 0;
  }
  function makeRng(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = n => Math.floor(next() * n);
    next.pick = list => list[Math.floor(next() * list.length)];
    next.weighted = pairs => {
      const total = pairs.reduce((s, [, w]) => s + Math.max(0, w), 0);
      if (total <= 0) return null;
      let roll = next() * total;
      for (const [value, w] of pairs) { if (w <= 0) continue; roll -= w; if (roll < 0) return value; }
      return pairs.filter(([, w]) => w > 0).at(-1)[0];
    };
    return next;
  }

  const nodeId = (row, lane) => row === BOSS_ROW ? 'boss' : `r${row}l${lane}`;
  const crosses = (a, b, c, d) => (a < c && b > d) || (a > c && b < d);

  // ---------- 骨架：4 条矿工路径往下挖 ----------
  function carve(rng) {
    const edges = new Map(); // row -> [[from,to]]
    const starts = [];
    for (let w = 0; w < WALKERS; w++) {
      let lane = rng.int(LANES);
      if (w === 1) while (lane === starts[0]) lane = rng.int(LANES);
      starts.push(lane);
      for (let row = 0; row < REST_ROW; row++) {
        const list = edges.get(row) ?? [];
        const moves = [-1, 0, 1].map(d => lane + d).filter(l => l >= 0 && l < LANES);
        // 先随机挑，交叉就换；直走永远不会交叉
        for (let i = moves.length - 1; i > 0; i--) {
          const j = rng.int(i + 1);
          [moves[i], moves[j]] = [moves[j], moves[i]];
        }
        const next = moves.find(to => !list.some(([c, d]) => crosses(lane, to, c, d))) ?? lane;
        if (!list.some(([a, b]) => a === lane && b === next)) list.push([lane, next]);
        edges.set(row, list);
        lane = next;
      }
    }
    return { starts, edges };
  }

  function buildGraph(rng) {
    const { starts, edges } = carve(rng);
    const nodes = new Map();
    const touch = (row, lane) => {
      const id = nodeId(row, lane);
      if (!nodes.has(id)) nodes.set(id, { id, depth: row, lane, next: [], prev: [] });
      return nodes.get(id);
    };
    for (const lane of starts) touch(0, lane);
    for (const [row, list] of edges) {
      for (const [a, b] of list) {
        const from = touch(row, a); const to = touch(row + 1, b);
        if (!from.next.includes(to.id)) from.next.push(to.id);
        if (!to.prev.includes(from.id)) to.prev.push(from.id);
      }
    }
    // 补岔口：只有一条下行路的节点，有一半机会再连一条到相邻支巷（不交叉才连）
    for (let row = 0; row < REST_ROW; row++) {
      const here = [...nodes.values()].filter(n => n.depth === row).sort((a, b) => a.lane - b.lane);
      for (const n of here) {
        if (n.next.length !== 1 || rng() >= 0.5) continue;
        const rowEdges = here.flatMap(m => m.next.map(id => [m.lane, nodes.get(id).lane]));
        const options = [n.lane - 1, n.lane + 1]
          .map(l => nodes.get(nodeId(row + 1, l)))
          .filter(t => t && !n.next.includes(t.id) && !rowEdges.some(([c, d]) => crosses(n.lane, t.lane, c, d)));
        if (!options.length) continue;
        const t = rng.pick(options);
        n.next.push(t.id); t.prev.push(n.id);
      }
    }
    const boss = touch(BOSS_ROW, SHAFT);
    for (const node of nodes.values()) {
      if (node.depth === REST_ROW) { node.next.push(boss.id); boss.prev.push(node.id); }
    }
    for (const node of nodes.values()) node.next.sort((x, y) => nodes.get(x).lane - nodes.get(y).lane);
    return nodes;
  }

  // ---------- 房间类型 ----------
  function assignTypes(nodes, rng) {
    const byRow = row => [...nodes.values()].filter(n => n.depth === row).sort((a, b) => a.lane - b.lane);
    const counts = {};
    const parentsOf = n => n.prev.map(id => nodes.get(id));
    const siblingsOf = n => [...new Set(parentsOf(n).flatMap(p => p.next))].filter(id => id !== n.id).map(id => nodes.get(id));
    const setType = (n, type) => { n.type = type; counts[type] = (counts[type] ?? 0) + 1; };

    for (const n of byRow(0)) setType(n, 'growth');
    for (let row = 1; row < REST_ROW; row++) {
      for (const n of byRow(row)) {
        const parentTypes = new Set(parentsOf(n).map(p => p.type));
        const siblingTypes = new Set(siblingsOf(n).map(s => s.type).filter(Boolean));
        const pairs = rowWeights(row).map(([type, w]) => {
          if (SPECIAL.has(type) && parentTypes.has(type)) return [type, 0];      // 同一条路不连着出两个
          if ((counts[type] ?? 0) >= (CAPS[type] ?? 99)) return [type, 0];
          if (siblingTypes.has(type)) return [type, w * (SPECIAL.has(type) ? 0.25 : 0.5)]; // 同一个岔口尽量不同
          return [type, w];
        });
        setType(n, rng.weighted(pairs) ?? 'growth');
      }
    }
    const rest = byRow(REST_ROW);
    const flip = rng() < 0.5;
    rest.forEach((n, i) => setType(n, rest.length === 1 ? 'camp' : ((i % 2 === 0) !== flip ? 'camp' : 'shop')));
    setType(nodes.get('boss'), 'boss');

    // 保底：精英（2~5 层）、神殿、长明灯室（3~5 层）、至少一家商店
    const ensure = (type, rows) => {
      if ([...nodes.values()].some(n => n.type === type && (type === 'shop' || rows.includes(n.depth)))) return true;
      const pool = rows.flatMap(byRow).filter(n => n.type === 'growth' &&
        !parentsOf(n).some(p => p.type === type) && !n.next.some(id => nodes.get(id).type === type));
      if (!pool.length) return false;
      const n = rng.pick(pool); counts.growth--; setType(n, type);
      return true;
    };
    return ensure('elite', [2, 3, 4, 5]) && ensure('shrine', [1, 2, 3, 4, 5]) &&
      ensure('reliquary', [3, 4, 5]) && ensure('shop', [2, 3, 4, 5]);
  }

  function assignGrowthModes(nodes, rng) {
    const list = [...nodes.values()].sort((a, b) => a.depth - b.depth || a.lane - b.lane);
    const row0 = list.filter(n => n.depth === 0);
    const offset = rng.int(3);
    row0.forEach((n, i) => { n.growthMode = GROWTH_MODES[(i + offset) % 3]; });
    for (const n of list) {
      if (n.type !== 'growth' || n.depth === 0) continue;
      const parents = n.prev.map(id => nodes.get(id));
      const avoid = new Set(parents.map(p => p.growthMode).filter(Boolean));
      const siblings = new Set(parents.flatMap(p => p.next).filter(id => id !== n.id).map(id => nodes.get(id).growthMode).filter(Boolean));
      const fresh = GROWTH_MODES.filter(m => !avoid.has(m) && !siblings.has(m));
      const options = fresh.length ? fresh : GROWTH_MODES.filter(m => !avoid.has(m));
      n.growthMode = rng.pick(options.length ? options : GROWTH_MODES);
    }
  }

  // ---------- 校验（测试和生成重试共用） ----------
  function problems(route) {
    const out = [];
    const byId = new Map(route.map(n => [n.id, n]));
    for (let row = 0; row < ROWS; row++) {
      const count = route.filter(n => n.depth === row).length;
      if (row === BOSS_ROW ? count !== 1 : count < 2) out.push(`row ${row} has ${count} nodes`);
    }
    for (const n of route) {
      if (n.depth < BOSS_ROW && !n.next.length) out.push(`${n.id} dead end`);
      if (n.depth > 0 && !route.some(p => p.next.includes(n.id))) out.push(`${n.id} unreachable`);
      for (const id of n.next) {
        const to = byId.get(id);
        if (!to || to.depth !== n.depth + 1) out.push(`${n.id}->${id} skips a row`);
        else if (to.type !== 'boss' && Math.abs(to.lane - n.lane) > 1) out.push(`${n.id}->${id} jumps lanes`);
        if (to && SPECIAL.has(n.type) && n.type === to.type) out.push(`${n.id}->${id} repeats ${n.type}`);
      }
    }
    for (let row = 0; row < REST_ROW; row++) {
      const list = route.filter(n => n.depth === row).flatMap(n => n.next.map(id => [n.lane, byId.get(id).lane]));
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        if (crosses(list[i][0], list[i][1], list[j][0], list[j][1])) out.push(`row ${row} edges cross`);
      }
    }
    if (!route.some(node => node.next.length > 1)) out.push('no fork below the entrance');
    return out;
  }

  function countPaths(route) {
    const byId = new Map(route.map(n => [n.id, n]));
    const memo = new Map();
    const walk = id => {
      if (memo.has(id)) return memo.get(id);
      const n = byId.get(id);
      const v = n.type === 'boss' ? 1 : n.next.reduce((s, x) => s + walk(x), 0);
      memo.set(id, v); return v;
    };
    return route.filter(n => n.depth === 0).reduce((s, n) => s + walk(n.id), 0);
  }

  /**
   * 生成一章路线。
   * @param {number} runSeed 房主建房时的种子（整数）
   * @param {number} stage   章节 0..2
   * @param {object} [opts]  { roomOil: 6, freeTypes: ['shop','boss'] }
   * @returns {Array} 节点：{ id, type, growthMode?, depth, lane, next:[id], branch, oil }
   *   depth = 第几层（0..7），lane = 0..4（2 是主井），branch = 是否在支巷（给 teamBranchOilReduce 用）
   */
  function generate(runSeed, stage = 0, opts = {}) {
    const roomOil = opts.roomOil ?? 6;
    const free = new Set(opts.freeTypes ?? ['shop', 'boss']);
    for (let attempt = 0; attempt < 64; attempt++) {
      const rng = makeRng(hash(runSeed >>> 0, 'route-v5', stage, attempt));
      const nodes = buildGraph(rng);
      if (!assignTypes(nodes, rng)) continue;
      assignGrowthModes(nodes, rng);
      const route = [...nodes.values()]
        .sort((a, b) => a.depth - b.depth || a.lane - b.lane)
        .map(({ prev, ...n }) => ({
          ...n,
          branch: n.lane !== SHAFT,
          oil: free.has(n.type) ? 0 : roomOil,
        }));
      if (!problems(route).length) return route;
    }
    throw new Error(`route-v5: no valid route for seed ${runSeed} stage ${stage}`);
  }

  /** 现在能进哪些房间。path = 本章已通过的节点 id（按顺序）。 */
  function available(route, path = []) {
    if (!path.length) return route.filter(n => n.depth === 0).map(n => n.id);
    const last = route.find(n => n.id === path[path.length - 1]);
    return last ? last.next.slice() : [];
  }

  /** 从当前位置还走得到的节点（画迷雾 / 变暗用）。没走过就是全部。 */
  function reachable(route, path = []) {
    const byId = new Map(route.map(n => [n.id, n]));
    const seen = new Set();
    const stack = path.length ? [path[path.length - 1]] : route.filter(n => n.depth === 0).map(n => n.id);
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of byId.get(id)?.next ?? []) stack.push(next);
    }
    return seen;
  }

  /**
   * 逻辑像素坐标（给画布和节点按钮共用）。
   * width/height 是地图世界的尺寸（会比屏幕高，竖着滚）。
   */
  function layout(route, { width = 220, top = 28, rowGap = 40, laneGap = 40, jitter = 4, seed = 0 } = {}) {
    const cx = Math.round(width / 2);
    const rng = makeRng(hash(seed, 'layout'));
    const pos = {};
    for (const n of route) {
      const j = n.type === 'boss' ? 0 : Math.round((rng() * 2 - 1) * jitter);
      pos[n.id] = { x: cx + (n.lane - SHAFT) * laneGap + j, y: top + n.depth * rowGap + (n.type === 'boss' ? 6 : 0) };
    }
    return { pos, width, height: top + BOSS_ROW * rowGap + 44 };
  }

  return { ROWS, BOSS_ROW, REST_ROW, LANES, SHAFT, GROWTH_MODES, generate, available, reachable, layout, problems, countPaths, hash, makeRng };
});
