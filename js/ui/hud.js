import { getItemIcon } from '../sprites.js?v=30';
import { STRINGS } from '../strings.js?v=30';
import { TILE_SIZE } from '../world/biomes.js?v=20';
import { WEAPONS } from '../weapons.js?v=30';

const PERSIAN_RE = /[\u0600-\u06FF]/;
const IS_LOCALHOST = location.hostname === 'localhost' || location.hostname === '127.0.0.1';

/**
 * Tactical pixel-art HUD controller:
 * - HP, Armor, Stamina bars + active item buffs/gear status pills
 * - Match/Wave HUD banner + Boss HP bar
 * - Live Scoreboard (Tab on desktop, SCORE button on mobile)
 * - Round End & Co-op Game Over summary modal
 * - Minimap (self, teammates/zombies in Co-op, chests in FFA)
 * - Reconnect banner, Story/Killstreak center banner, Persian-safe Killfeed
 */
export class HUD {
  constructor(sprites = null) {
    this.sprites = sprites;
    this.hpFillEl = document.getElementById('hud-hp-fill');
    this.hpTrailEl = document.getElementById('hud-hp-trail');
    this.hpTextEl = document.getElementById('hud-hp-text');
    this.arFillEl = document.getElementById('hud-ar-fill');
    this.arTextEl = document.getElementById('hud-ar-text');
    this.stFillEl = document.getElementById('hud-st-fill');
    this.activeBuffsEl = document.getElementById('hud-active-buffs');

    this.clockEl = document.getElementById('hud-clock');
    this.biomeEl = document.getElementById('hud-biome');
    this.hotbarEl = document.getElementById('hud-hotbar');
    this.debugEl = document.getElementById('hud-debug');

    this.matchBannerEl = document.getElementById('hud-match-banner');
    this.bossBarWrapEl = document.getElementById('hud-boss-bar');
    this.bossBarFillEl = document.getElementById('hud-boss-fill');
    this.bossBarTextEl = document.getElementById('hud-boss-text');

    this.reconnectBannerEl = document.getElementById('reconnect-banner');
    this.centerBannerEl = document.getElementById('center-banner');
    this.mobileHitmarkerEl = document.getElementById('mobile-hitmarker');

    this.weaponPanelEl = document.getElementById('hud-weapon');
    this.weaponIconEl = document.getElementById('hud-weapon-icon');
    this.weaponNameEl = document.getElementById('hud-weapon-name');
    this.weaponAmmoEl = document.getElementById('hud-weapon-ammo');
    this.reloadWrapEl = document.getElementById('hud-reload-wrap');
    this.reloadFillEl = document.getElementById('hud-reload-fill');
    this.weaponHintEl = document.getElementById('hud-weapon-hint');
    this.ammoPipsEl = document.getElementById('hud-ammo-pips');
    this.pingTextEl = document.getElementById('hud-ping-text');

    this.minimapWrapEl = document.getElementById('hud-minimap-wrap');
    this.minimapCanvas = document.getElementById('hud-minimap');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;
    this.minimapEnabled = localStorage.getItem('tlr_minimap') !== '0';

    this.scoreboardModalEl = document.getElementById('scoreboard-modal');
    this.scoreboardTitleEl = document.getElementById('scoreboard-title');
    this.scoreboardBodyEl = document.getElementById('scoreboard-body');
    this.scoreboardExtraColEl = document.getElementById('scoreboard-extra-col');

    this.roundEndModalEl = document.getElementById('round-end-modal');
    this.roundEndTitleEl = document.getElementById('round-end-title');
    this.roundEndSubEl = document.getElementById('round-end-sub');
    this.roundEndTop3El = document.getElementById('round-end-top3');
    this.roundEndBoardEl = document.getElementById('round-end-board');

    this.killfeedEl = document.getElementById('hud-killfeed');
    this.hitVignetteEl = document.getElementById('hit-vignette');
    this.deathOverlayEl = document.getElementById('death-overlay');
    this.deathByEl = document.getElementById('death-by');
    this.deathTimerEl = document.getElementById('death-timer');
    this.respawnBtnEl = document.getElementById('respawn-btn');
    this._killEntries = [];

    this._centerBannerTimer = 0;
    this._mobileHitTimer = 0;
    this._minimapAccum = 0;

    this.debugVisible = IS_LOCALHOST && new URLSearchParams(window.location.search).has('debug');
    this.fps = 60;
    this._lastBiome = null;
    this._lastWeaponIconId = null;
    this._lastSelectedSlot = -1;
    this._lastHpPct = 100;
    this._lastBuffSig = '';
    this._slotCache = new Array(9).fill('');

    this._initHotbar();
    this._syncDebugVisibility();
    this.setMinimapEnabled(this.minimapEnabled);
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

  setMinimapEnabled(on) {
    this.minimapEnabled = Boolean(on);
    localStorage.setItem('tlr_minimap', this.minimapEnabled ? '1' : '0');
    if (this.minimapWrapEl) {
      this.minimapWrapEl.classList.toggle('hidden', !this.minimapEnabled);
    }
  }

  toggleDebug() {
    if (!IS_LOCALHOST) return;
    this.debugVisible = !this.debugVisible;
    this._syncDebugVisibility();
  }

  _syncDebugVisibility() {
    if (!this.debugEl) return;
    this.debugEl.classList.toggle('hidden', !this.debugVisible);
  }

  setReconnectBanner(show) {
    if (this.reconnectBannerEl) {
      this.reconnectBannerEl.classList.toggle('hidden', !show);
    }
  }

  showCenterBanner(title, subtitle = '', duration = 3.5, accent = '#f2c14e', variant = '') {
    if (!this.centerBannerEl) return;
    const isFa = PERSIAN_RE.test(title) || PERSIAN_RE.test(subtitle);
    this.centerBannerEl.classList.toggle('rtl-fa', isFa);
    this.centerBannerEl.classList.toggle('wave-banner', variant === 'wave');
    this.centerBannerEl.classList.toggle('boss-banner', variant === 'boss');
    this.centerBannerEl.innerHTML = `<div class="cb-title" style="color:${accent}"></div>${subtitle ? '<div class="cb-sub"></div>' : ''}`;
    this.centerBannerEl.querySelector('.cb-title').textContent = title;
    if (subtitle) this.centerBannerEl.querySelector('.cb-sub').textContent = subtitle;
    this.centerBannerEl.classList.remove('hidden');
    this.centerBannerEl.classList.remove('cb-enter');
    void this.centerBannerEl.offsetWidth;
    this.centerBannerEl.classList.add('cb-enter');
    this._centerBannerTimer = duration;
  }

  triggerMobileHitmarker() {
    if (!this.mobileHitmarkerEl) return;
    this.mobileHitmarkerEl.classList.remove('hidden');
    this._mobileHitTimer = 0.14;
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

  _updateActiveBuffs(player) {
    if (!this.activeBuffsEl || !player) return;
    const buffs = [];
    if (player.nightVisionTimer > 0) buffs.push({ id: 'night_vision', txt: `NVG ${Math.ceil(player.nightVisionTimer)}s`, cls: 'nvg' });
    if (player.gasMaskTimer > 0) buffs.push({ id: 'gas_mask', txt: `MASK ${Math.ceil(player.gasMaskTimer)}s`, cls: 'mask' });
    if (player.stimTimer > 0) buffs.push({ id: 'stimpak', txt: `STIM ${Math.ceil(player.stimTimer)}s`, cls: 'stim' });
    if (player.regenTimer > 0) buffs.push({ id: 'antiseptic', txt: `REGEN ${Math.ceil(player.regenTimer)}s`, cls: 'regen' });
    if (player.traumaTimer > 0) buffs.push({ id: 'trauma_pouch', txt: `SHIELD ${Math.ceil(player.traumaTimer)}s`, cls: 'trauma' });
    if (player.hasKevlar) buffs.push({ id: 'kevlar_vest', txt: 'KEVLAR', cls: 'armor' });
    else if (player.hasHelmet) buffs.push({ id: 'combat_helmet', txt: 'HELMET', cls: 'armor' });
    if (player.hasAmmoBelt) buffs.push({ id: 'ammo_belt', txt: 'BELT', cls: 'gear' });
    if (player.backpackLevel > 0) buffs.push({ id: 'backpack', txt: `PACK x${player.backpackLevel}`, cls: 'gear' });

    const sig = buffs.map((b) => `${b.id}:${b.txt}`).join('|');
    if (sig === this._lastBuffSig) return;
    this._lastBuffSig = sig;

    if (buffs.length === 0) {
      this.activeBuffsEl.classList.add('hidden');
      this.activeBuffsEl.innerHTML = '';
      return;
    }

    this.activeBuffsEl.classList.remove('hidden');
    this.activeBuffsEl.innerHTML = '';
    for (const b of buffs) {
      const pill = document.createElement('div');
      pill.className = `buff-pill ${b.cls}`;
      const cv = document.createElement('canvas');
      cv.width = 16;
      cv.height = 16;
      if (this.sprites) {
        this._drawCenteredIcon(cv, getItemIcon(this.sprites, b.id));
      }
      const sp = document.createElement('span');
      sp.textContent = b.txt;
      pill.appendChild(cv);
      pill.appendChild(sp);
      this.activeBuffsEl.appendChild(pill);
    }
  }

  _updateHotbarSlots(player, isCompactMobile = false) {
    if (!this.hotbarEl) return;
    const slots = this.hotbarEl.children;
    const slotChanged = player.selectedSlot !== this._lastSelectedSlot;
    if (slotChanged) this._lastSelectedSlot = player.selectedSlot;
    let shownCount = 0;
    for (let i = 0; i < slots.length; i++) {
      const btn = slots[i];
      const item = player.hotbar[i];
      const isSelected = i === player.selectedSlot;
      btn.classList.toggle('selected', isSelected);
      if (slotChanged && isSelected) {
        btn.classList.remove('slot-pop');
        void btn.offsetWidth;
        btn.classList.add('slot-pop');
      }

      if (isCompactMobile) {
        const showSlot = Boolean(item || isSelected) && shownCount < 5;
        btn.classList.toggle('mobile-hidden', !showSlot);
        if (showSlot) shownCount += 1;
      } else {
        btn.classList.remove('mobile-hidden');
      }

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

  _updateWeaponPanel(player, isCompactMobile = false) {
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
      if (this.weaponNameEl) {
        this.weaponNameEl.textContent = isCompactMobile ? weapon.shortName : weapon.name;
      }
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
          this.ammoPipsEl.classList.toggle('hidden', isCompactMobile);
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
      } else if (weapon.category === 'melee') {
        if (this.weaponAmmoEl) {
          this.weaponAmmoEl.classList.remove('low');
          this.weaponAmmoEl.innerHTML = `<span class="ammo-res">MELEE</span>`;
        }
        if (this.reloadWrapEl) this.reloadWrapEl.classList.add('hidden');
        if (this.ammoPipsEl) this.ammoPipsEl.classList.add('hidden');
        if (this.weaponHintEl) this.weaponHintEl.textContent = '[LMB] Slash / Strike';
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
      if (this.weaponNameEl) this.weaponNameEl.textContent = 'MELEE';
      if (this.weaponAmmoEl) {
        this.weaponAmmoEl.classList.remove('low');
        this.weaponAmmoEl.innerHTML = `<span class="ammo-res">EMPTY</span>`;
      }
      if (this.reloadWrapEl) this.reloadWrapEl.classList.add('hidden');
      if (this.ammoPipsEl) this.ammoPipsEl.classList.add('hidden');
      if (this.weaponHintEl) this.weaponHintEl.textContent = '[1-9] Weapons';
    }
  }

  addKillfeed(killerName, weaponId, victimName) {
    if (!this.killfeedEl) return;
    const wName = WEAPONS[weaponId]?.shortName || String(weaponId || 'KILL').toUpperCase();
    const el = document.createElement('div');
    el.className = 'killfeed-entry';
    const kSpan = document.createElement('span');
    kSpan.className = `killfeed-killer${PERSIAN_RE.test(killerName) ? ' fa-font' : ''}`;
    kSpan.textContent = killerName;
    const wSpan = document.createElement('span');
    wSpan.className = 'killfeed-weapon';
    wSpan.textContent = `[${wName}]`;
    const vSpan = document.createElement('span');
    vSpan.className = `killfeed-victim${PERSIAN_RE.test(victimName) ? ' fa-font' : ''}`;
    vSpan.textContent = victimName;
    el.appendChild(kSpan);
    el.appendChild(wSpan);
    el.appendChild(vSpan);
    this.killfeedEl.appendChild(el);
    this._killEntries.push({ el, expiresAt: performance.now() + 6500 });
    while (this._killEntries.length > 5) {
      const old = this._killEntries.shift();
      old.el.remove();
    }
  }

  clearKillfeed() {
    for (const e of this._killEntries) e.el.remove();
    this._killEntries = [];
  }

  showDeathScreen(killerName, weaponId, isCoop = false) {
    if (!this.deathOverlayEl) return;
    const wName = WEAPONS[weaponId]?.name || weaponId || 'Combat';
    if (this.deathByEl) {
      this.deathByEl.textContent = isCoop
        ? `Taken down by ${killerName}`
        : `Eliminated by ${killerName} (${wName})`;
    }
    this.deathOverlayEl.classList.remove('hidden');
  }

  hideDeathScreen() {
    if (this.deathOverlayEl) this.deathOverlayEl.classList.add('hidden');
  }

  updateDeathCountdown(remainingSec, spectatingName = '') {
    if (!this.deathTimerEl || !this.respawnBtnEl) return;
    if (remainingSec > 0) {
      this.deathTimerEl.textContent = spectatingName
        ? `Spectating ${spectatingName} • Respawn in ${remainingSec.toFixed(1)}s`
        : `Respawning in ${remainingSec.toFixed(1)}s...`;
      this.respawnBtnEl.disabled = true;
    } else {
      this.deathTimerEl.textContent = 'Ready to redeploy';
      this.respawnBtnEl.disabled = false;
    }
  }

  updateMatchBanner(mode, roundState, waveState, localPlayer, scoreboard) {
    if (!this.matchBannerEl) return;
    if (mode === 'coop_zombies') {
      const w = waveState || { phase: 'waiting', wave: 1, remaining: 0, breakMs: 0, boss: null };
      if (w.phase === 'break') {
        const sec = Math.ceil((w.breakMs || 0) / 1000);
        this.matchBannerEl.innerHTML = `<span class="mb-mode coop">CO-OP</span> <span class="mb-main fa-font">موج ${w.wave} آماده می‌شود... (${sec}s)</span>`;
      } else if (w.phase === 'gameover') {
        this.matchBannerEl.innerHTML = `<span class="mb-mode red">GAME OVER</span> <span class="mb-main">WAVE ${w.wave} REACHED</span>`;
      } else {
        this.matchBannerEl.innerHTML = `<span class="mb-mode coop">WAVE ${w.wave || 1}</span> <span class="mb-main">ZOMBIES: <strong>${w.remaining}</strong></span> <span class="mb-sub">SCORE: ${localPlayer.score}</span>`;
      }

      if (this.bossBarWrapEl) {
        if (w.boss && w.boss.hp > 0) {
          this.bossBarWrapEl.classList.remove('hidden');
          const pct = Math.max(0, Math.min(100, (w.boss.hp / w.boss.maxHp) * 100));
          if (this.bossBarFillEl) this.bossBarFillEl.style.width = `${pct}%`;
          if (this.bossBarTextEl) this.bossBarTextEl.textContent = `${w.boss.name.toUpperCase()} — ${w.boss.hp}/${w.boss.maxHp}`;
        } else {
          this.bossBarWrapEl.classList.add('hidden');
        }
      }
      return;
    }

    if (this.bossBarWrapEl) this.bossBarWrapEl.classList.add('hidden');

    const r = roundState;
    if (!r || r.phase === 'waiting') {
      this.matchBannerEl.innerHTML = `<span class="mb-mode ffa">FFA</span> <span class="mb-main fa-font">منتظر بازیکن...</span> <span class="mb-sub">SCORE: ${localPlayer.score}</span>`;
    } else if (r.phase === 'ended') {
      const sec = Math.ceil((r.remainingMs || 0) / 1000);
      this.matchBannerEl.innerHTML = `<span class="mb-mode ffa">ROUND OVER</span> <span class="mb-main">NEXT ROUND IN ${sec}s</span>`;
    } else {
      const totalSec = Math.ceil((r.remainingMs || 0) / 1000);
      const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      const topKills = scoreboard && scoreboard[0] ? scoreboard[0].kills : localPlayer.kills;
      const limitTxt = r.killLimit > 0 ? `/${r.killLimit}` : '';
      this.matchBannerEl.innerHTML = `<span class="mb-mode ffa">FFA</span> <span class="mb-main">${mm}:${ss}</span> <span class="mb-sub">TOP: ${topKills}${limitTxt} • YOU: ${localPlayer.kills}K</span>`;
    }
  }

  setScoreboardVisible(show, mode, scoreboard, localId, localPlayer, localName, pingMs) {
    if (!this.scoreboardModalEl) return;
    this.scoreboardModalEl.classList.toggle('hidden', !show);
    if (!show) return;

    const isCoop = mode === 'coop_zombies';
    if (this.scoreboardTitleEl) {
      this.scoreboardTitleEl.textContent = isCoop ? 'CO-OP ZOMBIES • SCOREBOARD' : 'FFA • LIVE SCOREBOARD';
    }
    if (this.scoreboardExtraColEl) {
      this.scoreboardExtraColEl.textContent = isCoop ? 'ZOMBIES' : 'STREAK';
    }

    let rows = Array.isArray(scoreboard) && scoreboard.length > 0 ? scoreboard : [];
    if (rows.length === 0 && localPlayer) {
      rows = [
        {
          id: localId || 'local',
          name: localName || 'You',
          kills: localPlayer.kills,
          deaths: localPlayer.deaths,
          score: localPlayer.score,
          streak: localPlayer.streak,
          zombieKills: localPlayer.zombieKills,
          pingMs: pingMs || 0,
        },
      ];
    }

    if (this.scoreboardBodyEl) {
      this.scoreboardBodyEl.innerHTML = '';
      rows.forEach((r, idx) => {
        const tr = document.createElement('tr');
        if (r.id === localId || r.id === 'local') tr.className = 'sb-me';
        const kd = r.deaths > 0 ? (r.kills / r.deaths).toFixed(2) : String(r.kills);
        const nameCls = PERSIAN_RE.test(r.name) ? 'fa-font' : '';
        tr.innerHTML = `
          <td>${idx + 1}</td>
          <td class="${nameCls}"></td>
          <td>${r.score}</td>
          <td>${r.kills}</td>
          <td>${r.deaths}</td>
          <td>${kd}</td>
          <td>${isCoop ? r.zombieKills || 0 : r.streak || 0}</td>
          <td>${r.pingMs ? r.pingMs + 'ms' : '--'}</td>
        `;
        tr.children[1].textContent = r.name;
        this.scoreboardBodyEl.appendChild(tr);
      });
    }
  }

  showRoundEnd(title, subtitle, scoreboard, localId, isCoop = false) {
    if (!this.roundEndModalEl) return;
    if (this.roundEndTitleEl) this.roundEndTitleEl.textContent = title;
    if (this.roundEndSubEl) this.roundEndSubEl.textContent = subtitle;
    if (this.roundEndTop3El) {
      const top3 = (scoreboard || []).slice(0, 3);
      this.roundEndTop3El.innerHTML = '';
      const medals = ['🥇', '🥈', '🥉'];
      top3.forEach((p, idx) => {
        const div = document.createElement('div');
        div.className = `top3-card rank-${idx + 1}`;
        div.innerHTML = `<span class="t3-medal">${medals[idx]}</span><span class="t3-name${PERSIAN_RE.test(p.name) ? ' fa-font' : ''}"></span><span class="t3-score">${p.score} pts (${isCoop ? (p.zombieKills || 0) + 'Z' : p.kills + 'K'})</span>`;
        div.querySelector('.t3-name').textContent = p.name;
        this.roundEndTop3El.appendChild(div);
      });
    }
    if (this.roundEndBoardEl) {
      this.roundEndBoardEl.innerHTML = '';
      (scoreboard || []).forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = `re-row${p.id === localId ? ' sb-me' : ''}`;
        row.innerHTML = `<span>#${idx + 1}</span><span class="${PERSIAN_RE.test(p.name) ? 'fa-font' : ''}"></span><span>${p.score} pts • ${p.kills}K / ${p.deaths}D</span>`;
        row.children[1].textContent = p.name;
        this.roundEndBoardEl.appendChild(row);
      });
    }
    this.roundEndModalEl.classList.remove('hidden');
  }

  hideRoundEnd() {
    if (this.roundEndModalEl) this.roundEndModalEl.classList.add('hidden');
  }

  renderMinimap(map, player, net, loot, zombies, mode) {
    if (!this.minimapEnabled || !this.minimapCanvas || !this.minimapCtx || !map || !map.image) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);

    ctx.globalAlpha = 0.88;
    ctx.drawImage(map.image, 0, 0, w, h);
    ctx.globalAlpha = 1;

    const sx = w / map.widthPx;
    const sy = h / map.heightPx;

    if (mode === 'coop_zombies') {
      if (net) {
        for (const rp of net.remotePlayers.values()) {
          if (!rp.alive) continue;
          ctx.fillStyle = rp.downed ? '#ff9654' : '#58e076';
          ctx.fillRect(Math.round(rp.x * sx) - 2, Math.round(rp.y * sy) - 2, 4, 4);
        }
      }
      if (zombies) {
        for (const z of zombies.zombies.values()) {
          ctx.fillStyle = z.type === 'boss' ? '#ff2e2e' : '#ff6b6b';
          const sz = z.type === 'boss' ? 4 : 2;
          ctx.fillRect(Math.round(z.x * sx) - sz / 2, Math.round(z.y * sy) - sz / 2, sz, sz);
        }
      }
    } else if (loot) {
      ctx.fillStyle = '#f2c14e';
      for (const c of loot.containers) {
        if (c.opened || (c.kind !== 'chest' && c.kind !== 'weapons_case')) continue;
        ctx.fillRect(Math.round(c.cx * sx) - 1, Math.round(c.cy * sy) - 1, 3, 3);
      }
    }

    if (player) {
      const px = Math.round(player.x * sx);
      const py = Math.round(player.y * sy);
      ctx.fillStyle = '#05070e';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = '#4fd2ff';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }
  }

  update(player, dayNight, chunkManager, camera, dt, pingMs = 0, ctxInfo = {}) {
    if (dt > 0) {
      this.fps = Math.round(this.fps * 0.9 + (1 / dt) * 0.1);
    }
    if (this.pingTextEl) {
      this.pingTextEl.textContent = pingMs > 0 ? `${pingMs}ms` : 'LOCAL';
    }

    if (this._centerBannerTimer > 0) {
      this._centerBannerTimer -= dt;
      if (this._centerBannerTimer <= 0 && this.centerBannerEl) {
        this.centerBannerEl.classList.add('hidden');
      }
    }
    if (this._mobileHitTimer > 0) {
      this._mobileHitTimer -= dt;
      if (this._mobileHitTimer <= 0 && this.mobileHitmarkerEl) {
        this.mobileHitmarkerEl.classList.add('hidden');
      }
    }

    if (this._killEntries.length > 0) {
      const now = performance.now();
      while (this._killEntries.length > 0 && this._killEntries[0].expiresAt <= now) {
        const old = this._killEntries.shift();
        old.el.remove();
      }
    }

    if (this.hitVignetteEl) {
      this.hitVignetteEl.classList.toggle('hidden', player.hitFlashTimer <= 0);
    }

    if (this.hpFillEl && this.hpTextEl) {
      const pct = Math.max(0, Math.min(100, (player.health / player.maxHealth) * 100));
      this.hpFillEl.style.width = `${pct}%`;
      if (this.hpTrailEl) {
        if (pct > this._lastHpPct) {
          this.hpTrailEl.style.transition = 'none';
          this.hpTrailEl.style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
        } else if (pct < this._lastHpPct) {
          this.hpTrailEl.style.transition = '';
          this.hpTrailEl.style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
        }
      }
      this._lastHpPct = pct;
      this.hpTextEl.textContent = `${Math.ceil(player.health)}/${player.maxHealth}`;
    }
    if (this.arFillEl && this.arTextEl) {
      const pct = Math.max(0, Math.min(100, (player.armor / player.maxArmor) * 100));
      this.arFillEl.style.width = `${pct}%`;
      this.arTextEl.textContent = `${Math.ceil(player.armor)}/${player.maxArmor}`;
    }
    if (this.stFillEl) {
      const pct = Math.max(0, Math.min(100, (player.stamina / player.maxStamina) * 100));
      this.stFillEl.style.width = `${pct}%`;
      this.stFillEl.classList.toggle('exhausted', Boolean(player.exhausted));
    }

    this._updateActiveBuffs(player);

    const isCompactMobile = window.innerWidth <= 900 || window.innerHeight <= 460;
    this._updateHotbarSlots(player, isCompactMobile);
    this._updateWeaponPanel(player, isCompactMobile);

    this.updateMatchBanner(ctxInfo.mode || 'ffa', ctxInfo.roundState, ctxInfo.waveState, player, ctxInfo.scoreboard);

    this._minimapAccum += dt;
    if (this._minimapAccum >= 0.1) {
      this._minimapAccum = 0;
      this.renderMinimap(chunkManager, player, ctxInfo.net, ctxInfo.loot, ctxInfo.zombies, ctxInfo.mode || 'ffa');
    }

    if (chunkManager) {
      const tx = Math.floor(player.x / TILE_SIZE);
      const ty = Math.floor(player.y / TILE_SIZE);
      const tileInfo = chunkManager.getTileInfo(tx, ty);
      const biomeName = STRINGS.biomes[tileInfo.biome] || tileInfo.biome;
      const phaseName = STRINGS.timePhases[dayNight.getPhaseKey()] || '';

      if (this.clockEl) {
        const icon = dayNight.isNight() ? '🌙' : '☀';
        this.clockEl.textContent = `${icon} ${dayNight.getFormattedClock()}`;
      }
      if (this.biomeEl && biomeName !== this._lastBiome) {
        this._lastBiome = biomeName;
        this.biomeEl.textContent = biomeName;
      }

      if (this.debugVisible && this.debugEl && IS_LOCALHOST) {
        const aimDeg = Math.round((player.aimAngle * 180) / Math.PI);
        this.debugEl.innerHTML = [
          `<strong>${STRINGS.debug.title}</strong>`,
          `FPS: ${this.fps} | Scale: ${camera.scale.toFixed(2)}x (${camera.viewWidth}x${camera.viewHeight}) | Quality: ${(ctxInfo.quality || 'high').toUpperCase()}`,
          `Tile: (${tx}, ${ty}) | Px: (${Math.round(player.x)}, ${Math.round(player.y)}) | Aim: ${aimDeg}°`,
          `Biome: ${biomeName} | Class: ${player.className} | Fly: ${player.flyMode ? 'ON' : 'OFF'}`,
          `Time: ${dayNight.getFormattedClock()} (${phaseName})`,
          `<span class="debug-hint">${STRINGS.debug.controlsHint}</span>`,
        ].join('<br>');
      }
    }
  }
}
