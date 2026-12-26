// Wave scripts for Class mode, and the generator for Freeplay.
// Each group is [enemy type, how many, seconds between spawns, seconds after wave start].
// `hp` multiplies every enemy's health for that wave.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});

  var CLASS = [
    /* 1 */ { hp: 1.0, g: [['common', 12, 1.1, 0]] },
    /* 2 */ { hp: 1.0, g: [['common', 18, 0.8, 0], ['commonFast', 5, 0.9, 10]] },
    /* 3 */ { hp: 1.05, g: [['common', 16, 0.7, 0], ['commonFast', 8, 0.6, 6], ['cell_common', 1, 0, 9]] },
    /* 4 */ { hp: 1.1, g: [['common', 14, 0.7, 0], ['cloaked', 8, 1.2, 5], ['cell_common', 1, 0, 14]] },
    /* 5 */ { hp: 1.15, g: [['cloaked', 14, 0.9, 0], ['commonFast', 12, 0.5, 4], ['commonTough', 4, 2, 6], ['cell_common', 2, 6, 10]] },
    /* 6 */ { hp: 1.25, g: [['common', 14, 0.6, 0], ['stealth', 8, 1.6, 6], ['cell_cloaked', 1, 0, 12]] },
    /* 7 */ { hp: 1.35, g: [['stealth', 14, 1.1, 0], ['cloaked', 12, 0.9, 3], ['commonTough', 5, 2, 5], ['cell_stealth', 1, 0, 14]] },
    /* 8 */ { hp: 1.5, g: [['stealth', 20, 0.8, 0], ['commonTough', 10, 1.4, 2], ['cell_cloaked', 2, 7, 8], ['cell_stealth', 2, 7, 12]] },
    /* 9 */ { hp: 1.65, g: [['commonFast', 24, 0.35, 0], ['cloaked', 16, 0.7, 4], ['stealth', 14, 0.8, 8], ['cell_common', 3, 5, 6], ['cell_stealth', 1, 0, 20]] },
    /* 10 */ { hp: 1.8, g: [['common', 20, 0.5, 0], ['stealth', 12, 0.9, 5], ['syn_common', 1, 0, 10], ['cloaked', 12, 0.8, 16]] },
    /* 11 */ { hp: 2.0, g: [['commonTough', 14, 0.9, 0], ['stealth', 22, 0.6, 3], ['cloaked', 18, 0.6, 8], ['cell_cloaked', 3, 5, 6], ['cell_stealth', 3, 5, 9]] },
    /* 12 */ { hp: 2.1, g: [['common', 20, 0.5, 0], ['hiv', 10, 1.4, 6], ['stealth', 10, 0.9, 10], ['cell_common', 2, 6, 8]] },
    /* 13 */ { hp: 2.25, g: [['hiv', 18, 0.9, 0], ['stealth', 16, 0.7, 4], ['commonTough', 10, 1.2, 6], ['cell_hiv', 2, 8, 10], ['cell_stealth', 2, 8, 14]] },
    /* 14 */ { hp: 2.4, g: [['hiv', 24, 0.7, 0], ['cloaked', 20, 0.5, 5], ['cell_hiv', 3, 6, 8], ['syn_stealth', 1, 0, 16], ['stealth', 14, 0.8, 18]] },
    /* 15 */ { hp: 2.6, g: [['commonFast', 30, 0.3, 0], ['hiv', 26, 0.6, 4], ['stealth', 24, 0.6, 8], ['cloaked', 20, 0.6, 12], ['cell_hiv', 3, 6, 10], ['cell_stealth', 3, 6, 14], ['syn_hiv', 1, 0, 22], ['syn_common', 1, 0, 30]] },
    // Bacteria: one new species a wave, with viruses mixed in so the adaptive chain still matters.
    /* 16 */ { hp: 2.7, g: [['common', 20, 0.5, 0], ['staph', 10, 1.5, 4], ['cloaked', 12, 0.8, 10], ['staph', 8, 0.9, 22]] },
    /* 17 */ { hp: 2.8, g: [['ecoli', 12, 1.8, 0], ['stealth', 16, 0.7, 3], ['staph', 10, 1.2, 12], ['cell_common', 2, 6, 10], ['ecoli', 10, 1.3, 24]] },
    /* 18 */ { hp: 2.9, g: [['strep', 10, 1.6, 0], ['commonTough', 12, 1, 4], ['ecoli', 10, 1.8, 10], ['cell_stealth', 2, 6, 14], ['strep', 8, 1.2, 22], ['staph', 8, 1.2, 28]] },
    /* 19 */ { hp: 3.0, g: [['tb', 5, 5, 0], ['hiv', 14, 0.9, 4], ['staph', 12, 1.1, 8], ['cell_hiv', 2, 7, 12], ['strep', 6, 1.5, 18], ['tb', 4, 5, 24]] },
    /* 20 */ { hp: 3.2, g: [['commonFast', 24, 0.35, 0], ['staph', 12, 1, 3], ['ecoli', 10, 1.5, 6], ['hiv', 18, 0.8, 10], ['strep', 10, 1.2, 14], ['cell_hiv', 2, 7, 16], ['tb', 4, 4, 18], ['stealth', 18, 0.7, 22], ['plague', 1, 0, 26]] },
    // Parasites: the worm, with Strep and Staph alongside so the eosinophil's repairs and healing matter.
    /* 21 */ { hp: 3.3, g: [['common', 20, 0.5, 0], ['worm', 1, 0, 5], ['strep', 8, 1.5, 8], ['stealth', 14, 0.8, 14], ['staph', 10, 1.2, 20], ['cell_common', 2, 6, 24]] },
    // A quieter wave, with no worm: time to rebuild and save up before the injury.
    /* 22 */ { hp: 3.35, g: [['common', 18, 0.6, 0], ['staph', 8, 1.4, 5], ['stealth', 12, 0.9, 10], ['ecoli', 8, 1.6, 18], ['cell_cloaked', 2, 6, 22], ['cloaked', 12, 0.8, 26]] },
    // An injury: nothing walks in at the entry. Everything comes through a cut (see
    // sim/injury.js and the cut... entries of CTD.RULES), until the player seals it.
    /* 23 */ { hp: 3.4, injury: true, g: [] },
    /* 24 */ { hp: 3.4, g: [['commonFast', 24, 0.35, 0], ['worm', 1, 0, 4], ['staph', 12, 1, 6], ['hiv', 18, 0.8, 10], ['strep', 10, 1.2, 14], ['cell_hiv', 2, 7, 16], ['ecoli', 10, 1.5, 20], ['tb', 4, 4, 24], ['stealth', 18, 0.7, 28], ['plague', 1, 0, 32], ['worm', 1, 0, 40]] },
    // Cancer: as this wave starts a wall cell turns into a tumor (see sim/tumor.js and
    // the tumor... entries of CTD.RULES). The waves from here to the last are lighter
    // than wave 24 and no tougher (same `hp`): the tumor is the problem, and it takes
    // several waves to play out. Wave 30, the finale, is wave 24 over again.
    /* 25 */ { hp: 3.4, cancer: true, g: [['common', 18, 0.6, 0], ['cloaked', 12, 0.8, 6], ['staph', 8, 1.4, 12], ['cell_common', 2, 6, 18], ['stealth', 12, 0.9, 24]] },
    /* 26 */ { hp: 3.4, g: [['commonFast', 20, 0.4, 0], ['ecoli', 8, 1.6, 5], ['stealth', 14, 0.8, 10], ['cell_stealth', 2, 6, 16], ['strep', 8, 1.4, 22], ['hiv', 12, 0.9, 28]] },
    /* 27 */ { hp: 3.4, g: [['common', 20, 0.5, 0], ['staph', 10, 1.2, 4], ['syn_common', 1, 0, 10], ['cloaked', 14, 0.7, 14], ['tb', 3, 5, 20], ['cell_hiv', 2, 7, 26], ['stealth', 14, 0.8, 30]] },
    /* 28 */ { hp: 3.4, g: [['commonTough', 12, 1, 0], ['worm', 1, 0, 5], ['strep', 8, 1.4, 8], ['hiv', 16, 0.8, 14], ['ecoli', 10, 1.5, 20], ['cell_cloaked', 2, 6, 26], ['stealth', 16, 0.7, 30]] },
    /* 29 */ { hp: 3.4, g: [['commonFast', 24, 0.35, 0], ['staph', 12, 1, 4], ['syn_stealth', 1, 0, 10], ['hiv', 16, 0.8, 12], ['strep', 8, 1.3, 18], ['tb', 4, 4, 22], ['cell_hiv', 2, 7, 26], ['stealth', 16, 0.7, 30]] },
    /* 30 */ { hp: 3.4, g: [['commonFast', 24, 0.35, 0], ['worm', 1, 0, 4], ['staph', 12, 1, 6], ['hiv', 18, 0.8, 10], ['strep', 10, 1.2, 14], ['cell_hiv', 2, 7, 16], ['ecoli', 10, 1.5, 20], ['tb', 4, 4, 24], ['stealth', 18, 0.7, 28], ['plague', 1, 0, 32], ['worm', 1, 0, 40]] }
  ];

  // Rough "cost" of each enemy when the Freeplay generator spends its budget.
  var COST = {
    common: 1, commonFast: 1.2, commonTough: 3, cloaked: 2.5, stealth: 3, hiv: 4,
    staph: 8, ecoli: 7, strep: 8, tb: 24, plague: 95, worm: 110,
    cell_common: 14, cell_cloaked: 16, cell_stealth: 18, cell_hiv: 20,
    syn_common: 70, syn_stealth: 80, syn_hiv: 90
  };

  // After the last scripted Class wave the generator carries on from where the
  // script stopped, and climbs slowly. Wave `after` past the script has
  //   health  = the last scripted wave's, x `hp` per wave (compounding)
  //   budget  = `budget` + `budgetStep` per wave, split over `groups` groups
  //             (+1 group every `groupEvery` waves). For scale, the last scripted
  //             wave, a finale, is worth about 850.
  //   groups  = sized like the scripted ones: at most `cap[kind]` enemies, growing
  //             by `capStep[kind]` per wave, `gap[kind]` seconds apart (shrinking by
  //             `gapStep` per wave, never under `gapMin` of that), and one group
  //             starting every `stagger` seconds instead of all at once
  //   bosses  = at most `bosses` groups of syncytia / plague / worms (+1 every
  //             `bossEvery` waves), each of 1 (+1 every two `bossEvery` waves). The
  //             dice decide how many of those a wave gets, but never fewer than one
  //             group for every `bossSure` waves past the script: the further in,
  //             the more bosses, and no wave without one.
  //   injury  = the fixed chance that a wave is an injury instead (see sim/injury.js),
  //             and `injuryDouble` the chance that it is a double one (two cuts at once).
  //             Neither ever grows. Menu Freeplay uses the same chances from wave
  //             `injuryFreeplay`, and has its own boss rule (see `generate`).
  //   cancer  = the fixed chance that a wall cell turns into a tumor as an ordinary
  //             wave starts (never while there is a tumor already, or what one left
  //             behind; see sim/tumor.js). Menu Freeplay: from wave `cancerFreeplay`.
  var AFTER = {
    injury: 0.10, injuryDouble: 0.05, injuryFreeplay: 10, cancer: 0.05, cancerFreeplay: 12,
    hp: 1.035, budget: 640, budgetStep: 40, groups: 8, groupEvery: 4, stagger: 5,
    bosses: 2, bossEvery: 4, bossSure: 5,
    cap: { virus: 24, bacteria: 10, tough: 3 }, capStep: { virus: 2, bacteria: 0.5, tough: 0.25 },
    gap: { virus: 0.7, bacteria: 1.4, tough: 5.5 }, gapStep: 0.01, gapMin: 0.6
  };

  function poolFor(level) {
    var pool = ['common', 'commonFast', 'commonTough', 'cloaked', 'stealth', 'cell_common', 'cell_cloaked', 'cell_stealth'];
    if (level >= 5) pool.push('staph', 'ecoli');
    if (level >= 8) pool.push('strep');
    if (level >= 12) pool.push('tb');
    if (level >= 9) pool.push('hiv', 'hiv', 'cell_hiv');
    if (level >= 11) pool.push('syn_common', 'syn_stealth');
    if (level >= 14) pool.push('syn_hiv', 'plague');
    if (level >= 16) pool.push('worm');
    return pool;
  }

  function isBoss(type) { return COST[type] >= 60; }

  // Freeplay: every wave generated, on its own steeper curve. A boss group holds up
  // to 1 boss (+1 every 9 levels), and from level 14 every wave has at least one boss
  // group (+1 every 5 levels) whatever the dice say.
  function generate(level, seed) {
    var rng = CTD.makeRng(seed + level * 7919);
    var pool = poolFor(level);
    var budget = 40 + level * level * 1.5;
    var hp = 1 + 0.12 * (level - 1);
    if (level > 16) hp *= Math.pow(1.06, level - 16);
    var groups = [];
    var nGroups = 4 + Math.min(4, Math.floor(level / 5));
    for (var i = 0; i < nGroups; i++) {
      var type = pool[Math.floor(rng() * pool.length)];
      var share = (budget / nGroups) * (0.7 + rng() * 0.6);
      var count = Math.max(1, Math.round(share / COST[type]));
      var big = COST[type] >= 10;
      if (isBoss(type)) count = Math.min(count, 1 + Math.floor(level / 9));
      var gap = big ? 4 + rng() * 3 : Math.max(0.22, 0.9 - level * 0.02) * (0.7 + rng() * 0.6);
      groups.push([type, count, gap, i * 3 + rng() * 4]);
    }
    sureBosses(groups, pool, rng, Math.floor((level - 9) / 5), 1 + Math.floor(level / 9), 5, nGroups * 3);
    return { hp: hp, g: groups };
  }

  // Tops a wave up to `sure` boss groups, each of 1 to `each` bosses `gap` seconds
  // apart, starting somewhere in the first `span` seconds.
  function sureBosses(groups, pool, rng, sure, each, gap, span) {
    var bosses = pool.filter(isBoss), have = groups.filter(function (grp) { return isBoss(grp[0]); }).length;
    for (; bosses.length && have < sure; have++) {
      groups.push([bosses[Math.floor(rng() * bosses.length)], 1 + Math.floor(rng() * each), gap * (0.8 + rng() * 0.4), (0.15 + 0.7 * rng()) * span]);
    }
  }

  // Class mode, wave `n` past the end of the script (see AFTER).
  function continueClass(n, seed) {
    var A = AFTER, after = n - CLASS.length;
    var rng = CTD.makeRng(seed + n * 7919);
    var pool = poolFor(n);
    var nGroups = A.groups + Math.floor(after / A.groupEvery);
    var budget = A.budget + A.budgetStep * after;
    var bossGroups = A.bosses + Math.floor(after / A.bossEvery), bossEach = 1 + Math.floor(after / (A.bossEvery * 2));
    var tighter = Math.max(A.gapMin, 1 - A.gapStep * after);
    var groups = [];
    for (var i = 0; i < nGroups; i++) {
      var type = pool[Math.floor(rng() * pool.length)];
      // enough bosses already: draw again
      while (isBoss(type) && bossGroups <= 0) type = pool[Math.floor(rng() * pool.length)];
      var def = CTD.ENEMIES[type];
      var kind = def.kind === 'virus' ? 'virus' : def.kind === 'bacteria' && COST[type] < 10 ? 'bacteria' : 'tough';
      var share = (budget / nGroups) * (0.7 + rng() * 0.6);
      var count = Math.max(1, Math.round(share / COST[type]));
      if (isBoss(type)) { count = Math.min(count, bossEach); bossGroups--; }
      else count = Math.min(count, Math.floor(A.cap[kind] + A.capStep[kind] * after));
      var gap = A.gap[kind] * tighter * (0.75 + rng() * 0.5);
      groups.push([type, count, gap, i * A.stagger + rng() * 4]);
    }
    sureBosses(groups, pool, rng, Math.floor(after / A.bossSure), bossEach, A.gap.tough * tighter, nGroups * A.stagger);
    return { hp: CLASS[CLASS.length - 1].hp * Math.pow(A.hp, after), g: groups };
  }

  CTD.Waves = {
    CLASS: CLASS, AFTER: AFTER, // (for the tests)
    // mode 'class': the first waves are scripted (the list above), later ones generated,
    //               picking up gently from the last scripted wave (see AFTER).
    // mode 'freeplay': every wave is generated, starting a little harder.
    get: function (mode, n, seed) {
      if (mode === 'class' && n <= CLASS.length) return CLASS[n - 1];
      var spec = mode === 'class' ? continueClass(n, seed || 1) : generate(n + 4, seed || 1);
      // now and then, an injury instead: the same wave of the same game always gives the same answer
      var first = mode === 'class' ? CLASS.length + 2 : AFTER.injuryFreeplay;
      var roll = n >= first ? CTD.makeRng((seed || 1) * 31 + n * 104729 + 11)() : 1;
      if (roll < AFTER.injuryDouble) return { hp: spec.hp, injury: 2, g: [] }; // two cuts at once
      if (roll < AFTER.injuryDouble + AFTER.injury) return { hp: spec.hp, injury: true, g: [] };
      // ...or a tumor begins, along with the wave
      var firstCancer = mode === 'class' ? CLASS.length + 2 : AFTER.cancerFreeplay;
      if (n >= firstCancer && CTD.makeRng((seed || 1) * 53 + n * 130003 + 29)() < AFTER.cancer) spec.cancer = true;
      return spec;
    },
    after: AFTER,
    // Count of each enemy type in a wave, for the "next wave" preview. For an injury:
    // what may come through the cut, with no numbers (it depends how long it stays open).
    summary: function (wave) {
      var out = {};
      if (wave.injury) CTD.RULES.cutPool.forEach(function (p) { out[p[0]] = 0; });
      wave.g.forEach(function (grp) {
        out[grp[0]] = (out[grp[0]] || 0) + grp[1];
      });
      return out;
    }
  };
})();
