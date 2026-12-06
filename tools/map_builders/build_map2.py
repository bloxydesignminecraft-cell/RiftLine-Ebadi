import json, random
import numpy as np
from PIL import Image, ImageDraw

U = '/mnt/user-data/uploads/'
OUT = '/mnt/user-data/outputs/'
T = 16
W, H = 48, 32
random.seed(11)

def load(n): return Image.open(U + n).convert('RGBA')
def tl(sheet, row, col): return sheet.crop((col*T, row*T, col*T+T, row*T+T))
def cut(im, i, w, h, cols):
    return im.crop(((i % cols)*w, (i//cols)*h, (i % cols)*w+w, (i//cols)*h+h))

S06 = load('06_abandoned_zone_tileset.png')
S05 = load('05_industrial_zone_tileset.png')
prop_sheet, build_sheet = load('props_and_vehicles.png'), load('buildable_structures.png')
prop  = lambda i: cut(prop_sheet, i, 32, 32, 6)
build = lambda i: cut(build_sheet, i, 32, 32, 7)

# ---------- ground ----------
ground = [[None]*W for _ in range(H)]
zone = [['floor']*W for _ in range(H)]
solid = [[0]*W for _ in range(H)]
def paint(x, y, sheet, row, kind, cols=8):
    if 0 <= x < W and 0 <= y < H:
        ground[y][x] = tl(sheet, row, random.randrange(cols)); zone[y][x] = kind
def paint4(x, y, *a, **k):                      # paint tile + its 3 mirrors
    for p in {(x, y), (W-1-x, y), (x, H-1-y), (W-1-x, H-1-y)}: paint(p[0], p[1], *a, **k)
def wall(x, y):
    for p in {(x, y), (W-1-x, y), (x, H-1-y), (W-1-x, H-1-y)}:
        px, py = p
        ground[py][px] = tl(S06, 3, random.choice([0, 2, 4, 6])); zone[py][px] = 'wall'; solid[py][px] = 1

for y in range(H):
    for x in range(W): paint(x, y, S06, 0, 'floor')

# ring road around the keep, cross roads, spawn exits (muddy dirt)
def dirt(x, y): paint4(x, y, S06, 1, 'road')
for x in range(14, 34):
    for y in (6, 7): dirt(x, y)
for y in range(6, 26):
    for x in (14, 15): dirt(x, y)
for x in range(2, 18):
    for y in (15, 16): dirt(x, y)
for y in range(2, 10):
    for x in (23, 24): dirt(x, y)
for x in range(11, 14):                      # spawn right exit -> ring
    for y in (5, 6, 7): dirt(x, y)
for y in range(9, 15):                       # spawn bottom exit -> side road
    for x in (5, 6, 7): dirt(x, y)

# keep floor (metal panels) and spawn floor
for y in range(11, 21):
    for x in range(19, 29): paint(x, y, S05, 1, 'keep')
for y in range(2, 9):
    for x in range(2, 11): paint4(x, y, S05, 0, 'spawn')

# walls: border, keep with 4 gates, spawn rooms with 2 exits
for y in range(H):
    for x in range(W):
        if x < 2 or y < 2 or x >= W-2 or y >= H-2: wall(x, y)
for x in range(18, 30):
    for y in (10, 21):
        if not 22 <= x <= 25: wall(x, y)
for y in range(10, 22):
    for x in (18, 29):
        if not 14 <= y <= 17: wall(x, y)
for y in range(2, 10):
    if not 5 <= y <= 7: wall(11, y)
for x in range(2, 12):
    if not 5 <= x <= 7: wall(x, 9)

# ---------- objects ----------
objs, placed = [], set()
def add(kind, img, x, y, collider=None, tag=None, light=None):
    objs.append(dict(kind=kind, img=img, x=x, y=y, w=img.width, h=img.height, collider=collider, tag=tag, light=light))
COL_BIG, COL_MID, COL_SMALL, COL_CAR = (3,12,26,16), (7,14,18,12), (10,16,12,10), (2,12,28,16)
def sym(kind, spr, tx, ty, collider, w=2, h=2, tag=None, light=None):
    for mx in (0, 1):
        for my in (0, 1):
            x = W - tx - w if mx else tx
            y = H - ty - h if my else ty
            if (x, y, kind) in placed: continue
            placed.add((x, y, kind))
            img = spr.transpose(Image.FLIP_LEFT_RIGHT) if mx else spr
            add(kind, img, x*T, y*T, collider, tag, light=(None if not light else (x*T+w*T//2, y*T+h*T//2, *light)))

# spawn rooms
sym('tent', prop(12), 3, 3, (4,12,24,16))
sym('campfire', build(6), 7, 3, COL_MID, light=(95, 1.0))
# cover (سنگر)
sym('stone_wall', build(1), 12, 11, COL_BIG, tag='cover')
sym('wood_crate', build(0), 12, 13, COL_BIG, tag='cover')
sym('sandbags', build(12), 16, 12, COL_BIG, tag='cover')
sym('stone_wall', build(1), 19, 11, COL_BIG, tag='cover')          # inside keep
# barricade line (16px tiles) next to the keep corner
for bx, by in [(16, 9), (17, 9)]:
    sym('barricade', tl(S06, 3, 1), bx, by, (0,0,16,16), w=1, h=1, tag='cover')
# loot / heal / hazards
sym('chest', build(4), 19, 3, COL_MID, tag='loot')
sym('medkit', prop(17), 9, 11, COL_MID, tag='heal')
sym('red_barrel', prop(0), 21, 8, COL_SMALL, tag='explosive')
sym('toxic_barrel', prop(1), 21, 4, COL_SMALL, tag='hazard')
sym('cone', tl(S05, 2, 0), 21, 9, (2,6,12,8), w=1, h=1)
sym('lamp', build(9), 12, 2, COL_SMALL, light=(80, 0.8))
# keep center
add('chest', build(4), 23*T, 15*T, COL_MID, 'loot')
for lx, ly in [(21,13)]:
    sym('lamp', build(9), lx, ly, COL_SMALL, light=(80, 0.6))
# road-end decor
add('car', prop(7), 3*T, 15*T, COL_CAR)
add('car', prop(7).transpose(Image.FLIP_LEFT_RIGHT), 43*T, 15*T, COL_CAR)
add('container', prop(15), 23*T, 2*T, (2,10,28,18), 'cover')
add('container', prop(15), 23*T, 28*T, (2,10,28,18), 'cover')

# dark vegetation / debris (no collision)
occ = set()
for o in objs:
    for yy in range(o['y']//T-1, (o['y']+o['h'])//T+1):
        for xx in range(o['x']//T-1, (o['x']+o['w'])//T+1): occ.add((xx, yy))
n = tries = 0
while n < 55 and tries < 4000:
    tries += 1
    x, y = random.randrange(2, W-2), random.randrange(2, H-2)
    if zone[y][x] != 'floor' or (x, y) in occ: continue
    if abs(x-24) < 8 and abs(y-16) < 8: continue
    spr = tl(S06, 2, random.randrange(8)) if random.random() < .85 else tl(S05, 2, random.choice([0,1,2,3]))
    add('decor', spr, x*T, y*T)
    for dx in (-1,0,1):
        for dy in (-1,0,1): occ.add((x+dx, y+dy))
    n += 1

# ---------- render + lighting ----------
img = Image.new('RGBA', (W*T, H*T))
for y in range(H):
    for x in range(W): img.paste(ground[y][x], (x*T, y*T))
for o in sorted(objs, key=lambda o: o['y'] + o['h']):
    img.alpha_composite(o['img'], (o['x'], o['y']))

a = np.asarray(img.convert('RGB')).astype(np.float32) / 255
yy, xx = np.mgrid[0:H*T, 0:W*T]
amb = np.array([0.56, 0.62, 0.80], np.float32)
fac = np.ones((H*T, W*T, 3), np.float32) * amb
warm = np.array([1.0, 0.70, 0.38], np.float32)
lights = []
for o in objs:
    if o['light']:
        lx, ly, r, k = o['light']; lights.append((lx, ly, r, k))
        d2 = (xx-lx)**2 + (yy-ly)**2
        fac += warm * (np.exp(-d2 / (2*(r/2.2)**2)) * 0.75 * k)[..., None]
vig = 1 - 0.38 * (((xx-W*T/2)/(W*T/2))**2 + ((yy-H*T/2)/(H*T/2))**2) / 2
fac *= vig[..., None]
res = np.clip(a * fac, 0, 1)
final = Image.fromarray((res*255).astype(np.uint8))
final.save(OUT + 'map2_dark_1x.png')
final.resize((W*T*3, H*T*3), Image.NEAREST).save(OUT + 'map2_dark_preview_3x.png')

# ---------- json ----------
spawns = [dict(x=px*T, y=py*T, w=9*T, h=7*T) for px, py in [(2,2),(37,2),(2,23),(37,23)]]
data = dict(tile_size=T, width_tiles=W, height_tiles=H, width_px=W*T, height_px=H*T,
    collision_grid=solid, spawn_zones=spawns,
    lights=[dict(x=l[0], y=l[1], radius=l[2], intensity=l[3]) for l in lights],
    objects=[dict(type=o['kind'], tag=o['tag'], x=o['x'], y=o['y'], w=o['w'], h=o['h'],
                  collider=(dict(x=o['x']+o['collider'][0], y=o['y']+o['collider'][1], w=o['collider'][2], h=o['collider'][3]) if o['collider'] else None))
             for o in sorted(objs, key=lambda o: o['y']+o['h']) if o['kind'] != 'decor'])
json.dump(data, open(OUT + 'map2_dark_data.json', 'w'))
print('ok', len(objs), n)
