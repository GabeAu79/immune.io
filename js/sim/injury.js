// An injury: a cut tears open in the tissue and pathogens pour in through it.
//
//   shape   : a long crooked rift (c.spine) in the first half of the map, made by a
//             random walk that keeps clear of the vessel, so no two cuts are alike.
//             It is divided into stretches (c.segs). From the middle of each stretch
//             a narrower crack (its funnel) runs to the nearest wall cell of the
//             vessel: that is where its pathogens get into the bloodstream.
//   opening : for RULES.cutOpenTime seconds the cut tears open (c.state 'opening')
//             and nothing comes through. Immune cells standing where it opens are
//             pushed aside, unharmed, to the nearest free ground.
//   flood   : then (c.state 'open') pathogens come in, mostly bacteria. First a big
//             rush (RULES.cutBurst of them over cutBurstTime seconds): these were in the
//             wound already, so they arrive whatever is plugged, even if the cut is
//             sealed at once. After the rush every stretch that is not plugged lets in
//             a few (cutRate), then more and more for as long as the cut stays open
//             (cutLull, cutDouble, cutTough).
//   inflame : while the cut is open, and until the wave is over, the tissue around it
//             is inflamed: immune cells within RULES.inflameRange of the cut do
//             everything RULES.inflameSpeed faster (t.hot, used by Towers.update).
//             There is no other bonus: what comes through the cut pays the usual ATP.
//   plug    : platelets (RULES.plateletCost) plug one stretch and shut its entry point.
//             A plug is washed away after RULES.plateletTime seconds, unless...
//   seal    : ...every stretch is plugged at the same moment. Then the clot holds, the
//             cut is sealed for good (c.state 'sealed'), and the wave can end.
//   healed  : after the wave the scab fades (c.state 'healed') and the cut is gone.
//
//   double  : a double injury opens two cuts at once (Injury.start(g, 2)), each a
//             little smaller (RULES.cutTwinSize) and with a smaller rush of its own
//             (cutTwinBurst). Each is plugged and sealed on its own; the wave ends
//             when both are sealed.
//
// g.cuts holds every cut there is (usually none or one); g.cut is the first of them,
// or null. A pathogen still inside a cut has e.cut: its own route from where it came
// in, along the rift to the funnel, down it and into the vessel.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Injury = (CTD.Injury = {});

  var STEP = 10; // pixels from one point of the rift to the next
  var CLEAR = 62; // the rift keeps this far from the middle of the vessel
  var RIFT = 16, FUNNEL = 9; // half-widths, for what counts as standing on the cut
  var TURNS = [0, 0.4, 0.8, 1.2, 1.6];
  Injury.RIFT = RIFT;
  Injury.FUNNEL = FUNNEL;

  function segDist(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var k = CTD.clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return CTD.dist(px, py, ax + vx * k, ay + vy * k);
  }

  var APART = 46; // two cuts of a double injury are at least this far apart

  function tooNear(cuts, x, y, gap) {
    for (var i = 0; i < cuts.length; i++) if (Injury.clearance(cuts[i], x, y) < gap) return true;
    return false;
  }

  function crosses(a, b, c, d) { // do segments ab and cd cross?
    function side(p, q, r) { return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); }
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  }

  // ---------------------------------------------------------------- the shape

  // One try at a cut. scale: 1, or less to make it smaller when room is hard to find.
  // others: cuts already planned for the same injury, to keep well clear of.
  function attempt(g, rng, scale, others) {
    var R = CTD.RULES, P = CTD.Path, path = g.path;
    var n = R.cutStretches[0] + Math.floor(rng() * (R.cutStretches[1] - R.cutStretches[0] + 1));
    var length = (R.cutLength[0] + rng() * (R.cutLength[1] - R.cutLength[0])) * scale;
    var steps = Math.round(length / STEP / 2);
    var x0 = 30 + rng() * 500, y0 = 30 + rng() * (CTD.H - 60);
    if (P.nearest(path, x0, y0).dist < CLEAR || tooNear(others, x0, y0, APART)) return null;
    var arms = [[], []];

    function free(x, y, own, other) {
      var i;
      if (x < 26 || y < 26 || x > CTD.W - 26 || y > CTD.H - 26) return false;
      if (P.nearest(path, x, y).dist < CLEAR || tooNear(others, x, y, APART)) return false;
      // it must not double back on itself
      for (i = 0; i < own.length - 4; i++) if (CTD.dist(x, y, own[i].x, own[i].y) < 44) return false;
      for (i = 3; i < other.length; i++) if (CTD.dist(x, y, other[i].x, other[i].y) < 44) return false;
      return true;
    }
    function grow(ang, own, other) {
      var x = x0, y = y0;
      for (var i = 0; i < steps; i++) {
        ang += (rng() - 0.5) * 0.55;
        var flip = rng() < 0.5 ? 1 : -1, ok = false;
        for (var k = 0; k < TURNS.length * 2 - 1 && !ok; k++) {
          var a = ang + TURNS[(k + 1) >> 1] * (k % 2 ? flip : -flip);
          var nx = x + Math.cos(a) * STEP, ny = y + Math.sin(a) * STEP;
          if (free(nx, ny, own, other)) { ang = a; x = nx; y = ny; ok = true; }
        }
        if (!ok) return false;
        own.push({ x: x, y: y });
      }
      return true;
    }
    var heading = rng() * Math.PI * 2;
    if (!grow(heading, arms[0], arms[1]) || !grow(heading + Math.PI, arms[1], arms[0])) return null;
    var spine = arms[1].slice().reverse().concat([{ x: x0, y: y0 }], arms[0]);
    var m = spine.length - 1;

    // the stretches, each with a funnel from its middle to the nearest wall cell
    var segs = [], i, k, q;
    for (k = 0; k < n; k++) {
      var a = Math.round(k * m / n), b = Math.round((k + 1) * m / n), j = Math.round((k + 0.5) * m / n);
      var J = spine[j], near = P.nearest(path, J.x, J.y);
      if (near.d < 90 || near.d > path.length * R.cutReachPath || near.dist > R.cutReach) return null;
      var cell = null, best = Infinity;
      for (i = 0; i < g.wall.length; i++) {
        var c = g.wall[i];
        if (Math.abs(c.d - near.d) > 36 || c.d > path.length * R.cutReachPath || c.state !== 'ok' || c.hurt) continue;
        // on the side of the vessel that faces the rift
        if (((J.x - c.x) * -Math.sin(c.ang) + (J.y - c.y) * Math.cos(c.ang)) * c.side <= 0) continue;
        var gap = CTD.dist(J.x, J.y, c.x, c.y);
        if (gap < best) { cell = c; best = gap; }
      }
      if (!cell || best < 26 || best > R.cutReach) return null;
      // its funnel keeps clear of the other cuts, and comes in by a wall cell of its own
      for (q = 1; q <= 6; q++) if (tooNear(others, J.x + (cell.x - J.x) * q / 6, J.y + (cell.y - J.y) * q / 6, 18)) return null;
      for (q = 0; q < others.length; q++) {
        for (i = 0; i < others[q].segs.length; i++) if (CTD.dist(others[q].segs[i].fx, others[q].segs[i].fy, cell.x, cell.y) < 30) return null;
      }
      var seg = { i: k, a: a, b: b, j: j, jx: J.x, jy: J.y, fx: cell.x, fy: cell.y, flen: best, d: cell.d, cell: cell.id, plug: 0, acc: rng() };
      var mid = P.posAt(path, cell.d);
      seg.px = mid.x;
      seg.py = mid.y;
      for (q = 0; q < segs.length; q++) {
        var o = segs[q];
        if (CTD.dist(o.fx, o.fy, seg.fx, seg.fy) < 30) return null; // each has its own way in
        if (crosses({ x: o.jx, y: o.jy }, { x: o.fx, y: o.fy }, J, { x: seg.fx, y: seg.fy })) return null;
      }
      // the funnel must not run back through another part of the rift
      for (i = 0; i < spine.length - 1; i++) {
        if (Math.abs(i - j) < 4 || Math.abs(i + 1 - j) < 4) continue;
        if (crosses(spine[i], spine[i + 1], J, { x: seg.fx, y: seg.fy })) return null;
        if (segDist(spine[i].x, spine[i].y, J.x, J.y, seg.fx, seg.fy) < 20) return null;
      }
      segs.push(seg);
    }
    return { spine: spine, segs: segs, x: spine[m >> 1].x, y: spine[m >> 1].y };
  }

  // A cut for this game: random, but always the same for the same game and wave.
  // o.others: cuts to keep clear of; o.scale: how big (1 = full size).
  Injury.plan = function (g, seed, o) {
    var rng = CTD.makeRng(seed), scale = (o && o.scale) || 1, others = (o && o.others) || [];
    for (var tries = 0; tries < 3000; tries++) {
      var c = attempt(g, rng, tries < 1500 ? scale : scale * 0.8, others);
      if (c) return c;
    }
    return null;
  };

  // How far (x, y) is from the edge of the cut (negative: on it).
  Injury.clearance = function (c, x, y) {
    var best = Infinity, i, sp = c.spine;
    for (i = 0; i < sp.length - 1; i++) best = Math.min(best, segDist(x, y, sp[i].x, sp[i].y, sp[i + 1].x, sp[i + 1].y) - RIFT);
    for (i = 0; i < c.segs.length; i++) {
      var s = c.segs[i];
      best = Math.min(best, segDist(x, y, s.jx, s.jy, s.fx, s.fy) - FUNNEL);
    }
    return best;
  };

  // The same, from whichever cut is nearest (Infinity: there is no cut).
  function clearAll(g, x, y) {
    var best = Infinity;
    for (var i = 0; i < g.cuts.length; i++) best = Math.min(best, Injury.clearance(g.cuts[i], x, y));
    return best;
  }

  // Nothing can stand on a cut while it is there.
  Injury.blocks = function (g, x, y, r) {
    return clearAll(g, x, y) < r + 3;
  };

  // Is any cut open (so that platelets can be used)?
  Injury.anyOpen = function (g) {
    for (var i = 0; i < g.cuts.length; i++) if (g.cuts[i].state === 'open') return true;
    return false;
  };

  // The cut that is tearing open just now, if any.
  Injury.opening = function (g) {
    for (var i = 0; i < g.cuts.length; i++) if (g.cuts[i].state === 'opening') return g.cuts[i];
    return null;
  };

  // The stretch of an open cut at (x, y), or the nearest within `slop` pixels of one.
  Injury.segAt = function (g, x, y, slop) {
    var best = null, bestD = (slop || 0) + 4;
    for (var n = 0; n < g.cuts.length; n++) {
      var c = g.cuts[n];
      if (c.state !== 'open') continue;
      for (var k = 0; k < c.segs.length; k++) {
        var s = c.segs[k], d = segDist(x, y, s.jx, s.jy, s.fx, s.fy) - FUNNEL;
        for (var i = s.a; i < s.b; i++) d = Math.min(d, segDist(x, y, c.spine[i].x, c.spine[i].y, c.spine[i + 1].x, c.spine[i + 1].y) - RIFT);
        if (d < bestD) { best = s; bestD = d; }
      }
    }
    return best;
  };

  // ---------------------------------------------------------------- start

  // Immune cells standing where a cut opens are pushed to the nearest free ground.
  function shove(g) {
    var half = CTD.MAP.vesselHalfWidth, moved = 0;
    function ok(t, x, y) {
      if (x < t.r || y < t.r || x > CTD.W - t.r || y > CTD.H - t.r) return false;
      if (CTD.Path.nearest(g.path, x, y).dist < half + t.r - 2) return false;
      if (clearAll(g, x, y) < t.r + 5) return false;
      for (var i = 0; i < g.towers.length; i++) {
        var o = g.towers[i];
        if (o !== t && !o.dead && CTD.dist(x, y, o.x, o.y) < t.r + o.r + 2) return false;
      }
      return true;
    }
    g.towers.forEach(function (t) {
      if (t.dead || clearAll(g, t.x, t.y) >= t.r + 3) return;
      var best = null, bestC = -Infinity;
      for (var ring = 6; ring <= 300 && !best; ring += 6) {
        for (var k = 0; k < 24; k++) {
          var a = (k / 24) * Math.PI * 2, x = t.x + Math.cos(a) * ring, y = t.y + Math.sin(a) * ring;
          if (!ok(t, x, y)) continue;
          var clear = clearAll(g, x, y); // of the nearest places, the one furthest from the cuts
          if (clear > bestC) { best = { x: x, y: y }; bestC = clear; }
        }
      }
      if (!best) return;
      t.shove = { x: t.x, y: t.y, t: CTD.RULES.cutShoveTime };
      t.x = best.x;
      t.y = best.y;
      if (t.home) { t.home.x = best.x; t.home.y = best.y; t.prey = null; t.path = null; } // (a CAR-T: its post moves with it)
      // whatever it was in the middle of, it starts again from its new place
      CTD.Towers.release(t);
      t.eat = null;
      t.spots = null;
      moved++;
      g.events.push({ type: 'shove', x: t.x, y: t.y, tower: t.type });
    });
    return moved;
  }

  // An injury: open `count` cuts at once (1, or 2 for a double injury; each of a pair
  // is a little smaller, RULES.cutTwinSize, so that both fit). Returns how many were
  // opened: 0 if there is a cut already, or no room could be found.
  // g.cuts holds every cut there is; g.cut is the first of them (or null).
  Injury.start = function (g, count) {
    if (g.cuts.length) return 0;
    count = count > 1 ? 2 : 1;
    var R = CTD.RULES, seed = g.seed * 7919 + g.wave * 131 + 5 + (g.stats.cuts || 0) * 17, made = [];
    for (var k = 0; k < count; k++) {
      var c = Injury.plan(g, seed + k * 7001, { others: made, scale: count > 1 ? R.cutTwinSize : 1 });
      if (!c) break;
      c.id = g.nextId++;
      c.state = 'opening';
      c.age = 0; // seconds since it began to open
      c.t = 0; // seconds it has been open
      c.fade = 0;
      c.sealT = 0; // seconds since it was sealed
      c.rush = []; // the first rush, still to come: { t, seg }
      c.rushT = 0;
      c.twin = count > 1; // one of a pair
      made.push(c);
    }
    if (!made.length) return 0;
    g.cuts = made;
    g.cut = made[0];
    g.stats.cuts = (g.stats.cuts || 0) + made.length;
    var shoved = shove(g);
    // a tumor in the way is cut out, as far as the cut goes (a surgeon would do it on purpose)
    CTD.Tumor.excise(g, function (cell) { return Injury.blocks(g, cell.x, cell.y, cell.radius * 0.5); }); // (the same test that keeps it from growing into the cut)
    made.forEach(function (c, i) {
      c.shoved = i ? 0 : shoved;
      g.events.push({ type: 'cut', x: c.x, y: c.y, cut: c, stretches: c.segs.length, shoved: c.shoved, of: made.length, first: i === 0 });
    });
    return made.length;
  };

  // ---------------------------------------------------------------- platelets

  function cutOf(g, s) {
    for (var i = 0; i < g.cuts.length; i++) if (g.cuts[i].segs.indexOf(s) >= 0) return g.cuts[i];
    return null;
  }

  Injury.canPlug = function (g, s) {
    var c = s ? cutOf(g, s) : null;
    return !!c && c.state === 'open' && s.plug <= 0 && g.atp >= CTD.RULES.plateletCost;
  };

  function seal(g, c) {
    c.state = 'sealed';
    c.segs.forEach(function (s) { s.plug = Infinity; });
    CTD.Wall.release(g, c); // the wall cells at the entry points grow back
    g.stats.cutsSealed = (g.stats.cutsSealed || 0) + 1;
    var left = g.cuts.filter(function (o) { return o.state === 'open' || o.state === 'opening'; }).length;
    g.events.push({ type: 'cutSealed', x: c.x, y: c.y, cut: c, time: c.t, left: left });
  }

  // Plug stretch s with platelets. If that makes every stretch of its cut plugged, that
  // cut is sealed. (In a double injury each cut is sealed on its own.)
  Injury.plug = function (g, s) {
    if (!Injury.canPlug(g, s)) return false;
    var c = cutOf(g, s);
    g.atp -= CTD.RULES.plateletCost;
    s.plug = CTD.RULES.plateletTime;
    g.stats.platelets = (g.stats.platelets || 0) + 1;
    g.events.push({ type: 'plug', x: s.jx, y: s.jy, seg: s.i });
    if (c.segs.every(function (o) { return o.plug > 0; })) seal(g, c);
    return true;
  };

  // Developer mode and tests: seal every cut now, free of charge, and call off what
  // is left of the first rush.
  Injury.forceSeal = function (g, noRush) {
    g.cuts.forEach(function (c) {
      if (c.state === 'opening') open(g, c);
      if (c.state === 'open') seal(g, c);
      if (noRush) c.rush.length = 0;
    });
  };

  // ---------------------------------------------------------------- the flood

  function pick(g) {
    var pool = CTD.RULES.cutPool, total = 0, i;
    for (i = 0; i < pool.length; i++) total += pool[i][1];
    var roll = g.rng() * total;
    for (i = 0; i < pool.length; i++) if ((roll -= pool[i][1]) < 0) return pool[i][0];
    return pool[0][0];
  }

  // A route through the cut: from spine point `from` along the rift to the funnel of
  // stretch s, down it, and through the wall to the middle of the vessel.
  function route(c, s, from) {
    var pts = [], cum = [0], i;
    for (i = from; i !== s.j; i += from < s.j ? 1 : -1) pts.push(c.spine[i]);
    pts.push({ x: s.jx, y: s.jy }, { x: s.fx, y: s.fy }, { x: s.px, y: s.py });
    for (i = 1; i < pts.length; i++) cum.push(cum[i - 1] + CTD.dist(pts[i].x, pts[i].y, pts[i - 1].x, pts[i - 1].y));
    return { seg: s, pts: pts, cum: cum, len: cum[cum.length - 1], s: 0, k: 0 };
  }

  function place(e) {
    var r = e.cut, pts = r.pts, cum = r.cum;
    while (r.k < pts.length - 2 && cum[r.k + 1] <= r.s) r.k++;
    var a = pts[r.k], b = pts[r.k + 1], f = CTD.clamp((r.s - cum[r.k]) / (cum[r.k + 1] - cum[r.k] || 1), 0, 1);
    e.x = a.x + (b.x - a.x) * f;
    e.y = a.y + (b.y - a.y) * f;
    e.ang = Math.atan2(b.y - a.y, b.x - a.x);
  }

  function spawn(g, c, s) {
    var e = CTD.Enemies.spawn(g, pick(g), s.d, { hpMul: g.hpMul * CTD.RULES.cutHp * Injury.tough(c) });
    e.fromCut = true;
    e.cut = route(c, s, s.a + Math.floor(g.rng() * (s.b - s.a + 1)));
    place(e);
    g.stats.cutEnemies = (g.stats.cutEnemies || 0) + 1;
    return e;
  }

  // A daughter E. coli born inside the cut follows its parent.
  Injury.follow = function (parent, twin) {
    var r = parent.cut;
    twin.cut = { seg: r.seg, pts: r.pts, cum: r.cum, len: r.len, s: Math.max(0, r.s - parent.radius), k: 0 };
    twin.d = parent.d;
    place(twin);
  };

  // Move a pathogen that is inside the cut by `step` pixels.
  Injury.advance = function (g, e, step) {
    var r = e.cut;
    r.s += step;
    if (r.s >= r.len) {
      e.cut = null;
      e.d = r.seg.d;
      CTD.Path.posAt(g.path, e.d, e);
      return;
    }
    place(e);
  };

  // Pathogens per second through each open stretch, t seconds after the cut opened
  // (not counting the first rush).
  Injury.rate = function (c, t) {
    var R = CTD.RULES;
    return t < R.cutBurstTime ? 0 : R.cutRate * Math.pow(2, Math.max(0, t - R.cutBurstTime - R.cutLull) / R.cutDouble);
  };

  // How much tougher than usual the pathogens coming through are: the longer the wound
  // is left open, the better established the infection in it. (Not at first: only once
  // the flood has doubled twice.)
  Injury.tough = function (c) {
    var R = CTD.RULES;
    return c.state !== 'open' ? 1 : Math.pow(2, Math.max(0, c.t - R.cutBurstTime - R.cutLull - 2 * R.cutDouble) / R.cutTough);
  };

  // Is the tissue around this cut inflamed just now? While it is open, and after it is
  // sealed until the wave is over.
  function sore(g, c) {
    return c.state === 'open' || (c.state === 'sealed' && g.inWave);
  }

  Injury.inflamed = function (g) {
    for (var i = 0; i < g.cuts.length; i++) if (sore(g, g.cuts[i])) return true;
    return false;
  };

  // Inflammation: how much faster each immune cell works (t.hot: 0, or RULES.inflameSpeed
  // for a cell near an inflamed cut). Worked out again only when a cell has moved or the
  // inflamed cuts have changed.
  function heat(g) {
    var R = CTD.RULES, sig = 0, i, k;
    for (k = 0; k < g.cuts.length; k++) if (sore(g, g.cuts[k])) sig = sig * 31 + g.cuts[k].id;
    for (i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      if (!sig) { t.hot = 0; t.hotCut = 0; continue; }
      if (t.hotCut === sig && t.hotX === t.x && t.hotY === t.y) continue;
      t.hotCut = sig;
      t.hotX = t.x;
      t.hotY = t.y;
      t.hot = 0;
      for (k = 0; k < g.cuts.length; k++) {
        if (sore(g, g.cuts[k]) && Injury.clearance(g.cuts[k], t.x, t.y) <= R.inflameRange) t.hot = R.inflameSpeed;
      }
    }
  }

  // Is there a cut that is still open, or still has some of its first rush to come?
  Injury.pending = function (g) {
    for (var i = 0; i < g.cuts.length; i++) {
      var c = g.cuts[i];
      if (c.state === 'opening' || c.state === 'open' || c.rush.length > 0) return true;
    }
    return false;
  };

  function open(g, c) {
    var R = CTD.RULES;
    c.state = 'open';
    c.t = 0;
    c.segs.forEach(function (s) { CTD.Wall.breach(g, g.wall[s.cell], c); });
    // the first rush: shared out over the stretches, at random moments
    var n = Math.round(R.cutBurst * (c.twin ? R.cutTwinBurst : 1));
    for (var i = 0; i < n; i++) c.rush.push({ t: g.rng() * R.cutBurstTime, seg: i % c.segs.length });
    c.rush.sort(function (a, b) { return a.t - b.t; });
    g.events.push({ type: 'cutOpen', x: c.x, y: c.y, cut: c });
  }

  function updateCut(g, c, dt) {
    var R = CTD.RULES, i;
    c.age += dt;
    if (c.state === 'opening') {
      if (c.age >= R.cutOpenTime) open(g, c);
      return;
    }
    // the first rush comes through whatever has been plugged since
    c.rushT += dt;
    while (c.rush.length && c.rush[0].t <= c.rushT) spawn(g, c, c.segs[c.rush.shift().seg]);
    if (c.state === 'open') {
      c.t += dt;
      var rate = Injury.rate(c, c.t);
      for (i = 0; i < c.segs.length; i++) {
        var s = c.segs[i];
        if (s.plug > 0) {
          s.plug -= dt;
          if (s.plug <= 0) {
            s.plug = 0;
            g.events.push({ type: 'plugFall', x: s.jx, y: s.jy, seg: s.i });
          }
          continue;
        }
        s.acc += rate * dt;
        while (s.acc >= 1) {
          s.acc -= 1;
          if (g.enemies.length < R.cutCrowd) spawn(g, c, s);
        }
      }
      return;
    }
    c.sealT += dt;
    if (c.state === 'sealed') {
      if (!g.inWave && !c.rush.length) c.state = 'healed'; // the wave is over (or it was opened between waves)
      return;
    }
    c.fade += dt;
    if (c.fade >= R.cutFadeTime) c.gone = true;
  }

  Injury.update = function (g, dt) {
    var i, gone = false;
    for (i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      if (t.shove && (t.shove.t -= dt) <= 0) t.shove = null;
    }
    heat(g);
    for (i = 0; i < g.cuts.length; i++) {
      updateCut(g, g.cuts[i], dt);
      if (g.cuts[i].gone) gone = true;
    }
    if (gone) g.cuts = g.cuts.filter(function (c) { return !c.gone; });
    g.cut = g.cuts[0] || null;
  };
})();
