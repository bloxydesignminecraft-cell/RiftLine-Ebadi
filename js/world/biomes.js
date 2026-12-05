import { fbm2D, hash2D } from './noise.js?v=9';

export const TILE_SIZE = 16;
export const CHUNK_TILES = 16;
export const WORLD_TILES = 384; // 24 x 24 chunks = 6144 x 6144 px

export const BIOME = {
  OCEAN: 'ocean',
  COAST: 'coast',
  DENSE_FOREST: 'dense_forest',
  SWAMP: 'swamp',
  GRASSLANDS: 'grasslands',
  SNOW: 'snow',
  INDUSTRIAL: 'industrial',
  ABANDONED: 'abandoned',
};

export const TILE_TYPE = {
  DEEP_WATER: 0,
  SHALLOW_WATER: 1,
  SAND: 2,
  BIOME_GROUND: 3,
  BIOME_PATH: 4,
  MUD: 5,
  BRIDGE: 6,
};

export const BIOME_COLORS = {
  ocean: '#102438',
  coast: '#948665',
  dense_forest: '#1b3823',
  swamp: '#253624',
  grasslands: '#396634',
  snow: '#b9ccd6',
  industrial: '#4a4e54',
  abandoned: '#444640',
};

/**
 * Samples deterministic elevation, moisture, temperature, urbanity, biome, and ground tile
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

  const moisture = fbm2D(tx * 0.012, ty * 0.012, seed + 202, 3);
  const temperature = fbm2D(tx * 0.010, ty * 0.010, seed + 303, 3) - ny * 0.16;
  const urban = fbm2D(tx * 0.014, ty * 0.014, seed + 419, 3);
  const dither = (hash2D(tx, ty, seed + 404) - 0.5) * 0.035;

  // River / creek carving on land
  const riverNoise = Math.abs(fbm2D(tx * 0.016, ty * 0.016, seed + 505, 3) - 0.5);
  const isRiver = elevation > 0.22 && riverNoise < 0.013;

  let biome = BIOME.DENSE_FOREST;
  let tile = TILE_TYPE.BIOME_GROUND;

  if (elevation < 0.13) {
    biome = BIOME.OCEAN;
    tile = TILE_TYPE.DEEP_WATER;
  } else if (elevation < 0.19 || isRiver) {
    biome = BIOME.COAST;
    tile = TILE_TYPE.SHALLOW_WATER;
  } else if (elevation < 0.245 + dither * 0.4) {
    biome = BIOME.COAST;
    tile = TILE_TYPE.SAND;
  } else {
    if (temperature + dither < 0.34) {
      biome = BIOME.SNOW;
    } else if (urban + dither > 0.61) {
      biome = moisture > 0.50 ? BIOME.ABANDONED : BIOME.INDUSTRIAL;
    } else if (moisture + dither > 0.60) {
      biome = BIOME.SWAMP;
    } else if (moisture + dither < 0.45) {
      biome = BIOME.GRASSLANDS;
    } else {
      biome = BIOME.DENSE_FOREST;
    }
    tile = TILE_TYPE.BIOME_GROUND;
  }

  // Trails, roads, ice paths, or steel walkways
  if (tile === TILE_TYPE.BIOME_GROUND) {
    const roadNoise = Math.abs(fbm2D(tx * 0.013, ty * 0.013, seed + 887, 2) - 0.5);
    const isTrail =
      (riverNoise >= 0.013 && riverNoise < 0.022 && moisture > 0.38) ||
      roadNoise < 0.016;

    if (isTrail) {
      tile = TILE_TYPE.BIOME_PATH;
    } else if (biome === BIOME.SWAMP && riverNoise >= 0.013 && riverNoise < 0.034) {
      tile = TILE_TYPE.MUD;
    }
  }

  return { biome, tile, elevation, moisture, temperature, urban };
}

/**
 * Finds a guaranteed dry land spawn near the center of the island.
 */
export function findSafeSpawn(seed) {
  const center = Math.floor(WORLD_TILES / 2);
  for (let radius = 0; radius < 120; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const tx = center + dx;
        const ty = center + dy;
        const info = sampleWorldTile(tx, ty, seed);
        if (
          info.tile >= TILE_TYPE.SAND &&
          (info.biome === BIOME.DENSE_FOREST || info.biome === BIOME.GRASSLANDS || info.biome === BIOME.ABANDONED)
        ) {
          let allDry = true;
          for (let oy = -2; oy <= 2 && allDry; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
              const n = sampleWorldTile(tx + ox, ty + oy, seed);
              if (n.tile <= TILE_TYPE.SHALLOW_WATER) {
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
