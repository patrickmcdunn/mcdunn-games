/* Visual effect state: particles, shock rings, popups, shake, flash and time warps. */
(function (CP) {
  const { clamp, rand, TAU } = CP.util;
  const MAX_PARTICLES = 520;

  class Effects {
    constructor(settings) {
      this.settings = settings;
      this.clear();
    }

    clear() {
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this.banner = null;
      this.trauma = 0;
      this.flashColor = '#ffffff';
      this.flashAlpha = 0;
      this.pulseColor = CP.CONFIG.colors.players[0];
      this.pulse = 0;
      this.gridKick = 0;
      this.slow = null;
      this.freeze = 0;
      this.scorePop = new CP.Spring(380, 14, 0);
      this.scoreColor = CP.CONFIG.colors.ink;
      this.scoreFlash = 0;
    }

    get reduced() { return this.settings.get('effects') === 'reduced'; }

    /**
     * Spray particles. opts: angle and spread give a cone, otherwise all round.
     */
    burst(x, y, color, count, opts = {}) {
      const { speed = 360, angle = 0, spread = TAU, life = 0.6, size = 4, spark = true, drag = 3.2, gravity = 0 } = opts;
      const n = Math.round(this.reduced ? count * 0.4 : count);
      for (let i = 0; i < n; i++) {
        const a = angle + rand(-spread / 2, spread / 2);
        const s = speed * rand(0.25, 1);
        const l = life * rand(0.5, 1.15);
        this.particles.push({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: l, max: l, size: size * rand(0.6, 1.4), color, spark, drag, gravity
        });
      }
      if (this.particles.length > MAX_PARTICLES) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    }

    ring(x, y, color, radius = 110, life = 0.45, width = 6) {
      this.rings.push({ x, y, color, radius, life, max: life, width });
    }

    text(x, y, message, color, size = 34, life = 0.9) {
      this.texts.push({ x, y, message, color, size, life, max: life });
    }

    /** Large centred announcement; a new one replaces the last. */
    announce(message, color, sub = '') {
      this.banner = { message: message.toUpperCase(), sub, color, t: 0, dur: 1.25 };
    }

    shake(amount) {
      if (this.reduced) return;
      this.trauma = clamp(this.trauma + amount, 0, 1);
    }

    flash(color, alpha) {
      this.flashColor = color;
      this.flashAlpha = Math.max(this.flashAlpha, this.reduced ? alpha * 0.25 : alpha);
    }

    tint(color, strength = 1) {
      this.pulseColor = color;
      this.pulse = Math.max(this.pulse, this.reduced ? strength * 0.4 : strength);
    }

    /** Brief slow motion: hold at `scale`, then ease back to normal speed. */
    slowmo(scale, duration) {
      if (this.slow && this.slow.scale < scale && this.slow.t < this.slow.dur) return;
      this.slow = { scale, dur: duration, t: 0 };
    }

    /** A few frames of total stillness to sell an impact. */
    hitstop(seconds) {
      if (!this.reduced) this.freeze = Math.max(this.freeze, seconds);
    }

    scoreBump(color) {
      this.scorePop.kick(7);
      this.scoreColor = color;
      this.scoreFlash = 1;
    }

    /** Multiplier to apply to gameplay time this frame. Call once per frame. */
    timeScale(realDt) {
      if (this.freeze > 0) {
        this.freeze -= realDt;
        return 0;
      }
      const s = this.slow;
      if (!s) return 1;
      s.t += realDt;
      if (s.t >= s.dur) { this.slow = null; return 1; }
      const k = clamp((s.t / s.dur - 0.6) / 0.4, 0, 1);
      return s.scale + (1 - s.scale) * k * k;
    }

    update(realDt, dt) {
      const ps = this.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.life -= dt;
        if (p.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
        const f = Math.exp(-p.drag * dt);
        p.vx *= f; p.vy = p.vy * f + p.gravity * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (const r of this.rings) r.life -= dt;
      this.rings = this.rings.filter((r) => r.life > 0);
      for (const t of this.texts) { t.life -= dt; t.y -= 55 * dt; }
      this.texts = this.texts.filter((t) => t.life > 0);
      if (this.banner && (this.banner.t += realDt) >= this.banner.dur) this.banner = null;
      this.trauma = Math.max(0, this.trauma - realDt * 1.7);
      this.flashAlpha = Math.max(0, this.flashAlpha - realDt * 1.4);
      this.pulse = Math.max(0, this.pulse - realDt * 1.5);
      this.gridKick = Math.max(0, this.gridKick - realDt * 3);
      this.scoreFlash = Math.max(0, this.scoreFlash - realDt * 2.2);
      this.scorePop.update(realDt);
    }
  }

  CP.Effects = Effects;
})(window.CP);
