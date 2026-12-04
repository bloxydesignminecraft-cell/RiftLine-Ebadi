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
      const player = {
        id,
        name: String(msg.name || `Traveler ${id}`).slice(0, 16),
        x: Number(msg.x) || 3072,
        y: Number(msg.y) || 3072,
        dir: msg.dir || 'down',
        moving: false,
        swinging: false,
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

// Keepalive ping every 15s to detect dead sockets and prevent proxy idle drops
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`Mini Survival multiplayer server listening on port ${PORT}`);
});
