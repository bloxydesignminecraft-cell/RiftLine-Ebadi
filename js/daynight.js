/**
 * Day/night cycle with full-resolution smooth radial lighting mask, procedural
 * warm glow halos, and REAL Tactical Night-Vision Goggle (NVG) illumination
 * across all quality modes (Low, Medium, High).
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

  _renderNightVisionOverlay(ctx, vw, vh, camX, camY, player, animTime, isDarkScene, entities = null) {
    ctx.save();

    // 1. Real luminance amplification pass so dark terrain, walls, zombies, and drops become bright & clear
    ctx.globalCompositeOperation = 'screen';
    const boostAlpha = isDarkScene ? 0.30 : 0.14;
    const px = player ? player.x - camX : vw * 0.5;
    const py = player ? player.y - 8 - camY : vh * 0.5;
    const outerR = Math.max(vw, vh) * 0.95;
    const nvGrad = ctx.createRadialGradient(px, py, 8, px, py, outerR);
    nvGrad.addColorStop(0, `rgba(92, 255, 168, ${(boostAlpha * 1.15).toFixed(3)})`);
    nvGrad.addColorStop(0.55, `rgba(64, 232, 142, ${boostAlpha.toFixed(3)})`);
    nvGrad.addColorStop(1, `rgba(36, 185, 110, ${(boostAlpha * 0.65).toFixed(3)})`);
    ctx.fillStyle = nvGrad;
    ctx.fillRect(0, 0, vw, vh);

    // 2. Highlight visible enemies, zombies, and unopened chests/drops through NVG optics
    ctx.globalCompositeOperation = 'source-over';
    if (entities) {
      // Highlight enemy players (in FFA) or zombies (in Co-op)
      const targets = entities.targets || [];
      for (const t of targets) {
        const tx = Math.round(t.x - camX);
        const ty = Math.round(t.y - 10 - camY);
        if (tx < -16 || ty < -16 || tx > vw + 16 || ty > vh + 16) continue;
        ctx.strokeStyle = 'rgba(110, 255, 178, 0.78)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(tx, ty, t.radius || 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Highlight loot drops softly
      const drops = entities.drops || [];
      for (const d of drops) {
        const dx = Math.round(d.x - camX);
        const dy = Math.round(d.y - camY);
        if (dx < -12 || dy < -12 || dx > vw + 12 || dy > vh + 12) continue;
        ctx.strokeStyle = 'rgba(167, 243, 208, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(dx - 7.5, dy - 7.5, 15, 15);
      }
    }

    // 3. Subtle horizontal NVG phosphor scanlines
    ctx.fillStyle = 'rgba(16, 64, 42, 0.12)';
    const scanOffset = Math.floor(animTime * 18) % 3;
    for (let y = scanOffset; y < vh; y += 3) {
      ctx.fillRect(0, y, vw, 1);
    }

    // 4. Tactical NVG corner frame brackets & flicker warning when < 5s left
    const rem = player ? player.nightVisionTimer : 10;
    const blinkOn = rem > 5 || Math.sin(animTime * 18) > -0.2;
    if (blinkOn) {
      ctx.strokeStyle = rem <= 5 ? 'rgba(250, 204, 21, 0.75)' : 'rgba(82, 255, 168, 0.65)';
      ctx.lineWidth = 1;
      const m = 6;
      const b = 10;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(m, m + b); ctx.lineTo(m, m); ctx.lineTo(m + b, m);
      // Top-right
      ctx.moveTo(vw - m - b, m); ctx.lineTo(vw - m, m); ctx.lineTo(vw - m, m + b);
      // Bottom-left
      ctx.moveTo(m, vh - m - b); ctx.lineTo(m, vh - m); ctx.lineTo(m + b, vh - m);
      // Bottom-right
      ctx.moveTo(vw - m - b, vh - m); ctx.lineTo(vw - m, vh - m); ctx.lineTo(vw - m, vh - m - b);
      ctx.stroke();
    }

    ctx.restore();
    ctx.imageSmoothingEnabled = false;
  }

  renderLighting(
    ctx,
    vw,
    vh,
    camX,
    camY,
    player,
    lightObjects,
    sprites,
    animTime,
    quality = 'high',
    flickerScale = 1,
    lightningBoost = 0,
    nvEntities = null
  ) {
    const tint = this.getSkyTint();
    const nvActive = Boolean(player && player.nightVisionTimer > 0);
    let effAlpha = lightningBoost > 0.01 ? Math.max(0.08, tint.a - lightningBoost * 0.9) : tint.a;
    const isDarkScene = effAlpha >= 0.22;

    // REAL Night Vision: cut global darkness by 88% across the ENTIRE screen in ALL quality modes!
    if (nvActive) {
      effAlpha = Math.min(0.065, effAlpha * 0.12);
    }

    if (effAlpha <= 0.005) {
      if (nvActive) {
        this._renderNightVisionOverlay(ctx, vw, vh, camX, camY, player, animTime, isDarkScene, nvEntities);
      }
      return;
    }

    // Fast uniform tint in daytime, Low graphics quality, or when Night Vision already cleared the darkness
    if (effAlpha < 0.16 || quality === 'low') {
      const alpha = nvActive ? effAlpha : quality === 'low' ? effAlpha * 0.58 : effAlpha;
      if (alpha > 0.005) {
        ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${alpha.toFixed(3)})`;
        ctx.fillRect(0, 0, vw, vh);
      }
      if (nvActive) {
        this._renderNightVisionOverlay(ctx, vw, vh, camX, camY, player, animTime, isDarkScene, nvEntities);
      }
      return;
    }

    // Full logical-viewport resolution lighting buffer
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
    const playerLightR = nvActive ? 260 : 78;
    const playerLightStrength = nvActive ? 1.0 : 0.84;
    if (player) {
      punchLight(player.x - camX, player.y - 10 - camY, playerLightR, playerLightStrength);
    }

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

    // Smooth procedural warm glow halos (High quality only)
    if (quality === 'high' && lights.length > 0 && !nvActive) {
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

    if (nvActive) {
      this._renderNightVisionOverlay(ctx, vw, vh, camX, camY, player, animTime, isDarkScene, nvEntities);
    }
  }
}
