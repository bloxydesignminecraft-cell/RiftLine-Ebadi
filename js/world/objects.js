import { TILE_SIZE } from './biomes.js?v=5';

export function makeTreeObject(tx, ty, variant) {
  return {
    id: `tree_${tx}_${ty}`,
    type: 'tree',
    tx,
    ty,
    variant,
    hp: 40,
    maxHp: 40,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 24,
    width: 32,
    height: 40,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 5, w: 10, h: 9 },
    shadow: { rx: 9, ry: 4, ox: 16, oy: 37 },
    getSortY() {
      return this.y + 38;
    },
  };
}

export function convertTreeToStump(obj) {
  obj.type = 'stump';
  obj.hp = 15;
  obj.maxHp = 15;
  obj.hitFlash = 0;
  obj.shakeTimer = 0;
  obj.regrowTimer = 75;
  obj.x = obj.tx * TILE_SIZE;
  obj.y = obj.ty * TILE_SIZE;
  obj.width = 16;
  obj.height = 16;
  obj.hitbox = { x: obj.tx * TILE_SIZE + 3, y: obj.ty * TILE_SIZE + 6, w: 10, h: 8 };
  obj.shadow = { rx: 6, ry: 3, ox: 8, oy: 13 };
  obj.getSortY = function () {
    return this.y + 14;
  };
}

export function makeRockObject(tx, ty, variant = 0) {
  return {
    id: `rock_${tx}_${ty}`,
    type: 'rock',
    tx,
    ty,
    variant,
    hp: 35,
    maxHp: 35,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: { x: tx * TILE_SIZE + 2, y: ty * TILE_SIZE + 6, w: 12, h: 8 },
    shadow: { rx: 6, ry: 3, ox: 8, oy: 13 },
    getSortY() {
      return this.y + 14;
    },
  };
}

export function makeBushObject(tx, ty, hasBerries) {
  return {
    id: `bush_${tx}_${ty}`,
    type: 'bush',
    tx,
    ty,
    hasBerries,
    hp: 12,
    maxHp: 12,
    hitFlash: 0,
    shakeTimer: 0,
    regrowTimer: hasBerries ? 0 : 45,
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 7, w: 10, h: 7 },
    shadow: { rx: 6, ry: 3, ox: 8, oy: 13 },
    getSortY() {
      return this.y + 14;
    },
  };
}

export function makeDriftwoodObject(tx, ty) {
  return {
    id: `drift_${tx}_${ty}`,
    type: 'driftwood',
    tx,
    ty,
    hp: 20,
    maxHp: 20,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: { x: tx * TILE_SIZE + 2, y: ty * TILE_SIZE + 7, w: 12, h: 6 },
    shadow: { rx: 6, ry: 2, ox: 8, oy: 13 },
    getSortY() {
      return this.y + 13;
    },
  };
}

export function makeDeadTreeObject(tx, ty) {
  return {
    id: `deadtree_${tx}_${ty}`,
    type: 'dead_tree',
    tx,
    ty,
    hp: 30,
    maxHp: 30,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 24,
    width: 32,
    height: 40,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 5, w: 10, h: 9 },
    shadow: { rx: 8, ry: 4, ox: 16, oy: 37 },
    getSortY() {
      return this.y + 38;
    },
  };
}

export function makeBoulderObject(tx, ty) {
  return {
    id: `boulder_${tx}_${ty}`,
    type: 'boulder',
    tx,
    ty,
    hp: 55,
    maxHp: 55,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 16,
    width: 32,
    height: 32,
    hitbox: { x: tx * TILE_SIZE - 2, y: ty * TILE_SIZE + 2, w: 20, h: 12 },
    shadow: { rx: 11, ry: 4, ox: 16, oy: 29 },
    getSortY() {
      return this.y + 30;
    },
  };
}

export function makeMossyLogObject(tx, ty) {
  return {
    id: `mossylog_${tx}_${ty}`,
    type: 'log_mossy',
    tx,
    ty,
    hp: 20,
    maxHp: 20,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: { x: tx * TILE_SIZE + 2, y: ty * TILE_SIZE + 6, w: 12, h: 7 },
    shadow: { rx: 6, ry: 2, ox: 8, oy: 13 },
    getSortY() {
      return this.y + 13;
    },
  };
}

export function makeBrazierObject(tx, ty) {
  return {
    id: `brazier_${tx}_${ty}`,
    type: 'brazier',
    tx,
    ty,
    hp: 40,
    maxHp: 40,
    hitFlash: 0,
    shakeTimer: 0,
    lightRadius: 56,
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE - 8,
    width: 16,
    height: 24,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 5, w: 10, h: 9 },
    shadow: { rx: 6, ry: 3, ox: 8, oy: 21 },
    getSortY() {
      return this.y + 22;
    },
  };
}

export function makePlantObject(tx, ty, subtype, variant = 0) {
  const isSmall = subtype === 'flower' || subtype === 'mushroom' || subtype === 'toadstool';
  const size = isSmall ? 8 : 16;
  const ox = isSmall ? 4 : 0;
  const oy = isSmall ? 5 : 0;
  return {
    id: `plant_${tx}_${ty}`,
    type: 'plant',
    subtype,
    variant,
    tx,
    ty,
    hp: 5,
    maxHp: 5,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE + ox,
    y: ty * TILE_SIZE + oy,
    width: size,
    height: size,
    hitbox: null,
    shadow: null,
    getSortY() {
      return this.y + this.height - 1;
    },
  };
}

export function spawnDropsForObject(obj, effects) {
  const cx = obj.tx * TILE_SIZE + 8;
  const cy = obj.ty * TILE_SIZE + 8;

  if (obj.type === 'tree') {
    const woodCount = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < woodCount; i++) effects.spawnDrop(cx, cy, 'wood', 1);
    const stickCount = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < stickCount; i++) effects.spawnDrop(cx, cy, 'stick', 1);
    if (Math.random() < 0.3) {
      effects.spawnDrop(cx, cy, obj.variant === 2 ? 'apple' : 'pine_cone', 1);
    }
  } else if (obj.type === 'stump') {
    effects.spawnDrop(cx, cy, 'wood', 1);
  } else if (obj.type === 'rock') {
    const stoneCount = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < stoneCount; i++) effects.spawnDrop(cx, cy, 'stone', 1);
    if (Math.random() < 0.35) effects.spawnDrop(cx, cy, 'flint', 1);
  } else if (obj.type === 'bush') {
    effects.spawnDrop(cx, cy, 'stick', 1);
    effects.spawnDrop(cx, cy, 'plant_fiber', 1);
  } else if (obj.type === 'driftwood' || obj.type === 'log_mossy') {
    effects.spawnDrop(cx, cy, 'wood', 1);
    effects.spawnDrop(cx, cy, 'stick', 1);
    if (obj.type === 'log_mossy' && Math.random() < 0.45) effects.spawnDrop(cx, cy, 'mushroom', 1);
  } else if (obj.type === 'dead_tree') {
    effects.spawnDrop(cx, cy, 'wood', 2);
    effects.spawnDrop(cx, cy, 'stick', 2);
  } else if (obj.type === 'boulder') {
    for (let i = 0; i < 4; i++) effects.spawnDrop(cx, cy, 'stone', 1);
    effects.spawnDrop(cx, cy, 'flint', 1);
  } else if (obj.type === 'brazier') {
    effects.spawnDrop(cx, cy, 'stone', 2);
    effects.spawnDrop(cx, cy, 'wood', 1);
  } else if (obj.type === 'plant') {
    if (obj.subtype === 'mushroom') {
      effects.spawnDrop(cx, cy, 'mushroom', 1);
    } else if (obj.subtype === 'toadstool') {
      effects.spawnDrop(cx, cy, 'toadstool', 1);
    } else if (obj.subtype === 'flower') {
      effects.spawnDrop(cx, cy, 'flower', 1);
      if (Math.random() < 0.5) effects.spawnDrop(cx, cy, 'plant_fiber', 1);
    } else {
      effects.spawnDrop(cx, cy, 'plant_fiber', Math.random() < 0.4 ? 2 : 1);
    }
  }
}
