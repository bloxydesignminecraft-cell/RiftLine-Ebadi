import json, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance

U = '/mnt/user-data/uploads/'; OUT = '/mnt/user-data/outputs/'
T = 16; W, H = 56, 36
random.seed(21)

def load(n): return Image.open(U + n).convert('RGBA')
def tl(sheet, row, col): return sheet.crop((col*T, row*T, col*T+T, row*T+T))
def cut(im, i, w, h, cols): return im.crop(((i%cols)*w, (i//cols)*h, (i%cols)*w+w, (i//cols)*h+h))
S05, S06, TER = load('05_industrial_zone_tileset.png'), load('06_abandoned_zone_tileset.png'), load('terrain_master_tileset.png')
prop_s, build_s, bld_s = load('props_and_vehicles.png'), load('buildable_structures.png'), load('buildings_exteriors.png')
prop  = lambda i: cut(prop_s, i, 32, 32, 6)
build = lambda i: cut(build_s, i, 32, 32, 7)
bld   = lambda i: cut(bld_s, i, 64, 64, 4)
rnd = lambda n=4: random.randrange(n)
flip = lambda im: im.transpose(Image.FLIP_LEFT_RIGHT)

# ---------- ground ----------
ground = [[None]*W for _ in range(H)]; zone = [['yard']*W for _ in range(H)]; grid = [[0]*W for _ in range(H)]
def put(x, y, img, z): ground[y][x] = img; zone[y][x] = z
for y in range(H):
    for x in range(W): put(x, y, tl(S06, 0, rnd(8)), 'yard')
# oily dirt patches
for _ in range(26):
    cx, cy, r = rnd(W), rnd(H), random.choice([1.2, 1.8, 2.4])
    for y in range(H):
        for x in range(W):
            if math.hypot(x-cx, y-cy) < r: put(x, y, ImageEnhance.Brightness(tl(S06, 1, rnd(8))).enhance(.55), 'dirt')
# asphalt roads
for x in range(2, W-2):
    for y in range(16, 20): put(x, y, tl(TER, 13, 0), 'road')
for y in range(2, H-2):
    for x in range(26, 30): put(x, y, tl(TER, 13, 0), 'road')
# spawn yards (concrete) + hazard-striped gate
for side in (0, 1):
    for y in range(12, 24):
        for x in range(2, 10):
            xx = W-1-x if side else x
            put(xx, y, tl(S05, 0, rnd(8)), 'spawn')
    for y in range(15, 21):
        xx = W-1-9 if side else 9
        put(xx, y, tl(S05, 3, 7), 'gate')
# outer brick wall
for y in range(H):
    for x in range(W):
        if x < 2 or y < 2 or x >= W-2 or y >= H-2: put(x, y, tl(TER, 17, rnd()), 'wall'); grid[y][x] = 1

# puddles (drawn on the ground layer)
gimg = Image.new('RGBA', (W*T, H*T))
for y in range(H):
    for x in range(W): gimg.paste(ground[y][x], (x*T, y*T))
pd = ImageDraw.Draw(gimg)
puddles = []
for _ in range(34):
    x, y = random.randrange(40, (W//2)*T-8), random.randrange(40, (H-2)*T-20)
    if zone[y//T][x//T] in ('wall', 'gate'): continue
    puddles.append((x, y, random.randrange(10, 22), random.randrange(4, 8)))
def draw_puddle(x, y, w, h):
    pd.ellipse([x-w, y-h, x+w, y+h], fill=(18, 30, 62, 255))
    pd.ellipse([x-w+2, y-h+1, x+w-2, y+h-1], fill=(30, 52, 96, 255))
    pd.line([x-w//2, y-h//3, x+w//3, y-h//3], fill=(88, 128, 190, 255))
    pd.point((x+w//3, y+h//3), fill=(150, 185, 230, 255))
    if random.random() < .5: pd.ellipse([x-3, y-1, x+3, y+2], outline=(120, 160, 215, 255))   # ripple
for (x, y, w, h) in puddles:
    draw_puddle(x, y, w, h); draw_puddle(W*T-x, y, w, h)
# lane markings (white dashes) on the roads
for x in range(40, W*T-40, 40):
    if not (26*T-8 < x < 30*T+8): pd.rectangle([x, 17*T+14, x+14, 17*T+15], fill=(170,176,190,255)); pd.rectangle([x, 18*T+2, x+14, 18*T+3], fill=(170,176,190,255))
for y in range(40, H*T-40, 40):
    if not (15*T < y < 20*T): pd.rectangle([27*T+14, y, 27*T+15, y+14], fill=(170,176,190,255)); pd.rectangle([28*T+2, y, 28*T+3, y+14], fill=(170,176,190,255))
ground_img = gimg

# ---------- objects ----------
objs, placed = [], set()
def add(kind, img, x, y, col=None, tag=None, lights=()):
    objs.append(dict(kind=kind, img=img, x=x, y=y, w=img.width, h=img.height, col=col, tag=tag, lights=lights))
BIG, MID, SMALL, BLD, CAR = (3,12,26,16), (7,14,18,12), (10,16,12,10), (3,18,58,44), (2,12,28,16)
def symL(kind, spr, tx, ty, col, w=2, h=2, tag=None, lights=()):          # left/right mirror
    for m in (0, 1):
        x = W - tx - w if m else tx
        if (x, ty, kind) in placed: continue
        placed.add((x, ty, kind))
        ls = tuple((x*T + lx*(w*T) if not m else x*T + (1-lx)*(w*T), ty*T + ly*(h*T), *rest) for lx, ly, *rest in lights)
        add(kind, flip(spr) if m else spr, x*T, ty*T, col, tag, ls)

# buildings: factory block (top) and warehouses (bottom)
win = [(.31, .70, 34, .9), (.72, .70, 34, .9)]               # window glow (relative)
symL('factory_wood', bld(0), 14, 3, BLD, 4, 4, 'building', win)
symL('factory_brick', bld(2), 18, 3, BLD, 4, 4, 'building', win)
symL('warehouse', bld(1), 14, 29, BLD, 4, 4, 'building')
symL('warehouse', bld(11), 18, 29, BLD, 4, 4, 'building')
symL('watchtower', bld(7), 22, 9, (10,34,44,28), 4, 4, 'cover')
symL('bunker', bld(6), 22, 23, (4,26,56,32), 4, 4, 'cover')
# central yard
symL('truck', prop(8), 22, 15, CAR, tag='cover')
symL('red_barrel', prop(0), 21, 18, SMALL, tag='explosive')
symL('red_barrel', prop(0), 23, 19, SMALL, tag='explosive')
# concrete barriers (jersey-style) chicanes along the road
for bx, by in [(13, 14), (15, 14), (13, 20), (15, 20)]: symL('barrier', build(1), bx, by, BIG, tag='cover')
# spawn side gate cover (crates) and spawn stuff
for cy in (12, 13, 14, 21, 22, 23): symL('crate_wall', tl(S05, 3, random.choice([0,2,4,6])), 10, cy, (0,0,16,16), 1, 1, 'cover')
symL('generator', prop(9), 3, 13, MID)
symL('medkit', prop(17), 3, 21, MID, tag='heal')
symL('lamp', build(9), 7, 12, SMALL, lights=((.5, .12, 120, 1.0),))
symL('lamp', build(9), 7, 22, SMALL, lights=((.5, .12, 120, 1.0),))
# street lamps along the central road (warm cones)
for ly in (6, 12, 24, 29): symL('lamp', build(9), 24, ly, SMALL, lights=((.5, .12, 120, 1.0),))
# loot + hazards
symL('chest', build(4), 23, 7, MID, tag='loot'); symL('chest', build(4), 23, 27, MID, tag='loot')
symL('toxic_barrel', prop(1), 31, 31, SMALL, tag='hazard') if False else None
symL('toxic_barrel', prop(1), 12, 26, SMALL, tag='hazard')
symL('weapons_case', prop(3), 11, 17, MID, tag='loot') if False else None
symL('warning_sign', prop(16), 11, 18, SMALL)
# side-yard clutter (not crowded)
symL('tank', prop(10), 4, 4, MID); symL('tires', prop(13), 8, 4, MID, tag='cover')
symL('power_pole', prop(11), 10, 8, SMALL)
symL('pallet', prop(22), 4, 30, MID, tag='cover'); symL('crate', prop(2), 7, 29, MID, tag='cover'); symL('terminal', prop(18), 9, 31, MID)
symL('container', prop(15), 18, 12, (2,10,28,18), tag='cover') if False else None
symL('container', prop(15), 7, 25, (2,10,28,18), tag='cover')

# small debris
occ = {(o['x']//T+dx, o['y']//T+dy) for o in objs for dx in range(-1, o['w']//T+1) for dy in range(-1, o['h']//T+1)}
d = 0
while d < 36:
    x, y = random.randrange(3, W//2), random.randrange(3, H-3)
    if zone[y][x] in ('yard', 'dirt') and (x, y) not in occ:
        add('decor', tl(S06, 2, random.choice([0,1,2,3,4,5,6,7])) if random.random() < .7 else tl(S05, 2, random.choice([0,2,3,4,7])), x*T, y*T)
        mx = W-1-x
        add('decor', tl(S06, 2, random.randrange(8)), mx*T, y*T)
        occ.add((x, y)); d += 1

# ---------- render ----------
img = ground_img.copy()
for o in sorted(objs, key=lambda o: o['y']+o['h']): img.alpha_composite(o['img'], (o['x'], o['y']))
a = np.asarray(img.convert('RGB')).astype(np.float32)/255
yy, xx = np.mgrid[0:H*T, 0:W*T]
fac = np.ones((H*T, W*T, 3), np.float32) * np.array([.36, .44, .66], np.float32)
warm = np.array([1.0, .72, .36], np.float32)
all_lights = []
for o in objs:
    for lx, ly, r, k in o['lights']:
        all_lights.append((lx, ly, r, k))
        cyy = ly + r*.35                                   # cone falls below the lamp
        g = np.exp(-(((xx-lx)/(r*.5))**2 + ((yy-cyy)/(r*.62))**2)/2)
        fac += warm * (g*1.15*k)[..., None]
vig = 1 - 0.45*(((xx-W*T/2)/(W*T/2))**2 + ((yy-H*T/2)/(H*T/2))**2)/2
fac *= vig[..., None]
lit = np.clip(a*fac, 0, 1)
# warm reflection on puddles near lamps
final = Image.fromarray((lit*255).astype(np.uint8))
final.save(OUT+'map4_industrial_1x.png')

# preview with rain (3x)
big = final.resize((W*T*3, H*T*3), Image.NEAREST).convert('RGBA')
rain = Image.new('RGBA', big.size, (0,0,0,0)); rd = ImageDraw.Draw(rain)
for _ in range(2600):
    x, y = random.randrange(big.width), random.randrange(big.height)
    rd.line([x, y, x-5, y+16], fill=(176, 196, 226, random.randrange(45, 95)), width=1)
big.alpha_composite(rain)
big.convert('RGB').save(OUT+'map4_industrial_rain_preview_3x.png')

data = dict(tile_size=T, width_tiles=W, height_tiles=H, width_px=W*T, height_px=H*T,
    collision_grid=grid, spawn_zones=[dict(team='L', x=2*T, y=12*T, w=8*T, h=12*T), dict(team='R', x=(W-10)*T, y=12*T, w=8*T, h=12*T)],
    lights=[dict(x=int(l[0]), y=int(l[1]), radius=l[2], intensity=l[3]) for l in all_lights],
    objects=[dict(type=o['kind'], tag=o['tag'], x=o['x'], y=o['y'], w=o['w'], h=o['h'],
                  collider=(dict(x=o['x']+o['col'][0], y=o['y']+o['col'][1], w=o['col'][2], h=o['col'][3]) if o['col'] else None))
             for o in sorted(objs, key=lambda o: o['y']+o['h']) if o['kind'] != 'decor'])
json.dump(data, open(OUT+'map4_industrial_data.json', 'w'))
print('ok', len(objs))
