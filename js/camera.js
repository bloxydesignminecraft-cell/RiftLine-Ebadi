import { GAME_CONFIG } from './config.js?v=20';

/**
 * Fair-FOV pixel-art camera:
 * - Maintains a consistent logical world area (~320x180 = 57,600 sq units) across all devices
 *   so large monitors do not gain an unfair field-of-view advantage over phones (الف-۹).
 * - Uses visualViewport and removes the old 160px minimum width clamp so portrait phones
 *   render cleanly edge-to-edge without horizontal clipping (الف-۴).
 */
export class Camera {
  constructor(canvas, worldWidth, worldHeight) {
    this.canvas = canvas;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;

    this.x = 0;
    this.y = 0;
    this.viewWidth = GAME_CONFIG.camera.baseWidth;
    this.viewHeight = GAME_CONFIG.camera.baseHeight;
    this.scale = 3;

    this.shakeTime = 0;
    this.shakeDuration = 0;
    this.shakeIntensity = 0;

    this.resize();
  }

  resize() {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    const vh = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));

    const targetArea = GAME_CONFIG.camera.baseWidth * GAME_CONFIG.camera.baseHeight; // 57,600
    // Constant logical world area across every aspect ratio & screen resolution
    const rawScale = Math.sqrt((vw * vh) / targetArea);
    this.scale = Math.max(1.5, Math.min(8, rawScale));

    this.viewWidth = Math.max(120, Math.round(vw / this.scale));
    this.viewHeight = Math.max(120, Math.round(vh / this.scale));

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
    const targetX = target.x - this.viewWidth / 2;
    const targetY = target.y - this.viewHeight / 2;
    const lerp = 1 - Math.exp(-12 * dt);
    this.x += (targetX - this.x) * lerp;
    this.y += (targetY - this.y) * lerp;
    this.clamp();

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }
  }

  triggerShake(intensity = 1.5, duration = 0.1) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = duration;
    this.shakeTime = duration;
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

  get snapX() {
    return Math.round(this.x) + this._shakeOffsetX;
  }

  get snapY() {
    return Math.round(this.y) + this._shakeOffsetY;
  }
}
