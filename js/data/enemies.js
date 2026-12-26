// Enemy stats. Edit numbers here to rebalance; no game logic lives in this file.
//
// hp      health            shield  glycan shield: soaks up innate damage first
// speed   pixels / second   detect  chance an innate cell recognises it (1 = always, 0 = never)
// reward  ATP for a kill    leak    Body Health lost if it reaches the end
//
// kind: 'virus' (free virus), 'bacteria' (free bacterium), 'parasite' (a worm),
// 'protist' (Toxoplasma), 'cell' (infected body cell) or 'tumor' (a tumor cell, or a
// piece of tumor loose in the vessel). NK cells and killer T-cells attack 'cell' and
// 'bacteria'. Antibiotics only hurt 'bacteria'. Macrophages cannot swallow a
// 'parasite'. What can hurt a 'tumor' is decided in sim/tumor.js.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});

  // One antigen "colour" per virus family or bacterial species. Adaptive cells learn
  // these one at a time.
  //   noVaccine  : no vaccine can be bought (the reason is in text.js)
  //   bacteria   : a bacterial species
  //   parasite   : a parasite
  //   resistGain : antibiotic resistance this species gains each time a dose hits it (0..1)
  CTD.ANTIGENS = {
    common: { name: 'Common virus', color: '#6cc04a', dark: '#2f6b1c' },
    cloaked: { name: 'Cloaked virus', color: '#f08a24', dark: '#8a4a08' },
    stealth: { name: 'Stealth virus', color: '#9b6fe0', dark: '#4b2b8a' },
    hiv: { name: 'HIV', color: '#e0457b', dark: '#7d1740', noVaccine: true },
    staph: { name: 'Staph', color: '#f2c12e', dark: '#8a6400', bacteria: true, noVaccine: true, resistGain: 0.2 },
    ecoli: { name: 'E. coli', color: '#d8b98a', dark: '#7a5a2c', bacteria: true, noVaccine: true, resistGain: 0.18 },
    strep: { name: 'Strep', color: '#45aee6', dark: '#125480', bacteria: true, noVaccine: true, resistGain: 0.1 },
    tb: { name: 'TB', color: '#8a97ad', dark: '#3d485b', bacteria: true, resistGain: 0.4 },
    plague: { name: 'Plague', color: '#565064', dark: '#1f1b29', bacteria: true, noVaccine: true, resistGain: 0.12 },
    worm: { name: 'Worm', color: '#f5e6c4', dark: '#9c7440', parasite: true, noVaccine: true },
    // a tumor's clones, in the order they appear (see sim/tumor.js)
    tumor: { name: 'Tumor antigen A', color: '#d267a0', dark: '#7a2f5a', tumor: true, noVaccine: true },
    tumorB: { name: 'Tumor antigen B', color: '#4fb7a6', dark: '#1f6b5f', tumor: true, noVaccine: true },
    tumorC: { name: 'Tumor antigen C', color: '#d9a62e', dark: '#7d5a0c', tumor: true, noVaccine: true },
    // not in ANTIGEN_ORDER: nothing learns it, and it is not listed anywhere
    toxo: { name: 'Toxoplasma', color: '#f2a65a', dark: '#8a4b12' }
  };
  CTD.ANTIGEN_ORDER = ['common', 'cloaked', 'stealth', 'hiv', 'staph', 'ecoli', 'strep', 'tb', 'plague', 'worm', 'tumor', 'tumorB', 'tumorC'];
  CTD.BACTERIA_ORDER = ['staph', 'ecoli', 'strep', 'tb', 'plague'];

  var E = (CTD.ENEMIES = {
    common: {
      name: 'Common virus', kind: 'virus', antigen: 'common',
      hp: 10, shield: 0, speed: 62, radius: 9, reward: 3, leak: 1, detect: 1
    },
    commonFast: {
      name: 'Fast common virus', kind: 'virus', antigen: 'common',
      hp: 7, shield: 0, speed: 104, radius: 7, reward: 3, leak: 1, detect: 1
    },
    commonTough: {
      name: 'Tough common virus', kind: 'virus', antigen: 'common',
      hp: 34, shield: 0, speed: 48, radius: 12, reward: 6, leak: 2, detect: 1
    },
    cloaked: {
      name: 'Cloaked virus', kind: 'virus', antigen: 'cloaked',
      hp: 12, shield: 12, speed: 58, radius: 10, reward: 5, leak: 1, detect: 0.4
    },
    stealth: {
      name: 'Stealth virus', kind: 'virus', antigen: 'stealth',
      hp: 15, shield: 0, speed: 60, radius: 9, reward: 6, leak: 2, detect: 0
    },
    hiv: {
      name: 'HIV', kind: 'virus', antigen: 'hiv',
      hp: 15, shield: 8, speed: 56, radius: 9, reward: 7, leak: 2, detect: 0.5,
      drain: 2.5, drainRange: 95 // CD4 drained per second from helper T-cells in reach
    },

    // ---- bacteria: about as tough as an infected cell, and every innate cell sees them.
    // Staph aureus: its toxins hurt every immune cell within `range` (health per second).
    staph: {
      name: 'Staph aureus', kind: 'bacteria', antigen: 'staph',
      hp: 80, shield: 0, speed: 36, radius: 13, reward: 9, leak: 4, detect: 1,
      toxin: { dps: 2, range: 55 }
    },
    // E. coli: divides in two every `every` seconds, up to `gens` times (1 -> 2 -> 4 -> 8).
    ecoli: {
      name: 'E. coli', kind: 'bacteria', antigen: 'ecoli',
      hp: 50, shield: 0, speed: 46, radius: 11, reward: 5, leak: 2, detect: 1,
      divide: { every: 7, gens: 3 }
    },
    // Strep: at a weak spot in the vessel wall it has `chance` to start digging a
    // shortcut through the tissue, at `digSpeed` pixels per second (see sim/tunnels.js).
    strep: {
      name: 'Strep', kind: 'bacteria', antigen: 'strep',
      hp: 70, shield: 0, speed: 40, radius: 12, reward: 9, leak: 4, detect: 1,
      tunnel: { chance: 0.3, digSpeed: 16 }
    },
    // Tuberculosis: slow and very tough. Its waxy coat cuts innate damage to `waxy`
    // of normal, unless the attacker is a macrophage switched on by a helper T-cell.
    tb: {
      name: 'Tuberculosis (TB)', kind: 'bacteria', antigen: 'tb',
      hp: 240, shield: 0, speed: 22, radius: 13, reward: 18, leak: 8, detect: 1,
      waxy: 0.4
    },
    // Plague (Yersinia pestis): the boss of the bacteria. Two attacks.
    //   needle : every second it has `chance` to stab an immune cell within `range`. It
    //            stops moving and drains `dps` health per second until that cell dies
    //            (or is sold) or the plague itself is killed, then waits `rest` seconds.
    //            `paralyse`: the stabbed cell cannot act.
    //   cloud  : every `every` seconds (first after `first`) it leaves a cloud of `radius`
    //            that hangs there for `time` seconds. Immune cells inside it work at
    //            `rate` of their speed, do `damage` of their damage, and sample, present
    //            and pass on antigen at `present` of their speed.
    plague: {
      name: 'Plague', kind: 'bacteria', boss: true, antigen: 'plague',
      hp: 700, shield: 0, speed: 18, radius: 22, reward: 60, leak: 30, detect: 1,
      needle: { chance: 0.15, range: 85, dps: 10, rest: 5, paralyse: true },
      cloud: { every: 11, first: 4, radius: 105, time: 5, rate: 0.65, damage: 0.7, present: 0.4 }
    },

    // ---- parasites
    // Parasitic worm: huge, slow, and far too big for any cell to swallow (a
    // macrophage only takes bites). Everything does only `armor` of its normal damage to it, except mast cells, the neutrophils
    // they call in, and eosinophils. `length` is how much vessel its body covers
    // (drawing only: it is hit at its head).
    // Its health is set so that, before the wave's health multiplier, it takes one mast
    // cell (242 with its squad) and one and a half eosinophil flurries (700 each).
    worm: {
      name: 'Parasitic worm', kind: 'parasite', boss: true, antigen: 'worm',
      hp: 1300, shield: 0, speed: 18, radius: 25, reward: 80, leak: 40, detect: 1,
      armor: 0.1, length: 320
    },

    // ---- cancer (see sim/tumor.js, and the tumor... entries of CTD.RULES)
    // A tumor cell: it stays where it grew (`fixed`), and it is not on the list of
    // enemies in the vessel. Its health is multiplied by the wave's, as it was when the
    // tumor began. No innate cell recognises it.
    tumorCell: {
      name: 'Tumor cell', kind: 'tumor', antigen: 'tumor', fixed: true,
      hp: 200, shield: 0, speed: 0, radius: 12, reward: 6, leak: 0, detect: 0
    },
    // A piece of tumor that has broken off (metastasis). It travels down the vessel
    // like any invader. It shrinks as it is worn down, and what it costs at the end
    // (RULES.metDamage at most) shrinks with it.
    chunk: {
      name: 'Tumor piece (metastasis)', kind: 'tumor', antigen: 'tumor', chunk: true,
      hp: 520, shield: 0, speed: 20, radius: 21, reward: 30, leak: 40, detect: 0
    },

    // Toxoplasma: a one-celled parasite that looks suspiciously like a cat. It runs
    // fast, and somewhere between `from` and `to` of the way along the vessel it
    // slips into a wall cell and goes to sleep. It always gets into one before the
    // end unless it is killed first. As the game stands it then does nothing, but the
    // player is not told that. Catch it for a very big reward. (Phagocytes, granules
    // and antibodies can hurt it.)
    toxo: {
      name: 'Toxoplasma', kind: 'protist', antigen: 'toxo',
      hp: 45, shield: 0, speed: 112, radius: 12, reward: 1000, leak: 0, detect: 1,
      settle: { from: 0.45, to: 0.85 }
    }
  });

  // Infected cells: slow virus factories. They shed viruses while alive and burst
  // into more unless a killer T-cell or NK cell kills them cleanly.
  function infectedCell(antigen, virus, extra) {
    var def = {
      name: 'Infected cell (' + CTD.ANTIGENS[antigen].name + ')',
      kind: 'cell', antigen: antigen,
      hp: 110, shield: 0, speed: 30, radius: 20,
      reward: 10, cleanBonus: 18, leak: 8, detect: E[virus].detect,
      shed: { type: virus, every: 3.4 },
      burst: { type: virus, count: 6 }
    };
    for (var k in extra) def[k] = extra[k];
    E['cell_' + antigen] = def;
  }
  infectedCell('common', 'common');
  infectedCell('cloaked', 'cloaked');
  infectedCell('stealth', 'stealth');
  infectedCell('hiv', 'hiv', { drain: 5, drainRange: 115 });

  // Infected wall cells: a cell of the vessel wall that a virus got into (see
  // sim/wall.js). Treated like any other infected cell, but it stays where it is,
  // sheds nothing, and holds more viruses each wave (`burst.count` is not used: what
  // comes out is what is inside at the time).
  function wallCell(antigen, virus) {
    E['wall_' + antigen] = {
      name: 'Infected wall cell (' + CTD.ANTIGENS[antigen].name + ')',
      kind: 'cell', wall: true, antigen: antigen,
      hp: 90, shield: 0, speed: 0, radius: 13,
      reward: 10, cleanBonus: 18, leak: 0, detect: E[virus].detect,
      burst: { type: virus, count: 2 }
    };
  }
  wallCell('common', 'common');
  wallCell('cloaked', 'cloaked');
  wallCell('stealth', 'stealth');

  // Syncytium: many infected cells fused into one giant. Boss enemy.
  function syncytium(antigen, virus) {
    E['syn_' + antigen] = {
      name: 'Syncytium (' + CTD.ANTIGENS[antigen].name + ')',
      kind: 'cell', boss: true, antigen: antigen,
      hp: 650, shield: 0, speed: 20, radius: 32,
      reward: 40, cleanBonus: 80, leak: 30, detect: E[virus].detect,
      shed: { type: virus, every: 1.7 },
      burst: { type: 'cell_' + antigen, count: 3 },
      drain: E[virus].drain ? 7 : 0, drainRange: 130
    };
  }
  syncytium('common', 'common');
  syncytium('stealth', 'stealth');
  syncytium('hiv', 'hiv');
})();
