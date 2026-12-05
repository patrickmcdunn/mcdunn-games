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
      this.mode = 'coop';
      this.reset();
    }

    reset() {
      const versus = this.mode === 'versus';
      const lives = versus ? 0 : this.settings.get('lives');
      this.startLives = lives;
      this.round = 1;
      this.roundHits = 0;
      this.hitsPerRound = this.settings.get('roundLength') || (CP.CONFIG.round && CP.CONFIG.round.defaultHits) || 15;
      this.pendingUpgrades = [null, null];
      this.paddles.forEach((p) => { p.reset(lives); p.place(this.height); });
      this.score = 0;
      this.scores = [0, 0];
      this.games = [0, 0];
      this.gameNumber = 1;
      this.pointsToWin = CP.CONFIG.versus.pointsToWin;
      this.gamesToWin = CP.CONFIG.versus.gamesToWin;
      this.roundWinner = null;
      this.winner = null;
      this.rallyHits = 0;
      this.bestAtStart = this.settings.getBest(lives);
      this.balls = [];
      this.bubbles = [];
      this.sideCooldown = [CP.CONFIG.bubble.firstDelay, CP.CONFIG.bubble.firstDelay + 1.4];
      this.setupTopography(1);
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

    setupTopography(round) {
      if (this.mode === 'versus') {
        this.obstacles = CP.getVersusTopography
          ? CP.getVersusTopography(CP.CONFIG.field.width, this.height)
          : [];
      } else if (!CP.getRoundTopography) {
        this.obstacles = [];
      } else {
        this.obstacles = CP.getRoundTopography(round, CP.CONFIG.field.width, this.height);
      }
    }

    /** Wipe the current rally's temporary state so a new point or game starts clean. */
    clearRally() {
      this.balls = [];
      this.effects = [];
      this.ghosts = [];
      this.wild = false;
      this.speedMul = 1;
    }

    /** Start the next game in a versus match with a fresh random shape layout. */
    nextVersusGame() {
      const loser = 1 - this.roundWinner;
      this.gameNumber++;
      this.scores = [0, 0];
      this.roundWinner = null;
      this.rallyHits = 0;
      this.clearRally();
      this.bubbles = [];
      this.sideCooldown = [CP.CONFIG.bubble.firstDelay, CP.CONFIG.bubble.firstDelay + 1.4];
      this.setupTopography(this.gameNumber);
      this.events.emit('versusGame', { game: this.gameNumber, games: this.games.slice() });
      this.serve(loser, CP.CONFIG.serve.first);
    }

    start(mode) {
      if (mode) this.mode = mode;
      this.reset();
      this.paused = false;
      this.events.emit('start', { mode: this.mode });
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
      if (this.mode === 'versus') {
        const cfg = CP.CONFIG.versus;
        const base = Math.min(cfg.maxSpeed, cfg.startSpeed + (this.rallyHits || 0) * cfg.speedPerHit);
        const sizeFactor = (this.height - 128) / (CP.CONFIG.field.minHeight - 128);
        return base * sizeFactor;
      }
      const cfg = CP.CONFIG.round || { hitsPerRound: 30, baseStartSpeed: 500, speedPerRound: 35, intraRoundRamp: 260, maxSpeed: 1200 };
      const progress = clamp(this.roundHits / this.hitsPerRound, 0, 1);
      // Base difficulty ticks up a bit each round, then ramps up throughout the round of 30 hits
      const roundStart = Math.min(cfg.maxSpeed - 220, cfg.baseStartSpeed + (this.round - 1) * cfg.speedPerRound);
      const roundPeak = Math.min(cfg.maxSpeed, roundStart + cfg.intraRoundRamp + (this.round - 1) * 10);
      const base = roundStart + (roundPeak - roundStart) * Math.pow(progress, 0.85);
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
      if (bubble && bubble.side !== undefined && this.sideCooldown) {
        this.sideCooldown[bubble.side] = CP.CONFIG.bubble.hitPause;
      }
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

    /* ---------- bubbles (1 per side, slow drifting, paced) ---------- */

    bubbleCap() {
      return 2;
    }

    spawnBubbleForSide(side, forcedId) {
      if (this.bubbles.some((b) => b.side === side)) return null;

      const cfg = CP.CONFIG.bubble;
      const W = CP.CONFIG.field.width;
      const active = this.bubbles.map((b) => b.def.id);
      let pool = CP.Modifiers.list.filter((d) =>
        !active.includes(d.id) && d.id !== this.lastModifier && (!d.canSpawn || d.canSpawn(this)));
      if (forcedId) pool = [CP.Modifiers.byId[forcedId]];
      if (!pool.length) return null;

      // Better luck scaling: increases positive modifiers and decreases negative ones
      const teamLuck = (this.paddles[0].upgrades ? this.paddles[0].upgrades.luck : 0) +
                       (this.paddles[1].upgrades ? this.paddles[1].upgrades.luck : 0);
      let candidatePool = pool;
      if (teamLuck > 0 && !forcedId) {
        candidatePool = pool.map((def) => {
          let w = def.weight || 1;
          if (def.type === 'positive') {
            w *= (1 + teamLuck * 0.75);
          } else if (def.type === 'negative') {
            w /= (1 + teamLuck * 0.4);
          }
          return Object.assign({}, def, { weight: w });
        });
      }
      const def = weightedPick(candidatePool);

      // Side 0 = Player 1 half (bottom, ~0.65 of field height)
      // Side 1 = Player 2 half (top, ~0.35 of field height)
      const targetY = side === 1 ? this.height * 0.35 : this.height * 0.65;
      const startLeft = Math.random() < 0.5;
      const margin = cfg.radius + 32;
      const x = startLeft ? margin : W - margin;
      const speed = rand(...cfg.driftSpeed);
      const vx = (startLeft ? 1 : -1) * speed;

      const bubble = new CP.Bubble(def, side, x, targetY, vx);
      this.bubbles.push(bubble);
      this.events.emit('bubbleSpawn', { bubble });
      return bubble;
    }

    spawnBubble(forcedId) {
      for (const side of [0, 1]) {
        if (!this.bubbles.some((b) => b.side === side)) {
          return this.spawnBubbleForSide(side, forcedId);
        }
      }
      return null;
    }

    fillBubbles() {
      if (!this.sideCooldown) this.sideCooldown = [0, 0];
      for (const side of [0, 1]) {
        if (!this.bubbles.some((b) => b.side === side) && this.sideCooldown[side] <= 0) {
          this.spawnBubbleForSide(side);
        }
      }
    }

    updateBubbles(dt) {
      if (!this.sideCooldown) this.sideCooldown = [0, 0];
      for (const b of this.bubbles) b.update(dt);
      const gone = this.bubbles.filter((b) => b.expired);
      if (gone.length) {
        this.bubbles = this.bubbles.filter((b) => !b.expired);
        gone.forEach((bubble) => {
          this.events.emit('bubbleExpire', { bubble });
          if (bubble.side !== undefined) {
            this.sideCooldown[bubble.side] = rand(3.5, 5.0);
          }
        });
      }

      // Check each player's side: at most 1 bubble per side, respecting the pause after a hit
      for (const side of [0, 1]) {
        const hasBubble = this.bubbles.some((b) => b.side === side);
        if (!hasBubble) {
          this.sideCooldown[side] -= dt;
          if (this.sideCooldown[side] <= 0) {
            const spawned = this.spawnBubbleForSide(side);
            if (!spawned) {
              this.sideCooldown[side] = 1.0;
            }
          }
        }
      }
    }

    /* ---------- topography shapes ---------- */

    updateObstacles(dt) {
      for (const o of this.obstacles) o.update(dt);
    }

    /* ---------- rally ---------- */

    serve(toward, delay) {
      const ball = new CP.Ball(CP.CONFIG.field.width / 2, this.height / 2);
      ball.setAngle(sign() * rand(0.18, 0.5), toward === 0 ? 1 : -1);
      this.balls = [ball];
      this.rallyHits = 0;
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

      if (this.mode === 'versus') {
        this.rallyHits++;
        this.events.emit('bounce', {
          paddle, ball, score: this.rallyHits, roundHits: 0, round: 1,
          x: ball.x, y: paddle.y + paddle.ny * paddle.height / 2, wild: false, versus: true
        });
        return;
      }

      this.score++;
      this.roundHits++;
      this.settings.setBest(this.startLives, this.score);
      const data = { paddle, ball, score: this.score, roundHits: this.roundHits, round: this.round, x: ball.x, y: paddle.y + paddle.ny * paddle.height / 2, wild: wasWild };
      this.events.emit('bounce', data);
      if (this.score % CP.CONFIG.milestoneEvery === 0) this.events.emit('milestone', { score: this.score });

      if (this.roundHits >= this.hitsPerRound) {
        this.completeRound();
      }
    }

    completeRound() {
      if (this.mode === 'versus') return;
      this.pendingUpgrades = [null, null];
      this.balls = [];
      this.ghosts = [];
      this.effects = [];
      this.wild = false;
      this.speedMul = 1;
      this.setState('upgrade');
      this.events.emit('roundComplete', { round: this.round, score: this.score });
    }

    /** Extra Life is held back until the team clears round 2. */
    extraLifeUnlocked() {
      const unlockRound = (CP.CONFIG.round && CP.CONFIG.round.extraLifeUnlockRound) || 2;
      return this.round >= unlockRound;
    }

    chooseUpgrade(player, upgradeType) {
      if (this.mode === 'versus' || this.state !== 'upgrade') return false;
      if (this.pendingUpgrades[player]) return false;
      if (upgradeType === 'lives' && !this.extraLifeUnlocked()) return false;
      this.pendingUpgrades[player] = upgradeType;
      this.paddles[player].applyUpgrade(upgradeType);
      this.events.emit('upgradeChosen', { player, upgrade: upgradeType });

      if (this.pendingUpgrades[0] && this.pendingUpgrades[1]) {
        this.events.emit('allUpgradesChosen', {
          upgrades: this.pendingUpgrades.slice(),
          nextRound: this.round + 1
        });
        setTimeout(() => {
          if (this.state !== 'upgrade') return;
          this.nextRound();
        }, 900);
      }
      return true;
    }

    nextRound() {
      if (this.mode === 'versus') return;
      this.round++;
      this.roundHits = 0;
      this.pendingUpgrades = [null, null];
      this.setupTopography(this.round);
      this.bubbles = [];
      this.fillBubbles();
      this.serve(Math.random() < 0.5 ? 0 : 1, CP.CONFIG.serve.first);
    }

    miss(ball, paddle) {
      const x = clamp(ball.x, 0, CP.CONFIG.field.width);
      const y = paddle.player === 0 ? this.height : 0;
      this.balls = this.balls.filter((b) => b !== ball);

      if (this.mode === 'versus') {
        const scorer = 1 - paddle.player;
        const conceder = paddle.player;
        this.scores[scorer]++;
        const scores = this.scores.slice();
        this.events.emit('point', { scorer, conceder, paddle, x, y, scores });

        if (this.scores[scorer] >= this.pointsToWin) {
          this.roundWinner = scorer;
          this.games[scorer]++;
          const games = this.games.slice();
          const matchOver = this.games[scorer] >= this.gamesToWin;
          if (matchOver) this.winner = scorer;
          this.clearRally();
          this.timer = 1.25;
          this.setState('dying');
          const data = { winner: scorer, loser: conceder, paddle, x, y, scores, games, matchOver };
          this.events.emit(matchOver ? 'versusWin' : 'versusGameWin', data);
        } else {
          this.clearRally();
          // Serve toward the player who just conceded the point.
          this.serve(conceder, CP.CONFIG.serve.again);
        }
        return;
      }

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
      } else if (this.state === 'upgrade') {
        for (const o of [...this.bubbles, ...this.obstacles]) o.update(dt);
      } else if (this.state === 'dying') {
        for (const o of [...this.bubbles, ...this.obstacles]) o.update(dt);
        this.timer -= realDt;
        if (this.timer <= 0) {
          if (this.mode === 'versus' && this.winner === null) this.nextVersusGame();
          else this.setState('over');
        }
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
