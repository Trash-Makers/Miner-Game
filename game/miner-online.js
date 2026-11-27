(() => {
  if (!['http:', 'https:'].includes(location.protocol)) return;

  const element = id => document.getElementById(id);
  const lobby = element('onlineLobby');
  const roomBar = element('onlineRoom');
  const status = element('onlineStatus');
  const roomField = element('roomCode');
  const storageKey = 'deep-claw-room-seat';

  let socket;
  let seat;
  let reconnectTimer;
  let reconnectDelay = 500;
  let scope;
  let count;
  let players;
  let leader;
  let lastAimFrame = 0;
  let lastSound = 0;

  try { seat = JSON.parse(sessionStorage.getItem(storageKey)); } catch { seat = null; }

  function storeSeat(value) {
    seat = value;
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The current connection still works when browser storage is unavailable.
    }
  }

  function announce(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function send(action) {
    if (socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ ...action, scope }));
  }

  function applyState({ shared, own }) {
    const state = shared.state;
    const first = !online.hasState;
    const moved = first || scope !== state.scope;
    scope = state.scope;
    players = shared.players;
    leader = shared.leader;
    count = state.currentPlayerCount;
    online.pendingCount = shared.pendingCount;
    currentPlayerCount = count;
    activePreset = DIFFICULTY_PRESETS[count];
    chapter = { ...state.chapter, clearReward: own.reward, shop: own.shop };

    ({
      slots, encounter, ores, terrain, monsters, enemyProjectiles, thrownOres, effects,
      timedRemaining, spawned, cleared, combatTime, shakeTime, shakeStrength, gameOver, victory,
    } = state);
    if (encounter?.world) encounter.world.rocks = terrain;
    for (const pit of slots) {
      const p = pit.player;
      if (!p) continue;
      if (p.rescueTarget) p.rescueTarget = { id: p.rescueTarget };
      if (p.carriedIndex >= 0) p.hook.carrying.data = ores[p.carriedIndex];
    }

    online.hasState = true;
    // 开局教程每人在自己的教程房里，走完回到主房间时声音序号会换一套：倒退了就从新的序号重新数，不补放旧声音
    if (!first && (state.soundSequence ?? 0) >= lastSound) {
      for (const event of state.soundEvents ?? []) {
        if (event.sequence > lastSound) globalThis.minerAudio?.play(event, online.slot);
      }
    }
    lastSound = state.soundSequence ?? 0;
    lobby.hidden = true;
    roomBar.hidden = false;
    element('localModes').hidden = true;
    const host = online.canLead() ? ' · 房主' : '';
    const membership = shared.players.map((connected, slot) => 'P' + (slot + 1) + (connected ? ' 在线' : ' 未连接')).join(' · ');
    const message = '房间 ' + shared.code + ' · 你是 P' + (online.slot + 1) + host + ' · ' + membership;
    if (status.textContent !== message) announce(message);

    if (moved) {
      rollSeat = null;
      updateTopbarUI();
    }
    if (state.overlay) showOverlay(state.overlay.title, state.overlay.sub);
    else hideOverlay();
    if (chapter.phase === 'combat' && !moved) {
      element('growthExit').disabled = !online.canLead();
      return;
    }
    renderChapter(moved);
  }

  function enter(data) {
    storeSeat({ code: data.code, token: data.token });
    reconnectDelay = 500;
    online = {
      slot: data.slot,
      pendingCount: 0,
      hasState: false,
      canLead: () => leader === data.slot,
      isConnected: slot => players?.[slot] === true,
      isFull: () => players?.length === count && players.every(Boolean),
      send,
      aim(x, y) {
        if (chapter.phase !== 'combat') return;
        const now = performance.now();
        if (now - lastAimFrame < 33) return;
        lastAimFrame = now;
        send({ type: 'aim', x, y });
      },
    };
    roomField.value = data.code;
    roomField.dispatchEvent(new Event('input'));
    keysHeld.clear();
  }

  function leave(message = '') {
    clearTimeout(reconnectTimer);
    send({ type: 'leave' });
    const previous = socket;
    socket = null;
    previous?.close();
    const hadRoom = Boolean(online);
    online = null;
    scope = undefined;
    storeSeat(null);
    lobby.hidden = false;
    roomBar.hidden = true;
    element('localModes').hidden = false;
    if (hadRoom) initGame(1);
    announce(message);
  }

  function connect(request) {
    clearTimeout(reconnectTimer);
    const previous = socket;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connection = new WebSocket(protocol + '//' + location.host + '/multiplayer');
    socket = connection;
    previous?.close();
    announce(request.type === 'resume' ? '正在重新连接房间…' : '正在连接…');

    connection.addEventListener('open', () => {
      if (socket === connection) send(request);
    });
    connection.addEventListener('message', event => {
      if (socket !== connection) return;
      const data = JSON.parse(event.data);
      if (data.type === 'joined') enter(data);
      else if (data.type === 'state' && online) applyState(data);
      else if (data.type === 'error') {
        if (request.type === 'resume') leave(data.message);
        else announce(data.message);
      }
    });
    connection.addEventListener('close', event => {
      if (socket !== connection) return;
      if (event.code === 4001) return leave('座位已在另一窗口连接。');
      if (!seat) return announce('联机服务器暂时无法连接。');
      announce('连接中断，正在重连…');
      reconnectTimer = setTimeout(() => connect({ type: 'resume', ...seat }), reconnectDelay);
      reconnectDelay = Math.min(5000, reconnectDelay * 2);
    });
  }

  element('createRoom').addEventListener('click', () => connect({
    type: 'create', count: Number(element('onlineCount').value), seed: readRunSeed(),
  }));
  function join() {
    const code = roomField.value.trim().toUpperCase();
    if (!/^[A-F0-9]{6}$/.test(code)) return announce('请输入 6 位房间码。');
    connect({ type: 'join', code });
  }
  element('joinRoom').addEventListener('click', join);
  roomField.addEventListener('keydown', event => { if (event.key === 'Enter') join(); });
  element('leaveRoom').addEventListener('click', () => leave());
  lobby.hidden = false;
  if (seat) connect({ type: 'resume', ...seat });
})();
