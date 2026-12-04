/**
 * Lightweight WebSocket multiplayer client + remote player interpolation.
 */
export class NetworkClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.room = localStorage.getItem('tlr_room') || 'global';
    this.name = localStorage.getItem('tlr_name') || `Player${Math.floor(100 + Math.random() * 899)}`;
    this.serverUrl = this._defaultServerUrl();

    this.remotePlayers = new Map(); // id -> { id, name, x, y, tx, ty, dir, moving, swinging, walkTimer }
    this.pendingDeltas = [];
    this.sendTimer = 0;

    this.onStatusChange = null;
    this.onObjectHit = null;
    this.onTimeSync = null;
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
    this.disconnect();
    this.serverUrl = url.trim();
    this.name = (name || this.name).trim().slice(0, 16);
    this.room = (room || 'global').trim().slice(0, 24);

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
      return;
    }

    this.ws.onopen = () => {
      this.connecting = false;
      this.connected = true;
      this._emitStatus();
      this._send({
        type: 'join',
        name: this.name,
        room: this.room,
        x: player.x,
        y: player.y,
        dir: player.dir,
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
    };

    this.ws.onerror = () => {
      this.connecting = false;
      this._emitStatus();
    };
  }

  disconnect() {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
    this.localId = null;
    this.remotePlayers.clear();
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
    if (this.ws && this.ws.readyState === 1) {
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
    // Interpolate remote players
    const lerp = 1 - Math.exp(-15 * dt);
    for (const rp of this.remotePlayers.values()) {
      rp.x += (rp.tx - rp.x) * lerp;
      rp.y += (rp.ty - rp.y) * lerp;
      if (rp.moving) rp.walkTimer += dt * 9;
      else rp.walkTimer = 0;
    }

    if (!this.connected) return;
    this.sendTimer += dt;
    if (this.sendTimer >= 0.05) {
      this.sendTimer = 0;
      this._send({
        type: 'move',
        x: Math.round(player.x * 10) / 10,
        y: Math.round(player.y * 10) / 10,
        dir: player.dir,
        moving: player.moving,
        swinging: player.swingTimer > 0,
      });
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
