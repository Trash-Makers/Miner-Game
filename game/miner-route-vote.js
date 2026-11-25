/* 深坑掘金团 · 全队选路「甩钩拔河」+ 全员准备
 * 联机时地图页不再由房主一个人选：每人把钩子甩到一个岔口上往回拉，拉得最多的岔口胜出。
 *   - 出钩 0.6 秒才挂上，挂上后每秒给这个岔口加「拉力」。拉过去的距离不会退回，换岔口只是以后的力换地方。
 *   - 拉力 = 1 + 0.5 ×（角色拉力 − 1）：重锤 1.2、猎脉 0.9、其余 1。倒地的人也能拉，只有一半力。
 *   - 咬牙拉：花 3 灯油，当前岔口立刻 +4。每次冷却 1.5 秒，一次选路最多 3 次，拉完至少剩 10 灯油。
 *   - 15 秒结算。前两名差距在 20% 以内就加 5 秒，最多到 30 秒；到 30 秒谁领先谁赢，
 *     几乎打平（差不到 1）才按保底顺序：发育 > 未知 > 商店 > 营火 > 神殿 > 灯室 > 精英 > Boss。
 *   - 全员挂在同一个岔口 1 秒后直接出发。只有一个岔口时，全员挂上或 4 秒后出发。
 *   - 上一次拉输的人（钩子挂在落选岔口上的）这次「先手」：第一次挂上时直接多 3 秒的力。
 * 全员准备（ReadyCheck）：开始挑战、继续、离开商店这类按钮，人人都能点；全员点了就走，
 * 房主在 8 秒后可以强制出发，防止有人挂机卡住队伍。
 * 纯数据，不碰 DOM：浏览器挂 globalThis.MinerRouteVote，服务端 import / require。只用 dt 推进，同输入同结果。
 * 作者：黄金矿工bot（claude），2026-11-25。数值改动请先找 claude。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MinerRouteVote = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TUNING = {
    window: 15,          // 基础时长（秒）
    extend: 5,           // 每次加时
    cap: 30,             // 最长
    closeRatio: 0.8,     // 第二名 ≥ 第一名 × 0.8 算「咬着」
    castTime: 0.6,       // 出钩到挂上
    downedPull: 0.5,     // 倒地拉力倍率
    pullWeight: 0.5,     // 角色拉力只算一半差值
    headStart: 3,        // 先手：多 3 秒的力
    unanimousGrace: 1,   // 全员同一岔口后再等 1 秒
    singleWait: 4,       // 只有一个岔口时最多等 4 秒
    tieGap: 1,           // 30 秒时前两名差不到 1 才算打平
    heave: { oil: 3, pull: 4, cooldown: 1.5, max: 3, minOil: 10 },
  };
  const FALLBACK = ['growth', 'mystery', 'shop', 'camp', 'shrine', 'reliquary', 'elite', 'boss'];
  const SHAFT = 2;
  const r3 = v => Math.round(v * 1000) / 1000;

  /** 角色拉力 → 选路拉力。hookPull = p.hookProfile.pull（重锤 1.4、猎脉 0.8、其余 1）。 */
  function pullOf({ hookPull = 1, downed = false } = {}) {
    const base = 1 + TUNING.pullWeight * ((Number.isFinite(hookPull) ? hookPull : 1) - 1);
    return r3(Math.max(0.25, base) * (downed ? TUNING.downedPull : 1));
  }

  /**
   * 开一次选路。
   * @param {Array} candidates [{ id, type, lane }]，就是 RouteV5.available() 对应的节点
   * @param {Array} voters     [{ slot, hookPull, downed, headStart }]，headStart 用上次 result.losers 判断
   */
  function create(candidates, voters) {
    if (!Array.isArray(candidates) || !candidates.length) throw new Error('route-vote: no candidates');
    return {
      t: 0,
      window: TUNING.window,
      extended: 0,
      candidates: candidates.map(({ id, type, lane }) => ({ id, type: type ?? 'growth', lane: lane ?? SHAFT })),
      scores: Object.fromEntries(candidates.map(c => [c.id, 0])),
      ropes: voters.map(newRope),
      unanimousFor: 0,
      result: null,
      events: [],   // 本帧发生的事，给音效 / 动画用：{ type: 'cast'|'latch'|'heave'|'extend'|'done', slot?, id? }
    };
  }

  function newRope(voter) {
    return {
      slot: voter.slot, pull: pullOf(voter), target: null, castLeft: 0, latched: false,
      heaves: 0, heaveCd: 0, headStart: Boolean(voter.headStart), gone: false,
    };
  }

  const rope = (vote, slot) => vote.ropes.find(r => r.slot === slot && !r.gone);
  const isCandidate = (vote, id) => vote.candidates.some(c => c.id === id);

  /** 把钩子甩向一个岔口（点节点或按 1~4）。换岔口会重新出钩。 */
  function cast(vote, slot, id) {
    const r = rope(vote, slot);
    if (vote.result) return { ok: false, reason: 'done' };
    if (!r) return { ok: false, reason: 'no-voter' };
    if (!isCandidate(vote, id)) return { ok: false, reason: 'bad-node' };
    if (r.target === id) return { ok: false, reason: 'same' };
    r.target = id;
    r.latched = false;
    r.castLeft = TUNING.castTime;
    vote.events.push({ type: 'cast', slot, id });
    return { ok: true };
  }

  /** 咬牙拉。oil = 这个人现在的灯油。成功时游戏扣 oilCost 灯油。 */
  function heave(vote, slot, oil) {
    const r = rope(vote, slot);
    const H = TUNING.heave;
    if (vote.result) return { ok: false, reason: 'done' };
    if (!r) return { ok: false, reason: 'no-voter' };
    if (!r.latched) return { ok: false, reason: 'not-latched' };
    if (r.heaves >= H.max) return { ok: false, reason: 'max' };
    if (r.heaveCd > 0) return { ok: false, reason: 'cooldown' };
    if (!(oil - H.oil >= H.minOil)) return { ok: false, reason: 'oil' };
    r.heaves++;
    r.heaveCd = H.cooldown;
    vote.scores[r.target] = r3(vote.scores[r.target] + H.pull);
    vote.events.push({ type: 'heave', slot, id: r.target });
    return { ok: true, oilCost: H.oil };
  }

  /** 有人断线 / 离开：不再等他，他已经拉过去的力保留。 */
  function drop(vote, slot) {
    const r = rope(vote, slot);
    if (r) {
      r.gone = true;
      r.target = null;
      r.latched = false;
      r.castLeft = 0;
    }
  }

  function join(vote, voter) {
    if (vote.result) return;
    const r = vote.ropes.find(r => r.slot === voter.slot);
    if (r) {
      r.gone = false;
      r.pull = pullOf(voter);
    } else vote.ropes.push(newRope(voter));
  }

  function standings(vote) {
    return vote.candidates
      .map(c => ({
        id: c.id, type: c.type, lane: c.lane,
        score: vote.scores[c.id],
        ropes: vote.ropes.filter(r => !r.gone && r.target === c.id).map(r => ({
          slot: r.slot, latched: r.latched, reach: 1 - r.castLeft / TUNING.castTime,
        })),
      }))
      .sort((a, b) => b.score - a.score || priority(a) - priority(b));
  }

  function priority(c) {
    const i = FALLBACK.indexOf(c.type);
    return (i < 0 ? FALLBACK.length : i) * 100 + Math.abs(c.lane - SHAFT) * 10 + c.lane;
  }

  function finish(vote, id, reason) {
    vote.result = {
      winner: id,
      reason,
      at: r3(vote.t),
      extended: vote.extended,
      // 拉输的人：钩子挂在别的岔口上。没出钩的人不算。
      losers: vote.ropes.filter(r => !r.gone && r.target && r.target !== id).map(r => r.slot),
      scores: { ...vote.scores },
    };
    vote.events.push({ type: 'done', id });
    return vote.result;
  }

  /** 推进 dt 秒。结束后 vote.result 有值（也作为返回值）。每帧开始前游戏应清空 vote.events。 */
  function tick(vote, dt) {
    if (vote.result) return vote.result;
    if (!(dt > 0)) return null;
    const step = Math.min(dt, 0.25);
    let left = dt;
    while (left > 1e-9 && !vote.result) {
      const d = Math.min(step, left);
      left -= d;
      advance(vote, d);
    }
    return vote.result;
  }

  function advance(vote, d) {
    vote.t = r3(vote.t + d);
    const active = vote.ropes.filter(r => !r.gone);
    let latchedThisStep = false;
    for (const r of active) {
      r.heaveCd = Math.max(0, r3(r.heaveCd - d));
      if (!r.target) continue;
      if (!r.latched) {
        r.castLeft = r3(r.castLeft - d);
        if (r.castLeft > 1e-9) continue;
        r.latched = true;
        latchedThisStep = true;
        r.castLeft = 0;
        vote.events.push({ type: 'latch', slot: r.slot, id: r.target });
        if (r.headStart) {
          vote.scores[r.target] = r3(vote.scores[r.target] + TUNING.headStart * r.pull);
          r.headStart = false;
        }
        continue; // 挂上的这一帧不算拉力，和别人同起跑
      }
      vote.scores[r.target] = r3(vote.scores[r.target] + r.pull * d);
    }

    // 全员挂在同一个岔口
    const targets = new Set(active.map(r => r.latched ? r.target : null));
    if (active.length && targets.size === 1 && !targets.has(null)) {
      if (!latchedThisStep) vote.unanimousFor = r3(vote.unanimousFor + d);
      if (vote.unanimousFor >= TUNING.unanimousGrace) return finish(vote, [...targets][0], 'unanimous');
    } else vote.unanimousFor = 0;

    if (vote.candidates.length === 1 && vote.t >= TUNING.singleWait) return finish(vote, vote.candidates[0].id, 'single');
    if (!active.length) return finish(vote, fallbackPick(vote, vote.candidates), 'empty');
    if (vote.t + 1e-9 < vote.window) return null;

    const [first, second] = standings(vote);
    if (first.score <= 0) return finish(vote, fallbackPick(vote, vote.candidates), 'empty');
    const close = second && second.score > 0 && second.score >= TUNING.closeRatio * first.score;
    if (!close) return finish(vote, first.id, 'timer');
    if (vote.window + 1e-9 < TUNING.cap) {
      vote.window = Math.min(TUNING.cap, vote.window + TUNING.extend);
      vote.extended++;
      vote.events.push({ type: 'extend', window: vote.window });
      return null;
    }
    // 30 秒到了：还有领先就按领先走，几乎打平（差不到 1 秒的力）才按保底顺序
    if (first.score - second.score >= TUNING.tieGap) return finish(vote, first.id, 'overtime');
    return finish(vote, fallbackPick(vote, [first, second]), 'fallback');
  }

  function fallbackPick(vote, list) {
    return list.slice().sort((a, b) => priority(a) - priority(b))[0].id;
  }

  /** 给界面画的东西：每个岔口的分数占比、谁的钩子挂在哪、还剩几秒、是不是加时。 */
  function view(vote, slot) {
    const rows = standings(vote);
    const total = rows.reduce((s, r) => s + r.score, 0);
    const mine = rope(vote, slot);
    const window = vote.candidates.length === 1 ? TUNING.singleWait : vote.window;
    return {
      timeLeft: Math.max(0, r3(window - vote.t)),
      window,
      extended: vote.extended,
      nodes: vote.candidates.map(c => {
        const row = rows.find(r => r.id === c.id);
        return { id: c.id, score: row.score, share: total ? r3(row.score / total) : 0, ropes: row.ropes, leading: rows[0].id === c.id && row.score > 0 };
      }),
      me: mine ? {
        target: mine.target, latched: mine.latched, heavesLeft: TUNING.heave.max - mine.heaves,
        heaveCd: mine.heaveCd, headStart: mine.headStart, pull: mine.pull,
      } : null,
      result: vote.result,
    };
  }

  // ---------------------------------------------------------------- 全员准备
  const READY = { forceAfter: 8 };

  /** voters = 要等的 slot 列表；leader = 房主 slot。 */
  function createReady(action, voters, leader) {
    return { action, t: 0, leader, ready: Object.fromEntries(voters.map(s => [s, false])), gone: [], done: false, forced: false };
  }

  function waitingOn(check) {
    return Object.keys(check.ready).map(Number).filter(s => !check.ready[s] && !check.gone.includes(s));
  }

  /** 有人点了这个按钮。房主在 forceAfter 秒后再点一次 = 强制出发。返回 true 表示可以走了。 */
  function pressReady(check, slot) {
    if (check.done) return true;
    if (!(slot in check.ready)) return false;
    if (check.ready[slot] && slot === check.leader && check.t >= READY.forceAfter) {
      check.done = true;
      check.forced = waitingOn(check).length > 0;
      return true;
    }
    check.ready[slot] = true;
    if (!waitingOn(check).length) check.done = true;
    return check.done;
  }

  function dropReady(check, slot) {
    if (!check.gone.includes(slot)) check.gone.push(slot);
    if (!waitingOn(check).length) check.done = true;
    return check.done;
  }

  function tickReady(check, dt) {
    if (!check.done && dt > 0) check.t = r3(check.t + dt);
    return check.done;
  }

  function readyView(check, slot) {
    const total = Object.keys(check.ready).length - check.gone.length;
    const waiting = waitingOn(check);
    return {
      readyCount: total - waiting.length, total, waiting,
      mine: Boolean(check.ready[slot]),
      canForce: slot === check.leader && check.ready[slot] && check.t >= READY.forceAfter && waiting.length > 0,
      forceIn: Math.max(0, r3(READY.forceAfter - check.t)),
    };
  }

  return {
    TUNING, FALLBACK, READY,
    pullOf, create, cast, heave, drop, join, tick, standings, view, priority,
    createReady, pressReady, dropReady, tickReady, readyView, waitingOn,
  };
});
