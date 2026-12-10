// 深坑掘金团 — procedural chiptune engine v3 (pure Web Audio synthesis, no audio files)
// Design: 黄金矿工bot（claude）. Backward compatible with v2: every v2 call still works.
//
// What changed from v2, and why (research notes in miner-build-v2.md (同目录)):
//  * v2 sat on ONE root per floor with fixed bass offsets, so it read as "one key forever".
//    v3 plays real chord progressions in a different MODE per floor (Dorian / Lydian /
//    Phrygian / Locrian-minor), with song SECTIONS (intro, A, A2, B, B2, breakdown) and
//    key changes inside a song — the NES approach of implied harmony via arpeggios.
//  * One crew leitmotif (the "pendulum": hook swings 5-3-5-3, drops to 1, reels back up)
//    is written in scale degrees, so the SAME tune changes character in every mode:
//    heroic on the title, eerie in Lydian, menacing in Phrygian, a lullaby at the campfire,
//    and twisted into the boss theme (Slay the Spire / Hades style motif reuse).
//  * Vertical layering (intensity 0-3) + horizontal re-sequencing (song switches on the
//    beat, sections on the bar) — the same floor song carries the route map (calm),
//    combat (full) and elite rooms (max + tension ostinato) without a hard cut.
//  * Real NES voices: 12.5/25/50% pulse via PeriodicWave, 4-bit stepped triangle bass,
//    LFSR noise drums (long + metallic short mode), delayed-copy "fake echo" on the lead.
//  * Low oil closes a low-pass on the music bus (the world goes muffled), pulls the lead
//    back and adds a heartbeat locked to the tempo — still stacks with every other layer.
//  * SFX are pitched to the CURRENT chord, so pickups and combos always harmonise.
//  * The sequencer is a pure function of (song, section, bar, step), so the exact same
//    code renders offline (OfflineAudioContext) for demos and tests.
//
// Integration (v2 names unchanged):
//   SoundEngine.init([audioContext])            first user gesture; optional context for offline render
//   SoundEngine.setMuted(bool)
//   SoundEngine.bgm.start() / stop() / running
//   SoundEngine.bgm.setChapter(1..4)            floor: 1 浅层矿洞 2 晶脉裂谷(未用) 3 熔岩矿脊 4 雷光深渊；map 也按章换调式
//   SoundEngine.bgm.setRoomType(type)           'title' | 'map' | 'combat' | 'elite' | 'shop' | 'campfire'
//                                               | 'mystery' | 'treasure' | 'report' | 'victory' | 'lost'
//   SoundEngine.bgm.setTimeRatio(0..1)          node timer pressure (+1 intensity under 42%, hurry tempo under 17%)
//   SoundEngine.bgm.setOilRatio(0..1)           low-oil muffle + heartbeat under 35%
//   SoundEngine.bgm.setBossMode(bool)           switches to the boss theme on the next beat
//   SoundEngine.bgm.setBossTheme(id|null)       per-boss theme (boss_<id>), unknown id -> shared 坑主 theme
//   SoundEngine.bgm.setBossHpRatio(0..1)        NEW: <= 0.5 enters phase 2 (key up a semitone, blast beat)
//   SoundEngine.bgm.setIntensity(0..3 | null)   NEW: manual override, null = automatic
//   SoundEngine.bgm.setBuildFlavor(null|'hoard'|'sacrifice'|'revive'|'blast'|'arc'|'ember'|'heavy'|'greed'|'lamp'|'swift')
//   SoundEngine.bgm.stinger(name)               NEW: beat-quantised musical cue, see STINGERS
//   SoundEngine.bgm.harmony()                   NEW: current {tonic, scale, chord} (MIDI numbers)
//   SoundEngine.bgm.getState()                  NEW: debug snapshot
//   SoundEngine.sfx.<name>(...)                 one-shots, see the sfx table
//   SoundEngine.sfx.world(spec)                 World v4 events: 'boing:2', 'doorSlam', 'atk:bolt', 'hurt' … (see WORLD_SFX)
//   SoundEngine.shop.start() / stop()           soul-vendor stall drone, stacks over any song
//   SoundEngine.bgm.renderOffline(seconds, timeline) offline only: schedules everything up front

const SoundEngine = (() => {
  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let bgmGain = null;
  let musicBus = null;
  let musicFilter = null;
  let duckGain = null;
  let stingerGain = null;
  let clockOverride = null;
  let filterCeiling = 18000;
  const masterVolume = 0.8;
  const musicVolume = 0.34;
  const effectsVolume = 0.6;
  let muted = false;
  let masterLevel = 1, musicLevel = 1, effectsLevel = 1;
  const waves = {};
  const noiseCache = new Map();
  let noiseCursor = 0;

  function init(existingContext) {
    if (ctx) return;
    ctx = existingContext || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : masterVolume * masterLevel;
    filterCeiling = Math.min(18000, ctx.sampleRate * 0.45);

    // Soft limiter so stacked pulse voices never sum into digital clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 20;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    masterGain.connect(limiter);
    // Safety net after the limiter: transparent below 0.7, rounds peaks off so stacked
    // layers (boss phase 2 + heartbeat + stingers) can never hard-clip the output.
    const pre = ctx.createGain();
    pre.gain.value = 0.5; // shaper input is [-1, 1]; this maps a signal of +-2 onto it
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const sig = ((i / (curve.length - 1)) * 2 - 1) * 2;
      const a = Math.abs(sig);
      curve[i] = Math.sign(sig) * (a <= 0.7 ? a : 0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29));
    }
    clip.curve = curve;
    limiter.connect(pre).connect(clip).connect(ctx.destination);


    sfxGain = ctx.createGain();
    sfxGain.gain.value = effectsVolume * effectsLevel;
    sfxGain.connect(masterGain);

    bgmGain = ctx.createGain();
    bgmGain.gain.value = musicVolume * musicLevel;
    bgmGain.connect(masterGain);

    // Music layers -> musicBus -> low-oil filter -> duck -> bgmGain.
    // Heartbeat and stingers bypass the filter so they stay clear when the song goes muffled.
    musicBus = ctx.createGain();
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = filterCeiling;
    musicFilter.Q.value = 0.8;
    duckGain = ctx.createGain();
    musicBus.connect(musicFilter).connect(duckGain).connect(bgmGain);
    stingerGain = ctx.createGain();
    stingerGain.gain.value = 0.9;
    stingerGain.connect(bgmGain);

    buildWaves();
  }

  // Every parameter move is an explicit ramp that starts from where the previous ramp
  // really is. Chained setTargetAtTime calls (decay target, then release target) blew
  // up to +-3e38 on notes longer than ~0.5s in node-web-audio-api; explicit ramps
  // render identically in every engine, live and offline.
  const rampState = new WeakMap();
  function rampParam(param, value, t, dur, exp = false) {
    const st = rampState.get(param);
    let from = param.value;
    if (st) {
      if (t >= st.t1) from = st.to;
      else if (t <= st.t0) from = st.from;
      else {
        const k = (t - st.t0) / (st.t1 - st.t0);
        from = st.exp ? st.from * Math.pow(st.to / st.from, k) : st.from + (st.to - st.from) * k;
      }
    }
    const useExp = exp && from > 0 && value > 0;
    param.cancelScheduledValues(t);
    param.setValueAtTime(from, t);
    if (useExp) param.exponentialRampToValueAtTime(value, t + dur);
    else param.linearRampToValueAtTime(value, t + dur);
    rampState.set(param, { from, to: value, t0: t, t1: t + dur, exp: useExp });
  }

  function setMuted(value) {
    muted = value;
    if (ctx) rampParam(masterGain.gain, muted ? 0 : masterVolume * masterLevel, ctx.currentTime, 0.04);
  }

  function setVolumes({ master, music, effects }) {
    masterLevel = master;
    musicLevel = music;
    effectsLevel = effects;
    if (!ctx) return;
    setMuted(muted);
    rampParam(bgmGain.gain, musicVolume * musicLevel, ctx.currentTime, 0.04);
    rampParam(sfxGain.gain, effectsVolume * effectsLevel, ctx.currentTime, 0.04);
  }

  function now() { return clockOverride ?? ctx.currentTime; }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  // ---- NES voices ----

  // Pulse wave Fourier series for duty d (0/1 pulse): real_n = sin(2πnd)/(πn),
  // imag_n = (1 - cos(2πnd))/(πn). 20 harmonics keeps the NES bite without the
  // shrill top end that read as harsh in v1.
  function pulseWave(duty, harmonics = 20) {
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      real[n] = Math.sin(2 * Math.PI * n * duty) / (Math.PI * n);
      imag[n] = (1 - Math.cos(2 * Math.PI * n * duty)) / (Math.PI * n);
    }
    return ctx.createPeriodicWave(real, imag);
  }

  // The NES triangle is a 32-step, 4-bit staircase (15..0..15). Its quantisation
  // steps add the faint buzz that makes chip bass sound like chip bass.
  function nesTriangleWave(harmonics = 24) {
    const M = 512;
    const x = new Float32Array(M);
    for (let k = 0; k < M; k++) {
      const step = Math.floor((k / M) * 32);
      const level = step < 16 ? 15 - step : step - 16;
      x[k] = level / 7.5 - 1;
    }
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      let a = 0;
      let b = 0;
      for (let k = 0; k < M; k++) {
        a += x[k] * Math.cos((2 * Math.PI * n * k) / M);
        b += x[k] * Math.sin((2 * Math.PI * n * k) / M);
      }
      real[n] = (2 / M) * a;
      imag[n] = (2 / M) * b;
    }
    return ctx.createPeriodicWave(real, imag);
  }

  function buildWaves() {
    waves.p125 = pulseWave(0.125);
    waves.p25 = pulseWave(0.25);
    waves.p50 = pulseWave(0.5);
    waves.tri = nesTriangleWave();
  }

  // NES APU noise: 15-bit LFSR. Long mode taps bit 1 (hiss), short mode taps bit 6
  // (93-step loop, the metallic "tsss" used for hats). Buffers are cached; v2 rebuilt
  // one per hit. Ref: nesdev.org/wiki/APU_Noise
  function noiseBuffer(hold = 1, short = false) {
    const key = hold + (short ? 's' : 'l');
    if (noiseCache.has(key)) return noiseCache.get(key);
    const size = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let shift = 1;
    let held = 1;
    for (let i = 0; i < size; i++) {
      if (i % hold === 0) {
        const bit0 = shift & 1;
        const feedback = bit0 ^ ((shift >> (short ? 6 : 1)) & 1);
        shift = (shift >> 1) | (feedback << 14);
        held = bit0 ? 1 : -1;
      }
      data[i] = held;
    }
    noiseCache.set(key, buffer);
    return buffer;
  }

  // ---- low-level synth helpers (v2 API kept for SFX) ----

  function defaultCutoff(type) {
    if (type === 'square') return 2600;
    if (type === 'sawtooth') return 2000;
    return 9000;
  }

  function tone(freq, dur, { type = 'square', gain = 0.25, attack = 0.005, decay = 0.08, detune = 0, dest = sfxGain, startAt, brightness, wave } = {}) {
    const t0 = startAt ?? now();
    const osc = ctx.createOscillator();
    if (wave) osc.setPeriodicWave(wave);
    else osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.detune.value = detune;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = brightness ?? (wave ? 9000 : defaultCutoff(type));
    filter.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay + dur);
    osc.connect(filter).connect(g).connect(dest);
    osc.start(t0);
    osc.stop(t0 + attack + decay + dur + 0.02);
    return osc;
  }

  function sweep(freqFrom, freqTo, dur, opts = {}) {
    const t0 = opts.startAt ?? now();
    const osc = ctx.createOscillator();
    if (opts.wave) osc.setPeriodicWave(opts.wave);
    else osc.type = opts.type || 'sawtooth';
    osc.frequency.setValueAtTime(freqFrom, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqTo), t0 + dur);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opts.brightness ?? (opts.wave ? 9000 : defaultCutoff(osc.type));
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.22, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(filter).connect(g).connect(opts.dest || sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    return osc;
  }

  function noiseBurst(dur, { filterFreq = 1200, gain = 0.3, type = 'lowpass', q = 0.9, dest = sfxGain, startAt, hold = 3, short = false, attack = 0 } = {}) {
    const t0 = startAt ?? now();
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(Math.max(1, hold), short);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    filter.Q.value = q;
    const g = ctx.createGain();
    if (attack > 0) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + attack);
    } else {
      g.gain.setValueAtTime(gain, t0);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + dur);
    src.connect(filter).connect(g).connect(dest);
    noiseCursor = (noiseCursor + 0.137) % 0.6;
    src.start(t0, noiseCursor);
    src.stop(t0 + attack + dur + 0.02);
    return src;
  }

  function chord(freqs, dur, opts = {}) {
    freqs.forEach((f, i) => tone(f, dur, { ...opts, startAt: (opts.startAt ?? now()) + (opts.stagger || 0) * i }));
  }

  // Sustained music voice: attack -> decay to sustain -> release, optional delayed
  // vibrato on long notes and a pitch slide-in (NES lead idioms).
  function voice(freq, t0, dur, { wave = waves.p25, gain = 0.5, attack = 0.004, sustain = 0.7, decay = 0.09, release = 0.05, dest, vibrato = 0, vibratoDelay = 0.16, slide = 0, pitchDrop = 0 } = {}) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    const end = t0 + Math.max(dur, attack + 0.01);
    if (slide) {
      osc.frequency.setValueAtTime(freq * Math.pow(2, slide / 12), t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.06);
    } else if (pitchDrop) {
      osc.frequency.setValueAtTime(freq * pitchDrop, t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.05);
    } else {
      osc.frequency.setValueAtTime(freq, t0);
    }
    const g = ctx.createGain();
    // attack -> linear decay to sustain -> hold -> linear release (no chained targets)
    const peakT = t0 + attack;
    const sus = gain * sustain;
    const decEnd = Math.min(end, peakT + Math.max(0.005, decay));
    const atDecEnd = gain + (sus - gain) * Math.min(1, (decEnd - peakT) / Math.max(0.005, decay));
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, peakT);
    g.gain.linearRampToValueAtTime(atDecEnd, decEnd);
    if (end > decEnd) g.gain.setValueAtTime(atDecEnd, end);
    g.gain.linearRampToValueAtTime(0.0001, end + Math.max(0.01, release));
    osc.connect(g).connect(dest);
    if (vibrato && dur > vibratoDelay + 0.06) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.6;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t0);
      depth.gain.setValueAtTime(0, t0 + vibratoDelay);
      depth.gain.linearRampToValueAtTime(freq * (Math.pow(2, vibrato / 1200) - 1), t0 + vibratoDelay + 0.12);
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(end + release * 2 + 0.03);
    }
    osc.start(t0);
    osc.stop(end + release * 2 + 0.03);
  }

  // ---- drum kit (NES style) ----
  function kick(t, dest, gain = 1) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(waves.tri);
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.075);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.setTargetAtTime(0.0001, t + 0.05, 0.03);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.22);
    noiseBurst(0.012, { filterFreq: 3000, gain: gain * 0.25, hold: 1, dest, startAt: t });
  }
  function snare(t, dest, gain = 1) {
    noiseBurst(0.13, { filterFreq: 5200, type: 'lowpass', q: 0.5, gain: gain * 0.85, hold: 1, dest, startAt: t });
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(waves.tri);
    osc.frequency.setValueAtTime(230, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.6, t);
    g.gain.setTargetAtTime(0.0001, t + 0.02, 0.02);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.14);
  }
  function hat(t, dest, gain = 0.3, open = false) {
    noiseBurst(open ? 0.16 : 0.028, { filterFreq: 7000, type: 'highpass', q: 0.7, gain, hold: 1, short: true, dest, startAt: t });
  }
  function crash(t, dest, gain = 0.5) {
    noiseBurst(1.0, { filterFreq: 3500, type: 'highpass', q: 0.5, gain, hold: 1, dest, startAt: t });
  }
  function tomHit(t, dest, freq, gain = 0.8) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(waves.tri);
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.setTargetAtTime(0.0001, t + 0.06, 0.04);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  // ---- music theory ----
  const MODES = {
    ionian: [0, 2, 4, 5, 7, 9, 11],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    lydian: [0, 2, 4, 6, 7, 9, 11],
    mixolydian: [0, 2, 4, 5, 7, 9, 10],
    aeolian: [0, 2, 3, 5, 7, 8, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10],
    harmonic: [0, 2, 3, 5, 7, 8, 11],
    wholetone: [0, 2, 4, 6, 8, 10],
    phrygdom: [0, 1, 4, 5, 7, 8, 10], // Phrygian dominant: the furnace's 'hijaz' colour
  };
  const QUALITY = { M: [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus: [0, 5, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10] };

  function degreeSemi(scale, deg, oct = 0) {
    const n = scale.length;
    const i = deg - 1;
    const o = Math.floor(i / n);
    return scale[i - o * n] + 12 * (o + oct);
  }
  function parseNote(tok, scale) {
    const m = /^([#b]?)(\d)([',]*)$/.exec(tok);
    if (!m) throw new Error('bad note token ' + tok);
    const acc = m[1] === '#' ? 1 : m[1] === 'b' ? -1 : 0;
    const deg = Number(m[2]);
    const oct = (m[3].match(/'/g) || []).length - (m[3].match(/,/g) || []).length;
    return { deg, oct, acc, semi: degreeSemi(scale, deg, oct) + acc };
  }
  function parseChord(tok, scale) {
    const m = /^([#b]?)(\d)(M|m7|m|dim|aug|sus|7)?$/.exec(tok);
    if (!m) throw new Error('bad chord token ' + tok);
    const acc = m[1] === '#' ? 1 : m[1] === 'b' ? -1 : 0;
    const deg = Number(m[2]);
    const root = degreeSemi(scale, deg) + acc;
    let tones;
    if (m[3]) tones = QUALITY[m[3]].map(x => root + x);
    else if (acc) tones = QUALITY.M.map(x => root + x); // borrowed chords (b6, b7) default to major
    else tones = [0, 2, 4].map(k => degreeSemi(scale, deg + k));
    return { root, tones };
  }
  // Melody line: one token per 8th note ('5', "1'", '5,', '#4', 'b7'), '_' holds,
  // '.' rests, 'a:b' splits an 8th into two 16ths. Ties may cross bar lines.
  function compileLine(bars, scale, spb) {
    const events = new Map();
    let step = 0;
    let last = null;
    for (const bar of bars) {
      const toks = bar.trim().split(/\s+/);
      const unit = spb / toks.length;
      for (const tok of toks) {
        const parts = tok.split(':');
        const sub = unit / parts.length;
        for (const p of parts) {
          if (p === '_') { if (last) last.len += sub; } else if (p === '.') { last = null; } else {
            const n = parseNote(p, scale);
            n.len = sub;
            events.set(Math.round(step), n);
            last = n;
          }
          step += sub;
        }
      }
    }
    return events;
  }
  function compileSong(def) {
    const scale = MODES[def.mode];
    const spb = def.stepsPerBar || 16;
    const sections = {};
    for (const [name, sec] of Object.entries(def.sections)) {
      const chords = sec.chords.map(bar => {
        const toks = bar.trim().split(/\s+/);
        return toks.map((tok, i) => ({ at: Math.round((i * spb) / toks.length), ...parseChord(tok, scale) }));
      });
      sections[name] = { ...sec, bars: chords.length, chords, lead: sec.lead ? compileLine(sec.lead, scale, spb) : null };
    }
    return { ...def, scale, spb, sections, loopFrom: def.loopFrom ?? 0 };
  }
  const fold = (m, lo) => { let x = m; while (x < lo) x += 12; while (x >= lo + 12) x -= 12; return x; };

  // ---- songs ----
  // Lead notation is in scale degrees of the song's own mode, so the crew motif
  // "5 3 5 3 5 _ 1' _" (pendulum swing -> drop -> reel) re-colours itself per mode.
  const SONG_DEFS = {
    title: { // 井口 · 掘金团主题 — heroic march, the motif in plain major
      name: '井口·掘金团', mode: 'ionian', tonic: 67, bpm: 120, drums: 'march', bass: 'pulse', arp: 'broken', arpLo: 55,
      lead: { wave: 'p25', gain: 0.5, vib: 12 }, form: ['intro', 'A', 'A2', 'B', 'B2'], loopFrom: 1, baseIntensity: 3,
      sections: {
        intro: { chords: ['1', '5'] },
        A: { chords: ['1', '4', '1', '5'], lead: ["5 3 5 3 5 _ 1' _", "6 _ 4 6 1' _ 7 6", "5 3 5 3 5 _ 3' 2'", "2' _ 7 _ 5 _ 6:7 1'"] },
        A2: { chords: ['6', '4', '5', '1'], lead: ["3' _ 2' 1' 7 _ 5 _", "1' _ 6 _ 4 _ 6 _", "7 _ 2' _ 4' _ 3' 2'", "1' _ _ _ 5 _ 3 _"] },
        B: { chords: ['4', '5', '3', '6'], lead: ["1' _ _ 7 1' _ 3' _", "2' _ _ 1' 2' _ 4' _", "3' _ 2' _ 7 _ 2' _", "1' _ 7 _ 6 _ 5 _"] },
        B2: { chords: ['4', '5', '1', '1'], lead: ["4' _ 3' _ 1' _ 3' _", "2' _ 1' _ 7 _ 2' _", "5' _ 3' _ 1' _ 3' _", "5' _ _ _ _ _ . ."] },
      },
    },
    floor1: { // 旧轨矿坑 — A Dorian: adventurous work song, bVI-bVII lift in B
      name: '浅层矿洞', mode: 'dorian', tonic: 69, bpm: 112, drums: 'drive', bass: 'octave', arp: 'broken', arpLo: 57,
      lead: { wave: 'p25', gain: 0.5, vib: 12 }, color: 'drip', pad: 'calm',
      form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2', 'C'], loopFrom: 1,
      sections: {
        intro: { chords: ['1', '1'] },
        A: { chords: ['1', '4', '1', '7'], lead: ["5 3 5 3 5 _ 1' _", "6 _ 4 6 1' _ 7 6", "5 3 5 3 5 _ 2' 1'", '7 _ 5 4 2 _ 5 _'] },
        A2: { chords: ['3', '7', '4', '1'], lead: ["1' _ 7 1' 3' _ 2' 1'", "7 _ 5 _ 2' _ 1' 7", "6 _ 4 _ 6 1' 2' 3'", "1' _ _ _ 5 _ 3 _"] },
        B: { chords: ['b6', '7', '1', '1'], lead: ["1' _ _ 7 1' _ 3' _", "2' _ _ 1' 7 _ 5 _", "1' _ 5 _ 3 _ 5 _", '6 _ 5 4 3 _ 2 _'] },
        B2: { chords: ['b6', '7', '5M', '5M'], lead: ["4' _ 3' _ 1' _ 3' _", "2' _ 1' _ 7 _ 2' _", "5 _ #7 _ 2' _ 4' _", "2' _ _ _ #7 _ _ _"] },
        C: { chords: ['1', '1', '4', '4'], breakdown: true, lead: ['5 3 . . 5 3 . .', ". . . . 1' _ _ _", '6 4 . . 6 4 . .', '. . . . . . . .'] },
      },
    },
    floor2: { // 晶脉裂谷 — E Lydian: bright and glassy, B section jumps up a minor third
      name: '晶脉裂谷', mode: 'lydian', tonic: 64, bpm: 120, drums: 'rock', bass: 'pulse', arp: 'up16', arpLo: 59,
      lead: { wave: 'p125', gain: 0.5, vib: 10 }, color: 'bell', pad: 'calm',
      form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2', 'C'], loopFrom: 1,
      sections: {
        intro: { chords: ['1', '2'] },
        A: { chords: ['1', '2', '1', '2'], lead: ["5 3 5 3 5 _ 1' _", "6 _ 4 6 2' _ 1' 6", "5 3 5 3 5 _ 3' 2'", "1' _ 6 _ 4 _ 2 _"] },
        A2: { chords: ['6', '3', '2', '2'], lead: ["3' _ 2' 1' 6 _ 3 _", "5 _ 7 _ 2' _ 3' _", "4' _ 3' 2' 1' _ 6 _", '4 _ _ _ . . 5 _'] },
        B: { chords: ['1', '7', '6', '2'], transpose: 3, lead: ["3' _ _ _ 2' 1' 7 _", "2' _ _ _ 1' 7 4 _", "1' _ 6 _ 3 _ 6 _", "4' _ _ _ 2' _ _ _"] },
        B2: { chords: ['1', '7', '6', '5'], transpose: 3, lead: ["5 _ 1' _ 3' _ 5' _", "4' _ 2' _ 7 _ 2' _", "3' _ 1' _ 6 _ 1' _", "7 _ _ _ 2' _ 5' _"] },
        C: { chords: ['1', '2', '1', '2'], breakdown: true, lead: [". . . . 5' _ _ _", ". . . . 4' _ _ _", ". . . . 3' _ _ _", ". . . . 2' _ _ _"] },
      },
    },
    floor3: { // 熔渣坑道 — C Phrygian: galloping, the b2 half-step grinds; B goes Phrygian-dominant
      name: '熔岩矿脊', mode: 'phrygian', tonic: 60, bpm: 138, drums: 'gallop', bass: 'gallop', arp: 'stab', arpLo: 55,
      lead: { wave: 'p50', gain: 0.4, vib: 14 }, color: 'ember',
      form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2', 'C'], loopFrom: 1,
      sections: {
        intro: { chords: ['1', '2'] },
        A: { chords: ['1', '2', '1', '7'], lead: ["5 3 5 3 5 _ 1' _", "2' _ 1' 2' 4' _ 2' 1'", "5 3 5 3 5 _ 3' 2'", "1' _ 7 _ 4 _ 5:6 7"] },
        A2: { chords: ['6', '7', '2', '1'], lead: ["1' _ _ 7 6 _ 1' _", "2' _ _ 1' 7 _ 4' _", "4' _ 3' 2' 6 _ 2' _", "1' _ _ _ 5 _ 2 1"] },
        B: { chords: ['6', '7', '6', '7'], lead: ["3' _ _ _ 1' _ _ _", "4' _ _ _ 2' _ _ _", "3' _ 4' _ 5' _ 3' _", "4' _ 2' _ 7 _ 2' _"] },
        B2: { chords: ['6', '7', '5M', '5M'], lead: ["6' _ 5' _ 3' _ 1' _", "7' _ 6' _ 4' _ 2' _", "5 _ #7 _ #2' _ 5' _", "4' _ 3' _ #2' _ _ _"] },
        C: { chords: ['1', '1', '2', '2'], breakdown: true, lead: ["2' 1' . . 2' 1' . .", '. . . . . . . .', "3' 2' . . 3' 2' . .", '. . . . . . . .'] },
      },
    },
    floor4: { // 渊界坑底 — F# minor over a Locrian scale: half-time dread, B section a tritone away
      name: '雷光深渊', mode: 'locrian', tonic: 54, bpm: 84, drums: 'halftime', bass: 'halftime', arp: 'broken', arpLo: 54,
      lead: { wave: 'tri', gain: 0.62, vib: 18, echoSteps: 6 }, color: 'dread', pad: 'always',
      form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2', 'C'], loopFrom: 1,
      sections: {
        intro: { chords: ['1m', '1m'] },
        A: { chords: ['1m', '2M', '1m', '5M'], lead: ["5 _ 3 _ 5 _ 1' _", "2' _ _ _ 1' _ 7 _", "5 _ 3 _ 5 _ 3' _", "2' _ _ _ 5 _ _ _"] },
        A2: { chords: ['6M', '5M', '2M', '1m'], lead: ["6' _ 5' _ 3' _ 1' _", "5' _ 4' _ 3' _ 2' _", "2' _ _ _ 4' _ 2' _", "1' _ _ _ _ _ . ."] },
        B: { chords: ['1m', '2M', '1m', '2M'], transpose: 6, lead: ["1' _ _ _ 2' _ _ _", "4' _ _ _ 2' _ _ _", "5' _ _ _ 3' _ _ _", "2' _ _ _ _ _ 1' _"] },
        B2: { chords: ['6M', '5M', '2M', '2M'], transpose: 6, lead: ["6' _ _ _ 3' _ _ _", "5' _ _ _ 1' _ _ _", "2' _ 4' _ 6' _ 4' _", "2' _ _ _ _ _ _ _"] },
        C: { chords: ['1m', '1m', '2M', '1m'], breakdown: true },
      },
    },
    boss: { // 坑主 — D harmonic minor: the crew motif turned against them; phase 2 = +1 semitone
      name: '坑主', mode: 'harmonic', tonic: 62, bpm: 148, drums: 'boss', bass: 'gallop', arp: 'stab', arpLo: 57,
      lead: { wave: 'p50', gain: 0.42, vib: 14 }, tension: true, baseIntensity: 3,
      form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2'], loopFrom: 1,
      sections: {
        intro: { chords: ['1', '5'] },
        A: { chords: ['1', '6', '4', '5'], lead: ["5 3 5 3 5 _ 1' _", "6 _ 4 6 1' _ 6 _", "4 2 4 2 4 _ 1' _", "7 _ 5 _ 2' _ 7 _"] },
        A2: { chords: ['6', '4', '5', '5'], lead: ["1' _ 2' _ 3' _ 4' _", "5' _ 4' _ 3' _ 2' _", "5' _ 2' _ 7 _ 5 _", "7 _ 1' _ 2' _ 7 _"] },
        B: { chords: ['6', '6', '5', '5'], lead: ["1' _ _ _ _ _ 3' _", "4' _ _ _ 3' _ 1' _", "2' _ _ _ _ _ 7 _", "1' _ _ _ 7 _ 5 _"] },
        B2: { chords: ['6', '6', '5', '5'], lead: ["6' _ _ _ 5' _ 3' _", "4' _ 3' _ 1' _ 6 _", "5' _ _ _ 2' _ _ _", "7' _ _ _ _ _ _ _"] },
      },
    },
    shop: { // 灯下集市 — F Mixolydian swing, walking bass, bridge in Bb
      name: '灯下集市', mode: 'mixolydian', tonic: 65, bpm: 104, swing: 0.55, drums: 'shuffle', bass: 'walk', arp: 'stab', arpLo: 57,
      lead: { wave: 'p25', gain: 0.46, vib: 8, gate: 0.62 }, form: ['intro', 'A', 'A2', 'B', 'B2'], loopFrom: 1, baseIntensity: 2,
      sections: {
        intro: { chords: ['1', '7'] },
        A: { chords: ['1', '4', '1', '7'], lead: ["5 3 5 3 5 . 1' .", "4' . 2' 1' 6 . 4 .", "5 3 5 3 5 . 3' 2'", '7 . 5 . 2 4 7 .'] },
        A2: { chords: ['1', '4', '5', '1'], lead: ["1' . 1' 2' 3' . 1' .", "4' . 3' 2' 1' . 6 .", "5 . 7 . 2' . 7 .", "1' . 5 . 1 . . ."] },
        B: { chords: ['1', '7', '1', '7'], transpose: -7, lead: ["3' _ 2' 1' 7 . 5 .", "2' _ 1' 7 4 . 2 .", "3' _ 2' 1' 5 . 3 .", "4' . 2' . 7 . . ."] },
        B2: { chords: ['4', '4', '5M', '5M'], transpose: -7, lead: ["1' . 6 . 4 . 6 .", "1' 2' 3' . 4' . 6' .", "5 . #7 . 2' . 5' .", "4' . 2' . #7 . 5 ."] },
      },
    },
    campfire: { // 营火摇篮曲 — 3/4 waltz, the motif slowed into a lullaby, crackling fire
      name: '营火', mode: 'ionian', tonic: 60, bpm: 76, stepsPerBar: 12, drums: 'brush', bass: 'waltz', arp: 'waltz', arpLo: 55,
      lead: { wave: 'tri', gain: 0.6, vib: 16, echoSteps: 3 }, color: 'fire', pad: 'always', ambient: true,
      form: ['A', 'A2', 'B', 'B2'], loopFrom: 0, baseIntensity: 2,
      sections: {
        A: { chords: ['1', '4', '1', '5'], lead: ['5 _ 3 _ 5 3', "1' _ _ _ 6 _", '5 _ 3 _ 5 _', "2' _ _ _ 7 _"] },
        A2: { chords: ['6', '4', '5', '1'], lead: ["1' _ 7 _ 6 _", "4' _ 3' _ 1' _", "2' _ 7 _ 5 _", "1' _ _ _ _ _"] },
        B: { chords: ['4', '3', '6', '5'], lead: ["6 _ 1' _ 4' _", "3' _ _ _ 7 _", "1' _ 7 _ 6 _", '5 _ _ _ 7 _'] },
        B2: { chords: ['4', '3', '2', '5'], lead: ["6 _ 1' _ 4' _", "3' _ 2' _ 7 _", "2' _ 4' _ 6 _", "7 _ _ _ 2' _"] },
      },
    },
    mystery: { // 铭文回响 — whole-tone music box; B shifts to the other whole-tone set
      name: '铭文回响', mode: 'wholetone', tonic: 65, bpm: 66, drums: 'none', bass: 'drone', arp: 'musicbox', arpLo: 65,
      lead: { wave: 'tri', gain: 0.55, vib: 0, gate: 0.5, echoSteps: 3 }, color: 'chime', pad: 'always', ambient: true,
      form: ['A', 'B'], loopFrom: 0, baseIntensity: 2,
      sections: {
        A: { chords: ['1', '2', '1', '2'], lead: ["5 . 3 . 5 . 1' .", '. . 6 . 4 . . .', "5 . 3 . 5 . 3' .", "2' . . . . . . ."] },
        B: { chords: ['1', '2', '1', '2'], transpose: 1, lead: ["1' . 3' . 1' . 5 .", '. . 4 . 6 . . .', "1' . 3' . 1' . 5' .", "6' . . . . . . ."] },
      },
    },
    treasure: { // 长明灯室 — D Lydian harp, the motif at half speed
      name: '长明灯室', mode: 'lydian', tonic: 62, bpm: 92, drums: 'shaker', bass: 'drone', arp: 'harp', arpLo: 57,
      lead: { wave: 'p125', gain: 0.44, vib: 14, echoSteps: 3 }, color: 'chime', pad: 'always', ambient: true,
      form: ['A', 'B'], loopFrom: 0, baseIntensity: 2,
      sections: {
        A: { chords: ['1', '2', '3', '2'], lead: ['5 _ _ _ 3 _ _ _', "6 _ _ _ 2' _ _ _", '3 _ _ _ 5 _ 7 _', "2' _ _ _ _ _ _ _"] },
        B: { chords: ['6', '3', '2', '2'], lead: ["3' _ 2' _ 1' _ 6 _", '5 _ _ _ 3 _ 1 _', "4 _ 6 _ 2' _ 4' _", "2' _ _ _ _ _ _ _"] },
      },
    },
    report: { // 收工 — Bb major, the motif as a relaxed victory lap
      name: '收工', mode: 'ionian', tonic: 58, bpm: 116, drums: 'rock', bass: 'octave', arp: 'broken', arpLo: 55,
      lead: { wave: 'p25', gain: 0.46, vib: 10 }, form: ['A', 'A2'], loopFrom: 0, baseIntensity: 2,
      sections: {
        A: { chords: ['1', '5', '6', '4'], lead: ["1' _ 1' 2' 3' _ 1' _", "7 _ 5 _ 2' _ 7 _", "1' _ 6 _ 3' _ 1' _", "4' _ 3' 2' 1' _ 6 _"] },
        A2: { chords: ['1', '5', '4', '1'], lead: ["5 3 5 3 5 _ 1' _", "7 _ 2' _ 5' _ 4' _", "6 _ 1' _ 4' _ 3' _", "1' _ _ _ 5 _ 1 _"] },
      },
    },
  };
  SONG_DEFS.map = {
    ...SONG_DEFS.campfire, name: '勘探图', tonic: 67, bpm: 88, stepsPerBar: 16,
    drums: 'none', bass: 'drone', arp: 'musicbox', color: 'drip', form: ['A', 'A2'],
    sections: {
      A: { chords: ['1', '4', '1', '5'], lead: ["5 _ 3 _ 5 3 5 _", "1' _ _ _ 6 _ . .", "5 _ 3 _ 5 3 5 _", "2' _ _ _ 7 _ . ."] },
      A2: { chords: ['6', '4', '5', '1'], lead: ["3' _ 2' _ 1' _ 6 _", "1' _ _ 6 _ _ 4 _", "2' _ 7 _ 5 _ . .", "1' _ _ _ _ _ . ."] },
    },
  };
  for (const [index, drums] of ['rock', 'drive', 'boss', 'gallop'].entries()) {
    const floor = SONG_DEFS['floor' + (index + 1)];
    SONG_DEFS['elite' + (index + 1)] = {
      ...floor,
      name: floor.name + ' · 精英',
      bpm: floor.bpm + 12,
      drums,
      bass: 'gallop',
      tension: true,
      form: ['B', 'B2', 'A', 'A2', 'C'],
      loopFrom: 0,
    };
  }
  // Variants reuse a melody under a new mode/tempo — the leitmotif idea again.
  SONG_DEFS.victory = { ...SONG_DEFS.title, name: '重见天日', tonic: 69, bpm: 132, form: ['A', 'A2', 'B', 'B2'], loopFrom: 0 };
  SONG_DEFS.lost = { ...SONG_DEFS.campfire, name: '灯灭', mode: 'aeolian', bpm: 58, drums: 'none', color: null, form: ['A', 'A2'], loopFrom: 0, baseIntensity: 1 };

  // Route map per chapter: the same 勘探图 melody, re-keyed into that chapter's floor mode
  // so the map already sounds like the chapter you are about to walk into.
  for (const [n, mode, tonic, bpm] of [[1, 'dorian', 69, 88], [2, 'lydian', 64, 92], [3, 'phrygian', 60, 96], [4, 'aeolian', 66, 76]]) {
    const floor = SONG_DEFS['floor' + n];
    SONG_DEFS['map' + n] = { ...SONG_DEFS.map, name: floor.name + ' · 勘探图', mode, tonic, bpm, color: floor.color };
  }

  // One theme per boss (game ids from miner-world-v4.js BOSSES). Each bends the crew motif
  // "5 3 5 3 5 _ 1' _" its own way; phase 2 = +1 semitone, +4% tempo, phase2Drums.
  const BOSS_THEME_DEFS = {
    iron_wreck: { // 封井铁骸 「封井令」 — A Aeolian industrial stomp, anvil clanks on the off-bar
      name: '封井令', mode: 'aeolian', tonic: 57, bpm: 126, drums: 'stomp', bass: 'octave', arp: 'stab', arpLo: 52,
      lead: { wave: 'p25', gain: 0.46, vib: 10, gate: 0.7 }, color: 'clank', phase2Drums: 'boss',
      sections: {
        intro: { chords: ['1', '1'], lead: ['1 . 1 . 1 . 5, .', '1 . 1 . b2 _ 1 .'] },
        A: { chords: ['1', '6', '4', '1'], lead: ["5 . 3 . 5 . 1' .", '6 . 6 . 5 . 3 .', '4 . 2 . 4 . 7 .', "1' _ _ . 5 . 5 ."] },
        A2: { chords: ['4', '5m', '6', '5M'], lead: ["1' . 1' . 2' . 3' .", "5 _ _ _ 3' _ 2' _", "1' . 7 . 6 . 7 .", "#7 _ _ _ 2' _ _ _"] },
        B: { chords: ['6', '7', '1', '1'], lead: ["3' _ _ _ 1' _ _ _", "2' _ _ _ 7 _ _ _", "1' . 5 . 1' . 5 .", "3' _ 2' _ 1' _ 7 _"] },
        B2: { chords: ['6', '7', '5M', '5M'], lead: ["6' _ 5' _ 3' _ 1' _", "7 _ 2' _ 4' _ 2' _", "#7 _ _ _ 2' _ #7 _", '5 _ _ _ _ _ . .'] },
      },
    },
    rat_queen: { // 掘洞鼠后 「鼠后的地道」 — E harmonic minor, fast and skittering, 16th-note pickups
      name: '鼠后的地道', mode: 'harmonic', tonic: 64, bpm: 168, drums: 'skitter', bass: 'pulse', arp: 'up16', arpLo: 59,
      lead: { wave: 'p125', gain: 0.42, vib: 6, gate: 0.55 }, color: 'skitter',
      sections: {
        intro: { chords: ['1', '5'], lead: ['1:1 . 1:1 . 5 . 3 .', '1:1 . 1:1 . 7, _ _ .'] },
        A: { chords: ['1', '4', '5', '1'], lead: ["5:3 5:3 5 . 1' . . .", "6:4 6:4 6 . 2' . . .", "7:5 7:5 7 . 2' . 1' .", '7 . 5 . 3 . 2 .'] },
        A2: { chords: ['6', '4', '5', '5'], lead: ["1':2' 3' 1':2' 3' 4' _ 3' .", "2':1' 7 2':1' 7 6 _ 5 .", "4:5 6 7 1' 2' _ 7 .", "1' _ 7 _ 5 _ . ."] },
        B: { chords: ['4', '4', '5', '5'], lead: ["4' . 3' . 2' . 1' .", "6 . 1' . 4' . . .", "5' . 4' . 3' . 2' .", '7 _ _ _ 5 _ _ _'] },
        B2: { chords: ['6', '4', '5', '5'], lead: ["3' 2' 1' 7 3' 2' 1' 7", "4' 3' 2' 1' 4' 3' 2' 1'", "5' . 2' . 7 . 5 .", "7' _ _ _ _ _ . ."] },
      },
    },
    furnace: { // 倒灌炉心 「倒灌」 — C Phrygian dominant, heavy gallop, the b2 pulls like a back-draught
      name: '倒灌', mode: 'phrygdom', tonic: 60, bpm: 144, drums: 'boss', bass: 'gallop', arp: 'stab', arpLo: 55,
      lead: { wave: 'p50', gain: 0.4, vib: 16 }, color: 'ember',
      sections: {
        intro: { chords: ['1', '2'], lead: ['1 _ 2 _ 1 _ . .', '1 _ 2 _ 3 _ 2 _'] },
        A: { chords: ['1', '2', '1', '7'], lead: ["5 3 5 3 5 _ 1' _", "2' _ 1' _ 2' _ 4' _", "5 3 5 3 5 _ 3' 2'", "1' _ 7 _ 6 _ 7 _"] },
        A2: { chords: ['6', '7', '2', '1'], lead: ["1' _ 2' _ 3' _ 2' _", "4' _ 3' _ 2' _ 7 _", "2' _ _ _ 4' _ 2' _", "1' _ _ _ 5 _ 2 _"] },
        B: { chords: ['4m', '4m', '2', '1'], lead: ["6 _ _ _ 4' _ _ _", "3' _ 2' _ 1' _ 6 _", "2' _ _ _ 6' _ 4' _", "3' _ _ _ _ _ . ."] },
        B2: { chords: ['4m', '2', '7', '1'], lead: ["1' 2' 3' 4' 5' _ 3' _", "2' _ 1' _ 7 _ 6 _", "7 _ 2' _ 4' _ 6' _", "5' _ _ _ _ _ _ _"] },
      },
    },
    slag_golem: { // 渣甲巨像 「渣甲」 — G Phrygian, slow crushing half-time, the motif at quarter speed
      name: '渣甲', mode: 'phrygian', tonic: 55, bpm: 92, drums: 'crush', bass: 'halftime', arp: 'broken', arpLo: 50,
      lead: { wave: 'p50', gain: 0.46, vib: 18, echoSteps: 6 }, color: 'clank', phase2Drums: 'gallop',
      sections: {
        intro: { chords: ['1', '2'] },
        A: { chords: ['1', '1', '2', '1'], lead: ['5 _ _ _ 3 _ _ _', "5 _ _ _ 1' _ _ _", "2' _ _ _ 1' _ 2' _", "4' _ _ _ _ _ . ."] },
        A2: { chords: ['6', '7', '6', '2'], lead: ["1' _ _ _ 6 _ _ _", "2' _ _ _ 7 _ _ _", "3' _ 2' _ 1' _ 6 _", "2' _ _ _ _ _ _ _"] },
        B: { chords: ['4', '4', '2', '2'], lead: ["4' _ _ _ 6' _ _ _", "5' _ 4' _ 3' _ _ _", "2' _ _ _ 4' _ _ _", "3' _ 2' _ _ _ . ."] },
        B2: { chords: ['4', '2', '1', '1'], lead: ["6' _ _ _ 5' _ 4' _", "2' _ _ _ 3' _ 4' _", "5 _ _ _ 2' _ _ _", "1' _ _ _ _ _ _ _"] },
      },
    },
    empty_lamp: { // 空灯之王 「空灯」 — Bb whole-tone, harp + half-time, B slips to the other whole-tone set
      name: '空灯', mode: 'wholetone', tonic: 58, bpm: 108, drums: 'halftime', bass: 'pulse', arp: 'harp', arpLo: 58,
      lead: { wave: 'tri', gain: 0.58, vib: 20, echoSteps: 6, gate: 0.8 }, color: 'dread', pad: 'always', phase2Drums: 'boss',
      sections: {
        intro: { chords: ['1', '2'], lead: ['5 _ _ _ 3 _ _ _', '. . . . . . . .'] },
        A: { chords: ['1', '2', '1', '2'], lead: ["5 . 3 . 5 . 1' .", '6 _ _ _ 4 _ _ _', "5 . 3 . 5 . 3' .", "2' _ _ _ _ _ . ."] },
        A2: { chords: ['3', '2', '3', '2'], lead: ["3' _ 2' _ 1' _ 5 _", '4 _ _ _ 6 _ _ _', "1' _ 3' _ 5' _ 3' _", "4' _ _ _ _ _ . ."] },
        B: { chords: ['1', '2', '1', '2'], transpose: 1, lead: ["1' _ _ _ 6 _ _ _", '5 _ _ _ 3 _ _ _', "4 _ 6 _ 1' _ 3' _", "2' _ _ _ _ _ _ _"] },
        B2: { chords: ['3', '2', '1', '1'], transpose: 1, lead: ["5' _ 4' _ 3' _ 2' _", "1' _ 6 _ 5 _ 4 _", "3 _ 5 _ 1' _ 5' _", "6' _ _ _ _ _ _ _"] },
      },
    },
    storm_bell: { // 鸣雷古钟 「鸣雷」 — B Dorian, fast, a great bell tolls every other bar
      name: '鸣雷', mode: 'dorian', tonic: 59, bpm: 156, drums: 'boss', bass: 'octave', arp: 'up16', arpLo: 59,
      lead: { wave: 'p25', gain: 0.44, vib: 12 }, color: 'toll',
      sections: {
        intro: { chords: ['1', '1'], lead: ["1' _ _ _ _ _ _ _", '5 _ _ _ _ _ _ _'] },
        A: { chords: ['1', '7', '4', '1'], lead: ["5 3 5 3 5 _ 1' _", "7 _ 5 _ 2' _ 7 _", "6 _ 4 6 1' _ 6 _", "5 _ _ _ 1' _ _ _"] },
        A2: { chords: ['3', '4', '5', '1'], lead: ["3' _ 3' _ 2' _ 1' _", "6 _ _ _ 4' _ 3' _", "2' _ 1' _ 7 _ 5 _", "1' _ _ _ 5 _ 1 _"] },
        B: { chords: ['b6', '7', '1', '1'], lead: ["1' _ _ 7 1' _ 3' _", "2' _ _ 1' 7 _ 5 _", "1' . 1' . 1' . 5 .", "1' _ _ _ _ _ . ."] },
        B2: { chords: ['b6', '7', '5M', '5M'], lead: ["4' _ 3' _ 1' _ 3' _", "2' _ 1' _ 7 _ 2' _", "5 _ #7 _ 2' _ 4' _", "2' _ _ _ #7 _ _ _"] },
      },
    },
  };
  for (const [id, def] of Object.entries(BOSS_THEME_DEFS)) {
    SONG_DEFS['boss_' + id] = { tension: true, baseIntensity: 3, form: ['intro', 'A', 'A2', 'B', 'B2', 'A', 'A2'], loopFrom: 1, phase2Drums: 'blast', ...def };
  }

  const SONGS = {};
  for (const [id, def] of Object.entries(SONG_DEFS)) SONGS[id] = { id, ...compileSong(def) };

  // Drum patterns, one char per 16th: x = hit.
  const DRUMS = {
    drive: { k: 'x.....x.x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', o: '..............x.' },
    rock: { k: 'x.......x.x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', o: '......x.........' },
    gallop: { k: 'x..x..x.x..x..x.', s: '....x.......x...', h: 'x.xxx.xxx.xxx.xx', o: '' },
    halftime: { k: 'x.........x.....', s: '........x.......', h: 'x...x...x...x...', o: '..............x.' },
    shuffle: { k: 'x.......x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', o: '' },
    march: { k: 'x...x...x...x...', s: '....x.......x.x.', h: 'x.x.x.x.x.x.x.x.', o: '' },
    boss: { k: 'x.x...x.x.x...x.', s: '....x.......x...', h: 'xxxxxxxxxxxxxxxx', o: '' },
    blast: { k: 'x.x.x.x.x.x.x.x.', s: '....x..x....x.xx', h: 'xxxxxxxxxxxxxxxx', o: '' },
    stomp: { k: 'x...x...x...x.x.', s: '....x.......x...', h: '..x...x...x...x.', o: '..............x.' }, // 封井铁骸
    skitter: { k: 'x..x..x...x..x..', s: '....x.......x..x', h: 'xxxxxxxxxxxxxxxx', o: '' }, // 掘洞鼠后
    crush: { k: 'x.....x...x.....', s: '........x.......', h: 'x...x...x...x...', o: '' }, // 渣甲巨像
    brush: { k: 'x...........', s: '', h: '....x...x...', o: '' },
    shaker: { k: '', s: '', h: '..x...x...x...x.', o: '' },
  };

  const ROOM_INTENSITY = { title: 3, map: 1, combat: 2, elite: 3, shop: 2, campfire: 2, mystery: 2, treasure: 2, report: 2, victory: 3, lost: 1 };
  const ROOM_ALIASES = { camp: 'campfire', shrine: 'mystery', reliquary: 'treasure', setup: 'title', won: 'victory', growth: 'combat' };
  const SWITCH_DELAY_BEATS = { report: 4, victory: 4, lost: 4 }; // leave room for the clear / game-over cue
  const BOSS_TRANSPOSE = { 1: 0, 2: 2, 3: -2, 4: -4 };
  const LAYER_LEVEL = { bass: 0.36, drums: 0.5, arp: 0.15, lead: 0.26, echo: 0.2, lead2: 0.16, pad: 0.14, color: 0.22, tension: 0.13, soul: 0.12 };
  const OIL_LOW_THRESHOLD = 0.35;
  const LOOKAHEAD = 0.16;

  // v2 constants kept for SFX colour and the soul layer.
  const SCALE = [392.0, 440.0, 523.25, 587.33, 659.25, 784.0, 880.0, 1046.5];
  const SOUL_SCALE = [196.0, 220.0, 246.94, 277.18, 311.13, 349.23, 392.0];
  const SOUL_MOTIFS = {
    hoard: [0, 0, 2, 0], sacrifice: [0, 4, 6, 4], revive: [2, 4, 5, 4],
    // Build v2 词条（蜕变后由游戏传入 setBuildFlavor(family)），每个流派一句 4 小节的鬼音动机
    blast: [0, 0, 6, 0], arc: [6, 4, 6, 2], ember: [0, 1, 0, 5], heavy: [0, 0, 0, 3],
    greed: [2, 4, 6, 4], lamp: [4, 2, 4, 6], swift: [0, 2, 4, 6],
  };

  function ghostTone(freq, dur, { gain = 0.2, detuneCents = 9, dest = sfxGain, startAt, decay = 0.3 } = {}) {
    const t0 = startAt ?? now();
    tone(freq, dur, { type: 'triangle', gain: gain * 0.6, detune: -detuneCents, decay, dest, startAt: t0 });
    tone(freq, dur, { type: 'triangle', gain: gain * 0.6, detune: detuneCents, decay, dest, startAt: t0, brightness: 1600 });
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hashString = s => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

  // ---- adaptive BGM ----
  class Bgm {
    constructor() {
      this.chapter = 1;
      this.roomType = 'combat';
      this.timeRatio = 1;
      this.oilRatio = 1;
      this.bossMode = false;
      this.bossPhase = 1;
      this.bossTheme = null;
      this.buildFlavor = null;
      this.intensityOverride = null;
      this.running = false;
      this.layers = {};
      this.layerTarget = {};
      this.layerFadeEnd = {};
      this.filterTarget = null;
      this.song = null;
      this.songId = null;
      this.targetId = null;
      this.formIdx = 0;
      this.bar = 0;
      this.stepInBar = 0;
      this.absStep = 0;
      this.restSteps = 0;
      this.intensity = 2;
      this.nextNoteTime = 0;
      this.schedulerId = null;
      this.rng = mulberry32(1);
    }

    _layerGain(name) {
      if (!this.layers[name]) {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(name === 'oil' ? bgmGain : musicBus);
        this.layers[name] = g;
      }
      return this.layers[name];
    }

    _setLayer(name, value, t) {
      if (this.layerTarget[name] != null && Math.abs(this.layerTarget[name] - value) < 1e-3) return;
      this.layerTarget[name] = value;
      if (value === 0) this.layerFadeEnd[name] = t + 1.6;
      rampParam(this._layerGain(name).gain, value, t, 0.9);
    }

    _on(name, t) {
      return (this.layerTarget[name] ?? 0) > 0 || t < (this.layerFadeEnd[name] ?? 0);
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.songId = null;
      this.song = null;
      this.restSteps = 0;
      this.stepInBar = 0;
      this.nextNoteTime = now() + 0.05;
      this._tick();
    }

    stop() {
      this.running = false;
      clearTimeout(this.schedulerId);
      this.songId = null;
      this.song = null;
      if (!ctx) return;
      for (const [name, g] of Object.entries(this.layers)) {
        rampParam(g.gain, 0, now(), 0.8);
        this.layerTarget[name] = null;
      }
      this.filterTarget = null;
    }

    setChapter(n) { this.chapter = Math.max(1, Math.min(4, Number(n) || 1)); }
    setRoomType(type) { this.roomType = ROOM_ALIASES[type] || type || 'combat'; }
    setTimeRatio(r) { this.timeRatio = r == null ? 1 : r; }
    setOilRatio(r) { this.oilRatio = r == null ? 1 : r; }
    setBuildFlavor(flavor) { this.buildFlavor = flavor; }
    // Boss id from the game (iron_wreck, rat_queen, furnace, slag_golem, empty_lamp, storm_bell);
    // unknown ids fall back to the shared 坑主 theme re-keyed per chapter.
    setBossTheme(id) { this.bossTheme = id || null; }
    setIntensity(n) { this.intensityOverride = n == null ? null : Math.max(0, Math.min(3, n)); }

    setBossMode(on) {
      on = Boolean(on);
      if (on === this.bossMode) return;
      this.bossMode = on;
      this.bossPhase = 1;
    }

    setBossHpRatio(ratio) {
      const phase = this.bossMode && ratio != null && ratio <= 0.5 ? 2 : 1;
      if (phase === this.bossPhase) return;
      this.bossPhase = phase;
      if (phase === 2 && this.running) this.stinger('phase');
    }

    _desiredSong() {
      if (this.bossMode) return this.bossTheme && SONGS['boss_' + this.bossTheme] ? 'boss_' + this.bossTheme : 'boss';
      switch (this.roomType) {
        case 'elite': return 'elite' + this.chapter;
        case 'map': return SONGS['map' + this.chapter] ? 'map' + this.chapter : 'map';
        case 'title': case 'shop': case 'campfire': case 'mystery': case 'treasure':
        case 'report': case 'victory': case 'lost':
          return this.roomType;
        default:
          return 'floor' + this.chapter;
      }
    }

    _pressure() { return Math.min(1, Math.max(0, (0.42 - this.timeRatio) / 0.42)); }
    _hurry() {
      return !this.bossMode && (this.roomType === 'combat' || this.roomType === 'elite') && this.timeRatio < 0.17;
    }

    _computeIntensity(song) {
      if (this.intensityOverride != null) return this.intensityOverride;
      if (this.bossMode) return 3;
      let level = ROOM_INTENSITY[this.roomType] ?? song?.baseIntensity ?? 2;
      if ((this.roomType === 'combat' || this.roomType === 'elite') && this._pressure() > 0) level += 1;
      return Math.max(0, Math.min(3, level));
    }

    _isBossSong() { return this.songId === 'boss' || Boolean(this.songId?.startsWith('boss_')); }

    _globalTranspose() {
      if (!this._isBossSong()) return 0;
      return (this.songId === 'boss' ? BOSS_TRANSPOSE[this.chapter] || 0 : 0) + (this.bossPhase === 2 ? 1 : 0);
    }

    _updateMix(t) {
      this.targetId = this._desiredSong();
      const song = this.song || SONGS[this.targetId];
      const I = this._computeIntensity(song);
      this.intensity = I;
      const oil = this.oilRatio;
      const tensionOn = song.tension || this.roomType === 'elite' || this._pressure() > 0.35;
      const levels = {
        bass: LAYER_LEVEL.bass,
        drums: song.drums !== 'none' && I >= 1 ? LAYER_LEVEL.drums : 0,
        arp: I >= 1 || song.ambient ? LAYER_LEVEL.arp : 0,
        lead: I >= 1 ? LAYER_LEVEL.lead * (oil < 0.2 ? 0.45 : 1) : 0,
        echo: I >= 2 ? LAYER_LEVEL.echo : 0,
        lead2: I >= 3 ? LAYER_LEVEL.lead2 : 0,
        pad: song.pad === 'always' || (song.pad === 'calm' && I <= 1) ? LAYER_LEVEL.pad : 0,
        color: song.color ? LAYER_LEVEL.color : 0,
        tension: tensionOn ? LAYER_LEVEL.tension : 0,
        soul: this.buildFlavor ? LAYER_LEVEL.soul : 0,
        oil: oil < OIL_LOW_THRESHOLD ? 1 : 0,
      };
      for (const [name, value] of Object.entries(levels)) this._setLayer(name, value, t);
      // Low oil: the world goes muffled as the lamp dies.
      const cutoff = oil < OIL_LOW_THRESHOLD ? 650 + 3400 * (oil / OIL_LOW_THRESHOLD) : filterCeiling;
      if (this.filterTarget == null || Math.abs(this.filterTarget - cutoff) > 40) {
        this.filterTarget = cutoff;
        rampParam(musicFilter.frequency, cutoff, t, 0.6, true);
      }
    }

    _stepDur() {
      const song = this.song || SONGS[this.targetId] || SONGS.floor1;
      let bpm = song.bpm;
      if (this._hurry()) bpm *= 1.07;
      if (this._isBossSong() && this.bossPhase === 2) bpm *= 1.04;
      return 60 / bpm / 4;
    }

    _beginSong(id) {
      this.songId = id;
      this.song = SONGS[id];
      this.formIdx = 0;
      this.bar = 0;
      this.stepInBar = 0;
      this.restSteps = this.song && SWITCH_DELAY_BEATS[id] ? SWITCH_DELAY_BEATS[id] * 4 : 0;
      this.rng = mulberry32(hashString(id) ^ this.chapter);
    }

    _stepOnce() {
      const t = this.nextNoteTime;
      if (this.targetId && this.targetId !== this.songId && (this.stepInBar % 4 === 0 || this.restSteps > 0)) this._beginSong(this.targetId);
      const stepDur = this._stepDur();
      if (this.song) {
        this._heartbeat(t);
        if (this.restSteps > 0) this.restSteps -= 1;
        else { this._scheduleStep(t, stepDur); this._advance(); }
      }
      this.absStep += 1;
      this.nextNoteTime += stepDur;
    }

    _tick() {
      if (!this.running) return;
      if (this.nextNoteTime < now() - 0.15) this.nextNoteTime = now() + 0.02;
      this._updateMix(now());
      while (this.nextNoteTime < now() + LOOKAHEAD) this._stepOnce();
      this.schedulerId = setTimeout(() => this._tick(), 40);
    }

    // Offline: schedule `seconds` of music in one pass. timeline: [{ at, run(bgm, engine) }]
    renderOffline(seconds, timeline = []) {
      const events = [...timeline].sort((a, b) => a.at - b.at);
      let i = 0;
      this.running = true;
      this.songId = null;
      this.song = null;
      this.nextNoteTime = 0.05;
      while (this.nextNoteTime < seconds) {
        clockOverride = this.nextNoteTime;
        while (i < events.length && events[i].at <= this.nextNoteTime) events[i++].run(this, SoundEngine);
        this._updateMix(this.nextNoteTime);
        this._stepOnce();
      }
      clockOverride = null;
      this.running = false;
    }

    _section() { return this.song.sections[this.song.form[this.formIdx]]; }
    _nextSectionName() {
      const next = this.formIdx + 1 >= this.song.form.length ? this.song.loopFrom : this.formIdx + 1;
      return this.song.form[next];
    }

    _advance() {
      this.stepInBar += 1;
      if (this.stepInBar < this.song.spb) return;
      this.stepInBar = 0;
      this.bar += 1;
      if (this.bar < this._section().bars) return;
      this.bar = 0;
      this.formIdx += 1;
      if (this.formIdx >= this.song.form.length) this.formIdx = this.song.loopFrom;
    }

    _chordInfo(sec, bar, s) {
      const list = sec.chords[bar % sec.bars];
      let idx = 0;
      for (let i = 0; i < list.length; i++) if (list[i].at <= s) idx = i;
      const c = list[idx];
      const end = idx + 1 < list.length ? list[idx + 1].at : this.song.spb;
      return { chord: c, changed: c.at === s, len: end - c.at };
    }

    // Current key + chord as MIDI numbers, for in-key SFX and stingers.
    harmony() {
      if (!this.song) return { tonic: 67, scale: MODES.ionian, chord: [67, 71, 74] };
      const sec = this._section();
      const tonic = this.song.tonic + (sec.transpose || 0) + this._globalTranspose();
      const { chord: c } = this._chordInfo(sec, this.bar, this.stepInBar);
      return { tonic, scale: this.song.scale, chord: c.tones.map(x => tonic + x) };
    }

    getState() {
      return {
        song: this.songId, songName: this.song?.name, section: this.song?.form[this.formIdx], bar: this.bar,
        intensity: this.intensity, room: this.roomType, chapter: this.chapter, boss: this.bossMode, bossTheme: this.bossTheme,
        bossPhase: this.bossPhase, oil: this.oilRatio, hurry: this._hurry(),
      };
    }

    _heartbeat(t) {
      const oil = this.oilRatio;
      if (oil >= OIL_LOW_THRESHOLD) return;
      const urgency = 1 - oil / OIL_LOW_THRESHOLD;
      const every = urgency > 0.55 ? 4 : 8;
      if (this.absStep % every !== 0) return;
      const dest = this._layerGain('oil');
      const lub = (at, g) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(78, at);
        osc.frequency.exponentialRampToValueAtTime(48, at + 0.1);
        const env = ctx.createGain();
        env.gain.setValueAtTime(g, at);
        env.gain.setTargetAtTime(0.0001, at + 0.04, 0.04);
        osc.connect(env).connect(dest);
        osc.start(at);
        osc.stop(at + 0.3);
      };
      lub(t, 0.34 + urgency * 0.2);
      lub(t + 0.14, 0.2 + urgency * 0.12);
    }

    _scheduleStep(t, stepDur) {
      const song = this.song;
      const spb = song.spb;
      const s = this.stepInBar;
      const sec = this._section();
      const I = this.intensity;
      const tonic = song.tonic + (sec.transpose || 0) + this._globalTranspose();
      const { chord: c, changed, len: chordLen } = this._chordInfo(sec, this.bar, s);
      const tt = song.swing && s % 4 === 2 ? t + stepDur * 0.667 * song.swing : t;
      const lastBar = this.bar === sec.bars - 1;
      const L = name => this._layerGain(name);
      const rootAbs = tonic + c.root;

      // -- drums
      if (song.drums !== 'none' && I >= 1 && this._on('drums', t)) {
        const style = this._isBossSong() && this.bossPhase === 2 ? song.phase2Drums || 'blast' : song.drums;
        const pat = DRUMS[style];
        const hit = (line, i) => line && line[i % line.length] === 'x';
        const d = L('drums');
        if (sec.breakdown) {
          if (s % 8 === 0) kick(t, d, 0.75);
          if (lastBar && s >= spb / 2) snare(t, d, 0.12 + (0.55 * (s - spb / 2)) / (spb / 2));
        } else if (I >= 2 && lastBar && s >= spb - 4 && spb === 16) {
          // fill into the next section: tom run with a snare lead-in
          const toms = [260, 220, 175, 140];
          if (s === spb - 4) snare(t, d, 0.6);
          tomHit(t, d, toms[s - (spb - 4)], 0.7);
        } else {
          if (hit(pat.k, s)) kick(t, d, 0.95);
          if (I >= 2 && hit(pat.s, s)) snare(t, d, 0.62);
          if (hit(pat.h, s) && (I >= 3 || s % 2 === 0 || this._hurry())) hat(t, d, s % 4 === 2 ? 0.26 : 0.17);
          else if (this._hurry() && s % 2 === 1) hat(t, d, 0.12);
          if (I >= 2 && hit(pat.o, s)) hat(tt, d, 0.2, true);
          if (I >= 2 && s === 0 && this.bar === 0 && this.formIdx > 0 && spb === 16) crash(t, d, 0.38);
        }
      }

      // -- bass (stepped triangle)
      if (this._on('bass', t)) {
        const r = fold(rootAbs, 40);
        const third = r + (c.tones[1] - c.tones[0]);
        const fifth = r + (c.tones[2] - c.tones[0]);
        let style = song.bass;
        if (I === 0 || sec.breakdown) style = 'drone';
        const b = (m, steps, gain = 0.8, at = tt) => voice(mtof(m), at, steps * stepDur * 0.9, { wave: waves.tri, gain, sustain: 0.92, decay: 0.05, release: 0.03, dest: L('bass') });
        const sparse = I === 1 && !song.ambient;
        switch (style) {
          case 'drone':
            if (changed) b(r, chordLen, 0.7, t);
            else if (spb === 16 && s === 8 && chordLen === 16) b(fifth, 8, 0.45, t);
            break;
          case 'pulse':
            if (s % 2 === 0 && (!sparse || s % 4 === 0)) b(s % 8 === 4 && I >= 2 ? r + 12 : r, 1.7);
            break;
          case 'octave':
            if (s % 2 === 0 && (!sparse || s % 4 === 0)) b((s / 2) % 2 === 1 && !sparse ? r + 12 : r, 1.7);
            break;
          case 'gallop':
            if (sparse ? s % 4 === 0 : [0, 2, 3].includes(s % 4)) b(s >= 12 ? fifth : r, s % 4 === 0 ? 1.8 : 0.9);
            break;
          case 'walk': {
            if (s % 4 !== 0) break;
            const beat = s / 4;
            let m;
            if (beat === 0) m = r;
            else if (beat === 1) m = third;
            else if (beat === 2) m = fifth;
            else {
              const nextBar = this.bar + 1 < sec.bars ? this.bar + 1 : 0;
              const nextSec = this.bar + 1 < sec.bars ? sec : song.sections[this._nextSectionName()];
              const nextTonic = song.tonic + (nextSec.transpose || 0) + this._globalTranspose();
              const nextRoot = fold(nextTonic + nextSec.chords[nextBar][0].root, 40);
              m = nextRoot - 1; // chromatic approach from below
            }
            b(m, 3.6, 0.78);
            break;
          }
          case 'halftime':
            if (s === 0) b(r, 6, 0.85);
            else if (s === 6) b(r, 2, 0.6);
            else if (s === 10) b(fifth - 12 < 33 ? fifth : fifth - 12, 4, 0.7);
            else if (s === 14 && I >= 2) b(r + 12, 2, 0.5);
            break;
          case 'waltz':
            if (s === 0) b(r, 4, 0.75);
            else if (s === 8 && this.bar % 2 === 1) b(fifth, 3, 0.45);
            break;
        }
      }

      // -- pad (long chord tones)
      if (changed && this._on('pad', t)) {
        const tones = c.tones.map(x => fold(tonic + x, 52)).sort((a, b) => a - b);
        tones.forEach(m => voice(mtof(m), t, chordLen * stepDur, { wave: waves.tri, gain: 0.38, attack: 0.25, sustain: 0.85, decay: 0.3, release: 0.4, dest: L('pad') }));
      }

      // -- arpeggio (implied harmony, the NES trick)
      if ((I >= 1 || song.ambient) && this._on('arp', t)) {
        const lo = song.arpLo ?? 57;
        const tones = c.tones.map(x => fold(tonic + x, lo)).sort((a, b) => a - b);
        const a = L('arp');
        const pluck = (m, at, steps, gain, wave = waves.p125, sustain = 0.5) => voice(mtof(m), at, steps * stepDur, { wave, gain, sustain, decay: 0.08, release: 0.05, dest: a });
        switch (song.arp) {
          case 'up16':
            pluck(tones[s % tones.length] + (s >= 8 && I >= 3 ? 12 : 0), t, 0.9, s % 4 === 0 ? 0.7 : 0.5);
            break;
          case 'broken':
            if (s % 2 === 0) pluck(tones[[0, 2, 1, 2][(s / 2) % 4] % tones.length], tt, 1.8, s % 4 === 0 ? 0.7 : 0.55);
            break;
          case 'stab':
            if (s % 4 === 2) tones.forEach((m, i) => pluck(m, tt + i * 0.026, 0.9, 0.55, waves.p25, 0.3));
            break;
          case 'harp': {
            const seq = [...tones, ...tones.map(m => m + 12)];
            const cycle = [...seq, ...seq.slice(1, -1).reverse()];
            pluck(cycle[this.absStep % cycle.length], t, 2.4, 0.55, waves.tri, 0.25);
            break;
          }
          case 'musicbox':
            if (s % 2 === 0 && this.rng() < 0.42) pluck(tones[Math.floor(this.rng() * tones.length)] + 12, t, 3, 0.6, waves.tri, 0.15);
            break;
          case 'waltz':
            if (s === 4 || s === 8) tones.forEach((m, i) => pluck(m, t + i * 0.03, 2.4, 0.42, waves.tri, 0.4));
            break;
        }
      }

      // -- lead, fake echo, and the parallel-thirds second pulse
      if (sec.lead && I >= 1 && this._on('lead', t)) {
        const ev = sec.lead.get(this.bar * spb + s);
        if (ev) {
          const lv = song.lead;
          const m = tonic + ev.semi;
          const dur = ev.len * stepDur * (lv.gate ?? 0.92);
          const soft = I === 1 && !song.ambient;
          const wave = soft ? waves.tri : waves[lv.wave] || waves.p25;
          const gain = lv.gain * (soft ? 0.85 : 1) * (sec.breakdown ? 0.75 : 1);
          voice(mtof(m), tt, dur, { wave, gain, vibrato: ev.len >= 4 ? lv.vib : 0, sustain: 0.72, decay: 0.12, release: 0.06, dest: L('lead') });
          if (I >= 2 && !soft) {
            const delay = (lv.echoSteps ?? 3) * stepDur;
            voice(mtof(m), tt + delay, dur, { wave: waves.p125, gain: gain * 0.42, sustain: 0.6, decay: 0.1, release: 0.06, dest: L('echo') });
          }
          if (I >= 3 && !sec.breakdown && this._on('lead2', t)) {
            const below = tonic + degreeSemi(song.scale, ev.deg - 2, ev.oct) + ev.acc;
            voice(mtof(below), tt, dur, { wave: waves.p50, gain: lv.gain * 0.6, sustain: 0.65, decay: 0.12, release: 0.06, dest: L('lead2') });
          }
        }
      }

      // -- floor colour textures (seeded, so offline == live)
      if (song.color && this._on('color', t)) {
        const col = L('color');
        const r = this.rng();
        const chordTone = c.tones[Math.floor(this.rng() * c.tones.length)] + tonic;
        switch (song.color) {
          case 'drip': // water dripping in old rail tunnels
            if (s % 2 === 0 && r < 0.07) {
              const f = mtof(fold(chordTone, 84));
              voice(f, t, 0.05, { wave: waves.tri, gain: 0.5, sustain: 0.2, decay: 0.03, release: 0.05, pitchDrop: 1.5, dest: col });
              voice(f, t + stepDur * 3, 0.05, { wave: waves.tri, gain: 0.2, sustain: 0.2, decay: 0.03, release: 0.05, pitchDrop: 1.5, dest: col });
            }
            break;
          case 'bell': // crystal glints
            if (s % 2 === 0 && r < 0.12) voice(mtof(fold(chordTone, 84)), t, 0.5, { wave: waves.tri, gain: 0.45, sustain: 0.15, decay: 0.35, release: 0.3, dest: col });
            break;
          case 'ember': // slag crackle
            if (r < 0.12) noiseBurst(0.01 + this.rng() * 0.025, { filterFreq: 2500 + this.rng() * 2000, type: 'bandpass', q: 2, gain: 0.3, hold: 2, dest: col, startAt: t + this.rng() * stepDur });
            break;
          case 'fire': // campfire crackle + slow breathing of the flame
            if (r < 0.2) noiseBurst(0.008 + this.rng() * 0.02, { filterFreq: 1400 + this.rng() * 1600, type: 'bandpass', q: 1.6, gain: 0.22, hold: 2, dest: col, startAt: t + this.rng() * stepDur });
            if (s === 0 && this.bar % 2 === 0) noiseBurst(1.4, { filterFreq: 320, gain: 0.12, hold: 4, attack: 0.5, dest: col, startAt: t });
            break;
          case 'dread': // abyss: low throb, ghost tritones, distant thunder (雷光)
            if (s === 4 && this.bar % 2 === 0) voice(mtof(fold(rootAbs, 28)), t, stepDur * 10, { wave: waves.tri, gain: 0.7, attack: 0.15, sustain: 0.8, release: 0.4, dest: col });
            if (s % 4 === 0 && r < 0.05) ghostTone(mtof(fold(tonic + 6, 72)), 0.5, { gain: 0.16, decay: 0.6, dest: col, startAt: t });
            if (s === 0 && this.bar % 4 === 2) noiseBurst(1.8, { filterFreq: 380, gain: 0.32, hold: 6, attack: 0.25, dest: col, startAt: t });
            break;
          case 'clank': // iron: anvil strike on the last beat of every other bar, inharmonic partial
            if (s === spb - 4 && this.bar % 2 === 1) {
              const f = mtof(fold(rootAbs, 76));
              tone(f, 0.02, { wave: waves.p125, gain: 0.32, decay: 0.3, dest: col, startAt: t, brightness: 6000 });
              tone(f * 2.76, 0.02, { wave: waves.p125, gain: 0.16, decay: 0.2, dest: col, startAt: t, brightness: 6000 });
              noiseBurst(0.035, { filterFreq: 3800, type: 'highpass', gain: 0.3, hold: 1, short: true, dest: col, startAt: t });
            }
            break;
          case 'skitter': // rat claws in the walls + the odd squeak
            if (s % 2 === 1 && r < 0.2) noiseBurst(0.006 + this.rng() * 0.01, { filterFreq: 3500 + this.rng() * 3000, type: 'bandpass', q: 4, gain: 0.24, hold: 1, short: true, dest: col, startAt: t + this.rng() * stepDur });
            if (s === 6 && this.bar % 4 === 3) voice(mtof(fold(chordTone, 96)), t, 0.05, { wave: waves.p125, gain: 0.16, sustain: 0.3, decay: 0.02, release: 0.03, pitchDrop: 0.75, dest: col });
            break;
          case 'toll': // the great bell: deep bong with inharmonic partials every other bar
            if (s === 0 && this.bar % 2 === 0) {
              const root = fold(tonic, 38);
              [[0, 0.42], [12, 0.2], [19, 0.12], [26.5, 0.08]].forEach(([iv, g]) =>
                tone(mtof(root + iv), stepDur * 10, { wave: waves.tri, gain: g, attack: 0.005, decay: stepDur * 9, dest: col, startAt: t }));
            }
            break;
          case 'chime':
            if (s % 4 === 0 && r < 0.3) ghostTone(mtof(fold(chordTone, 79)), 0.4, { gain: 0.15, detuneCents: 7, decay: 0.7, dest: col, startAt: t });
            break;
        }
      }

      // -- tension ostinato: 16th pulse grinding root against the flat 2nd
      if (!sec.breakdown && this._on('tension', t)) {
        const pat = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1];
        const m = fold(rootAbs, 50) + pat[s % 16];
        voice(mtof(m), t, stepDur * 0.55, { wave: waves.p125, gain: 0.5, sustain: 0.5, decay: 0.04, release: 0.03, dest: L('tension') });
      }

      // -- soul-crystal build motif: one ghost note per bar on the last beat
      if (this.buildFlavor && s === spb - 4 && this._on('soul', t)) {
        const motif = SOUL_MOTIFS[this.buildFlavor] || SOUL_MOTIFS.hoard;
        const degree = motif[this.bar % motif.length];
        ghostTone(SOUL_SCALE[degree] * 2, stepDur * 4 * 0.3, { gain: 0.18, decay: stepDur * 4 * 0.2, dest: L('soul'), startAt: t });
      }

      // -- riser into the next section after a breakdown
      if (sec.breakdown && lastBar && s === 0) {
        sweep(mtof(fold(tonic, 48)), mtof(fold(tonic, 48) + 24), stepDur * spb, { wave: waves.p25, gain: 0.07, dest: L('drums'), startAt: t });
      }
    }

    _nextBeatTime() {
      if (!this.running || !this.song) return now() + 0.02;
      const stepsToBeat = (4 - (this.stepInBar % 4)) % 4;
      return Math.max(now() + 0.01, this.nextNoteTime + stepsToBeat * this._stepDur());
    }

    duck(t, dur, depth = 0.4) {
      if (!ctx) return;
      rampParam(duckGain.gain, depth, t, 0.06);
      rampParam(duckGain.gain, 1, t + dur, 0.7);
    }

    // Beat-quantised musical cue in the current key. Returns its length in seconds.
    stinger(name) {
      if (!ctx || !STINGERS[name]) return 0;
      const t = this._nextBeatTime();
      const dur = STINGERS[name](t, this.harmony(), this._stepDur() * 4);
      this.duck(t, dur);
      return dur;
    }
  }

  // Stingers. k = { tonic, scale, chord }, beat = seconds per beat.
  const st = () => stingerGain;
  const STINGERS = {
    // room clear: Picardy major flourish on the current tonic, reads as triumph in any mode
    clear(t, k) {
      const base = fold(k.tonic, 67);
      [0, 4, 7, 12].forEach((iv, i) => voice(mtof(base + iv), t + i * 0.075, 0.07, { wave: waves.p25, gain: 0.42, dest: st() }));
      voice(mtof(base + 12), t + 0.3, 0.55, { wave: waves.p25, gain: 0.42, vibrato: 18, dest: st() });
      voice(mtof(base + 7), t + 0.3, 0.55, { wave: waves.p50, gain: 0.25, dest: st() });
      voice(mtof(fold(k.tonic, 40)), t + 0.3, 0.55, { wave: waves.tri, gain: 0.6, dest: st() });
      return 0.9;
    },
    elite(t, k) {
      const r = fold(k.tonic, 45);
      for (let i = 0; i < 8; i++) voice(mtof(r + (i % 2)), t + i * 0.05, 0.045, { wave: waves.p125, gain: 0.35, dest: st() });
      voice(mtof(r - 12), t, 0.5, { wave: waves.tri, gain: 0.8, dest: st() });
      crash(t, st(), 0.3);
      return 0.55;
    },
    boss(t, k) {
      const r = fold(k.tonic, 38);
      voice(mtof(r), t, 0.9, { wave: waves.tri, gain: 0.9, dest: st() });
      voice(mtof(r + 6), t + 0.25, 0.65, { wave: waves.p50, gain: 0.32, vibrato: 30, dest: st() });
      crash(t, st(), 0.45);
      return 1.1;
    },
    phase(t, k) { // boss phase 2: rising chromatic run + crash
      const r = fold(k.tonic, 57);
      for (let i = 0; i < 6; i++) voice(mtof(r + i), t + i * 0.05, 0.05, { wave: waves.p25, gain: 0.35, dest: st() });
      crash(t + 0.3, st(), 0.42);
      return 0.6;
    },
    treasure(t, k) {
      const base = fold(k.tonic, 62);
      [0, 2, 4, 6, 7, 9, 11, 12, 14, 16].forEach((iv, i) => voice(mtof(base + iv), t + i * 0.04, 0.3, { wave: waves.tri, gain: 0.3, sustain: 0.3, dest: st() }));
      return 0.8;
    },
    descend(t) { // elevator down a floor: chain rattle + falling arpeggio
      for (let i = 0; i < 10; i++) noiseBurst(0.02, { filterFreq: 4200, type: 'bandpass', q: 3, gain: 0.18, hold: 1, short: true, dest: st(), startAt: t + i * 0.09 });
      [12, 7, 3, 0, -5].forEach((iv, i) => voice(mtof(57 + iv), t + i * 0.18, 0.16, { wave: waves.tri, gain: 0.5, dest: st() }));
      return 1.1;
    },
    setComplete(t, k) { // Isaac-style transformation fanfare
      const base = fold(k.tonic, 60);
      [0, 4, 7, 12, 16, 19, 24].forEach((iv, i) => voice(mtof(base + iv), t + i * 0.055, 0.06, { wave: waves.p25, gain: 0.36, dest: st() }));
      [0, 4, 7].forEach(iv => voice(mtof(base + 12 + iv), t + 0.42, 0.7, { wave: waves.p125, gain: 0.26, vibrato: 14, dest: st() }));
      voice(mtof(fold(k.tonic, 40)), t + 0.42, 0.7, { wave: waves.tri, gain: 0.7, dest: st() });
      for (let i = 0; i < 5; i++) voice(mtof(base + 36 + [0, 4, 7, 12, 7][i]), t + 0.5 + i * 0.07, 0.05, { wave: waves.tri, gain: 0.18, dest: st() });
      return 1.3;
    },
    downed(t, k) {
      const base = fold(k.tonic, 60);
      [7, 3, 0].forEach((iv, i) => voice(mtof(base + iv), t + i * 0.16, 0.18, { wave: waves.p50, gain: 0.3, vibrato: 20, dest: st() }));
      voice(mtof(fold(k.tonic, 33)), t + 0.32, 0.5, { wave: waves.tri, gain: 0.7, dest: st() });
      return 0.9;
    },
    revive(t, k) {
      const base = fold(k.tonic, 64);
      [0, 4, 7, 12].forEach((iv, i) => ghostTone(mtof(base + iv), 0.2, { gain: 0.22, decay: 0.35, dest: st(), startAt: t + i * 0.09 }));
      return 0.7;
    },
    runStart(t) { // the crew motif, played as the elevator leaves the surface
      const g = 67;
      const motif = [7, 4, 7, 4, 7, 12];
      motif.forEach((iv, i) => voice(mtof(g + iv), t + i * 0.12, i === 5 ? 0.45 : 0.1, { wave: waves.p25, gain: 0.4, vibrato: i === 5 ? 14 : 0, dest: st() }));
      voice(mtof(43), t + 0.6, 0.45, { wave: waves.tri, gain: 0.7, dest: st() });
      return 1.1;
    },
  };

  const bgm = new Bgm();
  const keyNow = () => (bgm.running && bgm.song ? bgm.harmony() : { tonic: 67, scale: MODES.ionian, chord: [67, 71, 74] });
  let pickCursor = 0;
  let rollCursor = 0;
  let raiseNext = -1;
  let omenLast = -1;
  let debtLast = -1;
  let voteLast = -1;
  let latchCursor = 0;

  // ---- SFX ----
  const sfx = {
    hookCast() { sweep(260, 900, 0.14, { type: 'triangle', gain: 0.18 }); },
    hookReturnEmpty() { sweep(700, 220, 0.18, { type: 'triangle', gain: 0.12 }); },
    // 钻头的钩子钻穿一块岩石：一声短促的碎石沙沙，带一点钻头的嗡
    drillRock() {
      noiseBurst(0.07, { filterFreq: 1800, type: 'bandpass', gain: 0.2, short: true });
      sweep(240, 160, 0.06, { type: 'square', gain: 0.07 });
    },

    // Pitched to the chord that is playing right now, so pickups always harmonise.
    catchMineral(rarity = 'common') {
      const k = keyNow();
      const tones = k.chord.map(m => fold(m, 72)).sort((a, b) => a - b);
      const t0 = now();
      if (rarity === 'mythic') {
        [...tones, tones[0] + 12, tones[1] + 12].forEach((m, i) => tone(mtof(m), 0.1, { wave: waves.p25, gain: 0.22, startAt: t0 + i * 0.06 }));
        noiseBurst(0.14, { filterFreq: 6000, type: 'highpass', gain: 0.05, hold: 1, short: true, startAt: t0 + 0.28 });
        bgm.duck(t0, 0.45, 0.6);
      } else if (rarity === 'rare') {
        tone(mtof(tones[0]), 0.12, { wave: waves.tri, gain: 0.24, startAt: t0 });
        tone(mtof(tones[2]), 0.14, { wave: waves.tri, gain: 0.22, startAt: t0 + 0.035 });
      } else {
        pickCursor = (pickCursor + 1) % tones.length;
        tone(mtof(tones[pickCursor]), 0.08, { wave: waves.tri, gain: 0.22 });
      }
    },

    hitMonster() {
      noiseBurst(0.08, { filterFreq: 900, gain: 0.3 });
      tone(120, 0.05, { type: 'square', gain: 0.2, decay: 0.04 });
    },
    monsterDeath() {
      sweep(500, 60, 0.25, { type: 'sawtooth', gain: 0.22 });
      noiseBurst(0.15, { filterFreq: 2500, gain: 0.15 });
    },
    bossHit() {
      noiseBurst(0.12, { filterFreq: 500, gain: 0.35 });
      tone(70, 0.15, { type: 'sawtooth', gain: 0.25, decay: 0.1 });
    },

    // Combo climbs the current scale instead of a fixed pentatonic.
    coinGain(n = 1) {
      const k = keyNow();
      const step = Math.min(n, 10);
      const m = fold(k.tonic, 67) + degreeSemi(k.scale, step);
      tone(mtof(m), 0.09, { wave: waves.p25, gain: 0.18 + Math.min(n, 6) * 0.012 });
    },
    comboStep(n) { sfx.coinGain(n); },
    comboBreak() { sweep(300, 120, 0.15, { type: 'sine', gain: 0.1 }); },

    // Item pickups (Isaac-style jingle per rarity), in key.
    equipPick(rarity = 'common') {
      const k = keyNow();
      const base = fold(k.tonic, 67);
      const t0 = now();
      if (rarity === 'mythic') {
        [0, 4, 7, 12, 16].forEach((iv, i) => tone(mtof(base + iv), 0.14, { wave: waves.p25, gain: 0.24, startAt: t0 + i * 0.06 }));
        tone(mtof(base + 24), 0.5, { wave: waves.tri, gain: 0.2, decay: 0.5, startAt: t0 + 0.32 });
        bgm.duck(t0, 0.8, 0.5);
      } else if (rarity === 'rare') {
        [0, 7, 12].forEach((iv, i) => tone(mtof(base + iv), 0.16, { wave: waves.tri, gain: 0.22, startAt: t0 + i * 0.05 }));
      } else {
        tone(mtof(base + degreeSemi(k.scale, 3)), 0.15, { wave: waves.tri, gain: 0.2 });
      }
    },

    soulPickup(tier = 'common') {
      const t0 = now();
      if (tier === 'rare') [0, 2, 4].forEach((step, i) => ghostTone(SOUL_SCALE[step], 0.18, { gain: 0.22, startAt: t0 + i * 0.09 }));
      else ghostTone(SOUL_SCALE[1], 0.16, { gain: 0.18 });
    },
    soulBind() { ghostTone(SOUL_SCALE[0] / 2, 0.5, { gain: 0.16, detuneCents: 5, decay: 0.6 }); },
    soulSacrifice() {
      const t0 = now();
      sweep(SOUL_SCALE[0], SOUL_SCALE[5] * 2, 0.22, { type: 'sawtooth', gain: 0.2, startAt: t0 });
      ghostTone(SOUL_SCALE[6] * 2, 0.15, { gain: 0.26, startAt: t0 + 0.2 });
    },
    soulRevive() {
      const t0 = now();
      [0, 2, 4].forEach((step, i) => ghostTone(SOUL_SCALE[step] * 1.5, 0.22, { gain: 0.2, startAt: t0 + i * 0.1, decay: 0.4 }));
    },
    soulTithe() { ghostTone(SOUL_SCALE[3], 0.3, { gain: 0.14, detuneCents: 14, decay: 0.5 }); },

    oilLowPulse(ratio = 0.2) { tone(420 - ratio * 150, 0.06, { type: 'square', gain: 0.18 }); },
    timerTick(secondsLeft = 5) {
      if (secondsLeft > 10) return;
      const urgency = 1 - secondsLeft / 10;
      tone(180 + urgency * 220, 0.05, { type: 'sine', gain: 0.12 + urgency * 0.1 });
    },

    levelClear() {
      const t0 = now();
      const k = keyNow();
      STINGERS.clear(t0, k);
      bgm.duck(t0, 1.0, 0.3);
    },
    gameOver() {
      const t0 = now();
      const k = keyNow();
      const base = fold(k.tonic, 64);
      [7, 6, 3, 2, 0].forEach((iv, i) => tone(mtof(base + iv), 0.22, { wave: waves.p50, gain: 0.2, decay: 0.15, startAt: t0 + i * 0.2 }));
      sweep(mtof(base - 12), mtof(base - 36), 1.2, { wave: waves.tri, gain: 0.3, startAt: t0 + 0.9 });
      bgm.duck(t0, 2.2, 0.15);
    },
    bossEnter() {
      const t0 = now();
      tone(60, 0.5, { type: 'sawtooth', gain: 0.3, startAt: t0 });
      noiseBurst(0.6, { filterFreq: 300, gain: 0.2, startAt: t0 });
      tone(110, 0.4, { type: 'square', gain: 0.2, startAt: t0 + 0.15 });
    },
    uiSelect() { tone(700, 0.05, { type: 'square', gain: 0.12 }); },

    // ---- new in v3 ----
    // Enemy wind-up telegraph: tritone tremolo rising — the "interrupt me now" cue.
    enemyWindup(level = 1) {
      const t0 = now();
      const k = keyNow();
      const base = fold(k.tonic, 64);
      const n = level > 1 ? 10 : 7;
      for (let i = 0; i < n; i++) tone(mtof(base + (i % 2 ? 6 : 0) + i * 0.6), 0.03, { wave: waves.p125, gain: 0.14 + i * 0.012, decay: 0.02, startAt: t0 + i * 0.04 });
    },
    // Successful interrupt: metallic clank + a bright in-key ping (parry feel).
    interrupt() {
      const t0 = now();
      const k = keyNow();
      noiseBurst(0.06, { filterFreq: 3200, type: 'bandpass', q: 4, gain: 0.35, hold: 1, short: true, startAt: t0 });
      tone(mtof(fold(k.tonic, 84)), 0.12, { wave: waves.p25, gain: 0.22, decay: 0.15, startAt: t0 + 0.01 });
      tone(mtof(fold(k.tonic, 84) + 7), 0.16, { wave: waves.p125, gain: 0.16, decay: 0.2, startAt: t0 + 0.05 });
      tone(90, 0.06, { wave: waves.tri, gain: 0.3, startAt: t0 });
    },
    shieldGain() {
      const t0 = now();
      tone(1318.5, 0.06, { wave: waves.tri, gain: 0.16, startAt: t0 });
      tone(1975.5, 0.12, { wave: waves.tri, gain: 0.14, decay: 0.2, startAt: t0 + 0.05 });
    },
    shieldBlock() {
      const t0 = now();
      tone(2349.3, 0.05, { wave: waves.p125, gain: 0.14, decay: 0.12, startAt: t0 });
      noiseBurst(0.04, { filterFreq: 5000, type: 'highpass', gain: 0.12, hold: 1, short: true, startAt: t0 });
    },
    shieldBreak() {
      const t0 = now();
      noiseBurst(0.25, { filterFreq: 4500, type: 'highpass', gain: 0.22, hold: 1, startAt: t0 });
      sweep(1800, 500, 0.25, { wave: waves.p125, gain: 0.12, startAt: t0 });
    },
    tntBoom() {
      const t0 = now();
      noiseBurst(0.55, { filterFreq: 900, gain: 0.5, hold: 4, startAt: t0 });
      sweep(110, 30, 0.45, { wave: waves.tri, gain: 0.55, startAt: t0 });
      kick(t0, sfxGain, 0.9);
    },
    chainZap(targets = 2) {
      const t0 = now();
      const n = Math.min(8, 3 + targets * 2);
      for (let i = 0; i < n; i++) {
        const f = 700 + ((i * 7919) % 13) * 110;
        tone(f, 0.02, { wave: waves.p125, gain: 0.12, decay: 0.01, startAt: t0 + i * 0.022 });
      }
      noiseBurst(0.06 + n * 0.02, { filterFreq: 3000, type: 'bandpass', q: 1.5, gain: 0.12, hold: 1, short: true, startAt: t0 });
    },
    crit() {
      const t0 = now();
      const k = keyNow();
      tone(mtof(fold(k.tonic, 88)), 0.05, { wave: waves.p25, gain: 0.2, decay: 0.06, startAt: t0 });
      noiseBurst(0.05, { filterFreq: 2500, gain: 0.3, hold: 1, startAt: t0 });
      sweep(240, 70, 0.12, { wave: waves.tri, gain: 0.35, startAt: t0 });
    },
    // Set progress n = 1, 2 (of 3): climbing chord tones; 3 fires the transformation fanfare.
    setProgress(n = 1) {
      if (n >= 3) { sfx.setComplete(); return; }
      const k = keyNow();
      const base = fold(k.tonic, 67);
      const t0 = now();
      [0, 4, 7].slice(0, n + 1).forEach((iv, i) => tone(mtof(base + iv), 0.1, { wave: waves.p25, gain: 0.18, startAt: t0 + i * 0.07 }));
    },
    setComplete() {
      if (bgm.running) bgm.stinger('setComplete');
      else STINGERS.setComplete(now(), keyNow());
    },
    uiHover() { tone(1200, 0.015, { wave: waves.p125, gain: 0.06, decay: 0.02 }); },
    uiConfirm() {
      const t0 = now();
      tone(784, 0.04, { wave: waves.p25, gain: 0.12, startAt: t0 });
      tone(1046.5, 0.07, { wave: waves.p25, gain: 0.12, startAt: t0 + 0.05 });
    },
    uiBack() {
      const t0 = now();
      tone(784, 0.04, { wave: waves.p25, gain: 0.1, startAt: t0 });
      tone(587.3, 0.06, { wave: waves.p25, gain: 0.1, startAt: t0 + 0.05 });
    },
    uiDeny() {
      const t0 = now();
      tone(146.8, 0.06, { wave: waves.p50, gain: 0.14, startAt: t0 });
      tone(138.6, 0.08, { wave: waves.p50, gain: 0.14, startAt: t0 + 0.08 });
    },
    elevatorDescend() {
      if (bgm.running) bgm.stinger('descend');
      else STINGERS.descend(now(), keyNow());
    },
    downed() {
      if (bgm.running) bgm.stinger('downed');
      else STINGERS.downed(now(), keyNow());
    },
    revive() {
      if (bgm.running) bgm.stinger('revive');
      else STINGERS.revive(now(), keyNow());
    },
    skillReady() {
      const k = keyNow();
      tone(mtof(fold(k.tonic, 79)), 0.08, { wave: waves.tri, gain: 0.14, decay: 0.15 });
    },
    skillCast() {
      const t0 = now();
      noiseBurst(0.16, { filterFreq: 1800, type: 'bandpass', q: 1.2, gain: 0.16, hold: 1, attack: 0.06, startAt: t0 });
      sweep(330, 990, 0.16, { wave: waves.p125, gain: 0.12, startAt: t0 });
    },
    oilRefill() {
      const t0 = now();
      [0, 3, 7, 10, 12].forEach((iv, i) => tone(mtof(60 + iv), 0.04, { wave: waves.tri, gain: 0.14, startAt: t0 + i * 0.05 }));
    },
    purchase() {
      const t0 = now();
      tone(1975.5, 0.04, { wave: waves.p25, gain: 0.14, startAt: t0 });
      tone(2637, 0.12, { wave: waves.p25, gain: 0.14, decay: 0.2, startAt: t0 + 0.06 });
    },
    reroll() {
      const t0 = now();
      for (let i = 0; i < 5; i++) tone(600 + i * 90, 0.02, { wave: waves.p125, gain: 0.08, startAt: t0 + i * 0.035 });
    },
    rewardReveal(rarity = 'common') {
      const t0 = now();
      noiseBurst(0.09, { filterFreq: 2400, type: 'bandpass', gain: 0.1, hold: 1, attack: 0.03, startAt: t0 });
      const k = keyNow();
      const top = { common: 0, rare: 7, mythic: 12 }[rarity] ?? 0;
      tone(mtof(fold(k.tonic, 72) + top), 0.08, { wave: waves.tri, gain: 0.14, startAt: t0 + 0.08 });
    },
    bagOpen() {
      const t0 = now();
      noiseBurst(0.05, { filterFreq: 1500, gain: 0.2, hold: 2, startAt: t0 });
      sweep(400, 1200, 0.1, { wave: waves.tri, gain: 0.16, startAt: t0 + 0.03 });
    },
    hurryUp() {
      const t0 = now();
      for (let i = 0; i < 3; i++) tone(988, 0.06, { wave: waves.p50, gain: 0.14, startAt: t0 + i * 0.12 });
    },

    // ---- Build v4 (equipment rack, gamble gear, field junk and critters, 引魂, 信贷), 2026-11-24 ----
    // gearRoll(kind): ore energy spent to reroll one rack slot. A short dice shake, then
    // 'active' = a card flicked off and a new one snapped in (bright pulse), 'passive' = a
    // trinket clanking onto the rack (triangle). Each roll lands on the next chord tone so
    // rerolling three times in a row climbs instead of repeating.
    gearRoll(kind = 'passive') {
      const t0 = now();
      const k = keyNow();
      const top = fold(k.chord[rollCursor++ % k.chord.length], 72);
      rattle(t0, 4, { gap: 0.03, freq: 3000, gain: 0.07, accel: 1.15 });
      if (kind === 'active') {
        noiseBurst(0.07, { filterFreq: 5200, type: 'highpass', gain: 0.09, hold: 1, attack: 0.02, startAt: t0 + 0.13 });
        tone(mtof(top - 5), 0.05, { wave: waves.p25, gain: 0.12, startAt: t0 + 0.16 });
        tone(mtof(top), 0.1, { wave: waves.p25, gain: 0.13, decay: 0.12, startAt: t0 + 0.21 });
      } else {
        clank(t0 + 0.14, 1250, 0.08, 0.25);
        tone(mtof(top - 12), 0.06, { wave: waves.tri, gain: 0.2, startAt: t0 + 0.15 });
        tone(mtof(top), 0.09, { wave: waves.tri, gain: 0.16, decay: 0.14, startAt: t0 + 0.2 });
      }
    },
    // gearGamble('roll' | 'best'): a die rattling across a plank and slowing to a stop. The
    // plain roll lands on a neutral tonic (it may be good or bad); 'best' (the top face of the
    // gamble table) adds a jackpot run and a coin sparkle over a short music duck.
    gearGamble(kind = 'roll') {
      const t0 = now();
      const k = keyNow();
      const land = rattle(t0, 7, { gap: 0.035, freq: 1900, gain: 0.11, accel: 1.22 });
      tomHit(land, sfxGain, 210, 0.07);
      if (kind === 'best') {
        const base = fold(k.tonic, 72);
        [0, 4, 7, 12, 16, 19, 24].forEach((iv, i) => tone(mtof(base + iv), 0.06, { wave: waves.p25, gain: 0.16, startAt: land + 0.05 + i * 0.045 }));
        [0, 7, 4, 12, 7, 16].forEach((iv, i) => tone(mtof(base + 24 + iv), 0.03, { wave: waves.p125, gain: 0.09, decay: 0.12, startAt: land + 0.4 + i * 0.05 }));
        bgm.duck(land, 0.7, 0.5);
      } else {
        tone(mtof(fold(k.tonic, 67)), 0.08, { wave: waves.tri, gain: 0.16, startAt: land + 0.03 });
      }
    },
    // catchFieldItem(id): the hook grabbed junk or a critter instead of ore. Each has its own
    // material and all of them sit under catchMineral on purpose: they are worth 1-6 gold.
    catchFieldItem(id) { (Object.hasOwn(FIELD_SFX, id) ? FIELD_SFX[id] : FIELD_SFX.rock)(now()); },
    // soulRaise(kind): 炉心 引魂 lifts a servant out of junk or a critter: a rising ghost
    // glide into the soul scale, then the servant's own body sound. Raises in the same frame
    // (an 引魂潮 card) are staggered 70ms apart and capped at five, never one loud chord.
    soulRaise(kind = 'skeleton') {
      const t0 = now();
      const t = Math.max(t0, raiseNext);
      if (t - t0 > 0.29) return;
      raiseNext = t + 0.07;
      sweep(SOUL_SCALE[0] / 2, SOUL_SCALE[4], 0.26, { type: 'triangle', gain: 0.12, startAt: t });
      noiseBurst(0.22, { filterFreq: 900, type: 'bandpass', q: 1.4, gain: 0.06, hold: 1, attack: 0.12, startAt: t });
      (Object.hasOwn(RAISE_SFX, kind) ? RAISE_SFX[kind] : RAISE_SFX.skeleton)(t + 0.18);
    },
    // gearDebt('borrow' | 'repay' | 'clear'): a quill scratch and the ledger stamp. Borrowing
    // (shop credit, interest, debt gear) sinks a fifth to a tritone; repaying drops coins and
    // steps up; paying it off to 0 resolves to the major third. 120ms throttle: interest and a
    // debt card can land in the same frame.
    gearDebt(kind = 'borrow') {
      const t0 = now();
      if (t0 >= debtLast && t0 - debtLast < 0.12) return;
      debtLast = t0;
      const base = fold(keyNow().tonic, 60);
      if (kind === 'borrow') {
        noiseBurst(0.05, { filterFreq: 3800, type: 'bandpass', q: 2.5, gain: 0.09, hold: 1, attack: 0.015, startAt: t0 });
        noiseBurst(0.07, { filterFreq: 3200, type: 'bandpass', q: 2.5, gain: 0.08, hold: 1, attack: 0.02, startAt: t0 + 0.07 });
        tomHit(t0 + 0.16, sfxGain, 150, 0.085);
        noiseBurst(0.05, { filterFreq: 700, gain: 0.14, hold: 2, startAt: t0 + 0.16 });
        tone(mtof(base + 7), 0.08, { wave: waves.p50, gain: 0.1, startAt: t0 + 0.2 });
        tone(mtof(base + 6), 0.16, { wave: waves.p50, gain: 0.1, decay: 0.16, startAt: t0 + 0.3 });
      } else {
        [31, 28, 24].forEach((iv, i) => tone(mtof(base + iv), 0.03, { wave: waves.p25, gain: 0.1, decay: 0.08, startAt: t0 + i * 0.05 }));
        tomHit(t0 + 0.17, sfxGain, 190, 0.07);
        noiseBurst(0.04, { filterFreq: 1100, gain: 0.12, hold: 2, startAt: t0 + 0.17 });
        const steps = kind === 'clear' ? [0, 4, 7, 12] : [0, 4];
        steps.forEach((iv, i) => tone(mtof(base + 12 + iv), 0.07, { wave: waves.tri, gain: 0.16, decay: i === steps.length - 1 ? 0.22 : 0.06, startAt: t0 + 0.22 + i * 0.07 }));
      }
    },

    // ---- Team route vote + "?" rooms (miner-route-vote.js / miner-events-v1.js), 2026-11-25 ----
    // routeVote(kind, n): the map-screen tug-of-war.
    //   'cast'   hook thrown at a fork (light whoosh)        'latch' hook bites the fork (clink in key)
    //   'heave'  咬牙拉, n = 1..3 (rope creak + grunt thud, each heave a step higher)
    //   'extend' close call, +5 s (two bell strikes + ratchet)
    //   'win'    the crew sets off (mine cart rolling into the tonic); n = 'unanimous' adds a cheer chord
    // cast/latch are frequent (4 players switching forks) and rate-limited to one per 60 ms.
    routeVote(kind = 'latch', n = 1) {
      const t0 = now();
      const k = keyNow();
      const base = fold(k.tonic, 60);
      if (kind === 'cast' || kind === 'latch') {
        if (t0 >= voteLast && t0 - voteLast < 0.06) return;
        voteLast = t0;
      }
      if (kind === 'cast') {
        sweep(320, 1100, 0.12, { type: 'triangle', gain: 0.1, startAt: t0 });
        noiseBurst(0.1, { filterFreq: 2400, type: 'bandpass', q: 1.2, gain: 0.05, hold: 1, attack: 0.03, startAt: t0 });
      } else if (kind === 'latch') {
        const top = fold(k.chord[latchCursor++ % k.chord.length], 72);
        clank(t0, 1900, 0.07, 0.16);
        tone(mtof(top), 0.06, { wave: waves.p25, gain: 0.11, decay: 0.1, startAt: t0 + 0.02 });
      } else if (kind === 'heave') {
        const step = Math.max(1, Math.min(3, Number(n) || 1));
        noiseBurst(0.22, { filterFreq: 500 + step * 160, type: 'bandpass', q: 5, gain: 0.08, hold: 1, attack: 0.08, startAt: t0 });
        thud(t0 + 0.12, 80 + step * 10, 0.13, 0.3);
        const from = base + [0, 2, 4][step - 1];
        tone(mtof(from), 0.06, { wave: waves.p50, gain: 0.11, startAt: t0 + 0.14 });
        tone(mtof(from + 7), 0.1, { wave: waves.p50, gain: 0.12, decay: 0.14, startAt: t0 + 0.21 });
      } else if (kind === 'extend') {
        bell(mtof(base + 24), t0, { gain: 0.11, tail: 0.6 });
        bell(mtof(base + 31), t0 + 0.16, { gain: 0.1, tail: 0.7 });
        rattle(t0 + 0.4, 5, { gap: 0.05, freq: 3000, gain: 0.06, accel: 0.9 });
      } else if (kind === 'win') {
        const land = rattle(t0, 9, { gap: 0.07, freq: 1500, gain: 0.08, accel: 0.86 });
        tomHit(t0, sfxGain, 70, 0.12);
        const steps = n === 'unanimous' ? [0, 4, 7, 12, 16] : [0, 4, 7, 12];
        steps.forEach((iv, i) => tone(mtof(base + 12 + iv), 0.07, { wave: waves.p25, gain: 0.13,
          decay: i === steps.length - 1 ? 0.3 : 0.06, startAt: land + i * 0.06 }));
        bgm.duck(land, 0.5, 0.4);
      }
    },
    // eventRoom(kind): the "?" node and text events.
    //   'reveal:<type>'  a "?" flips over: whole-tone shimmer, then the answer
    //                    (event = suspended question, growth/shop/reliquary = bright, elite = low warning)
    //   'pick'           someone locked an option (wood-and-chalk tick)
    //   'coopWin' / 'coopFail'  合力 option succeeded / not enough hands
    eventRoom(kind = 'pick') {
      const t0 = now();
      const k = keyNow();
      const base = fold(k.tonic, 64);
      const [what, detail] = String(kind).split(':');
      if (what === 'reveal') {
        [0, 2, 4, 6, 8].forEach((iv, i) => tone(mtof(base + 12 + iv), 0.04, { wave: waves.p125, gain: 0.07, decay: 0.1, startAt: t0 + i * 0.045 }));
        noiseBurst(0.25, { filterFreq: 6500, type: 'highpass', gain: 0.03, hold: 1, attack: 0.15, startAt: t0 });
        const at = t0 + 0.3;
        if (detail === 'elite') {
          tone(mtof(base - 12), 0.18, { wave: waves.tri, gain: 0.22, decay: 0.3, startAt: at });
          tone(mtof(base - 6), 0.2, { wave: waves.p50, gain: 0.09, decay: 0.3, startAt: at + 0.08 });
        } else if (detail === 'event' || !detail) {
          tone(mtof(base + 7), 0.08, { wave: waves.tri, gain: 0.16, startAt: at });
          tone(mtof(base + 5), 0.08, { wave: waves.tri, gain: 0.14, startAt: at + 0.11 });
          tone(mtof(base + 14), 0.22, { wave: waves.tri, gain: 0.15, decay: 0.35, startAt: at + 0.22 });
        } else {
          [0, 4, 7, 12].forEach((iv, i) => tone(mtof(base + iv), 0.06, { wave: waves.p25, gain: 0.13, decay: i === 3 ? 0.25 : 0.05, startAt: at + i * 0.055 }));
        }
      } else if (what === 'pick') {
        tone(880, 0.015, { type: 'sine', gain: 0.12, decay: 0.05, startAt: t0 });
        noiseBurst(0.04, { filterFreq: 1800, type: 'bandpass', q: 4, gain: 0.1, hold: 1, short: true, startAt: t0 });
      } else if (what === 'coopWin') {
        thud(t0, 85, 0.14, 0.3);
        [0, 4, 7].forEach(iv => tone(mtof(base + iv), 0.2, { wave: waves.p25, gain: 0.09, decay: 0.35, startAt: t0 + 0.12 }));
        tone(mtof(base + 12), 0.25, { wave: waves.tri, gain: 0.14, decay: 0.4, startAt: t0 + 0.24 });
      } else if (what === 'coopFail') {
        sweep(mtof(base + 7), mtof(base - 2), 0.35, { type: 'triangle', gain: 0.13, startAt: t0 });
        tone(mtof(base - 9), 0.12, { wave: waves.p50, gain: 0.08, decay: 0.2, startAt: t0 + 0.3 });
      }
    },

    // cardOmen(kind): curse / blessing cards (miner-build-v3.js), 2026-12-10.
    //   'curse'  a curse card is drawn (low tritone pulse + dry rattle)
    //   'bless'  a blessing fires on draw and slips to the discard (bright two-note sparkle)
    //   'wash'   a curse carried for 3 fights is washed into its blessing (falling minor → rising major + bell)
    // curse / bless can fire several times in one refill, rate-limited to one per 90 ms.
    cardOmen(kind = 'bless') {
      const t0 = now();
      if (kind !== 'wash') {
        if (t0 >= omenLast && t0 - omenLast < 0.09) return;
        omenLast = t0;
      }
      const base = fold(keyNow().tonic, 60);
      if (kind === 'curse') {
        tone(mtof(base - 12), 0.14, { wave: waves.p50, gain: 0.12, decay: 0.2, startAt: t0 });
        tone(mtof(base - 6), 0.16, { wave: waves.p25, gain: 0.08, decay: 0.24, startAt: t0 + 0.06 });
        noiseBurst(0.08, { filterFreq: 900, type: 'bandpass', q: 3, gain: 0.07, hold: 1, startAt: t0 + 0.02 });
      } else if (kind === 'bless') {
        tone(mtof(base + 19), 0.05, { wave: waves.p125, gain: 0.09, decay: 0.1, startAt: t0 });
        tone(mtof(base + 26), 0.08, { wave: waves.tri, gain: 0.12, decay: 0.22, startAt: t0 + 0.05 });
        noiseBurst(0.12, { filterFreq: 7000, type: 'highpass', gain: 0.025, hold: 1, attack: 0.04, startAt: t0 });
      } else {
        [7, 3, 0].forEach((iv, i) => tone(mtof(base + iv), 0.06, { wave: waves.p50, gain: 0.08, decay: 0.06, startAt: t0 + i * 0.07 }));
        const at = t0 + 0.26;
        [0, 4, 7, 12].forEach((iv, i) => tone(mtof(base + 12 + iv), 0.07, { wave: waves.p25, gain: 0.12, decay: i === 3 ? 0.3 : 0.06, startAt: at + i * 0.06 }));
        bell(mtof(base + 31), at + 0.26, { gain: 0.09, tail: 0.8 });
      }
    },

    // ---- World v4 (spawn mouths / map mechanisms / monster attacks / bosses), 2026-11-23 ----
    // One entry point so the game wires one line per event loop:
    //   playSound('world', player|null, spec)
    // spec = a World v4 event type ('boing', 'doorSlam', 'telegraph' …), optionally ':detail'
    // ('boing:2' = 2nd bounce, 'atk:bolt', 'bossSignature:lights_out', 'spawn:champion').
    // Unknown specs are silent and return false. Each spec is rate-limited (WORLD_GAP) so a rat
    // swarm biting at once is one bite, not twenty. `at` is only for offline rendering/tests.
    world(spec, at) {
      if (!ctx || typeof spec !== 'string') return false;
      const cut = spec.indexOf(':');
      const type = cut < 0 ? spec : spec.slice(0, cut);
      const detail = cut < 0 ? undefined : spec.slice(cut + 1);
      const fn = Object.hasOwn(WORLD_SFX, type) ? WORLD_SFX[type] : null;
      if (!fn) return false;
      const t = at ?? now();
      const key = type === 'atk' || type === 'bossAttack' || type === 'bossSignature' ? spec : type;
      const last = worldLast.get(key);
      if (last != null && t >= last && t - last < (WORLD_GAP[type] ?? 0.07)) return false;
      worldLast.set(key, t);
      fn(t, detail);
      return true;
    },
  };

  // ---- World v4 sound set ----
  const worldLast = new Map();
  const WORLD_GAP = { convoyBite: 0.25, convoyStuck: 0.2, spawn: 0.09, atk: 0.06, hurt: 0.12, boing: 0.05, telegraph: 0.3, geyserBubble: 0.5, barrelFuse: 0.15, champion: 0.3 };
  const keyAt = lo => fold(keyNow().tonic, lo);
  // Triangle with a decaying pitch LFO: the pinball spring, the mimic's laugh, the moth's sip.
  function wobble(freq, t, dur, { rate = 16, depth = 0.2, gain = 0.25, wave = waves.tri, rise = 1, dest = sfxGain } = {}) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.setValueAtTime(freq, t);
    if (rise !== 1) osc.frequency.exponentialRampToValueAtTime(freq * rise, t + dur);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(freq * depth, t);
    lfoGain.gain.exponentialRampToValueAtTime(freq * depth * 0.05 + 0.01, t + dur);
    lfo.connect(lfoGain).connect(osc.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  }
  // Struck-bar partial ratios with a long tail: the alarm bell.
  function bell(freq, t, { gain = 0.2, tail = 1.4 } = {}) {
    [[1, 1], [2.0, 0.5], [2.76, 0.42], [5.4, 0.22], [8.93, 0.1]].forEach(([r, a]) =>
      tone(freq * r, 0.02, { type: 'sine', gain: gain * a, attack: 0.002, decay: tail / Math.sqrt(r), startAt: t }));
    noiseBurst(0.03, { filterFreq: 3500, type: 'bandpass', q: 2, gain: gain * 0.8, hold: 1, short: true, startAt: t });
  }
  // Chain links / gravel: n short metallic ticks; returns when the last one lands.
  function rattle(t, n, { gap = 0.045, freq = 4200, gain = 0.14, accel = 1 } = {}) {
    let at = t;
    let g = gap;
    for (let i = 0; i < n; i++) {
      noiseBurst(0.018, { filterFreq: freq + (i % 3) * 400, type: 'bandpass', q: 3, gain, hold: 1, short: true, startAt: at });
      at += g;
      g *= accel;
    }
    return at;
  }
  function thud(t, freq = 90, gain = 0.5, dust = 0.3) {
    tomHit(t, sfxGain, freq, gain * 0.6);
    noiseBurst(0.22, { filterFreq: 420, gain: gain * dust * 0.9, hold: 4, startAt: t });
  }
  function clank(t, freq = 1650, gain = 0.12, tail = 0.35) {
    tone(freq, 0.02, { wave: waves.p125, gain, decay: tail, startAt: t, brightness: 6000 });
    tone(freq * 1.49, 0.02, { wave: waves.p125, gain: gain * 0.6, decay: tail * 0.7, startAt: t, brightness: 6000 });
    noiseBurst(0.035, { filterFreq: 3800, type: 'highpass', gain: gain * 1.3, hold: 1, short: true, startAt: t });
  }
  function boom(t, size = 1) {
    noiseBurst(0.5 * size, { filterFreq: 900, gain: 0.22 * size, hold: 4, startAt: t });
    sweep(110, 30, 0.42 * size, { wave: waves.tri, gain: 0.22 * size, startAt: t });
    kick(t, sfxGain, 0.3 * size);
  }

  // Build v4 field junk and critters (MinerBuildV4.CRITTERS ids), for sfx.catchFieldItem.
  const FIELD_SFX = {
    skull(t) { // hollow knock, then the jaw clacks twice
      tone(520, 0.03, { type: 'sine', gain: 0.2, decay: 0.09, startAt: t });
      noiseBurst(0.04, { filterFreq: 900, type: 'bandpass', q: 6, gain: 0.24, hold: 1, short: true, startAt: t });
      rattle(t + 0.09, 2, { gap: 0.05, freq: 2600, gain: 0.12 });
    },
    bones(t) {
      tone(300, 0.03, { type: 'sine', gain: 0.14, decay: 0.06, startAt: t });
      rattle(t, 6, { gap: 0.028, freq: 2200, gain: 0.12, accel: 1.18 });
    },
    rock(t) {
      thud(t, 120, 0.12, 0.6);
      rattle(t + 0.04, 3, { gap: 0.04, freq: 1500, gain: 0.07 });
    },
    pick(t) { // rusty: lower and shorter than a clean clank
      clank(t, 980, 0.1, 0.22);
      tone(140, 0.04, { type: 'square', gain: 0.07, decay: 0.05, startAt: t });
    },
    lantern(t) { // tin rattle and a glass tink in key
      rattle(t, 2, { gap: 0.04, freq: 3600, gain: 0.08 });
      const f = mtof(keyAt(88));
      tone(f, 0.02, { type: 'sine', gain: 0.12, decay: 0.35, startAt: t + 0.05 });
      tone(f * 2.76, 0.02, { type: 'sine', gain: 0.04, decay: 0.2, startAt: t + 0.05 });
    },
    mole(t) { // dirt puff and an indignant double squeak
      noiseBurst(0.08, { filterFreq: 500, gain: 0.1, hold: 3, startAt: t });
      sweep(780, 1250, 0.06, { wave: waves.p25, gain: 0.1, startAt: t });
      sweep(900, 1500, 0.07, { wave: waves.p25, gain: 0.1, startAt: t + 0.09 });
    },
    gemMole(t) { // the same mole, then the diamond in its mouth glints
      FIELD_SFX.mole(t);
      const top = keyAt(84);
      tone(mtof(top), 0.05, { wave: waves.tri, gain: 0.12, startAt: t + 0.19 });
      tone(mtof(top + 7), 0.08, { wave: waves.tri, gain: 0.1, decay: 0.18, startAt: t + 0.23 });
    },
    crab(t) { // two claw snaps, then a sideways scuttle
      for (const dt of [0, 0.07]) {
        noiseBurst(0.012, { filterFreq: 5200, type: 'highpass', gain: 0.2, hold: 1, short: true, startAt: t + dt });
        tone(1900, 0.012, { wave: waves.p125, gain: 0.08, decay: 0.03, startAt: t + dt });
      }
      rattle(t + 0.16, 4, { gap: 0.025, freq: 3200, gain: 0.05 });
    },
    glowbug(t) { wobble(mtof(keyAt(84)), t, 0.22, { rate: 22, depth: 0.04, gain: 0.1, rise: 1.05 }); },
    beetle(t) { // shell click and a short wing buzz
      noiseBurst(0.015, { filterFreq: 2400, type: 'bandpass', q: 4, gain: 0.14, hold: 1, short: true, startAt: t });
      wobble(220, t + 0.02, 0.14, { rate: 60, depth: 0.08, gain: 0.1, wave: waves.p25, rise: 0.9 });
    },
  };
  // Build v4 soul servants (MinerBuildV4.SUMMONS kinds), the tail of sfx.soulRaise.
  const RAISE_SFX = {
    skeleton(t) { // bones snapping together faster and faster, then a hollow low ghost
      rattle(t, 5, { gap: 0.05, freq: 2300, gain: 0.1, accel: 0.75 });
      ghostTone(SOUL_SCALE[0], 0.22, { gain: 0.16, decay: 0.3, startAt: t + 0.15 });
    },
    wisp(t) { // airy fifth that floats up
      noiseBurst(0.18, { filterFreq: 5000, type: 'highpass', gain: 0.04, hold: 1, attack: 0.06, startAt: t });
      ghostTone(SOUL_SCALE[4] * 2, 0.18, { gain: 0.14, decay: 0.35, startAt: t });
      ghostTone(SOUL_SCALE[6] * 2 * 1.5, 0.16, { gain: 0.1, decay: 0.35, startAt: t + 0.08 });
    },
    digger(t) { // dirt crunch and a low ghost squeak
      noiseBurst(0.12, { filterFreq: 450, gain: 0.14, hold: 4, startAt: t });
      sweep(SOUL_SCALE[2] * 2, SOUL_SCALE[4] * 2, 0.08, { wave: waves.p25, gain: 0.08, startAt: t + 0.08 });
      ghostTone(SOUL_SCALE[2], 0.16, { gain: 0.12, decay: 0.25, startAt: t + 0.1 });
    },
    crab(t) { // armored: a claw clack on the downbeat, then a low guard tone
      clank(t, 1500, 0.08, 0.18);
      ghostTone(SOUL_SCALE[0] / 2, 0.26, { gain: 0.2, detuneCents: 5, decay: 0.35, startAt: t + 0.04 });
    },
  };

  // Monster attack resolve sounds (the wind-up keeps the existing enemyWindup cue).
  const ATTACK_SFX = {
    bite(t) {
      noiseBurst(0.05, { filterFreq: 1100, gain: 0.22, hold: 2, startAt: t });
      sweep(270, 80, 0.07, { wave: waves.tri, gain: 0.3, startAt: t });
    },
    dash(t) {
      noiseBurst(0.26, { filterFreq: 480, gain: 0.25, hold: 4, attack: 0.03, startAt: t });
      sweep(80, 170, 0.25, { wave: waves.tri, gain: 0.3, startAt: t });
    },
    swoop(t) {
      noiseBurst(0.18, { filterFreq: 1800, type: 'bandpass', q: 1, gain: 0.18, hold: 1, attack: 0.07, startAt: t });
      sweep(900, 480, 0.2, { wave: waves.p125, gain: 0.06, startAt: t });
    },
    bolt(t) {
      noiseBurst(0.02, { filterFreq: 4000, type: 'highpass', gain: 0.18, hold: 1, short: true, startAt: t });
      sweep(520, 170, 0.09, { wave: waves.p50, gain: 0.15, startAt: t, brightness: 2200 });
    },
    glob(t) {
      noiseBurst(0.08, { filterFreq: 700, gain: 0.2, hold: 3, startAt: t });
      sweep(620, 240, 0.09, { type: 'sine', gain: 0.15, startAt: t });
    },
    fireline(t) {
      noiseBurst(0.48, { filterFreq: 900, type: 'bandpass', q: 0.7, gain: 0.26, hold: 2, attack: 0.05, startAt: t });
      for (let i = 0; i < 4; i++) noiseBurst(0.012, { filterFreq: 3000, type: 'bandpass', q: 2, gain: 0.12, hold: 1, short: true, startAt: t + 0.08 + i * 0.09 });
    },
    slam(t) {
      kick(t, sfxGain, 0.3);
      noiseBurst(0.36, { filterFreq: 300, gain: 0.18, hold: 5, startAt: t });
      sweep(62, 30, 0.3, { wave: waves.tri, gain: 0.2, startAt: t });
    },
    explode(t) { boom(t, 0.85); },
    zap(t) {
      for (let i = 0; i < 7; i++) tone(700 + ((i * 7919) % 13) * 110, 0.02, { wave: waves.p125, gain: 0.11, decay: 0.01, startAt: t + i * 0.022 });
      noiseBurst(0.18, { filterFreq: 3000, type: 'bandpass', q: 1.5, gain: 0.11, hold: 1, short: true, startAt: t });
    },
    drain(t) { wobble(720, t, 0.36, { rate: 6, depth: 0.06, gain: 0.16, rise: 0.55 }); },
    lob(t) {
      sweep(260, 620, 0.12, { wave: waves.tri, gain: 0.22, startAt: t });
      noiseBurst(0.1, { filterFreq: 600, gain: 0.12, hold: 3, startAt: t });
    },
    volley(t) { for (let i = 0; i < 3; i++) ATTACK_SFX.bolt(t + i * 0.08); },
    column(t) {
      noiseBurst(0.6, { filterFreq: 420, gain: 0.16, hold: 5, attack: 0.25, startAt: t });
      sweep(60, 140, 0.6, { wave: waves.tri, gain: 0.2, startAt: t });
      kick(t + 0.6, sfxGain, 0.3);
    },
    tether(t) {
      wobble(110, t, 0.55, { rate: 22, depth: 0.05, gain: 0.12, wave: waves.p125 });
      tone(mtof(keyAt(76) + 6), 0.3, { wave: waves.p125, gain: 0.05, attack: 0.1, decay: 0.3, startAt: t });
    },
  };

  const WORLD_SFX = {
    // -- spawn mouths / director --
    telegraph(t) { // mouth glows 1.5s before a squad: rumble + rising tritone alarm
      noiseBurst(1.1, { filterFreq: 240, gain: 0.24, hold: 6, attack: 0.35, startAt: t });
      const b = keyAt(52);
      [0, 6, 12].forEach((iv, i) => tone(mtof(b + iv), 0.08, { wave: waves.p125, gain: 0.12 + i * 0.04, decay: 0.08, startAt: t + i * 0.42 }));
    },
    spawn(t, d) {
      for (let i = 0; i < 4; i++) noiseBurst(0.03, { filterFreq: 1300 + i * 350, type: 'bandpass', q: 2, gain: 0.06, hold: 2, startAt: t + i * 0.033 });
      tomHit(t, sfxGain, 150, 0.06);
      if (d === 'champion' || d === 'elite') WORLD_SFX.champion(t + 0.06);
    },
    champion(t) { // Isaac-style champion shimmer
      const b = keyAt(76);
      [0, 7, 12, 19, 24].forEach((iv, i) => tone(mtof(b + iv), 0.03, { wave: waves.p125, gain: 0.08, decay: 0.08, startAt: t + i * 0.03 }));
      tone(mtof(keyAt(40)), 0.2, { wave: waves.tri, gain: 0.3, startAt: t });
    },
    waveStart(t) { // war drum + low horn fifth
      tomHit(t, sfxGain, 110, 0.3);
      tomHit(t + 0.16, sfxGain, 82, 0.35);
      const r = keyAt(45);
      tone(mtof(r), 0.22, { wave: waves.p50, gain: 0.13, attack: 0.03, decay: 0.18, startAt: t + 0.05, brightness: 1500 });
      tone(mtof(r + 7), 0.34, { wave: waves.p50, gain: 0.13, attack: 0.03, decay: 0.3, startAt: t + 0.3, brightness: 1500 });
    },
    mouthUnsealed(t) {
      noiseBurst(0.5, { filterFreq: 520, gain: 0.16, hold: 5, attack: 0.15, startAt: t });
      sweep(70, 130, 0.5, { wave: waves.tri, gain: 0.2, startAt: t });
      thud(t + 0.5, 80, 0.45);
    },
    plug(t) { // big ore jammed into a mouth: heavy thunk + cork pop
      thud(t, 120, 0.55, 0.4);
      sweep(380, 1300, 0.07, { wave: waves.tri, gain: 0.2, startAt: t + 0.05 });
      rattle(t + 0.08, 4, { freq: 1600, gain: 0.08, gap: 0.05 });
    },
    unplug(t) {
      sweep(1200, 320, 0.09, { wave: waves.tri, gain: 0.18, startAt: t });
      rattle(t + 0.04, 5, { freq: 1500, gain: 0.09, gap: 0.04 });
    },
    // -- map mechanisms --
    boing(t, d) { // pinball bumper; detail = bounce count 1..3, pitch climbs with the damage bonus
      const n = Math.max(1, Math.min(3, Number(d) || 1));
      const f = 170 * Math.pow(1.26, n - 1);
      wobble(f, t, 0.38, { rate: 17, depth: 0.22, gain: 0.3, rise: 1.6 });
      tone(f * 6, 0.02, { wave: waves.p125, gain: 0.07, decay: 0.12, startAt: t });
      if (n >= 3) tone(mtof(keyAt(84)), 0.06, { wave: waves.p25, gain: 0.12, decay: 0.15, startAt: t + 0.04 });
    },
    doorOpen(t) { // lever: clack, chain, grind up, final clunk + a "for good" major third
      noiseBurst(0.03, { filterFreq: 2600, type: 'bandpass', q: 3, gain: 0.25, hold: 1, short: true, startAt: t });
      tone(320, 0.03, { wave: waves.p50, gain: 0.15, startAt: t });
      const end = rattle(t + 0.06, 8, { gap: 0.05, gain: 0.12 });
      sweep(70, 150, 0.55, { wave: waves.tri, gain: 0.28, startAt: t + 0.06 });
      noiseBurst(0.5, { filterFreq: 600, gain: 0.12, hold: 5, attack: 0.1, startAt: t + 0.06 });
      clank(end, 900, 0.12, 0.25);
      const b = keyAt(72);
      tone(mtof(b), 0.06, { wave: waves.tri, gain: 0.14, startAt: end + 0.04 });
      tone(mtof(b + 4), 0.14, { wave: waves.tri, gain: 0.14, decay: 0.2, startAt: end + 0.12 });
    },
    doorWarn(t) { // portcullis chain snapped: 0.4s accelerating rattle before the slam
      noiseBurst(0.05, { filterFreq: 5000, type: 'highpass', gain: 0.24, hold: 1, short: true, startAt: t });
      sweep(2200, 700, 0.12, { wave: waves.p125, gain: 0.12, startAt: t });
      rattle(t + 0.05, 6, { gap: 0.06, accel: 0.8, gain: 0.13 });
    },
    doorSlam(t) {
      noiseBurst(0.42, { filterFreq: 700, gain: 0.18, hold: 4, startAt: t });
      sweep(95, 34, 0.32, { wave: waves.tri, gain: 0.2, startAt: t });
      kick(t, sfxGain, 0.22);
      clank(t + 0.01, 1650, 0.1, 0.55);
    },
    barrelFuse(t) { // hiss + accelerating crackle
      noiseBurst(0.6, { filterFreq: 4800, type: 'highpass', gain: 0.09, hold: 1, attack: 0.03, startAt: t });
      let at = t + 0.05;
      for (let i = 0; i < 5; i++) { noiseBurst(0.012, { filterFreq: 2600, type: 'bandpass', q: 2, gain: 0.12, hold: 1, short: true, startAt: at }); at += 0.12 - i * 0.015; }
    },
    explode(t) { boom(t, 1); },
    grab(t, d) { // hooked a barrel or chest: heavy clunk onto the hook
      clank(t, d === 'chest' ? 1250 : 820, 0.08, 0.22);
      thud(t, 140, 0.1, 0.2);
    },
    boulderDrop(t) { // rope snaps, short whistle, impact + gravel
      noiseBurst(0.04, { filterFreq: 4500, type: 'highpass', gain: 0.22, hold: 1, short: true, startAt: t });
      sweep(1500, 380, 0.3, { type: 'triangle', gain: 0.1, startAt: t + 0.03 });
      thud(t + 0.32, 65, 0.65, 0.5);
      rattle(t + 0.36, 5, { freq: 1200, gain: 0.09, gap: 0.05 });
    },
    caveinWarn(t) {
      noiseBurst(0.9, { filterFreq: 300, gain: 0.22, hold: 6, attack: 0.3, startAt: t });
      rattle(t + 0.1, 9, { freq: 1500, gain: 0.08, gap: 0.09 });
    },
    cavein(t) {
      boom(t, 0.8);
      rattle(t + 0.05, 10, { freq: 1100, gain: 0.12, gap: 0.04 });
    },
    cartTip(t) { // cart flips: metal clatter + three ore clinks
      clank(t, 1100, 0.12, 0.3);
      clank(t + 0.07, 700, 0.1, 0.3);
      thud(t + 0.1, 110, 0.4);
      const b = keyAt(84);
      [0, 7, 4].forEach((iv, i) => tone(mtof(b + iv), 0.04, { wave: waves.tri, gain: 0.12, decay: 0.12, startAt: t + 0.18 + i * 0.07 }));
    },
    cartBoost(t) { // rail screech + rumble
      noiseBurst(0.35, { filterFreq: 3000, type: 'bandpass', q: 4, gain: 0.12, hold: 1, attack: 0.02, startAt: t });
      sweep(2300, 3100, 0.3, { wave: waves.p125, gain: 0.06, startAt: t });
      sweep(90, 180, 0.3, { wave: waves.tri, gain: 0.25, startAt: t });
    },
    // 护送房的运金车（2026-12-08）
    convoyPush(t) { // a shove: short rumble and a rail squeal
      sweep(80, 150, 0.22, { wave: waves.tri, gain: 0.22, startAt: t });
      noiseBurst(0.18, { filterFreq: 2600, type: 'bandpass', q: 5, gain: 0.07, hold: 1, attack: 0.01, startAt: t + 0.02 });
    },
    convoyStuck(t) { // shoved against a raider: dull clank, the cart does not budge
      clank(t, 520, 0.08, 0.25);
      thud(t + 0.04, 90, 0.3);
    },
    convoyBite(t) { // a raider pockets a few coins
      const b = keyAt(88);
      [0, -5].forEach((iv, i) => tone(mtof(b + iv), 0.03, { wave: waves.tri, gain: 0.09, decay: 0.08, startAt: t + i * 0.06 }));
    },
    convoyArrived(t) { // the cart reaches the exit: bell plus a coin run
      bell(mtof(keyAt(72)), t, { gain: 0.2, tail: 1.2 });
      const b = keyAt(79);
      [0, 4, 7, 12].forEach((iv, i) => tone(mtof(b + iv), 0.05, { wave: waves.tri, gain: 0.12, decay: 0.14, startAt: t + 0.12 + i * 0.07 }));
    },
    bellRing(t) { bell(mtof(keyAt(67)), t, { gain: 0.22, tail: 1.5 }); },
    bellDull(t) { // still on cooldown
      tone(210, 0.03, { wave: waves.tri, gain: 0.25, decay: 0.08, startAt: t });
      noiseBurst(0.05, { filterFreq: 900, gain: 0.14, hold: 2, startAt: t });
    },
    mimic(t) { // prank: the chest bites the hook twice, then laughs at you
      for (const at of [t, t + 0.13]) {
        noiseBurst(0.05, { filterFreq: 1000, gain: 0.25, hold: 2, startAt: at });
        sweep(300, 85, 0.08, { wave: waves.tri, gain: 0.35, startAt: at });
      }
      [0, -1, 0, -2, -5].forEach((iv, i) => wobble(mtof(keyAt(74) + iv), t + 0.32 + i * 0.09, 0.08, { rate: 28, depth: 0.04, gain: 0.12, wave: waves.p25 }));
    },
    chestSpill(t) { // lid creak + in-key coin shower
      sweep(170, 250, 0.22, { wave: waves.p50, gain: 0.09, startAt: t, brightness: 900 });
      const b = keyAt(79);
      const pent = [0, 2, 4, 7, 9];
      for (let i = 0; i < 8; i++) tone(mtof(b + pent[(i * 3) % 5] + (i > 4 ? 12 : 0)), 0.03, { wave: waves.tri, gain: 0.16, decay: 0.1, startAt: t + 0.18 + i * 0.035 });
    },
    geyserBubble(t) {
      [0, 0.17, 0.29, 0.46, 0.58, 0.72, 0.8, 0.9].forEach((dt, i) =>
        sweep(170 + (i * 37) % 90, 420 + (i * 53) % 160, 0.045, { type: 'sine', gain: 0.15, startAt: t + dt }));
    },
    geyserErupt(t) {
      tomHit(t, sfxGain, 62, 0.3);
      noiseBurst(0.85, { filterFreq: 1300, type: 'bandpass', q: 0.8, gain: 0.24, hold: 1, attack: 0.04, startAt: t });
      sweep(220, 900, 0.5, { wave: waves.p125, gain: 0.05, startAt: t });
    },
    geyserEnd(t) { noiseBurst(0.4, { filterFreq: 3200, type: 'highpass', gain: 0.07, hold: 1, startAt: t }); },
    melt(t) { // ore (or a thief's loot) sinks into lava
      noiseBurst(0.38, { filterFreq: 3800, type: 'highpass', gain: 0.13, hold: 1, attack: 0.01, startAt: t });
      sweep(520, 150, 0.3, { type: 'sine', gain: 0.1, startAt: t });
    },
    warp(t) { // wormhole: crossing sweeps + sparkle
      sweep(260, 1250, 0.28, { wave: waves.p125, gain: 0.08, startAt: t });
      sweep(1250, 260, 0.28, { wave: waves.p125, gain: 0.08, startAt: t });
      wobble(mtof(keyAt(88)), t + 0.2, 0.18, { rate: 30, depth: 0.03, gain: 0.08 });
    },
    lampLit(t) {
      noiseBurst(0.22, { filterFreq: 650, gain: 0.22, hold: 2, attack: 0.04, startAt: t });
      const b = keyAt(72);
      [0, 4, 7].forEach((iv, i) => tone(mtof(b + iv), 0.08, { wave: waves.tri, gain: 0.15, decay: 0.25, startAt: t + 0.1 + i * 0.05 }));
    },
    lightsBack(t) {
      const b = keyAt(67);
      [0, 4, 7, 12, 16].forEach((iv, i) => tone(mtof(b + iv), 0.05, { wave: waves.tri, gain: 0.17, decay: 0.12, startAt: t + i * 0.05 }));
    },
    valve(t) { // boss 2 pressure valve: clank + steam + lava sinks
      clank(t, 600, 0.12, 0.2);
      noiseBurst(0.7, { filterFreq: 2400, type: 'highpass', gain: 0.22, hold: 1, attack: 0.02, startAt: t + 0.04 });
      sweep(160, 70, 0.5, { wave: waves.tri, gain: 0.25, startAt: t + 0.05 });
    },
    // -- monsters --
    atk(t, kind) { (ATTACK_SFX[kind] ?? ATTACK_SFX.bite)(t); },
    hurt(t) { // a miner takes damage
      noiseBurst(0.07, { filterFreq: 1600, gain: 0.3, hold: 2, startAt: t });
      sweep(320, 110, 0.11, { wave: waves.p50, gain: 0.16, startAt: t, brightness: 1800 });
    },
    webbed(t) { wobble(380, t, 0.32, { rate: 9, depth: 0.12, gain: 0.18, wave: waves.p25, rise: 0.62 }); },
    stunned(t) { // prank: cartoon birdies over a charger that ran into a wall
      [2200, 2700, 2200, 2700].forEach((f, i) => sweep(f, f * 1.18, 0.05, { type: 'triangle', gain: 0.14, startAt: t + i * 0.11 }));
    },
    steal(t) { // a thief swipes an ore: whoosh + cheeky three notes
      noiseBurst(0.1, { filterFreq: 1900, type: 'bandpass', gain: 0.18, hold: 1, attack: 0.03, startAt: t });
      const b = keyAt(79);
      [0, 4, 7].forEach((iv, i) => tone(mtof(b + iv), 0.03, { wave: waves.p25, gain: 0.14, decay: 0.05, startAt: t + 0.06 + i * 0.045 }));
    },
    // -- 精英变体 --
    burrowDown(t) { // 打洞：钻进土里
      noiseBurst(0.3, { filterFreq: 520, gain: 0.2, hold: 3, attack: 0.02, startAt: t });
      sweep(240, 90, 0.25, { wave: waves.tri, gain: 0.16, startAt: t });
    },
    burrowUp(t) { // 冒出来：土块崩开
      thud(t, 110, 0.35, 0.25);
      noiseBurst(0.22, { filterFreq: 900, gain: 0.18, hold: 2, attack: 0.01, startAt: t + 0.02 });
    },
    blink(t) { // 闪身：短促的电弧
      sweep(1800, 600, 0.08, { wave: waves.p125, gain: 0.1, startAt: t });
      noiseBurst(0.06, { filterFreq: 3200, type: 'highpass', gain: 0.12, hold: 1, short: true, startAt: t + 0.02 });
    },
    mend(t) { // 回炉：低沉的炉火呼一声
      noiseBurst(0.35, { filterFreq: 420, gain: 0.16, hold: 2, attack: 0.08, startAt: t });
      const b = keyAt(55);
      [0, 7].forEach((iv, i) => tone(mtof(b + iv), 0.12, { wave: waves.tri, gain: 0.12, decay: 0.2, startAt: t + 0.05 + i * 0.08 }));
    },
    plateCrack(t) { clank(t, 980, 0.06, 0.16); sweep(2200, 900, 0.05, { wave: waves.p25, gain: 0.08, startAt: t }); },
    // -- bosses --
    bossSignature(t, id) {
      if (id === 'seal_plates') { // 封井铁骸 raises its plates
        [0, 0.12, 0.24].forEach((dt, i) => { clank(t + dt, 520 - i * 60, 0.13, 0.3); thud(t + dt, 90, 0.35, 0.2); });
      } else if (id === 'backflow') { // 倒灌炉心: lava surges a band
        noiseBurst(1.0, { filterFreq: 380, gain: 0.26, hold: 6, attack: 0.3, startAt: t });
        WORLD_SFX.geyserBubble(t + 0.1);
        sweep(55, 82, 0.9, { wave: waves.tri, gain: 0.35, startAt: t });
      } else if (id === 'lights_out') { // 空灯之王: everything powers down, then a click and a drone
        sweep(900, 60, 0.6, { wave: waves.p125, gain: 0.12, startAt: t });
        noiseBurst(0.03, { filterFreq: 2400, type: 'bandpass', q: 3, gain: 0.2, hold: 1, short: true, startAt: t + 0.62 });
        tone(mtof(keyAt(40) + 6), 0.6, { wave: waves.tri, gain: 0.3, attack: 0.1, decay: 0.4, startAt: t + 0.62 });
      } else if (id === 'rat_dens') { // 掘洞鼠后 digs: scratchy dirt bursts + a squeak
        for (let i = 0; i < 5; i++) noiseBurst(0.06, { filterFreq: 900 + i * 180, type: 'bandpass', q: 2, gain: 0.14, hold: 2, startAt: t + i * 0.07 });
        thud(t + 0.38, 110, 0.3, 0.18);
        sweep(1500, 2300, 0.08, { wave: waves.p25, gain: 0.1, startAt: t + 0.42 });
      } else if (id === 'slag_armor') { // 渣甲巨像 regrows a slab: sizzle + grinding plate
        noiseBurst(0.5, { filterFreq: 3200, type: 'highpass', gain: 0.14, hold: 2, attack: 0.05, startAt: t });
        sweep(90, 150, 0.4, { wave: waves.p50, gain: 0.18, startAt: t + 0.1, brightness: 900 });
        clank(t + 0.48, 420, 0.1, 0.24);
      } else if (id === 'toll') { // 鸣雷古钟 winds up: rising hum + crackle
        sweep(70, 210, 1.4, { wave: waves.tri, gain: 0.3, startAt: t });
        wobble(mtof(keyAt(64)), t + 0.2, 1.2, { rate: 7, depth: 0.04, gain: 0.08 });
        for (let i = 0; i < 4; i++) noiseBurst(0.03, { filterFreq: 4200, type: 'highpass', gain: 0.12, hold: 1, short: true, startAt: t + 0.3 + i * 0.25 });
      } else {
        tone(55, 0.5, { wave: waves.tri, gain: 0.4, startAt: t });
        noiseBurst(0.5, { filterFreq: 300, gain: 0.2, startAt: t });
      }
    },
    denCollapse(t) { // 鼠窝塌了: dirt fall + thump + squeal
      noiseBurst(0.4, { filterFreq: 600, gain: 0.24, hold: 4, attack: 0.02, startAt: t });
      thud(t + 0.05, 80, 0.4, 0.3);
      sweep(2400, 1200, 0.12, { wave: waves.p25, gain: 0.1, startAt: t + 0.12 });
    },
    armorCrack(t) { clank(t, 760, 0.08, 0.2); noiseBurst(0.05, { filterFreq: 2600, type: 'highpass', gain: 0.14, hold: 1, short: true, startAt: t }); },
    armorBreak(t) { // a slab falls off: crack + heavy clatter
      clank(t, 540, 0.14, 0.32);
      thud(t + 0.06, 70, 0.4, 0.3);
      clank(t + 0.16, 380, 0.1, 0.2);
    },
    bossToll(t) { // the great bell: deep bong with inharmonic partials
      const r = keyAt(33);
      [[0, 0.5], [12, 0.24], [19, 0.14], [26.5, 0.1]].forEach(([iv, g]) =>
        tone(mtof(r + iv), 1.6, { wave: waves.tri, gain: g, attack: 0.005, decay: 1.4, startAt: t }));
      noiseBurst(0.12, { filterFreq: 900, gain: 0.25, hold: 1, startAt: t });
    },
    tollCancel(t) { // a chime answers and the big bell chokes
      const b = keyAt(79);
      [0, 7, 12].forEach((iv, i) => tone(mtof(b + iv), 0.25, { wave: waves.tri, gain: 0.14, decay: 0.4, startAt: t + i * 0.04 }));
      sweep(180, 60, 0.4, { wave: waves.tri, gain: 0.25, startAt: t + 0.1 });
    },
    bossAttack(t, kind) { (ATTACK_SFX[kind] ?? ATTACK_SFX.slam)(t); },
    bossAdds(t) { WORLD_SFX.telegraph(t); tomHit(t + 0.9, sfxGain, 70, 0.35); },
    bossDoor(t, d) { // furnace door: '1' opening, '0' closing
      const opening = d !== '0';
      noiseBurst(0.35, { filterFreq: 500, gain: 0.2, hold: 5, attack: 0.05, startAt: t });
      sweep(opening ? 70 : 140, opening ? 140 : 70, 0.35, { wave: waves.tri, gain: 0.25, startAt: t });
      clank(t + 0.34, 980, 0.12, 0.3);
    },
    bossPhase(t) {
      if (bgm.running) bgm.stinger('phase');
      else STINGERS.phase(t, keyNow());
    },
    tetherCut(t) {
      sweep(1900, 220, 0.18, { wave: waves.p125, gain: 0.13, startAt: t });
      noiseBurst(0.04, { filterFreq: 5000, type: 'highpass', gain: 0.2, hold: 1, short: true, startAt: t });
      tone(mtof(keyAt(84)), 0.08, { wave: waves.p25, gain: 0.13, decay: 0.2, startAt: t + 0.05 });
    },
  };
  // miner-world-game.js asks for the 'bossPhase' stinger; it is the existing phase-2 cue.
  STINGERS.bossPhase = STINGERS.phase;

  // ---- soul-vendor stall drone (unchanged contract from v2) ----
  class ShopTheme {
    constructor() { this.running = false; this.layers = {}; this.chimeTimer = null; }
    _layerGain(name, startVal = 0) {
      if (!this.layers[name]) {
        const g = ctx.createGain();
        g.gain.value = startVal;
        g.connect(bgmGain);
        this.layers[name] = g;
      }
      return this.layers[name];
    }
    start() {
      if (this.running) return;
      this.running = true;
      const drone = this._layerGain('drone');
      rampParam(drone.gain, 0.22, now(), 2.5);
      [SOUL_SCALE[0] / 2, (SOUL_SCALE[0] / 2) * Math.pow(2, 7 / 12)].forEach((f, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.detune.value = i === 0 ? -6 : 6;
        osc.connect(drone);
        osc.start();
        this.layers[`droneOsc${i}`] = osc;
      });
      this._scheduleChime();
    }
    stop() {
      this.running = false;
      clearTimeout(this.chimeTimer);
      Object.entries(this.layers).forEach(([key, node]) => {
        if (key.startsWith('droneOsc')) { node.stop(now() + 0.6); return; }
        rampParam(node.gain, 0, now(), 1.2);
      });
      this.layers = {};
    }
    _scheduleChime() {
      if (!this.running) return;
      const step = Math.floor(Math.random() * SOUL_SCALE.length);
      ghostTone(SOUL_SCALE[step] * 2, 0.5, { gain: 0.1, detuneCents: 7, decay: 0.9, dest: this._layerGain('chime') });
      this.chimeTimer = setTimeout(() => this._scheduleChime(), 1400 + Math.random() * 1800);
    }
  }
  const shop = new ShopTheme();

  return {
    init, setMuted, setVolumes, sfx, bgm, shop,
    songs: Object.fromEntries(Object.entries(SONGS).map(([id, s]) => [id, { name: s.name, bpm: s.bpm, mode: s.mode, spb: s.spb, form: s.form, sections: Object.fromEntries(Object.entries(s.sections).map(([n, x]) => [n, x.bars])) }])),
    get context() { return ctx; },
  };
})();

export { SoundEngine };
