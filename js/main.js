import { Game } from './game.js?v=18';
import { createSpriteAtlas, loadArtAtlas } from './sprites.js?v=16';

window.addEventListener('DOMContentLoaded', async () => {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;
  const sprites = await loadArtAtlas(createSpriteAtlas());
  const game = new Game(canvas, undefined, sprites);
  game.start();
});



