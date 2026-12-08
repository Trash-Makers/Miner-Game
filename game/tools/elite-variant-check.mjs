// 精英变体：每章两种，精英房的头领带一种（代替以前的冠军词缀）。
//   第 1 章：打洞（钻地躲伤害再往前冒）、鼠王（叫矿鼠）
//   第 2 章：熔壳（没着火减伤 40%）、回炉（给身边的怪回血）
//   第 3 章：闪身（预告后横跳）、雷甲（3 层，每层挡一下的 70%，电一下打掉一层）
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const draw = read('miner-world-draw.js');
const sfx = read('gold-miner-sound-engine.js');

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerUIv5 = { highlight: s => s };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const V = World.ELITE_VARIANTS;
    // 一个人进第 stage 章的精英房，清掉出怪导演刷的怪，只留自己放的
    function room(stage) {
      initGame(1, false, 4242 + stage);
      const p = slots[0].player;
      configureMiner(p, 'character', 'hammer');
      chapter.stage = stage; chapter.phase = 'map';
      chapter.current = { id: 'ev', type: 'elite', growthMode: 'hunt' };
      startEncounter('elite', 'hunt');
      monsters.length = 0;
      p.oil = p.maxOil = 500;
      return p;
    }
    function elite(kind, variant, at = {}) {
      return spawnWorldMonster({ kind, elite: true, champion: null, variant, x: at.x ?? 540, y: at.y ?? 520, wave: 0, lane: 0 });
    }
    // 只推这几只怪的时间，不让出怪导演插手
    function run(sec, list = monsters) {
      const dt = 1 / 60;
      for (let i = 0; i < Math.round(sec * 60); i++) {
        combatTime += dt;
        encounter.world.time = (encounter.world.time ?? 0) + dt;
        for (const m of [...list]) updateMonster(m, dt, 1, []);
      }
    }

    test('6 种变体，每章 2 种，名字、颜色、说明都有', () => {
      const ids = Object.keys(V);
      assert.equal(ids.length, 6);
      for (const ch of [0, 1, 2]) assert.equal(ids.filter(id => V[id].chapter === ch).length, 2, '第 ' + (ch + 1) + ' 章 2 种');
      for (const id of ids) {
        assert.ok(V[id].name && V[id].color && V[id].desc, id);
        assert.ok(V[id].desc.length <= 44, id + ' 说明不超过 44 字');
        assert.ok(!World.CHAMPIONS[id], id + ' 不和冠军词缀重名');
      }
      // 每章每种精英头领都至少能带一种（飞的、钻地的不打洞）
      for (const [kind, chs] of World.ELITE_LEADERS) for (const ch of chs) {
        assert.ok(World.variantsOf(ch, kind).length >= 1, kind + ' 第 ' + (ch + 1) + ' 章有变体');
      }
      assert.ok(!World.variantsOf(0, 'bat').includes('burrow') && !World.variantsOf(0, 'mole').includes('burrow'));
    });

    test('精英房头领都带本章的变体，两种都会出；出怪事件把变体带下去', () => {
      for (const ch of [0, 1, 2]) {
        const seen = new Set();
        for (let seed = 1; seed <= 40; seed++) {
          const g = World.generateRoom({ seed, chapter: ch, room: 'elite', players: 1 + seed % 4 });
          const leaders = g.plan.waves.flatMap(w => w.squads.flatMap(q => q.members.filter(m => m.elite)));
          for (const m of leaders) {
            assert.ok(m.variant && V[m.variant].chapter === ch, '头领带本章变体');
            assert.equal(m.champion, null, '带变体就不再给冠军词缀');
            seen.add(m.variant);
          }
          if (seed === 1) {
            const d = World.newDirector(g.plan);
            const spawns = [];
            for (let i = 0; i < 60 * 60 && spawns.length < g.plan.total; i++) {
              for (const e of World.Director.tick(d, 1 / 60, { aliveCount: 0, aliveThreat: 0, maxConcurrent: 99, mouths: g.mouths.map(m => m.id), plugged: [] })) {
                if (e.type === 'spawn') spawns.push(e);
              }
            }
            assert.ok(spawns.some(e => e.elite && e.variant && V[e.variant]), '出怪事件带着变体');
          }
        }
        assert.equal(seen.size, 2, '第 ' + (ch + 1) + ' 章两种都出过：' + [...seen]);
      }
    });

    test('出场：记下变体、雷甲满 3 层；打死给的金币和冠军精英一样；鼠王叫的鼠不给钱', () => {
      const p = room(2);
      const m = elite('digger', 'plates');
      assert.equal(m.variant, 'plates');
      assert.equal(m.plates, 3);
      const gold = p.gold;
      damageMonster(m, m.hp * 10, p);
      assert.ok(!m.alive);
      const variantGold = p.gold - gold;
      // 同样的普通精英（没变体）少拿冠军那份
      const plain = elite('digger', null);
      const g2 = p.gold;
      damageMonster(plain, plain.hp * 10, p);
      assert.ok(variantGold > p.gold - g2, '变体多给冠军金币：' + variantGold + ' vs ' + (p.gold - g2));
      const rat = spawnWorldMonster({ kind: 'rat', x: 300, y: 400, noGold: true, wave: 0, lane: 0 });
      const before = p.gold;
      damageMonster(rat, 999, p);
      assert.equal(p.gold, before, '叫来的鼠不给钱');
    });

    test('打洞：离得远才钻，钻下去 1.4 秒摸不着也不动，冒出来往前 ≤70 但不冒到脸上；定住钻不了', () => {
      const p = room(0);
      const m = elite('digger', 'burrow', { x: p.x, y: H - 40 });
      assert.ok(Math.abs(m.variantAt - combatTime - 8) < 1e-6, '出生 8 秒后第一次钻');
      run(0.2);
      m.variantAt = combatTime;
      run(1 / 60);
      assert.ok(m.burrowUntil > combatTime && m.worldIntangible, '钻进土里');
      const sx = m.x, sy = m.y;
      run(1.0);
      assert.equal(m.x, sx); assert.equal(m.y, sy);
      assert.ok(m.worldIntangible);
      const d0 = Math.hypot(p.x - m.x, p.y - m.y);
      run(0.5);
      assert.ok(!m.burrowUntil && !m.worldIntangible, '冒出来了');
      const moved = Math.hypot(m.x - sx, m.y - sy), d1 = Math.hypot(p.x - m.x, p.y - m.y);
      assert.ok(moved > 30 && d1 < d0, '往前冒了 ' + moved.toFixed(0));
      assert.ok(Math.abs(m.variantAt - combatTime - 8) < 0.2, '下一次 8 秒后');
      // 贴脸不钻
      m.x = p.x; m.y = p.y + p.r + m.r + 60; m.state = 'approach'; m.variantAt = combatTime;
      run(1 / 60);
      assert.ok(!m.burrowUntil, '离得近不钻');
      // 定住不钻
      m.x = p.x; m.y = H - 40; m.state = 'approach'; m.variantAt = combatTime;
      rootMonster(m, 2, p);
      run(1);
      assert.ok(!m.burrowUntil, '定住不钻');
      return '（冒出 ' + moved.toFixed(0) + ' 远）';
    });

    test('鼠王：每 7 秒叫 2 只矿鼠，最多同时 4 只、总共 10 只；打断重新计时', () => {
      const p = room(0);
      const m = elite('digger', 'ratcall', { x: 540, y: 500 });
      const kids = () => monsters.filter(o => o.alive && o.parentId === m.id);
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.equal(kids().length, 2);
      assert.ok(kids().every(o => o.worldKind === 'rat' && o.noGold));
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.equal(kids().length, 4);
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.equal(kids().length, 4, '同时最多 4 只');
      for (const o of kids()) o.alive = false;
      for (let i = 0; i < 5; i++) { m.variantAt = combatTime; updateEliteVariant(m, [p]); for (const o of kids()) o.alive = false; }
      assert.equal(m.called, 10, '总共 10 只就不叫了');
      // 打断：计时从头算
      m.state = 'windup'; m.variantAt = combatTime + 1;
      interruptMonster(p, m);
      assert.ok(Math.abs(m.variantAt - combatTime - 7) < 1e-6, '打断后 7 秒');
    });

    test('熔壳：没着火只吃 60% 伤害，挂上燃烧吃满', () => {
      const p = room(1);
      const m = elite('digger', 'magma');
      const hp = m.hp = m.maxHp = 5000;
      assert.equal(damageMonster(m, 100, p), 60);
      addBurn(m, p, 3);
      assert.equal(damageMonster(m, 100, p), 100);
      assert.equal(m.hp, hp - 160);
    });

    test('回炉：每 5 秒给 140 内的怪（连自己）回 6% 血，远的不回；定住、打断都重新计时', () => {
      const p = room(1);
      const m = elite('digger', 'mender', { x: 540, y: 500 });
      const near = spawnWorldMonster({ kind: 'digger', x: 600, y: 500, wave: 0, lane: 0 });
      const far = spawnWorldMonster({ kind: 'digger', x: 900, y: 500, wave: 0, lane: 0 });
      for (const o of [m, near, far]) o.hp = Math.round(o.maxHp / 2);
      const hp = [m.hp, near.hp, far.hp];
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.equal(m.hp - hp[0], Math.round(m.maxHp * 0.06));
      assert.equal(near.hp - hp[1], Math.round(near.maxHp * 0.06));
      assert.equal(far.hp, hp[2], '140 外不回');
      assert.ok(Math.abs(m.variantAt - combatTime - 5) < 1e-6);
      // 定住：一直推后
      rootMonster(m, 3, p);
      m.variantAt = combatTime;
      const h = m.hp;
      updateEliteVariant(m, [p]);
      assert.equal(m.hp, h, '定住时不回');
      assert.ok(m.variantAt - combatTime >= 5 - 1e-6, '定住重新计时');
      // 打断
      m.rootedUntil = 0; m.state = 'windup'; m.variantAt = combatTime + 1;
      interruptMonster(p, m);
      assert.ok(Math.abs(m.variantAt - combatTime - 5) < 1e-6, '打断重新计时');
    });

    test('闪身：先在落点亮圈 0.6 秒，再横跳 ~110；不落在矿工身上、不贴平台；预告时被定住就取消', () => {
      const p = room(2);
      const m = elite('digger', 'blink', { x: 540, y: 420 });
      m.targetSlot = p.slot;
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.ok(m.blinkTo, '选好落点');
      const to = { ...m.blinkTo }, from = { x: m.x, y: m.y };
      assert.ok(Math.hypot(to.x - from.x, to.y - from.y) >= 55, '跳得够远');
      assert.ok(to.y >= PLATFORM_Y + 90 - 1e-6, '离平台至少 90');
      assert.ok(Math.hypot(to.x - p.x, to.y - p.y) >= p.r + m.r + 40, '不落在矿工身上');
      combatTime += 0.3;
      updateEliteVariant(m, [p]);
      assert.equal(m.x, from.x, '预告时还没跳');
      combatTime += 0.31;
      updateEliteVariant(m, [p]);
      assert.equal(m.x, to.x); assert.equal(m.y, to.y);
      assert.ok(!m.blinkTo && Math.abs(m.variantAt - combatTime - 6) < 1e-6, '6 秒后再闪');
      // 预告中被定住：取消
      m.variantAt = combatTime;
      updateEliteVariant(m, [p]);
      assert.ok(m.blinkTo);
      const at = { x: m.x, y: m.y };
      rootMonster(m, 1, p);
      combatTime += 0.7;
      updateEliteVariant(m, [p]);
      assert.ok(!m.blinkTo && m.x === at.x && m.y === at.y, '定住就闪不了');
      return '（跳了 ' + Math.hypot(to.x - from.x, to.y - from.y).toFixed(0) + ' 远）';
    });

    test('雷甲：每层挡一下的 70%，电一下打掉 1 层且伤害吃满，燃烧不掉甲，6 秒长回 1 层', () => {
      const p = room(2);
      const m = elite('digger', 'plates');
      m.hp = m.maxHp = 5000;
      assert.equal(damageMonster(m, 100, p), 30);
      assert.equal(m.plates, 2);
      zap(p, m, 50);
      assert.equal(m.plates, 1, '电掉一层');
      assert.equal(m.maxHp - m.hp, 30 + 50, '电的那下吃满');
      addBurn(m, p, 5);
      m.burnDueAt = combatTime;
      tickBurn(m);
      assert.equal(m.plates, 1, '燃烧不掉甲');
      assert.equal(damageMonster(m, 100, p), 30);
      assert.equal(m.plates, 0);
      assert.equal(damageMonster(m, 100, p), 100, '没甲吃满');
      updateEliteVariant(m, [p]);
      combatTime += 6.01;
      updateEliteVariant(m, [p]);
      assert.equal(m.plates, 1, '6 秒长回一层');
    });

    test('悬停信息写着变体名和说明；画面和音效都接上了', () => {
      room(2);
      const m = elite('digger', 'plates');
      const info = monsterTipInfo(m);
      assert.ok(info.tags.some(t => t.text === '雷甲'), JSON.stringify(info.tags));
      assert.ok(info.tags.some(t => t.text === '雷甲 3'));
      assert.ok(info.champ.startsWith('雷甲：'), info.champ);
      assert.ok(${JSON.stringify(draw)}.includes('function drawEliteVariantMark'));
      for (const k of ['burrowDown(', 'burrowUp(', 'blink(', 'mend(', 'plateCrack(']) assert.ok(${JSON.stringify(sfx)}.includes(k), k);
    });

    test('图鉴：画面上的变体记下来，怪物页下面列 6 种，见过的写说明', () => {
      room(1);
      elite('digger', 'magma');
      chapter.phase = 'combat';
      const found = codexSightings();
      assert.deepEqual(found.variants, ['magma']);
      const store = emptyCodex();
      assert.equal(mergeCodex(store, found, 123) >= 2, true);
      assert.equal(store.variants.magma, 123);
      const html = codexVariantList(store);
      assert.ok(html.includes('精英变体 <small>1/6'), html.slice(0, 120));
      assert.ok(html.includes(V.magma.desc));
      assert.equal((html.match(/codex-variant is-dim/g) ?? []).length, 5);
      assert.ok(codexMonsterTab(store).includes('codex-variants'));
    });

    results;
  `,
].join('\n;\n'), { filename: 'elite-variant-check' });

const context = createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, console });
const results = game.runInContext(context);
let failed = 0;
for (const [name, error, note] of results) {
  if (error) { failed++; console.log('✗ ' + name + '\n' + error); } else console.log('✓ ' + name + note);
}
console.log(failed ? `${failed} 项没过` : `elite-variant-check 全过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
