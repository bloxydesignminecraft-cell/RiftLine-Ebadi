# Biome Art Prompts (Google Flow)

Usage: paste SHARED HEADER + one SHEET block per generation. Generate one sheet at a time.

## SHARED HEADER (paste before every sheet)
Create pixel-art ENVIRONMENT ASSETS for a 2D top-down pixel-art survival game (3/4 top-down view like Zelda: Link's Awakening / Stardew Valley). Tiles are 16x16 pixels, the player is 16 pixels tall.

ART STYLE
- Cheerful, polished "modern retro" pixel art. Thick clean 1-pixel dark outline on objects (very dark, tinted to the biome, never pure black). Ground and water/liquid tiles have NO outline.
- Clear 3-step shading (shadow, base, highlight), light from the top-left.
- Ground tiles are calm, slightly darker and less saturated than objects, so objects and the player pop out.
- Hard square pixels only: no anti-aliasing, blur, gradients, semi-transparent pixels, dithering, photo textures or noise.
- About 32 shared colors per biome.

SIZE
Draw on a true pixel grid, then enlarge with nearest-neighbor so every game pixel is a perfectly square block of about 8x8 image pixels. I must be able to count pixels. Few pixels per object, thick chunky readable shapes.

LAYOUT RULES
- Landscape 3:2 PNG, as large as possible.
- Clean rows. At least 2 game pixels (16 image pixels) of empty gap between items. Object bases sit at the bottom of their cell.
- ABSOLUTELY NO text, NO titles, NO labels, NO numbers, NO size annotations, NO grid lines, NO cell borders, NO colored cell backgrounds, NO ground shadows, NO frames around icons.
- Sheets 2 and 3: perfectly flat solid #FF00FF magenta background everywhere. Never use magenta, pink or purple on any object.
- Sheet 1 (tiles): every tile fully opaque and filling its 16x16 cell; gaps between tiles are flat #FF00FF.

---

## BIOME A: FROSTPINE TAIGA (snow / arctic)
Palette: white-blue snow, icy cyan, deep blue-green spruce, grey-blue stone, warm brown wood, red berries (deep red).

### Sheet 1 - Ground and ice tiles (16x16)
Row 1 (6 seamless): plain snow; snow with soft ripples; snow with a few sparkle pixels; snow with tiny pebbles and dry grass tufts; frozen dirt path; frozen dirt path with cracks.
Rows 2-4 left: 3x3 autotile of frozen pond: 8 edge/corner tiles (snow bank, thin white frost line, ice) + 1 plain ice center.
Rows 2-3 right: 2x2 inner-corner ice tiles.
Row 4 right: 3 ice-surface variants (clear ice, cracked ice, ice with trapped bubbles).
Row 5: wooden plank bridge horizontal, vertical, stepping stones on ice, shallow icy water with pebbles.

### Sheet 2 - Trees, rocks, large objects
Row 1 trees (32x48 unless noted): 2 snow-covered spruce, 1 tall thin pine with snow on branches, 1 bare frosted dead tree, 1 small snowy sapling (16x24), 1 tall ice spire (32x48).
Row 2 (16x16 / 32x16): snowy stump, snow-covered fallen log (32x16), chopped logs pile with snow, hollow log.
Row 3 rocks: small snowy rock, medium snowy rock, medium icy rock, large boulder (32x32) with snow on top, large ice boulder (32x32), cluster of 3 flat frosty stones.

### Sheet 3 - Plants, pickups, icons (16x16)
Row 1: snowy bush with deep-red winter berries, picked berry bush, bare frosted bush, snowy fern, frozen tall grass, snow mound.
Row 2 (8x8-16x16): blue frost flower, white snowdrop, icicle cluster, frozen reeds, frost-covered mushroom, snow pile with a small hole, pine cones pile.
Row 3 inventory icons (16x16, NO frame): pine cone, frozen berries, ice chunk, snowball, stick, wood log, wolf fur pelt, pine resin.

---

## BIOME B: ASHEN DUNES (desert)
Palette: warm sand yellows/oranges, terracotta, sun-bleached bone, dusty green cactus, deep teal oasis water.

### Sheet 1 - Ground and water tiles (16x16)
Row 1 (6 seamless): plain sand; sand with wind ripples; sand with tiny pebbles; sand with dry cracks; packed dirt path; dry cracked clay.
Rows 2-4 left: 3x3 autotile of oasis pond (sand bank, thin bright foam edge, teal water) + center tile.
Rows 2-3 right: 2x2 inner corners.
Row 4 right: 3 water ripple frames.
Row 5: wooden plank bridge horizontal/vertical, stepping stones, shallow water with sand, quicksand-looking darker sand tile.

### Sheet 2 - Large objects
Row 1 (32x48 unless noted): 2 tall saguaro cacti, 1 round barrel cactus (16x16), 1 palm tree, 1 dead dry tree, 1 tall dry shrub.
Row 2: bleached animal skull (16x16), large rib-cage bones (32x16), dry log (32x16), wooden stump, broken clay pot (16x16).
Row 3 rocks: small sandstone, medium sandstone, medium layered sandstone, large boulder (32x32), large red mesa-rock (32x32), cluster of 3 flat stones.

### Sheet 3 - Plants, pickups, icons (16x16)
Row 1: flowering cactus with orange flowers, prickly pear with red fruit, dry thornbush, aloe plant, dry tumbleweed, palm bush.
Row 2: small cactus, desert flower (orange), dry grass clump, oasis reeds, lily pad on small water, sand pile, bone pile.
Row 3 inventory icons (NO frame): cactus fruit, cactus flesh, sand pile, clay ball, bone, dry stick, leather scrap, water drop flask.

---

## BIOME C: EMBER PEAKS (mountain / volcano / lava)
Palette: dark basalt greys, warm brown rock, glowing orange/yellow lava, ember red, ash grey, a little sulfur yellow.

### Sheet 1 - Ground and lava tiles (16x16)
Row 1 (6 seamless): dark rock ground; rock with cracks; rock with glowing ember cracks; ash ground; gravel; scorched dirt path.
Rows 2-4 left: 3x3 autotile of a lava pool (dark rock edge, bright orange glow rim, yellow-orange lava) + center tile.
Rows 2-3 right: 2x2 inner corners.
Row 4 right: 3 lava animation frames.
Row 5: stone slab bridge horizontal/vertical, stepping stones in lava, cooled obsidian tile, steam-vent tile.

### Sheet 2 - Large objects
Row 1 (32x48 unless noted): 2 burnt black dead trees, 1 charred stump-tree, 1 tall rock spire, 1 crystal-topped obsidian spire, 1 small volcanic cone with smoke (32x32).
Row 2: charred log (32x16), ash-covered stump, bone pile, broken rock arch (32x16), iron-ore vein rock (16x16).
Row 3 rocks: small basalt, medium basalt, medium rock with glowing cracks, large boulder (32x32), large lava-cracked boulder (32x32), cluster of 3 flat dark stones.

### Sheet 3 - Plants, ores, icons (16x16)
Row 1: dry thorn shrub, ember-flower (glowing orange), ash bush, lava-moss clump, fire-bloom plant, sulfur crystal cluster.
Row 2: coal ore, iron ore, copper ore, gold ore, small crystal, geode, glowing mushroom cluster, rock pile.
Row 3 inventory icons (NO frame): coal, iron ore, iron ingot, obsidian shard, flint, sulfur, ash pile, fire-gem.

---

## BIOME D: BLOOM MEADOWS (spring)
Palette: fresh light greens, pastel flowers (yellow, white, blue, orange, red - NO pink/purple/magenta), warm wood, bright clear blue water.

### Sheet 1 - Ground and water tiles (16x16)
Row 1 (6 seamless): bright grass; grass with tufts; grass with small white and yellow flowers; grass with clover; light dirt path; dirt path with pebbles.
Rows 2-4 left: 3x3 autotile of a clear stream/pond (muddy bank, foam line, bright blue water) + center.
Rows 2-3 right: 2x2 inner corners.
Row 4 right: 3 ripple frames.
Row 5: wooden bridge horizontal/vertical, stepping stones, shallow water with pebbles, tilled farm soil tile.

### Sheet 2 - Large objects
Row 1 (32x48 unless noted): 2 round broadleaf trees with light green leaves, 1 birch tree (white trunk), 1 willow tree, 1 young sapling (16x24), 1 orange-fruit tree.
Row 2: stump, mossy fallen log (32x16), logs pile, beehive on a branch/log (16x16), wooden fence piece (16x16).
Row 3 rocks: small, medium, medium mossy, large boulder (32x32), large mossy boulder (32x32), cluster of 3 flat stones.

### Sheet 3 - Plants, crops, icons (16x16)
Row 1: berry bush (deep red berries), picked bush, flowering bush with white flowers, flowering bush with yellow flowers, fern, tall grass.
Row 2: red-white mushroom, brown mushroom, blue flower, yellow flower, white daisy, orange poppy-style flower, wheat stalks, carrot/vegetable sprout.
Row 3 inventory icons (NO frame): wheat, carrot, apple, honey jar, seeds, flower bundle, wood log, plant fiber.
