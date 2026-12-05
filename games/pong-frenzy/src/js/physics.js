/*
 * Ball movement and collisions. Each frame is cut into sub-steps no longer than
 * half a ball radius, so fast balls cannot tunnel through paddles or bubbles.
 */
(function (CP) {
  const { clamp, rand } = CP.util;

  function velocity(ball, speed) {
    const s = speed * ball.pace * ball.speedRamp();
    return { x: ball.dx * s + ball.gx + ball.zigVelocity(), y: ball.dy * s };
  }

  function collideWalls(game, ball, v) {
    const W = CP.CONFIG.field.width;
    let side = 0;
    if (ball.x < ball.r) side = -1;
    else if (ball.x > W - ball.r) side = 1;
    if (!side) return;

    const limit = side < 0 ? ball.r : W - ball.r;
    ball.x = clamp(2 * limit - ball.x, ball.r, W - ball.r);
    // Flip every sideways component that still points into the wall.
    if (ball.dx * side > 0) ball.dx = -ball.dx;
    if (ball.gx * side > 0) ball.gx *= -0.6;
    if (ball.zig && ball.zigVelocity() * side > 0) ball.zig.sign *= -1;

    if (ball.wallCooldown <= 0) {
      ball.wallCooldown = 0.09;
      ball.impact(0, clamp(Math.abs(v.x) / 700, 0.35, 1));
      game.events.emit('wall', { x: side < 0 ? 0 : W, y: ball.y, side, speed: Math.hypot(v.x, v.y), ball });
    }
  }

  /** A shape can pin the ball to a wall; slide it out above or below instead. */
  function escapePin(ball, obstacle) {
    const W = CP.CONFIG.field.width;
    ball.x = clamp(ball.x, ball.r, W - ball.r);
    const away = ball.y >= obstacle.y ? 1 : -1;
    for (let i = 0; i < 80 && obstacle.contact(ball.x, ball.y, ball.r); i++) ball.y += away * 3;
    ball.dy = Math.abs(ball.dy) * away;
  }

  function collideObstacles(game, ball, v) {
    if (ball.phasing > 0) return;
    const W = CP.CONFIG.field.width;
    for (const o of game.obstacles) {
      const hit = o.contact(ball.x, ball.y, ball.r);
      if (!hit) continue;
      const { nx, ny } = hit;
      ball.x += nx * (hit.depth + 0.5);
      ball.y += ny * (hit.depth + 0.5);
      const pinned = ball.x < ball.r || ball.x > W - ball.r;

      // Only turn the ball if the two are actually closing on each other.
      if ((v.x - o.vx) * nx + v.y * ny < 0) {
        const dot = ball.dx * nx + ball.dy * ny;
        if (dot < 0) { ball.dx -= 2 * dot * nx; ball.dy -= 2 * dot * ny; }
        if (ball.gx * nx < 0) ball.gx *= -0.6;
        if (ball.zig && ball.zigVelocity() * nx < 0) ball.zig.sign *= -1;
        ball.enforceSteepness();
        // Steepening can aim back into a sloped face; leave on the open side.
        if (ball.dx * nx + ball.dy * ny < 0 && Math.abs(ny) > 0.2) ball.dy = Math.abs(ball.dy) * Math.sign(ny);
      }
      if (pinned) escapePin(ball, o);

      if (o.cooldown <= 0) {
        o.hit();
        ball.impact(Math.atan2(ny, nx), 0.9);
        if (++ball.rattle > 6) { ball.phasing = 0.7; ball.rattle = 0; }
        game.stagger(ball, game.paddles[ball.dy > 0 ? 0 : 1]);
        game.events.emit('obstacleHit', {
          obstacle: o, ball, nx, ny, x: ball.x - nx * ball.r, y: ball.y - ny * ball.r
        });
      }
    }
  }

  function collidePaddle(game, ball, paddle) {
    const ny = paddle.ny;
    if (ball.dy * ny >= 0) return false; // moving away

    const halfW = paddle.width / 2;
    const halfH = paddle.height / 2;
    // The ball must not already be well behind the paddle.
    if ((ball.y - paddle.y) * ny < -halfH * 0.6) return false;

    const cx = clamp(ball.x, paddle.x - halfW, paddle.x + halfW);
    const cy = clamp(ball.y, paddle.y - halfH, paddle.y + halfH);
    const reach = ball.r + 2.5; // a little forgiveness on the corners
    if ((ball.x - cx) ** 2 + (ball.y - cy) ** 2 > reach * reach) return false;

    ball.y = paddle.y + ny * (halfH + ball.r);
    const max = CP.CONFIG.ball.maxBounceAngle;
    let angle;
    const wild = game.wild;
    if (wild) {
      angle = rand(-max * 1.05, max * 1.05);
      game.wild = false;
    } else {
      // Where the ball lands sets the angle; paddle motion adds a little spin.
      const offset = clamp((ball.x - paddle.x) / (halfW + ball.r), -1, 1);
      const spin = clamp(paddle.vx / 2400, -0.22, 0.22);
      angle = clamp(offset * max + spin + rand(-0.035, 0.035), -max, max);
    }
    ball.setAngle(angle, ny);
    ball.gx *= 0.25;
    ball.ramp = null;
    ball.tint = paddle.color;
    ball.impact(Math.PI / 2, 1);
    game.paddleHit(paddle, ball, wild);
    return true;
  }

  function collideShield(game, ball, paddle) {
    if (!paddle.shield || ball.dy * paddle.ny >= 0) return;
    const inset = CP.CONFIG.shieldInset;
    const line = paddle.player === 0 ? game.height - inset : inset;
    // Positive once the ball touches the shield line.
    if ((ball.y + paddle.ny * -ball.r - line) * paddle.ny > 0) return;
    ball.y = line + paddle.ny * ball.r;
    ball.dy = Math.abs(ball.dy) * paddle.ny;
    ball.gx *= 0.25;
    ball.impact(Math.PI / 2, 1);
    paddle.shield = false;
    game.events.emit('shieldSave', { paddle, x: ball.x, y: line });
  }

  function collideBubbles(game, ball) {
    for (let i = game.bubbles.length - 1; i >= 0; i--) {
      const b = game.bubbles[i];
      if (!b || !b.armed) continue;
      const reach = ball.r + b.r;
      if ((ball.x - b.x) ** 2 + (ball.y - b.y) ** 2 <= reach * reach) {
        game.bubbles.splice(i, 1);
        game.activate(b.def, ball, b);
      }
    }
  }

  /** Returns the paddle whose side the ball has left the field through, or null. */
  function stepBall(game, ball, dt) {
    const speed = game.ballSpeed();
    const first = velocity(ball, speed);
    const distance = Math.hypot(first.x, first.y) * dt;
    const steps = clamp(Math.ceil(distance / (ball.r * 0.45)), 1, 60);
    const h = dt / steps;

    for (let i = 0; i < steps; i++) {
      // Recomputed every step because a collision can change direction.
      const v = velocity(ball, speed);
      ball.vx = v.x; ball.vy = v.y;
      ball.x += v.x * h;
      ball.y += v.y * h;

      collideWalls(game, ball, v);
      collideObstacles(game, ball, v);
      for (const paddle of game.paddles) {
        if (!collidePaddle(game, ball, paddle)) collideShield(game, ball, paddle);
      }
      collideBubbles(game, ball);

      if (ball.y - ball.r > game.height) return game.paddles[0];
      if (ball.y + ball.r < 0) return game.paddles[1];
    }
    return null;
  }

  CP.physics = { stepBall, velocity };
})(window.CP);
