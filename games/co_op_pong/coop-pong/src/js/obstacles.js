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
    constructor(shape, lane, x, y, vx) {
      this.shape = shape;
      this.lane = lane;
      this.x = x;
      this.baseY = y;
      this.y = y;
      this.vx = vx;
      this.angle = rand(TAU);
      this.spin = rand(0.25, 0.7) * (Math.random() < 0.5 ? -1 : 1);
      this.age = 0;
      this.phase = rand(TAU);
      this.flash = 0;
      this.cooldown = 0;
      this.bump = new CP.Spring(420, 15, 0);
    }

    /** True once it has drifted fully off the far side. */
    get gone() {
      const reach = this.shape.reach;
      return this.vx > 0 ? this.x - reach > CP.CONFIG.field.width : this.x + reach < 0;
    }

    update(dt) {
      this.age += dt;
      this.x += this.vx * dt;
      this.y = this.baseY + Math.sin(this.age * 0.9 + this.phase) * CP.CONFIG.obstacle.bob;
      this.angle += this.spin * dt;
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

  Object.assign(CP, { SHAPES, Obstacle });
})(window.CP);
