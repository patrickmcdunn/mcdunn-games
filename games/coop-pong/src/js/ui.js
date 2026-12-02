/* DOM screens: start, settings, pause and game over, plus the corner buttons. */
(function (CP) {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  class UI {
    constructor({ game, settings, audio }) {
      this.game = game;
      this.settings = settings;
      this.audio = audio;
      this.screen = null;
      this.returnTo = 'menu';
      this.shownAt = 0;
      this.countTimer = null;
      this.toastTimer = null;
      this.bind();
      this.render();
      settings.on('change', () => this.render());
      game.events.on('state', ({ state }) => {
        if (state === 'over') this.showGameOver();
        if (state === 'upgrade') this.showUpgrade();
        if (state === 'serve' || state === 'play' || state === 'dying') this.show(null);
        this.renderButtons();
      });
    }

    bind() {
      const on = (sel, fn) => $$(sel).forEach((el) => el.addEventListener('click', (e) => {
        this.audio.unlock();
        this.audio.click();
        fn(e, el);
      }));

      on('[data-action="play"]', () => this.start());
      // Ignore a stray tap from a player who was still steering when the game ended.
      on('[data-action="again"]', () => { if (performance.now() - this.shownAt > 350) this.start(); });
      on('[data-action="settings"]', () => this.openSettings());
      on('[data-action="done"]', () => this.show(this.returnTo));
      on('[data-action="resume"]', () => this.setPaused(false));
      on('[data-action="restart"]', () => this.start());
      on('[data-action="quit"]', () => { this.game.toMenu(); this.show('menu'); });
      on('#btn-pause', () => this.togglePause());
      on('#btn-fullscreen', () => this.toggleFullscreen());
      on('[data-upgrade]', (e, el) => {
        const player = Number(el.dataset.player);
        const upgrade = el.dataset.upgrade;
        this.chooseUpgrade(player, upgrade);
      });
      on('[data-setting]', (e, el) => {
        const name = el.dataset.setting;
        const raw = el.dataset.value;
        this.settings.set(name, name === 'sound' ? raw === 'on' : raw);
        if (name === 'sound') this.audio.click();
      });
      on('[data-lives]', (e, el) => this.settings.set('lives', this.settings.get('lives') + Number(el.dataset.lives)));
      on('[data-round-step]', (e, el) => {
        const current = this.settings.get('roundLength') || 15;
        this.settings.set('roundLength', current + Number(el.dataset.roundStep));
      });

      CP.fullscreen.onChange(() => this.renderButtons());
    }

    start() {
      clearInterval(this.countTimer);
      if (document.activeElement) document.activeElement.blur();
      this.game.start();
    }

    /** Space or Enter: whatever the obvious next step is. */
    primary() {
      if (this.screen === 'settings') this.show(this.returnTo);
      else if (this.game.paused) this.setPaused(false);
      else if (this.game.state === 'menu' || this.game.state === 'over' || this.game.state === 'dying') this.start();
    }

    restart() {
      if (this.game.state !== 'menu') this.start();
    }

    openSettings() {
      this.returnTo = this.screen || 'menu';
      this.show('settings');
    }

    togglePause() {
      if (this.screen === 'settings') { this.show(this.returnTo); return; }
      if (this.game.state === 'serve' || this.game.state === 'play') this.setPaused(!this.game.paused);
    }

    setPaused(paused) {
      this.game.paused = paused;
      if (document.activeElement) document.activeElement.blur();
      this.show(paused ? 'pause' : null);
      this.renderButtons();
    }

    show(name) {
      this.screen = name;
      this.shownAt = performance.now();
      $$('.screen').forEach((el) => { el.hidden = el.dataset.screen !== name; });
      this.render();
      if (name) {
        const focus = $(`.screen[data-screen="${name}"] [data-focus]`);
        if (focus) focus.focus({ preventScroll: true });
      }
    }

    showUpgrade() {
      const g = this.game;
      this.show('upgrade');
      const title = $('#upgrade-title');
      if (title) title.textContent = `Round ${g.round} Complete!`;
      $$('.upgrade-card').forEach((card) => {
        card.classList.remove('is-selected');
        card.disabled = false;
      });
      const p1Status = $('#p1-upgrade-status');
      if (p1Status) {
        p1Status.textContent = 'Choose 1';
        p1Status.classList.remove('is-ready');
      }
      const p2Status = $('#p2-upgrade-status');
      if (p2Status) {
        p2Status.textContent = 'Choose 1';
        p2Status.classList.remove('is-ready');
      }
      this.renderUpgradeKeyHints();
    }

    renderUpgradeKeyHints() {
      const touch = this.settings.get('controls') === 'touch';
      const p1Wasd = this.settings.get('p1Keys') === 'wasd';
      $$('.upgrade-key').forEach((el) => {
        el.hidden = touch;
      });
      if (touch) return;
      const k0l = $('[data-key-for="0-lives"]');
      const k0w = $('[data-key-for="0-wider"]');
      const k0u = $('[data-key-for="0-luck"]');
      if (k0l) k0l.textContent = p1Wasd ? 'A' : '←';
      if (k0w) k0w.textContent = p1Wasd ? 'S' : '↓';
      if (k0u) k0u.textContent = p1Wasd ? 'D' : '→';

      const k1l = $('[data-key-for="1-lives"]');
      const k1w = $('[data-key-for="1-wider"]');
      const k1u = $('[data-key-for="1-luck"]');
      if (k1l) k1l.textContent = p1Wasd ? '←' : 'A';
      if (k1w) k1w.textContent = p1Wasd ? '↓' : 'S';
      if (k1u) k1u.textContent = p1Wasd ? '→' : 'D';
    }

    chooseUpgrade(player, upgrade) {
      if (this.game.state !== 'upgrade') return;
      const ok = this.game.chooseUpgrade(player, upgrade);
      if (ok) {
        this.audio.unlock();
        this.audio.upgrade();
        const section = $(`.upgrade-player-section[data-player="${player}"]`);
        if (section) {
          section.querySelectorAll('.upgrade-card').forEach((card) => {
            if (card.dataset.upgrade === upgrade) {
              card.classList.add('is-selected');
            } else {
              card.disabled = true;
            }
          });
          const status = $(`#p${player + 1}-upgrade-status`);
          if (status) {
            status.textContent = 'Ready ✓';
            status.classList.add('is-ready');
          }
        }
      }
    }

    showGameOver() {
      const g = this.game;
      const best = this.settings.getBest(g.startLives);
      const isBest = g.score > g.bestAtStart;
      this.show('over');
      $('#over-who').textContent = `Round ${g.round} · Player ${g.loser + 1} missed`;
      $('#over-who').dataset.player = g.loser + 1;
      $('#over-best').textContent = best;
      $('#over-newbest').hidden = !isBest;
      $('#over-lives').textContent = g.startLives ? `Best with ${g.startLives} ${g.startLives === 1 ? 'life' : 'lives'}` : 'Best score';

      // Count the final score up.
      const el = $('#over-score');
      clearInterval(this.countTimer);
      const began = performance.now();
      const duration = Math.min(800, 120 + g.score * 25);
      const step = () => {
        const k = Math.min(1, (performance.now() - began) / duration);
        el.textContent = Math.round(g.score * k);
        if (k >= 1) clearInterval(this.countTimer);
      };
      el.textContent = '0';
      this.countTimer = setInterval(step, 32);
      step();
    }

    toggleFullscreen() {
      CP.fullscreen.toggle().catch(() => {
        const addable = /iPhone|iPad|iPod/.test(navigator.userAgent) && window.top === window;
        this.toast(addable
          ? 'Fullscreen isn’t available here. Use Share, then Add to Home Screen.'
          : 'This browser view doesn’t allow fullscreen.');
      });
    }

    toggleSound() {
      this.settings.set('sound', !this.settings.get('sound'));
      this.toast(this.settings.get('sound') ? 'Sound on' : 'Sound off');
    }

    toast(message) {
      const el = $('#toast');
      el.textContent = message;
      el.hidden = false;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
    }

    /** Sync every label and toggle with the current settings. */
    render() {
      const s = this.settings;
      const touch = s.get('controls') === 'touch';
      $$('[data-setting]').forEach((el) => {
        const name = el.dataset.setting;
        let current = s.get(name);
        if (name === 'sound') current = current ? 'on' : 'off';
        el.setAttribute('aria-pressed', String(current === el.dataset.value));
      });
      $('#row-keys').hidden = touch;
      const lives = s.get('lives');
      $('#lives-value').textContent = lives;
      $('[data-lives="-1"]').disabled = lives <= CP.CONFIG.lives.min;
      $('[data-lives="1"]').disabled = lives >= CP.CONFIG.lives.max;
      $('#lives-note').textContent = this.game.state !== 'menu' && this.game.startLives !== lives
        ? 'Applies from the next game'
        : lives === 0 ? 'One miss ends the game' : `Each player can miss ${lives} ${lives === 1 ? 'time' : 'times'}`;

      const roundLen = s.get('roundLength') || 15;
      const roundValEl = $('#round-value');
      if (roundValEl) roundValEl.textContent = roundLen;
      const decBtn = $('[data-round-step="-5"]');
      if (decBtn) decBtn.disabled = roundLen <= (CP.CONFIG.round ? CP.CONFIG.round.minHits : 5);
      const incBtn = $('[data-round-step="5"]');
      if (incBtn) incBtn.disabled = roundLen >= (CP.CONFIG.round ? CP.CONFIG.round.maxHits : 50);
      const roundNoteEl = $('#round-note');
      if (roundNoteEl) {
        roundNoteEl.textContent = this.game.state !== 'menu' && this.game.hitsPerRound !== roundLen
          ? 'Applies from the next game'
          : `${roundLen} bounces to clear a round`;
      }

      for (const player of [0, 1]) {
        const where = player === 0 ? 'bottom' : 'top';
        const hint = touch ? `Tap the ${where} half` : `${s.scheme(player).label} keys`;
        $$(`[data-hint="${player}"]`).forEach((el) => { el.textContent = hint; });
      }
      $$('.keys-only').forEach((el) => { el.hidden = touch; });
      this.renderUpgradeKeyHints();
      this.renderButtons();
    }

    renderButtons() {
      const g = this.game;
      const playing = g.state === 'serve' || g.state === 'play';
      const pause = $('#btn-pause');
      pause.hidden = !playing;
      pause.classList.toggle('is-paused', g.paused);
      pause.setAttribute('aria-label', g.paused ? 'Resume' : 'Pause');
      const fs = $('#btn-fullscreen');
      fs.classList.toggle('is-full', CP.fullscreen.active);
      fs.setAttribute('aria-label', CP.fullscreen.active ? 'Exit fullscreen' : 'Enter fullscreen');
      fs.title = `${fs.getAttribute('aria-label')} (F)`;
    }
  }

  CP.UI = UI;
})(window.CP);
