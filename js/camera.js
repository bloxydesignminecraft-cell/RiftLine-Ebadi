/**
 * Integer-snapped pixel-art camera with 3x-4x integer scaling,
 * full-window viewport coverage, and world-bounds clamping.
 */
export class Camera {
  constructor(canvas, worldWidth, worldHeight) {
    this.canvas = canvas;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;

    this.x = 0;
    this.y = 0;
    this.viewWidth = 320;
    this.viewHeight = 180;
    this.scale = 4;

    this.shakeTime = 0;
    this.shakeDuration = 0;
    this.shakeIntensity = 0;

    this.resize();
  }

  resize() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 3x-4x integer zoom so 16x16 tiles and the player are clearly visible
    const fitScale = Math.floor(Math.min(vw / 320, vh / 180));
    this.scale = Math.max(3, Math.min(4, fitScale));

    this.viewWidth = Math.max(160, Math.ceil(vw / this.scale));
    this.viewHeight = Math.max(120, Math.ceil(vh / this.scale));

    this.canvas.width = this.viewWidth;
    this.canvas.height = this.viewHeight;
    this.canvas.style.width = `${this.viewWidth * this.scale}px`;
    this.canvas.style.height = `${this.viewHeight * this.scale}px`;

    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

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
    this.x = Math.max(0, Math.min(maxX, this.x));
    this.y = Math.max(0, Math.min(maxY, this.y));
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = (clientX - rect.left) / this.scale;
    const py = (clientY - rect.top) / this.scale;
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

  /** Integer-snapped top-left camera coordinates */
  get snapX() {
    return Math.round(this.x) + this._shakeOffsetX;
  }

  get snapY() {
    return Math.round(this.y) + this._shakeOffsetY;
  }
}
