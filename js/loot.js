import { GAME_CONFIG } from './config.js?v=25';
import { getItemIcon } from './sprites.js?v=20';
import { WEAPONS } from './weapons.js?v=25';

const MAX_WORLD_DROPS = GAME_CONFIG.loot.maxWorldDrops;
const RESPAWN_LOOT_INTERVAL = GAME_CONFIG.loot.randomLootIntervalSec;

const LOOT_META = {
  pistol: { label: '9mm Pistol', color: '#cfd6e0', ring: 'rgba(207, 214, 224, 0.45)' },
  revolver: { label: 'Magnum Revolver', color: '#f5b041', ring: 'rgba(245, 176, 65, 0.55)' },
  shotgun: { label: 'Pump Shotgun', color: '#4fd2ff', ring: 'rgba(79, 210, 255, 0.55)' },
  double_barrel: { label: 'Double Barrel', color: '#58b8ff', ring: 'rgba(88, 184, 255, 0.6)' },
  smg: { label: 'Tactical SMG', color: '#6ee7b7', ring: 'rgba(110, 231, 183, 0.55)' },
  assault_rifle: { label: 'Assault Rifle', color: '#f2c14e', ring: 'rgba(242, 193, 78, 0.65)' },
  ak_rifle: { label: 'AK-47 Rifle', color: '#f2c14e', ring: 'rgba(242, 193, 78, 0.65)' },
  sniper: { label: 'Sniper Rifle', color: '#c58aff', ring: 'rgba(197, 138, 255, 0.7)' },
  hunting_rifle: { label: 'Hunting Rifle', color: '#b388ff', ring: 'rgba(179, 136, 255, 0.65)' },
  bow: { label: 'Survival Bow', color: '#a3e635', ring: 'rgba(163, 230, 53, 0.55)' },
  crossbow: { label: 'Crossbow', color: '#38bdf8', ring: 'rgba(56, 189, 248, 0.6)' },
  knife: { label: 'Combat Knife', color: '#cbd5e1', ring: 'rgba(203, 213, 225, 0.5)' },
  axe: { label: 'Tactical Axe', color: '#fb923c', ring: 'rgba(251, 146, 60, 0.55)' },
  grenade: { label: 'Frag Grenade x2', color: '#ff9654', ring: 'rgba(255, 150, 84, 0.55)' },
  ammo_pack: { label: 'Ammo Pack', color: '#ffd275', ring: 'rgba(255, 210, 117, 0.45)' },
  ammo_belt: { label: 'Ammo Belt', color: '#fbbf24', ring: 'rgba(251, 191, 36, 0.6)' },
  backpack: { label: 'Tactical Backpack', color: '#a3e635', ring: 'rgba(163, 230, 53, 0.55)' },
  medkit: { label: 'Medkit (+45 HP)', color: '#58e076', ring: 'rgba(88, 224, 118, 0.55)' },
  bandage: { label: 'Bandage (+20 HP)', color: '#86efac', ring: 'rgba(134, 239, 172, 0.5)' },
  trauma_pouch: { label: 'Trauma Pouch (+70 HP)', color: '#34d399', ring: 'rgba(52, 211, 153, 0.65)' },
  antiseptic: { label: 'Antiseptic (+25 HP)', color: '#67e8f9', ring: 'rgba(103, 232, 249, 0.55)' },
  stimpak: { label: 'Stimpak (Stamina+Speed)', color: '#4ade80', ring: 'rgba(74, 222, 128, 0.6)' },
  armor_plate: { label: 'Armor Plate (+30 AR)', color: '#6bc5ff', ring: 'rgba(107, 197, 255, 0.55)' },
  combat_helmet: { label: 'Combat Helmet (+25 AR)', color: '#60a5fa', ring: 'rgba(96, 165, 250, 0.6)' },
  kevlar_vest: { label: 'Kevlar Vest (+50 AR)', color: '#3b82f6', ring: 'rgba(59, 130, 246, 0.7)' },
  gas_mask: { label: 'Gas Mask (Toxic Resist)', color: '#a78bfa', ring: 'rgba(167, 139, 250, 0.55)' },
  night_vision: { label: 'Night Vision Goggles', color: '#34d399', ring: 'rgba(52, 211, 153, 0.6)' },
};

function weightedPick(entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e.w;
    if (r <= 0) return e.id;
  }
  return entries[0].id;
}

const WEAPON_CASE_TABLE = [
  { id: 'ak_rifle', w: 18 },
  { id: 'assault_rifle', w: 18 },
  { id: 'sniper', w: 12 },
  { id: 'hunting_rifle', w: 12 },
  { id: 'shotgun', w: 12 },
  { id: 'double_barrel', w: 10 },
  { id: 'smg', w: 10 },
  { id: 'crossbow', w: 8 },
];

const CHEST_TABLE = [
  { id: 'smg', w: 12 },
  { id: 'shotgun', w: 11 },
  { id: 'revolver', w: 10 },
  { id: 'assault_rifle', w: 10 },
  { id: 'ak_rifle', w: 10 },
  { id: 'double_barrel', w: 8 },
  { id: 'hunting_rifle', w: 7 },
  { id: 'sniper', w: 6 },
  { id: 'bow', w: 6 },
  { id: 'crossbow', w: 5 },
  { id: 'axe', w: 5 },
  { id: 'grenade', w: 8 },
  { id: 'kevlar_vest', w: 6 },
  { id: 'combat_helmet', w: 6 },
  { id: 'trauma_pouch', w: 5 },
  { id: 'night_vision', w: 4 },
  { id: 'gas_mask', w: 4 },
];

const CRATE_TABLE = [
  { id: 'ammo_pack', w: 20 },
  { id: 'ammo_belt', w: 8 },
  { id: 'bandage', w: 14 },
  { id: 'medkit', w: 10 },
  { id: 'armor_plate', w: 10 },
  { id: 'stimpak', w: 8 },
  { id: 'antiseptic', w: 6 },
  { id: 'backpack', w: 5 },
  { id: 'knife', w: 6 },
  { id: 'revolver', w: 6 },
  { id: 'bow', w: 6 },
  { id: 'grenade', w: 10 },
  { id: 'smg', w: 6 },
];

const RANDOM_SPAWN_TABLE = [
  { id: 'ammo_pack', w: 18 },
  { id: 'ammo_belt', w: 6 },
  { id: 'bandage', w: 12 },
  { id: 'medkit', w: 10 },
  { id: 'armor_plate', w: 10 },
  { id: 'combat_helmet', w: 5 },
  { id: 'kevlar_vest', w: 4 },
  { id: 'stimpak', w: 6 },
  { id: 'antiseptic', w: 4 },
  { id: 'gas_mask', w: 3 },
  { id: 'night_vision', w: 3 },
  { id: 'backpack', w: 4 },
  { id: 'revolver', w: 6 },
  { id: 'smg', w: 6 },
  { id: 'shotgun', w: 6 },
  { id: 'double_barrel', w: 5 },
  { id: 'assault_rifle', w: 5 },
  { id: 'ak_rifle', w: 5 },
  { id: 'hunting_rifle', w: 4 },
  { id: 'bow', w: 5 },
  { id: 'crossbow', w: 4 },
  { id: 'knife', w: 4 },
  { id: 'axe', w: 4 },
  { id: 'grenade', w: 6 },
  { id: 'sniper', w: 3 },
];

/**
 * Manages openable chests, breakable crates, server-synced world drops,
 * 60-90s chest respawns, safe non-solid drop clamping, and edge-of-screen chest arrows (الف-۱۵, د-۳).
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

  // Server snapshot sync on welcome / round_start / coop_reset (الف-۱۵)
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
      const meta = LOOT_META[itemId] || { label: itemId, color: '#f7e697' };
      if (itemId === 'medkit' || itemId === 'bandage' || itemId === 'trauma_pouch' || itemId === 'antiseptic') {
        if (audio) audio.play('heal', 0.72, 0.02);
        const amt = itemId === 'bandage' ? GAME_CONFIG.loot.bandageHeal : itemId === 'trauma_pouch' ? GAME_CONFIG.loot.traumaHeal : itemId === 'antiseptic' ? GAME_CONFIG.loot.antisepticHeal : GAME_CONFIG.loot.medkitHeal;
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${amt} HP`, meta.color);
      } else if (itemId === 'stimpak') {
        player.stamina = player.maxStamina;
        player.exhausted = false;
        player.stimTimer = GAME_CONFIG.loot.stimpakDurationSec;
        if (audio) audio.play('heal', 0.72, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'STIMPAK BOOST!', meta.color);
      } else if (itemId === 'armor_plate' || itemId === 'combat_helmet' || itemId === 'kevlar_vest') {
        if (audio) audio.play('pickup', 0.65, 0.03);
        const amt = itemId === 'combat_helmet' ? GAME_CONFIG.loot.helmetArmorAmount : itemId === 'kevlar_vest' ? GAME_CONFIG.loot.kevlarArmorAmount : GAME_CONFIG.loot.armorPlateAmount;
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${amt} ARMOR`, meta.color);
      } else if (itemId === 'gas_mask') {
        player.gasMaskTimer = GAME_CONFIG.loot.gasMaskDurationSec;
        if (audio) audio.play('pickup', 0.65, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'GAS MASK (60s)', meta.color);
      } else if (itemId === 'night_vision') {
        player.nightVisionTimer = GAME_CONFIG.loot.nightVisionDurationSec;
        if (audio) audio.play('pickup', 0.65, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'NIGHT VISION (60s)', meta.color);
      } else if (itemId === 'ammo_pack' || itemId === 'ammo_belt' || itemId === 'backpack') {
        if (audio) audio.play('pickup', 0.65, 0.04);
        const lbl = itemId === 'ammo_belt' ? '+BIG AMMO' : itemId === 'backpack' ? '+BACKPACK AMMO' : '+AMMO';
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, lbl, meta.color);
      } else if (itemId === 'grenade') {
        if (audio) audio.play('pickup', 0.65, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${count || 2} GRENADE`, meta.color);
      } else if (WEAPONS[itemId]) {
        if (audio) audio.play('weapon_draw', 0.72, 0.03);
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

  // Offline / local drop spawn with solid-collider clamping (الف-۱۵)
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
    while (this.drops.length > MAX_WORLD_DROPS + 3) {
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

    if (c.kind === 'weapons_case') {
      this.spawnDrop(c.cx, c.cy, weightedPick(WEAPON_CASE_TABLE), 1, true);
      this.spawnDrop(c.cx, c.cy, 'ammo_pack', 1, true);
    } else if (c.kind === 'chest') {
      const first = weightedPick(CHEST_TABLE);
      this.spawnDrop(c.cx, c.cy, first, first === 'grenade' ? 2 : 1, true);
      if (Math.random() < 0.55) {
        this.spawnDrop(c.cx, c.cy, Math.random() < 0.55 ? 'ammo_pack' : 'medkit', 1, true);
      }
    } else {
      const item = weightedPick(CRATE_TABLE);
      this.spawnDrop(c.cx, c.cy, item, item === 'grenade' ? 2 : 1, true);
    }
  }

  _canPickDrop(player, drop) {
    const id = drop.itemId;
    if (id === 'medkit' || id === 'bandage' || id === 'trauma_pouch' || id === 'antiseptic') {
      return player.health < player.maxHealth;
    }
    if (id === 'armor_plate') return player.armor < player.maxArmor;
    if (id === 'combat_helmet') return player.armor < Math.max(player.maxArmor, GAME_CONFIG.loot.helmetMaxArmor);
    if (id === 'kevlar_vest') return player.armor < Math.max(player.maxArmor, GAME_CONFIG.loot.kevlarMaxArmor);
    return true;
  }

  _applyOfflinePickup(player, drop, effects, audio) {
    const id = drop.itemId;
    const meta = LOOT_META[id] || { label: id, color: '#f7e697' };

    // 1. Medical / HP healing items
    if (id === 'medkit' || id === 'bandage' || id === 'trauma_pouch' || id === 'antiseptic') {
      if (player.health >= player.maxHealth) return false;
      const heal = id === 'bandage' ? GAME_CONFIG.loot.bandageHeal : id === 'trauma_pouch' ? GAME_CONFIG.loot.traumaHeal : id === 'antiseptic' ? GAME_CONFIG.loot.antisepticHeal : GAME_CONFIG.loot.medkitHeal;
      player.health = Math.min(player.maxHealth, player.health + heal);
      if (audio) audio.play('heal', 0.72, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${heal} HP`, meta.color);
      return true;
    }

    // 2. Stimpak (Stamina + Speed boost + small heal)
    if (id === 'stimpak') {
      player.stamina = player.maxStamina;
      player.exhausted = false;
      player.stimTimer = GAME_CONFIG.loot.stimpakDurationSec;
      player.health = Math.min(player.maxHealth, player.health + GAME_CONFIG.loot.stimpakHeal);
      if (audio) audio.play('heal', 0.72, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'STIMPAK BOOST!', meta.color);
      return true;
    }

    // 3. Armor items (ONLY give Armor, NEVER give HP)
    if (id === 'armor_plate') {
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + GAME_CONFIG.loot.armorPlateAmount);
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.armorPlateAmount} ARMOR`, meta.color);
      return true;
    }
    if (id === 'combat_helmet') {
      if (player.maxArmor < GAME_CONFIG.loot.helmetMaxArmor) player.maxArmor = GAME_CONFIG.loot.helmetMaxArmor;
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + GAME_CONFIG.loot.helmetArmorAmount);
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.helmetArmorAmount} ARMOR`, meta.color);
      return true;
    }
    if (id === 'kevlar_vest') {
      if (player.maxArmor < GAME_CONFIG.loot.kevlarMaxArmor) player.maxArmor = GAME_CONFIG.loot.kevlarMaxArmor;
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + GAME_CONFIG.loot.kevlarArmorAmount);
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.kevlarArmorAmount} ARMOR`, meta.color);
      return true;
    }

    // 4. Utility gear (Gas Mask / Night Vision)
    if (id === 'gas_mask') {
      player.gasMaskTimer = GAME_CONFIG.loot.gasMaskDurationSec;
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'GAS MASK (60s)', meta.color);
      return true;
    }
    if (id === 'night_vision') {
      player.nightVisionTimer = GAME_CONFIG.loot.nightVisionDurationSec;
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, 'NIGHT VISION (60s)', meta.color);
      return true;
    }

    // 5. Ammo & Backpack items (NEVER give HP)
    if (id === 'ammo_pack' || id === 'ammo_belt' || id === 'backpack') {
      const mult = id === 'ammo_belt' ? 2 : 1;
      for (const slot of player.hotbar) {
        if (!slot) continue;
        const w = WEAPONS[slot.id];
        if (w && w.category === 'gun' && player.ammo[w.id]) {
          const baseAdd = w.id === 'sniper' || w.id === 'hunting_rifle' ? 8 : w.id === 'shotgun' || w.id === 'double_barrel' ? 10 : w.id === 'bow' || w.id === 'crossbow' ? 12 : 30;
          player.ammo[w.id].reserve += baseAdd * mult;
        }
      }
      if (id === 'backpack') player.backpackLevel += 1;
      if (audio) audio.play('pickup', 0.65, 0.04);
      const lbl = id === 'ammo_belt' ? '+BIG AMMO' : id === 'backpack' ? '+BACKPACK AMMO' : '+AMMO';
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, lbl, meta.color);
      return true;
    }

    if (id === 'grenade') {
      const added = player.addItem('grenade', drop.count || 2);
      if (added <= 0) return false;
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${added} GRENADE`, meta.color);
      return true;
    }

    if (WEAPONS[id]) {
      const alreadyHas = player.hasItem(id);
      if (alreadyHas) {
        const add = id === 'sniper' ? 6 : id === 'shotgun' ? 8 : 24;
        if (player.ammo[id]) player.ammo[id].reserve += add;
        if (audio) audio.play('pickup', 0.6, 0.04);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${add} ${WEAPONS[id].shortName} AMMO`, meta.color);
        return true;
      }
      const added = player.addItem(id, 1);
      if (added <= 0) return false;
      if (player.ammo[id] && player.ammo[id].mag === 0 && player.ammo[id].reserve === 0) {
        player.ammo[id] = { mag: WEAPONS[id].magSize, reserve: WEAPONS[id].startReserve };
      }
      if (audio) audio.play('weapon_draw', 0.72, 0.03);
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
            const itemId = weightedPick(RANDOM_SPAWN_TABLE);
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

  draw(ctx, sprites, camX, camY, animTime, input = null, vw = 320, vh = 180, player = null) {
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

    // 2. Context-aware OPEN prompt (mobile shows "OPEN", desktop shows bound key, الف-۱۷)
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

    // 3. World loot drops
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

      const dropSprite = sprites.weapons?.[d.itemId]?.drop || getItemIcon(sprites, d.itemId);
      if (dropSprite) {
        ctx.drawImage(dropSprite, sx - 8, sy - 8, 16, 16);
      }
    }

    // 4. Subtle edge-of-screen directional arrow for nearest off-screen unopened chest (د-۳)
    if (player && player.alive) {
      let nearest = null;
      let bestD = Infinity;
      for (const c of this.containers) {
        if (c.opened || (c.kind !== 'chest' && c.kind !== 'weapons_case')) continue;
        const sx = c.cx - camX;
        const sy = c.cy - camY;
        if (sx >= 10 && sx <= vw - 10 && sy >= 10 && sy <= vh - 10) continue; // already on screen
        const d = Math.hypot(c.cx - player.x, c.cy - player.y);
        if (d < bestD) {
          bestD = d;
          nearest = c;
        }
      }
      if (nearest && bestD < 480) {
        const ang = Math.atan2(nearest.cy - player.y, nearest.cx - player.x);
        const pad = 14;
        const cx = vw / 2 + Math.cos(ang) * (vw / 2 - pad);
        const cy = vh / 2 + Math.sin(ang) * (vh / 2 - pad);
        const ax = Math.max(pad, Math.min(vw - pad, cx));
        const ay = Math.max(pad + 18, Math.min(vh - pad - 18, cy));
        ctx.save();
        ctx.translate(Math.round(ax), Math.round(ay));
        ctx.rotate(ang);
        ctx.fillStyle = nearest.kind === 'weapons_case' ? 'rgba(197,138,255,0.8)' : 'rgba(242,193,78,0.8)';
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
