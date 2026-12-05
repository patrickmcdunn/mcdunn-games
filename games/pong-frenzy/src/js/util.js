/* Small shared helpers. */
(function (CP) {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const sign = () => (Math.random() < 0.5 ? -1 : 1);
  // Frame-rate independent smoothing.
  const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

  function weightedPick(items) {
    const total = items.reduce((s, i) => s + (i.weight || 1), 0);
    let r = Math.random() * total;
    for (const item of items) {
      r -= item.weight || 1;
      if (r <= 0) return item;
    }
    return items[items.length - 1];
  }

  class Emitter {
    constructor() { this.handlers = {}; }
    on(name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); return this; }
    emit(name, data) { (this.handlers[name] || []).forEach((fn) => fn(data || {})); }
  }

  // Storage can be missing or throw (private windows, sandboxed frames).
  const storage = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
    }
  };

  CP.util = { TAU, clamp, lerp, rand, sign, damp, weightedPick, Emitter, storage };
})(window.CP);
