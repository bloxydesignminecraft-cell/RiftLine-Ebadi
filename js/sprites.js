import { buildProceduralAtlas, createOffscreen } from './sprites_procedural.js?v=5';

const ASSET_VER = 6;

/**
 * Config-driven sprite registry. Adding a new PNG or variant only requires
 * adding an entry here; missing files fall back cleanly to procedural art.
 */
export const SPRITE_CONFIG = {
  single: {
    stump: 'stump',
    deadTree: 'dead_tree',
    boulderMoss: 'boulder_moss',
    brazier: 'brazier',
    bridgeV: 'bridge_v',
    rock: 'rock_med',
    rockSmall: 'rock_small',
    rockMoss: 'rock_moss',
    bushBerries: 'bush_berries',
    bushPlain: 'bush_plain',
    bushBare: 'bush_bare',
    bushWhite: 'bush_white',
    fern: 'fern',
    grassTall: 'grass_tall',
    reeds: 'reeds',
    driftwood: 'log_pile',
    logMossy: 'log_mossy',
    mushroom: 'mushroom_brown',
    toadstool: 'toadstool',
    tileLeaves: 'tile_leaves',
    tileMoss: 'tile_moss',
    tileMud: 'tile_mud',
    tilePathMoss: 'tile_path_moss',
  },
  lists: {
    trees: ['tree1', 'tree2', 'tree3', 'tree4', 'tree5', 'tree6'],
    flowers: ['flower_blue', 'flower_yellow'],
    forestGrass: ['tile_grass0', 'tile_grass1', 'tile_grass2', 'tile_grass3'],
    meadowGrass: ['tile_meadow0', 'tile_meadow1', 'tile_meadow2', 'tile_meadow0'],
    dirt: ['tile_dirt0', 'tile_dirt1'],
    shallowWater: ['tile_water0', 'tile_water1', 'tile_water2'],
  },
  player: {
    down: 'player_down',
    up: 'player_up',
    right: 'player_right',
  },
};

export function createSpriteAtlas() {
  return buildProceduralAtlas();
}

function loadImage(name) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `./assets/sprites/${name}.png?v=${ASSET_VER}`;
  });
}

function toCanvas(img, flip = false, dy = 0) {
  const { canvas, ctx } = createOffscreen(img.width, img.height);
  if (flip) {
    ctx.translate(img.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, 0, dy);
  return canvas;
}

export async function loadArtAtlas(atlas) {
  const allNames = new Set([
    ...Object.values(SPRITE_CONFIG.single),
    ...Object.values(SPRITE_CONFIG.lists).flat(),
    ...Object.values(SPRITE_CONFIG.player),
  ]);

  const imgs = {};
  await Promise.all([...allNames].map(async (n) => { imgs[n] = await loadImage(n); }));

  // Player: idle + two walk frames (1px bob); left = mirrored right
  const p = SPRITE_CONFIG.player;
  if (imgs[p.down] && imgs[p.up] && imgs[p.right]) {
    const make = (img, flip) => [toCanvas(img, flip), toCanvas(img, flip, -1), toCanvas(img, flip, 0)];
    atlas.player = {
      down: make(imgs[p.down], false),
      up: make(imgs[p.up], false),
      right: make(imgs[p.right], false),
      left: make(imgs[p.right], true),
    };
  }

  for (const [key, name] of Object.entries(SPRITE_CONFIG.single)) {
    if (imgs[name]) atlas[key] = toCanvas(imgs[name]);
  }

  for (const [key, list] of Object.entries(SPRITE_CONFIG.lists)) {
    const loaded = list.filter((n) => imgs[n]).map((n) => toCanvas(imgs[n]));
    if (key === 'forestGrass' && loaded.length < 4) continue;
    if (key === 'dirt' && loaded.length < 2) continue;
    if (key === 'shallowWater' && loaded.length < 3) continue;
    if (loaded.length > 0) atlas[key] = loaded;
  }

  // Deep water derived from shallow water frames
  if (imgs.tile_water0 && imgs.tile_water1 && imgs.tile_water2) {
    atlas.deepWater = atlas.shallowWater.map((c) => {
      const { canvas, ctx } = createOffscreen(16, 16);
      ctx.drawImage(c, 0, 0);
      ctx.fillStyle = 'rgba(4, 16, 40, 0.38)';
      ctx.fillRect(0, 0, 16, 16);
      return canvas;
    });
  }

  // Use loaded mushroom/flower sprites as item icon overrides too
  if (atlas.mushroom) atlas.itemIcons.mushroom = padTo16(atlas.mushroom);
  if (atlas.toadstool) atlas.itemIcons.toadstool = padTo16(atlas.toadstool);
  if (atlas.flowers?.[0]) atlas.itemIcons.flower = padTo16(atlas.flowers[0]);

  return atlas;
}

function padTo16(src) {
  if (src.width === 16 && src.height === 16) return src;
  const { canvas, ctx } = createOffscreen(16, 16);
  const ox = Math.floor((16 - src.width) / 2);
  const oy = Math.floor((16 - src.height) / 2);
  ctx.drawImage(src, ox, oy);
  return canvas;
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
