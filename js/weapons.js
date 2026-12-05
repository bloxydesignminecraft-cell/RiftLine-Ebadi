import { TILE_SIZE } from './world/biomes.js?v=9';

/**
 * Weapon definitions for The Long Rain (Phase 2 & 3).
 */
export const WEAPONS = {
  pistol: {
    id: 'pistol',
    name: '9mm Pistol',
    shortName: 'PISTOL',
    category: 'gun',
    auto: false,
    damage: 18,
    fireRate: 0.24,
    magSize: 12,
    startReserve: 72,
    reloadTime: 1.05,
    bulletSpeed: 360,
    spread: 0.04,
    pellets: 1,
    range: 250,
    recoil: 2.2,
    shake: 0.8,
    muzzleRow: 0,
    muzzleDist: 10,
    ejectShell: true,
    tracerColor: '#ffe799',
    tracerWidth: 1.5,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Pump Shotgun',
    shortName: 'SHOTGUN',
    category: 'gun',
    auto: false,
    damage: 13,
    fireRate: 0.78,
    magSize: 6,
    startReserve: 30,
    reloadTime: 1.75,
    bulletSpeed: 310,
    spread: 0.25,
    pellets: 6,
    range: 155,
    recoil: 4.2,
    shake: 2.6,
    muzzleRow: 1,
    muzzleDist: 12,
    ejectShell: true,
    tracerColor: '#ffbe6b',
    tracerWidth: 1.5,
  },
  ak_rifle: {
    id: 'ak_rifle',
    name: 'AK-47 Rifle',
    shortName: 'AK-47',
    category: 'gun',
    auto: true,
    damage: 21,
    fireRate: 0.115,
    magSize: 30,
    startReserve: 150,
    reloadTime: 1.55,
    bulletSpeed: 400,
    spread: 0.075,
    pellets: 1,
    range: 300,
    recoil: 2.5,
    shake: 1.3,
    muzzleRow: 1,
    muzzleDist: 13,
    ejectShell: true,
    tracerColor: '#ffd275',
    tracerWidth: 1.5,
  },
  sniper: {
    id: 'sniper',
    name: 'Sniper Rifle',
    shortName: 'SNIPER',
    category: 'gun',
    auto: false,
    damage: 68,
    fireRate: 1.15,
    magSize: 5,
    startReserve: 25,
    reloadTime: 2.05,
    bulletSpeed: 580,
    spread: 0.008,
    pellets: 1,
    range: 460,
    recoil: 5.0,
    shake: 3.4,
    muzzleRow: 1,
    muzzleDist: 14,
    ejectShell: true,
    piercing: true,
    tracerColor: '#fff5c2',
    tracerWidth: 2,
  },
  grenade: {
    id: 'grenade',
    name: 'Frag Grenade',
    shortName: 'GRENADE',
    category: 'throwable',
    auto: false,
    damage: 85,
    blastRadius: 56,
    fuseTime: 1.4,
    fireRate: 0.8,
    throwSpeed: 185,
    shake: 5.5,
  },
};

export function isWeaponId(id) {
  return Boolean(id && WEAPONS[id]);
}

export function getWeaponDef(id) {
  return WEAPONS[id] || null;
}

/**
 * Manages bullets, tracers, muzzle flashes, spinning brass shell casings,
 * animated impact bursts, and arcing/exploding frag grenades.
 */
export class CombatManager {
  constructor() {
    this.bullets = [];
    this.grenades = [];
    this.muzzleFlashes = [];
    this.shells = [];
    this.impacts = [];
    this.explosions = [];
  }

  fireWeapon(originX, originY, aimAngle, weaponId, ownerId = 'local', presetAngles = null, audio = null, listener = null) {
    const def = WEAPONS[weaponId];
    if (!def) return null;

    if (def.category === 'throwable') {
      this.throwGrenade(originX, originY, aimAngle, def, ownerId);
      if (audio) audio.play('weapon_draw', 0.45, 0.05);
      return { type: 'grenade', x: originX, y: originY, angle: aimAngle };
    }

    if (audio) {
      if (ownerId === 'local') {
        audio.playWeaponShot(weaponId, true);
      } else if (listener) {
        audio.playWeaponShot(weaponId, false, originX, originY, listener.x, listener.y);
      }
    }

    const muzzleX = originX + Math.cos(aimAngle) * def.muzzleDist;
    const muzzleY = originY + Math.sin(aimAngle) * def.muzzleDist;

    // Spawn muzzle flash
    this.muzzleFlashes.push({
      x: muzzleX,
      y: muzzleY,
      angle: aimAngle,
      row: def.muzzleRow,
      frame: Math.floor(Math.random() * 6),
      life: 0.065,
      maxLife: 0.065,
    });

    // Spawn brass shell casing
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
        life: 2.6,
        maxLife: 2.6,
      });
    }

    // Spawn pellets / bullets
    const firedAngles = [];
    const count = presetAngles ? presetAngles.length : def.pellets;
    for (let i = 0; i < count; i++) {
      const ang = presetAngles ? presetAngles[i] : aimAngle + (Math.random() - 0.5) * def.spread;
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
        weaponId,
        ownerId,
        piercing: Boolean(def.piercing),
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
    this.impacts.push({
      x,
      y,
      kind, // 'bullet', 'metal', 'wood', 'stone', 'blood'
      age: 0,
      duration: 0.22,
    });
  }

  spawnExplosion(x, y) {
    this.explosions.push({
      x,
      y,
      age: 0,
      duration: 0.44,
    });
  }

  _impactKindForObject(obj) {
    if (!obj) return 'bullet';
    if (obj.type === 'tree' || obj.type === 'dead_tree' || obj.type === 'stump' || obj.type === 'driftwood' || obj.type === 'log_mossy') {
      return 'wood';
    }
    if (obj.type === 'rock' || obj.type === 'boulder' || obj.type === 'building') {
      return 'stone';
    }
    if (obj.type === 'prop' || obj.type === 'brazier') {
      return 'metal';
    }
    return 'bullet';
  }

  _findObjectHit(chunkManager, x, y) {
    const objs = chunkManager.getVisibleObjects(x - 16, y - 16, 32, 32);
    for (const obj of objs) {
      const hb = obj.hitbox;
      if (!hb) continue;
      // Extend vertical hit check slightly above footprint so bullets hit trunks/walls/crates naturally
      const topY = hb.y - (obj.type === 'building' ? 18 : 10);
      if (x >= hb.x && x <= hb.x + hb.w && y >= topY && y <= hb.y + hb.h) {
        return obj;
      }
    }
    return null;
  }

  update(dt, chunkManager, effects, camera, net = null, localPlayer = null, audio = null, loot = null) {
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

        // PvP: Local bullet vs living remote players
        if (b.ownerId === 'local' && remotePlayers) {
          let hitPlayer = false;
          for (const rp of remotePlayers.values()) {
            if (!rp.alive || b.hitIds.has(rp.id)) continue;
            if (b.x >= rp.x - 9 && b.x <= rp.x + 9 && b.y >= rp.y - 21 && b.y <= rp.y + 2) {
              b.hitIds.add(rp.id);
              this.spawnImpact(b.x, b.y, 'blood');
              if (audio) {
                audio.play('hit_marker', 0.85, 0.03, 35);
                audio.play('hit_flesh', 0.78, 0.05, 35);
              }
              if (net) net.sendPlayerHit(rp.id, b.weaponId, b.damage);
              hitPlayer = true;
              if (!b.piercing) {
                remove = true;
                break;
              }
            }
          }
          if (remove) break;
          if (hitPlayer && !b.piercing) break;
        }

        // Visual feedback: Remote bullet vs local player
        if (b.ownerId !== 'local' && localPlayer && localPlayer.alive && !b.hitIds.has('local')) {
          if (b.x >= localPlayer.x - 9 && b.x <= localPlayer.x + 9 && b.y >= localPlayer.y - 21 && b.y <= localPlayer.y + 2) {
            b.hitIds.add('local');
            this.spawnImpact(b.x, b.y, 'blood');
            if (!b.piercing) {
              remove = true;
              break;
            }
          }
        }

        // Breakable loot crates / chests hit by bullets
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

        const hitObj = this._findObjectHit(chunkManager, b.x, b.y);
        if (hitObj && !b.hitIds.has(hitObj.id)) {
          b.hitIds.add(hitObj.id);
          const kind = this._impactKindForObject(hitObj);
          this.spawnImpact(b.x, b.y, kind);
          if (audio && localPlayer) {
            const impSfx = kind === 'wood' ? 'impact_dirt' : 'impact_wall';
            audio.playAt(impSfx, b.x, b.y, localPlayer.x, localPlayer.y, 0.78, 380);
          }

          if (!hitObj.indestructible) {
            const prevType = hitObj.type;
            const wasBerries = hitObj.hasBerries;
            const changed = chunkManager.damageObject(hitObj, b.damage, effects);
            if (net && b.ownerId === 'local') {
              let netState = 'hit';
              if (changed) {
                if (prevType === 'bush' && wasBerries) netState = 'picked';
                else if (prevType === 'tree') netState = 'stump';
                else netState = 'destroyed';
              }
              net.sendObjectHit(hitObj.tx, hitObj.ty, b.damage, netState);
            }
          }

          if (!b.piercing || hitObj.indestructible || hitObj.type === 'building' || hitObj.type === 'boulder') {
            remove = true;
            break;
          }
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
      if (chunkManager.isSolidAt(nx - 3, g.y - 3, 6, 6)) {
        g.vx = -g.vx * 0.45;
      } else {
        g.x = nx;
      }
      if (chunkManager.isSolidAt(g.x - 3, ny - 3, 6, 6)) {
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
          audio.playAt('explosion', g.x, g.y, localPlayer.x, localPlayer.y, 1.45, 600);
        }
        if (camera) camera.triggerShake(WEAPONS.grenade.shake, 0.25);

        // Splash damage to nearby destructible objects
        const nearby = chunkManager.getVisibleObjects(g.x - g.radius, g.y - g.radius, g.radius * 2, g.radius * 2);
        for (const obj of nearby) {
          if (obj.indestructible) continue;
          const ox = obj.tx * TILE_SIZE + 8;
          const oy = obj.ty * TILE_SIZE + 8;
          const d = Math.hypot(ox - g.x, oy - g.y);
          if (d <= g.radius) {
            const falloff = 1 - (d / g.radius) * 0.5;
            const dmg = Math.round(g.damage * falloff);
            const prevType = obj.type;
            const changed = chunkManager.damageObject(obj, dmg, effects);
            if (net && g.ownerId === 'local') {
              const netState = changed ? (prevType === 'tree' ? 'stump' : 'destroyed') : 'hit';
              net.sendObjectHit(obj.tx, obj.ty, dmg, netState);
            }
          }
        }
        // Break nearby loot crates with grenade splash
        if (loot && g.ownerId === 'local') {
          for (const c of loot.containers) {
            if (c.opened) continue;
            if (Math.hypot(c.cx - g.x, c.cy - g.y) <= g.radius) {
              loot.openContainer(c, effects, audio, net, true);
            }
          }
        }

        // Splash damage to living remote players (PvP)
        if (g.ownerId === 'local' && remotePlayers) {
          for (const rp of remotePlayers.values()) {
            if (!rp.alive) continue;
            const d = Math.hypot(rp.x - g.x, rp.y - 8 - g.y);
            if (d <= g.radius) {
              const falloff = 1 - (d / g.radius) * 0.5;
              const dmg = Math.round(g.damage * falloff);
              this.spawnImpact(rp.x, rp.y - 10, 'blood');
              if (net) net.sendPlayerHit(rp.id, 'grenade', dmg);
            }
          }
        }

        this.grenades.splice(i, 1);
      }
    }

    // 3. Update muzzle flashes
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      const m = this.muzzleFlashes[i];
      m.life -= dt;
      if (m.life <= 0) this.muzzleFlashes.splice(i, 1);
    }

    // 4. Update brass shell casings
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

    // 5. Update impacts
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const imp = this.impacts[i];
      imp.age += dt;
      if (imp.age >= imp.duration) this.impacts.splice(i, 1);
    }

    // 6. Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      if (ex.age >= ex.duration) this.explosions.splice(i, 1);
    }
  }

  drawGroundLayer(ctx, sprites, camX, camY) {
    // Brass shell casings on ground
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
    // 1. Bullets + glowing tracers
    const tracerFrames = sprites.vfx?.tracers;
    for (const b of this.bullets) {
      const sx = b.x - camX;
      const sy = b.y - camY;
      const tailLen = b.weaponId === 'sniper' ? 22 : 13;
      const tx = sx - Math.cos(b.angle) * tailLen;
      const ty = sy - Math.sin(b.angle) * tailLen;

      ctx.save();
      ctx.strokeStyle = b.tracerColor || '#ffd275';
      ctx.lineWidth = b.tracerWidth || 1.5;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      if (tracerFrames && tracerFrames.length > 0) {
        ctx.translate(Math.round(sx), Math.round(sy));
        ctx.rotate(b.angle);
        ctx.drawImage(tracerFrames[0], -7, -6, 12, 12);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 2, 2);
      }
      ctx.restore();
    }

    // 2. Grenades in flight / blinking fuse
    const grenSprite = sprites.weapons?.grenade?.drop;
    for (const g of this.grenades) {
      const gx = Math.round(g.x - camX);
      const gy = Math.round(g.y - camY);
      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(gx - 3, gy + 1, 6, 2);

      // Blinking danger ring near detonation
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
      if (grenSprite) {
        ctx.drawImage(grenSprite, -6, -6, 12, 12);
      } else {
        ctx.fillStyle = '#4e6b44';
        ctx.fillRect(-2, -2, 4, 4);
      }
      ctx.restore();
    }

    // 3. Muzzle flashes
    const muzzleRows = sprites.vfx?.muzzle;
    for (const m of this.muzzleFlashes) {
      const frames = muzzleRows?.[m.row] || muzzleRows?.[0];
      const sx = Math.round(m.x - camX);
      const sy = Math.round(m.y - camY);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(m.angle);
      if (frames && frames[m.frame]) {
        ctx.drawImage(frames[m.frame], -8, -10, 20, 20);
      } else {
        ctx.fillStyle = '#fff1a8';
        ctx.fillRect(-2, -2, 6, 4);
      }
      ctx.restore();
    }

    // 4. Impact bursts
    const impSets = sprites.vfx?.impacts;
    for (const imp of this.impacts) {
      const frames = impSets?.[imp.kind] || impSets?.bullet;
      if (!frames || frames.length === 0) continue;
      const idx = Math.min(frames.length - 1, Math.floor((imp.age / imp.duration) * frames.length));
      ctx.drawImage(frames[idx], Math.round(imp.x - camX - 8), Math.round(imp.y - camY - 8));
    }

    // 5. Grenade explosions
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
  }
}
