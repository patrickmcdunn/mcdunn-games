/* The "game feel" layer: turns game events into particles, shake, sound and haptics. */
(function (CP) {
  const { TAU } = CP.util;

  CP.attachJuice = function attachJuice(game, fx, audio) {
    const W = CP.CONFIG.field.width;
    const colors = CP.CONFIG.colors;
    const buzz = (ms) => {
      if (fx.reduced || !navigator.vibrate) return;
      // Some browsers refuse vibration until the page has been tapped.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      try { navigator.vibrate(ms); } catch (e) { /* not allowed here */ }
    };

    game.events
      .on('start', () => fx.clear())
      .on('serve', () => audio.serve())
      .on('launch', ({ ball }) => {
        audio.launch();
        fx.ring(ball.x, ball.y, colors.ink, 90, 0.4, 5);
      })
      .on('bounce', ({ paddle, x, y, score, wild }) => {
        const up = paddle.ny > 0 ? Math.PI / 2 : -Math.PI / 2;
        fx.burst(x, y, paddle.color, 22, { angle: up, spread: 2.5, speed: 620, life: 0.5 });
        fx.burst(x, y, '#ffffff', 8, { angle: up, spread: 1.4, speed: 420, life: 0.3, size: 3 });
        fx.ring(x, y, paddle.color, 80, 0.35, 5);
        fx.scoreBump(paddle.color);
        fx.tint(paddle.color, 0.55);
        fx.gridKick = 1;
        fx.shake(0.2 + Math.min(score, 50) / 300);
        fx.hitstop(0.035);
        audio.paddle(paddle.player, score);
        buzz(12);
        if (wild) {
          const c = CP.Modifiers.byId.wild.color;
          fx.burst(x, y, c, 34, { speed: 760, life: 0.7 });
          fx.ring(x, y, c, 190, 0.55, 9);
          fx.text(W / 2, y + paddle.ny * 110, 'WILD!', c, 46);
          fx.shake(0.35);
          fx.flash(c, 0.2);
        }
      })
      .on('wall', ({ x, y, side, speed, ball }) => {
        fx.burst(x, y, ball.tint, 8, { angle: side < 0 ? 0 : Math.PI, spread: 2.2, speed: 330, life: 0.35, size: 3 });
        if (speed > 850) fx.shake(0.08);
        audio.wall(speed);
      })
      .on('obstacleHit', ({ obstacle, x, y, nx, ny }) => {
        const color = obstacle.shape.color;
        fx.burst(x, y, color, 16, { angle: Math.atan2(ny, nx), spread: 2.4, speed: 480, life: 0.45 });
        fx.burst(x, y, '#ffffff', 5, { angle: Math.atan2(ny, nx), spread: 1.6, speed: 300, life: 0.25, size: 3 });
        fx.ring(x, y, color, 60, 0.3, 4);
        fx.tint(color, 0.35);
        fx.shake(0.16);
        audio.bonk();
        buzz(8);
      })
      .on('bubbleSpawn', ({ bubble }) => {
        fx.ring(bubble.x, bubble.y, bubble.def.color, 70, 0.5, 3);
        audio.bubbleSpawn();
      })
      .on('bubbleExpire', ({ bubble }) => {
        fx.burst(bubble.x, bubble.y, bubble.def.color, 10, { speed: 150, life: 0.45, size: 3, spark: false });
      })
      .on('modifier', ({ def, x, y }) => {
        fx.burst(x, y, def.color, 42, { speed: 620, life: 0.75, size: 5 });
        fx.burst(x, y, '#ffffff', 12, { speed: 300, life: 0.4 });
        fx.ring(x, y, def.color, 170, 0.5, 10);
        fx.ring(x, y, '#ffffff', 100, 0.3, 4);
        fx.announce(def.name, def.color);
        fx.flash(def.color, 0.22);
        fx.tint(def.color, 1);
        fx.shake(0.3);
        fx.hitstop(0.05);
        if (def.id === 'split') fx.slowmo(0.3, 0.55);
        audio.pop();
        if (def.sound) def.sound(audio);
        buzz(20);
      })
      .on('shieldSave', ({ paddle, x, y }) => {
        const c = CP.Modifiers.byId.shield.color;
        const up = paddle.ny > 0 ? Math.PI / 2 : -Math.PI / 2;
        fx.burst(x, y, c, 50, { angle: up, spread: 2.9, speed: 720, life: 0.8 });
        for (let i = 0; i < W; i += 30) fx.burst(i, y, c, 2, { angle: up, spread: 1, speed: 260, life: 0.6, size: 3 });
        fx.ring(x, y, c, 220, 0.6, 10);
        fx.text(W / 2, y + paddle.ny * 130, 'SAVED!', c, 52, 1.1);
        fx.flash(c, 0.25);
        fx.shake(0.55);
        fx.slowmo(0.25, 0.5);
        audio.shieldSave();
        buzz(40);
      })
      .on('lifeLost', ({ paddle, x, y, lives }) => {
        const up = paddle.ny > 0 ? Math.PI / 2 : -Math.PI / 2;
        fx.burst(x, y, paddle.color, 60, { angle: up, spread: 2.8, speed: 800, life: 0.9, size: 6 });
        fx.ring(x, y, paddle.color, 260, 0.65, 12);
        fx.announce(lives === 0 ? 'Last chance' : `${lives} ${lives === 1 ? 'life' : 'lives'} left`, paddle.color, `Player ${paddle.player + 1} missed`);
        fx.flash('#ff1744', 0.28);
        fx.shake(0.75);
        fx.slowmo(0.2, 0.6);
        audio.lifeLost();
        buzz([30, 40, 30]);
      })
      .on('milestone', ({ score }) => {
        fx.announce(`${score} bounces!`, '#ffd319', score >= 40 ? 'Unstoppable' : score >= 20 ? 'On fire' : 'Nice teamwork');
        const palette = [colors.players[0], colors.players[1], '#ffd319', '#1fffb0'];
        palette.forEach((c, i) => {
          fx.burst(W * (0.2 + 0.2 * i), game.height * 0.5, c, 24, { speed: 560, life: 1.1, gravity: 260, drag: 2 });
        });
        fx.ring(W / 2, game.height / 2, '#ffd319', 420, 0.8, 8);
        fx.shake(0.4);
        fx.flash('#ffd319', 0.16);
        fx.slowmo(0.4, 0.5);
        audio.milestone();
      })
      .on('roundComplete', ({ round }) => {
        fx.announce(`ROUND ${round} CLEAR!`, '#ffd319', 'Upgrade your team');
        const palette = [colors.players[0], colors.players[1], '#ffd319', '#1fffb0'];
        palette.forEach((c, i) => {
          fx.burst(W * (0.2 + 0.2 * i), game.height * 0.5, c, 32, { speed: 650, life: 1.2, gravity: 260, drag: 2 });
        });
        fx.ring(W / 2, game.height / 2, '#ffd319', 460, 0.9, 12);
        fx.shake(0.45);
        fx.flash('#ffd319', 0.22);
        audio.roundComplete();
      })
      .on('gameOver', ({ paddle, x, y, isBest }) => {
        const up = paddle.ny > 0 ? Math.PI / 2 : -Math.PI / 2;
        const inY = y + paddle.ny * 8;
        fx.burst(x, inY, paddle.color, 110, { angle: up, spread: 3, speed: 1050, life: 1.4, size: 7, drag: 2 });
        fx.burst(x, inY, '#ffffff', 45, { angle: up, spread: 3, speed: 700, life: 1 });
        fx.ring(x, inY, paddle.color, 420, 0.9, 18);
        fx.ring(x, inY, '#ffffff', 250, 0.6, 8);
        fx.flash('#ff1744', 0.38);
        fx.tint('#ff1744', 1);
        fx.shake(1);
        fx.slowmo(0.15, 1.1);
        audio.gameOver();
        if (isBest) audio.newBest();
        buzz([60, 50, 120]);
      })
      .on('point', ({ scorer, x, y, scores }) => {
        const color = colors.players[scorer];
        fx.burst(x, y, color, 70, { speed: 780, life: 0.9, size: 6 });
        fx.burst(x, y, '#ffffff', 24, { speed: 520, life: 0.6 });
        fx.ring(x, y, color, 320, 0.65, 12);
        fx.announce(`PLAYER ${scorer + 1} SCORES`, color, `${scores[0]} – ${scores[1]}`);
        fx.flash(color, 0.22);
        fx.shake(0.45);
        audio.lifeLost();
        buzz([20, 30, 20]);
      })
      .on('versusGameWin', ({ winner, scores, games }) => {
        const color = colors.players[winner];
        fx.announce(`PLAYER ${winner + 1} TAKES THE GAME`, color,
          `${scores[0]} – ${scores[1]} · ${games[0]} – ${games[1]} games`);
        fx.ring(W / 2, game.height / 2, color, 360, 0.7, 10);
        fx.burst(W / 2, game.height / 2, color, 40, { speed: 600, life: 1, spread: TAU });
        fx.flash(color, 0.24);
        fx.shake(0.5);
        audio.roundComplete();
        buzz([30, 40, 30]);
      })
      .on('versusGame', ({ game: num, games }) => {
        fx.announce(`GAME ${num}`, '#ffd319', `${games[0]} – ${games[1]} games`);
        fx.ring(W / 2, game.height / 2, '#ffd319', 280, 0.55, 8);
        fx.flash('#ffd319', 0.14);
        audio.milestone();
      })
      .on('versusWin', ({ winner, games }) => {
        const color = colors.players[winner];
        fx.announce(`PLAYER ${winner + 1} WINS THE MATCH`, color,
          `${games[0]} – ${games[1]} games`);
        fx.ring(W / 2, game.height / 2, color, 460, 0.9, 16);
        fx.burst(W / 2, game.height / 2, color, 80, { speed: 780, life: 1.3, spread: TAU });
        fx.burst(W / 2, game.height / 2, '#ffffff', 30, { speed: 520, life: 1 });
        fx.flash(color, 0.35);
        fx.shake(0.8);
        audio.roundComplete();
        buzz([60, 40, 120]);
      })
      .on('state', ({ state }) => {
        if (state === 'over') fx.burst(W / 2, game.height / 2, colors.ink, 30, { speed: 400, life: 0.8, spread: TAU });
      });
  };
})(window.CP);
