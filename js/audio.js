/**
 * Low-latency Web Audio API sound manager with manifest-backed OGG/MP3/WAV detection
 * (zero spurious 404 requests on load), immediate combat SFX preloading, consistent
 * master volume, and tab visibility muting.
 */
const SOUND_BASE = './assets/audio/';
const MANIFEST_URL = './assets/audio/sounds_manifest.json';
const MASTER_GAIN_LEVEL = 0.9;
const MAX_CONCURRENT_SFX = 12;

const CRITICAL_COMBAT_SOUNDS = [
  'shot_pistol', 'shot_shotgun', 'shotgun_pump', 'shot_rifle', 'shot_sniper',
  'dry_fire', 'reload_full', 'explosion', 'hit_marker', 'hit_flesh',
  'impact_wall', 'impact_dirt', 'kill_confirm', 'armor_hit',
  'player_hurt_1', 'player_hurt_2', 'player_death', 'respawn',
  'enemy_death_1', 'enemy_death_2', 'pickup', 'chest_open', 'heal',
];

const ALL_PRELOAD_SOUNDS = [
  ...CRITICAL_COMBAT_SOUNDS,
  'click', 'hover', 'select', 'confirm', 'back', 'error', 'type_key',
  'connect_success', 'deploy', 'hotbar_switch', 'weapon_draw',
  'low_hp_heartbeat',
  'step_dirt_1', 'step_dirt_2', 'step_dirt_3',
  'step_metal_1', 'step_metal_2', 'step_metal_3',
  'step_mud_1', 'step_mud_2', 'step_mud_3',
  'step_snow_1', 'step_snow_2', 'step_snow_3',
  'thunder', 'rain_loop', 'wind_loop',
];

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.buffers = new Map();
    this.loading = new Map();
    this.muted = localStorage.getItem('tlr_muted') === '1';
    this.sfxVolume = Number(localStorage.getItem('tlr_sfx_vol') ?? 0.9);
    if (!Number.isFinite(this.sfxVolume)) this.sfxVolume = 0.9;
    this.ambienceVolume = Number(localStorage.getItem('tlr_amb_vol') ?? 0.65);
    if (!Number.isFinite(this.ambienceVolume)) this.ambienceVolume = 0.65;
    this.rainLevel = 0.6;
    this.ambienceStarted = false;
    this._ambienceNodes = [];
    this._lastPlayTime = new Map();
    this._activeSfxCount = 0;
    this._extOrder = this._detectFormats();
    this._workingExt = null;
    this._preloadStarted = false;

    // Resolve the single best available audio extension ONCE before any bulk preloading
    this._extReadyPromise = this._resolveWorkingExt();

    const unlock = () => {
      this._ensureContext();
      if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
        this.ctx.resume().catch(() => {});
      }
      if (!this.ambienceStarted) {
        this.startAmbience();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });

    // Pause ambience & audio cleanly when tab is hidden, restore on return
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        this.ctx.suspend().catch(() => {});
      } else if (!this.muted) {
        this.ctx.resume().catch(() => {});
      }
    });
  }

  _detectFormats() {
    // Prefer compressed OGG/MP3 when available, fallback to WAV
    const a = document.createElement('audio');
    const order = [];
    if (a && typeof a.canPlayType === 'function') {
      if (a.canPlayType('audio/ogg; codecs="vorbis"')) order.push('ogg');
      if (a.canPlayType('audio/mpeg')) order.push('mp3');
    }
    order.push('wav');
    return order;
  }

  async _resolveWorkingExt() {
    if (this._workingExt) return this._workingExt;

    // 1. Preferred path: read sounds_manifest.json (0 wasted 404s)
    try {
      const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
      if (res && res.ok) {
        const manifest = await res.json();
        const available = Array.isArray(manifest.formats)
          ? manifest.formats.map((f) => String(f).toLowerCase())
          : manifest.format
          ? [String(manifest.format).toLowerCase()]
          : [];
        if (available.length > 0) {
          for (const ext of this._extOrder) {
            if (available.includes(ext)) {
              this._workingExt = ext;
              return ext;
            }
          }
          this._workingExt = available[0];
          return this._workingExt;
        }
      }
    } catch {}

    // 2. Fallback path: probe a single small test sound (click) once in preference order
    for (const ext of this._extOrder) {
      try {
        const r = await fetch(`${SOUND_BASE}click.${ext}`, { method: 'HEAD' });
        if (r && r.ok) {
          this._workingExt = ext;
          return ext;
        }
      } catch {}
    }

    this._workingExt = 'wav';
    return this._workingExt;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.15;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this._startPreload();
    }
    return this.ctx;
  }

  async _startPreload() {
    if (this._preloadStarted) return;
    this._preloadStarted = true;
    await this._extReadyPromise;

    // Preload critical combat SFX first so the very first shot is never silent
    for (const name of CRITICAL_COMBAT_SOUNDS) {
      this._loadBuffer(name);
    }
    for (const name of ALL_PRELOAD_SOUNDS) {
      if (!this.loading.has(name) && !this.buffers.has(name)) {
        this._loadBuffer(name);
      }
    }
  }

  async _fetchWithWorkingExt(name) {
    const ext = await this._extReadyPromise;
    const r = await fetch(`${SOUND_BASE}${name}.${ext}`).catch(() => null);
    if (r && r.ok) return r.arrayBuffer();
    // Single safe fallback to wav only if primary compressed file was missing
    if (ext !== 'wav') {
      const fallback = await fetch(`${SOUND_BASE}${name}.wav`).catch(() => null);
      if (fallback && fallback.ok) return fallback.arrayBuffer();
    }
    return null;
  }

  async _loadBuffer(name) {
    if (this.buffers.has(name)) return this.buffers.get(name);
    if (this.loading.has(name)) return this.loading.get(name);
    if (!this.ctx) return null;

    const p = this._fetchWithWorkingExt(name)
      .then((ab) => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
      .then((buf) => {
        if (buf) this.buffers.set(name, buf);
        this.loading.delete(name);
        return buf;
      })
      .catch(() => {
        this.loading.delete(name);
        return null;
      });
    this.loading.set(name, p);
    return p;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('tlr_muted', this.muted ? '1' : '0');
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN_LEVEL, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  play(name, volume = 0.65, jitter = 0.04, minGapMs = 20, pitchShift = 1.0, pan = 0) {
    if (this.muted || document.hidden) return;
    const ctx = this._ensureContext();
    if (!ctx || ctx.state === 'suspended') return;

    // Hard concurrency cap (max 12 simultaneous SFX)
    if (this._activeSfxCount >= MAX_CONCURRENT_SFX) return;

    const nowMs = performance.now();
    const last = this._lastPlayTime.get(name) || 0;
    if (nowMs - last < minGapMs) return;
    this._lastPlayTime.set(name, nowMs);

    const buf = this.buffers.get(name);
    if (!buf) {
      this._loadBuffer(name);
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitchShift * (jitter > 0 ? 1 + (Math.random() - 0.5) * 2 * jitter : 1);
    const volJitter = jitter > 0 ? 1 + (Math.random() - 0.5) * 0.08 : 1;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(2.2, volume * volJitter * this.sfxVolume));

    src.connect(gain);
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      gain.connect(panner);
      panner.connect(this.masterGain);
    } else {
      gain.connect(this.masterGain);
    }

    this._activeSfxCount += 1;
    let ended = false;
    const dec = () => {
      if (ended) return;
      ended = true;
      this._activeSfxCount = Math.max(0, this._activeSfxCount - 1);
    };
    src.onended = dec;
    setTimeout(dec, Math.min(4000, Math.ceil((buf.duration / (src.playbackRate.value || 1)) * 1000) + 120));
    src.start(0);
  }

  playStreak(streak) {
    const pitch = streak >= 7 ? 1.24 : streak >= 5 ? 1.14 : 1.06;
    this.play('kill_confirm', 0.85, 0.01, 10, pitch);
    setTimeout(() => this.play('confirm', 0.72, 0.01, 10, pitch + 0.08), 110);
  }

  playRandom(names, volume = 0.6, jitter = 0.06, minGapMs = 30) {
    const pick = names[Math.floor(Math.random() * names.length)];
    this.play(pick, volume, jitter, minGapMs);
  }

  playAt(name, wx, wy, listenerX, listenerY, volume = 0.65, maxDist = 420) {
    const dx = wx - listenerX;
    const dy = wy - listenerY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) return;
    const att = Math.max(0.08, 1 - dist / maxDist);
    const pan = Math.max(-0.85, Math.min(0.85, dx / (maxDist * 0.65)));
    this.play(name, volume * att * att, 0.05, 18, 1.0, pan);
  }

  playWeaponShot(weaponId, isLocal = true, wx = 0, wy = 0, lx = 0, ly = 0) {
    const map = {
      pistol: 'shot_pistol',
      revolver: 'shot_pistol',
      shotgun: 'shot_shotgun',
      double_barrel: 'shot_shotgun',
      ak_rifle: 'shot_rifle',
      assault_rifle: 'shot_rifle',
      sniper: 'shot_sniper',
      hunting_rifle: 'shot_sniper',
      smg: 'shot_smg',
    };
    const localVol = {
      pistol: 1.2,
      revolver: 1.4,
      shotgun: 1.5,
      double_barrel: 1.65,
      ak_rifle: 1.3,
      assault_rifle: 1.3,
      sniper: 1.7,
      hunting_rifle: 1.55,
      smg: 1.15,
    };
    const sfx = map[weaponId] || 'shot_pistol';
    if (isLocal) {
      const vol = localVol[weaponId] || 1.25;
      this.play(sfx, vol, 0.04, 22);

      // Subtle low-end boom layer for heavy weapons (shotgun / sniper)
      if (weaponId === 'shotgun') {
        this.play('impact_wall', vol * 0.13, 0.03, 0, 0.65);
        setTimeout(() => this.play('shotgun_pump', 0.9, 0.03, 50), 210);
      } else if (weaponId === 'sniper') {
        this.play('explosion', vol * 0.12, 0.03, 0, 0.62);
      }

      // Subtle outdoor echo (local shots only, 80-120ms delay, 15% volume, slightly lower pitch)
      const echoDelay = 85 + Math.floor(Math.random() * 35);
      setTimeout(() => {
        this.play(sfx, vol * 0.15, 0.03, 0, 0.92);
      }, echoDelay);
    } else {
      this.playAt(sfx, wx, wy, lx, ly, 1.1, 520);
    }
  }

  playFootstep(biome, sprinting = false) {
    let set = ['step_dirt_1', 'step_dirt_2', 'step_dirt_3'];
    if (biome === 'industrial') set = ['step_metal_1', 'step_metal_2', 'step_metal_3'];
    else if (biome === 'snow') set = ['step_snow_1', 'step_snow_2', 'step_snow_3'];
    else if (biome === 'swamp') set = ['step_mud_1', 'step_mud_2', 'step_mud_3'];
    this.playRandom(set, sprinting ? 0.34 : 0.24, 0.08, 120);
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(v) || 0));
    localStorage.setItem('tlr_sfx_vol', String(this.sfxVolume));
  }

  setAmbienceVolume(v) {
    this.ambienceVolume = Math.max(0, Math.min(1, Number(v) || 0));
    localStorage.setItem('tlr_amb_vol', String(this.ambienceVolume));
    this._syncAmbienceGain();
  }

  setRainLevel(level) {
    this.rainLevel = Math.max(0, Math.min(1, Number(level) || 0));
    this._syncAmbienceGain();
  }

  _syncAmbienceGain() {
    if (!this.ctx) return;
    for (const node of this._ambienceNodes) {
      const target = node.baseVol * this.ambienceVolume * (node.isRain ? this.rainLevel : Math.max(0.25, this.rainLevel));
      node.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    }
  }

  async startAmbience() {
    if (this.ambienceStarted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    this.ambienceStarted = true;

    const startLoop = async (name, baseVol, isRain) => {
      const buf = await this._loadBuffer(name);
      if (!buf || !this.ctx) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = baseVol * this.ambienceVolume * (isRain ? this.rainLevel : Math.max(0.25, this.rainLevel));
      src.connect(gain);
      gain.connect(this.masterGain);
      src.start(0);
      this._ambienceNodes.push({ src, gain, baseVol, isRain });
    };

    startLoop('rain_loop', 0.22, true);
    startLoop('wind_loop', 0.08, false);
  }
}
