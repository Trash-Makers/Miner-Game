// 每章 / 每位 Boss 的背景音乐：6 位 Boss 各一首主题曲，路线图按章换调式，曲名跟现在的章节名对上。
// 音乐引擎在 node:vm 里跑，用一个只记账的假 AudioContext 离线排一遍音符（不出声）；
// 最后一段在 vm 里跑游戏原文件，看进 Boss 房后交给音乐的是哪位 Boss。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, Script } from 'node:vm';
import MinerBuildV3 from '../miner-build-v3.js';
import MinerBuildV4 from '../miner-build-v4.js';
import MinerBuildV5 from '../miner-build-v5.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const main = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const engineSrc = read('gold-miner-sound-engine.js')
  .replace('export { SoundEngine };', 'globalThis.SoundEngine = SoundEngine;')
  .replace('  return {\n    init, setMuted,', '  return {\n    __test: { SONGS, DRUMS, MODES },\n    init, setMuted,');
assert.ok(engineSrc.includes('__test'), '测试钩子没挂上');

// ---- 只记账的假 Web Audio ----
function fakeContext() {
  const oscs = [];
  const param = () => ({
    value: 0, events: [],
    setValueAtTime(v, t) { this.events.push([v, t]); this.value = v; return this; },
    linearRampToValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; },
    setTargetAtTime() { return this; }, cancelScheduledValues() { return this; }, cancelAndHoldAtTime() { return this; },
  });
  const node = kind => {
    const n = { kind, connect: x => x, disconnect() {}, start(t) { n.startAt = t; }, stop() {}, setPeriodicWave(w) { n.wave = w; }, type: '', buffer: null, loop: false, curve: null, oversample: 'none' };
    for (const p of ['frequency', 'gain', 'detune', 'Q', 'threshold', 'knee', 'ratio', 'attack', 'release', 'playbackRate']) n[p] = param();
    return n;
  };
  const ctx = {
    currentTime: 0, sampleRate: 44100, state: 'running', destination: node('destination'),
    createGain: () => node('gain'), createBiquadFilter: () => node('filter'), createDynamicsCompressor: () => node('comp'),
    createWaveShaper: () => node('shaper'), createBufferSource: () => node('source'),
    createOscillator: () => { const o = node('osc'); oscs.push(o); return o; },
    createPeriodicWave: (real, imag) => ({ real, imag }),
    createBuffer: (ch, len) => { const data = new Float32Array(len); return { getChannelData: () => data, length: len }; },
    resume: async () => {},
  };
  return { ctx, oscs };
}

function engine() {
  const fake = fakeContext();
  const sandbox = { console, Math, Float32Array, Map, Set, Number, String, Object, Array, JSON, Promise, setTimeout: () => 0, clearTimeout() {} };
  sandbox.globalThis = sandbox;
  createContext(sandbox);
  new Script(engineSrc, { filename: 'gold-miner-sound-engine.js' }).runInContext(sandbox);
  sandbox.SoundEngine.init(fake.ctx);
  return { SE: sandbox.SoundEngine, oscs: fake.oscs };
}

// 离线排 seconds 秒：返回 bgm 状态和这段时间里所有音符（MIDI 取整）
function render(setup, seconds = 16, later = []) {
  const { SE, oscs } = engine();
  const before = oscs.length;
  SE.bgm.renderOffline(seconds, [{ at: 0, run: bgm => setup(bgm) }, ...later]);
  const notes = oscs.slice(before).map(o => o.frequency.events[0]?.[0]).filter(f => f > 20 && f < 5000)
    .map(f => Math.round(69 + 12 * Math.log2(f / 440)));
  return { SE, state: SE.bgm.getState(), bgm: SE.bgm, notes };
}

const results = [];
function test(name, fn) {
  try { results.push([name, null, fn() ?? '']); } catch (error) { results.push([name, error.stack]); }
}

const POOL = [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']];
const BOSS_IDS = POOL.flat();
const worldSrc = read('miner-world-v4.js');
const STAGE_NAMES = [...main.matchAll(/\{ name: '([^']+)', goldPct: \d+/g)].map(m => m[1]);
const LEGACY = JSON.parse(main.match(/const LEGACY_MUSIC_FLOORS = (\[[^\]]+\]);/)[1]);
const { SE } = engine();
const { SONGS, DRUMS, MODES } = SE.__test;

test('6 位 Boss 各有一首主题曲，和游戏里的 Boss 名单一致；曲名、调式 + 主音 + 速度两两不同', () => {
  assert.match(worldSrc, /const BOSS_POOL = \[\['iron_wreck', 'rat_queen'\], \['furnace', 'slag_golem'\], \['empty_lamp', 'storm_bell'\]\];/, 'Boss 名单变了，音乐表也要跟着改');
  const themes = BOSS_IDS.map(id => SONGS['boss_' + id]);
  themes.forEach((s, i) => assert.ok(s, 'boss_' + BOSS_IDS[i] + ' 没有曲子'));
  const names = new Set([SONGS.boss.name, ...themes.map(s => s.name)]);
  assert.equal(names.size, 7, '曲名重复');
  const keys = new Set([SONGS.boss, ...themes].map(s => `${s.mode}/${s.tonic}/${s.bpm}`));
  assert.equal(keys.size, 7, '有两首调式、主音、速度全一样');
  return themes.map(s => `${s.name}(${s.mode} ${s.bpm})`).join('、');
});

test('每首 Boss 曲：鼓型、二阶段鼓型、调式都存在；都带紧张层、打满强度；段落小节数对得上', () => {
  for (const id of BOSS_IDS) {
    const s = SONGS['boss_' + id];
    assert.ok(DRUMS[s.drums], id + ' 鼓型 ' + s.drums);
    assert.ok(DRUMS[s.phase2Drums], id + ' 二阶段鼓型 ' + s.phase2Drums);
    assert.ok(MODES[s.mode], id + ' 调式 ' + s.mode);
    assert.equal(s.tension, true);
    assert.equal(s.baseIntensity, 3);
    for (const name of s.form) {
      const sec = s.sections[name];
      assert.ok(sec, id + ' 缺段落 ' + name);
      if (sec.lead) assert.ok([...sec.lead.keys()].every(step => step < sec.bars * s.spb), id + ' ' + name + ' 旋律超出小节');
    }
  }
});

test('进 Boss 战：知道是谁就放那位的曲子；不认识的 id、没给 id 都放通用的「坑主」', () => {
  for (const id of BOSS_IDS) {
    const { state, notes } = render(bgm => { bgm.setChapter(1); bgm.setBossTheme(id); bgm.setBossMode(true); });
    assert.equal(state.song, 'boss_' + id);
    assert.equal(state.songName, SONGS['boss_' + id].name);
    assert.ok(notes.length > 150, id + ' 16 秒里只排了 ' + notes.length + ' 个音');
  }
  assert.equal(render(bgm => { bgm.setBossTheme('nobody'); bgm.setBossMode(true); }).state.song, 'boss');
  assert.equal(render(bgm => { bgm.setBossTheme(null); bgm.setBossMode(true); }).state.song, 'boss');
});

test('6 首 Boss 曲听起来不一样：两两比音高分布（音级直方图）差得足够远', () => {
  const profile = id => {
    const { notes } = render(bgm => { bgm.setBossTheme(id); bgm.setBossMode(true); }, 24);
    const h = new Array(12).fill(0);
    for (const m of notes) h[((m % 12) + 12) % 12] += 1;
    const sum = h.reduce((a, b) => a + b, 0);
    return { h: h.map(x => x / sum), median: notes.slice().sort((a, b) => a - b)[notes.length >> 1] };
  };
  const ps = Object.fromEntries(BOSS_IDS.map(id => [id, profile(id)]));
  let closest = Infinity;
  for (let i = 0; i < BOSS_IDS.length; i++) for (let j = i + 1; j < BOSS_IDS.length; j++) {
    const a = ps[BOSS_IDS[i]].h, b = ps[BOSS_IDS[j]].h;
    const d = a.reduce((acc, x, k) => acc + Math.abs(x - b[k]), 0);
    closest = Math.min(closest, d);
    assert.ok(d > 0.3, `${BOSS_IDS[i]} 和 ${BOSS_IDS[j]} 太像（差 ${d.toFixed(2)}）`);
  }
  return '最像的一对差 ' + closest.toFixed(2);
});

test('Boss 掉到一半血进二阶段：升半音、快 4%、换二阶段鼓型；通用曲仍按章节变调', () => {
  for (const id of BOSS_IDS) {
    const { bgm, state } = render(b => { b.setChapter(3); b.setBossTheme(id); b.setBossMode(true); }, 8,
      [{ at: 4, run: b => b.setBossHpRatio(0.4) }]);
    assert.equal(state.bossPhase, 2);
    assert.equal(bgm._globalTranspose(), 1, id + ' 二阶段升半音（不跟章节变调）');
    const s = SONGS['boss_' + id];
    assert.ok(Math.abs(bgm._stepDur() - 60 / (s.bpm * 1.04) / 4) < 1e-9, id + ' 二阶段快 4%');
  }
  const { bgm } = render(b => { b.setChapter(3); b.setBossMode(true); }, 4);
  assert.equal(bgm._globalTranspose(), -2, '通用曲第 3 层还是降 2');
  assert.equal(SONGS.boss_slag_golem.phase2Drums, 'gallop', '慢的渣甲巨像二阶段换奔马鼓，不上双踩');
});

test('三章的曲子名字跟章节名对上：浅层矿洞 / 熔岩矿脊 / 雷光深渊（战斗、精英、路线图）', () => {
  assert.deepEqual(STAGE_NAMES, ['浅层矿洞', '熔岩矿脊', '雷光深渊']);
  LEGACY.forEach((floor, stage) => {
    assert.equal(SONGS['floor' + floor].name, STAGE_NAMES[stage]);
    assert.equal(SONGS['elite' + floor].name, STAGE_NAMES[stage] + ' · 精英');
    assert.equal(SONGS['map' + floor].name, STAGE_NAMES[stage] + ' · 勘探图');
  });
});

test('路线图音乐每章不同：同一段旋律，换成这一章的调式和主音', () => {
  const maps = LEGACY.map(floor => {
    const { state, notes } = render(bgm => { bgm.setChapter(floor); bgm.setRoomType('map'); }, 20);
    assert.equal(state.song, 'map' + floor);
    assert.equal(state.intensity, 1, '路线图还是安静的');
    return { floor, notes: new Set(notes.map(m => ((m % 12) + 12) % 12)), song: SONGS['map' + floor] };
  });
  assert.equal(new Set(maps.map(m => `${m.song.mode}/${m.song.tonic}`)).size, 3);
  for (const m of maps) assert.equal(m.song.mode === 'aeolian' ? 'locrian' : m.song.mode, SONGS['floor' + m.floor].mode, '路线图跟本章同一种调式');
  const [a, b, c] = maps.map(m => m.notes);
  const same = (x, y) => [...x].every(n => y.has(n)) && x.size === y.size;
  assert.ok(!same(a, b) && !same(b, c) && !same(a, c), '三章路线图用的音一样');
  assert.equal(render(bgm => { bgm.setChapter(9); bgm.setRoomType('map'); }).state.song, 'map4', '章数越界按最后一层');
});

test('换曲子的时机不变：Boss 倒下后回到本章的战斗曲；结算、灯灭照旧', () => {
  const { state } = render(b => { b.setChapter(3); b.setRoomType('combat'); b.setBossTheme('furnace'); b.setBossMode(true); }, 8,
    [{ at: 4, run: b => b.setBossMode(false) }]);
  assert.equal(state.song, 'floor3');
  assert.equal(render(b => { b.setRoomType('lost'); }, 6).state.song, 'lost');
  assert.equal(render(b => { b.setRoomType('report'); }, 6).state.song, 'report');
});

test('网页这头：同步音乐时把 Boss 是谁交给音乐；设置「声音」页显示正在播放的曲名', () => {
  assert.match(main, /bossTheme: boss \? boss\.worldBoss \?\? null : null,/);
  const audio = read('miner-audio.js');
  assert.match(audio, /bgm\.setBossTheme\?\.\(mix\.bossTheme \?\? null\);\n  bgm\.setBossMode\(mix\.boss\);/, '先定是谁再进 Boss 模式，免得先切到通用曲');
  assert.match(audio, /nowPlaying: SoundEngine\.bgm\.running \? SoundEngine\.bgm\.getState\(\)\.songName/);
  assert.match(read('ui-v5/miner-game-ui.js'), /\['正在播放', 'text', audio\.nowPlaying \?\? \(audio\.muted \? '静音中' : '还没开始'\)\]/);
  assert.match(read('ui-v5/miner-ui-v5.js'), /kind === 'text'\) \{\n\s+control\.append\(el\('span', 's ui5-now-playing', value\)\);/);
});

// ---- 游戏里：进 Boss 房后交给音乐的是哪位 ----
const game = new Script([
  read('miner-world-v4.js'), read('miner-build-game.js'), read('miner-world-game.js'), read('miner-v4-field.js'),
  read('miner-route-v5.js'), read('miner-route-vote.js'), read('miner-events-v1.js'), main,
  String.raw`
    globalThis.MinerGameUI = { gearArtUrl: id => 'gear/' + id + '.png' };
    const mixes = [];
    globalThis.minerAudio = { update: mix => mixes.push(mix), play() {}, playUI() {} };
    const out = [];
    for (const [stage, ids] of [['iron_wreck', 'rat_queen'], ['furnace', 'slag_golem'], ['empty_lamp', 'storm_bell']].entries()) {
      for (const id of ids) {
        initGame(1, false, 70 + stage);
        for (const p of getOccupiedPlayers()) p.skipTutorial = true;
        startRun();
        while (ridingLift()) update(1 / 60);
        chapter.stage = stage;
        chapter.route = generateRoute(chapter.runSeed, stage);
        chapter.phase = 'map';
        mixes.length = 0;
        syncAudio();
        const onMap = mixes.at(-1);
        chapter.current = chapter.route.find(n => n.type === 'boss');
        chapter.current.preview = { ...chapter.current.preview, archetype: id, archetypeName: World.BOSSES[id].name };
        delete chapter.current.training;
        chapter.phase = 'combat';
        startEncounter('boss');
        for (let i = 0; i < 30; i++) update(1 / 60);
        mixes.length = 0;
        syncAudio();
        const inFight = mixes.at(-1);
        const m = monsters.find(x => x.alive && x.worldBoss);
        m.hp = m.maxHp * 0.3;
        mixes.length = 0;
        syncAudio();
        const half = mixes.at(-1);
        for (const x of monsters) x.alive = false;
        mixes.length = 0;
        syncAudio();
        out.push({ stage, id, onMap, inFight, half, after: mixes.at(-1) });
      }
    }
    globalThis.__out = out;
  `,
].join('\n;\n'), { filename: 'music-check-game.js' });
const context = createContext({ MINER_SERVER: true, MinerBuildV3, MinerBuildV4, MinerBuildV5, performance, assert, MANIFEST: JSON.parse(read('miner-pixel-v2/manifest.json')) });
test('游戏里：每章两位 Boss 进门就各放各的曲子，半血进二阶段，打完回到本章音乐', () => {
  game.runInContext(context);
  const out = context.__out;
  assert.equal(out.length, 6);
  for (const { stage, id, onMap, inFight, half, after } of out) {
    assert.equal(onMap.roomType, 'map');
    assert.equal(onMap.chapter, LEGACY[stage]);
    assert.equal(onMap.boss, false);
    assert.equal(onMap.bossTheme, null);
    assert.equal(inFight.boss, true, id + ' 战斗里认出 Boss');
    assert.equal(inFight.bossTheme, id);
    assert.ok(SONGS['boss_' + inFight.bossTheme], id + ' 有对应曲子');
    assert.ok(half.bossHpRatio <= 0.5 && half.bossTheme === id);
    assert.equal(after.boss, false);
    assert.equal(after.bossTheme, null);
  }
});

let failed = false;
for (const [name, error, note] of results) {
  console.log(`${name}: ${error ? 'FAIL\n' + error : 'OK'}${!error && note ? ' — ' + note : ''}`);
  if (error) failed = true;
}
if (failed) process.exit(1);
console.log('music-check: all OK');
