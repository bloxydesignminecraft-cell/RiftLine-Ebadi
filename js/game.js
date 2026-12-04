import { createSpriteAtlas } from './sprites.js?v=6';
import { Camera } from './camera.js?v=6';
import { Input } from './input.js?v=6';
import { BIOME, TILE_SIZE, WORLD_TILES, findSafeSpawn, sampleWorldTile } from './world/biomes.js?v=6';
import { ChunkManager, WORLD_PX } from './world/chunks.js?v=6';
import { Player } from './player.js?v=6';
import { DayNightCycle } from './daynight.js?v=6';
import { HUD } from './ui/hud.js?v=6';
import { EffectsManager } from './effects.js?v=6';
import { NetworkClient } from './net.js?v=8';
import { TouchControls } from './touch.js?v=6';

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
    this.net = new NetworkClient();
    this.touch = new TouchControls(this.input);
    this.onPickupSound = null; // Audio hook (Stage E)

    this.animTime = 0;
    this.lastTimestamp = 0;
    this._accumulator = 0;
    this.rainDrops = this._initRain(80);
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
          this.player.selectedSlot = Number(btn.dataset.slot);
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
    this.player.addItem('wooden_axe', 1);
    this.player.addItem('wooden_pickaxe', 1);
    this.player.addItem('wood', 10);
    this.player.addItem('stone', 10);
    this.player.addItem('berries', 5);
    this.effects.spawnFloatingText(this.player.x, this.player.y - 22, '+Starter Gear', '#9be38d');
  }

  _handleHotbarAndDebugInput() {
    for (let i = 0; i < 9; i++) {
      if (this.input.consumeCodePress(`Digit${i + 1}`)) {
        this.player.selectedSlot = i;
      }
    }

    const wheel = this.input.consumeWheel();
    if (wheel !== 0) {
      this.player.selectedSlot = (this.player.selectedSlot + wheel + 9) % 9;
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
        const order = [BIOME.FOREST, BIOME.MEADOW, BIOME.COAST];
        const target = order[this._debugBiomeIndex % order.length];
        this._debugBiomeIndex += 1;
        this.teleportToBiome(target);
      }
      if (this.input.consumeCodePress('KeyG')) {
        this._giveStarterItems();
      }
      if (this.input.consumeCodePress('KeyK')) {
        this.effects.spawnFloatingText(this.player.x, this.player.y - 22, 'Enemies: Stage D', '#e69b7a');
      }
    }
  }

  _getMouseWorld() {
    if (this.input.mouse.x <= 0 && this.input.mouse.y <= 0) return null;
    return {
      x: this.input.mouse.x / this.camera.scale + this.camera.snapX,
      y: this.input.mouse.y / this.camera.scale + this.camera.snapY,
    };
  }

  _handleInteraction() {
    const mouseWorld = this._getMouseWorld();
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
    this._handleInteraction();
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

    // 3. Dropped items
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

    // 5. Particles & floating texts
    this.effects.drawParticles(ctx, camX, camY);
    this.effects.drawFloatingTexts(ctx, camX, camY);

    // 6. Weather / Rain layer
    ctx.strokeStyle = 'rgba(165, 205, 235, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const drop of this.rainDrops) {
      const rx = Math.round(drop.x);
      const ry = Math.round(drop.y);
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 1, ry + drop.len);
    }
    ctx.stroke();

    // 7. Day/Night sky tint overlay
    const tint = this.dayNight.getSkyTint();
    if (tint.a > 0.005) {
      ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${tint.a.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
    }
  }
}
