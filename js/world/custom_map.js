import { BIOME, TILE_SIZE, TILE_TYPE } from './biomes.js?v=9';

export const CUSTOM_MAPS = {
  map1: {
    id: 'map1',
    name: 'Outpost Alpha',
    tag: 'MORNING • CLEAR',
    desc: 'Bright morning woodland camp with sandbags & containers.',
    biome: BIOME.DENSE_FOREST,
    startTime: 0.36,
    rainIntensity: 0,
    imageUrl: './assets/maps/map1/map_1x.png',
    previewUrl: './assets/maps/map1/map_preview_3x.png',
    dataUrl: './assets/maps/map1/map_data.json',
  },
  map2: {
    id: 'map2',
    name: 'Dark Compound',
    tag: 'MORNING • DRIZZLE',
    desc: 'Misty morning compound with light rain & barricades.',
    biome: BIOME.ABANDONED,
    startTime: 0.36,
    rainIntensity: 0.4,
    imageUrl: './assets/maps/map2/map2_dark_1x.png',
    previewUrl: './assets/maps/map2/map2_dark_preview_3x.png',
    dataUrl: './assets/maps/map2/map2_dark_data.json',
  },
  map3: {
    id: 'map3',
    name: 'Industrial Arena',
    tag: 'NIGHT • HEAVY STORM',
    desc: 'Stormy night factory arena with heavy rain & bunkers.',
    biome: BIOME.INDUSTRIAL,
    startTime: 0.86,
    rainIntensity: 1.0,
    imageUrl: './assets/maps/map3/map4_industrial_1x.png',
    previewUrl: './assets/maps/map3/map4_industrial_rain_preview_3x.png',
    dataUrl: './assets/maps/map3/map4_industrial_data.json',
  },
};

// ONLY heavy structures, walls, vehicles, and bunkers block player movement.
// Smaller/normal items (tires, cones, crates, barrels, lamps, signs, pallets, medkits, chests, campfires, barbed_wire) remain walkable!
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

// Cover & structures that block bullets and are 100% INDESTRUCTIBLE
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

function impactKindForType(t) {
  if (t === 'tree' || t === 'factory_wood' || t === 'crate_wall' || t === 'watchtower') return 'wood';
  if (t === 'stone_wall' || t === 'sandbags' || t === 'bunker' || t === 'factory_brick' || t === 'barrier') return 'stone';
  return 'metal';
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load map image: ${url}`));
    img.src = url;
  });
}

/**
 * Loads and runs a custom pixel-art PvP map (PNG + JSON) with selective collision,
 * indestructible tactical cover/bunkers, dynamic map lights, and spawn zones.
 */
export class CustomMapManager {
  constructor(mapConfig, image, data) {
    this.config = mapConfig;
    this.image = image;
    this.data = data;
    this.seed = 0;
    this.chunks = new Map(); // Compatibility with HUD debug display

    this.tileSize = data.tile_size || TILE_SIZE;
    this.widthTiles = data.width_tiles || Math.floor(image.width / this.tileSize);
    this.heightTiles = data.height_tiles || Math.floor(image.height / this.tileSize);
    this.widthPx = data.width_px || image.width;
    this.heightPx = data.height_px || image.height;
    this.borderPx = ((data.walls && data.walls.border_tiles) || 1) * this.tileSize;

    this.solidColliders = [];
    this.bulletObstacles = [];
    this.lights = [];

    // Parse objects from JSON
    let idx = 0;
    for (const raw of data.objects || []) {
      const col = raw.collider || { x: raw.x, y: raw.y, w: raw.w || 16, h: raw.h || 16 };
      const t = String(raw.type || '');

      if (SOLID_PLAYER_TYPES.has(t)) {
        this.solidColliders.push({
          x: col.x,
          y: col.y,
          w: col.w,
          h: col.h,
          type: t,
        });
      }

      if (BULLET_BLOCK_TYPES.has(t)) {
        // Indestructible cover/structure for CombatManager bullet collision
        this.bulletObstacles.push({
          id: `cmap_${idx++}`,
          type: impactKindForType(t) === 'stone' ? 'building' : impactKindForType(t) === 'wood' ? 'tree' : 'prop',
          rawType: t,
          indestructible: true,
          x: raw.x,
          y: raw.y,
          width: raw.w || col.w,
          height: raw.h || col.h,
          hitbox: { x: col.x, y: col.y, w: col.w, h: col.h },
          getSortY() {
            return col.y + col.h;
          },
        });
      }

      // Auto-light for map1 campfires & lamps if JSON has no explicit lights array
      if ((!data.lights || data.lights.length === 0) && (t === 'campfire' || t === 'lamp')) {
        this.lights.push({
          type: 'brazier',
          x: raw.x,
          y: raw.y,
          width: raw.w || 32,
          height: raw.h || 32,
          lightRadius: t === 'lamp' ? 76 : 64,
          lightMask: t === 'lamp' ? 'lamp' : 'campfire',
        });
      }
    }

    // Explicit lights array from map2 / map3
    if (Array.isArray(data.lights)) {
      for (const l of data.lights) {
        this.lights.push({
          type: 'brazier',
          x: l.x - 16,
          y: l.y - 16,
          width: 32,
          height: 32,
          lightRadius: Math.max(40, (l.radius || 64) * 1.15),
          lightMask: l.radius > 70 ? 'lamp' : 'campfire',
        });
      }
    }
  }

  static async load(mapId) {
    const cfg = CUSTOM_MAPS[mapId] || CUSTOM_MAPS.map1;
    const [image, data] = await Promise.all([
      loadImg(cfg.imageUrl),
      fetch(cfg.dataUrl).then((r) => {
        if (!r.ok) throw new Error(`Failed to load map JSON: ${cfg.dataUrl}`);
        return r.json();
      }),
    ]);
    return new CustomMapManager(cfg, image, data);
  }

  getRandomSpawn(quadrant = null) {
    const zones = this.data.spawn_zones || [];
    // Ensure 4 distinct quadrants across the map (NW, NE, SW, SE)
    let targetZones = zones;
    if (zones.length < 4) {
      const hw = Math.floor(this.widthPx / 2);
      const hh = Math.floor(this.heightPx / 2);
      const pad = this.borderPx + 20;
      targetZones = [
        { x: pad, y: pad, w: hw - pad - 24, h: hh - pad - 24 },             // Q0: NW
        { x: hw + 24, y: pad, w: hw - pad - 24, h: hh - pad - 24 },         // Q1: NE
        { x: pad, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },         // Q2: SW
        { x: hw + 24, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },     // Q3: SE
      ];
    }

    const qIdx = quadrant !== null ? ((quadrant % targetZones.length) + targetZones.length) % targetZones.length : Math.floor(Math.random() * targetZones.length);
    const z = targetZones[qIdx];
    for (let attempt = 0; attempt < 32; attempt++) {
      const rx = z.x + 12 + Math.random() * Math.max(8, (z.w || 64) - 24);
      const ry = z.y + 12 + Math.random() * Math.max(8, (z.h || 64) - 24);
      if (!this.isSolidAt(rx - 5, ry - 6, 10, 6)) {
        return { x: Math.round(rx), y: Math.round(ry), quadrant: qIdx };
      }
    }
    if (Array.isArray(z.center)) {
      return { x: z.center[0], y: z.center[1], quadrant: qIdx };
    }
    return { x: Math.round(z.x + (z.w || 32) / 2), y: Math.round(z.y + (z.h || 32) / 2), quadrant: qIdx };
  }

  isSolidAt(x, y, w, h) {
    const pad = this.borderPx;
    if (x < pad || y < pad || x + w > this.widthPx - pad || y + h > this.heightPx - pad) {
      return true;
    }
    for (const c of this.solidColliders) {
      if (x < c.x + c.w && x + w > c.x && y < c.y + c.h && y + h > c.y) {
        return true;
      }
    }
    return false;
  }

  drawGround(ctx, camX, camY) {
    ctx.drawImage(this.image, Math.round(-camX), Math.round(-camY));
  }

  // Used by CombatManager for bullet collisions (indestructible cover/bunkers)
  getVisibleObjects(camX, camY, viewW, viewH) {
    const out = [];
    for (const o of this.bulletObstacles) {
      const hb = o.hitbox;
      if (hb.x + hb.w >= camX && hb.x <= camX + viewW && hb.y + hb.h >= camY && hb.y <= camY + viewH) {
        out.push(o);
      }
    }
    return out;
  }

  // Map PNG already has all props/structures baked in crisp pixel art!
  drawObject() {}

  getLights() {
    return this.lights;
  }

  getTileInfo() {
    return { biome: this.config.biome, tile: TILE_TYPE.BIOME_GROUND };
  }

  getObjectAtTile() {
    return null;
  }

  damageObject() {
    return false;
  }

  applyNetworkState() {}
  updateActiveChunks() {}
  updateObjects() {}
}
