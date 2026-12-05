import { getItemIcon } from '../sprites.js?v=16';
import { STRINGS } from '../strings.js?v=10';
import { TILE_SIZE } from '../world/biomes.js?v=9';
import { WEAPONS } from '../weapons.js?v=16';

/**
 * Tactical pixel-art HUD & Debug Overlay controller (HP, Armor, Hunger, Active Weapon/Ammo, Hotbar).
 */
export class HUD {
  constructor(sprites = null) {
    this.sprites = sprites;
    this.hpFillEl = document.getElementById('hud-hp-fill');
    this.hpTextEl = document.getElementById('hud-hp-text');
    this.arFillEl = document.getElementById('hud-ar-fill');
    this.arTextEl = document.getElementById('hud-ar-text');
    this.fdFillEl = document.getElementById('hud-fd-fill');
    this.fdTextEl = document.getElementById('hud-fd-text');

    this.clockEl = document.getElementById('hud-clock');
    this.biomeEl = document.getElementById('hud-biome');
    this.hotbarEl = document.getElementById('hud-hotbar');
    this.debugEl = document.getElementById('hud-debug');

    this.weaponPanelEl = document.getElementById('hud-weapon');
    this.weaponIconEl = document.getElementById('hud-weapon-icon');
    this.weaponNameEl = document.getElementById('hud-weapon-name');
    this.weaponAmmoEl = document.getElementById('hud-weapon-ammo');
    this.reloadWrapEl = document.getElementById('hud-reload-wrap');
    this.reloadFillEl = document.getElementById('hud-reload-fill');
    this.weaponHintEl = document.getElementById('hud-weapon-hint');
    this.ammoPipsEl = document.getElementById('hud-ammo-pips');
    this.pingTextEl = document.getElementById('hud-ping-text');

    this.killfeedEl = document.getElementById('hud-killfeed');
    this.hitVignetteEl = document.getElementById('hit-vignette');
    this.deathOverlayEl = document.getElementById('death-overlay');
    this.deathByEl = document.getElementById('death-by');
    this.deathTimerEl = document.getElementById('death-timer');
    this.respawnBtnEl = document.getElementById('respawn-btn');
    this._killEntries = [];

    this.debugVisible = new URLSearchParams(window.location.search).has('debug');
    this.fps = 60;
    this._lastBiome = null;
    this._lastWeaponIconId = null;
    this._slotCache = new Array(9).fill('');

    this._initHotbar();
    this._syncDebugVisibility();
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
      icon.width = 32;
      icon.height = 24;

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

  _drawCenteredIcon(canvas, src) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!src) return;
    const scale = Math.min(canvas.width / src.width, canvas.height / src.height);
    const dw = Math.round(src.width * scale);
    const dh = Math.round(src.height * scale);
    const ox = Math.floor((canvas.width - dw) / 2);
    const oy = Math.floor((canvas.height - dh) / 2);
    ctx.drawImage(src, ox, oy, dw, dh);
  }

  _updateHotbarSlots(player) {
    if (!this.hotbarEl) return;
    const slots = this.hotbarEl.children;
    for (let i = 0; i < slots.length; i++) {
      const btn = slots[i];
      btn.classList.toggle('selected', i === player.selectedSlot);

      const item = player.hotbar[i];
      const ammoSt = item ? player.getAmmoState(item.id) : null;
      const badge = ammoSt ? String(ammoSt.mag) : item && item.count > 1 ? String(item.count) : '';
      const sig = item ? `${item.id}:${badge}` : '';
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
          this._drawCenteredIcon(iconCanvas, iconSrc);
        }
        iconCanvas.classList.remove('hidden');
        if (badge) {
          countEl.textContent = badge;
          countEl.classList.remove('hidden');
        } else {
          countEl.classList.add('hidden');
        }
      }
    }
  }

  _updateWeaponPanel(player) {
    if (!this.weaponPanelEl) return;
    const held = player.getHeldItem();
    const weapon = player.getHeldWeapon();

    const itemId = held ? held.id : 'hands';
    if (itemId !== this._lastWeaponIconId) {
      this._lastWeaponIconId = itemId;
      if (this.weaponIconEl) {
        const src = held && this.sprites ? getItemIcon(this.sprites, held.id) : null;
        this._drawCenteredIcon(this.weaponIconEl, src);
      }
    }

    if (weapon) {
      if (this.weaponNameEl) this.weaponNameEl.textContent = weapon.name;
      if (weapon.category === 'gun') {
        const st = player.getAmmoState(weapon.id) || { mag: 0, reserve: 0 };
        const low = st.mag <= Math.ceil(weapon.magSize * 0.25);
        if (this.weaponAmmoEl) {
          this.weaponAmmoEl.classList.toggle('low', low);
          this.weaponAmmoEl.innerHTML = `${st.mag} <span class="ammo-sep">/</span> <span class="ammo-res">${st.reserve}</span>`;
        }
        if (this.ammoPipsEl) {
          const totalPips = Math.min(12, weapon.magSize);
          const filled = Math.ceil((st.mag / weapon.magSize) * totalPips);
          let html = '';
          for (let i = 0; i < totalPips; i++) {
            html += `<span class="ammo-pip${i < filled ? ' filled' : ''}"></span>`;
          }
          this.ammoPipsEl.innerHTML = html;
          this.ammoPipsEl.classList.remove('hidden');
        }
        if (this.reloadWrapEl && this.reloadFillEl) {
          this.reloadWrapEl.classList.toggle('hidden', !player.reloading);
          if (player.reloading && player.reloadDuration > 0) {
            const pct = Math.round((1 - Math.max(0, player.reloadTimer / player.reloadDuration)) * 100);
            this.reloadFillEl.style.width = `${pct}%`;
          }
        }
        if (this.weaponHintEl) {
          this.weaponHintEl.textContent = player.reloading
            ? 'RELOADING...'
            : low && st.reserve > 0
            ? 'Press [R] to Reload'
            : '[LMB] Fire • [R] Reload';
        }
      } else {
        if (this.weaponAmmoEl) {
          this.weaponAmmoEl.classList.remove('low');
          this.weaponAmmoEl.innerHTML = `x${held ? held.count : 0} <span class="ammo-res">THROW</span>`;
        }
        if (this.reloadWrapEl) this.reloadWrapEl.classList.add('hidden');
        if (this.ammoPipsEl) this.ammoPipsEl.classList.add('hidden');
        if (this.weaponHintEl) this.weaponHintEl.textContent = '[LMB] Throw Frag Grenade';
      }
    } else {
      if (this.weaponNameEl) this.weaponNameEl.textContent = held ? (STRINGS.items[held.id] || held.id) : 'Bare Hands';
      if (this.weaponAmmoEl) {
        this.weaponAmmoEl.classList.remove('low');
        this.weaponAmmoEl.innerHTML = `<span class="ammo-res">${held ? 'TOOL / ITEM' : 'MELEE'}</span>`;
      }
      if (this.reloadWrapEl) this.reloadWrapEl.classList.add('hidden');
      if (this.ammoPipsEl) this.ammoPipsEl.classList.add('hidden');
      if (this.weaponHintEl) this.weaponHintEl.textContent = '[LMB / Space] Harvest • [1-5] Weapons';
    }
  }

  addKillfeed(killerName, weaponId, victimName) {
    if (!this.killfeedEl) return;
    const wName = WEAPONS[weaponId]?.shortName || weaponId?.toUpperCase() || 'KILL';
    const el = document.createElement('div');
    el.className = 'killfeed-entry';
    el.innerHTML = `<span class="killfeed-killer"></span><span class="killfeed-weapon"></span><span class="killfeed-victim"></span>`;
    el.querySelector('.killfeed-killer').textContent = killerName;
    el.querySelector('.killfeed-weapon').textContent = `[${wName}]`;
    el.querySelector('.killfeed-victim').textContent = victimName;
    this.killfeedEl.appendChild(el);
    this._killEntries.push({ el, expiresAt: performance.now() + 6500 });
    while (this._killEntries.length > 5) {
      const old = this._killEntries.shift();
      old.el.remove();
    }
  }

  showDeathScreen(killerName, weaponId) {
    if (!this.deathOverlayEl) return;
    const wName = WEAPONS[weaponId]?.name || weaponId || 'Combat';
    if (this.deathByEl) this.deathByEl.textContent = `Eliminated by ${killerName} (${wName})`;
    this.deathOverlayEl.classList.remove('hidden');
  }

  hideDeathScreen() {
    if (this.deathOverlayEl) this.deathOverlayEl.classList.add('hidden');
  }

  updateDeathCountdown(remainingSec) {
    if (!this.deathTimerEl || !this.respawnBtnEl) return;
    if (remainingSec > 0) {
      this.deathTimerEl.textContent = `Respawning in ${remainingSec.toFixed(1)}s...`;
      this.respawnBtnEl.disabled = true;
    } else {
      this.deathTimerEl.textContent = 'Ready to redeploy';
      this.respawnBtnEl.disabled = false;
    }
  }

  update(player, dayNight, chunkManager, camera, dt, pingMs = 0) {
    if (dt > 0) {
      this.fps = Math.round(this.fps * 0.9 + (1 / dt) * 0.1);
    }
    if (this.pingTextEl) {
      this.pingTextEl.textContent = pingMs > 0 ? `${pingMs}ms` : 'LOCAL';
    }

    // Expire old killfeed entries
    if (this._killEntries.length > 0) {
      const now = performance.now();
      while (this._killEntries.length > 0 && this._killEntries[0].expiresAt <= now) {
        const old = this._killEntries.shift();
        old.el.remove();
      }
    }

    // Hit vignette flash
    if (this.hitVignetteEl) {
      this.hitVignetteEl.classList.toggle('hidden', player.hitFlashTimer <= 0);
    }

    // Status bars (HP, Armor, Hunger)
    if (this.hpFillEl && this.hpTextEl) {
      const pct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
      this.hpFillEl.style.width = `${pct}%`;
      this.hpTextEl.textContent = `${Math.ceil(player.health)}/${player.maxHealth}`;
    }
    if (this.arFillEl && this.arTextEl) {
      const pct = Math.max(0, Math.min(100, (player.armor / player.maxArmor) * 100));
      this.arFillEl.style.width = `${pct}%`;
      this.arTextEl.textContent = `${Math.ceil(player.armor)}/${player.maxArmor}`;
    }
    if (this.fdFillEl && this.fdTextEl) {
      const pct = Math.max(0, Math.min(100, (player.hunger / player.maxHunger) * 100));
      this.fdFillEl.style.width = `${pct}%`;
      this.fdTextEl.textContent = `${Math.ceil(player.hunger)}/${player.maxHunger}`;
    }

    this._updateHotbarSlots(player);
    this._updateWeaponPanel(player);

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
      const aimDeg = Math.round((player.aimAngle * 180) / Math.PI);
      this.debugEl.innerHTML = [
        `<strong>${STRINGS.debug.title}</strong>`,
        `FPS: ${this.fps} | Scale: ${camera.scale}x (${camera.viewWidth}x${camera.viewHeight})`,
        `Chunks: ${chunkManager.chunks.size} loaded | Seed: ${chunkManager.seed}`,
        `Tile: (${tx}, ${ty}) | Px: (${Math.round(player.x)}, ${Math.round(player.y)}) | Aim: ${aimDeg}°`,
        `Biome: ${biomeName} | Class: ${player.className} | Fly: ${player.flyMode ? 'ON' : 'OFF'}`,
        `Time: ${dayNight.getFormattedClock()} (${phaseName})`,
        `<span class="debug-hint">${STRINGS.debug.controlsHint}</span>`,
      ].join('<br>');
    }
  }
}
