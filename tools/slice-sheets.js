// Slices the Flow-generated sheets (magenta background) into small transparent game-size PNGs.
// Usage: node tools/slice-sheets.js   (needs: npm i jpeg-js pngjs inside /tools)
const fs = require('fs');
const path = require('path');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'assets', 'source');
const OUT = path.join(ROOT, 'assets', 'sprites');
fs.mkdirSync(OUT, { recursive: true });

function load(file) {
  return jpeg.decode(fs.readFileSync(path.join(SRC, file)), { useTArray: true });
}

function isBg(d, i) {
  const r = d[i], g = d[i + 1], b = d[i + 2];
  return r > 110 && b > 110 && g < Math.min(r, b) - 45;
}

// Crop region, key magenta, keep significant connected components, return tight RGBA bitmap.
function extract(img, [x0, y0, x1, y1]) {
  const w = x1 - x0, h = y1 - y0;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + (x0 + x)) * 4;
      mask[y * w + x] = isBg(img.data, i) ? 0 : 1;
    }
  const label = new Int32Array(w * h);
  const comps = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    const id = comps.length + 1;
    const stack = [s];
    label[s] = id;
    let area = 0, minx = w, miny = h, maxx = 0, maxy = 0;
    while (stack.length) {
      const p = stack.pop();
      area++;
      const px = p % w, py = (p / w) | 0;
      if (px < minx) minx = px; if (px > maxx) maxx = px;
      if (py < miny) miny = py; if (py > maxy) maxy = py;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const nx = px + dx, ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (mask[n] && !label[n]) { label[n] = id; stack.push(n); }
        }
    }
    comps.push({ id, area, minx, miny, maxx, maxy });
  }
  const biggest = Math.max(...comps.map((c) => c.area));
  const keep = new Set(comps.filter((c) => c.area >= biggest * 0.06).map((c) => c.id));
  let minx = w, miny = h, maxx = 0, maxy = 0;
  for (const c of comps) if (keep.has(c.id)) {
    minx = Math.min(minx, c.minx); miny = Math.min(miny, c.miny);
    maxx = Math.max(maxx, c.maxx); maxy = Math.max(maxy, c.maxy);
  }
  const bw = maxx - minx + 1, bh = maxy - miny + 1;
  const out = new Uint8Array(bw * bh * 4);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const l = label[(miny + y) * w + (minx + x)];
      if (!keep.has(l)) continue;
      const i = ((y0 + miny + y) * img.width + (x0 + minx + x)) * 4;
      const o = (y * bw + x) * 4;
      out[o] = img.data[i]; out[o + 1] = img.data[i + 1]; out[o + 2] = img.data[i + 2]; out[o + 3] = 255;
    }
  return { w: bw, h: bh, data: out };
}

// Downscale to fit inside maxW x maxH (aspect kept) using per-block median colour (keeps pixel-art crisp).
function fit(bm, maxW, maxH) {
  const s = Math.min(maxW / bm.w, maxH / bm.h);
  const tw = Math.max(1, Math.round(bm.w * s)), th = Math.max(1, Math.round(bm.h * s));
  const out = new Uint8Array(tw * th * 4);
  for (let ty = 0; ty < th; ty++)
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = Math.floor((tx * bm.w) / tw), sx1 = Math.max(sx0 + 1, Math.floor(((tx + 1) * bm.w) / tw));
      const sy0 = Math.floor((ty * bm.h) / th), sy1 = Math.max(sy0 + 1, Math.floor(((ty + 1) * bm.h) / th));
      // shrink block to its central 60% to dodge outline bleed
      const cx0 = sx0 + Math.floor((sx1 - sx0) * 0.2), cx1 = Math.max(cx0 + 1, sx1 - Math.floor((sx1 - sx0) * 0.2));
      const cy0 = sy0 + Math.floor((sy1 - sy0) * 0.2), cy1 = Math.max(cy0 + 1, sy1 - Math.floor((sy1 - sy0) * 0.2));
      const R = [], G = [], B = []; let opaque = 0, total = 0;
      for (let y = cy0; y < cy1; y++)
        for (let x = cx0; x < cx1; x++) {
          const i = (y * bm.w + x) * 4; total++;
          if (bm.data[i + 3]) { opaque++; R.push(bm.data[i]); G.push(bm.data[i + 1]); B.push(bm.data[i + 2]); }
        }
      if (opaque * 2 < total) continue;
      const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
      const o = (ty * tw + tx) * 4;
      out[o] = med(R); out[o + 1] = med(G); out[o + 2] = med(B); out[o + 3] = 255;
    }
  return { w: tw, h: th, data: out };
}

// Place bitmap bottom-centre on a canvas of cw x ch.
function onCanvas(bm, cw, ch) {
  const png = new PNG({ width: cw, height: ch });
  const ox = Math.floor((cw - bm.w) / 2), oy = ch - bm.h;
  for (let y = 0; y < bm.h; y++)
    for (let x = 0; x < bm.w; x++) {
      const i = (y * bm.w + x) * 4;
      const o = ((oy + y) * cw + ox + x) * 4;
      for (let k = 0; k < 4; k++) png.data[o + k] = bm.data[i + k];
    }
  return png;
}

const save = (name, png) => fs.writeFileSync(path.join(OUT, name + '.png'), PNG.sync.write(png));
const previews = [];
function make(img, name, region, cw, ch, fw = cw, fh = ch) {
  const bm = fit(extract(img, region), fw, fh);
  const png = onCanvas(bm, cw, ch);
  save(name, png);
  previews.push({ name, png });
}

const sheet2 = load('sheet2.jpg');
const sheet3 = load('sheet3.jpg');
const chara = load('character.jpg');

// Character: 16x20 poses
make(chara, 'player_down', [10, 40, 335, 571], 16, 20);
make(chara, 'player_up', [355, 40, 680, 571], 16, 20);
make(chara, 'player_right', [725, 40, 1024, 571], 16, 20);

// Trees (32x40 canvas)
const treeRegions = [[22, 50, 172, 218], [176, 36, 352, 218], [358, 36, 522, 218], [524, 36, 692, 218], [694, 90, 848, 218], [850, 30, 1002, 218]];
treeRegions.forEach((r, i) => make(sheet2, 'tree' + (i + 1), r, 32, 40));

// Rocks (16x16)
make(sheet2, 'rock_small', [520, 245, 580, 290], 16, 16);
make(sheet2, 'rock_med', [582, 232, 645, 290], 16, 16);
make(sheet2, 'rock_moss', [650, 225, 722, 290], 16, 16);
// Logs / stumps
make(sheet2, 'stump', [40, 222, 135, 292], 16, 16);
make(sheet2, 'log_mossy', [140, 222, 275, 292], 16, 16);
make(sheet2, 'log_pile', [278, 222, 365, 292], 16, 16);

// Bushes (16x16)
const bush = [
  ['bush_berries', [195, 335, 278, 412]], ['bush_bare', [312, 335, 402, 412]], ['bush_plain', [414, 335, 494, 412]],
  ['bush_white', [514, 335, 598, 412]], ['fern', [716, 335, 812, 412]], ['grass_tall', [832, 335, 900, 412]],
];
bush.forEach(([n, r]) => make(sheet3, n, r, 16, 16));
// Forest floor (8x8..16x16)
make(sheet3, 'toadstool', [222, 424, 270, 482], 8, 8);
make(sheet3, 'mushroom_brown', [330, 428, 385, 482], 8, 8);
make(sheet3, 'flower_blue', [538, 428, 585, 485], 8, 8);
make(sheet3, 'flower_yellow', [636, 428, 685, 485], 8, 8);
make(sheet3, 'reeds', [735, 424, 785, 490], 16, 16);

// Contact sheet preview (6x, on dark bg)
const S = 6, cols = 8, cell = 36 * S;
const rows = Math.ceil(previews.length / cols);
const prev = new PNG({ width: cols * cell, height: rows * cell });
for (let i = 0; i < prev.data.length; i += 4) { prev.data[i] = 40; prev.data[i + 1] = 60; prev.data[i + 2] = 44; prev.data[i + 3] = 255; }
previews.forEach((p, n) => {
  const ox = (n % cols) * cell + 6, oy = Math.floor(n / cols) * cell + 6;
  for (let y = 0; y < p.png.height * S; y++)
    for (let x = 0; x < p.png.width * S; x++) {
      const si = (((y / S) | 0) * p.png.width + ((x / S) | 0)) * 4;
      if (!p.png.data[si + 3]) continue;
      const o = ((oy + y) * prev.width + ox + x) * 4;
      for (let k = 0; k < 4; k++) prev.data[o + k] = p.png.data[si + k];
    }
});
fs.writeFileSync(path.join(OUT, '_preview.png'), PNG.sync.write(prev));
console.log('ok', previews.map((p) => p.name).join(' '));
