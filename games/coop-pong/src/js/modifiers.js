/*
 * Modifier registry. To add a modifier, call CP.Modifiers.register({...}).
 *
 *   id, name, color     identity
 *   weight              relative spawn chance (default 1)
 *   icon(c)             draws the bubble glyph inside a -1..1 box (stroke/fill already set)
 *   sound(a)            synth recipe, played on activation
 *   canSpawn(game)      optional filter
 *   apply(game, ball)   instant effect, run when a ball hits the bubble
 *
 * Timed, field-wide modifiers add `duration` and any of:
 *   speedScale, paddleScale, cancels: [ids], start(game, effect), update(game, effect, dt)
 */
(function (CP) {
  const { rand, sign, TAU } = CP.util;

  const list = [];
  const byId = {};
  const Modifiers = {
    list,
    byId,
    register(def) {
      byId[def.id] = def;
      list.push(def);
      return def;
    }
  };
  CP.Modifiers = Modifiers;

  /* ---- icon helpers ---- */
  const line = (c, pts) => {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  };
  const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
  const ring = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };

  Modifiers.register({
    id: 'reverse', name: 'Reverse', color: '#b967ff', type: 'negative',
    icon(c) {
      line(c, [-0.35, 0.65, -0.35, -0.6]); line(c, [-0.65, -0.28, -0.35, -0.65, -0.05, -0.28]);
      line(c, [0.35, -0.65, 0.35, 0.6]); line(c, [0.05, 0.28, 0.35, 0.65, 0.65, 0.28]);
    },
    sound(a) { a.tone({ type: 'sawtooth', from: 880, to: 180, dur: 0.22 }); a.tone({ type: 'sawtooth', from: 180, to: 880, dur: 0.22, delay: 0.12 }); },
    apply(game, ball) {
      ball.dx *= -1; ball.dy *= -1; ball.gx *= -1;
    }
  });

  Modifiers.register({
    id: 'speed', name: 'Speed Up', color: '#ff5b2e', weight: 1, type: 'negative',
    duration: 6, speedScale: 1.35, cancels: ['slow'],
    icon(c) {
      line(c, [-0.65, -0.5, -0.12, 0, -0.65, 0.5]);
      line(c, [0.05, -0.5, 0.58, 0, 0.05, 0.5]);
    },
    sound(a) { [0, 1, 2, 3].forEach((i) => a.tone({ type: 'square', from: 330 * Math.pow(1.26, i), dur: 0.07, delay: i * 0.045, gain: 0.16 })); }
  });

  Modifiers.register({
    id: 'zigzag', name: 'Zigzag', color: '#7dff3c', type: 'negative',
    icon(c) { line(c, [-0.72, 0.28, -0.36, -0.36, 0, 0.36, 0.36, -0.36, 0.72, 0.28]); },
    sound(a) { [520, 780, 520, 780, 520].forEach((f, i) => a.tone({ type: 'triangle', from: f, dur: 0.07, delay: i * 0.055, gain: 0.3 })); },
    apply(game, ball) {
      ball.zig = { t: 0, dur: 4.5, sign: sign(), amp: 520, freq: 10.5 };
    }
  });

  Modifiers.register({
    id: 'random', name: 'Random Direction', color: '#ffd319', type: 'negative',
    icon(c) {
      c.font = "700 1.5px 'Chakra Petch', sans-serif";
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('?', 0, 0.1);
    },
    sound(a) { for (let i = 0; i < 6; i++) a.tone({ type: 'square', from: rand(250, 1200), dur: 0.05, delay: i * 0.035, gain: 0.13 }); },
    apply(game, ball) {
      // Keep heading toward the same paddle but pick a clearly different angle.
      const current = Math.atan2(ball.dx, Math.abs(ball.dy));
      let next = rand(-1.05, 1.05);
      if (Math.abs(next - current) < 0.35) next = current > 0 ? current - 0.7 : current + 0.7;
      ball.setAngle(next, ball.dy >= 0 ? 1 : -1);
      ball.gx *= 0.3;
    }
  });

  Modifiers.register({
    id: 'slow', name: 'Slow Motion', color: '#3d8bff', type: 'positive',
    duration: 5.5, speedScale: 0.55, cancels: ['speed'],
    icon(c) { ring(c, 0, 0, 0.66); line(c, [0, -0.42, 0, 0, 0.32, 0.2]); },
    sound(a) { a.tone({ type: 'sine', from: 700, to: 120, dur: 0.7, gain: 0.35 }); a.tone({ type: 'triangle', from: 350, to: 60, dur: 0.7, gain: 0.2 }); }
  });

  Modifiers.register({
    id: 'split', name: 'Split', color: '#ff4df0', weight: 0.65, type: 'negative',
    icon(c) {
      line(c, [0, 0.7, 0, 0.1]); line(c, [0, 0.1, -0.42, -0.34]); line(c, [0, 0.1, 0.42, -0.34]);
      dot(c, -0.45, -0.42, 0.23); dot(c, 0.45, -0.42, 0.23);
    },
    sound(a) { a.tone({ type: 'square', from: 440, to: 1320, dur: 0.18, gain: 0.18 }); a.tone({ type: 'square', from: 440, to: 220, dur: 0.18, gain: 0.18 }); a.noise({ dur: 0.12, freq: 3000, gain: 0.2 }); },
    canSpawn: (game) => game.balls.length < CP.CONFIG.ball.maxBalls,
    apply(game, ball) { game.splitBall(ball); }
  });

  Modifiers.register({
    id: 'gravity', name: 'Gravity', color: '#8f7bff', type: 'negative',
    duration: 6,
    icon(c) {
      c.beginPath(); c.arc(0, -0.05, 0.52, Math.PI, 0, true); c.stroke();
      line(c, [-0.52, -0.05, -0.52, -0.6]); line(c, [0.52, -0.05, 0.52, -0.6]);
      line(c, [-0.72, -0.4, -0.32, -0.4]); line(c, [0.32, -0.4, 0.72, -0.4]);
    },
    sound(a) { a.tone({ type: 'sine', from: 90, to: 260, dur: 0.6, gain: 0.45 }); a.tone({ type: 'sawtooth', from: 45, to: 130, dur: 0.6, gain: 0.15 }); },
    start(game, effect) {
      effect.side = sign();
      effect.label = effect.side < 0 ? '◀ Gravity' : 'Gravity ▶';
    },
    update(game, effect, dt) {
      for (const ball of game.balls) {
        ball.gx = CP.util.clamp(ball.gx + effect.side * 620 * dt, -400, 400);
        ball.pulled = true;
      }
    }
  });

  Modifiers.register({
    id: 'mini', name: 'Mini Paddles', color: '#ff9a1f', type: 'negative',
    duration: 7, paddleScale: 0.62, cancels: ['mega'],
    icon(c) {
      line(c, [-0.78, 0, -0.34, 0]); line(c, [-0.54, -0.25, -0.28, 0, -0.54, 0.25]);
      line(c, [0.78, 0, 0.34, 0]); line(c, [0.54, -0.25, 0.28, 0, 0.54, 0.25]);
    },
    sound(a) { a.tone({ type: 'square', from: 900, to: 1500, dur: 0.1, gain: 0.15 }); a.tone({ type: 'square', from: 1100, to: 1900, dur: 0.1, delay: 0.1, gain: 0.15 }); }
  });

  Modifiers.register({
    id: 'mega', name: 'Mega Paddles', color: '#1fffb0', type: 'positive',
    duration: 8, paddleScale: 1.55, cancels: ['mini'],
    icon(c) {
      line(c, [-0.2, 0, -0.72, 0]); line(c, [-0.48, -0.26, -0.76, 0, -0.48, 0.26]);
      line(c, [0.2, 0, 0.72, 0]); line(c, [0.48, -0.26, 0.76, 0, 0.48, 0.26]);
    },
    sound(a) { [196, 247, 294, 392].forEach((f, i) => a.tone({ type: 'sawtooth', from: f, dur: 0.24, delay: i * 0.05, gain: 0.14 })); }
  });

  Modifiers.register({
    id: 'shield', name: 'Shield', color: '#6fe9ff', weight: 0.8, type: 'positive',
    icon(c) {
      c.beginPath();
      c.moveTo(0, -0.72); c.lineTo(0.6, -0.45); c.quadraticCurveTo(0.56, 0.36, 0, 0.74);
      c.quadraticCurveTo(-0.56, 0.36, -0.6, -0.45); c.closePath(); c.stroke();
      line(c, [-0.24, 0, -0.04, 0.22, 0.3, -0.2]);
    },
    sound(a) { [523, 659, 784, 1047].forEach((f, i) => a.tone({ type: 'sine', from: f, dur: 0.3, delay: i * 0.06, gain: 0.22 })); },
    canSpawn: (game) => game.paddles.some((p) => !p.shield),
    apply(game) {
      game.paddles.forEach((p) => { p.shield = true; });
    }
  });

  Modifiers.register({
    id: 'ghost', name: 'Ghost Ball', color: '#d5ddff', type: 'negative',
    icon(c) {
      c.beginPath();
      c.moveTo(-0.52, 0.62); c.lineTo(-0.52, -0.1);
      c.arc(0, -0.1, 0.52, Math.PI, 0);
      c.lineTo(0.52, 0.62); c.lineTo(0.26, 0.4); c.lineTo(0, 0.62); c.lineTo(-0.26, 0.4); c.closePath();
      c.stroke();
      dot(c, -0.19, -0.1, 0.11); dot(c, 0.19, -0.1, 0.11);
    },
    sound(a) { a.tone({ type: 'sine', from: 620, to: 930, dur: 0.5, gain: 0.2, vibrato: 14 }); a.tone({ type: 'sine', from: 626, to: 700, dur: 0.5, gain: 0.2 }); },
    apply(game, ball) { game.spawnGhost(ball); }
  });

  Modifiers.register({
    id: 'wild', name: 'Wild Bounce', color: '#ff2f56', type: 'negative',
    icon(c) {
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        const r = i % 2 ? 0.3 : 0.76;
        c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath(); c.stroke();
    },
    sound(a) { a.tone({ type: 'sawtooth', from: 200, to: 1400, dur: 0.14, gain: 0.2 }); a.tone({ type: 'sawtooth', from: 1400, to: 300, dur: 0.2, delay: 0.14, gain: 0.2 }); },
    canSpawn: (game) => !game.wild,
    apply(game) { game.wild = true; }
  });
})(window.CP);
