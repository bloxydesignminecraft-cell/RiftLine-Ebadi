import { TILE_SIZE } from './world/biomes.js?v=5';

const MAX_STACK = 64;
const TOOLS = new Set(['wooden_axe', 'wooden_pickaxe']);

/**
 * Player entity: 4-direction sprite, 8-way movement, hotbar, and tool swing/targeting.
 */
export class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.width = 16;
    this.height = 20;
    this.hitboxW = 10;
    this.hitboxH = 6;

    this.speed = 68;
    this.dir = 'down';
    this.moving = false;
    this.walkTimer = 0;
    this.flyMode = false;

    this.health = 20;
    this.maxHealth = 20;
    this.hunger = 20;
    this.maxHunger = 20;
    this.selectedSlot = 0;

    this.hotbar = new Array(9).fill(null);

    // Swing / action state
    this.swingTimer = 0;
    this.swingDuration = 0.16;
    this.actionCooldown = 0;
  }

  getHitbox(nx = this.x, ny = this.y) {
    return {
      x: nx - this.hitboxW / 2,
      y: ny - this.hitboxH,
      w: this.hitboxW,
      h: this.hitboxH,
    };
  }

  getSortY() {
    return this.y;
  }

  getHeldItem() {
    return this.hotbar[this.selectedSlot] || null;
  }

  addItem(itemId, count = 1) {
    let remaining = count;
    const isTool = TOOLS.has(itemId);
    const maxStack = isTool ? 1 : MAX_STACK;

    if (!isTool) {
      for (let i = 0; i < this.hotbar.length && remaining > 0; i++) {
        const slot = this.hotbar[i];
        if (slot && slot.id === itemId && slot.count < maxStack) {
          const add = Math.min(remaining, maxStack - slot.count);
          slot.count += add;
          remaining -= add;
        }
      }
    }

    for (let i = 0; i < this.hotbar.length && remaining > 0; i++) {
      if (!this.hotbar[i]) {
        const add = Math.min(remaining, maxStack);
        this.hotbar[i] = { id: itemId, count: add };
        remaining -= add;
      }
    }

    return count - remaining;
  }

  getToolDamage(targetType) {
    const held = this.getHeldItem();
    const id = held ? held.id : null;
    if (id === 'wooden_axe') {
      if (
        targetType === 'tree' ||
        targetType === 'dead_tree' ||
        targetType === 'stump' ||
        targetType === 'driftwood' ||
        targetType === 'log_mossy' ||
        targetType === 'bush'
      ) {
        return 20;
      }
      return 6;
    }
    if (id === 'wooden_pickaxe') {
      if (targetType === 'rock' || targetType === 'boulder' || targetType === 'brazier') return 20;
      return 7;
    }
    return 5;
  }

  getSwingCooldown() {
    const held = this.getHeldItem();
    if (held && TOOLS.has(held.id)) return 0.26;
    return 0.36;
  }

  triggerSwing() {
    this.swingTimer = this.swingDuration;
    this.actionCooldown = this.getSwingCooldown();
  }

  faceToward(worldX, worldY) {
    const dx = worldX - this.x;
    const dy = worldY - (this.y - 4);
    if (Math.abs(dx) >= Math.abs(dy)) {
      this.dir = dx < 0 ? 'left' : 'right';
    } else {
      this.dir = dy < 0 ? 'up' : 'down';
    }
  }

  getTargetTile(mouseWorld = null) {
    const cx = this.x;
    const cy = this.y - 4;

    if (mouseWorld) {
      const dist = Math.hypot(mouseWorld.x - cx, mouseWorld.y - cy);
      if (dist <= TILE_SIZE * 1.65) {
        return {
          tx: Math.floor(mouseWorld.x / TILE_SIZE),
          ty: Math.floor(mouseWorld.y / TILE_SIZE),
        };
      }
    }

    const reach = 14;
    let ox = 0;
    let oy = 0;
    if (this.dir === 'up') oy = -reach;
    else if (this.dir === 'down') oy = reach;
    else if (this.dir === 'left') ox = -reach;
    else if (this.dir === 'right') ox = reach;

    return {
      tx: Math.floor((cx + ox) / TILE_SIZE),
      ty: Math.floor((cy + oy) / TILE_SIZE),
    };
  }

  update(dt, input, chunkManager) {
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.actionCooldown > 0) this.actionCooldown = Math.max(0, this.actionCooldown - dt);

    let dx = 0;
    let dy = 0;
    if (input.virtualMove) {
      dx = input.virtualMove.x;
      dy = input.virtualMove.y;
    } else {
      if (input.isDown('up')) dy -= 1;
      if (input.isDown('down')) dy += 1;
      if (input.isDown('left')) dx -= 1;
      if (input.isDown('right')) dx += 1;
    }

    this.moving = dx !== 0 || dy !== 0;

    if (this.moving) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        this.dir = dx < 0 ? 'left' : 'right';
      } else {
        this.dir = dy < 0 ? 'up' : 'down';
      }

      const len = Math.hypot(dx, dy);
      const speedMult = input.isDown('sprint') ? 1.45 : 1.0;
      const vx = (dx / len) * this.speed * speedMult * dt;
      const vy = (dy / len) * this.speed * speedMult * dt;

      if (this.flyMode) {
        this.x += vx * 2.2;
        this.y += vy * 2.2;
      } else {
        const hbX = this.getHitbox(this.x + vx, this.y);
        if (!chunkManager.isSolidAt(hbX.x, hbX.y, hbX.w, hbX.h)) this.x += vx;
        const hbY = this.getHitbox(this.x, this.y + vy);
        if (!chunkManager.isSolidAt(hbY.x, hbY.y, hbY.w, hbY.h)) this.y += vy;
      }

      this.walkTimer += dt * (input.isDown('sprint') ? 11 : 8);
    } else {
      this.walkTimer = 0;
    }
  }

  draw(ctx, sprites, camX, camY) {
    // 1px swing lunge toward facing direction
    let lungeX = 0;
    let lungeY = 0;
    if (this.swingTimer > 0) {
      if (this.dir === 'left') lungeX = -1;
      else if (this.dir === 'right') lungeX = 1;
      else if (this.dir === 'up') lungeY = -1;
      else lungeY = 1;
    }

    const drawX = Math.round(this.x - this.width / 2 - camX) + lungeX;
    const drawY = Math.round(this.y - this.height - camY) + lungeY;

    // Soft ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(8, 12, 14, 0.42)';
    ctx.beginPath();
    ctx.ellipse(Math.round(this.x - camX), Math.round(this.y - 1 - camY), 5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    let frameIdx = 0;
    if (this.moving) {
      frameIdx = Math.floor(this.walkTimer) % 2 === 0 ? 1 : 2;
    }
    const sprite = sprites.player[this.dir][frameIdx];
    ctx.drawImage(sprite, drawX, drawY);

    // Subtle pixel swing arc during swingTimer
    if (this.swingTimer > 0) {
      const p = this.swingTimer / this.swingDuration;
      ctx.save();
      ctx.globalAlpha = 0.7 * p;
      ctx.fillStyle = '#f2e8cf';
      const cx = Math.round(this.x - camX);
      const cy = Math.round(this.y - 6 - camY);
      if (this.dir === 'right') ctx.fillRect(cx + 6, cy - 4, 2, 8);
      else if (this.dir === 'left') ctx.fillRect(cx - 8, cy - 4, 2, 8);
      else if (this.dir === 'down') ctx.fillRect(cx - 4, cy + 5, 8, 2);
      else if (this.dir === 'up') ctx.fillRect(cx - 4, cy - 9, 8, 2);
      ctx.restore();
    }
  }
}
