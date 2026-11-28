/* Tunable constants. All distances are in field units (the field is 600 wide). */
window.CP = window.CP || {};

CP.CONFIG = {
  field: { width: 600, minHeight: 1000, maxHeight: 1300 },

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
    maxSpeed: 1150,
    speedCurve: 42,     // bounces needed to cover ~63% of the speed range
    maxBounceAngle: Math.PI / 3,
    minVertical: 0.45,  // smallest vertical share of the direction vector
    maxBalls: 3,
    arrivalGap: 0.6     // seconds kept between two balls reaching one paddle
  },

  serve: { first: 1.15, again: 1.35 },

  bubble: {
    radius: 34,
    band: [0.2, 0.8],   // central 60% of the field height
    min: 1,             // never fewer than this on the field
    firstDelay: 0.6,
    delay: [0.7, 1.8],  // pause before each extra bubble
    lifetime: 13,
    armTime: 0.3,
    // [score reached, bubbles allowed at once]
    caps: [[0, 3], [15, 4], [35, 5]]
  },

  obstacle: {
    lanes: [0.4, 0.6],  // heights (share of the field) the shapes drift along
    speed: [55, 95],
    bob: 14,
    firstDelay: 1.5,
    delay: [1.5, 4],
    // [score reached, shapes allowed at once]; at most one per lane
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
