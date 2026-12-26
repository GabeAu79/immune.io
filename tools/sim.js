// Headless balance and rules check. Run with:  node tools/sim.js
// Plays whole games with scripted builds (no browser) and checks that the
// teaching rules hold: innate-only loses to stealth viruses, the full adaptive
// chain wins, a chain placed out of range never activates, antibiotics hurt
// bacteria and never viruses, and so on.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
['js/util.js', 'js/data/enemies.js', 'js/data/towers.js', 'js/data/waves.js', 'js/data/text.js',
  'js/sim/path.js', 'js/sim/tunnels.js', 'js/sim/wall.js', 'js/sim/injury.js', 'js/sim/tumor.js', 'js/sim/enemies.js', 'js/sim/towers.js', 'js/sim/adaptive.js', 'js/sim/game.js'
].forEach((f) => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
const CTD = globalThis.CTD;
const { Game, Path, Enemies } = CTD;
const DT = 1 / 60;
const verbose = process.argv.includes('-v');

// Find a legal spot for a cell next to the vessel at distance d along it.
function spotByPath(g, type, d, side) {
  const a = Path.posAt(g.path, d - 4), b = Path.posAt(g.path, d + 4);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (-(b.y - a.y) / len) * side, ny = ((b.x - a.x) / len) * side;
  const p = Path.posAt(g.path, d);
  for (let off = 38; off < 160; off += 4) {
    const x = p.x + nx * off, y = p.y + ny * off;
    if (Game.canPlace(g, type, x, y)) return { x, y };
  }
  return null;
}

// Find a legal spot about `dist` pixels from another cell.
function spotByTower(g, type, t, dist) {
  for (let r = dist; r < dist + 40; r += 4) {
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2;
      const x = t.x + Math.cos(ang) * r, y = t.y + Math.sin(ang) * r;
      if (Game.canPlace(g, type, x, y)) return { x, y };
    }
  }
  return null;
}

// A build is a list of steps done in order as soon as each is affordable.
//   { place, d, side }            cell beside the vessel
//   { place, by: name, dist }     cell near a named earlier cell
//   { up: name, track }           upgrade
//   { wave: n }                   on any step: not before wave n is next
//   { after: n }                  on any step: not until wave n has been cleared
function tryBuild(g, bot) {
  for (;;) {
    const step = bot.steps[bot.i];
    if (!step) return;
    if (step.wave && g.wave + 1 < step.wave) return;
    if (step.after && (g.wave < step.after || (g.wave === step.after && g.inWave))) return;
    if (step.place) {
      if (!Game.unlocked(g, step.place) || g.atp < CTD.TOWERS[step.place].cost) return;
      const spot = step.by ? spotByTower(g, step.place, bot.named[step.by], step.dist || 50) : spotByPath(g, step.place, step.d, step.side || 1);
      if (!spot) throw new Error('no spot for ' + JSON.stringify(step));
      const t = Game.place(g, step.place, spot.x, spot.y);
      if (step.name) bot.named[step.name] = t;
    } else if (step.up) {
      const t = bot.named[step.up];
      if (!t || t.dead) { bot.i++; continue; }
      const cost = CTD.Towers.upgradeCost(t, step.track);
      if (cost === null) { bot.i++; continue; }
      if (g.atp < cost) return;
      Game.upgrade(g, t, step.track);
    } else if (step.vaccine) {
      if (g.inWave) return;
      if (!Game.buyVaccine(g, step.vaccine)) return;
    }
    bot.i++;
  }
}

// Once the scripted build is done, keep spending: buy the cheapest upgrade any cell
// still has (a plain stand-in for a player who keeps strengthening their defence).
function reinvest(g, bot) {
  if (bot.steps[bot.i]) return;
  for (;;) {
    let best = null, bestCost = Infinity, bestTrack = 0;
    g.towers.forEach((t) => {
      for (let i = 0; i < t.def.upgrades.length; i++) {
        const c = CTD.Towers.upgradeCost(t, i);
        if (c !== null && c < bestCost) { best = t; bestCost = c; bestTrack = i; }
      }
    });
    if (!best || g.atp < bestCost + 1600) return; // keep plenty back for neutrophils, mast cells (five to a worm by now) and platelets
    Game.upgrade(g, best, bestTrack);
  }
}

// An injury: the bot waits until it can afford to plug every stretch that is still open,
// then plugs them all in one go, which seals the cut. It is never quicker than a person
// could be: nothing in the first REACT seconds. (opts.platelets: false to never plug.)
const REACT = 4;
function sealCut(g) {
  g.cuts.forEach((c) => { // (a double injury: one cut at a time, as each can be afforded)
    if (c.state !== 'open' || c.t < REACT) return;
    const open = c.segs.filter((s) => !(s.plug > 0));
    if (g.atp < open.length * CTD.RULES.plateletCost) return;
    open.forEach((s) => CTD.Injury.plug(g, s));
  });
}

function play(name, steps, opts) {
  opts = opts || {};
  const g = Game.create({ mode: opts.mode || 'class', seed: opts.seed || 7 });
  const bot = { steps, i: 0, named: {} };
  const maxWave = opts.waves || CTD.RULES.classWaves;
  const log = [];
  let prevLeaks = {};
  while (!g.over && g.wave < maxWave) {
    tryBuild(g, bot);
    if (opts.reinvest) reinvest(g, bot);
    if (opts.beforeWave) opts.beforeWave(g, bot);
    Game.startWave(g);
    let ticks = 0;
    while (g.inWave && !g.over) {
      Game.step(g, DT);
      if (opts.onTick) opts.onTick(g, bot);
      g.events.length = 0;
      if (opts.platelets !== false) sealCut(g);
      if (++ticks % 30 === 0) tryBuild(g, bot);
      if (ticks > 60 * 600) throw new Error(name + ': wave ' + g.wave + ' never ended');
    }
    log.push('  wave ' + String(g.wave).padStart(2) + '  health ' + String(Math.round(g.health)).padStart(3) +
      '  atp ' + String(g.atp).padStart(5) + '  cells ' + String(g.towers.length).padStart(2) + '  time ' + String(Math.round(g.waveClock)).padStart(3) + 's  leaked ' +
      Object.keys(g.stats.leakBy).map((k) => k + ':' + (g.stats.leakBy[k] - (prevLeaks[k] || 0))).filter((x) => !x.endsWith(':0')).join(' '));
    prevLeaks = Object.assign({}, g.stats.leakBy);
  }
  const result = g.over ? 'LOST on wave ' + g.wave : 'survived wave ' + g.wave + ' with ' + Math.round(g.health) + ' health';
  console.log(name.padEnd(34) + result + '   (bursts ' + g.stats.bursts + ', clean ' + g.stats.cleanKills +
    ', helpers lost ' + g.stats.helpersLost + ', build ' + bot.i + '/' + steps.length + ')');
  if (verbose) console.log(log.join('\n'));
  return { g, bot };
}

let failures = 0;
function check(label, ok) {
  console.log((ok ? '  ok    ' : '  FAIL  ') + label);
  if (!ok) failures++;
}

// ---------------------------------------------------------------- builds

const innate = [
  { place: 'macrophage', d: 330, side: 1, name: 'm1' },
  { place: 'macrophage', d: 520, side: -1, name: 'm2' },
  { place: 'macrophage', d: 760, side: 1, name: 'n1' },
  { place: 'nk', d: 980, side: -1, name: 'k1' },
  { up: 'm1', track: 0 }, { up: 'm2', track: 2 },
  { place: 'macrophage', d: 1150, side: 1, name: 'm3' },
  { place: 'macrophage', d: 1400, side: -1, name: 'n2' },
  { up: 'm1', track: 2 }, { up: 'm2', track: 0 }, { up: 'n1', track: 0 },
  { place: 'macrophage', d: 1650, side: 1, name: 'm4' },
  { place: 'nk', d: 1500, side: 1, name: 'k2' },
  { up: 'm3', track: 0 }, { up: 'm3', track: 2 }, { up: 'n1', track: 2 }, { up: 'k1', track: 0 },
  { place: 'macrophage', d: 1900, side: 1, name: 'n3' },
  { place: 'macrophage', d: 2100, side: -1, name: 'm5' },
  { up: 'm1', track: 0 }, { up: 'm2', track: 0 }, { up: 'm4', track: 0 }, { up: 'm4', track: 2 },
  { up: 'n2', track: 0 }, { up: 'n2', track: 2 }, { up: 'n1', track: 3 }, { up: 'm5', track: 0 },
  { up: 'm1', track: 0 }, { up: 'm2', track: 0 }, { up: 'm3', track: 0 }, { up: 'k2', track: 0 },
  { place: 'macrophage', d: 2300, side: 1, name: 'm6' }, { up: 'm6', track: 0 }, { up: 'm6', track: 2 }
];

// Innate opening, then a dendritic cell -> helper T -> B cell / killer T chain.
function chain(distHelper, distEffector) {
  return [
    { place: 'macrophage', d: 330, side: 1, name: 'm1' },
    { place: 'macrophage', d: 520, side: -1, name: 'm2' },
    { place: 'macrophage', d: 760, side: 1, name: 'n1' },
    { place: 'nk', d: 980, side: -1, name: 'k1' },
    { up: 'm1', track: 0 },
    { place: 'dc', d: 430, side: -1, name: 'dc1' },
    { place: 'helperT', by: 'dc1', dist: distHelper, name: 'h1', wave: 4 },
    { place: 'bcell', by: 'h1', dist: distEffector, name: 'b1' },
    { up: 'm2', track: 2 },
    { place: 'killerT', by: 'h1', dist: distEffector, name: 'c1' },
    { place: 'macrophage', d: 1150, side: 1, name: 'm3' },
    { up: 'b1', track: 0 }, { up: 'm1', track: 2 },
    { place: 'bcell', by: 'h1', dist: distEffector, name: 'b2' },
    { place: 'dc', d: 1500, side: 1, name: 'dc2' },
    { place: 'helperT', by: 'dc2', dist: distHelper, name: 'h2' },
    { place: 'bcell', by: 'h2', dist: distEffector, name: 'b3' },
    { place: 'killerT', by: 'h2', dist: distEffector, name: 'c2' },
    { up: 'b1', track: 2 }, { up: 'b2', track: 0 }, { up: 'm3', track: 0 },
    { place: 'macrophage', d: 1900, side: 1, name: 'n2' },
    { up: 'b3', track: 0 }, { up: 'b3', track: 2 }, { up: 'c1', track: 0 }, { up: 'h1', track: 1 },
    { place: 'macrophage', d: 1650, side: 1, name: 'm4' }, { up: 'm4', track: 0 },
    { place: 'nk', d: 1750, side: -1, name: 'k2' },
    { up: 'b1', track: 0 }, { up: 'b2', track: 2 }, { up: 'b1', track: 3 }, { up: 'c2', track: 0 },
    { place: 'bcell', by: 'h2', dist: distEffector, name: 'b4' }, { up: 'b4', track: 0 }, { up: 'b4', track: 2 },
    { up: 'm1', track: 0 }, { up: 'm2', track: 0 }, { up: 'm3', track: 2 }, { up: 'b3', track: 3 },
    { up: 'dc1', track: 1 }, { up: 'h2', track: 1 }, { up: 'k1', track: 0 }, { up: 'k2', track: 0 },
    { up: 'b2', track: 3 }, { up: 'c1', track: 2 }, { up: 'c2', track: 2 }, { up: 'b4', track: 3 },
    // getting ready for bacteria: more phagocytes beside the helpers, and stronger helper signals
    { place: 'macrophage', by: 'h1', dist: 45, name: 'm5', after: 15 }, { up: 'm5', track: 0 }, { up: 'm5', track: 2 },
    { up: 'h1', track: 2 }, { up: 'h2', track: 2 },
    { place: 'macrophage', by: 'h2', dist: 45, name: 'm6' }, { up: 'm6', track: 0 }, { up: 'm6', track: 2 },
    { up: 'm5', track: 0 }, { up: 'm6', track: 0 }, { up: 'm3', track: 0 }, { up: 'm4', track: 2 },
    { up: 'h1', track: 2 }, { up: 'h2', track: 2 }, { up: 'm5', track: 2 }, { up: 'm6', track: 2 },
    { up: 'm5', track: 0 }, { up: 'm6', track: 0 }, { up: 'm1', track: 0 }, { up: 'm2', track: 0 },
    // getting ready for the worm: eosinophils along the vessel, laying granules
    { place: 'eosinophil', d: 620, side: 1, name: 'e1', after: 20 },
    { place: 'eosinophil', d: 1280, side: -1, name: 'e2' },
    { place: 'eosinophil', d: 1880, side: 1, name: 'e3' },
    { up: 'e1', track: 1 }, { up: 'e2', track: 1 }, { up: 'e3', track: 1 },
    { up: 'e1', track: 2 }, { up: 'e2', track: 2 }, { up: 'e3', track: 2 },
    { up: 'e1', track: 0 }, { up: 'e2', track: 0 }, { up: 'e3', track: 0 }
  ];
}
// the same build without the eosinophils
function chainNoEos(a, b) { return chain(a, b).filter((s) => s.place !== 'eosinophil' && !/^e\d$/.test(s.up || '')); }

// What a student does about bacteria: antibiotics when a few are on the field, and a
// neutrophil dropped in front of the leading group every couple of seconds.
// And about a worm: a mast cell beside it whenever it is not marked.
function fightBacteria(opts) {
  opts = opts || {};
  return function (g, bot) {
    useArtWhenNeeded(g);
    if (!opts.noTumor) fightTumor(g, bot, opts);
    if (!opts.noMast && g.time - (bot.mastT || 0) > 3) {
      // ...ideally where an eosinophil can reach it, so the mark is not wasted
      const worm = g.enemies.find((e) => !e.dead && e.kind === 'parasite' && !e.marked);
      const covered = worm && g.towers.some((t) => t.type === 'eosinophil' && (!t.job || (t.job.go && !t.job.next)) && CTD.dist(t.x, t.y, worm.x, worm.y) < CTD.Towers.range(t) - 15);
      if (worm && (covered || g.time - (bot.mastT || 0) > 9) && g.atp >= CTD.TOWERS.mast.cost && Game.unlocked(g, 'mast')) {
        const s = spotByPath(g, 'mast', Math.min(g.path.length - 40, worm.d + 15), (bot.mastSide = -(bot.mastSide || 1)));
        if (s && Game.place(g, 'mast', s.x, s.y)) bot.mastT = g.time;
      }
    }
    let n = 0, lead = null;
    for (const e of g.enemies) {
      if (e.dead || e.kind !== 'bacteria') continue;
      n++;
      if (!lead || e.d > lead.d) lead = e;
    }
    if (!n) return;
    if (!opts.noAbx && n >= 3) Game.useAbx(g);
    if (!opts.noNets && g.time - (bot.netT || 0) > 2 && g.atp >= 200) {
      const s = spotByPath(g, 'neutrophil', Math.min(g.path.length - 40, lead.d + 50), (bot.side = -(bot.side || 1)));
      if (s && Game.place(g, 'neutrophil', s.x, s.y)) bot.netT = g.time;
    }
  };
}

// What a student does about a tumor, having read the cards: puts presenters, a helper
// and killer T-cells beside it (so it can be found, and then shot), sends a killer
// T-cell to the lab at once and puts the CAR-T that comes back right next to the
// tumor, restarts it when it is exhausted, and takes chemotherapy if it has spread.
//   opts.noCar: never makes a CAR-T    opts.noCells: places nothing beside the tumor
function spotByTumor(g, type, dist) {
  const tm = g.tumor;
  for (let r = dist; r < dist + 90; r += 5) {
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2 + r, x = tm.x + Math.cos(a) * r, y = tm.y + Math.sin(a) * r;
      if (CTD.Tumor.edge(g, x, y) < dist - 14) continue;
      if (!Game.canPlace(g, type, x, y)) continue;
      if (type === 'cart' && CTD.Tumor.carReach(g, x, y, CTD.TOWERS.cart.stats.range) !== 'yes') continue; // (it cannot cross the vessel)
      return { x, y };
    }
  }
  return null;
}
const TUMOR_SQUAD = ['dc', 'helperT', 'killerT', 'dc', 'killerT', 'nk', 'bcell'];
function fightTumor(g, bot, opts) {
  opts = opts || {};
  const tm = g.tumor, T = CTD.Tumor, R = CTD.RULES;
  if (g.mets > 0 && T.canChemo(g) && g.health > R.chemoHealth + 15) T.chemo(g);
  g.towers.forEach((t) => {
    if (t.type !== 'cart') return;
    if (t.exhausted && T.canRestart(g, t)) T.restart(g, t);
    // spare ATP goes into it: the PD-1 decoy first, then costimulation
    [1, 0, 2].forEach((track) => { const c = CTD.Towers.upgradeCost(t, track); if (c !== null && g.atp >= c + 400) Game.upgrade(g, t, track); });
  });
  if (!tm) { bot.squad = 0; bot.tumorId = 0; return; }
  if (bot.tumorId !== tm.id) { bot.tumorId = tm.id; bot.squad = 0; bot.sent = false; }
  if (!opts.noCar) {
    if (!bot.sent && T.carUnlocked(g) && g.atp >= R.carCost) {
      // the best-upgraded killer T-cell goes to the lab
      const ks = g.towers.filter((t) => t.type === 'killerT' && !t.dead).sort((a, b) => b.spent - a.spent);
      if (ks.length && T.makeCar(g, ks[0])) bot.sent = true;
    }
    const ready = T.ready(g)[0];
    if (ready) {
      const s = spotByTumor(g, 'cart', 34);
      if (s) T.placeCar(g, ready, s.x, s.y);
    }
  }
  if (!opts.noCells && g.time - (bot.squadT || 0) > 1.5) {
    const type = TUMOR_SQUAD[bot.squad || 0];
    if (type && Game.unlocked(g, type) && g.atp >= CTD.TOWERS[type].cost + 150) {
      const s = spotByTumor(g, type, type === 'dc' || type === 'helperT' ? 46 : 60);
      if (s && Game.place(g, type, s.x, s.y)) { bot.squad = (bot.squad || 0) + 1; bot.squadT = g.time; }
    }
  }
}

// The bot reaches for HIV medicine when a helper T-cell is in trouble, as a student would.
function useArtWhenNeeded(g) {
  if (g.towers.some((t) => t.type === 'helperT' && t.cd4 < 65)) Game.useArt(g);
}

// ---------------------------------------------------------------- runs

console.log('Path length: ' + Math.round(Game.create().path.length) + ' px\n');

const none = play('No defenders', []);
check('no defenders loses within 4 waves', none.g.over && none.g.wave <= 4);

const inn = play('Innate cells only', innate);
check('innate-only survives the first 5 waves', !inn.g.over || inn.g.wave > 5);
check('innate-only loses during or soon after the stealth waves (6-9)', inn.g.over && inn.g.wave >= 6 && inn.g.wave <= 9);

const full = play('Full adaptive chain, in range', chain(55, 55), { onTick: fightBacteria() });
const noArt = play('Full chain, never uses HIV medicine', chain(55, 55), { onTick: (g, bot) => { if (g.wave > 15) fightBacteria()(g, bot); } });
check('ignoring HIV medicine costs helper T-cells', noArt.g.stats.helpersLost > full.g.stats.helpersLost);
check('full chain wins all ' + CTD.RULES.classWaves + ' waves', !full.g.over && full.g.wave === CTD.RULES.classWaves && full.g.won);
console.log('  (' + (full.g.stats.mastBursts || 0) + ' mast cells, ' + (full.g.stats.strikes || 0) + ' flurries, ' + (full.g.stats.granulesUsed || 0) + ' granules used)');
console.log('  (' + full.g.stats.abxDoses + ' antibiotic doses, ' + full.g.stats.cellsLost + ' cells lost to toxins, ' + (full.g.stats.tunnels || 0) + ' tunnels, ' +
  (full.g.stats.divisions || 0) + ' E. coli divisions, resistance ' + CTD.BACTERIA_ORDER.map((a) => a + ' ' + Math.round(Game.resistance(full.g, a) * 100) + '%').join(', ') + ')');
console.log('  (' + (full.g.stats.wallInfected || 0) + ' wall cells infected, ' + (full.g.stats.wallLysed || 0) + ' burst by themselves, ' + (full.g.stats.tunnelsThrough || 0) + ' Strep through a gap, ' +
  (full.g.stats.toxoCaught || 0) + ' Toxoplasma caught, ' + (full.g.stats.toxoCysts || 0) + ' asleep in the wall)');
const noAbx = play('Full chain, no antibiotics', chain(55, 55), { onTick: fightBacteria({ noAbx: true }) });
const noNets = play('Full chain, antibiotics only', chain(55, 55), { onTick: fightBacteria({ noNets: true }) });
const noWorm = play('Full chain, no mast or eosinophils', chainNoEos(55, 55), { onTick: fightBacteria({ noMast: true }) });
check('without mast cells and eosinophils the worm gets through (lost on wave ' + CTD.RULES.parasiteWave + ')', noWorm.g.over && noWorm.g.wave === CTD.RULES.parasiteWave && noWorm.g.stats.leakBy.worm > 0);

// Carrying on after the last scripted wave: the generated waves should pick up
// where the script stopped, not jump.
(function () {
  const R = CTD.RULES, last = R.classWaves, bossy = (t) => CTD.ENEMIES[t].boss || /^syn_/.test(t);
  const lastHp = CTD.Waves.get('class', last, 7).hp;
  let worstStep = 0, mostBosses = 0, biggest = 0, tightest = 99, prev = lastHp;
  for (let seed = 1; seed <= 20; seed++) {
    prev = lastHp;
    for (let n = last + 1; n <= last + 6; n++) {
      const w = CTD.Waves.get('class', n, seed);
      worstStep = Math.max(worstStep, w.hp / prev - 1);
      prev = w.hp;
      mostBosses = Math.max(mostBosses, w.g.filter((grp) => bossy(grp[0])).reduce((a, grp) => a + grp[1], 0));
      w.g.forEach((grp) => {
        if (CTD.ENEMIES[grp[0]].kind === 'virus') biggest = Math.max(biggest, grp[1]);
        if (CTD.ENEMIES[grp[0]].kind === 'bacteria' && !bossy(grp[0]) && grp[1] > 1) tightest = Math.min(tightest, grp[2]);
      });
    }
  }
  const scripted = [].concat.apply([], Array.from({ length: last }, (_, n) => CTD.Waves.get('class', n + 1, 7).g));
  const scriptedBiggest = Math.max.apply(null, scripted.filter((grp) => CTD.ENEMIES[grp[0]].kind === 'virus').map((grp) => grp[1]));
  check('after wave ' + last + ' enemy health never rises more than ' + (worstStep * 100).toFixed(1) + '% from one wave to the next', worstStep < 0.05);
  check('the next six waves have at most ' + mostBosses + ' bosses each, and virus groups of at most ' + biggest + ' (the script\'s biggest is ' + scriptedBiggest + ')',
    mostBosses <= 3 && biggest <= scriptedBiggest * 1.25);
  check('bacteria still arrive spaced out (' + tightest.toFixed(2) + ' s apart at the closest)', tightest >= 0.9);
  // One game is a poor guide here: the same bot dies anywhere from wave 24 to 34 depending
  // on which waves it is dealt. So: three different sets of waves after the script, and
  // it has to get three waves into at least two of them. (It never adds a cell after
  // the script ends, so a player should do better.)
  const get = CTD.Waves.get, ends = [];
  for (let trial = 0; trial < 3; trial++) {
    CTD.Waves.get = (mode, n, seed) => get(mode, n, n > last ? (seed || 1) + trial * 101 : seed);
    try {
      const on = play('Full chain, carries on (' + (trial + 1) + ' of 3)', chain(55, 55), {
        onTick: fightBacteria(), waves: last + 3, reinvest: true,
        beforeWave: (g) => { if (g.wave === last) g.health = 100; } // judge the new waves, not the old damage
      });
      ends.push(on.g.over ? on.g.wave - 1 : on.g.wave);
    } finally { CTD.Waves.get = get; }
  }
  check('the same defence, topped up with upgrades, gets through wave ' + (last + 3) + ' in at least two of three continuations (got through ' + ends.join(', ') + ')',
    ends.filter((w) => w >= last + 3).length >= 2);
})();
const ignore = play('Full chain, ignores bacteria', chain(55, 55), { onTick: useArtWhenNeeded });
check('ignoring the bacteria loses, after wave ' + (CTD.RULES.bacteriaWave - 1), ignore.g.over && ignore.g.wave >= CTD.RULES.bacteriaWave);
check('adaptive cells learned the stealth antigen', full.g.towers.some((t) => t.type === 'bcell' && t.learned.stealth));

const broken = play('Chain placed out of range', chain(260, 240));
check('out-of-range chain: no B or killer T cell ever activates',
  !broken.g.towers.some((t) => (t.type === 'bcell' || t.type === 'killerT') && Object.keys(t.learned).length));
check('out-of-range chain loses', broken.g.over);

// --- burst vs clean kill
function oneCellTest(defender) {
  const g = Game.create({ seed: 3 });
  g.atp = 99999;
  const d = 600;
  for (let i = 0; i < 8; i++) {
    const s = spotByPath(g, defender, d + i * 40, i % 2 ? 1 : -1);
    Game.place(g, defender, s.x, s.y);
  }
  g.inWave = true;
  g.queue = [{ t: 9999, type: 'common' }]; // keep the wave open
  Enemies.spawn(g, 'cell_common', 450, { hpMul: 1 });
  let spawnedByBurst = 0;
  for (let i = 0; i < 60 * 40 && g.enemies.length; i++) {
    Game.step(g, DT);
    g.events.forEach((e) => { if (e.type === 'burst') spawnedByBurst++; });
    g.events.length = 0;
  }
  return { bursts: g.stats.bursts, clean: g.stats.cleanKills, events: spawnedByBurst };
}
console.log('\nInfected cell: burst vs clean kill');
const byNeutrophil = oneCellTest('neutrophil');
const byNk = oneCellTest('nk');
check('killed by neutrophils -> bursts (' + byNeutrophil.bursts + ')', byNeutrophil.bursts === 1 && byNeutrophil.clean === 0);
check('killed by NK cells -> clean, no burst (' + byNk.clean + ' clean)', byNk.bursts === 0 && byNk.clean === 1);

// --- neutrophils are single use
console.log('\nNeutrophil: single use');
(function () {
  const g = Game.create({ seed: 4 });
  const s = spotByPath(g, 'neutrophil', 600, 1);
  const before = g.atp;
  Game.place(g, 'neutrophil', s.x, s.y);
  check('neutrophil is cheap (' + (before - g.atp) + ' ATP) and has no upgrades', before - g.atp <= 50 && CTD.TOWERS.neutrophil.upgrades.length === 0);
  g.inWave = true;
  g.queue = [{ t: 9999, type: 'common' }];
  for (let i = 0; i < 4; i++) Enemies.spawn(g, 'common', 560 + i * 14, { hpMul: 1 });
  let nets = 0;
  for (let i = 0; i < 60 * 15; i++) {
    Game.step(g, DT);
    g.events.forEach((e) => { if (e.type === 'net') nets++; });
    g.events.length = 0;
  }
  check('it bursts exactly once (' + nets + ') and stops the group (' + (g.stats.kills.neutrophil || 0) + ' of 4)', nets === 1 && g.stats.kills.neutrophil >= 3);
  check('it does not come back: no neutrophil left on the field', g.towers.length === 0 && g.units.length === 0);

  // target disappears before it gets there: it walks home and can be used later
  const g2 = Game.create({ seed: 4 });
  const n = Game.place(g2, 'neutrophil', s.x, s.y);
  g2.inWave = true;
  g2.queue = [{ t: 9999, type: 'common' }];
  const prey = Enemies.spawn(g2, 'common', 600, { hpMul: 1 });
  for (let i = 0; i < 12; i++) Game.step(g2, DT);
  const left = g2.units.length === 1 && !g2.towers.includes(n);
  prey.dead = true;
  let nets2 = 0;
  for (let i = 0; i < 60 * 4; i++) {
    Game.step(g2, DT);
    g2.events.forEach((e) => { if (e.type === 'net') nets2++; });
    g2.events.length = 0;
  }
  check('a wasted charge is not lost: it returns to its post unused', left && nets2 === 0 && g2.towers.includes(n) && !n.dead);
})();

// --- HIV kills helper T-cells and that cuts B cell output
console.log('\nHIV and helper T-cells');
(function () {
  const g = Game.create({ seed: 5 });
  g.atp = 99999;
  g.wave = 12;
  const s = spotByPath(g, 'helperT', 700, 1);
  const h = Game.place(g, 'helperT', s.x, s.y);
  const sb = spotByTower(g, 'bcell', h, 50);
  const b = Game.place(g, 'bcell', sb.x, sb.y);
  h.active.common = true;
  b.learned.common = true;
  g.inWave = true;
  g.queue = [{ t: 9999, type: 'common' }];
  Game.step(g, DT);
  const helpedBefore = !!b.help.common;
  for (let i = 0; i < 40; i++) Enemies.spawn(g, 'hiv', 600 - i * 14, { hpMul: 50 });
  for (let i = 0; i < 60 * 30 && !g.stats.helpersLost; i++) { Game.step(g, DT); g.events.length = 0; }
  Game.step(g, DT);
  check('B cell is helped while the helper T-cell lives', helpedBefore);
  check('HIV destroys an exposed helper T-cell', g.stats.helpersLost === 1 && !g.towers.includes(h));
  check('the lost helper becomes an HIV-infected cell', g.enemies.some((e) => e.type === 'cell_hiv'));
  check('B cell keeps its memory but loses help (25% output)', b.learned.common && !b.help.common);

  // ART protects
  const g2 = Game.create({ seed: 5 });
  g2.atp = 99999; g2.wave = 12;
  const h2 = Game.place(g2, 'helperT', s.x, s.y);
  g2.inWave = true; g2.queue = [{ t: 9999, type: 'common' }];
  Game.useArt(g2);
  for (let i = 0; i < 40; i++) Enemies.spawn(g2, 'hiv', 560 + i * 4, { hpMul: 50 });
  for (let i = 0; i < 60 * 8; i++) { Game.step(g2, DT); g2.events.length = 0; }
  check('antiretroviral therapy stops the damage while it lasts', h2.cd4 === h2.s.cd4);
})();

// --- vaccine gives a head start
console.log('\nVaccine');
(function () {
  function run(vaccinate) {
    const g = Game.create({ seed: 9 });
    g.atp = 99999; g.wave = 5;
    const s = spotByPath(g, 'helperT', 500, 1);
    const h = Game.place(g, 'helperT', s.x, s.y);
    const sb = spotByTower(g, 'bcell', h, 50);
    Game.place(g, 'bcell', sb.x, sb.y);
    if (vaccinate) Game.buyVaccine(g, 'stealth');
    g.wave = 6; g.inWave = true; g.queue = [{ t: 9999, type: 'common' }];
    for (let i = 0; i < 6; i++) Enemies.spawn(g, 'stealth', 300 - i * 40, { hpMul: 1 });
    for (let i = 0; i < 60 * 12; i++) { Game.step(g, DT); g.events.length = 0; }
    return (g.stats.kills.bcell || 0);
  }
  const withV = run(true), without = run(false);
  check('vaccinated B cell attacks stealth viruses at once (' + withV + ' kills vs ' + without + ' unvaccinated)', withV > 0 && without === 0);
  const g = Game.create();
  g.wave = 5; g.atp = 9999;
  check('no vaccine can be bought for HIV', !Game.buyVaccine(g, 'hiv'));
})();

// --- freeplay generator sanity
(function () {
  const g = Game.create({ mode: 'freeplay', seed: 11 });
  let total = 0;
  for (let n = 1; n <= 30; n++) {
    const spec = CTD.Waves.get('freeplay', n, 11);
    spec.g.forEach((grp) => { if (!CTD.ENEMIES[grp[0]]) throw new Error('bad type ' + grp[0]); total += grp[1]; });
  }
  console.log('\nFreeplay: 30 generated waves, ' + total + ' enemies, all types valid');
  check('freeplay unlocks every cell from the start', CTD.TOWER_ORDER.every((t) => Game.unlocked(g, t)));
})();

// --- NK granules, the killer T lock-on, and dendritic cells passing antigen along.
// These put cells at fixed coordinates directly, which is fine for rule checks.
function bare(seed) {
  const g = Game.create({ seed: seed });
  g.inWave = true;
  g.queue = [{ t: 9999, type: 'common' }]; // keep the wave open
  return g;
}
function put(g, type, x, y) {
  const t = CTD.Towers.create(g, type, x, y);
  g.towers.push(t);
  return t;
}
function run(g, seconds, each) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    Game.step(g, DT);
    if (each) each(g.events, i * DT);
    g.events.length = 0;
  }
}

console.log('\nNK cell: granules');
(function () {
  const g = bare(7);
  const cell = Enemies.spawn(g, 'cell_common', 300, { hpMul: 1 });
  const nk = put(g, 'nk', cell.x + 70, cell.y);
  let fired = -1, latched = -1, popped = -1, hpAtLatch = 0;
  run(g, 3, (evs, t) => evs.forEach((e) => {
    if (e.type === 'granules' && fired < 0) fired = t;
    if (e.type === 'latch' && latched < 0) { latched = t; hpAtLatch = cell.hp; }
    if (e.type === 'granulePop' && popped < 0) popped = t;
  }));
  check('granules take time to arrive (' + (latched - fired).toFixed(2) + ' s), and do nothing until they burst',
    fired >= 0 && latched - fired > 0.1 && hpAtLatch === cell.maxHp);
  check('they latch on, then burst ' + (popped - latched).toFixed(2) + ' s later', popped - latched >= nk.s.fuse - 0.02);

  const g2 = bare(7);
  const c2 = Enemies.spawn(g2, 'cell_common', 300, { hpMul: 1 });
  const nk2 = put(g2, 'nk', c2.x + 70, c2.y);
  nk2.levels[3] = 2;
  nk2.levels[2] = 3;
  CTD.Towers.recalc(nk2);
  let most = 0;
  run(g2, 0.5, () => { most = Math.max(most, g2.shots.length); });
  check('upgrades add granules (' + most + ' per volley) and speed them up (' + Math.round(nk2.s.granuleSpeed) + ' vs ' + Math.round(nk.s.granuleSpeed) + ')',
    most === 4 && nk2.s.granuleSpeed > nk.s.granuleSpeed * 1.5);

  // a cell already doomed by granules in flight is not shot at again
  const g3 = bare(7);
  const c3 = Enemies.spawn(g3, 'cell_common', 300, { hpMul: 0.3 }); // dies to one volley
  put(g3, 'nk', c3.x + 70, c3.y);
  put(g3, 'nk', c3.x - 70, c3.y);
  put(g3, 'nk', c3.x, c3.y + 70);
  let volleys = 0;
  run(g3, 3, (evs) => evs.forEach((e) => { if (e.type === 'granules') volleys++; }));
  check('NK cells do not pile onto a cell that is already doomed (' + volleys + ' volley for 3 NK cells)', volleys === 1 && g3.stats.cleanKills === 1);
})();

console.log('\nKiller T-cell: MHC check, lock, shot');
(function () {
  function setup(known) {
    const g = bare(8);
    const cell = Enemies.spawn(g, 'cell_common', 300, { hpMul: 2 });
    const kt = put(g, 'killerT', cell.x + 60, cell.y);
    const h = put(g, 'helperT', cell.x + 90, cell.y + 30);
    if (known) { kt.learned[known] = true; h.active[known] = true; }
    return { g, cell, kt };
  }
  const a = setup('common');
  const order = [];
  let shotAt = -1, hpBefore = 0;
  run(a.g, 6, (evs, t) => {
    if (a.kt.lock && order[order.length - 1] !== a.kt.lock.state) order.push(a.kt.lock.state);
    evs.forEach((e) => { if (e.type === 'rail' && shotAt < 0) shotAt = t; });
    if (shotAt < 0) hpBefore = a.cell.hp;
  });
  const s = a.kt.s, expect = s.probeTime + s.aimTime + s.lockFlash;
  check('stages run in order: ' + order.slice(0, 3).join(' -> '), order.slice(0, 3).join() === 'probe,aim,fire');
  check('no damage until the shot, ' + shotAt.toFixed(2) + ' s in (probe + aim + flash = ' + expect.toFixed(2) + ')',
    hpBefore === a.cell.maxHp && Math.abs(shotAt - expect) < 0.1);
  check('one shot kills an infected cell cleanly', a.cell.dead && a.g.stats.cleanKills === 1 && a.g.stats.bursts === 0);

  // it has learned a different antigen: the MHC check fails and it never fires
  const b = setup('stealth');
  let noMatch = 0, rails = 0, locks = 0;
  run(b.g, 6, (evs) => evs.forEach((e) => {
    if (e.type === 'noMatch') noMatch++;
    if (e.type === 'rail') rails++;
    if (e.type === 'mhcMatch') locks++;
  }));
  check('wrong antigen: it checks (' + noMatch + ' times), finds no match, and never fires', noMatch >= 1 && rails === 0 && locks === 0);

  // a naive killer T-cell does not even look
  const c = setup(null);
  let looked = false;
  run(c.g, 3, () => { if (c.kt.lock) looked = true; });
  check('a naive killer T-cell does nothing', !looked);

  // no helper in range: same stages at a quarter of the speed
  const d = bare(8);
  const cellD = Enemies.spawn(d, 'cell_common', 300, { hpMul: 1 });
  const lone = put(d, 'killerT', cellD.x + 60, cellD.y);
  lone.learned.common = true;
  run(d, 1);
  const lp = lone.lock && lone.lock.state === 'probe' ? lone.lock.p : -1;
  check('without a helper T-cell it locks at a quarter speed (MHC check ' + Math.round(lp * 100) + '% done after 1 s, not finished)',
    Math.abs(lp - CTD.RULES.unhelpedOutput / lone.s.probeTime) < 0.08);

  // upgrades
  const up = setup('common');
  const base = Object.assign({}, up.kt.s);
  [0, 2, 3].forEach((i) => { up.kt.levels[i] = 3; });
  CTD.Towers.recalc(up.kt);
  check('upgrades: faster aim, faster MHC check, more damage',
    up.kt.s.aimTime < base.aimTime && up.kt.s.probeTime < base.probeTime && up.kt.s.damage > base.damage);
  const car = CTD.TOWERS.killerT.upgrades.findIndex((u) => u.key === 'car');
  up.g.atp = 99999;
  check('CAR-T is listed but cannot be bought yet', car >= 0 && CTD.Towers.upgradeCost(up.kt, car) === null && !Game.upgrade(up.g, up.kt, car));

  // selling mid-lock gives the target back
  const e = setup('common');
  run(e.g, 1);
  const reserved = e.cell.incoming;
  Game.sell(e.g, e.kt);
  check('selling a killer T-cell mid-lock releases its target', reserved > 0 && e.cell.incoming === 0);
})();

console.log('\nDendritic cells pass antigen along');
(function () {
  const R = CTD.RULES;
  function chain(linked) {
    const g = bare(9);
    g.queue = [];
    g.inWave = false;
    const first = put(g, 'dc', 100, 300);
    const gap = linked ? first.s.range - 10 : first.s.range + 30;
    const second = put(g, 'dc', 100 + gap, 300);
    const third = put(g, 'dc', 100 + gap * 2, 300);
    const helper = put(g, 'helperT', third.x + 80, 300);
    first.samples.common = R.sampleThreshold; // only the first one has met the virus
    return { g, first, second, third, helper };
  }
  const a = chain(true);
  check('the helper is out of reach of the first two dendritic cells',
    CTD.dist(a.first.x, a.first.y, a.helper.x, a.helper.y) > a.first.s.range && CTD.dist(a.second.x, a.second.y, a.helper.x, a.helper.y) > a.second.s.range);
  run(a.g, R.relayTime * 0.5);
  const half = a.second.samples.common || 0;
  check('a hop takes time: second cell is part-way after half the relay time (' + Math.round((half / R.sampleThreshold) * 100) + '%)',
    half > 0 && half < R.sampleThreshold && !(a.third.samples.common > 0));
  run(a.g, R.relayTime * 2 + R.primeTime + 1);
  check('antigen reaches the third cell and primes the distant helper T-cell',
    CTD.Adaptive.presents(a.third, 'common') && a.helper.active.common === true);

  const b = chain(false);
  run(b.g, R.relayTime * 3 + R.primeTime + 1);
  check('dendritic cells out of range of each other pass nothing on', !(b.second.samples.common > 0) && !b.helper.active.common);
})();

// ---------------------------------------------------------------- bacteria
function hold(def, key, value, fn) { // run fn with one number in the data changed
  const was = def[key];
  def[key] = value;
  try { return fn(); } finally { def[key] = was; }
}

console.log('\nBacteria: who can fight them');
(function () {
  const g = bare(11);
  const staph = Enemies.spawn(g, 'staph', 300, { hpMul: 50 });
  hold(CTD.ENEMIES.staph, 'speed', 0, () => {
    const nk = put(g, 'nk', staph.x + 80, staph.y + 30);
    const kt = put(g, 'killerT', staph.x - 80, staph.y + 30);
    const h = put(g, 'helperT', staph.x, staph.y + 90);
    const b = put(g, 'bcell', staph.x + 40, staph.y + 100);
    kt.learned.staph = b.learned.staph = h.active.staph = true;
    const naive = put(g, 'killerT', staph.x - 60, staph.y - 90); // in range of the Staph, but trained only on a virus
    naive.learned.common = true;
    const virus = Enemies.spawn(g, 'commonTough', 300, { hpMul: 50 });
    let granules = 0, rails = 0, noMatch = 0;
    run(g, 6, (evs) => evs.forEach((e) => { if (e.type === 'granules') granules++; if (e.type === 'rail') rails++; if (e.type === 'noMatch') noMatch++; }));
    check('NK cells attack bacteria (' + granules + ' volleys), and never the free virus beside them', granules > 0 && virus.hp === virus.maxHp);
    check('a killer T-cell trained on Staph shoots it at ' + kt.s.vsBacteria * 100 + '% strength; an untrained one ignores it', rails >= 1 && !naive.lock && noMatch === 0 &&
      staph.hp < staph.maxHp - kt.s.damage * kt.s.vsBacteria * rails + 1 && kt.s.vsBacteria < 1);
    check('a trained B cell tags bacteria with antibodies', staph.tagT > 0);
    // infected cells still come first
    const cell = Enemies.spawn(g, 'cell_common', 300, { hpMul: 50 });
    cell.shedT = 9999;
    kt.learned.common = h.active.common = true;
    CTD.Towers.release(kt); kt.cd = 0; nk.cd = 0;
    const shotsBefore = g.shots.length;
    run(g, 0.1);
    check('with an infected cell in range, both go for it before the bacteria', kt.lock && kt.lock.target === cell && g.shots.slice(shotsBefore).every((s) => s.target === cell));
  });
  check('bacteria are tougher than any virus: ' + CTD.BACTERIA_ORDER.map((a) => a + ' ' + CTD.ENEMIES[a].hp).join(', '),
    CTD.BACTERIA_ORDER.every((a) => CTD.ENEMIES[a].hp > CTD.ENEMIES.commonTough.hp && CTD.ENEMIES[a].kind === 'bacteria'));

  // a neutrophil net: triple damage to bacteria
  const g2 = bare(11);
  const s2 = Enemies.spawn(g2, 'staph', 600, { hpMul: 50 });
  const v2 = Enemies.spawn(g2, 'commonTough', 610, { hpMul: 50 });
  const spot = spotByPath(g2, 'neutrophil', 600, 1);
  Game.place(g2, 'neutrophil', spot.x, spot.y);
  run(g2, 4);
  const toStaph = s2.maxHp - s2.hp, toVirus = v2.maxHp - v2.hp;
  check('a neutrophil net does triple damage to bacteria (' + Math.round(toStaph) + ' vs ' + Math.round(toVirus) + ')', toVirus > 0 && Math.abs(toStaph - toVirus * 3) < 0.01);

  // TB's waxy coat
  const g3 = bare(11);
  const tb = Enemies.spawn(g3, 'tb', 300, { hpMul: 10 });
  const mac = put(g3, 'macrophage', tb.x + 40, tb.y + 40);
  Enemies.damage(g3, tb, 10, { kind: 'innate', tower: mac });
  const plain = tb.maxHp - tb.hp;
  mac.boost = 0.3;
  Enemies.damage(g3, tb, 10, { kind: 'innate', tower: mac });
  const helped = tb.maxHp - tb.hp - plain;
  check('TB: an unhelped macrophage does ' + plain + ' of 10 damage; one with a helper T-cell does ' + helped, plain === 10 * CTD.ENEMIES.tb.waxy && helped === 10);
  let hp = tb.hp;
  Enemies.damage(g3, tb, 10, { kind: 'cyto', tower: put(g3, 'nk', tb.x - 40, tb.y + 40) });
  const byNk = hp - tb.hp;
  hp = tb.hp;
  Enemies.damage(g3, tb, 10, { kind: 'cyto', tower: put(g3, 'killerT', tb.x, tb.y + 60) });
  check('TB: an NK cell does ' + byNk + ' of 10 damage; a killer T-cell does ' + (hp - tb.hp), byNk === 10 * CTD.ENEMIES.tb.waxy && hp - tb.hp === 10);
})();

console.log('\nStaph: toxins');
(function () {
  const R = CTD.RULES;
  const g = bare(12);
  hold(CTD.ENEMIES.staph, 'speed', 0, () => {
    const staph = Enemies.spawn(g, 'staph', 300, { hpMul: 50 });
    const near = put(g, 'dc', staph.x + 45, staph.y);
    const far = put(g, 'dc', staph.x + 160, staph.y);
    run(g, 5);
    const lost = near.maxHp - near.hp;
    check('a cell beside Staph loses health (' + Math.round(lost) + ' in 5 s); one out of reach does not', Math.abs(lost - CTD.ENEMIES.staph.toxin.dps * 5) < 0.5 && far.hp === far.maxHp);
    staph.dead = true;
    run(g, 1);
    const paused = near.maxHp - near.hp;
    run(g, 6);
    check('once the Staph is gone the cell stops losing health, then heals fully', Math.abs(paused - lost) < 0.1 && near.hp === near.maxHp);
    for (let i = 0; i < 8; i++) Enemies.spawn(g, 'staph', 300, { hpMul: 50 });
    let lostEv = 0;
    run(g, 20, (evs) => evs.forEach((e) => { if (e.type === 'cellLost') lostEv++; }));
    check('a crowd of Staph kills it, at no more than ' + R.toxinCap + ' health a second', lostEv === 1 && !g.towers.includes(near) && g.towers.includes(far) && g.stats.cellsLost === 1);
  });
})();

console.log('\nE. coli: division');
(function () {
  const g = bare(13);
  const div = CTD.ENEMIES.ecoli.divide;
  const first = Enemies.spawn(g, 'ecoli', 0, { hpMul: 1 });
  first.hp = 20;
  const counts = [];
  run(g, div.every * (div.gens + 2), (evs, t) => { if (Math.abs(t % div.every) < DT) counts.push(g.enemies.length); });
  const n = g.enemies.length;
  check('one E. coli becomes ' + n + ' (' + counts.join(' -> ') + ') and then stops dividing', n === Math.pow(2, div.gens));
  check('daughters are copies, damage and all, and are worth 1 ATP', g.enemies.every((e) => e.hp === 20) && g.enemies.filter((e) => e.child).length === n - 1);
})();

console.log('\nStrep: tunnels');
(function () {
  const R = CTD.RULES;
  const sites = Game.create().sites;
  check('the vessel has ' + sites.length + ' weak spots, each a real shortcut (' + sites.map((s) => Math.round(s.len) + ' px of tissue for ' + (s.dB - s.dA) + ' px of vessel').join('; ') + ')',
    sites.length >= 1 && sites.every((s) => s.dB - s.dA > s.len * 2));
  const g0 = Game.create();
  check('each runs from the middle of one whole wall cell to the middle of another, on the sides of the vessel that face each other',
    g0.sites.every((s) => {
      const A = g0.wall[s.capA], B = g0.wall[s.capB];
      const ux = (s.bx - s.ax) / s.len, uy = (s.by - s.ay) / s.len;
      const outA = (-Math.sin(A.ang) * ux + Math.cos(A.ang) * uy) * A.side, outB = (-Math.sin(B.ang) * ux + Math.cos(B.ang) * uy) * B.side;
      return A.x === s.ax && A.y === s.ay && B.x === s.bx && B.y === s.by && A.d === s.dA && B.d === s.dB && A.cap && B.cap && outA > 0.25 && outB < -0.25;
    }));
  const site = sites[0], speed = CTD.ENEMIES.strep.speed;
  hold(CTD.ENEMIES.strep.tunnel, 'chance', 1, () => {
    const g = bare(14);
    const digger = Enemies.spawn(g, 'strep', site.dA - 20, { hpMul: 1 });
    const walker = Enemies.spawn(g, 'tb', site.dA - 30, { hpMul: 1 }); // too slow to matter; just a witness
    let started = -1, opened = -1, healed = -1, out = -1, followers = 0, maxInside = 0, breached = -1, dugEarly = 0, farEarly = false;
    const capA = g.wall[site.capA], capB = g.wall[site.capB];
    // the viruses arrive once the wall cell is dead: there is nothing to follow before that
    const lag = CTD.ENEMIES.common.speed * (R.wallCapTime + 1.5);
    for (let i = 0; i < 6; i++) Enemies.spawn(g, 'common', site.dA - lag - i * 15, { hpMul: 1 });
    let tbIn = -1, tbOut = -1;
    run(g, 60, (evs, t) => {
      if (tbIn < 0 && walker.tunnel) tbIn = t;
      if (tbIn >= 0 && tbOut < 0 && !walker.tunnel && walker.d >= site.dB) tbOut = t;
      evs.forEach((e) => {
        if (e.type === 'tunnelStart' && started < 0) started = t;
        if (e.type === 'tunnelOpen' && opened < 0) opened = t;
        if (e.type === 'tunnelHealed' && healed < 0) healed = t;
        if (e.type === 'wallBreach' && breached < 0) breached = t;
      });
      if (started >= 0 && breached < 0 && g.tunnels[0]) dugEarly = Math.max(dugEarly, g.tunnels[0].dug);
      if (opened < 0 && capB.state !== 'ok') farEarly = true;
      const inside = g.enemies.filter((e) => e.tunnel).length;
      maxInside = Math.max(maxInside, inside);
      followers = Math.max(followers, g.enemies.filter((e) => e.tunnel && e.type === 'common').length);
      if (out < 0 && !digger.tunnel && digger.d >= site.dB) out = t;
    });
    check('a Strep has to kill the wall cell in its way first: ' + (breached - started).toFixed(1) + ' s, and nothing is dug until then',
      started >= 0 && Math.abs(breached - started - R.wallCapTime) < 0.2 && dugEarly === 0);
    const digTime = opened - breached;
    check('then it digs slowly (' + digTime.toFixed(1) + ' s for ' + Math.round(site.len) + ' px) and breaks out through the wall cell at the far end, which is whole until then',
      Math.abs(digTime - site.len / CTD.ENEMIES.strep.tunnel.digSpeed) < 0.6 && !farEarly);
    check('it comes out further down the vessel sooner than by walking (' + out.toFixed(1) + ' s vs ' + ((site.dB - site.dA + 20) / speed).toFixed(1) + ' s)',
      out > 0 && out < (site.dB - site.dA) / speed);
    check('some of the viruses behind it follow (' + followers + ' of 6), not all', followers >= 1 && followers < 6);
    check('the tunnel heals ' + (healed - opened).toFixed(1) + ' s after opening, and nothing is left inside',
      Math.abs(healed - opened - (R.tunnelOpen + site.len / 2 / R.tunnelHeal)) < 0.3 && g.tunnels.length === 0 && !g.enemies.some((e) => e.tunnel));
    check('a slow TB is never carried through: ' + (tbIn < 0 ? 'it did not take the tunnel' : tbOut < 0 ? 'it took the tunnel and was pushed back out' : 'it crossed in ' + (tbOut - tbIn).toFixed(1) + ' s at its own speed'),
      tbIn < 0 || tbOut < 0 || tbOut - tbIn >= site.len / CTD.ENEMIES.tb.speed - 0.5);
    check('both wall cells are replaced once the tunnel has healed', capA.state === 'ok' && capB.state === 'ok' && !capA.hold && !capB.hold);

    // kill the Strep while it is still at the wall: the cell recovers and there is no tunnel
    const gW = bare(14);
    const dW = Enemies.spawn(gW, 'strep', site.dA - 5, { hpMul: 1 });
    run(gW, R.wallCapTime * 0.6);
    const capW = gW.wall[site.capA], hurtW = capW.hurt, tnW = gW.tunnels[0];
    dW.dead = true;
    let saved = false, dugW = tnW ? tnW.dug : -1;
    run(gW, 3, (evs) => evs.forEach((e) => { if (e.type === 'wallSaved') saved = true; }));
    check('kill the Strep while it is at the wall (cell ' + Math.round(hurtW * 100) + '% gone) and the cell recovers: no tunnel',
      hurtW > 0.4 && hurtW < 0.8 && dugW === 0 && saved && capW.state === 'ok' && capW.hurt === 0 && gW.tunnels.length === 0);

    // healing pushes stragglers back out of the nearer end
    const g2 = bare(14);
    Enemies.spawn(g2, 'strep', site.dA - 5, { hpMul: 1 });
    run(g2, R.wallCapTime + site.len / CTD.ENEMIES.strep.tunnel.digSpeed + R.tunnelOpen + 0.5);
    const tn = g2.tunnels[0];
    const late = Enemies.spawn(g2, 'tb', site.dA + 1, { hpMul: 1 });
    late.tunnel = tn; late.ts = tn.len * 0.3; // a slow one a third of the way in as it starts to close
    run(g2, 20);
    check('a pathogen caught in the first half is pushed back out of the mouth', !late.tunnel && late.d > site.dA && late.d < site.dA + 500 && g2.tunnels.length === 0);

    // kill the digger: the tunnel collapses and the followers are sent back
    const g3 = bare(14);
    const d3 = Enemies.spawn(g3, 'strep', site.dA - 5, { hpMul: 1 });
    const f3 = Enemies.spawn(g3, 'tb', site.dA + 1, { hpMul: 1 });
    run(g3, R.wallCapTime + 2);
    f3.tunnel = g3.tunnels[0]; f3.ts = 5;
    run(g3, 1);
    d3.dead = true;
    let collapsed = false;
    run(g3, 12, (evs) => evs.forEach((e) => { if (e.type === 'tunnelCollapse') collapsed = true; }));
    check('killing the digger collapses an unfinished tunnel and sends followers back', collapsed && g3.tunnels.length === 0 && !f3.tunnel && Math.abs(f3.d - site.dA) < 400);
  });
})();

console.log('\nAntibiotics and resistance');
(function () {
  const R = CTD.RULES;
  const cls = Game.create({ seed: 15 });
  cls.inWave = true; cls.atp = 9999;
  check('Class mode: antibiotics are locked until wave ' + R.bacteriaWave, !Game.useAbx(cls) && (cls.wave = R.bacteriaWave, Game.useAbx(cls)));

  const g = Game.create({ seed: 15, mode: 'freeplay' });
  g.inWave = true; g.queue = [{ t: 9999, type: 'common' }]; g.atp = 99999;
  const freeze = ['staph', 'tb', 'common', 'cell_common'].map((t) => [CTD.ENEMIES[t], CTD.ENEMIES[t].speed]);
  freeze.forEach((p) => { p[0].speed = 0; });
  try {
    const staph = Enemies.spawn(g, 'staph', 300, { hpMul: 1 });
    const tb = Enemies.spawn(g, 'tb', 500, { hpMul: 1 });
    staph.hp = staph.maxHp = tb.hp = tb.maxHp = 1e6; // so they live through four doses
    const virus = Enemies.spawn(g, 'common', 700, { hpMul: 100 });
    const cell = Enemies.spawn(g, 'cell_common', 900, { hpMul: 100 });
    cell.shedT = 9999;
    const doses = [];
    for (let i = 0; i < 4; i++) {
      const before = staph.hp, beforeTb = tb.hp;
      g.abxCd = 0;
      Game.useAbx(g);
      run(g, R.abxTime + 0.2);
      doses.push({ staph: before - staph.hp, tb: beforeTb - tb.hp });
    }
    check('a dose does ' + R.abxDamage + ' damage to each bacterium and nothing to viruses or infected cells',
      Math.abs(doses[0].staph - R.abxDamage) < 1 && Math.abs(doses[0].tb - R.abxDamage) < 1 && virus.hp === virus.maxHp && cell.hp === cell.maxHp);
    check('each dose does less: Staph ' + doses.map((d) => Math.round(d.staph)).join(' -> '),
      doses[1].staph < doses[0].staph && doses[2].staph < doses[1].staph && doses[3].staph < doses[2].staph);
    check('TB becomes resistant fastest: ' + doses.map((d) => Math.round(d.tb)).join(' -> ') + ', capped at ' + R.resistMax * 100 + '%',
      doses[1].tb / doses[0].tb < doses[1].staph / doses[0].staph && Game.resistance(g, 'tb') === R.resistMax);
    check('species the dose never reached gain nothing', Game.resistance(g, 'ecoli') === 0 && Game.resistance(g, 'strep') === 0);
    const was = Game.resistance(g, 'staph');
    g.enemies.forEach((e) => { e.dead = true; });
    g.queue = [];
    run(g, 0.1);
    check('resistance fades slowly: ' + Math.round(was * 100) + '% -> ' + Math.round(Game.resistance(g, 'staph') * 100) + '% after one wave',
      !g.inWave && Math.abs(was - Game.resistance(g, 'staph') - R.resistDecay) < 1e-9);
  } finally {
    freeze.forEach((p) => { p[0].speed = p[1]; });
  }
})();

console.log('\nPlague: needle and cloud');
(function () {
  const P = CTD.ENEMIES.plague;
  function scene(chance, hpMul) {
    const g = bare(16);
    const boss = Enemies.spawn(g, 'plague', 600, { hpMul: hpMul });
    const mac = put(g, 'macrophage', boss.x + 50, boss.y + 50);
    return { g, boss, mac };
  }
  hold(P.needle, 'chance', 1, () => hold(P.cloud, 'first', 999, () => {
    const a = scene(1, 1000);
    let stabs = 0;
    run(a.g, 2.5, (evs) => evs.forEach((e) => { if (e.type === 'stab') stabs++; }));
    const d0 = a.boss.d, hp0 = a.mac.hp, bossHp = a.boss.hp;
    run(a.g, 3);
    const drained = a.mac.hp;
    check('it stabs a cell in reach, stops moving, and drains it (' + Math.round(hp0 - a.mac.hp) + ' health in 3 s)',
      stabs === 1 && a.boss.stab === a.mac && a.boss.d === d0 && Math.abs(hp0 - a.mac.hp - P.needle.dps * 3) < 0.5);
    check('the stabbed cell is paralysed: it does no damage', a.boss.hp === bossHp);
    a.boss.dead = true;
    run(a.g, 6);
    check('killing the plague frees the cell, and it recovers (' + Math.round(drained) + ' -> ' + Math.round(a.mac.hp) + ' health)', !a.mac.stabbedBy && a.mac.hp > drained + 10 && a.g.towers.includes(a.mac));

    const b = scene(1, 1000);
    let lost = null;
    run(b.g, 15, (evs) => evs.forEach((e) => { if (e.type === 'cellLost') lost = e; }));
    const d1 = b.boss.d;
    run(b.g, 2);
    check('left alone, the cell dies on the needle and the plague moves on', lost && lost.by === 'needle' && !b.g.towers.includes(b.mac) && !b.boss.stab && b.boss.d > d1);

    const c = scene(1, 1000);
    run(c.g, 2.5);
    const refund = Game.sellValue(c.mac);
    Game.sell(c.g, c.mac);
    run(c.g, 0.5);
    check('selling the stabbed cell also gets it off the needle', refund > 0 && !c.boss.stab);
  }));

  hold(P.needle, 'chance', 0, () => hold(P.cloud, 'first', 0.1, () => hold(P, 'speed', 0, () => {
    const g = bare(16);
    const boss = Enemies.spawn(g, 'plague', 600, { hpMul: 1000 });
    const inside = put(g, 'macrophage', boss.x + 50, boss.y + 50);
    const outside = put(g, 'macrophage', boss.x + 30, boss.y + P.cloud.radius + 60);
    const dcIn = put(g, 'dc', boss.x - 60, boss.y - 50);
    const dcOut = put(g, 'dc', boss.x - 30, boss.y - P.cloud.radius - 35);
    let clouds = 0;
    run(g, 1, (evs) => evs.forEach((e) => { if (e.type === 'cloud') clouds++; }));
    check('it leaves a cloud; cells inside are suppressed, cells outside are not', clouds === 1 && inside.sup === P.cloud && dcIn.sup === P.cloud && !outside.sup && !dcOut.sup);
    const hp = boss.hp;
    Enemies.damage(g, boss, 10, { kind: 'cyto', tower: inside });
    const weak = hp - boss.hp;
    Enemies.damage(g, boss, 10, { kind: 'cyto', tower: outside });
    check('a suppressed cell does ' + weak + ' of 10 damage', weak === 10 * P.cloud.damage && hp - boss.hp - weak === 10);
    const s0 = [dcIn.samples.plague || 0, dcOut.samples.plague || 0], cd0 = (inside.cd = 5, outside.cd = 5);
    run(g, 2);
    const gainIn = dcIn.samples.plague - s0[0], gainOut = dcOut.samples.plague - s0[1];
    check('it samples antigen at ' + Math.round((gainIn / gainOut) * 100) + '% speed and recovers between attacks at ' + Math.round(((cd0 - inside.cd) / (cd0 - outside.cd)) * 100) + '% speed',
      Math.abs(gainIn / gainOut - P.cloud.present) < 0.02 && Math.abs((cd0 - inside.cd) / (cd0 - outside.cd) - P.cloud.rate) < 0.02);
    run(g, P.cloud.time);
    hold(P.cloud, 'every', 999, () => { boss.cloudT = 999; run(g, P.cloud.time); });
    check('the cloud wears off', g.clouds.length === 0 && !inside.sup);
  })));
})();

console.log('\nClass mode: the bacteria waves');
(function () {
  const R = CTD.RULES, B = CTD.TEXT.briefings;
  const first = {};
  for (let n = 1; n <= R.classWaves; n++) {
    Object.keys(CTD.Waves.summary(CTD.Waves.get('class', n, 1))).forEach((t) => { if (!first[t]) first[t] = n; });
  }
  const intro = CTD.BACTERIA_ORDER.map((a) => a + ' wave ' + first[a]);
  check('no bacteria before wave ' + R.bacteriaWave + '; then one new species a wave (' + intro.join(', ') + ')',
    CTD.BACTERIA_ORDER.every((a) => first[a] >= R.bacteriaWave) && new Set(CTD.BACTERIA_ORDER.map((a) => first[a])).size === CTD.BACTERIA_ORDER.length);
  check('each is introduced by a briefing card before the wave it first appears in', CTD.BACTERIA_ORDER.every((a) =>
    (B[first[a]] || []).some((c) => c.art[0] === 'enemy' && c.art[1] === a)));
  check('antibiotics are introduced with the first bacteria', (B[R.bacteriaWave] || []).some((c) => c.art[0] === 'abx'));
  check('every bacterium and the antibiotics have an encyclopedia entry',
    ['Staph aureus', 'E. coli', 'Strep', 'Tuberculosis', 'Plague', 'Antibiotics and resistance', 'Bacteria vs. viruses'].every((t) => CTD.TEXT.encyclopedia.some((e) => e.title === t && e.versus)));
  const g = Game.create();
  g.wave = 20; g.atp = 9999;
  check('TB is the only bacterium with a vaccine', Game.buyVaccine(g, 'tb') && ['staph', 'ecoli', 'strep', 'plague'].every((a) => !Game.buyVaccine(g, a)));
})();

// ---------------------------------------------------------------- parasites
function level(t, track, lv) { // set an upgrade level directly
  t.levels[track] = lv;
  CTD.Towers.recalc(t);
}

console.log('\nMast cell');
(function () {
  const M = CTD.TOWERS.mast.stats;
  hold(CTD.ENEMIES.staph, 'speed', 0, () => hold(CTD.ENEMIES.worm, 'speed', 0, () => {
    const g = bare(21);
    const group = [0, 1, 2, 3].map((i) => Enemies.spawn(g, 'staph', 600 + i * 6, { hpMul: 100 }));
    const spot = spotByPath(g, 'mast', 606, 1);
    const mast = put(g, 'mast', spot.x, spot.y);
    let bursts = 0, arrived = 0, squadNets = 0, burstAt = -1, lastNet = -1;
    run(g, 8, (evs, t) => evs.forEach((e) => {
      if (e.type === 'degranulate') { bursts++; burstAt = t; }
      if (e.type === 'squadArrive') arrived++;
      if (e.type === 'net' && e.squad) { squadNets++; lastNet = t; }
    }));
    const each = group.map((e) => Math.round(e.maxHp - e.hp));
    check('it charges a group and bursts once, then it is gone (single use)', bursts === 1 && !g.towers.includes(mast) && g.units.length === 0);
    check('it calls in ' + M.squad + ' neutrophils, whose nets land ' + (lastNet - burstAt).toFixed(1) + ' s after the burst', arrived === M.squad && squadNets === M.squad && lastNet > burstAt + M.squadDelay);
    check('everything in the blast takes the burst and then the nets (' + each[0] + ' each: ' + M.damage + ' + ' + M.squad + ' x ' + M.squadDamage + ' x 3 for bacteria)',
      each.every((d) => d === M.damage + M.squad * M.squadDamage * CTD.TOWERS.neutrophil.stats.vsBacteria));

    const g2 = bare(21);
    const worm = Enemies.spawn(g2, 'worm', 600, { hpMul: 1 });
    const lone = spotByPath(g2, 'neutrophil', 600, -1);
    const neut = put(g2, 'neutrophil', lone.x, lone.y);
    run(g2, 3);
    check('a neutrophil does not charge a worm on its own', g2.towers.includes(neut) && worm.hp === worm.maxHp);
    neut.dead = true;
    const s2 = spotByPath(g2, 'mast', 600, 1);
    put(g2, 'mast', s2.x, s2.y);
    let marks = 0;
    run(g2, 8, (evs) => evs.forEach((e) => { if (e.type === 'marked') marks++; }));
    check('a mast cell does: its burst does ' + M.vsParasite + ' times the damage to the worm (' + Math.round(worm.maxHp - worm.hp) + ' with the squad) and marks it',
      marks === 1 && worm.marked && worm.maxHp - worm.hp === M.damage * M.vsParasite + M.squad * M.squadDamage);
  }));
})();

console.log('\nParasitic worm');
(function () {
  const W = CTD.ENEMIES.worm;
  hold(W, 'speed', 0, () => {
    const g = Game.create({ seed: 22, mode: 'freeplay' });
    g.inWave = true; g.queue = [{ t: 9999, type: 'common' }]; g.atp = 9999;
    const worm = Enemies.spawn(g, 'worm', 600, { hpMul: 1 });
    const mac = put(g, 'macrophage', worm.x + 40, worm.y + 40);
    const nk = put(g, 'nk', worm.x - 50, worm.y + 40);
    const h = put(g, 'helperT', worm.x, worm.y + 90);
    const kt = put(g, 'killerT', worm.x - 30, worm.y + 70);
    kt.learned.worm = h.active.worm = true;
    let shots = 0, bites = 0;
    run(g, 5, (evs) => evs.forEach((e) => { if (e.type === 'granules' || e.type === 'rail') shots++; if (e.type === 'gulp') bites++; }));
    const bitten = worm.maxHp - worm.hp, perBite = bitten / bites;
    check('a macrophage cannot swallow it, only bite: ' + perBite.toFixed(1) + ' damage a bite instead of ' + Math.round(mac.s.damage * (1 + mac.boost)),
      bites > 0 && Math.abs(perBite - mac.s.damage * (1 + mac.boost) * W.armor) < 0.01);
    check('NK and killer T-cells leave it alone', shots === 0 && !kt.lock);
    g.towers = g.towers.filter((t) => t !== mac);
    run(g, 1);
    const hpA = worm.hp;
    Enemies.damage(g, worm, 100, { kind: 'antibody', tower: null });
    const ordinary = Math.round((hpA - worm.hp) * 100) / 100, hpB = worm.hp;
    Enemies.damage(g, worm, 100, { kind: 'innate', tower: null, parasite: true });
    const special = Math.round((hpB - worm.hp) * 100) / 100;
    check('an ordinary attack does ' + ordinary + ' of 100 damage to it; one made for parasites does ' + special, ordinary === 100 * W.armor && special === 100);
    const before = worm.hp;
    Game.useAbx(g);
    run(g, CTD.RULES.abxTime + 0.5);
    check('antibiotics do nothing to it, and there is no vaccine', worm.hp === before && !Game.resistance(g, 'worm') && (g.inWave = false, !Game.buyVaccine(g, 'worm')));
    check('it is tougher than anything else (' + W.hp + ' health) and too big for a Strep tunnel', Object.keys(CTD.ENEMIES).every((k) => CTD.ENEMIES[k].hp <= W.hp) && W.boss);
  });
})();

console.log('\nEosinophil: granules');
(function () {
  const S = CTD.TOWERS.eosinophil.stats;
  const g = bare(23);
  const spot = spotByPath(g, 'eosinophil', 600, 1);
  const eo = put(g, 'eosinophil', spot.x, spot.y);
  g.inWave = false;
  run(g, 10);
  check('it tosses granules between waves too (' + g.granules.length + ' in 10 s)', g.granules.length >= 3 && g.granules.length < S.stock);
  g.inWave = true;
  run(g, S.tossEvery * S.stock + 20);
  const inReach = g.granules.every((m) => m.down && CTD.dist(m.x, m.y, eo.x, eo.y) <= S.range + 14);
  check('it lays them on the vessel in its range, and stops at ' + S.stock, g.granules.length === S.stock && eo.granules === S.stock && inReach);
  g.queue = [];
  run(g, 0.2);
  check('they stay when the wave ends', !g.inWave && g.granules.length === S.stock);
  const first = Math.min.apply(null, g.granules.map((m) => m.d)), last = Math.max.apply(null, g.granules.map((m) => m.d));
  const cell = Enemies.spawn(g, 'cell_common', first - 30, { hpMul: 100 });
  cell.shedT = 9999;
  run(g, (last - first + 80) / CTD.ENEMIES.cell_common.speed);
  check('an infected cell rolls over them unharmed', cell.d > last && cell.hp === cell.maxHp && g.granules.length === S.stock);
  cell.dead = true;
  eo.s.stock = 0; // stop it restocking, to count what one pass uses
  const staph = Enemies.spawn(g, 'staph', first - 30, { hpMul: 100 });
  run(g, (last - first + 80) / CTD.ENEMIES.staph.speed);
  check('a bacterium sets off each one it runs over (' + S.stock + ' x ' + S.granuleDamage + ' damage) and uses them up',
    g.granules.length === 0 && eo.granules === 0 && Math.round(staph.maxHp - staph.hp) === S.stock * S.granuleDamage);
  level(eo, 1, 3);
  check('Granule Factory: a granule every ' + eo.s.tossEvery.toFixed(1) + ' s instead of ' + S.tossEvery + ', and ' + eo.s.stock + ' at once', eo.s.tossEvery < S.tossEvery && eo.s.stock > S.stock);
})();

console.log('\nEosinophil: healing');
(function () {
  const R = CTD.RULES, needle = CTD.ENEMIES.plague.needle, tox = CTD.ENEMIES.staph.toxin;
  const heals = CTD.TOWERS.eosinophil.upgrades[0].set.heal;
  hold(CTD.ENEMIES.staph, 'speed', 0, () => {
    const g = bare(24);
    g.inWave = false;
    const staph = Enemies.spawn(g, 'staph', 300, { hpMul: 1000 });
    const dc = put(g, 'dc', staph.x + 45, staph.y);
    const eo = put(g, 'eosinophil', staph.x + 45, staph.y + 95); // out of the toxin's reach itself
    run(g, 5);
    const noHeal = dc.maxHp - dc.hp;
    check('without the Tissue Repair upgrade it heals nothing (' + Math.round(noHeal) + ' health lost in 5 s)', Math.abs(noHeal - tox.dps * 5) < 0.5 && eo.hp === eo.maxHp);
    level(eo, 0, 1);
    const hp1 = dc.hp;
    run(g, 5);
    check('level 1 heals ' + heals[0] + ' a second, even while the cell is under attack', Math.abs(dc.hp - hp1 - (heals[0] - tox.dps) * 5) < 0.5);
    level(eo, 0, 3);
    run(g, 10);
    check('level 3 (' + heals[2] + ' a second) brings it back to full health beside one Staph', dc.hp > dc.maxHp - 0.1);
    const eo2 = put(g, 'eosinophil', staph.x + 100, staph.y + 60);
    level(eo2, 0, 3);
    run(g, 1);
    check('two eosinophils do not add up', dc.healRate === heals[2]);
  });
  check('its best healing (' + Math.max.apply(null, heals) + ' a second) is less than the plague\'s needle takes (' + needle.dps + ')', Math.max.apply(null, heals) < needle.dps);
  hold(needle, 'chance', 1, () => hold(CTD.ENEMIES.plague.cloud, 'first', 999, () => {
    function stabbed(withHealer) {
      const g = bare(24);
      const boss = Enemies.spawn(g, 'plague', 600, { hpMul: 1000 });
      const mac = put(g, 'macrophage', boss.x + 50, boss.y + 50);
      if (withHealer) level(put(g, 'eosinophil', mac.x, mac.y + 95), 0, 3);
      let died = -1;
      run(g, 40, (evs, t) => evs.forEach((e) => { if (e.type === 'cellLost' && died < 0) died = t; }));
      return died;
    }
    const alone = stabbed(false), healed = stabbed(true);
    check('a cell on the needle still dies with a fully upgraded eosinophil beside it (after ' + healed.toFixed(0) + ' s instead of ' + alone.toFixed(0) + ' s)', alone > 0 && healed > alone + 5);
  }));
})();

console.log('\nEosinophil: tunnel repairs');
(function () {
  const R = CTD.RULES, site = Game.create().sites[0], repair = CTD.TOWERS.eosinophil.stats.repair;
  hold(CTD.ENEMIES.strep.tunnel, 'chance', 1, () => {
    function dig(withEos) {
      const g = bare(25);
      g.inWave = false;
      if (withEos) put(g, 'eosinophil', (site.ax + site.bx) / 2, (site.ay + site.by) / 2 + 60);
      Enemies.spawn(g, 'strep', site.dA - 5, { hpMul: 1000 });
      let started = -1, opened = -1, healed = -1;
      run(g, 60, (evs, t) => evs.forEach((e) => {
        if (e.type === 'tunnelStart') started = t;
        if (e.type === 'tunnelOpen') opened = t;
        if (e.type === 'tunnelHealed') healed = t;
      }));
      return { dig: opened - started, close: healed - opened };
    }
    const plain = dig(false), fixed = dig(true);
    check('a tunnel in its range takes ' + fixed.dig.toFixed(1) + ' s to dig instead of ' + plain.dig.toFixed(1) + ' s', Math.abs(fixed.dig / plain.dig - repair) < 0.1);
    check('and closes in ' + fixed.close.toFixed(1) + ' s instead of ' + plain.close.toFixed(1) + ' s', Math.abs(plain.close / fixed.close - repair) < 0.1);
  });
})();

console.log('\nEosinophil: flash-step flurry');
(function () {
  const S = CTD.TOWERS.eosinophil.stats;
  hold(CTD.ENEMIES.worm, 'speed', 0, () => hold(S, 'stock', 0, () => { // no granules: only the flurry
    const g = bare(26);
    g.inWave = false;
    const worm = Enemies.spawn(g, 'worm', 600, { hpMul: 10 });
    const spot = spotByPath(g, 'eosinophil', 600, 1), spot2 = spotByPath(g, 'eosinophil', 600, -1);
    const eo = put(g, 'eosinophil', spot.x, spot.y), eo2 = put(g, 'eosinophil', spot2.x, spot2.y);
    run(g, 5);
    check('an unmarked worm in range: it stays at its post', !eo.job && !eo2.job && worm.hp === worm.maxHp);
    function fire() {
      worm.marked = true;
      const hpStart = worm.hp;
      let armed = 0, goAt = -1, backAt = -1, hitAt = -1, early = false, away = 0, onWorm = true;
      const cuts = [];
      run(g, 8, (evs, t) => {
        evs.forEach((e) => {
          if (e.type === 'strikeArm') armed++;
          if (e.type === 'strikeGo') goAt = t;
          if (e.type === 'strikeBack') backAt = t;
          if (e.type === 'strikeHit') hitAt = t;
          if (e.type === 'strikeCut') {
            cuts.push(e);
            // every blink is onto the worm's body: between its head and its tail, and beside it
            const d = worm.d - CTD.ENEMIES.worm.length;
            let near = 1e9;
            for (let q = d; q <= worm.d; q += 4) { const p = CTD.Path.posAt(g.path, q); near = Math.min(near, CTD.dist(p.x, p.y, e.x, e.y)); }
            if (near > worm.radius + 2) onWorm = false;
          }
        });
        if (hitAt < 0 && worm.hp < hpStart) early = true;
        if (g.towers.some((c) => c.job && c.job.at)) away++;
      });
      const far = Math.max(...cuts.map((c) => CTD.dist(c.cx, c.cy, worm.x, worm.y)));
      return { armed, goAt, backAt, hitAt, early, away: away / 60, cuts, onWorm, far };
    }
    const hp0 = worm.hp, a = fire();
    check('a marked worm: it makes granules for ' + a.goAt.toFixed(1) + ' s, then flash-steps', Math.abs(a.goAt - S.armTime) < 0.1);
    check('it blinks to ' + a.cuts.length + ' places along the worm, as far as ' + Math.round(a.far) + ' px from its head',
      a.cuts.length === S.slashes && a.onWorm && a.far > CTD.ENEMIES.worm.length * 0.6 &&
      new Set(a.cuts.map((c) => Math.round(c.cx) + ',' + Math.round(c.cy))).size === S.slashes);
    check('it is away from its post for ' + a.away.toFixed(2) + ' s and back ' + (a.backAt - a.goAt).toFixed(2) + ' s after it left',
      Math.abs(a.backAt - a.goAt - S.flurry) < 0.05 && Math.abs(a.away - S.flurry) < 0.05 && !eo.job && !eo2.job);
    check('the cuts open ' + (a.hitAt - a.backAt).toFixed(2) + ' s after it is back, ' + (a.hitAt - a.goAt).toFixed(1) + ' s after it left (the rocket took 1.2 s), and not before',
      Math.abs(a.hitAt - a.backAt - S.beat) < 0.05 && Math.abs(a.hitAt - a.goAt - 1.2) < 0.05 && !a.early);
    check('the flurry does ' + Math.round(hp0 - worm.hp) + ' damage and uses up the mark', hp0 - worm.hp === S.strikeDamage && !worm.marked && !worm.claim);
    check('one mark, one flurry, even with two eosinophils in range', a.armed === 1 && (g.stats.strikes || 0) === 1);
    level(eo, 2, 3); level(eo2, 2, 3);
    const hpB = worm.hp, b = fire();
    check('Rapid Response: it is ready in ' + b.goAt.toFixed(1) + ' s', Math.abs(b.goAt - eo.s.armTime) < 0.1 && eo.s.armTime < S.armTime / 2);
    check('and makes ' + b.cuts.length + ' slashes in the same ' + (b.hitAt - b.goAt).toFixed(1) + ' s for the same ' + Math.round(hpB - worm.hp) + ' damage',
      b.cuts.length === S.slashes + 4 && Math.abs(b.hitAt - b.goAt - S.flurry - S.beat) < 0.05 && hpB - worm.hp === S.strikeDamage);
    worm.marked = true;
    worm.tagT = 99;
    const hp1 = worm.hp;
    run(g, 8);
    check('a worm tagged with antibodies takes double (' + Math.round(hp1 - worm.hp) + ')', hp1 - worm.hp === S.strikeDamage * 2);
    worm.marked = true;
    run(g, 0.5);
    const builder = eo.job ? eo : eo2;
    Game.sell(g, builder);
    run(g, 6);
    check('if the eosinophil getting ready is sold, another takes over the mark', !worm.marked && (g.stats.strikes || 0) === 4);
    // one target only: a second worm lying on top of the first, and a bacterium and a
    // virus right beside its head, are not touched
    const other = Enemies.spawn(g, 'worm', worm.d + 10, { hpMul: 10 });
    const near = Enemies.spawn(g, 'ecoli', worm.d + 20, { hpMul: 100 });
    const virus = Enemies.spawn(g, 'commonTough', worm.d + 5, { hpMul: 100 });
    hold(CTD.ENEMIES.ecoli, 'speed', 0, () => hold(CTD.ENEMIES.commonTough, 'speed', 0, () => {
      worm.marked = true;
      worm.tagT = 0;
      const w0 = worm.hp;
      run(g, 6);
      check('the flurry hits one parasite and nothing else: ' + Math.round(w0 - worm.hp) + ' to its target, ' + Math.round(other.maxHp - other.hp) +
        ' to a second worm lying on it, ' + Math.round(near.maxHp - near.hp) + ' to a bacterium and ' + Math.round(virus.maxHp - virus.hp) + ' to a virus beside its head',
        w0 - worm.hp === S.strikeDamage && other.hp === other.maxHp && near.hp === near.maxHp && virus.hp === virus.maxHp);
    }));
  }));
  // two marked worms in range of one eosinophil: it readies the second during the first flurry
  hold(CTD.ENEMIES.worm, 'speed', 0, () => hold(S, 'stock', 0, () => {
    const g = bare(27);
    g.inWave = false;
    const w1 = Enemies.spawn(g, 'worm', 600, { hpMul: 10 }), w2 = Enemies.spawn(g, 'worm', 640, { hpMul: 10 });
    const spot = spotByPath(g, 'eosinophil', 620, 1);
    put(g, 'eosinophil', spot.x, spot.y);
    w1.marked = w2.marked = true;
    const go = [], hit = [];
    run(g, 10, (evs, t) => evs.forEach((e) => { if (e.type === 'strikeGo') go.push(t); if (e.type === 'strikeHit') hit.push(t); }));
    check('two marked worms: the second flurry starts ' + (go[1] - go[0]).toFixed(1) + ' s after the first (as the rockets did), and both land',
      go.length === 2 && hit.length === 2 && Math.abs(go[1] - go[0] - S.armTime) < 0.1 && !w1.marked && !w2.marked && !w1.claim && !w2.claim);
  }));
})();

console.log('\nEosinophil: plasma cell support');
(function () {
  hold(CTD.ENEMIES.staph, 'speed', 0, () => {
    function rate(plasma, withEos) {
      const g = bare(27);
      g.inWave = false;
      const staph = Enemies.spawn(g, 'staph', 600, { hpMul: 100000 });
      const b = put(g, 'bcell', staph.x + 60, staph.y + 60);
      const h = put(g, 'helperT', staph.x + 60, staph.y + 120);
      b.learned.staph = h.active.staph = true;
      if (plasma) level(b, 3, 1);
      if (withEos) level(put(g, 'eosinophil', staph.x + 120, staph.y + 60), 3, 3);
      let n = 0;
      run(g, 20, (evs) => evs.forEach((e) => { if (e.type === 'antibody') n++; }));
      return n;
    }
    const boost = CTD.TOWERS.eosinophil.upgrades[3].set.plasma[2];
    const plain = rate(true, false), helped = rate(true, true), bcell = rate(false, false), bcellEos = rate(false, true);
    check('a plasma cell in its range fires ' + Math.round((helped / plain - 1) * 100) + '% faster (' + plain + ' -> ' + helped + ' antibodies in 20 s)', Math.abs(helped / plain - (1 + boost)) < 0.1); // the sim's 1/60 s step rounds the firing interval
    check('an ordinary B cell gets nothing from it (' + bcell + ' -> ' + bcellEos + ')', bcell === bcellEos);
  });
})();

console.log('\nClass mode: the parasite waves');
(function () {
  const R = CTD.RULES, B = CTD.TEXT.briefings;
  let first = 0;
  for (let n = 1; n <= R.classWaves && !first; n++) if (CTD.Waves.summary(CTD.Waves.get('class', n, 1)).worm) first = n;
  const g = Game.create();
  g.atp = 9999;
  const spot = spotByPath(g, 'mast', 600, 1);
  g.wave = R.parasiteWave - 2;
  const early = Game.place(g, 'mast', spot.x, spot.y) || Game.place(g, 'eosinophil', spot.x, spot.y);
  g.wave = R.parasiteWave - 1;
  check('mast cells and eosinophils unlock with the first worm, on wave ' + first, first === R.parasiteWave && !early && !!Game.place(g, 'eosinophil', spot.x, spot.y) && Game.unlocked(g, 'mast'));
  check('the worm and both new cells are introduced by briefing cards before that wave', [['enemy', 'worm'], ['tower', 'mast'], ['tower', 'eosinophil']].every((a) =>
    (B[first] || []).some((c) => c.art[0] === a[0] && c.art[1] === a[1])));
  check('each has an encyclopedia entry with a "Game vs. real life" note',
    ['Mast Cell', 'Eosinophil', 'Parasitic worm'].every((t) => CTD.TEXT.encyclopedia.some((e) => e.title === t && e.versus)));
  check('the last scripted wave (' + R.classWaves + ') has a briefing, and every cell and upgrade has its text',
    !!B[R.classWaves] && CTD.TOWER_ORDER.every((t) => CTD.TEXT.towers[t] && CTD.TOWERS[t].upgrades.every((u) => CTD.TEXT.upgrades[t][u.key])));
})();

console.log('\nDeveloper mode');
(function () {
  const normal = Game.create({ seed: 2 });
  const g = Game.create({ seed: 2, dev: true });
  check('normal class game: adaptive cells and HIV medicine start locked', !Game.unlocked(normal, 'killerT') && !Game.artUnlocked(normal));
  check('developer mode unlocks every cell and HIV medicine from wave 1',
    CTD.TOWER_ORDER.every((t) => Game.unlocked(g, t)) && Game.artUnlocked(g));
  const types = Object.keys(CTD.ENEMIES);
  types.forEach((t) => Game.devSpawn(g, t, 2, 3));
  {
    // "in a wave", on and off, without starting one
    const h = Game.create({ mode: 'class', seed: 5 });
    const atp0 = h.atp;
    let evs = 0;
    Game.devHold(h, true);
    for (let i = 0; i < 600; i++) { Game.step(h, DT); h.events.forEach((e) => { if (e.type === 'waveStart' || e.type === 'waveEnd') evs++; }); h.events.length = 0; }
    check('developer mode: "in wave" on puts the game in a wave without starting one, and it does not end (wave ' + h.wave + ', nothing spawned)',
      h.inWave && h.sham && h.wave === 0 && h.enemies.length === 0 && evs === 0);
    Game.devHold(h, false);
    check('...off: it stops, with no bonus and no wave counted', !h.inWave && !h.sham && h.wave === 0 && h.atp === atp0);
    Game.devHold(h, true);
    const started = Game.startWave(h);
    let ended = false;
    h.events.length = 0;
    h.queue = [];
    for (let i = 0; i < 300; i++) { Game.step(h, DT); h.events.forEach((e) => { if (e.type === 'waveEnd') ended = true; }); h.events.length = 0; }
    const heldOpen = h.inWave && !ended;
    Game.devHold(h, false);
    for (let i = 0; i < 5; i++) { Game.step(h, DT); h.events.forEach((e) => { if (e.type === 'waveEnd') ended = true; }); h.events.length = 0; }
    check('...a real wave can be started over it and is kept from ending until it is off; then it ends as usual', started && h.wave === 1 && heldOpen && ended && !h.inWave && h.atp > atp0);
  }
  // (a tumor cell is not an invader in the vessel: asking for two starts a tumor and makes it divide once)
  check('it can spawn every enemy type (' + types.length + ' types), at a chosen strength',
    g.enemies.length === (types.length - 1) * 2 && g.enemies.every((e) => e.maxHp === e.def.hp * 3) && !!g.tumor && g.tumor.cells.length === 2);
  for (let i = 0; i < 120; i++) { Game.step(g, DT); g.events.length = 0; }
  check('spawned enemies move down the vessel outside a wave', g.enemies.some((e) => e.d > 50));
})();

console.log('\nVessel wall cells');
(function () {
  const R = CTD.RULES, len0 = Game.create({ seed: 1 }).path.length;
  const wave = (n) => ({ hp: 1, g: [] });
  function quiet(seed, atWave) { // a game in an open, empty wave
    const g = bare(seed);
    g.wave = atWave === undefined ? R.wallWave : atWave;
    return g;
  }
  function infectAt(g, d) { // send a virus into the wall about d along the vessel
    const v = Enemies.spawn(g, 'common', d - 30, { hpMul: 1 });
    v.homing = d;
    run(g, 2);
    return g.enemies.find((e) => e.wallCell && !e.dead);
  }
  function nextWave(g) { // an empty wave, held open
    g.queue = [];
    g.enemies.forEach((e) => { if (!e.wallCell) e.dead = true; });
    run(g, 0.1);
    const get = CTD.Waves.get;
    CTD.Waves.get = wave;
    try { Game.startWave(g); } finally { CTD.Waves.get = get; }
    g.queue = g.queue.filter((q) => q.type !== 'toxo').concat([{ t: 9999, type: 'common' }]);
  }

  // layout
  const g0 = bare(31), W = g0.wall;
  let closest = 1e9, inside = 0;
  for (let i = 0; i < W.length; i++) {
    if (Path.nearest(g0.path, W[i].x, W[i].y).dist < CTD.MAP.vesselHalfWidth - 1) inside++;
    for (let j = i + 1; j < W.length; j++) closest = Math.min(closest, CTD.dist(W[i].x, W[i].y, W[j].x, W[j].y));
  }
  const left = W.filter((c) => c.side < 0).length;
  check(W.length + ' wall cells line the vessel (' + left + ' on one side, ' + (W.length - left) + ' on the other), ' + closest.toFixed(0) + ' px apart at the closest, none in the bloodstream',
    W.length > 150 && Math.abs(left - W.length / 2) < W.length * 0.08 && closest > 15 && inside === 0);
  check('a cell can still be placed right beside the vessel', !!spotByPath(g0, 'macrophage', 600, 1));

  // when, and how often
  const cls = Game.create({ seed: 1 }), fp = Game.create({ seed: 1, mode: 'freeplay' });
  const at = (g, w) => { g.wave = w; return CTD.Wall.chance(g); };
  check('no virus can infect a wall cell before wave ' + R.wallWave + ' (Freeplay: ' + R.wallWaveFreeplay + '); then ' + (R.wallChance * 100) + '% of them, at most ' + (R.wallChanceMax * 100) + '%',
    at(cls, R.wallWave - 1) === 0 && at(cls, R.wallWave) === R.wallChance && at(cls, 60) === R.wallChanceMax &&
    at(fp, R.wallWaveFreeplay - 1) === 0 && at(fp, R.wallWaveFreeplay) === R.wallChance);
  const gA = quiet(32, R.wallWave - 1);
  for (let i = 0; i < 500; i++) Enemies.spawn(gA, i % 2 ? 'common' : 'stealth', 0);
  const gB = quiet(32, R.wallWave + 4), pB = CTD.Wall.chance(gB);
  for (let i = 0; i < 3000; i++) Enemies.spawn(gB, i % 3 === 0 ? 'hiv' : i % 3 === 1 ? 'common' : 'ecoli', 0);
  const marked = gB.enemies.filter((e) => e.homing), share = marked.length / 1000;
  check('before that wave no virus is headed for the wall; after it ' + (share * 100).toFixed(1) + '% of common viruses are (chance ' + (pB * 100).toFixed(1) + '%), and no HIV or bacteria',
    gA.enemies.every((e) => !e.homing) && Math.abs(share - pB) < 0.02 && marked.every((e) => e.type === 'common') &&
    marked.every((e) => e.homing > 50 && e.homing < len0 - 100));

  // a virus gets in
  const g = quiet(33), atp0 = g.atp, hp0 = g.health;
  const cell = infectAt(g, 700);
  check('a virus that reaches its wall cell goes in: no reward, nothing leaks, and the cell is now an infected cell',
    !!cell && cell.kind === 'cell' && cell.wallCell.state === 'inf' && Math.abs(cell.wallCell.d - 700) < 30 &&
    !g.enemies.some((e) => e.type === 'common') && g.atp === atp0 && g.health === hp0 && g.stats.wallInfected === 1);
  const x0 = cell.x, y0 = cell.y;
  run(g, 5);
  check('it stays in the wall, holding ' + cell.load + ' viruses', cell.x === x0 && cell.y === y0 && cell.load === R.wallLoad[0] &&
    Path.nearest(g.path, cell.x, cell.y).dist > CTD.MAP.vesselHalfWidth);
  g.queue = [];
  run(g, 0.2);
  check('it does not hold up the end of the wave', !g.inWave && !cell.dead);
  nextWave(g);
  const l1 = cell.load;
  nextWave(g);
  const l2 = cell.load;
  check('it holds more viruses each wave: ' + R.wallLoad[0] + ', ' + l1 + ', ' + l2, l1 === R.wallLoad[1] && l2 === R.wallLoad[2] && !cell.dead);
  nextWave(g);
  let burstAt = -1, out = 0, healed = -1;
  const atp1 = g.atp;
  run(g, 14, (evs, t) => evs.forEach((e) => { if (e.type === 'wallLyse') { burstAt = t; out = e.count; } }));
  const loose = g.enemies.filter((e) => e.type === 'common' && !e.dead).length;
  const hole = cell.wallCell;
  check('in the wave after that it bursts by itself (' + burstAt.toFixed(1) + ' s in): ' + loose + ' viruses loose, no reward, and a gap in the wall',
    burstAt > 2 && burstAt < 12 && out === R.wallLyse && loose === R.wallLyse && cell.dead && hole.state === 'gap' && hole.messy &&
    g.atp === atp1 && g.stats.wallLysed === 1 && g.stats.bursts === 0);
  g.enemies.forEach((e) => { e.dead = true; });
  run(g, R.wallRegrow, (evs, t) => evs.forEach((e) => { if (e.type === 'wallRegrow' && healed < 0) healed = t + 14 - burstAt; }));
  check('the cell next to it divides and fills the gap ' + healed.toFixed(0) + ' s after the burst', hole.state === 'ok' && Math.abs(healed - R.wallRegrow) < 1);

  // treated like any infected cell
  const gN = quiet(34), cN = infectAt(gN, 700);
  put(gN, 'nk', cN.x + 50, cN.y);
  let clean = 0, born = 0;
  const n0 = gN.atp;
  run(gN, 8, (evs) => evs.forEach((e) => { if (e.type === 'clean') clean++; if (e.type === 'shed' || e.type === 'burst') born++; }));
  check('an NK cell kills it cleanly: no viruses, +' + (gN.atp - n0) + ' ATP', cN.dead && clean === 1 && born === 0 &&
    !gN.enemies.some((e) => e.kind === 'virus') && gN.atp - n0 === CTD.ENEMIES.wall_common.reward + CTD.ENEMIES.wall_common.cleanBonus);
  const holeN = cN.wallCell, wasGap = holeN.state === 'gap' && !holeN.messy;
  run(gN, R.wallRegrowClean + 1);
  check('a cleanly killed wall cell is replaced within ' + R.wallRegrowClean + ' s', wasGap && holeN.state === 'ok');
  const gM = quiet(35), cM = infectAt(gM, 700);
  gM.wave = R.wallWave - 1; // the freed viruses are not to go back into the wall
  cM.load = 5;
  put(gM, 'macrophage', cM.x + 40, cM.y);
  let freed = 0, bursts = 0;
  run(gM, 0.05);
  const before = gM.nextId;
  for (let i = 0; i < 1200 && !cM.dead; i++) { Game.step(gM, DT); gM.events.forEach((e) => { if (e.type === 'burst') bursts++; }); gM.events.length = 0; }
  freed = gM.nextId - before;
  check('a macrophage that chews it open sets free the ' + freed + ' viruses inside', cM.dead && bursts === 1 && freed === 5 && cM.wallCell.messy !== false && gM.stats.bursts === 1);
  const gK = quiet(36), cK = infectAt(gK, 700);
  const kt = put(gK, 'killerT', cK.x + 60, cK.y);
  kt.known = kt.known || {};
  gK.vaccine.common = 99; // trained
  run(gK, 12);
  check('a trained killer T-cell kills it cleanly too', cK.dead && gK.stats.cleanKills === 1 && gK.stats.bursts === 0);

  // no more than wallMax at once
  const gC = quiet(37);
  for (let i = 0; i < R.wallMax + 3; i++) infectAt(gC, 400 + i * 90);
  check('at most ' + R.wallMax + ' wall cells are infected at once; later viruses just carry on',
    CTD.Wall.count(gC, 'inf') === R.wallMax && gC.enemies.filter((e) => e.type === 'common' && !e.dead).length === 3);

  // Strep and a gap
  hold(CTD.ENEMIES.strep.tunnel, 'chance', 0, () => {
    const gS = quiet(38), c = gS.wall.find((w) => w.site && !w.cap && gS.sites.every((s) => Math.abs(w.d - s.dA) > 90));
    const s1 = Enemies.spawn(gS, 'strep', c.d - 20);
    run(gS, 2);
    const ignored = gS.tunnels.length === 0 && !s1.tunnel;
    c.state = 'gap'; c.messy = true; c.t = 999;
    const s2 = Enemies.spawn(gS, 'strep', c.d - 20);
    let opened = 0;
    run(gS, 1.5, (evs) => evs.forEach((e) => { if (e.type === 'tunnelOpen') opened++; }));
    const tn = gS.tunnels[0];
    check('a Strep that is not going to dig walks past a healthy wall, but goes straight through a gap where a cell burst: the tunnel is open at once',
      ignored && !!tn && tn.state === 'open' && tn.dug === tn.len && s2.tunnel === tn && opened === 1 && gS.stats.tunnelsThrough === 1);
    check('that tunnel starts at the burst cell and ends at another whole wall cell, which it breaks out through',
      tn.ax === c.x && tn.ay === c.y && tn.capA === c.id && gS.wall[tn.capB].x === tn.bx && gS.wall[tn.capB].y === tn.by && gS.wall[tn.capB].state === 'gap' && gS.wall[tn.capB].hold === tn.id);
    const gS2 = quiet(38), site = gS2.sites[0], capCell = gS2.wall[site.capA];
    capCell.state = 'gap'; capCell.messy = true; capCell.t = 999;
    const s3 = Enemies.spawn(gS2, 'strep', site.dA - 20);
    run(gS2, 1.5);
    check('if the wall cell at one of the usual weak spots has burst, that tunnel opens at once as well', gS2.tunnels.length === 1 && gS2.tunnels[0].state === 'open' && !!s3.tunnel);
    const gS4 = quiet(38);
    for (let i = 0; i < 40; i++) infectAt(gS4, gS4.sites[0].dA - 60 + i * 3);
    check('viruses never move into the wall cells at the ends of a weak spot', gS4.wall.filter((w) => w.cap).every((w) => w.state === 'ok'));
    const gS3 = quiet(38), c3 = gS3.wall.find((w) => w.id === c.id);
    c3.state = 'gap'; c3.messy = false; c3.t = 999;
    Enemies.spawn(gS3, 'strep', c3.d - 20);
    run(gS3, 2);
    check('the gap left by a clean kill does not let Strep through', gS3.tunnels.length === 0);
    const noWay = gS.wall.filter((w) => !w.site).length;
    check(gS.wall.filter((w) => w.site).length + ' of the ' + gS.wall.length + ' wall cells have a shortcut behind them; a gap anywhere else leads nowhere', noWay > gS.wall.length / 2 && noWay < gS.wall.length);
  });

  // eosinophil
  const gE = quiet(39), cE = gE.wall.find((w) => Math.abs(w.d - 700) < 15);
  cE.state = 'gap'; cE.messy = true; cE.t = R.wallRegrow;
  const spot = spotByPath(gE, 'eosinophil', 700, cE.side);
  put(gE, 'eosinophil', spot.x, spot.y);
  let fixedAt = -1;
  run(gE, R.wallRegrow, (evs, t) => evs.forEach((e) => { if (e.type === 'wallRegrow') fixedAt = t; }));
  check('with an eosinophil in reach the gap is filled in ' + fixedAt.toFixed(0) + ' s instead of ' + R.wallRegrow,
    Math.abs(fixedAt - R.wallRegrow / CTD.TOWERS.eosinophil.stats.repair) < 1);
})();

console.log('\nToxoplasma');
(function () {
  const R = CTD.RULES, T = CTD.ENEMIES.toxo;
  const g = bare(41), atp0 = g.atp, hp0 = g.health;
  const cat = Enemies.spawn(g, 'toxo', 0);
  const goal = cat.homing;
  let told = 0;
  run(g, 0.1, (evs) => evs.forEach((e) => { if (e.type === 'toxo') told++; }));
  const fastest = Math.max(...Object.keys(CTD.ENEMIES).filter((k) => k !== 'toxo').map((k) => CTD.ENEMIES[k].speed));
  check('it runs faster than anything else (' + T.speed + ' px/s; the fastest virus does ' + fastest + ')', T.speed > fastest);
  let settled = -1;
  run(g, 30, (evs, t) => evs.forEach((e) => { if (e.type === 'toxoSettle') settled = t; }));
  const cyst = g.wall.find((c) => c.state === 'cyst');
  check('left alone it slips into a wall cell ' + Math.round(100 * (cyst ? cyst.d : 0) / g.path.length) + '% of the way along and goes to sleep: no harm, no reward',
    cat.dead && !!cyst && Math.abs(cyst.d - goal) < 45 && goal >= g.path.length * T.settle.from && goal <= g.path.length * T.settle.to &&
    g.health === hp0 && g.atp === atp0 && g.stats.leaks === 0 && g.stats.toxoCysts === 1);
  run(g, 60);
  check('and it stays asleep there, doing nothing', cyst.state === 'cyst' && g.health === hp0 && g.enemies.every((e) => e.dead || e.type !== 'toxo'));

  // it always gets into a cell, even if the ones it wanted are taken
  const g2 = bare(42);
  const cat2 = Enemies.spawn(g2, 'toxo', 0);
  g2.wall.forEach((c) => { if (Math.abs(c.d - cat2.homing) < 200) c.state = 'gap'; });
  run(g2, 40);
  check('if the wall is broken where it wanted to go, it takes the next healthy cell', cat2.dead && g2.wall.some((c) => c.state === 'cyst') && g2.health === hp0);
  let everyTime = true;
  for (let seed = 50; seed < 90 && everyTime; seed++) {
    const gx = bare(seed);
    Enemies.spawn(gx, 'toxo', 0);
    run(gx, 25);
    everyTime = CTD.Wall.count(gx, 'cyst') === 1 && gx.health === hp0;
  }
  check('40 more, each in a different game: every one is in a wall cell before the end', everyTime);

  // caught
  const g3 = bare(43), a3 = g3.atp;
  const cat3 = Enemies.spawn(g3, 'toxo', 300);
  const spot = spotByPath(g3, 'macrophage', 380, 1);
  const mac = put(g3, 'macrophage', spot.x, spot.y);
  mac.s.damage = 500;
  let caught = false;
  run(g3, 5, (evs) => evs.forEach((e) => { if (e.type === 'pop' && e.toxo) caught = true; }));
  check('a macrophage that catches it first earns +' + (g3.atp - a3) + ' ATP', cat3.dead && caught && g3.atp - a3 === T.reward && T.reward >= 100 &&
    g3.stats.toxoCaught === 1 && CTD.Wall.count(g3, 'cyst') === 0);
  const g4 = bare(44);
  const cat4 = Enemies.spawn(g4, 'toxo', 300);
  hold(T, 'speed', 0, () => {
    const s4 = spotByPath(g4, 'nk', 300, 1), s5 = spotByPath(g4, 'killerT', 300, -1);
    put(g4, 'nk', s4.x, s4.y);
    put(g4, 'killerT', s5.x, s5.y);
    g4.vaccine.common = 99;
    run(g4, 6);
  });
  check('NK cells and killer T-cells leave it alone', cat4.hp === cat4.maxHp && g4.shots.length === 0);

  // how often
  let most = 0, total = 0, games = 0, early = 0, tooMany = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const gw = Game.create({ seed: seed });
    let n = 0;
    for (let w = 1; w <= R.classWaves; w++) {
      gw.wave = w;
      gw.queue = [];
      CTD.Wall.startWave(gw);
      const here = gw.queue.filter((q) => q.type === 'toxo').length;
      if (here > 1) tooMany++;
      if (here && w < R.toxoWave) early++;
      n += here;
      // each one that turns up goes to sleep in the wall
      for (let k = 0; k < here; k++) gw.wall.find((c) => c.state === 'ok').state = 'cyst';
    }
    most = Math.max(most, n);
    total += n;
    games++;
  }
  check('in Class mode about ' + (total / games).toFixed(1) + ' turn up per game (never before wave ' + R.toxoWave + ', never two in a wave, at most ' + most + ')',
    early === 0 && tooMany === 0 && most <= R.toxoMax && total / games > 0.8 && total / games < R.toxoMax);
})();

console.log('\nInjury: the cut');
(function () {
  const R = CTD.RULES, I = CTD.Injury, W = CTD.Waves;
  const lastScripted = R.classWaves, injuryWave = [...Array(lastScripted).keys()].map((i) => i + 1).filter((n) => W.get('class', n, 1).injury);
  const plagueWave = [...Array(lastScripted).keys()].map((i) => i + 1).find((n) => W.get('class', n, 1).g.some((grp) => grp[0] === 'plague'));
  check('Class mode has one injury wave (wave ' + injuryWave.join(', ') + '), ' + (injuryWave[0] - plagueWave) + ' waves after the plague first appears (wave ' + plagueWave + '), after a wave with no worm in it, and nothing walks in at the entry',
    injuryWave.length === 1 && injuryWave[0] - plagueWave >= 3 && injuryWave[0] < lastScripted &&
    !W.get('class', injuryWave[0] - 1, 1).g.some((grp) => grp[0] === 'worm') && W.get('class', injuryWave[0], 1).g.length === 0);

  // the shape
  const g0 = Game.create({ seed: 3 });
  let none = 0, badCount = 0, late = 0, shared = 0, close = 0, far = 0, shapes = {}, sizes = [];
  for (let s = 1; s <= 300; s++) {
    const c = I.plan(g0, s * 7919 + 23 * 131 + 5);
    if (!c) { none++; continue; }
    if (c.segs.length < R.cutStretches[0] || c.segs.length > R.cutStretches[1]) badCount++;
    if (c.segs.some((q) => q.d > g0.path.length * R.cutReachPath)) late++;
    if (new Set(c.segs.map((q) => q.cell)).size !== c.segs.length) shared++;
    if (c.spine.some((p) => Path.nearest(g0.path, p.x, p.y).dist < CTD.MAP.vesselHalfWidth + I.RIFT + 10)) close++;
    if (c.segs.some((q) => q.flen > R.cutReach)) far++;
    shapes[c.spine.map((p) => Math.round(p.x) + ',' + Math.round(p.y)).join(' ')] = true;
    sizes.push((c.spine.length - 1) * 10);
  }
  check('300 cuts: room is always found, each has ' + R.cutStretches.join(' or ') + ' stretches, each stretch its own wall cell to come in by, all in the first ' + Math.round(R.cutReachPath * 100) + '% of the vessel',
    none === 0 && badCount === 0 && late === 0 && shared === 0 && far === 0);
  check('the rift itself never touches the vessel, is ' + Math.min(...sizes) + ' to ' + Math.max(...sizes) + ' px long, and no two of the 300 are the same shape',
    close === 0 && Math.min(...sizes) >= R.cutLength[0] * 0.8 - 10 && Object.keys(shapes).length === 300);
  const again = I.plan(g0, 4242), again2 = I.plan(g0, 4242);
  check('the same game and wave always give the same cut', JSON.stringify(again) === JSON.stringify(again2));

  // cells in the way
  function crowded(seed) {
    const g = bare(seed);
    g.queue = [];
    for (let d = 100; d < g.path.length * 0.6; d += 45) for (const side of [1, -1]) {
      for (const off of [42, 78]) {
        const a = Path.posAt(g.path, d - 4), b = Path.posAt(g.path, d + 4), p = Path.posAt(g.path, d), len = Math.hypot(b.x - a.x, b.y - a.y);
        const x = p.x - (b.y - a.y) / len * side * off, y = p.y + (b.x - a.x) / len * side * off;
        if (Game.canPlace(g, 'macrophage', x, y)) put(g, 'macrophage', x, y);
      }
    }
    return g;
  }
  let moved = 0, onCut = 0, illegal = 0, lost = 0, cells = 0, furthest = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = crowded(seed), before = g.towers.map((t) => ({ t, x: t.x, y: t.y }));
    cells = g.towers.length;
    I.start(g);
    before.forEach((b) => { if (b.t.x !== b.x || b.t.y !== b.y) { moved++; furthest = Math.max(furthest, CTD.dist(b.x, b.y, b.t.x, b.t.y)); } });
    if (g.towers.length !== cells || g.towers.some((t) => t.dead)) lost++;
    g.towers.forEach((t) => {
      if (I.clearance(g.cut, t.x, t.y) < t.r + 3) onCut++;
      if (Path.nearest(g.path, t.x, t.y).dist < CTD.MAP.vesselHalfWidth + t.r - 2 || t.x < t.r || t.y < t.r || t.x > CTD.W - t.r || t.y > CTD.H - t.r ||
        g.towers.some((o) => o !== t && CTD.dist(o.x, o.y, t.x, t.y) < o.r + t.r + 2)) illegal++;
    });
  }
  check('a field crowded with ' + cells + ' cells, 12 cuts: ' + (moved / 12).toFixed(1) + ' cells a cut are pushed aside (up to ' + Math.round(furthest) + ' px), none is lost, none is left on the cut, and every one ends up on free ground',
    moved / 12 >= 2 && lost === 0 && onCut === 0 && illegal === 0);
  const gp = crowded(2);
  I.start(gp);
  const sp = gp.cut.spine[Math.round(gp.cut.spine.length / 2)];
  check('nothing can be placed on the cut', !Game.canPlace(gp, 'neutrophil', sp.x, sp.y) && !Game.canPlace(gp, 'neutrophil', (gp.cut.segs[0].jx + gp.cut.segs[0].fx) / 2, (gp.cut.segs[0].jy + gp.cut.segs[0].fy) / 2));

  // the flood
  function injured(seed) { // an empty wave with a cut just started
    const g = Game.create({ seed: seed });
    g.wave = 22;
    Game.startWave(g);
    return g;
  }
  const g1 = injured(11), c1 = g1.cut;
  const atp0 = g1.atp;
  run(g1, R.cutOpenTime - 0.1);
  const quietOpening = c1.state === 'opening' && g1.enemies.length === 0 && g1.atp === atp0 && !I.canPlug(g1, c1.segs[0]);
  run(g1, 0.2);
  check('the wave after 22 opens a cut: for ' + R.cutOpenTime + ' s it tears open and nothing comes through, and nothing can be plugged',
    !!c1 && quietOpening && c1.state === 'open');
  check('once it is open the wall cell at each entry point is gone, and no ATP is handed out for it',
    g1.atp === atp0 && c1.segs.every((s) => g1.wall[s.cell].state === 'gap' && g1.wall[s.cell].hold === c1.id));
  let born = 0, entered = 0, wrongPlace = 0, paid = 0, atEntry = 0;
  const seen = new Set();
  hold(R, 'cutRate', 0, () => hold(R, 'cutDouble', Infinity, () => {
    run(g1, R.cutBurstTime + 12, () => {
      g1.enemies.forEach((e) => {
        if (!seen.has(e.id) && !e.child && !e.wallCell) { seen.add(e.id); born++; if (!e.cut || !e.fromCut) wrongPlace++; if (e.d < 80) atEntry++; }
        if (!e.cut && !e.entered && !e.child && !e.wallCell) { e.entered = true; entered++; if (!c1.segs.some((s) => Math.abs(s.d - e.d) < 3)) wrongPlace++; }
      });
    });
  }));
  check('the first rush is ' + R.cutBurst + ' pathogens in ' + R.cutBurstTime + ' s. Every one starts inside the cut and joins the vessel at one of its ' + c1.segs.length + ' entry points; none walks in at the entry',
    born === R.cutBurst && entered > R.cutBurst * 0.8 && wrongPlace === 0 && atEntry === 0);
  const kinds = {};
  let n = 0;
  hold(R, 'cutBurst', 400, () => { const gk = injured(12); run(gk, R.cutOpenTime + R.cutBurstTime + 0.1, () => gk.enemies.forEach((e) => { if (!e.counted && e.fromCut && !e.child) { e.counted = true; n++; kinds[e.kind] = (kinds[e.kind] || 0) + 1; } })); });
  check('mostly bacteria, some free viruses (' + Math.round(kinds.bacteria / n * 100) + '% bacteria, ' + Math.round(kinds.virus / n * 100) + '% viruses of ' + n + '), E. coli among them',
    kinds.bacteria / n > 0.5 && kinds.bacteria / n < 0.8 && kinds.virus / n > 0.2 && !kinds.cell && !kinds.parasite && R.cutPool.some((p) => p[0] === 'ecoli'));
  // killing them pays as usual: that is the only extra income in an injury
  const gf = injured(13);
  run(gf, R.cutOpenTime + 1);
  const victim = gf.enemies.find((e) => e.kind === 'bacteria'), atpV = gf.atp;
  Enemies.damage(gf, victim, 1e6, { kind: 'innate', tower: null });
  check('a pathogen that came through the cut pays its usual ATP when it is killed (+' + (gf.atp - atpV) + ' for a ' + victim.def.name + ')', victim.dead && gf.atp === atpV + victim.def.reward);

  // after the rush: a lull, then twice as many every cutDouble seconds, and tougher
  const gr = injured(14);
  const per = [0, 0, 0, 0, 0, 0, 0];
  let ids = new Set(), hpEarly = 0, hpLate = 0;
  run(gr, R.cutOpenTime + 70, (evs, t) => {
    gr.enemies.forEach((e) => {
      if (ids.has(e.id) || !e.cut || e.cut.s >= 2 || e.child) return;
      ids.add(e.id);
      per[Math.min(6, Math.floor(Math.max(0, t - R.cutOpenTime) / 10))]++;
      if (e.type === 'staph') { if (t - R.cutOpenTime < R.cutBurstTime + R.cutLull) hpEarly = e.maxHp; else hpLate = e.maxHp; }
    });
    gr.enemies.forEach((e) => { e.dead = true; }); // (so the field does not fill up)
    gr.health = 100;
  });
  const lullEnd = R.cutBurstTime + R.cutLull;
  check('left open, it lets in ' + per.join(', ') + ' pathogens in each 10 s: a rush, a lull until ' + lullEnd + ' s, then twice as many every ' + R.cutDouble + ' s',
    per[0] > per[1] * 2 && per[2] <= per[1] * 1.5 && per[3] > per[2] && per[4] > per[3] * 1.6 && per[5] > per[4] * 1.6 && per[6] > per[5] * 1.6 && per[6] > per[0]);
  check('and what comes through late is tougher (a Staph has ' + Math.round(hpEarly) + ' health in the first ' + lullEnd + ' s, ' + Math.round(hpLate) + ' after 70 s)',
    hpEarly > 0 && hpLate > hpEarly * 1.8);
  let most = 0;
  const gc = injured(16);
  run(gc, R.cutOpenTime + 150, () => { most = Math.max(most, gc.enemies.filter((e) => !e.child).length); gc.health = 100; });
  check('however long it is open, no more than ' + R.cutCrowd + ' at a time are let onto the field (most seen: ' + most + ')', most <= R.cutCrowd + 6 && most > R.cutCrowd * 0.8);
  check('the wave cannot end while the cut is open, however empty the field is', gr.inWave && gr.cut.state === 'open');

  // inflammation: cells near the cut work faster
  const gi = injured(15), ci = gi.cut;
  const nearSpot = (() => { // free ground close to the cut, and far from it
    for (let r = 30; r < 110; r += 5) for (let k = 0; k < 24; k++) {
      const x = ci.x + Math.cos(k / 24 * 6.283) * r, y = ci.y + Math.sin(k / 24 * 6.283) * r;
      if (Game.canPlace(gi, 'bcell', x, y)) return { x, y };
    }
  })();
  const nearCell = put(gi, 'bcell', nearSpot.x, nearSpot.y), farCell = put(gi, 'bcell', 740, 300);
  run(gi, 0.5);
  const calm = nearCell.hot === 0 && farCell.hot === 0;
  run(gi, R.cutOpenTime);
  check('while the cut is open, a cell ' + Math.round(I.clearance(ci, nearCell.x, nearCell.y)) + ' px from it works ' + Math.round(nearCell.hot * 100) + '% faster; one ' + Math.round(I.clearance(ci, farCell.x, farCell.y)) + ' px away does not, and nobody does while it is still tearing open',
    calm && nearCell.hot === R.inflameSpeed && farCell.hot === 0 && I.clearance(ci, farCell.x, farCell.y) > R.inflameRange);
  // measured: how fast each cools down
  nearCell.cd = farCell.cd = 100;
  const atpI = gi.atp;
  hold(R, 'cutBurst', 0, () => hold(R, 'cutRate', 0, () => run(gi, 10)));
  check('in 10 s the near cell gets through ' + (100 - nearCell.cd).toFixed(1) + ' s of work, the far one ' + (100 - farCell.cd).toFixed(1) + ' s; and inflammation pays no ATP',
    Math.abs((100 - nearCell.cd) - 10 * (1 + R.inflameSpeed)) < 0.3 && Math.abs((100 - farCell.cd) - 10) < 0.3 && gi.atp === atpI);

  console.log('\nInjury: platelets');
  hold(R, 'cutBurst', 0, () => {
    const g = injured(21), c = g.cut;
    run(g, R.cutOpenTime + 0.1);
    g.atp = R.plateletCost - 1;
    const poor = I.plug(g, c.segs[0]);
    g.atp = 5000;
    const ok = I.plug(g, c.segs[0]), twice = I.plug(g, c.segs[0]);
    check('platelets cost ' + R.plateletCost + ' ATP for one stretch; not with less, and not twice on the same stretch',
      !poor && ok && !twice && g.atp === 5000 - R.plateletCost && c.segs[0].plug === R.plateletTime);
    let from0 = 0, fromOthers = 0, fell = -1;
    const known = new Set();
    run(g, R.plateletTime + 12, (evs, t) => {
      g.atp = 5000;
      evs.forEach((e) => { if (e.type === 'plugFall') fell = t; });
      g.enemies.forEach((e) => {
        if (known.has(e.id)) return;
        known.add(e.id);
        if (e.cut && e.cut.seg === c.segs[0]) { if (fell < 0) from0++; } else if (fell < 0) fromOthers++;
      });
      g.enemies.forEach((e) => { if (!e.cut) e.dead = true; });
      g.health = 100;
    });
    const after = [...known].length;
    check('a plugged stretch lets nothing in (0 through it, ' + fromOthers + ' through the others) until the plug is washed away ' + fell.toFixed(1) + ' s later',
      from0 === 0 && fromOthers > 10 && Math.abs(fell - R.plateletTime) < 0.2 && c.segs[0].plug === 0 && c.state === 'open');
    let resumed = 0;
    run(g, 15, () => { g.enemies.forEach((e) => { if (e.cut && e.cut.seg === c.segs[0] && !e.again) { e.again = true; resumed++; } if (!e.cut) e.dead = true; }); g.health = 100; });
    check('then that stretch is open again (' + resumed + ' through it in the next 15 s)', resumed > 0);
    // all but one, one after another, is not enough: the first has gone by the time the last is plugged
    const g2 = injured(22), c2 = g2.cut;
    run(g2, R.cutOpenTime + 0.1);
    g2.atp = 50000;
    const gap = R.plateletTime / (c2.segs.length - 1) + 0.5;
    c2.segs.forEach((s) => { I.plug(g2, s); if (c2.state === 'open') run(g2, gap, () => { g2.enemies.forEach((e) => { e.dead = true; }); g2.health = 100; g2.atp = 50000; }); });
    check('plugging them too slowly (one every ' + gap.toFixed(1) + ' s) never seals it: the first plug is gone before the last is in',
      c2.state === 'open' && c2.segs.some((s) => !(s.plug > 0)));
    // all at once
    const g3 = injured(23), c3 = g3.cut;
    run(g3, R.cutOpenTime + 3);
    g3.atp = 5000;
    const cells = c3.segs.map((s) => g3.wall[s.cell]);
    let sealedEv = 0;
    c3.segs.forEach((s, i) => { const done = I.plug(g3, s); if (i < c3.segs.length - 1 && (c3.state !== 'open' || !done)) sealedEv = -99; });
    const atpS = g3.atp;
    check('every stretch plugged at the same time seals the cut for good (' + c3.segs.length + ' x ' + R.plateletCost + ' ATP)',
      sealedEv === 0 && c3.state === 'sealed' && g3.atp === 5000 - c3.segs.length * R.plateletCost && g3.stats.cutsSealed === 1);
    let late = 0, ended = -1;
    const had = new Set(g3.enemies.map((e) => e.id));
    run(g3, 40, (evs, t) => {
      g3.enemies.forEach((e) => { if (!had.has(e.id)) late++; e.dead = true; });
      evs.forEach((e) => { if (e.type === 'waveEnd' && ended < 0) ended = t; });
    });
    check('nothing more comes through, the wave ends once the field is clear, the inflammation ends with it, and the scab is gone ' + R.cutFadeTime + ' s after that',
      late === 0 && ended >= 0 && ended < 1 && g3.cut === null && g3.atp === atpS + R.waveBonusBase + R.waveBonusPerWave * g3.wave && g3.towers.every((t) => !t.hot));
    check('the wall cells at the entry points grow back, and cells can be placed where the cut was',
      cells.every((w) => w.state === 'ok' && !w.hold) && Game.canPlace(g3, 'neutrophil', c3.spine[2].x, c3.spine[2].y));
  });
  // sealed at once, the rush still comes
  const gq = injured(24), cq = gq.cut;
  run(gq, R.cutOpenTime + 0.1);
  gq.atp = 5000;
  cq.segs.forEach((s) => I.plug(gq, s));
  let rush = gq.enemies.length;
  const got = new Set(gq.enemies.map((e) => e.id));
  let stillWave = true;
  run(gq, R.cutBurstTime + 0.5, () => { gq.enemies.forEach((e) => { if (!got.has(e.id) && !e.child) { got.add(e.id); rush++; } e.dead = !e.cut; }); if (!gq.inWave) stillWave = false; gq.health = 100; });
  check('sealed the moment it opens, the first rush still arrives (' + rush + ' of ' + R.cutBurst + ': they were in the wound already), and the wave waits for it', rush === R.cutBurst && cq.state === 'sealed');

  console.log('\nInjury: in a whole game');
  const inj = injuryWave[0];
  const stats = full.g.stats;
  check('the full chain is cut once, seals it with ' + stats.platelets + ' doses of platelets, and ' + stats.cutEnemies + ' pathogens came through',
    stats.cuts === 1 && stats.cutsSealed === 1 && stats.platelets >= R.cutStretches[0] && stats.platelets <= R.cutStretches[1] && stats.cutEnemies >= R.cutBurst);
  const open = play('Full chain, never uses platelets', chain(55, 55), { onTick: fightBacteria(), platelets: false, waves: inj, beforeWave: (g) => { if (g.wave === inj - 1) g.health = 100; } });
  check('the same defence, at full health, that never plugs the cut is overwhelmed in that wave (after ' + Math.round(open.g.waveClock) + ' s and ' + open.g.stats.cutEnemies + ' pathogens)',
    open.g.over && open.g.wave === inj && open.g.waveClock > 40 && open.g.waveClock < 240);
  // With nothing in the bank: three games, each with a differently shaped cut. (One game
  // proves little: a cut that opens far from the defence is much harder than one beside it.)
  const poor = [0, 1, 2].map((v) => play('Full chain, no ATP when it is cut (' + (v + 1) + ')', chain(55, 55), {
    onTick: fightBacteria({ noNets: true }), waves: inj,
    beforeWave: (g) => { if (g.wave === inj - 1) { g.health = 100; g.atp = 0; g.stats.cuts = v; } }
  }).g);
  const held = poor.filter((g) => !g.over && g.cut === null || (!g.over && g.cut && g.cut.state !== 'open'));
  check('with no ATP at all when the cut opens, it can still be sealed on what killing the first rush earns: ' + held.length + ' of 3 differently shaped cuts survived (health left: ' + poor.map((g) => Math.round(g.health)).join(', ') + ')',
    held.length >= 2);

  // endless waves: a fixed chance, never more often later on
  const A = W.after, want = A.injury + A.injuryDouble;
  let count = 0, twins = 0, total = 0, firstHalf = 0, early = 0;
  for (let seed = 1; seed <= 40; seed++) {
    for (let w = lastScripted + 1; w <= lastScripted + 200; w++) {
      const inj = W.get('class', w, seed).injury;
      total++;
      if (inj) { count++; if (inj === 2) twins++; if (w <= lastScripted + 100) firstHalf++; if (w < lastScripted + 2) early++; }
    }
  }
  let fp = 0, fpTwins = 0, fpTotal = 0, fpEarly = 0;
  for (let seed = 1; seed <= 40; seed++) for (let w = 1; w <= 200; w++) { fpTotal++; const inj = W.get('freeplay', w, seed).injury; if (inj) { fp++; if (inj === 2) fpTwins++; if (w < A.injuryFreeplay) fpEarly++; } }
  const near = (got, aim) => Math.abs(got - aim) < aim * 0.25;
  check('after the script ' + (count / total * 100).toFixed(1) + '% of waves are an injury, ' + (twins / total * 100).toFixed(1) + '% of all waves a double one (set: ' + Math.round(A.injury * 100) + '% + ' + Math.round(A.injuryDouble * 100) + '%). ' + firstHalf + ' in the first 100 waves, ' + (count - firstHalf) + ' in the next 100, over 40 games: no more often later. Never straight after the final wave',
    near(count / total, want) && near(twins / total, A.injuryDouble) && Math.abs(firstHalf - (count - firstHalf)) < count * 0.25 && early === 0);
  check('menu Freeplay: ' + (fp / fpTotal * 100).toFixed(1) + '% of waves, ' + (fpTwins / fpTotal * 100).toFixed(1) + '% double, none in the first ' + (A.injuryFreeplay - 1),
    near(fp / (fpTotal * (200 - A.injuryFreeplay + 1) / 200), want) && near(fpTwins / (fpTotal * (200 - A.injuryFreeplay + 1) / 200), A.injuryDouble) && fpEarly === 0);

  console.log('\nInjury: a double injury');
  let both = 0, apart = 1e9, sameCell = 0, small = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const g = Game.create({ seed: seed });
    g.wave = 30;
    if (I.start(g, 2) !== 2) continue;
    both++;
    const [a, b] = g.cuts;
    a.spine.forEach((p) => { apart = Math.min(apart, I.clearance(b, p.x, p.y)); });
    b.spine.forEach((p) => { apart = Math.min(apart, I.clearance(a, p.x, p.y)); });
    const cells = a.segs.concat(b.segs).map((q) => q.cell);
    if (new Set(cells).size !== cells.length) sameCell++;
    if (g.cuts.some((c) => (c.spine.length - 1) * 10 > R.cutLength[1] * R.cutTwinSize + 10)) small++;
  }
  check('two cuts open at once in ' + both + ' of 60 games (otherwise one), never closer than ' + Math.round(apart) + ' px to each other, each stretch with a wall cell of its own, each cut ' + Math.round(R.cutTwinSize * 100) + '% of the usual length at most',
    both >= 54 && apart > 20 && sameCell === 0 && small === 0);
  hold(R, 'cutRate', 0, () => {
    const g = Game.create({ seed: 31 });
    g.wave = 30;
    g.health = 1e9;
    Game.startWave(g);
    g.queue = [];
    g.cuts = [];
    g.cut = null;
    g.inWave = true;
    const n = I.start(g, 2), [a, b] = g.cuts;
    let born = 0;
    const seen = new Set(), from = new Map();
    run(g, R.cutOpenTime + R.cutBurstTime + 1, () => { g.enemies.forEach((e) => { if (!seen.has(e.id) && e.fromCut && !e.child && !e.wallCell) { seen.add(e.id); born++; from.set(e.cut.seg, 1); } e.dead = !e.cut; }); });
    const each = Math.round(R.cutBurst * R.cutTwinBurst);
    check('both tear open together, and each has a first rush of ' + each + ' (' + born + ' pathogens in all, through all ' + (a.segs.length + b.segs.length) + ' stretches)',
      n === 2 && a.state === 'open' && b.state === 'open' && born === each * 2 && from.size === a.segs.length + b.segs.length);
    const mid = (c) => c.spine[Math.round(c.spine.length / 2)];
    check('nothing can be placed on either of them', !Game.canPlace(g, 'neutrophil', mid(a).x, mid(a).y) && !Game.canPlace(g, 'neutrophil', mid(b).x, mid(b).y));
    g.atp = 5000;
    a.segs.forEach((q) => I.plug(g, q));
    const oneSealed = a.state === 'sealed' && b.state === 'open' && g.atp === 5000 - a.segs.length * R.plateletCost;
    let through = 0;
    g.enemies.forEach((e) => { e.counted = true; }); // (the last of the first rush is still on its way through)
    hold(R, 'cutRate', 2, () => run(g, 5, () => { g.enemies.forEach((e) => { if (e.cut && !e.counted) { e.counted = true; if (a.segs.includes(e.cut.seg)) through++; } e.dead = !e.cut; }); }));
    check('each is sealed on its own: plugging every stretch of one seals that one (' + a.segs.length + ' x ' + R.plateletCost + ' ATP), nothing more comes through it, and the other stays open and keeps the wave going',
      oneSealed && through === 0 && g.inWave && b.state === 'open' && I.pending(g));
    b.segs.slice(0, -1).forEach((q) => I.plug(g, q));
    const notYet = b.state === 'open';
    I.plug(g, b.segs[b.segs.length - 1]);
    let ended = false;
    run(g, 30, (evs) => { g.enemies.forEach((e) => { e.dead = true; }); evs.forEach((e) => { if (e.type === 'waveEnd') ended = true; }); });
    check('when the second is sealed too the wave can end, both scabs fade, and the ground is free again',
      notYet && ended && g.cuts.length === 0 && g.cut === null && g.stats.cutsSealed === 2 && Game.canPlace(g, 'neutrophil', mid(a).x, mid(a).y) && Game.canPlace(g, 'neutrophil', mid(b).x, mid(b).y));
  });
})();

// ---------------------------------------------------------------- upgrade looks
(function () {
  console.log('\nUpgrade looks');
  const L = CTD.Towers.look;
  const g = bare(3);
  g.atp = 1e6;
  const fresh = (type) => put(g, type, 300, 300);
  const buy = (t, key, n) => { const i = t.def.upgrades.findIndex((u) => u.key === key); for (let k = 0; k < (n || t.def.upgrades[i].costs.length); k++) Game.upgrade(g, t, i); };
  const evolved = () => { const e = g.events.filter((ev) => ev.type === 'evolve'); g.events.length = 0; return e; };
  const withForms = CTD.TOWER_ORDER.filter((k) => CTD.TOWERS[k].forms);
  check('every cell that can be upgraded has three looks, and the single-use cells have none (' + withForms.join(', ') + ')',
    CTD.TOWER_ORDER.every((k) => {
      const d = CTD.TOWERS[k], F = d.forms;
      if (!d.upgrades.length) return !F && L(fresh(k)).stage === 1;
      if (!F || L(fresh(k)).stage !== 1) return false;
      const keys = d.upgrades.filter((u) => !u.locked).map((u) => u.key);
      if (F.attack) return F.attack.concat(F.support).sort().join() === keys.slice().sort().join();
      const total = d.upgrades.reduce((n, u) => n + u.costs.length, 0);
      return F.second >= 2 && F.second < total && (!F.final || keys.includes(F.final));
    }));

  // a cell with one job: its second look by how many upgrades it has, its final one
  // only when everything is at its maximum
  let ok = true;
  const stages = [];
  ['nk', 'dc', 'helperT', 'killerT'].forEach((type) => {
    const t = fresh(type), second = t.def.forms.second;
    const total = t.def.upgrades.reduce((n, u) => n + u.costs.length, 0);
    let n = 0;
    t.def.upgrades.forEach((u, i) => { for (let k = 0; k < u.costs.length; k++) { Game.upgrade(g, t, i); n++; if (L(t).stage !== (n >= total ? 3 : n >= second ? 2 : 1)) ok = false; } });
    const ev = evolved();
    if (n !== total || ev.length !== 2 || ev[0].stage !== 2 || ev[1].stage !== 3 || ev[0].tower !== t || L(t).attack || L(t).support) ok = false;
    stages.push(type + ' ' + second + ' of ' + total);
  });
  check('cells with one job get their second look at a number of upgrades, whichever they are (' + stages.join(', ') + '), their final look only with every upgrade at its maximum, and say so once each time', ok);

  // the B cell: its final look is the Plasma Cell upgrade
  const b1 = fresh('bcell'), b2 = fresh('bcell');
  buy(b1, 'speed'); buy(b1, 'range'); buy(b1, 'damage');
  const noPlasma = L(b1).stage;
  buy(b2, 'plasma');
  const early = L(b2), bare2 = early.stage === 3 && !early.kit;
  const e1 = evolved().length;
  buy(b2, 'speed', 2);
  const still = !L(b2).kit && evolved().length === 0;
  buy(b2, 'range', 1);
  const geared = L(b2).stage === 3 && L(b2).kit && evolved().length === 1;
  buy(b1, 'plasma');
  const last = evolved().length === 1;
  check('a B cell with every other upgrade is still in its second look (' + noPlasma + '). The Plasma Cell upgrade alone gives the final one, without the gear of the second; it gets that gear with ' + CTD.TOWERS.bcell.forms.second + ' other upgrades, as any B cell does',
    noPlasma === 2 && bare2 && e1 === 2 && still && geared && last && L(b1).stage === 3 && L(b1).kit);

  // cells with two jobs: one set of details for each
  ok = true;
  ['macrophage', 'eosinophil'].forEach((type) => {
    const F = CTD.TOWERS[type].forms, a = fresh(type), s = fresh(type);
    F.attack.forEach((k, i) => { buy(a, k, i === F.attack.length - 1 ? CTD.TOWERS[type].upgrades.find((u) => u.key === k).costs.length - 1 : 0); });
    if (L(a).stage !== 1 || L(a).attack) ok = false; // one level short
    buy(a, F.attack[F.attack.length - 1], 1);
    if (L(a).stage !== 2 || !L(a).attack || L(a).support) ok = false;
    F.support.forEach((k) => buy(s, k));
    if (L(s).stage !== 2 || L(s).attack || !L(s).support) ok = false;
    F.support.forEach((k) => buy(a, k));
    if (L(a).stage !== 3 || !L(a).attack || !L(a).support) ok = false;
    const ev = evolved().map((e) => e.stage + (e.set || '')).join(' ');
    if (ev !== '2attack 2support 3support') ok = false;
  });
  check('cells with two jobs (macrophage, eosinophil): the attack details only when every attack upgrade is at its maximum, the support details likewise, and the final look with both', ok);

  const m = fresh('macrophage'), before = JSON.stringify(m.s);
  const plain = fresh('macrophage');
  check('a look is only a look: it changes nothing about what the cell does', (function () {
    CTD.TOWERS.macrophage.upgrades.forEach((u, i) => { for (let k = 0; k < u.costs.length; k++) Game.upgrade(g, m, i); });
    const full = JSON.stringify(m.s);
    const saved = CTD.TOWERS.macrophage.forms;
    CTD.TOWERS.macrophage.forms = null;
    CTD.Towers.recalc(m);
    const same = JSON.stringify(m.s) === full && L(m).stage === 1;
    CTD.TOWERS.macrophage.forms = saved;
    return same && full !== before && m.r === plain.r;
  })());
})();

// ---------------------------------------------------------------- cancer
console.log('\nCancer');
(function () {
  const R = CTD.RULES, T = CTD.Tumor, CL = T.CLONES;
  // a game held open in a late wave, with a tumor of `cells` cells
  function tumorGame(seed, cells) {
    const g = bare(seed);
    g.wave = R.cancerWave;
    g.hpMul = 3.65;
    T.start(g);
    while (g.tumor.cells.length < (cells || 1)) T.grow(g);
    g.events.length = 0;
    return g;
  }
  // a free spot about `dist` from the tumor's edge (k: start looking from a different side)
  function near(g, type, dist, k) {
    const tm = g.tumor;
    for (let r = 16; r < 360; r += 4) {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2 + (k || 0) * 0.9, x = tm.x + Math.cos(a) * r, y = tm.y + Math.sin(a) * r, e = T.edge(g, x, y);
        if (e >= dist && e < dist + 60 && Game.canPlace(g, type === 'cart' ? 'macrophage' : type, x, y) && (type !== 'cart' || T.carReach(g, x, y, CTD.TOWERS.cart.stats.range) !== 'no')) {
          const t = put(g, type, x, y);
          if (type === 'cart') t.home = { x, y };
          return t;
        }
      }
    }
    throw new Error('no spot near the tumor for ' + type);
  }
  const knowAll = (t, field) => CL.forEach((a) => { t[field][a] = true; });
  const wave = (g, seconds, each) => { if (g.tumor) { g.tumor.divs = 0; g.tumor.divT = R.tumorDivideFirst; } run(g, seconds, each); };
  const totalHp = (g) => g.tumor.cells.reduce((a, c) => a + c.hp, 0);

  // --- when it starts
  const spec = CTD.Waves.get('class', R.cancerWave, 7);
  check('Class wave ' + R.cancerWave + ' is the cancer wave, and no earlier scripted wave is', spec.cancer === true &&
    Array.from({ length: R.cancerWave - 1 }, (_, n) => CTD.Waves.get('class', n + 1, 7)).every((w) => !w.cancer));
  (function () {
    const g = Game.create({ mode: 'class', seed: 7 });
    g.wave = R.cancerWave - 1;
    Game.startWave(g);
    const ev = g.events.find((e) => e.type === 'cancer');
    const c = g.tumor && g.tumor.wallCell;
    check('starting it turns one healthy wall cell cancerous (the event says where, and that it is the first)',
      !!g.tumor && g.tumor.cells.length === 1 && g.tumor.stage === 1 && !!ev && ev.first === true && ev.x === g.tumor.x && c.state === 'tumor' && !c.cap);
    check('there is only ever one tumor at a time', T.start(g) === null);
    check('nothing can be placed on a tumor cell', !Game.canPlace(g, 'macrophage', g.tumor.x, g.tumor.y));
  })();
  (function () {
    const A = CTD.Waves.AFTER, last = CTD.Waves.CLASS.length;
    let n = 0, hits = 0, early = 0, withCut = 0, classEarly = 0;
    for (let seed = 1; seed <= 150; seed++) {
      for (let w = 1; w <= 60; w++) {
        const f = CTD.Waves.get('freeplay', w, seed);
        if (f.cancer && w < A.cancerFreeplay) early++;
        if (f.cancer && f.injury) withCut++;
        if (w >= A.cancerFreeplay && !f.injury) { n++; if (f.cancer) hits++; }
        if (w > last && w < last + 2 && CTD.Waves.get('class', w, seed).cancer) classEarly++;
      }
    }
    check('in generated waves a tumor starts in ' + ((hits / n) * 100).toFixed(1) + '% of ordinary waves (set to ' + A.cancer * 100 + '%), never before Freeplay wave ' + A.cancerFreeplay +
      ', never on an injury wave, and not straight after the Class script', Math.abs(hits / n - A.cancer) < 0.012 && !early && !withCut && !classEarly);
  })();

  // --- it grows, in stages, and only during a wave
  (function () {
    const g = tumorGame(3, 1);
    g.inWave = false;
    run(g, 60);
    const idle = g.tumor.cells.length;
    g.inWave = true;
    wave(g, 60);
    const one = g.tumor.cells.length;
    check('it does not grow between waves (' + idle + ' cell after a minute), and grows during one (' + one + ' cells after a minute-long wave)', idle === 1 && one > 1 && one <= 1 + R.tumorDivideMax);
    wave(g, 600);
    check('at most ' + R.tumorDivideMax + ' divisions in one wave, however long it lasts', g.tumor.cells.length === one + R.tumorDivideMax);
    const g2 = tumorGame(4, 1), seen = [];
    while (g2.tumor.cells.length < R.tumorStages[3]) { T.grow(g2); seen[g2.tumor.cells.length] = g2.tumor.stage; }
    check('stages follow its size: stage 2 at ' + R.tumorStages[1] + ' cells, 3 at ' + R.tumorStages[2] + ', 4 at ' + R.tumorStages[3],
      seen[R.tumorStages[1] - 1] === 1 && seen[R.tumorStages[1]] === 2 && seen[R.tumorStages[2] - 1] === 2 && seen[R.tumorStages[2]] === 3 &&
      seen[R.tumorStages[3] - 1] === 3 && seen[R.tumorStages[3]] === 4);
    check('every cell is in the tissue, none in the vessel', g2.tumor.cells.every((c) => c.root || Path.nearest(g2.path, c.x, c.y).dist >= CTD.MAP.vesselHalfWidth));
    const g3 = tumorGame(5, R.tumorStages[1] - 1);
    check('stage 1 is one clone, every cell with its MHC', g3.tumor.cells.every((c) => c.clone === 0 && c.mhc));
    while (g3.tumor.cells.length < R.tumorStages[3]) T.grow(g3);
    const clones = [0, 1, 2].map((k) => g3.tumor.cells.filter((c) => c.clone === k).length), bald = g3.tumor.cells.filter((c) => !c.mhc).length;
    check('from stage 2 it is a mixture: clones ' + clones.join('/') + ', ' + bald + ' of ' + g3.tumor.cells.length + ' cells without MHC (the root keeps its own)',
      clones.every((n) => n > 0) && bald > 0 && bald < g3.tumor.cells.length && g3.tumor.cells[0].root && g3.tumor.cells[0].mhc);
  })();

  // --- stage 1: nothing innate touches it
  (function () {
    const g = tumorGame(6, 4);
    ['macrophage', 'nk', 'eosinophil', 'mast', 'nk', 'macrophage'].forEach((type, i) => near(g, type, 20, i));
    const ne = near(g, 'neutrophil', 20, 6), before = totalHp(g);
    let found = 0;
    g.tumorRng = () => 0.999; // (no lucky finds in this one)
    wave(g, 40, (evs) => evs.forEach((e) => { if (e.type === 'tumorFound') found++; }));
    check('stage 1: macrophages, NK cells, a neutrophil, a mast cell and an eosinophil beside it do it no harm',
      g.tumor.cells.slice(0, 4).every((c) => c.hp === c.maxHp) && totalHp(g) >= before && !(g.stats.tumorKills > 0) && !found);
    const k = near(g, 'killerT', 30, 0), h = near(g, 'helperT', 30, 1);
    h.active.common = true;
    k.learned.common = true;
    let noMatch = 0;
    wave(g, 20, (evs) => evs.forEach((e) => { if (e.type === 'noMatch') noMatch++; }));
    check('a killer T-cell trained on something else reads its MHC, finds no match (' + noMatch + ' times), and leaves it alone', noMatch > 0 && !(g.stats.tumorKills > 0));
  })();

  // --- detection
  (function () {
    // how often is the tumor found during stage 1 (its first divisions), with n dendritic cells beside it?
    function findRate(n, type, levels) {
      let hits = 0;
      const trials = 60;
      for (let seed = 1; seed <= trials; seed++) {
        const g = tumorGame(seed, 1);
        for (let i = 0; i < n; i++) { const t = near(g, type, 24, i); if (levels) level(t, levels[0], levels[1]); }
        while (g.tumor.cells.length < R.tumorStages[1] - 1) T.grow(g);
        if (g.towers.some((t) => CTD.Adaptive.presents(t, 'tumor'))) hits++;
      }
      return hits / trials;
    }
    const none = findRate(0, 'dc'), one = findRate(1, 'dc'), six = findRate(6, 'dc'), macs = findRate(6, 'macrophage');
    check('nothing samples it: with no presenter beside it, it is never found', none === 0);
    check('each division is a small chance for each presenter in range: found during stage 1 in ' + Math.round(one * 100) + '% of games with one dendritic cell, ' +
      Math.round(six * 100) + '% with six, ' + Math.round(macs * 100) + '% with six macrophages', one > 0.03 && one < 0.35 && six > one + 0.2 && six < 0.9 && macs > 0 && macs < six);
    const up = findRate(1, 'dc', [CTD.TOWERS.dc.upgrades.findIndex((u) => u.key === 'present'), 3]);
    check('a dendritic cell upgraded to sample faster finds it more often (' + Math.round(up * 100) + '%)', up > one);
    // out of range: never
    let far = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = tumorGame(seed, 1), d = near(g, 'dc', 300, 0);
      while (g.tumor.cells.length < R.tumorStages[2]) T.grow(g);
      if (T.edge(g, d.x, d.y) <= CTD.Towers.range(d)) throw new Error('the tumor grew into range');
      if (CTD.Adaptive.presents(d, 'tumor') || CTD.Adaptive.presents(d, 'tumorB')) far++;
    }
    check('a dendritic cell with the tumor out of its range never finds it', far === 0);
    check('stages 2 and 3 are easier to detect, cell for cell (' + R.tumorDetect.slice(0, 3).join(', ') + ' a division)', R.tumorDetect[1] > R.tumorDetect[0] && R.tumorDetect[2] >= R.tumorDetect[1]);
    // once a presenter has it, the usual chain does the rest
    const g = tumorGame(9, 3), d = near(g, 'dc', 24, 0), h = near(g, 'helperT', 30, 1), k = near(g, 'killerT', 30, 2);
    g.tumorRng = () => 0.999;
    d.samples.tumor = R.sampleThreshold;
    let cured = -1;
    for (let w = 0; w < 3 && cured < 0; w++) wave(g, 60, (evs, t) => evs.forEach((e) => { if (e.type === 'tumorCured' && cured < 0) cured = w * 60 + t; }));
    check('found at stage 1, the chain trains a killer T-cell and it destroys the tumor (' + cured.toFixed(0) + ' s), which pays ' + R.tumorCure + ' ATP',
      cured > 0 && !g.tumor && h.active.tumor === true && k.learned.tumor === true && g.stats.tumorsCured === 1);
    check('the wall cell it started in heals over', g.wall.some((c) => c.state === 'tumor') === false);
  })();

  // --- killer T-cells and MHC, NK cells and "missing self"
  (function () {
    const g = tumorGame(12, 10);
    g.tumorRng = () => 0.999;
    const bald = g.tumor.cells.filter((c) => !c.mhc), root = g.tumor.cells[0];
    const k = near(g, 'killerT', 24, 0), k2 = near(g, 'killerT', 24, 1), h = near(g, 'helperT', 24, 2);
    knowAll(h, 'active'); knowAll(k, 'learned'); knowAll(k2, 'learned');
    let noMhc = 0;
    g.tumor.divs = 99; // (hold it still)
    run(g, 90, (evs) => evs.forEach((e) => { if (e.type === 'noMhc') noMhc++; }));
    check('trained killer T-cells destroy the cells that show MHC, and cannot read the ' + bald.length + ' that threw it away ("no MHC" ' + noMhc + ' times): those are untouched',
      bald.length > 0 && noMhc > 0 && g.tumor && g.tumor.cells.length === bald.length && g.tumor.cells.every((c) => !c.mhc && c.hp === c.maxHp));
    // NK cells take over from there
    const nk = near(g, 'nk', 20, 0);
    near(g, 'nk', 20, 1);
    let cured = false;
    run(g, 240, (evs) => evs.forEach((e) => { if (e.type === 'tumorCured') cured = true; }));
    check('NK cells attack exactly those ("missing self"); with the root gone too, they finish it', cured && nk.kills > 0);
  })();
  (function () {
    const g = tumorGame(12, 10);
    g.tumorRng = () => 0.999;
    g.tumor.divs = 99;
    const root = g.tumor.cells[0], withMhc = g.tumor.cells.filter((c) => c.mhc && !c.root), bald = g.tumor.cells.filter((c) => !c.mhc);
    for (let i = 0; i < 6; i++) { const n = near(g, 'nk', 20, i); CTD.TOWERS.nk.upgrades.forEach((u, j) => level(n, j, u.costs.length)); }
    run(g, 120);
    check('six fully upgraded NK cells on their own: every cell without MHC is gone, every cell with MHC is untouched, and the tumor lives',
      bald.every((c) => c.dead) && withMhc.every((c) => !c.dead && c.hp === c.maxHp) && root.hp === root.maxHp && !!g.tumor);
    // antibodies give them the rest, but never the root
    const b = near(g, 'bcell', 40, 0), h = near(g, 'helperT', 40, 1);
    knowAll(h, 'active'); knowAll(b, 'learned');
    run(g, 180);
    check('a B cell that knows the clones tags them with antibodies, and the NK cells kill what is tagged, but never the root: the tumor is held to ' + g.tumor.cells.length + ' cell, not cured',
      !!g.tumor && withMhc.every((c) => c.dead) && !root.dead && g.tumor.cells.length === 1);
    wave(g, 60); wave(g, 60);
    check('...and held there, wave after wave (' + g.tumor.cells.length + ' cells two waves later)', !!g.tumor && g.tumor.cells.length <= 3 && g.tumor.stage === 1);
    // NK damage against a tumor cell is reduced
    const g2 = tumorGame(12, 10), c = g2.tumor.cells.find((x) => !x.mhc), n2 = near(g2, 'nk', 20, 0);
    CTD.Enemies.damage(g2, c, 100, { kind: 'cyto', tower: n2 });
    const took = c.maxHp - c.hp;
    check('an NK granule does ' + R.nkVsTumor * 100 + '% of its damage to a tumor cell, and its full damage to a piece loose in the vessel', Math.abs(took - 100 * R.nkVsTumor) < 1e-6 && (function () {
      const e = Enemies.spawn(g2, 'chunk', 300, { hpMul: 1 });
      CTD.Enemies.damage(g2, e, 100, { kind: 'cyto', tower: n2 });
      return Math.abs(e.maxHp - e.hp - 100) < 1e-6;
    })());
  })();

  // --- the microenvironment
  (function () {
    const g = tumorGame(14, 3);
    const inside = near(g, 'nk', 20, 0), outside = near(g, 'nk', R.tumorField[2] + 40, 0);
    run(g, 0.5);
    check('stage 1 has no microenvironment', !inside.sup && !outside.sup);
    while (g.tumor.stage < 2) T.grow(g);
    run(g, 0.5);
    check('stage 2: cells within ' + R.tumorField[1] + ' px of it work at ' + R.tumorSup[1].rate * 100 + '% speed and do ' + R.tumorSup[1].damage * 100 + '% damage; cells further off are unaffected',
      !!inside.sup && inside.sup.tumor && inside.sup.rate === R.tumorSup[1].rate && !outside.sup);
    while (g.tumor.stage < 3) T.grow(g);
    run(g, 0.5);
    check('stage 3: the field is wider and stronger (' + R.tumorField[2] + ' px, ' + R.tumorSup[2].rate * 100 + '% speed)', R.tumorField[2] > R.tumorField[1] && R.tumorSup[2].rate < R.tumorSup[1].rate && inside.sup.rate === R.tumorSup[2].rate);
    // swallowed up
    const c = g.tumor.cells[g.tumor.cells.length - 1], eaten = put(g, 'nk', c.x + 2, c.y), bald = Enemies.spawn(g, 'cell_common', Path.nearest(g.path, c.x, c.y).d, { hpMul: 50 });
    let shots = 0;
    g.tumor.divs = 99;
    run(g, 6, (evs) => evs.forEach((e) => { if (e.type === 'granules' && Math.abs(e.x - eaten.x) < 1) shots++; }));
    check('stage 3: a cell the tumor has grown over is shut down completely (it fired ' + shots + ' times at an infected cell beside it)', eaten.engulfed === true && shots === 0);
    const car = put(g, 'cart', eaten.x + 20, eaten.y);
    car.home = { x: car.x, y: car.y };
    car.exhausted = false;
    run(g, 0.2);
    const shielded = eaten.shield && !eaten.engulfed && !eaten.sup;
    shots = 0;
    run(g, 5, (evs) => evs.forEach((e) => { if (e.type === 'granules' && Math.abs(e.x - eaten.x) < 1) shots++; }));
    check('...until a CAR-T\'s field covers it: then it is neither swallowed nor suppressed, and it fights again (' + shots + ' volleys)', shielded && shots > 0);
  })();

  // --- every tumor has to be learned by itself
  (function () {
    const g = tumorGame(21, 8);
    const h = near(g, 'helperT', 30, 0), k = near(g, 'killerT', 30, 1), b = near(g, 'bcell', 30, 2), d = near(g, 'dc', 30, 3);
    knowAll(h, 'active'); knowAll(k, 'learned'); knowAll(b, 'learned');
    CL.forEach((a) => { d.samples[a] = R.sampleThreshold; g.stats.learned[a] = true; });
    h.active.common = true; k.learned.common = true; d.samples.common = R.sampleThreshold; g.stats.learned.common = true;
    // only clone A is known to this one
    const k2 = near(g, 'killerT', 30, 4);
    k2.learned[CL[0]] = true;
    const other = g.tumor.cells.find((c) => c.clone > 0 && c.mhc), same = g.tumor.cells.find((c) => c.clone === 0 && c.mhc);
    check('within a tumor each clone is learned by itself: a killer T-cell trained on clone A knows nothing of clone B',
      !!other && !!same && CTD.Towers.knows(g, k2, same.antigen) && !CTD.Towers.knows(g, k2, other.antigen));
    g.tumor.cells.forEach((c) => { c.dead = true; });
    run(g, 0.2);
    const kept = !g.tumor && CL.every((a) => k.learned[a] && h.active[a]);
    g.events.length = 0;
    const next = T.start(g), ev = g.events.find((e) => e.type === 'cancer');
    const blank = (t) => CL.every((a) => !t.samples[a] && !t.active[a] && !t.learned[a] && !t.prime[a] && !t.learn[a]);
    check('a second tumor is new to every cell: nothing learned from the first works on it, and its antigens count as not found',
      kept && !!next && !!ev && ev.forgot && !ev.first && [h, k, b, d, k2].every(blank) && CL.every((a) => !g.stats.learned[a]) && !CTD.Adaptive.presents(d, CL[0]));
    check('what they know of everything else is untouched', h.active.common && k.learned.common && CTD.Adaptive.presents(d, 'common') && g.stats.learned.common);
    while (g.tumor.cells.length < 4) T.grow(g);
    g.tumorRng = () => 0.999;
    g.tumor.divs = 99;
    const hp0 = totalHp(g);
    run(g, 20);
    check('so a killer T-cell trained on the first tumor does the second no harm', totalHp(g) === hp0);
  })();

  // --- an injury across the tumor: the cut takes out what is in its way
  (function () {
    let cuts = 0, crossed = 0, clean = 0, counted = 0, grows = 0, example = '';
    for (let seed = 1; seed <= 80; seed++) {
      const g = tumorGame(seed, 14), n0 = g.tumor.cells.length;
      if (!CTD.Injury.start(g, 1)) continue;
      cuts++;
      const ev = g.events.find((e) => e.type === 'tumorCut');
      run(g, 0.2);
      // (nothing of the tumor is left standing in the cut)
      const left = g.tumor ? g.tumor.cells.length : 0;
      if (!g.tumor || !g.tumor.cells.some((c) => CTD.Injury.blocks(g, c.x, c.y, c.radius * 0.5))) clean++;
      if (!ev) { if (left === n0) counted++; continue; }
      crossed++;
      if (left === n0 - ev.count && (g.stats.tumorCut || 0) === ev.count) counted++;
      if (!example) example = ev.count + ' of ' + n0 + ' cells on map ' + seed;
      // what is left goes on growing, but not into the open cut
      if (g.tumor) {
        for (let i = 0; i < 6; i++) T.grow(g);
        if (g.tumor.cells.length > left && !g.tumor.cells.some((c) => CTD.Injury.blocks(g, c.x, c.y, c.radius * 0.5))) grows++;
      } else grows++;
    }
    check('an injury that opens across a tumor destroys the tumor cells in its way (' + crossed + ' of ' + cuts + ' cuts crossed it: ' + example + ')', crossed >= 5 && clean === cuts && counted === cuts);
    check('what the cut missed grows back, round the open cut', grows === crossed);
    const g = tumorGame(31, 6), wallCell = g.tumor.wallCell, root = g.tumor.cells.find((c) => c.root);
    T.excise(g, (c) => c === root);
    run(g, 0.1);
    check('with its first cell cut out, the wall closes behind it and the rest lives on', !!g.tumor && g.tumor.cells.length === 5 && wallCell.state !== 'tumor');
    const atp = g.atp;
    T.excise(g, () => true);
    let cured = false;
    run(g, 0.1, (evs) => evs.forEach((e) => { if (e.type === 'tumorCured') cured = true; }));
    check('a cut that takes every cell cures it', !g.tumor && cured && g.atp >= atp + R.tumorCure);
  })();

  // --- turned macrophages
  (function () {
    const g = tumorGame(15, R.tumorStages[1]);
    g.tumorRng = () => 0.999;
    g.tumor.divs = 99;
    const macs = [0, 1, 2, 3].map((i) => near(g, 'macrophage', 16, i));
    run(g, R.tamEvery - 1);
    const early = macs.filter((m) => m.tam).length;
    run(g, R.tamEvery * 4);
    const turned = macs.filter((m) => m.tam);
    check('stage 2: the tumor turns a macrophage in its field every ' + R.tamEvery + ' s, up to ' + R.tamMax[1] + ' (none after ' + (R.tamEvery - 1) + ' s, ' + turned.length + ' of 4 later)',
      early === 0 && turned.length === R.tamMax[1]);
    const virus = Enemies.spawn(g, 'common', Path.nearest(g.path, turned[0].x, turned[0].y).d - 20, { hpMul: 50 });
    const k0 = turned[0].kills;
    let lost = null, bites = 0, lunged = false;
    const victim = put(g, 'nk', turned[0].x + 36, turned[0].y); // right beside one of them
    const hpV = victim.hp;
    run(g, 2, (evs) => { evs.forEach((e) => { if (e.type === 'tamBite') bites++; }); if (turned[0].eat && turned[0].eat.target === victim && Math.abs(turned[0].eat.cx) + Math.abs(turned[0].eat.cy) > 3) lunged = true; });
    check('a turned macrophage attacks the nearest immune cell with the lunge it used on invaders: each bite takes ' + (R.tamDps * turned[0].s.cooldown).toFixed(1) + ' health (' + R.tamDps + ' a second)',
      lunged && bites > 0 && victim.hp < hpV && victim.hp > hpV - bites * R.tamDps * turned[0].s.cooldown - 0.01);
    run(g, 60, (evs) => evs.forEach((e) => { if (e.type === 'cellLost' && e.by === 'tam') lost = e.tower; }));
    check('it stops eating invaders, and the cell it bites can die (lost: ' + lost + ')', turned[0].kills === k0 && !!lost);
    // a CAR-T's field frees them
    const car = put(g, 'cart', turned[0].x + 26, turned[0].y);
    car.home = { x: car.x, y: car.y };
    g.inWave = false; // (so it stands still)
    run(g, 0.3);
    check('inside a CAR-T\'s field it turns back', !turned[0].tam);
    g.inWave = true;
    g.towers = g.towers.filter((t) => t !== car);
    // curing the tumor frees the rest
    g.tumor.cells.forEach((c) => { c.dead = true; });
    run(g, 0.3);
    check('when the tumor is destroyed every turned macrophage turns back', !g.tumor && macs.every((m) => m.dead || !m.tam));
    const g2 = tumorGame(15, R.tumorStages[2]);
    check('stage 3 holds more of them (' + R.tamMax.slice(1).join(', ') + ' by stage)', R.tamMax[2] > R.tamMax[1] && R.tamMax[3] >= R.tamMax[2] && R.tamMax[0] === 0);
  })();

  // --- stage 4: metastasis
  (function () {
    const g = tumorGame(16, R.tumorStages[3] - 1);
    check('chemotherapy is not on offer before the tumor has spread', !T.chemoUnlocked(g) && !T.chemo(g));
    T.grow(g);
    g.tumorRng = () => 0.999;
    let chunks = 0;
    const hp0 = g.health;
    g.tumor.divs = 99;
    run(g, R.metGap * R.metChunks + 1, (evs) => evs.forEach((e) => { if (e.type === 'chunk') chunks++; }));
    const pieces = g.enemies.filter((e) => e.def.chunk);
    check('stage 4: ' + R.metChunks + ' pieces break off into the vessel, ' + R.metGap + ' s apart', chunks === R.metChunks && pieces.length === R.metChunks && g.tumor.cells.length === R.tumorStages[3] - R.metChunks);
    // one at full health, one at half, one nearly gone
    pieces[1].hp = pieces[1].maxHp * 0.5;
    pieces[2].hp = pieces[2].maxHp * 0.05;
    const lands = [];
    run(g, 200, (evs) => evs.forEach((e) => { if (e.type === 'metLand') lands.push(e.amount); }));
    check('a piece that reaches the end costs up to ' + R.metDamage + ' Body Health, less the more it has been worn down (' + lands.join(', ') + ')',
      lands.length === 3 && lands[0] === R.metDamage && lands[1] === R.metDamage / 2 && lands[2] === Math.ceil(R.metDamage * 0.05) && g.health === hp0 - lands.reduce((a, b) => a + b, 0) && g.mets === 3);
    // the damage every wave
    g.health = 100;
    g.inWave = false;
    g.queue = [];
    g.wave = 40;
    Game.startWave(g);
    check('each piece that settled costs ' + R.metDot + ' Body Health at the start of every wave (' + (100 - g.health) + ' for 3)', g.health === 100 - 3 * R.metDot);
    // chemotherapy
    g.atp = R.chemoCost - 1;
    const poor = T.chemo(g);
    g.atp = R.chemoCost;
    g.health = R.chemoHealth;
    const weak = T.chemo(g);
    g.health = 80;
    Enemies.spawn(g, 'chunk', 200, { hpMul: 1 });
    const ok = T.chemo(g);
    run(g, 0.1);
    check('chemotherapy costs ' + R.chemoCost + ' ATP and ' + R.chemoHealth + ' Body Health, and is refused to a body with ' + R.chemoHealth + ' or less',
      !poor && !weak && ok && g.atp === 0 && g.health === 80 - R.chemoHealth);
    check('it clears what has spread, destroys the pieces in the vessel, and shrinks the tumor back to stage ' + R.chemoStage + ' (' + g.tumor.cells.length + ' cells)',
      g.mets === 0 && !g.enemies.some((e) => e.def.chunk && !e.dead) && g.tumor.stage === R.chemoStage && g.tumor.cells.length === R.tumorStages[R.chemoStage - 1] && !g.tumor.cells[0].dead);
    const h = g.health;
    g.inWave = false; g.queue = []; g.enemies = [];
    Game.startWave(g);
    check('after it, no more damage every wave', g.health === h);
    // left alone at stage 4, it sheds again
    const g2 = tumorGame(17, R.tumorStages[3]);
    g2.tumorRng = () => 0.999;
    let again = 0;
    for (let w = 0; w < R.metEvery; w++) { g2.inWave = false; g2.queue = []; g2.enemies = []; g2.wave = 40 + w; Game.startWave(g2); run(g2, 12, (evs) => evs.forEach((e) => { if (e.type === 'chunk') again++; })); }
    check('a stage 4 tumor left alone sheds another ' + R.metChunks + ' every ' + R.metEvery + ' waves (' + again + ' in all)', again === R.metChunks * 2); // (the three from reaching stage 4, and three more)
  })();

  // --- CAR-T
  (function () {
    const g = Game.create({ mode: 'class', seed: 7 });
    g.atp = 5000;
    const k = put(g, 'killerT', 300, 80);
    g.wave = R.cancerWave - 2;
    check('the CAR-T option opens with the cancer wave, not before', !T.canCar(g, k));
    g.wave = R.cancerWave - 1;
    CTD.TOWERS.killerT.upgrades.forEach((u, i) => { if (!u.special) level(k, i, u.costs.length); });
    const atp = g.atp, tube = T.makeCar(g, k);
    check('making a CAR-T costs ' + R.carCost + ' ATP, takes the killer T-cell off the field, and puts it in the lab for ' + R.carRounds + ' waves',
      !!tube && g.atp === atp - R.carCost && g.towers.indexOf(k) < 0 && g.lab.length === 1 && tube.rounds === R.carRounds);
    check('a fully upgraded killer T-cell makes a fully upgraded CAR-T', tube.levels.join() === CTD.TOWERS.cart.upgrades.map((u) => u.costs.length).join());
    const k2 = put(g, 'killerT', 340, 80), ups = CTD.TOWERS.killerT.upgrades;
    level(k2, ups.findIndex((u) => u.key === 'damage'), 2);
    level(k2, ups.findIndex((u) => u.key === 'range'), 1);
    const part = T.carLevels(k2), cu = CTD.TOWERS.cart.upgrades;
    check('upgrades carry over one for one: damage to costimulation, probing to the PD-1 decoy, range to IL-12 release (the field), aim to heparanase (speed)',
      part[cu.findIndex((u) => u.key === 'damage')] === 2 && part[cu.findIndex((u) => u.key === 'field')] === 1 && part[cu.findIndex((u) => u.key === 'resist')] === 0 && part[cu.findIndex((u) => u.key === 'speed')] === 0);
    check('a CAR-T is not sold in the shop', !Game.place(g, 'cart', 500, 80) && CTD.TOWER_ORDER.indexOf('cart') < 0);
    const spot = spotByPath(g, 'cart', 700, 1);
    const early = T.placeCar(g, tube, spot.x, spot.y);
    let ready = 0;
    for (let w = 0; w < R.carRounds; w++) { CTD.Tumor.endWave(g); ready += g.events.filter((e) => e.type === 'carReady').length; g.events.length = 0; if (w < R.carRounds - 1 && T.placeCar(g, tube, spot.x, spot.y)) ready = 99; }
    const atp2 = g.atp, car = T.placeCar(g, tube, spot.x, spot.y);
    check('it cannot be placed until ' + R.carRounds + ' waves have ended; then it goes anywhere a cell can, at no further cost', !early && ready === 1 && !!car && g.atp === atp2 && g.lab.length === 0 && car.type === 'cart');
    check('it arrives with the levels it was made with', car.levels.join() === tube.levels.join() && car.s.damage === CTD.TOWERS.cart.stats.damage * 3.5);
    for (let i = 0; i < R.carTubes; i++) T.makeCar(g, put(g, 'killerT', 300 + i * 40, 520));
    const extra = put(g, 'killerT', 600, 520);
    check('the lab holds ' + R.carTubes + ' at a time', g.lab.length === R.carTubes && T.training(g).length === R.carTubes && !T.canCar(g, extra));
    g.lab[1].rounds = 0;
    g.lab[2].rounds = 0;
    g.lab[2].levels[0] = 2;
    check('one that is finished leaves its tube free for the next; the finished ones wait to be placed, the most upgraded first',
      T.training(g).length === R.carTubes - 2 && T.canCar(g, extra) && T.ready(g).length === 2 && T.ready(g)[0] === g.lab[2]);
  })();
  (function () {
    const g = tumorGame(18, 9);
    g.tumorRng = () => 0.999;
    g.tumor.divs = 99;
    const car = near(g, 'cart', 60, 0), home = { x: car.x, y: car.y }, hp0 = totalHp(g), mixed = g.tumor.cells.some((c) => !c.mhc) && g.tumor.cells.some((c) => c.clone > 0);
    g.inWave = false;
    run(g, 5);
    check('between waves a CAR-T stands still, and does no harm', car.x === home.x && totalHp(g) === hp0);
    g.inWave = true;
    let spot = 0, walked = false, closest = Infinity;
    const off = (evs) => { closest = Math.min(closest, Path.nearest(g.path, car.x, car.y).dist); };
    let readyAt = -1, harmAt = -1, armed = 0, stood = 0, fastest = 0, px = car.x, py = car.y;
    run(g, 10, (evs, at) => {
      evs.forEach((e) => { if (e.type === 'carSpot') spot++; if (e.type === 'carArmed') armed++; });
      if (car.walking) walked = true;
      if (readyAt < 0 && car.wind > 0) readyAt = at;
      if (car.wind > 0 && car.x === px && car.y === py) stood += DT;
      if (harmAt < 0) fastest = Math.max(fastest, CTD.dist(car.x, car.y, px, py) / DT);
      px = car.x; py = car.y;
      if (harmAt < 0 && totalHp(g) < hp0) harmAt = at;
      off();
    });
    check('in a wave, with a tumor cell in its range, it walks to the tumor and attacks it', spot === 1 && walked && (car.engaged || g.stats.tumorKills > 0) && totalHp(g) < hp0);
    // (how long the same trip takes at a walk, with no stopping)
    const twin = tumorGame(18, 9);
    twin.tumorRng = () => 0.999;
    twin.tumor.divs = 99;
    const stroll = near(twin, 'cart', 60, 0), hpT = totalHp(twin);
    stroll.readyWave = twin.wave;
    let strollAt = -1, none = 0, again = 0;
    run(twin, 10, (evs, at) => { evs.forEach((e) => { if (e.type === 'carArmed') none++; }); if (strollAt < 0 && totalHp(twin) < hpT) strollAt = at; });
    twin.wave++; // (the next wave: the same tumor is found afresh)
    stroll.prey = null;
    run(twin, 4, (evs) => evs.forEach((e) => { if (e.type === 'carArmed') again++; }));
    check('the first time in a wave that it finds a tumor it stops to get ready: ' + car.s.windup + ' s, longer where the tumor is slowing it (' + stood.toFixed(2) + ' s without moving here), then charges',
      readyAt >= 0 && armed === 1 && stood > car.s.windup - 0.1 && stood < car.s.windup * 2 && fastest > car.s.speed * 1.3 && fastest <= car.s.speed * car.s.dashMax + 0.5);
    check('...and is at the tumor about when it would have been at a walk (' + harmAt.toFixed(1) + ' s against ' + strollAt.toFixed(1) + ' s)', harmAt > 0 && strollAt > 0 && Math.abs(harmAt - strollAt) < 0.6);
    g.atp = 0;
    let cured = false, restarts = 0;
    run(g, 240, (evs) => { evs.forEach((e) => { if (e.type === 'tumorCured') cured = true; if (e.type === 'carArmed') armed++; }); if (car.exhausted) { g.atp = R.carRestart; if (T.restart(g, car)) restarts++; } off(); });
    check('it kills every kind of tumor cell (other clones, no MHC, the root): the tumor is destroyed (' + restarts + ' restarts on the way)', mixed && cured && car.kills >= 9);
    check('after that it does not stop again in the same wave, whatever it finds (' + armed + ' time in all, ' + restarts + ' restarts)', armed === 1);
    check('in the next wave it gets ready again, once (' + again + ')', none === 0 && again === 1);
    check('on the way it never sets foot in the vessel (closest to its middle: ' + closest.toFixed(0) + ' px; the vessel is ' + CTD.MAP.vesselHalfWidth + ' px to its edge)',
      closest >= CTD.MAP.vesselHalfWidth + R.carClear - 2);
    run(g, 30);
    check('with nothing left to hunt it walks back to where it was put', CTD.dist(car.x, car.y, home.x, home.y) < 1 && !car.walking);
  })();
  (function () {
    // the vessel is in its way
    let done = 0, stayed = 0, harmless = 0, blocked = 0, told = 0, shot = 0, still = 0, hurt = 0, sides = 0, tiring = 0;
    for (let seed = 1; seed <= 40 && done < 6; seed++) {
      const g = tumorGame(seed, 9), tm = g.tumor;
      g.tumorRng = () => 0.999;
      tm.divs = 99;
      let spot = null, yes = 0;
      for (let d = 70; d < 150; d += 8) {
        for (let a = 0; a < 6.28; a += 0.25) {
          const x = tm.x + Math.cos(a) * d, y = tm.y + Math.sin(a) * d;
          if (!Game.canPlace(g, 'cart', x, y)) continue;
          const reach = T.carReach(g, x, y, CTD.TOWERS.cart.stats.range);
          if (reach === 'yes') yes++;
          if (reach === 'no' && !spot && Path.nearest(g.path, x, y).d > 140) spot = { x, y };
        }
      }
      if (!spot) continue;
      done++;
      if (yes) sides++;
      const car = put(g, 'cart', spot.x, spot.y), hp0 = totalHp(g);
      car.home = { x: spot.x, y: spot.y };
      let far = 0, up = false;
      run(g, 15, (evs) => { evs.forEach((e) => { if (e.type === 'rail') far++; }); if (car.gunUp > 0 && car.gunUp < 1) up = true; });
      if (car.x === spot.x && car.y === spot.y) stayed++;
      // (all the harm it does is its shots, and each is worth far less than its hands)
      const lost = hp0 - totalHp(g);
      if (up && far >= 5 && lost > 0 && lost <= far * car.s.damage * car.s.gunTumor + 0.01 && lost / 15 < car.s.damage * 0.5) harmless++;
      if (car.blocked && !car.engaged) blocked++;
      if (car.tired > 0) tiring++; // (in range of the tumor is often inside its microenvironment too)
      // a piece of tumor comes down the vessel past it
      const piece = Enemies.spawn(g, 'chunk', Path.nearest(g.path, car.x, car.y).d - 110, { hpMul: 1 });
      let seen = false;
      run(g, 12, () => { if (car.gunAt === piece) seen = true; });
      if (seen) shot++;
      if (car.x === spot.x && car.y === spot.y && !car.walking) still++;
      if (piece.dead || piece.hp <= piece.maxHp - car.s.damage * car.s.gun + 1) hurt++;
      if (T.carReach(g, spot.x, spot.y, CTD.TOWERS.cart.stats.range) === 'no') told++;
    }
    check('a CAR-T cannot cross the vessel: put across it from the tumor (' + done + ' maps), it stays where it is', done >= 4 && stayed === done && blocked === done && told === done);
    check('...and shoots the tumor from there: its rail gun comes down, then a shot every ' + CTD.TOWERS.cart.stats.shotTime + ' s worth ' + CTD.TOWERS.cart.stats.gunTumor + ' s of its damage (under half of what it does up close; ' + tiring + ' of ' + done + ' were inside the microenvironment, and tiring)', harmless === done);
    check('a piece of tumor in the vessel comes first, and it shoots that from where it stands (' + shot + ' of ' + done + '), each shot worth ' + CTD.TOWERS.cart.stats.gun + ' s of its damage', shot === done && still === done && hurt === done);
    check('the same tumor can be reached from the other side', sides >= done - 1);
  })();
  (function () {
    const g = tumorGame(19, R.tumorStages[2] + 2);
    g.tumorRng = () => 0.999;
    g.tumor.divs = 99;
    g.tumor.cells.forEach((c) => { c.hp = c.maxHp = 1e7; }); // (so the fight goes on)
    const car = near(g, 'cart', 20, 0), far = near(g, 'cart', R.tumorField[2] + 60, 0);
    far.s.range = 0; // (this one stays out of it)
    let at = -1;
    run(g, car.s.stamina + 25, (evs, t) => evs.forEach((e) => { if (e.type === 'carExhausted' && at < 0) at = t; }));
    check('inside the microenvironment its stamina runs down: exhausted after ' + at.toFixed(0) + ' s (stamina ' + car.s.stamina + ' s), and then it does nothing; one outside it never tires',
      at >= car.s.stamina - 1 && at < car.s.stamina + 20 && car.exhausted && !car.engaged && far.tired === 0 && !far.exhausted);
    const shielded = near(g, 'nk', 0, 0);
    run(g, 0.3);
    check('an exhausted CAR-T has no field', !!shielded.sup);
    g.atp = R.carRestart - 1;
    const poor = T.restart(g, car);
    g.atp = R.carRestart + 5;
    const ok = T.restart(g, car);
    check('restarting it costs ' + R.carRestart + ' ATP', !poor && ok && g.atp === 5 && !car.exhausted && car.tired === 0);
    const tough = near(g, 'cart', 20, 1);
    level(tough, CTD.TOWERS.cart.upgrades.findIndex((u) => u.key === 'resist'), 3);
    check('the PD-1 decoy: more stamina (' + tough.s.stamina.toFixed(0) + ' s against ' + car.s.stamina + '), and more of the suppression shrugged off (' + tough.s.resist + ' against ' + car.s.resist + ')',
      tough.s.stamina > car.s.stamina * 2 && tough.s.resist > car.s.resist);
  })();
  (function () {
    // the carnage helps presenters find it: further away, and far more often
    function found(withCar) {
      let hits = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const g = tumorGame(seed, 8);
        g.tumor.divs = 99;
        const d = near(g, 'dc', 150, 0); // out of its own range of most of the tumor
        if (withCar) { const c = near(g, 'cart', 20, 0); level(c, 0, 3); level(c, 1, 3); }
        else { const k = near(g, 'killerT', 20, 0), h = near(g, 'helperT', 20, 1); knowAll(h, 'active'); knowAll(k, 'learned'); level(k, 2, 3); }
        run(g, 40);
        if (CL.some((a) => CTD.Adaptive.presents(d, a))) hits++;
      }
      return hits / 30;
    }
    const withCar = found(true), without = found(false);
    check('cells killed by a CAR-T spill antigen further (x' + R.tumorCarnageRange + ' range) and more surely (' + R.tumorCarnage * 100 + '% a cell, against ' + R.tumorShed * 100 +
      '%): a distant dendritic cell finds the tumor in ' + Math.round(withCar * 100) + '% of games, against ' + Math.round(without * 100) + '% when a killer T-cell does the killing', withCar > 0.8 && withCar > without + 0.3);
  })();

  // --- the whole game
  const s = full.g.stats;
  check('in the full Class game the bot sends a killer T-cell to the lab, places the CAR-T beside the tumor, and the tumor is destroyed (stage ' + s.tumorStage + ' at its worst, ' +
    (s.tumorKills || 0) + ' tumor cells killed, ' + (s.chunks || 0) + ' pieces shed)', s.tumors === 1 && s.tumorsCured === 1 && s.cars >= 1 && !full.g.tumor);
  const ignored = play('Full chain, ignores the tumor', chain(55, 55), { onTick: fightBacteria({ noTumor: true }), beforeWave: (g) => { if (g.wave === R.cancerWave - 1) g.health = 100; } });
  check('ignoring the tumor: it reaches stage 4 and spreads before the last wave (' + (ignored.g.stats.chunks || 0) + ' pieces, ' + (ignored.g.stats.mets || 0) + ' settled, ended wave ' + ignored.g.wave + ' with ' + Math.round(ignored.g.health) + ' health)',
    ignored.g.stats.tumorStage === 4 && ignored.g.stats.chunks >= R.metChunks && (ignored.g.over || ignored.g.health < 60));
})();

console.log(failures ? '\n' + failures + ' check(s) FAILED' : '\nAll checks passed');
process.exit(failures ? 1 : 0);
