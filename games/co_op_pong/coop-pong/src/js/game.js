/*
 * Rules and state. Knows nothing about drawing, sound or the DOM; it announces
 * what happened through `events` and the other modules react.
 *
 * States: menu -> serve -> play -> dying -> over
 */
(function (CP) {
  const { clamp, rand, damp, sign, weightedPick, Emitter } = CP.util;

  class Game {
    constructor(settings) {
      this.settings = settings;
      this.events = new Emitter();
      this.height = CP.CONFIG.field.minHeight;
      this.paddles = [new CP.Paddle(0), new CP.Paddle(1)];
      this.state = 'menu';
      this.paused = false;
      this.reset();
    }

    reset() {
      const lives = this.settings.get('lives');
      this.startLives = lives;
      this.paddles.forEach((p) => { p.reset(lives); p.place(this.height); });
      this.score = 0;
      this.bestAtStart = this.settings.getBest(lives);
      this.balls = [];
      this.bubbles = [];
      this.obstacles = [];
      this.obstacleTimer = CP.CONFIG.obstacle.firstDelay;
      // The two lanes drift in opposite directions; which way varies per game.
      this.laneDirection = sign();
      this.ghosts = [];
      this.effects = [];
      this.wild = false;
      this.speedMul = 1;
      this.bubbleTimer = CP.CONFIG.bubble.firstDelay;
      this.lastModifier = null;
      this.timer = 0;
      this.serveDuration = CP.CONFIG.serve.first;
      this.loser = null;
    }

    start() {
      this.reset();
      this.paused = false;
      this.events.emit('start', {});
      this.serve(Math.random() < 0.5 ? 0 : 1, CP.CONFIG.serve.first);
    }

    toMenu() {
      this.reset();
      this.paused = false;
      this.setState('menu');
    }

    setState(state) {
      this.state = state;
      this.events.emit('state', { state });
    }

    setHeight(height) {
      if (Math.abs(height - this.height) < 0.5) return;
      const k = height / this.height;
      this.height = height;
      this.paddles.forEach((p) => p.place(height));
      for (const o of [...this.balls, ...this.ghosts]) { o.y *= k; o.trail.length = 0; }
      for (const b of [...this.bubbles, ...this.obstacles]) { b.baseY *= k; b.y *= k; }
    }

    /* ---------- speed and timed effects ---------- */

    /** Ball speed in units per second, including field size and active effects. */
    ballSpeed() {
      const c = CP.CONFIG.ball;
      const base = c.startSpeed + (c.maxSpeed - c.startSpeed) * (1 - Math.exp(-this.score / c.speedCurve));
      // Taller fields get proportionally faster balls so rally timing matches on every screen.
      const sizeFactor = (this.height - 128) / (CP.CONFIG.field.minHeight - 128);
      return base * sizeFactor * this.speedMul;
    }

    targetSpeedMul() {
      return this.effects.reduce((m, e) => m * (e.def.speedScale || 1), 1);
    }

    paddleScale() {
      return this.effects.reduce((m, e) => m * (e.def.paddleScale || 1), 1);
    }

    addEffect(def) {
      const cancels = def.cancels || [];
      this.effects = this.effects.filter((e) => e.def.id !== def.id && !cancels.includes(e.def.id));
      const effect = { def, t: 0, duration: def.duration, label: def.name };
      if (def.start) def.start(this, effect);
      this.effects.push(effect);
      return effect;
    }

    activate(def, ball, bubble) {
      this.lastModifier = def.id;
      // Announce first, so listeners see the bubble's position before it changes the ball.
      this.events.emit('modifier', { def, ball, x: bubble ? bubble.x : ball.x, y: bubble ? bubble.y : ball.y });
      if (def.duration) this.addEffect(def);
      if (def.apply) def.apply(this, ball);
    }

    splitBall(source) {
      if (this.balls.length >= CP.CONFIG.ball.maxBalls) return null;
      const twin = new CP.Ball(source.x, source.y);
      // One half heads to each player, which keeps the split fair.
      const vertical = source.dy >= 0 ? -1 : 1;
      const side = source.dx >= 0 ? -1 : 1;
      twin.setAngle(side * rand(0.35, 0.75), vertical);
      twin.ramp = { t: 0, dur: 1.2, from: 0.5 };
      twin.tint = source.tint;
      twin.impact(0, 1);
      source.impact(Math.PI / 2, 1);
      this.balls.push(twin);
      return twin;
    }

    /**
     * With several balls in play, trims a bouncing ball's pace so two of them do
     * not reach the same paddle together, which no player could save.
     */
    stagger(ball, target) {
      ball.pace = 1;
      if (this.balls.length < 2) return;
      const gap = CP.CONFIG.ball.arrivalGap;
      const speed = this.ballSpeed();
      const inset = CP.CONFIG.paddle.inset + CP.CONFIG.paddle.height / 2 + ball.r;
      const run = this.height - inset * 2;
      const line = target.y + target.ny * (inset - CP.CONFIG.paddle.inset);

      // When each other ball will next reach the paddle this one is heading for.
      const others = this.balls.filter((b) => b !== ball).map((b) => {
        const v = Math.max(1, Math.abs(b.dy) * speed * b.pace);
        const inbound = b.dy * target.ny < 0;
        const distance = Math.abs(b.y - line);
        return (inbound ? distance : 2 * run - distance) / v;
      });
      const natural = Math.abs(ball.y - line) / (Math.abs(ball.dy) * speed);

      // Try paces nearest normal first; keep the first that leaves enough room,
      // or failing that, the one that leaves the most.
      let best = 1, room = -1;
      for (let i = 0; i <= 16; i++) {
        for (const pace of i ? [1 - i * 0.025, 1 + i * 0.025] : [1]) {
          if (pace < 0.6) continue;
          const spare = Math.min(...others.map((o) => Math.abs(o - natural / pace)));
          if (spare >= gap) { ball.pace = pace; return; }
          if (spare > room) { room = spare; best = pace; }
        }
      }
      ball.pace = best;
    }

    spawnGhost(ball) {
      this.ghosts.push(new CP.Ghost(ball, this.ballSpeed()));
      if (this.ghosts.length > 3) this.ghosts.shift();
    }

    /* ---------- bubbles ---------- */

    bubbleCap() {
      let cap = 1;
      for (const [score, n] of CP.CONFIG.bubble.caps) if (this.score >= score) cap = n;
      return cap;
    }

    spawnBubble(forcedId) {
      const cfg = CP.CONFIG.bubble;
      const W = CP.CONFIG.field.width;
      const active = this.bubbles.map((b) => b.def.id);
      let pool = CP.Modifiers.list.filter((d) =>
        !active.includes(d.id) && d.id !== this.lastModifier && (!d.canSpawn || d.canSpawn(this)));
      if (forcedId) pool = [CP.Modifiers.byId[forcedId]];
      if (!pool.length) return null;
      const def = weightedPick(pool);

      const margin = cfg.radius + 16;
      const top = this.height * cfg.band[0] + cfg.radius;
      const bottom = this.height * cfg.band[1] - cfg.radius;
      for (let attempt = 0; attempt < 30; attempt++) {
        const x = rand(margin, W - margin);
        const y = rand(top, bottom);
        // Never appear on top of a ball, another bubble or a shape.
        const clear = this.balls.every((b) => Math.hypot(b.x - x, b.y - y) > 150) &&
          this.bubbles.every((b) => Math.hypot(b.x - x, b.y - y) > 120) &&
          this.obstacles.every((o) => Math.hypot(o.x - x, o.y - y) > o.shape.reach + cfg.radius);
        if (clear) {
          const bubble = new CP.Bubble(def, x, y);
          this.bubbles.push(bubble);
          this.events.emit('bubbleSpawn', { bubble });
          return bubble;
        }
      }
      return null;
    }

    /** Tops the field back up to the minimum straight away. */
    fillBubbles() {
      while (this.bubbles.length < CP.CONFIG.bubble.min) {
        if (!this.spawnBubble()) break;
      }
    }

    updateBubbles(dt) {
      for (const b of this.bubbles) b.update(dt);
      const gone = this.bubbles.filter((b) => b.expired);
      if (gone.length) {
        this.bubbles = this.bubbles.filter((b) => !b.expired);
        gone.forEach((bubble) => this.events.emit('bubbleExpire', { bubble }));
      }
      this.fillBubbles();
      if (this.bubbles.length < this.bubbleCap()) {
        this.bubbleTimer -= dt;
        if (this.bubbleTimer <= 0) {
          const spawned = this.spawnBubble();
          const [a, b] = CP.CONFIG.bubble.delay;
          this.bubbleTimer = spawned ? rand(a, b) : 0.3;
        }
      }
    }

    /* ---------- drifting shapes ---------- */

    obstacleCap() {
      let cap = 0;
      for (const [score, n] of CP.CONFIG.obstacle.caps) if (this.score >= score) cap = n;
      return Math.min(cap, CP.CONFIG.obstacle.lanes.length);
    }

    spawnObstacle() {
      const cfg = CP.CONFIG.obstacle;
      const free = cfg.lanes.map((_, i) => i).filter((i) => !this.obstacles.some((o) => o.lane === i));
      if (!free.length) return null;
      const lane = free[Math.floor(rand(free.length))];
      const inUse = this.obstacles.map((o) => o.shape);
      const pool = CP.SHAPES.filter((s) => !inUse.includes(s));
      const shape = pool[Math.floor(rand(pool.length))];
      const direction = lane % 2 ? -this.laneDirection : this.laneDirection;
      const x = direction > 0 ? -shape.reach : CP.CONFIG.field.width + shape.reach;
      const obstacle = new CP.Obstacle(shape, lane, x, this.height * cfg.lanes[lane], direction * rand(...cfg.speed));
      this.obstacles.push(obstacle);
      return obstacle;
    }

    updateObstacles(dt) {
      for (const o of this.obstacles) o.update(dt);
      this.obstacles = this.obstacles.filter((o) => !o.gone);
      if (this.obstacles.length < this.obstacleCap()) {
        this.obstacleTimer -= dt;
        if (this.obstacleTimer <= 0) {
          this.spawnObstacle();
          this.obstacleTimer = rand(...CP.CONFIG.obstacle.delay);
        }
      }
    }

    /* ---------- rally ---------- */

    serve(toward, delay) {
      const ball = new CP.Ball(CP.CONFIG.field.width / 2, this.height / 2);
      ball.setAngle(sign() * rand(0.18, 0.5), toward === 0 ? 1 : -1);
      this.balls = [ball];
      // Keep the serve spot clear.
      this.bubbles = this.bubbles.filter((b) => Math.hypot(b.x - ball.x, b.y - ball.y) > 150);
      this.fillBubbles();
      this.timer = delay;
      this.serveDuration = delay;
      this.setState('serve');
      this.events.emit('serve', { toward });
    }

    paddleHit(paddle, ball, wasWild) {
      paddle.hit();
      ball.rattle = 0;
      this.stagger(ball, this.paddles[1 - paddle.player]);
      this.score++;
      this.settings.setBest(this.startLives, this.score);
      const data = { paddle, ball, score: this.score, x: ball.x, y: paddle.y + paddle.ny * paddle.height / 2, wild: wasWild };
      this.events.emit('bounce', data);
      if (this.score % CP.CONFIG.milestoneEvery === 0) this.events.emit('milestone', { score: this.score });
    }

    miss(ball, paddle) {
      const x = clamp(ball.x, 0, CP.CONFIG.field.width);
      const y = paddle.player === 0 ? this.height : 0;
      this.balls = this.balls.filter((b) => b !== ball);

      if (paddle.lives > 0) {
        paddle.lives--;
        this.events.emit('lifeLost', { paddle, x, y, lives: paddle.lives });
        if (!this.balls.length) {
          // Clean slate, served away from the player who just missed.
          this.effects = [];
          this.ghosts = [];
          this.wild = false;
          this.serve(1 - paddle.player, CP.CONFIG.serve.again);
        }
        return;
      }

      this.loser = paddle.player;
      this.settings.setBest(this.startLives, this.score);
      this.timer = 1.25;
      this.setState('dying');
      this.events.emit('gameOver', {
        paddle, x, y,
        score: this.score,
        best: this.settings.getBest(this.startLives),
        isBest: this.score > this.bestAtStart
      });
    }

    /**
     * dt is gameplay time (slowed during slow-motion moments); realDt keeps
     * paddles fully responsive. axes holds the keyboard direction per player.
     */
    update(dt, realDt, axes) {
      if (this.paused) return;
      const scale = this.paddleScale();
      this.paddles.forEach((p, i) => p.update(realDt, axes ? axes[i] : 0, scale));

      if (this.state === 'serve') {
        const ball = this.balls[0];
        ball.squash.update(dt);
        this.updateBubbles(dt);
        this.updateObstacles(dt);
        this.timer -= realDt;
        if (this.timer <= 0) {
          this.setState('play');
          this.events.emit('launch', { ball });
        }
      } else if (this.state === 'play') {
        this.updatePlay(dt);
      } else if (this.state === 'dying') {
        for (const o of [...this.bubbles, ...this.obstacles]) o.update(dt);
        this.timer -= realDt;
        if (this.timer <= 0) this.setState('over');
      }
    }

    updatePlay(dt) {
      for (const e of this.effects) {
        e.t += dt;
        if (e.def.update) e.def.update(this, e, dt);
      }
      const ended = this.effects.filter((e) => e.t >= e.duration);
      if (ended.length) {
        this.effects = this.effects.filter((e) => e.t < e.duration);
        ended.forEach((effect) => this.events.emit('effectEnd', { effect }));
      }
      this.speedMul = damp(this.speedMul, this.targetSpeedMul(), 7, dt);

      this.updateBubbles(dt);
      this.updateObstacles(dt);

      const missed = [];
      // Copy: a split adds balls mid-loop, and those start moving next frame.
      for (const ball of this.balls.slice()) {
        const side = CP.physics.stepBall(this, ball, dt);
        if (side) missed.push([ball, side]);
        else ball.tick(dt);
      }
      for (const [ball, paddle] of missed) {
        if (this.state !== 'play') break;
        this.miss(ball, paddle);
      }

      for (const g of this.ghosts) g.update(dt, this.height, this.obstacles);
      this.ghosts = this.ghosts.filter((g) => !g.done);
      if (this.state === 'play') this.fillBubbles();
    }
  }

  CP.Game = Game;
})(window.CP);
