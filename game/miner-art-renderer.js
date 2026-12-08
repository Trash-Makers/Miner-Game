// 角色立绘、头像、站台小人、过场小人：默认用像素美术 v2，某张图加载失败就换回 miner-final-art-v1 里
// 同名同尺寸的旧图。四个角色的这 4 种图一开场就预读：失败的记下来，之后拼地址直接给旧图；
// 已经画在页面上的 <img> 和内联样式（background-image / --idle / --walk）当场换掉。
(() => {
  const V2 = 'miner-pixel-v2/characters/', V1 = 'miner-final-art-v1/characters/';
  const failed = new Set();
  function swap(file) {
    const from = V2 + file, to = V1 + file;
    for (const img of document.querySelectorAll('img[src]')) {
      const src = img.getAttribute('src');
      if (src.includes(from)) img.setAttribute('src', src.replace(from, to));
    }
    for (const node of document.querySelectorAll('[style]')) {
      const style = node.getAttribute('style');
      if (style.includes(from)) node.setAttribute('style', style.replaceAll(from, to));
    }
  }
  function fail(file) {
    if (failed.has(file)) return;
    failed.add(file);
    swap(file);
  }
  for (const id of ['ledger', 'hammer', 'scout', 'keeper', 'drill']) {
    for (const pose of ['portrait', 'avatar', 'idle', 'walk']) {
      const file = `${id}/${pose}.png`;
      const probe = new Image();
      probe.onerror = () => fail(file);
      probe.src = V2 + file;
    }
  }
  // 预读之外的 <img>（比如别的动作图）出错时也换；error 不冒泡，所以在捕获阶段听。
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const src = img.getAttribute('src') || '';
    const at = src.indexOf(V2);
    if (at >= 0) fail(src.slice(at + V2.length));
  }, true);
  globalThis.MinerCharacterArt = {
    url: (id, pose) => (failed.has(`${id}/${pose}.png`) ? V1 : V2) + `${id}/${pose}.png`,
    failed,
  };
})();

(() => {
  const root = new URL('./miner-art/', document.currentScript.src);
  // 像素美术 v2：四名矿工、怪物、机关、出怪口、杂物、弹道。加载失败就退回旧图集。
  const root2 = new URL('./miner-pixel-v2/', document.currentScript.src);
  async function loadAtlases(manifest, base) {
    return Object.fromEntries(await Promise.all(Object.entries(manifest.atlases).map(async ([key, file]) => {
      const image = new Image();
      image.src = new URL(file, base).href;
      await image.decode();
      return [key, image];
    })));
  }
  async function loadV2() {
    try {
      const response = await fetch(new URL('manifest.json', root2));
      if (!response.ok) return null;
      const manifest = await response.json();
      return { manifest, atlases: await loadAtlases(manifest, root2) };
    } catch (error) {
      console.warn('Pixel art v2 could not load, using v1:', error);
      return null;
    }
  }
  const ready = (async () => {
    const [response, v2] = await Promise.all([fetch(new URL('manifest.json', root)), loadV2()]);
    if (!response.ok) throw new Error('Miner atlas manifest unavailable');
    const manifest = await response.json();
    const atlases = await loadAtlases(manifest, root);
    if (v2) {
      Object.assign(atlases, v2.atlases);
      const { atlases: _skip, version, note, scale, ...parts } = v2.manifest;
      Object.assign(manifest, parts);
      manifest.pixelV2 = true;
    }

    function sprite(ctx, entry, x, y, width = entry.rect[2], height = entry.rect[3]) {
      ctx.drawImage(atlases[entry.atlas], ...entry.rect, Math.round(x), Math.round(y), width, height);
    }

    function frame(clip, elapsed, reduced) {
      if (reduced) return clip.frames[clip.loop ? 0 : clip.frames.length - 1];
      const total = clip.frameMs.reduce((sum, ms) => sum + ms, 0);
      let time = clip.loop ? elapsed % total : Math.min(elapsed, total - 1);
      for (const [i, ms] of clip.frameMs.entries()) {
        if (time < ms) return clip.frames[i];
        time -= ms;
      }
      return clip.frames.at(-1);
    }

    function actor(ctx, character, state, elapsed, reduced, x, y, scale = 1, mirror = false) {
      const clip = manifest.miners[character][state];
      const [ax, ay] = clip.anchor;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      if (mirror) ctx.scale(-1, 1);
      sprite(ctx, frame(clip, elapsed, reduced), -ax * scale, -ay * scale, 48 * scale, 48 * scale);
      ctx.restore();
    }

    function launcher(ctx, state, elapsed, reduced, muzzle) {
      const clip = manifest.launcher[state];
      const [ax, ay] = clip.origin;
      const scale = (muzzle - 6) / (clip.muzzle[0] - ax);
      if (scale <= 0) return;
      sprite(ctx, frame(clip, elapsed, reduced), 6 - ax * scale, -ay * 0.8, 24 * scale, 16);
    }

    function meter(ctx, kind, x, y, width, ratio, low = false) {
      const { frame: housing, fillInset, fill } = manifest.meters[kind];
      const scale = width / housing.rect[2];
      sprite(ctx, housing, x, y, width, housing.rect[3]);
      const [left, top, w, h] = fillInset;
      const part = Math.round(w * Math.max(0, Math.min(1, ratio)));
      if (!part) return;
      const level = low ? fill.low : fill[kind];
      const [sx, sy] = level.rect;
      ctx.drawImage(atlases[level.atlas], sx, sy, part, h,
        Math.round(x + left * scale), Math.round(y + top), Math.max(1, Math.round(part * scale)), h);
    }

    // v2 小图：按锚点居中，按 2 倍（1 个美术像素 = 2 个矿场像素）整数放大，保持像素方正。
    function pixel(ctx, entry, x, y, { scale = 2, mirror = false } = {}) {
      if (!entry) return false;
      const [w, h] = entry.rect.slice(2);
      const [ax, ay] = entry.anchor;
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      if (mirror) ctx.scale(-1, 1);
      ctx.drawImage(atlases[entry.atlas], ...entry.rect, Math.round(-ax * scale), Math.round(-ay * scale), w * scale, h * scale);
      ctx.restore();
      return true;
    }

    return { manifest, sprite, actor, launcher, meter, pixel };
  })();
  // Consumers can start rendering independently of the simulation and share the decoded atlases.
  globalThis.MinerPixelArt = { ready };
  ready.catch(error => console.warn('Miner pixel art could not load:', error));
})();
