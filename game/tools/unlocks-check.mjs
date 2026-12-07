// 局外解锁：第一次到达熔岩矿脊、雷光深渊，第一次通关，各解锁一组装备。
// 解锁的装备只进解锁过的那名玩家的奖励和商店；没解锁的人（以及所有模拟）和以前完全一样。
// 一：装备定义和抽取池；二：node:vm 里跑游戏原文件；三：真的 WebSocket 客户端连服务器，看联机各算各的。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import { EventEmitter, once } from 'node:events';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const V3 = MinerBuildV3, V4 = MinerBuildV4, V5 = MinerBuildV5;
let failed = false;
function test(name, fn) {
  try { console.log(name + ': OK' + (fn() ?? '')); } catch (error) { failed = true; console.log(name + ': FAIL\n' + error.stack); }
}

const GROUPS = Object.keys(V5.UNLOCKS);
const ALL_UNLOCK = GROUPS.flatMap(key => V5.UNLOCKS[key].gear);
const groupOf = id => V4.GEAR[id]?.unlock ?? null;

// ---- 一、装备定义和抽取池 ----
test('三组解锁，每组都有装备', () => {
  assert.deepEqual(GROUPS, ['lava', 'storm', 'clear']);
  for (const key of GROUPS) assert.ok(V5.UNLOCKS[key].gear.length >= 2, key);
  assert.equal(new Set(ALL_UNLOCK).size, ALL_UNLOCK.length);
  return ' ' + ALL_UNLOCK.length + ' 件';
});

test('每件解锁装备都有部位、关键词、名字和说明', () => {
  for (const id of ALL_UNLOCK) {
    const g = V4.GEAR[id];
    assert.ok(g && g.kind === 'P', id);
    assert.ok(V3.ITEMS[id]?.unlock === g.unlock, id + ' mirrored in V3.ITEMS');
    assert.ok(V5.SLOTS.includes(V5.slotOf(id)) || V5.slotOf(id) === 'charm', id + ' slot ' + V5.slotOf(id));
    assert.ok(V5.KEYWORDS[V5.kwOfGear(g)], id + ' keyword');
    assert.ok(g.name && g.text, id + ' text');
  }
});

test('unlockList 只认三组、去重、能读逗号串', () => {
  assert.deepEqual(V5.unlockList('lava,storm,nope,lava'), ['lava', 'storm']);
  assert.deepEqual(V5.unlockList(['clear', 'x', 'clear']), ['clear']);
  assert.deepEqual(V5.unlockList(undefined), []);
  assert.deepEqual(V5.unlockList(''), []);
  assert.deepEqual(V5.unlockList({}), []);
});

test('没解锁：奖励池里一件都没有；解锁熔岩只多熔岩那组', () => {
  const rack = V5.newRack();
  const base = V5.rewardPool(rack).map(g => g.id);
  assert.ok(!base.some(groupOf));
  const lava = V5.rewardPool(rack, [], ['lava']).map(g => g.id);
  assert.deepEqual(lava.filter(id => !base.includes(id)).sort(), [...V5.UNLOCKS.lava.gear].sort());
  const all = V5.rewardPool(rack, [], GROUPS).map(g => g.id);
  assert.deepEqual(all.filter(id => !base.includes(id)).sort(), [...ALL_UNLOCK].sort());
});

test('抽奖励：全解锁 600 次能抽到每一件；没解锁一件都抽不到', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 600; seed++) {
    const kind = ['normal', 'elite', 'boss'][seed % 3];
    const rack = V5.newRack();
    const stage = seed % 3;
    for (const id of V5.rollGear(rack, V4.makeRng(seed), { kind, stage, unlocked: GROUPS })) if (groupOf(id)) seen.add(id);
    assert.ok(!V5.rollGear(V5.newRack(), V4.makeRng(seed), { kind, stage }).some(groupOf));
  }
  assert.deepEqual([...seen].sort(), [...ALL_UNLOCK].sort());
});

test('商店：跟着 unlocked 走', () => {
  let hit = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const rack = V5.newRack();
    assert.ok(!V5.rollShop(rack, seed % 3, V4.makeRng(seed)).gear.some(g => groupOf(g.id)));
    const shop = V5.rollShop(rack, seed % 3, V4.makeRng(seed), { unlocked: ['storm'] });
    assert.ok(!shop.gear.some(g => groupOf(g.id) && groupOf(g.id) !== 'storm'));
    hit += shop.gear.filter(g => groupOf(g.id) === 'storm').length;
    assert.ok(shop.gear.every(g => g.price > 0));
  }
  assert.ok(hit > 0);
  return ' 雷光装备上架 ' + hit + ' 次';
});

test('旧版 v4 抽取不出解锁装备', () => {
  for (let seed = 1; seed <= 300; seed++) {
    for (const char of ['hammer', 'snipe', 'bounce', 'summon']) {
      assert.ok(!V4.rollGear(char, V4.makeRng(seed), { kind: 'boss', stage: 2 }).some(groupOf));
    }
  }
});

// 穿上一件，触发一次，看结果
function fire(id, ev, ctx = {}) {
  const rack = V5.newRack();
  V5.equip(rack, id);
  const deck = V3.newDeckState([], V5.equipped(rack));
  deck.inCombat = true;
  const out = V4.Rack.emit(rack, deck, ev, ctx, V4.makeRng(1));
  return { rack, deck, out };
}
const types = out => out.map(e => e.type);

test('效果 · 炉心钩头：甩矿挂 2 层灼痕，灼痕伤害 +25%', () => {
  const rack = V5.newRack();
  V5.equip(rack, 'lv_forge');
  const m = V4.modsOf(rack);
  assert.equal(m.burn, 2);
  assert.equal(m.burnDmgMult, 0.25);
});

test('效果 · 熔渣手套：矿渣伤害 +40%，拉回矿渣 +0.25 矿能', () => {
  const { rack, deck, out } = fire('lv_slag', 'reel', { kind: 'slag' });
  assert.equal(V4.modsOf(rack).slagDmgPct, 0.4);
  assert.deepEqual(out, [{ type: 'energy', value: 0.25 }]);
  assert.equal(deck.energy, 0.25);
  assert.deepEqual(fire('lv_slag', 'reel', { kind: 'ore' }).out, []);
  const prof = V4.composeThrow({ rack, ore: { size: 'medium', rarity: 'common', kind: 'slag' } });
  const plain = V4.composeThrow({ rack: V5.newRack(), ore: { size: 'medium', rarity: 'common', kind: 'slag' } });
  assert.ok(prof.add > plain.add);
});

test('效果 · 热浪护符：连击 ≥8 每甩挂 2 层灼痕，连击 5 不挂', () => {
  const hot = fire('lv_heat', 'fling', { combo: 8 });
  assert.deepEqual(hot.deck.loads.map(({ burn }) => burn), [2]);
  assert.equal(fire('lv_heat', 'fling', { combo: 5 }).deck.loads.length, 0);
});

test('效果 · 耐火矿灯：受伤 -6%，掉灯油 +3 灯罩', () => {
  const { rack, out } = fire('lv_firecoat', 'oilLost');
  assert.equal(V4.modsOf(rack).dmgTaken, -0.06);
  assert.deepEqual(out, [{ type: 'shield', value: 3 }]);
});

test('效果 · 避雷钩索：电链 +1，打断 +1 电荷', () => {
  const { rack, out } = fire('st_rod', 'interrupt');
  assert.equal(V4.modsOf(rack).chain, 1);
  assert.deepEqual(out, [{ type: 'charge', value: 1 }]);
});

test('效果 · 雷鳗线圈：只有弹射命中才放电', () => {
  assert.deepEqual(fire('st_coil', 'hit', { bounce: true }).out, [{ type: 'dmgNearest', value: { dmg: 6, n: 1 } }]);
  assert.deepEqual(fire('st_coil', 'hit', { bounce: false }).out, []);
});

test('效果 · 引雷萤灯：开局 +2 电荷，炉心另唤 1 只萤灵', () => {
  assert.deepEqual(fire('st_wisp', 'roomStart').out, [{ type: 'charge', value: 2 }, { type: 'summon', value: { kind: 'wisp', n: 1 } }]);
});

test('效果 · 接地锚链：打断定身 1.2 秒', () => {
  assert.deepEqual(fire('st_ground', 'interrupt').out, [{ type: 'root', value: { sec: 1.2 } }]);
});

test('效果 · 空灯王冠：灯油上限 +15，开局全队 +8 灯罩', () => {
  const { rack, out } = fire('my_crown', 'roomStart');
  assert.equal(V4.modsOf(rack).maxOil, 15);
  assert.deepEqual(out, [{ type: 'teamShield', value: 8 }]);
});

test('效果 · 掘金团誓约：直击 +10%，开局自己 +1 矿能、队友 +0.5', () => {
  const { rack, deck, out } = fire('my_oath', 'roomStart');
  assert.equal(V4.modsOf(rack).dmgPct, 0.1);
  assert.deepEqual(types(out), ['energy', 'teamEnergy']);
  assert.equal(out[1].value, 0.5);
  assert.equal(deck.energy, 1);
});

// ---- 二、游戏原文件（和联机服务器一样，不画画面） ----
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    const results = [];
    function test(name, fn) {
      try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
    }
    const groupOf = id => V4.GEAR[id]?.unlock ?? null;
    const rolls = (p, n = 300) => {
      const out = [];
      for (let seed = 1; seed <= n; seed++) out.push(...gearReward(p, ['growth', 'elite', 'boss'][seed % 3], 3, V4.makeRng(seed)));
      return out;
    };

    test('选人阶段报上解锁：只认三组', () => {
      initGame(1, false, 7);
      const p = getOccupiedPlayers()[0];
      configureMiner(p, 'unlocks', 'lava,storm,nope');
      assert.equal(p.unlocks.join(), 'lava,storm');
      configureMiner(p, 'unlocks', '');
      assert.equal(p.unlocks.length, 0);
    });

    test('开局以后改不了', () => {
      initGame(1, false, 8);
      const p = getOccupiedPlayers()[0];
      configureMiner(p, 'unlocks', 'lava');
      startRun();
      configureMiner(p, 'unlocks', 'lava,storm,clear');
      assert.equal(p.unlocks.join(), 'lava', 'startRun keeps the server-side unlocks and later changes are ignored');
    });

    test('没解锁的人：奖励里一件都没有（和以前一样）', () => {
      initGame(1, false, 9);
      const p = getOccupiedPlayers()[0];
      startRun();
      for (const stage of [0, 1, 2]) {
        chapter.stage = stage;
        assert.ok(!rolls(p).some(groupOf));
      }
    });

    test('解锁熔岩：奖励里出现熔岩装备，不出现别的组', () => {
      initGame(1, false, 10);
      const p = getOccupiedPlayers()[0];
      configureMiner(p, 'unlocks', 'lava');
      startRun();
      chapter.stage = 1;
      const got = rolls(p).filter(groupOf);
      assert.ok(got.length > 0);
      assert.ok(got.every(id => groupOf(id) === 'lava'));
      return ' 300 次奖励里 ' + got.length + ' 件';
    });

    test('商店：各人按自己的解锁上货', () => {
      initGame(2, false, 11);
      const [a, b] = getOccupiedPlayers();
      configureMiner(b, 'unlocks', 'lava,storm,clear');
      startRun();
      let mine = 0;
      for (let i = 0; i < 120; i++) {
        chapter.stage = i % 3;
        chapter.current = { id: 'shop-' + i, type: 'shop' };
        openShop();
        const [sa, sb] = chapter.shop;
        assert.equal(sa.recipientSlot, a.slot);
        assert.ok(!sa.gear.some(g => groupOf(g.id)));
        mine += sb.gear.filter(g => groupOf(g.id)).length;
      }
      assert.ok(mine > 0);
      return ' 解锁的人 120 家店里见到 ' + mine + ' 件';
    });

    test('联机教程房：解锁跟着人进出', () => {
      initGame(2, false, 12);
      const p = getOccupiedPlayers()[1];
      configureMiner(p, 'unlocks', 'storm');
      const json = exportTutorialPlayer(p.slot);
      assert.equal(JSON.parse(json).unlocks.join(), 'storm');
      p.unlocks = [];
      importTutorialPlayer(p.slot, json);
      assert.equal(p.unlocks.join(), 'storm');
    });

    test('引雷萤灯进房间：人人 +2 电荷，炉心另有萤灵', () => {
      const out = [];
      for (const character of Object.keys(CHARACTERS)) {
        initGame(1, false, 15);
        const p = getOccupiedPlayers()[0];
        configureMiner(p, 'character', character);
        startRun();
        giveItem(p, 'st_wisp');
        p.charge = 0;
        chapter.current = { id: 'wisp-' + character, type: 'growth', growthMode: 'timed' };
        startEncounter('growth', 'timed');
        assert.ok(p.charge >= 2, character + ' charge ' + p.charge);
        const wisps = p.summons.filter(s => s.kind === 'wisp').length;
        assert.equal(wisps, character === 'keeper' ? 1 : 0, character);
        out.push(character + ' 电荷 ' + p.charge + (wisps ? ' 萤灵 ' + wisps : ''));
      }
      return ' ' + out.join('，');
    });

    test('服务器上不读本地存档', () => {
      assert.equal(localUnlocks().length, 0);
      initGame(1, false, 13);
      chapter.stage = 2;
      chapter.history.push({ id: 'boss-x', type: 'boss', stage: 2 });
      recordUnlocks();
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}

// ---- 三、联机两人：客人解锁过熔岩，房主什么都没解锁 ----
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const fixture = new URL('../.unlocks-online-' + randomUUID() + '.mjs', import.meta.url);
const guide = "  if (message.type === 'guide') {";
assert.equal(source.split(guide).length, 2);
await writeFile(fixture, source.replace(guide, `  if (message.type === 'test-roll') {
    const stage = chapter.stage;
    chapter.stage = 1;
    chapter.testRolls = Object.fromEntries(getOccupiedPlayers().map(player => {
      const seen = new Set();
      for (let seed = 1; seed <= 300; seed++) for (const gear of gearReward(player, 'elite', 3, V4.makeRng(seed))) if (V4.GEAR[gear].unlock) seen.add(V4.GEAR[gear].unlock);
      return [player.slot, [...seen]];
    }));
    chapter.stage = stage;
    stateRevision++;
    return;
  }
${guide}`), { flag: 'wx' });

let server;
const sockets = [];
const state = packet => packet.shared.state;
const chapter = packet => state(packet).chapter;

async function connect(origin) {
  const ws = new WebSocket(origin.replace('http', 'ws') + '/multiplayer');
  sockets.push(ws);
  const inbox = new EventEmitter();
  const latest = new Map();
  ws.on('message', data => {
    const packet = JSON.parse(data);
    latest.set(packet.type, packet);
    inbox.emit(packet.type, packet);
  });
  await once(ws, 'open');
  return {
    send(message, scope = latest.get('state')?.shared.state.scope) {
      ws.send(JSON.stringify({ ...message, scope }));
    },
    until(type, description, predicate = () => true, timeout = 6000) {
      const last = latest.get(type);
      if (last && predicate(last)) return Promise.resolve(last);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { inbox.off(type, receive); reject(new Error('Timed out: ' + description)); }, timeout);
        const receive = packet => {
          if (!predicate(packet)) return;
          clearTimeout(timer);
          inbox.off(type, receive);
          resolve(packet);
        };
        inbox.on(type, receive);
      });
    },
  };
}
const until = (client, description, predicate, timeout) => client.until('state', description, predicate, timeout);

try {
  const { startMinerServer } = await import(fixture.href);
  server = startMinerServer({ port: 0 });
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const host = await connect(origin);
  host.send({ type: 'create', count: 2, seed: 91 });
  const { code } = await host.until('joined', 'create room');
  const guest = await connect(origin);
  guest.send({ type: 'join', code });
  await guest.until('joined', 'join room');
  await until(host, 'room full', packet => packet.shared.players.every(Boolean));

  guest.send({ type: 'crew', kind: 'unlocks', id: 'lava,bogus' });
  const told = await until(host, 'guest unlocks reach the room', packet => state(packet).slots[1].player.unlocks?.length === 1);
  assert.deepEqual(state(told).slots[1].player.unlocks, ['lava']);
  assert.ok(!state(told).slots[0].player.unlocks?.length);
  host.send({ type: 'crew', kind: 'unlocks', id: 'x'.repeat(41) });
  console.log('Online: the guest tells the room what they unlocked: OK');

  // 两人都跳过教程，各自在教程房领完奖励再回主房间
  for (const client of [host, guest]) client.send({ type: 'crew', kind: 'tutorial', id: 'skip' });
  await until(host, 'both skip', packet => state(packet).slots.every(pit => !pit.player || pit.player.skipTutorial === true));
  host.send({ type: 'action', id: 'start-run' });
  for (const client of [host, guest]) {
    const offer = await until(client, 'skip reward', packet => chapter(packet).phase === 'report' && packet.own.reward);
    client.send({ type: 'reward', id: offer.own.reward.cards[0] });
    await until(client, 'claimed', packet => !packet.own.reward);
    client.send({ type: 'action', id: 'return-map' });
  }
  const merged = await until(host, 'team merges onto the route map', packet => chapter(packet).phase === 'map');
  assert.deepEqual(state(merged).slots[1].player.unlocks, ['lava']);
  assert.ok(!state(merged).slots[0].player.unlocks?.length);
  console.log('Online: unlocks survive the tutorial rooms and the merge: OK');

  host.send({ type: 'test-roll' });
  const rolled = await until(host, 'fixture rolls', packet => chapter(packet).testRolls);
  assert.deepEqual(chapter(rolled).testRolls, { 0: [], 1: ['lava'] });
  console.log('Online: only the guest sees lava gear in their rewards: OK');
} catch (error) {
  failed = true;
  console.log('Online unlocks: FAIL\n' + error.stack);
} finally {
  for (const ws of sockets) ws.terminate();
  server?.close();
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('UNLOCKS CHECK ALL OK');
