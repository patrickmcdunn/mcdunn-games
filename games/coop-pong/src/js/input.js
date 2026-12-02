/* Keyboard and pointer controls, plus global shortcuts. */
(function (CP) {
  const { clamp } = CP.util;

  class Input {
    /**
     * surface receives taps; canvas defines where the field is on screen.
     * actions: { primary(), restart(), pause(), fullscreen(), mute(), unlock(), blockedTap() }
     */
    constructor({ surface, canvas, game, settings, actions }) {
      this.canvas = canvas;
      this.game = game;
      this.settings = settings;
      this.actions = actions;
      this.held = new Map();   // key code -> press order
      this.order = 0;
      this.pointers = new Map(); // pointer id -> player

      window.addEventListener('keydown', (e) => this.onKeyDown(e));
      window.addEventListener('keyup', (e) => {
        this.held.delete(e.code);
        actions.unlock();
      });
      window.addEventListener('blur', () => this.release());

      surface.addEventListener('pointerdown', (e) => this.onPointerDown(e, surface));
      surface.addEventListener('pointermove', (e) => this.onPointerMove(e));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        surface.addEventListener(type, (e) => this.pointers.delete(e.pointerId));
      }
      window.addEventListener('pointerup', () => actions.unlock());
      surface.addEventListener('contextmenu', (e) => e.preventDefault());
      // Stops iOS Safari from scrolling or zooming during play.
      surface.addEventListener('touchmove', (e) => {
        if (!e.target.closest('.panel')) e.preventDefault();
      }, { passive: false });
      document.addEventListener('gesturestart', (e) => e.preventDefault());
    }

    release() {
      this.held.clear();
      this.pointers.clear();
    }

    onKeyDown(e) {
      this.actions.unlock();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const code = e.code;
      const onControl = e.target instanceof Element && e.target.closest('button');

      if (/^Arrow/.test(code)) e.preventDefault();

      if (this.game.state === 'upgrade' && this.actions.chooseUpgrade) {
        const p1Wasd = this.settings.get('p1Keys') === 'wasd';
        const p0Keys = p1Wasd ? { KeyA: 'lives', KeyS: 'wider', KeyD: 'luck' } : { ArrowLeft: 'lives', ArrowDown: 'wider', ArrowRight: 'luck' };
        const p1Keys = p1Wasd ? { ArrowLeft: 'lives', ArrowDown: 'wider', ArrowRight: 'luck' } : { KeyA: 'lives', KeyS: 'wider', KeyD: 'luck' };
        if (p0Keys[code]) {
          e.preventDefault();
          this.actions.chooseUpgrade(0, p0Keys[code]);
          return;
        }
        if (p1Keys[code]) {
          e.preventDefault();
          this.actions.chooseUpgrade(1, p1Keys[code]);
          return;
        }
      }

      if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        if (!this.held.has(code)) this.held.set(code, ++this.order);
        return;
      }
      if (e.repeat) return;
      if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') {
        if (onControl) return; // let the focused button handle it
        e.preventDefault();
        this.actions.primary();
      } else if (code === 'KeyR') this.actions.restart();
      else if (code === 'Escape' || code === 'KeyP') this.actions.pause();
      else if (code === 'KeyF') this.actions.fullscreen();
      else if (code === 'KeyM') this.actions.mute();
    }

    /** -1, 0 or 1. When both keys are down, the most recent one wins. */
    axis(player) {
      if (this.settings.get('controls') !== 'keys') return 0;
      const scheme = this.settings.scheme(player);
      const l = this.held.get(scheme.left) || 0;
      const r = this.held.get(scheme.right) || 0;
      if (l === r) return 0;
      return l > r ? -1 : 1;
    }

    axes() { return [this.axis(0), this.axis(1)]; }

    toField(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * CP.CONFIG.field.width,
        y: ((e.clientY - rect.top) / rect.height) * this.game.height
      };
    }

    onPointerDown(e, surface) {
      this.actions.unlock();
      if (e.target.closest('button, .panel')) return;
      if (this.settings.get('controls') !== 'touch') {
        if (e.pointerType === 'touch') this.actions.blockedTap();
        return;
      }
      if (this.game.paused) return;
      e.preventDefault();
      const point = this.toField(e);
      // The half where a finger lands owns it, even if it later slides across.
      const player = point.y > this.game.height / 2 ? 0 : 1;
      this.pointers.set(e.pointerId, player);
      try { surface.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      this.aim(player, point.x);
    }

    onPointerMove(e) {
      const player = this.pointers.get(e.pointerId);
      if (player === undefined || this.game.paused) return;
      this.aim(player, this.toField(e).x);
    }

    aim(player, x) {
      const paddle = this.game.paddles[player];
      const half = paddle.width / 2;
      paddle.target = clamp(x, half, CP.CONFIG.field.width - half);
    }
  }

  CP.Input = Input;
})(window.CP);
