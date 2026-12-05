import {
  BIOME,
  CHUNK_TILES,
  TILE_SIZE,
  TILE_TYPE,
  WORLD_TILES,
  sampleWorldTile,
} from './biomes.js?v=9';
import { hash2D } from './noise.js?v=9';
import {
  convertTreeToStump,
  makeBoulderObject,
  makeBrazierObject,
  makeBuildingObject,
  makeBushObject,
  makeDeadTreeObject,
  makeDriftwoodObject,
  makeMossyLogObject,
  makePlantObject,
  makePropObject,
  makeRockObject,
  makeTreeObject,
  spawnDropsForObject,
} from './objects.js?v=9';

export const CHUNK_PX = CHUNK_TILES * TILE_SIZE; // 256 px
export const WORLD_CHUNKS = WORLD_TILES / CHUNK_TILES; // 24
export const WORLD_PX = WORLD_TILES * TILE_SIZE; // 6144 px

// Biome-specific building pools
const BIOME_BUILDINGS = {
  [BIOME.DENSE_FOREST]: ['wooden_cabin', 'watchtower', 'safe_house'],
  [BIOME.GRASSLANDS]: ['wooden_cabin', 'general_store', 'gas_station'],
  [BIOME.SWAMP]: ['wooden_cabin', 'ruined_building', 'bunker'],
  [BIOME.SNOW]: ['watchtower', 'bunker', 'safe_house'],
  [BIOME.INDUSTRIAL]: ['factory', 'warehouse', 'gas_station', 'laboratory'],
  [BIOME.ABANDONED]: ['ruined_building', 'hospital', 'barracks', 'general_store'],
};

// Biome-specific prop pools
const BIOME_PROPS = {
  [BIOME.DENSE_FOREST]: ['survival_tent', 'wooden_crate', 'supply_chest'],
  [BIOME.GRASSLANDS]: ['survival_tent', 'wooden_crate', 'wooden_pallet', 'tire_stack'],
  [BIOME.SWAMP]: ['toxic_barrel', 'wooden_crate', 'wrecked_sedan'],
  [BIOME.SNOW]: ['survival_tent', 'ammo_crate', 'radio_dish', 'fuel_tank'],
  [BIOME.INDUSTRIAL]: ['red_barrel', 'toxic_barrel', 'generator', 'fuel_tank', 'dumpster', 'concrete_barrier', 'wooden_pallet', 'hazard_sign'],
  [BIOME.ABANDONED]: ['wrecked_sedan', 'military_truck', 'sandbag_pile', 'barbed_barricade', 'concrete_barrier', 'ammo_crate', 'dumpster', 'red_barrel'],
};

// Biome-specific tree indices into trees_collection.png (0..11)
// 0:Pine, 1:TallSpruce, 2:Oak, 3:DarkOak, 4:Birch, 5:SwampCypress, 6:SnowyPine, 7:AutumnMaple, 8:Willow, 9:Mutated, 10:Dead, 11:Burned
const BIOME_TREES = {
  [BIOME.DENSE_FOREST]: [0, 1, 2, 3],
  [BIOME.GRASSLANDS]: [2, 4, 7],
  [BIOME.SWAMP]: [5, 8, 10],
  [BIOME.SNOW]: [6, 1, 10],
  [BIOME.INDUSTRIAL]: [10, 11],
  [BIOME.ABANDONED]: [10, 11, 9],
};

class SpatialGrid {
  constructor(cellSize = 32) {
    this.cellSize = cellSize;
    this.cells = new Map();
  }

  _key(cx, cy) {
    return `${cx},${cy}`;
  }

  insert(obj) {
    const hb = obj.hitbox;
    if (!hb) return;
    const minX = Math.floor(hb.x / this.cellSize);
    const maxX = Math.floor((hb.x + hb.w) / this.cellSize);
    const minY = Math.floor(hb.y / this.cellSize);
    const maxY = Math.floor((hb.y + hb.h) / this.cellSize);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const k = this._key(cx, cy);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(obj);
      }
    }
  }

  remove(obj) {
    const hb = obj.hitbox;
    if (!hb) return;
    const minX = Math.floor(hb.x / this.cellSize);
    const maxX = Math.floor((hb.x + hb.w) / this.cellSize);
    const minY = Math.floor(hb.y / this.cellSize);
    const maxY = Math.floor((hb.y + hb.h) / this.cellSize);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const list = this.cells.get(this._key(cx, cy));
        if (!list) continue;
        const idx = list.indexOf(obj);
        if (idx !== -1) list.splice(idx, 1);
      }
    }
  }

  query(x, y, w, h) {
    const minX = Math.floor(x / this.cellSize);
    const maxX = Math.floor((x + w) / this.cellSize);
    const minY = Math.floor(y / this.cellSize);
    const maxY = Math.floor((y + h) / this.cellSize);
    const results = [];
    const seen = new Set();
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const list = this.cells.get(this._key(cx, cy));
        if (!list) continue;
        for (const obj of list) {
          if (!seen.has(obj)) {
            seen.add(obj);
            results.push(obj);
          }
        }
      }
    }
    return results;
  }
}

export class ChunkManager {
  constructor(seed, sprites) {
    this.seed = seed;
    this.sprites = sprites;
    this.chunks = new Map();
    this.edits = new Map();
  }

  _chunkKey(cx, cy) {
    return `${cx},${cy}`;
  }

  getTileInfo(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) {
      return { biome: BIOME.OCEAN, tile: TILE_TYPE.DEEP_WATER };
    }
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    const chunk = this.chunks.get(this._chunkKey(cx, cy));
    if (chunk) {
      const lx = tx - cx * CHUNK_TILES;
      const ly = ty - cy * CHUNK_TILES;
      const idx = ly * CHUNK_TILES + lx;
      return { biome: chunk.biomes[idx], tile: chunk.tiles[idx] };
    }
    return sampleWorldTile(tx, ty, this.seed);
  }

  getOrCreateChunk(cx, cy) {
    const key = this._chunkKey(cx, cy);
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;
    chunk = this._generateChunk(cx, cy);
    this.chunks.set(key, chunk);
    return chunk;
  }

  _generateChunk(cx, cy) {
    const tiles = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const variants = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const biomes = new Array(CHUNK_TILES * CHUNK_TILES);
    const objects = [];
    const grid = new SpatialGrid(32);

    const baseTx = cx * CHUNK_TILES;
    const baseTy = cy * CHUNK_TILES;

    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = baseTx + lx;
        const ty = baseTy + ly;
        const idx = ly * CHUNK_TILES + lx;
        const info = sampleWorldTile(tx, ty, this.seed);
        tiles[idx] = info.tile;
        biomes[idx] = info.biome;
        // 8 variants for seamless biome ground/path
        variants[idx] = Math.floor(hash2D(tx, ty, this.seed + 777) * 8);
      }
    }

    const occupiedTiles = new Set();
    const markFootprint = (tx, ty, rx, ry) => {
      for (let oy = -ry; oy <= ry; oy++) {
        for (let ox = -rx; ox <= rx; ox++) {
          occupiedTiles.add(`${tx + ox},${ty + oy}`);
        }
      }
    };

    // 0. Sparse Biome Buildings (at most 1 per chunk, only on flat dry inland tiles)
    const bldgRoll = hash2D(cx, cy, this.seed + 3101);
    const centerLx = 4 + Math.floor(hash2D(cx, cy, this.seed + 3102) * 8);
    const centerLy = 4 + Math.floor(hash2D(cx, cy, this.seed + 3103) * 8);
    const cIdx = centerLy * CHUNK_TILES + centerLx;
    const cBiome = biomes[cIdx];
    const bldgPool = BIOME_BUILDINGS[cBiome];
    const bldgChance =
      cBiome === BIOME.INDUSTRIAL || cBiome === BIOME.ABANDONED ? 0.42 :
      cBiome === BIOME.GRASSLANDS || cBiome === BIOME.SNOW ? 0.24 : 0.18;

    if (bldgPool && bldgRoll < bldgChance) {
      const bTx = baseTx + centerLx;
      const bTy = baseTy + centerLy;
      // Verify 5x5 area is dry land
      let clearDry = true;
      for (let oy = -2; oy <= 2 && clearDry; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const t = sampleWorldTile(bTx + ox, bTy + oy, this.seed).tile;
          if (t <= TILE_TYPE.SAND) clearDry = false;
        }
      }
      if (clearDry) {
        const bKey = bldgPool[Math.floor(hash2D(cx, cy, this.seed + 3104) * bldgPool.length)];
        const bldg = makeBuildingObject(bTx, bTy, bKey);
        objects.push(bldg);
        grid.insert(bldg);
        markFootprint(bTx, bTy, 3, 3);

        // Place a light source (campfire, brazier, or standing lamp) near the building entrance
        const lampTx = bTx + 2;
        const lampTy = bTy + 2;
        const lightKey =
          cBiome === BIOME.INDUSTRIAL || cBiome === BIOME.ABANDONED
            ? 'standing_lamp'
            : hash2D(cx, cy, this.seed + 3105) < 0.55 ? 'campfire' : 'brazier';
        const lightObj = makeBrazierObject(lampTx, lampTy, lightKey);
        objects.push(lightObj);
        grid.insert(lightObj);
        occupiedTiles.add(`${lampTx},${lampTy}`);
      }
    }

    // 1. Jittered 3x3 tree placement
    const treeCellSize = 3;
    const startCellX = Math.floor(baseTx / treeCellSize);
    const endCellX = Math.floor((baseTx + CHUNK_TILES - 1) / treeCellSize);
    const startCellY = Math.floor(baseTy / treeCellSize);
    const endCellY = Math.floor((baseTy + CHUNK_TILES - 1) / treeCellSize);

    for (let mcy = startCellY; mcy <= endCellY; mcy++) {
      for (let mcx = startCellX; mcx <= endCellX; mcx++) {
        const jx = Math.floor(hash2D(mcx, mcy, this.seed + 1201) * treeCellSize);
        const jy = Math.floor(hash2D(mcx, mcy, this.seed + 1202) * treeCellSize);
        const tx = mcx * treeCellSize + jx;
        const ty = mcy * treeCellSize + jy;
        if (tx < baseTx || tx >= baseTx + CHUNK_TILES || ty < baseTy || ty >= baseTy + CHUNK_TILES) {
          continue;
        }
        if (occupiedTiles.has(`${tx},${ty}`)) continue;

        const idx = (ty - baseTy) * CHUNK_TILES + (tx - baseTx);
        const tile = tiles[idx];
        const biome = biomes[idx];
        if (tile <= TILE_TYPE.SAND || tile === TILE_TYPE.BIOME_PATH) continue;

        const densityRoll = hash2D(mcx, mcy, this.seed + 1203);
        const treeChance =
          biome === BIOME.DENSE_FOREST ? 0.62 :
          biome === BIOME.SWAMP ? 0.36 :
          biome === BIOME.SNOW ? 0.34 :
          biome === BIOME.GRASSLANDS ? 0.14 :
          biome === BIOME.ABANDONED ? 0.14 :
          biome === BIOME.INDUSTRIAL ? 0.06 : 0;

        if (densityRoll < treeChance) {
          const nearWater =
            sampleWorldTile(tx - 1, ty, this.seed).tile <= TILE_TYPE.SHALLOW_WATER ||
            sampleWorldTile(tx + 1, ty, this.seed).tile <= TILE_TYPE.SHALLOW_WATER ||
            sampleWorldTile(tx, ty - 1, this.seed).tile <= TILE_TYPE.SHALLOW_WATER ||
            sampleWorldTile(tx, ty + 1, this.seed).tile <= TILE_TYPE.SHALLOW_WATER;
          if (!nearWater) {
            const pool = BIOME_TREES[biome] || [0, 2];
            const vRoll = hash2D(tx, ty, this.seed + 1204);
            const treeIdx = pool[Math.floor(vRoll * pool.length)];
            const obj =
              treeIdx === 10 || treeIdx === 11
                ? makeDeadTreeObject(tx, ty, treeIdx === 11)
                : makeTreeObject(tx, ty, treeIdx);
            objects.push(obj);
            grid.insert(obj);
            occupiedTiles.add(`${tx},${ty}`);
          }
        }
      }
    }

    // 2. Props, rocks, bushes, driftwood, campfires, and harvestable plants
    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = baseTx + lx;
        const ty = baseTy + ly;
        if (occupiedTiles.has(`${tx},${ty}`)) continue;

        const idx = ly * CHUNK_TILES + lx;
        const tile = tiles[idx];
        const biome = biomes[idx];

        const roll = hash2D(tx, ty, this.seed + 1501);
        const subRoll = hash2D(tx, ty, this.seed + 1502);

        // Lily pads in shallow swamp/coast water
        if (tile === TILE_TYPE.SHALLOW_WATER) {
          if (roll < 0.03) {
            objects.push(makePlantObject(tx, ty, 'lily_pad'));
          }
          continue;
        }
        if (tile === TILE_TYPE.DEEP_WATER) continue;

        if (tile === TILE_TYPE.SAND) {
          if (roll < 0.025) {
            const dw = makeDriftwoodObject(tx, ty);
            objects.push(dw);
            grid.insert(dw);
          } else if (roll < 0.045) {
            const rock = makeRockObject(tx, ty, Math.floor(subRoll * 3));
            objects.push(rock);
            grid.insert(rock);
          } else if (roll < 0.075) {
            objects.push(makePlantObject(tx, ty, 'reeds'));
          }
          continue;
        }

        // Biome props & vehicles
        const propPool = BIOME_PROPS[biome];
        const propChance =
          biome === BIOME.INDUSTRIAL || biome === BIOME.ABANDONED ? 0.028 : 0.006;
        if (propPool && roll < propChance && tile !== TILE_TYPE.BIOME_PATH) {
          const propKey = propPool[Math.floor(subRoll * propPool.length)];
          const prop = makePropObject(tx, ty, propKey);
          objects.push(prop);
          grid.insert(prop);
          occupiedTiles.add(`${tx},${ty}`);
          continue;
        }

        // Campfires / standing lamps along paths
        if (tile === TILE_TYPE.BIOME_PATH && roll < 0.012) {
          const lightKey =
            biome === BIOME.INDUSTRIAL || biome === BIOME.ABANDONED
              ? 'standing_lamp'
              : subRoll < 0.55 ? 'campfire' : 'brazier';
          const lightObj = makeBrazierObject(tx, ty, lightKey);
          objects.push(lightObj);
          grid.insert(lightObj);
          continue;
        }

        if (tile === TILE_TYPE.BIOME_PATH) continue;

        if (roll < 0.036 && (biome === BIOME.DENSE_FOREST || biome === BIOME.SNOW)) {
          const boulder = makeBoulderObject(tx, ty);
          objects.push(boulder);
          grid.insert(boulder);
        } else if (roll < 0.052) {
          const rock = makeRockObject(tx, ty, Math.floor(subRoll * 3));
          objects.push(rock);
          grid.insert(rock);
        } else if (roll < 0.062 && (biome === BIOME.DENSE_FOREST || biome === BIOME.SWAMP)) {
          const log = makeMossyLogObject(tx, ty);
          objects.push(log);
          grid.insert(log);
        } else if (roll < 0.090 && (biome === BIOME.DENSE_FOREST || biome === BIOME.GRASSLANDS)) {
          const bush = makeBushObject(tx, ty, subRoll < 0.65, biome === BIOME.GRASSLANDS && subRoll > 0.75);
          objects.push(bush);
          grid.insert(bush);
        } else if (roll < 0.16 && biome !== BIOME.INDUSTRIAL) {
          if (biome === BIOME.GRASSLANDS) {
            const subtype = subRoll < 0.55 ? 'flower' : 'grass_tall';
            objects.push(makePlantObject(tx, ty, subtype, Math.floor(subRoll * 4)));
          } else if (biome === BIOME.SWAMP) {
            const subtype = subRoll < 0.5 ? 'reeds' : subRoll < 0.8 ? 'mushroom' : 'toadstool';
            objects.push(makePlantObject(tx, ty, subtype, Math.floor(subRoll * 4)));
          } else if (biome === BIOME.SNOW) {
            if (subRoll < 0.35) objects.push(makePlantObject(tx, ty, 'grass_tall', 0));
          } else {
            const subtype =
              subRoll < 0.35 ? 'fern' : subRoll < 0.65 ? 'grass_tall' : subRoll < 0.85 ? 'mushroom' : 'toadstool';
            objects.push(makePlantObject(tx, ty, subtype, Math.floor(subRoll * 4)));
          }
        }
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = CHUNK_PX;
    canvas.height = CHUNK_PX;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const chunk = { cx, cy, tiles, variants, biomes, objects, grid, canvas, ctx, dirty: true, hasWater: false };
    this._renderChunkGround(chunk);
    return chunk;
  }

  _renderChunkGround(chunk) {
    const { ctx, tiles, variants, biomes, cx, cy } = chunk;
    ctx.clearRect(0, 0, CHUNK_PX, CHUNK_PX);
    chunk.hasWater = false;

    const baseTx = cx * CHUNK_TILES;
    const baseTy = cy * CHUNK_TILES;

    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const idx = ly * CHUNK_TILES + lx;
        const tile = tiles[idx];
        const variant = variants[idx];
        const biome = biomes[idx];
        const dx = lx * TILE_SIZE;
        const dy = ly * TILE_SIZE;

        if (tile === TILE_TYPE.DEEP_WATER || tile === TILE_TYPE.SHALLOW_WATER) {
          chunk.hasWater = true;
          continue;
        }

        if (tile === TILE_TYPE.SAND) {
          const arr = this.sprites.terrain?.beach || this.sprites.sand;
          ctx.drawImage(arr[variant % arr.length], dx, dy);
          continue;
        }

        if (tile === TILE_TYPE.MUD) {
          const arr = this.sprites.terrain?.mud;
          if (arr) ctx.drawImage(arr[variant % arr.length], dx, dy);
          else if (this.sprites.tileMud) ctx.drawImage(this.sprites.tileMud, dx, dy);
          continue;
        }

        const biomeSheet = this.sprites.biomes?.[biome] || this.sprites.biomes?.dense_forest;

        if (tile === TILE_TYPE.BIOME_PATH) {
          if (biomeSheet?.path) {
            ctx.drawImage(biomeSheet.path[variant % biomeSheet.path.length], dx, dy);
          } else {
            ctx.drawImage(this.sprites.dirt[variant % this.sprites.dirt.length], dx, dy);
          }
          continue;
        }

        // Standard biome ground (8 seamless variants)
        if (biomeSheet?.ground) {
          ctx.drawImage(biomeSheet.ground[variant % biomeSheet.ground.length], dx, dy);
        } else {
          ctx.drawImage(this.sprites.forestGrass[variant % this.sprites.forestGrass.length], dx, dy);
        }

        // Subtle biome-specific ground decal (Row 2) on ~7% of empty ground tiles
        const tx = baseTx + lx;
        const ty = baseTy + ly;
        const decalRoll = hash2D(tx, ty, this.seed + 2209);
        if (biomeSheet && decalRoll < 0.065) {
          const isFlora = decalRoll < 0.04;
          const pool = isFlora ? biomeSheet.flora : biomeSheet.rocks;
          if (pool && pool.length > 0) {
            const dIdx = Math.floor(hash2D(tx, ty, this.seed + 2210) * pool.length);
            ctx.drawImage(pool[dIdx], dx, dy);
          }
        }
      }
    }
    chunk.dirty = false;
  }

  updateActiveChunks(camX, camY, viewW, viewH) {
    const minCx = Math.max(0, Math.floor(camX / CHUNK_PX) - 1);
    const maxCx = Math.min(WORLD_CHUNKS - 1, Math.floor((camX + viewW) / CHUNK_PX) + 1);
    const minCy = Math.max(0, Math.floor(camY / CHUNK_PX) - 1);
    const maxCy = Math.min(WORLD_CHUNKS - 1, Math.floor((camY + viewH) / CHUNK_PX) + 1);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        this.getOrCreateChunk(cx, cy);
      }
    }

    for (const [key, chunk] of this.chunks.entries()) {
      if (chunk.cx < minCx - 4 || chunk.cx > maxCx + 4 || chunk.cy < minCy - 4 || chunk.cy > maxCy + 4) {
        this.chunks.delete(key);
      }
    }
  }

  updateObjects(dt) {
    for (const chunk of this.chunks.values()) {
      for (const obj of chunk.objects) {
        if (obj.hitFlash > 0) obj.hitFlash = Math.max(0, obj.hitFlash - dt);
        if (obj.shakeTimer > 0) obj.shakeTimer = Math.max(0, obj.shakeTimer - dt);

        if (obj.type === 'bush' && !obj.hasBerries && obj.regrowTimer > 0) {
          obj.regrowTimer -= dt;
          if (obj.regrowTimer <= 0) {
            obj.hasBerries = true;
            obj.hp = obj.maxHp;
          }
        } else if (obj.type === 'stump' && obj.regrowTimer > 0) {
          obj.regrowTimer -= dt;
          if (obj.regrowTimer <= 0) {
            chunk.grid.remove(obj);
            obj.type = 'sapling';
            obj.hitbox = null;
            obj.shadow = null;
            obj.hp = 5;
            obj.maxHp = 5;
            obj.regrowTimer = 35;
          }
        } else if (obj.type === 'sapling' && obj.regrowTimer > 0) {
          obj.regrowTimer -= dt;
          if (obj.regrowTimer <= 0) {
            const grown = makeTreeObject(obj.tx, obj.ty, obj.variant || 0);
            Object.assign(obj, grown);
            chunk.grid.insert(obj);
          }
        }
      }
    }
  }

  getObjectAtTile(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return null;
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    const chunk = this.chunks.get(this._chunkKey(cx, cy));
    if (!chunk) return null;
    return chunk.objects.find((o) => o.tx === tx && o.ty === ty && !o.indestructible) || null;
  }

  damageObject(obj, damage, effects) {
    if (!obj || obj.indestructible) return false;
    obj.hitFlash = 0.09;
    obj.shakeTimer = 0.12;

    if (obj.type === 'bush' && obj.hasBerries) {
      obj.hasBerries = false;
      obj.regrowTimer = 45;
      const count = 1 + (Math.random() < 0.5 ? 1 : 0);
      effects.spawnDrop(obj.tx * TILE_SIZE + 8, obj.ty * TILE_SIZE + 8, 'berries', count);
      effects.spawnHitParticles(obj.tx * TILE_SIZE + 8, obj.ty * TILE_SIZE + 8, 'bush');
      return true;
    }

    obj.hp -= damage;
    effects.spawnHitParticles(obj.tx * TILE_SIZE + 8, obj.ty * TILE_SIZE + 8, obj.type);

    if (obj.hp <= 0) {
      const cx = Math.floor(obj.tx / CHUNK_TILES);
      const cy = Math.floor(obj.ty / CHUNK_TILES);
      const chunk = this.chunks.get(this._chunkKey(cx, cy));
      spawnDropsForObject(obj, effects);

      if (obj.type === 'tree') {
        if (chunk) chunk.grid.remove(obj);
        convertTreeToStump(obj);
        if (chunk) chunk.grid.insert(obj);
      } else if (chunk) {
        chunk.grid.remove(obj);
        const idx = chunk.objects.indexOf(obj);
        if (idx !== -1) chunk.objects.splice(idx, 1);
      }
      return true;
    }
    return false;
  }

  applyNetworkState(tx, ty, state, effects = null) {
    const obj = this.getObjectAtTile(tx, ty);
    if (!obj) return;
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    const chunk = this.chunks.get(this._chunkKey(cx, cy));
    if (effects) effects.spawnHitParticles(tx * TILE_SIZE + 8, ty * TILE_SIZE + 8, obj.type);

    if (state === 'picked' && obj.type === 'bush') {
      obj.hasBerries = false;
      obj.regrowTimer = 45;
    } else if (state === 'stump' && obj.type === 'tree') {
      if (chunk) chunk.grid.remove(obj);
      convertTreeToStump(obj);
      if (chunk) chunk.grid.insert(obj);
    } else if (state === 'destroyed') {
      if (chunk) {
        chunk.grid.remove(obj);
        const idx = chunk.objects.indexOf(obj);
        if (idx !== -1) chunk.objects.splice(idx, 1);
      }
    } else {
      obj.hitFlash = 0.09;
      obj.shakeTimer = 0.12;
    }
  }

  isSolidAt(x, y, w, h) {
    if (x < 0 || y < 0 || x + w > WORLD_PX || y + h > WORLD_PX) return true;
    const leftTile = Math.floor(x / TILE_SIZE);
    const rightTile = Math.floor((x + w - 0.01) / TILE_SIZE);
    const topTile = Math.floor(y / TILE_SIZE);
    const bottomTile = Math.floor((y + h - 0.01) / TILE_SIZE);

    for (let ty = topTile; ty <= bottomTile; ty++) {
      for (let tx = leftTile; tx <= rightTile; tx++) {
        const info = this.getTileInfo(tx, ty);
        if (info.tile === TILE_TYPE.DEEP_WATER || info.tile === TILE_TYPE.SHALLOW_WATER) return true;
      }
    }

    const minCx = Math.max(0, Math.floor(x / CHUNK_PX));
    const maxCx = Math.min(WORLD_CHUNKS - 1, Math.floor((x + w) / CHUNK_PX));
    const minCy = Math.max(0, Math.floor(y / CHUNK_PX));
    const maxCy = Math.min(WORLD_CHUNKS - 1, Math.floor((y + h) / CHUNK_PX));

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.getOrCreateChunk(cx, cy);
        for (const obj of chunk.grid.query(x, y, w, h)) {
          const hb = obj.hitbox;
          if (hb && x < hb.x + hb.w && x + w > hb.x && y < hb.y + hb.h && y + h > hb.y) return true;
        }
      }
    }
    return false;
  }

  drawGround(ctx, camX, camY, viewW, viewH, animTime) {
    const minCx = Math.max(0, Math.floor(camX / CHUNK_PX));
    const maxCx = Math.min(WORLD_CHUNKS - 1, Math.floor((camX + viewW) / CHUNK_PX));
    const minCy = Math.max(0, Math.floor(camY / CHUNK_PX));
    const maxCy = Math.min(WORLD_CHUNKS - 1, Math.floor((camY + viewH) / CHUNK_PX));
    const waterFrame = Math.floor(animTime * 2.2) % this.sprites.shallowWater.length;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.getOrCreateChunk(cx, cy);
        const chunkScreenX = cx * CHUNK_PX - camX;
        const chunkScreenY = cy * CHUNK_PX - camY;

        if (chunk.hasWater) {
          const baseTx = cx * CHUNK_TILES;
          const baseTy = cy * CHUNK_TILES;
          for (let ly = 0; ly < CHUNK_TILES; ly++) {
            for (let lx = 0; lx < CHUNK_TILES; lx++) {
              const tile = chunk.tiles[ly * CHUNK_TILES + lx];
              if (tile !== TILE_TYPE.DEEP_WATER && tile !== TILE_TYPE.SHALLOW_WATER) continue;
              const dx = chunkScreenX + lx * TILE_SIZE;
              const dy = chunkScreenY + ly * TILE_SIZE;
              if (dx + TILE_SIZE < 0 || dy + TILE_SIZE < 0 || dx > viewW || dy > viewH) continue;

              const sprite =
                tile === TILE_TYPE.DEEP_WATER
                  ? this.sprites.deepWater[waterFrame]
                  : this.sprites.shallowWater[waterFrame];
              ctx.drawImage(sprite, dx, dy);

              if (tile === TILE_TYPE.SHALLOW_WATER) {
                const tx = baseTx + lx;
                const ty = baseTy + ly;
                const upLand = this.getTileInfo(tx, ty - 1).tile > TILE_TYPE.SHALLOW_WATER;
                const downLand = this.getTileInfo(tx, ty + 1).tile > TILE_TYPE.SHALLOW_WATER;
                const leftLand = this.getTileInfo(tx - 1, ty).tile > TILE_TYPE.SHALLOW_WATER;
                const rightLand = this.getTileInfo(tx + 1, ty).tile > TILE_TYPE.SHALLOW_WATER;
                if (upLand) {
                  ctx.fillStyle = '#332922';
                  ctx.fillRect(dx, dy, TILE_SIZE, 2);
                  ctx.fillStyle = '#9bd4eb';
                  ctx.fillRect(dx, dy + 2, TILE_SIZE, 1);
                }
                if (downLand) {
                  ctx.fillStyle = '#332922';
                  ctx.fillRect(dx, dy + TILE_SIZE - 2, TILE_SIZE, 2);
                  ctx.fillStyle = '#7bbad6';
                  ctx.fillRect(dx, dy + TILE_SIZE - 3, TILE_SIZE, 1);
                }
                if (leftLand) {
                  ctx.fillStyle = '#332922';
                  ctx.fillRect(dx, dy, 2, TILE_SIZE);
                  ctx.fillStyle = '#9bd4eb';
                  ctx.fillRect(dx + 2, dy, 1, TILE_SIZE);
                }
                if (rightLand) {
                  ctx.fillStyle = '#332922';
                  ctx.fillRect(dx + TILE_SIZE - 2, dy, 2, TILE_SIZE);
                  ctx.fillStyle = '#7bbad6';
                  ctx.fillRect(dx + TILE_SIZE - 3, dy, 1, TILE_SIZE);
                }
              }
            }
          }
        }
        if (chunk.dirty) this._renderChunkGround(chunk);
        ctx.drawImage(chunk.canvas, chunkScreenX, chunkScreenY);
      }
    }
  }

  getVisibleObjects(camX, camY, viewW, viewH) {
    const pad = 72;
    const minCx = Math.max(0, Math.floor((camX - pad) / CHUNK_PX));
    const maxCx = Math.min(WORLD_CHUNKS - 1, Math.floor((camX + viewW + pad) / CHUNK_PX));
    const minCy = Math.max(0, Math.floor((camY - pad) / CHUNK_PX));
    const maxCy = Math.min(WORLD_CHUNKS - 1, Math.floor((camY + viewH + pad) / CHUNK_PX));

    const visible = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.getOrCreateChunk(cx, cy);
        for (const obj of chunk.objects) {
          if (
            obj.x + obj.width >= camX - pad &&
            obj.x <= camX + viewW + pad &&
            obj.y + obj.height >= camY - pad &&
            obj.y <= camY + viewH + pad
          ) {
            visible.push(obj);
          }
        }
      }
    }
    return visible;
  }

  _getObjectSprite(obj) {
    if (obj.type === 'tree') return this.sprites.trees[obj.variant % this.sprites.trees.length];
    if (obj.type === 'dead_tree') {
      return obj.burned ? (this.sprites.burnedTree || this.sprites.deadTree) : (this.sprites.deadTree || this.sprites.trees[0]);
    }
    if (obj.type === 'boulder') return this.sprites.boulderMoss || this.sprites.rock;
    if (obj.type === 'brazier') {
      return this.sprites.buildables?.[obj.subtype] || this.sprites.brazier;
    }
    if (obj.type === 'building') {
      return this.sprites.buildings?.[obj.subtype] || null;
    }
    if (obj.type === 'prop') {
      return this.sprites.props?.[obj.subtype] || null;
    }
    if (obj.type === 'log_mossy') return this.sprites.logMossy || this.sprites.driftwood;
    if (obj.type === 'stump') return this.sprites.stump;
    if (obj.type === 'sapling') return this.sprites.sapling;
    if (obj.type === 'rock') {
      const rocks = [this.sprites.rock, this.sprites.rockSmall || this.sprites.rock, this.sprites.rockMoss || this.sprites.rock];
      return rocks[(obj.variant || 0) % rocks.length];
    }
    if (obj.type === 'bush') {
      if (obj.autumn && this.sprites.bushAutumn) return this.sprites.bushAutumn;
      return obj.hasBerries ? this.sprites.bushBerries : (this.sprites.bushBare || this.sprites.bushPlain);
    }
    if (obj.type === 'driftwood') return this.sprites.driftwood;
    if (obj.type === 'plant') {
      if (obj.subtype === 'fern') return this.sprites.fern;
      if (obj.subtype === 'grass_tall') return this.sprites.grassTall;
      if (obj.subtype === 'reeds') return this.sprites.reeds;
      if (obj.subtype === 'lily_pad') return this.sprites.lilyPad || this.sprites.reeds;
      if (obj.subtype === 'mushroom') return this.sprites.mushroom;
      if (obj.subtype === 'toadstool') return this.sprites.toadstool;
      if (obj.subtype === 'flower') return this.sprites.flowers[(obj.variant || 0) % this.sprites.flowers.length];
    }
    return null;
  }

  drawObject(ctx, obj, camX, camY) {
    const jx = obj.shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 2) : 0;
    const dx = Math.round(obj.x - camX) + jx;
    const dy = Math.round(obj.y - camY);

    if (obj.shadow) {
      ctx.save();
      ctx.fillStyle = 'rgba(6, 10, 14, 0.36)';
      ctx.beginPath();
      ctx.ellipse(dx + obj.shadow.ox, dy + obj.shadow.oy, obj.shadow.rx, obj.shadow.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const sprite = this._getObjectSprite(obj);
    if (sprite) {
      if (obj.type === 'brazier') {
        const cx = dx + 16;
        const cy = dy + 18;
        const r = obj.lightRadius || 56;
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
        grad.addColorStop(0, obj.lightMask === 'lamp' ? 'rgba(255, 232, 165, 0.34)' : 'rgba(255, 178, 76, 0.38)');
        grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = grad;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.restore();
      }
      ctx.drawImage(sprite, dx, dy);
      if (obj.hitFlash > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.65;
        ctx.drawImage(sprite, dx, dy);
        ctx.restore();
      }
    }
  }
}
