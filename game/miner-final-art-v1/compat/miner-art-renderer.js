(() => {
  const root = new URL('./miner-art/', document.currentScript.src);
  const ready = (async () => {
    const response = await fetch(new URL('manifest.json', root));
    if (!response.ok) throw new Error('Miner atlas manifest unavailable');
    const manifest = await response.json();
    const atlases = Object.fromEntries(await Promise.all(Object.entries(manifest.atlases).map(async ([key, file]) => {
      const image = new Image();
      image.src = new URL(file, root).href;
      await image.decode();
      return [key, image];
    })));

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

    return { manifest, sprite, actor, launcher, meter };
  })();
  // Consumers can start rendering independently of the simulation and share the decoded atlases.
  globalThis.MinerPixelArt = { ready };
  ready.catch(error => console.warn('Miner pixel art could not load:', error));
})();
