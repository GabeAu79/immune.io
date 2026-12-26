// Immune cells (towers): stats, detection, targeting and attacks.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Towers = (CTD.Towers = {});

  Towers.create = function (g, type, x, y) {
    var def = CTD.TOWERS[type];
    var t = {
      id: g.nextId++, type: type, def: def, x: x, y: y, r: def.radius,
      levels: def.upgrades.map(function () { return 0; }),
      spent: def.cost, cd: 0, kills: 0, dead: false,
      s: {}, // current stats after upgrades
      buff: 0, // range bonus from a nearby dendritic cell
      boost: 0, // damage bonus from an active helper T-cell (macrophages)
      samples: {}, // antigen samples collected (presenters)
      prime: {}, active: {}, // helper T: priming progress / activated antigens
      learn: {}, learned: {}, // B and killer T: activation progress / learned antigens
      help: {}, // antigens for which a living helper is in range right now
      helpers: [], presenters: [],
      cd4: 0, drainT: 0, drainRate: 0,
      launchCd: 0, // neutrophil: time until it next looks for a target
      eat: null, // macrophage: the lunge in progress
      lock: null, skip: {}, // killer T: the lock-on in progress; cells it checked and rejected
      aim: 0, flash: 0,
      hp: CTD.RULES.cellHealth, maxHp: CTD.RULES.cellHealth, // only bacteria take this away
      toxRate: 0, hurtT: 0, // Staph toxins
      needleRate: 0, stabbedBy: null, // the plague that has its needle in this cell
      sup: null, // the plague cloud it is standing in: { rate, damage, present }
      healRate: 0, healing: false, // health per second an eosinophil is giving it
      plasmaBoost: 0, // B cell (plasma cell): fire-rate bonus from an eosinophil
      job: null, // eosinophil: its strike on a marked parasite, { target, t, go, cuts, at, next }
      tossT: 1, granules: 0, // eosinophil: seconds to its next granule; how many of its own are out
      spots: null, spotsRange: 0, // eosinophil: stretches of vessel it can reach
      hot: 0, // inflammation near a cut: how much faster it works (see sim/injury.js)
      shove: null, // pushed aside by a cut: { x, y } where it was, and t seconds of the slide left (drawing only)
      // --- a tumor (see sim/tumor.js)
      near: Infinity, // how far it is from the tumor's edge
      engulfed: false, // the tumor has grown over it: it is shut down
      shield: false, // inside a CAR-T's field: safe from the tumor's microenvironment
      tam: false, tamCd: 0, tamPrey: null, // macrophage: turned by the tumor; seconds until it can be turned again; the cell it is attacking
      tamBite: 0, // health a turned macrophage has just bitten off it
      home: null, // CAR-T: where it was put, and goes back to: { x, y }
      prey: null, engaged: false, // CAR-T: the tumor cell it is after; it is attacking it just now
      wind: 0, armed: false, // CAR-T: how far it is through getting ready to attack (0..1: arms up, hands change); it is ready
      readyWave: -1, dash: 1, // CAR-T: the wave it last stopped to get ready in; how many times its speed it is charging at
      path: null, pathI: 0, navT: 0, goingHome: false, // CAR-T: its way through the tissue, and how far along it is
      blocked: false, // CAR-T: there is tumor in its range, but the vessel is in the way
      gunUp: 0, charge: 0, gunAt: null, // CAR-T: how far its rail gun is down (0..1), the shot charging (0..1), the piece of tumor it is aimed at
      tired: 0, exhausted: false // CAR-T: how much of its stamina is gone (0..1); it has stopped
    };
    Towers.recalc(t);
    t.cd4 = t.s.cd4 || 0;
    return t;
  };

  // Recompute stats from base values and upgrade levels.
  Towers.recalc = function (t) {
    var s = {}, k;
    for (k in t.def.stats) s[k] = t.def.stats[k];
    t.def.upgrades.forEach(function (u, i) {
      var lv = t.levels[i];
      if (!lv) return;
      for (k in u.mul || {}) s[k] *= u.mul[k][lv - 1];
      for (k in u.set || {}) s[k] = u.set[k][lv - 1];
      for (k in u.add || {}) s[k] += u.add[k][lv - 1];
    });
    t.s = s;
  };

  Towers.range = function (t) {
    return t.s.range * (1 + t.buff);
  };

  // Can this innate cell recognise that enemy? Rolled once per cell-enemy pair.
  // Antibody-tagged enemies are always visible.
  Towers.sees = function (g, t, e) {
    if (e.tagT > 0) return true;
    var p = e.def.detect;
    if (p >= 1) return true;
    if (p <= 0) return false;
    var seen = e.seen[t.id];
    if (seen === undefined) seen = e.seen[t.id] = g.rng() < p;
    return seen;
  };

  Towers.knows = function (g, t, antigen) {
    return !!t.learned[antigen] || CTD.Game.vaccineActive(g, antigen);
  };

  // The enemy furthest along the vessel that passes `ok`, within range.
  function firstInRange(g, t, range, ok) {
    var best = null;
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (e.dead) continue;
      if (CTD.dist(t.x, t.y, e.x, e.y) > range + e.radius) continue;
      if (!ok(e)) continue;
      if (!best || e.d > best.d) best = e;
    }
    return best;
  }
  Towers.firstInRange = firstInRange;

  function aimAt(t, e) {
    t.aim = Math.atan2(e.y - t.y, e.x - t.x);
    t.flash = 0.15;
  }

  var act = {};

  // Macrophage: engulfs free viruses; only chews on infected cells if nothing else is near.
  // It physically lunges at its target, bites, and snaps back home. The target is
  // chosen within the normal range; the lunge is animation and a split-second delay.
  // t.eat = { target, phase: 'out' | 'back', t, out, back, cx, cy (current offset from home) ... }
  function eatPlace(t, eat) {
    var k;
    if (eat.phase === 'out') {
      var dx = eat.tx - t.x, dy = eat.ty - t.y;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      var reach = Math.max(0, d - t.r * 0.5);
      k = Math.min(1, eat.t / eat.out);
      k = 1 - (1 - k) * (1 - k);
      eat.cx = eat.ox + ((dx / d) * reach - eat.ox) * k;
      eat.cy = eat.oy + ((dy / d) * reach - eat.oy) * k;
    } else {
      k = Math.min(1, eat.t / eat.back);
      k = k * k * (3 - 2 * k);
      eat.cx = eat.ox * (1 - k);
      eat.cy = eat.oy * (1 - k);
    }
  }

  function eatReturn(eat, ate) {
    eat.phase = 'back';
    eat.t = 0;
    eat.ox = eat.cx;
    eat.oy = eat.cy;
    eat.ate = ate;
  }

  act.macrophage = function (g, t, dt) {
    var eat = t.eat;
    if (eat) {
      eat.t += dt;
      if (eat.phase === 'out') {
        var prey = eat.target;
        if (prey.dead) {
          // Someone else got it first: turn around, and be ready to pick again at once.
          eatReturn(eat, false);
          t.cd = 0;
        } else {
          eat.tx = prey.x;
          eat.ty = prey.y;
          eatPlace(t, eat);
          if (eat.t < eat.out) return;
          g.events.push({ type: 'gulp', x: prey.x, y: prey.y });
          CTD.Enemies.damage(g, prey, t.s.damage * (1 + t.boost), { kind: 'innate', tower: t });
          eatReturn(eat, true);
        }
      }
      eatPlace(t, eat);
      if (eat.t >= eat.back) { t.eat = null; eat = null; }
    }
    if (t.cd > 0) return;
    var range = Towers.range(t);
    // A worm is far too big to swallow, so it only takes a bite: the worm's armor
    // leaves a tenth of the damage. Free pathogens come first.
    var e = firstInRange(g, t, range, function (e) { return (e.kind === 'virus' || e.kind === 'bacteria' || e.kind === 'protist') && Towers.sees(g, t, e); }) ||
      firstInRange(g, t, range, function (e) { return e.kind === 'parasite' && Towers.sees(g, t, e); }) ||
      firstInRange(g, t, range, function (e) { return e.kind === 'cell' && Towers.sees(g, t, e); });
    if (!e) return;
    aimAt(t, e);
    t.cd = t.s.cooldown;
    t.eat = {
      target: e, tx: e.x, ty: e.y, phase: 'out', t: 0,
      out: Math.min(0.14, t.s.cooldown * 0.3), back: Math.min(0.24, t.s.cooldown * 0.5),
      ox: eat ? eat.cx : 0, oy: eat ? eat.cy : 0, cx: eat ? eat.cx : 0, cy: eat ? eat.cy : 0, ate: false
    };
  };

  // Neutrophil: single use. It waits, then charges at the busiest group of enemies
  // it can recognise, swells up and bursts into a sticky net. Then it is gone.
  // It will not pile onto a group another neutrophil is already heading for.
  // A mast cell is picked the same way.
  //   worms : parasites count (mast cells and the squads they call). An ordinary
  //           neutrophil does not waste itself on a worm.
  //   pile  : ignore what the others are heading for (a squad all goes to one place).
  function pickCluster(g, t, worms, pile) {
    var range = Towers.range(t), blast = t.s.blast;
    var best = null, bestScore = -1, i, j;
    for (i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (e.dead || CTD.dist(t.x, t.y, e.x, e.y) > range + e.radius || !Towers.sees(g, t, e)) continue;
      if (e.kind === 'parasite' && !worms) continue;
      var claimed = false;
      for (j = 0; j < g.units.length && !pile; j++) {
        var u = g.units[j];
        if (u.state !== 'return' && !u.squad && !u.target.dead && CTD.dist(u.target.x, u.target.y, e.x, e.y) <= u.s.blast) { claimed = true; break; }
      }
      if (claimed) continue;
      var score = 0;
      for (j = 0; j < g.enemies.length; j++) {
        var o = g.enemies[j];
        if (!o.dead && CTD.dist(o.x, o.y, e.x, e.y) <= blast + o.radius) score += o.kind === 'virus' ? 1 : o.kind === 'parasite' ? (worms ? 8 : 0) : 2;
      }
      if (score > bestScore || (score === bestScore && e.d > best.d)) { best = e; bestScore = score; }
    }
    return best;
  }

  act.neutrophil = function (g, t, dt) {
    t.launchCd -= dt;
    if (t.launchCd > 0) return;
    t.launchCd = 0.15;
    var mast = t.type === 'mast';
    var e = pickCluster(g, t, mast);
    if (!e) return;
    aimAt(t, e);
    t.dead = true; // it leaves its post; Towers.update takes it off the list
    g.units.push({
      x: t.x, y: t.y, tx: e.x, ty: e.y, target: e, tower: t, s: t.s, mast: mast, worms: mast,
      state: 'windup', timer: t.s.windup, age: 0, dir: t.aim, dead: false
    });
    g.events.push({ type: 'charge', x: t.x, y: t.y });
  };

  // Mast cell: single use, like a neutrophil. It charges the busiest group and bursts,
  // emptying its granules. Parasites caught in it are hit much harder and marked, and it
  // always calls in a squad of neutrophils for a second wave (see explode and updateUnits).
  act.mast = act.neutrophil;

  // Eosinophil: a support cell.
  //   flurry   : a parasite marked by a mast cell comes into range -> it drops everything
  //              else (t.job) and makes anti-parasite granules for `armTime`. Then it
  //              flash-steps: it blinks to `slashes` places along the parasite (job.at is
  //              where it is standing right now), is back home after `flurry` seconds,
  //              and `beat` seconds after that the cuts open and the damage lands.
  //              If another marked parasite is in range by then, it is already making
  //              the granules for that one (job.next), so two parasites in a row take
  //              no longer than they did when it fired rockets.
  //   granules : otherwise it tosses granules onto the vessel in its reach.
  // Its healing, tunnel repairs and plasma-cell boost are worked out in support() and
  // Towers.repair(). They stop while it is making anti-parasite granules, but not for
  // the second or so of the flurry itself.
  function dropJob(t) {
    for (var j = t.job; j; j = j.next) if (j.target.claim === t) j.target.claim = null;
    t.job = null;
  }
  function newJob(g, t, e) {
    e.claim = t;
    g.events.push({ type: 'strikeArm', x: t.x, y: t.y });
    return { target: e, t: 0, go: false, cuts: 0, at: null, next: null };
  }
  function markedInRange(g, t, range) {
    return firstInRange(g, t, range, function (e) { return e.kind === 'parasite' && e.marked && !e.claim; });
  }

  // The stretches of vessel (distances along it) within reach of this cell.
  function reach(g, t, range) {
    if (t.spots && t.spotsRange === range) return t.spots;
    var spots = [], p = {};
    for (var d = 20; d < g.path.length - 30; d += 8) {
      CTD.Path.posAt(g.path, d, p);
      if (CTD.dist(t.x, t.y, p.x, p.y) <= range) spots.push(d);
    }
    t.spots = spots;
    t.spotsRange = range;
    return spots;
  }

  // Where along a parasite the cuts of a flurry land (0 = its head, 1 = its tail). No
  // dice are rolled: the order just has to jump about.
  var CUTS = [0.14, 0.8, 0.42, 0.96, 0.26, 0.64, 0.04, 0.88, 0.52, 0.34, 0.72];

  // The k-th cut on parasite e: the point on its body (x, y), which way the body runs
  // there (ang), and where the eosinophil stands to make it (sx, sy), on alternate sides.
  function cutAt(g, e, k) {
    var d = Math.max(4, e.d - CUTS[k % CUTS.length] * (e.def.length || 0));
    var p = CTD.Path.posAt(g.path, d), a = CTD.Path.posAt(g.path, d - 4), b = CTD.Path.posAt(g.path, d + 4);
    var ang = Math.atan2(b.y - a.y, b.x - a.x), side = k % 2 ? 1 : -1, off = e.radius * 0.8;
    return { x: p.x, y: p.y, ang: ang, k: k, sx: p.x - Math.sin(ang) * side * off, sy: p.y + Math.cos(ang) * side * off };
  }

  // The cuts open: that one parasite takes the strike, and the mast cell's mark is used
  // up. Nothing else is touched, however close it is.
  function landStrike(g, t, e) {
    var s = t.s, src = { kind: 'innate', tower: t, parasite: true }, cuts = [], i;
    for (i = 0; i < s.slashes; i++) cuts.push(cutAt(g, e, i));
    g.stats.strikes = (g.stats.strikes || 0) + 1;
    g.events.push({ type: 'strikeHit', x: e.x, y: e.y, r: e.radius, cuts: cuts });
    e.marked = false;
    e.claim = null;
    CTD.Enemies.damage(g, e, s.strikeDamage, src);
  }

  act.eosinophil = function (g, t, dt) {
    var s = t.s, range = Towers.range(t), e;
    if (t.job) {
      var job = t.job;
      e = job.target;
      // once it has gone it finishes the job; before that the parasite can still get away
      if (e.dead || !e.marked || (!job.go && CTD.dist(t.x, t.y, e.x, e.y) > range * 1.4 + e.radius)) {
        // it died, someone else used the mark, or it got away: on to the next one, if any
        if (e.claim === t) e.claim = null;
        t.job = job.next;
        if (t.job) return;
      } else {
        t.aim = Math.atan2(e.y - t.y, e.x - t.x);
        job.t += dt;
        if (job.t < s.armTime) return;
        if (!job.go) {
          job.go = true;
          t.flash = 0.3;
          t.tossT = s.tossEvery;
          g.events.push({ type: 'strikeGo', x: t.x, y: t.y, tower: t });
        } else if (job.next) {
          job.next.t = Math.min(s.armTime, job.next.t + dt);
        } else if ((e = markedInRange(g, t, range))) {
          job.next = newJob(g, t, e);
        } else {
          t.tossT -= dt; // the flurry is over so fast that its next granule is not held up
        }
        e = job.target;
        var ft = job.t - s.armTime, n = Math.round(s.slashes);
        while (job.cuts < n && ft >= (s.flurry * job.cuts) / n) {
          var from = job.at || { sx: t.x, sy: t.y };
          job.at = cutAt(g, e, job.cuts++);
          g.events.push({
            type: 'strikeCut', tower: t, x: job.at.sx, y: job.at.sy, fx: from.sx, fy: from.sy,
            cx: job.at.x, cy: job.at.y, ang: job.at.ang, k: job.at.k, r: e.radius, wait: s.flurry + s.beat - ft
          });
        }
        if (ft < s.flurry) return;
        if (job.at) {
          g.events.push({ type: 'strikeBack', tower: t, x: t.x, y: t.y, fx: job.at.sx, fy: job.at.sy });
          job.at = null; // home again
        }
        if (ft < s.flurry + s.beat) return;
        t.job = job.next;
        t.flash = 0.3;
        landStrike(g, t, e);
        return;
      }
    }
    e = markedInRange(g, t, range);
    if (e) {
      t.job = newJob(g, t, e);
      return;
    }
    t.tossT -= dt; // between waves too
    if (t.tossT > 0) return;
    if (t.granules >= s.stock || g.granules.length >= CTD.RULES.granuleMax) { t.tossT = 0.5; return; }
    var spots = reach(g, t, range);
    if (!spots.length) { t.tossT = 2; return; }
    t.tossT = s.tossEvery;
    var d = spots[Math.floor(g.rng() * spots.length)] + (g.rng() - 0.5) * 8;
    var a = CTD.Path.posAt(g.path, d - 3), b = CTD.Path.posAt(g.path, d + 3);
    var len = CTD.dist(a.x, a.y, b.x, b.y) || 1, side = (g.rng() - 0.5) * 22;
    var gx = (a.x + b.x) / 2 - ((b.y - a.y) / len) * side, gy = (a.y + b.y) / 2 + ((b.x - a.x) / len) * side;
    t.aim = Math.atan2(gy - t.y, gx - t.x);
    t.flash = 0.15;
    t.granules++;
    g.granules.push({
      x0: t.x, y0: t.y, x: gx, y: gy, d: d, t: 0, fly: 0.3 + CTD.dist(t.x, t.y, gx, gy) / 420, down: false,
      owner: t, damage: s.granuleDamage, vs: s.vsParasite, seed: g.rng(), dead: false
    });
    g.events.push({ type: 'toss', x: t.x, y: t.y });
  };

  // Distance from a point to the line between two others.
  function distToLine(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var k = CTD.clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return CTD.dist(px, py, ax + vx * k, ay + vy * k);
  }

  function working(t) { // an eosinophil that is free to do its support jobs
    return t.type === 'eosinophil' && !t.dead && (!t.job || t.job.go) && !(t.stabbedBy && t.stabbedBy.def.needle.paralyse);
  }

  // How many times faster a Strep tunnel closes (and slower it is dug) thanks to the
  // eosinophils that can reach it. 1 = no help. They do not add up.
  Towers.repair = function (g, tn) {
    var fix = 1;
    for (var i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      if (!working(t) || t.s.repair <= 1) continue;
      if (distToLine(t.x, t.y, tn.ax, tn.ay, tn.bx, tn.by) > Towers.range(t)) continue;
      fix = Math.max(fix, 1 + (t.s.repair - 1) * (t.sup ? t.sup.rate : 1));
    }
    return fix;
  };

  // Eosinophil support, worked out before the cells act: healing for the immune cells
  // in its range, and a faster firing rate for plasma cells. The best one in range
  // counts; they do not add up, so no number of them can out-heal the plague's needle.
  var PLASMA = -1;
  function support(g) {
    var i, j, t, o;
    if (PLASMA < 0) PLASMA = CTD.TOWERS.bcell.upgrades.map(function (u) { return u.key; }).indexOf('plasma');
    for (i = 0; i < g.towers.length; i++) { g.towers[i].healRate = 0; g.towers[i].plasmaBoost = 0; }
    for (i = 0; i < g.towers.length; i++) {
      t = g.towers[i];
      if (!working(t) || (!t.s.heal && !t.s.plasma)) continue;
      var range = Towers.range(t), slow = t.sup ? t.sup.rate : 1;
      for (j = 0; j < g.towers.length; j++) {
        o = g.towers[j];
        if (o === t || o.dead || CTD.dist(t.x, t.y, o.x, o.y) > range + o.r) continue;
        if (t.s.heal) o.healRate = Math.max(o.healRate, t.s.heal * slow);
        if (t.s.plasma && o.type === 'bcell' && o.levels[PLASMA] > 0) o.plasmaBoost = Math.max(o.plasmaBoost, t.s.plasma);
      }
    }
  }

  // A cell (an infected body cell or a bacterium, never a free virus) that is not
  // already doomed by damage on its way to it.
  function worthHitting(e) { return (e.kind === 'cell' || e.kind === 'bacteria') && e.hp > e.incoming; }
  function infectedCell(e) { return e.kind === 'cell' && worthHitting(e); }
  function bacterium(e) { return e.kind === 'bacteria' && worthHitting(e); }

  // A piece of tumor loose in the vessel, not already doomed.
  function tumorPiece(e) { return e.kind === 'tumor' && e.hp > e.incoming; }

  // NK cell: kills infected cells cleanly, and attacks bacteria when there is no
  // infected cell to deal with. Never attacks free virus.
  // It fires a fan of granules. Each one flies to the cell, latches on, and bursts
  // a moment later (see Towers.updateShots). The damage lands when it bursts.
  // Cancer: it also goes for pieces of tumor in the vessel, and for the tumor cells it
  // can recognise (no MHC, or tagged by an antibody), before it turns to bacteria.
  act.nk = function (g, t, dt) {
    if (t.cd > 0) return;
    var range = Towers.range(t);
    var e = firstInRange(g, t, range, infectedCell) || firstInRange(g, t, range, tumorPiece) ||
      CTD.Tumor.pick(g, t, range, CTD.Tumor.nkCan, true) || firstInRange(g, t, range, bacterium);
    if (!e) return;
    aimAt(t, e);
    t.cd = t.s.cooldown;
    var n = Math.max(1, Math.round(t.s.granules));
    for (var i = 0; i < n; i++) {
      g.shots.push({
        x: t.x + Math.cos(t.aim) * t.r * 0.7, y: t.y + Math.sin(t.aim) * t.r * 0.7,
        target: e, tower: t, damage: t.s.damage, speed: t.s.granuleSpeed,
        curve: n === 1 ? 0 : ((i / (n - 1)) * 2 - 1) * 0.9, // fan out, then curl in
        delay: i * 0.06, fuse: t.s.fuse + i * 0.07,
        state: 'fly', timer: 0, dir: t.aim, ang: 0, dead: false
      });
      e.incoming += t.s.damage;
    }
    g.events.push({ type: 'granules', x: t.x, y: t.y });
  };

  // B cell: fast antibodies at free viruses and bacteria it has learned. Antibodies tag and slow.
  act.bcell = function (g, t, dt) {
    if (t.cd > 0) return;
    var range = Towers.range(t);
    function ok(e) { return e.kind !== 'cell' && Towers.knows(g, t, e.antigen); }
    // (with nothing in the vessel to shoot at, it tags tumor cells of the clones it has learned)
    var e = firstInRange(g, t, range, function (e) { return ok(e) && e.tagT <= 0; }) || firstInRange(g, t, range, ok) ||
      CTD.Tumor.pick(g, t, range, function (e) { return ok(e) && e.tagT <= 0.4; });
    if (!e) return;
    aimAt(t, e);
    var helped = t.help[e.antigen];
    t.cd = t.s.cooldown / (helped ? 1 : CTD.RULES.unhelpedOutput) / (1 + t.plasmaBoost); // an eosinophil keeps a plasma cell busy
    e.tagT = Math.max(e.tagT, t.s.tagTime);
    CTD.Enemies.slow(e, t.s.slow, 1);
    g.events.push({ type: 'antibody', x: t.x, y: t.y, tx: e.x, ty: e.y, antigen: e.antigen });
    CTD.Enemies.damage(g, e, t.s.damage, { kind: 'antibody', tower: t });
  };

  // Killer T-cell: one massive, clean shot at an infected cell, in stages.
  //   probe : reads the cell's MHC. If it shows an antigen this cell has not learned,
  //           it moves on ("no match") and leaves that cell alone for a while.
  //           Bacteria show no MHC: it only goes for species it has already learned,
  //           and only when no infected cell needs it.
  //   aim   : locked on. Takes aim along a laser sight (the CD28 lock).
  //   fire  : crosshair locked and flashing; the shot follows.
  // Cancer: a tumor cell (or a piece of tumor in the vessel) is probed like an infected
  // cell. One that has thrown its MHC away shows nothing to read: "no MHC", and it is
  // left alone for longer.
  // t.lock = { state, target, t (seconds in this stage), p (0..1 progress), reserved }
  // Without a living, active helper T-cell in range, probing and aiming run at 25% speed.
  function knowsAny(g, t) {
    for (var i = 0; i < CTD.ANTIGEN_ORDER.length; i++) if (Towers.knows(g, t, CTD.ANTIGEN_ORDER[i])) return true;
    return false;
  }

  // Give up whatever this cell was doing to an enemy (lost target, sold).
  Towers.release = function (t) {
    var c = t.lock;
    if (c && c.reserved && !c.target.dead) c.target.incoming -= c.reserved;
    t.lock = null;
    dropJob(t);
  };

  function shotDamage(t, e) { return t.s.damage * (e.kind === 'bacteria' ? t.s.vsBacteria : 1); }

  act.killerT = function (g, t, dt) {
    var k, c = t.lock, range = Towers.range(t), e;
    for (k in t.skip) { t.skip[k] -= dt; if (t.skip[k] <= 0) delete t.skip[k]; }

    if (!c) {
      if (t.cd > 0 || !knowsAny(g, t)) return;
      e = firstInRange(g, t, range, function (e) { return (infectedCell(e) || tumorPiece(e)) && !t.skip[e.id]; }) ||
        CTD.Tumor.pick(g, t, range, function (e) { return !t.skip[e.id] && e.hp > e.incoming; }) ||
        firstInRange(g, t, range, function (e) { return bacterium(e) && Towers.knows(g, t, e.antigen); });
      if (!e) return;
      c = t.lock = { state: 'probe', target: e, t: 0, p: 0, reserved: 0 };
    }

    e = c.target;
    // Lost it: it died, or wandered well out of range before the lock was complete
    // (or the wave ended: a tumor cell cannot be attacked between waves).
    if (e.dead || (e.fixed && !g.inWave) || (c.state !== 'fire' && CTD.dist(t.x, t.y, e.x, e.y) > range * 1.2 + e.radius)) {
      Towers.release(t);
      return;
    }
    t.aim = Math.atan2(e.y - t.y, e.x - t.x); // its eyes follow the target

    var known = Towers.knows(g, t, e.antigen);
    var rate = c.state === 'fire' || !known || t.help[e.antigen] ? 1 : CTD.RULES.unhelpedOutput;
    c.t += dt * rate;

    if (c.state === 'probe') {
      c.p = c.t / t.s.probeTime;
      if (c.p < 1) return;
      if (e.fixed && !e.mhc) {
        t.skip[e.id] = 8;
        t.lock = null;
        t.cd = 0.25;
        g.events.push({ type: 'noMhc', x: e.x, y: e.y - e.radius });
        return;
      }
      if (!known) {
        t.skip[e.id] = 2.5;
        t.lock = null;
        t.cd = 0.25;
        g.events.push({ type: 'noMatch', x: e.x, y: e.y - e.radius });
        return;
      }
      if (!(e.kind === 'tumor' ? e.hp > e.incoming : worthHitting(e))) { t.lock = null; return; } // someone else has it covered
      c.state = 'aim';
      c.t = 0;
      c.p = 0;
      c.reserved = shotDamage(t, e);
      e.incoming += c.reserved;
      g.events.push({ type: 'mhcMatch', x: e.x, y: e.y - e.radius, antigen: e.antigen, bacteria: e.kind === 'bacteria' });
    } else if (c.state === 'aim') {
      c.p = c.t / t.s.aimTime;
      if (c.p < 1) return;
      c.state = 'fire';
      c.t = 0;
      c.p = 0;
      g.events.push({ type: 'locked', x: e.x, y: e.y - e.radius, antigen: e.antigen });
    } else {
      c.p = c.t / t.s.lockFlash;
      if (c.p < 1) return;
      Towers.release(t);
      t.cd = t.s.recover;
      t.flash = 0.3; // recoil
      g.events.push({ type: 'rail', x: t.x, y: t.y, tx: e.x, ty: e.y, r: e.radius, antigen: e.antigen });
      CTD.Enemies.damage(g, e, shotDamage(t, e), { kind: 'cyto', tower: t });
    }
  };

  // CAR-T: it stands where it was put until there is tumor within its range.
  //   a piece in the vessel : it cannot follow it there. It stops, swings down the rail
  //                           gun it had as a killer T-cell, and shoots from where it is.
  //   a tumor it cannot     : (the vessel is in the way) it shoots that too, for much
  //   walk to                 less than it would do with its hands on it.
  //   a tumor cell          : it walks to it through the tissue (never across the
  //                           vessel: see Tumor.carPick) and attacks it, then goes on
  //                           to the next. With nothing left it walks back to its post.
  //                           The first one it finds in a wave, it stops for `windup`
  //                           seconds to get ready and then charges (t.dash times its
  //                           speed, to make the time up).
  // Only during a wave. Its stamina, and its field, are worked out in Tumor.update.
  // Its rail gun on target e: down it comes, then a shot every shotTime seconds, each
  // worth `worth` seconds of its damage.
  function carShoot(g, t, dt, e, worth) {
    if (!t.spotted) g.events.push({ type: 'carSpot', x: t.x, y: t.y });
    t.spotted = true;
    t.walking = false;
    t.armed = false;
    t.wind = 0;
    t.dash = 1;
    t.gunAt = e;
    t.aim = Math.atan2(e.y - t.y, e.x - t.x);
    if (t.gunUp < 1) { t.gunUp = Math.min(1, t.gunUp + dt / t.s.deploy); return; }
    t.charge += dt / t.s.shotTime;
    if (t.charge >= 1) {
      t.charge = 0;
      t.flash = 0.3; // recoil
      g.events.push({ type: 'rail', x: t.x, y: t.y, tx: e.x, ty: e.y, r: e.radius, antigen: e.antigen });
      CTD.Enemies.damage(g, e, t.s.damage * worth, { kind: 'car', tower: t });
    }
  }

  act.cart = function (g, t, dt) {
    var T = CTD.Tumor, range = Towers.range(t), e;
    t.engaged = false;
    if (t.exhausted) {
      t.armed = false;
      t.wind = 0;
      t.dash = 1;
      t.gunAt = null;
      t.charge = 0;
      t.walking = false;
      if (t.gunUp > 0) t.gunUp = Math.max(0, t.gunUp - dt / t.s.deploy);
      return;
    }
    var piece = g.inWave ? firstInRange(g, t, range, tumorPiece) : null;
    if (piece) { carShoot(g, t, dt, piece, t.s.gun); return; }

    e = t.prey;
    if (e && (e.dead || !g.inWave)) { e = t.prey = null; t.path = null; t.navT = 0; } // (it looks for the next one at once)
    if (!e && g.inWave && g.tumor) {
      t.navT -= dt;
      if (t.navT <= 0) {
        t.navT = 0.3;
        var pick = T.carPick(g, t, range);
        t.blocked = pick === false;
        if (pick) {
          if (!t.spotted) g.events.push({ type: 'carSpot', x: t.x, y: t.y });
          t.spotted = true;
          e = t.prey = pick.cell;
          t.path = pick.path;
          t.pathI = 0;
          t.goingHome = false;
          if (t.readyWave !== g.wave) {
            // the first tumor it has found this wave: it stops where it is to get ready
            // (in the drawing its arms go up and its hands change), then charges, fast
            // enough to be there about when it would have been at a walk
            t.readyWave = g.wave;
            t.wind = 1e-6;
            var walk = Math.max(0, CTD.dist(t.x, t.y, e.x, e.y) - t.r - e.radius) / t.s.speed, cap = t.s.dashMax;
            t.dash = walk > (t.s.windup * cap) / (cap - 1) ? walk / (walk - t.s.windup) : cap;
            g.events.push({ type: 'carWind', x: t.x, y: t.y });
          }
        }
      }
    } else if (!g.tumor) {
      t.blocked = false;
    }
    if (!e && t.blocked) {
      // the tumor is across the vessel: it cannot get to it, so it shoots what it can
      // see from here (far weaker than getting its hands on it)
      var far = T.pick(g, t, range, null);
      if (far) { carShoot(g, t, dt, far, t.s.gunTumor); return; }
    }
    t.gunAt = null;
    t.charge = 0;
    if (t.gunUp > 0) t.gunUp = Math.max(0, t.gunUp - dt / t.s.deploy); // (it puts the gun away as it sets off)
    if (t.wind > 0 && e) {
      // getting ready
      t.walking = false;
      t.aim = Math.atan2(e.y - t.y, e.x - t.x);
      t.wind += dt / t.s.windup;
      if (t.wind < 1) return;
      t.wind = 0;
      t.armed = true;
      g.events.push({ type: 'carArmed', x: t.x, y: t.y });
    }
    if (e) {
      var d = CTD.dist(t.x, t.y, e.x, e.y);
      if (d <= t.r + e.radius - 1) {
        t.walking = false;
        t.aim = Math.atan2(e.y - t.y, e.x - t.x);
        t.dash = 1; // (the charge is over)
        t.armed = true;
        t.engaged = true;
        CTD.Enemies.damage(g, e, t.s.damage * dt, { kind: 'car', tower: t });
        return;
      }
    } else {
      // nothing to go for: it stands down
      t.armed = false;
      t.wind = 0;
      t.dash = 1;
      if (CTD.dist(t.x, t.y, t.home.x, t.home.y) < 0.5) { // at its post
        t.walking = false;
        t.spotted = false;
        t.goingHome = false;
        t.path = null;
        return;
      }
      if (!t.goingHome || !t.path) {
        t.path = T.carWay(g, t.x, t.y, t.home.x, t.home.y) || [{ x: t.home.x, y: t.home.y }];
        t.pathI = 0;
        t.goingHome = true;
      }
    }
    if (!t.path || !t.path.length) { t.prey = null; t.path = null; return; } // (no way there after all)
    // along its way: cutting each corner it can without leaving the tissue
    var path = t.path;
    while (t.pathI < path.length - 1 && T.carClear(g, t.x, t.y, path[t.pathI + 1].x, path[t.pathI + 1].y)) t.pathI++;
    var p = path[t.pathI], dx = p.x - t.x, dy = p.y - t.y, len = Math.sqrt(dx * dx + dy * dy);
    var step = t.s.speed * (e ? t.dash : 1) * dt;
    if (len <= step) {
      t.x = p.x;
      t.y = p.y;
      if (t.pathI < path.length - 1) t.pathI++;
      else if (e) { t.prey = null; t.path = null; } // at the end of the way and still out of reach: look again
    } else {
      t.x += (dx / len) * step;
      t.y += (dy / len) * step;
      t.aim = Math.atan2(dy, dx);
    }
    t.walking = true;
  };

  // A macrophage the tumor has turned (a tumor-associated macrophage): it leaves the
  // invaders alone and goes for the nearest immune cell in its range, with the same
  // lunge it used on them. Each bite takes tamDps x its cooldown. Only during a wave.
  function tamAct(g, t, dt) {
    var eat = t.eat, R = CTD.RULES;
    if (t.cd > 0) t.cd -= dt;
    if (eat) {
      eat.t += dt;
      if (eat.phase === 'out') {
        var prey = eat.target;
        if (prey.dead || prey.shield || prey.tam) {
          eatReturn(eat, false);
        } else {
          eat.tx = prey.x;
          eat.ty = prey.y;
          eatPlace(t, eat);
          if (eat.t < eat.out) return;
          prey.tamBite += R.tamDps * t.s.cooldown;
          g.events.push({ type: 'tamBite', x: prey.x, y: prey.y });
          eatReturn(eat, true);
        }
      }
      eatPlace(t, eat);
      if (eat.t >= eat.back) { t.eat = null; eat = null; }
    }
    var best = null, bestD = Towers.range(t);
    for (var i = 0; g.inWave && i < g.towers.length; i++) {
      var o = g.towers[i];
      if (o === t || o.dead || o.tam || o.shield) continue;
      var d = CTD.dist(t.x, t.y, o.x, o.y) - o.r;
      if (d < bestD) { best = o; bestD = d; }
    }
    t.tamPrey = best;
    if (!best || t.cd > 0) return;
    t.aim = Math.atan2(best.y - t.y, best.x - t.x);
    t.cd = t.s.cooldown;
    t.eat = {
      target: best, tx: best.x, ty: best.y, phase: 'out', t: 0,
      out: Math.min(0.14, t.s.cooldown * 0.3), back: Math.min(0.24, t.s.cooldown * 0.5),
      ox: eat ? eat.cx : 0, oy: eat ? eat.cy : 0, cx: eat ? eat.cx : 0, cy: eat ? eat.cy : 0, ate: false
    };
  }

  // Plague clouds: fade them, and mark which cells are standing in one.
  Towers.updateClouds = function (g, dt) {
    var i, j, live = false;
    for (i = 0; i < g.clouds.length; i++) {
      g.clouds[i].t -= dt;
      if (g.clouds[i].t > 0) live = true;
    }
    if (g.clouds.length) g.clouds = g.clouds.filter(function (c) { return c.t > 0; });
    for (i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      t.sup = null;
      if (!live) continue;
      for (j = 0; j < g.clouds.length; j++) {
        var c = g.clouds[j];
        if (CTD.dist(t.x, t.y, c.x, c.y) <= c.r + t.r && (!t.sup || c.def.rate < t.sup.rate)) t.sup = c.def;
      }
    }
  };

  Towers.update = function (g, dt) {
    var R = CTD.RULES, step = dt;
    support(g);
    for (var i = 0; i < g.towers.length; i++) {
      dt = step;
      var t = g.towers[i];
      // An eosinophil in range heals it a little, even while it is under attack.
      t.healing = t.healRate > 0 && t.hp < t.maxHp;
      if (t.healing) t.hp = Math.min(t.maxHp, t.hp + t.healRate * dt);
      // Health: Staph toxins and the plague's needle (added up by the enemies last
      // tick) take it away; it comes back once the cell has been left alone for a moment.
      if (t.stabbedBy && t.stabbedBy.dead) t.stabbedBy = null;
      var hurt = Math.min(t.toxRate, R.toxinCap) + t.needleRate, bite = t.tamBite;
      if (hurt > 0 || bite > 0) {
        var byNeedle = t.needleRate > 0, byTam = bite > 0 && !byNeedle;
        t.tamHurt = byTam; // (for the panel: what is hurting it)
        t.hp -= hurt * dt + bite;
        t.hurtT = R.cellRegenDelay;
        t.toxRate = 0;
        t.needleRate = 0;
        t.tamBite = 0;
        if (t.hp <= 0) {
          t.hp = 0;
          t.dead = true;
          Towers.release(t);
          g.stats.cellsLost = (g.stats.cellsLost || 0) + 1;
          if (byTam) g.stats.cellsLostTam = (g.stats.cellsLostTam || 0) + 1; // (of those, to a turned macrophage)
          g.events.push({ type: 'cellLost', x: t.x, y: t.y, tower: t.type, by: byNeedle ? 'needle' : byTam ? 'tam' : 'toxin' });
          continue;
        }
      } else if (t.hurtT > 0) {
        t.hurtT -= dt;
      } else if (t.hp < t.maxHp) {
        t.hp = Math.min(t.maxHp, t.hp + R.cellRegen * dt);
      }
      // A cell on a plague needle is paralysed, and so is one a tumor has grown over.
      // A cell in a plague cloud, or in a tumor's microenvironment, is slowed (a CAR-T
      // shrugs off part of the tumor's).
      if (t.stabbedBy && t.stabbedBy.def.needle.paralyse) continue;
      if (t.engulfed) { Towers.release(t); t.eat = null; continue; }
      if (t.tam) { tamAct(g, t, dt); continue; }
      if (t.sup) dt *= t.type === 'cart' && t.sup.tumor ? 1 - (1 - t.sup.rate) * (1 - t.s.resist) : t.sup.rate;
      if (t.hot) dt *= 1 + t.hot; // inflamed tissue near a cut: it does everything faster
      if (t.cd > 0) t.cd -= dt;
      if (t.flash > 0) t.flash -= step;
      if (act[t.type]) act[t.type](g, t, dt);
    }
    // neutrophils that just charged have left their posts; cells killed by toxins are gone
    for (i = 0; i < g.towers.length; i++) {
      if (g.towers[i].dead) {
        g.towers = g.towers.filter(function (t) { return !t.dead; });
        break;
      }
    }
  };

  // A neutrophil on its one and only charge.
  //   windup : spots the target and revs up on the spot
  //   run    : sprints at it
  //   fuse   : clings on and swells up
  //   return : target vanished before it got there, so it trots home and waits again
  Towers.updateUnits = function (g, dt) {
    var i;
    // Squads a mast cell called: neutrophils turn up one after another at its old post
    // and charge whatever is around the place it burst.
    for (i = 0; i < g.calls.length; i++) {
      var c = g.calls[i];
      c.t -= dt;
      while (c.t <= 0 && c.n > 0) {
        c.n--;
        c.t += c.gap;
        // a stand-in post at the burst site: it is never placed on the field
        var post = Towers.create(g, 'neutrophil', c.bx, c.by);
        post.dead = true;
        post.s.damage = c.damage;
        var ang = g.rng() * 6.283;
        var aim = pickCluster(g, post, true, true) || { x: c.bx, y: c.by, radius: 0, dead: false };
        g.units.push({
          x: c.x + Math.cos(ang) * 10, y: c.y + Math.sin(ang) * 10, tx: aim.x, ty: aim.y, target: aim, tower: post, s: post.s,
          squad: true, worms: true, state: 'run', timer: 0, age: 0, dir: Math.atan2(aim.y - c.y, aim.x - c.x), dead: false
        });
        g.events.push({ type: 'squadArrive', x: c.x, y: c.y });
      }
    }
    if (g.calls.length) g.calls = g.calls.filter(function (c) { return c.n > 0; });

    for (i = 0; i < g.units.length; i++) {
      var u = g.units[i];
      var t = u.tower;
      u.age += dt;

      if (u.state === 'fuse') {
        // It bursts where it is, even if its target is already gone.
        if (!u.target.dead) { u.x = u.target.x; u.y = u.target.y; }
        u.timer -= dt;
        if (u.timer <= 0) explode(g, u);
        continue;
      }

      if (u.state === 'return' || u.target.dead) {
        var again = pickCluster(g, t, u.worms, u.squad);
        if (again) {
          u.target = again;
          if (u.state === 'return') u.state = 'run';
        } else if (u.squad) {
          // nothing left there: throw the net where it was called to anyway
          u.target = { x: t.x, y: t.y, radius: 0, dead: false };
        } else if (u.state !== 'return') {
          u.state = 'return';
          g.events.push({ type: 'confused', x: u.x, y: u.y });
        }
      }

      if (u.state === 'windup') {
        u.dir = Math.atan2(u.target.y - u.y, u.target.x - u.x);
        u.timer -= dt;
        if (u.timer <= 0) u.state = 'run';
        continue;
      }

      var home = u.state === 'return';
      u.tx = home ? t.x : u.target.x;
      u.ty = home ? t.y : u.target.y;
      var dx = u.tx - u.x, dy = u.ty - u.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      var step = u.s.flySpeed * (home ? 0.5 : 1) * dt;
      if (d > step + (home ? 0 : 6)) {
        u.dir = Math.atan2(dy, dx);
        u.x += (dx / d) * step;
        u.y += (dy / d) * step;
      } else if (home) {
        // Back at its post. If something was built there meanwhile, refund it instead.
        u.dead = true;
        if (CTD.Game.canPlace(g, t.type, t.x, t.y)) {
          t.dead = false;
          t.launchCd = 0.3;
          g.towers.push(t);
        } else {
          g.atp += t.spent;
          g.events.push({ type: 'refund', x: t.x, y: t.y, amount: t.spent });
        }
      } else {
        u.state = 'fuse';
        u.timer = u.s.fuse;
        g.events.push({ type: 'fuse', x: u.x, y: u.y });
      }
    }
    g.units = g.units.filter(function (u) { return !u.dead; });
  };

  // NK granules.
  //   fly    : homes in on its infected cell, curling in from the side
  //   stuck  : latched onto the cell's surface, swelling until it bursts
  //   fizzle : its cell died first and there is no other in reach, so it fades away
  function nearestCell(g, x, y, reach) {
    var best = null, bestD = reach;
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (e.dead || !worthHitting(e)) continue;
      var d = CTD.dist(x, y, e.x, e.y);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }

  Towers.updateShots = function (g, dt) {
    for (var i = 0; i < g.shots.length; i++) {
      var s = g.shots[i], e = s.target;
      if (s.delay > 0) { s.delay -= dt; continue; }

      if (s.state === 'fizzle') {
        s.timer -= dt;
        s.x += Math.cos(s.dir) * s.speed * 0.3 * dt;
        s.y += Math.sin(s.dir) * s.speed * 0.3 * dt;
        if (s.timer <= 0) s.dead = true;
        continue;
      }

      if (e.dead) {
        if (s.state === 'stuck') { s.dead = true; continue; } // it went down with the cell
        var next = nearestCell(g, s.x, s.y, 110);
        if (!next) { s.state = 'fizzle'; s.timer = 0.35; continue; }
        s.target = e = next;
        e.incoming += s.damage;
      }

      if (s.state === 'fly') {
        var dx = e.x - s.x, dy = e.y - s.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        var step = s.speed * dt;
        if (d <= e.radius * 0.85 + step) {
          s.state = 'stuck';
          s.timer = s.fuse;
          s.ang = Math.atan2(-dy, -dx);
          g.events.push({ type: 'latch', x: s.x, y: s.y });
        } else {
          s.dir = Math.atan2(dy, dx) + s.curve * Math.min(1, d / 90);
          s.x += Math.cos(s.dir) * step;
          s.y += Math.sin(s.dir) * step;
          continue;
        }
      }

      // latched on: ride along with the cell, then burst
      s.x = e.x + Math.cos(s.ang) * e.radius * 0.8;
      s.y = e.y + Math.sin(s.ang) * e.radius * 0.8;
      s.timer -= dt;
      if (s.timer <= 0) {
        s.dead = true;
        e.incoming -= s.damage;
        g.events.push({ type: 'granulePop', x: s.x, y: s.y });
        CTD.Enemies.damage(g, e, s.damage, { kind: 'cyto', tower: s.tower });
      }
    }
    g.shots = g.shots.filter(function (s) { return !s.dead; });
  };

  // The net catches everything nearby, whether or not it was recognised.
  // That includes infected cells, which burst if this kills them.
  // A mast cell's burst works the same way, but it hits parasites much harder, marks
  // them for the eosinophils, and calls in a squad of neutrophils.
  function explode(g, u) {
    var t = u.tower, s = u.s;
    u.dead = true;
    if (u.mast) {
      g.stats.mastBursts = (g.stats.mastBursts || 0) + 1;
      g.events.push({ type: 'degranulate', x: u.x, y: u.y, r: s.blast });
      g.calls.push({ x: t.x, y: t.y, bx: u.x, by: u.y, n: s.squad, t: s.squadDelay, gap: s.squadGap, damage: s.squadDamage });
    } else {
      g.stats.netsThrown = (g.stats.netsThrown || 0) + 1;
      g.events.push({ type: 'net', x: u.x, y: u.y, r: s.blast, time: s.slowTime, squad: !!u.squad });
    }
    // mast cells and the squads they call get through a worm's hide
    var src = { kind: 'innate', tower: t, parasite: !!(u.mast || u.squad) };
    var n = g.enemies.length;
    for (var i = 0; i < n; i++) {
      var e = g.enemies[i];
      if (e.dead) continue;
      if (CTD.dist(u.x, u.y, e.x, e.y) > s.blast + e.radius) continue;
      CTD.Enemies.slow(e, s.slow, s.slowTime);
      if (u.mast && e.kind === 'parasite' && !e.marked) {
        e.marked = true;
        g.events.push({ type: 'marked', x: e.x, y: e.y - e.radius });
      }
      // nets are made for trapping bacteria; a mast cell's granules for parasites
      CTD.Enemies.damage(g, e, s.damage * (e.kind === 'bacteria' ? s.vsBacteria : e.kind === 'parasite' ? s.vsParasite || 1 : 1), src);
    }
  }

  // Eosinophil granules: each flies from the cell to its spot on the vessel, then lies
  // there until a free pathogen runs over it (infected cells roll over them unharmed).
  Towers.updateGranules = function (g, dt) {
    var i, j, e, m, any = false;
    for (i = 0; i < g.granules.length; i++) {
      m = g.granules[i];
      if (m.down) { any = true; continue; }
      m.t += dt;
      if (m.t >= m.fly) m.down = true;
    }
    for (i = 0; any && i < g.enemies.length; i++) {
      e = g.enemies[i];
      if (e.dead || e.kind === 'cell' || e.kind === 'tumor' || e.tunnel || e.cut) continue; // (in a tunnel or a cut: not on the vessel)
      for (j = 0; j < g.granules.length; j++) {
        m = g.granules[j];
        if (!m.down || m.dead || Math.abs(m.d - e.d) > e.radius + 3) continue;
        m.dead = true;
        m.owner.granules--;
        g.stats.granulesUsed = (g.stats.granulesUsed || 0) + 1;
        g.events.push({ type: 'granuleHit', x: m.x, y: m.y });
        CTD.Enemies.damage(g, e, m.damage * (e.kind === 'parasite' ? m.vs : 1), { kind: 'innate', tower: m.owner, parasite: true });
        if (e.dead) break;
      }
    }
    if (any) g.granules = g.granules.filter(function (m) { return !m.dead; });
  };

  // How the cell looks, from its upgrades (see `forms` in data/towers.js):
  //   stage   : 1 as placed, 2 with some details, 3 its final form
  //   attack  : it has the details for its attack upgrades (cells that do both jobs)
  //   support : ...and those for its support upgrades
  //   kit     : it has enough upgrades for the gear of its second look (a plasma cell
  //             wears that gear only if this is so)
  //   bought  : upgrades bought in all
  Towers.look = function (t) {
    var F = t.def.forms, ups = t.def.upgrades, look = { stage: 1, attack: false, support: false, kit: false, bought: 0 }, i;
    var all = true, fin = 0; // every upgrade at its maximum? levels of the `final` upgrade
    for (i = 0; i < ups.length; i++) {
      look.bought += t.levels[i];
      if (!ups[i].locked && t.levels[i] < ups[i].costs.length) all = false;
      if (F && ups[i].key === F.final) fin = t.levels[i];
    }
    if (!F) return look;
    function maxed(keys) {
      for (var k = 0; k < ups.length; k++) {
        if (keys.indexOf(ups[k].key) >= 0 && t.levels[k] < ups[k].costs.length) return false;
      }
      return true;
    }
    if (F.attack) {
      look.attack = maxed(F.attack);
      look.support = maxed(F.support);
      look.stage = 1 + (look.attack ? 1 : 0) + (look.support ? 1 : 0);
      return look;
    }
    look.kit = look.bought - fin >= F.second;
    look.stage = (F.final ? fin > 0 : all) ? 3 : look.kit ? 2 : 1;
    return look;
  };

  Towers.upgradeCost = function (t, i) {
    var u = t.def.upgrades[i];
    return !u.locked && t.levels[i] < u.costs.length ? u.costs[t.levels[i]] : null;
  };
})();
