/* Game objects. They hold state and their own motion; rules live in game.js. */
(function (CP) {
  const { clamp, damp, rand, TAU } = CP.util;

  /** Damped spring used for recoil, squash and pop animations. */
  class Spring {
    constructor(stiffness = 320, damping = 16, rest = 0) {
      this.k = stiffness; this.c = damping; this.rest = rest;
      this.x = rest; this.v = 0;
    }
    kick(v) { this.v += v; }
    reset() { this.x = this.rest; this.v = 0; }
    update(dt) {
      // Semi-implicit Euler in small steps stays stable at low frame rates.
      const n = Math.ceil(dt / 0.008) || 1;
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.v += (-this.k * (this.x - this.rest) - this.c * this.v) * h;
        this.x += this.v * h;
      }
      return this.x;
    }
  }

  class Paddle {
    /** player 0 sits at the bottom, player 1 at the top. */
    constructor(player) {
      this.player = player;
      this.ny = player === 0 ? -1 : 1; // direction the paddle faces
      this.color = CP.CONFIG.colors.players[player];
      this.x = CP.CONFIG.field.width / 2;
      this.y = 0;
      this.vx = 0;
      this.target = null;
      this.height = CP.CONFIG.paddle.height;
      this.baseWidth = CP.CONFIG.paddle.width;
      this.upgrades = { lives: 0, wider: 0, luck: 0 };
      this.sizeSpring = new Spring(260, 15, this.baseWidth);
      this.recoil = new Spring(420, 17, 0);
      this.flash = 0;
      this.shield = false;
      this.lives = 0;
      this.maxLives = 0;
    }

    get width() { return Math.max(30, this.sizeSpring.x); }

    place(fieldHeight) {
      const inset = CP.CONFIG.paddle.inset;
      this.y = this.player === 0 ? fieldHeight - inset : inset;
    }

    reset(lives) {
      this.x = CP.CONFIG.field.width / 2;
      this.vx = 0; this.target = null; this.flash = 0;
      this.shield = false; this.lives = lives;
      this.maxLives = lives;
      this.upgrades = { lives: 0, wider: 0, luck: 0 };
      this.baseWidth = CP.CONFIG.paddle.width;
      this.sizeSpring.rest = this.baseWidth;
      this.sizeSpring.reset(); this.recoil.reset();
    }

    applyUpgrade(type) {
      if (type === 'lives') {
        this.upgrades.lives++;
        this.lives++;
        this.maxLives = Math.max(this.maxLives || 0, this.lives);
      } else if (type === 'wider') {
        this.upgrades.wider++;
        this.baseWidth = CP.CONFIG.paddle.width * (1 + this.upgrades.wider * 0.2);
        this.sizeSpring.rest = this.baseWidth;
        this.sizeSpring.kick(120);
      } else if (type === 'luck') {
        this.upgrades.luck++;
      }
    }

    hit() {
      this.flash = 1;
      this.recoil.kick(340);
      this.sizeSpring.kick(260);
    }

    /** axis is -1, 0 or 1 from the keyboard. */
    update(dt, axis, scale) {
      const cfg = CP.CONFIG.paddle;
      const prev = this.x;
      this.sizeSpring.rest = this.baseWidth * scale;
      this.sizeSpring.update(dt);
      this.recoil.update(dt);
      this.flash = Math.max(0, this.flash - dt * 4);

      if (axis !== 0) {
        this.target = null;
        // Reversing direction is instant so the paddle never feels floaty.
        if (Math.sign(this.vx) === -axis) this.vx = 0;
        this.vx = clamp(this.vx + axis * cfg.keyAccel * dt, -cfg.keySpeed, cfg.keySpeed);
        this.x += this.vx * dt;
      } else if (this.target !== null) {
        const want = damp(this.x, this.target, cfg.touchRate, dt);
        const max = cfg.touchMaxSpeed * dt;
        this.x += clamp(want - this.x, -max, max);
        this.vx = dt > 0 ? (this.x - prev) / dt : 0;
        if (Math.abs(this.target - this.x) < 0.4) this.x = this.target;
      } else {
        this.vx = 0;
      }

      const half = this.width / 2;
      this.x = clamp(this.x, half, CP.CONFIG.field.width - half);
      if (this.target !== null) this.target = clamp(this.target, half, CP.CONFIG.field.width - half);
    }
  }

  let nextBallId = 1;

  class Ball {
    constructor(x, y) {
      this.id = nextBallId++;
      this.x = x; this.y = y;
      this.r = CP.CONFIG.ball.radius;
      this.dx = 0; this.dy = 1;       // unit direction
      this.gx = 0;                    // extra sideways velocity from gravity
      this.pulled = false;
      this.zig = null;
      this.ramp = null;               // {t, dur, from} ease-in after a split
      this.pace = 1;                  // per-ball speed trim that staggers multi-ball
      this.squash = new Spring(520, 18, 0);
      this.squashAngle = 0;
      this.wallCooldown = 0;
      this.rattle = 0;                // recent shape hits, to break out of traps
      this.phasing = 0;               // seconds during which shapes are ignored
      this.trail = [];
      this.tint = '#ffffff';
      this.vx = 0; this.vy = 0;       // last velocity, used for drawing
    }

    /** angle is measured from vertical; vertical is +1 (down) or -1 (up). */
    setAngle(angle, vertical) {
      this.dx = Math.sin(angle);
      this.dy = Math.cos(angle) * vertical;
      this.enforceSteepness();
    }

    enforceSteepness() {
      const min = CP.CONFIG.ball.minVertical;
      const len = Math.hypot(this.dx, this.dy) || 1;
      this.dx /= len; this.dy /= len;
      if (Math.abs(this.dy) < min) {
        this.dy = (this.dy < 0 ? -1 : 1) * min;
        this.dx = (this.dx < 0 ? -1 : 1) * Math.sqrt(1 - min * min);
      }
    }

    impact(angle, strength = 1) {
      this.squashAngle = angle;
      this.squash.x = 0.42 * strength;
      this.squash.v = 0;
    }

    /** Sideways velocity added by the zigzag modifier. */
    zigVelocity() {
      const z = this.zig;
      if (!z) return 0;
      const envelope = clamp(Math.min(z.t / 0.15, (z.dur - z.t) / 0.5), 0, 1);
      return z.sign * z.amp * Math.cos(z.t * z.freq) * envelope;
    }

    speedRamp() {
      if (!this.ramp) return 1;
      const k = clamp(this.ramp.t / this.ramp.dur, 0, 1);
      return this.ramp.from + (1 - this.ramp.from) * k * k;
    }

    tick(dt) {
      if (this.zig && (this.zig.t += dt) >= this.zig.dur) this.zig = null;
      if (this.ramp && (this.ramp.t += dt) >= this.ramp.dur) this.ramp = null;
      if (!this.pulled) this.gx *= Math.exp(-2.2 * dt);
      this.pulled = false;
      this.wallCooldown = Math.max(0, this.wallCooldown - dt);
      this.rattle = Math.max(0, this.rattle - 2 * dt);
      this.phasing = Math.max(0, this.phasing - dt);
      this.squash.update(dt);
      this.recordTrail(dt);
    }

    recordTrail(dt) {
      for (const p of this.trail) p.age += dt;
      this.trail.push({ x: this.x, y: this.y, age: 0 });
      while (this.trail.length > 40 || (this.trail.length && this.trail[0].age > 0.2)) this.trail.shift();
    }
  }

  class Bubble {
    constructor(def, side = 0, x = 300, y = 500, vx = 55) {
      this.def = def;
      this.side = side; // 0 = Player 1 half (bottom), 1 = Player 2 half (top)
      this.baseY = y;
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.r = CP.CONFIG.bubble.radius;
      this.age = 0;
      this.phase = rand(TAU);
    }
    get armed() { return this.age >= CP.CONFIG.bubble.armTime; }
    get expired() { return this.age >= CP.CONFIG.bubble.lifetime; }
    update(dt) {
      this.age += dt;
      this.x += this.vx * dt;
      const margin = this.r + 26;
      if (this.x <= margin && this.vx < 0) {
        this.vx = Math.abs(this.vx);
      } else if (this.x >= CP.CONFIG.field.width - margin && this.vx > 0) {
        this.vx = -Math.abs(this.vx);
      }
      this.y = this.baseY + Math.sin(this.age * 1.2 + this.phase) * 6;
    }
  }

  /** A decoy that looks like a ball but never touches paddles or bubbles. */
  class Ghost {
    constructor(ball, speed) {
      this.x = ball.x; this.y = ball.y; this.r = ball.r;
      const mirrored = Math.abs(ball.dx) > 0.25 ? -ball.dx : (ball.dx >= 0 ? -0.6 : 0.6);
      const vertical = Math.max(0.55, Math.abs(ball.dy)) * Math.sign(ball.dy || 1);
      const len = Math.hypot(mirrored, vertical);
      this.vx = (mirrored / len) * speed * 0.96;
      this.vy = (vertical / len) * speed * 0.96;
      this.t = 0; this.dur = 5;
      this.trail = [];
    }
    get done() { return this.t >= this.dur; }
    update(dt, height, obstacles = []) {
      this.t += dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
      // Bounces off shapes like a real ball, so it stays convincing.
      for (const o of obstacles) {
        const hit = o.contact(this.x, this.y, this.r);
        if (!hit) continue;
        this.x += hit.nx * hit.depth; this.y += hit.ny * hit.depth;
        const dot = this.vx * hit.nx + this.vy * hit.ny;
        if (dot < 0) { this.vx -= 2 * dot * hit.nx; this.vy -= 2 * dot * hit.ny; }
      }
      const W = CP.CONFIG.field.width;
      if (this.x < this.r) { this.x = this.r; this.vx = Math.abs(this.vx); }
      if (this.x > W - this.r) { this.x = W - this.r; this.vx = -Math.abs(this.vx); }
      const edge = CP.CONFIG.paddle.inset + 22;
      if (this.y < edge) { this.y = edge; this.vy = Math.abs(this.vy); }
      if (this.y > height - edge) { this.y = height - edge; this.vy = -Math.abs(this.vy); }
      for (const p of this.trail) p.age += dt;
      this.trail.push({ x: this.x, y: this.y, age: 0 });
      while (this.trail.length > 30 || (this.trail.length && this.trail[0].age > 0.16)) this.trail.shift();
    }
  }

  Object.assign(CP, { Spring, Paddle, Ball, Bubble, Ghost });
})(window.CP);
