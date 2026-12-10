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
      job: null, // eosinophil: the rocket it is building, { target, t }
      tossT: 1, granules: 0, // eosinophil: seconds to its next granule; how many of its own are out
      spots: null, spotsRange: 0 // eosinophil: stretches of vessel it can reach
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
    var e = firstInRange(g, t, range, function (e) { return (e.kind === 'virus' || e.kind === 'bacteria') && Towers.sees(g, t, e); }) ||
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
  //   rocket   : a parasite marked by a mast cell comes into range -> it drops everything
  //              else, builds a rocket granule (t.job), and launches it (g.rockets).
  //   granules : otherwise, during a wave, it tosses granules onto the vessel in its reach.
  // Its healing, tunnel repairs and plasma-cell boost are worked out in support() and
  // Towers.repair(), and stop while it is building a rocket.
  function dropJob(t) {
    if (t.job && t.job.target.claim === t) t.job.target.claim = null;
    t.job = null;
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

  act.eosinophil = function (g, t, dt) {
    var s = t.s, range = Towers.range(t), e;
    if (t.job) {
      e = t.job.target;
      if (e.dead || !e.marked || CTD.dist(t.x, t.y, e.x, e.y) > range * 1.4 + e.radius) {
        dropJob(t); // it died, someone else used the mark, or it got away
      } else {
        t.aim = Math.atan2(e.y - t.y, e.x - t.x);
        t.job.t += dt;
        if (t.job.t < s.armTime) return;
        t.job = null; // e.claim stays until the rocket lands
        t.flash = 0.3;
        t.tossT = s.tossEvery;
        g.rockets.push({
          sx: t.x, sy: t.y, tx: e.x, ty: e.y, target: e, tower: t, t: 0, flight: s.flight,
          damage: s.rocketDamage, blast: s.rocketBlast, splash: s.rocketSplash, dead: false
        });
        g.events.push({ type: 'rocketLaunch', x: t.x, y: t.y });
        return;
      }
    }
    e = firstInRange(g, t, range, function (e) { return e.kind === 'parasite' && e.marked && !e.claim; });
    if (e) {
      e.claim = t;
      t.job = { target: e, t: 0 };
      g.events.push({ type: 'rocketArm', x: t.x, y: t.y });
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
    return t.type === 'eosinophil' && !t.dead && !t.job && !(t.stabbedBy && t.stabbedBy.def.needle.paralyse);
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

  // NK cell: kills infected cells cleanly, and attacks bacteria when there is no
  // infected cell to deal with. Never attacks free virus.
  // It fires a fan of granules. Each one flies to the cell, latches on, and bursts
  // a moment later (see Towers.updateShots). The damage lands when it bursts.
  act.nk = function (g, t, dt) {
    if (t.cd > 0) return;
    var e = firstInRange(g, t, Towers.range(t), infectedCell) || firstInRange(g, t, Towers.range(t), bacterium);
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
    var e = firstInRange(g, t, range, function (e) { return ok(e) && e.tagT <= 0; }) || firstInRange(g, t, range, ok);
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
      e = firstInRange(g, t, range, function (e) { return infectedCell(e) && !t.skip[e.id]; }) ||
        firstInRange(g, t, range, function (e) { return bacterium(e) && Towers.knows(g, t, e.antigen); });
      if (!e) return;
      c = t.lock = { state: 'probe', target: e, t: 0, p: 0, reserved: 0 };
    }

    e = c.target;
    // Lost it: it died, or wandered well out of range before the lock was complete.
    if (e.dead || (c.state !== 'fire' && CTD.dist(t.x, t.y, e.x, e.y) > range * 1.2 + e.radius)) {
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
      if (!known) {
        t.skip[e.id] = 2.5;
        t.lock = null;
        t.cd = 0.25;
        g.events.push({ type: 'noMatch', x: e.x, y: e.y - e.radius });
        return;
      }
      if (!worthHitting(e)) { t.lock = null; return; } // someone else has it covered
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
      var hurt = Math.min(t.toxRate, R.toxinCap) + t.needleRate;
      if (hurt > 0) {
        var byNeedle = t.needleRate > 0;
        t.hp -= hurt * dt;
        t.hurtT = R.cellRegenDelay;
        t.toxRate = 0;
        t.needleRate = 0;
        if (t.hp <= 0) {
          t.hp = 0;
          t.dead = true;
          Towers.release(t);
          g.stats.cellsLost = (g.stats.cellsLost || 0) + 1;
          g.events.push({ type: 'cellLost', x: t.x, y: t.y, tower: t.type, by: byNeedle ? 'needle' : 'toxin' });
          continue;
        }
      } else if (t.hurtT > 0) {
        t.hurtT -= dt;
      } else if (t.hp < t.maxHp) {
        t.hp = Math.min(t.maxHp, t.hp + R.cellRegen * dt);
      }
      // A cell on a plague needle is paralysed. A cell in a plague cloud is slowed.
      if (t.stabbedBy && t.stabbedBy.def.needle.paralyse) continue;
      if (t.sup) dt *= t.sup.rate;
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

  // Eosinophil granules and rockets.
  //   granule : flies from the cell to its spot on the vessel, then lies there until a
  //             free pathogen runs over it (infected cells roll over them unharmed)
  //   rocket  : goes up, comes down on its parasite `flight` seconds later, and uses up
  //             the mast cell's mark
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
      if (e.dead || e.kind === 'cell' || e.tunnel) continue;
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

    for (i = 0; i < g.rockets.length; i++) {
      var r = g.rockets[i];
      e = r.target;
      if (!e.dead) { r.tx = e.x; r.ty = e.y; }
      r.t += dt;
      if (r.t < r.flight) continue;
      r.dead = true;
      g.stats.rockets = (g.stats.rockets || 0) + 1;
      g.events.push({ type: 'rocketHit', x: r.tx, y: r.ty, r: r.blast });
      var src = { kind: 'innate', tower: r.tower, parasite: true };
      for (j = 0; j < g.enemies.length; j++) {
        var o = g.enemies[j];
        if (o === e || o.dead || o.kind === 'cell' || CTD.dist(o.x, o.y, r.tx, r.ty) > r.blast + o.radius) continue;
        CTD.Enemies.damage(g, o, r.damage * r.splash, src);
      }
      if (!e.dead) {
        e.marked = false;
        e.claim = null;
        CTD.Enemies.damage(g, e, r.damage, src);
      }
    }
    if (g.rockets.length) g.rockets = g.rockets.filter(function (r) { return !r.dead; });
  };

  Towers.upgradeCost = function (t, i) {
    var u = t.def.upgrades[i];
    return !u.locked && t.levels[i] < u.costs.length ? u.costs[t.levels[i]] : null;
  };
})();
