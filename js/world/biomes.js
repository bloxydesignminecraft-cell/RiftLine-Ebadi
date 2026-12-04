import { fbm2D, hash2D } from './noise.js?v=5';

export const TILE_SIZE = 16;
export const CHUNK_TILES = 16;
export const WORLD_TILES = 384; // 24 x 24 chunks = 6144 x 6144 px

export const BIOME = {
  OCEAN: 'ocean',
  COAST: 'coast',
  MEADOW: 'meadow',
  FOREST: 'forest',
};

export const TILE_TYPE = {
  DEEP_WATER: 0,
  SHALLOW_WATER: 1,
  SAND: 2,
  MEADOW_GRASS: 3,
  FOREST_GRASS: 4,
  DIRT: 5,
  MOSS_GROUND: 6,
  LEAVES_GROUND: 7,
  MUD: 8,
  BRIDGE: 9,
};

export const BIOME_COLORS = {
  ocean: '#122940',
  coast: '#8c7e5d',
  meadow: '#2f5e36',
  forest: '#1b3823',
};

/**
 * Samples deterministic elevation, moisture, temperature, biome, and ground tile
 * at world tile coordinates (tx, ty).
 */
export function sampleWorldTile(tx, ty, seed) {
  const half = WORLD_TILES / 2;
  const nx = (tx - half) / half; // -1 .. 1
  const ny = (ty - half) / half;

  // Domain warp for organic coastline & biome borders
  const warpX = (fbm2D(tx * 0.015, ty * 0.015, seed + 11, 2) - 0.5) * 0.28;
  const warpY = (fbm2D(tx * 0.015, ty * 0.015, seed + 29, 2) - 0.5) * 0.28;
  const dist = Math.hypot(nx + warpX, ny + warpY);

  // Island falloff: guaranteed deep ocean near world boundary
  const baseElev = fbm2D(tx * 0.018, ty * 0.018, seed + 101, 4);
  const falloff = Math.pow(Math.max(0, dist), 2.1) * 0.85;
  const elevation = baseElev - falloff;

  const moisture = fbm2D(tx * 0.014, ty * 0.014, seed + 202, 3);
  const temperature = fbm2D(tx * 0.012, ty * 0.012, seed + 303, 3);
  const dither = (hash2D(tx, ty, seed + 404) - 0.5) * 0.045;

  // River / creek carving on land
  const riverNoise = Math.abs(fbm2D(tx * 0.016, ty * 0.016, seed + 505, 3) - 0.5);
  const isRiver = elevation > 0.22 && riverNoise < 0.014;

  let biome = BIOME.FOREST;
  let tile = TILE_TYPE.FOREST_GRASS;

  if (elevation < 0.14) {
    biome = BIOME.OCEAN;
    tile = TILE_TYPE.DEEP_WATER;
  } else if (elevation < 0.20 || isRiver) {
    biome = BIOME.COAST;
    tile = TILE_TYPE.SHALLOW_WATER;
  } else if (elevation < 0.265 + dither * 0.4) {
    biome = BIOME.COAST;
    tile = TILE_TYPE.SAND;
  } else {
    // Smooth blended transition between Bloom Meadows and Whisper Forest
    const forestScore = moisture + (0.55 - temperature) * 0.3 + dither;
    if (forestScore < 0.51) {
      biome = BIOME.MEADOW;
      tile = TILE_TYPE.MEADOW_GRASS;
    } else {
      biome = BIOME.FOREST;
      tile = TILE_TYPE.FOREST_GRASS;
    }
  }

  // Subtle dirt/stepping-stone trails & natural forest patches (moss, fallen leaves, mud)
  if (
    (tile === TILE_TYPE.FOREST_GRASS || tile === TILE_TYPE.MEADOW_GRASS) &&
    riverNoise >= 0.014 &&
    riverNoise < 0.023 &&
    moisture > 0.40
  ) {
    tile = TILE_TYPE.DIRT;
  } else if (tile === TILE_TYPE.FOREST_GRASS) {
    const patch = fbm2D(tx * 0.055, ty * 0.055, seed + 613, 2);
    if (patch > 0.64) tile = TILE_TYPE.MOSS_GROUND;
    else if (patch < 0.34) tile = TILE_TYPE.LEAVES_GROUND;
    else if (riverNoise >= 0.014 && riverNoise < 0.028 && moisture > 0.56) tile = TILE_TYPE.MUD;
  }

  return { biome, tile, elevation, moisture, temperature };
}

/**
 * Finds a guaranteed dry land spawn near the southern/eastern coast or central clearing.
 */
export function findSafeSpawn(seed) {
  const center = Math.floor(WORLD_TILES / 2);
  // Search outward in a spiral for a dry meadow/coast/forest tile
  for (let radius = 0; radius < 120; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const tx = center + dx;
        const ty = center + dy;
        const info = sampleWorldTile(tx, ty, seed);
        if (
          info.tile === TILE_TYPE.MEADOW_GRASS ||
          info.tile === TILE_TYPE.SAND ||
          info.tile === TILE_TYPE.FOREST_GRASS
        ) {
          // Check 3x3 neighborhood is also dry
          let allDry = true;
          for (let oy = -1; oy <= 1 && allDry; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const n = sampleWorldTile(tx + ox, ty + oy, seed);
              if (n.tile === TILE_TYPE.DEEP_WATER || n.tile === TILE_TYPE.SHALLOW_WATER) {
                allDry = false;
                break;
              }
            }
          }
          if (allDry) {
            return {
              x: tx * TILE_SIZE + TILE_SIZE / 2,
              y: ty * TILE_SIZE + TILE_SIZE / 2,
            };
          }
        }
      }
    }
  }
  return { x: center * TILE_SIZE, y: center * TILE_SIZE };
}
