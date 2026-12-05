# Pong Frenzy

Two players, two paddles, two ways to play: a cooperative survival rally and classic
head-to-head versus. Plain HTML, CSS and JavaScript with a canvas renderer, synthesised sound
effects and looping background music. No runtime dependencies.

## Run it

Open `dist/pong-frenzy.html` in a browser, or upload that one file to any static web host.

For development, edit the files in `src/` and open `src/index.html`. After editing, run:

    python3 build.py               # rebuilds dist/, src/index.html and public/games/pong-frenzy/index.html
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

Settings can swap which player gets which keys, set 0 to 9 starting lives (co-op), adjust round
length (5 to 50 bounces, default 15, co-op), set sound effects and background music volumes, turn
sound off and reduce shake and flashes.

## Modes

Choose a mode from the main menu.

- **Co-op** — the endless team rally. Both players share a bounce score, spend lives when they
  miss, clear rounds and pick upgrades.
- **Versus** — best-of-three Pong. Each game is first to 3 points, and the first player to win
  2 games takes the match. Missed balls score for the opponent, modifier bubbles appear on both
  sides, and each game picks one of a few co-op-style shape layouts around the center line. The
  ball speeds up as a rally grows.

## Rules as implemented

- Co-op operates in rounds (default 15 bounces, configurable in Settings). Difficulty (ball speed)
  ramps up through each round, resets when the round is completed, and ticks up slightly with each new round.
- Co-op score counts total paddle bounces across all rounds. Shield saves do not count.
- Versus is a best-of-three match. Each game is first to 3 points; a ball that leaves the field
  scores a point for the opponent, and the first player to win 2 games wins the match. Each rally
  speeds the ball up, and each game picks one of a few curated shape layouts. Modifier bubbles work
  like co-op, but there are no lives, rounds or upgrades.
- After each round, both players click one upgrade card:
  - Extra Life (+1 life to survive a missed ball); locked until the team beats round 2
  - Wider Paddle (+20% base paddle width)
  - Better Luck (substantially increases positive modifier bubbles and reduces hazards)
- Exactly one modifier bubble appears on each player's side of the court, gently drifting from
  side to side. When a bubble is popped, a 5-second pause elapses before another bubble appears
  on that side, giving players time to read and play around effects rather than rapid-fire clutter.
- In co-op, each round has its own fixed obstacle topography. Round 1 is always clean and empty
  of shapes, scaling up in shape count and layout complexity in subsequent rounds. In versus,
  each game picks one of a few curated 2-shape layouts arranged around the center line.
- Every missed ball costs that player a life, including a ball created by Split. A miss with
  no lives left ends the game.
- Shield gives each player one save and is used before a life. It does not stack.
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
| `src/js/audio.js` | Web Audio synth sounds and background music |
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

## Logo

`src/assets/Logo/Pong Frenzy Logo-White.svg` is the menu wordmark (the black version is kept for
light backgrounds). Its lettering is converted to paths, so the original font is not required.
`build.py` embeds the white logo into the single-file builds.

## Music

`src/assets/Music/fsm-team-ride-that-train.wav` is the original track.
`fsm-team-ride-that-train-16k.wav` is a mono 16 kHz copy used by the game and embedded into the
single-file builds; regenerate it if the track changes. Music starts as soon as the page loads.
Browsers that block autoplay keep the track running muted until the first tap or key press.
