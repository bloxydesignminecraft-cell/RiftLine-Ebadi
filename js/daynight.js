/**
 * Day/night cycle (~8 real minutes per full day) with smooth sky tint, darkness factor, & lighting pass.
 */
export const DAY_LENGTH_SECONDS = 480;

export class DayNightCycle {
  constructor() {
    this.day = 1;
    // Normalized time of day: 0.0 = midnight, 0.25 = dawn, 0.5 = noon, 0.75 = dusk
    this.time = 0.34;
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

  /**
   * Returns { r, g, b, a } sky tint overlay for the current time of day.
   */
  getSkyTint() {
    const t = this.time;

    // Dawn (0.20 -> 0.30)
    if (t >= 0.20 && t < 0.30) {
      const k = (t - 0.20) / 0.10;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(10 + 52 * p),
          g: Math.round(16 + 22 * p),
          b: Math.round(42 - 8 * p),
          a: 0.56 - 0.30 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return { r: 62, g: 38, b: 34, a: 0.26 * (1 - p) + 0.08 * p };
    }

    // Daytime (0.30 -> 0.70): subtle moody overcast rain tint
    if (t >= 0.30 && t < 0.70) {
      return { r: 16, g: 26, b: 38, a: 0.09 };
    }

    // Dusk (0.70 -> 0.82)
    if (t >= 0.70 && t < 0.82) {
      const k = (t - 0.70) / 0.12;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(16 + 64 * p),
          g: Math.round(26 + 6 * p),
          b: Math.round(38 + 8 * p),
          a: 0.09 + 0.25 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return {
        r: Math.round(80 - 70 * p),
        g: Math.round(32 - 16 * p),
        b: Math.round(46 - 4 * p),
        a: 0.34 + 0.26 * p,
      };
    }

    // Night / Deep Night
    return { r: 8, g: 14, b: 38, a: 0.62 };
  }

  /**
   * Renders atmospheric day/night darkness with dynamic light cutouts around player & light objects.
   */
  renderLighting(ctx, vw, vh, camX, camY, player, lightObjects, sprites, animTime) {
    const tint = this.getSkyTint();
    if (tint.a <= 0.005) return;

    // During bright daytime, a simple fast tint pass is sufficient
    if (tint.a < 0.16) {
      ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${tint.a.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
      return;
    }

    if (this._lightCanvas.width !== vw || this._lightCanvas.height !== vh) {
      this._lightCanvas.width = vw;
      this._lightCanvas.height = vh;
    }

    const lctx = this._lightCtx;
    lctx.clearRect(0, 0, vw, vh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${tint.a.toFixed(3)})`;
    lctx.fillRect(0, 0, vw, vh);

    // Punch soft visibility cutouts in the darkness layer
    lctx.globalCompositeOperation = 'destination-out';

    const punchLight = (sx, sy, radius, strength = 0.85) => {
      const grad = lctx.createRadialGradient(sx, sy, radius * 0.12, sx, sy, radius);
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(0.6, `rgba(0,0,0,${(strength * 0.45).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(sx, sy, radius, 0, Math.PI * 2);
      lctx.fill();
    };

    // Player personal visibility halo
    const px = Math.round(player.x - camX);
    const py = Math.round(player.y - 10 - camY);
    punchLight(px, py, 74, 0.72);

    // Campfire / Brazier / Standing Lamp light cutouts
    const flicker = Math.sin(animTime * 9.5) * 2.5 + Math.cos(animTime * 15) * 1.2;
    for (const obj of lightObjects) {
      const sx = Math.round(obj.x + obj.width / 2 - camX);
      const sy = Math.round(obj.y + obj.height / 2 - camY);
      const r = (obj.lightRadius || 62) + (obj.lightMask === 'lamp' ? 0 : flicker);
      punchLight(sx, sy, r, 0.92);
    }

    lctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this._lightCanvas, 0, 0);

    // Additive warm glow halos from lighting_masks.png for light sources at dusk/night
    const masks = sprites?.lightingMasks;
    if (masks && lightObjects.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.45, tint.a * 0.72);
      for (const obj of lightObjects) {
        const mask = obj.lightMask === 'lamp' ? masks.lamp : masks.campfire;
        if (!mask) continue;
        const size = (obj.lightRadius || 62) * 1.65;
        const sx = Math.round(obj.x + obj.width / 2 - camX - size / 2);
        const sy = Math.round(obj.y + obj.height / 2 - camY - size / 2);
        ctx.drawImage(mask, sx, sy, size, size);
      }
      ctx.restore();
    }
  }
}
