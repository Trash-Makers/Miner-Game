// Canvas presentation of the active room, driven by the shared combat state.
const WORLD_DEVICE_COLORS = {
  lever: '#f5cb80', chain: '#ef9872', bumper: '#86e1c4', kicker: '#80bfb5', plate: '#e2a870',
  barrel: '#e86d53', boulder: '#bc9e83', cart: '#c49b74', bell: '#ffd471', chest: '#e2bb57',
  geyser: '#ffc277', portal: '#b196ff', valve: '#f4b46a', lamp: '#f6d580', convoy: '#ffd36b', ratden: '#d2a76e',
};
const WORLD_DEVICE_MARKS = {
  lever: '柄', chain: '链', bumper: '弹', barrel: '药', boulder: '石', cart: '车',
  bell: '钟', chest: '箱', geyser: '泉', portal: '洞', valve: '阀', lamp: '灯', convoy: '金', ratden: '窝',
};

// 像素美术 v2 图集（index.html 里的 battleArt）；单独加载本文件做检查时没有它，就走旧画法。
function worldArt() {
  return typeof battleArt !== 'undefined' ? battleArt : null;
}

function worldCircle(x, y, r, fill, stroke, width = 2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function worldLine(x1, y1, x2, y2, color, width = 2, dash = []) {
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
}

// 字号统一走 index.html 的两档：标签字（界面小字）和图标里的单字（跟矿场等比）。
function worldLabel(x, y, text, color) {
  ctx.fillStyle = color;
  ctx.font = globalThis.MinerCanvasFont?.label || '12px "DeepClaw Pixel", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y);
}
// 挂在物体旁边的字：交给 index.html 的 fieldTag 摆到图外面、避开别的字；单独加载本文件时直接画在第一个位置。
function worldTag(text, color, spots, prio = 1) {
  if (typeof fieldTag === 'function') return fieldTag(text, color, spots, prio);
  const spot = spots[0];
  ctx.fillStyle = color;
  ctx.font = globalThis.MinerCanvasFont?.label || '12px "DeepClaw Pixel", monospace';
  ctx.textAlign = spot.align ?? 'center';
  ctx.textBaseline = spot.baseline ?? 'top';
  ctx.fillText(text, spot.x, spot.y);
  ctx.textBaseline = 'alphabetic';
}
// 登记一块不让字压上去的图（世界坐标）
function worldKeep(box) {
  if (typeof fieldKeep === 'function') fieldKeep(...box);
}
// v2 小图在矿场里占的框（2 倍放大，按锚点）；没有图时用半径。
function worldPixelBox(entry, x, y, r) {
  if (!entry) return [x - r, y - r, x + r, y + r];
  const [w, h] = entry.rect.slice(2), [ax, ay] = entry.anchor;
  return [x - ax * 2, y - ay * 2, x + (w - ax) * 2, y + (h - ay) * 2];
}
// 机关名、洞口提示的候选位置：图的正下方，放不下就正上方，再不行放右边、左边。
function worldTagSpots(x, box) {
  const mid = (box[1] + box[3]) / 2;
  return [{ x, y: box[3] + 2 }, { x, y: box[1] - 2, baseline: 'bottom' },
    { x: box[2] + 3, y: mid, align: 'left', baseline: 'middle' }, { x: box[0] - 3, y: mid, align: 'right', baseline: 'middle' }];
}
function worldMark(x, y, text, color) {
  ctx.fillStyle = color;
  ctx.font = globalThis.MinerCanvasFont?.mark || '12px "DeepClaw Pixel", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y);
}

function drawWorldGround(room) {
  ctx.save();
  for (const rail of room.rails) {
    ctx.fillStyle = '#604a44';
    for (let x = rail.x1; x <= rail.x2; x += 20) ctx.fillRect(x, rail.y - 9, 4, 18);
    for (const dy of [-5, 5]) worldLine(rail.x1, rail.y + dy, rail.x2, rail.y + dy, '#887369');
  }
  if (room.escort) drawEscortTrack(room);
  if (room.vault) {
    const { x1, y1, x2, y2 } = room.vault;
    ctx.fillStyle = 'rgba(185,126,55,.13)';
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
  }
  for (const m of room.mechanisms) {
    if (m.kind === 'puddle') worldCircle(m.x, m.y, m.r, 'rgba(40,109,125,.36)', '#497788');
    if (m.kind === 'lava_pool') worldCircle(m.x, m.y, m.r, 'rgba(225,73,28,.28)', '#b66a48');
  }
  for (const h of room.hazards) {
    if (h.line) worldLine(...h.line, 'rgba(210,91,45,.33)', h.r * 2);
    else worldCircle(h.x, h.y, h.r, 'rgba(210,91,45,.33)', '#a36140');
  }
  if (room.lavaBands) {
    const height = room.lavaBands * room.lava.band;
    const top = H - height;
    ctx.fillStyle = 'rgba(167,47,25,.64)';
    ctx.fillRect(0, top, W, height);
    worldLine(0, top, W, top, '#f58b55', 3);
    for (let band = 1; band < room.lavaBands; band++) {
      worldLine(0, top + band * room.lava.band, W, top + band * room.lava.band, '#8c453b', 2, [9, 5]);
    }
  }
  ctx.restore();
}

// 护送房：走过的那段铁轨描成金色，终点立一个木门框写「出口」
function drawEscortTrack(room) {
  const { from, to, y } = room.escort;
  const cart = room.mechanisms.find(m => m.kind === 'convoy');
  if (cart) for (const dy of [-5, 5]) worldLine(from, y + dy, cart.x, y + dy, '#e8b85a', 2);
  const dir = Math.sign(to - from) || 1;
  const x = to + dir * 6;
  ctx.fillStyle = '#5a3d2a';
  ctx.fillRect(x - 3, y - 44, 6, 52);
  ctx.fillRect(x - dir * 34 - 3, y - 44, 6, 52);
  ctx.fillRect(Math.min(x, x - dir * 34) - 6, y - 50, 46, 8);
  ctx.fillStyle = '#a8743f';
  ctx.fillRect(Math.min(x, x - dir * 34) - 4, y - 48, 42, 4);
  ctx.fillStyle = '#ffd36b';
  ctx.fillRect(x - dir * 17 - 3, y - 42, 6, 6);
  worldKeep([Math.min(x, x - dir * 34) - 6, y - 50, Math.max(x, x - dir * 34) + 6, y + 8]);
  worldTag('出口', '#ffe08a', [{ x: x - dir * 17, y: y - 52, baseline: 'bottom' }, { x: x - dir * 17, y: y + 12 }], 2);
}

function drawEscortConvoy(room, m) {
  const escort = room.escort;
  const art = worldArt()?.manifest.devices?.cart?.idle;
  const nugget = worldArt()?.manifest.oreArt?.common?.small;
  const scale = 3;
  ctx.save();
  if (m.state.blocked && (reducedMotion.matches || Math.floor(room.time * 6) % 2)) worldCircle(m.x, m.y, m.r + 6, 'rgba(255,90,70,.12)', '#ff7a5c', 3);
  // 车上的金：开局 3 堆，装满（两倍）6 堆，偷光了就空车
  const ratio = escort?.cargo0 ? escort.cargo / escort.cargo0 : 1;
  const heaps = Math.max(0, Math.min(6, Math.round(ratio * 3)));
  const top = m.y - 10;
  for (let i = 0; i < heaps; i++) {
    const hx = m.x + (i % 3 - 1) * 14 * (i < 3 ? 1 : 0.6), hy = top - (i < 3 ? 0 : 9);
    if (nugget) worldArt().pixel(ctx, nugget, hx, hy, { scale: 2 });
    else worldCircle(hx, hy, 7, '#f2c14e', '#7a5320');
  }
  let box = [m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r];
  if (art) {
    worldArt().pixel(ctx, art, m.x, m.y, { scale, mirror: m.dir < 0 });
    const [w, h] = art.rect.slice(2), [ax, ay] = art.anchor;
    box = [m.x - ax * scale, Math.min(m.y - ay * scale, top - 16), m.x + (w - ax) * scale, m.y + (h - ay) * scale];
  } else {
    worldCircle(m.x, m.y, m.r, '#4a3426', '#ffd36b', 3);
    worldMark(m.x, m.y + 4, WORLD_DEVICE_MARKS.convoy, '#ffd36b');
  }
  worldKeep(box);
  const label = `运金车 ${Math.round(escort?.cargo ?? 0)} 金`;
  worldTag(m.state.blocked ? label + ' · 被堵住' : label, m.state.blocked ? '#ff9a7a' : '#ffd36b', worldTagSpots(m.x, box), 3);
  ctx.restore();
}

function drawWorldMouth(room, m) {
  const sealed = Boolean(m.sealedBy);
  const warn = !sealed && m.warnUntil > room.time && m.warnUntil > (m.plugUntil ?? 0);
  const plugged = m.plugUntil > room.time;
  const mouths = worldArt()?.manifest.mouths;
  let box = [m.x - MOUTH_RADIUS, m.y - MOUTH_RADIUS, m.x + MOUTH_RADIUS, m.y + MOUTH_RADIUS];
  if (mouths) {
    // 像素图：地洞 / 裂缝，各有预警（洞里亮红眼）、堵住（碎石）、封死（钉木板）。
    const state = sealed ? 'sealed' : plugged ? 'plugged' : warn ? 'warn' : 'idle';
    const entry = mouths[(m.kind === 'crack' ? 'crack_' : 'hole_') + state];
    worldArt().pixel(ctx, entry, m.x, m.y);
    box = worldPixelBox(entry, m.x, m.y, MOUTH_RADIUS);
  } else {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.kind === 'crack' ? 0 : m.facing);
    ctx.beginPath();
    ctx.ellipse(0, 0, m.kind === 'crack' ? MOUTH_RADIUS : 15, m.kind === 'crack' ? 11 : MOUTH_RADIUS, 0, 0, Math.PI * 2);
    ctx.fillStyle = plugged || sealed ? '#524441' : '#211b24';
    ctx.fill();
    ctx.strokeStyle = warn ? '#f6a15d' : '#826053';
    ctx.lineWidth = warn ? 4 : 3;
    ctx.stroke();
    ctx.restore();
  }
  worldKeep(box);
  const ring = [m.x - MOUTH_RADIUS - 9, m.y - MOUTH_RADIUS - 9, m.x + MOUTH_RADIUS + 9, m.y + MOUTH_RADIUS + 9];
  if (warn) {
    const pulse = reducedMotion.matches ? 0 : 3 * Math.sin(room.time * 16);
    worldCircle(m.x, m.y, MOUTH_RADIUS + 6 + pulse, null, '#ef8356');
    const spots = [{ x: m.x, y: ring[1] - 1, baseline: 'bottom' }, { x: m.x, y: ring[3] + 1 }];
    worldTag('出怪预警', '#ffc981', spots, 3);
  } else if (plugged) {
    if (!mouths) worldMark(m.x, m.y + 4, '堵', '#efcf9e');
    const [below, above, ...sides] = worldTagSpots(m.x, box);
    worldTag(Math.ceil(m.plugUntil - room.time) + ' 秒', '#efcf9e', [above, below, ...sides], 2);
  } else if (sealed && !mouths) {
    worldMark(m.x, m.y + 4, '封', '#ba9e76');
  }
}

function drawWorldGate(room, wall) {
  const closed = room.rocks.some(rock => rock.doorId === wall.door && rock.alive);
  if (!closed) {
    worldLine(wall.x1, wall.y1, wall.x2, wall.y2, '#776450', 2, [7, 6]);
    return;
  }
  worldLine(wall.x1, wall.y1, wall.x2, wall.y2, '#37303a', wall.thick);
  worldLine(wall.x1, wall.y1, wall.x2, wall.y2, '#ab7755', 4);
  worldLine(wall.x1, wall.y1 - 6, wall.x2, wall.y2 - 6, '#e0aa6d', 2, [6, 9]);
}

// 弹板 / 压板：像素风木板（深色描边 + 板面 + 高光 + 两端铁钉）。
function drawWorldPlank(m, color) {
  const ends = worldBoardEnds(m);
  const kicker = m.kind === 'kicker';
  worldLine(...ends, '#140f18', m.thick * 2 + 2);
  worldLine(...ends, kicker ? '#1c545c' : '#6c4a2c', m.thick * 2 - 2);
  worldLine(...ends, kicker ? '#2c8580' : '#94693e', Math.max(2, m.thick - 2));
  const [x1, y1, x2, y2] = ends;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = (y1 - y2) / len * (m.thick / 2), ny = (x2 - x1) / len * (m.thick / 2);
  worldLine(x1 + nx, y1 + ny, x2 + nx, y2 + ny, kicker ? '#8ce6cc' : '#bb8f58', 2);
  ctx.fillStyle = '#dfe5ef';
  for (const t of [0.1, 0.9]) ctx.fillRect(Math.round(x1 + (x2 - x1) * t) - 1, Math.round(y1 + (y2 - y1) * t) - 1, 2, 2);
}

function drawWorldDevice(room, m) {
  const color = WORLD_DEVICE_COLORS[m.kind];
  if (!color || m.state.gone || m.state.dropped || m.state.tipped || m.state.opened) return;
  if (m.kind === 'convoy') return drawEscortConvoy(room, m);
  const art = worldArt()?.manifest.devices?.[World.MECHANISMS[m.kind]?.art ?? m.kind];
  if (m.kind === 'plate' || m.kind === 'kicker') {
    if (worldArt()?.manifest.pixelV2) return drawWorldPlank(m, color);
    const ends = worldBoardEnds(m);
    worldLine(...ends, '#211e28', m.thick * 2 + 3);
    worldLine(...ends, color, m.thick);
    return;
  }
  if (m.kind === 'boulder') {
    worldLine(m.ropeX, m.ropeY, m.x, m.y, '#e0bc93', 2);
    worldLine(m.x, m.y, m.x, m.landY, '#956e62', 1, [4, 4]);
    worldCircle(m.ropeX, m.ropeY, 5, '#7b5442', '#e0bc93');
  }
  if (m.kind === 'portal') {
    for (const [x, y] of [[m.x, m.y], [m.bx, m.by]]) {
      if (art) {
        const spin = reducedMotion.matches ? 0 : Math.floor(room.time * 6) % 3;
        worldArt().pixel(ctx, art[['idle', 'f1', 'f2'][spin]], x, y);
        continue;
      }
      worldCircle(x, y, m.r, '#392862', color, 3);
      worldCircle(x, y, m.r * 0.65, null, '#594a99');
      worldMark(x, y + 4, WORLD_DEVICE_MARKS[m.kind], color);
    }
    return;
  }
  const active = m.state.readyAt == null || room.time >= m.state.readyAt;
  const primed = m.state.fuseAt != null || m.state.phase === 'bubble' || m.state.slamAt != null || m.state.litUntil > room.time;
  ctx.save();
  if (m.state.used || !active) ctx.globalAlpha = 0.43;
  if (m.kind === 'geyser' && m.state.phase === 'erupt') {
    worldCircle(m.x, m.y, m.r + 20, 'rgba(240,150,98,.22)', '#ffb878');
  }
  let box = [m.x - m.r, m.y - m.r, m.x + m.r, m.y + m.r];
  if (art) {
    const erupt = m.kind === 'geyser' && m.state.phase === 'erupt';
    const state = erupt ? 'erupt' : m.kind === 'lever' && m.state.used ? 'on' : primed ? 'primed' : 'idle';
    if (m.kind === 'lever' && m.state.used) ctx.globalAlpha = 1;
    // 点燃的火药桶 / 冒泡的泉 / 正在落的闸：图本身换成蓄势帧，外面再闪一圈提示。
    if (primed && !reducedMotion.matches && Math.floor(room.time * 10) % 2) worldCircle(m.x, m.y, m.r + 3, null, '#fff0ae', 2);
    const entry = art[state] ?? art.idle;
    worldArt().pixel(ctx, entry, m.x, m.y);
    box = worldPixelBox(entry, m.x, m.y, m.r);
  } else {
    worldCircle(m.x, m.y, m.r, '#312a32', primed ? '#fff0ae' : color, primed ? 4 : 2);
    worldMark(m.x, m.y + 4, WORLD_DEVICE_MARKS[m.kind], color);
  }
  worldKeep(box);
  // 名字摆在图的下面（放不下就上面），不压住机关本身；跟别的字挤在一起时不画。
  if (!m.state.used) worldTag(World.MECHANISMS[m.kind].name, color, worldTagSpots(m.x, box), 1);
  ctx.restore();
}

function drawWorldMechanisms(room) {
  ctx.save();
  for (const wall of room.walls) if (wall.door) drawWorldGate(room, wall);
  for (const mouth of room.mouths) drawWorldMouth(room, mouth);
  for (const m of room.mechanisms) drawWorldDevice(room, m);
  if (room.boss?.id === 'furnace' && room.boss.phase === 1) {
    const open = room.boss.spots.doors[room.boss.doorOpen];
    worldCircle(open.x, open.y, open.r, 'rgba(255,123,70,.38)', '#ffc077', 3);
  }
  // 鸣雷古钟要响了：能敲的警钟一闪一闪
  if (room.boss?.id === 'storm_bell' && room.boss.toll) {
    const blink = reducedMotion.matches || Math.floor(room.time * 6) % 2;
    for (const m of room.mechanisms) {
      if (!m.chime || room.time < m.state.readyAt) continue;
      worldCircle(m.x, m.y, m.r + (blink ? 9 : 5), null, '#ffe79a', 3);
      worldLabel(m.x, m.y - m.r - 22, '敲！', '#ffe79a');
    }
  }
  if (room.caveWarn) worldCircle(room.caveWarn.x, room.caveWarn.y, World.MODIFIERS.cavein.cavein.r, null, '#eac18e');
  ctx.restore();
}

function drawWorldAttack(m) {
  if (m.state === 'latched') return;
  const a = m.bossAttack;
  const color = '#f08055';
  if (a) {
    for (const target of a.targets) {
      if (a.kind === 'column') {
        ctx.fillStyle = 'rgba(255,100,48,.16)';
        ctx.fillRect(target.x - a.width / 2, PLATFORM_Y + 10, a.width, m.y - PLATFORM_Y);
        worldLine(target.x, PLATFORM_Y + 10, target.x, m.y, color, 2, [6, 4]);
      } else if (a.kind === 'lob') {
        worldCircle(target.x, target.y, a.radius, 'rgba(255,100,48,.16)', color);
      } else {
        worldLine(m.x, m.y, target.x, target.y, a.kind === 'zap' ? '#9bd9ff' : color, 2, [6, 4]);
      }
    }
  } else if (m.attackAim && (m.state === 'windup' || m.state === 'dash')) {
    const attack = World.MONSTERS[m.worldKind].attack;
    if (attack.radius) worldCircle(m.x, m.y, attack.radius, 'rgba(255,100,48,.13)', color);
    else if (World.MONSTERS[m.worldKind].attack.keep || ['dash', 'swoop'].includes(attack.type)) {
      worldLine(m.x, m.y, m.attackAim.x, m.attackAim.y, attack.type === 'glob' ? '#99c575' : color, 2, [5, 5]);
    }
  }
}

function drawWorldMonsterMark(m) {
  ctx.save();
  const art = World.MONSTERS[m.worldKind]?.art;
  // 有自己的像素图就不再画色圈和单字。
  if (!(typeof monsterPixelArt === 'function' && monsterPixelArt(m))) {
    if (art?.tint) worldCircle(m.x, m.y, m.r + 1, null, art.tint, 1.5);
    if (art?.glyph) worldMark(m.x, m.y + 3, art.glyph, '#fff4dd');
  }
  if (m.champion) {
    const champ = World.CHAMPIONS[m.champion];
    worldLabel(m.x, m.y - m.r - 18, champ.name, champ.color);
  }
  if (m.variant) drawEliteVariantMark(m);
  if (m.wardUntil > combatTime || m.championShield) worldCircle(m.x, m.y, m.r + 5, null, '#87bbff');
  if (m.worldVulnerableUntil > combatTime) worldLabel(m.x, m.y - m.r - 18, '眩晕', '#ffd987');
  if (m.stolenOre) drawPixelOre(m.stolenOre.type, m.x + m.r, m.y - m.r, 9);
  if (m.worldBoss) {
    const boss = encounter.world.boss;
    if (boss.armor != null) drawWorldBossArmor(m, boss);
    if (boss.toll) drawWorldToll(m, boss);
    if (boss.denCount && World.BOSSES[boss.id].phases[boss.phase].denGuard) {
      // 二阶段：每个没塌的鼠窝都连一根线到鼠后，替她挡伤害
      for (const d of encounter.world.mechanisms) {
        if (d.kind === 'ratden' && !d.state.gone) worldLine(d.x, d.y, m.x, m.y, 'rgba(226,186,120,.55)', 2, [4, 6]);
      }
      const cut = Math.round((1 - Math.max(World.BOSSES[boss.id].dens.minMult, 1 - World.BOSSES[boss.id].phases[boss.phase].denGuard * boss.denCount)) * 100);
      worldLabel(m.x, m.y + m.r + 20, `鼠窝护体 −${cut}%`, '#e2ba78');
    }
    if (boss.id === 'furnace' && boss.phase === 1) {
      const open = boss.spots.doors[boss.doorOpen];
      worldMark(open.x, open.y + 4, '弱', '#ffe5af');
    }
    const target = slots[boss.tetherSlot]?.player;
    if (target) worldLine(m.x, m.y, target.x, target.y, '#9bc7f0', 3, [8, 4]);
  }
  const other = monsters.find(o => o.id === m.arcLinkId && o.alive);
  if (other) worldLine(m.x, m.y, other.x, other.y, '#7fd3ff', 2, [5, 5]);
  ctx.restore();
}

// 精英变体：头上写名字，再画各自的状态（熔壳描边、雷甲几圈、闪身落点、钻地土堆、回炉快好时的圈）
function drawEliteVariantMark(m) {
  const v = World.ELITE_VARIANTS[m.variant];
  if (!v) return;
  worldLabel(m.x, m.y - m.r - 18, m.burrowUntil ? '钻地' : v.name, v.color);
  if (m.variant === 'magma' && !(m.status?.burn > 0)) worldCircle(m.x, m.y, m.r + 4, null, v.color, 2.5);
  if (m.variant === 'plates') for (let i = 0; i < (m.plates ?? 0); i++) worldCircle(m.x, m.y, m.r + 4 + i * 3.5, null, v.color, 1.5);
  if (m.blinkTo) {
    worldLine(m.x, m.y, m.blinkTo.x, m.blinkTo.y, v.color, 1.5, [4, 5]);
    worldCircle(m.blinkTo.x, m.blinkTo.y, m.r, 'rgba(159,216,255,.18)', v.color, 2);
  }
  if (m.burrowUntil) worldCircle(m.x, m.y + m.r * 0.35, m.r * 0.9, 'rgba(120,86,48,.55)', v.color, 1.5);
  if (m.variant === 'mender' && m.variantAt - combatTime < 1 && !(m.rootedUntil > combatTime || m.stunUntil > combatTime)) {
    worldCircle(m.x, m.y, v.r, 'rgba(155,227,122,.08)', v.color, 1.5);
  }
}

// 渣甲巨像身上的甲：还剩几块画几块，裂了的那块（最外面一块）闪一下
function drawWorldBossArmor(m, boss) {
  const def = World.BOSSES[boss.id].armor, art = worldArt()?.manifest.devices?.armor?.idle;
  for (let i = 0; i < boss.armor; i++) {
    const [dx, dy] = def.slots[i];
    const x = m.x + dx, y = m.y + dy, cracked = boss.crack && i === boss.armor - 1;
    ctx.save();
    if (cracked && !reducedMotion.matches && Math.floor(combatTime * 8) % 2) ctx.globalAlpha = 0.55;
    if (art) worldArt().pixel(ctx, art, x, y);
    else {
      ctx.fillStyle = '#6f7780';
      ctx.fillRect(x - 17, y - 14, 34, 28);
      ctx.strokeStyle = '#c9d1d9';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 17, y - 14, 34, 28);
    }
    if (cracked) worldLine(x - 10, y - 9, x + 3, y + 1, '#ffd38a', 2);
    if (cracked) worldLine(x + 3, y + 1, x - 2, y + 10, '#ffd38a', 2);
    ctx.restore();
  }
  if (boss.armor) worldLabel(m.x, m.y + m.r + 20, `渣甲 ${boss.armor} · 挡 ${Math.round(boss.armor * def.perSlab * 100)}%`, '#c9d1d9');
}

// 鸣雷古钟蓄力：一圈越收越紧的光环 + 倒计时
function drawWorldToll(m, boss) {
  const left = Math.max(0, boss.toll.at - boss.t);
  const sig = World.BOSSES[boss.id].phases[boss.phase].signature;
  const k = Math.min(1, left / (sig.windup ?? 2.4));
  worldCircle(m.x, m.y, m.r + 12 + k * 90, 'rgba(180,247,255,.08)', '#b4f7ff', 3);
  worldLabel(m.x, m.y - m.r - 36, `钟响 ${left.toFixed(1)}`, '#b4f7ff');
}

function drawWorldProjectile(proj) {
  const art = worldArt()?.manifest.projectiles?.[proj.world];
  if (art) {
    // 弩箭和火线朝飞行方向转；黏液球是圆的不转。
    ctx.save();
    ctx.translate(Math.round(proj.x), Math.round(proj.y));
    if (proj.world !== 'glob' && (proj.vx || proj.vy)) ctx.rotate(Math.atan2(proj.vy, proj.vx));
    worldArt().pixel(ctx, art, 0, 0);
    ctx.restore();
    return;
  }
  const color = { glob: '#b4d869', fireline: '#ff874e', bolt: '#e3d4bd' }[proj.world];
  worldCircle(proj.x, proj.y, proj.r, color, '#48393d', 1);
}

let worldDarkCanvas;
function drawWorldDarkness(room) {
  const radius = room.dark ? room.lightRadius : World.MODIFIERS[room.modifier]?.darkness?.radius;
  if (!radius) return;
  worldDarkCanvas ??= Object.assign(document.createElement('canvas'), { width: W, height: H });
  const shade = worldDarkCanvas.getContext('2d');
  shade.clearRect(0, 0, W, H);
  shade.fillStyle = 'rgba(12,10,20,.86)';
  shade.fillRect(0, 0, W, H);
  shade.globalCompositeOperation = 'destination-out';
  const lamps = room.mechanisms.filter(m => m.kind === 'lamp' && m.state.litUntil > room.time);
  for (const light of [...getAliveOccupiedPlayers(), ...lamps]) {
    const r = light.kind === 'lamp' ? World.MECHANISMS.lamp.lightR : radius;
    const gradient = shade.createRadialGradient(light.x, light.y, r * 0.42, light.x, light.y, r);
    gradient.addColorStop(0, '#000');
    gradient.addColorStop(1, 'transparent');
    shade.fillStyle = gradient;
    shade.fillRect(light.x - r, light.y - r, r * 2, r * 2);
  }
  shade.globalCompositeOperation = 'source-over';
  ctx.drawImage(worldDarkCanvas, 0, 0);
}

// 弹过机关的钩索：从钩炮座的绞盘出来，一段段连到钩爪；钩爪由 drawHead(钩尖 x, y, 朝向) 画。
function drawLinkedHook(p, hook, headBack, hub, grip, drawHead) {
  const firstAngle = hook.angle;
  let x = p.x + Math.cos(firstAngle) * hub;
  let y = p.y + Math.sin(firstAngle) * hub;
  for (const link of hook.links) {
    worldLine(x, y, link.x, link.y, '#2a1c1d', 4);
    worldLine(x, y, link.x, link.y, '#f3d08f', 2, [3, 2]);
    x = link.exitX ?? link.x;
    y = link.exitY ?? link.y;
  }
  const angle = Math.atan2(hook.y - y, hook.x - x);
  const dx = Math.cos(angle), dy = Math.sin(angle);
  if (Math.hypot(hook.x - x, hook.y - y) >= headBack + grip) {
    worldLine(x, y, hook.x - dx * (headBack + grip), hook.y - dy * (headBack + grip), '#f3d08f', 2, [3, 2]);
  }
  drawHead(hook.x - dx * grip, hook.y - dy * grip, angle);
}
