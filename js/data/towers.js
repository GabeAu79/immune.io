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
    classWaves: 24,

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
    tunnelHeal: 12, // pixels per second the healed part grows, in each direction

    // --- parasites
    parasiteWave: 21, // Class mode: the worm, mast cells and eosinophils arrive from this wave
    granuleMax: 90, // most eosinophil granules that can lie on the vessel at once (whole field)

    // --- vessel wall cells (see sim/wall.js)
    wallSpacing: 22, // pixels from one wall cell to the next
    wallWave: 9, // Class mode: viruses can infect wall cells from this wave (Freeplay: wallWaveFreeplay)
    wallWaveFreeplay: 3,
    wallChance: 0.02, // chance that a virus is one that will infect a wall cell, in that first wave...
    wallChanceStep: 0.003, // ...growing by this much every wave after it...
    wallChanceMax: 0.06, // ...up to this
    wallMax: 4, // most wall cells infected at the same time
    wallLoad: [2, 5, 9], // viruses inside an infected wall cell in the wave it was infected, the next, and the one after
    wallLyse: 14, // viruses set free when it breaks open by itself, in the wave after those
    wallRegrow: 40, // seconds until a burst wall cell is replaced by its neighbour dividing
    wallRegrowClean: 6, // the same after a clean kill by an NK cell or killer T-cell
    wallGrowTime: 0.9, // seconds the new cell takes to grow to full size (drawing only)
    wallShortcut: 1.6, // a Strep goes through a gap only if the shortcut skips this many times its own length of vessel...
    wallShortcutLen: 240, // ...and is no longer than this (pixels)
    wallCapTime: 3, // seconds a Strep needs to kill the wall cell capping a tunnel route, before it can dig
    wallCapGap: 7, // pixels from the middle of that wall cell to the front of the Strep attacking it: it stays in the vessel, beside the cell

    // --- an injury: a cut that pathogens pour in through (see sim/injury.js).
    // Which wave it is in Class mode, and how rare it is afterwards, are in data/waves.js.
    cutOpenTime: 2.6, // seconds the cut takes to tear open; nothing comes through until then
    cutShoveTime: 0.7, // seconds an immune cell takes to slide out of the way (drawing only)
    cutStretches: [5, 6], // fewest and most stretches, each with its own entry point into the vessel
    cutLength: [390, 480], // shortest and longest cut, in pixels
    cutReach: 170, // no stretch is further than this from the vessel
    cutReachPath: 0.56, // every entry point is in this first part of the vessel's length
    cutBurst: 80, // pathogens in the first rush (all stretches together)...
    cutBurstTime: 6, // ...which lasts this many seconds
    cutRate: 0.3, // after the rush: pathogens per second from each open stretch...
    cutLull: 20, // ...for this many seconds (time to earn the platelets); and from then on...
    cutDouble: 10, // ...twice as many every this many seconds...
    cutTough: 15, // ...and, once the flood has doubled twice, each one twice as tough every this many seconds. Nothing holds that for long: an open cut cannot be farmed.
    cutTwinSize: 0.8, // a double injury: each of the two cuts is this much of the usual length...
    cutTwinBurst: 0.7, // ...and has this much of the usual first rush (so 1.4 times as many in all)
    cutHp: 0.4, // health of what comes through the cut, compared with the same invader in an ordinary wave (there are a great many of them)
    cutCrowd: 450, // no more come through while this many invaders are on the field (so the page stays smooth)
    // what comes through, and how often compared with the others: skin bacteria, a
    // bacterium from soil and dirty water, and some viruses
    cutPool: [['staph', 5], ['strep', 3], ['ecoli', 1], ['common', 3], ['commonFast', 2]],
    plateletCost: 70, // ATP to plug one stretch
    plateletTime: 25, // seconds a plug holds, unless every stretch is plugged at once (then the cut is sealed)
    // Inflammation: immune cells within inflameRange pixels of the cut do everything
    // this much faster (0.5 = 50%), while it is open and until the wave is over.
    inflameSpeed: 0.5,
    inflameRange: 150,
    cutFadeTime: 5, // seconds the scab takes to fade once the wave is over (nothing can be placed on it until then)

    // --- Toxoplasma (an easter egg)
    toxoWave: 10, // Class mode: one may turn up from this wave (Freeplay: toxoWaveFreeplay)
    toxoWaveFreeplay: 4,
    toxoChance: 0.15, // chance per wave
    toxoMax: 3 // no more appear once this many are asleep in wall cells
  };

  CTD.TOWER_ORDER = ['macrophage', 'neutrophil', 'nk', 'dc', 'mast', 'eosinophil', 'helperT', 'bcell', 'killerT'];

  // `forms`: how a cell's look changes as it is upgraded (Towers.look; drawn by
  // Draw.tower; it changes nothing else). Every cell has three looks.
  //   { second: n }              a cell that only attacks, or only supports: its second
  //                              look at n upgrades bought in all, its final one when
  //                              every upgrade is at its maximum
  //   { second: n, final: key }  the B cell: its final look comes with one upgrade (it
  //                              becomes a plasma cell). It keeps the gear of its second
  //                              look only if it has n of the other upgrades too.
  //   { attack: [keys], support: [keys] }
  //                              a cell that does both: one set of details when every
  //                              attack upgrade is at its maximum, another for the
  //                              support upgrades; with both sets (so with everything
  //                              at its maximum) it is in its final look
  CTD.TOWERS = {
    macrophage: {
      arm: 'innate', cost: 110, radius: 17, forms: { attack: ['damage', 'range', 'speed'], support: ['present'] },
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
      arm: 'innate', cost: 180, radius: 16, forms: { second: 4 },
      stats: { range: 105, damage: 18, cooldown: 1.1, granules: 2, granuleSpeed: 230, fuse: 0.4 },
      upgrades: [
        { key: 'damage', costs: [80, 140, 220], mul: { damage: [1.6, 2.4, 3.5] } },
        { key: 'range', costs: [60, 100, 160], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'speed', costs: [70, 120, 190], mul: { cooldown: [0.8, 0.64, 0.5], granuleSpeed: [1.25, 1.55, 1.9] } },
        { key: 'count', costs: [120, 200], add: { granules: [1, 2] } }
      ]
    },
    dc: {
      arm: 'innate', cost: 180, radius: 17, forms: { second: 3 },
      stats: { range: 135, sampleRate: 1, presentSpeed: 1, buff: 0.15 },
      upgrades: [
        { key: 'range', costs: [70, 110, 170], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'present', costs: [70, 120, 180], mul: { sampleRate: [1.5, 2.2, 3], presentSpeed: [1.4, 1.9, 2.5] } },
        { key: 'buff', costs: [80, 130, 200], set: { buff: [0.22, 0.3, 0.4] } }
      ]
    },
    mast: {
      // Single use, like a neutrophil: it waits, charges the busiest group it recognises
      // and bursts, emptying its granules (`damage` within `blast`).
      //   vsParasite : a parasite in the blast takes this many times the damage, and is
      //                marked for the eosinophils
      //   squad      : it always calls in this many neutrophils. The first arrives
      //                `squadDelay` seconds after the burst, the rest `squadGap` apart, and
      //                each throws a net (`squadDamage`, triple to bacteria) on the same spot
      // `unlock`: the RULES entry holding the Class mode wave it becomes available.
      arm: 'innate', cost: 180, radius: 14, consumable: true, unlock: 'parasiteWave',
      stats: {
        range: 115, damage: 40, blast: 70, flySpeed: 240, windup: 0.4, fuse: 0.7, slow: 0.6, slowTime: 2,
        vsBacteria: 1, vsParasite: 5, squad: 3, squadDelay: 0.9, squadGap: 0.35, squadDamage: 9
      },
      upgrades: []
    },
    eosinophil: {
      // A support cell with four jobs.
      //   granules : it tosses one onto the vessel every `tossEvery` seconds, between
      //              waves too, until `stock` of its own are lying there. A granule does
      //              `granuleDamage` to the first free pathogen that runs over it
      //              (x `vsParasite` to a parasite) and is used up. Granules stay
      //              between waves.
      //   repair   : Strep tunnels in range are dug `repair` times slower and close
      //              `repair` times faster.
      //   heal     : immune cells in range regain `heal` health per second, even while
      //              under attack. 0 until the first Healing upgrade, and always less
      //              than the plague's needle takes.
      //   flurry   : when a parasite marked by a mast cell comes into range it drops
      //              everything and spends `armTime` seconds making anti-parasite granules.
      //              Then it flash-steps to the parasite and blinks to `slashes` places along
      //              it over `flurry` seconds, and is back home before anything shows. `beat`
      //              seconds later the cuts open: `strikeDamage` to that one parasite
      //              and nothing else, and the mark is used up. The number of slashes
      //              is for show: the damage is the same however many there are.
      //   plasma   : B cells in range that have the Plasma Cell upgrade fire this much faster.
      arm: 'innate', cost: 160, radius: 15, unlock: 'parasiteWave',
      forms: { attack: ['granules', 'flurry'], support: ['heal', 'plasma'] },
      stats: {
        range: 110, tossEvery: 3, stock: 8, granuleDamage: 20, vsParasite: 3, repair: 2, heal: 0,
        armTime: 2.5, flurry: 0.85, beat: 0.35, slashes: 6, strikeDamage: 700, plasma: 0
      },
      upgrades: [
        { key: 'heal', costs: [80, 120, 180], set: { heal: [2, 3.5, 5] } },
        { key: 'granules', costs: [70, 120, 190], mul: { tossEvery: [0.75, 0.55, 0.4] }, add: { stock: [3, 6, 10] } },
        { key: 'flurry', costs: [80, 130, 200], mul: { armTime: [0.75, 0.55, 0.4] }, add: { slashes: [1, 2, 4] } },
        { key: 'plasma', costs: [90, 150, 230], set: { plasma: [0.15, 0.3, 0.5] } }
      ]
    },
    helperT: {
      arm: 'adaptive', cost: 150, radius: 15, forms: { second: 3 },
      stats: { range: 105, primeSpeed: 1, macBoost: 0.3, cd4: 100 },
      upgrades: [
        { key: 'range', costs: [60, 100, 150], mul: { range: [1.15, 1.3, 1.45] } },
        { key: 'speed', costs: [70, 120, 180], mul: { primeSpeed: [1.5, 2.2, 3] } },
        { key: 'boost', costs: [70, 120, 180], set: { macBoost: [0.5, 0.75, 1] } }
      ]
    },
    bcell: {
      arm: 'adaptive', cost: 200, radius: 15, forms: { second: 3, final: 'plasma' },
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
      arm: 'adaptive', cost: 220, radius: 15, forms: { second: 4 },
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
