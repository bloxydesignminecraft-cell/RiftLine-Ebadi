# The Long Rain — Multiplayer Server (Node.js + ws)

Authoritative WebSocket game server for **The Long Rain** supporting:
- **Map 1 (`Outpost Alpha`) & Map 2 (`Dark Compound`)**: Timed/Kill-limit Free-For-All (FFA) rounds with live leaderboard, killstreaks, and automatic round reset.
- **Map 3 (`Industrial Arena`)**: Co-op Zombies PvE mode with server-simulated waves, 6 zombie classes (including Rain Warden Boss every 5 waves), anti-PvP enforcement, downed/revive system, and Game Over reset.
- **Authoritative Combat & Loot**: Server-side weapon damage, range, ammo, fire-rate, movement speed validation, chest respawning (60–90s), and ground loot synchronization.

## Local Setup & Run

```bash
cd server
npm install
npm start
```

The server listens on `PORT` (default `8081`) and serves both the WebSocket endpoint and static client files from the parent directory.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8081` | HTTP & WebSocket listening port (automatically set by Render). |
| `MAPS_DIR` | `../assets/maps` | Path to the folder containing `map1/`, `map2/`, and `map3/` map JSON files. |

## Configuration (`server/config.json`)

All gameplay values can be tuned in `server/config.json`:
- `maxPlayersPerRoom`, `maxConnectionsPerIp`, `maxMessageBytes`, `maxMessagesPerSec`
- `ffa`: `roundDurationSec`, `killLimit`, `roundEndDelaySec`, `minPlayersToStart`
- `scoring`: `killPoints`, `grenadeBonus`, `deathPenalty`, `streakBonuses`, `revivePoints`, `zombiePoints`
- `loot`: `maxWorldDrops`, `chestRespawnMinSec`, `chestRespawnMaxSec`, `medkitHeal`, `armorPlateAmount`
- `weapons`: per-weapon `damage`, `fireRate`, `magSize`, `startReserve`, `range`, `zombieMult`
- `zombies`: wave scaling, `waveBreakSec`, `maxAliveZombies`, `coopRespawnSec`, `reviveDurationSec`, and per-type stats.

## Deploy on Render

1. Connect the repository to Render as a **Web Service** (`rootDir: server` or via `render.yaml`).
2. Build command: `npm install`
3. Start command: `npm start`
4. Health check path: `/health`

## Protocol Overview

- **Existing messages preserved**: `join`, `welcome`, `move`, `p_move`, `shoot`, `p_shoot`, `p_hit`, `player_damaged`, `player_killed`, `respawn`, `player_respawn`, `obj_hit`, `loot_open`, `state`, `ping`, `pong`, `GET /health`.
- **New messages**:
  - Client → Server: `reload`, `z_hit`, `grenade_explode`, `loot_damage`, `loot_pickup`.
  - Server → Client: `player_sync`, `pos_correct`, `loot_opened`, `loot_spawned`, `loot_picked`, `loot_removed`, `loot_respawn`, `round_start`, `round_end`, `wave_state`, `z_state`, `z_damaged`, `z_killed`, `player_downed`, `player_revived`, `coop_gameover`, `coop_reset`, `error`.
