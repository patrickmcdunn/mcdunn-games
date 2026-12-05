/* Wires the modules together, sizes the field and runs the frame loop. */
(function (CP) {
  const { clamp } = CP.util;

  function boot() {
    const app = document.getElementById('app');
    const canvas = document.getElementById('field');

    const settings = new CP.Settings();
    const game = new CP.Game(settings);
    const fx = new CP.Effects(settings);
    const audio = new CP.Audio(settings);
    // Start the menu music now; browsers that block autoplay keep it running
    // silently until the first tap or key press unmutes it.
    audio.startMusic();
    const renderer = new CP.Renderer(canvas, settings);
    CP.attachJuice(game, fx, audio);
    const ui = new CP.UI({ game, settings, audio });

    let touchWarned = 0;
    const input = new CP.Input({
      surface: app,
      canvas,
      game,
      settings,
      actions: {
        unlock: () => audio.unlock(),
        primary: () => ui.primary(),
        restart: () => ui.restart(),
        pause: () => ui.togglePause(),
        fullscreen: () => ui.toggleFullscreen(),
        mute: () => ui.toggleSound(),
        blockedTap: () => {
          if (performance.now() - touchWarned < 5000) return;
          touchWarned = performance.now();
          ui.toast('Keyboard controls are on. Switch to Touch in Settings.');
        }
      }
    });
    settings.on('change', ({ name }) => {
      if (name !== 'controls' && name !== 'p1Keys') return;
      input.release();
      game.paddles.forEach((p) => { p.target = null; p.vx = 0; });
    });

    function resize() {
      const w = app.clientWidth;
      const h = app.clientHeight;
      if (!w || !h) return;
      const cfg = CP.CONFIG.field;
      // The field is always portrait; its height stretches to suit tall phones.
      const height = Math.round(clamp(cfg.width * (h / w), cfg.minHeight, cfg.maxHeight));
      const scale = Math.min(w / cfg.width, h / height);
      const cssW = Math.floor(cfg.width * scale);
      const cssH = Math.floor(height * scale);
      game.setHeight(height);
      renderer.resize(cssW, cssH, height);
      const margin = (w - cssW) / 2;
      app.classList.toggle('has-margin', margin >= 64);
      app.style.setProperty('--field-w', `${cssW}px`);
      app.style.setProperty('--ui-size', `${clamp(Math.min(w / 25, h / 42), 11, 17)}px`);
    }

    if (window.ResizeObserver) new ResizeObserver(resize).observe(app);
    window.addEventListener('resize', resize);
    CP.fullscreen.onChange(() => setTimeout(resize, 60));
    resize();
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load("700 40px 'Chakra Petch'"), document.fonts.load("40px 'Monoton'")])
        .then(() => renderer.invalidate(), () => {});
    }

    // Leaving the tab pauses the game instead of losing it.
    const autoPause = () => {
      input.release();
      if ((game.state === 'serve' || game.state === 'play') && !game.paused) ui.setPaused(true);
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
    window.addEventListener('blur', autoPause);

    ui.show('menu');

    // If a device cannot hold the frame rate, trade a little sharpness for smoothness.
    let slowFor = 0;
    function watchFrameRate(gap) {
      if (gap > 0.25) return; // tab switch or other one-off stall
      slowFor = Math.max(0, slowFor + (gap > 1 / 45 ? gap : -gap * 0.5));
      if (slowFor > 2 && renderer.maxDpr > 1 && (window.devicePixelRatio || 1) > 1) {
        renderer.maxDpr = Math.max(1, Math.min(renderer.maxDpr, window.devicePixelRatio) - 0.5);
        slowFor = 0;
        resize();
      }
    }

    let last = performance.now();
    let time = 0;
    function frame(now) {
      if (game.state === 'play' && !game.paused) watchFrameRate((now - last) / 1000);
      // Clamp long gaps so a stalled tab never teleports the ball.
      const realDt = clamp((now - last) / 1000, 0, 1 / 30);
      last = now;
      if (!game.paused) {
        time += realDt;
        const dt = realDt * fx.timeScale(realDt);
        game.update(dt, realDt, input.axes());
        fx.update(realDt, dt);
      }
      renderer.draw(game, fx, time);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // Handy from the console, and used by the automated tests.
    CP.app = { game, fx, settings, renderer, ui, input, audio };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.CP);
