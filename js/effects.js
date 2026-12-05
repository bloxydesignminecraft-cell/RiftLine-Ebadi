import { getItemIcon } from './sprites.js?v=11';
import { STRINGS } from './strings.js?v=10';

/**
 * Manages world item drops (with bounce & magnet pickup), hit particles, and floating texts.
 */
export class EffectsManager {
  constructor() {
    this.drops = [];
    this.particles = [];
    this.floatingTexts = [];
  }

  spawnDrop(x, y, itemId, count = 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 18 + Math.random() * 20;
    this.drops.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.6,
      z: 2,
      vz: 45 + Math.random() * 20,
      itemId,
      count,
      age: 0,
      bobPhase: Math.random() * Math.PI * 2,
    });
  }

  spawnHitParticles(x, y, type) {
    const palettes = {
      tree: ['#7a5236', '#4a3222', '#2f5e36', '#488c4f'],
      stump: ['#7a5236', '#a67d56', '#4a3222'],
      rock: ['#8796a6', '#6d7a87', '#4c5661', '#c4d0db'],
      bush: ['#274f31', '#488c4f', '#c93838'],
      plant: ['#3d733e', '#589e59', '#72bd73'],
      driftwood: ['#8a694f', '#6e523c', '#4a3222'],
    };
    const colors = palettes[type] || palettes.tree;
    const count = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 16 + Math.random() * 32;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 14,
        gravity: 95,
        size: Math.random() < 0.35 ? 2 : 1,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.3 + Math.random() * 0.22,
        maxLife: 0.52,
      });
    }
  }

  spawnFloatingText(x, y, text, color = '#f2e8cf') {
    this.floatingTexts.push({
      x,
      y,
      vy: -18,
      text,
      color,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  update(dt, player, onPickup) {
    // Update item drops with bounce + magnet pull
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;

      if (d.z > 0 || d.vz > 0) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vz -= 180 * dt;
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

      if (d.age >= 0.25) {
        const dx = player.x - d.x;
        const dy = (player.y - 6) - d.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 10) {
          const added = player.addItem(d.itemId, d.count);
          if (added > 0) {
            const label = STRINGS.items[d.itemId] || d.itemId;
            this.spawnFloatingText(player.x, player.y - 18, `+${added} ${label}`, '#f7e697');
            if (onPickup) onPickup(d.itemId, added);
            if (added >= d.count) {
              this.drops.splice(i, 1);
              continue;
            }
            d.count -= added;
          }
        } else if (dist < 40) {
          const pull = 120 * (1 - dist / 40) + 45;
          d.x += (dx / dist) * pull * dt;
          d.y += (dy / dist) * pull * dt;
        }
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Update floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
    }
  }

  drawDrops(ctx, sprites, camX, camY, animTime) {
    for (const d of this.drops) {
      const bob = d.z === 0 ? Math.sin(animTime * 4 + d.bobPhase) * 1.2 : 0;
      const sx = Math.round(d.x - camX);
      const sy = Math.round(d.y - d.z - bob - camY);

      // Shadow
      ctx.fillStyle = 'rgba(8, 12, 14, 0.35)';
      ctx.fillRect(sx - 3, Math.round(d.y - camY) + 3, 6, 2);

      const icon = getItemIcon(sprites, d.itemId);
      // Draw 10x10 scaled item drop or 12x12 crisp
      ctx.drawImage(icon, sx - 6, sy - 6, 12, 12);
    }
  }

  drawParticles(ctx, camX, camY) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - camX), Math.round(p.y - camY), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  drawFloatingTexts(ctx, camX, camY) {
    ctx.save();
    ctx.font = 'bold 7px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, ft.life / 0.35);
      ctx.globalAlpha = alpha;
      const tx = Math.round(ft.x - camX);
      const ty = Math.round(ft.y - camY);
      ctx.fillStyle = '#0b0e12';
      ctx.fillText(ft.text, tx + 1, ty + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, tx, ty);
    }
    ctx.restore();
  }
}
