import { buildProceduralAtlas, createOffscreen } from './sprites_procedural.js?v=9';

const ASSET_VER = 10;

export const PLAYER_CLASSES = ['ranger', 'scout', 'medic', 'stalker'];

// Row order in 240x192 (10x8, 24x24) player sheets:
// Row 0: S, Row 1: SW, Row 2: W, Row 3: NW, Row 4: N, Row 5: NE, Row 6: E, Row 7: SE
export const DIRS_8 = ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'];

export const DIR_ALIASES = {
  down: 's',
  up: 'n',
  left: 'w',
  right: 'e',
};

export function normalizeDir(dir) {
  if (!dir) return 's';
  return DIR_ALIASES[dir] || (DIRS_8.includes(dir) ? dir : 's');
}

const REMAKE_SHEETS = {
  // 01_Player_Characters
  player_ranger: 'characters/survivor_ranger_sheet.png',
  player_scout: 'characters/survivor_scout_sheet.png',
  player_medic: 'characters/survivor_medic_sheet.png',
  player_stalker: 'characters/survivor_stalker_sheet.png',
  players_hit_death: 'characters/players_hit_death.png',
  cosmetics_and_gear: 'characters/cosmetics_and_gear.png',

  // 02_Weapons_Equipment
  weapons_icons: 'weapons/weapons_inventory_icons.png',
  weapons_drops: 'weapons/weapons_world_drops.png',
  weapons_held: 'weapons/weapons_held_topdown.png',
  weapons_anim: 'weapons/weapons_action_anim.png',
  tactical_gear: 'weapons/tactical_and_medical_gear.png',

  // 03_Items_Resources
  items_icons: 'items/items_inventory_icons.png',
  items_world: 'items/items_world_sprites.png',

  // 04_Biomes_Environment (128x64, 8x4, 16x16)
  biome_dense_forest: 'biomes/01_dense_forest_tileset.png',
  biome_swamp: 'biomes/02_swamp_tileset.png',
  biome_grasslands: 'biomes/03_grasslands_tileset.png',
  biome_snow: 'biomes/04_snowy_region_tileset.png',
  biome_industrial: 'biomes/05_industrial_zone_tileset.png',
  biome_abandoned: 'biomes/06_abandoned_zone_tileset.png',

  // 05_Terrain_Tilesets
  terrain_master: 'terrain/terrain_master_tileset.png',
  terrain_autotile: 'terrain/terrain_autotile_edges.png',

  // 06_Nature_Vegetation
  trees: 'nature/trees_collection.png',
  vegetation: 'nature/vegetation_and_rocks.png',

  // 07_Buildings_Structures
  buildings: 'buildings/buildings_exteriors.png',
  building_components: 'buildings/building_components.png',

  // 08_Buildable_Structures
  buildables: 'buildables/buildable_structures.png',

  // 09_Props_Environment_Objects
  props: 'props/props_and_vehicles.png',

  // 11_Combat_Effects_VFX
  vfx_muzzle: 'vfx/vfx_muzzle_flashes.png',
  vfx_bullets: 'vfx/vfx_bullets_tracers_casings.png',
  vfx_impacts: 'vfx/vfx_impacts_and_blood.png',
  vfx_explosions: 'vfx/vfx_explosions_fire_smoke.png',

  // 12_Weather_Lighting
  weather_particles: 'weather/weather_particles_sheet.png',
  weather_fog: 'weather/weather_fog_overlays.png',
  lighting_masks: 'weather/lighting_masks.png',

  // 13_UI_HUD
  ui_icons: 'ui/ui_icons_and_status.png',
};

export function createSpriteAtlas() {
  return buildProceduralAtlas();
}

function loadRemakeImage(relPath) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `./assets/remake/${relPath}?v=${ASSET_VER}`;
  });
}

function sliceCell(img, col, row, cellW, cellH) {
  const { canvas, ctx } = createOffscreen(cellW, cellH);
  ctx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, cellW, cellH);
  return canvas;
}

function sliceRow(img, row, cols, cellW, cellH) {
  const arr = [];
  for (let c = 0; c < cols; c++) {
    arr.push(sliceCell(img, c, row, cellW, cellH));
  }
  return arr;
}

function slicePlayerSheet(img) {
  // 240x192 => 10 cols x 8 rows of 24x24
  const sheet = {};
  for (let r = 0; r < DIRS_8.length; r++) {
    const dir = DIRS_8[r];
    sheet[dir] = {
      idle: [sliceCell(img, 0, r, 24, 24), sliceCell(img, 1, r, 24, 24)],
      walk: [
        sliceCell(img, 2, r, 24, 24),
        sliceCell(img, 3, r, 24, 24),
        sliceCell(img, 4, r, 24, 24),
        sliceCell(img, 5, r, 24, 24),
      ],
      aim: sliceCell(img, 6, r, 24, 24),
      shoot: sliceCell(img, 7, r, 24, 24),
      reload: sliceCell(img, 8, r, 24, 24),
      interact: sliceCell(img, 9, r, 24, 24),
    };
  }
  return sheet;
}

function sliceBiomeTileset(img) {
  // 128x64 => 8 cols x 4 rows of 16x16
  return {
    ground: sliceRow(img, 0, 8, 16, 16),
    path: sliceRow(img, 1, 8, 16, 16),
    flora: sliceRow(img, 2, 4, 16, 16),
    rocks: [4, 5, 6, 7].map((c) => sliceCell(img, c, 2, 16, 16)),
    structure: sliceRow(img, 3, 8, 16, 16),
  };
}

export async function loadArtAtlas(atlas) {
  const entries = Object.entries(REMAKE_SHEETS);
  const raw = {};
  await Promise.all(
    entries.map(async ([key, relPath]) => {
      raw[key] = await loadRemakeImage(relPath);
    })
  );

  atlas.remakeReady = true;
  atlas.raw = raw;

  // 1. 8-direction 24x24 Player Character Sheets (4 classes)
  atlas.playerSheets = {};
  for (const cls of PLAYER_CLASSES) {
    const img = raw[`player_${cls}`];
    if (img) {
      atlas.playerSheets[cls] = slicePlayerSheet(img);
    }
  }
  // Keep legacy atlas.player mapped to ranger for fallback safety
  if (atlas.playerSheets.ranger) {
    const r = atlas.playerSheets.ranger;
    atlas.player = {
      down: [r.s.idle[0], r.s.walk[0], r.s.walk[2]],
      up: [r.n.idle[0], r.n.walk[0], r.n.walk[2]],
      left: [r.w.idle[0], r.w.walk[0], r.w.walk[2]],
      right: [r.e.idle[0], r.e.walk[0], r.e.walk[2]],
    };
  }

  // Hit & Death sheet (144x96, 6x4, 24x24)
  if (raw.players_hit_death) {
    atlas.playerHitDeath = {};
    PLAYER_CLASSES.forEach((cls, row) => {
      atlas.playerHitDeath[cls] = {
        hitFlash: sliceCell(raw.players_hit_death, 0, row, 24, 24),
        hitRecoil: sliceCell(raw.players_hit_death, 1, row, 24, 24),
        death: [2, 3, 4, 5].map((c) => sliceCell(raw.players_hit_death, c, row, 24, 24)),
      };
    });
  }

  // 2. Terrain Master Tileset (64x304, 4x19, 16x16)
  if (raw.terrain_master) {
    const tm = raw.terrain_master;
    atlas.terrain = {
      grass: sliceRow(tm, 0, 4, 16, 16),
      dirt: sliceRow(tm, 1, 4, 16, 16),
      mud: sliceRow(tm, 2, 4, 16, 16),
      sand: sliceRow(tm, 3, 4, 16, 16),
      stone: sliceRow(tm, 4, 4, 16, 16),
      snow: sliceRow(tm, 5, 4, 16, 16),
      ice: sliceRow(tm, 6, 4, 16, 16),
      water: sliceRow(tm, 7, 4, 16, 16),
      shallowWater: sliceRow(tm, 8, 4, 16, 16),
      deepWater: sliceRow(tm, 9, 4, 16, 16),
      river: sliceRow(tm, 10, 4, 16, 16),
      beach: sliceRow(tm, 11, 4, 16, 16),
      cliffs: sliceRow(tm, 12, 4, 16, 16),
      roads: sliceRow(tm, 13, 4, 16, 16),
      woodFloor: sliceRow(tm, 14, 4, 16, 16),
      concrete: sliceRow(tm, 15, 4, 16, 16),
      metalFloor: sliceRow(tm, 16, 4, 16, 16),
      walls: sliceRow(tm, 17, 4, 16, 16),
      bridges: sliceRow(tm, 18, 4, 16, 16),
    };
    atlas.sand = atlas.terrain.beach;
    atlas.dirt = atlas.terrain.dirt;
    atlas.shallowWater = atlas.terrain.shallowWater;
    atlas.deepWater = atlas.terrain.deepWater;
    atlas.tileMud = atlas.terrain.mud[0];
  }

  // Autotile edges (64x64, 4x4, 16x16)
  if (raw.terrain_autotile) {
    atlas.autotileEdges = [];
    for (let i = 0; i < 16; i++) {
      atlas.autotileEdges.push(sliceCell(raw.terrain_autotile, i % 4, Math.floor(i / 4), 16, 16));
    }
  }

  // 3. Six Biome Tilesets (128x64, 8x4, 16x16)
  atlas.biomes = {};
  const biomeMap = {
    dense_forest: 'biome_dense_forest',
    swamp: 'biome_swamp',
    grasslands: 'biome_grasslands',
    snow: 'biome_snow',
    industrial: 'biome_industrial',
    abandoned: 'biome_abandoned',
  };
  for (const [bKey, rawKey] of Object.entries(biomeMap)) {
    if (raw[rawKey]) {
      atlas.biomes[bKey] = sliceBiomeTileset(raw[rawKey]);
    }
  }
  if (atlas.biomes.dense_forest) atlas.forestGrass = atlas.biomes.dense_forest.ground;
  if (atlas.biomes.grasslands) atlas.meadowGrass = atlas.biomes.grasslands.ground;

  // 4. Trees (192x96, 6x2, 32x48)
  if (raw.trees) {
    const t = raw.trees;
    atlas.trees = [
      sliceCell(t, 0, 0, 32, 48), // 0: Pine
      sliceCell(t, 1, 0, 32, 48), // 1: Tall Spruce
      sliceCell(t, 2, 0, 32, 48), // 2: Oak
      sliceCell(t, 3, 0, 32, 48), // 3: Dark Oak
      sliceCell(t, 4, 0, 32, 48), // 4: Birch
      sliceCell(t, 5, 0, 32, 48), // 5: Swamp Cypress
      sliceCell(t, 0, 1, 32, 48), // 6: Snowy Pine
      sliceCell(t, 1, 1, 32, 48), // 7: Autumn Maple
      sliceCell(t, 2, 1, 32, 48), // 8: Willow
      sliceCell(t, 3, 1, 32, 48), // 9: Mutated Tree
      sliceCell(t, 4, 1, 32, 48), // 10: Dead Tree
      sliceCell(t, 5, 1, 32, 48), // 11: Burned Tree
    ];
    atlas.deadTree = atlas.trees[10];
    atlas.burnedTree = atlas.trees[11];
  }

  // 5. Vegetation & Rocks (128x64, 8x4, 16x16)
  if (raw.vegetation) {
    const v = raw.vegetation;
    atlas.stump = sliceCell(v, 0, 0, 16, 16);
    atlas.sapling = sliceCell(v, 1, 0, 16, 16);
    atlas.bushPlain = sliceCell(v, 2, 0, 16, 16);
    atlas.bushBare = atlas.bushPlain;
    atlas.bushBerries = sliceCell(v, 3, 0, 16, 16);
    atlas.grassTall = sliceCell(v, 4, 0, 16, 16);
    atlas.flowers = [
      sliceCell(v, 5, 0, 16, 16), // Yellow/White Flower
      sliceCell(v, 6, 0, 16, 16), // Blue Flower
    ];
    atlas.toadstool = sliceCell(v, 7, 0, 16, 16); // Red Mushroom
    atlas.mushroom = sliceCell(v, 0, 1, 16, 16);  // Brown Mushroom
    atlas.reeds = sliceCell(v, 1, 1, 16, 16);
    atlas.lilyPad = sliceCell(v, 2, 1, 16, 16);
    atlas.rockSmall = sliceCell(v, 3, 1, 16, 16);
    atlas.rock = sliceCell(v, 4, 1, 16, 16);
    atlas.rockMoss = sliceCell(v, 5, 1, 16, 16);
    atlas.boulderMoss = sliceCell(v, 5, 1, 16, 16);
    atlas.driftwood = sliceCell(v, 6, 1, 16, 16);
    atlas.logMossy = sliceCell(v, 6, 1, 16, 16);
    atlas.roots = sliceCell(v, 7, 1, 16, 16);
    atlas.fern = sliceCell(v, 0, 2, 16, 16); // Harvestable Herb
    atlas.bushAutumn = sliceCell(v, 1, 2, 16, 16);
  }

  // 6. Buildings Exteriors (256x192, 4x3, 64x64)
  if (raw.buildings) {
    const b = raw.buildings;
    atlas.buildings = {
      wooden_cabin: sliceCell(b, 0, 0, 64, 64),
      warehouse: sliceCell(b, 1, 0, 64, 64),
      factory: sliceCell(b, 2, 0, 64, 64),
      hospital: sliceCell(b, 3, 0, 64, 64),
      gas_station: sliceCell(b, 0, 1, 64, 64),
      barracks: sliceCell(b, 1, 1, 64, 64),
      bunker: sliceCell(b, 2, 1, 64, 64),
      watchtower: sliceCell(b, 3, 1, 64, 64),
      laboratory: sliceCell(b, 0, 2, 64, 64),
      general_store: sliceCell(b, 1, 2, 64, 64),
      ruined_building: sliceCell(b, 2, 2, 64, 64),
      safe_house: sliceCell(b, 3, 2, 64, 64),
    };
  }

  // 7. Buildable Structures (224x64, 7x2, 32x32)
  if (raw.buildables) {
    const bd = raw.buildables;
    atlas.buildables = {
      wood_wall: sliceCell(bd, 0, 0, 32, 32),
      stone_wall: sliceCell(bd, 1, 0, 32, 32),
      wood_fence: sliceCell(bd, 2, 0, 32, 32),
      gate: sliceCell(bd, 3, 0, 32, 32),
      storage_chest: sliceCell(bd, 4, 0, 32, 32),
      workbench: sliceCell(bd, 5, 0, 32, 32),
      campfire: sliceCell(bd, 6, 0, 32, 32),
      brazier: sliceCell(bd, 0, 1, 32, 32),
      bed: sliceCell(bd, 1, 1, 32, 32),
      standing_lamp: sliceCell(bd, 2, 1, 32, 32),
      watchtower_small: sliceCell(bd, 3, 1, 32, 32),
      spike_trap: sliceCell(bd, 4, 1, 32, 32),
      sandbag_defense: sliceCell(bd, 5, 1, 32, 32),
      turret: sliceCell(bd, 6, 1, 32, 32),
    };
    atlas.brazier = atlas.buildables.brazier;
    atlas.campfire = atlas.buildables.campfire;
  }

  // 8. Props & Vehicles (192x128, 6x4, 32x32)
  if (raw.props) {
    const p = raw.props;
    atlas.props = {
      red_barrel: sliceCell(p, 0, 0, 32, 32),
      toxic_barrel: sliceCell(p, 1, 0, 32, 32),
      wooden_crate: sliceCell(p, 2, 0, 32, 32),
      ammo_crate: sliceCell(p, 3, 0, 32, 32),
      supply_chest: sliceCell(p, 4, 0, 32, 32),
      wooden_table: sliceCell(p, 5, 0, 32, 32),
      wooden_chair: sliceCell(p, 0, 1, 32, 32),
      wrecked_sedan: sliceCell(p, 1, 1, 32, 32),
      military_truck: sliceCell(p, 2, 1, 32, 32),
      generator: sliceCell(p, 3, 1, 32, 32),
      fuel_tank: sliceCell(p, 4, 1, 32, 32),
      utility_pole: sliceCell(p, 5, 1, 32, 32),
      survival_tent: sliceCell(p, 0, 2, 32, 32),
      tire_stack: sliceCell(p, 1, 2, 32, 32),
      barbed_barricade: sliceCell(p, 2, 2, 32, 32),
      dumpster: sliceCell(p, 3, 2, 32, 32),
      hazard_sign: sliceCell(p, 4, 2, 32, 32),
      medical_cabinet: sliceCell(p, 5, 2, 32, 32),
      lab_console: sliceCell(p, 0, 3, 32, 32),
      sandbag_pile: sliceCell(p, 1, 3, 32, 32),
      radio_dish: sliceCell(p, 2, 3, 32, 32),
      concrete_barrier: sliceCell(p, 3, 3, 32, 32),
      wooden_pallet: sliceCell(p, 4, 3, 32, 32),
      server_rack: sliceCell(p, 5, 3, 32, 32),
    };
  }

  // 9. Items Inventory Icons (160x96, 10x6, 16x16)
  if (raw.items_icons) {
    const it = raw.items_icons;
    atlas.itemIcons.wood = sliceCell(it, 0, 0, 16, 16);
    atlas.itemIcons.plank = sliceCell(it, 1, 0, 16, 16);
    atlas.itemIcons.stone = sliceCell(it, 2, 0, 16, 16);
    atlas.itemIcons.flint = sliceCell(it, 3, 0, 16, 16);
    atlas.itemIcons.scrap_metal = sliceCell(it, 6, 0, 16, 16);
    atlas.itemIcons.cloth = sliceCell(it, 0, 1, 16, 16);
    atlas.itemIcons.ammo_pack = sliceCell(it, 1, 2, 16, 16);
    atlas.itemIcons.berries = sliceCell(it, 3, 3, 16, 16);
    atlas.itemIcons.medkit = sliceCell(it, 7, 2, 16, 16);
    atlas.itemIcons.bandage = sliceCell(it, 6, 2, 16, 16);
  }
  if (raw.tactical_gear) {
    const tg = raw.tactical_gear;
    atlas.itemIcons.armor_plate = sliceCell(tg, 2, 1, 16, 16);
    if (!atlas.itemIcons.medkit) atlas.itemIcons.medkit = sliceCell(tg, 3, 0, 16, 16);
  }
  if (atlas.mushroom) atlas.itemIcons.mushroom = atlas.mushroom;
  if (atlas.toadstool) atlas.itemIcons.toadstool = atlas.toadstool;
  if (atlas.flowers?.[0]) atlas.itemIcons.flower = atlas.flowers[0];

  // 10. Weapons & Combat VFX
  // Order matches 02_Weapons_Equipment/README.md (7x2 grid)
  const WEAPON_GRID = [
    ['pistol', 0, 0, 0],
    ['revolver', 1, 0, 1],
    ['shotgun', 2, 0, 2],
    ['double_barrel', 3, 0, 3],
    ['smg', 4, 0, 4],
    ['assault_rifle', 5, 0, 5],
    ['ak_rifle', 6, 0, 6],
    ['sniper', 0, 1, 7],
    ['hunting_rifle', 1, 1, 8],
    ['bow', 2, 1, 9],
    ['crossbow', 3, 1, 10],
    ['combat_knife', 4, 1, 11],
    ['tactical_axe', 5, 1, 12],
    ['grenade', 6, 1, 13],
  ];

  atlas.weapons = {};
  for (const [id, col, row, animRow] of WEAPON_GRID) {
    const entry = {};
    if (raw.weapons_icons) {
      entry.icon = sliceCell(raw.weapons_icons, col, row, 32, 16);
      atlas.itemIcons[id] = entry.icon;
    }
    if (raw.weapons_drops) {
      entry.drop = sliceCell(raw.weapons_drops, col, row, 16, 16);
    }
    if (raw.weapons_held) {
      entry.held = sliceCell(raw.weapons_held, col, row, 16, 16);
    }
    if (raw.weapons_anim) {
      entry.anim = {
        idle: sliceCell(raw.weapons_anim, 0, animRow, 32, 16),
        fire: sliceCell(raw.weapons_anim, 1, animRow, 32, 16),
        recoil: sliceCell(raw.weapons_anim, 2, animRow, 32, 16),
        eject: sliceCell(raw.weapons_anim, 3, animRow, 32, 16),
        magOut: sliceCell(raw.weapons_anim, 4, animRow, 32, 16),
        magIn: sliceCell(raw.weapons_anim, 5, animRow, 32, 16),
        bolt: sliceCell(raw.weapons_anim, 6, animRow, 32, 16),
        mag: sliceCell(raw.weapons_anim, 7, animRow, 32, 16),
      };
    }
    atlas.weapons[id] = entry;
  }

  // Combat VFX
  atlas.vfx = {};
  if (raw.vfx_muzzle) {
    atlas.vfx.muzzle = [
      sliceRow(raw.vfx_muzzle, 0, 6, 24, 24), // Row 0: pistol/SMG
      sliceRow(raw.vfx_muzzle, 1, 6, 24, 24), // Row 1: rifle/shotgun
      sliceRow(raw.vfx_muzzle, 2, 6, 24, 24), // Row 2: plasma
    ];
  }
  if (raw.vfx_bullets) {
    atlas.vfx.tracers = sliceRow(raw.vfx_bullets, 0, 8, 16, 16);
    atlas.vfx.casings = sliceRow(raw.vfx_bullets, 2, 8, 16, 16);
  }
  if (raw.vfx_impacts) {
    atlas.vfx.impacts = {
      bullet: sliceRow(raw.vfx_impacts, 0, 6, 16, 16),
      metal: sliceRow(raw.vfx_impacts, 1, 6, 16, 16),
      wood: sliceRow(raw.vfx_impacts, 2, 6, 16, 16),
      stone: sliceRow(raw.vfx_impacts, 3, 6, 16, 16),
      blood: sliceRow(raw.vfx_impacts, 4, 6, 16, 16),
    };
  }
  if (raw.vfx_explosions) {
    atlas.vfx.explosion = sliceRow(raw.vfx_explosions, 0, 8, 32, 32);
    atlas.vfx.fire = sliceRow(raw.vfx_explosions, 1, 8, 32, 32);
    atlas.vfx.smoke = sliceRow(raw.vfx_explosions, 2, 8, 32, 32);
    atlas.vfx.muzzleSmoke = sliceRow(raw.vfx_explosions, 3, 8, 32, 32);
  }

  // 11. Weather & Lighting
  if (raw.weather_particles) {
    const wp = raw.weather_particles;
    atlas.weather = {
      rain: [0, 1, 2].map((c) => sliceCell(wp, c, 0, 32, 32)),
      stormRain: [3, 4, 5].map((c) => sliceCell(wp, c, 0, 32, 32)),
      snow: [0, 1, 2].map((c) => sliceCell(wp, c, 1, 32, 32)),
      dust: [3, 4, 5].map((c) => sliceCell(wp, c, 1, 32, 32)),
      wind: sliceRow(wp, 2, 6, 32, 32),
      lightning: sliceRow(wp, 3, 6, 32, 32),
    };
  }
  if (raw.weather_fog) {
    const wf = raw.weather_fog;
    atlas.fogOverlays = {
      light: sliceCell(wf, 0, 0, 64, 64),
      dense: sliceCell(wf, 1, 0, 64, 64),
      storm: sliceCell(wf, 2, 0, 64, 64),
      toxic: sliceCell(wf, 3, 0, 64, 64),
    };
  }
  if (raw.lighting_masks) {
    const lm = raw.lighting_masks;
    atlas.lightingMasks = {
      day: sliceCell(lm, 0, 0, 64, 64),
      dusk: sliceCell(lm, 1, 0, 64, 64),
      night: sliceCell(lm, 2, 0, 64, 64),
      campfire: sliceCell(lm, 3, 0, 64, 64),
      flashlight: sliceCell(lm, 4, 0, 64, 64),
      lamp: sliceCell(lm, 5, 0, 64, 64),
    };
  }

  return atlas;
}

export function getPlayerSprite(atlas, className, dir, state, frameIdx = 0) {
  const sheet =
    (atlas.playerSheets && (atlas.playerSheets[className] || atlas.playerSheets.ranger)) || null;
  const d = normalizeDir(dir);
  if (sheet && sheet[d]) {
    const dirFrames = sheet[d];
    if (state === 'walk') return dirFrames.walk[frameIdx % dirFrames.walk.length];
    if (state === 'interact') return dirFrames.interact;
    if (state === 'aim') return dirFrames.aim;
    if (state === 'shoot') return dirFrames.shoot;
    if (state === 'reload') return dirFrames.reload;
    return dirFrames.idle[frameIdx % dirFrames.idle.length];
  }
  // Fallback to procedural 4-dir atlas
  const legacyDir = d.includes('n') ? 'up' : d.includes('s') ? 'down' : d.includes('w') ? 'left' : 'right';
  const arr = atlas.player?.[legacyDir] || atlas.player?.down;
  return arr ? arr[frameIdx % arr.length] : null;
}

export function getItemIcon(atlas, itemId) {
  if (atlas.itemIcons && atlas.itemIcons[itemId]) {
    return atlas.itemIcons[itemId];
  }
  const { canvas, ctx } = createOffscreen(16, 16);
  ctx.fillStyle = '#c9a64b';
  ctx.fillRect(4, 4, 8, 8);
  return canvas;
}
