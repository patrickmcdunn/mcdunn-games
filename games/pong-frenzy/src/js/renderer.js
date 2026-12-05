/*
 * Canvas drawing. Glows come from cached sprites and layered strokes; canvas
 * shadowBlur is only used when pre-rendering, which keeps phones at 60 fps.
 */
(function (CP) {
  const { TAU, clamp, lerp, rand } = CP.util;
  const FONT = "'Chakra Petch', 'Trebuchet MS', sans-serif";

  const rgbCache = {};
  function rgba(hex, a) {
    let c = rgbCache[hex];
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      c = rgbCache[hex] = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    }
    return `rgba(${c},${a})`;
  }

  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  class Renderer {
    constructor(canvas, settings) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.settings = settings;
      this.scale = 1;
      this.maxDpr = 2;           // lowered automatically on slow devices
      this.height = CP.CONFIG.field.minHeight;
      this.glows = {};
      this.bubbleSprites = {};
      this.shapeSprites = {};
      this.scoreCache = {};
      this.stars = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), s: rand(0.8, 2.8), v: rand(0.004, 0.02), p: rand(TAU) }));
    }

    /** cssScale is CSS pixels per field unit. */
    resize(cssWidth, cssHeight, fieldHeight) {
      const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
      this.canvas.width = Math.round(cssWidth * dpr);
      this.canvas.height = Math.round(cssHeight * dpr);
      this.canvas.style.width = `${cssWidth}px`;
      this.canvas.style.height = `${cssHeight}px`;
      this.scale = this.canvas.width / CP.CONFIG.field.width;
      this.height = fieldHeight;
      this.invalidate();
    }

    /** Drop cached images (after a resize or once web fonts arrive). */
    invalidate() {
      this.background = null;
      this.bubbleSprites = {};
      this.shapeSprites = {};
      this.scoreCache = {};
    }

    /* ---------- cached sprites ---------- */

    glow(color) {
      let s = this.glows[color];
      if (!s) {
        s = this.glows[color] = makeCanvas(128, 128);
        const c = s.getContext('2d');
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, rgba(color, 0.95));
        g.addColorStop(0.22, rgba(color, 0.55));
        g.addColorStop(0.55, rgba(color, 0.14));
        g.addColorStop(1, rgba(color, 0));
        c.fillStyle = g;
        c.fillRect(0, 0, 128, 128);
      }
      return s;
    }

    drawGlow(x, y, radius, color, alpha = 1) {
      const c = this.ctx;
      c.globalAlpha = clamp(alpha, 0, 1);
      c.drawImage(this.glow(color), x - radius, y - radius, radius * 2, radius * 2);
      c.globalAlpha = 1;
    }

    buildBackground() {
      const W = CP.CONFIG.field.width;
      const H = this.height;
      const bg = makeCanvas(this.canvas.width, this.canvas.height);
      const c = bg.getContext('2d');
      c.scale(this.scale, this.scale);
      const base = c.createLinearGradient(0, 0, 0, H);
      base.addColorStop(0, '#1b0630');
      base.addColorStop(0.5, '#080517');
      base.addColorStop(1, '#03152c');
      c.fillStyle = base;
      c.fillRect(0, 0, W, H);
      c.lineWidth = 1;
      c.strokeStyle = 'rgba(140,120,255,0.13)';
      c.beginPath();
      for (let x = 0; x <= W; x += 50) { c.moveTo(x, 0); c.lineTo(x, H); }
      for (let y = H / 2 % 50; y <= H; y += 50) { c.moveTo(0, y); c.lineTo(W, y); }
      c.stroke();
      // Centre line and ring divide the two halves.
      c.strokeStyle = 'rgba(210,200,255,0.28)';
      c.lineWidth = 3;
      c.setLineDash([14, 14]);
      c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W, H / 2); c.stroke();
      c.setLineDash([]);
      c.beginPath(); c.arc(W / 2, H / 2, 150, 0, TAU); c.stroke();
      this.background = bg;
    }

    scoreImage(score, color) {
      const key = `${score}|${color}`;
      let img = this.scoreCache[key];
      if (img) return img;
      if (Object.keys(this.scoreCache).length > 14) this.scoreCache = {};
      const font = `700 ${score > 999 ? 180 : 230}px ${FONT}`;
      this.ctx.font = font;
      // Trim the sprite to the digits so each frame blends as few pixels as possible.
      const w = Math.ceil(this.ctx.measureText(String(score)).width) + 90, h = 270;
      img = makeCanvas(w * this.scale, h * this.scale);
      img.w = w; img.h = h;
      const c = img.getContext('2d');
      c.scale(this.scale, this.scale);
      c.font = font;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = color;
      c.shadowBlur = 34 * this.scale;
      c.fillStyle = rgba(color, 0.9);
      c.fillText(String(score), w / 2, h / 2 + 8);
      c.shadowBlur = 10 * this.scale;
      c.fillText(String(score), w / 2, h / 2 + 8);
      this.scoreCache[key] = img;
      return img;
    }

    bubbleSprite(def) {
      let s = this.bubbleSprites[def.id];
      if (s) return s;
      const size = 150;
      s = this.bubbleSprites[def.id] = makeCanvas(size * this.scale, size * this.scale);
      const c = s.getContext('2d');
      const r = CP.CONFIG.bubble.radius;
      c.scale(this.scale, this.scale);
      c.translate(size / 2, size / 2);
      const body = c.createRadialGradient(-r * 0.3, -r * 0.35, 2, 0, 0, r);
      body.addColorStop(0, rgba(def.color, 0.75));
      body.addColorStop(0.6, rgba(def.color, 0.3));
      body.addColorStop(1, rgba(def.color, 0.55));
      c.shadowColor = def.color;
      c.shadowBlur = 28 * this.scale;
      c.fillStyle = 'rgba(8,4,24,0.9)';
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.fillStyle = body; c.fill();
      c.strokeStyle = def.color;
      c.lineWidth = 4;
      c.stroke();
      c.shadowBlur = 8 * this.scale;
      c.save();
      c.scale(r * 0.72, r * 0.72);
      c.strokeStyle = '#ffffff'; c.fillStyle = '#ffffff';
      c.lineWidth = 0.15; c.lineCap = 'round'; c.lineJoin = 'round';
      def.icon(c);
      c.restore();
      c.shadowBlur = 0;
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.beginPath(); c.ellipse(-r * 0.38, -r * 0.6, r * 0.24, r * 0.1, -0.6, 0, TAU); c.fill();
      return s;
    }

    /** Outline of a rounded shape; `grow` moves the edge in or out. */
    shapePath(c, shape, grow = 0) {
      const { points, edges, corner } = shape;
      const radius = Math.max(2, corner + grow);
      c.beginPath();
      points.forEach(([x, y], i) => {
        const before = edges[(i + edges.length - 1) % edges.length];
        const after = edges[i];
        c.arc(x, y, radius, Math.atan2(before.ny, before.nx), Math.atan2(after.ny, after.nx));
      });
      c.closePath();
    }

    shapeSprite(shape) {
      let s = this.shapeSprites[shape.id];
      if (s) return s;
      const size = Math.ceil(shape.reach + 32) * 2;
      s = this.shapeSprites[shape.id] = makeCanvas(size * this.scale, size * this.scale);
      s.size = size;
      const c = s.getContext('2d');
      c.scale(this.scale, this.scale);
      c.translate(size / 2, size / 2);
      // Dark glass body with a neon tube around it.
      this.shapePath(c, shape, -2);
      c.fillStyle = 'rgba(10,6,32,0.88)';
      c.fill();
      const body = c.createLinearGradient(0, -shape.reach, 0, shape.reach);
      body.addColorStop(0, rgba(shape.color, 0.5));
      body.addColorStop(1, rgba(shape.color, 0.12));
      c.fillStyle = body;
      c.fill();
      c.shadowColor = shape.color;
      c.shadowBlur = 24 * this.scale;
      c.strokeStyle = shape.color;
      c.lineWidth = 5;
      c.stroke();
      c.stroke();
      c.shadowBlur = 0;
      this.shapePath(c, shape, -2);
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 1.5;
      c.stroke();
      this.shapePath(c, shape, -11);
      c.strokeStyle = rgba(shape.color, 0.55);
      c.lineWidth = 2;
      c.stroke();
      return s;
    }

    drawObstacles(game) {
      const c = this.ctx;
      for (const o of game.obstacles) {
        const sprite = this.shapeSprite(o.shape);
        const size = sprite.size;
        c.save();
        c.translate(o.x, o.y);
        c.rotate(o.angle);
        const pop = 1 + clamp(o.bump.x, -0.1, 0.12);
        c.scale(pop, pop);
        c.drawImage(sprite, -size / 2, -size / 2, size, size);
        if (o.flash > 0.01) {
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = o.flash;
          c.drawImage(sprite, -size / 2, -size / 2, size, size);
          this.shapePath(c, o.shape, -2);
          c.fillStyle = rgba(o.shape.color, 0.5);
          c.fill();
          c.globalAlpha = 1;
          c.globalCompositeOperation = 'source-over';
        }
        c.restore();
      }
    }

    label(text, x, y, size, color, alpha = 1, weight = 700) {
      const c = this.ctx;
      c.globalAlpha = clamp(alpha, 0, 1);
      c.font = `${weight} ${size}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = size * 0.2;
      c.strokeStyle = 'rgba(5,2,16,0.75)';
      c.strokeText(text, x, y);
      c.fillStyle = color;
      c.fillText(text, x, y);
      c.globalAlpha = 1;
    }

    /* ---------- frame ---------- */

    draw(game, fx, time) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const H = this.height;
      if (!this.background) this.buildBackground();

      const power = fx.trauma * fx.trauma;
      const shakeX = power * 26 * Math.sin(time * 97) + power * rand(-6, 6);
      const shakeY = power * 22 * Math.sin(time * 83 + 2) + power * rand(-6, 6);
      // The edges only need clearing when shake moves the background off them.
      if (power > 0.001) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.fillStyle = CP.CONFIG.colors.background;
        c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
      c.setTransform(this.scale, 0, 0, this.scale, shakeX * this.scale, shakeY * this.scale);
      c.rotate(power * 0.012 * Math.sin(time * 61));

      c.drawImage(this.background, 0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      this.drawAmbient(fx, time);
      c.globalCompositeOperation = 'source-over';

      this.drawScore(game, fx);
      this.drawGravity(game, time);
      this.drawShields(game, time);
      this.drawPlayerInfo(game, time);
      this.drawObstacles(game);
      this.drawBubbles(game, time);

      c.globalCompositeOperation = 'lighter';
      this.drawTrails(game, time);
      c.globalCompositeOperation = 'source-over';
      this.drawGhosts(game, time);
      for (const p of game.paddles) this.drawPaddle(p, game, time);
      this.drawBalls(game, time);

      c.globalCompositeOperation = 'lighter';
      this.drawParticles(fx);
      this.drawRings(fx);
      c.globalCompositeOperation = 'source-over';

      this.drawStatus(game);
      this.drawTexts(fx);
      this.drawBanner(fx);

      c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      if (fx.flashAlpha > 0.005) {
        c.globalCompositeOperation = 'lighter';
        c.fillStyle = rgba(fx.flashColor, fx.flashAlpha);
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = 'source-over';
      }
    }

    drawAmbient(fx, time) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const H = this.height;
      if (fx.pulse > 0.03) {
        // Blit just the on-screen half of each edge glow.
        const img = this.glow(fx.pulseColor);
        const rx = 190, ry = H * 0.36;
        c.globalAlpha = clamp(fx.pulse * 0.32, 0, 1);
        c.drawImage(img, 64, 0, 64, 128, 0, H / 2 - ry, rx, ry * 2);
        c.drawImage(img, 0, 0, 64, 128, W - rx, H / 2 - ry, rx, ry * 2);
        c.globalAlpha = 1;
      }
      if (fx.gridKick > 0.01) {
        c.strokeStyle = rgba(fx.pulseColor, fx.gridKick * 0.45);
        c.lineWidth = 2 + fx.gridKick * 5;
        c.beginPath(); c.arc(W / 2, H / 2, 150 + (1 - fx.gridKick) * 90, 0, TAU); c.stroke();
      }
      c.fillStyle = '#b9b0ff';
      for (const s of this.stars) {
        const y = ((s.y + time * s.v) % 1) * H;
        c.globalAlpha = 0.2 + 0.25 * Math.sin(time * 2 + s.p);
        c.fillRect(s.x * W, y, s.s, s.s);
      }
      c.globalAlpha = 1;
    }

    drawScore(game, fx) {
      if (game.state === 'menu') return;
      if (game.mode === 'versus') {
        this.drawVersusScore(game);
        return;
      }
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const H = this.height;
      const pop = 1 + clamp(fx.scorePop.x, -0.2, 0.45);

      // Round hit progress ring around the center circle
      const progress = clamp((game.roundHits || 0) / (game.hitsPerRound || 30), 0, 1);
      if (progress > 0) {
        c.save();
        c.beginPath();
        c.arc(W / 2, H / 2, 150, -Math.PI / 2, -Math.PI / 2 + progress * TAU);
        c.strokeStyle = rgba('#ffd319', 0.85);
        c.lineWidth = 5;
        c.stroke();
        c.restore();
      }

      const draw = (color, alpha) => {
        const img = this.scoreImage(game.score, color);
        const w = img.w * pop, h = img.h * pop;
        c.globalAlpha = alpha;
        c.drawImage(img, W / 2 - w / 2, H / 2 - h / 2, w, h);
      };
      // While flashing, the coloured copy alone is enough once it is mostly opaque.
      if (fx.scoreFlash < 0.8) draw('#a99cff', 0.4);
      if (fx.scoreFlash > 0.01) draw(fx.scoreColor, clamp(fx.scoreFlash, 0, 1));
      c.globalAlpha = 1;

      // Round title and round hit progress
      this.label(`ROUND ${game.round || 1}`, W / 2, H / 2 - 110, 26, '#ffd319', 0.9);
      this.label(`${game.roundHits || 0} / ${game.hitsPerRound || 30} HITS`, W / 2, H / 2 + 104, 20, '#eef2ff', 0.75);

      const best = this.settings.getBest(game.startLives);
      this.label(`BEST ${best}`, W / 2, H / 2 + 128, 17, '#c9c0ff', 0.5);
    }

    /** Classic two-sided scoreboard: top score belongs to Player 2, bottom to Player 1. */
    drawVersusScore(game) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const H = this.height;
      const colors = CP.CONFIG.colors.players;
      const draw = (score, color, y) => {
        const img = this.scoreImage(score, color);
        const k = 0.55;
        const w = img.w * k, h = img.h * k;
        c.globalAlpha = 0.92;
        c.drawImage(img, W / 2 - w / 2, y - h / 2, w, h);
        c.globalAlpha = 1;
      };
      draw(game.scores[1] || 0, colors[1], H * 0.24);
      draw(game.scores[0] || 0, colors[0], H * 0.76);
      const games = game.games || [0, 0];
      this.label(`GAME ${game.gameNumber || 1} · FIRST TO ${game.pointsToWin || 3}`,
        W / 2, H / 2 - 12, 18, '#c9c0ff', 0.6);
      this.label(`${games[0]} – ${games[1]} GAMES`, W / 2, H / 2 + 14, 16, '#eef2ff', 0.5);
      if (game.state === 'over' && game.winner !== null) {
        this.label(`PLAYER ${game.winner + 1} WINS`, W / 2, H / 2 + 44, 30, colors[game.winner], 0.95);
      }
    }

    drawGravity(game, time) {
      const effect = game.effects.find((e) => e.def.id === 'gravity');
      if (!effect) return;
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const H = this.height;
      const side = effect.side;
      const color = effect.def.color;
      const fade = clamp(Math.min(effect.t * 3, (effect.duration - effect.t) * 2), 0, 1);
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) this.drawGlow(side < 0 ? 0 : W, H * (0.2 + 0.3 * i), 190, color, 0.3 * fade);
      c.strokeStyle = rgba(color, 0.4 * fade);
      c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i < 18; i++) {
        const p = (time * 0.7 + i * 0.37) % 1;
        const x = side < 0 ? W * (1 - p) : W * p;
        const y = H * (0.14 + 0.72 * ((i * 0.618) % 1));
        c.moveTo(x - side * 14, y - 13); c.lineTo(x, y); c.lineTo(x - side * 14, y + 13);
      }
      c.stroke();
      c.globalCompositeOperation = 'source-over';
    }

    drawShields(game, time) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const color = CP.Modifiers.byId.shield.color;
      for (const p of game.paddles) {
        if (!p.shield) continue;
        const y = p.player === 0 ? this.height - CP.CONFIG.shieldInset : CP.CONFIG.shieldInset;
        c.globalCompositeOperation = 'lighter';
        const pulse = 0.75 + 0.25 * Math.sin(time * 7);
        for (const [width, alpha] of [[18, 0.12], [9, 0.28], [3, 1]]) {
          c.strokeStyle = rgba(color, alpha * pulse);
          c.lineWidth = width;
          c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
        }
        for (let i = 0; i < 5; i++) this.drawGlow(((time * 0.35 + i / 5) % 1) * W, y, 26, color, 0.9);
        c.globalCompositeOperation = 'source-over';
      }
    }

    drawPaddle(p, game, time) {
      const c = this.ctx;
      const w = p.width;
      const h = p.height;
      const recoil = clamp(p.recoil.x, -10, 16);
      const x = p.x;
      const y = p.y - p.ny * recoil;
      const squash = 1 + clamp(recoil / 30, -0.25, 0.4);
      const hh = h / squash;
      const color = p.color;

      c.globalCompositeOperation = 'lighter';
      this.drawGlow(x - w * 0.3, y, 46 + p.flash * 24, color, 0.45 + p.flash * 0.4);
      this.drawGlow(x + w * 0.3, y, 46 + p.flash * 24, color, 0.45 + p.flash * 0.4);
      this.drawGlow(x, y, 56 + p.flash * 30, color, 0.4 + p.flash * 0.5);
      for (const [grow, alpha] of [[10, 0.12], [5, 0.25]]) {
        roundRect(c, x - w / 2 - grow, y - hh / 2 - grow, w + grow * 2, hh + grow * 2, hh);
        c.fillStyle = rgba(color, alpha + p.flash * 0.15);
        c.fill();
      }
      c.globalCompositeOperation = 'source-over';
      roundRect(c, x - w / 2, y - hh / 2, w, hh, hh / 2);
      c.fillStyle = color;
      c.fill();
      roundRect(c, x - w / 2 + 6, y - hh * 0.22, w - 12, hh * 0.44, hh * 0.22);
      c.fillStyle = rgba('#ffffff', 0.75 + p.flash * 0.25);
      c.fill();

      if (game.wild) {
        const wildColor = CP.Modifiers.byId.wild.color;
        c.strokeStyle = rgba(wildColor, 0.9);
        c.lineWidth = 3;
        c.setLineDash([10, 8]);
        c.lineDashOffset = -time * 60;
        roundRect(c, x - w / 2 - 8, y - hh / 2 - 8, w + 16, hh + 16, 16);
        c.stroke();
        c.setLineDash([]);
      }
    }

    /** Name tag, control hint and lives beside each paddle. */
    drawPlayerInfo(game, time) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const touch = this.settings.get('controls') === 'touch';
      const idle = game.state === 'menu' || game.state === 'serve';
      for (const p of game.paddles) {
        c.save();
        const y = p.y + p.ny * 52;
        c.translate(W / 2, y);
        // Players sharing a phone face each other, so the top tag is turned around.
        if (touch && p.player === 1) c.rotate(Math.PI);
        const hint = touch ? 'TAP YOUR HALF' : this.settings.scheme(p.player).label;
        const name = `PLAYER ${p.player + 1}`;
        const text = idle ? `${name}  ·  ${hint}` : touch ? `P${p.player + 1}` : `P${p.player + 1}  ·  ${hint}`;
        this.label(text, 0, 0, idle ? 24 : 19, p.color, idle ? 0.95 : 0.7);
        c.restore();

        const totalLives = Math.max(game.startLives, p.maxLives || p.lives || 0);
        if (totalLives > 0) this.drawLives(p, totalLives);

        // Touch target marker shows where the paddle is heading.
        if (p.target !== null && Math.abs(p.target - p.x) > 6) {
          this.drawGlow(p.target, p.y, 34, p.color, 0.8);
        }
      }
    }

    drawLives(p, total) {
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const y = p.y - p.ny * 30;
      const gap = 28;
      let x = W / 2 - ((total - 1) * gap) / 2;
      for (let i = 0; i < total; i++, x += gap) {
        const full = i < p.lives;
        c.save();
        c.translate(x, y);
        if (this.settings.get('controls') === 'touch' && p.player === 1) c.rotate(Math.PI);
        c.beginPath();
        c.moveTo(0, 9);
        c.bezierCurveTo(-15, -2, -8, -13, 0, -5);
        c.bezierCurveTo(8, -13, 15, -2, 0, 9);
        c.closePath();
        c.lineWidth = 2;
        c.strokeStyle = rgba(p.color, full ? 1 : 0.45);
        if (full) { c.fillStyle = p.color; c.fill(); }
        c.stroke();
        c.restore();
      }
    }

    drawBubbles(game, time) {
      const c = this.ctx;
      const cfg = CP.CONFIG.bubble;
      for (const b of game.bubbles) {
        const t = clamp(b.age / 0.4, 0, 1);
        // Overshooting pop-in.
        const pop = Math.max(0, 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2));
        const left = cfg.lifetime - b.age;
        const blink = left < 2.5 ? 0.55 + 0.45 * Math.sin(b.age * 16) : 1;
        const pulse = 1 + Math.sin(time * 5 + b.phase) * 0.05;
        const s = 150 * pop * pulse;
        c.globalCompositeOperation = 'lighter';
        this.drawGlow(b.x, b.y, 80 * pulse * pop, b.def.color, 0.45 * blink);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = clamp(blink, 0, 1);
        c.drawImage(this.bubbleSprite(b.def), b.x - s / 2, b.y - s / 2, s, s);
        c.strokeStyle = rgba(b.def.color, 0.7);
        c.lineWidth = 2;
        c.beginPath();
        c.arc(b.x, b.y, (b.r + 8) * pop, time * 2 + b.phase, time * 2 + b.phase + TAU * clamp(left / cfg.lifetime, 0, 1));
        c.stroke();
        c.globalAlpha = 1;
        const labelText = b.def.name.toUpperCase();
        const labelY = b.side === 1 ? b.y - b.r - 20 : b.y + b.r + 20;
        c.font = `700 15px ${FONT}`;
        const textW = c.measureText(labelText).width + 20;
        c.fillStyle = 'rgba(7, 4, 22, 0.82)';
        roundRect(c, b.x - textW / 2, labelY - 11, textW, 22, 6);
        c.fill();
        c.strokeStyle = rgba(b.def.color, 0.55 * blink);
        c.lineWidth = 1;
        c.stroke();
        this.label(labelText, b.x, labelY, 15, '#ffffff', 0.95 * t * blink);
      }
    }

    ballColor(ball, game, time) {
      if (game.wild) return CP.Modifiers.byId.wild.color;
      if (ball.zig) return CP.Modifiers.byId.zigzag.color;
      const fast = game.effects.find((e) => e.def.speedScale);
      if (fast) return fast.def.color;
      return ball.tint;
    }

    drawTrail(trail, color, radius, lifetime, alpha) {
      const c = this.ctx;
      c.lineCap = 'round';
      c.strokeStyle = color;
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], b = trail[i];
        const k = clamp(1 - b.age / lifetime, 0, 1);
        c.globalAlpha = k * k * alpha;
        c.lineWidth = radius * 2 * k;
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      }
      c.globalAlpha = 1;
    }

    drawTrails(game, time) {
      for (const ball of game.balls) {
        this.drawTrail(ball.trail, this.ballColor(ball, game, time), ball.r, 0.2, 0.5);
      }
    }

    drawBalls(game, time) {
      const c = this.ctx;
      if (game.state === 'menu') return;
      for (const ball of game.balls) {
        const color = this.ballColor(ball, game, time);
        const glowColor = color === '#ffffff' ? '#b8c4ff' : color;
        const speed = Math.hypot(ball.vx, ball.vy);
        const serving = game.state === 'serve';
        c.globalCompositeOperation = 'lighter';
        this.drawGlow(ball.x, ball.y, ball.r * 4.2, glowColor, 0.9);
        c.globalCompositeOperation = 'source-over';

        const squash = clamp(ball.squash.x, -0.45, 0.45);
        const stretch = serving ? 1 : 1 + clamp((speed - 250) / 3200, 0, 0.3) * (1 - Math.min(1, Math.abs(squash) * 4));
        c.save();
        c.translate(ball.x, ball.y);
        const va = Math.atan2(ball.vy, ball.vx);
        c.rotate(va); c.scale(stretch, 1 / stretch); c.rotate(-va);
        c.rotate(ball.squashAngle); c.scale(1 + squash, 1 - squash); c.rotate(-ball.squashAngle);
        c.fillStyle = glowColor;
        c.beginPath(); c.arc(0, 0, ball.r + 1.5, 0, TAU); c.fill();
        c.fillStyle = '#ffffff';
        c.beginPath(); c.arc(0, 0, ball.r * 0.76, 0, TAU); c.fill();
        c.restore();

        if (serving) this.drawServe(game, ball);
      }
    }

    drawServe(game, ball) {
      const c = this.ctx;
      const k = clamp(game.timer / game.serveDuration, 0, 1);
      c.strokeStyle = rgba('#ffffff', 0.9 - k * 0.5);
      c.lineWidth = 3;
      c.beginPath(); c.arc(ball.x, ball.y, ball.r + 6 + k * 70, 0, TAU); c.stroke();
      // Chevrons point to where the ball is about to go.
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const d = 40 + i * 22;
        c.save();
        c.translate(ball.x + ball.dx * d, ball.y + ball.dy * d);
        c.rotate(Math.atan2(ball.dy, ball.dx));
        c.strokeStyle = rgba('#ffffff', 0.8 - i * 0.2);
        c.lineWidth = 4;
        c.beginPath(); c.moveTo(-6, -9); c.lineTo(3, 0); c.lineTo(-6, 9); c.stroke();
        c.restore();
      }
    }

    drawGhosts(game, time) {
      const c = this.ctx;
      for (const g of game.ghosts) {
        const fade = clamp(Math.min(g.t * 5, (g.dur - g.t) * 2), 0, 1);
        // A faint flicker is the only tell.
        const flicker = 0.72 + 0.18 * Math.sin(time * 31) * Math.sin(time * 13);
        const a = fade * flicker;
        c.globalCompositeOperation = 'lighter';
        this.drawTrail(g.trail, '#c3ccff', g.r, 0.16, 0.35 * a);
        this.drawGlow(g.x, g.y, g.r * 4, '#c3ccff', 0.75 * a);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = a;
        c.fillStyle = '#ffffff';
        c.beginPath(); c.arc(g.x, g.y, g.r * 0.95, 0, TAU); c.fill();
        c.globalAlpha = 1;
      }
    }

    drawParticles(fx) {
      const c = this.ctx;
      c.lineCap = 'round';
      for (const p of fx.particles) {
        const k = p.life / p.max;
        c.globalAlpha = Math.min(1, k * 1.6);
        if (p.spark) {
          c.strokeStyle = p.color;
          c.lineWidth = p.size * k;
          c.beginPath();
          c.moveTo(p.x, p.y);
          c.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          c.stroke();
        } else {
          c.fillStyle = p.color;
          c.beginPath(); c.arc(p.x, p.y, p.size * k, 0, TAU); c.fill();
        }
      }
      c.globalAlpha = 1;
    }

    drawRings(fx) {
      const c = this.ctx;
      for (const r of fx.rings) {
        const k = r.life / r.max;
        const grow = 1 - k * k * k;
        c.strokeStyle = rgba(r.color, k);
        c.lineWidth = r.width * k + 0.5;
        c.beginPath(); c.arc(r.x, r.y, 8 + r.radius * grow, 0, TAU); c.stroke();
      }
    }

    /** Timers for the modifiers currently in play. */
    drawStatus(game) {
      if (game.state !== 'play') return;
      const chips = game.effects.map((e) => ({ label: e.label, color: e.def.color, left: 1 - e.t / e.duration }));
      for (const ball of game.balls) {
        if (ball.zig && !chips.some((q) => q.label === 'Zigzag')) {
          chips.push({ label: 'Zigzag', color: CP.Modifiers.byId.zigzag.color, left: 1 - ball.zig.t / ball.zig.dur });
        }
      }
      if (game.ghosts.length) {
        const g = game.ghosts[game.ghosts.length - 1];
        chips.push({ label: 'Ghost Ball', color: CP.Modifiers.byId.ghost.color, left: 1 - g.t / g.dur });
      }
      if (game.wild) chips.push({ label: 'Wild bounce next', color: CP.Modifiers.byId.wild.color, left: 1 });

      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const width = 178;
      const perRow = 3;
      chips.forEach((chip, i) => {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, chips.length - row * perRow);
        const x = W / 2 + ((i % perRow) - (inRow - 1) / 2) * (width + 10);
        // Below the bubble band, stacking upward, so timers never cover a bubble or shape.
        const y = this.height - 162 - row * 36;
        c.fillStyle = 'rgba(6,3,20,0.7)';
        roundRect(c, x - width / 2, y - 15, width, 30, 8);
        c.fill();
        c.fillStyle = rgba(chip.color, 0.35);
        c.fillRect(x - width / 2 + 4, y + 8, (width - 8) * clamp(chip.left, 0, 1), 4);
        c.fillStyle = chip.color;
        c.fillRect(x - width / 2 + 4, y + 8, (width - 8) * clamp(chip.left, 0, 1), 3);
        this.label(chip.label.toUpperCase(), x, y - 3, 15, chip.color, 1);
      });
    }

    drawTexts(fx) {
      for (const t of fx.texts) {
        const age = t.max - t.life;
        const pop = age < 0.14 ? 0.6 + (age / 0.14) * 0.55 : lerp(1.15, 1, clamp((age - 0.14) / 0.12, 0, 1));
        this.label(t.message, t.x, t.y, t.size * pop, t.color, Math.min(1, t.life * 3));
      }
    }

    drawBanner(fx) {
      const b = fx.banner;
      if (!b) return;
      const c = this.ctx;
      const W = CP.CONFIG.field.width;
      const inT = clamp(b.t / 0.18, 0, 1);
      const out = clamp((b.dur - b.t) / 0.25, 0, 1);
      const scale = 1 + (1 - inT) * 0.8;
      c.save();
      c.translate(W / 2, this.height / 2 - 165);
      c.scale(scale, scale);
      let size = 58;
      c.font = `700 ${size}px ${FONT}`;
      const measured = c.measureText(b.message).width;
      if (measured > W - 50) size *= (W - 50) / measured;
      c.globalCompositeOperation = 'lighter';
      this.drawGlow(0, 0, 190, b.color, 0.4 * inT * out);
      c.globalCompositeOperation = 'source-over';
      // Chromatic split settles into place.
      const split = (1 - inT) * 14 + 3;
      this.label(b.message, -split, 0, size, b.color, inT * out * 0.7);
      this.label(b.message, split, 0, size, '#19f0ff', inT * out * 0.35);
      this.label(b.message, 0, 0, size, '#ffffff', inT * out);
      if (b.sub) this.label(b.sub.toUpperCase(), 0, 44, 22, b.color, inT * out);
      c.restore();
    }
  }

  CP.Renderer = Renderer;
})(window.CP);
