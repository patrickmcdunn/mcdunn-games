/* Thin wrapper over the standard and WebKit-prefixed Fullscreen APIs. */
(function (CP) {
  const root = () => document.documentElement;
  const element = () => document.fullscreenElement || document.webkitFullscreenElement || null;

  const fullscreen = {
    get active() { return !!element(); },
    get supported() {
      const enabled = document.fullscreenEnabled || document.webkitFullscreenEnabled;
      return !!(enabled && (root().requestFullscreen || root().webkitRequestFullscreen));
    },
    /** Must be called from a click or key press. Rejects if the browser refuses. */
    toggle() {
      try {
        if (element()) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          return Promise.resolve(exit.call(document));
        }
        if (!this.supported) return Promise.reject(new Error('unsupported'));
        const request = root().requestFullscreen || root().webkitRequestFullscreen;
        return Promise.resolve(request.call(root(), { navigationUI: 'hide' }));
      } catch (e) {
        return Promise.reject(e);
      }
    },
    onChange(fn) {
      document.addEventListener('fullscreenchange', fn);
      document.addEventListener('webkitfullscreenchange', fn);
    }
  };

  CP.fullscreen = fullscreen;
})(window.CP);
