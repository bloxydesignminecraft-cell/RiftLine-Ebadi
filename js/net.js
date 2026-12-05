import { PLAYER_CLASSES, getPlayerSprite } from './sprites.js?v=16';
import { dir8ToVector } from './player.js?v=16';

/**
 * Lightweight WebSocket multiplayer client + PvP sync + remote player interpolation & rendering.
 */
export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.pingMs = 0;
    this.clientId = this._getOrCreateClientId();
    this.room = localStorage.getItem('tlr_room') || 'global';
    this.name = localStorage.getItem('tlr_name') || `Player${Math.floor(100 + Math.random() * 899)}`;
    this.serverUrl = this._defaultServerUrl();

    this.remotePlayers = new Map();
    this.pendingDeltas = [];
    this.sendTimer = 0;
    this.pingInterval = null;
    this.lastSent = null;
    this.lastPlayer = null;
    this.manualDisconnect = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;

    this.onStatusChange = null;
    this.onObjectHit = null;
    this.onTimeSync = null;
    this.onRemoteShoot = null;
    this.onPlayerDamaged = null;
    this.onPlayerKilled = null;
    this.onPlayerRespawn = null;
    this.onLootOpen = null;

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
      return 'ws://localhost:8081';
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
    this.room = (room || 'global').trim().slice(0, 24);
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
      this.reconnectAttempts = 0;
      this._startHeartbeat();
      this._emitStatus();
      const p = this.lastPlayer || player;
      const w = p.getHeldWeapon ? p.getHeldWeapon() : null;
      this._send({
        type: 'join',
        clientId: this.clientId,
        name: this.name,
        room: this.room,
        className: p.className || 'ranger',
        x: p.x,
        y: p.y,
        dir: p.dir,
        aimAngle: p.aimAngle || 0,
        weaponId: w ? w.id : null,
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
      this.connected = false;
      this.connecting = false;
      this.localId = null;
      this.remotePlayers.clear();
      this._emitStatus();
      if (!this.manualDisconnect) {
        this._scheduleReconnect();
      }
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
        this._send({ type: 'ping', t: Date.now() });
      }
    }, 4000);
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
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.remotePlayers.clear();
  }

  disconnect() {
    this.manualDisconnect = true;
    this._clearReconnect();
    this._closeSocketOnly();
    this._emitStatus();
  }

  _emitStatus() {
    if (this.onStatusChange) {
      this.onStatusChange({
        connected: this.connected,
        connecting: this.connecting,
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

  sendPlayerHit(targetId, weaponId, dmg) {
    if (!this.connected) return;
    this._send({ type: 'p_hit', targetId, weaponId, dmg });
  }

  sendRespawn(x, y) {
    if (!this.connected) return;
    this._send({ type: 'respawn', x: Math.round(x), y: Math.round(y) });
  }

  sendLootOpen(containerId) {
    if (!this.connected) return;
    this._send({ type: 'loot_open', containerId });
  }

  _handleMessage(msg) {
    if (msg.type === 'pong') {
      if (msg.t) this.pingMs = Math.max(0, Date.now() - msg.t);
      return;
    }

    if (msg.type === 'welcome') {
      this.localId = msg.id;
      this.remotePlayers.clear();
      if (this.onTimeSync) this.onTimeSync(msg.day, msg.time);
      for (const p of msg.players || []) {
        if (p.id !== this.localId) this._upsertRemote(p);
      }
      if (Array.isArray(msg.deltas)) {
        this.pendingDeltas.push(...msg.deltas);
      }
      this._emitStatus();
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
          rp.armor = msg.armor;
          rp.hitFlashTimer = 0.18;
        }
      }
      if (this.onPlayerDamaged) this.onPlayerDamaged(msg);
    } else if (msg.type === 'player_killed') {
      if (msg.victimId !== this.localId) {
        const rp = this.remotePlayers.get(msg.victimId);
        if (rp) {
          rp.alive = false;
          rp.hp = 0;
          rp.deathTimer = 0;
        }
      }
      if (this.onPlayerKilled) this.onPlayerKilled(msg);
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
            rp.hp = p.hp;
            rp.armor = p.armor;
            rp.deathTimer = 0;
          }
        }
        if (this.onPlayerRespawn) this.onPlayerRespawn(p);
      }
    } else if (msg.type === 'state') {
      if (this.onTimeSync) this.onTimeSync(msg.day, msg.time);
      const seen = new Set();
      for (const p of msg.players || []) {
        if (p.id === this.localId) continue;
        seen.add(p.id);
        this._upsertRemote(p);
      }
      for (const id of this.remotePlayers.keys()) {
        if (!seen.has(id)) this.remotePlayers.delete(id);
      }
      this._emitStatus();
    } else if (msg.type === 'obj_hit') {
      if (this.onObjectHit) this.onObjectHit(msg);
    } else if (msg.type === 'loot_open') {
      if (this.onLootOpen) this.onLootOpen(msg.containerId);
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
        hitFlashTimer: 0,
        shootAnimTimer: 0,
        recoilOffset: 0,
        deathTimer: 0,
        walkTimer: 0,
        idleTimer: Math.random() * 4,
      });
    }
  }

  update(dt, player) {
    this.lastPlayer = player;
    const lerp = 1 - Math.exp(-18 * dt);
    for (const rp of this.remotePlayers.values()) {
      rp.x += (rp.tx - rp.x) * lerp;
      rp.y += (rp.ty - rp.y) * lerp;
      rp.idleTimer = (rp.idleTimer || 0) + dt * 2.2;
      if (rp.hitFlashTimer > 0) rp.hitFlashTimer = Math.max(0, rp.hitFlashTimer - dt);
      if (rp.shootAnimTimer > 0) rp.shootAnimTimer = Math.max(0, rp.shootAnimTimer - dt);
      if (rp.recoilOffset > 0) rp.recoilOffset = Math.max(0, rp.recoilOffset - dt * 20);
      if (!rp.alive) rp.deathTimer += dt;
      if (rp.moving && rp.alive) rp.walkTimer += dt * 9;
      else rp.walkTimer = 0;
    }

    if (!this.connected || !player.alive) return;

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
        this.lastSent.reloading !== reloading;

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
    if (!rp.weaponId || !rp.alive) return;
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

  drawRemotePlayer(ctx, sprites, rp, camX, camY) {
    const drawX = Math.round(rp.x - 12 - camX);
    const drawY = Math.round(rp.y - 22 - camY);
    const cls = rp.className || 'ranger';
    const hd = sprites.playerHitDeath?.[cls] || sprites.playerHitDeath?.ranger;

    // Ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(6, 10, 14, 0.44)';
    ctx.beginPath();
    ctx.ellipse(Math.round(rp.x - camX), Math.round(rp.y - 1 - camY), rp.alive ? 6 : 8, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!rp.alive) {
      if (hd?.death) {
        const dIdx = Math.min(3, Math.floor((rp.deathTimer || 0) * 7));
        ctx.drawImage(hd.death[dIdx], drawX, drawY);
      }
      return;
    }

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

    if (rp.swinging && !rp.weaponId) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 240, 180, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const sx = Math.round(rp.x - camX);
      const sy = Math.round(rp.y - 9 - camY);
      const v = dir8ToVector(rp.dir);
      const ang = Math.atan2(v.y, v.x);
      ctx.arc(sx, sy, 10, ang - 0.7, ang + 0.7);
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
    ctx.fillStyle = hpPct > 0.35 ? '#e04848' : '#ff2e2e';
    ctx.fillRect(bx, by, Math.round(barW * hpPct), 2);
    if (arPct > 0) {
      ctx.fillStyle = '#4ca8e8';
      ctx.fillRect(bx, by + 2, Math.round(barW * arPct), 1);
    }

    // Nameplate
    ctx.save();
    ctx.font = 'bold 6px "Courier New", monospace';
    ctx.textAlign = 'center';
    const nx = Math.round(rp.x - camX);
    const ny = by - 3;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillText(rp.name, nx + 1, ny + 1);
    ctx.fillStyle = '#f2e8cf';
    ctx.fillText(rp.name, nx, ny);
    ctx.restore();
  }
}
