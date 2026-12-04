import { getItemIcon } from '../sprites.js?v=5';
import { STRINGS } from '../strings.js?v=5';
import { TILE_SIZE } from '../world/biomes.js?v=5';

/**
 * Pixel-art HUD & Debug Overlay controller.
 */
export class HUD {
  constructor(sprites = null) {
    this.sprites = sprites;
    this.heartsEl = document.getElementById('hud-hearts');
    this.hungerEl = document.getElementById('hud-hunger');
    this.clockEl = document.getElementById('hud-clock');
    this.biomeEl = document.getElementById('hud-biome');
    this.hotbarEl = document.getElementById('hud-hotbar');
    this.debugEl = document.getElementById('hud-debug');

    this.debugVisible = new URLSearchParams(window.location.search).has('debug');
    this.fps = 60;
    this._lastBiome = null;
    this._slotCache = new Array(9).fill('');

    this._initHearts();
    this._initHunger();
    this._initHotbar();
    this._syncDebugVisibility();
  }

  _initHearts() {
    if (!this.heartsEl) return;
    this.heartsEl.innerHTML = '';
    for (let i = 0; i < 10; i++) {
      const heart = document.createElement('span');
      heart.className = 'heart full';
      heart.setAttribute('aria-hidden', 'true');
      this.heartsEl.appendChild(heart);
    }
  }

  _initHunger() {
    if (!this.hungerEl) return;
    this.hungerEl.innerHTML = '';
    for (let i = 0; i < 10; i++) {
      const drum = document.createElement('span');
      drum.className = 'drumstick full';
      drum.setAttribute('aria-hidden', 'true');
      this.hungerEl.appendChild(drum);
    }
  }

  _initHotbar() {
    if (!this.hotbarEl) return;
    this.hotbarEl.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = `hotbar-slot${i === 0 ? ' selected' : ''}`;
      slot.dataset.slot = String(i);

      const num = document.createElement('span');
      num.className = 'slot-num';
      num.textContent = String(i + 1);

      const icon = document.createElement('canvas');
      icon.className = 'slot-icon hidden';
      icon.width = 16;
      icon.height = 16;

      const count = document.createElement('span');
      count.className = 'slot-count hidden';

      slot.appendChild(num);
      slot.appendChild(icon);
      slot.appendChild(count);
      this.hotbarEl.appendChild(slot);
    }
  }

  toggleDebug() {
    this.debugVisible = !this.debugVisible;
    this._syncDebugVisibility();
  }

  _syncDebugVisibility() {
    if (!this.debugEl) return;
    this.debugEl.classList.toggle('hidden', !this.debugVisible);
  }

  _updateHotbarSlots(player) {
    if (!this.hotbarEl) return;
    const slots = this.hotbarEl.children;
    for (let i = 0; i < slots.length; i++) {
      const btn = slots[i];
      btn.classList.toggle('selected', i === player.selectedSlot);

      const item = player.hotbar[i];
      const sig = item ? `${item.id}:${item.count}` : '';
      if (sig === this._slotCache[i]) continue;
      this._slotCache[i] = sig;

      const iconCanvas = btn.querySelector('.slot-icon');
      const countEl = btn.querySelector('.slot-count');
      if (!item) {
        iconCanvas.classList.add('hidden');
        countEl.classList.add('hidden');
        btn.title = '';
      } else {
        btn.title = STRINGS.items[item.id] || item.id;
        if (this.sprites) {
          const iconSrc = getItemIcon(this.sprites, item.id);
          const ctx = iconCanvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          ctx.clearRect(0, 0, 16, 16);
          ctx.drawImage(iconSrc, 0, 0, 16, 16);
        }
        iconCanvas.classList.remove('hidden');
        if (item.count > 1) {
          countEl.textContent = String(item.count);
          countEl.classList.remove('hidden');
        } else {
          countEl.classList.add('hidden');
        }
      }
    }
  }

  update(player, dayNight, chunkManager, camera, dt) {
    if (dt > 0) {
      this.fps = Math.round(this.fps * 0.9 + (1 / dt) * 0.1);
    }

    if (this.heartsEl) {
      const children = this.heartsEl.children;
      for (let i = 0; i < 10; i++) {
        const val = player.health - i * 2;
        children[i].className = val >= 2 ? 'heart full' : val === 1 ? 'heart half' : 'heart empty';
      }
    }

    if (this.hungerEl) {
      const children = this.hungerEl.children;
      for (let i = 0; i < 10; i++) {
        const val = player.hunger - i * 2;
        children[i].className = val >= 2 ? 'drumstick full' : val === 1 ? 'drumstick half' : 'drumstick empty';
      }
    }

    this._updateHotbarSlots(player);

    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    const tileInfo = chunkManager.getTileInfo(tx, ty);
    const biomeName = STRINGS.biomes[tileInfo.biome] || tileInfo.biome;
    const phaseName = STRINGS.timePhases[dayNight.getPhaseKey()] || '';

    if (this.clockEl) {
      const icon = dayNight.isNight() ? '🌙' : '☀';
      this.clockEl.textContent = `${icon} ${STRINGS.dayLabel} ${dayNight.day} • ${dayNight.getFormattedClock()} (${phaseName})`;
    }

    if (this.biomeEl && biomeName !== this._lastBiome) {
      this._lastBiome = biomeName;
      this.biomeEl.textContent = biomeName;
    }

    if (this.debugVisible && this.debugEl) {
      this.debugEl.innerHTML = [
        `<strong>${STRINGS.debug.title}</strong>`,
        `FPS: ${this.fps} | Scale: ${camera.scale}x (${camera.viewWidth}x${camera.viewHeight})`,
        `Chunks: ${chunkManager.chunks.size} loaded | Seed: ${chunkManager.seed}`,
        `Tile: (${tx}, ${ty}) | Px: (${Math.round(player.x)}, ${Math.round(player.y)})`,
        `Biome: ${biomeName} | Fly: ${player.flyMode ? 'ON' : 'OFF'}`,
        `Time: ${dayNight.getFormattedClock()} (${phaseName})`,
        `<span class="debug-hint">${STRINGS.debug.controlsHint}</span>`,
      ].join('<br>');
    }
  }
}
