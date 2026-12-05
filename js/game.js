import { createSpriteAtlas } from './sprites.js?v=11';
import { Camera } from './camera.js?v=9';
import { Input } from './input.js?v=10';
import { BIOME, TILE_SIZE, WORLD_TILES, findSafeSpawn, sampleWorldTile } from './world/biomes.js?v=9';
import { ChunkManager, WORLD_PX } from './world/chunks.js?v=9';
import { Player } from './player.js?v=11';
import { DayNightCycle } from './daynight.js?v=9';
import { HUD } from './ui/hud.js?v=11';
import { EffectsManager } from './effects.js?v=11';
import { NetworkClient } from './net.js?v=11';
import { TouchControls } from './touch.js?v=9';
import { CombatManager } from './weapons.js?v=11';

const FIXED_DT = 1 / 60;

/**
 * Main game coordinator.
 */
export class Game {
  constructor(canvas, seed = 4042026, sprites = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;

    this.seed = seed;
    this.sprites = sprites || createSpriteAtlas();
    this.input = new Input(canvas);
    this.chunkManager = new ChunkManager(this.seed, this.sprites);
    this.camera = new Camera(this.canvas, WORLD_PX, WORLD_PX);

    const spawn = findSafeSpawn(this.seed);
    this.player = new Player(spawn.x, spawn.y);
    this.camera.centerOn(this.player.x, this.player.y);

    this.dayNight = new DayNightCycle();
    this.hud = new HUD(this.sprites);
    this.effects = new EffectsManager();
    this.combat = new CombatManager();
    this.net = new NetworkClient();
    this.touch = new TouchControls(this.input);
    this.onPickupSound = null; // Audio hook (Stage E)

    this.animTime = 0;
    this.lastTimestamp = 0;
    this._accumulator = 0;
    this.rainDrops = this._initRain(90);
    this._lightningFlash = 0;
    this._lightningCooldown = 14 + Math.random() * 18;
    this._respawnRemaining = 0;
    this._debugBiomeIndex = 0;
    this.targetTile = null;
    this.targetObject = null;

    this._bindUIEvents();
    this._bindNetworkEvents();
    window.__game = this;
  }

  _bindNetworkEvents() {
    const netBtn = document.getElementById('net-btn');
    const netModal = document.getElementById('net-modal');
    const netName = document.getElementById('net-name');
    const netRoom = document.getElementById('net-room');
    const netUrl = document.getElementById('net-url');
    const netConnect = document.getElementById('net-connect');
    const netClose = document.getElementById('net-close');

    if (netName) netName.value = this.net.name;
    if (netRoom) netRoom.value = this.net.room;
    if (netUrl) netUrl.value = this.net.serverUrl;

    this.net.onStatusChange = ({ connected, connecting, count }) => {
      if (!netBtn) return;
      netBtn.classList.toggle('online', connected);
      if (connected) {
        netBtn.textContent = `● Online (${count})`;
        if (netConnect) netConnect.textContent = 'Disconnect';
      } else if (connecting) {
        netBtn.textContent = '◐ Connecting...';
      } else {
        netBtn.textContent = '● Offline (Play Online)';
        if (netConnect) netConnect.textContent = 'Connect';
      }
    };

    this.net.onTimeSync = (day, time) => {
      this.dayNight.day = day;
      this.dayNight.time = time;
    };

    this.net.onObjectHit = (msg) => {
      this.chunkManager.applyNetworkState(msg.tx, msg.ty, msg.state, this.effects);
    };

    this.net.onRemoteShoot = (msg) => {
      this.combat.fireWeapon(msg.x, msg.y, msg.angle, msg.weaponId, msg.id, msg.angles || null);
    };

    this.net.onPlayerDamaged = (msg) => {
      if (msg.id === this.net.localId) {
        this.player.health = msg.hp;
        this.player.armor = msg.armor;
        this.player.hitFlashTimer = 0.2;
        this.camera.triggerShake(2.4, 0.14);
        this.combat.spawnImpact(this.player.x, this.player.y - 10, 'blood');
        this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `-${msg.dmg}`, '#ff5c5c');
      } else {
        const rp = this.net.remotePlayers.get(msg.id);
        if (rp) {
          this.effects.spawnFloatingText(rp.x, rp.y - 24, `-${msg.dmg}`, '#ffd275');
        }
      }
    };

    this.net.onPlayerKilled = (msg) => {
      this.hud.addKillfeed(msg.killerName, msg.weaponId, msg.victimName);
      if (msg.killerId === this.net.localId) {
        this.player.kills = msg.killerKills ?? (this.player.kills + 1);
        this.effects.spawnFloatingText(this.player.x, this.player.y - 28, `ELIMINATED ${msg.victimName}!`, '#9be38d');
      }
      if (msg.victimId === this.net.localId) {
        this.player.alive = false;
        this.player.health = 0;
        this.player.deathTimer = 0;
        this.player.deaths = msg.victimDeaths ?? (this.player.deaths + 1);
        this.player.cancelReload();
        this._respawnRemaining = (msg.respawnMs || 4000) / 1000;
        this.hud.showDeathScreen(msg.killerName, msg.weaponId);
        this.hud.updateDeathCountdown(this._respawnRemaining);
      }
    };

    this.net.onPlayerRespawn = (p) => {
      if (p.id === this.net.localId) {
        this.player.respawn(p.x, p.y);
        this.camera.centerOn(this.player.x, this.player.y);
        this.hud.hideDeathScreen();
      }
    };

    const respawnBtn = document.getElementById('respawn-btn');
    if (respawnBtn) {
      respawnBtn.addEventListener('click', () => {
        if (!this.player.alive && this._respawnRemaining <= 0) {
          this._performRespawn();
        }
      });
    }

    if (netBtn && netModal) {
      netBtn.addEventListener('click', () => netModal.classList.toggle('hidden'));
    }
    if (netClose && netModal) {
      netClose.addEventListener('click', () => {
        netModal.classList.add('hidden');
        this.input.focusCanvas();
      });
    }
    if (netConnect) {
      netConnect.addEventListener('click', () => {
        if (this.net.connected) {
          this.net.disconnect();
        } else {
          this.net.connect(netUrl?.value, netName?.value, netRoom?.value, this.player);
          if (netModal) netModal.classList.add('hidden');
          this.input.focusCanvas();
        }
      });
    }

    if (new URLSearchParams(window.location.search).has('server') && this.net.serverUrl) {
      this.net.connect(this.net.serverUrl, this.net.name, this.net.room, this.player);
    }
  }

  _initRain(count) {
    const drops = [];
    for (let i = 0; i < count; i++) {
      drops.push({
        x: Math.random() * 480,
        y: Math.random() * 270,
        len: 5 + Math.floor(Math.random() * 5),
        speed: 185 + Math.random() * 75,
      });
    }
    return drops;
  }

  _bindUIEvents() {
    window.addEventListener('resize', () => {
      this.camera.resize();
    });

    const hotbar = document.getElementById('hud-hotbar');
    if (hotbar) {
      hotbar.addEventListener('click', (e) => {
        const btn = e.target.closest('.hotbar-slot');
        if (btn && btn.dataset.slot !== undefined) {
          this.player.selectSlot(Number(btn.dataset.slot));
          this.input.focusCanvas();
        }
      });
    }
  }

  teleportToBiome(targetBiome) {
    const center = Math.floor(WORLD_TILES / 2);
    for (let r = 0; r < 170; r += 2) {
      for (let dy = -r; dy <= r; dy += 2) {
        for (let dx = -r; dx <= r; dx += 2) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = center + dx;
          const ty = center + dy;
          if (tx < 4 || ty < 4 || tx >= WORLD_TILES - 4 || ty >= WORLD_TILES - 4) continue;
          const info = sampleWorldTile(tx, ty, this.seed);
          if (info.biome === targetBiome && info.tile > 1) {
            const wx = tx * TILE_SIZE + 8;
            const wy = ty * TILE_SIZE + 8;
            if (!this.chunkManager.isSolidAt(wx - 5, wy - 6, 10, 6)) {
              this.player.x = wx;
              this.player.y = wy;
              this.camera.centerOn(this.player.x, this.player.y);
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  _giveStarterItems() {
    this.player.addItem('grenade', 3);
    this.player.addItem('wood', 10);
    this.player.addItem('stone', 10);
    for (const st of Object.values(this.player.ammo)) {
      st.reserve += 60;
    }
    this.effects.spawnFloatingText(this.player.x, this.player.y - 24, '+Ammo & Gear', '#9be38d');
  }

  _handleHotbarAndDebugInput() {
    for (let i = 0; i < 9; i++) {
      if (this.input.consumeCodePress(`Digit${i + 1}`)) {
        this.player.selectSlot(i);
      }
    }

    const wheel = this.input.consumeWheel();
    if (wheel !== 0) {
      this.player.selectSlot(this.player.selectedSlot + wheel);
    }

    if (this.input.consumePress('reload')) {
      this.player.startReload();
    }

    if (this.input.consumePress('debug')) {
      this.hud.toggleDebug();
    }

    if (this.hud.debugVisible) {
      if (this.input.consumeCodePress('KeyT')) {
        this.dayNight.advanceHours(2);
      }
      if (this.input.consumeCodePress('KeyF')) {
        this.player.flyMode = !this.player.flyMode;
      }
      if (this.input.consumeCodePress('KeyB')) {
        const order = [
          BIOME.DENSE_FOREST,
          BIOME.GRASSLANDS,
          BIOME.SWAMP,
          BIOME.SNOW,
          BIOME.INDUSTRIAL,
          BIOME.ABANDONED,
          BIOME.COAST,
        ];
        const target = order[this._debugBiomeIndex % order.length];
        this._debugBiomeIndex += 1;
        this.teleportToBiome(target);
      }
      if (this.input.consumeCodePress('KeyC')) {
        const cls = this.player.cycleClass();
        this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `Class: ${cls.toUpperCase()}`, '#9be38d');
      }
      if (this.input.consumeCodePress('KeyG')) {
        this._giveStarterItems();
      }
    }
  }

  _getMouseWorld() {
    if (!this.input.mouse.moved && this.input.mouse.x <= 0 && this.input.mouse.y <= 0) return null;
    return {
      x: this.input.mouse.x / this.camera.scale + this.camera.snapX,
      y: this.input.mouse.y / this.camera.scale + this.camera.snapY,
    };
  }

  _performRespawn() {
    const base = findSafeSpawn(this.seed);
    // Offset slightly so respawning players don't stack on exact pixel
    const angle = Math.random() * Math.PI * 2;
    const dist = 16 + Math.random() * 24;
    const rx = base.x + Math.cos(angle) * dist;
    const ry = base.y + Math.sin(angle) * dist;
    const safe = !this.chunkManager.isSolidAt(rx - 5, ry - 6, 10, 6);
    const sx = safe ? rx : base.x;
    const sy = safe ? ry : base.y;

    this.player.respawn(sx, sy);
    this.camera.centerOn(this.player.x, this.player.y);
    this.hud.hideDeathScreen();
    this.net.sendRespawn(sx, sy);
    this.input.focusCanvas();
  }

  _handleInteraction() {
    if (!this.player.alive) {
      this.targetTile = null;
      this.targetObject = null;
      return;
    }
    const mouseWorld = this._getMouseWorld();
    const heldWeapon = this.player.getHeldWeapon();

    // 360° aiming with mouse when holding a weapon
    if (heldWeapon && mouseWorld) {
      this.player.aimAt(mouseWorld.x, mouseWorld.y);
      this.targetTile = null;
      this.targetObject = null;

      const wantFire = heldWeapon.auto
        ? (this.input.mouse.leftDown || this.input.isDown('action'))
        : (this.input.mouse.justPressedLeft || this.input.consumePress('action'));

      if (wantFire) {
        const res = this.player.tryFire(this.combat, this.camera, this.effects);
        if (res && this.net.connected) {
          this.net.sendShoot(heldWeapon.id, res.x, res.y, res.angle, res.angles || null);
        }
      }
      return;
    }

    // Melee / harvesting mode when holding tool or non-weapon
    this.targetTile = this.player.getTargetTile(mouseWorld);
    this.targetObject = this.chunkManager.getObjectAtTile(this.targetTile.tx, this.targetTile.ty);

    const usingMouse = this.input.mouse.leftDown;
    const usingKey = this.input.isDown('action');
    if ((usingMouse || usingKey) && this.player.actionCooldown <= 0) {
      if (usingMouse && mouseWorld) {
        this.player.faceToward(mouseWorld.x, mouseWorld.y);
        this.targetTile = this.player.getTargetTile(mouseWorld);
        this.targetObject = this.chunkManager.getObjectAtTile(this.targetTile.tx, this.targetTile.ty);
      }

      this.player.triggerSwing();

      if (this.targetObject) {
        const prevType = this.targetObject.type;
        const wasBerries = this.targetObject.hasBerries;
        const dmg = this.player.getToolDamage(this.targetObject.type);
        const changed = this.chunkManager.damageObject(this.targetObject, dmg, this.effects);
        this.camera.triggerShake(1.0, 0.08);

        let netState = 'hit';
        if (changed) {
          if (prevType === 'bush' && wasBerries) netState = 'picked';
          else if (prevType === 'tree') netState = 'stump';
          else netState = 'destroyed';
        }
        this.net.sendObjectHit(this.targetTile.tx, this.targetTile.ty, dmg, netState);
      }
    }
  }

  start() {
    const loop = (timestamp) => {
      if (!this.lastTimestamp) this.lastTimestamp = timestamp;
      const frameDt = Math.min(0.1, (timestamp - this.lastTimestamp) / 1000);
      this.lastTimestamp = timestamp;

      this._accumulator += frameDt;
      while (this._accumulator >= FIXED_DT) {
        this.update(FIXED_DT);
        this.input.endFrame();
        this._accumulator -= FIXED_DT;
      }

      this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  update(dt) {
    this.animTime += dt;

    this._handleHotbarAndDebugInput();
    this.dayNight.update(dt);

    this.chunkManager.updateActiveChunks(
      this.camera.snapX,
      this.camera.snapY,
      this.camera.viewWidth,
      this.camera.viewHeight
    );

    this.player.update(dt, this.input, this.chunkManager);
    if (!this.player.alive && this._respawnRemaining > 0) {
      this._respawnRemaining = Math.max(0, this._respawnRemaining - dt);
      this.hud.updateDeathCountdown(this._respawnRemaining);
    }
    this._handleInteraction();
    this.combat.update(dt, this.chunkManager, this.effects, this.camera, this.net, this.player);
    this.chunkManager.updateObjects(dt);
    while (this.net.pendingDeltas.length > 0) {
      const d = this.net.pendingDeltas.shift();
      this.chunkManager.applyNetworkState(d.tx, d.ty, d.state);
    }
    this.net.update(dt, this.player);
    this.effects.update(dt, this.player, (itemId, count) => {
      if (this.onPickupSound) this.onPickupSound(itemId, count);
    });

    this.camera.follow(this.player, dt);

    const vw = this.camera.viewWidth;
    const vh = this.camera.viewHeight;
    for (const drop of this.rainDrops) {
      drop.x -= drop.speed * 0.22 * dt;
      drop.y += drop.speed * dt;
      if (drop.y > vh + 10 || drop.x < -10) {
        drop.x = Math.random() * (vw + 40);
        drop.y = -10 - Math.random() * 20;
      }
    }

    if (this._lightningFlash > 0) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt * 3.5);
    } else {
      this._lightningCooldown -= dt;
      if (this._lightningCooldown <= 0) {
        this._lightningFlash = 0.28;
        this._lightningCooldown = 16 + Math.random() * 24;
      }
    }

    this.hud.update(this.player, this.dayNight, this.chunkManager, this.camera, dt);
  }

  _drawTargetHighlight(ctx, camX, camY) {
    if (!this.targetTile) return;
    const sx = this.targetTile.tx * TILE_SIZE - camX;
    const sy = this.targetTile.ty * TILE_SIZE - camY;
    const pulse = 0.45 + 0.2 * Math.sin(this.animTime * 5);

    ctx.save();
    ctx.globalAlpha = this.targetObject ? pulse + 0.2 : pulse * 0.65;
    ctx.fillStyle = this.targetObject ? '#f7d87c' : '#e8eef2';
    // Crisp 1px corner brackets
    const s = TILE_SIZE;
    ctx.fillRect(sx, sy, 4, 1);
    ctx.fillRect(sx, sy, 1, 4);
    ctx.fillRect(sx + s - 4, sy, 4, 1);
    ctx.fillRect(sx + s - 1, sy, 1, 4);
    ctx.fillRect(sx, sy + s - 1, 4, 1);
    ctx.fillRect(sx, sy + s - 4, 1, 4);
    ctx.fillRect(sx + s - 4, sy + s - 1, 4, 1);
    ctx.fillRect(sx + s - 1, sy + s - 4, 1, 4);
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const camX = this.camera.snapX;
    const camY = this.camera.snapY;
    const vw = this.camera.viewWidth;
    const vh = this.camera.viewHeight;

    ctx.clearRect(0, 0, vw, vh);

    // 1. Ground layer
    this.chunkManager.drawGround(ctx, camX, camY, vw, vh, this.animTime);

    // 2. Target tile highlight
    this._drawTargetHighlight(ctx, camX, camY);

    // 3. Dropped items & spent shell casings
    this.combat.drawGroundLayer(ctx, this.sprites, camX, camY);
    this.effects.drawDrops(ctx, this.sprites, camX, camY, this.animTime);

    // 4. Entity & prop layer (Y-sorted)
    const renderList = this.chunkManager.getVisibleObjects(camX, camY, vw, vh);
    renderList.push(this.player);
    renderList.push(...this.net.getRenderPlayers());
    renderList.sort((a, b) => a.getSortY() - b.getSortY());

    for (const item of renderList) {
      if (item === this.player) {
        this.player.draw(ctx, this.sprites, camX, camY);
      } else if (item.isRemote) {
        this.net.drawRemotePlayer(ctx, this.sprites, item.rp, camX, camY);
      } else {
        this.chunkManager.drawObject(ctx, item, camX, camY);
      }
    }

    // 5. Combat VFX (bullets, tracers, grenades, muzzle flashes, impacts, explosions), particles & floating texts
    this.combat.drawCombatLayer(ctx, this.sprites, camX, camY);
    this.effects.drawParticles(ctx, camX, camY);
    this.effects.drawFloatingTexts(ctx, camX, camY);

    // 6. Weather / Rain / Snow / Fog layer (remake weather sheets + crisp streaks)
    const pTx = Math.floor(this.player.x / TILE_SIZE);
    const pTy = Math.floor(this.player.y / TILE_SIZE);
    const curBiome = this.chunkManager.getTileInfo(pTx, pTy).biome;
    const isSnow = curBiome === BIOME.SNOW;

    const weatherSheet = this.sprites.weather;
    if (weatherSheet) {
      const frames = isSnow ? weatherSheet.snow : weatherSheet.rain;
      const frame = frames[Math.floor(this.animTime * (isSnow ? 4 : 10)) % frames.length];
      if (frame) {
        const offX = Math.floor((this.animTime * (isSnow ? -10 : -28)) % 32);
        const offY = Math.floor((this.animTime * (isSnow ? 24 : 96)) % 32);
        ctx.save();
        ctx.globalAlpha = isSnow ? 0.55 : 0.32;
        for (let y = offY - 32; y < vh + 32; y += 32) {
          for (let x = offX - 32; x < vw + 32; x += 32) {
            ctx.drawImage(frame, x, y);
          }
        }
        ctx.restore();
      }
    }

    if (!isSnow) {
      ctx.strokeStyle = 'rgba(170, 212, 240, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const drop of this.rainDrops) {
        const rx = Math.round(drop.x);
        const ry = Math.round(drop.y);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 1, ry + drop.len);
      }
      ctx.stroke();
    }

    // Subtle biome fog overlay (weather_fog_overlays.png)
    const fogs = this.sprites.fogOverlays;
    if (fogs) {
      let fogTile = null;
      let fogAlpha = 0;
      if (curBiome === BIOME.SWAMP) {
        fogTile = fogs.toxic;
        fogAlpha = 0.22;
      } else if (curBiome === BIOME.DENSE_FOREST || curBiome === BIOME.ABANDONED) {
        fogTile = fogs.light;
        fogAlpha = 0.14;
      } else if (curBiome === BIOME.INDUSTRIAL) {
        fogTile = fogs.storm;
        fogAlpha = 0.12;
      }
      if (fogTile && fogAlpha > 0) {
        const fx = Math.floor((this.animTime * 6 - camX * 0.3) % 64);
        const fy = Math.floor((this.animTime * 2 - camY * 0.3) % 64);
        ctx.save();
        ctx.globalAlpha = fogAlpha;
        for (let y = fy - 64; y < vh + 64; y += 64) {
          for (let x = fx - 64; x < vw + 64; x += 64) {
            ctx.drawImage(fogTile, x, y);
          }
        }
        ctx.restore();
      }
    }

    // 7. Day/Night dynamic lighting pass (with player halo + campfire/lamp glow)
    const lightObjects = renderList.filter((o) => o && o.type === 'brazier');
    this.dayNight.renderLighting(ctx, vw, vh, camX, camY, this.player, lightObjects, this.sprites, this.animTime);

    // Subtle distant lightning flash
    if (this._lightningFlash > 0.01 && !isSnow) {
      ctx.fillStyle = `rgba(210, 232, 255, ${this._lightningFlash.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
    }

    // 8. 360° Pixel Crosshair at mouse cursor
    this._drawCrosshair(ctx);
  }

  _drawCrosshair(ctx) {
    if (!this.input.mouse.moved) return;
    const mx = Math.round(this.input.mouse.x / this.camera.scale);
    const my = Math.round(this.input.mouse.y / this.camera.scale);
    const weapon = this.player.getHeldWeapon();
    const bloom = Math.round(weapon ? 3 + this.player.recoilOffset * 0.9 : 2);
    const color = this.player.reloading ? '#f2c14e' : weapon ? '#ff5c4d' : '#e8eef2';

    ctx.save();
    // Dark outline for contrast in both snow and night
    ctx.fillStyle = 'rgba(8, 12, 16, 0.85)';
    ctx.fillRect(mx - bloom - 4, my - 1, 4, 3);
    ctx.fillRect(mx + bloom + 1, my - 1, 4, 3);
    ctx.fillRect(mx - 1, my - bloom - 4, 3, 4);
    ctx.fillRect(mx - 1, my + bloom + 1, 3, 4);

    ctx.fillStyle = color;
    ctx.fillRect(mx - bloom - 3, my, 3, 1);
    ctx.fillRect(mx + bloom + 1, my, 3, 1);
    ctx.fillRect(mx, my - bloom - 3, 1, 3);
    ctx.fillRect(mx, my + bloom + 1, 1, 3);
    ctx.fillRect(mx, my, 1, 1);

    if (this.player.reloading && this.player.reloadDuration > 0) {
      const progress = 1 - Math.max(0, this.player.reloadTimer / this.player.reloadDuration);
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
    }
    ctx.restore();
  }
}
