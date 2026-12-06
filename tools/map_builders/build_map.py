import json, random
from PIL import Image, ImageDraw

U = '/mnt/user-data/uploads/'
T = 16
W, H = 48, 32                      # map size in tiles -> 768 x 512 px
random.seed(7)

def load(n): return Image.open(U + n).convert('RGBA')
def cut(im, i, w, h, cols):        # cut sprite number i from a sheet
    x, y = (i % cols) * w, (i // cols) * h
    return im.crop((x, y, x + w, y + h))

terrain = load('terrain_master_tileset.png')
def tile(row, col): return terrain.crop((col*T, row*T, col*T+T, row*T+T))

veg_sheet   = load('vegetation_and_rocks.png')
prop_sheet  = load('props_and_vehicles.png')
build_sheet = load('buildable_structures.png')
tree_sheet  = load('trees_collection.png')
veg   = lambda i: cut(veg_sheet, i, 16, 16, 8)
prop  = lambda i: cut(prop_sheet, i, 32, 32, 6)
build = lambda i: cut(build_sheet, i, 32, 32, 7)
tree  = lambda i: cut(tree_sheet, i, 32, 48, 6)

# ---------- ground ----------
ground = [[None]*W for _ in range(H)]          # (row, col) of terrain tile
zone   = [['grass']*W for _ in range(H)]

def put(x, y, row, kind):
    if 0 <= x < W and 0 <= y < H:
        ground[y][x] = (row, random.randrange(4)); zone[y][x] = kind

for y in range(H):
    for x in range(W):
        put(x, y, 0, 'grass')

# dirt roads (2 tiles wide) + round plaza in the middle
for x in range(2, W-2):
    for y in (15, 16): put(x, y, 1, 'road')
for y in range(2, H-2):
    for x in (23, 24): put(x, y, 1, 'road')
cx, cy = 24, 16
for y in range(H):
    for x in range(W):
        if (x + .5 - cx)**2 + (y + .5 - cy)**2 <= 5.2**2: put(x, y, 1, 'plaza')

# spawn pads (concrete) in the 4 corners
PADS = [(4, 4), (36, 4), (4, 22), (36, 22)]     # 8 x 6 tiles
for px, py in PADS:
    for y in range(py, py+6):
        for x in range(px, px+8): put(x, y, 15, 'spawn')

# outer wall (2 tiles)
for y in range(H):
    for x in range(W):
        if x < 2 or y < 2 or x >= W-2 or y >= H-2: put(x, y, 17, 'wall')

# ---------- objects ----------
objs = []          # dicts
def add(kind, img, tx, ty, collider=None, tag=None, flip=False, px_off=(0, 0)):
    if flip: img = img.transpose(Image.FLIP_LEFT_RIGHT)
    o = dict(kind=kind, img=img, x=tx*T + px_off[0], y=ty*T + px_off[1],
             w=img.width, h=img.height, collider=collider, tag=tag)
    objs.append(o)

# collider presets (relative px inside 32x32 sprite)
COL_BIG   = (3, 12, 26, 16)    # wall / crate / sandbags
COL_MID   = (7, 14, 18, 12)
COL_SMALL = (10, 16, 12, 10)   # barrels, lamp
COL_CAR   = (2, 12, 28, 16)

def mirror4(fn):                # apply a quadrant item to all 4 corners (symmetry)
    seen = set()
    for mx in (0, 1):
        for my in (0, 1):
            def f(x, y, w=2, h=2):
                return (W - x - w if mx else x, H - y - h if my else y)
            key = fn(f, mx, my, seen)

placed = set()
def sym(kind, spr, tx, ty, collider, w=2, h=2, tag=None, flipx_on_mirror=True):
    for mx in (0, 1):
        for my in (0, 1):
            x = W - tx - w if mx else tx
            y = H - ty - h if my else ty
            if (x, y, kind) in placed: continue
            placed.add((x, y, kind))
            img = spr.transpose(Image.FLIP_LEFT_RIGHT) if (mx and flipx_on_mirror) else spr
            add(kind, img, x, y, collider, tag)

# --- cover (سنگر) ---
# center: 4 sandbag piles at the plaza diagonals
sym('sandbags', build(12), 19, 11, COL_BIG, tag='cover')
# mid-field: stone wall barrier + crate on its end (L-shaped bunker)
sym('stone_wall', build(1), 13, 11, COL_BIG, tag='cover')
sym('stone_wall', build(1), 15, 11, COL_BIG, tag='cover')
sym('wood_crate', build(0), 13, 13, COL_BIG, tag='cover')
# lane blockers: crates on the sides + barbed wire on the main road
sym('barbed_wire', prop(14), 31, 15, (2, 12, 28, 14), tag='slow')
sym('crate', prop(2), 17, 4, COL_MID, tag='cover')
# --- side / extra stuff ---
sym('chest', build(4), 20, 6, COL_MID, tag='loot')
sym('medkit', prop(17), 9, 11, COL_MID, tag='heal')
sym('red_barrel', prop(0), 17, 14, COL_SMALL, tag='explosive')
sym('lamp', build(9), 18, 9, COL_SMALL)
sym('tire', prop(13), 14, 2, COL_MID)
sym('campfire', build(6), 11, 4, COL_MID)
sym('tent', prop(12), 4, 4, (4, 12, 24, 16))
sym('weapons_case', prop(3), 12, 8, COL_MID, tag='loot')
# decor singles
add('car', prop(7), 4, 15, COL_CAR)
add('car', prop(7), 42, 15, COL_CAR, flip=True)
add('container', prop(15), 23, 2, (2, 10, 28, 18), tag='cover')
add('container', prop(15), 23, 28, (2, 10, 28, 18), tag='cover')

# ---------- trees (base tile coords) ----------
def add_tree(i, bx, by):
    img = tree(i)
    add('tree', img, bx, by, (11, 38, 10, 8), px_off=(-8, 16 - 48 + 2))
for i, bx in zip([0,2,1,3,0,2], [6,12,18,29,35,41]):   add_tree(i, bx, 3)
for i, bx in zip([3,0,2,1,2,0], [7,13,19,28,34,40]):   add_tree(i, bx, 29)
for i, by in zip([2,0,3], [12,19,25]):                 add_tree(i, 3, by)
for i, by in zip([0,3,2], [12,19,25]):                 add_tree(i, 44, by)
add_tree(4, 2, 7); add_tree(4, 45, 7)

# ---------- light vegetation (no collision, keep it clean) ----------
occupied = set()
for o in objs:
    for yy in range(o['y']//T - 1, (o['y']+o['h'])//T + 1):
        for xx in range(o['x']//T - 1, (o['x']+o['w'])//T + 1): occupied.add((xx, yy))
decor_ids = [4, 22, 5, 6, 23, 24, 7, 11, 12, 29, 30, 2, 20, 18, 0, 26]
n = 0
tries = 0
while n < 70 and tries < 4000:
    tries += 1
    x, y = random.randrange(2, W-2), random.randrange(2, H-2)
    if zone[y][x] != 'grass' or (x, y) in occupied: continue
    # keep the middle lane around the plaza open
    if abs(x - 24) < 7 and abs(y - 16) < 7: continue
    i = random.choice(decor_ids)
    add('decor', veg(i), x, y)
    for dx in (-1,0,1):
        for dy in (-1,0,1): occupied.add((x+dx, y+dy))
    n += 1

# ---------- render ----------
img = Image.new('RGBA', (W*T, H*T))
for y in range(H):
    for x in range(W):
        r, c = ground[y][x]
        img.paste(tile(r, c), (x*T, y*T))
dbg = None
for o in sorted(objs, key=lambda o: o['y'] + o['h']):
    img.alpha_composite(o['img'], (o['x'], o['y']))
img.convert('RGB').save('/mnt/user-data/outputs/map_1x.png')
img.convert('RGB').resize((W*T*3, H*T*3), Image.NEAREST).save('/mnt/user-data/outputs/map_preview_3x.png')

# collision debug
d = img.copy(); dr = ImageDraw.Draw(d, 'RGBA')
for y in range(H):
    for x in range(W):
        if zone[y][x] == 'wall': dr.rectangle([x*T, y*T, x*T+T-1, y*T+T-1], fill=(255,0,0,90))
for o in objs:
    if o['collider']:
        cx_, cy_, cw, ch = o['collider']
        dr.rectangle([o['x']+cx_, o['y']+cy_, o['x']+cx_+cw, o['y']+cy_+ch], outline=(255,255,0,255), fill=(255,0,0,90))
for px, py in PADS:
    dr.rectangle([px*T, py*T, (px+8)*T, (py+6)*T], outline=(0,255,255,255))
d.convert('RGB').resize((W*T*2, H*T*2), Image.NEAREST).save('/home/claude/map/debug.png')

# ---------- json for the game ----------
data = dict(tile_size=T, width_tiles=W, height_tiles=H, width_px=W*T, height_px=H*T,
    walls=dict(border_tiles=2),
    spawn_zones=[dict(x=px*T, y=py*T, w=8*T, h=6*T, center=[px*T+4*T, py*T+3*T+8]) for px, py in PADS],
    objects=[dict(type=o['kind'], tag=o['tag'], x=o['x'], y=o['y'], w=o['w'], h=o['h'],
                  collider=(dict(x=o['x']+o['collider'][0], y=o['y']+o['collider'][1],
                                 w=o['collider'][2], h=o['collider'][3]) if o['collider'] else None))
             for o in sorted(objs, key=lambda o: o['y']+o['h']) if o['kind'] != 'decor'])
json.dump(data, open('/mnt/user-data/outputs/map_data.json', 'w'), indent=1)
print('objects', len(objs), 'decor', n)
