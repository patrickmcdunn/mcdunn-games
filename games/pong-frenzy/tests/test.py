#!/usr/bin/env python3
"""Browser tests for the built game.  Run: python3 build.py && python3 tests/test.py [screenshot_dir]"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
URL = (ROOT / "dist" / "pong-frenzy.html").as_uri()
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"))


def open_page(browser, errors, **kw):
    ctx = browser.new_context(**kw)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type in ("error", "warning") and "willReadFrequently" not in m.text and errors.append(m.text))
    page.goto(URL)
    page.wait_for_function("window.CP && CP.app")
    page.evaluate("document.fonts.ready")
    return ctx, page


# Helpers that run inside the page: drive the simulation directly, much faster than real time.
SIM = """
window.sim = {
  follow(g) {
    // Put each paddle under the most urgent ball heading its way.
    g.paddles.forEach((p) => {
      const inbound = g.balls.filter((b) => b.dy * p.ny < 0)
        .sort((a, b) => Math.abs(a.y - p.y) - Math.abs(b.y - p.y));
      if (inbound[0]) { p.x = Math.max(p.width / 2, Math.min(600 - p.width / 2, inbound[0].x)); p.target = null; }
    });
  },
  run(g, seconds, follow, dt = 1 / 60) {
    for (let t = 0; t < seconds; t += dt) { if (follow) sim.follow(g); g.update(dt, dt, [0, 0]); }
  },
  fresh(lives = 0) {
    const a = CP.app; CP.CONFIG.bubble.min = 1; a.settings.set('lives', lives); a.ui.start('coop'); a.game.paused = false;
    sim.run(a.game, 1.5, false); return a.game;
  },
  quiet(g) {
    // No bubbles or shapes, for tests that need a predictable field.
    CP.CONFIG.bubble.min = 0; g.bubbleTimer = 1e9; g.obstacleTimer = 1e9; g.bubbles = []; g.obstacles = [];
  },
  freeze() { CP.app.game.paused = true; }
};
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    errors = []

    # ---------------- desktop ----------------
    ctx, page = open_page(browser, errors, viewport={"width": 1280, "height": 800})
    page.add_script_tag(content=SIM)
    check("desktop defaults to keyboard controls", page.evaluate("CP.app.settings.get('controls')") == "keys")
    check("lives default to 0", page.evaluate("CP.app.settings.get('lives')") == 0)
    box = page.locator("#field").bounding_box()
    check("field is portrait and fits window", box["height"] > box["width"] and box["height"] <= 800.5, str(box))
    check("fullscreen button visible", page.locator("#btn-fullscreen").is_visible())
    shot(page, "desktop-menu")

    page.click("text=Settings")
    page.click("[data-lives='1']"); page.click("[data-lives='1']")
    check("lives stepper", page.evaluate("CP.app.settings.get('lives')") == 2)
    page.click("[data-setting='p1Keys'][data-value='arrows']")
    check("key assignment swaps", page.evaluate("[CP.app.settings.scheme(0).left, CP.app.settings.scheme(1).left]") == ["ArrowLeft", "KeyA"])
    page.click("[data-setting='p1Keys'][data-value='wasd']")
    shot(page, "desktop-settings")
    page.click("[data-action='done']")
    page.reload(); page.wait_for_function("window.CP && CP.app"); page.add_script_tag(content=SIM)
    check("settings persist", page.evaluate("CP.app.settings.get('lives')") == 2)
    page.evaluate("CP.app.settings.set('lives', 0)")

    page.keyboard.press("Space")
    page.wait_for_timeout(100)
    check("Space starts a game", page.evaluate("CP.app.game.state") == "serve")
    before = page.evaluate("CP.app.game.paddles.map(p => p.x)")
    page.keyboard.down("a"); page.keyboard.down("ArrowRight"); page.wait_for_timeout(200)
    page.keyboard.up("a"); page.keyboard.up("ArrowRight")
    after = page.evaluate("CP.app.game.paddles.map(p => p.x)")
    check("A moves P1 left, Right moves P2 right", after[0] < before[0] - 80 and after[1] > before[1] + 80, f"{before} -> {after}")
    page.keyboard.down("a"); page.keyboard.down("d"); page.wait_for_timeout(120)
    x1 = page.evaluate("CP.app.game.paddles[0].x"); page.wait_for_timeout(100)
    x2 = page.evaluate("CP.app.game.paddles[0].x"); page.keyboard.up("a"); page.keyboard.up("d")
    check("last pressed key wins", x2 > x1, f"{x1:.0f}->{x2:.0f}")
    page.mouse.click(box["x"] + 20, box["y"] + box["height"] - 30)
    check("clicks ignored in keyboard mode", page.evaluate("CP.app.game.paddles[0].target") is None)
    page.keyboard.press("p")
    check("P pauses", page.evaluate("CP.app.game.paused") and page.locator("[data-screen='pause']").is_visible())
    shot(page, "desktop-pause")
    page.keyboard.press("Escape")
    check("Esc resumes", not page.evaluate("CP.app.game.paused"))

    page.click("#btn-fullscreen"); page.wait_for_timeout(300)
    fs_on = page.evaluate("!!document.fullscreenElement")
    page.click("#btn-fullscreen"); page.wait_for_timeout(300)
    check("fullscreen enters and exits", fs_on and not page.evaluate("!!document.fullscreenElement"))

    # ---- versus ----
    r = page.evaluate("""() => {
      const a = CP.app, g = a.game;
      a.ui.start('versus');
      const out = {
        mode: g.mode,
        scores: g.scores.slice(),
        games: g.games.slice(),
        pointsToWin: g.pointsToWin,
        gamesToWin: g.gamesToWin,
        balls: g.balls.length,
        lives: g.paddles.map((p) => p.lives),
        hasShapes: g.obstacles.length >= 2
      };
      // Modifier bubbles appear on both sides, as in co-op.
      g.sideCooldown = [0, 0]; g.bubbles = []; g.fillBubbles();
      out.bubbles = g.bubbles.length;
      // A miss scores for the opponent and re-serves.
      g.bubbles = []; g.effects = [];
      g.scores = [0, 0]; g.games = [0, 0]; g.winner = null; g.gameNumber = 1;
      g.serve(0, 0.05);
      g.miss(g.balls[0], g.paddles[0]);
      out.afterMiss = g.scores.slice();
      // First to 3 points takes a game; the match continues with a new layout.
      g.scores = [2, 2];
      g.miss(g.balls[0], g.paddles[0]);
      out.gameScores = g.scores.slice();
      out.gamesAfterGame = g.games.slice();
      out.winnerAfterGame = g.winner;
      out.stateAfterGame = g.state;
      sim.run(g, 2, false);
      out.nextGame = {
        gameNumber: g.gameNumber, scores: g.scores.slice(), state: g.state,
        hasShapes: g.obstacles.length >= 2
      };
      // First to 2 games wins the match.
      g.scores = [2, 2]; g.games = [1, 1]; g.winner = null; g.gameNumber = 3;
      g.roundWinner = null;
      g.serve(0, 0.05);
      g.miss(g.balls[0], g.paddles[0]);
      out.matchWinner = g.winner;
      out.matchGames = g.games.slice();
      sim.run(g, 2, false);
      out.state = g.state;
      sim.freeze();
      return out;
    }""")
    check("versus: best-of-three, bubbles and shapes, first to 3 points / 2 games",
          r == {"mode": "versus", "scores": [0, 0], "games": [0, 0], "pointsToWin": 3,
                "gamesToWin": 2, "balls": 1, "lives": [0, 0], "hasShapes": True, "bubbles": 2,
                "afterMiss": [0, 1], "gameScores": [2, 3], "gamesAfterGame": [0, 1],
                "winnerAfterGame": None, "stateAfterGame": "dying",
                "nextGame": {"gameNumber": 2, "scores": [0, 0], "state": "serve", "hasShapes": True},
                "matchWinner": 1, "matchGames": [1, 2], "state": "over"}, str(r))
    check("versus: over screen shows winner and games won",
          page.inner_text("#over-title") == "MATCH OVER" and "PLAYER 2 WINS" in page.inner_text("#over-who")
          and page.inner_text("#over-score") == "1 – 2"
          and page.inner_text("#over-label") == "GAMES WON")

    # ---- rules ----
    r = page.evaluate("""() => {
      const g = sim.fresh(0);
      sim.quiet(g);
      sim.run(g, 120, true);
      const r = {state: g.state, score: g.score, speed: g.ballSpeed()};
      sim.freeze(); return r;
    }""")
    check("2 min perfect rally, no tunnelling, speed rises", r["state"] == "play" and r["score"] > 80 and r["speed"] > 900, str(r))

    r = page.evaluate("""() => {
      let misses = 0, bounces = 0, activations = {};
      let shapeHits = 0, overlaps = 0, longest = 0, fewest = 99, most = 0, frames = 0;
      for (let n = 0; n < 60; n++) {
        const g = sim.fresh(0);
        const orig = g.activate.bind(g);
        if (!g._wrapped) { g._wrapped = true; g.activate = (d, b, bb) => { activations[d.id] = (activations[d.id] || 0) + 1; return orig(d, b, bb); }; }
        else { g.activate = ((prev) => prev)(g.activate); }
        g.score = n * 2;
        const canSplit = CP.Modifiers.byId.split.canSpawn;
        CP.Modifiers.byId.split.canSpawn = () => false;
        const dt = [1/30, 1/60, 1/144][n % 3];
        if (n === 0) g.events.on('obstacleHit', () => shapeHits++);
        const since = new Map();
        for (let t = 0; t < 45 && g.state !== 'dying'; t += dt) {
          sim.follow(g); g.update(dt, dt, [0, 0]);
          if (g.state !== 'play') continue;
          frames++;
          fewest = Math.min(fewest, g.bubbles.length); most = Math.max(most, g.bubbles.length);
          for (const b of g.balls) {
            // Seconds since this ball was last near either paddle.
            const near = Math.min(b.y, g.height - b.y) < 120;
            const idle = near ? 0 : (since.get(b) || 0) + dt;
            since.set(b, idle); longest = Math.max(longest, idle);
            if (!b.phasing && g.obstacles.some(o => (o.contact(b.x, b.y, b.r) || {depth: 0}).depth > 6)) overlaps++;
          }
        }
        CP.Modifiers.byId.split.canSpawn = canSplit;
        if (g.state !== 'play' && g.state !== 'serve') misses++;
        bounces += g.score - n * 2;
      }
      sim.freeze();
      return {misses, bounces, activations, shapeHits, overlaps, longest: +longest.toFixed(1), fewest, most, frames};
    }""")
    check("45 min of modifier chaos at 30/60/144 fps: no ball slips past a tracking paddle", r["misses"] == 0, str(r))
    check("shapes get hit, never swallow or trap a ball", r["shapeHits"] > 200 and r["overlaps"] < r["frames"] * 0.001 and r["longest"] < 8, str({k: r[k] for k in ("shapeHits", "overlaps", "frames", "longest")}))
    check("bubble count stays between 1 and 5 during play", r["fewest"] >= 1 and 3 <= r["most"] <= 5, f"{r['fewest']}..{r['most']}")
    check("every non-split modifier triggered naturally", len(r["activations"]) >= 11, str(sorted(r["activations"])))

    r = page.evaluate("""() => {
      const out = {};
      for (const d of CP.Modifiers.list) {
        const g = sim.fresh(0);
        sim.quiet(g);
        const ball = g.balls[0];
        ball.y = g.height * 0.15; ball.x = 60;
        const b = g.spawnBubble(d.id);
        b.baseX = 300; b.baseY = g.height / 2; b.age = 1; b.update(0);
        ball.x = b.x; ball.y = b.y + 50; ball.dx = 0; ball.dy = -1;
        const pre = {dy: ball.dy, speed: g.ballSpeed(), width: g.paddles[0].width};
        sim.run(g, 0.1, false);
        const gone = !g.bubbles.includes(b);
        sim.run(g, 0.5, false);
        let ok = gone;
        if (d.id === 'reverse') ok = ok && ball.dy > 0;
        if (d.id === 'speed') ok = ok && g.ballSpeed() > pre.speed * 1.25;
        if (d.id === 'slow') ok = ok && g.ballSpeed() < pre.speed * 0.65;
        if (d.id === 'zigzag') ok = ok && !!ball.zig;
        if (d.id === 'random') ok = ok && Math.abs(ball.dx) > 0.01;
        if (d.id === 'split') ok = ok && g.balls.length === 2 && g.balls[0].dy * g.balls[1].dy < 0;
        if (d.id === 'gravity') ok = ok && Math.abs(ball.gx) > 100;
        if (d.id === 'mini') ok = ok && g.paddles[0].width < pre.width * 0.75;
        if (d.id === 'mega') ok = ok && g.paddles[0].width > pre.width * 1.35;
        if (d.id === 'shield') ok = ok && g.paddles.every(p => p.shield);
        if (d.id === 'ghost') ok = ok && g.ghosts.length === 1;
        if (d.id === 'wild') ok = ok && g.wild;
        sim.run(g, 12, true);
        if (d.duration) ok = ok && g.effects.length === 0;
        if (d.id === 'wild') ok = ok && !g.wild;
        out[d.id] = ok;
      }
      sim.freeze(); return out;
    }""")
    check("all 12 modifiers behave and expire", len(r) == 12 and all(r.values()), str({k: v for k, v in r.items() if not v}))

    r = page.evaluate("""() => {
      const g = sim.fresh(0);
      const out = {caps: [], shapeCaps: []};
      for (const s of [0, 15, 35]) { g.score = s; out.caps.push(g.bubbleCap()); }
      for (const s of [0, 8, 99]) { g.score = s; out.shapeCaps.push(g.obstacleCap()); }
      g.score = 0; g.bubbles = []; g.fillBubbles(); out.instant = g.bubbles.length;
      let min = 99, max = 0, outside = 0;
      for (let i = 0; i < 3000; i++) {
        g.updateBubbles(1/30);
        min = Math.min(min, g.bubbles.length); max = Math.max(max, g.bubbles.length);
        for (const b of g.bubbles) if (b.baseY < g.height * 0.2 || b.baseY > g.height * 0.8) outside++;
      }
      g.score = 50; let shapes = 0, stray = 0, seen = new Set();
      for (let i = 0; i < 6000; i++) {
        g.updateObstacles(1/30); shapes = Math.max(shapes, g.obstacles.length);
        for (const o of g.obstacles) { seen.add(o.shape.id); if (Math.abs(o.y / g.height - 0.5) > 0.12) stray++; }
      }
      Object.assign(out, {min, max, outside, shapes, stray, kinds: seen.size});
      for (let i = 0; i < 10; i++) g.splitBall(g.balls[0]);
      out.balls = g.balls.length;
      sim.freeze(); return out;
    }""")
    check("bubbles: minimum 1, up to 3 then 5, central 60% only; ball cap", r["caps"] == [3, 4, 5] and r["instant"] == 1 and r["min"] >= 1 and r["max"] == 3 and r["outside"] == 0 and r["balls"] == 3, str(r))
    check("shapes: all five drift through the middle, two at most", r["shapeCaps"] == [1, 2, 2] and r["shapes"] == 2 and r["stray"] == 0 and r["kinds"] == 5, str(r))

    r = page.evaluate("""() => {
      const g = sim.fresh(0); sim.quiet(g);
      const place = (id, x, y, vx = 0) => { const o = new CP.Obstacle(CP.SHAPES.find(s => s.id === id), 0, x, y, vx);
        o.angle = 0; o.spin = 0; o.phase = 0; g.obstacles = [o]; return o; };
      const b = g.balls[0], mid = g.height / 2;
      const fire = (x, y, dx, dy) => { b.x = x; b.y = y; b.dx = dx; b.dy = dy; b.gx = 0; b.zig = null; b.phasing = 0; b.rattle = 0; };
      const out = {};
      place('block', 300, mid); fire(300, mid + 130, 0, -1); sim.run(g, 0.3, false);
      out.bounces = b.dy > 0.99 && g.score === 0;
      // The block spans x 250..350 and y -42..42 with an 18-unit corner.
      const o = place('block', 300, mid);
      out.roundCorner = !o.contact(300 + 32 + 23, mid + 24 + 23, 13) && !!o.contact(300 + 32 + 21, mid + 24 + 21, 13);
      out.squareEdge = !!o.contact(300 + 32 + 30, mid, 13) && !o.contact(300 + 32 + 32, mid, 13);
      // Shape driving into the ball against the right wall.
      place('block', 500, mid, 90); fire(586, mid + 5, -0.5, -0.866);
      let stuck = 0;
      for (let i = 0; i < 90; i++) { g.update(1/60, 1/60, [0,0]); if (g.obstacles.some(q => (q.contact(b.x, b.y, b.r) || {depth:0}).depth > 3)) stuck++; }
      out.pinEscapes = stuck < 3 && b.x >= b.r && b.x <= 600 - b.r;
      sim.freeze(); return out;
    }""")
    check("shape collision: reflects, rounded corners are exact, no wall pinning", all(r.values()), str(r))

    r = page.evaluate("""() => {
      const g = sim.fresh(2); sim.quiet(g);
      const log = [];
      const drop = (i) => { if (g.state === 'serve') sim.run(g, 1.6, false);
        const p = g.paddles[i], b = g.balls[0]; p.x = 80; b.x = 500; b.y = p.y + p.ny * 60; b.dx = 0; b.dy = -p.ny; sim.run(g, 0.4, false);
        log.push([g.state, g.paddles[0].lives, g.paddles[1].lives]); };
      drop(0); drop(0); drop(1); drop(0);
      sim.run(g, 2, false); log.push(g.state);
      sim.freeze(); return log;
    }""")
    check("lives are consumed per player, then game ends", r == [["serve", 1, 2], ["serve", 0, 2], ["serve", 0, 1], ["dying", 0, 1], "over"], str(r))

    r = page.evaluate("""() => {
      const g = sim.fresh(0); sim.quiet(g); g.paddles.forEach(p => p.shield = true);
      const p = g.paddles[1], b = g.balls[0];
      const aim = () => { p.x = 80; b.x = 500; b.y = p.y + 60; b.dx = 0; b.dy = -1; };
      aim(); sim.run(g, 0.4, false);
      const first = {state: g.state, shield: p.shield, down: b.dy > 0, score: g.score};
      aim(); sim.run(g, 0.4, false);
      const out = {first, second: g.state}; sim.freeze(); return out;
    }""")
    check("shield saves exactly once and does not score", r["first"] == {"state": "play", "shield": False, "down": True, "score": 0} and r["second"] == "dying", str(r))

    r = page.evaluate("""() => {
      const g = sim.fresh(1); sim.quiet(g); g.splitBall(g.balls[0]);
      const p = g.paddles[0], b = g.balls[0]; p.x = 80; b.x = 500; b.y = p.y - 60; b.dx = 0; b.dy = 1;
      g.balls[1].y = g.height / 2;
      sim.run(g, 0.3, false);
      const out = [g.state, g.balls.length, p.lives]; sim.freeze(); return out;
    }""")
    check("missing one of several balls costs a life, rally continues", r == ["play", 1, 0], str(r))

    # real-time flow to game over, then instant restart
    page.evaluate("""() => { const g = sim.fresh(0); g.score = 23; sim.quiet(g);
      const p = g.paddles[0], b = g.balls[0]; p.x = 70; b.x = 520; b.y = g.height - 200; b.dx = 0; b.dy = 1; }""")
    page.wait_for_selector("[data-screen='over']", state="visible", timeout=8000)
    page.wait_for_timeout(900)
    check("game-over shows score", page.inner_text("#over-score") == "23")
    shot(page, "desktop-gameover")
    page.keyboard.press("r")
    check("R restarts instantly", page.evaluate("[CP.app.game.state, CP.app.game.score]") == ["serve", 0])

    # busy scene for screenshot and timing
    scene = """() => { const g = sim.fresh(2); sim.quiet(g);
      sim.run(g, 14, true); g.score = 29; g.bubbles = [];
      for (const id of ['split','mega','wild','zigzag','gravity']) { g.bubbles.length = 0; const b = g.spawnBubble(id); if (b) b.age = 1; }
      g.splitBall(g.balls[0]); g.activate(CP.Modifiers.byId.gravity, g.balls[0]); g.activate(CP.Modifiers.byId.shield, g.balls[0]);
      g.bubbles = []; for (const id of ['speed','ghost','wild']) { const b = g.spawnBubble(id); if (b) b.age = 1; }
      g.balls.forEach((b, i) => { b.y = g.height * (0.3 + 0.42 * i); b.trail.length = 0; });
      g.obstacles = []; g.spawnObstacle(); g.spawnObstacle(); g.obstacles.forEach((o, i) => { o.x = 150 + 300 * i; });
    }"""
    page.evaluate(scene)
    page.wait_for_timeout(350)
    shot(page, "desktop-play")

    cdp = ctx.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    r = page.evaluate("""() => {
      const a = CP.app, g = a.game; sim.fresh(9); g.score = 40;
      const times = [];
      for (let i = 0; i < 300; i++) {
        if (i % 40 === 0) { a.fx.burst(300, 500, '#ff2e97', 90); a.fx.flash('#ffffff', .2); g.splitBall(g.balls[0]); }
        const t = performance.now();
        sim.follow(g); g.update(1/60, 1/60, [0,0]); a.fx.update(1/60, 1/60); a.renderer.draw(g, a.fx, i/60);
        a.renderer.ctx.getImageData(0,0,1,1);
        times.push(performance.now() - t);
      }
      times.sort((x,y) => x-y); sim.freeze();
      return {median: times[150], p95: times[285]};
    }""")
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    print("INFO frame cost, software canvas, 4x CPU throttle (ms):", {k: round(v, 1) for k, v in r.items()})
    ctx.close()

    # ---------------- phone ----------------
    ctx, page = open_page(browser, errors, viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
    page.add_script_tag(content=SIM)
    check("phone defaults to touch", page.evaluate("CP.app.settings.get('controls')") == "touch")
    box = page.locator("#field").bounding_box()
    check("phone field fills the screen", box["width"] >= 385 and box["height"] >= 835, str(box))
    check("no horizontal overflow", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    shot(page, "phone-menu")
    page.tap("text=Settings"); shot(page, "phone-settings"); page.tap("[data-action='done']")
    page.tap("[data-mode='coop']")
    page.wait_for_timeout(200)
    page.touchscreen.tap(box["x"] + box["width"] * 0.85, box["y"] + box["height"] * 0.7)
    page.touchscreen.tap(box["x"] + box["width"] * 0.2, box["y"] + box["height"] * 0.25)
    page.wait_for_timeout(300)
    xs = page.evaluate("CP.app.game.paddles.map(p => p.x)")
    check("tap moves only that half's paddle to the tapped x", abs(xs[0] - 510) < 25 and abs(xs[1] - 120) < 25, str(xs))

    cdp = ctx.new_cdp_session(page)
    def touch(kind, pts):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for x, y, i in pts]})
    touch("touchStart", [(100, 650, 1)])
    touch("touchStart", [(100, 650, 1), (300, 150, 2)])
    for k in range(1, 11):
        touch("touchMove", [(100 + 20 * k, 650 - 40 * k, 1), (300 - 20 * k, 150, 2)])
    page.wait_for_timeout(300)
    xs = page.evaluate("CP.app.game.paddles.map(p => p.x)")
    touch("touchEnd", [])
    check("two fingers drag independently, even across the middle", abs(xs[0] - 300 / 390 * 600) < 30 and abs(xs[1] - 100 / 390 * 600) < 30, str(xs))
    page.evaluate(scene); page.wait_for_timeout(350); shot(page, "phone-play")
    page.tap("#btn-pause")
    check("pause button works on touch", page.evaluate("CP.app.game.paused"))
    page.tap("[data-action='resume']")
    page.evaluate("() => { const g = sim.fresh(0); g.score = 17; const p = g.paddles[1], b = g.balls[0]; p.x = 80; b.x = 500; b.y = 180; b.dx = 0; b.dy = -1; }")
    page.wait_for_selector("[data-screen='over']", state="visible", timeout=8000); page.wait_for_timeout(900)
    shot(page, "phone-gameover")
    page.tap("[data-action='again']")
    check("tap restarts", page.evaluate("CP.app.game.state") == "serve")
    page.set_viewport_size({"width": 390, "height": 700}); page.wait_for_timeout(200)
    r = page.evaluate("[CP.app.game.height, CP.app.game.paddles[0].y]")
    check("resizing mid-game keeps paddles in place", r[1] == r[0] - 64, str(r))
    ctx.close()

    # ---------------- other shapes ----------------
    for name, w, h in [("small-phone", 320, 568), ("landscape-phone", 844, 390), ("tablet", 820, 1180)]:
        ctx, page = open_page(browser, errors, viewport={"width": w, "height": h}, has_touch=True, is_mobile=True)
        box = page.locator("#field").bounding_box()
        panel = page.locator("[data-screen='menu'] [data-mode='coop']").bounding_box()
        check(f"{name}: field fits and Play is on screen", box["x"] >= -0.5 and box["x"] + box["width"] <= w + 0.5 and box["height"] <= h + 0.5 and panel["y"] + panel["height"] <= h, f"{box} {panel}")
        shot(page, name)
        ctx.close()

    check("no console errors or warnings", not errors, "; ".join(errors[:6]))
    browser.close()

print(f"\n{sum(results)}/{len(results)} checks passed")
sys.exit(0 if all(results) else 1)
