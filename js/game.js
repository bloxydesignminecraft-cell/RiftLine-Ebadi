import { createSpriteAtlas, getItemIcon } from './sprites.js?v=16';
import { Camera } from './camera.js?v=9';
import { Input } from './input.js?v=17';
import { BIOME, TILE_SIZE, WORLD_TILES, findSafeSpawn, sampleWorldTile } from './world/biomes.js?v=9';
import { ChunkManager, WORLD_PX } from './world/chunks.js?v=9';
import { Player } from './player.js?v=16';
import { DayNightCycle } from './daynight.js?v=9';
import { HUD } from './ui/hud.js?v=18';
import { EffectsManager } from './effects.js?v=16';
import { NetworkClient } from './net.js?v=16';
import { TouchControls } from './touch.js?v=17';
import { CombatManager } from './weapons.js?v=16';
import { MainMenu } from './ui/menu.js?v=16';
import { CustomMapManager } from './world/custom_map.js?v=17';
import { AudioManager } from './audio.js?v=17';
import { LootManager } from './loot.js?v=16';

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
    this.loot = new LootManager();
    this.audio = new AudioManager();
    this.net = new NetworkClient();
    this.touch = new TouchControls(this.input);
    this.onPickupSound = () => this.audio.play('pickup', 0.55, 0.05);

    this.animTime = 0;
    this.lastTimestamp = 0;
    this._accumulator = 0;
    this.rainDrops = this._initRain(120);
    this.rainIntensity = 0.6;
    this._lightningFlash = 0;
    this._lightningCooldown = 14 + Math.random() * 18;
    this._respawnRemaining = 0;
    this._stepTimer = 0;
    this._heartbeatTimer = 0;
    this._debugBiomeIndex = 0;
    this.pauseOpen = false;
    this.inventoryOpen = false;
    this.targetTile = null;
    this.targetObject = null;

    this._bindUIEvents();
    this._bindNetworkEvents();
    this.menu = new MainMenu(this);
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

    this.net.onLootOpen = (containerId) => {
      this.loot.applyNetworkOpen(containerId);
    };

    this.net.onRemoteShoot = (msg) => {
      this.combat.fireWeapon(msg.x, msg.y, msg.angle, msg.weaponId, msg.id, msg.angles || null, this.audio, this.player);
    };

    this.net.onPlayerDamaged = (msg) => {
      if (msg.id === this.net.localId) {
        const hadArmor = this.player.armor > 0;
        this.player.health = msg.hp;
        this.player.armor = msg.armor;
        this.player.hitFlashTimer = 0.2;
        this.camera.triggerShake(2.4, 0.14);
        this.combat.spawnImpact(this.player.x, this.player.y - 10, 'blood');
        this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `-${msg.dmg}`, '#ff5c5c');
        if (hadArmor) this.audio.play('armor_hit', 0.6, 0.04, 60);
        this.audio.playRandom(['player_hurt_1', 'player_hurt_2'], 0.65, 0.05, 80);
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
        this.audio.play('kill_confirm', 0.72, 0.02);
      }
      if (msg.victimId === this.net.localId) {
        this.player.alive = false;
        this.player.health = 0;
        this.player.deathTimer = 0;
        this.player.deaths = msg.victimDeaths ?? (this.player.deaths + 1);
        this.player.cancelReload();
        this._respawnRemaining = (msg.respawnMs || 5000) / 1000;
        this.hud.showDeathScreen(msg.killerName, msg.weaponId);
        this.hud.updateDeathCountdown(this._respawnRemaining);
        this.audio.play('player_death', 0.78, 0.02);
      } else {
        const rp = this.net.remotePlayers.get(msg.victimId);
        if (rp) {
          this.audio.playAt(Math.random() < 0.5 ? 'enemy_death_1' : 'enemy_death_2', rp.x, rp.y, this.player.x, this.player.y, 0.62, 420);
        }
      }
    };

    this.net.onPlayerRespawn = (p) => {
      if (p.id === this.net.localId) {
        this.player.respawn(p.x, p.y);
        this.camera.centerOn(this.player.x, this.player.y);
        this.hud.hideDeathScreen();
        this.audio.play('respawn', 0.65, 0.02);
      }
    };

    const respawnBtn = document.getElementById('respawn-btn');
    if (respawnBtn) {
      respawnBtn.addEventListener('click', () => {
        if (!this.player.alive && this._respawnRemaining <= 0) {
          this._performRespawn(true);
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
          this._selectHotbarSlot(Number(btn.dataset.slot));
          this.input.focusCanvas();
        }
      });
    }

    // Fullscreen buttons (Menu, HUD, Pause)
    const toggleFs = () => {
      this.audio.play('click', 0.45, 0.03);
      const doc = document;
      const el = doc.documentElement;
      if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
        (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
      } else {
        (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc)?.catch?.(() => {});
      }
    };
    document.getElementById('menu-fs-btn')?.addEventListener('click', toggleFs);
    document.getElementById('hud-fs-btn')?.addEventListener('click', toggleFs);
    document.getElementById('pause-fs-btn')?.addEventListener('click', toggleFs);

    // Pause / Settings modal
    document.getElementById('hud-pause-btn')?.addEventListener('click', () => this.togglePause());
    document.getElementById('pause-resume-btn')?.addEventListener('click', () => this.setPause(false));
    document.getElementById('pause-close-btn')?.addEventListener('click', () => this.setPause(false));
    document.getElementById('pause-mainmenu-btn')?.addEventListener('click', () => {
      this.audio.play('back', 0.5, 0.02);
      this.setPause(false);
      this.setInventory(false);
      this.net.disconnect();
      if (this.menu) this.menu.open();
    });

    // Pause tabs
    const pTabs = document.querySelectorAll('.pause-tab');
    pTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.play('click', 0.4, 0.03);
        const target = tab.dataset.ptab;
        pTabs.forEach((t) => t.classList.toggle('active', t === tab));
        ['general', 'audio', 'controls', 'mobile'].forEach((id) => {
          document.getElementById(`ptab-${id}`)?.classList.toggle('hidden', id !== target);
        });
        if (target === 'controls') this._renderKeybinds();
      });
    });

    // Audio sliders
    const sfxSlider = document.getElementById('set-sfx-vol');
    const sfxVal = document.getElementById('set-sfx-val');
    const ambSlider = document.getElementById('set-amb-vol');
    const ambVal = document.getElementById('set-amb-val');
    const muteBtn = document.getElementById('set-mute-btn');
    const muteText = document.getElementById('set-mute-text');
    if (sfxSlider && sfxVal) {
      sfxSlider.value = String(Math.round(this.audio.sfxVolume * 100));
      sfxVal.textContent = `${sfxSlider.value}%`;
      sfxSlider.addEventListener('input', () => {
        sfxVal.textContent = `${sfxSlider.value}%`;
        this.audio.setSfxVolume(Number(sfxSlider.value) / 100);
      });
    }
    if (ambSlider && ambVal) {
      ambSlider.value = String(Math.round(this.audio.ambienceVolume * 100));
      ambVal.textContent = `${ambSlider.value}%`;
      ambSlider.addEventListener('input', () => {
        ambVal.textContent = `${ambSlider.value}%`;
        this.audio.setAmbienceVolume(Number(ambSlider.value) / 100);
      });
    }
    if (muteBtn && muteText) {
      muteText.textContent = `MUTE ALL AUDIO: ${this.audio.muted ? 'ON' : 'OFF'}`;
      muteBtn.addEventListener('click', () => {
        const m = this.audio.toggleMute();
        muteText.textContent = `MUTE ALL AUDIO: ${m ? 'ON' : 'OFF'}`;
      });
    }

    // Mobile Touch settings
    const touchVisBtn = document.getElementById('set-touch-vis-btn');
    const touchVisText = document.getElementById('set-touch-vis-text');
    const touchScaleSlider = document.getElementById('set-touch-scale');
    const touchScaleVal = document.getElementById('set-touch-scale-val');
    if (touchVisBtn && touchVisText) {
      touchVisText.textContent = `TOUCH CONTROLS: ${this.touch.visible ? 'ON' : 'OFF'}`;
      touchVisBtn.addEventListener('click', () => {
        this.touch.setVisible(!this.touch.visible);
        touchVisText.textContent = `TOUCH CONTROLS: ${this.touch.visible ? 'ON' : 'OFF'}`;
      });
    }
    if (touchScaleSlider && touchScaleVal) {
      touchScaleSlider.value = String(Math.round(this.touch.scale * 100));
      touchScaleVal.textContent = `${touchScaleSlider.value}%`;
      touchScaleSlider.addEventListener('input', () => {
        touchScaleVal.textContent = `${touchScaleSlider.value}%`;
        this.touch.setScale(Number(touchScaleSlider.value) / 100);
      });
    }
    document.getElementById('set-touch-edit-btn')?.addEventListener('click', () => {
      this.setPause(false);
      this.touch.setEditMode(true);
    });
    document.getElementById('set-touch-reset-btn')?.addEventListener('click', () => {
      this.touch.resetLayout();
      this.audio.play('click', 0.45, 0.03);
    });
    document.getElementById('keybind-reset-btn')?.addEventListener('click', () => {
      this.input.resetKeybinds();
      this._renderKeybinds();
      this.audio.play('click', 0.45, 0.03);
    });

    // Inventory modal
    document.getElementById('hud-bag-btn')?.addEventListener('click', () => this.toggleInventory());
    document.getElementById('inv-close-btn')?.addEventListener('click', () => this.setInventory(false));
  }

  _renderKeybinds() {
    const list = document.getElementById('keybind-list');
    if (!list) return;
    const labels = {
      up: 'MOVE UP', down: 'MOVE DOWN', left: 'MOVE LEFT', right: 'MOVE RIGHT',
      reload: 'RELOAD', interact: 'OPEN CHEST', sprint: 'SPRINT', inventory: 'INVENTORY',
    };
    list.innerHTML = '';
    for (const [act, label] of Object.entries(labels)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'keybind-btn';
      const code = this.input.keybinds[act] || '';
      btn.innerHTML = `<span>${label}</span><strong>${code.replace('Key', '').replace('Left', '')}</strong>`;
      btn.addEventListener('click', () => {
        btn.classList.add('listening');
        btn.querySelector('strong').textContent = '...';
        this.input.onKeyCapture = (newCode) => {
          this.input.setKeybind(act, newCode);
          this._renderKeybinds();
          this.audio.play('confirm', 0.45, 0.02);
        };
      });
      list.appendChild(btn);
    }
  }

  _renderInventory() {
    const sum = document.getElementById('inv-summary');
    const grid = document.getElementById('inv-grid');
    const ammoEl = document.getElementById('inv-ammo');
    if (sum) {
      sum.innerHTML = `<span>CLASS: ${this.player.className.toUpperCase()}</span><span>HP ${Math.ceil(this.player.health)}/${this.player.maxHealth} • AR ${Math.ceil(this.player.armor)}/${this.player.maxArmor}</span>`;
    }
    if (grid) {
      grid.innerHTML = '';
      for (let i = 0; i < 9; i++) {
        const slot = this.player.hotbar[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `inv-slot${slot ? '' : ' empty'}${i === this.player.selectedSlot ? ' active-slot' : ''}`;

        const cv = document.createElement('canvas');
        cv.width = 32;
        cv.height = 20;
        if (slot) {
          const iconSrc = getItemIcon(this.sprites, slot.id);
          if (iconSrc) {
            const cctx = cv.getContext('2d');
            cctx.imageSmoothingEnabled = false;
            const sc = Math.min(cv.width / iconSrc.width, cv.height / iconSrc.height);
            const dw = Math.round(iconSrc.width * sc);
            const dh = Math.round(iconSrc.height * sc);
            cctx.drawImage(iconSrc, Math.floor((cv.width - dw) / 2), Math.floor((cv.height - dh) / 2), dw, dh);
          }
        }
        const lbl = document.createElement('span');
        lbl.className = 'inv-slot-label';
        lbl.textContent = slot ? `${slot.id.replace('_', ' ').toUpperCase()}${slot.count > 1 ? ' x' + slot.count : ''}` : `[${i + 1}] EMPTY`;

        btn.appendChild(cv);
        btn.appendChild(lbl);
        btn.addEventListener('click', () => {
          this._selectHotbarSlot(i);
          this._renderInventory();
        });
        grid.appendChild(btn);
      }
    }
    if (ammoEl) {
      ammoEl.innerHTML = Object.entries(this.player.ammo)
        .map(([k, v]) => `<div><span>${k.toUpperCase()}</span><strong>${v.mag} / ${v.reserve}</strong></div>`)
        .join('');
    }
  }

  togglePause() { this.setPause(!this.pauseOpen); }
  setPause(open) {
    this.pauseOpen = Boolean(open);
    if (this.pauseOpen) this.setInventory(false);
    document.getElementById('pause-modal')?.classList.toggle('hidden', !this.pauseOpen);
    this.audio.play(this.pauseOpen ? 'click' : 'back', 0.4, 0.03);
    if (!this.pauseOpen) this.input.focusCanvas();
  }

  toggleInventory() { this.setInventory(!this.inventoryOpen); }
  setInventory(open) {
    this.inventoryOpen = Boolean(open);
    if (this.inventoryOpen) {
      this.setPause(false);
      this._renderInventory();
    }
    document.getElementById('inventory-modal')?.classList.toggle('hidden', !this.inventoryOpen);
    if (!this.inventoryOpen) this.input.focusCanvas();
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

  _selectHotbarSlot(idx) {
    const prev = this.player.selectedSlot;
    this.player.selectSlot(idx);
    if (this.player.selectedSlot !== prev) {
      this.audio.play('hotbar_switch', 0.42, 0.04, 30);
      if (this.player.getHeldWeapon()) {
        this.audio.play('weapon_draw', 0.36, 0.04, 60);
      }
    }
  }

  _handleHotbarAndDebugInput() {
    for (let i = 0; i < 9; i++) {
      if (this.input.consumeCodePress(`Digit${i + 1}`)) {
        this._selectHotbarSlot(i);
      }
    }

    const wheel = this.input.consumeWheel();
    if (wheel !== 0) {
      this._selectHotbarSlot(this.player.selectedSlot + wheel);
    }

    if (this.input.consumePress('reload')) {
      this.player.startReload(this.audio);
    }

    if (this.input.consumeCodePress('KeyM')) {
      const muted = this.audio.toggleMute();
      this.effects.spawnFloatingText(this.player.x, this.player.y - 24, muted ? 'SOUND: OFF' : 'SOUND: ON', '#4fd2ff');
    }

    if (this.input.consumePress('pause')) {
      if (this.inventoryOpen) this.setInventory(false);
      else this.togglePause();
    }
    if (this.input.consumePress('inventory')) {
      this.toggleInventory();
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

  async loadCustomMap(mapId) {
    const customMap = await CustomMapManager.load(mapId);
    this.chunkManager = customMap;
    this.activeMapId = mapId;
    this.camera.worldWidth = customMap.widthPx;
    this.camera.worldHeight = customMap.heightPx;
    this.loot.initFromMap(customMap);
    // Spawn in one of the 4 quadrants with Pistol-only starter loadout
    const sp = customMap.getRandomSpawn();
    this.player.respawn(sp.x, sp.y);
    this.camera.centerOn(this.player.x, this.player.y);

    // Exact per-map time & rain settings:
    // Map 1: Morning + No Rain | Map 2: Morning + Light Rain | Map 3: Night + Heavy Rain
    this.dayNight.time = customMap.config.startTime ?? 0.36;
    this.rainIntensity = customMap.config.rainIntensity ?? 0;
    this.audio.setRainLevel(this.rainIntensity);
    return customMap;
  }

  _performRespawn(inPlace = true) {
    let sx = this.player.x;
    let sy = this.player.y;
    if (!inPlace) {
      if (this.chunkManager && typeof this.chunkManager.getRandomSpawn === 'function') {
        const sp = this.chunkManager.getRandomSpawn();
        sx = sp.x;
        sy = sp.y;
      } else {
        const base = findSafeSpawn(this.seed);
        sx = base.x;
        sy = base.y;
      }
    }

    this.player.respawn(sx, sy);
    this.camera.centerOn(this.player.x, this.player.y);
    this.hud.hideDeathScreen();
    this.audio.play('respawn', 0.65, 0.02);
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

    // Tap/Click directly on an unopened chest within reach to open it (great for mobile & PC!)
    if (this.input.mouse.justPressedLeft && mouseWorld && this.loot) {
      for (const c of this.loot.containers) {
        if (c.opened || (c.kind !== 'chest' && c.kind !== 'weapons_case')) continue;
        const clickInside =
          mouseWorld.x >= c.x - 6 && mouseWorld.x <= c.x + c.w + 6 &&
          mouseWorld.y >= c.y - 6 && mouseWorld.y <= c.y + c.h + 6;
        if (clickInside && Math.hypot(this.player.x - c.cx, this.player.y - c.cy) <= 68) {
          this.loot.openContainer(c, this.effects, this.audio, this.net, true);
          return;
        }
      }
    }

    // 360° aiming with mouse when holding a weapon
    if (heldWeapon && mouseWorld) {
      this.player.aimAt(mouseWorld.x, mouseWorld.y);
      this.targetTile = null;
      this.targetObject = null;

      // Mobile & PC: holding screen fires continuously (auto guns full speed, semi guns at fireRate!)
      const wantFire = this.input.mouse.leftDown || this.input.isDown('action') || this.input.mouse.justPressedLeft;

      if (wantFire) {
        const res = this.player.tryFire(this.combat, this.camera, this.effects, this.audio);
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

    // While Main Menu is active, pause gameplay input & combat
    if (this.menu && this.menu.active) {
      this.dayNight.update(dt * 0.25);
      this.chunkManager.updateActiveChunks(
        this.camera.snapX,
        this.camera.snapY,
        this.camera.viewWidth,
        this.camera.viewHeight
      );
      return;
    }

    this._handleHotbarAndDebugInput();
    if (this.pauseOpen || this.inventoryOpen || this.touch.editMode) {
      this.net.update(dt, this.player);
      this.hud.update(this.player, this.dayNight, this.chunkManager, this.camera, dt, this.net.pingMs);
      return;
    }
    this.dayNight.update(dt);

    this.chunkManager.updateActiveChunks(
      this.camera.snapX,
      this.camera.snapY,
      this.camera.viewWidth,
      this.camera.viewHeight
    );

    this.player.update(dt, this.input, this.chunkManager);
    if (!this.player.alive) {
      if (this._respawnRemaining > 0) {
        this._respawnRemaining = Math.max(0, this._respawnRemaining - dt);
        this.hud.updateDeathCountdown(this._respawnRemaining);
        if (this._respawnRemaining <= 0) {
          // Automatic respawn in place after 5 seconds!
          this._performRespawn(true);
        }
      }
    }
    this._handleInteraction();
    this.combat.update(dt, this.chunkManager, this.effects, this.camera, this.net, this.player, this.audio, this.loot);
    this.loot.update(dt, this.player, this.input, this.chunkManager, this.effects, this.audio, this.net);
    this.chunkManager.updateObjects(dt);

    // Biome-aware footsteps
    if (this.player.alive && this.player.moving && !this.player.flyMode) {
      const sprinting = this.input.isDown('sprint');
      this._stepTimer -= dt;
      if (this._stepTimer <= 0) {
        const tx = Math.floor(this.player.x / TILE_SIZE);
        const ty = Math.floor(this.player.y / TILE_SIZE);
        const b = this.chunkManager.getTileInfo(tx, ty).biome;
        this.audio.playFootstep(b, sprinting);
        this._stepTimer = sprinting ? 0.23 : 0.34;
      }
    } else {
      this._stepTimer = 0.08;
    }

    // Low HP heartbeat
    if (this.player.alive && this.player.health > 0 && this.player.health <= 30) {
      this._heartbeatTimer -= dt;
      if (this._heartbeatTimer <= 0) {
        this.audio.play('low_hp_heartbeat', 0.5, 0.02, 400);
        this._heartbeatTimer = 1.1;
      }
    }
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

    if (this.rainIntensity >= 0.8) {
      if (this._lightningFlash > 0) {
        this._lightningFlash = Math.max(0, this._lightningFlash - dt * 3.5);
      } else {
        this._lightningCooldown -= dt;
        if (this._lightningCooldown <= 0) {
          this._lightningFlash = 0.28;
          this._lightningCooldown = 14 + Math.random() * 20;
          this.audio.play('thunder', 0.48, 0.08, 1000);
        }
      }
    } else {
      this._lightningFlash = 0;
    }

    this.hud.update(this.player, this.dayNight, this.chunkManager, this.camera, dt, this.net.pingMs);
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

    // 3. Dropped items, loot chests/drops & spent shell casings
    this.combat.drawGroundLayer(ctx, this.sprites, camX, camY);
    this.loot.draw(ctx, this.sprites, camX, camY, this.animTime);
    this.effects.drawDrops(ctx, this.sprites, camX, camY, this.animTime);

    // 4. Entity & prop layer (Y-sorted)
    const isCustomMap = typeof this.chunkManager.getLights === 'function';
    const renderList = isCustomMap ? [] : this.chunkManager.getVisibleObjects(camX, camY, vw, vh);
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

    // 6. Weather / Rain / Snow / Fog layer (respects per-map rainIntensity: 0 = clear, 0.4 = light, 1.0 = heavy storm)
    const pTx = Math.floor(this.player.x / TILE_SIZE);
    const pTy = Math.floor(this.player.y / TILE_SIZE);
    const curBiome = this.chunkManager.getTileInfo(pTx, pTy).biome;
    const isSnow = curBiome === BIOME.SNOW;

    if (this.rainIntensity > 0.01) {
      const weatherSheet = this.sprites.weather;
      if (weatherSheet) {
        const frames = isSnow ? weatherSheet.snow : this.rainIntensity >= 0.8 ? weatherSheet.stormRain : weatherSheet.rain;
        const frame = frames[Math.floor(this.animTime * (isSnow ? 4 : this.rainIntensity >= 0.8 ? 14 : 9)) % frames.length];
        if (frame) {
          const speedMult = this.rainIntensity >= 0.8 ? 1.35 : 0.85;
          const offX = Math.floor((this.animTime * (isSnow ? -10 : -28 * speedMult)) % 32);
          const offY = Math.floor((this.animTime * (isSnow ? 24 : 96 * speedMult)) % 32);
          ctx.save();
          ctx.globalAlpha = isSnow ? 0.55 : 0.16 + this.rainIntensity * 0.28;
          for (let y = offY - 32; y < vh + 32; y += 32) {
            for (let x = offX - 32; x < vw + 32; x += 32) {
              ctx.drawImage(frame, x, y);
            }
          }
          ctx.restore();
        }
      }

      if (!isSnow) {
        const dropCount = Math.floor(this.rainDrops.length * this.rainIntensity);
        ctx.strokeStyle = `rgba(170, 212, 240, ${(0.14 + this.rainIntensity * 0.22).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < dropCount; i++) {
          const drop = this.rainDrops[i];
          const rx = Math.round(drop.x);
          const ry = Math.round(drop.y);
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 1, ry + drop.len);
        }
        ctx.stroke();
      }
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
    const lightObjects = isCustomMap
      ? this.chunkManager.getLights()
      : renderList.filter((o) => o && o.type === 'brazier');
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
