import { CUSTOM_MAPS } from '../world/custom_map.js?v=17';
import { PLAYER_CLASSES, getPlayerSprite } from '../sprites.js?v=16';

export const MENU_MAPS = [
  { ...CUSTOM_MAPS.map1, img: CUSTOM_MAPS.map1.previewUrl },
  { ...CUSTOM_MAPS.map2, img: CUSTOM_MAPS.map2.previewUrl },
  { ...CUSTOM_MAPS.map3, img: CUSTOM_MAPS.map3.previewUrl },
];

// Valid callsign: 3–16 chars, letters (Latin/Persian/Arabic), digits, underscore, dash
const NAME_REGEX = /^[A-Za-z0-9_\-\u0600-\u06FF]{3,16}$/;

export function validatePlayerName(raw) {
  const name = String(raw || '').trim();
  if (name.length < 3) {
    return { ok: false, name, error: 'Name must be at least 3 characters.' };
  }
  if (name.length > 16) {
    return { ok: false, name, error: 'Name must be 16 characters or less.' };
  }
  if (!NAME_REGEX.test(name)) {
    return { ok: false, name, error: 'Use only letters, numbers, _ or - (no spaces).' };
  }
  return { ok: true, name, error: '' };
}

/**
 * Controls the 3-step Main Menu:
 *   Step 1: Home (Background, Logo, Side Characters, Connect Server button)
 *   Step 2: Mandatory Valid Name + Survivor Class selection
 *   Step 3: 3-Map Selection -> Connect Online & Enter Game
 */
export class MainMenu {
  constructor(game) {
    this.game = game;
    this.active = true;
    this.step = 'home'; // 'home' | 'name' | 'maps'
    this.selectedMapId = MENU_MAPS[0].id;
    this.selectedClass = game.player.className || 'ranger';
    this.validatedName = '';
    this.roomCounts = {};
    this._countInterval = null;
    this._rainRaf = null;
    this._rainDrops = [];

    this.rootEl = document.getElementById('main-menu');
    this.hudEl = document.getElementById('hud-overlay');
    this.stepHomeEl = document.getElementById('menu-step-home');
    this.stepNameEl = document.getElementById('menu-step-name');
    this.stepMapsEl = document.getElementById('menu-step-maps');

    this.connectStartBtn = document.getElementById('menu-btn-connect');
    this.controlsToggleBtn = document.getElementById('menu-btn-controls');
    this.controlsBoxEl = document.getElementById('menu-controls-box');
    this.serverStatusEl = document.getElementById('menu-server-status');

    this.nameInputEl = document.getElementById('menu-name-input');
    this.nameErrorEl = document.getElementById('menu-name-error');
    this.serverUrlInputEl = document.getElementById('menu-server-input');
    this.nameContinueBtn = document.getElementById('menu-name-continue');
    this.nameBackBtn = document.getElementById('menu-name-back');
    this.classGridEl = document.getElementById('menu-class-grid');

    this.mapGridEl = document.getElementById('menu-map-grid');
    this.deployBtn = document.getElementById('menu-deploy-btn');
    this.mapsBackBtn = document.getElementById('menu-maps-back');
    this.deployStatusEl = document.getElementById('menu-deploy-status');
    this.offlineFallbackBtn = document.getElementById('menu-offline-fallback');

    this._initClassPicker();
    this._initMapCards();
    this._bindEvents();
    this._initDefaults();
    this._startMenuRain();
    this._probeServerHealth();

    if (new URLSearchParams(window.location.search).has('nomenu')) {
      this.close();
    } else {
      this.open();
    }
  }

  _initDefaults() {
    const savedName = localStorage.getItem('tlr_name') || '';
    // Only prefill if it looks like a custom name (not default PlayerNNN)
    if (this.nameInputEl && savedName && !/^Player\d{3}$/.test(savedName)) {
      this.nameInputEl.value = savedName;
    }
    if (this.serverUrlInputEl) {
      this.serverUrlInputEl.value = this.game.net.serverUrl;
    }
    this._updateNameValidation(false);
  }

  _initClassPicker() {
    if (!this.classGridEl) return;
    this.classGridEl.innerHTML = '';
    for (const cls of PLAYER_CLASSES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `menu-class-card${cls === this.selectedClass ? ' selected' : ''}`;
      btn.dataset.cls = cls;

      const cv = document.createElement('canvas');
      cv.width = 24;
      cv.height = 24;
      cv.className = 'menu-class-canvas';
      const spr = getPlayerSprite(this.game.sprites, cls, 's', 'idle', 0);
      if (spr) {
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(spr, 0, 0);
      }

      const label = document.createElement('span');
      label.className = 'menu-class-name';
      label.textContent = cls.toUpperCase();

      btn.appendChild(cv);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        this.game.audio?.play('select', 0.5, 0.03);
        this.selectedClass = cls;
        for (const el of this.classGridEl.children) {
          el.classList.toggle('selected', el.dataset.cls === cls);
        }
      });
      this.classGridEl.appendChild(btn);
    }
  }

  _initMapCards() {
    if (!this.mapGridEl) return;
    this.mapGridEl.innerHTML = '';
    for (const map of MENU_MAPS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `menu-map-card${map.id === this.selectedMapId ? ' selected' : ''}`;
      card.dataset.mapId = map.id;
      card.innerHTML = `
        <div class="map-thumb-wrap">
          <img class="map-thumb" src="${map.img}" alt="${map.name}" />
          <span class="map-tag">${map.tag}</span>
          <span class="map-online-badge" data-map-count="${map.id}">● 0 ONLINE</span>
          <span class="map-selected-badge">SELECTED</span>
        </div>
        <div class="map-meta">
          <div class="map-name">${map.name}</div>
          <div class="map-desc">${map.desc}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        this.game.audio?.play('select', 0.52, 0.03);
        this.selectedMapId = map.id;
        for (const el of this.mapGridEl.children) {
          el.classList.toggle('selected', el.dataset.mapId === map.id);
        }
      });
      this.mapGridEl.appendChild(card);
    }
  }

  _bindEvents() {
    if (this.rootEl) {
      this.rootEl.addEventListener('pointerenter', (e) => {
        if (e.target && e.target.closest && e.target.closest('button')) {
          this.game.audio?.play('hover', 0.22, 0.03, 55);
        }
      }, true);
    }

    if (this.connectStartBtn) {
      this.connectStartBtn.addEventListener('click', () => {
        this.game.audio?.play('confirm', 0.55, 0.02);
        this.setStep('name');
        if (this.nameInputEl) this.nameInputEl.focus();
      });
    }

    if (this.controlsToggleBtn && this.controlsBoxEl) {
      this.controlsToggleBtn.addEventListener('click', () => {
        this.game.audio?.play('click', 0.45, 0.03);
        this.controlsBoxEl.classList.toggle('hidden');
      });
    }

    if (this.nameInputEl) {
      this.nameInputEl.addEventListener('input', () => {
        this.game.audio?.play('type_key', 0.28, 0.06, 25);
        this._updateNameValidation(true);
      });
      this.nameInputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this._tryAdvanceFromName();
        }
      });
    }

    if (this.nameContinueBtn) {
      this.nameContinueBtn.addEventListener('click', () => this._tryAdvanceFromName());
    }

    if (this.nameBackBtn) {
      this.nameBackBtn.addEventListener('click', () => {
        this.game.audio?.play('back', 0.48, 0.02);
        this.setStep('home');
      });
    }

    if (this.mapsBackBtn) {
      this.mapsBackBtn.addEventListener('click', () => {
        this.game.audio?.play('back', 0.48, 0.02);
        this.setStep('name');
      });
    }

    if (this.deployBtn) {
      this.deployBtn.addEventListener('click', () => {
        this.game.audio?.play('confirm', 0.55, 0.02);
        this._deployOnline();
      });
    }

    if (this.offlineFallbackBtn) {
      this.offlineFallbackBtn.addEventListener('click', () => {
        this.game.audio?.play('deploy', 0.6, 0.02);
        this._enterGame(false);
      });
    }
  }

  _updateNameValidation(showErrorIfEmpty = true) {
    if (!this.nameInputEl) return false;
    const res = validatePlayerName(this.nameInputEl.value);
    this.validatedName = res.ok ? res.name : '';

    if (this.nameContinueBtn) {
      this.nameContinueBtn.disabled = !res.ok;
    }

    if (this.nameErrorEl) {
      if (res.ok) {
        this.nameErrorEl.textContent = `✓ Callsign "${res.name}" ready`;
        this.nameErrorEl.className = 'menu-field-msg valid';
      } else if (showErrorIfEmpty || this.nameInputEl.value.length > 0) {
        this.nameErrorEl.textContent = res.error;
        this.nameErrorEl.className = 'menu-field-msg error';
      } else {
        this.nameErrorEl.textContent = 'Required: 3–16 letters or numbers';
        this.nameErrorEl.className = 'menu-field-msg';
      }
    }
    return res.ok;
  }

  _tryAdvanceFromName() {
    if (!this._updateNameValidation(true)) {
      this.game.audio?.play('error', 0.55, 0.02);
      if (this.nameInputEl) {
        this.nameInputEl.classList.remove('shake');
        void this.nameInputEl.offsetWidth;
        this.nameInputEl.classList.add('shake');
        this.nameInputEl.focus();
      }
      return;
    }
    this.game.audio?.play('confirm', 0.55, 0.02);
    this.setStep('maps');
  }

  setStep(step) {
    this.step = step;
    if (this.stepHomeEl) this.stepHomeEl.classList.toggle('hidden', step !== 'home');
    if (this.stepNameEl) this.stepNameEl.classList.toggle('hidden', step !== 'name');
    if (this.stepMapsEl) this.stepMapsEl.classList.toggle('hidden', step !== 'maps');
    if (this.deployStatusEl) {
      this.deployStatusEl.textContent = '';
      this.deployStatusEl.className = 'menu-deploy-status';
    }
    if (this.offlineFallbackBtn) this.offlineFallbackBtn.classList.add('hidden');

    if (this._countInterval) {
      clearInterval(this._countInterval);
      this._countInterval = null;
    }
    if (step === 'maps') {
      this._probeServerHealth();
      this._countInterval = setInterval(() => this._probeServerHealth(), 4000);
    }
  }

  _updateMapOnlineBadges() {
    if (!this.mapGridEl) return;
    const badges = this.mapGridEl.querySelectorAll('[data-map-count]');
    for (const el of badges) {
      const id = el.getAttribute('data-map-count');
      const count = Number(this.roomCounts[id] || 0);
      el.textContent = `● ${count} ONLINE`;
      el.classList.toggle('active', count > 0);
    }
  }

  async _probeServerHealth() {
    const wsUrl = (this.serverUrlInputEl?.value || this.game.net.serverUrl || '').trim();
    const httpUrl = wsUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/$/, '') + '/health';
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(httpUrl, { signal: ctrl.signal });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data && data.roomCounts && typeof data.roomCounts === 'object') {
          this.roomCounts = data.roomCounts;
          this._updateMapOnlineBadges();
        }
        if (this.serverStatusEl) {
          this.serverStatusEl.innerHTML = `<span class="status-dot online"></span> SERVER ONLINE • PVP READY`;
        }
        return;
      }
    } catch {}
    if (this.serverStatusEl) {
      this.serverStatusEl.innerHTML = `<span class="status-dot waking"></span> SERVER STANDBY • READY TO CONNECT`;
    }
  }

  async _deployOnline() {
    if (!this._updateNameValidation(true)) {
      this.setStep('name');
      return;
    }
    const map = MENU_MAPS.find((m) => m.id === this.selectedMapId) || MENU_MAPS[0];
    const url = (this.serverUrlInputEl?.value || this.game.net.serverUrl).trim();

    if (this.deployBtn) this.deployBtn.disabled = true;
    if (this.deployStatusEl) {
      this.deployStatusEl.textContent = `Loading ${map.name} & connecting...`;
      this.deployStatusEl.className = 'menu-deploy-status connecting';
    }

    // Apply survivor profile & load custom map before joining so spawn coords match map
    this.game.player.className = this.selectedClass;
    localStorage.setItem('tlr_class', this.selectedClass);
    try {
      await this.game.loadCustomMap(map.id);
    } catch (err) {
      console.error(err);
    }

    // Sync net modal fields too
    const netName = document.getElementById('net-name');
    const netRoom = document.getElementById('net-room');
    const netUrl = document.getElementById('net-url');
    if (netName) netName.value = this.validatedName;
    if (netRoom) netRoom.value = map.id;
    if (netUrl) netUrl.value = url;

    let settled = false;
    const prevOnStatus = this.game.net.onStatusChange;

    const finishOnline = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      this.game.net.onStatusChange = prevOnStatus;
      if (prevOnStatus) {
        prevOnStatus({
          connected: this.game.net.connected,
          connecting: this.game.net.connecting,
          count: this.game.net.connected ? this.game.net.remotePlayers.size + 1 : 1,
        });
      }
      if (this.deployBtn) this.deployBtn.disabled = false;
      this.game.audio?.play('connect_success', 0.62, 0.02);
      setTimeout(() => this.game.audio?.play('deploy', 0.6, 0.02), 180);
      this._enterGame(true, map);
    };

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      this.game.net.onStatusChange = prevOnStatus;
      if (this.deployBtn) this.deployBtn.disabled = false;
      if (this.deployStatusEl) {
        this.deployStatusEl.textContent = 'Server is waking up or unreachable. Retry or play offline.';
        this.deployStatusEl.className = 'menu-deploy-status error';
      }
      if (this.offlineFallbackBtn) this.offlineFallbackBtn.classList.remove('hidden');
    }, 3500);

    this.game.net.onStatusChange = (st) => {
      if (prevOnStatus) prevOnStatus(st);
      if (st.connected) {
        finishOnline();
      }
    };

    this.game.net.connect(url, this.validatedName, map.id, this.game.player);
  }

  async _enterGame(online, map = null) {
    const chosenMap = map || MENU_MAPS.find((m) => m.id === this.selectedMapId) || MENU_MAPS[0];
    if (!online) {
      this.game.player.className = this.selectedClass;
      localStorage.setItem('tlr_class', this.selectedClass);
      if (this.game.activeMapId !== chosenMap.id) {
        await this.game.loadCustomMap(chosenMap.id).catch(() => {});
      }
    }
    this.close();
    this.game.effects.spawnFloatingText(
      this.game.player.x,
      this.game.player.y - 26,
      online ? `DEPLOYED: ${chosenMap.name.toUpperCase()}` : `${chosenMap.name.toUpperCase()} (OFFLINE)`,
      '#4fd2ff'
    );
  }

  open() {
    this.active = true;
    this.setStep('home');
    if (this.rootEl) this.rootEl.classList.remove('hidden');
    if (this.hudEl) this.hudEl.classList.add('hidden');
  }

  close() {
    this.active = false;
    if (this.rootEl) this.rootEl.classList.add('hidden');
    if (this.hudEl) this.hudEl.classList.remove('hidden');
    if (this._countInterval) {
      clearInterval(this._countInterval);
      this._countInterval = null;
    }
    if (this._rainRaf) {
      cancelAnimationFrame(this._rainRaf);
      this._rainRaf = null;
    }
    this.game.input.focusCanvas();
  }

  _startMenuRain() {
    const canvas = document.getElementById('menu-rain-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const resize = () => {
      canvas.width = Math.max(320, Math.floor(window.innerWidth / 2));
      canvas.height = Math.max(180, Math.floor(window.innerHeight / 2));
    };
    resize();
    window.addEventListener('resize', resize);

    this._rainDrops = [];
    for (let i = 0; i < 95; i++) {
      this._rainDrops.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        len: 6 + Math.random() * 8,
        spd: 140 + Math.random() * 110,
      });
    }

    let last = performance.now();
    const tick = (now) => {
      if (!this.active) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(130, 195, 235, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of this._rainDrops) {
        d.x -= d.spd * 0.22 * dt;
        d.y += d.spd * dt;
        if (d.y > canvas.height + 10 || d.x < -10) {
          d.x = Math.random() * (canvas.width + 60);
          d.y = -12 - Math.random() * 20;
        }
        const rx = Math.round(d.x);
        const ry = Math.round(d.y);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + d.len);
      }
      ctx.stroke();
      this._rainRaf = requestAnimationFrame(tick);
    };
    this._rainRaf = requestAnimationFrame(tick);
  }
}
