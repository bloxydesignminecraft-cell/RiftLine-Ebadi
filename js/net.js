import { PLAYER_CLASSES, getPlayerSprite } from './sprites.js?v=30';

const PERSIAN_RE = /[\u0600-\u06FF]/;

/**
 * Authoritative WebSocket multiplayer client for RiftLine (by Ebadi).
 * Supports FFA rounds, Map 3 Co-op Zombies, server-authoritative loot & item buffs,
 * downed/revive sync, reconnect status reporting, and Persian nameplates.
 */
export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.reconnecting = false;
    this.localId = null;
    this.pingMs = 0;
    this.clientId = this._getOrCreateClientId();
    this.room = localStorage.getItem('tlr_room') || 'map1';
    this.name = localStorage.getItem('tlr_name') || `Player${Math.floor(100 + Math.random() * 899)}`;
    this.serverUrl = this._defaultServerUrl();

    this.remotePlayers = new Map();
    this.pendingDeltas = [];
    this.scoreboard = [];
    this.roundState = null;
    this.sendTimer = 0;
    this.pingInterval = null;
    this.lastSent = null;
    this.lastPlayer = null;
    this.manualDisconnect = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;

    // Callbacks
    this.onStatusChange = null;
    this.onWelcome = null;
    this.onError = null;
    this.onObjectHit = null;
    this.onTimeSync = null;
    this.onRemoteShoot = null;
    this.onPlayerDamaged = null;
    this.onPlayerKilled = null;
    this.onPlayerRespawn = null;
    this.onPlayerSync = null;
    this.onPosCorrect = null;
    this.onLootOpened = null;
    this.onLootSpawned = null;
    this.onLootPicked = null;
    this.onLootRemoved = null;
    this.onLootRespawn = null;
    this.onRoundStart = null;
    this.onRoundEnd = null;
    this.onScoreboard = null;
    this.onWaveState = null;
    this.onZombieState = null;
    this.onZombieDamaged = null;
    this.onZombieKilled = null;
    this.onPlayerDowned = null;
    this.onPlayerRevived = null;
    this.onCoopGameOver = null;
    this.onCoopReset = null;
    this.onChatHistory = null;
    this.onChatMessage = null;
    this.onChatError = null;

    window.addEventListener('pagehide', () => this.disconnect());
  }

  _getOrCreateClientId() {
    let cid = sessionStorage.getItem('tlr_cid');
    if (!cid) {
      cid = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('tlr_cid', cid);
    }
    return cid;
  }

  _defaultServerUrl() {
    const param = new URLSearchParams(window.location.search).get('server');
    if (param) return param;
    const saved = localStorage.getItem('tlr_server');
    if (saved) return saved;
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      return `ws://${location.hostname}:${location.port || 8081}`;
    }
    if (!location.hostname.endsWith('.github.io') && !location.hostname.endsWith('.netlify.app')) {
      return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
    }
    return 'wss://mini-survival-ws.onrender.com';
  }

  connect(url, name, room, player) {
    if (!url) return;
    this._clearReconnect();
    this.manualDisconnect = false;
    this._closeSocketOnly();

    this.serverUrl = url.trim();
    this.name = (name || this.name).trim().slice(0, 16);
    this.room = (room || 'map1').trim().slice(0, 24);
    this.lastPlayer = player;
    this.lastSent = null;

    localStorage.setItem('tlr_server', this.serverUrl);
    localStorage.setItem('tlr_name', this.name);
    localStorage.setItem('tlr_room', this.room);

    this.connecting = true;
    this._emitStatus();

    try {
      this.ws = new WebSocket(this.serverUrl);
    } catch {
      this.connecting = false;
      this._emitStatus();
      this._scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.connecting = false;
      this.connected = true;
      this.reconnecting = false;
      this.reconnectAttempts = 0;
      this._startHeartbeat();
      this._emitStatus();
      const p = this.lastPlayer || player;
      const w = p && p.getHeldWeapon ? p.getHeldWeapon() : null;
      this._send({
        type: 'join',
        clientId: this.clientId,
        name: this.name,
        room: this.room,
        className: p?.className || 'ranger',
        x: p?.x || 128,
        y: p?.y || 128,
        dir: p?.dir || 's',
        aimAngle: p?.aimAngle || 0,
        weaponId: w ? w.id : 'pistol',
      });
    };

    this.ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this._handleMessage(msg);
    };

    this.ws.onclose = () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.connecting = false;
      this.localId = null;
      this.remotePlayers.clear();
      if (!this.manualDisconnect) {
        this.reconnecting = wasConnected || this.reconnecting;
        this._scheduleReconnect();
      } else {
        this.reconnecting = false;
      }
      this._emitStatus();
    };

    this.ws.onerror = () => {
      this.connecting = false;
      this._emitStatus();
    };
  }

  _clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this.manualDisconnect || this.reconnectTimer || !this.serverUrl || !this.lastPlayer) return;
    const delay = Math.min(5000, 1200 * Math.pow(1.5, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnecting = true;
    this._emitStatus();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualDisconnect && !this.connected && !this.connecting) {
        this.connect(this.serverUrl, this.name, this.room, this.lastPlayer);
      }
    }, delay);
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this.pingInterval = setInterval(() => {
      if (this.connected) {
        this._send({ type: 'ping', t: Date.now(), pingMs: this.pingMs });
      }
    }, 3500);
  }

  _stopHeartbeat() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  _closeSocketOnly() {
    this._stopHeartbeat();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.remotePlayers.clear();
  }

  disconnect() {
    this.manualDisconnect = true;
    this.reconnecting = false;
    this._clearReconnect();
    this._closeSocketOnly();
    this.scoreboard = [];
    this.roundState = null;
    this._emitStatus();
  }

  _emitStatus() {
    if (this.onStatusChange) {
      this.onStatusChange({
        connected: this.connected,
        connecting: this.connecting,
        reconnecting: this.reconnecting,
        count: this.connected ? this.remotePlayers.size + 1 : 1,
        pingMs: this.pingMs,
      });
    }
  }

  _send(obj) {
    if (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount < 65536) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  sendObjectHit(tx, ty, dmg, state) {
    if (!this.connected) return;
    this._send({ type: 'obj_hit', tx, ty, dmg, state });
  }

  sendShoot(weaponId, x, y, angle, angles = null) {
    if (!this.connected) return;
    this._send({
      type: 'shoot',
      weaponId,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      angle: Math.round(angle * 1000) / 1000,
      angles: angles ? angles.map((a) => Math.round(a * 1000) / 1000) : null,
    });
  }

  sendReload(weaponId) {
    if (!this.connected) return;
    this._send({ type: 'reload', weaponId });
  }

  sendPlayerHit(targetId, weaponId) {
    if (!this.connected) return;
    this._send({ type: 'p_hit', targetId, weaponId });
  }

  sendZombieHit(zombieId, weaponId) {
    if (!this.connected) return;
    this._send({ type: 'z_hit', zombieId, weaponId });
  }

  sendGrenadeExplode(x, y) {
    if (!this.connected) return;
    this._send({ type: 'grenade_explode', x: Math.round(x), y: Math.round(y) });
  }

  sendRespawn() {
    if (!this.connected) return;
    this._send({ type: 'respawn' });
  }

  sendLootOpen(containerId) {
    if (!this.connected) return;
    this._send({ type: 'loot_open', containerId });
  }

  sendLootDamage(containerId, dmg) {
    if (!this.connected) return;
    this._send({ type: 'loot_damage', containerId, dmg });
  }

  sendLootPickup(dropId) {
    if (!this.connected) return;
    this._send({ type: 'loot_pickup', dropId });
  }

  sendChat(text) {
    if (!this.connected || typeof text !== 'string') return false;
    this._send({ type: 'chat_send', text });
    return true;
  }

  _handleMessage(msg) {
    if (msg.type === 'pong') {
      if (msg.t) this.pingMs = Math.max(0, Date.now() - msg.t);
      return;
    }

    if (msg.type === 'error') {
      if (msg.code === 'room_full') {
        this.manualDisconnect = true;
        this._clearReconnect();
      }
      if (this.onError) this.onError(msg);
      return;
    }

    if (msg.type === 'welcome') {
      this.localId = msg.id;
      this.remotePlayers.clear();
      if (msg.round) this.roundState = msg.round;
      if (Array.isArray(msg.scoreboard)) this.scoreboard = msg.scoreboard;
      if (this.onTimeSync) this.onTimeSync(msg.day, msg.time);
      for (const p of msg.players || []) {
        if (p.id !== this.localId) this._upsertRemote(p);
      }
      if (Array.isArray(msg.deltas)) this.pendingDeltas.push(...msg.deltas);
      if (Array.isArray(msg.chatHistory) && this.onChatHistory) {
        this.onChatHistory(msg.chatHistory);
      }
      if (this.onWelcome) this.onWelcome(msg);
      this._emitStatus();
    } else if (msg.type === 'player_sync') {
      if (this.onPlayerSync) this.onPlayerSync(msg);
    } else if (msg.type === 'pos_correct') {
      if (this.onPosCorrect) this.onPosCorrect(msg.x, msg.y);
    } else if (msg.type === 'player_join') {
      if (msg.player && msg.player.id !== this.localId) {
        this._upsertRemote(msg.player);
        this._emitStatus();
      }
    } else if (msg.type === 'player_leave') {
      this.remotePlayers.delete(msg.id);
      this._emitStatus();
    } else if (msg.type === 'p_move') {
      if (msg.id && msg.id !== this.localId) {
        const existing = this.remotePlayers.get(msg.id);
        if (existing) {
          existing.tx = msg.x;
          existing.ty = msg.y;
          existing.dir = msg.dir;
          if (msg.aimAngle !== undefined) existing.aimAngle = msg.aimAngle;
          if (msg.weaponId !== undefined) existing.weaponId = msg.weaponId;
          if (msg.className) existing.className = msg.className;
          existing.moving = msg.moving;
          existing.swinging = msg.swinging;
          existing.reloading = Boolean(msg.reloading);
        }
      }
    } else if (msg.type === 'p_shoot') {
      if (msg.id && msg.id !== this.localId) {
        const rp = this.remotePlayers.get(msg.id);
        if (rp) {
          rp.aimAngle = msg.angle;
          rp.weaponId = msg.weaponId;
          rp.shootAnimTimer = 0.12;
          rp.recoilOffset = 3.0;
        }
        if (this.onRemoteShoot) this.onRemoteShoot(msg);
      }
    } else if (msg.type === 'player_damaged') {
      if (msg.id !== this.localId) {
        const rp = this.remotePlayers.get(msg.id);
        if (rp) {
          rp.hp = msg.hp;
          if (msg.maxHp !== undefined) rp.maxHp = msg.maxHp;
          rp.armor = msg.armor;
          if (msg.maxArmor !== undefined) rp.maxArmor = msg.maxArmor;
          rp.hitFlashTimer = 0.18;
          rp.hitShakeTimer = 0.12;
        }
      }
      if (this.onPlayerDamaged) this.onPlayerDamaged(msg);
    } else if (msg.type === 'player_killed') {
      if (msg.victimId !== this.localId) {
        const rp = this.remotePlayers.get(msg.victimId);
        if (rp) {
          rp.alive = false;
          rp.downed = false;
          rp.hp = 0;
          rp.deathTimer = 0;
        }
      }
      if (this.onPlayerKilled) this.onPlayerKilled(msg);
    } else if (msg.type === 'player_downed') {
      if (msg.id !== this.localId) {
        const rp = this.remotePlayers.get(msg.id);
        if (rp) {
          rp.downed = true;
          rp.hp = 0;
          rp.reviveProgress = 0;
        }
      }
      if (this.onPlayerDowned) this.onPlayerDowned(msg);
    } else if (msg.type === 'player_revived') {
      if (msg.id !== this.localId) {
        const rp = this.remotePlayers.get(msg.id);
        if (rp) {
          rp.downed = false;
          rp.alive = true;
          rp.hp = msg.hp;
          rp.shieldTimer = (msg.shieldMs || 2000) / 1000;
          rp.reviveProgress = 0;
        }
      }
      if (this.onPlayerRevived) this.onPlayerRevived(msg);
    } else if (msg.type === 'player_respawn') {
      const p = msg.player;
      if (p) {
        if (p.id !== this.localId) {
          this._upsertRemote(p);
          const rp = this.remotePlayers.get(p.id);
          if (rp) {
            rp.x = p.x;
            rp.y = p.y;
            rp.alive = true;
            rp.downed = false;
            rp.hp = p.hp;
            rp.maxHp = p.maxHp || 100;
            rp.armor = p.armor;
            rp.maxArmor = p.maxArmor || 50;
            rp.shieldTimer = (p.shieldMs || 3000) / 1000;
            rp.deathTimer = 0;
          }
        }
        if (this.onPlayerRespawn) this.onPlayerRespawn(p);
      }
    } else if (msg.type === 'state') {
      if (this.onTimeSync) this.onTimeSync(msg.day, msg.time);
      if (msg.round) this.roundState = msg.round;
      if (Array.isArray(msg.scoreboard)) {
        this.scoreboard = msg.scoreboard;
        if (this.onScoreboard) this.onScoreboard(msg.scoreboard, msg.round);
      }
      if (msg.wave && this.onWaveState) this.onWaveState(msg.wave);
      const seen = new Set();
      for (const p of msg.players || []) {
        if (p.id === this.localId) {
          if (this.lastPlayer) {
            this.lastPlayer.downed = Boolean(p.downed);
            this.lastPlayer.reviveProgress = p.reviveProgress || 0;
            if (p.hp !== undefined && this.lastPlayer.alive && !this.lastPlayer.downed) {
              this.lastPlayer.health = p.hp;
            }
            if (p.maxHp !== undefined) this.lastPlayer.maxHealth = p.maxHp;
            if (p.armor !== undefined) this.lastPlayer.armor = p.armor;
            if (p.maxArmor !== undefined) this.lastPlayer.maxArmor = p.maxArmor;
          }
          continue;
        }
        seen.add(p.id);
        this._upsertRemote(p);
      }
      for (const id of this.remotePlayers.keys()) {
        if (!seen.has(id)) this.remotePlayers.delete(id);
      }
      this._emitStatus();
    } else if (msg.type === 'loot_opened') {
      if (this.onLootOpened) this.onLootOpened(msg);
    } else if (msg.type === 'loot_spawned') {
      if (this.onLootSpawned) this.onLootSpawned(msg.drop);
    } else if (msg.type === 'loot_picked') {
      if (this.onLootPicked) this.onLootPicked(msg);
    } else if (msg.type === 'loot_removed') {
      if (this.onLootRemoved) this.onLootRemoved(msg.dropId);
    } else if (msg.type === 'loot_respawn') {
      if (this.onLootRespawn) this.onLootRespawn(msg.containerId);
    } else if (msg.type === 'round_start') {
      this.roundState = msg.round;
      if (this.onRoundStart) this.onRoundStart(msg);
    } else if (msg.type === 'round_end') {
      this.roundState = msg.round;
      if (Array.isArray(msg.scoreboard)) this.scoreboard = msg.scoreboard;
      if (this.onRoundEnd) this.onRoundEnd(msg);
    } else if (msg.type === 'wave_state') {
      if (this.onWaveState) this.onWaveState(msg.wave);
    } else if (msg.type === 'z_state') {
      if (this.onZombieState) this.onZombieState(msg);
    } else if (msg.type === 'z_damaged') {
      if (this.onZombieDamaged) this.onZombieDamaged(msg);
    } else if (msg.type === 'z_killed') {
      if (this.onZombieKilled) this.onZombieKilled(msg);
    } else if (msg.type === 'coop_gameover') {
      if (this.onCoopGameOver) this.onCoopGameOver(msg);
    } else if (msg.type === 'coop_reset') {
      if (this.onCoopReset) this.onCoopReset(msg);
    } else if (msg.type === 'obj_hit') {
      if (this.onObjectHit) this.onObjectHit(msg);
    } else if (msg.type === 'chat_msg') {
      if (msg.message && this.onChatMessage) this.onChatMessage(msg.message);
    } else if (msg.type === 'chat_error') {
      if (this.onChatError) this.onChatError(msg);
    }
  }

  _upsertRemote(p) {
    const existing = this.remotePlayers.get(p.id);
    if (existing) {
      existing.tx = p.x;
      existing.ty = p.y;
      existing.dir = p.dir;
      if (p.aimAngle !== undefined) existing.aimAngle = p.aimAngle;
      if (p.weaponId !== undefined) existing.weaponId = p.weaponId;
      if (p.className) existing.className = p.className;
      existing.moving = p.moving;
      existing.swinging = p.swinging;
      existing.reloading = Boolean(p.reloading);
      existing.name = p.name;
      if (p.hp !== undefined) existing.hp = p.hp;
      if (p.maxHp !== undefined) existing.maxHp = p.maxHp;
      if (p.armor !== undefined) existing.armor = p.armor;
      if (p.maxArmor !== undefined) existing.maxArmor = p.maxArmor;
      if (p.alive !== undefined) existing.alive = p.alive;
      if (p.downed !== undefined) existing.downed = Boolean(p.downed);
      if (p.reviveProgress !== undefined) existing.reviveProgress = p.reviveProgress;
      if (p.shieldMs !== undefined) existing.shieldTimer = p.shieldMs / 1000;
    } else {
      this.remotePlayers.set(p.id, {
        id: p.id,
        name: p.name,
        className: p.className || PLAYER_CLASSES[Math.abs(String(p.id).charCodeAt(0) || 0) % PLAYER_CLASSES.length],
        x: p.x,
        y: p.y,
        tx: p.x,
        ty: p.y,
        dir: p.dir || 's',
        aimAngle: p.aimAngle || 0,
        weaponId: p.weaponId || null,
        moving: false,
        swinging: false,
        reloading: false,
        hp: p.hp ?? 100,
        maxHp: p.maxHp ?? 100,
        armor: p.armor ?? 50,
        maxArmor: p.maxArmor ?? 50,
        alive: p.alive ?? true,
        downed: Boolean(p.downed),
        reviveProgress: p.reviveProgress || 0,
        shieldTimer: (p.shieldMs || 0) / 1000,
        hitFlashTimer: 0,
        hitShakeTimer: 0,
        shootAnimTimer: 0,
        recoilOffset: 0,
        deathTimer: 0,
        walkTimer: 0,
        idleTimer: Math.random() * 4,
      });
    }
  }

  update(dt, player, reviving = false) {
    this.lastPlayer = player;
    const lerp = 1 - Math.exp(-18 * dt);
    for (const rp of this.remotePlayers.values()) {
      rp.x += (rp.tx - rp.x) * lerp;
      rp.y += (rp.ty - rp.y) * lerp;
      rp.idleTimer = (rp.idleTimer || 0) + dt * 2.2;
      if (rp.hitFlashTimer > 0) rp.hitFlashTimer = Math.max(0, rp.hitFlashTimer - dt);
      if (rp.hitShakeTimer > 0) rp.hitShakeTimer = Math.max(0, rp.hitShakeTimer - dt);
      if (rp.shootAnimTimer > 0) rp.shootAnimTimer = Math.max(0, rp.shootAnimTimer - dt);
      if (rp.recoilOffset > 0) rp.recoilOffset = Math.max(0, rp.recoilOffset - dt * 20);
      if (rp.shieldTimer > 0) rp.shieldTimer = Math.max(0, rp.shieldTimer - dt);
      if (!rp.alive || rp.downed) rp.deathTimer += dt;
      if (rp.moving && rp.alive && !rp.downed) rp.walkTimer += dt * 9;
      else rp.walkTimer = 0;
    }

    if (!this.connected || !player.alive || player.downed) return;

    this.sendTimer += dt;
    if (this.sendTimer >= 0.05) {
      const rx = Math.round(player.x * 10) / 10;
      const ry = Math.round(player.y * 10) / 10;
      const aimAngle = Math.round((player.aimAngle || 0) * 100) / 100;
      const w = player.getHeldWeapon ? player.getHeldWeapon() : null;
      const weaponId = w ? w.id : null;
      const swinging = player.swingTimer > 0;
      const reloading = Boolean(player.reloading);

      const changed =
        !this.lastSent ||
        this.lastSent.x !== rx ||
        this.lastSent.y !== ry ||
        this.lastSent.dir !== player.dir ||
        this.lastSent.aimAngle !== aimAngle ||
        this.lastSent.weaponId !== weaponId ||
        this.lastSent.className !== player.className ||
        this.lastSent.moving !== player.moving ||
        this.lastSent.swinging !== swinging ||
        this.lastSent.reloading !== reloading ||
        this.lastSent.reviving !== reviving;

      if (changed) {
        this.sendTimer = 0;
        this.lastSent = {
          x: rx,
          y: ry,
          dir: player.dir,
          aimAngle,
          weaponId,
          className: player.className,
          moving: player.moving,
          swinging,
          reloading,
          reviving,
        };
        this._send({
          type: 'move',
          x: rx,
          y: ry,
          dir: player.dir,
          aimAngle,
          weaponId,
          className: player.className,
          moving: player.moving,
          swinging,
          reloading,
          reviving,
        });
      }
    }
  }

  getRenderPlayers() {
    const list = [];
    for (const rp of this.remotePlayers.values()) {
      list.push({
        isRemote: true,
        rp,
        getSortY() {
          return rp.y;
        },
      });
    }
    return list;
  }

  _drawRemoteWeapon(ctx, sprites, rp, camX, camY) {
    if (!rp.weaponId || !rp.alive || rp.downed) return;
    const heldSprite = sprites.weapons?.[rp.weaponId]?.held;
    if (!heldSprite) return;

    const px = Math.round(rp.x - camX);
    const py = Math.round(rp.y - 9 - camY);
    const aimAngle = rp.aimAngle || 0;
    const aimLeft = Math.cos(aimAngle) < 0;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(aimAngle);
    if (aimLeft) ctx.scale(1, -1);
    if (rp.reloading) ctx.rotate(-0.45);
    ctx.drawImage(heldSprite, Math.round(2 - (rp.recoilOffset || 0)), -8);
    ctx.restore();
  }

  drawRemotePlayer(ctx, sprites, rp, camX, camY, animTime = 0, coopMode = false) {
    const shakeX = rp.hitShakeTimer > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;
    const drawX = Math.round(rp.x - 12 - camX) + shakeX;
    const drawY = Math.round(rp.y - 22 - camY);
    const cls = rp.className || 'ranger';
    const hd = sprites.playerHitDeath?.[cls] || sprites.playerHitDeath?.ranger;

    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 14, 0.44)';
    ctx.beginPath();
    ctx.ellipse(Math.round(rp.x - camX), Math.round(rp.y - 1 - camY), rp.alive && !rp.downed ? 6 : 8, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!rp.alive || rp.downed) {
      if (hd?.death) {
        const dIdx = rp.downed ? 2 : Math.min(3, Math.floor((rp.deathTimer || 0) * 7));
        ctx.drawImage(hd.death[dIdx], drawX, drawY);
      }
      if (rp.downed) {
        const nx = Math.round(rp.x - camX);
        const ny = drawY - 4;
        ctx.save();
        ctx.font = '8px "Minecraftia", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.9)';
        ctx.fillText('HELP! [E] REVIVE', nx + 1, ny + 1);
        ctx.fillStyle = '#ff6b6b';
        ctx.fillText('HELP! [E] REVIVE', nx, ny);
        if (rp.reviveProgress > 0) {
          ctx.fillStyle = 'rgba(0,0,0,0.85)';
          ctx.fillRect(nx - 14, ny + 2, 28, 4);
          ctx.fillStyle = '#58e076';
          ctx.fillRect(nx - 13, ny + 3, Math.round(26 * rp.reviveProgress), 2);
        }
        ctx.restore();
      }
      return;
    }

    const shielded = rp.shieldTimer > 0;
    const blinkAlpha = shielded && Math.sin(animTime * 22) > 0 ? 0.55 : 1.0;

    ctx.save();
    ctx.globalAlpha = blinkAlpha;

    const drawWeaponBehind = rp.weaponId && Math.sin(rp.aimAngle || 0) < -0.25;
    if (drawWeaponBehind) {
      this._drawRemoteWeapon(ctx, sprites, rp, camX, camY);
    }

    let sprite = null;
    if (rp.hitFlashTimer > 0 && hd) {
      sprite = rp.hitFlashTimer > 0.09 ? hd.hitFlash : hd.hitRecoil;
    } else {
      const state = rp.reloading
        ? 'reload'
        : rp.shootAnimTimer > 0
        ? 'shoot'
        : rp.swinging
        ? 'interact'
        : rp.moving
        ? 'walk'
        : rp.weaponId
        ? 'aim'
        : 'idle';
      const frameIdx = rp.moving ? Math.floor(rp.walkTimer) % 4 : Math.floor(rp.idleTimer || 0) % 2;
      sprite = getPlayerSprite(sprites, cls, rp.dir, state, frameIdx);
    }
    if (sprite) ctx.drawImage(sprite, drawX, drawY);

    if (rp.weaponId && !drawWeaponBehind) {
      this._drawRemoteWeapon(ctx, sprites, rp, camX, camY);
    }

    ctx.restore();

    if (shielded) {
      ctx.save();
      ctx.strokeStyle = 'rgba(79, 210, 255, 0.72)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(rp.x - camX), Math.round(rp.y - 10 - camY), 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Overhead HP & Armor bar
    const barW = 22;
    const bx = Math.round(rp.x - barW / 2 - camX);
    const by = drawY - 5;
    const hpPct = Math.max(0, Math.min(1, (rp.hp ?? 100) / (rp.maxHp || 100)));
    const arPct = Math.max(0, Math.min(1, (rp.armor ?? 0) / (rp.maxArmor || 50)));

    ctx.fillStyle = 'rgba(8, 12, 16, 0.85)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, 5);
    ctx.fillStyle = coopMode ? '#58e076' : hpPct > 0.35 ? '#e04848' : '#ff2e2e';
    ctx.fillRect(bx, by, Math.round(barW * hpPct), 2);
    if (arPct > 0) {
      ctx.fillStyle = '#4ca8e8';
      ctx.fillRect(bx, by + 2, Math.round(barW * arPct), 1);
    }

    // Nameplate
    ctx.save();
    const isFa = PERSIAN_RE.test(rp.name || '');
    ctx.font = isFa ? '8px "Vazirmatn", "Minecraftia", sans-serif' : '8px "Minecraftia", monospace';
    ctx.direction = isFa ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    const nx = Math.round(rp.x - camX);
    const ny = by - 3;
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillText(rp.name, nx + 1, ny + 1);
    ctx.fillStyle = coopMode ? '#9be38d' : '#f2e8cf';
    ctx.fillText(rp.name, nx, ny);
    ctx.restore();
  }
}
