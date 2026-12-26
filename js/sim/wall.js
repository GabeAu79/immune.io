// The vessel wall: a row of wall cells (endothelial cells) along each edge of the vessel.
//
//   infect : from a set wave on, every free virus that appears has a small chance of
//            being one that will slip into a wall cell further along (HIV never does:
//            it can only enter CD4 cells). The virus is gone, and that wall cell becomes
//            an infected cell: an enemy like any other infected cell, except that it
//            stays where it is. NK cells and trained killer T-cells kill it cleanly;
//            anything else that kills it sets free the viruses inside.
//   grow   : it holds more viruses each wave (RULES.wallLoad). In the wave after the
//            last of those it breaks open by itself (lysis) and releases RULES.wallLyse.
//   gap    : a dead wall cell leaves a gap. After a while the cell next to it divides
//            and fills it (sooner after a clean kill, and sooner with an eosinophil in
//            reach). Until then a Strep that reaches a gap left by a burst cell can go
//            straight through it, if there is a shortcut to be had there
//            (see Tunnels.cross): nothing to kill, and no digging.
//   tunnel : every Strep tunnel runs from one wall cell to another (a route). The
//            Strep has to kill the first (c.hurt shows how far it has got) before it
//            can dig, and breaks out through the second. Both stay gaps for as long as
//            the tunnel is there (c.hold), and are replaced soon after it has gone.
//   cyst   : a Toxoplasma that reaches the wall cell it was heading for moves in and
//            goes to sleep. It does nothing at all, for the rest of the game.
//
// A wall cell: { id, d, side, x, y, ang, state: 'ok' | 'inf' | 'gap' | 'cyst',
//                e (the infected-cell enemy), t (seconds until it is replaced),
//                messy (it burst), site (the route a Strep could take from here),
//                grow (seconds since it was replaced, for drawing),
//                cap (one end of a usual tunnel route: nothing moves into it),
//                hurt (0..1: how nearly a Strep has killed it), hold (the id of the
//                tunnel keeping it open), byTunnel (a tunnel killed it) }
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Wall = (CTD.Wall = {});

  // Where the cells sit. Worked out once from the shape of the vessel.
  var cache = null;
  function layout(path) {
    if (cache && cache.length === path.length) return cache.cells;
    var P = CTD.Path, R = CTD.RULES, off = CTD.MAP.vesselHalfWidth + 2, cells = [];
    var a = {}, b = {}, p = {};
    for (var side = -1; side <= 1; side += 2) {
      var run = R.wallSpacing / 2, px = null, py = null;
      for (var d = 6; d < path.length - 6; d += 2) {
        P.posAt(path, d - 3, a);
        P.posAt(path, d + 3, b);
        P.posAt(path, d, p);
        var len = CTD.dist(a.x, a.y, b.x, b.y) || 1;
        var x = p.x - ((b.y - a.y) / len) * side * off, y = p.y + ((b.x - a.x) / len) * side * off;
        if (px !== null) run += CTD.dist(x, y, px, py);
        px = x; py = y;
        if (run < R.wallSpacing) continue;
        run = 0;
        if (x < 4 || y < 4 || x > CTD.W - 4 || y > CTD.H - 4) continue;
        if (P.nearest(path, x, y).dist < off - 4) continue; // inside another loop of the vessel
        cells.push({ d: d, side: side, x: x, y: y, ang: Math.atan2(b.y - a.y, b.x - a.x) });
      }
    }
    cells.sort(function (m, n) { return m.d - n.d; });
    cells.forEach(function (c, i) { c.id = i; });
    // the route a Strep could take through a gap here: a looser version of a weak
    // spot, and it has to leave the vessel on this cell's side
    cells.forEach(function (c) {
      var s = CTD.Tunnels.shortcut(path, c.d, R.wallShortcut, R.wallShortcutLen);
      c.site = s && ((s.bx - s.ax) * -Math.sin(c.ang) + (s.by - s.ay) * Math.cos(c.ang)) * c.side > 0 ? route(path, cells, s, c) : null;
    });
    // the usual weak spots, each tied to the wall cells at its two ends
    var sites = [];
    CTD.Tunnels.sites(path).forEach(function (s) {
      var r = route(path, cells, s, null);
      if (!r) return;
      r.id = sites.length;
      cells[r.capA].cap = cells[r.capB].cap = true;
      sites.push(r);
    });
    cache = { length: path.length, cells: cells, sites: sites };
    return cells;
  }

  function segDist(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var k = CTD.clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return CTD.dist(px, py, ax + vx * k, ay + vy * k);
  }

  // Turn a shortcut (a line from the middle of the vessel at s.dA to the middle of it
  // at s.dB) into a route from one whole wall cell to another: the cells nearest that
  // line at each end, on the sides it leaves and arrives by. entry: the cell it has to
  // start from, if that is already decided.
  //   { dA, dB : where along the vessel those two cells are
  //     ax, ay, bx, by, len : the tunnel itself, cell to cell
  //     inx, iny, lin, outx, outy, lout : the middle of the vessel beside each cell,
  //                                       and how far that is from the cell
  //     capA, capB : the two cells (ids) }
  function route(path, cells, s, entry) {
    var P = CTD.Path, ux = (s.bx - s.ax) / s.len, uy = (s.by - s.ay) / s.len;
    function pick(d, dir) {
      var best = null, bestD = 26;
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        if (Math.abs(c.d - d) > 80) continue;
        if ((-Math.sin(c.ang) * ux + Math.cos(c.ang) * uy) * c.side * dir < 0.25) continue; // it has to face the tunnel
        var gap = segDist(c.x, c.y, s.ax, s.ay, s.bx, s.by);
        if (gap < bestD) { best = c; bestD = gap; }
      }
      return best;
    }
    var A = entry || pick(s.dA, 1), B = pick(s.dB, -1);
    if (!A || !B || B.d - A.d < 200) return null;
    var len = CTD.dist(A.x, A.y, B.x, B.y);
    if (len < 60) return null;
    for (var k = 3; k <= 7; k++) { // the middle has to be tissue, not another loop of the vessel
      if (P.nearest(path, A.x + (B.x - A.x) * k / 10, A.y + (B.y - A.y) * k / 10).dist < CTD.MAP.vesselHalfWidth + 8) return null;
    }
    var pin = P.posAt(path, A.d), pout = P.posAt(path, B.d);
    return {
      dA: A.d, dB: B.d, ax: A.x, ay: A.y, bx: B.x, by: B.y, len: len, capA: A.id, capB: B.id,
      inx: pin.x, iny: pin.y, lin: CTD.dist(pin.x, pin.y, A.x, A.y), outx: pout.x, outy: pout.y, lout: CTD.dist(pout.x, pout.y, B.x, B.y)
    };
  }

  Wall.build = function (g) {
    g.wallRng = CTD.makeRng((g.seed || 1) * 31 + 17); // its own dice: the waves stay the same
    g.wall = layout(g.path).map(function (c, i) {
      return {
        id: i, d: c.d, side: c.side, x: c.x, y: c.y, ang: c.ang, site: c.site, cap: !!c.cap,
        state: 'ok', e: null, t: 0, messy: false, grow: 0, hurt: 0, hold: 0, byTunnel: false
      };
    });
    g.sites = cache.sites; // where Strep tunnels can start: each runs from one wall cell to another
    g.wallRev = 0; // goes up whenever a cell changes (the page redraws its picture of the wall)
  };

  // The chance that a newly arrived virus is one that will infect a wall cell.
  Wall.chance = function (g) {
    var R = CTD.RULES, first = g.mode === 'freeplay' ? R.wallWaveFreeplay : R.wallWave;
    if (g.wave < first) return 0;
    return Math.min(R.wallChanceMax, R.wallChance + R.wallChanceStep * (g.wave - first));
  };

  function count(g, state) {
    var n = 0;
    for (var i = 0; i < g.wall.length; i++) if (g.wall[i].state === state) n++;
    return n;
  }
  Wall.count = count;

  // A pathogen has just appeared. Decide whether, and where, it will enter a wall cell.
  Wall.roll = function (g, e) {
    var room = g.path.length - e.d;
    if (e.def.settle) {
      // Toxoplasma: always, somewhere in the later part of the vessel
      e.homing = g.path.length * (e.def.settle.from + g.wallRng() * (e.def.settle.to - e.def.settle.from));
      return;
    }
    if (e.kind !== 'virus' || e.antigen === 'hiv' || room < 260) return;
    var p = Wall.chance(g);
    if (p > 0 && g.wallRng() < p) e.homing = e.d + 60 + g.wallRng() * (room - 200);
  };

  function nearestOk(g, d, reach) {
    var best = null, bestD = reach, pick = g.wallRng() < 0.5 ? 1 : -1;
    for (var i = 0; i < g.wall.length; i++) {
      var c = g.wall[i], gap = Math.abs(c.d - d) + (c.side === pick ? 0 : 6); // a mild preference for one side
      if (c.state === 'ok' && !c.cap && !c.hurt && gap < bestD) { best = c; bestD = gap; }
    }
    return best;
  }

  // Turn wall cell c into an infected cell (an enemy that does not move).
  Wall.infect = function (g, c, antigen, hpMul) {
    var e = CTD.Enemies.spawn(g, 'wall_' + antigen, c.d, { hpMul: hpMul || g.hpMul || 1 });
    e.x = c.x;
    e.y = c.y;
    e.ang = c.ang;
    e.wallCell = c;
    e.rounds = 0; // waves it has lasted
    e.load = CTD.RULES.wallLoad[0]; // viruses inside
    e.lyseT = 0; // seconds until it breaks open by itself (0: not yet)
    c.state = 'inf';
    c.e = e;
    g.wallRev++;
    g.stats.wallInfected = (g.stats.wallInfected || 0) + 1;
    g.events.push({ type: 'wallInfect', x: c.x, y: c.y, antigen: antigen });
    return e;
  };

  // A pathogen that was heading for a wall cell has reached the place.
  Wall.arrive = function (g, e) {
    var R = CTD.RULES, toxo = !!e.def.settle;
    e.homing = 0;
    if (!toxo && count(g, 'inf') >= R.wallMax) return;
    var c = nearestOk(g, e.d, 40);
    if (!c) {
      if (toxo) e.homing = e.d + 15; // no healthy cell just here: it tries the next ones
      return;
    }
    e.dead = true; // it is inside the cell now: no reward, and nothing reaches the end
    if (toxo) {
      c.state = 'cyst';
      g.wallRev++;
      g.stats.toxoCysts = (g.stats.toxoCysts || 0) + 1;
      g.events.push({ type: 'toxoSettle', x: c.x, y: c.y });
    } else {
      Wall.infect(g, c, e.antigen, e.hpMul);
    }
  };

  // A new wave: the infected wall cells have had another round to make viruses, and
  // now and then a Toxoplasma wanders in.
  Wall.startWave = function (g) {
    var R = CTD.RULES, i;
    for (i = 0; i < g.wall.length; i++) {
      var e = g.wall[i].e;
      if (g.wall[i].state !== 'inf' || e.dead) continue;
      e.rounds++;
      if (e.rounds >= R.wallLoad.length) e.lyseT = 3 + g.wallRng() * 8; // too full: it breaks open this wave
      else e.load = R.wallLoad[e.rounds];
    }
    var first = g.mode === 'freeplay' ? R.toxoWaveFreeplay : R.toxoWave;
    if (g.wave >= first && count(g, 'cyst') < R.toxoMax && g.wallRng() < R.toxoChance) {
      g.queue.push({ t: 4 + g.wallRng() * 15, type: 'toxo' });
      g.queue.sort(function (a, b) { return a.t - b.t; });
    }
  };

  function lyse(g, c) {
    var R = CTD.RULES, e = c.e, n = R.wallLyse;
    e.dead = true;
    e.lysed = true;
    g.stats.wallLysed = (g.stats.wallLysed || 0) + 1;
    for (var i = 0; i < n; i++) {
      CTD.Enemies.spawn(g, e.def.burst.type, CTD.clamp(e.d + (i - (n - 1) / 2) * 9, 0, g.path.length - 1), { hpMul: g.hpMul, child: true });
    }
    g.events.push({ type: 'wallLyse', x: c.x, y: c.y, antigen: e.antigen, count: n });
  }

  // Once per step, after the enemies have moved.
  Wall.update = function (g, dt) {
    var R = CTD.RULES;
    for (var i = 0; i < g.wall.length; i++) {
      var c = g.wall[i];
      if (c.grow > 0) {
        c.grow += dt;
        if (c.grow > CTD.RULES.wallGrowTime) { c.grow = 0; g.wallRev++; } // full size again
      }
      if (c.state === 'inf') {
        var e = c.e;
        if (!e.dead && e.lyseT > 0 && (e.lyseT -= dt) <= 0) lyse(g, c);
        if (e.dead) {
          c.messy = e.lysed || e.cleanDeath === false;
          c.state = 'gap';
          c.t = c.messy ? R.wallRegrow : R.wallRegrowClean;
          c.e = null;
          g.wallRev++;
        }
      } else if (c.state === 'gap' && !c.hold) {
        // an eosinophil in reach repairs the wall as it repairs a tunnel
        c.t -= dt * CTD.Towers.repair(g, { ax: c.x, ay: c.y, bx: c.x, by: c.y });
        if (c.t <= 0) {
          c.state = 'ok';
          c.messy = false;
          c.byTunnel = false;
          c.grow = dt;
          g.wallRev++;
          g.events.push({ type: 'wallRegrow', x: c.x, y: c.y });
        }
      }
    }
  };

  // The gaps a Strep could go straight through.
  Wall.gaps = function (g) {
    var out = [];
    for (var i = 0; i < g.wall.length; i++) if (g.wall[i].state === 'gap' && g.wall[i].messy && !g.wall[i].hold) out.push(g.wall[i]);
    return out;
  };

  // A Strep is attacking wall cell c: how nearly dead it is (0 = unharmed again).
  Wall.hurt = function (g, c, amount) {
    if (!c.hurt !== !amount) g.wallRev++; // it moves between the still picture and the live drawing
    c.hurt = amount;
  };

  // Tunnel tn goes through wall cell c. A healthy cell is killed; a gap is kept open.
  // Either way it stays a gap for as long as the tunnel is there.
  Wall.breach = function (g, c, tn) {
    if (c.state === 'ok') {
      c.state = 'gap';
      c.messy = true;
      c.byTunnel = true;
      c.hurt = 0;
      g.stats.wallBreached = (g.stats.wallBreached || 0) + 1;
    } else if (c.state !== 'gap') {
      return; // an infected cell or a sleeping Toxoplasma in the way: the tunnel comes out beside it
    }
    c.hold = tn.id;
    g.wallRev++;
  };

  // Tunnel tn has gone. The cells it killed are replaced soon; a gap that was there
  // before it carries on as it was.
  Wall.release = function (g, tn) {
    for (var i = 0; i < g.wall.length; i++) {
      var c = g.wall[i];
      if (c.hold !== tn.id) continue;
      c.hold = 0;
      if (c.byTunnel) {
        c.messy = false;
        c.t = CTD.RULES.wallRegrowClean;
      }
      g.wallRev++;
    }
  };
})();
