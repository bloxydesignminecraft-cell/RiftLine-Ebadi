import { GAME_CONFIG } from './config.js?v=25';

export const WEAPONS = GAME_CONFIG.weapons;

export function isWeaponId(id) {
  return Boolean(id && WEAPONS[id]);
}

export function getWeaponDef(id) {
  return WEAPONS[id] || null;
}

/**
 * Manages bullets, tracers, muzzle flashes, shell casings, impacts, and frag grenades.
 * Supports:
 * - Outer 32px map border bullet clipping (الف-۱۰)
 * - Strict anti-PvP pass-through in Map 3 Co-op (ج-۵)
 * - Zombie hits including Sniper piercing (ج-۴)
 * - Shotgun distance falloff & 50% FFA grenade self-damage (د-۱)
 * - Hit-marker callback for visual feedback (د-۲)
 */
export class CombatManager {
  constructor() {
    this.bullets = [];
    this.grenades = [];
    this.muzzleFlashes = [];
    this.shells = [];
    this.impacts = [];
    this.explosions = [];
    this.smokes = [];
    this.onHitMarker = null;
    this.onImpact = null;
  }

  reset() {
    this.bullets = [];
    this.grenades = [];
    this.muzzleFlashes = [];
    this.shells = [];
    this.impacts = [];
    this.explosions = [];
    this.smokes = [];
  }

  fireWeapon(
    originX,
    originY,
    aimAngle,
    weaponId,
    ownerId = 'local',
    presetAngles = null,
    audio = null,
    listener = null,
    spreadMult = 1.0
  ) {
    const def = WEAPONS[weaponId];
    if (!def) return null;

    if (def.category === 'throwable') {
      this.throwGrenade(originX, originY, aimAngle, def, ownerId);
      if (audio) audio.play('weapon_draw', 0.45, 0.05);
      return { type: 'grenade', x: originX, y: originY, angle: aimAngle };
    }

    if (def.category === 'melee') {
      if (audio) audio.play('weapon_draw', 0.55, 0.08);
      return { type: 'melee', weaponId, x: originX, y: originY, angle: aimAngle };
    }

    if (audio && !def.silent) {
      if (ownerId === 'local') {
        audio.playWeaponShot(weaponId, true);
      } else if (listener) {
        audio.playWeaponShot(weaponId, false, originX, originY, listener.x, listener.y);
      }
    } else if (audio && def.silent) {
      audio.play('weapon_draw', 0.48, 0.06);
    }

    const muzzleX = originX + Math.cos(aimAngle) * (def.muzzleDist || 10);
    const muzzleY = originY + Math.sin(aimAngle) * (def.muzzleDist || 10);

    if (def.muzzleRow !== undefined && def.muzzleRow >= 0) {
      this.muzzleFlashes.push({
        x: muzzleX,
        y: muzzleY,
        angle: aimAngle,
        row: def.muzzleRow,
        frame: Math.floor(Math.random() * 6),
        life: 0.065,
        maxLife: 0.065,
      });
    }

    if (def.muzzleRow >= 1) {
      this.smokes.push({
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(aimAngle) * 14,
        vy: Math.sin(aimAngle) * 14 - 8,
        age: 0,
        duration: 0.36,
        barrel: true,
      });
    }

    if (def.ejectShell) {
      const side = Math.cos(aimAngle) >= 0 ? -1 : 1;
      const ejectAng = aimAngle + side * (Math.PI * 0.55 + (Math.random() - 0.5) * 0.35);
      const spd = 28 + Math.random() * 24;
      this.shells.push({
        x: originX + Math.cos(aimAngle) * 3,
        y: originY + Math.sin(aimAngle) * 3,
        vx: Math.cos(ejectAng) * spd,
        vy: Math.sin(ejectAng) * spd * 0.7,
        z: 6,
        vz: 42 + Math.random() * 22,
        frame: Math.random() * 8,
        spinRate: 18 + Math.random() * 14,
        life: 2.4,
        maxLife: 2.4,
      });
    }

    const firedAngles = [];
    const count = presetAngles ? presetAngles.length : def.pellets;
    const effSpread = def.spread * spreadMult;
    for (let i = 0; i < count; i++) {
      const ang = presetAngles ? presetAngles[i] : aimAngle + (Math.random() - 0.5) * effSpread;
      firedAngles.push(ang);
      this.bullets.push({
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: Math.cos(ang) * def.bulletSpeed,
        vy: Math.sin(ang) * def.bulletSpeed,
        angle: ang,
        dist: 0,
        maxDist: def.range,
        damage: def.damage,
        falloffMin: def.falloffMin || 1,
        weaponId,
        ownerId,
        piercing: Boolean(def.piercing),
        isArrow: Boolean(def.isArrow),
        hitIds: new Set(),
        tracerColor: def.tracerColor,
        tracerWidth: def.tracerWidth,
      });
    }

    return { type: 'bullets', x: originX, y: originY, angle: aimAngle, muzzleX, muzzleY, angles: firedAngles };
  }

  throwGrenade(originX, originY, aimAngle, def, ownerId = 'local') {
    this.grenades.push({
      x: originX + Math.cos(aimAngle) * 6,
      y: originY + Math.sin(aimAngle) * 6,
      vx: Math.cos(aimAngle) * def.throwSpeed,
      vy: Math.sin(aimAngle) * def.throwSpeed,
      z: 8,
      vz: 78,
      fuse: def.fuseTime,
      maxFuse: def.fuseTime,
      damage: def.damage,
      radius: def.blastRadius,
      ownerId,
      rot: 0,
    });
  }

  spawnImpact(x, y, kind = 'bullet') {
    this.impacts.push({ x, y, kind, age: 0, duration: 0.22 });
    if (this.onImpact) this.onImpact(x, y, kind);
  }

  spawnExplosion(x, y) {
    this.explosions.push({ x, y, age: 0, duration: 0.44 });
    this.smokes.push({ x, y: y - 4, vx: 0, vy: -12, age: 0, duration: 0.65, barrel: false });
  }

  _impactKindForObject(obj) {
    if (!obj) return 'bullet';
    if (obj.type === 'tree') return 'wood';
    if (obj.type === 'building') return 'stone';
    if (obj.type === 'prop') return 'metal';
    return 'bullet';
  }

  _findObjectHit(chunkManager, x, y) {
    if (!chunkManager) return null;
    const objs = chunkManager.getVisibleObjects(x - 16, y - 16, 32, 32);
    for (const obj of objs) {
      const hb = obj.hitbox;
      if (!hb) continue;
      const topY = hb.y - (obj.type === 'building' ? 18 : 10);
      if (x >= hb.x && x <= hb.x + hb.w && y >= topY && y <= hb.y + hb.h) {
        return obj;
      }
    }
    return null;
  }

  update(
    dt,
    chunkManager,
    effects,
    camera,
    net = null,
    localPlayer = null,
    audio = null,
    loot = null,
    zombies = null,
    coopMode = false,
    quality = 'high'
  ) {
    const remotePlayers = net ? net.remotePlayers : null;

    // 1. Update bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.prevX = b.x;
      b.prevY = b.y;

      const stepDist = Math.hypot(b.vx * dt, b.vy * dt);
      const subSteps = Math.max(1, Math.ceil(stepDist / 8));
      const sx = (b.vx * dt) / subSteps;
      const sy = (b.vy * dt) / subSteps;

      let remove = false;
      for (let s = 0; s < subSteps; s++) {
        b.x += sx;
        b.y += sy;
        b.dist += stepDist / subSteps;

        // Outer 32px map border blocks bullets (الف-۱۰)
        if (chunkManager && typeof chunkManager.isInsidePlayable === 'function' && !chunkManager.isInsidePlayable(b.x, b.y)) {
          this.spawnImpact(b.x, b.y, 'stone');
          remove = true;
          break;
        }

        // Map 3 Co-op: Bullets hit zombies (including piercing sniper!)
        if (coopMode && zombies && b.ownerId === 'local') {
          const zHit = zombies.findHit(b.x, b.y, b.hitIds);
          if (zHit) {
            b.hitIds.add(zHit.id);
            this.spawnImpact(b.x, b.y, 'blood');
            if (audio) {
              audio.play('hit_marker', 0.82, 0.03, 35);
              audio.play('hit_flesh', 0.72, 0.05, 35);
            }
            if (this.onHitMarker) this.onHitMarker(false);
            if (net && net.connected) {
              net.sendZombieHit(zHit.id, b.weaponId);
            } else {
              let effDmg = b.damage;
              if (b.falloffMin < 1) {
                const ratio = Math.min(1, b.dist / b.maxDist);
                effDmg = Math.round(b.damage * (1 - ratio * (1 - b.falloffMin)));
              }
              zombies.damageLocalZombie(zHit, effDmg, b.weaponId, localPlayer, effects, audio, loot);
            }
            if (!b.piercing) {
              remove = true;
              break;
            }
          }
        }

        // PvP (FFA only! In Map 3 Co-op, bullets pass harmlessly through teammates per ج-۵)
        if (!coopMode && b.ownerId === 'local' && remotePlayers) {
          let hitPlayer = false;
          for (const rp of remotePlayers.values()) {
            if (!rp.alive || b.hitIds.has(rp.id)) continue;
            if (b.x >= rp.x - 9 && b.x <= rp.x + 9 && b.y >= rp.y - 21 && b.y <= rp.y + 2) {
              b.hitIds.add(rp.id);
              this.spawnImpact(b.x, b.y, 'blood');
              rp.hitShakeTimer = 0.12;
              if (audio) {
                audio.play('hit_marker', 0.85, 0.03, 35);
                audio.play('hit_flesh', 0.78, 0.05, 35);
              }
              if (this.onHitMarker) this.onHitMarker(false);
              if (net && net.connected) net.sendPlayerHit(rp.id, b.weaponId);
              hitPlayer = true;
              if (!b.piercing) {
                remove = true;
                break;
              }
            }
          }
          if (remove || (hitPlayer && !b.piercing)) break;
        }

        // Visual feedback: Remote bullet vs local player (FFA only!)
        if (!coopMode && b.ownerId !== 'local' && localPlayer && localPlayer.alive && !b.hitIds.has('local')) {
          if (b.x >= localPlayer.x - 9 && b.x <= localPlayer.x + 9 && b.y >= localPlayer.y - 21 && b.y <= localPlayer.y + 2) {
            b.hitIds.add('local');
            this.spawnImpact(b.x, b.y, 'blood');
            if (!b.piercing) {
              remove = true;
              break;
            }
          }
        }

        // Breakable loot crates hit by bullets
        if (loot && b.ownerId === 'local') {
          const hitLoot = loot.damageContainerAt(b.x, b.y, b.damage, effects, audio, net);
          if (hitLoot && !b.hitIds.has(hitLoot.id)) {
            b.hitIds.add(hitLoot.id);
            this.spawnImpact(b.x, b.y, 'wood');
            if (audio && localPlayer) {
              audio.playAt('impact_dirt', b.x, b.y, localPlayer.x, localPlayer.y, 0.72, 340);
            }
            if (!b.piercing) {
              remove = true;
              break;
            }
          }
        }

        // Indestructible map cover
        const hitObj = this._findObjectHit(chunkManager, b.x, b.y);
        if (hitObj && !b.hitIds.has(hitObj.id)) {
          b.hitIds.add(hitObj.id);
          const kind = this._impactKindForObject(hitObj);
          this.spawnImpact(b.x, b.y, kind);
          if (audio && localPlayer) {
            const impSfx = kind === 'wood' ? 'impact_dirt' : 'impact_wall';
            audio.playAt(impSfx, b.x, b.y, localPlayer.x, localPlayer.y, 0.78, 380);
          }
          remove = true;
          break;
        }
      }

      if (remove || b.dist >= b.maxDist) {
        this.bullets.splice(i, 1);
      }
    }

    // 2. Update grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.rot += dt * 10;

      const nx = g.x + g.vx * dt;
      const ny = g.y + g.vy * dt;
      if (chunkManager && chunkManager.isSolidAt(nx - 3, g.y - 3, 6, 6)) {
        g.vx = -g.vx * 0.45;
      } else {
        g.x = nx;
      }
      if (chunkManager && chunkManager.isSolidAt(g.x - 3, ny - 3, 6, 6)) {
        g.vy = -g.vy * 0.45;
      } else {
        g.y = ny;
      }

      g.vz -= 240 * dt;
      g.z += g.vz * dt;
      if (g.z <= 0) {
        g.z = 0;
        if (Math.abs(g.vz) > 20) {
          g.vz = -g.vz * 0.42;
          g.vx *= 0.68;
          g.vy *= 0.68;
        } else {
          g.vz = 0;
          g.vx *= 0.85;
          g.vy *= 0.85;
        }
      }

      if (g.fuse <= 0) {
        this.spawnExplosion(g.x, g.y);
        if (audio && localPlayer) {
          audio.playAt('explosion', g.x, g.y, localPlayer.x, localPlayer.y, 1.4, 600);
        }
        if (camera) camera.triggerShake(WEAPONS.grenade.shake, 0.25);

        if (g.ownerId === 'local') {
          if (net && net.connected) {
            // Authoritative server grenade splash (handles FFA PvP, 50% self-dmg, Map 3 zombie-only splash, and crates)
            net.sendGrenadeExplode(g.x, g.y);
          } else {
            // Offline grenade splash
            if (loot) {
              for (const c of loot.containers) {
                if (!c.opened && Math.hypot(c.cx - g.x, c.cy - g.y) <= g.radius) {
                  loot.openContainer(c, effects, audio, null, false);
                }
              }
            }
            if (coopMode && zombies) {
              zombies.applyLocalGrenade(g.x, g.y, g.radius, g.damage, localPlayer, effects, audio, loot);
            } else if (!coopMode && localPlayer && localPlayer.alive) {
              const dSelf = Math.hypot(localPlayer.x - g.x, localPlayer.y - 8 - g.y);
              if (dSelf <= g.radius) {
                const falloff = 1 - (dSelf / g.radius) * 0.5;
                const dmg = Math.round(g.damage * falloff * (WEAPONS.grenade.selfDamageMult || 0.5));
                if (dmg > 0) {
                  localPlayer.health = Math.max(1, localPlayer.health - dmg);
                  localPlayer.hitFlashTimer = 0.2;
                  if (effects) effects.spawnFloatingText(localPlayer.x, localPlayer.y - 24, `-${dmg}`, '#ff5c5c');
                }
              }
            }
          }
        }

        this.grenades.splice(i, 1);
      }
    }

    // 3. Muzzle flashes
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life -= dt;
      if (this.muzzleFlashes[i].life <= 0) this.muzzleFlashes.splice(i, 1);
    }

    // 4. Shell casings (trimmed on low quality)
    const maxShells = quality === 'low' ? 10 : quality === 'medium' ? 28 : 60;
    while (this.shells.length > maxShells) this.shells.shift();
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shells.splice(i, 1);
        continue;
      }
      if (s.z > 0 || s.vz > 0) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vz -= 210 * dt;
        s.z += s.vz * dt;
        s.frame += s.spinRate * dt;
        if (s.z <= 0) {
          s.z = 0;
          if (Math.abs(s.vz) > 16) {
            s.vz = -s.vz * 0.38;
            s.vx *= 0.55;
            s.vy *= 0.55;
          } else {
            s.vz = 0;
            s.vx = 0;
            s.vy = 0;
          }
        }
      }
    }

    // 5. Impacts
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      this.impacts[i].age += dt;
      if (this.impacts[i].age >= this.impacts[i].duration) this.impacts.splice(i, 1);
    }

    // 6. Explosions & Smoke
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].age += dt;
      if (this.explosions[i].age >= this.explosions[i].duration) this.explosions.splice(i, 1);
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.age += dt;
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      if (sm.age >= sm.duration) this.smokes.splice(i, 1);
    }
  }

  drawGroundLayer(ctx, sprites, camX, camY) {
    const casingFrames = sprites.vfx?.casings;
    for (const s of this.shells) {
      const alpha = Math.min(1, s.life / 0.5);
      const sx = Math.round(s.x - camX);
      const sy = Math.round(s.y - s.z - camY);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (casingFrames && casingFrames.length > 0) {
        const img = casingFrames[Math.floor(s.frame) % casingFrames.length];
        ctx.drawImage(img, sx - 4, sy - 4, 8, 8);
      } else {
        ctx.fillStyle = '#e0b852';
        ctx.fillRect(sx, sy, 2, 1);
      }
      ctx.restore();
    }
  }

  drawCombatLayer(ctx, sprites, camX, camY) {
    const tracerFrames = sprites.vfx?.tracers;
    const arrowFrames = sprites.vfx?.arrows;
    for (const b of this.bullets) {
      const sx = b.x - camX;
      const sy = b.y - camY;
      const tailLen = b.weaponId === 'sniper' || b.weaponId === 'hunting_rifle' ? 22 : b.isArrow ? 9 : 13;
      const tx = sx - Math.cos(b.angle) * tailLen;
      const ty = sy - Math.sin(b.angle) * tailLen;

      ctx.save();
      ctx.strokeStyle = b.tracerColor || '#ffd275';
      ctx.lineWidth = b.tracerWidth || 1.5;
      ctx.globalAlpha = b.isArrow ? 0.45 : 0.82;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      if (b.isArrow && arrowFrames && arrowFrames.length > 0) {
        ctx.globalAlpha = 1;
        ctx.translate(Math.round(sx), Math.round(sy));
        ctx.rotate(b.angle);
        ctx.drawImage(arrowFrames[0], -8, -8, 16, 16);
      } else if (tracerFrames && tracerFrames.length > 0) {
        ctx.translate(Math.round(sx), Math.round(sy));
        ctx.rotate(b.angle);
        ctx.drawImage(tracerFrames[0], -7, -6, 12, 12);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 2, 2);
      }
      ctx.restore();
    }

    const grenSprite = sprites.weapons?.grenade?.drop;
    for (const g of this.grenades) {
      const gx = Math.round(g.x - camX);
      const gy = Math.round(g.y - camY);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(gx - 3, gy + 1, 6, 2);

      const blinkFreq = g.fuse < 0.5 ? 24 : 10;
      if (Math.sin(g.fuse * blinkFreq) > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 78, 60, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(gx, gy, 8 + (1 - g.fuse / g.maxFuse) * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(gx, Math.round(gy - g.z));
      ctx.rotate(g.rot);
      if (grenSprite) ctx.drawImage(grenSprite, -6, -6, 12, 12);
      else {
        ctx.fillStyle = '#4e6b44';
        ctx.fillRect(-2, -2, 4, 4);
      }
      ctx.restore();
    }

    const muzzleRows = sprites.vfx?.muzzle;
    for (const m of this.muzzleFlashes) {
      const frames = muzzleRows?.[m.row] || muzzleRows?.[0];
      const sx = Math.round(m.x - camX);
      const sy = Math.round(m.y - camY);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(m.angle);
      if (frames && frames[m.frame]) ctx.drawImage(frames[m.frame], -8, -10, 20, 20);
      else {
        ctx.fillStyle = '#fff1a8';
        ctx.fillRect(-2, -2, 6, 4);
      }
      ctx.restore();
    }

    const impSets = sprites.vfx?.impacts;
    for (const imp of this.impacts) {
      const frames = impSets?.[imp.kind] || impSets?.bullet;
      if (!frames || frames.length === 0) continue;
      const idx = Math.min(frames.length - 1, Math.floor((imp.age / imp.duration) * frames.length));
      ctx.drawImage(frames[idx], Math.round(imp.x - camX - 8), Math.round(imp.y - camY - 8));
    }

    const expFrames = sprites.vfx?.explosion;
    for (const ex of this.explosions) {
      const sx = Math.round(ex.x - camX);
      const sy = Math.round(ex.y - camY);
      if (expFrames && expFrames.length > 0) {
        const idx = Math.min(expFrames.length - 1, Math.floor((ex.age / ex.duration) * expFrames.length));
        const size = 56;
        ctx.drawImage(expFrames[idx], sx - size / 2, sy - size / 2, size, size);
      }
    }

    const smokeFrames = sprites.vfx?.smoke;
    const barrelFrames = sprites.vfx?.barrelSmoke;
    for (const sm of this.smokes) {
      const frames = sm.barrel ? barrelFrames : smokeFrames;
      if (!frames || frames.length === 0) continue;
      const idx = Math.min(frames.length - 1, Math.floor((sm.age / sm.duration) * frames.length));
      const size = sm.barrel ? 18 : 34;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - sm.age / sm.duration);
      ctx.drawImage(frames[idx], Math.round(sm.x - camX - size / 2), Math.round(sm.y - camY - size / 2), size, size);
      ctx.restore();
    }
  }
}
