/* Player settings and best scores, persisted per browser. */
(function (CP) {
  const { storage, clamp, Emitter } = CP.util;
  const KEY = 'coopPong.settings';
  const BEST_KEY = 'coopPong.best';

  const KEY_SCHEMES = {
    wasd: { left: 'KeyA', right: 'KeyD', label: 'A / D', short: ['A', 'D'] },
    arrows: { left: 'ArrowLeft', right: 'ArrowRight', label: '← / →', short: ['←', '→'] }
  };

  const media = (q) => !!(window.matchMedia && window.matchMedia(q).matches);

  class Settings extends Emitter {
    constructor() {
      super();
      const defaults = {
        controls: media('(pointer: coarse)') ? 'touch' : 'keys',
        p1Keys: 'wasd',
        lives: 0,
        roundLength: 15,
        sound: true,
        effects: media('(prefers-reduced-motion: reduce)') ? 'reduced' : 'full'
      };
      const saved = storage.get(KEY, {}) || {};
      this.values = Object.assign({}, defaults, saved);
      const v = this.values;
      if (v.controls !== 'touch' && v.controls !== 'keys') v.controls = defaults.controls;
      if (!KEY_SCHEMES[v.p1Keys]) v.p1Keys = defaults.p1Keys;
      if (v.effects !== 'full' && v.effects !== 'reduced') v.effects = defaults.effects;
      v.lives = clamp(Math.round(Number(v.lives) || 0), CP.CONFIG.lives.min, CP.CONFIG.lives.max);
      v.roundLength = clamp(Math.round(Number(v.roundLength) || 15), 5, 50);
      v.sound = v.sound !== false;
      this.best = storage.get(BEST_KEY, {}) || {};
    }

    get(name) { return this.values[name]; }

    set(name, value) {
      if (name === 'lives') value = clamp(value, CP.CONFIG.lives.min, CP.CONFIG.lives.max);
      if (name === 'roundLength') value = clamp(value, 5, 50);
      if (this.values[name] === value) return;
      this.values[name] = value;
      storage.set(KEY, this.values);
      this.emit('change', { name, value });
    }

    /** Key scheme for a player (0 = bottom, 1 = top). The other player gets the other scheme. */
    scheme(player) {
      const first = this.values.p1Keys;
      const name = player === 0 ? first : first === 'wasd' ? 'arrows' : 'wasd';
      return KEY_SCHEMES[name];
    }

    // Best scores are kept separately for each starting-lives value.
    getBest(lives) { return this.best[lives] || 0; }

    setBest(lives, score) {
      if (score <= this.getBest(lives)) return;
      this.best[lives] = score;
      storage.set(BEST_KEY, this.best);
    }
  }

  CP.Settings = Settings;
})(window.CP);
