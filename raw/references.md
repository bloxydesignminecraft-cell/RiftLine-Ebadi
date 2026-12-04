# References

## Stage 1 — World + Camera
1. **MDN Web Docs — "Crisp pixel art look"** (via web search, `developer.mozilla.org`):
   - Verified `ctx.imageSmoothingEnabled = false` to disable bilinear filtering on 2D canvas.
   - Verified CSS `image-rendering: pixelated;` (with `crisp-edges` fallback) for crisp scaled canvas elements.
   - Verified integer scaling factors to avoid uneven pixel distortion.
2. **2D Top-Down Y-Sorting / Depth Sorting Tutorial** (via web search, `medium.com` / `makko.ai`):
   - Verified Painter's Algorithm approach: combine world objects into a render list each frame and sort by `getSortY()` (the base/feet Y coordinate, `y + height`), not top-left Y.
