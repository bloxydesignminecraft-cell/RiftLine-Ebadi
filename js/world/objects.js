import { TILE_SIZE } from './biomes.js?v=9';

// Trees are 32x48 in trees_collection.png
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
    y: ty * TILE_SIZE - 32,
    width: 32,
    height: 48,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 5, w: 10, h: 9 },
    shadow: { rx: 9, ry: 4, ox: 16, oy: 45 },
    getSortY() {
      return this.y + 45;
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

export function makeBushObject(tx, ty, hasBerries, autumn = false) {
  return {
    id: `bush_${tx}_${ty}`,
    type: 'bush',
    tx,
    ty,
    hasBerries,
    autumn,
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

export function makeDeadTreeObject(tx, ty, burned = false) {
  return {
    id: `deadtree_${tx}_${ty}`,
    type: 'dead_tree',
    burned,
    tx,
    ty,
    hp: 30,
    maxHp: 30,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 32,
    width: 32,
    height: 48,
    hitbox: { x: tx * TILE_SIZE + 3, y: ty * TILE_SIZE + 5, w: 10, h: 9 },
    shadow: { rx: 8, ry: 4, ox: 16, oy: 45 },
    getSortY() {
      return this.y + 45;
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
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: { x: tx * TILE_SIZE + 1, y: ty * TILE_SIZE + 4, w: 14, h: 10 },
    shadow: { rx: 7, ry: 3, ox: 8, oy: 14 },
    getSortY() {
      return this.y + 15;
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

// 32x32 buildable light sources (campfire, brazier, standing_lamp)
export function makeBrazierObject(tx, ty, variantKey = 'brazier') {
  const isLamp = variantKey === 'standing_lamp';
  return {
    id: `light_${variantKey}_${tx}_${ty}`,
    type: 'brazier',
    subtype: variantKey,
    tx,
    ty,
    hp: 40,
    maxHp: 40,
    hitFlash: 0,
    shakeTimer: 0,
    lightRadius: isLamp ? 72 : 62,
    lightMask: isLamp ? 'lamp' : 'campfire',
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 16,
    width: 32,
    height: 32,
    hitbox: { x: tx * TILE_SIZE + 2, y: ty * TILE_SIZE + 4, w: 12, h: 10 },
    shadow: { rx: 8, ry: 3.5, ox: 16, oy: 28 },
    getSortY() {
      return this.y + 28;
    },
  };
}

// 64x64 buildings from buildings_exteriors.png
export function makeBuildingObject(tx, ty, buildingKey) {
  return {
    id: `bldg_${buildingKey}_${tx}_${ty}`,
    type: 'building',
    subtype: buildingKey,
    tx,
    ty,
    hp: 9999,
    maxHp: 9999,
    indestructible: true,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 24,
    y: ty * TILE_SIZE - 44,
    width: 64,
    height: 64,
    hitbox: { x: tx * TILE_SIZE - 18, y: ty * TILE_SIZE - 12, w: 52, h: 28 },
    shadow: { rx: 28, ry: 8, ox: 32, oy: 59 },
    getSortY() {
      return this.y + 58;
    },
  };
}

// 32x32 environment props & vehicles from props_and_vehicles.png
export function makePropObject(tx, ty, propKey) {
  const isVehicle = propKey === 'wrecked_sedan' || propKey === 'military_truck';
  const hp = isVehicle ? 90 : 30;
  return {
    id: `prop_${propKey}_${tx}_${ty}`,
    type: 'prop',
    subtype: propKey,
    tx,
    ty,
    hp,
    maxHp: hp,
    hitFlash: 0,
    shakeTimer: 0,
    x: tx * TILE_SIZE - 8,
    y: ty * TILE_SIZE - 16,
    width: 32,
    height: 32,
    hitbox: {
      x: tx * TILE_SIZE - (isVehicle ? 4 : 1),
      y: ty * TILE_SIZE + 2,
      w: isVehicle ? 24 : 18,
      h: 12,
    },
    shadow: { rx: isVehicle ? 13 : 9, ry: 4, ox: 16, oy: 28 },
    getSortY() {
      return this.y + 28;
    },
  };
}

export function makePlantObject(tx, ty, subtype, variant = 0) {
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
    x: tx * TILE_SIZE,
    y: ty * TILE_SIZE,
    width: 16,
    height: 16,
    hitbox: null,
    shadow: null,
    getSortY() {
      return this.y + 14;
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
  } else if (obj.type === 'prop') {
    const k = obj.subtype || '';
    if (k.includes('crate') || k.includes('pallet') || k.includes('table') || k.includes('chair')) {
      effects.spawnDrop(cx, cy, 'plank', 2);
      effects.spawnDrop(cx, cy, 'wood', 1);
    } else if (k.includes('tent') || k.includes('sandbag')) {
      effects.spawnDrop(cx, cy, 'cloth', 2);
    } else {
      effects.spawnDrop(cx, cy, 'scrap_metal', 2);
    }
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
