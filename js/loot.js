import { GAME_CONFIG } from './config.js?v=20';
import { getItemIcon } from './sprites.js?v=20';
import { WEAPONS } from './weapons.js?v=20';

const MAX_WORLD_DROPS = GAME_CONFIG.loot.maxWorldDrops;
const RESPAWN_LOOT_INTERVAL = GAME_CONFIG.loot.randomLootIntervalSec;

const LOOT_META = {
  shotgun: { label: 'Pump Shotgun', color: '#4fd2ff', ring: 'rgba(79, 210, 255, 0.55)' },
  ak_rifle: { label: 'AK-47 Rifle', color: '#f2c14e', ring: 'rgba(242, 193, 78, 0.65)' },
  sniper: { label: 'Sniper Rifle', color: '#c58aff', ring: 'rgba(197, 138, 255, 0.7)' },
  grenade: { label: 'Frag Grenade x2', color: '#ff9654', ring: 'rgba(255, 150, 84, 0.55)' },
  ammo_pack: { label: 'Ammo Pack', color: '#ffd275', ring: 'rgba(255, 210, 117, 0.45)' },
  medkit: { label: 'Medkit (+45 HP)', color: '#58e076', ring: 'rgba(88, 224, 118, 0.55)' },
  armor_plate: { label: 'Armor (+30 AR)', color: '#6bc5ff', ring: 'rgba(107, 197, 255, 0.55)' },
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
  { id: 'ak_rifle', w: 40 },
  { id: 'sniper', w: 30 },
  { id: 'shotgun', w: 30 },
];

const CHEST_TABLE = [
  { id: 'shotgun', w: 26 },
  { id: 'ak_rifle', w: 24 },
  { id: 'sniper', w: 14 },
  { id: 'grenade', w: 14 },
  { id: 'medkit', w: 12 },
  { id: 'armor_plate', w: 10 },
];

const CRATE_TABLE = [
  { id: 'ammo_pack', w: 30 },
  { id: 'shotgun', w: 20 },
  { id: 'grenade', w: 18 },
  { id: 'medkit', w: 14 },
  { id: 'armor_plate', w: 10 },
  { id: 'ak_rifle', w: 8 },
];

const RANDOM_SPAWN_TABLE = [
  { id: 'ammo_pack', w: 28 },
  { id: 'medkit', w: 18 },
  { id: 'armor_plate', w: 14 },
  { id: 'shotgun', w: 14 },
  { id: 'ak_rifle', w: 12 },
  { id: 'grenade', w: 8 },
  { id: 'sniper', w: 6 },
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
      if (itemId === 'medkit') {
        if (audio) audio.play('heal', 0.72, 0.02);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.medkitHeal} HP`, '#58e076');
      } else if (itemId === 'armor_plate') {
        if (audio) audio.play('pickup', 0.65, 0.03);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.armorPlateAmount} ARMOR`, '#6bc5ff');
      } else if (itemId === 'ammo_pack') {
        if (audio) audio.play('pickup', 0.65, 0.04);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+AMMO', '#ffd275');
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
    if (drop.itemId === 'medkit') return player.health < player.maxHealth;
    if (drop.itemId === 'armor_plate') return player.armor < player.maxArmor;
    return true;
  }

  _applyOfflinePickup(player, drop, effects, audio) {
    const id = drop.itemId;
    const meta = LOOT_META[id] || { label: id, color: '#f7e697' };

    if (id === 'medkit') {
      if (player.health >= player.maxHealth) return false;
      player.health = Math.min(player.maxHealth, player.health + GAME_CONFIG.loot.medkitHeal);
      if (audio) audio.play('heal', 0.72, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.medkitHeal} HP`, '#58e076');
      return true;
    }

    if (id === 'armor_plate') {
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + GAME_CONFIG.loot.armorPlateAmount);
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${GAME_CONFIG.loot.armorPlateAmount} ARMOR`, '#6bc5ff');
      return true;
    }

    if (id === 'ammo_pack') {
      for (const slot of player.hotbar) {
        if (!slot) continue;
        const w = WEAPONS[slot.id];
        if (w && w.category === 'gun' && player.ammo[w.id]) {
          const add = w.id === 'sniper' ? 8 : w.id === 'shotgun' ? 10 : 30;
          player.ammo[w.id].reserve += add;
        }
      }
      if (audio) audio.play('pickup', 0.65, 0.04);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+AMMO', '#ffd275');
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
      ctx.font = 'bold 6px "Minecraftia", monospace';
      ctx.textAlign = 'center';
      const tw = Math.max(40, label.length * 4.6 + 8);
      ctx.fillStyle = 'rgba(7, 10, 18, 0.88)';
      ctx.fillRect(cx - tw / 2, cy - 8, tw, 10);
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
