/* Tunable constants. All distances are in field units (the field is 600 wide). */
window.CP = window.CP || {};

CP.CONFIG = {
  field: { width: 600, minHeight: 1000, maxHeight: 1300 },

  round: {
    defaultHits: 15,
    minHits: 5,
    maxHits: 50,
    step: 5,
    hitsPerRound: 15,
    baseStartSpeed: 500,
    speedPerRound: 35,       // base speed ticks up 35 units per round
    intraRoundRamp: 240,     // speed builds over the bounces in each round
    maxSpeed: 1200,
    extraLifeUnlockRound: 2  // Extra Life upgrades unlock after this round is cleared
  },

  paddle: {
    width: 134,
    height: 18,
    inset: 64,          // distance from field edge to paddle centre
    keySpeed: 980,      // units per second
    keyAccel: 16000,
    touchRate: 34,      // how quickly a paddle snaps to a tapped position
    touchMaxSpeed: 5600
  },

  ball: {
    radius: 13,
    startSpeed: 500,
    maxSpeed: 1200,
    speedCurve: 42,
    maxBounceAngle: Math.PI / 3,
    minVertical: 0.45,  // smallest vertical share of the direction vector
    maxBalls: 3,
    arrivalGap: 0.6     // seconds kept between two balls reaching one paddle
  },

  serve: { first: 1.15, again: 1.35 },

  // Versus: best-of-three match. Each game is first to the points target, and the
  // first player to win the required number of games takes the match.
  versus: {
    pointsToWin: 3,
    gamesToWin: 2,
    startSpeed: 500,
    speedPerHit: 16,   // each rally hit speeds the ball up a little
    maxSpeed: 1150
  },

  bubble: {
    radius: 34,
    driftSpeed: [45, 65], // units per second (slow side-to-side drift)
    armTime: 0.4,
    lifetime: 28,         // ample lifetime for calm side-to-side drift
    firstDelay: 1.2,      // initial pause before bubble spawns on a side
    hitPause: 5.0         // pause after 1 bubble gets hit before next one appears on that side
  },

  obstacle: {
    lanes: [0.4, 0.6],  // heights (share of the field) the shapes drift along
    speed: [55, 95],
    bob: 14,
    firstDelay: 1.5,
    delay: [1.5, 4],
    caps: [[0, 1], [8, 2]]
  },

  lives: { min: 0, max: 9 },
  milestoneEvery: 10,
  shieldInset: 16,

  colors: {
    players: ['#19f0ff', '#ff2e97'],
    ink: '#eef2ff',
    background: '#070414'
  }
};
