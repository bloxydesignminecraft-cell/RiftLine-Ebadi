# RiftLine (Tactical Survival)

**Created by Ebadi**

A 2D top-down pixel-art survival browser game built with vanilla HTML5, CSS3, and JavaScript (ES modules) + Canvas 2D. No frameworks, no build step, and no external dependencies.

## Current Status: Stage A — Core Interaction
- **Camera & Pixel Art**: 3x–4x integer-scaled camera filling the viewport with crisp `imageSmoothingEnabled = false` pixels and config-driven sprite atlas (`js/sprites.js`).
- **World & Resources**: Chunked `384x384` tile island (`16x16` chunks) across 3 biomes (**Whisper Forest**, **Bloom Meadows**, **Sunken Coast**).
- **Gathering & Tools**: Target tile highlight (1.5-tile reach), LMB / Spacebar swing animation, hit flash, particles, object HP, tool speed bonuses (hand vs. axe vs. pickaxe), regrowing stumps/saplings & berry bushes, magnet item drops, and floating `+N` pickup text.
- **HUD & Debug**: 10-heart health, hunger bar, day/night clock, 9-slot hotbar with item icons & counts, and `F3` / `?debug` overlay.

## Controls (Stage A)
- **Move**: `W A S D` or `Arrow Keys`
- **Sprint**: `Shift`
- **Use Tool / Harvest**: `Left Click` or `Space` (hold)
- **Hotbar Slot**: `1–9`, Mouse Wheel, or Click slot
- **Debug Overlay**: `F3` (or append `?debug` to URL)
  - Debug cheats (when Debug overlay is open): `T` (+2h time), `F` (toggle fly/noclip), `B` (cycle biome teleport), `G` (give starter gear), `K` (test enemy stub)

## Running Locally
ES modules require an HTTP server (they will not load from `file://`):

```bash
python -m http.server 8080
```
*(Or any static server, e.g. `npx serve` or Node HTTP server.)*
Then open `http://localhost:8080` in your browser.

## Deploying to Netlify
1. Log in to [Netlify](https://app.netlify.com/).
2. Go to **Sites** -> **Add new site** -> **Deploy manually**.
3. Drag and drop the project folder (containing `index.html` and `netlify.toml` at the root).
4. `netlify.toml` sets `Cache-Control: no-cache, no-store, must-revalidate` so updated ES modules are never served stale.
