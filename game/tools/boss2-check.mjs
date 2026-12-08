// 每章第二位 Boss：Boss 房按种子在两位里二选一（路线图上写着是谁），掘洞鼠后 / 渣甲巨像 / 鸣雷古钟。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const manifest = JSON.parse(read('miner-pixel-v2/manifest.json'));
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const POOL = [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']];

    // 进某一章的 Boss 房；bossId 写进路线图的预览（游戏按它来）
    function enterBoss(seed, stage, players, bossId) {
      initGame(players, false, seed);
      for (const p of getOccupiedPlayers()) p.skipTutorial = true;
      startRun();
      while (ridingLift()) update(1 / 60);
      chapter.stage = stage;
      chapter.route = generateRoute(chapter.runSeed, stage);
      chapter.current = chapter.route.find(n => n.type === 'boss');
      if (bossId) chapter.current.preview = { ...chapter.current.preview, archetype: bossId, archetypeName: World.BOSSES[bossId].name };
      delete chapter.current.training;
      chapter.phase = 'combat';
      startEncounter('boss');
      return { room: encounter.world, b: encounter.world.boss, m: monsters.find(x => x.alive && x.worldBoss) };
    }
    function clearAdds() { for (const x of monsters) if (x.alive && !x.worldBoss) x.alive = false; }
    function frames(n, keep = () => false) {
      for (let i = 0; i < n; i++) {
        if (chapter.phase !== 'combat') return;
        for (const x of monsters) if (x.alive && !x.worldBoss && !keep(x)) x.alive = false;
        update(1 / 60);
      }
    }

    test('路线图上的 Boss 就是进门打的那位；两位都会出现', () => {
      const seen = [new Set(), new Set(), new Set()];
      initGame(1, false, 1);
      for (let seed = 1; seed <= 24; seed++) for (const stage of [0, 1, 2]) {
        const route = generateRoute(seed * 7919, stage);
        const node = route.find(n => n.type === 'boss');
        assert.ok(POOL[stage].includes(node.preview.archetype), node.preview.archetype);
        assert.equal(nodeName(node, true), World.BOSSES[node.preview.archetype].name);
        seen[stage].add(node.preview.archetype);
      }
      for (const [stage, set] of seen.entries()) assert.equal(set.size, 2, '第 ' + (stage + 1) + ' 章');
      for (const stage of [0, 1, 2]) for (const id of POOL[stage]) {
        const { room, m } = enterBoss(31 + stage, stage, 1, id);
        assert.equal(room.boss.id, id);
        assert.equal(m.worldBoss, id);
        assert.equal(stageBossId(stage), id, '本章的 Boss 跟着路线图走');
      }
    });

    test('老存档：路线图上记的原来那位照旧；历史里没记 boss 的当原来那位', () => {
      const { room } = enterBoss(41, 1, 1, 'furnace');
      assert.equal(room.boss.id, 'furnace');
      assert.equal(bossOfEntry({ type: 'boss', stage: 2 }), 'empty_lamp');
      completeNode('测试');
      assert.equal(chapter.history.at(-1).boss, 'furnace', '打完记下是谁');
      assert.equal(runRouteReport().find(s => s.t === 'boss').b, 'furnace');
      assert.equal(codexStepName({ t: 'boss', s: 1, b: 'slag_golem' }), '渣甲巨像');
      assert.equal(codexStepName({ t: 'boss', s: 1 }), '倒灌炉心');
    });

    test('掘洞鼠后：挖窝（不超过人数上限）、窝里钻鼠、钩塌鼠窝掉金矿还晕鼠后', () => {
      const { room, b, m } = enterBoss(51, 0, 1, 'rat_queen');
      const D = World.BOSSES.rat_queen.dens;
      assert.equal(room.boss.spots.dens.length, D.spots);
      assert.equal(room.mechanisms.filter(x => x.kind === 'ratden').length, 0, '开局没有窝');
      for (let k = 0; k < 4; k++) { b.sigT = 0; frames(2); }
      const dens = room.mechanisms.filter(x => x.kind === 'ratden' && !x.state.gone);
      assert.equal(dens.length, D.max[1], '单人最多 ' + D.max[1] + ' 个窝');
      frames(60 * 8, x => x.denId);
      const rats = monsters.filter(x => x.alive && x.denId);
      assert.ok(rats.length >= dens.length, '每个窝都钻出了鼠：' + rats.length);
      for (const den of dens) assert.ok(rats.filter(r => r.denId === den.id).length <= D.perDen, '每窝在外面的鼠有上限');
      assert.ok(rats.every(r => r.worldKind === 'rat'));
      assert.equal(b.denCount, dens.length);
      const [p] = getOccupiedPlayers();
      const before = ores.filter(o => o.alive).length;
      const events = World.Mech.hit(room, dens[0].id, 'hook');
      assert.equal(events[0].type, 'denCollapse');
      applyWorldEvents(events, p);
      assert.ok(dens[0].state.gone);
      assert.ok(b.stunUntil > b.t + 1, '鼠后晕了');
      assert.ok(m.stunUntil > combatTime);
      assert.equal(ores.filter(o => o.alive).length, before + 1, '掉了一块金矿');
      assert.equal(World.Mech.hit(room, dens[0].id, 'ore').length, 0, '塌了的窝不再响应');
      return ' ' + dens.length + ' 个窝、' + rats.length + ' 只鼠';
    });

    test('掘洞鼠后二阶段：每个没塌的窝替她挡 15%，最多挡到 60%', () => {
      const b = World.newBoss('rat_queen', { seed: 3 });
      assert.equal(World.Boss.damageMult(b), 1);
      World.Boss.tick(b, 0.1, { hpRatio: 0.4 });
      World.Boss.setDens(b, 2);
      assert.ok(Math.abs(World.Boss.damageMult(b) - 0.7) < 1e-9);
      World.Boss.setDens(b, 6);
      assert.ok(Math.abs(World.Boss.damageMult(b) - 0.4) < 1e-9);
      const b1 = World.newBoss('rat_queen', { seed: 3 });
      World.Boss.setDens(b1, 3);
      assert.equal(World.Boss.damageMult(b1), 1, '一阶段不挡');
    });

    test('渣甲巨像：普通矿先裂后掉，大矿 / 炸药一下掉；掉下的渣甲块甩回去 ×1.8', () => {
      const { room, b, m } = enterBoss(61, 1, 2, 'slag_golem');
      const A = World.BOSSES.slag_golem.armor;
      assert.equal(b.armor, A.start, '双人开场 ' + A.start + ' 块');
      clearAdds();
      const [p] = getOccupiedPlayers();
      const hp0 = m.hp;
      damageMonster(m, 10, p, null, { burn: 3 });
      assert.equal(b.armor, A.start, '没有 size 的伤害（灼烧）敲不动甲');
      const before = ores.filter(o => o.alive && o.type.worldArmor).length;
      damageMonster(m, 10, p, null, { size: 'small' });
      assert.equal(b.crack, 1, '第一下裂');
      assert.equal(b.armor, A.start);
      damageMonster(m, 10, p, null, { size: 'medium' });
      assert.equal(b.armor, A.start - 1, '第二下掉');
      assert.ok(b.stunUntil > b.t, '掉甲踉跄');
      damageMonster(m, 10, p, null, { size: 'large' });
      assert.equal(b.armor, A.start - 2, '大矿一下掉');
      const chunks = ores.filter(o => o.alive && o.type.worldArmor);
      assert.equal(chunks.length, before + 2, '掉了两块渣甲块');
      assert.ok(chunks.every(o => o.type.value === 0 && o.type.name === '渣甲块'));
      assert.ok(m.hp < hp0);
      // 甲少了伤害高；渣甲块砸 ×1.8
      const bare = World.Boss.damageMult({ ...b, vulnerableUntil: 0 });
      assert.equal(bare, 1);
      assert.ok(Math.abs(World.Boss.damageMult({ ...b, vulnerableUntil: 0 }, { armor: true }) - A.chunkMult) < 1e-9);
      const full = World.newBoss('slag_golem', { seed: 1, players: 2 });
      assert.ok(Math.abs(World.Boss.damageMult(full) - (1 - A.perSlab * A.start)) < 1e-9, '每块挡 15%');
      // 渣甲会长回来，一阶段最多 2 块（单人少 1 块）
      const grow = World.newBoss('slag_golem', { seed: 1, players: 2 });
      grow.armor = 0;
      const sig = [];
      for (let i = 0; i < 600; i++) sig.push(...World.Boss.tick(grow, 0.1, { hpRatio: 1 }).filter(e => e.type === 'bossSignature'));
      assert.ok(sig.length >= 3);
      assert.equal(grow.armor, 2);
      const solo = World.newBoss('slag_golem', { seed: 1, players: 1 });
      assert.equal(solo.armor, A.start - A.soloLess);
      for (let i = 0; i < 600; i++) World.Boss.tick(solo, 0.1, { hpRatio: 1 });
      assert.equal(solo.armor, 1, '单人一阶段最多 1 块');
      return ' 掉了 ' + chunks.length + ' 块';
    });

    test('渣甲块甩回去：飞矿打到巨像带 armor 标记，一下敲掉一块', () => {
      const { b, m } = enterBoss(62, 1, 1, 'slag_golem');
      clearAdds();
      const [p] = getOccupiedPlayers();
      b.armor = 1; b.crack = 0;
      const seen = [];
      const base = World.Boss.armorHit;
      World.Boss.armorHit = (bb, info) => { seen.push(info); return base(bb, info); };
      try {
        launchMine(p, worldArmorChunk(), null, Math.atan2(m.y - p.y, m.x - p.x), p.x, p.y + 30, false, true);
        for (let i = 0; i < 240 && b.armor; i++) update(1 / 60);
      } finally { World.Boss.armorHit = base; }
      assert.ok(seen.some(info => info.armor), '飞矿带上了渣甲块标记');
      assert.equal(b.armor, 0, '一下敲掉');
    });

    test('鸣雷古钟：钟响把伸出去的钩子震回来、钩着的矿掉在原地、每人挨一下电', () => {
      const { room, b, m } = enterBoss(71, 2, 2, 'storm_bell');
      clearAdds();
      assert.equal(room.mechanisms.filter(x => x.chime).length, World.BOSSES.storm_bell.chimes.count);
      const [p, q] = getOccupiedPlayers();
      b.sigT = 0;
      frames(1);
      assert.ok(b.toll, '开始蓄力');
      const at = b.toll.at;
      while (b.t < at - 0.15) frames(1);
      // 钟响前一刻钩住一块矿往回拉
      const ore = placeOre(p.x, p.y + 260, worldOreType('small_common'), true);
      p.sweepPhase = sweepPhaseFor(Math.PI / 2);
      castHook(p);
      catchHookOre(p, p.hook, ore);
      assert.equal(p.hook.state, 'reel');
      const oil = [p.oil, q.oil];
      let rang = false;
      for (let i = 0; i < 60 * 4 && !rang; i++) { frames(1); rang = !b.toll; }
      assert.ok(rang && b.t >= at - 0.05, '到点就响');
      assert.ok(!p.hook || p.hook.state === 'return', '钩子震回来了');
      assert.ok(!p.hook?.carrying, '钩着的矿掉了');
      assert.ok(ores.some(o => o.alive && o.type === ore.type), '矿掉回场上');
      assert.ok(p.oil < oil[0] && q.oil < oil[1], '每人挨电');
    });

    test('鸣雷古钟：钟响前敲场边警钟抵掉这一声，大钟晕 2 秒、多吃 50%；晕着时钟声往后推', () => {
      const { room, b, m } = enterBoss(72, 2, 1, 'storm_bell');
      clearAdds();
      const [p] = getOccupiedPlayers();
      b.sigT = 0;
      frames(1);
      assert.ok(b.toll);
      const chime = room.mechanisms.find(x => x.chime);
      const events = World.Mech.hit(room, chime.id, 'hook');
      assert.equal(events[0].type, 'bellRing');
      assert.ok(events[0].resonate);
      applyWorldEvents(events, p);
      assert.equal(b.toll, null, '抵掉了');
      assert.ok(b.stunUntil >= b.t + 1.9 && b.vulnerableUntil >= b.t + 1.9, '晕 2 秒、多吃伤害');
      assert.ok(Math.abs(World.Boss.damageMult(b) - 1.5) < 1e-9);
      assert.equal(World.Mech.hit(room, chime.id, 'hook')[0].type, 'bellDull', '警钟有冷却');
      assert.equal(World.BOSSES.storm_bell.chimes.cooldown, 8);
      // 晕着的时候钟声不响，醒来后至少再等 0.8 秒
      const s = World.newBoss('storm_bell', { seed: 2 });
      s.sigT = 0; World.Boss.tick(s, 0.1, { hpRatio: 1 });
      const at = s.toll.at;
      World.Boss.stun(s, 5);
      assert.ok(s.toll.at >= s.stunUntil + 0.8 && s.toll.at > at);
    });

    test('鸣雷古钟二阶段左右乱荡', () => {
      const { b, m } = enterBoss(73, 2, 1, 'storm_bell');
      clearAdds();
      m.hp = m.maxHp * 0.4;
      const xs = new Set();
      for (let i = 0; i < 60 * 6; i++) { frames(1); xs.add(Math.round(m.x)); }
      assert.equal(b.phase, 1);
      assert.ok(Math.max(...xs) - Math.min(...xs) > 120, '荡开 ' + (Math.max(...xs) - Math.min(...xs)) + ' 像素');
    });

    test('图鉴：6 位 Boss 按章排；新 Boss 和机关都有图', () => {
      const html = codexBossTab({ bosses: {}, beaten: {} });
      assert.equal((html.match(/data-codex-sprite="/g) ?? []).length, 6);
      const order = [...html.matchAll(/data-codex-sprite="([a-z_]+)"/g)].map(x => x[1]);
      assert.deepEqual(order.map(id => World.BOSSES[id].chapter), [0, 0, 1, 1, 2, 2]);
      for (const id of ['rat_queen', 'slag_golem', 'storm_bell']) {
        assert.ok(MANIFEST.monsters[id]?.idle && MANIFEST.monsters[id]?.windup && MANIFEST.monsters[id]?.hit, id + ' 有图');
        assert.ok(World.BOSSES[id].intro && World.BOSSES[id].hint, id + ' 有介绍');
      }
      assert.ok(MANIFEST.devices.nest?.idle && MANIFEST.devices.armor?.idle, '鼠窝和渣甲有图');
      assert.equal(World.MECHANISMS.ratden.art, 'nest');
    });

    test('联机同步：新 Boss 的状态都在 encounter.world 里', () => {
      for (const [stage, id] of [[0, 'rat_queen'], [1, 'slag_golem'], [2, 'storm_bell']]) {
        const { room, b } = enterBoss(81 + stage, stage, 2, id);
        b.sigT = 0;
        frames(2);
        const copy = JSON.parse(JSON.stringify(room));
        assert.equal(copy.boss.id, id);
        if (id === 'slag_golem') assert.equal(copy.boss.armor, b.armor);
        if (id === 'storm_bell') assert.deepEqual(copy.boss.toll, b.toll);
        if (id === 'rat_queen') assert.ok(copy.mechanisms.some(x => x.kind === 'ratden'));
      }
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, MANIFEST: manifest }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}
if (failed) process.exit(1);
console.log('boss2-check: all OK');
