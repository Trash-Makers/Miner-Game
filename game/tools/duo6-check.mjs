// 6 组新关键词联动：连环雷（爆破+弹射）、钉枪（截击+锚定）、铁灯（重击+护灯）、镇魂（引魂+锚定）、
// 赊血（信贷+血契）、手气（赌运+连钩）。两边关键词都凑到 2 件自动生效；关键词说明里列出能组的联动；新亮起时弹木牌。
// 在 node:vm 里跑游戏原文件（不画画面、不读写本地存档）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const css = read('ui-v5/game.css');

const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png', gearIcon: k => '<i data-icon="' + k + '"></i>' };
    globalThis.MinerUIv5 = { highlight: s => s };
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const NEW = ['duo_blastbounce', 'duo_snipeanchor', 'duo_heavylamp', 'duo_soulanchor', 'duo_debtblood', 'duo_luckcombo'];
    // 每个关键词挑不同部位的低阶装备（终阶算 2 件，不用）
    function gearFor(kw, used) {
      const ids = Object.keys(V4.GEAR).filter(id => V5.kwOf(id) === kw && V4.GEAR[id].kind === 'P' && V4.GEAR[id].tier < 4);
      const out = [];
      for (const id of ids) {
        const slot = V5.slotOf(id);
        const room = slot === 'charm' ? 2 : 1;
        if ((used[slot] ?? 0) >= room) continue;
        used[slot] = (used[slot] ?? 0) + 1;
        out.push(id);
        if (out.length === 2) break;
      }
      assert.equal(out.length, 2, kw + ' 找得到两件不同部位的装备');
      return out;
    }
    // 一个人，穿上给定关键词各 2 件，进一间正式房
    function miner(keys = [], character = 'hammer') {
      initGame(1, false, 105);
      const p = slots[0].player;
      configureMiner(p, 'character', character);
      const used = {};
      for (const kw of keys) for (const id of gearFor(kw, used)) giveItem(p, id);
      chapter.current = { id: 'duo6', type: 'growth', growthMode: 'timed' };
      startEncounter('growth', 'timed');
      monsters.length = 0;
      p.oil = p.maxOil = 200;
      return p;
    }
    let foeId = 0;
    function foe(p, extra = {}) {
      const m = { x: p.x + 40, y: p.y + 160, r: 16, id: 'f' + ++foeId, alive: true, hp: 5000, maxHp: 5000, rank: 'normal', kind: 'melee',
        state: 'approach', windup: 0, windupMax: 60, status: {}, rootedUntil: 0, slowedUntil: 0, interruptImmuneUntil: 0, ownerSlot: p.slot, ...extra };
      monsters.push(m);
      return m;
    }
    const rooted = m => m.rootedUntil > combatTime;

    test('6 组新联动登记好了：名字、说明、隐藏装备，关键词对不重复，12 个关键词都至少有一组', () => {
      const all = Object.entries(V5.DUOS);
      assert.equal(all.length, 12);
      for (const k of NEW) {
        const d = V5.DUOS[k];
        assert.ok(d && d.name && d.text, k);
        assert.equal(d.keys.length, 2);
        for (const kw of d.keys) assert.ok(V5.KEYWORDS[kw], kw);
        assert.ok(ITEMS['v5_' + k]?.hidden, k + ' 注册成隐藏装备');
        assert.ok(d.text.length <= 40, k + ' 说明不超过 40 字');
      }
      const pairs = all.map(([, d]) => [...d.keys].sort().join('+'));
      assert.equal(new Set(pairs).size, pairs.length, '没有两组用同一对关键词');
      const names = all.map(([, d]) => d.name);
      assert.equal(new Set(names).size, names.length, '名字不重复');
      const covered = new Set(all.flatMap(([, d]) => d.keys));
      assert.equal(Object.keys(V5.KEYWORDS).filter(kw => !covered.has(kw)).join(), '', '每个关键词都有联动');
      return ' ' + NEW.map(k => V5.DUOS[k].name).join('、');
    });

    test('两边各 2 件才亮：只有一边不亮；亮了以后进装备架生效', () => {
      for (const k of NEW) {
        const [a, b] = V5.DUOS[k].keys;
        let p = miner([a]);
        assert.ok(!V5.activeDuos(p.rack).includes(k), k + ' 只有 ' + a + ' 不亮');
        p = miner([a, b]);
        assert.ok(V5.activeDuos(p.rack).includes(k), k + ' 两边都 2 件亮了');
        assert.ok(p.rack.slots.includes('v5_' + k), k + ' 在装备架里生效');
      }
    });

    test('连环雷：弹射打中的敌人多挂 1 层引信，直击不挂', () => {
      const p = miner(['blast', 'bounce']);
      assert.equal(p.mods.bounceFuse, 1);
      const type = makeOreType(ORE_SIZES[0], ORE_RARITIES[0]);
      const prof = { ...throwProfile(p, type), fuse: 0, burn: 0, crack: 0, price: 0, charge: 0, chain: null, burst: null, root: 0, interrupt: false };
      const direct = foe(p), bounced = foe(p);
      hurtWithMine(p, direct, type, prof, 1, { hits: {} }, { bounceIdx: 0 });
      hurtWithMine(p, bounced, type, prof, 1, { hits: {} }, { bounced: true, bounceIdx: 1 });
      assert.equal(direct.status.fuse ?? 0, 0, '直击不挂');
      assert.equal(bounced.status.fuse, 1, '弹射挂 1 层');
      const plain = miner(['bounce']);
      const other = foe(plain);
      hurtWithMine(plain, other, type, { ...prof }, 1, { hits: {} }, { bounced: true, bounceIdx: 1 });
      assert.equal(other.status.fuse ?? 0, 0, '没联动不挂');
    });

    test('钉枪：打断的敌人定身 1 秒（加上锚定的定身加成）；没联动只打断不定身', () => {
      const p = miner(['snipe', 'anchor']);
      assert.equal(p.mods.interruptRoot, 1);
      const m = foe(p, { state: 'windup', windup: 30 });
      interruptMonster(p, m);
      assert.equal(m.state, 'approach');
      assert.ok(rooted(m), '定住了');
      assert.ok(m.rootedUntil - combatTime >= 1 - 1e-9, '至少 1 秒');
      const plain = miner(['snipe']);
      const n = foe(plain, { state: 'windup', windup: 30 });
      interruptMonster(plain, n);
      assert.ok(!rooted(n), '没联动不定身');
      return ' 定身 ' + (m.rootedUntil - combatTime).toFixed(1) + ' 秒';
    });

    test('铁灯：甩大矿 +4 灯罩，小矿不给', () => {
      const p = miner(['heavy', 'lamp']);
      p.buildShield = 0;
      emitGear(p, 'fling', { size: 'small', rarity: 'common', kind: 'ore' });
      const afterSmall = p.buildShield;
      emitGear(p, 'fling', { size: 'large', rarity: 'common', kind: 'ore' });
      assert.equal(p.buildShield - afterSmall, 4);
    });

    test('镇魂：魂仆倒下定住全场 1 秒，6 秒内只一次', () => {
      const p = miner(['soul', 'anchor']);
      const a = foe(p), b = foe(p, { x: p.x - 80 });
      emitGear(p, 'summonDie', { kind: 'bone' });
      assert.ok(rooted(a) && rooted(b), '全场定住');
      a.rootedUntil = b.rootedUntil = 0;
      emitGear(p, 'summonDie', { kind: 'bone' });
      assert.ok(!rooted(a) && !rooted(b), '6 秒内不再触发');
      V4.Rack.tick(p.rack, p.deckState, 6.1, buildContext(p), () => 0.5);
      emitGear(p, 'summonDie', { kind: 'bone' });
      assert.ok(rooted(a), '6 秒后又能触发');
    });

    test('赊血：付灯油退回 2 油、记 3 债，每秒一次', () => {
      const p = miner(['debt', 'blood']);
      p.mods.payFree = 0;
      p.oil = 100;
      const debt = p.rack.debt;
      payOil(p, 5);
      assert.equal(p.oil, 97, '付 5 退 2');
      assert.equal(p.rack.debt, debt + 3, '记 3 债');
      payOil(p, 5);
      assert.equal(p.oil, 92, '一秒内第二次不退');
      assert.equal(p.rack.debt, debt + 3);
      const plain = miner(['blood']);
      plain.mods.payFree = 0;
      plain.oil = 100;
      payOil(plain, 5);
      assert.equal(plain.oil, 95, '没联动照付');
    });

    test('手气：连击 ≥10 时每第 5 甩掷一次骰，连击不够不掷', () => {
      const p = miner(['luck', 'combo']);
      // 连钩装备甩矿时自己会涨连击，每甩前把连击摆回去
      const gambles = (n, combo) => {
        let count = 0;
        for (let i = 0; i < n; i++, p.combo = combo) count += emitGear(p, 'fling', { size: 'small', rarity: 'common', kind: 'ore' }).filter(e => e.type === 'gamble').length;
        return count;
      };
      p.combo = 3;
      assert.equal(gambles(10, 3), 0, '连击 3 不掷');
      assert.equal(p.rack.counters['v5_duo_luckcombo#0'] ?? 0, 0, '连击不够时不计数');
      p.combo = 12;
      assert.equal(gambles(10, 12), 2, '10 甩掷 2 次');
      const table = V5.DUOS.duo_luckcombo.on[0].fx[0].value;
      assert.equal(table.map(r => r[0]).join(), '3,2,1', '1/2 没事、1/3 +1 矿能、1/6 ×2');
    });

    test('装备栏的关键词说明里列出能组的联动：亮了的加粗，没亮的写另一边几件', () => {
      const p = miner(['snipe', 'anchor']);
      const summary = V5.talentSummary(p.rack);
      const html = gearDetail(p, summary, 'kw:anchor');
      assert.ok(html.includes('gb-duos'), html);
      assert.ok(html.includes('<b>钉枪</b>'), '钉枪亮了');
      assert.match(html, /<span>打桩（\+重击 0\/2）<\/span>/);
      assert.match(html, /镇魂（\+引魂 0\/2）/);
      const blood = gearDetail(miner(['blood']), V5.talentSummary(slots[0].player.rack), 'kw:blood');
      for (const name of ['血雷管', '血祭', '赊血']) assert.ok(blood.includes(name), name);
    });

    test('新亮起的联动弹木牌：第一次看到只记下，再亮一组才弹；换一局重新记', () => {
      const shown = [];
      pushUnlockToast = (sections, foot) => shown.push(sections + foot);
      const p = miner(['snipe']);
      chapter.startedAt = 1000;
      noticeNewDuos([p]);
      assert.equal(shown.length, 0, '第一次只记');
      for (const id of gearFor('anchor', Object.fromEntries(V5.SLOTS.filter(s => p.rack.equip[s]).map(s => [s.replace(/\d$/, ''), s.startsWith('charm') ? 2 : 1])))) giveItem(p, id);
      noticeNewDuos([p]);
      assert.equal(shown.length, 1, '钉枪亮了弹一块');
      assert.ok(shown[0].includes('联动亮了 · 钉枪') && shown[0].includes('截击 + 锚定 各 2 件'), shown[0]);
      noticeNewDuos([p]);
      assert.equal(shown.length, 1, '不重复弹');
      chapter.startedAt = 2000;
      noticeNewDuos([p]);
      assert.equal(shown.length, 1, '换一局（读档）只记不弹');
    });

    test('样式：木牌说明行、关键词联动高亮', () => {
      assert.ok(${JSON.stringify(css)}.includes('.unlock-toast-text'));
      assert.ok(${JSON.stringify(css)}.includes('.gb-duos b'));
    });

    results;
  `,
].join('\n;\n'), { filename: 'duo6-check' });

const context = createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, console });
const results = game.runInContext(context);
let failed = 0;
for (const [name, error, note] of results) {
  if (error) { failed++; console.log('✗ ' + name + '\n' + error); } else console.log('✓ ' + name + note);
}
console.log(failed ? `${failed} 项没过` : `duo6-check 全过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
