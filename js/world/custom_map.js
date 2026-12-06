import { BIOME, TILE_SIZE, TILE_TYPE } from './biomes.js?v=20';
import { GAME_CONFIG } from '../config.js?v=20';

export const CUSTOM_MAPS = {
  map1: {
    id: 'map1',
    name: 'Outpost Alpha',
    mode: GAME_CONFIG.maps.map1.mode,
    modeLabel: GAME_CONFIG.maps.map1.modeLabel,
    tag: 'MORNING • CLEAR',
    desc: 'Free-For-All woodland outpost with sandbags & containers.',
    story: GAME_CONFIG.maps.map1.story,
    storyFa: GAME_CONFIG.maps.map1.storyFa,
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
    mode: GAME_CONFIG.maps.map2.mode,
    modeLabel: GAME_CONFIG.maps.map2.modeLabel,
    tag: 'MORNING • DRIZZLE',
    desc: 'Free-For-All misty compound with light rain & barricades.',
    story: GAME_CONFIG.maps.map2.story,
    storyFa: GAME_CONFIG.maps.map2.storyFa,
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
    mode: GAME_CONFIG.maps.map3.mode,
    modeLabel: GAME_CONFIG.maps.map3.modeLabel,
    tag: 'NIGHT • HEAVY STORM',
    desc: 'Co-op survival against zombie waves in a storm-hit factory.',
    story: GAME_CONFIG.maps.map3.story,
    storyFa: GAME_CONFIG.maps.map3.storyFa,
    biome: BIOME.INDUSTRIAL,
    startTime: 0.86,
    rainIntensity: 1.0,
    imageUrl: './assets/maps/map3/map4_industrial_1x.png',
    previewUrl: './assets/maps/map3/map4_industrial_rain_preview_3x.png',
    dataUrl: './assets/maps/map3/map4_industrial_data.json',
  },
};

// ONLY heavy structures, walls, vehicles, and bunkers block player movement.
// DO NOT EXPAND THIS SET (kept identical to original design).
export const SOLID_PLAYER_TYPES = new Set([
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

// Cover & structures that block bullets and are 100% INDESTRUCTIBLE.
// DO NOT EXPAND THIS SET (kept identical to original design).
export const BULLET_BLOCK_TYPES = new Set([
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
 * Loads and runs a custom pixel-art map (PNG + JSON) with selective collision,
 * fixed 32px outer wall border, indestructible tactical cover, dynamic lights, and spawn zones.
 */
export class CustomMapManager {
  constructor(mapConfig, image, data) {
    this.config = mapConfig;
    this.image = image;
    this.data = data;
    this.seed = 0;
    this.chunks = new Map();

    this.tileSize = data.tile_size || TILE_SIZE;
    this.widthTiles = data.width_tiles || Math.floor(image.width / this.tileSize);
    this.heightTiles = data.height_tiles || Math.floor(image.height / this.tileSize);
    this.widthPx = data.width_px || image.width;
    this.heightPx = data.height_px || image.height;
    // Fixed outer border: default 2 tiles (32px) so players & bullets cannot enter the decorative outer wall
    this.borderPx = ((data.walls && data.walls.border_tiles) || 2) * this.tileSize;

    this.solidColliders = [];
    this.bulletObstacles = [];
    this.lights = [];
    this.zombieSpawns = [];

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

    // Precompute valid non-solid zombie spawn points for Map 3 (offline / single-player co-op fallback)
    if (mapConfig.mode === 'coop_zombies') {
      const step = 32;
      for (let x = this.borderPx + 20; x <= this.widthPx - this.borderPx - 20; x += step) {
        for (const y of [this.borderPx + 22, this.heightPx - this.borderPx - 22, Math.floor(this.heightPx / 2)]) {
          if (!this.isSolidAt(x - 10, y - 10, 20, 20)) this.zombieSpawns.push({ x, y });
        }
      }
      for (let y = this.borderPx + 48; y <= this.heightPx - this.borderPx - 48; y += step) {
        for (const x of [this.borderPx + 22, this.widthPx - this.borderPx - 22, Math.floor(this.widthPx / 2)]) {
          if (!this.isSolidAt(x - 10, y - 10, 20, 20)) this.zombieSpawns.push({ x, y });
        }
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

  getRandomSpawn(avoidPositions = []) {
    const zones = Array.isArray(this.data.spawn_zones) && this.data.spawn_zones.length > 0
      ? this.data.spawn_zones
      : null;

    let targetZones = zones;
    if (!targetZones) {
      const hw = Math.floor(this.widthPx / 2);
      const hh = Math.floor(this.heightPx / 2);
      const pad = this.borderPx + 20;
      targetZones = [
        { x: pad, y: pad, w: hw - pad - 24, h: hh - pad - 24 },
        { x: hw + 24, y: pad, w: hw - pad - 24, h: hh - pad - 24 },
        { x: pad, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },
        { x: hw + 24, y: hh + 24, w: hw - pad - 24, h: hh - pad - 24 },
      ];
    }

    let best = null;
    let bestMinDist = -1;

    for (let attempt = 0; attempt < 32; attempt++) {
      const qIdx = Math.floor(Math.random() * targetZones.length);
      const z = targetZones[qIdx];
      const rx = Math.round(z.x + 12 + Math.random() * Math.max(8, (z.w || 64) - 24));
      const ry = Math.round(z.y + 12 + Math.random() * Math.max(8, (z.h || 64) - 24));
      if (this.isSolidAt(rx - 5, ry - 6, 10, 6)) continue;

      let minDist = 9999;
      for (const av of avoidPositions) {
        const d = Math.hypot(rx - av.x, ry - av.y);
        if (d < minDist) minDist = d;
      }
      if (minDist >= 160) {
        return { x: rx, y: ry, quadrant: qIdx };
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = { x: rx, y: ry, quadrant: qIdx };
      }
    }

    if (best) return best;
    const z0 = targetZones[0];
    if (Array.isArray(z0.center)) {
      return { x: z0.center[0], y: z0.center[1], quadrant: 0 };
    }
    return { x: Math.round(z0.x + (z0.w || 32) / 2), y: Math.round(z0.y + (z0.h || 32) / 2), quadrant: 0 };
  }

  isInsidePlayable(x, y) {
    const pad = this.borderPx;
    return x >= pad && y >= pad && x <= this.widthPx - pad && y <= this.heightPx - pad;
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
