/**
 * Manages hit particles and floating combat text (supports Persian Vazirmatn font).
 */
const PERSIAN_RE = /[\u0600-\u06FF]/;

export class EffectsManager {
  constructor() {
    this.particles = [];
    this.floatingTexts = [];
  }

  reset() {
    this.particles = [];
    this.floatingTexts = [];
  }

  spawnHitParticles(x, y, type, quality = 'high') {
    const palettes = {
      tree: ['#7a5236', '#4a3222', '#2f5e36', '#488c4f'],
      rock: ['#8796a6', '#6d7a87', '#4c5661', '#c4d0db'],
      bush: ['#5e1a1a', '#8c2323', '#c93838'],
    };
    const colors = palettes[type] || palettes.tree;
    const base = quality === 'low' ? 3 : quality === 'medium' ? 5 : 7;
    const count = base + Math.floor(Math.random() * 3);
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

  spawnFloatingText(x, y, text, color = '#f2e8cf', opts = null) {
    const str = String(text);
    const numMatch = str.match(/^-?(\d+)$/);
    const numVal = numMatch ? Number(numMatch[1]) : 0;
    const isHeavy = Boolean((opts && opts.heavy) || numVal >= 50);
    const isKill = Boolean(opts && opts.isKill);
    const finalColor = isHeavy && color === '#ffd275' ? '#fff3a8' : color;

    // Hard cap of 12 simultaneous floating combat numbers
    while (this.floatingTexts.length >= 12) {
      this.floatingTexts.shift();
    }

    this.floatingTexts.push({
      x,
      y,
      vy: isKill ? -22 : -18,
      text: str,
      color: finalColor,
      scale: isKill ? 1.2 : isHeavy ? 1.14 : 1.0,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  update(dt) {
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
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, ft.life / 0.35);
      ctx.globalAlpha = alpha;
      const isFa = PERSIAN_RE.test(ft.text);
      const basePx = isFa ? 8 : 7;
      const px = Math.round(basePx * (ft.scale || 1) * 10) / 10;
      ctx.font = isFa ? `bold ${px}px "Vazirmatn", sans-serif` : `bold ${px}px "Courier New", monospace`;
      ctx.direction = isFa ? 'rtl' : 'ltr';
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
