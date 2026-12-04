const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8081;
const DAY_LENGTH_SECONDS = 480;

const rooms = new Map();

function getRoom(roomId) {
  const id = String(roomId || 'global').slice(0, 24) || 'global';
  if (!rooms.has(id)) {
    rooms.set(id, {
      id,
      seed: 4042026,
      day: 1,
      time: 0.28,
      players: new Map(),
      worldDeltas: new Map(), // "tx,ty" -> { tx, ty, state, type }
      lastTick: Date.now(),
    });
  }
  return rooms.get(id);
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server });
let nextPlayerId = 1;

function sendSafe(ws, payload) {
  if (ws.readyState === 1 && ws.bufferedAmount < 32768) {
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
        name: String(msg.name || `Traveler ${id}`).slice(0, 16),
        x: Number(msg.x) || 3072,
        y: Number(msg.y) || 3072,
        dir: msg.dir || 'down',
        moving: false,
        swinging: false,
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
      const nx = Number(msg.x);
      const ny = Number(msg.y);
      if (Number.isFinite(nx)) p.x = nx;
      if (Number.isFinite(ny)) p.y = ny;
      p.dir = msg.dir || p.dir;
      p.moving = Boolean(msg.moving);
      p.swinging = Boolean(msg.swinging);
      // Relay immediately for low-latency PvP / movement
      broadcast(
        currentRoom,
        {
          type: 'p_move',
          id,
          x: p.x,
          y: p.y,
          dir: p.dir,
          moving: p.moving,
          swinging: p.swinging,
        },
        id
      );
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
      // Keep room deltas for 10 minutes, or clean up if empty
      setTimeout(() => {
        if (currentRoom.players.size === 0) rooms.delete(currentRoom.id);
      }, 600000);
    }
  });
});

function serializePlayer(p) {
  return { id: p.id, name: p.name, x: p.x, y: p.y, dir: p.dir, moving: p.moving, swinging: p.swinging };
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
  console.log(`Mini Survival multiplayer server listening on port ${PORT}`);
});
