import { GAME_CONFIG } from './config.js?v=25';
import { createSpriteAtlas, getItemIcon } from './sprites.js?v=20';
import { Camera } from './camera.js?v=25';
import { Input } from './input.js?v=25';
import { BIOME, TILE_SIZE } from './world/biomes.js?v=20';
import { Player } from './player.js?v=25';
import { DayNightCycle } from './daynight.js?v=23';
import { HUD } from './ui/hud.js?v=23';
import { EffectsManager } from './effects.js?v=25';
import { NetworkClient } from './net.js?v=25';
import { TouchControls } from './touch.js?v=24';
import { CombatManager, WEAPONS } from './weapons.js?v=25';
import { MainMenu, saveCareerStats } from './ui/menu.js?v=23';
import { ChatManager } from './ui/chat.js?v=21';
import { CustomMapManager } from './world/custom_map.js?v=25';
import { AudioManager } from './audio.js?v=23';
import { LootManager } from './loot.js?v=25';
import { ZombieManager } from './zombies.js?v=25';
import { JuiceManager } from './juice.js?v=23';

const FIXED_DT = 1 / 60;
const IS_LOCALHOST = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const QUALITY_LEVELS = ['low', 'medium', 'high'];

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Main game coordinator for RiftLine v2.0 (by Ebadi).
 */
export class Game {
  constructor(canvas, seed = 4042026, sprites = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;

    this.seed = seed;
    this.sprites = sprites || createSpriteAtlas();
    this.input = new Input(canvas);
    this.chunkManager = null; // No procedural world running in menu (الف-۲۰)
    this.activeMapId = null;
    this.activeMode = 'ffa';

    this.camera = new Camera(this.canvas, 768, 512);
    this.player = new Player(128, 128);
    this.dayNight = new DayNightCycle();
    this.hud = new HUD(this.sprites);
    this.effects = new EffectsManager();
    this.combat = new CombatManager();
    this.loot = new LootManager();
    this.zombies = new ZombieManager();
    this.audio = new AudioManager();
    this.net = new NetworkClient();
    this.touch = new TouchControls(this.input);
    this.chat = new ChatManager(this);

    // Graphics quality & auto-downgrade if FPS < 45 for 4s (الف-۲۱)
    const isMobile = this.touch.isTouch || window.innerWidth <= 900;
    const savedQ = localStorage.getItem('tlr_quality');
    this.quality = QUALITY_LEVELS.includes(savedQ) ? savedQ : isMobile ? 'medium' : 'high';
    this._lowFpsAccum = 0;

    this.juice = new JuiceManager(isMobile);
    this.juice.setGraphicsQuality(this.quality);
    this._bossAnnouncedWave = -1;

    // Visual combat feedback (د-۲)
    this._hitMarkerTimer = 0;
    this._damageIndicators = []; // { angle, life, maxLife }

    this.animTime = 0;
    this.lastTimestamp = 0;
    this._accumulator = 0;
    this.rainDrops = this._initRain(110);
    this.rainIntensity = 0;
    this._lightningFlash = 0;
    this._lightningCooldown = 14 + Math.random() * 18;
    this._respawnAtMs = 0;
    this._stepTimer = 0;
    this._heartbeatTimer = 0;

    this.pauseOpen = false;
    this.inventoryOpen = false;
    this.scoreboardToggleMobile = false;
    this._tutorialTimer = null;

    this.player.onReloadComplete = (wid) => {
      if (this.net.connected) this.net.sendReload(wid);
    };

    this.combat.onHitMarker = () => {
      this._hitMarkerTimer = 0.14;
      if (this.input.lastPointerType === 'touch') {
        this.hud.triggerMobileHitmarker();
      }
    };
    this.combat.onImpact = (x, y, kind) => {
      this.juice.onImpact(x, y, kind);
    };

    // Offline zombie wave/boss/kill hooks
    this.zombies.onWaveStart = (wave) => {
      this.juice.onWaveStart(this.camera);
      const isBoss = wave.wave % GAME_CONFIG.zombies.bossEveryWaves === 0;
      this.hud.showCenterBanner(
        `WAVE ${wave.wave}`,
        isBoss ? 'BOSS WAVE — Rain Warden incoming!' : `${wave.total} infected detected`,
        1.9,
        isBoss ? '#ff5c5c' : '#58e076',
        'wave'
      );
      this.audio.play('deploy', 0.6, 0.02);
    };
    this.zombies.onBossSpawn = () => {
      this.juice.onBossSpawn(this.camera);
      this.hud.showCenterBanner('BOSS', 'RAIN WARDEN HAS ENTERED THE ARENA', 2.0, '#ff5c5c', 'boss');
      this.audio.play('thunder', 0.42, 0.05, 500);
    };
    this.zombies.onZombieKill = (z) => {
      this.juice.onEntityDeath(z.x, z.y, true);
      this.juice.onKill(z.x, z.y, this.camera);
    };

    this._bindUIEvents();
    this._bindNetworkEvents();
    this.menu = new MainMenu(this);
    window.__game = this;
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

  setQuality(q) {
    if (!QUALITY_LEVELS.includes(q)) return;
    this.quality = q;
    localStorage.setItem('tlr_quality', q);
    if (this.juice) this.juice.setGraphicsQuality(q);
    const lbl = document.getElementById('set-quality-text');
    if (lbl) lbl.textContent = `GRAPHICS QUALITY: ${q.toUpperCase()}`;
  }

  resetGameState() {
    this.combat.reset();
    this.effects.reset();
    this.zombies.reset();
    if (this.juice) this.juice.reset();
    this._bossAnnouncedWave = -1;
    this.hud.clearKillfeed();
    this.hud.hideDeathScreen();
    this.hud.hideRoundEnd();
    this.hud.setReconnectBanner(false);
    this._damageIndicators = [];
    this._hitMarkerTimer = 0;
    this._respawnAtMs = 0;
    this.scoreboardToggleMobile = false;
    this.player.kills = 0;
    this.player.deaths = 0;
    this.player.score = 0;
    this.player.streak = 0;
    this.player.zombieKills = 0;
    this.input.clearAll();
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

    this.net.onStatusChange = ({ connected, connecting, reconnecting, count }) => {
      // Show reconnect banner if disconnected mid-game (الف-۱۲)
      const inGame = this.menu && !this.menu.active;
      this.hud.setReconnectBanner(Boolean(inGame && !connected && reconnecting));
      if (this.chat) {
        this.chat.setConnectionStatus(connected, connecting || reconnecting);
      }

      if (!netBtn) return;
      netBtn.classList.toggle('online', connected);
      if (connected) {
        netBtn.textContent = `● Online (${count})`;
        if (netConnect) netConnect.textContent = 'Disconnect';
      } else if (connecting || reconnecting) {
        netBtn.textContent = '◐ Reconnecting...';
      } else {
        netBtn.textContent = '● Offline';
        if (netConnect) netConnect.textContent = 'Connect';
      }
    };

    this.net.onWelcome = (msg) => {
      if (msg.spawn) {
        this.player.respawn(msg.spawn.x, msg.spawn.y, (msg.shieldMs || 3000) / 1000);
        this.camera.centerOn(this.player.x, this.player.y);
      }
      this.loot.applyServerSnapshot(msg.containers, msg.drops);
      if (msg.wave) this.zombies.applyServerWave(msg.wave);
    };

    this.net.onPlayerSync = (msg) => {
      this.player.syncFromServer(msg);
    };

    this.net.onPosCorrect = (x, y) => {
      this.player.x = x;
      this.player.y = y;
    };

    this.net.onTimeSync = (day, time) => {
      this.dayNight.day = day;
      this.dayNight.time = time;
    };

    this.net.onLootOpened = (msg) => {
      this.loot.applyServerOpen(msg.containerId, msg.drops, this.effects, this.audio);
    };
    this.net.onLootSpawned = (drop) => {
      this.loot.applyServerSpawn(drop);
    };
    this.net.onLootPicked = (msg) => {
      this.loot.applyServerPicked(
        msg.dropId,
        msg.itemId,
        msg.count,
        msg.playerId === this.net.localId,
        this.player,
        this.effects,
        this.audio
      );
    };
    this.net.onLootRemoved = (dropId) => {
      this.loot.applyServerRemoved(dropId);
    };
    this.net.onLootRespawn = (containerId) => {
      this.loot.applyServerRespawn(containerId);
    };

    this.net.onRemoteShoot = (msg) => {
      const res = this.combat.fireWeapon(msg.x, msg.y, msg.angle, msg.weaponId, msg.id, msg.angles || null, this.audio, this.player);
      if (res && res.type === 'bullets') {
        this.juice.onShoot(msg.weaponId, res.muzzleX, res.muzzleY, msg.angle, null, false);
      }
    };

    this.net.onPlayerDamaged = (msg) => {
      if (msg.id === this.net.localId) {
        this.player.health = msg.hp;
        this.player.armor = msg.armor;
        this.player.hitFlashTimer = 0.2;
        this.player.hitShakeTimer = 0.14;
        this.camera.triggerShake(2.4, 0.14);
        this.combat.spawnImpact(this.player.x, this.player.y - 10, 'blood');
        this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `-${msg.dmg}`, '#ff5c5c');
        if (msg.armorHit) this.audio.play('armor_hit', 0.65, 0.04, 60);
        this.audio.playRandom(['player_hurt_1', 'player_hurt_2'], 0.65, 0.05, 80);

        // Directional damage arc indicator (د-۲)
        if (Number.isFinite(msg.attackerX) && Number.isFinite(msg.attackerY)) {
          const ang = Math.atan2(msg.attackerY - this.player.y, msg.attackerX - this.player.x);
          this._damageIndicators.push({ angle: ang, life: 0.75, maxLife: 0.75 });
        }
      } else {
        const rp = this.net.remotePlayers.get(msg.id);
        if (rp) {
          this.effects.spawnFloatingText(rp.x, rp.y - 24, `-${msg.dmg}`, '#ffd275');
        }
      }
    };

    this.net.onPlayerDowned = (msg) => {
      if (msg.id === this.net.localId) {
        this.player.downed = true;
        this.player.health = 0;
        this.player.cancelReload();
        this.hud.showCenterBanner('YOU ARE DOWNED!', 'Wait for a teammate to hold [E] / OPEN to revive you', 4.0, '#ff6b6b');
        this.audio.play('player_death', 0.65, 0.02);
      } else {
        this.hud.showCenterBanner(`${msg.name} IS DOWN!`, 'Hold [E] / OPEN near them to revive', 3.0, '#ff9654');
      }
    };

    this.net.onPlayerRevived = (msg) => {
      if (msg.id === this.net.localId) {
        this.player.downed = false;
        this.player.alive = true;
        this.player.health = msg.hp;
        this.player.shieldTimer = (msg.shieldMs || 2000) / 1000;
        this.hud.hideDeathScreen();
        this.hud.showCenterBanner('REVIVED!', `Back in the fight thanks to ${msg.reviverName}`, 2.5, '#58e076');
        this.audio.play('heal', 0.75, 0.02);
      } else {
        this.effects.spawnFloatingText(this.player.x, this.player.y - 26, `${msg.reviverName} revived ${msg.name}!`, '#58e076');
      }
    };

    this.net.onPlayerKilled = (msg) => {
      this.hud.addKillfeed(msg.killerName, msg.weaponId, msg.victimName);
      if (msg.killerId === this.net.localId) {
        this.player.kills = msg.killerKills ?? this.player.kills + 1;
        this.player.score = msg.killerScore ?? this.player.score;
        this.player.streak = msg.killerStreak ?? this.player.streak + 1;
        saveCareerStats({ bestFfaKills: this.player.kills, addKills: 1 });
        const victimRp = this.net.remotePlayers.get(msg.victimId);
        this.juice.onKill(victimRp ? victimRp.x : this.player.x, victimRp ? victimRp.y : this.player.y, this.camera);
        this.effects.spawnFloatingText(this.player.x, this.player.y - 28, `ELIMINATED ${msg.victimName}!`, '#9be38d', { isKill: true });
        if (msg.streakBonus > 0 || [3, 5, 7].includes(this.player.streak)) {
          this.audio.playStreak(this.player.streak);
          this.hud.showCenterBanner(`${this.player.streak}x KILLSTREAK!`, `+${msg.streakBonus || 50} BONUS POINTS`, 2.6, '#f2c14e');
        } else {
          this.audio.play('kill_confirm', 0.72, 0.02);
        }
      }
      if (msg.victimId === this.net.localId) {
        this.player.alive = false;
        this.player.downed = false;
        this.player.health = 0;
        this.player.deathTimer = 0;
        this.player.deaths = msg.victimDeaths ?? this.player.deaths + 1;
        this.player.streak = 0;
        this.player.cancelReload();
        this.juice.onEntityDeath(this.player.x, this.player.y, false);
        // Server-synced wall-clock death timer (never pauses during Pause modal, الف-۱۳)
        this._respawnAtMs = Date.now() + (msg.respawnMs || 5000);
        this.hud.showDeathScreen(msg.killerName, msg.weaponId, this.activeMode === 'coop_zombies');
        this.hud.updateDeathCountdown((msg.respawnMs || 5000) / 1000);
        this.audio.play('player_death', 0.78, 0.02);
      } else {
        const rp = this.net.remotePlayers.get(msg.victimId);
        if (rp) {
          this.juice.onEntityDeath(rp.x, rp.y, false);
          this.audio.playAt(Math.random() < 0.5 ? 'enemy_death_1' : 'enemy_death_2', rp.x, rp.y, this.player.x, this.player.y, 0.62, 420);
        }
      }
    };

    // Authoritative server respawn (single source of truth, الف-۱۳)
    this.net.onPlayerRespawn = (p) => {
      if (p.id === this.net.localId) {
        this._respawnAtMs = 0;
        this.player.respawn(p.x, p.y, (p.shieldMs || 3000) / 1000);
        this.juice.onRespawn();
        this.camera.centerOn(this.player.x, this.player.y);
        this.hud.hideDeathScreen();
        this.audio.play('respawn', 0.65, 0.02);
        this.input.focusCanvas();
      }
    };

    this.net.onRoundStart = (msg) => {
      this.hud.hideRoundEnd();
      this.hud.hideDeathScreen();
      this.combat.reset();
      this.loot.applyServerSnapshot(msg.containers, msg.drops);
      const me = (msg.players || []).find((p) => p.id === this.net.localId);
      if (me) {
        this.player.respawn(me.x, me.y, (me.shieldMs || 3000) / 1000);
        this.player.kills = 0;
        this.player.deaths = 0;
        this.player.score = 0;
        this.player.streak = 0;
        this.camera.centerOn(this.player.x, this.player.y);
      }
      this.hud.showCenterBanner(`ROUND ${msg.round?.number || 1} — FIGHT!`, 'First to 25 kills or highest score wins', 3.0, '#f2c14e');
      this.audio.play('deploy', 0.6, 0.02);
    };

    this.net.onRoundEnd = (msg) => {
      this.hud.showRoundEnd(
        `ROUND OVER — ${msg.round?.winnerName || 'WINNER'} WINS!`,
        `Next round starting in ${Math.ceil((msg.round?.remainingMs || 9000) / 1000)}s...`,
        msg.scoreboard,
        this.net.localId,
        false
      );
      this.audio.play('confirm', 0.7, 0.02);
    };

    this.net.onWaveState = (wave) => {
      const prevPhase = this.zombies.waveState.phase;
      this.zombies.applyServerWave(wave);
      if (wave.wave > 0) saveCareerStats({ bestZombieWave: wave.wave });
      if (wave.phase === 'active' && prevPhase !== 'active') {
        this.juice.onWaveStart(this.camera);
        const isBoss = wave.wave % GAME_CONFIG.zombies.bossEveryWaves === 0;
        this.hud.showCenterBanner(
          `WAVE ${wave.wave}`,
          isBoss ? 'The Rain Warden approaches!' : `${wave.total} infected detected`,
          1.9,
          isBoss ? '#ff5c5c' : '#58e076',
          'wave'
        );
        this.audio.play('deploy', 0.6, 0.02);
      }
    };

    this.net.onZombieState = (msg) => {
      this.zombies.applyServerState(msg.zombies, msg.projectiles, msg.wave);
      if (msg.wave && msg.wave.boss && this._bossAnnouncedWave !== msg.wave.wave) {
        this._bossAnnouncedWave = msg.wave.wave;
        this.juice.onBossSpawn(this.camera);
        this.hud.showCenterBanner('BOSS', 'RAIN WARDEN HAS ENTERED THE ARENA', 2.0, '#ff5c5c', 'boss');
        this.audio.play('thunder', 0.42, 0.05, 500);
      }
    };

    this.net.onZombieDamaged = (msg) => {
      this.zombies.applyServerDamaged(msg, this.effects);
    };

    this.net.onZombieKilled = (msg) => {
      this.zombies.applyServerKilled(msg, this.effects, this.audio, this.player);
      this.juice.onEntityDeath(msg.x, msg.y, true);
      this.hud.addKillfeed(msg.killerName, msg.weaponId, msg.zName || 'Infected');
      if (msg.drop) this.loot.applyServerSpawn(msg.drop);
      if (msg.killerId === this.net.localId) {
        this.player.zombieKills += 1;
        this.player.kills += 1;
        this.player.score += msg.scoreDelta || 25;
        saveCareerStats({ addKills: 1 });
        this.juice.onKill(msg.x, msg.y, this.camera);
        this.audio.play('kill_confirm', 0.55, 0.03, 60);
      }
    };

    this.net.onCoopGameOver = (msg) => {
      saveCareerStats({ bestZombieWave: msg.wave || 1 });
      this.hud.showRoundEnd(
        `GAME OVER — WAVE ${msg.wave || 1}`,
        `Restarting from Wave 1 in ${Math.ceil((msg.resetMs || 10000) / 1000)}s...`,
        msg.scoreboard,
        this.net.localId,
        true
      );
      this.audio.play('player_death', 0.8, 0.02);
    };

    this.net.onCoopReset = (msg) => {
      this.hud.hideRoundEnd();
      this.hud.hideDeathScreen();
      this.zombies.reset();
      this.combat.reset();
      this.loot.applyServerSnapshot(msg.containers, msg.drops);
      const me = (msg.players || []).find((p) => p.id === this.net.localId);
      if (me) {
        this.player.respawn(me.x, me.y, (me.shieldMs || 3000) / 1000);
        this.player.kills = 0;
        this.player.deaths = 0;
        this.player.score = 0;
        this.player.zombieKills = 0;
        this.camera.centerOn(this.player.x, this.player.y);
      }
    };

    this.net.onChatHistory = (history) => {
      if (this.chat) this.chat.applyHistory(history);
    };
    this.net.onChatMessage = (msg) => {
      if (this.chat) this.chat.receiveMessage(msg);
    };
    this.net.onChatError = (err) => {
      if (this.chat) this.chat.handleServerError(err);
    };

    const respawnBtn = document.getElementById('respawn-btn');
    if (respawnBtn) {
      respawnBtn.addEventListener('click', () => {
        if (!this.player.alive && Date.now() >= this._respawnAtMs - 100) {
          if (this.net.connected) {
            this.net.sendRespawn();
          } else {
            this._offlineRespawn();
          }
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
  }

  _bindUIEvents() {
    const onResize = () => {
      this.camera.resize();
      // Update --app-height for mobile browser address bar safety (الف-۷)
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      document.documentElement.style.setProperty('--app-height', `${Math.round(vh)}px`);
    };
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onResize);
    }
    document.addEventListener('fullscreenchange', () => setTimeout(onResize, 80));
    document.addEventListener('webkitfullscreenchange', () => setTimeout(onResize, 80));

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

    // Fullscreen buttons
    const toggleFs = () => {
      this.audio.play('click', 0.45, 0.03);
      const doc = document;
      const el = doc.documentElement;
      if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
        (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
      } else {
        (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc)?.catch?.(() => {});
      }
      setTimeout(() => this.camera.resize(), 150);
    };
    document.getElementById('menu-fs-btn')?.addEventListener('click', toggleFs);
    document.getElementById('hud-fs-btn')?.addEventListener('click', toggleFs);
    document.getElementById('pause-fs-btn')?.addEventListener('click', toggleFs);

    // Mobile scoreboard toggle button (ب-۱)
    document.getElementById('hud-score-btn')?.addEventListener('click', () => {
      this.scoreboardToggleMobile = !this.scoreboardToggleMobile;
      this.audio.play('click', 0.35, 0.03);
    });
    document.getElementById('scoreboard-close-btn')?.addEventListener('click', () => {
      this.scoreboardToggleMobile = false;
    });

    // Tutorial skip button (د-۵)
    document.getElementById('tutorial-skip-btn')?.addEventListener('click', () => {
      this._hideTutorial();
    });

    // Pause / Settings modal
    document.getElementById('hud-pause-btn')?.addEventListener('click', () => this.togglePause());
    document.getElementById('pause-resume-btn')?.addEventListener('click', () => this.setPause(false));
    document.getElementById('pause-close-btn')?.addEventListener('click', () => this.setPause(false));
    document.getElementById('pause-mainmenu-btn')?.addEventListener('click', () => {
      this.audio.play('back', 0.5, 0.02);
      this.setPause(false);
      this.setInventory(false);
      if (this.chat) this.chat.close();
      this.net.disconnect();
      this.resetGameState();
      if (this.menu) this.menu.open();
    });

    // Pause tabs (including GAME tab per ب-۴)
    const pTabs = document.querySelectorAll('.pause-tab');
    pTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.play('click', 0.4, 0.03);
        const target = tab.dataset.ptab;
        pTabs.forEach((t) => t.classList.toggle('active', t === tab));
        ['general', 'game', 'fx', 'audio', 'controls', 'mobile'].forEach((id) => {
          document.getElementById(`ptab-${id}`)?.classList.toggle('hidden', id !== target);
        });
        if (target === 'controls') this._renderKeybinds();
        if (target === 'game') this._renderGameInfoTab();
      });
    });

    // Game tab controls (Quality + Minimap)
    const qualityBtn = document.getElementById('set-quality-btn');
    const qualityText = document.getElementById('set-quality-text');
    if (qualityBtn && qualityText) {
      qualityText.textContent = `GRAPHICS QUALITY: ${this.quality.toUpperCase()}`;
      qualityBtn.addEventListener('click', () => {
        const idx = (QUALITY_LEVELS.indexOf(this.quality) + 1) % QUALITY_LEVELS.length;
        this.setQuality(QUALITY_LEVELS[idx]);
        this.audio.play('click', 0.4, 0.03);
      });
    }
    const minimapBtn = document.getElementById('set-minimap-btn');
    const minimapText = document.getElementById('set-minimap-text');
    if (minimapBtn && minimapText) {
      minimapText.textContent = `MINIMAP: ${this.hud.minimapEnabled ? 'ON' : 'OFF'}`;
      minimapBtn.addEventListener('click', () => {
        this.hud.setMinimapEnabled(!this.hud.minimapEnabled);
        minimapText.textContent = `MINIMAP: ${this.hud.minimapEnabled ? 'ON' : 'OFF'}`;
        this.audio.play('click', 0.4, 0.03);
      });
    }

    // FX tab controls (OFF / LOW / MEDIUM + category checkboxes, persisted in tlr_fx_v1)
    const fxBtn = document.getElementById('set-fx-level-btn');
    const fxText = document.getElementById('set-fx-level-text');
    if (fxBtn && fxText) {
      fxText.textContent = `EFFECTS: ${this.juice.level.toUpperCase()}`;
      fxBtn.addEventListener('click', () => {
        const next = this.juice.cycleLevel();
        fxText.textContent = `EFFECTS: ${next.toUpperCase()}`;
        this.audio.play('click', 0.4, 0.03);
      });
    }
    const fxCheckMap = [
      ['set-fx-screen', 'screen'],
      ['set-fx-camera', 'camera'],
      ['set-fx-ambient', 'ambient'],
      ['set-fx-decals', 'decals'],
    ];
    for (const [elId, key] of fxCheckMap) {
      const cb = document.getElementById(elId);
      if (!cb) continue;
      cb.checked = Boolean(this.juice.toggles[key]);
      cb.addEventListener('change', () => {
        this.juice.setToggle(key, cb.checked);
        this.audio.play('click', 0.35, 0.03);
      });
    }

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
    const touchLhBtn = document.getElementById('set-touch-lh-btn');
    const touchLhText = document.getElementById('set-touch-lh-text');
    const aimSensSlider = document.getElementById('set-aim-sens');
    const aimSensVal = document.getElementById('set-aim-sens-val');
    const autoAimBtn = document.getElementById('set-autoaim-btn');
    const autoAimText = document.getElementById('set-autoaim-text');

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
    if (touchLhBtn && touchLhText) {
      touchLhText.textContent = `LEFT-HANDED LAYOUT: ${this.touch.leftHanded ? 'ON' : 'OFF'}`;
      touchLhBtn.addEventListener('click', () => {
        this.touch.setLeftHanded(!this.touch.leftHanded);
        touchLhText.textContent = `LEFT-HANDED LAYOUT: ${this.touch.leftHanded ? 'ON' : 'OFF'}`;
      });
    }
    if (aimSensSlider && aimSensVal) {
      aimSensSlider.value = String(Math.round(this.touch.aimSensitivity * 100));
      aimSensVal.textContent = `${aimSensSlider.value}%`;
      aimSensSlider.addEventListener('input', () => {
        aimSensVal.textContent = `${aimSensSlider.value}%`;
        this.touch.setAimSensitivity(Number(aimSensSlider.value) / 100);
      });
    }
    if (autoAimBtn && autoAimText) {
      autoAimText.textContent = `MOBILE AUTO-AIM (10°): ${this.touch.autoAim ? 'ON' : 'OFF'}`;
      autoAimBtn.addEventListener('click', () => {
        this.touch.setAutoAim(!this.touch.autoAim);
        autoAimText.textContent = `MOBILE AUTO-AIM (10°): ${this.touch.autoAim ? 'ON' : 'OFF'}`;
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

  _renderGameInfoTab() {
    const box = document.getElementById('game-info-box');
    if (!box) return;
    const isCoop = this.activeMode === 'coop_zombies';
    if (isCoop) {
      const w = this.zombies.waveState;
      box.innerHTML = `
        <div><strong>MODE:</strong> CO-OP ZOMBIES (PvE — Friendly Fire OFF)</div>
        <div><strong>CURRENT WAVE:</strong> Wave ${w.wave || 1} (${w.remaining} zombies left)</div>
        <div><strong>REVIVE:</strong> Hold [E] / OPEN near downed teammate for 3s</div>
        <div><strong>BOSS:</strong> Rain Warden appears every 5 waves</div>
      `;
    } else {
      const r = this.net.roundState;
      const rem = r && r.remainingMs ? `${Math.ceil(r.remainingMs / 1000)}s` : `${GAME_CONFIG.ffa.roundDurationSec}s`;
      box.innerHTML = `
        <div><strong>MODE:</strong> FREE-FOR-ALL (FFA)</div>
        <div><strong>RULES:</strong> ${GAME_CONFIG.ffa.killLimit} kills or ${GAME_CONFIG.ffa.roundDurationSec / 60} min timer</div>
        <div><strong>TIME REMAINING:</strong> ${rem}</div>
        <div><strong>SPAWN SHIELD:</strong> ${GAME_CONFIG.ffa.spawnShieldSec}s invulnerability</div>
      `;
    }
  }

  _renderKeybinds() {
    const list = document.getElementById('keybind-list');
    if (!list) return;
    const labels = {
      up: 'MOVE UP',
      down: 'MOVE DOWN',
      left: 'MOVE LEFT',
      right: 'MOVE RIGHT',
      reload: 'RELOAD',
      interact: 'OPEN / REVIVE',
      sprint: 'SPRINT',
      inventory: 'INVENTORY',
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
        btn.querySelector('strong').textContent = 'PRESS KEY (ESC CANCEL)';
        this.input.onKeyCapture = (newCode) => {
          this.input.setKeybind(act, newCode);
          this._renderKeybinds();
          this.audio.play('confirm', 0.45, 0.02);
        };
        this.input.onKeyCaptureCancel = () => {
          this._renderKeybinds();
        };
      });
      list.appendChild(btn);
    }
  }

  // Inventory ONLY shows ammo for weapons the player actually carries (الف-۱۷)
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
        lbl.textContent = slot
          ? `${(WEAPONS[slot.id]?.shortName || slot.id).toUpperCase()}${slot.count > 1 ? ' x' + slot.count : ''}`
          : `[${i + 1}] EMPTY`;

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
      const ownedGuns = Object.entries(this.player.ammo).filter(([wid]) => this.player.hasItem(wid));
      ammoEl.innerHTML = ownedGuns
        .map(([k, v]) => `<div><span>${(WEAPONS[k]?.shortName || k).toUpperCase()}</span><strong>${v.mag} / ${v.reserve}</strong></div>`)
        .join('');
    }
  }

  maybeShowTutorial() {
    if (localStorage.getItem('tlr_tutorial_seen') === '1') return;
    localStorage.setItem('tlr_tutorial_seen', '1');
    const el = document.getElementById('tutorial-overlay');
    const body = document.getElementById('tutorial-body');
    if (!el || !body) return;

    const isMobile = this.touch.visible || this.touch.isTouch;
    body.innerHTML = isMobile
      ? `<div><strong>LEFT STICK</strong>: Analog Move</div>
         <div><strong>RIGHT STICK</strong>: Drag to 360° Aim &amp; Auto-Fire</div>
         <div><strong>RELOAD / OPEN / RUN</strong>: Reload, Open Chests &amp; Revive</div>`
      : `<div><strong>WASD</strong>: Move &nbsp;•&nbsp; <strong>SHIFT</strong>: Sprint (uses Stamina)</div>
         <div><strong>MOUSE + LMB</strong>: 360° Aim &amp; Fire &nbsp;•&nbsp; <strong>R</strong>: Reload</div>
         <div><strong>E</strong>: Open Chest / Revive &nbsp;•&nbsp; <strong>TAB</strong>: Scoreboard &nbsp;•&nbsp; <strong>1–9</strong>: Weapons</div>`;
    el.classList.remove('hidden');
    if (this._tutorialTimer) clearTimeout(this._tutorialTimer);
    this._tutorialTimer = setTimeout(() => this._hideTutorial(), 10000);
  }

  _hideTutorial() {
    if (this._tutorialTimer) {
      clearTimeout(this._tutorialTimer);
      this._tutorialTimer = null;
    }
    document.getElementById('tutorial-overlay')?.classList.add('hidden');
  }

  togglePause() {
    this.setPause(!this.pauseOpen);
  }

  setPause(open) {
    this.pauseOpen = Boolean(open);
    if (this.pauseOpen) {
      this.setInventory(false);
      if (this.chat) this.chat.close();
      this._renderGameInfoTab();
    } else {
      this.input.onKeyCapture = null;
      this.input.onKeyCaptureCancel = null;
    }
    document.getElementById('pause-modal')?.classList.toggle('hidden', !this.pauseOpen);
    this.audio.play(this.pauseOpen ? 'click' : 'back', 0.4, 0.03);
    if (!this.pauseOpen) this.input.focusCanvas();
  }

  toggleInventory() {
    this.setInventory(!this.inventoryOpen);
  }

  setInventory(open) {
    this.inventoryOpen = Boolean(open);
    if (this.inventoryOpen) {
      this.setPause(false);
      if (this.chat) this.chat.close();
      this._renderInventory();
    }
    document.getElementById('inventory-modal')?.classList.toggle('hidden', !this.inventoryOpen);
    if (!this.inventoryOpen) this.input.focusCanvas();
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
    if (this.chat && this.chat.isOpen) {
      this.input.consumeWheel();
      return;
    }
    const modalOpen = this.pauseOpen || this.inventoryOpen || this.touch.editMode;

    if (this.input.consumePress('pause')) {
      if (this.inventoryOpen) this.setInventory(false);
      else this.togglePause();
      return;
    }
    if (this.input.consumePress('inventory') && !this.pauseOpen) {
      this.toggleInventory();
      return;
    }

    // Ignore mouse wheel & weapon hotkeys while modals are open (الف-۱۷)
    const wheel = this.input.consumeWheel();
    if (modalOpen) return;

    for (let i = 0; i < 9; i++) {
      if (this.input.consumeCodePress(`Digit${i + 1}`)) {
        this._selectHotbarSlot(i);
      }
    }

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

    // Debug & cheats STRICTLY restricted to localhost / 127.0.0.1 (الف-۱۱)
    if (IS_LOCALHOST) {
      if (this.input.consumePress('debug')) {
        this.hud.toggleDebug();
      }
      if (this.hud.debugVisible) {
        if (this.input.consumeCodePress('KeyY')) this.dayNight.advanceHours(2);
        if (this.input.consumeCodePress('KeyF')) this.player.flyMode = !this.player.flyMode;
        if (this.input.consumeCodePress('KeyC')) {
          const cls = this.player.cycleClass();
          this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `Class: ${cls.toUpperCase()}`, '#9be38d');
        }
        if (this.input.consumeCodePress('KeyG')) {
          this.player.addItem('grenade', 3);
          for (const st of Object.values(this.player.ammo)) st.reserve += 60;
          this.effects.spawnFloatingText(this.player.x, this.player.y - 24, '+Ammo & Grenades', '#9be38d');
        }
      }
    }
  }

  _getMouseWorld() {
    if (!this.input.mouse.moved) return null;
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width / this.camera.viewWidth || this.camera.scale;
    const scaleY = rect.height / this.camera.viewHeight || this.camera.scale;
    return {
      x: this.input.mouse.x / scaleX + this.camera.snapX,
      y: this.input.mouse.y / scaleY + this.camera.snapY,
    };
  }

  // Gentle mobile auto-aim: up to ~10° snap toward nearest enemy/zombie within weapon range (الف-۱)
  _applyMobileAutoAim(rawAngle, weapon) {
    if (!this.touch.autoAim || !weapon) return rawAngle;
    const maxAngleRad = (10 * Math.PI) / 180;
    const maxRange = weapon.range || 240;
    const pivot = this.player.getWeaponPivot();

    let bestAngle = rawAngle;
    let bestDelta = maxAngleRad;

    const candidates =
      this.activeMode === 'coop_zombies'
        ? [...this.zombies.zombies.values()]
        : [...this.net.remotePlayers.values()].filter((rp) => rp.alive);

    for (const target of candidates) {
      const dx = target.x - pivot.x;
      const dy = target.y - 9 - pivot.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRange || dist < 6) continue;
      const tAng = Math.atan2(dy, dx);
      const diff = Math.abs(angleDiff(rawAngle, tAng));
      if (diff < bestDelta) {
        bestDelta = diff;
        bestAngle = tAng;
      }
    }
    return bestAngle;
  }

  async loadCustomMap(mapId) {
    this.resetGameState();
    const customMap = await CustomMapManager.load(mapId);
    this.chunkManager = customMap;
    this.activeMapId = mapId;
    this.activeMode = customMap.config.mode || 'ffa';
    this.camera.worldWidth = customMap.widthPx;
    this.camera.worldHeight = customMap.heightPx;
    this.camera.resize();
    this.loot.initFromMap(customMap);

    const sp = customMap.getRandomSpawn();
    this.player.respawn(sp.x, sp.y, GAME_CONFIG.ffa.spawnShieldSec);
    this.juice.onRespawn();
    this.camera.centerOn(this.player.x, this.player.y);

    this.dayNight.time = customMap.config.startTime ?? 0.36;
    this.rainIntensity = customMap.config.rainIntensity ?? 0;
    this.audio.setRainLevel(this.rainIntensity);
    return customMap;
  }

  _offlineRespawn() {
    this._respawnAtMs = 0;
    const avoid =
      this.activeMode === 'coop_zombies'
        ? [...this.zombies.zombies.values()]
        : [];
    const sp = this.chunkManager ? this.chunkManager.getRandomSpawn(avoid) : { x: 128, y: 128 };
    this.player.respawn(sp.x, sp.y, GAME_CONFIG.ffa.spawnShieldSec);
    this.juice.onRespawn();
    this.camera.centerOn(this.player.x, this.player.y);
    this.hud.hideDeathScreen();
    this.audio.play('respawn', 0.65, 0.02);
    this.input.focusCanvas();
  }

  _applyMeleeHit(res) {
    const range = res.range || 28;
    const dmg = res.damage || 24;
    const wid = res.weaponId || 'melee';
    if (this.activeMode === 'coop_zombies') {
      for (const z of this.zombies.zombies.values()) {
        if (Math.hypot(z.x - this.player.x, z.y - this.player.y) <= range + (z.radius || 8)) {
          this.combat.spawnImpact(z.x, z.y - 8, 'blood');
          this.audio.play('hit_flesh', 0.75, 0.05, 35);
          if (this.net.connected) this.net.sendZombieHit(z.id, wid);
          else this.zombies.damageLocalZombie(z, dmg, wid, this.player, this.effects, this.audio, this.loot);
          break;
        }
      }
    } else if (this.net.connected) {
      for (const rp of this.net.remotePlayers.values()) {
        if (!rp.alive || rp.shieldTimer > 0) continue;
        if (Math.hypot(rp.x - this.player.x, rp.y - this.player.y) <= range + 6) {
          this.combat.spawnImpact(rp.x, rp.y - 8, 'blood');
          this.audio.play('hit_marker', 0.85, 0.03, 35);
          this.net.sendPlayerHit(rp.id, wid, 0);
          break;
        }
      }
    }
  }

  _handleInteraction() {
    if (!this.player.alive || this.player.downed) return;
    const mouseWorld = this._getMouseWorld();
    const heldWeapon = this.player.getHeldWeapon();

    // Tap/Click directly on an unopened chest within reach to open it
    if (this.input.mouse.justPressedLeft && mouseWorld && this.loot) {
      for (const c of this.loot.containers) {
        if (c.opened || (c.kind !== 'chest' && c.kind !== 'weapons_case')) continue;
        const clickInside =
          mouseWorld.x >= c.x - 6 &&
          mouseWorld.x <= c.x + c.w + 6 &&
          mouseWorld.y >= c.y - 6 &&
          mouseWorld.y <= c.y + c.h + 6;
        if (clickInside && Math.hypot(this.player.x - c.cx, this.player.y - c.cy) <= 68) {
          this.loot.openContainer(c, this.effects, this.audio, this.net, true);
          return;
        }
      }
    }

    // 1. Mobile Twin-Stick Right Aim/Fire Stick (الف-۱)
    if (this.input.virtualAim.active) {
      let ang = this.input.virtualAim.magnitude > 0 ? this.input.virtualAim.angle : this.player.aimAngle;
      if (heldWeapon) {
        ang = this._applyMobileAutoAim(ang, heldWeapon);
      }
      this.player.aimAngleDirect(ang);

      if (this.input.virtualAim.firing && heldWeapon) {
        const res = this.player.tryFire(this.combat, this.camera, this.effects, this.audio, this.juice);
        if (res) {
          if (res.type === 'melee') this._applyMeleeHit(res);
          else if (this.net.connected) this.net.sendShoot(heldWeapon.id, res.x, res.y, res.angle, res.angles || null);
        }
      }
      return;
    }

    // 2. Desktop Mouse 360° Aiming & Firing
    if (heldWeapon && mouseWorld && this.input.lastPointerType !== 'touch') {
      this.player.aimAt(mouseWorld.x, mouseWorld.y);
      const wantFire = this.input.mouse.leftDown || this.input.isDown('action') || this.input.mouse.justPressedLeft;
      if (wantFire) {
        const res = this.player.tryFire(this.combat, this.camera, this.effects, this.audio, this.juice);
        if (res) {
          if (res.type === 'melee') this._applyMeleeHit(res);
          else if (this.net.connected) this.net.sendShoot(heldWeapon.id, res.x, res.y, res.angle, res.angles || null);
        }
      }
      return;
    }

    // 3. Melee swing when holding bare hands
    if (!heldWeapon && (this.input.mouse.leftDown || this.input.isDown('action')) && this.player.actionCooldown <= 0) {
      this.player.triggerSwing();
      // Melee hit against nearby zombie in Map 3
      if (this.activeMode === 'coop_zombies') {
        for (const z of this.zombies.zombies.values()) {
          if (Math.hypot(z.x - this.player.x, z.y - this.player.y) <= 28) {
            if (this.net.connected) this.net.sendZombieHit(z.id, 'melee');
            else this.zombies.damageLocalZombie(z, 18, 'melee', this.player, this.effects, this.audio, this.loot);
            break;
          }
        }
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

    // While Main Menu is active, do NOT run any background world simulation (الف-۲۰)
    if (this.menu && this.menu.active) {
      return;
    }

    // Auto-downgrade graphics quality if FPS < 45 for 4 seconds (الف-۲۱)
    if (this.hud.fps < 45 && this.quality !== 'low') {
      this._lowFpsAccum += dt;
      if (this._lowFpsAccum >= 4.0) {
        this._lowFpsAccum = 0;
        const nextIdx = Math.max(0, QUALITY_LEVELS.indexOf(this.quality) - 1);
        this.setQuality(QUALITY_LEVELS[nextIdx]);
      }
    } else {
      this._lowFpsAccum = Math.max(0, this._lowFpsAccum - dt * 0.5);
    }

    if (this._hitMarkerTimer > 0) this._hitMarkerTimer = Math.max(0, this._hitMarkerTimer - dt);
    for (let i = this._damageIndicators.length - 1; i >= 0; i--) {
      this._damageIndicators[i].life -= dt;
      if (this._damageIndicators[i].life <= 0) this._damageIndicators.splice(i, 1);
    }

    this._handleHotbarAndDebugInput();

    // Update live Scoreboard visibility (Tab on desktop or SCORE button on mobile, ب-۱)
    const chatOpen = Boolean(this.chat && this.chat.isOpen);
    const showScoreboard = (!chatOpen && this.input.isDown('scoreboard')) || this.scoreboardToggleMobile;
    this.hud.setScoreboardVisible(
      showScoreboard,
      this.activeMode,
      this.net.scoreboard,
      this.net.localId,
      this.player,
      this.net.name,
      this.net.pingMs
    );

    // Wall-clock death countdown (runs even when Pause is open in online mode, الف-۱۳)
    if (!this.player.alive && this._respawnAtMs > 0) {
      const rem = Math.max(0, (this._respawnAtMs - Date.now()) / 1000);
      let spectateName = '';
      if (this.activeMode === 'coop_zombies') {
        for (const rp of this.net.remotePlayers.values()) {
          if (rp.alive && !rp.downed) {
            spectateName = rp.name;
            this.camera.follow(rp, dt);
            break;
          }
        }
      }
      this.hud.updateDeathCountdown(rem, spectateName);
      if (rem <= 0 && !this.net.connected) {
        this._offlineRespawn();
      }
    }

    const modalOpen = this.pauseOpen || this.inventoryOpen || this.touch.editMode;
    if (modalOpen) {
      this.net.update(dt, this.player, false);
      this.hud.update(this.player, this.dayNight, this.chunkManager, this.camera, dt, this.net.pingMs, {
        mode: this.activeMode,
        roundState: this.net.roundState,
        waveState: this.zombies.waveState,
        scoreboard: this.net.scoreboard,
        net: this.net,
        loot: this.loot,
        zombies: this.zombies,
        quality: this.quality,
      });
      return;
    }

    if (this.activeMapId !== 'map3') {
      this.dayNight.update(dt);
    }

    if (chatOpen) {
      this.player.moving = false;
    } else {
      this.player.update(dt, this.input, this.chunkManager);
      this._handleInteraction();
    }

    const isCoop = this.activeMode === 'coop_zombies';
    this.combat.update(
      dt,
      this.chunkManager,
      this.effects,
      this.camera,
      this.net,
      this.player,
      this.audio,
      this.loot,
      this.zombies,
      isCoop,
      this.quality
    );
    this.loot.update(dt, this.player, this.input, this.chunkManager, this.effects, this.audio, this.net);

    if (isCoop) {
      this.zombies.update(dt, this.net.connected, this.chunkManager, this.player, this.effects, this.audio, this.loot, (dmg, sx, sy, zName) => {
        // Offline zombie hits local player
        if (this.player.shieldTimer > 0 || !this.player.alive) return;
        let armorAbsorb = 0;
        if (this.player.armor > 0) {
          armorAbsorb = Math.min(this.player.armor, Math.ceil(dmg * 0.5));
          this.player.armor = Math.max(0, this.player.armor - armorAbsorb);
        }
        const hpDmg = Math.max(1, dmg - armorAbsorb);
        this.player.health = Math.max(0, this.player.health - hpDmg);
        this.player.hitFlashTimer = 0.2;
        this.player.hitShakeTimer = 0.14;
        this.camera.triggerShake(2.2, 0.12);
        this.effects.spawnFloatingText(this.player.x, this.player.y - 24, `-${dmg}`, '#ff5c5c');
        this._damageIndicators.push({ angle: Math.atan2(sy - this.player.y, sx - this.player.x), life: 0.7, maxLife: 0.7 });
        if (armorAbsorb > 0) this.audio.play('armor_hit', 0.6, 0.04, 60);
        this.audio.playRandom(['player_hurt_1', 'player_hurt_2'], 0.65, 0.05, 80);
        if (this.player.health <= 0) {
          this.player.alive = false;
          this.player.deaths += 1;
          saveCareerStats({ bestZombieWave: this.zombies.waveState.wave || 1 });
          this.hud.showDeathScreen(zName, 'melee', true);
          this._respawnAtMs = Date.now() + GAME_CONFIG.zombies.gameOverResetSec * 1000;
          this.audio.play('player_death', 0.78, 0.02);
        }
      });
    }

    // Footsteps
    if (this.player.alive && !this.player.downed && this.player.moving && !this.player.flyMode && this.chunkManager) {
      this._stepTimer -= dt;
      if (this._stepTimer <= 0) {
        const b = this.chunkManager.getTileInfo().biome;
        this.audio.playFootstep(b, this.player.isSprinting);
        this.juice.onFootstep(this.player.x, this.player.y, this.rainIntensity);
        this._stepTimer = this.player.isSprinting ? 0.23 : 0.34;
      }
    } else {
      this._stepTimer = 0.08;
    }

    // Low HP heartbeat
    if (this.player.alive && !this.player.downed && this.player.health > 0 && this.player.health <= 30) {
      this._heartbeatTimer -= dt;
      if (this._heartbeatTimer <= 0) {
        this.audio.play('low_hp_heartbeat', 0.5, 0.02, 400);
        this._heartbeatTimer = 1.1;
      }
    }

    // Check if holding E / OPEN near a downed teammate in Map 3 (ج-۷)
    let reviving = false;
    if (isCoop && this.player.alive && !this.player.downed && this.input.isDown('interact')) {
      for (const rp of this.net.remotePlayers.values()) {
        if (rp.downed && Math.hypot(rp.x - this.player.x, rp.y - this.player.y) <= GAME_CONFIG.zombies.reviveRadius) {
          reviving = true;
          break;
        }
      }
    }

    this.net.update(dt, this.player, reviving);
    this.effects.update(dt);
    this.juice.update(dt, {
      player: this.player,
      camera: this.camera,
      mapId: this.activeMapId,
      input: this.input,
    });
    this.camera.setLookAhead(this.juice.lookAheadX, this.juice.lookAheadY);

    if (this.player.alive || !isCoop) {
      this.camera.follow(this.player, dt);
    }

    // Rain particle update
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

    if (this.rainIntensity >= 0.8 && this.quality !== 'low') {
      if (this._lightningFlash > 0) {
        this._lightningFlash = Math.max(0, this._lightningFlash - dt * 3.5);
      } else {
        this._lightningCooldown -= dt;
        if (this._lightningCooldown <= 0) {
          this._lightningFlash = 0.25;
          this._lightningCooldown = 15 + Math.random() * 20;
          const thunderDelayMs = 200 + Math.floor(Math.random() * 600);
          setTimeout(() => this.audio.play('thunder', 0.45, 0.08, 1000), thunderDelayMs);
        }
      }
    } else {
      this._lightningFlash = 0;
    }

    this.hud.update(this.player, this.dayNight, this.chunkManager, this.camera, dt, this.net.pingMs, {
      mode: this.activeMode,
      roundState: this.net.roundState,
      waveState: this.zombies.waveState,
      scoreboard: this.net.scoreboard,
      net: this.net,
      loot: this.loot,
      zombies: this.zombies,
      quality: this.quality,
    });
  }

  render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const vw = this.camera.viewWidth;
    const vh = this.camera.viewHeight;
    ctx.clearRect(0, 0, vw, vh);

    if (!this.chunkManager) return;

    const camX = this.camera.snapX;
    const camY = this.camera.snapY;
    const isCoop = this.activeMode === 'coop_zombies';

    // 1. Ground layer + pooled decals & wet-ground ripples
    this.chunkManager.drawGround(ctx, camX, camY);
    this.juice.drawGroundFX(ctx, camX, camY, vw, vh);

    // 2. Shell casings, zombie corpses, loot chests/drops
    this.combat.drawGroundLayer(ctx, this.sprites, camX, camY);
    if (isCoop) this.zombies.drawCorpseLayer(ctx, this.sprites, camX, camY);
    this.loot.draw(ctx, this.sprites, camX, camY, this.animTime, this.input, vw, vh, this.player);

    // 3. Y-sorted entities (players + zombies)
    const renderList = [this.player, ...this.net.getRenderPlayers()];
    if (isCoop) renderList.push(...this.zombies.getRenderList());
    renderList.sort((a, b) => a.getSortY() - b.getSortY());

    for (const item of renderList) {
      if (item === this.player) {
        this.player.draw(ctx, this.sprites, camX, camY, this.animTime);
      } else if (item.isRemote) {
        this.net.drawRemotePlayer(ctx, this.sprites, item.rp, camX, camY, this.animTime, isCoop);
      } else if (item.isZombie) {
        this.zombies.drawZombie(ctx, this.sprites, item.z, camX, camY);
      }
    }

    // 4. Combat VFX, zombie projectiles, particles, floating text
    this.combat.drawCombatLayer(ctx, this.sprites, camX, camY);
    if (isCoop) this.zombies.drawProjectiles(ctx, camX, camY);
    this.effects.drawParticles(ctx, camX, camY);
    this.juice.drawWorldFX(ctx, camX, camY, vw, vh, this.activeMapId === 'map3' || this.dayNight.isNight());
    this.effects.drawFloatingTexts(ctx, camX, camY);

    // 5. Weather / Rain (reduced intensity on mobile & respects Graphics Quality, الف-۲۱)
    const isMobile = this.touch.isTouch || window.innerWidth <= 900;
    const qualityRainMult = this.quality === 'low' ? 0.25 : this.quality === 'medium' ? 0.6 : 1.0;
    const effRain = this.rainIntensity * qualityRainMult * (isMobile ? 0.45 : 1.0);

    if (effRain > 0.01) {
      const weatherSheet = this.sprites.weather;
      const allowSheetOverlay = this.quality === 'high' || (this.quality === 'medium' && !isMobile);
      if (weatherSheet && allowSheetOverlay) {
        const frames = this.rainIntensity >= 0.8 ? weatherSheet.stormRain : weatherSheet.rain;
        const frame = frames[Math.floor(this.animTime * (this.rainIntensity >= 0.8 ? 14 : 9)) % frames.length];
        if (frame) {
          const speedMult = this.rainIntensity >= 0.8 ? 1.35 : 0.85;
          const offX = Math.floor((this.animTime * -28 * speedMult) % 32);
          const offY = Math.floor((this.animTime * 96 * speedMult) % 32);
          ctx.save();
          ctx.globalAlpha = (isMobile ? 0.08 : 0.12) + effRain * (isMobile ? 0.14 : 0.22);
          for (let y = offY - 32; y < vh + 32; y += 32) {
            for (let x = offX - 32; x < vw + 32; x += 32) {
              ctx.drawImage(frame, x, y);
            }
          }
          ctx.restore();
        }
      }

      const maxDrops = isMobile ? Math.min(55, this.rainDrops.length) : this.rainDrops.length;
      const dropCount = Math.floor(maxDrops * effRain);
      ctx.strokeStyle = `rgba(170, 212, 240, ${(0.12 + effRain * 0.2).toFixed(2)})`;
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

    // Subtle smooth fog overlay (High/Medium only; smoothed so 64x64 tiles never look blocky)
    const fogs = this.sprites.fogOverlays;
    if (fogs && this.quality !== 'low' && !(isMobile && this.quality === 'medium')) {
      const curBiome = this.chunkManager.getTileInfo().biome;
      const fogTile = curBiome === BIOME.INDUSTRIAL ? fogs.light : fogs.light;
      const fogAlpha = curBiome === BIOME.INDUSTRIAL ? 0.055 : 0.065;
      if (fogTile) {
        const tileSpan = 128;
        const fx = Math.floor((this.animTime * 6 - camX * 0.3) % tileSpan);
        const fy = Math.floor((this.animTime * 2 - camY * 0.3) % tileSpan);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = fogAlpha;
        for (let y = fy - tileSpan; y < vh + tileSpan; y += tileSpan) {
          for (let x = fx - tileSpan; x < vw + tileSpan; x += tileSpan) {
            ctx.drawImage(fogTile, x, y, tileSpan, tileSpan);
          }
        }
        ctx.restore();
        ctx.imageSmoothingEnabled = false;
      }
    }

    // 6. Smooth Day/Night lighting pass (الف-۲۱)
    this.dayNight.renderLighting(
      ctx,
      vw,
      vh,
      camX,
      camY,
      this.player,
      this.chunkManager.getLights(),
      this.sprites,
      this.animTime,
      this.quality,
      this.juice.getFlickerScale(),
      this._lightningFlash
    );

    if (this._lightningFlash > 0.01) {
      ctx.fillStyle = `rgba(210, 232, 255, ${this._lightningFlash.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
    }

    // 6.5 Subtle post-processing pass (vignette, per-map color grade, bloom, grain, low-HP/death desat)
    this.juice.postRender(ctx, vw, vh, this.activeMapId, {
      player: this.player,
      zombieCount: this.zombies.zombies.size,
    });

    // 7. Directional damage indicator arcs (د-۲)
    this._drawDamageIndicators(ctx, vw, vh);

    // 8. Desktop crosshair + hitmarker (hidden on mobile/touch per الف-۱)
    this._drawCrosshair(ctx);
  }

  _drawDamageIndicators(ctx, vw, vh) {
    if (this._damageIndicators.length === 0) return;
    const cx = vw / 2;
    const cy = vh / 2;
    const r = Math.min(vw, vh) * 0.34;
    ctx.save();
    for (const ind of this._damageIndicators) {
      const alpha = Math.max(0, ind.life / ind.maxLife) * 0.8;
      ctx.strokeStyle = `rgba(255, 58, 58, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, ind.angle - 0.35, ind.angle + 0.35);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCrosshair(ctx) {
    // Hide crosshair on touch devices (الف-۱)
    if (this.input.lastPointerType === 'touch' || this.touch.visible) return;
    if (!this.input.mouse.moved) return;

    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width / this.camera.viewWidth || this.camera.scale;
    const scaleY = rect.height / this.camera.viewHeight || this.camera.scale;
    const mx = Math.round(this.input.mouse.x / scaleX);
    const my = Math.round(this.input.mouse.y / scaleY);
    const weapon = this.player.getHeldWeapon();
    const bloom = Math.round(weapon ? 3 + this.player.recoilOffset * 0.9 : 2);
    const color = this.player.reloading ? '#f2c14e' : weapon ? '#ff5c4d' : '#e8eef2';

    ctx.save();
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

    // Hit-marker X on crosshair (د-۲)
    if (this._hitMarkerTimer > 0) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(mx - 5, my - 5);
      ctx.lineTo(mx - 2, my - 2);
      ctx.moveTo(mx + 5, my - 5);
      ctx.lineTo(mx + 2, my - 2);
      ctx.moveTo(mx - 5, my + 5);
      ctx.lineTo(mx - 2, my + 2);
      ctx.moveTo(mx + 5, my + 5);
      ctx.lineTo(mx + 2, my + 2);
      ctx.stroke();
    }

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
