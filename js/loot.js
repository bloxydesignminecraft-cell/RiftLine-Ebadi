import { GAME_CONFIG } from './config.js?v=30';
import { getWorldDropSprite } from './sprites.js?v=30';
import { WEAPONS } from './weapons.js?v=30';

const MAX_WORLD_DROPS = GAME_CONFIG.loot.maxWorldDrops;
const RESPAWN_LOOT_INTERVAL = GAME_CONFIG.loot.randomLootIntervalSec;

export const LOOT_META = {
  pistol: { label: '9mm Pistol', color: '#cfd6e0', ring: 'rgba(207, 214, 224, 0.45)' },
  revolver: { label: 'Magnum Revolver', color: '#f5b041', ring: 'rgba(245, 176, 65, 0.55)' },
  shotgun: { label: 'Pump Shotgun', color: '#4fd2ff', ring: 'rgba(79, 210, 255, 0.55)' },
  double_barrel: { label: 'Double Barrel', color: '#58b8ff', ring: 'rgba(88, 184, 255, 0.6)' },
  smg: { label: 'Tactical SMG', color: '#6ee7b7', ring: 'rgba(110, 231, 183, 0.55)' },
  assault_rifle: { label: 'Assault Rifle', color: '#f2c14e', ring: 'rgba(242, 193, 78, 0.65)' },
  ak_rifle: { label: 'AK-47 Rifle', color: '#f2c14e', ring: 'rgba(242, 193, 78, 0.65)' },
  sniper: { label: 'Sniper Rifle', color: '#c58aff', ring: 'rgba(197, 138, 255, 0.75)' },
  hunting_rifle: { label: 'Hunting Rifle', color: '#b388ff', ring: 'rgba(179, 136, 255, 0.68)' },
  bow: { label: 'Survival Bow', color: '#a3e635', ring: 'rgba(163, 230, 53, 0.55)' },
  crossbow: { label: 'Crossbow', color: '#38bdf8', ring: 'rgba(56, 189, 248, 0.6)' },
  knife: { label: 'Combat Knife', color: '#cbd5e1', ring: 'rgba(203, 213, 225, 0.5)' },
  axe: { label: 'Tactical Axe', color: '#fb923c', ring: 'rgba(251, 146, 60, 0.55)' },
  grenade: { label: 'Frag Grenade x2', color: '#ff9654', ring: 'rgba(255, 150, 84, 0.58)' },
  ammo_pack: { label: 'Ammo Pack', color: '#ffd275', ring: 'rgba(255, 210, 117, 0.48)' },
  ammo_belt: { label: 'Ammo Belt (+30% Reload)', color: '#fbbf24', ring: 'rgba(251, 191, 36, 0.65)' },
  backpack: { label: 'Tactical Backpack (+HP & Ammo)', color: '#a3e635', ring: 'rgba(163, 230, 53, 0.62)' },
  medkit: { label: 'Medkit (+50 HP)', color: '#58e076', ring: 'rgba(88, 224, 118, 0.55)' },
  bandage: { label: 'Bandage (+25 HP & Regen)', color: '#86efac', ring: 'rgba(134, 239, 172, 0.5)' },
  trauma_pouch: { label: 'Trauma Pouch (+80 HP & 125 Max)', color: '#34d399', ring: 'rgba(52, 211, 153, 0.7)' },
  antiseptic: { label: 'Antiseptic (+25 HP & 25s Regen)', color: '#67e8f9', ring: 'rgba(103, 232, 249, 0.58)' },
  stimpak: { label: 'Stimpak (12s Speed & Sprint)', color: '#4ade80', ring: 'rgba(74, 222, 128, 0.65)' },
  armor_plate: { label: 'Armor Plate (+35 AR)', color: '#6bc5ff', ring: 'rgba(107, 197, 255, 0.55)' },
  combat_helmet: { label: 'Combat Helmet (-15% Dmg)', color: '#60a5fa', ring: 'rgba(96, 165, 250, 0.62)' },
  kevlar_vest: { label: 'Kevlar Vest (110 AR & 70% Absorb)', color: '#3b82f6', ring: 'rgba(59, 130, 246, 0.75)' },
  gas_mask: { label: 'Gas Mask (60s Acid/Blast Shield)', color: '#a78bfa', ring: 'rgba(167, 139, 250, 0.6)' },
  night_vision: { label: 'Night Vision Goggles (60s)', color: '#34d399', ring: 'rgba(52, 211, 153, 0.68)' },
};

// Master inverse-power drop tables (all 27 items & weapons across ALL 3 maps)
const MASTER_DROP_TABLE = GAME_CONFIG.loot.dropTable;
const WEAPON_DROP_TABLE = MASTER_DROP_TABLE.filter((e) => e.kind === 'weapon');
const ITEM_DROP_TABLE = MASTER_DROP_TABLE.filter((e) => e.kind === 'item');

export function weightedPick(entries, excludeId = null) {
  const pool = excludeId ? entries.filter((e) => e.id !== excludeId) : entries;
  const list = pool.length > 0 ? pool : entries;
  const total = list.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of list) {
    r -= e.w;
    if (r <= 0) return e.id;
  }
  return list[0].id;
}

function baseAmmoGrantForWeapon(wid) {
  if (wid === 'sniper' || wid === 'hunting_rifle') return 8;
  if (wid === 'shotgun' || wid === 'double_barrel') return 10;
  if (wid === 'bow' || wid === 'crossbow') return 10;
  if (wid === 'revolver') return 12;
  return 30;
}

/**
 * Manages openable chests, breakable crates, server-synced world drops,
 * inverse-power loot distribution across all 3 maps, real item pickup feedback,
 * and edge-of-screen chest arrows.
 */
export class LootManager {
  constructor() {
    this.containers = [];
    this.drops = [];
    this.spawnTimer = 8;
    this.nearestChest = null;
    this._nextDropId = 1;
    this._pickupPending = new Set();
    this._mapRef = null;
  }

  initFromMap(customMap) {
    this._mapRef = customMap;
    this.containers = [];
    this.drops = [];
    this._pickupPending.clear();
    this.spawnTimer = 10;
    this.nearestChest = null;
    if (!customMap || !customMap.data || !Array.isArray(customMap.data.objects)) return;

    let cid = 0;
    for (const raw of customMap.data.objects) {
      const t = String(raw.type || '');
      const cx = raw.x + (raw.w || 16) / 2;
      const cy = raw.y + (raw.h || 16) / 2;

      if (t === 'chest' || t === 'weapons_case') {
        this.containers.push({
          id: `loot_${cid++}`,
          kind: t,
          x: raw.x,
          y: raw.y,
          cx,
          cy,
          w: raw.w || 32,
          h: raw.h || 32,
          hp: 25,
          maxHp: 25,
          opened: false,
          respawnTimer: 0,
          hitFlash: 0,
        });
      } else if (t === 'crate' || t === 'wood_crate') {
        this.containers.push({
          id: `loot_${cid++}`,
          kind: 'crate',
          x: raw.x,
          y: raw.y,
          cx,
          cy,
          w: raw.w || 32,
          h: raw.h || 32,
          hp: 30,
          maxHp: 30,
          opened: false,
          respawnTimer: 0,
          hitFlash: 0,
        });
      } else if (t === 'medkit' && this.drops.length < MAX_WORLD_DROPS) {
        this.spawnDrop(cx, cy, 'medkit', 1, false);
      }
    }
  }

  applyServerSnapshot(containersState, serverDrops) {
    if (Array.isArray(containersState)) {
      const stateMap = new Map(containersState.map((c) => [c.id, Boolean(c.opened)]));
      for (const c of this.containers) {
        if (stateMap.has(c.id)) {
          c.opened = stateMap.get(c.id);
          c.hp = c.opened ? 0 : c.maxHp;
        }
      }
    }
    if (Array.isArray(serverDrops)) {
      this.drops = [];
      this._pickupPending.clear();
      for (const sd of serverDrops) {
        this._addServerDrop(sd, false);
      }
    }
  }

  _addServerDrop(sd, animatePop = false) {
    if (!sd || !sd.id) return;
    if (this.drops.some((d) => d.id === sd.id)) return;
    const startX = animatePop && sd.originX !== undefined ? sd.originX : sd.x;
    const startY = animatePop && sd.originY !== undefined ? sd.originY : sd.y;
    this.drops.push({
      id: sd.id,
      x: startX,
      y: startY,
      targetX: sd.x,
      targetY: sd.y,
      vx: 0,
      vy: 0,
      z: animatePop ? 6 : 0,
      vz: animatePop ? 55 : 0,
      itemId: sd.itemId,
      count: sd.count || 1,
      age: animatePop ? 0 : 0.4,
      bobPhase: Math.random() * Math.PI * 2,
      serverOwned: true,
    });
  }

  applyServerOpen(containerId, drops, effects, audio) {
    const c = this.containers.find((item) => item.id === containerId);
    if (c) {
      c.opened = true;
      if (audio) audio.play(c.kind === 'crate' ? 'impact_dirt' : 'chest_open', 0.72, 0.04, 40);
      if (effects) effects.spawnHitParticles(c.cx, c.cy, c.kind === 'crate' ? 'tree' : 'rock');
    }
    if (Array.isArray(drops)) {
      for (const sd of drops) this._addServerDrop(sd, true);
    }
  }

  applyServerSpawn(sd) {
    this._addServerDrop(sd, Boolean(sd?.pop));
  }

  applyServerPicked(dropId, itemId, count, isLocal, player, effects, audio) {
    this._pickupPending.delete(dropId);
    const idx = this.drops.findIndex((d) => d.id === dropId);
    if (idx !== -1) this.drops.splice(idx, 1);

    if (isLocal && player) {
      const cfg = GAME_CONFIG.loot;
      const meta = LOOT_META[itemId] || { label: itemId, color: '#f7e697' };
      if (itemId === 'bandage') {
        player.regenTimer = Math.max(player.regenTimer, cfg.bandageRegenSec);
        if (audio) audio.play('heal', 0.72, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.bandageHeal} HP + REGEN`, meta.color);
      } else if (itemId === 'medkit') {
        if (audio) audio.play('heal', 0.75, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.medkitHeal} HP`, meta.color);
      } else if (itemId === 'antiseptic') {
        player.regenTimer = Math.max(player.regenTimer, cfg.antisepticDurationSec);
        if (audio) audio.play('heal', 0.75, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.antisepticHeal} HP & 25s REGEN`, meta.color);
      } else if (itemId === 'trauma_pouch') {
        player.traumaTimer = Math.max(player.traumaTimer, cfg.traumaResistSec);
        if (audio) audio.play('heal', 0.82, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.traumaHeal} HP (125 MAX!)`, meta.color);
      } else if (itemId === 'stimpak') {
        player.stamina = player.maxStamina;
        player.exhausted = false;
        player.stimTimer = cfg.stimpakDurationSec;
        if (audio) audio.play('heal', 0.78, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'STIMPAK: +22% SPD (12s)', meta.color);
      } else if (itemId === 'armor_plate') {
        if (audio) audio.play('pickup', 0.68, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.armorPlateAmount} ARMOR`, meta.color);
      } else if (itemId === 'combat_helmet') {
        player.hasHelmet = true;
        if (audio) audio.play('pickup', 0.72, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'HELMET: +30 AR & -15% DMG', meta.color);
      } else if (itemId === 'kevlar_vest') {
        player.hasKevlar = true;
        if (audio) audio.play('pickup', 0.78, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'KEVLAR: +65 AR & 70% ABSORB', meta.color);
      } else if (itemId === 'gas_mask') {
        player.gasMaskTimer = cfg.gasMaskDurationSec;
        if (audio) audio.play('pickup', 0.7, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'GAS MASK: ACID SHIELD (60s)', meta.color);
      } else if (itemId === 'night_vision') {
        player.nightVisionTimer = cfg.nightVisionDurationSec;
        if (audio) audio.play('confirm', 0.72, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'NIGHT VISION ACTIVE (60s)', meta.color);
      } else if (itemId === 'ammo_pack') {
        if (audio) audio.play('pickup', 0.65, 0.04);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+AMMO PACK', meta.color);
      } else if (itemId === 'ammo_belt') {
        player.hasAmmoBelt = true;
        if (audio) audio.play('pickup', 0.74, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'AMMO BELT: +30% RELOAD SPD', meta.color);
      } else if (itemId === 'backpack') {
        if (audio) audio.play('pickup', 0.75, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'BACKPACK: +15 MAX HP & AMMO', meta.color);
      } else if (itemId === 'grenade') {
        if (audio) audio.play('pickup', 0.68, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${count || 2} FRAG GRENADE`, meta.color);
      } else if (WEAPONS[itemId]) {
        if (audio) audio.play('weapon_draw', 0.74, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 26, `+ ${meta.label.toUpperCase()}`, meta.color);
      }
    }
  }

  applyServerRemoved(dropId) {
    this._pickupPending.delete(dropId);
    const idx = this.drops.findIndex((d) => d.id === dropId);
    if (idx !== -1) this.drops.splice(idx, 1);
  }

  applyServerRespawn(containerId) {
    const c = this.containers.find((item) => item.id === containerId);
    if (c) {
      c.opened = false;
      c.hp = c.maxHp;
    }
  }

  spawnDrop(x, y, itemId, count = 1, pop = true) {
    let tx = x;
    let ty = y;
    const map = this._mapRef;
    if (map) {
      const pad = map.borderPx + 10;
      for (let attempt = 0; attempt < 16; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = pop ? 14 + Math.random() * 18 : 0;
        const cx = Math.max(pad, Math.min(map.widthPx - pad, x + Math.cos(ang) * dist));
        const cy = Math.max(pad, Math.min(map.heightPx - pad, y + Math.sin(ang) * dist));
        if (!map.isSolidAt(cx - 6, cy - 6, 12, 12)) {
          tx = Math.round(cx);
          ty = Math.round(cy);
          break;
        }
      }
    }
    this.drops.push({
      id: `d_${this._nextDropId++}`,
      x: pop ? x : tx,
      y: pop ? y : ty,
      targetX: tx,
      targetY: ty,
      z: pop ? 4 : 0,
      vz: pop ? 55 + Math.random() * 22 : 0,
      itemId,
      count,
      age: 0,
      bobPhase: Math.random() * Math.PI * 2,
      serverOwned: false,
    });
    while (this.drops.length > MAX_WORLD_DROPS + 4) {
      this.drops.shift();
    }
  }

  damageContainerAt(x, y, dmg, effects, audio, net) {
    for (const c of this.containers) {
      if (c.opened) continue;
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        c.hitFlash = 0.1;
        if (effects) effects.spawnHitParticles(c.cx, c.cy, 'tree');
        if (net && net.connected) {
          net.sendLootDamage(c.id, dmg);
        } else {
          c.hp -= dmg;
          if (c.hp <= 0) {
            this.openContainer(c, effects, audio, net, false);
          }
        }
        return c;
      }
    }
    return null;
  }

  openContainer(c, effects, audio, net, broadcast = true) {
    if (!c || c.opened) return;
    if (net && net.connected && broadcast) {
      net.sendLootOpen(c.id);
      return;
    }

    c.opened = true;
    const minS = GAME_CONFIG.loot.chestRespawnMinSec;
    const maxS = GAME_CONFIG.loot.chestRespawnMaxSec;
    c.respawnTimer = minS + Math.random() * Math.max(1, maxS - minS);

    if (audio) audio.play(c.kind === 'crate' ? 'impact_dirt' : 'chest_open', 0.72, 0.04, 40);
    if (effects) effects.spawnHitParticles(c.cx, c.cy, c.kind === 'crate' ? 'tree' : 'rock');

    // All 27 weapons & items drop across all 3 maps, weighted strictly inversely by power
    if (c.kind === 'weapons_case') {
      const wid = weightedPick(WEAPON_DROP_TABLE);
      const iid = weightedPick(ITEM_DROP_TABLE);
      this.spawnDrop(c.cx, c.cy, wid, wid === 'grenade' ? 2 : 1, true);
      this.spawnDrop(c.cx, c.cy, iid, 1, true);
    } else if (c.kind === 'chest') {
      const first = weightedPick(MASTER_DROP_TABLE);
      this.spawnDrop(c.cx, c.cy, first, first === 'grenade' ? 2 : 1, true);
      if (Math.random() < 0.75) {
        const second = weightedPick(MASTER_DROP_TABLE, first);
        this.spawnDrop(c.cx, c.cy, second, second === 'grenade' ? 2 : 1, true);
      }
    } else {
      const item = weightedPick(MASTER_DROP_TABLE);
      this.spawnDrop(c.cx, c.cy, item, item === 'grenade' ? 2 : 1, true);
    }
  }

  _canPickDrop(player, drop) {
    const id = drop.itemId;
    const cfg = GAME_CONFIG.loot;
    if (id === 'medkit') return player.health < player.maxHealth;
    if (id === 'bandage') return player.health < player.maxHealth || player.regenTimer <= 1;
    if (id === 'antiseptic') return player.health < player.maxHealth || player.regenTimer < cfg.antisepticDurationSec - 5;
    if (id === 'trauma_pouch') return player.maxHealth < cfg.traumaMaxHp || player.health < player.maxHealth;
    if (id === 'armor_plate') return player.armor < player.maxArmor;
    if (id === 'combat_helmet') return !player.hasHelmet || player.armor < Math.max(player.maxArmor, cfg.helmetMaxArmor);
    if (id === 'kevlar_vest') return !player.hasKevlar || player.armor < Math.max(player.maxArmor, cfg.kevlarMaxArmor);
    return true;
  }

  _grantAmmoToOwnedGuns(player, mult = 1) {
    const packMult = player.backpackLevel > 0 ? GAME_CONFIG.loot.backpackPickupBonusMult || 1.5 : 1.0;
    for (const slot of player.hotbar) {
      if (!slot) continue;
      const w = WEAPONS[slot.id];
      if (w && w.category === 'gun' && player.ammo[w.id]) {
        const add = Math.round(baseAmmoGrantForWeapon(w.id) * mult * packMult);
        player.ammo[w.id].reserve += add;
      }
    }
  }

  _applyOfflinePickup(player, drop, effects, audio) {
    const id = drop.itemId;
    const cfg = GAME_CONFIG.loot;
    const meta = LOOT_META[id] || { label: id, color: '#f7e697' };

    // 1. Medical & Survival items (each with distinct real mechanics)
    if (id === 'bandage') {
      if (player.health >= player.maxHealth && player.regenTimer > 1) return false;
      player.health = Math.min(player.maxHealth, player.health + cfg.bandageHeal);
      player.regenRate = cfg.bandageRegenPerSec;
      player.regenTimer = Math.max(player.regenTimer, cfg.bandageRegenSec);
      if (audio) audio.play('heal', 0.72, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.bandageHeal} HP + REGEN`, meta.color);
      return true;
    }

    if (id === 'medkit') {
      if (player.health >= player.maxHealth) return false;
      player.health = Math.min(player.maxHealth, player.health + cfg.medkitHeal);
      if (audio) audio.play('heal', 0.75, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.medkitHeal} HP`, meta.color);
      return true;
    }

    if (id === 'antiseptic') {
      if (player.health >= player.maxHealth && player.regenTimer >= cfg.antisepticDurationSec - 5) return false;
      player.health = Math.min(player.maxHealth, player.health + cfg.antisepticHeal);
      player.regenRate = cfg.antisepticRegenPerSec;
      player.regenTimer = Math.max(player.regenTimer, cfg.antisepticDurationSec);
      if (audio) audio.play('heal', 0.75, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.antisepticHeal} HP & 25s REGEN`, meta.color);
      return true;
    }

    if (id === 'trauma_pouch') {
      if (player.maxHealth >= cfg.traumaMaxHp && player.health >= player.maxHealth) return false;
      if (player.maxHealth < cfg.traumaMaxHp) {
        player.maxHealth = cfg.traumaMaxHp;
      }
      player.health = Math.min(player.maxHealth, player.health + cfg.traumaHeal);
      player.traumaTimer = Math.max(player.traumaTimer, cfg.traumaResistSec);
      if (audio) audio.play('heal', 0.82, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.traumaHeal} HP (125 MAX!)`, meta.color);
      return true;
    }

    // 2. Stimpak (Adrenaline Rush: +20 HP, 100% Stamina, 12s +22% Speed, Infinite Sprint, +20% Reload)
    if (id === 'stimpak') {
      player.stamina = player.maxStamina;
      player.exhausted = false;
      player.stimTimer = cfg.stimpakDurationSec;
      player.health = Math.min(player.maxHealth, player.health + cfg.stimpakHeal);
      if (audio) audio.play('heal', 0.78, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'STIMPAK: +22% SPD (12s)', meta.color);
      return true;
    }

    // 3. Armor & Protection gear
    if (id === 'armor_plate') {
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + cfg.armorPlateAmount);
      if (audio) audio.play('pickup', 0.68, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${cfg.armorPlateAmount} ARMOR`, meta.color);
      return true;
    }

    if (id === 'combat_helmet') {
      const canUpgrade = !player.hasHelmet || player.maxArmor < cfg.helmetMaxArmor || player.armor < player.maxArmor;
      if (!canUpgrade) return false;
      player.hasHelmet = true;
      if (player.maxArmor < cfg.helmetMaxArmor) player.maxArmor = cfg.helmetMaxArmor;
      player.armor = Math.min(player.maxArmor, player.armor + cfg.helmetArmorAmount);
      if (audio) audio.play('pickup', 0.72, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'HELMET: +30 AR & -15% DMG', meta.color);
      return true;
    }

    if (id === 'kevlar_vest') {
      const canUpgrade = !player.hasKevlar || player.maxArmor < cfg.kevlarMaxArmor || player.armor < player.maxArmor;
      if (!canUpgrade) return false;
      player.hasKevlar = true;
      if (player.maxArmor < cfg.kevlarMaxArmor) player.maxArmor = cfg.kevlarMaxArmor;
      player.armor = Math.min(player.maxArmor, player.armor + cfg.kevlarArmorAmount);
      if (audio) audio.play('pickup', 0.78, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'KEVLAR: +65 AR & 70% ABSORB', meta.color);
      return true;
    }

    // 4. Tactical Optics & Respirator gear
    if (id === 'gas_mask') {
      player.gasMaskTimer = cfg.gasMaskDurationSec;
      player.stamina = player.maxStamina;
      player.exhausted = false;
      if (audio) audio.play('pickup', 0.7, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'GAS MASK: ACID SHIELD (60s)', meta.color);
      return true;
    }

    if (id === 'night_vision') {
      player.nightVisionTimer = cfg.nightVisionDurationSec;
      if (audio) audio.play('confirm', 0.72, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'NIGHT VISION ACTIVE (60s)', meta.color);
      return true;
    }

    // 5. Loadout & Ammo gear
    if (id === 'ammo_pack') {
      this._grantAmmoToOwnedGuns(player, 1.0);
      if (audio) audio.play('pickup', 0.65, 0.04);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+AMMO PACK', meta.color);
      return true;
    }

    if (id === 'ammo_belt') {
      player.hasAmmoBelt = true;
      this._grantAmmoToOwnedGuns(player, cfg.ammoBeltMult || 2.5);
      player.addItem('grenade', cfg.ammoBeltGrenades || 1);
      if (audio) audio.play('pickup', 0.74, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'AMMO BELT: +30% RELOAD SPD', meta.color);
      return true;
    }

    if (id === 'backpack') {
      if (player.backpackLevel < (cfg.backpackMaxLevels || 2)) {
        player.backpackLevel += 1;
        player.maxHealth += cfg.backpackHpBonus || 15;
        player.health = Math.min(player.maxHealth, player.health + (cfg.backpackHpBonus || 15));
      }
      this._grantAmmoToOwnedGuns(player, cfg.backpackAmmoMult || 1.5);
      player.addItem('grenade', cfg.backpackGrenades || 2);
      if (audio) audio.play('pickup', 0.75, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'BACKPACK: +15 MAX HP & AMMO', meta.color);
      return true;
    }

    if (id === 'grenade') {
      const added = player.addItem('grenade', drop.count || 2);
      if (added <= 0) return false;
      if (audio) audio.play('pickup', 0.68, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${added} FRAG GRENADE`, meta.color);
      return true;
    }

    if (WEAPONS[id]) {
      const wDef = WEAPONS[id];
      const alreadyHas = player.hasItem(id);
      if (alreadyHas) {
        if (wDef.category === 'melee') {
          const gAdded = player.addItem('grenade', 1);
          player.stamina = player.maxStamina;
          if (audio) audio.play('pickup', 0.62, 0.04);
          if (effects) {
            effects.spawnFloatingText(
              player.x,
              player.y - 24,
              gAdded > 0 ? `+1 GRENADE (${wDef.shortName})` : `+STAMINA (${wDef.shortName})`,
              meta.color
            );
          }
          return true;
        }
        const packMult = player.backpackLevel > 0 ? cfg.backpackPickupBonusMult || 1.5 : 1.0;
        const add = Math.round(baseAmmoGrantForWeapon(id) * packMult);
        if (player.ammo[id]) player.ammo[id].reserve += add;
        if (audio) audio.play('pickup', 0.62, 0.04);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${add} ${wDef.shortName} AMMO`, meta.color);
        return true;
      }
      const added = player.addItem(id, 1);
      if (added <= 0) return false;
      if (wDef.category === 'gun' && player.ammo[id] && player.ammo[id].mag === 0 && player.ammo[id].reserve === 0) {
        player.ammo[id] = { mag: wDef.magSize, reserve: wDef.startReserve };
      }
      if (audio) audio.play('weapon_draw', 0.74, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 26, `+ ${meta.label.toUpperCase()}`, meta.color);
      return true;
    }
    return false;
  }

  update(dt, player, input, customMap, effects, audio, net) {
    const isOnline = Boolean(net && net.connected);
    this.nearestChest = null;
    let bestDist = 34;
    let unopenedCount = 0;

    for (const c of this.containers) {
      if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt);
      if (c.opened) {
        if (!isOnline && c.respawnTimer > 0) {
          c.respawnTimer -= dt;
          if (c.respawnTimer <= 0) {
            c.opened = false;
            c.hp = c.maxHp;
          }
        }
        continue;
      }
      unopenedCount += 1;
      if (c.kind === 'chest' || c.kind === 'weapons_case') {
        const d = Math.hypot(player.x - c.cx, player.y - 6 - c.cy);
        if (d < bestDist) {
          bestDist = d;
          this.nearestChest = c;
        }
      }
    }

    if (this.nearestChest && player.alive && !player.downed && input.consumePress('interact')) {
      this.openContainer(this.nearestChest, effects, audio, net, true);
    }

    // Offline random ground loot spawning
    if (!isOnline && customMap && customMap.widthPx && unopenedCount <= 2 && this.drops.length < MAX_WORLD_DROPS) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = RESPAWN_LOOT_INTERVAL;
        const pad = (customMap.borderPx || 32) + 20;
        for (let attempt = 0; attempt < 20; attempt++) {
          const rx = pad + Math.random() * (customMap.widthPx - pad * 2);
          const ry = pad + Math.random() * (customMap.heightPx - pad * 2);
          if (!customMap.isSolidAt(rx - 6, ry - 6, 12, 12)) {
            const itemId = weightedPick(MASTER_DROP_TABLE);
            this.spawnDrop(Math.round(rx), Math.round(ry), itemId, itemId === 'grenade' ? 2 : 1, false);
            break;
          }
        }
      }
    }

    // Update drops (pop arc + pickup)
    const lerp = 1 - Math.exp(-10 * dt);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      if (d.targetX !== undefined) {
        d.x += (d.targetX - d.x) * lerp;
        d.y += (d.targetY - d.y) * lerp;
      }
      if (d.z > 0 || d.vz > 0) {
        d.vz -= 190 * dt;
        d.z += d.vz * dt;
        if (d.z <= 0) {
          d.z = 0;
          d.vz = Math.abs(d.vz) > 18 ? -d.vz * 0.35 : 0;
        }
      }

      if (player.alive && !player.downed && d.age >= 0.25) {
        const dx = player.x - d.x;
        const dy = player.y - 6 - d.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 15 && this._canPickDrop(player, d)) {
          if (isOnline && d.serverOwned) {
            if (!this._pickupPending.has(d.id)) {
              this._pickupPending.add(d.id);
              net.sendLootPickup(d.id);
              setTimeout(() => this._pickupPending.delete(d.id), 1200);
            }
          } else if (!isOnline) {
            if (this._applyOfflinePickup(player, d, effects, audio)) {
              this.drops.splice(i, 1);
              continue;
            }
          }
        }
      }
    }
  }

  draw(ctx, sprites, camX, camY, animTime, input = null, vw = 214, vh = 120, player = null) {
    // 1. Containers
    for (const c of this.containers) {
      const sx = Math.round(c.x - camX);
      const sy = Math.round(c.y - camY);
      if (c.opened) {
        ctx.save();
        ctx.fillStyle = 'rgba(8, 12, 18, 0.52)';
        ctx.fillRect(sx + 4, sy + 6, c.w - 8, c.h - 10);
        ctx.restore();
        continue;
      }

      if (c.hitFlash > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.fillRect(sx + 4, sy + 4, c.w - 8, c.h - 8);
        ctx.restore();
      }

      if (c.kind === 'chest' || c.kind === 'weapons_case') {
        const pulse = 0.25 + 0.22 * Math.sin(animTime * 4.5 + c.cx);
        ctx.save();
        ctx.strokeStyle =
          c.kind === 'weapons_case'
            ? `rgba(197, 138, 255, ${pulse.toFixed(2)})`
            : `rgba(242, 193, 78, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(sx + 4.5, sy + 4.5, c.w - 9, c.h - 9);
        ctx.restore();
      }
    }

    // 2. Context-aware OPEN prompt
    if (this.nearestChest) {
      const cx = Math.round(this.nearestChest.cx - camX);
      const cy = Math.round(this.nearestChest.y - camY - 2);
      const isTouch = input && input.lastPointerType === 'touch';
      const keyLbl = input ? input.getActionKeyLabel('interact') : 'E';
      const label = isTouch
        ? this.nearestChest.kind === 'weapons_case' ? 'OPEN CASE' : 'OPEN'
        : this.nearestChest.kind === 'weapons_case' ? `[${keyLbl}] WEAPON CASE` : `[${keyLbl}] OPEN CHEST`;
      ctx.save();
      ctx.font = '8px "Minecraftia", monospace';
      ctx.textAlign = 'center';
      const tw = Math.max(44, Math.ceil(ctx.measureText(label).width) + 8);
      ctx.fillStyle = 'rgba(7, 10, 18, 0.88)';
      ctx.fillRect(Math.round(cx - tw / 2), cy - 9, tw, 12);
      ctx.fillStyle = '#0b0e12';
      ctx.fillText(label, cx + 1, cy + 1);
      ctx.fillStyle = '#f2c14e';
      ctx.fillText(label, cx, cy);
      ctx.restore();
    }

    // 3. World loot drops (always renders real 16x16 PNG sprite)
    for (const d of this.drops) {
      const bob = d.z === 0 ? Math.sin(animTime * 4.2 + d.bobPhase) * 1.4 : 0;
      const sx = Math.round(d.x - camX);
      const sy = Math.round(d.y - d.z - bob - camY);
      const meta = LOOT_META[d.itemId] || { ring: 'rgba(242, 193, 78, 0.45)' };

      const rPulse = 6.5 + Math.sin(animTime * 4 + d.bobPhase) * 1.2;
      ctx.save();
      ctx.strokeStyle = meta.ring;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(sx, Math.round(d.y - camY) + 2, rPulse, rPulse * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const dropSprite = getWorldDropSprite(sprites, d.itemId);
      if (dropSprite) {
        ctx.drawImage(dropSprite, sx - 8, sy - 8, 16, 16);
      }
    }

    // 4. Subtle edge-of-screen directional arrow for nearest off-screen unopened chest
    if (player && player.alive) {
      let nearest = null;
      let bestD = Infinity;
      for (const c of this.containers) {
        if (c.opened || (c.kind !== 'chest' && c.kind !== 'weapons_case')) continue;
        const sx = c.cx - camX;
        const sy = c.cy - camY;
        if (sx >= 10 && sx <= vw - 10 && sy >= 10 && sy <= vh - 10) continue;
        const d = Math.hypot(c.cx - player.x, c.cy - player.y);
        if (d < bestD) {
          bestD = d;
          nearest = c;
        }
      }
      if (nearest && bestD < 520) {
        const ang = Math.atan2(nearest.cy - player.y, nearest.cx - player.x);
        const pad = 12;
        const cx = vw / 2 + Math.cos(ang) * (vw / 2 - pad);
        const cy = vh / 2 + Math.sin(ang) * (vh / 2 - pad);
        const ax = Math.max(pad, Math.min(vw - pad, cx));
        const ay = Math.max(pad + 14, Math.min(vh - pad - 14, cy));
        ctx.save();
        ctx.translate(Math.round(ax), Math.round(ay));
        ctx.rotate(ang);
        ctx.fillStyle = nearest.kind === 'weapons_case' ? 'rgba(197,138,255,0.85)' : 'rgba(242,193,78,0.85)';
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-3, -3.5);
        ctx.lineTo(-3, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }
}
