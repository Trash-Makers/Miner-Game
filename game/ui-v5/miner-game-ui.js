/* Adapters from the live game and room protocol to the pixel scenes. */
(() => {
  'use strict';

  const UI = window.MinerUIv5;
  const kit = name => `ui-v5/kit/ico-${name}.png`;
  const equipment = id => `miner-pixel-v2/equipment/${id}.png`;
  const classArt = { ledger: 'ec_c1', hammer: 'dm_c2', scout: 'hw_c1', keeper: 'sv_c1' };
  const familyArt = { blast: 'dm_c2', arc: 'dm_r1', ember: 'my_2', heavy: 'dm_c1', greed: 'ec_c1', lamp: 'sv_c1', swift: 'hw_c1' };
  const sharedCardArt = { attack: 'dm_c1', skill: 'sk_c1', power: 'sk_r1', curse: 'my_5' };
  // 被动装备的图：v5 起装备不分角色，按名字认图（灯配灯、锚配锚、账簿配卷轴），认不出再按部位；
  // 以前按角色只有 4 张图 + 1 张火焰箱，129 件装备大多撞图
  const GEAR_ART_RULES = [
    [/雷管|引信|药包|雷线|爆炸|雷爆/, 'cs_3'],
    [/盔/, 'sv_c2'],
    [/锚|定海桩|压舱石/, 'my_6'],
    [/哨|号子|铃|笛/, 'sk_c1'],
    [/镜|眼|瞄具|估价|鉴定/, 'ec_c1'],
    [/账簿|算盘|总调度|调度/, 'ec_c2'],
    [/余烬|熔|焦|灼|血|沸|火/, 'my_2'],
    [/契|合同|单|券|签|额度|核销|分期|老矿图/, 'ec_r2'],
    [/骰|赌|轮盘|双或零|孤注|兔脚|大到不能倒/, 'ec_r1'],
    [/金|钱|利|分红|拍卖|零钱/, 'coin'],
    [/魂|灵|亡者|拾骨|引魂/, 'my_1'],
    [/电|磁|铜丝|电容|蓄电|导电/, 'dm_r2'],
    [/灯芯|灯罩|守灯|共明|永燃|暖灯|长明/, 'sv_r1'],
    [/灯|萤/, 'my_3'],
    [/瓶|急救|涂层/, 'oil_tonic'],
    [/袋|罐|包|车|筛/, 'sv_c1'],
    [/钻|楔|叉|锤|鞭|钩头|碎城/, 'dm_r1'],
    [/链|索|绳|丝|线|回廊/, 'hw_r1'],
    [/回旋|回力|乒乓|弹|反弹|风|投石/, 'wind'],
    [/环|腕|节拍|护板|甲|骨架|肩|衣|靴/, 'hw_c1'],
    [/心|晶|棱镜/, 'sk_r1'],
    [/爪|牙|钩|猎/, 'my_4'],
  ];
  const GEAR_ART_SLOT = { head: 'dm_c1', rope: 'dm_c2', glove: 'hw_r2', lamp: 'my_3', pack: 'cs_4', charm: 'sk_c2' };
  const gearArt = (gear, slot) => GEAR_ART_RULES.find(([re]) => re.test(gear.name))?.[1] ?? GEAR_ART_SLOT[slot] ?? 'forge';
  const roomDescriptions = {
    mine: '钩回指定数量的矿石。',
    hunt: '沿出怪口清剿守卫。',
    timed: '在倒计时内凑足矿金。',
    escort: '把运金车护送到出口，车上剩多少金就分多少。',
    elite: '迎战精英和它的守卫。',
    camp: '补灯油或锻造一张牌。',
    shop: '买装备、拆牌或还债。',
    shrine: '用灯油上限换装备。',
    reliquary: '把专属展台钩回来。',
    boss: '击退本章的矿井守卫。',
    mystery: '下井才揭晓，可能遇到事件或别的房间。',
    event: '队员各选一项，一起结算。',
  };
  const roomRewards = {
    growth: '装备 · 团队道具', elite: '较高阶装备', boss: '守卫遗物二选一',
    shrine: '可交易装备', reliquary: '专属装备或金币', camp: '灯油或牌组升级', shop: '可购买商品',
    mystery: '揭晓后可见', event: '由事件选择决定',
  };
  // 路线图上的装备倾向：前两件是这个颜色（开局头两次三选一是红蓝绿各一件，这个颜色一定在里面）
  const leanColor = node => ['growth', 'elite'].includes(node.type) ? V5.COLORS[node.lean] : null;
  const leanName = c => `${c.short === '无' ? '金' : c.short}色`;
  function leanReward(node) {
    const c = leanColor(node);
    if (!c) return null;
    return `${node.type === 'elite' ? '较高阶装备' : '装备'}偏<b style="color:${c.color}">${leanName(c)}</b>`;
  }
  // 信息栏「偏向」一行：这个颜色的三个关键词（开局头两次三选一是红蓝绿各一件，这个颜色排第一）
  function leanKeys(node, past) {
    const c = !past && leanColor(node);
    return c ? `<span style="color:${c.color}">${c.keys.map(k => V5.KEYWORDS[k].name).join('·')}</span>` : '';
  }
  const cardKinds = { attack: '攻击', skill: '技能', power: '能力', curse: '诅咒' };
  const nodeIcon = node => kit(({ boss: 'skull', event: 'card' })[node.type] ?? node.growthMode ?? node.type);
  const miners = () => getOccupiedPlayers();
  const isLeader = () => !online || online.canLead();
  const el = id => document.getElementById(id);
  const focus = element => element?.focus({ preventScroll: true });
  const focusStage = panel => focus(panel.querySelector(':scope > .ui5-stage'));
  const depth = (stage, row) => 40 + (stage * 8 + Math.max(0, row)) * 45;
  const money = value => `${value >= 0 ? '+' : '−'}${Math.abs(value)}`;
  const action = (id, local) => online ? online.send({ type: 'action', id }) : local(id);
  const members = (players, label) => players.length > 1 ? players.map(p => ({ id: p.slot, label: `${p.id} ${label}` })) : [];

  function cardView(id, upgraded = false) {
    const card = cardData(id, upgraded);
    return {
      id, name: card.name, rarity: card.rarity, rarityLabel: CARD_RARITIES[card.rarity],
      cost: card.cost, type: card.type, typeLabel: cardKinds[card.type], text: card.text,
      artUrl: equipment(familyArt[card.tags?.[0]] ?? classArt[card.char] ?? sharedCardArt[card.type]),
    };
  }

  // 装备图标：一张图集（miner-pixel-v2/gear-icons.png），按 id 取格子。
  // 18 格的是装备和空部位影子（slot:head…），11 格的是关键词徽记（kw:heavy…）和天赋（talent:red…）。
  // 放大倍数由外层的 --gk 决定（舞台里 1px/2px，舞台外跟 --hud-unit 走），只按整数倍放大
  const ICONS = globalThis.MinerGearIcons;
  if (ICONS) {
    document.documentElement.style.setProperty('--gaw', String(ICONS.w));
    document.documentElement.style.setProperty('--gah', String(ICONS.h));
  }
  function gearIcon(key, cls = '') {
    const c = ICONS?.cells[key];
    if (!c) return '';
    return `<i class="gi${cls ? ` ${cls}` : ''}" style="--gx:${c[0]};--gy:${c[1]};--gw:${c[2]}" aria-hidden="true"></i>`;
  }
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ'];
  const resLevel = n => V5.RES_NEED.filter(t => n >= t).length;
  const duosOf = counts => Object.keys(V5.DUOS).filter(k => V5.DUOS[k].keys.every(kw => (counts[kw] ?? 0) >= 2));

  // 拿到这件会怎样：穿到哪个部位、顶掉谁、能卖多少；关键词计数、共鸣等级、联动前后各是多少
  function gearDelta(p, id) {
    const rack = p?.rack;
    if (!rack?.v5 || !V4.GEAR[id]) return null;
    const pv = V5.previewEquip(rack, id);
    if (!pv) return null;
    if (pv.kind === 'A') return { kind: 'A', owned: pv.owned, res: [], duosOn: [], duosOff: [] };
    const before = V5.keywordCounts(rack);
    const after = { ...before };
    const add = (gid, sign) => {
      const kw = V5.kwOf(gid);
      if (kw) after[kw] = (after[kw] ?? 0) + sign * (V4.GEAR[gid].tier === 4 ? 2 : 1);
    };
    if (!pv.golden && !pv.duplicate) {
      if (pv.replaced) add(pv.replaced, -1);
      add(id, 1);
    }
    const kws = [...new Set([V5.kwOf(id), pv.replaced && V5.kwOf(pv.replaced)].filter(Boolean))];
    const res = kws.map(kw => {
      const from = before[kw] ?? 0, to = after[kw] ?? 0;
      return { kw, name: V5.KEYWORDS[kw].name, from, to, lvFrom: resLevel(from), lvTo: resLevel(to), next: V5.RES_NEED.find(t => t > to) ?? null };
    });
    const d0 = duosOf(before), d1 = duosOf(after);
    return { ...pv, slotName: V5.SLOT_NAME[pv.slot] ?? '', res, duosOn: d1.filter(k => !d0.includes(k)), duosOff: d0.filter(k => !d1.includes(k)) };
  }

  // 换装对比：一句话写清楚穿上去会顶掉什么（html 带小图标，text 给读屏和确认框）
  function swapLine(delta, id) {
    if (!delta) return null;
    if (delta.kind === 'A') return { kind: 'card', icon: '', html: delta.owned ? '再加一张进牌组' : '放进牌组', short: delta.owned ? '再加一张' : '进牌组' };
    const slot = delta.slotName;
    if (delta.duplicate) return { kind: 'dup', icon: gearIcon(id), html: `已是金色 · 折卖 <b>+${delta.sold}</b> 金`, short: `已金色 · 折卖 +${delta.sold}` };
    if (delta.golden) return { kind: 'gold', icon: gearIcon(id), html: `${slot}同件 → <b class="gold">金色 ×1.5</b>`, short: '同件升金色' };
    if (delta.replaced) return { kind: 'swap', icon: gearIcon(delta.replaced), old: delta.replaced,
      html: `换下「${gearName(delta.replaced)}」<b>+${delta.sold}</b> 金`, short: `换${gearName(delta.replaced)}` };
    return { kind: 'empty', icon: gearIcon(`slot:${String(delta.slot).replace(/\d$/, '')}`), html: `穿到空的${slot}`, short: `空${slot}` };
  }
  // 共鸣变化：每个关键词一段，升级/熄灭单独标色；最后是联动亮灭
  function resLines(delta) {
    if (!delta || delta.kind === 'A') return [];
    const out = delta.res.map(r => {
      let tail = '';
      if (r.lvTo > r.lvFrom) tail = ` <b class="up">共鸣${ROMAN[r.lvTo]}亮</b>`;
      else if (r.lvTo < r.lvFrom) tail = ` <b class="down">共鸣${ROMAN[r.lvFrom]}灭</b>`;
      else if (r.next) tail = ` · 差 ${r.next - r.to}`;
      const count = r.from === r.to ? `${r.to}` : `${r.from}→${r.to}`;
      return { kw: r.kw, html: `${gearIcon(`kw:${r.kw}`)}<span>${r.name} ${count}${tail}</span>`,
        short: `${r.name}${count}${r.lvTo > r.lvFrom ? `↑${ROMAN[r.lvTo]}` : r.lvTo < r.lvFrom ? `↓${ROMAN[r.lvTo] || '0'}` : ''}` };
    });
    for (const k of delta.duosOn) out.push({ html: `<span><b class="up">联动「${V5.DUOS[k].name}」亮</b></span>`, short: `联动「${V5.DUOS[k].name}」` });
    for (const k of delta.duosOff) out.push({ html: `<span><b class="down">联动「${V5.DUOS[k].name}」灭</b></span>`, short: '' });
    return out;
  }

  function itemView(id, p) {
    const gear = V4.GEAR[id];
    if (gear) {
      const info = V5.describeVariant(p?.rack ?? (itemView.empty ??= V5.newRack()), id);
      const card = gear.kind === 'A' ? cardView(gear.card) : null;
      const delta = gearDelta(p, id);
      const swap = swapLine(delta, id);
      const res = resLines(delta);
      return {
        id, name: gear.name, rarity: ['common', 'common', 'uncommon', 'rare', 'mythic'][gear.tier],
        rarityLabel: V4.TIER_NAME[gear.tier],
        tags: [card ? `主动 · ${card.cost} 矿能` : info.slotName, info.keywordName].filter(Boolean),
        text: card?.text ?? gear.text, color: info.colorHex, artUrl: card?.artUrl ?? equipment(gearArt(gear, V5.slotOf(id))),
        iconHtml: gearIcon(id), kwIconHtml: info.keyword ? gearIcon(`kw:${info.keyword}`) : '',
        slotName: info.slotName || (card ? '主动' : ''),
        swap, res, swapHtml: swap ? `<span class="gd-swap">${swap.icon}<span>${swap.html}</span></span>` : '',
        resHtml: res.length ? `<span class="gd-res">${res.map(r => `<span class="gd-kw">${r.html}</span>`).join('')}</span>` : '',
        // 商店一行：本件关键词计数（升级标箭头）· 换下谁 · 换下那件让哪个共鸣掉级 · 新亮的联动
        shortText: card ? '' : [res.find(r => r.kw === info.keyword)?.short ?? info.keywordName, swap?.short,
          ...res.filter(r => r.kw && r.kw !== info.keyword && r.short.includes('↓')).map(r => r.short),
          ...res.filter(r => !r.kw).map(r => r.short)].filter(Boolean).join(' · '),
      };
    }
    const item = ITEMS[id];
    const direct = /^(my_[1-6]|cs_[1-5]|oil_tonic)$/.test(id);
    return {
      id, name: item.name, rarity: item.rarity, rarityLabel: RARITY_LABELS[item.rarity],
      tags: item.tags.map(tag => FAMILIES[tag].name), text: item.text,
      artUrl: equipment(direct ? id : familyArt[item.tags[0]] ?? 'forge'),
    };
  }

  function renderRoute() {
    const panel = el('routeMap');
    const path = chapterPath();
    const available = availableNodes();
    const crew = miners().map(p => ({
      slot: p.slot, color: p.color, id: p.character, name: `${p.id} ${p.role}`,
      oilCurrent: Math.ceil(p.oil), oilMax: p.maxOil,
    }));
    const player = slots[online?.slot ?? 0].player;
    const vote = chapter.vote ? RouteVote.view(chapter.vote, player.slot) : null;
    if (vote?.me) {
      const { oil, minOil } = RouteVote.TUNING.heave;
      vote.me.canPay = player.oil >= oil + minOil;
    }
    const key = JSON.stringify([chapter.runSeed, legIndex(), path, crew, isLeader(), Boolean(vote),
      chapter.nextRoomOilFree, miners().map(p => [p.oil, p.downed, p.mods.roomHeal, p.mods.teamBranchOilReduce]),
      chapter.route.filter(node => node.peeked).length]);
    if (panel.ui5Key === key) {
      panel.updateRouteVote?.(vote);
      return;
    }
    const preservePan = Boolean(panel.ui5Key);
    panel.ui5Key = key;
    const active = document.activeElement?.dataset.node;
    const revealed = new Map(chapter.history.filter(entry => inLeg(entry) && entry.mystery)
      .map(entry => [entry.id, entry]));
    panel.updateRouteVote = UI.renderRouteMap(panel, {
      route: chapter.route, layout: RouteV5.layout(chapter.route, { width: 220, top: 44, seed: routeSeed() }),
      path, available, reachable: RouteV5.reachable(chapter.route, path),
      pal: UI.paletteForStage(chapter.stage), bossRow: RouteV5.ROWS - 1, sel: Math.max(0, available.indexOf(active)), crew,
      voting: Boolean(vote), preservePan, canEnter: Boolean(vote) || isLeader(), depthOfRow: row => depth(legIndex(), row),
      chapterLabel: `<div class="s">${endlessLoop() ? `无尽第 ${endlessLoop()} 圈 · 第 ${chapter.stage + 1} 章<br>` : `第 ${chapter.stage + 1} 章 · `}井深 ${depth(legIndex(), 0)}~${depth(legIndex(), RouteV5.ROWS - 1)} m</div><div>${STAGES[chapter.stage].name}</div>`,
      legend: ['mine', 'timed', 'hunt', 'escort', 'elite', 'camp', 'shop', 'shrine', 'reliquary', 'mystery'].map(id => ({
        icon: kit(id), label: ({ mine: '采矿', timed: '限时', hunt: '清剿', escort: '护送', elite: '精英', camp: '营火', shop: '商店', shrine: '祭坛', reliquary: '灯室', mystery: '未知' })[id],
      })).concat([{ html: '<i class="ui5-lean-key" aria-hidden="true"></i>', label: '装备偏向' }]),
      getNodeView(node) {
        // 进过的「?」照记录显示；事件里看清了的「?」显出原形（还没进）
        const past = revealed.get(node.id) ?? (node.peeked ? { ...node.peeked, peek: true } : null);
        if (past) node = { ...node, ...past };
        const charges = entryCharges(node);
        const uniform = charges.length > 0 && charges.every(({ oil }) => oil === charges[0].oil);
        const oilCost = uniform ? (charges[0].oil ? `每人扣 ${charges[0].oil} 油` : '') :
          charges.map(({ player, oil }) => `${player.id} −${oil}`).join(' ') + ' 油';
        const { archetypeName, modifierName } = node.preview ?? {};
        return {
          name: nodeName(node), desc: roomDescriptions[node.growthMode ?? node.type], icon: nodeIcon(node),
          revealed: Boolean(past),
          depthLabel: depth(legIndex(), node.depth), oilCost,
          lowOilNames: charges.filter(({ player, oil }) => player.oil <= oil).map(({ player }) => player.id),
          previewHtml: [['地形', archetypeName, ''], ['词缀', modifierName, ' bad'], ['偏向', leanKeys(node, past), '']].filter(([, value]) => value)
            .map(([label, value, tone]) => `<div class="row s ui5-preview"><span>${label}</span><b class="${tone}">${value}</b></div>`).join(''),
          rewardText: leanReward(node) ?? roomRewards[node.type],
          lean: node.lean && !past ? V5.COLORS[node.lean]?.color : null,
        };
      },
    }, {
      onEnter(id) {
        if (chapter.phase !== 'map' || !availableNodes().includes(id)) return;
        if (chapter.vote) {
          if (!chapter.vote.result) online.send({ type: 'vote', action: 'cast', id });
          return;
        }
        if (!isLeader()) return;
        window.minerAudio?.playUI('nodeDescend');
        if (online) online.send({ type: 'node', id });
        else enterNode(chapter.route.find(node => node.id === id));
      },
      onHeave: () => online.send({ type: 'vote', action: 'heave' }),
    });
    panel.updateRouteVote(vote);
    if (active) focus(panel.querySelector(`[data-node="${active}"]`));
  }

  function receiptText() {
    const receipt = chapter.rewardReceipt;
    if (!receipt || (online && online.slot !== receipt.slot)) return '';
    const name = slots[receipt.slot].player.id;
    if (receipt.kind === 'card') return `${name} 将「${CARDS[receipt.id].name}」加入牌组 · ${receipt.count} 张`;
    if (receipt.kind === 'item') return `${name} 收下「${gearName(receipt.id)}」`;
    if (receipt.kind === 'reroll') return `${name} ${receipt.gold ? '花 ' + receipt.gold + ' 金' : '免费'}重摇了一次`;
    return `${name} 放弃奖励 · +${receipt.gold} 金`;
  }

  function renderReward(reward) {
    const panel = el('clearReward');
    const players = miners().filter(p => online ? p.slot === online.slot : chapter.personalRewards[p.slot]);
    const p = players.find(p => p.slot === chapter.rewardRecipient) ?? players[0];
    if (!p) return;
    const items = reward.items.length > 0;
    // 重摇：普通三选一才有（守卫遗物、教程选牌没有）；价格按这名矿工本章用过几次算
    const reroll = items && reward.canSkip && reward.roll && !isTraining()
      ? { price: rerollPrice(p), gold: Math.floor(p.gold) } : null;
    // 本段战绩：多人时领奖前先看到自己这段打了多少、出力几成、拿了哪项「本段之最」
    const report = chapter.combatReport;
    const index = report && report.miners.length > 1 && !isTraining() ? report.miners.findIndex(m => m.slot === p.slot) : -1;
    const tally = index >= 0 ? combatTally(report)[index] : null;
    const tallyHtml = tally ? `<div><span class="tl"><b>本段战绩</b> · </span>出力 ${tally.share}%</div><div>${tallyLine(report.miners[index], true)}</div>`
      + (tally.awards.length ? `<div>${tally.awards.map(a => `<span class="ui5-award">${a}</span>`).join('')}</div>` : '') : '';
    const key = JSON.stringify([chapter.runSeed, legIndex(), chapter.current.id, p.slot, reward, reroll, players.map(player => player.slot), tallyHtml]);
    if (panel.ui5Key === key) return;
    panel.ui5Key = key;
    const choose = id => online ? online.send({ type: 'reward', id }) : claimReward(p, id);
    UI.renderCardChoices(panel, {
      displayItems: items, choices: items ? reward.items.map(id => itemView(id, p)) : reward.cards.map(id => cardView(id)),
      players: players.map(p => ({ slot: p.slot, avatarId: p.character, label: `${p.id} ${p.role}`, deckCount: p.deck.length })),
      recipientSlot: p.slot, tallyHtml,
      teamHint: `换人 <span class="ui5-key s">Tab</span> · ${p.deck.length} 张`,
      receipt: receiptText(),
      titleText: items ? (reward.canSkip ? '收获 · 挑一件装备' : `${STAGES[chapter.stage].boss}的遗物`) : '收获 · 挑一张放进牌组',
      subText: items && !reward.canSkip ? `[←][→] 挑一件　[Enter] 拿走${reward.nextItems?.length ? '　赌徒契约 · 双份' : ''}`
        : `[1][2][3] 选择　[←][→] 切换　${online ? '逾时自动领取' : '[S] 放弃'}`,
      canSkip: reward.canSkip,
      skipGoldText: `+${stageGold(TUNING.cardRewardSkipGold)} 金`,
      reroll: reroll && { label: reroll.price ? `${reroll.price} 金` : '免费', afford: reroll.gold >= reroll.price,
        title: reroll.price ? `花 ${reroll.price} 金换一组新的三件（手上 ${reroll.gold} 金）` : '每章第一次重摇免费，之后每次多花一点金币',
        rerolls: reward.rerolls ?? 0 },
      helpLines: rewardHelpLines(items, players.length > 1, reward.canSkip),
    }, {
      onPick: choose,
      onSkip: () => choose('skip'),
      onReroll: () => choose('reroll'),
      onDeck: () => window.openDeckBag?.(p.slot),
      onRecipientChange(slot) {
        chapter.rewardRecipient = slot;
        renderReward(getPendingReward());
        focusStage(panel);
      },
    });
    focusStage(panel);
  }

  function reportDetails(report) {
    const tally = combatTally(report);
    return report.miners.map((miner, i) => {
      const extra = [
        miner.refund && `返还 ${money(miner.refund)} 金`,
        miner.buildGold && `流派 ${money(miner.buildGold)} 金`,
        miner.bagGold && `问号袋 ${money(miner.bagGold)} 金`,
        report.miners.length > 1 && `救起 ${miner.revives} 人次`,
      ].filter(Boolean);
      const awards = tally[i].awards.length ? `　<span class="ui5-award s">${tally[i].awards.join(' · ')}</span>` : '';
      return `<div><b>${miner.name}</b>　出力 ${tally[i].share}%${awards}<br>入库 ${miner.oreGold} 金　奖励 ${money(miner.reward)} 金<br>
        收矿 ${miner.ores}（高级 ${miner.advanced}）　伤害 ${Math.round(miner.damage)}　击败 ${miner.kills}　挡弹 ${miner.blocks}<br>
        灯油 ${Math.ceil(miner.startingOil)} → ${Math.ceil(miner.endOil)}${miner.downed ? '（倒地）' : ''}${extra.length ? ' · ' + extra.join(' · ') : ''}</div>`;
    }).join('');
  }

  function nextLabel() {
    const node = chapter.current;
    if (chapter.phase === 'won') return '出井';
    if (node.training != null) {
      const next = node.training === 2 && globalThis.nextTraineeLabel?.();
      return node.training < 2 ? '下一段' : next ? `换 ${next} 下井` : '去采矿区';
    }
    return node.type === 'boss' ? '深入下一章' : '返回矿井图';
  }

  function advance() {
    if (!isLeader() || online?.pendingCount) return;
    if (chapter.phase === 'won') action('finish-run', finishVictory);
    else action('return-map', returnToMap);
  }

  function renderReport(report) {
    const panel = el('clearReport');
    const waiting = online?.pendingCount ?? 0;
    const key = JSON.stringify([chapter.runSeed, legIndex(), chapter.current?.id, report]);
    const label = waiting ? `等待 ${waiting} 人` : isLeader() ? nextLabel() : '等待房主';
    const next = panel.querySelector('.ui5-next-btn');
    if (panel.ui5Key === key && next) {
      next.disabled = waiting > 0 || !isLeader();
      next.firstChild.textContent = label + ' ';
      return;
    }
    panel.ui5Key = key;
    const net = report.oreGold + report.refund + report.buildGold + report.bagGold + report.reward;
    const objective = report.mode === 'mine'
      ? { label: '收回矿石', to: report.gathered, fmt: n => `${n} / ${report.quota} 块` }
      : report.mode === 'timed'
        ? { label: '淘金达标时', to: report.qualifiedGold ?? report.oreGold + (report.refund ?? 0), fmt: n => `${n} / ${report.valueQuota} 金` }
        : report.mode === 'escort'
          ? { label: '运金车到站', to: report.escortCargo ?? 0, fmt: n => `${n} / ${report.escortStart ?? n} 金` }
          : { label: '击败敌人', to: report.kills, fmt: n => `${n} / ${report.enemies} 只` };
    const tally = combatTally(report);
    const multi = report.miners.length > 1;
    // 三人以内每人多一行「伤害 · 收矿 · 救起 · 挡弹」；四个人放不下，只留名字、击败、矿和本段之最
    const roomy = report.miners.length <= 3;
    const crew = report.miners.map((m, i) => ({
      id: slots[m.slot].player.character, label: `${slots[m.slot].player.id}\u3000击败 ${m.kills}\u3000矿 ${m.oreGold}`,
      share: tally[i].share, best: tally[i].best, awards: tally[i].awards,
      sub: roomy ? [`伤害 ${Math.round(m.damage)}`, `收矿 ${m.ores}`, multi && `救起 ${m.revives}`, `挡弹 ${m.blocks}`].filter(Boolean).join(' · ') : '',
    }));
    const oil = report.miners.reduce((sum, m) => sum + Math.ceil(m.endOil), 0);
    UI.renderClearBoard(panel, {
      titleText: `收工 · ${nodeName(chapter.current)}`,
      lines: [
        { label: '用时', to: Math.round(report.duration * 10), fmt: n => `${(n / 10).toFixed(1)} 秒` },
        objective,
        { label: '矿石入库', to: report.oreGold, fmt: n => `${n} 金` },
        { label: '通关奖励', to: report.reward, fmt: n => `${money(n)} 金` },
        { label: '剩余灯油', to: oil, fmt: n => `${n} 油` },
      ],
      totalTo: net, totalFmt: n => `${money(n)} 金`, goldTotal: net, goldFmt: money,
      stampText: ({ mine: '挖完', timed: '收工', escort: '到站' })[report.mode] ?? '清场',
      crew, receipt: receiptText(), detailsHtml: reportDetails(report), nextLabel: label, nextDisabled: waiting > 0 || !isLeader(),
    }, { onNext: advance });
    focusStage(panel);
  }

  function shop(panel) {
    const offer = online ? chapter.shop : chapter.shop[chapter.shopRecipient];
    if (!offer) return roomSign(panel, '等待货架', '正在核对你的货架。');
    const p = slots[offer.recipientSlot].player;
    const gold = getTeamGold();
    const credit = shopCredit(p);
    const hold = p.rack.shopHold;
    const items = offer.gear.map((entry, index) => ({
      ...itemView(entry.id, p), id: `buy-gear-${index}`, cost: entry.price, sale: entry.sale, sold: entry.sold,
      afford: gold + credit >= entry.price, needsCredit: gold < entry.price && gold + credit >= entry.price,
      afterText: gold >= entry.price ? `买后金库剩 <b>${gold - entry.price}</b>`
        : gold + credit >= entry.price ? `金库 ${gold} 不够，记债 <b>${entry.price - gold}</b>` : `金库 ${gold}，还差 <b>${entry.price - gold - credit}</b> 金`,
      held: Boolean(entry.held), holding: isHeldOffer(p, entry),
      holdId: canHoldOffer(p, entry) ? `hold-gear-${index}` : null,
      holdOther: hold && !isHeldOffer(p, entry) ? gearName(hold.id) : null,
    }));
    const holdNote = hold && V4.GEAR[hold.id]
      ? `<b>留到下一家</b>　${itemView(hold.id, p).iconHtml ?? ''}${gearName(hold.id)} · ${hold.price} 金`
      : '<b>留货</b>　点开一件货选「留到下一家」：下一家商店还在、价格不变';
    const options = p.deck.flatMap((entry, index) => canRemoveCard(p, entry)
      ? [{ id: `remove-${index}`, label: `${index + 1}. ${deckCardName(entry)}`, name: deckCardName(entry) }] : []);
    const buy = id => action(id, id => shopAction(p, id));
    UI.renderShopCounter(panel, {
      recipientLabel: `${p.id} · 金库 ${gold}${credit ? ` · 可赊 ${credit}` : ''}${offer.deposit ? ` · 定金 −${offer.deposit}%` : ''}`, recipients: online ? [] : members(miners(), '的货架'),
      recipientSlot: p.slot, items, holdNote, notice: chapter.notice, gearShop: true, gold,
      debt: p.rack.debt, repay: Math.min(p.gold, p.rack.debt),
      remove: offer.removeUsed ? null : { options, price: offer.remove, disabled: gold < offer.remove }, removeUsed: offer.removeUsed,
      respec: offer.respec != null ? { price: offer.respec, used: offer.respecUsed, points: talentSpent(p), disabled: gold < offer.respec } : null,
      leaveDisabled: !isLeader(),
    }, {
      onBuyItem: buy, onHoldItem: buy, onRemoveConfirm: buy, onRepay: () => buy('repay-debt'), onRespec: () => buy('respec-talent'), onLeave: () => action('leave-shop', roomAction),
      onDeck: () => window.openDeckBag?.(p.slot),
      onRecipientChange(slot) { chapter.shopRecipient = slot; renderChapter(false); },
    });
  }

  function camp(panel) {
    const smith = isLeader() ? miners().flatMap(p => p.deck.flatMap((entry, index) => {
      const card = CARDS[entry.id];
      if (entry.up || !card.up) return [];
      const before = cardData(entry.id), after = cardData(entry.id, true);
      return [{ id: `smith-${p.slot}-${index}`, name: card.name, label: `${p.id} ${card.name}`,
        beforeText: `${before.cost} 矿能 · ${before.plainText}`, afterText: `${after.cost} 矿能 · ${after.text}` }];
    })) : [];
    UI.renderCampfire(panel, {
      restLabel: `存活者各补 ${CAMP_OIL} 油 · 最多补到上限少 1`, restDisabled: !isLeader(), smith,
      studyLabel: '全队每人天赋点 +1', studyDisabled: !isLeader(),
      notice: isLeader() ? '全队选择一次' : '等待房主选择',
    }, { onRest: () => action('rest', campAction), onStudy: () => action('study', campAction), onSmithConfirm: id => action(id, campAction) });
  }

  function shrine(panel) {
    const open = miners().filter(p => chapter.deals[p.slot] && !chapter.deals[p.slot].done);
    const p = online ? open.find(p => p.slot === online.slot) : open.find(p => p.slot === chapter.shrineRecipient) ?? open[0];
    const deal = id => { if (p) action(id, id => shrineAction(p, id)); };
    UI.renderShrineAltar(panel, {
      lampMaxText: p ? `${p.id} ${p.role} · 灯油上限 ${p.maxOil}` : '等待队友确认',
      recipients: online ? [] : members(open, '的交易'), recipientSlot: p?.slot,
      deals: p ? chapter.deals[p.slot].choices.map(id => ({
        ...itemView(id), costText: `−${ITEMS[id].dealCost} 灯油上限`, disabled: p.downed || p.maxOil <= ITEMS[id].dealCost,
      })) : [],
    }, {
      onPick: deal, onLeave: () => deal('leave-shrine'),
      onRecipientChange(slot) { chapter.shrineRecipient = slot; renderChapter(false); },
    });
  }

  function renderEvent(panel) {
    const event = chapter.event;
    const story = MineEvents.get(event.id);
    const players = miners();
    const pending = players.filter(p => event.picks[p.slot] === null);
    const p = online ? slots[online.slot].player : pending[0];
    const mine = event.picks[p.slot];
    const options = MineEvents.options(event.id, eventPlayerContext(p), tierStage());
    const votes = Object.values(event.picks);
    const needed = MineEvents.coopNeed(players.length);
    const art = 'ui-v5/kit/events/';
    const stage = UI.mountStage(panel, { autoResize: true });
    stage.innerHTML = `
      <img class="ui5-bg-art" src="miner-pixel-v2/screens/route.png" alt="">
      <div class="ui5-shade"></div>
      <section class="ui5-event-card ui5-plank" aria-labelledby="mineEventTitle">
        <header class="ui5-event-intro">
          <img class="ui5-event-art" src="${art + story.art}.png" alt="">
          <div>
            <h2 class="t" id="mineEventTitle">${story.name}</h2>
            <p>${story.text}</p>
            <div class="s ui5-event-turn">${mine ? '已锁定 · 等待队友' : `${p.id} ${p.role} 请选择一项`}</div>
          </div>
        </header>
        <div class="ui5-event-options">
          ${options.map(({ id, label, costText, hint, coop, gamble, soulBonus, enabled, reason }, index) => `
            <button type="button" class="ui5-event-choice ui5-paper${mine === id ? ' is-picked' : ''}"
              data-action="event-${id}" ${mine || !enabled ? 'disabled' : ''}>
              <span class="ui5-event-option-title"><span class="ui5-key s">${index + 1}</span> ${label}</span>
              ${costText ? `<span class="ui5-event-cost s">−${costText}</span>` : ''}
              <span class="s">${hint}</span>
              <span class="ui5-event-badges s">
                ${coop ? `<span>合力 ${votes.filter(v => v === id).length}/${needed} 人</span>` : ''}
                ${gamble ? '<span class="gamble">赌运</span>' : ''}
                ${soulBonus ? '<span class="soul">引魂加成</span>' : ''}
              </span>
              ${reason ? `<span class="ui5-event-reason s">${reason}</span>` : ''}
            </button>`).join('')}
        </div>
        <div class="ui5-event-crew" aria-label="队友的选择">
          ${players.map(player => {
            const choice = event.picks[player.slot];
            const label = choice ? MineEvents.options(event.id, eventPlayerContext(player), tierStage())
              .find(option => option.id === choice)?.label : '思考中';
            return `<div class="ui5-event-seat" style="--seat-accent:${player.color}">
              <div class="ui5-event-avatar" aria-hidden="true"><div style="background-image:url(${globalThis.MinerCharacterArt?.url(player.character, 'avatar') ?? `miner-pixel-v2/characters/${player.character}/avatar.png`})"></div></div>
              <div class="s"><span>${player.id} ${player.role}</span><span>${label ?? '离开'}</span></div>
            </div>`;
          }).join('')}
        </div>
      </section>`;
    const illustration = stage.querySelector('.ui5-event-art');
    illustration.addEventListener('error', () => { illustration.src = art + 'default.png'; }, { once: true });
    const buttons = [...stage.querySelectorAll('.ui5-event-choice')];
    for (const button of buttons) button.onclick = () => action(button.dataset.action, id => eventAction(p, id));
    stage.onkeydownUi5 = e => {
      const button = /^Digit[1-3]$/.test(e.code) && buttons[Number(e.code.at(-1)) - 1];
      if (!button || button.disabled) return false;
      if (!e.repeat) button.click();
      return true;
    };
  }

  // 房间木牌：两根铁链吊着一张纸告示，抬头是房间图标和房名，下面是地形/词缀和规则。
  function roomSign(panel, title, notice, buttonLabel, id, handler, disabled = false, extra = {}) {
    const stage = UI.mountStage(panel, { autoResize: true });
    const tags = (extra.tags ?? []).filter(([, value]) => value);
    stage.innerHTML = `<img class="ui5-bg-art" src="miner-pixel-v2/screens/route.png" alt=""><div class="ui5-shade"></div>
      <div class="ui5-chain" style="left:120px;top:0;height:40px"></div><div class="ui5-chain" style="left:305px;top:0;height:40px"></div>
      <div class="ui5-paper ui5-room-sign">
        <div class="ui5-plank ui5-room-head"><img class="ui5-room-icon" alt="" hidden><h2 class="t"></h2></div>
        <div class="ui5-room-tags s"></div><p></p>
        <button type="button" class="ui5-btn"><span class="label"></span> <span class="ui5-key s">Enter</span></button>
      </div>`;
    stage.querySelector('h2').textContent = title;
    const icon = stage.querySelector('.ui5-room-icon');
    if (extra.icon) { icon.src = extra.icon; icon.hidden = false; }
    stage.querySelector('.ui5-room-tags').innerHTML = tags.map(([label, value, tone]) =>
      `<span class="ui5-chip">${label}</span><b class="${tone ?? ''}">${value}</b>`).join('');
    stage.querySelector('.ui5-room-tags').hidden = !tags.length;
    stage.querySelector('p').textContent = notice;
    const button = stage.querySelector('button');
    button.querySelector('.label').textContent = buttonLabel;
    button.hidden = !buttonLabel;
    button.dataset.action = id ?? '';
    button.disabled = disabled;
    button.onclick = handler;
    stage.onkeydownUi5 = e => {
      if (e.key !== 'Enter' || e.target.closest('button') || button.disabled || button.hidden) return false;
      button.click();
      return true;
    };
  }

  // 联机开局：每人在自己的教程房里走完三段，先走完的人在这里等队友，到齐自动去采矿区（没有按钮）
  function renderMuster(panel) {
    const crew = miners();
    if (chapter.phase === 'trained' || !chapter.muster) {
      roomSign(panel, '教程完成', chapter.notice || '去井底和队友会合。', '', null, null, true);
      return;
    }
    const lines = crew.map(p => {
      const seat = chapter.muster[p.slot];
      if (!seat) return '';
      const status = seat.done ? '已到井底' : `教程第 ${seat.round + 1}/3 段` + (seat.steps && seat.round === 0 ? ` · 第 ${seat.step + 1}/${seat.steps} 步` : '');
      return `${p.id} ${p.role}：${status}`;
    }).filter(Boolean);
    const waiting = crew.filter(p => chapter.muster[p.slot] && !chapter.muster[p.slot].done).length;
    roomSign(panel, '井底集合', `每个人先在自己的井道里走完三段教程，到齐后一起坐升降台去采矿区。还差 ${waiting} 人。\n` + lines.join('\n'),
      '', null, null, true);
  }

  function renderRoom() {
    const panel = el('roomScene');
    const active = document.activeElement;
    const activeAction = panel.contains(active) && active.dataset.action;
    if (['muster', 'trained'].includes(chapter.phase)) {
      renderMuster(panel);
    } else if (chapter.phase === 'room') {
      const { type, growthMode, preview } = chapter.current;
      if (type === 'shop') shop(panel);
      else if (type === 'camp') camp(panel);
      else if (type === 'shrine') shrine(panel);
      else if (type === 'event') renderEvent(panel);
      else {
        const rules = growthRules(growthMode);
        const notice = {
          mine: `拉回 ${rules.quota} 块矿石。金圈标记高级矿，猎脉可以先挑小矿。`,
          hunt: '击退从固定出怪口来袭的守卫。灰渣值 0 金，会持续补充。',
          timed: `${TIMED_GROWTH_SECONDS[chapter.stage] + chapter.nextTimeBonus} 秒内带回 ${rules.valueQuota} 金。矿袋能存 3 块矿（灰渣最多 2 块），扔出时先扔最后拉回的那块，所以先钩彩矿再钩灰渣，就能留着矿金用灰渣打怪。达标后可立即收工。`,
          escort: '运金车沿铁轨自己慢慢走，钩它或拿矿砸它能推一把。劫车怪会扑上去堵车、偷金，先打掉它们（车被堵住时，钩子和矿会从车上穿过去）。矿扔进车里能装货（按半价，最多装到两倍）。到站时车上剩多少金，就分多少。',
        }[growthMode];
        const id = 'growth-' + growthMode;
        roomSign(panel, nodeName(chapter.current), notice,
          isLeader() ? '开始挑战' : '等待房主', id, () => action(id, roomAction), !isLeader(),
          { icon: nodeIcon(chapter.current), tags: [['地形', preview.archetypeName], ['词缀', preview.modifierName, 'bad']] });
      }
    } else {
      const waiting = online?.pendingCount ?? 0;
      roomSign(panel, `${nodeName(chapter.current)} · 已完成`, chapter.notice,
        waiting ? `等待 ${waiting} 人领完` : isLeader() ? nextLabel() : '等待房主',
        chapter.phase === 'won' ? 'finish-run' : 'return-map', advance, Boolean(waiting) || !isLeader(),
        { icon: nodeIcon(chapter.current) });
    }
    if (activeAction) focus([...panel.querySelectorAll('[data-action]')].find(button => button.dataset.action === activeAction && !button.disabled));
    if (!panel.contains(document.activeElement)) focusStage(panel);
  }

  function showOverlay(title, sub) {
    const panel = el('overlay');
    const won = chapter.phase === 'won';
    const key = JSON.stringify([chapter.runSeed, legIndex(), chapter.current?.id, title, sub, canDiveOn() && isLeader()]);
    if (panel.ui5Key === key) {
      panel.querySelector('#overlayRestart').disabled = !isLeader();
      return;
    }
    panel.ui5Key = key;
    panel.hidden = false;
    const current = chapter.current;
    const progress = chapter.history.filter(entry => !entry.id.startsWith('training-')).length;
    const max = RouteV5.ROWS * STAGES.length;
    const extra = globalThis.runOverlayExtras?.() ?? {};
    // 每个矿工带出来（或带下去）的 7 个部位：空着的画部位影子，金色的描金边
    const gearRow = p => V5.SLOTS.map(slot => {
      const id = p.rack?.equip?.[slot];
      const slotName = V5.SLOT_NAME[slot] ?? '';
      if (!id) return { icon: gearIcon(`slot:${slot.replace(/\d$/, '')}`), empty: true, title: `${slotName}：空着` };
      const v = V5.describeVariant(p.rack, id);
      return { icon: gearIcon(V5.baseOf(id)), golden: v?.golden, color: v?.colorHex, title: `${slotName}：${v?.name ?? ''}${v?.golden ? '（金色）' : ''}` };
    });
    UI.renderOverlay(panel, {
      victory: won, chapterLine: [`${endlessLoop() ? `无尽第 ${endlessLoop()} 圈 · ` : ''}第 ${chapter.stage + 1} 章 · ${STAGES[chapter.stage].name} · 井深 ${depth(legIndex(), current?.depth ?? 0)} m`, ...(extra.tags ?? [])].join(' · '),
      deathLine: current ? `倒在「${[nodeName(current), current.preview?.archetypeName].filter(Boolean).join(' · ')}」` : '',
      deathReason: title.split(' · ')[0], epitaph: won ? sub : '封井名册上又添了一行字。',
      stats: [{ label: '走过的岔口', value: progress }, { label: '金库剩余', value: getTeamGold() },
        { label: '用时', value: extra.clock ?? '—' },
        { label: '打出的牌', value: miners().reduce((count, p) => count + (p.cardsPlayed ?? 0), 0) },
        { label: '击败的守卫', value: (chapter.runKills ?? 0) },
        { label: '新点亮图鉴', value: extra.litTotal ?? 0, title: extra.litTitle }],
      crew: miners().map(p => ({ id: p.character, name: p.id, deck: p.deck.length, talents: p.rack?.talent?.earned ?? 0, gear: gearRow(p), downed: Boolean(p.downed) })),
      record: extra.record ?? null, unlockHint: extra.unlockHint ?? '',
      unlockPct: Math.min(100, Math.round(100 * progress / max)), unlockLabel: '全程进度',
      restartDisabled: !isLeader(), showCountButtons: !online,
      dive: won && canDiveOn() ? { label: `继续下潜 · 第 ${endlessLoop() + 1} 圈`, hint: `从第 1 章的地形再绕一圈：${endlessRuleText(endlessLoop() + 1)}。装备、牌组、金库都带着，灯油回满。`, disabled: !isLeader() } : null,
    }, { onRestart: (count = currentPlayerCount) => action('restart', () => initGame(count)), onBack: returnToTitle, onDive: () => action('dive-on', diveOn) });
    focusStage(panel);
  }

  function hideOverlay() {
    const panel = el('overlay');
    if (panel.hidden) return;
    panel.hidden = true;
    panel.ui5Key = null;
    UI.disableStage(panel);
  }

  // 全游戏只用两档字：小字 --hud-fs-s、正文 --hud-fs（战斗栏、按钮、画布里的字都用这两档）。
  // 像素字只在 12 个“屏幕真实像素”的整数倍时清晰，所以按设备像素取整：
  // 125%/150% 缩放的电脑和手机上也不会发糊；最小一档不小于约 12 个 CSS 像素。
  // 小字和舞台同一规则（MinerUIv5.smallTextDev）：3 倍 18 像素（1920×945 等非全屏窗口），4、5 倍 24 像素，6 倍 36 像素。
  const tiers = { unit: 1, small: 12, big: 12, touch: 24 };
  function fitViewport() {
    const dpr = window.devicePixelRatio || 1;
    const least = Math.max(1, Math.round(dpr));
    const unitDev = Math.max(least, Math.floor(Math.min(window.innerWidth / 426, window.innerHeight / 240) * dpr + 1e-6));
    tiers.unit = unitDev / dpr;
    tiers.small = UI.smallTextDev(unitDev, least) / dpr;
    tiers.big = 12 * Math.max(least, Math.floor(unitDev * 2 / 3)) / dpr;
    // 触屏大按键：手机上正文还是约 12 像素，按键字用小字的两倍（约 24 像素）；
    // 平板、触屏电脑正文已到 24 像素以上，按键字就用正文，不再翻倍到 36/48 像素把「甩出」「出钩」撑出按钮
    tiers.touch = tiers.big >= 24 - 1e-6 ? tiers.big : tiers.small * 2;
    const root = document.documentElement.style;
    root.setProperty('--hud-unit', tiers.unit + 'px');
    root.setProperty('--hud-fs', tiers.big + 'px');
    root.setProperty('--hud-fs-s', tiers.small + 'px');
    root.setProperty('--hud-fs-x', tiers.small * 2 + 'px');
    root.setProperty('--hud-fs-t', tiers.touch + 'px');
    // 小字相对 12 CSS 像素放大了几倍：底栏宽度、高度按它一起放大，字变大不挤
    root.setProperty('--hud-ks', String(tiers.small / 12));
    // 像素小图（16/32 格的头像）只能整数倍放大，取 --hud-ks 的整数部分，1.5 倍档时不糊
    root.setProperty('--hud-ik', String(Math.max(1, Math.floor(tiers.small / 12 + 1e-6))));
    root.setProperty('--dev-px', 1 / dpr + 'px');
    // 电脑版外框要贴着 426×240 舞台画：和 MinerUIv5.mountStage 同样按设备像素取整算舞台左上角
    const cw = document.documentElement.clientWidth || window.innerWidth;
    const ch = document.documentElement.clientHeight || window.innerHeight;
    root.setProperty('--stage-l', Math.floor((cw - 426 * tiers.unit) / 2 * dpr) / dpr + 'px');
    root.setProperty('--stage-t', Math.max(0, Math.floor((ch - 240 * tiers.unit) / 2 * dpr) / dpr) + 'px');
  }

  const prefs = { motion: false, tooltips: true };
  try {
    const saved = JSON.parse(localStorage.getItem('deep-claw-ui-settings') ?? 'null');
    if (saved) Object.assign(prefs, { motion: saved.motion === true, tooltips: saved.tooltips !== false });
  } catch { /* Browser storage may be unavailable. */ }
  function applyPrefs() {
    document.documentElement.classList.toggle('ui5-reduce-motion', prefs.motion);
    document.documentElement.classList.toggle('ui5-hide-hints', !prefs.tooltips);
  }
  applyPrefs();

  const settings = { currentTab: '声音', focusRow: 0, tabs: null };
  function renderSettings(moveFocus = false) {
    const panel = el('shaftSettings');
    const audio = window.minerAudio?.settings() ?? { master: 100, music: 100, effects: 100, muted: true };
    settings.tabs = {
      声音: [['总音量', 'slider', audio.master], ['音乐', 'slider', audio.music], ['音效', 'slider', audio.effects], ['静音', 'lever', audio.muted], ['正在播放', 'text', audio.nowPlaying ?? (audio.muted ? '静音中' : '还没开始')]],
      画面: [['减弱震动和闪光', 'lever', prefs.motion]],
      操作: [['出钩 / 甩矿', 'keys', ['W', 'S', '空格']], ['转向 / 救援', 'keys', ['A', 'D', 'E']], ['出牌 / 重掷 / 暂停', 'keys', ['1–2', 'R', 'Esc']]],
      辅助: [['教学提示文字', 'lever', prefs.tooltips]],
    };
    UI.renderSettingsPanel(panel, settings, {
      onClose: closeShaftSheet,
      onChange(tab, index, value) {
        if (tab === '声音') {
          window.minerAudio?.configure(['master', 'music', 'effects', 'muted'][index], value);
        } else {
          prefs[tab === '画面' ? 'motion' : 'tooltips'] = value;
          try { localStorage.setItem('deep-claw-ui-settings', JSON.stringify(prefs)); } catch { /* Session settings still work. */ }
          applyPrefs();
        }
        window.minerAudio?.playUI(tab === '声音' && index !== 3 ? 'uiTick' : 'uiConfirm');
        renderSettings(true);
      },
    });
    if (moveFocus) focusStage(panel);
  }

  function bindKeys(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (!(e.target instanceof Element) || e.target.closest('input, textarea'))) return;
    const sheet = el('shaftSheet');
    const pause = el('pauseOverlay');
    let panel;
    if (sheet.open) {
      if (!el('shaftSettings').hidden) panel = el('shaftSettings');
      else return;
    } else if (pause.open) panel = pause;
    else if (!el('overlay').hidden) panel = el('overlay');
    else panel = [...el('chapter').querySelectorAll(':scope > .ui5-scene:not([hidden])')].find(node => !el('chapter').hidden);
    if (panel && UI.dispatchKey(panel, e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  window.MinerGameUI = {
    renderRoute, renderReward, renderReport, renderRoom, showOverlay, hideOverlay, renderSettings, advance,
    focusStage, itemView, reduceMotion: () => prefs.motion,
    gearArtUrl: id => equipment(gearArt(V4.GEAR[id], V5.slotOf(id))), gearIcon, gearDelta,
    textTiers: () => ({ ...tiers }),
    init() {
      fitViewport();
      window.addEventListener('resize', fitViewport);
      // 浏览器缩放（Ctrl +/-）只改 devicePixelRatio、不一定触发 resize
      const watchDpr = () => matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => { fitViewport(); watchDpr(); }, { once: true });
      try { watchDpr(); } catch { /* 老浏览器没有 resolution 媒体查询 */ }
      window.addEventListener('keydown', bindKeys, { capture: true });
      UI.wireTopbarControls(el('roomCode'), el('onlineCount'));
    },
  };
})();
