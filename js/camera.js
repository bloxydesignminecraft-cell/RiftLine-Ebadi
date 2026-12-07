import { GAME_CONFIG } from './config.js?v=30';

const ZOOM_KEYS = ['4x', '3x', '2x'];

/**
 * Fair-FOV pixel-art camera:
 * - Default logical viewport 214x120 (~25,680 sq units = 4x larger zoom area than old 426x240)
 *   so characters, weapons, loot drops, and effects are large, crisp, and easy to see on PC.
 * - Uncapped high-DPI scale (up to 32x) so 1080p, 1440p, and 4K monitors scale proportionally.
 * - Supports user-selectable zoom preset ('4x' default, '3x', '2x') in Pause -> Game settings.
 */
export class Camera {
  constructor(canvas, worldWidth, worldHeight) {
    this.canvas = canvas;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;

    const savedPreset = localStorage.getItem('tlr_zoom_preset');
    this.zoomPreset = ZOOM_KEYS.includes(savedPreset) ? savedPreset : '4x';

    this.x = 0;
    this.y = 0;
    this.viewWidth = GAME_CONFIG.camera.baseWidth;
    this.viewHeight = GAME_CONFIG.camera.baseHeight;
    this.scale = 6;

    this.shakeTime = 0;
    this.shakeDuration = 0;
    this.shakeIntensity = 0;

    this.recoilX = 0;
    this.recoilY = 0;
    this.recoilTime = 0;
    this.recoilDuration = 0;
    this.visualHoldTimer = 0;
    this.lookAheadX = 0;
    this.lookAheadY = 0;

    this.resize();
  }

  getPresetDef() {
    const presets = GAME_CONFIG.camera.presets || {};
    return presets[this.zoomPreset] || {
      label: '4X (DEFAULT)',
      baseWidth: GAME_CONFIG.camera.baseWidth,
      baseHeight: GAME_CONFIG.camera.baseHeight,
    };
  }

  setZoomPreset(key) {
    if (!ZOOM_KEYS.includes(key)) return this.getPresetDef();
    this.zoomPreset = key;
    localStorage.setItem('tlr_zoom_preset', key);
    this.resize();
    return this.getPresetDef();
  }

  cycleZoomPreset() {
    const idx = (ZOOM_KEYS.indexOf(this.zoomPreset) + 1) % ZOOM_KEYS.length;
    return this.setZoomPreset(ZOOM_KEYS[idx]);
  }

  resize() {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    const vh = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));

    const preset = this.getPresetDef();
    const targetArea = preset.baseWidth * preset.baseHeight;
    const rawScale = Math.sqrt((vw * vh) / targetArea);
    this.scale = Math.max(1.5, Math.min(32, rawScale));

    this.viewWidth = Math.max(110, Math.round(vw / this.scale));
    this.viewHeight = Math.max(90, Math.round(vh / this.scale));

    this.canvas.width = this.viewWidth;
    this.canvas.height = this.viewHeight;
    this.canvas.style.width = `${vw}px`;
    this.canvas.style.height = `${vh}px`;

    const ctx = this.canvas.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;

    this.clamp();
  }

  centerOn(worldX, worldY) {
    this.x = worldX - this.viewWidth / 2;
    this.y = worldY - this.viewHeight / 2;
    this.clamp();
  }

  follow(target, dt) {
    const targetX = target.x + this.lookAheadX - this.viewWidth / 2;
    const targetY = target.y + this.lookAheadY - this.viewHeight / 2;
    const lerp = 1 - Math.exp(-12 * dt);
    this.x += (targetX - this.x) * lerp;
    this.y += (targetY - this.y) * lerp;
    this.clamp();

    if (this.visualHoldTimer > 0) {
      this.visualHoldTimer = Math.max(0, this.visualHoldTimer - dt);
      return;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime <= 0) this.shakeIntensity = 0;
    }
    if (this.recoilTime > 0) {
      this.recoilTime = Math.max(0, this.recoilTime - dt);
    }
  }

  triggerShake(intensity = 1.5, duration = 0.1) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = duration;
    this.shakeTime = duration;
  }

  triggerRecoil(rx, ry, duration = 0.065) {
    this.recoilX = rx;
    this.recoilY = ry;
    this.recoilDuration = duration;
    this.recoilTime = duration;
  }

  triggerVisualHold(duration = 0.04) {
    this.visualHoldTimer = Math.max(this.visualHoldTimer, Math.min(0.05, duration));
  }

  setLookAhead(lx, ly) {
    this.lookAheadX = lx;
    this.lookAheadY = ly;
  }

  pan(dx, dy) {
    this.x += dx;
    this.y += dy;
    this.clamp();
  }

  clamp() {
    const maxX = Math.max(0, this.worldWidth - this.viewWidth);
    const maxY = Math.max(0, this.worldHeight - this.viewHeight);
    if (this.worldWidth <= this.viewWidth) {
      this.x = -(this.viewWidth - this.worldWidth) / 2;
    } else {
      this.x = Math.max(0, Math.min(maxX, this.x));
    }
    if (this.worldHeight <= this.viewHeight) {
      this.y = -(this.viewHeight - this.worldHeight) / 2;
    } else {
      this.y = Math.max(0, Math.min(maxY, this.y));
    }
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width / this.viewWidth;
    const scaleY = rect.height / this.viewHeight;
    const px = (clientX - rect.left) / (scaleX || this.scale);
    const py = (clientY - rect.top) / (scaleY || this.scale);
    return {
      x: px + this.snapX,
      y: py + this.snapY,
    };
  }

  get _shakeOffsetX() {
    if (this.shakeTime <= 0 || this.shakeDuration <= 0) return 0;
    const mag = this.shakeIntensity * (this.shakeTime / this.shakeDuration);
    return Math.round((Math.random() * 2 - 1) * mag);
  }

  get _shakeOffsetY() {
    if (this.shakeTime <= 0 || this.shakeDuration <= 0) return 0;
    const mag = this.shakeIntensity * (this.shakeTime / this.shakeDuration);
    return Math.round((Math.random() * 2 - 1) * mag);
  }

  get _recoilOffsetX() {
    if (this.recoilTime <= 0 || this.recoilDuration <= 0) return 0;
    return Math.round(this.recoilX * (this.recoilTime / this.recoilDuration));
  }

  get _recoilOffsetY() {
    if (this.recoilTime <= 0 || this.recoilDuration <= 0) return 0;
    return Math.round(this.recoilY * (this.recoilTime / this.recoilDuration));
  }

  get snapX() {
    return Math.round(this.x) + this._shakeOffsetX + this._recoilOffsetX;
  }

  get snapY() {
    return Math.round(this.y) + this._shakeOffsetY + this._recoilOffsetY;
  }
}
