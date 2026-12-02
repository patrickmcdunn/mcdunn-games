/* Sound effects are synthesised with Web Audio; background music plays from a file. */
(function (CP) {
  const { clamp, rand } = CP.util;
  // Minor pentatonic, so a long rally climbs like a melody.
  const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
  const note = (semi, base = 220) => base * Math.pow(2, semi / 12);

  class Audio {
    constructor(settings) {
      this.settings = settings;
      this.ctx = null;
      this.music = null;
      this.unlocked = false;
      settings.on('change', ({ name }) => {
        if (name === 'sound' || name === 'sfxVolume' || name === 'musicVolume') this.applyVolume();
      });
    }

    /** Browsers only allow audio after a tap or key press; call from those handlers. */
    unlock() {
      this.unlocked = true;
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      try {
        if (!this.ctx) {
          this.ctx = new Ctor();
          this.master = this.ctx.createGain();
          const comp = this.ctx.createDynamicsCompressor();
          comp.threshold.value = -16;
          comp.ratio.value = 6;
          this.master.connect(comp);
          comp.connect(this.ctx.destination);
          this.noiseBuffer = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
          const data = this.noiseBuffer.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
          this.applyVolume();
        }
        if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
        this.startMusic();
      } catch (e) { this.ctx = null; }
    }

    musicSrc() {
      if (CP.MUSIC_DATA) return CP.MUSIC_DATA;
      if (CP.MUSIC_SRC) return CP.MUSIC_SRC;
      return 'assets/Music/fsm-team-ride-that-train.wav';
    }

    startMusic(muted) {
      const mute = muted === undefined ? !this.settings.get('sound') : muted;
      if (this.music) {
        this.music.muted = mute;
        if (this.music.paused) this.music.play().catch(() => {});
        return;
      }
      try {
        const m = new window.Audio(this.musicSrc());
        m.loop = true;
        m.preload = 'auto';
        m.volume = this.musicLevel();
        m.muted = mute;
        this.music = m;
        // Try real playback first; if the browser blocks autoplay, keep the track
        // running silently so the first tap or key can unmute it in place.
        const retryMuted = () => {
          if (this.unlocked || m.muted) return;
          m.muted = true;
          m.play().catch(() => {});
        };
        const playing = m.play();
        if (playing && playing.catch) playing.catch(retryMuted);
      } catch (e) { this.music = null; }
    }

    sfxLevel() {
      return this.settings.get('sound') ? clamp(Number(this.settings.get('sfxVolume')) || 0, 0, 1) : 0;
    }

    musicLevel() {
      const base = this.settings.get('sound') ? clamp(Number(this.settings.get('musicVolume')) || 0, 0, 1) : 0;
      // Keep background music clearly under effects.
      return base * 0.6;
    }

    applyVolume() {
      if (this.master) this.master.gain.value = this.sfxLevel();
      if (this.music) {
        this.music.volume = this.musicLevel();
        this.music.muted = !this.settings.get('sound');
      }
    }

    get ready() { return this.ctx && this.sfxLevel() > 0 && this.ctx.state === 'running'; }

    envelope(gain, start, dur, peak) {
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    }

    tone({ type = 'sine', from = 440, to = null, dur = 0.12, delay = 0, gain = 0.25, vibrato = 0 }) {
      if (!this.ready) return;
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      if (vibrato) {
        const lfo = this.ctx.createOscillator();
        const depth = this.ctx.createGain();
        lfo.frequency.value = vibrato;
        depth.gain.value = from * 0.06;
        lfo.connect(depth); depth.connect(osc.frequency);
        lfo.start(t); lfo.stop(t + dur);
      }
      this.envelope(amp, t, dur, gain);
      osc.connect(amp); amp.connect(this.master);
      osc.start(t); osc.stop(t + dur + 0.02);
    }

    noise({ dur = 0.1, delay = 0, gain = 0.2, freq = 1500, to = null, type = 'bandpass' }) {
      if (!this.ready) return;
      const t = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const amp = this.ctx.createGain();
      src.buffer = this.noiseBuffer;
      filter.type = type;
      filter.frequency.setValueAtTime(freq, t);
      if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
      this.envelope(amp, t, dur, gain);
      src.connect(filter); filter.connect(amp); amp.connect(this.master);
      src.start(t, rand(0, 0.5)); src.stop(t + dur + 0.02);
    }

    paddle(player, score) {
      const step = score % SCALE.length;
      const f = note(SCALE[step], player === 0 ? 220 : 277.18);
      this.tone({ type: 'square', from: f * 2, to: f, dur: 0.11, gain: 0.22 });
      this.tone({ type: 'sine', from: 160, to: 55, dur: 0.14, gain: 0.5 });
      this.noise({ dur: 0.04, freq: 4200, gain: 0.22 });
    }

    wall(speed) {
      const g = clamp(speed / 1100, 0.3, 1);
      this.tone({ type: 'triangle', from: 520, to: 300, dur: 0.06, gain: 0.2 * g });
    }

    bonk() {
      this.tone({ type: 'sine', from: 240, to: 110, dur: 0.13, gain: 0.42 });
      this.tone({ type: 'triangle', from: rand(760, 860), to: 620, dur: 0.09, gain: 0.16 });
    }

    bubbleSpawn() { this.tone({ type: 'sine', from: 520, to: 1040, dur: 0.1, gain: 0.08 }); }

    pop() {
      this.noise({ dur: 0.09, freq: 2400, to: 600, gain: 0.3 });
      this.tone({ type: 'sine', from: 300, to: 900, dur: 0.08, gain: 0.3 });
    }

    serve() { this.tone({ type: 'triangle', from: 440, dur: 0.09, gain: 0.18 }); }
    launch() { this.tone({ type: 'triangle', from: 440, to: 880, dur: 0.16, gain: 0.25 }); }
    click() { this.tone({ type: 'square', from: 660, to: 990, dur: 0.05, gain: 0.1 }); }

    upgrade() {
      this.tone({ type: 'triangle', from: 440, to: 880, dur: 0.18, gain: 0.25 });
      this.tone({ type: 'sine', from: 880, to: 1320, dur: 0.2, delay: 0.08, gain: 0.2 });
    }

    roundComplete() {
      [0, 4, 7, 12, 16, 19].forEach((s, i) => this.tone({ type: 'triangle', from: note(s, 523.25), dur: 0.2, delay: i * 0.07, gain: 0.22 }));
      this.noise({ dur: 0.35, delay: 0.25, freq: 5000, gain: 0.15 });
    }

    shieldSave() {
      this.tone({ type: 'sine', from: 1200, to: 300, dur: 0.35, gain: 0.35 });
      this.noise({ dur: 0.3, freq: 5000, to: 800, gain: 0.25 });
    }

    lifeLost() {
      this.tone({ type: 'sawtooth', from: 330, to: 90, dur: 0.4, gain: 0.28 });
      this.noise({ dur: 0.25, freq: 600, type: 'lowpass', gain: 0.45 });
    }

    milestone() {
      [0, 4, 7, 12, 16].forEach((s, i) => this.tone({ type: 'square', from: note(s, 440), dur: 0.16, delay: i * 0.065, gain: 0.14 }));
      this.noise({ dur: 0.45, delay: 0.26, freq: 7000, gain: 0.12 });
    }

    newBest() {
      [0, 7, 12, 19, 24].forEach((s, i) => this.tone({ type: 'triangle', from: note(s, 392), dur: 0.22, delay: 0.7 + i * 0.09, gain: 0.24 }));
    }

    gameOver() {
      this.noise({ dur: 0.8, freq: 900, to: 60, type: 'lowpass', gain: 0.7 });
      this.tone({ type: 'sine', from: 140, to: 32, dur: 0.8, gain: 0.7 });
      [12, 7, 3, 0].forEach((s, i) => this.tone({ type: 'sawtooth', from: note(s, 196), to: note(s - 1, 196), dur: 0.28, delay: 0.12 + i * 0.16, gain: 0.17 }));
    }
  }

  CP.Audio = Audio;
})(window.CP);
