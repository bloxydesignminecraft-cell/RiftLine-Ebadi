/**
 * Procedural 1x pixel-art fallback sprites and item icons.
 */

export function createOffscreen(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas: c, ctx };
}

function px(ctx, x, y, color, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function buildForestGrassTiles() {
  const variants = [];
  for (let v = 0; v < 4; v++) {
    const { canvas, ctx } = createOffscreen(16, 16);
    px(ctx, 0, 0, '#1d3724', 16, 16);
    for (let i = 0; i < 8; i++) {
      const rx = ((i * 7 + v * 5) % 14) + 1;
      const ry = ((i * 11 + v * 3) % 14) + 1;
      px(ctx, rx, ry, i % 2 === 0 ? '#24422c' : '#182e1e');
    }
    if (v === 1) {
      px(ctx, 3, 5, '#2f5737');
      px(ctx, 4, 4, '#3c6e44');
    } else if (v === 2) {
      px(ctx, 6, 5, '#4b74a8');
      px(ctx, 7, 6, '#6e9ad1');
    } else if (v === 3) {
      px(ctx, 10, 4, '#364042');
      px(ctx, 11, 4, '#4c595c');
    }
    variants.push(canvas);
  }
  return variants;
}

function buildMeadowGrassTiles() {
  const variants = [];
  for (let v = 0; v < 4; v++) {
    const { canvas, ctx } = createOffscreen(16, 16);
    px(ctx, 0, 0, '#2e5c35', 16, 16);
    for (let i = 0; i < 8; i++) {
      const rx = ((i * 5 + v * 7) % 14) + 1;
      const ry = ((i * 9 + v * 3) % 14) + 1;
      px(ctx, rx, ry, i % 2 === 0 ? '#376b3e' : '#264d2c');
    }
    if (v === 1) {
      px(ctx, 4, 6, '#48854e');
      px(ctx, 5, 5, '#599e5f');
    } else if (v === 2) {
      px(ctx, 10, 10, '#48854e');
      px(ctx, 11, 9, '#d9c65b');
    }
    variants.push(canvas);
  }
  return variants;
}

function buildSandTiles() {
  const variants = [];
  for (let v = 0; v < 3; v++) {
    const { canvas, ctx } = createOffscreen(16, 16);
    px(ctx, 0, 0, '#7d7053', 16, 16);
    for (let i = 0; i < 10; i++) {
      const rx = (i * 7 + v * 4) % 15;
      const ry = (i * 11 + v * 3) % 15;
      px(ctx, rx, ry, i % 2 === 0 ? '#8c7e60' : '#6c6047');
    }
    if (v === 2) {
      px(ctx, 9, 10, '#cbbda1', 2, 1);
      px(ctx, 9, 9, '#e0d3b8', 1, 1);
    }
    variants.push(canvas);
  }
  return variants;
}

function buildDirtTiles() {
  const variants = [];
  for (let v = 0; v < 2; v++) {
    const { canvas, ctx } = createOffscreen(16, 16);
    px(ctx, 0, 0, '#3a3128', 16, 16);
    for (let i = 0; i < 10; i++) {
      const rx = (i * 5 + v * 3) % 15;
      const ry = (i * 9 + v * 7) % 15;
      px(ctx, rx, ry, i % 2 === 0 ? '#473c31' : '#2e2720');
    }
    variants.push(canvas);
  }
  return variants;
}

function buildWaterFrames(deep = false) {
  const frames = [];
  const bg = deep ? '#122940' : '#1a3c5c';
  const band = deep ? '#16324d' : '#21496e';
  const ripple = deep ? '#27537a' : '#4a88b8';
  for (let f = 0; f < 3; f++) {
    const { canvas, ctx } = createOffscreen(16, 16);
    px(ctx, 0, 0, bg, 16, 16);
    px(ctx, 0, (4 + f * 2) % 16, band, 16, 2);
    const shift = f * 4;
    px(ctx, (2 + shift) % 14, 5, ripple, 3, 1);
    px(ctx, (9 + shift) % 13, 12, ripple, 2, 1);
    frames.push(canvas);
  }
  return frames;
}

function buildTreeSprite(variant = 0) {
  const { canvas, ctx } = createOffscreen(32, 40);
  px(ctx, 13, 25, '#1d1410', 6, 13);
  px(ctx, 14, 25, '#4a3222', 4, 12);
  px(ctx, 14, 26, '#61432e', 2, 10);
  if (variant === 0 || variant === 2) {
    const isMeadow = variant === 2;
    const layers = isMeadow
      ? [
          { cx: 16, cy: 17, r: 11, c: '#172e1c' },
          { cx: 16, cy: 17, r: 10, c: '#27542f' },
          { cx: 15, cy: 15, r: 9, c: '#36703e' },
          { cx: 14, cy: 12, r: 6, c: '#488c4f' },
        ]
      : [
          { cx: 16, cy: 17, r: 12, c: '#112217' },
          { cx: 16, cy: 17, r: 11, c: '#1a3622' },
          { cx: 15, cy: 15, r: 10, c: '#244a2d' },
          { cx: 14, cy: 12, r: 7, c: '#31613a' },
        ];
    for (const l of layers) {
      ctx.fillStyle = l.c;
      for (let y = -l.r; y <= l.r; y++) {
        for (let x = -l.r; x <= l.r; x++) {
          if (x * x + y * y <= l.r * l.r) ctx.fillRect(l.cx + x, l.cy + y, 1, 1);
        }
      }
    }
  } else {
    const tiers = [
      { topY: 16, h: 12, halfW: 12 },
      { topY: 10, h: 10, halfW: 9 },
      { topY: 4, h: 9, halfW: 6 },
    ];
    for (const t of tiers) {
      for (let row = 0; row < t.h; row++) {
        const w = Math.max(1, Math.round(((row + 1) / t.h) * t.halfW));
        px(ctx, 16 - w - 1, t.topY + row, '#102116', (w + 1) * 2, 1);
        px(ctx, 16 - w, t.topY + row, '#1b3824', w * 2, 1);
      }
    }
  }
  return canvas;
}

function buildStumpSprite() {
  const { canvas, ctx } = createOffscreen(16, 16);
  px(ctx, 4, 8, '#1d1410', 8, 6);
  px(ctx, 5, 9, '#5e402c', 6, 4);
  px(ctx, 5, 8, '#a67d56', 6, 2);
  px(ctx, 6, 8, '#c79f75', 4, 1);
  return canvas;
}

function buildSaplingSprite() {
  const { canvas, ctx } = createOffscreen(16, 16);
  px(ctx, 7, 10, '#4a3222', 2, 5);
  px(ctx, 5, 6, '#27542f', 6, 5);
  px(ctx, 6, 5, '#488c4f', 4, 4);
  return canvas;
}

function buildRockSprite() {
  const { canvas, ctx } = createOffscreen(16, 16);
  px(ctx, 3, 6, '#181c20', 10, 8);
  px(ctx, 4, 5, '#181c20', 8, 10);
  px(ctx, 4, 6, '#4c5661', 8, 7);
  px(ctx, 4, 6, '#6d7a87', 5, 3);
  px(ctx, 6, 5, '#2f5c37', 4, 2);
  return canvas;
}

function buildBushSprite(withBerries = true) {
  const { canvas, ctx } = createOffscreen(16, 16);
  px(ctx, 3, 5, '#112116', 10, 9);
  px(ctx, 3, 6, '#1b3823', 10, 7);
  px(ctx, 4, 6, '#274f31', 8, 5);
  px(ctx, 5, 5, '#356940', 6, 3);
  if (withBerries) {
    px(ctx, 5, 8, '#c93838', 2, 2);
    px(ctx, 10, 7, '#c93838', 2, 2);
    px(ctx, 8, 10, '#c93838', 2, 2);
  }
  return canvas;
}

function buildPlantSprite(kind) {
  const { canvas, ctx } = createOffscreen(16, 16);
  if (kind === 'fern') {
    px(ctx, 4, 8, '#1e4226', 8, 5);
    px(ctx, 3, 7, '#346b3b', 4, 3);
    px(ctx, 9, 7, '#346b3b', 4, 3);
    px(ctx, 6, 5, '#488c4f', 4, 4);
  } else if (kind === 'grass') {
    px(ctx, 4, 8, '#2f5c35', 1, 6);
    px(ctx, 7, 6, '#488c4f', 1, 8);
    px(ctx, 10, 7, '#346b3b', 1, 7);
    px(ctx, 12, 9, '#5ea862', 1, 5);
  } else {
    px(ctx, 5, 4, '#4e753f', 1, 10);
    px(ctx, 8, 3, '#5c8749', 1, 11);
    px(ctx, 11, 5, '#4e753f', 1, 9);
    px(ctx, 8, 2, '#6e4e35', 1, 3);
  }
  return canvas;
}

function buildDriftwoodSprite() {
  const { canvas, ctx } = createOffscreen(16, 16);
  px(ctx, 2, 9, '#241a13', 12, 4);
  px(ctx, 3, 10, '#6e523c', 10, 2);
  px(ctx, 4, 10, '#8a694f', 6, 1);
  return canvas;
}

function buildFlowerSprite(color) {
  const { canvas, ctx } = createOffscreen(8, 8);
  px(ctx, 3, 4, '#244d2a', 2, 3);
  px(ctx, 2, 2, color, 4, 2);
  px(ctx, 3, 1, color, 2, 4);
  px(ctx, 3, 2, '#f5e17d', 2, 1);
  return canvas;
}

function buildMushroomSprite(isToadstool = false) {
  const { canvas, ctx } = createOffscreen(8, 8);
  px(ctx, 3, 4, '#d9cfc1', 2, 3);
  px(ctx, 1, 2, '#241313', 6, 3);
  px(ctx, 2, 2, isToadstool ? '#c93838' : '#8c6544', 4, 2);
  if (isToadstool) {
    px(ctx, 3, 2, '#f2e9dc', 1, 1);
    px(ctx, 5, 3, '#f2e9dc', 1, 1);
  }
  return canvas;
}

function buildPlayerSprites() {
  const dirs = ['down', 'up', 'left', 'right'];
  const frames = {};
  for (const dir of dirs) {
    frames[dir] = [];
    for (let step = 0; step < 3; step++) {
      const { canvas, ctx } = createOffscreen(16, 20);
      const bob = step === 0 ? 0 : -1;
      px(ctx, 4, 2 + bob, '#14171c', 8, 12);
      px(ctx, 4, 3 + bob, '#3b4a59', 8, 5);
      if (dir === 'down') {
        px(ctx, 5, 5 + bob, '#e0b896', 6, 4);
        px(ctx, 6, 6 + bob, '#1b1d21', 1, 2);
        px(ctx, 9, 6 + bob, '#1b1d21', 1, 2);
      } else if (dir === 'left') {
        px(ctx, 4, 5 + bob, '#e0b896', 4, 4);
        px(ctx, 5, 6 + bob, '#1b1d21', 1, 2);
      } else if (dir === 'right') {
        px(ctx, 8, 5 + bob, '#e0b896', 4, 4);
        px(ctx, 10, 6 + bob, '#1b1d21', 1, 2);
      }
      px(ctx, 4, 9 + bob, '#785038', 8, 5);
      px(ctx, 4, 12 + bob, '#2e231c', 8, 1);
      const leftLegY = step === 1 ? 14 : 15;
      const rightLegY = step === 2 ? 14 : 15;
      px(ctx, 5, leftLegY, '#332822', 2, 3);
      px(ctx, 9, rightLegY, '#332822', 2, 3);
      frames[dir].push(canvas);
    }
  }
  return frames;
}

export function buildProceduralItemIcons() {
  const icons = {};
  const make = (id, fn) => {
    const { canvas, ctx } = createOffscreen(16, 16);
    fn(ctx);
    icons[id] = canvas;
  };
  make('wood', (c) => {
    px(c, 3, 5, '#2b1b12', 10, 6);
    px(c, 4, 6, '#7a5236', 8, 4);
    px(c, 4, 6, '#9c6c49', 8, 2);
    px(c, 10, 6, '#c79f75', 2, 4);
  });
  make('stick', (c) => {
    px(c, 3, 11, '#4a3222', 2, 2);
    px(c, 5, 9, '#6e4b33', 2, 2);
    px(c, 7, 7, '#6e4b33', 2, 2);
    px(c, 9, 5, '#8c6244', 2, 2);
    px(c, 11, 3, '#8c6244', 2, 2);
  });
  make('stone', (c) => {
    px(c, 4, 5, '#23282e', 8, 7);
    px(c, 5, 6, '#6d7a87', 6, 5);
    px(c, 5, 6, '#95a4b3', 4, 2);
  });
  make('flint', (c) => {
    px(c, 5, 4, '#1b1f24', 6, 8);
    px(c, 6, 5, '#3b424d', 4, 6);
    px(c, 7, 5, '#687487', 2, 3);
  });
  make('berries', (c) => {
    px(c, 6, 3, '#3b6e3c', 4, 2);
    px(c, 4, 6, '#c93838', 4, 4);
    px(c, 8, 7, '#a82828', 4, 4);
    px(c, 5, 7, '#f27979', 1, 1);
  });
  make('apple', (c) => {
    px(c, 7, 3, '#4a3222', 2, 2);
    px(c, 8, 3, '#488c4f', 2, 1);
    px(c, 4, 5, '#c93838', 8, 7);
    px(c, 5, 6, '#e65353', 3, 3);
  });
  make('pine_cone', (c) => {
    px(c, 5, 4, '#3b281c', 6, 8);
    px(c, 6, 5, '#6e4b33', 4, 6);
    px(c, 6, 6, '#8f6547', 2, 2);
  });
  make('plant_fiber', (c) => {
    px(c, 4, 9, '#3d733e', 8, 3);
    px(c, 5, 6, '#589e59', 6, 3);
    px(c, 6, 4, '#72bd73', 4, 2);
  });
  make('mushroom', (c) => {
    px(c, 6, 8, '#d9cfc1', 4, 5);
    px(c, 4, 4, '#8c6544', 8, 4);
    px(c, 5, 5, '#ad805a', 4, 2);
  });
  make('toadstool', (c) => {
    px(c, 6, 8, '#d9cfc1', 4, 5);
    px(c, 4, 4, '#c93838', 8, 4);
    px(c, 5, 5, '#f2e9dc', 2, 1);
    px(c, 9, 6, '#f2e9dc', 1, 1);
  });
  make('flower', (c) => {
    px(c, 7, 8, '#3b6e3c', 2, 5);
    px(c, 5, 4, '#5b8ee6', 6, 4);
    px(c, 7, 5, '#f5e17d', 2, 2);
  });
  make('wooden_axe', (c) => {
    px(c, 4, 11, '#5e402c', 2, 2);
    px(c, 6, 9, '#7a5236', 2, 2);
    px(c, 8, 7, '#7a5236', 2, 2);
    px(c, 9, 4, '#9c6c49', 4, 4);
    px(c, 12, 5, '#c79f75', 1, 3);
  });
  make('wooden_pickaxe', (c) => {
    px(c, 4, 11, '#5e402c', 2, 2);
    px(c, 6, 9, '#7a5236', 2, 2);
    px(c, 8, 7, '#7a5236', 2, 2);
    px(c, 6, 3, '#9c6c49', 6, 2);
    px(c, 11, 5, '#9c6c49', 2, 4);
  });
  return icons;
}

export function buildProceduralAtlas() {
  return {
    forestGrass: buildForestGrassTiles(),
    meadowGrass: buildMeadowGrassTiles(),
    sand: buildSandTiles(),
    dirt: buildDirtTiles(),
    deepWater: buildWaterFrames(true),
    shallowWater: buildWaterFrames(false),
    trees: [buildTreeSprite(0), buildTreeSprite(1), buildTreeSprite(2)],
    stump: buildStumpSprite(),
    sapling: buildSaplingSprite(),
    rock: buildRockSprite(),
    rockSmall: buildRockSprite(),
    rockMoss: buildRockSprite(),
    bushBerries: buildBushSprite(true),
    bushPlain: buildBushSprite(false),
    bushBare: buildBushSprite(false),
    fern: buildPlantSprite('fern'),
    grassTall: buildPlantSprite('grass'),
    reeds: buildPlantSprite('reeds'),
    driftwood: buildDriftwoodSprite(),
    flowers: [buildFlowerSprite('#d95b5b'), buildFlowerSprite('#6898d9'), buildFlowerSprite('#d9c15b')],
    mushroom: buildMushroomSprite(false),
    toadstool: buildMushroomSprite(true),
    player: buildPlayerSprites(),
    itemIcons: buildProceduralItemIcons(),
  };
}
