# RiftLine — Multiplayer Server (Node.js + ws)

Authoritative WebSocket game server for **RiftLine** by **Ebadi** supporting:
- **Map 1 (`Outpost Alpha`) & Map 2 (`Dark Compound`)**: Timed/Kill-limit Free-For-All (FFA) rounds with live leaderboard, killstreaks, and automatic round reset.
- **Map 3 (`Industrial Arena`)**: Co-op Zombies PvE mode with server-simulated waves, 6 zombie classes (including Rain Warden Boss every 5 waves), anti-PvP enforcement, downed/revive system, and Game Over reset.
- **Authoritative Combat & Loot**: Server-side weapon damage, range, ammo, fire-rate, movement speed validation, chest respawning (60–90s), and ground loot synchronization.

## Local Setup & Run (Recommended — from Project Root)

```bash
npm install
npm start
```

This runs `node server/server.js` from the repository root so the server automatically resolves `assets/maps/` and serves both the WebSocket endpoint and static client files on `PORT` (default `8081`).

> **Startup Map Verification:** On startup, the server verifies that all 3 map JSON files (`map1/map_data.json`, `map2/map2_dark_data.json`, `map3/map4_industrial_data.json`) exist and parse cleanly under `MAPS_DIR`. If any map file is missing or unreadable, the server exits immediately with a clear error message.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8081` | HTTP & WebSocket listening port (automatically set by Render). |
| `MAPS_DIR` | `<repo-root>/assets/maps` | Path to the folder containing `map1/`, `map2/`, and `map3/` map JSON files. |

## Configuration (`server/config.json`)

All gameplay values can be tuned in `server/config.json`:
- `maxPlayersPerRoom`, `maxConnectionsPerIp`, `maxMessageBytes`, `maxMessagesPerSec`
- `chat`: `maxMessageLength`, `rateLimitMs`, `historyLimit`
- `ffa`: `roundDurationSec`, `killLimit`, `roundEndDelaySec`, `minPlayersToStart`
- `scoring`: `killPoints`, `grenadeBonus`, `deathPenalty`, `streakBonuses`, `revivePoints`, `zombiePoints`
- `loot`: `maxWorldDrops`, `chestRespawnMinSec`, `chestRespawnMaxSec`, `medkitHeal`, `armorPlateAmount`
- `weapons`: per-weapon `damage`, `fireRate`, `magSize`, `startReserve`, `range`, `zombieMult`
- `zombies`: wave scaling, `waveBreakSec`, `maxAliveZombies`, `coopRespawnSec`, `reviveDurationSec`, and per-type stats.

## Deploy on Render

Deploy from the **repository root** (do **not** set `rootDir: server`, because the server needs `assets/maps/` and static client files from the project root). The included root `render.yaml` configures this automatically:

1. Connect the repository to Render as a **Web Service** (or Blueprint using `render.yaml`).
2. **Root Directory:** leave empty (repository root).
3. **Build Command:** `npm install`
4. **Start Command:** `npm start` (runs `node server/server.js`)
5. **Health Check Path:** `/health`

## Crash & Abuse Testing

```bash
node server/test_crash.js
```

Verifies oversized 100KB payloads, malformed JSON floods, and 1000 msg/s bursts do not crash the server, and confirms healthy clients and `GET /health` continue working.

## Protocol Overview

- **Existing messages preserved**: `join`, `welcome`, `move`, `p_move`, `shoot`, `p_shoot`, `p_hit`, `player_damaged`, `player_killed`, `respawn`, `player_respawn`, `obj_hit`, `loot_open`, `state`, `ping`, `pong`, `GET /health`.
- **Additional messages**:
  - Client → Server: `reload`, `z_hit`, `grenade_explode`, `loot_damage`, `loot_pickup`, `chat_send`.
  - Server → Client: `player_sync`, `pos_correct`, `loot_opened`, `loot_spawned`, `loot_picked`, `loot_removed`, `loot_respawn`, `round_start`, `round_end`, `wave_state`, `z_state`, `z_damaged`, `z_killed`, `player_downed`, `player_revived`, `coop_gameover`, `coop_reset`, `chat_msg`, `chat_error`, `error`.
