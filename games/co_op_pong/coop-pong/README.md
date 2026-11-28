# Cooperative Pong

Two players, two paddles, one shared score. Plain HTML, CSS and JavaScript with a canvas
renderer and synthesised sound. No runtime dependencies.

## Run it

Open `dist/coop-pong.html` in a browser, or upload that one file to any static web host.

For development, edit the files in `src/` and open `src/index.html`. After editing, run:

    python3 build.py               # rebuilds dist/ (and src/index.html from src/body.html)
    python3 tests/test.py          # browser tests; needs Python Playwright with Chromium

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Player 1 (bottom) | A / D | Tap or drag in the bottom half |
| Player 2 (top) | Left / Right arrows | Tap or drag in the top half |
| Start, play again | Space or Enter | Buttons |
| Pause | P or Esc | Pause button |
| Restart | R | Pause menu or game over screen |
| Fullscreen | F | Fullscreen button |
| Mute | M | Settings |

Settings can swap which player gets which keys, set 0 to 9 starting lives, turn sound off
and reduce shake and flashes.

## Rules as implemented

- Score counts paddle bounces. Shield saves do not count.
- Every missed ball costs that player a life, including a ball created by Split. A miss with
  no lives left ends the game.
- Shield gives each player one save and is used before a life. It does not stack.
- There is always at least one bubble. Up to three at first, four from 15 bounces and five
  from 35. They appear in the middle 60% of the field's height.
- Rounded shapes drift across the middle in two lanes (one at first, two from 8 bounces).
  Balls and ghost balls bounce off them. Shape bounces do not score.
- Split sends one ball toward each player, to a maximum of three balls. When a ball bounces,
  its pace is trimmed if needed so two balls are less likely to reach one paddle together.
- Best score is stored in the browser, separately for each starting-lives value.

## Code map

| File | Responsibility |
| --- | --- |
| `src/js/config.js` | Tunable numbers: speeds, sizes, spawn timing |
| `src/js/modifiers.js` | Modifier registry: one entry per bubble type |
| `src/js/game.js` | Rules and state; emits events, knows nothing about the screen |
| `src/js/physics.js` | Sub-stepped ball movement and collisions |
| `src/js/obstacles.js` | Drifting shapes: outlines, motion, rounded-corner collision |
| `src/js/entities.js` | Paddle, ball, bubble, ghost |
| `src/js/juice.js` | Maps game events to effects, sound and vibration |
| `src/js/effects.js` | Particles, shake, flash, slow motion |
| `src/js/audio.js` | Web Audio synth sounds |
| `src/js/renderer.js` | Canvas drawing |
| `src/js/input.js`, `fullscreen.js` | Keyboard, touch, fullscreen |
| `src/js/ui.js`, `src/body.html`, `src/styles.css` | Menus and buttons |
| `src/js/settings.js` | Saved settings and best scores |
| `src/js/main.js` | Startup, sizing, frame loop |

## Adding a modifier

Add a block to `src/js/modifiers.js`. It then spawns, draws and plays automatically.

```js
Modifiers.register({
  id: 'turbo', name: 'Turbo', color: '#ffffff',
  duration: 4, speedScale: 1.6,           // timed, field-wide effect
  icon(c) { c.beginPath(); c.arc(0, 0, 0.5, 0, Math.PI * 2); c.stroke(); },
  sound(a) { a.tone({ type: 'square', from: 300, to: 1200, dur: 0.2 }); }
});
```

For an instant effect, leave out `duration` and write `apply(game, ball)`.

## Fonts

Monoton and Chakra Petch (SIL Open Font License 1.1) are embedded in `src/fonts.css`.
