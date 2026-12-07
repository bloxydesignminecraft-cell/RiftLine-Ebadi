import { GAME_CONFIG } from './config.js?v=25';
import { getEnemySprite } from './sprites.js?v=20';

const Z_TYPES = GAME_CONFIG.zombies.types;

/**
 * Client-side Zombie Co-op Manager (Map 3):
 * - Online: interpolates server-authoritative `z_state` snapshots, renders all 6 zombie sheets
 *   (Walker, Runner, Brute, Spitter, Stalker, Boss Rain Warden) + acid projectiles + boss bar.
 * - Offline: runs a full local wave simulation so Map 3 is playable solo without a server too!
 */
export class ZombieManager {
  constructor() {
    this.zombies = new Map();
    this.projectiles = [];
    this.deathGhosts = []; // short fade-out corpses
    this.waveState = {
      phase: 'waiting', // 'waiting' | 'break' | 'active' | 'gameover'
      wave: 0,
      remaining: 0,
      total: 0,
      breakMs: 0,
      boss: null,
    };
    this._localQueue = [];
    this._localNextId = 1;
    this._localSpawnTimer = 0;
    this._localBreakTimer = 0;
    this._localGameOverTimer = 0;
    this._animTimer = 0;
    this.onWaveStart = null;
    this.onBossSpawn = null;
    this.onZombieKill = null;
  }

  reset() {
    this.zombies.clear();
    this.projectiles = [];
    this.deathGhosts = [];
    this.waveState = { phase: 'waiting', wave: 0, remaining: 0, total: 0, breakMs: 0, boss: null };
    this._localQueue = [];
    this._localSpawnTimer = 0;
    this._localBreakTimer = 0;
    this._localGameOverTimer = 0;
  }

  // Apply compact server snapshot: [id, type, x, y, dir, state, hp, maxHp]
  applyServerState(zPacked, pPacked, waveInfo) {
    if (waveInfo) this.waveState = waveInfo;

    const seen = new Set();
    for (const row of zPacked || []) {
      const [id, type, x, y, dir, state, hp, maxHp] = row;
      seen.add(id);
      const existing = this.zombies.get(id);
      if (existing) {
        existing.tx = x;
        existing.ty = y;
        existing.dir = dir;
        existing.state = state;
        existing.hp = hp;
        existing.maxHp = maxHp;
      } else {
        const def = Z_TYPES[type] || Z_TYPES.walker;
        this.zombies.set(id, {
          id,
          type,
          sheet: def.sheet,
          size: def.size || 24,
          radius: def.radius || 9,
          x,
          y,
          tx: x,
          ty: y,
          dir,
          state,
          hp,
          maxHp,
          hitShake: 0,
          animPhase: Math.random() * 6,
        });
      }
    }
    for (const id of this.zombies.keys()) {
      if (!seen.has(id)) this.zombies.delete(id);
    }

    this.projectiles = (pPacked || []).map(([id, x, y]) => ({ id, x, y }));
  }

  applyServerWave(waveInfo) {
    if (waveInfo) this.waveState = waveInfo;
  }

  applyServerDamaged(msg, effects) {
    const z = this.zombies.get(msg.id);
    if (z) {
      z.hp = msg.hp;
      z.hitShake = 0.12;
    }
    if (effects) {
      effects.spawnFloatingText(msg.x, msg.y - 20, `-${msg.dmg}`, '#ffd275');
    }
  }

  applyServerKilled(msg, effects, audio, listener) {
    const z = this.zombies.get(msg.id);
    const def = Z_TYPES[msg.zType] || Z_TYPES.walker;
    this.deathGhosts.push({
      x: msg.x,
      y: msg.y,
      dir: z ? z.dir : 's',
      sheet: def.sheet,
      size: def.size || 24,
      life: 0.75,
      maxLife: 0.75,
    });
    this.zombies.delete(msg.id);
    if (msg.wave) this.waveState = msg.wave;
    if (effects) effects.spawnHitParticles(msg.x, msg.y - 8, 'bush');
    if (audio && listener) {
      audio.playAt(Math.random() < 0.5 ? 'enemy_death_1' : 'enemy_death_2', msg.x, msg.y, listener.x, listener.y, 0.7, 420);
    }
  }

  findHit(x, y, excludeIds) {
    for (const z of this.zombies.values()) {
      if (excludeIds && excludeIds.has(z.id)) continue;
      const r = (z.radius || 9) + 3;
      if (x >= z.x - r && x <= z.x + r && y >= z.y - (z.size || 24) + 2 && y <= z.y + 3) {
        return z;
      }
    }
    return null;
  }

  getRenderList() {
    const list = [];
    for (const z of this.zombies.values()) {
      list.push({
        isZombie: true,
        z,
        getSortY() {
          return z.y;
        },
      });
    }
    return list;
  }

  // Offline local wave simulation (when playing Map 3 without server)
  _startOfflineBreak(waveNum, map, loot) {
    this.waveState.phase = 'break';
    this.waveState.wave = waveNum;
    this._localBreakTimer = GAME_CONFIG.zombies.waveBreakSec;
    this.waveState.breakMs = this._localBreakTimer * 1000;
    this.waveState.boss = null;
    if (loot && map) {
      for (let i = 0; i < 2; i++) {
        const pad = map.borderPx + 20;
        const rx = pad + Math.random() * (map.widthPx - pad * 2);
        const ry = pad + Math.random() * (map.heightPx - pad * 2);
        if (!map.isSolidAt(rx - 6, ry - 6, 12, 12)) {
          loot.spawnDrop(Math.round(rx), Math.round(ry), Math.random() < 0.5 ? 'ammo_pack' : 'medkit', 1, false);
        }
      }
    }
  }

  _startOfflineWave() {
    const cfg = GAME_CONFIG.zombies;
    const wave = this.waveState.wave;
    const total = cfg.waveBaseCount + wave * cfg.wavePerWave;
    this._localQueue = [];
    for (let i = 0; i < total; i++) {
      const r = Math.random();
      if (wave >= 4 && r < 0.12) this._localQueue.push('stalker');
      else if (wave >= 3 && r < 0.25) this._localQueue.push('spitter');
      else if (wave >= 2 && r < 0.42) this._localQueue.push('brute');
      else if (wave >= 2 && r < 0.68) this._localQueue.push('runner');
      else if (wave === 1 && r < 0.25) this._localQueue.push('runner');
      else this._localQueue.push('walker');
    }
    if (cfg.bossEveryWaves > 0 && wave % cfg.bossEveryWaves === 0) {
      this._localQueue.push('boss');
    }
    this.waveState.phase = 'active';
    this.waveState.total = this._localQueue.length;
    this.waveState.remaining = this._localQueue.length;
    this._localSpawnTimer = 0.2;
    if (this.onWaveStart) this.onWaveStart(this.waveState);
  }

  _spawnOfflineZombie(zType, map, player) {
    const def = Z_TYPES[zType] || Z_TYPES.walker;
    const pts = map.zombieSpawns || [];
    let chosen = { x: map.borderPx + 24, y: map.borderPx + 24 };
    for (let i = 0; i < 16 && pts.length > 0; i++) {
      const pt = pts[Math.floor(Math.random() * pts.length)];
      if (Math.hypot(pt.x - player.x, pt.y - player.y) >= 190) {
        chosen = pt;
        break;
      }
      chosen = pt;
    }
    const wave = this.waveState.wave;
    const maxHp = Math.round(def.hp * (1 + (wave - 1) * 0.1));
    const id = `lz${this._localNextId++}`;
    this.zombies.set(id, {
      id,
      type: zType,
      name: def.name,
      sheet: def.sheet,
      size: def.size || 24,
      radius: def.radius || 9,
      x: chosen.x,
      y: chosen.y,
      tx: chosen.x,
      ty: chosen.y,
      dir: 's',
      state: 'walk',
      hp: maxHp,
      maxHp,
      speed: def.speed * (1 + Math.min(0.45, (wave - 1) * 0.03)),
      damage: def.damage,
      attackRange: def.attackRange,
      attackCooldown: def.attackCooldown,
      attackTimer: 0,
      armorResist: def.armorResist || 0,
      ranged: Boolean(def.ranged),
      projSpeed: def.projSpeed || 165,
      projRange: def.projRange || 150,
      dashCooldown: def.dashCooldown || 0,
      dashTimer: def.dashCooldown ? 2.0 : 0,
      dashActive: 0,
      dashSpeed: def.dashSpeed || 0,
      dashDuration: def.dashDuration || 0,
      dashAngle: 0,
      hitShake: 0,
      hitFlash: 0,
      animPhase: Math.random() * 6,
    });
    if (zType === 'boss' && this.onBossSpawn) {
      this.onBossSpawn();
    }
  }

  damageLocalZombie(z, rawDmg, weaponId, player, effects, audio, loot) {
    const wDef = GAME_CONFIG.weapons[weaponId] || GAME_CONFIG.weapons.pistol;
    const mult = wDef.zombieMult || 1;
    const resist = 1 - (z.armorResist || 0);
    const dmg = Math.max(1, Math.round(rawDmg * mult * resist));
    z.hp = Math.max(0, z.hp - dmg);
    z.hitFlash = 0.14;
    z.hitShake = 0.12;
    const isKill = z.hp <= 0;
    if (effects) effects.spawnFloatingText(z.x, z.y - 20, `-${dmg}`, '#ffd275', { isKill });

    if (isKill) {
      this.deathGhosts.push({
        x: z.x,
        y: z.y,
        dir: z.dir,
        sheet: z.sheet,
        size: z.size,
        life: 0.75,
        maxLife: 0.75,
      });
      this.zombies.delete(z.id);
      if (this.onZombieKill) this.onZombieKill(z, dmg);
      if (player) {
        player.zombieKills += 1;
        player.kills += 1;
        player.score += Number(GAME_CONFIG.scoring.zombiePoints[z.type] || 25);
      }
      if (audio) audio.playRandom(['enemy_death_1', 'enemy_death_2'], 0.7, 0.05);
      if (loot && Math.random() < GAME_CONFIG.zombies.dropChance) {
        const pick = Math.random() < 0.45 ? 'ammo_pack' : Math.random() < 0.7 ? 'medkit' : 'armor_plate';
        loot.spawnDrop(z.x, z.y, pick, 1, true);
      }
    }
  }

  applyLocalGrenade(gx, gy, radius, damage, player, effects, audio, loot) {
    for (const z of [...this.zombies.values()]) {
      const d = Math.hypot(z.x - gx, z.y - 8 - gy);
      if (d <= radius) {
        const falloff = 1 - (d / radius) * 0.5;
        this.damageLocalZombie(z, Math.round(damage * falloff), 'grenade', player, effects, audio, loot);
      }
    }
  }

  update(dt, isOnline, map, player, effects, audio, loot, onLocalPlayerHit = null) {
    this._animTimer += dt;

    // Update death ghosts
    for (let i = this.deathGhosts.length - 1; i >= 0; i--) {
      this.deathGhosts[i].life -= dt;
      if (this.deathGhosts[i].life <= 0) this.deathGhosts.splice(i, 1);
    }

    if (isOnline) {
      const lerp = 1 - Math.exp(-15 * dt);
      for (const z of this.zombies.values()) {
        z.x += (z.tx - z.x) * lerp;
        z.y += (z.ty - z.y) * lerp;
        if (z.hitShake > 0) z.hitShake = Math.max(0, z.hitShake - dt);
      }
      return;
    }

    // Offline single-player Map 3 wave loop
    if (!map || !player) return;

    if (this.waveState.phase === 'waiting') {
      this._startOfflineBreak(1, map, loot);
      return;
    }

    if (this.waveState.phase === 'gameover') {
      this._localGameOverTimer -= dt;
      this.waveState.breakMs = Math.max(0, this._localGameOverTimer * 1000);
      if (this._localGameOverTimer <= 0) {
        this.zombies.clear();
        this.projectiles = [];
        const sp = map.getRandomSpawn();
        player.respawn(sp.x, sp.y);
        player.score = 0;
        player.kills = 0;
        player.zombieKills = 0;
        this._startOfflineBreak(1, map, loot);
      }
      return;
    }

    if (!player.alive) {
      this.waveState.phase = 'gameover';
      this._localGameOverTimer = GAME_CONFIG.zombies.gameOverResetSec;
      return;
    }

    if (this.waveState.phase === 'break') {
      this._localBreakTimer -= dt;
      this.waveState.breakMs = Math.max(0, this._localBreakTimer * 1000);
      if (this._localBreakTimer <= 0) {
        this._startOfflineWave();
      }
      return;
    }

    // Active wave
    if (this._localQueue.length > 0 && this.zombies.size < GAME_CONFIG.zombies.maxAliveZombies) {
      this._localSpawnTimer -= dt;
      if (this._localSpawnTimer <= 0) {
        this._spawnOfflineZombie(this._localQueue.shift(), map, player);
        this._localSpawnTimer = Math.max(0.35, 1.15 - this.waveState.wave * 0.06);
      }
    }

    let bossObj = null;
    const zList = [...this.zombies.values()];
    for (const z of zList) {
      if (z.type === 'boss') bossObj = { id: z.id, name: 'Rain Warden', hp: z.hp, maxHp: z.maxHp };
      if (z.hitFlash > 0) z.hitFlash = Math.max(0, z.hitFlash - dt);
      if (z.hitShake > 0) z.hitShake = Math.max(0, z.hitShake - dt);
      if (z.attackTimer > 0) z.attackTimer = Math.max(0, z.attackTimer - dt);

      const dx = player.x - z.x;
      const dy = player.y - z.y;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      if (Math.abs(dx) > Math.abs(dy)) z.dir = dx >= 0 ? 'e' : 'w';
      else z.dir = dy >= 0 ? 's' : 'n';

      if (z.dashCooldown > 0) {
        if (z.dashActive > 0) z.dashActive = Math.max(0, z.dashActive - dt);
        else {
          z.dashTimer -= dt;
          if (z.dashTimer <= 0 && dist < 145 && dist > 30) {
            z.dashActive = z.dashDuration;
            z.dashAngle = ang;
            z.dashTimer = z.dashCooldown;
          }
        }
      }

      if (dist <= z.attackRange) {
        z.state = 'attack';
        if (z.attackTimer <= 0) {
          z.attackTimer = z.attackCooldown;
          if (z.ranged) {
            this.projectiles.push({
              x: z.x,
              y: z.y - 8,
              vx: Math.cos(ang) * z.projSpeed,
              vy: Math.sin(ang) * z.projSpeed,
              dist: 0,
              maxDist: z.projRange,
              damage: z.damage,
            });
          } else if (onLocalPlayerHit) {
            onLocalPlayerHit(z.damage, z.x, z.y, z.name);
          }
        }
        continue;
      }

      const spd = z.dashActive > 0 ? z.dashSpeed : z.speed;
      const moveAng = z.dashActive > 0 ? z.dashAngle : ang;
      let vx = Math.cos(moveAng) * spd;
      let vy = Math.sin(moveAng) * spd;

      for (const other of zList) {
        if (other === z) continue;
        const ox = z.x - other.x;
        const oy = z.y - other.y;
        const od = Math.hypot(ox, oy);
        const minSep = z.radius + other.radius;
        if (od > 0.1 && od < minSep) {
          const push = ((minSep - od) / minSep) * 40;
          vx += (ox / od) * push;
          vy += (oy / od) * push;
        }
      }

      if (!map.isSolidAt(z.x + vx * dt - 5, z.y - 6, 10, 6)) z.x += vx * dt;
      if (!map.isSolidAt(z.x - 5, z.y + vy * dt - 6, 10, 6)) z.y += vy * dt;
      z.state = z.hitFlash > 0 ? 'hit' : z.dashActive > 0 || z.type === 'runner' ? 'run' : 'walk';
    }

    // Update offline acid projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.dist += Math.hypot(pr.vx * dt, pr.vy * dt);
      if (pr.dist >= pr.maxDist || !map.isInsidePlayable(pr.x, pr.y)) {
        this.projectiles.splice(i, 1);
      } else if (Math.hypot(player.x - pr.x, player.y - 8 - pr.y) <= 11) {
        if (onLocalPlayerHit) onLocalPlayerHit(pr.damage, pr.x, pr.y, 'Spitter');
        this.projectiles.splice(i, 1);
      }
    }

    this.waveState.remaining = this.zombies.size + this._localQueue.length;
    this.waveState.boss = bossObj;
    if (this.waveState.remaining === 0) {
      this._startOfflineBreak(this.waveState.wave + 1, map, loot);
    }
  }

  drawCorpseLayer(ctx, sprites, camX, camY) {
    for (const g of this.deathGhosts) {
      const spr = getEnemySprite(sprites, g.sheet, g.dir, 'death', 0);
      if (!spr) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, g.life / g.maxLife);
      const half = g.size / 2;
      ctx.drawImage(spr, Math.round(g.x - half - camX), Math.round(g.y - g.size + 2 - camY));
      ctx.restore();
    }
  }

  drawZombie(ctx, sprites, z, camX, camY) {
    const size = z.size || 24;
    const half = size / 2;
    const shakeX = z.hitShake > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;
    const drawX = Math.round(z.x - half - camX) + shakeX;
    const drawY = Math.round(z.y - size + 2 - camY);

    // Shadow
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 14, 0.45)';
    ctx.beginPath();
    ctx.ellipse(Math.round(z.x - camX), Math.round(z.y - 1 - camY), z.type === 'boss' ? 10 : 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const frameIdx = Math.floor((this._animTimer * 6 + (z.animPhase || 0))) % 2;
    const spr = getEnemySprite(sprites, z.sheet, z.dir, z.state, frameIdx);
    if (spr) {
      ctx.drawImage(spr, drawX, drawY);
    } else {
      ctx.fillStyle = z.type === 'boss' ? '#c93838' : '#58a85a';
      ctx.fillRect(drawX + 4, drawY + 4, size - 8, size - 6);
    }

    // HP bar (show if damaged or boss)
    if (z.hp < z.maxHp || z.type === 'boss') {
      const barW = z.type === 'boss' ? 28 : 18;
      const bx = Math.round(z.x - barW / 2 - camX);
      const by = drawY - 4;
      const pct = Math.max(0, Math.min(1, z.hp / (z.maxHp || 1)));
      ctx.fillStyle = 'rgba(8, 12, 16, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 4);
      ctx.fillStyle = z.type === 'boss' ? '#ff5c5c' : '#7ae067';
      ctx.fillRect(bx, by, Math.round(barW * pct), 2);
    }
  }

  drawProjectiles(ctx, camX, camY) {
    for (const pr of this.projectiles) {
      const sx = Math.round(pr.x - camX);
      const sy = Math.round(pr.y - camY);
      ctx.save();
      ctx.fillStyle = 'rgba(88, 240, 110, 0.45)';
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c8ff80';
      ctx.fillRect(sx - 1, sy - 1, 3, 3);
      ctx.restore();
    }
  }
}
