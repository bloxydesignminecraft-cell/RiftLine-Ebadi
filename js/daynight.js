/**
 * Day/night cycle with smooth low-res lighting mask (eliminates dark blocky artifacts
 * in Map 3 while preserving crisp pixel art underneath, الف-۲۱).
 */
export const DAY_LENGTH_SECONDS = 480;

export class DayNightCycle {
  constructor() {
    this.day = 1;
    this.time = 0.36;
    this._lightCanvas = document.createElement('canvas');
    this._lightCtx = this._lightCanvas.getContext('2d');
  }

  update(dt) {
    this.time += dt / DAY_LENGTH_SECONDS;
    if (this.time >= 1) {
      this.time -= 1;
      this.day += 1;
    }
  }

  advanceHours(hours) {
    this.time += hours / 24;
    while (this.time >= 1) {
      this.time -= 1;
      this.day += 1;
    }
  }

  getPhaseKey() {
    const t = this.time;
    if (t >= 0.20 && t < 0.29) return 'dawn';
    if (t >= 0.29 && t < 0.42) return 'morning';
    if (t >= 0.42 && t < 0.58) return 'noon';
    if (t >= 0.58 && t < 0.71) return 'afternoon';
    if (t >= 0.71 && t < 0.80) return 'dusk';
    if (t >= 0.80 && t < 0.92) return 'night';
    return 'deepNight';
  }

  getFormattedClock() {
    const totalMinutes = Math.floor(this.time * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  isNight() {
    return this.time < 0.22 || this.time >= 0.78;
  }

  getSkyTint() {
    const t = this.time;
    if (t >= 0.20 && t < 0.30) {
      const k = (t - 0.20) / 0.10;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(10 + 52 * p),
          g: Math.round(16 + 22 * p),
          b: Math.round(42 - 8 * p),
          a: 0.52 - 0.28 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return { r: 62, g: 38, b: 34, a: 0.24 * (1 - p) + 0.08 * p };
    }
    if (t >= 0.30 && t < 0.70) {
      return { r: 16, g: 26, b: 38, a: 0.08 };
    }
    if (t >= 0.70 && t < 0.82) {
      const k = (t - 0.70) / 0.12;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(16 + 64 * p),
          g: Math.round(26 + 6 * p),
          b: Math.round(38 + 8 * p),
          a: 0.08 + 0.24 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return {
        r: Math.round(80 - 70 * p),
        g: Math.round(32 - 16 * p),
        b: Math.round(46 - 4 * p),
        a: 0.32 + 0.24 * p,
      };
    }
    // Night / Stormy night
    return { r: 8, g: 14, b: 34, a: 0.56 };
  }

  renderLighting(ctx, vw, vh, camX, camY, player, lightObjects, sprites, animTime, quality = 'high') {
    const tint = this.getSkyTint();
    if (tint.a <= 0.005) return;

    // Fast tint in daytime or low graphics quality
    if (tint.a < 0.16 || quality === 'low') {
      ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${(quality === 'low' ? tint.a * 0.65 : tint.a).toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
      return;
    }

    // Half-res smooth lighting buffer eliminates hard square stepping in Map 3 (الف-۲۱)
    const lw = Math.max(64, Math.ceil(vw / 2));
    const lh = Math.max(64, Math.ceil(vh / 2));
    if (this._lightCanvas.width !== lw || this._lightCanvas.height !== lh) {
      this._lightCanvas.width = lw;
      this._lightCanvas.height = lh;
    }

    const lctx = this._lightCtx;
    lctx.clearRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${tint.a.toFixed(3)})`;
    lctx.fillRect(0, 0, lw, lh);

    lctx.globalCompositeOperation = 'destination-out';

    const punchLight = (sx, sy, radius, strength = 0.85) => {
      const hx = sx * 0.5;
      const hy = sy * 0.5;
      const hr = radius * 0.5;
      if (hx + hr < 0 || hy + hr < 0 || hx - hr > lw || hy - hr > lh) return;
      const grad = lctx.createRadialGradient(hx, hy, hr * 0.08, hx, hy, hr);
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(0.5, `rgba(0,0,0,${(strength * 0.5).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(hx, hy, hr, 0, Math.PI * 2);
      lctx.fill();
    };

    // Player visibility halo
    punchLight(player.x - camX, player.y - 10 - camY, 82, 0.78);

    const flicker = Math.sin(animTime * 9.5) * 2.0 + Math.cos(animTime * 15) * 1.0;
    for (const obj of lightObjects) {
      const sx = obj.x + obj.width / 2 - camX;
      const sy = obj.y + obj.height / 2 - camY;
      const r = (obj.lightRadius || 62) + (obj.lightMask === 'lamp' ? 0 : flicker);
      punchLight(sx, sy, r, 0.92);
    }

    lctx.globalCompositeOperation = 'source-over';

    // Composite lighting pass with bilinear smoothing ONLY on the light mask
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._lightCanvas, 0, 0, lw, lh, 0, 0, vw, vh);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;

    // Warm additive glow halos (High quality only)
    const masks = sprites?.lightingMasks;
    if (quality === 'high' && masks && lightObjects.length > 0) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.32, tint.a * 0.55);
      for (const obj of lightObjects) {
        const mask = obj.lightMask === 'lamp' ? masks.lamp : masks.campfire;
        if (!mask) continue;
        const size = (obj.lightRadius || 62) * 1.65;
        const sx = obj.x + obj.width / 2 - camX - size / 2;
        const sy = obj.y + obj.height / 2 - camY - size / 2;
        if (sx + size < 0 || sy + size < 0 || sx > vw || sy > vh) continue;
        ctx.drawImage(mask, sx, sy, size, size);
      }
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }
  }
}
