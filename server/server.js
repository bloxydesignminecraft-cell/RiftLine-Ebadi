const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PUBLIC_ROOT = path.resolve(__dirname, '..');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
};

const PORT = process.env.PORT || 8081;
const DAY_LENGTH_SECONDS = 480;
const RESPAWN_DELAY_MS = 5000;

const WEAPON_MAX_DMG = {
  pistol: 22,
  shotgun: 20,
  ak_rifle: 26,
  sniper: 75,
  grenade: 95,
  melee: 22,
};

const rooms = new Map();

function getRoom(roomId) {
  const id = String(roomId || 'global').slice(0, 24) || 'global';
  if (!rooms.has(id)) {
    rooms.set(id, {
      id,
      seed: 4042026,
      day: 1,
      time: 0.34,
      players: new Map(),
      worldDeltas: new Map(), // "tx,ty" -> { tx, ty, state }
      lastTick: Date.now(),
    });
  }
  return rooms.get(id);
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/health' || urlPath === '/rooms') {
    const roomCounts = {};
    for (const [rId, room] of rooms.entries()) {
      roomCounts[rId] = room.players.size;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, pvp: true, roomCounts }));
    return;
  }

  // Serve static game client if index.html exists in parent directory
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_ROOT, relPath);
  if (filePath.startsWith(PUBLIC_ROOT) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (urlPath === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, pvp: true }));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server });
let nextPlayerId = 1;

function sendSafe(ws, payload) {
  if (ws.readyState === 1 && ws.bufferedAmount < 65536) {
    ws.send(payload);
  }
}

function broadcast(room, msg, excludeId = null) {
  const payload = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (p.id !== excludeId) {
      sendSafe(p.ws, payload);
    }
  }
}

wss.on('connection', (ws) => {
  const id = `p${nextPlayerId++}`;
  let currentRoom = null;
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      currentRoom = getRoom(msg.room);
      const clientId = msg.clientId ? String(msg.clientId).slice(0, 64) : null;

      // Deduplicate: if this tab/clientId already exists in the room, remove the stale session immediately
      if (clientId) {
        for (const [oldId, oldP] of currentRoom.players.entries()) {
          if (oldP.clientId === clientId) {
            currentRoom.players.delete(oldId);
            broadcast(currentRoom, { type: 'player_leave', id: oldId }, id);
            try { oldP.ws.terminate(); } catch {}
          }
        }
      }

      const player = {
        id,
        clientId,
        name: String(msg.name || `Survivor ${id}`).slice(0, 16),
        className: String(msg.className || 'ranger').slice(0, 16),
        x: Number(msg.x) || 3072,
        y: Number(msg.y) || 3072,
        dir: msg.dir || 's',
        aimAngle: Number(msg.aimAngle) || 0,
        weaponId: msg.weaponId ? String(msg.weaponId).slice(0, 24) : null,
        moving: false,
        swinging: false,
        reloading: false,
        hp: 100,
        maxHp: 100,
        armor: 50,
        maxArmor: 50,
        alive: true,
        kills: 0,
        deaths: 0,
        respawnAt: 0,
        lastSeen: Date.now(),
        ws,
      };
      currentRoom.players.set(id, player);

      ws.send(
        JSON.stringify({
          type: 'welcome',
          id,
          seed: currentRoom.seed,
          day: currentRoom.day,
          time: currentRoom.time,
          players: [...currentRoom.players.values()].map(serializePlayer),
          deltas: [...currentRoom.worldDeltas.values()],
        })
      );

      broadcast(currentRoom, { type: 'player_join', player: serializePlayer(player) }, id);
      return;
    }

    if (!currentRoom) return;
    const p = currentRoom.players.get(id);
    if (!p) return;
    p.lastSeen = Date.now();

    if (msg.type === 'ping') {
      sendSafe(ws, JSON.stringify({ type: 'pong', t: msg.t }));
      return;
    }

    if (msg.type === 'move') {
      if (!p.alive) return;
      const nx = Number(msg.x);
      const ny = Number(msg.y);
      if (Number.isFinite(nx)) p.x = nx;
      if (Number.isFinite(ny)) p.y = ny;
      p.dir = msg.dir || p.dir;
      if (Number.isFinite(Number(msg.aimAngle))) p.aimAngle = Number(msg.aimAngle);
      if (msg.weaponId !== undefined) p.weaponId = msg.weaponId ? String(msg.weaponId).slice(0, 24) : null;
      if (msg.className) p.className = String(msg.className).slice(0, 16);
      p.moving = Boolean(msg.moving);
      p.swinging = Boolean(msg.swinging);
      p.reloading = Boolean(msg.reloading);

      broadcast(
        currentRoom,
        {
          type: 'p_move',
          id,
          x: p.x,
          y: p.y,
          dir: p.dir,
          aimAngle: p.aimAngle,
          weaponId: p.weaponId,
          className: p.className,
          moving: p.moving,
          swinging: p.swinging,
          reloading: p.reloading,
        },
        id
      );
    } else if (msg.type === 'shoot') {
      if (!p.alive) return;
      const weaponId = String(msg.weaponId || 'pistol').slice(0, 24);
      const sx = Number.isFinite(Number(msg.x)) ? Number(msg.x) : p.x;
      const sy = Number.isFinite(Number(msg.y)) ? Number(msg.y) : p.y - 9;
      const angle = Number.isFinite(Number(msg.angle)) ? Number(msg.angle) : p.aimAngle;
      const angles = Array.isArray(msg.angles) ? msg.angles.slice(0, 8).map(Number).filter(Number.isFinite) : null;
      p.aimAngle = angle;
      p.weaponId = weaponId;

      broadcast(
        currentRoom,
        {
          type: 'p_shoot',
          id,
          weaponId,
          x: sx,
          y: sy,
          angle,
          angles,
        },
        id
      );
    } else if (msg.type === 'p_hit') {
      if (!p.alive) return;
      const target = currentRoom.players.get(String(msg.targetId || ''));
      if (!target || !target.alive || target.id === p.id) return;

      const weaponId = String(msg.weaponId || 'pistol').slice(0, 24);
      const maxDmg = WEAPON_MAX_DMG[weaponId] || 25;
      const rawDmg = Math.max(1, Math.min(maxDmg, Math.round(Number(msg.dmg) || 10)));

      // Armor absorbs 50% of incoming damage
      let armorAbsorb = 0;
      if (target.armor > 0) {
        armorAbsorb = Math.min(target.armor, Math.ceil(rawDmg * 0.5));
        target.armor = Math.max(0, target.armor - armorAbsorb);
      }
      const hpDmg = Math.max(1, rawDmg - armorAbsorb);
      target.hp = Math.max(0, target.hp - hpDmg);

      broadcast(currentRoom, {
        type: 'player_damaged',
        id: target.id,
        attackerId: p.id,
        weaponId,
        dmg: rawDmg,
        hp: target.hp,
        armor: target.armor,
      });

      if (target.hp <= 0) {
        target.alive = false;
        target.deaths += 1;
        target.respawnAt = Date.now() + RESPAWN_DELAY_MS;
        p.kills += 1;

        broadcast(currentRoom, {
          type: 'player_killed',
          victimId: target.id,
          victimName: target.name,
          killerId: p.id,
          killerName: p.name,
          weaponId,
          respawnMs: RESPAWN_DELAY_MS,
          killerKills: p.kills,
          victimDeaths: target.deaths,
        });
      }
    } else if (msg.type === 'respawn') {
      if (p.alive) return;
      if (Date.now() < p.respawnAt - 300) return;

      p.alive = true;
      p.hp = p.maxHp;
      p.armor = p.maxArmor;
      if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
      if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);

      broadcast(currentRoom, {
        type: 'player_respawn',
        player: serializePlayer(p),
      });
    } else if (msg.type === 'obj_hit') {
      const key = `${msg.tx},${msg.ty}`;
      if (msg.state === 'stump' || msg.state === 'destroyed' || msg.state === 'picked') {
        currentRoom.worldDeltas.set(key, {
          tx: msg.tx,
          ty: msg.ty,
          state: msg.state,
        });
        if (currentRoom.worldDeltas.size > 5000) {
          const firstKey = currentRoom.worldDeltas.keys().next().value;
          currentRoom.worldDeltas.delete(firstKey);
        }
      }
      broadcast(
        currentRoom,
        { type: 'obj_hit', from: id, tx: msg.tx, ty: msg.ty, dmg: msg.dmg, state: msg.state },
        id
      );
    } else if (msg.type === 'loot_open') {
      const cid = String(msg.containerId || '').slice(0, 32);
      if (cid) {
        broadcast(currentRoom, { type: 'loot_open', from: id, containerId: cid }, id);
      }
    } else if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 80);
      if (text) {
        broadcast(currentRoom, { type: 'chat', id, name: p.name, text });
      }
    }
  });

  ws.on('close', () => {
    if (!currentRoom) return;
    currentRoom.players.delete(id);
    broadcast(currentRoom, { type: 'player_leave', id });
    if (currentRoom.players.size === 0) {
      setTimeout(() => {
        if (currentRoom.players.size === 0) rooms.delete(currentRoom.id);
      }, 600000);
    }
  });
});

function serializePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    className: p.className,
    x: p.x,
    y: p.y,
    dir: p.dir,
    aimAngle: p.aimAngle,
    weaponId: p.weaponId,
    moving: p.moving,
    swinging: p.swinging,
    reloading: p.reloading,
    hp: p.hp,
    maxHp: p.maxHp,
    armor: p.armor,
    maxArmor: p.maxArmor,
    alive: p.alive,
    kills: p.kills,
    deaths: p.deaths,
  };
}

// 1 Hz authoritative state reconciliation & shared day/night clock
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const dt = (now - room.lastTick) / 1000;
    room.lastTick = now;
    room.time += dt / DAY_LENGTH_SECONDS;
    if (room.time >= 1) {
      room.time -= 1;
      room.day += 1;
    }
    if (room.players.size === 0) continue;
    const payload = JSON.stringify({
      type: 'state',
      day: room.day,
      time: room.time,
      players: [...room.players.values()].map(serializePlayer),
    });
    for (const p of room.players.values()) {
      sendSafe(p.ws, payload);
    }
  }
}, 1000);

// Prune stale/disconnected players every 3s if no heartbeat/activity for 10s
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const [pid, p] of room.players.entries()) {
      if (now - p.lastSeen > 10000 || p.ws.readyState > 1) {
        room.players.delete(pid);
        broadcast(room, { type: 'player_leave', id: pid });
        try { p.ws.terminate(); } catch {}
      }
    }
  }
}, 3000);

server.listen(PORT, () => {
  console.log(`The Long Rain PvP multiplayer server listening on port ${PORT}`);
});
