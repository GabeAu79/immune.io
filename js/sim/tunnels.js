// Strep tunnels: shortcuts dug through the tissue from one bend of the vessel to a
// later one.
//
//   sites    : the weak spots where a tunnel can start. Worked out once from the shape
//              of the vessel, so they are in the same places every game.
//   dig      : a Strep leaves the vessel and digs slowly along a straight line. Other
//              free pathogens that reach the mouth may follow, and queue up behind it.
//              If no Strep is left at the front, the tunnel collapses back to its mouth.
//   open     : the tunnel has broken through. Whoever takes it rejoins the vessel
//              further on.
//   heal     : after a few seconds the tissue closes up again, from the middle outward.
//              Anything inside is pushed out of whichever end is nearer.
//   collapse : an unfinished tunnel closing from the front back to its mouth.
//
// An eosinophil within reach of a tunnel repairs the tissue: digging is slower and
// every kind of closing is faster (tn.fix, from Towers.repair).
//
// A pathogen in a tunnel has e.tunnel (the tunnel) and e.ts (pixels along it).
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Tunnels = (CTD.Tunnels = {});

  // Shortcuts worth digging: a straight run of tissue, 90-210 px long, that skips at
  // least 2.4 times its own length of vessel (but no more than 850 px of it).
  var cache = null;
  Tunnels.sites = function (path) {
    if (cache && cache.length === path.length) return cache.sites;
    var P = CTD.Path, wall = CTD.MAP.vesselHalfWidth, a = {}, b = {}, m = {};
    var found = [], dA, dB, k;
    for (dA = 120; dA < path.length - 320; dA += 10) {
      P.posAt(path, dA, a);
      var best = null;
      for (dB = dA + 240; dB <= Math.min(dA + 850, path.length - 100); dB += 10) {
        P.posAt(path, dB, b);
        var len = CTD.dist(a.x, a.y, b.x, b.y);
        if (len < 90 || len > 210 || (dB - dA) / len < 2.4) continue;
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
      if (best && a.x > 30 && a.x < CTD.W - 30 && a.y > 30 && a.y < CTD.H - 30) found.push(best);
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
    var tn = e.tunnel, f = e.ts / tn.len;
    e.x = tn.ax + (tn.bx - tn.ax) * f;
    e.y = tn.ay + (tn.by - tn.ay) * f;
    e.d = tn.dA + (tn.dB - tn.dA) * f; // for "furthest along" targeting
    e.ang = tn.ang;
  }

  function enter(e, tn, s) {
    e.tunnel = tn;
    e.ts = Math.min(s, tn.dug);
    place(e);
  }

  function leave(g, e, atB) {
    var tn = e.tunnel;
    e.tunnel = null;
    e.d = atB ? tn.dB : tn.dA + 1; // +1: it has passed the mouth and will not turn in again
    CTD.Path.posAt(g.path, e.d, e);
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
    for (i = 0; i < g.sites.length; i++) {
      var s = g.sites[i];
      if (prev >= s.dA || e.d < s.dA) continue;
      if (g.tunnels.some(function (o) { return o.site === s.id; })) continue;
      if (g.rng() >= dig.chance) continue;
      tn = {
        id: g.nextId++, site: s.id, dA: s.dA, dB: s.dB, ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, len: s.len,
        ang: Math.atan2(s.by - s.ay, s.bx - s.ax),
        state: 'dig', dug: 0, digSpeed: dig.digSpeed, diggers: 1, idle: 0, t: 0, heal: 0, queue: 0, fix: 1, dead: false
      };
      g.tunnels.push(tn);
      g.stats.tunnels = (g.stats.tunnels || 0) + 1;
      enter(e, tn, 0);
      g.events.push({ type: 'tunnelStart', x: s.ax, y: s.ay });
      return;
    }
  };

  // Move a pathogen that is inside a tunnel by `step` pixels.
  Tunnels.advance = function (g, e, step) {
    var tn = e.tunnel, s = e.ts + step, mid = tn.len / 2;
    if (tn.dead) {
      leave(g, e, tn.state !== 'collapse' && e.ts >= mid);
      return;
    }
    if (tn.state === 'dig' || tn.state === 'collapse') {
      // queue up behind the digging front
      var stop = tn.dug - tn.queue * 9;
      if (s >= stop) {
        s = Math.max(Math.min(e.ts, tn.dug), stop);
        tn.queue++;
        if (e.def.tunnel && tn.state === 'dig' && tn.dug - s < 30) tn.diggers++;
      }
      if (tn.state === 'collapse' && s <= 0) { leave(g, e, false); return; }
      s = Math.max(0, s);
    } else if (tn.state === 'heal') {
      if (e.ts < mid) {
        s = Math.min(s, mid - tn.heal);
        if (s <= 0) { leave(g, e, false); return; }
      } else {
        s = Math.max(s, mid + tn.heal);
      }
    }
    if (s >= tn.len && tn.state !== 'dig' && tn.state !== 'collapse') { leave(g, e, true); return; }
    e.ts = s;
    place(e);
  };

  // Once per step, before the enemies move.
  Tunnels.update = function (g, dt) {
    var R = CTD.RULES, gone = false;
    for (var i = 0; i < g.tunnels.length; i++) {
      var tn = g.tunnels[i];
      if (tn.dead) { gone = true; continue; } // everyone has been let out by now
      // an eosinophil in reach repairs the tissue: slower digging, faster closing
      var fix = tn.fix = CTD.Towers.repair(g, tn);
      if (tn.state === 'dig') {
        if (tn.diggers > 0) {
          tn.idle = 0;
          tn.dug += (tn.digSpeed / fix) * dt;
          if (tn.dug >= tn.len) {
            tn.dug = tn.len;
            tn.state = 'open';
            tn.t = R.tunnelOpen;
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
          tn.dead = true;
          g.events.push({ type: 'tunnelHealed', x: (tn.ax + tn.bx) / 2, y: (tn.ay + tn.by) / 2 });
        }
      } else {
        tn.dug -= R.tunnelHeal * 2 * fix * dt;
        if (tn.dug <= 0) { tn.dug = 0; tn.dead = true; }
      }
      tn.diggers = 0;
      tn.queue = 0;
    }
    if (gone) g.tunnels = g.tunnels.filter(function (tn) { return !tn.dead; });
  };
})();
