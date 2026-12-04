/**
 * Lightweight WebSocket multiplayer client + remote player interpolation.
 */
export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.clientId = this._getOrCreateClientId();
    this.room = localStorage.getItem('tlr_room') || 'global';
    this.name = localStorage.getItem('tlr_name') || `Player${Math.floor(100 + Math.random() * 899)}`;
    this.serverUrl = this._defaultServerUrl();

    this.remotePlayers = new Map(); // id -> { id, name, x, y, tx, ty, dir, moving, swinging, walkTimer }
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
      this._send({
        type: 'join',
        clientId: this.clientId,
        name: this.name,
        room: this.room,
        x: p.x,
        y: p.y,
        dir: p.dir,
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
      });
    }
  }

  _send(obj) {
    if (this.ws && this.ws.readyState === 1 && this.ws.bufferedAmount < 32768) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  sendObjectHit(tx, ty, dmg, state) {
    if (!this.connected) return;
    this._send({ type: 'obj_hit', tx, ty, dmg, state });
  }

  _handleMessage(msg) {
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
          existing.moving = msg.moving;
          existing.swinging = msg.swinging;
        }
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
    }
  }

  _upsertRemote(p) {
    const existing = this.remotePlayers.get(p.id);
    if (existing) {
      existing.tx = p.x;
      existing.ty = p.y;
      existing.dir = p.dir;
      existing.moving = p.moving;
      existing.swinging = p.swinging;
      existing.name = p.name;
    } else {
      this.remotePlayers.set(p.id, {
        id: p.id,
        name: p.name,
        x: p.x,
        y: p.y,
        tx: p.x,
        ty: p.y,
        dir: p.dir || 'down',
        moving: false,
        swinging: false,
        walkTimer: 0,
      });
    }
  }

  update(dt, player) {
    this.lastPlayer = player;
    // Interpolate remote players
    const lerp = 1 - Math.exp(-18 * dt);
    for (const rp of this.remotePlayers.values()) {
      rp.x += (rp.tx - rp.x) * lerp;
      rp.y += (rp.ty - rp.y) * lerp;
      if (rp.moving) rp.walkTimer += dt * 9;
      else rp.walkTimer = 0;
    }

    if (!this.connected) return;

    this.sendTimer += dt;
    if (this.sendTimer >= 0.05) {
      const rx = Math.round(player.x * 10) / 10;
      const ry = Math.round(player.y * 10) / 10;
      const swinging = player.swingTimer > 0;
      const changed =
        !this.lastSent ||
        this.lastSent.x !== rx ||
        this.lastSent.y !== ry ||
        this.lastSent.dir !== player.dir ||
        this.lastSent.moving !== player.moving ||
        this.lastSent.swinging !== swinging;

      if (changed) {
        this.sendTimer = 0;
        this.lastSent = { x: rx, y: ry, dir: player.dir, moving: player.moving, swinging };
        this._send({
          type: 'move',
          x: rx,
          y: ry,
          dir: player.dir,
          moving: player.moving,
          swinging,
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

  drawRemotePlayer(ctx, sprites, rp, camX, camY) {
    const drawX = Math.round(rp.x - 8 - camX);
    const drawY = Math.round(rp.y - 20 - camY);

    ctx.save();
    ctx.fillStyle = 'rgba(8, 12, 14, 0.42)';
    ctx.beginPath();
    ctx.ellipse(Math.round(rp.x - camX), Math.round(rp.y - 1 - camY), 5, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const frameIdx = rp.moving ? (Math.floor(rp.walkTimer) % 2 === 0 ? 1 : 2) : 0;
    const dirSet = sprites.player[rp.dir] || sprites.player.down;
    ctx.drawImage(dirSet[frameIdx], drawX, drawY);

    if (rp.swinging) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 240, 180, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const sx = Math.round(rp.x - camX);
      const sy = Math.round(rp.y - 8 - camY);
      const ang = rp.dir === 'left' ? Math.PI : rp.dir === 'up' ? -Math.PI / 2 : rp.dir === 'down' ? Math.PI / 2 : 0;
      ctx.arc(sx, sy, 10, ang - 0.7, ang + 0.7);
      ctx.stroke();
      ctx.restore();
    }

    // Nameplate
    ctx.save();
    ctx.font = 'bold 6px "Courier New", monospace';
    ctx.textAlign = 'center';
    const nx = Math.round(rp.x - camX);
    const ny = drawY - 3;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillText(rp.name, nx + 1, ny + 1);
    ctx.fillStyle = '#9be38d';
    ctx.fillText(rp.name, nx, ny);
    ctx.restore();
  }
}
