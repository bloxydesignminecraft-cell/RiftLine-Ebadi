const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

// Load shared server configuration
const CONFIG_PATH = path.resolve(__dirname, 'config.json');
const CONFIG = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

// Global safety net: log unexpected errors and keep the server alive
process.on('uncaughtException', (err) => {
  const msg = err && (err.code || err.message) ? `${err.code ? err.code + ': ' : ''}${err.message || ''}` : String(err);
  console.error(`[Server] Uncaught exception (kept alive): ${msg}`);
});

process.on('unhandledRejection', (reason) => {
  const msg =
    reason && (reason.code || reason.message)
      ? `${reason.code ? reason.code + ': ' : ''}${reason.message || ''}`
      : String(reason);
  console.error(`[Server] Unhandled rejection (kept alive): ${msg}`);
});

const PORT = Number(process.env.PORT) || 8081;
const PUBLIC_ROOT = path.resolve(__dirname, '..');
const MAPS_DIR = process.env.MAPS_DIR
  ? path.resolve(process.env.MAPS_DIR)
  : path.resolve(PUBLIC_ROOT, 'assets', 'maps');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const NAME_REGEX = /^[A-Za-z0-9_\-\u0600-\u06FF]{3,16}$/;

// Exact same collision sets as client js/world/custom_map.js (DO NOT EXPAND)
const SOLID_PLAYER_TYPES = new Set([
  'container',
  'stone_wall',
  'sandbags',
  'barricade',
  'barrier',
  'bunker',
  'factory_wood',
  'factory_brick',
  'watchtower',
  'car',
  'truck',
  'tent',
  'tank',
  'generator',
  'crate_wall',
  'tree',
]);

const BULLET_BLOCK_TYPES = new Set([
  'container',
  'stone_wall',
  'sandbags',
  'barricade',
  'barrier',
  'bunker',
  'factory_wood',
  'factory_brick',
  'watchtower',
  'car',
  'truck',
  'tank',
  'generator',
  'crate_wall',
  'tree',
]);

const MAP_FILES = {
  map1: 'map1/map_data.json',
  map2: 'map2/map2_dark_data.json',
  map3: 'map3/map4_industrial_data.json',
};

const MASTER_DROP_TABLE = Array.isArray(CONFIG.loot.dropTable)
  ? CONFIG.loot.dropTable
  : [
      { id: 'ammo_pack', kind: 'item', power: 10, w: 95 },
      { id: 'bandage', kind: 'item', power: 15, w: 80 },
      { id: 'armor_plate', kind: 'item', power: 20, w: 72 },
      { id: 'pistol', kind: 'weapon', power: 22, w: 62 },
      { id: 'knife', kind: 'weapon', power: 25, w: 56 },
      { id: 'medkit', kind: 'item', power: 32, w: 50 },
      { id: 'antiseptic', kind: 'item', power: 35, w: 46 },
      { id: 'bow', kind: 'weapon', power: 38, w: 43 },
      { id: 'axe', kind: 'weapon', power: 42, w: 40 },
      { id: 'revolver', kind: 'weapon', power: 46, w: 38 },
      { id: 'smg', kind: 'weapon', power: 52, w: 36 },
      { id: 'shotgun', kind: 'weapon', power: 55, w: 34 },
      { id: 'combat_helmet', kind: 'item', power: 58, w: 32 },
      { id: 'gas_mask', kind: 'item', power: 60, w: 30 },
      { id: 'night_vision', kind: 'item', power: 62, w: 29 },
      { id: 'double_barrel', kind: 'weapon', power: 65, w: 28 },
      { id: 'ammo_belt', kind: 'item', power: 70, w: 27 },
      { id: 'stimpak', kind: 'item', power: 72, w: 26 },
      { id: 'crossbow', kind: 'weapon', power: 75, w: 25 },
      { id: 'grenade', kind: 'weapon', power: 78, w: 24 },
      { id: 'ak_rifle', kind: 'weapon', power: 82, w: 23 },
      { id: 'backpack', kind: 'item', power: 85, w: 21 },
      { id: 'assault_rifle', kind: 'weapon', power: 88, w: 20 },
      { id: 'trauma_pouch', kind: 'item', power: 90, w: 18 },
      { id: 'hunting_rifle', kind: 'weapon', power: 92, w: 17 },
      { id: 'kevlar_vest', kind: 'item', power: 96, w: 15 },
      { id: 'sniper', kind: 'weapon', power: 100, w: 13 },
    ];

const WEAPON_DROP_TABLE = MASTER_DROP_TABLE.filter((e) => e.kind === 'weapon');
const ITEM_DROP_TABLE = MASTER_DROP_TABLE.filter((e) => e.kind === 'item');

function weightedPick(entries, excludeId = null) {
  const pool = excludeId ? entries.filter((e) => e.id !== excludeId) : entries;
  const list = pool.length > 0 ? pool : entries;
  const total = list.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of list) {
    r -= e.w;
    if (r <= 0) return e.id;
  }
  return list[0].id;
}

function baseAmmoGrantForWeapon(wid) {
  if (wid === 'sniper' || wid === 'hunting_rifle') return 8;
  if (wid === 'shotgun' || wid === 'double_barrel') return 10;
  if (wid === 'bow' || wid === 'crossbow') return 10;
  if (wid === 'revolver') return 12;
  return 30;
}

function grantAmmoToOwnedGuns(p, mult = 1) {
  const packMult = (p.backpackLevel || 0) > 0 ? CONFIG.loot.backpackPickupBonusMult || 1.5 : 1.0;
  for (const wid of p.ownedWeapons) {
    if (p.ammo[wid]) {
      const add = Math.round(baseAmmoGrantForWeapon(wid) * mult * packMult);
      p.ammo[wid].reserve += add;
    }
  }
}

function sanitizeName(raw, fallbackId) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9_\-\u0600-\u06FF]/g, '')
    .slice(0, 16);
  if (NAME_REGEX.test(cleaned)) return cleaned;
  return `Survivor_${fallbackId}`.slice(0, 16);
}

// =============================================================================
// MAP COLLISION & SPAWN LOADER (exact match to client CustomMapManager)
// =============================================================================
const loadedMaps = new Map();

function loadMapData(mapId) {
  if (loadedMaps.has(mapId)) return loadedMaps.get(mapId);
  const rel = MAP_FILES[mapId] || MAP_FILES.map1;
  const fullPath = path.resolve(MAPS_DIR, rel);
  let data = null;
  try {
    const rawJson = fs.readFileSync(fullPath, 'utf8');
    data = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Failed to load map "${mapId}" from ${fullPath}: ${err.message}`);
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.objects)) {
    throw new Error(`Invalid map JSON structure for "${mapId}" at ${fullPath}`);
  }

  const tileSize = data.tile_size || 16;
  const widthPx = data.width_px || (data.width_tiles || 48) * tileSize;
  const heightPx = data.height_px || (data.height_tiles || 32) * tileSize;
  // Fixed outer border: 2 tiles (32px) default so players/bullets/zombies never enter outer wall
  const borderPx = ((data.walls && data.walls.border_tiles) || 2) * tileSize;

  const solidColliders = [];
  const bulletColliders = [];
  const initialContainers = [];
  const initialMedkits = [];

  let cid = 0;
  for (const raw of data.objects || []) {
    const col = raw.collider || { x: raw.x, y: raw.y, w: raw.w || 16, h: raw.h || 16 };
    const t = String(raw.type || '');
    if (SOLID_PLAYER_TYPES.has(t)) {
      solidColliders.push({ x: col.x, y: col.y, w: col.w, h: col.h, type: t });
    }
    if (BULLET_BLOCK_TYPES.has(t)) {
      bulletColliders.push({ x: col.x, y: col.y, w: col.w, h: col.h, type: t });
    }
    const cx = raw.x + (raw.w || 16) / 2;
    const cy = raw.y + (raw.h || 16) / 2;
    if (t === 'chest' || t === 'weapons_case') {
      initialContainers.push({
        id: `loot_${cid++}`,
        kind: t,
        x: raw.x,
        y: raw.y,
        cx,
        cy,
        w: raw.w || 32,
        h: raw.h || 32,
        maxHp: 25,
      });
    } else if (t === 'crate' || t === 'wood_crate') {
      initialContainers.push({
        id: `loot_${cid++}`,
        kind: 'crate',
        x: raw.x,
        y: raw.y,
        cx,
        cy,
        w: raw.w || 32,
        h: raw.h || 32,
        maxHp: 30,
      });
    } else if (t === 'medkit') {
      initialMedkits.push({ x: cx, y: cy });
    }
  }

  const mapObj = {
    id: mapId,
    tileSize,
    widthPx,
    heightPx,
    borderPx,
    solidColliders,
    bulletColliders,
    spawnZones: Array.isArray(data.spawn_zones) ? data.spawn_zones : [],
    initialContainers,
    initialMedkits,
    zombieSpawns: [],
    isSolidAt(x, y, w, h) {
      if (x < borderPx || y < borderPx || x + w > widthPx - borderPx || y + h > heightPx - borderPx) {
        return true;
      }
      for (const c of solidColliders) {
        if (x < c.x + c.w && x + w > c.x && y < c.y + c.h && y + h > c.y) {
          return true;
        }
      }
      return false;
    },
    isBulletBlocked(x, y) {
      if (x < borderPx || y < borderPx || x > widthPx - borderPx || y > heightPx - borderPx) {
        return true;
      }
      for (const c of bulletColliders) {
        if (x >= c.x && x <= c.x + c.w && y >= c.y - 10 && y <= c.y + c.h) {
          return true;
        }
      }
      return false;
    },
  };

  // Precompute valid non-solid zombie spawn points for map3 (edges + roads)
  if (mapId === 'map3') {
    const pts = [];
    const step = 32;
    for (let x = borderPx + 20; x <= widthPx - borderPx - 20; x += step) {
      for (const y of [borderPx + 22, heightPx - borderPx - 22, Math.floor(heightPx / 2)]) {
        if (!mapObj.isSolidAt(x - 10, y - 10, 20, 20)) pts.push({ x, y });
      }
    }
    for (let y = borderPx + 48; y <= heightPx - borderPx - 48; y += step) {
      for (const x of [borderPx + 22, widthPx - borderPx - 22, Math.floor(widthPx / 2)]) {
        if (!mapObj.isSolidAt(x - 10, y - 10, 20, 20)) pts.push({ x, y });
      }
    }
    mapObj.zombieSpawns = pts;
  }

  loadedMaps.set(mapId, mapObj);
  return mapObj;
}

// Preload and verify all 3 maps on startup — fail fast with clear message if missing
try {
  for (const mId of Object.keys(MAP_FILES)) {
    loadMapData(mId);
  }
} catch (err) {
  console.error(`[FATAL] نقشه‌ها پیدا نشد؛ MAPS_DIR رو بررسی کنید (MAPS_DIR=${MAPS_DIR})`);
  console.error(`[FATAL] ${err.message}`);
  process.exit(1);
}

// =============================================================================
// ROOM MANAGEMENT
// =============================================================================
const rooms = new Map();

function createInitialAmmo() {
  const ammo = {};
  for (const [wid, def] of Object.entries(CONFIG.weapons)) {
    if (def.magSize) {
      ammo[wid] = { mag: def.magSize, reserve: def.startReserve };
    }
  }
  return ammo;
}

function initRoomLoot(room) {
  room.containers = room.map.initialContainers.map((c) => ({
    ...c,
    hp: c.maxHp,
    opened: false,
    respawnAt: 0,
  }));
  room.drops = [];
  for (const mk of room.map.initialMedkits) {
    if (room.drops.length >= CONFIG.loot.maxWorldDrops) break;
    spawnRoomDrop(room, mk.x, mk.y, 'medkit', 1, false);
  }
  room.nextRandomLootAt = Date.now() + CONFIG.loot.randomLootIntervalSec * 1000;
}

function getRoom(roomId) {
  const id = String(roomId || 'map1').slice(0, 24) || 'map1';
  if (!rooms.has(id)) {
    const mapId = MAP_FILES[id] ? id : 'map1';
    const map = loadMapData(mapId);
    const mode = id === 'map3' ? 'coop_zombies' : 'ffa';
    const room = {
      id,
      mapId,
      mode,
      map,
      seed: 4042026,
      day: 1,
      time: mapId === 'map3' ? 0.86 : 0.36,
      players: new Map(),
      worldDeltas: new Map(),
      containers: [],
      drops: [],
      nextDropId: 1,
      nextRandomLootAt: 0,
      lastTick: Date.now(),

      // FFA round state
      round: {
        phase: 'waiting', // 'waiting' | 'active' | 'ended'
        number: 1,
        startedAt: 0,
        endsAt: 0,
        resetAt: 0,
        winnerName: '',
        reason: '',
      },

      // Map 3 Zombie Co-op state
      coop: {
        phase: 'waiting', // 'waiting' | 'break' | 'active' | 'gameover'
        wave: 0,
        phaseEndsAt: 0,
        zombiesToSpawn: [],
        zombies: new Map(),
        projectiles: [],
        nextZombieId: 1,
        nextProjId: 1,
        spawnTimer: 0,
        lastBroadcastAt: 0,
        totalWaveZombies: 0,
        killedThisWave: 0,
      },
    };
    initRoomLoot(room);
    rooms.set(id, room);
  }
  return rooms.get(id);
}

// =============================================================================
// SPAWN & LOOT HELPERS
// =============================================================================
function findBestSpawn(room, avoidPlayerId = null) {
  const map = room.map;
  let zones = map.spawnZones;
  if (!zones || zones.length === 0) {
    const hw = Math.floor(map.widthPx / 2);
    const hh = Math.floor(map.heightPx / 2);
    const pad = map.borderPx + 20;
    zones = [
      { x: pad, y: pad, w: hw - pad - 24, h: hh - pad - 24 },
      { x: hw + 24, y: pad, w: hw - pad - 24, h: hh - pad - 24 },
      { x: pad, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },
      { x: hw + 24, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },
    ];
  }

  // Collect threat positions (other players in FFA, or zombies in map3)
  const threats = [];
  if (room.mode === 'ffa') {
    for (const p of room.players.values()) {
      if (p.id !== avoidPlayerId && p.alive) threats.push({ x: p.x, y: p.y });
    }
  } else {
    for (const z of room.coop.zombies.values()) {
      threats.push({ x: z.x, y: z.y });
    }
  }

  let best = null;
  let bestScore = -Infinity;

  for (let i = 0; i < 28; i++) {
    const z = zones[Math.floor(Math.random() * zones.length)];
    const rx = Math.round(z.x + 12 + Math.random() * Math.max(8, (z.w || 64) - 24));
    const ry = Math.round(z.y + 12 + Math.random() * Math.max(8, (z.h || 64) - 24));
    if (map.isSolidAt(rx - 5, ry - 6, 10, 6)) continue;

    let minDist = 9999;
    for (const th of threats) {
      const d = Math.hypot(rx - th.x, ry - th.y);
      if (d < minDist) minDist = d;
    }
    const score = minDist + Math.random() * 20;
    if (score > bestScore) {
      bestScore = score;
      best = { x: rx, y: ry };
    }
    if (minDist >= 170) return { x: rx, y: ry };
  }

  if (best) return best;
  const fallback = zones[0];
  return {
    x: Math.round(fallback.x + (fallback.w || 32) / 2),
    y: Math.round(fallback.y + (fallback.h || 32) / 2),
  };
}

function findSafeDropPos(map, originX, originY, pop = true) {
  if (!pop && !map.isSolidAt(originX - 6, originY - 6, 12, 12)) {
    return { x: Math.round(originX), y: Math.round(originY) };
  }
  for (let attempt = 0; attempt < 16; attempt++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = pop ? 14 + Math.random() * 18 : Math.random() * 12;
    const tx = Math.round(Math.max(map.borderPx + 10, Math.min(map.widthPx - map.borderPx - 10, originX + Math.cos(ang) * dist)));
    const ty = Math.round(Math.max(map.borderPx + 10, Math.min(map.heightPx - map.borderPx - 10, originY + Math.sin(ang) * dist)));
    if (!map.isSolidAt(tx - 6, ty - 6, 12, 12)) {
      return { x: tx, y: ty };
    }
  }
  return {
    x: Math.round(Math.max(map.borderPx + 10, Math.min(map.widthPx - map.borderPx - 10, originX))),
    y: Math.round(Math.max(map.borderPx + 10, Math.min(map.heightPx - map.borderPx - 10, originY))),
  };
}

function spawnRoomDrop(room, originX, originY, itemId, count = 1, pop = true) {
  const pos = findSafeDropPos(room.map, originX, originY, pop);
  const drop = {
    id: `d_${room.nextDropId++}`,
    x: pos.x,
    y: pos.y,
    originX: Math.round(originX),
    originY: Math.round(originY),
    itemId,
    count,
    pop,
    createdAt: Date.now(),
  };
  room.drops.push(drop);
  const cap = CONFIG.loot.maxWorldDrops + 4;
  while (room.drops.length > cap) {
    const removed = room.drops.shift();
    broadcast(room, { type: 'loot_removed', dropId: removed.id });
  }
  return drop;
}

function openRoomContainer(room, c, openerId = null) {
  if (!c || c.opened) return;
  c.opened = true;
  const minS = CONFIG.loot.chestRespawnMinSec || 60;
  const maxS = CONFIG.loot.chestRespawnMaxSec || 90;
  c.respawnAt = Date.now() + (minS + Math.random() * Math.max(1, maxS - minS)) * 1000;

  const newDrops = [];
  if (c.kind === 'weapons_case') {
    const wid = weightedPick(WEAPON_DROP_TABLE);
    const iid = weightedPick(ITEM_DROP_TABLE);
    newDrops.push(spawnRoomDrop(room, c.cx, c.cy, wid, wid === 'grenade' ? 2 : 1, true));
    newDrops.push(spawnRoomDrop(room, c.cx, c.cy, iid, 1, true));
  } else if (c.kind === 'chest') {
    const first = weightedPick(MASTER_DROP_TABLE);
    newDrops.push(spawnRoomDrop(room, c.cx, c.cy, first, first === 'grenade' ? 2 : 1, true));
    if (Math.random() < 0.75) {
      const second = weightedPick(MASTER_DROP_TABLE, first);
      newDrops.push(spawnRoomDrop(room, c.cx, c.cy, second, second === 'grenade' ? 2 : 1, true));
    }
  } else {
    const item = weightedPick(MASTER_DROP_TABLE);
    newDrops.push(spawnRoomDrop(room, c.cx, c.cy, item, item === 'grenade' ? 2 : 1, true));
  }

  broadcast(room, {
    type: 'loot_opened',
    from: openerId,
    containerId: c.id,
    kind: c.kind,
    drops: newDrops,
  });
}

function spawnRandomGroundLoot(room, count = 1) {
  const map = room.map;
  const pad = map.borderPx + 20;
  for (let n = 0; n < count; n++) {
    if (room.drops.length >= CONFIG.loot.maxWorldDrops) break;
    for (let attempt = 0; attempt < 24; attempt++) {
      const rx = pad + Math.random() * (map.widthPx - pad * 2);
      const ry = pad + Math.random() * (map.heightPx - pad * 2);
      if (!map.isSolidAt(rx - 6, ry - 6, 12, 12)) {
        const itemId = weightedPick(MASTER_DROP_TABLE);
        const drop = spawnRoomDrop(room, rx, ry, itemId, itemId === 'grenade' ? 2 : 1, false);
        broadcast(room, { type: 'loot_spawned', drop });
        break;
      }
    }
  }
}

// =============================================================================
// SERIALIZATION & NETWORK HELPERS
// =============================================================================
function serializePlayer(p, now = Date.now()) {
  return {
    id: p.id,
    name: p.name,
    className: p.className,
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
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
    downed: Boolean(p.downed),
    reviveProgress: p.downed ? Math.round((p.reviveProgress || 0) * 100) / 100 : 0,
    shieldMs: Math.max(0, (p.shieldUntil || 0) - now),
    kills: p.kills,
    deaths: p.deaths,
    score: p.score,
    streak: p.streak,
    zombieKills: p.zombieKills,
    damageDealt: Math.round(p.damageDealt),
    pingMs: p.pingMs || 0,
  };
}

function getScoreboard(room) {
  return [...room.players.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score,
      streak: p.streak,
      zombieKills: p.zombieKills,
      damageDealt: Math.round(p.damageDealt),
      pingMs: p.pingMs || 0,
      alive: p.alive,
      downed: Boolean(p.downed),
    }))
    .sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
}

function serializeRound(room, now = Date.now()) {
  return {
    mode: room.mode,
    phase: room.round.phase,
    number: room.round.number,
    remainingMs: room.round.phase === 'active' && room.round.endsAt > 0
      ? Math.max(0, room.round.endsAt - now)
      : room.round.phase === 'ended' && room.round.resetAt > 0
      ? Math.max(0, room.round.resetAt - now)
      : 0,
    killLimit: CONFIG.ffa.killLimit,
    roundDurationSec: CONFIG.ffa.roundDurationSec,
    minPlayers: CONFIG.ffa.minPlayersToStart,
    winnerName: room.round.winnerName,
    reason: room.round.reason,
  };
}

function serializeWave(room, now = Date.now()) {
  const c = room.coop;
  const remaining = c.zombies.size + c.zombiesToSpawn.length;
  let boss = null;
  for (const z of c.zombies.values()) {
    if (z.type === 'boss') {
      boss = { id: z.id, name: 'Rain Warden', hp: z.hp, maxHp: z.maxHp };
      break;
    }
  }
  return {
    phase: c.phase,
    wave: c.wave,
    remaining,
    total: c.totalWaveZombies,
    breakMs: c.phase === 'break' || c.phase === 'gameover' ? Math.max(0, c.phaseEndsAt - now) : 0,
    boss,
  };
}

function sendSafe(ws, payload) {
  if (!ws || ws.readyState !== 1) return false;
  if (ws.bufferedAmount >= 65536) return false;
  try {
    ws.send(payload);
    return true;
  } catch (err) {
    console.warn(`[WS] Send failed: ${err?.code || err?.message || err}`);
    return false;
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

// =============================================================================
// GLOBAL CROSS-MAP CHAT CHANNEL (Shared across map1, map2, map3)
// =============================================================================
const CHAT_MAX_LENGTH = (CONFIG.chat && Number(CONFIG.chat.maxMessageLength)) || 200;
const CHAT_RATE_LIMIT_MS = (CONFIG.chat && Number(CONFIG.chat.rateLimitMs)) || 1000;
const CHAT_HISTORY_LIMIT = (CONFIG.chat && Number(CONFIG.chat.historyLimit)) || 50;

const CHAT_MAP_LABELS = {
  map1: 'Outpost Alpha',
  map2: 'Dark Zone',
  map3: 'Industrial',
};

const CHAT_NAME_PALETTE = [
  '#ff7b72',
  '#ffa657',
  '#f2c14e',
  '#7ee787',
  '#56d364',
  '#4fd2ff',
  '#79c0ff',
  '#a5d6ff',
  '#d2a8ff',
  '#ff9bce',
  '#5eead4',
  '#fbbf24',
  '#c084fc',
  '#38bdf8',
];

const globalChatHistory = [];
let nextChatMsgId = 1;
const chatRateLimitByKey = new Map();
const recentClients = new Map();

function getPlayerChatColor(seedKey) {
  const str = String(seedKey || 'survivor');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return CHAT_NAME_PALETTE[(hash >>> 0) % CHAT_NAME_PALETTE.length];
}

function sanitizeChatText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

function broadcastGlobal(msg) {
  const payload = JSON.stringify(msg);
  const sentSockets = new Set();
  for (const room of rooms.values()) {
    for (const p of room.players.values()) {
      if (p.ws && !sentSockets.has(p.ws)) {
        sentSockets.add(p.ws);
        sendSafe(p.ws, payload);
      }
    }
  }
}

function pushGlobalChatMessage(entry) {
  const message = {
    ...entry,
    id: `m${nextChatMsgId++}`,
    ts: Date.now(),
  };
  globalChatHistory.push(message);
  while (globalChatHistory.length > CHAT_HISTORY_LIMIT) {
    globalChatHistory.shift();
  }
  broadcastGlobal({ type: 'chat_msg', message });
  return message;
}

function emitSystemChat(text, subtype = 'info', meta = {}) {
  return pushGlobalChatMessage({
    kind: 'system',
    subtype,
    text,
    ...meta,
  });
}

function syncLocalPlayerInventory(p, now = Date.now()) {
  sendSafe(
    p.ws,
    JSON.stringify({
      type: 'player_sync',
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      armor: p.armor,
      maxArmor: p.maxArmor,
      hasHelmet: Boolean(p.hasHelmet),
      hasKevlar: Boolean(p.hasKevlar),
      hasAmmoBelt: Boolean(p.hasAmmoBelt),
      backpackLevel: p.backpackLevel || 0,
      stimMs: Math.max(0, (p.stimUntil || 0) - now),
      gasMaskMs: Math.max(0, (p.gasMaskUntil || 0) - now),
      nightVisionMs: Math.max(0, (p.nightVisionUntil || 0) - now),
      regenMs: Math.max(0, (p.regenUntil || 0) - now),
      traumaMs: Math.max(0, (p.traumaUntil || 0) - now),
      weapons: [...p.ownedWeapons],
      grenades: p.grenades,
      ammo: p.ammo,
      score: p.score,
      kills: p.kills,
      deaths: p.deaths,
      streak: p.streak,
      zombieKills: p.zombieKills,
    })
  );
}

// =============================================================================
// COMBAT & DAMAGE HELPERS
// =============================================================================
function resetPlayerForSpawn(p, sp, now) {
  p.x = sp.x;
  p.y = sp.y;
  p.lastX = sp.x;
  p.lastY = sp.y;
  p.alive = true;
  p.downed = false;
  p.reviveProgress = 0;
  p.reviverId = null;
  p.maxHp = 100;
  p.maxArmor = 50;
  p.hp = p.maxHp;
  p.armor = p.maxArmor;
  p.hasHelmet = false;
  p.hasKevlar = false;
  p.hasAmmoBelt = false;
  p.backpackLevel = 0;
  p.stimUntil = 0;
  p.gasMaskUntil = 0;
  p.nightVisionUntil = 0;
  p.regenUntil = 0;
  p.regenRate = CONFIG.loot.antisepticRegenPerSec || 3;
  p.traumaUntil = 0;
  p.respawnAt = 0;
  p.shieldUntil = now + CONFIG.spawnShieldMs;
  p.ownedWeapons = new Set(['pistol']);
  p.grenades = 0;
  p.ammo = createInitialAmmo();
  p.weaponId = 'pistol';
  p.recentGrenades = [];
}

function applyDamageToPlayer(room, target, rawDmg, weaponId, attacker, sourceX, sourceY) {
  const now = Date.now();
  if (!target.alive || target.downed) return;
  if (now < (target.shieldUntil || 0)) return;

  let effDmg = rawDmg;
  if (target.hasHelmet) {
    effDmg *= 1 - (CONFIG.loot.helmetDamageReduction || 0.15);
  }
  if (now < (target.traumaUntil || 0)) {
    effDmg *= 1 - (CONFIG.loot.traumaResistReduction || 0.25);
  }
  if (now < (target.gasMaskUntil || 0)) {
    if (weaponId === 'spitter_acid') {
      effDmg *= 1 - (CONFIG.loot.gasMaskAcidReduction || 0.75);
    } else if (weaponId === 'grenade') {
      effDmg *= 1 - (CONFIG.loot.gasMaskBlastReduction || 0.45);
    }
  }
  effDmg = Math.max(1, Math.round(effDmg));

  let armorAbsorb = 0;
  if (target.armor > 0) {
    const absorbRatio = target.hasKevlar ? CONFIG.loot.kevlarAbsorbRatio || 0.70 : 0.50;
    armorAbsorb = Math.min(target.armor, Math.ceil(effDmg * absorbRatio));
    target.armor = Math.max(0, target.armor - armorAbsorb);
  }
  const hpDmg = Math.max(1, effDmg - armorAbsorb);
  target.hp = Math.max(0, target.hp - hpDmg);

  if (attacker && attacker.id && attacker.id !== target.id && room.players.has(attacker.id)) {
    attacker.damageDealt += effDmg;
  }

  broadcast(room, {
    type: 'player_damaged',
    id: target.id,
    attackerId: attacker ? attacker.id : null,
    attackerX: sourceX,
    attackerY: sourceY,
    weaponId,
    dmg: effDmg,
    armorHit: armorAbsorb > 0,
    hp: Math.round(target.hp),
    maxHp: target.maxHp,
    armor: target.armor,
    maxArmor: target.maxArmor,
  });

  if (target.hp <= 0) {
    handlePlayerDeath(room, target, weaponId, attacker);
  }
}

function handlePlayerDeath(room, target, weaponId, attacker) {
  const now = Date.now();

  // In Map 3 Co-op: if another alive (non-downed) teammate exists, enter DOWNED state for revive!
  if (room.mode === 'coop_zombies') {
    const aliveOthers = [...room.players.values()].filter((o) => o.id !== target.id && o.alive && !o.downed);
    if (aliveOthers.length > 0 && !target.downed) {
      target.downed = true;
      target.hp = 0;
      target.downedAt = now;
      target.reviveProgress = 0;
      target.reviverId = null;
      target.respawnAt = now + CONFIG.zombies.coopRespawnSec * 1000;
      broadcast(room, {
        type: 'player_downed',
        id: target.id,
        name: target.name,
        byName: attacker ? attacker.name : 'Infected',
        bleedoutMs: CONFIG.zombies.coopRespawnSec * 1000,
      });
      return;
    }
  }

  target.alive = false;
  target.downed = false;
  target.hp = 0;
  target.deaths += 1;
  target.streak = 0;
  if (CONFIG.scoring.deathPenalty > 0) {
    target.score = Math.max(0, target.score - CONFIG.scoring.deathPenalty);
  }
  const respawnDelay = room.mode === 'coop_zombies'
    ? CONFIG.zombies.coopRespawnSec * 1000
    : CONFIG.respawnDelayMs;
  target.respawnAt = now + respawnDelay;

  let killerId = attacker ? attacker.id : null;
  let killerName = attacker ? attacker.name : 'Environment';
  let streakBonus = 0;
  let killerStreak = 0;
  let killerKills = 0;
  let killerScore = 0;

  if (attacker && attacker.id && attacker.id !== target.id && room.players.has(attacker.id)) {
    attacker.kills += 1;
    attacker.streak += 1;
    if (attacker.streak > attacker.bestStreak) attacker.bestStreak = attacker.streak;
    let pts = CONFIG.scoring.killPoints;
    if (weaponId === 'grenade') pts += CONFIG.scoring.grenadeBonus;
    streakBonus = Number(CONFIG.scoring.streakBonuses[String(attacker.streak)] || 0);
    pts += streakBonus;
    attacker.score += pts;
    killerStreak = attacker.streak;
    killerKills = attacker.kills;
    killerScore = attacker.score;
  }

  broadcast(room, {
    type: 'player_killed',
    victimId: target.id,
    victimName: target.name,
    killerId,
    killerName,
    weaponId,
    respawnMs: respawnDelay,
    killerKills,
    killerScore,
    killerStreak,
    streakBonus,
    victimDeaths: target.deaths,
  });

  // Check FFA kill limit
  if (
    room.mode === 'ffa' &&
    room.round.phase === 'active' &&
    CONFIG.ffa.killLimit > 0 &&
    attacker &&
    attacker.kills >= CONFIG.ffa.killLimit
  ) {
    endFfaRound(room, attacker.name, 'kill_limit');
  }

  // Check Map 3 Game Over
  if (room.mode === 'coop_zombies') {
    checkCoopGameOver(room);
  }
}

function respawnPlayerAuthoritative(room, p) {
  const now = Date.now();
  const sp = findBestSpawn(room, p.id);
  resetPlayerForSpawn(p, sp, now);
  broadcast(room, {
    type: 'player_respawn',
    player: serializePlayer(p, now),
  });
  syncLocalPlayerInventory(p);
}

// =============================================================================
// FFA ROUND ENGINE
// =============================================================================
function startFfaRound(room) {
  const now = Date.now();
  room.round.phase = 'active';
  room.round.startedAt = now;
  room.round.endsAt = CONFIG.ffa.roundDurationSec > 0 ? now + CONFIG.ffa.roundDurationSec * 1000 : 0;
  room.round.winnerName = '';
  room.round.reason = '';

  initRoomLoot(room);
  for (const p of room.players.values()) {
    p.kills = 0;
    p.deaths = 0;
    p.score = 0;
    p.streak = 0;
    p.damageDealt = 0;
    const sp = findBestSpawn(room, p.id);
    resetPlayerForSpawn(p, sp, now);
  }

  broadcast(room, {
    type: 'round_start',
    round: serializeRound(room, now),
    players: [...room.players.values()].map((p) => serializePlayer(p, now)),
    containers: room.containers.map((c) => ({ id: c.id, opened: c.opened })),
    drops: room.drops,
  });
  for (const p of room.players.values()) {
    syncLocalPlayerInventory(p);
  }
}

function endFfaRound(room, winnerName = '', reason = 'time') {
  const now = Date.now();
  const board = getScoreboard(room);
  room.round.phase = 'ended';
  room.round.winnerName = winnerName || (board[0] ? board[0].name : 'No Winner');
  room.round.reason = reason;
  room.round.resetAt = now + CONFIG.ffa.roundEndDelaySec * 1000;

  broadcast(room, {
    type: 'round_end',
    round: serializeRound(room, now),
    scoreboard: board,
    top3: board.slice(0, 3),
  });
}

function tickFfaRoom(room, now) {
  const count = room.players.size;
  if (room.round.phase === 'waiting') {
    if (count >= CONFIG.ffa.minPlayersToStart) {
      startFfaRound(room);
    }
  } else if (room.round.phase === 'active') {
    if (count < CONFIG.ffa.minPlayersToStart) {
      room.round.phase = 'waiting';
      room.round.endsAt = 0;
    } else if (room.round.endsAt > 0 && now >= room.round.endsAt) {
      endFfaRound(room, '', 'time');
    }
  } else if (room.round.phase === 'ended') {
    if (now >= room.round.resetAt) {
      room.round.number += 1;
      if (count >= CONFIG.ffa.minPlayersToStart) {
        startFfaRound(room);
      } else {
        room.round.phase = 'waiting';
      }
    }
  }
}

// =============================================================================
// MAP 3 CO-OP ZOMBIE ENGINE
// =============================================================================
function buildWaveQueue(wave, playerCount) {
  const cfg = CONFIG.zombies;
  const total = Math.max(
    4,
    Math.round((cfg.waveBaseCount + wave * cfg.wavePerWave) * (1 + Math.max(0, playerCount - 1) * cfg.wavePlayerScale))
  );
  const queue = [];
  for (let i = 0; i < total; i++) {
    const r = Math.random();
    if (wave >= 4 && r < 0.12) queue.push('stalker');
    else if (wave >= 3 && r < 0.25) queue.push('spitter');
    else if (wave >= 2 && r < 0.42) queue.push('brute');
    else if (wave >= 2 && r < 0.68) queue.push('runner');
    else if (wave === 1 && r < 0.25) queue.push('runner');
    else queue.push('walker');
  }
  if (cfg.bossEveryWaves > 0 && wave % cfg.bossEveryWaves === 0) {
    queue.push('boss');
  }
  return queue;
}

function startCoopWaveBreak(room, nextWave) {
  const now = Date.now();
  const c = room.coop;
  c.phase = 'break';
  c.wave = nextWave;
  c.phaseEndsAt = now + CONFIG.zombies.waveBreakSec * 1000;
  c.zombiesToSpawn = [];
  c.projectiles = [];

  // Respawn any dead/downed players at the start of wave break!
  for (const p of room.players.values()) {
    if (!p.alive || p.downed) {
      respawnPlayerAuthoritative(room, p);
    }
  }

  // Spawn fresh ground loot during break
  spawnRandomGroundLoot(room, 3);

  broadcast(room, {
    type: 'wave_state',
    wave: serializeWave(room, now),
  });
}

function startCoopWaveActive(room) {
  const now = Date.now();
  const c = room.coop;
  c.phase = 'active';
  c.zombiesToSpawn = buildWaveQueue(c.wave, room.players.size);
  c.totalWaveZombies = c.zombiesToSpawn.length;
  c.killedThisWave = 0;
  c.spawnTimer = 0.2;

  broadcast(room, {
    type: 'wave_state',
    wave: serializeWave(room, now),
  });
}

function checkCoopGameOver(room) {
  const c = room.coop;
  if (c.phase === 'gameover' || room.players.size === 0) return;
  const anyStanding = [...room.players.values()].some((p) => p.alive && !p.downed);
  if (!anyStanding) {
    const now = Date.now();
    c.phase = 'gameover';
    c.phaseEndsAt = now + CONFIG.zombies.gameOverResetSec * 1000;
    c.zombiesToSpawn = [];
    broadcast(room, {
      type: 'coop_gameover',
      wave: c.wave,
      resetMs: CONFIG.zombies.gameOverResetSec * 1000,
      scoreboard: getScoreboard(room),
    });
  }
}

function spawnZombie(room, zType) {
  const map = room.map;
  const def = CONFIG.zombies.types[zType] || CONFIG.zombies.types.walker;
  const waveScale = 1 + Math.max(0, room.coop.wave - 1) * 0.1;
  const speedScale = 1 + Math.min(0.45, Math.max(0, room.coop.wave - 1) * 0.03);

  // Pick a valid spawn point >= 200px from all alive players if possible
  const candidates = map.zombieSpawns;
  let chosen = null;
  let bestDist = -1;
  for (let i = 0; i < 18 && candidates.length > 0; i++) {
    const pt = candidates[Math.floor(Math.random() * candidates.length)];
    let minD = 9999;
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d < minD) minD = d;
    }
    if (minD >= 200) {
      chosen = pt;
      break;
    }
    if (minD > bestDist) {
      bestDist = minD;
      chosen = pt;
    }
  }
  if (!chosen) {
    chosen = { x: map.borderPx + 24, y: map.borderPx + 24 };
  }

  const maxHp = Math.round(def.hp * waveScale);
  const id = `z${room.coop.nextZombieId++}`;
  const z = {
    id,
    type: zType,
    name: def.name,
    x: chosen.x,
    y: chosen.y,
    dir: 's',
    state: 'walk', // 'walk' | 'run' | 'attack' | 'hit'
    hp: maxHp,
    maxHp,
    speed: def.speed * speedScale,
    damage: Math.round(def.damage * (1 + Math.max(0, room.coop.wave - 1) * 0.05)),
    attackRange: def.attackRange,
    attackCooldown: def.attackCooldown,
    attackTimer: 0,
    hitFlash: 0,
    radius: def.radius || 9,
    armorResist: def.armorResist || 0,
    ranged: Boolean(def.ranged),
    projSpeed: def.projSpeed || 165,
    projRange: def.projRange || 150,
    dashCooldown: def.dashCooldown || 0,
    dashTimer: def.dashCooldown ? 1.5 + Math.random() * 2.5 : 0,
    dashActive: 0,
    dashSpeed: def.dashSpeed || 0,
    dashDuration: def.dashDuration || 0,
    dashAngle: 0,
    unstuckTimer: 0,
    unstuckAngle: 0,
    jitterAngle: (Math.random() - 0.5) * 0.35,
  };
  room.coop.zombies.set(id, z);
}

function tickCoopRoom(room, dt, now) {
  const c = room.coop;
  if (room.players.size === 0) {
    c.phase = 'waiting';
    c.zombies.clear();
    c.projectiles = [];
    c.zombiesToSpawn = [];
    return;
  }

  if (c.phase === 'waiting') {
    startCoopWaveBreak(room, 1);
    return;
  }

  if (c.phase === 'gameover') {
    if (now >= c.phaseEndsAt) {
      c.zombies.clear();
      c.projectiles = [];
      c.zombiesToSpawn = [];
      initRoomLoot(room);
      for (const p of room.players.values()) {
        p.kills = 0;
        p.deaths = 0;
        p.score = 0;
        p.streak = 0;
        p.zombieKills = 0;
        p.damageDealt = 0;
        const sp = findBestSpawn(room, p.id);
        resetPlayerForSpawn(p, sp, now);
      }
      broadcast(room, {
        type: 'coop_reset',
        players: [...room.players.values()].map((p) => serializePlayer(p, now)),
        containers: room.containers.map((ct) => ({ id: ct.id, opened: ct.opened })),
        drops: room.drops,
      });
      for (const p of room.players.values()) syncLocalPlayerInventory(p);
      startCoopWaveBreak(room, 1);
    }
    return;
  }

  // Handle downed player bleedout & E-hold revive
  for (const p of room.players.values()) {
    if (!p.downed) continue;
    // Check if any alive teammate is reviving
    let beingRevived = false;
    for (const helper of room.players.values()) {
      if (helper.id === p.id || !helper.alive || helper.downed || !helper.reviving) continue;
      if (Math.hypot(helper.x - p.x, helper.y - p.y) <= CONFIG.zombies.reviveRadius) {
        beingRevived = true;
        p.reviveProgress = Math.min(1, (p.reviveProgress || 0) + dt / CONFIG.zombies.reviveDurationSec);
        if (p.reviveProgress >= 1) {
          p.downed = false;
          p.alive = true;
          p.hp = Math.round(p.maxHp * CONFIG.zombies.reviveHpPct);
          p.shieldUntil = now + 2000;
          p.reviveProgress = 0;
          helper.score += CONFIG.scoring.revivePoints;
          broadcast(room, {
            type: 'player_revived',
            id: p.id,
            name: p.name,
            reviverId: helper.id,
            reviverName: helper.name,
            hp: p.hp,
            shieldMs: 2000,
          });
          syncLocalPlayerInventory(p);
          syncLocalPlayerInventory(helper);
        }
        break;
      }
    }
    if (!beingRevived && p.reviveProgress > 0) {
      p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.4);
    }
    if (p.downed && now >= p.respawnAt) {
      // Bled out -> dead until next wave or respawn
      p.downed = false;
      p.alive = false;
      p.deaths += 1;
      p.respawnAt = now + 4000;
      broadcast(room, {
        type: 'player_killed',
        victimId: p.id,
        victimName: p.name,
        killerId: null,
        killerName: 'Infected',
        weaponId: 'melee',
        respawnMs: 4000,
        victimDeaths: p.deaths,
      });
      checkCoopGameOver(room);
    }
  }

  if (c.phase === 'break') {
    if (now >= c.phaseEndsAt) {
      startCoopWaveActive(room);
    }
    return;
  }

  // Active wave: spawn queued zombies up to maxAliveZombies
  if (c.zombiesToSpawn.length > 0 && c.zombies.size < CONFIG.zombies.maxAliveZombies) {
    c.spawnTimer -= dt;
    if (c.spawnTimer <= 0) {
      const nextType = c.zombiesToSpawn.shift();
      spawnZombie(room, nextType);
      c.spawnTimer = Math.max(0.35, 1.15 - c.wave * 0.06);
    }
  }

  // Alive non-downed targets
  const targets = [...room.players.values()].filter((p) => p.alive && !p.downed);
  const map = room.map;
  const zList = [...c.zombies.values()];

  for (const z of zList) {
    if (z.hitFlash > 0) z.hitFlash = Math.max(0, z.hitFlash - dt);
    if (z.attackTimer > 0) z.attackTimer = Math.max(0, z.attackTimer - dt);

    // Find nearest target
    let target = null;
    let bestD = Infinity;
    for (const p of targets) {
      const d = Math.hypot(p.x - z.x, p.y - z.y);
      if (d < bestD) {
        bestD = d;
        target = p;
      }
    }

    if (!target) {
      z.state = 'idle';
      continue;
    }

    const dx = target.x - z.x;
    const dy = target.y - z.y;
    const angle = Math.atan2(dy, dx);

    // Direction string (4-way matching 10x4 sheet rows: s, w, n, e)
    if (Math.abs(dx) > Math.abs(dy)) z.dir = dx >= 0 ? 'e' : 'w';
    else z.dir = dy >= 0 ? 's' : 'n';

    // Stalker dash
    if (z.dashCooldown > 0) {
      if (z.dashActive > 0) {
        z.dashActive = Math.max(0, z.dashActive - dt);
      } else {
        z.dashTimer -= dt;
        if (z.dashTimer <= 0 && bestD < 150 && bestD > 30) {
          z.dashActive = z.dashDuration;
          z.dashAngle = angle;
          z.dashTimer = z.dashCooldown;
        }
      }
    }

    // Attack check
    if (bestD <= z.attackRange) {
      z.state = 'attack';
      if (z.attackTimer <= 0) {
        z.attackTimer = z.attackCooldown;
        if (z.ranged) {
          c.projectiles.push({
            id: c.nextProjId++,
            x: z.x,
            y: z.y - 8,
            vx: Math.cos(angle) * z.projSpeed,
            vy: Math.sin(angle) * z.projSpeed,
            dist: 0,
            maxDist: z.projRange,
            damage: z.damage,
            fromName: z.name,
          });
        } else {
          applyDamageToPlayer(room, target, z.damage, 'melee', { id: null, name: z.name }, z.x, z.y);
        }
      }
      continue;
    }

    // Movement with sliding + unstuck + soft separation
    let moveAng = z.dashActive > 0 ? z.dashAngle : angle + z.jitterAngle * 0.25;
    if (z.unstuckTimer > 0) {
      z.unstuckTimer = Math.max(0, z.unstuckTimer - dt);
      moveAng = z.unstuckAngle;
    }

    const spd = z.dashActive > 0 ? z.dashSpeed : z.speed;
    let vx = Math.cos(moveAng) * spd;
    let vy = Math.sin(moveAng) * spd;

    // Soft separation from neighboring zombies
    for (const other of zList) {
      if (other === z) continue;
      const ox = z.x - other.x;
      const oy = z.y - other.y;
      const od = Math.hypot(ox, oy);
      const minSep = z.radius + other.radius;
      if (od > 0.1 && od < minSep) {
        const push = ((minSep - od) / minSep) * 42;
        vx += (ox / od) * push;
        vy += (oy / od) * push;
      }
    }

    const stepX = vx * dt;
    const stepY = vy * dt;
    let moved = false;
    if (!map.isSolidAt(z.x + stepX - 5, z.y - 6, 10, 6)) {
      z.x += stepX;
      moved = true;
    }
    if (!map.isSolidAt(z.x - 5, z.y + stepY - 6, 10, 6)) {
      z.y += stepY;
      moved = true;
    }
    if (!moved && z.unstuckTimer <= 0) {
      z.unstuckTimer = 0.55;
      z.unstuckAngle = angle + (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
    }

    z.state = z.dashActive > 0 || z.type === 'runner' ? 'run' : 'walk';
  }

  // Update zombie projectiles (spitter acid)
  for (let i = c.projectiles.length - 1; i >= 0; i--) {
    const pr = c.projectiles[i];
    const step = Math.hypot(pr.vx * dt, pr.vy * dt);
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    pr.dist += step;

    let hit = false;
    if (pr.dist >= pr.maxDist || map.isBulletBlocked(pr.x, pr.y)) {
      hit = true;
    } else {
      for (const p of targets) {
        if (Math.hypot(p.x - pr.x, p.y - 8 - pr.y) <= 11) {
          applyDamageToPlayer(room, p, pr.damage, 'spitter_acid', { id: null, name: pr.fromName }, pr.x, pr.y);
          hit = true;
          break;
        }
      }
    }
    if (hit) c.projectiles.splice(i, 1);
  }

  // Check wave completion
  if (c.zombies.size === 0 && c.zombiesToSpawn.length === 0) {
    startCoopWaveBreak(room, c.wave + 1);
    return;
  }

  // Broadcast zombie state at ~12.5 Hz (every 80ms)
  if (now - c.lastBroadcastAt >= 80) {
    c.lastBroadcastAt = now;
    const zPacked = [];
    for (const z of c.zombies.values()) {
      zPacked.push([
        z.id,
        z.type,
        Math.round(z.x * 10) / 10,
        Math.round(z.y * 10) / 10,
        z.dir,
        z.hitFlash > 0 ? 'hit' : z.state,
        z.hp,
        z.maxHp,
      ]);
    }
    const pPacked = c.projectiles.map((pr) => [pr.id, Math.round(pr.x), Math.round(pr.y)]);
    broadcast(room, {
      type: 'z_state',
      zombies: zPacked,
      projectiles: pPacked,
      wave: serializeWave(room, now),
    });
  }
}

function damageZombie(room, z, rawDmg, weaponId, attacker) {
  if (!z || z.hp <= 0) return;
  const wDef = CONFIG.weapons[weaponId] || CONFIG.weapons.pistol;
  const mult = wDef.zombieMult || 1;
  const resist = 1 - (z.armorResist || 0);
  const dmg = Math.max(1, Math.round(rawDmg * mult * resist));
  z.hp = Math.max(0, z.hp - dmg);
  z.hitFlash = 0.14;

  if (attacker) attacker.damageDealt += dmg;

  broadcast(room, {
    type: 'z_damaged',
    id: z.id,
    x: Math.round(z.x),
    y: Math.round(z.y),
    dmg,
    hp: z.hp,
    maxHp: z.maxHp,
    attackerId: attacker ? attacker.id : null,
  });

  if (z.hp <= 0) {
    room.coop.zombies.delete(z.id);
    room.coop.killedThisWave += 1;

    let pts = Number(CONFIG.scoring.zombiePoints[z.type] || 25);
    if (weaponId === 'grenade') pts += 15;
    if (attacker) {
      attacker.zombieKills += 1;
      attacker.kills += 1;
      attacker.streak += 1;
      if (attacker.streak > attacker.bestStreak) attacker.bestStreak = attacker.streak;
      attacker.score += pts;
    }

    // Chance to drop loot on zombie death using unified inverse-power drop table
    let drop = null;
    if (
      room.drops.length < CONFIG.loot.maxWorldDrops &&
      (z.type === 'boss' || Math.random() < CONFIG.zombies.dropChance)
    ) {
      const itemId = weightedPick(MASTER_DROP_TABLE);
      drop = spawnRoomDrop(room, z.x, z.y, itemId, itemId === 'grenade' ? 2 : 1, true);
    }

    broadcast(room, {
      type: 'z_killed',
      id: z.id,
      zType: z.type,
      zName: z.name,
      x: Math.round(z.x),
      y: Math.round(z.y),
      killerId: attacker ? attacker.id : null,
      killerName: attacker ? attacker.name : 'Survivor',
      weaponId,
      scoreDelta: pts,
      drop,
      wave: serializeWave(room, Date.now()),
    });
  }
}

// =============================================================================
// HTTP + WEBSOCKET SERVER
// =============================================================================
const ipConnectionCounts = new Map();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const rawUrl = req.url || '/';
  const hasVersionQuery = /[?&]v=/.test(rawUrl);
  let urlPath = '/';
  try {
    urlPath = decodeURIComponent(rawUrl.split('?')[0]);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (urlPath === '/health' || urlPath === '/rooms') {
    const roomCounts = { map1: 0, map2: 0, map3: 0 };
    for (const [rId, room] of rooms.entries()) {
      roomCounts[rId] = room.players.size;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        maxPlayersPerRoom: CONFIG.maxPlayersPerRoom,
        roomCounts,
        modes: { map1: 'ffa', map2: 'ffa', map3: 'coop_zombies' },
      })
    );
    return;
  }

  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_ROOT, relPath);
  if (
    filePath.startsWith(PUBLIC_ROOT) &&
    !relPath.startsWith('server/') &&
    !relPath.startsWith('.git') &&
    fs.existsSync(filePath) &&
    fs.statSync(filePath).isFile()
  ) {
    const ext = path.extname(filePath).toLowerCase();
    const isAsset = relPath.startsWith('assets/');
    const cacheHeader =
      ext === '.html'
        ? 'no-cache, must-revalidate'
        : hasVersionQuery || isAsset
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheHeader,
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({
  server,
  maxPayload: CONFIG.maxMessageBytes || 4096,
});

server.on('error', (err) => {
  console.error(`[HTTP] Server error: ${err?.code || err?.message || err}`);
});

wss.on('error', (err) => {
  console.error(`[WS] WebSocketServer error: ${err?.code || err?.message || err}`);
});

const MAX_CONSECUTIVE_INVALID_MSGS = 10;

let nextPlayerId = 1;

wss.on('connection', (ws, req) => {
  const ip =
    (req && req.headers && req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
    (req && req.socket && req.socket.remoteAddress) ||
    'unknown';

  // CRITICAL: Attach socket error handler FIRST before any other logic so
  // ws RangeError (e.g. Max payload size exceeded) never crashes the Node process.
  ws.on('error', (err) => {
    const codeStr = err && err.code ? err.code : '';
    const msgStr = err && err.message ? err.message : String(err);
    const isTooLarge =
      codeStr === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH' || /max payload/i.test(msgStr);
    console.warn(`[WS] Socket error (${ip}): ${codeStr || msgStr}`);
    try {
      if (ws.readyState === 0 || ws.readyState === 1) {
        ws.close(isTooLarge ? 1009 : 1011, isTooLarge ? 'Message too big' : 'Socket error');
      } else {
        ws.terminate();
      }
    } catch {
      try { ws.terminate(); } catch {}
    }
  });

  const currentIpCount = ipConnectionCounts.get(ip) || 0;
  let ipCounted = false;
  if (currentIpCount >= CONFIG.maxConnectionsPerIp) {
    try { ws.close(1008, 'Too many connections from this IP'); } catch {}
    return;
  }
  ipConnectionCounts.set(ip, currentIpCount + 1);
  ipCounted = true;

  const id = `p${nextPlayerId++}`;
  let currentRoom = null;
  let msgCount = 0;
  let msgWindowStart = Date.now();
  let consecutiveInvalidMsgs = 0;
  let rateLimitHits = 0;
  let kicked = false;
  ws.isAlive = true;

  const kickForAbuse = (reason) => {
    if (kicked) return;
    kicked = true;
    console.warn(`[WS] Kicking ${id} (${ip}): ${reason}`);
    sendSafe(ws, JSON.stringify({ type: 'error', code: 'kicked', message: reason }));
    try {
      if (ws.readyState <= 1) ws.close(1008, reason);
      else ws.terminate();
    } catch {
      try { ws.terminate(); } catch {}
    }
  };

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    if (kicked) return;
    const now = Date.now();
    // Rate limit per socket
    if (now - msgWindowStart >= 1000) {
      msgWindowStart = now;
      msgCount = 0;
      rateLimitHits = 0;
    }
    msgCount += 1;
    if (msgCount > CONFIG.maxMessagesPerSec) {
      rateLimitHits += 1;
      if (rateLimitHits >= MAX_CONSECUTIVE_INVALID_MSGS * 4) {
        kickForAbuse('Rate limit exceeded');
      }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      consecutiveInvalidMsgs += 1;
      if (consecutiveInvalidMsgs >= MAX_CONSECUTIVE_INVALID_MSGS) {
        kickForAbuse('Too many malformed JSON messages');
      }
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      consecutiveInvalidMsgs += 1;
      if (consecutiveInvalidMsgs >= MAX_CONSECUTIVE_INVALID_MSGS) {
        kickForAbuse('Too many invalid messages');
      }
      return;
    }
    consecutiveInvalidMsgs = 0;

    if (msg.type === 'join') {
      const targetRoom = getRoom(msg.room);
      const clientId = msg.clientId ? String(msg.clientId).slice(0, 64) : null;
      let previousMapId = null;
      let isSameMapReconnect = false;

      // If this same socket was already in a room, handle seamless room switch
      if (currentRoom && currentRoom.players.has(id)) {
        const prevP = currentRoom.players.get(id);
        if (currentRoom.id !== targetRoom.id) {
          previousMapId = currentRoom.mapId;
        } else {
          isSameMapReconnect = true;
        }
        if (prevP) prevP._replaced = true;
        currentRoom.players.delete(id);
        broadcast(currentRoom, { type: 'player_leave', id }, id);
      }

      // Deduplicate existing clientId across ALL rooms before checking capacity
      if (clientId) {
        for (const r of rooms.values()) {
          for (const [oldId, oldP] of r.players.entries()) {
            if (oldP.clientId === clientId) {
              if (r.id !== targetRoom.id) {
                previousMapId = r.mapId;
              } else {
                isSameMapReconnect = true;
              }
              oldP._replaced = true;
              r.players.delete(oldId);
              broadcast(r, { type: 'player_leave', id: oldId }, id);
              if (oldP.ws !== ws) {
                try { oldP.ws.terminate(); } catch {}
              }
            }
          }
        }
        if (!previousMapId && !isSameMapReconnect && recentClients.has(clientId)) {
          const rec = recentClients.get(clientId);
          if (now - rec.leftAt < 120000 && rec.mapId !== targetRoom.mapId) {
            previousMapId = rec.mapId;
          } else if (now - rec.leftAt < 20000 && rec.mapId === targetRoom.mapId) {
            isSameMapReconnect = true;
          }
          recentClients.delete(clientId);
        }
      }

      if (targetRoom.players.size >= CONFIG.maxPlayersPerRoom) {
        sendSafe(ws, JSON.stringify({ type: 'error', code: 'room_full', message: 'Room is full.' }));
        ws.close(1008, 'Room full');
        return;
      }

      currentRoom = targetRoom;
      const sp = findBestSpawn(currentRoom, id);
      const validName = sanitizeName(msg.name, id);
      const validClass = ['ranger', 'scout', 'medic', 'stalker'].includes(msg.className) ? msg.className : 'ranger';
      const chatColor = getPlayerChatColor(clientId || validName);

      const player = {
        id,
        clientId,
        name: validName,
        chatColor,
        className: validClass,
        x: sp.x,
        y: sp.y,
        lastX: sp.x,
        lastY: sp.y,
        lastMoveAt: now,
        dir: 's',
        aimAngle: Number(msg.aimAngle) || 0,
        weaponId: 'pistol',
        moving: false,
        swinging: false,
        reloading: false,
        reviving: false,
        hp: 100,
        maxHp: 100,
        armor: 50,
        maxArmor: 50,
        hasHelmet: false,
        hasKevlar: false,
        hasAmmoBelt: false,
        backpackLevel: 0,
        stimUntil: 0,
        gasMaskUntil: 0,
        nightVisionUntil: 0,
        regenUntil: 0,
        regenRate: CONFIG.loot.antisepticRegenPerSec || 3,
        traumaUntil: 0,
        alive: true,
        downed: false,
        downedAt: 0,
        reviveProgress: 0,
        reviverId: null,
        shieldUntil: now + CONFIG.spawnShieldMs,
        kills: 0,
        deaths: 0,
        score: 0,
        streak: 0,
        bestStreak: 0,
        zombieKills: 0,
        damageDealt: 0,
        respawnAt: 0,
        lastSeen: now,
        lastShotAt: 0,
        lastChatAt: 0,
        _replaced: false,
        pingMs: 0,
        ownedWeapons: new Set(['pistol']),
        grenades: 0,
        ammo: createInitialAmmo(),
        recentGrenades: [],
        ws,
      };
      currentRoom.players.set(id, player);

      sendSafe(
        ws,
        JSON.stringify({
          type: 'welcome',
          id,
          roomId: currentRoom.id,
          mode: currentRoom.mode,
          seed: currentRoom.seed,
          day: currentRoom.day,
          time: currentRoom.time,
          spawn: sp,
          shieldMs: CONFIG.spawnShieldMs,
          players: [...currentRoom.players.values()].map((pl) => serializePlayer(pl, now)),
          deltas: [...currentRoom.worldDeltas.values()],
          containers: currentRoom.containers.map((c) => ({ id: c.id, opened: c.opened })),
          drops: currentRoom.drops,
          round: serializeRound(currentRoom, now),
          wave: currentRoom.mode === 'coop_zombies' ? serializeWave(currentRoom, now) : null,
          scoreboard: getScoreboard(currentRoom),
          chatHistory: globalChatHistory.slice(-CHAT_HISTORY_LIMIT),
        })
      );
      syncLocalPlayerInventory(player);
      broadcast(currentRoom, { type: 'player_join', player: serializePlayer(player, now) }, id);

      const mapLabel = CHAT_MAP_LABELS[currentRoom.mapId] || currentRoom.mapId;
      if (previousMapId && previousMapId !== currentRoom.mapId) {
        emitSystemChat(`${validName} changed map to ${mapLabel}`, 'map_change', {
          playerName: validName,
          mapId: currentRoom.mapId,
        });
      } else if (!isSameMapReconnect) {
        emitSystemChat(`${validName} joined the game (${mapLabel})`, 'join', {
          playerName: validName,
          mapId: currentRoom.mapId,
        });
      }
      return;
    }

    if (!currentRoom) return;
    const p = currentRoom.players.get(id);
    if (!p) return;
    p.lastSeen = now;

    if (msg.type === 'ping') {
      if (Number.isFinite(Number(msg.pingMs))) {
        p.pingMs = Math.max(0, Math.min(999, Math.round(Number(msg.pingMs))));
      }
      sendSafe(ws, JSON.stringify({ type: 'pong', t: msg.t }));
      return;
    }

    if (msg.type === 'chat_send') {
      if (ws.readyState !== 1) return;
      const rateKey = p.clientId || p.id;
      const lastAt = Math.max(p.lastChatAt || 0, chatRateLimitByKey.get(rateKey) || 0);
      const elapsed = now - lastAt;
      if (elapsed < CHAT_RATE_LIMIT_MS) {
        sendSafe(
          ws,
          JSON.stringify({
            type: 'chat_error',
            code: 'rate_limit',
            retryMs: Math.ceil(CHAT_RATE_LIMIT_MS - elapsed),
            message: 'Slow down! Wait 1 second between messages.',
          })
        );
        return;
      }

      if (typeof msg.text !== 'string') {
        sendSafe(ws, JSON.stringify({ type: 'chat_error', code: 'invalid', message: 'Invalid message.' }));
        return;
      }

      const cleaned = sanitizeChatText(msg.text);
      if (cleaned.length === 0) {
        sendSafe(ws, JSON.stringify({ type: 'chat_error', code: 'empty', message: 'Cannot send an empty message.' }));
        return;
      }

      if (cleaned.length > CHAT_MAX_LENGTH) {
        sendSafe(
          ws,
          JSON.stringify({
            type: 'chat_error',
            code: 'too_long',
            maxLength: CHAT_MAX_LENGTH,
            message: `Message too long (max ${CHAT_MAX_LENGTH} characters).`,
          })
        );
        return;
      }

      p.lastChatAt = now;
      chatRateLimitByKey.set(rateKey, now);

      // Authoritative sender identity derived strictly from server player state
      pushGlobalChatMessage({
        kind: 'player',
        senderId: p.id,
        name: p.name,
        color: p.chatColor,
        mapId: currentRoom.mapId,
        text: cleaned,
      });
      return;
    }

    if (msg.type === 'move') {
      if (!p.alive || p.downed) return;
      const nx = Number(msg.x);
      const ny = Number(msg.y);
      const map = currentRoom.map;
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        const clampedX = Math.max(map.borderPx + 5, Math.min(map.widthPx - map.borderPx - 5, nx));
        const clampedY = Math.max(map.borderPx + 6, Math.min(map.heightPx - map.borderPx - 2, ny));
        const dtSec = Math.max(0.02, Math.min(1.0, (now - p.lastMoveAt) / 1000));
        const stimMult = now < (p.stimUntil || 0) ? CONFIG.loot.stimpakSpeedMult || 1.22 : 1.0;
        const maxAllowed = CONFIG.playerBaseSpeed * CONFIG.sprintSpeedMult * stimMult * 1.7 * dtSec + 32;
        const dist = Math.hypot(clampedX - p.x, clampedY - p.y);
        if (dist <= maxAllowed) {
          p.x = clampedX;
          p.y = clampedY;
        } else {
          // Teleport/speedhack correction
          sendSafe(ws, JSON.stringify({ type: 'pos_correct', x: p.x, y: p.y }));
        }
        p.lastMoveAt = now;
      }
      p.dir = typeof msg.dir === 'string' ? msg.dir.slice(0, 4) : p.dir;
      if (Number.isFinite(Number(msg.aimAngle))) p.aimAngle = Number(msg.aimAngle);
      if (msg.weaponId !== undefined) {
        const wReq = msg.weaponId ? String(msg.weaponId).slice(0, 24) : null;
        if (!wReq || p.ownedWeapons.has(wReq) || (wReq === 'grenade' && p.grenades > 0)) {
          p.weaponId = wReq;
        }
      }
      p.moving = Boolean(msg.moving);
      p.swinging = Boolean(msg.swinging);
      p.reloading = Boolean(msg.reloading);
      p.reviving = Boolean(msg.reviving);

      broadcast(
        currentRoom,
        {
          type: 'p_move',
          id,
          x: Math.round(p.x * 10) / 10,
          y: Math.round(p.y * 10) / 10,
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
      return;
    }

    if (msg.type === 'reload') {
      if (!p.alive || p.downed) return;
      const wid = String(msg.weaponId || p.weaponId || 'pistol');
      const def = CONFIG.weapons[wid];
      const st = p.ammo[wid];
      if (!def || !st || !p.ownedWeapons.has(wid)) return;
      if (st.mag < def.magSize && st.reserve > 0) {
        const loaded = Math.min(def.magSize - st.mag, st.reserve);
        st.mag += loaded;
        st.reserve -= loaded;
        syncLocalPlayerInventory(p);
      }
      return;
    }

    if (msg.type === 'shoot') {
      if (!p.alive || p.downed) return;
      const weaponId = String(msg.weaponId || 'pistol').slice(0, 24);
      const def = CONFIG.weapons[weaponId];
      if (!def) return;

      // Ownership check
      if (weaponId === 'grenade') {
        if (p.grenades <= 0) return;
      } else if (!p.ownedWeapons.has(weaponId)) {
        return;
      }

      // Fire rate check (with 18% network jitter tolerance)
      const minGapMs = (def.fireRate || 0.2) * 820;
      if (now - p.lastShotAt < minGapMs) return;
      p.lastShotAt = now;

      // Consume ammo / grenade server-side
      if (weaponId === 'grenade') {
        p.grenades = Math.max(0, p.grenades - 1);
        p.recentGrenades.push(now);
        if (p.recentGrenades.length > 5) p.recentGrenades.shift();
      } else if (p.ammo[weaponId]) {
        if (p.ammo[weaponId].mag <= 0) return;
        p.ammo[weaponId].mag -= 1;
      }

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
          x: p.x,
          y: p.y - 9,
          angle,
          angles,
        },
        id
      );
      return;
    }

    if (msg.type === 'p_hit') {
      // STRICT ANTI-PVP IN MAP 3 (ج-۵)
      if (currentRoom.mode === 'coop_zombies') return;
      if (!p.alive || p.downed) return;

      const target = currentRoom.players.get(String(msg.targetId || ''));
      if (!target || !target.alive || target.id === p.id) return;

      const weaponId = String(msg.weaponId || 'pistol').slice(0, 24);
      const def = CONFIG.weapons[weaponId];
      if (!def) return;
      if (weaponId !== 'melee' && weaponId !== 'grenade' && !p.ownedWeapons.has(weaponId)) return;

      const dist = Math.hypot(target.x - p.x, target.y - p.y);
      const maxRange = (def.range || 260) * 1.28;
      if (dist > maxRange) return;

      // Server-side damage calculation (ignores client dmg!)
      let dmg = def.damage;
      if (weaponId === 'shotgun' && def.falloffMin) {
        const ratio = Math.min(1, dist / def.range);
        dmg = Math.round(def.damage * (1 - ratio * (1 - def.falloffMin)));
      }
      applyDamageToPlayer(currentRoom, target, dmg, weaponId, p, p.x, p.y);
      return;
    }

    if (msg.type === 'z_hit') {
      if (currentRoom.mode !== 'coop_zombies') return;
      if (!p.alive || p.downed) return;
      const z = currentRoom.coop.zombies.get(String(msg.zombieId || ''));
      if (!z) return;

      const weaponId = String(msg.weaponId || 'pistol').slice(0, 24);
      const def = CONFIG.weapons[weaponId];
      if (!def) return;
      if (weaponId !== 'melee' && weaponId !== 'grenade' && !p.ownedWeapons.has(weaponId)) return;

      const dist = Math.hypot(z.x - p.x, z.y - p.y);
      const maxRange = (def.range || 260) * 1.32;
      if (dist > maxRange) return;

      let dmg = def.damage;
      if (weaponId === 'shotgun' && def.falloffMin) {
        const ratio = Math.min(1, dist / def.range);
        dmg = Math.round(def.damage * (1 - ratio * (1 - def.falloffMin)));
      }
      damageZombie(currentRoom, z, dmg, weaponId, p);
      return;
    }

    if (msg.type === 'grenade_explode') {
      // Validate player actually threw a grenade within last 3.5 seconds
      p.recentGrenades = (p.recentGrenades || []).filter((t) => now - t < 3500);
      if (p.recentGrenades.length === 0) return;
      p.recentGrenades.shift();

      const gx = Number(msg.x);
      const gy = Number(msg.y);
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
      const def = CONFIG.weapons.grenade;
      if (Math.hypot(gx - p.x, gy - p.y) > 340) return;

      // Break nearby loot crates
      for (const c of currentRoom.containers) {
        if (!c.opened && Math.hypot(c.cx - gx, c.cy - gy) <= def.blastRadius) {
          openRoomContainer(currentRoom, c, p.id);
        }
      }

      if (currentRoom.mode === 'coop_zombies') {
        // Map 3: ONLY damages zombies, ZERO damage to players or self!
        for (const z of [...currentRoom.coop.zombies.values()]) {
          const d = Math.hypot(z.x - gx, z.y - 8 - gy);
          if (d <= def.blastRadius) {
            const falloff = 1 - (d / def.blastRadius) * 0.5;
            damageZombie(currentRoom, z, Math.round(def.damage * falloff), 'grenade', p);
          }
        }
      } else {
        // FFA: damages enemies 100%, self 50%
        for (const target of currentRoom.players.values()) {
          if (!target.alive) continue;
          const d = Math.hypot(target.x - gx, target.y - 8 - gy);
          if (d <= def.blastRadius) {
            const falloff = 1 - (d / def.blastRadius) * 0.5;
            const selfMult = target.id === p.id ? def.selfDamageMult : 1.0;
            const dmg = Math.round(def.damage * falloff * selfMult);
            if (dmg > 0) {
              applyDamageToPlayer(currentRoom, target, dmg, 'grenade', p, gx, gy);
            }
          }
        }
      }
      return;
    }

    if (msg.type === 'respawn') {
      if (p.alive || p.downed) return;
      if (now < p.respawnAt - 250) return;
      respawnPlayerAuthoritative(currentRoom, p);
      return;
    }

    if (msg.type === 'loot_open') {
      if (!p.alive || p.downed) return;
      const cid = String(msg.containerId || '').slice(0, 32);
      const c = currentRoom.containers.find((item) => item.id === cid);
      if (!c || c.opened) return;
      if (Math.hypot(p.x - c.cx, p.y - c.cy) <= 90 || c.kind === 'crate') {
        openRoomContainer(currentRoom, c, p.id);
      }
      return;
    }

    if (msg.type === 'loot_damage') {
      if (!p.alive || p.downed) return;
      const cid = String(msg.containerId || '').slice(0, 32);
      const c = currentRoom.containers.find((item) => item.id === cid);
      if (!c || c.opened) return;
      const dmg = Math.max(1, Math.min(90, Number(msg.dmg) || 15));
      c.hp -= dmg;
      if (c.hp <= 0) {
        openRoomContainer(currentRoom, c, p.id);
      }
      return;
    }

    if (msg.type === 'loot_pickup') {
      if (!p.alive || p.downed) return;
      const dropId = String(msg.dropId || '').slice(0, 32);
      const idx = currentRoom.drops.findIndex((d) => d.id === dropId);
      if (idx === -1) return;
      const d = currentRoom.drops[idx];
      if (Math.hypot(p.x - d.x, p.y - 6 - d.y) > 46) return;

      let picked = false;
      const cfgLoot = CONFIG.loot;
      if (d.itemId === 'bandage') {
        if (p.hp < p.maxHp || now >= (p.regenUntil || 0) - 1000) {
          p.hp = Math.min(p.maxHp, p.hp + cfgLoot.bandageHeal);
          p.regenRate = cfgLoot.bandageRegenPerSec || 3;
          p.regenUntil = Math.max(p.regenUntil || 0, now + (cfgLoot.bandageRegenSec || 5) * 1000);
          picked = true;
        }
      } else if (d.itemId === 'medkit') {
        if (p.hp < p.maxHp) {
          p.hp = Math.min(p.maxHp, p.hp + cfgLoot.medkitHeal);
          picked = true;
        }
      } else if (d.itemId === 'antiseptic') {
        if (p.hp < p.maxHp || now >= (p.regenUntil || 0) - 5000) {
          p.hp = Math.min(p.maxHp, p.hp + cfgLoot.antisepticHeal);
          p.regenRate = cfgLoot.antisepticRegenPerSec || 3;
          p.regenUntil = Math.max(p.regenUntil || 0, now + (cfgLoot.antisepticDurationSec || 25) * 1000);
          picked = true;
        }
      } else if (d.itemId === 'trauma_pouch') {
        if (p.maxHp < (cfgLoot.traumaMaxHp || 125) || p.hp < p.maxHp) {
          if (p.maxHp < (cfgLoot.traumaMaxHp || 125)) p.maxHp = cfgLoot.traumaMaxHp || 125;
          p.hp = Math.min(p.maxHp, p.hp + cfgLoot.traumaHeal);
          p.traumaUntil = Math.max(p.traumaUntil || 0, now + (cfgLoot.traumaResistSec || 4) * 1000);
          picked = true;
        }
      } else if (d.itemId === 'stimpak') {
        p.hp = Math.min(p.maxHp, p.hp + cfgLoot.stimpakHeal);
        p.stimUntil = now + (cfgLoot.stimpakDurationSec || 12) * 1000;
        picked = true;
      } else if (d.itemId === 'armor_plate') {
        if (p.armor < p.maxArmor) {
          p.armor = Math.min(p.maxArmor, p.armor + cfgLoot.armorPlateAmount);
          picked = true;
        }
      } else if (d.itemId === 'combat_helmet') {
        const canUpgrade = !p.hasHelmet || p.maxArmor < cfgLoot.helmetMaxArmor || p.armor < p.maxArmor;
        if (canUpgrade) {
          p.hasHelmet = true;
          if (p.maxArmor < cfgLoot.helmetMaxArmor) p.maxArmor = cfgLoot.helmetMaxArmor;
          p.armor = Math.min(p.maxArmor, p.armor + cfgLoot.helmetArmorAmount);
          picked = true;
        }
      } else if (d.itemId === 'kevlar_vest') {
        const canUpgrade = !p.hasKevlar || p.maxArmor < cfgLoot.kevlarMaxArmor || p.armor < p.maxArmor;
        if (canUpgrade) {
          p.hasKevlar = true;
          if (p.maxArmor < cfgLoot.kevlarMaxArmor) p.maxArmor = cfgLoot.kevlarMaxArmor;
          p.armor = Math.min(p.maxArmor, p.armor + cfgLoot.kevlarArmorAmount);
          picked = true;
        }
      } else if (d.itemId === 'gas_mask') {
        p.gasMaskUntil = now + (cfgLoot.gasMaskDurationSec || 60) * 1000;
        picked = true;
      } else if (d.itemId === 'night_vision') {
        p.nightVisionUntil = now + (cfgLoot.nightVisionDurationSec || 60) * 1000;
        picked = true;
      } else if (d.itemId === 'ammo_pack') {
        grantAmmoToOwnedGuns(p, 1.0);
        picked = true;
      } else if (d.itemId === 'ammo_belt') {
        p.hasAmmoBelt = true;
        grantAmmoToOwnedGuns(p, cfgLoot.ammoBeltMult || 2.5);
        const maxG = (p.backpackLevel || 0) > 0 ? cfgLoot.backpackMaxGrenades || 16 : 12;
        p.grenades = Math.min(maxG, p.grenades + (cfgLoot.ammoBeltGrenades || 1));
        picked = true;
      } else if (d.itemId === 'backpack') {
        if ((p.backpackLevel || 0) < (cfgLoot.backpackMaxLevels || 2)) {
          p.backpackLevel = (p.backpackLevel || 0) + 1;
          p.maxHp += cfgLoot.backpackHpBonus || 15;
          p.hp = Math.min(p.maxHp, p.hp + (cfgLoot.backpackHpBonus || 15));
        }
        grantAmmoToOwnedGuns(p, cfgLoot.backpackAmmoMult || 1.5);
        const maxG = cfgLoot.backpackMaxGrenades || 16;
        p.grenades = Math.min(maxG, p.grenades + (cfgLoot.backpackGrenades || 2));
        picked = true;
      } else if (d.itemId === 'grenade') {
        const maxG = (p.backpackLevel || 0) > 0 ? cfgLoot.backpackMaxGrenades || 16 : 12;
        p.grenades = Math.min(maxG, p.grenades + (d.count || 2));
        picked = true;
      } else if (CONFIG.weapons[d.itemId]) {
        const def = CONFIG.weapons[d.itemId];
        if (p.ownedWeapons.has(d.itemId)) {
          if (def.category === 'melee') {
            const maxG = (p.backpackLevel || 0) > 0 ? cfgLoot.backpackMaxGrenades || 16 : 12;
            p.grenades = Math.min(maxG, p.grenades + 1);
          } else {
            const packMult = (p.backpackLevel || 0) > 0 ? cfgLoot.backpackPickupBonusMult || 1.5 : 1.0;
            const add = Math.round(baseAmmoGrantForWeapon(d.itemId) * packMult);
            if (p.ammo[d.itemId]) p.ammo[d.itemId].reserve += add;
          }
        } else {
          p.ownedWeapons.add(d.itemId);
          if (def.category !== 'melee' && p.ammo[d.itemId] && p.ammo[d.itemId].mag === 0 && p.ammo[d.itemId].reserve === 0) {
            p.ammo[d.itemId] = { mag: def.magSize, reserve: def.startReserve };
          }
        }
        picked = true;
      }

      if (picked) {
        currentRoom.drops.splice(idx, 1);
        broadcast(currentRoom, {
          type: 'loot_picked',
          dropId: d.id,
          itemId: d.itemId,
          count: d.count,
          playerId: p.id,
        });
        syncLocalPlayerInventory(p);
      }
      return;
    }

    if (msg.type === 'obj_hit') {
      const key = `${msg.tx},${msg.ty}`;
      if (msg.state === 'stump' || msg.state === 'destroyed' || msg.state === 'picked') {
        currentRoom.worldDeltas.set(key, { tx: msg.tx, ty: msg.ty, state: msg.state });
        if (currentRoom.worldDeltas.size > 5000) {
          currentRoom.worldDeltas.delete(currentRoom.worldDeltas.keys().next().value);
        }
      }
      broadcast(currentRoom, { type: 'obj_hit', from: id, tx: msg.tx, ty: msg.ty, dmg: msg.dmg, state: msg.state }, id);
    }
  });

  ws.on('close', () => {
    if (ipCounted) {
      ipCounted = false;
      const cnt = (ipConnectionCounts.get(ip) || 1) - 1;
      if (cnt <= 0) ipConnectionCounts.delete(ip);
      else ipConnectionCounts.set(ip, cnt);
    }

    if (!currentRoom) return;
    const leavingPlayer = currentRoom.players.get(id);
    currentRoom.players.delete(id);
    broadcast(currentRoom, { type: 'player_leave', id });
    if (leavingPlayer && !leavingPlayer._replaced) {
      if (leavingPlayer.clientId) {
        recentClients.set(leavingPlayer.clientId, {
          name: leavingPlayer.name,
          mapId: currentRoom.mapId,
          leftAt: Date.now(),
        });
      }
      emitSystemChat(`${leavingPlayer.name} left the game`, 'leave', {
        playerName: leavingPlayer.name,
        mapId: currentRoom.mapId,
      });
    }
    if (currentRoom.mode === 'coop_zombies') {
      checkCoopGameOver(currentRoom);
    }
    if (currentRoom.players.size === 0) {
      const rRef = currentRoom;
      setTimeout(() => {
        if (rRef.players.size === 0) rooms.delete(rRef.id);
      }, 600000);
    }
  });
});

// =============================================================================
// SIMULATION & RECONCILIATION LOOPS
// =============================================================================

// 20 Hz tick for Map 3 zombies, auto-respawns, and chest respawns
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;

    // Auto-respawn dead players & tick server-side HP regen (Bandage / Antiseptic)
    for (const p of room.players.values()) {
      if (p.alive && !p.downed && now < (p.regenUntil || 0) && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + (p.regenRate || 3) * 0.05);
      }
      if (!p.alive && !p.downed && p.respawnAt > 0 && now >= p.respawnAt) {
        if (room.mode === 'ffa' || room.coop.phase !== 'gameover') {
          respawnPlayerAuthoritative(room, p);
        }
      }
    }

    // Chest / crate respawn (60-90s)
    let unopenedCount = 0;
    for (const c of room.containers) {
      if (!c.opened) {
        unopenedCount += 1;
      } else if (c.respawnAt > 0 && now >= c.respawnAt) {
        c.opened = false;
        c.hp = c.maxHp;
        c.respawnAt = 0;
        unopenedCount += 1;
        broadcast(room, { type: 'loot_respawn', containerId: c.id });
      }
    }

    // Random ground loot if containers are low
    if (unopenedCount <= 2 && room.drops.length < CONFIG.loot.maxWorldDrops && now >= room.nextRandomLootAt) {
      room.nextRandomLootAt = now + CONFIG.loot.randomLootIntervalSec * 1000;
      spawnRandomGroundLoot(room, 1);
    }

    // Mode-specific tick
    if (room.mode === 'ffa') {
      tickFfaRoom(room, now);
    } else if (room.mode === 'coop_zombies') {
      tickCoopRoom(room, 0.05, now);
    }
  }
}, 50);

// 1 Hz authoritative state reconciliation & scoreboard broadcast
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const dt = (now - room.lastTick) / 1000;
    room.lastTick = now;
    if (room.mapId !== 'map3') {
      room.time += dt / CONFIG.dayLengthSeconds;
      if (room.time >= 1) {
        room.time -= 1;
        room.day += 1;
      }
    }
    if (room.players.size === 0) continue;
    const payload = JSON.stringify({
      type: 'state',
      day: room.day,
      time: room.time,
      players: [...room.players.values()].map((p) => serializePlayer(p, now)),
      scoreboard: getScoreboard(room),
      round: serializeRound(room, now),
      wave: room.mode === 'coop_zombies' ? serializeWave(room, now) : null,
    });
    for (const p of room.players.values()) {
      sendSafe(p.ws, payload);
    }
  }
}, 1000);

// 3s stale connection pruning + WebSocket ping keepalive
setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch {}
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
  for (const room of rooms.values()) {
    for (const [pid, p] of room.players.entries()) {
      if (now - p.lastSeen > 12000 || p.ws.readyState > 1) {
        room.players.delete(pid);
        broadcast(room, { type: 'player_leave', id: pid });
        if (!p._replaced) {
          if (p.clientId) {
            recentClients.set(p.clientId, {
              name: p.name,
              mapId: room.mapId,
              leftAt: now,
            });
          }
          emitSystemChat(`${p.name} left the game`, 'leave', {
            playerName: p.name,
            mapId: room.mapId,
          });
        }
        try { p.ws.terminate(); } catch {}
      }
    }
  }
  for (const [k, ts] of chatRateLimitByKey.entries()) {
    if (now - ts > 60000) chatRateLimitByKey.delete(k);
  }
  for (const [cid, rec] of recentClients.entries()) {
    if (now - rec.leftAt > 300000) recentClients.delete(cid);
  }
}, 4000);

server.listen(PORT, () => {
  console.log(`Riftline v2.0 server listening on port ${PORT} (MAPS_DIR=${MAPS_DIR})`);
});
