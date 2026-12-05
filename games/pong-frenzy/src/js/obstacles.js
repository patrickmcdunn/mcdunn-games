/*
 * Drifting shapes. Each one is a convex outline grown by a corner radius, so the
 * rounded corners you see are exactly what the ball bounces off.
 *
 * To add a shape, push to CP.SHAPES with points listed clockwise on screen
 * (two points make a pill).
 */
(function (CP) {
  const { clamp, rand, TAU } = CP.util;

  const regular = (sides, radius, turn = 0) => Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * TAU;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });

  const SHAPES = [
    { id: 'block', color: '#8f7bff', corner: 18, points: [[-32, -24], [32, -24], [32, 24], [-32, 24]] },
    { id: 'pill', color: '#3d9bff', corner: 23, points: [[-40, 0], [40, 0]] },
    { id: 'triangle', color: '#c15cff', corner: 18, points: regular(3, 44, -Math.PI / 2) },
    { id: 'diamond', color: '#27e0c0', corner: 16, points: [[0, -44], [36, 0], [0, 44], [-36, 0]] },
    { id: 'hexagon', color: '#6f86ff', corner: 14, points: regular(6, 42) }
  ];

  for (const shape of SHAPES) {
    const pts = shape.points;
    // Furthest reach from the centre, for quick rejection and off-screen checks.
    shape.reach = Math.max(...pts.map(([x, y]) => Math.hypot(x, y))) + shape.corner;
    shape.edges = pts.map(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      return { ax, ay, dx, dy, len, nx: dy / len, ny: -dx / len };
    });
  }

  class Obstacle {
    constructor(shape, lane, x, y, vx = 0, isStatic = true) {
      this.shape = shape;
      this.lane = lane;
      this.x = x;
      this.baseY = y;
      this.y = y;
      this.vx = vx;
      this.isStatic = isStatic;
      this.angle = rand(TAU);
      this.spin = isStatic ? 0 : rand(0.25, 0.7) * (Math.random() < 0.5 ? -1 : 1);
      this.age = 0;
      this.phase = rand(TAU);
      this.flash = 0;
      this.cooldown = 0;
      this.bump = new CP.Spring(420, 15, 0);
    }

    /** True once it has drifted fully off the far side. Fixed shapes never leave. */
    get gone() {
      if (this.isStatic) return false;
      const reach = this.shape.reach;
      return this.vx > 0 ? this.x - reach > CP.CONFIG.field.width : this.x + reach < 0;
    }

    update(dt) {
      this.age += dt;
      if (!this.isStatic) {
        this.x += this.vx * dt;
        this.y = this.baseY + Math.sin(this.age * 0.9 + this.phase) * CP.CONFIG.obstacle.bob;
        this.angle += this.spin * dt;
      }
      this.flash = Math.max(0, this.flash - dt * 3.5);
      this.cooldown = Math.max(0, this.cooldown - dt);
      this.bump.update(dt);
    }

    hit() {
      this.flash = 1;
      this.cooldown = 0.08;
      this.bump.kick(2.6);
    }

    /**
     * Overlap test against a circle. Returns null, or the outward normal and how
     * far the circle has to move along it to be clear.
     */
    contact(px, py, r) {
      const ox = px - this.x, oy = py - this.y;
      const limit = r + this.shape.corner;
      if (ox * ox + oy * oy > (this.shape.reach + r) ** 2) return null;

      // Work in the shape's own frame.
      const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
      const x = ox * cos + oy * sin;
      const y = -ox * sin + oy * cos;

      const edges = this.shape.edges;
      let inside = edges.length > 2;
      let side = null, sideDistance = -Infinity;
      let nearest = Infinity, qx = 0, qy = 0, edge = edges[0];
      for (const e of edges) {
        const signed = (x - e.ax) * e.nx + (y - e.ay) * e.ny;
        if (signed > 0) inside = false;
        if (signed > sideDistance) { sideDistance = signed; side = e; }
        const t = clamp(((x - e.ax) * e.dx + (y - e.ay) * e.dy) / (e.len * e.len), 0, 1);
        const cx = e.ax + e.dx * t, cy = e.ay + e.dy * t;
        const d = Math.hypot(x - cx, y - cy);
        if (d < nearest) { nearest = d; qx = cx; qy = cy; edge = e; }
      }

      let nx, ny, depth;
      if (inside) {
        nx = side.nx; ny = side.ny; depth = limit - sideDistance;
      } else {
        if (nearest >= limit) return null;
        if (nearest > 1e-6) { nx = (x - qx) / nearest; ny = (y - qy) / nearest; }
        else { nx = edge.nx; ny = edge.ny; }
        depth = limit - nearest;
      }
      return { nx: nx * cos - ny * sin, ny: nx * sin + ny * cos, depth };
    }
  }

  const getShapeById = (id) => SHAPES.find((s) => s.id === id) || SHAPES[0];

  function getRoundTopography(round, fieldWidth, fieldHeight) {
    if (round <= 1) return []; // Round 1 is always empty of shapes

    const W = fieldWidth;
    const H = fieldHeight;
    // Layout sequence loops every 6 rounds with variations
    const cycle = ((round - 2) % 6) + 2;

    const layouts = {
      2: [
        { shapeId: 'pill', x: W * 0.26, y: H * 0.5, angle: 0 },
        { shapeId: 'pill', x: W * 0.74, y: H * 0.5, angle: 0 }
      ],
      3: [
        { shapeId: 'block', x: W * 0.28, y: H * 0.4, angle: 0.2 },
        { shapeId: 'diamond', x: W * 0.72, y: H * 0.6, angle: 0 }
      ],
      4: [
        { shapeId: 'triangle', x: W * 0.5, y: H * 0.35, angle: Math.PI },
        { shapeId: 'hexagon', x: W * 0.25, y: H * 0.65, angle: 0 },
        { shapeId: 'hexagon', x: W * 0.75, y: H * 0.65, angle: 0 }
      ],
      5: [
        { shapeId: 'diamond', x: W * 0.5, y: H * 0.34, angle: 0 },
        { shapeId: 'diamond', x: W * 0.5, y: H * 0.66, angle: 0 },
        { shapeId: 'pill', x: W * 0.22, y: H * 0.5, angle: Math.PI / 2 },
        { shapeId: 'pill', x: W * 0.78, y: H * 0.5, angle: Math.PI / 2 }
      ],
      6: [
        { shapeId: 'block', x: W * 0.28, y: H * 0.37, angle: 0 },
        { shapeId: 'block', x: W * 0.72, y: H * 0.37, angle: 0 },
        { shapeId: 'hexagon', x: W * 0.28, y: H * 0.63, angle: Math.PI / 6 },
        { shapeId: 'hexagon', x: W * 0.72, y: H * 0.63, angle: Math.PI / 6 }
      ],
      7: [
        { shapeId: 'triangle', x: W * 0.24, y: H * 0.36, angle: Math.PI / 4 },
        { shapeId: 'triangle', x: W * 0.76, y: H * 0.36, angle: -Math.PI / 4 },
        { shapeId: 'diamond', x: W * 0.5, y: H * 0.35, angle: 0 },
        { shapeId: 'pill', x: W * 0.5, y: H * 0.65, angle: 0 },
        { shapeId: 'block', x: W * 0.24, y: H * 0.64, angle: 0 },
        { shapeId: 'block', x: W * 0.76, y: H * 0.64, angle: 0 }
      ]
    };

    const specs = layouts[cycle] || layouts[2];
    return specs.map((spec, i) => {
      const shape = getShapeById(spec.shapeId);
      const obs = new Obstacle(shape, i, spec.x, spec.y, 0, true);
      obs.angle = spec.angle !== undefined ? spec.angle : rand(TAU);
      return obs;
    });
  }

  /**
   * A fresh random arrangement for a versus game. Uses a small set of curated,
   * co-op-style layouts: a couple of shapes near the center line, never cluttered
   * and never blocking the serve spot.
   */
  function getVersusTopography(fieldWidth, fieldHeight) {
    const W = fieldWidth;
    const H = fieldHeight;
    const layouts = [
      [
        { shapeId: 'pill', x: W * 0.26, y: H * 0.5, angle: 0 },
        { shapeId: 'pill', x: W * 0.74, y: H * 0.5, angle: 0 }
      ],
      [
        { shapeId: 'diamond', x: W * 0.28, y: H * 0.5, angle: 0 },
        { shapeId: 'diamond', x: W * 0.72, y: H * 0.5, angle: 0 }
      ],
      [
        { shapeId: 'block', x: W * 0.28, y: H * 0.42, angle: 0 },
        { shapeId: 'block', x: W * 0.72, y: H * 0.58, angle: 0 }
      ],
      [
        { shapeId: 'hexagon', x: W * 0.5, y: H * 0.38, angle: 0 },
        { shapeId: 'hexagon', x: W * 0.5, y: H * 0.62, angle: 0 }
      ],
      [
        { shapeId: 'triangle', x: W * 0.3, y: H * 0.5, angle: -Math.PI / 2 },
        { shapeId: 'triangle', x: W * 0.7, y: H * 0.5, angle: Math.PI / 2 }
      ],
      [
        { shapeId: 'pill', x: W * 0.5, y: H * 0.35, angle: 0 },
        { shapeId: 'block', x: W * 0.5, y: H * 0.65, angle: 0 }
      ]
    ];
    const specs = layouts[Math.floor(Math.random() * layouts.length)];
    return specs.map((spec, i) => {
      const shape = getShapeById(spec.shapeId);
      const obs = new Obstacle(shape, i, spec.x, spec.y, 0, true);
      obs.angle = spec.angle;
      return obs;
    });
  }

  Object.assign(CP, { SHAPES, Obstacle, getRoundTopography, getVersusTopography });
})(window.CP);
