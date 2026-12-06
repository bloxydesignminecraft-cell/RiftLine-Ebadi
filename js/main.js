import { Game } from './game.js?v=23';
import { createSpriteAtlas, loadArtAtlas } from './sprites.js?v=20';

window.addEventListener('DOMContentLoaded', async () => {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const sprites = await loadArtAtlas(createSpriteAtlas());
  const game = new Game(canvas, undefined, sprites);
  game.start();
});
