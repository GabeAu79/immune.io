// Every word the students read lives in this file, so it can be reworded
// without touching game logic. Written for high school / AP Biology.
(function () {
  'use strict';
  var CTD = (globalThis.CTD = globalThis.CTD || {});

  var T = (CTD.TEXT = {});

  T.title = 'Cell Tower Defense';
  T.tagline = 'Defend the body. Learn how your immune system really works.';

  // ------------------------------------------------------------ defenders
  T.towers = {
    macrophage: {
      name: 'Macrophage', short: 'Eats invaders',
      desc: 'Short range. Engulfs one virus or bacterium at a time (phagocytosis). Collects antigen from what it eats and can slowly present it to helper T-cells. A helper T-cell nearby makes it stronger, which it needs against TB.'
    },
    neutrophil: {
      name: 'Neutrophil', short: 'One big burst',
      desc: '<b>Single use, cheap.</b> Waits for enemies it recognises, charges the biggest group in range, and bursts into a sticky net that damages and slows everything nearby. Then it is gone: buy another. The net does <b>triple damage to bacteria</b>. It also tears open infected cells, so they burst.'
    },
    nk: {
      name: 'NK Cell', short: 'Kills infected cells and bacteria',
      desc: 'Natural killer cell. Fires granules at infected cells first, then at bacteria. They latch on, then burst. An infected cell dies cleanly, so it releases no viruses. Cannot hit free viruses.'
    },
    dc: {
      name: 'Dendritic Cell', short: 'Presents antigen',
      desc: 'No attack. Samples antigen from every invader in its large range, even stealth viruses, and presents it to helper T-cells. Dendritic cells in range of each other pass antigen along, so a chain of them can reach a distant helper. Also extends the range of nearby cells.'
    },
    mast: {
      name: 'Mast Cell', short: 'Bursts, calls a squad',
      desc: '<b>Single use.</b> Waits like a neutrophil, charges the biggest group it recognises, and bursts, emptying its granules on everything nearby. It always <b>calls in three neutrophils</b>, which throw their nets on the same spot a moment later. Against a <b>parasite</b> the burst does five times the damage and <b>marks</b> it for eosinophils.'
    },
    eosinophil: {
      name: 'Eosinophil', short: 'Granules, repairs, flurry',
      desc: 'A support cell. It keeps <b>tossing granules</b> onto the vessel, between waves too. They stay there until a virus, bacterium or parasite runs over them. It <b>repairs Strep tunnels</b> in range, and can be upgraded to <b>heal</b> nearby cells. When a parasite <b>marked by a mast cell</b> comes into range, it drops everything, makes <b>anti-parasite granules</b>, then <b>flash-steps</b> to the parasite and slashes it from end to end.'
    },
    helperT: {
      name: 'Helper T-Cell', short: 'Activates B and killer T',
      desc: 'No attack. Once a dendritic cell in range shows it an antigen, it activates B cells and killer T-cells in its own range and boosts nearby macrophages. HIV targets it.'
    },
    bcell: {
      name: 'B Cell', short: 'Fires antibodies',
      desc: 'Needs an active helper T-cell in range. Fires fast, long-range antibodies at free viruses and bacteria of the types it has learned. Antibodies slow and tag them so macrophages and neutrophils hit them twice as hard.'
    },
    killerT: {
      name: 'Killer T-Cell', short: 'Locks on, one huge shot',
      desc: 'Needs an active helper T-cell in range. Checks the MHC of each infected cell. If it shows an antigen this cell has learned, it locks on, takes aim, and fires one massive shot that kills cleanly. Also shoots bacteria it has been trained on, at half strength. Cannot hit free viruses.'
    },
    cart: {
      name: 'CAR-T Cell', short: 'Hunts tumors',
      desc: 'A killer T-cell rebuilt in the lab with an engineered receptor (a <b>chimeric antigen receptor</b>, CAR) that grips tumor cells directly: no training, no helper T-cell, no MHC needed. When a tumor cell is in range it <b>walks to the tumor through the tissue and attacks it</b>, cell after cell. It <b>cannot cross the vessel</b>: a piece of tumor in the blood, or a tumor on the far side, it shoots from where it stands (a tumor for far less than it does up close). Its <b>anti-tumor field</b> (A.T. field) shields nearby immune cells from the tumor and frees macrophages the tumor has turned. Inside the tumor\'s microenvironment its <b>stamina runs down</b>. At zero it is exhausted and stops until you pay to reactivate it.'
    }
  };

  T.upgrades = {
    macrophage: {
      damage: { name: 'Bigger Appetite', desc: 'More damage per bite.' },
      range: { name: 'Long Reach', desc: 'Longer pseudopods: more range.' },
      speed: { name: 'Fast Digestion', desc: 'Eats more often.' },
      present: { name: 'Antigen Display', desc: 'Collects more antigen per kill and presents it faster and further.' }
    },
    neutrophil: {},
    mast: {},
    eosinophil: {
      heal: { name: 'Tissue Repair', desc: 'Heals immune cells in range, even while they are under attack. A little at first, more with each level, but never as fast as the plague\'s needle drains.' },
      granules: { name: 'Granule Factory', desc: 'Tosses granules faster and keeps more of them on the vessel.' },
      flurry: { name: 'Rapid Response', desc: 'Makes its anti-parasite granules faster when a marked parasite shows up, and fits more slashes into the flurry. The flurry does the same damage; it just starts sooner.' },
      plasma: { name: 'Plasma Cell Support', desc: 'B cells in range that have become plasma cells fire antibodies faster.' }
    },
    nk: {
      damage: { name: 'Deadlier Granules', desc: 'Each granule does more damage.' },
      range: { name: 'Wider Patrol', desc: 'More range.' },
      speed: { name: 'Quick Release', desc: 'Fires more often, and granules fly faster.' },
      count: { name: 'Extra Granules', desc: 'One more granule in every volley.' }
    },
    dc: {
      range: { name: 'Longer Arms', desc: 'Bigger sampling and presenting range.' },
      present: { name: 'Fast Presenter', desc: 'Samples antigen faster and primes helper T-cells faster.' },
      buff: { name: 'Cytokine Signal', desc: 'Nearby cells get a bigger range bonus.' }
    },
    helperT: {
      range: { name: 'Wider Help', desc: 'Reaches B and killer T-cells further away.' },
      speed: { name: 'Clonal Expansion', desc: 'Gets primed faster and activates its B and killer T-cells faster.' },
      boost: { name: 'Macrophage Signal', desc: 'Nearby macrophages do even more damage.' }
    },
    bcell: {
      speed: { name: 'Antibody Factory', desc: 'Fires antibodies faster.' },
      range: { name: 'Long-Range Antibodies', desc: 'More range.' },
      damage: { name: 'Affinity Maturation', desc: 'Antibodies fit better: more damage and longer-lasting tags.' },
      plasma: { name: 'Plasma Cell', desc: 'Becomes a full-time antibody factory: nearly double the firing rate.' }
    },
    killerT: {
      aim: { name: 'Fast Lock (CD28)', desc: 'Takes aim and locks on faster.' },
      range: { name: 'Wider Patrol', desc: 'More range.' },
      damage: { name: 'Bigger Payload', desc: 'More perforin and granzymes: the shot does more damage.' },
      probe: { name: 'Sharper Receptors', desc: 'Checks each cell\'s MHC faster.' },
      car: { name: 'Make a CAR-T', desc: 'Sends this cell to the lab to be given a tumor-gripping receptor. It <b>leaves the field now</b> and is ready after {n} waves, when it appears in the shop to be placed wherever you like. Its upgrades carry over.' }
    },
    cart: {
      damage: { name: 'Costimulation', desc: 'Extra "go" signals (<b>CD28</b>, <b>4-1BB</b>) in the receptor\'s tail: more damage per second.' },
      resist: { name: 'PD-1 Decoy', desc: 'A decoy for <b>PD-1</b>, the "off" switch tumors press: resists suppression, slower to exhaust.' },
      field: { name: 'IL-12 Release', desc: 'An "armoured" CAR-T releases the alarm signal <b>IL-12</b>: a wider anti-tumor field.' },
      speed: { name: 'Heparanase', desc: 'An enzyme that digests the dense mesh round a tumor: it gets through tissue faster.' }
    }
  };

  T.arm = { innate: 'Innate', adaptive: 'Adaptive' };

  // ------------------------------------------------------------ clinic
  T.items = {
    vaccine: {
      name: 'Vaccine',
      desc: 'Between waves only. Pick an invader: your helper T, B and killer T-cells will recognise it at once for the next 5 waves. Check the next-wave preview to choose well. Some invaders, such as HIV, have no vaccine.'
    },
    serum: {
      name: 'Antibody Serum',
      desc: 'During a wave. Donated antibodies tag, slow and weaken every free virus and bacterium for 10 seconds. Fast help, but your body learns nothing from it. Does not work on HIV.'
    },
    art: {
      name: 'HIV Medicine (ART)',
      desc: 'During a wave. For 20 seconds HIV cannot harm helper T-cells and HIV-infected cells stop releasing virus. It blocks HIV; it does not cure it.'
    },
    abx: {
      name: 'Antibiotics',
      desc: 'During a wave. Medicine rains down for 4 seconds and damages <b>every bacterium</b>. It does <b>nothing to viruses</b> or infected cells. Each species it reaches becomes more <b>resistant</b>, so the next dose does less to it. Resistance fades slowly, wave by wave.'
    },
    platelet: {
      name: 'Platelets',
      desc: 'Only while a cut is open. Click a stretch of the cut to <b>plug it</b> and shut its way into the vessel. A plug is washed away after 25 seconds. <b>Plug every stretch at the same time</b> and the clot holds: the cut is sealed.'
    },
    chemo: {
      name: 'Chemotherapy',
      desc: 'On offer once a tumor has spread. Chemotherapy poisons cells that divide fast. It <b>destroys the pieces that have spread</b>, which stops the damage they do every wave, and <b>shrinks the tumor back to stage 2</b>. It is hard on the body too: it costs <b>25 Body Health</b>.'
    },
    cart: {
      name: 'CAR-T Cell',
      desc: 'Out of the lab and ready: placing it costs nothing more. It walks to tumor cells in its range and attacks them, but it <b>cannot cross the vessel</b>: from the far side it can only shoot, which is much weaker. It also shoots pieces of tumor in the blood.'
    },
    tube: {
      name: 'CAR-T lab',
      desc: 'Killer T-cells asleep in growth medium while they are given their new receptor. Click the tube to open or close the lab. A finished CAR-T appears in the shop under <b>Adaptive cells</b>.'
    },
    // why there is no vaccine button for these antigens
    noVaccineLabel: 'No vaccine:',
    noVaccine: { hiv: 'it mutates too fast', staph: 'trials have failed so far', worm: 'none exists for people yet', tumor: 'every tumor has its own antigens' },
    vaccineName: { tb: 'TB (BCG vaccine)' }
  };

  // ------------------------------------------------------------ status lines
  T.status = {
    inflamed: 'Inflamed tissue: working {n}% faster',
    helperNoPresenter: 'Naive: no dendritic cell (or macrophage) close enough to show it an antigen.',
    helperWaiting: 'Naive: a presenter is in range but has not collected enough antigen yet.',
    helperPriming: 'Being primed by an antigen-presenting cell...',
    helperActive: 'Active: helping B cells and killer T-cells in range.',
    effectorNoHelper: 'Naive: no helper T-cell in range.',
    effectorWaiting: 'Naive: the helper T-cell in range has not been activated yet.',
    effectorLearning: 'Being activated by a helper T-cell...',
    effectorActive: 'Active.',
    effectorWeak: 'Trained, but no active helper T-cell in range: working at 25%.',
    presenterNone: 'No antigen collected yet.',
    presenterSome: 'Collecting antigen...',
    presenterReady: 'Presenting antigen.',
    stabbed: 'On the plague\'s needle: paralysed and losing health. Kill the plague to free it.',
    suppressed: 'In a plague cloud: slower, weaker, and slow to pass on antigen.',
    hurt: 'Being damaged by Staph toxins.',
    healing: 'Being healed by an eosinophil.',
    eosArm: 'Making anti-parasite granules.',
    eosFlurry: 'Flash step!',
    eosGranules: 'Granules on the vessel: ',
    eosNoHeal: 'Not healing yet: needs Tissue Repair.',
    plasmaBoost: 'Kept busy by an eosinophil: firing faster.',
    tam: 'Turned by the tumor: it is biting your own cells. Destroy the tumor, bring a CAR-T\'s field over it, or sell it.',
    engulfed: 'Swallowed up by the tumor: shut down.',
    tumorSup: 'In the tumor\'s microenvironment: slower, weaker, and slow to pass on antigen.',
    shielded: 'Inside an anti-tumor field: safe from the tumor.',
    tamHurt: 'Being bitten by a turned macrophage.',
    carIdle: 'Standing by. It sets off when a tumor cell is within its range, during a wave.',
    carHunt: 'Tumor cell in range: on its way.',
    carEngage: 'Engaging the tumor!',
    carGun: 'A piece of tumor in the vessel: firing.',
    carSnipe: 'The tumor is across the vessel and it cannot cross: shooting from here, which is much weaker.',
    carBlocked: 'The tumor is across the vessel, and it cannot cross.',
    carHome: 'Nothing in sight: walking back to its post.',
    carExhausted: 'Exhausted: it has gone silent.',
    carStamina: 'Stamina',
    carField: 'Anti-tumor field: '
  };

  T.ui = {
    startWave: 'Start Wave',
    waveRunning: 'Wave in progress',
    nextWave: 'Next wave',
    sell: 'Sell',
    unlocks: 'Unlocks at wave ',
    maxed: 'MAX',
    soon: 'SOON',
    devOn: 'Developer mode on: every cell unlocked, unlimited ATP, and a DEV panel on the playfield.',
    devOff: 'Developer mode off.',
    devWrong: 'Wrong password.',
    mhcMatch: 'MHC match!',
    antigenMatch: 'Antigen match!',
    noMatch: 'No match',
    locked: 'CD28 locked!',
    relayed: 'Antigen passed on!',
    hintPlace: 'Click the tissue to place. Right-click or Esc to cancel.',
    hintPlaceTouch: 'Tap the tissue to place. Tap the shop button again to cancel.',
    hintIdleTouch: 'Pick a cell from the shop, then tap the tissue to place it. Tap a placed cell to upgrade it.',
    singleUse: 'Single use: no upgrades. It bursts once and is gone.',
    hintIdle: 'Pick a cell from the shop, then click the tissue to place it. Click a placed cell to upgrade it.',
    fever: 'FEVER!',
    burst: 'BURST!',
    clean: 'Clean kill',
    hivMutated: 'HIV mutated! Training against it is out of date.',
    helperLost: 'Helper T-cell lost to HIV!',
    waveClear: 'Wave cleared!',
    abx: 'Antibiotics!',
    abxNoBacteria: 'Antibiotics do nothing to viruses!',
    abxActive: 'Antibiotics',
    resistUp: 'Resistance rising: ',
    resistance: 'Antibiotic resistance',
    tunnel: 'Strep is tunnelling through the tissue!',
    tunnelStart: 'Tunnelling!',
    tunnelBreach: 'Attacking the wall!',
    tunnelWall: 'Strep is breaking through the vessel wall. Kill it before the wall cell dies!',
    wallSaved: 'The wall held',
    cut: 'INJURY! A cut is tearing open.',
    cutTwo: 'DOUBLE INJURY! Two cuts are tearing open.',
    cutOpen: 'Pathogens are pouring in through the cut. Plug every stretch with platelets!',
    cutOpenTwo: 'Pathogens are pouring in through both cuts. Seal them one at a time!',
    cutSealed: 'The cut is sealed!',
    cutSealedOne: 'One cut sealed. Now the other!',
    cutSealedFloat: 'Sealed!',
    plug: 'Plugged',
    plugFall: 'Plug washed away',
    plugMiss: 'Click a stretch of the cut',
    plugDone: 'Already plugged',
    plugLeft: 'Plugged: {n} s left',
    shove: 'Pushed aside',
    inflame: 'Inflammation: cells near the cut work {n}% faster',
    cutLeft: '(open: {n} of {m} plugged)',
    cutClosing: '(cut sealed: {n} left)',
    plateletNoCut: 'no cut',
    plateletTip: 'Platelets',
    injuryPreview: 'An injury. They come through a cut, not the entry, for as long as it stays open.',
    injuryPreviewTwo: 'A double injury. They come through two cuts, not the entry, until both are sealed.',
    tunnelThrough: 'Through the gap!',
    wallInfect: 'Infected!',
    wallFirst: 'A virus got into a vessel wall cell. Kill it cleanly before it bursts!',
    wallLyse: 'BURST!',
    wallLyseBanner: 'An infected wall cell burst: {n} viruses loose, and a gap in the wall.',
    wallRegrow: 'Wall repaired',
    toxo: 'Mrrow? A Toxoplasma! Catch it for bonus ATP.',
    toxoCaught: 'Toxoplasma caught!',
    toxoSettle: 'The Toxoplasma slipped into a wall cell and went to sleep.',
    toxoPurr: 'purr...',
    tunnelOpen: 'Broke through!',
    tunnelCollapse: 'Tunnel collapsed',
    tunnelHealed: 'Tissue healed',
    divide: 'x2',
    stab: 'Stabbed!',
    cloud: 'Suppressed!',
    lostToxin: ' destroyed by Staph toxins!',
    lostNeedle: ' killed by the plague!',
    health: 'Health',
    squadCall: 'Calling neutrophils!',
    marked: 'MARKED!',
    strikeArm: 'Making anti-parasite granules!',
    strikeHit: 'SLASH!',
    wormDead: 'The worm is destroyed!',
    // cancer
    cancer: 'A cell of the vessel wall has turned cancerous.',
    cancerNew: 'A new tumor: its antigens are new, and must be learned again.',
    tumorStage: ['', 'STAGE 2: the tumor is building a microenvironment. Cells near it are suppressed.', 'STAGE 3: the tumor is swallowing up the cells around it.', 'STAGE 4: METASTASIS! Pieces are breaking off into the vessel.'],
    tumorStageFloat: 'Stage {n}',
    tumorShrunk: 'The tumor has shrunk back to stage {n}.',
    tumorFound: 'Tumor antigen found!',
    tumorFoundBanner: 'A presenter has picked up {a}. Get it to a helper T-cell!',
    tumorFoundCarnage: 'Antigen from the wreckage!',
    noMhc: 'No MHC!',
    tamRecruit: 'Turned!',
    tamFirst: 'The tumor has turned a macrophage against your own cells.',
    tamFree: 'Freed!',
    engulfed: 'Swallowed up!',
    chunk: 'Broke off!',
    chunkDead: 'Piece of tumor destroyed!',
    metLand: 'METASTASIS! -',
    metLandBanner: 'A piece of tumor has settled elsewhere: -{n} Body Health every wave until chemotherapy.',
    metDot: 'The spread tumor: -{n} Body Health',
    chemo: 'Chemotherapy! The spread is stopped. -{n} Body Health.',
    chemoNo: 'no tumor',
    chemoWeak: 'too weak',
    chemoLocked: 'Stage 4',
    tumorCured: 'The tumor is destroyed!',
    carStart: 'Off to the lab!',
    carStartBanner: 'A killer T-cell is being rebuilt as a CAR-T. Ready in {n} waves.',
    carReady: 'A CAR-T is ready. Pick it in the shop (Adaptive cells), then click the tissue.',
    carPlaced: 'CAR-T, launch!',
    carSpot: 'Pattern blue: tumor!',
    carExhausted: 'It has gone silent...',
    carExhaustedBanner: 'A CAR-T is exhausted. Select it to reactivate it.',
    carRestart: 'Reactivated!',
    carRestartBtn: 'Reactivate',
    carMake: 'Make',
    carLabFull: 'Lab full',
    carLocked: 'Wave ',
    lostTam: ' destroyed by a turned macrophage!',
    tubeWaves: '{n} waves',
    tubeWave: '1 wave',
    tubeReady: 'Ready!',
    hintCar: 'Click the tissue to place the CAR-T. It walks to tumor cells inside the circle, but <b>cannot cross the vessel</b>: from the far side it can only shoot. Right-click or Esc to cancel.',
    hintCarTouch: 'Tap the tissue to place the CAR-T. It walks to tumor cells inside the circle, but <b>cannot cross the vessel</b>: from the far side it can only shoot. Tap its shop button again to cancel.',
    carAcross: 'Wrong side: it can only shoot from here',
    carShop: 'CAR-T',
    carShopNone: 'none ready',
    carShopInfo: 'CAR-T cells out of the lab, ready to place: <b>{n}</b>.',
    labTitle: 'CAR-T lab',
    labEmpty: 'Empty. Choose <b>Make a CAR-T</b> on a killer T-cell.',
    labReady: 'Ready: place it from the shop',
    labOpen: 'Open the CAR-T lab',
    labClose: 'Close the CAR-T lab',
    clinicInWave: 'in wave', // (can only be used while a wave is running)
    clinicAfter: 'after wave', // (...or only between waves)
    clinicMore: 'More',
    clinicBack: 'Back',
    tumorCut: 'Cut out!',
    tumorCutBanner: 'The cut took out {n} tumor cells, as surgery would.',
    tumorCutOne: 'The cut took out a tumor cell, as surgery would.',
    tumorCutAll: 'The cut took out the whole tumor, as surgery would.',
    tamBite: 'Chomp!',
    tumorInfo: 'Tumor: stage {s}, {n} cells.',
    tumorClones: 'Antigens found: ',
    tumorNone: 'none yet',
    tumorAntigens: 'Tumor antigens',
    metsInfo: 'Spread: {n} (-{d} Body Health every wave).',
    oncology: 'Oncology'
  };

  // ------------------------------------------------------------ briefing cards
  // Shown in Class mode before the wave with that number. art: ['enemy' | 'tower', type]
  T.briefings = {
    1: [
      {
        title: 'Welcome, immune system!',
        art: ['tower', 'macrophage'],
        body: 'Viruses are coming down the <b>blood vessel</b> toward the vital organs. Buy immune cells with <b>ATP</b> (energy) and place them on the tissue beside the vessel. You earn ATP for every virus you stop and at the end of each wave.'
      },
      {
        title: 'Common virus',
        art: ['enemy', 'common'],
        body: 'Its genetic material carries danger patterns called <b>PAMPs</b>. Your <b>innate</b> cells are born knowing these patterns, so they recognise it every time. Start with <b>macrophages</b>. <b>Neutrophils</b> are cheap, single-use backup for when a crowd gets through.'
      },
      {
        title: 'Fever',
        art: ['fever'],
        body: 'If viruses reach the end, <b>fever and inflammation</b> burn them off. It works, but it hurts the body too: you lose <b>Body Health</b>. Reach zero and the body is overwhelmed.'
      }
    ],
    3: [
      {
        title: 'Infected cell',
        art: ['enemy', 'cell_common'],
        body: 'A body cell that a virus has turned into a <b>virus factory</b>. It releases new viruses as it travels. If a macrophage or neutrophil destroys it, it <b>bursts</b> and spills even more.'
      },
      {
        title: 'Use the right tool',
        art: ['tower', 'nk'],
        body: '<b>NK cells</b> order an infected cell to shut itself down neatly, so <b>no viruses escape</b>. A clean kill also earns more ATP. NK cells cannot attack free viruses.'
      }
    ],
    4: [
      {
        title: 'Cloaked virus',
        art: ['enemy', 'cloaked'],
        body: 'It wears an <b>envelope</b> stolen from a human cell and a coat of sugars that looks like "self". Each innate cell has only a <b>40% chance</b> to recognise it, and the sugar shield soaks up their first hits.'
      },
      {
        title: 'Adaptive immunity unlocked',
        art: ['tower', 'helperT'],
        body: 'Build a chain: a <b>dendritic cell</b> collects antigen and shows it to a <b>helper T-cell</b> in its range. The helper then activates <b>B cells</b> (antibodies against free viruses) and <b>killer T-cells</b> (against infected cells) in <i>its</i> range. It takes time, but they never forget.'
      }
    ],
    6: [
      {
        title: 'Stealth virus',
        art: ['enemy', 'stealth'],
        body: 'It hides its PAMPs and jams the alarm, so macrophages and neutrophils <b>cannot see it at all</b>. Only trained <b>adaptive</b> cells can target it. Dendritic cells still sample it, which is how the training starts.'
      },
      {
        title: 'Vaccines',
        art: ['vaccine'],
        body: 'A <b>vaccine</b> shows your adaptive cells an antigen <i>before</i> the virus arrives, so they are ready from the first second. Buy it between waves in the Clinic. You still need the T and B cells in place.'
      }
    ],
    9: [
      {
        title: 'Vessel wall cells',
        art: ['enemy', 'wall_common'],
        body: 'The vessel is lined with <b>wall cells</b>. From now on a virus may now and then slip into one. It stays where it is and <b>makes more viruses every wave</b>. Treat it like any infected cell: an <b>NK cell</b> or a trained <b>killer T-cell</b> in range kills it cleanly. Leave it for three waves and it <b>bursts</b>: a crowd of viruses, and a gap in the wall until the next cell divides to fill it.'
      }
    ],
    10: [
      {
        title: 'Syncytium',
        art: ['enemy', 'syn_common'],
        body: 'Some viruses make infected cells <b>fuse</b> into one giant. It releases viruses fast, and if it is torn open it splits into several infected cells. Killer T-cells and NK cells take it down cleanly, but it needs many hits.'
      }
    ],
    12: [
      {
        title: 'HIV',
        art: ['enemy', 'hiv'],
        body: 'HIV infects and kills <b>helper T-cells</b>. Watch the <b>CD4 bar</b> on each one. If a helper dies it becomes an HIV factory, and the B and killer T-cells it was helping drop to 25% power. HIV also <b>mutates</b>: training against it is lost after every wave, and there is no vaccine.'
      },
      {
        title: 'HIV medicine',
        art: ['art'],
        body: '<b>Antiretroviral therapy (ART)</b> is now in the Clinic. While it lasts, HIV cannot harm helper T-cells or make new copies. It does not remove the virus, so use it when your helpers are in danger.'
      }
    ],
    15: [
      {
        title: 'Every virus at once',
        art: ['enemy', 'syn_hiv'],
        body: 'The last wave of viruses, all together. Keep your helper T-cells alive, kill infected cells cleanly, and let antibodies do the tagging. After this, a different kind of invader arrives.'
      }
    ],
    16: [
      {
        title: 'Bacteria',
        art: ['enemy', 'staph'],
        body: 'Bacteria are <b>living cells</b>, far bigger and tougher than a virus, and they multiply on their own without infecting your cells. Every innate cell recognises them. Use <b>macrophages</b>, and <b>neutrophils</b>, whose nets do triple damage to bacteria. Because a bacterium is a cell, <b>NK cells</b> attack it too, and so do <b>killer T-cells</b> once they are trained on it. Antibodies from <b>B cells</b> still tag them.'
      },
      {
        title: 'Staph aureus',
        art: ['enemy', 'staph'],
        body: 'Golden clusters of <b>Staphylococcus aureus</b>. It releases <b>toxins</b> that damage every immune cell close to it. Your cells now have a <b>health bar</b>: they recover when left alone, but a crowd of Staph can kill them.'
      },
      {
        title: 'Antibiotics',
        art: ['abx'],
        body: '<b>Antibiotics</b> are now in the Clinic. A dose rains down and damages every bacterium. It does <b>nothing to viruses</b>. Every species the dose reaches becomes more <b>resistant</b>, so each dose works less well than the last. Save them for when you need them.'
      }
    ],
    17: [
      {
        title: 'E. coli',
        art: ['enemy', 'ecoli'],
        body: '<b>Escherichia coli</b> divides in two every few seconds: one becomes two, then four, then eight. Deal with it early, before a handful turns into a crowd.'
      }
    ],
    18: [
      {
        title: 'Strep',
        art: ['enemy', 'strep'],
        body: 'Chains of <b>Streptococcus</b> make enzymes that dissolve the tissue between cells. At a bend in the vessel a Strep may <b>dig a tunnel</b> to a later part of it. First it has to <b>kill the wall cell</b> in its way: kill the Strep in those few seconds and the wall holds. Digging is slow, and other invaders can follow. Kill the digger and the tunnel collapses. A finished tunnel <b>heals from the middle</b>, pushing out whatever is inside.'
      }
    ],
    19: [
      {
        title: 'Tuberculosis',
        art: ['enemy', 'tb'],
        body: '<b>Mycobacterium tuberculosis</b> is slow and very tough. Its <b>waxy coat</b> shrugs off most innate attacks: only a <b>macrophage with an active helper T-cell nearby</b> does full damage. It also becomes <b>resistant to antibiotics faster</b> than anything else.'
      }
    ],
    20: [
      {
        title: 'The plague',
        art: ['enemy', 'plague'],
        body: '<b>Yersinia pestis</b>, the bacterium behind the Black Death. It carries a <b>needle</b>: now and then it stops, stabs an immune cell and drains it until the cell dies or the plague is killed. A stabbed cell is paralysed. It also leaves a <b>cloud</b> that makes the immune cells inside it slower, weaker and slow to pass on antigen.'
      },
      {
        title: 'Every bacterium at once',
        art: ['enemy', 'tb'],
        body: 'Viruses and bacteria together, with the plague behind them. Antibodies for free invaders, NK and killer T-cells for infected cells and bacteria, phagocytes and nets for bacteria, and antibiotics when it counts. After this, one last kind of invader arrives.'
      }
    ],
    21: [
      {
        title: 'Parasites',
        art: ['enemy', 'worm'],
        body: 'A <b>parasitic worm</b> is an animal made of millions of cells: far too big for any immune cell to swallow. <b>Macrophages can only nibble at it</b>: they, and almost everything else you own, do a tenth of their usual damage. Antibiotics do nothing. You need two new innate cells.'
      },
      {
        title: 'Mast cell',
        art: ['tower', 'mast'],
        body: '<b>Single use</b>, like a neutrophil: it charges, bursts, and then <b>calls in a squad of neutrophils</b> for a second hit. Its burst does five times the damage to a parasite and <b>marks</b> it.'
      },
      {
        title: 'Eosinophil',
        art: ['tower', 'eosinophil'],
        body: 'It <b>tosses granules</b> onto the vessel that stay until an invader runs over them, <b>repairs Strep tunnels</b>, and can be upgraded to <b>heal</b> your cells. When a <b>marked</b> parasite comes into range it makes <b>anti-parasite granules</b>, <b>flash-steps</b> onto the parasite and slashes it along its whole length. Mast cell first, then eosinophil: that is how you kill a worm.'
      }
    ],
    23: [
      {
        title: 'Injury!',
        art: ['cut'],
        body: 'Skin is the body\'s first barrier, and this wave it is <b>cut open</b>. Nothing comes in at the entry. Bacteria that live on the skin, and a few viruses, <b>pour in through the cut</b> and reach the vessel at several places at once. Cells standing where the cut opens are pushed aside. The flood <b>keeps growing</b> until the cut is sealed.'
      },
      {
        title: 'Platelets',
        art: ['platelet'],
        body: 'Platelets stick to torn tissue, and to each other, to form a plug. While a cut is open they are in the <b>Clinic</b>. Click a stretch of the cut to <b>plug it</b> for 70 ATP: that shuts its way into the vessel. A plug is <b>washed away after 25 seconds</b>, unless <b>every stretch is plugged at the same time</b>. Then the clot holds, the cut is sealed, and the wave can end.'
      },
      {
        title: 'Inflammation',
        art: ['fever'],
        body: 'Damaged tissue raises the alarm. More blood and more immune cells arrive, and the area turns red, hot and swollen. In the game, immune cells <b>near the cut work faster</b> for as long as it is inflamed. There is no other bonus: your ATP comes from killing what pours in. If you cannot afford to plug the whole cut yet, hold the line until you can. Do not wait longer than that: the longer a wound stays open, the more gets in and the tougher it is.'
      }
    ],
    24: [
      {
        title: 'Everything at once',
        art: ['enemy', 'plague'],
        body: 'Viruses, bacteria, the plague, and two worms. Keep your helper T-cells alive, save a mast cell for each worm, and use antibiotics when it counts.'
      }
    ],
    30: [
      {
        title: 'Final wave',
        art: ['enemy', 'worm'],
        body: 'Everything at once, one last time. If the tumor is still there, do not turn your back on it. Good luck!'
      }
    ],
    // Shown after the cutscene, the first time a wall cell turns cancerous...
    cancer: [
      {
        title: 'Cancer',
        art: ['tumor', 1],
        body: 'Not an invader this time. One of <b>your own cells</b> has collected mutations in the genes that tell it when to divide, and now it will not stop. It grows <b>while a wave is running</b>, and in stages: the bigger it gets, the harder it is to remove.'
      },
      {
        title: 'Hard to see',
        art: ['tower', 'dc'],
        body: 'A tumor cell is almost all "self", so <b>no innate cell attacks it</b>, and nothing samples it the way a virus is sampled. Each time it <b>divides</b>, every <b>dendritic cell or macrophage with it in range</b> has a <b>small chance</b> of picking up its antigen. More presenters, more chances. Once one has it, the usual chain trains <b>killer T-cells</b>, which can destroy it.'
      },
      {
        title: 'CAR-T',
        art: ['tower', 'cart'],
        body: 'A new option on every <b>killer T-cell</b>: <b>Make a CAR-T</b>. The cell leaves the field, spends 3 waves asleep in a test tube in the <b>lab</b> (top right of the tissue), and comes back with an engineered receptor that grips tumor cells directly. Place it <b>on the tumor\'s side of the vessel</b> and it walks in and attacks. It needs no training, so it works even if the tumor is never found. It is expensive, as the real therapy is.'
      }
    ],
    // ...and the first time a tumor reaches each later stage.
    tumor2: [
      {
        title: 'Stage 2: the microenvironment',
        art: ['tumor', 2],
        body: 'The tumor now shapes the tissue around it. Immune cells inside the purple haze are <b>slower and weaker</b>. It also <b>turns macrophages</b>: a turned macrophage stops eating invaders and <b>bites your own cells</b> until the tumor is gone, a CAR-T\'s field reaches it, or you sell it.'
      },
      {
        title: 'Many clones',
        art: ['tumor', 3],
        body: 'Its cells are no longer all alike. New <b>clones</b> show a different antigen, which has to be found and learned separately. Some cells <b>throw away their MHC</b>, so killer T-cells cannot read them. That is exactly what <b>NK cells</b> look for: they attack cells with no MHC, and cells your B cells have <b>tagged with antibodies</b>. NK cells can hold a tumor back. They cannot reach its root.'
      }
    ],
    tumor3: [
      {
        title: 'Stage 3: swallowed up',
        art: ['tumor', 3],
        body: 'The tumor is growing over your cells. Any immune cell it has <b>swallowed up is shut down</b> completely, and the haze around it is stronger and wider. A <b>CAR-T\'s anti-tumor field</b> protects the cells inside it and switches them back on.'
      }
    ],
    tumor4: [
      {
        title: 'Stage 4: metastasis',
        art: ['enemy', 'chunk'],
        body: '<b>Pieces of the tumor are breaking off</b> into the vessel, three at a time. Each one that reaches the end costs up to <b>40 Body Health</b>. Wear it down on the way and it costs less. <b>NK cells</b> are the body\'s main defence against tumor cells loose in the blood; trained killer T-cells and B cells, and CAR-Ts, can attack a piece too. Every piece that gets through <b>settles</b> and costs 10 Body Health at the start of every wave.'
      },
      {
        title: 'Chemotherapy',
        art: ['chemo'],
        body: 'Now in the <b>Clinic</b>. It destroys every piece that has spread and <b>shrinks the tumor back to stage 2</b>, but it poisons healthy dividing cells too: it costs <b>25 Body Health</b>. It buys time. It does not remove the tumor.'
      }
    ]
  };

  // ------------------------------------------------------------ encyclopedia
  T.encyclopediaGroups = ['Defenders', 'Invaders', 'Big ideas'];
  T.encyclopedia = [
    {
      group: 'Defenders', title: 'Macrophage', art: ['tower', 'macrophage'],
      game: 'Engulfs one virus or bacterium at a time at short range. Each kill adds antigen it can slowly present to a helper T-cell. An active helper T-cell nearby makes it stronger, and is the only way it can get through TB\'s waxy coat.',
      real: 'Macrophages ("big eaters") live in almost every tissue. They swallow microbes and dead cells by phagocytosis, break them down, and display pieces (antigens) on their surface. Signals from helper T-cells make them far more aggressive.',
      versus: 'Macrophages mostly re-alert T-cells that are already trained. Starting a brand-new adaptive response is mainly the dendritic cell\'s job, which is why the macrophage presents so slowly here.'
    },
    {
      group: 'Defenders', title: 'Neutrophil', art: ['tower', 'neutrophil'],
      game: 'Single use and cheap. It charges the biggest group of enemies it can recognise and bursts into a net that damages and slows everything in it, recognised or not. Bacteria take triple damage. The net stays on the vessel for a few seconds. Then the neutrophil is gone and you buy another. Its net tears infected cells open. If its target disappears before it arrives, it walks home and waits again.',
      real: 'Neutrophils are the most common white blood cell. They live only hours to days, and bone marrow makes about 100 billion a day. One of their weapons is a NET: the cell throws out its own DNA as a sticky web covered in toxic proteins, and dies doing it.',
      versus: 'Single use is true to life: a neutrophil that throws a NET dies doing it, and the body simply sends more. Neutrophils are mainly bacteria and fungus fighters, which is why the net hits bacteria three times as hard. They do help against viruses, but less than this game suggests. Their attacks also damage healthy tissue nearby, which the game does not charge you for.'
    },
    {
      group: 'Defenders', title: 'NK Cell', art: ['tower', 'nk'],
      game: 'Fires granules at infected cells, and at bacteria when no infected cell is in range. Each granule flies over, latches on and bursts. An infected cell dies cleanly, so no viruses are released. Needs no training. Never attacks free viruses.',
      real: 'Natural killer cells check body cells for signs of trouble, such as stress signals or a missing "self" ID tag (MHC class I) that many viruses try to remove. They inject proteins that make the cell destroy itself neatly (apoptosis), virus and all.',
      versus: 'Real NK cells never attack free virus particles, and neither do these. They do not shoot from a distance, though: a real NK cell presses against the infected cell and releases its granules (perforin and granzymes) straight into it. Nothing blows up either. The granules make the cell take itself apart quietly. NK cells are also helped by antibodies that flag infected cells, which is not in the game. <b>Bacteria:</b> the game lets NK cells shoot them because a bacterium is a cell. That is only partly true to life. NK granules do carry a protein (granulysin) that punches holes in bacteria, but a real NK cell mostly fights bacteria in other ways: by killing body cells that bacteria are hiding inside, and by releasing a signal (interferon-gamma) that makes macrophages better killers.'
    },
    {
      group: 'Defenders', title: 'Dendritic Cell', art: ['tower', 'dc'],
      game: 'Does not attack. Samples antigen from every enemy in range, including stealth viruses. When it has enough, it primes helper T-cells in range. It also passes that antigen to any dendritic cell in its range, so a chain of them can carry it to a helper T-cell far away. Cells near it get extra range.',
      real: 'Dendritic cells are the messengers between innate and adaptive immunity. They constantly sample their surroundings, then carry antigens to a lymph node and show them to T-cells that have never seen that antigen before.',
      versus: 'Real dendritic cells travel to a lymph node, and that is where T and B cells are activated. In the game, "being in range" stands in for meeting in the lymph node. Passing antigen from one dendritic cell to the next is real too: cells that carry antigen in from the tissue can hand it to dendritic cells that live in the lymph node. The range bonus represents chemical signals called cytokines.'
    },
    {
      group: 'Defenders', title: 'Mast Cell', art: ['tower', 'mast'],
      game: 'Single use. It waits, charges the biggest group of enemies it recognises and bursts, damaging and slowing everything nearby. It always calls in three neutrophils, which arrive a moment later and throw their nets on the same spot. A parasite caught in the burst takes five times the damage and is marked, which is what lets an eosinophil launch its anti-parasite granules at it.',
      real: 'Mast cells sit in the tissues that meet the outside world: skin, airways and gut. Each is packed with granules of histamine and other chemicals, and coated with IgE antibodies. When those antibodies catch their antigen, the cell empties its granules within seconds (degranulation). Histamine widens blood vessels and makes them leaky, and other signals call in neutrophils and eosinophils. This is a major defence against parasitic worms. It is also what an allergy is: mast cells firing at something harmless, such as pollen or peanuts.',
      versus: 'A real mast cell does not run anywhere and does not die when it fires: it stays in its tissue and refills its granules over the following days. It does little damage itself; its job is to raise the alarm and bring other cells in. The "mark" stands for that alarm, and for the IgE antibodies that really flag a worm. Those antibodies are made by B cells, so in real life this response needs the adaptive system too.'
    },
    {
      group: 'Defenders', title: 'Eosinophil', art: ['tower', 'eosinophil'],
      game: 'A support cell. It keeps tossing granules onto the vessel in its range, between waves too. They stay there until a virus, bacterium or parasite runs over one (infected cells roll over them unharmed). Strep tunnels in its range are slower to dig and faster to close, and gaps in the vessel wall are filled sooner. Upgrades let it heal nearby immune cells and speed up plasma cells. When a parasite marked by a mast cell comes into range, it stops everything else and makes anti-parasite granules. Then it flash-steps to the parasite, blinks from place to place along it, and is back at its post before the cuts open: heavy damage to that one parasite and nothing else, and the mark is used up.',
      real: 'Eosinophils are white blood cells named for the way their granules soak up the red dye eosin. Their nucleus usually has two lobes. The granules hold proteins that are toxic to parasitic worms. A worm is far too big to swallow, so eosinophils crowd onto its surface, guided by the antibodies stuck to it, and empty their granules against its skin. They also release growth factors that help damaged tissue repair itself, and in bone marrow they help keep antibody-making plasma cells alive.',
      versus: 'The flash step gets one thing right: an eosinophil has to touch the worm, and it attacks the surface, all along the body. The rest is for show. Nothing is cut. A real eosinophil crawls there, sticks to the antibodies coating the worm, and empties its granules against the skin. It takes crowds of them hours to days, and they do not go back to their post afterwards. Granules are released on contact, not left lying around like mines, and they damage your own tissue too, which is why eosinophils cause much of the harm in asthma. Their part in tissue repair is real but modest, and they do not heal other immune cells. The plasma-cell support comes mostly from studies in mice and is still debated. Eosinophils and mast cells also matter far less against viruses and bacteria than the game suggests.'
    },
    {
      group: 'Defenders', title: 'Platelets', art: ['platelet'],
      game: 'Only during an injury. Each dose plugs one stretch of the cut and shuts its way into the vessel. A plug is washed away after 25 seconds, unless every stretch of the cut is plugged at the same time: then the cut is sealed for good.',
      real: 'Platelets are not whole cells. They are small fragments with no nucleus that break off giant bone marrow cells called megakaryocytes. About a trillion of them circulate in your blood, each for about a week. Where a vessel is torn they stick to the exposed collagen, change shape, and release signals that call in more platelets, which call in more still: a positive feedback loop. The clotting cascade then turns the blood protein fibrinogen into threads of fibrin, a mesh that holds the plug together as a clot.',
      versus: 'You cannot buy platelets: they are always in the blood and reach a wound by themselves within seconds. A real plug is not washed away after 25 seconds; a clot stays for days while the tissue underneath repairs itself. Platelets are not usually counted as immune cells, though they do release chemicals that attract immune cells, and a clot can trap bacteria.'
    },
    {
      group: 'Defenders', title: 'Helper T-Cell', art: ['tower', 'helperT'],
      game: 'Does not attack. Once primed by a presenter in range, it activates B cells and killer T-cells in its own range and boosts macrophages. Without a living helper nearby, B and killer T-cells work at 25%. HIV drains its CD4 bar.',
      real: 'Helper T-cells (CD4 T-cells) are the coordinators. Each one recognises a single antigen. When activated they multiply and release cytokines that switch on B cells, killer T-cells and macrophages.',
      versus: 'In reality killer T-cells are shown antigen by dendritic cells directly, and helper T-cells make that response strong and lasting. B cells also grab antigen themselves before asking for help. The game uses the simpler chain found in most textbooks.'
    },
    {
      group: 'Defenders', title: 'B Cell', art: ['tower', 'bcell'],
      game: 'Fires antibodies quickly over a long range at free viruses and bacteria of types it has learned. Antibodies do a little damage, slow the invader, and tag it: tagged invaders take double damage from macrophages and neutrophils, lose their sugar shield, and become visible to them.',
      real: 'Each B cell makes antibodies that fit one antigen. With T-cell help it multiplies and matures into plasma cells, which release thousands of antibodies per second, and memory B cells, which wait for the same invader to return.',
      versus: 'Antibodies do not destroy viruses or bacteria. They block viruses from entering cells (neutralisation), clump bacteria together, and flag both for phagocytes (opsonisation). They cannot get inside an infected cell, so the B cell ignores infected cells. Antibodies are really made by plasma cells, which is the name of the top upgrade.'
    },
    {
      group: 'Defenders', title: 'Killer T-Cell', art: ['tower', 'killerT'],
      game: 'Works in three steps. <b>MHC check:</b> it scans an infected cell in range. If the cell shows an antigen it has learned, it locks on; if not, it moves on. <b>CD28 lock:</b> it takes aim along a laser sight while the crosshair closes in. <b>Shot:</b> one massive hit that kills cleanly. When no infected cell is in range it shoots bacteria of species it has learned, for half damage. Ignores free viruses.',
      real: 'Every body cell displays fragments of the proteins it is making on MHC class I molecules. Killer T-cells (cytotoxic or CD8 T-cells) read them with their T-cell receptor. If a cell shows viral fragments that match, the killer T-cell makes it self-destruct neatly, before it can release new viruses.',
      versus: 'The two-step lock is real, but it happens earlier than the game shows. To be switched on for the first time, a killer T-cell needs two signals: its receptor matching the antigen on MHC, and its CD28 gripping B7-1 or B7-2 on a dendritic cell. Once trained, it kills on the MHC match alone, because ordinary infected cells do not carry B7. The game moves the CD28 step to the moment of the kill so you can see it happen. There is no laser either: the cell presses against its target and releases perforin and granzymes, just as an NK cell does. One killer T-cell really can kill many infected cells in a row. <b>Bacteria:</b> the game lets a trained killer T-cell shoot them. In reality a killer T-cell can only recognise antigen shown on a body cell\'s MHC, and a free bacterium has no MHC, so it cannot target one directly. It helps against bacteria that hide inside your cells, such as TB, by killing the cell they are hiding in. Its granules do contain granulysin, which can then kill the bacteria inside.'
    },
    {
      group: 'Invaders', title: 'Common virus', art: ['enemy', 'common'],
      game: 'Every innate cell recognises it. Later waves bring fast and tough versions.',
      real: 'Viruses are tiny packages of genetic material in a protein coat. They cannot copy themselves; they must get inside a cell and use its machinery. Innate cells detect them through PAMPs: molecular patterns, such as viral RNA, that human cells do not normally have.',
      versus: 'Most viral PAMPs are detected inside cells, after the virus has been swallowed or has infected a cell, not on a virus floating past. Viruses also are not alive and have no "health".'
    },
    {
      group: 'Invaders', title: 'Cloaked virus', art: ['enemy', 'cloaked'],
      game: 'Innate cells have a 40% chance to recognise each one. A sugar shield absorbs innate damage. Antibodies ignore the shield and make it visible to everyone.',
      real: 'Enveloped viruses leave a cell wrapped in a piece of its membrane. Their spike proteins are coated in human-made sugars (a glycan shield) that hide them from the immune system. But those same spikes are what antibodies learn to grab.',
      versus: 'The stolen membrane itself makes a virus weaker, not tougher: soap destroys it, which is why hand-washing works. The extra toughness here represents the sugar shield, not the membrane.'
    },
    {
      group: 'Invaders', title: 'Stealth virus', art: ['enemy', 'stealth'],
      game: 'Innate attackers cannot recognise it unless an antibody has tagged it. Dendritic cells still sample it. Trained B cells target it normally.',
      real: 'Many viruses hide their genetic material or carry proteins that switch off the cell\'s alarm system (interferon). Influenza and Ebola both do this. It buys the virus time before the immune system notices.',
      versus: 'No real virus is completely invisible to innate immunity. Stealth viruses delay and weaken the alarm rather than cancel it.'
    },
    {
      group: 'Invaders', title: 'HIV', art: ['enemy', 'hiv'],
      game: 'Drains the CD4 bar of helper T-cells within reach. A helper that reaches zero dies and becomes an HIV-infected cell. Training against HIV is lost after every wave. No vaccine. ART pauses it.',
      real: 'HIV enters helper T-cells through the CD4 protein on their surface. Over years, untreated infection destroys so many helper T-cells that the rest of the immune system stops working properly: that stage is AIDS. HIV copies itself carelessly, so it mutates faster than antibodies can keep up. Daily antiretroviral therapy stops it copying, and people on treatment can live long, healthy lives.',
      versus: 'HIV also hides inside macrophages and dendritic cells without killing them, and it acts over years, not seconds. Real ART is taken every day for life, not in short bursts.'
    },
    {
      group: 'Invaders', title: 'Infected cell', art: ['enemy', 'cell_common'],
      game: 'Slow and tough. Releases a virus every few seconds. Bursts into several viruses if destroyed by a macrophage or neutrophil, or if it reaches the end. Killed cleanly by NK cells and trained killer T-cells.',
      real: 'Once inside, a virus turns the cell into a factory that can make thousands of new viruses. Some viruses bud off steadily; others fill the cell until it breaks open. The immune system\'s answer is to make the infected cell self-destruct before it finishes.',
      versus: 'Macrophages do clear away dying infected cells in real life without setting viruses free. Infected cells also mostly stay where they are rather than travelling down a vessel.'
    },
    {
      group: 'Invaders', title: 'Infected wall cell', art: ['enemy', 'wall_common'],
      game: 'The vessel is lined with wall cells. From wave 9, every free virus has a small chance (2%, rising slowly to 6%) of slipping into one further along. HIV never does. The infected wall cell stays where it is and holds more viruses each wave: 2, then 5, then 9. It is treated exactly like any other infected cell: NK cells and trained killer T-cells kill it cleanly, and anything else that kills it sets free the viruses inside. Left alone, it bursts in the third wave after it was infected and releases 14. A dead wall cell leaves a gap until the cell next to it divides to fill it: a few seconds after a clean kill, about 40 after a burst, sooner with an eosinophil in reach. While a burst gap is open, a Strep can go straight through it.',
      real: 'Blood vessels are lined with a single layer of flat cells called <b>endothelial cells</b>, which sit on a thin sheet of protein called the basement membrane. Some viruses do infect them: dengue, Ebola, hantaviruses and cytomegalovirus are examples. Damage to this lining makes vessels leaky, which is why some of these infections cause bleeding. When lining cells die, their neighbours spread out and divide to close the gap. Bacteria such as Group A strep get out of the blood and into tissue more easily where the lining is damaged.',
      versus: 'A real infected cell does not hold a set number of viruses or burst on a schedule. Many viruses bud out steadily for days, and some never break the cell open at all. HIV is left out because it can only enter cells that carry the CD4 protein, which wall cells do not. A real gap is covered within hours as neighbours stretch over it, and replaced by cell division over days. The basement membrane is not drawn: in reality bacteria have to get through that as well.'
    },
    {
      group: 'Invaders', title: 'Toxoplasma', art: ['enemy', 'toxo'], secret: 'toxo',
      game: 'A rare visitor. It runs fast, slips into a vessel wall cell somewhere in the second half of the vessel, and goes to sleep there. Nobody is sure what it is doing in there. While it is running, macrophages, neutrophil nets, eosinophil granules and antibody serum can hurt it. Catch it before it gets into a cell and you earn 1000 ATP. No more turn up once three are asleep.',
      real: 'Toxoplasma gondii is a single-celled parasite: a protist, not a worm, a bacterium or a virus. It can only finish its life cycle in the gut of a cat, but it can infect almost any warm-blooded animal, and about a third of all people carry it. People catch it from undercooked meat, or from soil and litter trays with cat droppings in them. In its fast form it is crescent-shaped (the name comes from the Greek for "bow") and it pushes its way into cells. Once the immune system fights back, it changes into a slow form that sits in cysts, mostly in muscle and brain, for life. Killer T-cells, NK cells and a signal called interferon-gamma keep it there.',
      versus: 'It does not look like a cat. In a healthy person the sleeping cysts usually cause no symptoms anyone notices, though what they do over a lifetime is still being studied. It can do real damage: it can seriously harm an unborn baby if the mother is first infected while pregnant, and it can wake up and infect the brain of someone whose immune system is weak, as in untreated AIDS. The cysts sit in brain and muscle cells, not vessel walls, and the immune system cannot clear them. Infected mice really do lose their fear of cats. Claims that it changes human behaviour are much weaker.'
    },
    {
      group: 'Invaders', title: 'Syncytium', art: ['enemy', 'syn_common'],
      game: 'A giant boss. Releases viruses quickly. Splits into three infected cells unless killed cleanly. Killer T-cells need several hits.',
      real: 'Some viruses, including measles, RSV and HIV, put fusion proteins on the surface of the infected cell. It merges with its neighbours into one huge cell with many nuclei, letting the virus spread without ever going outside.',
      versus: 'A real syncytium stays in the tissue where it formed.'
    },
    {
      group: 'Invaders', title: 'Staph aureus', art: ['enemy', 'staph'],
      game: 'A tough bacterium that every innate cell recognises. Its toxins take health from every immune cell close to it. Cells recover when left alone, but several Staph together can kill them.',
      real: 'Staphylococcus aureus grows in clusters like bunches of grapes; "aureus" means golden. About one person in three carries it harmlessly on the skin or in the nose. Through a cut it can cause boils and wound infections, and in the blood it is life-threatening. It makes toxins that punch holes in cells, including leukocidins that kill white blood cells, and enzymes that break down tissue. MRSA is a strain that resists many common antibiotics.',
      versus: 'The damage to immune cells comes mostly from the toxins. The enzymes (exoenzymes) mainly digest tissue and blood clots so the bacteria can spread. Real bacteria also do not travel down a vessel in single file, and they multiply as they go.'
    },
    {
      group: 'Invaders', title: 'E. coli', art: ['enemy', 'ecoli'],
      game: 'Divides in two every few seconds, up to three times: one can become eight. The copies are worth little ATP, so letting it multiply does not pay.',
      real: 'Escherichia coli is a rod-shaped bacterium. Most strains live harmlessly in your gut and even make vitamin K. A few strains cause food poisoning or urinary infections. Bacteria reproduce by binary fission: the cell copies its DNA and splits. In ideal conditions E. coli does this about every 20 minutes, so one cell could become millions in a few hours.',
      versus: 'Every bacterium divides, not only E. coli. Staph takes about half an hour. TB takes most of a day, which is one reason it is so slow to treat.'
    },
    {
      group: 'Invaders', title: 'Strep', art: ['enemy', 'strep'],
      game: 'At two weak spots in the vessel wall, a Strep may turn on the wall cell there. It takes about three seconds to kill it; if the Strep dies first, the cell recovers and nothing more happens. Once the cell is dead the Strep digs a shortcut through the tissue to a wall cell further along the vessel, and breaks out through that one. Digging is slow. Other viruses and bacteria that reach the mouth of the tunnel may follow. If no Strep is left at the front, the tunnel collapses. A finished tunnel stays open for a few seconds, then heals from the middle and pushes out whatever is inside, and the two wall cells are replaced. Where an infected wall cell has burst, the wall is already broken: a Strep that reaches that gap goes straight through with nothing to kill and no digging, if there is a shortcut to be had from there.',
      real: 'Streptococcus pyogenes (Group A strep) grows in chains. It causes strep throat and scarlet fever, and rarely a fast-spreading infection of deep tissue ("flesh-eating disease"). It spreads using enzymes: hyaluronidase dissolves the glue between cells, streptokinase dissolves blood clots, and DNases cut through the nets that neutrophils throw.',
      versus: 'Strep does not dig neat tunnels. It spreads along the layers of tissue it dissolves, and the damage takes weeks to heal, not seconds. One true oddity is in the game: after 80 years of use, Group A strep has still not become resistant to penicillin, so its resistance rises the slowest.'
    },
    {
      group: 'Invaders', title: 'Tuberculosis', art: ['enemy', 'tb'],
      game: 'Slow and very tough. Its waxy coat cuts damage from innate cells (macrophages, neutrophil nets and NK cells) to 40%, unless the attacker is a macrophage with an active helper T-cell in range. A trained killer T-cell does full damage. Its antibiotic resistance rises faster than any other species. It is the one bacterium you can vaccinate against.',
      real: 'Mycobacterium tuberculosis spreads through the air and usually infects the lungs. Macrophages swallow it, but its waxy wall (mycolic acid) and its tricks stop them digesting it, so it lives inside them. Helper T-cells release a signal (interferon-gamma) that switches macrophages into a state that can kill it. About a quarter of the world carries a silent infection held in check this way. Treatment takes several antibiotics for months, and stopping early breeds drug-resistant TB.',
      versus: 'In the game TB is a free bacterium; in reality it hides inside your own macrophages. This is also why HIV and TB are so deadly together: losing helper T-cells means losing the signal that keeps TB under control. Try it: without a helper T-cell near your macrophages, TB is far harder to stop. The BCG vaccine protects young children well and adults less reliably.'
    },
    {
      group: 'Invaders', title: 'Plague', art: ['enemy', 'plague'],
      game: 'The boss of the bacteria. <b>Needle:</b> now and then it stops and stabs an immune cell in reach. The cell is paralysed and loses health until it dies, you sell it, or the plague is killed. <b>Cloud:</b> every few seconds it leaves a cloud. Immune cells inside it act more slowly, do less damage, and sample and present antigen more slowly.',
      real: 'Yersinia pestis is carried by fleas on rodents. From a flea bite it travels to the nearest lymph node and multiplies there, making a painful swelling called a bubo: hence "bubonic" plague. In the 1300s the Black Death killed a third or more of Europe. The bacterium really has a needle: a molecular syringe (a type III secretion system) that injects proteins called Yops into macrophages, neutrophils and dendritic cells. Yops stop the cell from swallowing anything, cut its alarm signals, and can kill it. Plague still occurs today, and antibiotics cure it if given early.',
      versus: 'The needle is far too small to see and only works when the bacterium is touching the cell. There is no cloud: the same injected proteins, and one released at the needle tip, are what quieten the immune response around the bacteria. The game splits that into two attacks so you can see both effects.'
    },
    {
      group: 'Invaders', title: 'Parasitic worm', art: ['enemy', 'worm'],
      game: 'Huge, slow and extremely tough. It is too big to swallow, so a macrophage can only take bites out of it. Neutrophils will not charge it on their own, and every ordinary attack, the macrophage\'s bite included, does a tenth of its normal damage. The exceptions are the attacks made for parasites: a mast cell\'s burst and the neutrophils it calls, and an eosinophil\'s granules and flash-step flurry. A mast cell marks it; an eosinophil in range then flash-steps onto it, slashes it from end to end and uses up the mark. A worm tagged with antibodies takes double damage from all of these. Antibiotics do nothing, and there is no vaccine.',
      real: 'Parasitic worms (helminths) include roundworms, hookworms, tapeworms and flukes. They are animals, built from millions of cells, and range from a millimetre to several metres long. About a billion and a half people carry at least one kind. Blood flukes (Schistosoma) really do live inside blood vessels. Because no cell can swallow a worm, the body uses a different plan: IgE antibodies coat it, mast cells empty their granules to raise the alarm, and eosinophils attack its surface. Worm infections are treated with their own drugs (anthelmintics), not antibiotics.',
      versus: 'Even a small worm is thousands of times longer than an immune cell: at this game\'s scale it would not fit on the screen. The immune system rarely kills a worm outright; many survive for years by calming the immune response around them. Most also live in the gut or other tissues, not the bloodstream.'
    },
    {
      group: 'Defenders', title: 'CAR-T Cell', art: ['tower', 'cart'],
      game: 'Made from a killer T-cell: choose Make a CAR-T on it (500 ATP), wait 3 waves while it sleeps in the lab\'s test tube, then pick it in the shop and place it. Its upgrades start where the killer T-cell\'s were. When a tumor cell is within its range it walks there through the tissue and attacks it, whatever its antigen and with or without MHC. It cannot cross the vessel: a piece of tumor in the blood it shoots from where it stands, and a tumor on the far side it shoots too, for about a third of the damage it does up close. Its anti-tumor field (A.T. field) shields the cells around it from the tumor\'s microenvironment and frees turned macrophages. Cells it kills spill antigen, so presenters nearby, and further away than usual, are far more likely to find the tumor. Inside the microenvironment its stamina runs down, and at zero it stops until it is reactivated (300 ATP). Its four upgrades are real ways of building a better CAR-T: <b>costimulation</b> (damage), a <b>PD-1 decoy</b> (resistance and stamina), <b>IL-12 release</b> (a wider field) and <b>heparanase</b> (speed).',
      real: 'CAR-T therapy is real. T-cells are taken from a patient\'s blood, given a gene for a <b>chimeric antigen receptor</b> (an antibody-like grip on the outside joined to a T-cell\'s "go" signal on the inside), grown for a few weeks, and put back. The receptor binds a molecule on the surface of the cancer cell directly, so it needs no MHC and no antigen presentation. It has cured leukaemias and lymphomas that nothing else could, and it is among the most expensive treatments in medicine, because every dose is made for one patient. Solid tumors are much harder, and researchers are working on each problem. <b>Killing power:</b> adding the costimulatory signals CD28 or 4-1BB to the receptor\'s tail made CAR-T cells kill harder and survive longer; every approved CAR-T has one. <b>Exhaustion:</b> tumors switch T-cells off through PD-1, so some CAR-T cells carry a decoy PD-1 that cannot pass the signal on, have PD-1 removed, or make extra c-Jun, a protein that resists exhaustion. <b>Getting in:</b> solid tumors are wrapped in a dense mesh, so some CAR-T cells are given heparanase, an enzyme that digests it, or receptors that follow the tumor\'s chemical trail. <b>The microenvironment:</b> "armoured" CAR-T cells release IL-12, which wakes up nearby immune cells and turns suppressive macrophages back into tumor-killers. The killing they do can also expose new tumor antigens to the rest of the immune system (epitope spreading).',
      versus: 'The robot parts are only a costume: a CAR-T is a living T-cell with one added gene, and it kills the way any killer T-cell does, with perforin and granzymes. There are no chainsaws and no rail gun. The game\'s CAR-T cannot cross the vessel; real ones are infused into the blood and have to squeeze out through the vessel wall to reach a solid tumor, which is one of the reasons solid tumors are hard to treat. There is no visible field: it stands for the signals an armoured CAR-T releases. Most of the upgrades are still being tested in trials, not standard treatment. Real CAR-T cells can also cause dangerous side effects (a cytokine storm) that the game leaves out, a tumor can escape by losing the one molecule the receptor grips, and an exhausted cell cannot simply be paid to start again.'
    },
    {
      group: 'Invaders', title: 'Tumor', art: ['tumor', 3],
      game: 'A wall cell that divides without stopping, but only while a wave is running. <b>Stage 1:</b> one clone; no innate cell touches it. <b>Stage 2:</b> a microenvironment that slows nearby immune cells; it turns macrophages against your cells; new clones and cells without MHC appear. <b>Stage 3:</b> immune cells it grows over are shut down. <b>Stage 4:</b> pieces break off into the vessel. Presenters in range have a small chance of picking up its antigen each time a cell divides or dies. Trained killer T-cells kill cells that still show MHC; NK cells prune cells without MHC or tagged by antibodies, but never the root; a CAR-T kills anything. <b>Immunity is learned tumor by tumor:</b> each clone has its own antigen, and a new tumor has new ones, so nothing learned from an earlier tumor works on it. If an <b>injury</b> opens across the tumor, the cells in the way of the cut are destroyed.',
      real: 'A tumor is a mass of cells descended from one cell that escaped the controls on division. It is not a foreign organism. Because its cells keep mutating, a tumor becomes a mixture of different clones (heterogeneity), which is why one treatment rarely kills all of it. The mutations are also different in every tumor, so the antigens that mark one person\'s tumor (neoantigens) are almost never the same as another\'s: this is why there is no general cancer vaccine, and why experimental ones are made patient by patient. Tumors recruit normal cells to help them, including macrophages that damp down the immune response, and they can release cells into blood or lymph that start new tumors elsewhere (metastasis). Most cancer deaths are caused by metastasis, not by the first tumor. The oldest treatment, and still the most common cure for a solid tumor that has not spread, is <b>surgery</b>: cutting it out, with a margin of healthy tissue around it.',
      versus: 'Real tumors take months to years to grow, not minutes. Staging in medicine (stage I to IV) measures size and spread in a similar spirit, but stage IV simply means it has spread to distant organs. Real tumor-associated macrophages mostly work by releasing calming signals and by blocking T-cells, not by biting immune cells. A surgeon removes a tumor on purpose and tries to leave no cell behind; the game\'s cut is an accident, and whatever it misses grows back. Tumors of the blood vessel wall itself are rare: the game uses a wall cell because that is the body cell on the screen.'
    },
    {
      group: 'Big ideas', title: 'How cancer starts', art: ['uv'],
      game: 'In the cutscene, ultraviolet light from the sun damages the DNA of one cell. A string of mutations later it is a tumor cell.',
      real: 'UV-B light makes two neighbouring bases (usually thymines) on the same DNA strand bond to each other: a <b>thymine dimer</b>, which kinks the strand. Repair enzymes cut most of them out. One that is missed can be copied wrongly when the cell divides, and that is a mutation. Cancer needs <b>several</b> mutations in one cell line, in genes that control division: growth genes stuck "on" (oncogenes, such as RAS) and brakes that no longer work (tumor suppressors, such as p53). That is why cancer becomes more common with age, and why sunscreen and shade lower the risk of skin cancer. Other causes include tobacco smoke, some viruses (HPV, hepatitis B: the vaccines against those two prevent the cancers they cause), inherited mutations, and plain copying errors.',
      versus: 'UV light is stopped in the outer layers of the skin, so it causes cancers of skin cells, not of blood vessel walls deep in the body. One burst of sunlight also does not cause cancer on the spot: the mutations pile up over years. The cutscene squeezes that into seconds. It also shows the textbook T-T dimer being miscopied; in real skin cancers most UV mutations are a C changed to a T, at dimers that include a cytosine.'
    },
    {
      group: 'Big ideas', title: 'Cancer and the immune system', art: ['tumor', 2],
      game: 'The tumor is hard to detect, harder to kill as it grows, and suppresses the cells sent against it. NK cells and antibodies can hold it back; killer T-cells or a CAR-T are needed to remove it.',
      real: 'The immune system destroys many abnormal cells before they are ever noticed (immune surveillance). <b>Killer T-cells</b> recognise mutated proteins shown on MHC. <b>NK cells</b> kill cells that have got rid of their MHC to hide from T-cells ("missing self"), and cells coated with antibodies. Tumors that survive are the ones that found a way round all this: few recognisable antigens, lost MHC, "off" signals such as PD-L1, and a microenvironment full of suppressive cells. Immunotherapy drugs called checkpoint inhibitors work by blocking those "off" signals.',
      versus: 'In the game no innate cell attacks a stage 1 tumor. In real life NK cells and macrophages do attack early tumor cells, and that is probably how most are stopped. The rule that NK cells can never reach the "root" is the game\'s shorthand for a real problem: a few resistant cells are enough for a tumor to grow back.'
    },
    {
      group: 'Big ideas', title: 'Chemotherapy', art: ['chemo'],
      game: 'Available once a tumor has spread. It destroys every piece that has spread, shrinks the tumor back to stage 2, and costs 25 Body Health.',
      real: 'Most chemotherapy drugs kill cells that are dividing, for example by damaging DNA or jamming the machinery that pulls chromosomes apart. Cancer cells divide often, so they are hit hardest. So are the body\'s own fast-dividing cells: hair follicles, the lining of the gut, and the bone marrow that makes immune cells. That is where the side effects come from, and why chemotherapy is given in cycles with rests in between.',
      versus: 'Real chemotherapy lowers the number of immune cells for a while, which the game shows only as lost Body Health. It can cure some cancers outright, and for others it is combined with surgery, radiation or immunotherapy. It does not reset a tumor to a neat earlier stage.'
    },
    {
      group: 'Big ideas', title: 'Bacteria vs. viruses', art: ['enemy', 'ecoli'],
      game: 'Viruses are small and weak but make infected cells, which need NK cells and killer T-cells. Bacteria are big and tough and never make infected cells. Macrophages, neutrophil nets, antibodies and antibiotics work on them, and because a bacterium is a cell, so do NK cells and trained killer T-cells. Nothing that kills cells can touch a free virus.',
      real: 'A bacterium is a complete living cell with its own machinery: it feeds, grows and divides by itself. A virus is a package of genetic material that can only copy itself inside a host cell. That is why the tools differ. Killer T-cells and NK cells work by destroying infected host cells, which matters most for viruses. Phagocytes that swallow whole microbes matter most for bacteria. Antibodies help against both.',
      versus: 'In the game NK cells and killer T-cells shoot bacteria directly. In real life that is the exception, not the rule: these cells recognise <b>your own</b> cells in trouble, and a free bacterium carries none of the ID tags (MHC) they read. They matter most for bacteria that live inside host cells, such as TB. And most bacteria in and on your body are harmless or useful.'
    },
    {
      group: 'Big ideas', title: 'Antibiotics and resistance', art: ['abx'],
      game: 'A dose damages every bacterium on the field and nothing else. Each species the dose reaches gains resistance, so the next dose does less to it: TB gains it fastest, Strep slowest. Every species loses a little resistance at the end of each wave.',
      real: 'Antibiotics attack parts that bacteria have and human cells do not, such as the bacterial cell wall or bacterial ribosomes. Viruses have neither, so antibiotics do nothing to them: they cannot treat a cold or the flu. Resistance is evolution by natural selection. In any large population a few bacteria carry a mutation or a borrowed gene that lets them survive the drug. The dose kills the rest, and the survivors multiply.',
      versus: 'Real resistance does not rise by a fixed amount per dose and then fade in minutes. It appears when survivors are selected, especially when a course is stopped early, it can last for years, and resistant bacteria spread from person to person. Real antibiotics also differ in which species they kill, and they kill helpful gut bacteria too.'
    },
    {
      group: 'Big ideas', title: 'Innate vs. adaptive', art: ['tower', 'dc'],
      game: 'Innate cells work from wave 1 and need no training, but some viruses fool them. Adaptive cells need a chain and time, but can target anything they have learned.',
      real: 'Innate immunity is fast (minutes to hours) and general: it recognises broad patterns shared by many microbes. Adaptive immunity is slow the first time (days) but specific: each T or B cell recognises one antigen, and the body keeps memory cells afterwards.',
      versus: 'The two systems are not separate teams. They signal each other constantly, which the helper T-cell boost to macrophages hints at.'
    },
    {
      group: 'Big ideas', title: 'Antigens and memory', art: ['antigens'],
      game: 'Each virus family, bacterial species and parasite has its own coloured antigen. Coloured dots under an adaptive cell show which antigens it has learned. Learned antigens stay learned, except HIV.',
      real: 'An antigen is any molecule the adaptive immune system can recognise, such as a viral spike protein. After an infection, memory T and B cells for that antigen can last for decades and respond much faster the second time.',
      versus: 'Real memory is not always permanent, and viruses such as influenza change their antigens over time, which is why you can catch the flu again.'
    },
    {
      group: 'Big ideas', title: 'Vaccine, serum and medicine', art: ['vaccine'],
      game: 'Vaccine: before a wave, trains your cells against one invader for 5 waves. Serum: during a wave, 10 seconds of donated antibodies. ART: pauses HIV for 20 seconds. Antibiotics have their own entry.',
      real: 'A vaccine shows the immune system a harmless antigen so it builds its own memory (active immunity). Donated or lab-made antibodies protect straight away but fade within weeks (passive immunity); babies get this from their mothers. Antiviral drugs do not involve the immune system: they block the virus directly.',
      versus: 'Real vaccine protection usually lasts years, with boosters for some diseases. In the game it wears off after 5 waves unless your cells also meet the real virus.'
    },
    {
      group: 'Big ideas', title: 'Barriers and wounds', art: ['cut'],
      game: 'In an injury wave a cut opens in the tissue and pathogens get into the vessel at several places at once. Immune cells standing where it opens are pushed aside. The flood starts with a rush and eases off for a while. After that it keeps doubling, and what comes through gets tougher, for as long as the cut stays open. It ends only when every stretch of the cut is plugged with platelets at the same time. The tissue around the cut is inflamed: immune cells near it do everything faster, until the wave is over. In the endless waves an injury can happen again at any time, and now and then it is a double injury: two smaller cuts at once, each sealed on its own.',
      real: 'Skin and mucous membranes are the first line of innate defence: a physical barrier, with acid, oils, enzymes and harmless resident bacteria on top. A cut gets past all of it. Staph aureus lives on the skin or in the nose of about one person in three, and Strep pyogenes is another common cause of wound infections. E. coli lives in the gut but also survives in soil and dirty water, so it gets into wounds with the dirt. Damaged cells spill their contents, and some of what spills, including ATP itself, is a danger signal. Mast cells release histamine, nearby vessels widen and leak, and the area becomes red, hot, swollen and painful: inflammation. Neutrophils are the first immune cells to arrive.',
      versus: 'In the game, inflammation makes each cell near the cut work faster. Really it works by numbers: vessels widen and leak, so far more immune cells and proteins reach the spot, and chemical signals switch on the ones that are there. It also hurts, and it damages healthy tissue if it goes on too long. There is no crowd of bacteria waiting outside either: a wound is infected by the few that were on the skin or on whatever made the cut, and they multiply once inside. A real cut takes days to weeks to heal, not one wave.'
    },
    {
      group: 'Big ideas', title: 'Fever and inflammation', art: ['fever'],
      game: 'Invaders that reach the end are burned off, and you lose Body Health. During an injury, immune cells in the inflamed tissue around the cut work faster.',
      real: 'Immune cells release cytokines that raise body temperature and bring more blood and cells to the area. This slows viruses and speeds up immune cells. Too much of it damages the body\'s own tissue; a runaway response is called a cytokine storm.',
      versus: 'Fever and inflammation are part of the innate response from the start of an infection, not a last resort at the end of the line.'
    },
    {
      group: 'Big ideas', title: 'Size and scale', art: ['enemy', 'commonTough'],
      game: 'Viruses and cells are drawn at similar sizes so you can see them.',
      real: 'A typical virus is about 100 nanometres across. A macrophage is about 20 micrometres: roughly 200 times wider. If a virus were a tennis ball, the macrophage would be a three-storey building.',
      versus: 'The road is a blood vessel, and the tissue beside it is where your cells sit. Real immune cells patrol the whole body.'
    }
  ];

  // ------------------------------------------------------------ report card
  T.report = {
    titleWin: 'Immune Report Card',
    titleLose: 'The body was overwhelmed',
    loseBody: 'Too much fever and inflammation. Look at what got through, and try again.',
    ranks: [[90, 'Peak health: barely a sniffle'], [60, 'Recovered well'], [30, 'A rough few weeks in bed'], [0, 'Survived... just']],
    recap: [
      '<b>Innate</b> cells act at once and recognise general danger patterns (PAMPs).',
      '<b>Adaptive</b> cells need antigen presentation and time, but are specific and remember.',
      'The chain: <b>dendritic cell → helper T-cell → B cells and killer T-cells</b>.',
      '<b>Antibodies</b> deal with free viruses. <b>Killer T-cells and NK cells</b> deal with infected cells (and, in this game, bacteria).',
      '<b>HIV</b> is dangerous because it destroys helper T-cells, the coordinators.',
      'A <b>vaccine</b> trains the body in advance. <b>Serum</b> is borrowed, short-lived protection.',
      '<b>Bacteria</b> are living cells: in real life phagocytes, nets and antibodies stop them, not killer T-cells.',
      '<b>Antibiotics</b> kill bacteria, never viruses, and every dose selects for <b>resistance</b>.',
      'A <b>worm</b> is too big to swallow: <b>mast cells</b> raise the alarm and <b>eosinophils</b> attack it with granules.',
      '<b>Cancer</b> is your own cells dividing out of control. It is hard to detect, it suppresses the cells sent against it, and it is deadliest once it spreads.'
    ]
  };
})();
