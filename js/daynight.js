/**
 * Day/night cycle (~8 real minutes per full day) with smooth sky tint & phase labels.
 */
export const DAY_LENGTH_SECONDS = 480;

export class DayNightCycle {
  constructor() {
    this.day = 1;
    // Normalized time of day: 0.0 = midnight, 0.25 = dawn, 0.5 = noon, 0.75 = dusk
    this.time = 0.28;
  }

  update(dt) {
    this.time += dt / DAY_LENGTH_SECONDS;
    if (this.time >= 1) {
      this.time -= 1;
      this.day += 1;
    }
  }

  advanceHours(hours) {
    this.time += hours / 24;
    while (this.time >= 1) {
      this.time -= 1;
      this.day += 1;
    }
  }

  getPhaseKey() {
    const t = this.time;
    if (t >= 0.20 && t < 0.29) return 'dawn';
    if (t >= 0.29 && t < 0.42) return 'morning';
    if (t >= 0.42 && t < 0.58) return 'noon';
    if (t >= 0.58 && t < 0.71) return 'afternoon';
    if (t >= 0.71 && t < 0.80) return 'dusk';
    if (t >= 0.80 && t < 0.92) return 'night';
    return 'deepNight';
  }

  getFormattedClock() {
    const totalMinutes = Math.floor(this.time * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  isNight() {
    return this.time < 0.22 || this.time >= 0.78;
  }

  /**
   * Returns { r, g, b, a } sky tint overlay for the current time of day.
   */
  getSkyTint() {
    const t = this.time;

    // Dawn (0.20 -> 0.30): cold night blue -> warm amber -> clear
    if (t >= 0.20 && t < 0.30) {
      const k = (t - 0.20) / 0.10;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(12 + 48 * p),
          g: Math.round(18 + 20 * p),
          b: Math.round(45 - 10 * p),
          a: 0.52 - 0.28 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return { r: 60, g: 38, b: 35, a: 0.24 * (1 - p) };
    }

    // Daytime (0.30 -> 0.70): subtle moody overcast rain tint
    if (t >= 0.30 && t < 0.70) {
      return { r: 16, g: 28, b: 38, a: 0.12 };
    }

    // Dusk (0.70 -> 0.82): clear -> warm amber-violet -> night blue
    if (t >= 0.70 && t < 0.82) {
      const k = (t - 0.70) / 0.12;
      if (k < 0.5) {
        const p = k * 2;
        return {
          r: Math.round(16 + 58 * p),
          g: Math.round(28 + 4 * p),
          b: Math.round(38 + 8 * p),
          a: 0.12 + 0.22 * p,
        };
      }
      const p = (k - 0.5) * 2;
      return {
        r: Math.round(74 - 62 * p),
        g: Math.round(32 - 14 * p),
        b: Math.round(46 + 4 * p),
        a: 0.34 + 0.24 * p,
      };
    }

    // Night / Deep Night
    return { r: 10, g: 16, b: 42, a: 0.58 };
  }
}
