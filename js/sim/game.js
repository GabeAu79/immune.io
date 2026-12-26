// Game state: money (ATP), Body Health, waves, placing and upgrading cells, clinic items.
// Nothing in js/sim/ touches the page, so the same code runs headless in tools/sim.js.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});
  var Game = (CTD.Game = {});

  Game.create = function (opts) {
    opts = opts || {};
    var R = CTD.RULES;
    var mode = opts.mode || 'class';
    var g = {
      mode: mode,
      seed: opts.seed || 1,
      rng: CTD.makeRng(opts.seed || 1),
      path: CTD.Path.build(CTD.MAP.points),
      wave: 0, // waves started so far
      inWave: false,
      hold: false, sham: false, // developer mode: the wave cannot end by itself; this "wave" is not a real one (see Game.devHold)
      waveClock: 0,
      queue: [], // enemies still to spawn this wave: { t, type }
      hpMul: 1,
      atp: mode === 'freeplay' ? 1200 : R.startAtp,
      health: R.startHealth,
      towers: [],
      enemies: [],
      units: [], // neutrophils on their one charge
      shots: [], // NK granules in flight or latched on
      calls: [], // neutrophil squads a mast cell has called, still on their way
      granules: [], // eosinophil granules, in the air or lying on the vessel (they stay between waves)
      vaccine: {}, // antigen -> last wave number it protects
      serumT: 0, serumCd: 0, artT: 0, artCd: 0,
      abxT: 0, abxCd: 0, // antibiotics: seconds of the current dose left, and cooldown
      abxEff: {}, // how well the current dose works on each species (1 - resistance when it began)
      abxHit: {}, // species the current dose has reached
      resist: {}, // antigen -> antibiotic resistance, 0..RULES.resistMax
      clouds: [], // plague clouds hanging over the field: { x, y, r, t, max, def }
      tunnels: [], // Strep tunnels (see sim/tunnels.js)
      wall: [], // the cells of the vessel wall (see sim/wall.js)
      cuts: [], // an injury: the cuts there are now (two in a double injury; see sim/injury.js)
      cut: null, // the first of them, or null
      tumor: null, // cancer: the tumor there is now, or null (see sim/tumor.js)
      mets: 0, // pieces of tumor that got through and settled: each costs Body Health every wave
      metastasised: false, // a tumor has shed pieces at some point (chemotherapy is on offer)
      lab: [], // killer T-cells being made into CAR-Ts: { levels, spent, rounds }
      tumorRng: CTD.makeRng((opts.seed || 1) * 53 + 7), // its own dice: the waves stay the same
      sites: [], // where tunnels can start
      seen: {}, // enemy types that have appeared
      events: [], // drained by the page for effects, sounds and pop-ups
      nextId: 1,
      time: 0,
      over: false,
      dev: !!opts.dev, // developer mode: everything unlocked
      won: false,
      stats: { kills: {}, bursts: 0, cleanKills: 0, leaks: 0, healthLost: 0, helpersLost: 0, atpEarned: 0, learned: {}, leakBy: {}, vaccines: 0, cellsLost: 0, abxDoses: 0 }
    };
    CTD.Wall.build(g); // also sets g.sites
    return g;
  };

  // The Class mode wave a cell becomes available (1 = from the start).
  Game.unlockWave = function (type) {
    var def = CTD.TOWERS[type];
    return def.unlock ? CTD.RULES[def.unlock] : def.arm === 'adaptive' ? CTD.RULES.adaptiveUnlockWave : 1;
  };

  Game.unlocked = function (g, type) {
    return g.mode === 'freeplay' || g.dev || g.wave + 1 >= Game.unlockWave(type);
  };

  // Parasites, with mast cells and eosinophils, arrive last in Class mode.
  Game.parasitesUnlocked = function (g) {
    return g.mode === 'freeplay' || g.dev || g.wave + 1 >= CTD.RULES.parasiteWave;
  };

  Game.artUnlocked = function (g) {
    return g.mode === 'freeplay' || g.dev || g.wave + 1 >= CTD.RULES.artUnlockWave;
  };

  // Bacteria and antibiotics arrive late in Class mode.
  Game.abxUnlocked = function (g) {
    return g.mode === 'freeplay' || g.dev || g.wave + 1 >= CTD.RULES.bacteriaWave;
  };

  Game.vaccineActive = function (g, antigen) {
    var until = g.vaccine[antigen];
    return until !== undefined && g.wave <= until;
  };

  // --- placing, upgrading, selling ---

  Game.canPlace = function (g, type, x, y) {
    var r = CTD.TOWERS[type].radius;
    if (x < r || y < r || x > CTD.W - r || y > CTD.H - r) return false;
    if (CTD.Path.nearest(g.path, x, y).dist < CTD.MAP.vesselHalfWidth + r - 2) return false;
    if (CTD.Injury.blocks(g, x, y, r)) return false; // nothing can stand on an open cut
    if (CTD.Tumor.blocks(g, x, y, r)) return false; // ...or on a tumor
    for (var i = 0; i < g.towers.length; i++) {
      var t = g.towers[i];
      if (CTD.dist(x, y, t.x, t.y) < r + t.r + 2) return false;
      if (t.home && CTD.dist(x, y, t.home.x, t.home.y) < r + t.r + 2) return false; // a CAR-T's post, while it is away
    }
    return true;
  };

  Game.place = function (g, type, x, y) {
    var def = CTD.TOWERS[type];
    if (def.made || !Game.unlocked(g, type) || g.atp < def.cost || !Game.canPlace(g, type, x, y)) return null;
    g.atp -= def.cost;
    var t = CTD.Towers.create(g, type, x, y);
    g.towers.push(t);
    return t;
  };

  Game.upgrade = function (g, t, i) {
    var cost = CTD.Towers.upgradeCost(t, i);
    if (cost === null || g.atp < cost) return false;
    var was = CTD.Towers.look(t);
    g.atp -= cost;
    t.spent += cost;
    t.levels[i]++;
    CTD.Towers.recalc(t);
    var now = CTD.Towers.look(t);
    if (now.stage > was.stage || (now.stage === 3 && now.kit && !was.kit)) {
      // a new look: `set` says which details it has just earned (cells that do both jobs)
      g.events.push({ type: 'evolve', x: t.x, y: t.y, tower: t, stage: now.stage, set: now.attack && !was.attack ? 'attack' : now.support && !was.support ? 'support' : null });
    }
    return true;
  };

  // Developer mode: drop `count` enemies of any type at the vessel entry, spaced out.
  Game.devSpawn = function (g, type, count, hpMul) {
    var def = CTD.ENEMIES[type];
    if (!def) return 0;
    if (def.fixed) { // a tumor cell: start a tumor, or make the one there is divide
      var grown = 0;
      for (var q = 0; q < count; q++) if (g.tumor ? CTD.Tumor.grow(g) : CTD.Tumor.start(g)) grown++;
      return grown;
    }
    if (def.wall) { // an infected wall cell: infect healthy ones, picked at random
      var ok = g.wall.filter(function (c) { return c.state === 'ok' && !c.cap && !c.hurt; });
      for (var n = 0; n < count && ok.length; n++) {
        CTD.Wall.infect(g, ok.splice(Math.floor(g.wallRng() * ok.length), 1)[0], def.antigen, hpMul || 1);
      }
      return n;
    }
    var gap = def.radius * 2 + 4, from = def.chunk && g.tumor ? g.tumor.d : 0; // (a piece of tumor: from the tumor, if there is one)
    for (var i = 0; i < count; i++) CTD.Enemies.spawn(g, type, from + (count - 1 - i) * gap, { hpMul: hpMul || 1 });
    return count;
  };

  // Developer mode: "in a wave", on or off, without starting one. On: everything acts
  // as it does in a wave (cells hunt, the tumor divides, in-wave treatments can be
  // bought) but no wave is counted, nothing spawns, and it does not end by itself; a
  // wave already in progress is just kept from ending. Off: a sham wave stops, with no
  // bonus and none of what the end of a wave brings; a real one ends when it is empty.
  // (A real wave can be started over a sham one: it too is held until this is off.)
  Game.devHold = function (g, on) {
    on = !!on;
    if (on === g.hold || g.over) return g.hold;
    g.hold = on;
    if (on && !g.inWave) {
      g.inWave = true;
      g.sham = true;
      g.waveClock = 0;
      g.queue = [];
      // as at the start of a wave: the tumor may divide again, and a CAR-T that finds
      // it gets ready afresh
      if (g.tumor) { g.tumor.divs = 0; g.tumor.divT = CTD.RULES.tumorDivideFirst; }
      g.towers.forEach(function (t) { if (t.type === 'cart') t.readyWave = -1; });
    } else if (!on && g.sham) {
      g.sham = false;
      g.inWave = false;
      g.serumT = 0;
      g.artT = 0;
      g.abxT = 0;
    }
    return g.hold;
  };

  // Developer mode: open a cut now (or two), whatever the wave.
  Game.devInjury = function (g, count) {
    return CTD.Injury.start(g, count);
  };

  Game.sellValue = function (t) {
    return Math.round(t.spent * CTD.RULES.sellBack);
  };

  Game.sell = function (g, t) {
    if (t.dead) return;
    t.dead = true;
    CTD.Towers.release(t);
    g.atp += Game.sellValue(t);
    g.towers = g.towers.filter(function (o) { return o !== t; });
  };

  // --- clinic items ---

  // Vaccine: between waves only. Trains adaptive cells against one virus type for a few waves.
  Game.canVaccinate = function (g, antigen) {
    return !g.inWave && !CTD.ANTIGENS[antigen].noVaccine && g.atp >= CTD.RULES.vaccineCost &&
      Game.unlocked(g, 'helperT') && !(g.vaccine[antigen] >= g.wave + CTD.RULES.vaccineWaves);
  };

  Game.buyVaccine = function (g, antigen) {
    if (!Game.canVaccinate(g, antigen)) return false;
    g.atp -= CTD.RULES.vaccineCost;
    g.vaccine[antigen] = g.wave + CTD.RULES.vaccineWaves;
    g.stats.vaccines++;
    return true;
  };

  // Antibody serum: donated antibodies. Works at once, wears off, teaches the body nothing.
  Game.canSerum = function (g) {
    return g.inWave && g.serumCd <= 0 && g.atp >= CTD.RULES.serumCost;
  };

  Game.useSerum = function (g) {
    if (!Game.canSerum(g)) return false;
    g.atp -= CTD.RULES.serumCost;
    g.serumT = CTD.RULES.serumTime;
    g.serumCd = CTD.RULES.serumCooldown;
    return true;
  };

  // Antiretroviral therapy: stops HIV attacking helper T-cells and stops HIV factories shedding.
  Game.canArt = function (g) {
    return Game.artUnlocked(g) && g.inWave && g.artCd <= 0 && g.atp >= CTD.RULES.artCost;
  };

  Game.useArt = function (g) {
    if (!Game.canArt(g)) return false;
    g.atp -= CTD.RULES.artCost;
    g.artT = CTD.RULES.artTime;
    g.artCd = CTD.RULES.artCooldown;
    return true;
  };

  // Antibiotics: a rain of medicine that damages every bacterium on the field, and does
  // nothing at all to viruses or infected cells. Each species the dose reaches becomes
  // more resistant, so the next dose does less to it. Resistance fades slowly, wave by wave.
  Game.canAbx = function (g) {
    return Game.abxUnlocked(g) && g.inWave && g.abxCd <= 0 && g.atp >= CTD.RULES.abxCost;
  };

  Game.resistance = function (g, antigen) {
    return g.resist[antigen] || 0;
  };

  Game.useAbx = function (g) {
    if (!Game.canAbx(g)) return false;
    var R = CTD.RULES;
    g.atp -= R.abxCost;
    g.abxT = R.abxTime;
    g.abxCd = R.abxCooldown;
    g.abxEff = {};
    g.abxHit = {};
    CTD.BACTERIA_ORDER.forEach(function (a) { g.abxEff[a] = 1 - Game.resistance(g, a); });
    g.stats.abxDoses++;
    var any = g.enemies.some(function (e) { return !e.dead && e.kind === 'bacteria'; });
    g.events.push({ type: 'abx', bacteria: any });
    return true;
  };

  function abxTick(g, dt) {
    var R = CTD.RULES, src = { kind: 'abx', tower: null };
    for (var i = 0, n = g.enemies.length; i < n; i++) {
      var e = g.enemies[i];
      if (e.dead || e.kind !== 'bacteria') continue;
      var a = e.antigen;
      if (!g.abxHit[a]) {
        // the survivors of this dose are the ones that cope with it best
        g.abxHit[a] = true;
        g.resist[a] = Math.min(R.resistMax, Game.resistance(g, a) + CTD.ANTIGENS[a].resistGain);
        g.events.push({ type: 'resist', antigen: a, value: g.resist[a], was: 1 - g.abxEff[a] });
      }
      CTD.Enemies.damage(g, e, (R.abxDamage / R.abxTime) * e.hpMul * g.abxEff[a] * dt, src);
    }
  }

  // --- waves ---

  Game.nextWaveSpec = function (g) {
    return CTD.Waves.get(g.mode, g.wave + 1, g.seed);
  };

  Game.startWave = function (g) {
    if ((g.inWave && !g.sham) || g.over) return false;
    g.sham = false; // (a real wave takes over from a sham one)
    var spec = Game.nextWaveSpec(g);
    g.wave++;
    g.inWave = true;
    g.waveClock = 0;
    g.hpMul = spec.hp;
    g.queue = [];
    spec.g.forEach(function (grp) {
      for (var i = 0; i < grp[1]; i++) g.queue.push({ t: grp[3] + i * grp[2], type: grp[0] });
    });
    g.queue.sort(function (a, b) { return a.t - b.t; });
    CTD.Wall.startWave(g);
    CTD.Tumor.startWave(g, spec); // a tumor begins, or the one there is carries on
    // an injury: everything comes through a cut. (If no room for one can be found,
    // which should never happen, the same pathogens walk in at the entry instead.)
    if (spec.injury && !CTD.Injury.start(g, spec.injury === 2 ? 2 : 1)) {
      CTD.RULES.cutPool.forEach(function (p, k) {
        for (var i = 0; i < p[1] * 4; i++) g.queue.push({ t: k * 2 + i * 1.2, type: p[0] });
      });
      g.queue.sort(function (a, b) { return a.t - b.t; });
    }
    g.events.push({ type: 'waveStart', wave: g.wave });
    return true;
  };

  function endWave(g) {
    var R = CTD.RULES;
    g.inWave = false;
    var bonus = R.waveBonusBase + R.waveBonusPerWave * g.wave;
    g.atp += bonus;
    g.stats.atpEarned += bonus;
    g.serumT = 0;
    g.artT = 0;
    g.abxT = 0;
    for (var a in g.resist) g.resist[a] = Math.max(0, g.resist[a] - R.resistDecay);
    var mutated = CTD.Adaptive.mutateHiv(g);
    CTD.Tumor.endWave(g);
    g.events.push({ type: 'waveEnd', wave: g.wave, bonus: bonus, hivMutated: mutated });
    if (g.mode === 'class' && g.wave === R.classWaves && !g.won) {
      g.won = true;
      g.events.push({ type: 'win' });
    }
  }

  // Serum: every free virus and bacterium (except HIV) is tagged, slowed and slowly neutralised.
  function serumTick(g, dt) {
    var src = { kind: 'serum', tower: null };
    for (var i = 0, n = g.enemies.length; i < n; i++) {
      var e = g.enemies[i];
      if (e.dead || e.kind === 'cell' || e.kind === 'tumor' || e.antigen === 'hiv') continue; // (donated antibodies know nothing of this tumor)
      e.tagT = Math.max(e.tagT, 0.5);
      CTD.Enemies.slow(e, 0.7, 0.5);
      CTD.Enemies.damage(g, e, 1.2 * g.hpMul * dt, src);
    }
  }

  // Advance the simulation by dt seconds (call with a fixed small step).
  Game.step = function (g, dt) {
    if (g.over) return;
    g.time += dt;
    if (g.serumCd > 0) g.serumCd -= dt;
    if (g.artCd > 0) g.artCd -= dt;
    if (g.serumT > 0) { g.serumT -= dt; serumTick(g, dt); }
    if (g.artT > 0) g.artT -= dt;
    if (g.abxCd > 0) g.abxCd -= dt;
    if (g.abxT > 0) { abxTick(g, Math.min(dt, g.abxT)); g.abxT -= dt; }

    if (g.inWave) {
      g.waveClock += dt;
      while (g.queue.length && g.queue[0].t <= g.waveClock) {
        CTD.Enemies.spawn(g, g.queue.shift().type, 0, { hpMul: g.hpMul });
      }
    }

    CTD.Towers.updateClouds(g, dt);
    CTD.Tumor.update(g, dt);
    CTD.Adaptive.update(g, dt);
    CTD.Towers.update(g, dt);
    CTD.Towers.updateUnits(g, dt);
    CTD.Towers.updateShots(g, dt);
    CTD.Towers.updateGranules(g, dt);
    CTD.Tunnels.update(g, dt);
    CTD.Injury.update(g, dt);
    CTD.Enemies.update(g, dt);
    CTD.Wall.update(g, dt);

    // an infected wall cell does not hold the wave up: it can stay for several waves
    var alive = false;
    for (var i = 0; i < g.enemies.length; i++) if (!g.enemies[i].dead && !g.enemies[i].wallCell) { alive = true; break; }
    g.enemies = g.enemies.filter(function (e) { return !e.dead; });

    // a wave with a cut in it cannot end until the cut is sealed
    if (g.inWave && !g.hold && !g.queue.length && !alive && !CTD.Injury.pending(g) && !g.over) endWave(g);
  };
})();
