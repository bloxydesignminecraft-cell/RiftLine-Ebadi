# Development Notes

## Stage 1 — Foundation
- **Architecture**: Replaced the initial 64x64 prototype with a chunked `384x384` tile (`24x24` chunks of `16x16` tiles) island engine.
- **Completed**:
  - `netlify.toml` with `Cache-Control` headers to prevent stale ES module caching.
  - `js/strings.js` for centralized localizable UI text.
  - `js/input.js` with `e.code` + `e.key` fallback, `blur`/`visibilitychange` key clearing, `preventDefault` on Arrows/Space/Tab/F3, and canvas focus on load/click.
  - `js/world/noise.js`, `js/world/biomes.js`, `js/world/chunks.js`: layered FBM noise, island ocean boundary, 3 biomes (`Whisper Forest`, `Bloom Meadows`, `Sunken Coast`), offscreen chunk ground caching & unloading, jittered 3x3 tree spacing, and per-chunk `SpatialGrid` collision.
  - `js/player.js`: 4-direction animated character with 8-way movement and spatial-grid collision sliding.
  - `js/daynight.js`: ~8-minute day/night cycle with smooth dawn/day/dusk/night sky tint.
  - `js/ui/hud.js`, `index.html`, `css/style.css`: 10-heart health, hunger drumsticks, clock/biome display, 9-slot hotbar, and `F3`/`?debug` overlay (`window.__game` exposed).
- **Known Limitations (Scheduled for Stages 2–8)**:
  - Block breaking/placing, inventory screen, crafting, survival drain, remaining 5+ biomes, enemies, audio, and touch controls are not implemented yet.
- **Next Stage**: Stage 2 — Blocks and items.

## Art Pass 1 - Hand-made sprites (Google Flow)
- Source sheets in assets/source/. tools/slice-sheets.js (node, needs jpeg-js + pngjs in tools/) chroma-keys #FF00FF and writes game-size PNGs to assets/sprites/.
- js/sprites.js loadArtAtlas() overrides procedural player (down/up/right, left mirrored; walk = 1px bob), 4 trees, rock, bushes, flowers, mushrooms. js/main.js loads art before Game starts.
- Still procedural: ground tiles, water. TODO: Flow Sheet 1 (tiles), animation sheets (walk/run/chop...).

## Upgrade Plan (Stages A–F)
- **Stage A — Core Interaction**: Camera 3x–4x integer zoom filling viewport; facing/target highlight (1.5 tiles); Space/LMB swing + hit flash + particles; object HP, stumps/saplings, regrowing berry bushes, fern/tall grass/flowers/mushrooms; item drops with magnet pickup, floating "+1" text, pickup sound hook; tool speed bonuses.
- **Stage B — Inventory & Crafting**: `js/items.js` (stack sizes, categories, atlas icons); 9-slot hotbar + 27-slot inventory (`E`, drag/drop, shift-click, right-click split, `Q` drop); `js/recipes.js` (hand crafting + crafting table, unlock highlights); placeables (campfire, table, chest w/ UI, torch, wood wall/floor).
- **Stage C — Survival Systems**: Hunger/sprint drain, starvation, fed regen; Thirst (water tiles/bottle) & Stamina; Food eating time & poison toadstool; offscreen lighting pass (destination-out/multiply) + rain intensity; Temperature/cold meter; Death/Respawn + days survived; localStorage auto-save, Main Menu & Pause (`Esc`).
- **Stage D — Life in the World**: `js/entities/animals.js` (deer/rabbits, idle/wander/flee, meat/hide); `js/entities/enemies.js` (night stalkers in darkness, combat, knockback, drops); spatial partitioning for 60 FPS.
- **Stage E — Feel & Polish**: `js/audio.js` (WebAudio SFX + rain/night ambience + music pad); particles (leaves, chips, dust, splashes, sparks, fireflies); screen shake, tree sway, shoreline foam, vignette; tooltips, toast, H help overlay; touch controls; onboarding quest tracker.
- **Stage F — World Content Hooks**: Data-driven biomes in `js/world/biomes.js`; 3x3 coastline autotiling with fallback; player animation sheet system (idle/walk/run/jump/sit/mine/chop/place/hurt/death/eat/swim) with single-pose fallback.

## Stage A — Core Interaction (Completed)
- **Camera**: `js/camera.js` uses 3x–4x integer scaling (`Math.ceil` viewport coverage) with screen-shake support.
- **Sprite Atlas**: `js/sprites.js` refactored into config-driven `SPRITE_CONFIG` loading `stump`, `bush_bare`, `fern`, `grass_tall`, `reeds`, `rock_small`, `rock_moss`, `tree1-6`, etc.; procedural fallbacks & item icons in `js/sprites_procedural.js`.
- **Interaction & World**: `js/world/objects.js` & `js/world/chunks.js` add HP, hit flash, shake, stumps/saplings regrowth, regrowing berry bushes, harvestable plants/mushrooms/flowers, and `SpatialGrid.remove()`.
- **Drops & FX**: `js/effects.js` handles bounced item drops with magnet pull, hit particles, floating `+N Item` text, and `onPickupSound` hook.
- **Player & HUD**: `js/player.js` adds 9-slot hotbar, tool damage bonuses, 1px swing lunge + arc, and 1.5-tile targeting; `js/ui/hud.js` renders slot icons & counts; `G`/`K` debug keys added.
