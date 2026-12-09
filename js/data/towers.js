// Defender (immune cell) stats, prices and upgrade tracks.
// Edit numbers here to rebalance; wording lives in text.js.
//
// Upgrade tracks: `mul` multiplies a stat, `set` replaces it, `add` adds to it.
// Each array holds the value at level 1, 2, 3...
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});

  CTD.RULES = {
    startAtp: 400,
    startHealth: 100,
    sellBack: 0.7,
    waveBonusBase: 100,
    waveBonusPerWave: 15,
    sampleThreshold: 12, // antigen samples a presenter needs before it can present
    primeTime: 6, // seconds for a helper T-cell to be primed (at speed 1)
    learnTime: 4, // seconds for a B / killer T cell to be activated by a helper
    relayTime: 4, // seconds for one dendritic cell to pass an antigen on to the next (at speed 1)
    unhelpedOutput: 0.25, // B / killer T output without a living, active helper T in range
    cd4Regen: 2, // helper T CD4 recovered per second when HIV is not attacking it
    cd4DrainCap: 12, // most CD4 one helper T can lose per second, however much HIV is near
    vaccineCost: 150,
    vaccineWaves: 5,
    serumCost: 90,
    serumTime: 10,
    serumCooldown: 25,
    artCost: 110,
    artTime: 20,
    artCooldown: 30,
    adaptiveUnlockWave: 4,
    artUnlockWave: 12,
    classWaves: 20,

    // --- bacteria
    bacteriaWave: 16, // Class mode: bacteria, and antibiotics, arrive from this wave
    // Antibiotics: a dose rains for abxTime seconds and does abxDamage in total to every
    // bacterium (scaled with the wave like enemy health), less that species' resistance.
    abxCost: 120,
    abxTime: 4,
    abxDamage: 90,
    abxCooldown: 20,
    resistMax: 0.9, // resistance never goes above this (0.9 = antibiotics do 10%)
    resistDecay: 0.05, // resistance lost by every species at the end of each wave
    // Immune cells have health. Only bacterial toxins (Staph) take it away.
    cellHealth: 100,
    cellRegen: 5, // health recovered per second...
    cellRegenDelay: 1.5, // ...once it has been safe for this long
    toxinCap: 8, // most health one cell can lose per second, however many Staph are near
    // Strep tunnels (see sim/tunnels.js)
    maxTunnels: 2, // open at the same time
    tunnelFollow: 0.5, // chance that a pathogen reaching a tunnel mouth takes it
    tunnelOpen: 5, // seconds a finished tunnel stays fully open before it starts to heal
    tunnelHeal: 12 // pixels per second the healed part grows, in each direction
  };

  CTD.TOWER_ORDER = ['macrophage', 'neutrophil', 'nk', 'dc', 'helperT', 'bcell', 'killerT'];

  CTD.TOWERS = {
    macrophage: {
      arm: 'innate', cost: 110, radius: 17,
      stats: { range: 78, damage: 5, cooldown: 0.75, presentRange: 70, presentSpeed: 0.33, samplePerKill: 1 },
      upgrades: [
        { key: 'damage', costs: [70, 120, 200], mul: { damage: [1.5, 2.2, 3.2] } },
        { key: 'range', costs: [50, 90, 140], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'speed', costs: [60, 110, 180], mul: { cooldown: [0.8, 0.64, 0.5] } },
        { key: 'present', costs: [50, 80, 120], mul: { presentSpeed: [1.5, 2.2, 3], presentRange: [1.2, 1.4, 1.6] }, set: { samplePerKill: [2, 3, 4] } }
      ]
    },
    neutrophil: {
      // Single use: it charges once, bursts into a net, and is gone. Cheap, no upgrades.
      // windup / fuse are the seconds it spends revving up and swelling before the burst.
      arm: 'innate', cost: 40, radius: 13, consumable: true,
      // vsBacteria: its net does this many times the damage to bacteria.
      stats: { range: 115, damage: 30, blast: 62, flySpeed: 260, windup: 0.4, fuse: 0.65, slow: 0.45, slowTime: 3, vsBacteria: 3 },
      upgrades: []
    },
    nk: {
      // Fires a volley of `granules`. Each flies at `granuleSpeed`, latches onto the
      // infected cell, and bursts `fuse` seconds later for `damage`.
      arm: 'innate', cost: 180, radius: 16,
      stats: { range: 105, damage: 18, cooldown: 1.1, granules: 2, granuleSpeed: 230, fuse: 0.4 },
      upgrades: [
        { key: 'damage', costs: [80, 140, 220], mul: { damage: [1.6, 2.4, 3.5] } },
        { key: 'range', costs: [60, 100, 160], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'speed', costs: [70, 120, 190], mul: { cooldown: [0.8, 0.64, 0.5], granuleSpeed: [1.25, 1.55, 1.9] } },
        { key: 'count', costs: [120, 200], add: { granules: [1, 2] } }
      ]
    },
    dc: {
      arm: 'innate', cost: 180, radius: 17,
      stats: { range: 135, sampleRate: 1, presentSpeed: 1, buff: 0.15 },
      upgrades: [
        { key: 'range', costs: [70, 110, 170], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'present', costs: [70, 120, 180], mul: { sampleRate: [1.5, 2.2, 3], presentSpeed: [1.4, 1.9, 2.5] } },
        { key: 'buff', costs: [80, 130, 200], set: { buff: [0.22, 0.3, 0.4] } }
      ]
    },
    helperT: {
      arm: 'adaptive', cost: 150, radius: 15,
      stats: { range: 105, primeSpeed: 1, macBoost: 0.3, cd4: 100 },
      upgrades: [
        { key: 'range', costs: [60, 100, 150], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'speed', costs: [70, 120, 180], mul: { primeSpeed: [1.5, 2.2, 3] } },
        { key: 'boost', costs: [70, 120, 180], set: { macBoost: [0.5, 0.75, 1] } }
      ]
    },
    bcell: {
      arm: 'adaptive', cost: 200, radius: 15,
      stats: { range: 150, damage: 1.6, cooldown: 0.28, tagTime: 3, slow: 0.8 },
      upgrades: [
        { key: 'speed', costs: [80, 130, 210], mul: { cooldown: [0.8, 0.62, 0.48] } },
        { key: 'range', costs: [60, 100, 160], mul: { range: [1.12, 1.25, 1.4] } },
        { key: 'damage', costs: [80, 140, 220], mul: { damage: [1.5, 2.2, 3.2], tagTime: [1.3, 1.6, 2] } },
        { key: 'plasma', costs: [380], mul: { cooldown: [0.55] } }
      ]
    },
    killerT: {
      // One shot at a time, in stages (all in seconds):
      //   probeTime : checking an infected cell's MHC
      //   aimTime   : taking aim along the laser sight (the CD28 lock)
      //   lockFlash : the beat between "locked" and the shot
      //   recover   : pause after the shot
      // `damage` kills an ordinary infected cell outright up to wave 18 of Class mode.
      // `vsBacteria` scales the shot against bacteria: infected cells are its real job.
      // An upgrade with `locked: true` is shown greyed out and cannot be bought yet.
      arm: 'adaptive', cost: 220, radius: 15,
      stats: { range: 115, damage: 320, vsBacteria: 0.5, probeTime: 0.6, aimTime: 1.8, lockFlash: 0.45, recover: 0.6 },
      upgrades: [
        { key: 'aim', costs: [80, 130, 210], mul: { aimTime: [0.8, 0.62, 0.48] } },
        { key: 'range', costs: [60, 100, 160], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'damage', costs: [90, 150, 240], mul: { damage: [1.6, 2.4, 3.5] } },
        { key: 'probe', costs: [50, 90, 140], mul: { probeTime: [0.7, 0.5, 0.35] } },
        { key: 'car', costs: [], locked: true }
      ]
    }
  };
})();
