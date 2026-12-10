import { SoundEngine } from './gold-miner-sound-engine.js';

const toggle = document.getElementById('audioToggle');
const AudioContext = window.AudioContext || window.webkitAudioContext;
const mutedKey = 'deep-claw-muted';
const levelsKey = 'deep-claw-volume';
const levels = { master: 100, music: 100, effects: 100 };
const uiFallback = {
  uiMove: 'uiHover', nodeDescend: 'uiConfirm', cardPick: 'uiConfirm', cardSkip: 'uiBack',
  relicTake: 'rewardReveal', tallyTick: 'uiHover', stampSlam: 'uiConfirm', coinRain: 'purchase',
  lampOut: 'uiBack', uiTick: 'uiHover', uiCancel: 'uiBack',
};
const comboWindowMs = 3200;
const mineralTier = { tnt: 'rare', crystal: 'rare', abyss: 'mythic', diamond: 'mythic', bag: 'rare' };
const lastImpact = new Map();
const combos = new Map();
const debts = new Map();
let debtRun = null;
let muted = false;
let mix;
let nextTick = 0;

function refreshToggle() {
  toggle.setAttribute('aria-pressed', String(!muted));
  toggle.textContent = muted ? '声音已关' : '声音已开';
}

function unlock() {
  if (muted) return;
  try {
    SoundEngine.init();
    const context = SoundEngine.context;
    if (context.state !== 'running') context.resume().then(syncMusic, () => {});
    else syncMusic();
  } catch {
    toggle.hidden = true;
  }
}

function syncMusic() {
  if (!mix || !SoundEngine.context) return;
  const { bgm } = SoundEngine;
  bgm.setChapter(mix.chapter);
  bgm.setRoomType(mix.roomType);
  bgm.setTimeRatio(mix.timeRatio);
  bgm.setOilRatio(mix.oilRatio);
  bgm.setBossTheme?.(mix.bossTheme ?? null);
  bgm.setBossMode(mix.boss);
  bgm.setBossHpRatio(mix.bossHpRatio);
  bgm.setIntensity(mix.intensity);
  bgm.setBuildFlavor(mix.buildFlavor);
  if (!muted && SoundEngine.context.state === 'running') bgm.start();
  else if (bgm.running) bgm.stop();
}

function play(event, ownSlot) {
  if (ownSlot != null && event.slot != null && event.slot !== ownSlot) return;
  if (muted || !SoundEngine.context) return;
  const { cue, slot, detail } = event;
  const { sfx } = SoundEngine;
  const now = performance.now();
  switch (cue) {
    case 'catchMineral': {
      const previous = combos.get(slot);
      const count = previous && now < previous.expires ? previous.count + 1 : 1;
      combos.set(slot, { count, expires: now + comboWindowMs });
      sfx.catchMineral(mineralTier[detail] ?? 'common');
      if (count > 1) sfx.comboStep(count);
      break;
    }
    case 'levelClear':
    case 'gameOver':
      combos.clear();
      sfx[cue]();
      break;
    case 'stinger':
      if (detail === 'clear') combos.clear();
      SoundEngine.bgm.stinger(detail);
      break;
    case 'equipPick':
      sfx.equipPick(detail ?? 'common');
      break;
    case 'soulPickup':
      sfx.soulPickup(detail);
      break;
    case 'routeVote':
      sfx.routeVote(detail[0], detail[1]);
      break;
    case 'gearDebt': {
      // detail = that miner's debt after the change; the sound says which way it moved.
      const before = debts.get(slot) ?? 0;
      const after = Number.isFinite(detail) ? detail : before;
      debts.set(slot, after);
      if (after === before && after === 0) break;
      sfx.gearDebt(after <= 0 ? 'clear' : after < before ? 'repay' : 'borrow');
      break;
    }
    case 'bossHit':
    case 'hitMonster':
    case 'monsterDeath':
      if (now - (lastImpact.get(cue) ?? -Infinity) < 75) break;
      lastImpact.set(cue, now);
      sfx[cue]();
      break;
    default:
      sfx[cue]?.(detail);
  }
}

function update(state) {
  if (mix?.scene !== state.scene) {
    combos.clear();
    nextTick = 0;
    const run = String(state.scene ?? '').split(':')[0];
    if (run !== debtRun) debts.clear();
    debtRun = run;
  }
  mix = state;
  syncMusic();
  if (muted || SoundEngine.context?.state !== 'running') return;
  const now = performance.now();
  for (const [slot, combo] of combos) {
    if (now < combo.expires) continue;
    combos.delete(slot);
    if (combo.count > 1) SoundEngine.sfx.comboBreak();
  }
  if (state.timeLeft != null && state.timeLeft <= 10 && now >= nextTick) {
    SoundEngine.sfx.timerTick(state.timeLeft);
    nextTick = now + 220 + 78 * state.timeLeft;
  }
}

function configure(key, value) {
  if (key === 'muted') {
    muted = Boolean(value);
    try { localStorage.setItem(mutedKey, muted ? '1' : '0'); } catch { /* Session settings still work. */ }
    refreshToggle();
    unlock();
    SoundEngine.setMuted(muted);
    combos.clear();
    syncMusic();
  } else if (Object.hasOwn(levels, key) && Number.isFinite(value)) {
    levels[key] = Math.max(0, Math.min(100, Math.round(value)));
    SoundEngine.setVolumes({ master: levels.master / 100, music: levels.music / 100, effects: levels.effects / 100 });
    try { localStorage.setItem(levelsKey, JSON.stringify(levels)); } catch { /* Session settings still work. */ }
  }
}

function playUI(cue) {
  if (muted || !SoundEngine.context || !Object.hasOwn(uiFallback, cue) && cue !== 'uiConfirm') return;
  const name = typeof SoundEngine.sfx[cue] === 'function' ? cue : uiFallback[cue];
  if (name) SoundEngine.sfx[name]();
}

if (AudioContext) {
  try {
    muted = localStorage.getItem(mutedKey) === '1';
    const previous = JSON.parse(localStorage.getItem(levelsKey) ?? '{}');
    for (const key of Object.keys(levels)) {
      const value = previous?.[key];
      if (Number.isFinite(value)) levels[key] = Math.max(0, Math.min(100, Math.round(value)));
    }
  } catch { /* Use the session settings. */ }
  SoundEngine.setMuted(muted);
  SoundEngine.setVolumes({ master: levels.master / 100, music: levels.music / 100, effects: levels.effects / 100 });
  refreshToggle();
  toggle.hidden = false;
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
  toggle.addEventListener('click', () => configure('muted', !muted));
  globalThis.minerAudio = { play, update, playUI, configure, settings: () => ({ muted, ...levels, nowPlaying: SoundEngine.bgm.running ? SoundEngine.bgm.getState().songName ?? null : null }) };
}
