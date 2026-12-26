// Strep tunnels: shortcuts dug through the tissue from one bend of the vessel to a
// later one. A tunnel always runs from one wall cell (its cap) to another.
//
//   sites    : the weak spots where a tunnel can start. Worked out once from the shape
//              of the vessel, so they are in the same places every game. Each is a
//              route from one wall cell to another (see Wall.route).
//   breach   : a Strep leaves the bloodstream and attacks the wall cell capping the
//              route. Nothing is dug until that cell is dead (RULES.wallCapTime). If
//              the Strep is killed first, the cell recovers and there is no tunnel.
//              If the cap is already a gap where a wall cell burst, there is nothing
//              to kill and nothing to dig: the tunnel is open at once.
//   dig      : it digs slowly along a straight line to the far wall cell. Other
//              free pathogens that reach the mouth may follow, and queue up behind it.
//              If no Strep is left at the front, the tunnel collapses back to its mouth.
//   open     : the tunnel has broken through, killing the wall cell at the far end.
//              Whoever takes it rejoins the vessel further on.
//   heal     : after a few seconds the tissue closes up again, from the middle outward.
//              Anything inside is pushed out of whichever end is nearer.
//   collapse : an unfinished tunnel closing from the front back to its mouth.
// When a tunnel is gone, the wall cells it killed are replaced by their neighbours.
//
// An eosinophil within reach of a tunnel repairs the tissue: breaching and digging are
// slower and every kind of closing is faster (tn.fix, from Towers.repair).
//
// A pathogen in a tunnel has e.tunnel (the tunnel) and e.ts: pixels along it from the
// first wall cell. Below 0 it is still crossing from the middle of the vessel to that
// cell (tn.lin pixels); above tn.len it is crossing back to the middle (tn.lout).
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Tunnels = (CTD.Tunnels = {});

  // Shortcuts worth digging: a straight run of tissue, 90-210 px long, that skips at
  // least 2.4 times its own length of vessel (but no more than 850 px of it).
  // The best shortcut that starts `dA` along the vessel: a straight run of tissue no
  // longer than maxLen that skips at least `ratio` times its own length of vessel.
  Tunnels.shortcut = function (path, dA, ratio, maxLen) {
    var P = CTD.Path, wall = CTD.MAP.vesselHalfWidth, a = {}, b = {}, m = {};
    var best = null, dB, k;
    if (dA < 120 || dA >= path.length - 320) return null;
    P.posAt(path, dA, a);
    if (a.x <= 30 || a.x >= CTD.W - 30 || a.y <= 30 || a.y >= CTD.H - 30) return null;
    for (dB = dA + 240; dB <= Math.min(dA + 850, path.length - 100); dB += 10) {
      P.posAt(path, dB, b);
      var len = CTD.dist(a.x, a.y, b.x, b.y);
      if (len < 90 || len > maxLen || (dB - dA) / len < ratio) continue;
      if (b.x < 30 || b.x > CTD.W - 30 || b.y < 30 || b.y > CTD.H - 30) continue;
      // the middle of the run has to be tissue, not another loop of the vessel
      var clear = true;
      for (k = 3; k <= 7 && clear; k++) {
        m.x = a.x + (b.x - a.x) * k / 10;
        m.y = a.y + (b.y - a.y) * k / 10;
        if (P.nearest(path, m.x, m.y).dist < wall + 8) clear = false;
      }
      if (!clear) continue;
      var score = (dB - dA) / len;
      if (!best || score > best.score) best = { dA: dA, dB: dB, ax: a.x, ay: a.y, bx: b.x, by: b.y, len: len, score: score };
    }
    return best;
  };

  var cache = null;
  Tunnels.sites = function (path) {
    if (cache && cache.length === path.length) return cache.sites;
    var found = [], dA;
    for (dA = 120; dA < path.length - 320; dA += 10) {
      var best = Tunnels.shortcut(path, dA, 2.4, 210);
      if (best) found.push(best);
    }
    // keep the best one in each stretch of vessel, at least 150 px apart
    found.sort(function (p, q) { return q.score - p.score; });
    var sites = [];
    found.forEach(function (s) {
      for (var i = 0; i < sites.length; i++) if (Math.abs(sites[i].dA - s.dA) < 150) return;
      sites.push(s);
    });
    sites.sort(function (p, q) { return p.dA - q.dA; });
    sites.forEach(function (s, i) { s.id = i; });
    cache = { length: path.length, sites: sites };
    return sites;
  };

  function place(e) {
    var tn = e.tunnel, f;
    if (e.ts < 0) { // from the middle of the vessel to the first wall cell
      f = 1 + e.ts / tn.lin;
      e.x = tn.inx + (tn.ax - tn.inx) * f;
      e.y = tn.iny + (tn.ay - tn.iny) * f;
      e.ang = Math.atan2(tn.ay - tn.iny, tn.ax - tn.inx);
    } else if (e.ts > tn.len) { // from the far wall cell back to the middle
      f = (e.ts - tn.len) / tn.lout;
      e.x = tn.bx + (tn.outx - tn.bx) * f;
      e.y = tn.by + (tn.outy - tn.by) * f;
      e.ang = Math.atan2(tn.outy - tn.by, tn.outx - tn.bx);
    } else {
      f = e.ts / tn.len;
      e.x = tn.ax + (tn.bx - tn.ax) * f;
      e.y = tn.ay + (tn.by - tn.ay) * f;
      e.ang = tn.ang;
    }
    e.d = tn.dA + (tn.dB - tn.dA) * CTD.clamp(e.ts / tn.len, 0, 1); // for "furthest along" targeting
  }

  function enter(e, tn, s) {
    e.tunnel = tn;
    e.ts = Math.min(s, tn.dug) - tn.lin;
    place(e);
  }

  function leave(g, e, atB) {
    var tn = e.tunnel;
    e.tunnel = null;
    e.d = atB ? tn.dB : tn.dA + 1; // +1: it has passed the mouth and will not turn in again
    CTD.Path.posAt(g.path, e.d, e);
  }

  // The tunnel is gone: the wall cells it was holding open can be replaced.
  function close(g, tn) {
    tn.dead = true;
    CTD.Wall.release(g, tn);
  }

  // A free pathogen on the vessel has just moved from distance `prev` to e.d.
  // It may follow an existing tunnel, or (Strep) start a new one.
  Tunnels.cross = function (g, e, prev) {
    var R = CTD.RULES, i, tn;
    if (e.def.boss) return; // too big to fit
    for (i = 0; i < g.tunnels.length; i++) {
      tn = g.tunnels[i];
      if (tn.dead || (tn.state !== 'dig' && tn.state !== 'open')) continue;
      if (prev < tn.dA && e.d >= tn.dA && g.rng() < R.tunnelFollow) {
        enter(e, tn, e.d - tn.dA);
        return;
      }
    }
    var dig = e.def.tunnel;
    if (!dig || g.tunnels.length >= R.maxTunnels) return;
    // s: the route. through: the wall is already broken there, so there is nothing to
    // kill and nothing to dig: the tunnel is open at once.
    function start(s, key, through) {
      tn = {
        id: g.nextId++, site: key, dA: s.dA, dB: s.dB, ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, len: s.len,
        inx: s.inx, iny: s.iny, lin: s.lin, outx: s.outx, outy: s.outy, lout: s.lout, capA: s.capA, capB: s.capB,
        ang: Math.atan2(s.by - s.ay, s.bx - s.ax),
        state: 'breach', cap: R.wallCapTime, reach: e.def.radius * 1.45 + R.wallCapGap, dug: 0, digSpeed: dig.digSpeed, diggers: 1, idle: 0, t: 0, heal: 0, queue: 0, fix: 1, dead: false
      };
      g.tunnels.push(tn);
      g.stats.tunnels = (g.stats.tunnels || 0) + 1;
      if (through) {
        tn.state = 'open';
        tn.dug = tn.len;
        tn.t = R.tunnelOpen;
        g.stats.tunnelsThrough = (g.stats.tunnelsThrough || 0) + 1;
        CTD.Wall.breach(g, g.wall[tn.capA], tn);
        CTD.Wall.breach(g, g.wall[tn.capB], tn);
      }
      enter(e, tn, 0);
      g.events.push({ type: 'tunnelStart', x: s.ax, y: s.ay, through: !!through });
      if (through) g.events.push({ type: 'tunnelOpen', x: s.bx, y: s.by });
    }
    function taken(s, key) {
      return g.tunnels.some(function (o) { return o.site === key || Math.abs(o.dA - s.dA) < 60; });
    }
    for (i = 0; i < g.sites.length; i++) {
      var s = g.sites[i], cap = g.wall[s.capA];
      if (prev >= s.dA || e.d < s.dA || taken(s, s.id)) continue;
      var broken = cap.state === 'gap' && cap.messy && !cap.hold;
      if (!broken && (cap.state !== 'ok' || g.rng() >= dig.chance)) continue;
      start(s, s.id, broken);
      return;
    }
    // a gap left by a burst wall cell, with a shortcut to be had from it
    var gaps = CTD.Wall.gaps(g);
    for (i = 0; i < gaps.length; i++) {
      var c = gaps[i];
      if (!c.site || prev >= c.d || e.d < c.d || taken(c.site, 'w' + c.id)) continue;
      start(c.site, 'w' + c.id, true);
      return;
    }
  };

  // Move a pathogen that is inside a tunnel by `step` pixels.
  Tunnels.advance = function (g, e, step) {
    var tn = e.tunnel, s = e.ts + step, mid = tn.len / 2;
    if (tn.dead) {
      leave(g, e, tn.state !== 'collapse' && tn.state !== 'breach' && e.ts >= mid);
      return;
    }
    if (tn.state === 'breach' || tn.state === 'dig' || tn.state === 'collapse') {
      // queue up behind the front: the wall cell being attacked, or the digging face
      // (while the wall cell is alive the Strep stays in the vessel beside it: tn.reach
      // pixels back from the cell, so that the front of its chain just touches it)
      var front = tn.state === 'breach' ? -tn.reach : tn.dug, stop = front - tn.queue * 9;
      if (s >= stop) {
        s = Math.max(Math.min(e.ts, front), stop);
        tn.queue++;
      }
      // a Strep at the front, or nearly there, keeps the work going
      if (e.def.tunnel && tn.state !== 'collapse' && front - s < 30) tn.diggers++;
      if (tn.state === 'collapse' && s <= -tn.lin) { leave(g, e, false); return; }
      s = Math.max(-tn.lin, s);
    } else if (tn.state === 'heal') {
      if (e.ts < mid) {
        s = Math.min(s, mid - tn.heal);
        if (s <= -tn.lin) { leave(g, e, false); return; }
      } else {
        s = Math.max(s, mid + tn.heal);
      }
    }
    if (s >= tn.len + tn.lout && tn.state !== 'breach' && tn.state !== 'dig' && tn.state !== 'collapse') { leave(g, e, true); return; }
    e.ts = s;
    place(e);
  };

  // Once per step, before the enemies move.
  Tunnels.update = function (g, dt) {
    var R = CTD.RULES, gone = false;
    for (var i = 0; i < g.tunnels.length; i++) {
      var tn = g.tunnels[i];
      if (tn.dead) { gone = true; continue; } // everyone has been let out by now
      // an eosinophil in reach repairs the tissue: slower breaching and digging, faster closing
      var fix = tn.fix = CTD.Towers.repair(g, tn);
      if (tn.state === 'breach') {
        var cap = g.wall[tn.capA];
        if (tn.diggers > 0) {
          tn.idle = 0;
          tn.cap -= dt / fix;
          CTD.Wall.hurt(g, cap, 1 - Math.max(0, tn.cap) / R.wallCapTime);
          if (tn.cap <= 0) {
            CTD.Wall.breach(g, cap, tn);
            tn.state = 'dig';
            g.events.push({ type: 'wallBreach', x: cap.x, y: cap.y });
          }
        } else {
          tn.idle += dt;
          if (tn.idle > 1) { // nobody left to finish the job: the cell recovers
            CTD.Wall.hurt(g, cap, 0);
            close(g, tn);
            g.events.push({ type: 'wallSaved', x: cap.x, y: cap.y });
          }
        }
      } else if (tn.state === 'dig') {
        if (tn.diggers > 0) {
          tn.idle = 0;
          tn.dug += (tn.digSpeed / fix) * dt;
          if (tn.dug >= tn.len) {
            tn.dug = tn.len;
            tn.state = 'open';
            tn.t = R.tunnelOpen;
            CTD.Wall.breach(g, g.wall[tn.capB], tn); // it breaks out through the wall cell at the far end
            g.events.push({ type: 'tunnelOpen', x: tn.bx, y: tn.by });
          }
        } else {
          tn.idle += dt;
          if (tn.idle > 1) {
            tn.state = 'collapse';
            g.events.push({ type: 'tunnelCollapse', x: tn.ax + Math.cos(tn.ang) * tn.dug, y: tn.ay + Math.sin(tn.ang) * tn.dug });
          }
        }
      } else if (tn.state === 'open') {
        tn.t -= dt * fix;
        if (tn.t <= 0) tn.state = 'heal';
      } else if (tn.state === 'heal') {
        tn.heal += R.tunnelHeal * fix * dt;
        if (tn.heal >= tn.len / 2) {
          close(g, tn);
          g.events.push({ type: 'tunnelHealed', x: (tn.ax + tn.bx) / 2, y: (tn.ay + tn.by) / 2 });
        }
      } else {
        tn.dug -= R.tunnelHeal * 2 * fix * dt;
        if (tn.dug <= -tn.lin) { tn.dug = -tn.lin; close(g, tn); }
      }
      tn.diggers = 0;
      tn.queue = 0;
    }
    if (gone) g.tunnels = g.tunnels.filter(function (tn) { return !tn.dead; });
  };
})();
