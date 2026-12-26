// Cancer: a cell of the vessel wall turns into a tumor.
//
// The tumor's clock is wave time: it only grows, and can only be attacked, while a
// wave is running. All its numbers are the tumor..., tam..., met..., chemo... and
// car... entries of CTD.RULES (data/towers.js).
//
//   cells  : g.tumor.cells. Each is shaped like an enemy (so the cells that attack
//            infected cells can aim at it and damage it in the usual way), but it is
//            not on g.enemies: it never moves, and nothing reaches it by accident.
//            { clone (0, 1, 2: which antigen it shows), mhc (false: it has thrown its
//              MHC away), root (the first cell), tagT (antibody tag), age }
//   stage  : from the number of cells (RULES.tumorStages).
//            1  one clone, all with MHC. No innate cell touches it.
//            2  the microenvironment: immune cells near it are slowed (t.sup), it turns
//               macrophages (t.tam), and new cells may belong to a second clone or
//               have no MHC.
//            3  a third clone, more of everything, and immune cells it has grown over
//               are shut down (t.engulfed).
//            4  metastasis: pieces break off into the vessel (the `chunk` enemy).
//   memory : none from one tumor to the next. Each clone of each tumor has to be found
//            and learned by itself (Adaptive.forgetTumor, when a new tumor starts).
//   find   : nothing samples a tumor the way a dendritic cell samples a virus. Each
//            time a tumor cell divides or dies, every presenter in range has a chance
//            of picking up its antigen (far better when a CAR-T killed it). From there
//            the usual chain trains B cells and killer T-cells against that clone.
//   attack : killer T-cell  trained on the clone, and the cell still has its MHC
//            NK cell        cells with no MHC, or tagged by an antibody; at reduced
//                           damage, and never the root: it prunes, it cannot cure
//            B cell         trained on the clone: its antibodies tag the cell
//            CAR-T          any tumor cell
//   pieces : one that reaches the end costs Body Health (less the more it was worn
//            down) and settles: g.mets. Each costs Body Health at every wave start
//            until chemotherapy.
//   CAR-T  : g.lab holds killer T-cells being re-engineered: { levels, spent, rounds }.
//            A CAR-T walks through the tissue only: g.nav is a grid of where it can
//            stand, and carPick / carWay find its way round the vessel (or find that
//            there is none).
//   a cut  : an injury that opens across the tumor takes out the cells in its way
//            (Tumor.excise, called by sim/injury.js).
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Tumor = (CTD.Tumor = {});

  var CLONES = (Tumor.CLONES = ['tumor', 'tumorB', 'tumorC']);

  function harm(g, amount) {
    g.health -= amount;
    g.stats.healthLost += amount;
    if (g.health <= 0) {
      g.health = 0;
      if (!g.over) {
        g.over = true;
        g.events.push({ type: 'gameover' });
      }
    }
  }

  function addCell(g, tm, x, y, clone, mhc, parent) {
    var def = CTD.ENEMIES.tumorCell, hp = def.hp * tm.hpMul;
    var e = {
      id: g.nextId++, type: 'tumorCell', def: def, kind: 'tumor', antigen: CLONES[clone], clone: clone, mhc: mhc, root: !parent,
      hp: hp, maxHp: hp, shield: 0, maxShield: 0, d: tm.d, x: x, y: y, radius: def.radius, hpMul: tm.hpMul,
      slowT: 0, slowMul: 1, tagT: 0, incoming: 0, seen: {}, dead: false, wobble: g.tumorRng() * 6.28, ang: 0,
      fixed: true, tumor: tm, age: 0, seed: g.tumorRng(),
      fx: parent ? parent.x : x, fy: parent ? parent.y : y // where it budded from (drawing only)
    };
    tm.cells.push(e);
    tm.rev++;
    return e;
  }

  // The stage follows the number of cells: up at once, down only when it has shrunk
  // well below where that stage began.
  function restage(g, tm) {
    var R = CTD.RULES, n = tm.cells.length, was = tm.stage;
    while (tm.stage < 4 && n >= R.tumorStages[tm.stage]) tm.stage++;
    while (tm.stage > 1 && n <= R.tumorDown[tm.stage - 1]) tm.stage--;
    if (tm.stage === was) return;
    if (tm.stage > was) {
      if (tm.stage >= 2 && tm.stage <= CLONES.length) tm.force = tm.stage - 1; // the next new cell starts the new clone
      if (tm.stage === 4) metastasise(g, tm);
      g.stats.tumorStage = Math.max(g.stats.tumorStage || 0, tm.stage);
    }
    g.events.push({ type: 'tumorStage', x: tm.x, y: tm.y, stage: tm.stage, was: was });
  }

  // Pieces break off, one after another.
  function metastasise(g, tm) {
    var R = CTD.RULES;
    tm.shedQ += R.metChunks;
    tm.shedT = Math.min(tm.shedT || 0, 2);
    tm.metWaves = 0;
    g.events.push({ type: 'metastasis', x: tm.x, y: tm.y, count: R.metChunks });
  }

  function shedChunk(g, tm) {
    // the cell furthest from where it began comes away
    var far = null, farD = -1;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (c.root || c.dead) continue;
      var d = CTD.dist(c.x, c.y, tm.x, tm.y);
      if (d > farD) { far = c; farD = d; }
    }
    var from = far || tm;
    if (far) { far.dead = true; far.left = true; }
    var e = CTD.Enemies.spawn(g, 'chunk', tm.d, { hpMul: tm.hpMul });
    g.stats.chunks = (g.stats.chunks || 0) + 1;
    g.events.push({ type: 'chunk', x: from.x, y: from.y, tx: e.x, ty: e.y });
  }

  // A presenter may pick up the antigen of a tumor cell that has just divided or died.
  function shed(g, cell, chance, reach, carnage) {
    var R = CTD.RULES, a = cell.antigen;
    for (var i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      if (t.dead || t.tam || t.engulfed || !CTD.Adaptive.isPresenter(t)) continue;
      if ((t.samples[a] || 0) >= R.sampleThreshold) continue;
      if (CTD.dist(t.x, t.y, cell.x, cell.y) > CTD.Towers.range(t) * reach + cell.radius) continue;
      var p = chance * (t.type === 'dc' ? t.s.sampleRate : 0.5 * t.s.samplePerKill) * CTD.Adaptive.pace(t);
      if (g.tumorRng() >= p) continue;
      t.samples[a] = R.sampleThreshold;
      g.stats.tumorFound = (g.stats.tumorFound || 0) + 1;
      g.events.push({ type: 'tumorFound', x: t.x, y: t.y, cx: cell.x, cy: cell.y, antigen: a, tower: t.type, carnage: !!carnage });
    }
  }

  // One cell divides: a new one beside it, in the tissue (never in the vessel).
  function divide(g, tm) {
    var R = CTD.RULES, half = CTD.MAP.vesselHalfWidth, r = CTD.ENEMIES.tumorCell.radius, rng = g.tumorRng;
    if (tm.cells.length >= R.tumorMax) return null;
    for (var tries = 0; tries < 80; tries++) {
      var p = tm.cells[Math.floor(rng() * tm.cells.length)];
      if (p.dead) continue;
      var a = rng() * Math.PI * 2, gap = r * (1.5 + rng() * 0.25);
      var x = p.x + Math.cos(a) * gap, y = p.y + Math.sin(a) * gap;
      if (x < r + 3 || y < r + 3 || x > CTD.W - r - 3 || y > CTD.H - r - 3) continue;
      if (CTD.Path.nearest(g.path, x, y).dist < half + 3) continue;
      if (CTD.Injury.blocks(g, x, y, r * 0.5)) continue;
      var clear = true;
      for (var i = 0; i < tm.cells.length && clear; i++) {
        if (!tm.cells[i].dead && CTD.dist(x, y, tm.cells[i].x, tm.cells[i].y) < r * 1.35) clear = false;
      }
      if (!clear) continue;
      // until it starts swallowing cells up, it grows round them (if it has the room)
      if (tm.stage < R.tumorEngulf && tries < 60) {
        for (i = 0; i < g.towers.length && clear; i++) {
          if (CTD.dist(x, y, g.towers[i].x, g.towers[i].y) < r + g.towers[i].r * 0.8) clear = false;
        }
        if (!clear) continue;
      }
      // heterogeneity: from stage 2 a daughter may differ from its parent
      var clone = p.clone, mhc = p.mhc;
      if (tm.stage >= 2) {
        var newest = Math.min(tm.stage, CLONES.length) - 1;
        if (tm.force) { clone = tm.force; tm.force = 0; }
        else if (rng() < R.tumorNewClone) clone = 1 + Math.floor(rng() * newest);
        if (mhc && rng() < R.tumorLoseMhc) mhc = false;
      }
      var e = addCell(g, tm, x, y, clone, mhc, p);
      g.stats.tumorDivisions = (g.stats.tumorDivisions || 0) + 1;
      g.events.push({ type: 'tumorDivide', x: x, y: y, fx: p.x, fy: p.y });
      shed(g, e, R.tumorDetect[tm.stage - 1], 1, false);
      restage(g, tm);
      return e;
    }
    return null;
  }
  Tumor.grow = function (g) { return g.tumor ? divide(g, g.tumor) : null; };

  // A wall cell turns cancerous. Returns the tumor, or null if there is one already
  // (or what one left behind), or no wall cell with room behind it.
  Tumor.start = function (g) {
    if (g.tumor || g.mets > 0) return null;
    var R = CTD.RULES, half = CTD.MAP.vesselHalfWidth, L = g.path.length;
    var ok = g.wall.filter(function (c) {
      if (c.state !== 'ok' || c.cap || c.hurt) return false;
      if (c.d < L * R.tumorWhere[0] || c.d > L * R.tumorWhere[1]) return false;
      var nx = -Math.sin(c.ang) * c.side, ny = Math.cos(c.ang) * c.side; // away from the vessel
      for (var k = 1; k <= 3; k++) {
        var x = c.x + nx * 22 * k, y = c.y + ny * 22 * k;
        if (x < 34 || y < 34 || x > CTD.W - 34 || y > CTD.H - 34) return false;
        if (CTD.Path.nearest(g.path, x, y).dist < half + 16) return false;
        if (CTD.Injury.blocks(g, x, y, 12)) return false;
      }
      return true;
    });
    if (!ok.length) return null;
    var c = ok[Math.floor(g.tumorRng() * ok.length)];
    var tm = g.tumor = {
      id: g.nextId++, wallCell: c, x: c.x, y: c.y, d: c.d, cells: [], stage: 1, hpMul: Math.pow(g.hpMul || 1, R.tumorHpPow),
      divT: R.tumorDivideFirst, divs: 0, // seconds to the next division; divisions so far this wave
      tamT: R.tamEvery, // seconds until it turns another macrophage
      shedQ: 0, shedT: 0, metWaves: 0, // pieces still to break off, seconds to the next, waves since the last lot
      force: 0, kills: 0, age: 0, rev: 0, since: g.wave
    };
    c.state = 'tumor';
    g.wallRev++;
    addCell(g, tm, c.x, c.y, 0, true, null);
    var first = !g.seen.tumorCell;
    g.seen.tumorCell = true;
    g.stats.tumors = (g.stats.tumors || 0) + 1;
    // every tumor is its own: what the cells learned from the last one is no use now
    var forgot = CTD.Adaptive.forgetTumor(g);
    g.events.push({ type: 'cancer', x: c.x, y: c.y, ang: c.ang, first: first, forgot: forgot });
    return tm;
  };

  // The wall cell it began in is left as a clean gap, and grows back.
  function healWall(g, tm) {
    var c = tm.wallCell;
    if (c.state !== 'tumor') return;
    c.state = 'gap';
    c.messy = false;
    c.t = CTD.RULES.wallRegrowClean;
    g.wallRev++;
  }

  // The whole tumor is gone.
  function cured(g, tm) {
    var R = CTD.RULES;
    g.tumor = null;
    healWall(g, tm);
    g.atp += R.tumorCure;
    g.stats.atpEarned += R.tumorCure;
    g.stats.tumorsCured = (g.stats.tumorsCured || 0) + 1;
    g.towers.forEach(function (t) { if (t.tam) free(g, t, true); t.prey = null; t.blocked = false; });
    g.events.push({ type: 'tumorCured', x: tm.x, y: tm.y, reward: R.tumorCure });
  }

  function free(g, t, quiet) {
    t.tam = false;
    t.tamPrey = null;
    t.tamCd = CTD.RULES.tamRest;
    if (!quiet) g.events.push({ type: 'tamFree', x: t.x, y: t.y });
  }

  // Is there a tumor cell in the way of something of radius r at (x, y)?
  Tumor.blocks = function (g, x, y, r) {
    var tm = g.tumor;
    if (!tm) return false;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (!c.dead && CTD.dist(x, y, c.x, c.y) < r + c.radius - 2) return true;
    }
    return false;
  };

  // How far (x, y) is from the tumor's edge (negative: inside a tumor cell).
  Tumor.edge = function (g, x, y) {
    var tm = g.tumor, best = Infinity;
    if (!tm) return best;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (c.dead) continue;
      var d = CTD.dist(x, y, c.x, c.y) - c.radius;
      if (d < best) best = d;
    }
    return best;
  };

  // How far its microenvironment reaches from its edge just now (0: there is none).
  Tumor.reach = function (g) {
    return g.tumor ? CTD.RULES.tumorField[g.tumor.stage - 1] : 0;
  };

  // The nearest tumor cell within `range` of cell t that passes `ok`. Only during a wave.
  //   weakest: prefer the one with the least health left (finish what has been started)
  Tumor.pick = function (g, t, range, ok, weakest) {
    var tm = g.tumor, best = null, bestD = Infinity;
    if (!tm || !g.inWave) return null;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (c.dead) continue;
      var d = CTD.dist(t.x, t.y, c.x, c.y);
      if (d > range + c.radius || (ok && !ok(c))) continue;
      if (weakest) d = c.hp + d * 0.001;
      if (d >= bestD) continue;
      best = c;
      bestD = d;
    }
    return best;
  };

  // What an NK cell can attack in the tumor: cells with no MHC ("missing self") and
  // cells an antibody has tagged. Never the root.
  Tumor.nkCan = function (c) {
    return !c.dead && !c.root && (!c.mhc || c.tagT > 0);
  };

  // How much of `amount` gets through to a tumor cell or a piece of tumor (called by
  // Enemies.damage for everything of kind 'tumor').
  Tumor.hurt = function (g, e, amount, src) {
    var t = src.tower;
    if (!e.fixed) return src.kind === 'serum' ? 0 : amount; // a piece loose in the vessel
    if (!g.inWave) return 0;
    if (src.kind === 'car') return amount;
    if (!t) return 0;
    if (t.type === 'nk') return Tumor.nkCan(e) ? amount * CTD.RULES.nkVsTumor : 0;
    if (t.type === 'killerT') return e.mhc ? amount : 0;
    if (t.type === 'bcell') return amount;
    return 0;
  };

  // An injury has opened: every tumor cell that `inCut` says is in its way is gone.
  // (Their antigen spills like any dying tumor cell's.) Returns how many.
  Tumor.excise = function (g, inCut) {
    var tm = g.tumor, n = 0, at = [];
    if (!tm) return 0;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (c.dead || !inCut(c)) continue;
      c.dead = true;
      c.cut = true;
      n++;
      at.push({ x: c.x, y: c.y });
      shed(g, c, CTD.RULES.tumorShed, 1, false);
    }
    if (!n) return 0;
    g.stats.tumorCut = (g.stats.tumorCut || 0) + n;
    g.events.push({ type: 'tumorCut', x: at[0].x, y: at[0].y, count: n, all: n === tm.cells.length, cells: at });
    return n;
  };

  // A tumor cell has been killed (called by Enemies.kill).
  Tumor.cellDied = function (g, e, src) {
    var R = CTD.RULES, tm = e.tumor, t = src.tower, car = src.kind === 'car';
    g.atp += e.def.reward;
    g.stats.atpEarned += e.def.reward;
    g.stats.tumorKills = (g.stats.tumorKills || 0) + 1;
    tm.kills++;
    if (t) {
      t.kills++;
      g.stats.kills[t.type] = (g.stats.kills[t.type] || 0) + 1;
    }
    g.events.push({ type: 'tumorPop', x: e.x, y: e.y, antigen: e.antigen, reward: e.def.reward, by: t ? t.type : null, root: e.root });
    // a dying cell spills what it was made of: a chance for the presenters around it
    shed(g, e, car ? R.tumorCarnage : R.tumorShed, car ? R.tumorCarnageRange : 1, car);
  };

  // A piece of tumor has reached the end of the vessel: it does its damage, and settles.
  Tumor.landed = function (g, e) {
    var R = CTD.RULES, amount = Math.max(1, Math.ceil(R.metDamage * Math.max(0, e.hp) / e.maxHp));
    e.dead = true;
    g.mets = (g.mets || 0) + 1;
    g.stats.mets = (g.stats.mets || 0) + 1;
    var end = CTD.Path.posAt(g.path, g.path.length);
    g.events.push({ type: 'metLand', x: end.x, y: end.y, amount: amount, mets: g.mets });
    harm(g, amount);
  };

  // --- where a CAR-T can walk
  //
  // The tissue as a grid of NAV-pixel squares: a square is open if a CAR-T standing in
  // the middle of it keeps RULES.carClear clear of the vessel. The vessel never moves,
  // so the grid is made once a game.
  var NAV = 8;

  function nav(g) {
    if (g.nav) return g.nav;
    var cols = Math.ceil(CTD.W / NAV), rows = Math.ceil(CTD.H / NAV), n = cols * rows;
    var open = new Uint8Array(n), clear = CTD.MAP.vesselHalfWidth + CTD.RULES.carClear, edge = CTD.TOWERS.cart.radius - NAV;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var x = (c + 0.5) * NAV, y = (r + 0.5) * NAV;
        open[r * cols + c] = x >= edge && y >= edge && x <= CTD.W - edge && y <= CTD.H - edge && CTD.Path.nearest(g.path, x, y).dist >= clear ? 1 : 0;
      }
    }
    return (g.nav = { cols: cols, rows: rows, open: open, dist: new Int32Array(n), from: new Int32Array(n), queue: new Int32Array(n) });
  }

  function square(N, x, y) {
    var c = Math.max(0, Math.min(N.cols - 1, Math.floor(x / NAV))), r = Math.max(0, Math.min(N.rows - 1, Math.floor(y / NAV)));
    return r * N.cols + c;
  }

  // The open square nearest (x, y), no more than `far` squares off: -1 if there is none.
  function openNear(N, x, y, far) {
    var c0 = Math.floor(x / NAV), r0 = Math.floor(y / NAV), best = -1, bestD = Infinity;
    for (var r = r0 - far; r <= r0 + far; r++) {
      for (var c = c0 - far; c <= c0 + far; c++) {
        if (r < 0 || c < 0 || r >= N.rows || c >= N.cols || !N.open[r * N.cols + c]) continue;
        var d = CTD.dist(x, y, (c + 0.5) * NAV, (r + 0.5) * NAV);
        if (d < bestD) { best = r * N.cols + c; bestD = d; }
      }
    }
    return best;
  }

  // Steps from square `start` to every square it can reach (N.dist, -1: cannot), and
  // the square each was reached from (N.from). Eight directions, no cutting corners.
  function flood(N, start) {
    var dist = N.dist, from = N.from, q = N.queue, cols = N.cols, rows = N.rows, open = N.open, head = 0, tail = 0;
    dist.fill(-1);
    dist[start] = 0;
    from[start] = -1;
    q[tail++] = start;
    while (head < tail) {
      var i = q[head++], c = i % cols, r = (i - c) / cols, d = dist[i] + 1;
      for (var dr = -1; dr <= 1; dr++) {
        for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          var rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          var j = rr * cols + cc;
          if (!open[j] || dist[j] >= 0) continue;
          if (dr && dc && (!open[r * cols + cc] || !open[rr * cols + c])) continue;
          dist[j] = d;
          from[j] = i;
          q[tail++] = j;
        }
      }
    }
  }

  // After a flood: the reachable open square within `reach` pixels of (x, y) that is
  // the fewest steps away (-1: none).
  function goalNear(N, x, y, reach) {
    var far = Math.ceil(reach / NAV) + 1, c0 = Math.floor(x / NAV), r0 = Math.floor(y / NAV), best = -1, bestD = Infinity;
    for (var r = r0 - far; r <= r0 + far; r++) {
      for (var c = c0 - far; c <= c0 + far; c++) {
        if (r < 0 || c < 0 || r >= N.rows || c >= N.cols) continue;
        var j = r * N.cols + c;
        if (N.dist[j] < 0 || CTD.dist(x, y, (c + 0.5) * NAV, (r + 0.5) * NAV) > reach) continue;
        if (N.dist[j] < bestD) { best = j; bestD = N.dist[j]; }
      }
    }
    return best;
  }

  // After a flood: the way to square `goal`, as points (the middles of the squares).
  function wayTo(N, goal) {
    var pts = [];
    for (var j = goal; j >= 0; j = N.from[j]) pts.push({ x: (j % N.cols + 0.5) * NAV, y: (Math.floor(j / N.cols) + 0.5) * NAV });
    return pts.reverse();
  }

  // Can a CAR-T walk straight from one point to the other without leaving the tissue?
  Tumor.carClear = function (g, x0, y0, x1, y1) {
    var N = nav(g), d = CTD.dist(x0, y0, x1, y1), steps = Math.max(1, Math.ceil(d / (NAV / 2)));
    for (var k = 1; k <= steps; k++) {
      if (!N.open[square(N, x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps)]) return false;
    }
    return true;
  };

  // The way on foot from one point to another (the last point is the place itself), or
  // null if the vessel is in the way.
  Tumor.carWay = function (g, x0, y0, x1, y1) {
    var N = nav(g), start = openNear(N, x0, y0, 3), end = openNear(N, x1, y1, 3);
    if (start < 0 || end < 0) return null;
    flood(N, start);
    if (N.dist[end] < 0) return null;
    var pts = wayTo(N, end);
    pts.push({ x: x1, y: y1 });
    return pts;
  };

  // What a CAR-T standing at (x, y) with this range should go for: the tumor cell in
  // range that is the shortest walk away, and the way there: { cell, path }.
  //   null  : no tumor cell in range
  //   false : there are some, but the vessel is between it and every one of them
  Tumor.carPick = function (g, t, range) {
    var tm = g.tumor, N = nav(g), reach = t.r + CTD.ENEMIES.tumorCell.radius - 4, any = false, best = null, bestD = Infinity, bestJ = -1;
    if (!tm) return null;
    var start = openNear(N, t.x, t.y, 3), flooded = false;
    for (var i = 0; i < tm.cells.length; i++) {
      var c = tm.cells[i];
      if (c.dead || CTD.dist(t.x, t.y, c.x, c.y) > range + c.radius) continue;
      any = true;
      if (start < 0) continue;
      if (!flooded) { flood(N, start); flooded = true; }
      var j = goalNear(N, c.x, c.y, reach);
      if (j >= 0 && N.dist[j] < bestD) { best = c; bestD = N.dist[j]; bestJ = j; }
    }
    if (!best) return any ? false : null;
    return { cell: best, path: wayTo(N, bestJ) };
  };

  // For whoever is choosing where to put a CAR-T: from (x, y), could it get to the tumor?
  //   'none' : no tumor cell would be in its range    'yes' / 'no'
  Tumor.carReach = function (g, x, y, range) {
    var pick = Tumor.carPick(g, { x: x, y: y, r: CTD.TOWERS.cart.radius }, range);
    return pick ? 'yes' : pick === false ? 'no' : 'none';
  };

  // --- chemotherapy

  Tumor.chemoUnlocked = function (g) {
    return g.mets > 0 || !!g.metastasised || (g.tumor && g.tumor.stage >= 4);
  };

  Tumor.canChemo = function (g) {
    var R = CTD.RULES;
    return !g.over && Tumor.chemoUnlocked(g) && (g.mets > 0 || !!g.tumor) && g.atp >= R.chemoCost && g.health > R.chemoHealth;
  };

  Tumor.chemo = function (g) {
    if (!Tumor.canChemo(g)) return false;
    var R = CTD.RULES, tm = g.tumor, i;
    g.atp -= R.chemoCost;
    g.stats.chemo = (g.stats.chemo || 0) + 1;
    var cleared = g.mets;
    g.mets = 0;
    // pieces still in the vessel
    for (i = 0; i < g.enemies.length; i++) if (g.enemies[i].def.chunk) g.enemies[i].dead = true;
    var killed = 0;
    if (tm) {
      tm.shedQ = 0;
      tm.metWaves = 0;
      // back to the size of the stage it is taken to: the newest cells go first
      var keep = R.tumorStages[R.chemoStage - 1];
      for (i = tm.cells.length - 1; i >= 0 && tm.cells.length - killed > keep; i--) {
        if (tm.cells[i].root || tm.cells[i].dead) continue;
        tm.cells[i].dead = true;
        tm.cells[i].left = true;
        killed++;
      }
      tm.cells = tm.cells.filter(function (c) { return !c.dead; });
      tm.rev++;
      var was = tm.stage;
      tm.stage = Math.min(tm.stage, R.chemoStage);
      restage(g, tm);
      if (tm.stage !== was) g.events.push({ type: 'tumorStage', x: tm.x, y: tm.y, stage: tm.stage, was: was, chemo: true });
      // it cannot hold on to as many macrophages
      var tams = g.towers.filter(function (t) { return t.tam && !t.dead; });
      for (i = R.tamMax[tm.stage - 1]; i < tams.length; i++) free(g, tams[i]);
    }
    g.events.push({ type: 'chemo', cleared: cleared, killed: killed, health: R.chemoHealth });
    harm(g, R.chemoHealth);
    return true;
  };

  // --- CAR-T

  Tumor.carUnlocked = function (g) {
    return g.mode === 'freeplay' || g.dev || g.wave + 1 >= CTD.RULES.cancerWave || !!g.seen.tumorCell;
  };

  Tumor.canCar = function (g, t) {
    var R = CTD.RULES;
    return !!t && !t.dead && t.type === 'killerT' && Tumor.carUnlocked(g) && g.atp >= R.carCost && Tumor.training(g).length < R.carTubes;
  };

  // The lab: the CAR-Ts still in their test tubes, and the ones that are out and
  // waiting to be placed (the most upgraded first).
  Tumor.training = function (g) {
    return g.lab.filter(function (tube) { return tube.rounds > 0; });
  };
  Tumor.ready = function (g) {
    function sum(tube) { return tube.levels.reduce(function (a, b) { return a + b; }, 0); }
    return g.lab.filter(function (tube) { return tube.rounds <= 0; }).sort(function (a, b) { return sum(b) - sum(a) || a.id - b.id; });
  };

  // The levels a CAR-T made from killer T-cell t starts with.
  Tumor.carLevels = function (t) {
    var def = CTD.TOWERS.cart, from = CTD.TOWERS.killerT.upgrades;
    var levels = def.upgrades.map(function () { return 0; });
    from.forEach(function (u, i) {
      var to = def.carry[u.key];
      if (!to) return;
      def.upgrades.forEach(function (cu, k) {
        if (cu.key === to) levels[k] = Math.min(cu.costs.length, t.levels[i]);
      });
    });
    return levels;
  };

  // Killer T-cell t leaves the field for the lab.
  Tumor.makeCar = function (g, t) {
    if (!Tumor.canCar(g, t)) return null;
    var R = CTD.RULES;
    g.atp -= R.carCost;
    t.dead = true;
    CTD.Towers.release(t);
    g.towers = g.towers.filter(function (o) { return o !== t; });
    var tube = { id: g.nextId++, levels: Tumor.carLevels(t), spent: t.spent + R.carCost, rounds: R.carRounds, kills: t.kills };
    g.lab.push(tube);
    g.stats.cars = (g.stats.cars || 0) + 1;
    g.events.push({ type: 'carStart', x: t.x, y: t.y, tube: tube });
    return tube;
  };

  Tumor.canPlaceCar = function (g, tube, x, y) {
    return !!tube && tube.rounds <= 0 && g.lab.indexOf(tube) >= 0 && CTD.Game.canPlace(g, 'cart', x, y);
  };

  Tumor.placeCar = function (g, tube, x, y) {
    if (!Tumor.canPlaceCar(g, tube, x, y)) return null;
    var t = CTD.Towers.create(g, 'cart', x, y);
    t.levels = tube.levels.slice();
    t.spent = tube.spent;
    CTD.Towers.recalc(t);
    t.home = { x: x, y: y };
    g.lab = g.lab.filter(function (o) { return o !== tube; });
    g.towers.push(t);
    g.events.push({ type: 'carPlaced', x: x, y: y, tower: t });
    return t;
  };

  Tumor.canRestart = function (g, t) {
    return !!t && t.type === 'cart' && t.exhausted && g.atp >= CTD.RULES.carRestart;
  };

  Tumor.restart = function (g, t) {
    if (!Tumor.canRestart(g, t)) return false;
    g.atp -= CTD.RULES.carRestart;
    t.spent += CTD.RULES.carRestart;
    t.exhausted = false;
    t.tired = 0;
    g.events.push({ type: 'carRestart', x: t.x, y: t.y });
    return true;
  };

  // --- every wave, every step

  // A wave is starting: what the tumor left elsewhere takes its toll, and a tumor at
  // stage 4 may shed again.
  Tumor.startWave = function (g, spec) {
    var R = CTD.RULES, tm = g.tumor;
    if (g.mets > 0) {
      var amount = R.metDot * g.mets;
      g.events.push({ type: 'metDot', amount: amount, mets: g.mets });
      harm(g, amount);
    }
    if (tm) {
      tm.divs = 0;
      tm.divT = R.tumorDivideFirst;
      if (tm.stage >= 4 && ++tm.metWaves >= R.metEvery) metastasise(g, tm);
    } else if (spec && spec.cancer) {
      Tumor.start(g);
    }
  };

  // A wave is over: the killer T-cells in the lab are a round nearer to ready.
  Tumor.endWave = function (g) {
    g.lab.forEach(function (tube) {
      if (tube.rounds <= 0) return;
      tube.rounds--;
      if (tube.rounds <= 0) g.events.push({ type: 'carReady', tube: tube });
    });
  };

  // Once per step, after the plague clouds have been worked out (it may put a cell
  // under a stronger suppression than a cloud's) and before the cells act.
  Tumor.update = function (g, dt) {
    var R = CTD.RULES, tm = g.tumor, i, j, t, c;
    for (i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (e.def.chunk) e.radius = e.def.radius * (0.5 + 0.5 * Math.max(0, e.hp) / e.maxHp);
    }
    if (tm && tm.cells.some(function (c) { return c.dead; })) {
      tm.cells = tm.cells.filter(function (c) { return !c.dead; });
      tm.rev++;
      if (!tm.cells.some(function (c) { return c.root; })) healWall(g, tm); // its first cell is gone: the wall closes behind it
      if (!tm.cells.length) { cured(g, tm); tm = null; }
      else {
        // (with the root gone, nothing is out of the NK cells' reach any more)
        restage(g, tm);
      }
    }
    // the fields of the CAR-Ts that are up and running
    for (i = 0; i < g.towers.length; i++) { g.towers[i].shield = false; g.towers[i].engulfed = false; g.towers[i].near = Infinity; }
    for (i = 0; i < g.towers.length; i++) {
      c = g.towers[i];
      if (c.type !== 'cart' || c.dead || c.exhausted) continue;
      for (j = 0; j < g.towers.length; j++) {
        t = g.towers[j];
        if (CTD.dist(c.x, c.y, t.x, t.y) <= c.s.field + t.r) t.shield = true;
      }
    }
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      if (t.tamCd > 0) t.tamCd -= dt;
      if (t.tam && (!tm || t.shield)) free(g, t);
    }
    if (!tm) return;

    var sup = R.tumorSup[tm.stage - 1], reach = R.tumorField[tm.stage - 1];
    for (i = 0; i < tm.cells.length; i++) {
      c = tm.cells[i];
      c.age += dt;
      if (c.tagT > 0) c.tagT -= dt;
    }
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      t.near = Tumor.edge(g, t.x, t.y);
      if (t.type === 'cart') {
        // its stamina runs down inside the microenvironment, and comes back outside it
        if (!t.exhausted && g.inWave) {
          if (sup && t.near <= reach) {
            t.tired += dt / t.s.stamina;
            if (t.tired >= 1) {
              t.tired = 1;
              t.exhausted = true;
              t.prey = null;
              g.stats.carExhausted = (g.stats.carExhausted || 0) + 1;
              g.events.push({ type: 'carExhausted', x: t.x, y: t.y });
            }
          } else if (t.tired > 0) {
            t.tired = Math.max(0, t.tired - dt / (t.s.stamina * R.carRecover));
          }
        }
        if (sup && t.near <= reach && (!t.sup || sup.rate < t.sup.rate)) t.sup = sup; // (it shrugs part of it off: see Towers.update)
        continue;
      }
      if (t.shield) continue;
      if (sup && t.near <= reach && (!t.sup || sup.rate < t.sup.rate)) t.sup = sup;
      if (tm.stage >= R.tumorEngulf && t.near < -t.r * 0.25) {
        if (!t.wasEngulfed) g.events.push({ type: 'engulfed', x: t.x, y: t.y, tower: t.type });
        t.engulfed = true;
      }
      t.wasEngulfed = t.engulfed;
    }
    if (!g.inWave) return;

    tm.age += dt;
    // it grows
    tm.divT -= dt;
    if (tm.divT <= 0) {
      tm.divT += R.tumorDivideEvery[tm.stage - 1];
      if (tm.divs < R.tumorDivideMax) { tm.divs++; divide(g, tm); }
    }
    // pieces break off
    if (tm.shedQ > 0) {
      tm.shedT -= dt;
      if (tm.shedT <= 0) {
        tm.shedT = R.metGap;
        tm.shedQ--;
        g.metastasised = true;
        shedChunk(g, tm);
      }
    }
    // it turns macrophages
    if (tm.stage >= 2) {
      tm.tamT -= dt;
      if (tm.tamT <= 0) {
        tm.tamT = R.tamEvery;
        var have = 0, best = null;
        for (i = 0; i < g.towers.length; i++) {
          t = g.towers[i];
          if (t.dead || t.type !== 'macrophage') continue;
          if (t.tam) { have++; continue; }
          if (t.shield || t.tamCd > 0 || t.near > reach) continue;
          if (!best || t.near < best.near) best = t;
        }
        if (best && have < R.tamMax[tm.stage - 1]) {
          best.tam = true;
          best.eat = null;
          g.stats.tams = (g.stats.tams || 0) + 1;
          g.events.push({ type: 'tamRecruit', x: best.x, y: best.y, first: g.stats.tams === 1 });
        }
      }
    }
  };
})();
