import { getItemIcon } from './sprites.js?v=16';
import { WEAPONS } from './weapons.js?v=16';

const MAX_WORLD_DROPS = 6; // Strict cap so loot never floods the map
const RESPAWN_LOOT_INTERVAL = 14; // Seconds between random ground loot spawns after chests run low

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
 * Manages openable chests, breakable loot crates, and capped random ground loot drops.
 */
export class LootManager {
  constructor() {
    this.containers = []; // { id, kind: 'chest'|'weapons_case'|'crate', x, y, w, h, hp, maxHp, opened, hitFlash }
    this.drops = [];      // { id, x, y, vx, vy, z, vz, itemId, count, age, bobPhase }
    this.spawnTimer = 8;
    this.nearestChest = null;
    this._nextDropId = 1;
  }

  initFromMap(customMap) {
    this.containers = [];
    this.drops = [];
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
          hitFlash: 0,
        });
      } else if (t === 'medkit' && this.drops.length < MAX_WORLD_DROPS) {
        this.spawnDrop(cx, cy, 'medkit', 1, false);
      }
    }
  }

  spawnDrop(x, y, itemId, count = 1, pop = true) {
    const angle = Math.random() * Math.PI * 2;
    const speed = pop ? 24 + Math.random() * 24 : 0;
    this.drops.push({
      id: `d_${this._nextDropId++}`,
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.7,
      z: pop ? 4 : 0,
      vz: pop ? 55 + Math.random() * 22 : 0,
      itemId,
      count,
      age: 0,
      bobPhase: Math.random() * Math.PI * 2,
    });
    // Trim oldest drop if somehow over cap + 2
    while (this.drops.length > MAX_WORLD_DROPS + 3) {
      this.drops.shift();
    }
  }

  damageContainerAt(x, y, dmg, effects, audio, net) {
    for (const c of this.containers) {
      if (c.opened) continue;
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        c.hp -= dmg;
        c.hitFlash = 0.1;
        if (effects) effects.spawnHitParticles(c.cx, c.cy, 'tree');
        if (c.hp <= 0) {
          this.openContainer(c, effects, audio, net, true);
        }
        return c;
      }
    }
    return null;
  }

  openContainer(c, effects, audio, net, broadcast = true) {
    if (!c || c.opened) return;
    c.opened = true;
    if (audio) {
      audio.play(c.kind === 'crate' ? 'impact_dirt' : 'chest_open', 0.72, 0.04, 40);
    }
    if (effects) {
      effects.spawnHitParticles(c.cx, c.cy, c.kind === 'crate' ? 'tree' : 'rock');
    }

    // Pop loot items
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

    if (broadcast && net && net.connected) {
      net.sendLootOpen(c.id);
    }
  }

  applyNetworkOpen(containerId) {
    const c = this.containers.find((item) => item.id === containerId);
    if (c && !c.opened) {
      c.opened = true;
    }
  }

  _applyPickup(player, drop, effects, audio) {
    const id = drop.itemId;
    const meta = LOOT_META[id] || { label: id, color: '#f7e697' };

    if (id === 'medkit') {
      if (player.health >= player.maxHealth) return false;
      player.health = Math.min(player.maxHealth, player.health + 45);
      if (audio) audio.play('heal', 0.72, 0.02);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+45 HP', '#58e076');
      return true;
    }

    if (id === 'armor_plate') {
      if (player.armor >= player.maxArmor) return false;
      player.armor = Math.min(player.maxArmor, player.armor + 30);
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, '+30 ARMOR', '#6bc5ff');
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

    // Weapon or grenade pickup
    const alreadyHas = player.hotbar.some((s) => s && s.id === id);
    if (id === 'grenade') {
      const added = player.addItem('grenade', drop.count || 2);
      if (added <= 0) return false;
      if (audio) audio.play('pickup', 0.65, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${added} GRENADE`, meta.color);
      return true;
    }

    if (WEAPONS[id]) {
      if (alreadyHas) {
        // Give bonus ammo if player already carries this gun
        const add = id === 'sniper' ? 6 : id === 'shotgun' ? 8 : 24;
        if (player.ammo[id]) player.ammo[id].reserve += add;
        if (audio) audio.play('pickup', 0.6, 0.04);
        if (effects) effects.spawnFloatingText(player.x, player.y - 24, `+${add} ${WEAPONS[id].shortName} AMMO`, meta.color);
        return true;
      }
      const added = player.addItem(id, 1);
      if (added <= 0) return false;
      // Ensure weapon has fresh ammo loaded
      if (player.ammo[id] && player.ammo[id].mag === 0 && player.ammo[id].reserve === 0) {
        player.ammo[id] = { mag: WEAPONS[id].magSize, reserve: WEAPONS[id].magSize * 2 };
      }
      if (audio) audio.play('weapon_draw', 0.72, 0.03);
      if (effects) effects.spawnFloatingText(player.x, player.y - 26, `+ ${meta.label.toUpperCase()}`, meta.color);
      return true;
    }

    return false;
  }

  update(dt, player, input, customMap, effects, audio, net) {
    // 1. Update containers & check nearest openable chest/weapons_case for [E]
    this.nearestChest = null;
    let bestDist = 34;
    let unopenedCount = 0;

    for (const c of this.containers) {
      if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt);
      if (c.opened) continue;
      unopenedCount += 1;
      if (c.kind === 'chest' || c.kind === 'weapons_case') {
        const d = Math.hypot(player.x - c.cx, player.y - 6 - c.cy);
        if (d < bestDist) {
          bestDist = d;
          this.nearestChest = c;
        }
      }
    }

    if (this.nearestChest && player.alive && input.consumePress('interact')) {
      this.openContainer(this.nearestChest, effects, audio, net, true);
    }

    // 2. Once chests & crates are mostly depleted (<= 2 left), spawn capped random ground loot
    if (customMap && customMap.widthPx && unopenedCount <= 2 && this.drops.length < MAX_WORLD_DROPS) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = RESPAWN_LOOT_INTERVAL;
        for (let attempt = 0; attempt < 20; attempt++) {
          const pad = (customMap.borderPx || 16) + 24;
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

    // 3. Update ground drops (bounce + pickup)
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      if (d.z > 0 || d.vz > 0) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vz -= 190 * dt;
        d.z += d.vz * dt;
        if (d.z <= 0) {
          d.z = 0;
          if (Math.abs(d.vz) > 18) {
            d.vz = -d.vz * 0.35;
            d.vx *= 0.5;
            d.vy *= 0.5;
          } else {
            d.vz = 0;
            d.vx = 0;
            d.vy = 0;
          }
        }
      }

      if (player.alive && d.age >= 0.25) {
        const dx = player.x - d.x;
        const dy = player.y - 6 - d.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 13) {
          if (this._applyPickup(player, d, effects, audio)) {
            this.drops.splice(i, 1);
            continue;
          }
        } else if (dist < 30 && d.itemId !== 'medkit' && d.itemId !== 'armor_plate') {
          const pull = 95 * (1 - dist / 30) + 30;
          d.x += (dx / dist) * pull * dt;
          d.y += (dy / dist) * pull * dt;
        }
      }
    }
  }

  draw(ctx, sprites, camX, camY, animTime) {
    // 1. Subtle shimmer on unopened chests / weapons_cases + darkened mark on opened/broken containers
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
        ctx.strokeStyle = c.kind === 'weapons_case'
          ? `rgba(197, 138, 255, ${pulse.toFixed(2)})`
          : `rgba(242, 193, 78, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.strokeRect(sx + 4.5, sy + 4.5, c.w - 9, c.h - 9);
        ctx.restore();
      }
    }

    // 2. [E] OPEN prompt above nearest chest
    if (this.nearestChest) {
      const cx = Math.round(this.nearestChest.cx - camX);
      const cy = Math.round(this.nearestChest.y - camY - 2);
      const label = this.nearestChest.kind === 'weapons_case' ? '[E] WEAPON CASE' : '[E] OPEN CHEST';
      ctx.save();
      ctx.font = 'bold 6px "Minecraftia", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(7, 10, 18, 0.85)';
      ctx.fillRect(cx - 32, cy - 8, 64, 10);
      ctx.fillStyle = '#f2c14e';
      ctx.fillText(label, cx, cy);
      ctx.restore();
    }

    // 3. World loot drops (weapons, ammo, medkits, armor) with pulsing glow ring
    for (const d of this.drops) {
      const bob = d.z === 0 ? Math.sin(animTime * 4.2 + d.bobPhase) * 1.4 : 0;
      const sx = Math.round(d.x - camX);
      const sy = Math.round(d.y - d.z - bob - camY);
      const meta = LOOT_META[d.itemId] || { ring: 'rgba(242, 193, 78, 0.45)' };

      // Glowing rarity ring on ground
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
  }
}
