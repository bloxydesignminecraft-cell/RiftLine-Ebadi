import { GAME_CONFIG } from './config.js?v=30';
import { PLAYER_CLASSES, getPlayerSprite, normalizeDir } from './sprites.js?v=30';
import { WEAPONS, getWeaponDef, isWeaponId } from './weapons.js?v=30';

const BASE_MAX_STACK = 12;
const SINGLE_STACK = new Set([
  'pistol', 'revolver', 'shotgun', 'double_barrel', 'smg',
  'assault_rifle', 'ak_rifle', 'sniper', 'hunting_rifle',
  'bow', 'crossbow', 'knife', 'axe',
]);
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
 * Player entity: 24x24 8-direction sprite, analog movement, sprint stamina,
 * 360° aiming, spawn shield, downed/revive state, server-synced loadout,
 * and REAL active gear & tactical item buffs.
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
    this.aimAngle = 0;
    this.moving = false;
    this.isSprinting = false;
    this.walkTimer = 0;
    this.idleTimer = 0;
    this.flyMode = false;

    // Sprint stamina
    this.stamina = GAME_CONFIG.sprint.maxStamina;
    this.maxStamina = GAME_CONFIG.sprint.maxStamina;
    this.staminaRegenDelay = 0;
    this.exhausted = false;

    this.health = 100;
    this.maxHealth = 100;
    this.armor = 50;
    this.maxArmor = 50;
    this.alive = true;
    this.downed = false;
    this.reviveProgress = 0;
    this.shieldTimer = 0;

    // Active timed item buffs & persistent gear (until death)
    this.stimTimer = 0;
    this.gasMaskTimer = 0;
    this.nightVisionTimer = 0;
    this.regenTimer = 0;
    this.regenRate = GAME_CONFIG.loot.antisepticRegenPerSec || 3;
    this.traumaTimer = 0;
    this.hasHelmet = false;
    this.hasKevlar = false;
    this.hasAmmoBelt = false;
    this.backpackLevel = 0;

    this.hitFlashTimer = 0;
    this.hitShakeTimer = 0;
    this.deathTimer = 0;

    // Scoring stats
    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.streak = 0;
    this.zombieKills = 0;

    this.selectedSlot = 0;
    this.hotbar = new Array(9).fill(null);
    this.ammo = {};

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
    this.onReloadComplete = null;

    this._initDefaultLoadout();
  }

  _initDefaultLoadout() {
    this.hotbar.fill(null);
    this.hotbar[0] = { id: 'pistol', count: 1 };
    this.selectedSlot = 0;
    for (const def of Object.values(WEAPONS)) {
      if (def.category === 'gun') {
        this.ammo[def.id] = {
          mag: def.magSize,
          reserve: def.startReserve,
        };
      }
    }
  }

  _resetGearAndBuffs() {
    this.maxHealth = 100;
    this.maxArmor = 50;
    this.stimTimer = 0;
    this.gasMaskTimer = 0;
    this.nightVisionTimer = 0;
    this.regenTimer = 0;
    this.traumaTimer = 0;
    this.hasHelmet = false;
    this.hasKevlar = false;
    this.hasAmmoBelt = false;
    this.backpackLevel = 0;
  }

  respawn(x, y, shieldSec = GAME_CONFIG.ffa.spawnShieldSec) {
    this.x = x;
    this.y = y;
    this.alive = true;
    this.downed = false;
    this.reviveProgress = 0;
    this._resetGearAndBuffs();
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.shieldTimer = Math.max(0, shieldSec);
    this.hitFlashTimer = 0;
    this.hitShakeTimer = 0;
    this.deathTimer = 0;
    this.cancelReload();
    this._initDefaultLoadout();
  }

  syncFromServer(msg) {
    if (msg.maxHp !== undefined) this.maxHealth = msg.maxHp;
    if (msg.hp !== undefined) this.health = msg.hp;
    if (msg.maxArmor !== undefined) this.maxArmor = msg.maxArmor;
    if (msg.armor !== undefined) this.armor = msg.armor;
    if (msg.score !== undefined) this.score = msg.score;
    if (msg.kills !== undefined) this.kills = msg.kills;
    if (msg.deaths !== undefined) this.deaths = msg.deaths;
    if (msg.streak !== undefined) this.streak = msg.streak;
    if (msg.zombieKills !== undefined) this.zombieKills = msg.zombieKills;

    // Sync equipped gear & remaining buff durations
    if (msg.hasHelmet !== undefined) this.hasHelmet = Boolean(msg.hasHelmet);
    if (msg.hasKevlar !== undefined) this.hasKevlar = Boolean(msg.hasKevlar);
    if (msg.hasAmmoBelt !== undefined) this.hasAmmoBelt = Boolean(msg.hasAmmoBelt);
    if (msg.backpackLevel !== undefined) this.backpackLevel = Number(msg.backpackLevel) || 0;
    if (typeof msg.stimMs === 'number') this.stimTimer = Math.max(0, msg.stimMs / 1000);
    if (typeof msg.gasMaskMs === 'number') this.gasMaskTimer = Math.max(0, msg.gasMaskMs / 1000);
    if (typeof msg.nightVisionMs === 'number') this.nightVisionTimer = Math.max(0, msg.nightVisionMs / 1000);
    if (typeof msg.regenMs === 'number') this.regenTimer = Math.max(0, msg.regenMs / 1000);
    if (typeof msg.traumaMs === 'number') this.traumaTimer = Math.max(0, msg.traumaMs / 1000);

    if (msg.ammo && typeof msg.ammo === 'object') {
      for (const [wid, st] of Object.entries(msg.ammo)) {
        if (this.ammo[wid]) {
          this.ammo[wid].mag = st.mag;
          this.ammo[wid].reserve = st.reserve;
        }
      }
    }

    if (Array.isArray(msg.weapons)) {
      for (const wid of msg.weapons) {
        if (!this.hasItem(wid)) {
          this.addItem(wid, 1);
        }
      }
      for (let i = 0; i < this.hotbar.length; i++) {
        const s = this.hotbar[i];
        if (s && s.id !== 'grenade' && WEAPONS[s.id] && !msg.weapons.includes(s.id)) {
          this.hotbar[i] = null;
        }
      }
    }

    if (typeof msg.grenades === 'number') {
      const gIdx = this.hotbar.findIndex((s) => s && s.id === 'grenade');
      if (msg.grenades > 0) {
        if (gIdx >= 0) this.hotbar[gIdx].count = msg.grenades;
        else this.addItem('grenade', msg.grenades);
      } else if (gIdx >= 0) {
        this.hotbar[gIdx] = null;
      }
    }
  }

  getMaxGrenades() {
    return this.backpackLevel > 0 ? GAME_CONFIG.loot.backpackMaxGrenades || 16 : BASE_MAX_STACK;
  }

  getReloadMultiplier() {
    let mult = 1.0;
    if (this.hasAmmoBelt) mult *= GAME_CONFIG.loot.ammoBeltReloadMult || 0.70;
    if (this.stimTimer > 0) mult *= GAME_CONFIG.loot.stimpakReloadMult || 0.80;
    return Math.max(0.45, mult);
  }

  /**
   * Apply incoming damage in offline mode using all real item protections:
   * - Combat Helmet: -15% incoming damage
   * - Trauma Pouch buffer: -25% incoming damage for 4s
   * - Gas Mask: -75% Spitter Acid damage, -45% Grenade blast damage
   * - Kevlar Vest: 70% armor absorption instead of 50%
   */
  applyIncomingDamage(rawDmg, damageType = 'bullet') {
    let dmg = rawDmg;
    if (this.hasHelmet) {
      dmg *= 1 - (GAME_CONFIG.loot.helmetDamageReduction || 0.15);
    }
    if (this.traumaTimer > 0) {
      dmg *= 1 - (GAME_CONFIG.loot.traumaResistReduction || 0.25);
    }
    if (this.gasMaskTimer > 0) {
      if (damageType === 'spitter_acid') {
        dmg *= 1 - (GAME_CONFIG.loot.gasMaskAcidReduction || 0.75);
      } else if (damageType === 'grenade') {
        dmg *= 1 - (GAME_CONFIG.loot.gasMaskBlastReduction || 0.45);
      }
    }
    dmg = Math.max(1, Math.round(dmg));

    let armorAbsorb = 0;
    if (this.armor > 0) {
      const absorbRatio = this.hasKevlar ? GAME_CONFIG.loot.kevlarAbsorbRatio || 0.70 : 0.50;
      armorAbsorb = Math.min(this.armor, Math.ceil(dmg * absorbRatio));
      this.armor = Math.max(0, this.armor - armorAbsorb);
    }
    const hpDmg = Math.max(1, dmg - armorAbsorb);
    this.health = Math.max(0, this.health - hpDmg);
    return { totalDmg: dmg, hpDmg, armorAbsorb };
  }

  hasItem(itemId) {
    return this.hotbar.some((s) => s && s.id === itemId && s.count > 0);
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

    const effReload = w.reloadTime * this.getReloadMultiplier();
    this.reloading = true;
    this.reloadWeaponId = w.id;
    this.reloadDuration = effReload;
    this.reloadTimer = effReload;
    if (audio) audio.play('reload_full', 0.9, 0.03, 120);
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
      if (this.onReloadComplete) this.onReloadComplete(wid);
    }
    this.cancelReload();
  }

  tryFire(combat, camera, effects, audio = null, juice = null) {
    if (!this.alive || this.downed) return null;
    const w = this.getHeldWeapon();
    if (!w || this.fireCooldown > 0 || this.reloading) return null;

    if (w.category === 'melee') {
      this.triggerSwing();
      const stimRate = this.stimTimer > 0 ? 0.82 : 1.0;
      this.fireCooldown = w.fireRate * stimRate;
      this.shootAnimTimer = 0.14;
      if (audio) audio.play('weapon_draw', 0.65, 0.08);
      return { type: 'melee', weaponId: w.id, x: this.x, y: this.y, angle: this.aimAngle, range: w.range || 28, damage: w.damage || 24 };
    }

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
    let spreadMult = this.isSprinting ? GAME_CONFIG.sprint.spreadMult : 1.0;
    if (this.nightVisionTimer > 0) {
      spreadMult *= GAME_CONFIG.loot.nightVisionSpreadMult || 0.80;
    }
    const res = combat.fireWeapon(pivot.x, pivot.y, this.aimAngle, w.id, 'local', null, audio, this, spreadMult);
    const handledByJuice = juice && res && juice.onShoot(w.id, res.muzzleX, res.muzzleY, this.aimAngle, camera, true);
    if (camera && !handledByJuice) camera.triggerShake(w.shake, 0.08);

    if (st.mag === 0 && st.reserve > 0) {
      this.startReload(audio);
    }
    return res;
  }

  addItem(itemId, count = 1) {
    let remaining = count;
    const isSingle = SINGLE_STACK.has(itemId);
    const maxStack = isSingle ? 1 : itemId === 'grenade' ? this.getMaxGrenades() : BASE_MAX_STACK;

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

  triggerSwing() {
    this.swingTimer = this.swingDuration;
    this.actionCooldown = 0.34;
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

  aimAngleDirect(angle) {
    this.aimAngle = angle;
    this.dir = vectorToDir8(Math.cos(angle), Math.sin(angle));
  }

  update(dt, input, chunkManager, isOnline = false) {
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.hitShakeTimer > 0) this.hitShakeTimer = Math.max(0, this.hitShakeTimer - dt);
    if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    if (this.stimTimer > 0) this.stimTimer = Math.max(0, this.stimTimer - dt);
    if (this.gasMaskTimer > 0) this.gasMaskTimer = Math.max(0, this.gasMaskTimer - dt);
    if (this.nightVisionTimer > 0) this.nightVisionTimer = Math.max(0, this.nightVisionTimer - dt);
    if (this.traumaTimer > 0) this.traumaTimer = Math.max(0, this.traumaTimer - dt);

    if (this.regenTimer > 0) {
      this.regenTimer = Math.max(0, this.regenTimer - dt);
      if (!isOnline && this.alive && !this.downed && this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, this.health + this.regenRate * dt);
      }
    }

    if (!this.alive || this.downed) {
      this.deathTimer += dt;
      this.moving = false;
      this.isSprinting = false;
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
    let analogMag = 1;
    if (input.virtualMove) {
      dx = input.virtualMove.x;
      dy = input.virtualMove.y;
      analogMag = Math.min(1, Math.hypot(dx, dy));
    } else {
      if (input.isDown('up')) dy -= 1;
      if (input.isDown('down')) dy += 1;
      if (input.isDown('left')) dx -= 1;
      if (input.isDown('right')) dx += 1;
    }

    this.moving = dx !== 0 || dy !== 0;

    // Sprint stamina logic (Stimpak gives zero stamina drain; Gas Mask gives 1.5x stamina regen)
    const sprintCfg = GAME_CONFIG.sprint;
    const stimActive = this.stimTimer > 0;
    const wantsSprint = this.moving && input.isDown('sprint') && (!this.exhausted || stimActive) && (this.stamina > 0 || stimActive);
    if (wantsSprint) {
      this.isSprinting = true;
      if (!stimActive) {
        this.stamina = Math.max(0, this.stamina - sprintCfg.drainPerSec * dt);
        this.staminaRegenDelay = sprintCfg.regenDelay;
        if (this.stamina <= 0) {
          this.exhausted = true;
          this.isSprinting = false;
        }
      } else {
        this.stamina = this.maxStamina;
        this.exhausted = false;
      }
    } else {
      this.isSprinting = false;
      if (this.staminaRegenDelay > 0 && !stimActive) {
        this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
      } else if (this.stamina < this.maxStamina) {
        const maskRegenMult = this.gasMaskTimer > 0 ? GAME_CONFIG.loot.gasMaskStaminaRegenMult || 1.5 : 1.0;
        this.stamina = Math.min(this.maxStamina, this.stamina + sprintCfg.regenPerSec * maskRegenMult * dt);
        if (this.exhausted && this.stamina >= sprintCfg.exhaustedThreshold) {
          this.exhausted = false;
        }
      }
    }

    if (this.moving) {
      if (!this.getHeldWeapon() && !input.virtualAim.active) {
        this.dir = vectorToDir8(dx, dy);
        this.aimAngle = Math.atan2(dy, dx);
      }

      const len = Math.hypot(dx, dy) || 1;
      const stimMult = stimActive ? GAME_CONFIG.loot.stimpakSpeedMult || 1.22 : 1.0;
      const speedMult = (this.isSprinting ? sprintCfg.speedMult : 1.0) * stimMult * analogMag;
      const vx = (dx / len) * this.speed * speedMult * dt;
      const vy = (dy / len) * this.speed * speedMult * dt;

      if (this.flyMode) {
        this.x += vx * 2.4;
        this.y += vy * 2.4;
      } else if (chunkManager) {
        const hbX = this.getHitbox(this.x + vx, this.y);
        if (!chunkManager.isSolidAt(hbX.x, hbX.y, hbX.w, hbX.h)) this.x += vx;
        const hbY = this.getHitbox(this.x, this.y + vy);
        if (!chunkManager.isSolidAt(hbY.x, hbY.y, hbY.w, hbY.h)) this.y += vy;
      }

      this.walkTimer += dt * (this.isSprinting ? 12 : 9) * Math.max(0.45, analogMag);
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
    if (this.reloading) ctx.rotate(-0.45);
    ctx.drawImage(heldSprite, Math.round(2 - this.recoilOffset), -8);
    ctx.restore();
  }

  draw(ctx, sprites, camX, camY, animTime = 0) {
    const v = dir8ToVector(this.dir);
    const lungeX = this.swingTimer > 0 ? Math.round(v.x * 1.5) : 0;
    const lungeY = this.swingTimer > 0 ? Math.round(v.y * 1.5) : 0;
    const shakeX = this.hitShakeTimer > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;

    const drawX = Math.round(this.x - 12 - camX) + lungeX + shakeX;
    const drawY = Math.round(this.y - 22 - camY) + lungeY;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 14, 0.44)';
    ctx.beginPath();
    ctx.ellipse(Math.round(this.x - camX), Math.round(this.y - 1 - camY), this.alive && !this.downed ? 6 : 8, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const hd = sprites.playerHitDeath?.[this.className] || sprites.playerHitDeath?.ranger;

    if (!this.alive || this.downed) {
      if (hd?.death) {
        const dIdx = this.downed ? 2 : Math.min(3, Math.floor(this.deathTimer * 7));
        ctx.drawImage(hd.death[dIdx], drawX, drawY);
      }
      if (this.downed) {
        const bx = Math.round(this.x - camX);
        const by = drawY - 4;
        ctx.save();
        ctx.font = '8px "Minecraftia", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.9)';
        ctx.fillText('DOWNED', bx + 1, by + 1);
        ctx.fillStyle = '#ff6b6b';
        ctx.fillText('DOWNED', bx, by);
        if (this.reviveProgress > 0) {
          ctx.fillStyle = 'rgba(0,0,0,0.8)';
          ctx.fillRect(bx - 12, by + 2, 24, 4);
          ctx.fillStyle = '#58e076';
          ctx.fillRect(bx - 11, by + 3, Math.round(22 * this.reviveProgress), 2);
        }
        ctx.restore();
      }
      return;
    }

    // Spawn shield blink & ring
    const shielded = this.shieldTimer > 0;
    const blinkAlpha = shielded && Math.sin(animTime * 22) > 0 ? 0.55 : 1.0;

    ctx.save();
    ctx.globalAlpha = blinkAlpha;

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

    ctx.restore();

    if (shielded) {
      ctx.save();
      ctx.strokeStyle = 'rgba(79, 210, 255, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(this.x - camX), Math.round(this.y - 10 - camY), 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (this.stimTimer > 0) {
      // Subtle emerald adrenaline aura while Stimpak is active
      ctx.save();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(this.x - camX), Math.round(this.y - 10 - camY), 10 + Math.sin(animTime * 12) * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Reload progress bar above head
    if (this.reloading && this.reloadDuration > 0) {
      const progress = 1 - Math.max(0, this.reloadTimer / this.reloadDuration);
      const bx = Math.round(this.x - 9 - camX);
      const by = drawY - 4;
      ctx.fillStyle = 'rgba(10, 14, 18, 0.85)';
      ctx.fillRect(bx - 1, by - 1, 20, 4);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(bx, by, Math.round(18 * progress), 2);
    }

    // Melee swing arc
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
