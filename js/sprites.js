const ASSET_VER = 30;

export const PLAYER_CLASSES = ['ranger', 'scout', 'medic', 'stalker'];

// Row order in 240x192 (10x8, 24x24) player sheets:
export const DIRS_8 = ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'];

// Row order in 10x4 enemy sheets:
// Row 0: S, Row 1: W, Row 2: N, Row 3: E
const ENEMY_DIRS = ['s', 'w', 'n', 'e'];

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

function createOffscreen(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

const REMAKE_SHEETS = {
  // 01_Player_Characters
  player_ranger: 'characters/survivor_ranger_sheet.png',
  player_scout: 'characters/survivor_scout_sheet.png',
  player_medic: 'characters/survivor_medic_sheet.png',
  player_stalker: 'characters/survivor_stalker_sheet.png',
  players_hit_death: 'characters/players_hit_death.png',

  // 02_Weapons_Equipment
  weapons_icons: 'weapons/weapons_inventory_icons.png',
  weapons_drops: 'weapons/weapons_world_drops.png',
  weapons_held: 'weapons/weapons_held_topdown.png',
  tactical_gear: 'weapons/tactical_and_medical_gear.png',

  // 03_Items_Resources
  items_icons: 'items/items_inventory_icons.png',

  // 10_Animals_Enemies (Zombie sheets: 10x4, 24x24; boss 32x32)
  enemy_basic_infected: 'entities/enemy_basic_infected_sheet.png',
  enemy_fast_runner: 'entities/enemy_fast_runner_sheet.png',
  enemy_armored_juggernaut: 'entities/enemy_armored_juggernaut_sheet.png',
  enemy_armed_raider: 'entities/enemy_armed_raider_sheet.png',
  enemy_mutated_stalker: 'entities/enemy_mutated_stalker_sheet.png',
  enemy_boss_warden: 'entities/enemy_boss_warden_sheet.png',

  // 11_Combat_Effects_VFX
  vfx_muzzle: 'vfx/vfx_muzzle_flashes.png',
  vfx_bullets: 'vfx/vfx_bullets_tracers_casings.png',
  vfx_impacts: 'vfx/vfx_impacts_and_blood.png',
  vfx_explosions: 'vfx/vfx_explosions_fire_smoke.png',

  // 12_Weather_Lighting
  weather_particles: 'weather/weather_particles_sheet.png',
  weather_fog: 'weather/weather_fog_overlays.png',
  lighting_masks: 'weather/lighting_masks.png',

  // 14_Map_Navigation
  map_markers: 'map/map_markers_and_compass.png',

  // 13_UI_HUD
  ui_icons: 'ui/ui_icons_and_status.png',
};

export function createSpriteAtlas() {
  return {
    remakeReady: false,
    itemIcons: {},
    itemDrops: {},
    fallbackCache: {},
    playerSheets: {},
    playerHitDeath: {},
    enemySheets: {},
    weapons: {},
    vfx: {},
    weather: null,
    fogOverlays: null,
    lightingMasks: null,
    mapMarkers: null,
    uiIcons: {},
  };
}

function resolveRemakeUrl(relPath, withVersion = true) {
  const suffix = withVersion ? `?v=${ASSET_VER}` : '';
  try {
    return new URL(`../assets/remake/${relPath}${suffix}`, import.meta.url).href;
  } catch {
    return `./assets/remake/${relPath}${suffix}`;
  }
}

function loadRemakeImage(relPath) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      // Retry once without version query in case of proxy/cache glitch
      const retry = new Image();
      retry.onload = () => resolve(retry.naturalWidth > 0 ? retry : null);
      retry.onerror = () => resolve(null);
      retry.src = resolveRemakeUrl(relPath, false);
    };
    img.src = resolveRemakeUrl(relPath, true);
  });
}

function sliceCell(img, col, row, cellW, cellH) {
  const { canvas, ctx } = createOffscreen(cellW, cellH);
  if (!img || col * cellW >= img.naturalWidth || row * cellH >= img.naturalHeight) {
    return canvas;
  }
  ctx.drawImage(img, col * cellW, row * cellH, cellW, cellH, 0, 0, cellW, cellH);
  return canvas;
}

function hasVisiblePixels(canvas) {
  if (!canvas) return false;
  try {
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 10) return true;
    }
  } catch {
    return true;
  }
  return false;
}

function sliceRow(img, row, cols, cellW, cellH) {
  const arr = [];
  for (let c = 0; c < cols; c++) {
    arr.push(sliceCell(img, c, row, cellW, cellH));
  }
  return arr;
}

function slicePlayerSheet(img) {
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

function sliceEnemySheet(img, cellSize = 24) {
  // 10 cols x 4 rows: Rows S/W/N/E; Cols 0-1 idle, 2-3 walk, 4-5 run, 6-7 attack, 8 hit, 9 death
  const sheet = {};
  for (let r = 0; r < ENEMY_DIRS.length; r++) {
    const dir = ENEMY_DIRS[r];
    sheet[dir] = {
      idle: [sliceCell(img, 0, r, cellSize, cellSize), sliceCell(img, 1, r, cellSize, cellSize)],
      walk: [sliceCell(img, 2, r, cellSize, cellSize), sliceCell(img, 3, r, cellSize, cellSize)],
      run: [sliceCell(img, 4, r, cellSize, cellSize), sliceCell(img, 5, r, cellSize, cellSize)],
      attack: [sliceCell(img, 6, r, cellSize, cellSize), sliceCell(img, 7, r, cellSize, cellSize)],
      hit: sliceCell(img, 8, r, cellSize, cellSize),
      death: sliceCell(img, 9, r, cellSize, cellSize),
    };
  }
  return sheet;
}

/**
 * Procedural pixel-art emergency fallback icon (only used if a PNG file completely fails to download)
 * so items NEVER appear as an untextured solid square.
 */
function buildProceduralItemIcon(itemId) {
  const { canvas, ctx } = createOffscreen(16, 16);
  ctx.clearRect(0, 0, 16, 16);

  const px = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };

  if (itemId === 'night_vision') {
    px(2, 5, 12, 6, '#1b2434');
    px(5, 3, 6, 3, '#2d3a52');
    px(3, 6, 4, 4, '#10b981');
    px(9, 6, 4, 4, '#10b981');
    px(4, 7, 2, 2, '#a7f3d0');
    px(10, 7, 2, 2, '#a7f3d0');
  } else if (itemId === 'gas_mask') {
    px(4, 2, 8, 10, '#2c3545');
    px(4, 5, 3, 3, '#38bdf8');
    px(9, 5, 3, 3, '#38bdf8');
    px(6, 10, 4, 4, '#475569');
  } else if (itemId === 'stimpak') {
    px(3, 6, 9, 4, '#334155');
    px(5, 7, 5, 2, '#4ade80');
    px(12, 7, 3, 2, '#cbd5e1');
    px(1, 5, 2, 6, '#94a3b8');
  } else if (itemId === 'kevlar_vest' || itemId === 'armor_plate' || itemId === 'combat_helmet') {
    const col = itemId === 'kevlar_vest' ? '#2563eb' : itemId === 'combat_helmet' ? '#4d7c0f' : '#60a5fa';
    px(3, 2, 10, 12, '#0f172a');
    px(4, 3, 8, 10, col);
    px(5, 4, 6, 3, '#93c5fd');
  } else if (itemId === 'medkit' || itemId === 'trauma_pouch' || itemId === 'bandage' || itemId === 'antiseptic') {
    const bg = itemId === 'trauma_pouch' ? '#dc2626' : itemId === 'antiseptic' ? '#0284c7' : '#f1f5f9';
    const cross = itemId === 'trauma_pouch' || itemId === 'antiseptic' ? '#ffffff' : '#ef4444';
    px(2, 3, 12, 10, '#0f172a');
    px(3, 4, 10, 8, bg);
    px(7, 5, 2, 6, cross);
    px(5, 7, 6, 2, cross);
  } else if (itemId === 'ammo_pack' || itemId === 'ammo_belt' || itemId === 'backpack') {
    const col = itemId === 'backpack' ? '#4d7c0f' : '#f59e0b';
    px(2, 4, 12, 9, '#0f172a');
    px(3, 5, 10, 7, col);
    px(5, 3, 6, 2, '#fde68a');
  } else {
    // Generic firearm / melee silhouette
    px(2, 6, 12, 4, '#1e293b');
    px(3, 7, 10, 2, '#94a3b8');
    px(3, 10, 3, 3, '#78350f');
  }
  return canvas;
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
  atlas.itemIcons = {};
  atlas.itemDrops = {};

  // 1. Player Character Sheets (4 classes)
  atlas.playerSheets = {};
  for (const cls of PLAYER_CLASSES) {
    const img = raw[`player_${cls}`];
    if (img) {
      atlas.playerSheets[cls] = slicePlayerSheet(img);
    }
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

  // 2. Enemy / Zombie Sheets (10x4, 24x24; boss 32x32)
  atlas.enemySheets = {};
  const enemyDefs = [
    ['enemy_basic_infected', 24],
    ['enemy_fast_runner', 24],
    ['enemy_armored_juggernaut', 24],
    ['enemy_armed_raider', 24],
    ['enemy_mutated_stalker', 24],
    ['enemy_boss_warden', 32],
  ];
  for (const [key, size] of enemyDefs) {
    if (raw[key]) {
      atlas.enemySheets[key] = sliceEnemySheet(raw[key], size);
    }
  }

  // 3. Items Inventory Icons & Tactical/Medical Gear (all 13 items)
  if (raw.items_icons) {
    const it = raw.items_icons;
    const ammoCell = sliceCell(it, 1, 2, 16, 16);
    if (hasVisiblePixels(ammoCell)) {
      atlas.itemIcons.ammo_pack = ammoCell;
      atlas.itemDrops.ammo_pack = ammoCell;
    }
    const medCell = sliceCell(it, 7, 2, 16, 16);
    if (hasVisiblePixels(medCell)) {
      atlas.itemIcons.medkit = medCell;
      atlas.itemDrops.medkit = medCell;
    }
    const bandCell = sliceCell(it, 6, 2, 16, 16);
    if (hasVisiblePixels(bandCell)) {
      atlas.itemIcons.bandage = bandCell;
      atlas.itemDrops.bandage = bandCell;
    }
  }

  // Prefer high-detail 16x16 sprites from tactical_and_medical_gear.png (96x32, 6x2 grid)
  if (raw.tactical_gear) {
    const tg = raw.tactical_gear;
    const GEAR_GRID = [
      ['combat_helmet', 0, 0],
      ['kevlar_vest', 1, 0],
      ['backpack', 2, 0],
      ['medkit', 3, 0],
      ['bandage', 4, 0],
      ['stimpak', 5, 0],
      ['gas_mask', 0, 1],
      ['ammo_belt', 1, 1],
      ['armor_plate', 2, 1],
      ['trauma_pouch', 3, 1],
      ['antiseptic', 4, 1],
      ['night_vision', 5, 1],
    ];
    for (const [id, col, row] of GEAR_GRID) {
      const cell = sliceCell(tg, col, row, 16, 16);
      if (hasVisiblePixels(cell)) {
        atlas.itemIcons[id] = cell;
        atlas.itemDrops[id] = cell;
      }
    }
  }

  // 4. Weapons (7x2 grid — all 14 weapons)
  const WEAPON_GRID = [
    ['pistol', 0, 0],
    ['revolver', 1, 0],
    ['shotgun', 2, 0],
    ['double_barrel', 3, 0],
    ['smg', 4, 0],
    ['assault_rifle', 5, 0],
    ['ak_rifle', 6, 0],
    ['sniper', 0, 1],
    ['hunting_rifle', 1, 1],
    ['bow', 2, 1],
    ['crossbow', 3, 1],
    ['knife', 4, 1],
    ['axe', 5, 1],
    ['grenade', 6, 1],
  ];

  atlas.weapons = {};
  for (const [id, col, row] of WEAPON_GRID) {
    const entry = {};
    if (raw.weapons_icons) {
      const ic = sliceCell(raw.weapons_icons, col, row, 32, 16);
      if (hasVisiblePixels(ic)) {
        entry.icon = ic;
        atlas.itemIcons[id] = ic;
      }
    }
    if (raw.weapons_drops) {
      const dr = sliceCell(raw.weapons_drops, col, row, 16, 16);
      if (hasVisiblePixels(dr)) {
        entry.drop = dr;
        atlas.itemDrops[id] = dr;
      }
    }
    if (raw.weapons_held) {
      const hd = sliceCell(raw.weapons_held, col, row, 16, 16);
      if (hasVisiblePixels(hd)) {
        entry.held = hd;
      }
    }
    atlas.weapons[id] = entry;
  }

  // 5. Combat VFX
  atlas.vfx = {};
  if (raw.vfx_muzzle) {
    atlas.vfx.muzzle = [
      sliceRow(raw.vfx_muzzle, 0, 6, 24, 24),
      sliceRow(raw.vfx_muzzle, 1, 6, 24, 24),
      sliceRow(raw.vfx_muzzle, 2, 6, 24, 24),
    ];
  }
  if (raw.vfx_bullets) {
    atlas.vfx.tracers = sliceRow(raw.vfx_bullets, 0, 8, 16, 16);
    const row1 = sliceRow(raw.vfx_bullets, 1, 8, 16, 16);
    atlas.vfx.plasma = row1.slice(0, 4);
    atlas.vfx.arrows = row1.slice(4, 8);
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
    atlas.vfx.barrelSmoke = sliceRow(raw.vfx_explosions, 3, 8, 32, 32);
  }

  // 6. Weather & Lighting
  if (raw.weather_particles) {
    const wp = raw.weather_particles;
    atlas.weather = {
      rain: [0, 1, 2].map((c) => sliceCell(wp, c, 0, 32, 32)),
      stormRain: [3, 4, 5].map((c) => sliceCell(wp, c, 0, 32, 32)),
      snow: [0, 1, 2].map((c) => sliceCell(wp, c, 1, 32, 32)),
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
      campfire: sliceCell(lm, 3, 0, 64, 64),
      flashlight: sliceCell(lm, 4, 0, 64, 64),
      lamp: sliceCell(lm, 5, 0, 64, 64),
    };
  }

  // 7. Map markers & compass (128x32, 8x2, 16x16)
  if (raw.map_markers) {
    const mm = raw.map_markers;
    atlas.mapMarkers = {
      player: sliceCell(mm, 0, 0, 16, 16),
      enemy: sliceCell(mm, 1, 0, 16, 16),
      loot: sliceCell(mm, 2, 0, 16, 16),
      base: sliceCell(mm, 3, 0, 16, 16),
      compass: sliceCell(mm, 7, 0, 16, 16),
    };
  }

  // 8. UI Icons & Status (128x48, 8x3, 16x16)
  if (raw.ui_icons) {
    const ui = raw.ui_icons;
    const UI_ICON_NAMES = [
      'heart', 'armor', 'hunger', 'thirst', 'stamina', 'target', 'ping', 'ammo',
      'bleed', 'radiation', 'freeze', 'fire', 'poison', 'rain', 'medkit', 'virus',
      'settings', 'sound', 'display', 'gamepad', 'mouse', 'keyboard', 'check', 'close',
    ];
    atlas.uiIcons = {};
    UI_ICON_NAMES.forEach((name, idx) => {
      atlas.uiIcons[name] = sliceCell(ui, idx % 8, Math.floor(idx / 8), 16, 16);
    });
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
  return null;
}

export function getEnemySprite(atlas, sheetKey, dir, state, frameIdx = 0) {
  const sheet =
    (atlas.enemySheets && (atlas.enemySheets[sheetKey] || atlas.enemySheets.enemy_basic_infected)) || null;
  if (!sheet) return null;
  const d = ENEMY_DIRS.includes(dir) ? dir : 's';
  const dirFrames = sheet[d] || sheet.s;
  if (state === 'death') return dirFrames.death;
  if (state === 'hit') return dirFrames.hit;
  if (state === 'attack') return dirFrames.attack[frameIdx % dirFrames.attack.length];
  if (state === 'run') return dirFrames.run[frameIdx % dirFrames.run.length];
  if (state === 'walk') return dirFrames.walk[frameIdx % dirFrames.walk.length];
  return dirFrames.idle[frameIdx % dirFrames.idle.length];
}

export function getItemIcon(atlas, itemId) {
  if (atlas && atlas.itemIcons && atlas.itemIcons[itemId]) {
    return atlas.itemIcons[itemId];
  }
  if (atlas && atlas.itemDrops && atlas.itemDrops[itemId]) {
    return atlas.itemDrops[itemId];
  }
  if (atlas) {
    if (!atlas.fallbackCache) atlas.fallbackCache = {};
    if (!atlas.fallbackCache[itemId]) {
      atlas.fallbackCache[itemId] = buildProceduralItemIcon(itemId);
    }
    return atlas.fallbackCache[itemId];
  }
  return buildProceduralItemIcon(itemId);
}

export function getWorldDropSprite(atlas, itemId) {
  if (atlas && atlas.weapons && atlas.weapons[itemId] && atlas.weapons[itemId].drop) {
    return atlas.weapons[itemId].drop;
  }
  if (atlas && atlas.itemDrops && atlas.itemDrops[itemId]) {
    return atlas.itemDrops[itemId];
  }
  return getItemIcon(atlas, itemId);
}
