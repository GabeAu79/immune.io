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
  'js/sim/path.js', 'js/sim/tunnels.js', 'js/sim/enemies.js', 'js/sim/towers.js', 'js/sim/adaptive.js', 'js/sim/game.js'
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

function play(name, steps, opts) {
  opts = opts || {};
  const g = Game.create({ mode: opts.mode || 'class', seed: opts.seed || 7 });
  const bot = { steps, i: 0, named: {} };
  const maxWave = opts.waves || CTD.RULES.classWaves;
  const log = [];
  let prevLeaks = {};
  while (!g.over && g.wave < maxWave) {
    tryBuild(g, bot);
    if (opts.beforeWave) opts.beforeWave(g, bot);
    Game.startWave(g);
    let ticks = 0;
    while (g.inWave && !g.over) {
      Game.step(g, DT);
      if (opts.onTick) opts.onTick(g, bot);
      g.events.length = 0;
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
    if (!opts.noMast && g.time - (bot.mastT || 0) > 3) {
      // ...ideally where an eosinophil can reach it, so the mark is not wasted
      const worm = g.enemies.find((e) => !e.dead && e.kind === 'parasite' && !e.marked);
      const covered = worm && g.towers.some((t) => t.type === 'eosinophil' && !t.job && CTD.dist(t.x, t.y, worm.x, worm.y) < CTD.Towers.range(t) - 15);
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
console.log('  (' + (full.g.stats.mastBursts || 0) + ' mast cells, ' + (full.g.stats.rockets || 0) + ' rockets, ' + (full.g.stats.granulesUsed || 0) + ' granules used)');
console.log('  (' + full.g.stats.abxDoses + ' antibiotic doses, ' + full.g.stats.cellsLost + ' cells lost to toxins, ' + (full.g.stats.tunnels || 0) + ' tunnels, ' +
  (full.g.stats.divisions || 0) + ' E. coli divisions, resistance ' + CTD.BACTERIA_ORDER.map((a) => a + ' ' + Math.round(Game.resistance(full.g, a) * 100) + '%').join(', ') + ')');
const noAbx = play('Full chain, no antibiotics', chain(55, 55), { onTick: fightBacteria({ noAbx: true }) });
const noNets = play('Full chain, antibiotics only', chain(55, 55), { onTick: fightBacteria({ noNets: true }) });
const noWorm = play('Full chain, no mast or eosinophils', chainNoEos(55, 55), { onTick: fightBacteria({ noMast: true }) });
check('without mast cells and eosinophils the worm gets through (lost on wave ' + CTD.RULES.parasiteWave + ')', noWorm.g.over && noWorm.g.wave === CTD.RULES.parasiteWave && noWorm.g.stats.leakBy.worm > 0);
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
  const site = sites[0], speed = CTD.ENEMIES.strep.speed;
  hold(CTD.ENEMIES.strep.tunnel, 'chance', 1, () => {
    const g = bare(14);
    const digger = Enemies.spawn(g, 'strep', site.dA - 20, { hpMul: 1 });
    const walker = Enemies.spawn(g, 'tb', site.dA - 30, { hpMul: 1 }); // too slow to matter; just a witness
    let started = -1, opened = -1, healed = -1, out = -1, followers = 0, maxInside = 0;
    for (let i = 0; i < 6; i++) Enemies.spawn(g, 'common', site.dA - 60 - i * 15, { hpMul: 1 });
    run(g, 60, (evs, t) => {
      evs.forEach((e) => {
        if (e.type === 'tunnelStart' && started < 0) started = t;
        if (e.type === 'tunnelOpen' && opened < 0) opened = t;
        if (e.type === 'tunnelHealed' && healed < 0) healed = t;
      });
      const inside = g.enemies.filter((e) => e.tunnel).length;
      maxInside = Math.max(maxInside, inside);
      followers = Math.max(followers, g.enemies.filter((e) => e.tunnel && e.type === 'common').length);
      if (out < 0 && !digger.tunnel && digger.d >= site.dB) out = t;
    });
    const digTime = opened - started;
    check('a Strep leaves the vessel and digs slowly (' + digTime.toFixed(1) + ' s for ' + Math.round(site.len) + ' px)',
      started >= 0 && Math.abs(digTime - site.len / CTD.ENEMIES.strep.tunnel.digSpeed) < 0.6);
    check('it comes out further down the vessel sooner than by walking (' + out.toFixed(1) + ' s vs ' + ((site.dB - site.dA + 20) / speed).toFixed(1) + ' s)',
      out > 0 && out < (site.dB - site.dA) / speed);
    check('some of the viruses behind it follow (' + followers + ' of 6), not all', followers >= 1 && followers < 6);
    check('the tunnel heals ' + (healed - opened).toFixed(1) + ' s after opening, and nothing is left inside',
      Math.abs(healed - opened - (R.tunnelOpen + site.len / 2 / R.tunnelHeal)) < 0.3 && g.tunnels.length === 0 && !g.enemies.some((e) => e.tunnel));
    check('the slow TB never took the tunnel or was carried through it', walker.dead || walker.d < site.dB);

    // healing pushes stragglers back out of the nearer end
    const g2 = bare(14);
    Enemies.spawn(g2, 'strep', site.dA - 5, { hpMul: 1 });
    run(g2, site.len / CTD.ENEMIES.strep.tunnel.digSpeed + R.tunnelOpen + 0.3);
    const tn = g2.tunnels[0];
    const late = Enemies.spawn(g2, 'tb', site.dA + 1, { hpMul: 1 });
    late.tunnel = tn; late.ts = tn.len * 0.3; // a slow one a third of the way in as it starts to close
    run(g2, 20);
    check('a pathogen caught in the first half is pushed back out of the mouth', !late.tunnel && late.d > site.dA && late.d < site.dA + 500 && g2.tunnels.length === 0);

    // kill the digger: the tunnel collapses and the followers are sent back
    const g3 = bare(14);
    const d3 = Enemies.spawn(g3, 'strep', site.dA - 5, { hpMul: 1 });
    const f3 = Enemies.spawn(g3, 'tb', site.dA + 1, { hpMul: 1 });
    run(g3, 3);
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

console.log('\nEosinophil: rocket granule');
(function () {
  const S = CTD.TOWERS.eosinophil.stats;
  hold(CTD.ENEMIES.worm, 'speed', 0, () => hold(S, 'stock', 0, () => { // no granules: only the rocket
    const g = bare(26);
    g.inWave = false;
    const worm = Enemies.spawn(g, 'worm', 600, { hpMul: 10 });
    const spot = spotByPath(g, 'eosinophil', 600, 1), spot2 = spotByPath(g, 'eosinophil', 600, -1);
    const eo = put(g, 'eosinophil', spot.x, spot.y), eo2 = put(g, 'eosinophil', spot2.x, spot2.y);
    run(g, 5);
    check('an unmarked worm in range: no rocket', !eo.job && !eo2.job && g.rockets.length === 0 && worm.hp === worm.maxHp);
    function fire() {
      worm.marked = true;
      let armed = 0, launchAt = -1, hitAt = -1;
      run(g, 8, (evs, t) => evs.forEach((e) => {
        if (e.type === 'rocketArm') armed++;
        if (e.type === 'rocketLaunch') launchAt = t;
        if (e.type === 'rocketHit') hitAt = t;
      }));
      return { armed, launchAt, hitAt };
    }
    const hp0 = worm.hp, a = fire();
    check('a marked worm: it builds a rocket for ' + a.launchAt.toFixed(1) + ' s, and it lands ' + (a.hitAt - a.launchAt).toFixed(1) + ' s after launch',
      Math.abs(a.launchAt - S.armTime) < 0.1 && Math.abs(a.hitAt - a.launchAt - S.flight) < 0.1);
    check('the rocket does ' + Math.round(hp0 - worm.hp) + ' damage and uses up the mark', hp0 - worm.hp === S.rocketDamage && !worm.marked && !worm.claim);
    check('one mark, one rocket, even with two eosinophils in range', a.armed === 1 && (g.stats.rockets || 0) === 1);
    level(eo, 2, 3); level(eo2, 2, 3);
    const b = fire();
    check('Rapid Response: the rocket is ready in ' + b.launchAt.toFixed(1) + ' s', Math.abs(b.launchAt - eo.s.armTime) < 0.1 && eo.s.armTime < S.armTime / 2);
    worm.marked = true;
    worm.tagT = 99;
    const hp1 = worm.hp;
    run(g, 8);
    check('a worm tagged with antibodies takes double (' + Math.round(hp1 - worm.hp) + ')', hp1 - worm.hp === S.rocketDamage * 2);
    worm.marked = true;
    run(g, 0.5);
    const builder = eo.job ? eo : eo2;
    Game.sell(g, builder);
    run(g, 6);
    check('if the eosinophil building it is sold, another takes over the mark', !worm.marked && (g.stats.rockets || 0) === 4);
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
  check('it can spawn every enemy type (' + types.length + ' types), at a chosen strength',
    g.enemies.length === types.length * 2 && g.enemies.every((e) => e.maxHp === e.def.hp * 3));
  for (let i = 0; i < 120; i++) { Game.step(g, DT); g.events.length = 0; }
  check('spawned enemies move down the vessel outside a wave', g.enemies.some((e) => e.d > 50));
})();

console.log(failures ? '\n' + failures + ' check(s) FAILED' : '\nAll checks passed');
process.exit(failures ? 1 : 0);
