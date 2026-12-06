/**
 * Client-side visual game-feel ("juice") & lightweight post-processing manager.
 * Zero per-frame allocations; all pools, canvases, and noise patterns are cached.
 */

const FX_STORAGE_KEY = 'tlr_fx_v1';
export const FX_LEVELS = ['off', 'low', 'medium'];

export const FX_PRESETS = {
  off: {
    vignetteAlpha: 0, gradeAlphaScale: 0, bloomAlpha: 0, grainAlpha: 0,
    recoilScale: 0, lookAheadPx: 0, muzzleLightAlpha: 0, killFlashAlpha: 0,
    ambientMax: { map1: 0, map2: 0, map3: 0 }, decalMax: 0, rippleMax: 0, flickerScale: 0,
  },
  low: {
    vignetteAlpha: 0.22, gradeAlphaScale: 0.65, bloomAlpha: 0, grainAlpha: 0,
    recoilScale: 0.5, lookAheadPx: 4, muzzleLightAlpha: 0.18, killFlashAlpha: 0.06,
    ambientMax: { map1: 0, map2: 0, map3: 0 }, decalMax: 20, rippleMax: 4, flickerScale: 0.6,
  },
  medium: {
    vignetteAlpha: 0.30, gradeAlphaScale: 1.0, bloomAlpha: 0.14, grainAlpha: 0.04,
    recoilScale: 1.0, lookAheadPx: 6, muzzleLightAlpha: 0.28, killFlashAlpha: 0.10,
    ambientMax: { map1: 15, map2: 15, map3: 10 }, decalMax: 40, rippleMax: 8, flickerScale: 1.0,
  },
};

const MAP_GRADES = { map1: [255, 190, 110, 0.14], map2: [145, 168, 160, 0.10], map3: [80, 120, 220, 0.16] };
const W_RECOIL = { pistol: 0.8, ak_rifle: 1.0, shotgun: 2.4, sniper: 3.0, smg: 0.85 };
const CAP = { dec: 40, amb: 15, rip: 8, muz: 12, bur: 32 };

const mkPool = (n, fn) => Array.from({ length: n }, fn);

function mkCv() {
  const c = document.createElement('canvas');
  return [c, c.getContext('2d')];
}

function fillRad(cv, ctx, w, h, r0, r1, stops) {
  cv.width = w; cv.height = h;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w * 0.5, h * 0.5, r0, w * 0.5, h * 0.5, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export class JuiceManager {
  constructor(isMobile = false) {
    this.isMobile = Boolean(isMobile);
    this.reducedMotion = Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    this.graphicsQuality = this.isMobile ? 'medium' : 'high';

    const saved = this._load();
    this.level = FX_LEVELS.includes(saved.level) ? saved.level : (this.isMobile || this.reducedMotion ? 'low' : 'medium');
    this.toggles = {
      screen: saved.screen ?? true,
      camera: saved.camera ?? true,
      ambient: saved.ambient ?? true,
      decals: saved.decals ?? true,
    };

    this._satOk = false;
    try {
      const [tc, tctx] = mkCv();
      tc.width = tc.height = 2;
      tctx.globalCompositeOperation = 'saturation';
      this._satOk = tctx.globalCompositeOperation === 'saturation';
    } catch {}

    this._cw = this._ch = 0;
    [this._vc, this._vx] = mkCv();
    [this._rc, this._rx] = mkCv();
    [this._bc, this._bx] = mkCv();

    const [gc, gx] = mkCv();
    gc.width = gc.height = 64;
    const img = gx.createImageData(64, 64), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const v = (Math.random() * 255) | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    gx.putImageData(img, 0, 0);
    this._gc = gc; this._gPat = null; this._gFr = this._gOx = this._gOy = 0;

    const [mc, mx] = mkCv();
    fillRad(mc, mx, 48, 48, 1, 24, [[0, 'rgba(255,224,148,1)'], [0.45, 'rgba(255,170,72,0.45)'], [1, 'rgba(255,130,40,0)']]);
    this._mc = mc;

    this._kf = this._bb = this._dd = this._hp = this.lookAheadX = this.lookAheadY = 0;
    this._ambMap = null;

    this._dec = mkPool(CAP.dec, () => ({ a: 0, x: 0, y: 0, w: 2, h: 2, c: '#141418', l: 0, ml: 9 }));
    this._amb = mkPool(CAP.amb, () => ({ a: 0, x: 0, y: 0, vx: 0, vy: 0, s: 1, al: 0.4, ph: 0, c: '#e6d8a8' }));
    this._rip = mkPool(CAP.rip, () => ({ a: 0, x: 0, y: 0, t: 0, mt: 0.45 }));
    this._muz = mkPool(CAP.muz, () => ({ a: 0, x: 0, y: 0, l: 0, ml: 0.08, r: 22 }));
    this._bur = mkPool(CAP.bur, () => ({ a: 0, x: 0, y: 0, vx: 0, vy: 0, s: 1, c: '#c93838', l: 0, ml: 0.35 }));
    this._ci = { dec: 0, rip: 0, muz: 0, bur: 0 };
  }

  _load() { try { return JSON.parse(localStorage.getItem(FX_STORAGE_KEY) || '{}'); } catch { return {}; } }
  _save() { try { localStorage.setItem(FX_STORAGE_KEY, JSON.stringify({ level: this.level, ...this.toggles })); } catch {} }

  setLevel(l) { if (FX_LEVELS.includes(l)) { this.level = l; this._save(); } }
  cycleLevel() { this.setLevel(FX_LEVELS[(FX_LEVELS.indexOf(this.level) + 1) % FX_LEVELS.length]); return this.level; }
  setToggle(k, v) { if (k in this.toggles) { this.toggles[k] = Boolean(v); this._save(); } }
  setGraphicsQuality(q) { this.graphicsQuality = q || 'high'; }

  getEffectiveLevel() {
    if (this.level === 'off') return 'off';
    if (this.graphicsQuality === 'low') return 'low';
    if (this.graphicsQuality === 'medium' && this.level === 'medium') return 'low';
    return this.level;
  }
  getPreset() { return FX_PRESETS[this.getEffectiveLevel()] || FX_PRESETS.off; }
  isOff() { return this.getEffectiveLevel() === 'off'; }
  getFlickerScale() { return this.getPreset().flickerScale || 0; }

  reset() {
    this._kf = this._bb = this._dd = this.lookAheadX = this.lookAheadY = 0;
    this._ambMap = null;
    for (const pool of [this._dec, this._amb, this._rip, this._muz, this._bur]) {
      for (let i = 0; i < pool.length; i++) pool[i].a = 0;
    }
  }

  _ensureCaches(w, h) {
    if (this._cw === w && this._ch === h) return;
    this._cw = w; this._ch = h;
    const r0 = Math.max(w, h) * 0.28, r1 = Math.hypot(w * 0.5, h * 0.5) * 1.05;
    fillRad(this._vc, this._vx, w, h, r0, r1, [[0, 'rgba(0,0,0,0)'], [0.55, 'rgba(0,0,0,0.28)'], [1, 'rgba(0,0,0,1)']]);
    fillRad(this._rc, this._rx, w, h, r0 * 1.15, r1, [[0, 'rgba(185,22,22,0)'], [0.65, 'rgba(185,22,22,0.25)'], [1, 'rgba(190,20,20,1)']]);
    this._bc.width = Math.max(32, (w * 0.25) | 0);
    this._bc.height = Math.max(18, (h * 0.25) | 0);
  }

  onShoot(wid, mx, my, ang, cam, isLocal = true) {
    if (this.isOff()) return false;
    const p = this.getPreset();
    if (p.muzzleLightAlpha > 0) {
      const m = this._muz[this._ci.muz++ % CAP.muz];
      m.a = 1; m.x = mx; m.y = my; m.ml = m.l = 0.08; m.r = wid === 'shotgun' || wid === 'sniper' ? 28 : 20;
    }
    if (isLocal && cam && this.toggles.camera && p.recoilScale > 0) {
      const mag = (W_RECOIL[wid] || 0.8) * p.recoilScale * (this.reducedMotion ? 0.35 : 1);
      cam.triggerRecoil(-Math.cos(ang) * mag, -Math.sin(ang) * mag, 0.065);
      return true;
    }
    return false;
  }

  onImpact(x, y, kind) {
    if (this.isOff() || !this.toggles.decals || kind === 'blood') return;
    const cap = this.isMobile ? Math.min(20, this.getPreset().decalMax) : this.getPreset().decalMax;
    if (cap <= 0) return;
    const d = this._dec[this._ci.dec++ % cap];
    d.a = 1; d.x = x - 1; d.y = y - 1; d.w = d.h = 2; d.c = kind === 'wood' ? '#1f1610' : '#12151c'; d.ml = d.l = 8 + Math.random() * 2;
  }

  onEntityDeath(x, y, isZ = true) {
    if (this.isOff()) return;
    if (this.toggles.decals) {
      const cap = this.isMobile ? Math.min(20, this.getPreset().decalMax) : this.getPreset().decalMax;
      if (cap > 0) {
        for (let i = 0; i < (this.isMobile ? 1 : 2); i++) {
          const d = this._dec[this._ci.dec++ % cap];
          d.a = 1; d.x = x + (Math.random() - 0.5) * 7 - 1; d.y = y + (Math.random() - 0.5) * 4 - 1;
          d.w = i === 0 ? 3 : 2; d.h = 2; d.c = isZ ? '#4a1216' : '#5e1418'; d.ml = d.l = 10;
        }
      }
    }
    this._burst(x, y - 8, isZ ? 4 : 5, isZ ? '#781d22' : '#9c2228', '#3c424a');
  }

  onKill(x, y, cam) {
    if (this.isOff()) return;
    const p = this.getPreset();
    if (cam && this.toggles.camera) {
      cam.triggerShake(1.2 * p.recoilScale * (this.reducedMotion ? 0.35 : 1), 0.1);
      if (!this.reducedMotion) cam.triggerVisualHold(0.04);
    }
    this._burst(x, y - 9, this.isMobile ? 3 : 5, '#c93838', '#ffe099');
    if (this.toggles.screen && !this.reducedMotion && p.killFlashAlpha > 0) this._kf = 0.05;
  }

  onFootstep(x, y, rain) {
    if (this.isOff() || rain <= 0.05) return;
    const cap = this.isMobile ? Math.min(4, this.getPreset().rippleMax) : this.getPreset().rippleMax;
    if (cap <= 0) return;
    const r = this._rip[this._ci.rip++ % cap];
    r.a = 1; r.x = x; r.y = y; r.t = 0; r.mt = 0.45;
  }

  onWaveStart(cam) { if (!this.isOff() && cam && this.toggles.camera) cam.triggerShake(2.0 * (this.reducedMotion ? 0.3 : 1), 0.18); }
  onBossSpawn(cam) {
    if (this.isOff()) return;
    if (cam && this.toggles.camera) cam.triggerShake(2.2 * (this.reducedMotion ? 0.3 : 1), 0.28);
    if (this.toggles.screen) this._bb = 1.0;
  }
  onRespawn() { this._dd = 0; }

  _burst(x, y, n, cA, cB) {
    for (let i = 0; i < n; i++) {
      const b = this._bur[this._ci.bur++ % CAP.bur], ang = Math.random() * 6.283, spd = 18 + Math.random() * 34;
      b.a = 1; b.x = x + (Math.random() - 0.5) * 4; b.y = y + (Math.random() - 0.5) * 4;
      b.vx = Math.cos(ang) * spd; b.vy = Math.sin(ang) * spd - 8;
      b.s = i % 3 === 0 ? 2 : 1; b.c = i % 2 === 0 ? cA : cB; b.ml = b.l = 0.25 + Math.random() * 0.18;
    }
  }

  update(dt, { player, camera, mapId, input }) {
    if (this.isOff()) { this.lookAheadX = this.lookAheadY = 0; return; }
    const p = this.getPreset();

    if (this.toggles.camera && p.lookAheadPx > 0 && player?.alive && !player.downed) {
      const aim = (input?.virtualAim?.active && input.virtualAim.magnitude > 0.15) || (input?.mouse?.moved && input.lastPointerType !== 'touch');
      const k = 1 - Math.exp(-8 * dt);
      this.lookAheadX += ((aim ? Math.cos(player.aimAngle) * p.lookAheadPx : 0) - this.lookAheadX) * k;
      this.lookAheadY += ((aim ? Math.sin(player.aimAngle) * p.lookAheadPx : 0) - this.lookAheadY) * k;
    } else {
      const d = Math.exp(-10 * dt); this.lookAheadX *= d; this.lookAheadY *= d;
    }

    if (this._kf > 0) this._kf = Math.max(0, this._kf - dt);
    if (this._bb > 0) this._bb = Math.max(0, this._bb - dt);
    this._dd = player && !player.alive ? Math.min(0.6, this._dd + 0.75 * dt) : 0;
    this._hp = player?.alive && !player.downed && player.health > 0 && player.health / player.maxHealth < 0.3
      ? (this._hp + dt * 5.712) % 6.283 : 0;

    for (let i = 0; i < CAP.dec; i++) if (this._dec[i].a && (this._dec[i].l -= dt) <= 0) this._dec[i].a = 0;
    for (let i = 0; i < CAP.rip; i++) if (this._rip[i].a && (this._rip[i].t += dt) >= this._rip[i].mt) this._rip[i].a = 0;
    for (let i = 0; i < CAP.muz; i++) if (this._muz[i].a && (this._muz[i].l -= dt) <= 0) this._muz[i].a = 0;
    for (let i = 0; i < CAP.bur; i++) {
      const b = this._bur[i];
      if (!b.a) continue;
      if ((b.l -= dt) <= 0) { b.a = 0; continue; }
      b.vy += 80 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    }

    const rawA = p.ambientMax?.[mapId] || 0;
    const ambMax = this.toggles.ambient ? (this.isMobile ? (rawA >> 1) : rawA) : 0;
    if (ambMax > 0 && camera) {
      const { x: cx, y: cy, viewWidth: vw, viewHeight: vh } = camera;
      if (this._ambMap !== mapId) {
        this._ambMap = mapId;
        for (let i = 0; i < CAP.amb; i++) {
          if (i < ambMax) this._initAmb(this._amb[i], mapId, cx + Math.random() * vw, cy + Math.random() * vh);
          else this._amb[i].a = 0;
        }
      }
      for (let i = 0; i < CAP.amb; i++) {
        const a = this._amb[i];
        if (i >= ambMax) { a.a = 0; continue; }
        if (!a.a) this._initAmb(a, mapId, cx + Math.random() * vw, cy + Math.random() * vh);
        a.ph += dt * 1.8; a.x += (a.vx + Math.sin(a.ph) * 4) * dt; a.y += a.vy * dt;
        if (a.x < cx - 8) a.x = cx + vw + 6; else if (a.x > cx + vw + 8) a.x = cx - 6;
        if (a.y < cy - 8) a.y = cy + vh + 6; else if (a.y > cy + vh + 8) a.y = cy - 6;
      }
    } else {
      for (let i = 0; i < CAP.amb; i++) this._amb[i].a = 0;
    }
  }

  _initAmb(a, m, x, y) {
    a.a = 1; a.x = x; a.y = y; a.ph = Math.random() * 6.283;
    if (m === 'map1') { a.vx = 6 + Math.random() * 7; a.vy = 4 + Math.random() * 6; a.s = Math.random() < 0.35 ? 2 : 1; a.al = 0.38; a.c = Math.random() < 0.5 ? '#c4d490' : '#f2dfb0'; }
    else if (m === 'map2') { a.vx = -5 - Math.random() * 6; a.vy = 6 + Math.random() * 7; a.s = 1; a.al = 0.36; a.c = Math.random() < 0.5 ? '#9ba4ad' : '#c6ccd4'; }
    else { a.vx = -14 - Math.random() * 10; a.vy = 10 + Math.random() * 12; a.s = 1; a.al = 0.48; a.c = Math.random() < 0.45 ? '#ff9d47' : '#8ea2b8'; }
  }

  drawGroundFX(ctx, camX, camY, vw, vh) {
    if (this.isOff()) return;
    if (this.toggles.decals) {
      for (let i = 0; i < CAP.dec; i++) {
        const d = this._dec[i]; if (!d.a) continue;
        const sx = Math.round(d.x - camX), sy = Math.round(d.y - camY);
        if (sx < -4 || sy < -4 || sx > vw + 4 || sy > vh + 4) continue;
        ctx.globalAlpha = d.l < 2 ? d.l * 0.36 : 0.72;
        ctx.fillStyle = d.c; ctx.fillRect(sx, sy, d.w, d.h);
      }
      ctx.globalAlpha = 1;
    }
    for (let i = 0; i < CAP.rip; i++) {
      const r = this._rip[i]; if (!r.a) continue;
      const sx = Math.round(r.x - camX), sy = Math.round(r.y - camY);
      if (sx < -10 || sy < -10 || sx > vw + 10 || sy > vh + 10) continue;
      const t = r.t / r.mt, rad = 2 + t * 5;
      ctx.strokeStyle = `rgba(180,215,240,${((1 - t) * 0.28).toFixed(2)})`;
      ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(sx, sy, rad, rad * 0.55, 0, 0, 6.283); ctx.stroke();
    }
  }

  drawWorldFX(ctx, camX, camY, vw, vh, isDark = false) {
    if (this.isOff()) return;
    const p = this.getPreset();
    for (let i = 0; i < CAP.bur; i++) {
      const b = this._bur[i]; if (!b.a) continue;
      const sx = Math.round(b.x - camX), sy = Math.round(b.y - camY);
      if (sx < -4 || sy < -4 || sx > vw + 4 || sy > vh + 4) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, b.l / b.ml));
      ctx.fillStyle = b.c; ctx.fillRect(sx, sy, b.s, b.s);
    }
    if (this.toggles.ambient) {
      for (let i = 0; i < CAP.amb; i++) {
        const a = this._amb[i]; if (!a.a) continue;
        const sx = Math.round(a.x - camX), sy = Math.round(a.y - camY);
        if (sx < -4 || sy < -4 || sx > vw + 4 || sy > vh + 4) continue;
        ctx.globalAlpha = a.al; ctx.fillStyle = a.c; ctx.fillRect(sx, sy, a.s, a.s);
      }
    }
    ctx.globalAlpha = 1;
    if (isDark && p.muzzleLightAlpha > 0) {
      let open = false;
      for (let i = 0; i < CAP.muz; i++) {
        const m = this._muz[i]; if (!m.a) continue;
        const sx = Math.round(m.x - camX), sy = Math.round(m.y - camY);
        if (sx + m.r < 0 || sy + m.r < 0 || sx - m.r > vw || sy - m.r > vh) continue;
        if (!open) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingEnabled = true; open = true; }
        ctx.globalAlpha = p.muzzleLightAlpha * (m.l / m.ml);
        ctx.drawImage(this._mc, sx - m.r, sy - m.r, m.r * 2, m.r * 2);
      }
      if (open) { ctx.restore(); ctx.imageSmoothingEnabled = false; }
    }
  }

  postRender(ctx, w, h, mapId, state = {}) {
    if (this.isOff() || !this.toggles.screen || w <= 0 || h <= 0) return;
    this._ensureCaches(w, h);
    const p = this.getPreset(), pl = state.player || null, zc = state.zombieCount || 0;
    ctx.save();

    if (!this.isMobile && p.bloomAlpha > 0) {
      const bw = this._bc.width, bh = this._bc.height, bx = this._bx;
      bx.globalCompositeOperation = 'source-over'; bx.imageSmoothingEnabled = true;
      bx.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, bw, bh);
      bx.globalCompositeOperation = 'multiply'; bx.drawImage(this._bc, 0, 0);
      bx.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'screen'; ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = p.bloomAlpha; ctx.drawImage(this._bc, 0, 0, bw, bh, 0, 0, w, h);
    }

    const gr = MAP_GRADES[mapId];
    if (gr && p.gradeAlphaScale > 0) {
      ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${gr[0]},${gr[1]},${gr[2]},${(gr[3] * p.gradeAlphaScale).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    if (this._satOk && pl) {
      const ds = !pl.alive ? this._dd : (!pl.downed && pl.health > 0 && pl.health / pl.maxHealth < 0.3 ? 0.15 : 0);
      if (ds > 0.005) {
        ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(128,128,128,${ds.toFixed(3)})`; ctx.fillRect(0, 0, w, h);
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    if (p.vignetteAlpha > 0) {
      let va = p.vignetteAlpha;
      if (mapId === 'map3' && pl) {
        const hr = pl.maxHealth > 0 ? pl.health / pl.maxHealth : 1;
        va = Math.min(0.35, va * (1 + Math.min(1, (hr < 0.5 ? 0.5 - hr : 0) + (zc >= 10 ? 0.5 : 0)) * 0.1));
      }
      if (pl && pl.hitFlashTimer > 0) va *= 0.55;
      ctx.globalAlpha = va; ctx.drawImage(this._vc, 0, 0);
    }

    if (pl?.alive && !pl.downed && pl.health > 0 && pl.health / pl.maxHealth < 0.3) {
      ctx.globalAlpha = (0.06 + (0.5 + 0.5 * Math.sin(this._hp)) * 0.12) * (this.reducedMotion ? 0.5 : 1);
      ctx.drawImage(this._rc, 0, 0);
    }
    if (this._bb > 0) { ctx.globalAlpha = 0.22 * this._bb; ctx.drawImage(this._rc, 0, 0); }

    if (!this.isMobile && mapId === 'map3' && p.grainAlpha > 0) {
      if (!this._gPat) this._gPat = ctx.createPattern(this._gc, 'repeat');
      if (this._gPat) {
        this._gFr = (this._gFr + 1) & 3;
        if (this._gFr === 0) { this._gOx = (Math.random() * 64) | 0; this._gOy = (Math.random() * 64) | 0; }
        ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = p.grainAlpha;
        ctx.translate(-this._gOx, -this._gOy); ctx.fillStyle = this._gPat;
        ctx.fillRect(this._gOx, this._gOy, w + 64, h + 64); ctx.restore();
      }
    }

    if (this._kf > 0 && p.killFlashAlpha > 0) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = p.killFlashAlpha * (this._kf / 0.05);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
    ctx.imageSmoothingEnabled = false;
  }
}
