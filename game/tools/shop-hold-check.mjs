// 商店留货：每人留一件到下一家商店，价格照留的时候、不花钱；再留别的就换掉，再点一次同一件就不留了。
// 下一家把它摆在最后一格（货架上本来就有同一件就按便宜的价），开店以后留货清空；买下留的那件也清空。
// 已经有的主动装备不能留；存档跟着 p.rack 走。最后在联机服务器的同一份游戏代码上走一遍「action / hold-gear-N」消息。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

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
    let shopNo = 0;
    function enterShop(gold = 0) {
      chapter.phase = 'room';
      chapter.current = { id: 'hold-shop-' + (++shopNo), type: 'shop' };
      openShop();
      for (const p of getOccupiedPlayers()) p.gold = gold;
    }
    function freshShop(seed, players = 1) {
      initGame(players, false, seed);
      startRun();
      enterShop();
      return getOccupiedPlayers();
    }
    const shopOf = p => chapter.shop[p.slot];

    test('留货不花钱；再留别的换掉；再点同一件不留了', () => {
      const [p] = freshShop(1);
      const [a, b] = shopOf(p).gear;
      shopAction(p, 'hold-gear-0');
      assert.deepEqual(p.rack.shopHold, { id: a.id, price: a.price });
      assert.equal(p.gold, 0);
      assert.ok(isHeldOffer(p, a));
      assert.match(chapter.notice, /留下「.+」· 下一家 \d+ 金/);
      shopAction(p, 'hold-gear-1');
      assert.deepEqual(p.rack.shopHold, { id: b.id, price: b.price });
      assert.ok(!isHeldOffer(p, a));
      shopAction(p, 'hold-gear-1');
      assert.equal(p.rack.shopHold, null);
      assert.match(chapter.notice, /不留「.+」了/);
    });

    test('下一家：留的那件摆在最后一格，价格照旧，开店后留货清空', () => {
      for (let seed = 10; seed < 40; seed++) {
        const [p] = freshShop(seed);
        const offer = shopOf(p).gear[2];
        shopAction(p, 'hold-gear-2');
        const count = shopOf(p).gear.length;
        chapter.stage = 1; // 下一章的商店更贵，留的那件还是原价
        enterShop();
        const gear = shopOf(p).gear;
        const held = gear.filter(o => o.held);
        assert.equal(held.length, 1, JSON.stringify(gear));
        assert.equal(held[0].id, offer.id);
        assert.ok(held[0].price <= offer.price);
        if (gear.length === count + 1) {
          assert.equal(gear.at(-1).id, offer.id);
          assert.equal(gear.at(-1).price, offer.price);
        }
        assert.equal(p.rack.shopHold, null);
      }
    });

    test('货架上本来就有同一件：不重复摆，按便宜的价', () => {
      const [p] = freshShop(50);
      enterShop();
      const offer = shopOf(p).gear[0];
      const shelf = offer.price;
      // 假装上一家留的是同一件、价更低 / 价更高
      for (const price of [shelf - 5, shelf + 30]) {
        chapter.current.id = 'hold-shop-' + shopNo; // 同一间房 → 同一份货架
        p.rack.shopHold = { id: offer.id, price };
        openShop();
        const same = shopOf(p).gear.filter(o => o.id === offer.id);
        assert.equal(same.length, 1);
        assert.equal(same[0].held, true);
        assert.equal(same[0].price, Math.min(shelf, price));
      }
    });

    test('买下留的那件清空留货；钱不够也能留', () => {
      const [p] = freshShop(60);
      const offer = shopOf(p).gear[1];
      shopAction(p, 'hold-gear-1');
      enterShop(offer.price - 1);
      const i = shopOf(p).gear.findIndex(o => o.held);
      shopAction(p, 'buy-gear-' + i);
      assert.equal(shopOf(p).gear[i].sold, undefined, '钱不够买不了');
      shopAction(p, 'hold-gear-' + i);
      assert.deepEqual(p.rack.shopHold, { id: offer.id, price: offer.price }, '买不起照样能留');
      p.gold = offer.price;
      shopAction(p, 'buy-gear-' + i);
      assert.equal(shopOf(p).gear[i].sold, true);
      assert.equal(p.gold, 0);
      assert.equal(p.rack.shopHold, null);
      shopAction(p, 'hold-gear-' + i);
      assert.equal(p.rack.shopHold, null, '卖掉的不能留');
    });

    test('已经有的主动装备不能留；被动装备可以', () => {
      const [p] = freshShop(70);
      const shop = shopOf(p);
      const active = Object.keys(V4.GEAR).find(id => V4.GEAR[id].kind === 'A');
      const passive = Object.keys(V4.GEAR).find(id => V4.GEAR[id].kind !== 'A');
      shop.gear.push({ id: active, kind: 'A', price: 10, sale: false }, { id: passive, kind: V4.GEAR[passive].kind, price: 10, sale: false });
      p.rack.owned.push(active, passive);
      shopAction(p, 'hold-gear-' + (shop.gear.length - 2));
      assert.equal(p.rack.shopHold, null);
      shopAction(p, 'hold-gear-' + (shop.gear.length - 1));
      assert.equal(p.rack.shopHold?.id, passive);
    });

    test('不在商店里不能留', () => {
      const [p] = freshShop(80);
      chapter.current = { id: 'camp', type: 'camp' };
      assert.equal(isPersonalShopAction('hold-gear-0'), false);
      shopAction(p, 'hold-gear-0');
      assert.equal(p.rack.shopHold ?? null, null);
    });

    test('存档带着留货；两个人各留各的', () => {
      const [a, b] = freshShop(90, 2);
      shopAction(a, 'hold-gear-0');
      shopAction(b, 'hold-gear-3');
      const save = packRunSave();
      assert.deepEqual(save.players[a.slot].rack.shopHold, a.rack.shopHold);
      assert.deepEqual(save.players[b.slot].rack.shopHold, b.rack.shopHold);
      assert.notEqual(a.rack.shopHold.id + a.slot, b.rack.shopHold.id + b.slot);
      enterShop();
      assert.equal(shopOf(a).gear.filter(o => o.held).length, 1);
      assert.equal(shopOf(b).gear.filter(o => o.held).length, 1);
    });

    results;
  `,
].join('\n'));

const results = game.runInContext(createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert }));
let failed = false;
for (const [name, error, detail] of results) {
  console.log(name + (error ? ': FAIL\n' + error : ': OK' + detail));
  failed ||= Boolean(error);
}

// 联机：服务器那份游戏代码收到 { type: 'action', id: 'hold-gear-N' } 也照这套规则走；只发给自己的那份商店跟着变
const source = await readFile(new URL('../miner-server.mjs', import.meta.url), 'utf8');
const hook = '  initGame: startGame, command,\n';
assert.ok(source.includes(hook));
const fixture = new URL('../.shop-hold-' + randomUUID() + '.mjs', import.meta.url);
await writeFile(fixture, source.replace(hook, hook + '  __eval: code => eval(code),\n'), { flag: 'wx' });
try {
  const { createMinerGame } = await import(fixture.href);
  const room = createMinerGame(2, 4343);
  const open = id => room.__eval(`chapter.phase = 'room'; chapter.current = { id: '${id}', type: 'shop' }; openShop();`);
  room.__eval('startRun();');
  open('net-1');
  const [a, b] = room.seats();
  const shop = slot => room.privateState(slot).shop;
  const pick = shop(a).gear[1];
  room.command(a, false, true, { type: 'action', id: 'hold-gear-1', scope: room.scene() });
  assert.deepEqual(JSON.parse(room.__eval(`JSON.stringify(slots[${a}].player.rack.shopHold)`)), { id: pick.id, price: pick.price });
  assert.equal(room.__eval(`slots[${b}].player.rack.shopHold ?? null`), null, '队友不受影响');
  room.command(b, false, true, { type: 'action', id: 'hold-gear-2', scope: 'wrong-scene' });
  assert.equal(room.__eval(`slots[${b}].player.rack.shopHold ?? null`), null, '场景不对不认');
  open('net-2');
  const held = shop(a).gear.filter(o => o.held);
  assert.equal(held.length, 1);
  assert.equal(held[0].id, pick.id);
  assert.equal(shop(b).gear.filter(o => o.held).length, 0);
  console.log('联机：action / hold-gear 消息走同一套规则，只改自己那份: OK');
} catch (error) {
  console.log('联机：action / hold-gear 消息: FAIL\n' + error.stack);
  failed = true;
} finally {
  await unlink(fixture).catch(() => {});
}

if (failed) process.exit(1);
console.log('shop-hold-check: all OK');
