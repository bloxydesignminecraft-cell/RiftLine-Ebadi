/**
 * Minimal tile & biome constants retained for custom maps, footsteps, and HUD labels.
 * Legacy procedural survival world (chunks.js / noise.js / objects.js) has been removed.
 */
export const TILE_SIZE = 16;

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
