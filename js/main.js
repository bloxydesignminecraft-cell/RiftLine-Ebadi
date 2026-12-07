import { Game } from './game.js?v=25';
import { createSpriteAtlas, loadArtAtlas } from './sprites.js?v=20';

window.addEventListener('DOMContentLoaded', async () => {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  // Preload Minecraftia & Vazirmatn fonts so <canvas> text renders crisply from frame 1
  if (document.fonts && typeof document.fonts.load === 'function') {
    await Promise.all([
      document.fonts.load('8px "Minecraftia"').catch(() => {}),
      document.fonts.load('8px "Vazirmatn"').catch(() => {}),
    ]);
  }
  const sprites = await loadArtAtlas(createSpriteAtlas());
  const game = new Game(canvas, undefined, sprites);
  game.start();
});
