import { TILE_SIZE } from './world/biomes.js?v=9';
import { PLAYER_CLASSES, getPlayerSprite, normalizeDir } from './sprites.js?v=16';
import { WEAPONS, getWeaponDef, isWeaponId } from './weapons.js?v=16';

const MAX_STACK = 64;
const SINGLE_STACK = new Set(['wooden_axe', 'wooden_pickaxe', 'pistol', 'shotgun', 'ak_rifle', 'sniper']);
const ANGLE_DIRS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

export function vectorToDir8(dx, dy) {
  if (dx === 0 && dy === 0) return 's';
  const angle = Math.atan2(dy, dx);
  const idx = Math.round(angle / (Math.PI / 4));
  return ANGLE_DIRS[((idx % 8) + 8) % 8];
}

export function dir8ToVector(dir) {
  const d = normalizeDir(dir);
  const map = {
    e: { x: 1, y: 0 },
    se: { x: 0.707, y: 0.707 },
    s: { x: 0, y: 1 },
    sw: { x: -0.707, y: 0.707 },
    w: { x: -1, y: 0 },
    nw: { x: -0.707, y: -0.707 },
    n: { x: 0, y: -1 },
    ne: { x: 0.707, y: -0.707 },
  };
  return map[d] || map.s;
}

/**
 * Player entity: 24x24 8-direction sprite, 360° mouse aiming, weapons & ammo, reload, and hotbar.
 */
export class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.width = 24;
    this.height = 24;
    this.hitboxW = 10;
    this.hitboxH = 6;

    this.className = localStorage.getItem('tlr_class') || 'ranger';
    if (!PLAYER_CLASSES.includes(this.className)) this.className = 'ranger';

    this.speed = 74;
    this.dir = 's';
    this.aimAngle = 0; // radians (0 = east)
    this.moving = false;
    this.walkTimer = 0;
    this.idleTimer = 0;
    this.flyMode = false;

    this.health = 100;
    this.maxHealth = 100;
    this.armor = 50;
    this.maxArmor = 50;
    this.hunger = 20;
    this.maxHunger = 20;
    this.alive = true;
    this.hitFlashTimer = 0;
    this.deathTimer = 0;
    this.kills = 0;
    this.deaths = 0;
    this.selectedSlot = 0;

    this.hotbar = new Array(9).fill(null);

    // Per-weapon ammo store
    this.ammo = {};
    for (const def of Object.values(WEAPONS)) {
      if (def.category === 'gun') {
        this.ammo[def.id] = { mag: def.magSize, reserve: def.startReserve };
      }
    }

    // Combat / weapon state
    this.fireCooldown = 0;
    this.recoilOffset = 0;
    this.shootAnimTimer = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.reloadWeaponId = null;

    // Melee swing / action state
    this.swingTimer = 0;
    this.swingDuration = 0.16;
    this.actionCooldown = 0;

    // Default starter combat + survival loadout
    this._initDefaultLoadout();
  }

  _initDefaultLoadout() {
    // Every player spawns with ONLY a 9mm Pistol; advanced weapons & gear are looted from chests/crates!
    this.hotbar.fill(null);
    this.hotbar[0] = { id: 'pistol', count: 1 };
    this.selectedSlot = 0;
    for (const def of Object.values(WEAPONS)) {
      if (def.category === 'gun') {
        this.ammo[def.id] = {
          mag: def.magSize,
          reserve: def.id === 'pistol' ? 36 : def.magSize * 2,
        };
      }
    }
  }

  respawn(x, y) {
    this.x = x;
    this.y = y;
    this.alive = true;
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    this.hitFlashTimer = 0;
    this.deathTimer = 0;
    this.cancelReload();
    this._initDefaultLoadout();
  }

  cycleClass() {
    const idx = PLAYER_CLASSES.indexOf(this.className);
    this.className = PLAYER_CLASSES[(idx + 1) % PLAYER_CLASSES.length];
    localStorage.setItem('tlr_class', this.className);
    return this.className;
  }

  selectSlot(idx) {
    const clamped = ((idx % 9) + 9) % 9;
    if (clamped !== this.selectedSlot) {
      this.selectedSlot = clamped;
      this.cancelReload();
    }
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

  getHeldWeapon() {
    const held = this.getHeldItem();
    return held && isWeaponId(held.id) ? getWeaponDef(held.id) : null;
  }

  getAmmoState(weaponId) {
    return this.ammo[weaponId] || null;
  }

  getWeaponPivot() {
    return { x: this.x, y: this.y - 9 };
  }

  cancelReload() {
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.reloadWeaponId = null;
  }

  startReload(audio = null) {
    const w = this.getHeldWeapon();
    if (!w || w.category !== 'gun' || this.reloading) return false;
    const st = this.ammo[w.id];
    if (!st || st.mag >= w.magSize || st.reserve <= 0) return false;

    this.reloading = true;
    this.reloadWeaponId = w.id;
    this.reloadDuration = w.reloadTime;
    this.reloadTimer = w.reloadTime;
    if (audio) audio.play('reload_full', 0.92, 0.03, 120);
    return true;
  }

  _finishReload() {
    const wid = this.reloadWeaponId;
    const w = wid ? WEAPONS[wid] : null;
    const st = wid ? this.ammo[wid] : null;
    if (w && st) {
      const needed = w.magSize - st.mag;
      const loaded = Math.min(needed, st.reserve);
      st.mag += loaded;
      st.reserve -= loaded;
    }
    this.cancelReload();
  }

  tryFire(combat, camera, effects, audio = null) {
    const w = this.getHeldWeapon();
    if (!w || this.fireCooldown > 0 || this.reloading) return null;

    if (w.category === 'throwable') {
      const slot = this.getHeldItem();
      if (!slot || slot.count <= 0) return null;
      const pivot = this.getWeaponPivot();
      const res = combat.fireWeapon(pivot.x, pivot.y, this.aimAngle, w.id, 'local', null, audio, this);
      slot.count -= 1;
      if (slot.count <= 0) this.hotbar[this.selectedSlot] = null;
      this.fireCooldown = w.fireRate;
      this.shootAnimTimer = 0.14;
      return res;
    }

    const st = this.ammo[w.id];
    if (!st || st.mag <= 0) {
      if (audio) audio.play('dry_fire', 0.85, 0.04, 140);
      if (st && st.reserve > 0) {
        this.startReload(audio);
      } else if (effects) {
        effects.spawnFloatingText(this.x, this.y - 24, 'OUT OF AMMO', '#e67e73');
        this.fireCooldown = 0.35;
      }
      return null;
    }

    st.mag -= 1;
    this.fireCooldown = w.fireRate;
    this.recoilOffset = Math.min(6, this.recoilOffset + w.recoil);
    this.shootAnimTimer = 0.11;

    const pivot = this.getWeaponPivot();
    const res = combat.fireWeapon(pivot.x, pivot.y, this.aimAngle, w.id, 'local', null, audio, this);
    if (camera) camera.triggerShake(w.shake, 0.08);

    // Auto-reload when mag hits 0 and reserve remains
    if (st.mag === 0 && st.reserve > 0) {
      this.startReload(audio);
    }
    return res;
  }

  addItem(itemId, count = 1) {
    let remaining = count;
    const isSingle = SINGLE_STACK.has(itemId);
    const maxStack = isSingle ? 1 : MAX_STACK;

    if (!isSingle) {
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
        targetType === 'bush' ||
        targetType === 'prop'
      ) {
        return 20;
      }
      return 6;
    }
    if (id === 'wooden_pickaxe') {
      if (targetType === 'rock' || targetType === 'boulder' || targetType === 'brazier' || targetType === 'prop') {
        return 20;
      }
      return 7;
    }
    return 5;
  }

  getSwingCooldown() {
    const held = this.getHeldItem();
    if (held && (held.id === 'wooden_axe' || held.id === 'wooden_pickaxe')) return 0.26;
    return 0.36;
  }

  triggerSwing() {
    this.swingTimer = this.swingDuration;
    this.actionCooldown = this.getSwingCooldown();
  }

  aimAt(worldX, worldY) {
    const pivot = this.getWeaponPivot();
    const dx = worldX - pivot.x;
    const dy = worldY - pivot.y;
    if (dx !== 0 || dy !== 0) {
      this.aimAngle = Math.atan2(dy, dx);
      this.dir = vectorToDir8(dx, dy);
    }
  }

  faceToward(worldX, worldY) {
    this.aimAt(worldX, worldY);
  }

  getTargetTile(mouseWorld = null) {
    const cx = this.x;
    const cy = this.y - 6;

    if (mouseWorld) {
      const dist = Math.hypot(mouseWorld.x - cx, mouseWorld.y - cy);
      if (dist <= TILE_SIZE * 1.75) {
        return {
          tx: Math.floor(mouseWorld.x / TILE_SIZE),
          ty: Math.floor(mouseWorld.y / TILE_SIZE),
        };
      }
    }

    const reach = 14;
    const v = dir8ToVector(this.dir);
    return {
      tx: Math.floor((cx + v.x * reach) / TILE_SIZE),
      ty: Math.floor((cy + v.y * reach) / TILE_SIZE),
    };
  }

  update(dt, input, chunkManager) {
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (!this.alive) {
      this.deathTimer += dt;
      this.moving = false;
      return;
    }
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.actionCooldown > 0) this.actionCooldown = Math.max(0, this.actionCooldown - dt);
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.shootAnimTimer > 0) this.shootAnimTimer = Math.max(0, this.shootAnimTimer - dt);
    if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 24);
    this.idleTimer += dt * 2.2;

    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this._finishReload();
      }
    }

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
      if (!this.getHeldWeapon()) {
        this.dir = vectorToDir8(dx, dy);
        this.aimAngle = Math.atan2(dy, dx);
      }

      const len = Math.hypot(dx, dy);
      const speedMult = input.isDown('sprint') ? 1.42 : 1.0;
      const vx = (dx / len) * this.speed * speedMult * dt;
      const vy = (dy / len) * this.speed * speedMult * dt;

      if (this.flyMode) {
        this.x += vx * 2.4;
        this.y += vy * 2.4;
      } else {
        const hbX = this.getHitbox(this.x + vx, this.y);
        if (!chunkManager.isSolidAt(hbX.x, hbX.y, hbX.w, hbX.h)) this.x += vx;
        const hbY = this.getHitbox(this.x, this.y + vy);
        if (!chunkManager.isSolidAt(hbY.x, hbY.y, hbY.w, hbY.h)) this.y += vy;
      }

      this.walkTimer += dt * (input.isDown('sprint') ? 12 : 9);
    } else {
      this.walkTimer = 0;
    }
  }

  _drawHeldWeapon(ctx, sprites, camX, camY, weapon) {
    const heldSprite = sprites.weapons?.[weapon.id]?.held;
    if (!heldSprite) return;

    const pivot = this.getWeaponPivot();
    const px = Math.round(pivot.x - camX);
    const py = Math.round(pivot.y - camY);
    const aimLeft = Math.cos(this.aimAngle) < 0;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(this.aimAngle);
    if (aimLeft) ctx.scale(1, -1);

    // Slight reload tilt
    if (this.reloading) {
      ctx.rotate(-0.45);
    }

    const offsetX = 2 - this.recoilOffset;
    const offsetY = -8;
    ctx.drawImage(heldSprite, Math.round(offsetX), offsetY);
    ctx.restore();
  }

  draw(ctx, sprites, camX, camY) {
    const v = dir8ToVector(this.dir);
    const lungeX = this.swingTimer > 0 ? Math.round(v.x * 1.5) : 0;
    const lungeY = this.swingTimer > 0 ? Math.round(v.y * 1.5) : 0;

    const drawX = Math.round(this.x - 12 - camX) + lungeX;
    const drawY = Math.round(this.y - 22 - camY) + lungeY;

    // Soft ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 14, 0.44)';
    ctx.beginPath();
    ctx.ellipse(Math.round(this.x - camX), Math.round(this.y - 1 - camY), this.alive ? 6 : 8, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const hd = sprites.playerHitDeath?.[this.className] || sprites.playerHitDeath?.ranger;
    if (!this.alive) {
      if (hd?.death) {
        const dIdx = Math.min(3, Math.floor(this.deathTimer * 7));
        ctx.drawImage(hd.death[dIdx], drawX, drawY);
      }
      return;
    }

    const weapon = this.getHeldWeapon();
    const drawWeaponBehind = weapon && Math.sin(this.aimAngle) < -0.25;

    if (drawWeaponBehind) {
      this._drawHeldWeapon(ctx, sprites, camX, camY, weapon);
    }

    let sprite = null;
    if (this.hitFlashTimer > 0 && hd) {
      sprite = this.hitFlashTimer > 0.09 ? hd.hitFlash : hd.hitRecoil;
    } else {
      let state = 'idle';
      let frameIdx = Math.floor(this.idleTimer) % 2;
      if (this.reloading) {
        state = 'reload';
        frameIdx = 0;
      } else if (this.shootAnimTimer > 0) {
        state = 'shoot';
        frameIdx = 0;
      } else if (this.swingTimer > 0) {
        state = 'interact';
        frameIdx = 0;
      } else if (this.moving) {
        state = 'walk';
        frameIdx = Math.floor(this.walkTimer) % 4;
      } else if (weapon) {
        state = 'aim';
        frameIdx = 0;
      }
      sprite = getPlayerSprite(sprites, this.className, this.dir, state, frameIdx);
    }
    if (sprite) {
      ctx.drawImage(sprite, drawX, drawY);
    }

    if (weapon && !drawWeaponBehind) {
      this._drawHeldWeapon(ctx, sprites, camX, camY, weapon);
    }

    // Subtle reload progress bar above head
    if (this.reloading && this.reloadDuration > 0) {
      const progress = 1 - Math.max(0, this.reloadTimer / this.reloadDuration);
      const bx = Math.round(this.x - 9 - camX);
      const by = drawY - 4;
      ctx.fillStyle = 'rgba(10, 14, 18, 0.85)';
      ctx.fillRect(bx - 1, by - 1, 20, 4);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(bx, by, Math.round(18 * progress), 2);
    }

    // Subtle pixel swing arc during melee swingTimer
    if (this.swingTimer > 0) {
      const p = this.swingTimer / this.swingDuration;
      const ang = Math.atan2(v.y, v.x);
      ctx.save();
      ctx.globalAlpha = 0.72 * p;
      ctx.strokeStyle = '#f2e8cf';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(Math.round(this.x - camX), Math.round(this.y - 9 - camY), 10, ang - 0.65, ang + 0.65);
      ctx.stroke();
      ctx.restore();
    }
  }
}
