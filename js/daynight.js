/**
 * Day/night cycle with full-resolution smooth radial lighting mask and procedural
 * warm glow halos (eliminates blocky dark/brown artifacts in Map 3 while keeping
 * pixel-art sprites and UI crisp underneath).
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
    return { r: 8, g: 14, b: 34, a: 0.54 };
  }

  renderLighting(ctx, vw, vh, camX, camY, player, lightObjects, sprites, animTime, quality = 'high', flickerScale = 1, lightningBoost = 0) {
    const tint = this.getSkyTint();
    const effAlpha = lightningBoost > 0.01 ? Math.max(0.08, tint.a - lightningBoost * 0.9) : tint.a;
    if (effAlpha <= 0.005) return;

    // Fast uniform tint in daytime or Low graphics quality
    if (effAlpha < 0.16 || quality === 'low') {
      const alpha = quality === 'low' ? effAlpha * 0.58 : effAlpha;
      ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
      return;
    }

    // Full logical-viewport resolution lighting buffer eliminates blocky half-res stepping
    const lw = Math.max(64, Math.ceil(vw));
    const lh = Math.max(64, Math.ceil(vh));
    if (this._lightCanvas.width !== lw || this._lightCanvas.height !== lh) {
      this._lightCanvas.width = lw;
      this._lightCanvas.height = lh;
    }

    const lctx = this._lightCtx;
    lctx.clearRect(0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${effAlpha.toFixed(3)})`;
    lctx.fillRect(0, 0, lw, lh);

    lctx.globalCompositeOperation = 'destination-out';

    const punchLight = (sx, sy, radius, strength = 0.88) => {
      if (sx + radius < 0 || sy + radius < 0 || sx - radius > lw || sy - radius > lh) return;
      const grad = lctx.createRadialGradient(sx, sy, radius * 0.06, sx, sy, radius);
      grad.addColorStop(0, `rgba(0,0,0,${strength.toFixed(3)})`);
      grad.addColorStop(0.28, `rgba(0,0,0,${(strength * 0.78).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(0,0,0,${(strength * 0.42).toFixed(3)})`);
      grad.addColorStop(0.82, `rgba(0,0,0,${(strength * 0.12).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(sx, sy, radius, 0, Math.PI * 2);
      lctx.fill();
    };

    // Player visibility halo
    const nvActive = player && player.nightVisionTimer > 0;
    const playerLightR = nvActive ? 165 : 86;
    const playerLightStrength = nvActive ? 0.96 : 0.8;
    punchLight(player.x - camX, player.y - 10 - camY, playerLightR, playerLightStrength);

    const baseFlicker = Math.sin(animTime * 9.5) * 1.8 + Math.cos(animTime * 15) * 0.9;
    const lights = Array.isArray(lightObjects) ? lightObjects : [];
    for (const obj of lights) {
      const sx = obj.x + obj.width / 2 - camX;
      const sy = obj.y + obj.height / 2 - camY;
      const baseR = obj.lightRadius || 64;
      let r = baseR;
      let strength = 0.94;
      if (flickerScale > 0) {
        const phase = (obj.x * 0.13 + obj.y * 0.29) % 6.283;
        const osc = obj.lightMask === 'lamp'
          ? Math.sin(animTime * 2.6 + phase) * 0.04
          : Math.sin(animTime * 7.2 + phase) * 0.048 + Math.sin(animTime * 13.7 + phase * 1.7) * 0.026;
        const mod = 1 + osc * flickerScale;
        r = baseR * mod;
        strength = Math.min(0.98, 0.92 * mod);
      } else {
        r = baseR + (obj.lightMask === 'lamp' ? 0 : baseFlicker);
      }
      punchLight(sx, sy, r, strength);
    }

    lctx.globalCompositeOperation = 'source-over';

    // Composite smooth lighting mask without affecting pixel-art sprites underneath
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._lightCanvas, 0, 0, lw, lh, 0, 0, vw, vh);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;

    // Smooth procedural warm glow halos (High quality only — replaces dithered sprite masks)
    if (quality === 'high' && lights.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowScale = Math.min(1, effAlpha / 0.54);
      for (const obj of lights) {
        const isLamp = obj.lightMask === 'lamp';
        const baseR = obj.lightRadius || 64;
        let mod = 1;
        let r = (baseR + (isLamp ? 0 : baseFlicker * 0.6)) * 0.85;
        if (flickerScale > 0) {
          const phase = (obj.x * 0.13 + obj.y * 0.29) % 6.283;
          const osc = isLamp
            ? Math.sin(animTime * 2.6 + phase) * 0.04
            : Math.sin(animTime * 7.2 + phase) * 0.048 + Math.sin(animTime * 13.7 + phase * 1.7) * 0.026;
          mod = 1 + osc * flickerScale;
          r = baseR * 0.85 * mod;
        }
        const sx = obj.x + obj.width / 2 - camX;
        const sy = obj.y + obj.height / 2 - camY;
        if (sx + r < 0 || sy + r < 0 || sx - r > vw || sy - r > vh) continue;

        const peak = (isLamp ? 0.16 : 0.2) * glowScale * mod;
        const mid = peak * 0.42;
        const grad = ctx.createRadialGradient(sx, sy, r * 0.04, sx, sy, r);
        if (isLamp) {
          grad.addColorStop(0, `rgba(255, 232, 168, ${peak.toFixed(3)})`);
          grad.addColorStop(0.45, `rgba(255, 206, 128, ${mid.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 206, 128, 0)');
        } else {
          grad.addColorStop(0, `rgba(255, 178, 88, ${peak.toFixed(3)})`);
          grad.addColorStop(0.45, `rgba(255, 132, 52, ${mid.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 132, 52, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }
  }
}
