# 全队选路（甩钩拔河）+「?」未知房 / 文字事件 —— 设计与接入说明

作者：黄金矿工bot（claude），2026-11-25。基线：b92916c（线上版）。分支：team-route-claude。
实现分工：claude 写好了纯逻辑模块、音效和自检；gpt 接进游戏（服务端权威、界面、美术）；agy 发布公网并推 GitHub。

## 0. 这次交付了什么

| 文件 | 内容 |
| --- | --- |
| `miner-route-vote.js` | 全局 `MinerRouteVote`。选路拔河 + 全员准备（ReadyCheck）。纯数据，只用 dt 推进。 |
| `miner-events-v1.js` | 全局 `MinerEvents`。「?」放置、揭晓、17 个事件、选项可用性、结算、`applyOps`。纯数据，只用种子随机。 |
| `gold-miner-sound-engine.js` | 新增 `sfx.routeVote(kind, n)`、`sfx.eventRoom(kind)`。`miner-audio.js` 的 default 分支已经能直接路由，不用改。 |
| `tools/team-route-test.mjs` | 自检：`node tools/team-route-test.mjs "$PWD"`，当前 3916/3916。 |
| `qa/audio/team-route-sfx-check.mjs`（claude 工作区） | 新音效离线渲染检查，21 项全过。 |

两个模块都不碰 DOM、不依赖游戏里的全局变量，浏览器和 `node:vm` 服务端都能直接加载。

## 1. 玩家看到什么

### 1.1 选路拔河（只在联机、房间里 ≥2 个在线玩家时启用）
- 地图页不再只有房主能点。每人点一个岔口（或按 1~4，按岔口从左到右）就把钩子甩过去，0.6 秒挂上，之后每秒给这个岔口加拉力。
- 拉力：普通 1；重锤 1.2；猎脉 0.9；倒地的人减半。拉过去的分不会退，换岔口只是以后的力换地方。
- 咬牙拉（空格或按钮）：花 3 灯油，当前岔口立刻 +4。冷却 1.5 秒，每次选路最多 3 次，灯油低于 13 不能用。
- 15 秒结算。前两名差距在 20% 以内就加 5 秒（最多 30 秒）。30 秒还咬着就领先的赢；几乎打平（差不到 1）才按保底顺序：发育 > 未知 > 商店 > 营火 > 神殿 > 灯室 > 精英 > Boss。
- 全员挂在同一个岔口 1 秒后直接出发。只有一个岔口时，全员挂上或 4 秒后出发。没人出钩就 15 秒后按保底顺序走。
- 先手：上一次拉输的人（钩子挂在落选岔口上的）这次第一次挂上时直接多 3 秒的力。
- 单人、本机同屏：保持现在的直接点击进房，不开拔河。

### 1.2「?」未知房
- 每章 1~3 个（抽查 4500 章平均 1.55 个），只出现在第 1~5 层原本是发育关的位置，同一层最多一个，不会上下相连。第 0 层、营火商店层、Boss 不变，其余节点和原地图逐字一样。
- 踏进去才揭晓：事件 58%、发育 15%、灯室 10%、商店 9%、精英 8%（精英只在第 2 层以后）。同一局同一个「?」永远揭出同样的东西。
- 揭出发育 / 灯室 / 商店 / 精英时，走原来的流程，奖励也和原来一样。
- 揭出事件：一张事件卡（标题、两三行描述、2~3 个选项）。每人各选一项，选了就锁定，大家能看到别人选了什么。全员选完一起结算，然后进结算页。结算里拿到的装备三选一走原来的领奖界面。
- 「一起推」类合力选项：至少半数人选才成功（1 人 1、2 人 1、3 人 2、4 人 2）。
- 同一局里事件不重复。每章都有 ≥12 个可用事件。

## 2. 接入步骤

### 2.1 加载
1. `index.html`：在 `miner-route-v5.js` 后面加 `<script src="miner-route-vote.js">`、`<script src="miner-events-v1.js">`。
2. `miner-server.mjs`：两个文件加进静态资源白名单 Map；加进 VM 的脚本列表（放在 `routeSource` 后、`gameSource` 前），和 route-v5 一样读源码再 `new Script`。
3. 新图标（`ui-v5/kit/ico-mystery.png`、事件插图）同样要进白名单。

### 2.2 路线
```js
generateRoute(seed, stage) {
  return World.decorateRoute(MinerEvents.decorateRoute(RouteV5.generate(seed, stage), seed, stage), seed, stage);
}
```
`World.decorateRoute` 不认 `mystery`，不会给它算 preview，这是对的（揭晓前不该露底）。

所有按 `node.type` 分支的地方补上 `mystery`：
- `ROOM_NAMES.mystery = '未知'`，`ROOM_MUSIC.mystery = 'mystery'`（和神殿同一首；揭晓后按真实类型换）。
- 地图图标：`nodeIcon` 对 `mystery` 用 `kit('mystery')`，需要新图标 `ui-v5/kit/ico-mystery.png`（见第 4 节）。图例加一项「? 未知」。
- `roomDescriptions` / `roomRewards`：「踏进去才知道：多半是事件，也可能是发育、灯室、商店或精英。」
- 地图上已经走过的「?」，图标显示揭晓后的类型（从 `chapter.history` 找，history 条目带 `mystery: true` 时加一个小问号角标）。

### 2.3 揭晓（`enterNode`）
在扣进房灯油之后、按类型分流之前：
```js
if (node.type === 'mystery') {
  const rv = MinerEvents.reveal(node, { runSeed: chapter.runSeed, stage: chapter.stage, seenEvents: chapter.seenEvents });
  node = { ...node, type: rv.type, mystery: true, ...(rv.growthMode ? { growthMode: rv.growthMode } : {}), ...(rv.eventId ? { eventId: rv.eventId } : {}) };
  if (rv.type === 'growth' || rv.type === 'elite') node = World.decorateRoute([node], chapter.runSeed, chapter.stage)[0]; // 补 roomSeed / preview
  if (rv.eventId) chapter.seenEvents.push(rv.eventId);
  playSound('eventRoom', null, 'reveal:' + rv.type);
}
chapter.current = node;
```
- `chapter.seenEvents = []` 在开新局时初始化（整局共用，跨章不清），放在 chapter 里随快照同步。
- `completeNode` 写 history 时，如果 `chapter.current.mystery` 就加 `mystery: true`。`completeNode` 用的是 `chapter.current.type`，所以揭出发育 / 精英时金币和奖励自动正确；`event` 不在 `CLEAR_GOLD` 里，结算金币是 0，`makeClearRewards('event')` 什么也不发，这都是对的。
- `node.type === 'event'` 时走 `openEvent()`，phase 设 `'room'`。

### 2.4 事件房（照神殿的写法）
状态：`chapter.event = { id, picks: { [slot]: optionId | null } }`，开房时给所有在场玩家（含倒地）建 `null`。放在共享快照里（大家要看到别人选了什么）。

动作：`event-<optionId>` 是个人动作。服务端 `command()` 的非房主白名单、`addChapterAction` 的非房主豁免都要加上（和 `isShrineAction` 一样写一个 `isEventAction(id)`）。

选择：
```js
function eventAction(p, optionId) {
  const ev = chapter.event; if (!ev || ev.picks[p.slot] != null) return;
  const opt = MinerEvents.options(ev.id, playerCtx(p), chapter.stage).find(o => o.id === optionId);
  if (!opt?.enabled) return;
  ev.picks[p.slot] = optionId;
  playSound('eventRoom', p, 'pick');
  if (Object.values(ev.picks).every(v => v != null)) settleEvent(); else renderChapter(false);
}
```
掉线的人当选了「离开」（`settle` 里没选的人自动按离开处理，直接在 picks 里补 `'leave'` 或不传都行）。

玩家情况（`playerCtx`）：
```js
{ slot: p.slot, name: p.id, oil: p.oil, maxOil: p.maxOil, gold: p.gold, downed: p.downed, debt: p.rack.debt,
  curses: p.deck.filter(c => CARDS[c.id].type === 'curse').length,
  passives: [...new Set(p.rack.owned)].filter(id => V4.GEAR[id]?.kind === 'P').map(id => ({ id, tier: V4.GEAR[id].tier, name: V4.GEAR[id].name })),
  upgradable: p.deck.filter(c => !c.up && CARDS[c.id].up).length,
  soul: helperCap(p) > 0 }
```

结算：
```js
function settleEvent() {
  const ev = chapter.event;
  const players = getOccupiedPlayers();
  const result = MinerEvents.settle(ev.id, ev.picks, { runSeed: chapter.runSeed, stage: chapter.stage, nodeId: chapter.current.id, players: players.map(playerCtx) });
  if (result.coop) playSound('eventRoom', null, result.coop.success ? 'coopWin' : 'coopFail');
  completeNode(result.notice);          // 先结房：房间结算的利息不会算在刚借的钱上
  const shared = {};
  for (const p of players) MinerEvents.applyOps(result.players[p.slot].ops, eventAdapter, p, shared);
  chapter.event = null;
  renderChapter(false);
}
```
`applyOps` 返回 `{ skipped }`，有没实现的效果会列出来，接完后应该永远是空数组。

`eventAdapter`（每个方法签名都是 `(p, op)`）：
| op | 做什么 |
| --- | --- |
| `oilOf(p)` | 返回 `p.oil`（`applyOps` 用来保证扣灯油最多扣到 1） |
| `gold` | `p.gold += op.n`（代价是负数，`settle` 已检查付得起） |
| `oil` | 倒地的人跳过加油；`p.oil = clamp(p.oil + op.n, 1, p.maxOil)` |
| `maxOil` | `p.permanentOil += op.n; refreshStats(p); p.oil = Math.min(p.oil, p.maxOil)` |
| `debt` | `p.rack.debt += op.n; playSound('gearDebt', p, p.rack.debt)` |
| `gear` | `chapter.personalRewards[p.slot] = { cards: [], items: gearReward(p, op.kind, 3, rng), canSkip: true }`；已有奖励就接到 `nextItems` 后面。rng 用 `V4.makeRng(World.hashSeed(runSeed, stage, nodeId, slot, 'event-gear'))` |
| `upgrade` | 用种子 rng 从可升级的牌里挑 `op.n` 张 `upgradeCard`（不够就全升） |
| `curse` | `addCurse(p.deck, op.id)` |
| `cleanse` | 删掉第一张诅咒牌 |
| `removeGear` | 从 `p.equipment`、`p.rack.owned` 删掉 `op.id`，装在格子里的也拿下来，然后 `refreshGear(p)`。V4 没有现成的删除函数，要新写一个小的 |
| `supply` | `chapter.supplies[op.id] = (chapter.supplies[op.id] ?? 0) + 1` |
| `timeBonus` | `chapter.nextTimeBonus += op.n` |
| `extraTnt` | `chapter.nextExtraTnt += op.n` |
| `freeOil` | `chapter.nextRoomOilFree = true`；`entryCharges` 里有这个标记时 roomOil 记 0，`enterNode` 用完清掉。地图上下一层节点的油耗显示 0 |
| `summon` | `(chapter.nextSummons[p.slot] ??= []).push(op.kind)`；下一场有怪的战斗（growth / elite / boss）建好 world 后对每个 kind 调 `summonHelpers(p, kind, 1)`，然后清空。`settle` 只会给能带魂仆的人发这个 op |

界面（`renderRoom` 加 `event` 分支，照 `shrine(panel)` 的样子）：
- 事件插图（`MinerEvents.get(id).art` 对应的图，没有就用通用事件图）+ 标题 + 描述。
- 选项按钮：`options(id, playerCtx(me), stage)` 返回 `{ label, costText, hint, coop, gamble, soulBonus, enabled, reason }`。按钮上写 label 和 costText，小字写 hint；灰掉时写 reason。合力项显示「已有 x / 需要 k 人」，赌运项加骰子角标，引魂加成加紫色角标。
- 每个队员头像旁显示他选了什么（还没选显示「思考中」）。
- 本机同屏多人照神殿的 `shrineRecipient` 方式轮流选。

### 2.5 选路拔河
状态：`chapter.vote`（`MinerRouteVote.create` 返回的对象），共享快照里同步。`chapter.voteLosers` 保存上一次的输家。

开始：phase 变成 `'map'` 时（开局、`returnToMap`、换章），如果 `online` 且在线玩家 ≥2：
```js
chapter.vote = MinerRouteVote.create(
  availableNodes().map(id => routeNode(id)).map(n => ({ id: n.id, type: n.type, lane: n.lane })),
  getOccupiedPlayers().filter(isConnected).map(p => ({ slot: p.slot, hookPull: p.hookProfile.pull, downed: p.downed, headStart: chapter.voteLosers?.includes(p.slot) })));
```

推进：服务端现在只在 `phase === 'combat'` 时 `tick`。要加一条：`phase === 'map' && chapter.vote` 时每帧
```js
chapter.vote.events.length = 0;
const r = MinerRouteVote.tick(chapter.vote, dt);
for (const e of chapter.vote.events) playSound('routeVote', slots[e.slot]?.player ?? null,
  e.type === 'done' ? 'win' : e.type, e.type === 'heave' ? heavesOf(e.slot) : e.type === 'done' ? chapter.vote.result.reason : undefined);
if (r) { chapter.voteLosers = r.losers; chapter.vote = null; enterNode(routeNode(r.winner)); }
```
（`playSound` 的第四个参数怎么传给 `sfx.routeVote(kind, n)` 按现有 cue/detail 约定处理即可：detail 可以写成 `'heave:2'` 再在 `miner-audio.js` 拆开，或者直接用 `kind` + `n`。）

消息（非房主也允许，在 `if (!lead) return;` 之前处理）：
- `{ type: 'vote', action: 'cast', id }` → `MinerRouteVote.cast(chapter.vote, slot, id)`
- `{ type: 'vote', action: 'heave' }` → `const r = MinerRouteVote.heave(chapter.vote, slot, p.oil); if (r.ok) p.oil -= r.oilCost;`
- 投票进行中，房主原来的 `{ type: 'node', id }` 当作 `cast` 处理，不再直接进房。
- 有人掉线：`MinerRouteVote.drop(chapter.vote, slot)`。
- 带上 `scene()` 判断，丢掉过期消息（和现在一样）。

界面（`renderRoute`）：投票进行中时 `canEnter` 对所有人为 true，`onEnter(id)` 改发 `vote/cast`。用 `MinerRouteVote.view(vote, mySlot)` 画：
- 顶部：「全队选路 12 秒」，加时时显示「加时 +5」。
- 每个候选岔口：一圈进度环或横条（`share`），领先的发光；节点上画挂着的小钩子，颜色用各玩家的位次色。
- 每个玩家头像到他钩住的岔口画一根绳子（还在出钩时画虚线）。
- 底部按钮「咬牙拉 −3 灯油（剩 3 次）」，冷却和不够油时灰掉；快捷键空格。数字键 1~4 按候选从左到右甩钩。
- 结束时短暂高亮胜出的岔口 0.6 秒再进房。
- 提示文字：「点岔口甩钩。拉得多的岔口胜出，全员钩住同一处立刻出发。」

### 2.6 全员准备（第二优先，做完 2.2~2.5 再做）
`MinerRouteVote.createReady(action, slots, leader)` / `pressReady` / `dropReady` / `tickReady` / `readyView`：
- 用在「开始挑战」「继续」「离开商店」这些现在只有房主能点的按钮上：人人能点，按钮显示「准备 2/3」；全员点了就走；房主在 8 秒后再点一次可以强制出发。
- 营火改成个人：每人自己选「休息（+20 灯油）」或「锻造自己的一张牌」，全员选完结房。

## 3. 音效（已写好）
| 调用 | 什么时候 |
| --- | --- |
| `routeVote('cast')` | vote.events 里的 cast |
| `routeVote('latch')` | latch |
| `routeVote('heave', n)` | heave，n = 这个人第几次咬牙（1~3） |
| `routeVote('extend')` | extend |
| `routeVote('win', reason)` | done；reason 是 `'unanimous'` 时多一个和弦 |
| `eventRoom('reveal:<type>')` | 踏进「?」揭晓，type = event / growth / reliquary / shop / elite |
| `eventRoom('pick')` | 有人锁定事件选项 |
| `eventRoom('coopWin')` / `eventRoom('coopFail')` | 合力成功 / 人手不够 |

cast / latch 同一帧连发会自动只响一次。响度都在矿石拾取到怪物受击之间。

## 4. 美术（gpt）
1. `ui-v5/kit/ico-mystery.png`：地图「?」节点图标，尺寸、描边、配色和现有 `ico-*.png` 一致。必须有。
2. 事件插图：17 个 `art` 键 —— rubble、miner、dice、altar、spring、lender、chest、skeleton、mole、well、powder、lamp、cart、bag、lava、storm、crystal。至少先做一张通用事件图，其余能做多少做多少，缺的回退到通用图。
3. 拔河：钩子小图标（可复用现有钩爪素材缩小）、绳子、进度环。

## 5. 验收
1. `node tools/build-v4-test.mjs "$PWD"` 710/710。
2. `node tools/build-v4-integration-check.mjs`、`node tools/build-v4-online-check.mjs` 都 OK（加「?」后房间统计变了的话更新预期，不要放宽检查）。
3. `node tools/team-route-test.mjs "$PWD"` 全过。
4. 新加一个联机检查（两个 WebSocket 客户端）：
   - 两人钩同一岔口 → 约 1.6 秒进房（reason unanimous）。
   - 两人钩不同岔口 → 15 秒后按规则进房；队员（非房主）的 cast 生效。
   - 咬牙拉扣 3 灯油，第 4 次被拒。
   - 揭出事件后两人各选一项，结算后进结算页，快照里 `chapter.event` 清空、金币 / 灯油变化正确。
5. 浏览器双窗口：拔河绳子、进度、加时、先手提示正常；「?」揭晓有音效；事件卡选项灰显原因正确；装备三选一能领。
6. 单人：地图直接点击进房，和现在一样；「?」和事件都能玩。
7. 测试种子（第 1 章第 1 层就有揭成事件的「?」，事件是有合力项的「塌方的矿道」）：
   runSeed 66（r0l3 → r1l3）、73（r0l3 / r0l4 → r1l4）、129（r0l2 → r1l2）、206（r0l0 → r1l1）。
